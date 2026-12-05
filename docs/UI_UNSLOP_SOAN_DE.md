# Tinh chỉnh trang Soạn đề

Ngày: 05/12/2026. Nhánh: `codex/unslop-ui`.

## Hướng đã duyệt

- Sản phẩm: bàn soạn đề cho giáo viên, tập trung vào nội dung tài liệu.
- Tính cách: điềm tĩnh, chính xác, dễ đọc.
- Không gian: giấy trắng và mực xanh; khung điều khiển dùng nền trung tính.
- Điểm nhấn: tờ đề ở trung tâm; màu xanh dành cho thao tác chính và lựa chọn.
- Dấu hiệu riêng: nét xanh mảnh đánh dấu vùng đang làm việc.

## Các lượt tinh chỉnh

1. Khoảng cách: danh sách nguồn, thẻ trợ lý và ô chat theo nhịp 4px, nhóm nhỏ 8px, phần nội dung 12–16px.
2. Màu: dùng biến sáng/tối hiện có cho nền và chữ; tăng độ rõ của chữ phụ và placeholder, giữ giấy trắng.
3. Icon: dùng bộ SVG sẵn có; thay emoji Mẫu lệnh bằng icon sách, đồng bộ icon 18px và nét 1.5.
4. Nhãn: giữ tên chức năng và nội dung nghiệp vụ; bỏ emoji trang trí trong nút Mẫu lệnh.
5. Chữ: giữ Segoe UI, nhãn nguồn 14px, nội dung ghi chú 15px; không đổi Times New Roman và định dạng tài liệu.
6. Bố cục: mobile gom điều hướng và thao tác phụ vào menu Priority+ sẵn có; giữ truy cập trang chủ, kho đề, ngân hàng, ma trận, tìm kiếm, theme và tạo đề. Khôi phục điều hướng khi trở lại desktop.
7. Chi tiết: thanh ghi chú nằm một hàng có cuộn ngang thay vì để nút đường phân chia rơi xuống hàng; các nút có cùng kích thước và focus rõ.
8. Hình ảnh: dùng nội dung đề và nguồn thật của bản xem; không thêm ảnh trang trí hoặc gọi dịch vụ tạo ảnh.
9. Chuyển động: hover đổi màu nhẹ, không phóng to; thống nhất phản hồi 160ms, hỗ trợ reduced-motion.

## Phạm vi

- Lớp CSS mới `assets/editor-polish.css` được nạp sau CSS tài liệu, chỉ áp dụng cho bàn soạn trên màn hình, không ảnh hưởng bản in.
- JavaScript thay cách thu gọn header mobile và icon Mẫu lệnh; không thay backend, API, phân quyền, model hay dữ liệu đề.
- Tất cả thay đổi nằm trong worktree `D:\GITHUB\proj_VA_soandethi-unslop`; chưa commit hoặc merge.

## Kiểm chứng

- 411 kiểm thử JavaScript đạt, không bỏ qua ca nào sau khi chuẩn bị môi trường worktree.
- Kiểm tra nhóm 14 ca và `check-team.mjs` đạt.
- `tests/editor-polish-browser.mjs`: Edge headless, kích thước 1440×900, 1050×850, 760×850 và 390×850; kiểm sáng/tối, font giấy, icon, hover, đậm/undo/redo, khối code/đường ngang, menu mobile/Escape/đổi theme, không tràn ngang, giấy không bị ghi chú che và reduced-motion. Tương phản chữ công cụ ghi chú ở dark đạt ngưỡng 4.5:1.
- Không gọi AI hoặc dùng dữ liệu giáo viên thật; backend xem trước dùng dữ liệu tạm.
- Ảnh tại `.runtime/unslop-preview/desktop-light.png`, `note-dark.png`, `mobile-light.png` (không commit).

## Xem tại máy

Mở terminal trong worktree và chạy cổng riêng:

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn mach_backend.local_workspace:app --app-dir backend/src --host 127.0.0.1 --port 8011
```

Mở `http://127.0.0.1:8011`. Đây là bản worktree riêng, chưa có dữ liệu hoặc cấu hình AI của thư mục làm việc cũ. Muốn dùng bản sửa ở nhánh khác cần duyệt diff, commit rồi merge.

## Nguồn phương pháp

Áp dụng Unslop của Damir Sokolovsky (@heydamir), CC BY 4.0: https://github.com/heydamir/unslop.
