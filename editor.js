import {detailedSolutionSteps} from './solution-steps.js';
import {documentPlain,renderRichDocument,richPositionMap,richSelection,normalizeImageCrop,normalizeImageRotate,hasImageTransform,computeImageGeometry} from './rich-document.js';
import {Editor,Node,StarterKit,TextStyle,Color,Highlight,TextAlign,Table,TableRow,TableHeader,TableCell,UniqueID} from './assets/editor-engine.js';
import './assets/katex/contrib/mhchem.mjs';
import katex from './assets/katex/katex.mjs';
import {esc,touch,check,uid} from './core.js';
import {mathParts,richTextHTML,explanationMathText} from './math-content.js';
import {canonicalMathLatex} from './math-notation.js';
import {schedulePages} from './pages.js';
import {initPaperFlow,handlePaperFlowKeyDown} from './paper-flow.js';
let documentSelection=false,bulkFormatting=false;
let ctx,focused=null,observer,richSchema,lastCursor=null;const editors=new Map(),dirty=new WeakSet(),localUserEdited=new WeakSet(),timers=new Map(),lastCursors=new Map();
export const runsHTML=runs=>runs.map(r=>`<span style="${r.bold?'font-weight:700;':''}${r.italic?'font-style:italic;':''}${r.underline?'text-decoration:underline;':''}${r.color?'color:'+esc(r.color)+';':''}${r.highlight?'background-color:'+esc(r.highlight)+';':''}">${esc(r.text).replace(/\n/g,'<br>')}</span>`).join('');
const StyledText=TextStyle.extend({addAttributes(){return {...this.parent?.(),fontFamily:{default:null,parseHTML:e=>e.style.fontFamily,renderHTML:a=>a.fontFamily?{style:'font-family:'+a.fontFamily}:{}},fontSize:{default:null,parseHTML:e=>e.style.fontSize,renderHTML:a=>a.fontSize?{style:'font-size:'+a.fontSize}:{}}};}});
const paragraphStyles={indentLeft:'margin-left',indentRight:'margin-right',firstLine:'text-indent',spaceBefore:'margin-top',spaceAfter:'margin-bottom',lineHeight:'line-height',keepNext:'break-after',keepLines:'break-inside',breakBefore:'break-before',widowControl:'orphans'};
const ParagraphLayout=Node.create({name:'paragraphLayout',addGlobalAttributes(){return [{types:['paragraph','heading'],attributes:Object.fromEntries(Object.entries(paragraphStyles).map(([key,css])=>[key,{default:key==='widowControl'?true:key==='lineHeight'?null:0,parseHTML:el=>{const v=el.style.getPropertyValue(css);return key==='lineHeight'?Number.parseFloat(v)||null:['keepNext','keepLines'].includes(key)?v==='avoid':key==='breakBefore'?v==='page':key==='widowControl'?v!=='1':Number.parseFloat(v)||0;},renderHTML:attrs=>{const value=attrs[key];if(value==null)return {};const v=['keepNext','keepLines'].includes(key)?(value?'avoid':'auto'):key==='breakBefore'?(value?'page':'auto'):key==='widowControl'?(value?'2':'1'):key==='lineHeight'?String(value):String(Number(value)||0)+'px';return {style:css+':'+v};}}]))}];}});
export function currentParagraphLayout(){if(!focused||focused.isDestroyed)return {};return focused.getAttributes(focused.isActive('heading')?'heading':'paragraph');}
const InlineMath=Node.create({name:'mathInline',group:'inline',inline:true,atom:true,addAttributes(){return {latex:{default:''},display:{default:false},id:{default:null}};},parseHTML(){return [{tag:'span[data-math-latex]',getAttrs:n=>({latex:n.dataset.mathLatex,display:n.dataset.display==='true',id:n.dataset.blockId})}];},renderHTML({node}){return ['span',{'data-math-latex':node.attrs.latex,'data-display':String(node.attrs.display),'data-block-id':node.attrs.id},'$'+node.attrs.latex+'$'];},addNodeView(){return ({node,getPos,editor})=>{const dom=document.createElement('span');const paint=n=>{dom.className='math-atom '+(n.attrs.display?'math-display':'');dom.contentEditable='false';dom.tabIndex=0;dom.setAttribute('role','button');dom.setAttribute('aria-label','Sửa công thức '+n.attrs.latex);Object.assign(dom.dataset,{action:'math-inline-edit',latex:n.attrs.latex,display:String(n.attrs.display),id:editor.options.element.dataset.richId,editorKey:editor.options.element.dataset.editorKey});try{dom.innerHTML=katex.renderToString(canonicalMathLatex(n.attrs.latex),{throwOnError:true,trust:false,displayMode:n.attrs.display});}catch{dom.textContent=n.attrs.latex;}};paint(node);dom.addEventListener('mousedown',()=>{dom.dataset.pos=String(getPos());});dom.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();dom.dataset.pos=String(getPos());ctx.act('math-inline-edit',dom);}});return {dom,update(n){if(n.type.name!=='mathInline')return false;paint(n);return true;}};}}});
const SAFE_EDITOR_IMAGE_RE=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_EDITOR_IMAGE_BYTES=3e6;
function sanitizeEditorImageSrc(value){
 const s=String(value??'').trim().replace(/\s+/g,'');
 return SAFE_EDITOR_IMAGE_RE.test(s)?s:'';
}
function normalizeImageAlign(value){
 return ['left','center','right'].includes(value)?value:'center';
}
function normalizeImageWidth(value){
 if(value==null||value==='')return null;
 const n=Math.round(Number(value));
 return Number.isFinite(n)&&n>=48?Math.min(680,n):null;
}
function normalizeImageDim(value){
 const n=Math.round(Number(value));
 return Number.isFinite(n)&&n>0&&n<=12000?n:null;
}
function selectedImageInEditor(editor){
 if(!editor||editor.isDestroyed)return null;
 const sel=editor.state?.selection;
 if(sel?.node?.type?.name==='image')return {pos:sel.from,node:sel.node};
 return null;
}
function applyAlignToImageNode(editor,pos,node,align){
 const nextAlign=normalizeImageAlign(align==='justify'?'center':align);
 editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...node.attrs,align:nextAlign}));
 try{editor.commands.setNodeSelection(pos);}catch{}
 focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
 return true;
}
export function docHasImage(node){
 if(!node||typeof node!=='object')return false;
 if(node.type==='image')return true;
 return Array.isArray(node.content)&&node.content.some(docHasImage);
}
function countImageNodes(node){
 if(!node||typeof node!=='object')return 0;
 let n=node.type==='image'?1:0;
 if(Array.isArray(node.content))for(const c of node.content)n+=countImageNodes(c);
 return n;
}
export function readImageFileAsDataUrl(file){
 if(!file)return Promise.reject(Error('Chưa chọn tệp hình ảnh.'));
 const mime=String(file.type||'').toLowerCase();
 const nameOk=/\.(?:png|jpe?g|webp)$/i.test(String(file.name||''));
 if(mime&&!['image/png','image/jpeg','image/jpg','image/webp'].includes(mime)){
  return Promise.reject(Error('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP.'));
 }
 if(!mime&&!nameOk){
  return Promise.reject(Error('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP.'));
 }
 if(file.size>MAX_EDITOR_IMAGE_BYTES){
  return Promise.reject(Error('Hình tối đa 3 MB. Hãy nén nhẹ hoặc cắt gọn trước khi chèn.'));
 }
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(Error('Không đọc được tệp hình ảnh.'));
  reader.onload=()=>{
   const raw=String(reader.result||'').replace(/^data:image\/jpg;/i,'data:image/jpeg;');
   const clean=sanitizeEditorImageSrc(raw);
   if(!clean)return reject(Error('Định dạng ảnh chưa được hỗ trợ (dùng PNG, JPEG hoặc WebP).'));
   resolve(clean);
  };
  reader.readAsDataURL(file);
 });
}
function canMoveImageInDoc(doc,pos,dir){
 if(!Number.isInteger(pos)||pos<0||pos>doc.content.size)return false;
 const $pos=doc.resolve(pos);
 const idx=$pos.index();
 return dir<0?idx>0:idx<$pos.parent.childCount-1;
}
function moveImageInEditor(editor,pos,dir){
 if(!editor||editor.isDestroyed||!editor.isEditable)return false;
 const {state}=editor;
 const node=state.doc.nodeAt(pos);
 if(!node||node.type.name!=='image')return false;
 const $pos=state.doc.resolve(pos);
 const parent=$pos.parent,idx=$pos.index();
 const targetIdx=idx+dir;
 if(targetIdx<0||targetIdx>=parent.childCount)return false;
 const sib=parent.child(targetIdx);
 const Fragment=state.doc.content.constructor;
 const from=dir<0?pos-sib.nodeSize:pos;
 const to=dir<0?pos+node.nodeSize:pos+node.nodeSize+sib.nodeSize;
 const pair=dir<0?[node,sib]:[sib,node];
 const tr=state.tr.replaceWith(from,to,Fragment.fromArray(pair));
 const nextPos=dir<0?from:from+sib.nodeSize;
 editor.view.dispatch(tr);
 try{editor.commands.setNodeSelection(nextPos);}catch{}
 focused=editor;saveCursor(editor);flush(editor);schedulePages();
 return true;
}
function deleteImageNodeInEditor(editor,pos,node){
 const {doc,schema}=editor.state;
 const $pos=doc.resolve(pos);
 const tr=$pos.parent.childCount===1&&schema.nodes.paragraph
  ?editor.state.tr.replaceWith(pos,pos+node.nodeSize,schema.nodes.paragraph.create())
  :editor.state.tr.delete(pos,pos+node.nodeSize);
 editor.view.dispatch(tr);
}

