# Báo cáo rà soát lỗi hệ thống (`proj_VA_soandethi`)

> **Ngày kiểm tra:** 03/12/2026  
> **Phạm vi:** Kiểm tra tĩnh (`node --check`, `python -m compileall`, `ruff check`) và đọc mã nguồn trực tiếp Frontend + Backend (chỉ ghi nhận lỗi, chưa chỉnh sửa code).

---

## 1. Luồng Ma trận & Soạn đề không cần cấu hình (Zero-config AI)

### 1.1. Nút "Soạn đề theo ma trận" bỏ qua chỉnh sửa chưa lưu trên form ma trận
- **Vị trí:** `app.js` (dòng 630)
- **Hiện tượng:** Trong `showMatrix()`, sự kiện `onclick` của `#open-matrix-synthesis` gọi trực tiếp `openMatrixSynthesis(mvpContext)` mà không đọc dữ liệu hiện tại từ `#matrix-form` và không tự động xác nhận `matrixConfirmed = true`.
- **Hệ quả:** Nếu người dùng chỉnh số câu/chủ đề trong bảng ma trận rồi bấm ngay nút **Soạn đề theo ma trận** (chưa tích xác nhận và bấm *Lưu ma trận*), thay đổi bị bỏ qua và `openMatrixChat` đẩy người dùng quay lại form ma trận trong panel chat.

### 1.2. Rào cản xác nhận (`consent`) vẫn chặn luồng tự động soạn
- **Vị trí:** `matrix-synthesis.js` (dòng 1060), `backend/src/mach_backend/auto_create.py` (dòng 1674–1684)
- **Hiện tượng:** `auto_create_exam` trả về `400 consent_required` khi `consentGiven=False` và `workspace_ai_consent=False`. Ở luồng thủ công/modal của `openMatrixSynthesis`, `#matrix-start` vẫn chặn nếu `#matrix-consent` chưa được đánh dấu.

### 1.3. Chế độ `provider_name == "agy"` khóa cứng không cho fallback sang tầng dưới
- **Vị trí:** `backend/src/mach_backend/auto_create.py` (dòng 1080–1087)
- **Hiện tượng:** Trong `_build_auto_router()`, khi `provider_name == "agy"` (`agy_only`), hệ thống gán cứng `has_gemini = False`, `has_ds = False`, `local_model = ""`.
- **Hệ quả:** Nếu AGY CLI gặp lỗi, timeout hoặc hết quota trong lượt `auto-create`, router không có kênh dự phòng (DeepSeek / Gemini / Ollama) để tự động chuyển tiếp.

### 1.4. Gemini bị bỏ qua nếu có API key nhưng chưa bật cờ `gemini_free_tier`
- **Vị trí:** `backend/src/mach_backend/auto_create.py` (dòng 1089–1091)
- **Hiện tượng:** Điều kiện `has_gemini` yêu cầu đồng thời `gemini_key` và `gemini_free_tier == True`. Nếu server/môi trường chỉ thiết lập key mà chưa bật cờ `freeTierConfirmed`, Gemini bị loại khỏi chuỗi dự phòng.

### 1.5. Danh sách model Gemini chưa đồng nhất giữa các module
- **Vị trí:** `backend/src/mach_backend/poc_connections.py` (dòng 248–253), `backend/src/mach_backend/gemini_model.py` (dòng 25–33)
- **Hiện tượng:** `poc_connections.py` tự động chuyển các cấu hình cũ `gemini-2.5-flash` / `gemini-2.5-pro` sang `gemini-3.6-flash`, nhưng `gemini_model.py` vẫn giữ 2 model này trong `GEMINI_MODELS`, đồng thời `auto_create.py` và `local_workspace.py` vẫn ánh xạ `gemini_pro` sang `"gemini-2.5-pro"`.

---

## 2. Giao diện Chat & Luồng tiến độ AI

### 2.1. AGY CLI trong `chat_stream` chỉ phát nhịp chờ trống, chưa stream nội dung suy nghĩ
- **Vị trí:** `backend/src/mach_backend/local_workspace.py` (dòng 2223–2256)
- **Hiện tượng:** `chat_stream` gọi `AgyCliModel(...)` ở chế độ không stream (`stream=False`), mỗi 10 giây chỉ gửi frame `status` với `phase: "waiting"` (không có `text` hay `thought` chi tiết), rồi khi chạy xong mới cắt `text_msg` thành từng đoạn 48 ký tự để giả lập stream.

