import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-source-picker-'));
const port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 let ready=false;
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.ok(ready);
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 assert.equal(await page.title(),'ExaMaker');
 for(const selector of ['.footer-legacy-meta','.studio-q-count','.studio-word-count']){
  for(const node of await page.locator('.main-footer '+selector).all())assert.equal(await node.isVisible(),false);
 }
 assert.equal(await page.locator('#page-jump').isVisible(),true);
 const open=async()=>{
  const close=page.locator('dialog[open] [data-action="close"]');if(await close.count())await close.first().click();
  await page.locator('.notebook-actions [data-action="import-notebook-source"]').click();
  await page.locator('.source-import-picker').waitFor();
 };
 await open();
 assert.equal(await page.locator('.source-picker-choices button').count(),4);
 assert.equal(await page.getByRole('button',{name:/^(Drive|Play Sách)$/}).count(),0);
 assert.equal(await page.locator('.source-import-picker input[type="search"]').count(),0);
 assert.equal(await page.locator('#source-picker-link').isVisible(),false);
 await page.route('**/assets/textbook-catalog.json',route=>route.fulfill({json:{books:[]}}));
 await page.locator('[data-source-picker="book"]').click();
 await page.locator('.textbook-empty').waitFor();
 assert.ok((await page.locator('.textbook-empty').innerText()).includes('Chưa có sách giáo khoa'));
 assert.equal(await page.locator('[data-textbook-add]').isDisabled(),true);
 await page.locator('[data-textbook-back]').click();
 await page.locator('.source-import-picker').waitFor();

 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  const size=await page.locator('dialog[open]').evaluate(n=>({width:n.getBoundingClientRect().width,height:n.getBoundingClientRect().height,radius:parseFloat(getComputedStyle(n).borderRadius)}));
  assert.ok(size.width<=782&&size.height<600&&size.radius>=22,JSON.stringify(size));
  await page.screenshot({path:path.join(data,'picker-'+theme+'.png')});
 }
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.locator('dialog[open]').evaluate(n=>n.getBoundingClientRect().width<=innerWidth));
 assert.equal(await page.locator('.source-import-picker').evaluate(n=>n.scrollWidth>n.clientWidth+1),false);
 await page.screenshot({path:path.join(data,'picker-mobile.png')});
 await page.setViewportSize({width:1440,height:1000});
 for(const choice of ['web']){
  await page.locator(`.source-picker-choices [data-source-picker="${choice}"]`).click();
  assert.equal(await page.locator('#source-picker-link').isVisible(),true);
  assert.equal(await page.locator('#notebook-source-url').getAttribute('type'),'url');
 }
 await page.locator('[data-source-picker="paste"]').click();
 await page.locator('#source-picker-name').fill('Nguồn văn bản kiểm thử');
 await page.locator('#source-picker-text').fill('Nội dung nhập tay đủ để làm nguồn câu hỏi.');
 await page.locator('#paste-doc-form button[type="submit"]').click();
 await page.waitForFunction(()=>!document.querySelector('.source-import-picker'));
 await open();
 await page.locator('#doc-file').setInputFiles({name:'nguon-tai-len.txt',mimeType:'text/plain',buffer:Buffer.from('Nội dung nguồn tải lên để kiểm tra tính năng nhập tài liệu.')});
 await page.waitForFunction(()=>!document.querySelector('.source-import-picker'));
 await open();
 await page.locator('.source-picker-drop').evaluate(node=>{
  const transfer=new DataTransfer();transfer.items.add(new File(['Nội dung tệp kéo thả dùng làm nguồn tài liệu.'],'nguon-keo-tha.txt',{type:'text/plain'}));
  node.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
 });
 await page.waitForFunction(()=>!document.querySelector('.source-import-picker'));
 await page.route('**/api/notebook/source',async route=>{
  const payload=route.request().postDataJSON();assert.equal(payload.consent,true);
  await route.fulfill({json:{title:'Nguồn link kiểm thử',url:payload.url,sourceType:'web',pages:[{number:1,text:'Nguồn web công khai đã được đọc qua fixture kiểm thử.'}]}});
 });
 await open();await page.locator('[data-source-picker="web"]').click();
 await page.locator('#notebook-source-url').fill('https://example.test/source-fixture');
 await page.locator('#notebook-source-form input[name="consent"]').check();
 await page.locator('#notebook-source-form button[type="submit"]').click();
 await page.waitForFunction(()=>!document.querySelector('.source-import-picker'));
 await page.waitForFunction(async()=>{
  const state=(await(await fetch('/api/kv?key=state')).json()).value;
  return state.exams.find(e=>e.id===state.current).docs.some(d=>d.name==='Nguồn link kiểm thử');
 });
 const snapshot=await(await page.request.get(base+'/api/kv?key=state')).json();
 const exam=snapshot.value.exams.find(e=>e.id===snapshot.value.current);
 for(const name of ['Nguồn văn bản kiểm thử','nguon-tai-len.txt','nguon-keo-tha.txt','Nguồn link kiểm thử'])assert.ok(exam.docs.some(d=>d.name===name),name);
 assert.deepEqual(errors,[]);
 console.log('PASS cửa sổ nguồn không search, 4 lựa chọn, sáng/tối/mobile, dán/tải/kéo-thả/link và chân trang. '+data);
}finally{await browser?.close();server.kill();}
