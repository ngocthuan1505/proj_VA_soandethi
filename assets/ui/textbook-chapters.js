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
  const showReadiness = titles => {
    const status = box.querySelector('[role=status]');
    box.querySelector('[data-chapter-missing]')?.remove();
    if (!titles.length) return;
    const readiness = chapterReadiness(doc, titles);
    status.textContent = `${readiness.readable}/${readiness.pages.length} trang đã đọc và đối chiếu trong chương đã chọn.`;
    if (!readiness.missing.length) return;
    const details = document.createElement('div');
    details.dataset.chapterMissing = '';
    details.innerHTML = `<p>Còn ${readiness.missing.length} trang cần xử lý trước khi sinh đề:</p><ul>${readiness.missing.slice(0,20).map(p=>`<li>Trang ${p.number}: ${esc(p.reason)} ${context.showSource?`<button type="button" data-review-page="${p.number}">Mở đối chiếu</button>`:''}</li>`).join('')}</ul>${readiness.missing.length>20?`<p>Còn ${readiness.missing.length-20} trang khác trong phạm vi đã chọn.</p>`:''}${root.querySelector('#textbook-ocr-range')?'<button type="button" data-ocr-missing>Chọn trang thiếu để OCR</button>':''}`;
    box.append(details);
    details.querySelectorAll('[data-review-page]').forEach(button=>{button.onclick=()=>context.showSource(doc.id,null,Number(button.dataset.reviewPage));});
    const ocr=details.querySelector('[data-ocr-missing]');
    if(ocr)ocr.onclick=()=>{
      const input=root.querySelector('#textbook-ocr-range');
      input.value=readiness.missing.slice(0,15).map(p=>p.number).join(',');
      input.focus(); input.scrollIntoView?.({block:'center'});
      status.textContent='Đã chọn tối đa 15 trang thiếu. Kiểm tra phạm vi rồi bấm OCR bằng AI để xác nhận đọc.';
    };
  };
  box.querySelector('button').onclick = async () => {
    const status = box.querySelector('[role=status]');
    const button = box.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    const choices = [...box.querySelectorAll('input[type=checkbox]')];
    choices.forEach(input => { input.disabled = true; });
    const version = doc.version;
    try {
      const titles = [...box.querySelectorAll('input:checked')].map(el => el.value);
      const pages = chapterPages(doc, titles);
      status.textContent = 'Đang lấy nội dung chương đã lưu ở backend…';
      const cached = context.loadChapters ? await context.loadChapters(doc.textbookId, titles) : null;
      context.change('Chọn chương SGK', exam => {
        const target = exam.docs.find(item => item.id === doc.id);
        if (!target || target.version !== version) throw Error('Nguồn đã thay đổi. Mở lại sách trước khi chọn chương.');
        if (cached) {
          const incoming = new Set(cached.pages.map(p => p.number));
          const own = new Set((target.pages || []).filter(p => p.method === 'manual' || p.teacherReviewed).map(p => p.number));
          target.pages = [...(target.pages || []).filter(p => !incoming.has(p.number) || own.has(p.number)), ...cached.pages.filter(p => !own.has(p.number))].sort((a,b)=>a.number-b.number);
          target.text = target.pages.map(p => p.text || '').join('\n\n');
          target.chapters = cached.chapters;
          target.sharedLibrary = cached.sharedLibrary;
        }
        target.selectedChapters = titles;
        target.selectedPages = cached?.selectedPages || pages;
        exam.assistantSourcePages ??= {};
        exam.assistantSourcePages[doc.id] = target.selectedPages;
        exam.assistantSources = [...new Set([...(exam.assistantSources || []), doc.id])];
      }, {renderPage: 'none', sourceSelectionOnly: true});
      showReadiness(titles);
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; choices.forEach(input => { input.disabled = false; }); }
  };
  try { showReadiness(doc.selectedChapters || []); } catch(error) { box.querySelector('[role=status]').textContent=error.message; }
}

export function chapterReadiness(doc, titles) {
  const pages=chapterPages(doc,titles), byNumber=new Map((doc.pages||[]).map(p=>[p.number,p]));
  const missing=pages.flatMap(number=>{
    const p=byNumber.get(number);
    const reason=p?.needsOCR?'cần nhận dạng chữ (OCR)':p?.needsReview?'cần đối chiếu bản gốc':typeof p?.text!=='string'||!p.text.trim()?'chưa có nội dung văn bản':'';
    return reason?[{number,reason}]:[];
  });
  return {pages,readable:pages.length-missing.length,missing};
}
