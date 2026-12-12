import { esc } from './core.js';

export async function openLocalOcr({ origin, request, modal, onConfirm, originalUrl = '', originalImage = false }) {
  const job = await request('/api/local-ocr', { fileId: origin.fileId, bookId: origin.bookId, name: origin.name });
  modal('Đọc tài liệu trên máy', `<section data-local-ocr="${esc(job.id)}"><p role="status" data-ocr-progress>Đang chờ đọc tài liệu…</p><progress data-ocr-progress-bar value="0" max="1" aria-label="Tiến độ đọc trang"></progress><p class="hint">Đọc trên máy, không gửi tài liệu tới AI ngoài. Công thức và chữ có thể sai; hãy đối chiếu từng trang.</p><div class="toolbar-row"><label>Trang <input data-ocr-page type="number" min="1" max="${job.totalPages || 1}" value="1" aria-label="Trang cần đối chiếu"></label><button type="button" data-ocr-load>Xem trang</button><button type="button" data-ocr-cancel>Hủy đọc</button><button type="button" data-ocr-retry hidden>Thử đọc tiếp</button></div><div class="scan-layout"><div><h3>Bản gốc</h3>${originalImage ? '<img class="source-frame" data-ocr-original alt="Ảnh gốc để đối chiếu">' : '<iframe class="source-frame" data-ocr-original title="Bản gốc để đối chiếu"></iframe>'}</div><div><h3>Văn bản để đối chiếu</h3><textarea data-ocr-text rows="12" aria-label="Nội dung trang OCR" disabled></textarea><p data-ocr-page-state class="hint">Trang chưa đọc xong.</p><button type="button" data-ocr-save disabled>Lưu và xác nhận trang</button></div></div><p data-ocr-error role="alert" hidden></p><div class="modal-foot"><button type="button" class="primary" data-ocr-confirm disabled>Thêm vào nguồn của đề</button></div></section>`);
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
    try{const page=await request(`/api/local-ocr/${job.id}/pages/${selected}`);if(!host.isConnected)return;text.value=page.text;loaded=true;text.disabled=false;q('[data-ocr-save]').disabled=false;q('[data-ocr-page-state]').textContent=page.reviewed?'Đã xác nhận trang này.':'Chưa xác nhận. Hãy kiểm tra chữ, số và công thức.';error('');}
    catch(e){q('[data-ocr-page-state]').textContent='Trang chưa đọc xong hoặc chưa đọc được.';if(e.status!==404)error(e.message);}
    finally{loading=false;}
  };
  const refresh=async()=>{
    if(!host.isConnected){stopped=true;return;}
    try{
      status=await request(`/api/local-ocr/${job.id}`);
      if(!host.isConnected)return;
      const labels={queued:'Đang chờ lượt đọc',processing:'Đang đọc tài liệu',done:'Đã đọc xong, chờ đối chiếu',cancelled:'Đã hủy đọc',failed:'Chưa đọc xong',confirmed:'Đã xác nhận'};
      q('[data-ocr-progress]').textContent=`${labels[status.status]||'Đang đọc'} · ${status.pagesReady}/${status.totalPages||'?'} trang · Đã xác nhận ${status.pagesReviewed} trang`;
      const bar=q('[data-ocr-progress-bar]');bar.max=status.totalPages||1;bar.value=status.pagesReady;
      pageInput.max=status.totalPages||1;
      q('[data-ocr-cancel]').disabled=!['queued','processing'].includes(status.status);
      q('[data-ocr-retry]').hidden=!['cancelled','failed'].includes(status.status);
      q('[data-ocr-confirm]').disabled=!['done','confirmed'].includes(status.status)||!status.totalPages||status.pagesReviewed!==status.totalPages||dirty;
      if(status.error)error(status.error);
      if(!loaded&&!dirty&&status.pagesReady)await load();
    }catch(e){error(e.message||'Chưa kiểm tra được tiến độ. Thử lại sau.');}
    finally{if(!stopped&&host.isConnected)timer=setTimeout(refresh,1000);}
  };
  text.addEventListener('input',()=>{dirty=true;q('[data-ocr-confirm]').disabled=true;q('[data-ocr-page-state]').textContent='Có thay đổi chưa xác nhận.';});
  q('[data-ocr-load]').addEventListener('click',load);
  const act=async(button,work)=>{if(busy)return;busy=true;button.disabled=true;text.disabled=true;error('');try{await work();}catch(e){error(e.message||'Chưa thực hiện được. Thử lại.');}finally{busy=false;if(host.isConnected){button.disabled=false;text.disabled=!loaded;}}};
  q('[data-ocr-save]').addEventListener('click',event=>act(event.currentTarget,async()=>{await request(`/api/local-ocr/${job.id}/pages/${selected}`,{text:text.value},'PUT');dirty=false;q('[data-ocr-page-state]').textContent='Đã lưu và xác nhận trang này.';}));
  q('[data-ocr-cancel]').addEventListener('click',event=>act(event.currentTarget,()=>request(`/api/local-ocr/${job.id}`,undefined,'DELETE')));
  q('[data-ocr-retry]').addEventListener('click',event=>act(event.currentTarget,()=>request(`/api/local-ocr/${job.id}/retry`,{})));
  q('[data-ocr-confirm]').addEventListener('click',event=>act(event.currentTarget,async()=>{if(dirty)throw Error('Lưu và xác nhận trang đang sửa trước.');const result=await request(`/api/local-ocr/${job.id}/confirm`,{});await onConfirm(result);stopped=true;clearTimeout(timer);}));
  host.closest('dialog')?.addEventListener('close',()=>{stopped=true;clearTimeout(timer);},{once:true});
  showOriginal();await refresh();
}
