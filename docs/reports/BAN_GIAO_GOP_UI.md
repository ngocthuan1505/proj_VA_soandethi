# Bàn giao gộp UI từ sua-ui

## Kết quả cuối 11/12/2026

- Đã commit cục bộ `aa0e16d` — Sửa lỗi hồi quy sau gộp UI và tối ưu xuất bộ mã đề. Chưa push.

- Gộp UI đã hoàn tất, không gộp lại. Đợt sửa lỗi mới đã xử lý các lỗi đã tái hiện; chi tiết ở mục mới nhất docs/context/THUC_HANH.md.
- npm test: 666/666 đạt. Python đầy đủ sau sửa fixture: 2176 passed, 5 skipped, 3 subtests passed, exit 0. Sau guard giới hạn Word cuối, nhóm Word chạy riêng 41/41 đạt; chưa chạy lại toàn Python cho riêng guard này. Team 14/14 + check-team; Ruff/format/ty toàn backend đều đạt.
- Có thay đổi backend nhỏ theo yêu cầu sửa lỗi mới (dùng chung tài nguyên Word, làm rõ kiểu trang nguồn), không phải gộp lại UI. Các fixture AI được đồng bộ solutionSteps; không nới validation hoặc xóa assertion. Thanh công cụ/menu/màu UI giữ nguyên.
- Chưa push; nhánh dự phòng giữ nguyên. Không commit file bàn giao này, graph, PDF, log hay script chẩn đoán.

## 11/12/2026 — Tiếp tục sửa toàn bộ lỗi, chưa commit phần sửa mới

- Gộp UI vẫn đã xong tại 3300cb2; không làm lại gộp/cherry-pick. User yêu cầu sửa cả lỗi có sẵn sau đó.
- Working tree gồm sửa focus Ma trận (WeakSet tránh render lồng nhau), nối helper duyệt đề đã có, gom tài nguyên dựng khi xuất gói Word, thu hẹp kiểu ai_sources và cập nhật các test theo disclosure/preflight ẩn. Có test mới giữ nội dung Word HS/GV và duyệt/Undo. Hai MD hướng dẫn bị xóa nhầm ở 7f84a34 đã khôi phục; check-team đạt.
- **npm test toàn bộ đạt 666/666**, không skip, exit 0. Ruff/format/ty toàn backend đạt; Word và test dùng chung tài nguyên đạt 39/39. Môi trường lockfile đã đối chiếu bằng uv sync --frozen --inexact --offline, giữ các gói công cụ có sẵn.
- Python toàn bộ đang chạy, đã có ít nhất một F; chưa có tổng kết. Đọc bugs-full-python.log trong thư mục OneDrive chứa log để tiếp tục xử lý. bugs-full-js.log là kết quả JS cuối đã đạt. Script lệnh đang chạy npm test rồi pytest tuần tự; không chạy chồng suite nặng.
- Chưa commit/push phần sửa mới. Không stage file này, graph, PDF, log hay script chẩn đoán ngoài repo. Test helper tests/export-controls.mjs và hai test mới là mã kiểm thử cần commit khi đã kiểm xong. Các mục bên dưới là lịch sử gộp UI.

## Trạng thái mới nhất — đã đối chiếu đủ các file đỏ

Mục này thay thế các trạng thái chưa hoàn tất bên dưới.

- Commit hoàn tất cục bộ: `3300cb2` — Hoàn tất kiểm chứng gộp UI và giữ ghi chú đối xứng. Chưa push.

