#!/usr/bin/env bash
# Dựng 2 bản eval cạnh repo QA của product, không sửa repo gốc:
#   <repo>-eval-old : bản sao repo product, giữ nguyên .claude/ và scripts/ đang dùng (flow cũ)
#   <repo>-eval-new : bản sao repo product, thay .claude/ + scripts/ bằng bản của template (flow mới)
#   bash scripts/eval/setup.sh <repo product> <thư mục qa-template đã checkout đúng bản cần thử>
# Không chép runs/, evidence/, test-data/ (để lượt eval không resume run cũ). Giữ .env, .mcp.json, profile
# Playwright (login), .claude/test-data-catalog.md, scripts/qa/product/. Bản eval là thư mục anh em của repo gốc nên QA_KNOWLEDGE_DIR tương đối vẫn đúng.
set -euo pipefail
PRODUCT=$(cd "$1" && pwd); TEMPLATE=$(cd "$2" && pwd)
XOPT=(); tar --version 2>/dev/null | grep -q GNU && XOPT=(--overwrite)   # ghi đè tại chỗ, không xoá file
for side in old new; do
  dst="$(dirname "$PRODUCT")/$(basename "$PRODUCT")-eval-$side"
  [ -e "$dst/.eval-ready" ] && { echo "Đã có $dst, bỏ qua (xoá đi nếu muốn dựng lại)"; continue; }
  mkdir -p "$dst"
  extra=(); [ $side = new ] && extra=(--exclude=./.claude/skills --exclude=./.claude/agents --exclude=./scripts/qa)
  (cd "$PRODUCT" && tar -c "${extra[@]}" --exclude=./.git --exclude=./runs --exclude=./evidence --exclude=./test-data \
     --exclude=./node_modules --exclude=./playwright-report --exclude=./test-results --exclude=./.claude/runctl \
     --exclude=.DS_Store --exclude='Singleton*' .) | tar -x "${XOPT[@]}" -C "$dst"
  mkdir -p "$dst/runs" "$dst/evidence"
  # Đường dẫn tương đối: bản eval nằm cạnh repo gốc nên ../qa-knowledge và ../<repo>/node_modules vẫn đúng
  [ -d "$PRODUCT/node_modules" ] && [ ! -e "$dst/node_modules" ] && ln -s "../$(basename "$PRODUCT")/node_modules" "$dst/node_modules"
  if [ $side = new ]; then
    cp -R "$TEMPLATE/.claude/." "$dst/.claude/"
    cp -R "$TEMPLATE/scripts/." "$dst/scripts/"
    [ -d "$PRODUCT/scripts/qa/product" ] && cp -R "$PRODUCT/scripts/qa/product" "$dst/scripts/qa/"
    [ -f "$PRODUCT/.claude/test-data-catalog.md" ] && cp "$PRODUCT/.claude/test-data-catalog.md" "$dst/.claude/"
  fi
  touch "$dst/.eval-ready"
  echo "$side → $dst"
done
echo "Mở Claude Code ở từng thư mục, /mcp để login, rồi gõ câu lệnh eval (scripts/eval/README.md). Chạy lần lượt, không song song: 2 bản dùng chung tài khoản staging."
