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
 if(onBack){const back=document.querySelector('[data-pdf-back]');if(back)back.onclick=onBack;}
 return true;
}
