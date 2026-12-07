#!/usr/bin/env bash
# Dựng 2 bản eval cạnh repo QA của product, không sửa repo gốc:
#   <repo>-eval-old : bản sao repo product, giữ nguyên .claude/ và scripts/ đang dùng (flow cũ)
#   <repo>-eval-new : bản sao repo product, thay .claude/ + scripts/ bằng bản của template (flow mới)
#   bash scripts/eval/setup.sh <repo product> <thư mục qa-template đã checkout đúng bản cần thử>
# Không chép runs/, evidence/, test-data/ (để lượt eval không resume run cũ). Giữ .env, .mcp.json, profile
# Playwright (login), .claude/test-data-catalog.md, scripts/qa/product/. QA_KNOWLEDGE_DIR đổi thành đường dẫn tuyệt đối.
set -euo pipefail
PRODUCT=$(cd "$1" && pwd); TEMPLATE=$(cd "$2" && pwd)
KDIR=$(grep -E '^QA_KNOWLEDGE_DIR=' "$PRODUCT/.env" | head -1 | sed -E 's/^[^=]+=["'\'']?([^"'\'' #]*).*/\1/' || true)
KDIR=$(cd "$PRODUCT" && cd "${KDIR:-../qa-knowledge}" && pwd)
for side in old new; do
  dst="$(dirname "$PRODUCT")/$(basename "$PRODUCT")-eval-$side"
  [ -e "$dst" ] && { echo "Đã có $dst, bỏ qua (xoá đi nếu muốn dựng lại)"; continue; }
  mkdir -p "$dst"
  (cd "$PRODUCT" && tar -c --exclude=./.git --exclude=./runs --exclude=./evidence --exclude=./test-data \
     --exclude=./node_modules --exclude=./playwright-report --exclude=./test-results --exclude=./.claude/runctl \
     --exclude=.DS_Store .) | tar -x -C "$dst"
  mkdir -p "$dst/runs" "$dst/evidence"
  [ -d "$PRODUCT/node_modules" ] && ln -s "$PRODUCT/node_modules" "$dst/node_modules"
  if [ $side = new ]; then
    rm -rf "$dst/.claude/skills" "$dst/.claude/agents" "$dst/scripts/qa"
    cp -R "$TEMPLATE/.claude/." "$dst/.claude/"
    cp -R "$TEMPLATE/scripts/." "$dst/scripts/"
    [ -d "$PRODUCT/scripts/qa/product" ] && cp -R "$PRODUCT/scripts/qa/product" "$dst/scripts/qa/"
    [ -f "$PRODUCT/.claude/test-data-catalog.md" ] && cp "$PRODUCT/.claude/test-data-catalog.md" "$dst/.claude/"
  fi
  sed -i.bak -E "s#^QA_KNOWLEDGE_DIR=.*#QA_KNOWLEDGE_DIR=\"$KDIR\"#" "$dst/.env" && rm -f "$dst/.env.bak"
  grep -q '^QA_KNOWLEDGE_DIR=' "$dst/.env" || echo "QA_KNOWLEDGE_DIR=\"$KDIR\"" >> "$dst/.env"
  echo "$side → $dst"
done
echo "Mở Claude Code ở từng thư mục, /mcp để login, rồi gõ câu lệnh eval (scripts/eval/README.md). Chạy lần lượt, không song song: 2 bản dùng chung tài khoản staging."
