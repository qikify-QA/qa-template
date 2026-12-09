#!/usr/bin/env node
/**
 * Dọn file tạm trong repo sau khi issue xong. Không tốn token. Mặc định CHỈ IN danh sách (chạy thử);
 * thêm --apply mới xoá thật.
 *
 *   node scripts/qa/cleanup.mjs                 # mọi issue đã xong (state.json phase = prod-verified) + phần chung
 *   node scripts/qa/cleanup.mjs PROJ-1 PROJ-2   # chỉ các issue này (chưa xong thì bỏ qua, trừ khi --force)
 *   node scripts/qa/cleanup.mjs --apply         # xoá thật
 *   node scripts/qa/cleanup.mjs --json
 *
 * Mỗi issue đã xong, xoá:
 *   runs/<KEY>/context.md, context.json, script-results.jsonl (sinh lại được / chỉ dùng lúc chạy), evidence/<KEY>/
 * Giữ: state.json, ticket.md, analysis.md, decisions.md, testcases.draft.json, review.json, testcases.json, results.md,
 *   bugs.json, data.json, ccr.md, timeline.jsonl (CCR, metrics, qa-report-bug, re-test cần), và runs/_lessons.jsonl.
 * Lượt theo ngày của prod-run.mjs: runs/ và evidence/ PROD-<YYYY-MM-DD>…, STG-<YYYY-MM-DD>…, evidence/<KEY>/prod-<ngày>/ quá 30 ngày.
 * Phần chung: playwright-report/, test-results/, .playwright-mcp/ (bỏ qua khi còn journal runctl `running`),
 *   journal .claude/runctl đã `finished` quá 7 ngày.
 * Ảnh của BUG chưa Done (bugs.json của MỌI issue) không bao giờ bị xoá, ở bất kỳ đâu.
 * Issue chưa xong mà không đổi gì quá 30 ngày: chỉ liệt kê để hỏi, không xoá.
 *
 * KHÔNG BAO GIỜ xoá ngoài runs/, evidence/, playwright-report/, test-results/, .playwright-mcp/, .claude/runctl/journals/:
 * tests/ (spec production, api, e2e), test-data/ (kho dùng chung), scripts/, .claude/ còn lại luôn được giữ.
 * Data trên staging/production không đụng tới.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT as REPO } from './lib.mjs';

const ROOT = path.resolve(process.env.QA_CLEAN_ROOT || REPO);
const RUNS = path.join(ROOT, 'runs');
const DAY = 864e5;
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const FORCE = args.includes('--force');
const keys = args.filter(a => !a.startsWith('--'));
const now = Date.now();

const ALLOWED = ['runs', 'evidence', 'playwright-report', 'test-results', '.playwright-mcp', path.join('.claude', 'runctl', 'journals')]
  .map(d => path.join(ROOT, d) + path.sep);
const safe = p => {
  const abs = path.resolve(p);
  if (!ALLOWED.some(a => abs.startsWith(a) || abs + path.sep === a)) throw new Error(`từ chối xoá ngoài vùng cho phép: ${path.relative(ROOT, abs)}`);
  if (abs === path.join(RUNS, '_lessons.jsonl')) throw new Error('từ chối xoá runs/_lessons.jsonl');
  return abs;
};
const exists = p => fs.existsSync(p);
const size = p => {
  const st = fs.lstatSync(p);
  if (!st.isDirectory()) return st.size;
  return fs.readdirSync(p).reduce((n, f) => n + size(path.join(p, f)), 0);
};
const mtime = p => {
  const st = fs.lstatSync(p);
  if (!st.isDirectory()) return st.mtimeMs;
  return fs.readdirSync(p).reduce((m, f) => Math.max(m, mtime(path.join(p, f))), st.mtimeMs);
};
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

const plan = [];   // { path, bytes, why }
const stale = [];  // issue chưa xong, lâu không đổi
const skipped = []; // issue được chỉ định nhưng chưa xong
const notes = [];
const add = (p, why) => { if (exists(p)) plan.push({ path: safe(p), bytes: size(p), why }); };

const bad = keys.filter(k => !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(k) || k.includes('..'));
if (bad.length) { console.error(`cleanup: key không hợp lệ: ${bad.join(', ')}`); process.exit(2); }

// Ảnh của BUG chưa Done ở MỌI issue (kể cả chưa xong, kể cả ảnh nằm trong evidence/PROD-<ngày>/): không bao giờ xoá.
const KEEP = new Set();
if (exists(RUNS)) for (const k of fs.readdirSync(RUNS)) {
  const b = readJson(path.join(RUNS, k, 'bugs.json'));
  for (const bug of (Array.isArray(b) ? b : b?.bugs || [])) if (bug.status !== 'Done')
    for (const e of [].concat(bug.evidence || [])) KEEP.add(path.resolve(ROOT, e));
}
const keepInside = p => [...KEEP].some(k => k === p || k.startsWith(p + path.sep));
// Xoá p (file hoặc thư mục), trừ file trong KEEP.
const prune = (p, why) => {
  if (!exists(p)) return;
  if (!keepInside(p)) return add(p, why);
  if (fs.lstatSync(p).isDirectory()) for (const f of fs.readdirSync(p)) prune(path.join(p, f), why);
};

const RUN_DIR = /^(PROD|STG)-(\d{4}-\d{2}-\d{2})/; // runs/ và evidence/ của prod-run.mjs khi không truyền --key
const TEMP = ['context.md', 'context.json', 'script-results.jsonl'];
const issueKeys = keys.length ? keys
  : exists(RUNS) ? fs.readdirSync(RUNS).filter(k => !k.startsWith('_') && !RUN_DIR.test(k) && fs.statSync(path.join(RUNS, k)).isDirectory()) : [];

for (const key of issueKeys) {
  const dir = path.join(RUNS, key);
  const state = readJson(path.join(dir, 'state.json'));
  const done = state?.phase === 'prod-verified';
  if (!done) {
    if (keys.length && !FORCE) skipped.push({ key, phase: state?.phase || 'không có state.json' });
    else if (!keys.length && exists(dir) && now - mtime(dir) > 30 * DAY) stale.push({ key, phase: state?.phase || '?', days: Math.floor((now - mtime(dir)) / DAY) });
    if (!(keys.length && FORCE)) continue;
  }
  for (const f of TEMP) add(path.join(dir, f), `${key} xong, file tạm`);
  prune(path.join(ROOT, 'evidence', key), `${key} xong, evidence`);
}

// Lượt chạy theo ngày của prod-run.mjs (runs/PROD-<ngày>, evidence/PROD-<ngày>, STG-…) và evidence/<KEY>/prod-<ngày>: quá 30 ngày.
const old = d => now - Date.parse(d) > 30 * DAY;
for (const base of ['runs', 'evidence']) {
  const root = path.join(ROOT, base);
  if (!exists(root)) continue;
  for (const d of fs.readdirSync(root)) {
    const m = RUN_DIR.exec(d);
    if (m && old(m[2])) prune(path.join(root, d), `lượt ${m[1]} quá 30 ngày`);
    if (base === 'evidence' && !m && fs.statSync(path.join(root, d)).isDirectory())
      for (const sub of fs.readdirSync(path.join(root, d))) {
        const pm = /^prod-(\d{4}-\d{2}-\d{2})$/.exec(sub);
        if (pm && old(pm[1])) prune(path.join(root, d, sub), 'evidence production quá 30 ngày');
      }
  }
}

// Phần chung: bỏ qua nếu còn lượt đang chạy (file tạm của lượt đó nằm ở đây).
const journals = path.join(ROOT, '.claude', 'runctl', 'journals');
const js = exists(journals) ? fs.readdirSync(journals).map(f => [f, readJson(path.join(journals, f))]) : [];
const running = js.filter(([, j]) => j?.state === 'running').map(([, j]) => j.run || '?');
if (running.length) notes.push(`Bỏ qua playwright-report/, test-results/, .playwright-mcp/ vì còn lượt đang chạy: ${running.join(', ')}`);
else for (const d of ['playwright-report', 'test-results', '.playwright-mcp']) add(path.join(ROOT, d), 'thư mục tạm của Playwright');
for (const [f, j] of js)
  if (j?.state === 'finished' && j.finished && now - Date.parse(j.finished) > 7 * DAY) add(path.join(journals, f), 'lượt chạy đã finished quá 7 ngày');

// Bỏ mục nằm trong mục khác đã có trong plan
plan.sort((a, b) => a.path.length - b.path.length);
const final = plan.filter((x, i) => !plan.slice(0, i).some(y => x.path.startsWith(y.path + path.sep) || x.path === y.path));
const total = final.reduce((n, x) => n + x.bytes, 0);
const mb = n => `${(n / 1024 / 1024).toFixed(1)} MB`;

if (APPLY) for (const x of final) fs.rmSync(safe(x.path), { recursive: true, force: true });

if (args.includes('--json')) {
  console.log(JSON.stringify({ apply: APPLY, total, items: final.map(x => ({ ...x, path: path.relative(ROOT, x.path) })), stale, skipped, notes }, null, 2));
} else {
  console.log(`# Dọn folder — ${APPLY ? 'ĐÃ XOÁ' : 'chạy thử (thêm --apply để xoá)'}: ${final.length} mục, ${mb(total)}`);
  for (const x of final) console.log(`- ${path.relative(ROOT, x.path)} (${mb(x.bytes)}) — ${x.why}`);
  if (notes.length) console.log('\n' + notes.map(n => `> ${n}`).join('\n'));
  if (skipped.length) console.log('\n## Bỏ qua (chưa xong, thêm --force nếu chắc chắn)\n' + skipped.map(s => `- ${s.key}: ${s.phase}`).join('\n'));
  if (stale.length) console.log('\n## Chưa xong, không đổi quá 30 ngày (hỏi người dùng, không tự xoá)\n' + stale.map(s => `- ${s.key}: ${s.phase}, ${s.days} ngày`).join('\n'));
}
