# BE12 — Bật app sạch, sửa lỗi `L05` và rà soát phụ thuộc (`style.css`, `xml-js`, `web_sources.py`)

Ngày cập nhật: 03/12/2026  
Nhiệm vụ: `BE12` (Đợt 0) · Tham chiếu: `WS-2.7c`, `D2` (`docs/course/TRUY_VET_WORKSHOP.md:88`, `docs/BAN_GIAO_ASTRA_SAU_WORKSHOP.md:367`)

---

## 1. Sửa lỗi `L05` trong `scripts/mo-app-local.py`

### Nguyên nhân gốc
- `index.html:9-12` nạp đúng 4 stylesheet hiện hành:
  - `assets/tokens.css`
  - `assets/katex/katex.min.css`
  - `assets/layout.css`
  - `assets/paper.css`
- `backend/src/mach_backend/local_workspace.py` (`ui_entry()` tại dòng 232-250) chỉ chèn `?v=<hash16>` cho các tệp `.js`/`.mjs` vào `<script type="importmap">` và thay các chuỗi `src="..."` / `href="..."` **có mặt thực sự trong `index.html`**.
- Trước khi sửa, `scripts/mo-app-local.py:26-27` vẫn liệt kê `"style.css"` và `"assets/usability.css"` trong `PRIORITY_UI_FILES`. Vì hai tệp này vẫn tồn tại trên đĩa nhưng **không được `index.html` nạp**, `expected_asset_markers()` sinh ra `/style.css?v=...` và `/assets/usability.css?v=...`, khiến `verify_served_ui()` luôn trả `False` (`"Server đang phục vụ bản cũ (thiếu /style.css?v=...)"`) ngay cả sau khởi động lạnh.

### Cách khắc phục
- Thay `"style.css"` và `"assets/usability.css"` trong `scripts/mo-app-local.py` (`PRIORITY_UI_FILES`) bằng bộ stylesheet đang hoạt động khớp `index.html:9-12`:
  - `"assets/tokens.css"`
  - `"assets/layout.css"`
  - `"assets/paper.css"`
- Kiểm chứng qua `backend/tests/test_be12_launcher_and_deps.py`: `expected_asset_markers(ROOT)` và `verify_served_ui()` khớp 100% HTML sống từ `local_workspace.create_app()`, luồng khởi động và mở lần hai được kiểm bằng tiến trình mô phỏng trong pytest. Kết quả với tiến trình Windows thật ở mục 5.

---

## 2. Rà soát caller của `style.css` và `assets/usability.css`

| Tệp / vị trí | Trạng thái sử dụng | Ghi chú |
|---|---|---|
| `index.html:9-12` | **Không nạp** `style.css` hay `assets/usability.css` | Nạp `assets/tokens.css`, `assets/katex/katex.min.css`, `assets/layout.css`, `assets/paper.css` (đã khóa bởi `tests/uv61-frontend.test.mjs:49-65`). |
| `assets/*.html` (`exam-room.html`, `online-login.html`, `team-login.html`) | **Không nạp** `style.css` hay `assets/usability.css` | Dùng stylesheet riêng (`exam-room.css`, `online-login.css`, `team-login.css`). |
| `scripts/mo-app-local.py:26-27` | **Đã sửa** (`L05`) | Bỏ `style.css` và `assets/usability.css`; thay bằng `assets/tokens.css`, `assets/layout.css`, `assets/paper.css`. |
| `mvp-server.mjs:61` | Legacy Node reference | Vẫn giữ `'style.css'` trong danh sách `allowed` phục vụ `npm run start:legacy`. |
| `backend/src/mach_backend/local_workspace.py:235-236, 3186` | Phục vụ tĩnh tương thích | Vẫn cho phép tải `*.css` ở gốc/assets nếu có yêu cầu trực tiếp; không tự động nhúng vào `index.html`. |

**Kết luận:** Đường chạy chính (FastAPI + `index.html`) không còn phụ thuộc `style.css` hoặc `assets/usability.css`. Các tệp CSS cũ ở gốc (`style.css`, `mvp.css`, `workbench.css`, `studio.css`, `design.css`) và `assets/usability.css` hiện chỉ giữ cho tham chiếu legacy / bản kiểm cũ.

