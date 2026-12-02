# Bàn giao Orchestrator (Astra) — Nguyên bản Review Workshop & Đề xuất Kế hoạch Hậu Workshop

> **Ngày lập:** 02/12/2026
> **Mốc mã nguồn hiện tại:** Chuẩn hóa về 3 nhánh sạch trên `origin`: `main` (bản ổn định/demo), `phat-trien-ai-backend` và `phat-trien-ui-ban-soan`, cùng xuất phát từ bản hợp nhất `177b286` (đã gộp 4 nguồn gồm `codex/ban-thu-13` `42af707` và toàn bộ W1–W9).
> **Thứ tự đọc & quyền quyết định dành cho Astra (Orchestrator):**
> 1. Đọc kỹ **PHẦN I** (nguyên bản đầy đủ 100% biên bản / script buổi review Workshop từ đầu đến cuối, không tóm tắt lược bỏ) để tự cảm nhận trực tiếp ngữ cảnh, phản biện và góp ý của Giảng viên cùng các nhóm.
> 2. Sau khi đọc xong Phần I, đọc tiếp **PHẦN II** (hiện trạng thực tế trên 177b286, danh sách script kiểm thử, 21 hạng mục tổng hợp và bản đề xuất chia Wave tham khảo).
> 3. **Quyền quyết định cuối cùng thuộc về Astra (đóng vai Orchestrator):** Sau khi tự đối chiếu Phần I + Phần II với mã nguồn & script thực tế trong repo, Astra toàn quyền quyết định **giữ kế hoạch gợi ý ở Phần II**, **tinh chỉnh bổ sung**, hoặc **đề xuất hẳn một kế hoạch mới tối ưu hơn** rồi trình bày cho người dùng duyệt trước khi điều phối thi công.

---

## PHẦN I — NGUYÊN BẢN BIÊN BẢN / SCRIPT BUỔI REVIEW & PHẢN BIỆN WORKSHOP

### BIÊN BẢN GHI CHÉP CHI TIẾT BUỔI REVIEW & PHẢN BIỆN DỰ ÁN: TRỢ LÝ ẢO SOẠN ĐỀ THI

> Tệp nguồn: Đại Học Quốc Gia Thành Phố Hồ Chí Minh - Trường Đại Học Khoa Học Tự Nhiên 2.m4a (Ghi chép đầy đủ từng lượt trao đổi theo tiến trình buổi review)

| Tệp ghi âm nguồn | Đại Học Quốc Gia Thành Phố Hồ Chí Minh - Trường Đại Học Khoa Học Tự Nhiên 2.m4a |
| --- | --- |
| Thành phần tham gia | Giảng viên hướng dẫn / Reviewer (Thầy), Nhóm phát triển dự án (Thuận, Đức, Bá Lâm, Kiệt...) và Các bạn sinh viên phản biện chéo (Người phản biện 1, Người phản biện 2, Hoàng, Tú, Giang, Thọ...) |
| Sản phẩm được review | Ứng dụng / Trợ lý ảo AI hỗ trợ giáo viên soạn đề thi theo ma trận, cấu trúc chuẩn Bộ GD&ĐT 2018 (SGK Kết nối tri thức), kèm barem chấm điểm, giải độc lập và xuất tệp. |
| Nội dung chính | Ghi chép nguyên văn, đầy đủ các vòng trình bày demo, chất vấn phản biện của các nhóm bạn và góp ý chuyên môn từ Giảng viên về nguồn dữ liệu, kiểm chứng độ chính xác, kiến trúc mô hình, giao diện UI/UX và định vị tính năng cốt lõi. |


### I. TỔNG HỢP CÁC Ý KIẾN NHẬN XÉT & PHẢN BIỆN TRỌNG TÂM

Nguồn dữ liệu & Kiểm soát phạm vi kiến thức (Anti-Hallucination): Các bạn phản biện đặt câu hỏi về việc AI lấy đề từ đâu (fetch trên mạng hay tự sinh/gen), làm sao tránh kiến thức giảm tải/cũ (như số phức/số ảo lớp 12), và có cho phép upload giáo trình riêng (như sách Cambridge) hay không. Nhóm giải thích hệ thống lấy nguồn chính từ SGK chuẩn Bộ GD&ĐT 2018 (Kết nối tri thức) được nạp sẵn theo chương và cho phép upload tài liệu; tuy nhiên Giảng viên lưu ý cần cơ chế ràng buộc (grounding) chặt chẽ hơn và dẫn chiếu cụ thể tới từng trang/bài tập trong SGK thay vì chỉ ghi chung tên chương.

Cơ chế kiểm chứng đáp án (Dual-Model Verification): Nhóm trình bày quy trình dùng 2 model: Model 1 sinh câu hỏi và đáp án, Model 2 nhận đề để giải độc lập và đối chiếu tối đa 10 lần; nếu lệch sẽ yêu cầu sinh lại câu mới. Giảng viên góp ý nên hiển thị song song lời giải của cả hai model trên giao diện để tăng tính thuyết phục cho giáo viên.

Kiến trúc Hybrid LLM & Cơ chế Fallback: Nhóm thiết kế chuỗi fallback 4 tầng: Antigravity CLI (PowerShell) → DeepSeek API → Gemini API → Ollama (Qwen chạy trên server Linode 20GB VRAM). Giảng viên khuyên nên kết hợp chia theo vai trò (role-based routing: giao tiếp, sinh đề, OCR) với chuỗi fallback riêng cho từng vai trò để đảm bảo tính sẵn sàng (availability) cao nhất.

Định vị tính năng cốt lõi & Trải nghiệm người dùng (UI/UX): Giảng viên nhấn mạnh không nên dàn trải làm lại các tính năng quản lý lớp học/thi trực tuyến như Moodle hay Google Classroom mà cần tập trung dồn lực vào lõi 'soạn đề thông minh & xuất bản chuẩn'. Về giao diện: cần đồng bộ theme giữa trang Ma trận và trang Đề thi, bổ sung thanh tiến trình (progress) khi AI đang sinh câu hỏi, ẩn thông tin đơn vị hành chính trên web (chỉ chèn khi export file) và khắc phục lỗi nhảy định dạng/công thức toán khi xuất file Word/PDF.


### II. DIỄN BIẾN CHI TIẾT TỪNG LƯỢT TRAO ĐỔI & PHẢN BIỆN


#### 2.1. Phản biện vòng 1: Cơ chế sinh đề, gắn nguồn dữ liệu và định dạng trình bày

Thành viên nhóm: Đó sẽ là ứng dụng AI... diện tích toàn phần các thứ thì nó sẽ nằm ở đây.

Người phản biện 1: Nó sẽ là nhiều cái tài liệu, nhiều bài toán trong đó đúng không? Là mấy cái đó là...

Thành viên nhóm: Chọn cái nào thì nó sẽ sinh ra theo cái đó và nó gắn nguồn cái đó vô. Còn ví dụ mà không chọn nhưng mà muốn sinh ra cái nội dung đó...

Người phản biện 1: Từ từ, có nghĩa là ông gắn nguồn có nghĩa là có đây là những câu hỏi có sẵn trên mạng rồi, rồi xong ông nhờ AI để ông tổng hợp lại thành cái đề đúng không? Nó test được mà đúng không?

Đức: Nói vậy cũng được, bởi vì chủ yếu là LLM nó tạo câu hỏi.

Người phản biện 1: Hay là nó tạo câu hỏi là nó tạo nó tự nghĩ ra cái câu hỏi phù hợp với lại cái nội dung hay là nó lấy nội dung có sẵn về?

Đức: LLM thì nó tạo câu hỏi dựa vào cái nội dung thì tôi nghĩ là nó lấy tùm lum ở trên về nhưng giống kiểu... ví dụ ông xài Gemini như nào á, ví dụ kêu là tạo câu hỏi dựa theo này thì nó là y như vậy á.

Người phản biện 1: À okay okay. Là sẽ có... okay.

Đức: Còn ví dụ nha mà không chọn cái phần sách giáo khoa này đi mà muốn sinh ra câu hỏi liên quan đến nó thì nó vẫn có thể sinh, nhưng mà nó sẽ không có gắn nguồn câu đó và ông phải tự kiểm tra tay luôn.

Người phản biện 1: À có nghĩa là tự tạo ra thì mình phải kiểm tra lại coi là có đúng hay không đúng không? Okay okay. Kêu học thuật và đem mở một cái lab với hợp thuận trên kia kìa. Rồi. Cái đó là thứ nhất, okay. Hỏi tiếp là cái phần này là nó sẽ soạn đề thì cái đề này nè ông thấy hồi nãy là nó có nhiều format thì...

Đức: Nắm cộng năm đúng rồi. Cái gì 1 5 0 5... Từ từ để tôi cố gắng nhìn đẹp. À cái này là kiểu cái này là Google Docs luôn á hả? Đúng rồi, đang cố làm cho nó giống Google Docs nhất có thể nhưng mà cũng vẫn có lỗi ví dụ như là... Ừ gần giống. Ví dụ mà tôi muốn chỉnh cái phần này mà xóa delete liên tục á thì nó không có nhảy lên trên, hiểu ý không? Đó nó bị fix cứng vậy là tôi muốn làm cho giống như thế này.


#### 2.2. Phản biện về phạm vi kiến thức (chương trình cũ/giảm tải), nguồn SGK và upload tài liệu

Người phản biện 1: Vậy là khi mà ông gen câu hỏi á là ông sẽ có một cái prompt là tạo giúp tôi cái này theo dựa theo rubric? Ờ là dựa theo một cái rubric thì làm sao để ông xác minh được là cái những cái câu hỏi mà nó fetch hay là nó tạo về trên mạng là nó kiểu nó còn gọi là... nó là sao ta? Giả sử như là ông nhớ là trước cái chương trình của mình á là khối 12 chúng nó có học số ảo. Cho nên là khả năng là chúng nó có thi số ảo. Thì giả sử bây giờ đi ông kêu là à tạo cho tôi một cái đề toán lớp 12 dựa theo rubric này thì giả sử đi lỡ nó cho một cái câu số ảo vào á thì ông có cái nào để ông constrain nó lại là để nó bỏ đi không? Hay là ông làm sao để ông có kiểu ông phân loại coi là nó nên lấy cái câu hỏi ở đâu và nguồn như thế nào cho nó hợp lý không?

Người phản biện 1: Kiểu nó sẽ đi sâu hơn vào cái vụ hồi nãy tôi nói là giả sử là ông kêu đang kêu nó là gen ra hay là ông đang kêu nó là fetch về thì tôi cũng chưa biết là có thể là nó làm cả hai hoặc là không nhưng mà tôi nghĩ là khả năng cao là nó sẽ gen ra nhưng mà gen ra như thế thì giả sử là ở đây là ông có cái chỗ nào để kiểu đăng tài liệu học tập lên để nó làm tham khảo không? Kiểu NotebookLM á!

