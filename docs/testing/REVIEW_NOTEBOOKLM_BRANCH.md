# Đánh giá nhánh `origin/tinh-nang-nguon-notebookLM` (`0f3a041`)

- **Người đánh giá:** `@f-ui-qa` (chỉ đọc qua `git show` / `git diff`, không gộp nhánh)
- **Commit được rà soát:** `0f3a04171960689807ba844ff561f717842a37b6` (`2512716757-source`, 03/12/2026) — tách từ `8483b4a`, chạm **73 tệp** (`+2.750 / -139` dòng)
- **Mốc đối chiếu hiện hành:** `origin/phat-trien-ai-backend` (`8f39607`, đã có `BE01/02/05/08/12`, `QA02/03`) và `origin/phat-trien-ui-ban-soan` (`bd3501e`, đã có `QA01`, `UI01/02/04`)
- **Kết luận tổng quan:** **KHÔNG merge nguyên nhánh `0f3a041`** vì gom 5 cụm tính năng trong 1 commit lớn, đụng trực tiếp **16 tệp backend** và **10 tệp UI** đã thay đổi ở các đợt gần nhất, đồng thời chạm nhầm tệp legacy `assets/usability.css` (`631 !important`). Tuy nhiên, **nhiều module tách biệt có chất lượng tốt** có thể chuyển thể chọn lọc vào `BE13`/`UI07`/`BE14`/`UI08`.

## 1. Phân rã 5 cụm thay đổi trong `0f3a041`

| Cụm | Tệp chính | Liên hệ roadmap | Đánh giá nhanh |
|---|---|---|---|
| 1. Nguồn học liệu kiểu NotebookLM | `backend/src/mach_backend/notebook_sources.py` (229 dòng), `local_documents.py` (+100), `local_workspace.py` (`/api/notebook/source`), `notebook-panel.js` (74), `note-editor.js` (32), `assets/notebook.css` (115, `0 !important`), `test_notebook_sources.py` (154), `tests/notebook-panel-browser.mjs` (89) | **`BE13`, `UI07`, `BE14`, `UI08`** | Giá trị tái dùng cao nhất; cần rà thêm vài điểm bảo mật/UX trước khi đưa vào nhánh chính |
| 2. Sinh lời giải chi tiết & hàng loạt | `backend/src/mach_backend/solution_generation.py` (307 dòng, SSE `/api/assistant/solution`), `ai_questions.py` (+60, `SOLUTION_GUIDANCE`, `validate_detailed_solution`), `bulk-solutions.js` (43), `solution-progress.js` (37), `solution-steps.js` (21), 6 bộ test | Bổ trợ `BE06/07` & `UI01` | Có giá trị cho nút tạo lời giải hàng loạt, nhưng cần khớp lại hợp đồng `UI01` (`bd3501e`) & `BE05/06` |
| 3. Bật/tắt kênh AI quản trị | `admin-ai-picker.js` (46), `poc_connections.py` (+15), `team_workspace.py` (+2), `ai_router.py` (+21), `test_enabled_providers.py` (45) | Quản trị Team Workspace | Hữu ích nếu đưa qua `FixedTaskRouter` mới của `BE05` (`8f39607`), **không** lấy bản `ai_router.py` cũ của `0f3a041` |
| 4. Custom select & UI polish | `select-menu.js` (21), `assets/ui-polish.css` (43, `3 !important`), `assets/interactions.css` (+9), `assets/usability.css` (+7), `assets/editor-engine.js` (+26) | Ngoài phạm vi `BE13/UI07` | **Rủi ro cao**: chạm `usability.css`, sửa bundle build `editor-engine.js`, nới sidebar và bỏ quick chips |
| 5. Vá trùng lặp đã có trên nhánh chính | `workshop_seed.py`, `word_export.py`, `latex_export.py`, `share_snapshot.py`, `math-notation.js` | Đã xử lý ở `ae229a8`, `BE08`, `QA03` | **Bỏ phần trùng** (`workshop_seed.py` & lọc HS của `0f3a041` thiếu hơn bản hiện hành) |

## 2. Điểm tốt có thể tái dùng cho `BE13` / `UI07` / `BE14` / `UI08`

