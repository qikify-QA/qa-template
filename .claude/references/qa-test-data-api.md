# Data API: Postman collection hoặc script `tests/api`

Agent `qa-test-data` chỉ đọc file này khi data plan có item API (endpoint, status code, header, payload). Issue thuần UI thì bỏ qua.

**Token:** chỉ token **staging** từ `.env`, gắn thẳng vào collection khi workspace không có member khác; workspace có member khác hoặc chưa rõ thì hỏi người dùng trước. Không bao giờ token production, password, session cookie hay `POSTMAN_API_KEY` trong collection; không in giá trị token ra chat. Không tự chạy load test khi setup: collection chỉ để chạy ở bước execute.

## 1. Có cần Postman không

Tạo Postman collection khi issue **nặng về back-end**. Coi là back-end-heavy nếu thoả **ít nhất một** trong các điều kiện:

- Test case nhắc trực tiếp tới **endpoint / HTTP method / status code** (`429`, `401`, `422`, `403`, `404`).
- Có case chỉ chạy được bằng **Postman/curl** (rate limit, header giả mạo, payload quá cỡ, IDOR cross-tenant, replay request).
- Issue thuộc nhóm: rate limiting, authentication/authorization, webhook, migration, API contract, security hardening, bulk/async job.
- **≥ 25%** số test case trong task cần gọi API trực tiếp.

Nếu không thoả điều kiện nào → **bỏ qua Postman**, nói rõ trong báo cáo là "không cần collection vì đây là issue thuần UI".

## 2. Tạo Postman collection

**Workspace:** lấy từ `POSTMAN_WORKSPACE_ID` trong `.env`. Biến trống thì hỏi người dùng.

> **Mục tiêu:** collection mở ra là **chạy được ngay** — người dùng không phải tự thêm biến, điền giá trị hay sửa Auth từng request.

0. **Thứ tự bắt buộc: data trước, collection sau.**
   - Request cần id/uuid từ data → **dựng và verify data trước** (mục 5–6 của agent), rồi mới tạo collection với các giá trị đó điền sẵn.
   - Data không tạo được (vd order thật, tài khoản thứ 2) → thử lấy từ data có sẵn bằng API hoặc tool read-only của product (tra guide) nếu phù hợp; không có thì để biến rỗng, ghi rõ trong `description` của biến và mục Blocked. Đây là ngoại lệ duy nhất được để biến rỗng.

1. **Biến đặt ở collection (`collection.variable`), giá trị lấy từ `.env`** — không tạo environment riêng (trừ khi người dùng yêu cầu).
   - Đọc `.env` bằng Python regex, lấy phần trong dấu nháy. Không dùng `cut -d= -f2-`: token có dạng `KEY="id|token" # comment`, `cut` lấy cả nháy và comment nên mọi token 401 giả. Trước khi kết luận token chết, kiểm định dạng. Không in giá trị ra chat/báo cáo.
   - Map `.env` → biến collection (tên biến đầy đủ của product xem `<knowledge>/_env.example`):
     | `.env` | biến collection | ghi chú |
     |---|---|---|
     | `QA_API_BASE` | `api_base` | base URL API staging |
     | token đủ quyền chung | `api_token` | **Auth chung** — mọi request kế thừa |
     | token khác cho từng case | đặt tên theo vai trò, vd `readonly_token`, `revoked_token`, `invalid_token`, `token_b` | chỉ thêm khi có case cần |
   - **Tên key token trong `.env` không đáng tin.** Trước khi gắn token vào `api_token`, **probe quyền** bằng request không ghi dữ liệu: gọi endpoint write với id không tồn tại (vd `999999999`) → `404` = qua kiểm tra quyền (dùng được), `403` = thiếu quyền. Chọn token theo kết quả probe, ghi nguồn thật vào `description` của biến.
   - Chỉ thêm biến mà request thực sự dùng. Kiểm tra base URL trong `.env` đã gồm path nào trước khi ghép URL, tránh lặp path.
   - Biến data của issue (`item_id`, `order_id`…) cũng đặt ở `collection.variable` với giá trị thật từ data đã dựng, kèm `description` ngắn (là gì / TC nào dùng).
   - Không đưa password đăng nhập (`*_PASSWORD`) hay `POSTMAN_API_KEY` vào collection — request API chỉ cần token.

2. **Auth: Bearer token ở collection-level**
   - `collection.auth = { type: "bearer", bearer: [{ key: "token", value: "{{api_token}}", type: "string" }] }`.
   - Request dùng token chính → **không khai báo `auth`** (tự inherit).
   - Request cần token khác → `request.auth` Bearer với biến tương ứng (`{{readonly_token}}`, `{{invalid_token}}`, `{{token_b}}`…).
   - Request test "không có token" → `request.auth = { type: "noauth" }`.

