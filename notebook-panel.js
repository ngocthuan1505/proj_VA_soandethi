import {openPdfSource,pdfSourceUrl} from './source-pdf-preview.js';
import {createNoteEditor} from './note-editor.js';
import {mountSourceSearch} from './notebook-search.js';
import {documentPages} from './assistant-sources.js';
import {sourceTypeIcon,sourceTypeInfo} from './source-icons.js';

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let sourceTab=true,noteId=null,noteExam=null,sortMode='recent',notePositionController=null,noteEditor=null,menuController=null,restoreNoteLayout=()=>{};
const readable=d=>d.notebookNote||documentPages(d).some(p=>String(p.text||'').trim());
const sourceKind=d=>sourceTypeInfo(d).label;
function noteToolbarIcon(id,label,c){
 if(id==='undo'||id==='redo')return c.icon(id);
 if(id==='bold')return '<b>B</b>';
 if(id==='italic')return '<i>I</i>';
 const paths={
  bulletList:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  orderedList:'M10 6h11M10 12h11M10 18h11M3 3h1v5M3 8h3M3 12c0-2 3-2 3 0 0 1-3 2-3 4h3M3 19h2l-1 1c3 0 2 3-1 2',
  codeBlock:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 8l-4 4 4 4M15 8l4 4-4 4'
 };
 return paths[id]?`<svg class="note-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id]}"/></svg>`:label;
}

function confirmDeleteSource(c,doc){
 const examId=c.exam().id;
 c.modal(`Xóa ${escape(doc.name||'nguồn này')}?`,`<div class="source-delete-confirm"><p>Nguồn này sẽ bị xóa khỏi danh sách nguồn của đề. Các câu hỏi và nội dung bạn đã tạo từ nguồn này vẫn được giữ lại.</p><div class="source-delete-actions"><button type="button" data-source-delete-cancel>Hủy</button><button type="button" data-source-delete-confirm>Xóa</button></div></div>`);
 document.querySelector('[data-source-delete-cancel]').onclick=()=>c.act('close');
 document.querySelector('[data-source-delete-confirm]').onclick=event=>{
  event.currentTarget.disabled=true;
  if(c.exam().id!==examId){c.act('close');c.toast('Đề đang mở đã đổi. Chưa xóa nguồn.');return;}
  if(noteId===doc.id)noteId=null;
  c.act('close');
  c.change(doc.notebookNote?'Xóa ghi chú':'Xóa nguồn học liệu',ex=>{
   ex.docs=ex.docs.filter(d=>d.id!==doc.id);
   ex.assistantSources=(ex.assistantSources||[]).filter(id=>id!==doc.id);
   if(ex.assistantSourcePages)delete ex.assistantSourcePages[doc.id];
  });
 };
 document.querySelector('[data-source-delete-cancel]').focus();
}

