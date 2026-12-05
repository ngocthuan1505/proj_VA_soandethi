import {esc} from '../core.js';
import {chatLoadingHTML} from './chat-feedback.js';
const expanded=new Map(),mounted=new WeakSet();
export function mountProcessingDetails(root){
 if(!root||mounted.has(root))return;
 mounted.add(root);
 root.addEventListener('toggle',event=>{
  const key=event.target?.dataset?.aiProgressKey;
  if(key)expanded.set(key,event.target.open);
 },true);
}
export function processingLogHTML(items){
 return `<ol class="processing-event-list">${items.filter(Boolean).map(item=>`<li>${esc(item)}</li>`).join('')}</ol>`;
}
export function processingDetailsHTML({key,label,running=false,meta='',content=''}){
 key=String(key);
 if(!expanded.has(key)){
  expanded.set(key,false);
  if(expanded.size>100)expanded.delete(expanded.keys().next().value);
 }
 return `<details class="ai-progress-details" data-ai-progress-key="${esc(key)}"${expanded.get(key)?' open':''}><summary>${running?chatLoadingHTML:''}<span class="ai-progress-label">${esc(label||'Tiến độ xử lý')}</span>${meta?`<span class="ai-progress-meta">${esc(meta)}</span>`:''}<span class="ai-progress-chevron" aria-hidden="true"></span></summary><div class="ai-progress-content">${content}</div></details>`;
}
