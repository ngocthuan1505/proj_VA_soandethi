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
 await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const statements=page.locator('.question .options');
 assert.equal(await statements.locator('.statement-index').count(),1);
 assert.equal((await statements.innerText()).match(/a\)/g)?.length,1);
 assert.equal((await statements.innerText()).match(/b\)/g)?.length,1);
 assert.ok(!/a\.\s*a\)/.test(await statements.innerText()));
 await page.locator('.answer-area [data-mode="steps"]').click();
 const steps=page.locator('[data-rich-field="solutionSteps"] .tiptap');await steps.waitFor();
 await steps.scrollIntoViewIfNeeded();
 assert.ok(await steps.locator('.op-limits').count()>=3);
 assert.ok(await steps.locator('munder').count()>=3);
 assert.equal(await steps.locator('p').first().evaluate(n=>getComputedStyle(n,'::before').display),'block');
 assert.ok(await steps.locator('p').first().evaluate(n=>parseFloat(getComputedStyle(n).lineHeight)>parseFloat(getComputedStyle(n).fontSize)*1.7));
 assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(data,'limits-layout.png')});
 console.log('PASS: điều kiện nằm dưới lim; nhãn bước tách dòng, lời giải có khoảng cách rõ ràng. '+data);
}finally{await browser?.close();server.kill();}
