import assert from 'node:assert/strict';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-home-demo-'));
const {base, stop} = await startWorkspaceServer(data);
let browser;
try {
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],aiRequests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST'&&/\/api\/(ai|assistant|exams)/.test(r.url()))aiRequests.push(r.url());});
 await page.goto(base+'/#home');
 await page.locator('[data-home-demo]').waitFor();
 await page.locator('[data-home-demo]').scrollIntoViewIfNeeded();
 assert.equal(await page.locator('.home-demo-label,.home-demo-composer,.home-proactive-strip').count(),0);
 await page.waitForFunction(()=>document.querySelector('[data-demo-input-text]').textContent.length>8);
 assert.equal(await page.locator('#home-prompt-input').inputValue(),'');
 await page.waitForFunction(()=>document.querySelector('[data-home-demo]').dataset.demoPhase==='complete');
 assert.equal(await page.locator('.home-demo-question.is-revealed').count(),2);
 assert.equal(await page.locator('.home-demo-question .katex-error').count(),0);
 const paper=await page.locator('.home-demo-paper').boundingBox(),form=await page.locator('#home-prompt-form').boundingBox();
 assert(form.y<paper.y+paper.height&&form.x>paper.x);
 await page.screenshot({path:path.join(data,'home-preview.png'),fullPage:true});
 console.log('Ảnh Trang chủ: '+path.join(data,'home-preview.png'));
 await page.waitForFunction(()=>Number(document.querySelector('[data-home-demo]').dataset.demoCycle)>=1,{},{timeout:20000});
 await page.locator('#home-prompt-input').fill('Đề của tôi, giữ nguyên nội dung này.');
 assert.equal(await page.locator('[data-home-demo]').getAttribute('data-demo-phase'),'paused');
 await page.waitForTimeout(1500);
 assert.equal(await page.locator('#home-prompt-input').inputValue(),'Đề của tôi, giữ nguyên nội dung này.');
 assert.deepEqual(aiRequests,[]);
 assert.equal(await page.locator('.header-actions [data-action="account"]').count(),1);
 assert.equal(await page.locator('.header-actions [data-action="share"]').count(),0);
 if (process.env.QA_DESKTOP_ONLY !== '1') {
  const small=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await small.goto(base+'/#home');await small.locator('[data-home-demo][data-demo-phase="static"]').waitFor();
  assert(await small.locator('#home-prompt-input').isVisible());
  const fits=await small.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);assert.equal(fits,true);
  await small.locator('#home-prompt-input').fill('Nội dung thật');assert.equal(await small.locator('#home-prompt-input').inputValue(),'Nội dung thật');
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: gõ tại ô nhập, hiện câu hỏi, lặp tự động, bố cục chồng giấy, dừng khi nhập thật, không gọi AI.');

 assert.equal(await page.locator('[data-kpi-card="rooms"]:visible').count(),0);
 assert.equal((await page.request.get(base + '/api/rooms')).status(),410);
 console.log('PASS trang chủ đã gỡ phòng thi, liên kết API cũ trả 410.');
} finally {
  try { await browser?.close(); } finally { stop(); }
}