const RichImage=Node.create({
 name:'image',
 group:'block',
 atom:true,
 draggable:true,
 selectable:true,
 addAttributes(){
  return {
   src:{default:''},
   alt:{default:''},
   width:{default:null,parseHTML:el=>normalizeImageWidth(el.dataset?.width??el.getAttribute?.('data-width')??el.style?.width?.replace?.('px','')),renderHTML:a=>a.width?{'data-width':String(a.width)}:{}},
   align:{default:'center',parseHTML:el=>normalizeImageAlign(el.dataset?.align??el.getAttribute?.('data-align')),renderHTML:a=>({'data-align':normalizeImageAlign(a.align)})},
   cropTop:{default:0,parseHTML:el=>normalizeImageCrop({cropTop:el.dataset?.cropTop}).cropTop,renderHTML:a=>a.cropTop?{'data-crop-top':String(a.cropTop)}:{}},
   cropRight:{default:0,parseHTML:el=>normalizeImageCrop({cropRight:el.dataset?.cropRight}).cropRight,renderHTML:a=>a.cropRight?{'data-crop-right':String(a.cropRight)}:{}},
   cropBottom:{default:0,parseHTML:el=>normalizeImageCrop({cropBottom:el.dataset?.cropBottom}).cropBottom,renderHTML:a=>a.cropBottom?{'data-crop-bottom':String(a.cropBottom)}:{}},
   cropLeft:{default:0,parseHTML:el=>normalizeImageCrop({cropLeft:el.dataset?.cropLeft}).cropLeft,renderHTML:a=>a.cropLeft?{'data-crop-left':String(a.cropLeft)}:{}},
   rotate:{default:0,parseHTML:el=>normalizeImageRotate(el.dataset?.rotate),renderHTML:a=>a.rotate?{'data-rotate':String(normalizeImageRotate(a.rotate))}:{}},
   natW:{default:null,parseHTML:el=>normalizeImageDim(el.dataset?.natW),renderHTML:a=>a.natW?{'data-nat-w':String(a.natW)}:{}},
   natH:{default:null,parseHTML:el=>normalizeImageDim(el.dataset?.natH),renderHTML:a=>a.natH?{'data-nat-h':String(a.natH)}:{}},
   id:{default:null},
  };
 },
 parseHTML(){
  return [
   {
    tag:'figure[data-rich-image]',
    getAttrs:el=>{
     const img=el.querySelector?.('img');
     const src=sanitizeEditorImageSrc(el.dataset?.src||img?.getAttribute?.('src')||'');
     if(!src)return false;
     const cap=el.dataset?.alt??el.querySelector?.('figcaption')?.textContent??img?.getAttribute?.('alt')??'';
     const crop=normalizeImageCrop({cropTop:el.dataset?.cropTop,cropRight:el.dataset?.cropRight,cropBottom:el.dataset?.cropBottom,cropLeft:el.dataset?.cropLeft});
     return {
      src,
      alt:String(cap||'').trim(),
      width:normalizeImageWidth(el.dataset?.width||img?.style?.width?.replace?.('px','')),
      align:normalizeImageAlign(el.dataset?.align),
      ...crop,
      rotate:normalizeImageRotate(el.dataset?.rotate),
      natW:normalizeImageDim(el.dataset?.natW),
      natH:normalizeImageDim(el.dataset?.natH),
      id:el.dataset?.blockId||null,
     };
    },
   },
   {
    tag:'img[src]',
    getAttrs:el=>{
     const src=sanitizeEditorImageSrc(el.getAttribute?.('src')||'');
     if(!src)return false;
     const crop=normalizeImageCrop({cropTop:el.dataset?.cropTop,cropRight:el.dataset?.cropRight,cropBottom:el.dataset?.cropBottom,cropLeft:el.dataset?.cropLeft});
     return {
      src,
      alt:String(el.getAttribute?.('alt')||'').trim(),
      width:normalizeImageWidth(el.dataset?.width||el.style?.width?.replace?.('px','')),
      align:normalizeImageAlign(el.dataset?.align),
      ...crop,
      rotate:normalizeImageRotate(el.dataset?.rotate),
      natW:normalizeImageDim(el.dataset?.natW),
      natH:normalizeImageDim(el.dataset?.natH),
      id:el.dataset?.blockId||null,
     };
    },
   },
  ];
 },
 renderHTML({node}){
  const align=normalizeImageAlign(node.attrs.align);
  const w=normalizeImageWidth(node.attrs.width);
  const alt=String(node.attrs.alt||'').trim();
  const c=normalizeImageCrop(node.attrs);
  const rot=normalizeImageRotate(node.attrs.rotate);
  return [
   'figure',
   {
    'data-rich-image':'true',
    'data-src':node.attrs.src,
    'data-align':align,
    ...(w?{'data-width':String(w)}:{}),
    ...(alt?{'data-alt':alt}:{}),
    ...(c.cropTop?{'data-crop-top':String(c.cropTop)}:{}),
    ...(c.cropRight?{'data-crop-right':String(c.cropRight)}:{}),
    ...(c.cropBottom?{'data-crop-bottom':String(c.cropBottom)}:{}),
    ...(c.cropLeft?{'data-crop-left':String(c.cropLeft)}:{}),
    ...(rot?{'data-rotate':String(rot)}:{}),
    ...(node.attrs.natW?{'data-nat-w':String(node.attrs.natW)}:{}),
    ...(node.attrs.natH?{'data-nat-h':String(node.attrs.natH)}:{}),
    ...(node.attrs.id?{'data-block-id':node.attrs.id}:{}),
    class:'rich-doc-figure is-align-'+align,
   },
   ['img',{src:node.attrs.src,alt:alt||'Hình câu hỏi',...(w?{style:'width:'+w+'px;max-width:100%;height:auto'}:{})}],
  ];
 },
 addNodeView(){
  return ({node,getPos,editor})=>{
   let curNode=node,lastSrc='',measuredW=0,measuredH=0;
   let activeGesture=null,viewDestroyed=false;
   const trackImageGesture=(move,end,pointerId)=>{
    activeGesture?.();let frame=0,latest=null;
    const flush=()=>{if(frame)cancelAnimationFrame(frame);frame=0;const event=latest;latest=null;if(event&&!viewDestroyed)move(event);};
    const onMove=event=>{if(event.pointerId!==pointerId)return;latest={clientX:event.clientX,clientY:event.clientY,shiftKey:event.shiftKey};if(!frame)frame=requestAnimationFrame(flush);};
    const cleanup=()=>{if(frame)cancelAnimationFrame(frame);frame=0;latest=null;window.removeEventListener('pointermove',onMove);window.removeEventListener('pointerup',onEnd);window.removeEventListener('pointercancel',onCancel);if(activeGesture===cleanup)activeGesture=null;};
    const finish=(event,cancelled)=>{if(event.pointerId!==pointerId)return;if(!cancelled)flush();cleanup();if(!viewDestroyed)end(cancelled);};
    const onEnd=event=>finish(event,false),onCancel=event=>finish(event,true);
    activeGesture=cleanup;window.addEventListener('pointermove',onMove);window.addEventListener('pointerup',onEnd);window.addEventListener('pointercancel',onCancel);
   };

   const dom=document.createElement('figure');
   dom.contentEditable='false';
   dom.draggable=true;
   dom.dataset.richImage='true';

   const stage=document.createElement('div');
   stage.className='rich-image-stage';

   const frame=document.createElement('div');
   frame.className='rich-image-frame';

   const rotateBtn=document.createElement('button');
   rotateBtn.type='button';
   rotateBtn.className='rich-image-rotate-handle';
   rotateBtn.dataset.riRotate='1';
   rotateBtn.title='Kéo để xoay hình · giữ Shift xoay từng 15° · nhấp đúp về 0°';
   rotateBtn.setAttribute('aria-label','Xoay hình ảnh');
   rotateBtn.innerHTML='<span class="rich-image-rotate-stem" aria-hidden="true"></span><span class="rich-image-rotate-knob" aria-hidden="true">↻</span>';

   const ghost=document.createElement('img');
   ghost.className='rich-image-ghost';
   ghost.alt='';
   ghost.setAttribute('aria-hidden','true');
   ghost.draggable=false;

   const viewport=document.createElement('div');
   viewport.className='rich-image-viewport';
   const img=document.createElement('img');
   img.className='rich-image-img';
   img.draggable=false;
   viewport.append(img);

   const corners=[
    ['nw','Kéo góc trên-trái để phóng to / thu nhỏ giữ tỷ lệ'],
    ['ne','Kéo góc trên-phải để phóng to / thu nhỏ giữ tỷ lệ'],
    ['sw','Kéo góc dưới-trái để phóng to / thu nhỏ giữ tỷ lệ'],
    ['se','Kéo góc dưới-phải để phóng to / thu nhỏ giữ tỷ lệ'],
   ].map(([dir,title])=>{
    const el=document.createElement('span');
    el.className='rich-image-corner is-'+dir;
    el.dataset.riScale=dir;
    el.title=title;
    return el;
   });

   const edges=[
    ['n','Kéo mép trên để che / cắt bớt phần trên'],
    ['s','Kéo mép dưới để che / cắt bớt phần dưới'],
    ['w','Kéo mép trái để che / cắt bớt bên trái'],
    ['e','Kéo mép phải để che / cắt bớt bên phải'],
   ].map(([dir,title])=>{
    const el=document.createElement('span');
    el.className='rich-image-crop-edge is-'+dir;
    el.dataset.riCrop=dir;
    el.title=title;
    return el;
   });

   const badge=document.createElement('span');
   badge.className='rich-image-size-badge';
   badge.hidden=true;

   frame.append(rotateBtn,ghost,viewport,...corners,...edges,badge);
   stage.append(frame);

   const captionEl=document.createElement('figcaption');
   captionEl.className='rich-image-caption';
   captionEl.title='Bấm để sửa chú thích hoặc thuộc tính ảnh';

   const toolbar=document.createElement('div');
   toolbar.className='rich-image-toolbar';
   toolbar.setAttribute('role','toolbar');
   toolbar.setAttribute('aria-label','Công cụ chỉnh hình ảnh');
   const imageToolIcon = name => {
    const paths = {
     'move-up':'M12 20V4m-6 6 6-6 6 6', 'move-down':'M12 4v16m-6-6 6 6 6-6',
     left:'M4 5h16M4 10h10M4 15h16M4 20h10', center:'M4 5h16M7 10h10M4 15h16M7 20h10', right:'M4 5h16M10 10h10M4 15h16M10 20h10',
     edit:'M4 16 16 4l4 4L8 20H4zM13 7l4 4', delete:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7', reset:'M3 10V4m0 6h6M3 10a9 9 0 1 1 1 9'
    };
    return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
   };
   toolbar.innerHTML=`
    <button type="button" class="ri-btn" data-ri-act="move-up" title="Đưa hình lên trên" aria-label="Đưa hình lên trên">${imageToolIcon('move-up')}</button>
    <button type="button" class="ri-btn" data-ri-act="move-down" title="Đưa hình xuống dưới" aria-label="Đưa hình xuống dưới">${imageToolIcon('move-down')}</button>
    <span class="ri-sep" aria-hidden="true"></span>
    ${[['left','trái'],['center','giữa'],['right','phải']].map(([value,label])=>`<button type="button" class="ri-btn" data-ri-act="align" data-val="${value}" title="Căn ${label}" aria-label="Căn ${label}">${imageToolIcon(value)}</button>`).join('')}
    <span class="ri-sep" aria-hidden="true"></span>
    <button type="button" class="ri-btn" data-ri-act="reset-transform" title="Khôi phục nguyên hình chưa che và góc 0°" aria-label="Đặt lại cắt và xoay" hidden>${imageToolIcon('reset')}</button>
    <button type="button" class="ri-btn" data-ri-act="edit" title="Chỉnh kích thước, xoay, chú thích, thay ảnh hoặc chuyển sang câu khác" aria-label="Sửa hoặc chuyển hình">${imageToolIcon('edit')}</button>
    <button type="button" class="ri-btn is-danger" data-ri-act="delete" title="Xóa hình" aria-label="Xóa hình">${imageToolIcon('delete')}</button>
   `;
   dom.append(stage,captionEl,toolbar);

   const syncMoveButtons=()=>{
    const pos=typeof getPos==='function'?getPos():null;
    const upBtn=toolbar.querySelector('[data-ri-act="move-up"]');
    const downBtn=toolbar.querySelector('[data-ri-act="move-down"]');
    if(upBtn)upBtn.disabled=!canMoveImageInDoc(editor.state.doc,pos,-1);
    if(downBtn)downBtn.disabled=!canMoveImageInDoc(editor.state.doc,pos,1);
   };

   const applyVisual=attrs=>{
    const g=computeImageGeometry(attrs,measuredW||img.naturalWidth||0,measuredH||img.naturalHeight||0);
    dom.classList.toggle('is-transformed',g.cropped||Boolean(g.rotate));
    dom.classList.toggle('is-antenna-bottom',g.rotate>=135&&g.rotate<=225);
    dom.dataset.rotate=String(g.rotate);
    dom.dataset.cropTop=String(g.cropTop);
    dom.dataset.cropRight=String(g.cropRight);
    dom.dataset.cropBottom=String(g.cropBottom);
    dom.dataset.cropLeft=String(g.cropLeft);

    if(g.rotate&&g.boxW&&g.boxH&&g.frameW&&g.frameH){
     stage.style.width=`${g.boxW}px`;
     stage.style.height=`${g.boxH}px`;
     frame.style.width=`${g.frameW}px`;
     frame.style.height=`${g.frameH}px`;
     frame.style.transform=`rotate(${g.rotate}deg)`;
    }else{
     stage.style.width='';
     stage.style.height='';
     frame.style.width=g.explicitW?`${g.explicitW}px`:(g.cropped&&g.frameW?`${g.frameW}px`:'');
     frame.style.height='';
     frame.style.transform=g.rotate?`rotate(${g.rotate}deg)`:'';
    }

    viewport.classList.toggle('is-cropped',g.cropped);
    if(g.cropped){
     viewport.style.aspectRatio=g.aspect?g.aspect.toFixed(5):'';
     viewport.style.height='';
     img.style.position='absolute';
     img.style.width=`${(100/g.visW).toFixed(4)}%`;
     img.style.height=`${(100/g.visH).toFixed(4)}%`;
     img.style.left=`${(-g.cropLeft/g.visW).toFixed(4)}%`;
     img.style.top=`${(-g.cropTop/g.visH).toFixed(4)}%`;
     ghost.style.width=`${(100/g.visW).toFixed(4)}%`;
     ghost.style.height=`${(100/g.visH).toFixed(4)}%`;
     ghost.style.left=`${(-g.cropLeft/g.visW).toFixed(4)}%`;
     ghost.style.top=`${(-g.cropTop/g.visH).toFixed(4)}%`;
    }else{
     viewport.style.aspectRatio='';
     viewport.style.height=g.rotate&&g.frameH?'100%':'';
     img.style.position='';
     img.style.width='';
     img.style.height=g.rotate&&g.frameH?'100%':'';
     img.style.left='';
     img.style.top='';
     ghost.style.width='100%';
     ghost.style.height='100%';
     ghost.style.left='0%';
     ghost.style.top='0%';
    }
    return g;
   };

   img.addEventListener('load',()=>{
    measuredW=img.naturalWidth||measuredW;
    measuredH=img.naturalHeight||measuredH;
    applyVisual(curNode.attrs);
   });

   const paint=n=>{
    curNode=n;
    const align=normalizeImageAlign(n.attrs.align);
    const w=normalizeImageWidth(n.attrs.width);
    const alt=String(n.attrs.alt||'').trim();
    const keepSelected=dom.classList.contains('is-selected');
    dom.className='rich-image-node is-align-'+align+(keepSelected?' is-selected':'');
    dom.dataset.align=align;
    dom.dataset.width=w?String(w):'';
    dom.dataset.editorKey=editor.options.element.dataset.editorKey||'';
    dom.dataset.id=editor.options.element.dataset.richId||'';
    const nextSrc=n.attrs.src||'';
    if(nextSrc!==lastSrc){
     lastSrc=nextSrc;
     measuredW=normalizeImageDim(n.attrs.natW)||0;
     measuredH=normalizeImageDim(n.attrs.natH)||0;
     img.src=nextSrc;
     ghost.src=nextSrc;
    }
    img.alt=alt||'Hình câu hỏi';
    captionEl.textContent=alt;
    captionEl.hidden=!alt;
    toolbar.querySelectorAll('[data-ri-act="align"]').forEach(b=>{
     const active=b.dataset.val===align;
     b.classList.toggle('is-active',active);
     b.setAttribute('aria-pressed',String(active));
    });
    const resetBtn=toolbar.querySelector('[data-ri-act="reset-transform"]');
    if(resetBtn)resetBtn.hidden=!hasImageTransform(n.attrs);
    applyVisual(n.attrs);
    syncMoveButtons();
   };

   const selectSelf=()=>{
    const pos=typeof getPos==='function'?getPos():null;
    if(Number.isInteger(pos)){
     try{editor.commands.setNodeSelection(pos);}catch{}
     focused=editor;
     paintToolbar(editor);
    }
    return pos;
   };

   toolbar.addEventListener('pointerdown',ev=>ev.stopPropagation());
   toolbar.addEventListener('click',ev=>{
    const btn=ev.target?.closest?.('[data-ri-act]');
    if(!btn||btn.disabled)return;
    ev.preventDefault();
    ev.stopPropagation();
    if(!editor.isEditable)return;
    const pos=typeof getPos==='function'?getPos():null;
    if(!Number.isInteger(pos))return;
    const act=btn.dataset.riAct;
    if(act==='move-up')moveImageInEditor(editor,pos,-1);
    else if(act==='move-down')moveImageInEditor(editor,pos,1);
    else if(act==='align'){
     applyAlignToImageNode(editor,pos,curNode,btn.dataset.val);
    }else if(act==='reset-transform'){
     const g=computeImageGeometry(curNode.attrs,measuredW||img.naturalWidth||0,measuredH||img.naturalHeight||0);
     const curW=frame.offsetWidth||g.frameW||320;
     const restoredW=g.cropped?Math.min(680,Math.max(80,Math.round(curW/g.visW))):curNode.attrs.width;
     editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{
      ...curNode.attrs,
      width:restoredW,
      cropTop:0,cropRight:0,cropBottom:0,cropLeft:0,rotate:0,
     }));
     try{editor.commands.setNodeSelection(pos);}catch{}
     focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
    }else if(act==='delete'){
     deleteImageNodeInEditor(editor,pos,curNode);
     focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
    }else if(act==='edit'){
     dom.dataset.pos=String(pos);
     ctx?.act?.('rich-image-edit',dom);
    }
   });

   captionEl.addEventListener('click',ev=>{
    if(!editor.isEditable)return;
    ev.stopPropagation();
    const pos=typeof getPos==='function'?getPos():null;
    if(!Number.isInteger(pos))return;
    dom.dataset.pos=String(pos);
    ctx?.act?.('rich-image-edit',dom);
   });

   dom.addEventListener('dblclick',ev=>{
    if(!editor.isEditable||ev.target.closest?.('.rich-image-toolbar,.rich-image-corner,.rich-image-crop-edge,.rich-image-rotate-handle'))return;
    ev.stopPropagation();
    const pos=typeof getPos==='function'?getPos():null;
    if(!Number.isInteger(pos))return;
    dom.dataset.pos=String(pos);
    ctx?.act?.('rich-image-edit',dom);
   });
   frame.addEventListener('click',ev=>{
    if(!editor.isEditable||ev.target.closest?.('.rich-image-corner,.rich-image-crop-edge,.rich-image-rotate-handle'))return;
    selectSelf();
   });

   // 1. 4 CORNER HANDLES (nw/ne/sw/se) — Proportional Zoom/Scale ONLY (never crops!)
   for(const cornerEl of corners){
    cornerEl.addEventListener('pointerdown',ev=>{
     if(!editor.isEditable||ev.button!==0||activeGesture)return;
     ev.preventDefault();
     ev.stopPropagation();
     selectSelf();
     const dir=cornerEl.dataset.riScale;
     const signX=dir.includes('e')?1:-1;
     const signY=dir.includes('s')?1:-1;
     const startX=ev.clientX,startY=ev.clientY;
     const natW=measuredW||img.naturalWidth||normalizeImageDim(curNode.attrs.natW)||Math.max(100,Math.round(frame.offsetWidth||320));
     const natH=measuredH||img.naturalHeight||normalizeImageDim(curNode.attrs.natH)||Math.max(80,Math.round(frame.offsetHeight||200));
     const g0=computeImageGeometry({...curNode.attrs,natW,natH},natW,natH);
     const startW=Math.max(48,Math.round(frame.offsetWidth||g0.frameW||320));
     const startH=Math.max(24,Math.round(frame.offsetHeight||g0.frameH||(startW/(g0.aspect||1.5))));
     const maxW=Math.min(680,Math.max(160,Math.round((dom.parentElement?.clientWidth||640)-8)));
     const rad=g0.rotate*Math.PI/180;
     const cos=Math.cos(rad),sin=Math.sin(rad);
     const align=normalizeImageAlign(curNode.attrs.align);
     const symMult=(align==='center'&&g0.rotate===0)?2:1;
     const denom=(startW*startW+startH*startH)||1;
     let latestW=startW;
     dom.draggable=false;
     dom.classList.add('is-resizing');
     badge.hidden=false;
     badge.textContent=`${startW} × ${startH} px`;
     try{cornerEl.setPointerCapture(ev.pointerId);}catch{}

     const onMove=mEv=>{
      const dx=mEv.clientX-startX,dy=mEv.clientY-startY;
      const localDx=dx*cos+dy*sin;
      const localDy=-dx*sin+dy*cos;
      const frac=(signX*localDx*startW+signY*localDy*startH)/denom;
      latestW=Math.max(48,Math.min(maxW,Math.round(startW+frac*startW*symMult)));
      const nextG=applyVisual({...curNode.attrs,width:latestW,natW,natH});
      badge.textContent=`${latestW} × ${nextG.frameH||Math.round(latestW/(nextG.aspect||1.5))} px`;
     };
     const onEnd=(cancelled=false)=>{
      dom.draggable=true;
      dom.classList.remove('is-resizing');
      badge.hidden=true;
      if(cancelled){applyVisual(curNode.attrs);return;}
     const pos=typeof getPos==='function'?getPos():null;
      if(Number.isInteger(pos)&&(latestW!==normalizeImageWidth(curNode.attrs.width)||!curNode.attrs.natW)){
       editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...curNode.attrs,width:latestW,natW,natH}));
       try{editor.commands.setNodeSelection(pos);}catch{}
       focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
      }else{
       applyVisual(curNode.attrs);
      }
     };
     trackImageGesture(onMove,onEnd,ev.pointerId);
    });
   }

   // 2. 4 CARDINAL EDGE HANDLES (n/s/w/e) — Non-destructive Crop / Mask ONLY (scale locked!)
   for(const edgeEl of edges){
    edgeEl.addEventListener('pointerdown',ev=>{
     if(!editor.isEditable||ev.button!==0||activeGesture)return;
     ev.preventDefault();
     ev.stopPropagation();
     selectSelf();
     const dir=edgeEl.dataset.riCrop;
     const startX=ev.clientX,startY=ev.clientY;
     const natW=measuredW||img.naturalWidth||normalizeImageDim(curNode.attrs.natW)||Math.max(100,Math.round(frame.offsetWidth||320));
     const natH=measuredH||img.naturalHeight||normalizeImageDim(curNode.attrs.natH)||Math.max(80,Math.round(frame.offsetHeight||200));
     const startCrop=normalizeImageCrop(curNode.attrs);
     const g0=computeImageGeometry({...curNode.attrs,...startCrop,natW,natH},natW,natH);
     const startW=Math.max(48,Math.round(frame.offsetWidth||g0.frameW||320));
     const startH=Math.max(24,Math.round(frame.offsetHeight||g0.frameH||(startW/(g0.aspect||1.5))));
     const fullW=startW/g0.visW;
     const fullH=startH/g0.visH;
     const rad=g0.rotate*Math.PI/180;
     const cos=Math.cos(rad),sin=Math.sin(rad);
     const align=normalizeImageAlign(curNode.attrs.align);
     const xMult=(align==='center'&&g0.rotate===0)?2:1;
     let nextCrop={...startCrop};
     let latestW=startW;
     dom.draggable=false;
     dom.classList.add('is-cropping');
     badge.hidden=false;
     badge.textContent=`Che hình: ${startW} × ${startH} px`;
     try{edgeEl.setPointerCapture(ev.pointerId);}catch{}

     const onMove=mEv=>{
      const dx=mEv.clientX-startX,dy=mEv.clientY-startY;
      const localDx=dx*cos+dy*sin;
      const localDy=-dx*sin+dy*cos;
      nextCrop={...startCrop};
      latestW=startW;
      if(dir==='e'){
       const maxR=Math.min(85-startCrop.cropLeft,100-startCrop.cropLeft-(48/fullW)*100);
       nextCrop.cropRight=Math.max(0,Math.min(Math.max(0,maxR),Math.round((startCrop.cropRight+(-localDx*xMult/fullW)*100)*10)/10));
       const visW=(100-nextCrop.cropLeft-nextCrop.cropRight)/100;
       latestW=Math.max(48,Math.min(680,Math.round(fullW*visW)));
      }else if(dir==='w'){
       const maxL=Math.min(85-startCrop.cropRight,100-startCrop.cropRight-(48/fullW)*100);
       nextCrop.cropLeft=Math.max(0,Math.min(Math.max(0,maxL),Math.round((startCrop.cropLeft+(localDx*xMult/fullW)*100)*10)/10));
       const visW=(100-nextCrop.cropLeft-nextCrop.cropRight)/100;
       latestW=Math.max(48,Math.min(680,Math.round(fullW*visW)));
      }else if(dir==='s'){
       const maxB=Math.min(85-startCrop.cropTop,100-startCrop.cropTop-(24/fullH)*100);
       nextCrop.cropBottom=Math.max(0,Math.min(Math.max(0,maxB),Math.round((startCrop.cropBottom+(-localDy/fullH)*100)*10)/10));
      }else if(dir==='n'){
       const maxT=Math.min(85-startCrop.cropBottom,100-startCrop.cropBottom-(24/fullH)*100);
       nextCrop.cropTop=Math.max(0,Math.min(Math.max(0,maxT),Math.round((startCrop.cropTop+(localDy/fullH)*100)*10)/10));
      }
      nextCrop=normalizeImageCrop(nextCrop);
      const nextG=applyVisual({...curNode.attrs,...nextCrop,width:latestW,natW,natH});
      badge.textContent=`Che hình: ${latestW} × ${nextG.frameH||Math.round(latestW/(nextG.aspect||1.5))} px`;
     };
     const onEnd=(cancelled=false)=>{
      dom.draggable=true;
      dom.classList.remove('is-cropping');
      badge.hidden=true;
      if(cancelled){applyVisual(curNode.attrs);return;}
     const pos=typeof getPos==='function'?getPos():null;
      const changed=nextCrop.cropTop!==startCrop.cropTop||nextCrop.cropRight!==startCrop.cropRight||nextCrop.cropBottom!==startCrop.cropBottom||nextCrop.cropLeft!==startCrop.cropLeft||latestW!==normalizeImageWidth(curNode.attrs.width);
      if(Number.isInteger(pos)&&changed){
       editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...curNode.attrs,...nextCrop,width:latestW,natW,natH}));
       try{editor.commands.setNodeSelection(pos);}catch{}
       focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
      }else{
       applyVisual(curNode.attrs);
      }
     };
     trackImageGesture(onMove,onEnd,ev.pointerId);
    });
   }

   // 3. WORD-STYLE TOP ROTATION ANTENNA HANDLE
   rotateBtn.addEventListener('dblclick',ev=>{
    if(!editor.isEditable)return;
    ev.preventDefault();
    ev.stopPropagation();
    const pos=typeof getPos==='function'?getPos():null;
    if(!Number.isInteger(pos))return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...curNode.attrs,rotate:0}));
    try{editor.commands.setNodeSelection(pos);}catch{}
    focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
   });
   rotateBtn.addEventListener('pointerdown',ev=>{
    if(!editor.isEditable||ev.button!==0||activeGesture)return;
    ev.preventDefault();
    ev.stopPropagation();
    selectSelf();
    const rect=frame.getBoundingClientRect();
    const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
    const startPtrAngle=Math.atan2(ev.clientY-cy,ev.clientX-cx)*180/Math.PI;
    const startRot=normalizeImageRotate(curNode.attrs.rotate);
    const natW=measuredW||img.naturalWidth||normalizeImageDim(curNode.attrs.natW)||Math.max(100,Math.round(frame.offsetWidth||320));
    const natH=measuredH||img.naturalHeight||normalizeImageDim(curNode.attrs.natH)||Math.max(80,Math.round(frame.offsetHeight||200));
    const concreteW=normalizeImageWidth(curNode.attrs.width)||Math.max(80,Math.min(680,Math.round(frame.offsetWidth||320)));
    let latestRot=startRot;
    let moved=false;
    dom.draggable=false;
    dom.classList.add('is-rotating');
    badge.hidden=false;
    badge.textContent=`Xoay: ${latestRot}°`;
    try{rotateBtn.setPointerCapture(ev.pointerId);}catch{}

    const onMove=mEv=>{
     moved=true;
     const curAngle=Math.atan2(mEv.clientY-cy,mEv.clientX-cx)*180/Math.PI;
     let deg=normalizeImageRotate(startRot+(curAngle-startPtrAngle));
     if(mEv.shiftKey){
      deg=(Math.round(deg/15)*15)%360;
     }else{
      for(const snap of [0,90,180,270,360]){
       if(Math.abs(deg-snap)<=4){deg=snap%360;break;}
      }
     }
     latestRot=deg;
     applyVisual({...curNode.attrs,width:concreteW,rotate:latestRot,natW,natH});
     badge.textContent=`Xoay: ${latestRot}°`;
    };
    const onEnd=(cancelled=false)=>{
     dom.draggable=true;
     dom.classList.remove('is-rotating');
     badge.hidden=true;
     if(cancelled){applyVisual(curNode.attrs);return;}
     const pos=typeof getPos==='function'?getPos():null;
     if(moved&&Number.isInteger(pos)&&latestRot!==startRot){
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...curNode.attrs,width:concreteW,rotate:latestRot,natW,natH}));
      try{editor.commands.setNodeSelection(pos);}catch{}
      focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
     }else{
      applyVisual(curNode.attrs);
     }
    };
    trackImageGesture(onMove,onEnd,ev.pointerId);
   });

   paint(node);
   return {
    dom,
    update(n){
     if(n.type.name!=='image')return false;
     paint(n);
     return true;
    },
    selectNode(){
     dom.classList.add('is-selected');
     syncMoveButtons();
     paintToolbar(editor);
    },
    deselectNode(){
     dom.classList.remove('is-selected');
    },
    stopEvent(ev){
     if(ev.type==='dragstart'||ev.type==='dragover'||ev.type==='drop')return false;
     return Boolean(ev.target?.closest?.('.rich-image-toolbar,.rich-image-corner,.rich-image-crop-edge,.rich-image-rotate-handle,.rich-image-caption'));
    },
    destroy(){viewDestroyed=true;activeGesture?.();},
    ignoreMutation(){return true;},
   };
  };
 },
});
const ID_NODE_TYPES=['paragraph','heading','table','mathInline','image'];
function assignIds(doc){
 const copy=structuredClone(doc),seen=new Set();
 function walk(node){
  if(ID_NODE_TYPES.includes(node.type)){
   const prior=node.attrs?.id;
   const id=prior&&!seen.has(prior)?prior:uid();
   node.attrs={...node.attrs,id};
   seen.add(id);
  }
  for(const child of node.content||[])walk(child);
 }
 walk(copy);
 return copy;
}
function lineToParagraph(line){return {type:'paragraph',attrs:{id:uid()},content:mathParts(line).map(p=>p.latex?{type:'mathInline',attrs:{id:uid(),latex:p.latex,display:p.display}}:{type:'text',text:p.text}).filter(p=>p.type!=='text'||p.text)};}
const PIPE_ROW_RE=/^\s*\|(?:[^|\n]*\|)+\s*$/;
const PIPE_SEP_RE=/^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/;
function splitPipeCells(line){
 const inner=String(line||'').trim().slice(1,-1),cells=[];
 let cur='',inMath=false;
 for(let idx=0;idx<inner.length;idx++){
  const ch=inner[idx];
  if(ch==='\\'&&inner[idx+1]==='|'){cur+='|';idx++;continue;}
  if(ch==='$'&&inner[idx-1]!=='\\')inMath=!inMath;
  if(ch==='|'&&!inMath){cells.push(cur.trim());cur='';continue;}
  cur+=ch;
 }
 cells.push(cur.trim());
 return cells;
}
export function textToRich(text){
 const lines=String(text||'').split('\n'),content=[];
 for(let i=0;i<lines.length;i++){
  const fence=lines[i].match(/^```([a-z0-9_+-]*)\s*$/i);
  if(fence){
   let end=-1;
   for(let j=i+1;j<lines.length;j++)if(/^```\s*$/.test(lines[j])){end=j;break;}
   if(end!==-1){
    const codeText=lines.slice(i+1,end).join('\n');
    const lang=fence[1]||null;
    content.push({type:'codeBlock',attrs:{language:lang},content:codeText?[{type:'text',text:codeText}]:[]});
    i=end;
    continue;
   }
  }
  if(PIPE_ROW_RE.test(lines[i])){
   let j=i;
   while(j<lines.length&&PIPE_ROW_RE.test(lines[j]))j++;
   if(j-i>=2){
    const dataRows=lines.slice(i,j).filter(line=>!PIPE_SEP_RE.test(line)).map(splitPipeCells);
    if(dataRows.length>=2){
     const colCount=Math.max(1,...dataRows.map(cells=>cells.length));
     content.push({
      type:'table',
      attrs:{id:uid()},
      content:dataRows.map((cells,rowIdx)=>({
       type:'tableRow',
       content:Array.from({length:colCount},(_,colIdx)=>({
        type:rowIdx===0?'tableHeader':'tableCell',
        content:[lineToParagraph(cells[colIdx]||'')],
       })),
      })),
     });
     i=j-1;
     continue;
    }
   }
  }
  content.push(lineToParagraph(lines[i]));
 }
 return {type:'doc',content};
}
export function richPlain(doc){return documentPlain(doc);}
function solutionStepsText(q,fallback=''){
 const steps=detailedSolutionSteps(q);
 if(steps.length)return steps.join('\n');
 return Array.isArray(q?.solutionSteps)&&q.solutionSteps.length?q.solutionSteps.join('\n'):fallback||q?.explanation||'';
}
export function notationRichDocument(node){
 if(!node||typeof node!=='object')return node;
 if(node.type==='codeBlock'||node.type==='image')return structuredClone(node);
 if(node.type==='mathInline')return {...node,attrs:{...node.attrs,latex:canonicalMathLatex(node.attrs.latex)}};
 if(['paragraph','heading'].includes(node.type)&&(node.content||[]).every(n=>['text','mathInline','hardBreak'].includes(n.type))){
  const texts=(node.content||[]).filter(n=>n.type==='text'),marks=texts[0]?.marks||[];
  if(texts.every(n=>JSON.stringify(n.marks||[])===JSON.stringify(marks))){
   const normalized=explanationMathText(documentPlain(node)),parsed=textToRich(normalized);
   if(parsed.content.length===1)return {...node,content:(parsed.content[0].content||[]).map(n=>n.type==='text'&&marks.length?{...n,marks}:n)};
  }
 }
 return {...node,...(node.content?{content:node.content.flatMap(n=>{
  if(n.type!=='text')return [notationRichDocument(n)];
  return mathParts(explanationMathText(n.text)).map(p=>p.latex?{type:'mathInline',attrs:{latex:p.latex,display:p.display}}:{...n,text:p.text});
 })}:{})};
}
function richMatchesText(doc,text){
 const plain=richPlain(doc);
 return plain===text||plain===richPlain(notationRichDocument(textToRich(text)));
}
function getRuns(doc){const runs=[];for(const [index,b]of(doc.content||[]).entries()){if(index)runs.push({text:'\n'});if(b.type==='codeBlock'){const code=documentPlain(b);if(code)runs.push({text:code});continue;}for(const n of b.content||[]){const marks=Object.fromEntries((n.marks||[]).map(m=>[m.type,m.attrs||true]));runs.push({text:n.type==='text'?n.text:n.type==='mathInline'?(n.attrs.display?'$$':'$')+n.attrs.latex+(n.attrs.display?'$$':'$'):n.type==='hardBreak'?'\n':'',bold:!!marks.bold,italic:!!marks.italic,underline:!!marks.underline,...(marks.textStyle?.color?{color:marks.textStyle.color}:{}),...(marks.textStyle?.fontFamily?{fontFamily:marks.textStyle.fontFamily}:{}),...(marks.textStyle?.fontSize?{fontSize:marks.textStyle.fontSize}:{}),...(marks.highlight?.color?{highlight:marks.highlight.color}:{})});}}return runs;}
function descriptor(editor){const n=editor.options.element,q=ctx.qget(n.dataset.richId),field=n.dataset.richField||'stem',index=Number(n.dataset.richIndex)||0;if(!q)return null;const holder=field==='rubric'?q.rubric?.[index]:q;return {q,field,index,holder,value:field==='solutionSteps'?solutionStepsText(q,n.dataset.initialText):field==='rubric'?holder?.text:field==='option'?q.options[index]:q[field],doc:field==='rubric'?holder?.richDoc:field==='option'?q.optionDocs?.[index]:q[field==='stem'?'richDoc':field+'Doc']};}
const clearTimers=()=>{for(const timer of timers.values())clearTimeout(timer);timers.clear();};
function cleanRichDoc(node){
 if(!node||typeof node!=='object')return node;
 if(Array.isArray(node))return node.map(cleanRichDoc);
 const next={...node};
 if(next.attrs&&typeof next.attrs==='object'){
  const attrs=Object.fromEntries(Object.entries(next.attrs).filter(([,v])=>v!=null));
  if(Object.keys(attrs).length)next.attrs=attrs;else delete next.attrs;
 }
 if(Array.isArray(next.content))next.content=next.content.map(cleanRichDoc);
 if(Array.isArray(next.marks)){
  next.marks=next.marks.map(cleanRichDoc).filter(m=>!(m&&(m.type==='textStyle'||m.type==='highlight')&&!m.attrs));
  if(!next.marks.length)delete next.marks;
 }
 return next;
}
function readEditorDoc(editor){
 return cleanRichDoc(editor.getJSON());
}
function applyRichFieldDoc(q,field,index,holder,rawDoc){
 const doc=cleanRichDoc(rawDoc),text=richPlain(doc);
 if(field==='solutionSteps'){
  q.solutionSteps=text.split('\n').map(s=>s.trim()).filter(Boolean);
  q.solutionStepsDoc=doc;
 }else if(field==='rubric'){
  holder.text=text;
  holder.richDoc=doc;
 }else if(field==='option'){
  q.options[index]=text;
  (q.optionDocs??=[])[index]=doc;
 }else{
  q[field]=text;
  q[field==='stem'?'richDoc':field+'Doc']=doc;
  if(field==='stem')q.runs=getRuns(doc);
 }
 return text;
}
function flush(editor){if(!editor)return;const key=editor.options?.element?.dataset?.editorKey;if(key){clearTimeout(timers.get(key));timers.delete(key);}if(!dirty.has(editor)||editor.isDestroyed||!editor.options.element.isConnected)return;
 if(editor.view.composing){
  if(key)timers.set(key,setTimeout(()=>flush(editor),550));
  return;
 }
 const d=descriptor(editor);if(!d?.holder)return;const {q,field,index,holder}=d,doc=readEditorDoc(editor),text=richPlain(doc);dirty.delete(editor);if(JSON.stringify(cleanRichDoc(d.doc))===JSON.stringify(doc)&&d.value===text)return;const changed=d.value!==text,imagesChanged=countImageNodes(d.doc)!==countImageNodes(doc);ctx.change('Sửa '+({stem:'đề bài',explanation:'lời giải',rubric:'bước chấm',option:'phương án'}[field]||'nội dung')+' '+(ctx.exam().questions.indexOf(q)+1),()=>{applyRichFieldDoc(q,field,index,holder,doc);if(changed||imagesChanged){if(changed&&field==='stem'&&q.rule&&!q.rule.startsWith('math-')){q.dataLinked=true;q.rule=null;}touch(q);check(ctx.exam(),q);}},{renderPage:false,coalesceKey:q.id+':'+field+':'+index});if((changed||imagesChanged)&&(focused===editor||ctx.getSelected?.()===q.id))capture(editor);else ctx.refreshInline();if(changed&&field==='stem')ctx.onManualChange?.(q);document.dispatchEvent(new CustomEvent('editor-content-changed',{detail:{id:q.id,field}}));}
