import {esc} from './core.js';

export const HOME_GUIDES = [
  {id: 'start', kind: 'Bắt đầu', title: 'Bắt đầu soạn một đề', steps: [
    'Ở trang chủ, bấm nút xanh "Tạo đề mới".',
    'Gõ câu hỏi thẳng vào trang giấy trắng.',
    'Mở menu "Tệp", chọn "Xuất Word / PDF" để tải đề.',
    'Không cần bấm lưu: đề tự lưu, dòng "Đã lưu" cạnh tên đề cho biết điều đó.',
  ]},
  {id: 'questions', kind: 'Câu hỏi', title: 'Thêm và sửa câu hỏi', steps: [
    'Bấm "Thêm câu hỏi" ở cuối trang đề để thêm câu mới.',
    'Bấm "Thêm câu theo dạng" rồi chọn Trắc nghiệm, Tự luận, Đúng–sai hoặc Trả lời ngắn.',
    'Muốn sửa: bấm vào chữ trong câu và gõ lại.',
    'Muốn điền đáp án, lời giải: bấm "Đáp án" ở thanh công cụ phía trên hoặc cuối màn hình; bấm "Đề" để quay lại bản cho học sinh.',
  ]},
  {id: 'insert', kind: 'Chèn', title: 'Chèn công thức, hình và bảng', steps: [
    'Công thức toán: bấm nút ∑ trên thanh chữ (cạnh nút in đậm, nghiêng).',
    'Ảnh có sẵn: bấm icon hình ảnh trên thanh công cụ. Dùng icon bảng để chèn bảng; mở menu Chèn để tìm công cụ vẽ.',
    'Đổi phông, cỡ chữ, in đậm, tô màu: dùng thanh chữ ngay trên trang đề.',
  ]},
  {id: 'reuse', kind: 'Dùng lại', title: 'Dùng lại đề và câu hỏi cũ', steps: [
    'Mở lại đề đã soạn: bấm "Kho đề" trên thanh trên cùng. Lỡ xóa thì vào Thùng rác trong Kho đề để lấy lại.',
    'Lấy câu đã lưu: bấm "Ngân hàng", lọc theo môn, chủ đề, mức độ rồi chèn vào đề.',
    'Trong phần Nguồn của đề, bấm "Thêm nguồn" để tải ảnh hoặc PDF. Đối chiếu nội dung đọc được trước khi sử dụng.',
  ]},
  {id: 'ai', kind: 'Trợ lý AI', title: 'Nhờ trợ lý AI soạn giúp', steps: [
    'Bấm nút "Hỏi AI" hoặc biểu tượng trợ lý ở góc dưới bên phải màn hình để mở khung Trợ lý AI.',
    'Gõ yêu cầu bằng lời thường, ví dụ: "Soạn 5 câu trắc nghiệm Toán 10 về hàm số bậc hai".',
    'AI chỉ đề xuất; câu chỉ vào đề khi bạn bấm đồng ý. Không ưng thì bấm Hoàn tác (Ctrl+Z).',
    'Muốn AI bám theo sách hay tài liệu của bạn: ở cột "Tài liệu" bên trái, mở tab "Nguồn" và bấm "Thêm nguồn".',
  ]},
  {id: 'matrix', kind: 'Ma trận', title: 'Lập ma trận rồi soạn đề theo ma trận', steps: [
    'Bấm "Ma trận" trên thanh trên cùng, rồi "Tạo ma trận mới".',
    'Điền số câu cho từng chủ đề ở các mức Biết, Hiểu, Vận dụng; bảng tự cộng điểm.',
    'Bấm "Soạn đề theo ma trận" để trợ lý soạn bản nháp đúng cấu trúc, bạn duyệt từng câu.',
  ]},
  {id: 'export', kind: 'In ấn', title: 'Trộn mã đề, in và chấm', steps: [
    'Mở mục "Công cụ" → "Chia mã đề" trên thanh menu để tạo các mã đề và bảng đáp án tương ứng.',
    'In ngay: bấm Ctrl+P. Để tải file, mở Tệp → Xuất Word / PDF.',
    'Phiếu tô trắc nghiệm để chấm máy: bấm "Phiếu OMR".',
    'Trước khi in nên bấm "Kiểm phép tính" để rà lỗi.',
  ]},
  {id: 'tips', kind: 'Mẹo', title: 'Không tìm thấy nút? Mẹo nhanh', steps: [
    'Bấm Ctrl+K rồi gõ tên việc cần làm (ví dụ "trộn đề"), chọn trong danh sách.',
    'Ctrl+Z: hoàn tác. Ctrl+Y: làm lại. Ctrl+H: tìm và thay chữ.',
    'Về trang chủ bằng logo ExaMaker ở góc trái, rồi mở mục Hướng dẫn sử dụng.',
  ]},
];

const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
export function renderHomeGuidesHTML() {
  return `<section class="home-guide-panel" aria-labelledby="home-guide-heading"><div class="home-guide-head"><div><h2 id="home-guide-heading">Hướng dẫn sử dụng</h2><p>Chọn việc cần làm để xem từng bước</p></div><button type="button" class="home-guide-all" data-action="open-guide">Xem tất cả ${arrow}</button></div><ol class="home-guide-list">${HOME_GUIDES.map((g,i)=>`<li><button type="button" class="home-guide-row" data-action="open-guide" data-guide="${esc(g.id)}"><span class="home-guide-number" aria-hidden="true">${String(i+1).padStart(2,'0')}</span><span class="home-guide-title">${esc(g.title)}</span><small>${esc(g.kind)}</small>${arrow}</button></li>`).join('')}</ol></section>`;
}
export function renderGuideHTML(focusId = '') {
  const selected = HOME_GUIDES.some(g=>g.id===focusId) ? focusId : 'start';
  return `<div class="home-guide-modal">${HOME_GUIDES.map(g=>`<details class="home-guide-item"${selected===g.id?' open':''} data-guide-id="${esc(g.id)}"><summary><span><small>${esc(g.kind)}</small><b>${esc(g.title)}</b></span>${arrow}</summary><ol>${g.steps.map(step=>`<li>${esc(step)}</li>`).join('')}</ol></details>`).join('')}</div>`;
}
