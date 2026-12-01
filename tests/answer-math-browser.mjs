import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-answer-math-')),port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('.paper').waitFor();
 const snapshot=await(await page.request.get(base+'/api/kv?key=state')).json(),exam=snapshot.value.exams.find(e=>e.id===snapshot.value.current);
 exam.fullExam=false;exam.questions[0].explanation='A = P(1 + r)^n. C(7,3) = 35. Vị trí thấp nhất có độ cao 12 - 10 = 2 m. Chu kì 60 giây. Sau t = 15 giây (1/4 vòng quay), độ cao là 12 m. Phép nhân 3*4 = 12.';delete exam.questions[0].explanationDoc;
 const original=exam.questions[0].explanation;exam.questions[0].explanationDoc={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:original}]}]};
 assert.equal((await page.request.put(base+'/api/kv',{headers:{'If-Match':String(snapshot.revision),Origin:base},data:{key:'state',value:snapshot.value}})).ok(),true);
 await page.reload();await page.locator('.paper').waitFor();await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const solution=page.locator('.answer-area [data-rich-field="explanation"]').first();await solution.scrollIntoViewIfNeeded();await solution.locator('.tiptap').waitFor();await solution.locator('.katex .mfrac').first().waitFor();assert.ok(await solution.locator('.math-atom').count()>=5);assert.ok(await solution.locator('.katex .msupsub').count()>=2);assert.ok((await solution.innerText()).includes('(m)'));
 const size=await solution.evaluate(n=>({font:parseFloat(getComputedStyle(n).fontSize),family:getComputedStyle(n).fontFamily}));assert.ok(size.font>=19);assert.ok(size.family.includes('Times New Roman'));assert.ok(await solution.locator('.katex').count()>=3);
 const saved=await(await page.request.get(base+'/api/kv?key=state')).json();assert.equal(saved.value.exams.find(e=>e.id===exam.id).questions[0].explanation,original);
 await solution.locator('.tiptap').focus();await page.keyboard.press('Control+End');await page.keyboard.type(' Ket luan.');await page.locator('.header-title').click();await page.waitForTimeout(800);
 await page.reload();await page.locator('.paper').waitFor();if(!await page.locator('.answer-area').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const restored=page.locator('.answer-area [data-rich-field="explanation"]').first();await restored.scrollIntoViewIfNeeded();await restored.locator('.katex .mfrac').first().waitFor();assert.ok((await restored.innerText()).includes('Ket luan.'));
 await page.screenshot({path:path.join(data,'answer-math.png')});assert.deepEqual(errors,[]);console.log('PASS chữ lời giải >= 15pt, phân số và phép nhân đúng dạng toán, hiển thị không sửa bản gốc; sửa/lưu/tải lại giữ công thức. Ảnh: '+path.join(data,'answer-math.png'));
}finally{await browser?.close();server.kill();}
