/* Thanh lệnh kiểu Word cho bàn soạn: nhóm các chức năng sẵn có, gọi qua data-action
   nên dùng chung bộ xử lý của app.js, không có nghiệp vụ riêng. Không lặp nút đã hiện sẵn:
   công thức (thanh định dạng), xuất đề (thanh tiêu đề), trợ lý AI (nút nổi). */
const ICONS = {
  generate: '<path d="M14 3H6v18h12V7zM14 3v4h4M12 10v7M8.5 13.5h7"/>',
  heading: '<path d="M4 5h16M7 9h10M4 14h16v6H4z"/>',
  page: '<path d="M6 3h12v18H6zM9 7h6M9 11h6"/>',
  break: '<path d="M6 3v5h12V3M6 21v-5h12v5M3 12h3M9 12h2M14 12h2M19 12h2"/>',
  omr: '<rect x="5" y="3" width="14" height="18" rx="1"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="8" r="1.5"/><circle cx="9" cy="13" r="1.5"/><circle cx="15" cy="13" r="1.5"/><path d="M8 17.5h8"/>',
  find: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  mcq: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  essay: '<path d="M5 6h14M5 10h14M5 14h14M5 18h9"/>',
  types: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8M8 12h8"/>',
  library: '<path d="M5 4h5v16H5zM10 4h5v16h-5zM16 5l4 1-3 14-4-1"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  figure: '<path d="M12 4 3 19h18z"/>',
  table: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 10h18M3 14.5h18M9 5v14M15 5v14"/>',
  shuffle: '<path d="M4 7h4l8 10h4M4 17h4l8-10h4M17 4l3 3-3 3M17 14l3 3-3 3"/>',
  bank: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  matrix: '<path d="M4 4h16v16H4zM4 9.5h16M4 15h16M9.5 4v16"/>',
  check: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6zM9 12l2 2 4-4"/>',
  chart: '<path d="M4 20h16M7 17v-6M12 17V6M17 17v-9"/>',
  share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v5l3 2"/>',
};

export const RIBBON_GROUPS = [
  ['Thêm câu hỏi', [['add-question', 'mcq', 'Trắc nghiệm'], ['add-essay', 'essay', 'Tự luận'], ['studio-question', 'types', 'Dạng khác'], ['generate', 'generate', 'Từ tài liệu']]],
  ['Chèn', [['subject-library', 'library', 'Mẫu theo môn'], ['insert-image', 'image', 'Hình ảnh'], ['geometry', 'figure', 'Hình vẽ'], ['studio-table', 'table', 'Bảng']]],
  ['Trang đề', [['metadata', 'heading', 'Đầu đề'], ['studio-layout', 'page', 'Khổ giấy'], ['page-break', 'break', 'Ngắt trang']]],
  ['Công cụ đề', [['open-variant-studio', 'shuffle', 'Trộn đề'], ['question-bank', 'bank', 'Ngân hàng câu'], ['matrix', 'matrix', 'Ma trận'], ['exam-analytics', 'chart', 'Phân tích đề'], ['export-omr-student', 'omr', 'Phiếu OMR']]],
  ['Xem lại', [['check-all', 'check', 'Kiểm phép tính'], ['history', 'history', 'Lịch sử'], ['studio-replace', 'find', 'Tìm & thay']]],
  ['Chia sẻ', [['share', 'share', 'Chia sẻ đề']]],
];

export function ribbonHTML() {
  return RIBBON_GROUPS.map(([name, items]) => `<div class="word-ribbon-group" role="group" aria-label="${name}"><div class="word-ribbon-items">${items
    .map(([action, icon, label]) => `<button type="button" data-ribbon="${action}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg><span>${label}</span></button>`)
    .join('')}</div><span class="word-ribbon-name" aria-hidden="true">${name}</span></div>`).join('');
}

function mount(app) {
  const workspace = app.querySelector(':scope > .workspace');
  if (!workspace || app.querySelector(':scope > .word-ribbon')) return;
  const bar = document.createElement('div');
  bar.className = 'word-ribbon';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Thanh lệnh soạn đề');
  bar.innerHTML = ribbonHTML();
  // Chỉ gắn data-action trong lúc bấm, để mỗi chức năng không xuất hiện hai lần trong DOM.
  bar.addEventListener('click', event => {
    const button = event.target.closest('[data-ribbon]');
    if (!button) return;
    button.dataset.action = button.dataset.ribbon;
    setTimeout(() => delete button.dataset.action);
  }, true);
  workspace.before(bar);
  place();
}

/* Trình đơn Tệp…Công cụ xổ ra thành dải ngang đè đúng vị trí ribbon (CSS đọc hai biến này). */
function place() {
  const bar = document.querySelector('#app > .word-ribbon');
  if (!bar) return;
  const { top, height } = bar.getBoundingClientRect();
  document.documentElement.style.setProperty('--ribbon-top', `${Math.round(top)}px`);
  document.documentElement.style.setProperty('--ribbon-h', `${Math.round(height)}px`);
}

if (typeof document !== 'undefined') {
  const app = document.getElementById('app');
  if (app) {
    new MutationObserver(() => mount(app)).observe(app, { childList: true });
    mount(app);
    addEventListener('resize', place);
    document.addEventListener('click', place, true);
  }
}
