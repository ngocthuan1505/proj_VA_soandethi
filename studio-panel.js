import {documentPages} from './assistant-sources.js';
import {selectedSourceSnapshot} from './notebook-panel.js';
import {workspaceHeaders} from './storage.js';

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export const STUDIO_KINDS=[
 {id:'study_guide',label:'Đề cương ôn tập',shortLabel:'Đề cương',desc:'Tóm tắt trọng tâm, hệ thống ý chính từ nguồn đã chọn'},
 {id:'flashcards',label:'Thẻ hỏi–đáp',shortLabel:'Thẻ lật',desc:'Bộ thẻ 2 mặt lật trực tiếp để ôn luyện nhanh'},
 {id:'draft_quiz',label:'Bài trắc nghiệm nháp',shortLabel:'Trắc nghiệm nháp',desc:'Xem trước câu hỏi nháp, không ghi đè đề đang soạn'},
];

const KIND_META=new Map(STUDIO_KINDS.map(item=>[item.id,item]));
const OPTION_LETTERS=['A','B','C','D','E','F'];
const LEVEL_LABELS=['Nhận biết','Thông hiểu','Vận dụng','Vận dụng cao'];

export function formatDraftQuizAnswer(answer){
 if(answer===null||answer===undefined||answer==='')return 'Chưa xác định';
 if(typeof answer==='number'&&Number.isInteger(answer)){
  return answer>=0&&answer<OPTION_LETTERS.length?OPTION_LETTERS[answer]:String(answer);
 }
 const text=String(answer).trim();
 return text||'Chưa xác định';
}

export function formatDraftQuizLevel(level){
 if(typeof level==='number'&&Number.isInteger(level)&&level>=0&&level<LEVEL_LABELS.length){
  return LEVEL_LABELS[level];
 }
 if(typeof level==='string'){
  const trimmed=level.trim();
  if(/^[0-3]$/.test(trimmed))return LEVEL_LABELS[Number(trimmed)];
  return trimmed;
 }
 return '';
}

// Trạng thái cô lập theo từng examId; mặc định luôn đóng (Mục lục là tab khởi đầu).
let studioTab=false;
let activeExamId=null;
let openArtifactId=null;
let openCardIndex=0;
let openCardFlipped=false;
let showDraftAnswers=false;
let useAiMode=false;
let requestSeq=0;
let viewerKeyController=null;

/** @type {Map<string, {loaded:boolean,loading:boolean,creatingKind:string,error:string,errorCode:string,lastKind:string,artifacts:Array<object>}>} */
const examStates=new Map();

function getExamState(examId){
 const key=String(examId||'');
 if(!examStates.has(key)){
  examStates.set(key,{loaded:false,loading:false,creatingKind:'',error:'',errorCode:'',lastKind:'',artifacts:[]});
 }
 return examStates.get(key);
}

export function resetStudioStateForTest(){
 studioTab=false;
 activeExamId=null;
 openArtifactId=null;
 openCardIndex=0;
 openCardFlipped=false;
 showDraftAnswers=false;
 useAiMode=false;
 requestSeq=0;
 examStates.clear();
}

export function isStudioTabActive(){return studioTab;}

export function setStudioTabActive(flag){studioTab=Boolean(flag);}

export function formatStudioKindLabel(kind){
 return KIND_META.get(String(kind||''))?.label||'Học liệu Studio';
}

export function formatStudioSourceCount(artifact){
 const list=Array.isArray(artifact?.sources)?artifact.sources:[];
 return list.length?`${list.length} nguồn`:'0 nguồn';
}

/** Chuẩn hóa danh sách nguồn đang chọn từ UI07 kèm nội dung/trang để gửi lên BE14 POST /api/exams/{examId}/studio. */
export function buildStudioSelectedSources(exam){
 const snap=selectedSourceSnapshot(exam);
 const docs=Array.isArray(exam?.docs)?exam.docs:[];
 const byId=new Map(docs.map(d=>[d.id,d]));
 return snap.map(item=>{
  const doc=byId.get(item.id);
  const pages=doc?documentPages(doc).filter(p=>String(p?.text||'').trim()).map(p=>({number:Number(p.number)||1,text:String(p.text||'').slice(0,4000)})):[];
  const text=doc?String(doc.text||pages.map(p=>p.text).join('\n\n')||'').slice(0,12000):'';
  return {
   id:item.id,
   sourceId:item.id,
   name:item.name,
   version:item.version,
   kind:item.kind,
   text,
   pages,
  };
 });
}

