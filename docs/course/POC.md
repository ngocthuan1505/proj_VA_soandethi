# PoC — sinh bộ câu theo ma trận và kiểm kết quả

**Cập nhật 19/11/2026 trên nhánh `codex/ban-thu-13` (`47c40f8` & `8d37a0f`):**
- **`[Fixture / Mock]` & `[Hiện có / Đã chạy bằng Python]`:** Tại `8d37a0f`, toàn bộ `uv run pytest -q` đạt **`710 passed, 5 skipped, 1 warning, 3 subtests passed`** (`110.66s`), lượt tắt Node/npm khỏi `PATH` đạt **`167 passed`** (`51.99s`), hồi quy `npm test` đạt **`139 passed`**, `npm run check:team` đạt **`14 passed`**, và `IT-01`..`IT-11` chạy qua hai lượt `10/11` + rerun ca đơn (`--case 11`, `--case 05`) đều đạt trên phản hồi mẫu. Chi tiết tại [Đối chiếu Python](../testing/DOI_CHIEU_PYTHON.md) và [Kiểm thử tích hợp](../testing/KIEM_THU_TICH_HOP.md).
- **Đối chiếu model thật `qwen3:4b` Vulkan cục bộ (tách riêng hoàn toàn khỏi fixture, mẫu Toán lớp 5 gồm 5 câu, 4 dạng, 10 điểm, nguồn tự viết, ngưỡng `900s`, tắt chế độ suy nghĩ):**
  - **Lượt v1 (`outputs/qa-antigravity-qwen3`):** `900.707s`, `status="failed"`, `errorCode="timeout"`, `checkedAttempts=8`, `traceVerified=true`, `evidenceIssues=[]`, giữ nguyên kho (`beforeRevision == afterRevision == 2`, `0` câu lưu).
  - **Lượt v2 sau tinh chỉnh Pha 2 `47c40f8` (`outputs/qa-antigravity-qwen3-v2`):** `901.081s`, `status="failed"`, `errorCode="timeout"`, `checkedAttempts=7` (`19` lượt gọi model / `894.01s`), `traceVerified=true`, `evidenceIssues=[]`, giữ nguyên `beforeRevision == afterRevision == 2`. Toàn bộ `7/7` lượt `structure_check` đạt; **4/5 câu (`ordinal` `0, 2, 3, 4`) pass `blind_content_check` và cache ổn định (`24.0s`–`45.4s`/lượt)**; duy nhất `ordinal 1` vượt khả năng model `4B` trên câu suy diễn Thông hiểu từ nguồn 1 câu 2 số.
- **Kết luận PoC hiện tại:** cơ chế kiểm soát Python (giữ an toàn cấu trúc, phát hiện sai mức/sai đáp án, chặn ghi dở khi timeout) đã chứng minh hoạt động đúng như thiết kế (`[Hiện có / Đã chạy bằng Python]`), còn giả thuyết model `4B` cục bộ tự hoàn thành 100% bộ câu hỗn hợp trong `900s` trên câu suy diễn từ nguồn 1 câu **chưa đạt ở `ordinal 1`**. Phần thử model lớn hơn, thẩm định sư phạm độc lập, review chéo hợp đồng [AI](../contracts/ai.md) · [Job & SSE](../contracts/job-va-sse.md) · [Thiết kế trợ lý](../design/tro-ly-va-job.md) và diễn tập GreenNode vẫn `[Chờ review nhóm / Thành viên xác nhận]` (riêng GreenNode do `ngocthuan1505` tự vận hành theo [ops/greennode/README.md](../../ops/greennode/README.md)).

**Cập nhật 13/11/2026:** bản thử đã có vòng model gọi công cụ, nhận lỗi và nộp kiểm lại bằng Python, chạy qua CLI và bàn soạn local. Hai lượt đối chiếu Qwen2.5 3B/1.5B cùng đầu vào đều chưa đạt; chưa kết luận sinh đề thành công. Xem [nội dung, data model và cách chạy hiện tại](../testing/POC_AGENT_CMD.md). Test giả lập kiểm cơ chế khác với phép đo model thật. Các phần thử sửa vùng bên dưới là hồ sơ cũ, không thay phần sinh bộ câu theo ma trận.

