import {esc, touch, check} from './core.js';
import {
 resolveCitationContext,
 classifySourceOrigin,
 highlightCitationPassageHTML,
} from './citation-context.js';
import {documentPages, sourcePageLabel} from './assistant-sources.js';

let popoverEl=null,activeChip=null,pinned=false,openTimer=0,closeTimer=0,bound=false,ctxRef=null,mountedExamId='',citationOpenSequence=0;

function buildCitationOptions(e,q){
 return {
  currentSource:q?.source,
  questionVersion:q?.v,
  currentQuoteText:q?.quote?e?.quote?.text:undefined,
  chosenQuoteId:q?.quote?e?.quote?.chosen:undefined,
 };
}

function firstDocPageNumber(doc){
 if(!doc)return 1;
 const first=Number(documentPages(doc)[0]?.number);
 return Number.isFinite(first)&&first>=1?first:1;
}

function resolveSourcePageNumber(doc,rawPage){
 if(rawPage!==undefined&&rawPage!==null&&String(rawPage).trim()!==''){
  const parsed=Number(rawPage);
  if(Number.isFinite(parsed)&&parsed>=1)return parsed;
 }
 return firstDocPageNumber(doc);
}

function buildFallbackQuote(doc,source){
 const hasPage=source?.page!==undefined&&source?.page!==null&&String(source.page).trim()!==''&&Number.isFinite(Number(source.page))&&Number(source.page)>=1;
 if(!hasPage&&(doc?.catalog||source?.catalog||source?.sourceOrigin==='lesson_catalog'||source?.catalogKind)){
  return source?.quote||source?.location||'';
 }
 return source?.quote||'';
}

export function compactRefTag(location){
 const raw=String(location||'').trim();
 if(!raw)return '';
 const m=raw.match(/(?:bài\s*tập\s*mẫu(?:\s*[\dA-Za-z.]+)?|đoạn\s*kiến\s*thức(?:\s*[\dA-Za-z.]+)?|ví\s*dụ\s*[\dA-Za-z.]+|(?:câu|bài|mục|đoạn|phần|slide)\s*[\dA-Za-z.]+)/i);
 if(m)return m[0].replace(/\s+/g,' ').trim().slice(0,28);
 return '';
}

export function detectCitationBasis(location,quote='',evidence=null){
 const explicit=String(evidence?.basis||evidence?.kind||'').toLowerCase();
 if(explicit==='exercise'||explicit==='sample_exercise')return {kind:'exercise',label:'Bài tập mẫu'};
 if(explicit==='knowledge'||explicit==='passage'||explicit==='concept')return {kind:'knowledge',label:'Đoạn kiến thức'};
 const loc=String(location||'').trim();
 const combined=`${loc} ${String(quote||'').slice(0,140)}`;
 if(/(?:bài\s*tập(?:\s*mẫu)?|ví\s*dụ\s*\d+|luyện\s*tập|vận\s*dụng|bài\s*mẫu|đề\s*minh\s*họa)/i.test(combined)){
  return {kind:'exercise',label:'Bài tập mẫu'};
 }
 if(
  evidence?.locator?.kind==='passage'||
  evidence?.locator?.kind==='paragraph'||
  /(?:đoạn\s*kiến\s*thức|kiến\s*thức|định\s*l[íý]|khái\s*niệm|tính\s*chất|ghi\s*nhớ|l[íý]\s*thuyết|ngữ\s*liệu|đoạn\s*\d+)/i.test(combined)
 ){
  return {kind:'knowledge',label:'Đoạn kiến thức'};
 }
 return {kind:'',label:''};
}

function normalizeCitationPiece(raw){
 return String(raw??'').replace(/[\r\n]+/g,' · ').replace(/\s*·\s*·+\s*/g,' · ').replace(/\s+/g,' ').replace(/^·\s*|\s*·$/g,'').trim();
}

function formatChapterLessonLocation(source,fallback=''){
 if(typeof source==='string')return normalizeCitationPiece(source)||normalizeCitationPiece(fallback);
 const parts=[];
 const pushUnique=val=>{
  for(const seg of normalizeCitationPiece(val).split(/\s*·\s*/)){
   const s=seg.trim();
   if(!s)continue;
   if(!parts.some(p=>p.toLowerCase()===s.toLowerCase()||p.toLowerCase().includes(s.toLowerCase()))){
    parts.push(s);
   }
  }
 };
 pushUnique(source?.chapter||'');
 pushUnique(source?.lesson||'');
 pushUnique(source?.location||fallback||'');
 return parts.join(' · ');
}

function stripLeadingChannelLabel(text,statusLabel){
 const clean=normalizeCitationPiece(text);
 const label=normalizeCitationPiece(statusLabel);
 if(!clean||!label)return clean;
 const parts=clean.split(/\s*·\s*/);
 if(parts.length>1&&parts[0].toLowerCase()===label.toLowerCase())return parts.slice(1).join(' · ');
 return clean;
}

export function classifyQuestionSource(doc,source=null,resolved=null){
 if(resolved?.status!=='source_missing'&&!doc&&source){
  const hint=normalizeCitationPiece(`${source?.location||''} ${source?.chapter||''} ${source?.lesson||''}`);
  if(source.catalogKind==='sgk'||source.sourceOrigin==='sgk'||source.sourceOrigin==='lesson_catalog'||/(?:^|·|\s)bài\s*sgk(?:\s|·|$)/i.test(hint)){
   return {channel:'sgk',label:'Bài SGK'};
  }
 }
 return classifySourceOrigin(doc,source,resolved?.status||'');
}

