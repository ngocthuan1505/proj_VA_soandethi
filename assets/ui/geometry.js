import {esc} from './core.js';
import {
  validateGraphSpec,
  renderGraph2DSVG,
  renderGraph3DSVG,
  renderChartSVG,
  buildGraph2DSpec,
  buildGraph3DSpec,
  buildChartSpec,
  detectGraphSuggestionsFromText,
  getSubjectQuickTemplates,
  classifySubjectFamily,
  formatFigureCaptionForKatex,
} from './function-graph.js';
export {
  buildGraph2DSpec,
  buildGraph3DSpec,
  buildChartSpec,
  detectGraphSuggestionsFromText,
  getSubjectQuickTemplates,
  classifySubjectFamily,
  formatFigureCaptionForKatex,
};
const EPS=1e-8,validName=n=>/^[A-Z][A-Za-z0-9_]{0,8}$/.test(n),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y}),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}),mul=(a,t)=>({x:a.x*t,y:a.y*t}),dot=(a,b)=>a.x*b.x+a.y*b.y,cross=(a,b)=>a.x*b.y-a.y*b.x;
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function intersect(a,b,c,d){const u=sub(b,a),v=sub(d,c),den=cross(u,v);if(Math.abs(den)<EPS)throw Error('Hai đường thẳng song song hoặc trùng nhau.');return add(a,mul(u,cross(sub(c,a),v)/den));}
export function foot(p,a,b){const u=sub(b,a),den=dot(u,u);if(den<EPS)throw Error('Hai điểm xác định đường thẳng phải khác nhau.');return add(a,mul(u,dot(sub(p,a),u)/den));}
export function circumcenter(a,b,c){const ab=mul(add(a,b),.5),ac=mul(add(a,c),.5),v=sub(b,a),w=sub(c,a);return intersect(ab,add(ab,{x:-v.y,y:v.x}),ac,add(ac,{x:-w.y,y:w.x}));}
export function orthocenter(a,b,c){const v=sub(c,b),w=sub(c,a);return intersect(a,add(a,{x:-v.y,y:v.x}),b,add(b,{x:-w.y,y:w.x}));}
function constraint(value){if(typeof value==='object'&&value)return value;if(typeof value!=='string')throw Error('Ràng buộc hình chưa hợp lệ.');let m=value.replace(/\s/g,'').match(/^([A-Z][A-Za-z0-9_]*)=(midpoint|circumcenter|orthocenter|foot|intersection|opposite)\(([^)]+)\)$/);if(m)return {name:m[1],type:m[2],points:m[3].split(',')};m=value.replace(/\s/g,'').match(/^([A-Z])([A-Z])(?:⟂|perp)([A-Z])([A-Z]),\2(?:∈|in)\3\4$/);if(m)return {name:m[2],type:'foot',points:[m[1],m[3],m[4]]};throw Error('Ràng buộc chưa hỗ trợ. Dùng midpoint, foot, intersection, circumcenter hoặc orthocenter.');}
function object(value){if(typeof value==='object'&&value)return value;const m=String(value).match(/^(segment|line|circle|rightAngle)\(([A-Za-z0-9_,]+)\)$/);if(!m)throw Error('Đối tượng hình chưa hỗ trợ.');return {type:m[1],points:m[2].split(',')};}
function satisfy(points,conditions=[]){for(const text of conditions){if(typeof text!=='string')throw Error('Điều kiện hình chưa hợp lệ.');const less=text.replace(/\s/g,'').match(/^([A-Z])([A-Z])<([A-Z])([A-Z])$/);if(less){const [,a,b,c,d]=less;if(![a,b,c,d].every(n=>points[n]))throw Error('Thiếu điểm cho điều kiện độ dài.');if(!(distance(points[a],points[b])+EPS<distance(points[c],points[d])))return false;continue;}const acute=text.match(/^acute\(([A-Z]),([A-Z]),([A-Z])\)$/);if(acute){const p=acute.slice(1).map(n=>points[n]);if(p.some(x=>!x))throw Error('Thiếu điểm của tam giác.');if(!p.every((a,i)=>dot(sub(p[(i+1)%3],a),sub(p[(i+2)%3],a))>EPS))return false;continue;}throw Error('Điều kiện chưa hỗ trợ: dùng AB<AC hoặc acute(A,B,C).');}return true;}
export function solveFigure(spec){if(spec&&typeof spec==='object'&&!Array.isArray(spec)&&(spec.kind==='graph2d'||spec.kind==='graph3d'||spec.kind==='chart')){validateGraphSpec(spec);return {kind:spec.kind,points:{},objects:[]};}if(!spec||typeof spec!=='object'||Array.isArray(spec)||Object.keys(spec).some(k=>!['points','constraints','objects','labels','conditions','caption','width','align'].includes(k)))throw Error('Mô tả hình chứa trường chưa hỗ trợ. Không nhận mã SVG.');if(!spec.points||typeof spec.points!=='object'||Array.isArray(spec.points)||!Object.keys(spec.points).length||Object.keys(spec.points).length>30||!Array.isArray(spec.objects)||spec.objects.length>80||!Array.isArray(spec.constraints||[])||(spec.constraints||[]).length>30)throw Error('Mô tả hình quá lớn hoặc thiếu điểm/đối tượng.');const seeds=[{A:{x:0,y:3},B:{x:-3,y:-2},C:{x:4,y:-2}},{A:{x:1,y:4},B:{x:-4,y:-1},C:{x:5,y:-1}},{A:{x:0,y:5},B:{x:-2,y:0},C:{x:5,y:0}}];let last;for(const seed of seeds){try{const points={};let freeIndex=0;for(const [name,value]of Object.entries(spec.points)){if(!validName(name))throw Error('Tên điểm chỉ gồm chữ và số, bắt đầu bằng chữ in hoa.');if(value==='free'){const ang=freeIndex++*2;points[name]=seed[name]||{x:Math.cos(ang)*4,y:Math.sin(ang)*4};}else if(value&&Number.isFinite(value.x)&&Number.isFinite(value.y)&&Math.abs(value.x)<1000&&Math.abs(value.y)<1000)points[name]={x:value.x,y:value.y};else throw Error('Điểm tự do phải là free hoặc có tọa độ x, y hữu hạn.');}let pending=(spec.constraints||[]).map(constraint);for(let pass=0;pending.length&&pass<31;pass++){const next=[];for(const r of pending){if(!validName(r.name)||points[r.name])throw Error('Điểm phụ thuộc bị trùng tên.');const names=r.points||[r.point,...(r.line||[])];if(names.some(n=>!points[n])){next.push(r);continue;}const p=names.map(n=>points[n]);let value;if(r.type==='opposite'&&p.length===2)value=sub(mul(p[1],2),p[0]);else if(r.type==='midpoint'&&p.length===2)value=mul(add(...p),.5);else if(r.type==='foot'&&p.length===3)value=foot(...p);else if(r.type==='intersection'&&p.length===4)value=intersect(...p);else if(r.type==='circumcenter'&&p.length===3)value=circumcenter(...p);else if(r.type==='orthocenter'&&p.length===3)value=orthocenter(...p);else throw Error('Ràng buộc không đúng loại hoặc số điểm.');if(!Number.isFinite(value.x)||!Number.isFinite(value.y)||Math.abs(value.x)>1e5||Math.abs(value.y)>1e5)throw Error('Hình suy biến hoặc giao điểm quá xa.');points[r.name]=value;}if(next.length===pending.length)throw Error('Ràng buộc tham chiếu điểm chưa tồn tại hoặc phụ thuộc vòng.');pending=next;}if(!satisfy(points,spec.conditions))throw Error('Tọa độ chưa thỏa điều kiện của đề.');const objects=spec.objects.map(object);for(const o of objects){const n=o.points;if(!Array.isArray(n)||n.some(k=>!points[k])||!['segment','line','circle','rightAngle'].includes(o.type)||n.length!==(o.type==='rightAngle'?3:2))throw Error('Đối tượng hình tham chiếu điểm không hợp lệ.');if(o.type==='circle'&&distance(points[n[0]],points[n[1]])<EPS)throw Error('Bán kính phải lớn hơn không.');}return {points,objects};}catch(e){last=e;if(!Object.values(spec.points).includes('free'))break;}}throw last;}
export function renderFigure(spec,opts={}){if(spec&&typeof spec==='object'){if(spec.kind==='graph2d')return renderGraph2DSVG(spec);if(spec.kind==='graph3d')return renderGraph3DSVG(spec,opts);if(spec.kind==='chart')return renderChartSVG(spec);}const {points,objects}=solveFigure(spec),xs=Object.values(points).map(p=>p.x),ys=Object.values(points).map(p=>p.y);for(const o of objects)if(o.type==='circle'){const a=points[o.points[0]],r=distance(a,points[o.points[1]]);xs.push(a.x-r,a.x+r);ys.push(a.y-r,a.y+r);}const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),width=480,height=Math.max(220,Math.min(420,400*(maxY-minY)/(maxX-minX||1))),scale=Math.min((width-80)/(maxX-minX||1),(height-70)/(maxY-minY||1));const map=p=>({x:40+(p.x-minX)*scale,y:height-35-(p.y-minY)*scale}),coord=n=>map(points[n]),fmt=n=>Number(n.toFixed(3));let shapes='';for(const o of objects){const p=o.points.map(coord),dash=o.dashed?' stroke-dasharray="5 4"':'';if(o.type==='circle'){shapes+=`<circle cx="${fmt(p[0].x)}" cy="${fmt(p[0].y)}" r="${fmt(distance(...p))}" fill="none" stroke="#202020" stroke-width="1.3"${dash}/>`;}else if(o.type==='rightAngle'){const a=p[1],u=sub(p[0],a),v=sub(p[2],a),lenU=Math.hypot(u.x,u.y),lenV=Math.hypot(v.x,v.y);if(lenU<EPS||lenV<EPS)continue;const b=add(a,mul(u,9/lenU)),d=add(a,mul(v,9/lenV)),c=add(b,sub(d,a));shapes+=`<path d="M${fmt(b.x)} ${fmt(b.y)}L${fmt(c.x)} ${fmt(c.y)}L${fmt(d.x)} ${fmt(d.y)}" fill="none" stroke="#333" stroke-width="1"/>`;}else{let [a,b]=p;if(o.type==='line'){const v=sub(b,a);a=add(a,mul(v,-1));b=add(b,v);}shapes+=`<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="#202020" stroke-width="1.3"${dash}/>`;}}
 for(const [name,p]of Object.entries(points)){const a=map(p),position=spec.labels?.[name]||'above',offset={above:[0,-11],below:[0,19],left:[-12,3],right:[13,3]}[position]||[0,-11];shapes+=`<circle cx="${fmt(a.x)}" cy="${fmt(a.y)}" r="1.7" fill="#222"/><text x="${fmt(a.x+offset[0])}" y="${fmt(a.y+offset[1])}" text-anchor="middle" font-family="Times New Roman,serif" font-style="italic" font-size="17" fill="#111">${esc(name)}</text>`;}return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(spec.caption||'Hình hình học dựng từ tọa độ')}">${shapes}</svg>`;}
