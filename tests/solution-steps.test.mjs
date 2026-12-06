import test from 'node:test';
import assert from 'node:assert/strict';
import {detailedSolutionSteps,hasSavedAnswer,needsAnswerOrSolution} from '../solution-steps.js';

test('Nút bổ sung dựa vào cả đáp án và lời giải chi tiết',()=>{
 const steps=['Xác định dữ kiện.','Tính toán rồi kết luận.'];
 const complete={type:'mcq',options:['A','B','C','D'],answer:0,solutionSteps:steps};
 assert.equal(needsAnswerOrSolution(complete),false);
 assert.equal(needsAnswerOrSolution({...complete,answer:null}),true);
 assert.equal(needsAnswerOrSolution({...complete,answerKnown:false}),true);
 assert.equal(needsAnswerOrSolution({...complete,solutionSteps:[]}),true);
 assert.equal(hasSavedAnswer({type:'truefalse',truthValues:[true,false,true,false]}),true);
 assert.equal(hasSavedAnswer({type:'truefalse',truthValues:[true,false]}),false);
 assert.equal(hasSavedAnswer({type:'short',answerText:'0'}),true);
 assert.equal(hasSavedAnswer({type:'short',answerText:' '}),false);
 assert.equal(needsAnswerOrSolution({type:'essay',solutionSteps:steps}),false);
});
test('Không tự lấy bản tóm tắt hoặc tách câu làm lời giải chi tiết',()=>{
 assert.deepEqual(detailedSolutionSteps({explanation:'Tính đạo hàm. Kết luận.',solutionSteps:[]}),[]);
 assert.deepEqual(detailedSolutionSteps({explanation:'Tính đạo hàm. Kết luận.',solutionSteps:['Tính đạo hàm.','Kết luận.']}),[]);
 assert.deepEqual(detailedSolutionSteps({explanation:'$x=1$',solutionSteps:['$x=1$']}),[]);
});
test('Giữ các bước có phương pháp, biến đổi và kết luận riêng',()=>{
 const steps=['Đưa về tích $3(x-1)(x+1)>0$.','Xét dấu: hệ số đầu dương, tích dương ngoài hai nghiệm.','Kết luận $x<-1$ hoặc $x>1$.'];
 assert.deepEqual(detailedSolutionSteps({explanation:'Hàm tăng ngoài hai nghiệm.',solutionSteps:steps}),steps);
});
