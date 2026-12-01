import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'mach-home-demo-'));
const port=45000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],aiRequests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST'&&/\/api\/(ai|assistant|exams)/.test(r.url()))aiRequests.push(r.url());});
 await page.goto(base+'/#home');
 await page.locator('[data-home-demo]').waitFor();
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
 const small=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
 await small.goto(base+'/#home');await small.locator('[data-home-demo][data-demo-phase="static"]').waitFor();
 assert(await small.locator('#home-prompt-input').isVisible());
 const fits=await small.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);assert.equal(fits,true);
 await small.locator('#home-prompt-input').fill('Nội dung thật');assert.equal(await small.locator('#home-prompt-input').inputValue(),'Nội dung thật');
 assert.deepEqual(errors,[]);
 console.log('PASS: gõ tại ô nhập, hiện câu hỏi, lặp tự động, bố cục chồng giấy, dừng khi nhập thật, màn hình nhỏ và giảm chuyển động; không gọi AI.');

 const stateResponse = await page.request.get(base + '/api/kv?key=state');
 assert(stateResponse.ok());
 const {value: {current}} = await stateResponse.json();
 const rooms = [
   {id: 'room-closed', examId: 'other-exam-closed', roomCode: 'CLOSED', title: 'Phòng đã đóng', status: 'closed'},
   {id: 'room-open', examId: 'other-exam-open', roomCode: 'OPEN01', title: 'Phòng đang mở', status: 'open'},
 ].map(room => ({...room, mode: 'exam', joinPath: `/exam-room.html?code=${room.roomCode}`}));
 assert(current && rooms.every(room => room.examId !== current));

 await page.route('**/api/rooms', route => route.fulfill({json: {rooms}}));
 const qrRequests = [];
 await page.route(/\/api\/rooms\/[^/]+\/qr\.svg\?/, async route => {
   qrRequests.push(new URL(route.request().url()).pathname);
   await delay(4000);
   await route.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>'});
 });

 await page.locator('[data-kpi-card="rooms"]').click();
 const shell = page.locator('#dialog[open] #exam-rooms-shell');
 const qrImage = shell.locator('#er-qr-box img');
 await qrImage.waitFor({timeout: 12000});
 assert.equal(await shell.locator('.er-room-pill.is-active').getAttribute('data-room-id'), 'room-open');
 assert.equal(await qrImage.getAttribute('alt'), 'Mã QR phòng OPEN01');
 assert.deepEqual(qrRequests, ['/api/rooms/room-open/qr.svg']);
 assert.deepEqual(errors, []);
 console.log('PASS: bấm một lần KPI Phòng thi mở đúng phòng đang mở dù đề hiện tại chưa có phòng và QR trễ 4 giây.');
}finally{await browser?.close();server.kill();}