export function prepareExamRichSync(exam,{answers=true}={}){
 const changes=[];
 const stage=(holder,key,text,label,fallback=null)=>{
  const original=holder?.[key]||fallback;if(!original)return;
  const before=documentPlain(original),after=String(text??'');
  if(before===after){if(fallback&&!holder[key])changes.push(()=>{holder[key]=structuredClone(fallback);});return;}
  if(!richSchema){const temporary=new Editor({element:document.createElement('div'),extensions:richEditorExtensions(),content:{type:'doc',content:[{type:'paragraph'}]},editable:false,injectCSS:false});richSchema=temporary.schema;temporary.destroy();}
  try{
   const repaired=reconcileEditorRich(original,before,after);
   const images=[];const metadata=new Map();
   const collect=node=>{if(node.type==='image')images.push(node);if(node.attrs?.id)metadata.set(node.attrs.id,node);for(const child of node.content||[])collect(child);};collect(original);
   let imageIndex=0;
   const preserve=node=>{if(node.type==='image'){const image=images[imageIndex++];if(!image)throw Error('Ảnh trong câu hỏi đã thay đổi');return structuredClone(image);}const source=metadata.get(node.attrs?.id);return {...node,...(source?.type===node.type&&source.attrs?{attrs:{...structuredClone(source.attrs),...(node.type==='mathInline'?{latex:node.attrs.latex,display:node.attrs.display}:{})}}:{}),...(node.content?{content:node.content.map(preserve)}:{})};};
   const retained=repaired?preserve(repaired):null;
   if(!retained||imageIndex!==images.length||documentPlain(retained)!==after)throw Error('Không giữ được nội dung hoặc hình ảnh');
   if(!repaired||documentPlain(repaired)!==after)throw Error('Không giữ được cấu trúc định dạng');
   changes.push(()=>{holder[key]=retained;});
  }catch(error){throw Error(label+': chưa đồng bộ được định dạng an toàn. '+error.message);}
 };
 for(const [index,q]of(exam.questions||[]).entries()){
  const runsDoc=!q.richDoc&&q.runs?.length?{type:'doc',content:[{type:'paragraph',content:q.runs.filter(r=>r.text).map(r=>({type:'text',text:r.text,marks:[...['bold','italic','underline'].filter(key=>r[key]).map(type=>({type})),...(r.color?[{type:'textStyle',attrs:{color:r.color}}]:[]),...(r.highlight?[{type:'highlight',attrs:{color:r.highlight}}]:[])]}))}]}:null;
  stage(q,'richDoc',q.stem,`Câu ${index+1} · đề bài`,runsDoc);
  if(answers)stage(q,'explanationDoc',q.explanation,`Câu ${index+1} · lời giải`);
  for(const [i,text]of(q.options||[]).entries())if(q.optionDocs?.[i])stage(q.optionDocs,i,text,`Câu ${index+1} · phương án ${String.fromCharCode(65+i)}`);
  if(answers)for(const [i,row]of(q.rubric||[]).entries())stage(row,'richDoc',row.text,`Câu ${index+1} · barem ${i+1}`);
 }
 return {count:changes.length,apply(){for(const change of changes)change();}};
}

