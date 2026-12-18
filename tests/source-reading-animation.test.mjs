import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';import {dependency,chromePath} from '../runtime.mjs';import {startWorkspaceServer} from './qa-workspace-server.mjs';
test('Thẻ nguồn gọn, pulse và tia viền chỉ chạy khi đang đọc, dừng với pending/done và reduced motion',{timeout:60000},async()=>{
 const server=await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'source-animation-')));let browser;
 try{
  const exam=blank('Toán'),id=uid();exam.docs=[{id,name:'Tài liệu kiểm tra hiệu ứng.pdf',kind:'pdf',version:1,pages:[{number:1,text:'Nội dung kiểm thử'}],autoRead:{status:'processing',percentRead:24}}];
  await fetch(server.base+'/api/kv',{method:'PUT',headers:{Origin:server.base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{current:exam.id,exams:[exam],prefs:[]}})});
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto(server.base+'/#workspace');
  const row=page.locator('[data-source-row="'+id+'"]');await row.waitFor({state:'attached'});
  if(!await row.isVisible())await page.locator('[data-action=toggle-left]').first().evaluate(e=>e.click());
  await page.locator('[data-notebook-tab]').first().evaluate(e=>e.click());await row.waitFor();
  const styles=()=>row.evaluate(e=>({ray:getComputedStyle(e,'::before').animationName,pulse:getComputedStyle(e,'::after').animationName,angle:getComputedStyle(e,'::before').getPropertyValue('--source-reading-angle'),opacity:getComputedStyle(e,'::after').opacity,statusHeight:e.querySelector('[data-source-read-state]').getBoundingClientRect().height}));
  const before=await styles();await page.waitForTimeout(350);const after=await styles();
  assert.equal(before.ray,'source-reading-ray');assert.equal(before.pulse,'source-reading-border');assert.notEqual(before.angle,after.angle);assert.notEqual(before.opacity,after.opacity);assert.equal(before.statusHeight,1);
  await row.screenshot({path:path.join(os.tmpdir(),'examaker-source-reading.png')});
  await page.evaluate(()=>document.documentElement.dataset.theme='dark');await row.screenshot({path:path.join(os.tmpdir(),'examaker-source-reading-dark.png')});
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal((await styles()).ray,'none');assert.equal((await styles()).pulse,'none');await page.emulateMedia({reducedMotion:'no-preference'});
  for(const status of ['library-pending','done']){
   await page.evaluate(async({id,status})=>{const {paintAutomaticRead}=await import('/assets/ui/local-ocr.js');paintAutomaticRead({id,name:'Tài liệu',pages:[],autoRead:{status}});},{id,status});
   assert.equal(await row.getAttribute('aria-busy'),'false');assert.equal(await row.evaluate(e=>e.classList.contains('is-reading-source')),false);assert.equal((await styles()).ray,'none');
  }
 }finally{await browser?.close();await server.stop();}
});
