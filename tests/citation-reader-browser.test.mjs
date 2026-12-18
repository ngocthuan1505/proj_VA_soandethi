import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Citation thứ hai mở đúng file/trang và tô đầy đủ câu dài hơn 320 ký tự',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'citation-exact-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try{
  const exam=blank('Toán');const a=uid(),b=uid();
  const first='Đây là câu căn cứ thứ nhất.';
  const quote='Căn cứ thứ hai '+ 'nội dung nguyên văn có liên quan. '.repeat(13)+'KẾT THÚC TRÍCH DẪN.';
  exam.docs=[{id:a,name:'Nguồn thứ nhất',version:1,kind:'text',pages:[{number:2,text:first}]},{id:b,name:'Nguồn thứ hai',version:1,kind:'text',fileId:'large-source-fixture',pages:[{number:1,text:'Trang không liên quan.'},{number:3,text:'Đoạn trước. '+quote+' Đoạn sau.'}]}];
  exam.questions=[{id:uid(),v:1,type:'mcq',stem:'Chọn đáp án.',options:['1','2','3','4'],answer:0,points:1,source:{docId:a,version:1,page:2,quote:first},evidence:[{sourceId:a,sourceVersion:1,locator:{kind:'page',index:2},quote:first},{sourceId:b,sourceVersion:1,locator:{kind:'page',index:3},quote}]}];
  const saved=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});assert.equal(saved.ok,true);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:900}});let fileReads=0;page.on('request',request=>{if(request.url().includes('key=file'))fileReads++;});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');
  await page.locator('.question-citations .citation-chip').nth(1).click();
  await page.locator('[data-action="citation-open-source"]:visible').click();
  const mark=page.locator('#dialog .source-reader-content #citation-jump-target');await mark.waitFor();
  assert.equal(await mark.innerText(),quote);
  assert.match(await page.locator('#dialog .modal-head').innerText(),/Nguồn thứ hai/);
  assert.match(await page.locator('#dialog .source-reader header').innerText(),/Trang 3/);
  assert.doesNotMatch(await mark.innerText(),/Đoạn trước|Đoạn sau|căn cứ thứ nhất/);
  assert.equal(fileReads,0,'Mở citation không tải lại toàn bộ PDF');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await rm(dir,{recursive:true,force:true});}
});


test('Đổi citation nhanh: kết quả SGK đến muộn không ghi đè nguồn mới',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'citation-race-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser,release;
 try{
  const exam=blank('Toán');const a=uid(),b=uid();
  const ev=(id,quote)=>({sourceId:id,sourceVersion:1,locator:{kind:'page',index:1},quote});
  exam.docs=[{id:a,name:'SGK chậm',kind:'pdf',version:1,textbookId:'slow',pages:[{number:1,text:'Câu căn cứ nguồn chậm.'}]},{id:b,name:'Nguồn mới',kind:'text',version:1,pages:[{number:1,text:'Câu căn cứ nguồn mới.'}]}];
  exam.questions=[{id:uid(),v:1,type:'mcq',stem:'Chọn đáp án.',options:['1','2','3','4'],answer:0,points:1,source:{docId:a,page:1,version:1,quote:'Câu căn cứ nguồn chậm.'},evidence:[ev(a,'Câu căn cứ nguồn chậm.'),ev(b,'Câu căn cứ nguồn mới.')]}];
  await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:900}});
  const held=new Promise(resolve=>{release=resolve;});let entered;
  const requested=new Promise(resolve=>{entered=resolve;});
  await page.route('**/api/notebook/textbook/slow/pages/1',async route=>{entered();await held;await route.fulfill({json:{libraryReady:true,totalPages:1,pages:[{number:1,text:'Câu căn cứ nguồn chậm.'}]}});});
  await page.goto(base+'/#workspace');
  await page.locator('.question-citations .citation-chip').nth(0).click();
  await page.locator('[data-action="citation-open-source"]:visible').click();await requested;
  await page.locator('.question-citations .citation-chip').nth(1).click();
  await page.locator('[data-action="citation-open-source"]:visible').click();
  await page.locator('#dialog .source-reader-content #citation-jump-target').waitFor();
  release();await page.waitForResponse(response=>response.url().includes('/textbook/slow/pages/1'));await page.waitForTimeout(100);
  assert.match(await page.locator('#dialog .modal-head').innerText(),/Nguồn mới/);
  assert.equal(await page.locator('#dialog #citation-jump-target').innerText(),'Câu căn cứ nguồn mới.');
 }finally{release?.();await browser?.close();await stop();await rm(dir,{recursive:true,force:true});}
});
