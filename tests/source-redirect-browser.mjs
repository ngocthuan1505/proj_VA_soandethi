import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'source-redirect-'));
const port=46000+Math.floor(Math.random()*400),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const exam=sample('Toán');exam.docs=[];exam.assistantSources=[];
 await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{exams:[exam],current:exam.id,prefs:[]}})});
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const canonical='https://www.youtube.com/watch?v=abcdefghijk';
 const results=[{title:'Bài học — link ngắn',url:'https://youtu.be/abcdefghijk'},{title:'Bài học — link xem',url:canonical}];
 await page.route('**/api/notebook/discover',r=>r.fulfill({json:{status:'complete',summary:'Hai liên kết tới cùng video',results}}));
 let calls=0;
 await page.route('**/api/notebook/source',async route=>{
  calls++;
  const {url}=route.request().postDataJSON();
  // Link đầu trả muộn hơn để xác nhận kết quả vẫn ưu tiên thứ tự đã chọn.
  if(url.includes('youtu.be'))await new Promise(r=>setTimeout(r,80));
  await route.fulfill({json:{url:canonical,title:'Bài học duy nhất',sourceType:'youtube',pages:[{number:1,text:'Nội dung phụ đề thử'}]}});
 });
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 async function searchAndImport(query){
  await page.locator('#source-search-query').fill(query);await page.locator('#source-search-query').press('Enter');
  await page.locator('[data-explore]').first().click();
  await page.locator('[data-discovery-all]').check();await page.locator('#notebook-explore [type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-discovery-status]')?.textContent?.startsWith('Đã nhập'));
  await page.locator('#dialog [data-action="close"]').first().click();
  await page.waitForFunction(()=>document.querySelector('.saved[data-save-state="saved"]'));
 }
 await searchAndImport('Bài học video');
 const read=async()=>(await (await fetch(base+'/api/kv?key=state')).json()).value.exams[0];
 const first=await read();
 assert.equal(first.docs.length,1,'Hai URL cùng video không được tạo hai tài liệu');
 assert.equal(first.docs[0].sourceUrl,canonical);assert.equal(first.assistantSources.length,1);
 const originalId=first.docs[0].id;
 await searchAndImport('Tìm lại bài học video');
 const again=await read();
 assert.equal(again.docs.length,1,'Không thêm bản trùng với nguồn đã lưu');
 assert.equal(again.docs[0].id,originalId);assert.deepEqual(again.assistantSources,[originalId]);
 assert.equal(calls,3,'Lượt sau bỏ qua URL chuẩn đã có; chỉ đọc lại link rút gọn chưa biết đích');
 assert.deepEqual(errors,[]);
 console.log('PASS: cùng đích chỉ lưu một nguồn, giữ ID và lựa chọn khi tìm/nhập lại.');
}finally{await browser?.close();server.kill();}
