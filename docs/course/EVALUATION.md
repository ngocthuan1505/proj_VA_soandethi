# Kiểm thử và đánh giá phản biện

**Baseline kỹ thuật đã chạy 05/11/2026.** Xem [kết quả demo kế thừa](../testing/BASELINE_2026_11_05.md), [chức năng và giới hạn](../product/DEMO_DA_CO.md) và [cách thành viên tự test](../team/CHAY_VA_TEST_DEMO.md). Phần đánh giá với giáo viên vẫn chờ quan sát trực tiếp.

Nguồn phương pháp là Topic 6 trang 17–24, 26–30, 32. Phần dưới lưu một vòng đo kỹ thuật với Qwen3 cục bộ và kế hoạch đánh giá người dùng. BE-5 tổng hợp, các mảng kiểm phần mình và người đánh giá độc lập rà kết luận.

## Bốn loại bằng chứng

| Loại | Câu hỏi với Soạn đề thi | Cách thu thập dự kiến |
|---|---|---|
| Giá trị/khái niệm | Giáo viên có tiết kiệm công sức ở bước họ thực sự gặp khó không? | Phỏng vấn + tác vụ trước/sau bằng nội dung tự tạo, không chỉ hỏi thích UI |
| Chức năng | Tạo/sửa/lưu/reload/xuất có đúng, giữ công thức/ownership/version không? | Pytest/contract/golden fixture/UI, gồm input rỗng/hỏng/quá lớn, stale/cancel |
| Usability | Người dùng làm được mà không cần nhớ LaTeX hoặc đoán vùng AI sẽ sửa không? | Quan sát tác vụ, thời gian, lỗi, lần cần trợ giúp; xin phép trước think-aloud |
| Accessibility | Tab/focus/label/contrast/text thay màu có dùng được không? | Bàn phím và kiểm nhãn trên desktop/mobile; ghi phạm vi kiểm, không tự chứng nhận WCAG |

Tác vụ người dùng đề xuất: chèn phân số/hệ mà không gõ lệnh; sửa một câu bằng chat rồi hoàn tác; lưu/reload đề có bảng; xuất bản học sinh không có đáp án. Chốt bộ task, cỡ mẫu, điều kiện môi trường, thứ tự/bias và ngưỡng trước chạy. Không giả kết quả từ CI là quan sát giáo viên thật.

## Trước và sau trên cùng mẫu Toán lớp 5

Mẫu nhóm tự viết gồm năm câu, bốn dạng và tổng 10 điểm. Các lượt dưới dùng Qwen3 4B qua Ollama cục bộ với Chrome và kho SQLite thử. Transport QA chạy Vulkan và tắt chế độ suy nghĩ. Thời hạn tác vụ là 900 giây.

| Chủ đề | Dạng | Mức yêu cầu | Điểm |
|---|---|---|---|
| Số sách theo thể loại | Trắc nghiệm | 1 Nhận biết, 1 Thông hiểu | 2 mỗi câu |
| Lịch đọc tại thư viện | Đúng/Sai | 1 Nhận biết | 2 |
| Số sách trên kệ | Trả lời ngắn | 1 Thông hiểu | 2 |
| Tính tiền mua bút | Tự luận | 1 Vận dụng | 2 |

> Thư viện trường có 24 sách truyện và 16 sách khoa học. Ngày đọc sách diễn ra vào thứ sáu. Buổi sáng thư viện mở lúc 8 giờ, buổi chiều mở lúc 14 giờ. Mỗi buổi đọc kéo dài 45 phút. Trên kệ A có 12 cuốn, trên kệ B có 18 cuốn. Cửa hàng bán mỗi cây bút với giá 5.000 đồng. Nếu mua từ 10 cây bút trở lên, cửa hàng giảm 5.000 đồng trên tổng hóa đơn.

Trong kho thử trống, tạo đề Toán lớp 5, nhập nguồn và ma trận trên rồi gõ **Soạn đề theo ma trận này**. Đối chiếu lần nộp, `candidateHash`, phản hồi lỗi của lần trước, trạng thái lượt kiểm nội dung và revision trước/sau. Mở đề xuất và xác nhận chỉ khi toàn bộ bộ kiểm đạt. [Mở app và xem nhật ký](../testing/THEO_DOI_LOG_POC.md)

| Commit runtime | Thay đổi đang đo | Quan sát trên một lượt |
|---|---|---|
| `c1dc33a` | Trả lỗi cho Ollama bằng đối tượng JSON | Nộp bốn lần, ba lần sau lặp bộ đầu. Không có đề xuất qua kiểm. |
| `c02daca` | Sau lần nộp trùng, rút bộ cũ khỏi ngữ cảnh và giữ ma trận, nguồn, lỗi | Lần ba viết lại cả năm câu, qua cấu trúc rồi trượt rà nội dung. Bộ giải từng tính được 40 nhưng chỉ phương án ghi 30. |
| `20201ea` | Bộ giải trả nội dung phương án, Python tìm vị trí | Ánh xạ đúng 6/6 lần ở ba lượt rà. Sai Đúng/Sai, lệch mức và bất đồng bảng đánh giá vẫn bị chặn. |

