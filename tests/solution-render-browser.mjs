import {sample} from '../core.js';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-solution-'));
const port=46000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const e=sample('Toán'),q=e.questions[0];
 q.rule=null;q.explanation="$y' = 3x^2 - 3 > 0 \\Leftrightarrow x < -1$ hoặc $x > 1$.";
 q.solutionSteps=["Xét đạo hàm $y'=3x^2-3=3(x-1)(x+1)$. Để tìm khoảng tăng, cần xét $y'>0$.","Hai nghiệm là $x=-1$ và $x=1$. Tam thức có hệ số đầu dương nên dương ngoài hai nghiệm.","Suy ra hàm số tăng khi $x<-1$ hoặc $x>1$."];
 delete q.explanationDoc;delete q.solutionStepsDoc;e.questions=[q];
 const seed=await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({key:'state',value:{exams:[e],current:e.id,prefs:[]}})});
 assert.ok(seed.ok,await seed.text());
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.reload();await page.locator('.paper').waitFor();
 await page.waitForLoadState('networkidle');
 await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const area=page.locator('.answer-area').first();await area.scrollIntoViewIfNeeded();
 const short=area.locator('[data-rich-field="explanation"]');await short.locator('.math-atom').first().waitFor();
 assert.equal(await area.locator('.solution-short-preview').count(),0);
 assert.equal(await area.locator('.solution-short-pane .rich-field-editor').count(),1);
 await area.locator('[data-mode="steps"]').click();
 const steps=area.locator('[data-rich-field="solutionSteps"]');
 await steps.locator('.tiptap').waitFor();assert.ok(await steps.locator('.math-atom').count()>=2);
 assert.equal(await area.locator('textarea[data-q-field="solutionSteps"],.solution-steps-preview').count(),0);
 await steps.locator('.tiptap').focus();await page.keyboard.press('Control+End');
 await page.keyboard.press('Enter');await page.keyboard.insertText('Ket luan.');
 await page.locator('.header-title').click();await page.waitForTimeout(800);
 await page.reload();await page.locator('.paper').waitFor();
 if(!await page.locator('.answer-area').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 await page.locator('.answer-area [data-mode="steps"]').first().click();
 const restored=page.locator('.answer-area [data-rich-field="solutionSteps"]').first();
 await restored.scrollIntoViewIfNeeded();await restored.locator('.tiptap').waitFor();
 assert.ok((await restored.innerText()).includes('Ket luan.'));
 assert.ok(await restored.locator('.math-atom').count()>=2);
 const saved=await page.evaluate(async()=> (await (await fetch('/api/kv?key=state')).json()).value);
 assert.ok(saved.exams.find(e=>e.id===saved.current).questions[0].solutionSteps.length>=2);
 const current=saved.exams.find(e=>e.id===saved.current);
 current.questions[0].solutionSteps=[];delete current.questions[0].solutionStepsDoc;
 await page.evaluate(async state=>{
  const response=await fetch('/api/kv',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});
  if(!response.ok)throw Error(await response.text());
 },saved);
 await page.reload();await page.locator('.paper').waitFor();
 if(!await page.locator('.answer-area').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 await page.locator('.answer-area [data-mode="steps"]').first().click();
 const empty=page.locator('.answer-area [data-rich-field="solutionSteps"] .tiptap').first();
 await empty.waitFor();
 assert.equal(await empty.evaluate(n=>getComputedStyle(n.querySelector('p'),'::before').content),'none');
 assert.ok((await empty.getAttribute('data-placeholder')).includes('Nhập mỗi bước'));
 let solutionCalls=0;
 await page.route('**/api/assistant/solution',async route=>{
  solutionCalls++;
  assert.ok(route.request().headers()['x-poc-config']);
  await new Promise(resolve=>setTimeout(resolve,1200));
  const result={status:'complete',jobId:'fixture-solution',proposal:{questions:[{...q,solutionSteps:['Xác định đạo hàm của hàm số.','Giải bất phương trình đạo hàm dương.','Kết luận khoảng đồng biến.']}]}};
  await route.fulfill({contentType:'text/event-stream',body:`event: progress\ndata: ${JSON.stringify({stage:'generating',message:'Đã gửi yêu cầu. Đang chờ AI.'})}\n\nevent: progress\ndata: ${JSON.stringify({stage:'validating',message:'Đang kiểm tra công thức.'})}\n\nevent: result\ndata: ${JSON.stringify(result)}\n\n`});
 });
 await page.locator('[data-action="q-generate-solution"]').first().click();
 await page.locator('.assistant.open .solution-chat-task').waitFor();
 assert.equal(await page.locator('.assistant').evaluate(n=>n.classList.contains('is-processing')),true);
 assert.equal(await page.locator('.assistant-body').getAttribute('aria-busy'),'true');
 for(const selector of ['.welcome-prompts','.assistant-welcome','.assistant-shortcuts']){
  for(const node of await page.locator('.assistant '+selector).all())assert.equal(await node.isVisible(),false);
 }

 assert.equal(await page.locator('dialog[open]').count(),0);
 await page.locator('[data-action="preview-solution-task"]').waitFor();
 assert.equal(await page.locator('.assistant').evaluate(n=>n.classList.contains('is-processing')),false);
 assert.equal(await page.locator('.assistant-body').getAttribute('aria-busy'),'false');

 const progressDetails=page.locator('.solution-chat-task .ai-progress-details');
 assert.equal(await progressDetails.getAttribute('open'),null);
 await progressDetails.locator('summary').click();
 assert.ok((await page.locator('.solution-chat-task').innerText()).includes('Đang kiểm tra công thức.'));
 await page.screenshot({path:path.join(data,'solution-chat-progress.png')});
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');
 await page.screenshot({path:path.join(data,'solution-chat-progress-dark.png')});
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 await page.locator('[data-action="preview-solution-task"]').click();
 await page.getByRole('heading',{name:'Sinh lời giải & hướng dẫn chấm'}).waitFor();
 await page.locator('.matrix-action-steps').waitFor();
 assert.ok((await page.locator('.matrix-action-steps').innerText()).includes('Xác định đạo hàm'));
 assert.equal(solutionCalls,1);
 assert.deepEqual(errors,[]);await page.screenshot({path:path.join(data,'solution-steps.png')});
 console.log('PASS: không lặp lời giải, công thức ngắn/từng bước và sửa-lưu-reload giữ mảng bước. Ảnh '+data);
}finally{await browser?.close();server.kill();}
