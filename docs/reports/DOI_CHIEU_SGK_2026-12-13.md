# Đối chiếu SGK — công việc chưa hoàn tất

## Trạng thái kiểm chứng

- Kiểm kê và kiểm tra liên kết đúng SHA bản gốc: 1.066/1.066 trang, thuộc 13 sách.
- Lần quét ban đầu (trước khi sửa): 1.108 công thức; 24 trang có lỗi LaTeX. Tổng 82 trang có dấu hiệu cần ưu tiên (ký tự/chính tả nghi vấn, dấu độ hoặc LaTeX); không có dấu hiệu không đồng nghĩa trang đúng.
- Đối chiếu trực quan và xuất bản: 12/1.066 trang. Toán 11 KNTT PDF 9, 32, 48, 51, 113, 118, 121; Toán 10 KNTT PDF 64; Toán 12 KNTT PDF 13, 20, 25, 40. Còn 1.054 trang chưa đối chiếu.
- Sửa toàn bộ văn bản từng trang đã mở, gồm chính tả, chỉ số, dấu độ, hướng giới hạn, phân số, công thức thiếu và bảng biến thiên. Bảng được chuyển thành hàng khoảng nhưng giữ giá trị và dấu gốc.
- 389 công thức trong 12 bản sửa hợp lệ về cú pháp; đây không phải bằng chứng 1.054 trang còn lại đúng. Trạng thái người kiểm là assistant-local-source-comparison, teacherReviewed=false; không mạo nhận giáo viên duyệt.

## Lưu trữ riêng tại máy backend

Dữ liệu riêng ở .data/textbook-library/review-2026-12-13/: audit.json theo trang/SHA/trạng thái, corrections/*.json chứa cả OCR cũ và bản sửa, các bản sao lưu SQLite trước từng đợt. Bản gốc PDF giữ nguyên. Kiểm SHA nguồn và OCR trước khi cập nhật cache, chỉ mục trang và đoạn trích backend; không xuất bản trang chưa đối chiếu.

## Format đã hoàn thành

Trang nguồn dùng các block thật của OCR: tiêu đề, đoạn văn, phương trình, bảng và chú thích. Không đoán lại chữ/số bị mất. Nếu văn bản đã sửa không còn khớp block cũ thì bỏ cấu trúc cũ để tránh hiển thị lại dữ liệu lỗi thời. Bản chữ sai chưa đối chiếu vẫn có cảnh báo và đối chiếu với PDF gốc.

Lượt này: 11 test backend shared_textbooks/textbook_index và 4 test frontend source-math-reading đạt; Ruff đạt. Cache bố cục chỉ được phục vụ khi cột reviewed thật đã bật và văn bản khớp bản chuẩn. 7 test frontend liên quan định dạng/OCR/SGK đã đạt ở lượt trước. Bản sửa trang 9 đã render và kiểm tra không có lỗi KaTeX, có ảnh xem thử ngoài repo. Chưa chạy toàn bộ suite.

## Điều kiện tiếp tục và xuất bản

Đối chiếu nghĩa, chính tả và giá trị toán cần đọc từng trang gốc; kiểm tra Unicode/LaTeX chỉ phát hiện được một phần lỗi. Không thể suy ra toàn bộ nội dung chính xác từ cú pháp hợp lệ. Chưa gửi trang SGK nào ra dịch vụ AI bên ngoài. Người dùng đã cho phép xem ảnh trang gốc tại máy. Tiếp tục đối chiếu theo từng đợt tại máy, không cần hỏi lại quyền xem; không được gắn cờ đã kiểm tra cho những trang chưa mở và so sánh. Chưa có phép gửi tài liệu thật tới dịch vụ trả phí bên ngoài.

Chưa push.
