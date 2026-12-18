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

## Cập nhật thuật toán song song `BE07`, khóa trang `BE03` & đọc SGK cục bộ (`06/12/2026`, `main` `42fd668`)

Sau khi hợp nhất các nhánh (`phat-trien-ai-backend`, `phat-trien-ui-ban-soan`, `UI-dong-nhat-giao-dien`) và triển khai đợt tối ưu trước đóng gói Bản thử 70 (`main` `42fd668`), tầng Python bổ sung 3 cơ chế tất định mới (`[Hiện có / Đã chạy bằng Python]`):

1. **Giải mù song song theo lô, chặn lặp fallback kép & dừng không tiến triển (`BE07` — [auto_create.py](../../backend/src/mach_backend/auto_create.py), [agy_cli_model.py](../../backend/src/mach_backend/agy_cli_model.py)):**
   - **Chia lô giải mù song song (`_partition_blind_chunks` + `_run_auto_independent_checks`):** giữ nguyên hành vi 1 lời gọi khi nhóm họ model có `<= AUTO_BLIND_BATCH_MAX_SIZE` (`5`) câu (bảo toàn tương thích ngược với các bài kiểm `BE02`/`BE06` `1–4` câu). Khi số câu `> 5` (ví dụ `16` câu chia `[4, 4, 4, 4]`, `22` câu chia `[5, 5, 4, 4, 4]`), `_partition_blind_chunks` chia cân bằng thành `ceil(n / 5)` lô và thực thi đồng thời qua `asyncio.gather` có `asyncio.Semaphore(AUTO_CREATE_MAX_CONCURRENCY)` (`AUTO_CREATE_MAX_CONCURRENCY = 4`, nâng từ `3 -> 4`), rồi gom `reviews` theo `ordinal`.
   - **Chặn retry kép khi hết giờ / cạn ngân sách:** trong `_run_auto_independent_checks`, nếu lượt `M06_BLIND_SOLVE` đầu tiên trả `AIError` với mã `"timeout"`, `"provider_timeout"`, `"call_budget"` hoặc `_budget_near_deadline(budget, reserve_seconds=1.0)`, hệ thống **ngắt ngay nhánh AI** và rơi thẳng về `_local_independent_check` (`verdict="inconclusive"`), tuyệt đối không gọi `_same_family_fallback_order`. Chỉ giữ `_same_family_fallback_order` khi `err.code == "provider_unconfigured"` (fallback đơn kênh hợp lệ của `BE02`/`BE06`), và với các `FALLBACK_ERROR_CODES` khác thì `_strip_failed_channels_for_blind_fallback` loại sạch kênh vừa lỗi trước khi thử kênh còn lại.
   - **Dừng sớm vòng tự sửa không tiến triển (`stopped_no_progress`):** trong vòng lặp `while issues and repair_rounds < AUTO_CREATE_MAX_REPAIR_ROUNDS`, mỗi lượt sửa `M09_SURGICAL_REPAIR` lưu chữ ký lỗi `prev_sig = {(ordinal, code)}`, tập mã `prev_codes` và `prev_failing_count`. Nếu lượt sau có `new_sig == prev_sig` hoặc `not reduced_failing and not eliminated_code`, vòng lặp thoát ngay với `repair_stop_reason = "stopped_no_progress"`, tránh đốt thêm lượt gọi model vô ích.
   - **Định tuyến preset tốc độ (`resolve_agy_runtime_model`, `resolve_agy_effort`, `_phase1_plan_time_limit`):** giữ nguyên hằng số `DEFAULT_AGY_FAST_MODEL == DEFAULT_AGY_ORCHESTRATOR_MODEL == "gemini-4-hydrogen-medium"`, nhưng khi `time_preset == "fast"`, `tier == "fast"` và chưa cấu hình model fast riêng (`explicit_fast_model=False`), `resolve_agy_runtime_model` ánh xạ runtime sang `"gemini-4-hydrogen-low"`, `resolve_agy_effort` gán `--effort low`, và `_phase1_plan_time_limit` siết trần lập khung còn `min(35.0, remaining / 5.0)`. Nội dung tóm tắt người dùng cuối bỏ chuỗi jargon `"trong Xs (Y vòng tự sửa)"`, nhưng vẫn phát đầy đủ `elapsedSeconds`, `repairRounds`, `maxConcurrency` và `batchTimings` trong SSE `stats`.
   - **Chi phí & benchmark mô phỏng deterministic (`[Fixture / Mock]`):** chia `n` câu thành `ceil(n / 5)` lô tốn `O(n)` bộ nhớ tuần tự hóa với thời gian tường tỉ lệ `ceil(ceil(n / 5) / 4) * t_batch`. Đo kiểm trực tiếp trên `42fd668` bằng kịch bản mô phỏng deterministic (`test_be07_simulated_timing_comparison_2_5_22_questions`, độ trễ giả lập `asyncio.sleep(0.06)` mỗi câu, `per_question_delay = 0.06s`): trên đề `22` câu, pha giải mù `blindSolveSeconds` giảm từ **`1.315 s`** (`concurrency=3`, `1` lô `22` câu) xuống **`0.497 s`** (`concurrency=4`, `5` lô `[5,5,4,4,4]` song song, `-62,2%`) và tổng `elapsedSeconds` giảm từ **`1.924 s`** xuống **`1.012 s`** (`-47,4%`; đối chiếu đề `2` câu `0.390 s`, `5` câu `0.638 s`). *Lưu ý ranh giới:* đây là benchmark giả lập deterministic để kiểm chứng cơ chế song song; hiệu năng AI thật trên đề `22` câu kèm giải chéo `M06` ngoài mạng thực địa vẫn chờ đo bổ sung khi đủ 2 kênh AI hoạt động đồng thời.