Người phản biện 1: Giả sử như là bây giờ là ông làm cho trường mình đi thì ông phải có cái giáo trình đúng không? Thì giáo trình thì LLM nó cũng phải dựa vào đó để nó đăng lên thì ông có một cái chỗ nào để ông đăng cái giáo trình lên để cho cái tool này nó biết là nó nên soạn câu hỏi như thế nào để phù hợp không?

Đức: Tức là tôi có một cái kho tài liệu luôn, nó sẽ up lên đây. Nhưng mà ý là chưa có gọi là tổng quát lên thành gọi là mở lên là có thấy hết á, hiểu ý không? Là nó chỉ lưu tại đó rồi. Nó lưu rồi xong là mỗi lần mà gọi LLM thì nó sẽ đọc cái file giáo trình này. Với lại nó cũng đã có sẵn ở trong cái phần... nó cũng đã có sẵn ở trong phần sách giáo khoa rồi nên là thường thường là nó sẽ từ cái này mà nó sinh ra.

Người phản biện 1: À là cái nguồn chính của ông là sách giáo khoa đúng không? Okay okay. À nó là nguồn từ sách giáo khoa chứ không phải là mẹ fetch online tùm lum. Tại vì tức là nguồn sách giáo khoa thôi chứ câu hỏi vẫn phải lấy từ trên đấy về... Kiểu ổng đang bảo là ổng sẽ prompt và cho nó tùy quyền quyết định nó sẽ tự gen hay là nó fetch trên mạng về thì cái đó chưa biết có thể là cả hai. Hồi nãy cái vấn đề ông nói là ví dụ những cái phần giảm tải hay là năm nay nó không ra thì sao?

Đức: Phần giảm tải hả? Cái phần đó... ờ cái này bọn tôi chưa nghĩ tới, chủ yếu là trong sách giáo khoa thì có phần nào sách giáo khoa thì bọn tôi lấy hết. Lấy hết giáo trình đó.

Người phản biện 1: Giả sử nha không học chương trình của Bộ Giáo dục. Giả sử như trường tôi hồi xưa đi thì là cấp 2 là bọn tôi học theo một cái sách khác đi, ừ Cambridge. Thì bọn tôi có thể nào mà đăng cái cuốn sách Cambridge đó lên để nó tạo được cái đề giống như là của... tạo đề không hay là bọn tôi đang bị constrain với lại của bộ sách giáo khoa này luôn hay là bọn tôi có thể là thay thế sách giáo khoa?

Thuận: Thật ra là nếu chưa có thì... chưa có cũng không sao tại vì bình thường á cũng ít. Tại vì cái vụ mà đổi sách đồ các kiểu cũng khó cho nên là... Mấy ổng đang cố gắng làm cho giống vậy cho nó thân quen phải không? Phải có cái familiar là ông biết dùng, ông nhìn vào ông biết dùng như thế nào là okay đó.

Đức: Thực ra là ông up lên á thì nó vẫn sẽ đọc được cái đó, nhưng mà nó có thể gắn nguồn được. Đó, tức là ông sẽ không thể kiểm soát được là nó chắc chắn là nó sẽ lấy từ đó.

Người phản biện 1: À okay okay. Tôi nghĩ là ông có thể là tạo thêm một cái constrain giống kiểu NotebookLM á là nó chỉ nhận tất cả những cái nguồn mà nó được cho thôi, nó sẽ không fetch tùm lum được, là nó sẽ tự kiểu tự làm trong cái đống source đó thôi á thì tôi thấy có một cái giải pháp hay là ông cho một cái window như thế cái xong ông up giáo trình lên đó và nó chỉ dựa vào giáo trình để nó gen câu hỏi thôi. Làm theo kiểu NotebookLM thì dễ hơn chứ kiểu mà fetch tùm lum trên mạng về khả năng cao là cũng nó cũng khó để verify.


#### 2.3. Kiểm chứng đáp án tự động, tùy chỉnh cấu trúc đề (Ma trận) và phân loại mức độ nhận thức

Người phản biện 1: Rồi là nếu mà thì cái độ tự tin giả sử mà nó không fetch trên mạng về đi và nó tự gen ra đáp án thì nó có cách nào để nó kiểm tra cuối cùng rằng là đáp án đó là nó không làm nhầm hay là kiểu nó có làm nhiều lần để nó ra cùng một đáp án không hay là sao?

Đức: Biết bữa trước mấy ông nghe chưa nhưng mà hồi trước là bọn tôi có sử dụng hai model: model thứ nhất là sinh câu hỏi và đáp án cùng lúc luôn. Còn model thứ hai á thì nó sẽ nhận đáp án và câu hỏi của model một là nó cũng sẽ giải ra và nó đối chiếu hai cái. Nếu mà lệch á thì cái thứ hai nó sẽ giải lại trong khoảng 10 lần gì đó. Còn nếu mà quá 10 lần hoặc quá thời gian thì nó sẽ cho model một gen lại câu hỏi đáp án luôn, câu hỏi khác luôn đáp án khác luôn. Thì chắc chắn là không sai đề hay gì hết.

Người phản biện 1: Quay lại... thêm đi thêm đi, kiểu có nghĩa là còn cái còn chức năng gì nữa không? À giờ vậy đi giả sử mà... nguồn fetch là lấy đâu? Mẫu đề thi á thì ông lấy sao? Ông làm sao để biết tạo được mẫu đề?

Thuận: Regulation mà cái hồi nãy mà ông tạo xuống làm đề theo cái gì á là làm theo đó đúng không?

Đức: Còn mẫu đề thì... ừ cái gọi là cái format quen nhất là kiểu đề mà tốt nghiệp thi Trung học Phổ thông thì nó sẽ...

Người phản biện 1: Ông lấy ở đâu? Có nghĩa là ông sẽ là ông sẽ bỏ nó manually có nghĩa là mỗi lần update version thì ông thêm một cái regulation vào hay là nó đang tự động là nó tự fetch regulation về để nó tạo? Hay là ông có thể nào custom regulation thì okay đúng rồi nhưng mà giả sử như là trắc nghiệm, đúng sai, trả lời ngắn...

Thuận: Thì mấy cái này là ông custom được. Cái này tự mình tự làm. Cái này là tự custom được nè. Giả sử có mấy cái đề ví dụ đề tỉnh này thì nó ra cái được kiểu 5-6 đổi kiểu ra đề mới hay là sao đó, có cái cách gì đó để nó tạo không?

Đức: Tức là tạo theo xu hướng của cái đề đó hả? Nếu mà là tạo theo ma trận như này á thì bọn tôi chưa có theo cái format cũ. Đó nhưng mà nếu mà ông muốn tạo đề full trắc nghiệm á thì ông vẫn làm được, tức là ông sẽ tạo ở trên cái giao diện soạn của nó. Ví dụ ở đây nè thì...

Người phản biện 1: Nên nhiều đề tốt nghiệp Tin học đúng không, Tin học là full trắc nghiệm hay sao á không cần... Đề full trắc nghiệm lấy ở đâu? Ý là mấy cái template như này nè giả sử như là cái thi tốt nghiệp á là sẽ có bao nhiêu câu trắc nghiệm, bao nhiêu trả lời ngắn, bao nhiêu tự luận đó, đúng sai đó thì là mấy cái đó là nó kiểu là ông sẽ cố định nó vào đây hay là giả sử có một số một cái format khác đi...

Thuận: Không, tôi nghĩ là tôi hiểu kiểu ông thấy là ở đây á là nó sẽ có một cái cấu trúc ở đây là thứ nhất nè là cấu trúc thì bây giờ nó đang bị constrain ở bốn cái dạng câu hỏi này thôi. Thì bây giờ á là muốn thay đổi thì mình có thể thay đổi manual ở đây.

Người phản biện 1: Kiểu giống như là đề IELTS đi thì cái này nó có cho đề IELTS không? Cái đề IELTS nó có một cái câu ngắn xong trả lời... Cái form đó ông lấy từ đâu?

Đức: Cái form như hiện giờ á thì bọn cái form như ông nói á thì bọn tôi chưa có làm tới. Đó nhưng mà làm á thì bằng con AI á nó vẫn có thể làm được, kiểu hiểu không? Nó vẫn có thể làm được, nó có thể gen ra và nó in lên trên cái tờ giấy đó cho ông luôn. Đó nhưng mà ý là nếu mà chọn format như này á thì chưa, bọn tôi chưa làm tới.

Thuận: Cái format nhớ Phòng Giáo dục và Đào tạo đề kiểm tra định kỳ mới á xong rồi phần 1 phần 2 phần 3 cái đó ông lấy ở đâu?

Đức: Cái format đó là khi mà bọn tôi bấm theo mấy này nè thì nó có thể thì nó sẽ tự auto là nó hiện ra nhưng mà ông vẫn có thể sửa lại ở trên đó nữa. Thì bọn tôi chỉ bình thường là mấy cái đề thi thì nó như này thì bọn tôi yêu cầu là bọn tôi sẽ để cứng nó vậy thôi còn người dùng mà muốn sửa đổi thì người ta chỉ cần sửa tên hay là sửa gì đó thôi.

Người phản biện 1: Rồi ở đây tôi thấy là ở đây nó có phân loại: Biết, Hiểu, Vận dụng. Thì là cái câu hỏi sau khi nó gen ra hay nó fetch gì á thì làm sao để ông biết là làm sao để nó phân loại coi là cái nào là Biết, cái nào Hiểu với cái nào là Vận dụng?

Thuận: Ừ có thể là dùng LLM nhưng mà nếu dùng LLM á thì cái regulation... Nhưng mà ý là nếu như vậy thì ban đầu có một cách để ấy hơn là có một cái bộ rubric. Ý là có rubric á kiểu phân loại câu hỏi nào mà có thể đọc thay vì phải dùng LLM coi lu bu á. Hiện tại đang dùng LLM thì là kiểu đề xuất thêm giải pháp mà nó hiệu quả hơn thôi.

Đức: Tại rubric á nếu mà để mà nói trong sách giáo khoa thì nó sẽ yêu cầu cần đạt đúng không? Thì cái Biết này nó sẽ là cái phần yêu cầu cần đạt đó. Hồi trước là trong những cái phần mà abstraction hay gì không nhớ lắm là bọn tôi có nói là có đưa ra một số ví dụ ví dụ ông đọc từ ngữ liệu đó ông có thể nhận ra luôn thì đó là Biết. Còn từ cái ngữ liệu đó mà ông có thể hiểu theo... xong là ví dụ mà từ cái phần mà ngữ liệu đó mà ông có thể gọi là liên hệ để ông giải thích một sự kiện nào đó thì nó sẽ là Hiểu. Còn Vận dụng á là ông có thể phân tích nó ra theo hướng mà ông hiểu luôn. Đó hồi trước là có nói như vậy.


#### 2.4. Kiến trúc Fallback đa mô hình và vấn đề lỗi định dạng khi Export (Word vs. LaTeX)