export function buildStudioCreatePayload(exam,kind,options={}){
 const kindId=KIND_META.has(kind)?kind:'study_guide';
 const selectedSources=buildStudioSelectedSources(exam);
 const payload={
  kind:kindId,
  selectedSources,
  sourceIds:selectedSources.map(s=>s.id),
  count:Number(options.count)||4,
  teacher:true,
  audience:'teacher',
  sourceSendConsent:Boolean(exam?.sourceSendConsent),
  useAi:Boolean(options.useAi),
  strictTeacherOnly:Boolean(exam?.strictTeacherOnly),
 };
 if(options.title&&String(options.title).trim()){
  payload.title=String(options.title).trim();
 }
 return payload;
}

export function studioEndpoint(examId,artifactId=''){
 const base=`/api/exams/${encodeURIComponent(String(examId||''))}/studio`;
 if(artifactId)return `${base}/${encodeURIComponent(String(artifactId))}?teacher=true&audience=teacher`;
 return `${base}?teacher=true&audience=teacher`;
}

export function renderStudioArtifactListHTML(artifacts,activeId=''){
 const list=Array.isArray(artifacts)?artifacts:[];
 if(!list.length){
  return '<div class="studio-empty" data-studio-empty><p>Đề này chưa có học liệu Studio nào.</p><small>Chọn 1 trong 3 loại ở trên để tạo từ các nguồn đã chọn mà không ảnh hưởng đề đang soạn.</small></div>';
 }
 return list.map(item=>{
  const id=String(item?.id||'');
  const kind=String(item?.kind||'study_guide');
  const title=String(item?.title||formatStudioKindLabel(kind));
  const kindLabel=formatStudioKindLabel(kind);
  const srcCountText=formatStudioSourceCount(item);
  const srcCount=(Array.isArray(item?.sources)?item.sources:[]).length;
  const active=id&&id===activeId;
  return `<article class="studio-item${active?' is-active':''}" data-studio-id="${escape(id)}" data-studio-kind="${escape(kind)}">
   <button type="button" class="studio-item-open" data-studio-open="${escape(id)}" aria-label="Mở ${escape(title)}">
    <span class="studio-item-title">${escape(title)}</span>
    <span class="studio-item-meta">
     <span class="studio-kind-badge" data-studio-kind-badge="${escape(kind)}">${escape(kindLabel)}</span>
     <span class="studio-source-count" data-studio-source-count="${srcCount}">${escape(srcCountText)}</span>
    </span>
   </button>
   <button type="button" class="studio-item-delete" data-studio-delete="${escape(id)}" aria-label="Xóa học liệu ${escape(title)}" title="Xóa học liệu">×</button>
  </article>`;
 }).join('');
}

function renderSourcesFootHTML(artifact){
 const sources=Array.isArray(artifact?.sources)?artifact.sources:[];
 if(!sources.length)return '<div class="studio-viewer-sources">Nguồn tham chiếu: nội dung đề hiện tại (0 nguồn ngoài)</div>';
 const chips=sources.map(s=>`<span class="studio-source-pill">${escape(s.name||s.sourceId||'Nguồn')}${s.version?` (v${escape(s.version)})`:''}</span>`).join('');
 return `<div class="studio-viewer-sources"><span>Nguồn tham chiếu (${sources.length}):</span> <div class="studio-source-pills">${chips}</div></div>`;
}