function formatLocatorLabel(doc,locator,page,fallbackLabel=''){
 const kind=locator?.kind||'page';
 if(kind==='passage'||kind==='paragraph')return `Đoạn ${Number(locator?.index)||1}`;
 if(kind==='catalog'||kind==='lesson'){
  const clean=normalizeCitationPiece(fallbackLabel);
  return compactRefTag(clean)||clean.slice(0,34)||'Mục lục / YCCĐ';
 }
 if(doc?.personalLesson&&Number(page)===1&&doc?.sourceLocator)return String(doc.sourceLocator).slice(0,26);
 if(doc?.kind==='slides')return `Slide ${page}`;
 if(doc?.catalog)return `Bài ${page}`;
 return `Tr. ${page}`;
}

function formatPopoverPageTag(doc,locator,page,refHint,fallbackLabel=''){
 const kind=locator?.kind||'page';
 if(kind==='catalog'||kind==='lesson'){
  const clean=normalizeCitationPiece(fallbackLabel);
  return clean||refHint||'Mục lục / YCCĐ';
 }
 let base='';
 if(kind==='passage'||kind==='paragraph')base=`Đoạn ${Number(locator?.index)||1}`;
 else if(doc)base=sourcePageLabel(doc,page);
 else base=`Trang ${page}`;
 return refHint&&!base.toLowerCase().includes(refHint.toLowerCase())?`${base} · ${refHint}`:base;
}

function buildPassageOptions(e,ev,docs,baseOpts){
 if(ev?.locator?.kind!=='passage')return baseOpts;
 const matchedDoc=docs.find(d=>d.id===ev.sourceId);
 const passageIdx=Number(ev.locator?.index)||1;
 if(matchedDoc){
  const page=documentPages(matchedDoc).find(p=>p.number===passageIdx)||documentPages(matchedDoc)[0];
  const text=String(page?.text??matchedDoc.text??'');
  return {
   ...baseOpts,
   pastedName:matchedDoc.name,
   pastedText:text,
   pastedRefs:[{
    sourceId:matchedDoc.id,
    sourceVersion:Number(matchedDoc.version)||1,
    name:matchedDoc.name,
    locator:{kind:'passage',index:passageIdx},
    text,
   }],
  };
 }
 if(e?.quote?.text){
  return {
   ...baseOpts,
   pastedName:'Ngữ liệu đề thi',
   pastedText:String(e.quote.text),
   pastedRefs:[{
    sourceId:String(ev.sourceId||''),
    sourceVersion:Number(ev.sourceVersion)||1,
    name:'Ngữ liệu đề thi',
    locator:{kind:'passage',index:passageIdx},
    text:String(e.quote.text),
   }],
  };
 }
 return baseOpts;
}

function buildItemFromSource(e,q,docs,opts){
 const docId=String(q.source?.docId||'').trim();
 const doc=docId?docs.find(d=>d.id===docId)||null:null;
 const hasExplicitPage=q.source?.page!==undefined&&q.source?.page!==null&&String(q.source.page).trim()!==''&&Number.isFinite(Number(q.source.page))&&Number(q.source.page)>=1;
 const page=resolveSourcePageNumber(doc,q.source?.page);
 const cleanLoc=formatChapterLessonLocation(q.source);
 const refHint=compactRefTag(cleanLoc);
 const isCatalogSource=Boolean(doc?.catalog||q.source?.catalog||q.source?.sourceOrigin==='lesson_catalog'||q.source?.catalogKind);
 const isCatalogNoPage=!hasExplicitPage&&isCatalogSource;
 const parsedVer=Number(q.source?.version);
 const srcVer=Number.isFinite(parsedVer)&&parsedVer>=1?parsedVer:1;
 const basis=detectCitationBasis(cleanLoc,q.source?.quote);
 if(docId||(q.source?.quote&&doc)){
  const resolved=resolveCitationContext({
   sourceId:docId||'unknown',
   sourceVersion:srcVer,
   locator:{kind:isCatalogNoPage?'catalog':'page',index:isCatalogNoPage?0:page},
   quote:buildFallbackQuote(doc,q.source),
  },docs,{...opts,currentSource:docId?q.source:undefined});
  const origin=classifyQuestionSource(doc,q.source,resolved);
  const resolvedLocKind=resolved.locator?.kind||'page';
  const effectiveLocator=(isCatalogNoPage||resolvedLocKind==='catalog'||resolvedLocKind==='lesson')
   ?{kind:'catalog',index:0}
   :resolved.locator;
  const displayRef=stripLeadingChannelLabel(cleanLoc,origin.label)||cleanLoc;
  const fallbackText=cleanLoc||(doc?documentPages(doc).find(p=>Number(p.number)===page)?.text?.slice(0,280):'')||doc?.text?.slice(0,280)||'';
  const title=cleanLoc&&doc?.name&&!resolved.label.includes(cleanLoc)?`${doc.name} · ${cleanLoc}`:normalizeCitationPiece(resolved.label);
  const bodyHtml=resolved.contextHtml||(resolved.quote?`<p>${esc(resolved.quote)}</p>`:`<p>${esc(fallbackText||'Nguồn đã gắn với câu hỏi.')}</p>`);
  const ignoreEmptyQuoteMismatch=resolved.status==='quote_mismatch'&&!q.source?.quote;
  const locatorLabel=formatLocatorLabel(doc,effectiveLocator,page,displayRef);
  const chipHint=effectiveLocator?.kind==='catalog'
   ?(displayRef.toLowerCase()===locatorLabel.toLowerCase()?'':refHint)
   :refHint;
  return {
   index:0,
   title,
   sourceName:doc?.name||cleanLoc||'Tài liệu nguồn',
   bodyHtml,
   notice:ignoreEmptyQuoteMismatch?'':(resolved.notice||''),
   warning:Boolean(resolved.notice)&&!ignoreEmptyQuoteMismatch,
   docId,
   page:isCatalogNoPage?0:page,
   quote:resolved.quote||q.source?.quote||'',
   refHint:chipHint,
   location:cleanLoc,
   channel:origin.channel,
   statusLabel:origin.label,
   resolutionStatus:ignoreEmptyQuoteMismatch?'matched':resolved.status,
   sourceVersion:resolved.sourceVersion,
   currentVersion:resolved.currentVersion,
   locatorKind:effectiveLocator?.kind||'page',
   locatorLabel,
   pageTag:formatPopoverPageTag(doc,effectiveLocator,page,refHint,displayRef),
   basisKind:basis.kind,
   basisLabel:basis.label,
   canOpen:resolved.canOpen||Boolean(doc),
  };
 }
 const origin=classifyQuestionSource(null,q.source,null);
 const locWithoutStatus=stripLeadingChannelLabel(cleanLoc,origin.label);
 const displayRef=locWithoutStatus||cleanLoc||'Theo chương / bài học';
 const chapterLocator=compactRefTag(displayRef)||displayRef.slice(0,34);
 const locatorLabel=hasExplicitPage?`Tr. ${page}`:chapterLocator;
 const chipHint=hasExplicitPage?refHint:(displayRef.toLowerCase()===chapterLocator.toLowerCase()?'':displayRef);
 const quoteText=String(q.source?.quote||'').trim();
 const bodyHtml=`<p><strong>Phạm vi tham chiếu:</strong> ${esc(displayRef)}</p>${quoteText?`<blockquote class="matched-quote">${esc(quoteText)}</blockquote>`:''}`;
 const pageTag=hasExplicitPage
  ?formatPopoverPageTag(null,{kind:'page',index:page},page,refHint)
  :displayRef;
 return {
  index:0,
  title:displayRef,
  sourceName:displayRef,
  bodyHtml,
  notice:'Chưa gắn tệp hoặc bài SGK cụ thể (chỉ mới ghi theo chương/bài). Bấm “Gắn tài liệu nguồn” để chọn tài liệu đối chiếu.',
  warning:false,
  missingDoc:true,
  docId:'',
  page,
  quote:quoteText,
  refHint:chipHint,
  location:cleanLoc,
  channel:origin.channel,
  statusLabel:origin.label,
  resolutionStatus:'unattached_doc',
  sourceVersion:srcVer,
  currentVersion:srcVer,
  locatorKind:hasExplicitPage?'page':'lesson',
  locatorLabel,
  pageTag,
  basisKind:basis.kind,
  basisLabel:basis.label,
  canOpen:false,
 };
}

