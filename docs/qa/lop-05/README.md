# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 5 (Tiểu học)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **11** môn học & hoạt động giáo dục (**4/11** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **4/11** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/11** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 5

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Tiếng Việt | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Việt 5 · Ngữ liệu Đọc hiểu Tiểu học · Tập 1, Tiếng Việt 5 · Kết nối tri thức với cuộc sống · Tập một, Tiếng Việt 5 · Kết nối tri thức với cuộc sống · Tập hai) | `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Toán 5 · Số và đo lường · Tập 1, Toán 5 · Hình học và Chuyển động đều · Tập 2, Toán 5 · Kết nối tri thức với cuộc sống · Tập một, Toán 5 · Kết nối tri thức với cuộc sống · Tập hai + `SC-10.json`) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Tiếng Anh 5 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 5 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Đạo đức | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Lịch sử và Địa lí | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Lịch sử và Địa lí 5 · Kết nối tri thức với cuộc sống · Tập một, Lịch sử và Địa lí 5 · Kết nối tri thức với cuộc sống · Tập hai) | `lich_su` (Lịch sử), `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 6 | Khoa học | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 7 | Tin học và Công nghệ | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 8 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 9 | Nghệ thuật (Âm nhạc, Mĩ thuật) | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 10 | Hoạt động trải nghiệm | Bắt buộc (gồm GD địa phương) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 11 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Tiếng Việt (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Việt 5 · Ngữ liệu Đọc hiểu Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `7785b994a139`); Tiếng Việt 5 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `2061850bc6c4`); Tiếng Việt 5 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `781fd24e9a9f`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Cây cầu gỗ qua suối đá — Chương *Đọc hiểu văn bản tự sự – biểu cảm* (YCCĐ: Phân tích ý nghĩa chi tiết và rút ra thông điệp về tinh thần vì cộng đồng.); Bài 2: Từ đồng nghĩa, từ đa nghĩa và liên kết câu bằng phép lặp, phép thế — Chương *Từ vựng và liên kết câu trong đoạn văn* (YCCĐ: Phân biệt nghĩa gốc với nghĩa chuyển; nhận diện phép liên kết câu.); Bài 1: Bài 1: Từ đồng nghĩa, từ đa nghĩa và viết bài văn tả phong cảnh — Chương *Chủ điểm: Thế giới tuổi thơ* (YCCĐ: Phân biệt được nghĩa gốc, nghĩa chuyển của từ đa nghĩa trong ngữ cảnh.; Viết được bài văn tả phong cảnh có cảm xúc và biện pháp tu từ.).
- **Cấu trúc đề & thang điểm:** Đọc hiểu (6,0đ) + Viết/Tập làm văn (4,0đ); thang điểm 10,00 bước 0,25 (đánh giá định kì theo Thông tư 27/2020/TT-BGDĐT).
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) — Tiểu học `resolve_subject_key('Tiếng Việt')` dùng khung `chung` (Phổ thông chung), đối chiếu bổ sung rubric `ngu_van` cho Đọc hiểu & Viết.
- **Ca ngoài phạm vi:** Không chấm tự động kĩ năng đọc thành tiếng; bài viết sáng tạo cần giáo viên rà barem.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38540` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76874` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 5 · Số và đo lường · Tập 1 (`license_status=allowed`, 1 bài, sha256 `a598922e4a5a`); Toán 5 · Hình học và Chuyển động đều · Tập 2 (`license_status=allowed`, 2 bài, sha256 `d503841a9bd1`); Toán 5 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 29 bài, sha256 `01e1930b8661`); Toán 5 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 30 bài, sha256 `d5011ea61db8`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-10.json`):** Đề kiểm tra cuối năm — Toán lớp 5 (Tiểu học) (10 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=48366 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: So sánh số thập phân — Chương *Số thập phân* (YCCĐ: So sánh từ phần nguyên tới từng hàng của phần thập phân.); Bài 1: Diện tích hình thang, hình tròn và thể tích hình hộp chữ nhật — Chương *Diện tích và thể tích hình khối* (YCCĐ: Tính đúng diện tích hình thang, hình tròn và thể tích hình hộp chữ nhật.); Bài 2: Quan hệ giữa vận tốc, quãng đường và thời gian — Chương *Số đo thời gian và chuyển động đều* (YCCĐ: Giải bài toán chuyển động đều một xe và hai xe đi ngược chiều.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Không thay thế kiểm tra vẽ hình thủ công trên giấy kẻ ô của học sinh.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38461` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 5 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `a1e881bac6c6`); Tiếng Anh 5 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `ccb958d6e877`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Personal profiles, homes, personality adjectives, free time and future jobs — Chương *Unit 1–5: All about me, Our homes, My foreign friends, Our free-time activities, My future job* (YCCĐ: Use adverbs of frequency and 'would like to be' in simple conversations.); Bài 2: Floor locations, possessions, past simple regular and irregular verbs — Chương *Unit 6–10: Our school rooms, Our favourite school activities, In our classroom, Our outdoor activities, Our school trip* (YCCĐ: Recount past events accurately using 'Did you...?' and past simple verbs.); Bài 1: Family trips, Tet plans with 'will', healthy habits and health advice — Chương *Unit 11–15: Family time, Our Tet holiday, Our special days, Staying healthy, Our health* (YCCĐ: Give simple health advice with 'should / shouldn't' and talk about future holiday plans.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Kĩ năng nghe–nói yêu cầu nguồn âm thanh riêng và giáo viên chấm vấn đáp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38751` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Đạo đức (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Lịch sử và Địa lí (Bắt buộc)

- **Nguồn được phép dùng:** Lịch sử và Địa lí 5 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `59c68c9cf3f1`); Lịch sử và Địa lí 5 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 1 bài, sha256 `fd3edba7b041`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–9: Vị trí địa lí, vùng biển đảo, Văn Lang – Âu Lạc, Phù Nam và Chăm-pa — Chương *Chủ đề 1–2: Đất nước và con người Việt Nam – Những quốc gia đầu tiên trên lãnh thổ* (YCCĐ: Xác định được vị trí địa lí Việt Nam, hai quần đảo Hoàng Sa, Trường Sa và nét chính Văn Lang – Âu Lạc.); Bài 2: Bài 10–14: Triều Lý, Triều Trần, khởi nghĩa Lam Sơn và Triều Hậu Lê — Chương *Chủ đề 3: Xây dựng và bảo vệ đất nước Việt Nam* (YCCĐ: Kể được những sự kiện và nhân vật lịch sử tiêu biểu thời Lý, Trần, Hậu Lê.); Bài 1: Bài 15–28: Cách mạng tháng Tám 1945, Chiến dịch Điện Biên Phủ, Đại thắng mùa Xuân 1975 và các châu lục — Chương *Chủ đề 3–6: Việt Nam hiện đại, Các nước láng giềng và Các châu lục trên thế giới* (YCCĐ: Nêu được ý nghĩa các mốc lịch sử 1945, 1954, 1975 và xác định các châu lục trên bản đồ thế giới.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử), `dia_li` (Địa lí) — Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` (ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào `resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`).
- **Ca ngoài phạm vi:** Bài thực hành chỉ lược đồ/bản đồ treo tường cần giáo viên kiểm trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38711` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Khoa học (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Thí nghiệm thực hành và dự án STEM đánh giá qua quan sát/sản phẩm.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học và Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phần thực hành máy tính và lắp ghép kĩ thuật đánh giá trên sản phẩm thực tế.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: môn thực hành vận động.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/11` của lớp 5; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: môn năng khiếu/sản phẩm nghệ thuật.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/11` của lớp 5; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm (Bắt buộc (gồm GD địa phương))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua sản phẩm và quá trình trải nghiệm.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/11` của lớp 5; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Cần nguồn học liệu địa phương có phép do nhà trường tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 5: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