export function mountNotebookPanel(c){
 const side=document.querySelector('.sidebar'),tabs=side?.querySelector('.tabs');
 if(!tabs)return;
 side.querySelector('.notebook-sources')?.remove();tabs.querySelector('[data-notebook-tab]')?.remove();
 menuController?.abort();menuController=new AbortController();
 document.addEventListener('pointerdown',event=>{document.querySelectorAll('.notebook-source-menu[open],.notebook-sort[open]').forEach(menu=>{if(!menu.contains(event.target))menu.open=false;});},{signal:menuController.signal});
 const e=c.exam();
 if(noteExam!==e.id){noteId=null;noteExam=e.id;}
 const toggle=document.createElement('button');toggle.dataset.notebookTab='';toggle.type='button';toggle.textContent='Nguồn';toggle.className=sourceTab?'active':'';
 tabs.prepend(toggle);
 const panel=document.createElement('section');panel.className='notebook-sources';panel.setAttribute('aria-label','Nguồn học liệu');
 side.querySelector('.side-content').before(panel);
 const sync=()=>{panel.hidden=!sourceTab;side.querySelector('.side-content').hidden=sourceTab;toggle.classList.toggle('active',sourceTab);if(sourceTab)tabs.querySelectorAll('[data-action="tab"]').forEach(n=>n.classList.remove('active'));};
 toggle.onclick=()=>{sourceTab=true;sync();};
 tabs.addEventListener('click',ev=>{if(ev.target.closest('[data-action="tab"]')){sourceTab=false;sync();}});
 const selected=new Set(e.assistantSources||[]),eligible=e.docs.filter(readable);
 const docs=e.docs.map((d,index)=>({d,index})).sort((a,b)=>sortMode==='title'?a.d.name.localeCompare(b.d.name,'vi'):sortMode==='type'?sourceKind(a.d).localeCompare(sourceKind(b.d),'vi')||a.d.name.localeCompare(b.d.name,'vi'):(Number(b.d.updatedAt)||b.index)-(Number(a.d.updatedAt)||a.index)).map(x=>x.d);
 panel.innerHTML=`<div class="notebook-actions"><button type="button" data-action="import-notebook-source">＋ Thêm nguồn</button><button type="button" data-note-new>＋ Tạo ghi chú</button></div><div class="notebook-drop" hidden tabindex="0" role="button" aria-label="Thêm hoặc thả tài liệu">Kéo và thả tài liệu vào đây<small>PDF, Word, Excel, PowerPoint · Link web, Google, YouTube</small></div><div class="notebook-source-tools" ${docs.length?'':'hidden'}><details class="notebook-sort"><summary aria-label="Phân loại nguồn" title="Phân loại nguồn"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 6h16M4 11h10M4 16h4"/></svg></summary><div class="notebook-sort-menu" role="group" aria-label="Thứ tự nguồn">${[['recent','Gần đây'],['title','Tiêu đề'],['type','Loại']].map(([id,label])=>`<button type="button" data-note-sort="${id}" aria-pressed="${sortMode===id}"><span>${label}</span><span aria-hidden="true">${sortMode===id?'✓':''}</span></button>`).join('')}</div></details><label>Chọn tất cả <input type="checkbox" data-note-all ${eligible.length&&eligible.every(d=>selected.has(d.id))?'checked':''} ${eligible.length?'':'disabled'}></label></div><div class="notebook-source-list">${docs.map(d=>`<div class="notebook-source-row"><button type="button" ${d.notebookNote?'data-note-open':'data-action="source"'} data-doc="${escape(d.id)}" title="${escape(d.name)}">${sourceTypeIcon(d)} <span class="notebook-source-name">${escape(d.name)}</span></button><details class="notebook-source-menu"><summary aria-label="Thao tác ${escape(d.name)}">⋮</summary><div><button type="button" data-source-delete="${escape(d.id)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg> Xóa ${d.notebookNote?'ghi chú':'tài liệu'}</button><button type="button" data-source-rename="${escape(d.id)}"><span aria-hidden="true">✎</span> Đổi tên ${d.notebookNote?'ghi chú':'tài liệu'}</button>${d.notebookNote?`<button type="button" data-source-export="${escape(d.id)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 2H6v20h14V8zM14 2v6h6M9 13h8M9 17h8"/></svg>Xuất sang tài liệu</button>`:''}</div></details><input type="checkbox" data-note-source="${escape(d.id)}" aria-label="Dùng nguồn ${escape(d.name)}" ${selected.has(d.id)?'checked':''} ${readable(d)?'':'disabled'}></div>`).join('')||'<div class="notebook-empty"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 2H5v20h14V7zM14 2v5h5M8 12h8M8 16h6"/></svg><strong>Các nguồn đã lưu sẽ xuất hiện ở đây</strong><p>Thêm tệp, trang web hoặc nội dung khác. Sau đó, hãy đặt câu hỏi hoặc tạo nội dung dựa trên các nguồn này.</p><p>Thả tệp vào đây hoặc <button type="button" data-action="import-notebook-source">thêm nguồn</button></p></div>'}</div>`;
 mountSourceSearch(panel,c);
 panel.querySelectorAll('[data-action="source"]').forEach(button=>{
  const doc=e.docs.find(d=>d.id===button.dataset.doc);
  if(doc&&pdfSourceUrl(doc))button.onclick=event=>{event.preventDefault();event.stopPropagation();openPdfSource(c,doc);};
 });
 const all=panel.querySelector('[data-note-all]');all.indeterminate=eligible.some(d=>selected.has(d.id))&&!eligible.every(d=>selected.has(d.id));
 panel.querySelectorAll('[data-note-sort]').forEach(button=>button.onclick=()=>{sortMode=button.dataset.noteSort;c.render();queueMicrotask(()=>document.querySelector('.notebook-sort summary')?.focus());});
 panel.querySelector('.notebook-sort').onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.currentTarget.open=false;event.currentTarget.querySelector('summary').focus();}};
 panel.querySelectorAll('[data-source-rename]').forEach(n=>n.onclick=()=>{const d=c.exam().docs.find(d=>d.id===n.dataset.sourceRename);const name=prompt('Tên mới',d.name);if(!name?.trim())return;c.change('Đổi tên nguồn',ex=>{const doc=ex.docs.find(x=>x.id===d.id);doc.sourceFormat=sourceTypeInfo(doc).type;doc.name=name.trim().slice(0,300);doc.updatedAt=Date.now();doc.version=(doc.version||1)+1;});});
 panel.querySelectorAll('[data-source-delete]').forEach(n=>n.onclick=()=>{const doc=c.exam().docs.find(d=>d.id===n.dataset.sourceDelete);if(doc)confirmDeleteSource(c,doc);});
 panel.querySelectorAll('[data-source-export]').forEach(n=>n.onclick=()=>{const doc=c.exam().docs.find(d=>d.id===n.dataset.sourceExport);if(!doc?.text?.trim()){c.toast('Ghi chú chưa có nội dung để xuất.');n.closest('details').open=false;return;}const id=globalThis.crypto?.randomUUID?.()||'doc-'+Date.now()+'-'+Math.random().toString(36).slice(2);c.change('Xuất ghi chú sang tài liệu',ex=>{ex.docs.push({id,name:doc.name+' · Tài liệu',kind:'text',text:doc.text,pages:[{number:1,text:doc.text}],version:1,updatedAt:Date.now(),sourceOrigin:'note_export'});});c.toast('Đã tạo tài liệu từ ghi chú. Bản ghi chú gốc được giữ lại.');});
 const drop=panel.querySelector('.notebook-drop');
 drop.onclick=()=>c.act('import-notebook-source');drop.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();c.act('import-notebook-source');}};
 panel.ondragover=ev=>{ev.preventDefault();drop.classList.add('drag-over');};panel.ondragleave=ev=>{if(!panel.contains(ev.relatedTarget))drop.classList.remove('drag-over');};
 panel.ondrop=async ev=>{ev.preventDefault();drop.classList.remove('drag-over');const files=[...ev.dataTransfer.files];for(const file of files){try{await c.importDroppedFile(file);}catch(err){c.toast(err.message);}}};
 panel.querySelector('[data-note-all]').onchange=ev=>c.change('Chọn nguồn học liệu',ex=>{ex.assistantSources=ev.target.checked?ex.docs.filter(d=>readable(d)).map(d=>d.id):[];});
 panel.querySelectorAll('[data-note-source]').forEach(n=>n.onchange=()=>c.change('Đổi nguồn học liệu',ex=>{const set=new Set(ex.assistantSources||[]);n.checked?set.add(n.dataset.noteSource):set.delete(n.dataset.noteSource);ex.assistantSources=[...set];}));
 panel.querySelector('[data-note-new]').onclick=()=>{const id=globalThis.crypto?.randomUUID?.()||'note-'+Date.now()+'-'+Math.random().toString(36).slice(2);noteId=id;c.change('Tạo ghi chú',ex=>{ex.docs.push({id,name:'Ghi chú mới',kind:'text',text:'',pages:[{number:1,text:''}],notebookNote:true,version:1,updatedAt:Date.now()});});};
 panel.querySelectorAll('[data-note-open]').forEach(n=>n.onclick=()=>{noteId=n.dataset.doc;openNote(c);});
 sync();if(noteId)openNote(c);
}

