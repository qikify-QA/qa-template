#!/usr/bin/env node
/**
 * Sinh ảnh test data THEO MỤC ĐÍCH của case, rồi tự kiểm ảnh đạt mục đích đó.
 * Không sinh ảnh nhiễu, ảnh một màu, hình khối vô nghĩa.
 *
 *   node scripts/qa/make_image.mjs <kind> --out test-data/<thư mục mục đích>/<tên>.<png|jpg|webp> [tuỳ chọn]
 *       Chỉ chạy khi người dùng đã đồng ý tạo file (test-data/README.md, mục Quy tắc).
 *       --out nằm trong kho test-data/ theo mục đích (photo/, layout/, file-size/large/…), không theo mã issue;
 *       file đã có thì không ghi đè (--force chỉ khi người dùng bảo thay file đó). Đạt kiểm tra thì tự thêm một dòng vào Index của test-data/README.md.
 *       --topic "<chủ đề>" (cột Chủ đề, mặc định theo kind/--subject)  --used <KEY> (cột Đã dùng ở)
 *   node scripts/qa/make_image.mjs check <file...> --expect <kind> [--size WxH] [--edge <như lúc sinh>]
 *       File biên (corrupt, fake-ext, oversize) kiểm lại bằng đúng --edge đã dùng khi sinh, để dùng lại được.
 *
 * kind:
 *   photo      ảnh chụp: nền cảnh (tường + mặt bàn), MỘT chủ thể rõ ở giữa, có bóng. Không trong suốt. Mặc định 1200x800 .jpg
 *   thumbnail  ảnh sản phẩm/clipart/sticker: chủ thể giữa, NỀN TRONG SUỐT, chừa lề. Mặc định 600x600 .png
 *   logo       biểu tượng + chữ (--text), nền trong suốt. Mặc định 512x512 .png
 *   grid       lưới có nhãn ô A1..J10, để so vị trí khi kiểm hiển thị. Mặc định 1000x1000 .png
 *
 * Tuỳ chọn: --size WxH  --subject mug|tshirt|cat|flower|gift  --color #hex  --text "Brand"  --label "TC-01"
 *   --edge oversize:<N>MB   ảnh hợp lệ nhưng file nặng >= N MB (png/jpg)
 *   --edge corrupt          file hỏng (cắt cụt, mất phần cuối)
 *   --edge fake-ext         nội dung khác đuôi file (vd PNG lưu thành .jpg)
 * Chỉ dùng --edge khi case kiểm đúng biên/lỗi đó.
 *
 * Mỗi file in một dòng JSON {file, ok, fail[], ...}. Exit 1 khi có file không đạt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const KINDS = {
  photo: { size: [1200, 800], ext: 'jpg' },
  thumbnail: { size: [600, 600], ext: 'png' },
  logo: { size: [512, 512], ext: 'png' },
  grid: { size: [1000, 1000], ext: 'png' },
};
const SUBJECT_COLOR = { mug: '#c0392b', tshirt: '#2e86de', cat: '#e67e22', flower: '#e84393', gift: '#16a085' };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// ---------- vẽ (SVG) ----------
function shade(hex, f) { // f<0 tối hơn, f>0 sáng hơn
  const n = parseInt(hex.slice(1), 16);
  const ch = [16, 8, 0].map((s) => (n >> s) & 255).map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Chủ thể trong hộp 200x200, đáy ở y≈190. */
