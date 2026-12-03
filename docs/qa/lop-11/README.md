# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp 11 (THPT)

- **Căn cứ khung môn học:** Thông tư 32/2018/TT-BGDĐT và Thông tư 13/2022/TT-BGDĐT (đưa Lịch sử thành môn bắt buộc cấp THPT).
- **Mẫu số toàn lớp:** **19** môn học & hoạt động giáo dục (**9/19** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; **6/19** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; **4/19** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).
- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** (toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).
- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.

## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp 11

| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |
| --- | --- | --- | --- | --- | --- |
| 1 | Ngữ văn | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Ngữ văn 11 · Ngữ liệu Đọc hiểu THPT · Tập 1, Ngữ văn 11 · Kết nối tri thức với cuộc sống · Tập một, Ngữ văn 11 · Kết nối tri thức với cuộc sống · Tập hai, Ngữ văn 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `ngu_van` (Ngữ văn) | Chờ giáo viên thật thẩm định |
| 2 | Toán | Bắt buộc | Áp dụng — Có nguồn (4 bộ: Toán 11 · Lượng giác và Dãy số THPT · Tập 1, Toán 11 · Kết nối tri thức với cuộc sống · Tập một, Toán 11 · Kết nối tri thức với cuộc sống · Tập hai, Toán 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `toan` (Toán) | Chờ giáo viên thật thẩm định |
| 3 | Tiếng Anh (Ngoại ngữ 1) | Bắt buộc | Áp dụng — Có nguồn (3 bộ: Tiếng Anh 11 · Ngữ liệu Tiếng Anh THPT · Tập 1, Tiếng Anh 11 · Kết nối tri thức với cuộc sống · Global Success · Tập một, Tiếng Anh 11 · Kết nối tri thức với cuộc sống · Global Success · Tập hai) | `tieng_anh` (Tiếng Anh) | Chờ giáo viên thật thẩm định |
| 4 | Lịch sử | Bắt buộc (TT 13/2022/TT-BGDĐT) | Áp dụng — Có nguồn (1 bộ: Lịch sử 11 · Kết nối tri thức với cuộc sống · Tập một) | `lich_su` (Lịch sử) | Chờ giáo viên thật thẩm định |
| 5 | Giáo dục thể chất | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 6 | Giáo dục quốc phòng và an ninh | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 7 | Hoạt động trải nghiệm, hướng nghiệp | Bắt buộc | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 8 | Nội dung giáo dục của địa phương | Bắt buộc | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 9 | Địa lí | Lựa chọn (KHXH) | Áp dụng — Có nguồn (1 bộ: Địa lí 11 · Kết nối tri thức với cuộc sống · Tập một) | `dia_li` (Địa lí) | Chờ giáo viên thật thẩm định |
| 10 | Giáo dục kinh tế và pháp luật | Lựa chọn (KHXH) | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 11 | Vật lí | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Vật lí 11 · Vật lí thực nghiệm THPT · Tập 1, Vật lí 11 · Kết nối tri thức với cuộc sống · Tập một, Vật lí 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `vat_li` (Vật lí) | Chờ giáo viên thật thẩm định |
| 12 | Hóa học | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Hoá học 11 · Cân bằng hóa học và Hữu cơ THPT · Tập 1, Hoá học 11 · Kết nối tri thức với cuộc sống · Tập một, Hoá học 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập + `SC-05.json`) | `hoa_hoc` (Hóa học) | Chờ giáo viên thật thẩm định |
| 13 | Sinh học | Lựa chọn (KHTN) | Áp dụng — Có nguồn (3 bộ: Sinh học 11 · Sinh học cơ thể THPT · Tập 1, Sinh học 11 · Kết nối tri thức với cuộc sống · Tập một, Sinh học 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `sinh_hoc` (Sinh học) | Chờ giáo viên thật thẩm định |
| 14 | Công nghệ | Lựa chọn (CN-NT) | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 15 | Tin học | Lựa chọn (CN-NT) | Áp dụng — Có nguồn (3 bộ: Tin học 11 · Cơ sở dữ liệu và Thuật toán THPT · Tập 1, Tin học 11 · Kết nối tri thức với cuộc sống · Tập một, Tin học 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập) | `tin_hoc` (Tin học) | Chờ giáo viên thật thẩm định |
| 16 | Âm nhạc | Lựa chọn (CN-NT) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 17 | Mĩ thuật | Lựa chọn (CN-NT) | Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm) | Không áp dụng đề viết (nhận xét / thực hành) | Chờ giáo viên thật thẩm định |
| 18 | Tiếng dân tộc thiểu số | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |
| 19 | Ngoại ngữ 2 | Tự chọn theo trường | Áp dụng — **Thiếu nguồn trong kho — không tự dựng** | `chung` (Phổ thông (chung)) | Chờ giáo viên thật thẩm định |

## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn

### Ngữ văn (Bắt buộc)

- **Nguồn được phép dùng:** Ngữ văn 11 · Ngữ liệu Đọc hiểu THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `1ce10c8cdc9d`); Ngữ văn 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `f912e919c8d2`); Ngữ văn 11 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 3 bài, sha256 `ca0af989335a`); Ngữ văn 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 2 bài, sha256 `d481b3b7e671`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Ngữ liệu: Bảo tồn tri thức nghề gốm ven sông — Chương *Văn bản thông tin tổng hợp* (YCCĐ: Phân tích cách trình bày thông tin, số liệu quy trình và ý nghĩa.); Bài 2: Ngữ liệu thơ: Đêm trực ở trạm bơm đầu nguồn — Chương *Đọc hiểu thơ tự do* (YCCĐ: Phân tích hình ảnh thơ, nhịp điệu và biện pháp tu từ trong thơ tự do.); Bài 1: Đọc hiểu truyện ngắn hiện đại và viết văn bản nghị luận về tác phẩm truyện — Chương *Bài 1: Câu chuyện và điểm nhìn trong truyện kể* (YCCĐ: Phân tích được nghệ thuật tổ chức điểm nhìn và lời trần thuật trong truyện ngắn.; Viết được bài nghị luận phân tích giá trị nội dung và nghệ thuật tác phẩm truyện.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT GDPT 2018: Đọc hiểu (4,0đ) + Viết đoạn/bài nghị luận mở có barem chấp nhận lập luận khác (6,0đ); tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `ngu_van` (Ngữ văn)
- **Ca ngoài phạm vi:** Ngữ liệu đọc hiểu ngoài SGK cần đảm bảo bản quyền; bài nghị luận mở cần giáo viên rà barem chấp nhận lập luận khác.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38549` B (`0` rò canary), HTML học sinh `0` rò canary, PDF học sinh thật `2` trang (`75957` B, `0` rò đáp án/rubric). **Chờ giáo viên thật thẩm định.**

### Toán (Bắt buộc)

- **Nguồn được phép dùng:** Toán 11 · Lượng giác và Dãy số THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `c0a10225ec95`); Toán 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 6 bài, sha256 `1637a656a19f`); Toán 11 · Kết nối tri thức với cuộc sống · Tập hai (`license_status=allowed`, 4 bài, sha256 `0796d3c558ff`); Toán 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 2 bài, sha256 `c287baf092a3`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Công thức lượng giác, tập giá trị và phương trình lượng giác cơ bản — Chương *Hàm số lượng giác và phương trình lượng giác* (YCCĐ: Tìm giá trị lớn nhất, nhỏ nhất của hàm lượng giác và giải phương trình.); Bài 2: Số hạng tổng quát và tổng n số hạng đầu của cấp số cộng, cấp số nhân — Chương *Dãy số, cấp số cộng và cấp số nhân* (YCCĐ: Tính số hạng tổng quát, tổng cấp số cộng và giới hạn dãy số.); Bài 1: Bài 1: Giá trị lượng giác của góc lượng giác và công thức lượng giác — Chương *Chương I: Hàm số lượng giác và phương trình lượng giác* (YCCĐ: Đổi được giữa độ và radian; tính giá trị lượng giác của góc bất kì.; Vận dụng thành thạo công thức cộng, công thức nhân đôi và biến đổi tổng thành tích.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `toan` (Toán)
- **Ca ngoài phạm vi:** Chứng minh hình học không gian phức tạp và đồ thị nâng cao cần giáo viên kiểm hình trên bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38470` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Tiếng Anh (Ngoại ngữ 1) (Bắt buộc)

- **Nguồn được phép dùng:** Tiếng Anh 11 · Ngữ liệu Tiếng Anh THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `69707078ecec`); Tiếng Anh 11 · Kết nối tri thức với cuộc sống · Global Success · Tập một (`license_status=allowed`, 2 bài, sha256 `a9950990d02e`); Tiếng Anh 11 · Kết nối tri thức với cuộc sống · Global Success · Tập hai (`license_status=allowed`, 2 bài, sha256 `81f9b302f7f0`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Neighborhood Repair Cafes — Chương *Reading Comprehension* (YCCĐ: Phân tích quan điểm, thông tin suy luận và từ vựng học thuật THPT.); Bài 2: Participle Clauses and Concessive Linking — Chương *Grammar and Discourse* (YCCĐ: Sử dụng mệnh đề phân từ rút gọn và cấu trúc nhượng bộ.); Bài 1: Past simple vs. present perfect, modal verbs (must, have to, should), stative verbs and linking verbs — Chương *Unit 1–3: A Long and Healthy Life, The Generation Gap, Cities of the Future* (YCCĐ: Distinguish past simple and present perfect; use modals of obligation and stative verbs.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tieng_anh` (Tiếng Anh)
- **Ca ngoài phạm vi:** Phần Listening/Speaking cần file âm thanh hợp lệ và tổ chức thi nói riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38616` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Lịch sử (Bắt buộc (TT 13/2022/TT-BGDĐT))

- **Nguồn được phép dùng:** Lịch sử 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `7dd37abe8611`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–6: Cách mạng tư sản cận đại, Liên Xô – hệ thống XHCN và cuộc đấu tranh giải phóng ở Đông Nam Á — Chương *Chủ đề 1–3: Cách mạng tư sản, Chủ nghĩa xã hội và Quá trình giành độc lập ở Đông Nam Á* (YCCĐ: Phân tích được nguyên nhân thành công và bài học kinh nghiệm của phong trào giải phóng dân tộc.); Bài 2: Bài 7–13: Các cuộc kháng chiến chống ngoại xâm, cải cách Hồ Quý Ly – Lê Thánh Tông – Minh Mạng và Biển Đông — Chương *Chủ đề 4–6: Chiến tranh bảo vệ Tổ quốc, Cải cách trong lịch sử và Chủ quyền Biển Đông* (YCCĐ: Trình bày được cơ sở lịch sử, pháp lí khẳng định chủ quyền Việt Nam đối với Hoàng Sa và Trường Sa.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `lich_su` (Lịch sử)
- **Ca ngoài phạm vi:** Sử liệu ngoài SGK phải có nguồn trích dẫn xác thực; không suy diễn sự kiện lịch sử.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38645` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục thể chất (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể thao tự chọn và kiểm tra thể lực.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 11; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Giáo dục quốc phòng và an ninh (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Nội dung điều lệnh đội ngũ, tháo lắp súng, bắn tập là thực hành sân bãi nằm ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Hoạt động trải nghiệm, hướng nghiệp (Bắt buộc)

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ định hướng nghề nghiệp.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 11; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Nội dung giáo dục của địa phương (Bắt buộc)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Tài liệu đặc thù từng địa phương; chỉ tạo đề khi giáo viên cung cấp nguồn tỉnh/thành hợp lệ.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Địa lí (Lựa chọn (KHXH))

- **Nguồn được phép dùng:** Địa lí 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `307436d16dd7`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Bài 1–6: Các nhóm nước, toàn cầu hóa, khu vực hóa, tổ chức kinh tế và an ninh toàn cầu — Chương *Phần 1: Một số vấn đề về kinh tế – xã hội thế giới* (YCCĐ: Phân tích được tác động của toàn cầu hóa và vai trò các tổ chức quốc tế lớn.); Bài 2: Bài 7–30: Mỹ La-tinh, EU, Đông Nam Á, Tây Nam Á, Hoa Kỳ, Nga, Nhật Bản, Trung Quốc, Ô-xtrây-li-a — Chương *Phần 2: Địa lí khu vực và quốc gia* (YCCĐ: So sánh được đặc điểm phát triển kinh tế và quan hệ hợp tác giữa các khu vực, quốc gia với Việt Nam.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `dia_li` (Địa lí)
- **Ca ngoài phạm vi:** Câu hỏi khai thác Atlat Địa lí Việt Nam cần đính kèm bản đồ/số liệu có phép và kiểm bản in.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38580` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Giáo dục kinh tế và pháp luật (Lựa chọn (KHXH))

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Tình huống pháp luật bắt buộc đối chiếu văn bản quy phạm pháp luật đang còn hiệu lực.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Vật lí (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Vật lí 11 · Vật lí thực nghiệm THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `68572a4bef3d`); Vật lí 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `8be934cb881c`); Vật lí 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `531686a4d3d2`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Thí nghiệm xác định suất điện động và điện trở trong — Chương *Dòng điện không đổi* (YCCĐ: Áp dụng định luật Ôm toàn mạch để tìm $\mathcal{E}$ và $r$.); Bài 2: Thí nghiệm giao thoa ánh sáng và đo bước sóng — Chương *Sóng và giao thoa* (YCCĐ: Tính khoảng vân, bước sóng và xác định vị trí vân sáng bậc k.); Bài 1: Bài 1–6: Dao động điều hòa, năng lượng dao động, con lắc và cộng hưởng — Chương *Chương I: Dao động* (YCCĐ: Xác định được biên độ, chu kì, tần số, pha và năng lượng của dao động điều hòa.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `vat_li` (Vật lí)
- **Ca ngoài phạm vi:** Thí nghiệm thực hành đo đạc trực tiếp trên thiết bị phòng lab đánh giá ngoài đề viết.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38561` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Hóa học (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Hoá học 11 · Cân bằng hóa học và Hữu cơ THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `ef45e3b293a0`); Hoá học 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `0b9e706711fb`); Hoá học 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `8df962ee42df`).
- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/SC-05.json`):** Đề kiểm tra cuối học kì I — Hóa học 11 (24 câu, tổng 10.0 điểm, bước 0,25=đạt, trùng lặp=0, thiếu giả thiết=0, bản HS `.docx`=42788 B, rò lời giải=0).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Hằng số cân bằng, pH của dung dịch và nguyên lí Le Chatelier — Chương *Cân bằng hóa học trong dung dịch* (YCCĐ: Tính pH dung dịch axit mạnh/bazơ mạnh và xác định chiều chuyển dịch cân bằng.); Bài 2: Đồng đẳng, đồng phân và phản ứng của ankan, anken, ancol — Chương *Đại cương hóa học hữu cơ và hiđrocacbon* (YCCĐ: Xác định công thức phân tử và tính toán phản ứng của chất hữu cơ.); Bài 1: Bài 1–3: Cân bằng hóa học, nguyên lí Le Chatelier, thuyết Brønsted–Lowry và pH — Chương *Chương I: Cân bằng hóa học* (YCCĐ: Vận dụng nguyên lí Le Chatelier và tính pH trong bài toán chuẩn độ acid – base.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `hoa_hoc` (Hóa học)
- **Ca ngoài phạm vi:** Thực hành pha chế/nhận biết hóa chất tại phòng thí nghiệm đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38584` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Sinh học (Lựa chọn (KHTN))

- **Nguồn được phép dùng:** Sinh học 11 · Sinh học cơ thể THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `2af0a88a67e0`); Sinh học 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 2 bài, sha256 `3f05bf58e273`); Sinh học 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `b084c01c8d79`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Hấp thụ nước – khoáng ở rễ và quang hợp ở thực vật C3, C4, CAM — Chương *Trao đổi chất và chuyển hóa năng lượng ở thực vật* (YCCĐ: So sánh pha sáng, pha tối và đặc điểm thích nghi của thực vật C3, C4, CAM.); Bài 2: Hoạt động của hệ tuần hoàn, huyết áp và điều hòa đường huyết — Chương *Tuần hoàn, hô hấp và cân bằng nội môi ở động vật* (YCCĐ: Giải thích biến đổi huyết áp, vận tốc máu và cơ chế insulin – glucagon.); Bài 1: Bài 2–13: Trao đổi nước, dinh dưỡng khoáng, quang hợp ở thực vật và tiêu hóa, hô hấp, tuần hoàn, miễn dịch ở động vật — Chương *Chương 1: Trao đổi chất và chuyển hóa năng lượng ở sinh vật* (YCCĐ: Phân tích được các nhân tố ảnh hưởng quang hợp và cơ chế miễn dịch ở người.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `sinh_hoc` (Sinh học)
- **Ca ngoài phạm vi:** Thực hành tiêu bản kính hiển vi và thí nghiệm sinh lí thực vật/động vật đánh giá trực tiếp.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38659` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Công nghệ (Lựa chọn (CN-NT))

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Bản vẽ kĩ thuật CAD/sản phẩm mạch điện–nông lâm nghiệp thực hành đánh giá riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Tin học (Lựa chọn (CN-NT))

- **Nguồn được phép dùng:** Tin học 11 · Cơ sở dữ liệu và Thuật toán THPT · Tập 1 (`license_status=allowed`, 2 bài, sha256 `2ca0f53e5527`); Tin học 11 · Kết nối tri thức với cuộc sống · Tập một (`license_status=allowed`, 3 bài, sha256 `9215a30bdd3d`); Tin học 11 · Kết nối tri thức với cuộc sống · Chuyên đề học tập (`license_status=allowed`, 1 bài, sha256 `a19b3dbcfcc7`).
- **Bài / trang tiêu biểu & YCCĐ:** Bài 1: Khóa chính, khóa ngoại và câu lệnh truy vấn SELECT – JOIN — Chương *Cơ sở dữ liệu quan hệ và ngôn ngữ SQL* (YCCĐ: Xác định khóa chính, khóa ngoại và viết truy vấn SQL lọc, kết nối bảng.); Bài 2: Tìm kiếm nhị phân, sắp xếp và độ phức tạp thời gian — Chương *Kĩ thuật lập trình và thiết kế thuật toán* (YCCĐ: Tính số bước so sánh của tìm kiếm nhị phân trên mảng đã sắp xếp.); Bài 1: Bài 1–8: Hệ điều hành, phần mềm thương mại – nguồn mở và cấu tạo bên trong máy tính — Chương *Chủ đề 1–2: Hệ điều hành, phần mềm nguồn mở và tổ chức lưu trữ, tìm kiếm* (YCCĐ: Giải thích được chức năng hệ điều hành và hoạt động cơ bản của CPU, RAM.).
- **Cấu trúc đề & thang điểm:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric mức nhận thức (`cognitive_rubrics.py`):** `tin_hoc` (Tin học)
- **Ca ngoài phạm vi:** Định hướng CS/ICT phần chấm chạy code/CSDL trực tiếp trên máy cần môi trường chấm tự động riêng.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho (tổng `19` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ (`allowed`), đề mẫu `4` câu / `10.00` điểm bước `0,25` (`quarterStepOk=True`), `analyze_exam` báo `0` trùng lặp / `0` thiếu giả thiết / `0` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk=True`), DOCX học sinh `38611` B (`0` rò canary), HTML học sinh `0` rò canary, HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp). **Chờ giáo viên thật thẩm định.**

### Âm nhạc (Lựa chọn (CN-NT))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành thanh nhạc, nhạc cụ, phối khí.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 11; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Mĩ thuật (Lựa chọn (CN-NT))

- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động).
- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu.
- **Ca ngoài phạm vi:** Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua tác phẩm tạo hình/thiết kế mĩ thuật.
- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `4/19` của lớp 11; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**

### Tiếng dân tộc thiểu số (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc tài liệu tiếng dân tộc thiểu số hợp lệ tại trường.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.

### Ngoại ngữ 2 (Tự chọn theo trường)

- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.
- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`).
- **Cấu trúc đề dự kiến:** Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25.
- **Rubric dự kiến (`cognitive_rubrics.py`):** `chung` (Phổ thông (chung))
- **Ca ngoài phạm vi:** Phụ thuộc ngôn ngữ trường triển khai và bộ nguồn giáo viên tải lên.
- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp 11: `9/19` môn có nguồn trong kho, `6/19` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** (0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép.
