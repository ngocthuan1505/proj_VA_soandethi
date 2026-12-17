# Kịch bản Thuyết trình: Ứng dụng Tư duy Tính toán (CT) vào Hệ thống Soạn & Thi Trực tuyến

> **Mục tiêu trình bày:** Giải thích *tư duy thiết kế* đằng sau hệ thống theo 4 chủ đề (Topic 3 – Topic 6) của môn học, tập trung vào **vấn đề gặp phải → cách tư duy giải quyết → kết quả kiểm chứng**, hạn chế tối đa việc đọc tên file hay thuật ngữ code khô khan.

---

## Slide 1: Mở đầu — Bài toán thực tế & Bức tranh tổng quan

**Lời dẫn gợi ý:**
> *"Chào thầy và các bạn. Dự án của nhóm em là một **hệ thống hỗ trợ giáo viên soạn đề thi, thẩm định học liệu và xuất bản đề chuẩn hóa**.*
>
> *Khi bắt tay vào làm, bài toán lớn nhất không phải là 'làm sao gọi được AI', mà là: **Làm sao để một sản phẩm có dùng AI đủ tin cậy cho môi trường giáo dục?** Vì trong thi cử, AI không được phép bịa kiến thức, không được sai phép tính, không được lệch tổng điểm ma trận, và tuyệt đối không được để lộ đáp án cho học sinh.*
>
> *Hôm nay em xin trình bày cách tụi em đã áp dụng các bài học trong môn Tư duy Tính toán — từ Phân rã, Nhận diện mẫu, Trừu tượng hóa, Kết hợp Thuật toán với AI, cho đến Kiểm thử và Đánh giá phản biện — để giải quyết bài toán này."*

---

## Slide 2: Topic 3 — Phân rã hệ thống theo 4 trục (Decomposition)

### 1. Bóc tách vấn đề theo 4 góc nhìn
Thay vì xây một khối chức năng khổng lồ, hệ thống được chia nhỏ theo đúng 4 trục của Topic 3:
* **Theo chức năng:** Tách hẳn 5 công đoạn độc lập: *(1) Đọc & chuẩn hóa tài liệu/SGK → (2) Lập chỉ mục tìm kiếm → (3) Sinh và sửa câu hỏi theo ma trận → (4) Thẩm định trước khi xuất → (5) Xuất bản đa định dạng (Word, PDF, LaTeX, Moodle, phiếu OMR).*
* **Theo thời gian / quy trình:** Quy trình tạo đề tự động chạy theo từng pha nối tiếp (**Lập kế hoạch → Điều phối sinh song song → Kiểm tra đạt chuẩn → Áp dụng vào đề**). Đặc biệt, hệ thống tách làm 2 bước: **AI chỉ được đề xuất bản nháp**, còn **giáo viên kiểm tra và bấm xác nhận** thì dữ liệu chính thức mới được lưu.
* **Theo dữ liệu:** Tách riêng ngân hàng câu hỏi, kho mẫu ma trận, kho học liệu chương trình, và kho đề đã soạn (kèm lịch sử phiên bản & lịch sử xuất file).
* **Theo vai trò người dùng:** Phân tách quyền quản trị và giáo viên; đồng thời tách bạch **bản xuất dành cho học sinh** (tuyệt đối không lộ lời giải hay đáp án) với **bản dành cho giáo viên**.

### 2. Chiến lược "One Leaf, One Prompt" — Chia AI thành 11 đầu việc nhỏ
* **Vấn đề:** Nếu đưa cho AI một yêu cầu kiểu *"Hãy đọc sách giáo khoa rồi soạn cho tôi một đề thi chuẩn ma trận"*, AI rất dễ làm ẩu, sai cấu trúc hoặc bỏ sót yêu cầu.
* **Cách giải quyết:** Hệ thống chia nhỏ mọi tương tác với AI thành **11 đầu việc vi mô** (từ đọc OCR, lập chỉ mục, lên khung ma trận, soạn câu mức Nhận biết/Thông hiểu, soạn câu Vận dụng cao, cho đến tự giải lại đề, kiểm tra phương án nhiễu, kiểm trùng lặp, và sửa cục bộ từng câu lỗi). Mỗi lần gọi AI chỉ tập trung giải quyết đúng **1 nút lá duy nhất**, dễ kiểm soát và dễ sửa khi hỏng.

