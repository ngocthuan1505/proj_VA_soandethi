// Lớp component dùng chung (đề xuất đồng nhất giao diện).
// 1. Giữ assets/components.css ở cuối <head> để thắng các khối <style> do module tự chèn.
// 2. Thay ô chọn tệp gốc ("Choose File / No file chosen") bằng vùng chọn tệp tiếng Việt.
//    Giữ nguyên phần tử input nên mọi listener cũ vẫn chạy.
// 3. Khi mở hộp thoại, không để con trỏ dừng ở nút × (đưa vào ô nhập đầu tiên nếu dùng chuột).

const LINK_ID = 'mach-components-css';

function keepStylesheetLast() {
  const link = document.getElementById(LINK_ID);
  if (!link) return;
  if (document.head.lastElementChild !== link) document.head.appendChild(link);
}

function fileLabel(input) {
  const files = input.files ? [...input.files] : [];
  if (!files.length) return 'Chưa chọn tệp · hoặc kéo thả vào đây';
  if (files.length === 1) return files[0].name;
  return `${files.length} tệp đã chọn`;
}

export function enhanceFileInput(input) {
  if (!(input instanceof HTMLInputElement) || input.type !== 'file') return false;
  if (input.dataset.mcFile === '1' || input.closest('.mc-file')) return false;
  if (input.hidden || getComputedStyle(input).display === 'none') return false;
  const box = document.createElement('span');
  box.className = 'mc-file';
  const btn = document.createElement('span');
  btn.className = 'mc-file-btn';
  btn.textContent = input.multiple ? 'Chọn các tệp' : 'Chọn tệp';
  const name = document.createElement('span');
  name.className = 'mc-file-name';
  input.parentNode.insertBefore(box, input);
  box.append(btn, name, input);
  input.dataset.mcFile = '1';
  const sync = () => {
    name.textContent = fileLabel(input);
    box.classList.toggle('has-file', Boolean(input.files && input.files.length));
  };
  input.addEventListener('change', sync);
  input.addEventListener('dragenter', () => box.classList.add('is-dragging'));
  for (const type of ['dragleave', 'drop']) input.addEventListener(type, () => box.classList.remove('is-dragging'));
  sync();
  return true;
}

function enhanceWithin(root) {
  if (!root) return;
  if (root instanceof HTMLInputElement) {
    if (root.type === 'file') enhanceFileInput(root);
    return;
  }
  if (!root.querySelectorAll || root.classList?.contains('wb-library') || root.classList?.contains('wb-library-card') || root.classList?.contains('wb-exam-paper')) return;
  root.querySelectorAll('#dialog input[type="file"], #dialog-layer2 input[type="file"], .floating-panel input[type="file"]').forEach(enhanceFileInput);
}

function settleDialogFocus(dialog) {
  setTimeout(() => {
    const active = document.activeElement;
    if (!dialog?.open || !active || !active.matches?.('.modal-head > button[data-action="close"], .modal-head > button[data-action="close-top-modal"]')) return;
    const finePointer = window.matchMedia?.('(pointer: fine)').matches;
    const candidates = finePointer
      ? [...dialog.querySelectorAll('.modal-body :is(input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]), select, textarea):not(:disabled)')]
      : [];
    const field = candidates.find((el) => {
      const closedDetails = el.closest?.('details:not([open])');
      if (closedDetails && !closedDetails.querySelector('summary')?.contains?.(el)) return false;
      return Boolean(el.offsetParent);
    });
    if (field) {
      field.focus({ preventScroll: true });
      return;
    }
    const title = dialog.querySelector('.modal-head h2');
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }, 0);
}

/*
 * Bàn soạn 3 cột (từ 1101px): thanh điều hướng dọc bên trái, trình đơn dưới tên đề,
 * thanh công cụ, thước và dòng Đề/Đáp án rộng đúng bằng tờ đề.
 */
// Từ bề rộng này dùng bố cục 3 cột (thanh điều hướng dọc bên trái, thanh công cụ khớp tờ đề).
let observedHeader = null;
const headerObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleCompact()) : null;
const wideQuery = typeof matchMedia === 'function' ? matchMedia('(min-width: 1101px)') : null;