- Gộp chọn lọc ba bước đã có commit 6a78800, 12c3cc9, bc32366; không làm lại hoặc chạy integrate-ui.py.
- Đã chạy đủ 17 cặp file đỏ trên nền sạch 9062793 và bản gộp: mỗi bản 75 test, 58 đạt, 17 lỗi. Chi tiết phân loại và giới hạn ở mục mới nhất docs/context/THUC_HANH.md; log paired-results.json và paired-*.log trong OneDrive. Không coi toàn CI xanh.
- Đã sửa các lối vào test sang menu Tệp/Công cụ, giữ assertion xuất. Sửa MutationObserver và ghi chú bị lệch do CSS mới; bot không che ghi chú. Không sửa backend, toolbar, menu(), NotebookLM.
- Test giao diện tổng hợp đã đạt Sáng/Tối và các bề rộng. Kiểm lại riêng điều hướng Ma trận bằng tải trang thực, không chỉ đổi hash. ui-merge-polish sau sửa ghi chú còn lỗi chiều cao composer giống nền.
- Checklist cuối đạt 1/1, log ui-final-checklist.log; test chờ đúng .tm-library. Không chạy lại toàn suite sau CSS cuối, không tuyên bố CI xanh. File bàn giao thực hành có phân loại đầy đủ.
- Kiểm bổ sung 22/26: hai ZIP, một save-export và Round1 lỗi; hai ZIP/t9 đã tái hiện trên nền sạch (8/10 và 3/4). Round1 chưa đủ bằng chứng kết luận nguyên nhân; giữ ngoài phạm vi sửa UI.
- Fetch xác nhận origin nhánh đích và nhánh dự phòng vẫn 9062793. Chưa push, không reset; nhánh dự phòng không sửa. Không commit file này/PDF/graph/log/script phụ.

## Đối chiếu nền sạch — chưa hoàn tất nghiệm thu

- Detached worktree D:/GITHUB/va-nen-9062793 ở 9062793 đã tạo, npm ci thành công (98 packages), git status sạch. Không commit vào worktree nền.
- npm tìm thấy tại C:/Program Files/Microsoft Visual Studio/18/Community/MSBuild/Microsoft/VisualStudio/NodeJs/node_modules/npm/bin/npm-cli.js. QA_PYTHON dùng D:/GITHUB/proj_VA_soandethi/backend/.venv/Scripts/python.exe để cùng môi trường; backend/src vẫn lấy từ từng checkout.
- ui-clean-npm-ci.log lưu kết quả cài; ui-clean-baseline.log là lượt npm test nền đã dừng trước tổng kết, không dùng làm số tổng nền.
- paired-results.json, paired-progress.log và paired-{baseline|merged}-{file}.log trong thư mục OneDrive chứa kết quả chạy từng file. qa-round1 đỏ cả hai nhưng khác điểm dừng, chưa kết luận; qa-round2 và qa-round3 đỏ cả hai cùng luồng cũ. qa-round4 nền tái hiện parse-old timeout giống bản gộp. Lượt merged qa-round4 chưa kết thúc khi dừng.
- Chưa chạy đủ cặp 17 file; Round7 còn thiếu đối chiếu sạch. Không được ghi hoàn tất hoặc toàn test xanh. ui-final-suite.log bản gộp có 664 tests, 647 pass, 17 fail.
- Đã dừng toàn bộ phiên test của lượt này theo yêu cầu dừng khi kiểm chứng thất bại. Không sửa code sản phẩm mới. Các thay đổi working tree có từ trước vẫn giữ, chưa commit. Chỉ cập nhật bàn giao thực hành bằng kết quả có bằng chứng; không commit file này/PDF/graph/log/script phụ.

## Trạng thái mới nhất — đã gộp ba bước

Mục này thay thế trạng thái dừng ghi bên dưới.

