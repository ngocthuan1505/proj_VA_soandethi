# Thuật toán kiểm và áp dụng đề xuất sửa — thiết kế cần review

Nguồn: Topic 5 trang 8, 18–23, 26–35, 43. BE-2 + BE-5 điều phối, BE-1/3 review. Giả mã dưới ghi thiết kế ban đầu. Mục đối chiếu cuối trang dẫn các nhánh đã chạy trên FastAPI.

Nhóm đã có giả mã `ISourceReader` và pre/postconditions/invariants của `ProposeReplaceQuestion`/`ConfirmProposal` trong Abstraction. Kế thừa chúng theo [hồ sơ đã có](HO_SO_DA_CO.md), rồi bổ sung thuật toán nghiệp vụ, trace và test vào Python. Không ghi nhận giả mã Interface là đã nghiệm thu toàn bộ CT-05.

## Hợp đồng đề xuất

Input: user đã xác thực, đề hiện tại, job có owner/revision gốc, phạm vi câu/khối cho phép, đề xuất có giới hạn kích thước. Output: preview hợp lệ, hoặc lỗi có mã rõ; chỉ ghi khi người dùng xác nhận, có kiểm lại revision và transaction. DTO/tên lỗi thật chốt trong [CONTRACTS](CONTRACTS.md).

```text
KIEM_DE_XUAT(user, exam, job, proposal, limits)
  nếu không có quyền đọc/sửa exam hoặc job không thuộc user: từ chối
  nếu job bị hủy/hết hạn hoặc proposal không khớp job: từ chối
  nếu revision hiện tại khác revision gốc: trả xung đột, không ghi
  nếu proposal quá giới hạn hoặc sai schema: trả lỗi, không ghi
  kiểm tất cả ID đích tồn tại và nằm trong phạm vi cho phép
  áp thử vào bản sao; kiểm richDoc/công thức/tổng điểm theo contract
  so sánh phần ngoài phạm vi với bản gốc
  nếu có thay đổi ngoài phạm vi: từ chối
  trả preview cùng revision gốc, chưa ghi exam

XAC_NHAN(user, preview)
  mở transaction; đọc lại quyền và revision hiện tại
  nếu không còn hợp lệ hoặc job đã hủy: rollback và trả lỗi
  ghi phiên bản mới và thông tin nguồn theo hợp đồng; commit
```

AI sinh proposal là bước có thể sai và timeout; không để model quyết định quyền ghi. Tất cả vòng lặp chỉ duyệt input đã giới hạn; retry model có số lần/timeout hữu hạn trong contract. Không dùng lặp vô hạn “đến khi kết quả đúng”.

## Dry run thiết kế — chưa phải log test chạy

| Ca | Input khác biệt | Nhánh dự kiến | DB được đổi? |
|---|---|---|---|
| A | Revision 4, sửa Q2, owner đúng | Preview → consent → kiểm lại revision 4 | Chỉ sau consent; Q1/Q3 giữ nguyên |
| B | Đề lên revision 5 trong lúc chờ | Xung đột version | Không |
| C | Proposal sửa cả Q3 dù chỉ cho Q2 | Ngoài phạm vi | Không |
| D | Cancel trước kết quả tới | Job bị hủy | Không |
| E | Hai lần xác nhận cùng preview | Theo idempotency/revision đã chốt | Không tạo hai phiên bản ngoài ý muốn |

BE-5 chuyển các dòng thành pytest và contract/UI test; ghi kết quả thật vào [bằng chứng](../reports/README.md). Không gọi bảng dự kiến này là test đã pass.

## Phân tích và tối ưu cần chứng minh

Nếu dựng map ID một lần và duyệt nội dung một lần, phần kiểm định hướng O(n + m) với n là kích thước đề và m là proposal; độ phức tạp chính xác còn tùy biểu diễn richDoc và phép so sánh. Giữ/so sánh bản sao có chi phí bộ nhớ theo n. Đây là phân tích thiết kế, chưa có benchmark. Đo trên fixture đề ngắn/dài; ghi giới hạn input và thời gian/memory thật trước tối ưu. Không bỏ validation hay transaction để đổi lấy tốc độ.

