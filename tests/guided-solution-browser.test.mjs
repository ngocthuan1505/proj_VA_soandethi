import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Dẫn hướng lời giải mở đúng câu, giữ bản nháp khi đóng và không tự gọi AI',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'exa-guided-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;let calls=0;
 try{
  const exam=blank('Toán');exam.aiConsent=true;
  exam.questions=[{id:uid(),v:1,type:'mcq',stem:'Tính $1+1$.',options:['1','2','3','4'],answer:1,answerKnown:true,points:1,explanation:'Cộng hai số.',solutionSteps:['Tính tổng.','Kết luận bằng 2.']}];
  const saved=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});assert.equal(saved.ok,true);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/status',async route=>{const res=await route.fetch();await route.fulfill({response:res,json:{...await res.json(),aiReadiness:true}});});
  await page.route('**/api/assistant/solution',async route=>{calls++;await route.abort();});
  await page.goto(base+'/#workspace');
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  await page.locator('[data-action="q-guided-solution"]:visible').first().click();
  await page.locator('#guided-teacher-guidance').fill('Dùng phép cộng');
  assert.match(await page.locator('.guided-stem-preview').innerText(),/Tính/);
  await page.locator('#dialog [data-action="close"]').first().click();
  await page.locator('[data-action="q-guided-solution"]:visible').first().click();
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),'Dùng phép cộng');
  assert.equal(calls,0);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});


test('Duyệt đã lưu nhưng tải lại lỗi: giữ hộp thoại và chỉ thử tải lại, không duyệt lặp',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'exa-guided-reload-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;let confirms=0;
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage();
  await page.route('**/api/assistant/solution',route=>route.fulfill({json:{confirmationId:'saved-proposal',proposal:{questions:[{explanation:'Giải thích mới.',solutionSteps:['Tính tổng.','Kết luận bằng 2.']}]}}}));
  await page.route('**/edits/saved-proposal/confirm',route=>{confirms++;return route.fulfill({json:{revision:2}});});
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  await page.evaluate(async()=>{
   const {openGuidedSolutionModal}=await import('/assets/ui/guided-solution.js');
   const q={id:'reload-q',v:1,stem:'Tính tổng.',solutionSteps:[]};const exam={id:'reload-exam',revision:1,questions:[q]};
   window.guidedTest={toasts:[],reloads:0};
   const context={exam:()=>exam,qget:()=>q,workspaceHeaders:()=>({}),toast:text=>window.guidedTest.toasts.push(text),reloadWorkspaceState:async()=>{window.guidedTest.reloads++;if(window.guidedTest.reloads===1)throw Error('Mất kết nối khi tải lại.');},modal:(_title,body)=>{const dialog=document.getElementById('dialog');dialog.innerHTML='<div class="modal-body">'+body+'</div>';dialog.showModal();}};
   window.reopenGuided=()=>openGuidedSolutionModal(context,q.id);
   await window.reopenGuided();
  });
  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-action="approve"]:enabled').waitFor();
  const renderStats=await page.evaluate(async()=>{
   const edit=document.getElementById('guided-edit-explanation');
   const preview=document.querySelector('[data-guided-explanation-preview]');
   const steps=document.querySelector('[data-guided-steps-preview]');
   let explanationChanges=0,stepChanges=0;
   const observer=new MutationObserver(records=>{explanationChanges+=records.length;});observer.observe(preview,{childList:true});
   const other=new MutationObserver(records=>{stepChanges+=records.length;});other.observe(steps,{childList:true});
   for(let i=0;i<100;i++){edit.value='Giải thích mới '+i+' với $x^2$.';edit.dispatchEvent(new Event('input',{bubbles:true}));}
   const syncChanges=observer.takeRecords().length;
   await new Promise(requestAnimationFrame);await new Promise(resolve=>setTimeout(resolve,0));
   observer.disconnect();other.disconnect();
   return {syncChanges,explanationChanges,stepChanges,text:preview.textContent};
  });
  assert.equal(renderStats.syncChanges,0);assert.equal(renderStats.explanationChanges,1);
  assert.equal(renderStats.stepChanges,0);assert.match(renderStats.text,/Giải thích mới 99/);
  const closedChanges=await page.evaluate(async()=>{
   const edit=document.getElementById('guided-edit-explanation');
   const preview=document.querySelector('[data-guided-explanation-preview]');
   let changes=0;const observer=new MutationObserver(records=>{changes+=records.length;});observer.observe(preview,{childList:true});
   edit.value='Bản cuối giữ lại khi đóng $x^2$.';edit.dispatchEvent(new Event('input',{bubbles:true}));
   document.getElementById('dialog').close();
   await new Promise(requestAnimationFrame);await new Promise(resolve=>setTimeout(resolve,0));
   observer.disconnect();return changes;
  });
  assert.equal(closedChanges,0);
  await page.evaluate(()=>window.reopenGuided());
  assert.equal(await page.locator('#guided-edit-explanation').inputValue(),'Bản cuối giữ lại khi đóng $x^2$.');

  await page.locator('[data-guided-action="approve"]').click();
  await page.locator('[data-guided-solution-conflict]').waitFor({timeout:5000});
  assert.equal(await page.locator('#dialog').evaluate(el=>el.open),true);
  assert.equal(await page.evaluate(()=>window.guidedTest.toasts.length),0);
  await page.locator('[data-action="guided-solution-reload"]').first().click();
  await page.waitForFunction(()=>!document.getElementById('dialog').open);
  assert.equal(confirms,1);assert.equal(await page.evaluate(()=>window.guidedTest.reloads),2);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