- `0359646`: sửa kỳ vọng test cũ theo giao diện xuất đề/công thức hiện có.
- `6a78800`: Bước 1 — bot AI, bỏ riêng nút Chia mã đề/Xuất đề trên header, giữ lối vào menu. Test xác nhận tuần tự 17/17 đạt. Ca ZIP từng timeout khi các suite lớn chạy chồng nhau đã đạt khi chạy riêng và chạy tuần tự; không đổi timeout, không sửa backend.
- `12c3cc9`: Bước 2 — Cấu trúc tài liệu + chip, mục lục hai dòng, bảo toàn số mũ, giữ các Phần/tab Nguồn/Studio. Test 11/11 đạt.
- `bc32366`: Bước 3 — footer trạng thái, giữ cảnh báo lưu/nhảy trang; giữ nguyên menu nhánh đích. Test 9/9 đạt; bài tổng hợp nhiều kích thước/theme đạt.
- Đã xem ảnh Sáng/Tối `ui-merged-light.png` và `ui-merged-dark.png` trong thư mục OneDrive chứa log. Test bot mở/đóng, nằm trong khung nhìn, không che ghi chú, gỡ ui-sua khi về home đạt.
- So sánh với 9062793: chuỗi thanh công cụ `.editing-bar` và hàm `menu()` giữ nguyên tuyệt đối. Diff backend, notebook-panel.js, matrix-chat.js, home.js, editor-polish.css, notebook.css trống.
- Đang hoàn tất cập nhật các test khác chuyển lối vào từ nút export header sang menu Tệp; giữ assertion dữ liệu và hành vi xuất. MutationObserver được thu hẹp vào thay đổi cấu trúc workspace/paper/assistant, tránh đo lại bố cục khi sửa ký tự.
- Bộ hồi quy toàn trang cuối đang chạy trong `ui-final-suite.log`; chưa có thống kê cuối tại thời điểm ghi. Không được kết luận toàn CI xanh. Log lượt trước có 663 tests, 642 pass, 21 fail, nhưng một số test cuối chạy sau áp Bước 1 nên không phải snapshot nền bất biến.
- Không push. Nhánh dự phòng vẫn nguyên vẹn. Chưa sửa backend hoặc chạy reset --hard.
- Kiểm tra nhóm: 14/14 test team/github-bootstrap/task-details đạt. Riêng `node scripts/check-team.mjs` lỗi ENOENT do thiếu `DOC_REPO_TRONG_5_PHUT.md`; xác minh file này cũng không có ở commit nền 9062793, không phải do gộp UI.

## Tiếp tục kiểm chứng — dừng tại Bước 1

- Bộ test Bước 1 đã kết thúc: **19/21 đạt**, hai lỗi timeout phản hồi xuất ZIP/Word.
- Chạy lại lần lượt `exam-shuffle.test.mjs` và `qa-round12-fixes.test.mjs`: **10/11 đạt**. Round12 xuất Word đã đạt khi chạy lại; ca ZIP vẫn lỗi ổn định tại `tests/exam-shuffle.test.mjs:409`, chờ POST `/api/variants/export-pack` quá 30 giây.
- Chưa xác định được vì sao không nhận được phản hồi ZIP; chưa kết luận do backend hay do bản gộp. Không tăng timeout hoặc xóa assertion để cho qua.
- Theo yêu cầu dừng khi thất bại: **chưa commit Bước 1, chưa làm Bước 2/3, chưa push**. Thay đổi vẫn ở working tree để kiểm tra.
- Đã kiểm `git diff origin/codex/tich-hop-notebooklm-main --stat -- backend`: trống.
- Log chạy lại: `C:/Users/admin/OneDrive/Documents/ChatGPT/VA (soande)/ui-step1-retry.log`.
- Nếu tiếp tục điều tra: ghi nhận response/requestfailed, lỗi trong `.vs-error` và console khi bấm ZIP; đối chiếu cùng ca trên nền `9062793` mà không ghi đè working tree hiện tại. Không sửa backend ngoài phạm vi.

Cập nhật ngày 10/12/2026. Công việc chưa hoàn tất; không coi các bước chưa kiểm chứng là đã nghiệm thu.

## Yêu cầu đã xác nhận

