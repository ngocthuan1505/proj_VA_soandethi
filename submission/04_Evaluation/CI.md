# Kiểm tra tích hợp trên main

| Phiên bản | Python | JavaScript và Chrome | Diễn giải |
|---|---|---|---|
| [0d33bf6](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50326956162) | 2.288 đạt, 1 lỗi, 15 bỏ qua | 746 đạt, 10 lỗi, 5 bỏ qua | Mốc so sánh trước sửa |
| [b9dceb4](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50650679433) | pytest đạt, Docker lỗi quyền ghi | Còn lỗi thời điểm hiển thị nhắc lịch | Tách lỗi môi trường chạy khỏi lỗi nghiệp vụ |
| [93db779](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50726744547) | [2.289 đạt, 15 bỏ qua](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50726744547/job/156531208843) | [756 đạt, 5 bỏ qua](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50726744547/job/156531208317) | Cả hai job thành công |

Cấu hình [ci.yml](https://github.com/ngocthuan1505/proj_VA_soandethi/blob/93db7796084fe71c3bce25b06e83df71401f78a8/.github/workflows/ci.yml) chạy trên Linux. Từ backend dùng uv sync --frozen, uv run pytest, uv run ruff check ., uv run ruff format --check . và uv run ty check src. Job Python còn dựng Docker, gọi kiểm tra HTTP và xác nhận UID 10001. Job giao diện chạy Node 24, Chrome, npm ci, npm test, kiểm kế hoạch nhóm và dựng editor.

[Thay đổi mã](https://github.com/ngocthuan1505/proj_VA_soandethi/compare/0d33bf6...93db779) giữ nguyên workflow. Bản sửa đầu thay cách báo lỗi bất đồng, cập nhật tùy chọn xuất và xác thực ảnh. Bản sau tách vùng ghi của thư viện khỏi mã ứng dụng và sửa thời điểm kiểm thẻ nhắc lịch. Không tính ca bỏ qua là đạt.
