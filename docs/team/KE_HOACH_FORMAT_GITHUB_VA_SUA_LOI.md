# Kế hoạch chuẩn hóa GitHub và sửa lỗi sau merge `main`

Tài liệu tổng hợp các đầu việc cần làm ngay trên repo `proj_VA_soandethi` sau đợt merge `631aee0` (`codex/tich-hop-notebooklm-main` → `main`).

---

## 1. Sửa lỗi code ưu tiên cao (Must fix)

- [ ] **Sửa `SharedTextbooks.hydrate()`** tại `backend/src/mach_backend/shared_textbooks.py` (dòng 74–103):
  - Truyền `force=force` khi gọi `self.ensure(book_id, force=force)` (hiện tại đang bỏ qua `force`).
  - Kiểm tra `if not book:` trước khi truy cập `book["file_sha256"]` ở dòng 102 để tránh lỗi `TypeError` khi bản ghi `textbook_books` không tồn tại.

---

## 2. Chuẩn hóa Git LFS & file thư viện bên thứ ba

- [ ] **Đưa 6 file PDF O'Reilly (~62 MB) sang Git LFS:**
  - Thêm vào `.gitattributes`:
    ```gitattributes
    assets/textbooks/oreilly/*.pdf filter=lfs diff=lfs merge=lfs -text
    ```
  - Chuyển lịch sử các file này sang LFS (hoặc gỡ khỏi repo nếu chỉ dùng tham khảo local):
    ```bash
    git lfs migrate import --include="assets/textbooks/oreilly/*.pdf" --everything
    ```
- [ ] **Xử lý `assets/pdfjs/` (90.376 dòng đang bị commit trùng với `setup-assets.mjs`):**
  - *Cách 1 (khuyên dùng nếu CI/deploy chạy `npm run setup-assets`):* thêm `assets/pdfjs/` vào `.gitignore` và gỡ khỏi Git tracking:
    ```bash
    git rm -r --cached assets/pdfjs
    ```
  - *Cách 2 (nếu cần giữ sẵn để chạy không cần build):* thêm dòng sau vào `.gitattributes` để GitHub không tính nhầm vào thống kê ngôn ngữ:
    ```gitattributes
    assets/pdfjs/** linguist-vendored
    ```

---

## 3. Dọn dẹp nhánh Git (local & GitHub)

- [ ] **Lưu backup danh sách nhánh trước khi dọn** (đề phòng cần khôi phục):
  ```bash
  git show-ref > ../branch-backup.txt
  ```
- [ ] **Xóa 10 nhánh local đã merge vào `main`** (dùng `-d` để Git tự chặn nếu còn commit chưa gộp):
  ```bash
  git branch -d backup/truoc-khi-chuyen-sgk-sang-lfs codex/ban-thu-13 codex/cai-tien-sau-workshop codex/hop-nhat-thuan-tu codex/luu-ban-local codex/tich-hop-ban-thu-13 codex/tich-hop-notebooklm-main phat-trien-ai-backend tinh-nang-nguon-notebookLM ui/gop-tu-sua-ui
  ```
- [ ] **Xóa 8 nhánh remote đã merge trên GitHub:**
  ```bash
  git push origin --delete codex/UI-dong-nhat-giao-dien codex/tich-hop-notebooklm-main feat/be3-source-scope phat-trien-ai-backend phat-trien-ui-ban-soan qa/vong-lap-trai-nghiem tinh-nang-nguon-notebookLM ui/gop-tu-sua-ui
  ```
- [ ] **Rà soát các nhánh chưa merge còn lại** (`ban-test`, `sua-ui`, `codex/UI-demo-dong-nhat`, `codex/UI-giao-dien-kieu-word`, `codex/chi-tiet-ke-hoach-nhom`, `codex/giu-sua-local-2026-12-02`, `codex/thanh-vien-va-huong-dan`, `codex/tich-hop-tu-anti-08-12`, `codex/tu-chon-viec-nhom`, `codex/unslop-ui`, `phat-trien-ui-ban-soan`, `thuan/hop-nhat-workshop-v2`) — giữ nhánh đang làm, xóa nhánh đã bỏ.

---

## 4. Dọn gọn thư mục gốc

- [ ] Xóa file tạm `.gitignore.tokenade-original` ở thư mục gốc.
- [ ] Di chuyển các file báo cáo/sự cố rời rạc ở gốc (`BAN_GIAO_GOP_UI.md`, `BAO_CAO_UNG_DUNG_CT.md`, `CI_JOB_FAILURE.md`) vào `docs/reports/` hoặc `docs/team/` (cập nhật link tham chiếu nếu có).

---

## 5. Kiểm tra lại toàn bộ sau khi dọn

- [ ] Tại `backend/`:
  ```bash
  uv run pytest
  uv run ruff check .
  uv run ruff format --check .
  uv run ty check src
  ```
- [ ] Tại thư mục gốc:
  ```bash
  npm test
  npm run check:team
  ```
