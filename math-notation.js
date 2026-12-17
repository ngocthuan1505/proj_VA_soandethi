// Phân tích biểu thức thay vì thay từng dấu: giữ thứ tự phép tính và nhóm lũy thừa.
const functions=new Set(['sqrt','sin','cos','tan','cot','ln','log']);
function parseExpression(source){
 let pos=0,operations=0;
 const space=()=>{while(/\s/.test(source[pos]||'')&&pos<source.length)pos++;};
 const peek=()=>{space();return source[pos];};
 const fail=()=>{throw Error('Biểu thức chưa đủ cấu trúc');};
 function primary(comma=false){
  space();const char=source[pos];
  const root=source.slice(pos).match(/^(?:căn(?:\s+bậc\s+hai)?|sqrt|√)\s*/iu);
  if(root){pos+=root[0].length;let value;if(peek()==='('){pos++;value=expr(0,comma);if(peek()!==')')fail();pos++;}else value=expr(31,comma);operations++;return {kind:'function',name:'sqrt',value};}
  if(char==='+'||char==='-'||char==='−'){pos++;operations++;return {kind:'unary',op:char==='−'?'-':char,value:expr(25,comma)};}
  if(char==='('||char==='{'){const end=char==='('?')':'}';pos++;const value=expr(0,comma);if(peek()!==end)fail();pos++;return {kind:'group',value,brace:char==='{'};}
  const number=source.slice(pos).match(comma?/^\d+(?:\.\d+)?/:/^\d+(?:[.,]\d+)?/);
  if(number){pos+=number[0].length;return {kind:'atom',text:number[0].replace(',','{,}')};}
  const name=source.slice(pos).match(/^[A-Za-z]+/);
  if(!name||name[0].length>1&&!functions.has(name[0]))fail();
  const nameStart=pos;pos+=name[0].length;const word=name[0];
  // Một điểm A(0,0) không phải chỉnh hợp. Với cặp số, chỉ suy ra
  // ký hiệu tổ hợp/chỉnh hợp khi nó nằm trong một đẳng thức rõ ràng.
  if(/^[A-Z]$/.test(word)&&peek()==='('){
   pos++;const argsStart=pos,values=[expr(0,true)];
   while(peek()===','&&values.length<3){pos++;values.push(expr(0,true));}
   if(peek()!==')')fail();
   const args=source.slice(argsStart,pos);
   pos++;operations++;
   if(values.length===1)return {kind:'binary',op:'implicit',left:{kind:'atom',text:word},right:{kind:'group',value:values[0],brace:false}};
   const symbolicChoice=/[nmkr]/.test(args)&&/^[\dnmkr+\-*/^_{}().,\s]+$/.test(args);
   const numericPair=/^\s*[+-]?\d+(?:\.\d+)?\s*,\s*[+-]?\d+(?:\.\d+)?\s*$/.test(args);
   const numericEquality=/^[\d\s+*/^().-]+=$/.test(source.slice(0,nameStart).trim());
   if((word==='A'||word==='C')&&values.length===2&&(symbolicChoice||numericPair&&(numericEquality||/^\s*=/.test(source.slice(pos)))))return {kind:'choice',name:word,n:values[0],k:values[1]};
   return {kind:'point',name:word,values};
  }
  if(functions.has(word)){if(peek()!=='(')fail();pos++;const value=expr(0);if(peek()!==')')fail();pos++;operations++;return {kind:'function',name:word,value};}
  return {kind:'atom',text:word};
 }
 function expr(min=0,comma=false){
  let left=primary(comma);
  for(;;){const before=pos;space();let op=source[pos],implicit=false;
   if(op==='!'){pos++;operations++;left={kind:'factorial',value:left};continue;}
   if(op==='('){if(pos>before&&unitGroupLength(source.slice(pos))){pos=before;break;}op='implicit';implicit=true;}
   else if(/^(?:căn|sqrt|√)/iu.test(source.slice(pos))){op='implicit';implicit=true;}
   else if(/^[A-Za-z](?![A-Za-z])/u.test(source.slice(pos))&&pos===before){op='implicit';implicit=true;}
   const priority=({'=':5,'+':10,'-':10,'−':10,'*':20,'×':20,'·':20,'/':20,'÷':20,implicit:20,'^':30,'_':30})[op];
   if(priority===undefined||priority<min){pos=before;break;}
   if(!implicit)pos++;
   const right=expr(priority+(op==='^'?0:1),comma);operations++;left={kind:'binary',op:op==='−'?'-':op,left,right};
  }
  return left;
 }
 try{const tree=expr();return {tree,end:pos,operations};}catch{return null;}
}
const ungroup=n=>n.kind==='group'?n.value:n;
function render(node){
 if(node.kind==='atom')return node.text;
 if(node.kind==='group')return node.brace?'{'+render(node.value)+'}':'\\left('+render(node.value)+'\\right)';
 if(node.kind==='unary')return node.op+render(node.value);
 if(node.kind==='factorial')return render(node.value)+'!';
 if(node.kind==='choice')return `\\mathrm{${node.name}}_{${render(ungroup(node.n))}}^{${render(ungroup(node.k))}}`;
 if(node.kind==='point')return node.name+'\\left('+node.values.map(render).join(',\\,')+'\\right)';
 if(node.kind==='function')return node.name==='sqrt'?`\\sqrt{${render(node.value)}}`:`\\${node.name}\\left(${render(node.value)}\\right)`;
 const a=render(node.left),b=render(node.right);
 if(node.op==='/'||node.op==='÷')return `\\frac{${render(ungroup(node.left))}}{${render(ungroup(node.right))}}`;
 if(node.op==='^'||node.op==='_')return a+node.op+'{'+render(ungroup(node.right))+'}';
 if(node.op==='implicit')return a+(node.right.kind==='group'&&node.right.value.kind==='function'&&node.right.value.name==='sqrt'?render(node.right.value):b);
 return a+(['*','×','·'].includes(node.op)?' \\cdot ':' '+node.op+' ')+b;
}
export function canonicalMathLatex(value){
 const text=String(value??'').normalize('NFC').trim().replace(/\\(limsup|liminf|lim)(?![A-Za-z])\s*(?:\\(?:no)?limits\s*)?(?=_)/g,'\\$1\\limits'),parsed=parseExpression(text);
 if(parsed&&parsed.end===text.length)return render(parsed.tree);
 // LaTeX có sẵn vẫn giữ nguyên các lệnh/nhóm; đổi dấu nhân nhập kiểu lập trình.
 return text.replace(/(?<=[\dA-Za-z})])\s*\*\s*(?=[\dA-Za-z({\\])/g,' \\cdot ').replace(new RegExp(`(\\d|[}])\\s*(?:\\\\[,;]\\s*)?(${units})$`,'u'),(_,n,unit)=>n+'\\,\\left('+latexUnit(unit)+'\\right)').replace(/(\d|})\s*(?:\\[,;]\s*)?\\mathrm\{(m|cm|km|kg|s|N|J|W|V|A)\}(\^\{?[23]\}?)?$/g,(_,n,unit,power='')=>n+'\\,\\left(\\mathrm{'+unit+'}'+power+'\\right)');
}
export function proseMathNotation(raw){
 const text=String(raw??'').normalize('NFC');
 let output='',pos=0;
 while(pos<text.length){
  if(text[pos]==='('){const length=unitGroupLength(text.slice(pos));if(length){output+=text.slice(pos,pos+length);pos+=length;continue;}}
  const before=text[pos-1]||'',char=text[pos];
  if(/[A-Za-z\d(√]/.test(char)&&!/[\p{L}\p{N}_/\\]/u.test(before)){
   const parsed=parseExpression(text.slice(pos));
   if(parsed&&parsed.operations>0&&!/[\p{L}\p{N}_]/u.test(text[pos+parsed.end]||'')){
    output+='$'+render(parsed.tree)+'$';pos+=parsed.end;continue;
   }
  }
  output+=char;pos++;
 }
 return output;
}
const units='triệu đồng|tỉ đồng|tỷ đồng|vòng quay|kg/m(?:\\^?3|³)|km/h|m/s(?:\\^?2|²)?|km(?:\\^?[23]|[²³])?|cm(?:\\^?[23]|[²³])?|mm(?:\\^?[23]|[²³])?|m(?:\\^?[23]|[²³])?|kg|mg|g|ml|mL|lít|l|L|ha|kWh|kW|MW|W|kPa|Pa|MPa|kJ|J|kN|N|mol|Hz|kHz|MHz|°C|°F|K|V|A|đồng|USD|VND|học sinh|người|quyển|chiếc|vé|cái|bài|lần|rad|năm|tháng|ngày|giờ|phút|giây|vòng|%';
function unitGroupLength(text){return text.match(new RegExp(`^\\((?:${units})\\)`,'u'))?.[0].length||0;}
function latexUnit(unit){const parts=unit.split('/').map(part=>{const value=part.replace(/²/g,'^2').replace(/³/g,'^3'),match=value.match(/^(.*?)(?:\^([23]))?$/);return '\\mathrm{'+match[1].replace(/%/g,'\\$&')+'}'+(match[2]?'^{'+match[2]+'}':'');});return parts.length===2?'\\frac{'+parts[0]+'}{'+parts[1]+'}':parts[0];}
export function parenthesizeMathUnits(raw){
 const text=String(raw??'').normalize('NFC');
 return text.replace(new RegExp(`(\\$[^$\\n]+\\$|\\b\\d+(?:[.,]\\d+)?)([ \\t]+)(${units})(?![\\p{L}\\p{N}_\\p{M}])`,'gu'),(_,value,space,unit)=>value+space+'('+unit.replace(/\^([23])/g,(_,n)=>n==='2'?'²':'³')+')').replace(/(\$[^$\n]+\$|\b\d+(?:[.,]\d+)?)\s*%/g,'$1 (%)');
}