- Gộp chọn lọc từ `sua-ui` vào `codex/tich-hop-notebooklm-main` theo PDF `HUONG_DAN_CODEX_GOP_UI.md.pdf` trong Downloads.
- Nhánh `ui/gop-tu-sua-ui` là điểm quay lui, không sửa/commit vào nhánh này.
- Không merge toàn nhánh, không cherry-pick, không chép đè nguyên file. Không sửa backend, thanh công cụ soạn thảo, NotebookLM hoặc phần giao diện ngoài hướng dẫn.
- Mỗi bước một commit tiếng Việt; kiểm thử trước/sau. Không push khi chưa được đồng ý.
- Nếu thất bại: báo rõ và đề xuất quay lui; không tự reset --hard.

## Git

- Đã fetch origin và xác nhận cả bốn ref cùng commit `90627935b4bed46d7da8fc99f317c42f7209a76e`: `ui/gop-tu-sua-ui`, `origin/ui/gop-tu-sua-ui`, `codex/tich-hop-notebooklm-main`, `origin/codex/tich-hop-notebooklm-main`.
- Đã chuyển sang `codex/tich-hop-notebooklm-main`.
- Commit mới duy nhất: `0359646` — Cập nhật kiểm thử theo hộp xuất đề và công thức hiện tại.
- Chưa push. Nhánh đích hiện theo dõi `origin/main`, vì vậy status hiện ahead/behind với main; khi push sau này phải chỉ rõ nhánh đích được người dùng cho phép.

## Đã đọc

- AGENTS.md, RTK.md, docs/context/README.md, LY_THUYET.md và phần bàn giao THUC_HANH.md liên quan.
- Đọc PDF hướng dẫn bằng `backend/.venv/Scripts/python.exe` với pypdf vì tokenade không có và Python hệ thống thiếu pymupdf.
- GRAPH_REPORT_sua_ui.md và truy vấn grap_sua_ui.json ở Downloads: định vị compactWorkspace, workflowStripHTML, mountReference, decorateOutline. Mã nguồn là căn cứ cuối.
- Nguồn UI tham chiếu `c84f512`; nền đích `9062793`.

## Sửa test nền — đã commit

- Test chat lỗi vì Edge bị đóng khi chạy trong môi trường giới hạn. Chạy cùng test với quyền khởi động trình duyệt đầy đủ đạt 1/1; không cần sửa code sản phẩm.
- final150-coldstart-zero-jargon: cập nhật số !important kỳ vọng 12 thành 13 sau khi xác minh quy tắc ẩn thư viện công thức hóa học đã có từ trước. Ca tương ứng đạt 1/1.
- qa-round11: mở đúng `#export-header-disclosure` để kiểm ô Sở/Phòng, thay vì mở mục lời giải bản giáo viên.
- qa-round1: panel preflight đã bị ẩn theo yêu cầu UI cũ; test mới xác minh panel ẩn/aria-hidden, đủ nút Word/PDF cho HS/GV và vị trí các nút, thay việc chờ panel ẩn hiển thị.
- Chạy lại qa-round1 và qa-round11: 5/5 đạt.

## Bước 1 — đang sửa, CHƯA commit

Working tree đang có:

- `app.js`: thay nội dung nút toggle-ai bằng SVG bot lấy từ nguồn; giữ data-action. Bỏ riêng hai nút header Chia mã đề và Xuất đề, giữ handler/menu, nút In đề và Tập trung.
- `assets/components.css`: ghép khối bot dòng 833–953 từ c84f512, đổi bo-cuc-ban-soan thành ui-sua; thêm nền tối bot trong media >=1101px. Cần kiểm trực quan vị trí bot, khung chat, ghi chú và mobile.
- `assets/components.js`: thêm syncUiSua/ResizeObserver đo khung chat và mép tờ giấy; giữ header.append(menu), --workspace-top; thêm phản hồi bấm bot và tháo class khi rời workspace.
- Test exam-shuffle, qa-round11/12/13, wave16-school-header-and-preview: đổi lối vào từ nút header sang menu Tệp/Công cụ, giữ kiểm chứng tính năng.
- `node --check app.js`, `node --check assets/components.js`, `git diff --check` đã đạt sau áp Bước 1.

