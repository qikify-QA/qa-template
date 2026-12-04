// Kiểm lessons.mjs trên runs/ giả.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lessons.mjs');
const runs = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-'));
const run = (...args) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, QA_RUNS_DIR: runs, QA_PRODUCT: 'shop' } });

test('add, dedup, list theo object và kind', () => {
  let r = run('add', JSON.stringify({ kind: 'testcase', key: 'P-1', objects: ['cart'], trigger: 'review', wrong: 'thiếu case biên', lesson: 'BR có giới hạn số thì thêm case đúng biên và biên+1' }));
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /L1 đã ghi/);
  r = run('add', JSON.stringify({ kind: 'testcase', key: 'P-2', objects: ['checkout'], lesson: 'BR có giới hạn số thì thêm case đúng biên và biên+1.' }));
  assert.match(r.stdout, /L1 đã có, seen=2/);
  run('add', JSON.stringify({ kind: 'analysis', objects: ['order'], lesson: 'Đổi giá thì xét IA email xác nhận đơn' }));
  run('add', JSON.stringify({ kind: 'testcase', scope: 'process', lesson: 'Step không dùng chữ verify' }));
  r = run('list', '--kind', 'testcase', '--objects', 'cart');
  assert.match(r.stdout, /L1 \[testcase·x2\] \[cart, checkout\]/);
  assert.match(r.stdout, /L3 \[testcase·process\]/);
  assert.doesNotMatch(r.stdout, /L2/);
  r = run('list', '--kind', 'analysis', '--objects', 'cart');
  assert.match(r.stdout, /không có bài học/);
});

test('block cần đủ signal/fix/verify; chờ xác nhận không vào CCR', () => {
  let r = run('add', JSON.stringify({ kind: 'block', signal: 'API 302 về login' }));
  assert.equal(r.status, 2);
  r = run('add', JSON.stringify({ kind: 'block', signal: 'Cart không cập nhật sau khi đổi tiền tệ', fix: 'full reload', verify: 'giá theo tiền tệ mới', needsConfirm: true }));
  assert.match(r.stdout, /L4 đã ghi/);
  assert.match(run('list', '--kind', 'block').stdout, /chờ xác nhận/);
  assert.doesNotMatch(run('list', '--for-ccr').stdout, /L4/);
  assert.match(run('list', '--for-ccr').stdout, /L1/);
  run('mark', 'L4', '--confirmed');
  assert.match(run('list', '--for-ccr').stdout, /L4/);
  run('mark', 'L1', 'L4', '--status', 'ccr-sent', '--ref', 'PRP-9');
  assert.doesNotMatch(run('list', '--for-ccr').stdout, /L1|L4/);
  run('mark', 'L1', '--status', 'merged');
  assert.doesNotMatch(run('list').stdout, /L1 /);
});

test('for-skill: process lặp từ 2 lần', () => {
  assert.doesNotMatch(run('list', '--for-skill').stdout, /L3/);
  run('add', JSON.stringify({ kind: 'testcase', scope: 'process', lesson: 'step không dùng chữ Verify' }));
  assert.match(run('list', '--for-skill').stdout, /L3/);
});
