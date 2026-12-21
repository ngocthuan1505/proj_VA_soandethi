# Hợp đồng và điều kiện dừng

Các trường dưới đây là những trường cần kiểm, không phải toàn bộ định nghĩa kiểu. Xem thêm [hợp đồng trộn và xuất](Hop-dong.md).

| Giao diện | Đầu vào | Phản hồi và điều kiện dừng |
|---|---|---|
| GET /api/kv?key=state | Phiên đang mở | Lấy value và revision. Phải đọc lại nếu có xung đột. |
| PUT /api/kv | key, value và If-Match theo revision đã đọc | Ghi lặp cùng dữ liệu không tăng revision. Nếu mốc cũ, HTTP 409 và giữ dữ liệu. |
| POST /api/exams/{exam_id}/matrix/approve | baseRevision, sourceText, sourceName trong ca thử | Lấy biên nhận duyệt để lập đề xuất. Dừng khi nguồn hoặc đề thay đổi. |
| POST /api/exams/{exam_id}/proposals/generate | Dữ liệu duyệt, requestId, consent, requireEvidence | Kiểm riêng số câu đã xác minh. Nếu early_stopped, phần partialQuestions chưa phải đề hoàn chỉnh. |
| POST /api/assistant/patch | Đề xuất sửa có phạm vi và phiên bản | RT8 trả 409, code answer_disagreement. Không tự ghi. |
| POST /api/assistant/chat | text và consent | RT10 trả 400 khi thiếu đồng ý. Không gọi bộ cung cấp. |

## Giả mã kiểm nguồn

    nhận chủ phiên, danh sách tài liệu, phiên bản, trang và câu hỏi
    lọc theo chủ, tài liệu và phạm vi đã chọn
    nếu không còn đoạn hợp lệ, trả rỗng
    chấm điểm và xếp hạng các đoạn còn lại
    trả tối đa k đoạn cùng vị trí để đối chiếu

## Giả mã xác nhận thay đổi

    kiểm phiên bản trước khi gọi bộ sinh
    nếu cũ, dừng
    sinh ứng viên trong phạm vi được cấp
    nếu cần kiểm độc lập, giải lại sau khi ẩn đáp án nháp
    nếu bất đồng, báo câu cần rà và dừng ghi
    kiểm lại phiên bản sau khi nhận kết quả
    trình giáo viên duyệt thay đổi còn hợp lệ
    khi ghi, từ chối nếu phiên bản không còn khớp

## Giả mã kiểm bản trộn

    lập ánh xạ id câu gốc tới nội dung và đáp án
    với mỗi mã, so tập ID, số câu, trọng số và tổng điểm
    với từng câu nhiều lựa chọn, so nội dung đáp án thay vì chữ cái
    với đúng sai, so cặp mệnh đề và nhãn sau hoán vị
    với câu ngắn và tự luận, so kết quả và barem
    nếu khác, dừng sử dụng bản xuất và truy ngược ID

Mã kiểm đối chiếu nằm ở [demo.py](../04_Evaluation/demo.py). Các phép kiểm này không chứng minh đáp án gốc đúng về chuyên môn. Ví dụ RT7 ở [báo cáo lỗi](../05_Risk/Failure_and_Risk_Report.pdf).
