# Báo cáo rà soát lỗi hệ thống — Đợt 2 (`proj_VA_soandethi`)

> **Ngày kiểm tra:** 04/12/2026  
> **Phạm vi:** Rà soát bổ sung các module `gemini_model.py`, `connections.js`, `editor.js`, `notebook_sources.py` (chỉ ghi nhận lỗi, không chỉnh sửa code).

---

## 1. Lỗi logic Fallback & Danh sách Model Gemini (`gemini_model.py`, `connections.js`)

### 1.1. `gemini_model_candidates()` mất fallback khi gọi từ model cao hơn hoặc `gemini-2.5-*`
- **Vị trí:** `backend/src/mach_backend/gemini_model.py` (dòng 25–26, 105–108)
- **Hiện tượng:** `GEMINI_FALLBACK_MODELS` đang xếp theo thứ tự `("gemini-3.6-flash", "gemini-3.8-flash", "gemini-4-hydrogen")` và hàm dùng lát cắt `GEMINI_FALLBACK_MODELS[index:]`.
- **Hệ quả:**
  - Khi `auto_create.py` / `local_workspace.py` gọi `gemini_hydrogen` (`"gemini-4-hydrogen"`), `index` ở cuối tuple nên kết quả chỉ trả về `("gemini-4-hydrogen",)` — không hạ model về `gemini-3.8-flash` hay `gemini-3.6-flash` khi gặp lỗi.
  - Khi gọi `gemini_pro` (`"gemini-2.5-pro"`), tên model không nằm trong `GEMINI_FALLBACK_MODELS` nên cũng trả về `("gemini-2.5-pro",)` — không có fallback.

### 1.2. Bảng phân vai model trên UI lệch với thứ tự chạy thực tế ở Backend
- **Vị trí:** `connections.js` (dòng 121–162)
- **Hiện tượng:** `renderRoleRoutingTableHTML()` vẫn fallback hiển thị `'gemini-2.5-flash'` (dòng 121) và hiển thị thứ tự ưu tiên cho `M01 · M02` / `M04` chưa khớp với chuỗi `FixedTaskRouter.candidate_chain` thực tế trong `ai_router.py` (`AGY → DeepSeek → Gemini → Ollama`).

### 1.3. Mục cấu hình Gemini bị ẩn khi chọn AGY hoặc DeepSeek
- **Vị trí:** `connections.js` (dòng 267)
- **Hiện tượng:** `<section class="settings-section" data-poc-provider="gemini" ... hidden>` chỉ hiển thị khi `route-generate` hoặc `route-check` bằng `'gemini'`. Khi dùng cấu hình ưu tiên AGY/DeepSeek nhưng muốn nạp khóa dự phòng Gemini, form nhập khóa Gemini bị ẩn.

---

## 2. Lỗi Trình soạn thảo (`editor.js`)

### 2.1. Nguy cơ `TypeError` khi mount editor cho `rubric` hoặc `option` nếu mảng bị thiếu
- **Vị trí:** `editor.js` (dòng 136)
- **Hiện tượng:** Trong `createEditor(container)`, biểu thức `q.rubric[index]?.text` và `q.options[index]` truy cập chỉ số trực tiếp trước dấu `?.` (`q.rubric` không có `?.` trước `[index]`, khác với `pendingRichPreviewHTML` ở dòng 149 dùng `q.rubric?.[index]?.richDoc`).
- **Hệ quả:** Nếu dữ liệu câu hỏi có `q.rubric` hoặc `q.options` là `undefined`/`null`, hàm sẽ ném `TypeError` và làm gián đoạn quá trình mount editor.

---

## 3. Lỗi Đọc nguồn PDF từ Web (`notebook_sources.py`)

### 3.1. Link PDF không có đuôi `.pdf` bỏ qua kiểm tra PDF scan rỗng
- **Vị trí:** `backend/src/mach_backend/notebook_sources.py` (dòng 232–240)
- **Hiện tượng:** Khác với nhánh Google Drive (dòng 180–183) và nhánh URL có đuôi `.pdf` (dòng 218–219), nhánh phát hiện PDF theo `content-type: application/pdf` hoặc magic bytes `%PDF-` trả về thẳng mà không kiểm tra `if not any(str(page.get("text", "")).strip() for page in pages)`.
- **Hệ quả:** Nếu gặp PDF scan không có lớp text, API vẫn trả thành công (`200 OK`) với danh sách trang rỗng thay vì báo lỗi `422` để người dùng OCR.

### 3.2. Từ chối định dạng `text/markdown`
- **Vị trí:** `backend/src/mach_backend/notebook_sources.py` (dòng 247–248)
- **Hiện tượng:** Điều kiện `elif media_type != "text/plain": raise HTTPException(415, ...)` khiến các tệp Markdown trả về `Content-Type: text/markdown` (khi URL không kết thúc bằng `.md`) bị từ chối với mã `415`.
