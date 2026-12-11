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
 const url=pdfSourceUrl(source);if(!url)return false;
 const backLabel=String(opts?.backLabel||'← Kết quả tìm kiếm');
 const rawPage=Number(opts?.pageNumber);
 const pageNumber=Number.isFinite(rawPage)&&rawPage>=1?Math.floor(rawPage):null;
 const baseHref=url.split('#')[0];
 const viewerUrl=pageNumber?`${baseHref}#page=${pageNumber}`:url;
 const docTitle=String(source.name||source.title||'Tài liệu PDF');
 const modalTitle=pageNumber?`${docTitle} · Trang ${pageNumber}`:docTitle;
 const pageBadge=pageNumber?`<span class="pill" data-pdf-page="${pageNumber}">Đang mở trang ${pageNumber}</span>`:'';
 const frameTitle=pageNumber?`Bản PDF gốc · Trang ${pageNumber}`:'Bản PDF gốc';
 c.modal(esc(modalTitle),`<div class="source-pdf-view" data-pdf-page="${pageNumber||''}"><div class="source-pdf-controls">${onBack?`<button type="button" data-pdf-back>${esc(backLabel)}</button>`:''}${pageBadge}<a href="${esc(viewerUrl)}" target="_blank" rel="noopener noreferrer">Mở PDF ở tab mới ↗</a></div><iframe class="source-pdf-frame" src="${esc(viewerUrl)}" data-pdf-page="${pageNumber||''}" title="${esc(frameTitle)}" referrerpolicy="no-referrer"></iframe><p class="hint">Nếu website không cho xem nhúng, hãy mở PDF ở tab mới. Đây là bản gốc, không phải văn bản trích xuất.</p></div>`);
 if(onBack){const back=document.querySelector('[data-pdf-back]');if(back)back.onclick=onBack;}
 return true;
}
