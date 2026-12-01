import {randomUUID} from '../uuid.js';
import {esc,clone,LEVELS,validateMatrixRows} from '../core.js';
import {workspaceHeaders} from '../storage.js';
import {balanceParts,allocateLevels} from './matrix-allocation.js';

const types=[['mcq','Nhiều lựa chọn'],['truefalse','Đúng / Sai (4 ý)'],['short','Trả lời ngắn'],['essay','Tự luận']];
const levels=['Biết','Hiểu','Vận dụng'];
const visibleLevels=m=>m.rows.some(r=>num(r.targets[3])>0)?[...levels,'Vận dụng cao']:levels;
const terms=['Giữa học kì I','Cuối học kì I','Giữa học kì II','Cuối năm học','Kiểm tra khác'];
let ctx,activeId=null,tab='matrix';
const num=v=>Number(v)||0;
const fmt=v=>Number(v.toFixed(2)).toLocaleString('vi-VN');
const field=(label,key,value,type='text',extra='')=>`<label>${label}<input type="${type}" data-tm-field="${key}" value="${esc(value??'')}" ${extra}></label>`;
const btn=(action,label,attrs='')=>`<button type="button" data-action="tm-${action}" ${attrs}>${label}</button>`;
const selected=m=>ctx.state.teachingMatrices.find(x=>x.id===m);
function catalog(state){
 if(!Array.isArray(state.teachingMatrices))state.teachingMatrices=[];
 for(const m of state.teachingMatrices){let repaired=false;for(const r of m.rows||[]){if(!types.some(([t])=>t===r.type)){r.type='mcq';repaired=true;}r.targets=Array.from({length:4},(_,i)=>num(r.targets?.[i]));}if(repaired)delete m.parts;}
 return state.teachingMatrices;
}
const glyph=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${({folder:'M3 7V5h6l2 2h10v3M3 7h18l-3 12H3z',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',chevron:'m6 9 6 6 6-6',file:'M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6',grid:'M3 3h18v18H3zM3 9h18M9 3v18M15 3v18M3 15h18',specs:'M8 4H5v17h14V4h-3M8 2h8v5H8zM8 11h8M8 15h8',print:'M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z'})[name]||''}"/></svg>`;
export function teachingHeader(state,logo){
 const m=catalog(state).find(x=>x.id===activeId);if(!m)return '';
 return `<header class="tm-document-header"><div class="tm-document-name">${logo}${btn('back','‹ Ma trận &amp; đặc tả','class="tm-header-tag" title="Quay về danh sách ma trận"')}<input data-tm-field="title" value="${esc(m.title)}" aria-label="Tên ma trận"><span class="tm-save-label" data-tm-save>Đã lưu</span></div><div class="tm-header-actions">${btn('back',glyph('folder'),'class="tm-folder" aria-label="Ma trận của tôi" title="Quay về Ma trận của tôi"')}<div class="tm-download">${btn('export',glyph('download')+'Tải Word','data-format="docx" data-section="all" class="tm-download-main"')}<details><summary aria-label="Các định dạng tải ma trận">${glyph('chevron')}</summary><div class="tm-download-menu"><small>Tải ma trận về máy</small>${[['all','Word','Khung ma trận và bản đặc tả, khổ ngang','file'],['matrix','Chỉ khung ma trận','Một bảng ma trận, khổ ngang','grid'],['specs','Chỉ bản đặc tả','Yêu cầu cần đạt theo mức và vị trí câu','specs']].map(([section,label,desc,ic])=>btn('export',glyph(ic)+`<span><b>${label}</b><small>${desc}</small></span><small>.docx</small>`,`data-format="docx" data-section="${section}"`)).join('')}<hr>${btn('export',glyph('file')+'<span><b>PDF</b><small>Khổ ngang · lưu PDF từ cửa sổ in</small></span><small>.pdf</small>','data-format="pdf" data-section="all"')}<hr>${btn('export',glyph('print')+'<span>In</span><small>Ctrl+P</small>','data-format="print" data-section="all"')}</div></details></div></div></header>`;
}
async function downloadMatrix(m,format,section){
 const printWindow=format==='docx'?null:window.open('','_blank');
 if(format!=='docx'&&!printWindow)throw Error('Cho phép mở cửa sổ mới để in hoặc lưu PDF.');
 try{const response=await fetch('/api/exports/teaching-matrix',{method:'POST',headers:{'Content-Type':'application/json',...workspaceHeaders()},body:JSON.stringify({matrix:m,format:format==='docx'?'docx':'html',section})});if(!response.ok){const err=await response.json().catch(()=>({}));throw Error(err.detail?.message||err.detail?.error||err.error||'Chưa xuất được ma trận.');}if(printWindow){printWindow.document.write(await response.text());printWindow.document.close();await printWindow.document.fonts.ready;printWindow.focus();printWindow.print();}else{const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download=(m.title||'Ma_tran').replace(/[<>:"/\\|?*]/g,'_')+(section==='all'?'':'_'+section)+'.docx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}}catch(error){printWindow?.close();throw error;}
}
function fromExam(e){
 const m={id:randomUUID(),title:`Ma trận ${e.subject} ${e.grade} · ${e.title}`,subject:e.subject,grade:e.grade,term:terms[0],minutes:e.minutes||45,school:e.school||'',department:e.department||'',ratio:[40,30,30],structure:'custom',rows:clone(e.matrix||[]),updated:Date.now()};
 m.rows=m.rows.flatMap(r=>{r.chapter||='Chủ đề';r.requirements||=['','',''];const perLevel=r.pointsByLevel||r.pointsByLevelQ4?.map(p=>p==null?null:p/4);if(!perLevel)return [r];return r.targets.flatMap((n,i)=>n?[{chapter:r.chapter,topic:r.topic,type:r.type,choiceGroup:r.choiceGroup,requirements:clone(r.requirements),points:num(perLevel[i])||.25,targets:[0,0,0,0].map((_,k)=>k===i?n:0)}]:[]);});
 return m;
}
export function generationRows(m){
 return m.rows.filter(r=>r.targets.some(num)).map(r=>({topic:r.topic,type:r.type||'mcq',...(r.choiceGroup?{choiceGroup:r.choiceGroup}:{}),points:num(r.points??(r.pointsQ4!=null?r.pointsQ4/4:0.25)),targets:[...r.targets.slice(0,3),num(r.targets[3])]}));
}
const point=r=>num(r.points??(r.pointsQ4!=null?r.pointsQ4/4:0.25));
export function matrixSummary(m){
 const points=[0,0,0];let total=0;
 const counts=Object.fromEntries(types.map(([t])=>[t,0]));
 for(const r of m.rows){r.targets.forEach((n,i)=>{const p=num(n)*point(r);points[Math.min(i,2)]+=p;total+=p;counts[r.type]=(counts[r.type]||0)+num(n);});}
 return {total,points,counts,ratios:points.map(p=>total?p/total*100:0)};
}
export function compareMatrix(m,e){
 const expected=new Map(),actual=new Map(),issues=[];
 const add=(map,k,n)=>map.set(k,(map.get(k)||0)+n);
 for(const r of generationRows(m))r.targets.forEach((n,i)=>add(expected,JSON.stringify([r.topic,r.type,i,r.points]),num(n)));
 for(const q of e.questions||[])add(actual,JSON.stringify([q.topic,q.type,typeof q.level==='number'?q.level:LEVELS.indexOf(q.level),num(q.points??q.pointsQ4/4)]),1);
 for(const key of new Set([...expected.keys(),...actual.keys()])){const want=expected.get(key)||0,got=actual.get(key)||0;if(want!==got){const [topic,type,level,points]=JSON.parse(key);issues.push(`${topic} · ${types.find(t=>t[0]===type)?.[1]||type} · ${LEVELS[level]||'Chưa gán mức'} · ${fmt(points)} điểm: ${got}/${want}`);}}
 const actualPoints=(e.questions||[]).reduce((n,q)=>n+num(q.points),0),target=matrixSummary(m).total;
 if(Math.abs(actualPoints-target)>0.001)issues.push(`Tổng điểm ${fmt(actualPoints)}/${fmt(target)}`);
 return {ok:!issues.length,issues};
}
export function distribute(m){
 const validation=validateRatio(m.ratio);if(!validation.valid)throw Error(validation.message);
 const source=m.parts||{mcq:{count:12,points:.25},truefalse:{count:4,points:1},short:{count:6,points:.5},essay:{count:0,points:1}};
 const topicMap=new Map();for(const r of m.rows.filter(r=>r.topic.trim())){const key=r.chapter+'|'+r.topic,existing=topicMap.get(key);if(existing)existing.requirements=existing.requirements.map((v,i)=>v||r.requirements?.[i]||'');else topicMap.set(key,{chapter:r.chapter,topic:r.topic,requirements:clone(r.requirements||['','',''])});}const topics=[...topicMap.values()];
 if(!topics.length)throw Error('Thêm ít nhất một nội dung trong Phạm vi.');
 const balanced=balanceParts(source),allocation=allocateLevels(balanced.parts,m.ratio),rows=[];
 for(const [type] of types){const p=balanced.parts[type];if(!p?.count)continue;const group=topics.map(t=>({...clone(t),type,points:p.points,targets:[0,0,0,0]}));for(const item of allocation.items.filter(q=>q.type===type))group[item.ordinal%group.length].targets[item.level]++;rows.push(...group);}
 m.parts=balanced.parts;m.rows=rows;if(balanced.adjusted)m.structure='custom';
 const notice=[balanced.adjusted?'Đã cân điểm từ '+fmt(balanced.before)+' về 10, giữ nguyên số câu từng dạng.':'',!allocation.exact?'Tỉ lệ gần nhất là '+allocation.ratios.map(fmt).join('/')+'; số câu và điểm/câu hiện tại không thể khớp chính xác '+m.ratio.join('/')+'.':''].filter(Boolean).join(' ');
 return {adjusted:balanced.adjusted,exact:allocation.exact,notice};
}
function ensureParts(m){if(!m.parts)m.parts=Object.fromEntries(types.map(([t])=>[t,{count:m.rows.filter(r=>r.type===t).reduce((n,r)=>n+r.targets.reduce((a,b)=>a+num(b),0),0),points:point(m.rows.find(r=>r.type===t)||{points:t==='truefalse'?1:t==='short'?.5:.25})}]));}
function styles(){if(document.getElementById('tm-styles'))return;const s=document.createElement('style');s.id='tm-styles';s.textContent=`
.tm-page{flex:1;min-height:0;overflow:auto;background:#fff;color:#24384b;font:15px/1.5 Arial,sans-serif;padding:22px}.tm-head,.tm-controls,.tm-tabs,.tm-status,.tm-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.tm-head{justify-content:space-between;margin-bottom:18px}.tm-head input{font-size:21px;font-weight:600;min-width:220px;max-width:600px;border:1px solid transparent}.tm-page button,.tm-page input,.tm-page select,.tm-page textarea{font:inherit;border:1px solid #d7dfe8;border-radius:9px;padding:8px 12px;background:#fff;color:inherit}.tm-page button{cursor:pointer}.tm-page button:hover{background:#eef5fc}.tm-primary{background:#174f7e!important;color:white!important}.tm-page details{position:relative}.tm-page summary{list-style:none;padding:9px 13px;border:1px solid #d7dfe8;border-radius:10px;cursor:pointer;background:#fafbfd}.tm-page summary::after{content:'⌄';margin-left:12px}.tm-pop{position:absolute;top:100%;left:0;z-index:40;width:340px;max-width:85vw;max-height:70vh;overflow:auto;padding:16px;border:1px solid #d7dfe8;border-radius:13px;background:#fff;box-shadow:0 12px 30px #16314a26}.tm-pop label{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}.tm-pop input,.tm-pop select{width:100%;box-sizing:border-box}.tm-pop .tm-ratios{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.tm-tabs{border-bottom:1px solid #dde3e9;margin:20px 0 12px}.tm-tabs button{border:0;border-radius:0;padding:12px}.tm-tabs [aria-selected=true]{border-bottom:2px solid #174f7e;font-weight:700}.tm-status{margin:14px 0}.tm-status>span{border:1px solid #dce3e9;border-radius:20px;padding:5px 12px}.tm-status .tm-ok{color:#087d6b}.tm-warning{color:#9a4a04}.tm-scroll{overflow:auto}.tm-table{border-collapse:collapse;width:100%;min-width:1080px;font-size:14px}.tm-table th,.tm-table td{border:1px solid #d9dfe4;padding:8px;vertical-align:top}.tm-table th{background:#f5f6f7}.tm-table .tm-cell{padding:3px;width:65px;text-align:center}.tm-cell input{width:55px!important;min-width:0;padding:6px!important;text-align:center;border:0!important;background:transparent!important}.tm-level-0{background:#eff5ff}.tm-level-1{background:#edf8f4}.tm-level-2{background:#fff5e8}.tm-cell small{font-size:10px;color:#75808b;display:block}.tm-table textarea{width:100%;box-sizing:border-box;min-height:72px;resize:vertical}.tm-table input[data-tm-row-field]{width:160px}.tm-table .tm-number{width:65px!important}.tm-page .tm-muted{color:#718092;font-size:13px}.tm-scope-row{border-bottom:1px solid #e2e7ed;padding:8px 0}.tm-scope-row input,.tm-scope-row textarea{width:100%;box-sizing:border-box;margin:3px 0}.tm-exams{max-width:950px}.tm-exam{border:1px solid #dbe2e9;border-radius:12px;padding:16px;margin-bottom:12px}.tm-exam header{display:flex;justify-content:space-between;gap:12px}.tm-presets{display:flex;gap:6px;margin-bottom:12px}.tm-parts{display:grid;grid-template-columns:1fr 66px 66px;gap:8px;align-items:center;margin:10px 0}.tm-parts input{min-width:0;padding:5px}.tm-library{max-width:1450px;margin:auto}.tm-library h1{font:42px/1.2 Georgia,serif}.tm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:22px}.tm-card{text-align:left;padding:15px!important}.tm-card b,.tm-card small{display:block;margin-top:10px}.tm-mini{height:140px;overflow:hidden;font-size:10px;padding:15px;background:#fafafa;border:1px solid #ddd}.tm-mini div{border-bottom:1px solid #ddd;padding:4px}.tm-empty{padding:30px;border:1px dashed #cbd6e2;border-radius:12px}@media(max-width:700px){.tm-page{padding:12px}.tm-head input{width:100%}.tm-pop{position:fixed;top:22%;left:5%;width:90%;max-width:90%;box-sizing:border-box}.tm-library h1{font-size:32px}}`;
 s.textContent+=`
.tm-library-page{padding:22px 28px 40px;color:#37352f}
.tm-library-page .tm-library{max-width:1500px;margin:0 auto}
.tm-library-page .tm-head{align-items:flex-end;gap:22px;margin-bottom:40px}
.tm-library-page h1{margin:0 0 15px;font:600 clamp(40px,4.8vw,60px)/1.12 Georgia,"Times New Roman",serif;letter-spacing:-1.4px;color:#37352f}
.tm-library-page .tm-head .tm-muted{margin:0;color:#7b7a75;font-size:17px;line-height:1.6}
.tm-page .tm-library-create{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:none;min-height:45px;padding:9px 17px;border:1px solid #37352f;border-radius:8px;background:#37352f;color:#fff;font-size:17px;font-weight:600;white-space:nowrap}
.tm-page .tm-library-create:hover{background:#4b4841}
.tm-library-page .tm-cards{grid-template-columns:repeat(auto-fill,minmax(min(100%,350px),384px));gap:26px;align-items:start}
.tm-page .tm-card{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:0;min-width:0;width:100%;padding:0!important;overflow:hidden;border:1px solid #dededb;border-radius:16px;background:#fff;color:#292924;box-shadow:none;text-align:left}
.tm-page .tm-card:hover{background:#fff;border-color:#b6b8b4;box-shadow:0 4px 15px #26251e0a}
.tm-card:focus-visible{outline:2px solid #174f7e;outline-offset:3px}
.tm-card-preview{display:block;width:100%;aspect-ratio:760/530;overflow:hidden;background:#fff;border-bottom:1px solid #ecece9}
.tm-document-preview{display:block;width:100%;height:100%}
.tm-card-caption{display:block;min-width:0;padding:11px 15px 12px}
.tm-card-title{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:400 18px/1.45 Arial,sans-serif}
.tm-card-meta{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:400 14px/1.5 Arial,sans-serif;color:#85837d}
@media(max-width:700px){.tm-library-page{padding:20px 16px 32px}.tm-library-page h1{font-size:40px}.tm-library-page .tm-head{align-items:flex-start;margin-bottom:28px}.tm-library-page .tm-head .tm-muted{font-size:15px}.tm-library-page .tm-cards{grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),384px))}.tm-page .tm-library-create{font-size:15px}}
`;
 s.textContent+=`
.tm-document-header{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:10px 16px;border-bottom:1px solid #e0e2e5;background:white;color:#2d302d;min-height:64px;box-sizing:border-box;font:15px Arial,sans-serif}
.tm-document-name,.tm-header-actions,.tm-download{display:flex;align-items:center;gap:14px;min-width:0}.tm-document-name{flex:1}.tm-header-tag{cursor:pointer;border:0;font:inherit;background:#e9f1f9;color:#1b5a8b;border-radius:5px;padding:5px 8px;font-size:13px;white-space:nowrap}.tm-document-name input{flex:1;min-width:80px;max-width:650px;font:19px Arial,sans-serif;color:inherit;border:1px solid transparent;border-radius:6px;padding:8px;background:#fff;text-overflow:ellipsis}.tm-document-name input:hover{border-color:#ddd}.tm-save-label{font-size:12px;color:#77827b;white-space:nowrap}.tm-header-actions{flex:none}.tm-document-header button,.tm-document-header summary{font:16px Arial,sans-serif;cursor:pointer}.tm-document-header svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}.tm-folder{display:grid;place-items:center;padding:9px;background:transparent;border:0;border-radius:8px;color:#373b37}.tm-folder:hover{background:#f1f3f4}.tm-download{gap:0;border-radius:25px;background:#e7f0fa;color:#155d93}.tm-download-main{display:flex;gap:10px;align-items:center;border:0;background:transparent;color:inherit;border-radius:25px 0 0 25px;padding:11px 17px!important;white-space:nowrap}.tm-download details{position:relative}.tm-download summary{display:grid;place-items:center;padding:12px;border-left:1px solid #c6d9ea;list-style:none}.tm-download summary::-webkit-details-marker{display:none}.tm-download-menu{position:absolute;right:0;top:100%;width:420px;max-width:90vw;z-index:60;border:1px solid #e3e5e8;background:#fff;color:#333;border-radius:12px;box-shadow:0 10px 35px #172f4b22;padding:10px 8px}.tm-download-menu>small{display:block;padding:8px 12px;color:#838783}.tm-download-menu button{display:flex;align-items:center;gap:14px;width:100%;background:white;border:0;border-radius:8px;text-align:left;padding:12px!important}.tm-download-menu button:hover{background:#f2f6fa}.tm-download-menu button>span{flex:1;min-width:0}.tm-download-menu b,.tm-download-menu small{display:block;font-weight:400}.tm-download-menu small{font-size:13px;color:#86908c;margin-top:4px}.tm-download-menu hr{border:0;border-top:1px solid #e4e5e6;margin:5px}.tm-editor-page{padding:0 16px 24px}.tm-editor-page .tm-controls{align-items:center;justify-content:space-between;gap:10px;margin:0 -16px;padding:14px 16px;background:#fafafa;border-bottom:1px solid #e2e3e5}.tm-control-fields{display:flex;align-items:center;flex:1 1 750px;gap:10px;flex-wrap:wrap;min-width:0}.tm-control-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-left:auto;flex:none}.tm-control-actions button{white-space:nowrap}.tm-editor-page .tm-tabs{margin:0 -16px 12px;padding:0 16px}.tm-row-type{display:block;color:#7b8890;font-size:12px}.tm-unused{background:repeating-linear-gradient(135deg,#fff,#fff 6px,#f3f4f5 6px,#f3f4f5 7px)}.tm-table .tm-point-cell{min-width:90px;width:90px}.tm-table .tm-number{box-sizing:border-box!important;min-width:80px!important;width:80px!important;padding:7px 9px!important;text-align:center;font-size:15px!important}.tm-table .tm-cell input{box-sizing:border-box;min-width:48px;max-width:100%;font-size:15px}.tm-allocation-table{min-width:1100px}.tm-allocation-table th:first-child{min-width:170px}.tm-allocation-table tfoot td{text-align:center;color:#087f83}.tm-allocation-table tfoot td:first-child{text-align:left;color:inherit}.tm-level-label-0{color:#306fd5}.tm-level-label-1{color:#078577}.tm-level-label-2{color:#aa6100}
@media(max-width:1000px){.tm-save-label{display:none}.tm-header-tag{display:none}.tm-document-header{gap:8px;padding:8px}.tm-document-name{gap:8px}.tm-document-name input{font-size:16px}.tm-header-actions{gap:8px}.tm-download-main{padding:10px!important}.tm-document-header .mach-logo{flex:none}}
`;
 s.textContent+=`
.tm-controls details>summary{display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:43px;box-sizing:border-box;padding:9px 12px;font-size:16px;line-height:1.4;background:#fff}.tm-controls summary::after{display:none!important}.tm-controls summary::-webkit-details-marker{display:none}.tm-controls summary>svg,.tm-summary-content>svg{width:19px;height:19px;flex:none;stroke:currentColor;stroke-width:1.8;fill:none;stroke-linecap:round;stroke-linejoin:round}.tm-controls summary>svg{width:16px;height:16px;color:#777;transition:transform .15s}.tm-controls details[open]>summary>svg{transform:rotate(180deg)}.tm-summary-content{display:flex;align-items:center;gap:7px;min-width:0}.tm-summary-muted{color:#80878b}.tm-controls [data-tm-menu=structure] .tm-summary-content{max-width:280px;white-space:nowrap;overflow:hidden}.tm-controls [data-structure-name]{overflow:hidden;text-overflow:ellipsis}.tm-controls .tm-pop{font-size:16px;line-height:1.45;padding:10px}.tm-controls details[open]>summary{border-color:#5293e7;box-shadow:0 0 0 3px #e7f0fd}
[data-tm-menu=structure] .tm-pop{width:455px;padding:8px;box-sizing:border-box}.tm-structure-options button{display:flex;align-items:flex-start;gap:9px;width:100%;padding:10px 8px;text-align:left;border:0;border-radius:8px;background:#fff}.tm-structure-options button[aria-pressed=true]{background:#f0f0ed}.tm-structure-options button[aria-pressed=true] b{font-weight:700}.tm-option-check{width:18px;flex:none;color:#2389e5;font-size:19px;line-height:1.3}.tm-structure-options b{display:block;font-size:16px;font-weight:400}.tm-structure-options small{display:block;color:#7a858e;font-size:14px;line-height:1.5;margin-top:3px}.tm-pop hr{border:0;border-top:1px solid #e1e3e5;margin:12px 0}.tm-menu-heading{font-size:14px;font-weight:600;color:#777;margin:12px}.tm-structure-part{display:grid;grid-template-columns:minmax(0,1fr) 112px 14px 64px;gap:9px;align-items:center;margin:10px 8px;font-size:15px}.tm-structure-part>span:first-child{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tm-count-stepper{display:flex;align-items:center;border:1px solid #d8dcdf;border-radius:8px;height:38px;overflow:hidden}.tm-count-stepper button{border:0;background:transparent;padding:0!important;width:30px;height:36px;font-size:19px;color:#6c747a}.tm-count-stepper input{border:0!important;width:48px!important;min-width:0;text-align:center;font-weight:700;padding:4px!important;background:transparent}.tm-count-stepper input::-webkit-inner-spin-button,.tm-structure-part>input::-webkit-inner-spin-button{appearance:none}.tm-count-stepper input,.tm-structure-part>input{appearance:textfield;-moz-appearance:textfield}.tm-structure-part>input{width:64px!important;box-sizing:border-box;border-radius:5px;padding:5px 6px!important;text-align:center}.tm-times{text-align:center;color:#8c969b}.tm-structure-total{display:flex;justify-content:space-between;margin:14px 12px}.tm-structure-total strong{color:#087c7b}.tm-menu-note{font-size:14px!important;color:#7c8790;margin:10px 6px;line-height:1.5}.tm-note-box{padding:10px;background:#f6f6f3;border-radius:8px}
[data-tm-menu=ratio] .tm-pop{width:350px;padding:12px;box-sizing:border-box}.tm-ratio-summary{font-weight:700;font-size:18px}.tm-ratio-text-0{color:#2d71d7}.tm-ratio-text-1{color:#087f76}.tm-ratio-text-2{color:#ad6104}.tm-ratio-bar{display:flex;width:100%;height:13px;border-radius:5px;overflow:hidden;margin:0 0 12px;background:#eee}.tm-ratio-bar i{display:block;min-width:0;transition:flex .2s ease}.tm-ratio-bar .tm-ratio-color-0{background:#3173d4}.tm-ratio-bar .tm-ratio-color-1{background:#138276}.tm-ratio-bar .tm-ratio-color-2{background:#b26a0b}.tm-ratio-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:13px}.tm-pop .tm-ratio-card{display:flex;flex-direction:column;gap:1px;margin:0;border-radius:11px;padding:9px 10px;min-width:0;font-weight:700;font-size:16px}.tm-ratio-card.tm-ratio-color-0{background:#e6eefc;color:#2b6ed7}.tm-ratio-card.tm-ratio-color-1{background:#dcf0e9;color:#007e75}.tm-ratio-card.tm-ratio-color-2{background:#faebd9;color:#ad6000}.tm-ratio-card input{width:100%!important;min-width:0;border:1px solid transparent!important;padding:0 2px!important;color:inherit!important;background:transparent!important;box-sizing:border-box;font-size:25px!important;line-height:1.3!important;font-weight:750!important;border-radius:6px!important;appearance:textfield;-moz-appearance:textfield}.tm-ratio-card input::-webkit-inner-spin-button{appearance:none}.tm-ratio-card input:focus{outline:3px solid #8bbdf44d;border-color:#a0c1eb!important;background:#ffffff44!important}.tm-presets{gap:8px}.tm-presets button{border-radius:20px;padding:5px 12px;font-size:15px;transition:background .15s,color .15s,box-shadow .15s}.tm-presets button[aria-pressed=true]{color:white;background:#383830;border-color:#383830;box-shadow:0 2px 5px #3332;font-weight:700}.tm-ratio-error{color:#d52f22;font-size:15px;margin:8px 2px}.tm-ratio-error[hidden]{display:none}.tm-allocation-table td:nth-child(n+3),.tm-allocation-table th:nth-child(n+3){text-align:center;vertical-align:middle}.tm-table .tm-cell{vertical-align:middle;text-align:center;padding:5px 4px}.tm-table .tm-cell input{display:block;width:100%!important;max-width:100%;height:28px;line-height:24px;padding:1px!important;text-align:center;font-size:17px!important;appearance:textfield;-moz-appearance:textfield}.tm-table .tm-cell input::-webkit-inner-spin-button{appearance:none}.tm-table .tm-cell small{display:block;min-height:16px;line-height:16px;font-size:12px;margin-top:3px;text-align:center;white-space:normal;color:#78838b}.tm-point-cell input{text-align:center}.tm-editor-page .tm-table tbody tr td:last-child{text-align:center;vertical-align:middle}
@media(prefers-reduced-motion:reduce){.tm-ratio-bar i,.tm-presets button,.tm-controls summary>svg{transition:none}}@media(max-width:520px){[data-tm-menu=structure] .tm-pop{max-width:96vw;width:440px;left:2vw}.tm-structure-part{grid-template-columns:minmax(0,1fr) 100px 10px 58px;gap:5px}.tm-controls [data-tm-menu=structure] .tm-summary-content{max-width:220px}}
`;
 s.textContent+=`
.tm-editor-page .tm-status{display:flex;align-items:center;gap:10px;margin:12px 0 16px;font-size:15px;line-height:1.3}
.tm-status>span{display:inline-flex;align-items:center;gap:8px;min-height:32px;box-sizing:border-box;padding:5px 12px;border:1px solid #e3e4e4;border-radius:22px;background:white;white-space:nowrap;font-weight:400}
.tm-status .tm-status-ratio{flex-wrap:wrap;gap:7px}
.tm-status-ratio>span{border:0;padding:0;border-radius:0}
.tm-status .tm-status-meter{display:inline-flex;align-items:center;width:100px;min-width:100px;height:8px;overflow:hidden;border-radius:4px}
.tm-status-meter .tm-ratio-bar{height:8px;margin:0;border-radius:4px}
.tm-status .tm-status-target{color:#7e8890}
.tm-status svg{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.tm-status .tm-ok{color:#087d76}.tm-status .tm-warning{color:#a75909}
@media(max-width:700px){.tm-editor-page .tm-status{font-size:14px;gap:7px}.tm-status>span{white-space:normal}.tm-status .tm-status-ratio{row-gap:4px}}
`;
 s.textContent+=`
.tm-document-name{gap:9px}.tm-document-name input{flex:0 1 auto;box-sizing:border-box;width:var(--tm-title-width,240px);max-width:min(650px,55vw)}.tm-save-label{flex:none;margin-left:1px}
`;
 s.textContent+=`
.tm-editor-page .tm-table{font-size:16px;line-height:1.5}
.tm-allocation-table tbody td:first-child,.tm-specification-table .tm-topic-cell{font-weight:700;font-size:16.5px;text-align:left;vertical-align:top}
.tm-specification-table{table-layout:fixed;min-width:1250px}.tm-specification-table th{font-size:14px;font-weight:650;text-align:left;background:#f7f6f3;color:#626a6e;padding:12px 10px}
.tm-specification-table td{padding:10px;vertical-align:top}.tm-specification-table .tm-specs-center{text-align:center!important;vertical-align:middle}.tm-specification-table .tm-requirement-cell{text-align:left!important;vertical-align:top}.tm-specification-table .tm-specs-topic{vertical-align:top}
.tm-level-pill{display:inline-block;padding:2px 11px;border-radius:20px;font-size:15px;font-weight:650;line-height:1.35;white-space:nowrap}.tm-level-pill-0{background:#e5edfc;color:#2d70db}.tm-level-pill-1{background:#def0ea;color:#00887d}.tm-level-pill-2,.tm-level-pill-3{background:#faead6;color:#ae6105}
.tm-specs-count>span{display:block}.tm-specs-count>small{display:block;margin-top:3px;font-size:12px;line-height:1.4;color:#7c8892;overflow-wrap:anywhere}.tm-specs-total{font-size:16px}
.tm-page .tm-requirement-view{display:block;width:100%;min-height:30px;border:0;border-radius:3px;background:transparent;color:inherit;text-align:left;padding:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5;font-size:16px;font-weight:400}
.tm-page .tm-requirement-view:hover{background:#f4f8fd}.tm-requirement-view:focus-visible{outline:2px solid #4a91f0;outline-offset:3px}.tm-page .tm-requirement-empty{color:#86929c;font-size:14px}
.tm-specification-table textarea[data-requirement-draft]{width:100%;min-height:125px;box-sizing:border-box;resize:vertical;border:1px solid #348cff;border-radius:4px;background:#fff;font:16px/1.5 Arial,sans-serif;padding:7px}
.tm-requirement-actions{display:flex;align-items:center;gap:8px;margin-top:6px}.tm-page .tm-requirement-actions button{border-radius:5px;padding:4px 12px;font-size:14px;min-height:29px}.tm-page .tm-requirement-actions .tm-requirement-save{background:#37372f;color:#fff;border-color:#37372f}.tm-requirement-actions button:disabled{opacity:.6}
`;
 document.head.append(s);}
function matrixThumbnail(m){
 const rows=m.rows.slice(0,12),used=types.filter(([t])=>m.rows.some(r=>r.type===t));
 const groups=used.length?used:[types[0]],count=groups.length*3,cell=270/count,left=430,top=115,rowHeight=26;
 const text=(x,y,value,size=9,attrs='')=>`<text x="${x}" y="${y}" font-size="${size}" ${attrs}>${esc(value)}</text>`;
 const line=(x,y,x2)=>`<path d="M${x} ${y}H${x2}"/>`;
 const bottom=top+48+Math.max(rows.length,8)*rowHeight;
 let grid=`<rect x="30" y="${top}" width="700" height="${bottom-top}" fill="none"/>`;
 for(const x of [65,235,left,...Array.from({length:count},(_,i)=>left+(i+1)*cell),730])grid+=`<path d="M${x} ${top}V${bottom}"/>`;
 for(let y=top+48;y<=bottom;y+=rowHeight)grid+=line(30,y,730,y);
 grid+=line(left,top+25,700,top+25);
 const header=text(47,top+28,'TT',8,'text-anchor="middle"')+text(150,top+28,'Chương / chủ đề',9,'text-anchor="middle"')+text(332,top+28,'Nội dung / đơn vị kiến thức',8,'text-anchor="middle"')+text(716,top+28,'Điểm',8,'text-anchor="middle"')+groups.map(([,label],i)=>text(left+(i+.5)*3*cell,top+16,label,7,'text-anchor="middle"')).join('')+Array.from({length:count},(_,i)=>text(left+(i+.5)*cell,top+40,['B','H','VD'][i%3],8,'text-anchor="middle"')).join('');
 const body=rows.map((r,i)=>{const y=top+65+i*rowHeight;return text(47,y,i+1,8,'text-anchor="middle"')+text(70,y,String(r.chapter||'Chủ đề').slice(0,32),8)+text(240,y,String(r.topic||'').slice(0,37),8)+groups.map(([t],g)=>[0,1,2].map(l=>text(left+(g*3+l+.5)*cell,y,t===r.type&&num(r.targets[l])?r.targets[l]:'',8,'text-anchor="middle"')).join('')).join('')+text(716,y,fmt(r.targets.reduce((a,n)=>a+num(n),0)*point(r)),8,'text-anchor="middle"');}).join('');
 return `<svg class="tm-document-preview" viewBox="0 0 760 530" aria-hidden="true" focusable="false"><rect width="760" height="530" fill="white"/><g fill="#252525" font-family="Times New Roman,serif">${text(170,31,m.department||'MA TRẬN ĐỀ KIỂM TRA',9,'text-anchor="middle"')}${text(170,46,m.school||'BẢN MA TRẬN ĐÃ LƯU',9,'text-anchor="middle" font-weight="bold"')}${text(555,31,'MA TRẬN VÀ BẢN ĐẶC TẢ ĐỀ KIỂM TRA',10,'text-anchor="middle" font-weight="bold"')}${text(555,47,`${m.subject} · Lớp ${m.grade} · ${m.term||''}`,9,'text-anchor="middle"')}${text(30,93,'I. MA TRẬN ĐỀ KIỂM TRA',10,'font-weight="bold"')}<g stroke="#757575" stroke-width=".55" fill="none">${grid}</g>${header}${body}${text(30,bottom+19,`Tổng điểm: ${fmt(matrixSummary(m).total)} · Thời gian: ${m.minutes||45} phút`,9)}</g></svg>`;
}
function library(state){
 const list=catalog(state);
 return `<section class="tm-page tm-library-page"><div class="tm-library"><header class="tm-head"><div><h1>Ma trận &amp; đặc tả</h1><p class="tm-muted">Lập ma trận và bản đặc tả đề kiểm tra theo môn học, phạm vi và cấu trúc tùy chỉnh.</p></div>${btn('new','<span aria-hidden="true">＋</span> Tạo ma trận mới','class="tm-library-create"')}</header><div class="tm-cards">${list.map(m=>{const date=m.updated?new Date(m.updated).toLocaleDateString('vi-VN'):'';const meta=`${m.subject} · Lớp ${m.grade}${m.term?' · '+m.term:''} · ${state.exams.filter(e=>e.teachingMatrixId===m.id).length} đề đã soạn${date?' · '+date:''}`;return `<div class="tm-card-wrap"><button type="button" class="tm-card" data-action="tm-open" data-id="${esc(m.id)}" aria-label="Mở ${esc(m.title)}"><span class="tm-card-preview">${matrixThumbnail(m)}</span><span class="tm-card-caption"><span class="tm-card-title" title="${esc(m.title)}">${esc(m.title)}</span><span class="tm-card-meta" title="${esc(meta)}">${esc(meta)}</span></span></button>${btn('delete','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>',`title="Xóa ma trận" class="tm-delete" data-id="${esc(m.id)}" aria-label="Xóa ${esc(m.title)}"`)}</div>`;}).join('')||'<p class="tm-empty">Chưa có ma trận. Bấm Tạo ma trận mới để bắt đầu.</p>'}</div></div></section>`;
}
const pop=(label,html,key='')=>`<details data-tm-menu="${key}"><summary><span class="tm-summary-content">${label}</span>${glyph('chevron')}</summary><div class="tm-pop">${html}</div></details>`;
const bookIcon=()=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v16M12 5C8 2 4 3 2 4v15c3-1 6-1 10 2 4-3 7-3 10-2V4c-2-1-6-2-10 1Z"/></svg>';
const structureOptions=[
 ['mixed','Theo CV 7991: 3 - 2 - 2 - 3 điểm','Nhiều lựa chọn 3 điểm, Đúng - Sai 2 điểm, Trả lời ngắn 2 điểm, Tự luận 3 điểm; Biết 40% - Hiểu 30% - Vận dụng 30%. Số câu do tổ chuyên môn chọn.'],
 ['graduation','Kiểu đề tốt nghiệp THPT môn Toán','12 câu nhiều lựa chọn × 0,25; 4 câu Đúng - Sai (chấm 0,1 / 0,25 / 0,5 / 1 theo số ý đúng); 6 câu trả lời ngắn × 0,5.'],
 ['no-short','Theo CV 7991, môn không có trả lời ngắn','Môn không dùng dạng trả lời ngắn thì chuyển 2 điểm phần này sang Đúng - Sai (chú thích của CV 7991).'],
];
const structureName=key=>structureOptions.find(([id])=>id===key)?.[1]||'Tùy chỉnh';
const presetParts=key=>key==='graduation'?{mcq:{count:12,points:.25},truefalse:{count:4,points:1},short:{count:6,points:.5},essay:{count:0,points:1}}:key==='mixed'?{mcq:{count:12,points:.25},truefalse:{count:2,points:1},short:{count:4,points:.5},essay:{count:3,points:1}}:{mcq:{count:12,points:.25},truefalse:{count:4,points:1},short:{count:0,points:.5},essay:{count:3,points:1}};
function scopeMenu(m){return `${field('Môn học','subject',m.subject)}${field('Lớp','grade',m.grade,'number','min="1" max="12"')}<p class="tm-muted">Nội dung và yêu cầu do thầy cô nhập.</p>${m.rows.map((r,i)=>`<div class="tm-scope-row"><strong>${esc(types.find(([type])=>type===r.type)?.[1]||'Nhiều lựa chọn')}</strong><input aria-label="Chương hoặc chủ đề" data-tm-row-field="chapter" data-row="${i}" value="${esc(r.chapter||'')}" placeholder="Chương / chủ đề"><input aria-label="Nội dung hoặc bài học" data-tm-row-field="topic" data-row="${i}" value="${esc(r.topic)}" placeholder="Nội dung / bài học">${btn('remove','Xóa dòng',`data-row="${i}"`)}</div>`).join('')}`;}
const partTotal=m=>Object.values(m.parts).reduce((n,p)=>n+num(p.count)*num(p.points),0);
function structureMenu(m){
 return `<div class="tm-structure-options">${structureOptions.map(([id,title,desc])=>btn('structure',`<span class="tm-option-check" aria-hidden="true">${m.structure===id?'✓':''}</span><span><b>${title}</b><small>${desc}</small></span>`,`data-structure="${id}" aria-pressed="${m.structure===id}"`)).join('')}</div><hr><p class="tm-menu-heading">Số câu, điểm mỗi câu</p><div class="tm-part-list">${types.filter(([t])=>m.parts[t].count>0||(m.structure!=='graduation'&&t!=='short')||t!=='essay').map(([t,label])=>`<div class="tm-structure-part"><span title="${label}">${t==='mcq'?'Trắc nghiệm nhiều phương án':t==='truefalse'?'Trắc nghiệm đúng sai (4 ý)':t==='short'?'Trắc nghiệm trả lời ngắn':'Tự luận'}</span><div class="tm-count-stepper">${btn('part-step','−',`data-part="${t}" data-delta="-1" aria-label="Giảm số câu ${label}"`)}<input type="number" min="0" max="100" step="1" data-part="${t}" data-kind="count" aria-label="Số câu ${label}" value="${m.parts[t].count}">${btn('part-step','+',`data-part="${t}" data-delta="1" aria-label="Tăng số câu ${label}"`)}</div><span class="tm-times">×</span><input type="number" min="0.05" max="10" step="0.05" data-part="${t}" data-kind="${t==='truefalse'?'statement-points':'points'}" aria-label="${t==='truefalse'?'Điểm mỗi ý':'Điểm mỗi câu'} ${label}" value="${t==='truefalse'?m.parts[t].points/4:m.parts[t].points}"></div>`).join('')}</div><div class="tm-structure-total"><b>Tổng</b><strong data-structure-total>${fmt(partTotal(m))} điểm</strong></div><p class="tm-muted">Đúng/Sai: số câu × 4 ý × điểm mỗi ý = điểm tối đa của cả phần.</p><p class="tm-menu-note">Tham khảo: CV 7991 và cấu trúc đề tốt nghiệp THPT. Cơ cấu cần được tổ chuyên môn xác nhận.</p><p class="tm-menu-note tm-note-box">Thời gian và phạm vi kiểm tra tùy theo môn, số tiết và yêu cầu cần đạt. Bấm Phân bổ lại để áp cơ cấu vào ma trận.</p>`;
}
export function validateRatio(values){const valid=values.length===3&&values.every(v=>v!==''&&v!=null&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=100);const total=values.reduce((a,v)=>a+(Number.isFinite(Number(v))?Number(v):0),0);return {valid:valid&&Math.abs(total-100)<1e-6,total,message:!valid?'Mỗi mức cần là số từ 0 đến 100%.':Math.abs(total-100)>1e-6?`Ba mức đang cộng ${fmt(total)}%, cần 100%.`:''};}
const ratioLabel=values=>values.map((v,i)=>`<span class="tm-ratio-text-${i}">${esc(v??'')}</span>`).join('/');
const ratioBar=values=>{const safe=values.map(v=>Math.max(0,num(v))),total=safe.reduce((a,v)=>a+v,0);return `<div class="tm-ratio-bar" aria-hidden="true">${safe.map((v,i)=>`<i class="tm-ratio-color-${i}" style="flex:${total?v:1}"></i>`).join('')}</div>`;};
export function structureMatches(m){
 const summary=matrixSummary(m);
 return Math.abs(summary.total-10)<.001&&summary.ratios.every((v,i)=>Math.abs(v-Number(m.ratio[i]))<.005)&&validateRatio(m.ratio).valid&&types.every(([t])=>summary.counts[t]===num(m.parts?.[t]?.count))&&m.rows.every(r=>!r.targets.some(num)||Math.abs(point(r)-num(m.parts?.[r.type]?.points))<.001);
}
function statusChips(m){
 const s=matrixSummary(m),matches=structureMatches(m),label=matches?'Khớp cấu trúc':Math.abs(s.total-10)>.001?'Cần chỉnh tổng điểm':s.ratios.some((v,i)=>Math.abs(v-Number(m.ratio[i]))>=.005)?'Lệch tỉ lệ mục tiêu':'Chưa khớp cấu trúc';
 return `<div class="tm-status" aria-label="Tóm tắt ma trận"><span class="tm-status-ratio"><span class="tm-status-meter">${ratioBar(s.ratios)}</span><span>B ${fmt(s.ratios[0])}% · H ${fmt(s.ratios[1])}% · VD ${fmt(s.ratios[2])}%</span><span class="tm-status-target">(mục tiêu ${m.ratio.join('/')})</span></span><span>Tổng ${fmt(s.total)}/10 điểm</span><span class="${matches?'tm-ok':'tm-warning'}" data-tm-structure-status><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${matches?'m4 10 4 4 8-9':'M10 2 1 18h18ZM10 7v5m0 2v1'}"/></svg>${label}</span></div>`;
}
function ratioMenu(m){const validation=validateRatio(m.ratio);return `${ratioBar(m.ratio)}<div class="tm-ratio-cards">${levels.map((l,i)=>`<label class="tm-ratio-card tm-ratio-color-${i}"><span>${l}</span><input type="number" min="0" max="100" step="any" data-tm-field="ratio-${i}" value="${esc(m.ratio[i]??'')}" aria-label="Tỉ lệ ${l}" aria-invalid="${!validation.valid}"></label>`).join('')}</div><div class="tm-presets">${[[40,30,30],[30,40,30],[40,40,20]].map(r=>btn('ratio',r.join('/'),`data-ratio="${r.join(',')}" aria-pressed="${r.every((v,i)=>v===Number(m.ratio[i]))}"`)).join('')}</div><p class="tm-ratio-error" role="status" data-ratio-error ${validation.valid?'hidden':''}>${esc(validation.message)}</p><p class="tm-menu-note">Tính theo điểm. Tham khảo tỉ lệ 40/30/30; phân bổ nguyên câu có thể tạo sai lệch nhỏ so với mục tiêu.</p>`;}
function table(m){
 const used=types.filter(([t])=>m.rows.some(r=>r.type===t));
 const lvls=visibleLevels(m),summary=matrixSummary(m),count=m.rows.reduce((sum,r)=>sum+r.targets.reduce((a,n)=>a+num(n),0),0);
 const counters=Object.fromEntries(types.map(([t])=>[t,0])),positions=new Map();
 m.rows.forEach((r,i)=>r.targets.forEach((n,l)=>{const refs=[];for(let k=0;k<num(n);k++)refs.push('C'+(++counters[r.type]));positions.set(i+'-'+l,refs.join(', '));}));
 const rows=m.rows.map((r,i)=>{
 const total=r.targets.reduce((a,n)=>a+num(n),0)*point(r);
 return `<tr><td>${esc(r.chapter||'Chủ đề')}</td><td>${esc(r.topic)}<small class="tm-row-type">${esc(types.find(t=>t[0]===r.type)?.[1]||'Nhiều lựa chọn')}</small></td>${used.map(([t])=>lvls.map((_,l)=>t===r.type?`<td class="tm-cell tm-level-${l}"><input type="number" min="0" max="100" value="${num(r.targets[l])}" data-row="${i}" data-level="${l}" aria-label="${esc(r.topic)} ${lvls[l]}"><small>${positions.get(i+'-'+l)||''}</small></td>`:'<td class="tm-unused"></td>').join('')).join('')}<td class="tm-point-cell"><input class="tm-number" type="number" inputmode="decimal" min="0.05" max="10" step="0.05" data-row="${i}" data-tm-row-field="points" value="${point(r)}" aria-label="Điểm mỗi câu ${esc(r.topic)}"></td><td>${fmt(total)}</td><td>${fmt(summary.total?total/summary.total*100:0)}</td></tr>`;
 }).join('');
 return `<div class="tm-scroll"><table class="tm-table tm-allocation-table"><thead><tr><th rowspan="2">Chương / chủ đề</th><th rowspan="2">Nội dung / đơn vị kiến thức</th>${used.map(([,label])=>`<th colspan="${lvls.length}">${label}</th>`).join('')}<th rowspan="2">Điểm/câu</th><th rowspan="2">Điểm</th><th rowspan="2">%</th></tr><tr>${used.map(()=>lvls.map((l,i)=>`<th class="tm-level-label-${i}">${l}</th>`).join('')).join('')}</tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="2">Tổng số câu: <span data-tm-total-count>${count}</span></th>${used.map(([t])=>lvls.map((_,l)=>`<th>${m.rows.filter(r=>r.type===t).reduce((a,r)=>a+num(r.targets[l]),0)}</th>`).join('')).join('')}<th></th><th>${fmt(summary.total)}</th><th>${summary.total?100:0}</th></tr><tr><td colspan="2">Số câu theo cấu trúc</td>${used.map(([t])=>`<td colspan="${lvls.length}">${summary.counts[t]||0}/${m.parts?.[t]?.count??summary.counts[t]??0} câu · ${fmt(m.rows.filter(r=>r.type===t).reduce((a,r)=>a+r.targets.reduce((b,n)=>b+num(n),0)*point(r),0))} điểm</td>`).join('')}<td colspan="3">${count} câu · ${fmt(summary.total)} điểm</td></tr></tfoot></table></div><p class="tm-muted">Sửa số trong ô để phân bổ câu. Đúng/Sai đếm theo câu 4 ý; mỗi câu được gán một mức nhận thức. Ô gạch chéo không dùng.</p>`;
}
function controls(m){
 ensureParts(m);const topics=new Set(m.rows.map(requirementKey));
 return `<div class="tm-controls"><div class="tm-control-fields"><b>${esc(m.subject)} · Lớp ${esc(m.grade)}</b>${pop(bookIcon()+`<span data-tm-scope-count>Phạm vi: ${topics.size} nội dung</span>`,scopeMenu(m),'scope')}${pop(`Kì: ${esc(m.term)}`,`<select data-tm-field="term">${terms.map(t=>`<option ${t===m.term?'selected':''}>${t}</option>`).join('')}</select><p class="tm-muted">Đổi kì không tự thay đổi phạm vi kiến thức.</p>`,'term')}${pop(`<span class="tm-summary-muted">Cấu trúc</span> <span data-structure-name>${esc(structureName(m.structure))}</span>`,structureMenu(m),'structure')}${pop(`<span class="tm-summary-muted">Tỉ lệ</span> <span class="tm-ratio-summary" data-ratio-summary>${ratioLabel(m.ratio)}</span>`,ratioMenu(m),'ratio')}${pop(`In trên Word <b>${m.minutes} phút</b>`,`${field('Thời gian (phút)','minutes',m.minutes,'number','min="5" max="300"')}${field('Sở / Phòng GDĐT','department',m.department)}${field('Trường','school',m.school)}`,'print')}</div><div class="tm-control-actions">${btn('distribute','↻ Phân bổ lại')}${btn('generate','Soạn đề theo ma trận','class="tm-primary"')}</div></div>`;
}
const requirementKey=r=>JSON.stringify([r.chapter||'Chủ đề',r.topic]);
function requirementText(m,key,level){return [...new Set(m.rows.filter(r=>requirementKey(r)===key).map(r=>r.requirements?.[level]||'').filter(Boolean))].join('\n');}
const requirementView=(text,level)=>btn('requirement-edit',esc(text||'Bấm để nhập yêu cầu cần đạt'),`class="tm-requirement-view ${text?'':'tm-requirement-empty'}" data-level="${level}" aria-label="Chỉnh yêu cầu cần đạt ${levels[level]||LEVELS[level]}"`);
export function specificationData(m){
 const groups=new Map(),counters=Object.fromEntries(types.map(([t])=>[t,0]));
 m.rows.forEach(r=>{const key=requirementKey(r);if(!groups.has(key))groups.set(key,{key,chapter:r.chapter||'Chủ đề',topic:r.topic,counts:[0,1,2,3].map(()=>({})),refs:[0,1,2,3].map(()=>({}))});const g=groups.get(key);r.targets.forEach((n,level)=>{g.counts[level][r.type]=(g.counts[level][r.type]||0)+num(n);const refs=g.refs[level][r.type]||=[];for(let i=0;i<num(n);i++)refs.push('C'+(++counters[r.type]));});});
 const chapters=new Map();for(const g of groups.values()){g.levels=visibleLevels(m).map((_,i)=>i).filter(i=>Object.values(g.counts[i]).some(num)||requirementText(m,g.key,i));if(!g.levels.length)g.levels=[0];if(!chapters.has(g.chapter))chapters.set(g.chapter,[]);chapters.get(g.chapter).push(g);}
 return [...chapters.values()].flat();
}
function specs(m){
 const groups=specificationData(m),used=types.filter(([t])=>m.rows.some(r=>r.type===t)),chapterSpans=new Map();
 for(const g of groups)chapterSpans.set(g.chapter,(chapterSpans.get(g.chapter)||0)+g.levels.length);
 const renderedChapters=new Set();
 const rows=groups.map(g=>g.levels.map((level,index)=>{const showChapter=!renderedChapters.has(g.chapter);renderedChapters.add(g.chapter);const text=requirementText(m,g.key,level),count=Object.values(g.counts[level]).reduce((a,n)=>a+n,0);return `<tr>${showChapter?`<td rowspan="${chapterSpans.get(g.chapter)}" class="tm-topic-cell">${esc(g.chapter)}</td>`:''}${index===0?`<td rowspan="${g.levels.length}" class="tm-specs-topic">${esc(g.topic)}</td>`:''}<td class="tm-requirement-cell" data-requirement-cell data-group="${esc(g.key)}" data-level="${level}">${requirementView(text,level)}</td><td class="tm-specs-center"><span class="tm-level-pill tm-level-pill-${level}">${levels[level]||LEVELS[level]}</span></td>${used.map(([t])=>`<td class="tm-specs-center tm-specs-count">${g.counts[level][t]?`<span>${g.counts[level][t]}</span><small>${(g.refs[level][t]||[]).join(', ')}</small>`:''}</td>`).join('')}<td class="tm-specs-center tm-specs-total">${count||''}</td></tr>`;}).join('')).join('');
 return `<div class="tm-scroll"><table class="tm-table tm-specification-table"><colgroup><col style="width:17%"><col style="width:16%"><col><col style="width:7%">${used.map(()=>'<col style="width:9%">').join('')}<col style="width:5%"></colgroup><thead><tr><th>CHỦ ĐỀ</th><th>NỘI DUNG</th><th>YÊU CẦU CẦN ĐẠT</th><th class="tm-specs-center">MỨC</th>${used.map(([t,label])=>`<th class="tm-specs-center">${t==='mcq'?'TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN':t==='truefalse'?'TRẮC NGHIỆM ĐÚNG SAI':t==='short'?'TRẮC NGHIỆM TRẢ LỜI NGẮN':label.toLocaleUpperCase('vi-VN')}</th>`).join('')}<th class="tm-specs-center">SỐ CÂU</th></tr></thead><tbody>${rows}</tbody></table></div><p class="tm-muted">Bấm vào yêu cầu cần đạt để chỉnh sửa, sau đó chọn Lưu hoặc Hủy.</p>`;
}
function exams(m,state){const list=state.exams.filter(e=>e.teachingMatrixId===m.id);return `<div class="tm-exams">${list.map(e=>{const result=compareMatrix(m,e);return `<article class="tm-exam"><header>${btn('exam',esc(e.title),`data-id="${esc(e.id)}"`)}<span>${new Date(e.created||e.updated||Date.now()).toLocaleDateString('vi-VN')}</span></header><p>${e.questions.length} câu · ${result.ok?'✓ Khớp ma trận hiện tại':'⚠ Chưa khớp ma trận hiện tại'}</p><label><input type="checkbox" ${result.ok?'checked':''} disabled> Kiểm tra cấu trúc tự động</label>${result.issues.length?`<details><summary>Xem ${result.issues.length} chênh lệch</summary><ul>${result.issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details>`:''}</article>`;}).join('')||'<p class="tm-empty">Chưa có đề dùng ma trận này. Bấm Soạn đề theo ma trận để bắt đầu.</p>'}<p class="tm-muted">Đối chiếu với ma trận hiện tại. Mỗi đề cũng giữ bản ma trận tại thời điểm tạo.</p></div>`;}
export function teachingPage(state){styles();const m=catalog(state).find(x=>x.id===activeId);if(!m)return library(state);return `<section class="tm-page tm-editor-page">${controls(m)}<nav class="tm-tabs" role="tablist">${[['matrix','Ma trận'],['specs','Bản đặc tả'],['exams',`Đề đã soạn (${state.exams.filter(e=>e.teachingMatrixId===m.id).length})`]].map(([id,label])=>btn('tab',label,`data-tab="${id}" role="tab" aria-selected="${tab===id}"`)).join('')}</nav>${statusChips(m)}${tab==='matrix'?table(m):tab==='specs'?specs(m):exams(m,state)}<p class="tm-muted" role="alert" data-tm-error></p></section>`;}
async function save(){const m=selected(activeId);if(m)m.updated=Date.now();const label=document.querySelector('[data-tm-save]');if(label)label.textContent='Đang lưu…';try{await ctx.persist();if(label?.isConnected)label.textContent='✓ Đã lưu';return true;}catch(e){ctx.toast(e.message||'Chưa lưu được ma trận.');if(label?.isConnected)label.textContent='Chưa lưu được — thử lại';return false;}}
function refreshMatrixAfterInput(root,m){
 const scopeCount=root.querySelector('[data-tm-scope-count]');
 if(scopeCount)scopeCount.textContent=`Phạm vi: ${new Set(m.rows.map(requirementKey)).size} nội dung`;
 const status=root.querySelector('.tm-status');
 if(status)status.outerHTML=statusChips(m);
 if(tab==='specs'){
  const specsArea=root.querySelector('.tm-specification-table')?.closest('.tm-scroll');
  if(specsArea){
   const template=document.createElement('template');
   template.innerHTML=specs(m);
   specsArea.replaceWith(template.content.querySelector('.tm-scroll'));
  }
  return;
 }
 const allocation=root.querySelector('.tm-allocation-table');
 if(!allocation)return;
 const template=document.createElement('template');
 template.innerHTML=table(m);
 const next=template.content.querySelector('.tm-allocation-table');
 allocation.tFoot.replaceWith(next.tFoot);
 // Giữ nguyên ô đang nhập để cập nhật mà không làm mất con trỏ.
 for(const [i,row] of Array.from(allocation.tBodies[0].rows).entries()){
  for(const [j,cell] of Array.from(row.cells).entries()){
   const incoming=next.tBodies[0].rows[i].cells[j];
   if(!cell.querySelector('input'))cell.innerHTML=incoming.innerHTML;
   else if(cell.classList.contains('tm-cell'))cell.querySelector('small').textContent=incoming.querySelector('small').textContent;
  }
 }
}
function refreshRatioUI(m){
 const status=document.querySelector('.tm-status');if(status)status.outerHTML=statusChips(m);
 const menu=document.querySelector('[data-tm-menu="ratio"]');if(!menu)return;
 const result=validateRatio(m.ratio),error=menu.querySelector('[data-ratio-error]');error.textContent=result.message;error.hidden=result.valid;
 menu.querySelectorAll('[data-tm-field^="ratio-"]').forEach(n=>n.setAttribute('aria-invalid',String(!result.valid)));
 menu.querySelector('[data-ratio-summary]').innerHTML=ratioLabel(m.ratio);
 menu.querySelector('.tm-ratio-bar').outerHTML=ratioBar(m.ratio);
 menu.querySelectorAll('[data-ratio]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.ratio.split(',').every((v,i)=>Number(v)===Number(m.ratio[i])))));
}
function refreshStructureUI(m){
 const status=document.querySelector('.tm-status');if(status)status.outerHTML=statusChips(m);
 const menu=document.querySelector('[data-tm-menu="structure"]');if(!menu)return;
 menu.querySelector('[data-structure-total]').textContent=fmt(partTotal(m))+' điểm';
 menu.querySelector('[data-structure-name]').textContent=structureName(m.structure);
 menu.querySelectorAll('[data-structure]').forEach(n=>{const active=n.dataset.structure===m.structure;n.setAttribute('aria-pressed',String(active));n.querySelector('.tm-option-check').textContent=active?'✓':'';});
}
let menuDismissBound=false;
export function mountTeachingPage(context){
 ctx=context;
 if(!menuDismissBound){document.addEventListener('click',event=>{document.querySelectorAll('.tm-controls details[open],.tm-download details[open]').forEach(menu=>{if(!menu.contains(event.target))menu.open=false;});},true);document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.tm-controls details[open],.tm-download details[open]').forEach(menu=>{menu.open=false;menu.querySelector('summary')?.focus();});});menuDismissBound=true;}
 const title=document.querySelector('.tm-document-header [data-tm-field=title]');
 if(title){const measure=document.createElement('canvas').getContext('2d');const resize=()=>{measure.font=getComputedStyle(title).font;title.style.setProperty('--tm-title-width',Math.ceil(measure.measureText(title.value||'Tên ma trận').width)+20+'px');};resize();title.addEventListener('input',resize);}
 title?.addEventListener('change',async()=>{selected(activeId).title=title.value;await save();});
 const root=document.querySelector('.tm-page');
 root?.addEventListener('keydown',event=>{if(!event.target.matches('[data-requirement-draft]'))return;const action=event.key==='Escape'?'tm-requirement-cancel':event.key==='Enter'&&(event.ctrlKey||event.metaKey)?'tm-requirement-save':null;if(action){event.preventDefault();event.stopPropagation();void handleTeachingAction(action,event.target);}});
 root?.addEventListener('input',event=>{const n=event.target,m=selected(activeId);if(!m)return;
  if(n.dataset.tmField?.startsWith('ratio-')){m.ratio[Number(n.dataset.tmField.slice(-1))]=n.value===''?'':Number(n.value);refreshRatioUI(m);}
  if(n.dataset.part&&n.dataset.kind){const kind=n.dataset.kind;m.parts[n.dataset.part][kind==='count'?'count':'points']=kind==='statement-points'?num(n.value)*4:num(n.value);m.structure='custom';refreshStructureUI(m);}
  const row=m.rows[Number(n.dataset.row)];
  if(row&&n.dataset.level!=null){
   row.targets[Number(n.dataset.level)]=Math.max(0,Math.min(100,Math.floor(num(n.value))));
   refreshMatrixAfterInput(root,m);
  }else if(row&&['topic','chapter'].includes(n.dataset.tmRowField)){
   row[n.dataset.tmRowField]=n.value;
   refreshMatrixAfterInput(root,m);
  }
 });
 root?.addEventListener('change',async event=>{const n=event.target,m=selected(activeId);if(!m||n.matches('[data-requirement-draft]'))return;try{
  if(n.dataset.tmField){const key=n.dataset.tmField;if(key.startsWith('ratio-')){m.ratio[Number(key.slice(-1))]=n.value===''?'':Number(n.value);refreshRatioUI(m);}else m[key]=n.type==='number'?num(n.value):n.value;}
  else if(n.dataset.part&&n.dataset.kind){const kind=n.dataset.kind,value=num(n.value);m.parts[n.dataset.part][kind==='count'?'count':'points']=kind==='count'?Math.max(0,Math.min(100,Math.floor(value))):kind==='statement-points'?Math.max(.05,value)*4:Math.max(.05,value);n.value=kind==='count'?m.parts[n.dataset.part].count:kind==='statement-points'?m.parts[n.dataset.part].points/4:m.parts[n.dataset.part].points;m.structure='custom';refreshStructureUI(m);}
  else if(n.dataset.row!=null){const r=m.rows[Number(n.dataset.row)];if(n.dataset.level!=null)r.targets[Number(n.dataset.level)]=Math.max(0,Math.min(100,Math.floor(num(n.value))));else if(n.dataset.requirement!=null){r.requirements||=['','',''];r.requirements[Number(n.dataset.requirement)]=n.value;}else if(n.dataset.tmRowField)r[n.dataset.tmRowField]=n.type==='number'?Math.max(.05,num(n.value)):n.value;}
  if(await save()){if(n.tagName==='TEXTAREA'||n.closest('.tm-pop')||n.dataset.tmField==='title')return;ctx.render();}
 }catch(e){ctx.toast(e.message);}});
}
export async function handleTeachingAction(action,n){
 if(!action.startsWith('tm-')&&!['teaching-matrix-new','teaching-matrix-open'].includes(action))return false;
 try{const list=catalog(ctx.state);let m=selected(activeId);
 switch(action){
 case 'tm-requirement-edit':{const cell=n.closest('[data-requirement-cell]'),level=Number(cell.dataset.level),text=requirementText(m,cell.dataset.group,level);cell.innerHTML=`<textarea data-requirement-draft aria-label="Sửa yêu cầu cần đạt" maxlength="20000" rows="5">${esc(text)}</textarea><div class="tm-requirement-actions">${btn('requirement-save','Lưu','class="tm-requirement-save"')}${btn('requirement-cancel','Hủy')}</div>`;cell.querySelector('textarea').focus({preventScroll:true});break;}
 case 'tm-requirement-save':{const cell=n.closest('[data-requirement-cell]'),input=cell.querySelector('[data-requirement-draft]'),level=Number(cell.dataset.level),value=input.value;const saveButton=cell.querySelector('[data-action=tm-requirement-save]');if(saveButton.disabled)break;saveButton.disabled=true;for(const r of m.rows.filter(r=>requirementKey(r)===cell.dataset.group)){r.requirements||=['','',''];r.requirements[level]=value;}if(await save()){cell.innerHTML=requirementView(value,level);cell.querySelector('button').focus({preventScroll:true});}else saveButton.disabled=false;break;}
 case 'tm-requirement-cancel':{const cell=n.closest('[data-requirement-cell]'),level=Number(cell.dataset.level);cell.innerHTML=requirementView(requirementText(m,cell.dataset.group,level),level);cell.querySelector('button').focus({preventScroll:true});break;}
 case 'teaching-matrix-new':case 'tm-new':m={id:randomUUID(),title:'Ma trận mới',subject:'Toán',grade:'11',term:terms[0],minutes:90,ratio:[40,30,30],structure:'graduation',rows:[{chapter:'Chương I',topic:'Nội dung mới',type:'mcq',points:.25,targets:[1,0,0,0],requirements:['','','']}]};ensureParts(m);m.parts={mcq:{count:12,points:.25},truefalse:{count:4,points:1},short:{count:6,points:.5},essay:{count:0,points:1}};distribute(m);list.push(m);activeId=m.id;tab='matrix';await save();ctx.render();break;
 case 'teaching-matrix-open':case 'tm-import':{const source=ctx.state.exams.find(e=>e.id===n.dataset.id);if(!source)throw Error('Không tìm thấy đề nguồn.');m=fromExam(source);list.push(m);activeId=m.id;tab='matrix';await save();ctx.render();break;}
 case 'tm-delete':{const target=selected(n.dataset.id);if(!target)break;if(!window.confirm('Xóa ma trận “'+target.title+'”? Các đề đã soạn vẫn được giữ lại.'))break;const index=list.indexOf(target);list.splice(index,1);if(activeId===target.id)activeId=null;if(!await save()){list.splice(index,0,target);break;}ctx.render();break;}
 case 'tm-open':activeId=n.dataset.id;tab='matrix';ctx.render();break;
 case 'tm-back':activeId=null;ctx.render();break;
 case 'tm-tab':tab=n.dataset.tab;ctx.render();break;
 case 'tm-add':m.rows.push({chapter:'Chủ đề mới',topic:'Nội dung mới',type:'mcq',points:.25,targets:[0,0,0,0],requirements:['','','']});await save();ctx.render();break;
 case 'tm-remove':m.rows.splice(Number(n.dataset.row),1);await save();ctx.render();break;
 case 'tm-ratio':m.ratio=n.dataset.ratio.split(',').map(Number);document.querySelectorAll('[data-tm-field^=ratio-]').forEach(input=>input.value=m.ratio[Number(input.dataset.tmField.slice(-1))]);refreshRatioUI(m);await save();break;
 case 'tm-structure':m.structure=n.dataset.structure;m.parts=presetParts(m.structure);document.querySelector('[data-tm-menu=structure] .tm-pop').innerHTML=structureMenu(m);refreshStructureUI(m);await save();break;
 case 'tm-part-step':{const part=m.parts[n.dataset.part];part.count=Math.max(0,Math.min(100,part.count+Number(n.dataset.delta)));document.querySelector(`[data-part="${n.dataset.part}"][data-kind=count]`).value=part.count;m.structure='custom';refreshStructureUI(m);await save();break;}
 case 'tm-distribute':if(!validateRatio(m.ratio).valid)throw Error(validateRatio(m.ratio).message);{const allocation=distribute(m);await save();ctx.render();if(allocation.notice)ctx.toast(allocation.notice);}break;
 case 'tm-exam':ctx.openExam(n.dataset.id);break;
 case 'tm-export':await downloadMatrix(m,n.dataset.format||'docx',n.dataset.section||'all');break;
 case 'tm-generate':{if(n.disabled)return true;n.disabled=true;try{if(!m.rows.length||!generationRows(m).length)throw Error('Ma trận chưa có câu nào.');if(m.rows.some(r=>!r.topic.trim()))throw Error('Nhập đủ nội dung cho các dòng ma trận.');if(Math.abs(matrixSummary(m).total-10)>.001)throw Error('Cần phân bổ đủ 10 điểm trước khi soạn đề.');if(!validateRatio(m.ratio).valid)throw Error(validateRatio(m.ratio).message);validateMatrixRows(generationRows(m));if(!await save())return true;await ctx.generate({...clone(m),generationMatrix:generationRows(m)});}finally{if(n.isConnected)n.disabled=false;}break;}
 }return true;}catch(e){ctx.toast(e.message||'Chưa thực hiện được thao tác.');return true;}
}