/** Dựng một mục trích dẫn (chip, popover, trình xem nguồn) từ một evidence; dùng cho câu hỏi và cho mốc [n] trong chat. */
export function citationItemFromEvidence(e,ev,{q=null,index=0,opts={}}={}){
 const docs=Array.isArray(e?.docs)?e.docs:[];
 const evOpts={...buildPassageOptions(e,ev,docs,opts)};
 // source is the primary citation; other evidence can legitimately cite another page/file.
 if(Array.isArray(q?.evidence)&&q.evidence.length>1&&q.evidence.some(item=>
  String(item.sourceId||item.docId||'')===q.source?.docId&&
  Number(item.locator?.index||item.locator?.page||item.page||1)===Number(q.source?.page||1)
 ))delete evOpts.currentSource;
 const resolved=resolveCitationContext(ev,docs,evOpts);
 const doc=docs.find(d=>d.id===resolved.sourceId)||null;
 const resolvedLocKind=resolved.locator?.kind||'page';
 const rawPageVal=ev?.locator?.page??q?.source?.page;
 const hasExplicitEvPage=rawPageVal!==undefined&&rawPageVal!==null&&String(rawPageVal).trim()!==''&&Number.isFinite(Number(rawPageVal))&&Number(rawPageVal)>=1;
 const rawIndexVal=Number(resolved.locator?.index);
 const hasLocIndex=resolvedLocKind==='page'&&Number.isFinite(rawIndexVal)&&rawIndexVal>=1;
 const isCatalogNoPage=resolvedLocKind==='catalog'||resolvedLocKind==='lesson'||(!hasExplicitEvPage&&!hasLocIndex&&Boolean(doc?.catalog||q?.source?.catalog||ev?.catalog||q?.source?.sourceOrigin==='lesson_catalog'||q?.source?.catalogKind));
 const locatorKind=isCatalogNoPage?'catalog':resolvedLocKind;
 const effectiveLocator=isCatalogNoPage?{kind:'catalog',index:0}:resolved.locator;
 const page=isCatalogNoPage
  ?0
  :(locatorKind==='page'||locatorKind==='section'||locatorKind==='exercise'||locatorKind==='paragraph')
   ?resolveSourcePageNumber(doc,ev?.locator?.page??resolved.locator.index)
   :resolveSourcePageNumber(doc,q?.source?.page??resolved.locator.index);
 const rawLoc=formatChapterLessonLocation(ev)||formatChapterLessonLocation(q?.source);
 const refHint=compactRefTag(rawLoc);
 const origin=classifyQuestionSource(doc,q?.source||ev,resolved);
 const displayRef=stripLeadingChannelLabel(rawLoc,origin.label)||rawLoc;
 const basis=detectCitationBasis(rawLoc,resolved.quote||ev.quote,ev);
 const bodyHtml=resolved.contextHtml||(resolved.quote?`<p>${esc(resolved.quote)}</p>`:`<p>${esc(doc?.text?.slice(0,280)||resolved.label)}</p>`);
 const locatorLabel=formatLocatorLabel(doc,effectiveLocator,page,displayRef);
 const chipHint=isCatalogNoPage
  ?(displayRef.toLowerCase()===locatorLabel.toLowerCase()?'':refHint)
  :refHint;
 return {
  index,
  title:resolved.label||'Tài liệu nguồn',
  sourceName:doc?.name||resolved.label||'Tài liệu nguồn',
  bodyHtml,
  notice:resolved.notice||'',
  warning:resolved.status!=='matched'&&Boolean(resolved.notice),
  docId:resolved.sourceId||'',
  page,
  quote:resolved.quote||ev.quote||'',
  refHint:chipHint,
  location:rawLoc,
  channel:origin.channel,
  statusLabel:origin.label,
  resolutionStatus:resolved.status,
  sourceVersion:resolved.sourceVersion,
  currentVersion:resolved.currentVersion,
  locatorKind,
  locatorLabel,
  pageTag:formatPopoverPageTag(doc,effectiveLocator,page,refHint,displayRef),
  basisKind:basis.kind,
  basisLabel:basis.label,
  canOpen:resolved.canOpen||Boolean(doc),
 };
}

