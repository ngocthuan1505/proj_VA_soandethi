import {prepareExamRichSync} from './editor.js';
import {esc,uid} from './core.js';
import {mergeAssistantSourceDraft} from './reference.js';
import {allFiles,allWorkspaceExtras,put as putStorage} from './storage.js';

export async function selectedExamBackup(selected){
 const exams=structuredClone(selected);
 const ids=new Set(),pending=[...exams];
 while(pending.length){
  const item=pending.pop();
  if(item.fileId)ids.add(item.fileId);
  for(const child of Object.values(item)){
   if(child&&typeof child==='object')pending.push(child);
  }
 }
 const files=await allFiles(ids);
 if(Object.keys(files).length!==ids.size)throw Error('Chưa tải đủ tệp đính kèm. Hãy kết nối lại rồi tải bộ đề.');
 const extras=await allWorkspaceExtras().catch(()=>null);
 const examIds=new Set(exams.map(e=>e?.id).filter(Boolean));
 const filterByExam=items=>Array.isArray(items)?items.filter(item=>item?.exam_id&&examIds.has(item.exam_id)):[];
 const studioArtifacts=filterByExam(extras?.studioArtifacts);
 const notebookChatTurns=filterByExam(extras?.notebookChatTurns);
 return {
  format:'tro-ly-soan-de-batch',
  version:1,
  savedAt:new Date().toISOString(),
  exams,
  files,
  ...(studioArtifacts.length?{studioArtifacts}:{}),
  ...(notebookChatTurns.length?{notebookChatTurns}:{}),
 };
}

const SHARE_LINK_STYLE='display:inline-flex;align-items:center;justify-content:center;min-height:40px;min-width:64px;padding:6px 12px;border:1px solid var(--line,#cbd5e1);border-radius:8px;white-space:nowrap;text-decoration:none;font-weight:500';
const CLONE_ARRAY_FIELDS=['docs','matrix','history','undo','redo','chat','data','appliedPrefs','questions','passages'];
const PRIVATE_EXAM_FIELDS=['assistantSources','assistantSourcePages','sourceSendConsent','aiConsent'];
const PRIVATE_QUESTION_FIELDS=['source','sourceCitation','fromStudioArtifactId'];

function linkButton(href,label,blank=true){
 return '<a href="'+esc(href)+'"'+(blank?' target="_blank" rel="noopener noreferrer"':'')+' style="'+SHARE_LINK_STYLE+'">'+esc(label)+'</a>';
}

export function sanitizeClonedExam(cloned,answersIncluded){
 cloned.updated||=Date.now();
 cloned.workflowStatus||='draft';
 if(!cloned.quote||typeof cloned.quote!=='object')cloned.quote={text:'',source:''};
 for(const key of CLONE_ARRAY_FIELDS){if(!Array.isArray(cloned[key]))cloned[key]=[];}
 for(const key of PRIVATE_EXAM_FIELDS)delete cloned[key];
 cloned.docs=[];
 for(const q of cloned.questions){
  if(!q||typeof q!=='object')continue;
  for(const key of PRIVATE_QUESTION_FIELDS)delete q[key];
  const qType=q.type||'mcq';
  if(qType==='truefalse'){
   const validTf=Array.isArray(q.truthValues)&&q.truthValues.length===4?q.truthValues.map(v=>typeof v==='boolean'?v:null):[null,null,null,null];
   if(answersIncluded===false||q.answerKnown===false){
    q.answer=null;
    q.answerKnown=false;
    q.truthValues=[null,null,null,null];
   }else{
    q.truthValues=validTf;
    if(answersIncluded===true){
     q.answerKnown=q.answerKnown===true||validTf.every(v=>typeof v==='boolean');
    }else if(!validTf.every(v=>typeof v==='boolean')&&q.answer==null){
     q.answerKnown=false;
    }
   }
  }else if(qType==='short'){
   const hasText=typeof q.answerText==='string'&&q.answerText.trim()!=='';
   if(answersIncluded===false||q.answerKnown===false){
    q.answer=null;
    q.answerKnown=false;
    q.answerText='';
   }else{
    q.answerText=typeof q.answerText==='string'?q.answerText:'';
    if(answersIncluded===true){
     q.answerKnown=q.answerKnown===true||hasText;
    }else if(!hasText&&q.answer==null){
     q.answerKnown=false;
    }
   }
  }else if(qType==='mcq'||qType==='choice'){
   if(answersIncluded===false||q.answerKnown===false||(answersIncluded!==true&&q.answer==null)){
    q.answer=null;
    q.answerKnown=false;
   }
  }else{
   if(answersIncluded===false||q.answerKnown===false||q.answer==null){
    if(answersIncluded===false||q.answerKnown===false)q.answer=null;
    q.answerKnown=false;
   }
  }
  if(answersIncluded===false){
   q.explanation='';
   q.solutionSteps=[];
   q.rubric=[];
   delete q.explanationDoc;
   delete q.independentCheck;
  }
 }
 return cloned;
}

