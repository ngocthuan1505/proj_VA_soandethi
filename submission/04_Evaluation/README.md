# Tái lập đánh giá trên 93db779

Từ backend sau khi [cài môi trường](../02_Source/), chạy từng lệnh với Python ở chế độ mặc định để giữ các câu lệnh assert.

    uv run --frozen python ../submission/04_Evaluation/search.py
    uv run --frozen python ../submission/04_Evaluation/diff.py src --check
    uv run --frozen python ../submission/04_Evaluation/doi-chieu.py
    uv run --frozen python ../submission/04_Evaluation/bench.py
    uv run --frozen python ../submission/04_Evaluation/demo.py
    uv run --frozen python ../submission/04_Evaluation/kiem-goi.py

## Đọc kết quả

| Phép đo | Chuẩn đối chiếu | Kết quả và cách phát hiện lỗi |
|---|---|---|
| [Truy xuất](search.txt) | Sáu trang tự soạn trong SQLite, hai cách viết mỗi truy vấn | 12/12 trang đúng ở hạng đầu. Từng kết quả phải thuộc tài liệu được phép. Phiên bản cũ trả rỗng. |
| [Hồi quy](diff.txt) | Bảy nhãn trong diff.py | [f3ce889](truoc.json) đúng 2/7, [9ac9bcb](sau.json) đúng 7/7, bản bàn giao đúng 7/7. Kiểm cả khóa nhầm và bỏ lọt tham chiếu. |
| [Bất đồng](doi-chieu.txt) | Câu 1 có hai nhãn A và B | HTTP 409, mã answer_disagreement, đủ hai nhãn, đề gốc giữ nguyên. |
| [Trộn trước](bench.txt) và [sau hiệu đính](demo.txt) | 23 câu từ mẫu Workshop Toán 12, 10 điểm, 10 mã | 230 lượt bảo toàn ID và trọng số. 192 đổi vị trí, 92/120 đổi chữ cái nhưng giữ nội dung đáp án. |
| Xuất | Cùng một đề sau hiệu đính | 10 mã HTML, hai mã PDF và Word. ZIP phải qua CRC. Đối chiếu riêng nội dung và khóa trước khi phát. |

Bộ gốc [toan.json](toan.json) có lỗi kiến thức ở câu 23. [fix23.py](fix23.py) tái tạo [bản sửa](toan-hieu-dinh.json), thử hai nghiệm cực trị trên 41 giá trị m và kiểm 22 câu khác giữ nguyên. Chứng minh tổng quát ở chương 7. Chỉ dùng bản sửa để trình diễn.

Hai thư mục ket-qua-moi và ban-in-sau-sua chứa kết quả trước và sau. Mỗi ms.json có 30 lần đo sau một lượt làm nóng cho mỗi cấu hình. Lấy trung vị và phần tử thứ 29 sau khi sắp tăng làm p95. Chạy lại sẽ ghi kết quả mới, hãy dùng bản sao riêng khi so sánh.

Để thử mã cũ, lấy hai commit bằng git worktree add ở hai thư mục riêng rồi truyền đường dẫn backend/src tương ứng cho diff.py thay cho src, bỏ --check để xem đủ lỗi. Các JSON lịch sử là đầu ra đã ghi, không tính lại bằng phiên bản mới. [CI](CI.md) kiểm phạm vi toàn kho.
