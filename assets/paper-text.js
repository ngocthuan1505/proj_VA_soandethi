import {mathParts,richTextHTML} from '../assets/ui/math-content.js';

// Các nhãn cố định trên giấy cũng sửa được, không biến cả giấy thành một ô nhập.
export function mountPaperText(context){
 const paper=document.querySelector('.paper');if(!paper)return;
 const exam=context.exam(),counts=new Map();
 paper.querySelectorAll('.instructions,.title-input').forEach(n=>Object.assign(n.style,exam.documentTypography||{}));
 mountInstructionMath(paper);
 const excluded='button,input,textarea,select,svg,audio,video,script,style,[contenteditable],.stem-editor,.rich-field-editor,.katex,.instructions-preview,.paper-add-actions,.q-actions,.q-status,.question-citations,.citation-popover,.answer-change-notice,.question-assets,.empty-paper-canvas,.apply-pref,.quote-caption,.page-number';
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
  span.addEventListener('blur',()=>{const value=span.textContent.normalize('NFC');const previous=(context.exam().paperTextOverrides?.[key]??text.textContent).normalize('NFC');if(value===previous)return;context.change('Sửa chữ trên giấy',e=>{if(field)e[field]=value;(e.paperTextOverrides??={})[key]=value;},{renderPage:false});document.dispatchEvent(new Event('editor-content-changed'));});
  span.addEventListener('keydown',event=>{if(event.key==='Escape'){span.textContent=(context.exam().paperTextOverrides?.[key]??text.textContent).normalize('NFC');span.blur();}});
 }
}

// Lưu nguyên LaTeX trong ô sửa; chỉ thay phần trình bày khi người dùng rời ô.
export function mountInstructionMath(paper){
 const input=paper.querySelector('textarea.instructions');
 if(!input||input.dataset.mathPreviewMounted)return;
 input.dataset.mathPreviewMounted='true';
 const preview=document.createElement('div');
 preview.className='instructions instructions-preview';
 preview.tabIndex=0;
 preview.setAttribute('role','button');
 preview.setAttribute('aria-label','Sửa hướng dẫn làm bài');
 preview.title='Bấm để sửa hướng dẫn làm bài';
 const resize=()=>document.dispatchEvent(new Event('editor-content-changed'));
 const show=()=>{
  const hasMath=mathParts(input.value).some(part=>part.latex);
  preview.hidden=!hasMath;
  input.hidden=hasMath;
  if(hasMath){
   if(!preview.isConnected)input.after(preview);
   preview.innerHTML=richTextHTML(input.value,{normalize:false});
   preview.style.cssText=input.style.cssText;
   preview.style.removeProperty('height');
  }else if(preview.isConnected){
   preview.remove();
  }
  resize();
 };
 const edit=()=>{
  if(input.disabled)return;
  if(preview.isConnected)preview.remove();
  preview.hidden=true;
  input.hidden=false;
  input.style.height='auto';
  input.style.height=input.scrollHeight+'px';
  input.focus();
  resize();
 };
 preview.addEventListener('click',edit);
 preview.addEventListener('keydown',event=>{
  if(event.key==='Enter'||event.key===' '){event.preventDefault();edit();}
 });
 input.addEventListener('blur',show);
 show();
}