Flowchart thực tế và trace theo implementation là đầu ra CT-05; PR phải chỉ được nhánh lỗi nào đã kiểm và khác pseudocode ở đâu.

## Đối chiếu triển khai Python trên ứng viên 16

Commit `8eba276` có hai đường sửa. [Sửa vùng trong bàn soạn](../../backend/src/mach_backend/poc_scoped_patch.py) kiểm đồng ý dùng AI, revision đề và ID, phiên bản, vị trí UTF-16 của vùng. Sau khi kiểm đề xuất và rà lời giải, server kiểm lại snapshot và tạo bản xem trước. Một giao dịch SQLite khi xác nhận kiểm hash snapshot rồi ghi câu, phiên bản, lịch sử hoàn tác và biên nhận. Gửi lại cùng mã xác nhận trả cùng biên nhận. [Luồng lời giải có Job/SSE](../../backend/src/mach_backend/patch_confirmation.py) còn kiểm lại owner và phiên bản nguồn cùng hợp đồng trạng thái job.

| Nhánh | Điều kiện trước | Kết quả quan sát | Ca kiểm |
| --- | --- | --- | --- |
| Xem trước rồi xác nhận | Đề và phạm vi trùng bản đã đọc | Xem trước giữ đề nguyên. Xác nhận lần hai dùng cùng biên nhận. | `test_edit_is_preview_only_and_review_is_blind`, `test_scoped_confirmation_is_transactional_and_replay_safe` |
| Đề đổi sau xem trước | Bản đang lưu khác hash trong đề xuất | Từ chối, giữ bản hiện tại. | `test_scoped_confirmation_rejects_change_without_version_bump` |
| Chạm câu hoặc chữ ngoài vùng | Chỉ một vùng được phép sửa | Từ chối trước khi ghi. | `test_blocks_unselected_question_and_partial_text_escape` |
| Đóng kết nối khi model đang đợi | Lượt sửa giữ khóa xử lý | Hủy chờ, nhả khóa, giữ đề nguyên. | `test_disconnecting_patch_cancels_the_model_and_releases_workspace` |
| Ghi biên nhận lỗi | Giao dịch đang cập nhật câu và lịch sử | Rollback. | `test_scoped_confirmation_is_transactional_and_replay_safe` |

Chạy từ `backend/` bằng `uv run pytest tests/test_poc_scoped_patch.py tests/test_patch_confirmation.py`. Trên ứng viên 16 có 64 ca đạt và hai ca yêu cầu model thật được bỏ qua trong lượt kiểm fixture.

Với `q` câu và `k` vùng chọn, bước dò danh sách câu hiện cần tối đa O(k·q) lượt so ID. Mỗi lần tạo hash snapshot đọc O(n) byte đầu vào đã tuần tự hóa. Ghép richDoc và suy luận có chi phí riêng. Lượt này chưa đo hiệu năng trên bộ đề dài. Nếu vùng trộn chữ và công thức yêu cầu thay nhiều công thức hoặc xóa công thức, bàn soạn có thể dùng bộ ghép trình duyệt. Luồng model có giới hạn thời gian và số lượt gọi. Trường hợp nhiều lượt rà đồng ý vẫn cần người rà nội dung chuyên môn.

## Vòng tự sửa câu khi sinh theo ma trận

Phần này mô tả đường sinh đề hỗn hợp qua Ollama trên FastAPI. Đầu vào gồm ô ma trận theo thứ tự, nguồn được phép dùng, revision gốc và ngân sách lượt gọi. Đầu ra là bản xem trước đã qua bộ kiểm hoặc trạng thái dừng. Mỗi báo cáo dùng `ordinal` đếm từ 0. Ví dụ, `ordinal: 1` là câu thứ hai. [Vòng công cụ](../../backend/src/mach_backend/matrix_agent.py) · [Bộ nối Ollama](../../backend/src/mach_backend/workspace_agent.py)

