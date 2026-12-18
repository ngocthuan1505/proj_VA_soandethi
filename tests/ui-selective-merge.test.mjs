import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {blank,sample} from '../assets/ui/core.js';

test('Gộp UI chọn lọc: header gọn, mục lục, footer và menu giữ chức năng ở các kích thước',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mach-selective-ui-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 const fixture=sample('Toán');
 const seeded=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:fixture.id,exams:[fixture],prefs:[]}})});assert.equal(seeded.status,200);
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1600,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  for(const theme of ['light','dark'])for(const width of [1600,1280,1100,390]){
   await page.setViewportSize({width,height:900});
   await page.evaluate(async t=>(await import('/assets/responsive-shell.js')).setTheme(t),theme);
   await page.waitForFunction(w=>document.documentElement.classList.contains('ui-sua')===(w>=1101),width);
   if(width>=1101){
    assert.match(await page.locator('.sidebar-title').innerText(),/Cấu trúc tài liệu/);
    assert.equal(await page.locator('.outline-item[data-id]').count(),fixture.questions.length);
    assert.ok(await page.locator('.outline-num').count()>0);
    assert.ok(await page.locator('.outline-stem').count()>0);
    assert.match(await page.locator('.main-footer .workflow-status').innerText(),/Đã duyệt|Đề trống/);
    assert.equal(await page.locator('#page-jump').isVisible(),true);
   }
   assert.equal(await page.locator('header.top .header-export-btn,header.top .header-variant-btn').count(),0);
   assert.equal(await page.locator('header.top .header-print-btn').count(),0);
   assert.equal(await page.locator('header.top .ai-button .ai-bot').count(),1);
   assert.equal(await page.locator('.editor-toolbar [data-action="print-exam"]').count(),1);
   if(process.env.EXAMAKER_CAPTURE_UI&&width===1600)await page.screenshot({path:path.join(process.env.EXAMAKER_CAPTURE_UI,`ui-merged-${theme}.png`)});
  }
  await page.setViewportSize({width:1600,height:900});
  await openWorkspaceNotebook(page);
  await page.locator('[data-note-new]').click();
  await page.locator('.notebook-note').waitFor();
  const note=await page.locator('.notebook-note').boundingBox();
  const sidebar=await page.locator('.sidebar').boundingBox();
  assert.ok(Math.abs(note.width-sidebar.width)<1&&Math.abs(note.height-sidebar.height)<1,'Ghi chú giữ kích thước đối xứng cột tài liệu');
  await page.locator('[data-note-close]').click();
  for(const name of ['file','edit','view','insert','tools']){
   await page.locator(`.menubar [data-action="menu"][data-menu="${name}"]`).click();
   assert.ok(await page.locator('.document-menu .menu-item').count()>0);
   if(name==='view'){
    const wasHidden=await page.locator('.workspace').evaluate(n=>n.classList.contains('chat-hidden'));
    await page.locator('.document-menu [data-action="toggle-ai"]').click();
    await page.waitForFunction(hidden=>document.querySelector('.workspace').classList.contains('chat-hidden')!==hidden,wasHidden);
   }
   await page.keyboard.press('Escape');
  }
  const empty=blank('Toán');
  const saved=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:empty.id,exams:[empty],prefs:[]}})});
  assert.equal(saved.status,200);
  await page.reload();await page.locator('.main-footer .workflow-status').waitFor();
  assert.match(await page.locator('.main-footer .workflow-status').innerText(),/Đề trống/);
  assert.equal(await page.locator('.outline-item[data-id]').count(),0);
  await page.goto(base+'/#home');await page.waitForFunction(()=>!document.querySelector('.workspace'));
  await page.waitForFunction(()=>!document.documentElement.classList.contains('ui-sua'));
  await page.goto(base+'/#teaching-tools');
  await page.reload();
  await page.locator('.tm-library').waitFor();
  assert.match(await page.locator('.tm-library').innerText(),/[Mm]a trận/);
  assert.equal(await page.locator('html.ui-sua').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
