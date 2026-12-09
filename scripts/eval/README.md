# Eval flow cũ vs mới

So 2 phiên bản `.claude/` + `scripts/` của template trên cùng ticket thật, chạy trong repo QA của product.

1. Dựng 2 bản cạnh repo product (không sửa repo gốc). Bản cũ giữ `.claude/` đang dùng của repo product, bản mới lấy từ template (checkout đúng branch cần thử):
   `bash scripts/eval/setup.sh <repo product> <thư mục qa-template>`
2. Mở Claude Code riêng ở `<repo>-eval-old` và `<repo>-eval-new`, `/mcp` login, rồi gõ cùng một câu:
   `qa-issue-run <KEY> — chế độ eval: tên task Testlane thêm tiền tố [EVAL], dừng ở Gate 2, không chạy P6–P7 (không CCR), không tạo BUG, không comment Jira`
   Mỗi ticket chạy ở 2 bản trong cùng ngày để staging giống nhau. Chọn 3–5 ticket đã test xong, ít nhất 1 Bug.
3. Số liệu (token, thời gian, case, Q/A, review, execute): `node scripts/eval/metrics.mjs <KEY> <bản cũ> <bản mới>`
   Thời gian + token theo từng bước: `node scripts/eval/steps.mjs <bản cũ> <bản mới> <KEY> [<KEY>...]`
4. Chất lượng: chép `runs/<KEY>/` của 2 bản vào `eval/<KEY>/A` và `B` (xáo thứ tự, ghi lại bản nào là gì ở chỗ khác), thêm `golden/` (case đã chốt + bug thật) và `ticket.md`, rồi chạy `judge.md` trong một session mới. QA chỉ xem các dòng `[?]`.

Lưu ý: ticket cũ đã được fix trên staging, nên execute không tái hiện bug cũ; khả năng bắt bug chấm ở mục 3 của `judge.md`.
