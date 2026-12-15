import {esc,clone,touch,check,recordCheck,questionAnswer,extractApiErrorMessage,formatQuestionAnswerText,evaluateQuestionCheckComparison,buildIndependentCheckPayload} from './core.js';
import {flushEditor,reconcileEditorRich} from './editor.js';
import {richTextHTML} from './math-content.js';
import {documentPlain} from './rich-document.js';
import {renderMarkdownKatexHTML} from './reference.js';
import {documentPages,selectedDocumentPages,sourcePageLabel} from './assistant-sources.js';
import {citationContextHTML,resolveCitationContext} from './citation-context.js';

const CHECK_TYPE_ALIASES={
 mcq:'mcq',
 choice:'mcq',
 multichoice:'mcq',
 'multiple choice':'mcq',
 'trac nghiem':'mcq',
 tracnghiem:'mcq',
 truefalse:'truefalse',
 'true false':'truefalse',
 tf:'truefalse',
 'dung sai':'truefalse',
 dungsai:'truefalse',
 short:'short',
 'short answer':'short',
 shortanswer:'short',
 'tra loi ngan':'short',
 traloingan:'short',
 essay:'essay',
 'tu luan':'essay',
 tuluan:'essay',
};
function normalizeCheckQuestionType(rawType){
 const raw=String(rawType??'').normalize('NFC').trim().toLowerCase();
 if(!raw)return 'mcq';
 const folded=raw.replace(/[-_\s]+/g,' ').trim();
 return CHECK_TYPE_ALIASES[raw]||CHECK_TYPE_ALIASES[folded]||'mcq';
}
function savedCheckAnswer(q,qType){
 const norm=q&&typeof q==='object'&&q.type!==qType?{...q,type:qType}:q;
 return questionAnswer(norm);
}

export function checkEvidenceHTML(evidenceList,docs=[]){
 const items=Array.isArray(evidenceList)?evidenceList:[],docList=Array.isArray(docs)?docs:[];
 return items.map(e=>{
  const resolved=resolveCitationContext(e,docList);
  const openButton=resolved.hasSourceDoc&&resolved.locator.kind==='page'
   ?`<p><button type="button" data-action="source" data-doc="${esc(resolved.sourceId)}" data-page="${esc(resolved.locator.index)}">Mở nguồn để đối chiếu</button></p>`
   :'';
  return `<div class="question-check-citation">${citationContextHTML(e,docList)}${openButton}</div>`;
 }).join('');
}