export function prepareClonedSharedExam(rawExam,filesMap={},options={}){
 const exam=structuredClone(rawExam&&typeof rawExam==='object'?rawExam:{});
 const rawFiles=filesMap&&typeof filesMap==='object'?filesMap:{};
 sanitizeClonedExam(exam,options?.answersIncluded);
 exam.id=uid();
 const baseTitle=String(exam.title||'Đề thi').trim()||'Đề thi';
 exam.title=baseTitle.endsWith(' — Bản sao')?baseTitle:`${baseTitle} — Bản sao`;
 exam.updated=Date.now();
 exam.revision=1;
 exam.workflowStatus='draft';
 exam.chat=[];
 exam.history=[];
 exam.undo=[];
 exam.redo=[];
 for(const key of ['blockIds','activeAIJob','aiPlan','aiClarification','aiPendingPatch'])delete exam[key];
 for(const row of exam.data){
  if(row&&typeof row==='object')row.id=uid();
 }
 const passageIdMap=new Map();
 for(const p of exam.passages){
  if(!p||typeof p!=='object')continue;
  const oldId=p.id;
  if(oldId&&oldId!=='exam-listening'){
   const nextId=uid();
   passageIdMap.set(oldId,nextId);
   p.id=nextId;
  }else if(!oldId){
   p.id=uid();
  }
 }
 const fileIdMap=new Map();
 const remappedFiles={};
 const remapFileId=oldFid=>{
  if(typeof oldFid!=='string'||!oldFid)return oldFid;
  if(!fileIdMap.has(oldFid)){
   const nextFid='aud-'+uid();
   fileIdMap.set(oldFid,nextFid);
   const dataUri=rawFiles[oldFid];
   if(typeof dataUri==='string'&&dataUri)remappedFiles[nextFid]=dataUri;
  }
  return fileIdMap.get(oldFid);
 };
 const remapAudioField=audio=>{
  if(!audio)return;
  if(Array.isArray(audio)){
   for(const item of audio){
    if(item&&typeof item==='object'&&item.fileId)item.fileId=remapFileId(item.fileId);
   }
  }else if(typeof audio==='object'&&audio.fileId){
   audio.fileId=remapFileId(audio.fileId);
  }
 };
 remapAudioField(exam.audio);
 for(const p of exam.passages){
  if(p&&typeof p==='object')remapAudioField(p.audio);
 }
 for(const q of exam.questions){
  if(!q||typeof q!=='object')continue;
  q.id=uid();
  q.v=1;
  q.check=null;
  delete q.blockIds;
  delete q.approval;
  delete q.verification;
  if(q.passageId&&q.passageId!=='exam-listening'){
   if(!passageIdMap.has(q.passageId))passageIdMap.set(q.passageId,uid());
   q.passageId=passageIdMap.get(q.passageId);
  }
  for(const arrKey of ['formulas','images','rubric']){
   if(Array.isArray(q[arrKey])){
    for(const item of q[arrKey]){
     if(item&&typeof item==='object')item.id=uid();
    }
   }
  }
  remapAudioField(q.audio);
 }
 for(const [fid,dataUri] of Object.entries(rawFiles)){
  if(!fileIdMap.has(fid)&&typeof dataUri==='string'&&dataUri){
   const nextFid='aud-'+uid();
   fileIdMap.set(fid,nextFid);
   remappedFiles[nextFid]=dataUri;
  }
 }
 return {exam,files:remappedFiles};
}

