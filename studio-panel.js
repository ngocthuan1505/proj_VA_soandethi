import {documentPages,selectedDocumentPages} from './assistant-sources.js';
import {selectedSourceSnapshot} from './notebook-panel.js';
import {workspaceHeaders,get as kvGet} from './storage.js';
import {uid,check} from './core.js';
import {richTextHTML} from './math-content.js';

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const studioRichHTML=value=>richTextHTML(String(value??''),{normalize:false});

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

function normalizeQuestionLevel(level){
 if(typeof level==='number'&&Number.isInteger(level)&&level>=0&&level<=3)return level;
 if(typeof level==='string'){
  const trimmed=level.trim();
  if(/^[0-3]$/.test(trimmed))return Number(trimmed);
  const idx=LEVEL_LABELS.findIndex(lbl=>lbl.toLocaleLowerCase('vi-VN')===trimmed.toLocaleLowerCase('vi-VN'));
  if(idx>=0)return idx;
 }
 return 0;
}

// Trạng thái cô lập theo từng examId; mặc định luôn đóng (Mục lục là tab khởi đầu).
let studioTab=false;
let activeExamId=null;
let openArtifactId=null;
let openCardIndex=0;
let openCardFlipped=false;
let showDraftAnswers=false;
let useAiMode=false;
let viewerKeyController=null;
let selectedQuizIndices=new Set();
let selectedCardIndices=new Set();
let viewerBusyAction='';

/** @type {Map<string, {loaded:boolean,loading:boolean,creatingKind:string,error:string,errorCode:string,lastKind:string,lastOp:string,artifacts:Array<object>,fetchSeq:number,createSeq:number}>} */
const examStates=new Map();

