# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 6 (THCS)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **14** môn học & hoạt động giáo dục (**5/14** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **6/14** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/14** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 6

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Ngữ văn 6 · Ngữ liệu Đọc hiểu THCS · Tập 1, Ngữ văn 6 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 6 · Kết nối tri thức với cuộc sống · Tập hai) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Toán 6 · Số học và Hình học trực quan THCS · Tập 1, Toán 6 · Kết nối tri thức với cuộc sống · Tập một, Toán 6 · Kết nối tri thức với cuộc sống · Tập hai) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Anh 6 · Ngữ liệu Tiếng Anh THCS · Tập 1, Tiếng Anh 6 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 6 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Giáo dục công dân | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Lịch sử và Địa lí | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Lịch sử và Địa lí 6 · Kết nối tri thức với cuộc sống · Tập một, Lịch sử và Địa lí 6 · Kết nối tri thức với cuộc sống · Tập hai) | `lich_su` (Lịch sử), `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 6 | Khoa học tự nhiên | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Khoa học tự nhiên 6 · Khoa học tự nhiên THCS · Tập 1, Khoa học tự nhiên 6 · Kết nối tri thức với cuộc sống · Tập một, Khoa học tự nhiên 6 · Kết nối tri thức với cuộc sống · Tập hai) | `khtn` (Khoa học tự nhiên) | Chờ giáo viên thật thẩm định |
| 7 | Công nghệ | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 8 | Tin học | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `tin_hoc` (Tin học) | Chờ giáo viên thật thẩm định |
| 9 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 10 | Nghệ thuật (Âm nhạc, Mĩ thuật) | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 11 | Hoạt động trải nghiệm, hướng nghiệp | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 12 | Nội dung giáo dục của địa phương | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 13 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 14 | Ngoại ngữ 2 | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Ngữ văn (Bắt buộc)

- **Nguồn được phép dùng:** Ngữ văn 6 · Ngữ liệu Đọc hiểu THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `d1d3d266f190`); Ngữ văn 6 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `2194e2335c46`); Ngữ văn 6 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 4 bài, sha256 `9f94c06c34a1`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Con đường gạch đỏ sau cơn mưa đầu mùa — Chương *Đọc hiểu truyện kể ngôi thứ nhất* (YCCĐ: Nhận biết ngôi kể, chi tiết miêu tả thiên nhiên và cảm xúc nhân vật.); Bài 2: Ngữ liệu thơ lục bát: Bến sông quê và từ ghép, từ láy — Chương *Thơ lục bát và thực hành tiếng Việt* (YCCĐ: Nhận diện vần, nhịp thơ lục bát và phân biệt từ ghép với từ láy.); Bài 1: Đọc hiểu truyện đồng thoại, từ đơn, từ phức và viết bài văn kể lại một trải nghiệm — Chương *Bài 1: Tôi và các bạn* (YCCĐ: Nhận biết được người kể chuyện ngôi thứ nhất, chi tiết tiêu biểu trong truyện đồng thoại.; Viết được bài văn kể lại một trải nghiệm đáng nhớ của bản thân.).
- **Cấu trúc đề & thang điểm:** Phần I Đọc hiểu ngữ liệu ngoài SGK/tự biên soạn (4,0–6,0đ) + Phần II Viết nghị luận/tự luận mở có barem linh hoạt (4,0–6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Không lấy nguyên văn tác phẩm bản quyền ngoài SGK khi chưa có phép; bài viết mở cần giáo viên thẩm định barem.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38576` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76732` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 6 · Số học và Hình học trực quan THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `e6fd94cb7274`); Toán 6 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 5 bài, sha256 `a5f11e4aa915`); Toán 6 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 4 bài, sha256 `5bee27929bb3`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ước chung lớn nhất, bội chung nhỏ nhất và phép tính số nguyên — Chương *Số tự nhiên và số nguyên* (YCCĐ: Tìm ƯCLN, BCNN bằng phân tích thừa số nguyên tố và tính toán số nguyên.); Bài 2: Hình bình hành, hình thoi và trục đối xứng, tâm đối xứng — Chương *Hình học trực quan và tính đối xứng* (YCCĐ: Tính chu vi, diện tích hình bình hành, hình thoi và nhận biết đối xứng.); Bài 1: Bài 1: Tập hợp — Chương *Chương I: Tập hợp các số tự nhiên* (YCCĐ: Sử dụng được kí hiệu thuộc, không thuộc và cách liệt kê, chỉ ra tính chất đặc trưng.; Viết được tập hợp các số tự nhiên $\mathbb{N}$, $\mathbb{N}^*$.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Hình vẽ chứng minh hình học phức tạp cần giáo viên rà hình trực quan trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38477` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 6 · Ngữ liệu Tiếng Anh THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `96a4b54f62ec`); Tiếng Anh 6 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `9701b2fc8b91`); Tiếng Anh 6 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `e5f916cbe1b0`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Morning Routine at a Riverside Boarding School — Chương *Reading Comprehension* (YCCĐ: Đọc hiểu lịch sinh hoạt hằng ngày và từ vựng chủ đề trường học.); Bài 2: Present Simple, Present Continuous and Prepositions of Place — Chương *Grammar and Vocabulary* (YCCĐ: Chia đúng thì hiện tại đơn, hiện tại tiếp diễn và giới từ chỉ vị trí.); Bài 1: Present simple, possessive case, prepositions of place and present continuous — Chương *Unit 1–3: My New School, My House, My Friends* (YCCĐ: Distinguish present simple for routines and present continuous for current actions.; Use prepositions of place and possessive 's accurately.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file audio bản quyền và chấm vấn đáp riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38634` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục công dân (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá rèn luyện đạo đức/hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Lịch sử và Địa lí (Bắt buộc)

- **Nguồn được phép dùng:** Lịch sử và Địa lí 6 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `c4e69acfa291`); Lịch sử và Địa lí 6 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `92e6e3a76003`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–10: Nguồn gốc loài người, Ai Cập, Lưỡng Hà, Ấn Độ, Trung Quốc và Hy Lạp – La Mã cổ đại — Chương *Lịch sử 6 – Chương 1–3: Thời nguyên thủy và Xã hội cổ đại* (YCCĐ: Nêu được thành tựu văn minh tiêu biểu của các quốc gia cổ đại phương Đông và phương Tây.); Bài 2: Bài 1–8: Kinh tuyến, vĩ tuyến, tọa độ địa lí, tỉ lệ bản đồ và chuyển động của Trái Đất — Chương *Địa lí 6 – Chương 1–2: Bản đồ và Trái Đất – Hành tinh của Hệ Mặt Trời* (YCCĐ: Xác định được tọa độ địa lí, tính giờ khu vực và giải thích hệ quả chuyển động Trái Đất.); Bài 1: Bài 11–20: Nhà nước Văn Lang – Âu Lạc, thời kì Bắc thuộc và chiến thắng Bạch Đằng năm 938 — Chương *Lịch sử 6 – Chương 4–5: Đông Nam Á cổ đại và Việt Nam từ thế kỉ VII TCN đến thế kỉ X* (YCCĐ: Phân tích được ý nghĩa của chiến thắng Bạch Đằng năm 938 chấm dứt hơn một nghìn năm Bắc thuộc.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử), `dia_li` (Địa lí) — Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` (ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào `resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`).
- **Ca ngoài phạm vi:** Kĩ năng đọc Atlat giấy có bản quyền hoặc vẽ biểu đồ tay cần đối chiếu bản in và giáo viên duyệt.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38785` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Khoa học tự nhiên (Bắt buộc)

