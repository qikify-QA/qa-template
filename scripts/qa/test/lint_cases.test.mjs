// Kiểm lint_cases.mjs trên runs/<KEY>/ giả.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lint_cases.mjs');
const runs = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-cases-'));

const ANALYSIS = `## Requirement Analysis — PROJ-1
### 2. Business Rules
| Mã | Rule | Ràng buộc | Nguồn |
|---|---|---|---|
| BR1 | Lưu tên | max 50 | AC #1 |
| BR2 | Báo lỗi khi trống | required | AC #2 |
### 3. Impacted Areas
| Mã | key | Đường ảnh hưởng | Trạng thái |
|---|---|---|---|
| IA1 | profile/edit-name | dùng chung form | Confirmed |
### 5. Risks
| Mã | Rủi ro | Loại |
|---|---|---|
| R1 | XSS ở tên | security |
`;
const DECISIONS = `### Assumptions
| Mã | Giả định | Căn cứ | Phụ thuộc | Trả lời |
|---|---|---|---|---|
| A1 | Tên được trim | … | BR1 | |
### Blocking Questions
Không có.
`;
const tc = (n, extra = {}) => ({ internalId: `D${String(n).padStart(2, '0')}`, scenario: '[Happy] Save name', priority: 'High', steps: ['Nhập tên', 'Lưu'], expected: `Tên ${n} được lưu`, scopeRef: ['BR1'], source: 'AC #1', ...extra });
const setup = (key, cases) => {
  const d = path.join(runs, key);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'analysis.md'), ANALYSIS);
  fs.writeFileSync(path.join(d, 'decisions.md'), DECISIONS);
  fs.writeFileSync(path.join(d, 'testcases.draft.json'), JSON.stringify({ cases }));
};
const lint = key => {
  const r = spawnSync('node', [SCRIPT, key, '--json'], { encoding: 'utf8', env: { ...process.env, QA_RUNS_DIR: runs } });
  return { code: r.status, ...JSON.parse(r.stdout) };
};

test('lô hợp lệ: không lỗi, có bảng coverage', () => {
  setup('PROJ-1', [
    tc(1),
    tc(2, { scenario: '[Validation] Empty name', expected: 'Lỗi "Required"', scopeRef: ['BR2'], source: 'AC #2' }),
    tc(3, { scenario: '[Regression] Edit form', priority: 'Medium', scopeRef: ['IA1'], source: 'qa-knowledge KB-3' }),
    tc(4, { scenario: '[Security] XSS in name', priority: 'Low', scopeRef: ['R1'], source: '', labels: ['expected-unconfirmed'] }),
  ]);
  const r = lint('PROJ-1');
  assert.equal(r.code, 0, r.errors.join('\n'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.coverage.find(c => c.code === 'BR2').cases, ['D02']);
});

test('bắt Scope ref lạ, mã A/Q không có, nguồn thiếu, nhãn lạ', () => {
  setup('PROJ-2', [
    tc(1, { internalId: 'D01', scopeRef: ['BR9'] }),
    tc(2, { source: '', labels: [] }),
    tc(3, { source: 'A2', codes: ['A2'], labels: ['expected-unconfirmed'] }),
    tc(4, { labels: ['maybe'] }),
  ].map((c, i) => ({ ...c, internalId: `D${String(i + 1).padStart(2, '0')}` })));
  const r = lint('PROJ-2');
  assert.equal(r.code, 1);
  const all = r.errors.join('\n');
  assert.match(all, /BR9 không có trong analysis/);
  assert.match(all, /không có nguồn/);
  assert.match(all, /A2 không có trong decisions/);
  assert.match(all, /nhãn "maybe"/);
});

test('bắt sai thứ tự priority, sai số ID, env-blocked không ở cuối', () => {
  setup('PROJ-3', [
    tc(1, { priority: 'Medium' }),
    tc(2, { priority: 'High', expected: 'khác' }),
    tc(5, { labels: ['env-blocked'], expected: 'x' }),
    tc(4, { priority: 'Low', expected: 'y' }),
  ]);
  const all = lint('PROJ-3').errors.join('\n');
  assert.match(all, /sai thứ tự/);
  assert.match(all, /ID nháp phải là D03/);
  assert.match(all, /env-blocked phải xếp cuối/);
});

test('cảnh báo case trùng và BR/IA chưa có case, source dựa vào A mà thiếu codes', () => {
  setup('PROJ-4', [tc(1, { expected: 'Lưu OK' }), tc(2, { expected: 'lưu ok', source: 'AC #1, A1' })]);
  const r = lint('PROJ-4');
  assert.match(r.warnings.join('\n'), /D02: trùng với D01/);
  assert.match(r.warnings.join('\n'), /BR2: chưa có case/);
  assert.match(r.warnings.join('\n'), /IA1: chưa có case/);
  assert.match(r.errors.join('\n'), /source dựa vào A1 nhưng codes không có A1/);
});

const TICKET = `## Ticket — PROJ-1
### Acceptance criteria
| Mã | Nguyên văn |
|---|---|
| AC1 | Tên tối đa 50 ký tự |
| AC2 | Tên trống thì báo lỗi |
### Quyết định trong comment
| Mã | Ai, ngày | Nguyên văn |
|---|---|---|
| C1 | PO 2026-12-01 | Không đổi trang mobile |
`;
const lintAnalysis = (key, ticket, analysis = ANALYSIS) => {
  const d = path.join(runs, key);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'analysis.md'), analysis);
  fs.writeFileSync(path.join(d, 'decisions.md'), DECISIONS);
  if (ticket) fs.writeFileSync(path.join(d, 'ticket.md'), ticket);
  const r = spawnSync('node', [SCRIPT, key, '--analysis', '--json'], { encoding: 'utf8', env: { ...process.env, QA_RUNS_DIR: runs } });
  return { code: r.status, ...JSON.parse(r.stdout) };
};

