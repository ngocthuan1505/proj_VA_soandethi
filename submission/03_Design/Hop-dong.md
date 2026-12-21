# Thiết kế và hợp đồng tái hiện

Đọc kien-truc.pdf từ góc nhìn người dùng, thanh-phan.pdf từ phía ứng dụng, du-lieu.pdf cho mối quan hệ bản ghi và trinh-tu.pdf cho hai lệnh xuất đề. Hợp đồng dưới đây là phần tối thiểu đã dùng trong Mo-ban-soan.py và demo.py.

|Giao diện|Đầu vào|Điều kiện kiểm khi nhận kết quả|
|---|---|---|
|PUT /api/kv|If-Match bằng 0 với kho mới. key là state, value có exams, current và prefs.|Đọc GET /api/kv?key=state. value.exams[0].questions phải có 23 câu. Không tái dùng revision cũ cho kho đã sửa.|
|POST /api/variants/shuffle|exam và config gồm codes 101–110, groupMode by-part, ba cờ trộn và seed CSC10014-Toan12.|HTTP 200. variants gồm 10 bản. Với từng exam, đối chiếu tập id, tổng điểm, vị trí và đáp án.|
|POST /api/variants/export-pack|exam, variants, format html, docx hoặc pdf. includeTeacherCopies, includeAnswerKey và allowDraft bật cho ca thử.|HTTP 200. Dùng GET với url trả về trong cùng phiên. Kiểm CRC và phân loại Ma_101, Ma_101_GV trước khi sử dụng.|

Nếu phản hồi lỗi, dừng ở bước đó và giữ bản đầu vào. Không dùng ZIP còn sót từ lần chạy cũ làm kết quả. Kiểm tra điều kiện trong backend/src/mach_backend/local_workspace.py và exam_shuffle.py.

## Chương 2 • Kiến trúc hệ thống và điều phối

### 2.1  Ngữ cảnh và ranh giới dữ liệu

ExaMaker chạy giao diện trên trình duyệt. Máy chủ Python nhận yêu cầu, điều phối thao tác và quản lý dữ liệu. Khi tạo bản in tại máy, đề đi qua bộ kết xuất. Khi cần trợ giúp ngôn ngữ, đường đi của dữ liệu phụ thuộc cấu hình nhà cung cấp và quyền sử dụng học liệu. Hai đường đi cần được phân biệt khi giải thích quyền riêng tư cho người dùng.

Hình 2.1. Trao đổi giữa người soạn, kho, chỉ mục và dịch vụ mô hình.

### 2.2  Thành phần và trách nhiệm

Hình 2.2. Các phụ thuộc chính trong phiên làm việc cục bộ.

Trình duyệt giữ trạng thái hiển thị và lựa chọn của người soạn. Điểm vào local_workspace.create_app lắp các tuyến FastAPI với kho dữ liệu và bộ xử lý. SQLite giữ dữ liệu qua các phiên. Bộ truy xuất trả về đoạn học liệu. Bộ định tuyến chọn kênh thực hiện tác vụ AI. Bộ trộn và bộ xuất có thể chạy mà không cần mô hình [9].

Cách chia này cho phép kiểm riêng quy tắc bằng một tiến trình Python, sau đó đưa cùng dữ liệu qua API và so tệp kết quả. Sự thành công của một yêu cầu HTTP mới chỉ xác nhận giao tiếp. Độ đúng của nội dung được kiểm ở các bước sau.

### 2.3  Phân tuyến theo loại công việc

Một yêu cầu “đổi thứ tự câu và giữ lời giải” có kết quả xác định từ dữ liệu cũ. Nếu chuyển toàn bộ yêu cầu qua mô hình, hệ thống phải kiểm lại cả những câu đáng lẽ không thay đổi. Ngược lại, yêu cầu “viết phương án nhiễu phản ánh lỗi quên thay cận dưới” đòi hỏi hiểu nội dung. Bộ điều phối vì thế phân biệt phép biến đổi cấu trúc với tạo nội dung mới.

**Bảng 2.1. Mười một loại tác vụ trong ai_router.py [9]**