export function questionCitationItems(e,q,{index=null}={}){
 if(!q)return [];
 const docs=Array.isArray(e?.docs)?e.docs:[];
 const opts=buildCitationOptions(e,q);
 if(Array.isArray(q.evidence)&&q.evidence.length){
  const activeSourceDoc=q.source?.docId?docs.find(d=>d.id===q.source.docId):null;
  const evidenceMatchesCurrentDoc=!activeSourceDoc||q.evidence.some(ev=>String(ev?.sourceId??ev?.docId??'')===activeSourceDoc.id);
  if(!evidenceMatchesCurrentDoc){
   return [buildItemFromSource(e,q,docs,opts)];
  }
  const entries=index===null?q.evidence.map((ev,index)=>({ev,index})):(q.evidence[index]?[{ev:q.evidence[index],index}]:[]);
  return entries.map(({ev,index})=>citationItemFromEvidence(e,ev,{q,index,opts}));
 }
  if(q.source?.docId||q.source?.quote||q.source?.location||q.source?.chapter||q.source?.lesson){
  return [buildItemFromSource(e,q,docs,opts)];
 }
 return [];
}

function ensureCitationStyles(){
 if(typeof document==='undefined'||document.getElementById('citation-popover-inline-styles'))return;
 const style=document.createElement('style');
 style.id='citation-popover-inline-styles';
 style.textContent=`
.question-citations{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px}
.citation-chip,.workspace .paper .citation-chip{display:inline-block;vertical-align:middle;white-space:nowrap}
.citation-chip-status,.workspace .paper .citation-chip-status{display:inline-block;vertical-align:middle;margin-right:5px;white-space:nowrap}
.citation-chip-loc,.workspace .paper .citation-chip-loc{display:inline;vertical-align:middle;white-space:nowrap}
.citation-attach-inline{display:inline-flex;align-items:center;gap:4px;min-height:22px;padding:1px 9px;border-radius:999px;border:1px dashed var(--brand-border,#93c5fd);background:var(--brand-soft,#eff6ff);color:var(--brand,#1d4ed8);font:600 11.5px/1.2 var(--font-ui,"Segoe UI",sans-serif);cursor:pointer;white-space:nowrap}
.citation-attach-inline:hover{border-style:solid;background:var(--brand,#1d4ed8);color:#ffffff}
.citation-popover-notice[data-citation-status="unattached_doc"]{background:rgba(59,130,246,.16);color:#bfdbfe;border:1px solid rgba(147,197,253,.28)}
.citation-popover-action.is-attach{color:#93c5fd}
`;
 document.head?.append(style);
}

export function questionCitationHTML(e,q,iconFn){
 ensureCitationStyles();
 const items=questionCitationItems(e,q);
 if(!items.length){
  const ico='<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5a3 3 0 0 0 4.2.3l2-2a3 3 0 0 0-4.2-4.3L7.3 4.7"/><path d="M9.5 6.5a3 3 0 0 0-4.2-.3l-2 2a3 3 0 0 0 4.2 4.3l1.2-1.2"/></svg>';
  return `<div class="question-citations" data-q-citations="${esc(q.id)}" data-source-status="unattached"><button type="button" data-action="source" class="source-link source-link-empty" data-id="${esc(q.id)}" data-source-status="unattached">${ico}<span>Chưa gắn nguồn</span></button></div>`;
 }
 const needsAttachOnly=items.every(item=>!item.docId);
 const chipsHtml=items.map((item,idx)=>{
  const locText=normalizeCitationPiece(`${item.locatorLabel}${item.refHint&&!String(item.locatorLabel||'').toLowerCase().includes(String(item.refHint||'').toLowerCase())?' · '+item.refHint:''}`);
  const ariaFull=`Trích dẫn ${idx+1} (${item.statusLabel}${item.basisLabel?' · '+item.basisLabel:''}): ${item.title} · Bản v${item.sourceVersion}`;
  return `<button type="button" class="source-link citation-chip${item.warning?' is-warning':''}" data-action="citation-popover" data-id="${esc(q.id)}" data-cit-index="${idx}" data-page="${item.page}" data-source-channel="${esc(item.channel)}" data-source-status="${esc(item.statusLabel)}" data-citation-status="${esc(item.resolutionStatus)}" data-source-version="${esc(item.sourceVersion)}" data-locator-kind="${esc(item.locatorKind)}" data-basis="${esc(item.basisKind)}"${item.docId?'':' data-missing-doc="1"'} aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(ariaFull)}" title="${esc(item.statusLabel+' · '+item.title+' · Bản v'+item.sourceVersion)}"><span class="citation-chip-status" data-channel="${esc(item.channel)}">${esc(item.statusLabel)}</span> <span class="citation-chip-loc">${esc(locText)}</span></button>`;
 }).join('');
 const attachBtnHtml=needsAttachOnly
  ?`<button type="button" class="source-link citation-attach-inline" data-action="citation-change-source" data-id="${esc(q.id)}" data-missing-doc="1" title="Gắn tệp hoặc bài SGK đối chiếu cho câu này">Gắn tài liệu nguồn</button>`
  :'';
 return `<div class="question-citations" data-q-citations="${esc(q.id)}" data-source-status="${esc(items[0].channel)}">${chipsHtml}${attachBtnHtml}</div>`;
}

