# Backend chính của đồ án — Python

Python là ngôn ngữ chính theo quy định môn học. Backend đích: **FastAPI**, validation Pydantic và core nghiệp vụ Python; database/AI/job/tài liệu cũng do Python thực thi. JavaScript chỉ dùng frontend/editor, build và test UI. Không tạo Python facade gọi sang Node để thực hiện toàn bộ nghiệp vụ.

## Chạy bản tích hợp Python

Dùng [hướng dẫn bản 13](../HUONG_DAN_TEST_NHOM.md) trên Windows hoặc chạy FastAPI trực tiếp từ thư mục `backend/` trên máy có Python 3.12 và uv:

```sh
uv sync --frozen
MACH_DATA_DIR=../outputs/test-python/data uv run --frozen uvicorn mach_backend.local_workspace:app --app-dir src --host 127.0.0.1 --port 4188
```

Mở `http://127.0.0.1:4188/`. Lệnh trên dùng cú pháp shell Linux/macOS. Trên Windows dùng các file CMD trong hướng dẫn để tự chọn kho thử và cổng. Chế độ tài khoản của bản 13 khởi chạy bằng `CHAY_NHOM_CO_TAI_KHOAN.cmd`. Bàn soạn, lưu đề, sinh/kiểm, nhập và xuất của bản 13 đi qua API Python. Xem [bằng chứng kiểm bản 13](../docs/testing/NGHIEM_THU_BAN_13.md).

`mach_backend.main:app` là scaffold lịch sử, chỉ có health/readiness. Cổng 8000 trong tài liệu cũ là cổng ví dụ của scaffold. [Chẩn đoán lỗi cổng](../docs/team/LOI_CONG_API.md).

Từ thư mục gốc, `npm start` cũng mở bàn soạn FastAPI ở cổng 4182. uv cài thư viện Python theo lockfile. Nếu cổng bận, dùng `npm start -- --port 4188`.

## Docker tại máy

Từ thư mục gốc, chạy:

```sh
docker build -t soande-python .
docker run --rm --env-file /path/to/server.env --publish 127.0.0.1:4182:4182 --volume soande-python-data:/var/lib/soande soande-python
```

Mở `http://127.0.0.1:4182/login`. Image mặc định chạy chế độ có tài khoản cùng Chromium để hỗ trợ xuất tài liệu. Tệp môi trường riêng cần đặt `MACH_TEAM_ADMIN_PASSWORD` (10–200 ký tự), không đưa vào repo. Đăng nhập bằng `dev_test`. Volume giữ dữ liệu nhóm ở `/var/lib/soande/team`; dữ liệu chế độ cá nhân cũ cần được sao lưu và chuyển riêng, không tự nhập thành dữ liệu nhóm. Cú pháp publish trên giới hạn truy cập vào máy đang chạy. Khi mở cho mạng nội bộ, đặt `MACH_TEAM_ALLOWED_HOSTS` theo tên miền/IP phục vụ. Đặt `MACH_TEAM_HTTPS=1` khi truy cập qua HTTPS. `MACH_TEAM_MAX_WORKSPACES` mặc định 32 (tối thiểu 2) giới hạn kho trong bộ nhớ; kho nhàn rỗi được mở lại từ đĩa khi cần, kho quản trị và tác vụ đang chạy được giữ.

[Compose triển khai cũ](../deploy/README.md) giữ image Node và volume legacy để đối chiếu. Chuyển dữ liệu giữa hai bản là công việc migration riêng.

## Kiểm tra

Cache phản hồi AI nằm trong RAM theo từng kho/tài khoản, hết hạn sau 15 phút,
tối đa 128 mục và 4 MB mỗi kho. Khóa cache bao gồm yêu cầu đầy đủ, nguồn,
loại tác vụ và chuỗi model; đổi cấu hình kết nối làm mất hiệu lực cache.
Áp dụng cho các luồng dùng FixedTaskRouter (sinh đề, giải độc lập, sửa câu),
không cache trò chuyện tự do, lỗi dịch vụ hoặc nội dung không phải JSON hợp lệ.
Các bước kiểm và kiểm revision vẫn chạy khi lấy kết quả cũ.
`POST /api/ai/cache/clear` xóa cache của tài khoản hiện tại khi cần gọi mới;
tắt backend hoặc giải phóng kho khỏi bộ nhớ cũng xóa cache. Không lưu xuống đĩa.

```sh
uv run pytest
uv run ruff check .
uv run ruff format --check .
uv run ty check src
```

Thêm phụ thuộc bằng `uv add`, thêm tool dev bằng `uv add --dev`, commit cả `pyproject.toml` và `uv.lock`. Không commit `.venv`, `.env`, DB thật hoặc khóa. Không thêm thư viện DB/AI/OCR hàng loạt trước khi task chọn và thử compatibility.

## Phân vùng triển khai tiếp

