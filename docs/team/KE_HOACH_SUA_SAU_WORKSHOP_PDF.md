# Kế hoạch sửa app sau workshop và kiểm định PDF

Ngày lập 09/12/2026. Đây là kế hoạch giao việc cho Codex và Antigravity. Mốc kiểm là `9edb485`. Trên mốc đó, 36 test thuộc bốn bộ xuất file đã đạt, nhưng đề mẫu vẫn tái hiện lỗi đáp án, mất nội dung và sai đầu đề. Khi bắt đầu, đối chiếu với nhánh tích hợp hiện hành và chạy lại ca lỗi. Mục nào đã được sửa ở nhánh mới chỉ cần bổ sung bằng chứng còn thiếu.

## Phân công cho hai phiên chạy dài

| Phiên | Phần được sửa | Đầu ra bàn giao |
|---|---|---|
| **Codex điều phối, sửa lõi Python và tích hợp** | Hoán vị mã đề và đáp án, dữ liệu đối chiếu độc lập, xuất HTML/PDF/Word, dựng lời giải, khổ giấy, kiểm tra trước khi xuất. Phụ trách các hợp đồng backend cho giáo viên hướng dẫn AI. Giữ quyền sửa `local_documents.py`, `word_export.py`, `export_preflight.py` và các test Python tương ứng. | Bản sửa nhỏ theo từng lỗi, test tái hiện trước/sau, SHA để Antigravity kiểm, bản tích hợp cuối và cập nhật bàn giao. |
| **Antigravity điều phối nhóm song song** | Nhóm A sửa phiếu tô trong `omr_sheet.py`, đường gọi OMR từ `vip-tools.js` và test riêng. Nhóm B sửa giao diện xuất trong `mvp.js`, luồng hướng dẫn lời giải trên bàn soạn và E2E. Nhóm C kiểm độc lập các PDF/ZIP, chụp đúng trang lỗi, kiểm lại từng SHA. | Nhánh sửa OMR và UI, ca E2E đi từ thao tác thật đến tệp tải về, báo cáo đối chứng S1–S6 cho Codex. |

Hai phiên dùng hai worktree từ cùng SHA nền đã xác minh. Ghi nhánh và phạm vi vào task hiện có theo [quy ước nhóm](BAO_CAO.md). Nếu hai bên cần cùng một file, bên đang phụ trách file nhận cả thay đổi qua một bản sửa. Codex tích hợp theo phụ thuộc bên dưới. Khi thiếu thay đổi của bên kia, mỗi bên tiếp tục những ca độc lập và ghi rõ SHA đang dùng. Giữ nguyên người phụ trách và trạng thái do thành viên nhóm đã cập nhật.

## Thứ tự sửa và điều kiện nghiệm thu

