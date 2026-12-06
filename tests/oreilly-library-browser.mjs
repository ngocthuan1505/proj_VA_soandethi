import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-oreilly-real-'));
const port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 const catalog=JSON.parse(await readFile(path.join(root,'assets/textbook-catalog.json'),'utf8')).books;
 const ai=catalog.find(book=>book.title==='AI Engineering'),large=catalog.find(book=>book.title==='3D Data Science with Python');
 assert.ok(ai&&large&&large.pageCount===957&&large.fileBytes>15*1024*1024);
 let ready=false;
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.ok(ready);
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],reads=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{if(request.url().endsWith('/api/notebook/textbook'))reads.push(request.postDataJSON());});
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.locator('.notebook-actions [data-action="import-notebook-source"]').click();
 await page.locator('[data-source-picker="book"]').click();
 await page.locator('.textbook-card').first().waitFor();
 assert.equal(await page.locator('.textbook-card').count(),catalog.length);
 for(const grade of [10,11,12]){
  const book=catalog.find(b=>b.id===`sgk-toan-${grade}-tap-1-kntt`);
  assert.ok(book);
  const card=page.locator(`[data-textbook-card="${book.id}"]`);
  assert.equal(await card.locator('.textbook-pdf-detail').getAttribute('href'),book.fileUrl);
  const pdf=await page.request.get(base+book.fileUrl,{headers:{Range:'bytes=0-4'}});
  assert.equal(pdf.status(),206);assert.equal((await pdf.body()).toString(),'%PDF-');
  assert.equal((await page.request.get(base+book.coverUrl)).status(),200);
 }
 const aiCard=page.locator(`[data-textbook-card="${ai.id}"]`);
 assert.equal(await aiCard.locator('.textbook-pdf-detail').getAttribute('href'),ai.fileUrl);
 assert.equal(await aiCard.locator('.textbook-pdf-detail').getAttribute('target'),'_blank');
 assert.equal(await aiCard.locator('.textbook-pdf-download').getAttribute('download'),ai.title+'.pdf');
 const opened=page.waitForEvent('popup');
 await aiCard.locator('.textbook-pdf-detail').click();
 const pdfTab=await opened;
 assert.equal(new URL(pdfTab.url()).pathname,ai.fileUrl);
 await pdfTab.close();

 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  await page.screenshot({path:path.join(data,'oreilly-'+theme+'.png')});
 }
 await page.locator('.textbook-search input').fill('AI Engineering');
 assert.equal(await page.locator('.textbook-card').count(),1);
 await page.locator(`[data-textbook-select="${ai.id}"]`).click();
 const aiRange=page.locator(`[data-textbook-pages="${ai.id}"]`);
 assert.equal(await aiRange.inputValue(),'1-20');
 await aiRange.fill('25-27');
 await page.locator('.textbook-search input').fill('3D Data Science');
 await page.locator(`[data-textbook-select="${large.id}"]`).click();
 await page.locator(`[data-textbook-pages="${large.id}"]`).fill('30-31');
 assert.ok((await page.locator('[data-textbook-count]').innerText()).includes('2 sách'));
 await page.screenshot({path:path.join(data,'oreilly-selected-pages.png')});
 const pdf=await page.request.get(base+large.fileUrl,{headers:{Range:'bytes=0-4'}});
 assert.equal(pdf.status(),206);assert.equal((await pdf.body()).toString(),'%PDF-');
 await page.locator('[data-textbook-add]').click();
 let docs=[];
 for(let i=0;i<150;i++){
  docs=await page.evaluate(async()=>{
   const state=(await(await fetch('/api/kv?key=state',{cache:'no-store'})).json()).value;
   return state.exams.find(e=>e.id===state.current).docs.filter(d=>d.sourceType==='textbook');
  });
  if(docs.length===2)break;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 assert.equal(docs.length,2);
 assert.deepEqual(docs.find(d=>d.sourceUrl===ai.fileUrl).pages.map(p=>p.number),[25,26,27]);
 assert.deepEqual(docs.find(d=>d.sourceUrl===large.fileUrl).pages.map(p=>p.number),[30,31]);
 assert.ok(docs.every(d=>d.text.length>100&&d.sourceUrl.startsWith('/assets/textbooks/')));
 assert.equal(reads.length,2);
 const close=page.locator('dialog[open] [data-action="close"]');if(await close.count())await close.first().click();
 const source=page.locator('.notebook-source-row').filter({hasText:'3D Data Science with Python'});
 await source.locator('button[data-action="source"]').click();
 await page.locator('.source-pdf-frame').waitFor({timeout:5000}).catch(async error=>{console.log('PDF_ERRORS',JSON.stringify(errors));console.log('PDF_DIALOG',(await page.locator('dialog[open]').innerText()).slice(0,1000));throw error;});
 assert.equal(await page.locator('.source-pdf-frame').getAttribute('src'),large.fileUrl);
 assert.deepEqual(errors,[]);
 console.log('PASS 3 SGK cố định xem/tải PDF và bìa; bộ O’Reilly bìa thật, PDF 957 trang >15MB, chọn đúng 25-27 và 30-31, nhập đúng 2 nguồn và mở PDF gốc. '+data);
}finally{await browser?.close();server.kill();}
