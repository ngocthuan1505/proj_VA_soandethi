# QA06 — Kịch bản kiểm thử thao tác giáo viên trên PC (`3f2e076`)

> **Ngày thực hiện:** 03/12/2026 · **Nhánh & commit đối chiếu:** `int-ui-sync` / `origin/phat-trien-ui-ban-soan` (`3f2e076`, đã hợp nhất `main` `53ad683`)
> **Phụ trách lượt đo kỹ thuật:** `@f-ui-core` (`QA06` — chế độ chỉ đo & báo cáo, **không sửa mã ứng dụng**)
> **Tài liệu đối chiếu:** [TRUY_VET_WORKSHOP.md](../course/TRUY_VET_WORKSHOP.md), [EVALUATION.md](../course/EVALUATION.md), [THUC_HANH.md](../context/THUC_HANH.md)

---

## 1. Phạm vi đo và nguyên tắc tách bạch bằng chứng

> **Cảnh báo ranh giới bằng chứng (bắt buộc):**
> - Toàn bộ số đo thời gian, kiểm bản in và kết quả gọi API trong **Mục 2, Mục 3 và Mục 4** dưới đây đều là **`[QA đóng vai / kiểm tự động trên FastAPI thật]`** do người kiểm chạy trực tiếp bằng Chrome thật trên máy chủ FastAPI Python cục bộ.
> - Kết quả chạy kỹ thuật **không thay thế** quan sát trực tiếp giáo viên phổ thông. Hạng mục **Giáo viên thật trải nghiệm bản sửa trên PC & nhận xét ẩn danh** tại **Mục 5** đang ở trạng thái **`Chờ giáo viên thật trải nghiệm`** (không bịa người dùng, không bịa nhận xét hay chữ ký).
> - Phần phiếu giáo viên đã thu tại Workshop (`GV-WS-01`…`GV-WS-03`) hiện vẫn chờ chủ dự án Thuận (`ngocthuan1505`) trích xuất bản ẩn danh đưa vào [TRUY_VET_WORKSHOP.md](../course/TRUY_VET_WORKSHOP.md).

### Điều kiện môi trường chạy thật

| Thông số | Giá trị thực tế trong lượt đo |
|---|---|
| Máy chủ ứng dụng | FastAPI Python thật (`mach_backend.local_workspace:app`, `uvicorn` cổng động cục bộ) |
| Dữ liệu khởi đầu | Thư mục `MACH_DATA_DIR` tạm sạch (tạo mới hoàn toàn), nạp dữ liệu mẫu qua `POST /api/workshop/seed-demo` (`6` đề, `32` câu Ngân hàng, `6` mẫu ma trận, `3` bản chia sẻ) và đính thêm `1` tài liệu PDF 2 trang tự soạn (`Chuyên đề ôn tập Toán học (GV tự soạn).pdf`) để kiểm `UI07`/`BE13`/`UI08`/`BE14` |
| Trình duyệt & khung hình | Chrome thật (Playwright), đo tại `1280×720` và `1440×900` ở cả giao diện Sáng (`light`) và Tối (`dark`) |
| Môi trường mạng / AI | Máy chủ cục bộ `127.0.0.1`, không gắn khóa API trả phí (`AI_GATEWAY_API_KEY=""`, `MACH_SECRETS_FILE` trống) và không chạy sẵn Ollama — kiểm đúng trạng thái máy PC mới cài sạch của giáo viên |
| Thời gian khởi động FastAPI | **`1.385 ms`** (`1,39 s`); nạp dữ liệu mẫu Workshop: **`42 ms`** |
| Lỗi JavaScript / Console | **`0`** `pageerror`, **`0`** `console.error` xuyên suốt toàn bộ 10 bước và 4 tổ hợp màn hình |

---

## 2. Kết quả đo thực tế từng bước `[QA đóng vai / kiểm tự động trên FastAPI thật]`

### 2.1. Luồng Giang (truy vết Workshop dòng 237–247) & Luồng công việc thực trên PC

