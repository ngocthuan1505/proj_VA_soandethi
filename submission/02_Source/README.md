# Chạy ExaMaker trên máy mới

[Mã ứng dụng 93db779](https://github.com/ngocthuan1505/proj_VA_soandethi/tree/93db7796084fe71c3bce25b06e83df71401f78a8) nằm ở gốc kho. Dùng Git LFS để lấy tài sản nhị phân. Cài Git, Git LFS, uv, Python 3.12 và Chrome. Chỉ cần Node 24 khi kiểm giao diện hoặc dựng lại editor.

## Lấy đúng bản đã đo

    git lfs install
    git clone -b codex/submission-package https://github.com/ngocthuan1505/proj_VA_soandethi.git ExaMaker
    cd ExaMaker
    git lfs pull
    git diff 93db7796084fe71c3bce25b06e83df71401f78a8 -- backend assets tests Dockerfile
    cd backend
    uv sync --frozen
    uv run --frozen python ../submission/04_Evaluation/Mo-ban-soan.py

Lệnh diff phải rỗng. Mở [bàn soạn](http://127.0.0.1:4198/?view=workspace), chọn đề Toán 12, kiểm 23 câu và chuyển sang chế độ giáo viên. Dừng bằng Ctrl+C. Mỗi lần mở tạo một kho tạm mới. Nếu cổng 4198 bận, dừng phiên thử cũ trước khi chạy lại.

[pyproject.toml](../../backend/pyproject.toml) và [uv.lock](../../backend/uv.lock) cố định môi trường Python. [package-lock.json](../../package-lock.json) khóa phụ thuộc giao diện. Từ gốc kho, chạy lần lượt `npm ci`, `npm test`, `npm run check:team` và `npm run build-editor`. Đặt BROWSER_PATH tới tệp thực thi Chrome nếu máy không tự tìm thấy. Xem [cấu hình minh họa](demo.env.example). Kịch bản tự đặt các biến, không cần tạo .env hay đăng nhập dịch vụ AI.

Để kiểm tra không mở cổng, thêm `--test` vào lệnh cuối. Máy chủ thử phải nhận PUT và trả lại đúng 23 câu từ GET. Xem [đánh giá](../04_Evaluation/) và [trình diễn](../06_Demo/).
