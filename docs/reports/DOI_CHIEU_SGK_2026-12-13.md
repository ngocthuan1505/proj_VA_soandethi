# Đối chiếu SGK — công việc chưa hoàn tất

## Trạng thái kiểm chứng

- Kiểm kê và kiểm tra liên kết đúng SHA bản gốc: 1.066/1.066 trang, thuộc 13 sách.
- Kiểm tra cú pháp: 1.108 công thức; 24 trang có lỗi LaTeX. Tổng 82 trang có dấu hiệu cần ưu tiên (ký tự/chính tả nghi vấn, dấu độ hoặc LaTeX); không có dấu hiệu không đồng nghĩa trang đúng.
- Đối chiếu trực quan đầy đủ: 1/1.066 trang (Toán 11 KNTT, PDF trang 9, số in trang 8). Đã so với bản gốc các dấu độ, số đo góc, phân số, đơn vị và chữ tiếng Việt; bản sửa nằm ở vùng riêng, chưa công bố.
- Còn 1.065 trang cần đối chiếu nội dung. Chưa có trang nào được đưa vào dữ liệu SGK mặc định bởi lượt này. Không dùng việc quét tự động làm bằng chứng đã giáo viên duyệt.

## Lưu trữ riêng tại máy backend

Dữ liệu không đưa vào Git: .data/textbook-library/review-2026-12-13/ gồm audit.json (theo trang, SHA và trạng thái), math-validation.json, ocr-for-validation.json và corrections/toan11-page9.json. Bản sửa có kèm OCR cũ và SHA để có thể đối chiếu, không ghi đè bản gốc hoặc cờ reviewed trong thư viện sản xuất.

## Format đã hoàn thành

Trang nguồn dùng các block thật của OCR: tiêu đề, đoạn văn, phương trình, bảng và chú thích. Không đoán lại chữ/số bị mất. Nếu văn bản đã sửa không còn khớp block cũ thì bỏ cấu trúc cũ để tránh hiển thị lại dữ liệu lỗi thời. Bản chữ sai chưa đối chiếu vẫn có cảnh báo và đối chiếu với PDF gốc.

7 test frontend liên quan định dạng/OCR/SGK đạt. Bản sửa trang 9 đã render và kiểm tra không có lỗi KaTeX, có ảnh xem thử ngoài repo. Chưa chạy toàn bộ suite.

## Điều kiện tiếp tục và xuất bản

Đối chiếu nghĩa, chính tả và giá trị toán cần đọc từng trang gốc; kiểm tra Unicode/LaTeX chỉ phát hiện được một phần lỗi. Không thể suy ra toàn bộ nội dung chính xác từ cú pháp hợp lệ. Chưa gửi trang SGK nào ra dịch vụ AI bên ngoài. Theo AGENTS.md, việc dùng dịch vụ trả phí với tài liệu thật cần người dùng cho phép trước; cần chọn dịch vụ và hạn mức nếu muốn đối chiếu hàng loạt có hỗ trợ AI thị giác. Phương án tại máy tiếp tục theo từng đợt, không được gắn cờ đã kiểm tra cho những trang chưa mở và so sánh.

Chưa push.