| Bước | Nhóm luồng | Thao tác thực tế trên Chrome + FastAPI thật | Thời gian đo thật | Kết quả kiểm chứng |
|---|---|---|---:|---|
| **B1** | Luồng Giang (`#home`) | Mở ứng dụng từ trang khởi đầu `#home` (`1280×720` Sáng), kiểm thanh điều hướng và xác nhận đã gỡ `Phòng thi` | **`1.059 ms`** (`1,06 s`) | **Đạt.** Thanh điều hướng gọn (`Trang chủ · Soạn đề · Kho đề · Ngân hàng · Mở rộng`), **`0`** nút `Phòng thi`, `overflowX = false`. |
| **B2** | Luồng Giang (`Kho đề`) | Mở `Kho đề`, lọc tìm `"Đề kiểm tra"` và mở đề cũ (`Đề kiểm tra Tin học 12 — 2 hướng KHMT & Ứng dụng (có câu A–E)`) | **`1.328 ms`** (`1,33 s`) | **Đạt.** Tìm nhanh trong Kho đề, mở đúng bàn soạn với `9` câu hỏi gốc, giữ nguyên `exam.id` (`6e1ad6f4-1820-5203-a6f7-f17b49b18f0b`). |
| **B3** | Luồng Giang (`Ngân hàng`) | Mở `Ngân hàng` (`32` câu sẵn có), bấm `＋ Chèn vào đề` cho 1 câu | **`696 ms`** (`0,70 s`) | **Đạt.** Số câu tăng từ `9 → 10`, câu mới được cấp UUID độc lập (`c419151d-9eb4-47e4-b217-d0f50dab2d01`). |
| **B4** | Luồng Giang (`Đáp án & Lời giải`) | Bật chế độ `Đáp án`, kiểm tra `1. Giải ngắn gọn` và chuyển sang `2. Giải từng bước (Step-by-step)` trên Câu 1 | **`1.807 ms`** (`1,81 s`) | **Đạt.** Hiển thị đúng 1 khung render Markdown + KaTeX sạch (`Δ = b² - 4ac`), **`0`** rò ký tự `**...**` thô, **`0`** `<textarea>` thô khi xem mặc định; chế độ từng bước hiển thị rõ `Bước 1`, `Bước 2`. |
| **B5** | Luồng thực (Sửa & Lưu) | Sửa trực tiếp nội dung Câu 1 trên trình soạn thảo TipTap (thêm đánh dấu `QA06-DA-SUA-TRUC-TIEP`) và chờ tự động lưu vào FastAPI `/api/kv` | **`2.593 ms`** (`2,59 s`) | **Đạt (có 1 ghi nhận kỹ thuật nhẹ).** Giữ nguyên UUID Câu 1 (`173cea34-3e33-510f-b633-39f1975a62d5`), lưu thật xuống SQLite/KV (`revision 24`). *Ghi nhận:* `v` câu tăng `1 → 23` theo từng nhịp gõ phím (xem Mục 3). |
| **B6** | Luồng thực (Xuất bản thật) | Xuất đề vừa sửa qua `POST /api/save-export` cho **cả 2 vai trò (Học sinh & Giáo viên)** và **cả 3 định dạng (HTML, DOCX, PDF)** rồi tải tệp thật về kiểm tra | Xem bảng 2.2 (`68 ms` – `1.081 ms`) | **Đạt 6/6 tệp thật.** Bản Học sinh đạt **`0` rò rỉ** đáp án/lời giải/barem trên cả HTML, DOCX (`word/document.xml`) và PDF (`pypdf`), đồng thời giữ đủ nội dung vừa sửa. |
| **B7** | Luồng thực (`UI07` + `BE13`) | Mở tab `Nguồn` (`UI07`), tick chọn tài liệu nguồn PDF tự soạn; gọi trực tiếp `POST /api/assistant/chat` và `GET /api/exams/{id}/chat/history` trên FastAPI thật | Tab `Nguồn` + `403` consent: **`15 ms`**; `/chat/history`: **`21 ms`**; Chat ngoại tuyến `409`: **`63.424 ms`** | **Đạt hợp đồng quyền & lưu lịch sử; phát hiện độ trễ báo lỗi khi chưa cấu hình AI.** Cổng `sourceSendConsent=false` chặn ngay `HTTP 403` (`15 ms`); `/chat/history` trả `HTTP 200` (`21 ms`); khi `sourceSendConsent=true` trên máy chưa cấu hình khóa/Ollama, hệ thống chờ `63,42 s` rồi trả `HTTP 409` tiếng Việt rõ nguyên nhân (xem Mục 3). |
| **B8** | Luồng thực (`UI08` + `BE14`) | Mở tab `Studio` (`UI08`), tạo lần lượt cả 3 loại học liệu cục bộ từ nguồn đã chọn qua `POST /api/exams/{id}/studio` thật, mở xem `Bài trắc nghiệm nháp` & bật `Xem đáp án gợi ý` | **`1.772 ms`** tổng (`study_guide`: **`221 ms`**, `flashcards`: **`223 ms`**, `draft_quiz`: **`205 ms`**) | **Đạt.** `GET /api/exams/{id}/studio` lưu thật **`3/3`** học liệu trong SQLite; `Bài trắc nghiệm nháp` ánh xạ đúng đáp án chữ cái `B`/`C` (không rơi về `Chưa xác định`); **`0`** thay đổi vào `10` câu của đề đang soạn. |
| **B9** | Đa màn hình PC Sáng/Tối | Đo 4 tổ hợp `1280×720` và `1440×900` × Sáng/Tối trên bàn soạn | `< 150 ms`/lượt đổi giao diện | **Đạt 4/4.** `overflowX = false` ở cả 4 tổ hợp; tờ đề A4 giữ nền giấy trắng rõ ở chế độ Tối (`rgb(255, 255, 255)` trên nền tối `rgb(11, 18, 32)`). |
| **B10** | Mô phỏng mở lại tuần sau | Tải lại hoàn toàn trang (`page.reload()`) và kiểm đối chiếu dữ liệu nạp lại từ FastAPI | **`1.727 ms`** (`1,73 s`) | **Đạt.** Giữ nguyên **100% (`10/10`) UUID** câu hỏi theo đúng thứ tự (gồm cả câu chèn từ Ngân hàng), giữ nguyên đoạn sửa `QA06-DA-SUA-TRUC-TIEP`, và giữ đủ **`3/3`** học liệu Studio đã tạo. |

