# Kiến trúc và thiết kế ExaMaker

[Đọc 11 sơ đồ trong một PDF](Architecture_and_Design.pdf) · [Hợp đồng và thuật toán](Hop-dong.md) · [Nguồn vẽ](ve-so-do.py)

Các sơ đồ mô tả main 93db779. Mở từng tệp để xem chi tiết.

| Sơ đồ | Câu hỏi cần trả lời |
|---|---|
| [01 Ngữ cảnh](Diagrams/01-Context.pdf) | Ai quyết định phát đề và bên nào nhận dữ liệu? |
| [02 Thành phần](Diagrams/02-Components.pdf) | Giao diện gọi những dịch vụ Python nào? |
| [03 DFD mức 0](Diagrams/03-DFD0.pdf) | Dữ liệu nào vượt biên ứng dụng? |
| [04 DFD mức 1](Diagrams/04-DFD1.pdf) | Đoạn học liệu đi qua bước nào trước khi thành đề? |
| [05 ERD](Diagrams/05-ERD.pdf) | Bảng nào lưu trong SQLite, đối tượng nào lồng trong JSON? |
| [06 Trộn và xuất](Diagrams/06-Sequence-Export.pdf) | Từ mã 101–110 đến tệp tải xuống cần thao tác gì? |
| [07 Sinh và giải lại](Diagrams/07-Sequence-AI.pdf) | Khi nào không được ghi đề xuất? |
| [08 Nhập và truy xuất](Diagrams/08-Sequence-Source.pdf) | Khi nào phải trả kết quả rỗng? |
| [09 Hoạt động](Diagrams/09-Activity.pdf) | Giáo viên quay lại bước nào khi thiếu câu? |
| [10 Triển khai](Diagrams/10-Deployment.pdf) | Demo và Docker CI lưu dữ liệu ở đâu? |
| [11 Xung đột](Diagrams/11-Sequence-Conflict.pdf) | Tại sao thao tác từ thẻ cũ có thể bị từ chối? |

## Đọc cùng mã nguồn

[Ví dụ giao diện và giả mã](Giao-dien.md) nối từng bước với điều kiện kiểm. [Ca thử RT1–RT10](../05_Risk/) mô tả giới hạn. Bốn tệp PDF tên tiếng Việt ở đây là bản tóm tắt dùng trong báo cáo. Bộ Diagrams bổ sung cách đọc theo luồng.

Để vẽ lại 11 tệp riêng trên Windows, cài reportlab với Python 3.12, dùng phông Arial và chạy `python ve-so-do.py` trong thư mục này. [Bộ dữ liệu đánh giá](../04_Evaluation/) dùng mã 101–110. Nhánh AI trong sơ đồ là luồng điều kiện, demo ngoại tuyến không tự gọi mô hình.
