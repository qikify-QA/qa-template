---
name: qa-issue-run
description: "Chạy trọn quy trình QA của product đang làm cho một hoặc nhiều issue Jira (vd `qa-issue-run PROJ-123 PROJ-124`): phân tích → sinh test case → dựng test data → preflight → execute → báo cáo, lưu trạng thái ở runs/<KEY>/ để chạy tiếp được khi bị ngắt. Chỉ dừng ở 2 điểm review: Gate 1 (câu hỏi blocking + assumption, gửi một lần; issue Ready tự qua) và Gate 2 (báo cáo cuối + ảnh render cần nhìn). Dùng khi người dùng nói \"chạy issue này\", \"test trọn PROJ-123\", \"qa-issue-run\", \"làm hết từ phân tích tới execute\", hoặc đưa nhiều key cùng lúc."
---

# qa-issue-run — điều phối trọn một/nhiều issue

Mục tiêu: người dùng chỉ phải xem **2 lần** — Gate 1 (câu hỏi) và Gate 2 (kết quả). Mọi thứ khác skill tự quyết theo các nguồn đã có, và chỉ báo lại những gì thật sự không tự giải quyết được.

Người dùng giao lẻ từng bước thì vẫn gọi skill/agent tương ứng, nhưng ghi vào đúng `runs/<KEY>/`.

## Nguồn dùng chung (đọc, không chép lại)

| File | Dùng để |
|---|---|
| `<knowledge>/_product-guide.md` | Bản đồ, môi trường, giới hạn test; gắn `env-blocked` sớm |
| `node scripts/qa/kb_context.mjs` → `runs/<KEY>/context.md` | Knowledge của feature (oracle = `CONFIRMED_EXPECTED` có nguồn hợp lệ, không conflict, không known defect), ghim một snapshot cho cả run |
| `.claude/testlane-status-sync.md` mục 0 | Project Testlane `TESTLANE_PROJECT_ID`; Testlane chỉ cho task/case, không đọc context ở đó |
| `.claude/test-data-catalog.md` | Data đặc thù có sẵn |
| `<knowledge>/_flows/troubleshooting.md` | Cách gỡ block đã gặp |
| `<knowledge>/_flows/` | Cách thao tác, đọc `README.md` rồi đúng file theo chủ đề |
| `scripts/qa_runctl.py` (gọi tắt `R`) | Nhật ký lượt chạy, giữ quyền tài nguyên dùng chung |
| Skill `qa-requirement-analysis`, `qa-gen-testcase`, `qa-create-ccr`, `qa-report-bug`; agent `qa-testcase-review`, `qa-test-data`, `qa-execute-testcase`, `qa-prod-verify` | Từng bước — skill này chỉ điều phối |

Luật chung cho mọi bước (knowledge, state một chế độ, Testlane, Jira, credential, ghi mốc thời gian): `.claude/qa-common.md`.

## State: `runs/<KEY>/`

| File | Ai ghi | Nội dung |
|---|---|---|
| `state.json` | skill này | `{"key", "title", "phase", "gate1": "auto-pass|waiting|answered", "server", "runId", "testlane": {"taskId", "taskStatus", "synced"}, "dev": {"accountId", "name"}, "updated"}`. `dev` = Dev để tag trong comment Jira, ghi ở P1 |
| `ticket.md` | qa-requirement-analysis | AC + comment quyết định, nguyên văn, mã `AC1`/`C1`; BR trỏ về đây, lint `--analysis` kiểm mọi AC có chỗ |
| `analysis.md` | qa-requirement-analysis | Bản Requirement Analysis: BR, IA, Out of Scope, R, Environment Limits, Readiness, BR cho CCR |
| `decisions.md` | qa-requirement-analysis, qa-gen-testcase, skill này | Nguồn duy nhất của Self-resolved và bảng `Q`/`A`: câu hỏi, đề xuất, **câu trả lời** (ai, ngày), case bị ảnh hưởng, đã áp chưa |
| `testcases.draft.json` | qa-gen-testcase | Lô nháp (mã `D01`…), qua `lint_cases.mjs` + một lần review trước khi lên Testlane |
| `review.json` | agent qa-testcase-review | Review analysis + case một lượt: thay đổi đã áp + câu hỏi chuyển thành `A`/`Q` |
| `testcases.json` | qa-gen-testcase | Task Testlane + map mã nháp `D01` → mã Testlane, nhãn, mã `A`/`Q`; case chờ `Q` có `pending`, chưa có `testlaneId` |
| `data.json` | qa-test-data | Data đã dựng (cũng là ledger để dọn data), case phục vụ (mã Testlane), file upload, phần blocked |
| `context.md` | `node scripts/qa/kb_context.mjs` (gọi trong qa-requirement-analysis) | Knowledge của các key IA: oracle / cần xác nhận / quan sát / gap |
| `context.json` | `kb_context.mjs` | Full SHA của snapshot, key, kết quả pull |
| `ccr.md` | qa-issue-run (P6) | CCR của task, đính vào task và submit ngay khi task `ready-to-deploy` |
| `results.md` | qa-execute-testcase | Kết quả execute theo template cố định; Gate 2 cắt phần đầu file này |
| `bugs.json` | qa-report-bug | BUG Testlane, case (mã Testlane), comment Jira |
| `timeline.jsonl` | `scripts/issue_timing.py` | Mốc thời gian từng bước làm / chờ (chỉ ghi nối thêm) |