### 3. Thống nhất "đơn vị giao tiếp" (Bài học Mars Climate Orbiter)
* **Rủi ro:** Giống như sự cố tàu vũ trụ mất 327 triệu USD chỉ vì lệch đơn vị đo, trong phần mềm soạn đề rất dễ xảy ra lỗi: ma trận tính điểm kiểu số thập phân (`0.33 + 0.33 + 0.34`), còn khi xuất Word/PDF lại lệch tổng điểm, hoặc kích thước trang in bị tràn lề.
* **Cách giải quyết:** Hệ thống quy ước chuẩn ngay từ đầu:
  * **Điểm số:** Quy đổi về số nguyên phần trăm (ví dụ `0.25` điểm xử lý theo bước phần tư/phần trăm nguyên) để cộng trừ tuyệt đối chính xác.
  * **Khổ giấy & lề:** Thống nhất dùng chung đơn vị **milimét (mm)** cho cả phần tính toán ngắt trang trước khi xuất lẫn lúc xuất ra Word/PDF.
  * **Tiếng Việt:** Chuẩn hóa đồng bộ một bảng mã Unicode (NFC) giữa giao diện web và máy chủ để không bị lỗi tìm kiếm hay lệch chữ có dấu.

---

## Slide 3: Topic 3 (tiếp) — Nhận diện mẫu (Pattern Recognition)

**Lời dẫn gợi ý:**
> *"Khi làm việc với đề thi và sách giáo khoa tiếng Việt, tụi em nhận diện mẫu ở 3 nơi như bài học đã nêu:"*

1. **Mẫu trong dữ liệu:**
   * Khi tìm kiếm trong sách giáo khoa tiếng Việt, người dùng hay gõ không dấu hoặc viết khác quy tắc chính tả cũ/mới (`i` và `y`), nhưng lại có những cặp từ chỉ khác dấu mà khác hẳn nghĩa (như *đồ thị* với *đô thị*, *dạ dày*). Hệ thống nhận diện đặc trưng này để chuẩn hóa tìm kiếm, đồng thời giữ nguyên từ khóa chuyên môn có dấu.
   * Khi nhập đề cũ từ Word/PDF, hệ thống nhận diện các mẫu câu hỏi, bảng ma trận, và cả các từ khóa không dấu.
2. **Mẫu giữa các bài toán (Tái sử dụng công cụ):**
   * Tụi em không tự phát minh lại những thứ đã có chuẩn công nghiệp: dùng công cụ tìm kiếm toàn văn có sẵn, thư viện hiển thị công thức toán học (KaTeX), trình đọc PDF chuẩn, và bộ chuyển đổi công thức toán sang Word. Giá trị của dự án nằm ở việc **kết nối các công cụ đó đúng vào quy trình nghiệp vụ của giáo viên**.
3. **Mẫu bên trong giải pháp (Tham số hóa):**
   * Thay vì viết riêng quy tắc cho từng môn Toán, Lý, Hóa, Sinh, Tin học..., hệ thống thiết kế một **bộ khung đánh giá nhận thức chung**, chỉ thay đổi tham số (động từ đặc trưng, số bước suy luận, ví dụ minh họa theo từng môn và từng cấp học từ lớp 1 đến lớp 12).

---

## Slide 4: Topic 4 — Trừu tượng hóa (Abstraction)

### 1. Biến yêu cầu mơ hồ thành "Hợp đồng dữ liệu"
* **Cách làm:** Thay vì để các phần giao tiếp với nhau bằng văn bản tự do, hệ thống định nghĩa các **bản hợp đồng dữ liệu chặt chẽ**:
  * Mọi đối tượng gửi qua lại đều phải khai báo rõ kiểu dữ liệu, giới hạn độ dài, định dạng chuẩn (ví dụ: vị trí trích dẫn chỉ được phép chọn 1 trong 3 loại `trang`, `đoạn văn`, hoặc `vùng`; trạng thái chỉ nằm trong danh sách cố định như `nhanh`, `tiêu chuẩn`, `kỹ sâu`, `chuyên sâu`).
  * Nếu dữ liệu gửi vào thừa trường lạ hoặc sai kiểu, hệ thống **từ chối ngay tại cửa** thay vì để lỗi âm thầm trôi vào trong.
  * Khi giao việc cho AI, hệ thống gửi kèm **khung hợp đồng JSON bắt buộc**, nhờ vậy đầu ra của nhiều mô hình AI khác nhau vẫn khớp hoàn toàn với phần mềm.