export function hasPendingEditorChanges(){
 return [...editors.values()].some(editor=>dirty.has(editor)&&!editor.isDestroyed&&editor.options.element.isConnected);
}
export function flushEditor(){
 if([...editors.values()].some(editor=>editor.options.element.isConnected&&editor.view.composing))return false;
 for(const timer of timers.values())clearTimeout(timer);
 timers.clear();
 for(const editor of editors.values())flush(editor);
 return true;
}
function saveCursor(editor){
 if(!editor||editor.isDestroyed||!editor.options?.element?.isConnected)return null;
 const key=editor.options.element.dataset.editorKey;
 if(!key)return null;
 const {from,to}=editor.state.selection;
 const snap={key,from,to};
 lastCursors.set(key,snap);
 lastCursor=snap;
 return snap;
}
export function captureEditorCursor(preferredKey=null){
 const activeKey=currentEditorKey();
 if(preferredKey){
  const ed=editors.get(preferredKey);
  if(ed&&!ed.isDestroyed&&ed.options.element.isConnected){
   if(focused===ed)return saveCursor(ed);
   if(lastCursors.has(preferredKey))return {...lastCursors.get(preferredKey)};
  }else if(lastCursors.has(preferredKey)){
   return {...lastCursors.get(preferredKey)};
  }
 }
 if(activeKey){
  const live=saveCursor(focused);
  if(live)return {...live};
 }
 return lastCursor?{...lastCursor}:null;
}
function captureScope(editor,from,to){if(!editor||editor.isDestroyed||!editor.options.element.isConnected||editor.view.composing)return null;focused=editor;const key=editor.options.element.dataset.editorKey;if(key){const snap={key,from,to};lastCursors.set(key,snap);lastCursor=snap;}flush(editor);const d=descriptor(editor);if(!d)return null;ctx.setSelected(d.q.id);paintToolbar(editor);const field=d.field==='option'?'options':d.field,liveDoc=editor.getJSON(),rawText=String(d.value||''),sourceDoc=d.doc&&documentPlain(d.doc)===rawText&&richPositionMap(d.doc).offsets.length===richPositionMap(liveDoc).offsets.length?d.doc:liveDoc,range=richSelection(sourceDoc,from,to);if(from!==to&&(!range||!range.text.trim()))return null;const whole=from===to,text=rawText;const scope={id:d.q.id,version:d.q.v,field,...(['rubric','options'].includes(field)?{index:d.index}:{}),...(whole?{start:0,end:text.length,text,wholeField:true,origin:'caret'}:{...range,wholeField:false,origin:'selection'}),blockId:d.q.blockIds?.[field]};ctx.setSelection(scope);document.dispatchEvent(new CustomEvent('editor-selection-changed',{detail:scope}));ctx.refreshInline();return scope;}
function capture(editor){const {from,to}=editor.state.selection;return captureScope(editor,from,to);}
export function captureDOMSelection(){const sel=getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount)return null;const owner=n=>(n?.nodeType===1?n:n?.parentElement)?.closest('.stem-editor,.rich-field-editor'),a=owner(sel.anchorNode),z=owner(sel.focusNode);if(!a||a!==z)return null;const editor=editors.get(a.dataset.editorKey);if(!editor||editor.isDestroyed)return null;try{const first=editor.view.posAtDOM(sel.anchorNode,sel.anchorOffset),last=editor.view.posAtDOM(sel.focusNode,sel.focusOffset);return captureScope(editor,Math.min(first,last),Math.max(first,last));}catch{return null;}}
function paintToolbar(editor){
 const selImg=selectedImageInEditor(editor);
 const attrs=editor.getAttributes(editor.isActive('heading')?'heading':'paragraph');
 const activeAlign=selImg?normalizeImageAlign(selImg.node.attrs.align):(['left','center','right'].includes(attrs.textAlign)?attrs.textAlign:'left');
 document.dispatchEvent(new CustomEvent('editor-format-state',{detail:{...attrs,textAlign:activeAlign,imageSelected:Boolean(selImg)}}));
 document.querySelectorAll('[data-ruler-handle]').forEach(n=>n.value=String(Number(attrs[n.dataset.rulerHandle])||0));
 for(const [id,mark,key,fallback] of [['text-color','textStyle','color','#111111'],['highlight-color','highlight','color','#ffe500']]){const n=document.getElementById(id),value=editor.getAttributes(mark)?.[key]||fallback;if(n&&/^#[0-9a-f]{6}$/i.test(value)){n.value=value;n.parentElement.style.setProperty('--selected-color',value);}}
 const style=document.getElementById('paragraph-style');if(style)style.value=editor.isActive('heading')?'h'+attrs.level:'normal';
 for(const name of ['bold','italic','underline'])document.querySelectorAll('[data-action="format"][data-command="'+name+'"]').forEach(n=>{n.classList.toggle('is-active',editor.isActive(name));n.setAttribute('aria-pressed',String(editor.isActive(name)));});
 for(const al of ['left','center','right']){
  document.querySelectorAll(`[data-action="align-${al}"]`).forEach(n=>{
   const on=activeAlign===al;
   n.classList.toggle('is-active',on);
   n.setAttribute('aria-pressed',String(on));
  });
 }
}
function isRichEditorEmpty(ed){
 if(!ed||ed.isDestroyed)return false;
 if(ed.isEmpty)return true;
 const doc=ed.getJSON();
 if(richPlain(doc).trim())return false;
 if(docHasImage(doc))return false;
 return !(doc?.content||[]).some(n=>n.type==='table'||n.type==='codeBlock'||(n.content||[]).some(c=>c.type==='mathInline'));
}
function syncEditorPlaceholderState(ed,container){
 if(!ed||ed.isDestroyed||!container)return;
 const empty=isRichEditorEmpty(ed);
 container.classList.toggle('is-editor-empty',empty);
 ed.view?.dom?.classList?.toggle('is-editor-empty',empty);
}
function richEditorExtensions(){return [ParagraphLayout,StarterKit.configure({undoRedo:{depth:100,newGroupDelay:400},link:{openOnClick:false}}),StyledText,Color,Highlight.configure({multicolor:true}),TextAlign.configure({types:['paragraph','heading']}),Table.configure({resizable:false}),TableRow,TableHeader,TableCell,UniqueID.configure({types:ID_NODE_TYPES,generateID:uid}),InlineMath,RichImage];}
function createEditor(container){if(container.dataset.editorMounted)return editors.get(container.dataset.editorKey)||null;container.dataset.editorMounted='true';const key=container.dataset.editorKey,q=ctx.qget(container.dataset.richId),field=container.dataset.richField||'stem',index=Number(container.dataset.richIndex)||0;if(!q)return null;let text=field==='solutionSteps'?solutionStepsText(q,container.dataset.initialText):field==='rubric'?q.rubric[index]?.text:field==='option'?q.options[index]:q[field];let saved=field==='rubric'?q.rubric[index]?.richDoc:field==='option'?q.optionDocs?.[index]:q[field==='stem'?'richDoc':field+'Doc'];const content=saved&&richMatchesText(saved,text)?saved:field==='stem'&&q.runs?.length?{type:'doc',content:[{type:'paragraph',content:q.runs.filter(r=>r.text).map(r=>({type:'text',text:r.text,marks:[...(r.bold?[{type:'bold'}]:[]),...(r.italic?[{type:'italic'}]:[]),...(r.underline?[{type:'underline'}]:[]),...(r.color?[{type:'textStyle',attrs:{color:r.color}}]:[]),...(r.highlight?[{type:'highlight',attrs:{color:r.highlight}}]:[])]}))}]}:textToRich(['explanation','rubric','solutionSteps'].includes(field)?explanationMathText(text):text);container.innerHTML='';container.classList.remove('rich-pending');const placeholder=container.dataset.placeholder||'';const editor=new Editor({element:container,editable:!document.querySelector('.paper.ai-writing'),extensions:richEditorExtensions(),content:assignIds(notationRichDocument(content)),editorProps:{attributes:{'aria-label':container.getAttribute('aria-label'),...(placeholder?{'data-placeholder':placeholder}:{})},handlePaste(view,event){if(!editor.isEditable)return false;const items=Array.from(event.clipboardData?.items||[]);const imgItem=items.find(it=>it.kind==='file'&&/^image\/(?:png|jpe?g|webp)$/i.test(it.type||''));if(!imgItem)return false;const file=imgItem.getAsFile?.();if(!file)return false;event.preventDefault();readImageFileAsDataUrl(file).then(src=>{if(editor.isDestroyed)return;const imgId=uid();const node={type:'image',attrs:{id:imgId,src,alt:'',align:'center',width:null}};editor.chain().focus().insertContent(node).run();let pPos=null;editor.state.doc.descendants((n,p)=>{if(n.type.name==='image'&&n.attrs.id===imgId)pPos=p;});if(Number.isInteger(pPos))try{editor.commands.setNodeSelection(pPos);}catch{}focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();ctx?.toast?.('Đã dán hình ảnh vào vị trí con trỏ.');}).catch(err=>ctx?.toast?.(err?.message||'Chưa dán được hình ảnh.'));return true;},handleDrop(view,event,_slice,moved){if(moved||!editor.isEditable)return false;const files=Array.from(event.dataTransfer?.files||[]);const imgFile=files.find(f=>/^image\/(?:png|jpe?g|webp)$/i.test(f.type||'')||/\.(?:png|jpe?g|webp)$/i.test(f.name||''));if(!imgFile)return false;event.preventDefault();const hit=view.posAtCoords({left:event.clientX,top:event.clientY});readImageFileAsDataUrl(imgFile).then(src=>{if(editor.isDestroyed)return;const imgId=uid();const node={type:'image',attrs:{id:imgId,src,alt:'',align:'center',width:null}};const chain=editor.chain().focus();if(hit&&Number.isInteger(hit.pos))chain.setTextSelection(hit.pos);chain.insertContent(node).run();let dPos=null;editor.state.doc.descendants((n,p)=>{if(n.type.name==='image'&&n.attrs.id===imgId)dPos=p;});if(Number.isInteger(dPos))try{editor.commands.setNodeSelection(dPos);}catch{}focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();ctx?.toast?.('Đã thả hình ảnh vào đúng vị trí.');}).catch(err=>ctx?.toast?.(err?.message||'Chưa thả được hình ảnh.'));return true;},handleKeyDown(view,event){if(event.isComposing||view.composing)return false;if(event.key==='Enter'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&view.state.selection?.node?.type?.name==='image'){event.preventDefault();const afterPos=view.state.selection.to;editor.chain().focus().insertContentAt(afterPos,{type:'paragraph',attrs:{id:uid()}}).setTextSelection(afterPos+1).run();return true;}if((event.ctrlKey||event.metaKey)&&!event.altKey){const k=event.key.toLowerCase();if(k==='z'||k==='y'){event.stopPropagation();event.preventDefault();if(k==='y'||(k==='z'&&event.shiftKey)){const applied=localUserEdited.has(editor)&&Boolean(editor.commands.redo?.());if(!applied&&ctx?.exam?.()?.redo?.length){dirty.delete(editor);clearTimers();void ctx.act?.('redo');}}else{const applied=localUserEdited.has(editor)&&Boolean(editor.commands.undo?.());if(!applied&&ctx?.exam?.()?.undo?.length){dirty.delete(editor);clearTimers();void ctx.act?.('undo');}}return true;}}if(handlePaperFlowKeyDown(view,event,editor))return true;return false;}},onFocus(){if(documentSelection)clearDocumentSelection();focused=editor;saveCursor(editor);ctx.setSelected(q.id);paintToolbar(editor);capture(editor);syncEditorPlaceholderState(editor,container);},onSelectionUpdate(){if(bulkFormatting)return;saveCursor(editor);if(!editor.state.selection.empty)capture(editor);else paintToolbar(editor);},onUpdate({transaction}){syncEditorPlaceholderState(editor,container);if(bulkFormatting)return;if(!transaction.docChanged||transaction.getMeta('addToHistory')===false||transaction.getMeta('__uniqueIDTransaction'))return;localUserEdited.add(editor);dirty.add(editor);document.querySelectorAll('[data-action="undo"]').forEach(button=>button.disabled=false);focused=editor;saveCursor(editor);clearTimeout(timers.get(key));document.querySelectorAll('[data-save-status]').forEach(n=>n.textContent='Đang lưu…');timers.set(key,setTimeout(()=>flush(editor),550));},onBlur(){saveCursor(editor);syncEditorPlaceholderState(editor,container);flush(editor);}});richSchema=editor.schema;editors.set(key,editor);syncEditorPlaceholderState(editor,container);return editor;}
function mountPendingAtPointer(container, event){
 if(container.dataset.editorMounted||event.button!==0)return;
 createEditor(container);
 const editor=editors.get(container.dataset.editorKey);
 if(!editor?.isEditable)return;
 // Phần xem trước vừa được thay, nên đặt lại con trỏ theo tọa độ bấm.
 const position=editor.view.posAtCoords({left:event.clientX,top:event.clientY});
 event.preventDefault();
 editor.commands.focus(position?.pos,{scrollIntoView:false});
 if(editor.view?.dom&&document.activeElement!==editor.view.dom){
  editor.view.dom.focus({preventScroll:true});
 }
}
export function pendingRichPreviewHTML(q,field,index,text=''){
 if(!q)return richTextHTML(text||'');
 const saved=field==='rubric'?q.rubric?.[index]?.richDoc:field==='option'?q.optionDocs?.[index]:q[field==='stem'?'richDoc':field+'Doc'];
 if(saved&&richMatchesText(saved,text))return renderRichDocument(notationRichDocument(saved));
 if(field==='stem'&&Array.isArray(q.runs)&&q.runs.length&&q.runs.map(r=>r.text).join('')===text)return runsHTML(q.runs);
 return richTextHTML(['explanation','rubric','solutionSteps'].includes(field)?explanationMathText(text):text||'');
}
export function mountEditor(context){documentSelection=false;ctx=context;initPaperFlow({ctx,editors,createEditor,flush,clearTimers,dirty,richPlain,textToRich,assignIds,touch,check,schedulePagesImmediate:()=>schedulePages()});for(const [key,editor]of editors)if(!editor.options.element.isConnected){editor.destroy();editors.delete(key);}observer?.disconnect();observer=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);createEditor(e.target);}},{root:document.querySelector('.paper-scroll'),rootMargin:'450px'});const selectedId=ctx?.getSelected?.()||null;let stemCount=0;document.querySelectorAll('textarea.stem,textarea.rich-field').forEach(textarea=>{const q=ctx.qget(textarea.dataset.id);if(!q)return;const container=document.createElement('div'),field=textarea.dataset.richField||'stem',index=textarea.dataset.richIndex||'0';const eagerStem=field==='stem'&&(stemCount<4||q.id===selectedId);if(field==='stem')stemCount++;container.className=field==='stem'?(eagerStem?'stem-editor':'stem-editor rich-pending'):'rich-field-editor rich-pending';const ph=textarea.getAttribute('placeholder')||textarea.dataset.placeholder||'';Object.assign(container.dataset,{richId:q.id,richField:field,richIndex:index,editorKey:field==='stem'?q.id:q.id+':'+field+':'+index,...(field==='solutionSteps'?{initialText:textarea.value}:{}),...(ph?{placeholder:ph}:{})});container.setAttribute('role','textbox');container.setAttribute('aria-label',textarea.getAttribute('aria-label'));container.setAttribute('aria-multiline','true');container.innerHTML=pendingRichPreviewHTML(q,field,Number(index),textarea.value||'');textarea.replaceWith(container);if(eagerStem)createEditor(container);else{observer.observe(container);container.addEventListener('pointerdown',event=>mountPendingAtPointer(container,event));}});}
export function openRichEditorField(qid,field='explanation'){
 if(!qid||typeof document==='undefined')return false;
 const node=document.querySelector(`.paper [data-rich-id="${CSS.escape(String(qid))}"][data-rich-field="${CSS.escape(String(field))}"]`);
 if(!node)return false;
 let editor=editors.get(node.dataset.editorKey);
 if(!editor||editor.isDestroyed){
  observer?.unobserve?.(node);
  editor=createEditor(node)||editors.get(node.dataset.editorKey);
 }
 if(editor&&!editor.isDestroyed){
  try{editor.commands.focus('end',{scrollIntoView:false});}catch{editor.commands.focus();}
  if(editor.view?.dom&&document.activeElement!==editor.view.dom){
   editor.view.dom.focus({preventScroll:true});
  }
 }
 return true;
}
export function placeEditorCursorAtPoint(editorKey,clientX,clientY){
 if(!editorKey)return false;
 const editor=editors.get(editorKey);
 if(!editor||editor.isDestroyed||!editor.isEditable)return false;
 const hit=editor.view?.posAtCoords?.({left:clientX,top:clientY});
 if(hit&&Number.isInteger(hit.pos)){
  editor.commands.focus(hit.pos,{scrollIntoView:false});
 }else{
  editor.commands.focus('end',{scrollIntoView:false});
 }
 return true;
}
export function initEditor(context){ctx=context;initPaperFlow({ctx,editors,createEditor,flush,clearTimers,dirty,richPlain,textToRich,assignIds,touch,check,schedulePagesImmediate:()=>schedulePages()});document.addEventListener('mousedown',event=>{if(event.target.closest('[data-action="format"],[data-action="align-left"],[data-action="align-center"],[data-action="align-right"],[data-action="align-justify"],[data-priority-more="toolbar"],.priority-more-item'))event.preventDefault();});}
export function currentEditorKey(){return focused&&!focused.isDestroyed?focused.options.element.dataset.editorKey:null;}
export function format(command,value=null){if(documentSelection&&formatWholeDocument(command,value))return;let editor=command==='insertTable'&&value?.editorKey?editors.get(value.editorKey):null;if(!editor||editor.isDestroyed||!editor.options?.element?.isConnected){editor=focused&&!focused.isDestroyed&&focused.options.element.isConnected?focused:editors.get(ctx.getSelected());}if((!editor||editor.isDestroyed)&&command==='insertTable'&&typeof document!=='undefined'){const fallbackKey=value?.editorKey||ctx.getSelected()||ctx.exam?.()?.questions?.[0]?.id;const pendingNode=fallbackKey?document.querySelector(`.paper [data-editor-key="${CSS.escape(String(fallbackKey))}"]`):null;if(pendingNode){observer?.unobserve?.(pendingNode);editor=createEditor(pendingNode)||editors.get(fallbackKey);}}if(!editor)return ctx.toast('Chọn chữ hoặc hình trong nội dung cần định dạng.');if(['left','right','center','justify'].includes(command)){const selImg=selectedImageInEditor(editor);if(selImg){applyAlignToImageNode(editor,selImg.pos,selImg.node,command);return;}const {from,to}=editor.state.selection;const imgHits=[];if(from!==to)editor.state.doc.nodesBetween(from,to,(n,pos)=>{if(n.type.name==='image')imgHits.push({pos,node:n});});editor.chain().focus().setTextAlign(command).run();if(imgHits.length){const nextAlign=normalizeImageAlign(command==='justify'?'center':command);let tr=editor.state.tr;for(const hit of imgHits)tr=tr.setNodeMarkup(hit.pos,undefined,{...hit.node.attrs,align:nextAlign});editor.view.dispatch(tr);}paintToolbar(editor);flush(editor);schedulePages();return;}const chain=command==='paragraphLayout'?editor.chain():editor.chain().focus();if(command==='bold')chain.toggleBold().run();else if(command==='italic')chain.toggleItalic().run();else if(command==='underline')chain.toggleUnderline().run();else if(command==='foreColor')chain.setColor(value).run();else if(command==='hiliteColor')chain.setHighlight({color:value}).run();else if(command==='fontFamily')chain.setMark('textStyle',{fontFamily:value}).run();else if(command==='fontSize')chain.setMark('textStyle',{fontSize:value+'pt'}).run();else if(command==='paragraphLayout'){chain.updateAttributes('paragraph',value).updateAttributes('heading',value).run();}else if(command==='indent'||command==='outdent'){const type=editor.isActive('heading')?'heading':'paragraph',attrs=editor.getAttributes(type);chain.updateAttributes(type,{indentLeft:Math.max(0,Math.min(240,(Number(attrs.indentLeft)||0)+(command==='indent'?24:-24)))}).run();}else if(command==='heading')chain.toggleHeading({level:Number(value)||2}).run();else if(command==='normal')chain.setParagraph().run();else if(command==='bulletList')chain.toggleBulletList().run();else if(command==='orderedList')chain.toggleOrderedList().run();else if(command==='insertTable'){const targetKey=editor.options?.element?.dataset?.editorKey||'';const range=value?.cursor?resolveInsertRange(editor,targetKey,value.cursor):null;const tblOpts={rows:Math.max(1,Math.min(50,Math.trunc(Number(value?.rows)||3))),cols:Math.max(1,Math.min(20,Math.trunc(Number(value?.cols)||3))),withHeaderRow:value?.withHeaderRow!==false};if(range)chain.setTextSelection(range).insertTable(tblOpts).run();else chain.insertTable(tblOpts).run();}else if(command==='link')chain.extendMarkRange('link').setLink({href:value}).run();else if(command==='paragraph')chain.insertContent({type:'paragraph'}).run();else if(command==='horizontalRule')chain.setHorizontalRule().run();else if(command==='clear')chain.unsetAllMarks().clearNodes().run();paintToolbar(editor);flush(editor);}
function resolveInsertRange(editor,targetKey,cursor=null){
 const docSize=editor.state.doc.content.size;
 const maxPos=Math.max(1,docSize-1);
 const clamp=pos=>Math.max(1,Math.min(maxPos,Number.isFinite(Number(pos))?Number(pos):1));
 const saved=(cursor&&cursor.key===targetKey?cursor:null)||lastCursors.get(targetKey);
 if(saved)return {from:clamp(saved.from),to:clamp(Math.max(saved.from,saved.to))};
 const sel=editor.state.selection;
 return {from:clamp(sel.from),to:clamp(sel.to)};
}
function smartInlineMathPayload(doc,from,to,mathNode){
 const nodes=[];
 const $from=doc.resolve(from),$to=doc.resolve(to);
 const beforeNode=$from.nodeBefore,afterNode=$to.nodeAfter;
 const prevChar=beforeNode?.isText?beforeNode.text.slice(-1):beforeNode?.type.name==='mathInline'?'$':'';
 const nextChar=afterNode?.isText?afterNode.text.slice(0,1):afterNode?.type.name==='mathInline'?'$':'';
 if(prevChar&&/[\p{L}\p{N},;:)]|\$/u.test(prevChar))nodes.push({type:'text',text:' '});
 nodes.push(mathNode);
 if(nextChar&&/[\p{L}\p{N}]|\$/u.test(nextChar))nodes.push({type:'text',text:' '});
 return nodes;
}
export function updateInlineMath(qid,pos,attrs,remove=false,key=null){const editor=editors.get(key||qid);if(!editor||editor.isDestroyed)throw Error('Chọn lại công thức sau khi trang đổi.');const at=Number(pos),node=editor.state.doc.nodeAt(at);if(node?.type.name!=='mathInline')throw Error('Vị trí công thức đã đổi. Chọn lại công thức.');if(remove)editor.commands.deleteRange({from:at,to:at+node.nodeSize});else editor.view.dispatch(editor.state.tr.setNodeMarkup(at,undefined,{...node.attrs,...attrs}));focused=editor;saveCursor(editor);flush(editor);}
export function insertInlineMath(qid,latex,display=false,key=null,cursor=null){const actualKey=cursor?.key||key||currentEditorKey()||qid;const editor=editors.get(actualKey)||editors.get(key||currentEditorKey()||qid);if(!editor||editor.isDestroyed)return false;const editorKey=editor.options.element.dataset.editorKey;const range=resolveInsertRange(editor,editorKey,cursor);const payload=smartInlineMathPayload(editor.state.doc,range.from,range.to,{type:'mathInline',attrs:{id:uid(),latex,display}});editor.chain().focus().setTextSelection(range).insertContent(payload).run();focused=editor;saveCursor(editor);flush(editor);return true;}
export function equationHTML(q,katex){return (q.formulas||[]).map(f=>`<button class="formula-block ${f.display===false?'inline-formula':''}" data-action="formula-edit" data-id="${q.id}" data-formula="${f.id}" title="Sửa công thức">${katex.renderToString(canonicalMathLatex(f.latex),{throwOnError:false,trust:false,displayMode:f.display!==false})}</button>`).join('');}
export function newFormula(latex){return {id:uid(),latex,display:true};}
export function setEditorsLocked(locked){for(const ed of editors.values())if(!ed.isDestroyed&&ed.isEditable===locked)ed.setEditable(!locked,false);}

