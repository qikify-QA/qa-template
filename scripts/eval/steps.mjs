#!/usr/bin/env node
/**
 * Thời gian + token theo từng bước của một hoặc nhiều issue, ở 2 bản (flow cũ / mới). Không tốn token LLM.
 *   node scripts/eval/steps.mjs <bản cũ> <bản mới> <KEY> [<KEY>...]
 * Bước lấy từ runs/<KEY>/timeline.jsonl (scripts/issue_timing.py: {kind: work|wait, name, edge: start|end, at}).
 * Token: message.usage trong transcript Claude Code ~/.claude/projects/<thư mục>/**.jsonl (kể cả subagent),
 * bỏ trùng theo message.id, gán cho bước có khoảng thời gian chứa timestamp của message.
 * Message nằm ngoài mọi bước nhưng trong khoảng của issue (±10 phút) vào dòng "ngoài bước" (chat, gate, chờ).
 * Hai issue chạy song song trong cùng thư mục thì token không tách được theo issue: dòng đó có dấu *.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const [oldDir, newDir, ...keys] = args;
if (!oldDir || !newDir || !keys.length) { console.error('Dùng: node scripts/eval/steps.mjs <bản cũ> <bản mới> <KEY> [<KEY>...]'); process.exit(2); }

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.jsonl') ? [path.join(dir, e.name)] : []);
}
function messages(repo) {
  const proj = path.join(os.homedir(), '.claude', 'projects', path.resolve(repo).replace(/[^A-Za-z0-9]/g, '-'));
  const seen = new Map();
  for (const f of walk(proj)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    let r; try { r = JSON.parse(line); } catch { continue; }
    const u = r?.message?.usage;
    if (!u || seen.has(r.message.id)) continue;
    const ts = Date.parse(r.timestamp);
    if (!Number.isFinite(ts)) continue;
    seen.set(r.message.id, { ts, total: (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens || 0 });
  }
  return { proj, list: [...seen.values()] };
}
function intervals(repo, key) {
  const p = path.join(repo, 'runs', key, 'timeline.jsonl');
  if (!fs.existsSync(p)) return [];
  const tl = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
    .sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const open = {}, out = [];
  for (const e of tl) {
    const k = e.kind === 'wait' ? `chờ: ${e.name}` : e.name;
    if (e.edge === 'start') open[k] = Date.parse(e.at);
    else if (e.edge === 'end' && open[k] != null) { out.push({ step: k, from: open[k], to: Date.parse(e.at) }); delete open[k]; }
  }
  return out;
}
function measure(repo, key, allKeys, msgs) {
  const iv = intervals(repo, key);
  const others = allKeys.filter(k => k !== key).flatMap(k => intervals(repo, k));
  const rows = {};
  const add = (step, f) => (rows[step] ??= { min: 0, total: 0, out: 0, shared: false, ...f });
  for (const i of iv) {
    const r = add(i.step);
    r.min += (i.to - i.from) / 6e4;
    if (others.some(o => o.from < i.to && o.to > i.from)) r.shared = true;
  }
  if (!iv.length) return rows;
  const lo = Math.min(...iv.map(i => i.from)) - 6e5, hi = Math.max(...iv.map(i => i.to)) + 6e5;
  for (const m of msgs) {
    if (m.ts < lo || m.ts > hi) continue;
    // ưu tiên bước work, rồi tới bước chờ
    const hit = iv.filter(i => m.ts >= i.from && m.ts <= i.to).sort((a, b) => a.step.startsWith('chờ') - b.step.startsWith('chờ'))[0];
    const r = add(hit ? hit.step : 'ngoài bước (chat, gate, chờ)');
    r.total += m.total; r.out += m.out;
  }
  return rows;
}
const ORDER = ['analysis', 'testcase', 'data', 'preflight', 'execute', 'report'];
const rank = s => { const i = ORDER.indexOf(s); return i >= 0 ? i : s.startsWith('chờ') ? 50 : s.startsWith('ngoài') ? 99 : 40; };
const M = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);
const fmt = r => r ? `${Math.round(r.min)} | ${M(r.total)}${r.shared ? '*' : ''} | ${M(r.out)}` : '— | — | —';

const mo = messages(oldDir), mn = messages(newDir);
if (!mo.list.length || !mn.list.length) console.error(`Cảnh báo: không thấy transcript ở ${!mo.list.length ? mo.proj : mn.proj}`);
for (const key of keys) {
  const a = measure(oldDir, key, keys, mo.list), b = measure(newDir, key, keys, mn.list);
  const steps = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => rank(x) - rank(y));
  console.log(`\n# ${key}\n\n| Bước | Phút cũ | Token cũ | Output cũ | Phút mới | Token mới | Output mới |\n|---|---|---|---|---|---|---|`);
  const sum = r => Object.values(r).reduce((s, x) => ({ min: s.min + x.min, total: s.total + x.total, out: s.out + x.out }), { min: 0, total: 0, out: 0 });
  for (const s of steps) console.log(`| ${s} | ${fmt(a[s])} | ${fmt(b[s])} |`);
  console.log(`| **Cộng** | ${fmt(sum(a))} | ${fmt(sum(b))} |`);
}
console.log('\n`*` = trong bước này có issue khác cùng chạy ở cùng thư mục: token gồm cả của issue đó.');
