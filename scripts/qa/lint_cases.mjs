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
 * Ma trận cấu hình: dòng `| V1 | <biến> | <giá trị, giá trị…> | BR2 | <phủ> | <nguồn danh sách> |` trong analysis.md.
 * Cột "phủ" = `mỗi giá trị` (mặc định) hoặc `đại diện: a, b — <lý do + nguồn>`. Case khai `values: ["V1=sepia"]`
 * (hoặc `V1=*` = case chạy lần lượt mọi giá trị). Giá trị phải phủ mà không case nào khai là LỖI, không phải cảnh báo.
 * Kết hợp / chuyển trạng thái: dòng `| K1 | decision|state|pairwise | <điều kiện> | BR2 | <kết quả> |`; case khai `values: ["K1"]`.
 * Mỗi K phải có case (lỗi). BR có số ở cột Ràng buộc (min/max/≤/giới hạn) mà không có case [Boundary] → cảnh báo.
 *
 * Lỗi (exit 1): thiếu field, scenario không mở đầu bằng [Loại], Scope ref / mã A,Q không tồn tại, nhãn lạ, expected không có nguồn mà không gắn
 * expected-unconfirmed, case mang mã Q chưa trả lời (ô "Trả lời" của dòng Q trống / chữ giữ chỗ / thiếu ô) mà không gắn
 * expected-unconfirmed, case mang mã Q đã trả lời mà source không nhắc Qn, sai thứ tự priority hoặc số ID nháp (D01, D02…), trùng ID.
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

