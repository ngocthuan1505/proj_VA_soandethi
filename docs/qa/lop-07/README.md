# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 7 (THCS)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **14** môn học & hoạt động giáo dục (**5/14** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **6/14** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/14** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 7

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Ngữ văn 7 · Ngữ liệu Đọc hiểu THCS · Tập 1, Ngữ văn 7 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 7 · Kết nối tri thức với cuộc sống · Tập hai) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Toán 7 · Số hữu tỉ và Hình học phẳng THCS · Tập 1, Toán 7 · Kết nối tri thức với cuộc sống · Tập một, Toán 7 · Kết nối tri thức với cuộc sống · Tập hai) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Anh 7 · Ngữ liệu Tiếng Anh THCS · Tập 1, Tiếng Anh 7 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 7 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Giáo dục công dân | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Lịch sử và Địa lí | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Lịch sử và Địa lí 7 · Kết nối tri thức với cuộc sống · Tập một, Lịch sử và Địa lí 7 · Kết nối tri thức với cuộc sống · Tập hai) | `lich_su` (Lịch sử), `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 6 | Khoa học tự nhiên | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Khoa học tự nhiên 7 · Khoa học tự nhiên THCS · Tập 1, Khoa học tự nhiên 7 · Kết nối tri thức với cuộc sống · Tập một, Khoa học tự nhiên 7 · Kết nối tri thức với cuộc sống · Tập hai) | `khtn` (Khoa học tự nhiên) | Chờ giáo viên thật thẩm định |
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

- **Nguồn được phép dùng:** Ngữ văn 7 · Ngữ liệu Đọc hiểu THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `b307c2e0a6ba`); Ngữ văn 7 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `004a18bf0dfc`); Ngữ văn 7 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `7f91c52307d2`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Mùi khói bếp chiều đông ở bản cao — Chương *Đọc hiểu tản văn và tùy bút* (YCCĐ: Phân tích chất trữ tình, cái tôi tác giả và ngôn ngữ giàu hình ảnh.); Bài 2: Ngữ liệu: Thói quen ghi chép sổ tay và mở rộng thành phần câu bằng cụm từ — Chương *Đọc hiểu nghị luận và tiếng Việt* (YCCĐ: Nhận biết ý kiến, lí lẽ, bằng chứng và tác dụng của việc mở rộng câu.); Bài 1: Đọc hiểu truyện hiện đại, mở rộng trạng ngữ và tóm tắt văn bản — Chương *Bài 1: Bầu trời tuổi thơ* (YCCĐ: Nhận biết được đề tài, chi tiết tiêu biểu và tính cách nhân vật.; Tóm tắt được văn bản tự sự theo các mức độ dài ngắn khác nhau.).
- **Cấu trúc đề & thang điểm:** Phần I Đọc hiểu ngữ liệu ngoài SGK/tự biên soạn (4,0–6,0đ) + Phần II Viết nghị luận/tự luận mở có barem linh hoạt (4,0–6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Không lấy nguyên văn tác phẩm bản quyền ngoài SGK khi chưa có phép; bài viết mở cần giáo viên thẩm định barem.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38587` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76735` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 7 · Số hữu tỉ và Hình học phẳng THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `36ba89c63b60`); Toán 7 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `b4039d3ef546`); Toán 7 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `cbed1cb8f294`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Tính chất dãy tỉ số bằng nhau và bài toán chia tỉ lệ — Chương *Số hữu tỉ và tỉ lệ thức* (YCCĐ: Áp dụng tính chất dãy tỉ số bằng nhau để giải bài toán thực tế.); Bài 2: Tổng ba góc của tam giác và các trường hợp bằng nhau — Chương *Tam giác và các đường đồng quy* (YCCĐ: Chứng minh hai tam giác bằng nhau và tính chất đường trung trực, phân giác.); Bài 1: Bài 3: Lũy thừa với số mũ tự nhiên của một số hữu tỉ — Chương *Chương I: Số hữu tỉ* (YCCĐ: Thực hiện thành thạo phép tính lũy thừa và thứ tự phép tính trên $\mathbb{Q}$.; Vận dụng quy tắc chuyển vế tìm số hữu tỉ chưa biết.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Hình vẽ chứng minh hình học phức tạp cần giáo viên rà hình trực quan trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38498` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 7 · Ngữ liệu Tiếng Anh THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `f9bbb9a99562`); Tiếng Anh 7 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `ea99506bbd36`); Tiếng Anh 7 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `f3353ff2266c`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Community Book-Sharing Cabinets — Chương *Reading Comprehension* (YCCĐ: Đọc hiểu hoạt động cộng đồng và xác định thông tin đúng/sai trong bài.); Bài 2: Past Simple, Comparisons and Quantifiers — Chương *Grammar and Vocabulary* (YCCĐ: Sử dụng thì quá khứ đơn, cấu trúc so sánh bằng và lượng từ.); Bài 1: Verbs of liking + V-ing, simple sentences and past simple — Chương *Unit 1–3: Hobbies, Healthy Living, Community Service* (YCCĐ: Use verbs of liking + V-ing and past simple to recount volunteer work.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file audio bản quyền và chấm vấn đáp riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38620` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục công dân (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá rèn luyện đạo đức/hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Lịch sử và Địa lí (Bắt buộc)

- **Nguồn được phép dùng:** Lịch sử và Địa lí 7 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `eecc0d470b51`); Lịch sử và Địa lí 7 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `18b4ca5bc487`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–9: Phát kiến địa lí, văn hóa Phục hưng và các triều đại phong kiến phương Đông — Chương *Lịch sử 7 – Chương 1–3: Tây Âu, Trung Quốc, Ấn Độ và Đông Nam Á thời phong kiến* (YCCĐ: Trình bày được nguyên nhân, hệ quả các cuộc phát kiến địa lí và thành tựu Văn hóa Phục hưng.); Bài 2: Bài 1–8: Vị trí địa lí, thiên nhiên, dân cư, kinh tế châu Âu và châu Á — Chương *Địa lí 7 – Chương 1–2: Châu Âu và Châu Á* (YCCĐ: Phân tích được mối liên hệ giữa vị trí địa lí, khí hậu và phân bố dân cư châu Âu, châu Á.); Bài 1: Bài 10–18: Kháng chiến chống Tống, Mông – Nguyên, khởi nghĩa Lam Sơn và bộ luật Hồng Đức — Chương *Lịch sử 7 – Chương 4–5: Đất nước thời Ngô – Đinh – Tiền Lê – Lý – Trần – Hồ – Lê sơ* (YCCĐ: Đánh giá được vai trò các anh hùng dân tộc và thành tựu văn hóa Đại Việt thế kỉ X–XVI.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử), `dia_li` (Địa lí) — Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` (ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào `resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`).
- **Ca ngoài phạm vi:** Kĩ năng đọc Atlat giấy có bản quyền hoặc vẽ biểu đồ tay cần đối chiếu bản in và giáo viên duyệt.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38720` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Khoa học tự nhiên (Bắt buộc)

- **Nguồn được phép dùng:** Khoa học tự nhiên 7 · Khoa học tự nhiên THCS · Tập 1 (`license_status=allowed`, 2 bài, sha256 `42b1a6684f1d`); Khoa học tự nhiên 7 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `1e558bcb7af3`); Khoa học tự nhiên 7 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `936b2c1f05c7`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Cấu tạo nguyên tử, bảng tuần hoàn và đồ thị quãng đường – thời gian — Chương *Nguyên tử và tốc độ chuyển động* (YCCĐ: Xác định số proton, electron và tính tốc độ từ bảng quãng đường – thời gian.); Bài 2: Quang hợp, hô hấp tế bào và định luật phản xạ ánh sáng — Chương *Trao đổi chất ở sinh vật và quang – âm học* (YCCĐ: Viết sơ đồ quang hợp, hô hấp tế bào và tính góc phản xạ ánh sáng.); Bài 1: Bài 2–7: Nguyên tử, nguyên tố hóa học, liên kết ion, cộng hóa trị và hóa trị — Chương *Chương I–II: Nguyên tử, Bảng tuần hoàn và Phân tử – Liên kết hóa học* (YCCĐ: Xác định được khối lượng nguyên tử, phân tử và lập công thức hóa học đúng quy tắc hóa trị.).
- **Cấu trúc đề & thang điểm:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `khtn` (Khoa học tự nhiên)
- **Ca ngoài phạm vi:** Thao tác thực hành phòng thí nghiệm (Lý–Hóa–Sinh) đánh giá trực tiếp ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho (tổng `14` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38577` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Sản phẩm thiết kế kĩ thuật/lắp mạch thực hành đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Chấm thực thi trực tiếp mã chương trình/tệp bảng tính trên máy học sinh nằm ngoài đề in giấy.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể lực và kĩ thuật vận động.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 7; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành biểu diễn và sản phẩm tạo hình.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 7; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ và sản phẩm dự án.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/14` của lớp 7; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung riêng từng tỉnh/thành phố; chỉ biên soạn khi giáo viên tải tài liệu địa phương hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc nguồn ngữ liệu tiếng dân tộc thiểu số được cấp phép tại địa phương.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngoại ngữ 2 nhà trường tổ chức (Pháp/Nhật/Đức/Trung/Hàn...) và học liệu giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 7: `5/14` môn có nguồn trong kho, `6/14` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
