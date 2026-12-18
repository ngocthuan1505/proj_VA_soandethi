import test from 'node:test';
import assert from 'node:assert/strict';
import {solutionInputKey, solutionButtonState, pendingSolutionMatches} from '../assets/ui/solution-request-state.js';

const q = {id:'q1',v:1,type:'mcq',stem:'Tính $1+1$.',options:['1','2','3','4'],answer:1};
test('Trạng thái nút: thiếu, đã có, đang chạy và chờ duyệt', () => {
  assert.equal(solutionButtonState(q).label, 'Sinh lời giải chi tiết');
  const solved = {...q, solutionSteps:['Tính tổng.', 'Kết luận.']};
  assert.equal(solutionButtonState(solved).label, 'Tạo lại lời giải');
  assert.equal(solutionButtonState(solved,{running:true}).disabled, true);
  assert.equal(solutionButtonState(solved,{running:true}).label, 'Đang tạo…');
  assert.equal(solutionButtonState(solved,{pending:true,busy:true}).disabled, false);
  assert.equal(solutionButtonState(solved,{pending:true}).label, 'Xem kết quả đang chờ');
  assert.equal(solutionButtonState(q,{busy:true}).disabled,true);
});
test('Dấu mốc lời giải chỉ đổi khi đề bài/phương án/đáp án thay đổi', () => {
  const solved = {...q,solutionSteps:['Tính tổng.', 'Kết luận.'],solutionBasis:solutionInputKey(q)};
  assert.equal(solutionButtonState(solved).stale,false);
  for(const patch of [{stem:'Đề mới'}, {answer:2}, {options:['2','1','3','4']}, {stemDoc:{type:'doc',content:[]}}]) {
    assert.equal(solutionButtonState({...solved,...patch}).label,'Cập nhật lời giải');
  }
  assert.equal(solutionButtonState({...solved,v:9,approved:true,explanation:'Sửa giải thích'}).stale,false);
  assert.equal(solutionButtonState({...solved,answer:2},{pending:true}).label,'Xem kết quả đang chờ');
});
test('Bản chờ duyệt gắn đúng đề/câu/phiên bản, không dùng lại bản lỗi thời', () => {
  const exam = {id:'e1',revision:1};
  const draft={examId:'e1',baseRevision:1,changes:[{before:q,after:{...q,v:2}}]};
  assert.equal(pendingSolutionMatches(draft,exam,q),true);
  assert.equal(pendingSolutionMatches(draft,{...exam,id:'e2'},q),false);
  assert.equal(pendingSolutionMatches(draft,{...exam,revision:2},q),false);
  assert.equal(pendingSolutionMatches(draft,exam,{...q,id:'q2'}),false);
  assert.equal(pendingSolutionMatches(draft,exam,{...q,v:2}),false);
  assert.equal(pendingSolutionMatches(draft,exam,{...q,answer:2}),false);
});
