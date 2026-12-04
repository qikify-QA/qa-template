---
name: qa-report-bug
description: "Báo bug từ case failed của một issue: (A) hiện case lỗi cho QA ngay khi test xong và hỏi có tạo BUG trên Testlane không, tạo khi QA đồng ý; (B) khi QA yêu cầu, đăng comment bug lên issue Jira gốc và tag Dev, soạn trong chat trước, đăng khi QA đồng ý; (C) Dev báo đã fix thì tự đặt BUG Testlane sang Done. Nội dung mỗi bug chỉ gồm tên, precondition, steps, actual, expected (dẫn BR), ảnh evidence. Dùng khi có case failed sau execute, khi người dùng nói \"report bug\", \"tạo bug\", \"log bug lên Jira\", \"comment bug cho dev\", \"dev đã fix <KEY>/<BUG-id>\"."
---

# qa-report-bug — BUG trên Testlane, comment Jira, đóng bug khi Dev fix

Luật chung: `.claude/qa-common.md`. Skill này là **chỗ duy nhất** tạo/đổi BUG trên Testlane và ghi lên Jira (chỉ thêm comment bug).

| Việc | Khi nào | Cần QA đồng ý? |
|---|---|---|
| A. Tạo BUG Testlane | Ngay khi một lượt execute kết thúc có case `failed` (qa-issue-run gọi, không đợi Gate 2 của issue khác) | Có: hỏi trong chat, tạo khi QA chọn |
| B. Comment Jira + tag Dev | Khi QA yêu cầu | Có: soạn nháp, đăng khi QA nói "đăng" |
| C. BUG → Done | Khi QA/Dev báo đã fix | **Không** hỏi lại |

## 1. Lấy bug

Input: issue key, có thể kèm danh sách case (`TC-…`). Đọc:
- `runs/<KEY>/results.md` (mục failed), `testcases.draft.json` (preconditions, steps, expected, `scopeRef`, `source`), `testcases.json` (status thật), `analysis.md` (bảng BR), `evidence/<KEY>/`.
- Thiếu file local thì đọc case trên Testlane (`list_test_cases` theo task) và `actualResult`.

Chọn bug:
- Chỉ case `failed`. Không lấy case `expected-unconfirmed` hay mang mã `Q` chưa trả lời (expected chưa có người xác nhận thì không log bug), trừ khi QA chỉ định rõ.
- Nhiều case fail cùng một nguyên nhân quan sát được (cùng actual, cùng bước) → **một** bug.
- Expected phải dẫn được về một `BR`. Case chỉ trỏ `IA`/`R` thì dẫn BR mà regression đó bảo vệ; không dẫn được BR nào → hỏi QA, không bịa.

## 2. Nội dung bug (dùng chung cho A và B)

Viết bằng ngôn ngữ của test case (mặc định tiếng Anh), trừ khi QA yêu cầu khác. Mỗi bug **chỉ** có các phần sau (dòng `@<Dev>` chỉ dùng cho comment Jira), không thêm môi trường, mức độ, phân tích nguyên nhân, đề xuất fix, mã TC hay lời chào:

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

**Dev được tag (chỉ B):** assignee của issue Jira (`getJiraIssue` → `assignee.accountId`). Không có assignee, hoặc QA muốn người khác → QA nêu tên/email, tra bằng `lookupJiraAccountId`. Không đoán account id; tra ra nhiều người thì hỏi QA chọn.

## 3A. Tạo BUG trên Testlane

Hiện cho QA trong chat, một tin cho mỗi lượt execute:

```
<KEY> — N case failed
| Bug | Case | Actual (1 dòng) | Severity đề xuất | Ảnh |
(nội dung đầy đủ từng bug theo mục 2 ngay dưới bảng)
Tạo BUG trên Testlane cho bug nào? ("tạo hết", "tạo 1, 3", hoặc "không")
```

Severity đề xuất theo priority của case (Critical/High → High, Medium → Medium, Low → Low; mất data, lộ data, chặn luồng chính → Critical). Không đứng chờ: các bước khác của issue vẫn chạy tiếp trong lúc QA chưa trả lời.

QA chọn bug nào thì với mỗi bug:
1. `report_bug` với `testCaseId` = case failed đầu tiên của bug (Testlane id trong `testcases.json`), `title` = tên bug, `description` = HTML của mục 2 (không gồm dòng tag Dev), `severity`. **Không** truyền `reportTo` (không đăng Slack/Jira) trừ khi QA yêu cầu. Bug gộp nhiều case: các case còn lại chỉ ghi vào `bugs.json`, không tạo bug trùng.
2. Ảnh: `add_bug_image` cho từng ảnh của bug đó.
3. Ghi `runs/<KEY>/bugs.json` (`bugId`, `title`, `cases`, `br`, `evidence`, `status: "To Do"`) và `bugId` vào case trong `testcases.json`.
4. Báo lại một dòng: bug id đã tạo.

## 3B. Comment Jira (khi QA yêu cầu)

Gửi bản nháp cho QA, kèm dòng cuối: `Đăng lên <KEY>, tag <tên Dev>? (sửa gì cứ nói, hoặc "đăng" để đăng)`. QA sửa → soạn lại đúng phần đó, gửi lại. **Không đăng khi chưa có câu đồng ý của QA cho đúng bản nháp đang hiện.** QA chỉ đồng ý một số bug → chỉ đăng các bug đó.

### Đăng (sau khi QA đồng ý)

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
4. Ghi vào `runs/<KEY>/bugs.json` của bug đó: `commentId`, `postedAt`, `dev`.
5. Báo QA: link issue, comment id, số bug đã đăng.

## 3C. Dev báo đã fix → BUG Done

QA (hoặc tin Dev QA dán vào) nói đã fix một bug (`BUG-…`), một issue (`<KEY>`), hoặc "đã fix hết": **không hỏi lại**.
1. Xác định bug: theo id; theo key thì mọi bug trong `runs/<KEY>/bugs.json` chưa `Done` (không có file thì lấy `bugId` trên các case của task qua `list_test_cases`). Không xác định được bug nào thì hỏi đúng 1 câu.
2. `update_bug` với `status: "Done"`, không đổi field khác. Bug đã có issue Jira (tạo với `reportTo: jira`) thì Jira giữ status: vẫn đặt, nhưng báo QA rằng webhook Jira có thể ghi đè.
3. Cập nhật `bugs.json` (`status: "Done"`, `doneAt`).
4. Báo một dòng: bug nào đã Done. Sau đó flow chạy lại các case của bug đó như lượt "chạy lại sau khi Dev fix" (`qa-issue-run`).

## Ranh giới

- Chỉ **thêm** comment mới. Không sửa description, field, status, label, assignee của issue; không tạo issue bug mới; không sửa comment của người khác. Sửa comment của chính mình chỉ khi QA yêu cầu, và vẫn cho QA xem trước.
- `report_bug` chỉ sau khi QA chọn ở 3A. `update_bug` chỉ để đặt Done ở 3C (hoặc sửa khi QA yêu cầu). Không đổi status case bằng tay: `report_bug` tự đánh case failed.
- Không đưa credential, token, dữ liệu khách hàng thật vào comment hay ảnh. Ảnh có thông tin nhạy cảm → báo QA trước khi upload.
