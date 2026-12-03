import {createNoteEditor} from './note-editor.js';
import {documentPages} from './assistant-sources.js';
import {classifySourceOrigin} from './citation-context.js';
import {citationItemFromEvidence} from './citation-popover.js';
import {mountStudioPanel,isStudioTabActive,setStudioTabActive,closeStudioViewer} from './studio-panel.js';

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Mặc định vào bàn soạn vẫn mở Mục lục; chỉ sang tab Nguồn khi giáo viên bấm tab hoặc "Chọn nguồn".
let sourceTab=false,noteId=null,noteExam=null,noteEditor=null,noteSaveTimer=0,pendingFocus='';
let menuController=null,stampController=null,chatObserver=null;

const SUPPLEMENTARY_ORIGINS=new Set(['community','teacher_exam','matrix_template','yccd_index','note_export','web','youtube']);

export function isReadableSource(doc){
 if(!doc)return false;
 if(doc.notebookNote)return Boolean(String(doc.text||'').trim());
 return documentPages(doc).some(page=>String(page?.text||'').trim());
}

/** Nguồn chính = tệp/SGK/học liệu giáo viên nạp; nguồn bổ sung = đề cộng đồng, đề tham khảo, ma trận, ghi chú, link web. */
export function sourceGroupOf(doc){
 const supplementary=Boolean(
  doc?.notebookNote||doc?.communityToken||doc?.sourceExamId||
  SUPPLEMENTARY_ORIGINS.has(doc?.sourceOrigin)||doc?.catalogKind==='yccd'||
  ['youtube','web','link'].includes(doc?.sourceType)
 );
 return supplementary?'supplementary':'primary';
}

export function selectedSourceSnapshot(exam){
 const ids=new Set(Array.isArray(exam?.assistantSources)?exam.assistantSources:[]);
 return (Array.isArray(exam?.docs)?exam.docs:[]).filter(doc=>ids.has(doc.id)&&isReadableSource(doc)).map(doc=>({
  id:doc.id,
  name:String(doc.name||'Nguồn'),
  version:Number(doc.version)||1,
  kind:doc.notebookNote?'note':String(doc.kind||'text'),
  group:sourceGroupOf(doc),
  channel:classifySourceOrigin(doc,null,'').channel,
 }));
}

export function countSelectedSources(exam){return selectedSourceSnapshot(exam).length;}

/** Phân giải mốc [1], [2] trong lượt trả lời chat về đúng tài liệu/trang/đoạn/phiên bản (ưu tiên m.citations rồi snapshot nguồn của lượt hỏi trước đó). */
export function resolveChatCitationEntry(exam,message,markerNumber,chatIndex=-1){
 const n=Number(markerNumber);
 if(!exam||!Number.isInteger(n)||n<1)return null;
 const docs=Array.isArray(exam.docs)?exam.docs:[];
 const citations=Array.isArray(message?.citations)?message.citations:[];
 const direct=citations.find(item=>Number(item?.index)===n)||citations[n-1]||null;
 if(direct){
  const sourceId=String(direct.sourceId??direct.docId??direct.id??'');
  const doc=docs.find(d=>d.id===sourceId)||null;
  const page=Number(direct.page??direct.locator?.index)||1;
  const sourceVersion=Number(direct.sourceVersion??direct.version??doc?.version)||1;
  const location=String(direct.section||direct.location||'').trim();
  const quote=String(direct.excerpt||direct.quote||'').trim()||String(documentPages(doc||{text:''}).find(p=>p.number===page)?.text||'').trim().slice(0,220);
  const item=citationItemFromEvidence(exam,{sourceId,sourceVersion,locator:{kind:'page',index:page},location,quote},{index:n-1});
  return {marker:n,item,sourceId,sourceVersion,page,location,quote};
 }
 // Nếu chưa có mảng citations có cấu trúc, lấy snapshot nguồn gắn với lượt hỏi trước đó hoặc nguồn đang chọn
 const chatList=Array.isArray(exam.chat)?exam.chat:[];
 let turnSources=Array.isArray(message?.sources)&&message.sources.length?message.sources:null;
 if(!turnSources&&chatIndex>0){
  for(let i=chatIndex-1;i>=0;i--){
   if(chatList[i]?.role==='user'&&Array.isArray(chatList[i].sources)&&chatList[i].sources.length){
    turnSources=chatList[i].sources;
    break;
   }
  }
 }
 const pool=turnSources||selectedSourceSnapshot(exam);
 const ref=pool[n-1]||null;
 const doc=ref?docs.find(d=>d.id===ref.id)||null:docs[n-1]||null;
 if(!ref&&!doc)return null;
 const sourceId=String(ref?.id||doc?.id||'');
 const sourceVersion=Number(ref?.version||doc?.version)||1;
 const page=1;
 const quote=doc?String(documentPages(doc).find(p=>p.number===page)?.text||doc.text||'').trim().slice(0,220):'';
 const item=citationItemFromEvidence(exam,{sourceId,sourceVersion,locator:{kind:'page',index:page},location:doc?.name||ref?.name||'',quote},{index:n-1});
 return {marker:n,item,sourceId,sourceVersion,page,location:doc?.name||ref?.name||'',quote};
}