export function triangleFigure(){return {points:{A:'free',B:'free',C:'free'},constraints:['D=foot(A,B,C)','O=circumcenter(A,B,C)','H=orthocenter(A,B,C)'],objects:['segment(A,B)','segment(A,C)','segment(B,C)',{type:'segment',points:['A','D'],dashed:true},'circle(O,A)','rightAngle(A,D,B)'],conditions:['AB<AC','acute(A,B,C)'],labels:{A:'above',B:'left',C:'right',D:'below',O:'right',H:'left'},caption:'Tam giác ABC và đường cao AD',width:480,align:'center'};}
export const FIGURE_PRESET_ITEMS=[
 {id:'right_triangle',label:'Tam giác vuông'},
 {id:'triangle',label:'Tam giác thường'},
 {id:'circle_tangent',label:'Đường tròn & tiếp tuyến'},
 {id:'quadrilateral',label:'Hình chữ nhật / Hình thang'},
];
export function buildFigurePresetSpec(presetId,width=480){
 const safeWidth=Math.min(700,Math.max(180,Number(width)||480));
 if(presetId==='function_2d'){
  return buildGraph2DSpec(['x^2 - 2x - 3'],{width:safeWidth,caption:'Đồ thị hàm số $y = x^2 - 2x - 3$'});
 }
 if(presetId==='function_3d'){
  return buildGraph3DSpec('x^3 + y^3 - 3xy',{width:safeWidth,caption:'Đồ thị mặt $z = x^3 + y^3 - 3xy$'});
 }
 if(presetId==='chart_bar'||presetId==='chart_line'||presetId==='chart_pie'){
  const ct=presetId.replace('chart_','');
  return buildChartSpec([{label:'Nhóm A',value:120},{label:'Nhóm B',value:240},{label:'Nhóm C',value:180}],{chartType:ct,width:safeWidth});
 }
 if(presetId==='right_triangle'){
  return {points:{A:{x:0,y:4},B:{x:0,y:0},C:{x:5,y:0}},constraints:['H=foot(B,A,C)'],objects:['segment(A,B)','segment(B,C)','segment(A,C)',{type:'segment',points:['B','H'],dashed:true},'rightAngle(A,B,C)','rightAngle(B,H,C)'],conditions:[],labels:{A:'above',B:'left',C:'right',H:'right'},caption:'Tam giác ABC vuông tại B, đường cao BH',width:safeWidth,align:'center'};
 }
 if(presetId==='circle_tangent'){
  return {points:{O:{x:0,y:0},A:{x:3,y:0},T:{x:3,y:3.6},C:{x:1.8,y:2.4}},constraints:['B=opposite(A,O)'],objects:['circle(O,A)','segment(A,B)','segment(O,T)','segment(A,T)','segment(A,C)','segment(B,C)','rightAngle(O,A,T)','rightAngle(A,C,B)'],conditions:[],labels:{O:'below',A:'right',B:'left',T:'above',C:'above'},caption:'Đường tròn (O), đường kính AB và tiếp tuyến AT tại A',width:safeWidth,align:'center'};
 }
 if(presetId==='quadrilateral'){
  return {points:{A:{x:-1.5,y:3},B:{x:2.2,y:3},C:{x:4,y:0},D:{x:-3,y:0}},constraints:['H=foot(A,C,D)','M=midpoint(A,D)','N=midpoint(B,C)'],objects:['segment(A,B)','segment(B,C)','segment(C,D)','segment(D,A)',{type:'segment',points:['A','H'],dashed:true},{type:'segment',points:['M','N'],dashed:true},'rightAngle(A,H,C)'],conditions:[],labels:{A:'above',B:'above',C:'right',D:'left',H:'below',M:'left',N:'right'},caption:'Hình thang ABCD (AB // CD), đường cao AH và đường trung bình MN',width:safeWidth,align:'center'};
 }
 return {...triangleFigure(),width:safeWidth};
}
export function verifyGeometryStatement(spec,text){if(spec&&(spec.kind==='graph2d'||spec.kind==='graph3d'||spec.kind==='chart')){validateGraphSpec(spec);return {method:'Kiểm cú pháp và dữ liệu đồ thị/biểu đồ',checked:true};}const {points:p}=solveFigure(spec),s=String(text??'').normalize('NFC').replace(/\$/g,'').replace(/\\(?:left|right)/g,'');const failures=[],close=(a,b)=>Math.abs(a-b)<1e-6,norm=v=>Math.hypot(v.x,v.y),isPerp=(u,v)=>{const lu=norm(u),lv=norm(v);return lu>EPS&&lv>EPS&&Math.abs(dot(u,v))/(lu*lv)<1e-6;},isParallel=(u,v)=>{const lu=norm(u),lv=norm(v);return lu>EPS&&lv>EPS&&Math.abs(cross(u,v))/(lu*lv)<1e-6;},point=n=>{if(!p[n])throw Error('Hình chưa có điểm '+n+' được dùng trong đề.');return p[n];};
 for(const match of s.matchAll(/(?:điểm\s*)?([A-Z])\s*(?:nằm trên|thuộc)\s*(?:đường tròn)[^.!?\n]*?đường kính\s*([A-Z])([A-Z])/gu)){const [,x,a,b]=match,c=mul(add(point(a),point(b)),.5),r=distance(point(a),point(b))/2;if(!close(distance(point(x),c),r))failures.push('Điểm '+x+' không thuộc đường tròn đường kính '+a+b+' theo hình đã dựng.');}
 for(const match of s.matchAll(/([A-Z])([A-Z])\s*(?:vuông góc(?: với)?|⟂|⊥|\\perp)\s*([A-Z])([A-Z])/gu)){const [,a,b,c,d]=match,u=sub(point(a),point(b)),v=sub(point(c),point(d));if(!isPerp(u,v))failures.push(a+b+' chưa vuông góc '+c+d+'.');}
 for(const match of s.matchAll(/([A-Z])([A-Z])\s*(?:song song(?: với)?|\\parallel)\s*([A-Z])([A-Z])/gu)){const [,a,b,c,d]=match;if(!isParallel(sub(point(a),point(b)),sub(point(c),point(d))))failures.push(a+b+' chưa song song '+c+d+'.');}
 for(const match of s.matchAll(/tứ giác\s*([A-Z])([A-Z])([A-Z])([A-Z])\s*(?:là tứ giác\s*)?nội tiếp/giu)){const names=match.slice(1),ps=names.map(point);try{const o=circumcenter(ps[0],ps[1],ps[2]);if(!close(distance(o,ps[0]),distance(o,ps[3])))failures.push('Tứ giác '+names.join('')+' chưa nội tiếp theo tọa độ.');}catch{failures.push('Tứ giác '+names.join('')+' bị suy biến.');}}
 for(const match of s.matchAll(/tam giác\s*ABC\s*vuông\s*tại\s*([ABC])/giu)){const vertex=match[1],others=['A','B','C'].filter(n=>n!==vertex);if(!isPerp(sub(point(others[0]),point(vertex)),sub(point(others[1]),point(vertex))))failures.push('Góc '+vertex+' không vuông trên hình.');}
 for(const match of s.matchAll(/([A-Z])([A-Z])\s*=\s*([A-Z])([A-Z])/gu)){const [,a,b,c,d]=match;if(!close(distance(point(a),point(b)),distance(point(c),point(d))))failures.push(a+b+' chưa bằng '+c+d+'.');}for(const match of s.matchAll(/([A-Z])\s*[,;]\s*([A-Z])\s*[,;]\s*([A-Z])\s*thẳng hàng/gu)){const [,a,b,c]=match;if(!isParallel(sub(point(a),point(b)),sub(point(c),point(b))))failures.push(a+', '+b+', '+c+' chưa thẳng hàng.');}if(failures.length)throw Error('Mệnh đề hình học chưa khớp bộ tính: '+failures.join(' '));return {method:'Kiểm các mệnh đề hình học hỗ trợ bằng tọa độ; không thay thế chứng minh tổng quát',checked:true};}
