import test from 'node:test';
import assert from 'node:assert/strict';
import {readSourceAutomatically} from '../local-ocr.js';

for (const replaceState of [false,true]) test(`Đọc đủ trang phải dừng, giữ kết quả khi đồng bộ lại trạng thái: ${replaceState}`,async()=>{
 const previous=globalThis.document;
 globalThis.document={querySelectorAll:()=>[]};
 let owner={id:'exam',docs:[{id:'doc',fileId:'file',name:'source.pdf',pages:[{number:1,text:'',needsOCR:true,needsReview:true}],autoRead:{status:'processing',jobId:'job'}}]},saved=0,replaced=false;
 try{
  await readSourceAutomatically({docId:'doc',getOwner:()=>owner,persist:async()=>{saved++;},request:async(path)=>{
   if(path.endsWith('/result')){
    if(replaceState&&!replaced){owner=structuredClone(owner);replaced=true;}
    return {pages:[{number:1,text:'Nội dung chưa duyệt',needsOCR:false,needsReview:true}],totalPages:1,method:'marker_local'};
   }
   return {status:'paused',hasMore:false,percentRead:100};
  }});
  assert.equal(owner.docs[0].autoRead.status,'done');
  assert.equal(owner.docs[0].pages[0].text,'Nội dung chưa duyệt');
  assert.equal(owner.docs[0].needsReview,true);assert.equal(saved,1);
 }finally{owner=null;if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});

test('SGK tự đọc toàn bộ và tự nối đợt tiếp, không tự duyệt trang',async()=>{
 const previous=globalThis.document;globalThis.document={querySelectorAll:()=>[]};
 const owner={id:'book-exam',docs:[{id:'book-doc',textbookId:'math11',name:'SGK',pages:[],autoRead:{status:'queued'}}]};const calls=[];
 try{
  await readSourceAutomatically({docId:'book-doc',getOwner:()=>owner,persist:async()=>{},request:async(path,data)=>{
   calls.push({path,data});
   if(path==='/api/local-ocr')return {id:'book-job'};
   if(path.endsWith('/retry'))return {status:'done',percentRead:100};
   if(path.endsWith('/result'))return {pages:[{number:1,text:'Nội dung sách',needsReview:true}],totalPages:1,method:'marker_local'};
   return {status:'paused',hasMore:true,percentRead:50};
  }});
  assert.equal(calls[0].data.bookId,'math11');assert.equal(calls[0].data.batchSize,0);
  assert.deepEqual(calls.find(x=>x.path.endsWith('/retry')).data,{batchSize:0,pageRange:''});
  assert.equal(owner.docs[0].autoRead.status,'done');assert.equal(owner.docs[0].needsReview,true);
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});

test('Kết quả đọc từng phần giữ trang cũ và bản đã giáo viên sửa',async()=>{
 const {applyAutomaticRead}=await import('../local-ocr.js');
 const doc={pages:[{number:1,text:'Bản giáo viên',teacherReviewed:true},{number:2,text:'Trang còn lại',needsReview:true}]};
 applyAutomaticRead(doc,{pages:[{number:1,text:'OCR thay thế'}],totalPages:2,method:'marker_local'});
 assert.deepEqual(doc.pages.map(p=>p.text),['Bản giáo viên','Trang còn lại']);
});

test('Hàng đợi đầy tự chờ thay vì làm thất bại nguồn',async()=>{
 const previous=globalThis.document;globalThis.document={querySelectorAll:()=>[]};
 const owner={id:'queued-exam',docs:[{id:'queued-doc',fileId:'queued-file',pages:[],autoRead:{status:'queued'}}]};let attempts=0;
 try{
  await readSourceAutomatically({docId:'queued-doc',getOwner:()=>owner,persist:async()=>{},request:async(path)=>{
   if(path==='/api/local-ocr'){if(++attempts===1)throw Object.assign(Error('busy'),{status:429});return {id:'queued-job'};}
   if(path.endsWith('/result'))return {pages:[{number:1,text:'Đã đọc',needsReview:true}],totalPages:1};
   return {status:'done',percentRead:100};
  }});
  assert.equal(attempts,2);assert.equal(owner.docs[0].autoRead.status,'done');
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});

test('Mất kết nối tiến độ tạm thời không làm mất lượt đọc',async()=>{
 const previous=globalThis.document;globalThis.document={querySelectorAll:()=>[]};
 const owner={id:'retry-exam',docs:[{id:'retry-doc',fileId:'file',pages:[],autoRead:{status:'processing',jobId:'retry-job'}}]};let reads=0,finish;
 const done=new Promise(resolve=>{finish=resolve;});
 try{
  await readSourceAutomatically({docId:'retry-doc',getOwner:()=>owner,persist:async()=>{setTimeout(finish,0);},request:async(path)=>{
   if(path.endsWith('/result'))return {pages:[{number:1,text:'Đọc xong',needsReview:true}],totalPages:1};
   if(++reads===1)throw Object.assign(Error('temporary'),{status:503});return {status:'done',percentRead:100};
  }});
  await done;assert.equal(reads,2);assert.equal(owner.docs[0].autoRead.status,'done');
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});
