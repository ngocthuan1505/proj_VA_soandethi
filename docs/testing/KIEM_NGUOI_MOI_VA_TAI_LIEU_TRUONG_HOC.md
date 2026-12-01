# Kiểm thử bản hợp nhất từ góc nhìn giáo viên mới

Ngày 01/12/2026. Nền hợp nhất `540a0ab`. Kiểm Windows với Chrome 1280×720 và 1440×900, FastAPI và kho thử riêng. Luồng AI được kiểm ở ranh giới đồng ý bằng API thật và bằng phản hồi mô phỏng khi cần sinh đề. Đây là đánh giá thao tác của người kiểm, chưa có quan sát trực tiếp giáo viên sử dụng ở trường.

## Trải nghiệm lần đầu

| Bước | Kết quả và nhận xét |
| --- | --- |
| Mở app | Hướng dẫn Windows đưa thẳng tới Trang chủ. Màn chính có ba việc dễ phân biệt là tạo đề mới, tìm tài liệu trường học và nhập ảnh/PDF. Công cụ nâng cao nằm dưới mục mở rộng. |
| Tạo đề không cần AI | Nút Tạo đề mới mở hộp chọn môn và lớp. Kiểm Chrome tạo đề Toán 5 trống, giữ đề minh họa cũ trong kho. Chọn mặc định của môn vẫn theo cấu hình trước đây. |
| Nhờ AI | Ô chat ở Trang chủ có nhãn thao tác. Bàn soạn và soạn nhanh từ bài SGK cũng yêu cầu đồng ý trước khi gọi AI. Yêu cầu tiếng Việt có dấu giữ đúng môn và lớp. Chrome gửi yêu cầu đầu với `consentGiven=false` và thấy nút xin phép trước khi sinh. Lượt xác nhận tiếp theo đã có hồi quy bằng phản hồi mô phỏng. |
| Tìm mục ít dùng | Công cụ như ngân hàng và chiến dịch vẫn mở từ menu. Khi đã vào Bàn soạn, nút Trang chủ là điểm quay về. Mở thẳng đường dẫn bàn soạn cũ vẫn vào tài liệu hiện tại. |
| Nhập giọng nói | Kiểm bằng trình nhận dạng mô phỏng lỗi thiếu micro. Sửa hiện tượng phần minh họa đổi kích thước giữa lúc nhấn và nhả chuột làm mất thao tác. Chưa đánh giá khả năng nhận giọng trên nhiều máy. |
| Bàn phím, kích thước | Kiểm focus ô tìm, nút nguồn, hộp thoại và kiểm kiểu khi sinh trên desktop. Hộp nguồn trả kết quả khi gõ không dấu. Phạm vi giữ theo yêu cầu trước về mobile. |

## Tài liệu trường học trong app

Vào **Trang chủ → Tài liệu trường học**. Danh mục có 35 mục hoặc bộ tài liệu từ 26 đơn vị/nhãn công bố, tra được theo lớp 1–12, môn, kỳ, loại và cơ quan. Bao gồm đề định kỳ, ma trận, bản đặc tả, barem, đề tuyển sinh 10, bộ tham khảo tốt nghiệp của Bộ và nguồn SGK của nhà xuất bản. Link dẫn tới nơi công bố. Repo lưu mô tả, địa chỉ công khai và cấu trúc điểm đã đối chiếu. Tệp xuất bản do giáo viên chọn để nhập được lưu trong kho riêng.