3. **Collection** — `mcp__postman__createCollection`. MCP `postman` chưa authorize thì dùng REST API: `POST https://api.getpostman.com/collections?workspace=<POSTMAN_WORKSPACE_ID>`, header `X-Api-Key` = `POSTMAN_API_KEY`:
   - `info.name`: `[<KEY>] <title issue>` — **giống hệt title task Testlane**, để trace.
   - `info.description`: link Jira + link/ID task Testlane + tóm tắt scope + out-of-scope.
   - **Ràng buộc đã kiểm chứng:** schema của `createCollection` **không cho phép `event` (test/pre-request script) trên request nằm trong folder** — item lồng chỉ nhận `description`, `item`, `name`, `request`. Muốn mỗi request có script assert riêng thì phải để **request ở top-level, phẳng**, và **đánh số theo nhóm** trong tên (`1.1`, `1.2`, `3.4`…) thay cho folder. Chỉ dùng folder khi lô request không cần script.
   - **Case security:** Cloudflare của Postman trả **403 HTML** nếu JSON chứa nguyên văn payload tấn công (`169.254.169.254`, `file:///etc/passwd`, `<img onerror>`, `<svg onload>`). Làm từ đầu: body dùng `{{ssrf_url}}` / `{{xss}}`, ghép chuỗi trong pre-request script (`'169.' + '254...'`).
   - **Mỗi request map tới 1 test case**, đặt tên `<số nhóm> TC-XXX-NNN — <tên case>` để đối chiếu 1-1 và vẫn nhìn ra nhóm.
   - `request.description`: chép Expected Result của test case đó vào, để người chạy biết kỳ vọng gì.
   - Dùng biến `{{api_base}}`, `{{order_id}}`… thay vì hardcode URL/id.
   - Header `Accept: application/json` (và `Content-Type` cho body JSON) khai báo ở từng request; **không** thêm header `Authorization` thủ công (đã có Auth).
   - Request upload file (form-data `type: file`): Postman API không đính file được → ghi trong `description` là cần chọn file trước khi Send. Đây là thao tác tay duy nhất còn lại.
   - Thêm `event.test` script assert đúng cái test case kỳ vọng, ví dụ:
     ```js
     pm.test("429 khi vượt limit", () => pm.response.to.have.status(429));
     ```
   - Case cần **lặp N request** (rate limit): tạo **một** request, chạy bằng Collection Runner với `iterations = N+1`, thay vì tạo N request trùng nhau. Pattern đếm đã dùng được:
     ```js
     // pre-request
     if (pm.info.iteration === 0) pm.collectionVariables.set('rl_count', 0);
     // test
     const LIMIT = 20;
     const n = Number(pm.collectionVariables.get('rl_count') || 0) + 1;
     pm.collectionVariables.set('rl_count', n);
     if (n <= LIMIT) pm.test(`#${n} <= ${LIMIT} -> khong 429`, () => pm.expect(pm.response.code).to.not.eql(429));
     else pm.test(`#${n} > ${LIMIT} -> 429`, () => pm.response.to.have.status(429));
     ```
     Assert **"không phải 429"** cho các request dưới ngưỡng, không assert `200` — body trong collection thường là placeholder tối giản nên `422` trước ngưỡng là bình thường (throttle chạy ở middleware, trước validation). Nói rõ điều này trong `description`.
   - Cần **xoay identity mỗi request** (test bypass): dùng `pm.sendRequest` trong pre-request để lấy giá trị mới rồi `pm.variables.set`.

4. Nếu data bổ sung xuất hiện sau khi đã tạo collection (vd người dùng đặt order xong), cập nhật lại `collection.variable` bằng `mcp__postman__patchCollection` / `putCollection` — không bảo người dùng tự điền.

## 3. Không tạo được collection thì viết script theo task

Dùng khi Postman không tạo được collection qua cả MCP lẫn REST API: không kết nối, lỗi xác thực, hết quota, hoặc gọi tạo vẫn lỗi sau một lần thử lại. Không bỏ qua case API, không nhờ người dùng tự tạo collection, không lưu collection JSON vào repo.

1. Viết **một file cho một task**: `tests/api/<KEY>.spec.ts`. Không gộp nhiều task vào một file.
2. Dùng helper `tests/api/_lib.ts`: `api('<TÊN_BIẾN_TOKEN>', '<TÊN_BIẾN_BASE_URL>')`, `env()`, `runData('<KEY>')`. Base mặc định `QA_API_BASE`. Bỏ tên biến token để gọi không có `Authorization`.
3. Mỗi case một `test()`, tên bắt đầu bằng mã case (`TC-PROJ-1234: ...`), assert đủ các vế của expected result.
4. Repo có thể public: token chỉ gọi qua tên biến `.env`; id lấy từ `runs/<KEY>/data.json`, không ghi cứng token, id tài khoản, tên môi trường.
5. Kiểm tra script nạp được: `npx playwright test --project=api tests/api/<KEY>.spec.ts --list`. Bước này không gọi API; execute mới chạy thật.
6. Thêm khối `api_script` vào `data.json`: `{ "path": "tests/api/<KEY>.spec.ts", "cases": ["TC-PROJ-1234"], "reason": "<vì sao không tạo được collection>" }`. Agent execute chạy theo khối này.

Verify: Postman thì đọc lại collection (`mcp__postman__getCollection`) xác nhận đủ request; script thì lệnh `--list` hiện đủ case. Ghi khối `postman` (collection id, tên biến, không giá trị) hoặc `api_script` vào `data.json`.