```text
Gọi model với ma trận và nguồn đã duyệt
Lặp trong ngân sách
  Nếu lượt trước định vị được lỗi ở một phần bộ câu
    Gửi các vị trí cần sửa, nội dung cần tránh lặp và báo cáo lỗi
    Kèm tối đa bốn lỗi đã thấy gần đây ở chính những vị trí đó
    Nhận đúng số câu thay thế theo thứ tự vị trí
    Ghép vào bản nháp trước theo vị trí
  Nếu chưa có bản nháp hoặc lỗi chưa khoanh được theo câu
    Yêu cầu model nộp đủ bộ
  Kiểm lại toàn bộ bản đã ghép
  Nếu đạt và model gọi finish_exam
    Trả bản xem trước để giáo viên quyết định
  Nếu không đạt
    Gửi báo cáo lỗi cho lượt kế tiếp
Dừng khi hết thời gian, hết lượt gọi hoặc bị hủy
```

**Bất biến.** Thứ tự, chủ đề, mức yêu cầu và điểm lấy từ ma trận đã duyệt. Ở lượt sửa theo vị trí, Python giữ nội dung mọi câu ngoài phạm vi và kiểm lại cả bộ sau khi ghép. Bộ rà nhận câu hỏi và nguồn mà không thấy đáp án hoặc nhãn mức của bản sinh. Bản đang lưu chỉ thay đổi ở bước xác nhận riêng có kiểm revision.

### Dry run từ câu trùng đã quan sát

Mẫu Toán lớp 5 dùng ngữ liệu tự viết, gồm năm câu thuộc bốn dạng. Ở lượt Qwen3 trên commit `1fadef7`, vòng sửa nộp hai câu rồi nộp một câu. Câu số 2 sau khi thay hỏi lại số sách truyện giống câu thứ nhất. Lỗi cấu trúc chặn bản nháp trước khi gọi bộ giải.

| Bước | Đầu vào | Kết quả đã kiểm |
| --- | --- | --- |
| Model nộp phần sửa | Vị trí `[1]`, một câu thay thế | Python ghép đủ năm câu và giữ bốn câu ngoài phạm vi. |
| Kiểm cấu trúc | Hai thân câu giống nhau sau chuẩn hóa | Bộ kiểm báo `duplicate_question`. Log của `1fadef7` chỉ mô tả số câu trong lời nhắn. |
| Phát lại trên ứng viên 39 | Chính bản nháp có câu trùng ở bước trước | Commit `6ea407e` trả thêm `ordinal: 1`. Yêu cầu sửa tiếp chỉ chứa vị trí `[1]`. |
| Kết thúc lượt Qwen3 gốc | Hết thời gian khi đang rà lần nộp thứ năm | Revision giữ ở 1. Số câu ghi vào đề bằng 0. |

Với `n` câu, `e` phát hiện và `k` vị trí cần sửa, bước chọn vị trí và ghép bản nháp cần O(e + k log k + n) thao tác trên danh sách. Chi phí sao chép hoặc tuần tự hóa dữ liệu tỷ lệ theo kích thước nội dung. Bước so trùng thân câu hiện duyệt các câu trước đó nên có thể tốn O(n²) phép so sánh. Công đoạn rà cả đề và thời gian model được tính riêng. Chính sách mặc định đặt tối đa 24 lượt gọi model và 900 giây. [Ngân sách chạy](../../backend/src/mach_backend/poc_policy.py)

Tái hiện các bất biến bằng phản hồi mẫu trong `backend/`.

```powershell
uv run pytest -q tests/test_mixed_questions.py tests/test_workspace_agent.py tests/test_poc_trace.py
```

Đối chiếu log tải từ app bằng hướng dẫn [theo dõi và kiểm log PoC](../testing/THEO_DOI_LOG_POC.md). Bộ đọc log ghép lại bản đầy đủ trước khi so sánh, vì một phản hồi ngắn hơn có thể chứa nguyên câu cũ. Kết quả phát lại mới chỉ chứng minh khả năng định vị lỗi. Chất lượng đề cuối cần một lượt model thật đi qua toàn bộ bộ kiểm và một lượt rà sư phạm độc lập.