2. **Khóa phạm vi trang nguồn `BE03`, phân loại 3 mức căn cứ & quy tắc giảm tải (`[Hiện có / Đã chạy bằng Python]` — [matrix_sources.py](../../backend/src/mach_backend/matrix_sources.py), [ai_sources.py](../../backend/src/mach_backend/ai_sources.py), [ai_questions.py](../../backend/src/mach_backend/ai_questions.py)):**
   - **Giao hai tập trang hợp lệ (`_allowed_matrix_doc_pages` trong `automatic_matrix_sources`):** chuẩn hóa tập trang nguyên dương từ `assistantSourcePages[doc_id]` và `doc["selectedPages"]`; nếu cả hai khác rỗng thì chỉ giữ phần giao `allowed & sel_pages` (nếu giao rỗng thì bỏ qua tài liệu), đồng thời khi `strictTeacherOnly=True` chỉ chấp nhận các `doc_id` nằm trong `assistantSources` và thuộc quyền giáo viên (`is_teacher_owned_source`). Luồng `_collect_sources_for_request` (`auto_create.py`), `workspace_page_sources` và `validate_evidence` kiểm tra đối xứng cả nhánh `body.sources` lẫn `exam_docs`, bác bỏ trang ngoài vùng chọn (`invalid_source`) và trích dẫn không tồn tại trong trang nguồn (`invalid_evidence`).
   - **Phân loại 3 mức căn cứ (`classify_question_grounding`):** gán tất định một trong ba nhãn `"catalog_outcome"` (nguồn có cờ `catalog`/`sample`/`sourceOrigin == "lesson_catalog"` hoặc chỉ dẫn `outcome`), `"grounded_quote"` (có `quote` hợp lệ trong `evidence[]`, `source`, hoặc trường `quote`), hoặc `"generated"` (câu tự sinh không trích nguồn).
   - **Chuẩn hóa quy tắc giảm tải (`CURRICULUM_REDUCTION_RULES`):** đóng gói metadata gồm `id`, `subject`, `grades`, `programVersion="GDPT-2018"`, `referenceDoc="Thông tư 32/2018/TT-BGDĐT Chương trình GDPT môn Toán"`, `label`, `pattern` (kèm lookahead `(?!\s+tạp)` bảo toàn `"phân số phức tạp"` ở Toán lớp 5) và dẫn xuất `_OUTDATED_GDPT2018_MATH_RULES` tương thích ngược. *(Ở mốc `42fd668` mới chốt nhánh khóa trang phía `main`; sau đó PR #57 của `@cyan-cpu` đã được review, hợp nhất và `BE03` chuyển **`Hoàn thành`** trên Sheet — xem mục Waves 1–3 bên dưới.)*
3. **Đọc sách giáo khoa local an toàn (`[Hiện có / Đã chạy bằng Python]` — [textbook_library.py](../../backend/src/mach_backend/textbook_library.py), [local_workspace.py](../../backend/src/mach_backend/local_workspace.py)):**
   - `read_textbook_source` (gọi qua `POST /api/notebook/textbook`) bắt buộc `consent=True`, kiểm kích thước danh mục `assets/textbook-catalog.json` (`<= 2.000.000 B`), chống path traversal bằng `urlsplit`/`unquote` (cấm `scheme`, `netloc`, `query`, `fragment`, `\`, `.`/`..`, ép tiền tố `/assets/textbooks/`, kiểm `path.is_relative_to(base)` và đuôi `.pdf`), giới hạn tệp `<= 50 MiB`, giới hạn bộ đệm giải nén PDF (`apply_configuration`) và nội dung từng trang `<= 8.000.000 B` (~`8 MB`), số trang toàn sách `1..3.000`, tối đa `100` trang/lần (`page_numbers`), tổng văn bản trích `<= 200.000` ký tự/lần, và trả lỗi HTTP `422` rõ ràng nếu PDF có mật khẩu hoặc chưa có lớp chữ (PDF scan). Danh mục mặc định trong mã nguồn rỗng sạch (`"books": []`), không kèm tệp PDF có bản quyền.

## Cập nhật thuật toán Waves 1–3: đồng bộ `409`, OMML hai chiều & hoàn thiện `BE03` (`06/12/2026`, `main` `8851578`)

Chuỗi hợp nhất Waves 1–3 (`1b342ae` → `5c80a47` → `59a72e7` → `8851578`) bổ sung 4 cơ chế tất định được kiểm chứng qua `1639 passed, 5 skipped` trên `8851578` và 3 lần CI GitHub Actions Ubuntu `24.04` xanh cả 2 job (`47649427554`, `47652209085`, `47656593266`):

1. **Đối chiếu cấu trúc chuẩn hóa `canonicalJsonEqual` & cách ly AI slot đa người dùng (`1b342ae`, `5c80a47` — [storage.js](../../assets/ui/storage.js), [team_workspace.py](../../backend/src/mach_backend/team_workspace.py)):**
   - Ở phía bàn soạn, khi `get('state')` nhận `revision` máy chủ vừa tăng sau `PUT /api/kv`, `canonicalJsonEqual` sắp xếp khóa chuẩn để đối chiếu bản server với bản nháp `__pending`; nếu trùng khít nội dung thì đồng bộ revision sạch thay vì bật nhầm `stateConflict` (`tests/storage.test.mjs`).
   - Ở máy chủ đa người dùng, `Dispatch.__call__` đưa `"/api/assistant/solution"` và `"/api/notebook/discover"` vào tập `starting` đi qua `start_lock` / `active_ai_slots` (trả `409 job_limit`, chặn đua `POST /api/config` `apply_config`, khóa bằng [test_wave2_team_isolation.py](../../backend/tests/test_wave2_team_isolation.py)).
2. **Chuyển đổi công thức Hóa học `\ce{...}` & đa nhánh `array`/`rcases` sang MathML→OMML (`5c80a47` — [exam_spec_export.py](../../backend/src/mach_backend/exam_spec_export.py), [test_wave2_chem_cases_omml.py](../../backend/tests/test_wave2_chem_cases_omml.py)):**
   - `_LatexMathMLParser._parse_chemistry` chuẩn hóa mũi tên thuận nghịch/điều kiện phản ứng (`<mover>`, `<munderover>`, `<munder>` giữ khoảng trắng hợp lệ như `Ni, t^o`), khí `↑` / kết tủa `↓`, nhóm ngoặc `(...)`/`[...]` với `fence="true"` (`<m:d>`), đồng vị (`<mmultiscripts>` → `<m:sPre>`) và gộp chỉ số + điện tích ion (`<msubsup>` → `<m:sSubSup>`).
   - `_LatexMathMLParser._parse_environment` tiêu thụ `{colspec}` của `array` (không rò `{l}`), tách ô/dòng theo độ sâu lồng `\begin{...}`/`\end{...}`, hỗ trợ `rcases`/`dcases`/`drcases` và `\left.` với `begChr=""`.
3. **Đọc ngược OMML từ Microsoft Word Equation Editor (`59a72e7` — [word_math_read.py](../../backend/src/mach_backend/word_math_read.py), [test_wave3_word_math_read.py](../../backend/tests/test_wave3_word_math_read.py)):**
   - Hàm `latex(node)` xử lý bổ sung các nút OOXML `bar` (`\overline`/`\underline`), `sPre` (`{}_{sub}^{sup}{e}`), `acc` (`\tilde`/`\bar`/`\overleftarrow`/`\overleftrightarrow`), `nary` (mặc định `∫` khi thiếu `m:chr`, ánh xạ `sum`/`prod`/`int`/`oint`/`bigcup`/`bigcap`, tôn trọng `subHide`/`supHide`), `func` (`fName`), `eqArr` (`\begin{matrix}...\end{matrix}`), và `rcases` trong `m:d`; kiểm chứng roundtrip `latex_to_mathml → omml() → word_math_read.latex()` qua `26` ca test mới (`0` `AIError`).
4. **Hoàn thiện thuật toán phân biệt nguồn & lọc `curriculum_catalog` (`BE03`, `997d61a` + `cd22df9` → `8851578` — [BE03_NGHIEM_THU.md](../../backend/BE03_NGHIEM_THU.md)):**
   - Hợp nhất `--no-ff` PR #57 (`6790a7a` của `@cyan-cpu`): tách `SourceFragment.sourceKind` (`"document_page"` vs `"curriculum_catalog"`), tách hạng `citable_candidates` (`top_k=8`) + `catalog_candidates` (`top_k=4`) trong [matrix_sources.py](../../backend/src/mach_backend/matrix_sources.py), truyền `curriculumContext` (`citationAllowed=False`) trong [matrix_agent.py](../../backend/src/mach_backend/matrix_agent.py), từ chối `Evidence` trỏ `"curriculum_catalog"` trong `validate_evidence()` ([ai_contract.py](../../backend/src/mach_backend/ai_contract.py)), và dùng `CurriculumRule` / `gdpt2018_curriculum_rules()` có metadata truy vết Thông tư 32/2018/TT-BGDĐT ([ai_questions.py](../../backend/src/mach_backend/ai_questions.py)).
   - Đồng bộ helper dùng chung `has_citable_sources(sources)` ([ai_sources.py](../../backend/src/mach_backend/ai_sources.py)) cho [check_routes.py](../../backend/src/mach_backend/check_routes.py), [generation_submission.py](../../backend/src/mach_backend/generation_submission.py) và [patch_submission.py](../../backend/src/mach_backend/patch_submission.py): chỉ bật `requireEvidence=True` mặc định khi có trang tài liệu thật `"document_page"`, chặn HTTP `422 missing_source` nếu `requireEvidence=True` mà chỉ có `"curriculum_catalog"`, và lọc bỏ `evidence` trỏ `"curriculum_catalog"` trong [workspace_check.py](../../backend/src/mach_backend/workspace_check.py). Khóa chặt bằng [test_be03_source_scope.py](../../backend/tests/test_be03_source_scope.py), [test_be03_page_lock_and_curriculum.py](../../backend/tests/test_be03_page_lock_and_curriculum.py) và [test_workspace_check.py](../../backend/tests/test_workspace_check.py); `BE03` đã hoàn thành kỹ thuật & review nhóm (`Hoàn thành` trên Sheet, chỉ còn thẩm định sư phạm ngoài Toán 12 với giáo viên thật).
