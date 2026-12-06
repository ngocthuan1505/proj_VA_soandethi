# Hợp nhất main và nhánh nguồn NotebookLM

Ngày 06/12/2026. Nhánh đích: `tinh-nang-nguon-notebookLM`; HEAD trước merge `9aab258`, main đang được gộp `0b11fdf`.

## Kết quả ghép mã

Giải quyết 46 file unmerged và rà lại `app.js` đã được ghép tay trước đó. Không dùng Accept Both hàng loạt: kết hợp các phần bổ sung, khôi phục import/hàm/biến bị thiếu, giữ một định nghĩa cho mỗi luồng chung. Bản chụp trước sửa và ba phía Git lưu tại `.runtime/merge-preserve-20261206/` (không đưa vào Git).

Giữ thay đổi của nhánh nguồn: thư viện sách và 3 PDF SGK cố định, nhập trang được chọn, xem PDF gốc, quản lý nguồn/ghi chú, menu sắp xếp, checkbox, Saving, công thức và icon, tiến độ chat thu gọn, lời giải riêng/tất cả câu còn thiếu, tối ưu Ctrl+A/cỡ chữ. Không đưa lại nút Audio hoặc Phòng thi vào UI.

Giữ phần main: ngữ liệu dùng chung và nhánh tự chọn, rubric nhận thức, chế độ xem/sửa lời giải, nhóm nguồn chính/bổ sung, dẫn chứng đến đúng trang, Studio, kiểm tra cấu hình/đồng ý gửi AI, đối chiếu họ model, xử lý tác vụ dở dang, xuất đề và bảo vệ dữ liệu/revision. Khôi phục tùy chọn đồng bộ điểm ma trận và trạng thái tab mobile. Thanh công cụ ưu tiên định dạng cơ bản khi thiếu chỗ.

Lỗi ghép đã sửa: mất `normalizeLoadedState` và các helper, thiếu `bulkSolutionController`, mất LaTeX hướng dẫn khi xuất HTML, thiếu số lô tiến độ, handler mở PDF bị chặn bởi điều hướng cũ, và ghi chú chưa đóng/hủy timer khi xóa nguồn. Đường dẫn Phòng thi đã gỡ trả HTTP 410; giữ nguyên dữ liệu cũ trên đĩa.

## Bằng chứng kiểm tra

- Backend lần đầy đủ đầu: 1601 passed, 19 failed, 5 skipped. Sau sửa, cả 19 ca lỗi chạy lại đạt; không gọi đây là một lượt full-suite mới đạt toàn bộ.
- Lượt cuối trọng tâm AI/router, browser export, textbook library, PDF variant pack: **68 passed** (`.runtime/merge-critical-final.log`).
- API Phòng thi đã gỡ và hồi quy QA25: **83 passed** (`.runtime/merge-retired-backend-final.log`).
- Chat/core/cold-start/editor preflight: **47 passed** (`.runtime/merge-targeted-node.log`).
- Browser kiểm riêng đã đạt: notebook nguồn/nhóm/trích dẫn/ghi chú, sách/PDF gốc/chọn trang, nhập nguồn, xem trước LaTeX, hai thanh đối xứng, hover menu, lời giải ngắn/từng bước/sửa-lưu-reload và tiến độ chat.
- Browser mobile Round17 cuối: **2 passed**, chuyển Mục lục/Nguồn/Studio/Trợ lý/Bàn soạn và Escape hoạt động, chat không che hàng chuyển tab (`.runtime/merge-mobile-final.log`).
- Browser desktop t10 chạy lại đạt ở 1280×720 và 1440×900: giữ nút B/I/U và thông báo/xung đột (`.runtime/merge-layout-final2.log`).
- Browser Round12 cuối đạt: Ctrl+A, bảng 2x3, đậm/cỡ chữ/giãn dòng, reload, xuất Word và ngân hàng câu hỏi (`.runtime/merge-layout-final2.log`).
- Ruff check/format và ty kiểm với môi trường backend đã đạt trong lượt merge. Không tìm thấy marker conflict trong file nguồn được Git quản lý.

## Giới hạn nghiệm thu

**Chưa xác nhận toàn bộ bộ UI regression xanh.** Lượt rộng `.runtime/merge-node-verified.log` có ca thất bại: một phần giả định UI cũ (Audio, nút quay lại ma trận, chip nguồn/mẫu lệnh, SVG suy nghĩ, mặc định tab Mục lục, luồng sinh lời giải cũ); một phần cần tiếp tục đối chiếu responsive/focus/selector sau thay đổi hai nhánh. Một số ca đã chạy lại và được sửa; không cộng dồn số test như một lần full-suite đạt.

Không kiểm AI trả phí hoặc triển khai server. Graphify đã cập nhật AST local, không dùng API. Thư viện O'Reilly local vẫn bị ignore; 3 SGK cố định dùng asset repo như nhánh nguồn.

## Trạng thái Git

Các file ghép được stage để đánh dấu giải quyết conflict; không tự commit/push. Merge commit vẫn chờ người dùng kiểm tra. Nên review giao diện và các mục hồi quy còn lại trước khi đưa lên main.
