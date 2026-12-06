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
 await page.evaluate(async()=>{const record=await(await fetch('/api/kv?key=state')).json(),state=record.value,e=state.exams[0],q=e.questions[0];e.instructions='Lời dặn có thể xóa. '.repeat(12);e.questions=Array.from({length:3},(_,i)=>({...q,id:crypto.randomUUID(),rule:null,stem:'Câu kiểm thử '+(i+1),options:['Một','Hai','Ba','Bốn'],richDoc:null,optionDocs:[]}));await fetch('/api/kv',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});});
 await page.reload();await page.locator('.paper').waitFor();const first=page.locator('.question').first(),before=(await first.boundingBox()).y;
 await page.locator('.instructions').fill('');await page.locator('.instructions').blur();await page.waitForTimeout(1600);const after=(await first.boundingBox()).y;assert.ok(after<before-25,JSON.stringify({before,after}));
 await page.locator('.stem-editor .tiptap').first().click();await page.keyboard.press('Control+a');assert.equal(await page.locator('.paper.document-selection').count(),1);assert.ok((await page.evaluate(()=>getSelection().toString())).includes('Câu kiểm thử 3'));
 await page.locator('#doc-fontsize').fill('18');await page.locator('#doc-fontsize').dispatchEvent('change');await page.waitForTimeout(700);
 assert.equal(await page.locator('.stem-editor .tiptap span[style*="18pt"]').count(),3);
 await page.reload();await page.locator('.paper').waitFor();assert.equal(await page.locator('.stem-editor .tiptap span[style*="18pt"]').count(),3);assert.equal(await page.locator('.instructions').inputValue(),'');
 assert.deepEqual(errors,[]);console.log('PASS xóa lời dặn dồn câu lên, Ctrl+A toàn đề, đổi font chung và tải lại');
}finally{await browser?.close();server.kill();}
