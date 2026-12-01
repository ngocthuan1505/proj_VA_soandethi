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
 await page.evaluate(async()=>{const record=await(await fetch('/api/kv?key=state')).json(),state=record.value,e=state.exams[0],q=e.questions[0];e.questions=Array.from({length:8},(_,i)=>({...q,id:crypto.randomUUID(),type:'truefalse',rule:null,source:null,stem:'Câu dài '+(i+1)+'. '+('Nội dung bài toán cần đọc kỹ. '.repeat(9)),options:Array.from({length:4},(_,j)=>'Nhận định '+(j+1)+': '+('Nội dung nhận định cần đối chiếu và tính toán. '.repeat(8))),richDoc:null,optionDocs:[],explanation:''}));await fetch('/api/kv',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});});
 await page.reload();await page.locator('.paper').waitFor();await page.waitForTimeout(1200);
 assert.equal(await page.locator('.question').count(),8);assert.equal(await page.locator('.option').count(),32);assert.ok(await page.locator('.question-continuation').count()>0);
 assert.equal(await page.locator('.oversize-page').count(),0);
 const pages=await page.locator('.document-page').count();const gaps=await page.locator('.page-content').evaluateAll(nodes=>nodes.slice(0,-1).map(n=>n.getBoundingClientRect().bottom-n.lastElementChild.getBoundingClientRect().bottom));assert.ok(gaps.every(gap=>gap<400),JSON.stringify(gaps));
 await page.locator('.question-continuation .option .tiptap').first().fill('Đã sửa nhận định tiếp trang');await page.waitForTimeout(800);await page.reload();await page.locator('.paper').waitFor();assert.ok((await page.locator('.paper').innerText()).includes('Đã sửa nhận định tiếp trang'));
 assert.deepEqual(errors,[]);console.log('PASS câu dài chia theo phần, không tràn trang, giữ đủ phương án và sửa/lưu; '+pages+' trang');
}finally{await browser?.close();server.kill();}