|Mã|Nhiệm vụ|Kết quả cần đối chiếu|
|---|---|---|
|M01, M02|Đọc ảnh và lập chỉ mục nguồn.|Vị trí nguồn, ký hiệu chưa chắc chắn và quyền sử dụng.|
|M03|Lập khung cho bộ câu hỏi.|Môn, lớp, dạng, chủ đề và số vị trí so với ma trận.|
|M04, M05|Sinh câu thường và câu khó.|Định dạng, dữ kiện và sự phù hợp với yêu cầu từng ô.|
|M06|Giải độc lập.|So kết quả giải với khóa của bản đang xét.|
|M07, M08|Kiểm phương án nhiễu, trùng lặp và phạm vi.|Cảnh báo lựa chọn cùng đúng, lặp ý hoặc vượt nguồn.|
|M09, M10|Sửa có mục tiêu và sửa theo vùng.|Đối chiếu phần thay đổi với lỗi và vùng được phép sửa.|
|M11|Trao đổi linh hoạt với giáo viên.|Làm rõ yêu cầu trước khi chuyển sang thao tác có tác động.|

Đây là tập tác vụ mà bộ định tuyến nhận biết. Một lượt soạn có thể chỉ dùng một số tác vụ. Ví dụ, khi người dạy tự nhập câu và yêu cầu kiểm đáp án, không cần sinh lại kế hoạch hay đọc ảnh.

### 2.4  Giải độc lập và chuyển kênh khi lỗi

Bộ định tuyến xét họ mô hình thực sự đứng sau từng kênh. Hai địa chỉ dịch vụ khác nhau vẫn có thể gọi cùng một mô hình. Với M06, khi biết họ của bộ sinh và có kênh phù hợp, mã ưu tiên bộ giải khác họ. Nếu phải dùng cùng họ thì kết quả cần được nhận diện đúng mức độc lập. Việc tách kênh không loại bỏ khả năng hai mô hình cùng mắc một sai lầm [5].

Khi giáo viên chọn tài liệu trống, yêu cầu bị từ chối với mã missing_source. Đổi kênh không giải quyết được lỗi thiếu nguồn. Với kênh gián đoạn, bộ định tuyến tăng thời gian chờ thử lại từ 60, 120, 240, 480 đến tối đa 900 giây. Sau một lần hồi phục thành công, mức chờ ban đầu trở về 60 giây [10].

### 2.5  Tiến độ và trạng thái kết thúc

Khi hết thời gian sau khi kiểm được 6/10 câu, dịch vụ trả early_stopped, chuyển sáu câu đã kiểm vào partialQuestions và đặt saved bằng false. Giao diện giữ công thức, không có nút lưu lô dở. Nếu chưa kiểm được câu nào, dịch vụ báo lỗi. Nhờ vậy người dạy biết chính xác còn thiếu bốn vị trí và bản chính chưa bị thay thế [10].

## Chương 3 • Mô hình dữ liệu và truy xuất học liệu

### 3.1  Giữ quan hệ giữa các phiên bản

Một câu đổi từ vị trí 6 thành vị trí 2 vẫn là cùng một câu. Ngược lại, một câu giữ vị trí 6 nhưng đã đổi dữ kiện có thể cần giải lại. Thiết kế phải tách định danh nội dung, phiên bản chỉnh sửa và số hiển thị. Hình 3.1 biểu diễn các quan hệ nghiệp vụ cần theo dõi qua một lần nhân bản đề.

Hình 3.1. Mô hình logic dùng để truy vết câu. Các ô không tương ứng một-một với bảng SQL.

**Bảng 3.1. Trường dữ liệu ảnh hưởng trực tiếp đến độ đúng**

|Đối tượng|Biểu diễn|Điều kiện cần giữ|
|---|---|---|
|Đề|id, revision, subject, grade, minutes|Đúng bản gốc, đúng môn và thời lượng.|
|Ô ma trận|topic, type, targets, points|Số câu theo từng mức và đơn vị điểm rõ ràng.|
|Câu|id, v, stem, options, rubric|Nội dung và thang điểm cùng phiên bản.|
|Nguồn|docId, version, pageNumber, chunkIndex|Đoạn thuộc tài liệu và trang được phép dùng.|
|Phương án|answer, answers, truthValues|Phân biệt một đáp án, nhiều đáp án và đúng/sai theo từng ý.|
|Bản trộn|code, questionId, originalNumber, questionNumber|Có thể quay lại câu gốc từ mã và vị trí mới.|

### 3.2  Nguồn và quyền trích dẫn

Danh mục bài học giúp tìm đúng phạm vi dạy. Trang học liệu mới cung cấp đoạn văn để đối chiếu một khẳng định cụ thể. Khi giáo viên chọn một số trang, bộ đọc phải lọc theo cả tài liệu, phiên bản và trang. Nếu thay tài liệu mà giữ cùng tên tệp, dẫn chiếu cũ không còn đủ căn cứ.

