import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {blank} from '../assets/ui/core.js';import {dependency,chromePath} from '../runtime.mjs';import {startQaFixtureServer} from './qa-workspace-server.mjs';
test('Mở SGK lấy trang cache backend, điều hướng đủ số trang và không tạo OCR riêng',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'cached-sgk-'));const {base,stop}=await startQaFixtureServer(dir,{extraEnv:{MACH_TEAM_DATA_DIR:path.join(dir,'team')}});let browser;
 try{browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1600,height:1000}});let ocr=0;
 await page.route('**/api/local-ocr',route=>{ocr++;return route.fulfill({status:500,json:{error:'Không được OCR SGK'}});});
 await page.route('**/api/notebook/textbook/book/pages/*',route=>{const number=Number(route.request().url().split('/').pop());return route.fulfill({json:{libraryReady:true,readComplete:true,readPages:133,totalPages:133,pages:[{number,text:'Trang '+number+' với $x^2 + y^2 = 1$',needsReview:false,needsOCR:false,method:'backend_textbook_library'}]}});});
 const exam=blank('Toán');exam.docs=[{id:'book-doc',name:'SGK kiểm thử',kind:'pdf',textbookId:'book',fullBookIndexed:true,totalPages:133,pages:[{number:2,text:'Mẫu đoạn trích'}]}];
 await page.request.put(base+'/api/kv',{headers:{Origin:base},data:{key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}}});
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();await openWorkspaceNotebook(page);await page.locator('.notebook-source-open').click();await page.locator('.source-reader-content .katex').waitFor();
 assert.equal(await page.locator('#source-page option').count(),133);assert.match(await page.locator('.source-reader-content').textContent(),/Trang 1/);
 await page.locator('#source-page').selectOption('133');await page.waitForFunction(()=>document.querySelector('.source-reader-content')?.textContent.includes('Trang 133'));assert.equal(ocr,0);
 }finally{await browser?.close();await stop();}
});
