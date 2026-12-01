# Hướng dẫn show source code khi Workshop

Tài liệu tóm tắt thứ tự mở tệp, tác dụng từng tệp và điểm nhấn kỹ thuật để trình bày source code nhanh gọn trong buổi workshop (ưu tiên trọng tâm **Python** ở `backend/src/mach_backend/`).

---

## 1. Sơ đồ tổng quan kiến trúc (Chiếu 30 giây đầu)

```mermaid
flowchart LR
    UI["Frontend (HTML/CSS/JS thuần)\nindex.html, app.js, workbench.js"] --> API["Backend FastAPI (Python)\nlocal_workspace.py"]
    API --> Store["SQLite + Revision Lock\nworkspace_store.py"]
    API --> Creds["Khóa DPAPI Windows\nlocal_credentials.py"]
    API --> Router["AI Router M01-M11\nai_router.py"]
    Router --> AGY["AGY CLI Sandbox\nagy_cli_model.py"]
    Router --> Matrix["Agent Ma trận & Tự động\nmatrix_agent.py, auto_create.py"]
    Router --> Check["Giải mù & Sửa vùng\nworkspace_check.py, poc_scoped_patch.py"]
    API --> Exam["Phòng thi & Ngân hàng\nexam_rooms.py, question_bank.py"]
    API --> Export["Xuất Word OMML & OMR\nword_export.py, omr_sheet.py"]
```

---

## 2. Thứ tự mở các tệp theo 6 nhóm

### Nhóm A · Xương sống Backend Python (Mở đầu tiên)
| Tệp | Quy mô tham khảo | Tác dụng chính khi giải thích cho thầy |
|---|---:|---|
| `backend/pyproject.toml` | Khai báo dự án | Quản lý môi trường Python bằng `uv`, các thư viện `fastapi`, `pydantic`, `httpx`, `python-docx` và bộ kiểm tra `pytest`, `ruff`, `ty`. |
| `backend/src/mach_backend/local_workspace.py` | 2.965 dòng | **Trái tim ứng dụng FastAPI**: tập trung toàn bộ API cho bàn soạn đề A4, chat/stream SSE, lập/duyệt ma trận, đọc học liệu, xuất đề và quản trị kết nối. |
| `backend/src/mach_backend/workspace_store.py` | 411 dòng | Lưu trữ SQLite cục bộ, kiểm soát phiên bản (`revision`, `If-Match`) để chống ghi đè mất dữ liệu khi sửa hoặc sinh đề đồng thời. |
| `backend/src/mach_backend/team_workspace.py` & `backend/src/mach_backend/team_accounts.py` | 398 & 164 dòng | Hỗ trợ nhiều tài khoản giáo viên, phân quyền quản trị/thành viên và cô lập kho đề theo từng người dùng. |
| `backend/src/mach_backend/local_credentials.py` | 104 dòng | Mã hóa khóa AI cục bộ trên Windows bằng **DPAPI CurrentUser** (không lưu khóa dạng rõ, không ghi khóa vào JSON đề thi hay bản sao lưu). |

---

### Nhóm B · Kiến trúc AI, Sinh đề theo ma trận & Chống ảo giác (Trọng tâm thuyết phục)
| Tệp | Quy mô tham khảo | Tác dụng chính khi giải thích cho thầy |
|---|---:|---|
| `backend/src/mach_backend/ai_router.py` | 897 dòng | **Bộ điều phối 11 đầu việc vi mô (`M01`–`M11`)** (`FixedTaskRouter`), phân loại câu dễ/khó, ngắt mạch tự động (`CircuitBreaker`) và chuẩn hóa yêu cầu gọi công cụ. |
| `backend/src/mach_backend/agy_cli_model.py` | 941 dòng | Adapter gọi **AGY CLI** trong hộp cát thư mục tạm trống, lọc bỏ biến môi trường nhạy cảm, ép JSON Schema và giới hạn tiến trình. |
| `backend/src/mach_backend/matrix_agent.py` | 1.359 dòng | Vòng lặp Agent sinh đề theo ma trận: chia lô nhỏ, kiểm tra schema/tổng điểm/bằng chứng nguồn, gọi giải mù và đối chiếu lời giải trước khi trả giáo viên duyệt. |
| `backend/src/mach_backend/workspace_agent.py` | 1.576 dòng | Nối vòng `matrix_agent` với job nền, ghi trace từng lượt gọi AI, giữ ngân sách cuộc gọi và hỗ trợ dừng sớm có checkpoint. |
| `backend/src/mach_backend/auto_create.py` | 1.836 dòng | Luồng **Tự động 1 chạm (`Plan → Swarm → Goal`)**: tự đề xuất ma trận, sinh song song nhiều lô bằng `asyncio.gather` + `Semaphore`, rà tổng điểm 10,00 và tự sửa câu lỗi. |
| `backend/src/mach_backend/workspace_check.py` | 330 dòng | **Bộ giải mù độc lập**: chỉ gửi thân câu và các lựa chọn (tuyệt đối không gửi đáp án đã lưu) để AI tự giải lại, phát hiện câu sai hoặc có nhiều đáp án. |
| `backend/src/mach_backend/poc_scoped_patch.py` | 1.013 dòng | Sửa cục bộ đúng câu/phần được bôi đen, giữ nguyên UUID và nội dung ngoài vùng chọn, trả bản xem trước để giáo viên xác nhận mới ghi vào đề. |
| `backend/src/mach_backend/ai_safety.py` | 327 dòng | Chống Prompt Injection bằng thẻ `<untrusted_source_document>`, che giấu bí mật khỏi trace/log, kiểm soát trần chi phí và làm sạch LaTeX/HTML. |
| `backend/src/mach_backend/poc_connections.py` | 1.431 dòng | Quản lý cấu hình, phân công kênh theo tác vụ (`routes.generate`, `routes.check`) và kiểm tra sức khỏe các kênh AI (`AGY CLI`, `Gemini`, `DeepSeek`, `Ollama`). |