### 2.2. Bảng kiểm bản xuất thật qua FastAPI Python (`POST /api/save-export`) `[QA đóng vai / kiểm tự động trên FastAPI thật]`

| Định dạng & vai trò | Thời gian tạo | Dung lượng tệp | Kiểm tra nội dung & bảo mật đầu ra |
|---|---:|---:|---|
| **HTML — Bản Học sinh** | `68 ms` | `14.624 B` | `auditExportOutputByRole = PASS`, **`0` rò rỉ** đáp án/lời giải/barem; giữ nguyên đoạn sửa `QA06-DA-SUA-TRUC-TIEP`. |
| **HTML — Bản Giáo viên** | `1.081 ms` | `11.359 B` | `auditExportOutputByRole = PASS`; đủ đáp án và hướng dẫn/lời giải. |
| **DOCX — Bản Học sinh** | `160 ms` | `40.067 B` | Đọc thật `word/document.xml` (`3.013` ký tự): có đoạn vừa sửa, **`0` rò rỉ** (`HƯỚNG DẪN CHẤM`, `ĐÁP ÁN VÀ THANG ĐIỂM`, `ĐỐI CHIẾU GIẢI ĐỘC LẬP`, `Lời giải`, `Đáp án đúng:`). |
| **DOCX — Bản Giáo viên** | `176 ms` | `40.988 B` | Đọc thật `word/document.xml` (`4.073` ký tự): có đoạn vừa sửa, có công thức OMML (`m:oMath = true`), đủ khối đáp án & lời giải. |
| **PDF — Bản Học sinh** | `979 ms` | `113.793 B` | Header `%PDF-` hợp lệ, **`4` trang** (`pypdf` trích `2.805` ký tự): giữ nguyên đoạn vừa sửa, **`0` rò rỉ** đáp án/lời giải/barem. |
| **PDF — Bản Giáo viên** | `765 ms` | `140.291 B` | Header `%PDF-` hợp lệ, **`6` trang** (`pypdf` trích `4.322` ký tự): giữ nguyên đoạn vừa sửa, đủ đáp án & lời giải/hướng dẫn chấm. |

*Tổng thời gian thao tác hoàn tất chuỗi lõi không gọi AI ngoài (B1 + B2 + B3 + B4 + B5 + B6 xuất 6 tệp + B8 tạo 3 học liệu Studio + B10 mở lại): khoảng **`14,2 giây`** (chỉ tính thời gian phản hồi máy; khi người thật đọc/suy nghĩ sẽ cộng thêm thời gian đọc đề).*

---

## 3. Lỗi / điểm vướng phát hiện trung thực & đánh giá khả năng tự thao tác `[QA đóng vai / kiểm tự động trên FastAPI thật]`

