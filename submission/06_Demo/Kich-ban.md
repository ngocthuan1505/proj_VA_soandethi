# Trình diễn ExaMaker

1. Mở Trinh-bay.pdf, trang 1–4. Nêu tình huống giáo viên muốn trộn đề nhưng cần biết câu đã lấy từ đâu và ai duyệt. Ảnh matrix21 là cấu hình khác với đề thực nghiệm. Chỉ dùng để giải thích sự khác nhau giữa số ý và số câu.
2. Chạy Mo-ban-soan.py theo README. Mở danh sách câu, xem công thức và chuyển sang đáp án. Nếu máy thiếu môi trường, dùng ảnh soan4 và dapan2, nêu rõ đây là ảnh đã ghi.
3. Đến câu 23, so bản gốc trong toan.json với bản đã hiệu đính. Thay m bằng 2. Hai điểm cực trị cho tung độ gốc 6. Mở trang 7 và giải thích vì sao không có khoảng cách lớn nhất.
4. Chạy demo.py ở cửa sổ thứ hai từ backend. Kiểm số mã, số vị trí đổi và phản hồi từng định dạng. Mở 04_Evaluation/ban-in-sau-sua/anh-xa.csv, lọc 101 và truy về câu 8. Nếu kết xuất lỗi, dừng và ghi nhận, dùng bản lưu trong thư mục ban-in-sau-sua để giải thích thao tác.
5. Đặt Ma_101.pdf cạnh Ma_101_GV.pdf. Chỉ ra vị trí lời giải và đối chiếu mã 102. Các gói ZIP có cả khóa chấm. OMR-50 từ bản 08d1c7d là cặp phiếu riêng 40 + 4 + 6, không dùng chấm mẫu 23 câu.
6. Kết lại bằng bảng hồi quy và ca bất đồng đáp án và kết quả kiểm tra đề gốc. Phân biệt thử nghiệm offline, biên bản AI cũ và việc cần đánh giá với giáo viên.
## Chương 5 • Hiện thực MVP và tích hợp

### 5.1  Từ lựa chọn cấu trúc đến bàn soạn

Giả sử tổ Toán cần một đề 90 phút gồm các câu có thể chấm theo khóa và một bài tự luận yêu cầu lập luận. Giáo viên muốn tạo mười mã cho cùng một khối lớp, kèm bản giải dùng trong buổi chữa bài. Tình huống này kiểm được đồng thời việc giữ điểm, biến đổi thứ tự và phân quyền bản xuất.

Hình 5.1. Các mẫu ma trận trên bản 0d33bf6. Ảnh chụp Chrome với kho thử riêng.

Màn hình trên có các lựa chọn riêng cho đề định kỳ và cấu trúc thi tốt nghiệp. Theo Quyết định 764/QĐ-BGDĐT, cấu trúc môn Toán tham chiếu gồm 12 câu lựa chọn, 4 câu đúng/sai và 6 câu trả lời ngắn trong 90 phút [6]. Mẫu workshop mà nhóm dùng để thử kết xuất có thêm tự luận. Vì thế, báo cáo gọi đây là đề thực nghiệm bốn phần và không gắn cho nó nhãn đề thi tốt nghiệp chuẩn.

**Bảng 5.1. Phân bố thực đọc từ mẫu ws-toan-12-bgd2025 trong ứng dụng**

|Phần|Số câu|Điểm mỗi câu|Tổng điểm|
|---|---|---|---|
|I. Nhiều lựa chọn|12|0,25|3,00|
|II. Đúng/sai|4|1,00|4,00|
|III. Trả lời ngắn|6|0,25|1,50|
|IV. Tự luận mở rộng|1|1,50|1,50|
|Toàn đề|23| |10,00|

Mẫu có mười hàng ma trận. Tổng số câu theo bốn chỉ số mức lần lượt là 6, 10, 5 và 2. Chương trình dùng dữ liệu xuất từ hàm buildWorkshopExam của ứng dụng. Không có lời gọi mô hình để sinh 23 câu trong phép thử này.

### 5.2  Soạn, xem đáp án và truy ngược một phép trộn

Hình 5.2. Bàn soạn Toán 12 với công thức, mẫu đầu đề và khung trợ lý.

Trên bàn soạn, giáo viên có thể chuyển giữa đề và lời giải. Khi trộn, giao diện gửi bản đề và cấu hình tới POST /api/variants/shuffle. Phản hồi chứa danh sách variants và bảng answerKeyMatrix. Đầu ra sau đó được đưa đến POST /api/variants/export-pack với định dạng và lựa chọn bản giáo viên.

Hình 5.3. Hai yêu cầu trong ca kiểm tích hợp, từ cấu hình đến gói tải về.

Trong mã 101, câu tích phân từ 0 đến 2 của 2x + 1 chuyển từ vị trí 6 sang 2. Nguyên hàm là x² + x nên giá trị bằng 6. Ở đề gốc, thứ tự phương án là 4, 5, 6, 8. Bản in mã 101 sắp thành 5, 6, 8, 4. Do đó đáp án mới là B. Nếu chỉ so chữ cái với khóa cũ C, một bản trộn đúng lại bị báo lỗi.

### 5.3  Kiểm chứng bản xuất theo người nhận

Hình 5.4. Cùng mã 101, trích trang đầu của bản học sinh (trái) và bản giáo viên (phải).

Trên bản giáo viên, dòng chuyển nhãn cho biết cách đọc các ký hiệu trong lời giải gốc sau khi đảo phương án. Chẳng hạn, với câu tích phân, chữ C cũ chỉ phương án B mới. Bản học sinh chỉ cần thấy đề bài và các lựa chọn. Hai bản cùng mã phải có cùng thứ tự câu dù số trang có thể khác nhau.

**Bảng 5.2. Hiện vật lấy từ gói trả về qua FastAPI**

|Định dạng|Số mã|Số mục ZIP|Nội dung đối chiếu|
|---|---|---|---|
|HTML|10|23|Bản theo vai trò và tệp đi kèm.|
|Word|2|7|Các bản 101, 102 để rà và chỉnh sửa.|
|PDF|2|7|Bản học sinh và giáo viên cùng mã, kiểm được số trang.|

Mỗi bản học sinh 101 và 102 dài bốn trang. Mỗi bản giáo viên dài sáu trang. Khi trích lớp chữ của hai PDF học sinh, nhóm không tìm thấy cụm “Đáp án” hoặc “Lời giải”. Mỗi bản giáo viên có 22 lần xuất hiện “Đáp án” và một “Lời giải”. Đây là kiểm tra dấu hiệu có thể lặp lại. Nó chưa loại trừ được mọi trường hợp lộ thông tin trong ảnh hoặc dữ liệu ẩn.

### 5.4  Phạm vi của buổi trình diễn

Dữ liệu được nạp bằng API cục bộ của ứng dụng. Ảnh chụp chứng minh màn hình bàn soạn và thư viện ma trận hiển thị được trên Chrome. Luồng trộn và tải tệp được chạy bằng FastAPI TestClient. Tệp được phép xuất ở trạng thái nháp để phục vụ rà soát. Không có lần phê duyệt của giáo viên thật được ghi nhận trong thử nghiệm này.

Người kiểm có thể mở cùng lúc hai bản PDF tại 04_Evaluation/ban-in-sau-sua, tra dòng tương ứng trong anh-xa.csv và tính lại giá trị tích phân. Bước này độc lập với số liệu tổng hợp ở chương 7.
