# Nhập lại đề bốn dạng vào Moodle

Ngày 03/12/2026, Chrome tải [đề mẫu](de-bon-dang.xml) từ thẻ Giáo viên của bàn soạn PC. Tên tải về là `Moodle_Toan_10_10A1_v4_GV.xml`. SHA-256 của tệp là `91b1e33a379fbe658154848c719d10fed57a4a6df3a6cda30286050dbcc26ac0`. [Ảnh khi tải trên bàn soạn](tai-moodle-chrome.png).

Moodle 4.5.16+ (build 20261124) dùng bộ nhập XML của ngân hàng câu hỏi. [Kết quả đọc từ Moodle sau khi nhập](ket-qua-moodle.json).

| Câu | Điểm | Nội dung đã đối chiếu |
|---|---:|---|
| Trắc nghiệm | 0,25 | Có ngữ liệu, phân số và một đáp án đạt 100% |
| Đúng/Sai | 1 | Bốn mệnh đề, hai lựa chọn, bốn ô trả lời. Đúng 3/4 được 0,75 |
| Trả lời ngắn | 0,5 | 1,5; 1.5 và 3/2 được chấp nhận. Trả lời 0 cho câu này được 0 điểm |
| Tự luận | 2,5 | Người chấm có barem. Phần làm bài học sinh đã kiểm không hiện barem |

Để lặp lại trên một Moodle QA cục bộ, dùng PHP của Moodle chạy lệnh sau từ thư mục bằng chứng. Cần Moodle đã cài đặt với wwwroot dạng `http://127.0.0.1:PORT`. Mỗi lần chạy tạo một khóa học QA mới và nhập đề mẫu vào khóa đó.

```console
php kiem-nhap-moodle.php DUONG_DAN_THU_MUC_MOODLE_QA
```

Phép kiểm gọi cùng bộ nhập Moodle XML như màn hình ngân hàng đề, đọc lại các câu đã lưu, chấm đáp án và kiểm HTML phần làm bài. Lượt này chưa đánh giá chất lượng bản in hoặc cách trình duyệt vẽ công thức trên mọi giao diện Moodle.

### Câu chấm theo bậc

Với câu 1 điểm có `scoringMode=cv7991_graduated`, Moodle nhập một câu chọn tổ hợp bốn ý a–d. Có 16 tổ hợp, điểm tương ứng với 0–4 ý đúng là 0 / 0,10 / 0,25 / 0,50 / 1. Mẫu chia đều vẫn dùng bốn ô chọn riêng. Mở [tệp kiểm chấm theo bậc](de-dung-sai-theo-bac.xml) để xem hình thức trao đổi.

Ngày 03/12/2026, Moodle 4.5.16+ đã nhập lại hai tệp. Với khóa Đúng–Sai–Đúng–Sai, máy chấm Moodle cho đủ 16 kết quả đúng dự kiến. Đúng 3/4 ý được 0,50 ở mẫu theo bậc và 0,75 ở mẫu chia đều. Để lặp lại ca theo bậc:

```console
php kiem-nhap-moodle.php DUONG_DAN_THU_MUC_MOODLE_QA de-dung-sai-theo-bac.xml
```