function ensurePopover(){
 if(popoverEl?.isConnected)return popoverEl;
 popoverEl=document.createElement('div');
 popoverEl.className='citation-popover';
 popoverEl.setAttribute('role','dialog');
 popoverEl.setAttribute('aria-label','Chi tiết nguồn trích dẫn');
 popoverEl.hidden=true;
 popoverEl.addEventListener('pointerenter',()=>{clearTimeout(closeTimer);});
 popoverEl.addEventListener('pointerleave',()=>{if(!pinned)scheduleClose();});
 document.body.append(popoverEl);
 return popoverEl;
}

export function closeCitationPopover(restoreFocus=false){
 clearTimeout(openTimer);
 clearTimeout(closeTimer);
 if(activeChip){
  activeChip.setAttribute('aria-expanded','false');
  activeChip.classList.remove('is-open');
  if(restoreFocus&&activeChip.isConnected)activeChip.focus({preventScroll:true});
 }
 activeChip=null;
 pinned=false;
 if(popoverEl)popoverEl.hidden=true;
}

function scheduleClose(){
 clearTimeout(closeTimer);
 closeTimer=setTimeout(()=>{if(!pinned)closeCitationPopover(false);},180);
}

function positionPopover(chip,pop){
 const rect=chip.getBoundingClientRect();
 const vw=window.innerWidth,vh=window.innerHeight;
 pop.style.visibility='hidden';
 pop.style.maxHeight='';
 pop.style.overflowY='';
 pop.hidden=false;
 const popRect=pop.getBoundingClientRect();
 const margin=10;
 const hdrBottom=document.querySelector('header.top')?.getBoundingClientRect()?.bottom||0;
 const minTop=Math.max(margin,hdrBottom>0?Math.round(hdrBottom)+8:margin);
 let left=rect.left;
 if(left+popRect.width>vw-margin)left=vw-popRect.width-margin;
 left=Math.max(margin,left);
 const spaceBelow=Math.max(0,vh-rect.bottom-margin-8);
 const spaceAbove=Math.max(0,rect.top-minTop-8);
 const placeAbove=spaceBelow<popRect.height&&spaceAbove>spaceBelow;
 const avail=placeAbove?spaceAbove:spaceBelow;
 const shownHeight=popRect.height>avail&&avail>=160?(pop.style.maxHeight=Math.round(avail)+'px',pop.style.overflowY='auto',Math.round(avail)):popRect.height;
 const top=placeAbove?Math.max(minTop,rect.top-shownHeight-8):Math.max(minTop,Math.min(vh-shownHeight-margin,rect.bottom+8));
 pop.style.left=Math.round(left)+'px';
 pop.style.top=Math.round(top)+'px';
 pop.style.visibility='';
}

export function openCitationItemPopover(chip,item,context,{pin=false,questionId=''}={}){
 if(!chip||!item||!context)return false;
 clearTimeout(openTimer);
 clearTimeout(closeTimer);
 if(activeChip&&activeChip!==chip){
  activeChip.setAttribute('aria-expanded','false');
  activeChip.classList.remove('is-open');
 }
 activeChip=chip;
 pinned=pin;
 chip.setAttribute('aria-expanded','true');
 chip.classList.add('is-open');
 const pop=ensurePopover();
 const verText=item.currentVersion&&item.currentVersion!==item.sourceVersion
  ?`Bản v${item.sourceVersion} → v${item.currentVersion}`
  :`Bản v${item.sourceVersion}`;
 const metaBar=`<div class="citation-popover-meta"><span class="citation-popover-status" data-channel="${esc(item.channel)}">${esc(item.statusLabel)}</span>${item.basisLabel?`<span class="citation-popover-basis" data-basis="${esc(item.basisKind)}">${esc(item.basisLabel)}</span>`:''}<span class="citation-popover-ver">${esc(verText)}</span></div>`;
 const pageTag=item.pageTag||`Trang ${item.page}${item.refHint?' · '+item.refHint:''}`;
 const hasDoc=Boolean(item.docId);
 const primaryAction=hasDoc
  ?`<button type="button" class="citation-popover-action" data-action="citation-open-source" data-id="${esc(questionId)}" data-doc="${esc(item.docId)}" data-page="${item.page}" data-cit-index="${item.index}" data-version="${esc(item.sourceVersion)}" data-location="${esc(item.location||'')}" data-quote="${esc(String(item.quote||''))}">Xem nguồn</button>`
  :(questionId?`<button type="button" class="citation-popover-action is-attach" data-action="citation-change-source" data-id="${esc(questionId)}" data-missing-doc="1">Gắn tài liệu nguồn</button>`:`<span class="citation-popover-hint">Chưa gắn tệp nguồn</span>`);
 const qActions=questionId
  ?(hasDoc
   ?`<button type="button" class="citation-popover-subaction" data-action="citation-change-source" data-id="${esc(questionId)}">Đổi nguồn</button><button type="button" class="citation-popover-subaction is-danger" data-action="citation-detach-source" data-id="${esc(questionId)}">Bỏ nguồn</button>`
   :`<button type="button" class="citation-popover-subaction is-danger" data-action="citation-detach-source" data-id="${esc(questionId)}">Bỏ nguồn</button>`)
  :'';
 pop.innerHTML=`${metaBar}<div class="citation-popover-title">${esc(item.title)}</div><div class="citation-popover-body">${item.bodyHtml}${item.notice?`<p class="citation-popover-notice" data-citation-status="${esc(item.resolutionStatus)}">${esc(item.notice)}</p>`:''}</div><div class="citation-popover-foot"><span class="citation-popover-page">${esc(pageTag)}</span><div class="citation-popover-actions">${primaryAction}${qActions}</div></div>`;
 positionPopover(chip,pop);
 const markEl=pop.querySelector('.citation-popover-body mark');
 if(markEl)markEl.scrollIntoView?.({block:'center',behavior:'auto'});
 return true;
}

