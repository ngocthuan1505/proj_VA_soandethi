import {openPdfSource,pdfSourceUrl} from './source-pdf-preview.js';
const runs=new Map();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID?.()||'source-'+Date.now()+'-'+Math.random().toString(36).slice(2);
function sourceIcon(raw){
 let src='';
 try{const url=new URL(raw);if(['http:','https:'].includes(url.protocol)&&(location.protocol!=='https:'||url.protocol==='https:'))src=url.origin+'/favicon.ico';}catch{}
 return `<span class="source-site-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 7h14M5 17h14"/></svg>${src?`<img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:''}</span>`;
}
function bindSourceIcons(root){root.querySelectorAll('.source-site-icon img').forEach(img=>{img.onerror=()=>{img.hidden=true;};if(img.complete&&!img.naturalWidth)img.hidden=true;});}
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
function importErrorDetails(errors){
 return errors?.length?`<details class="source-import-errors"><summary>${errors.length} nguồn chưa nhập được · Xem chi tiết</summary><p>Link tìm được có thể đã hỏng hoặc bị website chặn. Bạn có thể mở trang gốc, tải tệp rồi thêm nguồn thủ công.</p><ul>${errors.map(e=>`<li>${esc(e)}</li>`).join('')}</ul></details>`:'';
}
export function mountSourceSearch(panel,c){
 const examId=c.exam().id,run=runs.get(examId);
 const host=document.createElement('section');host.className='notebook-search';
 host.innerHTML=`<form data-source-search><label for="source-search-query">Tìm nguồn trên web</label><div class="notebook-search-input"><input id="source-search-query" required minlength="2" maxlength="500" placeholder="Tìm sách, bài học, tài liệu…" value="${esc(run?.query||'')}"><button type="submit" aria-label="Tìm nguồn" ${run?.busy?'disabled':''}>${'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M13 5l7 7-7 7"/></svg>'}</button></div></form><div class="notebook-search-preview" aria-live="polite">${run?.busy?'<div class="source-search-wait" role="status" aria-label="Đang tìm nguồn"><span class="source-search-spinner" aria-hidden="true"></span><span>Đang tìm tài liệu…</span></div>':run?.error?`<p>${esc(run.error)}</p>`:run?.data?`<div class="notebook-discovery-heading"><b>${run.data.status==='complete'?'Đã tìm nguồn với LangSearch':'Kết quả tìm nguồn'}</b><button type="button" data-explore aria-label="Mở Khám phá nguồn" title="Khám phá nguồn">⤢</button></div><p class="hint">${esc(run.data.summary||'Chọn nguồn phù hợp để nhập.')}</p>${run.data.results.slice(0,3).map(r=>`<p class="notebook-preview-title" title="${esc(r.title)}">${sourceIcon(r.url)}<span>${esc(r.title)}</span></p>`).join('')}<button type="button" data-explore>${run.data.results.length} nguồn · Xem và chọn</button>`:''}</div>`;
 panel.querySelector('.notebook-drop').after(host);bindSourceIcons(host);
 host.querySelector('form').onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();if(runs.get(examId)?.busy)return;
  const query=host.querySelector('input').value.trim();if(query.length<2)return;
  const next={query,consent:true,busy:true};runs.set(examId,next);c.render();
  const controller=new AbortController();next.controller=controller;
  const searchTimer=setTimeout(()=>controller.abort(),180000);
  try{
   const response=await fetch('/api/notebook/discover',{method:'POST',headers:{'Content-Type':'application/json',...c.workspaceHeaders()},body:JSON.stringify({query,consent:true}),signal:controller.signal});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Chưa tìm được nguồn.');next.data=data;
  }catch(error){next.error=controller.signal.aborted?'Tìm tài liệu đã quá 180 giây. Vui lòng thử lại.':error.message;}
  finally{clearTimeout(searchTimer);next.busy=false;if(c.exam().id===examId)c.render();}
 };
 host.querySelectorAll('[data-explore]').forEach(button=>button.onclick=()=>explore(run,c,examId));
 if(run?.data){
  const actions=document.createElement('div');actions.className='notebook-discovery-actions';
  actions.innerHTML=`<span role="status">${esc(run.importStatus||'')}</span><button type="button" data-clear-search ${run.importBusy?'disabled':''}>Xóa</button><button type="button" class="primary" data-import-search ${run.importBusy||!run.data.results.length?'disabled':''}>${run.importBusy?'Đang nhập…':'Nhập'}</button>`;
  host.querySelector('.notebook-search-preview').append(actions);
  actions.insertAdjacentHTML('afterend',importErrorDetails(run.importErrors));
  actions.querySelector('[data-clear-search]').onclick=()=>{
   c.modal(`Tìm kiếm trên web về “${esc(run.query)}”`,`<div class="notebook-clear-confirm"><h3>Xóa mà không nhập vào nguồn?</h3><p>Bạn sẽ không thể truy xuất lại các nguồn đã tìm được trong lượt này.</p><div class="modal-foot"><button type="button" data-action="close">Hủy</button><button type="button" class="primary" data-confirm-clear>Xác nhận</button></div></div>`);
   document.querySelector('[data-confirm-clear]').onclick=()=>{if(runs.get(examId)===run)runs.delete(examId);c.act('close');if(c.exam().id===examId){c.render();queueMicrotask(()=>document.querySelector('#source-search-query')?.focus());}};
  };
  actions.querySelector('[data-import-search]').onclick=async()=>{
   if(run.importBusy)return;run.importBusy=true;c.render();
   const outcome=await importFoundSources(run.data.results,c,examId,message=>{run.importStatus=message;if(c.exam().id===examId){const status=document.querySelector('.notebook-discovery-actions [role="status"]');if(status)status.textContent=message;}});
   run.importBusy=false;run.importStatus=`Đã nhập ${outcome.count} nguồn${outcome.skipped?' · '+outcome.skipped+' nguồn đã có':''}${outcome.errors.length?' · '+outcome.errors.length+' nguồn chưa nhập được':''}.`;
   run.importErrors=outcome.errors;
   run.data.results=run.data.results.filter(result=>!outcome.imported.has(result.url));
   if(c.exam().id===examId)c.render();
  };
 }
}
async function importFoundSources(results,c,examId,onProgress){
 const docs=[],errors=[],imported=new Set();let skipped=0;
 for(const [index,result] of results.entries()){
  if(c.exam().id!==examId){errors.push('Đề đang mở đã đổi.');break;}
  if(c.exam().docs.some(d=>d.sourceUrl===result.url)){imported.add(result.url);skipped++;continue;}
  onProgress(`Đang đọc nguồn ${index+1}/${results.length}…`);
  try{
   const response=await fetch('/api/notebook/source',{method:'POST',headers:{'Content-Type':'application/json',...c.workspaceHeaders()},body:JSON.stringify({url:result.url,consent:true}),signal:AbortSignal.timeout(60000)});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Không đọc được nguồn');
   const text=(data.pages||[]).map(p=>p.text||'').join('\n');if(!text.trim())throw Error('Nguồn chưa có nội dung đọc được');
   docs.push({id:uid(),name:data.title||result.title,kind:'text',text,pages:data.pages,sourceUrl:data.url||result.url,sourceType:data.sourceType,contentType:data.contentType,sourceOrigin:'external_link',sourceFetchedAt:data.fetchedAt,version:1,updatedAt:Date.now()});imported.add(result.url);
  }catch(error){result.importError=importErrorText(error.message);errors.push(result.title+': '+result.importError);}
 }
 if(c.exam().id!==examId)return {count:0,errors:['Đề đang mở đã đổi. Chưa lưu nguồn vào đề.'],imported:new Set()};
 if(docs.length)c.change('Nhập nguồn khám phá',exam=>{exam.docs.push(...docs);exam.assistantSources=[...new Set([...(exam.assistantSources||[]),...docs.map(d=>d.id)])];});
 return {count:docs.length,skipped,errors,imported};
}
function explore(run,c,examId){
 const results=run.data.results;
 c.modal('Nguồn › Khám phá nguồn',`<form id="notebook-explore"><div class="notebook-explore-query">⌕ ${esc(run.query)}</div><p>${esc(run.data.summary||'Chọn nguồn để nhập vào đề.')}</p><label class="notebook-explore-all">Chọn tất cả <input type="checkbox" data-discovery-all></label><div class="notebook-explore-results">${results.map((r,i)=>`<label class="notebook-explore-row">${sourceIcon(r.url)}<span class="notebook-result-text"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title||r.url)} ↗</a><small>${esc(shortSnippet(r.snippet))}</small>${r.importError?`<small class="source-import-error">${esc(r.importError)}</small>`:''}</span><input type="checkbox" name="discovery" value="${i}"></label>`).join('')||'<p>Chưa tìm thấy nguồn phù hợp.</p>'}</div><p class="hint">Nguồn cần được chia sẻ công khai và có nội dung đọc được. Chỉ các nguồn bạn chọn được tải về.</p><div class="modal-foot"><span data-discovery-status>Đã chọn 0 nguồn</span><button class="primary" type="submit" disabled>Nhập nguồn đã chọn</button></div></form>`);
 bindSourceIcons(document.querySelector('#notebook-explore'));
 document.querySelectorAll('#notebook-explore .notebook-result-text>a').forEach((link,index)=>{
  if(pdfSourceUrl(results[index]))link.onclick=event=>{event.preventDefault();event.stopPropagation();openPdfSource(c,results[index],()=>explore(run,c,examId));};
 });
 const form=document.querySelector('#notebook-explore'),all=form.querySelector('[data-discovery-all]'),submit=form.querySelector('[type="submit"]'),status=form.querySelector('[data-discovery-status]');
 const sync=()=>{const count=form.querySelectorAll('[name="discovery"]:checked:not(:disabled)').length;status.textContent=`Đã chọn ${count} nguồn`;submit.disabled=!count;all.checked=count>0&&count===form.querySelectorAll('[name="discovery"]:not(:disabled)').length;all.indeterminate=count>0&&count<form.querySelectorAll('[name="discovery"]:not(:disabled)').length;};
 all.onchange=()=>{form.querySelectorAll('[name="discovery"]:not(:disabled)').forEach(n=>n.checked=all.checked);sync();};form.querySelectorAll('[name="discovery"]').forEach(n=>n.onchange=sync);
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();if(submit.disabled)return;
  if(run.importBusy)return;
  const chosen=[...form.querySelectorAll('[name="discovery"]:checked:not(:disabled)')].map(n=>results[Number(n.value)]);run.importBusy=true;submit.disabled=true;form.querySelectorAll('input').forEach(n=>n.disabled=true);
  const outcome=await importFoundSources(chosen,c,examId,message=>status.textContent=message);
  run.importBusy=false;run.importStatus=`Đã nhập ${outcome.count} nguồn.`;
  run.data.results=run.data.results.filter(result=>!outcome.imported.has(result.url));
  status.textContent=`Đã nhập ${outcome.count}/${chosen.length} nguồn.`;
  run.importErrors=outcome.errors;
  form.querySelectorAll('[name="discovery"]').forEach(input=>{
   const result=results[Number(input.value)],row=input.closest('.notebook-explore-row');
   row.querySelector('.source-import-error')?.remove();
   if(outcome.imported.has(result.url)){input.checked=false;input.disabled=true;row.classList.add('source-imported');}
   else {input.disabled=false;if(result.importError){const message=document.createElement('small');message.className='source-import-error';message.textContent=result.importError;row.querySelector('.notebook-result-text').append(message);}}
  });
  all.disabled=false;
  submit.textContent=outcome.errors.length?'Thử nhập lại nguồn đã chọn':'Đã xử lý';
  submit.disabled=!form.querySelector('[name="discovery"]:checked:not(:disabled)');
  if(c.exam().id===examId)c.render();
  c.toast(`Đã nhập ${outcome.count} nguồn vào danh sách nguồn.`);
 };
}
