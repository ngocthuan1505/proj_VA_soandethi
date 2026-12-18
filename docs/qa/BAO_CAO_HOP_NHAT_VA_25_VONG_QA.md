# Báo cáo hợp nhất nhánh `main`, tổng kết 25 vòng QA và đối chiếu Google Sheet

- **Ngày lập:** `05/12/2026`
- **Nhánh chuẩn bị hợp nhất:** `feat/hop-nhat-unslop-notebook` (từ `main` `909d5e8` → gộp về `main` & `qa/vong-lap-trai-nghiem`)
- **Phạm vi dữ liệu thực địa:** Toàn bộ kiểm thử tự động trong báo cáo này là **`[Đánh giá mô phỏng / QA đóng vai giáo viên trên Chrome + FastAPI thật]`** với dữ liệu mẫu tự tạo trên môi trường `%TEMP%` cô lập. Đánh giá thực địa với giáo viên thật (`>= 3` giáo viên cho `CT-01`/`QA06`/`CT-06`) **chưa có bằng chứng** và được giữ mở trong kế hoạch tiếp theo.

---

## 1. Tổng quan bản hợp nhất trên `main`

Bản hợp nhất lần này thống nhất toàn bộ thành quả đã kiểm chứng về một nguồn sự thật duy nhất trên `main`:

1. **Nền chính `main` (`909d5e8`):** bao gồm đầy đủ `BE01–BE14`, `UI01–UI08`, `FINAL01–FINAL05`, các PR `#52`, `#54`, `#55`, `#56`, và toàn bộ cải tiến của **25 vòng lặp QA liên tiếp** (`9583f6a → 909d5e8`).
2. **Tích hợp chọn lọc từ `soan-de-unslop-ui.zip` & `origin/tinh-nang-nguon-notebookLM` (`da671a5`):** đưa vào đúng phần tinh chỉnh giao diện sạch (`editor-polish.css`, icon sách `Mẫu lệnh`, trạng thái `requiresConfigChange`), cụm tìm & khám phá nguồn NotebookLM (`LangSearch`, `notebook-search.js`, `source-icons.js`, `source-pdf-preview.js`), sinh lời giải có cấu trúc (`solution_generation.py`), `ai_cache.py`, tăng bền vững phân tích phản hồi AI (`gemini_model.py`, `ai_router.py`), mà **không** kéo theo mã cũ tiền-`BE05` hay CSS phá bố cục.
3. **Xử lý dứt điểm toàn bộ mục `Trả sửa` trên Google Sheet `TaskCT-Soandethi`:** vá xong **`Lỗi 17`** (`BE14`/`INT`), **`Lỗi 18`** (`UI02`/`INT`), **`Lỗi 20a` & `Lỗi 20b`** (`FINAL05`), đồng thời hỗ trợ vá quy tắc lớp 5 `"phân số phức tạp"` cho **`BE03`** (`cyan-cpu`).

---

## 2. Tổng kết thực chất 25 vòng lặp QA (`9583f6a → 909d5e8`)

Trong 25 vòng QA đóng vai giáo viên trên Chrome + FastAPI thật (`docs/context/THUC_HANH.md`), phần mềm đã đi từ trạng thái nhiều lỗi cắt chữ/hỏng định dạng sang ổn định ở **5 nhóm chức năng cốt lõi**:

| Nhóm chức năng | Những vấn đề lớn đã phát hiện & xử lý dứt điểm | Mức độ tin cậy |
|---|---|---|
| **1. Xuất đề & Tách HS/GV (`.docx`, `.pdf`, `.tex`, Moodle XML, OMR, TNMaker)** | Tước nhãn lặp `a) a)` / `A. A.` khi xuất Word/PDF/LaTeX (V1–V2); giữ ảnh trong `<w:tbl>` và đánh dấu `` `code` `` bằng `Consolas`/`<code>` (V1, V8); chịu `attrs: null` ở mức block/cell/mark khi xuất từ dữ liệu cũ (V13–V14); đồng bộ tiền tố `Bài` tự luận ở PDF/HTML (V9); xuất bảng TipTap & MathJax `\( \)` chuẩn Moodle XML (V17); Phiếu OMR tô đúng theo `variant` mã đề `102` và không rớt dòng tiêu đề `.omr-nowrap` (V5, V9); báo rõ gói TNMaker chỉ xuất câu trắc nghiệm MCQ (V11). Bảo toàn `0%` rò đáp án/lời giải/rubric/Studio sang bản Học sinh qua `auditExportOutputByRole` & `pypdf`/`word/document.xml`. | Cao (`pytest` + kiểm tệp xuất thật) |
| **2. Bàn soạn TipTap, nhập `.docx`, bảng, hình, Audio & Studio** | Chặn bấm nhầm giữa chữ bật modal MathLive (V2); 1-click focus `.tiptap` & `.rich-pending`, hoãn re-render `pages.js` khi đang gõ vượt `1200ms` (V8, V16); xử lý race `Ctrl+A` chọn toàn đề, `formatWholeDocument`, dọn snapshot `undo/redo`/`apply-restore`, `pointerdown` `.paper [data-q]` & chặn ngắt trang Câu 1 (V12, V15, V24); giữ cấu trúc `<w:tbl>` khi nhập `.docx` vào đề & Ngân hàng câu hỏi (V15–V16); giữ nút `Điều chỉnh barem` & phục hồi `Tệp -> Định dạng trang & 2 cột` (V9, V13); bảo vệ `Esc` khi vẽ `#sketch-board` (V7); gán `choiceGroup` + `passageGroup` hiển thị `.q-passage-banner` trên mặt trang `.paper` (V5, V7, V23); kiểm magic bytes WAV/MP3 + `saveChain` + menu `Chèn -> Audio` (V5, V19); render KaTeX trong Studio viewer & phiếu ôn tập A4 (V18). | Cao (Chrome E2E + FastAPI thật qua `reload()`) |
| **3. Ma trận GDPT 2018 điểm lẻ, BE04 rubric, Nguồn SGK & Phân tích đề** | Nhận dấu phẩy tiếng Việt (`0,40`), ngưỡng `0,05–10,00`, hết `"Lệch NaN"` & lặp cảnh báo ma trận (V1, V10); hỗ trợ hoàn chỉnh mẫu `Tin học 12 · 2 định hướng` 10đ trên kho 12đ & `POST .../matrix/approve` (V14); mở thẳng `#gdpt-2018-presets` từ `#home` và chặn tệp ma trận `0 byte`/`.exe` ở client (V22); đồng bộ mục lục 2 dòng `(đ)`, gom cảnh báo lặp ở `Phân tích đề`, thêm nút `Đã có trong đề` trong Ngân hàng câu hỏi (V9–V10, V17, V25). | Cao (Chrome E2E + `pytest`) |
| **4. Định tuyến AI 1-model (`deepseek-v4.1-flash`), Consent & Phản hồi lỗi** | Sửa cổng 1-model không tự bơm `qwen3.8-max`, giữ URL che khi chỉnh cấu hình, tách lỗi `401 auth_error` khỏi nhãn xanh giả `Hoạt động` (V4); gắn cổng `sourceSendConsent` + `X-PoC-Config` cho `openMatrixActionPreview` (V21); tắt log `console.error` giả khi lỗi kiểm tra đầu vào ở `rubric`/`audio`/`#pref-edit-form` (V16, V19, V20, V23); thêm nút `Mở câu cần rà đầu tiên` và toast hoàn tác hạ duyệt (V20). | Tốt cho luồng cổng 1-model & HTTP contract; các lượt SSE AI dùng fixture/mock cục bộ |
| **5. Đa tab `HTTP 409`, Responsive `390/768/1280` & Dark Mode WCAG AA** | Gộp xung đột xóa-vs-sửa không mất câu, đồng bộ `Kho đề` đa tab, chặn `PUT /api/kv` vô cớ lúc mở tab thứ 2 + bấm viên thuốc đỏ `.saved` mở modal xử lý xung đột (V5, V13, V25); trang HTML 404/401 thân thiện kèm favicon cho `/s/{token}` (V18); Priority+ & tab `Mục lục / Nguồn / Studio` dùng được trên `390×844` không tràn ngang (V6, V10, V11, V17, V23); sửa Dark Mode `#b91c1c` (`6,47:1`), `#home-prompt-submit` & `.tm-primary` (`>= 5,66:1`), `11/11` màn hình đạt WCAG AA (V7, V22). | Cao (Chrome E2E nhiều độ phân giải + `dark-contrast-browser.mjs`) |

---

## 3. Đối chiếu `soan-de-unslop-ui.zip` và `origin/tinh-nang-nguon-notebookLM` (`da671a5`)

