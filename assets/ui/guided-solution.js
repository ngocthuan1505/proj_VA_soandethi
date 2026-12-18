import {esc,extractApiErrorMessage,formatTeacherError} from './core.js';
import {validateMath} from './math-content.js';
import {resolveAuthoritativeExamRevision} from './matrix-synthesis.js';
import {renderMarkdownKatexHTML} from './reference.js';
import {readSolutionResponse} from './solution-progress.js';

const draftMap=new Map();
const appliedConfirmationIds=new Set();

function ensureGuidedSolutionStyles(){
 if(typeof document==='undefined'||document.getElementById('guided-solution-styles'))return;
 const style=document.createElement('style');
 style.id='guided-solution-styles';
 style.textContent=`
.guided-solution-shell{display:grid;gap:12px}
.guided-solution-meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12.5px;color:var(--muted)}
.guided-stem-preview{padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--panel-2, var(--panel));font-size:13.5px}
.guided-inputs-grid{display:grid;gap:10px}
.guided-field{display:grid;gap:5px;font-size:13px;font-weight:600}
.guided-field textarea{width:100%;font:inherit;font-weight:400;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--text);resize:vertical}
.guided-actions-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.guided-progress-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel-2, var(--panel))}
.guided-review-box{display:grid;gap:10px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--panel-2, var(--panel))}
.guided-compare-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.guided-compare-card{padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);display:grid;gap:6px;align-content:start}
.guided-compare-card h4{margin:0;font-size:13px}
.guided-katex-preview,.guided-steps-preview{padding:8px 10px;border:1px dashed var(--line);border-radius:8px;background:var(--panel);font-size:13px}
.guided-steps-preview{margin:0;padding-left:26px;display:grid;gap:6px}
.guided-conflict-box{display:grid;gap:8px}
`;
 document.head.append(style);
}

function parseStepLines(text){
 return String(text||'').split(/\r?\n+/).map(s=>s.trim()).filter(Boolean);
}

function draftKeyFor(examId,questionId){
 return `${examId}:${questionId}`;
}

function getOrInitDraft(exam,question){
 const key=draftKeyFor(exam.id,question.id);
 let draft=draftMap.get(key);
 if(!draft){
  const existingSteps=Array.isArray(question.solutionSteps)&&question.solutionSteps.length?question.solutionSteps:[];
  draft={
   teacherGuidance:'',
   stepOrderText:existingSteps.map(s=>typeof s==='string'?s:String(s?.text??s?.content??'')).filter(Boolean).join('\n'),
   proposal:null,
   editedExplanation:'',
   editedStepsText:'',
   errorText:'',
   conflictText:'',
   progressText:'',
   busy:false,
   approving:false,
   awaitingReload:false,
  };
  if(draftMap.size>=50)draftMap.delete(draftMap.keys().next().value);
  draftMap.set(key,draft);
 }
 return draft;
}

function renderComparisonHTML(draft,question){
 const stepsRequested=parseStepLines(draft.stepOrderText);
 const candidate=draft.proposal?.question||{};
 const aiSteps=Array.isArray(candidate.solutionSteps)?candidate.solutionSteps:[];
 const providerBadge=draft.proposal?.providerFamily
  ?`<span class="pill">${esc(draft.proposal.providerFamily)}</span>`
  :'';
 return `<div class="guided-compare-grid" data-guided-comparison>
  <div class="guided-compare-card">
   <h4>Định hướng giáo viên đã nhập</h4>
   <div class="hint">${draft.teacherGuidance.trim()?esc(draft.teacherGuidance.trim()):'Chưa nhập hướng dẫn riêng.'}</div>
   ${stepsRequested.length
    ?`<ol class="guided-steps-preview">${stepsRequested.map(step=>`<li>${esc(step)}</li>`).join('')}</ol>`
    :'<div class="hint">Chưa ép thứ tự bước cụ thể.</div>'}
   ${String(question.explanation||'').trim()
    ?`<div class="hint"><b>Lời giải đang lưu trên đề:</b> ${renderMarkdownKatexHTML(question.explanation)}</div>`
    :'<div class="hint">Câu trên đề chưa có lời giải lưu sẵn.</div>'}
  </div>
  <div class="guided-compare-card">
   <h4>Đề xuất AI vừa trả về ${providerBadge}</h4>
   <div class="read-formula">${String(candidate.explanation||'').trim()?renderMarkdownKatexHTML(candidate.explanation):'<span class="hint">Chưa có giải thích tổng quan.</span>'}</div>
   ${aiSteps.length
    ?`<ol class="guided-steps-preview">${aiSteps.map(step=>`<li class="read-formula">${renderMarkdownKatexHTML(step)}</li>`).join('')}</ol>`
    :''}
  </div>
 </div>`;
}