export function renderStudioViewerHTML(artifact,viewState={}){
 if(!artifact)return '';
 const kind=String(artifact.kind||'study_guide');
 const kindLabel=formatStudioKindLabel(kind);
 const title=String(artifact.title||kindLabel);
 let bodyHTML='';

 if(kind==='study_guide'){
  const sections=Array.isArray(artifact.sections)?artifact.sections:[];
  const content=String(artifact.content||'').trim();
  if(sections.length){
   bodyHTML=`<div class="studio-guide-sections" data-studio-study-guide>${sections.map((sec,idx)=>{
    const bullets=Array.isArray(sec.bullets)&&sec.bullets.length?`<ul>${sec.bullets.map(b=>`<li>${escape(b)}</li>`).join('')}</ul>`:'';
    const ref=sec.page?`<small class="studio-item-ref">Trang ${escape(sec.page)}</small>`:'';
    return `<section class="studio-guide-card"><h4>${idx+1}. ${escape(sec.heading||sec.title||'Trọng tâm')}</h4>${sec.summary?`<p>${escape(sec.summary)}</p>`:''}${bullets}${ref}</section>`;
   }).join('')}</div>`;
  }else{
   const paras=(content||'Chưa có nội dung đề cương.').split(/\n{2,}/).map(p=>`<p>${escape(p)}</p>`).join('');
   bodyHTML=`<div class="studio-guide-sections" data-studio-study-guide><section class="studio-guide-card">${paras}</section></div>`;
  }
 }else if(kind==='flashcards'){
  const items=Array.isArray(artifact.items)?artifact.items:[];
  if(!items.length){
   bodyHTML='<div class="studio-empty">Bộ thẻ hỏi–đáp chưa có thẻ nào.</div>';
  }else{
   const idx=Math.max(0,Math.min(Number(viewState.cardIndex)||0,items.length-1));
   const flipped=Boolean(viewState.flipped);
   const card=items[idx];
   const ref=card.page?`<span class="studio-item-ref">Trang ${escape(card.page)}</span>`:'';
   bodyHTML=`<div class="studio-flashcards" data-studio-flashcards data-card-index="${idx}" data-card-total="${items.length}">
    <div class="studio-flashcard-head">
     <span>Thẻ <b>${idx+1}</b> / ${items.length}</span>
     ${ref}
    </div>
    <button type="button" class="studio-flashcard-stage${flipped?' is-flipped':''}" data-studio-flashcard data-flipped="${flipped}" aria-pressed="${flipped}" aria-label="${flipped?'Đang xem mặt sau, bấm để lật về mặt trước':'Đang xem mặt trước, bấm để lật xem đáp án'}">
     <span class="studio-flashcard-side">${flipped?'MẶT SAU · GỢI Ý / ĐÁP ÁN':'MẶT TRƯỚC · CÂU HỎI'}</span>
     <span class="studio-flashcard-text">${escape(flipped?(card.back||'Chưa có nội dung mặt sau.'):(card.front||'Chưa có câu hỏi.'))}</span>
     <span class="studio-flashcard-hint">Bấm vào thẻ hoặc nút Lật thẻ để xem mặt còn lại</span>
    </button>
    <div class="studio-flashcard-nav">
     <button type="button" data-studio-prev ${idx<=0?'disabled':''}>← Thẻ trước</button>
     <button type="button" class="primary" data-studio-flip aria-pressed="${flipped}">${flipped?'Lật về câu hỏi':'Lật thẻ xem đáp án'}</button>
     <button type="button" data-studio-next ${idx>=items.length-1?'disabled':''}>Thẻ sau →</button>
    </div>
   </div>`;
  }
 }else if(kind==='draft_quiz'){
  const questions=Array.isArray(artifact.questions)?artifact.questions:[];
  const showAnswers=Boolean(viewState.showAnswers);
  const cards=questions.length?questions.map((q,idx)=>{
   const opts=Array.isArray(q.options)?q.options:[];
   const optHTML=opts.length?`<ol class="studio-draft-options">${opts.map((opt,oi)=>`<li><b>${OPTION_LETTERS[oi]||oi+1}.</b> ${escape(opt)}</li>`).join('')}</ol>`:'';
   const ansLabel=formatDraftQuizAnswer(q.answer);
   const ansHTML=showAnswers?`<div class="studio-draft-answer" data-studio-draft-answer><b>Đáp án gợi ý:</b> ${escape(ansLabel)}${q.explanation?`<p>${escape(q.explanation)}</p>`:''}</div>`:'';
   const levelLabel=formatDraftQuizLevel(q.level);
   const meta=[levelLabel,q.topic,q.page?`Trang ${q.page}`:''].filter(Boolean).join(' · ');
   return `<article class="studio-draft-q" data-studio-draft-q="${idx}">
    <div class="studio-draft-q-head"><b>Câu ${idx+1}</b>${meta?`<small>${escape(meta)}</small>`:''}</div>
    <p class="studio-draft-stem">${escape(q.stem||q.prompt||'')}</p>
    ${optHTML}
    ${ansHTML}
   </article>`;
  }).join(''):'<div class="studio-empty">Bài trắc nghiệm nháp chưa có câu hỏi nào.</div>';
  bodyHTML=`<div class="studio-draft-quiz" data-studio-draft-quiz>
   <div class="studio-draft-notice" role="note" data-studio-draft-notice>Bản xem trước nháp — chỉ xem tham khảo, không ghi đè câu hỏi trong đề đang soạn.</div>
   <div class="studio-draft-toolbar">
    <span>${questions.length} câu hỏi nháp</span>
    <button type="button" class="tiny-btn" data-studio-toggle-answers aria-pressed="${showAnswers}">${showAnswers?'Ẩn đáp án gợi ý':'Xem đáp án gợi ý'}</button>
   </div>
   <div class="studio-draft-list">${cards}</div>
  </div>`;
 }

 return `<header class="studio-viewer-head">
  <div class="studio-viewer-title-wrap">
   <span class="studio-kind-badge" data-studio-kind-badge="${escape(kind)}">${escape(kindLabel)}</span>
   <h3 class="studio-viewer-title">${escape(title)}</h3>
  </div>
  <button type="button" class="studio-viewer-close" data-studio-viewer-close aria-label="Đóng cửa sổ Studio">×</button>
 </header>
 <div class="studio-viewer-body">${bodyHTML}</div>
 <footer class="studio-viewer-foot">${renderSourcesFootHTML(artifact)}</footer>`;
}

