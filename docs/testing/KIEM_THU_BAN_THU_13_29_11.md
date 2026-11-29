# Kiểm thử nhánh `codex/ban-thu-13` ngày 29/11/2026

Bản kiểm: commit `a207616` (28/11/2026), là commit mới nhất của `origin/codex/ban-thu-13`. Nhánh này chứa toàn bộ Bản thử 59 (`26f594f`) và thêm 91 commit. Kiểm trên một worktree sạch.

Máy kiểm: Windows 11, Chrome 158 (headless qua `playwright-core` của repo), Python 3.12.16 do `uv` 0.13.8 cài, Node 26.12.1. Dữ liệu dùng đề mẫu và chữ tự gõ. Không gửi dữ liệu nào tới dịch vụ AI.

## Tóm tắt

| Nhóm kiểm | Kết quả |
| --- | --- |
| `uv sync --frozen`, `uv run pytest` | 1.104 ca đạt, 3 ca con đạt, 5 ca bỏ qua (cần `--smoke-ollama-model`), 1 cảnh báo deprecation |
| `uv run ruff check .`, `uv run ruff format --check .`, `uv run ty check src` | Đạt |
| `npm ci`, `npm test` | 269/269 ca đạt |
| `npm run check:team` | 14/14 ca đạt, `Team plan OK` |
| `scripts/kiem-ui-redesign.mjs` chạy nguyên trạng | **Lỗi**: giao diện không tải, xem L01 |
| `scripts/kiem-ui-redesign.mjs` có vá `.mjs` | Đạt cả sáu nhóm. 0 lỗi console, JS, HTTP. Xuất DOCX/PDF học sinh không lộ đáp án, PDF giáo viên có đáp án |
| T01 · tạo đề, lưu, mở lại (Chrome, có vá `.mjs`) | Đạt. Nội dung gõ vào câu mới còn nguyên sau khi tải lại |
| T02 · sửa một đoạn, hoàn tác | Đạt theo tiêu chí, có góp ý L03 |
| T03 · xuất Word/PDF học sinh và giáo viên | Đạt qua script nhóm (kiểm cấu trúc tệp, chưa mở bằng mắt) |
| T04 · sinh đề bằng AI | Chưa kiểm (cần khóa AI được cấp phép) |
| T05 · thử lại lỗi đã biết | Lỗi `.mjs` của Bản thử 59 vẫn còn (L01) |

## Lỗi và góp ý

### L01 · Windows: bàn soạn không tải vì `.mjs` bị trả về dạng `text/plain` (chặn, còn từ Bản thử 59)

**Bước làm lại**

1. Trên máy Windows có khóa registry `HKCR\.mjs` với `Content Type = text/plain` (máy kiểm có sẵn khóa này), chạy `CHAY_THU_NHOM.cmd` hoặc `uvicorn mach_backend.local_workspace:app`.
2. Mở `http://127.0.0.1:4182/`.

**Mong đợi**: bàn soạn mở.

**Thực tế**: trang báo "Chưa tải được bàn soạn". Console:

```
Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/plain".
Không tải được giao diện bàn soạn: TypeError: Failed to fetch dynamically imported module: .../app.js?v=…
```

`curl` cho `GET /assets/katex/katex.mjs` trả `text/plain; charset=utf-8`, còn `GET /app.js` trả `application/javascript`. `app.js` → `editor.js`, `math-content.js`, `composer.js` cùng import `./assets/katex/katex.mjs`, nên cả giao diện không tải. Chạy nguyên trạng `scripts/kiem-ui-redesign.mjs` trên máy kiểm cũng hết thời gian chờ ở `waitReady` vì lý do này.

**Nguyên nhân**: hàm `static()` trong `backend/src/mach_backend/local_workspace.py` trả file bằng `FileResponse` mà không ghi `media_type`. Starlette đoán kiểu bằng `mimetypes` của Python. Trên Windows, `mimetypes` đọc registry, nên `mimetypes.guess_type('x.mjs')` trả `('text/plain', None)` khi registry ghi như vậy. CI chạy Linux nên không gặp. Lỗi phụ thuộc máy, nên có thể máy của người phát hành không bị.

**Đề xuất sửa**: khai báo kiểu `.mjs` trước khi phục vụ file tĩnh, ví dụ `mimetypes.add_type("text/javascript", ".mjs")` ở đầu `local_workspace.py`, hoặc truyền `media_type="text/javascript"` cho `.js`/`.mjs` trong `static()`. Thêm test gọi `GET /assets/katex/katex.mjs` và kiểm `content-type` chứa `javascript`.

**Cách tạm để test tiếp**: chạy từ thư mục app.