`phase` lần lượt: `init → analyzed → cases-drafted → cases-reviewed → cases-created → gate1 → data-ready → preflight → executing → done → ccr-submitted | ccr-not-needed | ccr-attached → prod-ready → prod-verified (done) | prod-failed | prod-not-run`.

**Chạy tiếp khi bị ngắt:** đọc `state.json`, **đối chiếu Testlane trước** (`.claude/testlane-status-sync.md` mục 3), bắt đầu lại từ phase đang dở; file của phase đã xong thì dùng lại, không làm lại. Phase `executing` bị ngắt → lượt mới gọi `R start` sẽ hiện `pending` của lượt cũ; agent execute xử lý theo quy tắc khôi phục.

## Đồng bộ status Testlane (bắt buộc)

Theo `.claude/testlane-status-sync.md`: status task đổi theo mốc (P0/P2 `in-progress` → cuối lượt `waiting-for-dev` hoặc `ready-to-deploy`; không bao giờ tự đặt `done`), status case ghi ngay khi có kết quả, đối chiếu cuối lượt và khi resume, không ghi đè thay đổi tay của người dùng.

## Ghi mốc thời gian (bắt buộc)

Mỗi bước ghi `start` ngay trước khi bắt đầu và `end` ngay khi xong, bằng `T` = `python3 scripts/issue_timing.py`:

| Mốc | Lệnh start | Lệnh end |
|---|---|---|
| P1 Phân tích | `T start <KEY> analysis` | `T end <KEY> analysis` |
| P2 Sinh test case | `T start <KEY> testcase` | `T end <KEY> testcase` |
| Gate 1 chờ PO/Dev trả lời | `T wait-start <KEY> po-dev-reply --note "Q1,Q3"` (lúc gửi Gate 1) | `T wait-end <KEY> po-dev-reply` (lúc người dùng dán câu trả lời; nếu người dùng nói giờ Dev trả lời thật thì thêm `--at`) |
| P3 Dựng data | `T start <KEY> data` | `T end <KEY> data` |
| P4 Preflight | `T start <KEY> preflight` | `T end <KEY> preflight` |
| Chờ người dùng làm tay (login/2FA, đổi config) | `T wait-start <KEY> user-action --note "<việc>"` | `T wait-end <KEY> user-action` |
| Chờ Dev deploy bản fix | `T wait-start <KEY> deploy` | `T wait-end <KEY> deploy` |
| Chờ job nền staging (import, render, sync) | `T wait-start <KEY> staging-job --note "<job + id>"` (lúc job được tạo) | `T wait-end <KEY> staging-job` (lúc job xong, hoặc `--note "kẹt, báo Dev"` khi bỏ chờ) |
| P5 Execute (agent tự ghi) | `T start <KEY> execute` | `T end <KEY> execute` |
| Chờ người dùng review render | `T wait-start <KEY> render-review` (lúc gửi Gate 2) | `T wait-end <KEY> render-review` (lúc người dùng duyệt xong) |
| Gate 2 báo cáo | `T start <KEY> report` | `T end <KEY> report` (= issue xong) |