| Đợt | Codex | Antigravity | Điều kiện qua đợt |
|---|---|---|---|
| **1. Mã đề và chấm điểm** | Dùng chung ánh xạ ID câu và hoán vị phương án cho đáp án, nhận định từng phương án, bảng đối chiếu và mã in trên đề. Khi lời giải tự do còn nhắc chữ cái gốc, thể hiện rõ cách đối chiếu hoặc yêu cầu rà lại. Kiểm đề gốc, nhóm ngữ liệu và lịch sử sửa sau khi xuất. | Tái hiện nghi vấn chọn mã 102 trên UI nhưng OMR nhận thứ tự gốc. Dùng đầu ra hoán vị của Python. Sửa phiếu A4 mẫu 40 trắc nghiệm + 4 đúng/sai + 6 trả lời ngắn và hình học ô tô dùng chung cho HS/GV. | Tạo 101, 102 từ đề gốc mang mã 108. Mỗi tệp hiện đúng một mã. Với từng ID câu, phương án đúng, lời đối chiếu và ô tô GV cùng trỏ một lựa chọn sau đảo. Phiếu đủ bốn mốc định vị trên một mặt, hai vai trò cùng số cột và vị trí ô. HS không lộ đáp án. |
| **2. Giữ đủ dữ kiện trên giấy** | Sửa ảnh rộng trong rich document, ảnh trong lời giải từng bước, bảng có chuỗi dài và mã nguồn trong ô. Giữ công thức nhiều dòng qua bước dựng KaTeX, phân biệt công thức riêng dòng/nội dòng. Dựng toán ở bảng, chú thích, trích dẫn và bảng đáp án nhiều mã. | Thử ảnh 1400×500 có dấu ở bốn góc, bảng 8 cột có nội dung ở cột cuối, đoạn mã có dấu kết thúc, đề A4/A5. So sánh ảnh trong lời giải thường và bước 2. | Thấy đủ bốn góc, cột 1–8, dấu cuối đoạn mã và hình ở đúng bước. Công thức có xuống dòng giữa lệnh alpha và biến x giữ đúng ký hiệu. Kiểm PDF bằng ảnh trang và văn bản trích xuất. |
| **3. Tệp tải về giữ đúng lựa chọn của giáo viên** | Sửa truyền cấu hình qua xuất đơn, xuất bộ mã và dựng lời giải có Markdown. Đối chiếu với nhãn của từng định dạng. | Giữ sở/trường, lựa chọn đầu đề, lớp, mã đề và chế độ lời giải qua hộp “Vẫn tải bản nháp”. Sửa việc bật lại số trang Word. Kiểm chọn ảnh mờ WebP và dữ liệu cỡ chữ không hợp lệ cùng Codex. | Đi từ Chrome tới PDF/DOCX/ZIP đã tải. Đầu đề mang tên vừa nhập khi xuất thẳng và xuất nháp, tùy chọn tắt có hiệu lực, lời giải GV giữ đậm/nghiêng, bản HS sạch. Kiểm footer Word khi bật và tắt số trang. |
| **4. Giáo viên dẫn hướng lời giải** | Kiểm khả năng tái dùng luồng đề xuất và hợp đồng hiện có. Nhận hướng giải, thứ tự các bước và phiên bản câu. Trả bản đề xuất riêng. Áp dụng sau khi duyệt và kiểm lại revision. | Tại câu đang chọn, cho nhập hướng giải, xem và chỉnh đề xuất, duyệt hoặc hủy. Giữ nội dung đang gõ khi AI chậm, lỗi hoặc khi tạo lại. | Giáo viên yêu cầu bước 1 nêu phương pháp, bước 2 mới tính. So sánh bản đề xuất với hướng dẫn và kiểm kết quả PDF GV sau duyệt. Hủy giữ nguyên câu; sửa ở tab khác gây cảnh báo xung đột; bấm duyệt hai lần chỉ tạo một thay đổi. Test tự động dùng AI giả lập, bằng chứng ghi rõ loại kiểm. |
| **5. Phân trang, thông tin bản in và các mục còn lại** | Giữ tiêu đề phần/hướng với câu đầu; kiểm ngắt trang sau đảo mã, nhãn A/C trong bố cục hai cột, điểm barem và định dạng Đúng/Sai. Đối chiếu ước tính trang theo vai trò, xử lý cấu hình in không hợp lệ. | Kiểm nhãn tùy chọn, độ rộng hình, nhãn biểu đồ, thông tin cho câu nghe trên giấy, đầu/chân trang và hình mờ. Tái hiện sai khác của lề mặc định, đường in dự phòng và xuất OMR đồng thời trước khi quyết định sửa. | Đề mẫu từng ước tính 8 trang nhưng in thành 13 HS và 16 GV. Ghi ước tính và số trang thực tế sau sửa ở cả hai vai trò; nếu UI hiển thị ước tính, ghi rõ đó là ước tính. Đọc được hướng làm, nhãn đáp án và dữ kiện khi in A4, A5 và A4 ngang. Mỗi mục S1–S6 phải có kết luận và hiện vật kiểm được. |

Đợt 1 và việc lập dữ liệu mẫu cho đợt 2 bắt đầu đồng thời. Nhóm UI có thể sửa hộp xác nhận nháp ngay khi nhóm OMR kiểm phiếu. Hợp nhất ánh xạ mã đề trước khi nghiệm thu OMR qua giao diện. Hai bên chốt hợp đồng hướng dẫn lời giải trước khi ghép UI đợt 4.

## Theo dõi góp ý của thầy