Trong phép đo chương 7, nhóm dùng sáu đoạn tự viết về Toán, một tài liệu gây nhiễu của chủ sở hữu khác và một yêu cầu phiên bản cũ. Tách riêng nguồn kiểm thử tránh đưa học liệu riêng của giáo viên vào gói nộp.

### 3.3  Lập chỉ mục và xếp hạng

Trong hybrid_retrieval.py, văn bản được xử lý theo trang. Kích thước đoạn mặc định là 420 ký tự, hai đoạn kế tiếp chồng lấp 80 ký tự và điểm cắt ưu tiên khoảng trắng. Khi cụm “vectơ pháp tuyến” rơi sát ranh giới, vùng chồng lấp giúp giữ cụm từ trong một đoạn. Đổi lại, một truy vấn có thể nhận hai đoạn gần giống nhau.

Sau khi giới hạn phạm vi, bộ tìm kiếm dùng SQLite FTS5 nếu có hoặc tính BM25 bằng Python. Ngoài điểm từ khóa, mã còn xét tỷ lệ từ truy vấn xuất hiện trong đoạn, khớp cụm và mức tương đồng giữa các nhóm ba ký tự. Cách kết hợp hỗ trợ truy vấn tiếng Việt có khác biệt về dấu và cách viết [9].

    Thuật toán 1    Tìm k đoạn trong đúng phạm vi
    A ← lọc theo chủ sở hữu, tài liệu, phiên bản và trang
    V ← các biến thể đã chuẩn hóa của truy vấn
    với mỗi đoạn trong A:
        tính điểm BM25, độ phủ từ, khớp cụm và trigram
        loại đoạn thiếu cả bằng chứng từ vựng lẫn ngữ nghĩa
        kết hợp các điểm theo tín hiệu khả dụng
    sắp giảm theo điểm, ưu tiên khớp dấu khi hòa
    trả tối đa k đoạn kèm định danh và vị trí gốc

### 3.4  Diễn giải hàm điểm

Gọi B là BM25 đã chuẩn hóa, O là tỷ lệ phủ từ, P là chỉ báo khớp cụm và T là tương đồng ba ký tự sau ngưỡng. Thành phần từ vựng trước các điều chỉnh được tính theo biểu thức sau.

                 L = min(1, 0,45B + 0,35O + 0,20 max(P, T))

Khi có vectơ phù hợp, hệ thống phối hợp 0,55L với 0,45 lần điểm ngữ nghĩa. Ngưỡng cosin phụ thuộc việc đã có tín hiệu từ vựng hay chưa. Nếu không có vectơ, mã dùng L rồi xét tiếp thông tin khớp dấu. Thí nghiệm mới không gọi mô hình nhúng nên kết quả chỉ đánh giá đường tìm kiếm từ vựng.

### 3.5  Ví dụ và chi phí

Với “nguyên hàm”, trang 2 đứng đầu nhưng trang 6 nói về thể tích khối tròn xoay cũng xuất hiện trong ba kết quả đầu vì cùng nhắc đến tích phân. Người dạy có thể mở trang 2 để xác nhận nội dung. Thứ hạng cao không tự động biến một đoạn liên quan thành bằng chứng cho mọi kết luận.

Với n đoạn đã qua lọc và độ dài mỗi đoạn bị chặn, việc tính điểm cho một số cố định biến thể truy vấn tăng theo n. Bước sắp xếp toàn bộ danh sách ứng viên tốn O(n log n). Nhận định này chưa tính thời gian tạo chỉ mục hay chi phí mô hình nhúng ngoài tiến trình.

## Chương 4 • Thuật toán và lựa chọn công nghệ

### 4.1  Khôi phục cấu trúc từ ma trận

Một bảng ma trận có thể đếm theo câu, theo ý đúng/sai hoặc theo điểm. Ba đại lượng này có đơn vị khác nhau. Nếu cộng số ý như số câu, bộ lập kế hoạch sẽ yêu cầu nhiều vị trí hơn số giáo viên cần. Bộ kiểm BE09 của nhóm có trường hợp 34 đơn vị đếm được quy về 22 câu. Một ca khác kiểm việc lưu và mở lại 108 ô kèm thông tin mức từng ý [10].