- Làm lại một bước (vd execute bổ sung sau khi PO trả lời khác đề xuất) → thêm một cặp start/end mới, `--note` ghi lý do.
- Chờ và làm có thể chồng nhau (Gate 1 không chặn case độc lập) — cứ ghi đúng thực tế.
- Bị ngắt giữa bước: khi resume, nếu bước đó còn mở thì `end` với `--note "bị ngắt"` rồi `start` lại.
- Gate 2 kèm `T show <KEY>`. Xem trung bình nhiều issue: `T report` (chỉ tính issue đã xong; `--all` để tính cả đang chạy).

## Quy trình

### P0 — Khởi tạo
- Mỗi key: tạo `runs/<KEY>/` nếu chưa có, đọc title thật từ Jira (`mcp__atlassian__getJiraIssue`, kèm `comment`). Đã có `state.json` → resume.
- Task Testlane của key đã có sẵn và đang `todo` → đặt `in-progress` (theo file đồng bộ).
- Nhiều key: xử lý P1–P2 **lần lượt từng issue** (rẻ, cần ngữ cảnh), gom Gate 1 chung, rồi P3–P5 song song theo mục "Song song".

### P1 — Phân tích
Gọi skill `qa-requirement-analysis` (tool `Skill`, args: `<KEY> — gọi từ qa-issue-run`). Skill đó áp **thang quyết định** (ticket/comment → knowledge `CONFIRMED_EXPECTED` → probe staging/production read-only → tính năng tương tự), ghi `analysis.md` + `decisions.md`, không hỏi giữa chừng. Cùng bước này, lấy assignee của ticket Jira (`getJiraIssue` → `assignee.accountId`, `assignee.displayName`), mặc định coi là Dev, ghi vào `state.json`: `"dev": {"accountId": "...", "name": "..."}`. Ticket chưa có assignee thì không ghi. Resume mà `state.json` đã có `dev` thì giữ nguyên, không ghi đè (lúc đó ticket có thể đã chuyển assignee sang QA). `phase = analyzed`.

### P2 — Sinh test case
Gọi skill `qa-gen-testcase` (args: `<KEY> — gọi từ qa-issue-run, input runs/<KEY>/analysis.md`). Mỗi case truy về một mục scope (`BR`/`IA`/`R`) của bản phân tích, có `source` cho expected, không case ngoài scope, không trần số lượng; nhãn `expected-unconfirmed` / `env-blocked`; mã `A`/`Q`. Skill đó tự chạy nháp → `lint_cases.mjs` (`phase = cases-drafted`) → agent `qa-testcase-review` review **analysis + case đúng một lần** (`phase = cases-reviewed`) → tạo lên Testlane các case không chờ `Q`, ghi `testcases.json` (`phase = cases-created`). Câu hỏi của reviewer đã thành `A`/`Q` trong `decisions.md`, đi chung Gate 1; không có vòng review thứ hai.

### Gate 1 — một lần duy nhất
- **Tự qua** khi `Readiness = Ready` và không có câu blocking: ghi `decisions.md` "Gate 1: auto-pass (Ready)", `gate1 = auto-pass`, đi tiếp. Còn `A` chưa gửi Dev → gửi **một** tin ngắn, không chặn flow: `## Assumption — <KEY>` + `**Cần bạn:** gửi các assumption này cho Dev? ("post" / sửa gì / "không")` + bản nháp `qa-report-bug` mục 4 (chỉ khối Assumptions). Nhiều issue thì gom một tin. Assumption vẫn hiện ở Gate 2 (im lặng = đồng ý).
- **Còn câu blocking** → gửi **một** tin **cho người dùng trong chat**, gom tất cả issue trong lượt. Tin có sẵn bản nháp comment gửi Dev (tiếng Anh, chỉ Q và A, format `qa-report-bug` mục 4) sinh từ các dòng chưa trả lời và chưa gửi của `decisions.md`. Skill **chỉ đăng comment Jira khi người dùng duyệt đúng bản nháp** ("post"/"đăng", có thể chỉ một số issue); không gửi Dev qua kênh nào khác.
  ```
  ## Gate 1 — <KEY>, <KEY>
  **Cần bạn:** duyệt comment gửi Dev ("post" / sửa gì), hoặc tự trả lời Q (đúng/sai là đủ).
  ### <KEY> <title> — Readiness: Partially Ready · task <id>: N case đã tạo, K case nháp chờ Q · reviewer sửa M mục
  Vấn đề / Dev giải quyết / Cần kiểm thử   (3 dòng, chép nguyên mục 1 của analysis.md)
  | Scope ref | Case |   (output của lint_cases.mjs, dùng mã Testlane; case chưa tạo ghi D07 (chờ Q1))
  Case chờ: Q1 → D07, D08 · Q2 → D09
  #### Comment gửi Dev (bản nháp)
  (khối `qa-report-bug` mục 4, nguyên văn sẽ đăng)
  ```
  Không lặp lại bảng Q/A trong tin: câu hỏi và assumption chỉ hiện một lần, trong bản nháp.
  `gate1 = waiting`. Mọi case còn lại đều mang mã `Q` → task `waiting-for-dev`; còn case chạy được thì giữ `in-progress`. **Không đứng chờ:** case **không** mang mã `Q` nào đi tiếp P3–P5 bình thường; chỉ case mang mã `Q` chưa trả lời bị giữ lại.
