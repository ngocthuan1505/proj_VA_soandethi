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
| Phòng thi, luồng đầy đủ (30/11) | Đạt: mở phòng, học sinh vào làm trên khổ điện thoại, tự chấm trắc nghiệm, chấm tự luận tay, giám sát, thống kê, tải Excel. Góp ý L08 về Excel |
| Ngân hàng câu hỏi: lưu rồi chèn lại (30/11) | Đạt: giữ barem, Ctrl+Z/Ctrl+Y được, còn sau khi tải lại |
| Chế độ tài khoản cổng 4185 (30/11) | Đạt: tách kho theo tài khoản, mã mời dùng một lần, phân quyền quản trị, sai mật khẩu, đăng xuất |
| Mở Word trực tiếp, sửa công thức (30/11) | Đạt: công thức là OMML thật, sửa được và giữ sau khi lưu, mở lại |
| T04 · sinh đề bằng AI | **Chưa chạy được với AI thật**: máy có Ollama nhưng chưa có model, chưa có khóa Gemini/DeepSeek. Cổng xin phép và thông báo lỗi đã kiểm (L09) |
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
- Phòng thi chặn mở phòng khi đề có lỗi chặn ("Câu tự luận 1 chưa có barem chấm điểm"). Với đề mẫu Địa lí 10, hộp Phòng thi cũng hiện chuỗi `check.status='review'` như L07.

### L08 · Bảng điểm Excel ghi thời gian dạng số mili-giây và trạng thái tiếng Anh (trung bình)

**Bước làm lại**: Phòng thi → chọn phòng → "Thống kê & Excel" → "Tải bảng điểm Excel (.xlsx)".

**Thực tế**: tệp `BangDiem_XBRKXU.xlsx` có điểm đúng với màn hình. Nhưng:

- Cột `BatDau` và `NopBai` ghi số như `1796027469261`, không phải ngày giờ.
- Cột `TrangThai` ghi `in_progress`, `submitted`; cột `TrangThaiCham` ghi `auto_graded`.
- Tên cột không dấu (`HoTen`, `DiemTuDong`).
- Bài đang làm dở cũng ghi `auto_graded` với 0 điểm.

**Đề xuất**: ghi ngày giờ dạng Excel hiểu được theo giờ Việt Nam, dịch trạng thái sang tiếng Việt, đặt tên cột có dấu hoặc thêm một hàng tiêu đề có dấu. Nếu cần tên cột không dấu để nhập vào hệ thống khác thì ghi rõ trong tài liệu.

**Minh chứng**: [`P7-thong-ke-excel.png`](minh-chung-ban-thu-13/P7-thong-ke-excel.png). Tệp Excel chứa tên học sinh thử nên chưa đưa vào repo.

### L09 · Khi chưa có model AI, trợ lý chỉ báo "Ollama trả HTTP 404" (thấp)

**Bước làm lại**: máy có Ollama đang chạy nhưng chưa tải model, app chưa có khóa Gemini/DeepSeek. Tạo đề mới → gõ yêu cầu vào ô Trợ lý → Enter → "Cho phép và gửi ngay".

**Thực tế**: trợ lý trả lời "Ollama trả HTTP 404." App cấu hình mặc định model `qwen2.5:3b`, nhưng `GET /api/tags` của Ollama trả `{"models":[]}`. Thông báo không nói thiếu model nào và không chỉ cách sửa. Không có yêu cầu nào ra khỏi máy.

**Đề xuất**: khi Ollama trả 404, báo "Chưa có model `qwen2.5:3b` trong Ollama. Chạy `ollama pull qwen2.5:3b` hoặc mở Kết nối để chọn nhà cung cấp khác."

**Minh chứng**: [`AI0-khong-co-nha-cung-cap.png`](minh-chung-ban-thu-13/AI0-khong-co-nha-cung-cap.png) (cổng xin phép trước khi gửi), [`AI1-sau-cho-phep.png`](minh-chung-ban-thu-13/AI1-sau-cho-phep.png).

### Phòng thi: luồng đầy đủ (đạt)

Kiểm ngày 30/11 trên kho trống ở cổng 4192 (có vá `.mjs`). Học sinh dùng khổ 390×844, tên học sinh đều là tên thử.