1. **`backend/src/mach_backend/notebook_sources.py` (cho `BE13` / `BE14`):**
   - Tái sử dụng trực tiếp `public_url`, `_fetch`, `read_web` từ `web_sources.py` (kế thừa hàng rào chống SSRF chặn IP nội bộ/loopback).
   - Bắt buộc `consent: StrictBool = False` (trả `400` nếu người dùng chưa xác nhận quyền truy cập), giới hạn độ dài văn bản `MAX_SOURCE_CHARS = 100_000`.
   - Hỗ trợ rõ 3 nhóm link công khai: YouTube (`ytInitialPlayerResponse` -> `captionTracks` định dạng `srv3` XML, ưu tiên phụ đề `vi` rồi bản thủ công non-ASR), Google Docs/Sheets/Drive export (từ chối rõ `415` cho Google Slides và trang HTML thay vì tệp tải), và trang web công khai (`read_web`).
   - Có sẵn bộ kiểm thử đơn vị độc lập `backend/tests/test_notebook_sources.py` (154 dòng).
2. **Đọc `.xlsx` an toàn trong `local_documents.py` (cho `BE13`):**
   - Giải nén `xl/workbook.xml` + `xl/sharedStrings.xml` bằng `zipfile` + `ElementTree`, có kiểm giới hạn tổng kích thước giải nén `MAX_DOCUMENT = 15 MB` chống zip-bomb.
3. **Module ghi chú & danh sách nguồn (`notebook-panel.js`, `note-editor.js`, `assets/notebook.css`, cho `UI07`/`UI08`):**
   - `assets/notebook.css` sạch (`115` dòng, `0 !important`).
   - Có kéo–thả tài liệu, sắp xếp nguồn (`recent`/`title`/`type`), chọn tất cả nguồn hợp lệ, tạo/sửa/xóa ghi chú (`notebookNote`) lưu ngay trong `exam.docs`.
4. **Quy cách lời giải chi tiết (`SOLUTION_GUIDANCE` & `validate_detailed_solution` trong `ai_questions.py`, `solution_generation.py`):**
   - Kiểm chứng phân tách `explanation` (tóm tắt) và `solutionSteps` (2–12 bước, chống sao chép nguyên văn tóm tắt) là ý tưởng tốt cho luồng sinh lời giải hàng loạt sau này.

## 3. Rủi ro xung đột & hồi quy phát hiện qua mã nguồn

### 3.1. Xung đột trực tiếp 16 tệp với `origin/phat-trien-ai-backend` (`8f39607`)
- **`backend/src/mach_backend/ai_router.py` (Nặng):** `0f3a041` viết trên bản tiền-`BE05`. Khối `candidate_chain` tại `0f3a041` (`L924`) vẫn chạy vô điều kiện `base = [name for name in base if name != "ollama"] + ["ollama"]` — đúng lỗi hồi sinh `"ollama"` (vượt lọc chéo họ `M06_BLIND_SOLVE` và `provider_capabilities`) đã bị `@f-verifier` chặn và vá ở `BE05` (`ee91d17` -> `8f39607`).
- **`backend/src/mach_backend/workshop_seed.py` (Lỗi cột schema):** `0f3a041` sửa `INSERT INTO shared_snapshots` sang danh sách 10 cột (thiếu `team_only`), trong khi `5465a55` / `ae229a8` đã chuẩn hóa đủ 11 cột kèm `team_only = 0` và `_ensure_shares_schema`.
- **`word_export.py`, `latex_export.py`, `share_snapshot.py`, `local_documents.py`:** Chồng với `BE08` (`0df449f`) và `QA03` (`caa6c98`). Bản `0f3a041` chỉ thêm `"solutionStepsDoc"`, thiếu `solutionDoc`, `aiPendingPatch`, `aiPlan`, `aiClarification`, `activeAIJob`, `comments`/`teacherNote`/`graderNote` mà `QA03` đã khóa đủ 9 kênh.
- **`auto_create.py`, `ai_questions.py`, `matrix_agent.py`, `workspace_agent.py`:** Chồng với phạm vi `BE06`/`BE07` đang triển khai.

