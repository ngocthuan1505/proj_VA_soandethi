import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Thêm ghi chú và xóa nguồn giữ vị trí giấy, DOM và danh sách nguồn gọn',async()=>{
 const {base,stop}=await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'source-local-render-')));let browser;
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  for(const width of [1600,1100]){
   const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
   if(!await page.locator('[data-note-new]').isVisible())await page.locator('.document-outline-toggle').first().click();
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);const spacer=document.createElement('div');spacer.style.cssText='height:3000px;min-height:3000px;flex-shrink:0';document.querySelector('.paper-scroll').append(spacer);await new Promise(requestAnimationFrame);window.originalWorkspace=document.querySelector('.workspace');document.querySelector('.paper-scroll').style.scrollBehavior='auto';document.querySelector('.paper-scroll').scrollTop=240;});
   const before=await page.locator('.paper-scroll').evaluate(e=>e.scrollTop);
   assert.ok(before>0);
   await page.locator('[data-note-new]').click();await page.locator('.notebook-note-title').waitFor();
   assert.equal(await page.evaluate(()=>window.originalWorkspace===document.querySelector('.workspace')),true);
   assert.equal(await page.locator('.paper-scroll').evaluate(e=>e.scrollTop),before);
   await page.locator('.notebook-note-title').fill('Ghi chú kiểm thử');
   await page.locator('[data-note-close]').click();
   const row=page.locator('.notebook-source-row').filter({hasText:'Ghi chú kiểm thử'});
   await row.locator('summary').click();await row.locator('[data-source-delete]').click();
   await page.locator('[data-source-delete-confirm]').click();await row.waitFor({state:'detached'});
   assert.equal(await page.evaluate(()=>window.originalWorkspace===document.querySelector('.workspace')),true);
   assert.equal(await page.locator('.paper-scroll').evaluate(e=>e.scrollTop),before);
   assert.equal(await page.locator('.side-content').evaluate(e=>e.hidden),true);
   const styles=await page.locator('.notebook-source-row').evaluateAll(rows=>rows.map(e=>({display:getComputedStyle(e).display,border:getComputedStyle(e).borderTopWidth})));
   assert.ok(styles.length>0);for(const style of styles){assert.equal(style.display,'grid');assert.equal(style.border,'0px');}
   assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser?.close();await stop();}
});
