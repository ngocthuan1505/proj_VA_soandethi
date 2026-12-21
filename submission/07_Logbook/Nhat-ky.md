# Nhật ký nhóm • ExaMaker

[Kho GitHub](https://github.com/ngocthuan1505/proj_VA_soandethi) · [Nhật ký #32](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/32) · [Bảng công việc](https://github.com/users/ngocthuan1505/projects/1/views/1)

Theo trưởng nhóm, giảng viên đã đồng ý miệng trên lớp cho nhóm tám người. Mã A–H theo thứ tự trong docs/team/members.json. Điền họ tên và MSSV ở Thanh-vien.csv. Tệp phan-cong.csv đối chiếu 24 đầu việc từ docs/team/tasks.json với docs/team/github-issues.json, gồm 8 vai trò mỗi mốc M1, M2 và M3. Theo #32 và PR #35, nhóm tự chọn hoặc làm chung. Vai trò dự kiến không đồng nghĩa với người đã thực hiện.

## Nhật ký theo tuần lịch

Tái dựng từ lịch sử Git, các PR và ghi chép tiến độ. Ngày là khoảng tuần có dấu vết, không phải số tuần chính thức của lớp. Không suy ra biên bản họp, trạng thái nghiệm thu hoặc số giờ từng người. Mã ngắn có thể tra bằng git show trong kho gốc.

| Tuần năm 2026 | Phân việc và đầu ra có thể kiểm | Dấu vết và việc nối tiếp |
|---|---|---|
| 19–25/10 | Khởi tạo MVP soạn đề, tác giả Git thuan | e6b8119. Dùng làm mốc đối chiếu trước chuyển Python |
| 26/10–01/11 | Lịch sử main chưa cho biết phân công trong tuần | Chưa có cơ sở xác nhận tiến độ |
| 02–08/11 | D chuẩn bị task, tài liệu nhập nhóm và cách tự chọn việc. UI và backend chốt phạm vi M1 | bd93fd9, 74c6263, #32, PR #33–36. Kế thừa hồ sơ phân tích và thiết kế |
| 09–15/11 | E phụ trách đề xuất lưu trữ. D hỗ trợ di trú và xử lý ghi đồng thời | PR #38, #42, 8e21b55. Đối chiếu hợp đồng API và dữ liệu |
| 16–22/11 | E đặc tả editor, C mô tả trạng thái trợ lý. D tích hợp bản thử. Kiểm PoC và lỗi điểm | PR #44–46, 47c40f8, 9ee5069. Qwen hết giờ, cần tách kết quả kiểm và chất lượng sinh |
| 23–29/11 | F điều chỉnh luồng tạo đề theo ma trận. Nhánh tích hợp rà giao diện và kiểm JavaScript | 1f1f3b9, 17c409e. Theo dõi hồi quy sau gộp |
| 30/11–06/12 | A cải tiến thành phần giao diện, F cập nhật nguồn, G giới hạn trích dẫn | PR #52, 9542ade, e625433, 6790a7a. Kiểm lại điều kiện dùng trang nguồn |
| 07–13/12 | Hợp nhất nhánh F, rà bản in và đồng bộ sau workshop. B sửa menu Chèn ở nhánh riêng | PR #58, 3db9f53, 2ea360d, 80895e8, 9a2825d, d075b51, b00f733 |
| 14–17/12 | Chuẩn bị hồ sơ, thử lại demo, bổ sung launcher và kiểm bản đóng gói bằng Codex | 04_Evaluation và 06_Demo. Còn thông tin định danh và minh chứng của H |

## Bằng chứng đóng góp

- **A · lamngoc25032007-netizen** (UI). Báo lỗi khi thử bản 13 và lớp thành phần giao diện dùng chung. [PR #50](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/50), [PR #52](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/52)
- **B · Mysthaps** (UI). Sửa menu con trong mục Chèn, studio.js và studio.css. Commit nhánh phụ ngày 08/12. [commit d075b51](https://github.com/ngocthuan1505/proj_VA_soandethi/commit/d075b51f59befc1a9ff09d2fda39c2a73cf671e2)
- **C · PhuQuang0307** (UI). Mô hình trạng thái trợ lý và vòng đời tác vụ. [PR #45](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/45)
- **D · ngocthuan1505** (Backend). Điều phối, AI cục bộ, đối chiếu PoC và tích hợp bản thử. [PR #33](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/33), [PR #39](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/39), [PR #43](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/43), [PR #46](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/46), [PR #55](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/55), [PR #56](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/56)
- **E · fiiwk21** (Backend). ERD, hợp đồng lưu trữ, đặc tả editor, hồi quy và cải tiến sau workshop. [PR #38](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/38), [PR #44](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/44), [PR #51](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/51)
- **F · 2512716757-source** (Backend). Nhánh tích hợp NotebookLM, học liệu và cải tiến thao tác. [PR #58](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/58)
- **G · cyan-cpu** (Backend). Giới hạn phạm vi nguồn và quy tắc dẫn chứng. [PR #57](https://github.com/ngocthuan1505/proj_VA_soandethi/pull/57)
- **H · shin-hybrid** (Backend). Chờ thành viên cung cấp đầu việc và minh chứng.

B có dấu vết tại ui/gop-tu-sua-ui và codex/tich-hop-notebooklm-main. SHA này không thuộc lịch sử main đã kiểm. Với H, chưa tìm thấy commit gắn tài khoản trên mười nhánh GitHub, PR đứng tên hoặc issue được giao qua truy vấn ngày 17/12. Có thể có đóng góp ngoài Git. Cần bổ sung công việc, ngày, sản phẩm và đường dẫn xác minh. Không dùng số commit để tính tỷ lệ đóng góp. Chưa đủ dữ liệu xác nhận từng người tham gia đủ cả năm hoạt động theo mục 08.

## Quyết định và cách kiểm AI

- **Python làm nền nghiệp vụ.** Giữ trình duyệt và editor JavaScript, chuyển API và kiểm sang Python. Đối chiếu bằng local_workspace.py và TestClient. Ghi chú căn cứ ở docs/architecture/PYTHON_MIGRATION.md.
- **Điểm theo phần trăm.** Giữ hợp đồng phần tư cũ và nhận điểm thập phân để tránh thay đổi trọng số. Đối chiếu bằng 04_Evaluation/demo.py và bảng điểm theo câu trong anh-xa.csv.
- **Trợ lý là bên đề xuất.** Dùng nguồn được phép, kiểm lại câu, so phiên bản và yêu cầu duyệt. Kiểm bằng test_poc_scoped_patch.py và test_be03_source_scope.py.
- **Codex** hỗ trợ tra cứu, viết mã, làm kiểm thử và soạn báo cáo. Đối chiếu bản bàn giao thực hành và lý thuyết với Git, đọc mã, chạy lại tập kiểm. Một phản hồi API đơn lẻ không chứng minh tạo được đề hoàn chỉnh.
- **Antigravity** hỗ trợ sửa và kiểm giao diện, bản xuất. So nhật ký Waves 15–17 với 2ea360d, 80895e8 và 9a2825d. Bản đóng gói hiện tại dùng 0d33bf6, không dùng số đo của bản ứng viên khác như kết quả mới.
- **Mô hình trong sản phẩm** được tách khỏi AI hỗ trợ phát triển. Ghi nhận thử Qwen ở docs/course/POC.md. Bản demo thay phản hồi bằng fixture. Nhóm chịu trách nhiệm rà nội dung và bảo vệ quyết định.

## Truy vết môn học

Nguồn đề là CSC10014, Engineering a Smart Virtual Assistant, 2026, tr. 3 và 6–8. Danh sách slide, liên kết và dấu kiểm nguồn trong [docs/course](https://github.com/ngocthuan1505/proj_VA_soandethi/tree/b00f733/docs/course). Bảng này chỉ rõ bằng chứng tương ứng, không tự đóng issue.

| Hồ sơ | Nguồn bài giảng | Bằng chứng trong gói |
|---|---|---|
| [CT-01](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/26) | Topic 2 tr. 24–36, 42, 45–46 | Chương 1. Chưa có biên bản ba người dùng |
| [CT-02](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/27) | Topic 1 tr. 36–39, Topic 3 tr. 8–9, 17–18, 30, 37, 42 | Chương 2 và phan-cong.csv |
| [CT-03](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/28) | Topic 4 tr. 10, 22–24, 30–40 | Sơ đồ và Hop-dong.md |
| [CT-04](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/29) | Topic 4 tr. 30–40 | Chương 5, 7 và test_poc_scoped_patch.py |
| [CT-05](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/30) | Topic 5 tr. 8, 18–23, 26–35, 38, 43–44 | Chương 4, giả mã và sơ đồ trình tự |
| [CT-06](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/31) | Topic 6 tr. 7–8, 11–15, 17–24, 26–30, 32 | Chương 6–8, bộ kiểm, rủi ro và trình diễn |

## Bổ sung sau workshop

Đối chiếu [Nhận việc Final](https://docs.google.com/spreadsheets/d/1uQp8pSy8KSZCEpBDYf4VKdv68eqLp7OIS4TDJekk2oA/edit) với Phan-cong-Final.csv. Cột cuối ghi mã commit đọc được từ liên kết khi có. Chủ trì hoặc người rà chưa đủ để quy toàn bộ sản phẩm cho một cá nhân.

- Tuần 07–13/12 ghi nhận PR 59–60 về học liệu và Studio, PR 62 và 63–64. Bản #64 có dấu vết 9e5f122 ngày 11/12. Xem các đợt FINAL01–05 ở Bảng 4.1, mốc tích hợp 7f7c4f0.
- Tuần 14–17/12 ghi nhận PR 65 và 66 tại f1c8bdd và 65adba3. Các nhánh riêng được ghi nhận về đóng góp, không mặc định toàn bộ đã hợp nhất. Bản main 631aee0 hợp nhất nhánh tích hợp ngày 17/12, sau thay đổi 5fdeeb8. Đối chiếu 142 tệp thay đổi từ 08d1c7d. Đánh giá lại theo mã đã hợp nhất, kể cả các API đã ngừng.
- Ngày 17/12 chạy lại trên main, chụp bốn màn hình, kiểm 165 ca Python và 15 ca JavaScript, kiểm đề 23 câu, phát hiện lỗi câu cuối, sửa ở bản thử và xuất lại. Dữ liệu gốc vẫn có trong gói. Codex hỗ trợ lập bộ kiểm, so lịch sử và biên soạn. Xác minh bằng chạy script, đối chiếu tệp xuất, kiểm phương trình, thử hồi quy và ghi các ca thất bại. Chưa có biên bản thử với ba giáo viên trong hồ sơ.

## Phụ lục B • Truy vết yêu cầu và đóng góp

**Bảng B.1. Từ yêu cầu đề bài đến vị trí có thể kiểm chứng**

|Mã|Chương|Đối tượng kiểm|
|---|---|---|
|R1|1|Giáo viên, phạm vi, mười tình huống và thước đo.|
|R2|4, 7|Bảng đếm ma trận, khóa theo nhóm, hoán vị và phép tìm ngược.|
|R3|3, 7|Lọc theo chủ sở hữu, phiên bản và trang. Bộ 12 truy vấn có nhãn.|
|R4|2, 4, 7|Vai trò sinh, giải độc lập, sửa có mục tiêu và biên bản BE06–07.|
|R5|2, 4|M01–M11, làm rõ phạm vi, dự phòng và dừng sớm.|
|R6|5|Ảnh thực tế, API trộn và xuất, các tệp theo vai trò.|
|R7|6, 8|Thiếu quyền, phạm vi sai, phiên bản cũ, lộ khóa chấm, lệch trang.|
|R8|7, 8|Đo có đối chứng, phân tích lỗi, so phiên bản và tái thử sau sửa.|

### Phân công và bằng chứng theo tài khoản

**Bảng B.2. Mã A–H theo thứ tự danh sách thành viên của dự án**

|Mã|Tài khoản|Dấu vết đối chiếu|
|---|---|---|
|A|lamngoc25032007-netizen|Kiểm thử và giao diện, PR 50, 52, 62, 65, 66.|
|B|Mysthaps|Menu con của mục Chèn tại d075b51 ở nhánh phụ.|
|C|PhuQuang0307|Trạng thái trợ lý và vòng đời tác vụ, PR 45.|
|D|ngocthuan1505|Điều phối, tích hợp, thử mô hình, PR 63–64, FINAL01–05 theo bảng việc.|
|E|fiiwk21|Kho dữ liệu, editor, BE01–02, QA02 và rà soát Final.|
|F|2512716757-source|Học liệu, Studio, BE13, UI07, PR 58–60.|
|G|cyan-cpu|Giới hạn trang và căn cứ trích nguồn, BE03 và PR 57.|
|H|shin-hybrid|Có tên trong nhóm backend. Chưa có đầu ra cá nhân đã đối chiếu.|

Bảng Nhận việc Final [13] ghi 49 mục hoàn thành, 6 mục để sau và CT06-GV còn có thể nhận. Đây là trạng thái của bảng ngày 07/12, không dùng để suy ra tỷ lệ đóng góp. Trưởng nhóm cho biết giảng viên đã đồng ý miệng cho nhóm tám người.

Codex và Antigravity hỗ trợ lập trình, rà lỗi, thử và viết tài liệu. Phân tích trong báo cáo đối chiếu với Git, đầu vào và kết quả chạy. Các thành viên chịu trách nhiệm giải thích phần đã sử dụng và rà lại nội dung trước khi nộp.



## Ngày 18/12 · kiểm sau sắp xếp mã

Các commit 2cf2af6 và 0d33bf6 cập nhật hướng dẫn, chuyển 81 tệp giao diện vào assets/ui, giữ URL tương thích và kiểm đóng gói. Kiểm tra CI toàn kho chỉ ra 11 ca lỗi. Đây là lần đo trước khi sửa CI.

Codex hỗ trợ đối chiếu hai lượt CI, dựng LaTeX, viết kịch bản và rà đường dẫn. Đối chiếu bằng nhật ký GitHub, dữ liệu trộn, số trang, thử lại đường dẫn PDF và biên dịch từ ZIP. Không dùng các thao tác này để gán phần trăm đóng góp cho từng người.


## Tuần 21–27/12 · kiểm tra tích hợp và bàn giao

[Chỉnh sửa báo cáo](https://github.com/ngocthuan1505/proj_VA_soandethi/commit/fa851fed0863327bd550f9d63575c81c9dfdaada) bổ sung bốn hình và sửa cách trình bày thuật toán. [Bản sửa đầu](https://github.com/ngocthuan1505/proj_VA_soandethi/commit/b9dceb408f9539b853c8f732b748c6576213a344) xử lý xuất tệp, đối chiếu đáp án và hồi quy giao diện. [Lượt kiểm](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50650679433) phát hiện thêm lỗi quyền Docker và thời điểm đọc danh sách nhắc lịch. [Bản tiếp theo](https://github.com/ngocthuan1505/proj_VA_soandethi/commit/93db7796084fe71c3bce25b06e83df71401f78a8) sửa hai vấn đề này. Xem [kết quả](https://github.com/ngocthuan1505/proj_VA_soandethi/actions/runs/50726744547).

Codex hỗ trợ sửa mã, cập nhật LaTeX và đóng gói. Kiểm lại bằng Chrome, sáu kịch bản trong 04_Evaluation, nhật ký Actions và bản PDF biên dịch. Truy vấn lịch sử main theo tác giả shin-hybrid chưa trả về commit. Không suy ra thành viên không tham gia.
