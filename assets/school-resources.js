// Chỉ lập danh mục công khai: nội dung đề và đáp án vẫn ở trang của đơn vị phát hành.
const ministry = 'Bộ Giáo dục và Đào tạo';
const hcm = 'Sở Giáo dục và Đào tạo TP.HCM';
const vqa = 'https://vqa.moet.gov.vn/vi/news/';
const thptReference = vqa + 'tin-tuc-su-kien/de-thi-tham-khao-ky-thi-tot-nghiep-thpt-tu-nam-2025-159.html';
const hcmEntrance = 'https://f1.hcm.edu.vn/data/doc/2025/gdphothong/2025_10/22/3584phu-luc-tb-ve-viec-tuyen-sinh-vao-lop-10-thpt-2026-2027_221020258.pdf';

export const SCHOOL_RESOURCES = [
  ['tieu-hoc-huong-dan', [1, 2, 3, 4, 5], 'Nhiều môn', 'Hướng dẫn ra đề', 'Cuối kỳ I 2024–2025 · Ba mức độ đánh giá', 'Tiểu học Phan Đăng Lưu', 'https://c1phandangluu-eakiet.daklak.edu.vn/4177.html'],
  ['toan-1-cuoi-nam', [1], 'Toán', 'Đề kiểm tra', 'Cuối năm 2025–2026', 'Tiểu học Đồng Hòa', 'https://thdonghoa.haiphong.edu.vn/de-kiem-tra/de-kiem-tra-cuoi-nam-mon-toan-lop-1-nam-hoc-2025-2026/ct/18909/681993'],
  ['toan-2-cuoi-nam', [2], 'Toán', 'Đề kiểm tra', 'Cuối năm 2025–2026', 'Tiểu học Đồng Hòa', 'https://thdonghoa.haiphong.edu.vn/de-kiem-tra/de-kiem-tra-cuoi-nam-mon-toan-lop-2-nam-hoc-2025-2026/ct/18909/681991'],
  ['toan-4-ck1', [4], 'Toán', 'Đề kiểm tra', 'Cuối kỳ I 2024–2025 · Có Word', 'Tiểu học Nguyễn Văn Trỗi', 'https://thnguyenvantroi.haiphong.edu.vn/giao-an-de-kiem-tra/de-kiem-tra-cuoi-hoc-ki-1-mon-toan-lop-4-nam-hoc-2024-2025/ctfull/17237/343688'],
  ['vat-li-10-12', [10, 11, 12], 'Vật lí', 'Ma trận và đặc tả', 'Cuối kỳ I 2025–2026', 'THPT Bình Chánh', 'https://thptbinhchanh.hcm.edu.vn/thi-kiem-tra/ma-tran-ban-dac-ta-de-kiem-tra-dinh-ky-cuoi-hoc-ky-1-nam-hoc-2025-2026-mon-vat/ctmb/88053/548784'],
  ['sinh-hoc-10-12', [10, 11, 12], 'Sinh học', 'Ma trận và đặc tả', 'Cuối kỳ I 2025–2026', 'THPT Bình Chánh', 'https://thptbinhchanh.hcm.edu.vn/thi-kiem-tra/ma-tran-ban-dac-ta-de-kiem-tra-dinh-ky-cuoi-hoc-ky-1-nam-hoc-2025-2026-mon-sinh/ctmb/88053/548848'],
  ['lich-su-10-12', [10, 11, 12], 'Lịch sử', 'Ôn tập và ma trận', 'Giữa kỳ II 2025–2026', 'THPT Phú Hòa', 'https://thptphuhoa.hcm.edu.vn/su/noi-dung-on-tap-va-ma-tran-de-giua-ki-ii-mon-lich-su-101112nam-hoc-2025-2026/ctmb/88185/556569'],
  ['toan-3-ck1', [3], 'Toán', 'Đề kiểm tra', 'Cuối kỳ I 2025–2026', 'Tiểu học Nguyễn Văn Trỗi', 'https://thnguyenvantroi.haiphong.edu.vn/giao-an-de-kiem-tra/de-kiem-tra-cuoi-hoc-ki-1-mon-toan-lop-3-nam-hoc-2025-2026/ct/17231/564404'],
  ['toan-tieng-viet-3', [3], 'Toán, Tiếng Việt', 'Đề kiểm tra', 'Cuối kỳ II', 'Tiểu học Tây Hưng', 'https://thtayhung.haiphong.edu.vn/hoc-lieu-so/de-kiem-tra-cuoi-hoc-ki-ii-mon-toan-tieng-viet-lop-3/ctmb/25338/638472'],
  ['tin-3-ck1', [3], 'Tin học', 'Đề + ma trận', 'Cuối kỳ I 2025–2026 · Kèm hướng dẫn chấm', 'Tiểu học Nhật Tân', 'https://thnhattan.ninhbinh.edu.vn/tai-nguyen/de-kiem-tra-cuoi-hoc-ki-i-mon-tin-hoc-lop-3-nam-hoc-2025-2026'],
  ['thcs-nguyen-duc-canh', [6, 7, 8, 9], 'Nhiều môn', 'Ma trận và đặc tả', 'Giữa kỳ I 2025–2026 · Có Word', 'THCS Nguyễn Đức Cảnh', 'https://thcsnguyenduccanh.hcm.edu.vn/chuyen-mon/ma-tran-kiem-tra-giua-ky-1-nam-hoc-2025-2026/ctmb/12099/723085'],
  ['scholastic-publisher', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'Nhiều môn', 'Sách giáo khoa điện tử', 'Tra cứu bộ sách của nhà xuất bản', 'Nhà xuất bản Giáo dục Việt Nam', 'https://truonghocsoquocgia.nxbgd.vn/'],
  ['toan-5-ck2', [5], 'Toán', 'Đề + ma trận', 'Cuối năm 2024–2025', 'Tiểu học Chu Văn An', 'https://c1chuvanan.pgddaksong.edu.vn/wp-content/uploads/2025/06/ToanCuoiNam.pdf'],
  ['toan-5-gk1', [5], 'Toán', 'Đề kiểm tra', 'Giữa kỳ I 2025–2026', 'Tiểu học Nguyễn Văn Trỗi', 'https://thnguyenvantroi.haiphong.edu.vn/giao-an-de-kiem-tra/de-kiem-tra-giua-hoc-ki-1-mon-toan-lop-5-nam-hoc-2025-2026/ct/17239/564389'],
  ['toan-5-ck1', [5], 'Toán', 'Đề kiểm tra', 'Cuối kỳ I 2024–2025', 'Tiểu học Nguyễn Văn Trỗi', 'https://thnguyenvantroi.haiphong.edu.vn/giao-an-de-kiem-tra/de-kiem-tra-cuoi-hoc-ki-1-mon-toan-lop-5-nam-hoc-2024-2025/ctfull/17239/343689'],
  ['toan-5-bau-sen', [5], 'Toán', 'Đề kiểm tra', 'Cuối kỳ I 2024–2025', 'Tiểu học Bàu Sen', 'https://thbausen.hcm.edu.vn/chuyen-mon/kiem-tra-cuoi-hoc-ki-i-nam-hoc-2024-2025-mon-toan-lop-5/ct/21695/1267639'],
  ['tieng-viet-5', [5], 'Tiếng Việt', 'Đề kiểm tra', 'Cuối kỳ I 2024–2025 · Phần viết', 'Tiểu học Bàu Sen', 'https://thbausen.hcm.edu.vn/chuyen-mon/kiem-tra-cuoi-hoc-ki-i-nam-hoc-2024-2025-mon-tieng-viet-phan-viet-lop-5/ct/21695/1267640'],
  ['toan-6-9', [6, 7, 8, 9], 'Toán', 'Đề + ma trận', 'Cuối kỳ I 2025–2026 · Kèm đặc tả và đáp án', 'TH–THCS Tân Trung', 'https://th-thcstantrung.hcm.edu.vn/bac-hoc-trung-hoc-co-so/de-kiem-tra-khoi-6-7-8-9-mon-toan-cuoi-hoc-ki-i-nam-hoc-2025-2026-de-dac-ta-ma/ct/107756/733960'],
  ['toan-6', [6], 'Toán', 'Đề + ma trận', 'Cuối kỳ I 2025–2026', 'THCS Đông Hòa', 'https://thcsdonghoa.hcm.edu.vn/hoat-dong-chuyen-mon/ma-tran-de-kiem-tra-cuoi-ky-i-mon-toan-6-nam-hoc-2025-2026/ct/109805/733537'],
  ['tin-8', [8], 'Tin học', 'Đề kiểm tra', 'Cuối kỳ I 2025–2026 · Mã 03', 'THCS Tân Quý Tây', 'https://filethcs.hcm.edu.vn/data/doc/2026/thcstanquytay/2026_1/17/tinhoc-8de3ktchki_171202610.pdf'],
  ['van-6-9', [6, 7, 8, 9], 'Ngữ văn', 'Ma trận và đặc tả', 'Cuối kỳ I 2025–2026', 'THCS Đông Thạnh', 'https://thcsdongthanh.hcm.edu.vn/ma-tran-de-nh25-26/cmb/109759/3'],
  ['anh-6-9', [6, 7, 8, 9], 'Tiếng Anh', 'Ôn tập và ma trận', 'Giữa kỳ I 2025–2026', 'THCS Trần Quang Khải', 'https://thcstranquangkhaiq12.hcm.edu.vn/anh/noi-dung-on-tap-kiem-tra-giua-hoc-ki-1-khoi-6789-nam-hoc-2025-2026/ctmb/85452/722743'],
  ['thcs-phu-tho', [6, 7, 8, 9], 'Nhiều môn', 'Đề + ma trận', 'Cuối kỳ I 2025–2026 · Kèm đáp án', 'THCS Phú Thọ', 'https://thcsphutho.hcm.edu.vn/hoat-dong-chuyen-mon/truong-thcs-phu-tho-cong-khai-de-kiem-tra-cuoi-hki-dap-an-ma-tran-nam-hoc-2025/ctfull/12582/733593'],
  ['ts10-bac-lieu-matrix', [9], 'Toán', 'Ma trận và đặc tả', 'Tuyển sinh 10 năm học 2025–2026 · Công văn 216', 'Sở GDĐT Bạc Liêu · bản công bố lưu tại Navi', 'https://navi.edu.vn/thu-vien/wp-content/uploads/2025/05/ma-tran-dac-ta-de-thi-tuyen-sinh-vao-10-mon-toan-nam-2025-2026-so-gddt-bac-lieu.pdf'],
  ['ts10-bac-lieu-exam', [9], 'Toán', 'Đề chính thức', 'Tuyển sinh 10 năm học 2025–2026 · Toán không chuyên · PDF scan', 'Sở GDĐT Bạc Liêu · bản công bố lưu tại Navi', 'https://navi.edu.vn/thu-vien/wp-content/uploads/2025/05/de-thi-tuyen-sinh-lop-10-mon-toan-nam-2025-2026-so-gddt-bac-lieu.pdf'],
  ['ts10-2024', [9], 'Toán, Ngữ văn, Tiếng Anh', 'Đề và đáp án', 'Tuyển sinh 10 năm học 2024–2025', hcm + ' · THPT Hàn Thuyên đăng', 'https://thpthanthuyen.hcm.edu.vn/ban-tin-cchc-cua-trung-uong/de-thi-va-dap-an-ky-thi-tuyen-sinh-vao-lop-10-trung-hoc-pho-thong-cong-lap-nam/ctfull/91337/504500'],
  ['ts10-2026', [9], 'Toán, Ngữ văn, Tiếng Anh', 'Đề tham khảo', 'Tuyển sinh 10 năm học 2026–2027 · Thông báo 3584', hcm, hcmEntrance],
  ['ts10-2026-nang-luc', [9], 'Toán, Ngữ văn, Tiếng Anh', 'Hướng dẫn ra đề', 'Tuyển sinh 10 năm học 2026–2027 · Yêu cầu và cấp độ tư duy', hcm + ' · THCS Trần Quang Khải đăng', 'https://thcstranquangkhaitanphu.hcm.edu.vn/tuyen-sinh-huong-nghiep/cau-truc-yeu-cau-danh-gia-va-bang-nang-luc-cap-do-tu-duy-de-tuyen-sinh-vao-lop/ctmb/105175/721642'],
  ['hoa-10-gk1', [10], 'Hóa học', 'Ma trận và đặc tả', 'Giữa kỳ I 2025–2026', 'THPT Phong Phú', 'https://filethpt.hcm.edu.vn/data/doc/2025/thptphongphu/h10ma-tran-va-bang-dac-ta-gki25-26_161020258.pdf'],
  ['hoa-10-ck1', [10], 'Hóa học', 'Ma trận và đặc tả', 'Cuối kỳ I 2025–2026', 'THPT Nguyễn Hiền', 'https://filethpt.hcm.edu.vn/data/doc/2025/thptnguyenhien/tohoanguyenhien/2025_12/3/ma-tran-hoc-ki-1-mon-hoa-hoc_312202511.pdf'],
  ['van-10-ck1', [10], 'Ngữ văn', 'Đáp án và barem', 'Cuối kỳ I 2025–2026', 'THPT Nguyễn Thị Minh Khai', 'https://filethpt.hcm.edu.vn/data/doc/2025/thptnguyenthiminhkhai/anhthu/2025_12/27/ngu-van-dap-an-de-kiem-tra-hoc-ki-1-nam-hoc-2025-2026_2712202521.pdf'],
  ['thpt-an-lac', [10, 11, 12], 'Nhiều môn', 'Ma trận và đặc tả', 'Cuối kỳ I 2025–2026', 'THPT An Lạc', 'https://thptanlac.hcm.edu.vn/tin-tuc-giao-duc/thong-bao-ma-tran-dac-ta-de-kiem-tra-cuoi-hoc-ki-i-nam-hoc-2025-2026-tat-ca-cac/ctmb/96948/548523'],
  ['thpt-2025-tham-khao', [12], 'Nhiều môn', 'Đề tham khảo', 'Tốt nghiệp THPT từ 2025 · 18 đề', ministry, thptReference],
  ['thpt-2025-dap-an', [12], 'Nhiều môn', 'Đáp án', 'Tốt nghiệp THPT 2025 · GDPT 2018 và 2006', ministry, vqa + 'tin-tuc-su-kien/cong-bo-dap-an-cac-mon-thi-cua-ky-thi-tot-nghiep-thpt-2025-208.html'],
  ['thpt-2025-cau-truc', [12], 'Nhiều môn', 'Hướng dẫn ra đề', 'Định dạng đề tốt nghiệp THPT từ 2025', ministry, vqa + 'thong-bao/cau-truc-dinh-dang-de-thi-tot-nghiep-thpt-tu-nam-2025-74.html'],
].map(([id, grades, subject, kind, period, publisher, url]) => ({id, grades, subject, kind, period, publisher, url}));