---

## 3. Rà soát phụ thuộc `xml-js` và hệ sinh thái gói

### Vị trí `xml-js` trong repo
1. `package.json:35`: khai báo trực tiếp `"xml-js": "1.6.11"`.
2. `package-lock.json:26, 1180, 1761-1772`: xuất hiện ở cả mục gốc (`"xml-js": "1.6.11"`) và phụ thuộc bắc cầu của `"docx": "9.6.1"` (`"xml-js": "^1.6.8"`).
3. `math-word.mjs:7`: `dependency('xml-js').xml2js(source, {compact:false})` — chuyển MathML từ KaTeX sang OMML trong luồng Node legacy (`exports.mjs:2`).
4. `word-import.mjs:6`: `dependency('xml-js').xml2js(xml, {compact:false, ...})` — đọc XML OOXML (`word/document.xml`, `.rels`) trong luồng Node legacy (`importers.mjs:1`).
5. **Python `backend/` (`backend/pyproject.toml`, `backend/src/mach_backend/`): 0 sử dụng `xml-js` và 0 gọi sang `math-word.mjs` / `word-import.mjs`.**

### Chuỗi thay thế đang chạy trong Python `backend/`
Môi trường khóa `backend/uv.lock` (Python `>=3.12`, 29 gói đã đồng bộ qua `uv sync --frozen`):
- **Đọc/xuất Word & OMML:** `python-docx==1.2.0` + `lxml==6.1.3` + stdlib `xml.etree.ElementTree` + `zipfile` (`word_export.py`, `math_word.py`, `word_math_read.py`, `local_documents.py`, `matrix_import.py`).
- **API & HTTP:** `fastapi==0.162.0`, `starlette==1.10.0`, `uvicorn==0.54.0`, `pydantic==2.14.2`, `httpx==0.28.1`.
- **Ảnh & PDF:** `pillow==13.0.0`, `pypdf==7.1.0`.
- **Lưu ý đề xuất sau Final:** Có thể bỏ khai báo trực tiếp `xml-js` ở `package.json:35` chỉ khi ngưng duy trì `math-word.mjs`/`word-import.mjs` hoặc tách hẳn runtime legacy Node; hiện vẫn cần giữ để `npm test` (các bài test legacy `mvp-backend.test.mjs`) chạy ổn định, đồng thời `docx@9.6.1` vẫn kéo `xml-js@^1.6.8` làm phụ thuộc bắc cầu.

---

## 4. Hợp đồng & độ bền của `backend/src/mach_backend/web_sources.py`

### Kiến trúc hiện hành (không phụ thuộc thư viện cào web bên thứ ba)
- `web_sources.py` chỉ dùng `httpx==0.28.1` + thư viện chuẩn Python (`html.parser.HTMLParser`, `xml.etree.ElementTree`, `ipaddress`, `asyncio`), không phụ thuộc các thư viện cào web cũ bên ngoài (như `beautifulsoup4`, `feedparser` hay `web-sources.mjs` của Node).
- Kiểm tra an toàn mạng (SSRF defense): `public_url()` chỉ cho `http/https` không chứa userinfo; `_pinned_url()` phân giải DNS một lần, từ chối mọi IP riêng/loopback/link-local/multicast/reserved (`_is_public`), và nối trực tiếp tới IP đã ghim kèm `Host` + `sni_hostname` qua `follow_redirects=False` tối đa 3 hop (`MAX_REDIRECTS = 3`), xóa cookie mỗi hop.
- Giới hạn tài nguyên: `MAX_BODY = 3_000_000` byte, `asyncio.timeout(15)`, cắt văn bản trích xuất tối đa `50_000` ký tự, chặn XML DTD trong RSS (`_RSSBuilder.doctype`).

### Bảng mã lỗi khi nguồn web bên ngoài thay đổi định dạng / phản hồi lỗi