function classroomShareHref(url,title='Đề kiểm tra'){
 const params=new URLSearchParams();
 if(/^https?:\/\//i.test(String(url||'')))params.set('url',String(url));
 if(title)params.set('title',String(title).slice(0,200));
 return 'https://classroom.google.com/share?'+params.toString();
}

function linkRow(item,examId=''){
 return '<article class="shared-link-row"><div><b>Bản '+item.revision+' · '+(item.answers?'Có đáp án':'Bản học sinh')+(item.community?' · Kho cộng đồng':'')+'</b><small>'+esc(new Date(item.created).toLocaleString('vi-VN'))+'</small></div>'+
 '<input readonly aria-label="Liên kết bản '+item.revision+'" value="'+esc(item.url)+'"><div class="row" style="flex-wrap:wrap;gap:8px">'+
 '<button type="button" data-action="copy-share" data-url="'+esc(item.url)+'">Sao chép</button>'+
 linkButton(item.url,'Mở bản chỉ xem')+
 linkButton(classroomShareHref(item.url,item.title||'Đề thi'),'Giao lên Google Classroom')+
 '<button type="button" class="danger" data-action="revoke-share" data-token="'+esc(item.token)+'"'+(examId?' data-exam-id="'+esc(examId)+'"':'')+'>Thu hồi</button></div></article>';
}

function renderSharedLinksHTML(shares,examId='',loading=false){
 if(loading)return '<section class="shared-links" data-shared-links><p class="hint" role="status">Đang tải liên kết đang mở…</p></section>';
 if(!Array.isArray(shares)||!shares.length)return '<section class="shared-links" data-shared-links hidden></section>';
 return '<section class="shared-links" data-shared-links><h3>Liên kết đang mở</h3><p class="hint">Thu hồi ngăn truy cập tiếp; không xóa nội dung người khác đã xem hoặc tải.</p>'+shares.map(item=>linkRow(item,examId)).join('')+'</section>';
}

export async function openSharing(c,api,{localPoC=false,sharedSnapshots=false,teamMode:knownTeamMode,examId,presetCommunity=false}={}){
 if(localPoC&&!sharedSnapshots){
  c.modal('Chia sẻ đề','<p>Bản đang chạy chưa có chia sẻ bản chụp đề. Dùng Xuất đề để gửi Word/PDF, hoặc cập nhật phiên bản ứng dụng mới.</p>');return;
 }
 const resolveTargetExam=()=>examId
  ?(c.getState?.()?.exams?.find(e=>e?.id===examId)||(c.exam?.()?.id===examId?c.exam():null))
  :c.exam?.();
 const initialExam=resolveTargetExam();
 if(!initialExam?.id)throw Error('Chưa có đề đang mở để chia sẻ.');

 const bindShareForm=()=>{
  const form=document.querySelector('#share-form');
  if(!form)return;
  const communityFields=form.querySelector('[data-community-fields]');
  form.elements.team?.addEventListener('change',()=>{
   if(form.elements.team.checked&&form.elements.community){form.elements.community.checked=false;form.elements.community.dispatchEvent(new Event('change'));}
  });
  const syncPublish=()=>{
   const publish=Boolean(form.elements.community?.checked),answers=Boolean(form.elements.answers?.checked);
   if(communityFields)communityFields.hidden=!publish;
   if(form.elements.consentPublic)form.elements.consentPublic.checked=false;
   const consent=form.querySelector('[data-public-consent-label]');
   if(consent)consent.textContent=answers?' Đồng ý công bố công khai đề kèm đáp án, lời giải và barem':' Đồng ý công bố công khai trên kho cộng đồng (chỉ bản học sinh)';
   const submitBtn=form.querySelector('[type=submit]');
   if(submitBtn)submitBtn.textContent=publish?(answers?'Công bố đề kèm đáp án':'Công bố bản học sinh'):'Tạo liên kết chỉ xem';
  };
  form.elements.community?.addEventListener('change',syncPublish);
  form.elements.answers?.addEventListener('change',syncPublish);
 };

 const buildModalBody=(exam,teamMode,shares,loadingShares=false)=>{
  const rev=exam.revision??0;
  const qCount=Array.isArray(exam.questions)?exam.questions.length:0;
  const publish=Boolean(presetCommunity&&sharedSnapshots);
  return '<p>Liên kết chia sẻ thông thường cho phép ai có liên kết xem. Bản chia sẻ cố định; sửa đề gốc không đổi bản đã chia sẻ.</p>'+
   '<form id="share-form" data-exam="'+esc(exam.id)+'" data-revision="'+rev+'">'+
   '<p><b>'+esc(exam.title)+'</b> · Bản '+rev+' · '+qCount+' câu</p>'+
   '<label class="source-choice"><input name="answers" type="checkbox"> Kèm đáp án, lời giải và barem</label>'+
   '<label class="source-choice"><input name="allowCopy" type="checkbox" checked> Cho phép tạo bản sao để chỉnh sửa</label>'+
   (sharedSnapshots?'<label class="source-choice"><input name="community" type="checkbox"'+(publish?' checked':'')+'> Công bố đề trong kho cộng đồng</label><div data-community-fields'+(publish?'':' hidden')+'><label class="source-choice"><input name="consentPublic" type="checkbox"><span data-public-consent-label> Đồng ý công bố công khai trên kho cộng đồng (chỉ bản học sinh)</span></label></div>':'')+
   '<div class="modal-foot" style="flex-wrap:wrap;gap:8px"><button class="primary" type="submit">'+(publish?'Công bố bản học sinh':'Tạo liên kết chỉ xem')+'</button></div></form>'+
   renderSharedLinksHTML(shares,exam.id,loadingShares);
 };

 if(typeof knownTeamMode==='boolean'){
  c.modal('Chia sẻ bản đề đã lưu',buildModalBody(initialExam,knownTeamMode,[],Boolean(sharedSnapshots)));
  bindShareForm();
  if(!sharedSnapshots)return;
  try{
   const result=await api('/api/share?examId='+encodeURIComponent(initialExam.id));
   const activeForm=document.querySelector('#share-form');
   if(!activeForm||activeForm.dataset.exam!==String(initialExam.id))return;
   const shares=Array.isArray(result?.shares)?result.shares:[];
   const slot=activeForm.parentElement?.querySelector?.('[data-shared-links]')||document.querySelector('#dialog [data-shared-links]');
   if(slot)slot.outerHTML=renderSharedLinksHTML(shares,initialExam.id,false);
  }catch(err){
   const slot=document.querySelector('#dialog [data-shared-links]');
   if(slot)slot.outerHTML='<section class="shared-links" data-shared-links><p class="hint">Chưa tải được danh sách liên kết đang mở.</p></section>';
   throw err;
  }
  return;
 }

 const [account,result]=await Promise.all([api('/api/account'),sharedSnapshots?api('/api/share?examId='+encodeURIComponent(initialExam.id)):Promise.resolve({shares:[]})]);
 const teamMode=account?.teamMode===true;
 const latestExam=resolveTargetExam();
 if(!examId&&latestExam&&latestExam.id!==initialExam.id)return;
 const exam=latestExam?.id===initialExam.id?latestExam:initialExam;
 const shares=Array.isArray(result?.shares)?result.shares:[];
 c.modal('Chia sẻ bản đề đã lưu',buildModalBody(exam,teamMode,shares,false));
 bindShareForm();
}

export async function createSharing(c,api,form){
 if(form.dataset.creating)return;
 const data=new FormData(form);
 form.dataset.creating='true';
 const submit=form.querySelector('[type=submit]');submit.disabled=true;submit.textContent='Đang tạo bản chia sẻ…';
 try{
  if(c.exam?.()?.id===form.dataset.exam&&c.flushEditor&&!c.flushEditor())return;
  const selectedExam=c.getState?.()?.exams?.find(e=>e?.id===form.dataset.exam)||(c.exam?.()?.id===form.dataset.exam?c.exam():null);
  const richSync=selectedExam?prepareExamRichSync(selectedExam,{answers:data.has('answers')}):null;
  if(richSync?.count){
   if(c.exam?.()?.id===selectedExam.id&&typeof c.change==='function')c.change('Đồng bộ định dạng trước khi chia sẻ',()=>richSync.apply(),{renderPage:'none'});
   else{richSync.apply();selectedExam.revision=(Number(selectedExam.revision)||1)+1;selectedExam.updated=Date.now();}
   await c.persist();
  }
  if(typeof c.ensureSaved==='function')await c.ensureSaved();
  else await c.persist();
  if(!form.isConnected||!document.querySelector('#dialog').open)return;
  const targetExam=c.getState?.()?.exams?.find(e=>e?.id===form.dataset.exam)||(c.exam?.()?.id===form.dataset.exam?c.exam():null);
  const baseRevision=targetExam&&targetExam.revision!=null?Number(targetExam.revision):Number(form.dataset.revision);
  const community=data.has('community');
  const series=String(data.get('series')||'').trim();
  const chapter=String(data.get('chapter')||'').trim();
  const result=await api('/api/share',{examId:form.dataset.exam,baseRevision,answers:data.has('answers'),allowCopy:data.has('allowCopy'),...(data.has('team')?{team:true}:{}),...(community?{community:true,consentPublic:data.has('consentPublic'),...(series?{series}:{}),...(chapter?{chapter}:{})}:{})});
  if(!form.isConnected||!document.querySelector('#dialog').open){
   c.toast('Đã tạo liên kết. Mở Chia sẻ để lấy hoặc thu hồi.');return;
  }
  c.modal(result.team?'Đã chia sẻ vào kho chung':result.community?'Đề đã có trong kho cộng đồng':'Liên kết chia sẻ đã tạo',
   '<section class="share-result"><p class="share-result-description">'+(result.community?'Giáo viên có thể tìm và xem đề này trong kho cộng đồng.':'Bản chia sẻ giữ nguyên nội dung tại thời điểm tạo liên kết.')+'</p>'+
   '<div class="share-result-link"><label for="share-url">Liên kết xem đề</label><div class="share-result-copy-row"><input id="share-url" aria-label="Liên kết xem đề" value="'+esc(result.url)+'" readonly><button type="button" class="primary" data-share-result-copy>'+communityIcon('copy')+'<span>Sao chép</span></button></div><p class="share-result-feedback" role="status" aria-live="polite"></p></div>'+
   '<div class="share-result-actions">'+
   linkButton(result.url,'Mở bản chỉ xem')+
   linkButton(classroomShareHref(result.url,targetExam?.title||'Đề thi'),'Giao lên Google Classroom')+
   '<button type="button" data-action="share" data-exam-id="'+esc(form.dataset.exam)+'">Quản lý liên kết</button></div><p class="share-result-note">'+(result.community?'Bạn có thể thu hồi đề trong Quản lý liên kết.':'Chỉ gửi liên kết cho người được phép xem đề.')+'</p></section>');
  const panel=document.querySelector('#dialog .share-result');
  if(panel){
   const input=panel.querySelector('#share-url');
   input.addEventListener('click',()=>input.select());
   panel.querySelector('[data-share-result-copy]').onclick=async()=>{
    const copied=await copyCommunityLink(result.url,panel);
    if(!panel.isConnected)return;
    panel.querySelector('[role=status]').textContent=copied?'Đã sao chép liên kết':'Chọn liên kết và nhấn Ctrl+C để sao chép';
    if(!copied){input.focus({preventScroll:true});input.select();}
   };
  }
 }finally{
  form.dataset.creating='';submit.disabled=false;submit.textContent=form.elements.community?.checked?(form.elements.answers?.checked?'Công bố đề kèm đáp án':'Công bố bản học sinh'):'Tạo liên kết chỉ xem';
 }
}

function communityIcon(name){
 const paths={eye:'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',share:'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 10.5l6.8-4M8.6 13.5l6.8 4',print:'M6 9V3h12v6M6 18H3V9h18v9h-3M6 14h12v7H6zM17 12h1',open:'M14 3h7v7M21 3 10 14M10 3H3v18h18v-7',copy:'M9 9h12v12H9zM15 9V3H3v12h6',source:'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-3 3M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l3-3',revoke:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7'};
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
}

async function copyCommunityLink(text,container){
 try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true;}}catch{}
 const input=document.createElement('textarea'),active=document.activeElement;
 input.value=text;input.setAttribute('readonly','');input.setAttribute('aria-label','Liên kết đề');
 input.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;';
 container.append(input);
 try{input.focus({preventScroll:true});input.select();input.setSelectionRange(0,text.length);return document.execCommand('copy');}
 catch{return false;}
 finally{input.remove();active?.focus?.({preventScroll:true});}
}

