import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample,approveQuestion} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-toolbar-'));
const port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 let ready=false;
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.ok(ready,'Máy chủ thử nghiệm khởi động thành công');
 const exam=sample('Toán');approveQuestion(exam.questions[1]);
 await fetch(base+'/api/kv',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({key:'state',value:{exams:[exam],current:exam.id,prefs:[]}})});
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 if(!await page.locator('.q-actions').count())await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  const question=page.locator('.question').nth(1);await question.hover();
  const toolbar=question.locator('.q-actions');await toolbar.waitFor({state:'visible'});
  const positions=await toolbar.locator('button').evaluateAll(buttons=>buttons.map(button=>{
   const rect=button.getBoundingClientRect(),svg=button.querySelector('svg'),icon=svg?.getBoundingClientRect();
   return {cy:rect.y+rect.height/2,dy:icon?Math.abs(icon.y+icon.height/2-rect.y-rect.height/2):0};
  }));
  assert.ok(positions.length>=8);
  assert.ok(Math.max(...positions.map(p=>p.cy))-Math.min(...positions.map(p=>p.cy))<=1,'Các nút cùng tâm theo chiều dọc');
  assert.ok(positions.every(p=>p.dy<=1),'SVG căn giữa trong nút');
  assert.equal(await page.title(),'ExaMaker');
  await question.screenshot({path:path.join(data,theme+'-question.png')});
 }
 assert.deepEqual(errors,[]);
 console.log('PASS title ExaMaker và icon câu hỏi căn giữa ở sáng/tối. '+data);
}finally{await browser?.close();server.kill();}