Kiểm tra lịch sử Git cho thấy nhánh `origin/tinh-nang-nguon-notebookLM` (`da671a5`, gồm `5` commit trên nền `8483b4a`, tương đồng mã nguồn với gói `soan-de-unslop-ui.zip`) bị tụt **`234` commit** so với `main` (`909d5e8`). Nếu gộp nguyên nhánh sẽ làm mất `BE01–BE14`, `UI01–UI08`, `FINAL01–FINAL05` và toàn bộ 25 vòng QA. Nhóm đã rà soát từng tệp theo đúng ranh giới trong [REVIEW_NOTEBOOKLM_BRANCH.md](../testing/REVIEW_NOTEBOOKLM_BRANCH.md):

| Nhóm thay đổi | Quyết định | Chi tiết tệp & lý do |
|---|---|---|
| **Tinh chỉnh Unslop UI** | **Đã tích hợp chọn lọc** | [assets/editor-polish.css](../../assets/editor-polish.css) (`0` khai báo CSS `!important`, chỉ nạp trước `components.css` ở [index.html](../../index.html)), đổi emoji nút `Mẫu lệnh` sang icon sách ở [reference.js](../../assets/ui/reference.js), bổ sung cân bằng specificity `@media (prefers-reduced-motion: reduce)` trong [assets/interactions.css](../../assets/interactions.css), hiển thị trạng thái `requiresConfigChange` trong [connections.js](../../assets/ui/connections.js) & [tests/poc-connections.test.mjs](../../tests/poc-connections.test.mjs), và chuẩn hóa [docs/UI_UNSLOP_SOAN_DE.md](../UI_UNSLOP_SOAN_DE.md). |
| **Tìm nguồn NotebookLM & LangSearch** | **Đã tích hợp chọn lọc** | [notebook-search.js](../../assets/ui/notebook-search.js), [source-icons.js](../../assets/ui/source-icons.js), [source-pdf-preview.js](../../assets/ui/source-pdf-preview.js), mở rộng [assets/notebook.css](../../assets/notebook.css) (`0 !important`), nối `mountSourceSearch(panel, c)` vào [notebook-panel.js](../../assets/ui/notebook-panel.js) (giữ `sourceTab = false` để Mục lục câu hỏi vẫn mở trước), mở whitelist file trong [mvp-server.mjs](../../mvp-server.mjs); phía backend thêm [langsearch.py](../../backend/src/mach_backend/langsearch.py), [notebook_discovery.py](../../backend/src/mach_backend/notebook_discovery.py), [notebook_discovery_pipeline.py](../../backend/src/mach_backend/notebook_discovery_pipeline.py), nối `LANGSEARCH_API_KEY` ở [ai_safety.py](../../backend/src/mach_backend/ai_safety.py), route `/api/notebook/discover` ở [local_workspace.py](../../backend/src/mach_backend/local_workspace.py) và [docs/LANGSEARCH.md](../LANGSEARCH.md). |
| **Sinh lời giải, Cache & Resilience AI** | **Đã tích hợp chọn lọc** | [solution_generation.py](../../backend/src/mach_backend/solution_generation.py), `SOLUTION_GUIDANCE` trong [ai_questions.py](../../backend/src/mach_backend/ai_questions.py), [ai_cache.py](../../backend/src/mach_backend/ai_cache.py), kiểm kiểu JSON `dict`/`choices` trong [gemini_model.py](../../backend/src/mach_backend/gemini_model.py), tích hợp `CircuitBreaker` single-probe / `requiresConfigChange` / `cached_request_slot` / fail-fast vào [ai_router.py](../../backend/src/mach_backend/ai_router.py) mà vẫn giữ cơ chế dọn breaker hết hạn & phân tầng `BE05`, cùng 5 bộ test Python và `tests/source-icons.test.mjs`. |
| **Các phần rủi ro / xung đột bản mới** | **Chủ động loại bỏ** | Bỏ `assets/usability.css` (`631 !important`), bỏ `assets/ui-polish.css` (`3 !important` & ép rộng sidebar làm hẹp bàn soạn ở `1280×720`), không sửa tay bundle `assets/editor-engine.js`, không lấy `ai_router.py` cũ tiền-`BE05` (tránh hồi sinh `ollama` vượt lọc `M06`), không đặt `sourceTab = true`, không xóa quick chips ở `.compose-box`, không dùng `select-menu.js` toàn app hay bản `workshop_seed.py` thiếu cột `team_only`, và giữ nguyên nhãn nút `'In đậm'` ở `assets/responsive-shell.js` để giữ xanh `tests/qa-round11-fixes.test.mjs`. |

---

## 4. Giải quyết các lỗi `Trả sửa` trên Google Sheet (`TaskCT-Soandethi`)