export function selectedTypography(command,value){if(documentSelection){format(command,value);return true;}if(!focused||focused.isDestroyed||focused.state.selection.empty)return false;format(command,value);return true;}

export function scopeForFormula(key,latex,position){const editor=editors.get(key),d=editor&&!editor.isDestroyed&&editor.options.element.isConnected&&descriptor(editor);if(!d)return null;flush(editor);const doc=editor.state.doc,matches=[],canon=canonicalMathLatex(latex);doc.descendants((n,pos)=>{if(n.type.name==='mathInline'&&(n.attrs.latex===latex||canonicalMathLatex(n.attrs.latex)===canon))matches.push({node:n,pos});});const match=position!==undefined?matches.find(m=>m.pos===Number(position)):matches.length===1?matches[0]:null;if(!match)return null;const range=richSelection(doc.toJSON(),match.pos,match.pos+match.node.nodeSize);if(!range)return null;const field=d.field==='option'?'options':d.field;return {id:d.q.id,version:d.q.v,field,...(['rubric','options'].includes(field)?{index:d.index}:{}),...range,origin:'selection',wholeField:false,blockId:d.q.blockIds[field]};}
function retainUnchangedRichNodes(original,result){const originals=new Map();const index=n=>{if(n.attrs?.id)originals.set(n.attrs.id,n);for(const child of n.content||[])index(child);};index(original);const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==null).map(k=>[k,canonical(value[k])])):value;const normalized=n=>JSON.stringify(canonical(n));const walk=n=>{const prior=n.attrs?.id&&originals.get(n.attrs.id);if(prior&&normalized(prior)===normalized(n))return structuredClone(prior);if(n.content)n.content=n.content.map(walk);return n;};return walk(result);}
export function reconcileEditorRich(doc,before,after){if(!doc||documentPlain(doc)!==before||!richSchema)return null;if(before===after)return structuredClone(doc);const beforeImageCount=countImageNodes(doc);const pm=richSchema.nodeFromJSON(doc),projection=richPositionMap(doc);let start=0;while(start<before.length&&start<after.length&&before[start]===after[start])start++;let tail=0;while(tail<before.length-start&&tail<after.length-start&&before[before.length-1-tail]===after[after.length-1-tail])tail++;let end=before.length-tail;for(const u of projection.units)if(u.type==='mathInline'){if(start>u.start&&start<u.end)start=u.start;if(end>u.start&&end<u.end)end=u.end;}const offsetPosition=(offset,endPoint)=>{const exact=projection.units.filter(u=>offset>=u.start&&offset<=u.end&&u.type==='text');if(exact.length){const u=endPoint?exact.at(-1):exact[0];return u.from+offset-u.start;}const unit=projection.units.find(u=>offset===(endPoint?u.end:u.start));if(unit)return endPoint?unit.to:unit.from;const entries=projection.offsets.map((value,pos)=>({value,pos})).filter(x=>x.value===offset);return entries.length?(endPoint?entries[0]:entries.at(-1)).pos:null;};const from=offsetPosition(start,false),to=offsetPosition(end,true);if(from===null||to===null)throw Error('Chọn riêng một đoạn văn hoặc một ô bảng để giữ định dạng khi sửa.');const replacement=after.slice(start,after.length-(before.length-end));const Slice=pm.slice(0,0).constructor,Fragment=pm.content.constructor;const $from=pm.resolve(from),$to=pm.resolve(to);if($from.parent.type.name==='codeBlock'&&$from.parent===$to.parent){try{const slice=new Slice(Fragment.fromArray(replacement?[richSchema.text(replacement)]:[]),0,0),result=pm.replace(from,to,slice).toJSON();if(documentPlain(result)!==after)throw Error('Projection mismatch');return retainUnchangedRichNodes(doc,result);}catch{throw Error('Không thể giữ cấu trúc bảng/đoạn với thay đổi này. Chọn một ô hoặc đoạn nhỏ hơn để sửa.');}}const marks=$from.marks(),fragment=textToRich(replacement);for(const p of fragment.content)for(const n of p.content||[])if(n.type==='text')n.marks=marks.map(m=>m.toJSON());const content=richSchema.nodeFromJSON(fragment);try{const multiline=replacement.includes('\n'),slice=multiline?new Slice(content.content,1,1):new Slice(Fragment.fromArray(content.firstChild?.content.content||[]),0,0),result=pm.replace(from,to,slice).toJSON();if(beforeImageCount>0&&countImageNodes(result)<beforeImageCount)throw Error('IMAGE_LOST');if(documentPlain(result)!==after)throw Error('Projection mismatch');return retainUnchangedRichNodes(doc,result);}catch(err){if(err?.message==='IMAGE_LOST')throw Error('Chọn đoạn văn riêng phía trên hoặc dưới hình ảnh để giữ nguyên hình khi sửa chữ.');throw Error('Không thể giữ cấu trúc bảng/đoạn với thay đổi này. Chọn một ô hoặc đoạn nhỏ hơn để sửa.');}}

