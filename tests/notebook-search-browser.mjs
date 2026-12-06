import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-lim-'));
const port=48000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const exam=sample('Toán'),q=exam.questions[0];exam.questions=[q];q.rule=null;
 q.stem='Tìm tiệm cận ngang của đồ thị hàm số $y=\\frac{2x-1}{x+3}$.';
 q.type='truefalse';q.truthValues=[true,true,false,false];
 q.options=['a) Hàm số có tiệm cận ngang $y=2$.','b) Hàm số xác định khi $x\\ne-3$.','Giới hạn bằng $0$.','d) Đồ thị không có tiệm cận.'];delete q.optionDocs;
 q.explanation='Đường tiệm cận ngang là $y=2$.';
 q.solutionSteps=[
  'Xác định điều kiện và phương pháp: Hàm số xác định khi $x\\ne-3$. Xét giới hạn tại hai phía vô cực để tìm tiệm cận ngang.',
  'Tính giới hạn khi $x\\to+\\infty$: Chia cả tử thức và mẫu thức cho $x$, ta được $\\lim_{x\\to+\\infty}\\frac{2x-1}{x+3}=\\lim_{x\\to+\\infty}\\frac{2-\\frac{1}{x}}{1+\\frac{3}{x}}=2$.',
  'Tính giới hạn khi $x\\to-\\infty$: Tương tự, $\\lim_{x\\to-\\infty}\\frac{2x-1}{x+3}=2$.',
  'Đối chiếu và kết luận: Cả hai giới hạn đều bằng $2$, nên đồ thị có đường tiệm cận ngang $y=2$.'
 ];delete q.solutionStepsDoc;delete q.explanationDoc;
 const seed=await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({key:'state',value:{exams:[exam],current:exam.id,prefs:[]}})});
 assert.ok(seed.ok,await seed.text());
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.route('**/api/notebook/discover',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'complete',summary:'Nguồn Toán lớp 11',results:[{title:'Sách toán 11',url:'https://example.com/book.pdf',snippet:'Tài liệu toán học '.repeat(30)}]})}));
 let importAttempts=0;
 await page.route('**/api/notebook/source',route=>++importAttempts===1?route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:'Nguồn web trả HTTP 404.'})}):route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({title:'Sách toán 11',url:'https://example.com/book.pdf',sourceType:'web_file',pages:[{number:1,text:'Nội dung học liệu toán 11'}]})}));
 await page.locator('#source-search-query').fill('sách giáo khoa toán 11 pdf');

 await page.getByRole('button',{name:'Tìm nguồn',exact:true}).click();
 await page.getByRole('button',{name:'Mở Khám phá nguồn',exact:true}).click();
 assert.equal(await page.locator('.notebook-explore-row [data-source-type="pdf"]').count(),1);
 assert.ok((await page.locator('.notebook-explore-row small').textContent()).length<=160);
 assert.equal(await page.locator('.notebook-explore-row a').evaluate(el=>getComputedStyle(el).fontSize),'16px');
 await page.locator('[name="discovery"]').check();
 await page.locator('.notebook-result-text>a').click();
 await page.locator('.source-pdf-frame').waitFor();
 assert.equal(await page.locator('.source-pdf-frame').getAttribute('src'),'https://example.com/book.pdf');
 await page.locator('[data-pdf-back]').click();
 assert.equal(await page.locator('[name="discovery"]:checked').count(),1);
 assert.equal(await page.locator('[data-discovery-status]').textContent(),'Đã chọn 1 nguồn');
 assert.equal(await page.getByRole('button',{name:'Nhập nguồn đã chọn',exact:true}).isEnabled(),true);
 await page.locator('[data-discovery-all]').check();
 await page.getByRole('button',{name:'Nhập nguồn đã chọn',exact:true}).click();
 await page.locator('.source-import-error').waitFor();
 assert.match(await page.locator('.source-import-error').textContent(),/404/);
 assert.equal(await page.locator('#notebook-explore .alert').count(),0);
 await page.getByRole('button',{name:'Thử nhập lại nguồn đã chọn',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-discovery-status]')?.textContent==='Đã nhập 1/1 nguồn.');
 assert.ok(await page.locator('.notebook-source-name').filter({hasText:'Sách toán 11'}).count());
 await page.locator('#dialog .modal-head [data-action="close"]').click();
 const sourceRow=page.locator('.notebook-source-row').filter({hasText:'Sách toán 11'});
 await sourceRow.locator('summary').click();
 await sourceRow.locator('[data-source-delete]').click();
 await page.locator('[data-source-delete-cancel]').click();
 assert.equal(await sourceRow.count(),1);
 if(await sourceRow.locator('details').getAttribute('open')===null)await sourceRow.locator('summary').click();
 await sourceRow.locator('[data-source-delete]').click();
 await page.locator('[data-source-delete-confirm]').click();
 await page.waitForFunction(()=>![...document.querySelectorAll('.notebook-source-name')].some(n=>n.textContent==='Sách toán 11'));
 assert.equal(await sourceRow.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: tìm nguồn, khám phá, chọn và nhập tài liệu bằng fixture.');
}finally{await browser?.close();server.kill();}