1. Đề mẫu Địa lí 10 bị chặn mở phòng vì Câu 2 cố tình sai đáp án. Sửa đáp án Câu 2 sang C thì mở phòng được, có mã `XBRKXU`, đường dẫn `/phong-thi/XBRKXU` và mã QR. Ảnh: [`P2-mo-phong-co-ma.png`](minh-chung-ban-thu-13/P2-mo-phong-co-ma.png).
2. Học sinh nhập tên, lớp, bấm "Bắt đầu làm bài". Mỗi học sinh nhận mã đề khác nhau (101, 102, …), thứ tự câu và phương án được trộn. Ảnh: [`P3-hoc-sinh-dang-lam.png`](minh-chung-ban-thu-13/P3-hoc-sinh-dang-lam.png).
3. Nộp bài: app hỏi lại khi còn câu chưa làm. Bài đúng cả 4 câu được 4/4, bài sai 2 câu được 2/4, khớp khóa đáp án. Ảnh: [`P4-hoc-sinh-dung-het-4-4.png`](minh-chung-ban-thu-13/P4-hoc-sinh-dung-het-4-4.png), [`P5-hoc-sinh-sai-2-2-4.png`](minh-chung-ban-thu-13/P5-hoc-sinh-sai-2-2-4.png).
4. Giám sát hiển thị đúng trạng thái từng lượt (đang làm, đã nộp, số lần chuyển tab) và có nút "Khóa & thu bài". Ảnh: [`P6-giam-sat.png`](minh-chung-ban-thu-13/P6-giam-sat.png).
5. Thống kê theo câu (tỷ lệ đúng, điểm trung bình) và tải Excel được. Ảnh: [`P7-thong-ke-excel.png`](minh-chung-ban-thu-13/P7-thong-ke-excel.png).
6. Tự luận: tạo đề Toán có một bài tự luận kèm barem, mở phòng `UQVM5A`. Học sinh làm bài và nộp, trang kết quả báo "Điểm tạm (chờ chấm tự luận)". Giáo viên thấy bài làm cạnh barem và lời giải, chấm 1,5/2 điểm kèm nhận xét. API trả `gradingStatus=graded`, `totalScoreP100=150`. Trang kết quả của học sinh cần mã phiên `X-Attempt-Token`, không xem được nếu chỉ có mã lượt. Ảnh: [`P8-hoc-sinh-lam-tu-luan.png`](minh-chung-ban-thu-13/P8-hoc-sinh-lam-tu-luan.png), [`P9-cham-tu-luan.png`](minh-chung-ban-thu-13/P9-cham-tu-luan.png), [`P10-sau-luu-diem.png`](minh-chung-ban-thu-13/P10-sau-luu-diem.png).

Ghi chú: ô "Điểm chấm" là `input type=number`, nên Playwright không gõ được `1,5` mà phải gõ `1.5`. Chưa thử bằng bàn phím trên Chrome tiếng Việt, nên chưa coi đây là lỗi.

### Ngân hàng câu hỏi: lưu rồi chèn lại (đạt)

1. Bấm ★ trên câu tự luận, app báo "Đã lưu Câu 1 vào Ngân hàng câu hỏi".
2. Tạo đề mới trống → Ngân hàng: câu hiện với nhãn Toán · Lớp 9 · Tự luận · 2 điểm. Ảnh: [`N1-ngan-hang-co-cau.png`](minh-chung-ban-thu-13/N1-ngan-hang-co-cau.png).
3. "Chèn vào đề": câu vào đề, giữ lời giải `2x = 8 nên x = 4.` và bước barem. Ảnh: [`N2-chen-tu-ngan-hang.png`](minh-chung-ban-thu-13/N2-chen-tu-ngan-hang.png).
4. Ctrl+Z bỏ câu vừa chèn, Ctrl+Y đưa lại. Tải lại trang thì câu vẫn còn.

### Chế độ tài khoản cổng 4185 (đạt)

Chạy `scripts/chay-nhom-tai-khoan.py --data <thư mục thử> --no-browser`, có vá `.mjs` như L01. Tài khoản thử dùng email `@example.test`. Mật khẩu sinh ngẫu nhiên và chỉ lưu ngoài repo; mã mời không in và không chụp.

