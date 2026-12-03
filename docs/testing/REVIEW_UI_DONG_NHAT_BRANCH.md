# Đánh giá nhánh `origin/codex/UI-dong-nhat-giao-dien` (`3a6cd49` + `0bf0026`)

- **Người đánh giá:** `@f-ui-qa` (chỉ đọc qua `git show` / đối chiếu trực tiếp mã nguồn & bộ kiểm thử trên `origin/phat-trien-ui-ban-soan` `bd3501e` và `origin/phat-trien-ai-backend` `8f39607`)
- **Các commit được rà soát:**
  1. `3a6cd497fc3cafaa1f36497807c6ebbaac2791c9` (`Coconut5me`, 03/12/2026 00:08) — *Đồng nhất giao diện: thêm lớp component dùng chung* (`assets/components.css`, `assets/components.js`, `index.html`, `matrix-chat.js`, `tests/dong-nhat-giao-dien.test.mjs`, tài liệu & ảnh so trước/sau)
  2. `0bf00260459362a83267bdc34d0bc0e38f7f699b` (`Coconut5me`, 03/12/2026 08:38) — *Bàn soạn gọn: gộp trình đơn vào thanh định dạng, ẩn thước mặc định* (`assets/components.css` +63 dòng, `assets/components.js` +78 dòng, `tests/dong-nhat-giao-dien.test.mjs` +11 dòng, `docs/design/demo-ban-soan-gon.html` + 4 cặp ảnh)
- **Nền tách nhánh:** `a1b566c` (cũ hơn `8483b4a` Dark Mode / gỡ Phòng thi, cũ hơn `QA01`, `UI01`, `UI02` `214859d`, `UI04`, `bd3501e`).
- **Kết luận tổng quan:** **KHÔNG merge nguyên nhánh `0bf0026`** vì sẽ **phá trực tiếp ít nhất 4 bộ kiểm thử trình duyệt hiện hành** (`ruler-toolbar-browser.mjs`, `editor-tools-browser.mjs`, `kiem-resize-matrix.mjs`, `dark-contrast-browser.mjs`) và gây hồi quy Dark Mode / header mobile. Cần tách đôi: **lớp component chung (`3a6cd49`)** có thể tích hợp chọn lọc sau khi vá 3 xung đột; còn **"Bàn soạn gọn" (`0bf0026`)** cần nhóm chốt UX W05 và sửa 5 điểm kỹ thuật trước khi cân nhắc gộp.

## 1. Đối chiếu trực tiếp với các bộ kiểm thử & ngân sách dự án

| Hạng mục / Bộ test | Kết quả khi gộp nguyên `0bf0026` | Bằng chứng mã nguồn chính xác |
|---|---|---|
| `tests/ruler-toolbar-browser.mjs` | **TRƯỢT (Blocker)** | `0bf0026:assets/components.css:233-240` đặt `html:not(.hien-thuoc) .workspace .document-bar .ruler { display: none; }` ẩn thước mặc định khi chưa có `localStorage['mach.hienThuoc'] === '1'`. `tests/ruler-toolbar-browser.mjs` mở trang sạch rồi đo ngay `.docs-ruler`, `[data-ruler-handle="firstLine"]` / `[data-ruler-handle="indentLeft"]` và hover 3 tay kéo -> `boundingBox()` trả `null` / timeout. |
| `tests/editor-tools-browser.mjs` | **TRƯỢT (Blocker)** | `tests/editor-tools-browser.mjs:59` gọi trực tiếp `await page.locator('[data-ruler-handle="indentLeft"]').focus()` trên phiên mới -> timeout vì `.ruler` đang `display: none`. |
| `scripts/kiem-resize-matrix.mjs` | **TRƯỢT 5/6 biên (Blocker)** | `0bf0026:assets/components.css:195` đặt `html header.top.document-header .mvp-document { flex: 1 1 auto; min-width: 0; }` (độ đặc hiệu `0,3,2` + `keepStylesheetLast()` đặt cuối `<head>`), ghi đè `min-width: 190px / 150px / 140px` của `layout.css:4348,4372,4380`. `scripts/kiem-resize-matrix.mjs:714-718, 754` khẳng định `computedMinWidth` tại `1024/1023/961/960/768px` -> nhận `'0px'` và trượt 5/6 biên. Ngoài ra nút `<button class="ruler-toggle">Thước</button>` (`components.js:121-131`) chèn vào `.editing-bar` chiếm thêm ~60px của `.editor-toolbar` ở biên `768px`–`1280px`. |
| `tests/dark-contrast-browser.mjs` & Dark Mode (`8483b4a`) | **TRƯỢT tương phản AA (Blocker)** | 1) `components.css:38` (`#dialog .qbank-save-all-btn`, specificity `1,1,0`) ghi đè `assets/dark-surfaces.css:68` (`0,2,1`) và `layout.css:4254` `:hover` (`0,3,1`), xóa màu hổ phách Dark Mode.<br>2) `components.css:104` (`.mc-file-btn`) và `components.css:148` (`.home-cta-row button.primary`) đặt `background: var(--brand); color: #ffffff` -> trên Dark Mode `tokens.css` đặt `--brand: #4d9cff`, tỷ lệ tương phản `#ffffff` trên `#4d9cff` chỉ đạt **2,79:1** (`< 4,5:1` WCAG AA).<br>3) `matrix-chat.js` ở `3a6cd49` đổi `.matrix-context-step` và `.alignment-btn.primary` Dark Mode sang `background: var(--accent); color: #ffffff` (`#60a5fa` -> chỉ **2,54:1 < 4,5:1 AA**). |
| Mobile header (`layout.css` `<= 760px`) | **XUNG ĐỘT (High)** | `components.css:160-180` (`@media (max-width: 600px)`) đặt `header.top:not(.home-top) .mvp-document { flex: 1 1 100%; }` và `header.top .design-rail { flex-wrap: nowrap; overflow-x: auto; }` ghi đè bố cục mobile của `layout.css:4428-4443`, khiến `overflow-y` tính thành `auto` làm cắt menu thả xuống `<details class="teaching-nav">`. |
| Biến CSS lỗi trong `0bf0026` | **LỖI TOKEN (Medium)** | `components.css:222` viết `.ruler-toggle { color: var(--muted); }` nhưng `assets/tokens.css` không định nghĩa `--muted` (tên chuẩn là `--ink-muted`). |
| Ẩn nút `#btn-command-palette` | **CẦN CHỐT UX (Medium)** | `components.css:192` ẩn `header.top.document-header #btn-command-palette` và `.theme-toggle-label`; cần xác nhận có giữ nút `Lệnh nhanh` cho giáo viên mới không và kiểm mọi selector trỏ tới `#btn-command-palette`. |
| Ngân sách `!important` & `usability.css` | **ĐẠT (lưu ý nhỏ)** | Trên `0bf0026`: `assets/tokens.css` (`0`) + `assets/layout.css` (`7`) + `assets/paper.css` (`5`) = **`12` (`< 30`)**; `index.html` không nạp `assets/usability.css`. Riêng `assets/components.css` có `3 !important` tại `.mc-file > input[type="file"]` (không cần thiết, có thể bỏ hẳn). |

