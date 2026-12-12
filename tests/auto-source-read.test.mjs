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