| Nguồn | Bằng chứng để đóng |
|---|---|
| Bản ghi mới, **1:36–1:38:17** | Đợt 4. Có kịch bản giáo viên điều khiển trình tự, tạo lại, sửa, hủy và duyệt. |
| Bản ghi mới, **1:38:21–1:38:49** | Đợt 1. Mở trực tiếp hai mã đề, đáp án và phiếu tô tương ứng. |
| Bản ghi mới, **khoảng 1:32–1:35** và **1:39–1:42** | Còn mở về phạm vi sách/trang và thao tác với hình nguồn. Giữ mốc để đối chiếu khi nhóm có thể xác nhận. Kiểm được việc giữ hình qua nhập, sửa và xuất là bằng chứng kỹ thuật; động từ trong lời thầy vẫn chưa rõ. |
| **WS‑2.5a–e** trong [biên bản trước](../course/TRUY_VET_WORKSHOP.md) | (a) Ma trận và bàn soạn có giao diện nhất quán. (b) Thấy mục ma trận đang sinh và đọc được câu đầu trước khi sinh xong. (c) Thông tin hành chính hiện đúng nơi, đúng bản xuất. (d) Lời giải hiển thị đúng định dạng cả trên web và tệp tải. (e) Đổi câu đang chọn thì gợi ý thao tác đi theo đúng ID. |
| **WS‑2.5f–j** trong cùng biên bản | (f) Hai lời giải đối chiếu đúng câu, mã và thứ tự phương án. (g) Bấm nguồn mở đúng đoạn/trang; trường hợp chỉ có thông tin chương được ghi rõ. (h) Kiểm luồng soạn, xuất và dùng lại kênh phân phối hiện có. (i) Kiểm dự phòng theo vai trò bằng fixture, ghi riêng bằng chứng chạy thật đã có và điều kiện mạng. (j) Đối chiếu đầu đề, công thức và bố cục web với PDF/Word thực tế. |

Codex nhận những sai lệch backend mới xác minh ở các mục trên; Antigravity nhận sai lệch UI và kiểm độc lập. Dùng lại bằng chứng còn đúng với SHA tích hợp. Mục đã đạt có liên kết test hoặc hiện vật. Mục chưa rõ, chưa tái hiện hoặc cần người dùng thật có trạng thái riêng và được đưa vào bàn giao cuối.

## Kiểm thử và kết thúc goal

1. Dùng dữ liệu giả theo sáu nhóm: S1 bản HS/GV và đầu đề, S2 công thức, S3 ảnh/bảng/mã nguồn, S4 khổ giấy và phân trang, S5 nhiều mã, S6 phiếu tô. Mỗi lỗi ghi thao tác, kết quả trước/sau, SHA và test chống tái phát. Với lỗi hiển thị, lưu PDF hoặc ảnh đúng trang. Với lỗi chấm, so theo ID câu, nội dung phương án và ô tô.
2. Chạy lại bốn bộ gốc trong `backend/tests/`: `test_be01_pdf_variant_pack.py`, `test_export_preflight.py`, `test_be08_word_pdf_tex_parity.py`, `test_uv64_exports_matrix.py`. Sau đó chạy các test mới và E2E trên Chrome qua giao diện thật. Ghi rõ ca nào bị bỏ qua do thiếu Chrome hoặc XeLaTeX.
3. Trên bản ghép, từ `backend/` chạy `uv sync --frozen`, `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run ty check src`. Từ gốc chạy `npm ci`, `npm test`, `npm run check:team` và E2E liên quan. Build lại editor nếu thay nguồn bundle. Dùng dữ liệu kiểm thử và thư mục xuất tách biệt.
4. Antigravity xác minh lại trên cùng SHA mà Codex bàn giao, rồi Codex ghép kết quả vào [bàn giao thực hành](../context/THUC_HANH.md) theo [mẫu báo cáo nhóm](BAO_CAO.md). Đối chiếu [hồ sơ CT‑01…06](../course/README.md); bằng chứng người dùng, kỹ thuật và đánh giá prototype được ghi đúng loại. Phần thay đổi đã giao phải qua kiểm; hai đoạn âm thanh chưa rõ tiếp tục được theo dõi, kể cả sau khi goal kỹ thuật hoàn tất. Chỉ Thuận thao tác GreenNode.