### 2.2. Tồn tại hai luồng UI tiến độ song song trong `matrix-synthesis.js`
- **Vị trí:** `matrix-synthesis.js` (dòng 422–447 và dòng 759–848)
- **Hiện tượng:** Tệp `matrix-synthesis.js` (1.667 dòng) duy trì 2 giao diện tiến độ khác nhau: `runAutoCreateExam` dùng `AUTO_CREATE_STEPS` + `Thoughts`, còn `openMatrixSynthesis` dùng `renderLiveTelemetryHTML` + `#matrix-trace` và vẫn hiển thị dòng kỹ thuật `Sinh bằng ... · kiểm bằng ...` ở phần mở đầu.

---

## 3. Nguồn học liệu & Tìm kiếm Notebook (`notebook-search.js`)

### 3.1. Tham chiếu mảng `results` trong modal Khám phá nguồn bị lệch sau khi nhập
- **Vị trí:** `notebook-search.js` (dòng 76–102)
- **Hiện tượng:** Hàm `explore()` giữ tham chiếu `const results = run.data.results;` lúc mở modal. Sau khi submit, dòng 91 lọc lại `run.data.results = run.data.results.filter(...)`, nhưng các checkbox trong DOM vẫn giữ `value="${i}"` trỏ vào mảng `results` cũ. Ngoài ra, nút submit giữ nhãn `'Đã xử lý'` ngay cả khi người dùng tích lại các mục lỗi để thử nhập lại.

### 3.2. Chuyển đề khi đang nhập nguồn từ sidebar
- **Vị trí:** `notebook-search.js` (dòng 48–55)
- **Hiện tượng:** Khi bấm nút Nhập nhanh (`[data-import-search]`), `c.render()` chạy lại ngay sau khi đặt `run.importBusy = true`, làm mất tham chiếu DOM cục bộ cũ; nếu người dùng chuyển sang đề khác trong lúc đang tải, trạng thái tiến độ của đề cũ không được đồng bộ lại đúng nút khi quay về trước lúc kết thúc.

---

## 4. Soạn thảo tờ giấy & Trích dẫn (`paper-flow.js`, `citation-popover.js`)

### 4.1. Không thể gộp 2 câu trắc nghiệm trống bằng `Backspace` / `Delete`
- **Vị trí:** `paper-flow.js` (dòng 46–54)
- **Hiện tượng:** `canMergeQuestions(prevQ, curQ)` trả về `false` ngay ở dòng 49 nếu `pType` hoặc `cType` là `'mcq'` hoặc `'truefalse'`, trước khi kiểm tra các phương án có nội dung hay không ở dòng 50. Do đó 2 câu mới thêm (mặc định là `mcq` với 4 ô trống) không thể gộp nội dung bằng phím `Backspace`/`Delete`.

### 4.2. Biến `caret` thừa trong xử lý phím `Delete`
- **Vị trí:** `paper-flow.js` (dòng 322–326)
- **Hiện tượng:** `const caret = editor.state.selection.to;` được lưu lại trước khi xóa `nextQ` nhưng không được sử dụng (`void caret;`), thay vào đó con trỏ luôn đặt về `'end'`.

### 4.3. Bắt sự kiện `pointerenter`/`pointerleave` với `capture: true` ở `citation-popover.js`
- **Vị trí:** `citation-popover.js` (dòng 215–228)
- **Hiện tượng:** Vì đăng ký trên `document` với `capture: true`, `pointerleave` có thể kích hoạt `scheduleClose()` khi con trỏ di chuyển giữa các phần tử con bên trong `.citation-chip` nếu không kiểm tra `relatedTarget`.

---

## 5. Kết quả kiểm tra tĩnh đã chạy

| Kiểm tra | Lệnh | Kết quả |
| --- | --- | --- |
| Cú pháp JS | `node --check` trên toàn bộ `*.js` thư mục gốc | Đạt (0 lỗi) |
| Biên dịch Python | `python -m compileall -q src\mach_backend` | Đạt (0 lỗi) |
| Lint lỗi nghiêm trọng Python | `ruff check --no-cache src\mach_backend --select F,B,E4,E7,E9,W6` | Đạt (`All checks passed!`) |
| Kiểm thử `pytest` / `node --test` | Chạy trong sandbox | Bị giới hạn quyền ghi SQLite / `mkdtemp` trong `AppData\Local\Temp` (`sqlite3.OperationalError` / `EPERM`) |
