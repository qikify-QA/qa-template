// Kiểm cleanup.mjs trên một repo giả: chỉ xoá file tạm, không bao giờ đụng tests/ và test-data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../cleanup.mjs');
const repo = () => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-'));
  tmps.push(r);
  const w = (p, c = 'x') => { fs.mkdirSync(path.dirname(path.join(r, p)), { recursive: true }); fs.writeFileSync(path.join(r, p), c); };
  w('runs/P-1/state.json', JSON.stringify({ phase: 'prod-verified' }));
  for (const f of ['context.md', 'review.json', 'testcases.draft.json', 'analysis.md', 'results.md', 'data.json']) w(`runs/P-1/${f}`);
  w('runs/P-1/bugs.json', JSON.stringify([{ bugId: 'B1', status: 'To Do', evidence: ['evidence/P-1/TC-9-open.png'] }, { bugId: 'B2', status: 'Done', evidence: ['evidence/P-1/TC-8-fixed.png'] }]));
  w('evidence/P-1/TC-9-open.png'); w('evidence/P-1/TC-8-fixed.png'); w('evidence/P-1/render-review/TC-7-a.png');
  w('runs/P-2/state.json', JSON.stringify({ phase: 'executing' })); w('runs/P-2/context.md'); w('evidence/P-2/a.png');
  w('runs/_lessons.jsonl');
  w('tests/prod/specs/order.spec.ts'); w('tests/prod/manifest.json'); w('tests/api/P-1.spec.ts');
  w('test-data/photo/pet-1000x1000.jpg'); w('test-data/README.md');
  w('playwright-report/index.html'); w('.playwright-mcp/shot.png');
  w('.claude/runctl/journals/old.json', JSON.stringify({ state: 'finished', finished: '2020-01-01T00:00:00Z' }));
  w('.claude/runctl/journals/pending.json', JSON.stringify({ state: 'finished-with-pending', finished: '2020-01-01T00:00:00Z' }));
  return r;
};
const tmps = [];
test.after(() => tmps.forEach(t => fs.rmSync(t, { recursive: true, force: true })));
const run = (r, ...a) => spawnSync('node', [SCRIPT, ...a], { encoding: 'utf8', env: { ...process.env, QA_CLEAN_ROOT: r } });
const has = (r, p) => fs.existsSync(path.join(r, p));

test('chạy thử không xoá gì', () => {
  const r = repo();
  const out = run(r, '--json');
  assert.equal(out.status, 0, out.stderr);
  const j = JSON.parse(out.stdout);
  assert.ok(j.items.some(i => i.path === 'runs/P-1/context.md'));
  assert.ok(has(r, 'runs/P-1/context.md') && has(r, 'playwright-report/index.html'));
});

test('--apply: xoá file tạm của issue xong, giữ file chính, ảnh BUG chưa Done, tests/, test-data/', () => {
  const r = repo();
  assert.equal(run(r, '--apply').status, 0);
  for (const p of ['runs/P-1/context.md', 'evidence/P-1/TC-8-fixed.png',
    'evidence/P-1/render-review', 'playwright-report', '.playwright-mcp', '.claude/runctl/journals/old.json']) assert.ok(!has(r, p), `còn ${p}`);
  for (const p of ['runs/P-1/review.json', 'runs/P-1/testcases.draft.json', 'runs/P-1/analysis.md', 'runs/P-1/results.md', 'runs/P-1/data.json', 'runs/P-1/bugs.json', 'runs/P-1/state.json',
    'evidence/P-1/TC-9-open.png', 'runs/P-2/context.md', 'evidence/P-2/a.png', 'runs/_lessons.jsonl',
    'tests/prod/specs/order.spec.ts', 'tests/prod/manifest.json', 'tests/api/P-1.spec.ts', 'test-data/photo/pet-1000x1000.jpg',
    'test-data/README.md', '.claude/runctl/journals/pending.json']) assert.ok(has(r, p), `mất ${p}`);
});

test('issue chỉ định mà chưa xong thì bỏ qua', () => {
  const r = repo();
  const j = JSON.parse(run(r, 'P-2', '--json').stdout);
  assert.deepEqual(j.skipped.map(s => s.key), ['P-2']);
  assert.ok(!j.items.some(i => i.path.startsWith('runs/P-2') || i.path.startsWith('evidence/P-2')));
});

test('ảnh BUG mở trong evidence production cũ được giữ, ở mọi issue', () => {
  const r = repo();
  const w = (p, c = 'x') => { fs.mkdirSync(path.dirname(path.join(r, p)), { recursive: true }); fs.writeFileSync(path.join(r, p), c); };
  w('runs/P-5/state.json', JSON.stringify({ phase: 'prod-failed' }));
  w('runs/P-5/bugs.json', JSON.stringify([{ bugId: 'B9', status: 'To Do', evidence: ['evidence/P-5/prod-2026-01-01/TC-1-fail.png', 'evidence/PROD-2026-01-01/TC-2-fail.png'] }]));
  w('evidence/P-5/prod-2026-01-01/TC-1-fail.png'); w('evidence/P-5/prod-2026-01-01/other.png');
  w('evidence/PROD-2026-01-01/TC-2-fail.png'); w('evidence/PROD-2026-01-01/x.png'); w('runs/PROD-2026-01-01/script-results.jsonl');
  w('evidence/P-10/prod-2026-01-01/y.png');
  assert.equal(run(r, '--apply').status, 0);
  for (const p of ['evidence/P-5/prod-2026-01-01/TC-1-fail.png', 'evidence/PROD-2026-01-01/TC-2-fail.png']) assert.ok(has(r, p), `mất ${p}`);
  for (const p of ['evidence/P-5/prod-2026-01-01/other.png', 'evidence/PROD-2026-01-01/x.png', 'runs/PROD-2026-01-01', 'evidence/P-10/prod-2026-01-01']) assert.ok(!has(r, p), `còn ${p}`);
});

test('còn lượt đang chạy thì không dọn thư mục chung; key lạ báo lỗi gọn', () => {
  const r = repo();
  fs.writeFileSync(path.join(r, '.claude/runctl/journals/live.json'), JSON.stringify({ run: 'P-2-run-01', state: 'running' }));
  const j = JSON.parse(run(r, '--json').stdout);
  assert.ok(!j.items.some(i => i.path === 'playwright-report' || i.path === '.playwright-mcp'));
  assert.match(j.notes.join(), /P-2-run-01/);
  const bad = run(r, '..');
  assert.equal(bad.status, 2); assert.match(bad.stderr, /key không hợp lệ/); assert.doesNotMatch(bad.stderr, /at /);
});
