# Báo cáo BE10 — Phát hiện trùng câu đổi số cùng mẫu & giới hạn kiểm đề Toán 12 nâng cao

## 1. Nâng cấp đã triển khai trong `backend/src/mach_backend/exam_analytics.py`

1. **Phân loại 3 mức độ trùng lặp (`duplicates[]`)**:
   - Trả về đầy đủ `q1Index`, `q2Index`, `q1Id`, `q2Id`, `matchType` (`exact` | `near_duplicate` | `template_clone`), `similarity`.
   - `exact`: trùng nguyên văn sau chuẩn hóa chữ thường/dấu câu/khoảng trắng.
   - `template_clone`: chuẩn hóa số và biến/ký hiệu điểm về khung `<NUM>` / `<VAR>` (giữ nguyên tên lệnh LaTeX và từ tiếng Việt), áp dụng khi **cùng dạng câu** (`qtype`), có ít nhất 1 phần tử số/biến và độ tương đồng khung đạt ngưỡng (`>= 0.82`), giúp bắt cặp câu đổi số nhưng giữ nguyên khuôn bài (ví dụ hai câu tìm bán kính mặt cầu Oxyz đổi tâm/bán kính).
   - `near_duplicate`: tương đồng từ vựng cao (`Jaccard >= 0.65` với cùng dạng câu, hoặc `>= 0.85` khi gần trùng nguyên văn khác dạng), đồng thời **không báo oan** các cặp giống từ vựng chuyên môn (như cùng nhắc `Oxyz` / `mặt cầu`) nhưng khác dạng câu (`mcq` vs `essay`) hoặc khác yêu cầu tính toán.
2. **Rà soát `multiple_valid_options` (nguy cơ từ 2 đáp án hợp lý)**:
   - Chuẩn hóa văn bản phương án và giá trị hữu tỉ/thập phân/phần trăm (`Fraction` cho `0,5`, `\frac{1}{2}`, `50%`...) để phát hiện 2 phương án MCQ tương đương nhau.
   - Phát hiện thêm trường hợp kết quả `independentCheck.optionVerdicts` đánh dấu từ 2 phương án trở lên là đúng.
3. **Rà soát `missing_premise` (nghi thiếu giả thiết)**:
   - Cảnh báo khi đề nhắc `hình vẽ bên` / `đồ thị bên` / `bảng số liệu trên` / `ngữ liệu trên` nhưng thiếu hình, bảng hoặc đoạn ngữ liệu đi kèm.
   - Cảnh báo các câu định lượng Toán Oxyz / hình học không gian / xác suất yêu cầu tính nhưng hoàn toàn thiếu tọa độ, phương trình, độ dài hoặc số liệu thành phần.

## 2. Kiểm thử đã chạy (`backend/tests/test_be10_duplicates_hard_math.py`)

- Kiểm đủ 3 nhãn `exact`, `near_duplicate`, `template_clone` và phân biệt ca giống từ vựng nhưng khác dạng (`mcq` vs `essay`).
- Kiểm bộ đề 5 câu Toán 12 (2 câu Oxyz mặt cầu đổi số, 1 câu xác suất Bayes gắn 2 phương án tương đương `0,5` và `\frac{1}{2}`, 1 câu hình học không gian khối chóp $S.ABCD$ thiếu độ dài cạnh/chiều cao, 1 câu tự luận Oxyz khoảng cách/tiếp xúc khác dạng) qua cả hàm `analyze_exam()` lẫn tuyến HTTP `POST /api/exams/analyze`, thời gian thực thi `< 25ms`.

## 3. Giới hạn phần hình học nâng cao (Future)

Bộ phân tích `exam_analytics.py` chạy thuần cục bộ, tức thì (`< 20ms`, không gọi CAS hay AI) nên có các giới hạn rõ ràng đối với hình học không gian nâng cao Toán 12:

- **Chưa giải chứng minh hình học tổng hợp hoặc dựng hệ tọa độ tự động:** Các bài toán hình học không gian thuần túy (ví dụ tính khoảng cách hai đường chéo nhau, góc nhị diện, thiết diện cực trị hoặc kiểm tra tính tồn tại/mâu thuẫn hình học giữa các giả thiết góc–cạnh như bất đẳng thức tam giác, điều kiện góc nhị diện hợp lệ) chưa thể kiểm chứng đầy đủ bằng luật tĩnh.
- **Chưa kiểm tra tương đương đại số phi tuyến phức tạp giữa 2 phương án:** Quy đổi hiện tại xử lý chính xác văn bản chuẩn hóa và giá trị hữu tỉ/thập phân/phần trăm (`Fraction`), chưa rút gọn biểu thức chứa căn thức lồng nhau, lượng giác hay logarit (ví dụ $\sqrt{8}$ vs $2\sqrt{2}$ hoặc $\log_2 8$ vs $3$) nếu chưa qua đối chiếu giải độc lập (`BE02`/`BE06`).
- **Định hướng Future:** Kết hợp kết quả đối chiếu giải độc lập khác họ model (`BE06`) với bộ kiểm đại số/CAS nhẹ (SymPy hoặc chuẩn hóa hình học Oxyz) để phát hiện giả thiết mâu thuẫn và phương án tương đương chứa căn/lượng giác/logarit ở các câu vận dụng cao.
