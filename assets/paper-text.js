// Các nhãn cố định trên giấy cũng sửa được, không biến cả giấy thành một ô nhập.
export function mountPaperText(context){
 const paper=document.querySelector('.paper');if(!paper)return;
 const exam=context.exam(),counts=new Map();
 paper.querySelectorAll('.instructions,.title-input').forEach(n=>Object.assign(n.style,exam.documentTypography||{}));
 const excluded='button,input,textarea,select,svg,audio,video,script,style,[contenteditable],.stem-editor,.rich-field-editor,.katex,.paper-add-actions,.q-actions,.q-status,.question-citations,.citation-popover,.answer-change-notice,.question-assets,.empty-paper-canvas,.apply-pref,.quote-caption,.page-number';
 const walker=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),nodes=[];let node;
 while((node=walker.nextNode()))if(node.textContent.trim()&&!node.parentElement.closest(excluded))nodes.push(node);
 for(const text of nodes){
  const parent=text.parentElement,anchor=parent.closest('[data-q],#marking-guide,.exam-heading,.student-line,.paper-section,.paper-footer,.quote-box,.data-card,.document-summary');
  if(!anchor)continue;
  const base=anchor.dataset.q||anchor.id||anchor.className+':'+(anchor.dataset.sectionPart||'');
  const index=counts.get(base)||0;counts.set(base,index+1);const key=base+':'+index;
  const school=parent.closest('.school-column'),field=school&&parent===school.children[0]?'department':school&&parent===school.children[1]?'school':null;
  const span=document.createElement('span');span.className='paper-editable-text';span.dataset.paperText=key;span.contentEditable='plaintext-only';span.setAttribute('role','textbox');span.setAttribute('aria-label','Sửa chữ trên giấy');span.textContent=exam.paperTextOverrides?.[key]??text.textContent;
  Object.assign(span.style,exam.documentTypography||{});
  text.replaceWith(span);
  span.addEventListener('blur',()=>{const value=span.textContent.normalize('NFC');if(value===(context.exam().paperTextOverrides?.[key]??text.textContent))return;context.change('Sửa chữ trên giấy',e=>{if(field)e[field]=value;(e.paperTextOverrides??={})[key]=value;},{renderPage:false});document.dispatchEvent(new Event('editor-content-changed'));});
  span.addEventListener('keydown',event=>{if(event.key==='Escape'){span.textContent=context.exam().paperTextOverrides?.[key]??text.textContent;span.blur();}});
 }
}