Ba lượt trên đều hết thời gian, revision giữ ở 1 và lưu 0 câu. Kết quả 6/6 đo riêng ánh xạ đáp án của Python.

| Commit runtime | Thay đổi đang đo | Quan sát trên một lượt Qwen3 thật |
| --- | --- | --- |
| `1fadef7` | Giới hạn câu cần sửa theo mã lỗi | Lượt sửa hai câu giữ nguyên ba câu còn lại. Lỗi trùng chưa có mã câu nên lượt sau phải soạn lại cả bộ. Hết giờ khi rà lần nộp thứ năm. |
| `6ea407e` | Gắn mã câu vào lỗi trùng | 19/20 lượt nộp sửa theo phạm vi. Sau lỗi trùng, lần nộp tiếp chỉ thay câu thứ hai nhưng quay về cách hỏi bị đánh giá lệch mức. Chạm 24 lần gọi model. |

Hai lượt trên giữ revision 1 và lưu 0 câu. Đây là cùng một đề với một lượt chạy trên mỗi commit. Cần thêm dữ liệu để so tốc độ, độ đúng và tỷ lệ hội tụ giữa các bản. Nhật ký kỹ thuật gồm mã commit, đầu vào tự tạo và kết quả theo từng phép kiểm. [Thuật toán và dry run](ALGORITHM.md) · [Nhánh tích hợp](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/46)

### Vòng cải tiến Pha 2 (`47c40f8`) & đo trước/sau trên `codex/ban-thu-13` (`8d37a0f`)

Trên cùng mẫu Toán lớp 5 (5 câu, 4 dạng, 10 điểm, nguồn tự viết) chạy bằng `qwen3:4b` qua Ollama Vulkan cục bộ (tắt chế độ suy nghĩ, trần `900s`), so sánh trực tiếp lượt trước và lượt sau tinh chỉnh Pha 2 (`passed_blind_cache`, `skip_explanation_on_blind_fail`, chuẩn hóa `propose_repair_stem`, kiểm `invalid_rubric`):

| Lượt đo (`[Model thật cục bộ]`) | Thời lượng & trạng thái kết thúc | Kết quả kiểm chứng trace & cấu trúc | Hành vi kiểm mù & thay đổi kho |
| --- | --- | --- | --- |
| **Lượt v1** (`outputs/qa-antigravity-qwen3`) | `900.707s`, `status="failed"`, `errorCode="timeout"`, `checkedAttempts=8` | `traceVerified=true`, `evidenceIssues=[]`; phát sinh lỗi cấu trúc `duplicate_question` (lần 3) và `invalid_rubric` (lần 8) giữa vòng | `ordinal 1` trượt cả 6 lần `blind_content_check`; `beforeRevision == afterRevision == 2` (`0` câu lưu). |
| **Lượt v2 sau `47c40f8`** (`outputs/qa-antigravity-qwen3-v2`) | `901.081s`, `status="failed"`, `errorCode="timeout"`, `checkedAttempts=7` (`19` lượt gọi model / `894.01s`) | `traceVerified=true`, `evidenceIssues=[]`; **`7/7` lần `structure_check` đạt** (hết `duplicate_question` và `invalid_rubric`) | **4/5 câu (`ordinal` `0, 2, 3, 4`) pass `blind_content_check` và cache ổn định (`24.0s`–`45.4s`/lượt)**; duy nhất `ordinal 1` vượt khả năng model 4B trên câu suy diễn từ nguồn 1 câu 2 số; `beforeRevision == afterRevision == 2`. |

> **Giới hạn kết luận:** Số đo trên là bằng chứng kỹ thuật trước/sau cho vòng cải tiến `R8` (`[Model thật cục bộ]`), cho thấy tối ưu cache và kiểm cấu trúc hoạt động ổn định và giữ an toàn dữ liệu khi timeout; nhưng **chưa chứng minh model `4B` tự sinh đạt 100% bộ câu hỏi hỗn hợp trong `900s`** và không thay thế đánh giá sư phạm hay quan sát giáo viên thật.

### Tổng hợp bằng chứng kỹ thuật trên ứng viên sạch `8d37a0f`