- **Nguồn được phép dùng:** Khoa học tự nhiên 6 · Khoa học tự nhiên THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `0e04f456ea81`); Khoa học tự nhiên 6 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `83688cc5b1d3`); Khoa học tự nhiên 6 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `3c1b4efc90c8`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Đo chiều dài, khối lượng, nhiệt độ và sự chuyển thể — Chương *Các phép đo và các thể của chất* (YCCĐ: Đọc đúng giới hạn đo, độ chia nhỏ nhất và phân biệt các quá trình chuyển thể.); Bài 2: Cấu tạo tế bào thực vật, trọng lượng và lực ma sát — Chương *Tế bào và lực trong đời sống* (YCCĐ: So sánh tế bào nhân sơ với nhân thực; tính trọng lượng từ khối lượng.); Bài 1: Bài 4–7: Đo chiều dài, khối lượng, thời gian và nhiệt độ — Chương *Chương I: Mở đầu về Khoa học tự nhiên* (YCCĐ: Thực hành đo được chiều dài, khối lượng, thời gian và nhiệt độ đúng quy trình.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `khtn` (Khoa học tự nhiên)
- **Ca ngoài phạm vi:** Thao tác thực hành phòng thí nghiệm (Lý–Hóa–Sinh) đánh giá trực tiếp ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38558` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Sản phẩm thiết kế kĩ thuật/lắp mạch thực hành đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Chấm thực thi trực tiếp mã chương trình/tệp bảng tính trên máy học sinh nằm ngoài đề in giấy.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể lực và kĩ thuật vận động.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 6; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành biểu diễn và sản phẩm tạo hình.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 6; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ và sản phẩm dự án.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 6; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung riêng từng tỉnh/thành phố; chỉ biên soạn khi giáo viên tải tài liệu địa phương hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc nguồn ngữ liệu tiếng dân tộc thiểu số được cấp phép tại địa phương.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngoại ngữ 2 nhà trường tổ chức (Pháp/Nhật/Đức/Trung/Hàn...) và học liệu giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 6: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
