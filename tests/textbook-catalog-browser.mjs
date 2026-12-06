import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-textbook-catalog-'));
const port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 let ready=false;
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.ok(ready);
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],downloads=[];
 page.on('pageerror',error=>errors.push(error.message));
 const specs=[['toan-11','Toán 11','Khoa học và toán học','Lớp 11'],['toan-10','Toán 10','Khoa học và toán học','Lớp 10'],['hoa-11','Hóa học 11','Khoa học và toán học','Lớp 11'],['ly-12','Vật lí 12','Khoa học và toán học','Lớp 12'],['su-11','Lịch sử 11','Nghệ thuật và nhân văn','Lớp 11'],['van-10','Ngữ văn 10','Nghệ thuật và nhân văn','Lớp 10']];
 const books=specs.map(([id,title,category,level],i)=>({id,title:'Kiểm thử '+title,authors:['Nhóm kiểm thử'],year:2026,publisher:'Danh mục fixture',category,level,country:'Việt Nam',description:'Mô tả sách dùng cho kiểm thử giao diện.',fileUrl:`/assets/textbooks/fixture-${id}.txt`,coverUrl:`/assets/textbooks/fixture-${id}.svg`}));
 await page.route('**/assets/textbook-catalog.json',route=>route.fulfill({json:{books}}));
 await page.route('**/assets/textbooks/*.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 240"><rect width="160" height="240" fill="#225b78"/><rect x="12" y="12" width="136" height="216" fill="none" stroke="#ffffff88"/><text x="80" y="100" text-anchor="middle" fill="white" font-size="16">SÁCH KIỂM THỬ</text></svg>'}));
 await page.route('**/assets/textbooks/*.txt',route=>{downloads.push(new URL(route.request().url()).pathname);return route.fulfill({contentType:'text/plain; charset=utf-8',body:'Tài liệu sách giả lập để kiểm tra nhập nguồn, không phải nội dung sách thật.'});});
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.locator('.notebook-actions [data-action="import-notebook-source"]').click();
 assert.equal(await page.locator('.source-web-icons .source-video-icon').count(),1);
 await page.locator('[data-source-picker="book"]').click();
 await page.locator('.textbook-card').first().waitFor();
 assert.equal(await page.locator('.textbook-card').count(),6);
 assert.equal(await page.locator('[data-textbook-add]').isDisabled(),true);
 assert.equal(downloads.length,0,'Không tải toàn bộ sách khi chỉ mở thư viện');
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  if(theme==='dark')await page.waitForFunction(()=>{
   const selectors=['.textbook-category-head button','.textbook-book-details summary'];
   return selectors.every(selector=>getComputedStyle(document.querySelector(selector)).color==='rgb(230, 237, 247)');
  },null,{timeout:2000});
  await page.screenshot({path:path.join(data,'catalog-'+theme+'.png')});
 }
 await page.locator('[data-textbook-select="toan-11"]').click();
 assert.ok((await page.locator('[data-textbook-count]').innerText()).includes('1 sách'));
 await page.locator('.textbook-search input').fill('toan');
 assert.equal(await page.locator('.textbook-card').count(),2);
 await page.locator('[data-textbook-filter="level"]').selectOption('Lớp 11');
 assert.equal(await page.locator('.textbook-card').count(),1);
 assert.equal(await page.locator('[data-textbook-select="toan-11"]').getAttribute('aria-pressed'),'true');
 await page.locator('.textbook-book-details summary').first().click();
 assert.ok((await page.locator('.textbook-book-details[open]').innerText()).includes('Mô tả sách'));
 await page.locator('.textbook-search input').fill('');
 await page.locator('[data-textbook-filter="level"]').selectOption('');
 await page.locator('[data-textbook-all="Nghệ thuật và nhân văn"]').click();
 assert.equal(await page.locator('.textbook-card').count(),2);
 await page.locator('[data-textbook-select="su-11"]').click();
 assert.ok((await page.locator('[data-textbook-count]').innerText()).includes('2 sách'));
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.locator('[data-textbook-add]').isVisible(),true);
 assert.equal(await page.locator('.textbook-picker').evaluate(n=>n.scrollWidth>n.clientWidth+1),false);
 await page.screenshot({path:path.join(data,'catalog-mobile.png')});
 await page.setViewportSize({width:1440,height:1000});
 await page.locator('[data-textbook-add]').click();
 await page.waitForFunction(async()=>{
  const state=(await(await fetch('/api/kv?key=state')).json()).value;
  const exam=state.exams.find(e=>e.id===state.current);
  return ['fixture-toan-11.txt','fixture-su-11.txt'].every(name=>exam.docs.some(d=>d.name===name));
 });
 assert.equal(downloads.length,2,'Chỉ tải hai sách được chọn');
 assert.deepEqual(errors,[]);
 console.log('PASS thư viện sách: bìa, tìm/lọc, chọn nhiều, chi tiết, xem tất cả, mobile và nhập đúng 2 nguồn. '+data);
}finally{await browser?.close();server.kill();}
