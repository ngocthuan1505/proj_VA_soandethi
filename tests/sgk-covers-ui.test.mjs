import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromePath,dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Thêm nguồn: bìa SGK hiển thị và mở đúng PDF trên desktop/mobile',{timeout:60000},async t=>{
 const chrome=chromePath();if(!chrome)return t.skip('Cần Chrome');
 const data=await mkdtemp(path.join(os.tmpdir(),'examaker-sgk-cover-'));
 const server=await startWorkspaceServer(data);let browser;
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chrome});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(server.base+'/#workspace');
  await openWorkspaceNotebook(page);
  await page.locator('.notebook-actions [data-action="import-notebook-source"]').click();
  await page.locator('[data-source-picker="book"]').click();
  await page.locator('.textbook-card').first().waitFor();
  await page.locator('[data-textbook-filter="level"]').selectOption('Lớp 10');
  const card=page.locator('[data-textbook-card="sgk-cung-cap-10-02"]');
  await card.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{const img=document.querySelector('[data-textbook-card="sgk-cung-cap-10-02"] img');return img?.complete&&img.naturalWidth>0;});
  const img=card.locator('img');
  assert.match(await img.getAttribute('src'),/sgk-10-02.jpg$/);
  assert.match(await card.locator('.textbook-pdf-detail').getAttribute('href'),/sgk-10-02.pdf$/);
  const res=await fetch(new URL(await img.getAttribute('src'),server.base));
  assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/image/);
  await page.screenshot({path:'C:/Users/admin/AppData/Local/Temp/examaker-sgk-library.png'});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.ok(await img.isVisible());
 }finally{await browser?.close();server.stop();}
});