- Chưa đăng nhập: `/` chuyển sang `/login`. Ảnh: [`TK1-trang-dang-nhap.png`](minh-chung-ban-thu-13/TK1-trang-dang-nhap.png).
- Nhận mã mời khởi tạo thì tạo được quản trị viên (`role=admin`). Ảnh: [`TK2-A-sau-dang-ky.png`](minh-chung-ban-thu-13/TK2-A-sau-dang-ky.png).
- Quản trị viên mở hộp Tài khoản → "Mời thành viên", và nhận liên kết dùng một lần trong 24 giờ. Ảnh: [`TK6-hop-tai-khoan.png`](minh-chung-ban-thu-13/TK6-hop-tai-khoan.png), [`TK3-A-tao-loi-moi.png`](minh-chung-ban-thu-13/TK3-A-tao-loi-moi.png) (đã che mã mời).
- Giáo viên B nhận lời mời (`role=member`) và không thấy đề "DE RIENG CUA GV A" trong kho của mình. Ảnh: [`TK4-B-khong-thay-de-A.png`](minh-chung-ban-thu-13/TK4-B-khong-thay-de-A.png).
- Dùng lại mã mời của B thì nhận HTTP 400. B tự tạo lời mời thì nhận HTTP 403.
- Sai mật khẩu: báo "Email hoặc mật khẩu chưa đúng." Ảnh: [`TK5-sai-mat-khau.png`](minh-chung-ban-thu-13/TK5-sai-mat-khau.png).
- Đăng xuất: quay về `/login`, gọi `/api/kv` nhận 401. Đăng nhập lại thì đề của A còn nguyên.

Ghi chú: sau khi B đăng nhập lần đầu, kho của B có sẵn đề mẫu Địa lí 10. Đây là đề mẫu, không phải đề của A.

### Mở Word trực tiếp và sửa công thức (đạt)

Đề mẫu Toán 9 ("Mở đề mẫu hoàn chỉnh") có 43 công thức KaTeX trên bàn soạn. Xuất Word học sinh và giáo viên ("Vẫn tải bản nháp"), rồi mở bằng Microsoft Word qua COM:

- Bản học sinh: 2 công thức OMML, 1 hình. Bản giáo viên: 43 công thức, 5 bảng barem. Word mở không báo lỗi hay hỏi sửa tệp.
- Chuyển công thức `y = −2x + 4` sang dạng tuyến tính, sửa thành `y=-3x+5`, dựng lại rồi lưu. Mở lại: vẫn đủ 2 công thức, công thức 2 là `𝑦=−3𝑥+5`. Nghĩa là công thức sửa được trong Word, không phải ảnh.
- Ảnh trang: [`W1-word-hoc-sinh-cong-thuc.png`](minh-chung-ban-thu-13/W1-word-hoc-sinh-cong-thuc.png), [`W2-word-giao-vien-barem.png`](minh-chung-ban-thu-13/W2-word-giao-vien-barem.png), [`W3-word-sau-sua-cong-thuc.png`](minh-chung-ban-thu-13/W3-word-sau-sua-cong-thuc.png). Các trang này do Word xuất PDF rồi vẽ lại thành ảnh.
- Tiêu đề đề và "Hướng dẫn chấm" dùng phông khác phần thân, giống ghi chú ở L06.

## Kiểm lại trên bản mới `1f1f3b9` (30/11/2026)

Nhánh `codex/ban-thu-13` có thêm hai commit ngày 29/11 (`bdfb789`, `1f1f3b9`, tin nhắn ghi "người dùng chỉ cần bấm tạo đề theo ma trận, không cần nối khóa API, hệ thống tự xử lý") cùng các commit nghiệm thu t9 và sửa t6 từ `a207616`. Kiểm trên worktree sạch mới, `uv sync --frozen`, `npm ci`.

| Nhóm kiểm | Kết quả |
| --- | --- |
| `uv run pytest` | 1.122 ca đạt, 5 bỏ qua |
| `ruff check`, `ruff format --check`, `ty check src` | Đạt |
| `npm test` | **4 trong 286 ca không đạt** (M1) |
| `npm run check:team` | **Lỗi**, dừng giữa chừng (M2) |
| L01 đến L09 | **Cả 9 lỗi còn nguyên** (xem bảng dưới) |
| Luồng "Tạo bằng AI theo ma trận" khi chưa có khóa hệ thống | Chưa dùng được, xem M3 |

Trạng thái 9 lỗi cũ trên `1f1f3b9`:

| Mã | Còn không | Cách kiểm |
| --- | --- | --- |
| L01 | Còn | `katex.mjs` vẫn trả `text/plain` trên server không vá, `local_workspace.py` không có `mimetypes` |
| L02 | Còn | Chạy lại: chữ gõ thành `Nhập nội dung bài tự luận…Giải phương trình 2x + 3 = 11` |
| L03 | Còn | Ctrl+Z lần 1 về chữ gợi ý, focus ở `BODY`; lần 2 mất câu |
| L04 | Còn | Ô cỡ chữ ở 590 px và 390 px vẫn rộng 24 px, cần 28 px |
| L05 | Còn | `scripts/mo-app-local.py` dòng 26 vẫn có `style.css`, `index.html` không dùng |
| L06, L07 | Còn | Chuỗi cứng vẫn ở `word_export.py` dòng 989, `local_documents.py` dòng 585, `export_preflight.py` dòng 453 |
| L08, L09 | Chưa chạy lại | Mã nguồn tạo Excel và thông báo Ollama không đổi trong hai commit mới |

### M1 · `npm test`: 4 ca không đạt sau commit `bdfb789` (trung bình)

`node --test "tests/*.test.mjs"` cho 282 đạt, 4 không đạt. Cả 4 là ca kiểm chuỗi trong mã nguồn `workbench.js` (commit `bdfb789` viết lại khoảng 1.400 dòng file này):

- `tests/reference.test.mjs:220`: thiếu `ev.target.id==='chat-time-preset'` trong `workbench.js`.
- `tests/selection.test.mjs:23`: câu "Tạo câu 5 về thẩm thấu" được nhận diện là `chat`, test mong đợi `edit`.
- `tests/uv60-frontend.test.mjs:58`: thiếu `teacherFilesOnly:Boolean(e.strictTeacherOnly)`.
- `tests/uv61-frontend.test.mjs:276`: thiếu `examId:e.id,text,effort:`.

Ba ca là kiểm chuỗi nên chỉ cho biết đoạn mã đã đổi, chưa chứng minh chức năng hỏng. Ca `selection.test.mjs:23` kiểm hành vi nên đáng xem kỹ hơn. Người sửa `workbench.js` cần xem lại: khôi phục chỗ bị mất, hoặc cập nhật test nếu chủ ý đổi.

### M2 · `npm run check:team` lỗi vì liên kết hỏng trong `docs/context/THUC_HANH.md` (trung bình)

`scripts/check-team.mjs:26` dừng với `ENOENT: no such file or directory, stat '...\ exam - rooms.js'`. Nguyên nhân: commit `bdfb789` làm hỏng định dạng tệp bàn giao `docs/context/THUC_HANH.md`. Dòng 42 hiện là `- **Sửa[`exam - rooms.js`](../../ exam - rooms.js)`, xuống dòng giữa chữ in đậm, thụt lề sai và đường dẫn có khoảng trắng đầu. Commit đổi 155 dòng của tệp này. Cần dựng lại từ bản `a207616` rồi chỉ thêm phần mới. Mức độ trung bình vì CI của nhóm sẽ đỏ.

### M3 · "Tạo bằng AI theo ma trận" không chạy khi chưa có khóa hệ thống, và không có đường thoát (trung bình)

**Bước làm lại**: máy chưa có khóa DeepSeek, chưa có model Ollama (như máy kiểm). Tạo đề mới → "Tạo bằng AI theo ma trận" → "Soạn đề Toán theo ma trận" → "Dùng ma trận này" → "Hỏi AI" → "Bắt đầu soạn".

**Thực tế**: các bước hiện nhưng không chạy. Thông báo: "Cần cho phép gửi nguồn tới Ollama trên máy trước khi sinh." kèm "Thử lại" và "Đóng". `GET /api/status` trả `managedAi: true`, `agyAvailable: false`, `deepseek.hasKey: false`, nên không có AI của hệ thống để dùng. Không có yêu cầu nào ra khỏi máy (đã kiểm các request mạng).

**Vấn đề**: nội dung commit hứa "không cần nối khóa API". Nhưng khi hệ thống chưa cấu hình khóa, giáo viên chỉ thấy câu nhắc về Ollama, không thấy nút cho phép và không biết phải nhờ quản trị viên cấu hình.

**Đề xuất**: khi `managedAi` bật nhưng chưa có dịch vụ AI nào của hệ thống, báo rõ "Hệ thống chưa được quản trị viên cấu hình AI", chỉ tới màn cấu hình (với quản trị viên) hoặc người quản trị (với thành viên). Nếu cần sự cho phép gửi dữ liệu thì hiện nút "Cho phép" ngay tại chỗ.

**Minh chứng**: [`M2-ma-tran-can-ollama.png`](minh-chung-ban-thu-13/M2-ma-tran-can-ollama.png).