Người phản biện 1: Nãy giờ á là ông mình dùng LLM cũng nhiều đúng không, là để gen đề, fetch thông tin nè rồi xong để phân tích coi là nó thuộc loại nào nè... Thì giả sử mà nói hồi nãy là ông bảo là có rất là nhiều cái phương án rollback (fallback) đúng không? Thì là từng cái nhiều cái key API để rollback á. Nhưng mà giờ từng cái này nè giả sử như cái việc fetch thông tin trên mạng về đi thì nó rất là kiểu dùng ít á thì ông có kiểu có model riêng cho nó không hay là ông cứ dùng chung một model khi nào nó hết cái này thì nó đi xuống, là tất cả đều có cùng một cái cổng để gọi LLM?

Đức: Cái kiến trúc của bọn tôi á thì hiện giờ nha, do chưa có cái... cái Qwen kia thì khả năng mà lỗi nó rất là ít, rất là thấp luôn. Nên là bây giờ chủ yếu là xài cái CLI á, tức là cái giao diện command line của con Antigravity á. Thì tỷ lệ lỗi của nó sẽ thấp hơn thì đương nhiên là thông tin của nó sẽ nhất quán hơn. Đó xong là tầng thứ hai á khi mà cái đó nó lỗi hoặc hết token rồi thì mới xuống dưới là các cái Gemini API á thì nó mới bắt đầu nó... hết thì hoặc là lỗi thì nó mới gọi lại con kia.

Người phản biện 1: Là cái của ông là cũng có kiểu gọi là export ra kiểu file để in ra bản cứng luôn đúng không?

Đức: Có có export. Nhưng mà nhược điểm á là những cái này nè là nó sẽ lúc mà export ra thì nó sẽ bị trôi, bị nhảy. Chỉ có công thức á thì nó vẫn giữ được, đó còn cái phần trên này nó sẽ bị nhảy. Thì ông nghĩ vấn đề nó nằm ở đâu? Vấn đề à? Thôi tôi chưa phân tích, tôi thấy cái này nó chưa quan trọng tới mức đó.

Thuận: Thật ra vấn đề ở đây là tôi định hỏi một cái là mấy cái công thức toán này là thường là mình dùng Markdown để mình làm đúng không? Thì mình làm Markdown đó là cái này là ông đang bỏ nó vào một cái tool Markdown để nó export ra hay là ông vẫn đang là convert nó về Word rồi ông export ra?

Đức: Convert về Word rồi export ra.

Thuận: Thì tôi nghĩ là mấy ông có thể là kiếm một cái tool nào đó để export Markdown ra luôn thì khả năng là nó vẫn giữ được. Cái Anaconda á, nếu mà mày export ra thì nó giữ hầu hết mấy cái đồ các kiểu á. Hoặc là dùng LaTeX! Giả sử ông dùng LaTeX đi thì ông cái đó thì nó sẽ dễ hơn vì ông xuất cái code LaTeX ra thì nó sẽ... tôi nghĩ là nó có thể là giữ được cấu trúc khá tốt thay vì là ông bỏ nó sang Word. Tại vì đổi từ như mấy cái này là ông dùng hoặc dùng LaTeX thì còn gì nữa, kiểu mấy cái phân số này nè là dùng LaTeX. Đó, mình dùng LaTeX rồi xong mình giữ LaTeX từ đầu tới cuối thay vì export ra Word á thì nó bị lỗi format đồ thì không nên. Có nghĩa là dùng LaTeX luôn.


#### 2.5. Nhận xét & Góp ý của Giảng viên hướng dẫn (Lần 1: UI/UX, Progress, Gắn nguồn & Kiến trúc)

Giảng viên: Các bạn có ấn tượng là nó cùng một... cái cảm giác một cái sản phẩm không? Nó giống như là từng cái trang đó các bạn làm riêng. Nó không phải là một cái web thống nhất. Nó thiết kế lại... cái giao diện sao cho nó có cái tính thống nhất, cái tính đồng nhất. Bên này là bạn làm một cái ma trận...

Đức: Ví dụ bọn em ở đây có một cái ma trận Toán 12 thì nó là sẵn sàng... Nó sẽ nhiều câu nhiều mức độ khác nhau. Thì ví dụ mà cái phần này thì có thể chia theo ví dụ như là có thể custom được cái cột điểm và cái tỷ lệ điểm ở đây luôn, custom ở đây được luôn. Thì khi mà bấm soạn đề theo ma trận thì nó sẽ đi thẳng qua đây rồi nó sẽ sinh ra câu hỏi. Nhưng mà đợi hơi lâu nha... đúng rồi, chạy thì nó hơi lâu.

Giảng viên: Thì trong quá trình đợi đó chúng ta có thể thêm được cái progress của cái con assistant đang làm gì không? Kiểu như bạn biết là cái con AI nó khi nó chuẩn bị phản hồi nó sẽ rất là lâu. Thì thường nếu bạn dùng Gemini thì nó sẽ không có đợi các bạn đợi lâu đến như vậy, nó sẽ hiện lên là tôi đang làm cái gì đó. Thì các bạn có nghĩ đến việc là trong cái quá trình mà nó sinh câu hỏi đó ví dụ các bạn có thể ghi là nó đã sinh câu hỏi tới mục nào của ma trận. Okay thì nó sẽ giảm bớt cái cảm giác chờ đợi của user.

Giảng viên: Thì ý là Google Docs cũng được nhưng mà vấn đề nó cái style, cái theme, cái format của nó đó... cái kiểu như cái cảm nhận khi nhìn vào của cái này nó khác cái cảm nhận khi nhìn vào của cái trang ma trận hồi nãy. Cho nên là không phải là vấn đề là các bạn thiết kế nó cái này theo Google Docs thì nó sẽ khác này kia các kiểu. Cho dù là nó là Google Docs, các bạn nhìn vào các bạn nhớ Google Docs, Google Sheets, Google Slides không? Nó là ba cái tính năng, ba cái web app riêng biệt, nhưng các bạn nhìn vào các bạn có cảm nhận nó là một cái bộ framework. Còn ở đây thì nó là một... nó thể hiện cái ma trận, nó thể hiện cái đề nhưng mà nhìn vào nó đang là hai cái trang riêng biệt. Các bạn cần phải khiến cho nó có cái gì đó nhìn vào nó tương tự nhau. Thực ra thì nếu như các bạn dùng AI thì trên mạng nó có đầy mấy cái skill liên quan tới thiết kế UI để các bạn làm sao cho nó thứ nhất là nó tiện lợi cho con người và thứ hai là nó có cái theme chung giữa các cái trang khác nhau của cái này. Còn nếu như mà không có cái skill đó thì nó sẽ bị phân mảnh ra giống như thế này.

Giảng viên: Mình có cái tính năng là gen xong câu nào thì hiện câu đó chưa? Hay là nó phải gen hết thì nó mới hiện ra? Thì ý là nếu như mà mình gen theo kiểu tuần tự hết xong câu này rồi tới câu kia thì mình nên hiện ngay khi nó xong luôn để cho người ta thấy được và người ta có gì user người ta đọc trước.

Giảng viên: Kéo kéo lên trên cùng đi, mình hạn chế để mấy cái này nó sẽ hơi... không, cái mấy cái tổ chuyên môn à, mấy cái đoạn đó thì nó dính tới đơn vị này kia các kiểu thì nó sẽ hơi khó. Ha. Cho nên là thường là chỉ khi nào mà export chẳng hạn thì chúng ta mới để mấy cái thông tin đó vào, thay vì là chúng ta hiện lên trên trang web của mình. Tại vì nếu như mà hiện lên trên trang web của mình thì người ta sẽ kiểu như... nói về mặt pháp lý thì người ta associate cái trang web của mình với lại các đơn vị đang hiển thị trên này. Ví dụ 'Đề minh họa Bộ Giáo dục' thì nó sẽ khó à. Còn khi mà export ra thì nó là một cái file doc riêng rồi, thì khi đó nó không dính dáng tới mình nữa thì các bạn có thể thêm những cái đó vào thì được. Thì đó cái lưu ý.

Giảng viên: Rồi ở đây thì nó có hiện ra là câu nào câu đúng không? Ví dụ câu 1 này nè, nó có... à đáp án đúng không? Ở dưới là lời giải thích hả? Giải thích cho cái đáp án đó hay nó là cái quá trình step-by-step solution? À giải thích tại sao đáp án nó đúng đúng không? Nhưng mà thầy thấy nó đang render không được. Đúng không, nó chưa render được cái đoạn đó. Ở đây nó sinh theo Markdown hay nó sinh theo LaTeX?

Đức: Markdown.

Giảng viên: Ở trong cái phần gợi ý thao tác tiếp theo là cái gợi ý đó là các bạn gợi ý theo kịch bản hay là gợi ý để cho con AI nó gợi ý tự do? Đúng rồi, cái đó là các bạn gợi ý theo kịch bản hay là các bạn để cho con AI nó tự gợi ý?

Đức: Cái này gợi ý theo format sẵn luôn.

Giảng viên: À tức là cố định đúng không? Tại vì nếu như cố định ở đây thì thấy là có 'Viết lại câu 1'. Thì nếu như mà cố định thì nó sẽ hơi... bây giờ bấm vào câu khác thì nó có thay đổi thành viết lại cái câu đó không? Rồi tức là với một cái câu đó thì nó có cái gợi ý tiếp theo để thao tác tinh chỉnh cái câu đó.

Giảng viên: Rồi nó có cái quá trình giải độc lập đúng không? Thì mình có thể hiện cái kết quả của cái giải độc lập đó không hay là mình chỉ confirm nó là đúng là đúng rồi? Thì đó nếu như mà ở cái giao diện đáp án nếu được thì bạn có thể display cái lời giải lên. Ví dụ như là đối với cái con ra đề thì nó giải như thế nào, với cái con giải độc lập thì nó giải như thế nào, thay vì chúng ta chỉ thể hiện cái này. Các bạn hiển thị thành hai cái box song song với nhau: hiện ra lời giải của cái con ra đề, hiện ra lời giải của cái con độc lập để... thì khi đó là người giáo viên người ta đọc vào thì người ta thấy nó thuyết phục hơn. Tại vì giải độc lập thì bạn cũng đã giải rồi thì nó có kết quả, nó có lời giải rồi thì vì sao chúng ta không tận dụng đó để hiển thị lên? Thì đó là cái lý do.

Giảng viên: Rồi ở dưới cái góc bên phải dưới nó là có cái gì vậy? Không, cái khung á cái khung á, cái đó là gì Đức? Nguyên cái khung, nguyên cái khúc đó đó... gắn nguồn gắn nguồn! Mà nó là nguồn chung chung hay là nguồn cụ thể ví dụ như là cụ thể là refer tới trang nào luôn?

Đức: Bọn em là lấy theo chương thôi.