## Cải tiến vòng tự kiểm/sửa (Pha 2 `47c40f8`) & Đối chiếu hiện thực trên `8d37a0f`

Kế thừa đường chạy `matrix_agent.py` và `workspace_agent.py` ở trên, bản Pha 2 ([`47c40f8`](../../backend/src/mach_backend/matrix_agent.py)) và Pha 3 (`8d37a0f`) bổ sung các bước tối ưu và kiểm tra tất định sau (`[Hiện có / Đã chạy bằng Python]`):

1. **Cache kết quả `blind_content_check` theo khóa nội dung (`passed_blind_cache`, `reuse_passed_reviews`):**
   - Trong `inspect_candidate()` ([matrix_agent.py](../../backend/src/mach_backend/matrix_agent.py)), mỗi câu tạo khóa băm `question_keys[i] = sha256_json({sources, blind[i], slot, answer})` và khóa ngữ cảnh cùng chủ đề phía trước `prior_same_topic_keys[i]`.
   - Nếu câu `i` đã đạt ở lượt trước và cả hai khóa khớp, kết quả `review` và `level` được tái sử dụng từ `passed_blind_cache`; chỉ tập `uncached_indices` được gửi lại model kèm `priorQuestions` để vẫn kiểm trùng ý với các câu trước.
2. **Bỏ qua `explanation_check` khi `blind_content_check` chưa đạt (`skip_explanation_on_blind_fail`):**
   - Khi bật cờ này cho lượt kiểm Ollama cục bộ thật (`real_ollama_review = not self.call and review_provider == "ollama"` trong `AgentGeneration`), nếu `blind_content_check` có bất kỳ lỗi nào thì nhánh `check_explanation` ghi `UNKNOWN` (`"Chờ sửa các lỗi giải mù trước khi kiểm lời giải."`) thay vì gọi thêm một lượt model cho bản nháp đã bị loại.
3. **Kiểm tổng barem (`invalid_rubric`) & khớp số lượng nhận xét (`review_coverage`):**
   - `candidate_proposal()` từ chối sớm bằng `CandidateQuestionError("invalid_rubric", ..., ordinal)` nếu `sum(step.pointsQ4 for step in item.rubric) != slot.pointsQ4`; `review_coverage()` kiểm khớp tập `uncached_indices` thay vì luôn giả định toàn bộ `0..count-1`.
4. **Chuẩn hóa `propose_repair_stem()` ([workspace_agent.py](../../backend/src/mach_backend/workspace_agent.py)):**
   - Lọc văn tự ngoài bảng chữ hợp lệ qua `_has_disallowed_script()` (`DISALLOWED_STEM_SCRIPTS`: `ARABIC`, `HEBREW`, `CJK`, `HIRAGANA`, `KATAKANA`, `HANGUL`, `CYRILLIC`, `THAI`, `DEVANAGARI`, hoặc `\u061f`), chuẩn hóa `?`, đối chiếu tiền tố/toàn văn bằng `_normalize_stem_compare()` với các câu đã loại, và hợp nhất `priorQuestions` trong `local_model_call()`.

### Chi phí và bằng chứng thực nghiệm ở `8d37a0f`

