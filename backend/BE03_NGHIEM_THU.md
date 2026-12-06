# Nghiệm thu BE03 — khóa phạm vi nguồn và trích dẫn

## Nền source

Bản làm việc này được tạo từ source `proj_VA_soandethi-main.zip` người dùng gửi ngày 06/12/2026. Đây là patch trên snapshot `main` trong ZIP, không phải thao tác trực tiếp trên GitHub và chưa phải PR đã review/merge.

Phạm vi bám theo `docs/course/TRUY_VET_WORKSHOP.md` (WS-2.5g, WS-2.6d) và `docs/course/EVALUATION.md` mục 2. Ranh giới BE03 được giữ riêng với mảng BE-3 (dữ liệu/database).

## Thay đổi kỹ thuật

### 1. Tách mục lục/YCCĐ khỏi trích dẫn trang thật

- `SourceFragment.sourceKind` có hai giá trị:
  - `document_page`: trang tài liệu thật; có thể tạo Evidence nếu quote khớp chính xác.
  - `curriculum_catalog`: mục lục/bài học/YCCĐ; chỉ dùng định hướng phạm vi, không được tạo Evidence.
- `workspace_page_sources()` phân loại nội dung lấy từ `lesson_catalog` là `curriculum_catalog`.
- Bản catalog được giáo viên sửa thủ công chỉ cho phép trích dẫn trang có `method="manual"`; các trang catalog chưa sửa vẫn không được cite.
- `validate_evidence()` từ chối Evidence trỏ tới `curriculum_catalog`, kể cả khi chuỗi quote khớp.
- `matrix_provider.anchors()` chỉ tạo anchor từ `document_page`.

### 2. Tách context khỏi evidence khi sinh đề

- `matrix_agent.py` gửi các anchor trang thật trong trường `source`.
- Mục lục/YCCĐ được gửi riêng trong `curriculumContext`, có `citationAllowed=False`.
- Prompt nêu rõ `curriculumContext` không phải trang SGK và không được chọn làm `evidenceIds`.
- Nếu yêu cầu bắt buộc có trích dẫn nhưng chỉ có mục lục/YCCĐ, hệ thống báo thiếu nguồn thật thay vì gắn trích dẫn giả.

### 3. Khóa trang, phiên bản và thứ tự ưu tiên

- Lựa chọn nguồn vẫn được resolve từ snapshot đề ở backend; trang không nằm trong danh sách chọn không được đưa vào `SourceFragment`.
- `read_selected_sources()` tiếp tục kiểm tra owner và `sourceVersion`; snapshot đổi sẽ báo `stale_snapshot`.
- Snapshot catalog cũ chưa có `sourceKind` bị `WorkspaceStore.current_sources()` nhận diện là stale khi đối chiếu lại với nguồn hiện tại; cần duyệt/chọn lại thay vì dùng nhầm như trang thật.
- `automatic_matrix_sources()` dành tối đa 8 vị trí đầu cho trang tài liệu thật và tối đa 4 vị trí cho mục lục/YCCĐ, trong giới hạn tổng nguồn hiện tại.
- API trả thêm `sourceKind` để consumer phân biệt nguồn thật và context mục lục.
- Chế độ `strictTeacherOnly` tiếp tục loại catalog/nguồn không phải tài liệu giáo viên.

### 4. Quy tắc chương trình có metadata truy vết

- Chuyển quy tắc Toán lớp 12 về số phức thành registry có `ruleId`, `subject`, `grades`, `curriculumVersion`, `referenceDocument`, `referenceLocator`, `referenceUrl`.
- Bộ lọc chỉ áp dụng khi xác định rõ môn Toán, lớp 12 và phiên bản `GDPT2018`; không suy rộng sang môn/lớp khác hoặc khi thiếu lớp.
- `custom_source` vẫn cho phép tài liệu ngoài SGK (ví dụ Cambridge) thay chương trình mặc định.
- Nguồn đối chiếu được ghi là Thông tư 32/2018/TT-BGDĐT, Phụ lục Chương trình môn Toán, Mục V – Lớp 12; liên kết văn bản hợp nhất trên cổng Bộ GDĐT: https://moet.gov.vn/content/vanban/Lists/VBPQ/Attachments/1453/vbhn-ttu-322018-202021-132022-ttbgddt.pdf
- **Giới hạn:** hiện chỉ có quy tắc được cấu hình cho Toán lớp 12. Chưa tự thêm danh sách giảm tải cho các môn khác vì source hiện tại không cung cấp đủ tài liệu đối chiếu chính thức theo môn/lớp. Cần giáo viên bộ môn xác nhận trước khi bổ sung.

## File thay đổi

### Sửa
- `backend/src/mach_backend/ai_contract.py`
- `backend/src/mach_backend/ai_sources.py`
- `backend/src/mach_backend/matrix_provider.py`
- `backend/src/mach_backend/matrix_agent.py`
- `backend/src/mach_backend/matrix_sources.py`
- `backend/src/mach_backend/local_workspace.py`
- `backend/src/mach_backend/ai_questions.py`

### Thêm
- `backend/tests/test_be03_source_scope.py`
- `backend/BE03_NGHIEM_THU.md`

## Bằng chứng kiểm thử cục bộ

Đã chạy lệnh:

```bash
cd backend
pytest tests/test_be03_source_scope.py tests/test_ai_questions.py tests/test_matrix_agent.py tests/test_ai_patch.py -q
```

Kết quả: **131 passed**.

Đã compile cú pháp bằng `py_compile` cho các module Python đã sửa.

### Chưa xác nhận

- Chưa chạy toàn bộ test tích hợp có import `local_workspace`/`local_documents`: môi trường Python có `pypdf` thiếu `apply_configuration`, gây lỗi lúc collection.
- `uv sync --frozen` không hoàn tất do môi trường không phân giải DNS tới `files.pythonhosted.org` khi tải `certifi`.
- Chưa chạy Ruff/ty vì dependency chưa được cài đủ.
- Chưa kiểm thử UI/API E2E trên máy nhóm.
- Chưa có review/approval của code owner `cyan-cpu`; chưa push/merge GitHub.

## Điều kiện đóng task

1. Chạy `uv sync --frozen` trên máy nhóm.
2. Chạy toàn bộ `pytest`, `ruff check .`, `ruff format --check .`, `ty check src`.
3. Kiểm luồng UI chọn trang thật, mục lục/YCCĐ, Cambridge và nguồn rỗng.
4. Code owner `cyan-cpu` review `ai_sources.py` và `ai_contract.py`.
5. Giáo viên xác nhận các quy tắc chương trình theo môn/lớp; không coi registry Toán 12 là hoàn tất phần đa môn.