Giảng viên: Thì tôi nhắc thử xem nếu như mà mình sâu hơn, ví dụ như là cái câu này nó xuất phát từ cái form của câu nào trong các cái bài tập của sách giáo khoa chẳng hạn, hoặc là cái câu này nó xuất phát từ cái kiến thức của cái đoạn nào trong cái chương đó chẳng hạn. Thay vì mình để chung cái chương thì thử mình breakdown nó xuống sâu hơn được không? Thì nếu được thì kiểu như là thầy tưởng tượng là nó sẽ có một cái reference các bạn nhấn vào trong đó, nó hiển thị ra được cái chỗ của sách giáo khoa đang nói về cái đó. Thì nó trực quan.

Giảng viên: Tại sao các bạn phải làm lại một cái hệ thống mà nó có rất là nhiều cái hệ thống khác đã làm điều đó rồi? Ví dụ như là push lên Moodle, ví dụ như là push lên các cái hệ thống như là Google Classroom. Đúng không, chúng ta đã có cái kênh delivery sẵn rồi. Nếu như mà cái lõi của chúng ta nó không phải là cái delivery đó thì đâu cần chúng ta phải làm lại. Các bạn reuse lại cái gì có sẵn, chúng ta chỉ tập trung vào cái phần lõi của mình thôi. Cái trọng tâm của một cái sản phẩm nó không nằm ở cái việc nó nhiều tính năng, nó nằm ở việc là tính năng cốt lõi của nó có được xây dựng và hoàn thiện một cách hoàn chỉnh. Chứ bây giờ bạn làm nhiều tính năng mỗi tính năng nó một ít và nó không tới đâu cả thì rất là khó để người dùng người ta dùng sản phẩm của mình. Chỉ cần đầu tư vào một cái tính năng trọng tâm mà các bạn làm được cho nó tốt. Còn cái tính năng khác mình có thể connect tới những cái khác. Có lý do mà ChatGPT hay là Claude này kia nó không có tự làm hết mọi thứ, nó vẫn connect tới những cái khác là nó như vậy, không làm những cái gì đã có rồi, nó chỉ làm cái trọng tâm nhất của nó. Thì giờ mình cũng học như vậy: cái gì đã có rồi thì mình push qua đó.

Giảng viên: Về coi lại nha, nãy giờ là... nãy giờ là cái ma trận là nó bị lỗi nè, rồi qua đây thì nó cũng xem xét lại cái việc hiển thị cái progress.

Đức: Cái này bọn em ban đầu em tính về cái model á thì em định là dùng bốn lớp: là cái lớp đầu tiên bọn em muốn dùng là cái Antigravity mà nó là dạng kiểu gọi PowerShell á thầy, là cái đó sẽ là lớp đầu tiên. Sau đến lớp thứ hai nó sẽ là API DeepSeek bọn em mua qua bên thứ hai... nhưng mà hiện vừa mới ngày hôm qua thì cái web nó đang bị trục trặc bị die là tụi em không gọi được tiếp nữa. Còn thứ ba là bọn em sẽ dùng key API của Gemini free á thầy. Còn cái thứ tư á là bọn em hồi trước thì bọn em có một cái server Linode là nó có khoảng 20GB VRAM để bọn em sử dụng model Qwen, để bọn em dùng cái model Qwen đó để dùng cho cái này và cái server đó bọn em cũng có thể dùng để đẩy những cái dữ liệu, những cái key lên trên những cái server đó luôn. Rồi ban đầu em tính là sẽ nó sẽ thử từng model là model này được, không được thì nó mới xuống tới tầng xuống dưới. Nhưng mà tại vì nó là cái vấn đề mà kiểu không có sự ổn định ở giữa bốn model á thầy, khi mà bọn em chắc chắn rằng là bốn cái đều ổn định thì bọn em theo cái hướng là sẽ chia ra kiểu tách này: cái task mà để giao tiếp với lại user sẽ là model này, cái task để tạo đề sẽ là một model khác, cái task để OCR đọc hình ảnh hay là đọc ma trận thì sẽ là một model khác. Em đang định theo hướng như vậy.

Giảng viên: Thường là chúng ta sẽ có một cái kết hợp chứ không phải là chia giống như vậy. Nó kết hợp cái fallback hồi nãy bạn có nói và cái việc chia theo role như vậy. Là mỗi một cái role thì nó sẽ có một cái chuỗi fallback tương ứng với nó. Các bạn chọn ra các cái model nào nó phù hợp cho cái role đó. Xong rồi ưu tiên những cái nào nó chất lượng hơn và khi mà nó bị die thì mình fallback xuống dưới. Thì thay vì là mình chỉ dùng một chuỗi hay là một role nó chỉ có một model, thì chúng ta chia thành các cái role mà trong mỗi cái role đó nó có một chuỗi thì nó sẽ đảm bảo cái tính availability tốt hơn. Chứ bây giờ lỡ mà một cái provider nó die thì cái tính năng tương ứng của bạn nó cũng không hoạt động được. Với lại thông thường thì nếu mà dùng mạng trường thì mấy cái API nó bị bóp dữ lắm cho nên là nếu được thì demo mà tốc độ nhanh thì có thể dùng qua 4G. Chứ mạng Wi-Fi của trường dính cái IP thì nó lag chậm lắm.

Giảng viên: Rồi kệ đi bây giờ qua cái ví dụ cái đề minh họa hồi nãy bạn export thử. Sao hồi nãy cái đề gốc thì nó có các cái title, cái header nó rất là đẹp nhưng mà chúng ta export ra nó thành như thế này? Thì cân nhắc xem lại cái chỗ export để cho nó phù hợp hơn. Rồi okay thì nhìn chung là ổn rồi. Nãy giờ là các nhóm khác người ta có dùng thử người ta có feedback gì chưa? Rồi okay, cảm ơn nhóm em.


#### 2.6. Phản biện vòng 2: Thảo luận với nhóm phản biện tiếp theo (Nguồn dữ liệu môn Xã hội, kiến trúc 4 lớp và chấm điểm)

Đức: Nó sẽ tự sinh ra nhưng mà thường á nguồn là tụi tôi gắn về sách giáo khoa luôn. Đây nè. Tụi tôi có nè nó có chèn cả mấy cái ví dụ lớp 9 đây sách giáo khoa nè, đó nó sẽ có cho sách Kết nối tri thức, lớp các kiểu luôn. Đó là sẽ có theo y chang như sách giáo khoa luôn á, nó có kèm cái trang này nọ nữa. Là thường nó sẽ theo sách giáo khoa, cái form sách giáo khoa, cái form chuẩn của Bộ Giáo dục 2018 á chứ nó không phải là tự gen ra theo ý nó.

Người phản biện 2: Rồi, lúc mà giờ tôi ôn thi đi, tôi cũng hay lên AI tôi kêu nó tạo đề cho tôi á nhưng mà tôi cảm giác mấy cái đề nó tạo nó kiểu không được mới, nó cứ ý là tôi đưa cho nó một cái đề tham khảo xong rồi mấy cái đề sau nó gen ra nó sẽ kiểu nó lặp đi lặp lại những cái dạng đấy. Thì cái tính mới, cái tính sáng tạo trong cái đề...

Đức: Vậy thì ông không cần tích vào những cái này là được, nó sẽ không dựa theo những cái này để nó làm. Ông chỉ up mỗi cái ma trận lên thôi và ông kêu ông chat với nó tạo theo cái ý của ông nó sẽ tạo, nó sẽ tạo ra mới luôn.

Người phản biện 2: Mấy bài hình học thì sao ví dụ đi, kiểu ông làm kiểu thường ấy ông làm bài xong rồi tới lúc đi thi á đề sẽ cho một cái dạng hình siêu lạ siêu đặc biệt luôn ấy. Nó có ra được với cái dạng lạ lạ đặc biệt đâu?

Đức: Được, nó ra luôn á. Ban đầu á là nó ra được cái hình đúng không? Tôi được chỉnh cái hình đó luôn á. Ví dụ nó ra một cái hình tròn xong rồi nó ra tiếp tuyến rồi các kiểu các tuyến không, là tôi sẽ bẻ cái tiếp tuyến ra theo hướng này hướng này hướng này các kiểu được luôn á. Có AI mà, tự AI gen ra mà.

Người phản biện 2: Mà bọn ông làm cái phạm vi là đầy đủ các môn?

Đức: Đúng rồi, đang hướng đến tất cả các môn luôn. Nhưng mà bên Tiếng Anh là nó đang chưa có phần của cái dạng đề mà kiểu fill in the blank á, ừ chưa có cái dạng đó. Với lại cũng đang muốn mở nếu như mà làm kịp những cái này á thì sẽ mở rộng bên Tiếng Anh là tạo ra những cái file nghe mà tự làm luôn á. Hiểu không? Là tụi tôi sẽ lấy ông biết cái mà một cái ví dụ có mấy cái như VietTTS / VieNeu-TTS của cái ông anh gì đó làm về tiếng giọng của người Việt mà AI không? Thì tôi sẽ dùng những cái giọng đó để tôi lấy về tôi tạo những cái file nói file nghe để thi Tiếng Anh ra luôn.

Người phản biện 2: Ví dụ mấy cái môn khó như kiểu là mấy môn Lịch sử đồ ấy thì sao? Ý là tôi cảm giác Lịch sử, Địa lý, Ngữ văn là những cái môn không khó để sinh đề... Tại vì tôi cảm giác Lịch sử là ông sẽ phải có nhiều, cái con của ông nó phải biết nhiều hơn ấy là bên trong sách giáo khoa?

Đức: Lịch sử, Địa lý là nó dựa vào những cái tài liệu có sẵn chứ nó đâu được bịa. Mà những cái tài liệu có sẵn thì chỉ cần đọc tài liệu nó sinh thì tôi thấy nó dễ mà.

Người phản biện 2: Cái lượng tài liệu ông phải cung cấp nó cũng phải đủ nhiều để nó bao quát được hết.

Đức: Đúng rồi, ban đầu cái server là có hết sạch tất cả luôn á là tôi up hết tất cả đầy đủ tất cả luôn. Nhưng mà tại vì cái vấn đề là tạo đề thi là từ lớp 1 đến lớp 12 thì nó phải nằm kiến thức của nó phải nằm trong lớp 11 đến 12 chứ nó đâu có thể nào mà đi ra ngoài kiến thức được. Nên cái đó là cái dễ á, chỉ cần nó nằm trong 11-12 thì những kiến thức đó nó có sẵn chỉ việc đọc và sinh đề thôi. Ý là chỉ khác về cái cách nó đặt câu hỏi, cách mà nó đưa ra những cái câu hỏi thôi à.

Người phản biện 2: Nó có chấm cho mình luôn không? Nó có chấm điểm không?

Đức: Có, có chấm luôn. Môn Văn thì chắc chưa đâu nhưng mà về cái này nó sẽ ví dụ cái này thì nó sẽ có đáp án. Có hai chế độ: một là đề, hai là đáp án, bật đáp án nó sẽ hiện vậy. Đấy. Đúng rồi tụi tôi còn có cả tính năng là nó tạo đề rồi thì nó có nó sinh ra cho mình cái barem để cho giáo viên chấm luôn á.

