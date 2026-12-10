import {esc} from './core.js';import {richTextHTML} from './math-content.js';
const align=value=>['left','right','center','justify'].includes(value)?value:'left',color=value=>/^#[0-9a-f]{6}$/i.test(value||'')?value:null;
const paragraphExtra=attrs=>{const a=attrs||{},styles=[];for(const [key,css] of [['spaceBefore','margin-top'],['spaceAfter','margin-bottom'],['lineHeight','line-height']])if(typeof a[key]==='number'&&Number.isFinite(a[key])&&a[key]>=0&&a[key]<=96)styles.push(css+':'+a[key]+(key==='lineHeight'?'':'px'));for(const [key,css] of [['keepNext','break-after'],['keepLines','break-inside'],['breakBefore','break-before']])if(a[key])styles.push(css+':'+(key==='breakBefore'?'page':'avoid'));if('widowControl'in a)styles.push('orphans:'+(a.widowControl?2:1),'widows:'+(a.widowControl?2:1));return styles.join(';');};
const safeImageSrc=value=>{
 const s=String(value??'').trim();
 if(!s||/[\x00-\x1f\x7f]/.test(s))return null;
 if(/^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(s))return s;
 if(s.startsWith('/')&&!s.startsWith('//')&&!s.startsWith('/\\'))return s;
 if(/^blob:(?!(?:javascript|vbscript|data):)[^\s]+$/i.test(s))return s;
 if(/^https?:\/\/[^\s]+$/i.test(s))return s;
 return null;
};
export function renderRichDocument(doc){
 if(!doc||typeof doc!=='object'||Array.isArray(doc))return '';
 const node=n=>{
  if(!n||typeof n!=='object')return '';
  if(n.type==='text'){
   const marks=Array.isArray(n.marks)?n.marks:[];
   const hasCode=marks.some(m=>m?.type==='code');
   let text=hasCode?'<code class="inline-code">'+esc(n.text||'')+'</code>':richTextHTML(n.text||'');
   for(const m of marks){
    if(!m||typeof m!=='object'||m.type==='code')continue;
    if(m.type==='bold')text='<strong>'+text+'</strong>';
    else if(m.type==='italic')text='<em>'+text+'</em>';
    else if(m.type==='underline')text='<u>'+text+'</u>';
    else if(m.type==='textStyle'){const styles=[];if(color(m.attrs?.color))styles.push('color:'+color(m.attrs.color));if(['Times New Roman','Arial','Calibri','Cambria','Georgia','Verdana','Tahoma','Trebuchet MS','Arial Narrow','Courier New','Garamond','Palatino Linotype'].includes(m.attrs?.fontFamily))styles.push('font-family:'+m.attrs.fontFamily);if(/^\d{1,2}(?:\.\d)?(?:pt|px)$/.test(m.attrs?.fontSize||''))styles.push('font-size:'+m.attrs.fontSize);if(styles.length)text='<span style="'+esc(styles.join(';'))+'">'+text+'</span>';}
    else if(m.type==='link'&&/^https?:\/\//i.test(m.attrs?.href||''))text='<a href="'+esc(m.attrs.href)+'" rel="noopener noreferrer">'+text+'</a>';
    else if(m.type==='highlight'&&color(m.attrs?.color))text='<mark style="background:'+color(m.attrs.color)+'">'+text+'</mark>';
   }
   return text;
  }
  if(n.type==='mathInline'){
   const latex=n.attrs?.latex==null?'':String(n.attrs.latex);
   if(!latex.trim())return '';
   return richTextHTML((n.attrs?.display?'$$':'$')+latex+(n.attrs?.display?'$$':'$'));
  }
  if(n.type==='image'){
   const src=safeImageSrc(n.attrs?.src??n.attrs?.data);
   if(!src)return '';
   const alt=String(n.attrs?.alt??n.attrs?.caption??'').trim();
   const title=String(n.attrs?.title??'').trim();
   const imgAlign=['left','center','right'].includes(n.attrs?.align)?n.attrs.align:'center';
   const rawW=Number(n.attrs?.width);
   const wStyle=Number.isFinite(rawW)&&rawW>=80?' style="width:'+Math.min(680,Math.round(rawW))+'px;max-width:100%;height:auto"':'';
   return '<figure class="rich-doc-figure is-align-'+imgAlign+'"><img src="'+esc(src)+'" alt="'+esc(alt||'Hình câu hỏi')+'"'+(title?' title="'+esc(title)+'"':'')+wStyle+'>'+(alt?'<figcaption>'+esc(alt)+'</figcaption>':'')+'</figure>';
  }
  if(n.type==='hardBreak')return '<br>';
  if(n.type==='horizontalRule')return '<hr>';
  if(n.type==='codeBlock'){const lang=typeof n.attrs?.language==='string'&&/^[a-z0-9_+-]{1,32}$/i.test(n.attrs.language)?' class="language-'+esc(n.attrs.language)+'"':'';return '<pre><code'+lang+'>'+esc(documentPlain(n))+'</code></pre>';}
  const children=(Array.isArray(n.content)?n.content:[]).map(node).join('');
  if(n.type==='doc')return children;
  if(n.type==='paragraph')return '<p style="margin:0;text-align:'+align(n.attrs?.textAlign)+';margin-left:'+Math.max(0,Math.min(240,Number(n.attrs?.indentLeft)||0))+'px;margin-right:'+Math.max(0,Math.min(240,Number(n.attrs?.indentRight)||0))+'px;text-indent:'+Math.max(-120,Math.min(240,Number(n.attrs?.firstLine)||0))+'px;'+paragraphExtra(n.attrs)+'">'+children+'</p>';
  if(n.type==='heading'){const level=Math.min(6,Math.max(1,Number(n.attrs?.level)||2));return '<h'+level+' style="text-align:'+align(n.attrs?.textAlign)+';margin-left:'+Math.max(0,Math.min(240,Number(n.attrs?.indentLeft)||0))+'px;margin-right:'+Math.max(0,Math.min(240,Number(n.attrs?.indentRight)||0))+'px;text-indent:'+Math.max(-120,Math.min(240,Number(n.attrs?.firstLine)||0))+'px;'+paragraphExtra(n.attrs)+'">'+children+'</h'+level+'>';}
  const tags={table:'table',tableRow:'tr',tableCell:'td',tableHeader:'th',bulletList:'ul',orderedList:'ol',listItem:'li',blockquote:'blockquote'};
  if(tags[n.type])return '<'+tags[n.type]+'>'+children+'</'+tags[n.type]+'>';
  return children;
 };
 return node(doc);
}
export function documentPlain(doc){
 if(!doc||typeof doc!=='object'||Array.isArray(doc))return '';
 const node=n=>{
  if(!n||typeof n!=='object')return '';
  if(n.type==='text')return n.text||'';
  if(n.type==='mathInline'){
   const latex=n.attrs?.latex==null?'':String(n.attrs.latex);
   if(!latex.trim())return '';
   return (n.attrs?.display?'$$':'$')+latex+(n.attrs?.display?'$$':'$');
  }
  if(n.type==='hardBreak')return '\n';
  if(n.type==='image'||n.type==='horizontalRule')return '';
  const children=Array.isArray(n.content)?n.content:[];
  if(n.type==='codeBlock')return children.map(node).join('');
  const join=n.type==='tableRow'?' | ':['doc','blockquote','listItem','bulletList','orderedList','table','tableCell','tableHeader'].includes(n.type)?'\n':'';
  return children.map(node).join(join);
 };
 return node(doc);
}

// Project ProseMirror positions onto the exact serialization used for saving.
// In particular, a formula occupies one editor position but many serialized characters.
export function richPositionMap(doc){
 if(!doc||typeof doc!=='object'||Array.isArray(doc))return {text:'',offsets:[],units:[]};
 const offsets=[],units=[];let text='';
 const isLeafAtom=n=>['mathInline','hardBreak','horizontalRule','image'].includes(n.type);
 const size=n=>!n||typeof n!=='object'?0:n.type==='text'?(n.text||'').length:isLeafAtom(n)?1:2+(Array.isArray(n.content)?n.content:[]).reduce((v,c)=>v+size(c),0);
 const walk=(n,pos,root=false)=>{
  if(!n||typeof n!=='object')return 0;
  const start=text.length;
  offsets[pos]=start;
  if(n.type==='text'){const value=n.text||'';for(let i=0;i<=value.length;i++)offsets[pos+i]=start+i;text+=value;units.push({from:pos,to:pos+value.length,start,end:text.length,type:n.type});return size(n);}
  if(isLeafAtom(n)){text+=(n.type==='horizontalRule'||n.type==='image')?'':documentPlain(n);offsets[pos+1]=text.length;units.push({from:pos,to:pos+1,start,end:text.length,type:n.type});return 1;}
  const separator=n.type==='tableRow'?' | ':['doc','blockquote','listItem','bulletList','orderedList','table','tableCell','tableHeader'].includes(n.type)?'\n':'';
  let next=pos+(root?0:1);offsets[next]=text.length;(Array.isArray(n.content)?n.content:[]).forEach((child,i)=>{if(i)text+=separator;next+=walk(child,next);});offsets[next]=text.length;if(!root)offsets[next+1]=text.length;return root?next-pos:next-pos+1;
 };
 walk(doc,0,true);
 return {text,offsets,units};
}
export function richSelection(doc,from,to){const p=richPositionMap(doc),start=p.offsets[from],end=p.offsets[to];return Number.isInteger(start)&&Number.isInteger(end)&&end>=start?{start,end,text:p.text.slice(start,end)}:null;}