1. **`Lỗi 17` (`BE14` & `INT`):** [backend/tests/test_qa_loop_round3_studio.py](../../backend/tests/test_qa_loop_round3_studio.py) ở dòng 181–202 giữ assertion `403` cũ trước `PR #55` trong khi hành vi đúng sau `PR #55` là cho phép tạo học liệu cục bộ tại máy (`useAi=False, sourceSendConsent=False -> HTTP 201`) và chỉ chặn `HTTP 403 source_consent_required` khi `useAi=True`. Đã cập nhật bộ test khớp hợp đồng `PR #55`, đưa toàn bộ `pytest` về xanh `100%`.
2. **`Lỗi 18` (`UI02` & `INT`):** trong [assets/layout.css](../../assets/layout.css) (`.assistant-source-bar`, `.assistant-source-actions`), `flex-wrap: nowrap` làm nút `Đề cộng đồng` bị tràn mép phải khung `.assistant` `21,6px` ở cửa sổ `768×720`. Đã bật `flex-wrap: wrap; row-gap: 2px; max-width: 100%;` và thu gọn `.source-quick-btn` (`font-size: 9.5px; padding: 1px 4px`) không cần thêm `!important`.
3. **`Lỗi 20a` (`FINAL05`):** [assets/components.css](../../assets/components.css) ghi đè `min-width: 0` lên `.mvp-document`, làm `scripts/kiem-resize-matrix.mjs` trượt 5/6 mốc biên (`1024..768`). Đã bỏ ghi đè `min-width: 0` đó và đồng bộ import `playwright-core` từ `runtime.mjs` trong [scripts/kiem-resize-matrix.mjs](../../scripts/kiem-resize-matrix.mjs) → đạt `ok: true` (`10/10` viewport, `6/6` boundary).
4. **`Lỗi 20b` (`FINAL05`):** hộp thoại `Chèn -> Hình minh họa SVG` mở `studio.js:241` trước đây chỉ có 1 khung JSON thô/Tam giác ABC. Đã chuyển `FIGURE_PRESET_ITEMS` & `buildFigurePresetSpec` về [geometry.js](../../assets/ui/geometry.js) (re-export qua [workbench.js](../../assets/ui/workbench.js)), hiển thị 4 nút chọn nhanh hình học `.figure-presets-bar` và gập JSON vào `<details class="figure-advanced">` trong [studio.js](../../assets/ui/studio.js), đồng bộ [tests/final150-coldstart-zero-jargon.test.mjs](../../tests/final150-coldstart-zero-jargon.test.mjs).
5. **Hỗ trợ `BE03` (`cyan-cpu`, giữ nguyên trạng thái `Trả sửa`):** cập nhật `_OUTDATED_GDPT2018_MATH_RULES` trong [ai_questions.py](../../backend/src/mach_backend/ai_questions.py) dùng negative lookahead `r"\b(?:số\s+phức(?!\s+tạp)|so\s+phuc(?!\s+tap))\b"` để không chặn nhầm `"phân số phức tạp hơn"` ở Toán lớp 5 mà vẫn giữ chặn `"môđun số phức"` lớp 12, kèm test hồi quy trong [test_ai_questions.py](../../backend/tests/test_ai_questions.py). Phần kiểm chứng trang sai & trích đoạn không tồn tại để `@cyan-cpu` hoàn tất.

---

## 5. Kết quả cổng kiểm định sau hợp nhất