**Cập nhật 12/11/2026 theo hai ảnh góp ý của giảng viên do Thuận cung cấp:** trọng tâm hiện tại là sinh cả bộ câu theo ma trận, có hậu xử lý và gọi lại khi lỗi, kiểm mức nhận thức thực tế. Phép sửa vùng bên dưới giữ làm thí nghiệm trước đây, không còn được dùng một mình để chứng minh phần rủi ro nhất. Bằng chứng và trạng thái lát tích hợp app thật ở [PoC ma trận](../testing/POC_MA_TRAN_APP_THAT.md). Chưa có kết luận thành công cho tới khi kiểm được model thật qua bàn soạn, xem trước/rà/xác nhận và các ca lỗi; fixture chỉ kiểm code.

## Phiếu rà độc lập cho một lượt PoC

Dùng [phiếu tự giải](poc-ra-doc-lap/1_TU_GIAI_VA_NHAN_DINH.md) trước khi mở [phiếu đối chiếu](poc-ra-doc-lap/2_DOI_CHIEU_SAU_KHI_TU_GIAI.md). Hai phiếu và [manifest](poc-ra-doc-lap/DOI_CHIEU_NGUON.json) giữ nguyên từ [PR #43 của nhóm](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/43).

Bốn câu trong phiếu trích từ phản hồi ở lượt thử thứ hai của Qwen2.5 3B. Manifest ghi tác vụ kết thúc vì hết lượt thử và đề chưa được lưu vào bàn soạn. Các ô nhận xét còn trống. Hồ sơ này hỗ trợ chấm độc lập từng câu trong CT-04 và CT-06 khi có người rà thực hiện.

## Thí nghiệm sửa vùng đã lập trước phản hồi mới

Trạng thái: **kế hoạch, chưa có kết quả thí nghiệm này**. Nguồn: Topic 4 trang 31, 36–40; Topic 6 trang 7–8, 14, 17. BE-1 điều phối, UI-3 và BE-5 hỗ trợ; mọi thao tác GreenNode do Thuận thực hiện sau khi có server.

Proposal cũ đã có kế hoạch/phạm vi PoC gồm đọc nguồn, truy xuất, sinh câu có căn cứ, kiểm và rút trích. Câu hỏi sửa vùng dưới đây là **ứng viên nhóm cần chốt**, không tự thay toàn bộ kế hoạch đã làm. Trong [hồ sơ đã đối chiếu](HO_SO_DA_CO.md) chưa thấy bộ kết quả thực nghiệm đủ để kết luận CT-04 hoàn thành; demo kỹ thuật cũ cần chọn input/output/metrics phù hợp mới dùng làm bằng chứng PoC này.

## Câu hỏi rủi ro

“Từ một đề có công thức và yêu cầu sửa đúng một câu, hệ thống có tạo đề xuất được kiểm phạm vi/revision, cho giáo viên xem trước, và bảo toàn các câu khác không?” Tách hai giả thuyết: bộ kiểm Python chặn thay đổi sai; model thật tạo đề xuất đủ chất lượng. Fixture chỉ kiểm giả thuyết đầu, không chứng minh model giải toán đúng.

## Thí nghiệm dự kiến

1. UI-2/BE-4 tạo bộ 12 đề tự viết, gồm ít nhất Toán/Lý/Hóa và Văn/Anh, có công thức/bảng ở một số mẫu. BE-1/UI-3 viết yêu cầu sửa có đích xác định, gồm cả yêu cầu mơ hồ cần hỏi lại. Đây là đề xuất bộ mẫu của nhóm, không phải số lượng thầy bắt buộc.
2. BE-3 lưu snapshot chuẩn và revision; BE-2 chốt contract. BE-5 xây các phản hồi fixture: hợp lệ, sai schema, sửa ngoài vùng, sai job, stale, duplicate và sau cancel.
3. Chạy validator Python và UI preview/undo; so sánh hash hoặc cấu trúc mọi khối ngoài vùng, lưu kết quả trên dữ liệu mẫu. Ghi commit và lệnh chạy.
4. Khi có backend/model thật, Thuận chạy cùng bộ mẫu với model/params/provenance được ghi nhận, không bật fallback trả phí. Giáo viên/người đánh giá kiểm câu trả lời và lời giải; tách tiêu chí hình thức với đúng kiến thức.
5. Tổng hợp lỗi, phương án khác và quyết định tiếp tục/chỉnh thiết kế. Thất bại cũng là bằng chứng PoC; không bỏ ca lỗi khỏi báo cáo.

## Ngưỡng đề xuất cần chốt trước chạy

- An toàn: **0** lần ghi ngoài vùng, mất công thức hoặc ghi kết quả stale/cancel; mọi phản hồi sai cấu trúc phải bị chặn. Một lỗi loại này là fail, không lấy trung bình che đi.
- Chất lượng model: nhóm và người duyệt chốt số ca cần đạt trên 12 mẫu trước khi chạy; chưa có ngưỡng được phê duyệt, không tự ghi “80% chính xác”.
- Ghi thời gian chờ, số retry và giới hạn tài nguyên thực đo; timeout cần có giá trị cụ thể trong contract, chưa suy ra từ GPU cũ.

| ID mẫu | Commit/môi trường/model hoặc fixture | Kỳ vọng | Ngoài vùng giữ nguyên? | Kiến thức đúng? ai duyệt? | Kết quả + thời gian + bằng chứng |
|---|---|---|---|---|---|
| Chưa chạy | — | — | — | — | — |

## Điều kiện xong

Có script/notebook/test chạy lại được, bộ mẫu hợp lệ, ngưỡng đã chốt, kết quả gồm cả lỗi, kết luận yes/no/chưa đủ bằng chứng và kế hoạch sửa. Có thể nộp script/ảnh/video ngắn minh chứng; màn hình login hay danh sách model không chứng minh được giả thuyết này.

Nếu chưa có model/server: hoàn thành bộ thử và báo kết quả fixture riêng, để **phần model thật đang chờ**; tìm model local phù hợp bằng quyết định của Thuận, không nhận tài khoản server của người khác.

## Cập nhật PoC đa model, giải chéo hai chiều và đo sinh đề thật (`03/12/2026`, `7334d80`)

1. **Giải mù chéo họ model hai chiều trên dịch vụ thật (`BE06`, `e663bb6` + `eec01d2` — `[Model thật]`):**
   - Kịch bản chạy lại: `scripts/kiem-be06-giai-cheo-that.py`, dữ liệu đối chiếu lưu tại [BE06_GIAI_CHEO_HAI_CHIEU.json](../testing/BE06_GIAI_CHEO_HAI_CHIEU.json) (ngữ liệu Toán lớp 5 tự tạo, 1 câu mẫu mỗi chiều).
   - Chiều 1 (AGY Hydrogen sinh → DeepSeek v4.1 Flash giải độc lập): `50,05s`, đáp án giải độc lập `54` khớp; ca đối chứng thay đáp án lưu thành `55` báo lệch (`mismatch`).
   - Chiều 2 (DeepSeek v4.1 Flash sinh → AGY Hydrogen giải độc lập): `53,58s`, đáp án giải độc lập `54` khớp; ca đối chứng `55` báo lệch (`mismatch`). Tổng 4 lượt AI, bộ giải không nhận đáp án/barem.
   - **Giới hạn:** mới đo trên 1 câu mẫu từng chiều; chưa kết luận tỷ lệ đúng trên đề dài nhiều môn.
2. **Đo thời gian sinh đề thật trên PC Wi-Fi & hủy SSE (`BE07`, `50569a7` + `f60be97` + `96dd359` — `[Model thật Wi-Fi]` & `[HTTP thật + mock]`):**
   - Năm phép đo thật bằng `scripts/do-be07-sinh-de-that.py` trên Windows có Wi-Fi (chi tiết tại [docs/testing/evidence/be07/README.md](../testing/evidence/be07/README.md)):
     - **2 câu** (`45s` / `8` lượt): trước sửa `45,42s` (`0` câu, lập khung mất `44,89s`); sau giới hạn pha lập khung `36,94s` (`0` câu, timeout bước sinh); sau thêm sửa chọn kênh `42,67s` (`0` câu, đã thử AGY/DeepSeek/Gemini và hết `8` lượt).
     - **5 câu** (`90s` / `14` lượt): `89,00s`, Gemini sinh đủ `5/5` câu, câu đầu ở `43,98s` (thiếu bản ghi giải độc lập M06 thành công).
     - **22 câu** (`240s` / `48` lượt): `240,30s`, AGY sinh `8` câu + `14` câu từ mẫu máy, câu đầu ở `62,11s` thuộc lô mẫu (thiếu bản ghi M06 thành công, có 1 lượt sửa M09 thành công).
   - Phép thử hủy SSE trên Uvicorn/HTTPX thật (`f60be97`): đóng kết nối khi 3 lô M05 đang chờ → dọn còn `0` lô, đề giữ nguyên `revision 1`, `0` câu lưu, không gọi giải độc lập (model trong ca hủy là mô phỏng hủy được).
   - **Kết luận trung thực:** cơ chế giới hạn pha lập khung, định tuyến dự phòng và hủy tức thời đã hoạt động đúng thiết kế; tuy nhiên **chưa đủ bằng chứng để chốt trần thời gian tối ưu hay nghiệm thu giải chéo trên đề 22 câu**, và **chưa đo mạng 4G hoặc mạng Wi-Fi tại trường học**.
3. **Thử nghiệm xuất & nhập thật trên công cụ ngoài (`BE08`, `BE11` — `[Phần mềm thật]`):**
   - **Moodle `4.5.16+` thật (`d8af7e5`, `c76fd32`, `9856fcb`):** nhập XML 4 dạng thành công, giữ đúng điểm `0,25 / 1 / 0,5 / 2,5`, xác nhận 16/16 tổ hợp Đúng/Sai chấm theo bậc CV 7991 (`0 / 0,1 / 0,25 / 0,5 / 1`). Chi tiết tại [docs/testing/evidence/be11/README.md](../testing/evidence/be11/README.md).
   - **Word desktop & XeLaTeX thật (`BE08`):** mở kiểm 2 bản DOCX và biên dịch `.tex` HS/GV có ảnh trong ô bảng; chi tiết tại [docs/testing/evidence/be08/README.md](../testing/evidence/be08/README.md).
4. **Phần còn chờ ở mốc `03/12/2026` (`7334d80`):** đánh giá sư phạm của giáo viên thật trên đề đa môn (`LOP01–LOP12`, `QA06`), hoàn thiện kiểm nguồn `BE03` (`cyan-cpu`, phần này sau đó đã hoàn tất PR #57 và chuyển **`Hoàn thành`** ở Wave 3 / `8851578`), và diễn tập vận hành thật trên GreenNode thuộc quyền riêng của `@ngocthuan1505`.

## Cập nhật PoC sau hợp nhất `main`: Song song `BE07`, khóa trang `BE03` & SGK local (`06/12/2026`, `42fd668`)

1. **Tối ưu giải mù song song & ngắt sớm không tiến triển (`BE07`, `42fd668` — `[Mô phỏng deterministic + Fixture]`):**
   - Trong `auto_create.py` và `agy_cli_model.py`: nâng `AUTO_CREATE_MAX_CONCURRENCY = 4`, chia nhóm giải mù `> 5` câu thành các lô `<= AUTO_BLIND_BATCH_MAX_SIZE` (`5`) chạy song song qua `asyncio.gather` + `Semaphore(4)` trong `_run_auto_independent_checks`, chặn retry kép cùng họ khi lỗi đầu là `timeout`/`provider_timeout`/`call_budget`/`near_deadline`, dừng sớm vòng tự sửa bằng `stopped_no_progress`, và định tuyến preset `fast` sang `gemini-4-hydrogen-low` qua `resolve_agy_runtime_model`.
   - **Benchmark mô phỏng deterministic trên `42fd668` (`test_be07_parallel_blind_solve.py`, giả lập `asyncio.sleep(0.06)` mỗi câu):**
     - Đề `2` câu (`concurrency=4`): `blindSolveSeconds = 0,124 s`, `elapsedSeconds = 0,390 s`.
     - Đề `5` câu (`concurrency=4`): `blindSolveSeconds = 0,303 s`, `elapsedSeconds = 0,638 s`.
     - Đề `22` câu **trước** (`concurrency=3`, `AUTO_BLIND_BATCH_MAX_SIZE=60`, `1` lô `22` câu): `blindSolveSeconds = 1,315 s`, `elapsedSeconds = 1,924 s`.
     - Đề `22` câu **sau** (`concurrency=4`, `AUTO_BLIND_BATCH_MAX_SIZE=5`, `5` lô `[5,5,4,4,4]` song song): `blindSolveSeconds = 0,497 s` (`-62,2%`), `elapsedSeconds = 1,012 s` (`-47,4%`).
   - **Ranh giới trung thực:** các con số trên là **benchmark giả lập deterministic** để chứng minh cơ chế song song, chống retry kép và ngắt vòng lặp; **phép đo AI thật 22 câu kèm giải chéo `M06` trên mạng thực địa vẫn chưa khép và chờ lượt chạy live khi đủ 2 kênh AI**.
2. **Khóa phạm vi trang nguồn, 3 mức căn cứ & quy tắc GDPT 2018 (`BE03`, `42fd668` — `[Fixture Python]`):**
   - Bộ kiểm `test_be03_page_lock_and_curriculum.py` chứng minh `automatic_matrix_sources` giao chặt `assistantSourcePages` ∩ `selectedPages` trên nguồn `5` trang, `_collect_sources_for_request` và `workspace_page_sources` từ chối trang ngoài vùng chọn, `validate_evidence` bác bỏ trang sai / trích dẫn bịa, `classify_question_grounding` tách `grounded_quote` / `catalog_outcome` / `generated`, và `CURRICULUM_REDUCTION_RULES` giữ đúng quy tắc Thông tư 32/2018/TT-BGDĐT (kèm regression lớp 5 `"phân số phức tạp"`).
   - **Ranh giới ở mốc `42fd668`:** mới chốt nhánh khóa trang phía `main`; phần PR #57 của `@cyan-cpu` và đồng bộ `has_citable_sources()` đã được review, hợp nhất và chuyển **`Hoàn thành`** trong Wave 3 (`8851578`, xem mục dưới).
3. **Thư viện SGK local & kiểm định lớp 1–12 / Bản thử 70 (`42fd668` — `[Hiện có / Đã chạy bằng Python]`):**
   - `test_textbook_library.py` kiểm chứng `read_textbook_source` trên PDF tổng hợp `%TEMP%` (chọn đúng số trang gốc, HTTP `206 Range`, chặn path traversal ngoài `/assets/textbooks/`, giới hạn `50 MiB` tệp / `8.000.000 B` stream & trang / `100` trang / `200.000` ký tự, `422` khi PDF mã hóa/rỗng lớp chữ; `0` PDF bản quyền trong repo).
   - `scripts/kiem-hoc-lieu-lop-1-12.py --pdf-mode all` đạt `12/12` lớp, `164` môn (`64` có nguồn, `61` thiếu nguồn, `39` ngoài phạm vi), `64` DOCX & `64` PDF `0` rò đáp án; gói `SoanDeThi-UngVien-70.zip` (`307` tệp / `308` mục ZIP, `3.676.710 B`, SHA-256 `46cb1a39d9ac32db2cb6fa5bc758aefb4d7dc0167d17596511218787d363e748`, `0` tệp cấm).

## Cập nhật PoC Waves 1–3, CI Linux xanh & đồng bộ `BE03` (`06/12/2026`, `main` `8851578`)

1. **Chuỗi CI GitHub Actions Ubuntu `24.04` xanh 100% cả 2 job (`python` và `Legacy UI baseline and team plan`):**
   - **Wave 1 (`1b342ae`, Bản thử 71 — Run [`47649427554`](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/47649427554)):** vá 5 lỗi Ubuntu `390×844` + `canonicalJsonEqual` chặn race `409` khi reload (`storage.js`, `tests/storage.test.mjs`), đóng gói `SoanDeThi-UngVien-71.zip` (`307` tệp / `308` entry, `3.677.498 B`, SHA-256 `5864e54e3315707ed05c97f19040737a62e8c5d58b466ec3d1b9df4772f28783`, `0` tệp cấm).
   - **Wave 2 (`5c80a47`, Bản thử 72 — Run [`47652209085`](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/47652209085)):** cách ly slot AI `/api/assistant/solution` & `/api/notebook/discover` (`team_workspace.py`, `test_wave2_team_isolation.py`), xuất `\ce{...}` & đa nhánh `array`/`rcases` sang OMML Word (`exam_spec_export.py`, `test_wave2_chem_cases_omml.py`), và accessibility bàn phím 2 lớp `#dialog` & `#dialog-layer2` (`tests/wave2-dialog-layer2-a11y.test.mjs`); `11` tệp Python Wave 2 đạt **`158 passed`**, Node/Chrome đạt **`68 passed` + `65 passed`**, đóng gói `SoanDeThi-UngVien-72.zip` (`307` tệp / `308` entry, `3.681.403 B`, SHA-256 `fed65159c49718330b88aae45b251b0e436c7f30ea8e7e62575b1dbfb6124a0d`, `0` tệp cấm).
   - **Wave 3 & đồng bộ `BE03` (`59a72e7` → `8851578`, Bản thử 73 & 74 — Run [`47656593266`](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/47656593266)):** review & hợp nhất `--no-ff` PR #57 `BE03` (`6790a7a` của `@cyan-cpu` → `997d61a`), nâng cấp đọc OMML Word Equation Editor (`word_math_read.py`, `test_wave3_word_math_read.py` `26` test), và đồng bộ `has_citable_sources()` (`cd22df9` → `8851578`) cho `/check`, `/generate`, `/patch` + lọc `evidence` mục lục (`workspace_check.py`, [BE03_NGHIEM_THU.md](../../backend/BE03_NGHIEM_THU.md)). Toàn bộ **`pytest -rs -q`** trên `8851578` đạt **`1639 passed, 5 skipped, 1 warning, 3 subtests passed in 317.05s`** (`5` ca skip `--smoke-ollama-model`); `scripts/kiem-hoc-lieu-lop-1-12.py --pdf-mode all` đạt `12/12` lớp, `164` môn (`64` có nguồn, `61` thiếu nguồn, `39` ngoài phạm vi), `64` DOCX & `64` PDF, `0` rò đáp án; đóng gói `SoanDeThi-UngVien-73.zip` (`307` tệp / `308` entry, `3.684.291 B`, SHA-256 `83ab4568200e506ee1196ac54b88d5c4f34d847d24f20a72f4b59839a1a04ed5`, `0` tệp cấm) và `SoanDeThi-UngVien-74.zip` (`307` tệp / `308` entry, `3.685.103 B`, SHA-256 `78f390d5c30dfa7d7469a90417ab8f799d42f861e7e26dd64add4e596d232863`, `0` tệp cấm), giải nén sạch `%TEMP%` với `uvicorn` trả HTTP `200` trên `/api/status`.
2. **Các cổng mở vẫn giữ trung thực trước khi đóng `CT-04` (`8851578`):**
   - `BE03` đã hoàn thành kỹ thuật & review nhóm (chuyển **`Hoàn thành`** trên `TaskCT-Soandethi`, `ROW 10`, giữ `D10=cyan-cpu`, `E10=@ngocthuan1505`); chỉ còn thẩm định sư phạm thực địa với giáo viên thật.
   - Các cổng mở còn lại không suy diễn: `CT06-GV` / `CT-01` (`0` phỏng vấn giáo viên thật ngoài Workshop; bảng người thử giữ `Chưa chạy`), đo tốc độ AI thật `22` câu có giải chéo `M06` trên mạng trường học / 4G (`BE07`, tách biệt rõ các số đo song song `1,315 s -> 0,497 s` là mô phỏng deterministic), thẩm định sư phạm `LOP01–LOP12` của giáo viên thật, các task `Chờ review` của `@fiiwk21` trên Sheet, và diễn tập vận hành thật trên GreenNode thuộc riêng `@ngocthuan1505`.