| Tình huống từ nguồn ngoài | Thành phần xử lý | HTTP trả về |
|---|---|---|
| Chưa đồng ý (`consent=False`), query rỗng/quá 2.000 ký tự, URL không hợp lệ hoặc trỏ IP nội bộ | `public_url`, `_pinned_url`, `search_web`, `read_web` | `400` |
| Nguồn trả `Content-Type` không phải `text/html` hoặc `text/plain` (vd `application/json`, `application/pdf`, `application/octet-stream`) | `read_web` (`web_sources.py:241-242`) | `415` |
| Bing RSS đổi sang HTML/XML hỏng hoặc chứa `<!DOCTYPE ...>` | `_rss_items` -> `search_web` (`web_sources.py:130-135, 166-175`) | `502` |
| Brave / SearXNG đổi schema JSON (vd root là list, `"web": null`, `"results"` không phải list, JSON hỏng) | `search_web` (`web_sources.py:170-175`) | `502` |
| Trang HTML đổi sang SPA chỉ có `<script>`/`<nav>` hoặc rỗng văn bản sau khi lọc thẻ ẩn | `_PageText` -> `read_web` (`web_sources.py:232-245`) | `502` |
| Upstream trả HTTP 4xx/5xx, `Content-Encoding` khác `identity`, vượt `MAX_BODY` (3 MB), vượt 3 redirect, lỗi socket/HTTP | `_fetch` (`web_sources.py:98-118`) | `502` |
| Vượt ngưỡng chờ `asyncio.timeout(15)` (`TimeoutError`) | `_fetch` (`web_sources.py:79, 114-115`) | `504` |

**Lưu ý kỹ thuật nhỏ ghi nhận khi rà `web_sources.py`:** Khối `except TimeoutError:` ở `web_sources.py:114` bắt `asyncio.timeout(15)` để trả `504`. Trong `httpx==0.28.1`, các ngoại lệ như `httpx.ReadTimeout` kế thừa từ `httpx.HTTPError` chứ không kế thừa `TimeoutError` chuẩn, nên nếu client nội bộ của `httpx` tự ném `httpx.TimeoutException` trước ngưỡng `asyncio.timeout(15)` thì đang đi qua nhánh `502`. Ghi nhận để theo dõi ở đợt bảo trì kế tiếp (không làm rò stack trace hay lỗi 500).

## 5. Kiểm Windows với tiến trình thật và bản ZIP sạch

Trên bản `63cb24b`, mở lần đầu thành công và toàn bộ dấu phiên bản giao diện khớp. Lần mở thứ hai định dừng máy chủ đang chạy vì Python trong venv lưu PID của trình khởi chạy (31408), còn hệ điều hành trả PID của tiến trình con đang nghe cổng (32344). Ca mô phỏng cũ dùng cùng PID cho cả hai.

Bản sửa kiểm quan hệ cha–con bằng Windows trước khi quyết định mở lại. Chạy lại trên cổng loopback tạm, PID trình khởi chạy 28424, PID phục vụ 30900. Cả hai lần đều mở đúng URL và giữ nguyên tiến trình phục vụ. Hồi quy kiểm thêm trường hợp PID khác cha, thiếu PID hoặc Windows không trả thông tin.

Gói thử được tạo bằng `python scripts/dong-goi-ban-thu.py --ung-vien 1`, có 278 tệp theo manifest. Giải nén sang thư mục mới, chạy `uv sync --frozen --no-dev --python 3.12 --offline` trong backend của gói, cài 21 gói từ cache. FastAPI chạy bằng chính Python trong gói đã giải nén. API trạng thái, HTML và sáu tài nguyên giao diện có phiên bản đều trả HTTP 200. Cổng tạm và dữ liệu riêng dùng cho toàn bộ lượt kiểm.

Ba tệp pytest `test_be12_launcher_and_deps.py`, `test_local_launcher.py` và `test_word_export.py` đạt tổng cộng 47 ca. Có kiểm đọc lại phân số Word dưới dạng công thức chỉnh được. Starlette báo một cảnh báo về phiên bản TestClient. Nguồn web được kiểm bằng phản hồi mô phỏng thay đổi định dạng.
