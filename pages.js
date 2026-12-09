// Page layout moves existing nodes; it never clones an editor or changes document data.
export function packHeights(heights,capacity){const pages=[[]];let used=0;for(let i=0;i<heights.length;i++){const h=heights[i];if(used+h>capacity&&pages.at(-1).length){pages.push([]);used=0;}pages.at(-1).push(i);used+=h;}return pages;}
let paper=null,flow=[],queued=0,layingOut=false,ctx=null,deferredLayout=false,deferredTimer=null,lastPaperInputAt=0,isEditorComposing=false;
const $=s=>document.querySelector(s);
const ACTIVE_EDITOR_SEL='.paper .ProseMirror, .paper .stem-editor, .paper .rich-field-editor, #paper .ProseMirror, .paper input, .paper textarea, .paper select';
const isPaperEditorTarget=target=>Boolean(target?.closest?.(ACTIVE_EDITOR_SEL)||(paper&&target&&paper.contains?.(target)&&target.closest?.('.ProseMirror, .stem-editor, .rich-field-editor, input, textarea, select')));
function scheduleDeferredLayout(delay=1200){
 deferredLayout=true;
 clearTimeout(deferredTimer);
 deferredTimer=setTimeout(()=>{
  if(!deferredLayout)return;
  const active=typeof document!=='undefined'?document.activeElement:null;
  const editingActive=Boolean(isPaperEditorTarget(active));
  const recentlyTyped=Date.now()-lastPaperInputAt<800;
  if(recentlyTyped||(editingActive&&isEditorComposing)){
   scheduleDeferredLayout(600);
   return;
  }
  deferredLayout=false;
  layoutPages(true);
 },delay);
}
export function shouldDeferPageLayout(activeEl=typeof document!=='undefined'?document.activeElement:null,paperEl=paper){
 const editor=activeEl?.closest?.(ACTIVE_EDITOR_SEL)||(paperEl&&activeEl&&paperEl.contains?.(activeEl)?activeEl.closest?.('.ProseMirror, .stem-editor, .rich-field-editor'):null);
 if(!editor)return false;
 const body=editor.closest?.('.document-page > .page-content, .page-content');
 if(!body||!paperEl)return true;
 const capacity=Number(getComputedStyle(paperEl).getPropertyValue('--page-content-height').replace('px',''))||1040;
 return (body.scrollHeight||0)<=capacity+80;
}
export const isLayoutDeferred=()=>deferredLayout;
function page(){const sheet=document.createElement('section');sheet.className='document-page';sheet.setAttribute('aria-label','Trang tài liệu');const body=document.createElement('div');body.className='page-content';const number=document.createElement('div');number.className='page-number';sheet.append(body,number);paper.append(sheet);return body;}
function rowTable(body,header){let table=body.lastElementChild;if(!table?.classList.contains('page-rubric-table')){table=document.createElement('table');table.className='full-rubric-table page-rubric-table';if(header)table.append(header.cloneNode(true));table.append(document.createElement('tbody'));body.append(table);}return table;}
function questionUnits(node){
 const capacity=Number(getComputedStyle(paper).getPropertyValue('--page-content-height').replace('px',''))||1040;
 if(node.getBoundingClientRect().height<=capacity)return [{node}];
 const children=[...node.children],options=children.find(n=>n.classList.contains('options'));
 if(!options||!options.children.length){
  const answer=children.find(n=>n.classList.contains('answer-area'));
  if(!answer)return [{node}];
  const continuation=document.createElement('section');continuation.className='question-continuation question-end';continuation.dataset.q=node.dataset.q;
  for(const child of children.slice(children.indexOf(answer)))continuation.append(child);
  node.classList.add('question-start');return [{node},{node:continuation}];
 }
 const optionNodes=[...options.children],tail=children.slice(children.indexOf(options)+1);
 const columns=Math.max(1,getComputedStyle(options).gridTemplateColumns.split(' ').filter(Boolean).length);
 const units=[{node}],make=()=>{const fragment=document.createElement('section');fragment.className='question-continuation';fragment.dataset.q=node.dataset.q;return fragment;};
 options.remove();tail.forEach(n=>n.remove());
 for(let i=0;i<optionNodes.length;i+=columns){const fragment=make(),container=options.cloneNode(false);container.append(...optionNodes.slice(i,i+columns));fragment.append(container);units.push({node:fragment});}
 // Keep source/status alongside the final option rather than alone at page top.
 let last=units.at(-1).node;
 for(const child of tail){if(child.classList.contains('answer-area')){last=make();units.push({node:last});}last.append(child);}
 units.at(-1).node.classList.add('question-end');node.classList.add('question-start');
 return units;
}
function collect(p){const result=[];p.querySelectorAll('.page-separator').forEach(n=>n.remove());for(const n of [...p.children]){if(n.matches('.paper-ribbon')){n.remove();continue;}if(n.matches('#marking-guide')){const table=n.querySelector('.full-rubric-table'),header=table?.querySelector('thead');if(!table){result.push({node:n,breakBefore:true});continue;}table.remove();result.push({node:n,breakBefore:true});let label='';for(const row of [...table.querySelectorAll('tbody>tr')]){const first=row.firstElementChild;if(first?.hasAttribute('rowspan')){label=first.textContent.trim();first.removeAttribute('rowspan');first.classList.add('rubric-label');}else{const cell=document.createElement('td');cell.className='rubric-label continuation-label';cell.textContent=label;row.prepend(cell);}row.dataset.questionLabel=label;result.push({node:row,row:true,header});}continue;}if(n.classList.contains('question')){const units=questionUnits(n);units[0].breakBefore=!!ctx?.exam?.()?.questions?.find(q=>q.id===n.dataset.q)?.pageBreak;result.push(...units);}else result.push({node:n});}return result;}
export function layoutPages(force=false){if(!paper?.isConnected||layingOut||document.querySelector('.inline-math-panel'))return;if(!force&&shouldDeferPageLayout(document.activeElement,paper)){scheduleDeferredLayout(1200);updatePageStatus();return;}if(queued&&typeof cancelAnimationFrame==='function'){cancelAnimationFrame(queued);queued=0;}deferredLayout=false;clearTimeout(deferredTimer);deferredTimer=null;layingOut=true;const scroll=$('.paper-scroll'),oldTop=scroll?.scrollTop||0,range=getSelection()?.rangeCount?getSelection().getRangeAt(0).cloneRange():null,active=document.activeElement,isField=active&&(active.tagName==='INPUT'||active.tagName==='TEXTAREA'),selStart=isField?(()=>{try{return active.selectionStart;}catch{return null;}})():null,selEnd=isField?(()=>{try{return active.selectionEnd;}catch{return null;}})():null;const scrollTop=scroll?.getBoundingClientRect().top||0;const visible=scroll?[...paper.querySelectorAll('.question')].find(n=>n.getBoundingClientRect().bottom>scrollTop+45):null,anchor=visible?{node:visible,y:visible.getBoundingClientRect().top}:null;
try{for(const unit of flow){if(unit.row){const cell=unit.node.firstElementChild;if(cell){cell.style.display='';cell.removeAttribute('rowspan');}}unit.node.remove();}paper.replaceChildren();let body=page(),items=0;const capacity=Number(getComputedStyle(paper).getPropertyValue('--page-content-height').replace('px',''))||1040;for(const unit of flow){if(unit.breakBefore&&items){body=page();items=0;}const append=()=>unit.row?rowTable(body,unit.header).lastElementChild.append(unit.node):body.append(unit.node);const hasQuestion=Boolean(body.querySelector('.question'));append();let measuredHeight=body.scrollHeight;const keepTeacherFirstQuestion=ctx?.isTeacher?.()&&!hasQuestion&&unit.node.classList?.contains('question')&&measuredHeight<=capacity+Math.max(380,Math.round(capacity*0.45));if(measuredHeight>capacity+2&&items&&!keepTeacherFirstQuestion){unit.node.remove();if(body.lastElementChild?.matches('.page-rubric-table')&&!body.lastElementChild.querySelector('tbody').children.length)body.lastElementChild.remove();body=page();items=0;append();measuredHeight=body.scrollHeight;}items++;if(measuredHeight>capacity+2&&!keepTeacherFirstQuestion)body.parentElement.classList.add('oversize-page');}for(const table of paper.querySelectorAll('.page-rubric-table')){let first=null,label=null,count=0;for(const row of table.querySelectorAll('tbody>tr')){const qLabel=row.dataset.questionLabel??'';if(!first||qLabel!==label){first=row.firstElementChild;label=qLabel;count=1;}else{if(row.firstElementChild)row.firstElementChild.style.display='none';count++;}if(first)first.rowSpan=count;}}const sheets=[...paper.querySelectorAll('.document-page')];sheets.forEach((n,i)=>{n.dataset.page=String(i+1);n.setAttribute('aria-label','Trang '+(i+1)+' / '+sheets.length);const numEl=n.querySelector('.page-number');if(numEl)numEl.textContent=(i+1)+' / '+sheets.length;});if(active?.isConnected&&paper.contains(active)){active.focus({preventScroll:true});if(active.closest('.ProseMirror')&&range&&range.startContainer.isConnected){try{const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}catch{}}else if(selStart!==null&&selEnd!==null&&typeof active.setSelectionRange==='function'){try{active.setSelectionRange(selStart,selEnd);}catch{}}}if(scroll){if(anchor?.node.isConnected)scroll.scrollTop=oldTop+anchor.node.getBoundingClientRect().top-anchor.y;else scroll.scrollTop=oldTop;}updatePageStatus();}finally{layingOut=false;}}
export function schedulePages(){if(queued)return;queued=typeof requestAnimationFrame==='function'?requestAnimationFrame(()=>{queued=0;layoutPages(false);}):0;}
export function updatePageStatus(){if(!paper?.isConnected)return;const scroll=$('.paper-scroll');if(!scroll)return;const sheets=[...paper.querySelectorAll('.document-page')],top=scroll.getBoundingClientRect().top+scroll.clientHeight*.3;let current=sheets.findIndex(n=>n.getBoundingClientRect().bottom>top)+1;if(current<1)current=sheets.length||1;const status=$('.studio-page-status');if(status)status.textContent='Trang '+current+' / '+(sheets.length||1);const nav=$('#page-jump');if(nav&&document.activeElement!==nav){nav.max=String(sheets.length);nav.value=String(current);}const total=$('#page-total');if(total)total.textContent='/ '+sheets.length;}
export function mountPages(context){ctx=context;paper=$('.paper');if(!paper)return;if(queued&&typeof cancelAnimationFrame==='function'){cancelAnimationFrame(queued);queued=0;}deferredLayout=false;isEditorComposing=false;lastPaperInputAt=0;clearTimeout(deferredTimer);deferredTimer=null;paper.classList.add('paginated-paper');const l=ctx?.exam?.()?.layout||{},sizes={A4:[210,297],A5:[148,210],Letter:[215.9,279.4],Legal:[215.9,355.6]},size=[...(sizes[l.paperSize]||sizes.A4)];if(l.orientation==='landscape')size.reverse();const clampMargin=v=>Math.max(5,Math.min(50,v)),px=96/25.4,rawDefaultMargin=Number(l.pageMargin)/px,margin=clampMargin(Number.isFinite(rawDefaultMargin)&&l.pageMargin!=null&&l.pageMargin!==''?rawDefaultMargin:18);const readMargin=key=>{const raw=l['margin'+key],num=Number(raw);return clampMargin(raw!=null&&String(raw).trim()!==''&&Number.isFinite(num)?num:margin);};const margins={Top:readMargin('Top'),Right:readMargin('Right'),Bottom:readMargin('Bottom'),Left:readMargin('Left')};for(const side of ['Top','Right','Bottom','Left'])paper.style.setProperty('--page-margin-'+side.toLowerCase(),margins[side]*px+'px');paper.style.setProperty('--page-width',size[0]*px+'px');paper.style.setProperty('--page-height',size[1]*px+'px');paper.style.setProperty('--page-color',/^#[0-9a-f]{6}$/i.test(l.pageColor||'')?l.pageColor:'#ffffff');paper.style.setProperty('--page-content-height',(size[1]-margins.Top-margins.Bottom)*px-32+'px');flow=collect(paper);layoutPages(true);const scroll=$('.paper-scroll');scroll?.addEventListener?.('scroll',updatePageStatus,{passive:true});paper.querySelectorAll('img').forEach(n=>{if(!n.complete)n.addEventListener('load',schedulePages,{once:true});});if(document.fonts?.status!=='loaded')document.fonts?.ready?.then?.(()=>{if(paper?.isConnected)schedulePages();});}
export function jumpPage(value){const n=Number(value);if(!Number.isInteger(n)||n<1)return;paper?.querySelector('[data-page="'+n+'"]')?.scrollIntoView({block:'start',behavior:'smooth'});}
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'&&typeof window!=='undefined'){
 document.addEventListener('keydown',ev=>{if(ev.key!=='Escape'&&isPaperEditorTarget(ev.target))lastPaperInputAt=Date.now();},true);
 document.addEventListener('input',ev=>{if(isPaperEditorTarget(ev.target))lastPaperInputAt=Date.now();},true);
 document.addEventListener('compositionstart',ev=>{if(isPaperEditorTarget(ev.target)){isEditorComposing=true;lastPaperInputAt=Date.now();}},true);
 document.addEventListener('compositionupdate',ev=>{if(isPaperEditorTarget(ev.target)){isEditorComposing=true;lastPaperInputAt=Date.now();}},true);
 document.addEventListener('compositionend',ev=>{isEditorComposing=false;if(isPaperEditorTarget(ev.target))lastPaperInputAt=Date.now();},true);
 document.addEventListener('editor-content-changed',schedulePages);
 document.addEventListener('focusout',ev=>{isEditorComposing=false;if(!deferredLayout||!paper?.isConnected)return;const next=ev.relatedTarget;if(next&&next.closest?.(ACTIVE_EDITOR_SEL))return;requestAnimationFrame(()=>{if(!deferredLayout||!paper?.isConnected)return;if(document.activeElement?.closest?.(ACTIVE_EDITOR_SEL))return;deferredLayout=false;clearTimeout(deferredTimer);layoutPages(true);});});
 window.addEventListener('resize',schedulePages);
}
