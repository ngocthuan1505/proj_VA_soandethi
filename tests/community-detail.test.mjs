import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Mở đề cộng đồng trong cửa sổ và chỉnh sửa bản sao riêng ở bàn soạn',async()=>{
 const {base,stop}=await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'community-detail-')));
 let browser;
 try{
  const exam=blank('Toán');exam.title='Đề cộng đồng kiểm thử';exam.revision=1;
  const post=async(url,body,method='POST')=>{const r=await fetch(base+url,{method,headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json();};
  await post('/api/kv',{key:'state',value:{current:exam.id,exams:[exam],prefs:[]}},'PUT');
  const shared=await post('/api/share',{examId:exam.id,baseRevision:1,community:true,consentPublic:true,allowCopy:true,answers:true});
  browser=await dependency('playwright-core').chromium.launch({executablePath:chromePath(),headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(base+'/#community-exams');
  await page.locator('[data-action=share]').click();
  await page.locator('#share-form').waitFor();
  assert.equal(await page.locator('#share-form [name=series]').count(),0);
  await page.locator('#share-form [name=community]').check();
  await page.locator('#share-form [name=consentPublic]').check();
  await page.locator('#share-form [name=answers]').check();
  assert.equal(await page.locator('#share-form [name=answers]').isChecked(),true);
  assert.equal(await page.locator('#share-form [name=consentPublic]').isChecked(),false);
  assert.match(await page.locator('[data-public-consent-label]').innerText(),/đáp án/);
  await page.locator('#dialog [data-action=close]').click();
  await page.locator('.community-card h3').click();
  const frame=page.locator('.community-detail-frame');await frame.waitFor();
  assert.equal(await frame.getAttribute('src'),'/s/'+shared.token+'?mode=student');
  await page.frameLocator('.community-detail-frame').locator('body').waitFor();
  assert.equal(await page.locator('[data-detail-mode=student]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-detail-mode=teacher]').click();
  assert.equal(await frame.getAttribute('src'),'/s/'+shared.token+'?mode=teacher');
  await page.locator('[data-detail-mode=student]').click();
  assert.equal(await frame.getAttribute('src'),'/s/'+shared.token+'?mode=student');

  await page.setViewportSize({width:1280,height:720});
  await page.evaluate(()=>{
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
   document.execCommand=command=>{window.copiedLink=document.activeElement.value;return command==='copy';};
  });
  const toolbar=page.locator('.community-detail-toolbar');
  const before=await toolbar.boundingBox();
  await page.locator('[data-detail-share]').click();
  await page.waitForFunction(()=>document.querySelector('[data-share-feedback]').textContent.includes('Đã sao chép'));
  assert.equal(await page.evaluate(()=>window.copiedLink),base+'/s/'+shared.token);
  const after=await toolbar.boundingBox();assert.equal(after.y,before.y);
  assert.ok(after.y>=(await page.locator('#dialog .modal-head').boundingBox()).y);
  await page.evaluate(()=>{document.execCommand=()=>false;});
  await page.locator('[data-detail-share]').click();
  await page.locator('[data-share-link]:visible').waitFor();
  assert.equal(await page.locator('[data-share-link]').inputValue(),base+'/s/'+shared.token);
  await page.locator('[data-detail-edit]').click();
  await page.locator('.paper').waitFor();
  await page.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('Đã lưu bản sao riêng'));
  assert.equal(new URL(page.url()).hash,'#workspace');
  const saved=await (await fetch(base+'/api/kv?key=state')).json();const state=saved.value;
  assert.equal(state.exams.length,2);assert.notEqual(state.current,exam.id);
  assert.equal(state.exams.find(e=>e.id===exam.id).title,exam.title);
  const copy=state.exams.find(e=>e.id===state.current);
  assert.equal(await page.locator('.header-title').inputValue(),copy.title);
  assert.equal((await (await fetch(base+'/api/share/read/'+shared.token)).json()).exam.id,exam.id);
 }finally{await browser?.close();await stop();}
});
