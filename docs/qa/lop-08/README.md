# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 8 (THCS)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **14** môn học & hoạt động giáo dục (**5/14** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **6/14** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/14** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 8

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Ngữ văn 8 · Ngữ liệu Đọc hiểu THCS · Tập 1, Ngữ văn 8 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 8 · Kết nối tri thức với cuộc sống · Tập hai) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Toán 8 · Đa thức và Định lí Thalès THCS · Tập 1, Toán 8 · Kết nối tri thức với cuộc sống · Tập một, Toán 8 · Kết nối tri thức với cuộc sống · Tập hai) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Tiếng Anh 8 · Ngữ liệu Tiếng Anh THCS · Tập 1, Tiếng Anh 8 · Kết nối tri thức với cuộc sống · Global Success · Cả năm) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Giáo dục công dân | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Lịch sử và Địa lí | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Lịch sử và Địa lí 8 · Kết nối tri thức với cuộc sống · Tập một, Lịch sử và Địa lí 8 · Kết nối tri thức với cuộc sống · Tập hai) | `lich_su` (Lịch sử), `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 6 | Khoa học tự nhiên | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Khoa học tự nhiên 8 · Khoa học tự nhiên THCS · Tập 1, Khoa học tự nhiên 8 · Kết nối tri thức với cuộc sống · Tập một, Khoa học tự nhiên 8 · Kết nối tri thức với cuộc sống · Tập hai) | `khtn` (Khoa học tự nhiên) | Chờ giáo viên thật thẩm định |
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

- **Nguồn được phép dùng:** Ngữ văn 8 · Ngữ liệu Đọc hiểu THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `67d71870ce22`); Ngữ văn 8 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `e9d8179122f5`); Ngữ văn 8 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `5340f2804fa4`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Người thợ sửa đàn bên phố cổ — Chương *Đọc hiểu truyện ngắn hiện đại* (YCCĐ: Phân tích cốt truyện, tâm lí nhân vật và chủ đề trân trọng nghệ thuật.); Bài 2: Ngữ liệu: Bản đồ gió mùa và trợ từ, thán từ, câu hỏi tu từ — Chương *Văn bản thông tin và thực hành tiếng Việt* (YCCĐ: Phân tích cách triển khai thông tin và nhận diện trợ từ, thán từ.); Bài 1: Đọc hiểu truyện lịch sử và viết bài văn kể lại một chuyến đi hoặc hoạt động xã hội — Chương *Bài 1: Câu chuyện của lịch sử* (YCCĐ: Nhận biết được đặc trưng bối cảnh, cốt truyện và nhân vật của truyện lịch sử.; Viết được bài văn kể lại một chuyến đi có kết hợp yếu tố miêu tả, biểu cảm.).
- **Cấu trúc đề & thang điểm:** Phần I Đọc hiểu ngữ liệu ngoài SGK/tự biên soạn (4,0–6,0đ) + Phần II Viết nghị luận/tự luận mở có barem linh hoạt (4,0–6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Không lấy nguyên văn tác phẩm bản quyền ngoài SGK khi chưa có phép; bài viết mở cần giáo viên thẩm định barem.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38563` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76640` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 8 · Đa thức và Định lí Thalès THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `c6d23baa5f39`); Toán 8 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `f88c19483a2b`); Toán 8 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `042aeb205167`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Hằng đẳng thức đáng nhớ, rút gọn phân thức và đồ thị y = ax + b — Chương *Đa thức, phân thức và hàm số bậc nhất* (YCCĐ: Phân tích đa thức thành nhân tử, rút gọn phân thức và tìm hệ số góc.); Bài 2: Đường trung bình, tính chất phân giác và tam giác đồng dạng — Chương *Định lí Thalès và tam giác đồng dạng* (YCCĐ: Vận dụng định lí Thalès và tỉ số đồng dạng để tính độ dài đoạn thẳng.); Bài 1: Bài 3: Phép cộng, phép trừ, phép nhân và phép chia đa thức nhiều biến — Chương *Chương I: Đa thức* (YCCĐ: Thực hiện thành thạo cộng, trừ, nhân đa thức và chia đa thức cho đơn thức.; Tính được giá trị đa thức nhiều biến tại giá trị cho trước.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Hình vẽ chứng minh hình học phức tạp cần giáo viên rà hình trực quan trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38508` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 8 · Ngữ liệu Tiếng Anh THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `a9701a9afe15`); Tiếng Anh 8 · Kết nối tri thức với cuộc sống · Global Success · Cả năm (`license_status=allowed`, 12 bài, sha256 `a46cbac8f7d4`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Traditional Bamboo Weaving Workshop — Chương *Reading Comprehension* (YCCĐ: Đọc hiểu quy trình làng nghề truyền thống và từ vựng văn hóa.); Bài 2: Past Continuous, Reported Speech and Phrasal Verbs — Chương *Grammar and Vocabulary* (YCCĐ: Kết hợp quá khứ tiếp diễn với quá khứ đơn và chuyển câu tường thuật.); Bài 1: Unit 1: Leisure Time — Chương *Học kỳ I · Unit 1–6* (YCCĐ: Use verbs of liking + V-ing/to-V accurately when talking about leisure time.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file audio bản quyền và chấm vấn đáp riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38522` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục công dân (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá rèn luyện đạo đức/hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Lịch sử và Địa lí (Bắt buộc)

- **Nguồn được phép dùng:** Lịch sử và Địa lí 8 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `a47aaf21a053`); Lịch sử và Địa lí 8 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `37b461da360e`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–8: Cách mạng tư sản Anh – Mỹ – Pháp, phong trào Tây Sơn và chiến thắng Ngọc Hồi – Đống Đa — Chương *Lịch sử 8 – Chương 1–3: Cách mạng tư sản, Cách mạng công nghiệp và Việt Nam thế kỉ XVI–XVIII* (YCCĐ: So sánh được các cuộc cách mạng tư sản và đánh giá vai trò Quang Trung – Nguyễn Huệ.); Bài 2: Bài 1–7: Đặc điểm vị trí lãnh thổ, địa hình đồi núi, khí hậu nhiệt đới ẩm gió mùa và hệ thống sông ngòi — Chương *Địa lí 8 – Chương 1–2: Vị trí địa lí, Địa hình, Khoáng sản và Khí hậu – Thủy văn Việt Nam* (YCCĐ: Trình bày được tính chất nhiệt đới ẩm gió mùa của khí hậu và đặc điểm sông ngòi Việt Nam.); Bài 1: Bài 9–18: Cuộc kháng chiến chống Pháp xâm lược, phong trào Cần vương và xu hướng cứu nước đầu thế kỉ XX — Chương *Lịch sử 8 – Chương 4–5: Chiến tranh thế giới thứ nhất, Cách mạng tháng Mười Nga và Việt Nam 1858–1918* (YCCĐ: So sánh được chủ trương cứu nước của các sĩ phu yêu nước đầu thế kỉ XX.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử), `dia_li` (Địa lí) — Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` (ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào `resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`).
- **Ca ngoài phạm vi:** Kĩ năng đọc Atlat giấy có bản quyền hoặc vẽ biểu đồ tay cần đối chiếu bản in và giáo viên duyệt.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38803` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Khoa học tự nhiên (Bắt buộc)

- **Nguồn được phép dùng:** Khoa học tự nhiên 8 · Khoa học tự nhiên THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `95f97d1209f7`); Khoa học tự nhiên 8 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 19 bài, sha256 `12658e9516e2`); Khoa học tự nhiên 8 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 28 bài, sha256 `0ee3749df084`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Mol, tỉ khối chất khí và định luật bảo toàn khối lượng — Chương *Phản ứng hóa học và tính theo phương trình* (YCCĐ: Tính số mol, khối lượng chất tham gia – sản phẩm và hiệu suất phản ứng.); Bài 2: Thí nghiệm đo lực đẩy Archimedes và áp suất trên bề mặt — Chương *Khối lượng riêng, áp suất và lực đẩy Archimedes* (YCCĐ: Tính khối lượng riêng $D = m/V$, áp suất $p = F/S$ và lực đẩy $F_A = dV$.); Bài 1: Bài 1: Sử dụng một số hóa chất, thiết bị cơ bản trong phòng thí nghiệm — Chương *Chương I: Phản ứng hóa học* (YCCĐ: Sử dụng đúng dụng cụ đo và tuân thủ an toàn hóa chất.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `khtn` (Khoa học tự nhiên)
- **Ca ngoài phạm vi:** Thao tác thực hành phòng thí nghiệm (Lý–Hóa–Sinh) đánh giá trực tiếp ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38620` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Sản phẩm thiết kế kĩ thuật/lắp mạch thực hành đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Chấm thực thi trực tiếp mã chương trình/tệp bảng tính trên máy học sinh nằm ngoài đề in giấy.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể lực và kĩ thuật vận động.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 8; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành biểu diễn và sản phẩm tạo hình.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 8; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ và sản phẩm dự án.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 8; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung riêng từng tỉnh/thành phố; chỉ biên soạn khi giáo viên tải tài liệu địa phương hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc nguồn ngữ liệu tiếng dân tộc thiểu số được cấp phép tại địa phương.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngoại ngữ 2 nhà trường tổ chức (Pháp/Nhật/Đức/Trung/Hàn...) và học liệu giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 8: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