- BE-2: router/auth/dependency/DTO API; cấu trúc module được tạo theo nhu cầu task.
- BE-3: repository, transaction, versioning, migration theo ADR.
- BE-1 (Thuận): AI provider/worker/orchestration và xác thực dữ liệu AI trong Python.
- BE-4: import/OCR/export bằng thư viện hoặc công cụ hỗ trợ do Python điều phối. PDF.js/KaTeX/TipTap trình duyệt chỉ hỗ trợ UI; không chuyển toàn bộ core sang Node service.
- BE-5: job/cancel/SSE, tích hợp pytest, CI và kiểm nghiệm lỗi.

Luồng đối chiếu `npm run start:legacy` và các file `*.mjs` backend tại gốc là **legacy reference** để đọc hành vi và giữ demo trong quá trình chuyển đổi. Các kiểm tra cũ vẫn cần chạy để lập golden test; không dùng số lượng dòng Python hoặc đổi đuôi file để chứng minh đã đáp ứng quy định.


### Giới hạn mỗi lần lưu kho đề

PUT `/api/kv` với marker `X-Workspace-Write: state` mặc định nhận tối đa 512 MiB cho toàn bộ kho đề và lịch sử. Đặt biến môi trường `MACH_WORKSPACE_MAX_MB` trước khi khởi động backend để đổi mức này (32–1024 MiB; giá trị không phải số dùng mặc định 512). Ví dụ PowerShell: `$env:MACH_WORKSPACE_MAX_MB = '768'`. Áp dụng chung local/team, vẫn giữ kiểm Origin, kho riêng và If-Match. Đây là giới hạn mỗi request lưu, không phải dung lượng tổng của thư mục trên đĩa. Giới hạn tệp thông thường và khôi phục backup là các giới hạn riêng, không thay theo biến này.

Bìa SGK dùng JPEG tĩnh lấy từ trang PDF đầu. Khi bổ sung PDF/danh mục, chạy `python scripts/tao-bia-sgk.py` từ gốc repo trong môi trường có `pypdfium2` và `Pillow`; không cần cài hai gói này thêm vào backend chỉ để hiển thị bìa có sẵn.


## Đọc PDF/ảnh local với Marker (tùy chọn)

Backend không nhập Marker/model vào tiến trình web. Cài `requirements-marker.txt` trong một môi trường Python riêng, rồi đặt `MACH_MARKER_PYTHON` thành đường dẫn Python của môi trường đó trước khi chạy máy chủ. Nếu đã có `marker_single` trong PATH, adapter thử Python bên cạnh bản cài đó; phiên bản worker được khóa và kiểm ở 2.2.1. Không cần Redis hoặc Node API. Không thay môi trường backend hiện có chỉ để cài model.

Worker dùng chế độ CPU `fast`, `use_llm=False`, không khởi động Surya inference server và không nhận khóa/proxy/cấu hình AI từ tiến trình web. Lần đầu có thể tải model công khai; tài liệu không được gửi tới dịch vụ OCR trả phí. Cần kiểm tra giấy phép code và trọng số cho mục đích triển khai của đơn vị. Việc cài worker chỉ ở máy local; không tự thao tác GreenNode.

API `/api/local-ocr` nhận fileId đã tải lên hoặc bookId trong danh mục SGK, tạo lượt đọc riêng theo tài khoản. GET trạng thái, DELETE hủy, POST `/retry` tiếp tục, GET/PUT `/pages/{number}` đọc/sửa/xác nhận trang và POST `/confirm` lấy bản đủ xác nhận để thêm nguồn. Mỗi tài khoản tối đa 4 lượt chờ/chạy, một worker nặng chạy tại một thời điểm trong tiến trình máy chủ. Trang xong được lưu SQLite, retry không ghi đè trang giáo viên đã xác nhận. Model được nạp một lần cho các trang cần OCR của một lượt. Đóng UI không tự hủy; mở lại cùng tệp dùng hash để lấy lượt cũ. Các lượt đang dở được tiếp tục khi kiểm tra trạng thái sau khi khởi động lại.

PDF có lớp chữ dùng đường nhanh trước; trang không đọc được dùng Marker. Giới hạn nguồn tải lên giữ 15 MB; sách trong danh mục dùng giới hạn riêng hiện có, tối đa 2.000 trang trong pipeline mới. OCR là bản chờ duyệt, không sửa đề hay tự gắn nguồn. Cần xác nhận từng trang trước khi API cho phép thêm nguồn.

**Giới hạn đã quan sát:** CPU fast đọc được văn bản Việt nhưng có sai dấu và công thức tích phân trong PDF Vi tích phân 2B. Không coi `done` là xác nhận nội dung đúng. Chưa tích hợp/đo chế độ VLM/GPU, không cam kết độ chính xác hoặc thời gian cho toàn bộ SGK. Nhật ký worker nằm riêng trong thư mục dữ liệu lượt đọc, không trả lỗi thô hay đường dẫn máy chủ ra UI.


