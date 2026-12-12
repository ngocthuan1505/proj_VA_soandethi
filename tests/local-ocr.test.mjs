import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

test('OCR local: hủy/đọc tiếp, sửa và xác nhận mới cập nhật nguồn, không mất chữ khi polling',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'local-ocr-ui-'));
 const {base,stop}=await startQaFixtureServer(dir,{extraEnv:{MACH_QA_LOCAL_OCR:'1',MACH_TEAM_DATA_DIR:path.join(dir,'unused-team')}});let browser;
 try{
  const exam=blank('Toán'),docId=uid(),fileId=uid();
  exam.docs=[{id:docId,fileId,name:'Ảnh bài toán kiểm thử',kind:'image',version:1,pages:[{number:1,text:'',needsOCR:true,needsReview:true}],needsReview:true}];
  const data='data:image/png;base64,'+(await readFile(new URL('./fixtures/ocr-de-toan-mau.png',import.meta.url))).toString('base64');
  for(const [key,value] of [['file:'+fileId,data],['state',{version:1,current:exam.id,exams:[exam],prefs:[]}]]){
   const response=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key,value})});assert.ok(response.ok);
  }
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  await page.locator('[data-notebook-tab]').first().click();await page.locator('.notebook-source-open').first().click();
  await page.locator('[data-action="local-ocr-source"]').click();
  const host=page.locator('[data-local-ocr]');await host.waitFor();
  const jobId=await host.getAttribute('data-local-ocr');
  assert.equal((await page.request.post(base+`/api/local-ocr/${jobId}/confirm`,{headers:{Origin:base},data:{}})).status(),409);
  await host.locator('[data-ocr-cancel]').click();
  await page.waitForFunction(()=>document.querySelector('[data-ocr-progress]')?.textContent.includes('Đã hủy'));
  await writeFile(path.join(dir,'ocr-release'),'release');
  await host.locator('[data-ocr-next]').click();
  await host.locator('[data-ocr-text]:not([disabled])').waitFor();
  await host.locator('img[data-ocr-original]').evaluate(img=>new Promise((resolve,reject)=>{if(img.complete){img.naturalWidth ? resolve() : reject(Error('Không tải được ảnh gốc'));}else{img.onload=resolve;img.onerror=reject;}}));
  const textarea=host.locator('[data-ocr-text]');await textarea.fill('Câu 1. $2+3=5$. Đã đối chiếu đủ.');
  // Một lượt polling phải không thay textarea hoặc nội dung đang gõ.
  const handle=await textarea.elementHandle();
  await page.waitForFunction(()=>document.querySelector('[data-ocr-progress]')?.textContent.includes('Đã đọc xong'));
  assert.equal(await handle.evaluate(el=>el===document.querySelector('[data-ocr-text]')),true);
  assert.equal(await textarea.inputValue(),'Câu 1. $2+3=5$. Đã đối chiếu đủ.');
  assert.equal(await host.locator('[data-ocr-confirm]').isDisabled(),true);
  const before=(await(await page.request.get(base+'/api/kv?key=state')).json()).value;
  assert.equal(before.exams.find(e=>e.id===exam.id).docs[0].pages[0].text,'');
  await host.locator('[data-ocr-save]').click();
  await host.locator('[data-ocr-confirm]:not([disabled])').waitFor();
  for(const theme of ['light','dark'])for(const width of [1600,1280,1100,390]){
   await page.setViewportSize({width,height:1000});
   await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
   const fits=await host.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.getBoundingClientRect().left>=-1);
   assert.ok(fits,`${theme} ${width}`);
   assert.ok(await textarea.inputValue());
   await host.evaluate(el=>el.scrollIntoView({block:'start'}));
   if(process.env.MARKER_UI_CAPTURE){await mkdir(process.env.MARKER_UI_CAPTURE,{recursive:true});await page.screenshot({path:path.join(process.env.MARKER_UI_CAPTURE,`ocr-${theme}-${width}.png`)});}
  }
  await host.locator('[data-ocr-confirm]').click();
  await page.locator('#source-text-form').waitFor();
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  const after=(await(await page.request.get(base+'/api/kv?key=state')).json()).value;
  const doc=after.exams.find(e=>e.id===exam.id).docs[0];
  assert.equal(doc.pages[0].text,'Câu 1. $2+3=5$. Đã đối chiếu đủ.');assert.equal(doc.needsReview,false);assert.equal(doc.version,2);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#dialog[open]').count(),0);
  const calls=await(await page.request.get(base+'/__qa/calls')).json();assert.equal(calls.count,0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();}
});



import {execFileSync} from 'node:child_process';

