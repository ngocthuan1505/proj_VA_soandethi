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
 * Bàn soạn gọn (từ 761px trở lên): đưa trình đơn Tệp/Chỉnh sửa/Xem/Chèn/Công cụ
 * xuống chung hàng với thanh định dạng và ẩn thước cho tới khi người dùng bật.
 * Tờ đề nhờ vậy bắt đầu cao hơn khoảng 70px. Trên điện thoại giữ bố cục cũ.
 */
let observedHeader = null;
const headerObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleCompact()) : null;

// Menu thuộc header; thước luôn hiện để tránh thay đổi bố cục khi thao tác.
export function compactWorkspace(root = document) {
  const html = root.documentElement;
  html.classList.remove('ban-soan-gon');
  html.classList.add('hien-thuoc');
  const menu = root.querySelector('.header-document-menu');
  const header = root.querySelector('header.top.document-header');
  if (menu && header && menu.parentElement !== header) header.append(menu);
  if (headerObserver && header !== observedHeader) {
    if (observedHeader) headerObserver.unobserve(observedHeader);
    if (header) headerObserver.observe(header);
    observedHeader = header;
  }
  if (header) {
    const top = Math.ceil(header.getBoundingClientRect().bottom) + 'px';
    if (html.style.getPropertyValue('--workspace-top') !== top) html.style.setProperty('--workspace-top', top);
  }

  root.querySelectorAll('.ruler-toggle').forEach(button => button.remove());
}

let compactFrame = 0;
function scheduleCompact() {
  if (compactFrame) return;
  compactFrame = requestAnimationFrame(() => {
    compactFrame = 0;
    compactWorkspace();
  });
}

function start() {
  keepStylesheetLast();
  document.documentElement.classList.add('hien-thuoc');
  compactWorkspace();
  globalThis.addEventListener?.('resize', scheduleCompact);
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