async function parseErrorResponse(res,fallback){
 let data=null;
 try{data=await res.json();}catch{}
 const detail=data?.detail;
 const code=String(detail?.code||data?.code||'');
 const message=String(detail?.message||detail?.error||data?.error||data?.message||(typeof detail==='string'?detail:'')||fallback);
 return {code,message};
}

export function closeStudioViewer(){
 viewerKeyController?.abort();
 viewerKeyController=null;
 openArtifactId=null;
 openCardIndex=0;
 openCardFlipped=false;
 showDraftAnswers=false;
 if(typeof document!=='undefined')document.querySelector('.studio-viewer')?.remove();
}

function renderViewer(c,examId){
 if(typeof document==='undefined')return;
 document.querySelector('.studio-viewer')?.remove();
 viewerKeyController?.abort();
 viewerKeyController=null;
 if(!openArtifactId)return;
 const state=getExamState(examId);
 const artifact=state.artifacts.find(a=>a.id===openArtifactId);
 if(!artifact){openArtifactId=null;return;}

 const shell=document.createElement('aside');
 shell.className='studio-viewer';
 shell.dataset.examId=examId;
 shell.dataset.artifactId=artifact.id;
 shell.dataset.artifactKind=artifact.kind||'study_guide';
 shell.setAttribute('role','dialog');
 shell.setAttribute('aria-label',`Studio: ${artifact.title||formatStudioKindLabel(artifact.kind)}`);
 shell.innerHTML=renderStudioViewerHTML(artifact,{
  cardIndex:openCardIndex,
  flipped:openCardFlipped,
  showAnswers:showDraftAnswers,
 });
 (document.querySelector('.workspace')||document.body).append(shell);

 const closeAndSync=()=>{
  closeStudioViewer();
  refreshPanelDom(c);
 };
 shell.querySelector('[data-studio-viewer-close]')?.addEventListener('click',closeAndSync);
 shell.querySelector('[data-studio-flashcard]')?.addEventListener('click',()=>{
  openCardFlipped=!openCardFlipped;
  renderViewer(c,examId);
  document.querySelector('.studio-viewer [data-studio-flashcard]')?.focus({preventScroll:true});
 });
 shell.querySelector('[data-studio-flip]')?.addEventListener('click',()=>{
  openCardFlipped=!openCardFlipped;
  renderViewer(c,examId);
  document.querySelector('.studio-viewer [data-studio-flip]')?.focus({preventScroll:true});
 });
 shell.querySelector('[data-studio-prev]')?.addEventListener('click',()=>{
  if(openCardIndex>0){openCardIndex-=1;openCardFlipped=false;renderViewer(c,examId);}
 });
 shell.querySelector('[data-studio-next]')?.addEventListener('click',()=>{
  const max=(Array.isArray(artifact.items)?artifact.items.length:1)-1;
  if(openCardIndex<max){openCardIndex+=1;openCardFlipped=false;renderViewer(c,examId);}
 });
 shell.querySelector('[data-studio-toggle-answers]')?.addEventListener('click',()=>{
  showDraftAnswers=!showDraftAnswers;
  renderViewer(c,examId);
 });

 viewerKeyController=new AbortController();
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
   event.preventDefault();
   event.stopPropagation();
   closeAndSync();
  }
 },{signal:viewerKeyController.signal});
}

