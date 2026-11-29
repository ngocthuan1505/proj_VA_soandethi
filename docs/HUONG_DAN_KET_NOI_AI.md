# Kết nối AI do máy chủ quản lý

Giáo viên chỉ bấm **Soạn đề theo ma trận**. Khóa API được quản trị viên cấu hình một lần ở backend; trình duyệt của thành viên không phải nhập khóa.

## Luồng đang dùng

1. `assets/teaching-matrix.js` và `app.js` tạo bản đề riêng từ ma trận, mở bàn soạn và chat.
2. `matrix-chat.js` hiển thị tờ giấy “Bắt đầu soạn đề…”.
3. `matrix-synthesis.js` đọc `/api/status`, lưu bản đề rồi gọi `POST /api/exams/{id}/matrix/approve`.
4. Gọi `POST /api/exams/{id}/proposals/generate` với ma trận đã duyệt và `consent: true`. Backend trả mã tác vụ `jobId`.
5. Python gọi dịch vụ AI bằng khóa trên máy chủ. Frontend theo dõi `/proposals/{jobId}/status` và `/trace`.
6. Kết quả hợp lệ hiện trên giấy dưới dạng bản xem trước. Giáo viên chấp nhận thì mới gọi `/confirm` để lưu.

Luồng này dùng `mach_backend.local_workspace:app`; bản nhiều tài khoản dùng `mach_backend.team_workspace:app`, cùng nghiệp vụ Python. Không dùng Node API legacy để nối dịch vụ AI.

## Cách 1 — Cấu hình qua giao diện quản trị trên Windows

1. Mở **Hỏi AI → ⋯ → Trạng thái AI của hệ thống**.
2. Tài khoản quản trị nhìn thấy form **Cấu hình dành cho quản trị viên**. Thành viên chỉ thấy trạng thái.
3. Chọn **DeepSeek chính thức**, địa chỉ `https://api.deepseek.com/v1`, model soạn và kiểm `deepseek-v4-pro`.
4. Nhập khóa API của hệ thống. Chọn **Ghi nhớ mã hóa trên máy chủ Windows này** nếu máy có hỗ trợ.
5. Bấm **Lưu kết nối hệ thống**, sau đó **Kiểm tra kết nối**. Kiểm tra gửi một yêu cầu thử ngắn tới model và có thể phát sinh phí.
6. Sau khi thành công, đóng cửa sổ và bấm **Soạn đề theo ma trận**.

Nếu mua khóa qua cổng trung gian, chọn **Cổng API tương thích OpenAI** và dùng URL/model do bên bán cung cấp. Không dùng URL DeepSeek chính thức cho khóa của bên bán khác.

**Thiết lập nâng cao** giữ cấu hình Gemini, Ollama, AGY và giới hạn đang có. Khi cấu hình nhiều dịch vụ, bộ điều phối hiện tại vẫn chọn dịch vụ theo loại tác vụ; form đơn giản không ép mọi lượt gọi vào cùng một model. Muốn chỉ dùng DeepSeek thì không bật thêm AGY/Gemini. Dùng cùng một model cho sinh và kiểm không bảo đảm hai lượt kiểm độc lập về họ mô hình.

## Cách 2 — Cấu hình bằng tệp ở backend

Tại thư mục dự án, sao chép `.env.example` thành `.env`. Mở `.env` bằng trình soạn thảo và điền khóa thật vào `AI_GATEWAY_API_KEY`. Không gửi khóa lên chat, không đặt trong frontend.

Các giá trị mẫu:

```dotenv
AI_GATEWAY_BASE_URL=https://api.deepseek.com/v1
AI_GATEWAY_API_KEY=DIEN_KHOA_THAT_TREN_MAY_CHU
AI_GATEWAY_FAST_MODEL=deepseek-v4-pro
AI_GATEWAY_PRO_MODEL=deepseek-v4-pro
AI_GATEWAY_CROSS_MODEL=
AI_GATEWAY_BACKUP_MODELS=
AI_GATEWAY_SESSION_LIMIT_USD=0.50
AI_GATEWAY_TOTAL_LIMIT_USD=5.00
```

