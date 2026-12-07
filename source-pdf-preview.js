const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function pdfSourceUrl(source){
 if(source.kind==='pdf'&&source.fileId)return '/api/source-file/'+encodeURIComponent(source.fileId);
 const raw=source.sourceUrl||source.url||'';
 try{
  if(source.sourceType==='textbook'&&/^\/assets\/textbooks\/[^?#\\:\x00-\x1f]+\.pdf$/i.test(raw)){
   const decoded=decodeURIComponent(raw);
   if(!/[:\x00-\x1f]/.test(decoded)&&!decoded.split('/').includes('..'))return raw;
  }
 }catch{return '';}
 try{
  const url=new URL(raw);
  if(!['http:','https:'].includes(url.protocol))return '';
  const isPdf=source.contentType==='application/pdf'||source.mediaType==='application/pdf'||/\.pdf$/i.test(url.pathname);
  return isPdf?url.href:'';
 }catch{return '';}
}

export function openPdfSource(c,source,onBack,opts={}){
 const url=pdfSourceUrl(source);if(!url)return false;
 const backLabel=String(opts?.backLabel||'← Kết quả tìm kiếm');
 c.modal(esc(source.name||source.title||'Tài liệu PDF'),`<div class="source-pdf-view"><div class="source-pdf-controls">${onBack?`<button type="button" data-pdf-back>${esc(backLabel)}</button>`:''}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Mở PDF ở tab mới ↗</a></div><iframe class="source-pdf-frame" src="${esc(url)}" title="Bản PDF gốc" referrerpolicy="no-referrer"></iframe><p class="hint">Nếu website không cho xem nhúng, hãy mở PDF ở tab mới. Đây là bản gốc, không phải văn bản trích xuất.</p></div>`);
 if(onBack)document.querySelector('[data-pdf-back]').onclick=onBack;
 return true;
}