// Ma trận cấu hình (V): biến → giá trị phải phủ.
const splitVals = t => String(t || '').split(/[,;]/).map(x => x.replace(/[`*]/g, '').trim()).filter(Boolean);
const vkey = v => v.toLowerCase();
const matrix = new Map();
const matrixErrors = [];
for (const line of (read('analysis.md') || '').split('\n')) {
  const m = line.match(/^\|\s*\**(V\d+)\**\s*\|(.*)\|\s*$/);
  if (!m) continue;
  const [name = '', valsText = '', br = '', mode = '', src = ''] = m[2].split('|').map(x => x.trim());
  const values = splitVals(valsText);
  const v = { code: m[1], name, values, br: [...br.matchAll(/BR\d+/g)].map(x => x[0]), mode, src, required: values, rep: false };
  if (!values.length || /…|\.\.\.|\betc\b|v\.v|\bvân vân\b|\bcác loại\b|\bvd\b|\be\.g\./i.test(valsText))
    matrixErrors.push([m[1], 'liệt kê đủ từng giá trị (không "…", "etc", "vd"); lấy từ UI/API staging hoặc knowledge']);
  if (!src) matrixErrors.push([m[1], 'thiếu nguồn danh sách giá trị (probe staging — <chỗ>, qa-knowledge <kb_id>, AC…)']);
  if (!v.br.length) matrixErrors.push([m[1], 'thiếu BR mà biến này thuộc về']);
  const rep = mode.match(/^(?:đại diện|dai dien|rep)\s*:\s*([^—]*?)\s*(?:—|--)\s*(.*)$/i);
  if (rep) {
    v.rep = true;
    v.required = splitVals(rep[1]);
    if (!rep[2].trim()) matrixErrors.push([m[1], 'gộp "đại diện" phải ghi lý do + nguồn (vì sao các giá trị cho cùng kết quả)']);
    for (const r of v.required) if (!values.some(x => vkey(x) === vkey(r))) matrixErrors.push([m[1], `giá trị đại diện "${r}" không có trong danh sách`]);
    if (!v.required.length) matrixErrors.push([m[1], 'gộp "đại diện" nhưng không nêu giá trị đại diện']);
  } else if (/^(?:đại diện|dai dien|rep)\b/i.test(mode)) matrixErrors.push([m[1], 'cột phủ phải là "mỗi giá trị" hoặc "đại diện: a, b — <lý do + nguồn>"']);
  matrix.set(m[1], v);
}
const combos = new Map();
for (const line of (read('analysis.md') || '').split('\n')) {
  const m = line.match(/^\|\s*\**(K\d+)\**\s*\|(.*)\|\s*$/);
  if (!m) continue;
  const [kind = '', cond = '', br = '', expect = ''] = m[2].split('|').map(x => x.trim());
  const k = { code: m[1], kind: kind.toLowerCase(), cond, br: [...br.matchAll(/BR\d+/g)].map(x => x[0]), cases: [] };
  if (!['decision', 'state', 'pairwise'].includes(k.kind)) matrixErrors.push([m[1], 'loại phải là decision / state / pairwise']);
  if (!cond) matrixErrors.push([m[1], 'thiếu điều kiện kết hợp / chuyển trạng thái']);
  if (!k.br.length) matrixErrors.push([m[1], 'thiếu BR']);
  if (!expect) matrixErrors.push([m[1], 'thiếu kết quả mong đợi (hoặc mã A/Q)']);
  combos.set(m[1], k);
}
const decCodes = new Set([...dec.values()].flatMap(s => [...s]));
// Câu Q đã trả lời: ô cột "Trả lời" (vị trí lấy từ header bảng Blocking Questions) của dòng `| Q1 |` trong decisions.md
// có nội dung thật. Ô trống, chữ giữ chỗ (—, -, (chờ…), chờ, trống, TBD, N/A, pending) hoặc dòng thiếu ô so với header
// đều là CHƯA trả lời. Không có cột header bắt đầu bằng "Trả lời"/"Answer" (cột "Câu hỏi (trả lời đúng/sai)" không tính) thì dòng Q phải đủ 6 ô (đúng template) và lấy ô cuối.
const cellsOf = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
const PLACEHOLDER = /^(?:[-—–]+|\(.*\)|chờ.*|trống.*|tbd|n\/?a|pending|\?+)$/i;
const answeredQ = new Set();
{
  let header = null;
  const lines = (read('decisions.md') || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim().startsWith('|')) { header = null; continue; }
    if (/^\|[\s:|-]+\|\s*$/.test(line)) continue;
    if (/^\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) { header = cellsOf(line); continue; }
    const m = line.match(/^\|\s*\**(Q\d+)\**\s*\|/);
    if (!m) continue;
    const cells = cellsOf(line);
    const ansIdx = header ? header.findIndex(h => /^(?:trả lời|answer)/i.test(h)) : -1;
    let ans = '';
    if (ansIdx >= 0) { if (cells.length >= header.length) ans = cells[ansIdx] || ''; }
    else if (cells.length >= 6) ans = cells[cells.length - 1];
    if (ans && !PLACEHOLDER.test(ans)) answeredQ.add(m[1]);
  }
}

const LABELS = new Set(['expected-unconfirmed', 'env-blocked']);
const RANK = { Critical: 0, High: 0, Medium: 1, Low: 2 };
const list = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x).trim()).filter(Boolean);
const norm = s => String(s || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const errors = [];
const warnings = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);

for (const [code, msg] of matrixErrors) err(code, msg);
for (const v of [...matrix.values(), ...combos.values()]) for (const b of v.br) if (!scope.get('BR').has(b)) err(v.code, `trỏ tới ${b} nhưng analysis.md không có`);
const hits = new Map([...matrix.values()].map(v => [v.code, new Map(v.values.map(x => [vkey(x), []]))]));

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
  const openQ = codes.filter(q => q.startsWith('Q') && !answeredQ.has(q));
  if (openQ.length && !labels.includes('expected-unconfirmed')) err(id, `case mang mã ${openQ.join(', ')} chưa trả lời phải gắn expected-unconfirmed`);
  // Q đã trả lời mà case không gắn expected-unconfirmed: source phải nhắc Qn (expected đã đối chiếu với câu trả lời).
  if (!labels.includes('expected-unconfirmed')) for (const q of codes.filter(q => q.startsWith('Q') && answeredQ.has(q)))
    if (!new RegExp(`\\b${q}\\b`).test(source)) err(id, `case mang mã ${q} đã trả lời: source phải nhắc ${q} (expected theo câu trả lời)`);

  const vals = list(c.values);
  for (const pv of vals) {
    if (/^K\d+$/.test(pv)) {
      const k = combos.get(pv);
      if (!k) err(id, `${pv} không có trong bảng kết hợp/trạng thái của analysis.md`);
      else if (!k.cases.includes(c.internalId || id)) k.cases.push(c.internalId || id);
      continue;
    }
    const m = pv.match(/^(V\d+)\s*=\s*(.+)$/);
    if (!m) { err(id, `values "${pv}" phải dạng V1=<giá trị>, V1=* hoặc K1`); continue; }
    const v = matrix.get(m[1]);
    if (!v) { err(id, `${m[1]} không có trong ma trận cấu hình của analysis.md`); continue; }
    const want = m[2].trim() === '*' ? v.values : [m[2].trim()];
    for (const x of want) {
      const h = hits.get(v.code).get(vkey(x));
      if (!h) err(id, `${v.code} không có giá trị "${x}" (danh sách: ${v.values.join(', ')})`);
      else if (!h.includes(c.internalId || id)) h.push(c.internalId || id);
    }
    if (v.br.length && !refs.some(r => v.br.includes(r))) warn(id, `khai ${v.code} nhưng Scope ref không có ${v.br.join('/')}`);
  }

  const tag = String(c.scenario || '').match(/^\[(Security|Performance)\]/);
  if (tag && !refs.some(r => /^R\d+$/.test(r))) warn(id, `case [${tag[1]}] nên trỏ tới một mã R trong Risks`);
  if (String(c.expected || '').length > 220) warn(id, 'expected dài, viết lại ngắn gọn (một câu/cụm, verify được ngay)');
  if (String(c.scenario || '').length > 90) warn(id, 'scenario dài, dùng cụm từ ngắn');
  const k = `${[...refs].sort().join(',')}|${[...vals].sort().join(',')}|${norm(c.expected)}`;
  if (dupKey.has(k)) warn(id, `trùng với ${dupKey.get(k)} (cùng Scope ref, cùng expected) — gộp hoặc bỏ`);
  else dupKey.set(k, c.internalId || id);
});
if (!ONLY_ANALYSIS) for (const code of [...scope.get('BR'), ...scope.get('IA')]) if (!byRef.get(code).length) warn(code, 'chưa có case nào (ghi lý do trong báo cáo nếu cố ý: env, out of scope, gộp vào case khác)');

if (!ONLY_ANALYSIS) for (const v of matrix.values()) for (const x of v.required) {
  const h = hits.get(v.code).get(vkey(x));
  if (h && !h.length) err(v.code, `giá trị "${x}" (${v.name}) chưa có case nào — thêm case hoặc khai vào values của case chạy chung`);
}

if (!ONLY_ANALYSIS) for (const k of combos.values()) if (!k.cases.length) err(k.code, `${k.kind} "${k.cond}" chưa có case nào`);
// Boundary: BR có ràng buộc số mà không có case [Boundary].
const brRows = new Map((read('analysis.md') || '').split('\n').filter(l => /^\|\s*\**BR\d+/.test(l)).map(l => [l.match(/BR\d+/)[0], l.split('|')[3] || '']));
if (!ONLY_ANALYSIS) for (const [br, cons] of brRows)
  if (/\b(min|max|tối đa|tối thiểu|giới hạn|limit)\b|[≤≥<>]\s*\d|\d+\s*(ký tự|chars?|MB|KB|px|files?|items?)/i.test(cons)
      && !cases.some(c => !c.dropped && /^\[Boundary\]/.test(c.scenario || '') && list(c.scopeRef).includes(br)))
    warn(br, `ràng buộc "${cons.trim()}" có ngưỡng mà chưa có case [Boundary] (dưới / đúng / trên ngưỡng)`);

const coverage = [...byRef.entries()].map(([code, ids]) => ({ code, cases: ids }));
const configCoverage = [...matrix.values()].map(v => ({ code: v.code, name: v.name, mode: v.rep ? 'đại diện' : 'mỗi giá trị',
  values: v.values.map(x => ({ value: x, required: v.required.some(r => vkey(r) === vkey(x)), cases: hits.get(v.code).get(vkey(x)) })) }));
if (args.includes('--json')) {
  console.log(JSON.stringify({ key: KEY, cases: cases.length, errors, warnings, coverage, configCoverage, combos: [...combos.values()].map(({ code, kind, cond, cases }) => ({ code, kind, cond, cases })) }, null, 2));
} else {
  const out = [];
  if (ONLY_ANALYSIS) out.push(`# Lint analysis — ${KEY}: ${ticketCodes.size} AC/C, ${errors.length} lỗi, ${warnings.length} cảnh báo`);
  else {
    out.push(`# Lint test case — ${KEY}: ${cases.length} case, ${errors.length} lỗi, ${warnings.length} cảnh báo`, '', '| Scope ref | Case |', '|---|---|');
    for (const { code, cases: ids } of coverage) out.push(`| ${code} | ${ids.join(', ') || '—'} |`);
    if (configCoverage.length) {
      out.push('', '| Biến cấu hình | Giá trị | Case |', '|---|---|---|');
      for (const v of configCoverage) for (const x of v.values)
        out.push(`| ${v.code} ${v.name} | ${x.value} | ${x.cases.join(', ') || (x.required ? '— (THIẾU)' : '— (gộp đại diện)')} |`);
    }
    if (combos.size) {
      out.push('', '| Kết hợp / trạng thái | Điều kiện | Case |', '|---|---|---|');
      for (const k of combos.values()) out.push(`| ${k.code} ${k.kind} | ${k.cond} | ${k.cases.join(', ') || '— (THIẾU)'} |`);
    }
  }
  if (errors.length) out.push('', '## Lỗi (sửa hết trước khi review)', ...errors.map(e => `- ${e}`));
  if (warnings.length) out.push('', '## Cảnh báo', ...warnings.map(w => `- ${w}`));
  console.log(out.join('\n'));
}
process.exit(errors.length ? 1 : 0);