Người phản biện 2: Tức là nó là một ứng dụng cho cả giáo viên và cả học sinh?

Đức: Đúng rồi, nhưng mà tôi đang hướng đến là giáo viên nhiều hơn là học sinh.

Người phản biện 2: Nhưng mà tôi thấy môn Văn nó chấm có cảm tính nhiều hơn là...

Đức: Mấy câu nói về lý thuyết đúng không? Còn mà chấm mấy bài văn nghị luận đồ này nọ thì nó vẫn dùng barem được. Barem thì nó vẫn có kiểu phải chứng minh được cái này cái này cái kia thì nó vẫn okay nhưng mà có một số cái vẫn phải tự chấm tay, kiểu chấm theo ý á.

Người phản biện 2: Tức là phải về làm thêm. Nói chung là tụi tôi chưa hoàn thành lắm tại cái chỗ này nhìn đề nó in ra đẹp vậy đúng không nhưng mà lúc export ra nó ra vậy nè...

Người phản biện 2: Ông có dùng LaTeX để viết không? Ý là mấy cái môn như kiểu Toán ông phải dùng LaTeX để ông viết mà đúng không?

Đức: Đúng rồi, phải sinh ra dùng LaTeX / Markdown. Đang bị vướng ở cái này thì cái phần này tụi tôi chưa chú trọng lắm, tụi tôi bữa giờ tụi tôi chú trọng là về cái phần kết nối AI này để cho nó LLM nó sinh ra được nè.


#### 2.7. Thử nghiệm sinh đề thực tế, giải pháp mô hình mới & trao đổi cuối buổi với nhóm bạn (Giang, Thọ)

Người phản biện 2: Bây giờ ông phải thử đi tôi xem với, ý là ông kêu nó tạo cho tôi một cái đề 5 câu vừa toán hình vừa toán xác suất siêu khó! Siêu khó phẩy khó! Cực kỳ khó đấy, hóc búa vào đấy!

Đức: Ông muốn cái gì? Tôi muốn một đề toán có toán hình và toán xác suất siêu khó và vẫn trong khuôn khổ lớp 12 kiểu đề thi đại học ấy, giống kiểu năm 2018 á. Okay chạy được không? Chậm quá! Không biết có chạy được không cái này nó đang bị hên xui á...

Người phản biện 2: Có khi nào mà nó kiểu nó vô tình mà nó sinh ra một cái câu mà... đáp án nó sẽ không được rõ ràng không? Đáp án nó vẫn lại cái tranh cãi ở trên cộng đồng ấy?

Đức: Chưa thử tới mức đó. Cái này tôi cảm giác cái này chắc mới 30% so với cái... Nó đang bị vướng nhiều quá. Bên bọn tôi cũng vậy, cũng đang vướng nhiều cái, đang phải tối ưu lại.

Giang: Trình bày cho Giang đi! Trình bày đi trình bày làm sao để tải cái app... Đây giờ làm sao để mình dùng được nó?

Đức: Cái này đang bị lỗi chưa chạy được á, cái soạn đề theo ma trận... Bên đó cũng hên xui. Mở qua cái trang ở giữa... hết ngân sách gọi AI. Còn cái này là cái đề mà thử dùng AI sinh trước sẵn ở nhà rồi nó sẽ ra như này nè.

Giang: Cái này chỉ mới là có đáp án thôi, nó không có lời giải chi tiết...

Đức: Đúng rồi, nó đang bị như cũ là nó sẽ hiện nguyên cái barem chấm thi ở phía dưới cùng luôn á. Nhưng mà nó đang bị một cái là nó hiện cái Markdown á. Đây nè chỗ hướng dẫn giải nè đúng không ta? Ừ đúng rồi, nhưng mà nó vẫn hơi bị lỗi chữ để cái này về phải về sửa lại. Cái này chưa full. Nó giống y chang cái đề và đáp án đó đó, kiểu mình click nó sẽ đưa về dạng này dạng kia á. Đó thì nó mình sẽ thêm một cái nút nữa là cái nút đáp án do AI, do hai con AI sửa. Một con AI nó sẽ dùng để tạo đề thì chính nó cũng phải tự giải lại luôn, và sẽ dùng thêm một con nữa để double check lại nữa. Muốn chắc hơn dùng ba con luôn.

Giang: Đầu tiên mới vô thì trang đầu tiên là... kho đề là kho đề của tôi?

Đức: Ừ kho đề của mình. Ngân hàng là những cái câu hỏi gộp lại. Phòng thi là thi trực tiếp trên này luôn đúng không? Đúng rồi nhưng mà thầy đang kêu là đang bị... nó bị dư. Cái này tính năng bổ sung thôi, nên là có thể là tụi tôi sẽ bỏ cái này.

Giang: Mấy ông dùng thư viện... mà nó bị cái là mấy năm nhà phát triển không update nữa. Ý là khi nào mà cào không được á nó mới báo lỗi.

Đức: Có khi là các cậu ấy sẽ nấu lại...

Giang: Thấy nó đang bị nhiều... cái giao diện nó đang bị nhiều nút quá. Thì ý là như này nghĩa là mình xong rồi mình đánh dấu, phải đánh dấu vào đây nè...

---

## PHẦN II — HIỆN TRẠNG MÃ NGUỒN (177b286), CẬP NHẬT MỚI & ĐỀ XUẤT KẾ HOẠCH THAM KHẢO

> **Lưu ý cho Astra:** Toàn bộ phân tích mã nguồn, phân loại P0/P1/P2, 21 hạng mục (A1–A6, B1–B6, C1–C6, D1–D3) và bảng chia Wave dưới đây là **bản soạn tham khảo của điều phối viên trước**. Astra hãy tự đọc code/chạy rà script thực tế trên 177b286 để kiểm chứng và **toàn quyền giữ nguyên, sửa đổi hoặc thay thế bằng kế hoạch tốt hơn** với tư cách Orchestrator chính thức.

### 0. Cập nhật mới nhất (02/12/2026 · 13:47) & Cấu trúc 3 nhánh chuẩn trên GitHub

1. **Key API DeepSeek đã hoạt động trở lại:** Từ thời điểm cập nhật này, kênh **DeepSeek API đã chạy lại bình thường** (hết lỗi cổng die ở buổi Workshop), cho phép Astra bật lại và kiểm chứng thật giải độc lập **chéo họ model** (`AGY CLI / Gemini ↔ DeepSeek API`) cũng như chuỗi fallback 4 tầng (`AGY → DeepSeek → Gemini → Ollama`).
2. **Đã dọn sạch 8 nhánh cũ rối rắm thành ĐÚNG 3 nhánh rõ nhiệm vụ trên GitHub** *(lịch sử 2 nhánh cũ chưa gộp `ban-test` và `codex/kiem-thu-ban-thu-13` được lưu bảo hiểm vào tag `luu-tru/ban-test-2026-11-22` và `luu-tru/kiem-thu-ban-thu-13`)*:

| Tên nhánh trên `origin` | Vai trò & Nhiệm vụ cố định | Quy tắc làm việc |
| :--- | :--- | :--- |
| **`main`** *(Mặc định)* | **Bản Chính / Ổn Định / Demo & Nộp Đồ Án** — Chứa code đã hợp nhất sạch và vượt qua 100% Gate kiểm thử (`pytest`, `node --test`, `ruff`, `ty`, `check-team`). | Không code thử nghiệm trực tiếp; chỉ merge vào `main` sau khi 2 nhánh phát triển đã qua kiểm định. |
| **`phat-trien-ai-backend`** | **Nhánh Backend, AI & Xuất bản** — Chuỗi 4 tầng (`AGY → DeepSeek → Gemini → Ollama`), giải độc lập chéo họ `B2`, grounding NotebookLM & bộ lọc GDPT 2018 nhiều môn `B1`, Rubric `B3`, tối ưu tốc độ sinh đề dài `B4`, xuất Moodle XML / Word / LaTeX / PDF (`B5`/`B6`/`L06`), OCR `C4`, thử tải & rà phụ thuộc (`D1`/`D2`/`L05`). | Làm việc chủ yếu trong `backend/`, `scripts/` và tài liệu/test backend; merge về `main` khi xanh toàn phần. |
| **`phat-trien-ui-ban-soan`** | **Nhánh Giao diện Bàn soạn, Editor & Trợ lý Chat** — Sửa lỗi P0 (`A1` hết lặp 3 khối lời giải & ẩn Markdown thô, `A2` không đè cột phải `1280×720`, `A3` `.source-chip`, `A4`/`V3` khổ hẹp/mobile, `A5` `docs-controls-browser.mjs`, `V2`/`V4` toast & ô chọn phông, `A6` soạn thảo mượt), tinh gọn nút thẻ câu & đồng nhất thẩm mỹ (`B6`), UX chọn lời giải Model 2 & khung nguồn NotebookLM. | Làm việc trên HTML/CSS/JS thuần ở root (`app.js`, `workbench.js`, `editor.js`, `reference.js`, `mvp.js`, `matrix-*.js`, `assets/*.css`, `tests/*.mjs`); giữ `!important < 30`. |

### 1. Hiện trạng mã nguồn & kết quả kiểm định đã có trên `177b286`