- **Khi người dùng trả lời** (có thể vào bất kỳ lúc nào): ghi câu trả lời vào `decisions.md`; người dùng sửa BR/IA/scope hay case (không chỉ trả lời Q) → ghi bài học (`.claude/qa-common.md` mục "Tự học"); đáp án khớp đề xuất → bỏ giữ; khác → gọi `qa-gen-testcase` sửa **đúng** các case mang mã đó (update/skipped/thêm lẻ). Case `pending` của câu `Q` được tạo lên Testlane lúc này, theo đáp án. Rồi dựng data + execute bổ sung chỉ cho các case đó. Người dùng phản đối một assumption → xử lý y như câu `Q` sai đề xuất. Dev trả lời trên Jira → `qa-report-bug` mục 4 đọc comment mới và ghi vào `decisions.md`.
- Không có câu trả lời tới lúc Gate 2 → các case đó để `not-run`, liệt kê ở Gate 2.

### P3 — Dựng data
Gọi agent `qa-test-data` (prompt: `<KEY>`, `runs/<KEY>/`, title issue nguyên văn, server Playwright + run-id khi chạy song song). Không duyệt Data Plan lại (Gate 1 đã qua), trừ khi plan cần sửa tài nguyên dùng chung đang bị lượt khác giữ. Ghi `data.json`. File test-data kho còn thiếu nằm ở `missingFiles` của `data.json` (agent không tự tạo); case cần file đó chờ, case khác đi tiếp. `phase = data-ready`.

### P4 — Preflight (gom một lần cho mọi issue)
Gọi agent `qa-execute-testcase` ở **chế độ preflight** cho từng issue (prompt: "CHỈ chạy mục 0 Preflight + mục 2, không chạy case, trả danh sách việc cần người dùng"). Gom kết quả mọi issue → **một** tin cho người dùng nếu có việc cần làm (login/2FA, đổi config môi trường, xác nhận bản đã deploy), dạng `## Preflight — <KEY>, <KEY>` + `**Cần bạn:**` + bảng `| Issue | Việc cần làm | Case bị chặn |`. `missingFiles` của mọi issue vào cùng tin này, mỗi file một dòng (thư mục, tên, thông số, cách tạo đề xuất): người dùng đồng ý tạo → chạy đúng lệnh `make_image.mjs` đã đề xuất; người dùng đưa file → đặt vào kho, thêm dòng Index. Xong thì gọi `qa-test-data` dựng bổ sung chỉ cho các case đang chờ file, xoá khỏi `missingFiles`. Issue nào không cần gì thì vào P5 ngay; issue còn chờ việc thì chỉ case phụ thuộc chờ.