export const answerLabel=(type,answer)=>{
 const qType=normalizeCheckQuestionType(type);
 if(answer===null||answer===undefined)return 'Chưa kết luận';
 if(qType==='truefalse'&&Array.isArray(answer))return answer.map((v,i)=>`${i+1}. ${v===true?'Đúng':v===false?'Sai':'Chưa rõ'}`).join(' · ');
 return formatQuestionAnswerText(answer,qType)||'Chưa kết luận';
};
function inlineAnswerHTML(type,answer){
 const qType=normalizeCheckQuestionType(type);
 const text=answerLabel(qType,answer);
 return qType==='short'?renderMarkdownKatexHTML(text).replace(/^<p>([\s\S]*)<\/p>$/i,'$1'):esc(text);
}
export function selectedCheckSources(exam,q){
 const docs=Array.isArray(exam?.docs)?exam.docs:[];
 const chosen=new Set(Array.isArray(exam?.assistantSources)?exam.assistantSources:[]);
 if(q?.source?.docId)chosen.add(q.source.docId);
 return docs.filter(d=>d&&chosen.has(d.id)).flatMap(d=>{
  const hasDocPageLock=(Array.isArray(d.selectedPages)&&d.selectedPages.length>0)||(Array.isArray(exam?.assistantSourcePages?.[d.id])&&exam.assistantSourcePages[d.id].length>0);
  let pages;
  if(hasDocPageLock){
   pages=selectedDocumentPages(exam||{},d);
   if(Array.isArray(d.selectedPages)&&d.selectedPages.length>0){
    const allowed=new Set(d.selectedPages.map(Number));
    pages=pages.filter(p=>allowed.has(Number(p.number)));
   }
  }else{
   const selected=selectedDocumentPages(exam||{},d);
   pages=q?.source?.docId===d.id?documentPages(d).filter(p=>p.number===q.source.page||selected.includes(p)):selected;
  }
  return pages.filter(p=>p.text?.trim()).map(p=>({sourceId:d.id,sourceVersion:d.version||1,locator:{kind:'page',index:p.number},label:`${d.name} · ${sourcePageLabel(d,p.number)}`,length:p.text.length}));
 });
}
const errorMessage=result=>extractApiErrorMessage(result,'Chưa kiểm được câu. Hãy mở lại và thử lại.');
export async function openQuestionCheck(c,workspaceHeaders){
 const exam=c.exam(),q=c.qget(c.getSelected());if(!q)throw Error('Chọn một câu trước khi giải lại.');
 const qType=normalizeCheckQuestionType(q.type);
 const stemDisplay=q.stem||documentPlain(q.richDoc);
 const identity={examId:exam.id,questionId:q.id,version:q.v,revision:exam.revision};
 await (c.ensureSaved?c.ensureSaved():c.persist());const response=await fetch('/api/status',{headers:workspaceHeaders}),status=await response.json();if(!response.ok)throw Error(errorMessage(status));
 const current=()=>c.exam().id===identity.examId&&c.qget(identity.questionId)?.v===identity.version;
 if(!current()||c.exam().revision!==identity.revision)throw Error('Đề đã đổi; mở lại câu cần kiểm.');
 const sources=selectedCheckSources(exam,q),reviewer=status.reviewer||{provider:status.aiProvider,model:status.model};
 c.modal('Giải lại & đối chiếu',`<div class="scope"><small>Câu v${q.v}</small><div>${richTextHTML(stemDisplay)}</div></div><p class="hint">Bộ giải chỉ nhận đề bài, phương án và nguồn được chọn. Đáp án, lời giải và barem đang lưu được giữ lại để so sánh. Không tự sửa đề hoặc duyệt câu.</p><form id="question-check-form"><fieldset><legend>Nguồn đối chiếu</legend>${sources.length?sources.map((s,i)=>`<label class="consent"><input type="checkbox" name="check-source" value="${i}" checked> ${esc(s.label)} · ${s.length.toLocaleString('vi-VN')} ký tự</label>`).join(''):'<p class="hint">Chưa chọn nguồn. Có thể giải từ đề bài; kết quả sẽ ghi rõ chưa có căn cứ nguồn.</p>'}</fieldset><p class="hint">Đường kiểm: ${esc(reviewer.provider)} · ${esc(reviewer.model)}. Một số mẫu phép tính đơn giản được kiểm tại máy.</p><label class="consent"><input type="checkbox" id="question-check-consent" required> Cho phép gửi câu và các trang nguồn đã chọn tới kết nối kiểm này.</label><p data-check-error role="alert"></p><div class="modal-foot"><button type="button" data-action="close">Để sau</button><button type="submit" class="primary">Giải lại & đối chiếu</button></div></form>`);
 const form=document.querySelector('#question-check-form');let running=false,busyMessage=null;
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();if(running)return;
  const error=form.querySelector('[data-check-error]');error.textContent='';
  try{
   if(!flushEditor())throw Error('Gõ xong chữ đang nhập rồi thử lại.');
   if(!current()||c.exam().revision!==identity.revision)throw Error('Đề hoặc câu đã đổi; mở lại trước khi kiểm.');
   if(!form.querySelector('#question-check-consent').checked)throw Error('Cần xác nhận kết nối trước khi gửi.');
   const selected=[...form.querySelectorAll('[name=check-source]:checked')].map(n=>sources[Number(n.value)]);
   if(selected.length>12||selected.reduce((n,s)=>n+s.length,0)>12000)throw Error('Chọn tối đa 12 trang và 12.000 ký tự nguồn trong lượt kiểm này.');
   running=true;form.querySelector('[type=submit]').disabled=true;
   c.modal('Đang giải lại','<p role="status" data-check-running>Đang giải độc lập, chưa gửi đáp án hoặc lời giải đang lưu…</p><p class="hint">Đóng hộp này không tự hủy yêu cầu đang chạy. Kết quả không đổi nội dung câu.</p>');
   busyMessage=document.querySelector('[data-check-running]');
   const reply=await fetch(`/api/exams/${identity.examId}/questions/${identity.questionId}/check`,{method:'POST',headers:{...workspaceHeaders,'Content-Type':'application/json','X-PoC-Config':status.config.fingerprint},body:JSON.stringify({baseRevision:identity.revision,questionVersion:identity.version,consent:true,requireEvidence:selected.length>0,sources:selected.map(({sourceId,sourceVersion,locator})=>({sourceId,sourceVersion,locator}))})});
   const result=await reply.json();if(!reply.ok)throw Error(errorMessage(result));
   if(!current()||c.exam().revision!==identity.revision)throw Error('Câu hoặc đề đã đổi trong lúc giải; chưa lưu kết quả cũ.');
   const problems=[];
   const normQ=q.type===qType?q:{...q,type:qType};
   const cmp=evaluateQuestionCheckComparison(normQ,result.answer,{uncertain:Boolean(result.uncertain)});
   if(result.comparison==='disagrees'&&cmp.mismatchMessage)problems.push(cmp.mismatchMessage);
   else if(cmp.verdict==='mismatch'&&cmp.mismatchMessage)problems.push(cmp.mismatchMessage);
   if(result.uncertain)problems.push('Bộ giải chưa đủ chắc chắn; cần rà soát, không dùng tự động.');
   if((result.comparison==='needs_review'||cmp.verdict==='inconclusive')&&!result.uncertain)problems.push('Chưa kết luận tương đương đáp án/lời giải/barem; giáo viên cần đối chiếu.');
   if(!result.evidence?.length&&result.method!=='local_arithmetic')problems.push('Chưa có trích dẫn khớp nguồn để đối chiếu.');
   const method=result.method==='local_arithmetic'?'Phép tính độc lập tại máy':`AI giải độc lập · ${reviewer.provider} · ${reviewer.model}`;
   const nextIndependentCheck=buildIndependentCheckPayload(normQ,result,{provider:reviewer.provider,model:reviewer.model});
   c.change('Giải lại câu '+(exam.questions.indexOf(q)+1),()=>{q.independentCheck=nextIndependentCheck;recordCheck(q,{version:q.v,status:problems.length?'review':'consistent',problems,evidence:result.explanation,at:Date.now(),method,solver:result});},{renderPage:false});
   await c.persist();c.refreshInline();
   const reviewRevision=c.exam().revision,before=clone({answer:savedCheckAnswer(q,qType),explanation:q.explanation});
   if(!busyMessage.isConnected||!document.querySelector('#dialog').open){c.toast('Đã lưu kết quả giải lại cho câu đã chọn. Mở Rà soát để xem.');return;}
   const canApply=!result.uncertain&&result.answer!==null&&qType!=='essay';
   c.modal('Kết quả giải lại',`<p role="status" class="alert ${problems.length?'':'success'}">${esc(problems.join(' ')||'Chưa thấy bất đồng trong lần kiểm này. Kết quả AI vẫn cần giáo viên xem lại.')}</p><p class="hint">${esc(method)} · Câu v${q.v}. Không đánh giá đầy đủ mức nhận thức hoặc mọi khía cạnh kiến thức.</p><div class="diff question-check-comparison ${result.uncertain?'uncertain':''}"><del><b>Đang lưu · ${inlineAnswerHTML(qType,savedCheckAnswer(q,qType))}</b><br>${richTextHTML(q.explanation||'Chưa có lời giải')}</del><ins><b>Giải lại · ${inlineAnswerHTML(qType,result.answer)}</b><br>${richTextHTML(result.explanation)}</ins></div>${checkEvidenceHTML(result.evidence,c.exam()?.docs||exam.docs||[])}${qType==='essay'?'<p class="hint">Lời giải và barem tự luận giữ nguyên. Có thể nhờ chat sửa đồng bộ sau khi đối chiếu.</p>':''}<div class="modal-foot"><button type="button" data-action="close">Đóng</button>${canApply?'<button type="button" data-use-checked-answer>Dùng đáp án & lời giải này</button>':''}<button type="button" data-action="approve-question" data-id="${esc(q.id)}" data-version="${q.v}" class="primary">Tôi đã rà soát · duyệt câu hiện tại</button></div>`);
   document.querySelector('[data-use-checked-answer]')?.addEventListener('click',async event=>{
    const button=event.currentTarget;button.disabled=true;
    try{
     if(!flushEditor())throw Error('Gõ xong chữ đang nhập rồi thử lại.');
     if(!current()||c.exam().revision!==reviewRevision||JSON.stringify(savedCheckAnswer(q,qType))!==JSON.stringify(before.answer)||q.explanation!==before.explanation)throw Error('Câu đã đổi; giải lại trước khi áp dụng.');
     const explanationDoc=reconcileEditorRich(q.explanationDoc,q.explanation||'',result.explanation);
     c.change('Dùng kết quả giải lại sau đối chiếu',()=>{
      if(qType==='short')q.answerText=result.answer;
      else if(qType==='truefalse')q.truthValues=clone(result.answer);
      else q.answer=result.answer;
      q.answerKnown=true;
      q.explanation=result.explanation;
      q.explanationDoc=explanationDoc;
      if(q.independentCheck&&typeof q.independentCheck==='object'){
       q.independentCheck={...q.independentCheck,verdict:'matched',matched:true,uncertain:false,reason:null};
      }
      touch(q);
      check(exam,q);
     });
     await c.persist();document.querySelector('#dialog').close();c.toast('Đã dùng kết quả; bản mới cần rà soát và duyệt lại. Có thể hoàn tác.');
    }catch(e){button.disabled=false;c.toast(e.message);}
   });
  }catch(e){running=false;if(form.isConnected){error.textContent=e.message;form.querySelector('[type=submit]').disabled=false;}else if(!busyMessage?.isConnected||!document.querySelector('#dialog').open)c.toast(e.message);else c.modal('Chưa hoàn tất kiểm câu',`<p role="alert">${esc(e.message)}</p><p class="hint">Chưa dùng đáp án hoặc lời giải mới. Mở lại kiểm câu để thử tiếp.</p>`);}
 };
}
