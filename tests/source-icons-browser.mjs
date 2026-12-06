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
 exam.docs=[
  {id:'src-yt',name:'Video bài học',sourceType:'youtube',sourceUrl:'https://youtu.be/abcdefghijk'},
  {id:'src-pdf',name:'Tài liệu PDF',contentType:'application/pdf'},
  {id:'src-word',name:'Bài học.docx'},
  {id:'src-slides',name:'Trình chiếu.pptx'},
  {id:'src-sheet',name:'Điểm.xlsx'},
  {id:'src-link',name:'Trang tham khảo',sourceUrl:'https://example.test/lesson'},
  {id:'src-note',name:'Ghi chú',notebookNote:true},
 ].map(d=>({...d,kind:'text',text:'Nội dung nguồn thử',pages:[{number:1,text:'Nội dung nguồn thử'}],version:1}));
 const seed=await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({key:'state',value:{exams:[exam],current:exam.id,prefs:[]}})});
 assert.ok(seed.ok,await seed.text());
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();

 for(const type of ['youtube','pdf','word','slides','sheet','link','note'])assert.equal(await page.locator('.notebook-source-list [data-source-type="'+type+'"]').count(),1);
 const iconClip=await page.locator('.notebook-source-list').evaluate(el=>{const r=el.getBoundingClientRect(),last=el.querySelector('.notebook-source-row:last-child').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:last.bottom-r.y};});
 await page.screenshot({path:path.join(root,'outputs/source-icons-light.png'),clip:iconClip});
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');
 await page.screenshot({path:path.join(root,'outputs/source-icons-dark.png'),clip:iconClip});
 const contrast=await page.locator('.notebook-source-name').first().evaluate(el=>{const rgb=c=>c.match(/[0-9.]+/g).slice(0,3).map(Number);const lum=c=>rgb(c).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);const ink=lum(getComputedStyle(el).color),bg=lum(getComputedStyle(document.querySelector('.notebook-sources')).backgroundColor);return (Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05);});assert.ok(contrast>=4.5,'Tên nguồn phải đọc rõ ở chế độ tối');
 const buttonContrast=await page.locator('.notebook-actions button').first().evaluate(el=>{const lum=c=>c.match(/[0-9.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);const style=getComputedStyle(el),a=lum(style.color),b=lum(style.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});assert.ok(buttonContrast>=4.5,'Nút nguồn phải đọc rõ ở chế độ tối');
 // Đổi tên bỏ đuôi tệp, tải lại vẫn nhận diện Word.
 const row=page.locator('.notebook-source-row').filter({hasText:'Bài học.docx'});
 await row.locator('summary').click();
 page.once('dialog',dialog=>dialog.accept('Nội dung đã đổi tên'));
 await row.locator('[data-source-rename]').click();
 await page.waitForFunction(()=>document.querySelector('.saved')?.dataset.saveState==='saved');
 await page.reload();await page.locator('.notebook-source-row').filter({hasText:'Nội dung đã đổi tên'}).waitFor();
 assert.equal(await page.locator('.notebook-source-row').filter({hasText:'Nội dung đã đổi tên'}).locator('[data-source-type="word"]').count(),1);
 await page.route('**/api/notebook/source',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({title:'PDF không có đuôi',url:'https://example.test/download?id=1',resolvedUrl:'https://example.test/binary?id=1',contentType:'application/pdf',sourceType:'web_file',pages:[{number:1,text:'Nội dung nguồn PDF'}]})}));
 await page.getByRole('button',{name:'＋ Thêm nguồn',exact:true}).click();
 await page.locator('#notebook-source-form [name="url"]').fill('https://example.test/download?id=1');
 await page.locator('#notebook-source-form [name="consent"]').check();
 await page.locator('#notebook-source-form [type="submit"]').click();
 const imported=page.locator('.notebook-source-row').filter({hasText:'PDF không có đuôi'});
 await imported.waitFor();assert.equal(await imported.locator('[data-source-type="pdf"]').count(),1);
 await page.locator('#dialog .modal-head [data-action="close"]').click();
 await page.waitForFunction(()=>document.querySelector('.saved')?.dataset.saveState==='saved');
 await page.reload();await page.locator('.notebook-source-list').waitFor();
 assert.equal(await page.locator('.notebook-source-row').filter({hasText:'PDF không có đuôi'}).locator('[data-source-type="pdf"]').count(),1);
 assert.deepEqual(errors,[]);
 console.log('PASS: biểu tượng các loại nguồn, sáng/tối, đổi tên và tải lại.');
}finally{await browser?.close();server.kill();}
