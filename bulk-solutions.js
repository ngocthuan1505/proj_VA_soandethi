import {needsAnswerOrSolution} from './solution-steps.js';
import {buildMatrixActionDraft} from './matrix-synthesis.js';
import {clone,uid} from './core.js';

export function missingDetailedSolutions(exam){
 return (exam?.questions||[]).filter(needsAnswerOrSolution);
}

export function bulkSolutionToolbarHTML(exam,{teacher=false}={}){
 if(!teacher||!exam?.questions?.length)return '';
 const missing=missingDetailedSolutions(exam).length,done=exam.questions.length-missing;
 if(!missing)return '';
 return `<div class="bulk-solution-toolbar" role="region" aria-label="Bổ sung lời giải chi tiết"><div class="bulk-solution-summary"><b>Lời giải chi tiết</b><span>${missing} câu cần bổ sung${done?` · ${done} câu đã có`:''}</span></div><button type="button" class="primary" data-action="generate-all-solutions" aria-label="Giải chi tiết ${missing} câu còn thiếu">Giải ${missing} câu</button></div>`;
}

// Gửi tuần tự để không tranh hạn mức model. Mỗi câu vẫn do backend kiểm snapshot,
// gọi model và kiểm công thức; các kết quả được gom thành một bản xem trước.
export async function buildBulkSolutionDraft(context,options={}){
 const exam=clone(context.exam()),pending=missingDetailedSolutions(exam);
 const skipped=exam.questions.length-pending.length,changes=[],failures=[],issues=[];
 const draftId='draft_'+uid();
 let completed=0;
 const report=current=>options.onProgress?.({total:pending.length,completed,generated:changes.length,failed:failures.length,skipped,current});
 for(const question of pending){
  if(options.signal?.aborted)break;
  const current=context.exam();
  if(current.id!==exam.id||current.revision!==exam.revision)throw Error('Đề đã đổi trong lúc giải. Hãy chạy lại để tránh ghi đè nội dung mới.');
  const ordinal=exam.questions.findIndex(q=>q.id===question.id);
  report(ordinal+1);
  try{
   const draft=await buildMatrixActionDraft(context,{action:'generate-solution',exam,questionId:question.id,slot:{ordinal,type:question.type,level:question.level,topic:question.topic,points:question.points}},{fetchImpl:options.fetchImpl,signal:options.signal,onProgress:event=>options.onStage?.({...event,questionNumber:ordinal+1})});
   changes.push(...draft.changes);
   issues.push(...(draft.mathCheck?.issues||[]));
  }catch(error){
   if(options.signal?.aborted)break;
   if(['stale_snapshot','config_changed','job_limit'].includes(error.code))throw error;
   failures.push({questionId:question.id,ordinal,message:error.message});
  }
  completed++;
  report(null);
 }
 return {draftId,action:'generate-all-solutions',title:'Duyệt lời giải chi tiết toàn bộ đề',summaryLabel:'Bổ sung lời giải chi tiết cho các câu còn thiếu',examId:exam.id,baseRevision:exam.revision,questionId:null,slot:{},changes,mathCheck:{ok:!issues.length,issues},bulk:{total:pending.length,completed,skipped,failures,cancelled:Boolean(options.signal?.aborted)}};
}