// Các chỉ tiêu và trọng số của Công văn 216, trang 1. Tên mạch được diễn đạt ngắn.
export const BAC_LIEU_MATH_MATRIX = [
  ['Phương trình quy về bậc nhất', [1, 0, 0, 0], [2, null, null, null]],
  ['Hệ hai phương trình bậc nhất hai ẩn', [0, 0, 1, 0], [null, null, 4, null]],
  ['Căn bậc hai', [1, 0, 0, 0], [2, null, null, null]],
  ['Biến đổi biểu thức chứa căn bậc hai', [0, 1, 0, 0], [null, 4, null, null]],
  ['Hàm số và đồ thị', [1, 1, 0, 0], [2, 4, null, null]],
  ['Phương trình bậc hai và hệ thức Viète', [1, 1, 0, 1], [2, 4, null, 2]],
  ['Đường tròn ngoại tiếp, nội tiếp và đa giác đều', [0, 1, 1, 1], [null, 4, 2, 4]],
  ['Thống kê và xác suất', [0, 1, 0, 0], [null, 4, null, null]],
].map(([topic, targets, pointsByLevelQ4]) => ({topic, targets, pointsByLevelQ4, type: 'essay'}));


// Thông báo 3584, phụ lục trang 3–4: điểm từng bài. Mức dưới đây là gợi ý để thầy cô chỉnh.
const HCM_MATH_STRUCTURE = [
  ['Đồ thị parabol', 1, 1.5],
  ['Phương trình bậc hai và hệ thức Viète', 1, 1],
  ['Thống kê và xác suất trong thực tế', 2, 1.5],
  ['Lập và sử dụng biểu thức', 2, 1],
  ['Đo lường trong bài toán hình học thực tế', 2, 1],
  ['Mô hình hóa bằng phương trình hoặc hệ phương trình', 2, 1],
  ['Hình học phẳng và tính toán', 3, 3],
].map(([topic, level, points]) => ({
  topic, type: 'essay', targets: [0, 1, 2, 3].map(index => Number(index === level)), pointsQ4: points * 4,
}));

export function isSafeSchoolResourceUrl(url) {
  return /^https?:\/\//i.test(String(url ?? '').trim());
}

export const SCHOOL_MATRIX_PRESETS = {
  'ts10-bac-lieu-matrix': {
    title: 'Tuyển sinh 10 · Toán · Bạc Liêu', rows: BAC_LIEU_MATH_MATRIX,
    label: 'Dùng ma trận này · 13 câu/ý, 10 điểm',
  },
  'ts10-2026': {
    title: 'Tuyển sinh 10 · Toán · TP.HCM', rows: HCM_MATH_STRUCTURE,
    label: 'Dùng cơ cấu Toán · 7 bài, 10 điểm',
    note: 'Lấy số bài và điểm từ đề tham khảo. Mức độ là gợi ý để thầy cô điều chỉnh.',
  },
};
