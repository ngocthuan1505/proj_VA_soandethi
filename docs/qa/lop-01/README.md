# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 1 (Tiểu học)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018).
- **Mẫu số toàn lớp:** **9** môn học & hoạt động giáo dục (**2/9** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **4/9** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **3/9** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 1

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Tiếng Việt | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Việt 1 · Ngữ liệu Đọc viết Tiểu học · Tập 1, Tiếng Việt 1 · Kết nối tri thức với cuộc sống · Tập một, Tiếng Việt 1 · Kết nối tri thức với cuộc sống · Tập hai) | `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Toán 1 · Số học và Hình phẳng Tiểu học · Tập 1, Toán 1 · Kết nối tri thức với cuộc sống · Tập một, Toán 1 · Kết nối tri thức với cuộc sống · Tập hai) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Đạo đức | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 4 | Tự nhiên và Xã hội | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 5 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 6 | Nghệ thuật (Âm nhạc, Mĩ thuật) | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 7 | Hoạt động trải nghiệm | Bắt buộc (gồm GD địa phương) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 8 | Tiếng Anh (Ngoại ngữ 1 tự chọn) | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 9 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Tiếng Việt (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Việt 1 · Ngữ liệu Đọc viết Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `18f4f11ef2e5`); Tiếng Việt 1 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `e7ff42d7c5d2`); Tiếng Việt 1 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 2 bài, sha256 `e8d9c80b334f`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Khu vườn nhỏ bên hiên lớp — Chương *Đọc hiểu câu và đoạn ngắn* (YCCĐ: Đọc trơn đoạn văn ngắn, tìm đúng chi tiết về sự vật trong đoạn.); Bài 2: Từ chỉ sự vật xung quanh và câu giới thiệu — Chương *Từ ngữ và câu kể đơn giản* (YCCĐ: Nhận biết từ chỉ đồ vật, cây cối và đặt câu theo mẫu Ai là gì.); Bài 1: Bài 1–10: Các chữ cái và thanh điệu cơ bản — Chương *Phần 1: Làm quen âm chữ và dấu thanh* (YCCĐ: Đọc đúng âm, tiếng và từ ngữ chứa các chữ cái, dấu thanh đã học.; Viết đúng cỡ chữ và khoảng cách chữ cái trên vở ô li.).
- **Cấu trúc đề & thang điểm:** Đọc hiểu (6,0đ) + Viết/Tập làm văn (4,0đ); thang điểm 10,00 bước 0,25 (đánh giá định kì theo Thông tư 27/2020/TT-BGDĐT).
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung)), `ngu_van` (Ngữ văn) — Tiểu học `resolve_subject_key('Tiếng Việt')` dùng khung `chung` (Phổ thông chung), đối chiếu bổ sung rubric `ngu_van` cho Đọc hiểu & Viết.
- **Ca ngoài phạm vi:** Không chấm tự động kĩ năng đọc thành tiếng và luyện viết chữ đẹp trên giấy.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 1: `2/9` môn có nguồn trong kho (tổng `9` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38536` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76297` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 1 · Số học và Hình phẳng Tiểu học · Tập 1 (`license_status=allowed`, 2 bài, sha256 `f2efa33b3a95`); Toán 1 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 5 bài, sha256 `3ac135f9a227`); Toán 1 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 4 bài, sha256 `918a738b1ed7`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Phép cộng và phép trừ không nhớ trong phạm vi 100 — Chương *Các số và phép tính trong phạm vi 100* (YCCĐ: Thực hiện được phép cộng, phép trừ số có hai chữ số không nhớ.); Bài 2: Nhận biết hình vuông, hình tròn, hình tam giác và đo xăng-ti-mét — Chương *Hình học trực quan và đo độ dài* (YCCĐ: Nhận dạng hình phẳng cơ bản và đọc số đo độ dài theo đơn vị cm.); Bài 1: Bài 1: Các số 0, 1, 2, 3, 4, 5 — Chương *Chủ đề 1: Các số từ 0 đến 10* (YCCĐ: Đếm, đọc, viết được các số từ 0 đến 5.; Nhận biết được số lượng nhóm đồ vật trong phạm vi 5.).
- **Cấu trúc đề & thang điểm:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Không thay thế thao tác trực quan bằng bộ đồ dùng học toán trên lớp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 1: `2/9` môn có nguồn trong kho (tổng `9` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38482` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Đạo đức (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Đánh giá hành vi/thái độ thực tế ngoài phiếu tình huống nằm ngoài phạm vi đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 1: `2/9` môn có nguồn trong kho, `4/9` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tự nhiên và Xã hội (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Hoạt động quan sát ngoài trời và sản phẩm học tập thực hành đánh giá bằng nhận xét.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 1: `2/9` môn có nguồn trong kho, `4/9` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: môn đánh giá bằng nhận xét vận động/thực hành.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/9` của lớp 1; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nghệ thuật (Âm nhạc, Mĩ thuật) (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua biểu diễn, sản phẩm mĩ thuật và nhận xét.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/9` của lớp 1; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Hoạt động trải nghiệm (Bắt buộc (gồm GD địa phương))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua sản phẩm trải nghiệm và hồ sơ tham gia.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `3/9` của lớp 1; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1 tự chọn) (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Kĩ năng nghe–nói tương tác cần file âm thanh và giáo viên chấm trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 1: `2/9` môn có nguồn trong kho, `4/9` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngôn ngữ và học liệu địa phương do sở/trường cung cấp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 1: `2/9` môn có nguồn trong kho, `4/9` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