function getExamState(examId){
 const key=String(examId||'');
 if(!examStates.has(key)){
  examStates.set(key,{loaded:false,loading:false,creatingKind:'',error:'',errorCode:'',lastKind:'',lastOp:'',artifacts:[],fetchSeq:0,createSeq:0});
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
 selectedQuizIndices.clear();
 selectedCardIndices.clear();
 viewerBusyAction='';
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

/** Chuẩn hóa danh sách nguồn đang chọn từ UI07 kèm nội dung/trang đã lọc theo `selectedDocumentPages` để gửi lên BE14 POST /api/exams/{examId}/studio. */
export function buildStudioSelectedSources(exam){
 const snap=selectedSourceSnapshot(exam);
 const docs=Array.isArray(exam?.docs)?exam.docs:[];
 const byId=new Map(docs.map(d=>[d.id,d]));
 return snap.map(item=>{
  const doc=byId.get(item.id);
  const filteredPages=doc?selectedDocumentPages(exam,doc).filter(p=>String(p?.text||'').trim()):[];
  const pages=filteredPages.map(p=>({
   number:Number(p.number)||1,
   ...(p.title?{title:String(p.title)}:{}),
   text:String(p.text||'').slice(0,4000),
  }));
  const explicitPages=Array.isArray(exam?.assistantSourcePages?.[item.id])
   ?exam.assistantSourcePages[item.id].map(Number).filter(n=>Number.isInteger(n)&&n>0)
   :null;
  const selectedPages=explicitPages&&explicitPages.length?explicitPages:pages.map(p=>p.number);
  const hasExplicitFilter=Boolean(explicitPages&&explicitPages.length);
  const text=doc
   ?String(pages.length?pages.map(p=>p.text).join('\n\n'):(hasExplicitFilter?'':doc.text||'')).slice(0,12000)
   :'';
  return {
   id:item.id,
   sourceId:item.id,
   name:item.name,
   version:item.version,
   kind:item.kind,
   selectedPages,
   text,
   pages,
  };
 });
}

export function buildStudioCreatePayload(exam,kind,options={}){
 const kindId=KIND_META.has(kind)?kind:'study_guide';
 const selectedSources=buildStudioSelectedSources(exam);
 const selectedPages=Object.fromEntries(selectedSources.map(s=>[s.id,Array.isArray(s.selectedPages)?s.selectedPages:[]]));
 const useAi=Boolean(options.useAi);
 const payload={
  kind:kindId,
  selectedSources,
  sourceIds:selectedSources.map(s=>s.id),
  selectedPages,
  count:Number(options.count)||4,
  teacher:true,
  audience:'teacher',
  useAi,
  strictTeacherOnly:Boolean(exam?.strictTeacherOnly),
 };
 if(useAi){
  payload.sourceSendConsent=Boolean(exam?.sourceSendConsent);
 }else if(exam?.sourceSendConsent===true){
  payload.sourceSendConsent=true;
 }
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

function initViewerSelection(artifact){
 openCardIndex=0;
 openCardFlipped=false;
 showDraftAnswers=false;
 viewerBusyAction='';
 selectedQuizIndices=new Set((Array.isArray(artifact?.questions)?artifact.questions:[]).map((_,i)=>i));
 selectedCardIndices=new Set((Array.isArray(artifact?.items)?artifact.items:[]).map((_,i)=>i));
}

function friendlyStudioErrorMessage(raw,fallback){
 const text=String(raw??'').replace(/\s*\((?:mã|HTTP)\s*\d{3}\)\.?/gi,'').trim();
 if(!text)return fallback;
 if(/(?:Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|All connection attempts failed|WinError|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)/i.test(text)){
  return 'Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối hoặc thử lại.';
 }
 if(/^(?:TypeError|ReferenceError|SyntaxError|RangeError|DOMException|Error:)/i.test(text)){
  return fallback;
 }
 if(/\b(?:HTTP\s*\d{3}|status\s*\d{3}|pydantic|validation_error)\b/i.test(text)){
  return fallback;
 }
 return text;
}

function isCatalogBackedStudioItem(item,artifact,exam){
 if(!item&&!artifact)return false;
 if(item?.catalog)return true;
 const sid=String(item?.sourceId||item?.docId||'').trim();
 const artSources=Array.isArray(artifact?.sources)?artifact.sources:[];
 const artSrc=artSources.find(s=>(s?.sourceId||s?.id)===sid);
 if(artSrc?.catalog)return true;
 const docs=Array.isArray(exam?.docs)?exam.docs:[];
 const doc=docs.find(d=>d&&d.id===sid);
 if(doc&&(doc.catalog||doc.sourceOrigin==='lesson_catalog'))return true;
 if(!sid&&artSources.length===1){
  const only=artSources[0];
  if(only?.catalog)return true;
  const onlyDoc=docs.find(d=>d&&d.id===(only?.sourceId||only?.id));
  if(onlyDoc&&(onlyDoc.catalog||onlyDoc.sourceOrigin==='lesson_catalog'))return true;
 }
 return false;
}

function formatStudioItemRef(item,artifact=null,exam=null){
 const isCat=isCatalogBackedStudioItem(item,artifact,exam);
 const pageNum=Number(item?.page);
 if(!isCat&&Number.isInteger(pageNum)&&pageNum>0)return `Trang ${pageNum}`;
 if(isCat){
  const sec=String(item?.section||item?.topic||item?.heading||'').trim();
  return sec?`Mục lục / YCCĐ · ${sec}`:'Mục lục / YCCĐ';
 }
 return '';
}

export function formatStudioArtifactPlainText(artifact){
 if(!artifact)return '';
 const kind=String(artifact.kind||'study_guide');
 const title=String(artifact.title||formatStudioKindLabel(kind)).trim();
 const lines=[title,''];
 if(kind==='study_guide'){
  const sections=Array.isArray(artifact.sections)?artifact.sections:[];
  if(sections.length){
   sections.forEach((sec,idx)=>{
    const head=`${idx+1}. ${String(sec.heading||sec.title||'Trọng tâm').trim()}`;
    const refLabel=formatStudioItemRef(sec,artifact,null);
    lines.push(refLabel?`${head} (${refLabel})`:head);
    if(sec.summary)lines.push(String(sec.summary).trim());
    if(Array.isArray(sec.bullets)){
     for(const b of sec.bullets)lines.push(`- ${String(b||'').trim()}`);
    }
    lines.push('');
   });
  }else if(artifact.content){
   lines.push(String(artifact.content).trim());
  }
 }else if(kind==='flashcards'){
  const items=Array.isArray(artifact.items)?artifact.items:[];
  items.forEach((card,idx)=>{
   const refLabel=formatStudioItemRef(card,artifact,null);
   const ref=refLabel?` (${refLabel})`:'';
   lines.push(`Thẻ ${idx+1}${ref}: ${String(card.front||'').trim()}`);
   lines.push(`Đáp án / Gợi ý: ${String(card.back||'').trim()}`);
   lines.push('');
  });
 }else if(kind==='draft_quiz'){
  const qs=Array.isArray(artifact.questions)?artifact.questions:[];
  qs.forEach((q,idx)=>{
   lines.push(`Câu ${idx+1}: ${String(q.stem||q.prompt||'').trim()}`);
   const opts=Array.isArray(q.options)?q.options:[];
   opts.forEach((opt,oi)=>lines.push(`  ${OPTION_LETTERS[oi]||oi+1}. ${String(opt??'').trim()}`));
   lines.push(`Đáp án gợi ý: ${formatDraftQuizAnswer(q.answer)}`);
   if(q.explanation)lines.push(`Giải thích: ${String(q.explanation).trim()}`);
   lines.push('');
  });
 }
 return lines.join('\n').trim();
}

export function buildStudioPrintHTML(artifact,exam=null){
 if(!artifact)return '';
 const kind=String(artifact.kind||'study_guide');
 const kindLabel=formatStudioKindLabel(kind);
 const title=String(artifact.title||kindLabel).trim();
 const metaParts=[exam?.subject?`Môn ${exam.subject}`:'',exam?.grade?`Lớp ${exam.grade}`:'',exam?.title||''].filter(Boolean);
 let body='';
 if(kind==='study_guide'){
  const sections=Array.isArray(artifact.sections)?artifact.sections:[];
  if(sections.length){
   body=sections.map((sec,idx)=>{
    const bullets=Array.isArray(sec.bullets)&&sec.bullets.length?`<ul>${sec.bullets.map(b=>`<li>${studioRichHTML(b)}</li>`).join('')}</ul>`:'';
    const refLabel=formatStudioItemRef(sec,artifact,exam);
    const ref=refLabel?`<div class="ref">Tham chiếu: ${escape(refLabel)}</div>`:'';
    return `<section class="card"><h2>${idx+1}. ${studioRichHTML(sec.heading||sec.title||'Trọng tâm')}</h2>${sec.summary?`<p>${studioRichHTML(sec.summary)}</p>`:''}${bullets}${ref}</section>`;
   }).join('');
  }else{
   const paras=String(artifact.content||'').trim().split(/\n{2,}/).filter(Boolean).map(p=>`<p>${studioRichHTML(p)}</p>`).join('');
   body=`<section class="card">${paras}</section>`;
  }
 }else if(kind==='flashcards'){
  const items=Array.isArray(artifact.items)?artifact.items:[];
  body=`<div class="cards">${items.map((card,idx)=>{const refLabel=formatStudioItemRef(card,artifact,exam);return `<article class="card"><h2>Thẻ ${idx+1}${refLabel?` · ${escape(refLabel)}`:''}</h2><p><b>Câu hỏi:</b> ${studioRichHTML(card.front||'')}</p><p><b>Gợi ý / Đáp án:</b> ${studioRichHTML(card.back||'')}</p></article>`;}).join('')}</div>`;
 }else{
  const qs=Array.isArray(artifact.questions)?artifact.questions:[];
  body=qs.map((q,idx)=>{
   const opts=Array.isArray(q.options)?`<ol class="opts">${q.options.map((o,oi)=>`<li><b>${OPTION_LETTERS[oi]||oi+1}.</b> ${studioRichHTML(o)}</li>`).join('')}</ol>`:'';
   return `<article class="card"><h2>Câu ${idx+1}</h2><p>${studioRichHTML(q.stem||q.prompt||'')}</p>${opts}</article>`;
  }).join('');
 }
 const katexLink=typeof location!=='undefined'&&/^https?:/.test(location.origin||'')?`<link rel="stylesheet" href="${escape(location.origin)}/assets/katex/katex.min.css">`:'';
 return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escape(title)} — Phiếu ôn tập A4</title>${katexLink}<style>@page{size:A4;margin:18mm 18mm 18mm 22mm}body{max-width:760px;margin:20px auto;font:12.5pt/1.55 "Times New Roman",Times,serif;color:#111}header{text-align:center;border-bottom:1.5px solid #0f4c81;padding-bottom:10px;margin-bottom:16px}.eyebrow{font-size:10.5pt;text-transform:uppercase;letter-spacing:.05em;color:#0f4c81;font-weight:700}h1{margin:4px 0;font-size:16pt;color:#0f1e2e}.meta{font-size:11pt;color:#334155}.card{border:1px solid #cbd5e1;border-radius:6px;padding:10px 12px;margin-bottom:10px;break-inside:avoid}.card h2{margin:0 0 6px;font-size:13pt;color:#0f4c81}.card p{margin:0 0 5px}.card ul{margin:4px 0 4px 18px;padding:0}.opts{list-style:none;margin:4px 0 0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:4px 14px}.ref{font-size:10pt;color:#475569;margin-top:4px}.toolbar{display:flex;justify-content:flex-end;margin-bottom:12px}.toolbar button{padding:6px 14px;border:1px solid #0f4c81;border-radius:6px;background:#0f4c81;color:#fff;cursor:pointer;font-size:11pt}@media print{body{margin:0;max-width:none}.toolbar{display:none}}</style></head><body><div class="toolbar"><button type="button" onclick="window.print()">In / Lưu PDF (A4)</button></div><header><div class="eyebrow">Phiếu ôn tập · ${escape(kindLabel)}</div><h1>${escape(title)}</h1>${metaParts.length?`<div class="meta">${escape(metaParts.join(' · '))}</div>`:''}</header>${body}</body></html>`;
}

function resolveStudioQuestionSource(exam,artifact,item){
 const docs=Array.isArray(exam?.docs)?exam.docs:[];
 const artSources=Array.isArray(artifact?.sources)?artifact.sources:[];
 const rawDocId=String(item?.sourceId||item?.docId||artSources[0]?.sourceId||artSources[0]?.id||exam?.assistantSources?.[0]||'').trim();
 if(!rawDocId)return null;
 const doc=docs.find(d=>d&&d.id===rawDocId)||null;
 const artSrc=artSources.find(s=>(s?.sourceId||s?.id)===rawDocId)||null;
 const isCatalog=Boolean(item?.catalog||artSrc?.catalog||doc?.catalog||doc?.sourceOrigin==='lesson_catalog');
 const rawPage=Number(item?.page);
 const hasRealPage=!isCatalog&&Number.isInteger(rawPage)&&rawPage>0;
 const version=Number(item?.sourceVersion||artSrc?.version||doc?.version)||1;
 const docName=String(doc?.name||artSrc?.name||'Nguồn đã chọn').trim();
 const sec=String(item?.section||item?.topic||item?.heading||'').trim();
 const location=String(item?.location||'').trim()||(hasRealPage?`${docName} · Trang ${rawPage}`:sec?`${docName} · ${sec}`:`${docName} · Mục lục / YCCĐ`);
 return {
  docId:rawDocId,
  version,
  ...(isCatalog?{catalog:true}:{}),
  ...(hasRealPage?{page:rawPage}:{}),
  location,
  ...(item?.quote&&hasRealPage?{quote:String(item.quote)}:{})
 };
}

export function buildQuestionsFromStudioArtifact(exam,artifact,selectedIndices){
 if(!artifact)return [];
 const kind=String(artifact.kind||'study_guide');
 const indices=[...new Set((Array.isArray(selectedIndices)?selectedIndices:[]).map(Number).filter(i=>Number.isInteger(i)&&i>=0))].sort((a,b)=>a-b);
 const fallbackTopic=String(exam?.matrix?.[0]?.topic||'Ôn tập').trim();
 if(kind==='draft_quiz'){
  const qs=Array.isArray(artifact.questions)?artifact.questions:[];
  return indices.filter(i=>i<qs.length).map(i=>{
   const q=qs[i]||{};
   const qType=['mcq','truefalse','short','essay'].includes(q.type)?q.type:'mcq';
   const options=Array.isArray(q.options)?q.options.map(o=>String(o??'')):[];
   let answer=null;
   if(typeof q.answer==='number'&&Number.isInteger(q.answer)){
    answer=q.answer;
   }else if(typeof q.answer==='string'&&/^[A-F]$/i.test(q.answer.trim())){
    answer=q.answer.trim().toUpperCase().charCodeAt(0)-65;
   }
   const answerKnown=qType==='mcq'?(Number.isInteger(answer)&&answer>=0&&answer<options.length):Boolean(q.answerKnown);
   return {
    id:uid(),
    v:1,
    type:qType,
    stem:String(q.stem||q.prompt||'').trim(),
    options,
    answer:qType==='mcq'?answer:null,
    answerKnown,
    truthValues:Array.isArray(q.truthValues)?q.truthValues:[],
    points:Number(q.points)>0?Number(q.points):0.25,
    topic:String(q.topic||fallbackTopic).trim(),
    level:normalizeQuestionLevel(q.level),
    explanation:String(q.explanation||'').trim(),
    source:resolveStudioQuestionSource(exam,artifact,q),
    check:null,
   };
  }).filter(q=>q.stem);
 }
 if(kind==='flashcards'){
  const items=Array.isArray(artifact.items)?artifact.items:[];
  return indices.filter(i=>i<items.length).map(i=>{
   const card=items[i]||{};
   const back=String(card.back||'').trim();
   return {
    id:uid(),
    v:1,
    type:'short',
    stem:String(card.front||'').trim(),
    options:[],
    answer:null,
    answerText:back,
    answerKnown:Boolean(back),
    truthValues:[],
    points:0.25,
    topic:String(card.topic||fallbackTopic).trim(),
    level:0,
    explanation:back,
    source:resolveStudioQuestionSource(exam,artifact,card),
    check:null,
   };
  }).filter(q=>q.stem);
 }
 return [];
}

export async function applyStudioArtifactToExam(c,artifact,selectedIndices,options={}){
 const exam=c?.exam?.();
 if(!exam||!artifact)return null;
 const originExamId=exam.id;
 const isOriginCurrent=()=>c?.exam?.()?.id===originExamId;
 const resolveOriginExam=()=>c?.getState?.()?.exams?.find(ex=>ex&&ex.id===originExamId)||(isOriginCurrent()?exam:exam);
 const indices=[...new Set((Array.isArray(selectedIndices)?selectedIndices:[]).map(Number).filter(i=>Number.isInteger(i)&&i>=0))].sort((a,b)=>a-b);
 if(!indices.length){
  c.toast?.('Chọn ít nhất một câu để đưa vào đề.');
  return null;
 }
 const fetchImpl=options.fetchImpl||globalThis.fetch;
 if(options.skipPersist!==true){
  c.flushEditor?.();
  if(typeof c.persist==='function')await c.persist().catch(()=>{});
 }
 if(!isOriginCurrent())return null;
 const applyLocally=serverQuestions=>{
  const targetOrigin=resolveOriginExam();
  if(!targetOrigin)return 0;
  const incoming=Array.isArray(serverQuestions)&&serverQuestions.length
   ?serverQuestions
   :buildQuestionsFromStudioArtifact(targetOrigin,artifact,indices);
  if(!incoming.length)return 0;
  if(isOriginCurrent()&&typeof c.change==='function'){
   c.change('Đưa câu hỏi từ Studio vào đề',target=>{
    target.questions=Array.isArray(target.questions)?target.questions:[];
    for(const rawQ of incoming){
     const nextQ={
      ...rawQ,
      id:rawQ?.id||uid(),
      v:Number(rawQ?.v)||1,
      check:null,
     };
     target.questions.push(nextQ);
     try{check(target,nextQ);}catch{}
    }
   });
  }else{
   targetOrigin.questions=Array.isArray(targetOrigin.questions)?targetOrigin.questions:[];
   for(const rawQ of incoming){
    const nextQ={
     ...rawQ,
     id:rawQ?.id||uid(),
     v:Number(rawQ?.v)||1,
     check:null,
    };
    targetOrigin.questions.push(nextQ);
    try{check(targetOrigin,nextQ);}catch{}
   }
   if(isOriginCurrent())c.render?.();
   else if(typeof c.persist==='function')c.persist().catch(()=>{});
  }
  return incoming.length;
 };

 const endpoint=`/api/exams/${encodeURIComponent(String(originExamId))}/studio/${encodeURIComponent(String(artifact.id))}/apply-quiz`;
 const res=await fetchImpl(endpoint,{
  method:'POST',
  headers:{'Content-Type':'application/json',...workspaceHeaders()},
  body:JSON.stringify({
   selectedIndices:indices,
   expectedRevision:exam.revision??1,
   teacher:true,
   audience:'teacher',
  }),
 });

 if(!res.ok){
  const err=await parseErrorResponse(res,'Chưa đưa được câu hỏi từ Studio vào đề.');
  const legacyRoute=!err.code&&(err.routeNotFound||res.status===405||res.status===501);
  if(!legacyRoute)throw Object.assign(new Error(err.message),{code:err.code});
  const addedCount=applyLocally();
  if(addedCount>0){
   c.toast?.(`Đã thêm ${addedCount} câu hỏi vào cuối đề · bấm Ctrl+Z để hoàn tác nếu cần.`);
  }
  return {ok:true,addedCount,fallback:true,examId:originExamId};
 }
 const data=await res.json().catch(()=>({}));
 let syncedFromServer=false;
 const syncExamSnapshot=nextExam=>{
  const targetOrigin=resolveOriginExam();
  if(!targetOrigin)return;
  Object.assign(targetOrigin,nextExam,{
   undo:Array.isArray(nextExam.undo)?nextExam.undo:[],
   redo:Array.isArray(nextExam.redo)?nextExam.redo:[],
   history:Array.isArray(nextExam.history)?nextExam.history:[],
  });
 };
 if(options.syncKv!==false&&typeof indexedDB!=='undefined'){
  const kvState=await kvGet('state').catch(()=>null);
  const serverExam=kvState?.exams?.find(ex=>ex&&ex.id===originExamId);
  const targetOrigin=resolveOriginExam();
  if(serverExam&&targetOrigin&&Array.isArray(serverExam.questions)&&(Number(serverExam.revision||0)>Number(targetOrigin.revision||0)||(Number(serverExam.revision||0)>=Number(targetOrigin.revision||0)&&serverExam.questions.length!==targetOrigin.questions.length))){
   syncExamSnapshot(serverExam);
   syncedFromServer=true;
   if(isOriginCurrent())c.render?.();
  }
 }
 const targetOrigin=resolveOriginExam();
 let addedCount=Number(data?.addedCount??data?.questions?.length??data?.addedQuestions?.length??indices.length);
 if(!syncedFromServer){
  if(data?.exam&&Array.isArray(data.exam.questions)&&Number(data.exam.revision||0)>Number(targetOrigin?.revision||0)){
   syncExamSnapshot(data.exam);
   if(options.syncKv!==false&&typeof indexedDB!=='undefined'){
    await kvGet('state').catch(()=>null);
   }
   if(isOriginCurrent())c.render?.();
  }else{
   const serverAdded=Array.isArray(data?.addedQuestions)?data.addedQuestions:(Array.isArray(data?.questions)?data.questions:null);
   addedCount=applyLocally(serverAdded);
  }
 }
 if(addedCount>0){
  c.toast?.(`Đã thêm ${addedCount} câu hỏi vào cuối đề · bấm Ctrl+Z để hoàn tác nếu cần.`);
 }
 return {ok:true,addedCount,syncedFromServer,examId:originExamId};
}

export async function saveStudioQuestionsToBank(c,artifact,selectedIndices,options={}){
 const exam=c?.exam?.();
 if(!exam||!artifact)return 0;
 const built=buildQuestionsFromStudioArtifact(exam,artifact,selectedIndices);
 if(!built.length){
  c.toast?.('Chọn ít nhất một câu hỏi để lưu vào Ngân hàng.');
  return 0;
 }
 const fetchImpl=options.fetchImpl||globalThis.fetch;
 let saved=0,dupCount=0;
 for(const q of built){
  const subject=String(q.subject||exam.subject||'').trim();
  const grade=String(q.grade??exam.grade??'').trim();
  const topic=String(q.topic||'').trim();
  const points=Number(q.points)>0?Number(q.points):0.25;
  const tags=[subject,grade?`Lớp ${grade}`:'',topic,'Studio'].filter(Boolean).map(t=>t.slice(0,60));
  const questionCopy=structuredClone(q);
  if(subject&&!questionCopy.subject)questionCopy.subject=subject;
  if(grade&&!questionCopy.grade)questionCopy.grade=grade;
  questionCopy.points=points;
  const res=await fetchImpl('/api/question-bank',{
   method:'POST',
   headers:{'Content-Type':'application/json',...workspaceHeaders()},
   body:JSON.stringify({subject,grade,topic,points,question:questionCopy,tags}),
  }).catch(()=>null);
  if(!res||res.status===404||res.status===405||res.status===501){
   c.toast?.('Ngân hàng câu hỏi hiện chưa sẵn sàng trên máy chủ này. Thầy cô vẫn có thể đưa câu trực tiếp vào đề.');
   return 0;
  }
  if(res.status===401){
   c.toast?.('Vui lòng đăng nhập tài khoản để lưu câu hỏi vào Ngân hàng dùng chung.');
   return 0;
  }
  if(!res.ok){
   const err=await parseErrorResponse(res,'Chưa lưu được câu hỏi vào Ngân hàng.');
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  const data=await res.json().catch(()=>({}));
  if(data?.duplicateOf)dupCount+=1;
  else saved+=1;
 }
 if(saved&&dupCount){
  c.toast?.(`Đã lưu ${saved} câu mới vào Ngân hàng câu hỏi (${dupCount} câu tương tự đã có).`);
 }else if(saved){
  c.toast?.(`Đã lưu ${saved} câu vào Ngân hàng câu hỏi.`);
 }else if(dupCount){
  c.toast?.(`${dupCount} câu đã chọn đã có trong Ngân hàng câu hỏi.`);
 }
 return saved+dupCount;
}

export function renderStudioViewerHTML(artifact,viewState={}){
 if(!artifact)return '';
 const kind=String(artifact.kind||'study_guide');
 const kindLabel=formatStudioKindLabel(kind);
 const title=String(artifact.title||kindLabel);
 const busyApply=Boolean(viewState.busyAction==='apply');
 const busyBank=Boolean(viewState.busyAction==='bank');
 let bodyHTML='';

 if(kind==='study_guide'){
  const sections=Array.isArray(artifact.sections)?artifact.sections:[];
  const content=String(artifact.content||'').trim();
  const guideActions='<div class="studio-viewer-actions"><button type="button" class="tiny-btn" data-studio-copy>Sao chép nội dung</button><button type="button" class="tiny-btn" data-studio-print>In phiếu ôn tập A4</button></div>';
  if(sections.length){
   bodyHTML=`${guideActions}<div class="studio-guide-sections" data-studio-study-guide>${sections.map((sec,idx)=>{
    const bullets=Array.isArray(sec.bullets)&&sec.bullets.length?`<ul>${sec.bullets.map(b=>`<li>${studioRichHTML(b)}</li>`).join('')}</ul>`:'';
    const refLabel=formatStudioItemRef(sec,artifact,null);
    const ref=refLabel?`<small class="studio-item-ref">${escape(refLabel)}</small>`:'';
    return `<section class="studio-guide-card"><h4>${idx+1}. ${studioRichHTML(sec.heading||sec.title||'Trọng tâm')}</h4>${sec.summary?`<p>${studioRichHTML(sec.summary)}</p>`:''}${bullets}${ref}</section>`;
   }).join('')}</div>`;
  }else{
   const paras=(content||'Chưa có nội dung đề cương.').split(/\n{2,}/).map(p=>`<p>${studioRichHTML(p)}</p>`).join('');
   bodyHTML=`${guideActions}<div class="studio-guide-sections" data-studio-study-guide><section class="studio-guide-card">${paras}</section></div>`;
  }
 }else if(kind==='flashcards'){
  const items=Array.isArray(artifact.items)?artifact.items:[];
  if(!items.length){
   bodyHTML='<div class="studio-empty">Bộ thẻ hỏi–đáp chưa có thẻ nào.</div>';
  }else{
   const idx=Math.max(0,Math.min(Number(viewState.cardIndex)||0,items.length-1));
   const flipped=Boolean(viewState.flipped);
   const card=items[idx];
   const refLabel=formatStudioItemRef(card,artifact,null);
   const ref=refLabel?`<span class="studio-item-ref">${escape(refLabel)}</span>`:'';
   const selectedCardSet=viewState.selectedCardIndices instanceof Set
    ?viewState.selectedCardIndices
    :Array.isArray(viewState.selectedCardIndices)
     ?new Set(viewState.selectedCardIndices)
     :new Set(items.map((_,i)=>i));
   const selectedCardCount=items.reduce((n,_,i)=>n+(selectedCardSet.has(i)?1:0),0);
   const cardChecked=selectedCardSet.has(idx);
   bodyHTML=`<div class="studio-flashcards" data-studio-flashcards data-card-index="${idx}" data-card-total="${items.length}">
    <div class="studio-flashcard-head">
     <span>Thẻ <b>${idx+1}</b> / ${items.length}</span>
     <label class="studio-card-pick"><input type="checkbox" data-studio-select-card="${idx}" ${cardChecked?'checked':''}> <span>Chọn đưa vào đề (<b data-studio-card-selected-count>${selectedCardCount}</b>/${items.length})</span></label>
     ${ref}
    </div>
    <button type="button" class="studio-flashcard-stage${flipped?' is-flipped':''}" data-studio-flashcard data-flipped="${flipped}" aria-pressed="${flipped}" aria-label="${flipped?'Đang xem mặt sau, bấm để lật về mặt trước':'Đang xem mặt trước, bấm để lật xem đáp án'}">
     <span class="studio-flashcard-side">${flipped?'MẶT SAU · GỢI Ý / ĐÁP ÁN':'MẶT TRƯỚC · CÂU HỎI'}</span>
     <span class="studio-flashcard-text">${studioRichHTML(flipped?(card.back||'Chưa có nội dung mặt sau.'):(card.front||'Chưa có câu hỏi.'))}</span>
     <span class="studio-flashcard-hint">Bấm vào thẻ hoặc dùng phím Space lật thẻ · ← / → chuyển thẻ</span>
    </button>
    <div class="studio-flashcard-nav">
     <button type="button" data-studio-prev ${idx<=0?'disabled':''}>← Thẻ trước</button>
     <button type="button" class="primary" data-studio-flip aria-pressed="${flipped}">${flipped?'Lật về câu hỏi':'Lật thẻ xem đáp án'}</button>
     <button type="button" data-studio-next ${idx>=items.length-1?'disabled':''}>Thẻ sau →</button>
    </div>
    <div class="studio-flashcard-footer-actions">
     <div class="studio-viewer-actions">
      <button type="button" class="tiny-btn" data-studio-copy>Sao chép nội dung</button>
      <button type="button" class="tiny-btn" data-studio-print>In phiếu ôn tập A4</button>
     </div>
     <button type="button" class="primary studio-apply-btn" data-studio-apply-quiz ${selectedCardCount<=0||busyApply?'disabled':''}>＋ Chuyển thành câu hỏi ngắn vào đề</button>
    </div>
   </div>`;
  }
 }else if(kind==='draft_quiz'){
  const questions=Array.isArray(artifact.questions)?artifact.questions:[];
  const showAnswers=Boolean(viewState.showAnswers);
  const selectedSet=viewState.selectedIndices instanceof Set
   ?viewState.selectedIndices
   :Array.isArray(viewState.selectedIndices)
    ?new Set(viewState.selectedIndices)
    :new Set(questions.map((_,i)=>i));
  const selectedCount=questions.reduce((n,_,i)=>n+(selectedSet.has(i)?1:0),0);
  const cards=questions.length?questions.map((q,idx)=>{
   const opts=Array.isArray(q.options)?q.options:[];
   const optHTML=opts.length?`<ol class="studio-draft-options">${opts.map((opt,oi)=>`<li><b>${OPTION_LETTERS[oi]||oi+1}.</b> ${studioRichHTML(opt)}</li>`).join('')}</ol>`:'';
   const ansLabel=formatDraftQuizAnswer(q.answer);
   const ansHTML=showAnswers?`<div class="studio-draft-answer" data-studio-draft-answer><b>Đáp án gợi ý:</b> ${escape(ansLabel)}${q.explanation?`<p>${studioRichHTML(q.explanation)}</p>`:''}</div>`:'';
   const levelLabel=formatDraftQuizLevel(q.level);
   const refLabel=formatStudioItemRef(q,artifact,null);
   const meta=[levelLabel,q.topic,refLabel].filter(Boolean).join(' · ');
   const isChecked=selectedSet.has(idx);
   return `<article class="studio-draft-q${isChecked?' is-selected':''}" data-studio-draft-q="${idx}">
    <div class="studio-draft-q-head">
     <label class="studio-draft-pick">
      <input type="checkbox" data-studio-select-q="${idx}" ${isChecked?'checked':''} aria-label="Chọn Câu ${idx+1}">
      <b>Câu ${idx+1}</b>
     </label>
     ${meta?`<small>${escape(meta)}</small>`:''}
    </div>
    <p class="studio-draft-stem">${studioRichHTML(q.stem||q.prompt||'')}</p>
    ${optHTML}
    ${ansHTML}
   </article>`;
  }).join(''):'<div class="studio-empty">Bài trắc nghiệm nháp chưa có câu hỏi nào.</div>';
  const actionsHTML=questions.length
   ?`<div class="studio-draft-actions">
    <button type="button" class="primary studio-apply-btn" data-studio-apply-quiz ${selectedCount<=0||busyApply?'disabled':''}>＋ Đưa câu đã chọn vào đề</button>
    <button type="button" class="studio-bank-btn" data-studio-save-bank ${selectedCount<=0||busyBank?'disabled':''}>★ Lưu vào Ngân hàng</button>
   </div>`
   :'';
  bodyHTML=`<div class="studio-draft-quiz" data-studio-draft-quiz>
   <div class="studio-draft-notice" role="note" data-studio-draft-notice>Bản xem trước nháp — chỉ xem tham khảo, không ghi đè câu hỏi trong đề đang soạn.</div>
   <div class="studio-draft-toolbar">
    <span>${questions.length} câu hỏi nháp · Đã chọn <b data-studio-selected-count>${selectedCount}</b></span>
    <div class="studio-draft-toolbar-btns">
     <button type="button" class="tiny-btn" data-studio-select-all ${!questions.length||selectedCount>=questions.length?'disabled':''}>Chọn tất cả</button>
     <button type="button" class="tiny-btn" data-studio-deselect-all ${selectedCount<=0?'disabled':''}>Bỏ chọn</button>
     <button type="button" class="tiny-btn" data-studio-toggle-answers aria-pressed="${showAnswers}">${showAnswers?'Ẩn đáp án gợi ý':'Xem đáp án gợi ý'}</button>
    </div>
   </div>
   ${actionsHTML}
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
 const rawMessage=String(detail?.message||detail?.error||data?.error||data?.message||(typeof detail==='string'?detail:'')||fallback);
 return {code,message:friendlyStudioErrorMessage(rawMessage,fallback),routeNotFound:res.status===404&&detail==='Not Found'};
}

export function closeStudioViewer(){
 viewerKeyController?.abort();
 viewerKeyController=null;
 openArtifactId=null;
 openCardIndex=0;
 openCardFlipped=false;
 showDraftAnswers=false;
 viewerBusyAction='';
 selectedQuizIndices.clear();
 selectedCardIndices.clear();
 if(typeof document!=='undefined')document.querySelector('.studio-viewer')?.remove();
}

async function copyStudioArtifact(c,artifact){
 const text=formatStudioArtifactPlainText(artifact);
 if(!text){c.toast?.('Chưa có nội dung để sao chép.');return;}
 try{
  if(navigator?.clipboard?.writeText){
   await navigator.clipboard.writeText(text);
  }else{
   const area=document.createElement('textarea');
   area.value=text;
   area.style.position='fixed';
   area.style.opacity='0';
   document.body.append(area);
   area.select();
   const copied=document.execCommand('copy');
   area.remove();
   if(!copied)throw Error('copy_failed');
  }
  c.toast?.('Đã sao chép nội dung học liệu.');
 }catch{
  c.toast?.('Trình duyệt chưa cho phép sao chép tự động. Vui lòng chọn chữ và nhấn Ctrl+C.');
 }
}

function printStudioArtifact(c,artifact){
 const html=buildStudioPrintHTML(artifact,c.exam?.());
 if(!html)return;
 const win=window.open('about:blank','_blank');
 if(!win){
  c.toast?.('Cho phép mở cửa sổ mới để in hoặc lưu phiếu ôn tập A4.');
  return;
 }
 win.document.write(html);
 win.document.close();
}

function renderViewer(c,examId,focusSelector=''){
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
 shell.tabIndex=-1;
 shell.dataset.examId=examId;
 shell.dataset.artifactId=artifact.id;
 shell.dataset.artifactKind=artifact.kind||'study_guide';
 shell.setAttribute('role','dialog');
 shell.setAttribute('aria-label',`Studio: ${artifact.title||formatStudioKindLabel(artifact.kind)}`);
 shell.innerHTML=renderStudioViewerHTML(artifact,{
  cardIndex:openCardIndex,
  flipped:openCardFlipped,
  showAnswers:showDraftAnswers,
  selectedIndices:selectedQuizIndices,
  selectedCardIndices,
  busyAction:viewerBusyAction,
 });
 (document.querySelector('.workspace')||document.body).append(shell);

 const closeAndSync=()=>{
  closeStudioViewer();
  refreshPanelDom(c);
 };
 shell.querySelector('[data-studio-viewer-close]')?.addEventListener('click',closeAndSync);
 shell.querySelector('[data-studio-copy]')?.addEventListener('click',()=>copyStudioArtifact(c,artifact));
 shell.querySelector('[data-studio-print]')?.addEventListener('click',()=>printStudioArtifact(c,artifact));

 const syncQuizSelectionDom=()=>{
  const qs=Array.isArray(artifact.questions)?artifact.questions:[];
  const cnt=qs.reduce((n,_,i)=>n+(selectedQuizIndices.has(i)?1:0),0);
  const countEl=shell.querySelector('[data-studio-selected-count]');
  if(countEl)countEl.textContent=String(cnt);
  const selAll=shell.querySelector('[data-studio-select-all]');
  if(selAll)selAll.disabled=!qs.length||cnt>=qs.length;
  const deselAll=shell.querySelector('[data-studio-deselect-all]');
  if(deselAll)deselAll.disabled=cnt<=0;
  const applyBtn=shell.querySelector('[data-studio-apply-quiz]');
  if(applyBtn)applyBtn.disabled=cnt<=0||viewerBusyAction==='apply';
  const bankBtn=shell.querySelector('[data-studio-save-bank]');
  if(bankBtn)bankBtn.disabled=cnt<=0||viewerBusyAction==='bank';
 };

 shell.querySelectorAll('[data-studio-select-q]').forEach(cb=>{
  cb.addEventListener('change',()=>{
   const idx=Number(cb.dataset.studioSelectQ);
   if(!Number.isInteger(idx))return;
   if(cb.checked)selectedQuizIndices.add(idx);
   else selectedQuizIndices.delete(idx);
   cb.closest('.studio-draft-q')?.classList.toggle('is-selected',cb.checked);
   syncQuizSelectionDom();
  });
 });
 shell.querySelector('[data-studio-select-all]')?.addEventListener('click',()=>{
  const qs=Array.isArray(artifact.questions)?artifact.questions:[];
  selectedQuizIndices=new Set(qs.map((_,i)=>i));
  shell.querySelectorAll('[data-studio-select-q]').forEach(cb=>{
   cb.checked=true;
   cb.closest('.studio-draft-q')?.classList.add('is-selected');
  });
  syncQuizSelectionDom();
 });
 shell.querySelector('[data-studio-deselect-all]')?.addEventListener('click',()=>{
  selectedQuizIndices.clear();
  shell.querySelectorAll('[data-studio-select-q]').forEach(cb=>{
   cb.checked=false;
   cb.closest('.studio-draft-q')?.classList.remove('is-selected');
  });
  syncQuizSelectionDom();
 });
 shell.querySelector('[data-studio-select-card]')?.addEventListener('change',event=>{
  const cb=event.target;
  const idx=Number(cb.dataset.studioSelectCard);
  if(!Number.isInteger(idx))return;
  if(cb.checked)selectedCardIndices.add(idx);
  else selectedCardIndices.delete(idx);
  const items=Array.isArray(artifact.items)?artifact.items:[];
  const cnt=items.reduce((n,_,i)=>n+(selectedCardIndices.has(i)?1:0),0);
  const countEl=shell.querySelector('[data-studio-card-selected-count]');
  if(countEl)countEl.textContent=String(cnt);
  const applyBtn=shell.querySelector('[data-studio-apply-quiz]');
  if(applyBtn)applyBtn.disabled=cnt<=0||viewerBusyAction==='apply';
 });

 shell.querySelector('[data-studio-apply-quiz]')?.addEventListener('click',async()=>{
  if(viewerBusyAction)return;
  const indices=artifact.kind==='flashcards'?[...selectedCardIndices]:[...selectedQuizIndices];
  viewerBusyAction='apply';
  renderViewer(c,examId,'[data-studio-apply-quiz]');
  try{
   await applyStudioArtifactToExam(c,artifact,indices);
  }catch(error){
   c.toast?.(friendlyStudioErrorMessage(error?.message,'Chưa đưa được câu hỏi từ Studio vào đề.'));
  }finally{
   viewerBusyAction='';
   if(openArtifactId===artifact.id)renderViewer(c,examId);
  }
 });
 shell.querySelector('[data-studio-save-bank]')?.addEventListener('click',async()=>{
  if(viewerBusyAction)return;
  const indices=[...selectedQuizIndices];
  viewerBusyAction='bank';
  renderViewer(c,examId,'[data-studio-save-bank]');
  try{
   await saveStudioQuestionsToBank(c,artifact,indices);
  }catch(error){
   c.toast?.(friendlyStudioErrorMessage(error?.message,'Chưa lưu được câu hỏi vào Ngân hàng.'));
  }finally{
   viewerBusyAction='';
   if(openArtifactId===artifact.id)renderViewer(c,examId,'[data-studio-save-bank]');
  }
 });

 shell.querySelector('[data-studio-flashcard]')?.addEventListener('click',()=>{
  openCardFlipped=!openCardFlipped;
  renderViewer(c,examId,'[data-studio-flashcard]');
 });
 shell.querySelector('[data-studio-flip]')?.addEventListener('click',()=>{
  openCardFlipped=!openCardFlipped;
  renderViewer(c,examId,'[data-studio-flip]');
 });
 shell.querySelector('[data-studio-prev]')?.addEventListener('click',()=>{
  if(openCardIndex>0){
   openCardIndex-=1;
   openCardFlipped=false;
   renderViewer(c,examId,openCardIndex>0?'[data-studio-prev]':'[data-studio-flashcard]');
  }
 });
 shell.querySelector('[data-studio-next]')?.addEventListener('click',()=>{
  const max=(Array.isArray(artifact.items)?artifact.items.length:1)-1;
  if(openCardIndex<max){
   openCardIndex+=1;
   openCardFlipped=false;
   renderViewer(c,examId,openCardIndex<max?'[data-studio-next]':'[data-studio-flashcard]');
  }
 });
 shell.querySelector('[data-studio-toggle-answers]')?.addEventListener('click',()=>{
  showDraftAnswers=!showDraftAnswers;
  renderViewer(c,examId,'[data-studio-toggle-answers]');
 });

 viewerKeyController=new AbortController();
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
   event.preventDefault();
   event.stopPropagation();
   closeAndSync();
   return;
  }
  if(artifact.kind!=='flashcards'||!(Array.isArray(artifact.items)&&artifact.items.length))return;
  if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey)return;
  if(!shell.contains(document.activeElement))return;
  if(event.target?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]'))return;
  if(event.key==='ArrowLeft'){
   event.preventDefault();
   if(openCardIndex>0){
    openCardIndex-=1;
    openCardFlipped=false;
    renderViewer(c,examId,'[data-studio-flashcard]');
   }
  }else if(event.key==='ArrowRight'){
   event.preventDefault();
   const max=artifact.items.length-1;
   if(openCardIndex<max){
    openCardIndex+=1;
    openCardFlipped=false;
    renderViewer(c,examId,'[data-studio-flashcard]');
   }
  }else if(event.key===' '||event.code==='Space'){
   const btn=document.activeElement?.closest?.('button');
   if(btn&&!btn.matches('[data-studio-flashcard],[data-studio-flip]'))return;
   event.preventDefault();
   openCardFlipped=!openCardFlipped;
   renderViewer(c,examId,btn?.matches('[data-studio-flip]')?'[data-studio-flip]':'[data-studio-flashcard]');
  }
 },{signal:viewerKeyController.signal});

 if(focusSelector){
  const target=shell.querySelector(focusSelector);
  if(target&&!target.disabled)target.focus({preventScroll:true});
  else shell.querySelector('[data-studio-flashcard],[data-studio-viewer-close]')?.focus?.({preventScroll:true});
 }
}

async function fetchStudioArtifacts(c,examId,{force=false}={}){
 const state=getExamState(examId);
 if(state.loading&&!force)return;
 if(state.loaded&&!force)return;
 const token=++state.fetchSeq;
 state.loading=true;
 state.lastOp='fetch';
 state.error='';
 state.errorCode='';
 refreshPanelDom(c);
 try{
  const res=await fetch(studioEndpoint(examId),{headers:{...workspaceHeaders()}});
  if(!res.ok){
   const err=await parseErrorResponse(res,'Không tải được danh sách Studio.');
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  const data=await res.json();
  if(token!==state.fetchSeq)return;
  state.artifacts=Array.isArray(data?.artifacts)?data.artifacts:[];
  state.loaded=true;
  state.error='';
  state.errorCode='';
  if(c.exam?.()?.id!==examId)return;
 }catch(error){
  if(token!==state.fetchSeq)return;
  if(c.exam?.()?.id!==examId)return;
  state.error=friendlyStudioErrorMessage(error?.message,'Không tải được danh sách Studio.');
  state.errorCode=String(error?.code||'');
 }finally{
  if(token===state.fetchSeq){
   state.loading=false;
   if(c.exam?.()?.id===examId)refreshPanelDom(c);
  }
 }
}

async function createStudioArtifact(c,kind){
 const exam=c.exam?.();
 if(!exam)return;
 const examId=exam.id;
 const state=getExamState(examId);
 if(state.creatingKind)return;
 const token=++state.createSeq;
 state.creatingKind=kind;
 state.lastKind=kind;
 state.lastOp='create';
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
   const err=await parseErrorResponse(res,`Không tạo được ${formatStudioKindLabel(kind)}.`);
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  const artifact=await res.json();
  if(!artifact||!artifact.id){
   throw new Error('Máy chủ trả về học liệu không hợp lệ.');
  }
  const targetState=getExamState(examId);
  if(token!==targetState.createSeq)return;
  targetState.artifacts=[artifact,...targetState.artifacts.filter(a=>a.id!==artifact.id)];
  targetState.loaded=true;
  targetState.error='';
  targetState.errorCode='';
  const kindLabel=formatStudioKindLabel(artifact.kind);
  if(c.exam?.()?.id!==examId){
   c.toast?.(`Đã tạo ${kindLabel} trong tab Studio.`);
   return;
  }
  if(!studioTab){
   c.toast?.(`Đã tạo ${kindLabel} trong tab Studio.`);
   refreshPanelDom(c);
   return;
  }
  openArtifactId=artifact.id;
  initViewerSelection(artifact);
  c.toast?.(`Đã tạo ${kindLabel}.`);
  renderViewer(c,examId,artifact.kind==='flashcards'?'[data-studio-flashcard]':'[data-studio-viewer-close]');
 }catch(error){
  if(token!==state.createSeq)return;
  if(c.exam?.()?.id!==examId)return;
  state.error=friendlyStudioErrorMessage(error?.message,`Không tạo được ${formatStudioKindLabel(kind)}.`);
  state.errorCode=String(error?.code||'');
 }finally{
  if(token===state.createSeq){
   state.creatingKind='';
   if(c.exam?.()?.id===examId)refreshPanelDom(c);
  }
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
   const err=await parseErrorResponse(res,'Không xóa được học liệu Studio.');
   throw Object.assign(new Error(err.message),{code:err.code});
  }
  if(c.exam?.()?.id!==examId)return;
  state.artifacts=state.artifacts.filter(a=>a.id!==artifactId);
  if(openArtifactId===artifactId)closeStudioViewer();
  c.toast?.('Đã xóa học liệu Studio.');
  refreshPanelDom(c);
 }catch(error){
  if(c.exam?.()?.id!==examId)return;
  state.lastOp='delete';
  state.error=friendlyStudioErrorMessage(error?.message,'Không xóa được học liệu Studio.');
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
 const hasPageFilter=selected.some(s=>{
  const arr=exam?.assistantSourcePages?.[s.id];
  const doc=exam?.docs?.find(d=>d.id===s.id);
  return Array.isArray(arr)&&arr.length>0&&doc&&arr.length<documentPages(doc).length;
 });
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
  <span>${selected.length?`Đang bám <b>${selected.length}</b> nguồn đã chọn${hasPageFilter?' (đã lọc trang)':''}`:'Chưa chọn nguồn (dùng nội dung đề)'}</span>
  <button type="button" class="tiny-btn notebook-choose-btn" data-studio-choose-sources>Chọn nguồn</button>
 </div>
 <div class="studio-create-grid" role="group" aria-label="Tạo học liệu Studio">
  ${STUDIO_KINDS.map(k=>`<button type="button" class="studio-create-btn" data-studio-create="${k.id}" ${busy?'disabled':''} title="${escape(k.desc)}">
   <b>＋ ${escape(k.label)}</b>
   <small>${escape(k.desc)}</small>
  </button>`).join('')}
 </div>
 <p class="studio-local-hint" data-studio-local-hint>Mặc định tạo tức thì ngay trên máy (~0,2 giây, không cần khóa AI) từ các trang nguồn đã chọn.</p>
 <label class="studio-ai-toggle"><input type="checkbox" data-studio-use-ai ${useAiMode?'checked':''} ${busy?'disabled':''}> <span>Dùng AI mở rộng (cần cấp quyền gửi nguồn)</span></label>
 ${statusHTML}
 ${errorHTML}
 <div class="studio-list-head"><span>Học liệu đã tạo (${count})</span></div>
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
 panel.querySelector('[data-studio-retry]')?.addEventListener('click',()=>{
  if(state.lastOp==='create'&&state.lastKind)createStudioArtifact(c,state.lastKind);
  else fetchStudioArtifacts(c,exam.id,{force:true});
 });
 const grantRetryBtn=panel.querySelector('[data-studio-grant-retry]');
 grantRetryBtn?.addEventListener('click',async()=>{
  if(grantRetryBtn.disabled||state.creatingKind)return;
  grantRetryBtn.disabled=true;
  c.change?.('Cấp quyền gửi tài liệu nguồn',ex=>{ex.sourceSendConsent=true;},{renderPage:false});
  await c.persist?.().catch(()=>{});
  const targetKind=state.lastKind||'study_guide';
  await createStudioArtifact(c,targetKind);
  if(grantRetryBtn.isConnected)grantRetryBtn.disabled=false;
 });
 panel.querySelectorAll('[data-studio-open]').forEach(btn=>{
  btn.addEventListener('click',()=>{
   openArtifactId=btn.dataset.studioOpen;
   const target=state.artifacts.find(a=>a.id===openArtifactId);
   initViewerSelection(target);
   renderViewer(c,exam.id,target?.kind==='flashcards'?'[data-studio-flashcard]':'[data-studio-viewer-close]');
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
