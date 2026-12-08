import {sourceTypeIcon} from './source-icons.js';
import {openPdfSource,pdfSourceUrl} from './source-pdf-preview.js';
const runs=new Map();
const discoverCache=new Map();
const DISCOVER_CACHE_TTL_MS=180000;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID?.()||'source-'+Date.now()+'-'+Math.random().toString(36).slice(2);
function shortSnippet(value){
 const text=String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
 if(text.length<=160)return text;
 const cut=text.slice(0,157);return cut.replace(/\s+\S*$/,'')+'…';
}
function importErrorText(message){
 const raw=String(message||'Không đọc được nguồn');
 if(/404/.test(raw))return 'Link không còn tồn tại (404). Mở trang gốc để tìm bản khác.';
 if(/403|chống|captcha|401/i.test(raw))return 'Website chặn tải tự động hoặc yêu cầu đăng nhập. Bạn có thể tải tệp rồi thêm thủ công.';
 if(/timeout|hết thời gian|timed out/i.test(raw))return 'Website phản hồi quá chậm. Có thể thử lại.';
 return raw;
}
export function extractDiscoveryError(data,fallback='Chưa tìm được nguồn.'){
 const detail=typeof data?.detail==='string'?data.detail:data?.detail?.message;
 const raw=String(data?.error||detail||'').trim();
 if(/LANGSEARCH_API_KEY/i.test(raw)){
  return 'Chưa bật khóa tìm kiếm web tự động trên máy chủ. Thầy cô vẫn có thể bấm “Chọn bài SGK” hoặc “＋ Thêm nguồn” để tải tệp / dán liên kết trực tiếp.';
 }
 return raw||fallback;
}
function importErrorDetails(errors){
 return errors?.length?`<details class="source-import-errors"><summary>${errors.length} nguồn chưa nhập được · Xem chi tiết</summary><p>Link tìm được có thể đã hỏng hoặc bị website chặn. Bạn có thể mở trang gốc, tải tệp rồi thêm nguồn thủ công.</p><ul>${errors.map(e=>`<li>${esc(e)}</li>`).join('')}</ul></details>`:'';
}
function renderSearchPreview(host,examId,c){
 const run=runs.get(examId);
 const preview=host.querySelector('.notebook-search-preview');
 const submitBtn=host.querySelector('form button[type="submit"]');
 if(submitBtn)submitBtn.disabled=Boolean(run?.busy);
 if(!preview)return;
 preview.innerHTML=run?.busy
  ?'<div class="source-search-wait" role="status" aria-label="Đang tìm nguồn"><span class="source-search-spinner" aria-hidden="true"></span><span>Đang tìm tài liệu…</span><button type="button" class="tiny-btn" data-cancel-search>Hủy</button></div>'
  :run?.error?`<p>${esc(run.error)}</p>`
  :run?.data?`<div class="notebook-discovery-heading"><b>${run.data.status==='complete'?'Nguồn tìm được trên web':'Kết quả tìm nguồn'}</b><button type="button" data-explore aria-label="Mở Khám phá nguồn" title="Khám phá nguồn">⤢</button></div><p class="hint">${esc(run.data.summary||'Chọn nguồn phù hợp để nhập.')}</p>${run.data.results.slice(0,3).map(r=>`<p class="notebook-preview-title" title="${esc(r.title)}">${sourceTypeIcon(r)}<span>${esc(r.title)}</span></p>`).join('')}<button type="button" data-explore>${run.data.results.length} nguồn · Xem và chọn</button>`:'';
 const cancelBtn=preview.querySelector('[data-cancel-search]');
 if(cancelBtn)cancelBtn.onclick=()=>run?.controller?.abort('user');
 preview.querySelectorAll('[data-explore]').forEach(button=>button.onclick=()=>explore(run,c,examId));
 if(run?.data){
  const actions=document.createElement('div');actions.className='notebook-discovery-actions';
  actions.innerHTML=`<span role="status">${esc(run.importStatus||'')}</span><button type="button" data-clear-search ${run.importBusy?'disabled':''}>Xóa</button><button type="button" class="primary" data-import-search ${run.importBusy||!run.data.results.length?'disabled':''}>${run.importBusy?'Đang nhập…':'Nhập'}</button>`;
  preview.append(actions);
  actions.insertAdjacentHTML('afterend',importErrorDetails(run.importErrors));
  actions.querySelector('[data-clear-search]').onclick=()=>{
   c.modal(`Tìm kiếm trên web về “${esc(run.query)}”`,`<div class="notebook-clear-confirm"><h3>Xóa mà không nhập vào nguồn?</h3><p>Bạn sẽ không thể truy xuất lại các nguồn đã tìm được trong lượt này.</p><div class="modal-foot"><button type="button" data-action="close">Hủy</button><button type="button" class="primary" data-confirm-clear>Xác nhận</button></div></div>`);
   document.querySelector('[data-confirm-clear]').onclick=()=>{
    if(runs.get(examId)===run)runs.delete(examId);
    c.act('close');
    if(c.exam().id===examId){
     const liveHost=document.querySelector('.notebook-search');
     if(liveHost){
      const inp=liveHost.querySelector('#source-search-query');
      if(inp)inp.value='';
      renderSearchPreview(liveHost,examId,c);
      queueMicrotask(()=>inp?.focus());
     }else c.render();
    }
   };
  };
  actions.querySelector('[data-import-search]').onclick=async()=>{
   if(run.importBusy)return;run.importBusy=true;
   renderSearchPreview(host,examId,c);
   const outcome=await importFoundSources(run.data.results,c,examId,message=>{
    run.importStatus=message;
    if(c.exam().id===examId){
     const status=document.querySelector('.notebook-discovery-actions [role="status"]');
     if(status)status.textContent=message;
    }
   });
   run.importBusy=false;run.importStatus=`Đã nhập ${outcome.count} nguồn${outcome.skipped?' · '+outcome.skipped+' nguồn đã có':''}${outcome.errors.length?' · '+outcome.errors.length+' nguồn chưa nhập được':''}.`;
   run.importErrors=outcome.errors;
   run.data.results=run.data.results.filter(result=>!outcome.imported.has(result.url));
   if(c.exam().id===examId){
    if(outcome.count>0)c.render();
    else{
     const liveHost=document.querySelector('.notebook-search');
     if(liveHost)renderSearchPreview(liveHost,examId,c);
    }
   }
  };
 }
}
export function mountSourceSearch(panel,c){
 const examId=c.exam().id,run=runs.get(examId);
 const host=document.createElement('section');host.className='notebook-search';
 host.innerHTML=`<form data-source-search><label for="source-search-query">Tìm nguồn trên web</label><div class="notebook-search-input"><input id="source-search-query" required minlength="2" maxlength="500" placeholder="Tìm sách, bài học, tài liệu…" value="${esc(run?.query||'')}"><button type="submit" aria-label="Tìm nguồn" ${run?.busy?'disabled':''}>${'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M13 5l7 7-7 7"/></svg>'}</button></div></form><div class="notebook-search-preview" aria-live="polite"></div>`;
 panel.querySelector('.notebook-drop').after(host);
 renderSearchPreview(host,examId,c);
 host.querySelector('form').onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();if(runs.get(examId)?.busy)return;
  const query=host.querySelector('input').value.trim();if(query.length<2)return;
  const cacheKey=query.toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
  const cached=discoverCache.get(cacheKey);
  if(cached&&Date.now()-cached.at<DISCOVER_CACHE_TTL_MS){
   runs.set(examId,{query,consent:true,busy:false,data:structuredClone(cached.data)});
   renderSearchPreview(host,examId,c);
   return;
  }
  const next={query,consent:true,busy:true};runs.set(examId,next);
  renderSearchPreview(host,examId,c);
  const controller=new AbortController();next.controller=controller;
  const searchTimer=setTimeout(()=>controller.abort('timeout'),180000);
  try{
   const response=await fetch('/api/notebook/discover',{method:'POST',headers:{'Content-Type':'application/json',...c.workspaceHeaders()},body:JSON.stringify({query,consent:true}),signal:controller.signal});
   const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(extractDiscoveryError(data,'Chưa tìm được nguồn.'));
   next.data=data;
   discoverCache.set(cacheKey,{at:Date.now(),data:structuredClone(data)});
   if(discoverCache.size>24)discoverCache.delete(discoverCache.keys().next().value);
  }catch(error){
   if(controller.signal.aborted){
    next.error=controller.signal.reason==='user'?'Đã hủy tìm tài liệu.':'Tìm tài liệu đã quá 180 giây. Vui lòng thử lại.';
   }else{
    next.error=error?.message||'Chưa tìm được nguồn.';
   }
  }
  finally{
   clearTimeout(searchTimer);next.busy=false;next.controller=null;
   if(c.exam().id===examId){
    const liveHost=host.isConnected?host:document.querySelector('.notebook-search');
    if(liveHost)renderSearchPreview(liveHost,examId,c);
    else c.render();
   }
  }
 };
}
async function importFoundSources(results,c,examId,onProgress){
 const docs=new Array(results.length),errors=[],imported=new Set(),seen=new Set();let skipped=0,next=0,started=0;
 const jobs=[];
 for(const [index,result]of results.entries()){
  if(c.exam().docs.some(d=>d.sourceUrl===result.url||d.resolvedUrl===result.url)){imported.add(result.url);skipped++;continue;}
  if(seen.has(result.url)){skipped++;continue;}
  seen.add(result.url);jobs.push({index,result});
 }
 const read=async()=>{
  while(next<jobs.length&&c.exam().id===examId){
   const {index,result}=jobs[next++];
   onProgress(`Đang đọc nguồn ${++started}/${jobs.length}…`);
   try{
    const response=await fetch('/api/notebook/source',{method:'POST',headers:{'Content-Type':'application/json',...c.workspaceHeaders()},body:JSON.stringify({url:result.url,consent:true}),signal:AbortSignal.timeout(60000)});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(extractDiscoveryError(data,'Không đọc được nguồn'));
    const text=(data.pages||[]).map(p=>p.text||'').join('\n');if(!text.trim())throw Error('Nguồn chưa có nội dung đọc được');
    docs[index]={id:uid(),name:data.title||result.title,kind:'text',text,pages:data.pages,sourceUrl:data.url||result.url,sourceType:data.sourceType,contentType:data.contentType,resolvedUrl:data.resolvedUrl,sourceOrigin:'external_link',sourceFetchedAt:data.fetchedAt,version:1,updatedAt:Date.now()};
    delete result.importError;imported.add(result.url);
   }catch(error){result.importError=importErrorText(error.message);errors[index]=result.title+': '+result.importError;}
  }
 };
 await Promise.all(Array.from({length:Math.min(4,jobs.length)},read));
 if(c.exam().id!==examId)return {count:0,errors:['Đề đang mở đã đổi. Chưa lưu nguồn vào đề.'],imported:new Set()};
 // Different requested URLs may resolve to the same source (for example youtu.be).
 const knownUrls=new Set(c.exam().docs.flatMap(d=>[d.sourceUrl,d.resolvedUrl]).filter(Boolean)),completed=[];
 for(const doc of docs.filter(Boolean)){
  const urls=[doc.sourceUrl,doc.resolvedUrl].filter(Boolean);
  if(urls.some(url=>knownUrls.has(url))){skipped++;continue;}
  completed.push(doc);urls.forEach(url=>knownUrls.add(url));
 }
 if(completed.length)c.change('Nhập nguồn khám phá',exam=>{exam.docs.push(...completed);exam.assistantSources=[...new Set([...(exam.assistantSources||[]),...completed.map(d=>d.id)])];});
 return {count:completed.length,skipped,errors:errors.filter(Boolean),imported};
}
function explore(run,c,examId){
 const results=run.data.results;
 const selected=run.selectedUrls??=new Set();
 c.modal('Nguồn › Khám phá nguồn',`<form id="notebook-explore"><div class="notebook-explore-query">⌕ ${esc(run.query)}</div><p>${esc(run.data.summary||'Chọn nguồn để nhập vào đề.')}</p><label class="notebook-explore-all">Chọn tất cả <input type="checkbox" data-discovery-all></label><div class="notebook-explore-results">${results.map((r,i)=>`<label class="notebook-explore-row">${sourceTypeIcon(r)}<span class="notebook-result-text"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title||r.url)} ↗</a><small>${esc(shortSnippet(r.snippet))}</small>${r.importError?`<small class="source-import-error">${esc(r.importError)}</small>`:''}</span><input type="checkbox" name="discovery" value="${i}" ${selected.has(r.url)?'checked':''}></label>`).join('')||'<p>Chưa tìm thấy nguồn phù hợp.</p>'}</div><p class="hint">Nguồn cần được chia sẻ công khai và có nội dung đọc được. Chỉ các nguồn bạn chọn được tải về.</p><div class="modal-foot"><span data-discovery-status>Đã chọn 0 nguồn</span><button class="primary" type="submit" disabled>Nhập nguồn đã chọn</button></div></form>`);
 document.querySelectorAll('#notebook-explore .notebook-result-text>a').forEach((link,index)=>{
  if(pdfSourceUrl(results[index]))link.onclick=event=>{event.preventDefault();event.stopPropagation();openPdfSource(c,results[index],()=>explore(run,c,examId));};
 });
 const form=document.querySelector('#notebook-explore'),all=form.querySelector('[data-discovery-all]'),submit=form.querySelector('[type="submit"]'),status=form.querySelector('[data-discovery-status]');
 const sync=()=>{selected.clear();form.querySelectorAll('[name="discovery"]:checked:not(:disabled)').forEach(n=>selected.add(results[Number(n.value)].url));const count=form.querySelectorAll('[name="discovery"]:checked:not(:disabled)').length;status.textContent=`Đã chọn ${count} nguồn`;submit.disabled=!count;if(count)submit.textContent=results.some(r=>selected.has(r.url)&&r.importError)?'Thử nhập lại nguồn đã chọn':'Nhập nguồn đã chọn';all.checked=count>0&&count===form.querySelectorAll('[name="discovery"]:not(:disabled)').length;all.indeterminate=count>0&&count<form.querySelectorAll('[name="discovery"]:not(:disabled)').length;};
 all.onchange=()=>{form.querySelectorAll('[name="discovery"]:not(:disabled)').forEach(n=>n.checked=all.checked);sync();};form.querySelectorAll('[name="discovery"]').forEach(n=>n.onchange=sync);sync();
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();if(submit.disabled)return;
  if(run.importBusy)return;
  const chosen=[...form.querySelectorAll('[name="discovery"]:checked:not(:disabled)')].map(n=>results[Number(n.value)]);run.importBusy=true;submit.disabled=true;form.querySelectorAll('input').forEach(n=>n.disabled=true);
  const outcome=await importFoundSources(chosen,c,examId,message=>status.textContent=message);
  run.importBusy=false;run.importStatus=`Đã nhập ${outcome.count} nguồn.`;
  run.data.results=run.data.results.filter(result=>!outcome.imported.has(result.url));
  run.importErrors=outcome.errors;
  form.querySelectorAll('[name="discovery"]').forEach(input=>{
   const result=results[Number(input.value)],row=input.closest('.notebook-explore-row');
   row.querySelector('.source-import-error')?.remove();
   if(outcome.imported.has(result.url)){input.checked=false;input.disabled=true;row.classList.add('source-imported');}
   else {input.disabled=false;if(result.importError){const message=document.createElement('small');message.className='source-import-error';message.textContent=result.importError;row.querySelector('.notebook-result-text').append(message);}}
  });
  all.disabled=false;sync();
  status.textContent=`Đã nhập ${outcome.count}/${chosen.length} nguồn.`;
  submit.textContent=outcome.errors.length?'Thử nhập lại nguồn đã chọn':'Đã xử lý';
  submit.disabled=!form.querySelector('[name="discovery"]:checked:not(:disabled)');
  if(c.exam().id===examId&&outcome.count>0)c.render();
  c.toast(`Đã nhập ${outcome.count} nguồn vào danh sách nguồn.`);
 };
}