### Thay đổi giao diện đáng ghi nhận (không phải lỗi)

- Nút "Tạo đề mới" ở thanh đầu trang đã bỏ. Muốn tạo đề phải vào "Kho đề" rồi bấm "Tạo đề mới", hoặc dùng "Bắt đầu soạn đề" trên Trang chủ. Các script kiểm cũ gọi nút này sẽ hỏng.
- Trang chủ mới có ô mô tả đề, nút gợi ý và danh sách "Đề gần đây". Ảnh: [`M1-trang-chu-ban-moi.png`](minh-chung-ban-thu-13/M1-trang-chu-ban-moi.png).
- Thêm panel quản trị "AI do máy chủ điều phối" (`server-ai.js`) để quản trị viên nhập khóa DeepSeek. Chưa kiểm vì cần khóa thật.

## Kiểm lại trên bản mới nhất `3657ed3` (1/12/2026)

Nhánh `codex/ban-thu-13` có thêm 17 commit sau `1f1f3b9`, gồm "Sửa MIME ES module", "Vá trọn bộ 25 lỗi QA" và "Sửa 43 lỗi PC". Kiểm trên worktree sạch mới, `uv sync --frozen`, `npm ci`, server chạy **không vá** `.mjs`.

| Nhóm kiểm | Kết quả |
| --- | --- |
| `uv run pytest` | 1.237 ca đạt, 5 bỏ qua |
| `ruff check`, `ruff format --check`, `ty check src` | Đạt |
| `npm test` | 330 đạt, **1 không đạt** (V6) |
| `npm run check:team` | Đạt (`Team plan OK`). M2 đã được sửa |
| Duyệt 7 màn hình ở 1440, 768, 390 px | 0 lỗi console, 0 lỗi HTTP, không tràn ngang trang |

Trạng thái các lỗi cũ trên `3657ed3`:

| Mã | Còn không | Ghi chú |
| --- | --- | --- |
| L01 | **Đã sửa** | `katex.mjs` trả `text/javascript` trên server không vá; `local_workspace.py` có `mimetypes.add_type` |
| L02 | Còn | Chữ gõ vẫn thành `Nhập nội dung câu hỏi…Giải phương trình 2x + 3 = 11` |
| L03 | Còn | Ctrl+Z lần 1 về chữ gợi ý, focus ở `BODY`; lần 2 mất câu |
| L04 | **Sửa một phần** | Ô cỡ chữ đã đủ rộng (28/28 ở 590 và 390 px). Các phần khác của L04 chưa kiểm lại, xem V3 |
| L05 | Còn | `scripts/mo-app-local.py` dòng 26 vẫn có `style.css` |
| L06 | Còn | `word_export.py` dòng 987 vẫn viết cứng "Dữ kiện liên kết" |
| L07 | **Đã sửa** | Chuỗi `check.status='review'` không còn trong `export_preflight.py` |
| M1, M2 | **Đã sửa** | `npm test` chỉ còn 1 ca không đạt (V6), `check:team` đạt |
| L08, L09, M3 | Chưa chạy lại | Cần kiểm tiếp |

### V1 · Trang chủ: chữ "ĐỀ KIỂM TRA" bị tách dấu huyền (thấp, dễ thấy)

Ở khung xem trước đề trên Trang chủ, tiêu đề hiện "ĐÊ` KIỂM TRA": dấu huyền rời khỏi chữ Ê. Mã nguồn trong `home.js` dòng 969 viết đúng (`ĐỀ`). Nguyên nhân: `.home-demo-paper` dùng phông `Georgia` (`font-family:var(--font-paper,Georgia,serif)`), phông này không có chữ Ề dựng sẵn nên Chrome ghép dấu rời. Bàn soạn dùng Times New Roman nên không bị. Lỗi thấy ở cả máy tính và điện thoại.

**Đề xuất**: đổi sang phông có đủ dấu tiếng Việt (Times New Roman, Cambria) hoặc thêm phông dự phòng.

**Minh chứng**: [`V1-trang-chu-chu-de-bi-tach-dau.png`](minh-chung-ban-thu-13/V1-trang-chu-chu-de-bi-tach-dau.png).

### V2 · Thông báo "Đã tạo đề riêng · 0 yêu cầu được áp dụng" che thanh công cụ (thấp, dễ thấy)

