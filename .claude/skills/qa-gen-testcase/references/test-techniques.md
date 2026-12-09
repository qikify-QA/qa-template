# Kỹ thuật test: khi nào áp, ra case gì

Đọc ở bước phân tích (dựng bảng `V`/`K`, ràng buộc BR) và khi viết nháp. Mỗi kỹ thuật có **điều kiện kích hoạt** nằm trong bản phân tích: không có điều kiện đó thì không áp (giữ scope gọn). Có điều kiện mà không áp là bỏ sót: lint hoặc reviewer bắt.

| Kỹ thuật | Kích hoạt khi BR / analysis có | Ghi ở đâu | Case sinh ra | Ai bắt nếu thiếu |
|---|---|---|---|---|
| Phân lớp tương đương + phủ giá trị cấu hình | Biến có danh sách giá trị: option, setting, filter, effect, loại, gói, role, trạng thái nhập | bảng `V` (liệt kê **đủ** giá trị) | Mỗi giá trị ≥ 1 case (`values: V1=x`), hoặc 1 case chạy lần lượt mọi giá trị (`V1=*`) | lint: lỗi |
| Giá trị biên | Ràng buộc có ngưỡng: min/max, độ dài, size, số lượng, ngày | cột Ràng buộc của BR | `[Boundary]`: dưới ngưỡng, đúng ngưỡng, trên ngưỡng (gộp 3 điểm vào 1 case khi cùng step) | lint: cảnh báo; reviewer #5 |
| Bảng quyết định | Kết quả phụ thuộc ≥ 2 điều kiện cùng lúc (vd plan × setting bật/tắt) | bảng `K`, loại `decision`, mỗi dòng 1 tổ hợp có kết quả khác nhau | 1 case mỗi dòng `K` | lint: lỗi; reviewer #5 |
| Chuyển trạng thái | Đối tượng có trạng thái (draft/published, active/expired, on/off) mà thay đổi chạm vào | bảng `K`, loại `state`: `A → B qua <hành động>`, gồm cả chuyển **không hợp lệ** | 1 case mỗi chuyển | lint: lỗi; reviewer #5 |
| Tổ hợp từng cặp (pairwise) | ≥ 3 biến `V` cùng ảnh hưởng một kết quả và BR/knowledge nói chúng tương tác | bảng `K`, loại `pairwise`: bộ tổ hợp phủ mọi cặp giá trị | 1 case mỗi bộ (thường ít hơn nhiều so với tích đủ) | lint: lỗi |
| Đoán lỗi | Loại input/hành động trong checklist dưới đây chạm vào BR | `[Negative]`/`[Edge]` của BR đó | chỉ mục khớp loại input | reviewer #5 |
| Phân quyền / gói | BR hoặc guide có khác biệt theo role, plan, shop | biến `V` "Role" / "Plan" | như phân lớp tương đương | lint (qua `V`) |
| Đồng thời / lặp thao tác | `R` loại concurrency, hoặc thao tác ghi có thể bấm 2 lần / mở 2 tab | `R` | `[Edge]` | reviewer #5 |
| Tương thích UI | Guide nêu trình duyệt/thiết bị/theme hỗ trợ và thay đổi là UI storefront/editor | biến `V` "Viewport"/"Browser"/"Theme" | như phân lớp tương đương | lint (qua `V`) |
| Regression | IA | IA | `[Regression]` | lint: cảnh báo; reviewer #3 |
| Security / Performance | `R` tương ứng | `R` | theo `security-performance.md` | reviewer #6 |

## Bảng `V` và `K` trong `analysis.md` (mục 2, ngay dưới bảng BR)

```
| Mã | Biến | Giá trị (liệt kê đủ) | BR | Phủ | Nguồn danh sách |
|---|---|---|---|---|---|
| V1 | Image effect | none, grayscale, sepia, blur, vintage | BR2 | mỗi giá trị | probe staging — dropdown Effect |
| V2 | Shape | circle, square, heart | BR3 | đại diện: square — cùng hàm crop (comment Dev 2026-12-01) | qa-knowledge kb-12 |

| Mã | Loại | Điều kiện / chuyển trạng thái | BR | Kết quả |
|---|---|---|---|---|
| K1 | decision | plan=Free + effect=vintage | BR2 | Effect khoá, hiện upsell |
| K2 | state | Published → Draft qua Unpublish | BR4 | Storefront ẩn widget |
```

- **Liệt kê đủ**: lấy danh sách từ UI/API thật (probe staging, read-only: mở dropdown, đọc enum trong response) hoặc knowledge, ghi nguồn. Không viết "…", "etc", "vd". Danh sách quá dài (> 15) thì vẫn ghi đủ và dùng `V1=*` cho một case chạy lần lượt.
- **Đại diện** chỉ khi có nguồn nói các giá trị cho cùng kết quả (cùng code path theo Dev, knowledge, AC). Cảm giác "chắc giống nhau" không đủ: khi đó là `mỗi giá trị`.
- Một biến chỉ cần lập khi giá trị của nó có thể đổi kết quả của BR. Biến không liên quan thay đổi thì không lập.

## Checklist đoán lỗi theo loại input (chỉ lấy mục khớp)

- **Text:** trống, chỉ khoảng trắng, khoảng trắng đầu/cuối, unicode có dấu + emoji, rất dài (vượt max), ký tự HTML `<b>`/quote.
- **Số / tiền:** 0, âm, thập phân, rất lớn, định dạng locale (dấu phẩy/chấm).
- **Ngày giờ:** quá khứ/tương lai, cùng ngày, timezone khác, cuối tháng/năm nhuận.
- **File / ảnh:** đúng max size, vượt size, sai định dạng, đổi đuôi, ảnh rất nhỏ/rất lớn/trong suốt/dọc-ngang.
- **Danh sách:** 0, 1, nhiều, vượt 1 trang (phân trang), sắp xếp, trùng tên.
- **Hành động ghi:** bấm 2 lần, refresh giữa chừng, back, mở 2 tab sửa cùng lúc, mất mạng khi lưu.
- **Cấu hình:** bật → tắt → bật lại, giá trị mặc định khi chưa từng lưu, xoá đối tượng đang được dùng.
- **Hiển thị:** viewport mobile/desktop, text dài tràn layout, ngôn ngữ khác (nếu product đa ngôn ngữ).

Mỗi mục lấy ra phải có expected có nguồn; không có thì gắn `expected-unconfirmed` (không log bug từ case đó).