function subjectSvg(name, c) {
  const d = shade(c, -0.35), l = shade(c, 0.45);
  switch (name) {
    case 'mug': return `
      <path d="M140 85 q42 0 42 38 q0 38 -42 38" fill="none" stroke="${d}" stroke-width="13"/>
      <rect x="40" y="62" width="104" height="128" rx="14" fill="${c}"/>
      <ellipse cx="92" cy="64" rx="52" ry="11" fill="${d}"/><ellipse cx="92" cy="66" rx="44" ry="7" fill="#5b3a29"/>
      <rect x="56" y="80" width="12" height="92" rx="6" fill="${l}" opacity=".6"/>`;
    case 'tshirt': return `
      <path d="M62 20 L20 42 L4 92 L36 102 L42 80 L42 190 L158 190 L158 80 L164 102 L196 92 L180 42 L138 20 Q100 52 62 20 Z" fill="${c}"/>
      <path d="M62 20 Q100 52 138 20 Q100 40 62 20 Z" fill="${d}"/>
      <path d="M42 80 L42 190 L60 190 L60 86 Z" fill="${d}" opacity=".35"/>`;
    case 'cat': return `
      <path d="M150 182 q40 -10 30 -60 q-4 -20 -18 -12 q10 30 -16 56 Z" fill="${d}"/>
      <ellipse cx="100" cy="140" rx="56" ry="50" fill="${c}"/>
      <circle cx="100" cy="72" r="40" fill="${c}"/>
      <path d="M66 52 L64 14 L94 38 Z M134 52 L136 14 L106 38 Z" fill="${c}"/>
      <path d="M70 46 L69 24 L86 38 Z M130 46 L131 24 L114 38 Z" fill="${l}"/>
      <ellipse cx="85" cy="72" rx="6" ry="9" fill="#222"/><ellipse cx="115" cy="72" rx="6" ry="9" fill="#222"/>
      <path d="M95 88 h10 l-5 6 Z" fill="#c0392b"/>
      <ellipse cx="100" cy="150" rx="28" ry="30" fill="${l}"/>`;
    case 'flower': return `
      <path d="M100 120 V60" stroke="#27ae60" stroke-width="7"/>
      <path d="M100 105 q-30 -6 -34 -28 q26 2 34 28 Z" fill="#2ecc71"/>
      ${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="100" cy="30" rx="17" ry="26" fill="${c}" transform="rotate(${a} 100 56)"/>`).join('')}
      <circle cx="100" cy="56" r="14" fill="#f9ca24"/>
      <path d="M58 120 H142 L130 190 H70 Z" fill="#b5651d"/><rect x="52" y="114" width="96" height="16" rx="4" fill="#a0522d"/>`;
    case 'gift': return `
      <rect x="30" y="78" width="140" height="112" rx="6" fill="${c}"/>
      <rect x="22" y="62" width="156" height="30" rx="6" fill="${d}"/>
      <rect x="90" y="62" width="20" height="128" fill="#f1c40f"/>
      <path d="M100 62 q-46 -40 -50 -8 q4 18 50 8 Z M100 62 q46 -40 50 -8 q-4 18 -50 8 Z" fill="#f1c40f"/>`;
    default: throw new Error(`--subject không hỗ trợ: ${name} (chọn: ${Object.keys(SUBJECT_COLOR).join(', ')})`);
  }
}

const esc = (s) => String(s).replace(/[<>&"]/g, (m) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m]));
const labelSvg = (W, H, t) => t ? `<g font-family="Arial,sans-serif" font-size="${Math.max(12, Math.round(H / 32))}">
  <rect x="${W * 0.02}" y="${H * 0.02}" width="${String(t).length * H / 52 + 16}" height="${H / 22}" rx="4" fill="#000" opacity=".55"/>
  <text x="${W * 0.02 + 8}" y="${H * 0.02 + H / 30}" fill="#fff">${esc(t)}</text></g>` : '';

function buildSvg(kind, W, H, o) {
  const subj = o.subject || 'mug';
  const c = o.color || SUBJECT_COLOR[subj] || '#c0392b';
  const place = (box) => { // đặt hộp 200x200 vào vùng box (x,y,w,h), giữ tỉ lệ
    const s = Math.min(box.w, box.h) / 200;
    return `transform="translate(${box.x + (box.w - 200 * s) / 2} ${box.y + (box.h - 200 * s) / 2}) scale(${s})"`;
  };
  let body = '';
  if (kind === 'photo') {
    const floor = H * 0.68, size = Math.min(W, H) * 0.62;
    const box = { x: (W - size) / 2, y: floor - size * 0.93, w: size, h: size };
    body = `<defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef1f4"/><stop offset="1" stop-color="#cfd6dd"/></linearGradient>
        <linearGradient id="table" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b08968"/><stop offset="1" stop-color="#7f5539"/></linearGradient>
        <radialGradient id="light" cx=".35" cy=".25" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
        <radialGradient id="shadow"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
      <rect width="${W}" height="${floor}" fill="url(#wall)"/>
      <rect y="${floor}" width="${W}" height="${H - floor}" fill="url(#table)"/>
      <rect y="${floor}" width="${W}" height="${H * 0.012}" fill="#000" opacity=".12"/>
      <ellipse cx="${W / 2}" cy="${floor + size * 0.02}" rx="${size * 0.42}" ry="${size * 0.07}" fill="url(#shadow)"/>
      <g ${place(box)}>${subjectSvg(subj, c)}</g>
      <rect width="${W}" height="${H}" fill="url(#light)"/>`;
  } else if (kind === 'thumbnail') {
    const p = Math.min(W, H) * 0.1;
    body = `<g ${place({ x: p, y: p, w: W - 2 * p, h: H - 2 * p })}>${subjectSvg(subj, c)}</g>`;
  } else if (kind === 'logo') {
    const t = esc(o.text || 'Brand'), fs = Math.min(H * 0.16, (W * 0.9) / Math.max(4, t.length) * 1.7);
    body = `<g transform="translate(${W / 2} ${H * 0.4})">
        <circle r="${Math.min(W, H) * 0.25}" fill="${c}"/>
        <path d="M${-Math.min(W, H) * 0.12} ${Math.min(W, H) * 0.08} L0 ${-Math.min(W, H) * 0.14} L${Math.min(W, H) * 0.12} ${Math.min(W, H) * 0.08} Z" fill="#fff"/></g>
      <text x="${W / 2}" y="${H * 0.86}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${fs}" fill="${shade(c, -0.4)}">${t}</text>`;
  } else if (kind === 'grid') {
    const n = 10, cw = W / n, ch = H / n;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
      body += `<rect x="${k * cw}" y="${r * ch}" width="${cw}" height="${ch}" fill="${(r + k) % 2 ? '#f4f6f8' : '#ffffff'}" stroke="#9aa5b1" stroke-width="1"/>
        <text x="${k * cw + cw / 2}" y="${r * ch + ch / 2}" dy=".35em" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.min(cw, ch) * 0.28}" fill="#52606d">${String.fromCharCode(65 + k)}${r + 1}</text>`;
    }
    body += `<path d="M${W / 2} 0 V${H} M0 ${H / 2} H${W}" stroke="#e74c3c" stroke-width="2"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}${labelSvg(W, H, o.label)}</svg>`;
}

