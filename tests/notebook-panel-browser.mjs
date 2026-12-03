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
 await page.getByRole('button',{name:'＋ Tạo ghi chú',exact:true}).click();
 await page.locator('.notebook-note-body .tiptap').fill('Nội dung nguồn ghi chú thử nghiệm');
 const editor=page.locator('.notebook-note-body .tiptap');
 await editor.press('Control+a');await page.locator('.notebook-note').getByRole('button',{name:'In đậm',exact:true}).click();
 assert.equal(await editor.locator('strong').count(),1);
 await editor.press('ArrowRight');await editor.press('Enter');
 await page.locator('.notebook-note').getByRole('button',{name:'Khối code',exact:true}).click();await editor.pressSequentially('const value = 42;');
 assert.equal(await editor.locator('pre').count(),1);assert.ok(await editor.locator('.note-code-keyword').count());
 await page.locator('.notebook-note').getByRole('button',{name:'Hoàn tác',exact:true}).click();await page.locator('.notebook-note').getByRole('button',{name:'Làm lại',exact:true}).click();
 await page.locator('.notebook-note-title').fill('Ghi chú kiểm tra');
 assert.equal(await page.locator('[data-note-saving]').innerText(),'Saving…');
 await page.waitForFunction(()=>document.querySelector('[data-note-saving]')?.textContent==='Saving ✓');
 const geometry=await page.locator('.notebook-note').evaluate(n=>({top:n.getBoundingClientRect().top,toolbar:document.querySelector('.workspace').getBoundingClientRect().top}));assert.ok(geometry.top>geometry.toolbar);
 const fit=await page.evaluate(()=>({paper:document.querySelector('.paper').getBoundingClientRect().right,note:document.querySelector('.notebook-note').getBoundingClientRect().left}));assert.ok(fit.paper<=fit.note,JSON.stringify(fit));
 await page.locator('.notebook-note [data-note-style]').click();await page.locator('.app-select-menu').waitFor();assert.ok(await page.locator('.app-select-menu button').count()>=7);await page.locator('.app-select-menu button').filter({hasText:'Tiêu đề 2'}).click();assert.equal(await editor.locator('h2').count(),1);
 await page.screenshot({path:path.join(data,'note-paper-fit.png')});

 await page.getByRole('button',{name:'Đóng ghi chú',exact:true}).click();
 await page.locator('[data-note-source]').last().check();
 await page.reload();await page.locator('.paper').waitFor();
 assert.ok(await page.locator('[data-note-source]').last().isChecked());
 await page.locator('[data-note-open]').last().click();
 assert.ok((await page.locator('.notebook-note-body .tiptap').innerText()).includes('Nội dung nguồn ghi chú thử nghiệm'));assert.equal(await page.locator('.notebook-note-body .tiptap strong').count(),1);assert.equal(await page.locator('.notebook-note-body .tiptap h2').count(),1);
 assert.equal(await page.locator('.notebook-note-title').inputValue(),'Ghi chú kiểm tra');
 assert.equal(await page.locator('.chat-compose [data-action="import-doc"]').count(),0);
 await page.getByRole('button',{name:'Đóng ghi chú',exact:true}).click();
 await page.locator('[data-note-all]').check();assert.ok(await page.locator('[data-note-all]').isChecked());
 await page.getByRole('button',{name:'＋ Tạo ghi chú',exact:true}).click();
 await page.getByRole('button',{name:'Đóng ghi chú',exact:true}).click();
 assert.ok(!await page.locator('[data-note-all]').isChecked());
 await page.locator('[data-note-open]').filter({hasText:'Ghi chú mới'}).locator('..').locator('[data-note-source]').check();
 assert.ok(await page.locator('[data-note-all]').isChecked());
 await page.locator('.notebook-sort summary').click();await page.locator('[data-note-sort=title]').click();assert.equal(await page.locator('[data-note-sort=title]').getAttribute('aria-pressed'),'true');
 const docRow=page.locator('.notebook-source-row').filter({has:page.locator('[data-action="source"]')}).first();
 await docRow.locator('summary').click();await page.locator('.sidebar-title').click();assert.equal(await docRow.locator('details').getAttribute('open'),null);await docRow.locator('summary').click();
 page.once('dialog',d=>d.accept('Tài liệu có tiêu đề rất dài để kiểm tra hiển thị đầy đủ ở thanh nguồn bên trái'));
 await docRow.locator('[data-source-rename]').click();
 assert.ok(await page.locator('.notebook-source-name').filter({hasText:'Tài liệu có tiêu đề rất dài'}).count());
 const empty=page.locator('.notebook-source-row').filter({has:page.locator('[data-note-open]').filter({hasText:'Ghi chú mới'})}).first();
 await empty.locator('summary').click();await empty.locator('[data-source-delete]').click();await page.locator('[data-source-delete-confirm]').click();
 assert.equal(await page.locator('[data-note-source]:disabled').count(),0);
 const note=page.locator('.notebook-source-row').filter({has:page.locator('[data-note-open]')}).first();await note.locator('summary').click();
 assert.equal(await note.locator('[data-source-delete] svg').count(),1);
 await note.locator('[data-source-export]').click();
 assert.ok(await page.locator('.notebook-source-name').filter({hasText:'Ghi chú kiểm tra · Tài liệu'}).count());
 assert.ok(await page.locator('[data-note-open]').count());

 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  const layout=await page.locator('.notebook-sources').evaluate(n=>({display:getComputedStyle(n.querySelector('.notebook-actions')).display,row:getComputedStyle(n.querySelector('.notebook-source-row')).display,overflow:n.scrollWidth>n.clientWidth+1,padding:parseFloat(getComputedStyle(n).paddingLeft)}));
  assert.equal(layout.display,'grid');assert.equal(layout.row,'flex');assert.equal(layout.overflow,false);assert.ok(layout.padding>=12);
 }
 await page.screenshot({path:path.join(data,'notebook-layout.png')});
 console.log('Ảnh kiểm tra: '+path.join(data,'notebook-layout.png'));
 assert.deepEqual(errors,[]);
 console.log('PASS: tạo/sửa/lưu ghi chú, chọn nguồn, tải lại giữ nội dung; chat gọn.');
}finally{await browser?.close();server.kill();}
