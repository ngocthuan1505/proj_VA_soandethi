# BE08 · Đối chiếu ảnh trong đề in trên PC

Đề mẫu tổng hợp trong `backend/tests/test_be08_word_pdf_tex_parity.py` có bốn dạng câu, tổng 10 điểm. Câu trả lời ngắn chứa bảng ba cột, ảnh 110 × 72 nằm giữa hai ô M1 và 83. Màn hình bàn soạn dùng cùng nội dung câu, bổ sung mảng phương án và dẫn nguồn rỗng khi định dạng lưu của editor yêu cầu.

| Bản | Microsoft Word xuất PDF | PDF của app | XeLaTeX |
| --- | --- | --- | --- |
| Học sinh | Trang 2/2 | Trang 2/2 | Trang 1/1 |
| Giáo viên | Trang 3/3 | Trang 3/4 | Trang 2/2 |

Các số trên là trang chứa ảnh và tổng số trang của chính đề mẫu. Word mở trực tiếp cả hai DOCX và đọc được 7 công thức OMML ở bản học sinh, 18 ở bản giáo viên. XeLaTeX chạy hai lượt cho mỗi bản. Ca hồi quy kiểm màu ở tâm ảnh, trang chứa chú thích, hai cột liền kề và vị trí ảnh trên hàng dữ liệu. Dấu nhận biết lời giải trong đề mẫu chỉ xuất hiện ở bản giáo viên.

- [Bảng trong bàn soạn](desk-table.png)
- [So cùng bảng ở ba bản in học sinh](bang-hs.png)
- [So cùng bảng ở ba bản in giáo viên](bang-gv.png)

Bản thử trước khi sửa đã thay ảnh trong tệp TEX bằng chữ. Bản sửa nhúng ảnh raster ngay trong tệp TEX. Phân trang của ba công cụ vẫn khác nhau. Khi kiểm bài này, bàn soạn còn thiếu hàng tiêu đề khai báo bằng `headers` và hiện nhãn thư viện cho bảng dữ liệu trạm đo. Hai điểm đó thuộc phần giao diện.
