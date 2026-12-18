import test from 'node:test';
import assert from 'node:assert/strict';
import {questionCitationItems} from '../assets/ui/citation-popover.js';

function fixture(){
 const docs=[{id:'a',name:'A',version:1,pages:[{number:1,text:'Câu nguồn thứ nhất.'},{number:2,text:'Câu nguồn thứ hai.'}]},{id:'b',name:'B',version:1,pages:[{number:4,text:'Câu nguồn thứ ba.'}]}];
 const evidence=[{sourceId:'a',sourceVersion:1,locator:{kind:'page',index:1},quote:'Câu nguồn thứ nhất.'},{sourceId:'a',sourceVersion:1,locator:{kind:'page',index:2},quote:'Câu nguồn thứ hai.'},{sourceId:'b',sourceVersion:1,locator:{kind:'page',index:4},quote:'Câu nguồn thứ ba.'}];
 return {e:{docs},q:{source:{docId:'a',version:1,page:1},evidence}};
}

test('Nhiều trang và file giữ vị trí riêng, chỉ nguồn đổi phiên bản bị cảnh báo',()=>{
 const {e,q}=fixture();
 assert.deepEqual(questionCitationItems(e,q).map(i=>[i.docId,i.page,i.resolutionStatus]),[['a',1,'matched'],['a',2,'matched'],['b',4,'matched']]);
 e.docs[1].version=2;
 assert.deepEqual(questionCitationItems(e,q).map(i=>i.resolutionStatus),['matched','matched','version_changed']);
 e.docs.pop();
 assert.equal(questionCitationItems(e,q)[2].resolutionStatus,'source_missing');
});

test('Mở một citation không đọc nội dung các nguồn còn lại',()=>{
 const {e,q}=fixture();
 Object.defineProperty(e.docs[0].pages[0],'text',{get(){throw Error('Không được đọc trang khác');}});
 const selected=questionCitationItems(e,q,{index:2});
 assert.equal(selected.length,1);assert.equal(selected[0].docId,'b');assert.equal(selected[0].index,2);
 assert.deepEqual(questionCitationItems(e,q,{index:99}),[]);
});
