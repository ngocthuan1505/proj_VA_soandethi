# Kiểm tra nút và giấy soạn — 30/11/2026

## Giấy soạn

Đã bỏ viền, nền và bóng bao vùng chữ, kể cả khi rê chuột hoặc đặt con trỏ vào đề bài, phương án, tiêu đề, hướng dẫn, nhãn cố định và công thức. Bỏ khung gợi ý ở giấy trống. Hướng dẫn và tiêu đề tự giãn chiều cao khi gõ, không dùng thanh cuộn nhỏ trong vùng chữ. Giữ đường kẻ của bảng thật, nút thao tác, trạng thái kiểm tra và thông tin nguồn.

Nội dung vẫn lưu theo cấu trúc câu hỏi và các trường tài liệu để giữ phiên bản, kiểm tra, nguồn và xuất đề; chưa chuyển thành một tài liệu duy nhất có thể xóa/gộp ranh giới giữa mọi câu như Google Docs. Các đoạn trong trình soạn hiện có vẫn hỗ trợ xuống dòng, định dạng và căn lề.

## Kết quả kiểm tra nút

- Rà 73 lượt nút theo ngữ cảnh ở thanh điều hướng, năm trình đơn Tệp/Chỉnh sửa/Xem/Chèn/Công cụ và thanh thao tác từng câu.
- 68 lượt có phản hồi giao diện trực tiếp; không có lỗi JavaScript trong lượt bấm này.
- Nút **Đề** không thay đổi giao diện khi đang ở chế độ Đề; kiểm tra chuyển từ Đáp án về Đề đã đạt trong bộ kiểm tra bàn soạn.
- Nút **Chèn ảnh câu hỏi** mở hộp chọn tệp của hệ thống; sự kiện hộp chọn tệp được ghi nhận. Đây không phải nút chết.
- Nút **Đưa câu lên** bị khóa ở câu đầu, đúng điều kiện.
- Hai nút không xuất hiện ở ngữ cảnh gốc đã được kiểm tra ở đúng vị trí: **Đề mới** trong Tệp và **Kiểm tra lại** trong Rà soát → Xem căn cứ.
- Chưa phát hiện nút chết trong phạm vi các lượt trên. Phản hồi giao diện không tự chứng minh mọi nghiệp vụ của nút đã hoàn tất.

## Các nhóm kiểm tra có thao tác và xác nhận kết quả

8 bộ kiểm tra trên backend Python hiện tại đã đạt, ghi nhận 50 dòng PASS:

| Nhóm | Nội dung đã kiểm |
| --- | --- |
| Bàn soạn | Sửa/lưu qua tải lại, menu, chèn bảng, giãn dòng, công thức, căn lề, lề giấy |
| Công cụ editor | Tiêu đề, màu, thụt lề, thu mục lục, xuất DOCX/PDF với kho thử |
| Media | Chèn ảnh từ máy, âm thanh cho đề/câu |
| Thước | Vị trí, số, tay kéo, hover, thu phóng và cuộn ngang |
| Responsive | Bật/tắt AI, giấy vẫn hiện, không tràn ngang ở 1440–390px |
| Trang chủ | Mô phỏng lặp, ngừng khi gõ thật, tài khoản và bố cục nhỏ |
| Ma trận | Tạo/sửa/lưu, tab đề, phân bổ, sinh/dừng/thử lại/xem trước/duyệt bằng API giả |
| Cấu hình AI | Lưu/thử, thông báo lỗi giữ lại, phân quyền quản trị/thành viên bằng API giả |

Đã chạy lại bộ Bàn soạn sau bản sửa cuối: đạt, gồm xác nhận không viền/nền/outline khi đặt con trỏ vào nội dung.

## Chưa kiểm chứng đầy đủ

5 bộ kiểm tra cũ chưa chạy được đến các thao tác cần kiểm:

| Bộ cũ | Điểm dừng |
| --- | --- |
| mvp | Không có máy chủ thử tại cổng 4183; bộ này yêu cầu máy chủ khởi động riêng |
| selection | Chờ `.design-rail` quá hạn khi dùng máy chủ Node legacy |
| curriculum | Chờ `.design-rail` quá hạn khi dùng máy chủ Node legacy |
| usability | Chờ `.design-rail` quá hạn khi dùng máy chủ Node legacy |
| studio | Không vào được trang giấy khi dùng máy chủ Node legacy |

Không kết luận đây là nút chết của bản Python. Cần cập nhật các bộ cũ sang backend và dữ liệu thử hiện tại trước khi dùng chúng làm bằng chứng.

Các nút phụ thuộc tài khoản/quyền cụ thể, dữ liệu đặc thù, API AI thật và từng bước lồng sâu của phòng thi/kho tài liệu chưa được kiểm tra hết. Chưa có cơ sở khẳng định 100% nút toàn website đều hoạt động. Không gửi tài liệu hoặc khóa thật, không gọi AI bên ngoài trong đợt này. Luồng tự chọn/gửi nguồn đang chờ xác nhận từ lượt trước vẫn chưa được bật trên giao diện.

## Bằng chứng và chạy lại

- Nhật ký từng bộ: `outputs/button-audit/*.log`; tổng hợp: `results.json`.
- Lượt bấm điều hướng/menu: `dispatch.json`; nút từng câu: `quick-dispatch.json`.
- Chạy nhóm Python: `node scripts/audit-buttons.mjs`.
- Rà điều hướng/menu: `node tests/button-dispatch-browser.mjs`.
- Rà nút từng câu trong PowerShell: `$env:QUICK_ONLY='1'; node tests/button-dispatch-browser.mjs`.

Tất cả dùng kho dữ liệu tạm. Các kết quả phản hồi giao diện của AI sử dụng giả lập hoặc chặn gọi thật, không phải nghiệm thu chất lượng model.