export function insertRichContent(qid,content,key=null,cursor=null){const actualKey=cursor?.key||key||currentEditorKey()||qid;const editor=editors.get(actualKey)||editors.get(key||currentEditorKey()||qid);if(!editor||editor.isDestroyed)throw Error('Chọn lại vị trí cần chèn trên trang.');const editorKey=editor.options.element.dataset.editorKey;const range=resolveInsertRange(editor,editorKey,cursor);const payload=content&&!Array.isArray(content)&&content.type==='mathInline'?smartInlineMathPayload(editor.state.doc,range.from,range.to,content):content;editor.chain().focus().setTextSelection(range).insertContent(payload).run();focused=editor;saveCursor(editor);flush(editor);}

function ensureMountedEditor(editorKey){
 if(!editorKey)return null;
 let editor=editors.get(editorKey);
 if(editor&&!editor.isDestroyed&&editor.options?.element?.isConnected)return editor;
 if(typeof document!=='undefined'){
  const node=document.querySelector(`.paper [data-editor-key="${CSS.escape(String(editorKey))}"]`);
  if(node){
   observer?.unobserve?.(node);
   editor=createEditor(node)||editors.get(editorKey);
   if(editor&&!editor.isDestroyed)return editor;
  }
 }
 return null;
}

export function insertRichImage(qid,rawAttrs,key=null,cursor=null){
 const src=sanitizeEditorImageSrc(rawAttrs?.src??rawAttrs?.data);
 if(!src)throw Error('Dữ liệu hình ảnh chưa hợp lệ (hỗ trợ PNG, JPEG, WebP).');
 const crop=normalizeImageCrop(rawAttrs);
 const attrs={
  id:rawAttrs?.id||uid(),
  src,
  alt:String(rawAttrs?.alt??rawAttrs?.caption??'').trim(),
  width:normalizeImageWidth(rawAttrs?.width),
  align:normalizeImageAlign(rawAttrs?.align),
  ...crop,
  rotate:normalizeImageRotate(rawAttrs?.rotate),
  natW:normalizeImageDim(rawAttrs?.natW),
  natH:normalizeImageDim(rawAttrs?.natH),
 };
 const preferredKey=cursor?.key||key||currentEditorKey()||qid;
 let editor=ensureMountedEditor(preferredKey)||ensureMountedEditor(qid);
 if(editor&&!editor.isDestroyed&&editor.isEditable){
  const editorKey=editor.options.element.dataset.editorKey;
  const range=resolveInsertRange(editor,editorKey,cursor);
  const field=editor.options.element.dataset.richField||'stem';
  const atEnd=range.to>=editor.state.doc.content.size-1;
  const payload=(field==='stem'||field==='explanation')&&atEnd
   ?[{type:'image',attrs},{type:'paragraph',attrs:{id:uid()}}]
   :{type:'image',attrs};
  editor.chain().focus().setTextSelection(range).insertContent(payload).run();
  let insertedPos=null;
  editor.state.doc.descendants((n,p)=>{if(n.type.name==='image'&&n.attrs.id===attrs.id)insertedPos=p;});
  if(Number.isInteger(insertedPos))try{editor.commands.setNodeSelection(insertedPos);}catch{}
  focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
  return true;
 }
 const q=ctx?.qget?.(qid);
 if(!q)throw Error('Chọn một câu trên trang để chèn hình.');
 ctx.change('Chèn hình vào câu',()=>{
  const base=q.richDoc&&richMatchesText(q.richDoc,q.stem||'')?structuredClone(q.richDoc):textToRich(q.stem||'');
  base.content=[...(base.content||[]),{type:'image',attrs},{type:'paragraph',attrs:{id:uid()}}];
  applyRichFieldDoc(q,'stem',0,q,base);
  touch(q);check(ctx.exam(),q);
 });
 return true;
}