---

### Nhóm C · Học liệu, Truy xuất nguồn (RAG) & Nhập ma trận
| Tệp | Quy mô tham khảo | Tác dụng chính khi giải thích cho thầy |
|---|---:|---|
| `backend/src/mach_backend/hybrid_retrieval.py` | 865 dòng | Đánh chỉ mục và tìm kiếm đoạn tài liệu kết hợp (BM25/FTS5 + xếp hạng) để AI sinh câu hỏi bám đúng trang giáo viên chọn. |
| `backend/src/mach_backend/local_documents.py` | 2.165 dòng | Trích xuất văn bản/bảng/hình ảnh cục bộ từ Word (`.docx`), PDF, PowerPoint (`.pptx`), Markdown/Text ngay tại máy. |
| `backend/src/mach_backend/matrix_import.py` & `backend/src/mach_backend/exam_planning.py` | 1.790 & 562 dòng | Đọc bảng ma trận từ tệp/ảnh, chuẩn hóa 4 mức nhận thức GDPT 2018 (Nhận biết / Thông hiểu / Vận dụng / Vận dụng cao) và tính chia tổng 10,00 điểm bằng `Decimal` trong Python. |
| `backend/src/mach_backend/curriculum_sources.py` & `backend/src/mach_backend/lesson_catalog.py` | 624 & 10.095 dòng | Danh mục bài học SGK (Kết nối tri thức) và ánh xạ nguồn chuẩn theo môn/lớp/tập. |

---

### Nhóm D · Phòng thi, Ngân hàng câu hỏi, Phân tích & Xuất bản in
| Tệp | Quy mô tham khảo | Tác dụng chính khi giải thích cho thầy |
|---|---:|---|
| `backend/src/mach_backend/exam_rooms.py` | 3.997 dòng | **Phòng thi & giao bài trực tuyến**: tạo phòng thi, sinh mã đề đảo câu/đảo đáp án, phát đề học sinh, chấm điểm tự động và tổng hợp bảng điểm. |
| `backend/src/mach_backend/question_bank.py` | 942 dòng | Quản lý ngân hàng câu hỏi cá nhân/kho dùng chung, lọc theo môn/chủ đề/mức nhận thức và chọn lắp vào đề. |
| `backend/src/mach_backend/exam_analytics.py` | 633 dòng | Thống kê phổ điểm, độ khó, độ phân cách và tỉ lệ đúng theo từng câu/chủ đề sau khi học sinh nộp bài. |
| `backend/src/mach_backend/word_export.py` & `backend/src/mach_backend/math_word.py` | 1.146 & 235 dòng | Xuất tệp Word (`.docx`) chuẩn bản in, chuyển công thức LaTeX sang **OMML** để chỉnh sửa được trực tiếp trong Microsoft Word. |
| `backend/src/mach_backend/export_preflight.py` | 1.704 dòng | Kiểm tra tiền xuất bản (khổ giấy, lề, thiếu đáp án, sai tổng điểm, công thức lỗi) trước khi tải bản in. |
| `backend/src/mach_backend/omr_sheet.py` & `backend/src/mach_backend/exam_spec_export.py` | 647 & 2.163 dòng | Tạo phiếu tô trắc nghiệm (OMR) và xuất bảng ma trận – bản đặc tả kèm đề thi. |

---