#### 1.1. Những gì đã gộp và triển khai xong ở vòng 1
1. **Hợp nhất 4 luồng code sạch về 1 nhánh (`codex/ban-thong-nhat-sau-workshop`):**
   - Bản `codex/hop-nhat-thuan-tu` (`252831e`: gọn nút bàn soạn & ngân sách thời gian).
   - PR #51 `codex/cai-tien-sau-workshop` (`65f68a4`: 4 Wave — Blue Whale Pro Sáng/Tối, SSE `previewQuestions`, lời giải 2 chế độ, nhảy trang nguồn, Word NĐ 30/2020 + OMML, `CircuitBreaker` phân vai 4 nhóm model, Google Classroom/Forms `.gs` + CSV).
   - 6 commit Codex cục bộ (`09fee2f`: xoay nhiều khóa Google AI Studio cùng model, AGY `--input-format stream-json` + `step_update`/`text_delta` + buffer 2 MB, giữ tài liệu scan & danh mục 35 học liệu trường học).
   - Bản `codex/ban-thu-13` (`42af707`: chuẩn hóa 100% AGY CLI `gemini-4-hydrogen-medium`, kênh ưu tiên `"agy"`, cô lập routing AGY khi `routes == "agy"`, bóc JSON bọc kép và nhận `"ok đưa vào đề đi"`).
   - *(Đã cố ý loại trừ PR #50 `codex/kiem-thu-ban-thu-13` vì chỉ chứa tài liệu & tệp khóa tạm `~$*.docx`; chỉ lấy các lỗi kỹ thuật `L01–L04` để theo dõi và sửa trong mã nguồn.)*
2. **Các thay đổi W1–W9 & ổn định Chrome vòng 1 đã nằm trong `177b286`:**
   - **W1 (Khung nền):** Toggle `Khóa nguồn` (`strictTeacherOnly`), chế độ `Dùng tài liệu ngoài thay SGK` (`curriculumMode: "custom_source"`), lọc từ khóa Toán cũ (`số phức`, `số ảo`, `môđun số phức`, `phương trình bậc hai trên tập số phức`) khi ở `gdpt2018`.
   - **W2 (Khung nền):** Gắn trường `independentCheck` và render hộp 2 cột `.dual-solution-grid` chế độ Giáo viên; lọc sạch 100% `independentCheck` ở mọi đầu ra Học sinh (`share_snapshot.py`, `word_export.py`, `latex_export.py`, `local_documents.py`).
   - **W3 (Một phần):** `renderMarkdownKatexHTML()` render Markdown + KaTeX an toàn cho `.solution-short-preview`, `solutionSteps`, `rubric`, `dual-solution-grid` và `previewQuestions` *(vẫn còn lộ ô `<textarea>` Markdown thô ngay dưới phần preview — xem lỗi `A1`)*.
   - **W4 & W5:** Mặc định ẩn `.school-column` trên web kèm nút `[data-action="toggle-web-admin-header"]` (giữ chỉnh header cho bản xuất); gọn top-rail còn 4 nút lõi + dropdown `Mở rộng` (`.teaching-nav-menu` giữ 2 nút trên `#home`/`#teaching-tools`, thêm `Phân tích` trong workspace).
   - **W6 (Nền):** Tạo `backend/src/mach_backend/latex_export.py` và nối `POST /api/export/latex`, thêm nút tải `.tex` Học sinh/Giáo viên trong hộp thoại Xuất đề.
   - **W7, W8, W9 & Gate 1:** SSE phát `matrixTopic`/`matrixLevelLabel`; vá `L01` (`.mjs` MIME trên Windows), `L02` (placeholder tự luận không dính vào `stem`), `L03` (`Ctrl+Z`/`Ctrl+Y` cục bộ trong TipTap/ô nhập liệu); chip gợi ý động `#workbench-quick-chips`; sửa race preflight xuất đề (`mvp.js`), thêm cache LRU dựng công thức/hình (`export_assets.py`), cleanup Chrome/FastAPI (`t6`/`t7`).

#### 1.2. Mốc kiểm định đã chạy thật (không bịa/ngoại suy)
- **Sau sửa mã cuối (`9c80592`):**
  - Python (`backend/`): `uv sync --frozen`, `ruff check .` (0 lỗi), `ruff format --check .` (163 tệp đạt), `ty check src` (0 lỗi), `uv run --no-sync pytest -q` -> **1.289 passed, 5 skipped** *(5 ca skipped cần `--smoke-ollama-model`)*.
  - JS & Team Plan (ở root): `node --test --test-timeout=120000 "tests/*.test.mjs"` -> **363 passed, 0 failed, 0 skipped**; `node tests/teaching-tools-menu-browser.mjs` -> **PASS**; `node scripts/check-team.mjs` *(chạy lại cả trên `177b286`)* -> **`Team plan OK`**.
- **Chạy thật trước bản vá 1 dòng prompt `9c80592` (`39665af`):**
  - Sinh đề sống bằng `agy.exe 1.5.21` (`provider=agy`, `model=gemini-4-hydrogen-medium`, `--input-format stream-json`) qua `POST /api/exams/{id}/agent/auto-create` thành công đủ 3 pha (`M03_EXAM_BLUEPRINT` 62,23s -> `M04_GEN_STANDARD` 64,59s -> `M06_BLIND_SOLVE` 50,61s), trả 2 câu MCQ có `source.quote` & `independentCheck`; xuất `.docx` & `.tex` bản học sinh **0% rò rỉ**.
  - Chụp Chrome `1280×720` Sáng/Tối (`0` pageErrors/consoleErrors) — nhưng phát hiện các lỗi UI mới `A1`, `A2`, `A3` khi soi ảnh thực tế.

---

### 2. Tài liệu, Script & Bằng chứng Astra cần xem trước khi lên kế hoạch

#### 2.1. Tài liệu quy ước & bối cảnh trong repo (bắt buộc đọc)
- Quy ước dự án & kiểm định: `AGENTS.md`, `docs/team/README.md`, `docs/team/ROLES.md`, `docs/architecture/PYTHON_MIGRATION.md`
- Bản bàn giao liên phòng: `docs/context/README.md`, `docs/context/LY_THUYET.md`, `docs/context/THUC_HANH.md`
- Yêu cầu đồ án & bằng chứng CT-01…CT-06: `docs/course/README.md`, `docs/course/BACKLOG_CT.md`, `docs/course/EVALUATION.md`
- **Biên bản / Script Review Workshop nguyên bản:** Nằm ngay tại **PHẦN I** ở đầu tài liệu này (trích 100% nguyên văn từ tệp Word gốc, không tóm tắt lược bỏ).
- Đánh giá người dùng mới & thực nghiệm AI/OCR trên Windows: `docs/testing/KIEM_NGUOI_MOI_VA_TAI_LIEU_TRUONG_HOC.md`

#### 2.2. Các script vận hành & kiểm thử cần rà soát
- **Khởi chạy máy chủ Windows dùng chung:** `CHAY_MAY_CHU.ps1`, `docs/CHAY_MAY_CHU_DUNG_CHUNG.md`, `docs/HUONG_DAN_KET_NOI_AI.md`
- **Kiểm tra tài liệu & DAG nhóm:** `scripts/check-team.mjs`, `scripts/team-plan.mjs`
- **Bộ kiểm tra trình duyệt tự động ngoài `*.test.mjs`:**
  - `scripts/kiem-ui-redesign.mjs` *(Chrome E2E kiểm 6 Pillar thiết kế tại `1440×900`, `1280×720`, `390×844`)*
  - `scripts/kiem-resize-matrix.mjs` *(Chrome kiểm resize header & layout ở `1024×768` -> `1920×1080`, Sáng/Tối)*
  - `scripts/kiem-thuc-chien-uv64.mjs` *(Chrome E2E 8 luồng người dùng đầu-cuối)*
  - `scripts/audit-buttons.mjs` *(chạy 8 script `*-browser.mjs` song song, gồm `tests/docs-controls-browser.mjs` đang lệch tại dòng 36)*
  - `tests/teaching-tools-menu-browser.mjs` *(xác nhận `.teaching-nav-menu` đúng 2 nút trên `#home` & `#teaching-tools`)*
- **Bộ kiểm tra tiêu chuẩn (`package.json` & `backend/pyproject.toml`):**
  - `tests/*.test.mjs` (đặc biệt `tests/workshop-round2-ui.test.mjs`, `tests/t6-bank-analytics-export.test.mjs`, `tests/t9-modules-variants-analytics.test.mjs`, `tests/t10-reminders-layout.test.mjs`, `tests/t7-exam-room-cockpit.test.mjs`)
  - `backend/tests/` (đặc biệt `test_workshop_round2_ai.py`, `test_latex_export.py`, `test_word_export.py`, `test_uv60_be_ai_core.py`, `test_local_documents.py`)
- **Bằng chứng & script kiểm định vòng trước (nếu môi trường có quyền đọc thư mục artifacts bên ngoài repo):**
  - `C:\Users\nguye\.gemini\antigravity\brain\f3eea969-4834-47f8-8318-93e7d029e582\qa-round2-verify\verify_screenshots.mjs`
  - `C:\Users\nguye\.gemini\antigravity\brain\f3eea969-4834-47f8-8318-93e7d029e582\qa-round2-verify\verify_live_agy.py`
  - `C:\Users\nguye\.gemini\antigravity\brain\f3eea969-4834-47f8-8318-93e7d029e582\qa-round2-verify\light-1280.png`, `light-heading-1280.png`, `dark-export-1280.png`, `live-agy-report.json`

---

### 3. Danh sách ĐẦY ĐỦ 21 hạng mục cần sửa, nâng cấp & hoàn thiện

#### NHÓM A — Lỗi thật & khuyết tật UI/UX đang có trên `177b286` (Ưu tiên P0 — Làm ngay)

| Mã | Vấn đề thực tế & Vị trí chính | Yêu cầu sửa & Tiêu chí xong |
| :--- | :--- | :--- |
| **A1** | **Trùng 3 khối lời giải & còn lộ Markdown thô ngay trên thẻ câu hỏi:** Chế độ Giáo viên ở `app.js:472` đang hiển thị đồng thời `.solution-short-preview`, ô `<textarea data-q-field="explanation">` in **nguyên chuỗi thô `**Bước 1:**` và `- Kết luận:`**, và ngay dưới là `.dual-solution-grid` lại lặp `Lời giải người ra đề` lần thứ 3. Khiến câu hỏi dài ~775px và dễ bị nhảy sang trang 2 khi bật phân trang A4. | Chỉ giữ **1 khối hiển thị lời giải đẹp** (render Markdown + KaTeX) mặc định; ẩn `<textarea>` chỉnh sửa thô vào nút *"Chỉnh sửa lời giải"* (mở inline khi bấm) hoặc đồng bộ rich editor; tránh lặp nội dung giống hệt giữa tab giải ngắn gọn và hộp `Lời giải người ra đề` trong `.dual-solution-grid`; kiểm lại phân trang A4 ở `1280×720`. |
| **A2** | **Chồng đè khung Trợ lý AI ở `1280×720`:** Khi hội thoại trống, khối `NGUỒN CHO TRỢ LÝ` đẩy lên cắt ngang phần mô tả *"Gợi ý thao tác tiếp theo"* ở cột phải (`light-1280.png`). | Sửa flex/scroll trong `assets/layout.css` + `workbench.js` / `reference.js` để vùng rỗng/gợi ý và thanh `NGUỒN CHO TRỢ LÝ` không đè lên nhau ở mọi kích thước laptop (`1280×720`, `1366×768`, `1440×900`). |
| **A3** | **Chip nguồn dài bị cắt mép trái:** `.assistant-sources .source-chip` dùng `justify-content: center; max-width: 170px` nên nhãn kiểu `DỮ LIỆU CÁ NHÂN` bị xén thành `IỆU CÁ NHÂN`. | Đổi sang `justify-content: flex-start`, xử lý `min-width: 0; overflow: hidden; text-overflow: ellipsis` gọn sạch và giữ tooltip `title` đầy đủ. |
| **A4** | **Lỗi L04 & V2–V4 từ PR #50 (`94fbf27`) ở khổ hẹp & thanh công cụ:** Trên `≤ 590px` một số thành phần bị hẹp; trên `390px` tờ giấy A4 thu còn 20–40%, nút thanh dưới bị che và `.assistant.open` che nút `Bàn soạn` (`kiem-ui-redesign.mjs` Pillar 1); kèm các điểm `V2` (toast tạo đề mới che thanh công cụ/câu thông báo khó hiểu) và `V4` (ô chọn phông `Times New Roman` / `Văn bản thường` bị cắt chữ ở `1440px` / tên đề cắt ở `768px`). | Xác minh lại `scripts/kiem-ui-redesign.mjs` trên `177b286`; sửa triệt để responsive `≤ 590px` & `390×844`, chỉnh độ rộng ô chọn phông & vị trí/nội dung toast (giữ `!important < 30` trong `layout.css`/`paper.css`). |
| **A5** | **Lệch test nút `Chia sẻ` (`tests/docs-controls-browser.mjs:35-36`):** Kịch bản `docs-controls-browser.mjs` (thuộc `scripts/audit-buttons.mjs`) đang assert `header.top [data-action="share"] === 0` trong khi header hiện vẫn hiển thị nút `Chia sẻ` (`1 !== 0`). | Thống nhất giữa UI (`app.js` / `tests/docs-controls-browser.mjs` / `tests/uv61-frontend.test.mjs`): giữ nút `Chia sẻ` gọn trong `Mở rộng`/menu hay giữ trên header, rồi chạy xanh trọn bộ 8 kịch bản trong `scripts/audit-buttons.mjs`. |
| **A6** | **Soạn thảo liền mạch kiểu Google Docs chưa hoàn chỉnh (Workshop mục 2.1):** Hiện mỗi câu/trường là editor riêng (`THUC_HANH.md:329`), chưa hỗ trợ phím Backspace/Delete ở đầu khối dồn lên khối trên hay bôi đen cắt dán tự do xuyên nhiều câu. | Nghiên cứu phương án an toàn (giữ nguyên UUID/version/richDoc từng câu, không phá hợp đồng `blocks.js`/`editor.js`): hỗ trợ phím Delete/Backspace nối/xóa gọn ở biên câu hoặc điều hướng bàn phím liền mạch giữa các ô mà không hỏng LaTeX/bảo toàn đề. |

#### NHÓM B — Góp ý Workshop mới làm khung nền, cần nâng cấp chiều sâu (Ưu tiên P1)

| Mã | Khoảng trống so với Workshop thực tế | Nâng cấp đề xuất & Tiêu chí xong |
| :--- | :--- | :--- |
| **B1** | **Grounding kiểu NotebookLM & SGK KNTT chi tiết tới từng trang/bài tập + Bộ lọc giảm tải nhiều môn:** 565 mục trong `lesson_catalog.py` mới là mục lục/YCCĐ, chưa dẫn tới đoạn/bài tập SGK cụ thể khi bấm chip nguồn; khung nguồn chưa thành danh sách quản lý nguồn kiểu NotebookLM tập trung; `find_gdpt2018_outdated_terms` trong `ai_questions.py` mới lọc `số phức`/`số ảo` môn Toán, chưa phủ các nội dung giảm tải/cũ của môn khác. | (1) Làm rõ UX kiểu NotebookLM (bảng bật/tắt nguồn đang dùng, báo rõ câu nào bám nguồn nào, chặn/cảnh báo khi chưa chọn nguồn mà bật `Khóa nguồn`); (2) Bổ sung trường trích đoạn/bài tập mẫu & tham chiếu trang/mục chi tiết hơn cho SGK KNTT hoặc phân tầng rõ SGK mục lục vs tài liệu đính kèm có `page`/`quote`; (3) Mở rộng bộ quy tắc nội dung cũ/giảm tải GDPT 2018 cho Vật lí, Hóa học, Sinh học, Ngữ văn, Sử, Địa, Tin học, Tiếng Anh (vẫn giữ bypass khi bật `custom_source`). |
| **B2** | **Giải độc lập chéo họ model thật & Quy trình chốt câu bất đồng/tranh cãi:** Trước đây khi chạy 100% AGY (`gemini-4-hydrogen-medium`), bước giải độc lập dễ rơi về cùng họ Gemini vì cổng DeepSeek bị lỗi; **nay key API DeepSeek đã chạy lại**, nên có thể thực hiện chéo họ thật giữa `AGY/Gemini ↔ DeepSeek` (và Ollama/Qwen nếu bật). Ngoài ra chưa có nút trên UI cho giáo viên xử lý khi 2 model lệch (`matched: false`: chọn lời giải Model 2, yêu cầu model 3 kiểm chứng, hoặc sinh lại 1 câu khác thay thế). | (1) Cấu hình định tuyến M06 giải độc lập thực sự ưu tiên **họ model khác** (`AGY/Gemini ↔ DeepSeek API` hoặc `Ollama Qwen`), chỉ hạ về cùng họ khi mất toàn bộ kênh chéo và gắn nhãn rõ `"Cùng họ (cảnh báo)"` vs `"Chéo họ độc lập"`; kiểm chứng chạy sống 1 ca `AGY + DeepSeek`; (2) Thêm nút thao tác ngay trên hộp `.dual-solution-grid` khi bất đồng (`Áp dụng đáp án đối chiếu`, `Sinh câu thay thế`, `Kiểm chéo lần nữa`). |
| **B3** | **Phân loại Biết / Hiểu / Vận dụng bằng bộ Rubric tường minh (Workshop 2.3):** Hiện vẫn phụ thuộc chủ yếu vào mô tả trong prompt LLM. | Bổ sung bộ Rubric hậu kiểm mức nhận thức theo động từ/chỉ dấu YCCĐ (Biết vs Hiểu vs Vận dụng vs Vận dụng cao) theo nhóm môn, trả kèm cờ cảnh báo nhẹ nếu câu sinh ra lệch mức độ yêu cầu trong ma trận. |
| **B4** | **Hạ tầng Hybrid LLM 4 tầng sống thật & Tối ưu tốc độ sinh đề dài (21–50 câu):** Đo thực tế qua `agy.exe` mất ~177s cho 2 câu (~60s/pha). Nếu sinh ma trận 21–22 câu dễ chậm/timeout; **key DeepSeek nay đã hoạt động lại** cần nối test thực tế cùng 6 key Gemini & Ollama/Qwen trên server 20GB VRAM. | (1) Kích hoạt & test thật chuỗi 4 tầng (`AGY → DeepSeek API → Gemini Pool → Ollama/Qwen`) kèm healthcheck; (2) Giảm số vòng gọi CLI tuần tự không cần thiết / gom batch thông minh, bổ sung **first-token timeout** & log đo độ trễ từng pha để sinh đề 21 câu ổn định trong budget thời gian. |
| **B5** | **Chuẩn hóa In ấn Word/PDF/LaTeX thực tế (Workshop 2.4–2.6 & `L06` PR #50):** Đã có `word_export.py` NĐ 30/2020 + `latex_export.py`, nhưng **chưa mở kiểm thực tế trên Microsoft Word desktop & Overleaf/XeLaTeX thật** cho đề dài nhiều công thức/hình/bảng; `word_export.py:987` còn chuỗi cứng `"Dữ kiện liên kết"` (`L06`); chưa có biên dịch `.tex -> .pdf` khi máy có `xelatex`/`tectonic`. | (1) Sửa sạch chuỗi `L06` ở `word_export.py:987`, kiểm tra cấu trúc XML/cú pháp XeLaTeX trên đề mẫu đủ 4 dạng + hệ phương trình + hình + bảng + 2 lời giải (và mở kiểm trực tiếp bằng Word desktop nếu sẵn); (2) Tùy chọn hỗ trợ biên dịch PDF từ `.tex` khi phát hiện `xelatex`/`tectonic`; (3) Kiểm rà toàn UI không còn chuỗi nhãn cơ quan cứng (*"Đề minh họa Bộ Giáo dục"*, *"PHÒNG GD..."*) công khai trên web. |
| **B6** | **Tập trung lõi, Giảm tải nút trên Bàn soạn & Xuất Moodle/LMS (Workshop 2.5, 2.7):** Đã có Google Classroom/Forms `.gs`, **chưa có xuất Moodle XML / GIFT / QTI** như giảng viên góp ý; thẻ câu hỏi trên Bàn soạn còn nhiều hàng nút nhỏ xếp chồng (Giang nhận xét nhiều nút); đồng bộ thẩm mỹ Trang chủ – Ma trận – Bàn soạn chưa triệt để; cần chốt vị trí/cách trình bày `Phòng thi` để không bị coi là dàn trải. | (1) Bổ sung **Xuất Moodle XML** (hỗ trợ Trắc nghiệm 1 đáp án, Đúng/Sai, Trả lời ngắn, Tự luận + LaTeX `$...$`/`$$...$$`, 0% rò bản học sinh nếu tách đề/đáp án) trong hộp Xuất đề & module chia sẻ; (2) Tinh giản thẻ câu hỏi trên `.paper` (gom nút ít dùng vào menu `⋯`, chỉ nổi bật thanh thao tác ở câu đang chọn); (3) Rà soát & đồng nhất thị giác Trang chủ / `#teaching-tools` / Bàn soạn. |

#### NHÓM C — Tính năng mới được nhắc trong Workshop hiện chưa có (Ưu tiên P2 — Astra cần phân loại Rõ: Nên làm / Đẩy sang Future Work)

| Mã | Hạng mục chưa có (theo Biên bản Workshop) | Ghi chú đánh giá cho Astra |
| :--- | :--- | :--- |
| **C1** | Dạng câu hỏi **Fill-in-the-blank / Cloze test** (Tiếng Anh) & **Mẫu đề/quy chế linh hoạt (IELTS, đề tỉnh có 5–6 dạng đổi mới)** (mục 2.3, 2.6) | Hiện `blocks.js`/`core.js`/`ai_questions.py` khóa 4 dạng (`mcq`, `truefalse`, `short`, `essay`). Nếu làm cần sửa xuyên suốt schema -> JS -> Word/LaTeX -> Phòng thi; dễ làm phức tạp lõi nếu chưa chốt kỹ. |
| **C2** | **Sinh file nghe Audio tự động bằng AI TTS** (VietTTS / VieNeu-TTS / English TTS) cho đề Tiếng Anh (mục 2.6) | Hiện mới upload `.mp3`/`.wav` thủ công. Nếu tích hợp chỉ nên làm qua 1 adapter tùy chọn sạch (fallback rõ khi máy không cài TTS), không biến thành nhánh nặng rủi ro trước demo. |
| **C3** | **Kiểm soát tính mới / chống lặp dạng câu từ ngân hàng/đề cũ** & **Chỉnh sửa hình học tương tác nâng cao** (bẻ tiếp tuyến, cát tuyến trực tiếp trên canvas — mục 2.6) | Chống lặp dạng câu có thể làm gọn bằng fingerprint/similarity đơn giản trong `bank`/`matrix_agent`; vẽ hình tương tác phức tạp nên cân nhắc giữ mức JSON spec có chỉnh tham số. |
| **C4** | **Nâng cấp OCR cho PDF scan & ảnh ma trận chứa công thức/bảng phức tạp** (`THUC_HANH.md:1694`, `KIEM_NGUOI_MOI:L29-38`) | Tesseract cục bộ làm hỏng số mũ/phân số/bảng (63/100); Gemini OCR phụ thuộc mạng/từng bị 503 & LaTeX chưa escape. Cần pipeline fallback ổn định + bộ test ảnh thực tế. |
| **C5** | **Kho tư liệu & Barem chấm mở theo luận điểm cho môn Xã hội** (Ngữ văn nghị luận, Lịch sử, Địa lí — mục 2.6) | Bổ sung cấu trúc barem nhiều ý/luận điểm mở cho Tự luận Ngữ văn để giảm cảm tính khi chấm. |
| **C6** | **Chấm phiếu tô OMR từ ảnh chụp** | Hiện ngoài phạm vi chốt của đề án (`KIEM_NGUOI_MOI:L54`); đề xuất ghi rõ trong Future Work thay vì ôm làm gấp. |

#### NHÓM D — Vận hành, Kho Git/CI, Phụ thuộc & Hồ sơ môn học CT-01…CT-06 (Ưu tiên P1/P2)

| Mã | Công việc cần chốt | Điều kiện & Ràng buộc |
| :--- | :--- | :--- |
| **D1** | **Triển khai & Thử tải dùng chung (GreenNode / Server LAN Windows `CHAY_MAY_CHU.ps1`):** Chưa test thực tế nhiều người truy cập đồng thời trên mạng nội bộ/server, chưa thử HTTPS/reverse proxy/tường lửa và giới hạn SQLite + SSE + quota AI khi nhiều giáo viên bấm soạn cùng lúc. | **CẢNH BÁO `AGENTS.md`:** Chỉ chủ dự án Thuận (`ngocthuan1505`) vận hành GreenNode! AI/Swarm chỉ chuẩn bị code, runbook, test tải cục bộ mô phỏng/nhiều worker client — **TUYỆT ĐỐI KHÔNG tự đăng nhập/đổi server GreenNode hay deploy từ CI**. |
| **D2** | **Quản trị kho Git 3 nhánh, Quyền Private, `L05` & Rà soát phụ thuộc cũ:** Hiện GitHub đã được dọn gọn về **đúng 3 nhánh chuẩn** (`main`, `phat-trien-ai-backend`, `phat-trien-ui-ban-soan`) kèm 2 tag lưu trữ `luu-tru/*`; vẫn cần kiểm tra quyền **Private vs Public** của repo trên GitHub (`AGENTS.md` yêu cầu Private), kiểm CI workflow trên `main`, vá `L05` (`scripts/mo-app-local.py:26` còn tham chiếu `style.css`), và rà thay/kiểm phụ thuộc cũ ít bảo trì (Giang nêu thư viện cào/xử lý cũ hay lỗi). | Kiểm tra `backend/pyproject.toml`, `package.json` (`xml-js`, `web-sources.mjs`, v.v.); vá `scripts/mo-app-local.py`; kiểm CI workflow trên `main`; rà 0% secrets trước mọi push/merge. |
| **D3** | **Bằng chứng Người dùng thật, Benchmark AI thật & Đồng bộ Hồ sơ CT-01…CT-06:** Cần log thử nghiệm/phỏng vấn với **≥ 3 giáo viên thật** (kèm thời gian thực so với soạn tay), bảng benchmark định lượng thật trên đề **20–50 câu** (độ chính xác, tỉ lệ khớp giải độc lập, độ trễ từng pha, lỗi định dạng), và cập nhật Slide/Docs/Canva (`draftStatus`, kiến trúc Hybrid + LaTeX + Moodle + kết quả hậu Workshop). | **TUYỆT ĐỐI KHÔNG BỊA phỏng vấn, số liệu người dùng hoặc benchmark chưa chạy** (`AGENTS.md`); mọi phần cần người thật thực nghiệm phải xuất sẵn biểu mẫu/kịch bản đo chuẩn để nhóm chạy và điền số thật. |

---

### 4. Gợi ý phân đợt (Wave) & Làn song song cho Astra

> Astra cần kiểm chứng mã nguồn hiện tại trước rồi điều chỉnh lại nếu thấy hợp lý hơn (gắn đúng nhiệm vụ 2 nhánh `phat-trien-ui-ban-soan` và `phat-trien-ai-backend` rồi merge về `main` sau kiểm định); dưới đây là khung tách làn **0 trùng tệp** gợi ý:

- **Đợt 1 (Sửa dứt điểm lỗi P0 + Moodle + Tinh gọn thẻ câu — ~1 vòng Swarm):**
  - *Làn UI Paper & Layout (nhánh `phat-trien-ui-ban-soan`: `app.js`, `reference.js`, `assets/paper.css`, `assets/layout.css`, `workbench.js`):* xử lý **A1** (hết lặp 3 khối lời giải & ẩn ô sửa Markdown thô), **A2** (không đè khung phải `1280×720`), **A3** (không xén mép `.source-chip`), **A4** (`L04` `≤ 590px` & `390px` + `V2`/`V4`), **B6 phần 2–3** (gọn nút thẻ câu hỏi, đồng bộ UI) + thêm test hồi quy UI.
  - *Làn Export & Test Scripts (nhánh `phat-trien-ai-backend` + test script: `backend/src/mach_backend/moodle_export.py` [NEW], `word_export.py` sửa `L06`, `mvp.js`, `tests/docs-controls-browser.mjs`, `scripts/kiem-ui-redesign.mjs`, `scripts/audit-buttons.mjs`, `scripts/mo-app-local.py` sửa `L05`):* xử lý **A5** & chạy lại trọn bộ script trong `scripts/`, bổ sung xuất **Moodle XML** (**B6 phần 1**) + kiểm định xuất `.docx`/`.tex`/Moodle XML (**B5**).
- **Đợt 2 (Chiều sâu AI, Rubric, Chéo họ model thật `AGY ↔ DeepSeek` & Tốc độ — ~1 vòng Swarm):**
  - *Làn Backend AI (nhánh `phat-trien-ai-backend`: `ai_questions.py`, `ai_router.py`, `matrix_agent.py`, `workspace_check.py`, `auto_create.py`, `poc_connections.py`):* xử lý **B1** (mở rộng GDPT 2018 nhiều môn + grounding), **B2** (kích hoạt giải độc lập chéo họ thật với **key DeepSeek vừa hoạt động lại** + action chọn/sinh lại khi bất đồng), **B3** (Rubric hậu kiểm mức Biết/Hiểu/Vận dụng), **B4** (test 4 tầng thật, first-token timeout, log latency, tối ưu batch 21–50 câu).
  - *Làn Frontend Tương tác (nhánh `phat-trien-ui-ban-soan`: `app.js`, `workbench.js`, `matrix-chat.js`, `connections.js`, `editor.js`):* nút thao tác cho **B2** trên `.dual-solution-grid`, UX NotebookLM source manager (**B1**), thử nghiệm **A6** (điều hướng/xóa biên khối an toàn) nếu không gây vỡ kiến trúc `blocks.js`.
- **Đợt 3 (Rà soát phụ thuộc, Benchmark thật, Thử tải LAN/Local, Hồ sơ & Merge về `main`):**
  - Thực hiện **D1** (bài test tải nhiều luồng/concurrent FastAPI cục bộ + kiểm tra `CHAY_MAY_CHU.ps1`), **D2** (kiểm toán thư viện cũ trong `package.json`/`pyproject.toml`, rà soát quyền Private & CI trên `main`), **D3** (chạy benchmark đề thật 20 câu qua AGY + DeepSeek thật, xuất mẫu biểu khảo sát giáo viên & cập nhật `docs/context/LY_THUYET.md` / `THUC_HANH.md` / `docs/reports/`).
  - *Đẩy sang Future Work (trừ khi người dùng xác nhận làm thêm):* **C1–C6** (riêng phần gọn trong `C3`/`C5` có thể cân nhắc nếu còn thời gian).

---

### 5. Ràng buộc kỹ thuật & Quy tắc sống còn (Astra phải tuân thủ)

1. **`AGENTS.md`:**
   - Commit, mô tả PR, task và tài liệu dùng **tiếng Việt**; chỉ giữ tiếng Anh cho tên kỹ thuật/lệnh/định danh.
   - Python trong `backend/` là backend chính; JS hỗ trợ UI/editor/build (`HTML/CSS/JS` thuần, **không thêm framework**, không chép mã/logo/thương hiệu ngoài, không thêm cơ chế nạp tiền).
   - Bảo toàn UUID câu hỏi, version (`v`), revision conflict (`409`), công thức LaTeX/OMML và richDoc.
   - **Không chạm GreenNode** (chỉ Thuận vận hành); **không dùng `argon_bridge.py` hay model `argon*`**.
   - Giữ mọi mục bàn giao cũ của thành viên khác trong `docs/context/THUC_HANH.md`.
   - Không commit `.env`, `.data`, `.runtime`, file rác `~$*`, trọng số model, khóa API thật hay URL server thật; giữ repo Private.
2. **Bẫy kỹ thuật đã từng gây treo/vỡ ở vòng trước:**
   - **LUÔN truyền `--test-timeout=120000`** khi chạy `node --test` trên Windows (tuyệt đối không để `--test-timeout=0` vì Playwright Chromium đóng chậm/treo sẽ treo tiến trình vĩnh viễn).
   - **Giữ `!important < 30`** trong cả `assets/layout.css` (hiện `7`) và `assets/paper.css` (hiện `5`) vì `tests/t10-reminders-layout.test.mjs` kiểm tra ngưỡng này.
   - **Không xóa/đổi tùy tiện selector đã khóa bởi E2E:** giữ hợp đồng `teaching-nav` (2 nút trên `#home`/`#teaching-tools`, 3 nút trong `workspace`), `[data-action="toggle-web-admin-header"]`, `t6`/`t7`/`t9`/`t10`.
   - **0% rò rỉ đáp án Học sinh:** mọi định dạng xuất (`HTML`, `DOCX`, `PDF`, `OMR`, `ZIP`, `LaTeX .tex`, và `Moodle XML` nếu thêm) + link `/s/` đều phải qua kiểm định không chứa `answer`, `explanation`, `solutionSteps`, `rubric`, `independentCheck`.
3. **Bộ lệnh kiểm định chuẩn trước mọi lần nghiệm thu cuối:**
   - Trong `backend/`:
     ```powershell
     uv sync --frozen
     uv run --no-sync ruff check .
     uv run --no-sync ruff format --check .
     uv run --no-sync ty check src
     uv run --no-sync pytest -q
     ```
   - Ở root repo (bổ sung `$env:TEMP\qa-node-shim` vào `PATH` nếu máy chạy qua shim):
     ```powershell
     node --test --test-timeout=120000 "tests/*.test.mjs"
     node tests/teaching-tools-menu-browser.mjs
     node scripts/check-team.mjs
     node scripts/kiem-ui-redesign.mjs
     node scripts/kiem-resize-matrix.mjs
     git diff --check
     ```
