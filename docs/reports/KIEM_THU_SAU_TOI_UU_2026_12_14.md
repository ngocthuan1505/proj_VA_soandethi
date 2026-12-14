# Kiểm thử toàn bộ sau tối ưu — 14/12/2026

Nhánh `codex/tich-hop-notebooklm-main`, mã chạy đầy đủ ban đầu `04b9720`. Mã nền trước tối ưu `2bff2a8` được checkout detached sạch tại `C:/Users/admin/.codex/worktrees/postspeed-baseline/proj_VA_soandethi`, gắn vào chat; dùng cùng node_modules và Python3.12/dependency qua junction. Không đổi nhánh chính, không push. Graph04b97209 định vị mountReference/bindReferenceScroll, submit matrix-form và CSS xuất đề; mã nguồn và test là căn cứ sửa.

## Kết quả toàn bộ

- Backend: **2.284 đạt,0 lỗi,5 bỏ qua**, thêm3 subtest đạt;810,63giây.5 skipped là smoke cần chọn mô hình Ollama thật. Có cảnh báo dependency TestClient và record_property/JUnit; không dùng khóa/dữ liệu người dùng hay AI trả phí.
- Frontend: chạy đủ **136 file,717 test** thành14 nhóm concurrency2, tuần tự sau backend để hạn chế tranh chấp OCR/PDF. Kết quả lượt đầy đủ ban đầu **715 đạt,2 lỗi**. Không báo lượt này là toàn suite xanh ngay từ đầu.
- Ruff check,format282 file vàty check src đạt; team14/14 vàDAG tài liệu đạt. Các sửa sau chỉ ở frontend/CSS/test, không đổi backend sản xuất.

## Đối chiếu ca đỏ và sửa

1. **UV64 OCR chữ–scan–chữ**: baseline toàn file8/8 đạt; mã04b9720 toàn file7/8 (TypeError referenceScrollRoot.removeEventListener). Đây là hồi quy helper gắn listener mới khi đổi DOM giả/không đầy đủ, không phải sai nhận dạng OCR. Thêm optional call cho add/removeEventListener; thêm hồi quy đổi root thiếu API. Sau sửa22 test listener/OCR/citation/editor đạt; nhóm11 chạy lại125/125 đạt. Giữ test OCR bảo toàn trang có chữ, chỉ gửi trang thiếu, không tự duyệt nguồn.
2. **QA-R1 Browser — lưu ma trận**: chạy riêng bản mới đạt61,1s vàbaseline đạt65,7s, nhưng chạy nhóm concurrency2 cảhai cùng timeout ở nút lưu. Baseline nhóm36đạt/1lỗi, cùng vị trí. Không quy lỗi này cho tối ưu mới. Kiểm mã phát hiện change() render rồi handler render thêm. Test MutationObserver đo đúng2lần trước sửa; chuyển change sang renderPage:'none' và giữ render cuối sau đóng dialog, còn1lần. Kiểm một bước undo, UUID nguyên vẹn, nháp/xác nhận, đồng bộ điểm và thông báo đều giữ.
3. **Tương phản xuất đề lộ sau khi vượt bước ma trận**: QA-R1 dưới tải thấy chữ summary còn màu light trong khi nền đã dark. Test đổi theme và đọc computed color ngay tái hiện lỗi xác định:rgb(75,96,117) thay vìrgb(169,186,207). Transition màu dùng chung!important kéo dài màu cũ; loại riêng summary xuất đề khỏi rule này, giới hạn transition-property tại summary không gồm color. Không thêm!important hoặc đổi palette/giấy. Test đổi theme ngay và toàn QA-R1 sau sửa6/6 đạt; lượt kiểm cuối gồm QA-R1 +OCR/citation/contract/CSS31/31 đạt.

## Hồi quy sau sửa và giới hạn

- Browser OCR tự động/hủy/đọc tiếp, table picker, reference vàUI response18/18 đạt.
- Nhóm ma trận/QA-R1/QA-R5 sau bỏ render thừa9/9 đạt. Khi chạy lại cùng nhómQR đã vượt chỗ lưu và mới lộ lỗi màu; sau sửa màu kiểm QA-R1 đạt, không tăng timeout hoặc thay cách click để né lỗi.
- Test mới listener1ca và ma trận/theme2ca. Không chạy lại toàn717 frontend hoặc toàn backend sau các sửa nhỏ; đã chạy lại ca đỏ, nguyên file, nhóm liên quan và kiểm browser cuối. Không cộng lượt test lặp để tuyên bố số test duy nhất hoặc một lần fullsuite xanh.
- Không đổi thuật toán OCR/marker, dữ liệu SGK/shared library, editor hoặc sao chép/chỉnh ảnh. Không xóa log ban đầu, không bỏ assertion hoặc tăngtimeout. Không có bằng chứng lỗi OCR nhận dạng trong suitefixture; không đảm bảo mọi tài liệu thật đều OCR đúng.
- Log/XML/JSON và helper nằm ngoài repo tại workspace chat, thư mục `postspeed-suite`:python.log/xml/json,initial-node-03/11.*,node-00..13.*,ocr-baseline-fullfile/current-before/after.*,matrix-baseline/current-retry/baseline-group.*,matrix-render-before/after.*,matrix-group-after.log,export-theme-before/final.log,after-browser-regression.log,final-unit-check.log. Không commit log/helper/PDF/graph.
