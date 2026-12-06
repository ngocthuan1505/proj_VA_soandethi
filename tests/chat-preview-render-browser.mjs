import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-chat-preview-'));
const port=48000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.evaluate(async()=>{
  const {confirmSuggestedActionModalHTML}=await import('/workbench.js');
  const {renderThoughtsHTML}=await import('/matrix-synthesis.js');
  const options=[String.raw`$\text{ReLU}(x)=\max(0,x)$`,String.raw`$\frac{1}{1+e^{-x}}$`,String.raw`$(0,+\infty)$`,'<img src=x onerror="alert(1)">'];
  const html=confirmSuggestedActionModalHTML({kind:'propose_questions',questions:[{type:'mcq',stem:'Chọn công thức đúng:',options,answer:0}]},{questions:[]});
  const dialog=document.querySelector('#dialog');
  dialog.innerHTML='<div class="modal-body">'+renderThoughtsHTML([{title:'Đọc ngữ cảnh đề & tài liệu',detail:'Đang xét vùng đang chọn'},{kind:'tool',title:'Điều phối qua AGY CLI',detail:'Đang tổng hợp nội dung trả lời'}],{open:true})+html+'</div>';
  dialog.showModal();
 });
 assert.equal(await page.locator('.ai-thought-item svg,.ai-thought-item img').count(),0);
 assert.equal(await page.locator('.chat-preview-option').count(),4);
 assert.equal(await page.locator('.chat-preview-option .katex').count(),3);
 assert.equal(await page.locator('.chat-preview-option img,.chat-preview-option script,.katex-error').count(),0);
 assert.ok((await page.locator('.chat-preview-option').last().innerText()).includes('<img'));
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});
   const over=await page.locator('.chat-preview-options').evaluate(n=>n.scrollWidth>n.clientWidth+1);
   assert.equal(over,false);
   await page.screenshot({path:path.join(data,`preview-${theme}-${width}.png`)});
  }
 }
 console.log('PASS tiến trình không hình lớn; 3 phương án LaTeX render, HTML lạ được escape; sáng/tối desktop/mobile. '+data);
}finally{await browser?.close();server.kill();}