function renderExplanationPreview(draft){
 const text=String(draft.editedExplanation||'');
 if(text.length>12000)return '<span class="hint">Giải thích vượt 12.000 ký tự.</span>';
 return text.trim()?renderMarkdownKatexHTML(text):'<span class="hint">Chưa có giải thích tổng quan.</span>';
}
function renderStepsPreview(draft){
 const steps=parseStepLines(draft.editedStepsText);
 if(steps.length>12||steps.some(step=>step.length>12000))return '<li class="hint">Tối đa 12 bước, mỗi bước 12.000 ký tự.</li>';
 return steps.length?steps.map(step=>`<li class="read-formula">${renderMarkdownKatexHTML(step)}</li>`).join(''):'<li class="hint">Nhập từ 2 đến 12 bước (mỗi dòng 1 bước).</li>';
}
function renderPreviewHTML(draft){
 return {explanationHTML:renderExplanationPreview(draft),stepsHTML:renderStepsPreview(draft)};
}

function renderProposalSectionHTML(draft,question){
 if(!draft.proposal)return '';
 const {explanationHTML,stepsHTML}=renderPreviewHTML(draft);
 return `<section class="guided-review-box" data-guided-solution-proposal data-confirmation-id="${esc(draft.proposal.confirmationId||'')}">
  ${renderComparisonHTML(draft,question)}
  <label class="guided-field">
   <span>Giải thích tổng quan (chỉnh trực tiếp trước khi duyệt)</span>
   <textarea id="guided-edit-explanation" rows="3" maxlength="12000">${esc(draft.editedExplanation)}</textarea>
  </label>
  <div class="guided-katex-preview read-formula" data-guided-explanation-preview>${explanationHTML}</div>
  <label class="guided-field">
   <span>Các bước lời giải chi tiết (2–12 bước, mỗi bước một dòng)</span>
   <textarea id="guided-edit-steps" rows="5">${esc(draft.editedStepsText)}</textarea>
  </label>
  <ol class="guided-steps-preview" data-guided-steps-preview>${stepsHTML}</ol>
 </section>`;
}

/**
 * Mở hộp thoại cho giáo viên dẫn hướng, tạo, chỉnh sửa và duyệt lời giải từng bước gắn với snapshot đề/câu.
 */
