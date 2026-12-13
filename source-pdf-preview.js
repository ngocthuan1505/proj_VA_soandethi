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
export function mountSourceCopyControls(container,{url='',image='',page=1,notify=()=>{}}={}) {
 if(typeof container?.append!=='function' || (!url&&!image))return;
 const host=document.createElement('div');host.className='source-copy';
 host.innerHTML='<button type="button" data-region>Chọn vùng hình</button><div data-region-body hidden><div class="source-copy-tools"><button type="button" data-prev>←</button><span data-page></span><button type="button" data-next>→</button><button type="button" data-copy disabled>Sao chép</button><span data-copy-status role="status">Kéo chọn hình rồi nhấn Ctrl+C</span></div><canvas tabindex="0" aria-label="Kéo chọn vùng hình để sao chép"></canvas></div>';
 container.prepend(host);
 const toggle=host.querySelector('[data-region]'),body=host.querySelector('[data-region-body]'),canvas=host.querySelector('canvas'),copyBtn=host.querySelector('[data-copy]'),status=host.querySelector('[data-copy-status]');
 let pdf,loading,renderTask,disposed=false,busy=false,number=Math.max(1,Number(page)||1),total=1,base,anchor,rect,data='',blob;
 const say=text=>{status.textContent=text;notify(text);};
 const clear=()=>{rect=null;data='';blob=null;copyBtn.disabled=true;};
 const paint=()=>{if(!base)return;const ctx=canvas.getContext('2d');ctx.drawImage(base,0,0);if(rect){ctx.fillStyle='rgba(59,130,246,.18)';ctx.fillRect(rect.x,rect.y,rect.width,rect.height);ctx.strokeStyle='#2563eb';ctx.lineWidth=2;ctx.strokeRect(rect.x,rect.y,rect.width,rect.height);}};
 const draw=async()=>{
  if(busy||disposed)return;busy=true;clear();base=null;canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);status.textContent='Đang mở trang gốc…';
  try{
   if(image){const img=new Image();img.src=image;await img.decode();if(disposed)return;const scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.ceil(img.naturalWidth*scale);canvas.height=Math.ceil(img.naturalHeight*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);}
   else {
    if(!pdf){const lib=await import('./assets/pdfjs/pdf.mjs');if(disposed)return;lib.GlobalWorkerOptions.workerSrc=new URL('./assets/pdfjs/pdf.worker.mjs',import.meta.url).href;loading=lib.getDocument({url:url.split('#')[0],isEvalSupported:false});pdf=await loading.promise;total=pdf.numPages;}
    number=Math.min(number,total);const p=await pdf.getPage(number);if(disposed)return;const natural=p.getViewport({scale:1});const scale=Math.min(2,2400/Math.max(natural.width,natural.height));const viewport=p.getViewport({scale});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);renderTask=p.render({canvasContext:canvas.getContext('2d'),viewport});await renderTask.promise;p.cleanup();
   }
   if(disposed)return;base=document.createElement('canvas');base.width=canvas.width;base.height=canvas.height;base.getContext('2d').drawImage(canvas,0,0);
   host.querySelector('[data-page]').textContent='Trang '+number+' / '+total;status.textContent='Kéo chọn hình rồi nhấn Ctrl+C';
  }catch(e){if(!disposed)say('Chưa mở được ảnh trang. Hãy dùng bản PDF gốc hoặc thử lại.');}
  finally{busy=false;host.querySelector('[data-prev]').disabled=number<=1;host.querySelector('[data-next]').disabled=number>=total;}
 };
 const point=e=>{const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width,(e.clientX-r.left)*canvas.width/r.width)),y:Math.max(0,Math.min(canvas.height,(e.clientY-r.top)*canvas.height/r.height))};};
 canvas.onpointerdown=e=>{if(e.button!==0||busy||!base)return;e.preventDefault();e.stopPropagation();clear();anchor=point(e);canvas.setPointerCapture(e.pointerId);canvas.focus();paint();};
 canvas.onpointermove=e=>{if(!anchor)return;const p=point(e);rect={x:Math.floor(Math.min(anchor.x,p.x)),y:Math.floor(Math.min(anchor.y,p.y)),width:Math.floor(Math.abs(p.x-anchor.x)),height:Math.floor(Math.abs(p.y-anchor.y))};paint();};
 canvas.onpointerup=e=>{if(!anchor)return;canvas.onpointermove(e);anchor=null;if(!rect||rect.width<3||rect.height<3){clear();paint();return;}try{const crop=document.createElement('canvas');crop.width=rect.width;crop.height=rect.height;crop.getContext('2d').drawImage(base,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height);data=crop.toDataURL('image/png');blob=new Promise(resolve=>crop.toBlob(resolve,'image/png'));copyBtn.disabled=false;status.textContent='Đã chọn vùng · Ctrl+C hoặc Sao chép';}catch{clear();say('Trình duyệt không cho sao chép ảnh từ nguồn này.');}};
 canvas.onpointercancel=()=>{anchor=null;clear();paint();};
 const onCopy=e=>{if(!data||!host.contains(document.activeElement))return;e.clipboardData?.setData('text/html','<img src="'+data+'" alt="">');e.clipboardData?.setData('text/plain','');e.preventDefault();e.stopPropagation();};
 document.addEventListener('copy',onCopy);
 const copy=async()=>{if(!data)return;let htmlCopied=false;try{htmlCopied=document.execCommand('copy');}catch{}try{if(navigator.clipboard?.write&&globalThis.ClipboardItem){await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);say('Đã sao chép hình. Nhấn Ctrl+V để dán.');}else if(htmlCopied)say('Đã sao chép hình. Nhấn Ctrl+V trong bàn soạn để dán.');else say('Chưa sao chép được. Hãy dùng Ctrl+C hoặc mở app qua HTTPS.');}catch{say(htmlCopied?'Đã sao chép hình để dán vào bàn soạn.':'Trình duyệt chưa cho phép sao chép. Hãy thử Ctrl+C hoặc dùng HTTPS.');}};
 copyBtn.onclick=copy;
 host.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&data){e.preventDefault();e.stopPropagation();void copy();}if(e.key==='Escape'){e.stopPropagation();clear();paint();}};
 host.querySelector('[data-prev]').onclick=()=>{if(!busy&&number>1){number--;void draw();}};
 host.querySelector('[data-next]').onclick=()=>{if(!busy&&number<total){number++;void draw();}};
 toggle.onclick=()=>{body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));if(!body.hidden&&!base)void draw();};
 let observer;const dispose=()=>{if(disposed)return;observer?.disconnect();document.removeEventListener('copy',onCopy);disposed=true;renderTask?.cancel();loading?.destroy()?.catch(()=>{});base=null;data='';};
 observer=new MutationObserver(()=>{if(!host.isConnected)dispose();});observer.observe(document.body,{childList:true,subtree:true});
 const dialog=container.closest('dialog');dialog?.addEventListener('close',dispose,{once:true});
 return {dispose};
}
