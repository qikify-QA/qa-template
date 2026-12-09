# test-data: kho file mẫu dùng chung

File chia theo **loại / mục đích test**, không theo issue. Issue cần file thì tra bảng Index, dùng lại file có sẵn, ghi đường dẫn vào `runs/<KEY>/data.json` (`files`). Không copy file sang thư mục riêng của issue, không tạo thư mục theo mã issue.

Chỉ commit file này (`.gitignore` bỏ qua mọi file khác trong `test-data/`). Script dọn (`scripts/qa/cleanup.mjs`) không bao giờ xoá gì trong `test-data/`.

## Thư mục

| Thư mục | Dùng để test | Ví dụ file |
|---|---|---|
| `photo/` | Upload ảnh, crop, effect, preview: ảnh có chủ thể rõ, kích thước thường (0.5–12 MP) | chân dung, thú cưng, sản phẩm, phong cảnh |
| `file-size/small/` | Biên dưới dung lượng (vd chặn `< 10 KB`) | ảnh 9 KB, 10 KB |
| `file-size/large/` | Dung lượng lớn, giới hạn upload | JPEG 12 MB, 20 MB |
| `file-size/megapixel/` | Số megapixel / kích thước pixel lớn | 8000×8000 (64 MP) |
| `file-format/` | Định dạng được nhận / bị từ chối, file hỏng, sai đuôi | `.png` trong suốt, `.webp`, `.heic`, `.gif`, file 0 byte |
| `exif/` | Hướng ảnh EXIF orientation 1–8 | `exif-6-portrait.jpg` |
| `layout/` | So vị trí, căn lề, crop (ảnh lưới có nhãn ô) | `grid-a1-j10-1000x1000.png` |
| `vector/` | Upload vector, PDF | `.svg`, `.pdf`, `.eps`, `.ai` |
| `psd/` | Import PSD | PSD nhiều layer, text layer |
| `assets/fonts/` | Font upload / render | `.ttf`, `.otf`, `.woff2` |
| `assets/clipart/` | Clipart, ảnh thư viện, sticker | PNG trong suốt |
| `assets/mockup/` | Mockup, background | ảnh sản phẩm, PSD mockup |
| `assets/thumbnail/` | Thumbnail, logo, icon | ảnh vuông nhỏ trong suốt |
| `security/` | Upload độc hại / sai lệch (chỉ staging) | SVG chứa script, tên file path traversal, giả MIME |

Product cần loại khác thì thêm thư mục con theo **mục đích test** (vd `gpx/`), thêm một dòng vào bảng này.

## Đặt tên file

`<chủ-đề>-<mô-tả>-<WxH hoặc thông số chính>.<ext>`, chữ thường, gạch ngang. Ví dụ `pet-dog-portrait-1000x1325.jpg`, `mug-red-thumbnail-600x600.png`, `photo-oversize-1200x800-6mb.jpg`.

## Quy tắc

- **Tìm trước, tạo sau.** `grep` bảng Index theo thuộc tính cần (thư mục, định dạng, WxH, dung lượng, EXIF), không đọc cả file, không tìm theo tên issue.
- **Thiếu file thì hỏi trước khi tạo**, kể cả loại `make_image.mjs` sinh được. Liệt kê đúng thông số cần (định dạng, WxH, dung lượng, EXIF, chủ đề) và cách tạo đề xuất; người dùng tự đưa file hoặc đồng ý cho tạo. Chưa đồng ý thì không tạo.
- **Ảnh có chủ thể, không méo.** Không ảnh nhiễu, ảnh một màu, hình khối vô nghĩa, ảnh kéo giãn sai tỉ lệ. Ảnh tạo bằng upscale / đổi định dạng ghi rõ nguồn và cách tạo.
- **Không dùng dữ liệu thật của khách** (ảnh tải từ production / CDN đơn hàng).
- Thêm file thì **thêm một dòng Index** ngay (`make_image.mjs` tự thêm). Dùng lại file thì thêm mã issue vào cột "Đã dùng ở".

## Index

| File | Loại | Định dạng | WxH | Dung lượng | MP | EXIF | Chủ đề | Nguồn / cách tạo | Ngày thêm | Đã dùng ở |
|---|---|---|---|---|---|---|---|---|---|---|
