#!/usr/bin/env node
/**
 * Đưa file test-data kiểu cũ vào kho mới (test-data/README.md): file nằm trong thư mục theo mã issue, nằm thẳng ở gốc
 * test-data/, hoặc chưa có dòng Index. Không tốn token.
 *
 *   node scripts/qa/test_data_scan.mjs              # chỉ đề xuất: file → thư mục mục đích + tên theo quy ước, kèm lý do
 *   node scripts/qa/test_data_scan.mjs --json
 *   node scripts/qa/test_data_scan.mjs --apply [--only <đường dẫn cũ>,…]   # sau khi QA duyệt: chuyển file + thêm dòng Index
 *
 * Đề xuất theo đuôi file, dung lượng và từ khoá trong tên; không đoán được thì ghi "?" để QA chọn. QA muốn đổi thư mục/tên
 * của một file thì tự chuyển file đó (rồi thêm dòng Index) và bỏ nó khỏi --only. Không ghi đè file đã có, không xoá file nào;
 * thư mục cũ trống sau khi chuyển thì để nguyên.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT as REPO } from './lib.mjs';

const ROOT = path.resolve(process.env.QA_CLEAN_ROOT || REPO);
const TD = path.join(ROOT, 'test-data');
const README = process.env.QA_TEST_DATA_INDEX || path.join(TD, 'README.md');
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const only = (() => { const i = args.indexOf('--only'); return i >= 0 ? new Set(String(args[i + 1] || '').split(',').filter(Boolean)) : null; })();
const ISSUE = /^[A-Z][A-Z0-9]+-\d+$/;

const index = fs.existsSync(README) ? fs.readFileSync(README, 'utf8') : '';
const indexed = new Set([...index.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map(m => m[1]));

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
  const p = path.join(d, e.name);
  if (e.name.startsWith('.')) return [];
  return e.isDirectory() ? walk(p) : [p];
});

function dims(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20), 'PNG'];
  if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') return [buf.readUInt16LE(6), buf.readUInt16LE(8), 'GIF'];
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const t = buf.toString('ascii', 12, 16);
    if (t === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3), 'WEBP'];
    if (t === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff, 'WEBP'];
    if (t === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1, 'WEBP']; }
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    for (let i = 2; i + 9 < buf.length;) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5), 'JPEG'];
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return [null, null, 'JPEG'];
  }
  return [null, null, null];
}

const IMG = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'bmp', 'tif', 'tiff']);
function suggest(rel, bytes, ext, real, name) {
  const n = name.toLowerCase();
  const claimed = { jpg: 'JPEG', jpeg: 'JPEG', png: 'PNG', webp: 'WEBP', gif: 'GIF' }[ext];
  if (/(xss|script|traversal|malicious|evil|payload)/.test(n)) return ['security', 'tên gợi ý file độc hại'];
  if (bytes === 0 || /(fake|corrupt|broken|not-image|invalid|wrong-ext)/.test(n) || (claimed && real && claimed !== real) || (IMG.has(ext) && !real && ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) || ext === 'txt')
    return ['file-format', 'file rỗng / hỏng / sai đuôi'];
  if (['psd'].includes(ext)) return ['psd', 'đuôi .psd'];
  if (['svg', 'ai', 'eps', 'pdf'].includes(ext)) return ['vector', `đuôi .${ext}`];
  if (['ttf', 'otf', 'woff', 'woff2'].includes(ext)) return ['assets/fonts', 'file font'];
  if (ext === 'zip') return ['?', 'zip: chọn thư mục theo mục đích (vd assets/clipart/bulk-upload)'];
  if (IMG.has(ext)) {
    if (/exif/.test(n)) return ['exif', 'tên có exif'];
    if (/grid/.test(n)) return ['layout', 'ảnh lưới'];
    if (bytes >= 10 * 1024 * 1024 || /(large|oversize|\d+mb)/.test(n)) return ['file-size/large', 'dung lượng lớn'];
    if (bytes < 10 * 1024 && !/(thumb|icon|logo)/.test(n)) return ['file-size/small', 'dung lượng < 10 KB'];
    if (/(thumb|logo|icon)/.test(n)) return ['assets/thumbnail', 'tên có thumb/logo/icon'];
    if (/(clipart|sticker)/.test(n)) return ['assets/clipart', 'tên có clipart/sticker'];
    if (/mockup/.test(n)) return ['assets/mockup', 'tên có mockup'];
    if (!['jpg', 'jpeg', 'png'].includes(ext)) return ['file-format', `định dạng .${ext}`];
    return ['photo', 'ảnh thường'];
  }
  return ['?', `chưa có quy tắc cho .${ext}`];
}

const slug = s => s.replace(/[A-Z][A-Z0-9]+-\d+/g, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  .replace(/(^|[^a-z0-9])(qa|tc\d+)(?=[^a-z0-9]|$)/g, '$1').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'file';

const rows = [];
for (const abs of fs.existsSync(TD) ? walk(TD) : []) {
  const rel = path.relative(TD, abs).split(path.sep).join('/');
  if (rel === 'README.md') continue;
  const parts = rel.split('/');
  const misplaced = parts.length === 1 || parts.slice(0, -1).some(p => ISSUE.test(p));
  if (!misplaced && indexed.has(rel)) continue;
  const bytes = fs.statSync(abs).size;
  const ext = path.extname(abs).slice(1).toLowerCase();
  const fd = fs.openSync(abs, 'r'); const head = Buffer.alloc(Math.min(bytes, 256 * 1024)); fs.readSync(fd, head, 0, head.length, 0); fs.closeSync(fd);
  const [w, h, real] = dims(head);
  const base = path.basename(abs, path.extname(abs));
  const [dir, why] = misplaced ? suggest(rel, bytes, ext, real, base) : [parts.slice(0, -1).join('/'), 'đã đúng thư mục, chỉ thiếu dòng Index'];
  let name = slug(base);
  if (w && h && !name.includes(`${w}x${h}`)) name += `-${w}x${h}`;
  if (bytes >= 1024 * 1024 && !/\d+mb/.test(name)) name += `-${Math.round(bytes / 1024 / 1024)}mb`;
  const to = misplaced ? (dir === '?' ? null : `${dir}/${name}.${ext || 'bin'}`) : rel;
  rows.push({ from: rel, to, why, bytes, format: real || ext.toUpperCase(), w, h });
}

const fmtSize = b => b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const done = [];
if (APPLY) {
  if (!/^## Index/m.test(index)) { console.error('test_data_scan: README.md chưa có mục ## Index'); process.exit(2); }
  let text = index.replace(/\n*$/, '\n');
  for (const r of rows) {
    if (only && !only.has(r.from)) continue;
    if (!r.to) continue;
    const src = path.join(TD, r.from), dst = path.join(TD, r.to);
    if (r.from !== r.to) {
      if (fs.existsSync(dst)) { done.push({ ...r, skipped: 'đích đã có file' }); continue; }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.renameSync(src, dst);
    }
    if (!text.includes(`| \`${r.to}\` |`)) {
      const mp = r.w && r.h ? (r.w * r.h / 1e6).toFixed(2) : '—';
      text += `| \`${r.to}\` | ${r.to.split('/').slice(0, -1).join('/')} | ${r.format} | ${r.w && r.h ? `${r.w}×${r.h}` : '—'} | ${fmtSize(r.bytes)} | ${mp} | ? | ? | chuyển từ \`${r.from}\` | ${new Date().toISOString().slice(0, 10)} | — |\n`;
    }
    done.push(r);
  }
  fs.writeFileSync(README, text);
}

if (args.includes('--json')) console.log(JSON.stringify({ apply: APPLY, rows, done }, null, 2));
else if (!rows.length) console.log('# Kho test-data: không có file nào cần chuyển hay thiếu Index');
else {
  console.log(`# Kho test-data — ${APPLY ? `đã xử lý ${done.length} file` : `${rows.length} file cần duyệt (thêm --apply để chuyển + ghi Index)`}`);
  console.log('| File hiện tại | Đề xuất | Lý do | Dung lượng |\n|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.from} | ${r.to || '? (QA chọn thư mục)'} | ${r.why} | ${fmtSize(r.bytes)} |`);
  if (APPLY) for (const d of done.filter(d => d.skipped)) console.log(`- Bỏ qua ${d.from}: ${d.skipped}`);
  console.log('\nCột Chủ đề và EXIF của dòng Index mới để "?": điền khi biết.');
}
