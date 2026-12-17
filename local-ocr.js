import { esc } from './core.js';

export async function openLocalOcr({ origin, request, modal, onConfirm, originalUrl = '', originalImage = false, apiBase = '/api/local-ocr' }) {
  const job = await request(apiBase, { fileId: origin.fileId, bookId: origin.bookId, name: origin.name, batchSize: 10 });
  modal('Đọc tài liệu trên máy', `<section data-local-ocr="${esc(job.id)}"><p role="status" data-ocr-progress>Đang chờ đọc tài liệu…</p><progress data-ocr-progress-bar value="0" max="1" aria-label="Tiến độ đọc trang"></progress><p class="hint">Đọc trên máy, không gửi tài liệu tới AI ngoài. Công thức và chữ có thể sai; hãy đối chiếu từng trang.</p><fieldset data-ocr-batches><legend>Đọc theo từng đợt</legend><label>Khoảng trang <input data-ocr-range type="text" maxlength="2000" placeholder="Để trống: đọc tiếp trang chưa đọc" value="${esc(job.pageRange || '')}"></label><label>Số trang mỗi đợt <input data-ocr-batch-size type="number" min="1" max="100" value="${job.batchSize || 10}"></label><button type="button" data-ocr-next>Đọc đợt tiếp</button><p class="hint">Ví dụ: 1-10 hoặc 20-30. Kết quả các đợt trước được giữ lại.</p></fieldset><div class="toolbar-row"><label>Trang <input data-ocr-page type="number" min="1" max="${job.totalPages || 1}" value="1" aria-label="Trang cần đối chiếu"></label><button type="button" data-ocr-load>Xem trang</button><button type="button" data-ocr-cancel>Hủy đọc</button></div><div class="scan-layout"><div><h3>Bản gốc</h3>${originalImage ? '<img class="source-frame" data-ocr-original alt="Ảnh gốc để đối chiếu">' : '<iframe class="source-frame" data-ocr-original title="Bản gốc để đối chiếu"></iframe>'}</div><div><h3>Văn bản để đối chiếu</h3><textarea data-ocr-text rows="12" aria-label="Nội dung trang OCR" disabled></textarea><p data-ocr-page-state class="hint">Trang chưa đọc xong.</p><button type="button" data-ocr-save disabled>Lưu và xác nhận trang</button></div></div><p data-ocr-error role="alert" hidden></p><div class="modal-foot"><button type="button" class="primary" data-ocr-confirm disabled>Thêm vào nguồn của đề</button></div></section>`);
  const host=document.querySelector(`[data-local-ocr="${job.id}"]`);
  if(!host)return;
  const q=s=>host.querySelector(s), text=q('[data-ocr-text]'), pageInput=q('[data-ocr-page]');
  let stopped=false, timer, selected=1, loaded=false, dirty=false, status=job, busy=false, loading=false;
  const error=message=>{q('[data-ocr-error]').textContent=message;q('[data-ocr-error]').hidden=!message;};
  const showOriginal=()=>{const frame=q('[data-ocr-original]');if(originalUrl)frame.src=originalImage ? originalUrl : originalUrl.split('#')[0]+`#page=${selected}`;else frame.hidden=true;};
  const load=async()=>{
    if(busy||loading)return;
    if(dirty&&!window.confirm('Nội dung trang chưa lưu. Chuyển trang và bỏ thay đổi này?'))return;
    const number=Number(pageInput.value);
    if(!Number.isInteger(number)||number<1||number>(status.totalPages||1)){error('Chọn số trang có trong tài liệu.');return;}
    selected=number;loading=true;loaded=false;dirty=false;text.value='';text.disabled=true;q('[data-ocr-save]').disabled=true;showOriginal();
    try{const page=await request(`${apiBase}/${job.id}/pages/${selected}`);if(!host.isConnected)return;text.value=page.text;loaded=true;text.disabled=false;q('[data-ocr-save]').disabled=false;q('[data-ocr-page-state]').textContent=page.reviewed?'Đã xác nhận trang này.':'Chưa xác nhận. Hãy kiểm tra chữ, số và công thức.';error('');}
    catch(e){q('[data-ocr-page-state]').textContent='Trang chưa đọc xong hoặc chưa đọc được.';if(e.status!==404)error(e.message);}
    finally{loading=false;}
  };
  const refresh=async()=>{
    if(!host.isConnected){stopped=true;return;}
    try{
      status=await request(`${apiBase}/${job.id}`);
      if(!host.isConnected)return;
      const labels={queued:'Đang chờ lượt đọc',processing:'Đang đọc tài liệu',done:'Đã đọc xong, chờ đối chiếu',cancelled:'Đã hủy đọc',failed:'Chưa đọc xong',confirmed:'Đã xác nhận',paused:'Đã xong đợt đọc'};
      q('[data-ocr-progress]').textContent=`${labels[status.status]||'Đang đọc'} · Đã đọc ${status.percentRead || 0}% (${status.pagesReady}/${status.totalPages||'?'} trang) · Đã xác nhận ${status.pagesReviewed} trang`;
      const bar=q('[data-ocr-progress-bar]');bar.max=status.totalPages||1;bar.value=status.pagesReady;
      pageInput.max=status.totalPages||1;
      q('[data-ocr-cancel]').disabled=!['queued','processing'].includes(status.status);
      q('[data-ocr-confirm]').disabled=['queued','processing'].includes(status.status)||!status.pagesReviewed||dirty;
      q('[data-ocr-confirm]').textContent=status.pagesReviewed ? `Thêm ${status.pagesReviewed} trang đã đối chiếu vào nguồn` : 'Thêm vào nguồn của đề';
      q('[data-ocr-next]').disabled=['queued','processing'].includes(status.status)||!status.hasMore;
      q('[data-ocr-next]').textContent=['cancelled','failed'].includes(status.status)?'Thử đọc tiếp':'Đọc đợt tiếp';
      if(status.error)error(status.error);
      if(!loaded&&!dirty&&status.pagesReady)await load();
    }catch(e){error(e.message||'Chưa kiểm tra được tiến độ. Thử lại sau.');}
    finally{if(!stopped&&host.isConnected)timer=setTimeout(refresh,1000);}
  };
  text.addEventListener('input',()=>{dirty=true;q('[data-ocr-confirm]').disabled=true;q('[data-ocr-page-state]').textContent='Có thay đổi chưa xác nhận.';});
  q('[data-ocr-load]').addEventListener('click',load);
  const act=async(button,work)=>{if(busy)return;busy=true;button.disabled=true;text.disabled=true;error('');try{await work();}catch(e){error(e.message||'Chưa thực hiện được. Thử lại.');}finally{busy=false;if(host.isConnected){button.disabled=false;text.disabled=!loaded;}}};
  q('[data-ocr-save]').addEventListener('click',event=>act(event.currentTarget,async()=>{await request(`${apiBase}/${job.id}/pages/${selected}`,{text:text.value},'PUT');dirty=false;q('[data-ocr-page-state]').textContent='Đã lưu và xác nhận trang này.';}));
  q('[data-ocr-cancel]').addEventListener('click',event=>act(event.currentTarget,()=>request(`${apiBase}/${job.id}`,undefined,'DELETE')));
  const batchSettings=()=>({pageRange:q('[data-ocr-range]').value.trim(),batchSize:Number(q('[data-ocr-batch-size]').value)});
  q('[data-ocr-next]').addEventListener('click',event=>act(event.currentTarget,()=>request(`${apiBase}/${job.id}/retry`,batchSettings())));
  q('[data-ocr-confirm]').addEventListener('click',event=>act(event.currentTarget,async()=>{if(dirty)throw Error('Lưu và xác nhận trang đang sửa trước.');const result=await request(`${apiBase}/${job.id}/confirm`,{pageNumbers:status.reviewedPages});await onConfirm(result);stopped=true;clearTimeout(timer);}));
  host.closest('dialog')?.addEventListener('close',()=>{stopped=true;clearTimeout(timer);},{once:true});
  showOriginal();await refresh();
}


