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
 exam.matrix=[{topic:'Chủ đề cũ',type:'mcq',targets:[2,0,0,0]}];exam.matrixConfirmed=false;
 exam.docs=[{id:'review-doc',name:'Nguồn kiểm tra',kind:'text',text:'Nguồn kiểm tra đủ dài để đối chiếu.',pages:[{number:1,text:'Nguồn kiểm tra đủ dài để đối chiếu.'}],version:1}];
 q.source={docId:'review-doc',page:1,location:'Trang 1'};
 const other=sample('Toán');other.id='review-other';other.questions=other.questions.slice(0,1);other.questions[0].id='review-other-question';
 const seed=await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({key:'state',value:{exams:[exam,other],current:exam.id,prefs:[]}})});
 assert.ok(seed.ok,await seed.text());
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();

 const action=async(name,id)=>{await page.evaluate(({name,id})=>{const b=document.createElement('button');b.dataset.action=name;if(id)b.dataset.id=id;document.body.append(b);b.click();b.remove();},{name,id});};
 await action('matrix');await page.locator('#matrix-form').waitFor();
 await page.locator('#matrix-form .topic').first().fill('');await page.locator('#open-matrix-synthesis').click();assert.equal(await page.locator('#matrix-form').isVisible(),true);
 await page.locator('#matrix-form .topic').first().fill('Chủ đề vừa sửa');
 await page.locator('#matrix-form [data-matrix-target]').first().fill('4');
 await page.locator('#open-matrix-synthesis').click();
 await page.locator('#matrix-start').waitFor();
 const saved=(await(await fetch(base+'/api/kv?key=state')).json()).value.exams.find(e=>e.id===exam.id);
 assert.equal(saved.matrix[0].topic,'Chủ đề vừa sửa');assert.equal(saved.matrix[0].targets[0],4);assert.equal(saved.matrixConfirmed,true);
 assert.equal(await page.locator('.matrix-engine-details').getAttribute('open'),null);
 await page.locator('.matrix-close-x').click();
 console.log('PASS 1.1: Soạn đề đọc/lưu và xác nhận form ma trận đang sửa.');

 const chip=page.locator('.citation-chip').first();await chip.waitFor();
 await chip.hover();
 await page.locator('.citation-popover').waitFor();
 await chip.evaluate(el=>{el.innerHTML='<span>Trang 1</span><span> · Nguồn</span>';el.firstElementChild.dispatchEvent(new PointerEvent('pointerleave',{relatedTarget:el.lastElementChild}));});
 await page.waitForTimeout(230);assert.equal(await page.locator('.citation-popover').isVisible(),true);
 await page.keyboard.press('Escape');
 console.log('PASS 4.3: Popover không đóng khi chuyển giữa các phần tử bên trong chip.');

 const urls=['https://example.test/a.pdf','https://example.test/b.pdf','https://example.test/c.pdf'];
 await page.route('**/api/notebook/discover',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'complete',results:urls.map((url,i)=>({url,title:'Nguồn '+(i+1)}))})}));
 const requests=[];let release=null;
 await page.route('**/api/notebook/source',async route=>{const {url}=route.request().postDataJSON();requests.push(url);if(url===urls[2])await new Promise(resolve=>release=resolve);await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({url,title:'Nguồn '+(urls.indexOf(url)+1),contentType:'application/pdf',pages:[{number:1,text:'Nội dung tài liệu thử'}]})});});
 await page.locator('#source-search-query').fill('nguồn kiểm tra');await page.getByRole('button',{name:'Tìm nguồn',exact:true}).click();
 await page.getByRole('button',{name:'Mở Khám phá nguồn',exact:true}).click();
 await page.locator('[name="discovery"][value="0"]').check();await page.getByRole('button',{name:'Nhập nguồn đã chọn',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-discovery-status]')?.textContent==='Đã nhập 1/1 nguồn.');
 await page.locator('[name="discovery"][value="1"]').check();
 assert.equal(await page.locator('#notebook-explore [type="submit"]').innerText(),'Nhập nguồn đã chọn');
 await page.locator('#notebook-explore [type="submit"]').click();
 await page.waitForFunction(()=>document.querySelector('[name="discovery"][value="1"]')?.disabled);
 assert.deepEqual(requests,urls.slice(0,2));
 await page.locator('#dialog .modal-head [data-action="close"]').click();
 console.log('PASS 3.1: Nhập từng phần không lệch chỉ số; nhãn nút phản ánh lượt chọn mới.');

 await page.locator('[data-import-search]').click();
 for(let i=0;i<100&&!release;i++)await page.waitForTimeout(10);assert.ok(release);
 await action('open-exam',other.id);await page.locator('#q-review-other-question').waitFor();
 await action('open-exam',exam.id);await page.locator('#q-'+q.id).waitFor();
 assert.equal(await page.locator('[data-import-search]').innerText(),'Đang nhập…');
 release();await page.waitForFunction(()=>document.querySelector('.notebook-discovery-actions [role="status"]')?.textContent.includes('Đã nhập 1 nguồn'));
 await page.waitForFunction(()=>document.querySelector('.saved')?.dataset.saveState==='saved');
 const after=(await(await fetch(base+'/api/kv?key=state')).json()).value;
 assert.ok(after.exams.find(e=>e.id===exam.id).docs.some(d=>d.sourceUrl===urls[2]));
 assert.ok(!after.exams.find(e=>e.id===other.id).docs.some(d=>d.sourceUrl===urls[2]));
 console.log('PASS 3.2: Chuyển đề rồi quay lại khi đang tải vẫn cập nhật trạng thái và lưu đúng đề.');

 const kv=await(await fetch(base+'/api/kv?key=state')).json();
 const target=kv.value.exams.find(e=>e.id===exam.id);
 target.questions=[0,1].map(i=>({...q,id:'review-empty-'+i,type:'mcq',stem:'',options:['','','',''],optionDocs:undefined,richDoc:undefined,explanation:'',solutionSteps:[],rubric:[],images:[],tables:[],formulas:[],figure:null,audio:null,rule:null}));
 await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base,'If-Match':String(kv.revision)},body:JSON.stringify({key:'state',value:kv.value})});
 await page.reload();await page.locator('#q-review-empty-1 .stem-editor .tiptap').click();await page.keyboard.press('Control+Home');await page.keyboard.press('Backspace');
 await page.waitForFunction(()=>document.querySelectorAll('.paper .question').length===1);
 console.log('PASS 4.1: Backspace xử lý câu MCQ trống qua nhánh riêng, không cần gộp phương án.');
 assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill();}