- **Phân tích chi phí bổ sung:** Bước tính hash SHA-256 và đối chiếu cache tiêu tốn `O(q)` thao tác theo số câu `q` (`q <= 30`) và bộ nhớ giữ `q` mục cache trong một job; đổi lại giảm số câu phải gọi model `blind_content_check` từ `q` xuống `k <= q` câu thực sự đổi. Tuy nhiên, nếu một câu lặp lại lỗi qua nhiều vòng (như `ordinal 1` trên model 4B), tổng thời gian vẫn bị chi phối bởi lượt `agent` + `repair_stem` + kiểm câu lỗi và dừng an toàn khi chạm trần `900s` (`RunPolicy.timeoutSeconds`).
- **Kiểm chứng trên fixture Python (`[Hiện có / Đã chạy bằng Python]`):** [test_matrix_agent.py](../../backend/tests/test_matrix_agent.py) (`42` ca), [test_workspace_agent.py](../../backend/tests/test_workspace_agent.py) (`22` ca), [test_poc_scoped_patch.py](../../backend/tests/test_poc_scoped_patch.py) (`25` ca), [test_patch_confirmation.py](../../backend/tests/test_patch_confirmation.py) (`42` ca), [test_be3_workspace_bridge.py](../../backend/tests/test_be3_workspace_bridge.py) (`1` ca di trú/idempotency/rollback) và [test_security_and_contracts.py](../../backend/tests/test_security_and_contracts.py) (`5` ca an toàn, SSE `Last-Event-ID`, cancel sát `publish`, timeout monotonic); toàn bộ suite đạt `710 passed, 5 skipped` (`110.66s`).
- **Đo trước/sau trên model `qwen3:4b` Vulkan cục bộ:** lượt v2 (`outputs/qa-antigravity-qwen3-v2`) đạt `7/7` lần `structure_check` và cache `4/5` câu ổn định (`24.0s`–`45.4s`/lượt kiểm mù), nhưng vẫn chạm `timeout` (`901.081s`, `checkedAttempts=7`, `19` lượt gọi model / `894.01s`, `beforeRevision == afterRevision == 2`) tại `ordinal 1`. Chi tiết xem [EVALUATION.md](EVALUATION.md), [Hợp đồng AI](../contracts/ai.md), [Hợp đồng Job & SSE](../contracts/job-va-sse.md) và [Thiết kế trợ lý](../design/tro-ly-va-job.md).
- **Phần chờ review (`[Chờ review nhóm / Thành viên xác nhận]`):** reviewer độc lập đối chiếu flowchart/trace `CT-05`, rà thêm phản ví dụ `richDoc` đa nút và xác nhận ngưỡng/model cuối với `ngocthuan1505`.

## Cập nhật thuật toán điều phối, giải chéo, chặn lặp và phân tích đề (`03/12/2026`, `7334d80`)

Các cải tiến sau Workshop trên nhánh `origin/phat-trien-ai-backend` bổ sung 4 thuật toán tất định ở tầng Python để kiểm soát rủi ro của lớp AI xác suất:

1. **Định tuyến 4 tầng lọc năng lực & giải chéo theo họ model thực (`0c35fd4`, `e663bb6`, `eec01d2` — [ai_router.py](../../backend/src/mach_backend/ai_router.py), [auto_create.py](../../backend/src/mach_backend/auto_create.py)):**
   - **Thứ tự ưu tiên:** `AGY (0) → DeepSeek (1) → Gemini (2) → kênh chéo (3) → Qwen/Ollama (4)` với `CircuitBreaker` 60 giây và xoay vòng toàn bộ khóa Gemini theo `(model, key_slot)` trước khi hạ model.
   - **Lọc năng lực:** `M01_OCR` và yêu cầu mang tài liệu ảnh/PDF chỉ giữ kênh có `vision_ocr` (`gemini_*`, `ollama_vision`), chặn định tuyến nhầm vào kênh chỉ văn bản.
   - **Giải chéo theo từng câu (`M06_BLIND_SOLVE`):** mỗi vị trí câu ghi `question["generated"] = {provider, model, modelFamily}` (tính từ `infer_model_family(provider, actual_model)` thay vì chỉ tên cổng); trước bước giải mù, các câu được gom theo `modelFamily` thực sinh, loại mọi kênh cùng họ khỏi danh sách ứng viên và kiểm hậu kiểm `served_family` ở runtime. Nếu không còn kênh khác họ nào khả dụng, đánh dấu tường minh `crossFamily=False, sameFamilyFallback=True`.