### Nhóm E · Giao diện Frontend (HTML / CSS / JS thuần)
| Tệp | Quy mô tham khảo | Tác dụng chính khi giải thích cho thầy |
|---|---:|---|
| `index.html` | Trang đơn (SPA) | Khung giao diện chính gồm Trang chủ, Bàn soạn A4, Kho đề, Ngân hàng, Phòng thi, Phân tích và Công cụ giảng dạy. |
| `app.js` | 1.132 dòng | Điều phối trạng thái đề thi trên trình duyệt, tự động lưu kèm `revision`, lịch sử undo/redo và gọi API backend. |
| `home.js` | 1.762 dòng | Màn hình Trang chủ: khởi tạo đề mới, mở nhanh danh mục SGK/đề mẫu và gợi ý tác vụ. |
| `exam-rooms.js` | 3.448 dòng | Giao diện quản lý phòng thi phía giáo viên và màn hình làm bài/nộp bài phía học sinh. |
| `workbench.js` & `matrix-synthesis.js` | 737 & 1.425 dòng | Khung Trợ lý AI chat SSE, thẻ đề xuất chèn câu hỏi vào đề và theo dõi tiến trình sinh đề theo ma trận / Tự động 1 chạm. |
| `connections.js` | 240 dòng | Giao diện thiết lập kết nối AI, chọn kênh theo tác vụ và kiểm tra trực tiếp từng kênh. |

---

### Nhóm F · Kiểm thử tự động & CI
- `backend/tests/test_agy_auto_create.py` — Kiểm thử hộp cát AGY CLI, định tuyến đa tầng và luồng Tự động 1 chạm.
- `backend/tests/test_exam_rooms.py` — Kiểm thử nghiệp vụ mở phòng thi, đảo đề và chấm điểm.
- `backend/tests/test_word_export.py` — Kiểm thử xuất tệp Word (`.docx`) và chuyển đổi công thức toán OMML.
- `.github/workflows/ci.yml` — Quy trình CI kiểm tra tự động `ruff`, `ty`, `pytest` và bộ test Node/Chrome.

---

## 3. Hỏi–đáp nhanh khi thầy vặn câu hỏi kỹ thuật

| Câu thầy thường hỏi | Mở đúng tệp để chứng minh | Ý trả lời ngắn gọn |
|---|---|---|
| *"Backend viết bằng gì? Sao thư mục gốc có mấy file `.mjs`?"* | `backend/src/mach_backend/local_workspace.py` | Toàn bộ backend, AI, CSDL, phòng thi, xuất Word chạy bằng **Python FastAPI** trong `backend/`. Các tệp `*.mjs` ở thư mục gốc chỉ là mã Node tham chiếu cũ còn giữ để đối chiếu. |
| *"Làm sao chống AI bịa đáp án hay cộng sai điểm 10?"* | `matrix_agent.py` + `workspace_check.py` + `matrix_import.py` | Python tự tính điểm bằng `Decimal`, còn AI khi sinh xong bắt buộc đi qua lượt **giải mù độc lập** (không gửi đáp án) để đối chiếu lại trước khi giáo viên duyệt lưu. |
| *"Nếu tài liệu PDF/Word có chèn lệnh lừa AI (Prompt Injection) thì sao?"* | `ai_safety.py` + `agy_cli_model.py` | Tài liệu nguồn được bọc vào thẻ `<untrusted_source_document>`, gắn nhãn chỉ là dữ liệu; AGY CLI chạy trong thư mục tạm trống với môi trường đã lọc sạch mọi API key. |
| *"Giữ khóa API / cấu hình có an toàn không?"* | `local_credentials.py` | Mã hóa ở mức tài khoản Windows hiện tại qua **DPAPI (`CryptProtectData`)** và đặt ACL `icacls`; khóa không nằm trong tệp đề thi JSON hay bản xuất. |
| *"Công thức Toán xuất ra Word có bị biến thành ảnh chết không?"* | `word_export.py` + `math_word.py` | Hệ thống đổi LaTeX sang định dạng **OMML** gốc của Word để giáo viên click sửa trực tiếp công thức trong Microsoft Word. |
| *"Đề 20–40 câu chạy một lần có bị timeout không?"* | `auto_create.py` + `matrix_agent.py` | Chia đề thành các lô nhỏ, chạy song song có giới hạn (`Semaphore`), kiểm tra `revision` tránh ghi đè và lưu checkpoint từng phần. |

---

## 4. Lưu ý bắt buộc trước khi chiếu màn hình

1. **KHÔNG mở nhầm các tệp `*.mjs` ở thư mục gốc** (`server.mjs`, `ai.mjs`, `mvp-server.mjs`, `exports.mjs`...): dễ gây hiểu nhầm rằng backend viết bằng Node thay vì Python.
2. **KHÔNG mở `.data/`, `.env`, `.runtime/`** khi chia sẻ màn hình: tránh lộ dữ liệu làm việc, file cấu hình mã hóa DPAPI hoặc khóa thử nghiệm.
3. **Lệnh chạy kiểm tra trực tiếp ngay tại chỗ** (nếu thầy yêu cầu chạy test chứng minh):
   ```powershell
   # Kiểm tra tĩnh + test Python trọng tâm (từ thư mục backend)
   uv run ruff check src/mach_backend/agy_cli_model.py src/mach_backend/ai_router.py
   uv run ty check src
   uv run pytest -q tests/test_agy_auto_create.py tests/test_exam_rooms.py tests/test_word_export.py
   ```
