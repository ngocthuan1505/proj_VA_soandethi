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
  form.elements.community?.addEventListener('change',()=>{
   const publish=form.elements.community.checked;
   if(publish&&form.elements.team)form.elements.team.checked=false;
   if(form.elements.answers){
    form.elements.answers.disabled=publish;
    if(publish)form.elements.answers.checked=false;
   }
   if(communityFields)communityFields.hidden=!publish;
   if(form.elements.consentPublic)form.elements.consentPublic.checked=false;
   const submitBtn=form.querySelector('[type=submit]');
   if(submitBtn)submitBtn.textContent=publish?'Công bố bản học sinh':'Tạo liên kết chỉ xem';
  });
 };

 const buildModalBody=(exam,teamMode,shares,loadingShares=false)=>{
  const rev=exam.revision??0;
  const qCount=Array.isArray(exam.questions)?exam.questions.length:0;
  const publish=Boolean(presetCommunity&&sharedSnapshots);
  return '<p>Kho chung chỉ cho thành viên đã đăng nhập xem. Liên kết chia sẻ thông thường cho phép ai có liên kết xem. Bản chia sẻ cố định; sửa đề gốc không đổi bản đã chia sẻ.</p>'+
   '<form id="share-form" data-exam="'+esc(exam.id)+'" data-revision="'+rev+'">'+
   '<p><b>'+esc(exam.title)+'</b> · Bản '+rev+' · '+qCount+' câu</p>'+
   '<label class="source-choice"><input name="answers" type="checkbox"'+(publish?' disabled':'')+'> Kèm đáp án, lời giải và barem</label>'+
   '<label class="source-choice"><input name="allowCopy" type="checkbox" checked> Cho phép tạo bản sao để chỉnh sửa</label>'+
   (teamMode?'<label class="source-choice"><input name="team" type="checkbox"> Chia sẻ vào kho đề chung của nhóm (cần đăng nhập)</label>':'')+
   (sharedSnapshots?'<label class="source-choice"><input name="community" type="checkbox"'+(publish?' checked':'')+'> Công bố bản học sinh trong kho cộng đồng</label><p class="hint">Người dùng cùng phiên bản ứng dụng có thể tìm và mở đề công bố. Chỉ công bố tài liệu được phép chia sẻ.</p><div data-community-fields'+(publish?'':' hidden')+'><label class="source-choice"><input name="consentPublic" type="checkbox"> Đồng ý công bố công khai trên kho cộng đồng (chỉ bản học sinh)</label><div class="grid2"><label>Bộ sách (tùy chọn)<input name="series" maxlength="150" value="'+esc(exam.series||'')+'"></label><label>Chương (tùy chọn)<input name="chapter" maxlength="200" value="'+esc(exam.chapter||'')+'"></label></div></div>':'')+
   '<div class="modal-foot" style="flex-wrap:wrap;gap:8px"><button class="primary" type="submit">'+(publish?'Công bố bản học sinh':'Tạo liên kết chỉ xem')+'</button></div></form>'+
   (sharedSnapshots?'<button type="button" data-action="community-exams">'+(teamMode?'Mở kho đề chung và cộng đồng':'Mở kho đề cộng đồng')+'</button>':'')+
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
   (result.community?'<p>Người dùng có thể tìm bản học sinh trong kho cộng đồng. Mở Chia sẻ để thu hồi.</p>':'<p>Đây là bản cố định tại thời điểm tạo. Chỉ gửi liên kết cho người được phép xem.</p>')+
   '<label>Liên kết chỉ xem<input id="share-url" value="'+esc(result.url)+'" readonly></label>'+
   '<div class="modal-foot" style="flex-wrap:wrap;gap:8px"><button type="button" data-action="copy-share" class="primary">Sao chép liên kết</button>'+
   linkButton(result.url,'Mở bản chỉ xem')+
   linkButton(classroomShareHref(result.url,targetExam?.title||'Đề thi'),'Giao lên Google Classroom')+
   '<button type="button" data-action="share" data-exam-id="'+esc(form.dataset.exam)+'">Quản lý liên kết</button></div>');
 }finally{
  form.dataset.creating='';submit.disabled=false;submit.textContent=form.elements.community?.checked?'Công bố bản học sinh':'Tạo liên kết chỉ xem';
 }
}

