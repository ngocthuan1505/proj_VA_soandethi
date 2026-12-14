const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function pdfSourceUrl(source){
 if(!source||typeof source!=='object')return '';
 if(source.kind==='pdf'&&source.fileId)return '/api/source-file/'+encodeURIComponent(source.fileId);
 const raw=source.sourceUrl||source.url||'';
 try{
  if(source.sourceType==='textbook'&&/^\/assets\/textbooks\/[^?#\\:\x00-\x1f\x7f]+\.pdf$/i.test(raw)){
   const decoded=decodeURIComponent(raw);
   if(!/[\\:%\x00-\x1f\x7f]/.test(decoded)&&!decoded.split('/').includes('..'))return raw;
  }
 }catch{return '';}
 const mime=String(source.contentType||source.mimeType||source.mediaType||'').split(';')[0].trim().toLowerCase();
 const htmlMime=mime==='text/html'||mime==='application/xhtml+xml';
 for(const candidate of [source.sourceUrl,source.url,source.resolvedUrl]){
  if(!candidate)continue;
  try{
   const url=new URL(candidate);
   if(!['http:','https:'].includes(url.protocol))continue;
   if(mime==='application/pdf'||(!htmlMime&&/\.pdf$/i.test(url.pathname)))return url.href;
  }catch{}
 }
 return '';
}

export function openPdfSource(c,source,onBack,opts={}){
 const sourceUrl=pdfSourceUrl(source);if(!sourceUrl)return false;
 const page=Number(opts?.page);
 const url=Number.isInteger(page)&&page>=1&&page<=2000?sourceUrl.split('#')[0]+'#page='+page:sourceUrl;
 const backLabel=String(opts?.backLabel||'← Kết quả tìm kiếm');
 c.modal(esc(source.name||source.title||'Tài liệu PDF'),`<div class="source-pdf-view"><div class="source-pdf-controls">${onBack?`<button type="button" data-pdf-back>${esc(backLabel)}</button>`:''}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Mở PDF ở tab mới ↗</a></div><iframe class="source-pdf-frame" src="${esc(url)}" title="Bản PDF gốc" referrerpolicy="no-referrer"></iframe><p class="hint">Nếu website không cho xem nhúng, hãy mở PDF ở tab mới. Đây là bản gốc, không phải văn bản trích xuất.</p></div>`);
 const view=typeof document!=='undefined'?document.querySelector('.source-pdf-view'):null;if(view)mountSourceCopyControls(view,{url:sourceUrl,page:Number.isInteger(page)?page:1,notify:c.toast});
 if(onBack){const back=document.querySelector('[data-pdf-back]');if(back)back.onclick=onBack;}
 return true;
}


// Chỉ dựng một trang khi người dùng chọn vùng; giữ trình xem gốc để chọn chữ.
export function mountSourceCopyControls(container,{url='',image='',page=1,notify=()=>{},onPageChange=null}={}) {
 if(typeof container?.prepend!=='function'||(!url&&!image))return;
 const host=document.createElement('div');host.className='source-copy';
 host.innerHTML='<button type="button" data-region aria-expanded="false">Chọn vùng hình</button><div data-region-body hidden><div class="source-copy-tools"><button type="button" data-prev>←</button><span data-page></span><button type="button" data-next>→</button><button type="button" data-copy disabled>Sao chép</button><span data-copy-status role="status">Kéo chọn hình rồi nhấn Ctrl+C</span></div><div class="source-copy-page"><canvas tabindex="0" aria-label="Kéo chọn vùng hình để sao chép"></canvas><div class="source-copy-selection" hidden></div></div></div>';
 container.prepend(host);
 const toggle=host.querySelector('[data-region]'),body=host.querySelector('[data-region-body]'),canvas=host.querySelector('canvas'),selection=host.querySelector('.source-copy-selection'),copyBtn=host.querySelector('[data-copy]'),status=host.querySelector('[data-copy-status]'),prev=host.querySelector('[data-prev]'),next=host.querySelector('[data-next]');
 let pdf,loading,renderTask,disposed=false,busy=false,ready=false,copying=false,number=Math.max(1,Number(page)||1),total=1,anchor,rect,data='',blob,version=0,paintFrame=0,reader,observer,pendingCopy=false,encoding=false,queuedCrop=null;
 const say=text=>{if(disposed)return;status.textContent=text;notify(text);};
 const clear=()=>{queuedCrop=null;pendingCopy=false;version++;reader?.abort();reader=null;rect=null;anchor=null;data='';blob=null;copyBtn.disabled=true;selection.hidden=true;if(paintFrame)cancelAnimationFrame(paintFrame);paintFrame=0;};
 const paint=()=>{if(paintFrame)return;paintFrame=requestAnimationFrame(()=>{paintFrame=0;if(disposed||!rect)return;selection.hidden=false;Object.assign(selection.style,{left:100*rect.x/canvas.width+'%',top:100*rect.y/canvas.height+'%',width:100*rect.width/canvas.width+'%',height:100*rect.height/canvas.height+'%'});});};
 const draw=async()=>{
  if(busy||disposed)return;busy=true;ready=false;clear();prev.disabled=next.disabled=true;canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);status.textContent='Đang mở trang gốc…';
  try{
   if(image){const img=new Image();img.src=image;await img.decode();if(disposed)return;const scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.ceil(img.naturalWidth*scale);canvas.height=Math.ceil(img.naturalHeight*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);}
   else {
    if(!pdf){const lib=await import('./assets/pdfjs/pdf.mjs');if(disposed)return;lib.GlobalWorkerOptions.workerSrc=new URL('./assets/pdfjs/pdf.worker.mjs',import.meta.url).href;loading=lib.getDocument({url:url.split('#')[0],isEvalSupported:false});pdf=await loading.promise;total=pdf.numPages;}
    number=Math.min(number,total);const p=await pdf.getPage(number);if(disposed)return;const natural=p.getViewport({scale:1});const viewport=p.getViewport({scale:Math.min(2,2400/Math.max(natural.width,natural.height))});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    try{renderTask=p.render({canvasContext:canvas.getContext('2d'),viewport});await renderTask.promise;}finally{p.cleanup();renderTask=null;}
   }
   if(disposed)return;ready=true;host.querySelector('[data-page]').textContent='Trang '+number+' / '+total;status.textContent='Kéo chọn hình rồi nhấn Ctrl+C';
  }catch{if(!disposed){if(!pdf&&loading){await loading.destroy().catch(()=>{});loading=null;}say('Chưa mở được ảnh trang. Hãy dùng bản PDF gốc hoặc thử lại.');}}
  finally{busy=false;if(!disposed){prev.disabled=number<=1;next.disabled=number>=total;}}
 };
 const point=e=>{const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width,(e.clientX-r.left)*canvas.width/r.width)),y:Math.max(0,Math.min(canvas.height,(e.clientY-r.top)*canvas.height/r.height))};};
 canvas.onpointerdown=e=>{if(e.button!==0||busy||!ready||anchor)return;e.preventDefault();e.stopPropagation();clear();anchor=point(e);canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});window.getSelection()?.removeAllRanges();};
 canvas.onpointermove=e=>{if(!anchor)return;const p=point(e);rect={x:Math.floor(Math.min(anchor.x,p.x)),y:Math.floor(Math.min(anchor.y,p.y)),width:Math.floor(Math.abs(p.x-anchor.x)),height:Math.floor(Math.abs(p.y-anchor.y))};paint();};
 const encodeSelection=async(selected,current)=>{
  if(disposed||current!==version)return;
  if(encoding){queuedCrop={rect:selected,version:current};return;}
  encoding=true;
  const crop=document.createElement('canvas');crop.width=selected.width;crop.height=selected.height;status.textContent='Đang chuẩn bị hình…';
  try{
   crop.getContext('2d').drawImage(canvas,selected.x,selected.y,selected.width,selected.height,0,0,selected.width,selected.height);
   const result=await new Promise((resolve,reject)=>{try{crop.toBlob(b=>b?resolve(b):reject(Error('PNG trống')),'image/png');}catch(e){reject(e);}});
   if(disposed||current!==version)return;
   if(result.size>3e6){clear();say('Vùng hình vượt 3 MB. Hãy chọn vùng nhỏ hơn để sao chép và dán nhanh hơn.');return;}
   const encoded=await new Promise((resolve,reject)=>{reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reader.onabort=()=>reject(Error('Đã hủy'));reader.readAsDataURL(result);});
   if(disposed||current!==version)return;reader=null;blob=result;data=encoded;copyBtn.disabled=false;status.textContent='Đã chọn vùng · Ctrl+C hoặc Sao chép';if(pendingCopy&&copyTarget()){pendingCopy=false;void copy();}
  }catch{if(!disposed&&current===version){clear();say('Trình duyệt không cho sao chép ảnh từ nguồn này.');}}
  finally{crop.width=crop.height=0;encoding=false;const next=queuedCrop;queuedCrop=null;if(next&&!disposed&&next.version===version)void encodeSelection(next.rect,next.version);}
 };
 canvas.onpointerup=e=>{
  if(!anchor)return;canvas.onpointermove(e);anchor=null;
  if(!rect||rect.width<3||rect.height<3){clear();return;}
  status.textContent='Đang chuẩn bị hình…';void encodeSelection({...rect},version);
 };
 canvas.onpointercancel=()=>clear();
 const copyTarget=()=>{const text=window.getSelection();return (document.activeElement===canvas||document.activeElement===copyBtn)&&(!text||text.isCollapsed);};
 const onCopy=e=>{if(disposed||body.hidden||!data||!copyTarget()||!e.clipboardData)return;e.clipboardData.setData('text/html','<img src="'+data+'" alt="">');e.clipboardData.setData('text/plain','');e.preventDefault();e.stopPropagation();};
 document.addEventListener('copy',onCopy);
 const copy=async()=>{
  if(!data||copying||disposed||body.hidden)return;
  const current=version,currentBlob=blob;copying=true;let htmlCopied=false;
  try{try{htmlCopied=document.execCommand('copy');}catch{}
   if(navigator.clipboard?.write&&globalThis.ClipboardItem){await navigator.clipboard.write([new ClipboardItem({'image/png':currentBlob})]);if(current===version)say('Đã sao chép hình. Nhấn Ctrl+V để dán.');}
   else if(current===version)say(htmlCopied?'Đã sao chép hình. Nhấn Ctrl+V trong bàn soạn để dán.':'Chưa sao chép được. Hãy dùng Ctrl+C hoặc mở app qua HTTPS.');
  }catch{if(current===version)say(htmlCopied?'Đã sao chép hình để dán vào bàn soạn.':'Trình duyệt chưa cho phép sao chép. Hãy thử Ctrl+C hoặc dùng HTTPS.');}
  finally{copying=false;}
 };
 copyBtn.onclick=()=>{window.getSelection()?.removeAllRanges();void copy();};
 host.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&rect&&copyTarget()){e.preventDefault();e.stopPropagation();if(data)void copy();else {pendingCopy=true;status.textContent='Đang chuẩn bị và sao chép hình…';}}if(e.key==='Escape'&&copyTarget()){e.stopPropagation();clear();}};
 prev.onclick=()=>{if(!busy&&number>1){number--;void draw().then(()=>{if(!disposed&&ready)onPageChange?.(number);});}};
 next.onclick=()=>{if(!busy&&number<total){number++;void draw().then(()=>{if(!disposed&&ready)onPageChange?.(number);});}};
 toggle.onclick=()=>{body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));if(body.hidden)clear();else if(!ready)void draw();};
 const dialog=container.closest('dialog');
 const dispose=()=>{if(disposed)return;disposed=true;clear();observer?.disconnect();document.removeEventListener('copy',onCopy);dialog?.removeEventListener('close',dispose);renderTask?.cancel();loading?.destroy()?.catch(()=>{});canvas.width=canvas.height=0;};
 observer=new MutationObserver(()=>{if(!host.isConnected)dispose();});
 // Theo dõi đường cha của modal, không theo dõi từng thay đổi chat/editor trong subtree.
 for(let parent=host.parentNode;parent;parent=parent.parentNode)observer.observe(parent,{childList:true});
 dialog?.addEventListener('close',dispose,{once:true});
 return {dispose};
}