### 2. Phân tầng để ẩn sự phức tạp
* Hệ thống chia thành các lớp rõ ràng: **Giao diện người dùng → Cổng API → Bộ điều phối tác vụ → Các bộ chuyển đổi mô hình AI (chạy tại máy hoặc trên cloud)**.
* Nhờ lớp trừu tượng ở giữa, dù người dùng đổi từ mô hình chạy trên máy cá nhân sang mô hình trên cloud, giao diện và quy trình soạn đề bên trên **không cần phải viết lại**.

### 3. Đi qua đủ 4 giai đoạn: PoC → Prototype → MVP → Sản phẩm hoàn chỉnh
* **PoC (Chứng minh khả thi):** Ban đầu tụi em chỉ viết các kịch bản chạy ngầm không cần giao diện, lưu toàn bộ log phản hồi thô của AI để trả lời 1 câu hỏi: *"Liệu mô hình nhỏ chạy tại máy có sinh được câu hỏi đúng định dạng ma trận và tự sửa lỗi được không?"*
* **Prototype:** Làm giao diện thử nghiệm để kiểm tra luồng thao tác của giáo viên và cơ chế theo dõi tiến trình.
* **MVP:** Đóng gói phiên bản chạy được các tính năng cốt lõi (nhập nguồn, soạn đề, sửa câu, xuất file).
* **Sản phẩm hoàn chỉnh:** Bổ sung phân quyền tài khoản, mã hóa bảo vệ khóa API trên máy cá nhân, sao lưu/khôi phục dữ liệu an toàn, và quy trình đóng gói phát hành tự động.

---

## Slide 5: Topic 5 — Kết hợp Thuật toán Truyền thống & Mô hình AI

**Lời dẫn gợi ý:**
> *"Một bài học rất quan trọng ở Topic 5 là: **Sản phẩm thực tế = Luật truyền thống (Rules) + Mô hình AI (Models) + Keo kết nối (Glue)**. Mô hình AI chỉ đưa ra dự đoán có xác suất, không phải chân lý tuyệt đối."*

### 1. Luật truyền thống làm "gác cổng" cho AI
* **Kiểm tra logic & tính toán:** Dùng thuật toán xác định để thay số kiểm tra lại đáp án trắc nghiệm, kiểm tra cân bằng ma trận, kiểm tra xem câu hỏi có dùng nhầm thuật ngữ của chương trình giáo dục cũ hay không.
* **Kiểm tra trước khi xuất bản:** Trước khi cho phép tải đề về, thuật toán tự động rà soát lỗi công thức Toán/Hóa, lỗi thiếu đáp án, lệch tổng điểm, và ước lượng chiều cao từng câu theo milimét để tránh cắt đôi đoạn văn khi in.

### 2. Nguyên tắc vàng: Sau MỖI bước gọi AI đều phải có kiểm tra & dự phòng (Fallback)
1. **Cầu dao ngắt mạch (Circuit Breaker):** Nếu một kênh AI bị quá tải, hết hạn mức, quá thời gian hoặc trả về công thức lỗi, hệ thống tự động chuyển sang kênh AI dự phòng khác thay vì treo cứng.
2. **Giải mù chéo (Cross-model Blind Verification):** Đây là cơ chế tâm đắc nhất của tụi em. Khi **Model A** vừa soạn xong một câu hỏi, hệ thống **che toàn bộ đáp án đi** rồi đưa câu hỏi đó cho **Model B (thuộc họ model khác)** tự giải lại độc lập. Chỉ khi Model B giải ra kết quả khớp với Model A và có lập luận hợp lệ thì câu hỏi mới được duyệt; nếu không, hệ thống đưa vào vòng tự sửa.
3. **Chống AI "bịa" trích dẫn (RAG chuẩn mực):** Khi soạn câu hỏi từ sách giáo khoa, hệ thống tìm các đoạn văn bản thật trong kho lưu trữ trước, sau đó buộc AI khi trả lời phải trích dẫn đúng số trang và **trích nguyên văn câu chữ** có thật trong trang đó — hệ thống dùng thuật toán đối chiếu lại nguyên văn trước khi chấp nhận.
4. **Khi model yếu — Bọc luật từ rẻ đến đắt:** Thay vì vội vàng huấn luyện lại model tốn kém, hệ thống chuẩn hóa lại dữ liệu đầu vào, sửa các lỗi cú pháp LaTeX hay gặp trong JSON do AI sinh ra, và giới hạn số vòng tự sửa tối đa (từ 1 đến 8 vòng) để tránh lặp vô tận.