export function openCitationPopover(chip,context,{pin=false}={}){
 if(!chip||!context)return false;
 const q=context.qget?.(chip.dataset.id);
 const e=context.exam?.();
 if(!q||!e)return false;
 const item=questionCitationItems(e,q,{index:Number(chip.dataset.citIndex)||0})[0];
 if(!item)return false;
 return openCitationItemPopover(chip,item,context,{pin,questionId:q.id});
}

export function enhanceOpenedSourceDialog(e,q,item,docRef=typeof document!=='undefined'?document:null){
 if(!docRef||!item)return false;
 const dlg=docRef.querySelector('#dialog[open]')||docRef.querySelector('#dialog');
 if(!dlg)return false;
 const modalBody=dlg.querySelector('.modal-body')||dlg;
 const doc=(e?.docs||[]).find(d=>d.id===item.docId)||null;
 const existingMeta=modalBody.querySelector('.citation-viewer-meta');
 if(existingMeta)existingMeta.remove();
 const verText=item.currentVersion&&item.currentVersion!==item.sourceVersion
  ?`Trích dẫn bản v${item.sourceVersion} · Tài liệu hiện tại v${item.currentVersion}`
  :`Bản v${item.sourceVersion}`;
 const metaHtml=`<div class="citation-viewer-meta" data-citation-status="${esc(item.resolutionStatus)}" data-source-channel="${esc(item.channel)}"><span class="pill source-channel-badge" data-channel="${esc(item.channel)}">${esc(item.statusLabel)}</span>${item.basisLabel?`<span class="pill">${esc(item.basisLabel)}</span>`:''}<span class="pill">${esc(item.pageTag||'Trang '+item.page)}</span><span class="pill">${esc(verText)}</span></div>${item.warning&&item.notice?`<div class="alert citation-viewer-alert" role="alert" data-citation-status="${esc(item.resolutionStatus)}">${esc(item.notice)}</div>`:''}`;
 const jumpBar=modalBody.querySelector('.source-jump-bar');
 if(jumpBar)jumpBar.insertAdjacentHTML('afterend',metaHtml);
 else modalBody.insertAdjacentHTML('afterbegin',metaHtml);

 if(item.resolutionStatus==='matched'&&item.quote&&doc&&!modalBody.querySelector('#citation-jump-target')){
  const pageObj=documentPages(doc).find(p=>Number(p.number)===Number(item.page))||null;
  const pageText=String(pageObj?.text??doc.text??'');
  if(pageText){
   const highlighted=highlightCitationPassageHTML(pageText,item.quote);
   if(highlighted.matched){
    const anchor=modalBody.querySelector('.source-text-layout,.scan-layout');
    const previewHtml=`<div class="source-preview source-page-viewer citation-ui05-viewer" data-active-page="${esc(item.page)}" data-citation-status="${esc(item.resolutionStatus)}">${highlighted.html}</div>`;
    if(anchor)anchor.insertAdjacentHTML('beforebegin',previewHtml);
    else modalBody.insertAdjacentHTML('beforeend',previewHtml);
   }
  }
 }

 if(q?.id){
  let foot=modalBody.querySelector('.modal-foot');
  if(!foot){
   foot=docRef.createElement('div');
   foot.className='modal-foot';
   modalBody.append(foot);
  }
  if(!foot.querySelector('[data-action="citation-change-source"]')){
   foot.insertAdjacentHTML('afterbegin',`<button type="button" data-action="citation-change-source" data-id="${esc(q.id)}">Đổi nguồn câu này</button><button type="button" class="danger" data-action="citation-detach-source" data-id="${esc(q.id)}">Bỏ nguồn câu này</button>`);
  }
 }

 const jumpTarget=modalBody.querySelector('#citation-jump-target');
 if(jumpTarget){
  setTimeout(()=>{jumpTarget.scrollIntoView?.({block:'center',behavior:'smooth'});},40);
 }
 return true;
}

