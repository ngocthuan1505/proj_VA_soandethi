# Rà soát OCR — 13/12/2026

## Phạm vi và căn cứ

Đọc graphify-out/GRAPH_REPORT.md và truy vấn nodes/links trong graph.json trước khi định vị code. Graph lúc bắt đầu ở 71799d3, khớp HEAD. Đối chiếu trực tiếp mã nguồn sau đó; không lấy graph làm bằng chứng chạy thực tế.

Luồng chính: upload/import trong mvp.js → readSourceAutomatically (local-ocr.js) → /api/local-ocr → LocalOcrJobs (local_ocr_jobs.py) → trích lớp chữ bằng pypdf hoặc marker_pages (marker_engine.py) → subprocess marker_worker.py → SQLite theo trang → kết quả chưa duyệt → giáo viên đối chiếu → thư viện/citation. SGK dùng bookId và bản gốc được danh mục cho phép. Luồng AI có đồng ý riêng ở source_ocr.py vẫn tách biệt; không gửi tài liệu thật tới dịch vụ trả phí trong lượt này.

## Lỗi và tối ưu đã thực hiện

- Hàng đợi đủ 4 job: client trước đây thất bại ngay vì 429. Nay giữ trạng thái chờ và backoff 1–30 giây, tự thử khi còn nguồn; bỏ nguồn thì dừng chờ.
- Polling gặp lỗi mạng/502/503/504: thử lại tối đa 3 lần với backoff, sau đó báo lỗi thật; không lặp vô hạn hoặc báo đọc xong giả. Polling bình thường 1,5 giây; tab ẩn 5 giây thay vì 1 giây liên tục.
- Kết quả từng phần trước đây thay cả mảng trang: nay merge theo số trang và giữ bản giáo viên đã sửa, tránh mất trang cũ.
- Lưu jobId vào đối tượng nguồn hiện tại, tránh ghi vào tham chiếu cũ khi state đã được đồng bộ lại.
- Kiểm tra batch/range trước khi sao chép hoặc tạo job. Range không sinh trang nào bị từ chối, không để job/file rác.
- Kiểm tra cache và hàng đợi trước khi sao chép PDF/ảnh; đọc lại SGK đã cache không ghi thêm bản sao sách lớn. Hash vẫn được kiểm tra để tránh tái dùng sai phiên bản.
- Decode base64 được đưa khỏi event loop. Tiến độ chỉ truy vấn danh sách trang sẵn sàng một lần, không chạy thêm phép tổng hợp JSON trên cùng tập dữ liệu.
- Duyệt targets dùng set thay vì tra danh sách lặp, giảm việc tra thành viên O(n²) khi nhiều trang.
- Marker từ chối root/child/event JSON sai kiểu bằng lỗi có kiểm soát; không để AttributeError làm đứt giao thức. Giữ subprocess timeout/kill, một slot OCR mỗi event loop, khóa từng job và lưu từng trang để không mất phần đã xong.

## Kiểm chứng

- 58 test backend đạt: local_ocr (12), shared_textbooks/textbook_library/source_ocr_async (27), source_documents/textbook_index (19). Lượt local_ocr cuối chạy lại đạt sau thêm kiểm chứng cache không sao chép.
- 8 test frontend OCR đạt qua các lượt riêng: 6 auto-source-read và 2 local-ocr browser. Các ca bao gồm SGK nối đợt, 101 trang, hủy/tiếp, mạng tạm lỗi, hàng đợi đầy, bảo toàn bản giáo viên và không tự duyệt.
- 31 test nguồn/icon/latency đạt. Chrome fixture kiểm tra danh sách gọn ở sáng/tối, 1600/390px, nhóm ghi chú, chọn tất cả, chọn trang trong menu và giấy không bị dựng lại.
- Ruff format/check và ty (Python 3.12) cho các file backend sửa đạt; node --check và git diff --check đạt. Có cảnh báo phụ thuộc Starlette/httpx đã có, không ảnh hưởng kết quả.

## Giới hạn còn lại

- Không chạy toàn bộ npm/pytest; không đo tốc độ Marker trên toàn bộ SGK thật trong lượt này. Test OCR dùng engine giả lập để kiểm tra điều phối, không chứng minh độ chính xác OCR hoặc thời gian đọc sách thật.
- OCR scan phụ thuộc bộ đọc/model local được cài và tài nguyên máy. Trang lỗi vẫn cần đối chiếu; không bảo đảm mọi trang đọc đúng 100%.
- Worker tắt trích ảnh; giao diện giữ ảnh/PDF gốc để xem hình, không tự tái dựng ảnh từ chữ OCR.
- Slot nặng hiện giới hạn trong mỗi process/event loop; triển khai nhiều process vẫn cần cấu hình tổng tài nguyên. Chưa thêm scheduler phân tán hay đổi framework trong phạm vi này.
- Kết quả toàn sách vẫn được đưa vào state của đề khi kết thúc; nhiều sách rất dài có thể tăng dung lượng đồng bộ. Chuyển sang tham chiếu trang backend là thay đổi mô hình dữ liệu riêng, chưa triển khai ở lượt này.

Chưa push. Không commit graph, tài liệu thật, cache OCR, log hoặc script thử nghiệm.
