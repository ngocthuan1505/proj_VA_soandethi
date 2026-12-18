import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: tạo lại không gửi trùng, mở lại bản chờ, so sánh, áp dụng, hoàn tác và nhắc lỗi thời', async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'exa-regen-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser,release;
 const pending=new Promise(resolve=>{release=resolve;});let calls=0;
 try{
  const exam=blank('Toán');exam.aiConsent=true;
  const q={id:uid(),v:1,type:'mcq',stem:'Tính $1+1$.',options:['1','2','3','4'],answer:1,answerKnown:true,points:1,topic:'Số học',level:0,explanation:'Bản giải thích cũ.',solutionSteps:['Lời giải cũ bước đầu.', 'Lời giải cũ kết luận.']};
  exam.questions=[q];
  await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/status',async route=>{const res=await route.fetch();await route.fulfill({response:res,json:{...await res.json(),aiReadiness:true}});});
  await page.route('**/api/assistant/solution',async route=>{
   calls++;await pending;
   if(calls===2){await route.fulfill({status:502,json:{error:'AI tạm thời mất kết nối.'}});return;}
   await route.fulfill({contentType:'text/event-stream',body:`event: result\ndata: ${JSON.stringify({status:'complete',proposal:{questions:[{...q,explanation:'Bản giải thích mới: $1+1=2$.',solutionSteps:['Cộng hai số đã cho.', 'Kết luận tổng là $2$.']}]}})}\n\n`});
  });
  await page.goto(base+'/#workspace');
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  await page.locator('.solution-mode-btn[data-mode="steps"]').click();
  const button=page.locator('.solution-steps-pane [data-action="q-generate-solution"]');
  assert.equal(await button.innerText(),'Tạo lại lời giải');
  await button.click();
  await page.waitForFunction(()=>document.querySelector('.solution-steps-pane [data-action="q-generate-solution"]')?.disabled);
  assert.equal(await button.innerText(),'Đang tạo…');
  // Programmatic dispatch also reaches the guard without causing a second AI request.
  await page.locator('.solution-short-pane [data-action="q-generate-solution"]').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  release();
  await button.filter({hasText:'Xem kết quả đang chờ'}).waitFor();
  assert.equal(calls,1);
  assert.match(await page.locator('.solution-steps-view').innerText(),/Lời giải cũ/);
  await button.click();
  const comparison=page.locator('#dialog[open] .solution-comparison');
  await comparison.waitFor();assert.match(await comparison.innerText(),/Lời giải cũ/);assert.match(await comparison.innerText(),/Cộng hai số/);
  await page.locator('#dialog [data-action="close"]').first().click();
  await button.click();assert.equal(calls,1);
  await page.locator('#dialog [data-action="confirm-matrix-action"]').click();
  await button.filter({hasText:'Tạo lại lời giải'}).waitFor();
  assert.match(await page.locator('.solution-steps-view').innerText(),/Cộng hai số/);
  await page.locator('.editor-toolbar [data-action="undo"]').click();
  await page.locator('.solution-steps-view').filter({hasText:'Lời giải cũ'}).waitFor();
  await page.locator('.editor-toolbar [data-action="redo"]').click();
  await page.locator('.solution-steps-view').filter({hasText:'Cộng hai số'}).waitFor();
  await page.locator('.paper [data-action="set-mcq-answer"][data-index="2"]').click();
  await button.filter({hasText:'Cập nhật lời giải'}).waitFor();
  assert.equal(await page.locator('.solution-stale-hint').isVisible(),true);
  await button.click();
  await page.locator('.solution-chat-task').filter({hasText:'AI tạm thời mất kết nối'}).waitFor();
  await button.filter({hasText:'Cập nhật lời giải'}).waitFor();
  assert.equal(await button.isEnabled(),true);
  await button.click();
  await button.filter({hasText:'Xem kết quả đang chờ'}).waitFor();
  await button.click();
  await page.locator('#dialog [data-action="cancel-matrix-action"]').click();
  await button.filter({hasText:'Cập nhật lời giải'}).waitFor();
  assert.equal(calls,3);
  assert.equal(await page.locator('.solution-chat-task [data-action="preview-solution-task"]').count(),0);
  assert.match(await page.locator('.solution-steps-view').innerText(),/Cộng hai số/);
  assert.deepEqual(errors,[]);
 }finally{release?.();await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
