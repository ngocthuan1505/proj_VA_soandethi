# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 10 (THPT)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT và Thông tư 13/2022/TT-BGDĐT (đưa Lịch sử thành môn bắt buộc cấp THPT).
- **Mẫu số toàn lớp:** **19** môn học & hoạt động giáo dục (**9/19** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **6/19** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **4/19** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 10

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Ngữ văn 10 · Ngữ liệu Đọc hiểu THPT · Tập 1, Ngữ văn 10 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 10 · Kết nối tri thức với cuộc sống · Tập hai, Ngữ văn 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Toán 10 · Đại số và Hình học THPT · Tập 1, Toán 10 · Kết nối tri thức với cuộc sống · Tập một, Toán 10 · Kết nối tri thức với cuộc sống · Tập hai, Toán 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Anh 10 · Ngữ liệu Tiếng Anh THPT · Tập 1, Tiếng Anh 10 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 10 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Lịch sử | Bắt buộc (TT 13/2022/TT-BGDĐT) | Áp dụng — Có nguồn (1 bộ: Lịch sử 10 · Kết nối tri thức với cuộc sống · Tập một) | `lich_su` (Lịch sử) | Chờ giáo viên thật thẩm định |
| 5 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 6 | Giáo dục quốc phòng và an ninh | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 7 | Hoạt động trải nghiệm, hướng nghiệp | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 8 | Nội dung giáo dục của địa phương | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 9 | Địa lí | Lựa chọn (KHXH) | Áp dụng — Có nguồn (1 bộ: Địa lí 10 · Kết nối tri thức với cuộc sống · Tập một) | `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 10 | Giáo dục kinh tế và pháp luật | Lựa chọn (KHXH) | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 11 | Vật lí | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Vật lí 10 · Cơ học nhập môn · Tập 1, Vật lí 10 · Kết nối tri thức với cuộc sống · Tập một, Vật lí 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `vat_li` (Vật lí) | Chờ giáo viên thật thẩm định |
| 12 | Hóa học | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Hoá học 10 · Hóa học THPT Thực nghiệm · Tập 1, Hoá học 10 · Kết nối tri thức với cuộc sống · Tập một, Hoá học 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `hoa_hoc` (Hóa học) | Chờ giáo viên thật thẩm định |
| 13 | Sinh học | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Sinh học 10 · Sinh học tế bào THPT · Tập 1, Sinh học 10 · Kết nối tri thức với cuộc sống · Tập một, Sinh học 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `sinh_hoc` (Sinh học) | Chờ giáo viên thật thẩm định |
| 14 | Công nghệ | Lựa chọn (CN-NT) | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 15 | Tin học | Lựa chọn (CN-NT) | Áp dụng — Có nguồn (3 bộ: Tin học 10 · Khoa học máy tính và Python THPT · Tập 1, Tin học 10 · Kết nối tri thức với cuộc sống · Tập một, Tin học 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `tin_hoc` (Tin học) | Chờ giáo viên thật thẩm định |
| 16 | Âm nhạc | Lựa chọn (CN-NT) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 17 | Mĩ thuật | Lựa chọn (CN-NT) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 18 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 19 | Ngoại ngữ 2 | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Ngữ văn (Bắt buộc)

- **Nguồn được phép dùng:** Ngữ văn 10 · Ngữ liệu Đọc hiểu THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `40e14acac41e`); Ngữ văn 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `fb1fd8f0230f`); Ngữ văn 10 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `f593e7fe8f72`); Ngữ văn 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 2 bài, sha256 `79ee18e9dd97`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Giếng đá cổ dưới chân núi mờ sương — Chương *Đọc hiểu tự sự dân gian và sử thi* (YCCĐ: Phân tích không gian nghệ thuật, hình tượng nhân vật và biểu tượng cộng đồng.); Bài 2: Ngữ liệu: Bản lĩnh lắng nghe trong đối thoại học thuật — Chương *Đọc hiểu nghị luận xã hội THPT* (YCCĐ: Xác định luận đề, hệ thống luận điểm và thao tác lập luận bác bỏ, so sánh.); Bài 1: Đọc hiểu thần thoại, truyện ngắn và viết văn bản nghị luận phân tích tác phẩm truyện — Chương *Bài 1: Sức hấp dẫn của truyện kể* (YCCĐ: Phân tích được cốt truyện, nhân vật, ngôi kể và điểm nhìn trong văn bản truyện.; Viết được văn bản nghị luận phân tích, đánh giá chủ đề và nghệ thuật tác phẩm truyện.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT GDPT 2018: Đọc hiểu (4,0đ) + Viết đoạn/bài nghị luận mở có barem chấp nhận lập luận khác (6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Ngữ liệu đọc hiểu ngoài SGK cần đảm bảo bản quyền; bài nghị luận mở cần giáo viên rà barem chấp nhận lập luận khác.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38566` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76542` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 10 · Đại số và Hình học THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `a8d9dd66cd2a`); Toán 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 19 bài, sha256 `e26f296ac012`); Toán 10 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 13 bài, sha256 `88c2b3ce5fe0`); Toán 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 3 bài, sha256 `ef54eeae520a`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài toán tối ưu tuyến tính từ bảng nguyên liệu — Chương *Hệ bất phương trình bậc nhất hai ẩn* (YCCĐ: Biểu diễn miền nghiệm của hệ bất phương trình và tìm cực trị.); Bài 2: Tích vô hướng và khoảng cách từ điểm đến đường thẳng — Chương *Phương pháp tọa độ trong mặt phẳng* (YCCĐ: Tính tích vô hướng hai vectơ, kiểm tra vuông góc và khoảng cách.); Bài 1: Bài 1: Mệnh đề — Chương *Chương I: Mệnh đề và tập hợp* (YCCĐ: Thiết lập và phát biểu được các mệnh đề toán học, bao gồm mệnh đề phủ định, đảo, tương đương, điều kiện cần và đủ.; Xác định được tính đúng sai của một mệnh đề trong những trường hợp đơn giản.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Chứng minh hình học không gian phức tạp và đồ thị nâng cao cần giáo viên kiểm hình trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38477` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 10 · Ngữ liệu Tiếng Anh THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `2f1e81c146c4`); Tiếng Anh 10 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `0589f6fdba33`); Tiếng Anh 10 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `49d8c2efb3e6`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Solar-Powered Irrigation in Highland Farms — Chương *Reading Comprehension* (YCCĐ: Đọc hiểu văn bản công nghệ xanh, tìm từ đồng nghĩa và thông tin chi tiết.); Bài 2: Passive Voice, Defining Relative Clauses and Word Formation — Chương *Grammar and Vocabulary* (YCCĐ: Chuyển đổi câu bị động, dùng mệnh đề quan hệ xác định và hậu tố từ loại.); Bài 1: Present simple vs. present continuous, passive voice, will vs. be going to, compound sentences & to-infinitives — Chương *Unit 1–3: Family Life, Humans and the Environment, Music* (YCCĐ: Use passive voice, future forms and compound sentences accurately in academic topics.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file âm thanh hợp lệ và tổ chức thi nói riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38656` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Lịch sử (Bắt buộc (TT 13/2022/TT-BGDĐT))

- **Nguồn được phép dùng:** Lịch sử 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `17e51c71f14f`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–8: Tri thức lịch sử, văn minh Ai Cập, Trung Hoa, Ấn Độ, Hy Lạp – La Mã và Phục hưng — Chương *Chủ đề 1–3: Lịch sử, Sử học và Một số nền văn minh thế giới thời cổ – trung đại* (YCCĐ: Đánh giá được giá trị trường tồn của các nền văn minh cổ – trung đại đối với nhân loại.); Bài 2: Bài 9–17: Cách mạng công nghiệp 1.0–4.0, văn minh Văn Lang – Âu Lạc và văn minh Đại Việt — Chương *Chủ đề 4–7: Các cuộc cách mạng công nghiệp và Văn minh Đại Việt, cộng đồng các dân tộc Việt Nam* (YCCĐ: Phân tích được cơ sở hình thành và thành tựu tiêu biểu của văn minh Đại Việt.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử)
- **Ca ngoài phạm vi:** Sử liệu ngoài SGK phải có nguồn trích dẫn xác thực; không suy diễn sự kiện lịch sử.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38611` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể thao tự chọn và kiểm tra thể lực.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 10; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Giáo dục quốc phòng và an ninh (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung điều lệnh đội ngũ, tháo lắp súng, bắn tập là thực hành sân bãi nằm ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ định hướng nghề nghiệp.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 10; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Tài liệu đặc thù từng địa phương; chỉ tạo đề khi giáo viên cung cấp nguồn tỉnh/thành hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Địa lí (Lựa chọn (KHXH))

- **Nguồn được phép dùng:** Địa lí 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `af039bf28f35`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–19: Bản đồ, Thạch quyển, Khí quyển, Thủy quyển, Sinh quyển và quy luật vỏ địa lí — Chương *Phần 1: Địa lí tự nhiên* (YCCĐ: Giải thích được cơ chế hình thành các vành đai khí áp, gió và quy luật phân hóa tự nhiên.); Bài 2: Bài 20–40: Dân số, đô thị hóa, nông nghiệp, công nghiệp, dịch vụ và phát triển bền vững — Chương *Phần 2: Địa lí kinh tế – xã hội* (YCCĐ: Vận dụng được kiến thức địa lí kinh tế phân tích bảng số liệu và biểu đồ.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `dia_li` (Địa lí)
- **Ca ngoài phạm vi:** Câu hỏi khai thác Atlat Địa lí Việt Nam cần đính kèm bản đồ/số liệu có phép và kiểm bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38531` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục kinh tế và pháp luật (Lựa chọn (KHXH))

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Tình huống pháp luật bắt buộc đối chiếu văn bản quy phạm pháp luật đang còn hiệu lực.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Vật lí (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Vật lí 10 · Cơ học nhập môn · Tập 1 (`license_status=allowed`, 1 bài, sha256 `638dd8ff4081`); Vật lí 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `17b4493a5a3f`); Vật lí 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `477e764908f2`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Tốc độ trung bình — Chương *Động học* (YCCĐ: Dùng tổng quãng đường và tổng thời gian để tính tốc độ trung bình.); Bài 1: Bài 4–10: Độ dịch chuyển, vận tốc, gia tốc, chuyển động thẳng biến đổi đều và rơi tự do — Chương *Chương II: Động học* (YCCĐ: Tính được độ dịch chuyển, vận tốc, gia tốc từ đồ thị và công thức động học.; Giải được bài toán rơi tự do và chuyển động ném ngang.); Bài 2: Bài 13–19: Tổng hợp lực, ba định luật Newton, trọng lực, lực ma sát và lực cản — Chương *Chương III: Động lực học* (YCCĐ: Vận dụng được ba định luật Newton giải bài toán động lực học chất điểm.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `vat_li` (Vật lí)
- **Ca ngoài phạm vi:** Thí nghiệm thực hành đo đạc trực tiếp trên thiết bị phòng lab đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38578` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Hóa học (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Hoá học 10 · Hóa học THPT Thực nghiệm · Tập 1 (`license_status=allowed`, 2 bài, sha256 `760de4123e95`); Hoá học 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `ddcc3bab4415`); Hoá học 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `87a0e3c85adf`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Thực hành kim loại tác dụng với dung dịch axit — Chương *Phản ứng oxi hóa – khử* (YCCĐ: Cân bằng phản ứng oxi hóa – khử và tính thể tích khí sinh ra.); Bài 2: Thí nghiệm ảnh hưởng của nồng độ đến tốc độ phản ứng — Chương *Tốc độ phản ứng hóa học* (YCCĐ: Phân tích bảng thời gian và tính tốc độ trung bình.); Bài 1: Bài 2–8: Đồng vị, cấu hình electron nguyên tử và quy luật biến đổi tuần hoàn — Chương *Chương I–II: Cấu tạo nguyên tử và Bảng tuần hoàn các nguyên tố hóa học* (YCCĐ: Viết được cấu hình electron và dự đoán tính chất nguyên tố từ vị trí trong bảng tuần hoàn.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `hoa_hoc` (Hóa học)
- **Ca ngoài phạm vi:** Thực hành pha chế/nhận biết hóa chất tại phòng thí nghiệm đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38573` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Sinh học (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Sinh học 10 · Sinh học tế bào THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `53d8dc3e0878`); Sinh học 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `b0f28a2b8ba9`); Sinh học 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `6e3eed5408b5`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Thực hành quan sát co nguyên sinh ở tế bào biểu bì — Chương *Trao đổi chất qua màng tế bào* (YCCĐ: Giải thích co nguyên sinh và phản co nguyên sinh theo thẩm thấu.); Bài 2: Thí nghiệm ảnh hưởng của nhiệt độ đến hoạt tính enzim — Chương *Enzim và chuyển hóa năng lượng* (YCCĐ: Nhận xét tốc độ phản ứng xúc tác của enzim theo nhiệt độ.); Bài 1: Bài 5–14: Các phân tử sinh học, cấu trúc tế bào, trao đổi chất qua màng và chuyển hóa năng lượng — Chương *Phần 1: Sinh học tế bào* (YCCĐ: Phân biệt được cấu trúc tế bào nhân sơ, nhân thực và cơ chế thẩm thấu qua màng sinh chất.; Giải thích được vai trò của enzyme, ATP trong chuyển hóa năng lượng tế bào.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `sinh_hoc` (Sinh học)
- **Ca ngoài phạm vi:** Thực hành tiêu bản kính hiển vi và thí nghiệm sinh lí thực vật/động vật đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38530` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Lựa chọn (CN-NT))

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Bản vẽ kĩ thuật CAD/sản phẩm mạch điện–nông lâm nghiệp thực hành đánh giá riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Lựa chọn (CN-NT))

- **Nguồn được phép dùng:** Tin học 10 · Khoa học máy tính và Python THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `85ac69f2a0fa`); Tin học 10 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `578a96502bce`); Tin học 10 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `1328f3014dfe`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Hệ nhị phân, phép toán logic mệnh đề và an toàn thông tin — Chương *Biểu diễn dữ liệu và mạng máy tính* (YCCĐ: Chuyển đổi số nguyên giữa hệ thập phân và hệ nhị phân; lập bảng chân trị.); Bài 2: Vòng lặp for, kiểu danh sách list và hàm tự định nghĩa — Chương *Lập trình Python cơ bản* (YCCĐ: Đọc hiểu đoạn mã Python xử lý danh sách và tính kết quả đầu ra.); Bài 1: Bài 1–9: Biểu diễn dữ liệu nhị phân, đơn vị đo thông tin, Internet và an toàn không gian mạng — Chương *Chủ đề 1–2: Máy tính và xã hội tri thức – Mạng máy tính và Internet* (YCCĐ: Biểu diễn được số nguyên, văn bản trong hệ nhị phân và nhận biết nguy cơ an toàn mạng.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Định hướng CS/ICT phần chấm chạy code/CSDL trực tiếp trên máy cần môi trường chấm tự động riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38641` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Âm nhạc (Lựa chọn (CN-NT))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành thanh nhạc, nhạc cụ, phối khí.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 10; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Mĩ thuật (Lựa chọn (CN-NT))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua tác phẩm tạo hình/thiết kế mĩ thuật.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 10; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc tài liệu tiếng dân tộc thiểu số hợp lệ tại trường.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngôn ngữ trường triển khai và bộ nguồn giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 10: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