Sau khi bấm "Tạo đề mới", thông báo đen ở góc phải phủ lên các nút "Thêm", "Đề", "Đáp án" của thanh công cụ trong vài giây. Nội dung thông báo cũng khó hiểu với giáo viên ("0 yêu cầu được áp dụng"). Bài kiểm `t10` của nhóm cũng có mục "toast không che Tải bản nháp", nên đây là chỗ nhóm đã quan tâm nhưng còn sót.

**Đề xuất**: đặt thông báo ở góc dưới hoặc giữa phía trên, đổi chữ thành "Đã tạo đề mới".

**Minh chứng**: [`V2-thong-bao-che-thanh-cong-cu.png`](minh-chung-ban-thu-13/V2-thong-bao-che-thanh-cong-cu.png).

### V3 · Điện thoại 390 px: thanh đầu bị cắt, trang đề thu rất nhỏ (trung bình, dễ thấy)

- Thanh đầu có "Lệnh nhanh Ctrl+K" (phím tắt không dùng trên điện thoại), nút "Xuất đề" bị cắt ở mép phải, nút "Hỏi AI" và tài khoản bị đẩy ra ngoài màn hình, phải vuốt ngang mới thấy.
- Thanh công cụ chiếm chiều cao lớn, trang A4 thu còn 40%, chữ trong đề không đọc được.
- Thanh dưới có nút thứ tư bị chip "Học sinh · Ẩn đáp án" che một phần (giống L04).

**Đề xuất**: ẩn "Lệnh nhanh" và "Tối" vào menu trên khổ hẹp, gộp các nút còn lại, cho trang A4 vừa chiều ngang.

**Minh chứng**: [`V3-dien-thoai-thanh-dau-bi-cat.png`](minh-chung-ban-thu-13/V3-dien-thoai-thanh-dau-bi-cat.png).

### V4 · Ô chọn phông và cỡ chữ bị cắt chữ ở màn hình 1440 px (thấp)

Trên thanh công cụ, các ô "Văn bản thường" và "Times New Roman" hiện thành "Văn bản thư" và "Times New Ror", chữ bị cắt ở giữa. Tên đề ở thanh đầu cũng bị rút thành "Kiểm tra …" dù còn chỗ trống. Ở màn hình 768 px, tên đề chỉ còn "Kiể…".

### V5 · Tạo đề trống vẫn hiện khối "Khớp ma trận: Cần rà 4 câu thiếu" (thấp)

Đề mới chưa có câu nào nhưng đã hiện cảnh báo vàng "Cần rà: 4 câu thiếu" và "0/4 câu". Giáo viên chưa tạo ma trận nên không biết "4 câu" từ đâu ra. Nên ẩn khối này đến khi có ma trận.

### V6 · `npm test`: ca `t10-reminders-layout` không đạt (trung bình)

`tests/t10-reminders-layout.test.mjs:155` chờ `.matrix-writing-paper[data-phase="running"] .matrix-writing-message span` hiện trong 6 giây và hết thời gian ở dòng 659. Chạy riêng ca này vẫn không đạt, nên không phải do máy bận. Có thể ca này cần dịch vụ AI chạy được (máy kiểm chưa có model hay khóa). Cần người viết ca kiểm tra xem ca có cần giả lập AI không.

### Phần dễ thấy đã đạt

- Chế độ tối (nút "Tối" ở thanh đầu): chuyển được sang giao diện tối, màu chữ và nền đủ rõ ở Soạn đề, Trang chủ, Phòng thi.
- Trang chủ mới đọc rõ ở cả 3 khổ, nút bấm không tràn.
- Không có lỗi console hay lỗi HTTP ở 7 màn hình.

## Chưa kiểm

- T04 với AI thật. Ollama đã cài và đang chạy nhưng chưa có model. Cách làm tiếp, chọn một:
  - Tải model chạy tại máy, khoảng 2 GB: `ollama pull qwen2.5:3b`. Dữ liệu không ra khỏi máy.
  - Người được cấp khóa tự nhập khóa Gemini/DeepSeek trong Kết nối, rồi dùng ngữ liệu tự viết.
- Panel quản trị "AI do máy chủ điều phối" và luồng soạn theo ma trận khi đã có khóa hệ thống (cần khóa được cấp phép).
- Trang Phân tích, chế độ "Khóa & thu bài", chấm lại toàn phòng, và mở phòng qua mạng LAN.
- Chế độ tài khoản khi chạy đúng `CHAY_NHOM_CO_TAI_KHOAN.cmd` không vá: theo L01, rất có thể cũng không tải được giao diện, chưa thử.
- ZIP phát hành.
