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
| T03 · xuất Word/PDF học sinh và giáo viên | Đạt về đáp án: bản học sinh không lộ đáp án, bản giáo viên có đáp án. Đã mở bằng mắt cả 4 tệp, có góp ý L06, L07 |
| Ngân hàng câu hỏi, Phòng thi (mở hộp thoại) | Mở được, 0 lỗi console. Chưa thử luồng đầy đủ |
| T04 · sinh đề bằng AI | Chưa kiểm (cần khóa AI được cấp phép) |
| T05 · thử lại lỗi đã biết | Lỗi `.mjs` của Bản thử 59 vẫn còn (L01) |
| `scripts/mo-app-local.py`, bước đối chiếu `?ui=` | **Lỗi** L05: luôn báo server là bản cũ |

Ảnh minh chứng nằm trong [`minh-chung-ban-thu-13/`](minh-chung-ban-thu-13/). Mỗi lỗi bên dưới ghi tên ảnh tương ứng.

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

**Minh chứng**: [`L01-giao-dien-khong-tai.png`](minh-chung-ban-thu-13/L01-giao-dien-khong-tai.png). Chụp lúc 23:48 ngày 29/11 trên một server nguyên trạng ở cổng 4191, dữ liệu trống. Cùng lúc đó, `curl` cho `katex.mjs` trả `text/plain` ở cổng 4191 và `text/javascript` ở cổng 4192 (có vá).

**Cách tạm để test tiếp**: chạy từ thư mục app.

```
backend\.venv\Scripts\python.exe -c "import mimetypes,sys,uvicorn; mimetypes.add_type('text/javascript','.mjs'); sys.path.insert(0,'backend/src'); uvicorn.run('mach_backend.local_workspace:app',host='127.0.0.1',port=4182)"
```

### L02 · Câu mới chứa chữ gợi ý là nội dung thật, chữ gõ vào bị nối sau (trung bình)

**Bước làm lại**: tạo đề mới → bấm "+ Thêm bài tự luận" (hoặc "Thêm câu hỏi") → bấm chuột vào ô nội dung câu → gõ.

**Mong đợi**: ô trống có chữ gợi ý mờ, hoặc chữ gợi ý được chọn sẵn để gõ đè.

**Thực tế**: phần thân câu mới là chuỗi thật `Nhập nội dung bài tự luận…` (hoặc `Nhập nội dung câu hỏi…`). Bấm vào không chọn chữ này. Chữ gõ vào thành `Nhập nội dung bài tự luận…Giải phương trình 2x + 3 = 11`, và chuỗi này được lưu và còn sau khi tải lại. Nếu giáo viên không tự xóa, chuỗi gợi ý sẽ đi vào bản xuất.

**Minh chứng**: [`L02-1-cau-moi-co-chu-goi-y.png`](minh-chung-ban-thu-13/L02-1-cau-moi-co-chu-goi-y.png) (trước khi gõ), [`L02-2-chu-go-noi-sau-goi-y.png`](minh-chung-ban-thu-13/L02-2-chu-go-noi-sau-goi-y.png) (sau khi gõ). Lần chạy lại lúc 23:48 cho kết quả giống hệt: `Nhập nội dung bài tự luận…Giải phương trình 2x + 3 = 11`.

**Vị trí**: `reference.js` case `add-essay` gán `stem:'Nhập nội dung bài tự luận…'`. `app.js` case `add-question` gán `stem:'Nhập nội dung câu hỏi…'`. `workbench.js` cũng có chuỗi `'Nhập nội dung bài '`.

**Đề xuất**: để `stem` rỗng và dùng placeholder của TipTap, hoặc chọn toàn bộ chuỗi gợi ý khi ô nhận focus lần đầu. Nên chặn xuất hoặc cảnh báo ở Kiểm tra trước khi xuất khi còn chuỗi gợi ý.

### L03 · Một lần Ctrl+Z xóa hết chữ vừa gõ trong câu, rồi con trỏ rời ô soạn (góp ý trải nghiệm)

**Bước làm lại**: ở câu mới, gõ `Giai phuong trinh KT13`, gõ tiếp ` THEM`, đợi 1,5 giây, nhấn Ctrl+Z hai lần.