function openCommunityExam(c,api,item){
 const token=encodeURIComponent(item.token),url='/s/'+token;
 c.modal(item.title||'Đề cộng đồng',`<div class="community-detail"><div class="community-detail-toolbar"><div class="community-detail-author"><span class="community-author-avatar" aria-hidden="true">${esc(String(item.author||'G').slice(0,1))}</span><div>Chia sẻ bởi <b>${esc(item.author||'Giáo viên')}</b><small>${item.created?'Đăng ngày '+esc(new Date(Number(item.created)).toLocaleDateString('vi-VN')):''}</small></div></div><div class="community-detail-tools"><div class="community-mode-tabs" role="group" aria-label="Chế độ xem đề"><button type="button" data-detail-mode="student" aria-pressed="true" title="Bản học sinh">Đề</button><button type="button" data-detail-mode="teacher" aria-pressed="false" ${item.answers?'':'disabled title="Người đăng chưa chia sẻ kèm đáp án"'}>Đáp án</button></div><button type="button" data-detail-share title="Chia sẻ" aria-label="Chia sẻ">${communityIcon('share')}</button><button type="button" data-detail-print title="In" aria-label="In">${communityIcon('print')}</button></div></div><iframe class="community-detail-frame" title="Nội dung đề cộng đồng" src="${url}?mode=student" sandbox="allow-same-origin allow-modals"></iframe><div class="community-detail-footer"><div class="community-detail-stats" aria-label="Thống kê đề"><span>${communityIcon('eye')}<span data-detail-views>— lượt xem</span></span><span>${communityIcon('copy')}<span data-detail-uses>— lượt sử dụng đề</span></span></div><div class="community-detail-actions"><button type="button" data-detail-close>Đóng</button>${item.allowCopy?'<button type="button" class="primary" data-detail-edit>Chỉnh sửa đề này</button>':''}</div>${item.allowCopy?'':'<p class="hint community-detail-notice">Người đăng chưa cho phép sao chép để chỉnh sửa.</p>'}<div class="community-share-feedback" role="status" aria-live="polite"><span data-share-feedback></span><input data-share-link aria-label="Liên kết đề để sao chép" readonly hidden></div></div></div>`);
 const detail=document.querySelector('#dialog .community-detail');
 if(!detail)return;

 const loadStats=()=>void api('/api/share/stats/'+token).then(data=>{if(!detail.isConnected)return;detail.querySelector('[data-detail-views]').textContent=data.views+' lượt xem';detail.querySelector('[data-detail-uses]').textContent=data.uses+' lượt sử dụng đề';}).catch(()=>{});
 const frame=detail.querySelector('iframe');
 detail.querySelectorAll('[data-detail-mode]').forEach(button=>button.onclick=()=>{
  if(button.getAttribute('aria-pressed')==='true')return;
  detail.querySelectorAll('[data-detail-mode]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  frame.src=url+'?mode='+button.dataset.detailMode;
 });
 frame.addEventListener('load',loadStats);
 frame.addEventListener('load',()=>{try{const style=frame.contentDocument.createElement('style');style.textContent='.shared-bar{display:none!important}body{padding-top:16px!important}';frame.contentDocument.head.append(style);}catch{}});
 detail.querySelector('[data-detail-close]').onclick=()=>detail.closest('dialog').close();
 detail.querySelector('[data-detail-share]').onclick=async()=>{
  const link=new URL(url,location.href).href,feedback=detail.querySelector('[data-share-feedback]'),input=detail.querySelector('[data-share-link]');
  const copied=await copyCommunityLink(link,detail);
  if(!detail.isConnected)return;
  input.hidden=copied;
  feedback.textContent=copied?'Đã sao chép liên kết đề.':'Chọn và sao chép liên kết bên cạnh:';
  if(!copied){input.value=link;input.focus({preventScroll:true});input.select();}
 };
 detail.querySelector('[data-detail-print]').onclick=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch{c.toast('Hãy mở bản đề để in.');}};
 const edit=detail.querySelector('[data-detail-edit]');
 if(edit)edit.onclick=()=>{edit.dataset.token=item.token;void cloneCommunityExam(c,api,edit).catch(error=>c.toast(error.message));};
}

