# Đối chiếu SGK — công việc chưa hoàn tất


### Tiến độ mới nhất — 36/1.066 trang đã xác minh

Đã tiếp tục hai đợt liên tiếp, đối chiếu Toán10 KNTT PDF37–44 (số in36–43). Sửa góc bù/phụ, bảng lượng giác, số mũ, định lí sin/côsin/Heron, số liệu hình và chính tả. Kiểm lại chú thích, bỏ diễn giải không có trong bản gốc. Bản sửa chỉ xuất bản sau kiểm SHA/cú pháp và sao lưu SQLite, giữ ảnh/PDF gốc. Tổng36 trang, còn1.030 trang OCR chưa xác minh; số này thay tiến độ28 bên dưới. 11 test backend và5 test source reader đạt. Chưa hoàn tất toàn bộ; không có tiến trình AI nền đối chiếu phần còn lại, không gắn reviewed bằng quét tự động. Không push.


### Cập nhật tiếp — 28 trang đã xác minh

Đã đối chiếu thêm Toán10 KNTT PDF35/36 (số in34/35), sửa dấu độ/phút/giây, chỉ số và bảng lượng giác từng ô; đã kiểm cú pháp và sao lưu trước khi lưu backend. Tổng28/1.066 trang đã xuất bản, còn1.038 trang chưa xác minh. Tiến độ này thay số26 trong các mục cũ bên dưới. Không tuyên bố đã kiểm hết sách; chưa push.
## Cập nhật mới nhất — 26 trang đã lưu; nội dung toàn bộ PDF chưa hoàn tất

- Kết xuất kỹ thuật đủ 29 PDF/7.914 trang:0 lỗi,0 PNG hỏng; ảnh64px chỉ dùng phát hiện lỗi mở trang, không dùng duyệt nội dung. Manifest assets-render-integrity.json giữ số trang/SHA/kết quả từng PDF.
- Thêm8 trang đã đối chiếu: sgk-cung-cap-12-25 PDF32/39/47/48/50 và Toán10 KNTT PDF3/25/30. Tổng26 trang đã lưu; còn1.040/1.066 trang OCR chưa xác minh,7.888 trang trên toàn assets chưa đối chiếu trực quan. Không coi các bước kiểm kỹ thuật là duyệt nội dung.
- Sửa công thức/định thức/vectơ/hệ tham số/dấu bất phương trình và chính tả; bài5.15 PDF50 bản in x+1 ở vị trí y+1 được đính chính có lý do đại số, giữ bản gốc và lịch sử sourceCorrections, hiển thị ghi chú trong reader. PDF27 bài Lorenz có hệ số1 723 trong bản gốc: bản nháp giữ nguyên số, chờ làm rõ, chưa xuất bản; không tự đổi sang1,723. PDF29 sgk-cung-cap-10-07 vẫn giữ chưa xác minh. Toán10 PDF32 cần chuyển đủ hình đáp án, chưa xuất bản.
- Quét hiện tại:1.066 trang,1.835 công thức;826 công thức thuộc26 trang đã lưu hợp lệ. Còn2 trang lỗi cú pháp KaTeX ở hai trang chờ xác minh. current-math-validation.json là số liệu hiện tại, math-validation.json là nền cũ. Cú pháp hợp lệ không chứng minh đúng nghĩa toán.
- 11 test backend +5 test source reader đạt; Ruff check/format đạt. Chưa full suite. Mọi tài liệu thật/bản sửa nằm tại máy, không dịch vụ ngoài, không push.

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
