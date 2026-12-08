# Rà soát nhánh sau merge ngày 07/12/2026

## Bản sửa đã thực hiện

- Đưa dấu đóng `render()` về cuối khối dựng bàn soạn; khắc phục `ReferenceError: e is not defined` lúc nạp module.
- Đưa lời gọi `renderList()` vào trong `mountMatrixTemplates()`; khắc phục lỗi nạp module thứ hai.
- Sửa thẻ HTML bị chèn khoảng trắng và các thuộc tính `data - ...`, `aria - ...` trong `app.js`. Khôi phục cấu trúc workspace, tờ giấy, đầu đề, câu hỏi và hộp thoại.
- Sửa selector `.q - approve - btn`, `.answer - area` và quan hệ `.paper [data-q]` trong cập nhật câu hỏi.
- Bổ sung kiểm tra Chrome về cấu trúc workspace/tờ giấy và HTML bị hiển thị thành văn bản; thêm thông tin hộp thoại khi test xuất DOCX bị timeout.

## Bằng chứng đã có

- 289 tệp JavaScript/MJS do Git quản lý: kiểm tra cú pháp không có lỗi.
- 277 tệp Python: phân tích AST không có lỗi cú pháp hoặc định nghĩa hàm/lớp trùng ở cấp module.
- 23 tệp CSS: không có cảnh báo phân tích cú pháp từ esbuild đối với CSS ứng dụng.
- `ruff check backend/src --no-cache`: đạt.
- Chrome `t9 · mvp-server`: đạt, bao gồm kiểm tra hồi quy workspace/tờ giấy.
- Chrome `FINAL04 Browser E2E`: đạt sau sửa selector nút duyệt.
- Chrome Round 11: đạt khi chạy lại sau sửa selector.
- Python `test_check_routes.py`: 40 passed, 1 skipped.
- Python Studio, nguồn Studio, Wave 14, 15, 16: 29 passed.
- Lượt cuối chạy QA-R1 và Round 12 theo thứ tự, không chạy bộ khác đồng thời: 5 passed, 0 failed (115,79 giây), bao gồm lưu ma trận và xuất DOCX.

## Giới hạn và kiểm tra còn mở

- Lượt test Node/Python đầy đủ đã được thử nhưng không hoàn tất; không sử dụng kết quả này để tuyên bố CI xanh.
- QA-R1 và Round 12 từng timeout trong các lượt trước; lượt cuối cả hai đã đạt. Chưa xác định nguyên nhân các timeout tạm thời; không sửa nghiệp vụ hoặc nới thời gian chờ mặc định của Playwright để che lỗi.
- Chưa commit/push hoặc thay đổi dữ liệu giáo viên.

Đây là bằng chứng của bản làm việc hiện tại, không thay thế nghiệm thu toàn nhánh.