// ---------- file: header, edge ----------
function header(buf) {
  const h = { format: 'unknown', width: 0, height: 0, alpha: false };
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
    Object.assign(h, { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });
    const ct = buf[25];
    h.alpha = ct === 4 || ct === 6 || buf.includes(Buffer.from('tRNS'));
    h.complete = buf.includes(Buffer.from('IEND'));
  } else if (buf[0] === 0xff && buf[1] === 0xd8) {
    h.format = 'jpg';
    for (let i = 2; i + 9 < buf.length;) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { h.height = buf.readUInt16BE(i + 5); h.width = buf.readUInt16BE(i + 7); break; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    h.complete = buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  } else if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    h.format = 'webp';
    const t = buf.toString('ascii', 12, 16);
    if (t === 'VP8X') { h.alpha = !!(buf[20] & 0x10); h.width = 1 + buf.readUIntLE(24, 3); h.height = 1 + buf.readUIntLE(27, 3); }
    else if (t === 'VP8L') { const b = buf.readUInt32LE(21); h.width = (b & 0x3fff) + 1; h.height = ((b >> 14) & 0x3fff) + 1; h.alpha = !!((b >> 28) & 1); }
    else if (t === 'VP8 ') { h.width = buf.readUInt16LE(26) & 0x3fff; h.height = buf.readUInt16LE(28) & 0x3fff; }
    h.complete = buf.readUInt32LE(4) + 8 === buf.length;
  }
  return h;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Thêm dữ liệu đệm hợp lệ (decoder bỏ qua) tới khi file >= target byte. */
function pad(buf, fmt, target) {
  const need = target - buf.length;
  if (need <= 0) return buf;
  if (fmt === 'png') { // chunk phụ "qaPd" trước IEND
    const data = Buffer.alloc(need, 0x51), type = Buffer.from('qaPd');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
    const at = buf.length - 12;
    return Buffer.concat([buf.subarray(0, at), len, type, data, crc, buf.subarray(at)]);
  }
  if (fmt === 'jpg') { // các segment COM ngay sau SOI
    const segs = [];
    for (let left = need; left > 0; left -= 65537) {
      const n = Math.min(65533, Math.max(1, left - 4));
      const s = Buffer.alloc(4 + n, 0x51); s[0] = 0xff; s[1] = 0xfe; s.writeUInt16BE(n + 2, 2); segs.push(s);
    }
    return Buffer.concat([buf.subarray(0, 2), ...segs, buf.subarray(2)]);
  }
  throw new Error('--edge oversize chỉ hỗ trợ .png/.jpg');
}

