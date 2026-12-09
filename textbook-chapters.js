import {esc} from './core.js';

export function chapterPages(doc, titles) {
  const chapters = (doc.chapters || []).filter(ch => titles.includes(ch.title));
  if (!titles.length || chapters.length !== new Set(titles).size) throw Error('Chọn chương có trong mục lục của tài liệu.');
  const pages = new Set();
  for (const ch of chapters) {
    const start = Number(ch.pageStart), end = Number(ch.pageEnd);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > (doc.totalPages || 2000)) throw Error('Chưa xác định được trang của chương. Cần kiểm tra mục lục PDF.');
    for (let n = start; n <= end; n++) pages.add(n);
  }
  return [...pages].sort((a,b) => a-b);
}

export function mountTextbookChapters(context, doc, root) {
  if (!root || !doc.textbookId || !doc.chapters?.length) return;
  root.querySelector('[data-chapter-scope]')?.remove();
  const box = document.createElement('fieldset');
  box.dataset.chapterScope = '';
  box.innerHTML = `<legend>Chương dùng để ra đề</legend><p class="hint">Chỉ dùng và trích dẫn các trang thuộc chương đã chọn. Số trang tính theo PDF; hãy đối chiếu mục lục trước khi dùng.</p>${doc.chapters.map(ch => `<label class="consent"><input type="checkbox" value="${esc(ch.title)}" ${doc.selectedChapters?.includes(ch.title) ? 'checked' : ''}>${esc(ch.title)} · trang ${Number(ch.pageStart)}–${Number(ch.pageEnd)}</label>`).join('')}<button type="button">Dùng các chương đã chọn</button><p role="status"></p>`;
  root.prepend(box);
  box.querySelector('button').onclick = () => {
    const status = box.querySelector('[role=status]');
    try {
      const titles = [...box.querySelectorAll('input:checked')].map(el => el.value);
      const pages = chapterPages(doc, titles);
      context.change('Chọn chương SGK', exam => {
        const target = exam.docs.find(item => item.id === doc.id);
        if (!target) throw Error('Nguồn không còn trong đề.');
        target.selectedChapters = titles;
        target.selectedPages = pages;
        exam.assistantSourcePages ??= {};
        exam.assistantSourcePages[doc.id] = pages;
        exam.assistantSources = [...new Set([...(exam.assistantSources || []), doc.id])];
      }, {renderPage: 'none', sourceSelectionOnly: true});
      const readable = new Set((doc.pages || []).filter(p => p.text?.trim() && !p.needsOCR && !p.needsReview).map(p => p.number));
      const missing = pages.filter(n => !readable.has(n));
      status.textContent = `Đã giới hạn ${titles.join(', ')} · ${pages.length} trang.${missing.length ? ` Còn ${missing.length} trang chưa có văn bản đã đối chiếu; cần đọc đủ phạm vi trước khi sinh đề.` : ''}`;
    } catch (error) { status.textContent = error.message; }
  };
}