### P5 — Execute
Gọi agent `qa-execute-testcase` cho mỗi issue, prompt ghi đủ:
- Key, task Testlane, đường dẫn `runs/<KEY>/` (decisions, testcases, data).
- **Server Playwright** và **run-id** (`<KEY>-run-NN`) — xem "Song song".
- Case đang bị giữ chờ câu `Q` → không chạy.
- Nhắc: evidence ở `evidence/<KEY>/`; không đính ảnh Testlane, không sửa notes task, không comment Jira; không tự tạo bug; không xoá test data; luôn khôi phục thay đổi tạm thời; chỉ dừng cả lượt khi môi trường sai.
- Report cuối phải có output của `R finish`.
Agent ghi `results.md`, đối chiếu status case với Testlane và đặt status task cuối lượt (file đồng bộ, mục 1–3). Câu hỏi đổi setup phát sinh giữa chừng → agent ghi thành `Q` trong `decisions.md` và đưa mã lên đầu báo cáo; skill **chuyển ngay** cho người dùng (không đợi các issue khác xong) dạng `## Câu hỏi — <KEY>` + `**Cần bạn:** trả lời Q3` + dòng Q3 (câu hỏi, đề xuất, case chờ). `phase = done`.
- **Có case `failed`:** lượt execute của issue nào xong là **ngay lúc đó** hiện case lỗi trong chat và hỏi có tạo BUG trên Testlane không (`qa-report-bug` mục 3A), không đợi issue khác hay Gate 2. Trong lúc chờ trả lời, các bước khác vẫn chạy. QA chọn bug nào thì tạo bug đó.

### Dev báo đã fix (người dùng nói trong chat)
Người dùng báo "dev đã fix <KEY>" / "đã fix BUG-…" → **không hỏi lại**: gọi `qa-execute-testcase` chạy lại các case của bug đó theo đúng steps gốc (lượt "chạy lại sau khi Dev fix", task về `in-progress`), rồi `qa-report-bug` mục 3C: case của bug pass hết → BUG sang `Done`; còn fail → BUG giữ nguyên (không Done, không tạo BUG mới), báo QA "BUG-… vẫn lỗi sau fix". Case pass → task đi tiếp tới `ready-to-deploy` và P6.

### P6 — CCR, ngay khi task sang `ready-to-deploy`
Task kết thúc execute ở `ready-to-deploy` (sau Gate 2 nếu có review render) → soạn CCR theo `how-to-request` của qa-knowledge và **submit luôn**, không đợi deploy hay `done`. Mỗi task một CCR. `phase = ccr-submitted` (hoặc `ccr-not-needed`).
- **Không cần CCR:** đối chiếu BR của thay đổi với `runs/<KEY>/context.md`. Mọi BR đã có trong knowledge đúng như đã verify, và không có mục cập nhật flow nào, thì không soạn CCR. Ghi `ccr: { outcome: "not-needed", reason, kb_refs: [<product>/<object>/<kb_id>, ...] }` vào `runs/<KEY>/state.json`, không đổi status task. Không tạo CCR rỗng hoặc lặp lại canon. Còn nghi ngờ thì soạn CCR.
- **Soạn** bằng skill `qa-create-ccr` (tool `Skill`, args có `workflow`: skill không hỏi lại). Repo đích `$QA_KNOWLEDGE_DIR`, product `$QA_PRODUCT`. Input lấy từ `runs/<KEY>/` (`analysis.md`, `decisions.md`, `testcases.json`, `results.md`). Đọc Jira chỉ khi MCP Atlassian dùng được.
  - **Claim** = BR của thay đổi có case `passed` trên staging. Không đưa case `expected-unconfirmed`, assumption chưa được trả lời, hay quan sát ngoài BR.
  - **Nguồn:** ghi đúng 1 loại mỗi claim. `decisions.md` có câu trả lời PO/Dev thì dùng `po_dev_confirm` và ghi id case ở Locator. Không có thì dùng `test_case` (id case Testlane + ngày chạy staging) kèm **Căn cứ expected**: ticket, comment hoặc spec mà expected dựa vào, lấy từ Notes của case hoặc BR mà `Scope ref` trỏ tới. Ngày nguồn = ngày chạy test hoặc ngày comment, **không** phải ngày resolve ticket. Trích nguyên văn: expected result / actual result của case, câu trả lời trong `decisions.md`.
  - **Object / feature:** key IA của analysis. Key nằm ở dòng `Knowledge gap:` (key local): `feature_key` ghi `MỚI: <slug>`, kèm `name` và `scope` (Thuộc / Không thuộc) lấy từ `node scripts/qa/sync_objects.mjs --show <key>`. Object local: nêu thành ghi chú trong claim, không ghi như key có thật. Không đưa tag mã ticket.
  - **Không hỏi người dùng:** mức gấp `MEDIUM` (dùng `HIGH` chỉ khi CCR sửa một item knowledge đang sai với hành vi vừa verify trên staging), 1 CCR cho task này, chỉ giữ khối có dùng. Ghi các lựa chọn này vào report.
  - Lưu file: `runs/<KEY>/ccr.md`. Mọi dòng ở mục "BR cho CCR" của analysis đưa vào cùng CCR như một claim (nguồn `po_dev_confirm`, người xác nhận và trích nguyên văn lấy từ bảng). Mục "Cập nhật flow" trong `results.md` và bài học liên quan task này `lessons.mjs list --for-ccr --key <KEY> --objects <key IA của analysis>` đưa vào khối C (bài học không liên quan để cho CCR của task khác); submit xong `lessons.mjs mark <id..> --status ccr-sent --ref <proposal id>`.