function buildMarkerButtonHTML(resolved,chatIndex){
 const {marker,item,sourceId,sourceVersion,page,location,quote}=resolved;
 return `<button type="button" class="chat-citation-marker" data-action="chat-citation-jump" data-chat-index="${chatIndex}" data-marker="${marker}" data-doc="${escape(sourceId)}" data-page="${page}" data-version="${sourceVersion}" data-location="${escape(location)}" data-quote="${escape(String(quote||'').slice(0,320))}" aria-haspopup="dialog" aria-expanded="false" aria-label="Mở trích dẫn [${marker}]: ${escape(item.title)}" title="${escape(item.statusLabel+' · '+item.title+' · Bản v'+sourceVersion)}">[${marker}]</button>`;
}

/** Biến các mốc [1], [2] trong câu trả lời trợ lý thành nút bấm mở thẳng UI05 citation-popover.js. */
export function enhanceAssistantChatCitations(exam,root=typeof document!=='undefined'?document.querySelector('.assistant-body'):null){
 if(!exam||!root||typeof document==='undefined')return 0;
 const chatList=Array.isArray(exam.chat)?exam.chat:[];
 const visibleChat=chatList.map((m,idx)=>({m,idx})).filter(({m,idx})=>!(idx===0&&m.role==='assistant'&&/^(Đây là ví dụ Toán|Thầy cô đang mở ví dụ|Đề mới đã áp dụng|Đề mẫu Workshop)/.test(String(m.text||''))));
 const nodes=[...root.querySelectorAll('.assistant-message:not(.is-consent):not(.streaming-reply)')];
 let decorated=0;
 nodes.forEach((msgEl,domIdx)=>{
  if(msgEl.dataset.ui07Decorated==='1')return;
  const entry=visibleChat[domIdx];
  const m=entry?.m;
  const chatIdx=entry?.idx??domIdx;
  msgEl.dataset.ui07Decorated='1';
  if(!m)return;
  if(m.role==='user'){
   if(Array.isArray(m.sources)&&m.sources.length&&!msgEl.querySelector('.chat-turn-sources')){
    const names=m.sources.map(s=>`${s.name} (v${s.version||1})`).join(', ');
    const wrap=msgEl.querySelector(':scope > div')||msgEl;
    wrap.insertAdjacentHTML('beforeend',`<div class="chat-turn-sources" data-turn-sources-count="${m.sources.length}">Nguồn lượt này (${m.sources.length}): ${escape(names)}</div>`);
   }
   return;
  }
  const contentHost=msgEl.querySelector(':scope > div')||msgEl;
  const walker=document.createTreeWalker(contentHost,NodeFilter.SHOW_TEXT);
  const textNodes=[];
  let node;
  while((node=walker.nextNode())){
   if(!/\[\d{1,2}\]/.test(node.nodeValue||''))continue;
   const parent=node.parentElement;
   if(!parent||parent.closest('button,a,code,pre,.katex,.chat-msg-tools'))continue;
   textNodes.push(node);
  }
  const placedMarkers=new Set();
  for(const textNode of textNodes){
   const raw=textNode.nodeValue||'';
   const frag=document.createDocumentFragment();
   let last=0,matchedAny=false;
   for(const match of raw.matchAll(/\[(\d{1,2})\]/g)){
    const num=Number(match[1]);
    const resolved=resolveChatCitationEntry(exam,m,num,chatIdx);
    if(!resolved)continue;
    matchedAny=true;
    placedMarkers.add(num);
    if(match.index>last)frag.append(document.createTextNode(raw.slice(last,match.index)));
    const span=document.createElement('span');
    span.innerHTML=buildMarkerButtonHTML(resolved,chatIdx);
    if(span.firstElementChild)frag.append(span.firstElementChild);
    last=match.index+match[0].length;
    decorated++;
   }
   if(matchedAny){
    if(last<raw.length)frag.append(document.createTextNode(raw.slice(last)));
    textNode.replaceWith(frag);
   }
  }
  if(Array.isArray(m.citations)&&m.citations.length){
   const extra=m.citations.map((cit,i)=>Number(cit?.index)||i+1).filter(n=>!placedMarkers.has(n)).map(n=>resolveChatCitationEntry(exam,m,n,chatIdx)).filter(Boolean);
   if(extra.length){
    const bar=document.createElement('div');
    bar.className='chat-turn-sources';
    bar.innerHTML=`Nguồn trích dẫn: ${extra.map(r=>buildMarkerButtonHTML(r,chatIdx)).join(' ')}`;
    contentHost.append(bar);
    decorated+=extra.length;
   }
  }
 });
 return decorated;
}

