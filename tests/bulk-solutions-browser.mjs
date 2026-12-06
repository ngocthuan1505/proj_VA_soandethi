import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-bulk-'));
const port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],calls=[];
 page.on('pageerror',e=>errors.push(e.message));
 const exam=sample('Toán');exam.questions=exam.questions.slice(0,3);
 for(const q of exam.questions){q.rule=null;q.explanation='';q.solutionSteps=[];delete q.solutionStepsDoc;delete q.explanationDoc;}
 exam.questions[0].solutionSteps=['Xác định các dữ kiện đã cho.','Tính toán rồi kết luận theo dữ kiện.'];
 const originalSteps=structuredClone(exam.questions[0].solutionSteps);
 const seed=await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({key:'state',value:{exams:[exam],current:exam.id,prefs:[]}})});
 assert.ok(seed.ok,await seed.text());
 await page.route('**/api/assistant/solution',async route=>{
  const body=route.request().postDataJSON();calls.push(body.questionId);
  const q=exam.questions.find(q=>q.id===body.questionId);assert.ok(q);
  await route.fulfill({json:{status:'complete',proposal:{questions:[{...q,explanation:'Đã giải theo dữ kiện.',solutionSteps:['Xác định giả thiết của bài toán.','Áp dụng phương pháp thích hợp.','Kết luận từ kết quả tính được.']}]}}});
 });
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const bulk=page.locator('[data-action="generate-all-solutions"]');
 await bulk.waitFor();assert.ok((await bulk.innerText()).includes('2 câu'));
 await page.waitForFunction(()=>{
  const bar=document.querySelector('.bulk-solution-toolbar'),paper=document.querySelector('.paper');
  const a=bar?.getBoundingClientRect(),b=paper?.getBoundingClientRect();
  return a&&b&&Math.abs(a.width-b.width)<2&&Math.abs(a.x-b.x)<2;
 });
 assert.ok(await page.locator('.bulk-solution-toolbar').evaluate(n=>parseFloat(getComputedStyle(n).borderRadius)>=14));
 assert.ok((await page.locator('.bulk-solution-toolbar').innerText()).includes('Bỏ qua 1 câu'));
 await bulk.click();
 await page.locator('.assistant.open .solution-chat-task').waitFor();
 assert.equal(await page.locator('dialog[open]').count(),0);
 await page.locator('[data-action="preview-solution-task"]').waitFor();
 assert.ok((await page.locator('.solution-chat-task').innerText()).includes('Bỏ qua: 1'));
 await page.locator('[data-action="preview-solution-task"]').click();
 await page.getByRole('heading',{name:'Duyệt lời giải chi tiết toàn bộ đề'}).waitFor();
 assert.deepEqual(calls,exam.questions.slice(1).map(q=>q.id));
 assert.equal(await page.locator('.matrix-action-steps').count(),2);
 await page.locator('[data-action="confirm-matrix-action"]').click();
 await page.waitForFunction(()=>!document.querySelector('[data-action="generate-all-solutions"]'));
 const saved=await page.evaluate(async()=> (await (await fetch('/api/kv?key=state')).json()).value);
 const updated=saved.exams.find(e=>e.id===exam.id);
 assert.deepEqual(updated.questions[0].solutionSteps,originalSteps);
 assert.ok(updated.questions.every(q=>q.solutionSteps.length>=2));
 await page.reload();await page.locator('.paper').waitFor();
 if(!await page.locator('.answer-area').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 assert.equal(await bulk.count(),0);
 assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(data,'bulk-solutions.png')});
 console.log('PASS: giải 2 câu còn thiếu, bỏ qua câu đã giải, duyệt-lưu-reload giữ đủ lời giải. '+data);
}finally{await browser?.close();server.kill();}
