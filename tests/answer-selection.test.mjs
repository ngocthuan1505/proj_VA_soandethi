import test from 'node:test';import assert from 'node:assert/strict';
import {setQuestionMcqAnswer,toggleQuestionApprovalInExam} from '../assets/ui/reference.js';
import {sample,approveQuestion,check,isApproved} from '../assets/ui/core.js';
import {menuIcon} from '../assets/ui/menu-icons.js';
test('Duyệt đáp án thay đổi không thay bản gốc; đổi lại phải duyệt lại',()=>{
 const exam=sample(),q=exam.questions[0],original=q.answer,other=(original+1)%4;
 approveQuestion(q);setQuestionMcqAnswer(exam,q.id,other);check(exam,q);
 assert.equal(isApproved(q),false);
 assert.equal(toggleQuestionApprovalInExam(exam,q),true);
 assert.equal(isApproved(q),true);assert.equal(q.answerOriginal,original);
 assert.ok(q.check.problems.some(p=>p.startsWith('Bất đồng:')));
 setQuestionMcqAnswer(exam,q.id,original);check(exam,q);
 assert.equal(isApproved(q),false);assert.equal(q.answerReview.status,'pending');
 toggleQuestionApprovalInExam(exam,q);assert.equal(isApproved(q),true);
 toggleQuestionApprovalInExam(exam,q);assert.equal(isApproved(q),false);
});
test('Giữ đáp án gốc khi đổi nhiều lần và tải lại dữ liệu',()=>{
 const exam=sample(),q=exam.questions[0],original=q.answer;
 setQuestionMcqAnswer(exam,q.id,(original+1)%4);
 setQuestionMcqAnswer(exam,q.id,(original+2)%4);
 assert.equal(q.answerOriginal,original);
 const saved=JSON.parse(JSON.stringify(exam));
 setQuestionMcqAnswer(saved,q.id,original);
 assert.equal(saved.questions[0].answerOriginal,original);
 assert.equal(saved.questions[0].answer,original);
});
test('Đổi đáp án bỏ duyệt cũ, ghi phiên bản và phát hiện bất đồng từ dữ kiện',()=>{
 const exam=sample(),q=exam.questions[0];approveQuestion(q);const original=q.answer;
 const wrong=(original+1)%4,version=q.v;setQuestionMcqAnswer(exam,q.id,wrong);check(exam,q);
 assert.equal(q.answer,wrong);assert.equal(q.v,version+1);assert.equal(isApproved(q),false);assert.equal(q.answerReview.status,'pending');assert.equal(q.check.status,'review');assert.ok(q.check.problems.some(p=>p.startsWith('Bất đồng:')));
 setQuestionMcqAnswer(exam,q.id,wrong);assert.equal(q.v,version+1);
 setQuestionMcqAnswer(exam,q.id,original);check(exam,q);assert.equal(q.answerReview.status,'pending');assert.ok(!q.check.problems.some(p=>p.startsWith('Bất đồng:')));
});
test('Câu chưa có bộ giải vẫn phải rà soát sau đổi đáp án',()=>{
 const exam=sample(),q=exam.questions[0];q.rule=null;setQuestionMcqAnswer(exam,q.id,(q.answer+1)%4);check(exam,q);assert.equal(q.check.status,'review');assert.ok(q.check.problems.some(p=>p.includes('Đáp án vừa thay đổi')));
 approveQuestion(q);check(exam,q);assert.equal(q.answerReview.status,'reviewed');assert.ok(!q.check.problems.some(p=>p.includes('Đáp án vừa thay đổi')));
});
test('Icon trình đơn Tệp khác nhau theo chức năng',()=>{
 const actions=['studio-layout','new','generate','library','import-doc','exam-audio','export','share','backup-local','import-backup'];
 const shapes=actions.map(a=>menuIcon(a).match(/<path d="([^"]+)/)[1]);assert.equal(new Set(shapes).size,actions.length);assert.ok(actions.every(a=>!menuIcon(a).includes('data-menu-icon="more"')));
});