function observeAssistantChatCitations(c){
 chatObserver?.disconnect?.();
 chatObserver=null;
 const body=document.querySelector('.assistant-body');
 if(!body)return;
 enhanceAssistantChatCitations(c.exam(),body);
 if(typeof MutationObserver==='function'){
  chatObserver=new MutationObserver(()=>{
   const cur=c.exam?.();
   if(cur&&body.isConnected)enhanceAssistantChatCitations(cur,body);
  });
  chatObserver.observe(body,{childList:true,subtree:false});
 }
}

export function chatSourceCounterHTML(exam,actionButton){
 const snapshot=selectedSourceSnapshot(exam);
 const count=snapshot.length;
 const fullNames=snapshot.map(item=>`${item.name} (v${item.version})`).join(', ');
 const label=count
  ?`Đang dùng <b data-notebook-chat-number>${count}</b> nguồn cho lượt hỏi`
  :'Chưa chọn nguồn nào cho lượt hỏi';
 return `<div class="notebook-chat-count" role="status" aria-live="polite" data-notebook-chat-count data-count="${count}" data-exam-id="${escape(exam?.id||'')}" title="${escape(fullNames||label)}"><span class="notebook-chat-label">${label}</span>${actionButton('notebook-choose-source',count?'Đổi nguồn':'Chọn nguồn','class="tiny-btn notebook-choose-btn"')}</div>`;
}

function noteToolbarIcon(id,label,c){
 if(id==='undo'||id==='redo')return c.icon(id);
 if(id==='bold')return '<b>B</b>';
 if(id==='italic')return '<i>I</i>';
 const paths={
  bulletList:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  orderedList:'M10 6h11M10 12h11M10 18h11M3 3h1v5M3 8h3M3 12c0-2 3-2 3 0 0 1-3 2-3 4h3M3 19h2l-1 1c3 0 2 3-1 2',
  codeBlock:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 8l-4 4 4 4M15 8l4 4-4 4',
 };
 return paths[id]?`<svg class="note-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id]}"/></svg>`:label;
}

