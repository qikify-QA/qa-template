#!/usr/bin/env bash
# Dựng 2 bản eval cạnh repo QA của product: <tên>-eval-old (flow cũ) và <tên>-eval-new (flow mới).
#   bash scripts/eval/setup.sh <repo product> <template dir> [ref cũ=origin/main] [ref mới=origin/claude/project-thread-05q09p]
# Mỗi bản = git worktree của repo product, thay .claude/ và scripts/ bằng bản của template ở ref tương ứng,
# chép .env (QA_KNOWLEDGE_DIR đổi thành đường dẫn tuyệt đối) và .mcp.json. Không sửa repo product.
set -euo pipefail
PRODUCT=$(cd "$1" && pwd); TEMPLATE=$(cd "$2" && pwd)
OLD=${3:-origin/main}; NEW=${4:-origin/claude/project-thread-05q09p}
git -C "$TEMPLATE" fetch -q origin
KDIR=$(grep -E '^QA_KNOWLEDGE_DIR=' "$PRODUCT/.env" | head -1 | sed -E 's/^[^=]+=["'\'']?([^"'\'' #]*).*/\1/')
KDIR=$(cd "$PRODUCT" && cd "${KDIR:-../qa-knowledge}" && pwd)
for side in old new; do
  ref=$([ $side = old ] && echo "$OLD" || echo "$NEW")
  dst="$(dirname "$PRODUCT")/$(basename "$PRODUCT")-eval-$side"
  [ -e "$dst" ] && { echo "Đã có $dst, bỏ qua"; continue; }
  git -C "$PRODUCT" worktree add -q --detach "$dst"
  rm -rf "$dst/.claude/skills" "$dst/.claude/agents" "$dst/scripts/qa"
  git -C "$TEMPLATE" archive "$ref" .claude scripts | tar -x -C "$dst"
  # Giữ file riêng của product (test-data-catalog, scripts/qa/product/) từ repo gốc
  [ -f "$PRODUCT/.claude/test-data-catalog.md" ] && cp "$PRODUCT/.claude/test-data-catalog.md" "$dst/.claude/"
  [ -d "$PRODUCT/scripts/qa/product" ] && cp -R "$PRODUCT/scripts/qa/product" "$dst/scripts/qa/"
  sed -E "s#^QA_KNOWLEDGE_DIR=.*#QA_KNOWLEDGE_DIR=\"$KDIR\"#" "$PRODUCT/.env" > "$dst/.env"
  grep -q '^QA_KNOWLEDGE_DIR=' "$dst/.env" || echo "QA_KNOWLEDGE_DIR=\"$KDIR\"" >> "$dst/.env"
  [ -f "$PRODUCT/.mcp.json" ] && cp "$PRODUCT/.mcp.json" "$dst/"
  [ -d "$PRODUCT/node_modules" ] && ln -s "$PRODUCT/node_modules" "$dst/node_modules"
  echo "$side → $dst ($ref @ $(git -C "$TEMPLATE" rev-parse --short "$ref"))"
done
echo "Mở Claude Code ở từng thư mục, /mcp để login, rồi gõ cùng câu lệnh eval (xem scripts/eval/README.md)."