| Ca dùng thực tế | Bằng chứng | Việc vẫn cần giáo viên kiểm |
| --- | --- | --- |
| Ma trận Toán tuyển sinh Bạc Liêu 2025–2026 | Hộp tài liệu mở lên 8 dòng chỉnh được, 13 câu/ý, 10 điểm, 120 phút. Nhập PDF 5 trang qua API thật đọc 13 câu/ý tại máy. Tên đơn vị kiến thức tách khỏi tên chương gộp dòng. | Xem bản gốc trước khi xác nhận độ khó. [Công văn 216 và phụ lục](https://navi.edu.vn/thu-vien/wp-content/uploads/2025/05/ma-tran-dac-ta-de-thi-tuyen-sinh-vao-10-mon-toan-nam-2025-2026-so-gddt-bac-lieu.pdf) |
| Đề tham khảo tuyển sinh TP.HCM 2026–2027 | PDF chính thức có 8 trang và ba môn. Chọn trang 3–4 trong Chrome cho đúng 7 bài Toán, đủ 10 điểm, giữ số trang nguồn và chỉ thêm vào đề sau bước xem trước. Đã kiểm cả khoảng trang ngược. Có nút mở sẵn cơ cấu 7 bài. | Mức độ trong khung gợi ý chỉnh được. Kiểm lại hình vẽ, ký hiệu và ngữ liệu trước khi in. [Thông báo 3584, phụ lục Toán](https://f1.hcm.edu.vn/data/doc/2025/gdphothong/2025_10/22/3584phu-luc-tb-ve-viec-tuyen-sinh-vao-lop-10-thpt-2026-2027_221020258.pdf#page=3) |
| Đề Toán Bạc Liêu chính thức dạng scan | Tìm được bản đề trong danh mục. Trên Chrome 1280×720, lưu bản gốc mà không gửi AI, đối chiếu đúng byte của PDF, nhập chữ từ trang 1, tách đủ 8 câu và 10 điểm rồi tải lại đề đã lưu. | Văn bản do người kiểm nhập từ bản gốc. Cần rà riêng ảnh minh họa và đơn vị đo bất nhất trong câu 7 trước khi dùng lại. Chưa kiểm độ chính xác OCR bằng model thật. [Bản đề chính thức được lưu tại Navi](https://navi.edu.vn/thu-vien/wp-content/uploads/2025/05/de-thi-tuyen-sinh-lop-10-mon-toan-nam-2025-2026-so-gddt-bac-lieu.pdf) |
| Tài liệu từ các cấp khác | Mục Tiểu học có đề do trường công bố. Mục THCS có bộ Toán 6–9 kèm ma trận, đặc tả và đáp án. Mục THPT có tài liệu từng môn và bộ 18 đề tham khảo từ Bộ. | Tệp gốc cần kết nối mạng. Link tải từng trường có thể thay đổi. [Toán 1 Đồng Hòa](https://thdonghoa.haiphong.edu.vn/de-kiem-tra/de-kiem-tra-cuoi-nam-mon-toan-lop-1-nam-hoc-2025-2026/ct/18909/681993) · [Bộ Toán THCS Tân Trung](https://th-thcstantrung.hcm.edu.vn/bac-hoc-trung-hoc-co-so/de-kiem-tra-khoi-6-7-8-9-mon-toan-cuoi-hoc-ki-i-nam-hoc-2025-2026-de-dac-ta-ma/ct/107756/733960) · [Bộ GDĐT](https://vqa.moet.gov.vn/vi/news/tin-tuc-su-kien/de-thi-tham-khao-ky-thi-tot-nghiep-thpt-tu-nam-2025-159.html) |

Danh mục SGK sẵn trong app trả 565 mục bài học thuộc 177 bộ lọc lớp/môn/tập qua API. Đây là số mục sẵn để tra và chọn theo phạm vi của catalog. Nguồn SGK đầy đủ mở ở trang nhà xuất bản. Trước khi dùng trong đề thật cần rà sách, lớp và quyền sử dụng tài liệu.

### Thử nhận dạng tại máy

Chạy thử Tesseract tiếng Việt và tiếng Anh với tài nguyên đã có trong máy. Đây là phép đo riêng ngoài giao diện bản FastAPI.

| Đầu vào | Kết quả có ích | Chỗ còn sai |
| --- | --- | --- |
| Đề Toán Bạc Liêu một trang | Tìm đúng tám nhãn câu trong 4,5 giây. Điểm tin cậy máy báo 92/100. | Mất số mũ và cách trình bày phân số. Phải đối chiếu toàn bộ công thức. |
| Ảnh ma trận Toán năm 2025 của Thuận | Đọc được nhãn tổng điểm trong 5,0 giây. Điểm tin cậy máy báo 63/100. | Hàng tổng bị lẫn ký tự và số. Chưa dùng được để điền ma trận tự động. |

Điểm tin cậy trên do bộ nhận dạng tự báo. Phép thử này chưa đo độ chính xác của Gemini hay kết quả OCR trong app.

## Đánh giá từng chức năng

| Chức năng | Kiểm được trong lượt này | Nhận xét sử dụng |
| --- | --- | --- |
| Kho đề, tìm, lưới/danh sách, khôi phục | Hồi quy kho, lưu sau tải lại, khôi phục JSON và giữ nguồn | Tên “Tải bản sao” và “Khôi phục” giúp xác định đúng thao tác. Tệp khôi phục toàn kho cần đọc hộp xác nhận. |
| Soạn thủ công và dạng câu | Trắc nghiệm 2–6 phương án, bỏ chọn đáp án, đúng/sai, trả lời ngắn, tự luận, chuyển dạng | Giáo viên chọn dạng rõ ràng. Phải rà đáp án sau khi chuyển dạng. |
| Văn bản, công thức, ảnh, bảng, trình bày | Hồi quy LaTeX, OMML Word, ảnh đúng ô bảng, ngắt trang, định dạng trang | Hợp với đề có công thức. Đề PDF nhập ngược cần xem lại những công thức và hình ảnh có định dạng phức tạp. |
| Nhập ảnh/PDF/Word và tài liệu cá nhân | PDF có chữ, PDF scan, lựa chọn giữ bản gốc, nhiều trang, lỗi khoảng trang và giữ trang trích dẫn. Đã thử ảnh ma trận thật với lỗi Gemini mô phỏng và mở lại được ảnh để nhập chữ. DOCX, PPTX và OCR tự động được kiểm bằng mẫu thử. | Giáo viên có thể làm tiếp khi chưa kết nối AI. Cần đối chiếu công thức, hình và bảng với bản gốc trước khi đưa vào đề. |
| SGK, trích dẫn, nguồn sử dụng | Hồi quy lọc tìm, nguồn cá nhân, chọn trang và quyền. Chrome xác nhận chỉ có một bài SGK được chọn ở yêu cầu thử và máy chủ yêu cầu đồng ý trước khi gửi dịch vụ. | Cần đọc tên bộ sách và yêu cầu cần đạt trước khi chọn. |
| Ma trận, đặc tả và tính điểm | PDF thật, bảng PDF ba mức, 40–60 câu, giữ điểm lẻ và hai nhánh tự chọn trong hồi quy | Hai cấu trúc công khai mở sẵn để làm việc. Các loại ma trận khác vẫn phải xem trước và xác nhận từng cột. |
| Sinh đề tự động và qua ma trận | Trạng thái chạy/chờ, hủy, kiểm cấu trúc, duyệt, phản hồi từng phần và đồng ý gửi AI trong hồi quy | Luồng kỹ thuật đã kiểm. Câu hỏi, đáp án và độ khó từ từng model cần một đợt đánh giá nội dung. |
| Chat sửa vùng chọn và giải lại | Giữ phạm vi, UUID, sửa đúng đoạn, lời giải, xem thay đổi và hoàn tác trong hồi quy | Hợp cho sửa từng câu. Sau yêu cầu mơ hồ nên xem kỹ phạm vi đề xuất. |
| Duyệt đề và phân tích | Hồi quy cảnh báo đáp án, trùng câu, tổng điểm, câu cần rà và nhảy đúng câu | Có thể dùng trước khi in, giáo viên vẫn chịu trách nhiệm với nội dung. |
| Ngân hàng câu hỏi | Hồi quy lọc, chọn nhiều mục, lưu và chèn câu | Có thể xây kho riêng. Cần chạy qua nhiều đợt kiểm tra để đánh giá công sức quản lý. |
| Mã đề, QR và OMR | Hồi quy tạo biến thể và xuất phiếu. Tính năng quét chấm phiếu ngoài phạm vi đã chốt. | Kiểm mã, điểm và đáp án theo từng biến thể trước in. |
| Xuất Word/PDF/HTML | Hồi quy bản học sinh/giáo viên, ảnh trong ô bảng và công thức. Có kiểm mở đầu ra bằng Chrome và kiểm XML Word. | Kiểm lại bố cục trong Word hoặc lúc in trên máy trường. |
| Phòng thi, học sinh nộp bài, chấm | Hồi quy trạng thái phòng, 5–6 phương án, nộp và chấm. Tự luận và phổ điểm có ca riêng. | Cần diễn tập với mạng và số người cùng truy cập đúng lớp dự kiến. |
| Chia sẻ, thu hồi, tài khoản, khóa AI | Hồi quy phân quyền và thu hồi chia sẻ. Ca mới kiểm quyền tệp và hỏi phép AI. | Hiệu năng máy chủ dùng chung và chất lượng kết nối AI thật cần nghiệm thu tại môi trường triển khai. |
| Nhắc lịch và chiến dịch | Hồi quy nhắc sai ngày, tính lại tiến độ và kiểm thao tác từ Trang chủ | Tiện khi quay lại nhiều đề. Người mới có thể bắt đầu với công cụ chính trước. |

## Tổng hợp kiểm thử

- Mốc trước khi thêm lưu bản scan: Node và Chrome đạt 352/352. Pytest đạt 1.250, bỏ qua 5 theo cấu hình và đạt 3 ca con.
- Sau khi thêm lưu bản scan: chạy lại toàn bộ đạt 352 ca JavaScript/Chrome, 1.250 ca Python, 5 ca bỏ qua theo cấu hình và 3 ca con đạt. Chrome còn kiểm riêng PDF Bạc Liêu và ảnh ma trận của Thuận, trong đó chỉ nhánh lỗi Gemini dùng phản hồi mô phỏng.
- Kịch bản Chrome desktop đạt 8 nhóm, gồm xin phép AI, sao lưu và khôi phục nguồn âm thanh, đề nhiều ngữ liệu, xuất và ma trận, phòng thi, lỗi nhắc lịch, SGK/PPTX và biên tập. Hai học sinh thử đã nộp bài. Giáo viên mở hướng dẫn chấm và tải XLSX bài làm. Công thức được chèn đúng giữa câu và lưu lại.
- Đồng bộ uv.lock và package-lock thành công. Ruff, kiểm định dạng, ty và 14 ca kiểm kế hoạch nhóm đều đạt.
- ZIP Windows đã giải nén vào thư mục mới, cài đúng uv.lock, mở FastAPI và kiểm bốn đường đọc gồm trang app, hai mô-đun kho học liệu và API SGK. Gói có 274 tệp nguồn và hướng dẫn. Tệp gốc dùng để thử, cơ sở dữ liệu và khóa được giữ ngoài gói.

## Kiểm kết nối thật trên Windows

Phiên thử dùng kho riêng, khóa đã có trên máy và tài liệu công khai hoặc ảnh ma trận Thuận cung cấp. Bỏ DeepSeek trong lượt này.

| Ca | Kết quả |
| --- | --- |
| Hai hồ sơ AGY | Danh mục Bàn tròn của cả hai có `gemini-4-hydrogen-medium`. Hồ sơ đang hoạt động trả lời đúng phép tính thử. Hồ sơ bổ sung đã bật, nhưng yêu cầu thật trả `provider_quota`. |
| AGY từ chat | Hydrogen Medium lưu đề Toán 9 gồm 2 câu, 10 điểm, 30 phút, đủ lời giải. Khoảng 34 giây. |
| AGY từ tài liệu | Đọc trang 3 của đề tham khảo tuyển sinh TP.HCM tại máy, rồi Hydrogen Medium lưu 2 câu, đủ lời giải và hai đoạn trích gắn trang 3. Khoảng 59 giây. |
| Sinh theo ma trận đã duyệt | AGY Hydrogen Medium và Gemini API Hydrogen đều tạo được Nháp, qua kiểm cấu trúc và điểm. Lượt AGY cần sửa cách gửi yêu cầu dài qua CLI. Bước giải độc lập dừng ở cả hai vì AGY và Gemini thuộc cùng họ, DeepSeek được bỏ qua và Ollama chưa chạy. Chưa có đề ma trận hoàn tất để duyệt. |
| Gemini API độc lập | Sáu khóa đã lưu đều nhận `403 SERVICE_DISABLED` ở Vertex. Trên Gemini API gốc, một khóa trả lời được Hydrogen ở phép tính ngắn. Hydrogen và 3.8 Flash gặp 503 hoặc hết thời gian ở các lượt thực tế. Tuyến hạ xuống 3.6 Flash đã lưu 2 câu từ chat và 2 câu từ tài liệu, đủ lời giải. |
| Gemini đọc đề scan | 3.6 Flash có lần gửi JSON với dấu LaTeX chưa escape hợp lệ. Sau sửa, API nhận dạng thật trả HTTP 200, một trang có chữ, vẫn gắn cờ cần đối chiếu. |
| Gemini đọc ảnh ma trận | 3.6 Flash đọc đúng 108/108 ô đếm ở 12 dòng và điểm ba phần 3, 4, 3. App quy đổi 34 lượt đếm thành 22 câu gồm 12 trắc nghiệm, 4 câu đúng/sai có 16 ý và 6 câu trả lời ngắn. Cách ghép nhóm ý là đề xuất để giáo viên duyệt. |

Kiểm thử này xác nhận luồng và kết quả lưu với đề ngắn. Chưa có phép đo độ chính xác qua nhiều lượt, khả năng phục vụ đồng thời hoặc một lần soạn và giải độc lập thành công với đủ 22 câu.

## Bàn giao

Có thể đưa luồng mở app, chọn tài liệu có nguồn, chọn khoảng trang, xác nhận ma trận và xuất hai bản vào phần kiểm chứng CT-06. Các kết quả hiện tại là số đo kỹ thuật và quan sát của một người kiểm. Phỏng vấn giáo viên, vận hành qua một học kỳ hoặc thử tải lớp thực tế cần bằng chứng riêng. Chưa có cơ sở nhận xét thời gian tiết kiệm so với soạn thủ công.
