#!/usr/bin/env node
/**
 * Kiểm lô test case nháp trước khi review và tạo lên Testlane. Không tốn token: mọi lỗi cấu trúc bắt ở đây,
 * để reviewer chỉ phải xét nội dung, và lô không phải quay lại nhiều vòng.
 *
 *   node scripts/qa/lint_cases.mjs <KEY>            # đọc runs/<KEY>/testcases.draft.json, analysis.md, decisions.md
 *   node scripts/qa/lint_cases.mjs <KEY> --json     # in kết quả dạng JSON
 *   node scripts/qa/lint_cases.mjs <KEY> --analysis # chỉ kiểm analysis.md với ticket.md (chạy cuối bước phân tích)
 *
 * Độ phủ ticket: mọi dòng `| AC1 |` / `| C1 |` trong ticket.md phải được nhắc (AC1, AC #1, C1) ở cột Nguồn (cột cuối)
 * của dòng BR, mục Out of Scope của analysis.md, hoặc một dòng `| A1 |`/`| Q1 |` của decisions.md. BR trỏ tới AC/C không có trong ticket.md là lỗi.
 *
 * Mã định nghĩa: dòng bảng bắt đầu bằng `| BR1 |`, `| IA1 |`, `| R1 |` trong analysis.md và `| A1 |`, `| Q1 |`
 * trong decisions.md (đúng format của skill qa-requirement-analysis).
 *
 * Lỗi (exit 1): thiếu field, scenario không mở đầu bằng [Loại], Scope ref / mã A,Q không tồn tại, nhãn lạ, expected không có nguồn mà không gắn
 * expected-unconfirmed, sai thứ tự priority hoặc số ID nháp (D01, D02…), trùng ID.
 * Thứ tự priority + số ID liền mạch chỉ xét lô đầu. Case thêm sau khi lô đã lên Testlane (vd case chờ Q, case bổ sung
 * sau Gate 1) gắn `"added": true`, đứng cuối file và đi tiếp số cuối; không đánh số lại case đã có. Case thành thừa
 * (Q trả lời xong không cần nữa) gắn `"dropped": true` thay vì xoá khỏi draft, để số ID của case khác giữ nguyên.
 * Cảnh báo: BR/IA chưa có case, case trùng (cùng Scope ref + cùng expected), expected/scenario quá dài,
 * case Security/Performance không trỏ tới mã R.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const KEY = args.find(a => !a.startsWith('--'));
if (!KEY) { console.error('Dùng: node scripts/qa/lint_cases.mjs <KEY> [--json]'); process.exit(2); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(process.env.QA_RUNS_DIR || path.join(ROOT, 'runs'), KEY);
const read = f => { const p = path.join(dir, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };

const ONLY_ANALYSIS = args.includes('--analysis');
let cases = [];
if (!ONLY_ANALYSIS) {
  const draftText = read('testcases.draft.json');
  if (draftText === null) { console.error(`Không có ${path.join(dir, 'testcases.draft.json')}`); process.exit(2); }
  let draft;
  try { draft = JSON.parse(draftText); } catch (e) { console.error(`testcases.draft.json không phải JSON hợp lệ: ${e.message}`); process.exit(2); }
  cases = Array.isArray(draft) ? draft : draft.cases || [];
}

const defined = (text, prefixes) => {
  const out = new Map(prefixes.map(p => [p, new Set()]));
  for (const m of (text || '').matchAll(new RegExp(`^\\|\\s*\\**(${prefixes.join('|')})(\\d+)\\**\\s*\\|`, 'gm'))) out.get(m[1]).add(`${m[1]}${m[2]}`);
  return out;
};
const scope = defined(read('analysis.md'), ['BR', 'IA', 'R']);
const dec = defined(read('decisions.md'), ['A', 'Q']);
const scopeCodes = new Set([...scope.values()].flatMap(s => [...s]));
const decCodes = new Set([...dec.values()].flatMap(s => [...s]));

const LABELS = new Set(['expected-unconfirmed', 'env-blocked']);
const RANK = { Critical: 0, High: 0, Medium: 1, Low: 2 };
const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x).trim()).filter(Boolean);
const norm = s => String(s || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const errors = [];
const warnings = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);

if (!scopeCodes.size) err('analysis.md', 'không đọc được mã BR/IA/R nào (thiếu file hoặc bảng không bắt đầu bằng `| BR1 |`)');

// Độ phủ ticket: mỗi AC / comment quyết định phải có chỗ trong analysis (BR hoặc Out of Scope) hoặc decisions.
const ticketText = read('ticket.md');
const tk = defined(ticketText, ['AC', 'C']);
const ticketCodes = new Set([...tk.values()].flatMap(s => [...s]));
const cited = text => new Set([...(text || '').matchAll(/\b(AC|C)\s*#?\s*(\d+)\b/g)].map(m => `${m[1]}${m[2]}`));
const analysisText = read('analysis.md') || '';
// Chỉ tính chỗ chứng minh AC được xử lý: cột cuối (Nguồn) của dòng BR, mục Out of Scope, dòng bảng A/Q của decisions.
// AC chỉ được nhắc ở Tóm tắt hay Risks không tính là đã phủ.
const lastCell = line => { const cells = line.split('|').map(x => x.trim()).filter(Boolean); return cells[cells.length - 1] || ''; };
const brSources = analysisText.split('\n').filter(l => /^\|\s*\**BR\d+/.test(l)).map(lastCell).join('\n');
const section = (text, re) => {
  const lines = (text || '').split('\n');
  const i = lines.findIndex(l => /^#{1,6}\s/.test(l) && re.test(l));
  if (i < 0) return '';
  const lvl = lines[i].match(/^#+/)[0].length;
  const j = lines.findIndex((l, k) => k > i && /^#{1,6}\s/.test(l) && l.match(/^#+/)[0].length <= lvl);
  return lines.slice(i + 1, j < 0 ? undefined : j).join('\n');
};
const outOfScope = section(analysisText, /out of scope/i);
const decRows = (read('decisions.md') || '').split('\n').filter(l => /^\|\s*\**[AQ]\d+/.test(l)).join('\n');
const citedCodes = new Set([...cited(brSources), ...cited(outOfScope), ...cited(decRows)]);
if (ticketText === null) (ONLY_ANALYSIS ? err : warn)('ticket.md', 'chưa có (bước phân tích ghi AC + comment quyết định, đánh số AC1/C1)');
else {
  if (!ticketCodes.size) err('ticket.md', 'không đọc được dòng `| AC1 |` nào');
  for (const code of ticketCodes) if (!citedCodes.has(code)) err(code, 'chưa có BR, Out of Scope hay A/Q nào trỏ tới (bỏ sót yêu cầu của ticket?)');
  for (const line of analysisText.split('\n').filter(l => /^\|\s*\**BR\d+/.test(l)))
    for (const code of cited(line)) if (!ticketCodes.has(code)) err(line.match(/BR\d+/)[0], `trỏ tới ${code} nhưng ticket.md không có`);
}

// Lô nháp viết trước khi đổi sang mã D01 (TC-PROJ-001, scenario chưa có [Loại]): vẫn lint theo format cũ, không bắt nhãn loại.
const LEGACY = /^TC-[A-Za-z0-9]+-\d{3}$/.test(String(cases[0]?.internalId || ''));
const TYPES = ['Happy', 'Negative', 'Boundary', 'Validation', 'Edge', 'Regression', 'E2E', 'Security', 'Performance'];
const seenIds = new Set();
const byRef = new Map([...scopeCodes].map(c => [c, []]));
const dupKey = new Map();
let prevRank = -1;
let blockedSeen = false;
let lateSeen = false;
cases.forEach((c, i) => {
  const id = c.internalId || `#${i + 1}`;
  for (const f of ['internalId', 'scenario', 'priority', 'expected']) if (!String(c[f] ?? '').trim()) err(id, `thiếu ${f}`);
  if (!list(c.steps).length) err(id, 'thiếu steps');
  if (seenIds.has(c.internalId)) err(id, 'trùng internalId');
  seenIds.add(c.internalId);
  const want = LEGACY ? `TC-${KEY.split('-')[0]}-${String(i + 1).padStart(3, '0')}` : `D${String(i + 1).padStart(2, '0')}`;
  const late = c.added === true;
  if (late) lateSeen = true;
  else if (lateSeen) err(id, 'case của lô đầu phải đứng trước mọi case `added` (thêm sau)');
  if (c.internalId && c.internalId !== want)
    err(id, late ? `ID nháp phải là ${want} (case thêm sau đi tiếp số cuối, không đánh số lại case đã có)` : `ID nháp phải là ${want} (đánh số sau khi sắp theo priority, liền mạch từ ${LEGACY ? '001' : 'D01'})`);

  if (c.dropped) return; // case thừa sau khi Q được trả lời: giữ chỗ số ID, không tạo lên Testlane, không lint nội dung
  const type = String(c.scenario || '').match(/^\[([A-Za-z0-9]+)\]\s+\S/);
  if (!LEGACY && c.scenario && (!type || !TYPES.includes(type[1]))) err(id, `scenario phải mở đầu bằng loại case: [${TYPES.join('] [')}]`);
  if (!(c.priority in RANK)) err(id, `priority "${c.priority}" không hợp lệ (Critical/High/Medium/Low)`);
  const labels = list(c.labels);
  const codes = list(c.codes);
  const blocked = labels.includes('env-blocked');
  if (late) { /* case thêm sau: không xét thứ tự priority/env-blocked, chỉ cần đi tiếp số */ }
  else if (blocked) blockedSeen = true;
  else if (blockedSeen) err(id, 'case env-blocked phải xếp cuối lô');
  else if (c.priority in RANK) {
    if (RANK[c.priority] < prevRank) err(id, 'sai thứ tự: phải sắp High → Medium → Low');
    prevRank = Math.max(prevRank, RANK[c.priority]);
  }

  const refs = list(c.scopeRef);
  if (!refs.length) err(id, 'thiếu Scope ref');
  for (const r of refs) {
    if (!scopeCodes.has(r)) err(id, `Scope ref ${r} không có trong analysis.md`);
    else byRef.get(r).push(c.internalId || id);
  }
  for (const l of labels) if (!LABELS.has(l)) err(id, `nhãn "${l}" không hợp lệ (chỉ expected-unconfirmed, env-blocked)`);
  for (const q of codes) if (!decCodes.has(q)) err(id, `mã ${q} không có trong decisions.md`);
  const source = String(c.source ?? '').trim();
  if (!source && !labels.includes('expected-unconfirmed')) err(id, 'expected không có nguồn (source) mà không gắn expected-unconfirmed');
  for (const m of source.matchAll(/\b([AQ]\d+)\b/g)) if (!codes.includes(m[1])) err(id, `source dựa vào ${m[1]} nhưng codes không có ${m[1]}`);
  if (codes.some(q => q.startsWith('Q')) && !labels.includes('expected-unconfirmed')) err(id, 'case mang mã Q phải gắn expected-unconfirmed');

  const tag = String(c.scenario || '').match(/^\[(Security|Performance)\]/);
  if (tag && !refs.some(r => /^R\d+$/.test(r))) warn(id, `case [${tag[1]}] nên trỏ tới một mã R trong Risks`);
  if (String(c.expected || '').length > 220) warn(id, 'expected dài, viết lại ngắn gọn (một câu/cụm, verify được ngay)');
  if (String(c.scenario || '').length > 90) warn(id, 'scenario dài, dùng cụm từ ngắn');
  const k = `${[...refs].sort().join(',')}|${norm(c.expected)}`;
  if (dupKey.has(k)) warn(id, `trùng với ${dupKey.get(k)} (cùng Scope ref, cùng expected) — gộp hoặc bỏ`);
  else dupKey.set(k, c.internalId || id);
});
if (!ONLY_ANALYSIS) for (const code of [...scope.get('BR'), ...scope.get('IA')]) if (!byRef.get(code).length) warn(code, 'chưa có case nào (ghi lý do trong báo cáo nếu cố ý: env, out of scope, gộp vào case khác)');

const coverage = [...byRef.entries()].map(([code, ids]) => ({ code, cases: ids }));
if (args.includes('--json')) {
  console.log(JSON.stringify({ key: KEY, cases: cases.length, errors, warnings, coverage }, null, 2));
} else {
  if (ONLY_ANALYSIS) console.log(`# Lint analysis — ${KEY}: ${ticketCodes.size} AC/C, ${errors.length} lỗi, ${warnings.length} cảnh báo`);
  else {
    console.log(`# Lint test case — ${KEY}: ${cases.length} case, ${errors.length} lỗi, ${warnings.length} cảnh báo\n`);
    console.log('| Scope ref | Case |\n|---|---|');
    for (const { code, cases: ids } of coverage) console.log(`| ${code} | ${ids.join(', ') || '—'} |`);
  }
  if (errors.length) console.log(['', '## Lỗi (sửa hết trước khi review)', ...errors.map(e => `- ${e}`)].join('\n'));
  if (warnings.length) console.log(['', '## Cảnh báo', ...warnings.map(w => `- ${w}`)].join('\n'));
}
process.exit(errors.length ? 1 : 0);