- **Python (`[Hiện có / Đã chạy bằng Python]`):** `uv sync --frozen`, `ruff format --check .` (`94` tệp), `ruff check .`, `ty check src` đạt toàn bộ; `uv run pytest -q` đạt **`710 passed, 5 skipped, 1 warning, 3 subtests passed`** (`110.66s`, bổ sung `test_sample_exam_8b.py`, `test_be3_workspace_bridge.py`, `test_security_and_contracts.py`; riêng `test_check_routes.py` đạt `40 passed, 1 skipped` khi chạy đơn lẻ và `45 passed, 1 skipped` khi cộng với 5 ca bảo mật không tranh chấp GPU); lượt chạy **tắt `node`/`npm` khỏi `PATH`** đạt **`167 passed`** (`51.99s`). Chi tiết tỷ lệ mã nguồn (`48,73%` Python `1.239.067 B` vs `44,09%` JS tự viết `1.121.180 B` sau `.gitattributes`) xem [DOI_CHIEU_PYTHON.md](../testing/DOI_CHIEU_PYTHON.md).
- **JS/UI & 11 kịch bản Chrome (`[Fixture / Mock]`):** `npm test` đạt **`139 passed`** (`0` failed); `npm run check:team` đạt **`14 passed` + `Team plan OK`**; `npm run build-editor` sinh `assets/editor-engine.js` (`436.8kb`) sạch worktree. Với [kiem-ung-vien.py](../../scripts/kiem-ung-vien.py) trên `8d37a0f`: lượt 1 (`outputs/qa-antigravity-it`) đạt **`10/11`** (`IT-11` lỗi timing `networkidle` tại `kiem-ui-khoi-phuc.mjs:37`, rerun `--case 11` đạt); lượt 2 (`outputs/qa-antigravity-it-final`) đạt **`10/11`** (`IT-05` lỗi `.fill()` trên `contenteditable` TipTap tại `ui2-baseline-browser.mjs:188`, rerun `--case 05` đạt). Chi tiết tại [KIEM_THU_TICH_HOP.md](../testing/KIEM_THU_TICH_HOP.md).
- **Đóng gói sạch `ung-vien-48` (`[Hiện có / Đã chạy bằng Python]`):** `outputs/ung-vien-48/SoanDeThi-UngVien-48.zip` (`215` tệp / `216` mục zip, `SHA-256: 1a28c3c62d77fcc9eec1531e8222284b174bff5844c7e1c4a5813614f4e92f06`), giải nén sạch và chạy Uvicorn không có Node trong `PATH`, xuất kiểm thật 4 tệp: Word HS (`36.987 B`, `1 m:oMath`, 0 rò), Word GV (`37.329 B`, `1 m:oMath`, đủ đáp án/barem), PDF HS (`53.436 B`, `%PDF-`, 0 rò), PDF GV (`69.026 B`, `%PDF-`, đủ đáp án/barem).
- **Hồ sơ thiết kế/contract & phần còn chờ (`[Chờ review nhóm / Thành viên xác nhận]`):** dẫn chiếu [Luồng màn hình](../design/luong-man-hinh.md), [Trợ lý và job](../design/tro-ly-va-job.md), [Hợp đồng AI](../contracts/ai.md), [Hợp đồng HTTP](../contracts/http.md), [Hợp đồng tài liệu](../contracts/tai-lieu.md), [Hợp đồng Job & SSE](../contracts/job-va-sse.md). Các bảng người dùng thật (`CT-01`/`CT-06`) bên dưới vẫn **`Chưa chạy`**; review chéo giữa thành viên, thẩm định sư phạm và diễn tập GreenNode vẫn chờ con người và `ngocthuan1505` theo [ops/greennode/README.md](../../ops/greennode/README.md).

### Ca tích hợp Chrome với phản hồi mẫu

Ở `21377e1`, bài kiểm dùng cùng năm câu và thay phản hồi HTTP Ollama bằng dữ liệu kiểm soát. Lượt một bị báo câu thứ hai lệch mức. Lượt hai gửi một câu thay thế, giữ bốn câu còn lại, qua bộ kiểm và hiện bản xem trước. Đề đang lưu giữ revision 1 cho tới khi người thử bấm xác nhận. Sau tải lại, có đủ năm câu, bốn dạng, 10 điểm và revision 2. Kết quả này đo luồng tích hợp, phạm vi sửa và lưu dữ liệu. Độ chính xác sư phạm của model thật được đánh giá riêng. [Kế hoạch kiểm tích hợp](../testing/KIEM_THU_TICH_HOP.md)

Quyết định sau thử nghiệm là giữ kiểm độc lập và chặn khi bộ kiểm mâu thuẫn. Khi đề xuất chưa đạt trong ngân sách, giáo viên giữ bản đang soạn và có thể soạn tiếp thủ công. Phần cần xác nhận tiếp là model thật sửa qua kiểm, sau đó người rà độc lập kiểm nội dung và mức nhận thức.

## Nhật ký dữ liệu mẫu

### Cách ghi một lượt người dùng thử

