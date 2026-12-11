import {examRequestDefaults} from './subject-profiles.js';
import {mountChatFeedback} from './assets/chat-feedback.js';
import {esc, LEVELS, QUESTION_TYPES, MAX_MATRIX_QUESTIONS, validateMatrixRows, clone, uid} from './core.js';
import {richTextHTML} from './math-content.js';
import {
 openMatrixSynthesis,
 isAutoPilotEnabled,
 setAutoPilotEnabled,
 parseAutoCreateSse,
 renderAutoCreateCardHTML,
 streamAutoCreateExam,
 runAutoCreateExam as runAutoCreateExamCore,
 matrixFailureMessage,
 parseProposalSse,
 formatProviderDisplayLabel,
 formatFallbackReasonLabel,
 createProposalTelemetryState,
 reduceProposalSseState,
 renderLiveTelemetryHTML,
 renderLivePaperPreviewHTML,
 normalizePreviewQuestion,
 mergePreviewQuestions,
 clearCheckingPreviewQuestions,
 cancelMatrixJob,
 streamProposalEvents,
 sanitizeMatrixRowForBackend,
 validateProposalTargetStillCurrent,
 buildMatrixActionDraft,
 applyApprovedMatrixAction,
 renderMatrixActionApprovalModalHTML,
} from './matrix-synthesis.js';
import {flushEditor} from './editor.js';
import {workspaceHeaders} from './storage.js';
import {summarizeReverseMatrixReport, rowFlagForReverseReport, reverseMatrixWarningBannerHTML} from './reference.js';
export {
 summarizeReverseMatrixReport,
 rowFlagForReverseReport,
 reverseMatrixWarningBannerHTML,
 isAutoPilotEnabled,
 setAutoPilotEnabled,
 parseAutoCreateSse,
 renderAutoCreateCardHTML,
 streamAutoCreateExam,
 parseProposalSse,
 formatProviderDisplayLabel,
 formatFallbackReasonLabel,
 createProposalTelemetryState,
 reduceProposalSseState,
 renderLiveTelemetryHTML,
 renderLivePaperPreviewHTML,
 normalizePreviewQuestion,
 mergePreviewQuestions,
 clearCheckingPreviewQuestions,
 cancelMatrixJob,
 streamProposalEvents,
 sanitizeMatrixRowForBackend,
 validateProposalTargetStillCurrent,
 buildMatrixActionDraft,
 applyApprovedMatrixAction,
 renderMatrixActionApprovalModalHTML,
};

const MATRIX_TYPE_ALIASES={
 mcq:'mcq',
 multiple_choice:'mcq',
 truefalse:'truefalse',
 true_false:'truefalse',
 short:'short',
 short_answer:'short',
 essay:'essay',
};
const normalizeMatrixType=raw=>MATRIX_TYPE_ALIASES[String(raw||'mcq').trim().toLowerCase()]||'mcq';
const normalizeChoiceGroup=raw=>String(raw||'').normalize('NFC').trim();
const flows=new Map(),restoring=new Set(),reverseReports=new Map();
let latestChatContext=null,autoCreateListenerBound=false;
export const matrixChatRunning=c=>flows.get(c.exam().id)?.phase==='running';
export const isMatrixRequest=text=>{
 const clean=String(text||'').normalize('NFC');
 return !/^(?:giải thích|hướng dẫn|tại sao|cách)\b/iu.test(clean)&&/(?:soạn|tạo|sinh|gen|làm)\b/iu.test(clean)&&/ma\s*trận/iu.test(clean);
};

export async function runAutoCreateExam(ctx,promptText,opts={}){
 flushEditor();
 if(typeof document!=='undefined')document.querySelector('#dialog')?.close?.();
 return runAutoCreateExamCore(ctx,promptText,{
  ...opts,
  onOpenManualMatrix:opts.onOpenManualMatrix||((targetCtx,req)=>openMatrixChat(targetCtx,{request:req,manual:true})),
 });
}

export function setReverseMatrixReport(examId,revision,report){
 if(!examId)return;
 if(!report)reverseReports.delete(examId);
 else reverseReports.set(examId,{revision,report});
}

export function getReverseMatrixReport(examId,revision){
 const entry=reverseReports.get(examId);
 if(!entry)return null;
 if(revision!=null&&entry.revision!==revision)return null;
 return entry.report;
}

export function clearReverseMatrixReport(examId){
 if(examId)reverseReports.delete(examId);
}

/** Gọi backend lập ma trận ngược và lưu báo cáo cảnh báo theo phiên bản đề. */
export async function requestReverseMatrix(exam){
 if(!exam?.id)throw Error('Chưa có đề đang mở để lập ma trận.');
 const resp=await fetch(`/api/exams/${encodeURIComponent(exam.id)}/reverse-matrix`,{
  method:'POST',
  headers:{'Content-Type':'application/json',...workspaceHeaders()},
  body:JSON.stringify({exam,baseRevision:exam.revision}),
 });
 const res=await resp.json();
 if(!resp.ok)throw Error(res.error||res.detail?.message||'Chưa lập được ma trận ngược.');
 setReverseMatrixReport(exam.id,exam.revision,res);
 return res;
}

export function matrixRowsFromForm(form){
 const ptFields=val=>{
  if(val==='')return {};
  const n=Number(val);
  return Number.isInteger(Math.round(n*100)/25)?{pointsQ4:Math.round(n*4)}:{points:Math.round(n*100)/100};
 };
 const rows=[...form.querySelectorAll('[data-chat-matrix-row]')].map(row=>{
  const lvlInputs=[...row.querySelectorAll('[name=level-points]')];
  const grp=normalizeChoiceGroup(row.querySelector('[name=choiceGroup]')?.value);
  const chapter=row.querySelector('[name=chapter]')?.value?.normalize('NFC').trim();
  const scoringMode=row.querySelector('[name=scoringMode]')?.value?.trim();
  const kind=normalizeMatrixType(row.querySelector('[name=type]')?.value||'mcq');
  const targets=[...row.querySelectorAll('[name=target]')].map(n=>Number(n.value));
  let requirements,subLevels;
  try{
   const imported=row.querySelector('[name=subLevelsJson]')?.value;
   if(kind==='truefalse'&&imported){
    const plan=JSON.parse(imported);
    if(targets.every((count,i)=>count===Number(plan.targets[i]||0)))subLevels=plan.subLevels;
   }
   const rawReq=row.querySelector('[name=requirementsJson]')?.value;
   if(rawReq)requirements=JSON.parse(rawReq);
  }catch{}
  const lvlVals=lvlInputs.map(n=>n.value===''?null:Number(n.value));
  const useDecLvl=lvlInputs.length&&lvlVals.some(v=>v!=null&&!Number.isInteger(Math.round(v*100)/25));
  return {
   topic:row.querySelector('[name=topic]').value.normalize('NFC').trim(),
   ...(chapter?{chapter}:{}),
   type:kind,
   ...(grp?{choiceGroup:grp}:{}),
   ...(scoringMode?{scoringMode}:{}),
   ...(Array.isArray(requirements)?{requirements}:{}),
   ...(Array.isArray(subLevels)?{subLevels}:{}),
   ...(!lvlInputs.length?ptFields(row.querySelector('[name=points]')?.value||''):{}),
   targets,
   ...(lvlInputs.length?(useDecLvl?{pointsByLevel:lvlVals.map(v=>v==null?null:Math.round(v*100)/100)}:{pointsByLevelQ4:lvlVals.map(v=>v==null?null:Math.round(v*4))}):{}),
  };
 });
 validateMatrixRows(rows);
 const picker=form.querySelector('[name=matrix-choice-group]');
 if(!picker||picker.value==='__all__')return rows;
 if(!picker.value)throw Error('Chọn một nhánh tự chọn để sinh.');
 const pickerKey=normalizeChoiceGroup(picker.value).toLocaleLowerCase('vi-VN');
 const selected=rows.filter(row=>!row.choiceGroup||normalizeChoiceGroup(row.choiceGroup).toLocaleLowerCase('vi-VN')===pickerKey);
 validateMatrixRows(selected);
 return selected;
}

function clearPendingPaper(flow){
 const scroll=flow.pendingPaper?.parentElement;flow.pendingPaper?.remove();flow.pendingPaper=null;
 if(!flow.paper)scroll?.classList.remove('matrix-preview-active');
}
function syncPendingPaperPreview(flow){
 const paper=flow?.pendingPaper;
 if(!paper)return;
 const host=paper.querySelector('[data-paper-live-preview]');
 const lines=paper.querySelector('.matrix-writing-lines');
 if(!host)return;
 const liveHtml=renderLivePaperPreviewHTML(flow.telemetry);
 host.innerHTML=liveHtml;
 host.hidden=!liveHtml;
 if(lines)lines.hidden=Boolean(liveHtml)||paper.dataset.phase==='error';
}
function showPendingPaper(c,flow,phase){
 const scroll=document.querySelector('.paper-scroll');if(!scroll)return;
 ensureMatrixWorkbenchStyles();
 if(!document.getElementById('matrix-quick-style')){const style=document.createElement('style');style.id='matrix-quick-style';style.textContent=`
.matrix-quick-session .matrix-session-head,.matrix-quick-session #matrix-request-settings{display:none!important}.matrix-quick-session{border:0;background:transparent;padding:8px 0}.matrix-quick-session #matrix-result-details>summary{font-size:12px;color:var(--ink-muted,#52606d)}.matrix-quick-session #matrix-status{font-size:14px;line-height:1.55;color:var(--ink,#1f2933);background:transparent;border:0;padding:8px 0}.matrix-quick-session .matrix-live-steps{padding:0;list-style:none}.matrix-quick-session .matrix-step{font-size:14px;line-height:1.5;padding:6px 0;color:var(--ink,#1f2933)}.matrix-quick-session .matrix-step-num{font-size:0!important;border:0!important;background:transparent!important}.matrix-quick-session .is-done .matrix-step-num:after{content:'✓';font-size:16px;color:var(--ok,#078e80)}.matrix-quick-session .is-active .matrix-step-num:after{content:'';display:block;width:14px;height:14px;border:2px solid #c7daf0;border-top-color:#3986df;border-radius:50%;animation:matrix-writing-spin 1s linear infinite}.matrix-writing-paper{min-height:850px;box-sizing:border-box;max-width:100%;background:#ffffff;color:#1a2b3c}.matrix-writing-message{display:flex;align-items:center;gap:10px;color:#475569;font:16px/1.6 "Segoe UI",Arial,sans-serif;margin:30px 0}.matrix-writing-dot{height:8px;width:8px;border-radius:50%;background:var(--accent);animation:matrix-writing-pulse 1.6s ease-in-out infinite}.matrix-writing-lines{display:grid;gap:12px;max-width:70%;opacity:.4;margin-top:26px}.matrix-writing-lines i{height:8px;background:#cbd5e1;border-radius:6px;animation:matrix-writing-pulse 1.6s ease-in-out infinite}.matrix-writing-lines i:nth-child(2){width:85%}.matrix-writing-lines i:nth-child(3){width:62%}.matrix-writing-paper[data-phase=error] .matrix-writing-dot,.matrix-writing-paper[data-phase=error] .matrix-writing-lines{display:none}@keyframes matrix-writing-spin{to{transform:rotate(360deg)}}@keyframes matrix-writing-pulse{50%{opacity:.35}}@media(prefers-reduced-motion:reduce){.matrix-writing-dot,.matrix-writing-lines i,.matrix-quick-session .is-active .matrix-step-num:after{animation:none}}`;
 style.textContent+='.matrix-chat-session.matrix-quick-session{border:0!important;background:transparent!important;box-shadow:none;padding:8px 0!important}.matrix-chat-session.matrix-quick-session .matrix-step{border:0!important;background:transparent!important;box-shadow:none;padding:5px 0!important;margin:0}.matrix-quick-session .matrix-live-steps{gap:3px!important}.matrix-quick-session #matrix-status{margin:8px 0!important}';
 document.head.append(style);}
 if(!flow.pendingPaper){const paper=document.createElement('article');paper.className='matrix-document-preview matrix-writing-paper';paper.setAttribute('aria-label','Đề đang được soạn');paper.innerHTML='<p class="matrix-writing-message" role="status"><i class="matrix-writing-dot" aria-hidden="true"></i><span></span></p><div class="matrix-writing-lines" aria-hidden="true"><i></i><i></i><i></i></div><div class="matrix-paper-live-host" data-paper-live-preview hidden></div>';flow.pendingPaper=paper;}
 if(flow.pendingPaper.dataset.phase!==phase)flow.pendingPaper.dataset.phase=phase;
 const message=phase==='error'?'Chưa soạn xong. Xem thông báo trong trợ lý.':phase==='running'?'Đang soạn đề theo ma trận…':'Bắt đầu soạn đề…',label=flow.pendingPaper.querySelector('.matrix-writing-message span');if(label.textContent!==message)label.textContent=message;
 syncPendingPaperPreview(flow);
 scroll.classList.add('matrix-preview-active');if(!scroll.contains(flow.pendingPaper))scroll.append(flow.pendingPaper);
 fitPreviewPaper(flow,scroll);
}
function fitPreviewPaper(flow,scroll){
 const fit=()=>{const paper=flow.paper||flow.pendingPaper;if(!paper?.isConnected)return;const css=getComputedStyle(scroll),available=scroll.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-4;paper.style.zoom=String(Math.max(.2,Math.min(1,available/(210*96/25.4))));};
 if(flow.previewScroll!==scroll){flow.previewObserver?.disconnect();flow.previewScroll=scroll;flow.previewObserver=new ResizeObserver(fit);flow.previewObserver.observe(scroll);}
 fit();
}
function clearPreview(flow){
 flow.previewObserver?.disconnect();flow.previewScroll=null;
 clearPendingPaper(flow);
 flow.paper?.parentElement?.classList.remove('matrix-preview-active');
 const node=flow.paper?.querySelector('#matrix-preview');
 if(node){flow.root.append(node);node.innerHTML='';}
 flow.paper?.remove();flow.paper=null;
}