function openNote(c){
 restoreNoteLayout();notePositionController?.abort();noteEditor?.destroy();noteEditor=null;document.querySelector('.notebook-note')?.remove();
 const e=c.exam(),doc=e.docs.find(d=>d.id===noteId);if(!doc)return;
 const shell=document.createElement('aside');shell.className='notebook-note';shell.setAttribute('aria-label','Soạn ghi chú');
 shell.innerHTML=`<header><b>Ghi chú</b><button type="button" data-note-close aria-label="Đóng ghi chú">×</button></header><div class="notebook-note-title-row"><input class="notebook-note-title" aria-label="Tên ghi chú" maxlength="300" value="${escape(doc.name)}"><span data-note-saving role="status" aria-live="polite"></span><button type="button" class="notebook-note-delete" data-note-delete aria-label="Xóa ghi chú" title="Xóa ghi chú"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button></div><div class="notebook-note-toolbar" role="toolbar" aria-label="Định dạng ghi chú">${[['undo','↶','Hoàn tác'],['redo','↷','Làm lại']].map(([id,label,title])=>`<button type="button" data-note-command="${id}" title="${title}" aria-label="${title}">${noteToolbarIcon(id,label,c)}</button>`).join('')}<select data-note-style aria-label="Kiểu ghi chú"><option value="paragraph">Bình thường</option>${[1,2,3,4,5,6].map(n=>`<option value="${n}">Tiêu đề ${n}</option>`).join('')}</select>${[['bold','B','In đậm'],['italic','<i>I</i>','In nghiêng'],['code','&lt;&gt;','Code trong dòng'],['codeBlock','▣','Khối code'],['bulletList','• ≡','Danh sách đầu dòng'],['orderedList','1. ≡','Danh sách đánh số'],['blockquote','❞','Trích dẫn'],['rule','—','Đường phân chia']].map(([id,label,title])=>`<button type="button" data-note-command="${id}" title="${title}" aria-label="${title}">${noteToolbarIcon(id,label,c)}</button>`).join('')}</div><div class="notebook-note-body"></div><footer><span data-note-saved>Ghi chú có nội dung có thể được chọn làm nguồn.</span></footer>`;
 document.querySelector('.workspace').append(shell);
 const paper=document.querySelector('.paper'),initialZoom=paper?.style.zoom||'',parentWidth=paper?.parentElement?.style.getPropertyValue('--document-page-width')||'';
 restoreNoteLayout=()=>{if(paper?.isConnected){paper.style.zoom=initialZoom;paper.parentElement?.style.setProperty('--document-page-width',parentWidth);}restoreNoteLayout=()=>{};};
 const place=()=>{const workspaceRect=document.querySelector('.workspace').getBoundingClientRect();shell.style.top=Math.max(8,workspaceRect.top+8)+'px';shell.style.bottom=Math.max(8,innerHeight-workspaceRect.bottom+8)+'px';
  if(innerWidth>1100&&paper){const width=document.querySelector('.main')?.clientWidth||innerWidth;const zoom=Math.min(parseFloat(initialZoom)||1,Math.max(.25,(width-36)/paper.offsetWidth));paper.style.zoom=String(zoom);paper.parentElement?.style.setProperty('--document-page-width',paper.offsetWidth*zoom+'px');}else if(paper)paper.style.zoom=initialZoom;
 };
 place();notePositionController=new AbortController();window.addEventListener('resize',place,{signal:notePositionController.signal});
 const title=shell.querySelector('.notebook-note-title'),body=shell.querySelector('.notebook-note-body');
 let saveVersion=0;
 const save=()=>{const token=++saveVersion,status=shell.querySelector('[data-note-saving]');status.textContent='Saving…';c.change('Sửa ghi chú',ex=>{const d=ex.docs.find(x=>x.id===doc.id);if(!d)return;d.name=title.value.trim()||'Ghi chú mới';d.text=noteEditor.getText();d.noteDoc=noteEditor.getJSON();d.pages=[{number:1,text:d.text}];d.updatedAt=Date.now();d.version=(d.version||1)+1;},{renderPage:false});c.persist().then(()=>{setTimeout(()=>{if(token===saveVersion&&shell.isConnected)status.textContent='Saving ✓';},450);}).catch(()=>{if(token===saveVersion)status.textContent='Lưu chưa thành công';});};
 noteEditor=createNoteEditor(body,doc,save,shell.querySelector('.notebook-note-toolbar'));title.oninput=save;
 shell.querySelector('[data-note-close]').onclick=()=>{noteId=null;restoreNoteLayout();notePositionController?.abort();noteEditor?.destroy();noteEditor=null;c.render();};
 shell.querySelector('[data-note-delete]').onclick=()=>confirmDeleteSource(c,doc);

}
