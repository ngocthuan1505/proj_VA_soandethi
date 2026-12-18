import test from 'node:test';
import assert from 'node:assert/strict';
import {partialMatrixResultHTML} from '../assets/ui/matrix-synthesis.js';

test('kết quả dừng sớm hiện câu đã kiểm, giữ công thức và không có nút lưu',()=>{
 const html=partialMatrixResultHTML({status:'early_stopped',totalSlots:10,partialQuestions:[{stem:'Tính $x^2$.',options:['Một','Hai'],explanation:'Lời giải đã kiểm.'}]});
 assert.match(html,/1\/10 câu/);assert.match(html,/Tính/);assert.match(html,/Lời giải đã kiểm/);
 assert.match(html,/chưa được lưu/);assert.doesNotMatch(html,/<button|data-action=/);
 assert.equal(partialMatrixResultHTML({status:'running'}),'');
 assert.match(partialMatrixResultHTML({status:'early_stopped',partialQuestions:[]}),/trước khi có câu hỏi đạt kiểm/);
});
