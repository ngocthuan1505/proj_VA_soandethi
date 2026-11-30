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
 for(const count of [40,50]){
 await page.evaluate(async count=>{const record=await(await fetch('/api/kv?key=state')).json(),state=record.value,e=state.exams[0],q=e.questions[0];e.questions=Array.from({length:count},(_,i)=>({...q,id:crypto.randomUUID(),v:1,topic:'Đề chuẩn',level:0,points:10/count}));e.matrix=[{topic:'Đề chuẩn',type:'mcq',targets:[count,0,0,0],points:10/count}];await fetch('/api/kv',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});},count);
 await page.reload();await page.locator('.paper').waitFor();await page.locator('.menu-button[data-menu="view"]').click();await page.locator('.document-menu [data-action="matrix"]').click();await page.locator('#matrix-form').waitFor();
 assert.equal(await page.locator('#matrix-form button[type="submit"]').isDisabled(),false);
 await page.locator('#matrix-form button[type="submit"]').click();await page.locator('#matrix-form').waitFor({state:'hidden'});
 }
 assert.deepEqual(errors,[]);console.log('PASS lưu ma trận 40/50 câu trên trình duyệt');
}finally{await browser?.close();server.kill();}