- **Đính vào task:** `get_task_ccr` trước. `ccrStatus = submitted` nghĩa là task đã submit rồi, không đính lại. Lấy lại proposal id: `list_context_board_proposals({ project_id })`, tìm Proposal có `sourceTaskId` = id task Testlane, ghi vào `runs/<KEY>/state.json` (`ccr`). Không tìm thấy thì báo người dùng. Còn lại thì `set_task_ccr_file` (filename `CCR-<YYYY-MM-DD>-<KEY>.md`).
- **Submit** bằng `submit_task_ccr`. Session chưa có tool này thì dừng ở đây: `phase = ccr-attached`, báo người dùng. **Không** dùng `create_proposal` thay thế, vì proposal tạo kiểu đó mất liên kết với task.
- **Không** kéo Proposal: để ở `Todo`, context builder tự nhặt (theo `qa-create-ccr`, bản gốc ở qa-knowledge). Phần xử lý sau submit không còn liên quan tới task.
- Submit lỗi (vd còn `<<<`): sửa file, đính lại, submit lại. Vẫn lỗi thì báo lỗi; không chặn P7.
- Submit thành công: ghi proposal id vào `runs/<KEY>/state.json` (`ccr`), kèm `knowledge_sha` lấy từ `runs/<KEY>/context.json`. Status task giữ `ready-to-deploy`.
- Production verify sau đó fail và Dev sửa làm đổi hành vi đã gửi: soạn CCR bổ sung cho đúng claim đó (ghi `SUPERSEDES` claim cũ), không sửa CCR đã submit.

### P7 — Spec production
Sau P6 → gọi agent `qa-prod-verify` chế độ **author** (prompt: key, `runs/<KEY>/`). Agent chọn happy case, viết spec theo object, dựng fixture, chạy pass trên staging. `phase = prod-ready`. Task `waiting-for-dev` thì chưa làm P6–P7 — làm khi chạy lại và đạt `ready-to-deploy`.

### Sau deploy — verify production (người dùng gọi trong chat)
Người dùng báo "đã deploy PROJ-123, PROJ-124" → gọi `qa-prod-verify` chế độ **verify** với **cả danh sách** một lần (runner gộp spec, bỏ trùng, chạy song song). Pass hết → agent đặt `done` (CCR đã submit ở P6). Còn fail → `waiting-for-dev`. Task chưa có P6–P7 → làm trước rồi verify. `phase = prod-verified` (= done) / `prod-failed` / `prod-not-run` (chưa kết luận: thiếu fixture/session — task giữ `ready-to-deploy`).
- Issue sang `prod-verified`: chạy `node scripts/qa/cleanup.mjs <KEY>` (chạy thử), đưa tổng dung lượng + danh sách vào báo cáo và hỏi "dọn?". Người dùng đồng ý thì `--apply`. Script không đụng `tests/` (spec production), `test-data/` và data trên môi trường.

