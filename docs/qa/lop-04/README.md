# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 4 (Tiểu học)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **11** môn học & hoạt động giáo dục (**4/11** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **4/11** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/11** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 4

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Tiếng Việt | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Việt 4 · Ngữ liệu Đọc hiểu Tiểu học · Tập 1, Tiếng Việt 4 · Kết nối tri thức với cuộc sống · Tập một, Tiếng Việt 4 · Kết nối tri thức với cuộc sống · Tập hai) | `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Toán 4 · Phân số và Hình học Tiểu học · Tập 1, Toán 4 · Kết nối tri thức với cuộc sống · Tập một, Toán 4 · Kết nối tri thức với cuộc sống · Tập hai) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Tiếng Anh 4 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 4 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Đạo đức | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Lịch sử và Địa lí | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Lịch sử và Địa lí 4 · Kết nối tri thức với cuộc sống · Tập một, Lịch sử và Địa lí 4 · Kết nối tri thức với cuộc sống · Tập hai) | `lich_su` (Lịch sử), `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 6 | Khoa học | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 7 | Tin học và Công nghệ | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 8 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 9 | Nghệ thuật (Âm nhạc, Mĩ thuật) | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 10 | Hoạt động trải nghiệm | Bắt buộc (gồm GD địa phương) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 11 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Tiếng Việt (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Việt 4 · Ngữ liệu Đọc hiểu Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `69a5afe34e5b`); Tiếng Việt 4 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `4cac54c07800`); Tiếng Việt 4 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `cce5f09e7c55`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Giỏ tre đan của làng nghề ven đê — Chương *Đọc hiểu văn bản tự sự – miêu tả* (YCCĐ: Tìm ý chính của từng đoạn và hiểu vẻ đẹp của lao động thủ công.); Bài 2: Chủ ngữ, vị ngữ, trạng ngữ và nhân hóa trong câu văn — Chương *Cấu tạo câu và biện pháp nhân hóa* (YCCĐ: Xác định thành phần chính, trạng ngữ của câu và tác dụng của nhân hóa.); Bài 1: Bài 1: Danh từ, động từ, tính từ và nhân hóa — Chương *Chủ điểm: Mỗi người một vẻ* (YCCĐ: Phân biệt được danh từ, động từ, tính từ trong câu văn.; Viết được bài văn kể lại câu chuyện đã đọc, đã nghe có bố cục ba phần.).
- **Cấu trúc đề & thang điểm:** Đọc hiểu (6,0đ) + Viết/Tập làm văn (4,0đ); thang điểm 10,00 bước 0,25 (đánh giá định kì theo Thông tư 27/2020/TT-BGDĐT).
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) — Tiểu học `resolve_subject_key('Tiếng Việt')` dùng khung `chung` (Phổ thông chung), đối chiếu bổ sung rubric `ngu_van` cho Đọc hiểu & Viết.
- **Ca ngoài phạm vi:** Không chấm tự động kĩ năng đọc thành tiếng; bài viết sáng tạo cần giáo viên rà barem.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38552` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76272` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 4 · Phân số và Hình học Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `387399d9e3c3`); Toán 4 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `e72fa202a3ac`); Toán 4 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `e7ab089d2b52`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Rút gọn phân số, quy đồng mẫu số và cộng trừ phân số — Chương *Phân số và các phép tính phân số* (YCCĐ: Rút gọn được phân số tối giản và cộng, trừ hai phân số khác mẫu số.); Bài 2: Trung bình cộng, bảng số liệu và góc nhọn, góc tù, góc bẹt — Chương *Số trung bình cộng và hình học phẳng* (YCCĐ: Tính số trung bình cộng từ bảng số liệu và phân loại các góc.); Bài 1: Bài 8: Góc nhọn, góc tù, góc bẹt và đo góc bằng thước đo góc — Chương *Chủ đề 2: Góc và đơn vị đo góc* (YCCĐ: Nhận biết và đo được số đo các loại góc cơ bản.; Nhận biết được hai đường thẳng vuông góc, hai đường thẳng song song.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Không thay thế kiểm tra vẽ hình thủ công trên giấy kẻ ô của học sinh.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38492` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 4 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `18dcce5534f0`); Tiếng Anh 4 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `c9d23daf7636`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Countries, telling time, days of the week, months and abilities — Chương *Unit 1–5: All about me, Time and daily routines, My week, My birthday party, Things we can do* (YCCĐ: Tell the time and describe daily routines and weekly timetables.; Use 'can / can't' to ask and answer about abilities.); Bài 2: School facilities, subjects, sports and past simple 'were' — Chương *Unit 6–10: Our school facilities, Our timetables, My favourite subjects, Our sports day, Our summer holidays* (YCCĐ: Explain reasons for favourite subjects and use 'Were you at...?' accurately.); Bài 1: Addresses, jobs, describing appearance and weekend routines — Chương *Unit 11–15: My home, Jobs, Appearance, Daily activities, My family's weekends* (YCCĐ: Describe appearance with 'What does he/she look like?' and weekend habits.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Kĩ năng nghe–nói yêu cầu nguồn âm thanh riêng và giáo viên chấm vấn đáp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38706` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Đạo đức (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Lịch sử và Địa lí (Bắt buộc)

- **Nguồn được phép dùng:** Lịch sử và Địa lí 4 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `ea48f73311c0`); Lịch sử và Địa lí 4 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 1 bài, sha256 `8d611363b194`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–8: Bản đồ, thiên nhiên, dân cư và Đền Hùng – lễ giỗ Tổ Hùng Vương — Chương *Chủ đề 1–2: Làm quen phương tiện học tập và Địa phương em – Trung du, miền núi Bắc Bộ* (YCCĐ: Sử dụng được bản đồ xác định vị trí địa lí và nêu nét văn hóa tiêu biểu vùng Bắc Bộ.); Bài 2: Bài 10–14: Thiên nhiên, Thăng Long – Hà Nội và Văn Miếu – Quốc Tử Giám — Chương *Chủ đề 3: Đồng bằng Bắc Bộ* (YCCĐ: Trình bày được đặc điểm tự nhiên Đồng bằng Bắc Bộ và giá trị di tích lịch sử Hà Nội.); Bài 1: Bài 15–28: Cố đô Huế, phố cổ Hội An, không gian văn hóa Cồng chiêng và Địa đạo Củ Chi — Chương *Chủ đề 4–6: Duyên hải miền Trung, Tây Nguyên và Nam Bộ* (YCCĐ: Mô tả được nét đặc trưng tự nhiên, dân cư và di sản văn hóa tiêu biểu ba vùng miền.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử), `dia_li` (Địa lí) — Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` (ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào `resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`).
- **Ca ngoài phạm vi:** Bài thực hành chỉ lược đồ/bản đồ treo tường cần giáo viên kiểm trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho (tổng `11` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38656` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Khoa học (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Thí nghiệm thực hành và dự án STEM đánh giá qua quan sát/sản phẩm.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học và Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phần thực hành máy tính và lắp ghép kĩ thuật đánh giá trên sản phẩm thực tế.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: môn thực hành vận động.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/11` của lớp 4; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: môn năng khiếu/sản phẩm nghệ thuật.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/11` của lớp 4; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm (Bắt buộc (gồm GD địa phương))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua sản phẩm và quá trình trải nghiệm.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/11` của lớp 4; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Cần nguồn học liệu địa phương có phép do nhà trường tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 4: `4/11` môn có nguồn trong kho, `4/11` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