function newId(prefix){return globalThis.crypto?.randomUUID?.()||`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;}

function rowHTML(doc,selected){
 const readable=isReadableSource(doc);
 const origin=classifySourceOrigin(doc,null,'');
 const icon=doc.notebookNote?'▤':doc.sourceType==='youtube'?'▷':'▧';
 const open=doc.notebookNote
  ?`<button type="button" class="notebook-source-open" data-note-open data-doc="${escape(doc.id)}" title="${escape(doc.name)}"><span aria-hidden="true">${icon}</span> <span class="notebook-source-name">${escape(doc.name)}</span></button>`
  :`<button type="button" class="notebook-source-open" data-action="source" data-doc="${escape(doc.id)}" title="Mở xem nguồn: ${escape(doc.name)}"><span aria-hidden="true">${icon}</span> <span class="notebook-source-name">${escape(doc.name)}</span></button>`;
 const hint=readable?'':(doc.notebookNote?' (ghi chú trống nên chưa dùng làm nguồn được)':' (chưa có chữ để dùng làm nguồn)');
 return `<div class="notebook-source-row" data-source-row="${escape(doc.id)}" data-source-version="${Number(doc.version)||1}">
  <div class="notebook-source-top">
   <input type="checkbox" data-note-source="${escape(doc.id)}" aria-label="Dùng làm nguồn cho trợ lý: ${escape(doc.name)}${escape(hint)}" ${selected.has(doc.id)&&readable?'checked':''} ${readable?'':'disabled'}>
   ${open}
  </div>
  <div class="notebook-source-meta">
   <span class="notebook-source-badge" data-channel="${escape(origin.channel)}">${escape(origin.label)}</span>
   <span class="notebook-row-tools">
    <button type="button" class="notebook-row-tool" data-source-rename="${escape(doc.id)}" aria-label="Đổi tên: ${escape(doc.name)}" title="Đổi tên">✎</button>
    <button type="button" class="notebook-row-tool is-danger" data-source-delete="${escape(doc.id)}" aria-label="Xóa nguồn: ${escape(doc.name)}" title="Xóa nguồn khỏi đề">×</button>
   </span>
  </div>
 </div>`;
}

function groupHTML(kind,title,docs,selected){
 if(!docs.length)return '';
 const picked=docs.filter(doc=>selected.has(doc.id)&&isReadableSource(doc)).length;
 return `<section class="notebook-group" data-source-group-kind="${kind}" aria-label="${title}"><h4 class="notebook-group-title">${title} <span class="notebook-group-count">${picked}/${docs.length}</span></h4>${docs.map(doc=>rowHTML(doc,selected)).join('')}</section>`;
}

function closeNote(){
 clearTimeout(noteSaveTimer);
 noteEditor?.destroy?.();
 noteEditor=null;
 document.querySelector('.notebook-note')?.remove();
}

/** Mở tab Nguồn ở cột trái (hiện lại cột trái nếu đang thu gọn). */
export function openNotebookSourceTab(c){
 sourceTab=true;
 setStudioTabActive(false);
 closeStudioViewer();
 const workspace=document.querySelector('.workspace'),sidebar=document.querySelector('.sidebar');
 const collapsed=workspace?.classList.contains('outline-collapsed')||(typeof innerWidth==='number'&&innerWidth<=1270&&!sidebar?.classList.contains('open'));
 if(collapsed)c.act?.('toggle-left');
 const tabs=sidebar?.querySelector('.tabs'),panel=sidebar?.querySelector('.notebook-sources'),content=sidebar?.querySelector('.side-content'),studioPanel=sidebar?.querySelector('.studio-panel');
 if(panel&&content){
  panel.hidden=false;content.hidden=true;
  if(studioPanel)studioPanel.hidden=true;
  const toggle=tabs?.querySelector('[data-notebook-tab]');
  toggle?.classList.add('active');toggle?.setAttribute('aria-pressed','true');
  const studioToggle=tabs?.querySelector('[data-studio-tab]');
  if(studioToggle){studioToggle.classList.remove('active');studioToggle.setAttribute('aria-pressed','false');}
  tabs?.querySelectorAll('[data-action="tab"]').forEach(n=>n.classList.remove('active'));
  (panel.querySelector('[data-note-source]:not(:disabled)')||panel.querySelector('button'))?.focus?.({preventScroll:true});
 }
}

/** Ghi ID + phiên bản các nguồn đang chọn vào từng lượt hỏi của giáo viên để lượt cũ giữ nguyên tham chiếu gốc. */
function watchChatTurns(c){
 stampController?.abort();
 stampController=new AbortController();
 document.addEventListener('submit',event=>{
  if(event.target?.id!=='chat-form')return;
  const exam=c.exam?.();
  const text=document.querySelector('#chat-input')?.value?.trim();
  if(!exam||!text)return;
  const examId=exam.id,snapshot=selectedSourceSnapshot(exam);
  let tries=0;
  const attempt=()=>{
   const current=c.exam?.();
   if(!current||current.id!==examId)return;
   for(let i=(current.chat||[]).length-1;i>=0;i--){
    const message=current.chat[i];
    if(message.role!=='user'||message.text!==text)continue;
    if(!Array.isArray(message.sources)){message.sources=snapshot;c.persist?.();}
    return;
   }
   if(++tries<8)setTimeout(attempt,tries<3?30:250);
  };
  setTimeout(attempt,0);
 },{capture:true,signal:stampController.signal});
}

export function mountNotebookPanel(c){
 const side=document.querySelector('.sidebar'),tabs=side?.querySelector('.tabs'),content=side?.querySelector('.side-content');
 if(!tabs||!content)return;
 side.querySelector('.notebook-sources')?.remove();
 tabs.querySelector('[data-notebook-tab]')?.remove();
 menuController?.abort();
 menuController=new AbortController();
 watchChatTurns(c);
 observeAssistantChatCitations(c);
 const e=c.exam();
 if(noteExam!==e.id){closeNote();noteId=null;noteExam=e.id;}
 const selected=new Set(Array.isArray(e.assistantSources)?e.assistantSources:[]);
 const docs=Array.isArray(e.docs)?e.docs:[];
 const eligible=docs.filter(isReadableSource);
 const usedCount=eligible.filter(doc=>selected.has(doc.id)).length;
 const primary=docs.filter(doc=>sourceGroupOf(doc)==='primary');
 const supplementary=docs.filter(doc=>sourceGroupOf(doc)==='supplementary');

 const toggle=document.createElement('button');
 toggle.type='button';toggle.dataset.notebookTab='';
 toggle.innerHTML=`Nguồn <span class="notebook-tab-count" data-notebook-tab-count>${usedCount}</span>`;
 toggle.setAttribute('aria-label',`Nguồn học liệu, đang dùng ${usedCount} nguồn`);
 tabs.append(toggle);

 const panel=document.createElement('section');
 panel.className='notebook-sources';
 panel.setAttribute('aria-label','Nguồn học liệu');
 panel.dataset.examId=e.id;
 content.before(panel);
 panel.innerHTML=`<div class="notebook-summary" role="status" aria-live="polite" data-notebook-count data-used="${usedCount}" data-total="${eligible.length}"><span>${usedCount?`Đang dùng <b>${usedCount}</b>/${eligible.length} nguồn`:'Chưa chọn nguồn nào'}</span>${usedCount?'':'<button type="button" class="tiny-btn notebook-choose-btn" data-action="lesson-sources">Chọn nguồn</button>'}</div>
 <div class="notebook-actions"><button type="button" data-action="import-doc">＋ Thêm nguồn</button><button type="button" data-note-new>＋ Tạo ghi chú</button></div>
 <div class="notebook-drop" tabindex="0" role="button" aria-label="Thêm hoặc thả tài liệu">Kéo và thả tài liệu vào đây<small>PDF, Word, PowerPoint, TXT, ảnh</small></div>
 <div class="notebook-source-tools"><button type="button" data-action="assistant-sources">Chọn trang &amp; tùy chọn</button><button type="button" data-note-select-all ${eligible.length&&usedCount<eligible.length?'':'disabled'}>Chọn tất cả</button><button type="button" data-note-clear-all ${usedCount?'':'disabled'}>Bỏ chọn</button></div>
 <div class="notebook-source-list">${docs.length?`${groupHTML('primary','Nguồn chính',primary,selected)}${groupHTML('supplementary','Nguồn bổ sung',supplementary,selected)}`:'<div class="notebook-empty" data-notebook-empty><p>Đề này chưa có nguồn nào.</p><div class="notebook-empty-actions"><button type="button" data-action="lesson-sources">Chọn bài SGK</button><button type="button" data-action="import-doc">Tải tài liệu</button></div></div>'}</div>`;

 const sync=()=>{
  panel.hidden=!sourceTab;
  content.hidden=sourceTab||isStudioTabActive();
  toggle.classList.toggle('active',sourceTab);
  toggle.setAttribute('aria-pressed',String(sourceTab));
  if(sourceTab)tabs.querySelectorAll('[data-action="tab"]').forEach(n=>n.classList.remove('active'));
 };
 const studioMount=mountStudioPanel(c,{
  onActivateStudio:()=>{sourceTab=false;sync();},
  onChooseSources:()=>openNotebookSourceTab(c),
 });
 toggle.onclick=()=>{sourceTab=true;setStudioTabActive(false);closeStudioViewer();studioMount?.sync();sync();};
 tabs.addEventListener('click',event=>{if(event.target.closest('[data-action="tab"]')){sourceTab=false;setStudioTabActive(false);closeStudioViewer();studioMount?.sync();sync();}},{signal:menuController.signal});

 const commit=(label,mutator,focusId='')=>{pendingFocus=focusId;c.change(label,mutator);};
 panel.querySelectorAll('[data-note-source]').forEach(input=>{
  input.onchange=()=>commit('Đổi nguồn học liệu',ex=>{
   const set=new Set(ex.assistantSources||[]);
   const id=input.dataset.noteSource;
   if(input.checked)set.add(id);else{set.delete(id);if(ex.assistantSourcePages)delete ex.assistantSourcePages[id];}
   ex.assistantSources=[...set];
   if(!ex.assistantSources.length)ex.sourceSendConsent=false;
  },`[data-note-source="${CSS.escape(input.dataset.noteSource)}"]`);
 });
 panel.querySelector('[data-note-select-all]').onclick=()=>commit('Chọn tất cả nguồn học liệu',ex=>{
  ex.assistantSources=ex.docs.filter(isReadableSource).map(doc=>doc.id);
 },'[data-note-clear-all]');
 panel.querySelector('[data-note-clear-all]').onclick=()=>commit('Bỏ chọn nguồn học liệu',ex=>{
  ex.assistantSources=[];ex.assistantSourcePages={};ex.sourceSendConsent=false;
 },'[data-note-select-all]');
 panel.querySelectorAll('[data-source-rename]').forEach(button=>button.onclick=()=>{
  const doc=c.exam().docs.find(d=>d.id===button.dataset.sourceRename);
  if(!doc)return;
  const name=prompt('Tên mới của nguồn',doc.name);
  if(!name?.trim())return;
  commit('Đổi tên nguồn',ex=>{const d=ex.docs.find(x=>x.id===doc.id);if(!d)return;d.name=name.trim().slice(0,300);d.updatedAt=Date.now();d.version=(d.version||1)+1;});
 });
 panel.querySelectorAll('[data-source-delete]').forEach(button=>button.onclick=()=>{
  const id=button.dataset.sourceDelete;
  if(!confirm('Xóa nguồn này khỏi đề? Nội dung câu hỏi đã soạn vẫn được giữ.'))return;
  if(noteId===id){noteId=null;closeNote();}
  commit('Xóa nguồn học liệu',ex=>{
   ex.docs=ex.docs.filter(d=>d.id!==id);
   ex.assistantSources=(ex.assistantSources||[]).filter(x=>x!==id);
   if(ex.assistantSourcePages)delete ex.assistantSourcePages[id];
   if(!ex.assistantSources.length)ex.sourceSendConsent=false;
  });
 });
 const drop=panel.querySelector('.notebook-drop');
 drop.onclick=()=>c.act('import-doc');
 drop.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();c.act('import-doc');}};
 panel.ondragover=event=>{event.preventDefault();drop.classList.add('drag-over');};
 panel.ondragleave=event=>{if(!panel.contains(event.relatedTarget))drop.classList.remove('drag-over');};
 panel.ondrop=async event=>{
  event.preventDefault();drop.classList.remove('drag-over');
  for(const file of [...event.dataTransfer.files]){
   try{await c.importDroppedFile(file);}catch(error){c.toast(error.message);}
  }
 };
 panel.querySelector('[data-note-new]').onclick=()=>{
  const id=newId('note');
  noteId=id;
  commit('Tạo ghi chú',ex=>{ex.docs.push({id,name:'Ghi chú mới',kind:'text',text:'',pages:[{number:1,text:''}],notebookNote:true,version:1,updatedAt:Date.now()});});
 };
 panel.querySelectorAll('[data-note-open]').forEach(button=>button.onclick=()=>{noteId=button.dataset.doc;openNote(c);});

 sync();
 if(noteId)openNote(c);
 if(pendingFocus){
  const target=panel.querySelector(pendingFocus);
  pendingFocus='';
  if(target&&!target.disabled)target.focus({preventScroll:true});
  else panel.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
 }
}

function openNote(c){
 closeNote();
 const e=c.exam(),doc=e.docs.find(d=>d.id===noteId);
 if(!doc)return;
 const shell=document.createElement('aside');
 shell.className='notebook-note';
 shell.setAttribute('aria-label','Soạn ghi chú');
 shell.innerHTML=`<header><b>Ghi chú</b><button type="button" data-note-close aria-label="Đóng ghi chú">×</button></header><div class="notebook-note-title-row"><input class="notebook-note-title" aria-label="Tên ghi chú" maxlength="300" value="${escape(doc.name)}"><span data-note-saving role="status" aria-live="polite"></span><button type="button" class="notebook-note-delete" data-note-delete aria-label="Xóa ghi chú" title="Xóa ghi chú"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button></div><div class="notebook-note-toolbar" role="toolbar" aria-label="Định dạng ghi chú">${[['undo','↶','Hoàn tác'],['redo','↷','Làm lại']].map(([id,label,title])=>`<button type="button" data-note-command="${id}" title="${title}" aria-label="${title}">${noteToolbarIcon(id,label,c)}</button>`).join('')}<select data-note-style aria-label="Kiểu ghi chú"><option value="paragraph">Bình thường</option>${[1,2,3,4,5,6].map(n=>`<option value="${n}">Tiêu đề ${n}</option>`).join('')}</select>${[['bold','B','In đậm'],['italic','<i>I</i>','In nghiêng'],['code','&lt;&gt;','Code trong dòng'],['codeBlock','▣','Khối code'],['bulletList','• ≡','Danh sách đầu dòng'],['orderedList','1. ≡','Danh sách đánh số'],['blockquote','❞','Trích dẫn'],['rule','—','Đường phân chia']].map(([id,label,title])=>`<button type="button" data-note-command="${id}" title="${title}" aria-label="${title}">${noteToolbarIcon(id,label,c)}</button>`).join('')}</div><div class="notebook-note-body"></div><footer><span data-note-saved>Ghi chú có nội dung có thể được chọn làm nguồn.</span></footer>`;
 document.querySelector('.workspace').append(shell);
 const title=shell.querySelector('.notebook-note-title'),body=shell.querySelector('.notebook-note-body'),status=shell.querySelector('[data-note-saving]');
 let saveVersion=0;
 const save=()=>{
  const token=++saveVersion;
  status.textContent='Đang lưu…';
  clearTimeout(noteSaveTimer);
  noteSaveTimer=setTimeout(()=>{
   if(!noteEditor||token!==saveVersion)return;
   c.change('Sửa ghi chú',ex=>{
    const d=ex.docs.find(x=>x.id===doc.id);
    if(!d)return;
    d.name=title.value.trim()||'Ghi chú mới';
    d.text=noteEditor.getText();
    d.noteDoc=noteEditor.getJSON();
    d.pages=[{number:1,text:d.text}];
    d.updatedAt=Date.now();
    d.version=(d.version||1)+1;
   },{renderPage:false});
   c.persist().then(()=>{if(token===saveVersion&&shell.isConnected)status.textContent='Đã lưu ✓';}).catch(()=>{if(token===saveVersion)status.textContent='Lưu chưa thành công';});
  },350);
 };
 noteEditor=createNoteEditor(body,doc,save,shell.querySelector('.notebook-note-toolbar'));
 title.oninput=save;
 const close=()=>{
  const dirty=saveVersion>0&&status.textContent==='Đang lưu…';
  if(dirty){clearTimeout(noteSaveTimer);const d0=c.exam().docs.find(x=>x.id===doc.id);if(d0&&noteEditor){c.change('Sửa ghi chú',ex=>{const d=ex.docs.find(x=>x.id===doc.id);if(!d)return;d.name=title.value.trim()||'Ghi chú mới';d.text=noteEditor.getText();d.noteDoc=noteEditor.getJSON();d.pages=[{number:1,text:d.text}];d.updatedAt=Date.now();d.version=(d.version||1)+1;},{renderPage:false});}}
  noteId=null;closeNote();pendingFocus='[data-note-new]';c.render();
 };
 shell.querySelector('[data-note-close]').onclick=close;
 shell.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}});
 shell.querySelector('[data-note-delete]').onclick=()=>{
  if(!confirm('Xóa ghi chú này?'))return;
  noteId=null;closeNote();
  c.change('Xóa ghi chú',ex=>{
   ex.docs=ex.docs.filter(d=>d.id!==doc.id);
   ex.assistantSources=(ex.assistantSources||[]).filter(id=>id!==doc.id);
   if(ex.assistantSourcePages)delete ex.assistantSourcePages[doc.id];
   if(!ex.assistantSources.length)ex.sourceSendConsent=false;
  });
 };
 title.focus({preventScroll:true});
}
