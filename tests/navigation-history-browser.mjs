import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-history-'));
const {base,stop}=await startWorkspaceServer(data);
let browser;
try{
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 await page.goto(base+'/#home');await page.locator('.home-recent-card').first().waitFor();
 assert.equal(await page.locator('[data-action="exam-rooms"],[data-action="home-open-active-room"]').count(),0);
 assert.ok(!/phòng thi/i.test(await page.locator('body').innerText()));
 await page.keyboard.press('Control+k');
 await page.locator('#mach-command-palette-input,#command-query').first().fill('phong thi');
 assert.equal(await page.locator('[data-cmd-item="nav-rooms"],[data-command-id="nav-rooms"]').count(),0);
 await page.keyboard.press('Escape');
 const originalId=await page.locator('.home-recent-card').first().getAttribute('data-id');
 await page.locator('.teaching-nav summary').click();
 await page.locator('.teaching-nav-menu [data-action="design-teaching-tools"]').click();
 await page.locator('.tm-library-page').waitFor();
 await page.goBack();await page.locator('.home-view').waitFor();
 assert.equal(new URL(page.url()).hash,'#home');
 await page.goForward();await page.locator('.tm-library-page').waitFor();
 await page.goBack();await page.locator('.home-view').waitFor();
 await page.locator('.home-recent-card').first().click();await page.locator('.paper').waitFor();
 await page.locator('[data-action="menu"][data-menu="tools"]').first().click();
 assert.equal(await page.locator('[data-action="exam-rooms"]').count(),0);
 await page.keyboard.press('Escape');
 assert.ok(await page.locator('.paper .question').count()>0);
 const directWs=page.locator('header.top [data-action="design-workspace"]:visible').first();
 if(await directWs.count()){await directWs.click();}
 else{
  await page.locator('header.top [data-priority-more="header"]:visible').first().click();
  await page.locator('.priority-more-popover .priority-more-item').filter({hasText:/Soạn đề|Bàn soạn đề/}).first().click();
 }
 await page.waitForFunction(()=>document.querySelector('.paper')&&!document.querySelector('.paper .question'));
 const freshId=await page.evaluate(()=>history.state.examakerNavigation.examId);
 assert.notEqual(freshId,originalId);
 await page.goBack();await page.waitForFunction(()=>document.querySelector('.paper .question'));
 assert.equal(await page.evaluate(()=>history.state.examakerNavigation.examId),originalId);
 await page.goForward();await page.waitForFunction(()=>document.querySelector('.paper')&&!document.querySelector('.paper .question'));
 assert.equal(await page.evaluate(()=>history.state.examakerNavigation.examId),freshId);
 await page.waitForFunction(()=>document.querySelector('.saved')?.dataset.saveState==='saved');
 await page.reload();await page.locator('.paper').waitFor();assert.equal(await page.locator('.paper .question').count(),0);
 const stored=await page.evaluate(async()=>{const r=await fetch('/api/kv?key=state');return (await r.json()).value;});
 assert.ok(stored.exams.find(e=>e.id===originalId).questions.length>0);
 assert.ok(stored.exams.find(e=>e.id===freshId).questions.length===0);
 assert.deepEqual(errors,[]);
 console.log('PASS: ma trận Back/Forward về home; Soạn đề mới trắng; khôi phục đúng đề cũ/mới và reload không mất dữ liệu.');
}finally{try{await browser?.close();}finally{stop();}}
