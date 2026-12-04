---
name: qa-report-bug
description: "Soạn báo cáo bug từ case failed của một issue rồi đăng thành comment trên issue Jira gốc, tag Dev. Mỗi bug chỉ gồm tên, precondition, steps, actual, expected (dẫn BR) và ảnh evidence đặt đúng chỗ bug đó. Luôn soạn trước trong chat; chỉ đăng khi QA đồng ý. Dùng khi người dùng nói \"report bug\", \"log bug lên Jira\", \"comment bug cho dev\", \"báo bug <KEY>\", hoặc sau Gate 2 khi có case failed."
---

# qa-report-bug — comment bug lên Jira, tag Dev

Luật chung: `.claude/qa-common.md`. Đây là **chỗ duy nhất** được ghi lên Jira, và chỉ một việc: thêm comment bug sau khi QA đồng ý.

## 1. Lấy bug

Input: issue key, có thể kèm danh sách case (`TC-…`). Đọc:
- `runs/<KEY>/results.md` (mục failed), `testcases.draft.json` (preconditions, steps, expected, `scopeRef`, `source`), `testcases.json` (status thật), `analysis.md` (bảng BR), `evidence/<KEY>/`.
- Thiếu file local thì đọc case trên Testlane (`list_test_cases` theo task) và `actualResult`.

Chọn bug:
- Chỉ case `failed`. Không lấy case `expected-unconfirmed` hay mang mã `Q` chưa trả lời (expected chưa có người xác nhận thì không log bug), trừ khi QA chỉ định rõ.
- Nhiều case fail cùng một nguyên nhân quan sát được (cùng actual, cùng bước) → **một** bug.
- Expected phải dẫn được về một `BR`. Case chỉ trỏ `IA`/`R` thì dẫn BR mà regression đó bảo vệ; không dẫn được BR nào → hỏi QA, không bịa.

## 2. Soạn trong chat (chưa đăng)

Viết bằng ngôn ngữ của test case (mặc định tiếng Anh), trừ khi QA yêu cầu khác. Mỗi bug **chỉ** có các phần sau, không thêm môi trường, mức độ, phân tích nguyên nhân, đề xuất fix, mã TC hay lời chào:

```
@<Dev>

**Bug 1: <tên ngắn: chỗ + triệu chứng>**
Precondition:
- <dữ liệu/trạng thái cụ thể: id, giá trị, cấu hình>
Steps:
1. <hành động>
2. …
Actual: <điều quan sát được, đúng con số/chuỗi/HTTP status>
Expected (BR2): <hành vi đúng theo BR2>
[ảnh: evidence/<KEY>/<file>.png]

**Bug 2: …**
```

Giọng văn để agent của Dev tái hiện được ngay:
- Một hành động mỗi bước, theo đúng thứ tự, có giá trị nhập cụ thể. Không "kiểm tra", "xác minh".
- Actual và Expected là câu ngắn, đối xứng nhau (cùng chủ thể, khác kết quả). Không "hiển thị sai", ghi cái sai là gì.
- Precondition chỉ những gì cần để tái hiện. Không lặp lại ở Steps.
- Ảnh: chỉ ảnh chứng minh Actual, tối đa 2 ảnh mỗi bug, đặt ngay sau bug đó. Không có ảnh thì bỏ dòng.

**Dev được tag:** assignee của issue Jira (`getJiraIssue` → `assignee.accountId`). Không có assignee, hoặc QA muốn người khác → QA nêu tên/email, tra bằng `lookupJiraAccountId`. Không đoán account id; tra ra nhiều người thì hỏi QA chọn.

Gửi bản nháp cho QA, kèm dòng cuối: `Đăng lên <KEY>, tag <tên Dev>? (sửa gì cứ nói, hoặc "đăng" để đăng)`. QA sửa → soạn lại đúng phần đó, gửi lại. **Không đăng khi chưa có câu đồng ý của QA cho đúng bản nháp đang hiện.** QA chỉ đồng ý một số bug → chỉ đăng các bug đó.

## 3. Đăng (sau khi QA đồng ý)

1. **Ảnh:** mỗi ảnh gọi `uploadAttachmentToJiraIssue` (qua `executeWrite`) **phase 1** với `filePath` tuyệt đối → chạy `uploadCommand` trả về trong shell → lấy `fileId` + collection. Không chạy phase 2 (ảnh sẽ nằm trong comment, không cần đính riêng).
2. **Comment:** `addOrEditJiraIssueComment` với `contentFormat: "html"`, nội dung đúng bản QA đã duyệt:
   ```html
   <p><span data-type="mention" data-user-id="<accountId>">@<Tên Dev></span></p>
   <h3>Bug 1: <tên></h3>
   <p><strong>Precondition:</strong></p><ul><li>…</li></ul>
   <p><strong>Steps:</strong></p><ol start="1"><li>…</li></ol>
   <p><strong>Actual:</strong> …</p>
   <p><strong>Expected (BR2):</strong> …</p>
   <figure data-type="media-single" data-layout="center" data-width="60" data-width-type="percentage"><div data-type="media" data-media-type="file" data-id="<fileId>" data-collection="<collection>" data-alt="<file>.png"></div></figure>
   ```
   Escape `<`, `>`, `&` trong nội dung. Mỗi ảnh nằm ngay sau bug của nó.
3. Upload ảnh lỗi → vẫn đăng phần chữ chỉ khi QA đồng ý đăng không ảnh; không thì dừng và báo.
4. Ghi `runs/<KEY>/bugs.json`: `{"bugs": [{"title", "cases": ["TC-…"], "br": "BR2", "evidence": [...], "commentId", "postedAt", "dev": "<tên>"}]}`.
5. Báo QA: link issue, comment id, số bug đã đăng.

## Ranh giới

- Chỉ **thêm** comment mới. Không sửa description, field, status, label, assignee của issue; không tạo issue bug mới; không sửa comment của người khác. Sửa comment của chính mình chỉ khi QA yêu cầu, và vẫn cho QA xem trước.
- Không tự `report_bug` trên Testlane, không đổi status case.
- Không đưa credential, token, dữ liệu khách hàng thật vào comment hay ảnh. Ảnh có thông tin nhạy cảm → báo QA trước khi upload.
