# BE07 · Đo thời gian sinh đề trên PC

Ngày 03/12/2026, thử yêu cầu tự soạn về cộng, trừ số thập phân lớp 5. Mỗi lượt dùng SQLite tạm, gọi API sinh đề qua HTTPX ASGI với cấu hình model thật trên Windows có Wi-Fi. Chọn trần thử theo số câu. Thời gian dưới đây là từ lúc gửi đến lúc kết thúc API. Thử một lượt cho mỗi cấu hình nên chưa đủ để chọn trần tối ưu.

| Yêu cầu | Cấu hình | Thời gian | Kết quả theo lô sinh câu |
|---|---|---:|---|
| 2 câu | [Trước sửa](wifi-2-truoc.json), 45 giây/8 lần gọi | 45,42 giây | 0 câu. Lập khung mất 44,89 giây. |
| 2 câu | [Giới hạn thời gian lập khung](wifi-2-sau-gioi-han-lap-khung.json) | 36,94 giây | 0 câu. Đã tới bước sinh rồi gặp lỗi thời gian chờ. |
| 2 câu | [Thêm sửa chọn kênh khi khởi động](wifi-2-sau.json) | 42,67 giây | 0 câu. Đã thử AGY, DeepSeek và Gemini rồi hết 8 lần gọi. |
| 5 câu | [Sau hai sửa đổi](wifi-5.json), 90 giây/14 lần gọi | 89,00 giây | Gemini sinh cả 5, có câu đầu lúc 43,98 giây. |
| 22 câu | [Sau hai sửa đổi](wifi-22.json), 240 giây/48 lần gọi | 240,30 giây | AGY sinh 8 câu, 14 câu từ mẫu máy. Câu đầu ở giây 62,11 thuộc lô mẫu. |
| 22 câu | [Sửa lỗi lấy mẫu bù lô AI lỗi](wifi-22-sau-sua-loi-bu-cau.json), 240 giây/48 lần gọi | 131,84 giây | Dừng với 8 câu nháp từ AGY, 14 vị trí thiếu. Ba lô báo kênh không sẵn sàng. Không lưu vào đề và chưa giải độc lập. |
| 22 câu | [Thử lại lô gặp lỗi kết nối](wifi-22-thu-lai-lo.json), 240 giây/48 lần gọi | 239,62 giây | Sinh được 14 câu. Hai lô còn lại thử hai lần/lô rồi dừng vì hết thời gian chờ hoặc số lần gọi. Đề chính giữ nguyên. Phép đo này chưa phân loại dạng câu đầu ra. |
| 5 câu | [Đối chiếu đúng dạng giáo viên yêu cầu](wifi-5-dung-dang-cau.json), 90 giây/14 lần gọi | 88,84 giây | Gemini sinh đủ 5/5 câu trắc nghiệm. Log có M05 thành công, chưa ghi nhận M06 thành công. |

Cả hai lượt 5 và 22 câu đều thiếu bản ghi giải độc lập M06 thành công. Ở lượt 22 câu có thêm một lượt sửa M09 thành công. Số câu ghi vào kho là 0 vì phép đo chỉ lấy đề xuất. Chưa kiểm chất lượng sư phạm, độ ổn định qua nhiều lượt hay đường truyền tại trường.

Chạy lại từ gốc repo bằng môi trường Python backend. Tham số `--network` ghi loại kết nối quan sát tại máy. Lệnh gọi model thật qua cấu hình đang dùng.

```powershell
$env:PYTHONPATH = (Resolve-Path backend/src).Path
backend/.venv/Scripts/python.exe scripts/do-be07-sinh-de-that.py --count 5 --network "Wi-Fi" --output BE07-luot-moi.json
```

Đếm lượt gọi vật lý bằng tổng `modelStarts`, còn `timings.totalCalls` đếm yêu cầu logic. Các JSON trên dùng bản đo ban đầu. Bản đo hiện tại đọc thêm nguyên nhân chuyển kênh và cờ dùng khung cục bộ từ sự kiện SSE. Mã thoát 0 yêu cầu đủ số câu trong các lô model thành công. Việc giải chéo và đánh giá nội dung cần kiểm riêng.

### Đối chiếu ngày 04/12/2026

[Lượt PC 22 câu trắc nghiệm](pc-22-dung-dang-cau.json) trên backend `24c19bc` kết thúc sau 240,47 giây tính cả chi phí trả kết quả. AGY Hydrogen sinh 22/22 câu trong năm lô. Câu đầu xuất hiện ở giây 114,30. Lập khung mất 59,62 giây rồi dùng khung dự phòng. Giải độc lập mất 54,96 giây mà không có lần gọi M06 thành công. Đề gốc vẫn có 0 câu. Báo cáo này đo trước phần sửa đọc phản hồi M06 và bỏ bí danh gọi trùng.

Trong cùng cấu hình, thao tác kiểm riêng DeepSeek với nội dung `OK` qua `POST /api/providers/deepseek/test` xác nhận cổng riêng trả HTTP 401 khi dùng `deepseek-v4.1-flash`. Cần xác thực lại tại cổng đang cấu hình trước khi nghiệm thu giải chéo. Với bản đo mới, thêm `--require-cross-family` để yêu cầu mọi câu có kết luận khớp hoặc lệch từ hai họ Gemini và DeepSeek. Số lượng mỗi loại kết luận nằm trong `independentChecks.verdictCounts`.