1. Ghi mã người tham gia ẩn danh, vai trò, SHA bản cài, hệ điều hành, trình duyệt, màn hình và chế độ AI. Dùng đề tự viết và hỏi có đồng ý ghi thao tác hay không. Nếu chạy hai phiên bản, dùng cùng kịch bản, cùng môi trường và ghi thứ tự thử.
2. Đọc nguyên yêu cầu tác vụ trước khi bấm giờ. Bắt đầu khi người dùng thực hiện thao tác đầu tiên, kết thúc khi đạt điều kiện bên dưới hoặc khi họ dừng. Ghi số lần họ cần trợ giúp, lỗi quan sát được và phần đã làm xong. Với tác vụ AI, ghi riêng thời gian chờ model để nhìn được thao tác của người dùng.
3. Dùng các trạng thái **tự hoàn thành**, **hoàn thành có trợ giúp**, **dừng vì không hoàn thành** hoặc **chưa thử**. Trình bày số ca trên mẫu số đã chạy. Các ca dừng được giữ trong bảng và ghi nguyên nhân.

| Tác vụ giao cho người thử | Dấu hiệu hoàn thành để người quan sát kiểm |
|---|---|
| Chèn phân số 3/4 vào Câu 1 bằng trình chọn mẫu. | Trình soạn hiển thị đúng 3/4. Sau khi lưu và mở lại, nút công thức vẫn sửa được. |
| Chọn một đoạn ở Câu 2, yêu cầu trợ lý sửa riêng đoạn đó, xem trước rồi áp dụng và hoàn tác. | Chỉ vùng đã chọn đổi sau khi áp dụng. Câu kế bên giữ nguyên và hoàn tác trả lại đoạn gốc. Ghi lại nếu không chạy được model được phép. |
| Lưu đề có bảng, đóng rồi mở lại từ kho đề. | Bảng giữ số hàng/cột và nội dung ô. Bản ghi mở lại đúng đề mà người thử vừa lưu. |
| Xuất Word học sinh và mở trong Word hoặc phần mềm tương thích. | Bản mở thành công, có đề và công thức. Đáp án và barem chỉ có trong bản giáo viên. Ghi công cụ thực tế dùng để mở. |
| Dùng Tab và Shift+Tab mở ô nhập công thức rồi quay lại trình soạn. | Thấy tiêu điểm, đọc được nhãn điều khiển và có đường quay lại vùng soạn bằng bàn phím. Ghi nơi bị kẹt nếu có. |

Thành viên có thể dùng bảng này để chạy thử nội bộ. Phần R1 và CT-01 vẫn cần phản hồi từ ít nhất ba người dùng thật thuộc nhóm mục tiêu. Các ngưỡng định lượng về thời gian và trợ giúp cần được nhóm chốt trước khi đo. [Problem Brief](PROBLEM_BRIEF.md)

| Mã ca/người ẩn danh | Commit/môi trường | Tác vụ/kỳ vọng | Thời gian/lỗi/trợ giúp | Kết quả và bằng chứng | Vấn đề cần sửa |
|---|---|---|---|---|---|
| Chưa chạy | — | — | — | — | — |

## Phản hồi → quyết định

Mỗi phát hiện ghi vấn đề quan sát, bằng chứng, mức nghiêm trọng, phương án sửa, issue phụ trách và kết quả kiểm lại. Phân loại: blocker (không hoàn thành/mất dữ liệu/sai quyền), nghiêm trọng nhưng có đường vòng, cải tiến tiện dụng. Số liệu từ mẫu nhỏ chỉ mô tả mẫu đó; ghi mẫu số, số ca bỏ dở và giới hạn.

Mỗi vòng nhóm trả lời: giữ gì, sửa gì, bỏ/defer gì, tại sao bằng chứng ủng hộ; đánh đổi tốc độ/độ đúng, ít bước/khả năng kiểm soát, phạm vi/thời gian. So sánh ít nhất một phương án khác cho rủi ro chính. Không chỉ liệt kê tính năng đẹp hoặc test xanh.

## Đề nghị nghiệm thu

Task hoàn thành khi có đầu ra theo acceptance, kết quả kiểm lại, PR/reviewer và giới hạn. Prototype/MVP còn cần giả thuyết cốt lõi được kiểm chứng, tác vụ chính ổn định, không còn blocker trong phạm vi demo, trade-off được chấp nhận và vòng cải tiến tiếp theo rõ. Xem [release checklist](../team/RELEASE.md) và [khung báo cáo](../reports/BAO_CAO_DO_AN.md).

Chưa có GreenNode thì đánh dấu phần model thật/deploy thật chưa kiểm; không chặn các test fixture/local độc lập. Chỉ Thuận quyết định mở web và test server; mọi nguồn dữ liệu phải được phép sử dụng.

## Cập nhật kiểm thử & đánh giá sau Workshop (`03/12/2026`, `7334d80` & UI `c35168c`)

Sau khi truy vết đủ 28 góp ý Workshop trong [TRUY_VET_WORKSHOP.md](TRUY_VET_WORKSHOP.md), nhóm đã triển khai đợt cải tiến song song trên hai nhánh và kiểm định độc lập theo từng gói việc:

### 1. Bằng chứng đã chạy (`[Tự động / QA đóng vai / Phần mềm & Model thật]`)

| Nhóm bằng chứng | Commit tiêu biểu | Kết quả đã xác minh | Giới hạn trung thực |
|---|---|---|---|
| **Backend lõi & an toàn (`phat-trien-ai-backend`)** | `0c35fd4`, `e663bb6`, `eec01d2`, `50569a7`, `f60be97`, `96dd359`, `211fb14`, `ba6f2fc`, `3353ec7`, `86e91b2`, `f0bfab8`, `d8af7e5`, `c76fd32`, `9856fcb`, `59abf0a`, `8bbefa2`, `a703d22`, `c8a6cf6`, `7334d80`, `85adf31` | Hoàn thiện định tuyến 4 tầng (`BE05`), giải chéo theo họ model thực (`BE06`), đo pha + hủy SSE + ưu tiên `call_budget` (`BE07`), rubric 10 môn + barem mở (`BE04`), ma trận thập phân `0,40`/`9,60` + giữ `subLevels` (`BE09`), phân tích đề `<NUM>/<VAR>` & `ExamAnalyticsInput` (`BE10`), Moodle XML 4 dạng + bậc CV 7991 (`BE11`), hỏi đáp bám nguồn + bảo mật `/api/notebook/source` & `.xlsx` (`BE13`), Studio 3 loại + chặn rò 6 kênh HS (`BE14`), `Origin` HTTPS sau proxy (`QA04`) và sửa chia sẻ đề có câu trống + test không có `agy` (`85adf31`). | Tỷ lệ Python trên `HEAD` `7334d80` đạt **`57,39%`** (`5.519.449 B`, `211` tệp `.py`). Phần lớn suite kiểm định dùng fixture/mock; các ca chạy model thật tách riêng bên dưới. |
| **Model thật & công cụ ngoài** | `e663bb6` ([BE06_GIAI_CHEO_HAI_CHIEU.json](../testing/BE06_GIAI_CHEO_HAI_CHIEU.json)), `96dd359` ([evidence/be07/README.md](../testing/evidence/be07/README.md)), `d8af7e5`+`c76fd32`+`9856fcb` ([evidence/be11/README.md](../testing/evidence/be11/README.md)), [evidence/be08/README.md](../testing/evidence/be08/README.md) | Giải chéo hai chiều thật `AGY ↔ DeepSeek` (`50,05s` & `53,58s`, bắt lệch đáp án sai `55`); 5 phép đo sinh đề Wi-Fi thật (5 câu Gemini sinh đủ `5/5` trong `89,00s`, 22 câu `240,30s` sinh `8` câu AI + `14` mẫu máy); Moodle `4.5.16+` thật nhập đủ 4 dạng & 16/16 tổ hợp Đúng/Sai theo bậc; Microsoft Word & XeLaTeX mở/biên dịch bản thật có ảnh trong bảng. | Mẫu giải chéo mới gồm 1 câu/chiều; lượt Wi-Fi 22 câu chưa đạt đủ câu AI và thiếu M06; **chưa đo mạng 4G hay mạng trường học**. |
| **Giao diện bàn soạn PC (`phat-trien-ui-ban-soan`)** | `a689c30`, `5f28ed9`, `eb6f1b0`, `fdc1c4e`, `6f903dc`, `cd8e87a`, `ac21a99`, `c188836`, `26fc94d`, `c35168c` | Đã qua kiểm định trình duyệt Chrome Sáng/Tối PC cho `UI01` (đối chiếu 2 lời giải), `UI02` (bố cục trợ lý), `UI03` (gỡ Phòng thi, gom Chia sẻ vào Tệp, vá race kéo thước), `UI04` (điều hướng biên câu & Undo/Redo), `UI05` (mở đúng đoạn nguồn & cô lập quyền Đề A↔B), `UI06` (tiến trình sống SSE từng câu, nối lại `Last-Event-ID`, chip theo câu đang chọn), `UI07` (chọn nhiều nguồn theo nhóm, ghi chú TipTap, mở trích dẫn `[1]`/`[2]`) và `QA03-client` (lọc sạch bản HS). | Là kết quả kiểm tự động/QA đóng vai trên Chrome PC; còn đợt vá review PC (`Lỗi 5–8, 14–15`) và `UI08` (Studio) đang hoàn thiện trên nhánh UI. |

### 2. Ranh giới phân tách phần còn chờ người thật

