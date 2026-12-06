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
Các yêu cầu trùng đầy đủ trong cùng kho và cùng vòng xử lý đang chạy được gộp:
chỉ người dẫn đầu gọi model, các người chờ dùng bản sao kết quả khi đã có cache.
Chế độ thời gian và lựa chọn chạy nhanh cũng thuộc khóa cache để không gộp nhầm mức xử lý.
Mỗi người vẫn giữ thời hạn riêng; hủy người chờ không hủy người dẫn đầu.
`forceFresh` và chat tự do đi riêng; xóa cache tách lượt mới khỏi nhóm đang chạy.
Nhập nguồn web dùng tối đa ba request đồng thời, loại URL trùng trong lượt và giữ
thứ tự nguồn khi lưu. Tìm nguồn vẫn xếp hạng bằng quy tắc, không gọi model AI.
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


## Trình duyệt xuất tài liệu

Xuất công thức/hình, PDF và OMR dùng Playwright Python để chờ kết quả dựng trang thật và đóng browser trước khi dọn profile. Chạy `uv sync --frozen` sau khi cập nhật mã để cài đúng thư viện trong lockfile. Dùng Chrome/Edge/Chromium đã cài hoặc đặt `BROWSER_PATH` tới tệp thực thi; không cần chạy `playwright install` để tải thêm browser. Các trang xuất chặn tải HTTP/HTTPS ngoài máy; module, công thức và ảnh được dựng từ tài nguyên cục bộ. Không cần Node API để xuất tài liệu.
