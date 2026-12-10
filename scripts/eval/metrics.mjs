#!/usr/bin/env node
/**
 * Gom số liệu eval của một issue ở 2 bản (flow cũ / mới). Không tốn token LLM.
 *   node scripts/eval/metrics.mjs <KEY> <thư mục bản cũ> <thư mục bản mới> [--json]
 * Token: cộng message.usage trong transcript Claude Code ~/.claude/projects/<thư mục>/**.jsonl (kể cả subagent),
 * bỏ trùng theo message.id. Mỗi bản chạy ở thư mục riêng nên transcript tách sẵn. Chỉ tính dòng trong khoảng
 * thời gian của runs/<KEY>/timeline.jsonl (±10 phút) nếu có.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [KEY, ...dirs] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!KEY || dirs.length !== 2) { console.error('Dùng: node scripts/eval/metrics.mjs <KEY> <bản cũ> <bản mới> [--json]'); process.exit(2); }
const rd = (d, f) => { const p = path.join(d, 'runs', KEY, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
const json = (d, f) => { try { return JSON.parse(rd(d, f)); } catch { return null; } };
const rows = (t, re) => (t || '').split('\n').filter(l => re.test(l)).length;

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.jsonl') ? [path.join(dir, e.name)] : []);
}
function tokens(repo, from, to) {
  const proj = path.join(os.homedir(), '.claude', 'projects', path.resolve(repo).replace(/[^A-Za-z0-9]/g, '-'));
  const seen = new Set();
  const t = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, calls: 0 };
  for (const f of walk(proj)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    let r; try { r = JSON.parse(line); } catch { continue; }
    const u = r?.message?.usage;
    if (!u || seen.has(r.message.id)) continue;
    const ts = Date.parse(r.timestamp);
    if (from && (ts < from || ts > to)) continue;
    seen.add(r.message.id);
    t.input += u.input_tokens || 0; t.output += u.output_tokens || 0;
    t.cacheWrite += u.cache_creation_input_tokens || 0; t.cacheRead += u.cache_read_input_tokens || 0; t.calls++;
  }
  t.total = t.input + t.output + t.cacheWrite + t.cacheRead;
  return { dir: proj, ...t };
}
function measure(d) {
  const tl = (rd(d, 'timeline.jsonl') || '').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  // timeline.jsonl của scripts/issue_timing.py: {kind: work|wait, name, edge: start|end, at}
  const times = tl.map(e => Date.parse(e.at)).filter(Number.isFinite);
  const from = times.length ? Math.min(...times) - 6e5 : null, to = times.length ? Math.max(...times) + 6e5 : null;
  const work = {}, open = {};
  for (const e of [...tl].sort((x, y) => Date.parse(x.at) - Date.parse(y.at))) {
    const k = `${e.kind}:${e.name}`;
    if (e.edge === 'start') open[k] = Date.parse(e.at);
    else if (e.edge === 'end' && open[k] != null) { work[k] = (work[k] || 0) + (Date.parse(e.at) - open[k]) / 6e4; delete open[k]; }
  }
  const draft = json(d, 'testcases.draft.json'), tc = json(d, 'testcases.json'), review = json(d, 'review.json');
  const cases = draft?.cases || tc?.cases || [];
  const dec = rd(d, 'decisions.md'), res = rd(d, 'results.md') || '';
  // results.md mới: bảng `| passed | failed | blocked | skipped | not-run |` + dòng số; bản cũ: "5 passed".
  const tbl = res.match(/^\|\s*passed\s*\|.*\n\|[-|\s]+\|\n(\|.*\|)/m);
  const head = tbl && tbl[0].split('\n')[0].split('|').map(x => x.trim()).filter(Boolean);
  const vals = tbl && tbl[1].split('|').map(x => x.trim()).filter(Boolean);
  const count = s => {
    if (head && head.includes(s)) return +vals[head.indexOf(s)];
    const m = res.match(new RegExp(`(\\d+)\\s*${s}`, 'i')); return m ? +m[1] : null;
  };
  return {
    minutes: Object.fromEntries(Object.entries(work).map(([k, v]) => [k, Math.round(v)])),
    tokens: tokens(d, from, to),
    cases: cases.length,
    unconfirmed: cases.filter(c => (c.labels || []).includes('expected-unconfirmed')).length,
    BR: rows((rd(d, 'analysis.md') || '').split(/^#+\s*\d*\.?\s*BR cho CCR/m)[0], /^\|\s*\**BR\d+/), // không đếm lại BR ở bảng "BR cho CCR"
    IA: rows(rd(d, 'analysis.md'), /^\|\s*\**IA\d+/),
    A: rows(dec, /^\|\s*\**A\d+/), Q: rows(dec, /^\|\s*\**Q\d+/),
    reviewChanges: review?.changes?.length ?? null, reviewQuestions: review?.questions?.length ?? null,
    passed: count('passed'), failed: count('failed'), blocked: count('blocked'),
  };
}
const [old, neu] = dirs.map(measure);
if (process.argv.includes('--json')) { console.log(JSON.stringify({ key: KEY, old, new: neu }, null, 2)); process.exit(0); }
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]);
const a = Object.fromEntries(flat(old)), b = Object.fromEntries(flat(neu));
console.log(`# Eval ${KEY}\n\n| Chỉ số | Cũ | Mới |\n|---|---|---|`);
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!k.endsWith('.dir')) console.log(`| ${k} | ${a[k] ?? '—'} | ${b[k] ?? '—'} |`);