Các hạng mục dưới đây **chưa được đóng** dù kiểm thử kỹ thuật đã xanh và tuyệt đối không suy diễn thành kết quả của người dùng thật:
- **`CT-01` (khảo sát 3 người dùng thật):** vẫn chờ bản ẩn danh hóa phiếu giáo viên Workshop (`GV-WS-01…`) do Thuận cung cấp và/hoặc phỏng vấn bổ sung ngoài Workshop.
- **`LOP01–LOP12` (học liệu 12 khối lớp):** phần chạy tự động chỉ mang nhãn `[Kiểm tự động / QA đóng vai]`, **chờ giáo viên thật thẩm định chuyên môn từng môn/lớp**.
- **`QA06` (trải nghiệm người dùng trên bản PC sau sửa):** bảng nhật ký người thử ở mục trên giữ nguyên trạng thái `Chưa chạy` cho tới khi có lượt quan sát giáo viên thật trên PC.
- **`BE03` (khóa phạm vi nguồn & trích dẫn):** giữ nguyên chủ sở hữu `cyan-cpu` trên `ai_sources.py`/`ai_contract.py`.
- **Vận hành máy chủ `ops/greennode`:** chỉ do chủ dự án `@ngocthuan1505` trực tiếp vận hành và diễn tập riêng.

## Cập nhật kiểm thử & đánh giá sau hợp nhất `main` (`06/12/2026`, `42fd668` — Bản thử 70)

Trên mốc `main` `42fd668` (đã hợp nhất `phat-trien-ai-backend`, `phat-trien-ui-ban-soan`, `UI-dong-nhat-giao-dien`, 25 vòng QA, `QA07` & tiêu đề xuất `f084230`, cùng đợt nâng cấp `BE07` / `BE03` / `textbook_library.py` / tinh giản UI/UX Progressive Disclosure 6 vùng):

### 1. Bằng chứng đã kiểm định trực tiếp trên `42fd668`

| Hạng mục / Gói kiểm chứng | Phân loại bằng chứng | Kết quả thực đo trực tiếp | Giới hạn & ranh giới trung thực |
|---|---|---|---|
| **Tối ưu giải mù song song & preset `BE07`** (`auto_create.py`, `agy_cli_model.py`, `test_be07_parallel_blind_solve.py`) | `[Hiện có / Đã chạy bằng Python]` + `[Mô phỏng deterministic]` | Chia lô giải mù `AUTO_BLIND_BATCH_MAX_SIZE = 5` dưới `Semaphore(AUTO_CREATE_MAX_CONCURRENCY = 4)` (`16 -> [4,4,4,4]`, `22 -> [5,5,4,4,4]`); chặn retry kép cùng họ khi lỗi `timeout`/`provider_timeout`/`call_budget`/`near_deadline`; dừng sớm `stopped_no_progress`; `resolve_agy_runtime_model` ánh xạ preset `fast` sang `gemini-4-hydrogen-low`. Đo mô phỏng deterministic (`asyncio.sleep(0.06)` mỗi câu): `2` câu `0,390 s`, `5` câu `0,638 s`, `22` câu `blindSolveSeconds` giảm từ **`1,315 s -> 0,497 s`** (`-62,2%`) và `elapsedSeconds` giảm từ **`1,924 s -> 1,012 s`** (`-47,4%`). | **Benchmark giả lập deterministic**, không phải tốc độ mạng/AI thật; **hiệu năng AI thật trên đề `22` câu kèm giải chéo `M06` ngoài thực địa vẫn chờ đo** khi đủ 2 kênh AI. |
| **Khóa trang `BE03` & quy tắc GDPT 2018** (`matrix_sources.py`, `ai_sources.py`, `ai_questions.py`, `test_be03_page_lock_and_curriculum.py`) | `[Fixture / Mock]` + `[Hiện có / Đã chạy bằng Python]` | `automatic_matrix_sources` giao chặt `assistantSourcePages` ∩ `selectedPages`; `workspace_page_sources` & `validate_evidence` từ chối trang ngoài vùng chọn / trích dẫn bịa; `classify_question_grounding` tách 3 mức `grounded_quote` / `catalog_outcome` / `generated`; `CURRICULUM_REDUCTION_RULES` chuẩn hóa `GDPT-2018` (`Thông tư 32/2018/TT-BGDĐT`, giữ ngoại lệ lớp 5 `"phân số phức tạp"`). | Ở mốc `42fd668` mới hoàn thiện phần khóa trang phía `main`; sau đó PR #57 (`6790a7a`) của `@cyan-cpu` đã được review, hợp nhất `--no-ff` (`997d61a` → `8851578`) và `BE03` chuyển **`Hoàn thành`** trên Sheet (xem mục Waves 1–3 bên dưới). |
| **Thư viện SGK local** (`textbook_library.py`, `local_workspace.py`, `test_textbook_library.py`) | `[Hiện có / Đã chạy bằng Python]` (PDF tổng hợp `%TEMP%`) | Đọc theo trang qua `POST /api/notebook/textbook`, chặn path traversal ngoài `/assets/textbooks/`, giới hạn tệp `50 MiB`, stream/trang PDF `8.000.000 B` (~`8 MB`), sách `1–3.000` trang, tối đa `100` trang & `200.000` ký tự/lần, `422` khi PDF mã hóa hoặc chưa có lớp chữ; `assets/textbook-catalog.json` rỗng sạch (`"books": []`). | Không kèm PDF bản quyền trong mã nguồn; giáo viên tự nạp sách hợp lệ tại máy. |
| **Kiểm định tĩnh & toàn bộ suite Python (`backend/`)** | `[Hiện có / Đã chạy bằng Python]` (`MACH_SECRETS_FILE` rỗng `%TEMP%`) | `ruff check .` (`0` lỗi), `ruff format --check .` (`219` tệp đạt), `ty check src` (`All checks passed!`). Toàn bộ pytest đạt **`1575 passed, 1 failed (504 timeout lúc chạy song song xuất 64 PDF), 5 skipped`** và chạy tách riêng `tests/test_check_routes.py` đạt **`40 passed, 1 skipped` (`31,41 s`)** → tổng **`1576` ca đạt** (`5` ca skip `--smoke-ollama-model`). Chạy với `PATH` tước `node`/`npm` trên `14` tệp lõi + `BE07`/`BE03`/`textbook`/`BE12–14` đạt **`226 passed`** (`321,95 s`). | `5` ca skip yêu cầu `--smoke-ollama-model` chạy với Ollama thật. |
| **Tinh giản UI/UX 6 vùng, JS, Học liệu Lớp 1–12 & Bản thử 70** | `[Kiểm tự động / QA đóng vai]` | `scripts/check-team.mjs` (`Team plan OK`); bất biến CSS `!important` lõi giữ `12` (`tokens=0, layout=7, paper=5`) và `teaching-matrix.js` giảm `41 -> 0`; `29` tệp JS unit test chạy trực tiếp đạt **`253/253 passed`** (trọn bộ `84` tệp / `516/516` và `12/12` script browser được ghi nhận tại biên bản đóng gói Bản thử 70 trong [THUC_HANH.md](../context/THUC_HANH.md)); `scripts/kiem-hoc-lieu-lop-1-12.py --pdf-mode all` đạt **`12/12` lớp, `164` môn, `64` DOCX/PDF, `0` rò đáp án**; `SoanDeThi-UngVien-70.zip` (`307` tệp / `308` mục ZIP, `3.676.710 B`, SHA-256 `46cb1a39d9ac32db2cb6fa5bc758aefb4d7dc0167d17596511218787d363e748`, `0` tệp cấm). | Đã được nối tiếp bởi Waves 1–3 lên `main` (`8851578`, Bản thử 71–74); quan sát người dùng thật vẫn mở. |