| Cổng kiểm định | Phạm vi chạy | Kết quả thực đo |
|---|---|---|
| **Python Lint / Format / Typecheck (`backend/`)** | `uv run --no-sync ruff check .` · `ruff format --check .` · `ty check src` | **0 lỗi lint**, **214 tệp** đúng định dạng, **`ty check src` All checks passed!** |
| **Python Full Pytest (`backend/`)** | `uv run --no-sync pytest -q` (môi trường `%TEMP%`, `MACH_SECRETS_FILE` `{}` rỗng) | **`1536 passed, 5 skipped, 1 warning, 3 subtests passed`** (`401.34s`) |
| **Node Full Suite (`tests/*.test.mjs`)** | `node --test --test-concurrency=1 --test-timeout=120000 "tests/*.test.mjs"` (**80 tệp**) | **`501/501 passed`** (`0` fail, `0` skipped, `590.59s`) *(lưu ý: lượt `--test-concurrency=4` trước đó nghẽn CPU Chrome gây 3 ca chậm/hết giờ `qa-round1`, `qa-round12`, `qa-round22`; chạy riêng và chạy tuần tự đều đạt 100%)* |
| **Team & Traceability Gate** | `node scripts/check-team.mjs` | **`Team plan OK: 8 roles (3 UI + 5 backend), 24 tasks, 3 milestones`** |
| **Bất biến CSS & Vùng bảo vệ** | Kiểm đếm regex `!important`, `index.html`, `git diff --name-only main -- ops/greennode assets/editor-engine.js` | Diff vùng bảo vệ = **`0`**; `!important` lõi `tokens(0)+layout(7)+paper(5)` = **`12 < 30`**; `notebook=0`, `dark-surfaces=0`, `interactions=6`, `editor-polish=0` khai báo CSS (`1` trong comment dòng 95), `components=3`; `usability.css` không nạp; `editor-polish.css` nạp trước `components.css` (`583 < 639`) |
| **Browser E2E chuyên sâu** *(chạy sau lần sửa mã ứng dụng cuối, trước bước cập nhật file test `final150`)* | `kiem-resize-matrix.mjs`, `editor-polish-browser.mjs`, `ui02-assistant-browser.mjs`, `notebook-panel-browser.mjs`, `ui-sheet-fixes-browser.mjs`, `dark-contrast-browser.mjs`, `docs-controls-browser.mjs` | `kiem-resize-matrix` **`ok: true` (`10/10` + `6/6` biên)**, `ui02` **`16/16 PASS`**, `dark-contrast` **`0` lỗi tương phản (11/11 view)**, toàn bộ `7/7` kịch bản **PASS** |

---

## 6. Việc còn thiếu & Chuẩn hóa quy trình làm việc từ nay

### Các hạng mục còn mở cần làm tiếp
1. **`BE07` (`Đang làm`, `@ngocthuan1505`):** cần lượt đo sinh đề thật 22 câu trên mạng ổn định kèm giải chéo `M06` khi có đủ 2 kênh AI hoạt động đồng thời (DeepSeek cổng riêng trước đó trả `HTTP 401` khi khóa hết quyền hoặc chỉ bật 1 model).
2. **`BE03` (`Trả sửa`, `cyan-cpu`):** regex `"phân số phức tạp"` lớp 5 đã sửa xong; còn phần kiểm lại ca trang sai và trích đoạn không tồn tại để đóng `BE03`.
3. **`REL01` (`Có thể nhận`):** đóng gói **Bản thử 69** (ZIP PC sạch) từ `main` đã hợp nhất mới nhất, đối chiếu `kiem-hoc-lieu-lop-1-12.py` và xác nhận CI Linux/GitHub Releases.
4. **`QA07` (`Có thể nhận`):** rà soát hồi quy & khả năng mở rộng luồng **Tìm kiếm nguồn NotebookLM (`LangSearch`) + Sinh lời giải chi tiết + Đề mới trên app `127.0.0.1:4182`** sau khi hợp nhất.
5. **`CT06-GV` (`Có thể nhận`) & `F01–F06` (`Để sau`):** thu thập ít nhất 3 phiếu/buổi đánh giá thực địa từ **giáo viên thật** cho `CT-01`/`QA06`/`CT-06` (tuyệt đối không giả lập thay người dùng thật); các mục mở rộng như tích hợp Google Forms/Classroom thực tế giữ ở `F01–F06` (`Để sau`).

### Khắc phục tình trạng "sửa/QA nhiều vòng nhưng mở app vẫn thấy chưa đổi"
1. **Giữ đúng 1 nguồn sự thật trên `main`:** mọi sửa lỗi UI/BE/QA không để rời rạc trên các nhánh phụ hoặc file ZIP lệch nhánh hàng trăm commit. Mọi nhánh làm việc đều tách ngắn từ `main`, vượt đủ 4 cổng (`ruff/format/ty/pytest`, `node --test --test-concurrency=1`, `kiem-resize-matrix.mjs`, `check-team.mjs`) rồi `--no-ff` hợp nhất ngay về `main` và đẩy lên GitHub.
2. **Gắn bản chạy Desktop (`:4182`) thẳng vào checkout `main`:** mỗi khi `main` nhận commit mới, khởi động lại dịch vụ chạy `scripts/mo-app-local.py` (không dùng dữ liệu thử đè lên DB thực dùng, chỉ thay mã phục vụ).
3. **Đồng bộ vòng khép kín GitHub ↔ `THUC_HANH.md` ↔ Google Sheet `TaskCT-Soandethi`:** mọi PR/commit đẩy lên `main` phải ghi đủ mã SHA, số đo thực chạy và cập nhật ngay sang cột `Chờ review` trên Sheet trước khi chuyển ca cho `@fiiwk21` review.
