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
  const record=await(await fetch('/api/kv?key=state')).json(),state=record.value,e=state.exams.find(e=>e.id===state.current),q=e.questions[0];
  e.questions=Array.from({length:35},(_,i)=>({...structuredClone(q),id:crypto.randomUUID(),rule:null,stem:'Câu kiểm thử '+(i+1)+' giải phương trình $x^2=4$.',options:['Phương án $x=2$','Phương án $x=-2$','Cả hai nghiệm','Không có nghiệm'],explanation:'Giải phương trình bằng cách phân tích thành nhân tử.',richDoc:null,optionDocs:[],explanationDoc:null}));
  const response=await fetch('/api/kv',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});
  if(!response.ok)throw Error(await response.text());
 });
 await page.reload();await page.locator('.stem-editor .tiptap').first().waitFor();
 const menuTimes=await page.evaluate(async()=>{const button=document.querySelector('.menu-button[data-menu="file"]'),times=[];for(let i=0;i<5;i++){const start=performance.now();button.click();await new Promise(requestAnimationFrame);if(!document.querySelector('.document-menu'))throw Error('Menu did not open by the next frame');times.push(Math.round(performance.now()-start));document.querySelector('.document-menu')?.remove();}return times;});
 console.log('MENU_PERF '+JSON.stringify(menuTimes));
 await page.locator('.stem-editor .tiptap').first().click();
 const result=await page.evaluate(()=>{
  const count=()=>document.querySelectorAll('[data-editor-mounted="true"]').length;
  const before=count(),start=performance.now();
  document.querySelector('.stem-editor .tiptap').dispatchEvent(new KeyboardEvent('keydown',{key:'a',ctrlKey:true,bubbles:true,cancelable:true}));
  const selectMs=performance.now()-start,afterSelect=count();
  const field=document.querySelector('#doc-fontsize');field.value='18';
  const formatStart=performance.now();field.dispatchEvent(new Event('change',{bubbles:true}));
  return {before,afterSelect,afterFormat:count(),selectMs,formatMs:performance.now()-formatStart};
 });
 assert.equal(result.afterSelect,result.before,'Ctrl+A không khởi tạo editor ngoài màn hình');
 assert.equal(result.afterFormat,result.before,'Đổi cỡ chữ không khởi tạo editor ngoài màn hình');
 console.log(JSON.stringify(result));
 let saved;
 for(let i=0;i<100;i++){
  saved=await page.evaluate(async()=>(await(await fetch('/api/kv?key=state',{cache:'no-store'})).json()).value);
  const exam=saved.exams.find(e=>e.id===saved.current);
  if(exam.documentTypography?.fontSize==='18pt'&&exam.questions.at(-1).optionDocs?.[3])break;
  await new Promise(r=>setTimeout(r,100));
 }
 const exam=saved.exams.find(e=>e.id===saved.current);
 assert.equal(exam.documentTypography.fontSize,'18pt');
 const textNodes=doc=>{const out=[];const walk=n=>{if(n.type==='text')out.push(n);for(const child of n.content||[])walk(child);};walk(doc);return out;};
 for(const q of exam.questions){
  for(const doc of [q.richDoc,...q.optionDocs]){
   assert.ok(textNodes(doc).length);
   assert.ok(textNodes(doc).every(n=>n.marks.some(m=>m.type==='textStyle'&&m.attrs.fontSize==='18pt')));
  }
 }
 assert.equal(exam.history.filter(item=>item.label==='Định dạng toàn bộ đề').length,1,'Chỉ tạo một thao tác hoàn tác');
 assert.equal(exam.questions.at(-1).options[0],'Phương án $x=2$');
 await page.reload();await page.locator('.stem-editor .tiptap').first().waitFor();
 assert.equal(await page.locator('.stem-editor .tiptap:has(span[style*="18pt"])').count(),35);
 const hiddenOption=page.locator('[data-rich-id="'+exam.questions.at(-1).id+'"][data-rich-field="option"]').first();
 await hiddenOption.scrollIntoViewIfNeeded();
 await hiddenOption.locator('.tiptap span[style*="18pt"]').first().waitFor();
 assert.ok(await hiddenOption.locator('.math-atom .katex').count());
 await page.locator('[data-action="undo"]').first().click();
 await page.locator('.stem-editor .tiptap').first().waitFor();
 assert.equal(await page.locator('.stem-editor .tiptap:has(span[style*="18pt"])').count(),0);
 await page.locator('[data-action="redo"]').first().click();
 await page.locator('.stem-editor .tiptap span[style*="18pt"]').first().waitFor();
 assert.equal(await page.locator('.stem-editor .tiptap:has(span[style*="18pt"])').count(),35);

 await page.screenshot({path:path.join(data,'formatted.png')});
 console.log('PERF '+data);
}finally{await browser?.close();server.kill();}