async function fetchStudioArtifacts(c,examId,{force=false}={}){
 const state=getExamState(examId);
 if(state.loading)return;
 if(state.loaded&&!force)return;
 const token=++requestSeq;
 state.loading=true;
 state.error='';
 state.errorCode='';
 refreshPanelDom(c);
 try{
  const res=await fetch(studioEndpoint(examId),{headers:{...workspaceHeaders()}});
  if(!res.ok){
   const err=await parseErrorResponse(res,`Không tải được danh sách Studio (mã ${res.status}).`);
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  const data=await res.json();
  if(c.exam?.()?.id!==examId||token!==requestSeq)return;
  state.artifacts=Array.isArray(data?.artifacts)?data.artifacts:[];
  state.loaded=true;
  state.error='';
  state.errorCode='';
 }catch(error){
  if(c.exam?.()?.id!==examId)return;
  state.error=String(error?.message||'Không tải được danh sách Studio.');
  state.errorCode=String(error?.code||'');
 }finally{
  state.loading=false;
  if(c.exam?.()?.id===examId)refreshPanelDom(c);
 }
}

async function createStudioArtifact(c,kind){
 const exam=c.exam?.();
 if(!exam)return;
 const examId=exam.id;
 const state=getExamState(examId);
 if(state.creatingKind)return;
 const token=++requestSeq;
 state.creatingKind=kind;
 state.lastKind=kind;
 state.error='';
 state.errorCode='';
 refreshPanelDom(c);
 try{
  const payload=buildStudioCreatePayload(exam,kind,{useAi:useAiMode});
  const res=await fetch(`/api/exams/${encodeURIComponent(examId)}/studio`,{
   method:'POST',
   headers:{'Content-Type':'application/json',...workspaceHeaders()},
   body:JSON.stringify(payload),
  });
  if(!res.ok){
   const err=await parseErrorResponse(res,`Không tạo được ${formatStudioKindLabel(kind)} (mã ${res.status}).`);
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  const artifact=await res.json();
  if(!artifact||!artifact.id){
   throw new Error('Máy chủ trả về học liệu không hợp lệ.');
  }
  if(c.exam?.()?.id!==examId||token!==requestSeq)return;
  state.artifacts=[artifact,...state.artifacts.filter(a=>a.id!==artifact.id)];
  state.loaded=true;
  state.error='';
  state.errorCode='';
  openArtifactId=artifact.id;
  openCardIndex=0;
  openCardFlipped=false;
  showDraftAnswers=false;
  c.toast?.(`Đã tạo ${formatStudioKindLabel(artifact.kind)}.`);
  renderViewer(c,examId);
 }catch(error){
  if(c.exam?.()?.id!==examId)return;
  state.error=String(error?.message||`Không tạo được ${formatStudioKindLabel(kind)}.`);
  state.errorCode=String(error?.code||'');
 }finally{
  state.creatingKind='';
  if(c.exam?.()?.id===examId)refreshPanelDom(c);
 }
}

async function deleteStudioArtifact(c,artifactId){
 const exam=c.exam?.();
 if(!exam||!artifactId)return;
 const examId=exam.id;
 const state=getExamState(examId);
 try{
  const res=await fetch(studioEndpoint(examId,artifactId),{
   method:'DELETE',
   headers:{...workspaceHeaders()},
  });
  if(!res.ok){
   const err=await parseErrorResponse(res,`Không xóa được học liệu Studio (mã ${res.status}).`);
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  if(c.exam?.()?.id!==examId)return;
  state.artifacts=state.artifacts.filter(a=>a.id!==artifactId);
  if(openArtifactId===artifactId)closeStudioViewer();
  c.toast?.('Đã xóa học liệu Studio.');
  refreshPanelDom(c);
 }catch(error){
  if(c.exam?.()?.id!==examId)return;
  state.error=String(error?.message||'Không xóa được học liệu Studio.');
  state.errorCode=String(error?.code||'');
  refreshPanelDom(c);
 }
}

function refreshPanelDom(c){
 if(typeof document==='undefined')return;
 const exam=c.exam?.();
 if(!exam)return;
 const panel=document.querySelector('.sidebar .studio-panel');
 const tabBtn=document.querySelector('.sidebar .tabs [data-studio-tab]');
 const state=getExamState(exam.id);
 const count=state.artifacts.length;
 if(tabBtn){
  const badge=tabBtn.querySelector('[data-studio-tab-count]');
  if(badge)badge.textContent=String(count);
  tabBtn.setAttribute('aria-label',`Studio của đề, hiện có ${count} học liệu`);
 }
 if(!panel)return;
 const selected=selectedSourceSnapshot(exam);
 const busy=Boolean(state.loading||state.creatingKind);
 const statusHTML=state.creatingKind
  ?`<div class="studio-status" role="status" aria-live="polite" data-studio-loading>Đang tạo ${escape(formatStudioKindLabel(state.creatingKind))}…</div>`
  :(state.loading?'<div class="studio-status" role="status" aria-live="polite" data-studio-loading>Đang tải học liệu Studio…</div>':'');
 const errorHTML=state.error
  ?`<div class="studio-error" role="alert" data-studio-error data-error-code="${escape(state.errorCode)}">
   <p>${escape(state.error)}</p>
   <div class="studio-error-actions">
    ${state.errorCode==='source_consent_required'?'<button type="button" class="tiny-btn primary" data-studio-grant-retry>Cấp quyền gửi nguồn &amp; thử lại</button>':''}
    <button type="button" class="tiny-btn" data-studio-retry>Thử lại</button>
   </div>
  </div>`
  :'';

 panel.dataset.examId=exam.id;
 panel.innerHTML=`<div class="studio-source-bar" data-studio-source-bar data-selected-count="${selected.length}">
  <span>${selected.length?`Đang bám <b>${selected.length}</b> nguồn đã chọn`:'Chưa chọn nguồn (dùng nội dung đề)'}</span>
  <button type="button" class="tiny-btn notebook-choose-btn" data-studio-choose-sources>Chọn nguồn</button>
 </div>
 <div class="studio-create-grid" role="group" aria-label="Tạo học liệu Studio">
  ${STUDIO_KINDS.map(k=>`<button type="button" class="studio-create-btn" data-studio-create="${k.id}" ${busy?'disabled':''} title="${escape(k.desc)}">
   <b>＋ ${escape(k.label)}</b>
   <small>${escape(k.desc)}</small>
  </button>`).join('')}
 </div>
 <label class="studio-ai-toggle"><input type="checkbox" data-studio-use-ai ${useAiMode?'checked':''} ${busy?'disabled':''}> <span>Dùng AI mở rộng (cần cấp quyền gửi nguồn)</span></label>
 ${statusHTML}
 ${errorHTML}
 <div class="studio-list-head"><span>Học liệu đã tạo (${count})</span><button type="button" class="tiny-btn" data-studio-refresh ${busy?'disabled':''} title="Tải lại danh sách">Tải lại</button></div>
 <div class="studio-list" data-studio-list>${renderStudioArtifactListHTML(state.artifacts,openArtifactId||'')}</div>`;

 panel.querySelector('[data-studio-choose-sources]')?.addEventListener('click',()=>{
  studioTab=false;
  closeStudioViewer();
  c.onChooseSources?.();
 });
 panel.querySelectorAll('[data-studio-create]').forEach(btn=>{
  btn.addEventListener('click',()=>createStudioArtifact(c,btn.dataset.studioCreate));
 });
 panel.querySelector('[data-studio-use-ai]')?.addEventListener('change',event=>{
  useAiMode=Boolean(event.target.checked);
 });
 panel.querySelector('[data-studio-refresh]')?.addEventListener('click',()=>fetchStudioArtifacts(c,exam.id,{force:true}));
 panel.querySelector('[data-studio-retry]')?.addEventListener('click',()=>{
  if(state.lastKind)createStudioArtifact(c,state.lastKind);
  else fetchStudioArtifacts(c,exam.id,{force:true});
 });
 panel.querySelector('[data-studio-grant-retry]')?.addEventListener('click',()=>{
  c.change?.('Cấp quyền gửi tài liệu nguồn',ex=>{ex.sourceSendConsent=true;},{renderPage:false});
  const targetKind=state.lastKind||'study_guide';
  createStudioArtifact(c,targetKind);
 });
 panel.querySelectorAll('[data-studio-open]').forEach(btn=>{
  btn.addEventListener('click',()=>{
   openArtifactId=btn.dataset.studioOpen;
   openCardIndex=0;
   openCardFlipped=false;
   showDraftAnswers=false;
   renderViewer(c,exam.id);
   refreshPanelDom(c);
  });
 });
 panel.querySelectorAll('[data-studio-delete]').forEach(btn=>{
  btn.addEventListener('click',()=>deleteStudioArtifact(c,btn.dataset.studioDelete));
 });
}

export function mountStudioPanel(c,{onActivateStudio,onChooseSources}={}){
 if(typeof document==='undefined')return null;
 const side=document.querySelector('.sidebar'),tabs=side?.querySelector('.tabs'),content=side?.querySelector('.side-content');
 if(!tabs||!content)return null;
 side.querySelector('.studio-panel')?.remove();
 tabs.querySelector('[data-studio-tab]')?.remove();

 const exam=c.exam?.();
 if(!exam)return null;
 if(activeExamId!==exam.id){
  closeStudioViewer();
  activeExamId=exam.id;
 }

 const state=getExamState(exam.id);
 const tabBtn=document.createElement('button');
 tabBtn.type='button';
 tabBtn.dataset.studioTab='';
 tabBtn.innerHTML=`Studio <span class="notebook-tab-count" data-studio-tab-count>${state.artifacts.length}</span>`;
 tabBtn.setAttribute('aria-label',`Studio của đề, hiện có ${state.artifacts.length} học liệu`);
 tabs.append(tabBtn);

 const panel=document.createElement('section');
 panel.className='studio-panel';
 panel.setAttribute('aria-label','Studio của đề');
 panel.dataset.examId=exam.id;
 panel.hidden=!studioTab;
 content.before(panel);

 const ctx={...c,onChooseSources};
 const sync=()=>{
  panel.hidden=!studioTab;
  tabBtn.classList.toggle('active',studioTab);
  tabBtn.setAttribute('aria-pressed',String(studioTab));
  if(studioTab){
   content.hidden=true;
   const notebookPanel=side.querySelector('.notebook-sources');
   if(notebookPanel)notebookPanel.hidden=true;
   const notebookTab=tabs.querySelector('[data-notebook-tab]');
   if(notebookTab){notebookTab.classList.remove('active');notebookTab.setAttribute('aria-pressed','false');}
   tabs.querySelectorAll('[data-action="tab"]').forEach(n=>n.classList.remove('active'));
  }
 };

 tabBtn.onclick=()=>{
  studioTab=true;
  onActivateStudio?.();
  sync();
  refreshPanelDom(ctx);
  fetchStudioArtifacts(ctx,exam.id);
 };

 sync();
 refreshPanelDom(ctx);
 if(studioTab&&!state.loaded&&!state.loading){
  fetchStudioArtifacts(ctx,exam.id);
 }
 if(openArtifactId&&studioTab){
  renderViewer(ctx,exam.id);
 }
 return {panel,tabBtn,sync};
}

export function openStudioTab(c){
 studioTab=true;
 const workspace=document.querySelector('.workspace'),sidebar=document.querySelector('.sidebar');
 const collapsed=workspace?.classList.contains('outline-collapsed')||(typeof innerWidth==='number'&&innerWidth<=1270&&!sidebar?.classList.contains('open'));
 if(collapsed)c.act?.('toggle-left');
 const tabBtn=sidebar?.querySelector('.tabs [data-studio-tab]');
 tabBtn?.click();
}