Trong phép đối chiếu của báo cáo, đầu vào đã được chuẩn hóa thành các hàng có chủ đề, loại câu, số lượng theo mức và điểm. Thuật toán 2 là bộ kiểm độc lập dùng cho thí nghiệm, giúp phát hiện lỗi do một bước xử lý về sau làm thay đổi phân bố.

    Thuật toán 2    Kiểm tra một mã đề so với kế hoạch
    M ← bảng đếm kỳ vọng từ các hàng ma trận
    S ← tập rỗng, C ← bảng đếm rỗng, tổng ← 0
    với từng câu q ở mã mới:
        từ chối nếu id đã gặp hoặc không có trong bản gốc
        thêm id vào S, tăng C[chủ đề, dạng, mức] thêm 1
        so đề bài, loại, điểm với câu có cùng id
        tổng ← tổng + điểm của q
    đạt khi C = M, S đủ id và tổng bằng điểm mục tiêu

### 4.2  Đơn vị điểm và giới hạn của phép cộng

Trường pointsQ4 của dữ liệu cũ đếm số phần tư điểm. Với dữ liệu có bước điểm khác, hợp đồng ExamSlot cho phép nhận points. Hàm points_p100 quy đổi phần tư bằng phép nhân 25 hoặc nhân giá trị thập phân với 100 và kiểm sai số làm tròn. Khi cả hai trường cùng có mặt, hàm đối chiếu hai cách biểu diễn [9].

Bộ Toán dùng ba giá trị 0,25, 1 và 1,5. Các số này biểu diễn chính xác trong hệ nhị phân nên script đối chứng có thể so tổng trực tiếp. Không nên áp dụng cách so số thực đó cho mọi đề. Với dữ liệu như 0,1, cách phù hợp hơn là dùng đơn vị nguyên đã chuẩn hóa.

### 4.3  Chi phí kiểm

Nếu có n câu và m ô khác rỗng, việc lập bảng đếm và tra định danh bằng bảng băm tốn thời gian kỳ vọng O(n + m). Bộ nhớ phụ O(n + m) giữ định danh và số đếm. Chỉ giữ tổng điểm sẽ tiết kiệm bộ nhớ nhưng không chỉ ra được câu nào bị thay thế.

### 4.4  Trộn câu theo đơn vị có ràng buộc

Nếu đề có đoạn đọc chung cho ba câu, việc tráo từng câu độc lập có thể làm mất quan hệ với đoạn văn. Tương tự, lựa chọn “Cả (A) và (B) đều đúng” phụ thuộc vị trí các lựa chọn khác. Hai trường hợp này lần lượt yêu cầu khóa theo nhóm và khóa theo phương án. Khóa toàn bộ đề sẽ tránh lỗi nhưng làm giảm số hoán vị hữu ích.

Trong exam_shuffle.py, chương trình chia đề theo phần hoặc mức độ. Các câu dùng chung ngữ liệu tạo thành đơn vị di chuyển. Khi không có khóa, chương trình áp dụng Fisher–Yates lên danh sách đơn vị. Khi có khóa và các đơn vị tự do cùng kích thước, chỉ các chỗ trống được thay. Nếu kích thước khác nhau, mã trộn theo từng đoạn giữa các đơn vị đã khóa.

    Thuật toán 3    Tạo mã đề có thể tái lập
    kiểm tra danh sách mã và phân hoạch câu theo cấu hình
    với mỗi mã k:
        với lần thử a từ 0 đến 15:
            tạo bộ sinh số từ seed, thứ tự mã, mã k và a
            trộn các đơn vị được phép di chuyển trong từng phần
            với mỗi câu mới, lập ánh xạ về id và vị trí gốc
            hoán vị phương án và chuyển khóa theo cùng ánh xạ
            tính chữ ký từ thứ tự câu và hoán vị lựa chọn
            nếu chữ ký chưa gặp thì ghi nhận và dừng thử
        giữ bản ứng viên cuối, cập nhật phạm vi đoạn đọc
    lập bảng đáp án theo thứ tự hiển thị của từng mã

Hạn mức 16 lượt là một cách chặn vòng lặp khi số mã yêu cầu vượt số hoán vị khả dụng. Trong phiên bản kiểm, sau vòng lặp chương trình vẫn thêm ứng viên cuối. Vì vậy, mã in khác nhau không bảo đảm nội dung có thứ tự khác nhau. Bộ đo kiểm riêng số thứ tự duy nhất. Với một đề khóa toàn bộ, người soạn cần được cảnh báo nếu yêu cầu nhiều mã phân biệt.

### 4.5  Tại sao phải chuyển cả đáp án?

Gọi π(j) là chỉ số cũ của phương án đang ở vị trí mới j. Nếu đáp án gốc là a, vị trí cần tô là j thỏa π(j) = a. Dùng trực tiếp π(a) sẽ sai đối với nhiều hoán vị. Với câu nhiều đáp án, áp dụng phép tìm ngược cho từng phần tử trong tập đúng. Với đúng/sai, mỗi giá trị phải đi cùng mệnh đề gốc.

