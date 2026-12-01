# Soạn đề thi

Trợ lý soạn đề thi tiếng Việt. Hệ thống dùng FastAPI cho backend và JavaScript cho giao diện.

**Tester** · [Tải ZIP trong Releases](https://github.com/ngocthuan1505/proj_VA_soandethi/releases) → [Mở app, chọn ca và báo kết quả ở #47](https://github.com/ngocthuan1505/proj_VA_soandethi/issues/47). Giải nén rồi dùng `CHAY_THU_NHOM.cmd` theo hướng dẫn cài uv trong gói. Dùng `CHAY_DEMO_VA_LOG.cmd` nếu cần demo và ghi log JSON.

**Người sửa app** · [Xem lỗi nhóm đã báo](https://github.com/ngocthuan1505/proj_VA_soandethi/issues?q=is%3Aissue+is%3Aopen+label%3Atype%3Abug) → [Sửa qua PR và gửi bản mới cho tester](docs/team/KIEM_THU_NHOM.md#người-sửa-app). Từ commit có CI xanh, dùng [Actions → Phát hành bản thử](.github/workflows/phat-hanh-ban-thu.yml) để đóng ZIP và báo bản mới ở #47.

[Hướng dẫn chạy, demo và log](HUONG_DAN_TEST_NHOM.md) · [Bảng kiểm thử bản 13](docs/testing/NGHIEM_THU_BAN_13.md) · [Nghiệm thu ứng viên 48/49](docs/testing/NGHIEM_THU_UNG_VIEN_48.md) · [Bảng tiến độ nhóm](https://github.com/users/ngocthuan1505/projects/1/views/1)

## Chạy máy chủ dùng chung

**Người vận hành** · [Cài và chạy máy chủ Windows cho nhóm](docs/CHAY_MAY_CHU_DUNG_CHUNG.md) · [Xem các phần Tú bàn giao](docs/BAN_GIAO_BAN_SUA_LOCAL.md).

**Giáo viên** · Mở link do người vận hành gửi, đăng nhập bằng tài khoản riêng rồi [bắt đầu soạn đề](docs/CHAY_MAY_CHU_DUNG_CHUNG.md#giáo-viên-bắt-đầu-từ-đâu).

## Sửa app từ source

Mới đọc mã nguồn? Mở [bản tóm tắt repo trong 5 phút](DOC_REPO_TRONG_5_PHUT.md). **Thành viên mới:** [Cẩm nang có link task và cách bật app](docs/team/HUONG_DAN_GUI_DISCORD.md) · [PDF để gửi Discord](docs/team/HUONG_DAN_NHOM_SOAN_DE_THI.pdf).

Nhận issue trước khi sửa, tạo nhánh từ phiên bản chứa lỗi, thêm kiểm thử hồi quy và mở PR có liên kết issue. [Hướng dẫn đóng góp](CONTRIBUTING.md) · [Báo tiến độ và nghiệm thu](docs/team/BAO_CAO.md).

- Backend nằm trong `backend/`. Từ thư mục đó chạy `uv sync --frozen`, `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .` và `uv run ty check src`.
- Giao diện và kiểm hồi quy Node dùng `npm ci`, `npm test` và `npm run check:team` ở thư mục gốc. Backend Node cũ dùng để đối chiếu.
- Xem số đo GitHub Languages của `main`, kích thước mã của nhánh tích hợp và bằng chứng chạy API Python. [Đối chiếu Python](docs/testing/DOI_CHIEU_PYTHON.md)
- [Yêu cầu môn học](docs/course/README.md) và [kế hoạch tích hợp](docs/testing/KIEM_THU_TICH_HOP.md) lưu các tiêu chí nghiệm thu. Chỉ Thuận vận hành GreenNode.