**Thực tế**: lần Ctrl+Z thứ nhất đưa câu về `Nhập nội dung bài tự luận…` (xóa cả hai đoạn gõ, không chỉ ` THEM`), hiện thông báo "Đã hoàn tác cả phần liên quan". Focus chuyển về `BODY`, nên lần Ctrl+Z thứ hai hoàn tác luôn thao tác thêm câu và câu biến mất. Sau khi tải lại, đề không còn câu nào. Nội dung khác của đề không bị ảnh hưởng, nên đạt tiêu chí T02.

**Minh chứng**: [`L03-1-ctrl-z-lan-1.png`](minh-chung-ban-thu-13/L03-1-ctrl-z-lan-1.png) (câu về chữ gợi ý, có thông báo "Đã hoàn tác cả phần liên quan"), [`L03-2-ctrl-z-lan-2-mat-cau.png`](minh-chung-ban-thu-13/L03-2-ctrl-z-lan-2-mat-cau.png) (câu biến mất). Chạy lại lúc 23:48: sau lần 1 focus ở `BODY`, sau lần 2 không còn ô soạn nào.

**Mong đợi**: Ctrl+Z trong ô soạn hoàn tác theo từng cụm chữ như trình soạn thảo văn bản. Focus ở lại ô soạn để người dùng thấy mình đang hoàn tác gì.

### L04 · Bố cục khổ hẹp (≤ 590 px): ô cỡ chữ bị cắt, trang A4 thu còn 20 %, nút cuối thanh dưới bị che (thấp)

Đo bằng Chrome headless ở 1280×720, 800×900, 590×900, 390×844. Không có khổ nào tràn ngang.

- Ở 590 px và 390 px, ô "Cỡ chữ" rộng 24 px nhưng cần 28 px, hiện `1!` thay vì `15`. Ở 800 px trở lên đủ chỗ.
- Ở 390×844, thanh đầu trang và thanh công cụ chiếm khoảng 440 px chiều cao, trang A4 thu về "Vừa ngang (20%)" nên không đọc được nội dung đề.
- Ở 390 px, nút thứ tư của thanh dưới (sau "Ma trận") bị chip "Học sinh · Ẩn đáp án" che.

**Minh chứng**: [`L04-kho-390.png`](minh-chung-ban-thu-13/L04-kho-390.png), [`L04-kho-590.png`](minh-chung-ban-thu-13/L04-kho-590.png).

### L05 · `mo-app-local.py` luôn coi server đang chạy là bản cũ (trung bình)

**Thực tế**: `verify_served_ui()` đòi HTML trả về phải chứa `/style.css?v=<hash>`, vì `style.css` có trong `PRIORITY_UI_FILES` và tệp này vẫn còn trên đĩa. Nhưng `index.html` đã bỏ thẻ link tới `style.css` từ commit `e633404` và chỉ nạp `assets/tokens.css`, `assets/layout.css`, `assets/paper.css`. Vì vậy hàm luôn trả `Server đang phục vụ bản cũ (thiếu /style.css?v=…)`, kể cả khi `app.js` phục vụ đúng hash trên đĩa.

**Tác động**: hàm kiểm server hiện hành (dòng 320 đến 340) thêm lý do này vào `reasons`. Server đang chạy đúng bản luôn bị coi là cũ, nên mỗi lần mở app script lại đi theo nhánh xử lý server cũ thay vì dùng lại server. Nếu AI đang chạy (`aiBusy=true`) thì script dừng với lỗi. Sau khi khởi động, dòng 438 còn in "Cảnh báo xác minh UI", làm người kiểm tưởng giao diện bị cache cũ.

**Đề xuất**: bỏ `style.css` khỏi `PRIORITY_UI_FILES`, hoặc chỉ kiểm marker của những tệp thực sự xuất hiện trong `index.html`. Thêm test: với `index.html` hiện tại và server phục vụ đúng bản, `verify_served_ui` phải trả `True`.

### L06 · Bảng dữ kiện trong bản xuất khác bảng trên bàn soạn (trung bình)

**Bước làm lại**: dữ liệu trống → mở đề mẫu "Kiểm tra giữa kì I — Địa lí 10" → Xuất đề → bản học sinh Word và PDF → "Vẫn tải bản nháp".

**Thực tế**:

- Trên bàn soạn, bảng tên "Bảng 1. Số người sử dụng thư viện", cột "Khu vực / Số người".
- Ở cả Word và PDF, bảng tên "Bảng 1. Dữ kiện liên kết", cột "Mục / Giá trị".
- Phần đầu đề cũng khác: bàn soạn có hai cột "PHÒNG GIÁO DỤC VÀ ĐÀO TẠO", khung "ĐỀ MINH HỌA" và tiêu đề "PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN"; bản xuất không có những phần này.
- Hai bản xuất cũng khác nhau: PDF tách "Câu 1." thành một dòng riêng; Word để tiêu đề đề bằng phông khác phần thân.

**Vị trí**: tên bảng và tên cột được viết cứng ở `backend/src/mach_backend/word_export.py` (khoảng dòng 938 và 945) và `local_documents.py` (khoảng dòng 542), không lấy từ dữ liệu bảng của đề.

**Mong đợi**: bản xuất giữ tiêu đề và tên cột như giáo viên thấy trên bàn soạn. Nếu chủ ý dùng mẫu in khác, cần ghi rõ cho giáo viên biết.

**Minh chứng**: [`L06-1-ban-soan-bang-khu-vuc-so-nguoi.png`](minh-chung-ban-thu-13/L06-1-ban-soan-bang-khu-vuc-so-nguoi.png), [`L06-2-pdf-hoc-sinh-trang1.png`](minh-chung-ban-thu-13/L06-2-pdf-hoc-sinh-trang1.png), [`L06-3-word-hoc-sinh-trang1.png`](minh-chung-ban-thu-13/L06-3-word-hoc-sinh-trang1.png). Ảnh Word được chuyển sang PDF bằng Microsoft Word trên máy kiểm rồi vẽ thành ảnh.

### L07 · Bản giáo viên in chuỗi kỹ thuật `check.status='review'` (thấp)

**Thực tế**: PDF giáo viên trang 3 có dòng "Lưu ý rà soát: … đang ở trạng thái cần rà soát (check.status='review')." File Word giáo viên có chuỗi này hai lần. Cùng câu 2 có hai dòng "Lưu ý rà soát" gần giống nhau.

**Vị trí**: `backend/src/mach_backend/export_preflight.py` khoảng dòng 453.

**Đề xuất**: bỏ phần `(check.status='review')` khỏi chữ hiển thị và gộp các lưu ý trùng của cùng một câu.

**Minh chứng**: [`L07-pdf-giao-vien-trang3.png`](minh-chung-ban-thu-13/L07-pdf-giao-vien-trang3.png).

### Phần đạt, có ảnh

- Hộp thoại xuất và cổng xác nhận: khi đề còn câu chưa duyệt hoặc câu tự luận chưa có barem, app hiện "Xác nhận xuất" với hai lựa chọn "Quay lại duyệt câu" và "Vẫn tải bản nháp". Ảnh: [`X-hop-thoai-xuat.png`](minh-chung-ban-thu-13/X-hop-thoai-xuat.png).
- Bản học sinh không có đáp án (đã đọc chữ trong Word và xem PDF). Ảnh: [`X-pdf-hoc-sinh-trang2.png`](minh-chung-ban-thu-13/X-pdf-hoc-sinh-trang2.png).
- Ngân hàng câu hỏi mở được, có bộ lọc môn, lớp, dạng, mức độ. Ảnh: [`N-ngan-hang-cau-hoi.png`](minh-chung-ban-thu-13/N-ngan-hang-cau-hoi.png).
- Phòng thi mở được và chặn mở phòng khi đề có lỗi chặn ("Câu tự luận 1 chưa có barem chấm điểm"). Ảnh: [`P-phong-thi.png`](minh-chung-ban-thu-13/P-phong-thi.png).

## Chưa kiểm

- T04 với AI thật (Gemini, DeepSeek, Ollama). Cần khóa được cấp phép và ngữ liệu tự viết.
- Word được xem qua bản chuyển PDF của Microsoft Word, chưa mở trực tiếp trong Word để thử sửa công thức. Đề mẫu Địa lí 10 không có công thức nên phần công thức OMML chỉ có kết quả từ script nhóm.
- Luồng đầy đủ của Phòng thi (mở phòng, học sinh vào làm, chấm, xuất Excel), lưu câu vào Ngân hàng rồi chèn lại, và trang Phân tích.
- Chế độ tài khoản (`CHAY_NHOM_CO_TAI_KHOAN.cmd`, cổng 4185) và ZIP phát hành.