Với k mã, n câu và tổng cộng u phương án, một lượt trộn có chi phí xấp xỉ O(k(n + u)) khi kích thước nội dung từng câu bị chặn. Sao chép tài liệu giàu định dạng và thử lại chữ ký làm tăng thời gian thực tế. Kết xuất PDF là một bước riêng, không nằm trong phép đo tốc độ trộn.

### 4.6  Kiểm tra độc lập, sửa có giới hạn và xác nhận

Một câu do mô hình tạo thường đã có đáp án và lời giải. Nếu đưa nguyên văn cả hai cho bộ kiểm, phản hồi sau có thể bị dẫn dắt bởi kết quả trước. Nhóm tách nhiệm vụ giải khỏi nhiệm vụ đối chiếu. Mức độc lập được đánh giá thêm qua họ mô hình và dữ liệu đã gửi. Nghiên cứu về khả năng tự hiệu chỉnh của mô hình cho thấy cần xét cụ thể nguồn phản hồi và điều kiện đánh giá [5].

    Thuật toán 4    Đối chiếu một ứng viên, dạng rút gọn
    giữ định danh, phiên bản câu và nguồn được phép dùng
    chuyển đề bài và dữ kiện cho bộ giải độc lập
    nếu câu không thể so tự động hoặc chưa đủ căn cứ:
        ghi inconclusive, chuyển người dạy rà
    nếu có kết quả:
        chuẩn hóa theo dạng câu, giữ cấu trúc có ý nghĩa
        ghi matched nếu tương đương, ngược lại ghi mismatch
    gắn báo cáo vào đúng ứng viên đã kiểm
    khi ứng viên thay đổi, yêu cầu đối chiếu lại

Với trả lời ngắn, hai biểu thức khác hình thức có thể cùng giá trị. Ngược lại, tách nhầm dấu chấm phẩy trong tọa độ hay bỏ dấu giá trị tuyệt đối có thể biến một mảnh đáp án thành kết quả được chấp nhận. Bộ BE02 có ca kiểm riêng cho số, phần trăm, LaTeX, tọa độ và khoảng. Với tự luận, một kết quả chưa xác định được cần được chuyển cho giáo viên [10].

    Thuật toán 5    Duyệt thay đổi trên đề nhiều phiên bản
    đọc lại phiên bản hiện có của đề và phạm vi được phép sửa
    nếu đề hoặc vùng nguồn đã đổi: giữ bản hiện tại, yêu cầu rà lại
    nếu thiếu xác nhận bắt buộc: trả lỗi, không ghi
    nếu đề xuất đã bị bỏ hoặc vượt vùng chọn: từ chối
    nếu hợp lệ: áp dụng thay đổi, lưu và trả phiên bản mới

### 4.7  Lựa chọn công nghệ

Python quản lý hợp đồng dữ liệu, bộ kiểm và phép trộn. FastAPI tách yêu cầu ngắn khỏi tác vụ cần theo dõi. SQLite phù hợp với phép thử dùng kho tạm và phiên bản cục bộ. JavaScript xử lý vùng chọn, công thức và xem trước trên trình duyệt. Cách phân công này giúp nhóm kiểm một thay đổi bằng dữ liệu nhỏ trước khi thử lại qua giao diện và bộ xuất.

### 4.8  Từ phản hồi workshop đến năm đợt tích hợp

Bảng Nhận việc Final ghi nhận 49 trong 56 việc hoàn thành, sáu việc để sau và CT06-GV còn mở. Bảng dưới tóm tắt năm đợt sửa trước khi tích hợp tại 7f7c4f0. Trạng thái công việc và kết quả kiểm thử độc lập được theo dõi riêng.

**Bảng 4.1. Những điểm thay đổi trong đợt Final**

|Đợt|Commit|Thay đổi|
|---|---|---|
|FINAL01|720f087|Kiểm tra kết nối AI, lỗi sư phạm và lọc trang phía máy chủ.|
|FINAL02|641ece1|Kiểm toán sư phạm, mở câu cần sửa, xuất Moodle XML.|
|FINAL03|2bb22d4|Tách nguồn và thêm câu từ Studio mà vẫn giữ đề cũ.|
|FINAL04|00b8e34|Hạn chế sinh phiên bản thừa, duyệt nhanh và rà barem.|
|FINAL05|67cf725|Khởi động khi thiếu AI, thuật ngữ, mẫu hình và màu sắc.|
