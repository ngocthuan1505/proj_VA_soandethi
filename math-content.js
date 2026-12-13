import katex from './assets/katex/katex.mjs';
import {esc} from './core.js';
import {canonicalMathLatex,proseMathNotation,parenthesizeMathUnits} from './math-notation.js';
function pushPlainText(result,chunk){
 if(!chunk)return;
 const prev=result[result.length-1];
 if(prev&&prev.text!==undefined)prev.text+=chunk;
 else result.push({text:chunk});
}
function plainSegmentHTML(text){
 const s=String(text||''),re=/(?<!`)`([^`\n]+?)`(?!`)/g;
 let out='',last=0,m;
 while((m=re.exec(s))){
  if(m.index>last)out+=esc(s.slice(last,m.index)).replace(/\n/g,'<br>');
  out+=`<code class="inline-code">${esc(m[1])}</code>`;
  last=re.lastIndex;
 }
 if(last<s.length)out+=esc(s.slice(last)).replace(/\n/g,'<br>');
 return out;
}
export function mathParts(text){
 const result=[],s=String(text||'').replace(/\\\[([\s\S]*?)\\\]/g,'$$$$$1$$$$').replace(/\\\(([\s\S]*?)\\\)/g,'$$$1$$');
 const re=/\$\$([\s\S]+?)\$\$|(?<!\\)\$([^$\n]+?)(?<!\\)\$|(?<!`)`([^`\n]+?)`(?!`)/g;
 let last=0,m;
 while((m=re.exec(s))){
  if(m.index>last)pushPlainText(result,s.slice(last,m.index));
  if(m[3]!==undefined)pushPlainText(result,m[0]);
  else result.push({latex:m[1]||m[2],display:!!m[1]});
  last=re.lastIndex;
 }
 if(last<s.length)pushPlainText(result,s.slice(last));
 return result;
}
export function validateMath(text){const s=String(text??'');if(/\\\\[_]/.test(s))throw Error('Công thức có ký tự gạch chéo thừa.');if(/```/.test(s))throw Error('Nội dung còn chứa khối mã.');for(const part of mathParts(s))if(part.latex)katex.renderToString(part.latex,{throwOnError:true,trust:false,displayMode:part.display,strict:'ignore'});const dollars=s.replace(/(?<!`)`[^`\n]+?`(?!`)/g,'').replace(/\\\$/g,'').split('$').length-1;if(dollars%2)throw Error('Công thức còn thiếu dấu đóng.');}
export function richTextHTML(text,options){return mathParts(options?.normalize===false?text:explanationMathText(text)).map(p=>p.latex?katex.renderToString(p.latex,{throwOnError:false,trust:false,displayMode:p.display,strict:'ignore'}):plainSegmentHTML(p.text)).join('');}
// Chuẩn hóa ký hiệu ở lớp trình bày; không sửa giá trị hay tự giải lại bài.
export function explanationMathText(text){
 const raw=String(text||'');
 const labeled=(raw.match(/(?:^|\s)[a-d][).]\s/gu)||[]).length>1?raw.replace(/(^|\s+)([a-d])[).]\s/gu,(_,space,label)=>(label==='a'?space:'\n')+label+'. '):raw;
 const source=labeled.replace(/(?<=[A-Za-z0-9)}])\s*\\\*\s*(?=[A-Za-z0-9(√])/g,' * ').replace(/\$([A-Za-z0-9 +*/=−.-]+)\$(?=[(^_])/g,'$1');
 const result=mathParts(source).map(part=>part.latex?(part.display?'$$':'$')+canonicalMathLatex(part.latex)+(part.display?'$$':'$'):part.text.split(/(https?:\/\/\S+|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|`[^`]*`)/g).map((chunk,index)=>index%2?chunk:proseMathNotation(parenthesizeMathUnits(chunk))).join('')).join('');
 return result.split(/(https?:\/\/\S+|`[^`]*`)/g).map((chunk,index)=>index%2?chunk:parenthesizeMathUnits(chunk)).join('');
}
export function diffContentHTML(field,value){
 if(field==='rubric'&&Array.isArray(value))return value.map((r,i)=>{
  const row=r&&typeof r==='object'?r:{};
  const stepText=row.text??row.step??row.content??'';
  const rawPts=row.points!=null&&row.points!==''&&typeof row.points!=='boolean'&&Number.isFinite(Number(row.points))?Number(row.points):null;
  const pts=rawPts??(row.pointsQ4!=null&&row.pointsQ4!==''&&typeof row.pointsQ4!=='boolean'&&Number.isFinite(Number(row.pointsQ4))?Number(row.pointsQ4)/4:null);
  return `<p><b>Bước ${i+1}.</b> ${richTextHTML(String(stepText))}${pts!=null?` <span class="diff-points">(${esc(pts)} điểm)</span>`:''}</p>`;
 }).join('');
 if(field==='options'&&Array.isArray(value))return value.map((text,i)=>`<p><b>${esc('ABCDEF'[i]||i+1)}.</b> ${richTextHTML(text)}</p>`).join('');
 if(field==='answer'&&Number.isInteger(value)&&value>=0&&value<6)return 'ABCDEF'[value];
 if(field==='truthValues'&&Array.isArray(value))return value.map((v,i)=>`${String.fromCharCode(97+i)}. ${v?'Đúng':'Sai'}`).join('<br>');
 return typeof value==='string'?richTextHTML(value):esc(JSON.stringify(value,null,2));
}
// A restricted polynomial parser: no eval, function calls, property access or arbitrary symbols.
function polynomial(expression){const s=expression.replace(/−/g,'-').replace(/²/g,'^2').replace(/³/g,'^3').replace(/\s/g,'').replace(/(\d|\))(?=x|\()/g,'$1*').replace(/x(?=\()/g,'x*');const tokens=s.match(/\d+(?:\.\d+)?|x|[()+*/^=-]/g)||[];if(tokens.join('')!==s)throw Error('Dạng biểu thức chưa được bộ tính hỗ trợ.');let i=0;const plus=(a,b,sign=1)=>Array.from({length:Math.max(a.length,b.length)},(_,j)=>(a[j]||0)+sign*(b[j]||0)),times=(a,b)=>{if(a.length+b.length>5)throw Error('Chỉ kiểm đa thức bậc hai.');const r=Array(a.length+b.length-1).fill(0);a.forEach((v,j)=>b.forEach((w,k)=>r[j+k]+=v*w));return r;};const atom=()=>{let a,t=tokens[i++];if(t==='-')a=atom().map(x=>-x);else if(t==='+')a=atom();else if(t==='('){a=sum();if(tokens[i++]!==')')throw Error('Thiếu dấu ngoặc.');}else if(t==='x')a=[0,1];else if(t&&/^\d/.test(t))a=[Number(t)];else throw Error('Biểu thức chưa hợp lệ.');if(tokens[i]==='^'){i++;const power=Number(tokens[i++]);if(!Number.isInteger(power)||power<0||power>2)throw Error('Số mũ chưa hỗ trợ.');const base=a;a=[1];for(let n=0;n<power;n++)a=times(a,base);}return a;};const term=()=>{let a=atom();while(['*','/'].includes(tokens[i])){const op=tokens[i++],b=atom();if(op==='*')a=times(a,b);else{if(b.length>1||Math.abs(b[0])<1e-10)throw Error('Phép chia chưa hỗ trợ.');a=a.map(v=>v/b[0]);}}return a;};const sum=()=>{let a=term();while(['+','-'].includes(tokens[i])){const op=tokens[i++];a=plus(a,term(),op==='+'?1:-1);}return a;};const a=sum();let out=a;if(tokens[i]==='='){i++;out=plus(a,sum(),-1);}if(i!==tokens.length||out.length>3||out.some(x=>!Number.isFinite(x)))throw Error('Biểu thức ngoài phạm vi kiểm.');return out;}
export function solvePolynomial(equation){const [c=0,b=0,a=0]=polynomial(equation);if(Math.abs(a)<1e-9){if(Math.abs(b)<1e-9)return Math.abs(c)<1e-9?{infinite:true,roots:[]}:{roots:[]};return {roots:[-c/b]};}const d=b*b-4*a*c;if(d<-1e-9)return {roots:[]};if(Math.abs(d)<1e-9)return {roots:[-b/(2*a)]};return {roots:[(-b-Math.sqrt(d))/(2*a),(-b+Math.sqrt(d))/(2*a)].sort((x,y)=>x-y)};}
export function verifyAlgebra(q){if(!q.algebra)return {method:'AI giải lại; giáo viên cần đối chiếu',supported:false};const {equation,solutions}=q.algebra;if(typeof equation!=='string'||!Array.isArray(solutions)||solutions.some(n=>!Number.isFinite(n)))throw Error('Kết quả kiểm phương trình chưa hợp lệ.');const normalize=s=>s.replace(/\$/g,'').replace(/\\(?:left|right)/g,'').replace(/[{}\s]/g,'').replace(/²/g,'^2').replace(/−/g,'-');if(!normalize(q.stem).includes(normalize(equation)))throw Error('Phương trình kiểm chưa xuất hiện trong đề.');const result=solvePolynomial(equation);if(result.infinite||result.roots.length!==solutions.length||result.roots.some((x,i)=>Math.abs(x-[...solutions].sort((a,b)=>a-b)[i])>1e-6))throw Error('Nghiệm đề xuất chưa khớp phép tính độc lập.');return {supported:true,method:'Bộ giải đa thức bậc nhất/bậc hai tại máy',equation,roots:result.roots};}
function verifyPolynomialQuestion(q){for(const part of mathParts(q.stem)){if(!part.latex||!part.latex.includes('=')||!part.latex.includes('x'))continue;let equation=part.latex.replace(/\\(?:left|right)/g,'').replace(/\\(?:cdot|times)/g,'*').replace(/\^\{([012])\}/g,'^$1').replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g,'($1)/($2)').replace(/[{}]/g,'');let result;try{result=solvePolynomial(equation);}catch{continue;}if(result.infinite)continue;const claimed=[];for(const answer of mathParts(q.explanation)){const text=answer.latex||answer.text||'';for(const m of text.matchAll(/(?<![a-zA-Z0-9])x(?:_\{?\d+\}?)?\s*=\s*(-?\d+(?:\.\d+)?)(?![\d./])/g))claimed.push(Number(m[1]));}const unique=[...new Set(claimed)].sort((a,b)=>a-b);if(unique.length&&unique.some(n=>!result.roots.some(r=>Math.abs(r-n)<1e-6)))throw Error('Nghiệm nêu trong lời giải chưa khớp phép tính tại máy; kết quả tính là '+result.roots.join(', ')+'.');return {supported:true,method:'Tự đọc phương trình trong đề và tính nghiệm bậc nhất/bậc hai tại máy',equation,roots:result.roots,answerCompared:unique.length===result.roots.length};}return {supported:false,method:'AI giải lại; dạng này chưa có phép kiểm tất định tại máy'};}

// Numeric substitution uses a restricted grammar; no eval or arbitrary identifiers.
export function evaluateMathExpression(latex,x){let s=String(latex).replace(/\\(?:left|right)/g,'').replace(/\\(?:cdot|times)/g,'*').replace(/−/g,'-').replace(/,/g,'.').replace(/\s/g,'');for(let i=0;i<12;i++){const before=s;s=s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g,'(($1)/($2))').replace(/\\sqrt\{([^{}]*)\}/g,'sqrt($1)');if(s===before)break;}s=s.replace(/[{}]/g,m=>m==='{'?'(':')').replace(/(\d|\)|x)(?=x|\(|sqrt)/g,'$1*');const tokens=s.match(/sqrt|\d+(?:\.\d+)?|x|[()+*/^=-]/g)||[];if(tokens.join('')!==s||!s)throw Error('Ngoài phạm vi phép thay số.');let i=0;const atom=()=>{const t=tokens[i++];let v;if(t==='-')v=-atom();else if(t==='+')v=atom();else if(t==='('){v=sum();if(tokens[i++]!==')')throw Error('Thiếu ngoặc.');}else if(t==='sqrt'){if(tokens[i++]!=='(')throw Error('Căn chưa hợp lệ.');v=Math.sqrt(sum());if(tokens[i++]!==')')throw Error('Thiếu ngoặc căn.');}else if(t==='x')v=x;else if(t&&/^\d/.test(t))v=Number(t);else throw Error('Biểu thức chưa hỗ trợ.');if(tokens[i]==='^'){i++;v=Math.pow(v,atom());}return v;};const term=()=>{let v=atom();while(['*','/'].includes(tokens[i])){const op=tokens[i++],b=atom();v=op==='*'?v*b:v/b;}return v;};const sum=()=>{let v=term();while(['+','-'].includes(tokens[i])){const op=tokens[i++],b=term();v=op==='+'?v+b:v-b;}return v;};const result=sum();if(i!==tokens.length||!Number.isFinite(result))throw Error('Không tính được giá trị thực.');return result;}
export function verifyQuestionMath(q){const base=verifyPolynomialQuestion(q),claims=[];for(const part of mathParts(q.explanation)){if(!part.latex)continue;const re=/(?:^|[,;]|\\quad|\\text\{[^}]*\}|\\Rightarrow|\\Leftrightarrow)\s*x(?:_\{?\d+\}?)?\s*=\s*(.+)$/;const m=part.latex.match(re);if(!m)continue;try{claims.push(evaluateMathExpression(m[1],0));}catch{}}
let checked=0;const stemConstraints=mathParts(q.stem).filter(p=>p.latex&&p.latex.includes('x')&&p.latex.includes('='));const constraints=stemConstraints.length?stemConstraints:mathParts(q.explanation);for(const part of constraints){if(!part.latex||!part.latex.includes('x')||!part.latex.includes('='))continue;const sides=part.latex.split('=');if(sides.length!==2||/^\s*x(?:_\{?\d+\}?)?\s*$/.test(sides[0]))continue;for(const x of claims){let a,b;try{a=evaluateMathExpression(sides[0],x);b=evaluateMathExpression(sides[1],x);}catch{continue;}checked++;if(Math.abs(a-b)>1e-6*Math.max(1,Math.abs(a),Math.abs(b)))throw Error('Thay nghiệm '+x+' vào phương trình chưa khớp hai vế. Cần tính lại lời giải.');}if(checked&&!stemConstraints.length)break;}
return {...base,substitutionChecks:checked,...(checked?{supported:true,method:base.supported?base.method+' + thay nghiệm': 'Thay nghiệm vào phương trình bằng bộ tính tại máy'}:{})};}