### 3.2. Xung đột trực tiếp 10 tệp với `origin/phat-trien-ui-ban-soan` (`bd3501e`) & lỗi UI/Test
- **`app.js` (+110), `reference.js` (+22), `assets/paper.css` (+27), `editor.js` (+5):** Xung đột nặng với `UI01` (`a689c30`, `5f28ed9`, `bd3501e`) và `UI04` (`ac21a99`) ở luồng hiển thị 1 khối lời giải / đối chiếu 2 cột và `showImport()`.
- **`workbench.js` bỏ quick chips trong `.compose-box`:** Phá trực tiếp bài kiểm `tests/ui02-assistant-browser.mjs:78` (`canPickSuggestion: reachable(form.querySelector('.quick-chip-btn'))`).
- **`notebook-panel.js:5` (`let sourceTab = true`):** Mặc định đặt tab `"Nguồn"` mở sẵn và ẩn `.side-content` (Mục lục câu hỏi) khi vừa vào Bàn soạn -> dễ phá kỳ vọng hiển thị Mục lục câu hỏi của giáo viên và các bài kiểm giao diện hiện hành.
- **`assets/ui-polish.css` (43 dòng, `3 !important`):**
  - Ép `--sidebar-w: clamp(270px, 20vw, 320px)` tại `min-width: 1271px` (tăng thêm ~74–100px so với `196–220px` hiện tại), làm hẹp cột `.main` và `.editor-toolbar` ở `1280×720` và `1366×768`!
  - Dùng `3 !important` (trong đó `.workspace:has(.notebook-note)` ép `grid-template-columns ... !important` và ẩn `aside.assistant` bằng `visibility: hidden`).
- **`assets/usability.css` (+7 dòng):** Chạm tệp legacy (`921` dòng, **`631 !important`**) vốn bị cấm nạp trong `index.html` (`tests/uv61-frontend.test.mjs`).
- **`assets/editor-engine.js` (+26 dòng):** Sửa tay trực tiếp tệp bundle build thay vì nguồn `editor-engine.js` -> sẽ bị ghi đè mất khi chạy `npm run build-editor`.
- **`select-menu.js`:** Thay `<select>` đơn bằng popover tự tạo `.app-select-menu` cho toàn app; cần kiểm chặt tương thích với `selectOption()` và đo chiều rộng `#paragraph-style`/`#doc-font` trong `tests/editor-tools-browser.mjs`, `tests/responsive-workspace-browser.mjs`, `tests/ui02-assistant-browser.mjs`.
- **Lưu ý bảo mật nhỏ ở `notebook_sources.py`:** Cần giới hạn kích thước `caption_body` trước `ElementTree.fromstring` và kiểm chặt whitelist host cho `track["baseUrl"]` (đảm bảo trỏ tới `*.youtube.com` / `*.googlevideo.com` bên cạnh `public_url`).

## 4. Bảng đề xuất Giữ / Sửa / Bỏ

| Mục | Quyết định | Cách thực hiện an toàn |
|---|---|---|
| `notebook_sources.py` + `test_notebook_sources.py` + route `/api/notebook/source` | **GIỮ & SỬA NHẸ** (`BE13`/`BE14`) | Port sạch sang nhánh tách từ `origin/phat-trien-ai-backend` (`8f39607`), thêm trần byte trước parse XML và kiểm host `caption_url` |
| Đọc `.xlsx` an toàn trong `local_documents.py` | **GIỮ** (`BE13`) | Ghép chọn lọc hàm đọc `.xlsx` (giữ nguyên toàn bộ phần `BE08`/`QA03` của `local_documents.py`) |
| `notebook-panel.js`, `note-editor.js`, `assets/notebook.css` | **GIỮ & SỬA** (`UI07`/`UI08`) | Đặt mặc định `sourceTab = false` (giữ Mục lục mở trước, chỉ sang tab `Nguồn` khi GV bấm); tách hoàn toàn khỏi `ui-polish.css` và giữ nguyên quick chips trong `.compose-box` |
| `solution_generation.py`, `SOLUTION_GUIDANCE`, `bulk-solutions.js`, `solution-progress.js` | **CHỈ TÁI DÙNG SAU KHI CHỈNH HỢP ĐỒNG** | Tách thành PR riêng sau `BE06/07` & `UI01/03`, đồng bộ với `FixedTaskRouter` (`BE05`) và chế độ 1 khối lời giải (`UI01`) |
| `admin-ai-picker.js` & `enabled_ai_providers` | **CHỈ TÁI DÙNG Ý TƯỞNG** | Cài lại bộ lọc `enabled_providers` trên `FixedTaskRouter` mới của `8f39607` (tuyệt đối không ghi đè `ai_router.py` của `BE05`) |
| `assets/usability.css`, `assets/ui-polish.css`, `select-menu.js`, sửa tay `assets/editor-engine.js`, phần trùng `workshop_seed.py` / `word_export.py` / `share_snapshot.py` | **BỎ** | Không lấy `usability.css`; không sửa tay bundle build; không ghi đè `workshop_seed.py` (`5465a55`) hay `QA03` (`caa6c98`); chỉ lấy riêng quy tắc ẩn spinner `#doc-fontsize` (đã tích hợp sạch trong `layout.css`) |
