import {esc} from './core.js';
import {resolveCitationContext} from './citation-context.js';

let popoverEl=null,activeChip=null,pinned=false,openTimer=0,closeTimer=0,bound=false,ctxRef=null;

function buildCitationOptions(e,q){
 return {
  currentSource:q?.source,
  questionVersion:q?.v,
  currentQuoteText:q?.quote?e?.quote?.text:undefined,
  chosenQuoteId:q?.quote?e?.quote?.chosen:undefined,
 };
}

function buildFallbackQuote(doc,source){
 const page=Number(source?.page)||1;
 const pageText=doc?.pages?.find(p=>p.number===page)?.text;
 const snippet=pageText||doc?.text||'';
 return source?.quote||snippet.slice(0,220)||source?.location||'';
}

function compactRefTag(location){
 const raw=String(location||'').trim();
 if(!raw)return '';
 const m=raw.match(/(?:câu|bài|mục|đoạn|phần)\s*[\dA-Za-z.]+/i);
 if(m)return m[0].slice(0,22);
 return '';
}

export function questionCitationItems(e,q){
 if(!q)return [];
 const docs=Array.isArray(e?.docs)?e.docs:[];
 const opts=buildCitationOptions(e,q);
 if(Array.isArray(q.evidence)&&q.evidence.length){
  return q.evidence.map((ev,index)=>{
   const resolved=resolveCitationContext(ev,docs,opts);
   const doc=docs.find(d=>d.id===resolved.sourceId);
   const page=resolved.locator?.kind==='page'?Number(resolved.locator.index)||1:Number(q.source?.page)||1;
   const refHint=compactRefTag(q.source?.location);
   const bodyHtml=resolved.contextHtml||(resolved.quote?`<p>${esc(resolved.quote)}</p>`:`<p>${esc(doc?.text?.slice(0,280)||resolved.label)}</p>`);
   return {
    index,
    title:resolved.label||'Tài liệu nguồn',
    bodyHtml,
    notice:resolved.notice||'',
    warning:resolved.status!=='matched'&&Boolean(resolved.notice),
    docId:resolved.sourceId||'',
    page,
    quote:resolved.quote||ev.quote||'',
    refHint,
   };
  });
 }
 if(q.source?.docId||q.source?.quote||q.source?.location){
  const doc=docs.find(d=>d.id===q.source?.docId);
  const page=Number(q.source?.page)||1;
  const refHint=compactRefTag(q.source?.location);
  const parsedVer=Number(q.source?.version);
  const srcVer=Number.isFinite(parsedVer)&&parsedVer>=1?parsedVer:1;
  if(q.source?.docId||q.source?.quote){
   const resolved=resolveCitationContext({
    sourceId:q.source?.docId||'unknown',
    sourceVersion:srcVer,
    locator:{kind:'page',index:page},
    quote:buildFallbackQuote(doc,q.source),
   },docs,{...opts,currentSource:q.source?.docId?q.source:undefined});
   const fallbackText=q.source?.location||doc?.pages?.find(p=>p.number===page)?.text?.slice(0,280)||doc?.text?.slice(0,280)||'';
   const title=q.source?.location&&doc?.name&&!resolved.label.includes(q.source.location)?`${doc.name} · ${q.source.location}`:resolved.label;
   const bodyHtml=resolved.contextHtml||(resolved.quote?`<p>${esc(resolved.quote)}</p>`:`<p>${esc(fallbackText||'Nguồn đã gắn với câu hỏi.')}</p>`);
   return [{
    index:0,
    title,
    bodyHtml,
    notice:resolved.status==='quote_mismatch'&&!q.source?.quote?'':(resolved.notice||''),
    warning:Boolean(resolved.notice)&&!(resolved.status==='quote_mismatch'&&!q.source?.quote),
    docId:q.source?.docId||'',
    page,
    quote:resolved.quote||q.source?.quote||'',
    refHint,
   }];
  }
  return [{
   index:0,
   title:q.source.location,
   bodyHtml:`<p>Vị trí tham chiếu: ${esc(q.source.location)}</p>`,
   notice:'',
   warning:false,
   docId:'',
   page,
   quote:'',
   refHint,
  }];
 }
 return [];
}