// Tài liệu nguồn: chỉ render công thức có dấu phân cách, không đoán lại nội dung OCR.
export function sourceTextHTML(text) {
 const normalized=String(text||'').normalize('NFC').replace(/\r\n?/g,'\n');
 return mathParts(normalized).map(part=>{
  if(part.latex)return katex.renderToString(part.latex,{throwOnError:false,trust:false,displayMode:part.display,strict:'ignore'});
  return plainSegmentHTML(part.text.replace(/\n{3,}/g,'\n\n')).replace(/\^\{([^{}<>\n]{1,40})\}/g,'<sup>$1</sup>').replace(/_\{([^{}<>\n]{1,40})\}/g,'<sub>$1</sub>');
 }).join('');
}
export function sourcePageHTML(page) {
 const blocks=Array.isArray(page?.blocks)?page.blocks:[];
 const text=String(page?.text||'').normalize('NFC').trim();
 // Bản đã sửa có thể không còn khớp tọa độ/các khối của OCR cũ.
 if(!blocks.length || blocks.map(b=>String(b.text||'')).join('\n\n').normalize('NFC').trim()!==text)return sourceTextHTML(text);
 const corrections=Array.isArray(page?.sourceCorrections)?page.sourceCorrections:[];
 const notice=corrections.length?'<aside class="source-caption" role="note"><strong>Đã sửa lỗi trong bản gốc:</strong>'+corrections.map(c=>'<p>'+sourceTextHTML([c.location,c.original+' → '+c.corrected,c.reason].filter(Boolean).join(' — '))+'</p>').join('')+'</aside>':'';
 return blocks.map(block=>{
  const value=String(block.text||'');
  if(block.type==='SectionHeader')return '<h3>'+sourceTextHTML(value)+'</h3>';
  if(block.type==='Equation')return '<div class="source-equation">'+sourceTextHTML(mathParts(value).some(p=>p.latex)?value:'$$'+value+'$$')+'</div>';
  if(block.type==='Table' && value.includes('\t'))return '<div class="source-table-scroll"><table><tbody>'+value.split('\n').filter(row=>row.trim()).map(row=>'<tr>'+row.split('\t').map(cell=>'<td>'+sourceTextHTML(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  return '<p'+(block.type==='Caption'?' class="source-caption"':'')+'>'+sourceTextHTML(value)+'</p>';
 }).join('')+notice;
}