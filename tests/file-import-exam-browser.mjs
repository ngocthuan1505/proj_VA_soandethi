import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'file-import-exam-'));
const port=46000+Math.floor(Math.random()*400),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const exam=sample('Toán');exam.docs=[];exam.assistantSources=[];
 const other=sample('Toán');other.docs=[];other.assistantSources=[];
 await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{exams:[exam,other],current:exam.id,prefs:[]}})});
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));

 const action=async(name,id)=>page.evaluate(({name,id})=>{const b=document.createElement('button');b.dataset.action=name;if(id)b.dataset.id=id;document.body.append(b);b.click();b.remove();},{name,id});
 let release,started;
 const pending=new Promise(resolve=>started=resolve);
 await page.route('**/api/extract',async route=>{
  started();await new Promise(resolve=>release=resolve);
  await route.fulfill({json:{method:'fixture',pages:[{number:1,text:'Nội dung tệp thử'}]}});
 });
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await action('import-notebook-source');
 await page.locator('#doc-file').setInputFiles({name:'nguon-thu.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from('fixture')});
 await pending;
 await action('open-exam',other.id);
 await page.locator('#q-'+other.questions[0].id).waitFor();
 release();
 await page.waitForFunction(()=>/Đã đọc và thêm nguồn|Đề đang mở đã đổi/.test(document.body.textContent));
 await page.waitForFunction(()=>document.querySelector('.saved[data-save-state="saved"]'));
 const read=async()=>(await(await fetch(base+'/api/kv?key=state')).json()).value;
 const state=await read();
 assert.equal(state.exams.find(e=>e.id===other.id).docs.length,0,'Không được lưu tệp vào đề mới khi đổi đề lúc đang đọc');
 assert.equal(state.exams.find(e=>e.id===exam.id).docs.length,0,'Lượt bị đổi đề phải dừng rõ ràng');
 await page.unroute('**/api/extract');
 await page.route('**/api/extract',r=>r.fulfill({json:{method:'fixture',pages:[{number:1,text:'Nguồn đọc bình thường'}]}}));
 await action('import-notebook-source');
 await page.locator('#doc-file').setInputFiles({name:'nguon-hop-le.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from('fixture')});
 await page.waitForFunction(()=>document.querySelector('[data-dialog-feedback]')?.textContent==='Đã đọc và thêm nguồn tài liệu');
 await page.waitForFunction(()=>document.querySelector('.saved[data-save-state="saved"]'));
 const normal=await read();
 assert.equal(normal.exams.find(e=>e.id===other.id).docs.length,1);
 assert.equal(normal.exams.find(e=>e.id===other.id).docs[0].name,'nguon-hop-le.docx');

 await action('open-exam',exam.id);
 await page.locator('#q-'+exam.questions[0].id).waitFor();
 let releaseLink,startLink;
 const pendingLink=new Promise(resolve=>startLink=resolve);
 await page.route('**/api/notebook/source',async route=>{
  startLink();await new Promise(resolve=>releaseLink=resolve);
  await route.fulfill({json:{url:'https://example.test/source',title:'Nguồn từ link',sourceType:'web',pages:[{number:1,text:'Nội dung link thử'}]}});
 });
 await action('import-notebook-source');
 await page.locator('.source-picker-choices [data-source-picker="web"]').click();
 await page.locator('#notebook-source-url').fill('https://example.test/source');
 await page.locator('#notebook-source-form [name="consent"]').check();
 await page.locator('#notebook-source-form [type="submit"]').click();
 await pendingLink;
 await action('open-exam',other.id);await page.locator('#q-'+other.questions[0].id).waitFor();
 // Clear feedback from the previous successful file import.
 await page.evaluate(()=>{document.querySelectorAll('#toast,#composer-feedback,[data-dialog-feedback]').forEach(n=>n.textContent='');});
 releaseLink();
 await page.waitForFunction(()=>/Đã đọc nguồn|Đề đang mở đã đổi/.test(document.body.textContent));
 await page.waitForFunction(()=>document.querySelector('.saved[data-save-state="saved"]'));
 const afterLink=await read();
 assert.equal(afterLink.exams.find(e=>e.id===other.id).docs.length,1,'Không được nhập link vào đề khác trong lúc chờ tải');
 assert.equal(afterLink.exams.find(e=>e.id===exam.id).docs.length,0);
 await page.unroute('**/api/notebook/source');
 await page.route('**/api/notebook/source',r=>r.fulfill({json:{url:'https://example.test/normal',title:'Nguồn link bình thường',pages:[{number:1,text:'Nội dung link hợp lệ'}]}}));
 await action('import-notebook-source');
 await page.locator('.source-picker-choices [data-source-picker="web"]').click();
 await page.locator('#notebook-source-url').fill('https://example.test/normal');
 await page.locator('#notebook-source-form [name="consent"]').check();
 await page.locator('#notebook-source-form [type="submit"]').click();
 await page.waitForFunction(()=>document.querySelector('[data-dialog-feedback]')?.textContent?.startsWith('Đã đọc nguồn'));
 await page.waitForFunction(()=>document.querySelector('.saved[data-save-state="saved"]'));
 const normalLink=await read();
 assert.equal(normalLink.exams.find(e=>e.id===other.id).docs.length,2);
 assert.equal(normalLink.exams.find(e=>e.id===other.id).docs[0].name,'nguon-hop-le.docx');
 assert.equal(normalLink.exams.find(e=>e.id===other.id).docs[1].sourceUrl,'https://example.test/normal');
 assert.deepEqual(errors,[]);
 console.log('PASS: đổi đề lúc đọc tệp/link không nhập nhầm; cả hai đường nhập bình thường vẫn đúng.');
}finally{await browser?.close();server.kill();}
