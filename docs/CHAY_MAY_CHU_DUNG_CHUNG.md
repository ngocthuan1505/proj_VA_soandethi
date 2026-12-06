# Máy chủ dùng chung trên Windows

Giáo viên mở web và đăng nhập bằng tài khoản riêng. Backend dùng kết nối AI của chủ hệ thống; không cấu hình từng máy giáo viên. Máy chủ phải bật, có Internet và chạy bằng tài khoản Windows đã đăng nhập AGY. Khóa dự phòng nằm ngoài repo tại `~/.mach-secrets/api-keys.env`, hoặc truyền đường dẫn bằng `-SecretsFile`. Không cần chuyển khóa tới giáo viên.

## Giáo viên bắt đầu từ đâu

1. Mở link do người vận hành gửi và đăng nhập. Lần đầu dùng, mở lời mời để đăng ký bằng email riêng.
2. Tại trang chủ, chọn **Tạo đề mới** để bắt đầu hoặc mở **Tài liệu trường học** để chọn nguồn. Có tệp ma trận thì dùng **Đọc ma trận từ tệp** trong mục Ma trận.
3. Xem lại câu hỏi, lời giải và điểm trước khi xác nhận. Khi xuất để phát cho học sinh, chọn bản **Học sinh** và kiểm tra bản xem trước.

Nếu có lỗi, gửi cho người vận hành giờ xảy ra, tính năng đang dùng và thông báo hiện trên màn hình. Dùng dữ liệu thử khi gửi báo lỗi cho nhóm.

## Khởi động trong mạng nội bộ

Trên máy chủ Windows, cài `uv` rồi mở PowerShell ở thư mục chứa `CHAY_MAY_CHU.ps1`. Chuẩn bị môi trường Python 3.12:

```powershell
uv sync --project backend --frozen --no-dev --python 3.12
```

Chạy lệnh sau. Script tự chọn IPv4 của mạng có gateway đang hoạt động, ưu tiên Wi-Fi/Ethernet trước adapter ảo. Nếu đã lưu tệp khóa ở vị trí mặc định, có thể bỏ `-SecretsFile`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\CHAY_MAY_CHU.ps1 -SecretsFile "C:\duong-dan-rieng\api-keys.env"
```

Script in ra link đúng để mở. Ví dụ với IP `192.0.2.10`, link là `http://192.0.2.10:8010`. Không mở `0.0.0.0`; đó chỉ là địa chỉ lắng nghe của Uvicorn.

Dùng `-CheckOnly` để chỉ xem IP/link mà không chạy backend hoặc gọi model. Nếu nhiều kết nối cùng hoạt động và script chọn nhầm, truyền `-AllowedHost <IPv4>` để chọn thủ công. Khi đổi mạng/IP trong lúc server đang chạy, dừng bằng Ctrl+C rồi chạy lại và gửi link mới cho giáo viên. HTTPS qua proxy vẫn cần truyền tên miền bằng `-AllowedHost`.

Script không hỏi mật khẩu khi khởi động. Backend dùng lại tài khoản `dev_test` và mật khẩu đã được lưu dưới dạng băm có salt trong accounts.sqlite. Với kho mới chưa có dev_test, cấp MACH_TEAM_ADMIN_PASSWORD một lần để khởi tạo; các lần sau không cần. Mở `/login` và đăng nhập bằng tên này cùng mật khẩu riêng. Khi chạy tự động, truyền `MACH_TEAM_ADMIN_PASSWORD` riêng cho tiến trình backend. Đổi giá trị khi khởi động lại sẽ kết thúc các phiên quản trị cũ. Không cần mã mời quản trị. Các tài khoản khác, kể cả lời mời cũ từng có quyền quản trị, đều là người dùng. Khi nâng cấp, tài khoản quản trị cũ chuyển thành người dùng và giữ dữ liệu riêng. Có thể đăng nhập quản trị đồng thời trên nhiều laptop. Không ghi mật khẩu thật vào tài liệu hoặc frontend.

Nếu link mở được ở chính máy chủ nhưng không mở được từ thiết bị khác, cho phép cổng trong Windows Firewall. Với mạng được đặt là Private, mở PowerShell bằng quyền quản trị một lần và chạy:

```powershell
New-NetFirewallRule -DisplayName "Examaker backend 8010 (Private)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8010 -Profile Private
```

Giáo viên và máy chủ phải cùng Wi-Fi/mạng. Mạng khách hoặc hotspot có thể bật cô lập thiết bị; khi đó phải đổi cài đặt mạng hoặc dùng mạng khác. Không mở rule cho Public profile. Không dùng bản `local_workspace` cho nhiều người.

AGY tự được dò trên máy chủ. Backend kế thừa kết nối từ workspace quản trị cho thành viên; nếu đã có cấu hình ở quản trị thì không cần nhập lại. Có API mua từ cổng trung gian phải dùng URL/model của đúng cổng đó. Việc mua dịch vụ chưa tự đưa khóa vào backend.

## AGY trên máy chủ cá nhân

