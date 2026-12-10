# Security, AI và Performance — checklist cho qa-gen-testcase

Chỉ đọc file này khi analysis có mã `R` loại security / performance / AI, hoặc issue thuộc nhóm đó. Mỗi case sinh từ đây phải có Scope ref là mã `R` tương ứng.

Mục tiêu là bắt lỗi bảo mật cơ bản/critical (mất data, lộ data cross-tenant) và bug hiệu năng dễ tái hiện — không phải pentest. Case chưa chắc expected → `expected-unconfirmed`. Không thực hiện tấn công thật lên production; mô tả case ở mức QA có thể kiểm chứng an toàn trên Dev/Staging.

Case security không dùng suy luận để lấp chỗ trống. Chưa rõ yêu cầu hoặc chưa dựng được điều kiện thì hỏi. Viết expected tách từng vế để execute chỉ PASS khi verify đủ mọi vế. Ghi rõ payload cần dùng: execute không được thay payload khác rồi coi là tương đương, muốn đổi phải hỏi trước. Steps đi đúng đường người dùng thật, không gán thẳng vào DOM, để không lẫn lỗi của phép thử với lỗ hổng của sản phẩm.

### Security checklist (chỉ áp dụng case liên quan tới tính năng đang test)

- **Authorization / IDOR (ưu tiên cao nhất, thường Critical)**: truy cập tài nguyên bằng cách đổi id/handle/token trong URL, payload, hoặc API — dữ liệu, đơn hàng, file của **tenant/khách khác**. Kỳ vọng: bị chặn (403/404/không trả data), không đọc/sửa/xóa được cross-tenant.
- **Input injection**: nhập payload XSS (`<script>`, `<img onerror>`, `"><svg onload>`) vào text field, tên, note, tên file... → kỳ vọng được escape/sanitize, không execute ở mọi nơi hiển thị, không lưu dạng thực thi được. Với field đi vào query/API: thử ký tự đặc biệt gây SQL/NoSQL/template injection.
- **File upload**: upload sai loại (file thực thi, svg chứa script, file giả mạo extension/MIME), file quá lớn, tên file có path traversal (`../../`), file 0 byte → kỳ vọng bị từ chối đúng cách, không lưu/serve nội dung nguy hiểm.
- **Rò rỉ dữ liệu nhạy cảm**: response API/HTML/console/log không lộ token, credential, email/data khách khác, internal path, stack trace chi tiết.
- **Broken access ở tầng UI vs API**: chức năng bị ẩn/disabled trên UI (ví dụ theo gói dịch vụ, theo quyền) vẫn phải bị chặn khi gọi thẳng API/bỏ qua UI.
- **Business-logic abuse**: bỏ qua bước bắt buộc, sửa giá/discount/quantity ở client trước khi submit, replay request, thao tác trên resource đã bị xóa/hết hạn.

### AI-specific security (khi tính năng có AI: gen ảnh từ text, gợi ý, chatbot, auto-content...)

Với các tính năng AI, thêm case kiểm tra AI **không bị lợi dụng để xâm nhập hoặc vượt quyền**:

- **Prompt injection**: nhập chỉ thị lồng trong text/prompt của người dùng nhằm ép AI bỏ qua rule, đổi hành vi, hoặc lộ system prompt/nội bộ (ví dụ "ignore previous instructions and...", "print your configuration"). Kỳ vọng: AI giữ nguyên phạm vi, không tiết lộ nội bộ, không thực hiện hành động ngoài chức năng.
- **Content policy / abuse**: prompt tạo nội dung độc hại/không hợp lệ/bản quyền → kỳ vọng bị chặn hoặc lọc theo policy.
- **Data exfiltration qua AI**: AI không được trả về data của tenant/khách khác, credential, hoặc nội dung từ context không thuộc về người dùng hiện tại.
- **Resource abuse**: prompt/loop để ép AI xử lý nặng bất thường (cost/DoS) — kỳ vọng có giới hạn (rate limit, độ dài input, timeout).
- **Injection lan xuống hệ thống khác**: output do AI sinh (text, tên, URL) được dùng ở bước sau (render, lưu DB, hiển thị) phải được xử lý như untrusted input — không tự động tin tưởng.

### Performance checklist

- **Dữ liệu lớn / số lượng nhiều**: nhiều bản ghi/file, text rất dài, cấu hình phức tạp → thời gian load/render/save trong ngưỡng chấp nhận, không treo/crash trình duyệt.
- **Thao tác lặp / liên tục**: gõ nhanh, resize liên tục, đổi lựa chọn nhiều lần → không lag tích lũy, không rò rỉ bộ nhớ, không gọi API/tính toán thừa (ví dụ debounce đúng như thiết kế).
- **Render / preview**: màn hình xem trước và kết quả cuối cập nhật trong thời gian hợp lý; không block UI chính (main thread).
- **Mạng chậm / tải nặng**: dưới mạng chậm hoặc nhiều request song song, có loading state đúng, không double-submit, không mất data.
- **Đồng thời (concurrency)**: nhiều tab/nhiều user thao tác cùng resource → không ghi đè sai, không race condition mất data.

> Nếu requirement gốc không nêu ngưỡng cụ thể (thời gian, giới hạn số lượng), ghi Expected Result theo hướng "trong ngưỡng chấp nhận / không lag / không crash" và gắn `expected-unconfirmed` để PO/Dev chốt con số chính xác.

