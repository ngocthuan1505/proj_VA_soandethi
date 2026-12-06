# Thêm sách vào thư viện Sách giáo khoa

Thư viện hiện có 16 sách O’Reilly từ bộ sưu tập được cung cấp, phân loại thành 10 chủ đề. Xem bảng đầy đủ trong [PHAN_LOAI_SACH_OREILLY.md](PHAN_LOAI_SACH_OREILLY.md). Không dùng sách fixture kiểm thử làm dữ liệu ứng dụng.

## Chuẩn bị tệp và bìa

- Đặt các tệp sách được phép chia sẻ trong ứng dụng vào `assets/textbooks/`.
- Bìa sách có thể là PNG, JPEG, WebP hoặc SVG trong cùng thư mục, ví dụ `assets/textbooks/covers/`.
- Dùng tên tệp không có khoảng trắng để dễ khai báo URL. PDF có khai báo `pageCount` được đọc theo khoảng trang qua backend local: tối đa 50 MiB/sách, 100 trang và 200.000 ký tự/lần. Luồng tải tệp thông thường vẫn giới hạn 15 MB; PDF scan cần OCR riêng.
- Thư mục này được phục vụ như tài nguyên chung của web. Không đặt tài liệu riêng tư hoặc khóa API ở đây.

## Khai báo danh mục

Sửa `assets/textbook-catalog.json`, thêm một phần tử cho mỗi sách vào mảng `books`. Ví dụ cấu trúc (chỉ thêm sau khi có tệp tương ứng):

```json
{
  "version": 1,
  "books": [
    {
      "id": "toan-11-tap-1",
      "title": "Toán 11 — Tập 1",
      "authors": ["Tên tác giả"],
      "year": "Năm xuất bản",
      "pageCount": 200,
      "publisher": "Nhà xuất bản",
      "category": "Khoa học và toán học",
      "level": "Lớp 11",
      "country": "Việt Nam",
      "description": "Mô tả ngắn của sách.",
      "fileUrl": "/assets/textbooks/toan-11-tap-1.pdf",
      "coverUrl": "/assets/textbooks/covers/toan-11-tap-1.jpg"
    }
  ]
}
```

`id`, `title`, `fileUrl` bắt buộc; ID phải khác nhau. Các trường còn lại có thể để trống. `fileUrl` và `coverUrl` chỉ nhận đường dẫn bên trong `/assets/textbooks/`; không dùng URL website khác hoặc đường dẫn lên thư mục cha. Nếu không có bìa, giao diện dùng biểu tượng sách.

## Sử dụng

Mở **Nguồn → Thêm nguồn → Sách giáo khoa**. Tìm tên/tác giả, lọc chủ đề, trình độ hoặc quốc gia; bấm bìa để chọn một hay nhiều sách. Với PDF, sau khi chọn sách sẽ hiện ô **Trang dùng làm nguồn**, mặc định 1–20. Sửa thành khoảng trang cần dùng, ví dụ `25-27` hoặc `5, 8-12`; số trang tính theo thứ tự trang PDF, có thể khác số in trên sách. **Thêm vào nguồn** chỉ đọc các trang đã chọn vào đề đang mở. Mục chi tiết và nguồn đã nhập cho phép mở bản PDF đầy đủ. Không tự gọi AI khi mở thư viện.

Cần tải lại trang sau khi bổ sung danh mục/tệp. Nếu chưa có sách hoặc không có kết quả phù hợp, giao diện hiển thị trạng thái trống rõ ràng.

## Nhập lại bộ sưu tập O’Reilly

Chạy ở thư mục dự án, với môi trường backend có `pypdf` và công cụ `pdftoppm` trong PATH:

```powershell
.\backend\.venv\Scripts\python.exe scripts/nhap_sach_oreilly.py --source D:\GITHUB\oreilly_books_collection
```

Script giữ nguyên tệp gốc, sao chép PDF và tạo bìa trang đầu, ghi metadata/danh mục và bảng phân loại. PDF/bìa nằm trong `assets/textbooks/oreilly/`, được Git bỏ qua; máy khác cần chạy lại lệnh hoặc nhận thư mục tệp riêng. Khởi động lại backend sau khi cập nhật mã và tải lại trang. Không gọi AI khi nhập bộ sưu tập hoặc đọc trang sách.

## Ba SGK Toán cố định

Đã bổ sung Toán 10, 11 và 12 — Tập 1, bộ Kết nối tri thức với cuộc sống, từ ba PDF người dùng cung cấp. Có thể lọc Chủ đề **Toán học phổ thông**, Trình độ **Lớp 10/11/12**. Xem chi tiết mở PDF đầy đủ; Tải PDF tải sách về máy.

PDF và bìa được đóng kèm trong `assets/textbooks/sgk-toan-kntt/`, không phụ thuộc thư mục Downloads của máy gốc, không nằm trong quy tắc bỏ qua Git dành cho bộ O’Reilly. Khi triển khai hoặc chuyển bản web, cần mang cả thư mục này cùng `assets/textbook-catalog.json`; mọi máy truy cập cùng máy chủ sẽ dùng chung các sách. Chưa commit/push tự động.

Ba PDF là bản scan ảnh (106, 133 và 103 trang tương ứng lớp 10, 11, 12). Xem/tải PDF hoạt động ngay; thêm trang làm nguồn sinh câu hỏi cần có lớp chữ qua OCR, bộ đọc hiện tại sẽ báo rõ khi trang chưa có chữ. Không suy ra năm xuất bản từ ngày tạo PDF.