export async function openCommunity(c,api){
 const layer1=document.querySelector('#dialog');
 const useLayer2=Boolean(layer1?.open&&layer1.querySelector('#assistant-source-form')&&document.querySelector('#dialog-layer2'));
 let dlg=useLayer2?document.querySelector('#dialog-layer2'):layer1;
 c.modal('Kho đề cộng đồng',`<form id="community-filter" class="community-library-form" data-layer2="${useLayer2?'1':'0'}"><div class="wb-library-toolbar"><input name="q" type="search" maxlength="120" aria-label="Tìm đề" placeholder="Tìm tên đề, môn, lớp, câu hỏi (không dấu)…"><button type="button" data-action="share">Chia sẻ đề đang soạn</button></div><input name="scope" type="hidden" value="content"><div class="community-library-filters"><select name="subject" aria-label="Môn"><option value="">Tất cả môn</option>${['Toán','Ngữ văn','Tiếng Anh','Vật lí','Hoá học','Sinh học','Lịch sử','Địa lí','Tin học'].map(x=>`<option>${x}</option>`).join('')}</select><select name="grade" aria-label="Lớp"><option value="">Tất cả lớp</option>${Array.from({length:12},(_,i)=>`<option>${i+1}</option>`).join('')}</select><select name="mine" aria-label="Người đăng"><option value="false">Tất cả người đăng</option><option value="true">Đề tôi đã đăng</option></select><select name="sort" aria-label="Sắp xếp"><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="questions">Nhiều câu hỏi nhất</option></select></div><p data-community-status role="status"></p><div class="community-view-controls wb-library-view" role="group" aria-label="Kiểu hiển thị"><button type="button" data-community-view="grid" aria-label="Dạng thẻ" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg></button><button type="button" data-community-view="list" aria-label="Danh sách" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/></svg></button></div><div class="community-results wb-library" data-view="grid" data-community-results></div><button type="submit" hidden>Tìm đề</button><button type="button" data-community-page="prev" hidden></button><button type="button" data-community-page="next" hidden></button></form>`,'',{layer:useLayer2?2:1});
 dlg=document.querySelector('#library-page #community-filter')?.closest('#library-page') || dlg;
 const form=dlg.querySelector('#community-filter'),results=form.querySelector('[data-community-results]');
 form.querySelectorAll?.('[data-community-view]')?.forEach(button=>button.addEventListener('click',()=>{results.classList.toggle('is-list',button.dataset.communityView==='list');results.dataset.view=button.dataset.communityView;form.querySelectorAll('[data-community-view]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));}));
 const status=form.querySelector('[data-community-status]');
 const prev=form.querySelector('[data-community-page=prev]'),next=form.querySelector('[data-community-page=next]');
 let hasMore=false, loading=false;
 let page=1, request=0, filters=new URLSearchParams(new FormData(form));
 async function load(number,append=false){
  loading=true;
  const sequence=++request;
  prev.disabled=next.disabled=true;
  status.textContent='Đang tìm đề…';
  if(!append)results.textContent='';
  try{
   const query=new URLSearchParams(filters);
   if(!query.get('scope'))query.set('scope','title');
   query.set('page',String(number));
   const data=await api((query.get('library')==='team'?'/api/team-exams?':'/api/community-exams?')+query);
   if(sequence!==request||!form.isConnected)return;
   page=Number(data?.page)||1;
   let exams=Array.isArray(data?.exams)?data.exams:[];

   status.textContent=exams.length?`Trang ${page} · ${exams.length} đề`:'Chưa có đề phù hợp.';
   const markup=exams.map(item=>{
    const rawToken=String(item.token||''),urlToken=encodeURIComponent(rawToken),dataToken=esc(rawToken);
    const meta=[item.subject,item.grade?'Lớp '+item.grade:'',item.series,item.chapter,(item.questions??0)+' câu'].filter(Boolean).join(' · ');
    return `<article class="wb-library-card community-card"><a class="wb-exam-preview" href="/s/${urlToken}" target="_blank" rel="noopener"><span data-community-preview="${dataToken}" aria-hidden="true">Đang tải bản xem trước…</span></a><div class="wb-library-info"><div class="community-card-meta">${esc(item.author || (item.mine?'Bạn':'Giáo viên'))}${Number.isFinite(Number(item.created))?' · '+esc(new Date(Number(item.created)).toLocaleDateString('vi-VN')):''}</div><h3>${esc(item.title)}</h3><p>${esc(meta)}${item.answers?' · Có đáp án':''}</p></div><div class="buttons row" style="flex-wrap:wrap;gap:8px">${linkButton(item.file ? '/api/community-files/'+urlToken : '/s/'+urlToken,'Xem đề')}${item.allowCopy?`<button type="button" data-action="community-clone" data-token="${dataToken}">Sao về kho của tôi</button><button type="button" data-action="community-source" data-token="${dataToken}">Dùng làm nguồn</button>`:''}${item.mine?`<button type="button" class="danger" data-team-revoke="${dataToken}">Thu hồi</button>`:''}</div></article>`;
   }).join('')||'<div class="community-empty"><h3>Chưa tìm thấy đề</h3><p>Thử từ khóa khác hoặc bỏ bớt bộ lọc. Bạn cũng có thể chia sẻ đề đang soạn.</p></div>';
   if(append)results.insertAdjacentHTML('beforeend',markup);else results.innerHTML=markup;
   if(typeof IntersectionObserver!=='undefined'){const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;observer.unobserve(entry.target);const token=entry.target.dataset.communityPreview;void api('/api/share/read/'+encodeURIComponent(token)).then(async data=>{if(!entry.target.isConnected)return;const {libraryPreviewHTML}=await import('./workbench.js');entry.target.innerHTML=libraryPreviewHTML(data.exam);}).catch(()=>{entry.target.textContent='Chưa tải được bản xem trước';});}},{root:results});results.querySelectorAll('[data-community-preview]:not([data-observed])').forEach(node=>{node.dataset.observed='1';observer.observe(node);});}
   hasMore=Boolean(data?.hasMore);prev.disabled=page<=1;next.disabled=!hasMore;
  }catch(error){
   if(sequence===request&&form.isConnected){
    status.textContent=error.message;
    prev.disabled=page<=1;
    next.disabled=true;
   }
  }finally{loading=false;}
 }
 results.addEventListener('scroll',()=>{if(hasMore&&!loading&&results.scrollTop+results.clientHeight>=results.scrollHeight-160)void load(page+1,true);});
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
 results.addEventListener('click',async event=>{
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
  if(c.getViewMode?.()==='home'&&typeof c.setViewMode==='function')c.setViewMode('workspace');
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
  const result=await api('/api/share/read/'+encodeURIComponent(token));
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