const automaticReads = new Map();
export function automaticReadLabel(read) {
  if (!read) return '';
  if (read.status === 'library-pending') return 'Thư viện backend chưa chuẩn bị đủ nội dung';
  if (read.status === 'done') return 'Đã đọc';
  if (read.status === 'cancelled') return 'Đã dừng đọc';
  if (read.status === 'failed') return read.error || 'Chưa đọc xong · mở tài liệu để kiểm tra';
  return read.status === 'queued' ? 'Đang chuẩn bị đọc' : `Đang đọc · ${read.percentRead || 0}%`;
}
export function paintAutomaticRead(doc) {
  document.querySelectorAll('[data-source-row]').forEach(row => {
    if (row.dataset.sourceRow !== doc.id) return;
    const reading = ['queued','processing','paused'].includes(doc.autoRead?.status);
    row.classList.toggle('is-reading-source', reading);
    row.setAttribute('aria-busy', String(reading));
    row.title=automaticReadLabel(doc.autoRead);
    const checkbox = row.querySelector('[data-note-source]');
    if (checkbox) { checkbox.disabled = !(doc.pages || []).some(p => String(p.text || '').trim()); checkbox.setAttribute('aria-label','Dùng làm nguồn cho trợ lý: '+doc.name); }
    let label = row.querySelector('[data-source-read-state]');
    if (!label) { label = document.createElement('p'); label.dataset.sourceReadState = ''; label.className = 'notebook-source-read-state'; label.setAttribute('role','status'); row.append(label); }
    label.textContent = automaticReadLabel(doc.autoRead);
  });
  document.querySelectorAll('[data-reader-progress]').forEach(el => { if (el.dataset.readerProgress === doc.id) el.textContent = automaticReadLabel(doc.autoRead); });
  if (!['queued','processing','paused'].includes(doc.autoRead?.status)) document.dispatchEvent?.(new CustomEvent('source-read-finished'));
}
export function applyAutomaticRead(doc, result) {
  const own = new Map((doc.pages || []).filter(p => p.teacherReviewed || p.method === 'manual').map(p => [p.number,p]));
  const pages = new Map((doc.pages || []).map(p => [p.number,p]));
  for (const page of result.pages || []) pages.set(page.number, own.get(page.number) || page);
  doc.pages = [...pages.values()].sort((a,b)=>a.number-b.number);
  doc.totalPages = result.totalPages || doc.pages.length;
  doc.text = doc.pages.map(p => p.text || '').join('\n\n');
  doc.needsReview = doc.pages.some(p => p.needsReview || p.needsOCR);
  doc.method = result.method;
}
export async function readSourceAutomatically({docId,getOwner,request,persist}) {
  const owner = getOwner(), initial = owner?.docs.find(d => d.id === docId);
  const key = `${owner?.id}:${docId}:${initial?.fileId || initial?.textbookId}`;
  if (!initial || initial.textbookId || automaticReads.has(key)) return;
  automaticReads.set(key,true);
  const find = () => getOwner()?.docs.find(d => d.id === docId && d.fileId === initial.fileId && d.textbookId === initial.textbookId);
  let jobId = initial.autoRead?.jobId, transientFailures = 0;
  const save = async () => { const e = getOwner(); if (e) { e.revision = (Number(e.revision)||0)+1; e.updated=Date.now(); await persist(); } };
  const fail = async error => {
    const doc = find();
    if (doc) { doc.autoRead = {...doc.autoRead,status:'failed',error:error.message || 'Chưa đọc được tài liệu'}; paintAutomaticRead(doc); try { await save(); } catch {} }
    automaticReads.delete(key);
  };
  const poll = async () => {
    const doc = find();
    if (!doc) { automaticReads.delete(key); try { await request(`/api/local-ocr/${jobId}`,undefined,'DELETE'); } catch {} return; }
    try {
      let state = await request(`/api/local-ocr/${jobId}`);

      if (state.status === 'paused' && !state.hasMore) state = {...state,status:'done'};
      if (state.status === 'paused' && state.hasMore) {
        try { state = await request(`/api/local-ocr/${jobId}/retry`,{batchSize:0,pageRange:''}); }
        catch(error) { if (error.status !== 409) throw error; state = await request(`/api/local-ocr/${jobId}`); }
      }
      if (['done','confirmed','failed','cancelled'].includes(state.status)) {
        const result = await request(`/api/local-ocr/${jobId}/result`);
        if (find() !== doc) { automaticReads.delete(key); if (find()) await readSourceAutomatically({docId,getOwner,request,persist}); return; }
        applyAutomaticRead(doc,result);
        doc.autoRead = {...doc.autoRead,status:state.status === 'confirmed' ? 'done' : state.status,percentRead:state.percentRead};
        doc.autoRead.error = state.error || '';
        await save(); paintAutomaticRead(doc); automaticReads.delete(key); return;
      }
      doc.autoRead = {...doc.autoRead,status:state.status,percentRead:state.percentRead};
      paintAutomaticRead(doc);
      transientFailures = 0;
      setTimeout(poll,document.hidden ? 5000 : 1500);
    } catch(error) {
      if ((!error.status || [429,502,503,504].includes(error.status)) && ++transientFailures <= 3 && find()) { setTimeout(poll,Math.min(1000 * 2 ** transientFailures,8000)); return; }
      await fail(error);
    }
  };
  try {
    if (!jobId) {
      let state, waitMs = 1000;
      for (;;) {
        if (!find()) { automaticReads.delete(key); return; }
        try { state = await request('/api/local-ocr',{fileId:initial.fileId,bookId:initial.textbookId,name:initial.name,batchSize:0}); break; }
        catch(error) {
          if (error.status !== 429) throw error;
          const queued = find(); if (!queued) { automaticReads.delete(key); return; }
          queued.autoRead = {...queued.autoRead,status:'queued'}; paintAutomaticRead(queued);
          await new Promise(resolve=>setTimeout(resolve,waitMs)); waitMs = Math.min(waitMs * 2,30000);
        }
      }
      jobId = state.id;
      if (!find()) { automaticReads.delete(key); await request(`/api/local-ocr/${jobId}`,undefined,'DELETE'); return; }
      const attached = find(); attached.autoRead = {...attached.autoRead,jobId}; await save();
    }
    await poll();
  } catch(error) { await fail(error); }
}