// ---------- browser: vẽ + đo ----------
let browserP;
async function page() {
  if (!browserP) {
    const { chromium } = await import('@playwright/test');
    browserP = chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined }).then(async (b) => ({ b, p: await b.newPage() }));
  }
  return (await browserP).p;
}

async function render(svg, W, H, mime) {
  const p = await page();
  const url = await p.evaluate(async ({ svg, W, H, mime }) => {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = cv.getContext('2d');
    if (mime === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
    g.drawImage(img, 0, 0, W, H);
    return cv.toDataURL(mime, 0.92);
  }, { svg, W, H, mime });
  return Buffer.from(url.split(',')[1], 'base64');
}

/** Giải mã ảnh trong Chromium, thu nhỏ còn <=160px, đo các chỉ số nội dung. */
async function measure(buf) {
  const p = await page();
  return p.evaluate(async (b64) => {
    let bmp;
    try { bmp = await createImageBitmap(await (await fetch('data:application/octet-stream;base64,' + b64)).blob()); }
    catch { return { decoded: false }; }
    const s = Math.min(1, 160 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = cv.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const px = (x, y) => (y * w + x) * 4, lum = (i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let transp = 0, n = 0, sum = 0, sq = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    const colors = new Set();
    const reg = { c: [0, 0, 0, 0, 0], e: [0, 0, 0, 0, 0] }; // r,g,b,count,edge-energy
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = px(x, y);
      if (d[i + 3] < 128) { transp++; continue; }
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      const L = lum(i); n++; sum += L; sq += L * L;
      colors.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4);
      let e = 0;
      if (x + 1 < w && d[i + 7] >= 128) e = Math.abs(L - lum(i + 4));
      const center = x > w * 0.3 && x < w * 0.7 && y > h * 0.25 && y < h * 0.75;
      const edge = x < w * 0.1 || x >= w * 0.9 || y < h * 0.1 || y >= h * 0.9;
      const r = center ? reg.c : edge ? reg.e : null;
      if (r) { r[0] += d[i]; r[1] += d[i + 1]; r[2] += d[i + 2]; r[3]++; r[4] += e; }
    }
    // nhiễu đo ở tỉ lệ 1:1 (vùng giữa), vì thu nhỏ làm mờ nhiễu
    const cw = Math.min(160, bmp.width), chh = Math.min(160, bmp.height);
    const c2 = Object.assign(document.createElement('canvas'), { width: cw, height: chh }).getContext('2d');
    c2.drawImage(bmp, (bmp.width - cw) >> 1, (bmp.height - chh) >> 1, cw, chh, 0, 0, cw, chh);
    const q = c2.getImageData(0, 0, cw, chh).data;
    let nd = 0, nn = 0;
    for (let i = 0; i + 4 < q.length; i += 4) {
      if ((i / 4) % cw === cw - 1 || q[i + 3] < 128 || q[i + 7] < 128) continue;
      nd += Math.abs(0.299 * (q[i] - q[i + 4]) + 0.587 * (q[i + 1] - q[i + 5]) + 0.114 * (q[i + 2] - q[i + 6])); nn++;
    }
    const mean = (r) => r[3] ? [r[0] / r[3], r[1] / r[3], r[2] / r[3]] : null;
    const mc = mean(reg.c), me = mean(reg.e);
    const corner = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)].every((i) => d[i + 3] < 16);
    return {
      decoded: true,
      transparent: +(transp / (w * h)).toFixed(3),
      cornersTransparent: corner,
      lumaStd: n ? +Math.sqrt(sq / n - (sum / n) ** 2).toFixed(1) : 0,
      colors: colors.size,
      noise: nn ? +(nd / nn).toFixed(1) : 0,
      centerVsEdge: mc && me ? +Math.hypot(mc[0] - me[0], mc[1] - me[1], mc[2] - me[2]).toFixed(1) : 0,
      detailRatio: reg.c[3] && reg.e[3] ? +((reg.c[4] / reg.c[3] + 0.01) / (reg.e[4] / reg.e[3] + 0.01)).toFixed(2) : 0,
      bbox: x1 < 0 ? null : { x: +(x0 / w).toFixed(2), y: +(y0 / h).toFixed(2), w: +((x1 - x0 + 1) / w).toFixed(2), h: +((y1 - y0 + 1) / h).toFixed(2) },
    };
  }, buf.toString('base64'));
}

