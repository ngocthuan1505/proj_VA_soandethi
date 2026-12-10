import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Gộp UI chọn lọc: bot, mục lục, footer và menu giữ chức năng ở các kích thước',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mach-selective-ui-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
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
    const bot=page.locator('header.top .ai-button');await bot.click();
    await page.waitForFunction(()=>!document.querySelector('.workspace').classList.contains('chat-hidden'));
    assert.equal(await bot.locator('.ai-bot').isVisible(),true);
    await bot.click();await page.waitForFunction(()=>document.querySelector('.workspace').classList.contains('chat-hidden'));
    assert.match(await page.locator('.sidebar-title').innerText(),/Cấu trúc tài liệu/);
    assert.ok(await page.locator('.sidebar-chip').count()>=2);
    assert.ok(await page.locator('.outline-num').count()>0);
    assert.ok(await page.locator('.outline-stem').count()>0);
    assert.match(await page.locator('.main-footer .workflow-status').innerText(),/Đã duyệt|Đề trống/);
    assert.equal(await page.locator('#page-jump').isVisible(),true);
   }
   assert.equal(await page.locator('header.top .header-export-btn,header.top .header-variant-btn').count(),0);
   assert.equal(await page.locator('.editor-toolbar [data-action="print-exam"]').count(),1);
  }
  await page.setViewportSize({width:1600,height:900});
  for(const name of ['file','edit','view','insert','tools']){
   await page.locator(`header.top [data-action="menu"][data-menu="${name}"]`).click();
   assert.ok(await page.locator('.document-menu .menu-item').count()>0);
   await page.keyboard.press('Escape');
  }
  await page.goto(base+'/#home');await page.waitForFunction(()=>!document.querySelector('.workspace'));
  await page.waitForFunction(()=>!document.documentElement.classList.contains('ui-sua'));
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
