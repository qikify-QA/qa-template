# Chấm A/B một issue (dán vào một session Claude Code mới, mở ở thư mục chứa eval/<KEY>/)

Bạn chấm 2 bộ kết quả phân tích + test case của cùng một issue: `eval/<KEY>/A/` và `eval/<KEY>/B/` (đã đổi tên, không biết bản nào là flow nào). Đáp án chuẩn ở `eval/<KEY>/golden/`: bộ case QA đã chốt trên Testlane (`cases.json` hoặc `.md`) và bug đã tìm ra khi test thật (`bugs.md`). Ticket ở `eval/<KEY>/ticket.md`.

Chấm từng bản, mỗi mục ghi số + dẫn chứng (mã AC, BR, TC):
1. AC/yêu cầu của ticket bị bỏ sót (không có BR hoặc case nào).
2. BR hiểu sai ticket.
3. Bug đã biết: có case nào nhắm đúng điều kiện gây bug không (bắt được / không).
4. Regression thiếu so với golden (vùng golden có test mà bản này không có).
5. Expected sai hoặc không có nguồn.
6. Case thừa (ngoài scope, trùng, không có trong golden mà cũng không có lý do).
7. Câu Q/A: câu thừa (ticket đã trả lời) và câu đúng chỗ.

Mỗi điểm không chắc thì đánh dấu `[?]` để QA xem. Không chấm văn phong. Ghi kết quả ra `eval/<KEY>/score.md`: bảng mục × A × B, rồi danh sách `[?]`.
