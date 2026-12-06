import {Editor,StarterKit,Extension,Plugin,Decoration,DecorationSet} from './assets/editor-engine.js';

const highlightCode=Extension.create({
 name:'noteCodeHighlight',
 addProseMirrorPlugins(){return [new Plugin({props:{decorations(state){
  const marks=[];
  state.doc.descendants((node,pos)=>{
   if(node.type.name!=='codeBlock')return;
   const pattern=/(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|return|if|else|for|while|class|def|import|from|print|true|false|None|null|async|await|int|float|public|static|void)\b|\b\d+(?:\.\d+)?\b)/g;
   for(const match of node.textContent.matchAll(pattern)){
    const text=match[0],kind=/^(\/\/|#)/.test(text)?'comment':/^["']/.test(text)?'string':/^\d/.test(text)?'number':'keyword';
    marks.push(Decoration.inline(pos+1+match.index,pos+1+match.index+text.length,{class:'note-code-'+kind}));
   }
  });return DecorationSet.create(state.doc,marks);
 }}})];}
});

export function noteContentFromText(text){
 return {type:'doc',content:String(text||'').split('\n').map(line=>({type:'paragraph',...(line?{content:[{type:'text',text:line}]}:{})}))};
}

export function createNoteEditor(element,doc,onUpdate,toolbar){
 const content=doc.noteDoc||{type:'doc',content:String(doc.text||'').split('\n').map(text=>({type:'paragraph',...(text?{content:[{type:'text',text}]}:{})}))};
 const editor=new Editor({element,extensions:[StarterKit,highlightCode],content,editorProps:{attributes:{'aria-label':'Nội dung ghi chú',role:'textbox','aria-multiline':'true'}},onUpdate:()=>onUpdate()});
 const commands={undo:()=>editor.chain().focus().undo().run(),redo:()=>editor.chain().focus().redo().run(),bold:()=>editor.chain().focus().toggleBold().run(),italic:()=>editor.chain().focus().toggleItalic().run(),code:()=>editor.chain().focus().toggleCode().run(),codeBlock:()=>editor.chain().focus().toggleCodeBlock().run(),bulletList:()=>editor.chain().focus().toggleBulletList().run(),orderedList:()=>editor.chain().focus().toggleOrderedList().run(),blockquote:()=>editor.chain().focus().toggleBlockquote().run(),rule:()=>editor.chain().focus().setHorizontalRule().run()};
 toolbar.querySelectorAll('[data-note-command]').forEach(button=>{
  button.onmousedown=event=>event.preventDefault();button.onclick=()=>commands[button.dataset.noteCommand]?.();
 });
 const styles=toolbar.querySelector('[data-note-style]');
 styles.onchange=()=>{const chain=editor.chain().focus();styles.value==='paragraph'?chain.setParagraph().run():chain.toggleHeading({level:Number(styles.value)}).run();};
 const sync=()=>{
  toolbar.querySelectorAll('[data-note-command]').forEach(button=>{const key=button.dataset.noteCommand;button.setAttribute('aria-pressed',String(editor.isActive(key)));if(key==='undo')button.disabled=!editor.can().undo();if(key==='redo')button.disabled=!editor.can().redo();});
  styles.value=String(editor.getAttributes('heading').level||'paragraph');
 };
 editor.on('transaction',sync);sync();return editor;
}
