// Biểu tượng nguồn được vẽ tại máy; không tải logo hoặc gửi URL sang dịch vụ ngoài.
const labels={youtube:'YouTube',link:'Trang web / đường liên kết',pdf:'PDF',word:'Word',slides:'PowerPoint / Google Slides',sheet:'Excel / Google Sheets',image:'Hình ảnh',audio:'Âm thanh',video:'Video',text:'Văn bản',note:'Ghi chú',file:'Tệp tài liệu'};
const extensions={pdf:'pdf',doc:'word',docx:'word',odt:'word',rtf:'word',ppt:'slides',pptx:'slides',odp:'slides',xls:'sheet',xlsx:'sheet',ods:'sheet',csv:'sheet',tsv:'sheet',png:'image',jpg:'image',jpeg:'image',gif:'image',webp:'image',svg:'image',bmp:'image',tif:'image',tiff:'image',mp3:'audio',wav:'audio',m4a:'audio',ogg:'audio',flac:'audio',mp4:'video',webm:'video',mov:'video',avi:'video',txt:'text',md:'text',markdown:'text'};
function webUrl(raw){try{const u=new URL(raw);return ['http:','https:'].includes(u.protocol)?u:null;}catch{return null;}}
function extension(raw){
 const u=webUrl(raw);let name=u?u.pathname:String(raw||'').split(/[?#]/)[0];
 try{name=decodeURIComponent(name);}catch{}
 const ext=name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();return Object.hasOwn(extensions,ext)?extensions[ext]:'';
}
export function sourceTypeInfo(source={}){
 if(typeof source==='string')source={url:source};
 else if(!source||typeof source!=='object')source={};
 const urls=[source.sourceUrl,source.url,source.resolvedUrl].map(webUrl).filter(Boolean);
 const host=u=>u.hostname.toLowerCase();
 const format=String(source.sourceFormat||'').trim().toLowerCase();
 let type='';
 if(source.notebookNote)type='note';
 else if(source.sourceType==='youtube'||urls.some(u=>/^(?:(?:www|m|music)\.)?youtube\.com$|^(?:www\.)?youtu\.be$|^(?:www\.)?youtube-nocookie\.com$/.test(host(u))))type='youtube';
 else if(Object.hasOwn(labels,format))type=format;
 const mime=String(source.contentType||source.mimeType||source.mediaType||'').split(';')[0].trim().toLowerCase();
 if(!type){
  if(mime==='application/pdf')type='pdf';
  else if(/wordprocessingml|msword|opendocument.text|application\/rtf/.test(mime))type='word';
  else if(/presentationml|powerpoint|opendocument.presentation/.test(mime))type='slides';
  else if(/spreadsheetml|ms-excel|opendocument.spreadsheet|text\/(?:csv|tab-separated-values)/.test(mime))type='sheet';
  else if(mime.startsWith('image/'))type='image';
  else if(mime.startsWith('audio/'))type='audio';
  else if(mime.startsWith('video/'))type='video';
  else if(['text/html','application/xhtml+xml'].includes(mime))type='link';
 }
 if(!type)type=[source.originalName,source.fileName,source.filename,...urls.map(u=>u.href),source.name,source.title].map(extension).find(Boolean)||'';
 if(!type){
  const google=urls.find(u=>host(u)==='docs.google.com');
  type=({google_doc:'word',google_sheet:'sheet',google_slides:'slides'})[source.sourceType]||
   (google?({document:'word',spreadsheets:'sheet',presentation:'slides'})[google.pathname.split('/')[1]]:'');
 }
 if(!type)type=({pdf:'pdf',slides:'slides',docx:'word',pptx:'slides',xlsx:'sheet',image:'image',audio:'audio',video:'video'})[source.kind]||'';
 if(!type)type=urls.length||source.sourceOrigin==='external_link'?'link':source.kind==='text'||mime.startsWith('text/')?'text':'file';
 if(!Object.hasOwn(labels,type))type='file';
 return {type,label:labels[type]};
}
export function sourceTypeIcon(source){
 const {type,label}=sourceTypeInfo(source);
 let body='';
 if(type==='youtube')body='<rect x="1" y="4" width="22" height="16" rx="5" fill="currentColor" stroke="none"/><path d="m10 8 6 4-6 4z" fill="white" stroke="none"/>';
 else if(type==='link')body='<path d="m10 13 4-4M8 15l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M13 9l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0"/>';
 else if(type==='image')body='<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 3-3 6 6"/>';
 else if(type==='audio')body='<path d="M9 18V5l11-2v13M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>';
 else if(type==='video')body='<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/>';
 else {
  const badge=({pdf:'PDF',word:'W',slides:'P',sheet:'X'})[type];
  body='<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/>'+(badge?`<text x="12" y="17" text-anchor="middle" font-family="Arial,sans-serif" font-size="${badge.length>1?'6.5':'9'}" font-weight="700" fill="currentColor" stroke="none">${badge}</text>`:'<path d="M8 12h8M8 16h8"/>');
 }
 return `<span class="source-type-icon source-type-${type}" data-source-type="${type}" role="img" aria-label="${label}" title="${label}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg></span>`;
}