---

## Slide 6: Topic 6 — Kiểm thử & Đánh giá phản biện

### 1. Kiểm thử toàn diện theo 4 nhóm của Topic 6
* **Kiểm thử giá trị cốt lõi (Concept/Value):** Kiểm chứng trực tiếp trên bộ đề và ma trận thật của các trường phổ thông từ lớp 1 đến lớp 12 để đảm bảo giải quyết đúng nhu cầu thực tế.
* **Kiểm thử chức năng (Functional):** Xây dựng hàng trăm kịch bản kiểm thử tự động cho các tình huống bình thường, giá trị biên (ví dụ điểm `0.25`, số âm, số `0`, văn bản quá dài) và dữ liệu lỗi; đặc biệt là kiểm thử hồi quy cho 25 lỗi thực tế từng gặp và kiểm thử chống rò rỉ đáp án sang bản học sinh.
* **Kiểm thử khả năng sử dụng (Usability):** Dùng trình duyệt tự động đóng vai người dùng thật thao tác từ lúc nhập đề, chỉnh sửa tay, chat với AI đến lúc xuất file trên nhiều kích thước màn hình.
* **Kiểm thử khả năng tiếp cận (Accessibility):** Kiểm tra điều hướng bằng bàn phím ở màn hình nhỏ (390px), hỗ trợ người dùng nhạy cảm với chuyển động và gắn nhãn cho trình đọc màn hình.

### 2. Phân loại lỗi & Quản lý sự đánh đổi (Trade-off Analysis)
* **Phân cấp lỗi rõ ràng:** Trước khi xuất đề, hệ thống phân biệt rạch ròi:
  * **Lỗi chặn (Blocking):** Thiếu đáp án, sai tổng điểm, lỗi công thức $\rightarrow$ chặn xuất và chỉ thẳng vị trí cần sửa.
  * **Cảnh báo (Warning):** Nghi ngờ nhận dạng OCR chưa chuẩn hoặc bố cục trang chưa đẹp $\rightarrow$ nhắc giáo viên xem lại nhưng vẫn cho phép quyết định tiếp tục.
* **Bài toán đánh đổi Tốc độ vs. Độ chính xác:** Không có một cấu hình nào làm hài lòng mọi người trong mọi lúc. Vì vậy hệ thống cho người dùng tự chọn 4 chế độ đánh đổi rõ ràng: **Nhanh (2 phút)** để lấy ý tưởng nhanh, **Tiêu chuẩn (5 phút)** cho nhu cầu thường ngày, **Kỹ sâu (20 phút)** và **Chuyên sâu (60 phút)** khi cần kiểm tra chéo và sửa lỗi tối đa.

---

## Slide 7: Tự đánh giá phản biện & Hướng cải tiến (Critical Evaluation)

**Lời dẫn gợi ý:**
> *"Cuối cùng, theo tinh thần đánh giá phản biện của Topic 6, tụi em cũng dùng công cụ phân tích cấu trúc toàn bộ mã nguồn để tự soi lại xem hệ thống của mình còn điểm yếu nào khi dự án phình to:"*

1. **Vẫn còn tình trạng phụ thuộc vòng tròn ở giao diện:** Một số thành phần giao diện đang gọi qua lại lẫn nhau theo vòng tròn, làm giảm tính độc lập khi cần sửa một phần mà không ảnh hưởng phần khác. *Hướng khắc phục:* Tách các hàm xử lý dùng chung ra thành các khối độc lập ở tầng dưới.
2. **Một vài đầu mối trung tâm bị "phình to":** Điểm khởi tạo ứng dụng và bộ điều khiển giao diện chính đang gánh quá nhiều kết nối, làm độ gắn kết nội bộ thấp. *Hướng khắc phục:* Tiếp tục áp dụng kỹ thuật Phân rã (Topic 3) để chia nhỏ các đầu mối này theo từng miền nghiệp vụ riêng.
3. **Cơ chế báo lỗi tập trung quá dày:** Điểm xử lý lỗi chung đang liên kết với hàng trăm nơi trong hệ thống; cần tách rạch ròi giữa lỗi nghiệp vụ và lỗi giao tiếp mạng.

> *"Em xin kết thúc phần trình bày tại đây. Cảm ơn thầy và các bạn đã lắng nghe, rất mong nhận được góp ý từ thầy và cả lớp ạ."*
