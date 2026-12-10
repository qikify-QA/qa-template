// Kiểm test_data_scan.mjs: đề xuất chuyển file kiểu cũ vào kho theo mục đích, --apply chuyển + ghi Index, không ghi đè.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test_data_scan.mjs');
const tmps = [];
test.after(() => tmps.forEach(t => fs.rmSync(t, { recursive: true, force: true })));
const png = (w, h) => { const b = Buffer.alloc(40); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return Buffer.concat([b, Buffer.alloc(20000)]); };
const repo = () => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'tdscan-')); tmps.push(r);
  const w = (p, c) => { fs.mkdirSync(path.dirname(path.join(r, 'test-data', p)), { recursive: true }); fs.writeFileSync(path.join(r, 'test-data', p), c); };
  w('README.md', '# kho\n\n## Index\n\n| File | Loại |\n|---|---|\n| `photo/pet-dog-portrait-1000x1325.png` | photo |\n');
  w('photo/pet-dog-portrait-1000x1325.png', png(1000, 1325));
  w('QVD-199/Cat Photo.png', png(800, 600));
  w('qa-not-image.txt', 'hello');
  w('qa-fake-image.png', 'not a png');
  w('QIK-2299/brand.svg', '<svg/>');
  w('exif-6/kept-but-unindexed.png', png(10, 10));
  return r;
};
const run = (r, ...a) => spawnSync('node', [SCRIPT, ...a, '--json'], { encoding: 'utf8', env: { ...process.env, QA_CLEAN_ROOT: r } });

test('đề xuất thư mục theo mục đích và tên theo quy ước, bỏ qua file đã đúng chỗ + có Index', () => {
  const r = repo();
  const j = JSON.parse(run(r).stdout);
  const to = Object.fromEntries(j.rows.map(x => [x.from, x.to]));
  assert.equal(to['QVD-199/Cat Photo.png'], 'photo/cat-photo-800x600.png');
  assert.equal(to['qa-not-image.txt'], 'file-format/not-image.txt');
  assert.equal(to['qa-fake-image.png'], 'file-format/fake-image.png');
  assert.equal(to['QIK-2299/brand.svg'], 'vector/brand.svg');
  assert.equal(to['exif-6/kept-but-unindexed.png'], 'exif-6/kept-but-unindexed.png');
  assert.ok(!('photo/pet-dog-portrait-1000x1325.png' in to));
  assert.ok(fs.existsSync(path.join(r, 'test-data/QVD-199/Cat Photo.png')), 'chạy thử không được chuyển file');
});

test('--apply --only: chỉ chuyển file đã duyệt, thêm dòng Index, không ghi đè', () => {
  const r = repo();
  fs.mkdirSync(path.join(r, 'test-data/vector'), { recursive: true });
  fs.writeFileSync(path.join(r, 'test-data/vector/brand.svg'), 'existing');
  const j = JSON.parse(run(r, '--apply', '--only', 'QVD-199/Cat Photo.png,QIK-2299/brand.svg').stdout);
  assert.ok(fs.existsSync(path.join(r, 'test-data/photo/cat-photo-800x600.png')));
  assert.ok(fs.existsSync(path.join(r, 'test-data/qa-not-image.txt')), 'file không duyệt phải giữ nguyên');
  assert.equal(fs.readFileSync(path.join(r, 'test-data/vector/brand.svg'), 'utf8'), 'existing');
  assert.ok(j.done.some(d => d.from === 'QIK-2299/brand.svg' && d.skipped));
  const idx = fs.readFileSync(path.join(r, 'test-data/README.md'), 'utf8');
  assert.match(idx, /\| `photo\/cat-photo-800x600\.png` \| photo \| PNG \| 800×600 \|.*chuyển từ `QVD-199\/Cat Photo\.png`/);
});
