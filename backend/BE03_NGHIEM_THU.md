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

## Dung hòa hợp nhất Wave 3 (06/12/2026)

- **Cơ sở hợp nhất:** Gộp `--no-ff` nhánh `origin/feat/be3-source-scope` (`6790a7a`) vào nền `main` (`5c80a47`), giữ nguyên cả hai chuỗi thay đổi:
  - `ai_contract.py`: giữ `SourceFragment.sourceKind` + kiểm `sourceKind == "document_page"` trong `validate_evidence()`, đồng thời giữ tương thích serialize mặc định khi `sourceKind == "document_page"` cho các consumer/fixture dùng `SelectedSource`/`Evidence` (`extra="forbid"`).
  - `ai_sources.py` & `matrix_sources.py`: giữ đồng thời `classify_question_grounding`, khóa `selectedPages` (`invalid_source` `400`), `_allowed_matrix_doc_pages` (`assistantSourcePages ∩ selectedPages`), `selected_doc_ids` (`strictTeacherOnly`) từ `main` và phân loại `sourceKind` + tách hạng `citable_candidates` (`top_k=8`) / `catalog_candidates` (`top_k=4`) từ `6790a7a`.
  - `ai_questions.py`: giữ `CurriculumRule` / `_GDPT2018_CURRICULUM_RULES` / `gdpt2018_curriculum_rules()` / bộ lọc theo môn-lớp-phiên bản của `6790a7a` cùng export tương thích ngược `CURRICULUM_REDUCTION_RULES` và `_OUTDATED_GDPT2018_MATH_RULES` suy ra từ `_GDPT2018_CURRICULUM_RULES`.
  - `local_workspace.py`: khôi phục `POST /api/notebook/textbook` và phục vụ tĩnh `assets/textbooks/*` từ `main`; giữ `response["sources"]` của `/matrix/approve` theo schema `SelectedSource` và cập nhật `sourceNotice` phân biệt nguồn thật/mục lục khi `sourceMode == "auto"`.
- **Kiểm định lại trên worktree Wave 3 (`MACH_SECRETS_FILE` `{}` rỗng):**
  - `ruff check backend/`: `All checks passed!`
  - `ruff format --check backend/`: `223 files already formatted`
  - `ty check backend/src`: `All checks passed!`
  - `pytest -q` 9 tệp lõi (`test_be03_source_scope`, `test_be03_page_lock_and_curriculum`, `test_textbook_library`, `test_local_workspace`, `test_ai_questions`, `test_matrix_agent`, `test_workshop_round2_ai`, `test_extended_workspace_integration`, `test_exam_planning`): **181 passed**.
  - Bộ mở rộng kiểm chứng thêm (`test_check_routes`, `test_patch_confirmation`, `test_generation_confirmation`, `test_generation_submission`, `test_ai_patch`, `test_wave2_team_isolation`, `test_uv60_be_ai_core`, `test_uv64_sources_backup`, `test_qa_uv63_fixes`, `test_p1p2_uv61_fixes`, `test_rich_sample_catalog`, `test_mixed_questions`, `test_be07_parallel_blind_solve`, `test_be06_cross_family`, `test_be02_independent_check`, `test_local_documents`): đều pass (`0` fail).
- **Đồng bộ luồng `/check`, `/generate`, `/patch` (`cd22df9`, Bản thử 74):** dùng chung `has_citable_sources()` (`ai_sources.py`) để không ép `requireEvidence=True` khi chỉ có `curriculum_catalog`, lọc bỏ trích dẫn catalog ngoài ý muốn ở `workspace_check.py`, và chặn HTTP `422 missing_source` khi `requireEvidence=True` thiếu trang thật; toàn bộ `pytest` backend đạt **`1639 passed, 5 skipped, 3 subtests passed`** (`ruff`/`ty` 0 lỗi).

