import {Editor,StarterKit} from './assets/editor-engine.js';

// Soạn ghi chú nguồn bằng TipTap. Chỉ dùng các export có sẵn của assets/editor-engine.js
// (không bổ sung Plugin/Decoration nên không tô màu cú pháp khối code như nhánh NotebookLM).
export function noteContentFromText(text){
 return {type:'doc',content:String(text||'').split('\n').map(line=>({type:'paragraph',...(line?{content:[{type:'text',text:line}]}:{})}))};
}

function isValidNoteDocShape(noteDoc){
 return Boolean(noteDoc&&typeof noteDoc==='object'&&!Array.isArray(noteDoc)&&noteDoc.type==='doc'&&Array.isArray(noteDoc.content)&&noteDoc.content.every(node=>node&&typeof node==='object'&&typeof node.type==='string'));
}

export function createNoteEditor(element,doc,onUpdate,toolbar){
 const safeDoc=doc&&typeof doc==='object'?doc:{};
 const fallbackContent=noteContentFromText(safeDoc.text);
 const candidate=isValidNoteDocShape(safeDoc.noteDoc)?safeDoc.noteDoc:fallbackContent;
 const editorOptions=content=>({
  element,
  extensions:[StarterKit],
  content,
  editorProps:{attributes:{'aria-label':'Nội dung ghi chú',role:'textbox','aria-multiline':'true'}},
  onUpdate:()=>onUpdate?.(),
 });
 let editor;
 try{
  editor=new Editor(editorOptions(candidate));
 }catch{
  editor=new Editor(editorOptions(fallbackContent));
 }
 const commands={
  undo:()=>editor.chain().focus().undo().run(),
  redo:()=>editor.chain().focus().redo().run(),
  bold:()=>editor.chain().focus().toggleBold().run(),
  italic:()=>editor.chain().focus().toggleItalic().run(),
  code:()=>editor.chain().focus().toggleCode().run(),
  codeBlock:()=>editor.chain().focus().toggleCodeBlock().run(),
  bulletList:()=>editor.chain().focus().toggleBulletList().run(),
  orderedList:()=>editor.chain().focus().toggleOrderedList().run(),
  blockquote:()=>editor.chain().focus().toggleBlockquote().run(),
  rule:()=>editor.chain().focus().setHorizontalRule().run(),
 };
 toolbar?.querySelectorAll?.('[data-note-command]').forEach(button=>{
  button.onmousedown=event=>event.preventDefault();
  button.onclick=()=>commands[button.dataset.noteCommand]?.();
 });
 const styles=toolbar?.querySelector?.('[data-note-style]');
 if(styles){
  styles.onchange=()=>{
   const chain=editor.chain().focus();
   if(styles.value==='paragraph')chain.setParagraph().run();
   else chain.toggleHeading({level:Number(styles.value)}).run();
  };
 }
 const sync=()=>{
  toolbar?.querySelectorAll?.('[data-note-command]').forEach(button=>{
   const key=button.dataset.noteCommand;
   button.setAttribute('aria-pressed',String(editor.isActive(key)));
   if(key==='undo')button.disabled=!editor.can().undo();
   if(key==='redo')button.disabled=!editor.can().redo();
  });
  if(styles)styles.value=String(editor.getAttributes('heading').level||'paragraph');
 };
 editor.on('transaction',sync);
 sync();
 return editor;
}