## 2. Điểm tốt có thể khai thác

1. **Từ `3a6cd49` (lớp component dùng chung):**
   - Thang kích thước chuẩn (`--ctl-sm: 32px`, `--ctl-md: 40px`, `--ctl-lg: 48px`, `--radius-ctl: 6px`) cho nút/ô nhập trong hộp thoại và bảng nổi.
   - `enhanceFileInput()` trong `assets/components.js`: thay giao diện chọn tệp tiếng Anh mặc định (`Choose File / No file chosen`) thành vùng kéo–thả tiếng Việt `"Chọn tệp"` trong khi giữ nguyên `<input type="file">` và toàn bộ listener (đã kiểm tương thích với `tests/media-menu-browser.mjs`).
   - `settleDialogFocus()` + `.modal-head > button[data-action="close"]` (`36×36`, ẩn vòng focus chuột): tránh viền focus thừa ở nút `×` khi mở hộp thoại bằng chuột.
2. **Từ `0bf0026` ("Bàn soạn gọn"):**
   - Cơ chế dùng `ResizeObserver` + ngưỡng `MIN_BAR_WIDTH = 960` (`bar.clientWidth >= 960`) để chỉ dời `Tệp/Chỉnh sửa/Xem/Chèn/Công cụ` xuống `.editing-bar` khi thanh soạn đủ rộng và tự trả về header khi mở khung Hỏi AI ở `1280px` là ý tưởng gọn, giúp hạ chiều cao vùng đầu trang (~76 -> 48px) và đưa tờ đề lên cao thêm ~62px.

## 3. Đề xuất Giữ / Sửa / Chờ chốt / Bỏ

| Thành phần | Quyết định | Hành động cụ thể |
|---|---|---|
| Lớp component chung (`3a6cd49`: thang `32/40/48px`, bo `6px`, `.mc-file`, `settleDialogFocus`) | **GIỮ SAU KHI VÁ** | Tách khỏi `0bf0026` và vá đủ 4 điểm: (1) giữ màu hổ phách Dark Mode cho `#dialog .qbank-save-all-btn`; (2) đổi nền nút chính Dark Mode `.mc-file-btn` & `.home-cta-row button.primary` sang `#1d64c8` (`>= 5,6:1` AA); (3) gỡ khối header trong `@media (max-width: 600px)` (chỉ giữ `font-size: var(--fs-lg)` chống zoom iOS); (4) bỏ selector `.er-shell` đã gỡ và bỏ `3 !important`. |
| `matrix-chat.js` trong `3a6cd49` | **SỬA LẠI CONTRAST** | Chỉ đổi các màu nền sáng sang token; giữ nền `#1d64c8` (`>= 5,6:1` AA) cho `.matrix-context-step`, `.alignment-btn.primary`, `.tm-multi-track-cta` ở Dark Mode (tuyệt đối không dùng `var(--accent)` `#60a5fa` với chữ trắng). |
| Ý tưởng dời trình đơn xuống `.editing-bar` khi `bar >= 960px` (`0bf0026`) | **CHỜ CHỐT UX W05 + SỬA KỸ THUẬT** | Nếu nhóm duyệt sau W05: (1) **bỏ** quy tắc `min-width: 0` đè `.mvp-document` để giữ `kiem-resize-matrix` đạt 6/6 biên; (2) sửa `var(--muted)` -> `var(--ink-muted)`; (3) giữ thước **hiện mặc định** (hoặc cập nhật đồng bộ `ruler-toolbar-browser.mjs` & `editor-tools-browser.mjs` sau khi giáo viên xác nhận muốn ẩn thước mặc định); (4) kiểm lại `768px`–`1280px` khi có nút `.ruler-toggle`. |
| Ẩn `#btn-command-palette` & ẩn thước mặc định ngay lúc này | **KHÔNG GỘP VỘI** | Giữ nguyên hành vi hiện hành để toàn bộ bộ kiểm thử PC (`ruler-toolbar`, `editor-tools`, `kiem-resize-matrix`, `ui02-assistant`, `dark-contrast`) xanh 100%. |
