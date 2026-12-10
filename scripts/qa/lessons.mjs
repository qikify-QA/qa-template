#!/usr/bin/env node
/**
 * Sổ bài học: ghi lại lỗi phân tích / test case bị bắt (lint, reviewer, QA sửa) và cách gỡ block chưa có trong
 * troubleshooting, để lượt sau tránh, rồi chuyển vào qa-knowledge (CCR khối C) hoặc vào skill (process).
 * File: runs/_lessons.jsonl (máy local, không commit; đích cuối là knowledge hoặc skill, không phải file này).
 *
 *   node scripts/qa/lessons.mjs add '<json>'
 *       json: { kind: analysis|testcase|block, scope: product|process, key, objects: [..], trigger: lint|review|qa|block,
 *               wrong: "<sai gì, 1 dòng>", lesson: "<lần sau làm gì, 1 dòng>",          // analysis/testcase
 *               signal, fix, verify,                                                   // block
 *               needsConfirm: true  // đụng business rule, quyền, hoặc tiêu chí Pass }
 *       Trùng (cùng product + kind + lesson/signal) → tăng `seen`, thêm key, không thêm dòng.
 *   node scripts/qa/lessons.mjs list [--kind a,b] [--objects a,b] [--max 15] [--json]
 *       Bài học còn hiệu lực (pending / ccr-sent / proposed) của product: process + product-wide + khớp object.
 *   node scripts/qa/lessons.mjs list --for-ccr --key <KEY> [--objects a,b]
 *       scope product, pending, không còn chờ xác nhận, và liên quan task: ghi từ task này (key) hoặc trùng object
 *       của task (IA). Bài học không liên quan để lại cho CCR của task khác.
 *   node scripts/qa/lessons.mjs list --for-skill    # scope process, pending, seen >= 2
 *   node scripts/qa/lessons.mjs list --unconfirmed  # needsConfirm chưa được xác nhận
 *   node scripts/qa/lessons.mjs mark <id..> [--status ccr-sent|proposed|merged|rejected] [--ref <proposal/commit>] [--confirmed]
 *
 * Product: --product, mặc định QA_PRODUCT (env hoặc .env).
 * Ghi đồng thời (nhiều agent song song): add/mark khoá file `_lessons.jsonl.lock` quanh đoạn đọc-sửa-ghi và ghi qua
 * file tạm + rename, nên không mất dòng và không để lại dòng JSON hỏng.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILE = path.join(process.env.QA_RUNS_DIR || path.join(ROOT, 'runs'), '_lessons.jsonl');
const OPEN = new Set(['pending', 'ccr-sent', 'proposed']);
const KINDS = new Set(['analysis', 'testcase', 'block']);

const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = name => { const i = argv.indexOf(`--${name}`); return i < 0 ? undefined : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const csv = v => (typeof v === 'string' ? v.split(',').map(s => s.trim()).filter(Boolean) : []);
const die = (msg, code = 2) => { console.error(msg); process.exit(code); };

function envProduct() {
  if (process.env.QA_PRODUCT) return process.env.QA_PRODUCT;
  const p = path.join(ROOT, '.env');
  if (!fs.existsSync(p)) return undefined;
  const m = fs.readFileSync(p, 'utf8').match(/^QA_PRODUCT\s*=\s*["']?([^"'#\s]+)/m);
  return m && m[1];
}
const product = opt('product') || envProduct();

const load = () => {
  if (!fs.existsSync(FILE)) return [];
  const rows = [];
  fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).forEach((l, i) => {
    try { rows.push(JSON.parse(l)); } catch { console.error(`Bỏ qua dòng ${i + 1} hỏng trong ${FILE}`); }
  });
  return rows;
};
const save = rows => {
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  fs.renameSync(tmp, FILE);
};
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function withLock(fn) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const lock = `${FILE}.lock`;
  const t0 = Date.now();
  for (;;) {
    try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmSync(lock, { force: true }); continue; } } catch { continue; }
      if (Date.now() - t0 > 30000) die(`Không lấy được khoá ${lock} sau 30s (xoá file đó nếu không còn lệnh nào đang chạy)`);
      sleep(20 + Math.random() * 30);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { force: true }); }
}
const norm = s => String(s || '').toLowerCase().replace(/[`"'.,;:()]/g, '').replace(/\s+/g, ' ').trim();
const today = () => new Date().toISOString().slice(0, 10);

function add() {
  let L;
  try { L = JSON.parse(argv[1] || ''); } catch { die("add cần một JSON: node scripts/qa/lessons.mjs add '{...}'"); }
  if (!KINDS.has(L.kind)) die(`kind phải là ${[...KINDS].join('|')}`);
  const scope = L.scope || 'product';
  if (!['product', 'process'].includes(scope)) die('scope phải là product|process');
  const text = L.kind === 'block' ? L.signal : L.lesson;
  if (!text) die(L.kind === 'block' ? 'block cần signal, fix, verify' : 'cần lesson (lần sau làm gì)');
  if (L.kind === 'block' && !(L.fix && L.verify)) die('block cần signal, fix, verify');
  const prod = scope === 'process' ? null : (L.product || product);
  if (scope === 'product' && !prod) die('Không biết product: đặt QA_PRODUCT hoặc truyền --product');
  withLock(() => addLocked(L, scope, text, prod));
}

function addLocked(L, scope, text, prod) {
  const rows = load();
  const dup = rows.find(r => r.kind === L.kind && r.product === prod && r.status !== 'rejected' && norm(r.kind === 'block' ? r.signal : r.lesson) === norm(text));
  if (dup) {
    dup.seen = (dup.seen || 1) + 1;
    if (L.key && !dup.keys.includes(L.key)) dup.keys.push(L.key);
    for (const o of L.objects || []) if (!dup.objects.includes(o)) dup.objects.push(o);
    dup.lastSeen = today();
    save(rows);
    console.log(`${dup.id} đã có, seen=${dup.seen}`);
    return;
  }
  const id = `L${rows.reduce((m, r) => Math.max(m, Number(r.id.slice(1)) || 0), 0) + 1}`;
  const row = {
    id, kind: L.kind, scope, product: prod, objects: L.objects || [], keys: L.key ? [L.key] : [], trigger: L.trigger || (L.kind === 'block' ? 'block' : 'review'),
    ...(L.kind === 'block' ? { signal: L.signal, fix: L.fix, verify: L.verify } : { wrong: L.wrong || '', lesson: L.lesson }),
    needsConfirm: !!L.needsConfirm, confirmed: false, status: 'pending', seen: 1, created: today(), lastSeen: today(),
  };
  rows.push(row);
  save(rows);
  console.log(`${id} đã ghi`);
}

function select(rows) {
  const kinds = csv(opt('kind'));
  const objs = csv(opt('objects'));
  const forCcr = opt('for-ccr'), forSkill = opt('for-skill'), unconf = opt('unconfirmed');
  const key = typeof opt('key') === 'string' ? opt('key') : null;
  if (forCcr && !key) die('--for-ccr cần --key <KEY> (chỉ lấy bài học liên quan task này)');
  return rows.filter(r => {
    if (r.scope === 'product' && product && r.product !== product) return false;
    if (kinds.length && !kinds.includes(r.kind)) return false;
    if (forCcr) return r.scope === 'product' && r.status === 'pending' && (!r.needsConfirm || r.confirmed)
      && ((r.keys || []).includes(key) || (r.objects || []).some(o => objs.includes(o)));
    if (forSkill) return r.scope === 'process' && r.status === 'pending' && (r.seen || 1) >= 2;
    if (unconf) return OPEN.has(r.status) && r.needsConfirm && !r.confirmed;
    if (!OPEN.has(r.status)) return false;
    if (objs.length && r.objects.length && !r.objects.some(o => objs.includes(o))) return false;
    return true;
  }).sort((a, b) => (b.seen || 1) - (a.seen || 1) || a.id.localeCompare(b.id, 'en', { numeric: true }));
}

function list() {
  const max = Number(opt('max')) || 15;
  const all = select(load());
  const rows = all.slice(0, max);
  if (opt('json')) { console.log(JSON.stringify(rows, null, 2)); return; }
  if (!rows.length) { console.log('(không có bài học)'); return; }
  for (const r of rows) {
    const tag = [r.kind, r.scope === 'process' ? 'process' : null, (r.seen || 1) > 1 ? `x${r.seen}` : null].filter(Boolean).join('·');
    const conf = r.needsConfirm && !r.confirmed ? ' (chờ xác nhận: chỉ gợi ý, không dùng làm tiêu chí Pass)' : '';
    const obj = r.objects.length ? ` [${r.objects.join(', ')}]` : '';
    const body = r.kind === 'block' ? `Dấu hiệu: ${r.signal} → Xử lý: ${r.fix} → Xác minh: ${r.verify}` : r.lesson;
    console.log(`${r.id} [${tag}]${obj} ${body}${conf}`);
  }
  if (all.length > rows.length) console.log(`… còn ${all.length - rows.length} bài học (--max để xem thêm)`);
}

function mark() {
  const ids = argv.slice(1).filter((a, i, arr) => /^L\d+$/.test(a) && !(arr[i - 1] || '').startsWith('--'));
  if (!ids.length) die('mark cần ít nhất một id (L1, L2…)');
  const status = opt('status');
  if (status !== undefined && !['pending', 'ccr-sent', 'proposed', 'merged', 'rejected'].includes(status)) die('status không hợp lệ');
  withLock(() => markLocked(ids, status));
}

function markLocked(ids, status) {
  const rows = load();
  for (const id of ids) {
    const r = rows.find(x => x.id === id);
    if (!r) die(`Không có ${id}`);
    if (status) r.status = status;
    if (typeof opt('ref') === 'string') r.ref = opt('ref');
    if (opt('confirmed')) r.confirmed = true;
    r.updated = today();
  }
  save(rows);
  console.log(`Đã cập nhật ${ids.join(', ')}`);
}

if (cmd === 'add') add();
else if (cmd === 'list') list();
else if (cmd === 'mark') mark();
else die('Dùng: node scripts/qa/lessons.mjs add|list|mark … (xem đầu file)');
