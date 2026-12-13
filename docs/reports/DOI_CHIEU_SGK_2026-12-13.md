# Đối chiếu SGK — công việc chưa hoàn tất

## Phạm vi mở rộng: toàn bộ PDF trong assets

- Kiểm kê đủ 29 PDF/7.914 trang; pdfinfo mở được tất cả, không sửa PDF gốc. 27 PDF/7.305 trang có SHA khớp thư viện backend; 2 PDF O’Reilly (535 và 74 trang) chưa có chỉ mục. Chưa tự thêm chúng vào danh mục người dùng.
- Đối chiếu lớp chữ của 16 PDF O’Reilly: 6.750 trang có chữ, 98 trang trống lớp chữ; 5.243 trang khớp văn bản backend khi bỏ khác biệt khoảng trắng; 1.507 trang khác hoặc chưa được lập chỉ mục. Khác biệt có thể do bộ trích xuất/thứ tự dòng; không coi tất cả là lỗi OCR, không tự ghi đè.
- Đối chiếu bổ sung bằng đúng pypdf/normalize_page_text của backend: đủ 14 PDF O’Reilly đã lập chỉ mục, 6.239/6.239 trang khớp tuyệt đối, 0 trang khác, 0 lỗi trích xuất. Vì vậy các sai khác Poppler ở 14 file này là khác biệt bộ trích xuất, không phải bản lưu thiếu so với pypdf. Hai PDF chưa lập chỉ mục vẫn chưa có dữ liệu backend để so. Chưa chứng minh độ đúng công thức/hình ảnh bằng việc khớp chữ.
- Tiến độ mở ảnh và sửa: 18 trang (trong tập OCR 1.066 trang), còn 1.048 trang OCR và 7.896 trang trên toàn phạm vi assets chưa xác minh trực quan. Lượt này thêm Toán 12 PDF 84/88, sgk-cung-cap-10-07 PDF 18, sgk-cung-cap-11-16 PDF 6, sgk-cung-cap-12-25 PDF 23/26. Sửa công thức độ lệch chuẩn, lãi kép, chuyển động, đạo hàm và chính tả.
- sgk-cung-cap-10-07 PDF 29 đã mở nhưng còn dấu toán mờ trong bản gốc: giữ chưa xác minh, không suy đoán từ đáp án hoặc gắn reviewed. Chưa sửa các trang khác chỉ vì khớp lớp chữ.
- Bằng chứng riêng: assets-pdf-inventory.json, assets-native-comparison.json, assets-review-progress.json, assets-backend-extractor-comparison.json và audit.json trong thư mục review-2026-12-13. Bản sửa/ảnh/PDF/SQLite không đưa vào Git. 494 công thức trong 18 bản sửa hợp lệ cú pháp; điều này không bảo đảm mọi giá trị toán ở trang chưa kiểm.

## Trạng thái kiểm chứng

- Kiểm kê và kiểm tra liên kết đúng SHA bản gốc: 1.066/1.066 trang, thuộc 13 sách.
- Lần quét ban đầu (trước khi sửa): 1.108 công thức; 24 trang có lỗi LaTeX. Tổng 82 trang có dấu hiệu cần ưu tiên (ký tự/chính tả nghi vấn, dấu độ hoặc LaTeX); không có dấu hiệu không đồng nghĩa trang đúng.
- Đối chiếu trực quan và xuất bản: 18/1.066 trang. Toán 11 KNTT PDF 9, 32, 48, 51, 113, 118, 121; Toán 10 KNTT PDF 64; Toán 12 KNTT PDF 13, 20, 25, 40, 84, 88; sgk-cung-cap-10-07 PDF 18; sgk-cung-cap-11-16 PDF 6; sgk-cung-cap-12-25 PDF 23, 26. Còn 1.048 trang chưa xác minh.
- Sửa toàn bộ văn bản từng trang đã xuất bản, gồm chính tả, chỉ số, dấu độ, hướng giới hạn, phân số, công thức thiếu và bảng biến thiên. Bảng được chuyển thành hàng khoảng nhưng giữ giá trị và dấu gốc.
- 494 công thức trong 18 bản sửa hợp lệ về cú pháp; đây không phải bằng chứng 1.048 trang còn lại đúng. Trạng thái người kiểm là assistant-local-source-comparison, teacherReviewed=false; không mạo nhận giáo viên duyệt.

## Lưu trữ riêng tại máy backend

Dữ liệu riêng ở .data/textbook-library/review-2026-12-13/: audit.json theo trang/SHA/trạng thái, corrections/*.json chứa cả OCR cũ và bản sửa, các bản sao lưu SQLite trước từng đợt. Bản gốc PDF giữ nguyên. Kiểm SHA nguồn và OCR trước khi cập nhật cache, chỉ mục trang và đoạn trích backend; không xuất bản trang chưa đối chiếu.

## Format đã hoàn thành

Trang nguồn dùng các block thật của OCR: tiêu đề, đoạn văn, phương trình, bảng và chú thích. Không đoán lại chữ/số bị mất. Nếu văn bản đã sửa không còn khớp block cũ thì bỏ cấu trúc cũ để tránh hiển thị lại dữ liệu lỗi thời. Bản chữ sai chưa đối chiếu vẫn có cảnh báo và đối chiếu với PDF gốc.

Lượt này: 11 test backend shared_textbooks/textbook_index và 4 test frontend source-math-reading đạt; Ruff đạt. Cache bố cục chỉ được phục vụ khi cột reviewed thật đã bật và văn bản khớp bản chuẩn. 7 test frontend liên quan định dạng/OCR/SGK đã đạt ở lượt trước. Bản sửa trang 9 đã render và kiểm tra không có lỗi KaTeX, có ảnh xem thử ngoài repo. Chưa chạy toàn bộ suite.

## Điều kiện tiếp tục và xuất bản

Đối chiếu nghĩa, chính tả và giá trị toán cần đọc từng trang gốc; kiểm tra Unicode/LaTeX chỉ phát hiện được một phần lỗi. Không thể suy ra toàn bộ nội dung chính xác từ cú pháp hợp lệ. Chưa gửi trang SGK nào ra dịch vụ AI bên ngoài. Người dùng đã cho phép xem ảnh trang gốc tại máy. Tiếp tục đối chiếu theo từng đợt tại máy, không cần hỏi lại quyền xem; không được gắn cờ đã kiểm tra cho những trang chưa mở và so sánh. Chưa có phép gửi tài liệu thật tới dịch vụ trả phí bên ngoài.

Chưa push.