function presentPreview(c,flow,node){
 clearPendingPaper(flow);
 const exam=c.getState().exams.find(e=>e.id===flow.examId);
 if(!flow.paper){
  const paper=document.createElement('article');paper.className='matrix-document-preview';
  paper.setAttribute('aria-label','Đề xuất AI chưa lưu');
  paper.innerHTML=`<div class="matrix-preview-banner"><b>Đề xuất chưa lưu</b><span>Đọc bộ câu rồi chọn ✓ hoặc ✕ trong chat.</span></div><header><p>${esc(exam.school||'')}</p><h2>${esc(exam.title)}</h2><p>${esc(exam.subject)} · Lớp ${esc(exam.grade)}</p></header>`;
  flow.paper=paper;
 }
 flow.paper.append(node);
 node.querySelectorAll('[data-matrix-question]').forEach(section=>{section.style.cssText='';});
 mountMatrixChat(c);
 if(c.exam().id===flow.examId)document.querySelector('.paper-scroll')?.scrollTo({top:0});
}


function quickPlanForm(c,flow){
 const defaults=examRequestDefaults(flow.request||'',c.exam());
 flow.phase='plan';
 flow.root.innerHTML=`<h3>Để trợ lý đề xuất một đề phù hợp</h3><p>Trợ lý tự chọn số câu, dạng câu và thời gian theo môn/lớp. Thầy cô xem gợi ý trước khi sinh, có thể đổi nếu muốn.</p><form class="quick-exam-plan"><label>Yêu cầu<textarea name="request" maxlength="4000" required>${esc(flow.request||'Soạn đề có đáp án và barem')}</textarea></label><p class="quick-plan-context">${esc(defaults.subject)} · Lớp ${esc(defaults.grade)}${defaults.count?' · '+esc(defaults.count)+' câu/ý theo yêu cầu':''}${defaults.minutes?' · '+esc(defaults.minutes)+' phút':''}</p><details class="quick-plan-options"><summary>Tùy chỉnh yêu cầu (không bắt buộc)</summary><div class="quick-plan-fields"><label>Môn<input name="subject" required maxlength="100" value="${esc(defaults.subject)}"></label><label>Lớp<input name="grade" type="number" min="1" max="12" required value="${esc(defaults.grade)}"></label><label>Phạm vi / học kì<select name="term">${['cuối kì (chưa nêu học kì)','cuối học kì I','cuối học kì II','cả năm','ôn tập theo yêu cầu'].map(x=>`<option ${x===defaults.term?'selected':''}>${x}</option>`).join('')}</select></label><label>Số câu/ý<input name="count" type="number" min="1" max="${MAX_MATRIX_QUESTIONS}" placeholder="Trợ lý đề xuất" value="${defaults.count}"></label><label>Thời gian (phút)<input name="minutes" type="number" min="5" max="300" placeholder="Trợ lý đề xuất" value="${defaults.minutes}"></label><label>Dạng câu<select name="types">${[['','Trợ lý chọn phù hợp'],['mcq,essay','Trắc nghiệm và tự luận'],['essay','Chỉ tự luận'],['mcq','Chỉ nhiều lựa chọn'],['truefalse','Chỉ đúng–sai'],['short','Chỉ trả lời ngắn']].map(([v,label])=>`<option value="${v}" ${v===defaults.types?'selected':''}>${label}</option>`).join('')}</select></label></div><p class="hint">Để trống số câu/thời gian nếu chưa biết. Ghi thêm bộ sách, chủ đề hoặc yêu cầu của trường nếu có.</p></details><label><input name="consent" type="checkbox" required> Cho phép gửi yêu cầu này tới AI đã kết nối.</label><p role="alert"></p><button class="primary" type="submit">Đề xuất đề phù hợp</button><button type="button" data-use-file>Tôi có file ma trận</button><details><summary>Tự lập cơ cấu (tùy chọn)</summary><button type="button" data-manual>Lập / sửa ma trận thủ công</button></details></form>`;
 const form=flow.root.querySelector('form');
 form.querySelector('[data-use-file]').onclick=()=>{flow.forceFile=true;matrixForm(c,flow);flow.root.querySelector('.matrix-file-import').open=true;};
 form.querySelector('[data-manual]').onclick=()=>matrixForm(c,flow);
 form.onsubmit=async event=>{event.preventDefault();event.stopPropagation();const button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;const error=form.querySelector('[role=alert]');error.textContent='Đang đề xuất số câu, dạng câu và thời gian phù hợp…';try{
  const data=Object.fromEntries(new FormData(form));data.grade=Number(data.grade);for(const key of ['count','minutes'])data[key]=data[key]?Number(data[key]):null;data.types=data.types?data.types.split(','):null;data.consent=form.elements.consent.checked;
  const response=await fetch('/api/ai/exam-plan',{method:'POST',headers:{'Content-Type':'application/json',...workspaceHeaders()},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw Error(result.error||'Chưa đề xuất được cơ cấu.');
  if(c.exam().id!==flow.examId||!form.isConnected)throw Error('Đã chuyển đề hoặc đóng yêu cầu.');
  flow.request=data.request;flow.rows=result.matrix;flow.metadata=result.metadata;flow.notes=result.notes;flow.autoPreview=true;matrixForm(c,flow);
 }catch(e){error.textContent=e.message;}finally{button.disabled=false;}};
}

export function buildMatrixPlanOverviewHTML({rows,notes='',reverseReport=null}){
 const safeRows=Array.isArray(rows)?rows:[];
 const formatPreviewPt=v=>{
  const n=Number(v);
  if(!Number.isFinite(n)||n<=0)return '';
  return n.toFixed(2).replace('.',',')+'đ';
 };
 const stripTopicPointTag=t=>String(t??'').replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*đ(?:\s*·\s*#\d+)?\s*\)\s*$/iu,'').trim();
 const sumTargets=r=>(r.targets||[]).reduce((a,b)=>a+(Number(b)||0),0);
 const commonQ=safeRows.filter(r=>!(r.choiceGroup||'').trim()).reduce((n,r)=>n+sumTargets(r),0);
 const trackGroups=[...new Set(safeRows.map(r=>(r.choiceGroup||'').trim()).filter(Boolean))];
 const trackMaxQ=trackGroups.length?Math.max(...trackGroups.map(g=>safeRows.filter(r=>(r.choiceGroup||'').trim()===g).reduce((n,r)=>n+sumTargets(r),0))):0;
 const effCount=commonQ+trackMaxQ;
 return `<h4>Cơ cấu đề xuất · ${effCount} câu/ý · 10 điểm</h4><p>${esc(notes||'Xem lại chủ đề, mức và điểm trước khi dùng.')}</p><div class="matrix-overview-scroll"><table><thead><tr><th>Chủ đề / dạng câu</th>${LEVELS.map((x,i)=>`<th title="${x}" aria-label="${x}">${['NB','TH','VD','VDC'][i]}</th>`).join('')}</tr></thead><tbody>${safeRows.map(r=>{
  const flag=rowFlagForReverseReport(reverseReport,r);
  const flagTag=flag?` <span class="pill warn matrix-row-flag" data-row-flag="${flag.pointConflict?'pointConflict':'needsReview'}">${esc(flag.label)}</span>`:'';
  const cellPts=LEVELS.map((_,i)=>{
   const pts=r.pointsByLevelQ4?r.pointsByLevelQ4[i]/4:r.pointsByLevel?r.pointsByLevel[i]:r.pointsQ4!=null?r.pointsQ4/4:r.points;
   return (r.targets?.[i])&&pts?pts:null;
  });
  const hasCellPts=cellPts.some(Boolean);
  const displayTopic=hasCellPts?(stripTopicPointTag(r.topic)||r.topic):r.topic;
  return `<tr><td>${esc(displayTopic)}${r.choiceGroup?` <small>[${esc(r.choiceGroup)}]</small>`:''}${flagTag}<small style="display:block">${esc(QUESTION_TYPES[r.type||'mcq'])}</small></td>${LEVELS.map((_,i)=>{
   const ptText=cellPts[i]!=null?formatPreviewPt(cellPts[i]):'';
   return `<td>${r.targets?.[i]||0}${ptText?`<small style="display:block">${esc(ptText)}</small>`:''}</td>`;
  }).join('')}</tr>`;
 }).join('')}</tbody></table></div><p class="hint">NB: Nhận biết · TH: Thông hiểu · VD: Vận dụng · VDC: Vận dụng cao. Điểm ghi dưới số câu là điểm mỗi câu.</p>`;
}

function matrixForm(c,flow){
 flow.controller?.abort?.();flow.controller=null;flow.phase='plan';flow.dock?.remove();flow.dock=null;
 const exam=c.getState().exams.find(e=>e.id===flow.examId);
 const rows=flow.rows||(exam.matrix?.length?exam.matrix:[{topic:'',targets:[2,1,1,0]}]);
 const reverseReport=flow.reverseReport||getReverseMatrixReport(flow.examId,exam?.revision);
 const reverseBannerHTML=reverseMatrixWarningBannerHTML(reverseReport);
 const groups=new Map(rows.filter(row=>row.choiceGroup?.trim()).map(row=>{const name=normalizeChoiceGroup(row.choiceGroup);return [name.toLocaleLowerCase('vi-VN'),name];}));
 const choiceHTML=groups.size>1?`<label>Nhánh tự chọn để sinh<select name="matrix-choice-group"><option value="__all__">Cả ${groups.size} nhánh (${[...groups.values()].join(' + ')})</option>${[...groups].map(([key,name])=>`<option value="${esc(key)}">${esc(name)}</option>`).join('')}</select></label>`:'';
 const rowHTML=row=>{
  const ptVal=row.pointsQ4!=null?row.pointsQ4/4:(row.points??'');
  const lvlPts=row.pointsByLevelQ4||row.pointsByLevel;
  const lvlScale=row.pointsByLevelQ4?4:1;
  const rowType=normalizeMatrixType(row.type);
  const rowGroup=normalizeChoiceGroup(row.choiceGroup);
  const flag=rowFlagForReverseReport(reverseReport,row);
  const flagBadge=flag?` <span class="pill warn matrix-row-flag" data-row-flag="${flag.pointConflict?'pointConflict':'needsReview'}">${esc(flag.label)}</span>`:'';
  const hiddenMeta=`${row.chapter?`<input type="hidden" name="chapter" value="${esc(row.chapter)}">`:''}${row.scoringMode?`<input type="hidden" name="scoringMode" value="${esc(row.scoringMode)}">`:''}${Array.isArray(row.requirements)?`<input type="hidden" name="requirementsJson" value="${esc(JSON.stringify(row.requirements))}">`:''}`;
  const subLevels=row.subLevels||row.statementLevels;
  const itemPlan=Array.isArray(subLevels)?`<input type="hidden" name="subLevelsJson" value="${esc(JSON.stringify({targets:row.targets,subLevels}))}">`:'';
  return `<fieldset data-chat-matrix-row>${hiddenMeta}${itemPlan}<label>Chủ đề${rowGroup?` <span class="pill">${esc(rowGroup)}</span><input type="hidden" name="choiceGroup" value="${esc(rowGroup)}">`:''}${flagBadge}<input name="topic" maxlength="160" required value="${esc(row.topic)}"></label><label>Loại câu<select name="type">${Object.entries(QUESTION_TYPES).map(([key,label])=>`<option value="${key}" ${rowType===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Điểm mỗi câu<input name="points" type="number" min="0.05" max="10" step="0.01" placeholder="Tự chia phần điểm còn lại" value="${ptVal}" ${lvlPts?'disabled':''}></label><div class="matrix-chat-counts">${LEVELS.map((level,i)=>`<label>${level}<input name="target" type="number" min="0" max="${MAX_MATRIX_QUESTIONS}" required value="${row.targets[i]||0}">${lvlPts?`<span>Điểm/câu</span><input name="level-points" aria-label="Điểm mỗi câu ${level}" type="number" min="0.05" max="10" step="0.01" value="${lvlPts[i]==null?'':lvlPts[i]/lvlScale}">`:''}</label>`).join('')}</div><button type="button" data-remove-row aria-label="Bỏ chủ đề này">Bỏ chủ đề</button></fieldset>`;
 };
 flow.root.innerHTML=`<h3>${flow.autoPreview?'Xem lại cơ cấu đề':'Soạn theo ma trận'}</h3><p>${flow.autoPreview?'Kiểm tra bản tóm tắt rồi xác nhận. Chỉ mở phần chỉnh chi tiết khi cần đổi.':'Tải file, lập ngược từ đề đang mở hoặc tự điền cơ cấu bên dưới. Chưa sinh câu hỏi.'}</p><div class="matrix-reverse-bar"><button type="button" data-reverse-matrix ${exam.questions?.length?'':'disabled'}>Lập ma trận ngược từ đề đang mở</button><p class="hint" data-reverse-status role="status"></p></div>${reverseBannerHTML}<form class="matrix-chat-plan">${choiceHTML}<div data-rows>${rows.map(rowHTML).join('')}</div><button type="button" data-add-row>＋ Thêm chủ đề</button><p class="matrix-chat-error" role="alert"></p><div class="matrix-chat-actions"><button type="submit" class="primary">${flow.autoPreview&&!flow.fromFile?'Dùng gợi ý này':'Dùng ma trận này'}</button><button type="button" data-close-plan>Để sau</button></div></form>`;
 const form=flow.root.querySelector('form');
 const revBtn=flow.root.querySelector('[data-reverse-matrix]'),revStatus=flow.root.querySelector('[data-reverse-status]');
 revBtn.onclick=async()=>{
  if(!flushEditor())return;
  revBtn.disabled=true;revStatus.textContent='Đang đọc cấu trúc câu hỏi tại máy…';
  try{
   const currentExam=c.getState().exams.find(e=>e.id===flow.examId);
   const res=await requestReverseMatrix(currentExam);
   if(c.exam().id!==flow.examId||!form.isConnected)return;
   flow.rows=res.matrix;flow.reverseReport=res;
   flow.notes=(res.warnings?.join(' · ')||'Đã lập ma trận ngược tại máy từ đề đang mở.');flow.fromFile=false;flow.autoPreview=true;matrixForm(c,flow);
   const st=flow.root.querySelector('[data-reverse-status]');
   if(st)st.textContent=`Đã đọc ${res.totalQuestions} câu (${res.countedQuestions} câu hiệu lực · ${res.totalPoints.toFixed(2).replace('.',',')} điểm).`+(res.warnings?.length?' Có mục cần rà lại ở cảnh báo bên dưới.':'');
   flow.root.querySelector('#matrix-reverse-warnings')?.scrollIntoView?.({block:'nearest'});
  }catch(err){revStatus.textContent=err.message;}finally{if(revBtn.isConnected)revBtn.disabled=false;}
 };
 if(flow.autoPreview){
  const summary=document.createElement('div');summary.className='matrix-plan-overview';summary.innerHTML=buildMatrixPlanOverviewHTML({rows,notes:flow.notes,reverseReport});
  const mix=document.createElement('p');mix.className='matrix-plan-types';mix.textContent=Object.entries(QUESTION_TYPES).map(([key,label])=>{const n=rows.filter(r=>(r.type||'mcq')===key).reduce((sum,r)=>sum+r.targets.reduce((a,b)=>a+b,0),0);return n?n+' '+label.toLocaleLowerCase():'';}).filter(Boolean).join(' · ');summary.querySelector('h4').after(mix);if(!flow.fromFile){const detail=document.createElement('details');detail.className='matrix-auto-distribution';detail.innerHTML='<summary>Xem phân bố chủ đề và mức độ</summary>';detail.append(summary.querySelector('.matrix-overview-scroll'),summary.querySelector('.hint'));summary.append(detail);}form.prepend(summary);const advanced=document.createElement('details');advanced.className='matrix-plan-advanced';advanced.innerHTML='<summary>Chỉnh từng chủ đề, số câu và điểm</summary>';advanced.append(form.querySelector('[data-rows]'),form.querySelector('[data-add-row]'));summary.after(advanced);
 }
 if(flow.metadata){const meta=flow.metadata;const info=document.createElement('p');info.className='matrix-plan-metadata';info.textContent=[meta.title,meta.subject,meta.grade?'Nội dung lớp '+meta.grade:'',meta.minutes?meta.minutes+' phút':''].filter(Boolean).join(' · ');form.prepend(info);
  if(flow.fromFile){const choice=document.createElement('label');choice.innerHTML=`Thông tin từ file có thể khác đề đang mở<select name="file-metadata" required><option value="">Chọn cách dùng thông tin môn/lớp/thời gian</option><option value="file">Dùng thông tin từ file trên</option><option value="current">Giữ thông tin đề đang mở (${esc(exam.subject)} lớp ${esc(exam.grade)})</option></select>`;info.after(choice);}
 }
 if(flow.fileURL){const original=document.createElement('a');original.href=flow.fileURL;original.target='_blank';original.rel='noopener';original.textContent='Mở file gốc để đối chiếu';form.prepend(original);}
 const filePanel=document.createElement('details');filePanel.className='matrix-file-import';
 filePanel.innerHTML='<summary>Tải file ma trận · Word, Excel, PDF hoặc ảnh</summary><p>Chọn tệp để đọc cơ cấu. Xem lại bảng bên dưới rồi bấm Dùng ma trận này. Ngữ liệu ra câu chọn ở bước tiếp theo.</p><label>File ma trận<input type="file" accept=".docx,.xlsx,.csv,.tsv,.txt,.md,.pdf,.png,.jpg,.jpeg,.webp" data-matrix-file></label><label><input type="checkbox" data-matrix-file-consent> Cho phép gửi tệp này tới Gemini để đọc nếu cần (PDF/ảnh/bảng phức tạp).</label><button type="button" data-read-matrix-file>Đọc file ma trận</button><p data-matrix-file-status role="status"></p>';
 form.before(filePanel);
 const readButton=filePanel.querySelector('[data-read-matrix-file]'),fileStatus=filePanel.querySelector('[data-matrix-file-status]');
 filePanel.after(fileStatus);fileStatus.className='hint';
 const READ_COOLDOWN_MS=450;
 const fileInput=filePanel.querySelector('[data-matrix-file]'),consentInput=filePanel.querySelector('[data-matrix-file-consent]');
 fileInput.addEventListener('change',()=>{flow.lastMatrixReadAt=0;});
 consentInput.addEventListener('change',()=>{flow.lastMatrixReadAt=0;});
 let readingMatrixFile=false;
 readButton.onclick=async()=>{
  const now=Date.now();
  if(readingMatrixFile||flow.readingMatrixFile||readButton.disabled||now-(flow.lastMatrixReadAt||0)<READ_COOLDOWN_MS)return;
  const file=fileInput.files[0];
  if(!file){fileStatus.textContent='Chọn file ma trận trước.';return;}
  if(file.size===0){fileStatus.textContent='Tệp đang rỗng (0 byte), chưa thể đọc ma trận.';return;}
  const ext=String(file.name||'').includes('.')?String(file.name).split('.').pop().toLowerCase():'';
  if(!['docx','xlsx','csv','tsv','txt','md','pdf','png','jpg','jpeg','webp'].includes(ext)){fileStatus.textContent='Định dạng tệp chưa hỗ trợ. Chỉ nhận Word (.docx), Excel (.xlsx), CSV/TXT/MD, PDF hoặc ảnh.';return;}
  if(file.size>15*1024*1024){fileStatus.textContent='Tệp tối đa 15 MB.';return;}
  readingMatrixFile=true;flow.readingMatrixFile=true;flow.lastMatrixReadAt=now;
  readButton.disabled=true;fileStatus.textContent='Đang đọc file ma trận…';
  try{
   const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
   const response=await fetch('/api/ai/matrix',{method:'POST',headers:{'Content-Type':'application/json',...workspaceHeaders()},body:JSON.stringify({name:file.name,data,consent:consentInput.checked})});
   const result=await response.json();if(!response.ok)throw Error(result.error||result.detail?.message||'Chưa đọc được ma trận.');
   if(c.exam().id!==flow.examId||!form.isConnected)throw Error('Đã chuyển đề hoặc đóng bảng. Chọn lại tệp ở đúng đề.');
   if(flow.fileURL)URL.revokeObjectURL(flow.fileURL);flow.fileURL=URL.createObjectURL(file);flow.rows=result.matrix;flow.reverseReport=null;clearReverseMatrixReport(flow.examId);flow.metadata=result.metadata;flow.notes=result.notes;flow.fromFile=true;flow.autoPreview=true;matrixForm(c,flow);const currentStatus=flow.root.querySelector('[data-matrix-file-status]');currentStatus.textContent=`Đã đọc ${result.count} câu/ý · ${result.sentToAI?'có gửi AI':'xử lý tại máy'}. Xem bảng, chọn thông tin đề và xác nhận trước khi sinh.`;return;
  }catch(error){fileStatus.textContent=error.message;}
  finally{readingMatrixFile=false;flow.readingMatrixFile=false;readButton.disabled=false;}
 };
 form.querySelector('[data-add-row]').onclick=()=>form.querySelector('[data-rows]').insertAdjacentHTML('beforeend',rowHTML({topic:'',targets:[0,0,0]}));
 form.onclick=event=>{if(event.target.closest('[data-remove-row]'))event.target.closest('fieldset').remove();};
 form.querySelector('[data-close-plan]').onclick=()=>finish(c,flow,'dismissed');
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();
  const submit=form.querySelector('[type=submit]');if(submit.disabled)return;submit.disabled=true;
  try{
   if(c.exam().id!==flow.examId)throw Error('Đã chuyển đề. Mở lại tác vụ ở đúng đề cần soạn.');
   const rows=matrixRowsFromForm(form);
   clearReverseMatrixReport(flow.examId);flow.reverseReport=null;
   c.change('Xác nhận ma trận trong chat',exam=>{exam.matrix=rows;exam.matrixConfirmed=true;if(flow.metadata&&(!flow.fromFile||form.elements['file-metadata']?.value==='file'))Object.assign(exam,flow.metadata);if(flow.request)exam.generationRequest=flow.request;},{renderPage:false});
   await c.persist();c.render();await startSession(c,flow);
  }catch(error){form.querySelector('[role=alert]').textContent=error.message;}
  finally{if(form.isConnected)submit.disabled=false;}
 };
}

async function finish(c,flow,kind){
 clearPreview(flow);if(flow.fileURL)URL.revokeObjectURL(flow.fileURL);flow.dock?.remove();flow.root.remove();flows.delete(flow.examId);if(c.exam()?.id===flow.examId)placeChatControls(c,null);
 const exam=c.getState().exams.find(e=>e.id===flow.examId);
 if(c.getState().matrixChatExamId===flow.examId)c.getState().matrixChatExamId=null;
 if(exam){exam.chat.push({role:'assistant',text:kind==='saved'?'Đã chấp nhận và lưu bộ câu. Có thể Hoàn tác để về bản trước.':'Đã bỏ đề xuất. Các câu trong đề được giữ nguyên.'});}
 await c.persist();c.render();
}

async function startSession(c,flow){
 flow.controller=await openMatrixSynthesis(c,{
  compact:flow.compact,
  autoStart:flow.autoStart,
  host:flow.root,
  examId:flow.examId,
  phase:state=>{Object.assign(flow,state,{dock:state.decisions||flow.dock});if(c.exam().id===flow.examId){if(flow.compact&&state.phase!=='review')showPendingPaper(c,flow,state.phase);placeChatControls(c,flow);}},
  onTelemetry:telemetry=>{
   flow.telemetry=telemetry;
   if(typeof document!=='undefined'&&c.exam().id===flow.examId){
    const slot=document.querySelector('#workbench-alignment-panel [data-alignment-live-telemetry]');
    if(slot){
     const markup=renderLiveTelemetryHTML(telemetry);
     slot.innerHTML=markup;
     slot.hidden=!markup;
    }
    syncPendingPaperPreview(flow);
   }
  },
  preview:node=>presentPreview(c,flow,node),
  clearPreview:()=>{clearPreview(flow);if(flow.compact&&flow.phase==='running')showPendingPaper(c,flow,'running');},
  find:id=>flow.paper?.querySelector('#'+id)||flow.dock?.querySelector('#'+id),
  editMatrix:()=>matrixForm(c,flow),
  viewPreview:()=>{if(innerWidth<=760){document.querySelector('.workspace')?.classList.remove('mobile-ai-view');document.querySelector('.assistant')?.classList.remove('open');document.querySelector('[data-ux-action="mobile-show-editor"]')?.classList.add('active');document.querySelector('.ux-view-tabs [data-action="toggle-ai"]')?.classList.remove('active');}document.querySelector('.paper-scroll')?.scrollTo({top:0});},
  finish:kind=>finish(c,flow,kind),
 });
}

function showStartError(c,flow,error){
 flow.phase='error';flow.cancellable=false;flow.root.dataset.phase='error';
 if(flow.compact)showPendingPaper(c,flow,'error');
 flow.root.innerHTML=`<h3>Chưa bắt đầu được lượt soạn</h3><p role="alert">${esc(matrixFailureMessage(error))}</p><div class="buttons"><button type="button" class="primary" data-matrix-start-retry>Thử lại</button><button type="button" data-matrix-start-close>Đóng</button></div>`;
 placeChatControls(c,flow);
 flow.root.querySelector('[data-matrix-start-close]').onclick=()=>finish(c,flow,'dismissed');
 flow.root.querySelector('[data-matrix-start-retry]').onclick=async event=>{
  event.currentTarget.disabled=true;
  try{await startSession(c,flow);}catch(nextError){showStartError(c,flow,nextError);}
 };
}

export async function openMatrixChat(c,options={}){
 flushEditor();
 document.querySelector('#dialog')?.close();
 c.setAssistantOpen?.(true);
 const exam=c.exam();
 document.querySelector('.workspace')?.classList.remove('chat-hidden');
 document.querySelector('.assistant')?.classList.add('open');
 if(innerWidth<=760){document.querySelector('.workspace')?.classList.add('mobile-ai-view');document.querySelector('[data-ux-action="mobile-show-editor"]')?.classList.remove('active');document.querySelector('.ux-view-tabs [data-action="toggle-ai"]')?.classList.add('active');}
 if(flows.has(exam.id)){mountMatrixChat(c);flows.get(exam.id).root.scrollIntoView({block:'nearest'});return;}
 const root=document.createElement('section');root.className='matrix-chat-session';root.setAttribute('aria-label','Soạn theo ma trận');
 const flow={examId:exam.id,root,paper:null,controller:null,request:options.request||'',compact:!!options.compact,autoStart:!!options.autoStart};flows.set(exam.id,flow);
 if(flow.compact){root.classList.add('matrix-quick-session');showPendingPaper(c,flow,'setup');}
 c.getState().matrixChatExamId=exam.id;
 try{await c.persist();}
 catch(error){clearPendingPaper(flow);flows.delete(exam.id);root.remove();if(c.getState().matrixChatExamId===exam.id)c.getState().matrixChatExamId=null;throw error;}
 if(c.exam().id!==exam.id){clearPendingPaper(flow);flows.delete(exam.id);root.remove();if(c.getState().matrixChatExamId===exam.id)c.getState().matrixChatExamId=null;return;}
 mountMatrixChat(c);
 const count=effectiveMatrixCount(exam.matrix||[]).effectiveSlots;
 try{if(options.manual)matrixForm(c,flow);else if(options.request&&!/ma\s*trận/iu.test(options.request))quickPlanForm(c,flow);else if(!exam.matrixConfirmed||count<1||count>MAX_MATRIX_QUESTIONS)matrixForm(c,flow);else await startSession(c,flow);}
 catch(error){showStartError(c,flow,error);}
 root.scrollIntoView({block:'nearest'});
}

export function mountMatrixChat(c){
 latestChatContext=c;
 if(!autoCreateListenerBound&&typeof globalThis.window?.addEventListener==='function'){
  autoCreateListenerBound=true;
  globalThis.window.addEventListener('mach:auto-create-exam',event=>{
   const detail=event?.detail||{};
   if(!latestChatContext||!detail.prompt)return;
   if(detail.examId&&latestChatContext.getState?.()?.exams?.some(e=>e.id===detail.examId)){
    latestChatContext.getState().current=detail.examId;
   }
   void runAutoCreateExam(latestChatContext,detail.prompt,{
    examId:detail.examId,
    campaignId:detail.campaignId,
    subject:detail.subject,
    grade:detail.grade,
    durationMinutes:detail.durationMinutes,
    consentGiven:detail.consentGiven,
    saveWorkspaceConsent:detail.saveWorkspaceConsent,
    onOpenManualMatrix:(ctx,p)=>openMatrixChat(ctx,{request:p,manual:true}),
   });
  });
 }
 const flow=flows.get(c.exam().id),body=document.querySelector('.assistant-body'),scroll=document.querySelector('.paper-scroll');
 if(flow){
  if(body&&!body.contains(flow.root))body.append(flow.root);
  if(flow.paper&&scroll){scroll.classList.add('matrix-preview-active');if(!scroll.contains(flow.paper))scroll.append(flow.paper);}
  if(flow.pendingPaper&&scroll){scroll.classList.add('matrix-preview-active');if(!scroll.contains(flow.pendingPaper))scroll.append(flow.pendingPaper);}
  if(scroll&&(flow.paper||flow.pendingPaper))fitPreviewPaper(flow,scroll);
  flow.controller?.refresh();
 }else if(c.getState().matrixChatExamId===c.exam().id&&!restoring.has(c.exam().id)){
  const examId=c.exam().id;restoring.add(examId);queueMicrotask(async()=>{try{if(c.exam().id===examId)await openMatrixChat(c);}catch(error){c.toast(error.message);}finally{restoring.delete(examId);}});
 }
 placeChatControls(c,flow);
}

function placeChatControls(c,flow){
 const assistant=document.querySelector('.assistant'),compose=assistant?.querySelector('.chat-compose');if(!compose)return;
 assistant.classList.toggle('is-matrix-wide',Boolean(flow));
 assistant.querySelectorAll('.matrix-decision-dock').forEach(node=>{if(node!==flow?.dock)node.remove();});
 if(flow?.dock){
  flow.dock.classList.add('matrix-decision-dock');flow.dock.hidden=flow.phase!=='review';
  if(flow.phase==='review')compose.before(flow.dock);else if(!flow.root.contains(flow.dock))flow.root.append(flow.dock);
 }
 const running=flow?.phase==='running',send=compose.querySelector('button[type=submit]');
 if(flow) mountChatFeedback(assistant,{busy:running});
 const input=compose.querySelector('#chat-input');if(input){if(running&&input.dataset.matrixHeld===undefined){input.dataset.matrixHeld=String(input.disabled);input.disabled=true;}else if(!running&&input.dataset.matrixHeld!==undefined){input.disabled=input.dataset.matrixHeld==='true';delete input.dataset.matrixHeld;}}
 let stop=compose.querySelector('#matrix-composer-stop');
 if(running&&!stop){stop=document.createElement('button');stop.type='button';stop.id='matrix-composer-stop';stop.textContent='■';stop.setAttribute('aria-label','Dừng tác vụ');stop.title='Dừng tác vụ';send.after(stop);}
 if(stop){stop.hidden=!running;stop.disabled=!flow?.cancellable;stop.onclick=()=>flow?.stop?.();}
 if(send){if(running){send.hidden=true;send.dataset.matrixHeld='true';}else if(send.dataset.matrixHeld){send.hidden=false;delete send.dataset.matrixHeld;}}
 assistant.dataset.matrixRunning=String(running);
}

export const GDPT_2018_PRESETS=[
 {
  id:'cv7991-21',
  badge:'CV 7991 · Định kỳ 21 câu',
  title:'Toán 12 · Kiểm tra định kỳ theo phụ lục CV 7991',
  subject:'Toán',
  grade:'12',
  minutes:90,
  notes:'21 câu định kỳ theo CV 7991 (cơ cấu điểm 3–2–2–3, Biết/Hiểu/Vận dụng 40/30/30). Hai câu đúng/sai chấm đều, mỗi ý 0,25 điểm.',
  cells:[
   {cellId:'don-dieu-b',chapter:'Hàm số và đồ thị',topic:'Tính đơn điệu',requirement:'Đọc được khoảng đồng biến hoặc nghịch biến từ bảng biến thiên.',type:'mcq',level:0,count:8,points:0.25,firstOrdinal:0},
   {cellId:'cuc-tri-h',chapter:'Hàm số và đồ thị',topic:'Cực trị',requirement:'Giải thích điều kiện đổi dấu đạo hàm tại một điểm cực trị.',type:'mcq',level:1,count:4,points:0.25,firstOrdinal:8},
   {cellId:'vec-to-b',chapter:'Phương pháp tọa độ trong không gian',topic:'Tọa độ vectơ',requirement:'Xác định được tọa độ vectơ từ tọa độ hai đầu mút.',type:'truefalse',level:0,count:1,points:1,firstOrdinal:12,scoringMode:'uniform'},
   {cellId:'tich-vo-huong-h',chapter:'Phương pháp tọa độ trong không gian',topic:'Tích vô hướng',requirement:'Đối chiếu giá trị tích vô hướng với điều kiện hai vectơ vuông góc.',type:'truefalse',level:1,count:1,points:1,firstOrdinal:13,scoringMode:'uniform'},
   {cellId:'dao-ham-b',chapter:'Hàm số và đồ thị',topic:'Đạo hàm',requirement:'Tính giá trị đạo hàm của hàm đa thức tại một điểm cho trước.',type:'short',level:0,count:2,points:0.5,firstOrdinal:14},
   {cellId:'khoang-cach-h',chapter:'Phương pháp tọa độ trong không gian',topic:'Khoảng cách trong Oxyz',requirement:'Tính khoảng cách từ điểm đến mặt phẳng bằng biểu thức tọa độ.',type:'short',level:1,count:2,points:0.5,firstOrdinal:16},
   {cellId:'toi-uu-v',chapter:'Hàm số và đồ thị',topic:'Giá trị lớn nhất, nhỏ nhất',requirement:'Lập hàm mục tiêu và dùng đạo hàm để tìm phương án tối ưu trong miền cho trước.',type:'essay',level:2,count:3,points:1,firstOrdinal:18},
  ],
  expected:{storedSlots:21,effectiveSlots:21,pointsP100:1000},
 },
 {
  id:'thpt-2025-toan',
  badge:'QĐ 764 · THPT 2025 (12+4+6)',
  title:'Toán 12 · Tốt nghiệp THPT 2025',
  subject:'Toán',
  grade:'12',
  minutes:90,
  notes:'22 câu (12 nhiều lựa chọn + 4 đúng/sai bậc thang + 6 trả lời ngắn) tương ứng 34 lệnh hỏi, tổng 10 điểm.',
  cells:[
   {cellId:'don-dieu-b',chapter:'Hàm số và đồ thị',topic:'Tính đơn điệu',requirement:'Xác định được khoảng đơn điệu từ dấu đạo hàm.',type:'mcq',level:0,count:4,points:0.25,firstOrdinal:0},
   {cellId:'phuong-trinh-mat-phang-h',chapter:'Phương pháp tọa độ trong không gian',topic:'Phương trình mặt phẳng',requirement:'Xác định được phương trình mặt phẳng từ một điểm và một vectơ pháp tuyến.',type:'mcq',level:1,count:4,points:0.25,firstOrdinal:4},
   {cellId:'nguyen-ham-b',chapter:'Nguyên hàm và tích phân',topic:'Nguyên hàm',requirement:'Nhận ra nguyên hàm của một hàm số đơn giản.',type:'mcq',level:0,count:4,points:0.25,firstOrdinal:8},
   {cellId:'bien-thien-h',chapter:'Hàm số và đồ thị',topic:'Bảng biến thiên',requirement:'Đối chiếu nhận định về chiều biến thiên và cực trị với bảng biến thiên.',type:'truefalse',level:1,count:2,points:1,firstOrdinal:12,scoringMode:'cv7991_graduated'},
   {cellId:'xac-suat-v',chapter:'Xác suất và thống kê',topic:'Xác suất có điều kiện',requirement:'Dùng dữ kiện theo nhóm để kiểm tra các nhận định về xác suất có điều kiện.',type:'truefalse',level:2,count:2,points:1,firstOrdinal:14,scoringMode:'cv7991_graduated'},
   {cellId:'dien-tich-v',chapter:'Nguyên hàm và tích phân',topic:'Diện tích hình phẳng',requirement:'Tính diện tích miền giới hạn bởi đồ thị bằng tích phân xác định.',type:'short',level:2,count:3,points:0.5,firstOrdinal:16},
   {cellId:'khoang-cach-v',chapter:'Phương pháp tọa độ trong không gian',topic:'Khoảng cách trong Oxyz',requirement:'Dùng tọa độ để tính khoảng cách trong một tình huống hình học không gian.',type:'short',level:2,count:3,points:0.5,firstOrdinal:19},
  ],
  expected:{storedSlots:22,effectiveSlots:22,pointsP100:1000},
 },
 {
  id:'thpt-2025-tieng-anh-40',
  badge:'QĐ 764 · 40 câu × 0,25đ',
  title:'Tiếng Anh 12 · 40 × 0,25 điểm',
  subject:'Tiếng Anh',
  grade:'12',
  minutes:50,
  notes:'40 câu nhiều lựa chọn (mỗi câu 0,25 điểm, tổng 10 điểm) theo cấu trúc Ngoại ngữ THPT 2025.',
  cells:[
   {cellId:'thong-bao-b',chapter:'Đọc và sử dụng ngôn ngữ',topic:'Thông báo và quảng cáo',requirement:'Chọn được từ hoặc cụm từ phù hợp với ngữ cảnh thông báo.',type:'mcq',level:0,count:8,points:0.25,firstOrdinal:0},
   {cellId:'lien-ket-h',chapter:'Đọc và sử dụng ngôn ngữ',topic:'Điền khuyết đoạn văn',requirement:'Chọn được câu hoàn chỉnh để duy trì mạch liên kết của đoạn văn.',type:'mcq',level:1,count:8,points:0.25,firstOrdinal:8},
   {cellId:'sap-xep-h',chapter:'Tổ chức văn bản',topic:'Sắp xếp hội thoại và thư',requirement:'Sắp xếp được các lượt lời hoặc câu văn theo diễn tiến hợp lý.',type:'mcq',level:1,count:8,points:0.25,firstOrdinal:16},
   {cellId:'chi-tiet-h',chapter:'Đọc hiểu',topic:'Thông tin tường minh',requirement:'Xác định được ý chính, chi tiết và từ quy chiếu trong bài đọc.',type:'mcq',level:1,count:8,points:0.25,firstOrdinal:24},
   {cellId:'suy-luan-v',chapter:'Đọc hiểu',topic:'Thông tin hàm ẩn',requirement:'Suy ra được thái độ hoặc kết luận có căn cứ từ văn bản.',type:'mcq',level:2,count:8,points:0.25,firstOrdinal:32},
  ],
  expected:{storedSlots:40,effectiveSlots:40,pointsP100:1000},
 },
 {
  id:'thpt-2025-tin-hoc-chung-ab',
  badge:'QĐ 764 · 2 nhánh Chung + A/B',
  title:'Tin học 12 · Chung + A hoặc Chung + B',
  subject:'Tin học',
  grade:'12',
  minutes:50,
  choiceGroups:{A:'Khoa học máy tính',B:'Tin học ứng dụng'},
  notes:'Phần chung 26 câu (8,00đ), nhánh A 2 câu (2,00đ), nhánh B 2 câu (2,00đ). Tổng 30 ô lưu kho; mỗi hướng thi 28 câu hiệu lực = 10,00 điểm.',
  cells:[
   {cellId:'ai-b',chapter:'Phần chung',topic:'Trí tuệ nhân tạo',requirement:'Nhận biết được ứng dụng của trí tuệ nhân tạo trong đời sống.',type:'mcq',level:0,count:6,points:0.25,firstOrdinal:0},
   {cellId:'mang-h',chapter:'Phần chung',topic:'Mạng máy tính',requirement:'Phân biệt được vai trò các thiết bị kết nối trong mạng máy tính.',type:'mcq',level:1,count:6,points:0.25,firstOrdinal:6},
   {cellId:'html-h',chapter:'Phần chung',topic:'Tạo trang web',requirement:'Xác định được thẻ và thuộc tính thích hợp để trình bày nội dung HTML.',type:'mcq',level:1,count:6,points:0.25,firstOrdinal:12},
   {cellId:'ung-xu-v',chapter:'Phần chung',topic:'Ứng xử trên môi trường số',requirement:'Chọn được cách ứng xử tôn trọng quyền riêng tư trong tình huống cụ thể.',type:'mcq',level:2,count:6,points:0.25,firstOrdinal:18},
   {cellId:'css-h',chapter:'Phần chung',topic:'Định dạng CSS',requirement:'Đối chiếu nhận định về phạm vi tác động của các bộ chọn CSS.',type:'truefalse',level:1,count:1,points:1,firstOrdinal:24,scoringMode:'cv7991_graduated'},
   {cellId:'csdl-v',chapter:'Phần chung',topic:'Cơ sở dữ liệu',requirement:'Đọc cấu trúc bảng để kiểm tra nhận định về khóa và truy vấn dữ liệu.',type:'truefalse',level:2,count:1,points:1,firstOrdinal:25,scoringMode:'cv7991_graduated'},
   {cellId:'hoc-may-h',chapter:'Khoa học máy tính',topic:'Học máy',requirement:'Phân biệt học có giám sát và học không giám sát trong ví dụ phân loại.',type:'truefalse',level:1,count:1,points:1,firstOrdinal:26,choiceGroup:'A',scoringMode:'cv7991_graduated'},
   {cellId:'thuat-toan-v',chapter:'Khoa học máy tính',topic:'Phân tích thuật toán',requirement:'Mô phỏng từng bước của một thuật toán tìm kiếm để kiểm tra kết quả.',type:'truefalse',level:2,count:1,points:1,firstOrdinal:27,choiceGroup:'A',scoringMode:'cv7991_graduated'},
   {cellId:'da-phuong-tien-h',chapter:'Tin học ứng dụng',topic:'Trang web đa phương tiện',requirement:'Giải thích cách chèn hình ảnh và liên kết trong bố cục trang web.',type:'truefalse',level:1,count:1,points:1,firstOrdinal:28,choiceGroup:'B',scoringMode:'cv7991_graduated'},
   {cellId:'bao-ve-du-lieu-v',chapter:'Tin học ứng dụng',topic:'Bảo vệ dữ liệu',requirement:'Chọn cách sao lưu hoặc phục hồi phù hợp với tình huống mất dữ liệu.',type:'truefalse',level:2,count:1,points:1,firstOrdinal:29,choiceGroup:'B',scoringMode:'cv7991_graduated'},
  ],
  expected:{storedSlots:30,effectiveSlots:28,bankPointsP100:1200,commonSlots:26,commonPointsP100:800,tracks:{A:{slots:28,pointsP100:1000},B:{slots:28,pointsP100:1000}}},
 },
];

export function getGdptPresetById(id){
 const found=GDPT_2018_PRESETS.find(p=>p.id===id);
 return found?clone(found):null;
}

export function effectiveMatrixCount(rows){
 const list=Array.isArray(rows)?rows:[];
 let commonSlots=0,storedSlots=0;
 const trackMap=new Map();
 for(const row of list){
  const n=(row?.targets||[]).reduce((sum,x)=>sum+(Number(x)||0),0);
  storedSlots+=n;
  const g=String(row?.choiceGroup||'').trim();
  if(!g)commonSlots+=n;
  else trackMap.set(g,(trackMap.get(g)||0)+n);
 }
 const maxTrackSlots=trackMap.size?Math.max(...trackMap.values()):0;
 return {
  commonSlots,
  maxTrackSlots,
  effectiveSlots:commonSlots+maxTrackSlots,
  storedSlots,
  tracks:Object.fromEntries(trackMap),
 };
}

function matrixRowFromPresetCell(cell){
 const targets=[0,0,0,0];
 const lvl=Math.max(0,Math.min(3,Number(cell.level)||0));
 targets[lvl]=Number(cell.count)||0;
 const requirements=['','','',''];
 requirements[lvl]=String(cell.requirement||'');
 const pts=Number(cell.points??0.25);
 return {
  topic:String(cell.topic||''),
  chapter:String(cell.chapter||''),
  type:cell.type||'mcq',
  ...(cell.choiceGroup?{choiceGroup:cell.choiceGroup}:{}),
  ...(cell.scoringMode?{scoringMode:cell.scoringMode}:{}),
  points:pts,
  requirements,
  targets,
 };
}

export function buildExamMatrixFromPreset(presetOrId){
 const preset=typeof presetOrId==='string'?getGdptPresetById(presetOrId):clone(presetOrId);
 if(!preset||!Array.isArray(preset.cells))return null;
 const matrix=preset.cells.map(matrixRowFromPresetCell);
 const matrixMeta={
  presetId:preset.id,
  title:preset.title,
  choiceGroups:preset.choiceGroups?clone(preset.choiceGroups):null,
  cells:preset.cells.map(c=>({...clone(c),pointsP100:Math.round(Number(c.points??0.25)*100)})),
  expected:preset.expected?clone(preset.expected):null,
 };
 return {preset,matrix,matrixMeta};
}

export function buildTeachingMatrixModelFromPreset(presetOrId,profile={}){
 const built=buildExamMatrixFromPreset(presetOrId);
 if(!built)return null;
 const {preset,matrix,matrixMeta}=built;
 const parts={mcq:{count:0,points:0.25},truefalse:{count:0,points:1},short:{count:0,points:0.5},essay:{count:0,points:1}};
 const rows=preset.cells.map(cell=>{
  const t=cell.type||'mcq';
  parts[t].count+=Number(cell.count)||0;
  parts[t].points=Number(cell.points??parts[t].points);
  const targets=[0,0,0,0];
  const requirements=['','','',''];
  const lvl=Math.max(0,Math.min(3,Number(cell.level)||0));
  targets[lvl]=Number(cell.count)||0;
  requirements[lvl]=String(cell.requirement||'');
  return {
   chapter:String(cell.chapter||''),
   topic:String(cell.topic||''),
   type:t,
   points:Number(cell.points??0.25),
   ...(cell.choiceGroup?{choiceGroup:cell.choiceGroup}:{}),
   ...(cell.scoringMode?{scoringMode:cell.scoringMode}:{}),
   targets,
   requirements,
  };
 });
 return {
  id:'tm_'+preset.id+'_'+uid(),
  gdptPresetId:preset.id,
  title:preset.title,
  subject:preset.subject,
  grade:String(preset.grade||'12'),
  minutes:Number(preset.minutes||90),
  school:profile.school||'',
  department:profile.department||'',
  term:'Đề chuẩn GDPT 2018',
  structure:'mixed',
  ratio:[40,30,30],
  parts,
  choiceGroups:preset.choiceGroups?clone(preset.choiceGroups):null,
  matrixMeta,
  rows,
  generationMatrix:matrix,
  updatedAt:Date.now(),
 };
}

function normAlignText(v){
 return String(v||'').normalize('NFC').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
}

function rowCellPoints(row,level){
 if(Array.isArray(row?.pointsByLevelQ4)&&row.pointsByLevelQ4[level]!=null)return Number(row.pointsByLevelQ4[level])/4;
 if(Array.isArray(row?.pointsByLevel)&&row.pointsByLevel[level]!=null)return Number(row.pointsByLevel[level]);
 if(row?.pointsQ4!=null)return Number(row.pointsQ4)/4;
 if(row?.points_q4!=null)return Number(row.points_q4)/4;
 if(row?.points!=null)return Number(row.points);
 return 0.25;
}

export function expandMatrixSlots(examOrMatrix,metaOverride=null){
 const isExam=examOrMatrix&&!Array.isArray(examOrMatrix)&&Array.isArray(examOrMatrix.matrix);
 const rows=Array.isArray(examOrMatrix)?examOrMatrix:(isExam?examOrMatrix.matrix:[]);
 const meta=metaOverride||(isExam?examOrMatrix.matrixMeta:null);
 const presetId=meta?.presetId||'matrix';
 const metaCells=Array.isArray(meta?.cells)?meta.cells:null;

 const cells=[];
 const slots=[];
 let cursor=0;

 if(metaCells&&metaCells.length&&(!rows.length||rows.length===metaCells.length)){
  for(let rIdx=0;rIdx<metaCells.length;rIdx++){
   const mc=metaCells[rIdx];
   const row=rows[rIdx];
   const count=row?Number(row.targets?.[mc.level]??mc.count??0):Number(mc.count||0);
   const pts=row?rowCellPoints(row,mc.level):(mc.pointsQ4!=null?Number(mc.pointsQ4)/4:(mc.points_q4!=null?Number(mc.points_q4)/4:Number(mc.points??0.25)));
   const pointsP100=Math.round(pts*100);
   const firstOrdinal=mc.firstOrdinal!=null?Number(mc.firstOrdinal):cursor;
   const cellObj={
    cellId:String(mc.cellId||`cell-${rIdx}-l${mc.level}`),
    fixtureId:presetId,
    rowIndex:rIdx,
    chapter:String(row?.chapter||mc.chapter||'').normalize('NFC'),
    topic:String(row?.topic||mc.topic||'').normalize('NFC'),
    requirement:String(row?.requirements?.[mc.level]||mc.requirement||''),
    type:normalizeMatrixType(row?.type||mc.type||'mcq'),
    level:Number(mc.level||0),
    count,
    points:pts,
    pointsQ4:Math.round(pts*4),
    pointsP100,
    firstOrdinal,
    choiceGroup:normalizeChoiceGroup(row?.choiceGroup||row?.track||mc.choiceGroup),
    scoringMode:row?.scoringMode||mc.scoringMode||'',
   };
   cells.push(cellObj);
   for(let j=0;j<count;j++){
    slots.push({
     slotId:`${presetId}/${cellObj.cellId}/${j}`,
     cellId:cellObj.cellId,
     indexInCell:j,
     ordinal:firstOrdinal+j,
     rowIndex:rIdx,
     chapter:cellObj.chapter,
     topic:cellObj.topic,
     requirement:cellObj.requirement,
     type:cellObj.type,
     level:cellObj.level,
     points:pts,
     pointsQ4:cellObj.pointsQ4,
     pointsP100,
     choiceGroup:cellObj.choiceGroup,
     scoringMode:cellObj.scoringMode,
    });
   }
   cursor=Math.max(cursor,firstOrdinal+count);
  }
 }else{
  rows.forEach((row,rIdx)=>{
   (row?.targets||[]).forEach((rawCount,level)=>{
    const count=Number(rawCount)||0;
    if(!count)return;
    const pts=rowCellPoints(row,level);
    const pointsP100=Math.round(pts*100);
    const cellId=`row-${rIdx}-l${level}`;
    const firstOrdinal=cursor;
    const cellObj={
     cellId,
     fixtureId:presetId,
     rowIndex:rIdx,
     chapter:String(row.chapter||'').normalize('NFC'),
     topic:String(row.topic||'').normalize('NFC'),
     requirement:String(row.requirements?.[level]||''),
     type:normalizeMatrixType(row.type||'mcq'),
     level,
     count,
     points:pts,
     pointsQ4:Math.round(pts*4),
     pointsP100,
     firstOrdinal,
     choiceGroup:normalizeChoiceGroup(row.choiceGroup||row.track),
     scoringMode:row.scoringMode||'',
    };
    cells.push(cellObj);
    for(let j=0;j<count;j++){
     slots.push({
      slotId:`${presetId}/${cellId}/${j}`,
      cellId,
      indexInCell:j,
      ordinal:firstOrdinal+j,
      rowIndex:rIdx,
      chapter:cellObj.chapter,
      topic:cellObj.topic,
      requirement:cellObj.requirement,
      type:cellObj.type,
      level:cellObj.level,
      points:pts,
      pointsQ4:cellObj.pointsQ4,
      pointsP100,
      choiceGroup:cellObj.choiceGroup,
      scoringMode:cellObj.scoringMode,
     });
    }
    cursor+=count;
   });
  });
 }

 const tracks=[...new Set(cells.map(c=>c.choiceGroup).filter(Boolean))];
 const commonSlots=slots.filter(s=>!s.choiceGroup);
 const commonPointsP100=commonSlots.reduce((n,s)=>n+s.pointsP100,0);
 const trackSummary={};
 for(const g of tracks){
  const gSlots=slots.filter(s=>s.choiceGroup===g);
  trackSummary[g]={
   slots:commonSlots.length+gSlots.length,
   pointsP100:commonPointsP100+gSlots.reduce((n,s)=>n+s.pointsP100,0),
  };
 }
 const effectiveSlots=tracks.length
  ?Math.max(...Object.values(trackSummary).map(t=>t.slots))
  :slots.length;
 const bankPointsP100=slots.reduce((n,s)=>n+s.pointsP100,0);
 return {
  presetId,
  cells,
  slots,
  tracks,
  trackSummary,
  storedSlots:slots.length,
  effectiveSlots,
  commonSlots:commonSlots.length,
  commonPointsP100,
  bankPointsP100,
  expectedPointsP100:tracks.length?trackSummary[tracks[0]].pointsP100:bankPointsP100,
 };
}

function questionPointsP100(q){
 if(q?.pointsP100!=null&&Number.isFinite(Number(q.pointsP100)))return Math.round(Number(q.pointsP100));
 if(q?.points_real!=null&&q.points_real!==''&&Number.isFinite(Number(q.points_real)))return Math.round(Number(q.points_real)*100);
 if(q?.points!=null&&q.points!==''&&Number.isFinite(Number(q.points)))return Math.round(Number(q.points)*100);
 if(q?.pointsQ4!=null&&Number.isFinite(Number(q.pointsQ4)))return Math.round(Number(q.pointsQ4)*25);
 if(q?.points_q4!=null&&Number.isFinite(Number(q.points_q4)))return Math.round(Number(q.points_q4)*25);
 return 0;
}

export function computeMatrixYccdAlignment(exam){
 const expanded=expandMatrixSlots(exam||{});
 const questions=Array.isArray(exam?.questions)?exam.questions:[];
 const assignedQIndices=new Set();
 const slotMatches=new Map();

 // Pass 1: Khớp chính xác slotId
 expanded.slots.forEach(slot=>{
  const qIdx=questions.findIndex((q,idx)=>!assignedQIndices.has(idx)&&q?.slotId&&q.slotId===slot.slotId);
  if(qIdx>=0){assignedQIndices.add(qIdx);slotMatches.set(slot.slotId,qIdx);}
 });

 // Pass 2: Khớp cellId / matrixCellId
 expanded.slots.forEach(slot=>{
  if(slotMatches.has(slot.slotId))return;
  const qIdx=questions.findIndex((q,idx)=>!assignedQIndices.has(idx)&&(q?.cellId===slot.cellId||q?.matrixCellId===slot.cellId));
  if(qIdx>=0){assignedQIndices.add(qIdx);slotMatches.set(slot.slotId,qIdx);}
 });

 // Pass 3: Khớp theo type + level + topic + choiceGroup
 expanded.slots.forEach(slot=>{
  if(slotMatches.has(slot.slotId))return;
  const qIdx=questions.findIndex((q,idx)=>!assignedQIndices.has(idx)
   &&normalizeMatrixType(q?.type)===slot.type
   &&Number(q?.level)===Number(slot.level)
   &&normAlignText(q?.topic)===normAlignText(slot.topic)
   &&normAlignText(q?.choiceGroup||q?.track||'')===normAlignText(slot.choiceGroup||''));
  if(qIdx>=0){assignedQIndices.add(qIdx);slotMatches.set(slot.slotId,qIdx);}
 });

 const cellReports=expanded.cells.map(cell=>{
  const cellSlots=expanded.slots.filter(s=>s.cellId===cell.cellId);
  const matchedQuestions=[];
  const missingSlots=[];
  for(const s of cellSlots){
   const qIdx=slotMatches.get(s.slotId);
   if(qIdx==null){
    missingSlots.push(s);
   }else{
    const q=questions[qIdx];
    const reqOk=!normAlignText(cell.requirement)||normAlignText(q.requirement)===normAlignText(cell.requirement);
    const actualP100=questionPointsP100(q);
    matchedQuestions.push({
     question:q,
     ordinalInExam:qIdx,
     slotId:s.slotId,
     slot:s,
     actualPointsP100:actualP100,
     pointsP100Delta:actualP100-s.pointsP100,
     requirementOk:reqOk,
    });
   }
  }
  const actualCount=matchedQuestions.length;
  const missingCount=missingSlots.length;
  const expectedPointsP100=cell.count*cell.pointsP100;
  const actualPointsP100=matchedQuestions.reduce((sum,m)=>sum+m.actualPointsP100,0);
  const pointsP100Delta=actualPointsP100-expectedPointsP100;
  const requirementMatches=cell.count===0||!normAlignText(cell.requirement)||(actualCount>0&&matchedQuestions.every(m=>m.requirementOk));
  let status='ok';
  if(missingCount>0)status='missing';
  else if(pointsP100Delta!==0)status='points_mismatch';
  else if(!requirementMatches)status='yccd_mismatch';

  return {
   ...cell,
   levelLabel:LEVELS[cell.level]||'Nhận biết',
   typeLabel:QUESTION_TYPES[cell.type]||'Trắc nghiệm',
   expectedCount:cell.count,
   actualCount,
   missingCount,
   expectedPointsP100,
   actualPointsP100,
   pointsP100Delta,
   requirementMatches,
   status,
   primarySlot:missingSlots[0]||cellSlots[0]||null,
   missingSlots,
   matchedQuestions,
  };
 });

 const unmatchedQuestions=questions
  .map((q,idx)=>assignedQIndices.has(idx)?null:{question:q,ordinalInExam:idx,actualPointsP100:questionPointsP100(q)})
  .filter(Boolean);

 const missingTotal=cellReports.reduce((sum,c)=>sum+c.missingCount,0);
 const pointIssueCount=cellReports.filter(c=>c.status==='points_mismatch').length;
 const yccdIssueCount=cellReports.filter(c=>!c.requirementMatches).length;
 const trackTotals={};
 for(const g of expanded.tracks){
  const relevant=cellReports.filter(c=>!c.choiceGroup||normAlignText(c.choiceGroup)===normAlignText(g));
  trackTotals[g]={
   expectedSlots:relevant.reduce((n,c)=>n+c.expectedCount,0),
   actualSlots:relevant.reduce((n,c)=>n+c.actualCount,0),
   expectedPointsP100:relevant.reduce((n,c)=>n+c.expectedPointsP100,0),
   actualPointsP100:relevant.reduce((n,c)=>n+c.actualPointsP100,0),
  };
 }
 const actualTotalP100=questions.reduce((sum,q)=>sum+questionPointsP100(q),0);
 return {
  ok:missingTotal===0&&pointIssueCount===0&&yccdIssueCount===0&&!unmatchedQuestions.length,
  presetId:expanded.presetId,
  cells:cellReports,
  unmatchedQuestions,
  tracks:expanded.tracks,
  trackTotals,
  totalStoredSlots:expanded.storedSlots,
  totalExpectedSlots:expanded.effectiveSlots,
  totalActualQuestions:questions.length,
  missingTotal,
  pointIssueCount,
  yccdIssueCount,
  actualPointsP100:actualTotalP100,
  expectedPointsP100:expanded.expectedPointsP100,
 };
}

export function renderGdptPresetsSectionHTML(){
 return `<section id="gdpt-2018-presets" class="gdpt-presets-section" aria-label="4 mẫu ma trận chuẩn GDPT 2018">
  <div class="gdpt-presets-head">
   <div>
    <span class="gdpt-presets-kicker">BỘ MẪU CHUẨN GDPT 2018</span>
    <h2>4 mẫu ma trận thật · Mở ngay trong Ma trận &amp; Bàn soạn</h2>
    <p>Kèm đầy đủ chương, chủ đề, YCCĐ, thang điểm 10 (kể cả đúng/sai CV 7991 &amp; đề 2 hướng Tin học Chung + A/B).</p>
   </div>
  </div>
  <div class="gdpt-presets-grid">
   ${GDPT_2018_PRESETS.map(p=>{
    const totalShown=p.expected.effectiveSlots===p.expected.storedSlots
     ?`${p.expected.effectiveSlots} câu · ${(p.expected.pointsP100/100).toFixed(2).replace('.',',')}đ`
     :`${p.expected.effectiveSlots} câu/hướng (${p.expected.storedSlots} ô lưu) · 10,00đ`;
    return `<article class="gdpt-preset-card" data-preset-id="${esc(p.id)}">
     <div class="gdpt-preset-top">
      <span class="gdpt-preset-badge">${esc(p.badge)}</span>
      <span class="gdpt-preset-meta">${esc(p.subject)} · Lớp ${esc(p.grade)} · ${p.minutes} phút</span>
     </div>
     <h3>${esc(p.title)}</h3>
     <p class="gdpt-preset-notes">${esc(p.notes)}</p>
     <div class="gdpt-preset-stats">
      <span>${esc(totalShown)}</span>
      <span>${p.cells.length} ô ma trận &amp; YCCĐ</span>
     </div>
     <div class="gdpt-preset-actions">
      <button type="button" class="primary" data-action="gdpt-apply-workspace" data-preset-id="${esc(p.id)}">Soạn đề</button>
      <button type="button" data-action="gdpt-open-in-tools" data-preset-id="${esc(p.id)}">Xem và sửa ma trận</button>
     </div>
    </article>`;
   }).join('')}
  </div>
 </section>`;
}

export function renderWorkbenchAlignmentPanelHTML(exam,opts={}){
 // Chi dung khoi Khop ma tran & thanh ngu canh tren giay khi duoc kich hoat hoac dang phat SSE.
 if(!opts.showOnPaper&&!opts.forceOpen&&!opts.telemetry)return '';
 ensureMatrixWorkbenchStyles();
 if(!exam)return '';
 const hasMatrix=Array.isArray(exam.matrix)&&exam.matrix.length>0;
 if(!hasMatrix&&!opts.forceOpen)return '';
 const alignment=hasMatrix?computeMatrixYccdAlignment(exam):null;
 const collapsed=Boolean(opts.collapsed);
 const telemetryHTML=opts.telemetry?renderLiveTelemetryHTML(opts.telemetry):'';
 if(!hasMatrix){
  return `<section id="workbench-alignment-panel" class="workbench-alignment-panel is-empty" aria-label="Khớp ma trận và YCCĐ">
   <div class="alignment-head">
    <div>
     <strong>Khớp ma trận &amp; YCCĐ</strong>
     <p class="alignment-sub">Chưa gắn ma trận chuẩn cho đề này. Chọn nhanh 1 trong 4 bộ mẫu GDPT 2018 hoặc mở Công cụ giảng dạy.</p>
    </div>
    <div class="alignment-head-actions">
     <button type="button" data-action="open-gdpt-presets">Chọn mẫu GDPT 2018</button>
     <button type="button" data-action="matrix">Tự lập ma trận</button>
    </div>
   </div>
   <div class="alignment-quick-presets">
    ${GDPT_2018_PRESETS.map(p=>`<button type="button" class="alignment-preset-pill" data-action="gdpt-apply-workspace" data-preset-id="${esc(p.id)}">${esc(p.badge)}</button>`).join('')}
   </div>
  </section>`;
 }

 const fmtPts=p100=>(Number(p100||0)/100).toFixed(2).replace('.',',')+'đ';
 const fmtDelta=delta=>(delta>0?'+':'-')+fmtPts(Math.abs(delta));
 const trackChips=alignment.tracks.map(g=>{
  const t=alignment.trackTotals[g];
  return `<span class="alignment-chip">Hướng ${esc(g)}: ${t.actualSlots}/${t.expectedSlots} câu (${fmtPts(t.expectedPointsP100)})</span>`;
 }).join('');
 const statusPill=alignment.ok
  ?'<span class="alignment-chip is-ok">✓ Khớp 100% ma trận &amp; YCCĐ</span>'
  :`<span class="alignment-chip is-warn">Cần rà: ${alignment.missingTotal?`${alignment.missingTotal} câu thiếu`:''}${alignment.missingTotal&&(alignment.pointIssueCount||alignment.yccdIssueCount)?' · ':''}${alignment.pointIssueCount?`${alignment.pointIssueCount} ô lệch điểm`:''}${alignment.pointIssueCount&&alignment.yccdIssueCount?' · ':''}${alignment.yccdIssueCount?`${alignment.yccdIssueCount} ô lệch YCCĐ`:''}</span>`;

 const hasAnyYccd=alignment.cells.some(c=>String(c.requirement||'').trim());
 const questionsList=Array.isArray(exam.questions)?exam.questions:[];
 const selectedQIndex=opts.selectedId?questionsList.findIndex(q=>q.id===opts.selectedId):-1;
 const activeQIndex=selectedQIndex>=0?selectedQIndex:(questionsList.length?0:-1);
 const activeQ=activeQIndex>=0?questionsList[activeQIndex]:null;
 const activeCell=activeQ?alignment.cells.find(cell=>cell.matchedQuestions.some(mq=>mq.question?.id===activeQ.id))||null:null;
 const nextMissingCell=alignment.cells.find(cell=>cell.missingCount>0)||null;
 const nextIssueCell=nextMissingCell||alignment.cells.find(cell=>cell.status!=='ok')||null;
 const doneCellsCount=alignment.cells.filter(cell=>cell.status==='ok').length;
 const totalCellsCount=alignment.cells.length;
 const progressPct=alignment.totalExpectedSlots>0?Math.min(100,Math.round((alignment.totalActualQuestions/alignment.totalExpectedSlots)*100)):0;
 const workPhase=alignment.ok
  ?'Bước 3/3 · Sẵn sàng duyệt & xuất đề'
  :alignment.missingTotal>0
   ?'Bước 2/3 · Đang soạn theo ma trận'
   :'Bước 2/3 · Đang rà điểm & YCCĐ';
 const focusDesc=activeQ&&activeCell
  ?`Đang ở Câu ${activeQIndex+1}/${questionsList.length} · Mục [${activeCell.topic} · ${activeCell.typeLabel} · ${activeCell.levelLabel}]`
  :activeQ
   ?`Đang ở Câu ${activeQIndex+1}/${questionsList.length} · Ngoài ô ma trận`
   :nextIssueCell
    ?`Chưa có câu nào · Mục đầu tiên: [${nextIssueCell.topic} · ${nextIssueCell.typeLabel} · ${nextIssueCell.levelLabel}]`
    :'Đề đang bám sát ma trận';
 const nextActionHTML=nextMissingCell
  ?`<button type="button" class="primary matrix-context-next" data-action="matrix-fill-cell" data-cell-id="${esc(nextMissingCell.cellId)}">Bù mục thiếu: ${esc(nextMissingCell.topic.slice(0,22))}${nextMissingCell.topic.length>22?'…':''} (+${nextMissingCell.missingCount}) →</button>`
  :alignment.ok
   ?'<span class="alignment-badge is-ok">✓ Hoàn tất ma trận</span>'
   :'';
 const contextStripHTML=`<div class="matrix-context-strip" data-matrix-context-strip data-selected-question-id="${esc(activeQ?.id||'')}" role="status" aria-label="Vị trí hiện tại trong ma trận">
   <div class="matrix-context-main">
    <span class="matrix-context-step">${esc(workPhase)}</span>
    <span class="matrix-context-slot">${esc(focusDesc)}</span>
   </div>
   <div class="matrix-context-progress">
    <span>Mục đạt: <b>${doneCellsCount}/${totalCellsCount}</b> (${progressPct}%)</span>
    <span class="matrix-context-bar" aria-hidden="true"><i style="width:${progressPct}%"></i></span>
    ${nextActionHTML}
   </div>
  </div>`;

 return `<section id="workbench-alignment-panel" class="workbench-alignment-panel ${collapsed?'is-collapsed':''}" aria-label="Bảng Khớp ma trận và YCCĐ">
  <div class="alignment-head">
   <div class="alignment-title-block">
    <div class="alignment-title-row">
     <strong>Khớp ma trận${hasAnyYccd?' &amp; YCCĐ':''}</strong>
     ${statusPill}
     ${trackChips||`<span class="alignment-chip">${alignment.totalActualQuestions}/${alignment.totalExpectedSlots} câu · ${fmtPts(alignment.actualPointsP100)}/${fmtPts(alignment.expectedPointsP100)}</span>`}
    </div>
    ${collapsed?'':`<p class="alignment-sub">${alignment.tracks.length?`Đề 2 hướng tự chọn (${alignment.totalStoredSlots} ô lưu · ${alignment.totalExpectedSlots} câu mỗi hướng = 10,00đ). `:''}Mỗi thay đổi từ AI đều mở bản xem trước để thầy cô duyệt trước khi lưu vào đề.</p>`}
   </div>
   <div class="alignment-head-actions">
    <button type="button" data-action="toggle-alignment-panel">${collapsed?'Mở bảng đối chiếu':'Thu gọn'}</button>
    ${alignment.totalActualQuestions>0?'<button type="button" data-action="matrix">Sinh theo ma trận</button>':''}
    ${collapsed?'':'<button type="button" data-action="open-gdpt-presets">Đổi mẫu ma trận</button>'}
   </div>
  </div>
  ${contextStripHTML}
  <div data-alignment-live-telemetry${telemetryHTML?'':' hidden'}>${telemetryHTML}</div>
  ${collapsed?'':`<div class="alignment-table-wrap">
   <table class="alignment-table">
    <thead>
     <tr>
      <th>Chủ đề / Chương</th>
      <th>Dạng · Mức</th>
      <th>YCCĐ chuẩn</th>
      <th>Số câu</th>
      <th>Điểm ô</th>
      <th>Thao tác duyệt</th>
     </tr>
    </thead>
    <tbody>
     ${alignment.cells.map(cell=>{
      const statusBadge=cell.status==='ok'
       ?'<span class="alignment-badge is-ok">✓ Đạt</span>'
       :cell.status==='missing'
        ?`<span class="alignment-badge is-danger">Thiếu ${cell.missingCount}</span>`
        :cell.status==='points_mismatch'
         ?`<span class="alignment-badge is-warn">Lệch ${fmtDelta(cell.pointsP100Delta)}</span>`
         :'<span class="alignment-badge is-warn">Lệch YCCĐ</span>';
      const firstQ=cell.matchedQuestions[0]?.question||null;
      const fillBtn=cell.missingCount>0
       ?`<button type="button" class="primary alignment-btn" data-action="matrix-fill-cell" data-cell-id="${esc(cell.cellId)}">Bù ô (+${cell.missingCount})</button>`:'';
      const fixPtsBtn=cell.pointsP100Delta!==0&&cell.missingCount===0
       ?`<button type="button" class="alignment-btn" data-action="matrix-fix-cell-points" data-cell-id="${esc(cell.cellId)}">Sửa điểm chuẩn</button>`:'';
      const syncYccdBtn=!cell.requirementMatches&&cell.actualCount>0
       ?`<button type="button" class="alignment-btn" data-action="matrix-sync-cell-yccd" data-cell-id="${esc(cell.cellId)}">Khớp YCCĐ</button>`:'';
      const qActions=firstQ
       ?`<button type="button" class="alignment-btn" data-action="q-equivalent" data-id="${esc(firstQ.id)}" data-cell-id="${esc(cell.cellId)}">Tương đương</button>
         <button type="button" class="alignment-btn" data-action="q-change-level" data-id="${esc(firstQ.id)}" data-cell-id="${esc(cell.cellId)}">Đổi mức</button>
         <button type="button" class="alignment-btn" data-action="q-generate-solution" data-id="${esc(firstQ.id)}" data-cell-id="${esc(cell.cellId)}">Sinh lời giải</button>`:'';
      const isSelectedRow=Boolean(activeCell&&activeCell.cellId===cell.cellId);
      return `<tr class="alignment-row is-${esc(cell.status)}${isSelectedRow?' is-selected-cell':''}" data-cell-id="${esc(cell.cellId)}">
       <td>
        <div class="alignment-cell-title"><b>${esc(cell.topic)}</b>${cell.choiceGroup?` <span class="alignment-track-tag">Nhánh ${esc(cell.choiceGroup)}</span>`:''}</div>
        <div class="alignment-topic">${esc(cell.chapter?cell.chapter+' · ':'')}${hasAnyYccd?esc(cell.cellId):''}</div>
       </td>
       <td>
        <span>${esc(cell.typeLabel)}</span>
        <small class="alignment-level">${esc(cell.levelLabel)}</small>
       </td>
       <td class="alignment-yccd-col">${esc(cell.requirement||(hasAnyYccd?'Chưa khai báo YCCĐ':'—'))}</td>
       <td class="alignment-num-col">${cell.actualCount}/${cell.expectedCount} ${statusBadge}</td>
       <td class="alignment-num-col">${fmtPts(cell.actualPointsP100)} / ${fmtPts(cell.expectedPointsP100)}</td>
       <td class="alignment-act-col"><div class="alignment-btn-group">${fillBtn}${fixPtsBtn}${syncYccdBtn}${qActions}</div></td>
      </tr>`;
     }).join('')}
    </tbody>
   </table>
  </div>`}
 </section>`;
}

export function syncAlignmentSelectedQuestion(exam,selectedId=null,root=typeof document!=='undefined'?document:null){
 if(!root||!exam)return false;
 const panel=root.querySelector('#workbench-alignment-panel');
 if(!panel)return false;
 const strip=panel.querySelector('[data-matrix-context-strip]');
 const slotEl=strip?.querySelector('.matrix-context-slot');
 if(!strip||!slotEl)return false;
 const alignment=computeMatrixYccdAlignment(exam);
 const questionsList=Array.isArray(exam.questions)?exam.questions:[];
 const selectedQIndex=selectedId?questionsList.findIndex(q=>q?.id===selectedId):-1;
 const activeQIndex=selectedQIndex>=0?selectedQIndex:(questionsList.length?0:-1);
 const activeQ=activeQIndex>=0?questionsList[activeQIndex]:null;
 const activeCell=activeQ?alignment.cells.find(cell=>cell.matchedQuestions.some(mq=>mq.question?.id===activeQ.id))||null:null;
 const nextMissingCell=alignment.cells.find(cell=>cell.missingCount>0)||null;
 const nextIssueCell=nextMissingCell||alignment.cells.find(cell=>cell.status!=='ok')||null;
 const focusDesc=activeQ&&activeCell
  ?`Đang ở Câu ${activeQIndex+1}/${questionsList.length} · Mục [${activeCell.topic} · ${activeCell.typeLabel} · ${activeCell.levelLabel}]`
  :activeQ
   ?`Đang ở Câu ${activeQIndex+1}/${questionsList.length} · ${[activeQ.topic,QUESTION_TYPES[activeQ.type||'mcq']||activeQ.type,Number.isInteger(activeQ.level)?LEVELS[activeQ.level]:''].filter(Boolean).join(' · ')||'Ngoài ô ma trận'}`
   :nextIssueCell
    ?`Chưa có câu nào · Mục đầu tiên: [${nextIssueCell.topic} · ${nextIssueCell.typeLabel} · ${nextIssueCell.levelLabel}]`
    :'Đề đang bám sát ma trận';
 strip.dataset.selectedQuestionId=activeQ?.id||'';
 if(slotEl.textContent!==focusDesc)slotEl.textContent=focusDesc;
 panel.querySelectorAll('tr[data-cell-id]').forEach(row=>{
  row.classList.toggle('is-selected-cell',Boolean(activeCell&&row.dataset.cellId===activeCell.cellId));
 });
 return true;
}

export function ensureMatrixWorkbenchStyles(){
 if(typeof document==='undefined')return;
 if(document.getElementById('t10-matrix-workbench-style'))return;
 const style=document.createElement('style');
 style.id='t10-matrix-workbench-style';
 style.textContent=`
.gdpt-presets-section{max-width:1500px;margin:28px auto 8px;padding:20px 22px;border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-lg,14px);background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);box-shadow:var(--shadow-xs,0 1px 2px rgba(15,30,46,.05))}
.gdpt-presets-kicker{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.08em;color:var(--brand);margin-bottom:4px}
.gdpt-presets-head h2{margin:0 0 6px;font-size:20px;line-height:1.3;color:var(--ink-strong,#0f1e2e)}
.gdpt-presets-head p{margin:0 0 16px;font-size:14px;color:var(--ink-muted,#4b6075)}
.gdpt-presets-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.gdpt-preset-card{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-md,10px);background:var(--bg-subtle,#edf3fa);color:var(--ink,#1a2b3c)}
.gdpt-preset-top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;align-items:center}
.gdpt-preset-badge{display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:600;background:var(--brand-soft);color:var(--brand);border:1px solid var(--brand-border)}
.gdpt-preset-meta{font-size:12px;color:var(--ink-muted,#4b6075)}
.gdpt-preset-card h3{margin:0;font-size:15px;line-height:1.4;color:var(--ink-strong,#0f1e2e)}
.gdpt-preset-notes{margin:0;font-size:13px;line-height:1.45;color:var(--ink-muted,#4b6075)}
.gdpt-preset-stats{display:flex;flex-wrap:wrap;gap:10px;font-size:12px;font-weight:600;color:var(--ink,#1a2b3c);margin-top:auto}
.gdpt-preset-actions{display:flex;flex-wrap:wrap;gap:8px;padding-top:6px}
.gdpt-preset-actions button{flex:1 1 auto;font-size:13px;min-height:36px;padding:7px 11px;border-radius:var(--radius-sm,8px);border:1px solid var(--border-strong,#c2d4e8);background:var(--bg-surface,#ffffff);color:var(--ink-strong,#0f1e2e);cursor:pointer;font-weight:500}
.gdpt-preset-actions button:hover{background:var(--bg-hover,#edf3fa);border-color:var(--brand-border,#b6d4f0)}
.gdpt-preset-actions button.primary{background:var(--brand);border-color:var(--brand);color:#ffffff;font-weight:600}
.gdpt-preset-actions button.primary:hover{background:var(--brand-hover,#0b3a63);border-color:var(--brand-hover,#0b3a63)}

.workbench-alignment-panel{max-width:794px;width:100%;margin:0 auto 14px;padding:12px 15px;border:1px solid var(--border-subtle,#d7e1ea);border-radius:14px;background:var(--bg-surface,#ffffff);color:var(--ink,#0f172a);box-sizing:border-box}
.workbench-alignment-panel.is-collapsed{padding:8px 14px;margin-bottom:10px;border-radius:11px;background:var(--bg-surface,#ffffff)}
.workbench-alignment-panel.is-collapsed .alignment-head{align-items:center}
.alignment-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:8px}
.alignment-title-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.alignment-title-row strong{font-size:14px;color:var(--ink-strong,#0f172a)}
.alignment-sub{margin:4px 0 0;font-size:12px;line-height:1.45;color:var(--ink-muted,#475569)}
.alignment-head-actions,.alignment-quick-presets{display:flex;flex-wrap:wrap;gap:6px}
.alignment-quick-presets{margin-top:10px}
.alignment-head-actions button,.alignment-preset-pill,.alignment-btn{font-size:12px;padding:5px 10px;border-radius:8px;border:1px solid var(--border-subtle,#cbd5e1);background:var(--bg-subtle,#f8fafc);color:var(--ink-strong,#0f172a);cursor:pointer;white-space:nowrap}
.alignment-head-actions button.primary,.alignment-btn.primary{background:var(--brand);border-color:var(--brand);color:#ffffff;font-weight:600}
.alignment-chip,.alignment-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;border:1px solid #cbd5e1;background:#f1f5f9;color:#1e293b}
.alignment-chip.is-ok,.alignment-badge.is-ok{background:#ecfdf5;border-color:#a7f3d0;color:#065f46}
.alignment-chip.is-warn,.alignment-badge.is-warn{background:#fffbeb;border-color:#fde68a;color:#92400e}
.alignment-badge.is-danger{background:#fef2f2;border-color:#fecaca;color:#991b1b}
.alignment-track-tag{display:inline-block;padding:1px 6px;border-radius:6px;font-size:10px;font-weight:600;background:var(--brand-soft);color:var(--brand);border:1px solid var(--brand-border)}
.alignment-table-wrap{margin-top:10px;max-height:280px;overflow:auto;border:1px solid var(--border-subtle,#e2e8f0);border-radius:10px}
.alignment-table{width:100%;border-collapse:collapse;font-size:12px;min-width:620px}
.alignment-table th,.alignment-table td{padding:8px 9px;border-bottom:1px solid var(--border-subtle,#e2e8f0);text-align:left;vertical-align:top;color:var(--ink,#0f172a)}
.alignment-table th{background:var(--bg-subtle,#f8fafc);color:var(--ink-strong,#0f172a);font-weight:600;font-size:11px}
.alignment-topic,.alignment-level{display:block;font-size:11px;color:var(--ink-muted,#475569);margin-top:2px}
.alignment-yccd-col{max-width:210px;line-height:1.4}
.alignment-num-col{white-space:nowrap}
.alignment-btn-group{display:flex;flex-wrap:wrap;gap:4px}

.matrix-telemetry-strip{margin:10px 0 6px;padding:10px 12px;border:1px solid var(--border-subtle,#cbd5e1);border-radius:10px;background:var(--bg-subtle,#f8fafc);color:var(--ink,#0f172a)}
.matrix-telemetry-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.matrix-provider-chip{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;background:var(--brand-soft);color:var(--brand);border:1px solid var(--brand-border);font-size:12px}
.matrix-provider-chip i{width:7px;height:7px;border-radius:50%;background:currentColor}
.matrix-fallback-chip{padding:2px 9px;border-radius:999px;background:#fffbeb;color:#92400e;border:1px solid #fde68a;font-size:12px;font-weight:600}
.matrix-batch-chip{margin-left:auto;font-size:12px;font-weight:600;color:var(--ink-strong,#0f172a)}
.matrix-telemetry-progress{height:6px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:8px}
.matrix-telemetry-progress>span{display:block;height:100%;background:var(--brand);transition:width .2s ease}
.matrix-telemetry-note{margin:6px 0 0;font-size:12px;color:var(--ink-muted,#475569)}

.matrix-context-strip{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;margin:8px 0 6px;padding:9px 12px;border-radius:10px;background:var(--brand-soft,#e8f2fc);border:1px solid var(--brand-border,#b6d4f0);font-size:12.5px;color:var(--ink-strong,#0f1e2e)}
.matrix-context-main{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.matrix-context-step{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;background:var(--brand,#0f4c81);color:#ffffff;font-weight:700;font-size:11.5px;white-space:nowrap}
.matrix-context-slot{color:var(--ink,#1a2b3c);font-weight:500}
.matrix-context-progress{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px}
.matrix-context-bar{display:inline-block;width:96px;height:7px;border-radius:999px;background:rgba(15,76,129,.16);overflow:hidden;vertical-align:middle}
.matrix-context-bar>i{display:block;height:100%;background:var(--brand,#0f4c81);border-radius:999px;transition:width .2s ease}
.matrix-context-next{min-height:30px;padding:4px 10px;font-size:12px;border-radius:7px}

.telemetry-live-preview{margin-top:10px;border:1px solid var(--brand-border,#b6d4f0);border-radius:10px;background:var(--bg-surface,#ffffff);padding:10px 12px}
.telemetry-live-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:12px;color:var(--brand,#0f4c81)}
.telemetry-live-head span{color:var(--ink-muted,#4b6075);font-weight:500}
.telemetry-live-list{display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto;padding-right:4px}
.telemetry-live-card{border:1px solid var(--line,#dbe6f2);border-left:3px solid var(--brand,#0f4c81);border-radius:8px;padding:8px 10px;background:var(--bg-elevated,#fafcff)}
.telemetry-live-card.is-checking{border-style:dashed;border-left-style:solid;border-left-color:var(--warn,#b45309);background:var(--warn-bg,#fffbeb)}
.telemetry-live-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:4px;font-size:11.5px;color:var(--ink-muted,#4b6075)}
.telemetry-live-meta b{color:var(--brand,#0f4c81);font-size:12px}
.telemetry-preview-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:700;line-height:1.2;border:1px solid var(--border-strong,#cbd5e1);background:var(--bg-subtle,#f1f5f9);color:var(--ink-strong,#0f1e2e)}
.telemetry-preview-badge.is-checking{background:var(--warn-bg,#fef3c7);border-color:var(--warn-border,#f59e0b);color:var(--warn,#92400e)}
.telemetry-live-card p{margin:0;font-size:13px;line-height:1.5;color:var(--ink-strong,#0f1e2e)}
.telemetry-live-opts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;margin-top:6px;font-size:12px;color:var(--ink,#1a2b3c)}
.telemetry-live-opts b{color:var(--brand,#0f4c81)}
.matrix-paper-live-feed{margin-top:18px;border-top:1px solid #dbe6f2;padding-top:14px}
.matrix-paper-live-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font:600 13px/1.3 var(--font-ui,"Segoe UI",sans-serif);color:#0f4c81}
.matrix-paper-live-head span{font-weight:500;color:#475569;font-size:12px}
.matrix-paper-live-list{display:flex;flex-direction:column;gap:10px}
.matrix-paper-live-card{border:1px solid #dbe6f2;border-left:3px solid #0f4c81;border-radius:8px;padding:10px 12px;background:#fafcff;color:#1a2b3c}
.matrix-paper-live-card.is-checking{border-style:dashed;border-left-style:solid;border-left-color:#b45309;background:#fffbeb}
.matrix-paper-live-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px;font-size:12px;color:#475569}
.matrix-paper-live-meta b{color:#0f4c81}
.matrix-paper-live-opts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;margin-top:6px;font-size:12.5px;color:#1a2b3c}
html[data-theme="dark"] .telemetry-live-card.is-checking{background:rgba(245,158,11,.12);border-color:rgba(251,191,36,.42);border-left-color:#fbbf24}
html[data-theme="dark"] .telemetry-preview-badge.is-checking{background:#78350f;border-color:#d97706;color:#fef3c7}
html[data-theme="dark"] .matrix-paper-live-card .telemetry-preview-badge.is-checking{background:#fef3c7;border-color:#f59e0b;color:#92400e}
html[data-theme="dark"] .matrix-context-strip{background:#172540;border-color:#2d4a78;color:#e8eef7}
html[data-theme="dark"] .matrix-context-step{background:var(--accent);color:#ffffff}
html[data-theme="dark"] .matrix-context-slot{color:#e2e8f0}
html[data-theme="dark"] .matrix-context-bar{background:#334155}
html[data-theme="dark"] .matrix-context-bar>i{background:#60a5fa}
html[data-theme="dark"] .telemetry-live-preview{background:#131c2e;border-color:#2d3f5e}
html[data-theme="dark"] .telemetry-live-head{color:var(--accent)}
html[data-theme="dark"] .telemetry-live-card{background:#1a263d;border-color:#334666;border-left-color:#60a5fa}
html[data-theme="dark"] .telemetry-live-meta b,html[data-theme="dark"] .telemetry-live-opts b{color:var(--accent)}
html[data-theme="dark"] .telemetry-live-card p,html[data-theme="dark"] .telemetry-live-opts{color:#e8eef7}

.q-matrix-meta{display:inline-flex;flex-wrap:wrap;gap:4px;margin-left:6px;vertical-align:middle}
.q-matrix-badge{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid #cbd5e1;background:#f8fafc;color:#1e293b}
.q-matrix-badge.is-yccd{background:#fffbeb;border-color:#fde68a;color:#92400e}

.matrix-approval-modal{display:flex;flex-direction:column;gap:12px;color:var(--ink,#0f172a)}
.matrix-approval-pills{display:flex;flex-wrap:wrap;gap:6px}
.matrix-approval-pills .pill.is-ok{background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0}
.matrix-approval-pills .pill.is-danger{background:#fef2f2;color:#991b1b;border:1px solid #fecaca}
.matrix-approval-yccd{margin:0;padding:8px 10px;border-radius:8px;background:var(--bg-subtle,#f8fafc);border:1px solid var(--border-subtle,#e2e8f0);font-size:13px;color:var(--ink,#0f172a)}
.matrix-action-diff-card{border:1px solid var(--border-subtle,#d7e1ea);border-radius:10px;padding:12px;background:var(--bg-surface,#ffffff);color:var(--ink,#0f172a)}
.matrix-action-diff-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.matrix-action-kept-stem,.matrix-action-exp{margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--bg-subtle,#f8fafc);border:1px solid var(--border-subtle,#e2e8f0)}
.matrix-action-opts{margin:8px 0 0 20px;padding:0}
.tm-multi-track-cta{background:var(--brand)!important;border-color:var(--brand)!important;color:#ffffff!important;font-weight:600}

html[data-theme="dark"] .gdpt-presets-section,
html[data-theme="dark"] .workbench-alignment-panel,
html[data-theme="dark"] .matrix-action-diff-card,
html[data-theme="dark"] .matrix-chat-session{background:var(--bg-surface,#131c2e);color:#e8eef7;border-color:#2d3f5e}
html[data-theme="dark"] .gdpt-preset-card,
html[data-theme="dark"] .matrix-telemetry-strip,
html[data-theme="dark"] .matrix-approval-yccd,
html[data-theme="dark"] .matrix-action-kept-stem,
html[data-theme="dark"] .matrix-action-exp{background:#1a263d;color:#e8eef7;border-color:#334666}
html[data-theme="dark"] .gdpt-presets-head h2,
html[data-theme="dark"] .gdpt-preset-card h3,
html[data-theme="dark"] .gdpt-preset-stats,
html[data-theme="dark"] .alignment-title-row strong,
html[data-theme="dark"] .alignment-table th,
html[data-theme="dark"] .alignment-table td,
html[data-theme="dark"] .matrix-batch-chip,
html[data-theme="dark"] .matrix-approval-modal{color:#f8fafc}
html[data-theme="dark"] .gdpt-presets-head p,
html[data-theme="dark"] .gdpt-preset-meta,
html[data-theme="dark"] .gdpt-preset-notes,
html[data-theme="dark"] .alignment-sub,
html[data-theme="dark"] .alignment-topic,
html[data-theme="dark"] .alignment-level,
html[data-theme="dark"] .matrix-telemetry-note,
html[data-theme="dark"] .matrix-chat-session .hint,
html[data-theme="dark"] .matrix-quick-session #matrix-status,
html[data-theme="dark"] .matrix-quick-session .matrix-step,
html[data-theme="dark"] .matrix-quick-session #matrix-result-details>summary{color:#cbd5e1}
html[data-theme="dark"] .gdpt-presets-kicker{color:var(--accent)}
html[data-theme="dark"] .alignment-table th{background:#1a263d;border-color:#334666}
html[data-theme="dark"] .alignment-table td,
html[data-theme="dark"] .alignment-table-wrap{border-color:#334666}
html[data-theme="dark"] .gdpt-preset-actions button,
html[data-theme="dark"] .alignment-head-actions button,
html[data-theme="dark"] .alignment-preset-pill,
html[data-theme="dark"] .alignment-btn{background:#1e293b;border-color:#475569;color:#f8fafc}
html[data-theme="dark"] .gdpt-preset-actions button.primary,
html[data-theme="dark"] .alignment-btn.primary{background:#0f4c81;border-color:#4d9cff;color:#ffffff}
html[data-theme="dark"] .gdpt-preset-badge,
html[data-theme="dark"] .alignment-track-tag,
html[data-theme="dark"] .matrix-provider-chip{background:#172540;border-color:var(--brand-border);color:var(--accent)}
html[data-theme="dark"] .alignment-chip{background:#1e293b;border-color:#475569;color:#e2e8f0}
html[data-theme="dark"] .alignment-chip.is-ok,
html[data-theme="dark"] .alignment-badge.is-ok,
html[data-theme="dark"] .matrix-approval-pills .pill.is-ok{background:#064e3b;border-color:#059669;color:#d1fae5}
html[data-theme="dark"] .alignment-chip.is-warn,
html[data-theme="dark"] .alignment-badge.is-warn,
html[data-theme="dark"] .matrix-fallback-chip{background:#78350f;border-color:#d97706;color:#fef3c7}
html[data-theme="dark"] .alignment-badge.is-danger,
html[data-theme="dark"] .matrix-approval-pills .pill.is-danger{background:#7f1d1d;border-color:#dc2626;color:#fee2e2}
html[data-theme="dark"] .matrix-telemetry-progress{background:#334155}
html[data-theme="dark"] .matrix-telemetry-progress>span{background:#60a5fa}
html[data-theme="dark"] .paper,
html[data-theme="dark"] .document-page,
html[data-theme="dark"] .matrix-document-preview,
html[data-theme="dark"] .matrix-writing-paper{background:#ffffff!important;color:#1a2b3c!important}
html[data-theme="dark"] .paper .q-matrix-badge{background:#f1f5f9;border-color:#cbd5e1;color:#1e293b}
html[data-theme="dark"] .paper .q-matrix-badge.is-yccd{background:#fffbeb;border-color:#fde68a;color:#92400e}
.q-matrix-bar{display:none;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin:8px 0 4px;padding-top:6px;border-top:1px dashed #e2e8f0}
.question:hover .q-matrix-bar,.question:focus-within .q-matrix-bar,.question.selected .q-matrix-bar{display:flex}
.q-matrix-actions{display:flex;flex-wrap:wrap;gap:4px}
.q-matrix-bar .tiny-btn{font-size:11px;padding:3px 8px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;color:#1e293b;cursor:pointer}
.q-matrix-bar .tiny-btn:hover{background:var(--brand-soft);border-color:var(--brand-border);color:var(--brand)}
@media print{.workbench-alignment-panel,.q-matrix-bar{display:none!important}}
 `;
 document.head.append(style);
}
