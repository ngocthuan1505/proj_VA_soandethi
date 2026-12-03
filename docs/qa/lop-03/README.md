# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 3 (Tiểu học)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **10** môn học & hoạt động giáo dục (**3/10** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **4/10** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/10** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 3

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Tiếng Việt | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Việt 3 · Ngữ liệu Đọc hiểu Tiểu học · Tập 1, Tiếng Việt 3 · Kết nối tri thức với cuộc sống · Tập một, Tiếng Việt 3 · Kết nối tri thức với cuộc sống · Tập hai) | `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Toán 3 · Số học và Chu vi diện tích Tiểu học · Tập 1, Toán 3 · Kết nối tri thức với cuộc sống · Tập một, Toán 3 · Kết nối tri thức với cuộc sống · Tập hai) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (2 bộ: Tiếng Anh 3 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 3 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Đạo đức | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Tự nhiên và Xã hội | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 6 | Tin học và Công nghệ | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 7 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 8 | Nghệ thuật (Âm nhạc, Mĩ thuật) | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 9 | Hoạt động trải nghiệm | Bắt buộc (gồm GD địa phương) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 10 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Tiếng Việt (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Việt 3 · Ngữ liệu Đọc hiểu Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `912214a93a6f`); Tiếng Việt 3 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `0f56894bcb91`); Tiếng Việt 3 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `939f65c33b7d`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Buổi sáng ở trạm gác rừng thông — Chương *Đọc hiểu văn bản miêu tả* (YCCĐ: Nhận biết hình ảnh miêu tả thiên nhiên và ý nghĩa công việc bảo vệ rừng.); Bài 2: Nhận diện hình ảnh so sánh và dấu câu trong đoạn văn — Chương *Câu khiến, câu cảm và biện pháp so sánh* (YCCĐ: Chỉ ra hai sự vật được so sánh và chuyển đổi câu kể thành câu cảm.); Bài 1: Bài 1: Đọc hiểu truyện thiếu nhi và biện pháp so sánh — Chương *Chủ điểm: Trải nghiệm và khám phá* (YCCĐ: Nhận biết được hình ảnh so sánh trong câu văn, câu thơ.; Viết được đoạn văn kể lại một hoạt động hoặc sự việc đã trải qua.).
- **Cấu trúc đề & thang điểm:** Đọc hiểu (6,0đ) + Viết/Tập làm văn (4,0đ); thang điểm 10,00 bước 0,25 (đánh giá định kì theo Thông tư 27/2020/TT-BGDĐT).
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) — Tiểu học `resolve_subject_key('Tiếng Việt')` dùng khung `chung` (Phổ thông chung), đối chiếu bổ sung rubric `ngu_van` cho Đọc hiểu & Viết.
- **Ca ngoài phạm vi:** Không chấm tự động kĩ năng đọc thành tiếng và chính tả nghe–viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho (tổng `10` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38562` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76253` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 3 · Số học và Chu vi diện tích Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `379a53e62b9d`); Toán 3 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `92ebd3248aa2`); Toán 3 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `96bff8d2a1cf`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Giá trị biểu thức có dấu ngoặc và phép chia có dư — Chương *Phép tính trong phạm vi 10.000* (YCCĐ: Tính đúng giá trị biểu thức số và kiểm tra số dư trong phép chia.); Bài 2: Chu vi và diện tích hình chữ nhật, hình vuông — Chương *Hình học và đo diện tích* (YCCĐ: Vận dụng công thức tính chu vi, diện tích hình chữ nhật và hình vuông.); Bài 1: Bài 8: Luyện tập bảng nhân 6, 7, 8, 9 — Chương *Chủ đề 2: Bảng nhân, bảng chia* (YCCĐ: Thuộc và vận dụng được bảng nhân, bảng chia 6, 7, 8, 9.; Giải được bài toán gấp một số lên nhiều lần và giảm một số đi nhiều lần.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Các bài thực hành đo đạc thực tế cần đánh giá trực tiếp trên lớp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho (tổng `10` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38496` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 3 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `16f36884fbaf`); Tiếng Anh 3 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `f0fe96a9e2b2`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Greetings, introductions, body parts and hobbies — Chương *Unit 1–5: Hello, Our names, Our friends, Our bodies, My hobbies* (YCCĐ: Greet and introduce oneself using 'What is your name?' and 'How old are you?'.; Identify basic body parts and express simple hobbies with 'I like...'.); Bài 2: School rooms, instructions, stationery, colours and games — Chương *Unit 6–10: Our school, Classroom instructions, My school things, Colours, Break time activities* (YCCĐ: Use 'Do you have...?' and 'What colour is it?' in simple classroom exchanges.); Bài 1: Family members, occupations, rooms and food — Chương *Unit 11–15: My family, Jobs, My house, My bedroom, At the dining table* (YCCĐ: Ask and answer about family jobs and rooms using 'There is / There are'.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Kĩ năng nghe (Listening) và nói (Speaking) cần tệp âm thanh/chấm vấn đáp riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho (tổng `10` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38704` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Đạo đức (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá hành vi/thói quen thực tế nằm ngoài phạm vi đề kiểm tra viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho, `4/10` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tự nhiên và Xã hội (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Bài thực hành quan sát tự nhiên đánh giá bằng nhận xét trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho, `4/10` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học và Công nghệ (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Thao tác thực hành trên máy tính và lắp ráp mô hình thủ công đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho, `4/10` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: môn thực hành vận động, đánh giá bằng nhận xét.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/10` của lớp 3; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng sản phẩm nghệ thuật và biểu diễn.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/10` của lớp 3; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm (Bắt buộc (gồm GD địa phương))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá quá trình tham gia và sản phẩm trải nghiệm.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/10` của lớp 3; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc tài liệu tiếng dân tộc thiểu số có phép do địa phương cung cấp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 3: `3/10` môn có nguồn trong kho, `4/10` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