Trong PowerShell, đứng tại thư mục dự án rồi chạy:

```powershell
$env:MACH_SECRETS_FILE = (Resolve-Path -LiteralPath '.env').Path
npm start
```

Biến môi trường cần được đặt trong **cùng cửa sổ** chạy lệnh khởi động. Dừng tiến trình cũ trước khi khởi động lại. Tệp `.env` không tự được đọc nếu không đặt `MACH_SECRETS_FILE`; lựa chọn mặc định khác là tệp riêng `~/.mach-secrets/api-keys.env`.

Tệp được chỉ định rõ qua `MACH_SECRETS_FILE` được ưu tiên hơn cấu hình Windows đã lưu. Backend đọc các khóa/model có trong tệp khi khởi động; các dịch vụ không được khai báo vẫn giữ cấu hình cũ. Biến môi trường của tiến trình tiếp tục có ưu tiên cao nhất. Tệp mặc định trong `~/.mach-secrets` chỉ là cấu hình dự phòng khi chưa có bản Windows đã lưu. Không cần xóa dữ liệu đề.

## Cách 3 — Biến môi trường trên máy chủ

Trong phần quản lý biến môi trường/secrets của dịch vụ chạy Python, đặt `AI_GATEWAY_BASE_URL`, `AI_GATEWAY_API_KEY`, `AI_GATEWAY_FAST_MODEL`, `AI_GATEWAY_PRO_MODEL` và hai giới hạn như trên, rồi khởi động lại backend. Không đặt tiền tố `VITE_`, không nhúng các biến này vào bản dựng trình duyệt.

Biến môi trường của tiến trình ưu tiên hơn tệp cấu hình. Khi có `AI_GATEWAY_API_KEY` của tiến trình, backend cập nhật kết nối API tương ứng trong RAM, kể cả máy đã có cấu hình Windows lưu trước đó.

Entrypoint đang dùng ở bản nhóm là `mach_backend.team_workspace:app`. Quản trị viên cấu hình một lần; backend sao chép cấu hình nội bộ cho workspace thành viên. API không trả khóa cho thành viên, và thành viên bị chặn đổi/thử cấu hình. Bản local một người coi chủ máy là quản trị viên.

Hai entrypoint này hiện chỉ chấp nhận truy cập tại máy theo kiểm tra host/origin sẵn có. Hướng dẫn này không biến chúng thành dịch vụ Internet nhiều người dùng: triển khai công khai còn cần hoàn thiện domain, TLS, phiên đăng nhập, giới hạn tần suất, quota theo tài khoản và cấu hình proxy do chủ hệ thống review. Không tự mở host ra Internet hoặc triển khai GreenNode trong lượt này.

## Kiểm tra đúng cách

- Màn hình báo **Đã có cấu hình AI trên máy chủ** chỉ xác nhận backend đã có khóa và model; chưa chứng minh gọi AI thành công.
- **Kiểm tra kết nối** phải có phản hồi model hợp lệ. Một lỗi 404 ở endpoint sinh nội dung không được coi là kết nối thành công.
- Sau đó thử ma trận nhỏ 1–2 câu. Đề xuất hiện và qua kiểm là bằng chứng cho luồng sinh; có khóa chưa phải bằng chứng chất lượng đề.
- Chế độ API quản lý bởi backend được bật mặc định cho lượt soạn một nút. Nếu chưa có API, frontend báo quản trị viên thiết lập, không yêu cầu giáo viên nhập khóa và không âm thầm chuyển sang Ollama. Phát triển cục bộ cần Ollama có thể đặt `MACH_AI_MANAGED=0` trước khi chạy backend.
- Giới hạn chi phí hiện tại là ước tính của bộ điều phối, không thay hạn mức tài khoản ở nhà cung cấp và chưa phải quota toàn dịch vụ cho nhiều người. Khi mở cho nhiều tài khoản cần bổ sung quota tập trung.

Tham khảo model/API: [DeepSeek — Your First API Call](https://api-docs.deepseek.com/). Tên hiện tại gồm `deepseek-flash` và `deepseek-v4-pro`; cổng riêng có thể đặt tên khác.
