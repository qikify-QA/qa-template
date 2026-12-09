# Luật chung cho mọi skill và agent QA

Mọi skill (`qa-*`) và agent trong `.claude/` tuân theo file này. File riêng chỉ ghi phần khác.

## Product và knowledge
- Product đang làm: `QA_PRODUCT` trong `.env`. `<knowledge>/` = `$QA_KNOWLEDGE_DIR/products/$QA_PRODUCT/` (mặc định `QA_KNOWLEDGE_DIR=../qa-knowledge`). Chỉ đọc, không sửa tại chỗ; thay đổi đi qua CCR (`qa-create-ccr`).
- Product chưa có guide/flow: ghi nhận thiếu, dùng Jira + KB + khám phá thực tế, đề xuất bổ sung qua CCR khối C (mục "Cập nhật flow" của báo cáo). Không dừng quy trình.
- Knowledge của issue đọc từ `runs/<KEY>/context.md` (do `scripts/qa/kb_context.mjs` sinh, ghim một snapshot cho cả run). Không mở nguyên thư mục knowledge.

## State: một chế độ chạy
- Biết issue key thì **luôn** đọc/ghi `runs/<KEY>/` (bảng file ở `qa-issue-run`), dù được gọi lẻ hay qua `qa-issue-run`. Gọi lẻ chỉ khác ở chỗ in thêm tóm tắt cho người dùng; qua `qa-issue-run` thì không hỏi giữa chừng, trả về cho skill điều phối.
- Mỗi thông tin có một file nguồn: A/Q/Self-resolved ở `decisions.md`, data ở `data.json`, trạng thái task ở `state.json`. Không chép sang file khác; dẫn đường dẫn.

## Testlane
- Project: `TESTLANE_PROJECT_ID` trong `.env` (truyền id, không truyền key: key bị báo "not a member"). `list_projects` phải cho `isMember: true`.
- **Không đọc context trên Testlane** (`get_project_context`, `get_project_context_file`, `search_knowledge`). Testlane chỉ dùng cho task, case, kết quả.
- `list_tasks` trên project lớn có thể vượt giới hạn output: kết quả lưu ra file, đọc bằng `jq`/python.
- Status task/case: `.claude/testlane-status-sync.md`.
- BUG: chỉ `qa-report-bug` tạo (`report_bug`, sau khi QA chọn case failed, không truyền `reportTo`) và đặt `Done` (`update_bug`, khi QA báo Dev đã fix và case của bug chạy lại pass; không hỏi lại). Agent chạy nền không tạo bug.

## Jira
- Chỉ đọc (`getJiraIssue`, kèm `comment`; `cloudId` từ `getAccessibleAtlassianResources`). Không tạo, sửa, comment, gắn label issue nào. Không JQL quét project.
- Ngoại lệ duy nhất: skill `qa-report-bug` thêm comment bug (tag Dev) vào issue gốc, **chỉ sau khi QA đồng ý bản nháp** trong chat.

## Tự học: sổ bài học
Sổ `runs/_lessons.jsonl`, đọc/ghi bằng `node scripts/qa/lessons.mjs` (L = lệnh này). Mục đích: lỗi đã bị bắt một lần thì lượt sau không lặp lại, cách gỡ block mới thì lượt sau tự dùng. Sổ chỉ là hàng chờ: đích cuối là qa-knowledge (qua CCR) hoặc file skill.

**Ghi khi nào** (một dòng mỗi kiểu lỗi, không mỗi case; viết thành luật dùng lại được, không nhắc mã TC hay issue):
| Bị bắt bởi | kind | Ghi |
|---|---|---|
| Lint báo lỗi ở bản nháp đầu | `testcase`, scope `process` | loại lỗi → cách viết đúng |
| Reviewer sửa case (`changes` trong `review.json`) | `testcase` (hoặc `analysis` nếu lỗi gốc ở BR/IA/scope) | scope `product` nếu do đặc thù object, `process` nếu đúng với mọi product |
| QA sửa BR, IA, scope, expected hay case (Gate 1, Gate 2, góp ý theo mã) | `analysis` / `testcase` | như trên; câu trả lời câu `Q` là thông tin nghiệp vụ (đi CCR khối A), không phải bài học |
| Gỡ được block mà troubleshooting chưa có (cách khác, người dùng làm tay hay chỉ cách) | `block` | `signal`, `fix`, `verify` đúng format troubleshooting |

`L add '{"kind":"testcase","scope":"product","key":"<KEY>","objects":["<object/feature>"],"trigger":"review","wrong":"<sai gì>","lesson":"<lần sau làm gì>"}'`. Bài học đụng business rule, quyền, hoặc tiêu chí Pass → thêm `"needsConfirm": true`: chỉ là gợi ý, không dùng làm expected hay tiêu chí Pass cho tới khi người dùng xác nhận (`L mark <id> --confirmed`). Trùng thì script tự gộp, tăng `seen`.

**Đọc khi nào** (chỉ phần khớp, tối đa 15 dòng): analysis đọc `L list --kind analysis --objects <key đã chọn>`, gen test case đọc `--kind testcase`, gặp block thì sau troubleshooting đọc `--kind block`. Bài học đã có trong `context.md` (knowledge đã nhận) → `L mark <id> --status merged`.

**Đưa về đích:** scope `product` đi vào CCR khối C ở P6, **chỉ bài học liên quan task đó**: ghi từ chính task này hoặc trùng object/feature với IA của task (`L list --for-ccr --key <KEY> --objects <key IA>`); bài học khác chờ CCR của task liên quan. Xong `L mark … --status ccr-sent --ref <proposal>`. Scope `process` lặp từ 2 lần (`L list --for-skill`) → Gate 2 **soạn** đoạn sửa cho đúng file skill/agent hoặc luật lint, **không sửa `.claude/` hay `scripts/` ở máy local** (skill mỗi máy sẽ lệch khỏi `qa-template`). Người dùng đồng ý → ghi đề xuất vào `runs/_skill-proposals/<YYYY-MM-DD>-<id>.md` (file, đoạn cũ → đoạn mới, lý do, các `key` đã gặp) để đưa thành PR vào repo `qa-template`, rồi `--status proposed --ref <file hoặc PR>`; PR merge và đồng bộ về máy thì `--status merged`; từ chối thì `--status rejected`.

## Credential
- Đọc từ `.env` bằng Python regex lấy phần trong dấu nháy (`KEY="value" # ghi chú`), không dùng `cut`: lấy cả nháy và comment làm token 401 giả. Kiểm định dạng trước khi kết luận token chết.
- Không in password, token, cookie ra chat, báo cáo, file trong repo.

## Ghi mốc thời gian
- `T` = `python3 scripts/issue_timing.py`. Qua `qa-issue-run`: skill điều phối ghi theo bảng của nó, bước con không ghi trùng. Gọi lẻ và biết key: tự ghi `T start <KEY> <bước>` / `T end <KEY> <bước>` (bước: `analysis`, `testcase`, `data`, `execute`, `report`).