test('Tài liệu tải lên tự đọc, viền chỉ chạy khi đang xử lý, không hỏi OCR và không tự duyệt',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'auto-ocr-upload-'));
 const {base,stop}=await startQaFixtureServer(dir,{extraEnv:{MACH_QA_LOCAL_OCR:'1',MACH_TEAM_DATA_DIR:path.join(dir,'unused-team')}});let browser;
 try{
  const exam=blank('Toán');
  assert.ok((await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})})).ok);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();await page.locator('[data-notebook-tab]').first().click();
  let header=await page.locator('header.top').elementHandle(),paper=await page.locator('.paper').elementHandle();
  await page.locator('.sidebar [data-action="import-notebook-source"]').first().click();
  await page.locator('#doc-file').setInputFiles({name:'scan-auto.png',mimeType:'image/png',buffer:await readFile(new URL('./fixtures/ocr-de-toan-mau.png',import.meta.url))});
  const row=page.locator('[data-source-row]').filter({hasText:'scan-auto.png'});
  await row.locator('[data-source-read-state]').waitFor();
  assert.equal(await row.getAttribute('aria-busy'),'true');
  assert.match(await row.getAttribute('class'),/is-reading-source/);
  assert.equal(await page.locator('#source-ocr-form,[data-local-ocr]').count(),0);
  assert.equal(await page.locator('#dialog[open]').count(),0);
  assert.equal(await header.evaluate(el=>el===document.querySelector('header.top')),true);
  assert.equal(await paper.evaluate(el=>el===document.querySelector('.paper')),true);
  for(const theme of ['light','dark'])for(const width of [1280,390]){
   await page.setViewportSize({width,height:1000});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   if (!(await row.isVisible())) await page.locator('[data-action="toggle-left"]:visible').first().click();
   assert.equal(await row.isVisible(),true);
   const style=await row.evaluate(el=>getComputedStyle(el,'::after').animationName);assert.equal(style,'source-reading-border');
   if(process.env.MARKER_UI_CAPTURE){await mkdir(process.env.MARKER_UI_CAPTURE,{recursive:true});await page.screenshot({path:path.join(process.env.MARKER_UI_CAPTURE,`automatic-${theme}-${width}.png`)});}
  }
  header=await page.locator('header.top').elementHandle();paper=await page.locator('.paper').elementHandle();
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await row.evaluate(el=>getComputedStyle(el,'::after').animationName),'none');await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1280,height:1000});
  await page.reload();await page.locator('.paper').waitFor();
  if (!(await row.isVisible())) await page.locator('[data-notebook-tab]').first().click();
  await row.locator('[data-source-read-state]').waitFor();assert.equal(await row.getAttribute('aria-busy'),'true');
  header=await page.locator('header.top').elementHandle();paper=await page.locator('.paper').elementHandle();
  await writeFile(path.join(dir,'ocr-release'),'release');
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-source-read-state]')].some(el=>el.textContent==='Đã đọc'));
  assert.equal(await row.getAttribute('aria-busy'),'false');assert.ok(!(await row.getAttribute('class')).includes('is-reading-source'));
  assert.equal(await header.evaluate(el=>el===document.querySelector('header.top')),true);
  assert.equal(await paper.evaluate(el=>el===document.querySelector('.paper')),true);
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  let snapshot=await(await page.request.get(base+'/api/kv?key=state')).json();
  const doc=snapshot.value.exams[0].docs[0];assert.ok(doc.pages[0].text);assert.equal(doc.pages[0].needsReview,true);assert.equal(doc.needsReview,true);
  assert.equal(snapshot.value.exams[0].assistantSources?.length||0,0);
  await page.setViewportSize({width:1280,height:1000});
  const pdf=path.join(dir,'scan-101.pdf');
  execFileSync(process.env.QA_PYTHON||path.resolve('backend/.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'),['-c','from pypdf import PdfWriter; import sys; w=PdfWriter(); [w.add_blank_page(width=200,height=200) for _ in range(101)]; w.write(sys.argv[1])',pdf],{windowsHide:true});
  await page.locator('.sidebar [data-action="import-notebook-source"]').first().click();await page.locator('#doc-file').setInputFiles(pdf);
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-source-row]')].some(row=>row.textContent.includes('scan-101.pdf')&&row.querySelector('[data-source-read-state]')?.textContent==='Đã đọc'));
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  snapshot=await(await page.request.get(base+'/api/kv?key=state')).json();
  const pdfDoc=snapshot.value.exams[0].docs.find(d=>d.name==='scan-101.pdf');assert.equal(pdfDoc.pages.length,101);assert.equal(pdfDoc.autoRead.status,'done');assert.equal(pdfDoc.needsReview,true);
  assert.equal(await row.locator('[data-note-source]').isDisabled(),false);
  assert.equal(await page.locator('[data-note-all]').isDisabled(),false);
  await page.locator('.sidebar [data-action="import-notebook-source"]').first().click();
  await page.locator('#doc-file').setInputFiles({name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nbroken')});
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-source-row]')].some(el=>el.textContent.includes('broken.pdf')&&el.getAttribute('aria-busy')==='false'));
  const broken=page.locator('[data-source-row]').filter({hasText:'broken.pdf'});
  assert.ok(!(await broken.getAttribute('class')).includes('is-reading-source'));
  await broken.locator('.notebook-source-open').click();await page.locator('#source-text-form').waitFor();
  const calls=await(await page.request.get(base+'/__qa/calls')).json();assert.equal(calls.count,0);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();}
});
