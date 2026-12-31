# ExaMaker · CSC10014

Tệp gốc là main.tex. Biên dịch bằng XeLaTeX hai lần để cập nhật số trang và mục lục.

    xelatex -no-shell-escape main.tex
    xelatex -no-shell-escape main.tex

Trên Overleaf, tải ZIP mã nguồn bằng Upload Project rồi chọn XeLaTeX và main.tex. Bản PDF bàn giao biên dịch với Times New Roman trên Windows. Khi thiếu phông này, dự án dùng TeX Gyre Termes nên có thể thay đổi ngắt dòng.

Điền tên và MSSV tại thanhvien.tex theo mã A–H của Phụ lục B. Bìa ở bia.tex. Thư mục chuong chứa tóm tắt, tám chương, bốn phụ lục và tài liệu tham khảo. Các lệnh clearpage giữ bố cục từng trang. Nếu thêm nội dung dài, rà lại các lệnh ngắt trang. Hình và bảng được đánh số tự động. Các dẫn chiếu viết trong đoạn văn cần rà lại khi đổi thứ tự.

Nguồn ứng dụng là main 93db779. Tệp PDF trong hinh là sơ đồ và biểu đồ, không chứa trang báo cáo dựng sẵn.