### 2. Các cổng mở ở mốc `42fd668` và cập nhật hợp nhất Waves 1–3 (`main` `8851578`)

- Mốc `42fd668` giữ nguyên mở `CT06-GV`/`CT-01` (`0` phỏng vấn ngoài Workshop), đo live AI `BE07` và vận hành GreenNode (`@ngocthuan1505`); riêng phần review và đồng bộ `BE03` đã hoàn tất ở Wave 3 (`8851578`).

## Cập nhật kiểm thử & đánh giá Waves 1–3 trên `main` (`06/12/2026`, `8851578` — Bản thử 71–74)

### 1. Bằng chứng đã kiểm định qua 3 đợt Waves 1–3 (`[Hiện có / Đã chạy bằng Python]` + `[Kiểm tự động / CI Linux]`)

| Đợt / Commit `main` | CI GitHub Actions Ubuntu `24.04` (cả 2 job `python` & `Legacy UI baseline and team plan`) | Thay đổi kỹ thuật & số đo kiểm chứng thực tế | Gói phát hành đã kiểm chứng (`0` tệp cấm) |
|---|---|---|---|
| **Wave 1 (`1b342ae` sau `cb73440`)** | Run [`47649427554`](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/47649427554) · **Xanh 100%** | Vá 5 lỗi Ubuntu `390×844` (`assets/layout.css`, `assets/command-palette.js`, giữ nguyên placeholder `Ctrl+K`/`Ctrl+H`/`qbank` & `0` `!important` mới); thêm `canonicalJsonEqual` (`storage.js`, `tests/storage.test.mjs`) triệt race `409` lúc reload; cụm `7` tệp khóa lỗi Ubuntu (`qa-round11/10/12/19/21/4`, `storage`) đạt **`45/45 passed` (`66,87s`)**; `13/13` script browser đạt (`0` lỗi `409`). | `SoanDeThi-UngVien-71.zip`: `307` tệp / `308` entry, `3.677.498 B`, SHA-256 `5864e54e3315707ed05c97f19040737a62e8c5d58b466ec3d1b9df4772f28783`. |
| **Wave 2 (`5c80a47` / `8df5f24`)** | Run [`47652209085`](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/47652209085) · **Xanh 100%** | Cách ly AI slot `/api/assistant/solution` & `/api/notebook/discover` (`team_workspace.py`, [test_wave2_team_isolation.py](../../backend/tests/test_wave2_team_isolation.py)); Hóa học `\ce{...}` & `array`/`rcases` sang OMML Word (`exam_spec_export.py`, [test_wave2_chem_cases_omml.py](../../backend/tests/test_wave2_chem_cases_omml.py)); a11y modal 2 lớp `#dialog`/`#dialog-layer2` (`index.html`, `app.js`, [tests/wave2-dialog-layer2-a11y.test.mjs](../../tests/wave2-dialog-layer2-a11y.test.mjs)). `ruff`/`ty` 0 lỗi, `11` tệp Python Wave 2 đạt **`158 passed, 1 warning in 35.58s`**, lô `12` tệp Node/Chrome **`68 passed, 0 failed`**, cụm `7` tệp hồi quy **`65 passed, 0 failed`**, `ui08` & `ui05` PASS. | `SoanDeThi-UngVien-72.zip`: `307` tệp / `308` entry, `3.681.403 B`, SHA-256 `fed65159c49718330b88aae45b251b0e436c7f30ea8e7e62575b1dbfb6124a0d`. |
| **Wave 3 & đồng bộ `BE03` (`59a72e7` → `8851578`)** | Run [`47656593266`](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/47656593266) · **Xanh 100%** | Review & hợp nhất `--no-ff` PR #57 `BE03` (`6790a7a` → `997d61a` → `4f83d95`), đọc OMML Word `word_math_read.py` ([test_wave3_word_math_read.py](../../backend/tests/test_wave3_word_math_read.py) `26` test), và đồng bộ `has_citable_sources()` (`cd22df9` → `8851578`) cho `/check`, `/generate`, `/patch` + lọc `evidence` mục lục (`workspace_check.py`, [BE03_NGHIEM_THU.md](../../backend/BE03_NGHIEM_THU.md)). Trên `8851578`: `ruff check .` (`0`), `ruff format --check .` (`224` tệp), `ty check src` (`All checks passed!`), toàn bộ **`pytest -rs -q`** đạt **`1639 passed, 5 skipped, 1 warning, 3 subtests passed in 317.05s`** (`5` ca skip `--smoke-ollama-model`); `scripts/kiem-hoc-lieu-lop-1-12.py --pdf-mode all` đạt `12/12` lớp, `164` môn (`64` có nguồn, `61` thiếu nguồn, `39` ngoài phạm vi), `64` DOCX & `64` PDF, `0` rò đáp án. `BE03` trên Sheet `TaskCT-Soandethi` chuyển **`Hoàn thành`** (`ROW 10`, giữ `D10=cyan-cpu`, `E10=@ngocthuan1505`). | `SoanDeThi-UngVien-73.zip`: `307` tệp / `308` entry, `3.684.291 B`, SHA-256 `83ab4568200e506ee1196ac54b88d5c4f34d847d24f20a72f4b59839a1a04ed5`.<br>`SoanDeThi-UngVien-74.zip`: `307` tệp / `308` entry, `3.685.103 B`, SHA-256 `78f390d5c30dfa7d7469a90417ab8f799d42f861e7e26dd64add4e596d232863`, giải nén `%TEMP%` với `uvicorn` trả HTTP `200` trên `/api/status`. |