Không chạy lại script integrate-ui.py: script không idempotent, sẽ ghép CSS/JS trùng.

## Test đang chạy và log

Log ở `C:/Users/admin/OneDrive/Documents/ChatGPT/VA (soande)/`:

- `ui-baseline.log`: toàn bộ test nền chạy qua Node tương đương npm test (`--test-force-exit --test-concurrency=2`). Chưa có tổng kết cuối. Đã thấy lỗi nền FINAL05 (đã sửa), QA-R1 (đã sửa), Round11 (đã sửa), Round2A+2B và Round7 (chưa chẩn đoán). Một phần test cuối chạy sau khi Bước 1 được áp nên không coi toàn log là snapshot nền bất biến.
- `ui-baseline-retry.log`: chi tiết hai lỗi QA-R1/11 trước sửa.
- `ui-baseline-fixed.log`: 5/5 QA-R1/11 đạt sau sửa.
- `ui-step1.log`: đang chạy 7 file: dong-nhat-giao-dien, chat-composer-recovery, exam-shuffle, qa-round11/12/13, wave16-school-header-and-preview. Đã thấy chat đạt và 5 kiểm tra components/theme đạt; chưa có tổng kết, chưa được tuyên bố toàn bộ đạt.

Các phiên lệnh hiện tại có thể vẫn chạy: baseline `17326`, Bước 1 `21712`. Hãy kiểm tra trạng thái/đuôi log trước khi chạy trùng. Các phiên cũ 20750 và 73900 đã dừng; phiên retry 13320 đã kết thúc 5/5.

## Các bước còn lại

1. Hoàn tất test Bước 1, sửa lỗi mới phát sinh, kiểm tra trực quan và commit riêng nếu đạt.
2. Thanh tài liệu: sửa sideTop thành Cấu trúc tài liệu + chip môn/số câu/phút; giữ nav tabs NotebookLM và mục lục Phần I–IV. Tách outline-num/outline-stem; decorateOutline chỉ sửa stem; thêm chuyển số mũ/giao/hợp. Bỏ nút kho đề trong design-side-actions, giữ Cách ra đề. Chỉ lấy các khối CSS được PDF chỉ định.
3. Footer: đổi workflowStripHTML sang trạng thái chữ (đã duyệt, nguồn, ma trận); giữ class, cảnh báo lưu và điều hướng trang. Chỉ ẩn footer-legacy-meta, không xóa DOM. Cập nhật test đi qua menu thay nút footer.
4. Menu: giữ nguyên menu() nhánh đích; xác minh đủ 5 menu và lối vào Xuất Word/PDF, Chia mã đề.
5. Kiểm sáng/tối, 1600/1280/1100/mobile, chat mở/đóng, đề trống/có câu, ghi chú; kiểm trang chủ/Ma trận/thanh công cụ không đổi và console sạch.
6. Chạy lại test, đối chiếu lỗi nền, cập nhật docs/context/THUC_HANH.md, kiểm diff backend trống. Mỗi bước một commit; tuyệt đối chưa push.

## File phụ ngoài repo

Trong thư mục OneDrive trên có `fix-ui-baseline.py` và `integrate-ui.py` để truy vết thao tác. Không commit các script phụ này, PDF hoặc graph vào repo. File bàn giao này được tạo theo yêu cầu mới của người dùng, chưa commit.

## Quay lui

Nhánh dự phòng vẫn ở `9062793`. Working tree Bước 1 chưa commit nên cần bảo toàn patch hoặc commit kiểm chứng trước khi chuyển nhánh. Không tự reset --hard hoặc ghi đè thay đổi. Không coi việc đổi nhánh là hoàn tác an toàn khi còn thay đổi chưa commit.