2. **Sinh đề song song theo lô hữu hạn, hủy tức thời & ưu tiên `call_budget` (`50569a7`, `f60be97`, `96dd359`, `85adf31` — [auto_create.py](../../backend/src/mach_backend/auto_create.py), [matrix_agent.py](../../backend/src/mach_backend/matrix_agent.py), [agy_cli_model.py](../../backend/src/mach_backend/agy_cli_model.py)):**
   - **Giới hạn pha & ngân sách:** pha lập khung (`M03`) bị chặn tối đa `1/4` tổng thời gian ngân sách (`96dd359`); mọi lượt HTTP DeepSeek và subprocess AGY nhận `budget.remaining()`; kiểm `budget.near_deadline()` trước từng pha/lô/sửa/giải mù; ngắt kết nối SSE hủy toàn bộ tác vụ lô đang chờ (`f60be97`) và dọn cây tiến trình Windows (`taskkill /F /T /PID`).
   - **Cấm bịa câu giả khi cạn ngân sách/timeout:** dừng sạch với `early_stopped`, bảo toàn các lô đã hoàn tất, lưu checkpoint, giữ nguyên kho đề (`saved=False`).
   - **Phân bổ trần lô & chặn lặp (`matrix_agent.py`):** ở chế độ nhiều lô (`run_chunked_matrix_agent`), mỗi lô được cấp trần `max_batch_calls` và ngưỡng lặp lỗi y hệt `loop_repeat_limit=4` để một lô kẹt không đốt hết ngân sách cả đề; ở chế độ đơn lô hoặc khi ngân sách tổng đã cạn, `call_budget` luôn có độ ưu tiên cao hơn `loop_guard_stopped` (`85adf31`).
3. **Đối chiếu mức nhận thức cùng động từ & barem tự luận mở (`211fb14` — [cognitive_rubrics.py](../../backend/src/mach_backend/cognitive_rubrics.py), [workspace_check.py](../../backend/src/mach_backend/workspace_check.py)):**
   - Không phân mức mù theo từ khóa động từ (`Giải thích`, `Tính`, `So sánh`, `Phân tích`…); thuật toán trích thao tác suy luận (nhắc lại trực tiếp, quan hệ nhân quả, chuyển giao thực tiễn, tối ưu/tham số/phản biện) và ước lượng số bước từ `stem`/`solutionSteps`/`explanation`/`rubric`, so với bảng rubric 10 môn (thang 3 & 4 mức) để trả cảnh báo kèm lý do cụ thể.
   - Barem tự luận dùng số nguyên `centi-point` (`p100 = round(Decimal * 100)`) loại bỏ sai số dấu phẩy động IEEE-754 khi kiểm khớp tổng điểm (`0,25` hoặc `0,40`) và hỗ trợ chấm mở cho cách lập luận khác có căn cứ.
4. **Phát hiện trùng đổi số cùng mẫu & chấm Đúng/Sai theo bậc Moodle (`86e91b2`, `f0bfab8`, `85adf31`, `9856fcb` — [exam_analytics.py](../../backend/src/mach_backend/exam_analytics.py), [moodle_export.py](../../backend/src/mach_backend/moodle_export.py)):**
   - Chuẩn hóa câu hỏi về mẫu `<NUM>`/`<VAR>` để phân loại 3 mức `exact`, `near_duplicate`, `template_clone` (chỉ so trong cùng `type` để tránh báo oan khác dạng), kiểm 2 phương án tương đương giá trị `Fraction` (`0,5` ≡ `\frac{1}{2}`), và kiểm `missing_premise` có đối chiếu đủ `data`/`quote`/`passages`/`docs`/`tables`/`figures`/`richDoc`.
   - Với câu Đúng/Sai theo thang điểm bậc CV 7991 (`0,10 / 0,25 / 0,50 / 1,00`), `moodle_export.py` sinh đầy đủ bảng 16 tổ hợp `Đúng/Sai` × điểm tương ứng (`0% / 10% / 25% / 50% / 100%`) để Moodle `4.5.16+` chấm đúng thay vì chia đều `0,25` mỗi ý.

**Phân tách trách nhiệm:** toàn bộ kiểm cấu trúc, tổng điểm, quyền truy cập, lọc học sinh, chống rò nguồn không chọn, giới hạn ngân sách và giao dịch SQLite là quy tắc **tất định 100% bằng Python**; phần sinh nội dung, giải mù và tạo học liệu AI là **xác suất**, có thể chậm hoặc sai nên luôn ở trạng thái nháp chờ giáo viên kiểm và xác nhận.
