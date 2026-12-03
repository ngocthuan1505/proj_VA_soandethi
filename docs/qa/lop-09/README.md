# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 9 (THCS)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **15** môn học & hoạt động giáo dục (**7/15** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **5/15** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/15** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 9

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Ngữ văn 9 · Ngữ liệu Đọc hiểu THCS · Tập 1, Ngữ văn 9 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 9 · Kết nối tri thức với cuộc sống · Tập hai + `SC-03.json`) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (5 bộ: Toán 9 · Đại số THCS · Tập 1, Toán 9 · Đại số THCS · Tập 2, Toán 9 · Hình học THCS · Tập 1, Toán 9 · Kết nối tri thức với cuộc sống · Tập một, Toán 9 · Kết nối tri thức với cuộc sống · Tập hai + `SC-01.json`, `SC-02.json`) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Anh 9 · Ngữ liệu Tiếng Anh THCS · Tập 1, Tiếng Anh 9 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 9 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Giáo dục công dân | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Lịch sử và Địa lí | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Lịch sử và Địa lí 9 · Lịch sử và Địa lí THCS · Tập 1, Lịch sử và Địa lí 9 · Kết nối tri thức với cuộc sống · Tập một, Lịch sử và Địa lí 9 · Kết nối tri thức với cuộc sống · Tập hai + `SC-08.json`) | `lich_su` (Lịch sử), `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 6 | Khoa học tự nhiên | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Khoa học tự nhiên 9 · Thực hành Khoa học tự nhiên THCS · Tập 1, Khoa học tự nhiên 9 · Quang học và Di truyền THCS · Tập 2, Khoa học tự nhiên 9 · Kết nối tri thức với cuộc sống · Tập một, Khoa học tự nhiên 9 · Kết nối tri thức với cuộc sống · Tập hai + `SC-07.json`) | `khtn` (Khoa học tự nhiên) | Chờ giáo viên thật thẩm định |
| 7 | Công nghệ | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 8 | Tin học | Bắt buộc | Áp dụng — Có nguồn (1 bộ: Tin học 9 · Thuật toán và Bảng tính THCS · Tập 1) | `tin_hoc` (Tin học) | Chờ giáo viên thật thẩm định |
| 9 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 10 | Nghệ thuật (Âm nhạc, Mĩ thuật) | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 11 | Hoạt động trải nghiệm, hướng nghiệp | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 12 | Nội dung giáo dục của địa phương | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 13 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 14 | Ngoại ngữ 2 | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 15 | Vật lí (phân môn bổ sung trong kho) | Bổ sung trong kho (ôn phân môn KHTN/chuyên) | Áp dụng — Có nguồn (1 bộ: Vật lí 9 · Điện từ và Năng lượng THCS · Tập 1) | `vat_li` (Vật lí) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Ngữ văn (Bắt buộc)

- **Nguồn được phép dùng:** Ngữ văn 9 · Ngữ liệu Đọc hiểu THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `1844871b44c7`); Ngữ văn 9 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `32331876f99a`); Ngữ văn 9 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `d3410555a910`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-03.json`):** Đề kiểm tra cuối học kì II — Ngữ văn 9 (GDPT 2018) (7 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=39413 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Chiếc đèn dầu và cuốn sổ tay trạm khí tượng — Chương *Đọc hiểu văn bản tự sự* (YCCĐ: Đọc hiểu chi tiết tiêu biểu, biện pháp tu từ và thông điệp.); Bài 2: Ngữ liệu: Giá trị của việc tự kiểm chứng thông tin — Chương *Đọc hiểu văn bản nghị luận* (YCCĐ: Nhận diện luận điểm, lí lẽ, bằng chứng và viết đoạn nghị luận ngắn.); Bài 1: Đọc hiểu truyện truyền kì và viết bài văn nghị luận về một vấn đề cần giải quyết — Chương *Bài 1: Thế giới kì ảo* (YCCĐ: Phân tích được vai trò của yếu tố kì ảo và thông điệp trong truyện truyền kì.; Viết được bài văn nghị luận đề xuất giải pháp khả thi cho một vấn đề đời sống.).
- **Cấu trúc đề & thang điểm:** Phần I Đọc hiểu ngữ liệu ngoài SGK/tự biên soạn (4,0–6,0đ) + Phần II Viết nghị luận/tự luận mở có barem linh hoạt (4,0–6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Không lấy nguyên văn tác phẩm bản quyền ngoài SGK khi chưa có phép; bài viết mở cần giáo viên thẩm định barem.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38556` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76337` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 9 · Đại số THCS · Tập 1 (`license_status=allowed`, 4 bài, sha256 `97ac819c4aec`); Toán 9 · Đại số THCS · Tập 2 (`license_status=allowed`, 2 bài, sha256 `c6b8d81b5178`); Toán 9 · Hình học THCS · Tập 1 (`license_status=allowed`, 3 bài, sha256 `948ed2a39faa`); Toán 9 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 5 bài, sha256 `39e24f9a5a95`); Toán 9 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 7 bài, sha256 `6a846d31fd4e`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-01.json`):** Đề kiểm tra cuối học kì I — Toán 9 (CV 7991) (22 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=84482 B, rò lời giải=0).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-02.json`):** Đề thi thử tuyển sinh vào lớp 10 THPT — Môn Toán (5 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=88790 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Phương trình bậc nhất hai ẩn — Chương *Phương trình và hệ phương trình* (YCCĐ: Nhận ra nghiệm dưới dạng một cặp số và kiểm tra bằng phép thế.); Bài 2: Giải hệ bằng phép thế — Chương *Phương trình và hệ phương trình* (YCCĐ: Biểu diễn một ẩn theo ẩn còn lại, giải hệ rồi thử lại.); Bài 3: Lập hệ từ bài toán thực tế — Chương *Phương trình và hệ phương trình* (YCCĐ: Đặt hai ẩn, chọn điều kiện và giải thích kết quả theo ngữ cảnh.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Hình vẽ chứng minh hình học phức tạp cần giáo viên rà hình trực quan trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38424` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 9 · Ngữ liệu Tiếng Anh THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `2d3c98a318cb`); Tiếng Anh 9 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `01871f596a52`); Tiếng Anh 9 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `08f06d829ad4`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: School Rooftop Herb Garden — Chương *Reading Comprehension* (YCCĐ: Đọc hiểu ý chính, chi tiết cụ thể và từ vựng theo ngữ cảnh.); Bài 2: Conditionals, Relative Clauses and Collocations — Chương *Grammar and Vocabulary* (YCCĐ: Phân biệt câu điều kiện loại 1–2, mệnh đề quan hệ và cụm động từ.); Bài 1: Question words before to-infinitives, phrasal verbs, double comparatives and modal verbs in first conditional — Chương *Unit 1–3: Local Community, City Life, Healthy Living for Teens* (YCCĐ: Use 'question word + to-V', double comparatives ('the more..., the more...') and phrasal verbs.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file audio bản quyền và chấm vấn đáp riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38660` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục công dân (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá rèn luyện đạo đức/hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho, `5/15` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Lịch sử và Địa lí (Bắt buộc)

- **Nguồn được phép dùng:** Lịch sử và Địa lí 9 · Lịch sử và Địa lí THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `399ee2b6c40b`); Lịch sử và Địa lí 9 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `d4e80d628e44`); Lịch sử và Địa lí 9 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `d5ac358b79cc`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-08.json`):** Đề kiểm tra cuối học kì I — Lịch sử và Địa lí 9 (24 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=56954 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Công cuộc Đổi mới từ năm 1986 và tiến trình hội nhập quốc tế — Chương *Lịch sử Việt Nam hiện đại* (YCCĐ: Trình bày nội dung cơ bản và thành tựu của đường lối Đổi mới đất nước.); Bài 2: Cơ cấu kinh tế vùng và phát triển bền vững đồng bằng ven biển — Chương *Địa lí các vùng kinh tế Việt Nam* (YCCĐ: Phân tích bảng cơ cấu GDP và giải pháp thích ứng biến đổi khí hậu.); Bài 1: Bài 1–10: Chiến tranh thế giới thứ hai, Đảng Cộng sản Việt Nam ra đời năm 1930 và Cách mạng tháng Tám 1945 — Chương *Lịch sử 9 – Chương 1–3: Thế giới 1918–1945 và Việt Nam 1918–1945* (YCCĐ: Đánh giá được vai trò lãnh đạo của Đảng và Nguyễn Ái Quốc trong thắng lợi Cách mạng tháng Tám 1945.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử), `dia_li` (Địa lí) — Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` (ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào `resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`).
- **Ca ngoài phạm vi:** Kĩ năng đọc Atlat giấy có bản quyền hoặc vẽ biểu đồ tay cần đối chiếu bản in và giáo viên duyệt.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38655` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Khoa học tự nhiên (Bắt buộc)

- **Nguồn được phép dùng:** Khoa học tự nhiên 9 · Thực hành Khoa học tự nhiên THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `f9c83012abd9`); Khoa học tự nhiên 9 · Quang học và Di truyền THCS · Tập 2 (`license_status=allowed`, 2 bài, sha256 `fcff393bc43e`); Khoa học tự nhiên 9 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `8fa004a2e415`); Khoa học tự nhiên 9 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `fa52bf617606`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-07.json`):** Đề kiểm tra cuối năm — Khoa học tự nhiên 9 (Liên môn Lý–Hóa–Sinh) (26 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=42393 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Thí nghiệm kiểm chứng định luật Ôm với bảng đo — Chương *Điện học thực nghiệm* (YCCĐ: Đọc bảng số liệu U – I và tính điện trở, công suất tỏa nhiệt.); Bài 2: Thực hành phản ứng trung hòa và tính nồng độ — Chương *Chất và sự biến đổi chất* (YCCĐ: Viết phương trình hóa học dạng $\ce{...}$ và tính nồng độ mol.); Bài 1: Khúc xạ ánh sáng, thấu kính hội tụ và định luật bảo toàn cơ năng — Chương *Ánh sáng và năng lượng cơ học* (YCCĐ: Tính tiêu cự, vị trí ảnh qua thấu kính hội tụ và động năng, thế năng.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `khtn` (Khoa học tự nhiên)
- **Ca ngoài phạm vi:** Thao tác thực hành phòng thí nghiệm (Lý–Hóa–Sinh) đánh giá trực tiếp ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38573` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Sản phẩm thiết kế kĩ thuật/lắp mạch thực hành đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho, `5/15` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Bắt buộc)

- **Nguồn được phép dùng:** Tin học 9 · Thuật toán và Bảng tính THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `ab11f81db030`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Sơ đồ khối thuật toán, cấu trúc rẽ nhánh và cấu trúc lặp — Chương *Giải quyết vấn đề với máy tính* (YCCĐ: Mô tả thuật toán bằng sơ đồ khối/mã giả và theo dõi bảng giá trị biến.); Bài 2: Hàm điều kiện IF, hàm thống kê COUNTIF, SUMIF và biểu đồ — Chương *Bảng tính điện tử và trực quan hóa dữ liệu* (YCCĐ: Viết đúng công thức bảng tính có địa chỉ tương đối, tuyệt đối và thống kê.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Chấm thực thi trực tiếp mã chương trình/tệp bảng tính trên máy học sinh nằm ngoài đề in giấy.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38501` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể lực và kĩ thuật vận động.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/15` của lớp 9; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành biểu diễn và sản phẩm tạo hình.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/15` của lớp 9; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ và sản phẩm dự án.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/15` của lớp 9; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung riêng từng tỉnh/thành phố; chỉ biên soạn khi giáo viên tải tài liệu địa phương hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho, `5/15` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc nguồn ngữ liệu tiếng dân tộc thiểu số được cấp phép tại địa phương.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho, `5/15` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngoại ngữ 2 nhà trường tổ chức (Pháp/Nhật/Đức/Trung/Hàn...) và học liệu giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho, `5/15` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Vật lí (phân môn bổ sung trong kho) (Bổ sung trong kho (ôn phân môn KHTN/chuyên))

- **Nguồn được phép dùng:** Vật lí 9 · Điện từ và Năng lượng THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `3a2c0f797e5f`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Đoạn mạch nối tiếp, song song và điện năng tiêu thụ — Chương *Điện học và công suất điện* (YCCĐ: Tính điện trở tương đương, công suất định mức và điện năng tiêu thụ.); Bài 2: Máy biến thế và giảm hao phí trên đường dây truyền tải — Chương *Cảm ứng điện từ và truyền tải điện năng* (YCCĐ: Vận dụng tỉ số máy biến thế và công thức công suất hao phí tỏa nhiệt.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `vat_li` (Vật lí)
- **Ca ngoài phạm vi:** Trong GDPT 2018 lớp 9 là phân môn thuộc KHTN; nguồn riêng trong kho dùng ôn chuyên đề/tuyển sinh chuyên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 9: `7/15` môn có nguồn trong kho (tổng `15` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38477` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**