export function questionCitationHTML(e,q,iconFn){
 const items=questionCitationItems(e,q);
 if(!items.length){
  const ico='<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5a3 3 0 0 0 4.2.3l2-2a3 3 0 0 0-4.2-4.3L7.3 4.7"/><path d="M9.5 6.5a3 3 0 0 0-4.2-.3l-2 2a3 3 0 0 0 4.2 4.3l1.2-1.2"/></svg>';
  return `<div class="question-citations" data-q-citations="${esc(q.id)}"><button type="button" data-action="source" class="source-link source-link-empty" data-id="${esc(q.id)}">${ico}<span>Chưa gắn nguồn</span></button></div>`;
 }
 return `<div class="question-citations" data-q-citations="${esc(q.id)}">${items.map((item,idx)=>{
  const chipLabel=`Tr. ${item.page}${item.refHint?' · '+item.refHint:''}`;
  return `<button type="button" class="source-link citation-chip${item.warning?' is-warning':''}" data-action="citation-popover" data-id="${esc(q.id)}" data-cit-index="${idx}" data-page="${item.page}" aria-haspopup="dialog" aria-expanded="false" aria-label="Trích dẫn ${idx+1}: ${esc(item.title)}" title="${esc(item.title)}">${esc(chipLabel)}</button>`;
 }).join('')}</div>`;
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
 pop.hidden=false;
 const popRect=pop.getBoundingClientRect();
 const margin=10;
 let left=rect.left;
 if(left+popRect.width>vw-margin)left=vw-popRect.width-margin;
 left=Math.max(margin,left);
 const spaceBelow=vh-rect.bottom-margin;
 const spaceAbove=rect.top-margin;
 const placeAbove=spaceBelow<popRect.height&&spaceAbove>spaceBelow;
 const top=placeAbove?Math.max(margin,rect.top-popRect.height-8):Math.min(vh-popRect.height-margin,rect.bottom+8);
 pop.style.left=Math.round(left)+'px';
 pop.style.top=Math.round(top)+'px';
 pop.style.visibility='';
}

export function openCitationPopover(chip,context,{pin=false}={}){
 if(!chip||!context)return false;
 const q=context.qget?.(chip.dataset.id);
 const e=context.exam?.();
 if(!q||!e)return false;
 const items=questionCitationItems(e,q);
 const item=items[Number(chip.dataset.citIndex)||0];
 if(!item)return false;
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
 const pageTag=`Trang ${item.page}${item.refHint?' · '+item.refHint:''}`;
 pop.innerHTML=`<div class="citation-popover-title">${esc(item.title)}</div><div class="citation-popover-body">${item.bodyHtml}${item.notice?`<p class="citation-popover-notice">${esc(item.notice)}</p>`:''}</div><div class="citation-popover-foot"><span class="citation-popover-page">${esc(pageTag)}</span><button type="button" class="citation-popover-action" data-action="citation-open-source" data-id="${esc(q.id)}" data-doc="${esc(item.docId)}" data-page="${item.page}" data-quote="${esc(String(item.quote||'').slice(0,320))}">Xem nguồn</button></div>`;
 positionPopover(chip,pop);
 return true;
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
 if(action==='citation-open-source'){
  const qid=node.dataset.id||'';
  const docId=node.dataset.doc||'';
  const page=Number(node.dataset.page)||1;
  const quote=node.dataset.quote||'';
  closeCitationPopover(false);
  if(qid)context.setSelected?.(qid);
  const proxy=document.createElement('button');
  proxy.dataset.id=qid;
  if(docId)proxy.dataset.doc=docId;
  proxy.dataset.page=String(page);
  if(quote)proxy.dataset.quote=quote;
  void context.act?.('source',proxy);
  return true;
 }
 return false;
}

export function mountCitationPopovers(context){
 ctxRef=context;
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
  if(ev.target?.closest?.('.citation-popover,.citation-chip'))return;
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