export async function openCommunity(c,api){
 const layer1=document.querySelector('#dialog');
 const useLayer2=Boolean(layer1?.open&&layer1.querySelector('#assistant-source-form')&&document.querySelector('#dialog-layer2'));
 let dlg=useLayer2?document.querySelector('#dialog-layer2'):layer1;
 c.modal('Kho đề cộng đồng',`<form id="community-filter" class="community-library-form" data-layer2="${useLayer2?'1':'0'}"><div class="wb-library-toolbar"><input name="q" type="search" maxlength="120" aria-label="Tìm đề" placeholder="Tìm tên đề, môn, lớp, câu hỏi (không dấu)…"></div><input name="scope" type="hidden" value="content"><div class="community-filter-bar"><div class="community-library-filters"><select name="subject" aria-label="Môn"><option value="">Tất cả môn</option>${['Toán','Ngữ văn','Tiếng Anh','Vật lí','Hoá học','Sinh học','Lịch sử','Địa lí','Tin học'].map(x=>`<option>${x}</option>`).join('')}</select><select name="grade" aria-label="Lớp"><option value="">Tất cả lớp</option>${Array.from({length:12},(_,i)=>`<option>${i+1}</option>`).join('')}</select><select name="mine" aria-label="Người đăng"><option value="false">Tất cả người đăng</option><option value="true">Đề tôi đã đăng</option></select><select name="sort" aria-label="Sắp xếp"><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="questions">Nhiều câu hỏi nhất</option></select></div><div class="community-view-controls wb-library-view" role="group" aria-label="Kiểu hiển thị"><button type="button" data-community-view="grid" aria-label="Dạng thẻ" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg></button><button type="button" data-community-view="list" aria-label="Danh sách" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/></svg></button></div></div><p data-community-status role="status" hidden></p><div class="community-results wb-library" data-view="grid" data-community-results></div><button type="submit" hidden>Tìm đề</button><button type="button" data-community-page="prev" hidden></button><button type="button" data-community-page="next" hidden></button></form>`,'',{layer:useLayer2?2:1});
 dlg=document.querySelector('#library-page #community-filter')?.closest('#library-page') || dlg;
 const form=dlg.querySelector('#community-filter'),results=form.querySelector('[data-community-results]');
 form.querySelectorAll?.('[data-community-view]')?.forEach(button=>button.addEventListener('click',()=>{results.classList.toggle('is-list',button.dataset.communityView==='list');results.dataset.view=button.dataset.communityView;form.querySelectorAll('[data-community-view]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));}));
 const status=form.querySelector('[data-community-status]');
 const prev=form.querySelector('[data-community-page=prev]'),next=form.querySelector('[data-community-page=next]');
 const scrollHost=dlg.id==='library-page'?dlg:results;
 let hasMore=false, loading=false;
 const listedExams=new Map();
 let page=1, request=0, filters=new URLSearchParams(new FormData(form));
 async function load(number,append=false){
  loading=true;
  const sequence=++request;
  prev.disabled=next.disabled=true;
  status.hidden=false;
  status.textContent='Đang tìm đề…';
  if(!append){results.textContent='';listedExams.clear();}
  try{
   const query=new URLSearchParams(filters);
   if(!query.get('scope'))query.set('scope','title');
   query.set('page',String(number));
   const data=await api((query.get('library')==='team'?'/api/team-exams?':'/api/community-exams?')+query);
   if(sequence!==request||!form.isConnected)return;
   page=Number(data?.page)||1;
   let exams=Array.isArray(data?.exams)?data.exams:[];

   status.textContent='';
   status.hidden=true;
   const markup=exams.map(item=>{
    listedExams.set(String(item.token),item);
    const rawToken=String(item.token||''),urlToken=encodeURIComponent(rawToken),dataToken=esc(rawToken);
    const meta=[item.subject,item.grade?'Lớp '+item.grade:'',item.series,item.chapter,(item.questions??0)+' câu'].filter(Boolean).join(' · ');
    return `<article class="wb-library-card community-card" data-community-token="${dataToken}" tabindex="0" aria-label="Xem ${esc(item.title)}"><a class="wb-exam-preview" href="/s/${urlToken}" target="_blank" rel="noopener"><span data-community-preview="${dataToken}" aria-hidden="true">Đang tải bản xem trước…</span></a><div class="wb-library-info"><div class="community-card-meta">${esc(item.author || (item.mine?'Bạn':'Giáo viên'))}${Number.isFinite(Number(item.created))?' · '+esc(new Date(Number(item.created)).toLocaleDateString('vi-VN')):''}</div><h3 title="${esc(item.title)}">${esc(item.title)}</h3><p>${esc(meta)}${item.answers?' · Có đáp án':''}</p></div><div class="buttons row" style="flex-wrap:wrap;gap:8px">${`<a href="${item.file ? '/api/community-files/'+urlToken : '/s/'+urlToken}" target="_blank" rel="noopener" title="Xem đề" aria-label="Xem đề">${communityIcon('open')}</a>`}${item.allowCopy?`<button type="button" data-action="community-clone" data-token="${dataToken}" title="Sao về kho của tôi" aria-label="Sao về kho của tôi">${communityIcon('copy')}</button>`:''}${item.mine?`<button type="button" class="danger" data-team-revoke="${dataToken}" title="Thu hồi" aria-label="Thu hồi">${communityIcon('revoke')}</button>`:''}</div></article>`;
   }).join('')||'<div class="community-empty"><h3>Chưa tìm thấy đề</h3><p>Thử từ khóa khác hoặc bỏ bớt bộ lọc. Bạn cũng có thể chia sẻ đề đang soạn.</p></div>';
   if(append)results.insertAdjacentHTML('beforeend',markup);else results.innerHTML=markup;
   if(typeof IntersectionObserver!=='undefined'){const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;observer.unobserve(entry.target);const token=entry.target.dataset.communityPreview;void api('/api/share/preview/'+encodeURIComponent(token)).then(async data=>{if(!entry.target.isConnected)return;const {libraryPreviewHTML}=await import('./workbench.js');entry.target.innerHTML=libraryPreviewHTML(data.exam);}).catch(()=>{entry.target.textContent='Chưa tải được bản xem trước';});}},{root:scrollHost});results.querySelectorAll('[data-community-preview]:not([data-observed])').forEach(node=>{node.dataset.observed='1';observer.observe(node);});}
   hasMore=Boolean(data?.hasMore);prev.disabled=page<=1;next.disabled=!hasMore;
  }catch(error){
   if(sequence===request&&form.isConnected){
    status.hidden=false;
    status.textContent=error.message;
    prev.disabled=page<=1;
    next.disabled=true;
   }
  }finally{loading=false;}
 }
 scrollHost.addEventListener('scroll',()=>{if(form.isConnected&&hasMore&&!loading&&results.getBoundingClientRect().bottom<=scrollHost.getBoundingClientRect().bottom+160)void load(page+1,true);});
 let searchTimer;form.elements.q?.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(form.isConnected){filters=new URLSearchParams(new FormData(form));void load(1);}},250);});
 form.addEventListener('submit',event=>{
  event.preventDefault();event.stopPropagation();
  filters=new URLSearchParams(new FormData(form));void load(1);
 });
 prev.onclick=()=>load(page-1);next.onclick=()=>load(page+1);
 for(const name of ['library','mine','sort','subject','grade'])form.elements[name]?.addEventListener('change',()=>{
  if(name==='library'&&form.elements.sort){
   const team=form.elements.library.value==='team';
   form.elements.sort.disabled=team;
   if(team)form.elements.sort.value='newest';
  }
  filters=new URLSearchParams(new FormData(form));void load(1);
 });
 results.addEventListener('keydown',event=>{if(event.target.matches('.community-card')&&['Enter',' '].includes(event.key)){event.preventDefault();event.target.click();}});
 results.addEventListener('click',async event=>{
  const card=event.target.closest('.community-card');
  if(card&&!event.target.closest('button')&&(!event.target.closest('a')||event.target.closest('.wb-exam-preview,.buttons a'))){
   event.preventDefault();const item=listedExams.get(card.dataset.communityToken);if(item)openCommunityExam(c,api,item);return;
  }
  const button=event.target.closest('[data-team-revoke]');if(!button)return;
  button.disabled=true;
  try{await api('/api/share/revoke',{token:button.dataset.teamRevoke});await load(page);}
  catch(error){c.toast(error.message);button.disabled=false;}
 });
 await load(1);
}

