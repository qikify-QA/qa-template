#!/usr/bin/env node
/**
 * Bản gốc của skill CCR nằm ở repo knowledge: $QA_KNOWLEDGE_DIR/how-to-request/create-ccr/.
 * Script này chép bản đó vào .claude/skills/qa-create-ccr/ (đổi tên skill + chỗ tham chiếu analysis của repo này),
 * để hai nơi không lệch nhau. Không sửa tay file trong .claude/skills/qa-create-ccr/: sửa ở repo knowledge qua CCR.
 *
 *   node scripts/qa/sync_ccr_skill.mjs           # chép bản mới
 *   node scripts/qa/sync_ccr_skill.mjs --check   # chỉ kiểm, exit 1 nếu đang lệch
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, knowledge } from './lib.mjs';

const { repo } = knowledge();
const SRC = path.join(repo, 'how-to-request/create-ccr');
const DST = path.join(ROOT, '.claude/skills/qa-create-ccr');
if (!fs.existsSync(path.join(SRC, 'SKILL.md'))) { console.error(`Không thấy ${SRC}/SKILL.md. Clone qa-knowledge hoặc sửa QA_KNOWLEDGE_DIR.`); process.exit(2); }

// Khác biệt có chủ đích giữa repo knowledge và repo này.
const adapt = (file, text) => file !== 'SKILL.md' ? text : text
  .replace(/^name: create-ccr$/m, 'name: qa-create-ccr')
  .replace('`runs/<KEY>/analysis.md` mục 15 nếu có', '`runs/<KEY>/analysis.md` mục "BR cho CCR" nếu có');

const files = [];
const walk = d => { for (const e of fs.readdirSync(path.join(SRC, d), { withFileTypes: true })) { const r = path.join(d, e.name); e.isDirectory() ? walk(r) : files.push(r); } };
walk('');

let drift = 0;
for (const f of files) {
  const want = adapt(f, fs.readFileSync(path.join(SRC, f), 'utf8'));
  const dst = path.join(DST, f);
  const have = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : null;
  if (have === want) continue;
  drift++;
  console.log(`${have === null ? 'mới' : 'lệch'}: ${f}`);
  if (!process.argv.includes('--check')) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, want); }
}
console.log(drift ? (process.argv.includes('--check') ? `${drift} file lệch với qa-knowledge` : `Đã chép ${drift} file`) : 'Khớp với qa-knowledge');
process.exit(process.argv.includes('--check') && drift ? 1 : 0);
