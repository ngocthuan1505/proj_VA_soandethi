# QA01 · Kiểm PC sau Workshop, 03/12/2026

Người thực hiện: @ngocthuan1505. Chạy trên Windows, Node 24.22.3, Chrome headless, FastAPI và SQLite mới trong thư mục tạm. Mã app kiểm ở lượt tích hợp là `ae229a8` của nhánh backend. Bộ script được bàn giao ở nhánh UI. Khi ghép hai nhánh cần chạy lại trên đúng commit ghép. Phạm vi PC, các thao tác AI trong audit dùng phản hồi giả.

## Kết quả và cách tái hiện

| Ca | Thao tác và kỳ vọng | Quan sát | Kết luận |
|---|---|---|---|
| Nạp mẫu | Cài sạch, nạp Workshop hai lần, mở lại đề riêng | Trước bản sửa trả 500 do lệnh ghi 10 giá trị vào bảng chia sẻ có 11 cột. Sau sửa tạo 6 đề, 32 câu, 6 ma trận và 3 bản chia sẻ. Lượt hai tạo thêm 0 bản ghi. Hai ca pytest đạt | Đã sửa trên backend, commit `ae229a8` |
| Kích thước PC | Chuyển sáng/tối tại 1024×768, 1280×720, 1366×768, 1440×900, 1920×1080. Ctrl+K tìm “ma tran”, Escape đóng | Đạt 10/10. Script cũ tìm phòng thi đã gỡ và đếm nút cả trong menu đang đóng | Đã sửa bài kiểm, kiểm đích điều hướng bằng tên hành động |
| Biên tiêu đề | Gõ tên đề dài, quan sát nhãn lưu ở 1024, 1023, 961, 960 và 760 px | Đạt 3/5. Ở 960, vùng rộng 211 px cần 216 px. Ở 961, vùng rộng 211 px cần 222 px | Lỗi giao diện A4/V4. [Ảnh chụp thanh tiêu đề 960 px](evidence/qa01-tieu-de-960.png) |
| Đầu và cuối trang | Sửa tên trường và dòng kết, tải lại ở 1260 px. Kiểm nút Chia sẻ trên header | Cả hai nội dung giữ được. Có 1 nút Chia sẻ ở header, test kỳ vọng 0. Đã thấy nút hiển thị trực tiếp tại trang chủ ở 1440 px | Sai khác A5. Luồng trang chủ cũng dừng ở cùng điều kiện |
| Editor và thước | Sửa tiêu đề cấp 6, đổi màu, thụt lề, dùng thước, mở/đóng trợ lý, xuất Word/PDF | Cả hai bộ kiểm đạt ở lượt PC cuối. Lượt trước ghi 48 thay cho 72 và lệch thước ở 1440 px | Kết quả dao động theo lượt. Cần đối chiếu trạng thái sau khi editor lưu trước khi sửa độ thụt lề |
| Xung đột lưu | Hai lần chỉnh trên cùng revision. Người dùng chọn “Mở bản đã lưu”, sửa tiếp rồi đọc lại API | Lượt chạy riêng đạt đầy đủ và ghi HTTP 409. Trong lượt chạy gộp có lần nút Trợ lý chưa mở trước khi tới bước này | Hàng rào revision hoạt động ở ca chạy riêng. Theo dõi nút mở trợ lý riêng |
| Media | Gắn âm thanh đề và câu, chèn ảnh từ máy | Đạt trong audit PC | Đã kiểm đường giao diện |
| Menu giảng dạy | Từ Trang chủ, mở “Mở rộng”, vào Ma trận, tạo mẫu, hủy xóa, xác nhận xóa rồi tải lại | Vòng tạo–xóa–tải lại đạt. Trang chủ thực có 1 mục (Ma trận), Bàn soạn có 2 (thêm Phân tích). UI03 trên Sheets yêu cầu 2 và 3, gồm Phòng thi trong Mở rộng | Ca UI03 còn đỏ. Luồng API phòng thi hiện trả 410. Cần thống nhất hoặc khôi phục luồng thật trước khi duyệt UI03 |
| Ma trận | Mất kết nối khi bắt đầu sinh, thử lại khi phản hồi rỗng, đọc lại trạng thái, dừng rồi sinh lại | Hai lượt Chrome đạt. Ba lần gửi đầu dùng cùng mã yêu cầu và một lần duyệt. Đọc lại trạng thái giữ nguyên số lần gửi sinh. Sau khi dừng, lần sinh thứ tư yêu cầu duyệt lại và hiện bản xem trước | Giao diện hiển thị nút Thử lại trong trợ lý. Ca chạy dùng phản hồi AI mô phỏng |
| Kết nối AI | Quản trị lưu khóa giả, test một kênh, ép lỗi lưu, đổi sang tài khoản thành viên | Đạt sau khi cập nhật lời nhắc đã đổi trên banner. Thành viên chỉ xem, khóa nhập không xuất hiện trong panel | Đã kiểm giao diện và phân quyền bằng fixture |
| Redesign | Chọn nguồn, đọc trích dẫn, kéo thả tệp, đổi trạng thái duyệt và đề xuất sửa, xuất gói tài liệu | 6/6 nhóm đạt. Đã mở trợ lý sau khi tải lại, đọc đúng nút trong menu Công cụ và chờ bước xác nhận xuất. Duyệt, bỏ, hoàn tác và 3 yêu cầu dùng revision cũ đều được kiểm. Word HS có công thức và ảnh, PDF HS có ảnh và không chứa chuỗi đáp án thử. PDF GV có đáp án | [Kết quả kiểm PC](evidence/qa01-ket-qua.json). Kiểm vị trí ảnh có bằng chứng riêng ở BE01 |
| UV64 | Kiểm đầu ra và luồng phòng thi đã ngừng | Lượt kiểm PC trên `f4bc1b6` đạt, có kiểm 410 và chuyển hướng. Xem bàn giao BE01 | Dùng lại bằng chứng này cho đúng commit |

