// Kiểm make_image.mjs: sinh đúng mục đích và bắt được ảnh rác. Cần Chromium của Playwright, không có thì bỏ qua.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = path.join(ROOT, 'scripts/qa/make_image.mjs');
const DIR = `test-data/_make_image_test_${process.pid}/photo`;
const INDEX = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mi-index-')), 'README.md');
fs.writeFileSync(INDEX, '# test\n\n## Index\n\n| File | Loại |\n|---|---|\n');
const run = (...a) => {
  const r = spawnSync('node', [SCRIPT, ...a], { encoding: 'utf8', cwd: ROOT, env: { ...process.env, QA_TEST_DATA_INDEX: INDEX } });
  return { code: r.status, err: r.stderr, out: r.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
};
let skip = false;
try { const { chromium } = await import('@playwright/test'); const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined }); await b.close(); }
catch { skip = 'không có Chromium của Playwright'; }

test('sinh theo mục đích và tự kiểm', { skip }, () => {
  let r = run('photo', '--subject', 'cat', '--out', `${DIR}/p.jpg`);
  assert.equal(r.code, 0, r.err); assert.equal(r.out[0].width, 1200); assert.equal(r.out[0].alpha, false);
  r = run('thumbnail', '--out', `${DIR}/t.png`, '--size', '300x300');
  assert.equal(r.code, 0, r.err); assert.ok(r.out[0].alpha && r.out[0].cornersTransparent);
  assert.equal(run('thumbnail', '--out', `${DIR}/t.jpg`).code, 2); // thumbnail không cho .jpg
  r = run('photo', '--out', `${DIR}/big.jpg`, '--edge', 'oversize:1MB');
  assert.equal(r.code, 0, r.err); assert.ok(r.out[0].bytes >= 1048576 && r.out[0].decoded);
  r = run('photo', '--out', `${DIR}/bad.png`, '--edge', 'corrupt');
  assert.equal(r.code, 0, r.err);
  assert.equal(run('check', `${DIR}/p.jpg`, '--expect', 'thumbnail').code, 1); // photo không đạt thumbnail
  // file biên kiểm lại được bằng đúng --edge lúc sinh
  assert.equal(run('check', `${DIR}/bad.png`, '--expect', 'photo').code, 1);
  assert.equal(run('check', `${DIR}/bad.png`, '--expect', 'photo', '--edge', 'corrupt').code, 0);
  assert.equal(run('check', `${DIR}/big.jpg`, '--expect', 'photo', '--edge', 'oversize:1MB').code, 0);
  assert.equal(run('check', `${DIR}/p.jpg`, '--expect', 'photo', '--edge', 'oversize:5MB').code, 1);
  r = run('thumbnail', '--out', `${DIR}/fake.jpg`, '--edge', 'fake-ext');
  assert.equal(r.code, 0, r.err);
  assert.equal(run('check', `${DIR}/fake.jpg`, '--expect', 'thumbnail', '--edge', 'fake-ext').code, 0);
});

test('check bắt ảnh nhiễu và ảnh một màu', { skip }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-'));
  const png = (f, w, h, px) => {
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px(x, y).forEach((v, k) => { raw[y * (w * 3 + 1) + 1 + x * 3 + k] = v; });
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(t), d]))); return Buffer.concat([l, Buffer.from(t), d, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
    fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  };
  png(`${tmp}/noise.png`, 200, 200, () => [0, 0, 0].map(() => Math.floor(Math.random() * 256)));
  png(`${tmp}/flat.png`, 200, 200, () => [200, 60, 60]);
  let r = run('check', `${tmp}/noise.png`, '--expect', 'photo');
  assert.equal(r.code, 1); assert.match(r.out[0].fail.join(), /nhiễu/);
  r = run('check', `${tmp}/flat.png`, '--expect', 'photo');
  assert.equal(r.code, 1); assert.match(r.out[0].fail.join(), /một màu/);
});

test('kho theo mục đích: không theo mã issue, không ghi đè, tự thêm dòng Index', { skip }, () => {
  assert.match(run('photo', '--out', `test-data/_make_image_test_${process.pid}/PROJ-12/x.jpg`).err, /mã issue/);
  assert.doesNotMatch(run('photo', '--out', `test-data/_make_image_test_${process.pid}/exif-6/x.jpg`).err, /mã issue/);
  assert.match(run('photo', '--out', 'test-data/x.jpg').err, /thư mục mục đích/);
  let r = run('photo', '--subject', 'mug', '--used', 'PROJ-1', '--out', `${DIR}/mug-red-photo-1200x800.jpg`);
  assert.equal(r.code, 0, r.err); assert.equal(r.out[0].indexed, true);
  const idx = fs.readFileSync(INDEX, 'utf8');
  assert.match(idx, /\| `_make_image_test_\d+\/photo\/mug-red-photo-1200x800\.jpg` \| _make_image_test_\d+\/photo \| JPEG \| 1200×800 \|.*\| photo, mug \| make_image\.mjs photo --subject mug \|.*\| PROJ-1 \|/);
  assert.match(run('photo', '--out', `${DIR}/mug-red-photo-1200x800.jpg`).err, /đã có trong kho/);
});

test.after(() => { fs.rmSync(path.join(ROOT, path.dirname(DIR)), { recursive: true, force: true }); fs.rmSync(path.dirname(INDEX), { recursive: true, force: true }); });
