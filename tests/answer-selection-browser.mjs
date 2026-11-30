import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {dependency,chromePath} from '../runtime.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-answer-selection-')),port=49000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1700,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('.paper').waitFor();await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const firstQ=await page.locator('.question').first().getAttribute('data-q'),card=page.locator(`.paper [data-q="${firstQ}"]`),answer=card.locator('[data-q-field="answer"]').first(),buttons=card.locator('.option-answer-btn');
 const correct=Number(await answer.inputValue()),wrong=(correct+1)%4;await buttons.nth(wrong).click();assert.equal(await answer.inputValue(),String(wrong));assert.equal(await buttons.nth(wrong).getAttribute('aria-pressed'),'true');assert.equal(await card.locator('.option-answer-btn.is-correct').count(),1);await card.locator('[data-answer-notice]').getByText('Bất đồng:',{exact:false}).waitFor();
 await page.waitForTimeout(500);await page.reload();await page.locator('.paper').waitFor();if(!await page.locator('.answer-area').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();await page.locator('.answer-area').first().waitFor();assert.equal(await answer.inputValue(),String(wrong));assert.equal(await buttons.nth(wrong).getAttribute('aria-pressed'),'true');
 await answer.selectOption(String(correct));assert.equal(await buttons.nth(correct).getAttribute('aria-pressed'),'true');assert.equal(await buttons.nth(wrong).getAttribute('aria-pressed'),'false');assert.ok((await card.locator('[data-answer-notice]').innerText()).includes('cần rà soát'));
 assert.equal(await buttons.nth(correct).evaluate(el=>el.classList.contains('is-answer-changed')),false);
 await buttons.nth(wrong).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-q] .option-answer-btn.is-answer-changed')).backgroundColor==='rgb(250, 204, 21)');
 assert.equal(await answer.evaluate(el=>el.classList.contains('is-answer-changed')),true);
 assert.equal(await buttons.nth(wrong).evaluate(el=>getComputedStyle(el.closest('.option')).backgroundColor),'rgb(254, 243, 199)');
 await card.locator('.q-approve-btn').click();
 assert.equal(await card.locator('.q-approve-btn').getAttribute('aria-pressed'),'true');
 assert.equal(await buttons.nth(wrong).evaluate(el=>getComputedStyle(el.closest('.option')).backgroundColor),'rgb(240, 253, 244)');
 assert.equal(await answer.evaluate(el=>el.classList.contains('is-answer-changed')),false);
 await page.waitForTimeout(500);await page.reload();await page.locator('.paper').waitFor();if(!await page.locator('.answer-area').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 assert.equal(await buttons.nth(wrong).evaluate(el=>el.classList.contains('is-answer-changed')),false);
 assert.equal(await buttons.nth(wrong).evaluate(el=>getComputedStyle(el.closest('.option')).backgroundColor),'rgb(240, 253, 244)');
 await card.locator('.q-approve-btn').click();
 assert.equal(await buttons.nth(wrong).evaluate(el=>el.classList.contains('is-answer-changed')),true);
 await card.locator('.q-approve-btn').click();
 await answer.selectOption(String(correct));
 assert.equal(await buttons.nth(correct).evaluate(el=>el.classList.contains('is-answer-changed')),false);
 assert.equal(await buttons.nth(correct).evaluate(el=>getComputedStyle(el.closest('.option')).backgroundColor),'rgb(240, 253, 244)');
 assert.equal(await card.locator('.q-approve-btn').getAttribute('aria-pressed'),'false');
 assert.equal(await buttons.nth(wrong).evaluate(el=>el.closest('.option').classList.contains('is-correct-option')),false);
 await page.screenshot({path:path.join(data,'answer-sync.png')});
 for(const menu of ['file','edit','view','insert','tools']){await page.locator(`.menu-button[data-menu="${menu}"]`).click();const items=page.locator('.document-menu .menu-item');assert.ok(await items.count()>3);assert.equal(await items.count(),await items.locator('[data-menu-icon]').count());assert.equal(await items.locator('[data-menu-icon="more"]').count(),0);if(menu==='file')await page.screenshot({path:path.join(data,'file-menu-icons.png')});await page.keyboard.press('Escape');}
 await page.locator('.menu-button[data-menu="file"]').click();
 await page.locator('.document-menu [data-action="studio-layout"]').click();
 await page.locator('#studio-layout-form').waitFor();
 assert.equal(await page.locator('.document-menu').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS nút xanh/ô đáp án đồng bộ hai chiều, chọn sai báo bất đồng, tải lại giữ trạng thái; 5 menu có icon riêng. Ảnh: '+data);
}finally{await browser?.close();server.kill();}