## Kiểm lại thanh tiêu đề sau bản sửa UI02

Trước bản sửa, nhãn lưu vượt khỏi vùng tiêu đề 5 px ở 960 px và 11 px ở 961 px. Với tên đề dài, hai kích thước này hiện đều dành 248 px cho logo, tên và trạng thái. Chrome đo chiều rộng nội dung bằng đúng chiều rộng vùng chứa. Ở 768 px có thể di chuột lên tên đề để đọc đủ tên vừa nhập. [Ảnh thanh tiêu đề 960 px sau sửa](evidence/ui02-tieu-de-960.png).

Ca hồi quy `scripts/kiem-resize-matrix.mjs` đạt cả 10 tổ hợp PC sáng/tối và cả 6 kích thước biên. Kiểm các trạng thái mở trợ lý dài và các nhãn nguồn thuộc phần còn lại của UI02.

## Chạy lại tại thư mục gốc bằng PowerShell

Cài phụ thuộc bằng `npm ci` và `uv sync --project backend --frozen` trước. Bộ audit tạo cổng loopback và dữ liệu riêng cho từng nhóm, lưu từng log kể cả khi nhóm kế tiếp lỗi. Mỗi nhóm trong audit có giới hạn 120 giây.

```powershell
$env:QA_DESKTOP_ONLY='1'
node scripts/audit-buttons.mjs
node scripts/kiem-resize-matrix.mjs
node scripts/kiem-ui-redesign.mjs
node tests/responsive-workspace-browser.mjs
```

Bảng kết quả và log theo nhóm nằm trong `outputs/button-audit/`. Có thể đặt `QA_SCREENSHOT_DIR` cho lượt redesign. So sánh mã thoát, lỗi đầu tiên và các bước thực sự đã chạy trước khi đổi trạng thái task sửa lỗi.
