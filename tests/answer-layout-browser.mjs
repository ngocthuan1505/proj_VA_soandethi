import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'mach-teaching-'));
const port=44000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(15000);await page.goto(base);await page.locator('.paper').waitFor();
 await page.evaluate(async()=>{const response=await fetch('/api/kv?key=state'),record=await response.json(),state=record.value,q=state.exams[0].questions[0];q.type='truefalse';q.options=['Nhận định 1','Nhận định 2','Nhận định 3','Nhận định 4'];q.stem='Cho hàm số f(x) = -2x^2 + 5x - 7.';q.explanation='a) Đúng, hệ số -2. b) Đúng, hệ số 5. c) Sai. d) Sai.';q.truthValues=[true,true,false,false];delete q.richDoc;delete q.explanationDoc;await fetch('/api/kv',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});});
 await page.reload();await page.locator('.paper').waitFor();await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 const card=page.locator('.question').first();assert.ok((await card.locator('.answer-area>.row').innerText()).includes('a.'));assert.equal(await card.locator('.stem-editor .math-atom').count()>0,true);
 const text=await card.locator('.answer-area').innerText();assert.ok(text.includes('b.'));await card.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(data,'truefalse-answer.png')});assert.deepEqual(errors,[]);console.log('PASS chỉ mục và đa thức trên giấy; ảnh '+data);
}finally{await browser?.close();server.kill();}