export async function cloneCommunityExam(c,api,button){
 if(button?.disabled)return;
 const token=button?.dataset?.token;
 if(!token)throw Error('Thiếu mã bản chia sẻ.');
 if(button)button.disabled=true;
 try{
  const result=await api('/api/community-exams/'+encodeURIComponent(token)+'/clone',{});
  const cloned=result?.clonedExam;
  if(!cloned?.id)throw Error('Không tạo được bản sao độc lập.');
  sanitizeClonedExam(cloned,result?.answersIncluded);
  if(result?.files&&typeof result.files==='object'){
   for(const [fid,dataUri] of Object.entries(result.files)){
    if(typeof dataUri==='string'&&dataUri)await putStorage('file:'+fid,dataUri);
   }
  }
  const state=c.getState();
  if(!Array.isArray(state.exams))state.exams=[];
  if(!state.exams.some(item=>item?.id===cloned.id))state.exams.push(cloned);
  state.current=cloned.id;
  document.querySelector('#dialog-layer2')?.close();
  document.querySelector('#dialog')?.close();
  if(c.getViewMode?.()!=='workspace'&&typeof c.setViewMode==='function')c.setViewMode('workspace');
  try{
   await c.persist();
  }finally{
   c.render();
  }
  c.toast('Đã lưu bản sao riêng về kho đề của thầy cô.');
 }finally{
  if(button)button.disabled=false;
 }
}