```
backend\.venv\Scripts\python.exe -c "import mimetypes,sys,uvicorn; mimetypes.add_type('text/javascript','.mjs'); sys.path.insert(0,'backend/src'); uvicorn.run('mach_backend.local_workspace:app',host='127.0.0.1',port=4182)"
```

### L02 · Câu mới chứa chữ gợi ý là nội dung thật, chữ gõ vào bị nối sau (trung bình)

**Bước làm lại**: tạo đề mới → bấm "+ Thêm bài tự luận" (hoặc "Thêm câu hỏi") → bấm chuột vào ô nội dung câu → gõ.

**Mong đợi**: ô trống có chữ gợi ý mờ, hoặc chữ gợi ý được chọn sẵn để gõ đè.

**Thực tế**: phần thân câu mới là chuỗi thật `Nhập nội dung bài tự luận…` (hoặc `Nhập nội dung câu hỏi…`). Bấm vào không chọn chữ này. Chữ gõ vào thành `Nhập nội dung bài tự luận…Giải phương trình 2x + 3 = 11`, và chuỗi này được lưu và còn sau khi tải lại. Nếu giáo viên không tự xóa, chuỗi gợi ý sẽ đi vào bản xuất.

**Vị trí**: `reference.js` case `add-essay` gán `stem:'Nhập nội dung bài tự luận…'`. `app.js` case `add-question` gán `stem:'Nhập nội dung câu hỏi…'`. `workbench.js` cũng có chuỗi `'Nhập nội dung bài '`.

**Đề xuất**: để `stem` rỗng và dùng placeholder của TipTap, hoặc chọn toàn bộ chuỗi gợi ý khi ô nhận focus lần đầu. Nên chặn xuất hoặc cảnh báo ở Kiểm tra trước khi xuất khi còn chuỗi gợi ý.

### L03 · Một lần Ctrl+Z xóa hết chữ vừa gõ trong câu, rồi con trỏ rời ô soạn (góp ý trải nghiệm)

**Bước làm lại**: ở câu mới, gõ `Giai phuong trinh KT13`, gõ tiếp ` THEM`, đợi 1,5 giây, nhấn Ctrl+Z hai lần.

**Thực tế**: lần Ctrl+Z thứ nhất đưa câu về `Nhập nội dung bài tự luận…` (xóa cả hai đoạn gõ, không chỉ ` THEM`), hiện thông báo "Đã hoàn tác cả phần liên quan". Focus chuyển về `BODY`, nên lần Ctrl+Z thứ hai hoàn tác luôn thao tác thêm câu và câu biến mất. Sau khi tải lại, đề không còn câu nào. Nội dung khác của đề không bị ảnh hưởng, nên đạt tiêu chí T02.

**Mong đợi**: Ctrl+Z trong ô soạn hoàn tác theo từng cụm chữ như trình soạn thảo văn bản. Focus ở lại ô soạn để người dùng thấy mình đang hoàn tác gì.

### L04 · Bố cục khổ hẹp (≤ 590 px): ô cỡ chữ bị cắt, trang A4 thu còn 20 %, nút cuối thanh dưới bị che (thấp)

Đo bằng Chrome headless ở 1280×720, 800×900, 590×900, 390×844. Không có khổ nào tràn ngang.

- Ở 590 px và 390 px, ô "Cỡ chữ" rộng 24 px nhưng cần 28 px, hiện `1!` thay vì `15`. Ở 800 px trở lên đủ chỗ.
- Ở 390×844, thanh đầu trang và thanh công cụ chiếm khoảng 440 px chiều cao, trang A4 thu về "Vừa ngang (20%)" nên không đọc được nội dung đề.
- Ở 390 px, nút thứ tư của thanh dưới (sau "Ma trận") bị chip "Học sinh · Ẩn đáp án" che.

## Chưa kiểm

- T04 với AI thật (Gemini, DeepSeek, Ollama). Cần khóa được cấp phép và ngữ liệu tự viết.
- Mở bằng mắt bốn tệp Word/PDF. Script chỉ kiểm cấu trúc: có công thức OMML, có ảnh, bản học sinh không có đáp án, bản giáo viên có đáp án.
- Luồng Phòng thi, Ngân hàng câu hỏi, Phân tích ngoài phần `kiem-ui-redesign.mjs` đã phủ.
- Chế độ tài khoản (`CHAY_NHOM_CO_TAI_KHOAN.cmd`, cổng 4185) và ZIP phát hành.
- Bước đối chiếu `?ui=` của `scripts/mo-app-local.py`: `verify_served_ui` báo "Server đang phục vụ bản cũ (thiếu /style.css?v=…)" dù `app.js` phục vụ khớp hash trên đĩa. `index.html` của nhánh này không còn dùng `style.css`, nên đây có thể là kiểm cũ cần cập nhật. Chưa đọc kỹ để kết luận.
