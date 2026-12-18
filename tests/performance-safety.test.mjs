import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeExamChanges} from '../assets/ui/storage.js';

const rich = value => ({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Giữ nguyên chữ',marks:[{type:value}]}]}]});
const baseExam = () => ({id:'exam',revision:1,docs:[],questions:[{id:'q',v:1,type:'essay',stem:'Giữ nguyên chữ',richDoc:rich('bold'),explanation:'Lời giải',explanationDoc:rich('bold'),optionDocs:[rich('bold')]}]});
for (const field of ['richDoc','explanationDoc','optionDocs']) {
 test(`Gộp hai tab giữ chỉnh sửa ${field} khi văn bản không đổi`,()=>{
  const base=baseExam(),saved=structuredClone(base),edited=structuredClone(base);
  saved.title='Tên ở tab khác';edited.questions[0][field]=field==='optionDocs'?[rich('italic')]:rich('italic');
  const merged=mergeExamChanges(base,saved,edited);
  assert.deepEqual(merged.questions[0][field],edited.questions[0][field]);
  assert.equal(merged.title,saved.title);
  assert.equal(base.questions[0].v,1);
 });
 test(`Gộp hai tab chặn xung đột chỉ thay ${field}`,()=>{
  const base=baseExam(),saved=structuredClone(base),edited=structuredClone(base);
  saved.questions[0][field]=field==='optionDocs'?[rich('underline')]:rich('underline');
  edited.questions[0][field]=field==='optionDocs'?[rich('italic')]:rich('italic');
  assert.throws(()=>mergeExamChanges(base,saved,edited),error=>error.conflictQuestions?.some(q=>q.id==='q')===true);
 });
}
test('Mỗi snapshot câu hỏi chỉ tạo chữ ký một lần trong lượt gộp',()=>{
 const base=baseExam(),saved=structuredClone(base),edited=structuredClone(base);
 saved.questions[0].stem='Sửa từ tab khác';
 const stringify=JSON.stringify;let calls=0;
 JSON.stringify=function(value,...args){if(value&&Object.hasOwn(value,'stem')&&Object.hasOwn(value,'solutionSteps'))calls++;return stringify(value,...args);};
 try {mergeExamChanges(base,saved,edited);}finally{JSON.stringify=stringify;}
 assert.equal(calls,3);
});

test('Dựng lại100 lần chỉ giữ1 listener cuộn; đổi vùng thì gỡ listener cũ',async()=>{
 const {bindReferenceScroll}=await import('../assets/ui/reference.js');
 const fake=()=>({events:new Set(),adds:0,removes:0,addEventListener(type,fn){assert.equal(type,'scroll');this.adds++;this.events.add(fn);},removeEventListener(type,fn){assert.equal(type,'scroll');this.removes++;this.events.delete(fn);}});
 const first=fake(),second=fake();
 try {
  for(let i=0;i<100;i++)bindReferenceScroll(first);
  assert.equal(first.adds,1);assert.equal(first.events.size,1);
  bindReferenceScroll(second);assert.equal(first.removes,1);assert.equal(first.events.size,0);assert.equal(second.events.size,1);
 } finally {bindReferenceScroll(null);}
 assert.equal(second.removes,1);
});

test('Thay root DOM không đầy đủ không làm lỗi luồng mở nguồn/OCR',async()=>{
 const {bindReferenceScroll}=await import('../assets/ui/reference.js');
 const fake={addEventListener(){}};
 const calls=[];
 const next={addEventListener(type){calls.push(type);},removeEventListener(){}};
 try {
  assert.doesNotThrow(()=>bindReferenceScroll(fake));
  assert.doesNotThrow(()=>bindReferenceScroll(next));
  assert.doesNotThrow(()=>bindReferenceScroll({}));
  assert.deepEqual(calls,['scroll']);
 } finally {bindReferenceScroll(null);}
});
