import test from 'node:test';
import assert from 'node:assert/strict';
import {detailedSolutionSteps,hasSavedAnswer,needsAnswerOrSolution} from '../assets/ui/solution-steps.js';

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
test('Wave 13: chuẩn hóa alias type, chặn options rỗng fallback 4, hỗ trợ optionDocs & NFC bước giải',()=>{
 assert.equal(hasSavedAnswer({type:'tu_luan',explanation:'Lời giải tự luận'}),true);
 assert.equal(hasSavedAnswer({type:'short_answer',answerText:'12'}),true);
 assert.equal(hasSavedAnswer({type:'true_false',truthValues:[true,false,true,true]}),true);
 assert.equal(hasSavedAnswer({type:'mcq',options:[],answer:0}),false);
 assert.equal(hasSavedAnswer({type:'mcq',options:['A','B'],answer:2}),false);
 assert.equal(hasSavedAnswer({type:'mcq',optionDocs:[{type:'doc'},{type:'doc'}],answer:1}),true);
 const nfdStep='Tính đạo hàm'.normalize('NFD');
 assert.deepEqual(detailedSolutionSteps({explanation:'Tính đạo hàm',solutionSteps:[nfdStep]}),[]);
 assert.deepEqual(detailedSolutionSteps({explanation:'Khác',solutionSteps:['Bước 1: '+nfdStep,'Tính đạo hàm']}),[]);
});
