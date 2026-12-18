import {esc} from '../assets/ui/core.js';
import {chatLoadingHTML} from './chat-feedback.js';
const expanded=new Map(),mounted=new WeakSet();
export function mountProcessingDetails(root){
 if(!root||mounted.has(root)||typeof root.addEventListener!=='function')return;
 mounted.add(root);
 root.addEventListener('toggle',event=>{
  const key=event.target?.dataset?.aiProgressKey;
  if(key)expanded.set(key,Boolean(event.target.open));
 },true);
}
export function processingLogHTML(items){
 const list=Array.isArray(items)?items:[];
 return `<ol class="processing-event-list">${list.filter(Boolean).map(item=>`<li>${esc(item)}</li>`).join('')}</ol>`;
}
export function processingDetailsHTML(opts){
 const {key='progress',label='',running=false,meta='',content='',hideSummarySpinner=false}=opts||{};
 const safeKey=String(key??'progress');
 if(!expanded.has(safeKey)){
  expanded.set(safeKey,false);
  if(expanded.size>100)expanded.delete(expanded.keys().next().value);
 }
 return `<details class="ai-progress-details" data-ai-progress-key="${esc(safeKey)}"${expanded.get(safeKey)?' open':''}><summary>${running&&!hideSummarySpinner?chatLoadingHTML:''}<span class="ai-progress-label">${esc(label||'Tiến độ xử lý')}</span>${meta?`<span class="ai-progress-meta">${esc(meta)}</span>`:''}<span class="ai-progress-chevron" aria-hidden="true"></span></summary><div class="ai-progress-content">${content}</div></details>`;
}
