import test from 'node:test';import assert from 'node:assert/strict';
import {generatedSourceFields} from '../assets/ui/generated-source.js';
const quote='Tìm giá trị lớn nhất của hàm số trên miền đã cho.';
const exam={assistantSources:['a'],docs:[{id:'a',version:2,pages:[{number:1,text:'Trang đầu không liên quan.'},{number:2,text:'Đoạn trước. '+quote+' Đoạn sau.'}]},{id:'b',version:1,pages:[{number:4,text:'Căn cứ thứ hai nằm ở đây.'}]}]};
test('Giữ đủ nhiều evidence, tự tạo nguồn chính đúng trang và phiên bản',()=>{
 const result=generatedSourceFields({evidence:[{sourceId:'a',sourceVersion:2,locator:{index:2},quote},{sourceId:'b',sourceVersion:1,locator:{index:4},quote:'Căn cứ thứ hai'}]},exam);
 assert.equal(result.evidence.length,2);assert.equal(result.source.docId,'a');assert.equal(result.source.page,2);assert.equal(result.source.version,2);
});
test('Không có evidence: chỉ gắn nguồn chứa nguyên văn câu đã sinh',()=>{
 const result=generatedSourceFields({stem:quote},exam);assert.equal(result.source.page,2);assert.ok(result.source.quote.includes(quote));
 assert.equal(generatedSourceFields({stem:'Tìm giá trị lớn nhất của một câu hỏi hoàn toàn khác.'},exam).source,null);
});
test('Bỏ evidence sai phiên bản, sai trang, quote bịa và không dùng nguồn chưa chọn để dò câu',()=>{
 assert.equal(generatedSourceFields({evidence:[{sourceId:'a',sourceVersion:1,locator:{index:2},quote}]},exam).source,null);
 assert.equal(generatedSourceFields({evidence:[{sourceId:'a',sourceVersion:2,locator:{index:9},quote}]},exam).source,null);
 assert.equal(generatedSourceFields({evidence:[{sourceId:'a',sourceVersion:2,locator:{index:2},quote:'Bịa nguồn'}]},exam).source,null);
 assert.equal(generatedSourceFields({stem:quote},{...exam,assistantSources:[]}).source,null);
});
