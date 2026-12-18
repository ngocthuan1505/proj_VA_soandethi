# Đọc mã nguồn ExaMaker trong 5 phút

[Chạy ứng dụng](README.md#chạy-từ-mã-nguồn) · [Tra cứu tài liệu](docs/README.md) · [Quy trình đóng góp](CONTRIBUTING.md)

## 1. Theo một đề từ lúc soạn đến lúc in

Mở một đề nháp. Chọn nguồn, lập ma trận, chỉnh một câu rồi so sánh các mã đề. Ghi lại định danh câu trước khi trộn để kiểm tra cả vị trí mới và đáp án tương ứng. Đối chiếu bản học sinh và bản giáo viên trước khi phát hành.

## 2. Đọc phần xử lý Python

Các tệp dưới đây nằm trong [backend/src/mach_backend](backend/src/mach_backend/).

| Câu hỏi | Đọc ở đâu |
|---|---|
| Trình duyệt gửi yêu cầu tới đâu? | [local_workspace.py](backend/src/mach_backend/local_workspace.py) |
| Phiên bản đề được lưu thế nào? | [workspace_store.py](backend/src/mach_backend/workspace_store.py) |
| Lọc trang tài liệu và truy xuất đoạn trích ra sao? | [hybrid_retrieval.py](backend/src/mach_backend/hybrid_retrieval.py) |
| Hệ thống xử lý lô sinh dở và chuyển kênh AI thế nào? | [matrix_agent.py](backend/src/mach_backend/matrix_agent.py) và [ai_router.py](backend/src/mach_backend/ai_router.py) |
| Hoán vị nào giữ nguyên khóa chấm? | [exam_shuffle.py](backend/src/mach_backend/exam_shuffle.py) |
| Vì sao đường dẫn phòng thi cũ chuyển về trang chủ? | [retired_features.py](backend/src/mach_backend/retired_features.py) |

## 3. Phân biệt bản hiện hành và các bản thử

Bản hiện hành sử dụng FastAPI. Phòng thi và chiến dịch đã ngừng phục vụ. Các API cũ trả HTTP 410. [Bản thử 13](docs/testing/NGHIEM_THU_BAN_13.md) và [ứng viên 48/49](docs/testing/NGHIEM_THU_UNG_VIEN_48.md) là mốc đối chiếu lịch sử.

Thử tạo đề → sửa chữ → chèn phân số/hệ → undo → reload → xuất file. Giữ Terminal chạy và nhấn Ctrl+C để dừng. Editor và thư viện mẫu không cần AI/GreenNode. AI thật cần kết nối được phép.

Cần đối chiếu baseline? Chạy `npm ci`, `npm run start:legacy` rồi mở `http://127.0.0.1:4173/`. Xem [chẩn đoán lỗi cổng](docs/team/LOI_CONG_API.md).

## 4. Bản đồ mã nguồn

Các mô-đun JavaScript và CSS của bàn soạn nằm trong [assets/ui](assets/ui/). Tên tệp giao diện ở bảng dưới tính từ thư mục này. Hai tệp bootstrap.js và exam-rooms.js ở thư mục gốc lần lượt là điểm khởi động và đường dẫn tương thích cũ. Các tệp Node đuôi mjs vẫn nằm ở gốc.

| Nơi đọc | Chứa gì / đọc khi nào |
|---|---|
| `app.js`, `design.js/css`, `assets/usability.*` | Shell, kho đề, điều hướng, trải nghiệm chat; tìm màn hình trước |
| `editor*.js`, `composer.js`, `rich-document.js`, `geometry.js`, `pages.js` | Editor, công thức/thư viện, cấu trúc richDoc, hình và trang |
| `core.js`, `blocks.js` | Mô hình/hành vi demo, ID/version, kiểm phạm vi, patch/undo; đọc cùng test |
| `workbench.js/css`, `studio.js/css` | Luồng trợ lý, ngữ cảnh, diff/stream và tích hợp editor |
| `server.mjs` → `mvp-server.mjs`, `workbench-server.mjs` | Entry và API/job Node **legacy**, tham chiếu để port; không phải backend đích |
| `accounts.mjs`, `backend-store.mjs`, `storage.js` | Auth, SQLite/revision và lưu phía browser trong demo |
| `ai.mjs`, `cloud-ai.mjs`, `greennode.mjs`, `ai-providers.js` | Routing/adapter/validation AI; code hỗ trợ provider không chứng minh có quota/model thật |
| `importers.mjs`, `word-import.mjs`, `exports.mjs`, `math-word.mjs` | Nhập/OCR/nguồn và xuất tài liệu/công thức |
| `backend/src/mach_backend/`, `backend/tests/` | Backend, nghiệp vụ Python và pytest của bản thử |
| `tests/` | Unit/backend/contract/browser fixture; mở test của hành vi trước khi sửa |
| `assets/`, `package*.json` | Asset browser và phụ thuộc khóa; không cần đọc bundle minify để hiểu app |
| `docs/product`, `docs/architecture` | Mục tiêu/use case, hiện trạng và kế hoạch Python/dữ liệu |
| `docs/team`, `docs/testing` | Chọn việc, backlog/gates/báo cáo, cách chạy và kết quả/kế hoạch test |
| `docs/course`, `docs/reports`, `docs/context` | Yêu cầu môn/hồ sơ đã có, báo cáo, bản bàn giao lý thuyết–thực hành |
| `server-kit/`, `ops/greennode/`, `deploy/` | Worker/runbook/triển khai tham khảo; **chỉ Thuận thao tác GreenNode** |

Luồng hiện hành là **UI/editor → FastAPI → kho đề, AI/job và tài liệu Python**. Luồng Node dùng để đối chiếu baseline.

## 5. Mỗi người bắt đầu từ đâu?

Chỉ chốt nhóm 3 UI/5 backend, **chưa gán cứng người vào chuyên môn**. Cả ba UI có thể cùng nghiên cứu một luồng; backend cũng làm chung. UI-1/BE-2… là mã mảng, không phải người.

1. Mở [menu tự chọn việc](docs/team/CHON_VIEC.md): có mục tiêu từng mảng, thứ nên thử, đầu ra và link issue.
2. Chọn một luồng/Wxx, comment đăng ký cá nhân/nhóm và ai code/test/review. Bắt đầu nghiên cứu/fixture trước, chốt phương án với consumer rồi mới làm.
3. Task 001 chốt baseline/contract; 002 triển khai/tích hợp; 003 nghiệm thu. Wxx là bước làm, Txx là ca kiểm có expected; chưa tick không có nghĩa demo cũ chưa có.
4. PR nhỏ, commit tiếng Việt, ghi phần kế thừa/phần mới, test đã/chưa chạy và cách quay lui. Có người khác review; không reset/ghi đè việc nhau.

[Bảng task](https://github.com/users/ngocthuan1505/projects/1/views/1) · [Nhật ký #32](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/32) · [Báo tiến độ/vướng/nghiệm thu](docs/team/BAO_CAO.md).

**Chỉ đọc tiếp khi cần:** [chạy/test đầy đủ](docs/team/CHAY_VA_TEST_DEMO.md), [task kỹ thuật](docs/team/BACKLOG.md), [hồ sơ môn đã có](docs/course/HO_SO_DA_CO.md), [kế hoạch Python](docs/architecture/PYTHON_MIGRATION.md). Không cần đọc 30 issue hoặc mọi slide ngay buổi đầu.



Không tải `.env`, `.data`, `.runtime`, khóa API, tài liệu giáo viên, model hoặc toàn lịch sử chat lên công cụ ngoài. Không suy repo có key thật chỉ từ việc có adapter AI; repo vẫn phải giữ Private theo quy định nhóm.