test('--analysis: mọi AC/C có chỗ trong analysis thì qua', () => {
  const r = lintAnalysis('PROJ-10', TICKET, ANALYSIS + '### 4. Out of Scope\n- Trang mobile — C1\n');
  assert.equal(r.code, 0, r.errors.join('\n'));
});

test('--analysis: bắt AC/C bị bỏ sót và BR trỏ tới AC không có', () => {
  const r = lintAnalysis('PROJ-11', TICKET, ANALYSIS.replace('| AC #2 |', '| AC7 |'));
  assert.equal(r.code, 1);
  const all = r.errors.join('\n');
  assert.match(all, /AC2: chưa có BR/);
  assert.match(all, /C1: chưa có BR/);
  assert.match(all, /BR2: trỏ tới AC7/);
});

test('--analysis: thiếu ticket.md là lỗi, lint case thường chỉ cảnh báo', () => {
  assert.equal(lintAnalysis('PROJ-12', null).code, 1);
  setup('PROJ-13', [tc(1), tc(2, { expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' }), tc(3, { priority: 'Medium', scopeRef: ['IA1'] })]);
  const r = lint('PROJ-13');
  assert.equal(r.code, 0, r.errors.join('\n'));
  assert.ok(r.warnings.some(w => w.startsWith('ticket.md')));
});

test('scenario phải mở đầu bằng loại case', () => {
  setup('PROJ-5', [tc(1, { scenario: 'Save name' }), tc(2, { scenario: '[Smoke] Save', expected: 'khác' }), tc(3, { scenario: '[E2E] Save → list', expected: 'z' })]);
  const all = lint('PROJ-5').errors.join('\n');
  assert.match(all, /D01: scenario phải mở đầu bằng loại case/);
  assert.match(all, /D02: scenario phải mở đầu bằng loại case/);
  assert.doesNotMatch(all, /D03: scenario/);
});

test('--analysis: AC chỉ nhắc ở Tóm tắt hay Risks thì chưa tính là phủ', () => {
  const analysis = '### 1. Tóm tắt\nTicket có AC2, C1.\n' + ANALYSIS.replace('| AC #2 |', '| — |').replace('| security |', '| security, liên quan AC2 C1 |');
  const r = lintAnalysis('PROJ-14', TICKET, analysis);
  const all = r.errors.join('\n');
  assert.match(all, /AC2: chưa có BR/);
  assert.match(all, /C1: chưa có BR/);
});

test('case thêm sau (added) đi tiếp số cuối, không xét thứ tự priority', () => {
  const base = [tc(1), tc(2, { expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' }), tc(3, { priority: 'Medium', scopeRef: ['IA1'] })];
  setup('PROJ-15', [...base, tc(4, { added: true, expected: 'Tên 4 mới' })]);
  let r = lint('PROJ-15');
  assert.equal(r.code, 0, r.errors.join('\n'));
  setup('PROJ-16', [...base, tc(7, { added: true, expected: 'x' })]);
  assert.match(lint('PROJ-16').errors.join('\n'), /ID nháp phải là D04 \(case thêm sau/);
  setup('PROJ-17', [base[0], tc(2, { added: true, expected: 'x' }), tc(3, { priority: 'Medium', scopeRef: ['IA1'] })]);
  assert.match(lint('PROJ-17').errors.join('\n'), /lô đầu phải đứng trước/);
});

test('output thường: mỗi lỗi một dòng', () => {
  setup('PROJ-18', [tc(2), tc(5)]);
  const r = spawnSync('node', [SCRIPT, 'PROJ-18'], { encoding: 'utf8', env: { ...process.env, QA_RUNS_DIR: runs } });
  const lines = r.stdout.split('\n');
  assert.ok(lines.includes('## Lỗi (sửa hết trước khi review)'));
  assert.ok(lines.filter(l => l.startsWith('- D')).length >= 2);
});

test('case dropped giữ số ID, không bị lint nội dung', () => {
  setup('PROJ-19', [tc(1), tc(2, { expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' }), tc(3, { priority: 'Low', scopeRef: ['BR9'], dropped: true }), tc(4, { priority: 'Medium', scopeRef: ['IA1'] })]);
  const r = lint('PROJ-19');
  assert.equal(r.code, 0, r.errors.join('\n'));
});

test('lô nháp format cũ (TC-PROJ-001, chưa có [Loại]) vẫn qua; case dropped không bị bắt nhãn loại', () => {
  setup('PROJ-20', [tc(1, { internalId: 'TC-PROJ-001', scenario: 'Save name' }), tc(2, { internalId: 'TC-PROJ-002', scenario: 'Empty name', expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' })]);
  assert.equal(lint('PROJ-20').code, 0, lint('PROJ-20').errors.join('\n'));
  setup('PROJ-21', [tc(1), tc(2, { expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' }), tc(3, { scenario: 'no tag', dropped: true })]);
  assert.doesNotMatch(lint('PROJ-21').errors.join('\n'), /D03: scenario/);
});

const MATRIX = `| V1 | Image effect | none, grayscale, sepia, blur | BR1 | mỗi giá trị | probe staging — dropdown Effect |
| V2 | Shape | circle, square, heart | BR1 | đại diện: square — cùng hàm crop (comment Dev 2026-12-01) | qa-knowledge KB-9 |
| K1 | decision | effect=blur + shape=heart | BR1 | Blur giữ viền heart |
`;
const setupMatrix = (key, cases, matrix = MATRIX) => {
  setup(key, cases);
  const f = path.join(runs, key, 'analysis.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('### 3. Impacted Areas', matrix + '### 3. Impacted Areas'));
};

test('ma trận cấu hình: phủ đủ mọi giá trị, đại diện và kết hợp thì qua', () => {
  setupMatrix('PROJ-30', [
    tc(1, { values: ['V1=*', 'V2=square'] }),
    tc(2, { scenario: '[Edge] Blur on heart', expected: 'Viền giữ nguyên', values: ['K1'] }),
    tc(3, { scenario: '[Boundary] Name 50/51 chars', expected: '51 bị chặn' }),
    tc(4, { scenario: '[Validation] Empty name', expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' }),
  ]);
  const r = lint('PROJ-30');
  assert.equal(r.code, 0, r.errors.join('\n'));
  assert.deepEqual(r.configCoverage[0].values.map(v => v.cases), [['D01'], ['D01'], ['D01'], ['D01']]);
  assert.equal(r.configCoverage[1].values.find(v => v.value === 'heart').required, false);
});

test('ma trận cấu hình: giá trị chưa có case, kết hợp chưa có case là lỗi; thiếu Boundary là cảnh báo', () => {
  setupMatrix('PROJ-31', [tc(1, { values: ['V1=sepia', 'V2=square'] }), tc(2, { expected: 'x', values: ['V1=glow'] })]);
  const r = lint('PROJ-31');
  assert.equal(r.code, 1);
  const all = r.errors.join('\n');
  assert.match(all, /V1: giá trị "none"/);
  assert.match(all, /V1: giá trị "blur"/);
  assert.match(all, /không có giá trị "glow"/);
  assert.match(all, /K1: decision/);
  assert.doesNotMatch(all, /V2: giá trị "heart"/);
  assert.match(r.warnings.join('\n'), /BR1: ràng buộc "max 50"/);
});

test('ma trận cấu hình: danh sách không đủ, đại diện không lý do là lỗi', () => {
  setupMatrix('PROJ-32', [tc(1)], `| V1 | Effect | sepia, blur, … | BR1 | mỗi giá trị | probe |
| V2 | Shape | circle, square | BR1 | đại diện: square — | probe |
| V3 | Font | a | BR9 | mỗi giá trị | |
`);
  const all = lint('PROJ-32').errors.join('\n');
  assert.match(all, /V1: liệt kê đủ/);
  assert.match(all, /V2: gộp "đại diện" phải ghi lý do/);
  assert.match(all, /V3: thiếu nguồn/);
  assert.match(all, /V3: trỏ tới BR9/);
});

// Câu Q đã trả lời / chưa trả lời: đọc cột "Trả lời" theo header bảng Blocking Questions.
const Q_HEAD = `### Blocking Questions
| Mã | Câu hỏi (trả lời đúng/sai) | Đề xuất | Căn cứ | Ảnh hưởng nếu khác đề xuất | Trả lời (ai, ngày) |
|---|---|---|---|---|---|
`;
const withQ = (key, qRow, caseExtra) => {
  setup(key, [tc(1, caseExtra), tc(2, { expected: 'Lỗi', scopeRef: ['BR2'], source: 'AC #2' }), tc(3, { priority: 'Medium', scopeRef: ['IA1'] })]);
  fs.writeFileSync(path.join(runs, key, 'decisions.md'), DECISIONS.replace('### Blocking Questions\nKhông có.\n', Q_HEAD + qRow + '\n'));
  return lint(key);
};
const QCASE = { codes: ['Q1'], source: 'AC #1, Q1' };

test('Q đã trả lời: case mang Q không cần expected-unconfirmed', () => {
  const r = withQ('PROJ-30', '| Q1 | Max 50? | Có | AC | BR1 | Có (PO, 2026-12-15) |', QCASE);
  assert.equal(r.code, 0, r.errors.join('\n'));
});

test('Q chưa trả lời (ô trống) vẫn bắt gắn expected-unconfirmed', () => {
  const r = withQ('PROJ-31', '| Q1 | Max 50? | Có | AC | BR1 | |', QCASE);
  assert.ok(r.errors.some(e => /Q1 chưa trả lời/.test(e)), r.errors.join('\n'));
});

test('dòng Q thiếu ô Trả lời, hoặc ô ghi chữ giữ chỗ, là chưa trả lời', () => {
  for (const [i, row] of ['| Q1 | Max 50? | Có | AC | BR1 |', '| Q1 | Max 50? | Có | AC | BR1 | — |', '| Q1 | Max 50? | Có | AC | BR1 | (chờ) |', '| Q1 | Max 50? | Có | AC | BR1 | TBD |'].entries()) {
    const r = withQ(`PROJ-3${2 + i}`, row, QCASE);
    assert.ok(r.errors.some(e => /Q1 chưa trả lời/.test(e)), `${row}\n${r.errors.join('\n')}`);
  }
});

test('Q đã trả lời mà source không nhắc Qn là lỗi', () => {
  const r = withQ('PROJ-36', '| Q1 | Max 50? | Có | AC | BR1 | Có (PO, 2026-12-15) |', { codes: ['Q1'], source: 'AC #1' });
  assert.ok(r.errors.some(e => /đã trả lời: source phải nhắc Q1/.test(e)), r.errors.join('\n'));
});
