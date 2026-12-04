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
- BUG: chỉ `qa-report-bug` tạo (`report_bug`, sau khi QA chọn case failed, không truyền `reportTo`) và đặt `Done` (`update_bug`, khi QA báo Dev đã fix, không hỏi lại). Agent chạy nền không tạo bug.

## Jira
- Chỉ đọc (`getJiraIssue`, kèm `comment`; `cloudId` từ `getAccessibleAtlassianResources`). Không tạo, sửa, comment, gắn label issue nào. Không JQL quét project.
- Ngoại lệ duy nhất: skill `qa-report-bug` thêm comment bug (tag Dev) vào issue gốc, **chỉ sau khi QA đồng ý bản nháp** trong chat.

## Credential
- Đọc từ `.env` bằng Python regex lấy phần trong dấu nháy (`KEY="value" # ghi chú`), không dùng `cut`: lấy cả nháy và comment làm token 401 giả. Kiểm định dạng trước khi kết luận token chết.
- Không in password, token, cookie ra chat, báo cáo, file trong repo.

## Ghi mốc thời gian
- `T` = `python3 scripts/issue_timing.py`. Qua `qa-issue-run`: skill điều phối ghi theo bảng của nó, bước con không ghi trùng. Gọi lẻ và biết key: tự ghi `T start <KEY> <bước>` / `T end <KEY> <bước>` (bước: `analysis`, `testcase`, `data`, `execute`, `report`).