function openChangeSourceModal(q,e,context){
 if(!q||!e||!context)return;
 const docs=Array.isArray(e.docs)?e.docs:[];
 if(!docs.length){
  context.modal('Chưa có nguồn tài liệu trong đề',`<div class="alert" role="status" data-missing-source-question>Đề này chưa có tài liệu nguồn để gắn cho câu hỏi. Thầy cô có thể chọn bài SGK, tải tệp lên hoặc tiếp tục soạn không cần gắn nguồn.</div><div class="modal-foot"><button type="button" data-action="lesson-sources">Chọn bài SGK</button><button type="button" data-action="import-doc" class="primary">Tải tài liệu từ máy</button><button type="button" data-action="close">Tiếp tục không gắn nguồn</button></div>`);
  return;
 }
 const docOptions=docs.map(d=>{
  const st=classifySourceOrigin(d,null,'');
  return `<option value="${esc(d.id)}" ${q.source?.docId===d.id?'selected':''}>[${esc(st.label)}] ${esc(d.name)} (v${Number(d.version)||1})</option>`;
 }).join('');
 const hasCurrentSource=Boolean(q.source?.docId||q.source?.location||q.source?.quote||(Array.isArray(q.evidence)&&q.evidence.length));
 const activeDoc=docs.find(d=>d.id===q.source?.docId)||docs[0]||null;
 const initialPage=resolveSourcePageNumber(activeDoc,q.source?.page);
 context.modal('Đổi / gắn nguồn cho câu hỏi',`<form id="quick-attach-source-form" data-id="${esc(q.id)}" data-ui05-source-form="1"><label>Chọn tài liệu có trong đề<select name="docId" required>${docOptions}</select></label><div class="grid2"><div><label>Số trang / bài<input name="page" type="number" min="1" max="9999" value="${initialPage}"></label></div><div><label>Đoạn / bài tập / câu tham chiếu<input name="location" maxlength="180" placeholder="Ví dụ: Bài tập mẫu 2 · Đoạn kiến thức" value="${esc(formatChapterLessonLocation(q.source))}"></label></div></div><label>Đoạn trích dẫn (tô sáng khi mở nguồn)<textarea name="quote" rows="3" maxlength="1200" placeholder="Dán đoạn căn cứ để hiển thị khi rê chuột và tô sáng khi bấm mở trang…">${esc(q.source?.quote||q.evidence?.[0]?.quote||'')}</textarea></label><div class="modal-foot"><button type="button" data-action="lesson-sources">Chọn bài SGK</button><button type="button" data-action="import-doc">Thêm tài liệu mới</button>${hasCurrentSource?`<button type="button" class="danger" data-action="citation-detach-source" data-id="${esc(q.id)}">Bỏ nguồn câu này</button>`:''}<button type="submit" class="primary">Lưu nguồn</button></div></form>`);
 const form=document.querySelector('#dialog #quick-attach-source-form[data-ui05-source-form="1"]');
 form?.addEventListener('submit',ev=>{
  ev.preventDefault();
  ev.stopPropagation();
  const fd=new FormData(form);
  const docId=String(fd.get('docId')||'');
  const curExam=context.exam?.();
  const targetDoc=curExam?.docs?.find(d=>d.id===docId);
  if(!targetDoc)return;
  const srcPage=resolveSourcePageNumber(targetDoc,fd.get('page'));
  const loc=String(fd.get('location')||'').trim()||`${sourcePageLabel(targetDoc,srcPage)} · ${targetDoc.name}`;
  const quote=String(fd.get('quote')||'').trim();
  const docVersion=Number(targetDoc.version)||1;
  context.change('Đổi nguồn cho câu hỏi',cur=>{
   const targetQ=cur.questions.find(item=>item.id===q.id);
   if(!targetQ)return;
   targetQ.source={docId:targetDoc.id,version:docVersion,page:srcPage,location:loc,...(quote?{quote}:{})};
   targetQ.evidence=quote?[{sourceId:targetDoc.id,sourceVersion:docVersion,locator:{kind:'page',index:srcPage},location:loc,quote}]:[];
   touch(targetQ);
   check(cur,targetQ);
  });
  document.querySelector('#dialog')?.close?.();
  context.toast?.('Đã cập nhật nguồn cho câu hỏi.');
 });
}

