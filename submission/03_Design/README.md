# Từ yêu cầu đến bản in

1. [Ngữ cảnh](kien-truc.pdf) xác định người soạn, nơi lưu dữ liệu và biên dịch vụ mô hình.
2. [Thành phần](thanh-phan.pdf) phân biệt giao diện, điều phối FastAPI và các phép kiểm Python.
3. [Luồng xuất](trinh-tu.pdf) theo một yêu cầu trộn và kết xuất. Đối chiếu với [hợp đồng, mô hình và giả mã](Hop-dong.md).
4. [Dữ liệu](du-lieu.pdf) nối đề, câu hỏi, phiên bản và tài liệu. [Ánh xạ](../01_Report/hinh/01-anh-xa-truoc-sau-tron.pdf) cho thấy vì sao phải so nội dung đáp án sau khi đổi nhãn.

## Quyết định có ảnh hưởng đến vận hành

Mỗi lần sửa đề phải ràng buộc phiên bản để tránh ghi đè thay đổi khác. Khi bộ giải chọn khác, API trả 409 kèm hai nhãn ở ca một lựa chọn và giữ nguyên đề. Giáo viên đối chiếu nguồn trước khi tạo đề xuất mới.

Container chạy với UID 10001. Dockerfile đặt MACH_TEXTBOOK_LIBRARY_DIR trong /var/lib/soande/textbook-library để tránh ghi vào thư mục mã chỉ đọc. Khi cần giữ dữ liệu qua lần thay container, gắn vùng lưu bền cho /var/lib/soande với quyền ghi phù hợp.
