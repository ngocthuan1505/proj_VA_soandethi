import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../core.js';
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