export function handleCitationAction(action,node,context){
 if(action==='citation-popover'){
  if(activeChip===node&&pinned&&popoverEl&&!popoverEl.hidden){
   closeCitationPopover(false);
   return true;
  }
  openCitationPopover(node,context,{pin:true});
  return true;
 }
 if(action==='chat-citation-jump'){
  if(activeChip===node&&pinned&&popoverEl&&!popoverEl.hidden){
   closeCitationPopover(false);
   return true;
  }
  const e=context?.exam?.();
  if(!e)return true;
  const chatDocId=node.dataset.doc||'';
  const chatDoc=(Array.isArray(e.docs)?e.docs:[]).find(d=>d.id===chatDocId)||null;
  const ev={
   sourceId:chatDocId,
   sourceVersion:Number(node.dataset.version)||1,
   locator:{kind:'page',index:resolveSourcePageNumber(chatDoc,node.dataset.page)},
   location:node.dataset.location||'',
   quote:node.dataset.quote||'',
  };
  const item=citationItemFromEvidence(e,ev,{index:Math.max(0,(Number(node.dataset.marker)||1)-1)});
  openCitationItemPopover(node,item,context,{pin:true,questionId:''});
  return true;
 }
 if(action==='citation-open-source'){
  const qid=node.dataset.id||'';
  const docId=node.dataset.doc||'';
  const e=context.exam?.();
  const openDoc=(Array.isArray(e?.docs)?e.docs:[]).find(d=>d.id===docId)||null;
  const q=qid?context.qget?.(qid):null;
  const rawPage=node.dataset.page;
  const isCatalogNoPage=Boolean((rawPage==='0'||rawPage===''||rawPage==null)&&(openDoc?.catalog||openDoc?.sourceOrigin==='lesson_catalog'||q?.source?.catalog));
  const page=isCatalogNoPage?0:resolveSourcePageNumber(openDoc,rawPage);
  const quote=node.dataset.quote||'';
  const location=node.dataset.location||'';
  const version=Number(node.dataset.version)||1;
  const citIndex=Number(node.dataset.citIndex)||0;
  closeCitationPopover(false);
  if(qid)context.setSelected?.(qid);
  const candidate=q?.evidence?.[citIndex];
  const identifies=ev=>String(ev?.sourceId||ev?.docId||'')===docId&&Number(ev?.locator?.index||ev?.locator?.page||ev?.page||1)===page&&Number(ev?.sourceVersion||ev?.version||1)===version&&String(ev?.quote||'')===quote;
  const resolvedIndex=candidate&&identifies(candidate)?citIndex:(q?.evidence||[]).findIndex(identifies);
  const selected=e&&q?questionCitationItems(e,q,{index:resolvedIndex>=0?resolvedIndex:citIndex})[0]:null;
  if(q&&(!selected||selected.docId!==docId||Number(selected.page)!==page||Number(selected.sourceVersion)!==version||selected.quote!==quote)){
   context.toast?.('Trích dẫn đã thay đổi. Hãy mở lại nhãn nguồn của câu hỏi.');return true;
  }
  const item=(selected&&selected.docId===docId&&Number(selected.page)===page&&Number(selected.sourceVersion)===version?selected:null)||(e&&docId?citationItemFromEvidence(e,{sourceId:docId,sourceVersion:version,locator:isCatalogNoPage?{kind:'catalog',index:0}:{kind:'page',index:page},location,quote},{index:citIndex}):null);
  if(item&&item.resolutionStatus==='source_missing'){
   context.modal('Nguồn trích dẫn không còn trong đề',`<div class="alert" role="alert" data-citation-status="source_missing">${esc(item.notice||'Tài liệu gốc đã bị gỡ hoặc thay thế.')}</div>${item.quote?`<blockquote class="matched-quote"><b>Đoạn trích đã lưu (Bản v${esc(item.sourceVersion)} · ${esc(item.pageTag||'Trang '+item.page)}):</b><br>${esc(item.quote)}</blockquote>`:''}<p class="hint">Chọn một nguồn khác trong đề, nạp tài liệu mới, hoặc bỏ gắn nguồn để tiếp tục soạn.</p><div class="modal-foot">${q?`<button type="button" class="primary" data-action="citation-change-source" data-id="${esc(q.id)}">Chọn / đổi nguồn khác</button>`:''}<button type="button" data-action="lesson-sources">Chọn bài SGK</button><button type="button" data-action="import-doc">Tải tệp mới</button>${q?`<button type="button" class="danger" data-action="citation-detach-source" data-id="${esc(q.id)}">Bỏ nguồn &amp; tiếp tục</button>`:''}</div>`);
   return true;
  }
  const proxy=document.createElement('button');
  proxy.dataset.id=qid;
  if(docId)proxy.dataset.doc=docId;
  if(page>=1)proxy.dataset.page=String(page);
  proxy.dataset.quote=item ? (item.resolutionStatus==='matched' ? item.quote : '') : quote;
  const openSequence=++citationOpenSequence;
  Promise.resolve(context.act?.('source',proxy)).then(()=>{
   if(openSequence===citationOpenSequence&&context.exam?.()?.id===e?.id&&item&&document.querySelector('#dialog .modal-body')?.dataset.sourceDoc===item.docId)enhanceOpenedSourceDialog(context.exam?.(),q,item);
  }).catch(error=>{if(openSequence===citationOpenSequence)context.toast?.(error?.message||'Chưa mở được nguồn trích dẫn.');});
  return true;
 }
 if(action==='citation-change-source'){
  const qid=node.dataset.id||context.getSelected?.()||'';
  closeCitationPopover(false);
  const e=context.exam?.();
  const q=qid?context.qget?.(qid):null;
  if(q&&e)openChangeSourceModal(q,e,context);
  return true;
 }
 if(action==='citation-detach-source'){
  const qid=node.dataset.id||context.getSelected?.()||'';
  closeCitationPopover(false);
  if(!qid||!context?.change)return true;
  context.change('Bỏ nguồn của câu hỏi',cur=>{
   const target=cur.questions.find(item=>item.id===qid);
   if(!target)return;
   target.source=null;
   if(Array.isArray(target.evidence))target.evidence=[];
   touch(target);
   check(cur,target);
  });
  document.querySelector('#dialog')?.close?.();
  context.toast?.('Đã bỏ nguồn gắn với câu hỏi (có thể hoàn tác).');
  return true;
 }
 return false;
}

export function mountCitationPopovers(context){
 ctxRef=context;
 const nextExamId=String(context?.exam?.()?.id||'');
 if(mountedExamId&&nextExamId&&mountedExamId!==nextExamId){
  closeCitationPopover(false);
 }
 mountedExamId=nextExamId;
 if(bound)return;
 bound=true;
 document.addEventListener('pointerenter',ev=>{
  const chip=ev.target?.closest?.('.citation-chip[data-action="citation-popover"]');
  if(!chip||!ctxRef||chip.contains(ev.relatedTarget))return;
  clearTimeout(closeTimer);
  if(pinned&&activeChip===chip)return;
  clearTimeout(openTimer);
  openTimer=setTimeout(()=>openCitationPopover(chip,ctxRef,{pin:false}),90);
 },true);
 document.addEventListener('pointerleave',ev=>{
  const chip=ev.target?.closest?.('.citation-chip[data-action="citation-popover"]');
  if(!chip||chip.contains(ev.relatedTarget))return;
  clearTimeout(openTimer);
  if(!pinned)scheduleClose();
 },true);
 document.addEventListener('pointerdown',ev=>{
  if(popoverEl?.hidden)return;
  if(ev.target?.closest?.('.citation-popover,.citation-chip,.chat-citation-marker'))return;
  closeCitationPopover(false);
 },true);
 document.addEventListener('keydown',ev=>{
  if(ev.key==='Escape'&&popoverEl&&!popoverEl.hidden){
   ev.preventDefault();
   ev.stopPropagation();
   closeCitationPopover(true);
  }
 },true);
 document.addEventListener('scroll',()=>{if(!popoverEl?.hidden&&activeChip?.isConnected&&!pinned)positionPopover(activeChip,popoverEl);},true);
 window.addEventListener('resize',()=>{if(!popoverEl?.hidden)closeCitationPopover(false);},{passive:true});
}