export function compactWorkspace(root = document) {
  const html = root.documentElement;
  const menu = root.querySelector('.header-document-menu');
  const header = root.querySelector('header.top.document-header');
  const bar = root.querySelector('.workspace .editing-bar');
  // Bố cục 3 cột: trình đơn Tệp…Công cụ luôn nằm dưới tên đề, thanh công cụ là một thẻ riêng trên tờ đề.
  html.classList.toggle('bo-cuc-ban-soan', !!bar && !(wideQuery && !wideQuery.matches));
  html.classList.remove('ban-soan-gon');
  if (menu && header) {
    const doc = header.querySelector('.mvp-document');
    const target = doc || header;
    if (menu.parentElement !== target) target.append(menu);
  }
  // Thước luôn hiện (đã bỏ nút bật/tắt Thước).
  html.classList.add('hien-thuoc');
  if (headerObserver && header !== observedHeader) {
    if (observedHeader) headerObserver.unobserve(observedHeader);
    if (header) headerObserver.observe(header);
    observedHeader = header;
  }
  if (header) {
    const top = Math.ceil(header.getBoundingClientRect().bottom) + 'px';
    if (html.style.getPropertyValue('--workspace-top') !== top) html.style.setProperty('--workspace-top', top);
    if (html.style.getPropertyValue('--header-actual-h') !== top) html.style.setProperty('--header-actual-h', top);
  }

  root.querySelectorAll('.ruler-toggle').forEach(button => button.remove());
  if (bar) {
    // Dòng trạng thái cạnh nút Đề/Đáp án: lấy từ tóm tắt đề ở chân trang (đã có sẵn số câu, điểm, bản).
    let status = bar.querySelector('.paper-status');
    if (!status) {
      status = root.createElement('span');
      status.className = 'paper-status';
      status.setAttribute('aria-live', 'polite');
      bar.append(status);
    }
    const text = (root.querySelector('.main-footer .footer-legacy-meta')?.textContent || '').trim();
    if (status.textContent !== text) status.textContent = text;
  }
}
/* Thanh công cụ và dòng Đề/Đáp án rộng đúng bằng tờ đề, thẳng hai mép với tờ đề. */
const paperObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleCompact()) : null;
let observedPaper = null;
export function alignToolbarToPaper(root = document) {
  const bar = root.querySelector('.workspace .editing-bar');
  const paper = root.querySelector('.workspace .paper-scroll .paper');
  if (paperObserver && paper !== observedPaper) {
    // Theo dõi cả khung cuộn: khi cột trái đổi bề rộng, tờ đề dời chỗ mà không đổi kích thước.
    paperObserver.disconnect();
    if (paper) {
      paperObserver.observe(paper);
      if (paper.parentElement) paperObserver.observe(paper.parentElement);
    }
    observedPaper = paper;
  }
  if (!bar) return;
  let left = 0;
  let width = 0;
  if (paper && root.documentElement.classList.contains('bo-cuc-ban-soan')) {
    const barBox = bar.getBoundingClientRect();
    const paperBox = paper.getBoundingClientRect();
    left = Math.round(Math.max(0, paperBox.left - barBox.left));
    width = Math.round(Math.min(paperBox.width, barBox.width - left));
    if (width < 480) {
      left = 0;
      width = 0;
    }
  }
  const values = { '--paper-x': left + 'px', '--paper-w': width ? width + 'px' : '100%' };
  // Bề rộng thật của khung Trợ lý, để bot Hỏi AI dừng sát mép trái khung khi mở.
  const assistant = root.querySelector('.workspace aside.assistant');
  const assistantWidth = assistant ? Math.round(assistant.getBoundingClientRect().width) : 0;
  if (assistantWidth) root.documentElement.style.setProperty('--assistant-live-w', assistantWidth + 'px');
  // Đặt trên .main để thanh công cụ (ở trên) và thanh quy trình (ở chân) cùng thẳng mép với tờ đề.
  const host = bar.closest('.main') || bar;
  for (const [key, value] of Object.entries(values)) {
    if (host.style.getPropertyValue(key) !== value) host.style.setProperty(key, value);
  }
}

let compactFrame = 0;
function scheduleCompact() {
  if (compactFrame) return;
  compactFrame = requestAnimationFrame(() => {
    compactFrame = 0;
    compactWorkspace();
    alignToolbarToPaper();
  });
}

function start() {
  keepStylesheetLast();
  document.documentElement.classList.add('hien-thuoc');
  compactWorkspace();
  document.defaultView?.addEventListener('resize', scheduleCompact);
  // Bot Hỏi AI: hiệu ứng nảy + gợn sóng mỗi lần bấm (lớp tự gỡ khi hoạt ảnh xong).
  document.addEventListener('pointerdown', (event) => {
    const bot = event.target.closest?.('header.top .ai-button');
    if (!bot) return;
    bot.classList.remove('is-tapped');
    void bot.offsetWidth;
    bot.classList.add('is-tapped');
  });
  document.addEventListener('animationend', (event) => {
    if (event.animationName === 'ai-bot-tap') event.target.closest?.('.ai-button')?.classList.remove('is-tapped');
  });

  new MutationObserver(keepStylesheetLast).observe(document.head, { childList: true });
  enhanceWithin(document);
  new MutationObserver((records) => {
    let needsCompact = false;
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.attributeName === 'open' && record.target?.matches?.('dialog[open]')) {
          settleDialogFocus(record.target);
          enhanceWithin(record.target);
        }
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (!needsCompact && (node.matches?.('header.top, .header-document-menu, .ruler-toggle') || node.querySelector?.('header.top.document-header, .ruler-toggle'))) {
          needsCompact = true;
        }
        if (node.matches?.('input[type="file"]')) enhanceWithin(node.parentElement);
        else enhanceWithin(node);
      }
    }
    if (needsCompact) scheduleCompact();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
}

if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
