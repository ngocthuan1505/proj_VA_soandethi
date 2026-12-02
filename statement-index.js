// Giữ chỉ mục đã có trong nội dung, tránh chèn thêm một chỉ mục bên ngoài.
export function statementIndexLabel(text,index){
 const letter=String.fromCharCode(97+index);
 return new RegExp('^\\s*'+letter+'\\)','i').test(String(text||''))?'':letter+')';
}
