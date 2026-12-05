# Tìm nguồn bằng LangSearch và bộ lọc Python

Tạo khóa tại https://langsearch.com/api-keys. Thêm dòng sau vào tệp bí mật đang truyền qua `-SecretsFile` (không lưu trong repo):

```dotenv
LANGSEARCH_API_KEY=dan_khoa_cua_ban
```

Chạy từ thư mục dự án:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\CHAY_MAY_CHU.ps1 -SecretsFile "$env:USERPROFILE\Downloads\gemini-only.env"
```

Nếu máy chủ đang chạy, dừng tiến trình đó bằng Ctrl+C trước khi khởi động lại. Dùng link đăng nhập mà terminal in ra. Tìm nguồn không yêu cầu AGY đăng nhập hay còn hạn mức.

Trong Soạn đề → Tài liệu → Nguồn, nhập từ khóa rồi bấm mũi tên. LangSearch lấy tối đa 30 kết quả dạng tiêu đề/URL/mô tả; Python lọc, gộp URL trùng và xếp hạng tối đa 30 nguồn theo từ khóa/môn/lớp, ưu tiên PDF. Chỉ khi chọn Nhập, backend mới tải và đọc kiểm chứng tài liệu. Kết quả tìm kiếm chưa bảo đảm tài liệu nhập được. Không có giới hạn tổng 10 giây; từng kết nối vẫn có thời gian chờ để xử lý lỗi.

Thiếu khóa, khóa bị từ chối, hết hạn mức hoặc lỗi dịch vụ tìm kiếm sẽ báo rõ; không trả danh sách chưa được lọc. Nguồn scan chưa OCR, trang yêu cầu đăng nhập hoặc link không đọc được có thể bị loại. Không bảo đảm mọi truy vấn đều có kết quả.

API: https://api.langsearch.com/v1/web-search. Hợp đồng theo tài liệu chính thức: https://github.com/langsearch-ai/langsearch.

Kết quả tìm được giữ trong RAM tối đa 5 phút (128 truy vấn); kết quả rỗng giữ 30 giây, lỗi không được lưu. Các yêu cầu cùng từ khóa/khóa API đang chạy được gộp thành một lượt gọi. Cache mất khi khởi động lại backend, không ghi ra đĩa.

Mỗi lượt tìm chờ tối đa 180 giây ở backend và trình duyệt; có kết quả sẽ trả ngay, không chờ đủ 180 giây. Hết giờ hiển thị thông báo và cho tìm lại.