export async function attachCommunitySource(c,api,button){
 if(button?.disabled)return;
 const token=button?.dataset?.token;
 if(!token)throw Error('Thiếu mã bản chia sẻ.');
 const form=button.closest?.('#community-filter'),examId=c.exam()?.id;
 const dlg=form?.closest?.('dialog')||document.querySelector('#dialog');
 const isLayer2=dlg?.id==='dialog-layer2';
 if(button)button.disabled=true;
 try{
  const result=await api('/api/share/preview/'+encodeURIComponent(token));
  if(!result.allowCopy||!result.exam)throw Error('Đề hiện chỉ cho xem hoặc đã thu hồi.');
  if(!form?.isConnected||!dlg?.open||c.exam()?.id!==examId)return;
  const exam=result.exam;
  const passages=Array.isArray(exam.passages)?exam.passages.map(p=>p?.text||p?.content).filter(t=>typeof t==='string'&&t.trim()):[];
  const head=[];
  for(const part of [exam.quote?.text,...passages]){if(part&&!head.includes(part))head.push(part);}
  const text=[...head,...(exam.questions||[]).map((q,i)=>
   ['Câu '+(i+1)+'. '+(q.stem||''),...(q.options||[]).map((option,j)=>String.fromCharCode(65+j)+'. '+option)].join('\n')
  )].filter(Boolean).join('\n\n');
  if(!text.trim()||text.length>12000)throw Error('Nguồn trống hoặc vượt 12.000 ký tự.');
  let addedDocId=null;
  c.change('Gắn đề cộng đồng làm nguồn',current=>{
   const existing=current.docs.find(doc=>doc.communityToken===token);
   const id=existing?.id||uid();
   addedDocId=id;
   if(!existing)current.docs.push({id,kind:'text',name:exam.title+' · Đề cộng đồng',
    version:1,text,pages:[{number:1,text}],communityToken:token});
   current.assistantSources=[...new Set([...(current.assistantSources||[]),id])];
   (current.assistantSourcePages??={})[id]=[1];
  });
  if(addedDocId)mergeAssistantSourceDraft(examId,[addedDocId],{[addedDocId]:[1]});
  dlg.close();
  if(isLayer2)await c.act?.('assistant-sources');
  c.toast('Đã gắn đề cộng đồng làm nguồn.');
 }finally{
  if(button)button.disabled=false;
 }
}