/** Luật theo mục đích. Trả danh sách lỗi (rỗng = đạt). */
function judge(kind, h, m, o) {
  const f = [];
  if (o.edge === 'corrupt') { if (h.complete) f.push('file vẫn còn nguyên phần kết thúc, chưa hỏng'); return f; }
  if (o.edge === 'fake-ext') { if (h.format === o.ext.replace('jpeg', 'jpg')) f.push('nội dung trùng đuôi file'); }
  else if (h.format !== o.ext.replace('jpeg', 'jpg')) f.push(`nội dung ${h.format} khác đuôi .${o.ext}`);
  if (o.size && (h.width !== o.size[0] || h.height !== o.size[1])) f.push(`kích thước ${h.width}x${h.height}, cần ${o.size.join('x')}`);
  if (o.minBytes && o.bytes < o.minBytes) f.push(`file ${o.bytes} byte, cần >= ${o.minBytes}`);
  if (!m.decoded) { f.push('trình duyệt không giải mã được ảnh'); return f; }
  if (m.noise > 40) f.push(`giống ảnh nhiễu (noise ${m.noise})`);
  if (m.colors < 6 || m.lumaStd < 4) f.push('gần như một màu, không có nội dung');
  if (kind === 'photo') {
    if (m.transparent > 0.01) f.push('ảnh photo không được có vùng trong suốt');
    if (m.centerVsEdge < 25 && m.detailRatio < 1.5) f.push('không thấy chủ thể nổi bật ở giữa so với nền');
  }
  if (kind === 'thumbnail' || kind === 'logo') {
    if (!h.alpha) f.push('không có kênh alpha (cần nền trong suốt: .png/.webp)');
    if (!m.cornersTransparent) f.push('góc ảnh không trong suốt');
    if (m.transparent < 0.1 || m.transparent > 0.9) f.push(`tỉ lệ nền trong suốt ${m.transparent}, cần 0.1–0.9`);
    if (m.bbox && (m.bbox.x <= 0 || m.bbox.y <= 0 || m.bbox.x + m.bbox.w >= 1 || m.bbox.y + m.bbox.h >= 1)) f.push('chủ thể chạm mép, không chừa lề');
  }
  return f;
}

// ---------- CLI ----------
function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) o[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else o._.push(a);
  }
  return o;
}
const parseSize = (s) => { const m = /^(\d+)x(\d+)$/.exec(s || ''); if (!m) throw new Error(`--size sai: ${s} (vd 1200x800)`); return [+m[1], +m[2]]; };

async function checkFile(file, kind, o) {
  const buf = fs.readFileSync(file), h = header(buf);
  const ext = path.extname(file).slice(1).toLowerCase();
  const m = o.edge === 'corrupt' ? { decoded: false } : await measure(buf);
  const fail = judge(kind, h, m, { ...o, ext, bytes: buf.length });
  const abs = path.resolve(file), rel = abs.startsWith(ROOT + path.sep) ? path.relative(ROOT, abs) : abs;
  return { file: rel, kind, ...(o.edge ? { edge: o.edge } : {}), format: h.format, width: h.width, height: h.height, bytes: buf.length, alpha: h.alpha, ...m, ok: !fail.length, fail };
}