export async function openGuidedSolutionModal(c,questionId,opts={}){
 ensureGuidedSolutionStyles();
 const resolveTargets=()=>{
  const exam=c.exam?.();
  const question=c.qget?.(questionId);
  return {exam,question};
 };
 const initial=resolveTargets();
 if(!initial.exam||!initial.question){
  c.toast?.('Không tìm thấy câu hỏi cần tạo lời giải.');
  return;
 }
 const draft=getOrInitDraft(initial.exam,initial.question);
 draft.busy=false;
 draft.approving=false;
 let statusFingerprint=opts.statusData?.config?.fingerprint||'';
 const session={abortController:null};

 const renderModalShell=()=>{
  const {exam,question}=resolveTargets();
  if(!exam||!question)return;
  const idx=exam.questions.indexOf(question)+1;
  const body=`<div id="guided-solution-root" class="guided-solution-shell" data-exam-id="${esc(exam.id)}" data-question-id="${esc(question.id)}">
   <div class="guided-solution-meta" id="guided-version-meta">
    <span>Câu ${idx}</span>
    <span class="pill">Đề bản ${exam.revision||1} · Câu v${question.v||1}</span>
   </div>
   <div class="guided-stem-preview read-formula">${renderMarkdownKatexHTML(question.stem||'')}</div>
   <div id="guided-conflict-region"></div>
   <div id="guided-error-region"></div>
   <div class="guided-inputs-grid">
    <label class="guided-field">
     <span>Hướng dẫn cho AI (tuỳ chọn, tối đa 2.000 ký tự)</span>
     <textarea id="guided-teacher-guidance" rows="3" maxlength="2000" placeholder="Ví dụ: Bước 1 nêu phương pháp giải, Bước 2 mới thay số và kết luận">${esc(draft.teacherGuidance)}</textarea>
    </label>
    <label class="guided-field">
     <span>Thứ tự bước mong muốn (mỗi bước một dòng, tối đa 12 bước)</span>
     <textarea id="guided-step-order" rows="3" placeholder="Bước 1: Nêu phương pháp&#10;Bước 2: Tính toán và kết luận">${esc(draft.stepOrderText)}</textarea>
    </label>
   </div>
   <div id="guided-progress-region" class="guided-actions-row"></div>
   <div id="guided-proposal-region"></div>
   <div class="modal-foot" id="guided-foot-region"></div>
  </div>`;
  c.modal(`Dẫn hướng lời giải · Câu ${idx}`,body);
 };

 const syncInputsToDraft=()=>{
  const gEl=document.getElementById('guided-teacher-guidance');
  const sEl=document.getElementById('guided-step-order');
  const exEl=document.getElementById('guided-edit-explanation');
  const stEl=document.getElementById('guided-edit-steps');
  if(gEl)draft.teacherGuidance=gEl.value;
  if(sEl)draft.stepOrderText=sEl.value;
  if(exEl)draft.editedExplanation=exEl.value;
  if(stEl)draft.editedStepsText=stEl.value;
 };

 const syncUiRegions=(rebuildProposal=false)=>{
  const root=document.getElementById('guided-solution-root');
  if(!root)return;
  root.querySelectorAll('textarea').forEach(el=>{el.disabled=Boolean(draft.approving||draft.awaitingReload);});
  const {exam,question}=resolveTargets();
  if(!exam||!question)return;
  const idx=exam.questions.indexOf(question)+1;
  const metaEl=document.getElementById('guided-version-meta');
  if(metaEl){
   metaEl.innerHTML=`<span>Câu ${idx}</span><span class="pill">Đề bản ${exam.revision||1} · Câu v${question.v||1}</span>`;
  }
  const conflictEl=document.getElementById('guided-conflict-region');
  if(conflictEl){
   conflictEl.innerHTML=draft.conflictText
    ?`<div class="alert guided-conflict-box" role="alert" data-guided-solution-conflict>
       <div>${esc(draft.conflictText)}</div>
       <div><button type="button" class="primary" data-action="guided-solution-reload">Tải lại đề mới nhất</button></div>
      </div>`
    :'';
  }
  const errorEl=document.getElementById('guided-error-region');
  if(errorEl){
   errorEl.innerHTML=draft.errorText
    ?`<div class="alert" role="alert" data-guided-solution-error>${esc(draft.errorText)}</div>`
    :'';
  }
  const progressEl=document.getElementById('guided-progress-region');
  if(progressEl){
   const genLabel=draft.proposal?'Tạo lại đề xuất':'Tạo đề xuất lời giải';
   const genCls=draft.proposal?'':'primary';
   progressEl.innerHTML=`<button type="button" class="${genCls}" data-guided-action="generate" ${draft.busy||draft.approving||draft.awaitingReload?'disabled':''}>${genLabel}</button>${draft.busy
    ?`<div class="guided-progress-bar" data-guided-solution-busy><span class="spinner" aria-hidden="true"></span><span role="status" data-guided-progress>${esc(draft.progressText||'Đang tạo đề xuất lời giải qua AI…')}</span><button type="button" data-guided-action="stop">Dừng chờ</button></div>`
    :''}`;
  }
  const propEl=document.getElementById('guided-proposal-region');
  if(propEl&&(rebuildProposal||!draft.proposal)){
   propEl.innerHTML=renderProposalSectionHTML(draft,question);
  }else if(propEl&&draft.proposal){
   const {explanationHTML,stepsHTML}=renderPreviewHTML(draft);
   const expPrev=propEl.querySelector('[data-guided-explanation-preview]');
   const stPrev=propEl.querySelector('[data-guided-steps-preview]');
   if(expPrev)expPrev.innerHTML=explanationHTML;
   if(stPrev)stPrev.innerHTML=stepsHTML;
  }
  const footEl=document.getElementById('guided-foot-region');
  if(footEl){
   const cid=draft.proposal?.confirmationId||'';
   const canApprove=Boolean(cid&&!draft.busy&&!draft.approving&&!draft.awaitingReload&&!appliedConfirmationIds.has(cid));
   if(draft.awaitingReload){footEl.innerHTML='<button type="button" data-action="close">Đóng</button>';root.querySelectorAll('textarea').forEach(el=>{el.disabled=true;});return;}
   footEl.innerHTML=`<button type="button" data-guided-action="discard" ${draft.approving?'disabled':''}>✕ Hủy, giữ nguyên câu</button><button type="button" class="primary" data-guided-action="approve" ${canApprove?'':'disabled'}>${draft.approving?'Đang áp dụng…':'Duyệt &amp; áp dụng'}</button>`;
  }
 };

 async function fetchLatestFingerprint(){
  const res=await fetch('/api/status',{headers:c.workspaceHeaders()}).catch(()=>null);
  const data=res?.ok?await res.json().catch(()=>null):null;
  if(data?.config?.fingerprint)statusFingerprint=data.config.fingerprint;
  return statusFingerprint;
 }

 async function generateProposal(){
  if(draft.busy||draft.approving||draft.awaitingReload)return;
  syncInputsToDraft();
  const {exam,question}=resolveTargets();
  if(!exam||!question)return;
  const stepOrder=parseStepLines(draft.stepOrderText).slice(0,12).map(s=>s.slice(0,500));
  const teacherGuidance=String(draft.teacherGuidance||'').trim().slice(0,2000);
  draft.busy=true;
  draft.errorText='';
  draft.conflictText='';
  draft.progressText='Đang chuẩn bị dữ liệu câu hỏi và hướng dẫn…';
  syncUiRegions();

  const controller=new AbortController();
  session.abortController=controller;
  try{
   const fingerprint=await fetchLatestFingerprint();
   const baseRevision=await resolveAuthoritativeExamRevision(exam,c);
   const headers={
    'Content-Type':'application/json',
    Accept:'text/event-stream, application/json',
    ...c.workspaceHeaders(),
   };
   if(fingerprint)headers['X-PoC-Config']=fingerprint;
   const body={
    examId:String(exam.id),
    baseRevision,
    questionId:String(question.id),
    questionVersion:Math.max(1,Number(question.v)||1),
    consent:true,
    teacherGuidance,
    stepOrder,
   };
   const response=await fetch('/api/assistant/solution',{
    method:'POST',
    headers,
    body:JSON.stringify(body),
    signal:controller.signal,
   });
   const result=await readSolutionResponse(response,ev=>{
    if(ev?.message){
     draft.progressText=String(ev.message);
     const pNode=document.querySelector('[data-guided-progress]');
     if(pNode)pNode.textContent=draft.progressText;
    }
   });
   const candidate=result?.proposal?.questions?.[0];
   if(!result?.confirmationId||!candidate){
    throw Error('AI chưa trả về đề xuất lời giải hợp lệ.');
   }
   const origExpl=String(candidate.explanation||'').trim();
   const origSteps=Array.isArray(candidate.solutionSteps)?candidate.solutionSteps.map(s=>String(s||'').trim()).filter(Boolean):[];
   draft.proposal={
    confirmationId:String(result.confirmationId),
    jobId:String(result.jobId||result.confirmationId),
    providerFamily:String(result.providerFamily||''),
    question:candidate,
    originalExplanation:origExpl,
    originalStepsText:origSteps.join('\n'),
   };
   draft.editedExplanation=origExpl;
   draft.editedStepsText=origSteps.join('\n');
   draft.busy=false;
   draft.progressText='';
   syncUiRegions(true);
  }catch(err){
   draft.busy=false;
   draft.progressText='';
   if(err?.name==='AbortError'){
    draft.errorText='Đã dừng chờ AI. Nội dung hướng dẫn và chỉnh sửa của thầy cô vẫn được giữ nguyên.';
    syncUiRegions();
    return;
   }
   if(err?.code==='stale_snapshot'){
    draft.conflictText=formatTeacherError(err,'Đề hoặc câu hỏi đã thay đổi ở nơi khác. Bấm “Tải lại đề mới nhất” để tiếp tục; nội dung bạn đã nhập vẫn được giữ.');
    syncUiRegions();
    return;
   }
   draft.errorText=formatTeacherError(err,'Chưa tạo được đề xuất lời giải. Nội dung bạn đã nhập vẫn được giữ.');
   syncUiRegions();
  }finally{
   if(session.abortController===controller)session.abortController=null;
  }
 }

 async function approveProposal(){
  if(draft.approving||draft.busy)return;
  syncInputsToDraft();
  const cid=draft.proposal?.confirmationId;
  if(!cid||appliedConfirmationIds.has(cid))return;
  const {exam}=resolveTargets();
  if(!exam)return;

  const curExpl=String(draft.editedExplanation??'').trim();
  const curSteps=parseStepLines(draft.editedStepsText);
  const origExpl=String(draft.proposal.originalExplanation??'').trim();
  const origSteps=parseStepLines(draft.proposal.originalStepsText);
  const isModified=curExpl!==origExpl||JSON.stringify(curSteps)!==JSON.stringify(origSteps);

  if(isModified){
   if(!curExpl||curExpl.length>12000){
    draft.errorText='Giải thích tổng quan cần có từ 1 đến 12.000 ký tự.';
    syncUiRegions();
    return;
   }
   if(curSteps.length<2||curSteps.length>12||curSteps.some(s=>!s||s.length>12000)){
    draft.errorText='Lời giải từng bước cần từ 2 đến 12 bước không rỗng (mỗi dòng là 1 bước).';
    syncUiRegions();
    return;
   }
   try{
    validateMath(curExpl);
    for(const step of curSteps)validateMath(step);
   }catch(mathErr){
    draft.errorText=formatTeacherError(mathErr,'Công thức LaTeX trong lời giải chưa hợp lệ.');
    syncUiRegions();
    return;
   }
  }

  draft.approving=true;
  draft.errorText='';
  draft.conflictText='';
  syncUiRegions();
  try{
   const headers={...c.workspaceHeaders()};
   const fetchInit={method:'POST',headers};
   if(isModified){
    headers['Content-Type']='application/json';
    fetchInit.body=JSON.stringify({explanation:curExpl,solutionSteps:curSteps});
   }
   const res=await fetch(`/api/exams/${encodeURIComponent(exam.id)}/edits/${encodeURIComponent(cid)}/confirm`,fetchInit);
   const payload=await res.json().catch(()=>null);
   if(res.status===409||payload?.code==='stale_snapshot'){
    draft.approving=false;
    draft.conflictText=extractApiErrorMessage(payload,'Đề hoặc câu hỏi đã bị sửa ở cửa sổ khác trước khi bạn kịp duyệt. Bấm “Tải lại đề mới nhất” để cập nhật; nội dung bạn đang chỉnh vẫn được giữ.');
    syncUiRegions();
    return;
   }
   if(!res.ok){
    draft.approving=false;
    draft.errorText=extractApiErrorMessage(payload,'Chưa áp dụng được lời giải vào đề.');
    syncUiRegions();
    return;
   }
   if(appliedConfirmationIds.size>=100)appliedConfirmationIds.delete(appliedConfirmationIds.values().next().value);
   appliedConfirmationIds.add(cid);
   draft.awaitingReload=true;
   draft.conflictText='';
   draft.errorText='';
   const {question}=resolveTargets();
   try{
    if(typeof c.reloadWorkspaceState!=='function')throw Error('Chưa có chức năng tải lại đề.');
    await c.reloadWorkspaceState({focusQuestionId:question?.id||questionId,solutionMode:'steps',clearStaleSolutionBasis:true});
   }catch(error){
    draft.approving=false;
    draft.conflictText='Lời giải đã lưu trên máy chủ nhưng chưa tải lại được. Bấm “Tải lại đề mới nhất”; không cần duyệt lại. '+formatTeacherError(error,'Chưa kết nối được máy chủ.');
    syncUiRegions();
    return;
   }
   draft.awaitingReload=false;
   draft.proposal=null;
   draft.approving=false;
   const dlg=document.getElementById('dialog');
   if(dlg?.open)dlg.close();
   c.toast?.('Đã duyệt và áp dụng lời giải vào đề.');
  }catch(err){
   draft.approving=false;
   draft.errorText=formatTeacherError(err,'Mất kết nối khi duyệt lời giải. Thử lại sau.');
   syncUiRegions();
  }
 }

 async function discardProposal(){
  if(draft.approving||draft.awaitingReload)return;
  if(session.abortController)session.abortController.abort();
  draft.busy=false;
  const {exam}=resolveTargets();
  const cid=draft.proposal?.confirmationId;
  if(exam&&cid&&!appliedConfirmationIds.has(cid)){
   await fetch(`/api/exams/${encodeURIComponent(exam.id)}/edits/${encodeURIComponent(cid)}/discard`,{
    method:'POST',
    headers:c.workspaceHeaders(),
   }).catch(()=>null);
  }
  draft.proposal=null;
  draft.editedExplanation='';
  draft.editedStepsText='';
  draft.errorText='';
  draft.conflictText='';
  const dlg=document.getElementById('dialog');
  if(dlg?.open)dlg.close();
 }

 async function reloadLatestExam(){
  syncInputsToDraft();
  draft.errorText='';
  try{
   if(typeof c.reloadWorkspaceState!=='function')throw Error('Chưa có chức năng tải lại đề.');
   await c.reloadWorkspaceState();
   if(draft.awaitingReload){
    draft.awaitingReload=false;draft.proposal=null;draft.conflictText='';
    document.getElementById('dialog')?.close();
    c.toast?.('Đã tải lời giải đã lưu trên máy chủ.');return;
   }
   draft.conflictText='';
   draft.proposal=null;
   const latestTargets=resolveTargets();
   const stemEl=document.querySelector('#guided-solution-root .guided-stem-preview');
   if(stemEl&&latestTargets.question)stemEl.innerHTML=renderMarkdownKatexHTML(latestTargets.question.stem||'');
   syncUiRegions(true);
   c.toast?.('Đã tải lại phiên bản đề mới nhất. Nội dung hướng dẫn bạn đang gõ vẫn được giữ.');
  }catch(err){
   draft.errorText=formatTeacherError(err,'Chưa tải được bản đề mới nhất.');
   syncUiRegions();
  }
 }

 renderModalShell();
 syncUiRegions(true);

 const root=document.getElementById('guided-solution-root');
 if(!root)return;
 let previewFrame=0;
 const previewDirty=new Set();
 const previewValues={};
 const schedulePreview=field=>{
  previewDirty.add(field);
  if(previewFrame)return;
  previewFrame=requestAnimationFrame(()=>{
   previewFrame=0;
   if(!root.isConnected||!document.getElementById('dialog')?.open||document.getElementById('guided-solution-root')!==root){previewDirty.clear();return;}
   for(const key of previewDirty){
    const value=key==='explanation'?draft.editedExplanation:draft.editedStepsText;
    if(previewValues[key]===value)continue;
    const target=root.querySelector(key==='explanation'?'[data-guided-explanation-preview]':'[data-guided-steps-preview]');
    if(target){target.innerHTML=key==='explanation'?renderExplanationPreview(draft):renderStepsPreview(draft);previewValues[key]=value;}
   }
   previewDirty.clear();
  });
 };
 root.addEventListener('input',event=>{
  const t=event.target;
  if(!t)return;
  if(t.id==='guided-teacher-guidance')draft.teacherGuidance=t.value;
  else if(t.id==='guided-step-order')draft.stepOrderText=t.value;
  else if(t.id==='guided-edit-explanation'){
   draft.editedExplanation=t.value;
   schedulePreview('explanation');
  }else if(t.id==='guided-edit-steps'){
   draft.editedStepsText=t.value;
   schedulePreview('steps');
  }
 });
 root.addEventListener('click',event=>{
  const reloadBtn=event.target.closest?.('[data-action="guided-solution-reload"]');
  if(reloadBtn){
   event.preventDefault();
   event.stopPropagation();
   void reloadLatestExam();
   return;
  }
  const btnEl=event.target.closest?.('[data-guided-action]');
  if(!btnEl)return;
  event.preventDefault();
  event.stopPropagation();
  const action=btnEl.dataset.guidedAction;
  if(action==='generate')void generateProposal();
  else if(action==='stop'){
   if(session.abortController)session.abortController.abort();
  }else if(action==='approve')void approveProposal();
  else if(action==='discard')void discardProposal();
 });
 const dlg=document.getElementById('dialog');
 dlg?.addEventListener('close',()=>{
  if(previewFrame)cancelAnimationFrame(previewFrame);
  previewFrame=0;previewDirty.clear();
  if(session.abortController)session.abortController.abort();
  draft.busy=false;
 },{once:true});
}
