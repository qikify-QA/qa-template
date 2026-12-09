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
  r = run('add', JSON.stringify({ kind: 'block', signal: 'Cart không cập nhật sau khi đổi tiền tệ', fix: 'full reload', verify: 'giá theo tiền tệ mới', key: 'P-4', objects: ['cart'], needsConfirm: true }));
  assert.match(r.stdout, /L4 đã ghi/);
  assert.match(run('list', '--kind', 'block').stdout, /chờ xác nhận/);
  assert.equal(run('list', '--for-ccr').status, 2); // phải có --key
  assert.doesNotMatch(run('list', '--for-ccr', '--key', 'P-4').stdout, /L4/);
  // chỉ bài học liên quan task: ghi từ task này hoặc trùng object; L2 (order) không vào
  let out = run('list', '--for-ccr', '--key', 'P-2').stdout;
  assert.match(out, /L1/); assert.doesNotMatch(out, /L2/);
  out = run('list', '--for-ccr', '--key', 'P-9', '--objects', 'checkout').stdout;
  assert.match(out, /L1/); assert.doesNotMatch(out, /L2|L4/);
  assert.match(run('list', '--for-ccr', '--key', 'P-9', '--objects', 'payment').stdout, /không có bài học/);
  run('mark', 'L4', '--confirmed');
  assert.match(run('list', '--for-ccr', '--key', 'P-4').stdout, /L4/);
  run('mark', 'L1', 'L4', '--status', 'ccr-sent', '--ref', 'PRP-9');
  assert.doesNotMatch(run('list', '--for-ccr', '--key', 'P-4', '--objects', 'cart').stdout, /L1|L4/);
  run('mark', 'L1', '--status', 'merged');
  assert.doesNotMatch(run('list').stdout, /L1 /);
});

test('for-skill: process lặp từ 2 lần', () => {
  assert.doesNotMatch(run('list', '--for-skill').stdout, /L3/);
  run('add', JSON.stringify({ kind: 'testcase', scope: 'process', lesson: 'step không dùng chữ Verify' }));
  assert.match(run('list', '--for-skill').stdout, /L3/);
});

test('ghi song song không mất dòng', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-par-'));
  const { spawn } = await import('node:child_process');
  await Promise.all(Array.from({ length: 12 }, (_, i) => new Promise(res => {
    spawn('node', [SCRIPT, 'add', JSON.stringify({ kind: 'testcase', scope: 'process', lesson: `bài ${i}` })], { env: { ...process.env, QA_RUNS_DIR: dir } }).on('exit', res);
  })));
  const lines = fs.readFileSync(path.join(dir, '_lessons.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 12);
  assert.equal(new Set(lines.map(l => JSON.parse(l).id)).size, 12);
  assert.ok(!fs.existsSync(path.join(dir, '_lessons.jsonl.lock')));
});
