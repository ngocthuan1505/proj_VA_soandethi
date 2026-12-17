import {applyExamPresetDefaults} from './exam-paper-preset.js';
import {randomUUID} from './uuid.js';
import {renderRichDocument,documentPlain} from './rich-document.js';
import {richTextHTML,mathParts} from './math-content.js';
import {canonicalMathLatex} from './math-notation.js';
import {statementIndexLabel} from './statement-index.js';
import {WORKSHOP_SUBJECT_TEMPLATES,getWorkshopTemplateById,findWorkshopTemplatesBySubject,buildWorkshopExam} from './assets/workshop-samples.js';
export {WORKSHOP_SUBJECT_TEMPLATES,getWorkshopTemplateById,findWorkshopTemplatesBySubject};
export const LEVELS=['Nhận biết','Thông hiểu','Vận dụng','Vận dụng cao'];
export const QUESTION_TYPES={mcq:'Nhiều lựa chọn',truefalse:'Đúng–sai',short:'Trả lời ngắn',essay:'Tự luận'};
export const MAX_MATRIX_QUESTIONS=60;
export function validateMatrixRows(rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>MAX_MATRIX_QUESTIONS)throw Error(`Ma trận cần 1–${MAX_MATRIX_QUESTIONS} dòng.`);
 const usesExtended=rows.some(r=>r?.points!=null||r?.pointsByLevel!=null||r?.choiceGroup);
 if(!usesExtended){
  const keys=new Set();let count=0,fixed=0,automatic=0;
  for(const row of rows){
   const type=row.type||'mcq',topic=row.topic?.trim(),key=topic?.toLocaleLowerCase()+'|'+type;
   if(!topic||!QUESTION_TYPES[type]||keys.has(key)||!Array.isArray(row.targets)||![3,4].includes(row.targets.length)||row.targets.some(n=>!Number.isInteger(n)||n<0||n>MAX_MATRIX_QUESTIONS))throw Error(`Chủ đề/loại câu cần riêng biệt, các mức có số câu nguyên 0..${MAX_MATRIX_QUESTIONS}.`);
   keys.add(key);const total=row.targets.reduce((n,x)=>n+x,0);count+=total;
   const perLevel=row.pointsByLevelQ4;
   if(perLevel&&(!Array.isArray(perLevel)||perLevel.length!==4||row.pointsQ4!=null))throw Error('Chọn điểm chung hoặc điểm theo mức.');
   row.targets.forEach((n,i)=>{const points=perLevel?perLevel[i]:row.pointsQ4;if(points==null)automatic+=n;else{if(!Number.isInteger(points)||points<1||points>40)throw Error('Điểm mỗi câu theo bước 0,25, từ 0,25 đến 10.');fixed+=n*points;}});
  }
  if(count<1||count>MAX_MATRIX_QUESTIONS)throw Error(`Nhận tổng 1–${MAX_MATRIX_QUESTIONS} câu.`);
  if(count>40){
   const fixedP20=fixed*5;
   if((automatic&&200-fixedP20<automatic)||(!automatic&&fixedP20!==200))throw Error('Tổng điểm cần đúng 10; mỗi câu ít nhất 0,05.');
  }else if((automatic&&40-fixed<automatic)||(!automatic&&fixed!==40))throw Error('Tổng điểm cần đúng 10,00; bước điểm hỗ trợ từ 0,05 đ/câu.');
  return rows;
 }
 const keys=new Set();let commonQ=0,commonFixed=0,commonAuto=0;
 const trackQ=new Map(),trackFixed=new Map(),trackAuto=new Map();
 for(const row of rows){
  const type=row.type||'mcq',topic=row.topic?.trim(),grp=(row.choiceGroup||'').trim();
  const key=topic?.toLocaleLowerCase()+'|'+type+'|'+grp.toLocaleLowerCase();
  if(!topic||!QUESTION_TYPES[type]||keys.has(key)||!Array.isArray(row.targets)||![3,4].includes(row.targets.length)||row.targets.some(n=>!Number.isInteger(n)||n<0||n>MAX_MATRIX_QUESTIONS))throw Error(`Chủ đề/loại câu/nhóm chọn cần riêng biệt, số câu nguyên 0..${MAX_MATRIX_QUESTIONS}.`);
  keys.add(key);
  const perLevelQ4=row.pointsByLevelQ4,perLevelDec=row.pointsByLevel;
  if([row.pointsQ4!=null,perLevelQ4!=null,row.points!=null,perLevelDec!=null].filter(Boolean).length>1)throw Error('Chỉ chọn một cách ghi điểm trên mỗi dòng.');
  row.targets.forEach((n,i)=>{
   let p100=null;
   if(perLevelQ4)p100=perLevelQ4[i]==null?null:perLevelQ4[i]*25;
   else if(perLevelDec)p100=perLevelDec[i]==null?null:Math.round(Number(perLevelDec[i])*100);
   else if(row.pointsQ4!=null)p100=row.pointsQ4*25;
   else if(row.points!=null)p100=Math.round(Number(row.points)*100);
   if(p100!=null&&(!Number.isFinite(p100)||p100<5||p100>1000))throw Error('Điểm mỗi câu từ 0,05 đến 10.');
   if(grp){
    trackQ.set(grp,(trackQ.get(grp)||0)+n);
    if(p100==null)trackAuto.set(grp,(trackAuto.get(grp)||0)+n);
    else trackFixed.set(grp,(trackFixed.get(grp)||0)+n*p100);
   }else{
    commonQ+=n;
    if(p100==null)commonAuto+=n;else commonFixed+=n*p100;
   }
  });
 }
 const activeCount=commonQ+(trackQ.size?Math.max(...trackQ.values()):0);
 if(activeCount<1||activeCount>MAX_MATRIX_QUESTIONS)throw Error(`Nhận tổng hiệu lực 1–${MAX_MATRIX_QUESTIONS} câu.`);
 const tracks=trackQ.size?[...trackQ.keys()]:[''];
 for(const grp of tracks){
  const fixed=commonFixed+(grp?trackFixed.get(grp)||0:0);
  const auto=commonAuto+(grp?trackAuto.get(grp)||0:0);
  const rem=1000-fixed;
  if((auto&&rem<auto*5)||(!auto&&rem!==0))throw Error('Tổng điểm hiệu lực phải đúng 10,00 điểm.');
 }
 return rows;
}
export function rebalanceMatrixRowsToTen(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error('Ma trận cần ít nhất 1 dòng.');
 const next=clone(rows);
 const rowCount=r=>Array.isArray(r?.targets)?r.targets.reduce((a,b)=>a+Math.max(0,Number(b)||0),0):0;
 const hasPerLevelSpec=r=>Array.isArray(r?.pointsByLevel)||Array.isArray(r?.pointsByLevelQ4);
 const rowFallbackUnit=r=>{
  if(Array.isArray(r?.pointsByLevel)){
   const nums=r.pointsByLevel.filter(v=>v!=null&&v!==''&&Number.isFinite(Number(v))).map(Number);
   if(nums.length)return Math.max(0.05,nums.reduce((a,b)=>a+b,0)/nums.length);
  }
  if(Array.isArray(r?.pointsByLevelQ4)){
   const nums=r.pointsByLevelQ4.filter(v=>v!=null&&Number.isFinite(Number(v))).map(v=>Number(v)/4);
   if(nums.length)return Math.max(0.05,nums.reduce((a,b)=>a+b,0)/nums.length);
  }
  if(r?.points!=null&&r.points!=='')return Math.max(0.05,Number(r.points)||0.05);
  if(r?.pointsQ4!=null)return Math.max(0.05,Number(r.pointsQ4)/4||0.05);
  return 1;
 };
 const cellWeight=(r,l)=>{
  if(Array.isArray(r?.pointsByLevel)&&r.pointsByLevel[l]!=null&&r.pointsByLevel[l]!=='')return Math.max(0.05,Number(r.pointsByLevel[l])||0.05);
  if(Array.isArray(r?.pointsByLevelQ4)&&r.pointsByLevelQ4[l]!=null)return Math.max(0.05,Number(r.pointsByLevelQ4[l])/4||0.05);
  return rowFallbackUnit(r);
 };
 const rowTotalWeight=r=>{
  if(!hasPerLevelSpec(r))return rowCount(r)*rowFallbackUnit(r);
  return (r.targets||[]).reduce((sum,n,l)=>{
   const cnt=Math.max(0,Number(n)||0);
   return sum+(cnt>0?cnt*cellWeight(r,l):0);
  },0);
 };
 const solveUnitsDP=(items,targetUnits,allowClosest,maxBudget)=>{
  const m=items.length;
  if(!m)return [];
  const minSum=items.reduce((s,it)=>s+it.count,0);
  if(minSum>maxBudget)return null;
  const sumW=items.reduce((s,it)=>s+it.weight,0)||1;
  const idealUnits=items.map(it=>(targetUnits*it.weight/sumW)/it.count);
  const remTarget=Math.max(0,Math.min(maxBudget-minSum,targetUnits-minSum));
  const remMax=maxBudget-minSum;
  const costAt=(k,uVal)=>{
   const rel=(uVal-idealUnits[k])/Math.max(0.5,idealUnits[k]);
   return rel*rel*Math.max(0.05,items[k].weight)+1e-6*Math.abs(uVal-idealUnits[k]);
  };
  const runDP=windowSpan=>{
   let dp=new Float64Array(remMax+1).fill(Infinity);
   dp[0]=0;
   const choice=Array.from({length:m},()=>new Int16Array(remMax+1).fill(-1));
   for(let k=0;k<m;k++){
    const c=items[k].count;
    const idealE=Math.max(0,Math.round(idealUnits[k])-1);
    const nextDp=new Float64Array(remMax+1).fill(Infinity);
    const ch=choice[k];
    for(let s=0;s<=remMax;s++){
     if(dp[s]===Infinity)continue;
     const maxE=Math.floor((remMax-s)/c);
     const lo=windowSpan>0?Math.max(0,idealE-windowSpan):0;
     const hi=windowSpan>0?Math.min(maxE,idealE+windowSpan):maxE;
     for(let e=lo;e<=hi;e++){
      const ns=s+e*c;
      const cand=dp[s]+costAt(k,1+e);
      if(cand<nextDp[ns]){nextDp[ns]=cand;ch[ns]=e;}
     }
    }
    dp=nextDp;
   }
   let bestS=-1;
   if(!allowClosest){
    if(targetUnits-minSum>=0&&targetUnits-minSum<=remMax&&dp[targetUnits-minSum]<Infinity)bestS=targetUnits-minSum;
   }else{
    let bestDist=Infinity;
    for(let s=0;s<=remMax;s++){
     if(dp[s]===Infinity)continue;
     const dist=Math.abs(s-remTarget);
     if(dist<bestDist||(dist===bestDist&&s<=remTarget&&bestS>remTarget)||(dist===bestDist&&dp[s]<dp[bestS])){
      bestDist=dist;bestS=s;
     }
    }
   }
   if(bestS<0)return null;
   const out=Array(m).fill(1);
   let cur=bestS;
   for(let k=m-1;k>=0;k--){
    const e=choice[k][cur];
    out[k]=1+e;
    cur-=e*items[k].count;
   }
   return out;
  };
  return runDP(24)??runDP(0);
 };
 const commonRows=next.filter(r=>!(r.choiceGroup||'').trim()&&rowCount(r)>0);
 const groups=[...new Set(next.map(r=>(r.choiceGroup||'').trim()).filter(Boolean))];
 const trackMaxQ=groups.length?Math.max(...groups.map(g=>next.filter(r=>(r.choiceGroup||'').trim()===g).reduce((s,r)=>s+rowCount(r),0))):0;
 const commonQ=commonRows.reduce((s,r)=>s+rowCount(r),0);
 const effTotal=commonQ+trackMaxQ;
 if(effTotal<1||effTotal>MAX_MATRIX_QUESTIONS)throw Error(`Cần tổng hiệu lực từ 1 đến ${MAX_MATRIX_QUESTIONS} câu để phân bổ 10,00 điểm.`);
 const allocateSubset=(subset,targetUnits,{allowAuto=true,maxBudget=targetUnits}={})=>{
  const active=subset.filter(r=>rowCount(r)>0);
  if(!active.length)return 0;
  let items=[];
  for(const r of active){
   if(hasPerLevelSpec(r)){
    (r.targets||[]).forEach((n,l)=>{
     const cnt=Math.max(0,Number(n)||0);
     if(cnt>0)items.push({row:r,level:l,count:cnt,weight:cnt*cellWeight(r,l)});
    });
   }else{
    items.push({row:r,level:-1,count:rowCount(r),weight:rowTotalWeight(r)});
   }
  }
  let sol=solveUnitsDP(items,targetUnits,!allowAuto,allowAuto?targetUnits:maxBudget);
  if(sol===null&&allowAuto){
   const expanded=[];
   for(const it of items){
    const r=it.row;
    const lvls=(r.targets||[]).map((n,l)=>({n:Math.max(0,Number(n)||0),l})).filter(x=>x.n>0);
    if(it.level===-1&&lvls.length>1){
     for(const {n,l}of lvls)expanded.push({row:r,level:l,count:n,weight:n*cellWeight(r,l)});
    }else{
     expanded.push(it);
    }
   }
   const expandedSol=expanded.length!==items.length?solveUnitsDP(expanded,targetUnits,false,targetUnits):null;
   if(expandedSol!==null){items=expanded;sol=expandedSol;}
  }
  for(const r of active){delete r.points;delete r.pointsQ4;delete r.pointsByLevel;delete r.pointsByLevelQ4;}
  if(sol!==null){
   const perLevelRows=new Set(items.filter(it=>it.level>=0).map(it=>it.row));
   for(const r of perLevelRows)r.pointsByLevel=Array(r.targets.length).fill(null);
   items.forEach((it,idx)=>{
    const pt=Number((sol[idx]*0.05).toFixed(2));
    if(it.level>=0)it.row.pointsByLevel[it.level]=pt;
    else it.row.points=pt;
   });
  }else{
   const sumW=items.reduce((s,it)=>s+it.weight,0)||1;
   const units=items.map(it=>Math.max(1,Math.round((targetUnits*it.weight/sumW)/it.count)));
   const perLevelRows=new Set(items.filter(it=>it.level>=0).map(it=>it.row));
   for(const r of perLevelRows)r.pointsByLevel=Array(r.targets.length).fill(null);
   items.forEach((it,idx)=>{
    const pt=Number((units[idx]*0.05).toFixed(2));
    if(it.level>=0)it.row.pointsByLevel[it.level]=pt;
    else it.row.points=pt;
   });
   if(allowAuto){
    const autoRow=active.find(r=>rowCount(r)===1)||active[active.length-1];
    delete autoRow.points;delete autoRow.pointsByLevel;
   }
  }
  let allocated=0;
  for(const r of active){
   if(Array.isArray(r.pointsByLevel)){
    (r.targets||[]).forEach((n,l)=>{
     const cnt=Math.max(0,Number(n)||0);
     if(cnt>0&&r.pointsByLevel[l]!=null)allocated+=cnt*Math.round(r.pointsByLevel[l]*20);
    });
   }else if(r.points!=null){
    allocated+=rowCount(r)*Math.round(r.points*20);
   }
  }
  return allocated;
 };
 for(const r of next)if(rowCount(r)===0){delete r.points;delete r.pointsQ4;delete r.pointsByLevel;delete r.pointsByLevelQ4;}
 if(!groups.length){
  allocateSubset(commonRows,200);
 }else{
  const commonWeightSum=commonRows.reduce((s,r)=>s+rowTotalWeight(r),0);
  const trackWeightMax=Math.max(...groups.map(g=>next.filter(r=>(r.choiceGroup||'').trim()===g).reduce((s,r)=>s+rowTotalWeight(r),0)),0.05);
  const maxCommonBudget=Math.max(commonQ,200-trackMaxQ);
  const commonShare=commonQ>0?Math.min(maxCommonBudget,Math.max(commonQ,Math.round(200*(commonWeightSum/(commonWeightSum+trackWeightMax))))):0;
  const actualCommonFixed=commonQ>0?allocateSubset(commonRows,commonShare,{allowAuto:false,maxBudget:maxCommonBudget}):0;
  const trackShare=Math.max(1,200-actualCommonFixed);
  for(const g of groups){
   allocateSubset(next.filter(r=>(r.choiceGroup||'').trim()===g),trackShare);
  }
 }
 return next;
}
export const separateMarking=e=>!!e.fullExam&&e.questions.length>0&&e.questions.every(q=>q.type==='essay');
export const clone=o=>structuredClone(o);
export const uid=()=>randomUUID();
export const questionAnswer=q=>q.answerKnown===false||q.type==='essay'?null:q.type==='short'?(q.answerText||q.answer):q.type==='truefalse'?(q.truthValues?.length?q.truthValues:q.answer):q.answer;
export function linkedDataLabels(exam) {
 const meta = exam.dataMeta || {};
 const title = String(exam.dataTitle || exam.dataCaption || exam.linkedDataTitle || exam.tableTitle || meta.title || '').trim();
 const chart = String(exam.dataChartTitle || exam.dataFigureCaption || exam.chartCaption || meta.chartCaption || '').trim();
 const raw = exam.dataHeaders || meta.headers;
 const headers = ['Mục', 'Giá trị'].map((fallback,i) => Array.isArray(raw) && raw.length >= 2 ? String(raw[i] || '').trim() || fallback : fallback);
 return {title: title || 'Bảng 1. Bảng số liệu', chart: chart || (title ? 'Biểu đồ minh họa (' + title + ')' : 'Biểu đồ số liệu'), headers};
}
const _SVG_GREEK = {'\\alpha':'α','\\beta':'β','\\gamma':'γ','\\delta':'δ','\\Delta':'Δ','\\pi':'π','\\theta':'θ','\\lambda':'λ','\\sigma':'σ','\\Omega':'Ω','\\times':'×','\\cdot':'·','\\le':'≤','\\ge':'≥','\\neq':'≠','\\infty':'∞'};
function _svgRenderMathExpr(expr){
 let s=String(expr||'');
 for(const [cmd,ch] of Object.entries(_SVG_GREEK))s=s.split(cmd).join(ch);
 const parts=[];let i=0,shift=0;
 while(i<s.length){
  if((s[i]==='_'||s[i]==='^')&&i+1<s.length){
   const target=s[i]==='_'?3:-4;let body='';
   if(s[i+1]==='{'){const end=s.indexOf('}',i+2);if(end!==-1){body=s.slice(i+2,end);i=end+1;}else{body=s[i+1];i+=2;}}
   else{body=s[i+1];i+=2;}
   const dy=target-shift;shift=target;
   parts.push('<tspan'+(dy?' dy="'+dy+'"':'')+' font-size="9">'+esc(body)+'</tspan>');
  }else{
   let j=i+1;while(j<s.length&&s[j]!=='_'&&s[j]!=='^')j++;
   const dy=-shift;shift=0;
   if(dy)parts.push('<tspan dy="'+dy+'">'+esc(s.slice(i,j))+'</tspan>');
   else parts.push(esc(s.slice(i,j)));
   i=j;
  }
 }
 return {html:parts.join(''),shift};
}
function _svgChartMathText(raw){
 const s=String(raw||'');const re=/\$\$([\s\S]*?)\$\$|\$([^$]+)\$/g;
 let out='',last=0,shift=0,m;
 while((m=re.exec(s))!==null){
  if(m.index>last){
   const seg=esc(s.slice(last,m.index));
   out+=shift?'<tspan dy="'+(-shift)+'">'+seg+'</tspan>':seg;
   shift=0;
  }
  const rendered=_svgRenderMathExpr(m[1]!==undefined?m[1]:m[2]);
  if(shift&&rendered.html){
   const firstShift=rendered.html.startsWith('<tspan');
   out+=firstShift?rendered.html.replace(/^(<tspan(?:\s+dy="(-?\d+)")?)/,(_,pre,d)=>'<tspan dy="'+(Number(d||0)-shift)+'"'):'<tspan dy="'+(-shift)+'">'+rendered.html+'</tspan>';
   shift=rendered.shift;
  }else{
   out+=rendered.html;shift=rendered.shift;
  }
  last=re.lastIndex;
 }
 if(last<s.length){
  const tail=esc(s.slice(last));
  out+=shift?'<tspan dy="'+(-shift)+'">'+tail+'</tspan>':tail;
 }
 return out;
}
function _wrapChartLabel(raw,maxChars=16){
 const clean=String(raw||'').trim();
 if(!clean)return [''];
 const tokens=clean.match(/\$\$[\s\S]*?\$\$|\$[^$]+\$|\S+/g)||[clean];
 const lines=[];let cur='';
 for(const tok of tokens){
  const cand=cur?cur+' '+tok:tok;
  const visLen=cand.replace(/\$/g,'').length;
  if(cur&&visLen>maxChars){lines.push(cur);cur=tok;}
  else if(!cur&&tok.replace(/\$/g,'').length>maxChars&&!tok.startsWith('$')&&!tok.includes('<')){
   let rest=tok;
   while(rest.length>maxChars){lines.push(rest.slice(0,maxChars));rest=rest.slice(maxChars);}
   cur=rest;
  }else{cur=cand;}
 }
 if(cur)lines.push(cur);
 return lines.length?lines:[''];
}
export function dataChartSVG(data,caption='Biểu đồ dữ kiện Bảng 1'){
 if(!Array.isArray(data)||!data.length||data.length>100||data.some(d=>typeof d.label!=='string'||typeof d.value!=='number'||!Number.isFinite(d.value)||d.value<0||d.value>1e12))throw Error('Dữ kiện biểu đồ chưa hợp lệ.');
 const colWidth=112,wrapped=data.map(d=>_wrapChartLabel(d.label,16)),maxLines=Math.max(1,...wrapped.map(w=>w.length));
 const width=Math.max(280,data.length*colWidth+32),height=196+maxLines*16,max=Math.max(...data.map(d=>d.value),1);
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+esc(caption)+'"><path d="M12 178h'+(width-24)+'" stroke="#bccdc3"/>'+
 data.map((d,i)=>{
  const h=d.value/max*130,cx=16+i*colWidth+colWidth/2,bx=cx-20;
  const labelLines=wrapped[i].map((ln,li)=>'<text x="'+cx+'" y="'+(198+li*16)+'" text-anchor="middle" font-size="12">'+_svgChartMathText(ln)+'</text>').join('');
  return '<g><title>'+esc(d.label)+': '+d.value+'</title><rect x="'+bx+'" y="'+(178-h)+'" width="40" height="'+h+'" fill="#3b7860"/>'+
  '<text x="'+cx+'" y="'+(170-h)+'" text-anchor="middle" font-size="14">'+d.value+'</text>'+labelLines+'</g>';
 }).join('')+'</svg>';
}
export function duplicateExam(original){
 if(!original?.id||!Array.isArray(original.questions))throw Error('Đề cần nhân bản không còn tồn tại.');
 const copy=clone(original);
 copy.id=uid();copy.title+=' — Bản sao';copy.updated=Date.now();copy.revision=1;copy.workflowStatus='draft';
 copy.chat=[];copy.history=[];copy.undo=[];copy.redo=[];
 for(const key of ['blockIds','activeAIJob','aiPlan','aiClarification','aiPendingPatch'])delete copy[key];
 for(const q of copy.questions){
  q.id=uid();q.v=1;q.check=null;
  delete q.blockIds;delete q.approval;delete q.verification;
 }
 return copy;
}
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const isConfirmedPreference=pref=>Number.isSafeInteger(pref?.confirmedAt)&&pref.confirmedAt>0;
export const normScope=s=>String(s??'').trim().toLocaleLowerCase('vi-VN').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/\bquy/g,'qui').replace(/([bcdfghklmnpqrstvwxz])y(?![aeiou])/g,'$1i').replace(/\s+/g,' ');
export const subjectScopeKey=s=>{const k=normScope(s);return (k==='tieng viet'||k==='ngu van')?'ngu van':k;};
export const THPT_DEFAULT_SUBJECTS=new Set(['dia li','hoa hoc','sinh hoc','vat li','lich su','giao duc kinh te va phap luat','kinh te phap luat']);
export function normalizeQuestionTypeTransition(q,formValues={}){
 const prevType=q.type||'mcq';
 const nextType=['mcq','truefalse','short','essay'].includes(formValues.type)?formValues.type:'mcq';
 const changedType=prevType!==nextType;
 q.type=nextType;
 if(nextType==='essay'){
  q.options=[];
  if(Array.isArray(q.optionDocs))q.optionDocs=[];
  q.answer=null;
  q.truthValues=[];
  q.answerKnown=false;
  q.rule=null;
 }else if(nextType==='short'){
  q.options=[];
  if(Array.isArray(q.optionDocs))q.optionDocs=[];
  q.answer=null;
  q.truthValues=[];
  q.rule=null;
  if(changedType){
   q.answerText='';
   q.answerKnown=false;
  }else{
   q.answerKnown=Boolean(String(q.answerText||'').trim());
  }
 }else if(nextType==='truefalse'){
  const kept=Array.isArray(q.options)?q.options.slice(0,4).map(x=>String(x??'')):[];
  while(kept.length<4)kept.push('');
  q.options=kept;
  if(Array.isArray(q.optionDocs))q.optionDocs=q.optionDocs.slice(0,4);
  q.answer=null;
  if(changedType||!Array.isArray(q.truthValues)||q.truthValues.length!==4){
   q.truthValues=[null,null,null,null];
   q.answerKnown=false;
  }else{
   q.truthValues=q.truthValues.map(x=>typeof x==='boolean'?x:null);
   q.answerKnown=q.truthValues.every(x=>typeof x==='boolean');
  }
  if(changedType)q.rule=null;
 }else{
  const kept=Array.isArray(q.options)?q.options.slice(0,6).map(x=>String(x??'')):[];
  if(kept.length<2||(changedType&&(prevType==='essay'||prevType==='short'))){
   q.options=['','','',''];
   if(Array.isArray(q.optionDocs))q.optionDocs=[];
  }else{
   q.options=kept;
   if(Array.isArray(q.optionDocs))q.optionDocs=q.optionDocs.slice(0,q.options.length);
  }
  q.truthValues=[];
  if(changedType){
   q.answer=null;
   q.answerKnown=false;
   q.rule=null;
  }else if(formValues.answer!==undefined){
   if(formValues.answer===''||formValues.answer===null){
    q.answer=null;
    q.answerKnown=false;
   }else{
    const idx=Number(formValues.answer);
    if(Number.isInteger(idx)&&idx>=0&&idx<q.options.length){
     q.answer=idx;
     q.answerKnown=true;
    }else{
     q.answer=null;
     q.answerKnown=false;
    }
   }
  }else if(!Number.isInteger(q.answer)||q.answer<0||q.answer>=q.options.length){
   q.answer=null;
   q.answerKnown=false;
  }
 }
 return q;
}
export function prefMatchesExamScope(pref,subject='',grade=''){
 if(!isConfirmedPreference(pref))return false;
 const scope=pref?.scopeType||'all';
 if(scope==='all')return true;
 const pSubject=pref?.subject?.trim()||'';
 if(scope==='subject'||scope==='subject_grade'){
  if(pSubject&&subject&&subjectScopeKey(pSubject)!==subjectScopeKey(subject))return false;
  if(scope==='subject')return true;
  const pGrade=normScope(pref?.grade||''),eGrade=normScope(grade);
  return !pGrade||!eGrade||pGrade===eGrade;
 }
 return true;
}
export function filterPrefsForExam(prefs=[],subject='',grade=''){
 return (Array.isArray(prefs)?prefs:[]).filter(pref=>prefMatchesExamScope(pref,subject,grade));
}
export function workshopSample(templateIdOrSubject,prefs=[],profile=null){
 const e=buildWorkshopExam(templateIdOrSubject,[],profile);
 e.appliedPrefs=clone(filterPrefsForExam(prefs,e.subject,e.grade));
 e.questions.forEach(q=>check(e,q));
 return e;
}
export function sample(subject='Địa lí',prefs=[]){
 const sKey=subjectScopeKey(subject);
 if(sKey==='toan')return mathSample(prefs);
 const geo=sKey==='dia li',grade=THPT_DEFAULT_SUBJECTS.has(sKey)?'10':'9';
 const doc={id:uid(),name:geo?'Tư liệu đô thị • Nhóm tự soạn':'Một buổi sáng ở thư viện • Nhóm tự soạn',kind:'text',sample:true,text:geo?'TƯ LIỆU MINH HỌA — KHÔNG PHẢI SỐ LIỆU THỐNG KÊ THỰC\n\n[Đoạn 1] Đô thị hóa là quá trình gia tăng tỉ lệ dân thành thị và phổ biến lối sống đô thị.\n\n[Đoạn 2] Phát triển giao thông công cộng góp phần giảm áp lực giao thông trong đô thị.\n\n[Bảng 1] Số người sử dụng thư viện tại ba khu vực A, B, C là dữ liệu tự tạo để luyện đọc biểu đồ. Bảng và biểu đồ trong đề lấy từ dữ kiện đang chỉnh sửa.':'NGỮ LIỆU MINH HỌA DO NHÓM TỰ SOẠN\n\n[Đoạn 1 • Bản A]\nBuổi sáng, nắng khẽ chạm vào ô cửa thư viện. Mai mở cuốn sách cũ, nghe tiếng giấy xào xạc như lời chào của một người bạn. Ngoài sân, cây bàng đứng yên trong gió nhẹ.\n\n[Đoạn 2 • Bản B, biên tập minh họa]\nBuổi sáng nắng khẽ chạm ô cửa thư viện. Mai mở cuốn sách cũ, nghe tiếng giấy xào xạc như lời chào của một người bạn. Ngoài sân, cây bàng khẽ lay trong gió nhẹ.'};
 const q=(stem,options,answer,topic,level,extra={})=>({id:uid(),v:1,stem,options,answer,explanation:'Thầy cô đối chiếu tư liệu và duyệt lại trước khi dùng.',topic,level,source:{docId:doc.id,location:'Đoạn 1'},check:null,...extra});
 const questions=geo?[
 q('Theo bảng số liệu, khu vực nào có số người sử dụng thư viện cao nhất?',['Khu vực A','Khu vực B','Khu vực C','Ba khu vực bằng nhau'],1,'Đọc biểu đồ',0,{rule:'max',source:{docId:doc.id,location:'Bảng 1'},explanation:'Khu vực B có 240 người, lớn nhất trong ba khu vực.'}),
 q('Số người sử dụng thư viện ở khu vực B nhiều hơn khu vực A bao nhiêu người?',['60 người','80 người','120 người','240 người'],2,'Đọc biểu đồ',2,{rule:'difference',source:{docId:doc.id,location:'Bảng 1'},explanation:'Khu vực B nhiều hơn khu vực A 240 − 120 = 120 người.'}),
 q('Đô thị hóa gắn với sự thay đổi nào sau đây?',['Giảm tỉ lệ dân thành thị','Tăng tỉ lệ dân thành thị','Xóa bỏ giao thông công cộng','Giảm mọi hoạt động dịch vụ'],1,'Đô thị hóa',0),
 q('Theo tư liệu, giải pháp nào góp phần giảm áp lực giao thông đô thị?',['Tăng xe cá nhân','Thu hẹp đường đi bộ','Phát triển giao thông công cộng','Giảm phương tiện công cộng'],2,'Đô thị hóa',1,{source:{docId:doc.id,location:'Đoạn 2'}})
 ]:[
 q('Ngữ liệu lấy bối cảnh ở đâu?',['Thư viện','Bến xe','Lớp học','Sân vận động'],0,'Đọc hiểu',0,{quote:true}),
 q('Cụm từ “như lời chào của một người bạn” dùng biện pháp tu từ nào?',['Hoán dụ','So sánh','Nói quá','Liệt kê'],1,'Tiếng Việt',1,{quote:true}),
 q('Chi tiết nào gợi sự gắn bó của Mai với sách?',['Mai đóng cửa','Mai rời sân','Tiếng giấy như lời chào của bạn','Không có chi tiết nào'],2,'Đọc hiểu',1,{quote:true})];
 const quoteA=geo?'Phát triển giao thông công cộng góp phần giảm áp lực giao thông trong đô thị.':doc.text.split('[Đoạn 1 • Bản A]\n')[1].split('\n\n')[0];
 const quoteB=geo?'Phát triển giao thông công cộng có thể giảm áp lực giao thông đô thị.':doc.text.split('[Đoạn 2 • Bản B, biên tập minh họa]\n')[1];
 const topics=[...new Set(questions.map(x=>x.topic))];
 return {id:uid(),title:geo?'Kiểm tra giữa kì I — Địa lí 10':'Đọc hiểu — Ngữ văn 9',...(geo?{dataTitle:'Bảng 1. Số người sử dụng thư viện',dataHeaders:['Khu vực','Số người']}:{}),subject,grade,minutes:45,school:'TRƯỜNG THPT',department:'',workflowStatus:'draft',instructions:'Chọn một phương án đúng cho mỗi câu hỏi.',sample:true,questions,docs:[doc],data:[{label:'Khu vực A',value:120},{label:'Khu vực B',value:240},{label:'Khu vực C',value:180}],matrix:topics.map(topic=>({topic,targets:LEVELS.map((_,l)=>questions.filter(q=>q.topic===topic&&q.level===l).length)})),matrixConfirmed:false,quote:{text:quoteA,chosen:null,versions:[{id:uid(),label:'Bản A • ngữ liệu gốc minh họa',text:quoteA,docId:doc.id,location:geo?'Đoạn 2':'Đoạn 1 • Bản A'},{id:uid(),label:'Bản B • biên tập minh họa',text:quoteB,docId:geo?null:doc.id,location:geo?'Bản đối chiếu tự soạn (không có trong tư liệu gốc)':'Đoạn 2 • Bản B'}]},appliedPrefs:clone(filterPrefsForExam(prefs,subject,grade)),chat:[{role:'assistant',text:'Thầy cô đang mở ví dụ mẫu. Có thể sửa ngay trên trang đề, chọn một câu để xem căn cứ hoặc thử đổi dữ kiện. AI, rút trích scan và tìm web chưa kết nối.'}],history:[],undo:[],redo:[],revision:1,updated:Date.now()};
}
export function mathSample(prefs=[]){
 const doc={id:uid(),name:'Ôn tập Toán 9 • Nhóm tự soạn',kind:'text',sample:true,text:'TƯ LIỆU TOÁN 9 — VÍ DỤ DO NHÓM TỰ SOẠN\n\n[Mục 1 • Phương trình]\nTrên ℝ, x² = c có hai nghiệm −√c và √c khi c > 0; một nghiệm 0 khi c = 0; vô nghiệm khi c < 0.\nVới a ≠ 0, phương trình ax + b = c có nghiệm x = (c − b)/a.\n\n[Mục 2 • Hàm số]\nGiá trị của hàm số y = ax + b tại x = t được tính bằng at + b.\n\n[Mục 3 • Tam giác vuông]\nBình phương cạnh huyền bằng tổng bình phương hai cạnh góc vuông.\n\n[Mục 4 • Xác suất]\nKhi gieo một xúc xắc cân đối sáu mặt, sáu kết quả là đồng khả năng. Xác suất một biến cố bằng số kết quả thuận lợi chia cho 6.\n\nTài liệu minh họa này không trích từ sách giáo khoa hoặc đề thi có thật.'};
 const q=(stem,options,answer,topic,level,rule,location,explanation)=>({id:uid(),v:1,stem,options,answer,topic,level,rule,source:{docId:doc.id,location},explanation,check:null});
 const questions=[
 q('Trên ℝ, tập nghiệm của phương trình x² = 9 là?',['{−3; 3}','{3}','{−3}','∅'],1,'Phương trình',0,'math-square','Mục 1 • Phương trình','Đáp án B được cố ý lưu thiếu nghiệm âm để thử rà soát. Với x² = 9, tập nghiệm là {−3; 3}.'),
 q('Giải phương trình 2x + 3 = 11 trên ℝ.',['x = 2','x = 3','x = 4','x = 5'],2,'Phương trình',1,'math-linear','Mục 1 • Phương trình','2x = 11 − 3 = 8 nên x = 4.'),
 q('Cho hàm số y = 2x + 1. Khi x = 3, giá trị của y bằng bao nhiêu?',['5','6','7','8'],2,'Hàm số',1,'math-function','Mục 2 • Hàm số','Thay x = 3 vào y = 2x + 1: y = 2 × 3 + 1 = 7.'),
 q('Một tam giác vuông có hai cạnh góc vuông dài 3 cm và 4 cm. Độ dài cạnh huyền là bao nhiêu?',['5 cm','7 cm','12 cm','25 cm'],0,'Hình học',2,'math-pythagoras','Mục 3 • Tam giác vuông','Cạnh huyền có độ dài √(3² + 4²) = 5 cm.'),
 q('Gieo một xúc xắc cân đối sáu mặt một lần. Xác suất xuất hiện mặt có số chấm chẵn là bao nhiêu?',['1/6','1/3','1/2','2/3'],2,'Xác suất',0,null,'Mục 4 • Xác suất','Có ba kết quả thuận lợi {2; 4; 6} trong sáu kết quả đồng khả năng nên xác suất là 3/6 = 1/2. Chưa có bộ giải tự động cho câu này.')];
 const topics=[...new Set(questions.map(q=>q.topic))];
 return {id:uid(),title:'Ôn tập giữa kì — Toán 9',subject:'Toán',grade:'9',minutes:45,school:'TRƯỜNG THCS',department:'',workflowStatus:'draft',instructions:'Chọn một phương án đúng cho mỗi câu hỏi. Các phương trình được xét trên tập số thực ℝ.',sample:true,questions,docs:[doc],data:[],matrix:topics.map(topic=>({topic,targets:LEVELS.map((_,l)=>questions.filter(q=>q.topic===topic&&q.level===l).length)})),matrixConfirmed:false,quote:{text:'',chosen:null,versions:[]},appliedPrefs:clone(filterPrefsForExam(prefs,'Toán','9')),chat:[{role:'assistant',text:'Đây là ví dụ Toán 9 do nhóm tự soạn. Câu 1 cố ý lưu đáp án thiếu nghiệm để thử kiểm tra. Thầy cô có thể sửa x² = 9 thành x² = −9, xem phép kiểm đổi theo nội dung, duyệt đề xuất và hoàn tác. Các phép kiểm hỗ trợ bốn dạng mẫu trong đề; câu xác suất cần giải lại bằng AI hoặc giáo viên. Mở Kết nối AI để xem đường xử lý.'}],history:[],undo:[],redo:[],revision:1,updated:Date.now()};
}
export const usesTable=q=>['max','difference'].includes(q.rule)||q.dataLinked===true;
const mathKey=s=>String(s).replace(/−/g,'-').replace(/\s/g,'').replace(/^x=/,'').replace(/^\{(.+)\}$/,(_,body)=>body.split(';').sort().join(';'));
export function deriveMath(q){
 const stem=q.stem.replace(/−/g,'-').trim();let m,result,explanation;
 if(q.rule==='math-square'&&(m=stem.match(/^Trên ℝ, tập nghiệm của phương trình x²\s*=\s*(-?\d{1,6}) là\?$/u))){const c=Number(m[1]),root=Math.sqrt(c);result=c<0?'∅':c===0?'{0}':Number.isInteger(root)?`{−${root}; ${root}}`:`{−√${c}; √${c}}`;explanation=c<0?`Vì x² ≥ 0 với mọi x ∈ ℝ, x² = ${c} vô nghiệm trên ℝ. Tập nghiệm S = ∅.`:c===0?'x² = 0 ⇔ x = 0. Tập nghiệm S = {0}.':`x² = ${c} ⇔ x = ±√${c}. Tập nghiệm S = ${result}.`;}
 else if(q.rule==='math-linear'&&(m=stem.match(/^Giải phương trình (-?\d{1,5})x\s*([+-])\s*(\d{1,5})\s*=\s*(-?\d{1,5}) trên ℝ\.$/u))){const a=Number(m[1]),b=Number(m[3])*(m[2]==='-'?-1:1),c=Number(m[4]);if(a===0)return null;const value=(c-b)/a;if(!Number.isInteger(value))return null;result=`x = ${value}`;explanation=`${a}x = ${c} − (${b}) = ${c-b}, nên x = ${value}.`;}
 else if(q.rule==='math-function'&&(m=stem.match(/^Cho hàm số y = (-?\d{1,5})x\s*([+-])\s*(\d{1,5})\. Khi x = (-?\d{1,5}), giá trị của y bằng bao nhiêu\?$/u))){const a=Number(m[1]),b=Number(m[3])*(m[2]==='-'?-1:1),x=Number(m[4]);result=String(a*x+b);explanation=`Thay x = ${x}: y = ${a} × (${x}) + (${b}) = ${result}.`;}
 else if(q.rule==='math-pythagoras'&&(m=stem.match(/^Một tam giác vuông có hai cạnh góc vuông dài (\d{1,5}) cm và (\d{1,5}) cm\. Độ dài cạnh huyền là bao nhiêu\?$/u))){const a=Number(m[1]),b=Number(m[2]),c=Math.sqrt(a*a+b*b);if(a<=0||b<=0||!Number.isInteger(c))return null;result=`${c} cm`;explanation=`Theo định lí Pythagore: cạnh huyền = √(${a}² + ${b}²) = ${c} cm.`;}
 else return null;
 const matches=q.options.map((o,i)=>mathKey(o)===mathKey(result)?i:-1).filter(i=>i>=0);
 return {answer:matches.length===1?matches[0]:null,result,replacement:result,explanation,error:matches.length===1?null:'Phương án chưa chứa duy nhất một kết quả đúng.'};
}
export function blank(subject,prefs=[],profile=null,grade=null){
 const e=sample(subject,prefs);
 e.title='Đề thi mới';
 e.instructions='Đọc kỹ và làm theo yêu cầu của từng câu.';
 if(grade||profile?.grade)e.grade=String(grade||profile.grade);
 const level=Number(e.grade);
 e.school=profile?.school||(level>=10?'TRƯỜNG THPT':level>=6?'TRƯỜNG THCS':level>=1?'TRƯỜNG TIỂU HỌC':'');
 e.department=profile?.department||'';
 if(profile?.teacherTeam)e.teacherTeam=String(profile.teacherTeam);
 if(profile?.academicYear)e.academicYear=String(profile.academicYear);
 if(profile?.examPeriod)e.examPeriod=String(profile.examPeriod);
 if(profile?.layout&&typeof profile.layout==='object')e.layout=clone(profile.layout);
 if(profile?.defaultExamPreset&&profile.defaultExamPreset!=='classic'){
  e.layout={...(e.layout||{}),examPreset:e.layout?.examPreset||profile.defaultExamPreset};
  if(e.layout.showAdminHeaderOnWeb===undefined)e.layout.showAdminHeaderOnWeb=true;
 }
 if(Number.isInteger(level)&&level>=1&&level<=12){
  const preset=profile?.defaultExamPreset||profile?.layout?.examPreset||(level<=5?'primary_tt27':level<=9?'school_periodic':'bgd_thpt_2025');
  e.layout=applyExamPresetDefaults(e.layout,preset);
  const schoolLabel=level<=5?'TRƯỜNG TIỂU HỌC':level<=9?'TRƯỜNG THCS':'TRƯỜNG THPT';
  if(!profile?.school||/^TRƯỜNG (THPT|THCS|TIỂU HỌC)$/iu.test(String(profile.school).trim()))e.school=schoolLabel;
 }
 e.workflowStatus='draft';
 e.appliedPrefs=clone(filterPrefsForExam(prefs,subject,e.grade));
 e.sample=false;
 delete e.dataTitle;
 delete e.dataHeaders;
 e.questions=[];
 e.docs=[];
 e.matrix=[{topic:'Chủ đề mới',targets:[2,1,1]}];
 e.quote={text:'',chosen:null,versions:[]};
 e.chat=[{role:'assistant',text:'Đề mới đã áp dụng các yêu cầu thầy cô xác nhận. Thầy cô có thể thêm câu thủ công, nhập tư liệu hoặc mở bộ ví dụ. Sinh câu từ tài liệu cần kết nối AI.'}];
 return e;
}
export function snapshot(e){const {history,undo,redo,...content}=e;return clone(content);}
export function commit(e,label,fn){const before=snapshot(e);const revision=Math.max(Number(e.revision)||1,...(e.history||[]).map(x=>Number(x?.revision)||0))+1;fn(e);e.undo.push({label,state:before});if(e.undo.length>60)e.undo.shift();e.redo=[];e.revision=revision;e.updated=Date.now();e.history.push({id:uid(),label,at:e.updated,revision:e.revision,state:snapshot(e)});if(e.history.length>100)e.history.shift();return e;}
function restoreContentSnapshot(e,stateSnap){
 const next=clone(stateSnap);
 for(const k of Object.keys(e)){
  if(k!=='history'&&k!=='undo'&&k!=='redo'&&!(k in next))delete e[k];
 }
 Object.assign(e,next);
}
export function undo(e){if(!e.undo.length)return false;const previous=e.undo.pop();e.redo.push({label:previous.label,state:snapshot(e)});const {history,undo,redo}=e;restoreContentSnapshot(e,previous.state);Object.assign(e,{history,undo,redo});e.revision=Math.max(...history.map(x=>Number(x?.revision)||0),Number(e.revision)||1)+1;e.history.push({id:uid(),label:'Hoàn tác: '+previous.label,at:Date.now(),revision:e.revision,state:snapshot(e)});return true;}
export function redo(e){if(!e.redo.length)return false;const next=e.redo.pop();e.undo.push({label:next.label,state:snapshot(e)});const {history,undo,redo}=e;restoreContentSnapshot(e,next.state);Object.assign(e,{history,undo,redo});e.revision=Math.max(...history.map(x=>Number(x?.revision)||0),Number(e.revision)||1)+1;e.history.push({id:uid(),label:'Làm lại: '+next.label,at:Date.now(),revision:e.revision,state:snapshot(e)});return true;}
let activeTypingTouchedIds=null;
export function touch(q){
 if(!q)return;
 const idKey=q.id||q;
 if(!activeTypingTouchedIds||!activeTypingTouchedIds.has(idKey)){
  q.v++;
  if(activeTypingTouchedIds)activeTypingTouchedIds.add(idKey);
 }
 q.check=null;
 q.approval=null;
 if('approvalStatus' in q)q.approvalStatus='draft';
}
export function isApproved(q){if(!q||q.v==null)return false;return Boolean((q.approval?.version===q.v&&q.approval.status==='approved')||(q.check?.version===q.v&&q.check.status==='approved'));}
export function isApprovedForExam(q,exam){if(!q)return false;if(isApproved(q))return true;if(q.v!=null&&Number.isInteger(q.approval?.version)&&q.approval.version!==q.v)return false;const qStatus=String(q.approvalStatus||'').trim().toLowerCase();if(qStatus==='approved')return true;if(qStatus==='rejected')return false;if(qStatus!=='draft'&&q.approved===true)return true;const wf=String(exam?.workflowStatus||'').trim().toLowerCase(),app=String(exam?.approvalStatus||'').trim().toLowerCase(),draft=String(exam?.draftStatus||'').trim().toLowerCase();return wf==='approved'||wf==='printed'||app==='approved'||draft==='approved'||draft==='finalized';}
export function approveQuestion(q,at=Date.now()){if(q.answerReview?.version===q.v){q.answerReview.status='reviewed';q.answerReview.reviewedAt=at;}q.approval={version:q.v,status:'approved',at,method:'Giáo viên duyệt thủ công'};}
export function recordCheck(q,result){if(q?.check&&q.v!=null&&q.check.version===q.v&&q.check.status==='approved'&&!q.approval)approveQuestion(q,q.check.at);q.check=result;return result;}
export function derive(e,q){if(q.rule?.startsWith('math-'))return deriveMath(q);if(q.rule==='max'){const max=Math.max(...e.data.map(x=>x.value));const matches=e.data.map((x,i)=>x.value===max?i:-1).filter(i=>i>=0);if(matches.length!==1)return {error:'Có nhiều khu vực cùng giá trị lớn nhất. Cần sửa phương án để có đáp án duy nhất.'};const label=e.data[matches[0]].label;const opts=q.options.map((o,i)=>o.trim().toLocaleLowerCase()===label.toLocaleLowerCase()?i:-1).filter(i=>i>=0);return {answer:opts.length===1?opts[0]:null,explanation:`${label} có ${max} người, lớn nhất trong bảng.`,error:opts.length!==1?'Không có duy nhất phương án đúng với tên khu vực lớn nhất.':null};}if(q.rule==='difference'){const a=e.data[0],b=e.data[1];if(!a||!b)return {error:'Bảng thiếu dữ kiện của hai khu vực cần so sánh.'};const result=b.value-a.value;if(result<=0)return {error:'Khu vực B không nhiều hơn khu vực A. Sửa tiền đề trong thân câu trước khi duyệt.'};const matches=q.options.map((x,i)=>/^\s*-?\d+\s*(người)?\s*$/iu.test(x)&&Number(x.replace(/[^\d-]/g,''))===result?i:-1).filter(i=>i>=0);return {answer:matches.length===1?matches[0]:null,result,explanation:`${e.data[1].value} − ${e.data[0].value} = ${result} người.`,error:matches.length!==1?'Phương án chưa chứa duy nhất một kết quả đúng.':null};}return null;}
function richDocHasImage(node){if(!node||typeof node!=='object')return false;if(node.type==='image')return true;return Array.isArray(node.content)&&node.content.some(richDocHasImage);}
function richDocImageSignature(node){if(!node||typeof node!=='object')return '';if(node.type==='image')return String(node.attrs?.id||node.attrs?.src||'img');return Array.isArray(node.content)?node.content.map(richDocImageSignature).filter(Boolean).join('|'):'';}
export function check(e,q){const doc=e.docs.find(d=>d.id===q.source?.docId);const d=derive(e,q);const qType=q.type||'mcq';const opts=Array.isArray(q.options)?q.options:[];const optDocs=Array.isArray(q.optionDocs)?q.optionDocs:[];const optHasBody=(x,i)=>Boolean(String(x??'').trim()||richDocHasImage(optDocs[i]));const optDedupKey=(x,i)=>{const t=String(x??'').trim().toLocaleLowerCase();const imgSig=richDocImageSignature(optDocs[i]);return imgSig?`${t}#img:${imgSig}`:t;};const problems=[];if(qType!=='essay'&&q.answerKnown===false)problems.push('Chưa nhập hoặc xác nhận đáp án sau khi rút trích.');if(qType==='truefalse'&&(opts.length!==4||opts.some((x,i)=>!optHasBody(x,i))))problems.push('Cần đủ bốn phương án có nội dung.');else if(qType==='mcq'&&(opts.length<2||opts.length>6||opts.some((x,i)=>!optHasBody(x,i))))problems.push('Cần 2–6 phương án có nội dung.');if(!['essay','short'].includes(qType)&&new Set(opts.map((s,i)=>optDedupKey(s,i))).size!==opts.length)problems.push('Có phương án trùng nhau.');if(qType==='essay'&&q.rubric?.length&&Math.abs(q.rubric.reduce((n,r)=>n+Number(r.points),0)-Number(q.points))>0.001)problems.push('Tổng thang điểm chưa bằng điểm của bài.');if(!doc)problems.push('Chưa gắn tài liệu nguồn.');if(!q.stem.trim()&&!richDocHasImage(q.richDoc)&&!(Array.isArray(q.images)&&q.images.length))problems.push('Câu hỏi còn trống.');for(const pref of e.appliedPrefs||[]){if(isConfirmedPreference(pref)&&pref.kind==='short'){const words=q.stem.trim().split(/\s+/u).filter(Boolean).length;if(words>(pref.maxWords||30))problems.push(`Thân câu có ${words} từ, vượt ${pref.maxWords||30} từ theo yêu cầu thầy cô đã xác nhận.`);}}if(q.answerReview?.version===q.v&&q.answerReview.status==='pending')problems.push('Đáp án vừa thay đổi; cần đối chiếu lại lời giải trước khi duyệt.');if(d?.error)problems.push(d.error);if(d&&d.answer!==null&&d.answer!==undefined&&d.answer!==q.answer){const savedLabel=Number.isInteger(q.answer)&&q.answer>=0?String.fromCharCode(65+q.answer):'chưa xác nhận';problems.push(`Bất đồng: đáp án lưu ${savedLabel}, phép tính cho ${String.fromCharCode(65+d.answer)}.`);}recordCheck(q,{version:q.v,status:problems.length?'review':d?'consistent':'unverified',problems,evidence:d?.explanation||'Đã kiểm tra cấu trúc và liên kết nguồn. Chưa giải lại nội dung bằng AI.',at:Date.now(),method:d?(q.rule?.startsWith('math-')?'Phép tính theo dạng toán hỗ trợ, không đọc đáp án lưu để giải':'Phép tính từ bảng dữ kiện, không đọc đáp án lưu để giải'):'Rà soát cấu trúc tại máy'});return q.check;}
export function planDataUpdate(exam,values){
 if(values.length!==exam.data.length||values.some(value=>!Number.isSafeInteger(value)||value<0||value>1e6)){
  throw Error('Dữ kiện cần là số nguyên từ 0 đến 1.000.000 trong mỗi ô.');
 }
 if(values.every((value,index)=>value===exam.data[index].value))return null;
 const data=exam.data.map((row,index)=>({...row,value:values[index]}));
 const view={...exam,data};
 const questions=exam.questions.map(question=>{
  if(!usesTable(question))return question;
  const revised=clone(question);
  touch(revised);
  check(view,revised);
  return revised;
 });
 return {data,questions};
}
export function updateData(exam,index,value){
 const values=exam.data.map(row=>row.value);
 if(!Number.isInteger(index)||index<0||index>=values.length)throw Error('Không tìm thấy ô dữ kiện.');
 values[index]=value;
 const update=planDataUpdate(exam,values);
 if(update)Object.assign(exam,update);
}
const SPLIT_POINT_SUFFIX_RE=/\s*\((?:[\d.,]+\s*đ|chưa có điểm)(?:\s*·\s*#\d+)?\)$/iu;
const normMatrixStr=s=>String(s??'').trim().toLocaleLowerCase('vi-VN');
const rowBaseTopicKey=row=>{
 const topic=String(row?.topic??'').trim();
 const base=topic.replace(SPLIT_POINT_SUFFIX_RE,'').trim()||topic;
 return normMatrixStr(base)+'|'+(row?.type||'')+'|'+normMatrixStr(row?.choiceGroup||'');
};
const cellTargetP100=(row,level)=>{
 if(Array.isArray(row?.pointsByLevelQ4)&&row.pointsByLevelQ4[level]!=null)return Math.round(Number(row.pointsByLevelQ4[level])*25);
 if(Array.isArray(row?.pointsByLevel)&&row.pointsByLevel[level]!=null)return Math.round(Number(row.pointsByLevel[level])*100);
 if(row?.pointsQ4!=null)return Math.round(Number(row.pointsQ4)*25);
 if(row?.points!=null&&row.points!=='')return Math.round(Number(row.points)*100);
 return null;
};
const questionPointsP100=q=>{
 if(q?.points!=null&&q.points!==''&&Number.isFinite(Number(q.points)))return Math.round(Number(q.points)*100);
 if(q?.pointsQ4!=null&&Number.isFinite(Number(q.pointsQ4)))return Math.round(Number(q.pointsQ4)*25);
 return null;
};
const rowTopicMatchesQuestion=(rowTopic,qTopic)=>{
 const rt=String(rowTopic??'').trim(),qt=String(qTopic??'').trim();
 if(rt===qt)return true;
 return Boolean(qt&&rt.startsWith(qt+' (')&&SPLIT_POINT_SUFFIX_RE.test(rt));
};
export function matrix(e){
 const rows=Array.isArray(e?.matrix)?e.matrix:[];
 const questions=Array.isArray(e?.questions)?e.questions:[];
 const byKey=new Map();
 for(const row of rows){
  const k=rowBaseTopicKey(row);
  if(!byKey.has(k))byKey.set(k,[]);
  byKey.get(k).push(row);
 }
 return rows.map(row=>{
  const baseKey=rowBaseTopicKey(row);
  const siblings=byKey.get(baseKey)||[row];
  const rowGrp=normMatrixStr(row?.choiceGroup||'');
  const isSplitTopic=SPLIT_POINT_SUFFIX_RE.test(String(row?.topic||'').trim());
  const filterByPoints=siblings.length>1||isSplitTopic;
  return {
   ...row,
   cells:LEVELS.map((_,l)=>{
    const expectedP100=cellTargetP100(row,l);
    const siblingFixedP100s=new Set();
    if(filterByPoints&&expectedP100==null){
     for(const sib of siblings){
      const sp=cellTargetP100(sib,l);
      if(sp!=null)siblingFixedP100s.add(sp);
     }
    }
    const actual=questions.filter(q=>{
     if(!rowTopicMatchesQuestion(row?.topic,q?.topic))return false;
     if(q?.level!==l)return false;
     if(row?.type&&q?.type!==row.type)return false;
     if(normMatrixStr(q?.choiceGroup||q?.track||'')!==rowGrp)return false;
     if(filterByPoints){
      const qP100=questionPointsP100(q);
      if(expectedP100!=null)return qP100===expectedP100;
      if(/\((?:chưa có điểm)(?:\s*·\s*#\d+)?\)$/iu.test(String(row?.topic||'').trim()))return qP100==null;
      if(qP100!=null&&siblingFixedP100s.has(qP100))return false;
     }
     return true;
    }).length;
    return {actual,target:row.targets[l]||0};
   }),
  };
 });
}
const fieldHTML=(text,doc)=>{
 if(doc&&documentPlain(doc)===text)return renderRichDocument(doc);
 const normalized=mathParts(text).map(p=>p.latex?(p.display?'$$':'$')+canonicalMathLatex(p.latex)+(p.display?'$$':'$'):p.text).join('');
 return richTextHTML(normalized,{normalize:false});
};
export function exportHTML(e,teacher=false){const headerSchool=teacher?String(e.school||''):String(e.school||'').replace(/\s*[•·-]\s*BẢN\s*DEMO\b/iu,'').trim().replace(/^TRƯỜNG\s*HỌC$/iu,'');const l=e.layout||{};const pageSize=['A4','A5','Letter','Legal'].includes(l.paperSize)?l.paperSize:'A4';const orient=l.orientation==='landscape'?' landscape':'';const hasCustomMargin=['marginTop','marginRight','marginBottom','marginLeft'].some(k=>Number.isFinite(Number(l[k]))&&Number(l[k])>0);const pageMargin=hasCustomMargin?`${Number(l.marginTop)||18}mm ${Number(l.marginRight)||18}mm ${Number(l.marginBottom)||18}mm ${Number(l.marginLeft)||18}mm`:'20mm 18mm 20mm 28mm';const pageBg=/^#[0-9a-f]{6}$/i.test(l.pageColor||'')?l.pageColor:'';const fontFam=String(l.font||'Times New Roman').replace(/["<>\\]/g,'').trim()||'Times New Roman';const fontPt=Number(l.fontSize)>=10&&Number(l.fontSize)<=22?Number(l.fontSize):13.5;const lh=Number(l.lineHeight)>=1&&Number(l.lineHeight)<=3?Number(l.lineHeight):1.55;const optCols=Number(l.mcqColumns)===1?'1fr':'1fr 1fr';return `<!doctype html><html lang="vi"><meta charset="utf-8"><title>${esc(e.title)}${teacher?' — Giáo viên':''}</title><link rel="stylesheet" href="${esc(new URL('./assets/katex/katex.min.css',import.meta.url).href)}"><style>@page{size:${pageSize}${orient};margin:${pageMargin}}body{max-width:780px;margin:28px auto;${pageBg?'background:'+pageBg+';':''}font:${fontPt}pt/${lh} "${fontFam}",Times,serif;color:#111}h1{text-align:center;font-size:16pt;text-transform:uppercase;margin:6px 0}header{text-align:center;margin-bottom:18px}section{break-inside:avoid;margin:18px 0}table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:6px 8px}.options{display:grid;grid-template-columns:${optCols};gap:6px 14px;margin-top:6px}aside{background:#f5f8fc;border-left:3px solid #0f4c81;padding:10px 12px;margin-top:8px}.solution-steps{margin:6px 0 8px 20px;padding:0}.solution-steps li{margin:2px 0}svg{max-width:100%}@media print{body{margin:0;max-width:none}button{display:none}}.chart{display:flex;align-items:end;height:140px;gap:20px;margin:10px 0 50px}.bar{background:#0f4c81;text-align:center;width:100px;position:relative}.bar span{position:absolute;top:100%;left:0;width:100%;font-size:12px}footer{text-align:center;margin-top:24px;font-weight:700}</style><body><header>${esc(headerSchool)}<h1>${esc(e.title)}</h1><p>Môn ${esc(e.subject)} · Lớp ${esc(e.grade)} · ${esc(e.minutes)} phút</p><p>${teacher?'BẢN GIÁO VIÊN • ĐÁP ÁN VÀ GIẢI THÍCH':'Họ và tên: ........................................ Lớp: ............'}</p></header><p>${fieldHTML(e.instructions)}</p>${teacher&&e.appliedPrefs.length?'<p>Yêu cầu áp dụng: '+e.appliedPrefs.map(p=>esc(p.text)).join(' · ')+'</p>':''}${(e.subject==='Ngữ văn'||e.quote.chosen)&&e.quote.text?`<aside><p>${esc(e.quote.text).replace(/\n/g,'<br>')}</p>${teacher?`<small>${e.quote.chosen?'Ngữ liệu đã được giáo viên chọn':'Ngữ liệu chưa duyệt'}${e.sample?' • Ngữ liệu tự soạn minh họa':''}</small>`:''}</aside>`:''}${e.questions.some(usesTable)?`<p><b>${esc(linkedDataLabels(e).title)}</b></p><table><tr>${e.data.map(d=>`<th>${esc(d.label)}</th>`).join('')}</tr><tr>${e.data.map(d=>`<td>${d.value}</td>`).join('')}</tr></table><div class="chart">${e.data.map(d=>`<div class="bar" style="height:${d.value/Math.max(...e.data.map(x=>x.value),1)*130}px"><span>${esc(d.label)}<br>${d.value}</span></div>`).join('')}</div>`:''}${e.questions.map((q,i)=>`<section${q.pageBreak&&i>0?' style="break-before:page"':''}><b>${q.type==='essay'?'Bài':'Câu'} ${i+1}${q.points?' ('+q.points+' điểm)':''}.</b> ${fieldHTML(q.stem,q.richDoc)}<div class="options">${(q.options ?? []).map((o,j)=>{const prefix=q.type==='truefalse'?(statementIndexLabel(o,j)?statementIndexLabel(o,j)+' ':''):`${String.fromCharCode(65+j)}. `;return `<div>${prefix}${fieldHTML(o,q.optionDocs?.[j])}</div>`;}).join('')}</div>${teacher&&!e.fullExam?`<aside><b>${q.type==='essay'?'Hướng dẫn giải':q.answerKnown===false?'Chưa nhập đáp án':q.type==='short'?'Đáp án lưu: '+esc(q.answerText||q.answer||''):q.type==='truefalse'?'Đáp án lưu: '+((q.truthValues||[]).map((v,j)=>`${j+1}. ${v===true?'Đúng':v===false?'Sai':'?'}`).join(' · ')):'Đáp án lưu: '+((()=>{const src=Array.isArray(q.answers)&&q.answers.length?q.answers:(Array.isArray(q.correctAnswers)&&q.correctAnswers.length?q.correctAnswers:(Array.isArray(q.answer)&&q.answer.length?q.answer:null));if(src){const lbls=src.map(x=>Number.isInteger(x)?String.fromCharCode(65+x):String(x||'').trim().toUpperCase()).filter(Boolean);if(lbls.length)return lbls.join(', ');}return Number.isInteger(q.answer)&&q.answer>=0?String.fromCharCode(65+q.answer):(typeof q.answer==='string'&&q.answer.trim()?q.answer.trim():'Chưa nhập');})())}</b><p>${fieldHTML(q.explanation,q.explanationDoc)}</p>${Array.isArray(q.solutionSteps)&&q.solutionSteps.length?`<div><b>Giải từng bước:</b><ol class="solution-steps">${q.solutionSteps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol></div>`:''}${q.type==='essay'&&q.rubric?.length?`<table><tr><th>Nội dung</th><th>Điểm</th></tr>${q.rubric.map(r=>`<tr><td>${fieldHTML(r.text,r.richDoc)}</td><td>${r.points}</td></tr>`).join('')}</table>`:''}<small>${esc((()=>{const examApproved=['approved','printed'].includes(e.workflowStatus)||e.approvalStatus==='approved';const staleApp=q.approval?.version!=null&&q.approval.version!==q.v;if(isApproved(q)||(!staleApp&&(q.approvalStatus==='approved'||(examApproved&&q.approvalStatus!=='rejected'))))return 'Giáo viên đã duyệt';return q.check?.version===q.v?(q.check.problems.join(' ')||q.check.evidence):'Chưa kiểm tra bản hiện tại';})())} · Câu v${q.v}</small><p>Nguồn: ${esc(e.docs.find(d=>d.id===q.source?.docId)?.name||'Chưa có')}${q.source?.page?' · Trang '+q.source.page:''} · ${esc(q.source?.location||'')}</p></aside>`:''}</section>`).join('')}${teacher&&e.fullExam?`<section style="break-before:page"><h1>HƯỚNG DẪN CHẤM VÀ BIỂU ĐIỂM</h1><h2>A. HƯỚNG DẪN CHUNG</h2><p>${esc(e.markingGuidance||'Học sinh có cách giải khác đúng được điểm tương ứng. Chấm theo từng bước, đơn vị điểm 0,25.')}</p><h2>B. ĐÁP ÁN VÀ THANG ĐIỂM</h2><table><tr><th>Bài</th><th>Nội dung / lời giải</th><th>Điểm</th></tr>${e.questions.map((q,i)=>`<tr><td>Bài ${i+1} (${q.points} điểm)</td><td>${fieldHTML(q.explanation,q.explanationDoc)}${Array.isArray(q.solutionSteps)&&q.solutionSteps.length?`<ol class="solution-steps">${q.solutionSteps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>`:''}</td><td></td></tr>${(q.rubric||[]).map(r=>`<tr><td></td><td>${fieldHTML(r.text,r.richDoc)}</td><td>${r.points}</td></tr>`).join('')}`).join('')}</table></section>`:''}<footer>——— HẾT ———${teacher&&e.sample?' · Đề mẫu dùng để trải nghiệm':''}</footer><button onclick="window.print()">In / Lưu PDF</button></body></html>`;}

const typingGroups=new WeakMap();
export function commitTyping(e,label,fn,key,{historyState}={}){
 const previous=typingGroups.get(e),now=Date.now();
 const isCoalesce=Boolean(previous?.key===key&&now-previous.at<2500&&previous.revision===e.revision&&e.undo.length);
 const touchedIds=isCoalesce&&previous.touchedIds instanceof Set?previous.touchedIds:new Set();
 const run=()=>{
  activeTypingTouchedIds=touchedIds;
  try{fn(e);}
  finally{activeTypingTouchedIds=null;}
 };
 if(isCoalesce){
  run();
  e.revision++;
  e.updated=now;
  e.redo=[];
  const history=e.history.at(-1);
  if(history){history.revision=e.revision;history.at=now;if(historyState!==undefined)history.state=historyState;}
  typingGroups.set(e,{key,at:now,revision:e.revision,touchedIds});
  return e;
 }
 commit(e,label,run);
 if(historyState!==undefined&&e.history.length)e.history.at(-1).state=historyState;
 typingGroups.set(e,{key,at:now,revision:e.revision,touchedIds});
 return e;
}

const VALIDATION_FIELD_LABELS={
 questions:'câu hỏi',question:'câu hỏi',title:'tiêu đề',stem:'đề bài',
 answer:'đáp án',answerText:'đáp án',answer_text:'đáp án',truthValues:'đáp án đúng/sai',truth_values:'đáp án đúng/sai',
 options:'phương án',explanation:'lời giải',rubric:'biểu điểm',
 docs:'tài liệu nguồn',source:'tài liệu nguồn',sources:'tài liệu nguồn',
 matrix:'ma trận đề',topic:'chủ đề',points:'điểm',minutes:'thời gian làm bài',
 subject:'môn học',grade:'khối lớp',level:'mức nhận thức',
 instructions:'hướng dẫn làm bài',email:'email',name:'tên',exam:'đề thi',
};

function formatValidationLoc(loc){
 if(!Array.isArray(loc))return '';
 const parts=loc.filter(p=>p!=='body'&&p!=='query'&&p!=='path'&&p!=='payload');
 if(!parts.length)return '';
 if(parts.length===2&&parts[0]==='exam'&&parts[1]==='title')return 'exam.title';
 const out=[];
 for(let i=0;i<parts.length;i++){
  const seg=String(parts[i]??'').trim();
  if(!seg)continue;
  if(/^\d+$/.test(seg)){
   const idx=Number(seg)+1;
   if(out.length)out[out.length-1]=`${out[out.length-1]} ${idx}`;
   else out.push(`mục ${idx}`);
   continue;
  }
  out.push(VALIDATION_FIELD_LABELS[seg]||seg.replace(/_/g,' '));
 }
 return out.join(' · ');
}

function translateValidationMsg(rawMsg){
 const text=String(rawMsg||'').trim();
 if(!text)return '';
 if(text==='Field required')return 'Thiếu thông tin bắt buộc';
 if(/Input should be a valid string/i.test(text))return 'Cần nhập nội dung dạng chữ';
 if(/Input should be a valid integer|Input should be a valid number/i.test(text))return 'Cần nhập số hợp lệ';
 if(/Input should be a valid boolean/i.test(text))return 'Giá trị đúng/sai chưa hợp lệ';
 if(/Input should be a valid list/i.test(text))return 'Danh sách dữ liệu chưa đúng định dạng';
 let m=text.match(/String should have at least (\d+)/i);
 if(m)return `Nội dung cần ít nhất ${m[1]} ký tự`;
 m=text.match(/String should have at most (\d+)/i);
 if(m)return `Nội dung vượt quá ${m[1]} ký tự`;
 m=text.match(/List should have at least (\d+)/i);
 if(m)return `Cần ít nhất ${m[1]} mục`;
 m=text.match(/Greater than or equal to ([\d.]+)/i);
 if(m)return `Giá trị tối thiểu là ${m[1]}`;
 m=text.match(/Less than or equal to ([\d.]+)/i);
 if(m)return `Giá trị tối đa là ${m[1]}`;
 return text.replace(/^Value error,\s*/i,'').trim();
}

export function translateKatexError(raw){
 const s=String(raw||'').trim();
 if(!s)return 'Công thức toán chưa đúng cú pháp.';
 const clean=s.replace(/^KaTeX parse error:\s*/i,'').trim();
 const undefMatch=clean.match(/Undefined control sequence(?:\s*:\s*([^\s,;]+))?/i);
 if(undefMatch){
  const cmd=undefMatch[1]?` (${undefMatch[1]})`:'';
  return `Lệnh hoặc ký hiệu công thức chưa được hỗ trợ${cmd}.`;
 }
 if(/Extra close brace/i.test(clean)){
  return 'Thừa dấu ngoặc nhọn đóng "}" trong công thức.';
 }
 const expectedMatch=clean.match(/Expected '([^']+)'(?:,\s*got '([^']+)')?/i);
 if(expectedMatch){
  const tok=expectedMatch[1];
  const got=expectedMatch[2];
  if(tok==='}')return 'Thiếu dấu ngoặc nhọn đóng "}" trong công thức.';
  if(tok===')')return 'Thiếu dấu ngoặc đơn đóng ")" trong công thức.';
  if(tok===']')return 'Thiếu dấu ngoặc vuông đóng "]" trong công thức.';
  if(tok==='EOF'||got==='EOF')return `Công thức còn thiếu dấu "${tok}" ở cuối biểu thức.`;
  return `Thiếu dấu "${tok}" trong công thức.`;
 }
 if(/Double superscript/i.test(clean))return 'Có hai dấu mũ (^) liên tiếp, hãy gộp bằng cặp ngoặc { ... }.';
 if(/Double subscript/i.test(clean))return 'Có hai dấu chỉ số dưới (_) liên tiếp, hãy gộp bằng cặp ngoặc { ... }.';
 if(/Missing '\\?right'|Extra '\\?right'|Extra '\\?left'/i.test(clean))return 'Thiếu hoặc lệch cặp ngoặc \\left ... \\right trong công thức.';
 if(/Can't use function/i.test(clean))return 'Ký hiệu hoặc lệnh đặt sai vị trí trong công thức.';
 if(/ParseError|parse error|got 'EOF'/i.test(clean))return 'Công thức toán chưa hợp lệ, thầy cô kiểm tra lại các cặp ngoặc và lệnh.';
 return clean;
}

export function extractApiErrorMessage(payload,fallback='Tác vụ chưa thực hiện được.'){
 if(!payload)return fallback;
 if(typeof payload==='string'){
  const trimmed=payload.trim();
  if(!trimmed)return fallback;
  if(trimmed.startsWith('{')||trimmed.startsWith('[')){
   try{
    const parsed=JSON.parse(trimmed);
    const extracted=extractApiErrorMessage(parsed,'');
    if(extracted)return extracted;
   }catch{}
  }
  return trimmed;
 }
 if(Array.isArray(payload)){
  const parts=payload.map(item=>extractApiErrorMessage(item,'')).filter(Boolean);
  return parts.length?parts.join('; '):fallback;
 }
 if(typeof payload==='object'){
  if(typeof payload.error==='string'&&payload.error.trim())return payload.error.trim();
  if(payload.error&&typeof payload.error==='object'){
   const nested=extractApiErrorMessage(payload.error,'');
   if(nested)return nested;
  }
  if(payload.detail!==undefined){
   if(typeof payload.detail==='string'&&payload.detail.trim())return payload.detail.trim();
   if(typeof payload.detail?.message==='string'&&payload.detail.message.trim())return payload.detail.message.trim();
   if(Array.isArray(payload.detail)){
    const fieldMsgs=payload.detail.map(item=>{
     if(typeof item==='string')return item.trim();
     const rawMsg=String(item?.msg||item?.message||'').trim();
     const msg=translateValidationMsg(rawMsg);
     const loc=formatValidationLoc(item?.loc);
     return msg?(loc?`${loc}: ${msg}`:msg):'';
    }).filter(Boolean);
    if(fieldMsgs.length)return fieldMsgs.join('; ');
   }
   if(payload.detail&&typeof payload.detail==='object'){
    const nested=extractApiErrorMessage(payload.detail,'');
    if(nested)return nested;
   }
  }
  if(typeof payload.message==='string'&&payload.message.trim())return payload.message.trim();
 }
 return fallback;
}

export function formatTeacherError(err,fallback='Mình chưa hoàn tất được tác vụ. Thầy cô thử lại nhé.'){
 const raw=typeof err==='string'?err:extractApiErrorMessage(err,err?.message||'');
 const text=String(raw||'').trim();
 if(!text)return fallback;
 if(/KaTeX|Undefined control sequence|Extra close brace|Double superscript|Double subscript|Expected '[^']+'/i.test(text)){
  return translateKatexError(text);
 }
 if(/Failed to fetch|NetworkError|ECONN|Load failed|network/i.test(text)){
  return 'Chưa kết nối được tới máy chủ. Nội dung của thầy cô vẫn được giữ; hãy thử lại sau.';
 }
 if(/timeout|timed out|AbortError/i.test(text)){
  return 'Hệ thống phản hồi chậm, thầy cô vui lòng thử lại.';
 }
 if(/Unexpected token|is not valid JSON|JSON\.parse|TypeError|ReferenceError|SyntaxError|invalid_/i.test(text)){
  return fallback;
 }
 return text;
}

export function resolveIndependentVerdict(ic){
 if(!ic||typeof ic!=='object')return null;
 const rawVerdict=typeof ic.verdict==='string'?ic.verdict.trim().toLowerCase():'';
 if(rawVerdict==='matched'||rawVerdict==='mismatch'||rawVerdict==='inconclusive')return rawVerdict;
 if(ic.uncertain===true)return 'inconclusive';
 if(ic.matched===true)return 'matched';
 if(ic.matched===false)return 'mismatch';
 return 'inconclusive';
}

export function inferModelFamily(provider='',model='',explicitFamily=''){
 const explicit=String(explicitFamily||'').trim().toLowerCase();
 if(explicit)return explicit;
 const p=String(provider||'').trim().toLowerCase();
 const m=String(model||'').trim().toLowerCase();
 const combined=`${p} ${m}`;
 if(combined.includes('deepseek'))return 'deepseek';
 if(combined.includes('gemini'))return 'gemini';
 if(combined.includes('claude')||combined.includes('anthropic'))return 'anthropic';
 if(combined.includes('gpt')||/(?:^|[^a-z])o[134](?:-|$)/.test(m)||p.includes('openai'))return 'openai';
 if(combined.includes('qwen'))return 'qwen';
 if(combined.includes('llama'))return 'llama';
 if(combined.includes('mistral'))return 'mistral';
 if(combined.includes('gemma'))return 'gemma';
 if(p&&p!=='managed'&&p!=='custom')return p.split(':')[0];
 if(m)return m.split(/[-/:]/)[0];
 return '';
}

export function formatQuestionAnswerText(ans,qType='mcq'){
 if(ans===null||ans===undefined||ans==='')return '';
 if(Array.isArray(ans))return ans.map((v,i)=>`${String.fromCharCode(97+i)}) ${v===true?'Đúng':v===false?'Sai':'?'}`).join(', ');
 if(qType==='mcq'&&Number.isInteger(ans)&&ans>=0&&ans<8)return String.fromCharCode(65+ans);
 return String(ans);
}

export function savedQuestionAnswerText(q){
 const qType=q?.type||'mcq';
 if(q?.answerKnown===false||qType==='essay')return '';
 if(qType==='short')return String(q.answerText??q.answer??'').trim();
 if(qType==='truefalse')return Array.isArray(q.truthValues)&&q.truthValues.some(v=>typeof v==='boolean')?formatQuestionAnswerText(q.truthValues,'truefalse'):'';
 return Number.isInteger(q.answer)&&q.answer>=0&&q.answer<8?String.fromCharCode(65+q.answer):'';
}

const normalizeShortAnswer=s=>String(s??'').trim().replace(/^\$+|\$+$/g,'').replace(/\s+/g,' ').replace(/,/g,'.').toLowerCase();

export function evaluateQuestionCheckComparison(q,checkedAnswer,{uncertain=false}={}){
 const qType=q?.type||'mcq';
 if(uncertain||checkedAnswer===null||checkedAnswer===undefined){
  return {verdict:'inconclusive',matched:false,uncertain:true,mismatchMessage:''};
 }
 if(qType==='essay'){
  return {verdict:'inconclusive',matched:null,uncertain:true,mismatchMessage:''};
 }
 const savedText=savedQuestionAnswerText(q)||'Chưa nhập';
 const checkedText=formatQuestionAnswerText(checkedAnswer,qType)||'Chưa rõ';
 if(qType==='truefalse'){
  const savedTf=Array.isArray(q?.truthValues)?q.truthValues:null;
  if(q?.answerKnown===false||!savedTf||savedTf.length!==4||savedTf.some(v=>typeof v!=='boolean')||!Array.isArray(checkedAnswer)||checkedAnswer.length!==4){
   return {verdict:'inconclusive',matched:false,uncertain:true,mismatchMessage:''};
  }
  const same=savedTf.every((v,idx)=>v===Boolean(checkedAnswer[idx]));
  return same
   ?{verdict:'matched',matched:true,uncertain:false,mismatchMessage:''}
   :{verdict:'mismatch',matched:false,uncertain:false,mismatchMessage:`Bất đồng: đáp án lưu ${savedText}, lời giải lại cho ${checkedText}.`};
 }
 if(qType==='short'){
  if(q?.answerKnown===false)return {verdict:'inconclusive',matched:false,uncertain:true,mismatchMessage:''};
  const savedNorm=normalizeShortAnswer(q?.answerText??q?.answer??'');
  const checkedNorm=normalizeShortAnswer(checkedAnswer);
  if(!savedNorm||!checkedNorm)return {verdict:'inconclusive',matched:false,uncertain:true,mismatchMessage:''};
  const same=savedNorm===checkedNorm;
  return same
   ?{verdict:'matched',matched:true,uncertain:false,mismatchMessage:''}
   :{verdict:'mismatch',matched:false,uncertain:false,mismatchMessage:`Bất đồng: đáp án lưu ${savedText}, lời giải lại cho ${checkedText}.`};
 }
 if(q?.answerKnown===false||!Number.isInteger(q?.answer)||!Number.isInteger(checkedAnswer)){
  return {verdict:'inconclusive',matched:false,uncertain:true,mismatchMessage:''};
 }
 const same=q.answer===checkedAnswer;
 return same
  ?{verdict:'matched',matched:true,uncertain:false,mismatchMessage:''}
  :{verdict:'mismatch',matched:false,uncertain:false,mismatchMessage:`Bất đồng: đáp án lưu ${savedText}, lời giải lại cho ${checkedText}.`};
}

export function buildIndependentCheckPayload(q,result,{provider='',model='',modelFamily=''}={}){
 if(result?.independentCheck&&typeof result.independentCheck==='object'){
  const raw=clone(result.independentCheck);
  const verdict=resolveIndependentVerdict(raw);
  const resolvedProvider=raw.provider||provider||'';
  const resolvedModel=raw.model||model||'';
  return {
   ...raw,
   provider:resolvedProvider,
   model:resolvedModel,
   modelFamily:inferModelFamily(resolvedProvider,resolvedModel,raw.modelFamily||modelFamily),
   verdict,
   solution:raw.solution||raw.explanation||result.explanation||'',
  };
 }
 const cmp=evaluateQuestionCheckComparison(q,result?.answer,{uncertain:Boolean(result?.uncertain)});
 const resolvedProvider=result?.provider||provider||'';
 const resolvedModel=result?.model||model||'';
 return {
  provider:resolvedProvider,
  model:resolvedModel,
  modelFamily:inferModelFamily(resolvedProvider,resolvedModel,result?.modelFamily||modelFamily),
  answer:result?.answer??null,
  solution:result?.solution||result?.explanation||'',
  optionVerdicts:Array.isArray(result?.optionVerdicts)?result.optionVerdicts:[],
  verdict:cmp.verdict,
  matched:cmp.matched,
  uncertain:cmp.uncertain,
  reason:cmp.mismatchMessage||(result?.uncertain?'Bộ giải chưa đủ căn cứ để kết luận dứt điểm.':null),
 };
}

export function extractIndependentAnswerUpdate(q,ic){
 if(!q||!ic||typeof ic!=='object')return null;
 const qType=q.type||'mcq';
 if(qType==='essay')return null;
 const rawAns=ic.answer;
 if(rawAns===null||rawAns===undefined)return null;
 if(qType==='mcq'){
  let idx=null;
  if(Number.isInteger(rawAns))idx=rawAns;
  else if(typeof rawAns==='string'){
   const s=rawAns.trim();
   if(/^[A-Ha-h]$/.test(s))idx=s.toUpperCase().charCodeAt(0)-65;
   else if(/^\d+$/.test(s))idx=Number(s);
  }
  const maxLen=Array.isArray(q.options)&&q.options.length?q.options.length:8;
  if(!Number.isInteger(idx)||idx<0||idx>=maxLen)return null;
  return {type:'mcq',value:idx,label:String.fromCharCode(65+idx)};
 }
 if(qType==='truefalse'){
  if(!Array.isArray(rawAns)||rawAns.length!==4)return null;
  const vals=[];
  for(const item of rawAns){
   if(typeof item==='boolean')vals.push(item);
   else if(item==='true'||item==='Đ'||item==='đ'||item==='D')vals.push(true);
   else if(item==='false'||item==='S'||item==='s')vals.push(false);
   else return null;
  }
  return {type:'truefalse',value:vals,label:formatQuestionAnswerText(vals,'truefalse')};
 }
 if(qType==='short'){
  const text=String(rawAns).trim();
  if(!text)return null;
  return {type:'short',value:text,label:text};
 }
 return null;
}

export function isQuestionReadyForBatchApproval(exam,q){
 if(!exam||!q||isApproved(q))return false;
 if(q.needsReview||q.flagged||q.staleFromSource||q.sourceWarning)return false;
 if(q.check?.version===q.v&&((Array.isArray(q.check.problems)&&q.check.problems.length>0)||q.check.status==='review'))return false;
 const chk=check(exam,clone(q));
 if(!chk||(Array.isArray(chk.problems)&&chk.problems.length>0)||chk.status==='review')return false;
 const qType=q.type||'mcq';
 if(qType!=='essay'){
  if(q.answerKnown===false)return false;
  if(qType==='mcq'){
   const optsLen=Array.isArray(q.options)?q.options.length:0;
   if(!Number.isInteger(q.answer)||q.answer<0||q.answer>=optsLen)return false;
  }else if(qType==='truefalse'){
   if(!Array.isArray(q.truthValues)||q.truthValues.length!==4||q.truthValues.some(v=>typeof v!=='boolean'))return false;
  }else if(qType==='short'){
   if(!String(q.answerText??q.answer??'').trim())return false;
  }
 }
 const verdict=resolveIndependentVerdict(q.independentCheck);
 if(verdict==='mismatch'||verdict==='inconclusive')return false;
 return true;
}

function _questionPointP100(q){
 if(!q||typeof q!=='object')return 0;
 if(q.points!=null&&q.points!==''&&typeof q.points!=='boolean'){
  const n=Number(q.points);
  if(Number.isFinite(n)&&n>0)return Math.round(n*100);
 }
 if(q.pointsQ4!=null&&q.pointsQ4!==''&&typeof q.pointsQ4!=='boolean'){
  const q4=Number(q.pointsQ4);
  if(Number.isFinite(q4)&&q4>0)return Math.round(q4*25);
 }
 return 0;
}

function _allocateUnitsByWeights(weights,totalUnits){
 const n=weights.length;
 if(!n||totalUnits<n)return weights.map(()=>0);
 const safeWeights=weights.map(w=>(Number.isFinite(w)&&w>0?w:1));
 const sumW=safeWeights.reduce((s,w)=>s+w,0);
 const remainingUnits=totalUnits-n;
 const raw=safeWeights.map(w=>(w/sumW)*remainingUnits);
 const floors=raw.map(v=>Math.floor(v));
 const left=remainingUnits-floors.reduce((s,v)=>s+v,0);
 const order=raw.map((v,i)=>({i,frac:v-floors[i],weight:safeWeights[i]}))
  .sort((a,b)=>(b.frac-a.frac)||(b.weight-a.weight)||(b.i-a.i));
 for(let k=0;k<left;k++)floors[order[k%n].i]++;
 return floors.map(v=>v+1);
}

function _rescaleRubricToP100(rubric,targetP100){
 if(!Array.isArray(rubric)||!rubric.length||targetP100<=0)return;
 const stepP100=targetP100%25===0&&targetP100/25>=rubric.length&&rubric.every(r=>{const p=_questionPointP100(r);return p===0||p%25===0;})
  ?25
  :targetP100%5===0&&targetP100/5>=rubric.length?5:1;
 const totalUnits=Math.round(targetP100/stepP100);
 const weights=rubric.map(r=>_questionPointP100(r)||1);
 const units=_allocateUnitsByWeights(weights,totalUnits);
 rubric.forEach((step,idx)=>{
  const p100=units[idx]*stepP100;
  step.points=Number((p100/100).toFixed(2));
  if(p100%25===0){if('pointsQ4' in step)step.pointsQ4=p100/25;}
  else if('pointsQ4' in step)delete step.pointsQ4;
 });
}

export function examPointsTotalP100(exam){
 const qs=Array.isArray(exam?.questions)?exam.questions:[];
 if(!qs.length)return 0;
 return qs.reduce((sum,q)=>sum+_questionPointP100(q),0);
}

export function rebalanceExamPointsToTen(exam,{beforeTotalP100=0,addedIds=[]}={}){
 const qs=Array.isArray(exam?.questions)?exam.questions:[];
 if(!qs.length)return false;
 if(Math.abs(Number(beforeTotalP100)-1000)>1)return false;
 const hasChoiceGroup=qs.some(q=>String(q?.choiceGroup||'').trim())||(Array.isArray(exam?.matrix)&&exam.matrix.some(r=>String(r?.choiceGroup||'').trim()));
 if(hasChoiceGroup)return false;
 const afterTotal=examPointsTotalP100(exam);
 if(Math.abs(afterTotal-1000)<=1&&qs.every(q=>_questionPointP100(q)>0))return false;
 const addedSet=new Set(Array.isArray(addedIds)?addedIds:[]);
 const existing=qs.filter(q=>!addedSet.has(q.id));
 const existingPts=existing.map(q=>_questionPointP100(q)).filter(p=>p>0);
 const allExistingUniform=existingPts.length>0&&existingPts.every(p=>p===existingPts[0]);
 const avgAll=existingPts.length?existingPts.reduce((s,p)=>s+p,0)/existingPts.length:100;
 const weights=qs.map(q=>{
  if(!addedSet.has(q.id))return _questionPointP100(q)||avgAll;
  if(allExistingUniform)return existingPts[0];
  const qType=q.type||'mcq';
  const sameTypePts=existing.filter(item=>(item.type||'mcq')===qType).map(item=>_questionPointP100(item)).filter(p=>p>0);
  if(sameTypePts.length)return sameTypePts.reduce((s,p)=>s+p,0)/sameTypePts.length;
  return _questionPointP100(q)||avgAll;
 });
 const n=qs.length;
 const equalWeights=weights.every(w=>Math.abs(w-weights[0])<1e-6);
 const stepP100=equalWeights&&1000%(n*25)===0
  ?25
  :equalWeights&&1000%(n*5)===0
  ?5
  :n<=40&&weights.every(w=>Math.abs(w%25)<1e-6)
  ?25
  :n<=200?5:1;
 const totalUnits=Math.round(1000/stepP100);
 const allocated=_allocateUnitsByWeights(weights,totalUnits);
 let changed=false;
 qs.forEach((q,idx)=>{
  const nextP100=allocated[idx]*stepP100;
  const prevP100=_questionPointP100(q);
  if(nextP100!==prevP100||q.points==null){
   q.points=Number((nextP100/100).toFixed(2));
   if(nextP100%25===0){if('pointsQ4' in q)q.pointsQ4=nextP100/25;}
   else if('pointsQ4' in q)delete q.pointsQ4;
   _rescaleRubricToP100(q.rubric,nextP100);
   changed=true;
  }
 });
 return changed;
}