### 3.1. Các điểm vướng ghi nhận trung thực trong lượt chạy (không sửa mã trong phạm vi `QA06`)

| Mức độ | Vị trí / bước | Hiện tượng đo được thực tế | Tác động tới giáo viên mới |
|---|---|---|---|
| **Trung bình (UX chờ)** | Bước 7 — Gọi `POST /api/assistant/chat` khi máy PC sạch chưa nhập khóa AI và không bật Ollama | Backend trả đúng mã `HTTP 409` và thông báo tiếng Việt rõ ràng (`"Không kết nối được Ollama cục bộ: All connection attempts failed"`), **nhưng mất `63,42 s` (`63.424 ms`)** thử lần lượt chuỗi dự phòng trước khi trả về. | Giáo viên mới mở app lần đầu chưa thiết lập `Kết nối AI` nếu gõ chat ngay sẽ phải chờ hơn 1 phút mới thấy báo lỗi -> dễ lầm tưởng ứng dụng bị treo. Khuyến nghị (chỉ ghi nhận, không sửa mã ở `QA06`): kiểm nhanh trạng thái kênh khả dụng/timeout ngắn hơn cho Ollama localhost khi từ chối kết nối (`ECONNREFUSED`). |
| **Nhẹ (kỹ thuật lưu)** | Bước 5 — Gõ liên tục chuỗi 23 ký tự trực tiếp vào TipTap (`.stem-editor`) | Phiên bản câu hỏi tăng liên tục từ `v1` lên `v23` (`revision 24`), giữ đúng 100% UUID và nội dung, không gây lỗi lưu hay mất chữ. | Không ảnh hưởng trực tiếp thao tác giáo viên, nhưng tăng số bước phiên bản câu nhanh khi gõ rời rạc; đáng theo dõi nếu dùng lịch sử câu dài. |
| **Nhẹ (hướng dẫn người mới)** | Bước 7–8 — Phân biệt `Nguồn` (`UI07`) với `Studio` (`UI08`) và cờ `Dùng AI mở rộng` | Tab `Nguồn` và `Studio` đặt gọn ngay dưới nhóm tab sidebar (`Mục lục · Mẫu đề thi · Nguồn · Studio`), tạo học liệu Studio cục bộ cực nhanh (`205–223 ms`) không cần AI ngoài. Khi bật `Dùng AI mở rộng`, hệ thống chặn `403` nếu chưa cấp quyền gửi nguồn. | Người mới dùng lần đầu có thể cần 1 dòng chú thích ngắn để biết: chế độ mặc định của `Studio` chạy tức thì tại máy từ nguồn đã tick, còn nút `Dùng AI mở rộng` hoặc `Hỏi AI` cần bật quyền gửi nguồn và đã cấu hình kênh AI. |

### 3.2. Nhận xét kỹ thuật về số lần cần trợ giúp cho người mới

- **Trong lượt đóng vai QA (không cấu hình khóa AI ngoài):**
  - Luồng lõi **Mở app → Kho đề → Ngân hàng → Bật Đáp án / Giải từng bước → Sửa câu & lưu → Xuất HTML/DOCX/PDF HS & GV → Chọn Nguồn & tạo 3 học liệu Studio → Tải lại trang**: **`0` lần cần trợ giúp**, mọi nút lõi đều có nhãn tiếng Việt rõ và phản hồi dưới `2,6 s`/thao tác.
  - Riêng nhánh **gửi câu hỏi vào Trợ lý AI trên máy mới cài chưa bật khóa AI / Ollama**: ước tính **`1` điểm người mới dễ cần trợ giúp** (cần biết mở `Công cụ → Kết nối AI` để chọn kênh trước, tránh chờ `~63 s` rồi mới thấy thông báo Ollama cục bộ chưa chạy).

---

## 4. Bảng đối chiếu Trước (Workshop) vs Sau (`3f2e076`)

