// Giữ chỉ mục đã có trong nội dung, tránh chèn thêm một chỉ mục bên ngoài.
export function statementIndexLabel(text,index){
 if(!Number.isInteger(index)||index<0||index>=26)return '';
 const letter=String.fromCharCode(97+index);
 return new RegExp(`^\\s*(?:\\(?${letter}\\)|${letter}\\.(?=\\s|$))`,'i').test(String(text??''))?'':letter+')';
}