async function make(kind, o) {
  if (!KINDS[kind]) throw new Error(`kind không hỗ trợ: ${kind} (chọn: ${Object.keys(KINDS).join(', ')}, check)`);
  if (!o.out) throw new Error('thiếu --out test-data/<thư mục mục đích>/<tên>.<png|jpg|webp>');
  const out = path.resolve(ROOT, o.out);
  if (!out.startsWith(path.join(ROOT, 'test-data') + path.sep)) throw new Error('--out phải nằm trong test-data/');
  const rel = path.relative(path.join(ROOT, 'test-data'), out).split(path.sep);
  if (rel.length < 2) throw new Error('--out phải nằm trong một thư mục mục đích của test-data/ (vd test-data/photo/…)');
  if (rel.slice(0, -1).some((d) => /^[A-Z][A-Z0-9]+-\d+$/.test(d))) throw new Error('--out không đặt theo mã issue: dùng thư mục theo mục đích (test-data/README.md)');
  if (fs.existsSync(out) && !o.force) throw new Error(`${path.relative(ROOT, out)} đã có trong kho: dùng lại (check) hoặc đặt tên khác`);
  const ext = path.extname(out).slice(1).toLowerCase();
  if (!MIME[ext]) throw new Error('--out phải có đuôi .png, .jpg, .jpeg hoặc .webp');
  const [W, H] = o.size ? parseSize(o.size) : KINDS[kind].size;
  const edge = o.edge === true ? undefined : o.edge;
  let fmt = ext === 'jpeg' ? 'jpg' : ext;
  const alphaKind = kind === 'thumbnail' || kind === 'logo';
  if (edge === 'fake-ext') fmt = fmt !== 'png' ? 'png' : alphaKind ? 'webp' : 'jpg';
  if (alphaKind && fmt === 'jpg') throw new Error(`${kind} cần nền trong suốt: dùng .png hoặc .webp, không dùng .jpg`);
  let buf = await render(buildSvg(kind, W, H, o), W, H, MIME[fmt]);
  let minBytes;
  if (edge?.startsWith('oversize:')) {
    const mb = parseFloat(edge.slice(9));
    if (!(mb > 0)) throw new Error('--edge oversize:<N>MB, vd oversize:6MB');
    minBytes = Math.ceil(mb * 1024 * 1024);
    buf = pad(buf, fmt, minBytes);
  } else if (edge === 'corrupt') buf = buf.subarray(0, Math.floor(buf.length * 0.4));
  else if (edge && edge !== 'fake-ext') throw new Error(`--edge không hỗ trợ: ${edge}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  const r = await checkFile(out, kind, { size: [W, H], minBytes, edge: edge?.split(':')[0] });
  if (r.ok) r.indexed = addIndexRow(r, kind, o, edge);
  return r;
}

// Thêm một dòng vào Index của test-data/README.md (bỏ qua nếu README không có Index hoặc file đã có dòng).
function addIndexRow(r, kind, o, edge) {
  const readme = process.env.QA_TEST_DATA_INDEX || path.join(ROOT, 'test-data', 'README.md');
  if (!fs.existsSync(readme)) return false;
  const text = fs.readFileSync(readme, 'utf8');
  const file = path.relative(path.join(ROOT, 'test-data'), path.resolve(ROOT, r.file)).split(path.sep).join('/');
  if (!/^## Index/m.test(text) || text.includes(`| \`${file}\` |`)) return false;
  const size = r.bytes >= 1024 * 1024 ? `${(r.bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(r.bytes / 1024))} KB`;
  const mp = r.width && r.height ? (r.width * r.height / 1e6).toFixed(2) : '—';
  const topic = o.topic && o.topic !== true ? o.topic : [kind, o.subject].filter((x) => x && x !== true).join(', ');
  const how = `make_image.mjs ${kind}${o.subject && o.subject !== true ? ` --subject ${o.subject}` : ''}${edge ? ` --edge ${edge}` : ''}`;
  const used = o.used && o.used !== true ? o.used : '—';
  const row = `| \`${file}\` | ${file.split('/').slice(0, -1).join('/')} | ${({ jpg: 'JPEG', jpeg: 'JPEG' })[r.format] || (r.format || '?').toUpperCase()} | ${r.width && r.height ? `${r.width}×${r.height}` : '—'} | ${size} | ${mp} | không | ${topic} | ${how} | ${new Date().toISOString().slice(0, 10)} | ${used} |`;
  fs.writeFileSync(readme, text.replace(/\n*$/, '\n') + row + '\n');
  return true;
}

async function main() {
  const o = args(process.argv.slice(2));
  const [cmd, ...files] = o._;
  if (!cmd || o.help) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]); return 0; }
  const results = [];
  if (cmd === 'check') {
    if (!files.length || !KINDS[o.expect]) throw new Error(`check <file...> --expect ${Object.keys(KINDS).join('|')}`);
    const edge = o.edge === true ? undefined : o.edge;
    let minBytes;
    if (edge?.startsWith('oversize:')) {
      const mb = parseFloat(edge.slice(9));
      if (!(mb > 0)) throw new Error('--edge oversize:<N>MB, vd oversize:6MB');
      minBytes = Math.ceil(mb * 1024 * 1024);
    } else if (edge && !['corrupt', 'fake-ext'].includes(edge)) throw new Error(`--edge không hỗ trợ: ${edge}`);
    for (const f of files) results.push(await checkFile(f, o.expect, { size: o.size ? parseSize(o.size) : null, minBytes, edge: edge?.split(':')[0] }));
  } else results.push(await make(cmd, o));
  for (const r of results) console.log(JSON.stringify(r));
  return results.every((r) => r.ok) ? 0 : 1;
}

main().then((code) => { process.exitCode = code; }, (e) => { console.error('make_image: ' + e.message); process.exitCode = 2; })
  .finally(async () => { if (browserP) (await browserP).b.close(); });