export function getRichImageInfo(editorKey,pos){
 const editor=ensureMountedEditor(editorKey);
 if(!editor||editor.isDestroyed)return null;
 const at=Number(pos),node=editor.state.doc.nodeAt(at);
 if(!node||node.type.name!=='image')return null;
 const d=descriptor(editor);
 if(!d)return null;
 return {editorKey,pos:at,qid:d.q.id,field:d.field,index:d.index,attrs:{...node.attrs}};
}

export function updateRichImage(editorKey,pos,nextAttrs,remove=false){
 const editor=ensureMountedEditor(editorKey);
 if(!editor||editor.isDestroyed)throw Error('Chọn lại hình ảnh sau khi trang thay đổi.');
 const at=Number(pos),node=editor.state.doc.nodeAt(at);
 if(!node||node.type.name!=='image')throw Error('Vị trí hình ảnh đã đổi. Hãy bấm lại vào hình.');
 if(remove){
  deleteImageNodeInEditor(editor,at,node);
 }else{
  const cropPatch=('cropTop' in (nextAttrs||{})||'cropRight' in (nextAttrs||{})||'cropBottom' in (nextAttrs||{})||'cropLeft' in (nextAttrs||{}))
   ?normalizeImageCrop({...node.attrs,...nextAttrs})
   :{};
  const replacedSrc=nextAttrs?.src!==undefined&&sanitizeEditorImageSrc(nextAttrs.src)&&sanitizeEditorImageSrc(nextAttrs.src)!==node.attrs.src;
  const merged={
   ...node.attrs,
   ...(nextAttrs?.src!==undefined?{src:sanitizeEditorImageSrc(nextAttrs.src)||node.attrs.src}:{}),
   ...(replacedSrc?{cropTop:0,cropRight:0,cropBottom:0,cropLeft:0,natW:null,natH:null}:{}),
   ...(nextAttrs?.alt!==undefined?{alt:String(nextAttrs.alt||'').trim()}:{}),
   ...(nextAttrs?.width!==undefined?{width:normalizeImageWidth(nextAttrs.width)}:{}),
   ...(nextAttrs?.align!==undefined?{align:normalizeImageAlign(nextAttrs.align)}:{}),
   ...cropPatch,
   ...(nextAttrs?.rotate!==undefined?{rotate:normalizeImageRotate(nextAttrs.rotate)}:{}),
   ...(nextAttrs?.natW!==undefined?{natW:normalizeImageDim(nextAttrs.natW)}:{}),
   ...(nextAttrs?.natH!==undefined?{natH:normalizeImageDim(nextAttrs.natH)}:{}),
  };
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at,undefined,merged));
  try{editor.commands.setNodeSelection(at);}catch{}
 }
 focused=editor;saveCursor(editor);paintToolbar(editor);flush(editor);schedulePages();
 return true;
}

