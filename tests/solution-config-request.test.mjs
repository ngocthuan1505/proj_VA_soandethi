import assert from 'node:assert/strict';
import test from 'node:test';
import {buildMatrixActionDraft} from '../matrix-synthesis.js';

const question={id:'q-config',v:1,type:'mcq',level:0,points:1,stem:'Tính $2+3$.',options:['5','6','7','8'],answer:0,explanation:'Kết quả là 5.'};
const exam={id:'exam-config',revision:1,questions:[question]};
const request={action:'generate-solution',questionId:question.id};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});

test('solution generation reads the current fingerprint for each request',async()=>{
 for(const fingerprint of ['config-before','config-after']){
  const calls=[];
  const fetchImpl=async(url,options={})=>{
   calls.push({url,options});
   if(url==='/api/config')return json({fingerprint});
   if(url==='/api/assistant/solution'){
    assert.equal(options.headers['X-PoC-Config'],fingerprint);
    assert.deepEqual(JSON.parse(options.body),{examId:exam.id,baseRevision:1,questionId:question.id,questionVersion:1,consent:true});
    return json({status:'complete',jobId:'job-config',proposal:{questions:[{...question,solutionSteps:['Xác định hai số hạng là 2 và 3.','Cộng hai số hạng: $2+3=5$.','Vậy chọn phương án A.']}]}});
   }
   if(url.endsWith('/events'))return json({},404);
   throw Error(`Unexpected request: ${url}`);
  };
  const before=structuredClone(exam);
  const draft=await buildMatrixActionDraft({exam:()=>exam},request,{fetchImpl});
  assert.equal(calls[0].url,'/api/config');
  assert.deepEqual(calls.map(c=>c.url),['/api/config','/api/assistant/solution']);
  assert.equal(draft.changes[0].after.solutionSteps.length,3);
  assert.deepEqual(exam,before,'Generating a preview must not mutate the exam');
 }
});

test('a real configuration change remains blocked without replaying generation',async()=>{
 let generations=0;
 const fetchImpl=async(url)=>{
  if(url==='/api/config')return json({fingerprint:'previous'});
  if(url==='/api/assistant/solution'){
   generations++;
   return json({code:'config_changed',error:'Cấu hình AI đã đổi.'},409);
  }
  throw Error(`Unexpected request: ${url}`);
 };
 await assert.rejects(buildMatrixActionDraft({exam:()=>exam},request,{fetchImpl}),err=>err.status===409&&err.code==='config_changed');
 assert.equal(generations,1);
 assert.equal(question.v,1);
});

test('missing configuration stops before submitting any AI task',async()=>{
 const calls=[];
 await assert.rejects(buildMatrixActionDraft({exam:()=>exam},request,{fetchImpl:async(url)=>{
  calls.push(url);
  return json({});
 }}),/Chưa đọc được cấu hình AI/);
 assert.deepEqual(calls,['/api/config']);
});
