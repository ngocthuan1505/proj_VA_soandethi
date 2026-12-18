# ExaMaker · Trợ lý soạn đề thi

ExaMaker giúp giáo viên lập ma trận, soạn và rà câu hỏi theo học liệu, trộn mã đề và xuất bản in riêng cho học sinh và giáo viên. FastAPI xử lý nghiệp vụ bằng Python. JavaScript phụ trách giao diện và trình soạn thảo.

[Hướng dẫn sử dụng](USER_GUIDE.md) · [Bản đồ mã nguồn](DOC_REPO_TRONG_5_PHUT.md) · [Tài liệu](docs/README.md) · [Báo cáo và bằng chứng](docs/reports/README.md)

## Chạy từ mã nguồn

Cài Python 3.12 và [uv](https://docs.astral.sh/uv/). Tại thư mục gốc, chạy lần lượt hai lệnh sau.

```shell
uv sync --project backend --frozen --python 3.12
uv run --project backend --frozen --no-dev --python 3.12 python -m uvicorn mach_backend.local_workspace:app --app-dir backend/src --host 127.0.0.1 --port 4182
```

Mở [bàn soạn cục bộ](http://127.0.0.1:4182/). Giữ cửa sổ lệnh mở trong lúc sử dụng. Nhấn Ctrl+C để dừng. Để kiểm tra nhanh, tạo đề nháp, nhập một câu có công thức, tải lại rồi so bản xuất học sinh với bản giáo viên.

- Nếu dùng bản đóng gói Windows, xem [hướng dẫn chạy và ghi log](HUONG_DAN_TEST_NHOM.md).
- Để dùng trợ lý, xem [cấu hình AI](docs/HUONG_DAN_KET_NOI_AI.md). Giữ khóa và dữ liệu thật ngoài Git.
- Nếu tệp sách chỉ chứa đường dẫn Git LFS, xem [hướng dẫn học liệu](docs/HUONG_DAN_THEM_SACH_GIAO_KHOA.md). Chỉ sử dụng tài liệu được phép.

## Cấu trúc kho

- [assets/ui](assets/ui/) chứa mã bàn soạn và CSS. [assets](assets/) chứa thành phần dùng chung, thư viện và tài nguyên giao diện.
- [backend](backend/) chứa API FastAPI, nghiệp vụ Python và kiểm thử phía máy chủ.
- [tests](tests/) chứa kiểm thử JavaScript và trình duyệt. [scripts](scripts/) chứa công cụ đóng gói, khởi chạy và kiểm tra.
- [docs](docs/README.md) tập hợp hướng dẫn nhóm, kiến trúc và hồ sơ môn học.

## Kiểm thử và phát hành

**Tester** · [Tải ZIP trong Releases](https://github.com/ngocthuan1505/proj_VA_soandethi/releases) → [Mở app, chọn ca và báo kết quả ở #47](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/47). Giải nén rồi dùng `CHAY_THU_NHOM.cmd` theo hướng dẫn cài uv trong gói. Dùng `CHAY_DEMO_VA_LOG.cmd` nếu cần demo và ghi log JSON.

**Người sửa app** · [Xem lỗi nhóm đã báo](https://github.com/ngocthuan1505/proj_VA_soandethi/issues?q=is%3Aissue+is%3Aopen+label%3Atype%3Abug) → [Sửa qua PR và gửi bản mới cho tester](docs/team/KIEM_THU_NHOM.md#người-sửa-app). Từ commit có CI xanh, dùng [Actions → Phát hành bản thử](.github/workflows/phat-hanh-ban-thu.yml) để đóng ZIP và báo bản mới ở #47.

[Hướng dẫn chạy, demo và log](HUONG_DAN_TEST_NHOM.md) · [Bảng kiểm thử bản 13](docs/testing/NGHIEM_THU_BAN_13.md) · [Nghiệm thu ứng viên 48/49](docs/testing/NGHIEM_THU_UNG_VIEN_48.md) · [Bảng tiến độ nhóm](https://github.com/users/ngocthuan1505/projects/1/views/1)

## Chạy máy chủ dùng chung

**Người vận hành** · [Cài và chạy máy chủ Windows cho nhóm](docs/CHAY_MAY_CHU_DUNG_CHUNG.md) · [Xem các phần Tú bàn giao](docs/BAN_GIAO_BAN_SUA_LOCAL.md).

**Giáo viên** · Mở link do người vận hành gửi, đăng nhập bằng tài khoản riêng rồi [bắt đầu soạn đề](docs/CHAY_MAY_CHU_DUNG_CHUNG.md#giáo-viên-bắt-đầu-từ-đâu).

## Đóng góp mã nguồn

Mới đọc mã nguồn? Mở [bản tóm tắt repo trong 5 phút](DOC_REPO_TRONG_5_PHUT.md). **Thành viên mới:** [Cẩm nang có link task và cách bật app](docs/team/HUONG_DAN_GUI_DISCORD.md) · [PDF để gửi Discord](docs/team/HUONG_DAN_NHOM_SOAN_DE_THI.pdf).

Nhận issue trước khi sửa, tạo nhánh từ phiên bản chứa lỗi, thêm kiểm thử hồi quy và mở PR có liên kết issue. [Hướng dẫn đóng góp](CONTRIBUTING.md) · [Báo tiến độ và nghiệm thu](docs/team/BAO_CAO.md).

- Backend nằm trong `backend/`. Từ thư mục đó chạy `uv sync --frozen`, `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .` và `uv run ty check src`.
- Giao diện và kiểm hồi quy Node.js 24 trở lên dùng `npm ci`, `npm test` và `npm run check:team` ở thư mục gốc. Backend Node cũ dùng để đối chiếu.
- Xem số đo GitHub Languages của `main`, kích thước mã của nhánh tích hợp và bằng chứng chạy API Python. [Đối chiếu Python](docs/testing/DOI_CHIEU_PYTHON.md)
- [Yêu cầu môn học](docs/course/README.md) và [kế hoạch tích hợp](docs/testing/KIEM_THU_TICH_HOP.md) lưu các tiêu chí nghiệm thu. Chỉ Thuận vận hành GreenNode.