1. Trên máy chạy backend, mở PowerShell bằng đúng tài khoản Windows sẽ chạy máy chủ, chạy `agy` và hoàn tất đăng nhập nếu được yêu cầu. Đây là thao tác của người vận hành một lần; giáo viên không cài AGY.
2. Đóng phiên tương tác AGY bằng cách thoát thông thường sau khi đăng nhập. Backend tự khởi chạy CLI cho từng tác vụ; không cần giữ cửa sổ chat AGY mở.
3. Chạy `CHAY_MAY_CHU.ps1` như trên. Dùng `-AllowedHost` nếu cần chọn địa chỉ thủ công và `-SecretsFile` nếu lưu tệp khóa ở nơi khác. Script in tài khoản Windows đang chạy và kết quả tìm launcher. Tìm được launcher chưa chứng minh phiên đăng nhập/hạn mức còn hợp lệ.
4. Giáo viên mở link máy chủ, đăng nhập tài khoản riêng rồi bấm soạn đề. Máy giáo viên chỉ cần trình duyệt, không cần API key hoặc AGY.

Backend ưu tiên AGY trên máy chủ, chuyển DeepSeek, Gemini/pool dự phòng rồi Ollama khi có lỗi và kênh tương ứng đã được cấu hình. Riêng giải độc lập ưu tiên khác họ model với kênh sinh để giữ kiểm chéo. AGY hết phiên/hết hạn mức cũng được xử lý như lỗi kênh; nếu mọi kênh đều không dùng được thì tác vụ báo chưa hoàn tất. Máy chủ phải bật và không ngủ trong lúc phục vụ. Khi chạy lại dưới tài khoản Windows khác, cần đăng nhập AGY cho tài khoản đó.

Quản trị viên chỉnh model/đường dẫn AGY và API dự phòng một lần trên máy chủ. Thay đổi này được đồng bộ cho yêu cầu tiếp theo của thành viên. Không cần chia sẻ phiên AGY hoặc tệp khóa xuống máy giáo viên.

## Truy cập Internet

Đặt HTTPS reverse proxy trước cổng 8010, giữ nguyên `Host` và `Origin`, dùng đúng tên miền đã khai báo. Khởi động với `-AllowedHost ten-mien-cua-ban -Https` (script đặt `MACH_TEAM_HTTPS=1`). Chỉ proxy trên cùng máy được chuyển tiếp vào backend; script tắt tin cậy proxy headers (`--no-proxy-headers`) để tránh giả địa chỉ. Khi `MACH_TEAM_HTTPS=1`, middleware kiểm soát nguồn của cả `team_workspace.py` và `local_workspace.py` chấp nhận đúng `Origin: https://<host>` khớp với `Host` đã khai báo trong `-AllowedHost`, đồng thời vẫn từ chối `403` mọi nguồn/cổng lạ hoặc thiếu `Origin`. Cookie phiên bật cờ `Secure` khi bật `-Https` nên trình duyệt chỉ đăng nhập qua HTTPS. Cần cấp chứng chỉ và thiết lập proxy trước khi dùng tùy chọn này. Chưa tự cài proxy, tên miền hoặc chứng chỉ.

## Tải đồng thời & kiểm soát hàng đợi AI

Chạy một worker vì phiên điều phối và workspace đang được giữ trong tiến trình (`start_lock` điều phối bộ đếm suất AI dùng chung giữa các tài khoản).

- **Chống treo phiên thứ hai:** `team_workspace.py` chỉ giữ `start_lock` trong lúc kiểm tra và cập nhật bộ đếm suất (không giữ khóa trong khi chờ AI chạy). Khi một giáo viên đang gọi AI (`/api/assistant/chat*`, `/api/exams/{id}/proposals`, `/api/exams/{id}/proposals/generate`, `/api/exams/{id}/matrix/approve`, `/api/ai/*`, `/api/ocr`, `/api/extract` hoặc `/api/config`), phiên giáo viên khác gọi tác vụ AI đồng thời sẽ nhận ngay `409` với JSON thống nhất `{"code": "job_limit", "error": "...", "message": "..."}` thay vì treo chờ; các thao tác soạn thảo, lưu đề (`/api/kv`) và xuất tệp của phiên kia vẫn chạy bình thường.
- **Xung đột lưu, hủy tác vụ và nối lại SSE:** Lưu trùng phiên bản trả `409` (`If-Match` / `stale_snapshot`); tác vụ sinh đề đang chạy có thể hủy qua `POST /api/exams/{id}/proposals/{job_id}/cancel` và khôi phục luồng sự kiện qua header `Last-Event-ID` trên `GET /api/exams/{id}/proposals/{job_id}/events`.
- **Cách ly kho và tệp xuất:** Mỗi tài khoản dùng thư mục SQLite và thư mục `exports/` riêng dưới `.data/team-workspace/users/<user_id>`. Tệp xuất (HTML/Word/PDF/Moodle XML) của tài khoản A trả `404` nếu tài khoản B truy cập chéo.

## Giới hạn vận hành

Dữ liệu tài khoản/kho ở `.data/team-workspace`; sao lưu thư mục này khi dừng backend. Không dùng chung kho với bản local cũ bằng cách chép đè. Khởi động tự động cùng Windows và quota tổng cho nhiều người chưa được thiết lập bởi script này. Các kịch bản đồng thời 2 phiên GV, `409 job_limit`, `409 stale_snapshot`, hủy job, nối lại SSE (`Last-Event-ID`), cách ly kho/tệp xuất và `-Https` Origin đã được kiểm thử tự động trong `backend/tests/test_qa04_concurrency_and_lan.py` (môi trường giả lập ASGI/TestClient); chưa nghiệm thu thực địa mạng LAN/Internet hoặc gọi model thật nhiều máy đồng thời.
