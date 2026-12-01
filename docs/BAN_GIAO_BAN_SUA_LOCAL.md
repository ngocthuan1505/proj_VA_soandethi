# Bàn giao bản sửa local và hướng dẫn chạy

Nguồn: bản của Tú tại `codex/ban-local-cho-gop`, commit `38b1bd4`. Các mục dưới đây mô tả phần Tú bàn giao. Dùng [hướng dẫn máy chủ dùng chung](CHAY_MAY_CHU_DUNG_CHUNG.md) để chạy bản hợp nhất và xem [bàn giao thực hành](context/THUC_HANH.md#01122026--hợp-nhất-bản-của-thuận-và-tú) để biết các phần đã gộp và đã kiểm.

## Những thay đổi trọng tâm

- **Soạn đề bằng AI dùng chung:** giáo viên bấm soạn theo ma trận, không phải nhập API key hoặc cài AGY. Backend trên máy chủ ưu tiên AGY → DeepSeek → Gemini và khóa dự phòng → Ollama; bước giải độc lập chọn khác họ model với kênh sinh. Đồng bộ cấu hình quản trị sang thành viên khi có thay đổi.
- **Phân quyền:** chỉ `dev_test` có quyền quản trị, có thể đăng nhập nhiều máy. Các tài khoản khác và tài khoản tạo từ lời mời là người dùng. Người dùng không thấy mục quản lý AI và bị chặn tải log/gói rà kỹ thuật; vẫn dùng được chức năng sinh đề.
- **Bảo vệ thiết lập AI:** bấm ra ngoài không đóng cửa sổ cấu hình. Đóng bằng X/Esc khi chưa lưu phải xác nhận. Nội dung nhập chỉ được giữ trong cửa sổ hiện tại, không tự lưu khi tải lại trang.
- **Bàn soạn và công thức:** thu gọn thanh công cụ, giảm khung và khoảng trắng trên giấy, cải thiện chọn toàn đề để định dạng; chuẩn hóa cách hiển thị toán, lời giải và chỉ mục đúng/sai. Giữ trạng thái kiểm tra, duyệt và nguồn câu hỏi. Chưa phải một editor liền mạch tương đương toàn bộ Google Docs.
- **Kho đề và ma trận:** thêm bản xem trước đề, chuyển giữa lưới/danh sách, chuẩn hóa nhãn và bỏ nút dư. Menu công cụ giảng dạy thống nhất; thẻ ma trận có nút thùng rác. Sửa giới hạn lưu ma trận để hỗ trợ đề lớn hơn 30 câu.
- **Vận hành máy chủ:** thêm `CHAY_MAY_CHU.ps1`, tự nhận IPv4 đang dùng và in link truy cập; hỗ trợ nhập IP/cổng thủ công. Bổ sung UUID dự phòng để web chạy qua HTTP mạng nội bộ. Khi sinh đề, chat hiển thị tiến trình theo sự kiện thực tế.

## Hướng dẫn chạy trên Windows

### 1. Chuẩn bị bản code

Dùng checkout của nhánh tích hợp `codex/hop-nhat-thuan-tu`. Chạy `git status` để kiểm tra trạng thái:

```powershell
git status
```

Nếu có `Unmerged paths`, cần hoàn tất hoặc xử lý lượt merge trước. Bản gốc đã commit vẫn nằm ở `codex/ban-local-cho-gop`.

Máy chủ cần Git, `uv`, Internet và Python 3.12 (script yêu cầu qua uv). Mở PowerShell tại thư mục repo, ví dụ:

```powershell
cd D:\GITHUB\proj_VA_soandethi
uv sync --project backend --frozen --no-dev --python 3.12
```

### 2. Chuẩn bị AI một lần trên máy chủ

- Nhập mật khẩu mới cho `dev_test` ở ô ẩn của script khởi động. Với môi trường tự động, chủ máy truyền riêng biến `MACH_TEAM_ADMIN_PASSWORD`.
- Chạy `agy`, đăng nhập tài khoản được cấp và thử một yêu cầu ngắn. Sau đó thoát CLI; backend tự gọi khi cần. Chạy backend bằng cùng tài khoản Windows đã đăng nhập AGY.
- Giữ tệp `api-keys.env` riêng trên máy chủ, ngoài Git. Dùng mẫu biến trong [hướng dẫn kết nối AI](HUONG_DAN_KET_NOI_AI.md). Không gửi tệp khóa cho giáo viên.
- Kiểm tra model, quyền sử dụng và số dư của từng API dự phòng. Tìm thấy chương trình AGY hoặc có key không chứng minh gọi model thành công.

### 3. Kiểm tra IP và khởi động

Chỉ xem IP/link, chưa chạy backend hay gọi model:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\CHAY_MAY_CHU.ps1 -CheckOnly
```

Khởi động, tự nhận IP; sửa đường dẫn tệp khóa nếu lưu ở nơi khác:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\CHAY_MAY_CHU.ps1 -SecretsFile "$env:USERPROFILE\Downloads\api-keys.env"
```

Giữ cửa sổ chạy. Mở địa chỉ được in ở `Login URL:`; không mở `0.0.0.0`. Khi đổi mạng, dừng bằng Ctrl+C rồi chạy lại và gửi link mới cho giáo viên. Nếu chọn nhầm kết nối, thêm `-AllowedHost <IPv4>`.

### 4. Đăng nhập và truy cập từ máy giáo viên

- Quản trị: đăng nhập bằng `dev_test` và mật khẩu riêng đã nhập khi khởi động máy chủ.
- Người dùng: đăng ký bằng lời mời từ quản trị rồi đăng nhập bằng email riêng.
- Máy giáo viên cùng mạng với máy chủ và chỉ cần trình duyệt. Máy chủ phải luôn bật, không ngủ khi phục vụ.

Nếu máy khác không truy cập được, đặt mạng tin cậy thành Private. Mở PowerShell **Run as administrator** và cho phép cổng một lần:

```powershell
New-NetFirewallRule -DisplayName "Examaker backend 8010 (Private)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8010 -Profile Private
```

Nếu báo **10048**, cổng đang bị chiếm: tìm và dừng cửa sổ backend cũ bằng Ctrl+C, rồi chạy lại. Có thể dùng `-Port 8011`; khi đó link và rule firewall phải dùng cổng 8011.

## Kiểm chứng và việc còn thiếu

- Trên bản local trước khi tích hợp: 23 kiểm thử team/tuyến AI đạt với provider giả; kiểm script IP và bảo vệ nội dung cấu hình đạt. Đây không phải nghiệm thu bản sau merge.
- Lượt AI thật đã có Gemini sinh được nhóm câu, nhưng kiểm độc lập thất bại: cổng Vibi báo hết hạn mức; AGY/Ollama chưa xác định được lỗi chi tiết. Chưa thể khẳng định sinh đề hoàn chỉnh ổn định.
- Chưa có màn hình quản trị xem tập trung log của người dùng. Có thể lấy tại `.data/team-workspace/users/<user-id>/agent-logs/<job-id>/` trên máy chủ; không commit log hay dữ liệu người dùng.
- Nhánh tích hợp đã xử lý xung đột ở UI, công thức, ma trận và router AI. Cần thử đăng nhập từ máy khác trong mạng của nhóm và chạy trọn lượt sinh–kiểm bằng kết nối được cấp trên máy chủ dự định sử dụng.

[Xem hướng dẫn vận hành máy chủ](CHAY_MAY_CHU_DUNG_CHUNG.md).
