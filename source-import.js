// Cửa sổ chọn nguồn; việc đọc/lưu vẫn dùng các luồng nhập hiện có.
const icon = (path, kind = '') => `<svg class="source-picker-icon ${kind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const videoIcon = '<svg class="source-video-icon" viewBox="0 0 24 18" aria-hidden="true"><rect x="1" y="1" width="22" height="16" rx="5" fill="#f04444"/><path d="m10 5 7 4-7 4z" fill="white"/></svg>';
const paths = { upload: 'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6', web: 'M10 13l4-4M8 16H6a4 4 0 0 1 0-8h4M14 8h4a4 4 0 0 1 0 8h-4', book: 'M3 4h6c2 0 3 1 3 2 0-1 1-2 3-2h6v15h-6c-2 0-3 1-3 2 0-1-1-2-3-2H3zM12 6v15M6 8h3M6 11h3M15 8h3M15 11h3', paste: 'M9 4H5v18h14V4h-4M9 2h6v5H9zM8 11h8M8 15h8' };
export function sourceImportHTML() {
  const choices = [['upload', 'Tải tệp lên'], ['web', 'Trang web'], ['book', 'Sách giáo khoa'], ['paste', 'Văn bản đã sao chép']];
  const choiceHTML = ([id, label]) => `<button type="button" data-source-picker="${id}" ${id === 'book' ? 'aria-haspopup="dialog"' : `aria-controls="${id === 'upload' ? 'doc-file' : 'source-picker-' + (id === 'paste' ? 'paste' : 'link')}"`}>${id === 'web' ? `<span class="source-web-icons">${icon(paths.web)}${videoIcon}</span>` : icon(paths[id], id)}<span>${label}</span></button>`;
  return `<section class="source-import-picker"><div class="source-picker-choices" role="group" aria-label="Chọn loại nguồn"><div class="source-picker-choice-row">${choices.slice(0, 2).map(choiceHTML).join('')}</div><div class="source-picker-choice-row">${choices.slice(2).map(choiceHTML).join('')}</div></div><input id="doc-file" class="source-picker-file" type="file" hidden accept=".txt,.md,.pdf,.docx,.pptx,.png,.jpg,.jpeg,.webp"><button type="button" class="source-picker-drop" data-source-picker="upload">${icon(paths.upload)}<span>Kéo và thả tệp để tải lên.</span><small>PDF, Word, PowerPoint, văn bản và hình ảnh.<br>Tối đa 15 MB/tệp.</small></button><div id="source-picker-link" class="source-picker-panel" hidden><form id="notebook-source-form"><label for="notebook-source-url">Link trang web hoặc YouTube</label><input id="notebook-source-url" name="url" type="url" required maxlength="8192" placeholder="https://…"><p class="hint" data-source-picker-hint>Link phải đọc được công khai. YouTube cần có phụ đề; PDF scan cần OCR riêng.</p><label class="consent"><input name="consent" type="checkbox" required> Tôi có quyền truy cập và đồng ý tải nội dung nguồn này vào đề.</label><div class="source-picker-form-actions"><button type="submit" class="primary">Thêm nguồn</button></div></form></div><div id="source-picker-paste" class="source-picker-panel" hidden><form id="paste-doc-form"><label for="source-picker-name">Tên tài liệu</label><input id="source-picker-name" name="name" required maxlength="180" placeholder="Ví dụ: Bài 3 — Đô thị hóa"><label for="source-picker-text">Nội dung đã sao chép</label><textarea id="source-picker-text" name="text" rows="6" required maxlength="1000000" placeholder="Dán nội dung vào đây…"></textarea><div class="source-picker-form-actions"><button type="submit" class="primary">Thêm văn bản</button></div></form></div><p class="source-picker-error" role="alert" hidden></p></section>`;
}
const mounted = new WeakSet();
export function mountSourceImport(dialog, opts = {}) {
  const { onFiles, onBooks, onError = () => { } } = opts || {};
  const root = dialog?.querySelector?.('.source-import-picker');
  if (!root || mounted.has(root)) return;
  mounted.add(root);
  const input = root.querySelector('#doc-file');
  const link = root.querySelector('#source-picker-link'), paste = root.querySelector('#source-picker-paste');
  const warning = root.querySelector('.source-picker-error');
  const labels = { web: 'Link trang web hoặc YouTube', book: 'Link sách giáo khoa công khai' };
  const hints = { web: 'YouTube cần có phụ đề công khai. Trang web phải đọc được mà không cần đăng nhập.', book: 'Dán link tài liệu hoặc PDF sách giáo khoa được phép sử dụng; bạn cũng có thể tải sách từ máy.' };
  let importing = false;
  const drop = root.querySelector('.source-picker-drop');
  const hideError = () => { if (warning) { warning.textContent = ''; warning.hidden = true; } };
  const runImportFiles = async files => {
    if (!files.length || importing) return;
    importing = true; drop.disabled = true; root.setAttribute('aria-busy', 'true');
    hideError();
    try { await onFiles?.(files); } catch (error) {
      if (warning) { warning.textContent = String(error?.message || error || 'Không thể nhập tệp.'); warning.hidden = false; }
      onError(error);
    } finally { importing = false; drop.disabled = false; root.setAttribute('aria-busy', 'false'); }
  };
  root.addEventListener('click', event => {
    const choice = event.target?.closest?.('[data-source-picker]')?.dataset.sourcePicker;
    if (!choice || importing) return;
    hideError();
    if (choice === 'upload') { input.click(); return; }
    if (choice === 'book') { onBooks?.(); return; }
    link.hidden = choice === 'paste'; paste.hidden = choice !== 'paste';
    root.querySelectorAll('.source-picker-choices button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.sourcePicker === choice)));
    if (choice === 'paste') paste.querySelector('input').focus();
    else {
      link.querySelector('label[for="notebook-source-url"]').textContent = labels[choice] || labels.web;
      link.querySelector('[data-source-picker-hint]').textContent = hints[choice] || hints.web;
      link.querySelector('input[type="url"]').focus();
    }
  });
  input.addEventListener('change', async event => {
    event.stopPropagation();
    const files = [...(input.files || [])];
    input.value = '';
    await runImportFiles(files);
  });
  drop.addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('is-dragging'); });
  drop.addEventListener('dragleave', event => { if (!event.relatedTarget || !drop.contains(event.relatedTarget)) drop.classList.remove('is-dragging'); });
  drop.addEventListener('drop', async event => {
    event.preventDefault(); event.stopPropagation(); drop.classList.remove('is-dragging');
    const files = [...(event.dataTransfer?.files || [])];
    await runImportFiles(files);
  });
}