### 2. Các cổng mở bắt buộc giữ trung thực tại `06/12/2026` (`main` `8851578`)

- **`CT06-GV` / `CT-01`:** hiện giữ nguyên **`0` phỏng vấn giáo viên thật ngoài Workshop**; bảng `Nhật ký dữ liệu mẫu` / `GV-PC-01..03` tiếp tục giữ `Chưa chạy` tới khi có khảo sát và quan sát trực tiếp tối thiểu `3` giáo viên thật (cùng bản ẩn danh `GV-WS-01…` do Thuận trích từ Workshop).
- **`BE07`:** các số đo song song `1,315 s -> 0,497 s` (`1,924 s -> 1,012 s`) là **mô phỏng deterministic**; kết quả sinh đề `22` câu bằng AI thật có giải chéo `M06` trên mạng trường học / 4G vẫn chờ đo thực tế.
- **Thẩm định sư phạm thực địa:** `BE03` đã hoàn thành kỹ thuật & review nhóm trên code và Sheet (`Hoàn thành`), nhưng việc thẩm định sư phạm `LOP01–LOP12` và bổ sung quy tắc chương trình ngoài Toán 12 vẫn chờ giáo viên thật.
- **Các task `Chờ review` & GreenNode:** các task `Chờ review` của `@fiiwk21` trên Sheet và vận hành máy chủ `ops/greennode` do riêng `@ngocthuan1505` (BE-1) đảm nhận.
