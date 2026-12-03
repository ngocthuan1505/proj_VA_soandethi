# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 12 (THPT)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT và Thông tư 13/2022/TT-BGDĐT (đưa Lịch sử thành môn bắt buộc cấp THPT).
- **Mẫu số toàn lớp:** **19** môn học & hoạt động giáo dục (**9/19** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **6/19** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **4/19** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 12

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Ngữ văn 12 · Ngữ liệu Đọc hiểu THPT · Tập 1, Ngữ văn 12 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 12 · Kết nối tri thức với cuộc sống · Tập hai, Ngữ văn 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Toán 12 · Giải tích và Thống kê THPT · Tập 1, Toán 12 · Kết nối tri thức với cuộc sống · Tập một, Toán 12 · Kết nối tri thức với cuộc sống · Tập hai, Toán 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Anh 12 · Ngữ liệu Tiếng Anh THPT · Tập 1, Tiếng Anh 12 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 12 · Kết nối tri thức với cuộc sống · Global Success · Tập hai + `SC-06.json`) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Lịch sử | Bắt buộc (TT 13/2022/TT-BGDĐT) | Áp dụng — Có nguồn (1 bộ: Lịch sử 12 · Kết nối tri thức với cuộc sống · Tập một) | `lich_su` (Lịch sử) | Chờ giáo viên thật thẩm định |
| 5 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 6 | Giáo dục quốc phòng và an ninh | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 7 | Hoạt động trải nghiệm, hướng nghiệp | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 8 | Nội dung giáo dục của địa phương | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 9 | Địa lí | Lựa chọn (KHXH) | Áp dụng — Có nguồn (1 bộ: Địa lí 12 · Kết nối tri thức với cuộc sống · Tập một) | `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 10 | Giáo dục kinh tế và pháp luật | Lựa chọn (KHXH) | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 11 | Vật lí | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Vật lí 12 · Vật lí nhiệt, Từ trường và Hạt nhân THPT · Tập 1, Vật lí 12 · Kết nối tri thức với cuộc sống · Tập một, Vật lí 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập + `SC-04.json`) | `vat_li` (Vật lí) | Chờ giáo viên thật thẩm định |
| 12 | Hóa học | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Hoá học 12 · Hóa hữu cơ và Điện hóa THPT · Tập 1, Hoá học 12 · Kết nối tri thức với cuộc sống · Tập một, Hoá học 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `hoa_hoc` (Hóa học) | Chờ giáo viên thật thẩm định |
| 13 | Sinh học | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Sinh học 12 · Di truyền và Sinh thái học THPT · Tập 1, Sinh học 12 · Kết nối tri thức với cuộc sống · Tập một, Sinh học 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `sinh_hoc` (Sinh học) | Chờ giáo viên thật thẩm định |
| 14 | Công nghệ | Lựa chọn (CN-NT) | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 15 | Tin học | Lựa chọn (CN-NT) | Áp dụng — Có nguồn (3 bộ: Tin học 12 · Trí tuệ nhân tạo, Mạng và Web THPT · Tập 1, Tin học 12 · Kết nối tri thức với cuộc sống · Tập một, Tin học 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập + `SC-09.json`) | `tin_hoc` (Tin học) | Chờ giáo viên thật thẩm định |
| 16 | Âm nhạc | Lựa chọn (CN-NT) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 17 | Mĩ thuật | Lựa chọn (CN-NT) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 18 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 19 | Ngoại ngữ 2 | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Ngữ văn (Bắt buộc)

- **Nguồn được phép dùng:** Ngữ văn 12 · Ngữ liệu Đọc hiểu THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `8b5763fc917c`); Ngữ văn 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 10 bài, sha256 `5815dfc06b90`); Ngữ văn 12 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 8 bài, sha256 `13e7804f08c5`); Ngữ văn 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 3 bài, sha256 `9cd9460a0953`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Những trang sổ đo thủy văn mùa lũ lớn — Chương *Đọc hiểu phóng sự, nhật kí và hồi kí* (YCCĐ: Phân tích tính xác thực của tư liệu phi hư cấu kết hợp cảm hứng nhân văn.); Bài 2: Ngữ liệu: Chiều sâu nhân bản của chi tiết nghệ thuật — Chương *Nghị luận văn học và phong cách ngôn ngữ* (YCCĐ: Phân tích vai trò của chi tiết tiêu biểu và lập luận trong văn nghị luận.); Bài 1: Đọc hiểu: Tiểu thuyết hiện đại, giọng điệu châm biếm và đa thanh — Chương *Bài 1: Khả năng lớn lao của tiểu thuyết* (YCCĐ: Phân tích được cốt truyện, nhân vật, điểm nhìn và ngôn ngữ tiểu thuyết hiện đại.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT GDPT 2018: Đọc hiểu (4,0đ) + Viết đoạn/bài nghị luận mở có barem chấp nhận lập luận khác (6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Ngữ liệu đọc hiểu ngoài SGK cần đảm bảo bản quyền; bài nghị luận mở cần giáo viên rà barem chấp nhận lập luận khác.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38549` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`76327` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 12 · Giải tích và Thống kê THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `5890d0caa26b`); Toán 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 5 bài, sha256 `a5deb5550289`); Toán 12 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 4 bài, sha256 `06f154a5dcd7`); Toán 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 2 bài, sha256 `67437ef99838`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Khảo sát cực trị hàm số bậc ba và bảng giá trị — Chương *Ứng dụng đạo hàm* (YCCĐ: Tìm điểm cực trị bằng đạo hàm cấp một và lập bảng xét dấu.); Bài 2: Diện tích hình phẳng giới hạn bởi hai đường cong — Chương *Nguyên hàm và Tích phân* (YCCĐ: Thiết lập tích phân xác định và tính chính xác diện tích hình phẳng.); Bài 1: Bài 1: Tính đơn điệu và cực trị của hàm số — Chương *Chương I: Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số* (YCCĐ: Nhận biết được tính đồng biến, nghịch biến và điểm cực trị qua bảng biến thiên và đồ thị.; Tìm được khoảng đơn điệu và cực trị của hàm đa thức, phân thức.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Chứng minh hình học không gian phức tạp và đồ thị nâng cao cần giáo viên kiểm hình trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38535` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 12 · Ngữ liệu Tiếng Anh THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `62734436ecdb`); Tiếng Anh 12 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `9985901e7c0e`); Tiếng Anh 12 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `083b7a1f5f31`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-06.json`):** Đề thi thử tốt nghiệp THPT — Tiếng Anh 12 (GDPT 2018) (40 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=44881 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Urban Micro-Forests and Heat Island Mitigation — Chương *Reading Comprehension* (YCCĐ: Phân tích bài đọc học thuật về đô thị bền vững, suy luận thái độ tác giả.); Bài 2: Inversion, Cleft Sentences and Discourse Markers — Chương *Grammar and Academic Discourse* (YCCĐ: Vận dụng cấu trúc đảo ngữ nhấn mạnh, câu chẻ và từ nối học thuật.); Bài 1: Past simple & past continuous, articles, verbs with prepositions and relative clauses referring to a whole sentence — Chương *Unit 1–3: Life Stories We Admire, A Multicultural World, Green Living* (YCCĐ: Use sentential relative clauses (', which...') and academic verb-preposition collocations.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file âm thanh hợp lệ và tổ chức thi nói riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38664` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Lịch sử (Bắt buộc (TT 13/2022/TT-BGDĐT))

- **Nguồn được phép dùng:** Lịch sử 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `e6996331296c`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–5: Liên hợp quốc, Trật tự hai cực Ianta, xu thế đa cực và Cộng đồng ASEAN — Chương *Chủ đề 1–2: Thế giới trong và sau Chiến tranh lạnh – ASEAN* (YCCĐ: Đánh giá được cơ hội, thách thức của Việt Nam trong Cộng đồng ASEAN và trật tự đa cực.); Bài 2: Bài 6–17: Thắng lợi 1945, 1954, 1975, đường lối Đổi mới 1986 và hoạt động đối ngoại Việt Nam — Chương *Chủ đề 3–6: Cách mạng tháng Tám, Kháng chiến 1945–1975, Đổi mới, Đối ngoại và Hồ Chí Minh* (YCCĐ: Phân tích được bài học kinh nghiệm của cách mạng Việt Nam và công cuộc Đổi mới.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử)
- **Ca ngoài phạm vi:** Sử liệu ngoài SGK phải có nguồn trích dẫn xác thực; không suy diễn sự kiện lịch sử.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38594` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể thao tự chọn và kiểm tra thể lực.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 12; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Giáo dục quốc phòng và an ninh (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung điều lệnh đội ngũ, tháo lắp súng, bắn tập là thực hành sân bãi nằm ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ định hướng nghề nghiệp.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 12; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Tài liệu đặc thù từng địa phương; chỉ tạo đề khi giáo viên cung cấp nguồn tỉnh/thành hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Địa lí (Lựa chọn (KHXH))

- **Nguồn được phép dùng:** Địa lí 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `e5a26f6e19b4`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–8: Vị trí địa lí, thiên nhiên nhiệt đới ẩm gió mùa, phân hóa đa dạng tự nhiên, dân số và đô thị hóa — Chương *Phần 1–2: Địa lí tự nhiên và Địa lí dân cư Việt Nam* (YCCĐ: Giải thích được tính phân hóa đa dạng của tự nhiên và vấn đề việc làm ở Việt Nam.); Bài 2: Bài 9–31: Chuyển dịch cơ cấu kinh tế, nông – công nghiệp, dịch vụ và 6 vùng kinh tế, phát triển kinh tế biển đảo — Chương *Phần 3–4: Địa lí các ngành kinh tế và Các vùng kinh tế – xã hội Việt Nam* (YCCĐ: Phân tích được số liệu, biểu đồ và giải thích thế mạnh phát triển kinh tế của các vùng Việt Nam.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `dia_li` (Địa lí)
- **Ca ngoài phạm vi:** Câu hỏi khai thác Atlat Địa lí Việt Nam cần đính kèm bản đồ/số liệu có phép và kiểm bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38589` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục kinh tế và pháp luật (Lựa chọn (KHXH))

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Tình huống pháp luật bắt buộc đối chiếu văn bản quy phạm pháp luật đang còn hiệu lực.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Vật lí (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Vật lí 12 · Vật lí nhiệt, Từ trường và Hạt nhân THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `9d768e2f623f`); Vật lí 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 4 bài, sha256 `89d3d388791b`); Vật lí 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `2cc625c95edb`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-04.json`):** Đề thi thử tốt nghiệp THPT — Vật lí 12 (CV 7991) (28 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=54710 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Định luật I nhiệt động lực học và phương trình trạng thái khí lí tưởng — Chương *Vật lí nhiệt và khí lí tưởng* (YCCĐ: Vận dụng $\Delta U = A + Q$ và phương trình $pV/T = \text{const}$.); Bài 2: Suất điện động cảm ứng, lực từ và độ hụt khối hạt nhân — Chương *Từ trường và vật lí hạt nhân* (YCCĐ: Tính lực từ $F = BIl\sin\theta$, từ thông và năng lượng liên kết hạt nhân.); Bài 1: Bài 1–6: Mô hình động học phân tử, nội năng, định luật I nhiệt động lực học và nhiệt dung riêng — Chương *Chương I: Vật lí nhiệt* (YCCĐ: Vận dụng được định luật I nhiệt động lực học và công thức nhiệt lượng giải bài toán cân bằng nhiệt.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `vat_li` (Vật lí)
- **Ca ngoài phạm vi:** Thí nghiệm thực hành đo đạc trực tiếp trên thiết bị phòng lab đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38665` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Hóa học (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Hoá học 12 · Hóa hữu cơ và Điện hóa THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `e6038f7e6498`); Hoá học 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `d07d100a331a`); Hoá học 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `be6c3b6ce757`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Phản ứng xà phòng hóa este và tính chất của glucozơ, amino axit — Chương *Este – lipit, cacbohiđrat và hợp chất chứa nitơ* (YCCĐ: Viết phương trình thủy phân este trong kiềm và tính khối lượng muối.); Bài 2: Suất điện động chuẩn của pin Galvani và định luật Faraday — Chương *Đại cương kim loại và điện hóa học* (YCCĐ: Tính suất điện động chuẩn $E^\circ_{\text{pin}}$ và khối lượng điện phân.); Bài 1: Bài 1–6: Ester, chất béo, xà phòng, glucose, saccharose, tinh bột và cellulose — Chương *Chương I–II: Ester – Lipid và Carbohydrate* (YCCĐ: Viết được phương trình phản ứng xà phòng hóa và phân biệt các carbohydrate tiêu biểu.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `hoa_hoc` (Hóa học)
- **Ca ngoài phạm vi:** Thực hành pha chế/nhận biết hóa chất tại phòng thí nghiệm đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38677` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Sinh học (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Sinh học 12 · Di truyền và Sinh thái học THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `524d3585345d`); Sinh học 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `d57b69e40608`); Sinh học 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `b7e391dabd97`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Phiên mã, dịch mã và cân bằng di truyền Hardy – Weinberg — Chương *Cơ chế di truyền và di truyền học quần thể* (YCCĐ: Tính tần số alen, tần số kiểu gen trong quần thể ngẫu phối đạt cân bằng.); Bài 2: Các nhân tố tiến hóa, chuỗi thức ăn và hiệu suất sinh thái — Chương *Tiến hóa và sinh thái học* (YCCĐ: Phân tích nhân tố tiến hóa và tính hiệu suất sinh thái giữa các bậc.); Bài 1: Bài 1–13: DNA, phiên mã, dịch mã, điều hòa biểu hiện gene (operon Lac), đột biến, quy luật Mendel, liên kết gene và di truyền quần thể — Chương *Phần 4: Di truyền học* (YCCĐ: Giải được bài toán phiên mã, dịch mã, quy luật di truyền và cấu trúc di truyền quần thể.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `sinh_hoc` (Sinh học)
- **Ca ngoài phạm vi:** Thực hành tiêu bản kính hiển vi và thí nghiệm sinh lí thực vật/động vật đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38604` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Lựa chọn (CN-NT))

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Bản vẽ kĩ thuật CAD/sản phẩm mạch điện–nông lâm nghiệp thực hành đánh giá riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Lựa chọn (CN-NT))

- **Nguồn được phép dùng:** Tin học 12 · Trí tuệ nhân tạo, Mạng và Web THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `42cc03da9ede`); Tin học 12 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `54789cd3d830`); Tin học 12 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `09c98b09e0ec`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-09.json`):** Đề thi thử tốt nghiệp THPT — Tin học 12 (GDPT 2018) (32 câu, tổng 10.0 điểm, bước 0,25=không (đề mẫu gốc dùng bước điểm khác 0,25 nhưng tổng điểm chọn vẫn đạt 10,0), trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=44384 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Khái niệm hệ thống AI, học máy và bộ giao thức TCP/IP — Chương *Trí tuệ nhân tạo và giao thức mạng máy tính* (YCCĐ: Phân biệt các đặc trưng của AI, học có giám sát và vai trò của IP, TCP, DNS.); Bài 2: Cấu trúc phần tử HTML ngữ nghĩa, bảng, biểu mẫu và bộ chọn CSS — Chương *Thiết kế trang web với HTML và CSS* (YCCĐ: Nhận biết thẻ HTML ngữ nghĩa và độ ưu tiên của bộ chọn `#id`, `.class`, thẻ.); Bài 1: Bài 1–5: Trí tuệ nhân tạo, thiết bị mạng, giao thức TCP/IP và chia sẻ tài nguyên mạng — Chương *Chủ đề 1–2: Máy tính và xã hội tri thức (AI) – Mạng máy tính và Internet* (YCCĐ: Giải thích được đặc trưng hệ thống AI và vai trò các giao thức mạng TCP/IP.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Định hướng CS/ICT phần chấm chạy code/CSDL trực tiếp trên máy cần môi trường chấm tự động riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38668` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Âm nhạc (Lựa chọn (CN-NT))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành thanh nhạc, nhạc cụ, phối khí.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 12; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Mĩ thuật (Lựa chọn (CN-NT))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua tác phẩm tạo hình/thiết kế mĩ thuật.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 12; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc tài liệu tiếng dân tộc thiểu số hợp lệ tại trường.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngôn ngữ trường triển khai và bộ nguồn giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 12: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