### Gate 2 — báo cáo cuối
Một tin, gom mọi issue. Phần kết quả **chép nguyên** từ `results.md` (template ở `qa-execute-testcase` mục "Báo cáo cuối"), không viết lại:
```
## Gate 2 — <KEY>, <KEY>
**Cần bạn:** <xem N ảnh render · chọn bug · phản đối assumption nếu sai> | **Không cần làm gì.**
### <KEY> <title>
Vấn đề / Dev giải quyết / Cần kiểm thử   (3 dòng, chép nguyên mục 1 của analysis.md)
(results.md: từ dòng `Run` tới hết mục `### Cần bạn xem`)
Assumption đang dùng (im lặng = đồng ý): A1 <giả định> · A2 …
Q còn mở: Q1 → D07, D08 | không
### Chung
- Môi trường: lỗi staging cần báo Dev · data giữ lại · thay đổi chưa khôi phục được (từ `R finish`)
- Bài học: mới ghi trong lượt · `chờ xác nhận` (`lessons.mjs list --unconfirmed`) · đề xuất sửa skill (`--for-skill`, kèm đoạn sửa cụ thể; chỉ soạn để đưa thành PR vào `qa-template`, không sửa skill ở máy local)
```
Người dùng trả lời review render / quyết định case → cập nhật case đó rồi tính lại status task. Muốn comment bug cho Dev → `qa-report-bug` 3B.

## Song song (nhiều issue)

- Tối đa **3 issue execute cùng lúc**, mỗi agent một server: `playwright-2`, `playwright-3` (context riêng), `playwright` (profile cố định, ưu tiên cho issue cần login tay/2FA). Hai agent chung một server là chung browser và tab, sẽ giẫm lên nhau. Ghi rõ server và run-id trong prompt mỗi agent.
- Server riêng chưa đủ: data phía server vẫn chung. Tài nguyên riêng (server, data lượt tự tạo) không cần lock. Tài nguyên dùng chung (setting tài khoản, cấu hình môi trường, data có sẵn, item tái sử dụng) bắt buộc giữ quyền bằng `R acquire`, không cần xếp lịch trước: chỉ một lượt giữ được, lượt kia chạy case khác rồi quay lại. Không cho 2 lượt sửa cùng một item.
- Lệnh `R`: `start` (in `pending` tồn đọng), `acquire` (write: một lượt; read: lượt chỉ đọc nhưng phụ thuộc setting; hai chế độ loại trừ nhau), `change` (ghi trước khi đổi), `restored`, `release` (kèm giá trị đã trả + cách verify), `keep`, `finish` (giữ lại / đã khôi phục / chưa khôi phục được). Khôi phục thất bại thì giữ lock, chỉ chặn các lượt phụ thuộc tài nguyên đó. `takeover` từ chối nếu lượt cũ vẫn `running`, trừ khi có `--confirm-interrupted` kèm `--actual` (giá trị thực tế đã kiểm).
- Gặp block đã có trong `<knowledge>/_flows/troubleshooting.md` và bài học còn đúng → agent tự phục hồi, ghi nguồn + bằng chứng, không hỏi lại người dùng. Thất bại thì đánh dấu cần kiểm tra lại, thử tối đa 2 phương án. Gỡ được bằng cách mới → ghi ngay `lessons.mjs add` kind `block` (các lượt khác cùng run dùng được luôn), rồi đi CCR khối C ở P6; cách đụng business rule, mở rộng quyền hoặc đổi tiêu chí Pass thì `needsConfirm`.
- Dùng throttle/route để giả lỗi mạng: phải chứng minh sản phẩm đi vào nhánh xử lý lỗi, và gỡ ngay sau case.
- Analysis và qa-gen-testcase chạy tuần tự trong skill này; chỉ P3/P5 chạy nền song song (`Agent`, `run_in_background`).
- Phiên login hết hạn (agent báo bị đẩy về login) → nhờ người dùng login lại, restart Claude Code nếu server cần nạp lại; trong lúc đó dồn issue sang server `playwright`.

## Ranh giới

- Không tạo / sửa issue Jira. Comment Jira chỉ qua `qa-report-bug`, sau khi người dùng đồng ý bản nháp. BUG Testlane chỉ tạo khi người dùng chọn (`qa-report-bug` 3A); người dùng báo Dev đã fix thì chạy lại case, pass mới đặt BUG `Done`, không hỏi lại (3C).
- Không xoá test data — chỉ khi người dùng yêu cầu.
- Không coi workaround là tiêu chí Pass; quan sát mới không tự thành business rule (ghi vào analysis/decisions dưới dạng assumption, chờ xác nhận).
- Người dùng chỉ bị hỏi ở Gate 1, P4 (nếu có việc cần làm tay), câu đổi setup phát sinh giữa chừng, câu "tạo BUG cho case failed nào" sau mỗi lượt execute, và Gate 2.
