import { esc } from './core.js';
const bookIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4h6c2 0 3 1 3 2 0-1 1-2 3-2h6v15h-6c-2 0-3 1-3 2 0-1-1-2-3-2H3zM12 6v15M6 8h3M6 11h3M15 8h3M15 11h3"/></svg>';
export function textbookAssetUrl(value) {
  const raw = String(value || '');
  if (!raw.startsWith('/assets/textbooks/') || /[\\?#: \x00-\x1f\x7f]/.test(raw)) return '';
  try { const decoded = decodeURIComponent(raw); if (/[\\?#:\x00-\x1f\x7f]/.test(decoded) || decoded.split('/').some(part => part === '.' || part === '..')) return ''; } catch { return ''; }
  return raw;
}
export function normalizeTextbooks(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.books) ? raw.books : [], seen = new Set();
  return list.filter(book => book && typeof book === 'object').flatMap(book => {
    const id = String(book.id || '').trim(), title = String(book.title || '').trim(), fileUrl = textbookAssetUrl(book.fileUrl);
    if (!id || !title || !fileUrl || seen.has(id) || !/\.(?:pdf|docx|xlsx|pptx|txt|md|png|jpe?g|webp)$/i.test(fileUrl)) return [];
    seen.add(id);
    return [{ id, title, authors: Array.isArray(book.authors) ? book.authors.map(String).join(', ') : String(book.authors || ''), year: String(book.year || ''), publisher: String(book.publisher || ''), category: String(book.category || 'Sách giáo khoa'), level: String(book.level || ''), country: String(book.country || ''), description: String(book.description || ''), fileUrl, coverUrl: textbookAssetUrl(book.coverUrl), pageCount: Number.isInteger(book.pageCount) && book.pageCount > 0 ? book.pageCount : 0, fileBytes: Number(book.fileBytes) || 0, edition: String(book.edition || ''), language: String(book.language || '') }];
  });
}
export function filterTextbooks(books, { query = '', category = '', level = '', country = '' } = {}) {
  const fold = value => String(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  return books.filter(book => {
    if ((category && book.category !== category) || (level && book.level !== level) || (country && book.country !== country)) return false;
    const tokens = fold([book.title, book.authors, book.publisher].join(' ')).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return words.every(word => tokens.some(token => token.startsWith(word)));
  });
}
export function emptyTextbookCatalogHTML() {
  return `<div class="textbook-empty">${bookIcon}<h3>Chưa có sách giáo khoa trong thư mục máy</h3><p>Thầy cô có thể chọn ngay học liệu trong mục <b>Bài SGK</b> hoặc chọn <b>Tải tệp lên</b> từ máy tính để đưa vào nguồn.</p></div>`;
}
export function textbookCatalogHTML() {
  return `<section class="textbook-picker"><div class="textbook-controls"><label class="textbook-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input type="search" placeholder="Tìm sách giáo khoa" aria-label="Tìm sách giáo khoa"></label><div class="textbook-filters"><select data-textbook-filter="category" aria-label="Chủ đề"><option value="">Chủ đề</option></select><select data-textbook-filter="level" aria-label="Trình độ"><option value="">Trình độ</option></select><select data-textbook-filter="country" aria-label="Quốc gia"><option value="">Quốc gia</option></select></div></div><div class="textbook-galleries" aria-live="polite"><p role="status">Đang tải danh mục sách…</p></div><p class="alert textbook-picker-error" role="alert" hidden></p><footer class="textbook-footer"><span data-textbook-count aria-live="polite">Chưa chọn sách</span><button type="button" class="primary" data-textbook-add disabled>Thêm vào nguồn</button></footer></section>`;
}
export async function mountTextbookCatalog(dialog, { onBack, onAdd, onError = () => { }, fetchImpl = fetch } = {}) {
  const root = dialog.querySelector('.textbook-picker'), gallery = root.querySelector('.textbook-galleries'), search = root.querySelector('input[type="search"]'), add = root.querySelector('[data-textbook-add]'), selected = new Set(), ranges = new Map();
  let books = [], fullCategory = '', busy = false;
  const isPdf = url => /\.pdf$/i.test(String(url || ''));
  const defaultPages = book => `1-${book.pageCount ? Math.min(book.pageCount, 20) : 20}`;
  const pagesFor = book => ranges.has(book.id) ? ranges.get(book.id) : defaultPages(book);
  const setError = (message = '') => {
    let alert = root.querySelector('.textbook-picker-error');
    if (!alert && message) {
      alert = document.createElement('p');
      alert.className = 'alert textbook-picker-error';
      alert.setAttribute('role', 'alert');
      root.querySelector('.textbook-footer')?.before(alert);
    }
    if (alert) { alert.textContent = message; alert.hidden = !message; }
  };
  dialog.querySelector('[data-textbook-back]')?.addEventListener('click', () => onBack?.());
  const updateCount = () => {
    root.querySelector('[data-textbook-count]').textContent = selected.size ? `Đã chọn ${selected.size} sách` : 'Chưa chọn sách';
    add.disabled = busy || !selected.size;
  };
  const render = () => {
    const filters = { query: search.value };
    root.querySelectorAll('[data-textbook-filter]').forEach(select => filters[select.dataset.textbookFilter] = select.value);
    const matches = filterTextbooks(books, filters);
    if (!books.length) { gallery.innerHTML = emptyTextbookCatalogHTML(); return; }
    if (!matches.length) { gallery.innerHTML = '<div class="textbook-empty"><h3>Không tìm thấy sách phù hợp</h3><p>Thử từ khóa hoặc bộ lọc khác.</p></div>'; return; }
    const groups = [...new Set(matches.map(book => book.category))];
    gallery.innerHTML = groups.map(category => `<section class="textbook-category"><div class="textbook-category-head"><h3>${esc(category)}</h3>${fullCategory === category ? '' : `<button type="button" data-textbook-all="${esc(category)}">Xem tất cả <span aria-hidden="true">›</span></button>`}</div><div class="textbook-book-row${fullCategory === category ? ' is-full' : ''}">${matches.filter(book => book.category === category).map(book => { const pdf = isPdf(book.fileUrl); const sizeText = book.fileBytes ? (book.fileBytes / 1024 / 1024).toFixed(1) + ' MB' : ''; const metaText = book.pageCount ? `${book.pageCount} trang${sizeText ? ' · ' + sizeText : ''}` : (pdf && sizeText ? sizeText : ''); return `<article class="textbook-card${selected.has(book.id) ? ' is-selected' : ''}" data-textbook-card="${esc(book.id)}"><button type="button" class="textbook-cover" data-textbook-select="${esc(book.id)}" aria-label="Chọn sách ${esc(book.title)}" aria-pressed="${selected.has(book.id)}"><span class="textbook-cover-fallback">${bookIcon}</span>${book.coverUrl ? `<img src="${esc(book.coverUrl)}" alt="Bìa ${esc(book.title)}" loading="lazy">` : ''}<span class="textbook-check" aria-hidden="true">✓</span></button><h4 title="${esc(book.title)}">${esc(book.title)}</h4><p title="${esc(book.authors)}">${esc(book.authors)}</p><p>${esc([book.year, book.publisher].filter(Boolean).join(' · '))}</p>${metaText ? `<p>${esc(metaText)}</p>` : ''}${pdf ? `<label class="textbook-page-range" ${selected.has(book.id) ? '' : 'hidden'}>Trang dùng làm nguồn<input data-textbook-pages="${esc(book.id)}" maxlength="200" aria-label="Trang dùng từ ${esc(book.title)}" value="${esc(pagesFor(book))}" placeholder="Ví dụ: 10-25, 40"><small>Đổi khoảng trang trước khi thêm. Tối đa 100 trang/lần.</small></label><div class="textbook-pdf-actions"><a class="textbook-pdf-detail" href="${esc(book.fileUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Xem PDF ${esc(book.title)}">Xem chi tiết ↗</a><a class="textbook-pdf-download" href="${esc(book.fileUrl)}" download="${esc(book.title)}.pdf" aria-label="Tải PDF ${esc(book.title)}">Tải PDF</a></div>` : `<details class="textbook-book-details"><summary>Xem chi tiết</summary><p>${esc(book.description || book.title)}</p>${book.level ? `<p>Trình độ: ${esc(book.level)}</p>` : ''}${book.language ? `<p>Ngôn ngữ: ${esc(book.language)}</p>` : ''}${book.edition ? `<p>Ấn bản: ${esc(book.edition)}</p>` : ''}${book.pageCount ? `<a class="textbook-open-pdf" href="${esc(book.fileUrl)}" target="_blank" rel="noopener noreferrer">Mở bản PDF đầy đủ ↗</a>` : ''}${book.country ? `<p>Quốc gia: ${esc(book.country)}</p>` : ''}</details>`}</article>`; }).join('')}</div></section>`).join('');
  };
  root.addEventListener('input', event => { if (event.target === search) render(); if (event.target.dataset.textbookPages) { ranges.set(event.target.dataset.textbookPages, event.target.value); setError(''); } });
  root.addEventListener('change', event => { if (event.target.matches('[data-textbook-filter]')) { fullCategory = ''; render(); } });
  root.addEventListener('error', event => { if (event.target.matches?.('.textbook-cover img')) event.target.hidden = true; }, true);
  root.addEventListener('click', event => {
    if (busy) return;
    const select = event.target.closest('[data-textbook-select]');
    if (select) {
      setError('');
      const id = select.dataset.textbookSelect;
      if (selected.has(id)) selected.delete(id); else selected.add(id);
      select.setAttribute('aria-pressed', String(selected.has(id))); select.closest('.textbook-card').classList.toggle('is-selected', selected.has(id)); const field = select.closest('.textbook-card').querySelector('.textbook-page-range'); if (field) field.hidden = !selected.has(id); updateCount();
    }
    const all = event.target.closest('[data-textbook-all]');
    if (all) { fullCategory = all.dataset.textbookAll; root.querySelector('[data-textbook-filter="category"]').value = fullCategory; render(); }
  });
  add.addEventListener('click', async () => {
    if (busy || !selected.size) return;
    setError('');
    const picked = books.filter(book => selected.has(book.id)).map(book => ({ ...book, pages: String(pagesFor(book) ?? '') }));
    const emptyPdf = picked.find(book => isPdf(book.fileUrl) && !book.pages.trim());
    if (emptyPdf) {
      const msg = 'Nhập khoảng trang cần dùng (ví dụ: 1-20 hoặc 5, 8-12).';
      setError(msg);
      const escId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(emptyPdf.id) : emptyPdf.id;
      root.querySelector(`[data-textbook-pages="${escId}"]`)?.focus?.();
      onError(Error(msg));
      return;
    }
    busy = true; root.setAttribute('aria-busy', 'true'); updateCount(); add.textContent = 'Đang thêm nguồn…';
    try {
      await onAdd?.(picked);
      selected.clear();
      root.querySelectorAll('.textbook-card.is-selected').forEach(card => {
        card.classList.remove('is-selected');
        card.querySelector('[data-textbook-select]')?.setAttribute('aria-pressed', 'false');
        const field = card.querySelector('.textbook-page-range'); if (field) field.hidden = true;
      });
    } catch (error) {
      setError(error?.message || 'Chưa thêm được sách giáo khoa.');
      onError(error);
    } finally { busy = false; root.setAttribute('aria-busy', 'false'); add.textContent = 'Thêm vào nguồn'; updateCount(); }
  });
  try {
    const response = await fetchImpl('/assets/textbook-catalog.json', { cache: 'no-cache' });
    if (!response.ok) throw Error('Không tải được danh mục sách giáo khoa.');
    books = normalizeTextbooks(await response.json());
    if (!root.isConnected) return;
    for (const [key, label] of [['category', 'Chủ đề'], ['level', 'Trình độ'], ['country', 'Quốc gia']]) {
      root.querySelector(`[data-textbook-filter="${key}"]`).innerHTML = `<option value="">${label}</option>` + [...new Set(books.map(book => book[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')).map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('');
    }
    render();
  } catch (error) { if (root.isConnected) gallery.innerHTML = `<p class="textbook-load-error" role="alert">${esc(error.message)}</p>`; }
}
