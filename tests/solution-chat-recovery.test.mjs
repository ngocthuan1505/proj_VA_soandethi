import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

for (const questionType of ['mcq','essay']) test(`Chrome: giải chi tiết ${questionType} mở chat, hiện tiến độ và giữ đề tới khi duyệt`, async () => {
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'examaker-solution-chat-'));
 const {base,stop}=await startWorkspaceServer(data);
 let browser,release;
 const pending=new Promise(resolve=>{release=resolve;});
 try{
  const exam=blank('Toán');exam.aiConsent=true;
  const q={id:uid(),v:1,type:questionType,stem:'Giá trị của $1+1$ bằng bao nhiêu?',options:questionType==='essay'?[]:['1','2','3','4'],answer:questionType==='essay'?null:1,answerKnown:true,points:1,level:0,topic:'Số học',explanation:''};
  exam.questions=[q];
  const saved=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});
  assert.equal(saved.status,200);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/status',async route=>{const res=await route.fetch();const body=await res.json();await route.fulfill({response:res,json:{...body,aiReadiness:true}});});
  await page.route('**/api/assistant/solution',async route=>{
   await pending;
   const frames=[['progress',{stage:'generating',message:'Đang giải câu 1.'}],['progress',{stage:'validating',message:'Đang kiểm tra công thức câu 1.'}],['result',{status:'complete',proposal:{questions:[{...q,explanation:'Cộng hai số: $1+1=2$.',solutionSteps:['Cộng $1+1=2$.',questionType==='essay'?'Kết luận tổng bằng $2$.':'Chọn đáp án B.']}]}}]];
   await route.fulfill({contentType:'text/event-stream',body:frames.map(([type,data])=>`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join('')});
  });
  await page.goto(base+'/#workspace');
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  await page.locator('.solution-mode-btn[data-mode="steps"]').click();
  await page.locator('.solution-steps-pane [data-action="q-generate-solution"]').click();
  await page.locator('.assistant.open .solution-chat-task .chat-processing-spinner').waitFor({state:'visible'});
  assert.equal(await page.locator('.workspace').evaluate(el=>el.classList.contains('chat-hidden')),false);
  const details=page.locator('.solution-chat-task details');
  await details.locator('summary').click();
  release();
  await page.locator('.solution-chat-task [data-action="preview-solution-task"]').waitFor({state:'visible'});
  assert.match(await details.innerText(),/Đang giải câu 1/);
  assert.match(await details.innerText(),/Đang kiểm tra công thức câu 1/);
  assert.equal(await details.getAttribute('open')!==null,true);
  const current=await (await fetch(base+'/api/kv?key=state')).json();
  assert.equal(current.value.exams[0].questions[0].explanation,'');
  await page.locator('[data-action="preview-solution-task"]').click();
  await page.locator('#dialog[open] [data-action="confirm-matrix-action"]').waitFor();
  assert.deepEqual(errors,[]);
 }finally{release();await browser?.close();await stop();await fs.rm(data,{recursive:true,force:true});}
});