| Mã truy vết Workshop | Vấn đề ghi nhận tại Workshop (`TRUY_VET_WORKSHOP.md`) | Hiện trạng trước sửa (Workshop) | Kết quả sau sửa trên `3f2e076` `[QA đóng vai / kiểm tự động]` | Phần còn chờ xác nhận ngoài kỹ thuật |
|---|---|---|---|---|
| **WS-2.7b (1–4)** | Giang hỏi phân biệt Kho đề / Ngân hàng / Phòng thi; nhận xét quá nhiều nút; đề mẫu thiếu lời giải chi tiết & lỗi Markdown | Có nút Phòng thi gây rối; header nhiều nút; lời giải lộ ký tự `**` thô và lặp 3 khối (`A1`) | **Đã gỡ hoàn toàn `Phòng thi`** (`0` nút trên web, `/api/rooms` trả `410`); top-rail gọn còn `Trang chủ · Soạn đề · Kho đề · Ngân hàng · Mở rộng`; lời giải mặc định chỉ còn **1 khung Markdown + KaTeX sạch**, tách rõ `1. Giải ngắn gọn` và `2. Giải từng bước` (`qa06-flow1-solutions-1280x720.png`). | **Chờ giáo viên thật** đánh giá độ dễ hiểu nhãn nút khi tự thao tác trên PC. |
| **WS-2.5a / WS-2.5c** | Thầy góp ý đồng nhất giao diện 3 màn hình và ẩn thông tin đơn vị hành chính mặc định trên web | Ma trận và Bàn soạn lệch theme; hiện mặc định tên Sở/Trường/Tổ chuyên môn trên web và lộ `• BẢN DEMO` trong Kho đề | Đồng nhất token Sáng/Tối ở `1280×720` & `1440×900` (`4/4` không tràn ngang, Kho đề Dark Mode đạt WCAG AA `>= 4,5:1`, lọc sạch `• BẢN DEMO`); tiêu đề hành chính ẩn mặc định trên web (`+ Tiêu đề hành chính`) và chỉ đưa đầy đủ vào bản xuất. | **Chờ giáo viên thật** đánh giá trực quan trên màn hình lớp/trường. |
| **WS-2.5f / WS-2.3a** | Thầy góp ý hiển thị song song 2 lời giải độc lập; phân loại chuẩn tránh báo khớp giả | Tự luận có chữ bị gắn `matched=True`; UI chỉ hiện 1 khối lẫn lộn và báo sai màu khi `uncertain` | Backend `BE02` tách 3 mức (`matched`/`mismatch`/`inconclusive`) + `modelFamily`; UI `UI01` hiển thị 2 cột song song cho GV và nút `Sửa câu / Kiểm lại độc lập / Sinh lại câu này`; bản HS lọc sạch `0%`. | **Chờ giáo viên bộ môn** thẩm định chất lượng sư phạm của lời giải 2 AI trên đề thật. |
| **WS-2.5g / WS-2.2b** | Thầy và phản biện yêu cầu gắn nguồn sâu xuống đúng trang/đoạn và chọn bộ nguồn kiểu NotebookLM | Mới gắn nguồn theo chương chung; chưa có khu vực chọn nhiều nguồn & Studio học liệu | Đã tích hợp tab `Nguồn` (`UI07`) + trích dẫn `[1]`/`[2]` nhảy đúng trang/mục từ `BE13` + cổng quyền gửi nguồn `403` cô lập theo từng đề; tích hợp tab `Studio` (`UI08` + `BE14`) tạo nhanh `Đề cương`, `Thẻ lật`, `Bài trắc nghiệm nháp` (`~0,2 s`) mà không ghi đè đề (`qa06-flow2-studio-sources-1440x900.png`). | **Chờ giáo viên thật** thử tải học liệu trường học của chính mình và đánh giá mức hữu ích. |
| **WS-2.4b / WS-2.5j** | Lỗi lệch định dạng khi xuất bản in Word / PDF | Trôi tiêu đề, lỗi `409` giả ở gói PDF, mồ côi ngữ liệu | Xuất thật qua FastAPI trên đề vừa sửa: HTML (`68 ms`), DOCX (`160 ms`, OMML bản GV), PDF (`979 ms`, `4` trang HS / `6` trang GV) đều hợp lệ, giữ đoạn sửa và **`0` rò rỉ bản Học sinh**. | Đã kiểm Word desktop & XeLaTeX ở `BE08`; **chờ giáo viên thật** in thử trên máy in phòng giáo vụ. |
| **WS-2.1b** | Xóa/điều hướng ở biên câu dễ phá cấu trúc hoặc mất dữ liệu | Backspace/Delete có nguy cơ gộp ngầm câu tự luận/trả lời ngắn đang có lời giải, barem, điểm | `UI04` + bản vá Lỗi 6 (`bb8863b`) chặn tuyệt đối gộp ngầm khi câu có lời giải/barem/đáp án/điểm/ngữ liệu, Undo/Redo & reload bảo toàn `100%` UUID (`10/10` UUID khớp sau tải lại ở Bước 10). | Gộp câu tự do xuyên nhiều câu & di động giữ đúng phạm vi hoãn `F01`. |

