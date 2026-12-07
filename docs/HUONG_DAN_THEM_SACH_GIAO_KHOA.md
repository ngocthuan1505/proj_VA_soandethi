# Hướng dẫn thêm sách giáo khoa cục bộ

Danh mục sách giáo khoa trong `assets/textbook-catalog.json` mặc định để trống (`"books": []`) để giáo viên tự nạp đúng học liệu hợp lệ đang có tại máy, tránh đưa tệp có bản quyền vào mã nguồn chung.

## Chuẩn bị tệp và bìa sách

- Đặt các tệp sách được phép sử dụng (PDF, DOCX, XLSX, PPTX, TXT, MD hoặc ảnh) vào thư mục `assets/textbooks/`.
- Bìa sách (nếu có) có thể là PNG, JPEG, WebP hoặc SVG đặt trong `assets/textbooks/covers/`.
- Đặt tên tệp không có khoảng trắng hoặc ký tự đặc biệt để dễ khai báo đường dẫn. PDF có khai báo `pageCount` được đọc theo khoảng trang qua máy chủ cục bộ: tối đa 50 MiB/sách, 100 trang và 200.000 ký tự/lần. Luồng tải tệp thông thường giới hạn 15 MB; PDF scan cần chạy OCR riêng.
- Thư mục `assets/textbooks/` phục vụ tài nguyên tĩnh cho ứng dụng cục bộ; không đặt tài liệu mật, dữ liệu riêng tư hoặc khóa API tại đây.

## Khai báo danh mục trong `assets/textbook-catalog.json`

Mở `assets/textbook-catalog.json` và thêm từng đầu sách vào mảng `books` sau khi đã chép tệp tương ứng vào `assets/textbooks/`:

```json
{
  "version": 1,
  "books": [
    {
      "id": "toan-11-tap-1",
      "title": "Toán 11 — Tập 1",
      "authors": ["Tên tác giả"],
      "year": "2025",
      "pageCount": 140,
      "publisher": "Nhà xuất bản",
      "category": "Toán học",
      "level": "Lớp 11",
      "country": "Việt Nam",
      "description": "Mô tả ngắn nội dung sách.",
      "fileUrl": "/assets/textbooks/toan-11-tap-1.pdf",
      "coverUrl": "/assets/textbooks/covers/toan-11-tap-1.jpg"
    }
  ]
}
```

- `id`, `title` và `fileUrl` là các trường bắt buộc; `id` không được trùng nhau.
- `fileUrl` và `coverUrl` chỉ chấp nhận đường dẫn bên trong `/assets/textbooks/`; không dùng URL ngoài hoặc đường dẫn ngược thư mục (`..`). Nếu chưa có ảnh bìa, giao diện tự dùng biểu tượng sách mặc định.

## Sử dụng trong bàn soạn

- Khi danh mục chưa có sách, giao diện hiển thị gợi ý chuyển sang **Bài SGK** (mục lục theo bài học) hoặc **Tải tệp lên** trực tiếp từ máy.
- Khi đã khai báo sách vào `assets/textbook-catalog.json`, mở mục sách giáo khoa, chọn sách và chỉnh khoảng **Trang dùng làm nguồn** (ví dụ `10-25, 40`) trước khi bấm **Thêm vào nguồn**. Không tự gọi AI khi duyệt hoặc đọc trang sách.
