import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {blank} from '../assets/ui/core.js';import {dependency,chromePath} from '../runtime.mjs';import {startWorkspaceServer} from './qa-workspace-server.mjs';
test('Chọn sách đóng picker trước khi đọc xong, cập nhật nguồn ở nền không mở modal',{timeout:60000},async()=>{
 const server=await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'book-background-')));let browser,release;
 const pending=new Promise(r=>release=r);
 try{
  const exam=blank('Toán');await fetch(server.base+'/api/kv',{method:'PUT',headers:{Origin:server.base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{current:exam.id,exams:[exam],prefs:[]}})});
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:900}});
  const started=page.waitForRequest(r=>r.url().endsWith('/api/notebook/textbook/index'),{timeout:10000});await page.route('**/api/notebook/textbook/index',async route=>{await pending;await route.fulfill({json:{title:'Sách đọc nền kiểm thử',totalPages:2,libraryReady:true,fileUrl:'/assets/textbooks/test.pdf',chunks:[{page:1,text:'Nội dung đọc nền kiểm thử'}]}});});
  await page.goto(server.base+'/#workspace');await page.locator('.notebook-actions [data-action=import-notebook-source]').evaluate(e=>e.click());await page.locator('[data-source-picker=book]').click();await page.locator('.textbook-card').first().waitFor();
  const card=page.locator('.textbook-card').filter({has:page.locator('.textbook-pdf-detail')}).first();await card.locator('[data-textbook-select]').click();await page.locator('[data-textbook-add]').click();
  await page.waitForFunction(()=>!document.querySelector('#dialog').open);assert.equal(new URL(page.url()).hash,'#workspace');assert.equal((await started).method(),'POST');
  await page.locator('.paper').waitFor();assert.equal(await page.locator('dialog[open]').count(),0);
  release();await page.waitForFunction(()=>document.querySelector('.notebook-panel')?.textContent.includes('Sách đọc nền kiểm thử')||document.body.textContent.includes('Sách đọc nền kiểm thử'));
  assert.equal(await page.locator('dialog[open]').count(),0);
  await page.waitForTimeout(600);const saved=await(await fetch(server.base+'/api/kv?key=state')).json();const doc=saved.value.exams.find(e=>e.id===exam.id).docs.find(d=>d.textbookId);
  assert.equal(doc.autoRead.status,'done');assert.match(doc.text,/Nội dung đọc nền/);assert.equal(saved.value.exams[0].docs.length,1);
 }finally{release();await browser?.close();await server.stop();}
});