---

## 5. Phần dành cho Giáo viên thật trải nghiệm PC & Nhận xét ẩn danh (`Chờ giáo viên thật trải nghiệm`)

> **Trạng thái hiện tại:** **`Chờ giáo viên thật trải nghiệm`** (chưa có phiên quan sát giáo viên thật nào trên bản `3f2e076`; phần phiếu giáo viên Workshop trước đó `GV-WS-01`…`GV-WS-03` cũng đang chờ Thuận cung cấp bản trích xuất ẩn danh tại [TRUY_VET_WORKSHOP.md](../course/TRUY_VET_WORKSHOP.md)).
> **Quy tắc điền biểu mẫu:** Giữ mã ẩn danh (`GV-PC-01`, `GV-PC-02`, `GV-PC-03`…), không ghi họ tên thật, email cá nhân hay tên trường/đề nội bộ chưa được phép công khai.

### 5.1. Kịch bản chuẩn hướng dẫn cho phiên giáo viên thật trên PC (dự kiến 15–20 phút/người)

1. Mở ứng dụng tại `#home` trên PC Windows (`1280×720` hoặc `1440×900`), không giải thích trước vị trí nút.
2. Vào **Kho đề** tìm và mở 1 đề có sẵn; vào **Ngân hàng** chèn 1 câu vào đề.
3. Bật **Đáp án**, xem **Lời giải chi tiết** & **Giải từng bước**, sau đó sửa trực tiếp 1 câu hỏi (có công thức nếu là môn Tự nhiên).
4. Xuất thử **Bản Học sinh** và **Bản Giáo viên** (Word hoặc PDF), tự mở tệp kiểm tra xem có sẵn sàng in phát cho lớp hay không.
5. Thử mở tab **Nguồn** chọn 1 tài liệu và tạo 1 học liệu nháp ở tab **Studio** (`Đề cương` hoặc `Thẻ lật`).
6. Đóng tab trình duyệt hoặc tải lại trang (mô phỏng mở lại đề sau 1 tuần) để kiểm tra dữ liệu còn nguyên.

### 5.2. Bảng ghi chép phiên thử nghiệm giáo viên thật (để trống chờ thực địa)

| Mã ẩn danh | Cấp / môn dạy | Ngày thử & cấu hình PC | Thời gian hoàn thành thực tế | Số lần cần trợ giúp | Lỗi / điểm vướng gặp phải | Đánh giá bản in (HS/GV) | Nhận xét ẩn danh & đề xuất |
|---|---|---|---:|---:|---|---|---|
| `GV-PC-01` | *Chờ giáo viên thật trải nghiệm* | — | — | — | — | — | — |
| `GV-PC-02` | *Chờ giáo viên thật trải nghiệm* | — | — | — | — | — | — |
| `GV-PC-03` | *Chờ giáo viên thật trải nghiệm* | — | — | — | — | — | — |

---

## 6. Ảnh chụp bằng chứng lượt đo kỹ thuật `[QA đóng vai / kiểm tự động trên FastAPI thật]`

Các ảnh chụp thực tế của lượt đo trên `3f2e076` (đã đính kèm trong bản bàn giao kiểm định `@f-verifier`, không đưa tệp nhị phân tạm vào thư mục nguồn):

1. `qa06-flow1-solutions-1280x720.png` — Bàn soạn tại `1280×720` Sáng sau khi mở đề từ Kho đề, chèn câu từ Ngân hàng (`10` câu), bật `Đáp án` và mở `2. Giải từng bước (Step-by-step)` hiển thị KaTeX sạch (`Δ = b² - 4ac`), `0` nút Phòng thi.
2. `qa06-flow2-studio-sources-1440x900.png` — Bàn soạn tại `1440×900` sau khi lưu chỉnh sửa Câu 1 (`QA06-DA-SUA-TRUC-TIEP`), chọn nguồn ở tab `Nguồn` (`UI07`), tạo đủ `3` học liệu `Studio` (`UI08`/`BE14` thật trên FastAPI) và mở `Bài trắc nghiệm nháp` kèm `Đáp án gợi ý: B / C` không ghi đè đề chính.