export function moveRichImageAcrossFields(sourceKey,pos,targetQid,targetField='stem',targetIndex=0){
 const srcEditor=ensureMountedEditor(sourceKey);
 if(!srcEditor||srcEditor.isDestroyed)throw Error('Không tìm thấy hình ảnh nguồn để chuyển.');
 const at=Number(pos),node=srcEditor.state.doc.nodeAt(at);
 if(!node||node.type.name!=='image')throw Error('Vị trí hình ảnh đã thay đổi. Hãy mở lại hình.');
 const srcDesc=descriptor(srcEditor);
 const targetQ=ctx?.qget?.(targetQid);
 if(!srcDesc||!targetQ)throw Error('Không tìm thấy câu hỏi đích để chuyển hình.');
 const targetIdx=Number(targetIndex)||0;
 if(srcDesc.q.id===targetQ.id&&srcDesc.field===targetField&&srcDesc.index===targetIdx)return false;
 const imgNode={type:'image',attrs:{...node.attrs,id:uid()}};
 const srcTr=srcEditor.state.tr.delete(at,at+node.nodeSize);
 const nextSrcDoc=cleanRichDoc(srcTr.doc.toJSON());

 ctx.change('Chuyển hình ảnh sang vị trí khác',e=>{
  applyRichFieldDoc(srcDesc.q,srcDesc.field,srcDesc.index,srcDesc.holder,nextSrcDoc);
  touch(srcDesc.q);check(e,srcDesc.q);

  const holder=targetField==='rubric'?targetQ.rubric?.[targetIdx]:targetQ;
  if(!holder)throw Error('Mục đích đến chưa tồn tại.');
  const curText=targetField==='rubric'?holder.text:targetField==='option'?targetQ.options?.[targetIdx]:targetQ[targetField];
  const curDoc=targetField==='rubric'?holder.richDoc:targetField==='option'?targetQ.optionDocs?.[targetIdx]:targetQ[targetField==='stem'?'richDoc':targetField+'Doc'];
  const base=curDoc&&richMatchesText(curDoc,curText||'')?structuredClone(curDoc):textToRich(curText||'');
  base.content=[...(base.content||[]),imgNode,...(targetField==='stem'||targetField==='explanation'?[{type:'paragraph',attrs:{id:uid()}}]:[])];
  applyRichFieldDoc(targetQ,targetField,targetIdx,holder,base);
  touch(targetQ);check(e,targetQ);
 });
 return true;
}

function selectWholePaper(){
 const paper=document.querySelector('.paper');if(!paper||!flushEditor())return;
 if(!paper.hasAttribute('tabindex'))paper.tabIndex=-1;
 documentSelection=true;paper.classList.add('document-selection');
 // Đưa focus ra khỏi .ProseMirror lên .paper để SelectionObserver không kéo selection về 0 ngay sau Ctrl+A.
 paper.focus({preventScroll:true});
 const range=document.createRange();range.selectNodeContents(paper);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
}
function clearDocumentSelection(){documentSelection=false;document.querySelector('.paper')?.classList.remove('document-selection');}
export function withDocumentTypography(doc,attribute,value){
 const walk=node=>{
  const next={...node};
  if(node.type==='text'||node.type==='mathInline'){
   const marks=node.marks||[],style=marks.find(mark=>mark.type==='textStyle');
   next.marks=[...marks.filter(mark=>mark.type!=='textStyle'),{type:'textStyle',attrs:{...style?.attrs,[attribute]:value}}];
  }
  if(node.content)next.content=node.content.map(walk);
  return next;
 };
 return walk(doc);
}
function formatWholeDocument(command,value){
 const supported=['bold','italic','underline','foreColor','hiliteColor','fontFamily','fontSize','left','right','center','justify','paragraphLayout','clear'];
 if(!supported.includes(command))return false;
 const typography=['fontFamily','fontSize'].includes(command);
 const pending=[...document.querySelectorAll('.paper [data-editor-key]:not([data-editor-mounted])')];
 if(!typography)pending.forEach(createEditor);
 const live=[...editors.values()].filter(ed=>!ed.isDestroyed&&ed.options.element.isConnected);
 const enable=!live[0]?.isActive(command),updates=[];
 bulkFormatting=true;
 try{for(const ed of live){
  let chain=ed.chain().selectAll();
  if(command==='bold')chain=enable?chain.setBold():chain.unsetBold();
  else if(command==='italic')chain=enable?chain.setItalic():chain.unsetItalic();
  else if(command==='underline')chain=enable?chain.setUnderline():chain.unsetUnderline();
  else if(command==='fontFamily')chain=chain.setMark('textStyle',{fontFamily:value});
  else if(command==='fontSize')chain=chain.setMark('textStyle',{fontSize:value+'pt'});
  else if(command==='foreColor')chain=chain.setColor(value);
  else if(command==='hiliteColor')chain=chain.setHighlight({color:value});
  else if(command==='paragraphLayout')chain=chain.updateAttributes('paragraph',value).updateAttributes('heading',value);
  else if(command==='clear')chain=chain.unsetAllMarks().clearNodes();
  else chain=chain.setTextAlign(command);
  chain.run();
  if(['left','right','center','justify'].includes(command)){
   const imgAlign=normalizeImageAlign(command==='justify'?'center':command);
   const imgHits=[];
   ed.state.doc.descendants((n,p)=>{if(n.type.name==='image')imgHits.push({p,n});});
   if(imgHits.length){
    let tr=ed.state.tr;
    for(const hit of imgHits)tr=tr.setNodeMarkup(hit.p,undefined,{...hit.n.attrs,align:imgAlign});
    ed.view.dispatch(tr);
   }
  }
  clearTimeout(timers.get(ed.options.element.dataset.editorKey));dirty.delete(ed);
  const d=descriptor(ed);if(d)updates.push({...d,doc:readEditorDoc(ed)});
 }}finally{bulkFormatting=false;}
 if(typography)for(const node of pending){
  const q=ctx.qget(node.dataset.richId);if(!q)continue;
  const field=node.dataset.richField||'stem',index=Number(node.dataset.richIndex)||0,holder=field==='rubric'?q.rubric?.[index]:q;
  const text=field==='solutionSteps'?solutionStepsText(q,node.dataset.initialText):field==='rubric'?holder?.text:field==='option'?q.options?.[index]:q[field];
  const saved=field==='rubric'?holder?.richDoc:field==='option'?q.optionDocs?.[index]:q[field==='stem'?'richDoc':field+'Doc'];
  const doc=saved&&richMatchesText(saved,text)?saved:textToRich(['explanation','rubric','solutionSteps'].includes(field)?explanationMathText(text):text);
  updates.push({q,field,index,holder,value:text,doc:withDocumentTypography(doc,command,command==='fontSize'?value+'pt':value)});
  node.style[command]=command==='fontSize'?value+'pt':value;
  node.querySelectorAll('[style]').forEach(child=>{if(child.style[command])child.style[command]=command==='fontSize'?value+'pt':value;});
 }
 const css={bold:['fontWeight',enable?'700':'400'],italic:['fontStyle',enable?'italic':'normal'],underline:['textDecoration',enable?'underline':'none'],fontFamily:['fontFamily',value],fontSize:['fontSize',value+'pt'],foreColor:['color',value],hiliteColor:['backgroundColor',value],left:['textAlign','left'],center:['textAlign','center'],right:['textAlign','right'],justify:['textAlign','justify']}[command];
 ctx.change('Định dạng toàn bộ đề',e=>{
  for(const {q,field,index,holder,value,doc}of updates){
   if(!holder)continue;
   const matched=richMatchesText(doc,value),nextText=applyRichFieldDoc(q,field,index,holder,doc);
   if(!matched&&value!==nextText){touch(q);check(e,q);}
  }
  if(command==='clear')e.documentTypography={};else if(css)(e.documentTypography??={})[css[0]]=css[1];
 },{renderPage:false});
 const paper=document.querySelector('.paper');paper?.querySelectorAll('.paper-editable-text,.instructions,.title-input').forEach(n=>{if(command==='clear')n.removeAttribute('style');else if(css)n.style[css[0]]=css[1];});
 document.dispatchEvent(new Event('editor-content-changed'));selectWholePaper();return true;
}
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
 document.addEventListener('keydown',event=>{
  if(event.isComposing||document.querySelector('#dialog')?.open)return;
  const inPaper=Boolean(event.target.closest?.('.paper'));
  const inToolbar=Boolean(event.target.closest?.('.editing-bar,.menubar-row,.document-bar'));
  if(inPaper&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='a'){event.preventDefault();event.stopImmediatePropagation();selectWholePaper();ctx?.toast?.('Đang chọn toàn đề · bấm Esc để quay lại sửa câu đơn');}
  else if(documentSelection&&(inPaper||inToolbar||!event.target.closest?.('input,textarea,select,[contenteditable="true"]'))&&(event.ctrlKey||event.metaKey)&&['b','i','u'].includes(event.key.toLowerCase())){event.preventDefault();event.stopImmediatePropagation();format({b:'bold',i:'italic',u:'underline'}[event.key.toLowerCase()]);}
  else if(documentSelection&&event.key==='Escape')clearDocumentSelection();
 },true);
 document.addEventListener('pointerdown',event=>{if(event.target.closest?.('.paper'))clearDocumentSelection();},true);
}
