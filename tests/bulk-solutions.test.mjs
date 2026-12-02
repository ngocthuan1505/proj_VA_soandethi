import test from 'node:test';
import assert from 'node:assert/strict';
import {missingDetailedSolutions,buildBulkSolutionDraft,bulkSolutionToolbarHTML} from '../bulk-solutions.js';
import {applyApprovedMatrixAction} from '../matrix-synthesis.js';

const makeExam=()=>({id:'bulk-exam',revision:1,questions:[
 {id:'done',v:1,type:'mcq',stem:'Tính $2+3$.',options:['5','6','7','8'],answer:0,explanation:'Bằng 5.',solutionSteps:['Cộng hai số đã cho.','Kết quả $2+3=5$.']},
 {id:'missing-1',v:1,type:'short',stem:'Tính $1+1$.',answerText:'2'},
 {id:'missing-2',v:1,type:'essay',stem:'Tính $3+4$.'},
]});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
function mockFetch(exam,{fail,controller}={}){
 const requested=[];
 const fetchImpl=async(url,options={})=>{
  if(url==='/api/config')return json({fingerprint:'current'});
  assert.equal(url,'/api/assistant/solution');
  const {questionId}=JSON.parse(options.body);requested.push(questionId);
  if(questionId===fail)return json({code:'provider_timeout',error:'Hết thời gian chờ'},409);
  controller?.abort();
  return json({status:'complete',proposal:{questions:[{...exam.questions.find(q=>q.id===questionId),explanation:'Đã tính được tổng.',solutionSteps:['Xác định các số hạng.','Thực hiện phép cộng.','Kết luận kết quả.']}]}});
 };
 return {fetchImpl,requested};
}

test('bulk generates only missing solutions and applies them after approval',async()=>{
 const exam=makeExam(),before=structuredClone(exam),progress=[];
 const context={exam:()=>exam,change:(_label,fn)=>{fn(exam);exam.revision++;},persist:async()=>{}};
 const mock=mockFetch(exam);
 assert.equal(missingDetailedSolutions(exam).length,2);
 const draft=await buildBulkSolutionDraft(context,{...mock,onProgress:p=>progress.push(p)});
 assert.deepEqual(mock.requested,['missing-1','missing-2']);
 assert.deepEqual(exam,before);
 assert.equal(draft.bulk.skipped,1);assert.equal(draft.changes.length,2);
 await applyApprovedMatrixAction(context,draft);
 assert.deepEqual(exam.questions[0],before.questions[0]);
 assert.equal(missingDetailedSolutions(exam).length,0);
 assert.ok(progress.some(p=>p.completed===2&&p.generated===2));
 assert.equal(bulkSolutionToolbarHTML(exam,{teacher:true}),'');
 assert.equal(bulkSolutionToolbarHTML(exam), '');
});

test('all solved means zero AI requests',async()=>{
 const exam=makeExam();exam.questions=[exam.questions[0]];
 const draft=await buildBulkSolutionDraft({exam:()=>exam},{fetchImpl:()=>{throw Error('Must not call AI');}});
 assert.equal(draft.changes.length,0);assert.equal(draft.bulk.skipped,1);
});

test('failure of one question keeps other previews and reports its index',async()=>{
 const exam=makeExam(),mock=mockFetch(exam,{fail:'missing-1'});
 const draft=await buildBulkSolutionDraft({exam:()=>exam},mock);
 assert.equal(draft.changes.length,1);assert.equal(draft.changes[0].id,'missing-2');
 assert.equal(draft.bulk.failures[0].ordinal,1);
});

test('stop preserves completed previews and does not call the next question',async()=>{
 const exam=makeExam(),controller=new AbortController(),mock=mockFetch(exam,{controller});
 const draft=await buildBulkSolutionDraft({exam:()=>exam},{...mock,signal:controller.signal});
 assert.equal(draft.bulk.cancelled,true);assert.deepEqual(mock.requested,['missing-1']);
 assert.equal(draft.changes.length,1);
});

test('changed configuration stops the batch rather than retrying every question',async()=>{
 const exam=makeExam();let calls=0;
 await assert.rejects(buildBulkSolutionDraft({exam:()=>exam},{fetchImpl:async(url)=>{
  if(url==='/api/config')return json({fingerprint:'current'});
  calls++;return json({error:'Cấu hình đã đổi',code:'config_changed'},409);
 }}),e=>e.code==='config_changed');
 assert.equal(calls,1);
});
