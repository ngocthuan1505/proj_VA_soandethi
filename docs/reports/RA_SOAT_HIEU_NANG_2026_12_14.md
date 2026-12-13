# Rà soát hiệu năng và an toàn dữ liệu — 14/12/2026

Nền: `2bff2a8`, nhánh `codex/tich-hop-notebooklm-main`. Graph cùng commit, 18.586 node/52.444 cạnh. Graph chỉ định vị; mã nguồn và test quyết định sửa. Rà các hub ứng dụng (render/handleAction, lưu/gộp workspace, mountReference, đọc nguồn, phân trang, hàng đợi/render xuất); không coi node thư viện/vendor hay số cạnh là số đo độ trễ. Không thể kết luận mọi đường chạy đều hết lỗi bằng phân tích tĩnh.

## Đã sửa và kiểm chứng

| Luồng | Nguyên nhân | Sửa và bằng chứng |
|---|---|---|
| Gộp hai tab | Chữ ký bỏ qua richDoc, optionDocs, explanationDoc; định dạng/công thức/hình có thể mất dù chữ không đổi | Bổ sung3 trường; giữ chỉnh sửa độc lập, báo conflictQuestions khi cả hai sửa.6 ca tái hiện trên nền; sau sửa đạt. Không tự hợp nhất hai rich document xung đột. |
| Gộp nhiều câu | Cùng snapshot bị JSON.stringify lặp | WeakMap chỉ sống trong một lần gộp; không cache qua lần sửa. Ca đại diện6→3 chữ ký. Không giữ chữ ký toàn cục gây stale. |
| Lưu workspace | SELECT value,rev luôn kéo JSON cũ dù chỉ cần revision | Chỉ SELECT rev ở ghi thường; skip_unchanged vẫn đọc value và so như trước. Giữ BEGIN IMMEDIATE, kiểm base trước encode, revision và rollback. Test SQL trace với2MB và test stale/unchanged đạt. |
| Mount giao diện | Mỗi mountReference gắn thêm callback scroll lên cùng phần tử | Một handler có tên; root không đổi không gắn lại; root đổi thì gỡ listener cũ.100 lần bind chỉ1 listener. Giữ bảo vệ popover neo toolbar và menu/công thức. |
| Render xuất | JSON hợp lệ nhưng sai kiểu như list/string/number/true gây AttributeError, thoát xử lý AIError | Kiểm kiểu trước .get; trả lỗi export_render_failed/502 và diagnostic invalid_render_payload.4 ca trước sửa gây exception, sau sửa cả5 loại sai (gồm null) đều được xử lý. Không sửa sandbox, timeout, cache hay layout bản xuất. |

## Đo bằng fixture cục bộ

- Gộp300 câu, mỗi lời giải khoảng4KB, chỉ tab đã lưu sửa chữ: trung vị15,04ms trước →13,00ms sau, khoảng13,5% giảm;18 lượt/loại, bỏ3 lượt khởi động. Bao gồm tạo kết quả gộp, không bao gồm mạng/DOM và không đại diện sách có ảnh lớn.
- SQLite workspace5.000.012byte: SELECT value,rev khoảng5,916ms → SELECT rev0,040ms.7 vòng×30 lần/loại. Chỉ đo đọc revision, không phải tổng thời gian ghi/fsync hay phản hồi HTTP.
- Listener100 mount:100 chỗ đăng ký theo mã cũ →1 handler trên root hiện tại. Không suy diễn số này thành FPS hoặc thời gian toàn web.

## Kiểm thử và giới hạn

- Backend105 đạt/3 smoke AI bỏ qua: workspace transactions, local workspace, connection, state size, generation/patch confirmation và2 ca chi phí ghi mới. Renderer/Word/PDF/hàng đợi58 đạt. Tổng163 đạt/3 skipped.
- Frontend52 đạt: storage, merge/performance safety, QA-R5, UV64 editor/mobile, table picker, UI response. Thêm32 đạt: reference, citation reader, selective UI, auto-read, cache SGK và performance safety;8 test safety trùng giữa2 lượt. Tổng76 test khác nhau đạt.
- Không tăng timeout/xóa assertion để cho qua. Cú pháp JS, Ruff check/format và ty check src được kiểm trước commit; không chạy lại toàn709/2.282 ca sau lượt tối ưu này. Kết quả toàn suite gần nhất và giới hạn có trong THUC_HANH.md.
- Không đổi OCR/marker, SGK/shared library, editor và copy ảnh; không dùng tài liệu thật/dịch vụ AI trả phí. Không sửa kiến trúc hay thêm dependency. Không push.
- Graph không đo được latency nhà cung cấp AI/đường truyền/IO server. Chưa profile tải đồng thời nhiều người, PDF thật lớn, heap lâu dài hoặc Linux. Cần số đo ở những môi trường này trước khi hứa thời hạn tạo đề5phút hoặc tối ưu thêm bằng cache/hàng đợi mới.

Log và benchmark helper nằm ngoài repo trong workspace chat: `perf-safety-before/after.log`, `perf-write-before.log`, `perf-render-before/after.log`, `perf-regression-node/python.log`, `perf-protected-regression.log`. Không commit log/helper/graph.
