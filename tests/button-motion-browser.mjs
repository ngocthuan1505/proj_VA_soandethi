import assert from 'node:assert/strict';
import {readFile,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=await mkdtemp(path.join(os.tmpdir(),'examaker-motion-'));
const browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
try{
 const page=await browser.newPage({viewport:{width:1000,height:700}});
 await page.route('http://motion.test/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/assets/')){
   await route.fulfill({contentType:'text/css',body:await readFile(path.join(root,url.pathname.slice(1)),'utf8')});
  }else await route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/${url.searchParams.get('sheet')}"><main style="padding:40px"><button id="enabled" style="padding:12px 24px">Soạn đề</button><button id="disabled" disabled>Đang xử lý</button><dialog><p>Chia sẻ đề</p><button>Đóng</button></dialog></main>`});
 });
 for(const sheet of ['layout.css','team-login.css','online-login.css','exam-room.css','shared-view.css']){
  await page.goto('http://motion.test/?sheet='+sheet);
  const button=page.locator('#enabled');
  assert.match(await button.evaluate(n=>getComputedStyle(n).transitionProperty),/scale/);
  const before=await button.evaluate(n=>({left:n.offsetLeft,top:n.offsetTop,width:n.offsetWidth}));
  await button.hover();await page.mouse.down();await page.waitForTimeout(200);
  assert.equal(await button.evaluate(n=>getComputedStyle(n).scale),'0.975');
  assert.deepEqual(await button.evaluate(n=>({left:n.offsetLeft,top:n.offsetTop,width:n.offsetWidth})),before);
  await page.mouse.up();
  assert.equal(await page.locator('#disabled').evaluate(n=>getComputedStyle(n).scale),'none');
  await page.emulateMedia({reducedMotion:'reduce'});
  await button.hover();await page.mouse.down();
  assert.equal(await button.evaluate(n=>getComputedStyle(n).scale),'none');
  assert.equal(await button.evaluate(n=>getComputedStyle(n).transitionDuration),'0s');
  await page.mouse.up();await page.emulateMedia({reducedMotion:'no-preference'});
 }
 await page.evaluate(()=>document.querySelector('dialog').showModal());
 await page.waitForTimeout(200);
 await page.screenshot({path:path.join(out,'buttons-and-dialog.png')});
 console.log('PASS: 5 trang, phản hồi nhấn, không lệch bố cục, disabled và reduced-motion. Ảnh: '+out);
}finally{await browser.close();}