Lối vào mặc định: **Nguồn → Thêm nguồn → tải ảnh/PDF**. Tệp xuất hiện ngay trong danh sách, tự đọc trên máy tới hết tài liệu; không hỏi phương pháp OCR hay số trang. Viền ô tên tệp nhấp nháy nhẹ và hiển thị phần trăm khi đọc, dừng khi kết quả đã lưu hoặc khi gặp lỗi. Có hỗ trợ giảm chuyển động của hệ điều hành. Tải lại trang sẽ tiếp tục theo dõi job đã lưu, không tạo lại tệp. Không tự chọn tài liệu chưa duyệt cho AI. Với tài liệu hoặc SGK đã có, mở tài liệu rồi chọn **Đọc trên máy · theo đợt**. Chọn trang, đối chiếu bản gốc và bấm **Lưu và xác nhận trang**; khi đợt đọc dừng, có thể **Thêm các trang đã đối chiếu vào nguồn**. Trang chưa duyệt không được gắn nguồn. Có thể xem/sửa trang đã đọc trong lúc các trang khác đang xử lý. Bbox được giữ để dùng sau, viewer hiện tại trích dẫn theo trang/đoạn, chưa bổ sung highlight vùng.

Bằng chứng kiểm thử và giới hạn chính xác của từng lượt được ghi trong `docs/context/THUC_HANH.md`. Không coi các lỗi hồi quy nền của xuất/chia mã đề đã được sửa nhờ tích hợp OCR.


## SGK dùng chung và đọc tài liệu theo đợt

Thư viện chung chỉ nhận sách trong `assets/textbook-catalog.json`, lưu ở `.data/textbook-library` (đổi bằng `MACH_TEXTBOOK_LIBRARY_DIR`). Tài liệu tải lên và bản đối chiếu riêng vẫn nằm trong kho từng tài khoản, không được nhập vào thư viện chung. Khi chọn SGK, backend tái sử dụng chỉ mục; chọn chương lấy nội dung đầy đủ theo số trang PDF, không dùng vài đoạn mẫu thay cho cả chương. Các trang chưa đọc trong chương vẫn được đánh dấu thiếu. Bản OCR riêng đã duyệt của giáo viên được giữ riêng.

Chuẩn bị trước từ gốc repo, trong môi trường Python backend:

```powershell
$env:PYTHONPATH = 'backend/src'
backend/.venv/Scripts/python.exe -m mach_backend.prepare_textbooks --project .
```

Lệnh trên chỉ lấy lớp chữ có sẵn. Thêm `--ocr --batch-size 20` để đọc scan bằng Marker local; dùng `--book-id <id>` để giới hạn sách. Lần sau dùng lại cache. Có khóa hệ điều hành theo lượt để CLI/web không chạy trùng một job, tự nhả khi tiến trình chết. Vẫn tránh chạy nhiều tiến trình OCR đồng thời cho cùng thư viện để giữ ngân sách CPU/RAM. Chưa kiểm chứng vận hành nhiều tiến trình web cùng chạy worker.

Quản trị viên có thể POST `/api/textbook-library/prepare` với `bookIds`, `ocr`, `batchSize`; GET `/api/textbook-library` xem trạng thái. Các route `/api/textbook-library/ocr` giống OCR riêng nhưng chỉ quản trị viên được đọc, sửa, hủy và xác nhận; không nhận fileId riêng. Chuẩn bị theo đợt sẽ tiếp tục các trang khác khi có trang lỗi, trả trạng thái partial và giữ bản cần đối chiếu; currentBookId/currentJobId cho biết sách đang đọc. OCR chung vẫn phải được quản trị viên đối chiếu từng trang rồi xác nhận một lần trước khi chia sẻ cho giáo viên. Không tự duyệt toàn bộ bằng máy. Chưa có màn quản lý chuẩn bị cả thư viện riêng; có CLI và API, duyệt từng sách qua màn nguồn của quản trị viên.

Tài liệu cá nhân được đọc tự động với batchSize=0 (đọc hết). Khi chủ động mở công cụ Đọc trên máy để đối chiếu/thử lại, vẫn có mặc định 10 trang/đợt và ô khoảng trang (ví dụ `21-25`) và số trang mỗi đợt (1–100). Để trống khoảng trang để đọc tiếp trang chưa có kết quả; kết quả cũ và bản sửa đã duyệt được giữ. Trạng thái trả `percentRead`, `pagesReady`, `totalPages`, `batchPages`, `reviewedPages`; phần trăm biểu thị trang đã có văn bản, không biểu thị độ chính xác hay tỷ lệ đã duyệt. Lượt có thể `paused` sau mỗi đợt, kể cả chưa đọc hết tài liệu. `/confirm` nhận `pageNumbers` đã duyệt để thêm một phần nguồn; không có danh sách thì vẫn yêu cầu duyệt toàn bộ như API cũ. Việc đọc tiếp không tự thêm trang mới vào nguồn của đề.


GET `/api/local-ocr/{id}/result` trả bản đọc thô kèm trang chưa đọc còn thiếu; `needsReview` lấy theo xác nhận thật trong bảng OCR, không tự xác nhận hay thay thế `/confirm`. Endpoint giữ quyền tài khoản/guard như các route OCR khác. Giao diện lưu jobId trong tài liệu; chỉ cập nhật trạng thái DOM khi polling, ghi dữ liệu khi bắt đầu/kết thúc, không dựng lại header/paper hoặc ghi lịch sử mỗi giây. Tệp lỗi giữ bản gốc và thông báo trong ô tên tài liệu để mở đối chiếu.
