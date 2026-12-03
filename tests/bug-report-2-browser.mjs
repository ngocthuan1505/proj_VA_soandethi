import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'report-2-'));
const port=49000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 // Trang cô lập để kiểm editor với dữ liệu cũ, không để normalize của app che lỗi.
 for(const missing of ['undefined','null']){
  await page.goto(base+'/assets/export-render.mjs');
  await page.setContent('<main class="paper-scroll"><div class="paper"><textarea class="rich-field" data-id="fixture" data-rich-field="option" data-rich-index="0" aria-label="Phương án"></textarea><textarea class="rich-field" data-id="fixture" data-rich-field="rubric" data-rich-index="0" aria-label="Bước chấm"></textarea></div></main>');
  await page.evaluate(async missing=>{
   const {sample}=await import('/core.js');
   const editor=await import('/editor.js');
   const exam=sample('Toán'),q=exam.questions[0];q.id='fixture';q.v=1;q.rule=null;
   if(missing==='null'){q.options=null;q.rubric=null;}else{delete q.options;delete q.rubric;}
   exam.questions=[q];window.fixture={exam,q,editor};
   const context={qget:id=>id===q.id?q:null,exam:()=>exam,change:(_label,fn)=>fn(exam),refreshInline:()=>{},setSelected:()=>{},setSelection:()=>{},getSelected:()=>q.id,toast:message=>{throw Error(message);}};
   editor.mountEditor(context);
  },missing);
  await page.locator('[data-rich-field="option"] .tiptap').waitFor();
  await page.locator('[data-rich-field="rubric"] .tiptap').waitFor();
  assert.equal(await page.evaluate(()=>Object.hasOwn(window.fixture.q,'options')&&window.fixture.q.options!==null),false);
  await page.locator('[data-rich-field="option"] .tiptap').fill('Phương án mới');
  await page.evaluate(()=>window.fixture.editor.flushEditor());
  await page.locator('[data-rich-field="rubric"] .tiptap').fill('Bước chấm mới');
  await page.evaluate(()=>window.fixture.editor.flushEditor());
  const result=await page.evaluate(()=>({options:window.fixture.q.options,rubric:window.fixture.q.rubric}));
  assert.equal(result.options[0],'Phương án mới');
  assert.equal(result.rubric[0].text,'Bước chấm mới');
  assert.ok(result.rubric[0].richDoc);
  console.log(`PASS: editor thiếu mảng ${missing}: mount và lưu option/rubric`);
 }
 await page.goto(base+'/assets/export-render.mjs');
 await page.setContent('<main id="settings"></main>');
 await page.evaluate(async()=>{
  const {connectionSettings,refreshPocConnections}=await import('/connections.js');
  document.querySelector('#settings').innerHTML=connectionSettings({localPoC:true,routes:{generate:'agy',check:'deepseek'},fixedRouter:{vaultOpen:true}});
  window.refreshConnections=()=>refreshPocConnections(document.querySelector('#connections-form'));
  document.querySelectorAll('.poc-routes select').forEach(select=>select.onchange=window.refreshConnections);
  window.refreshConnections();
 });
 await page.locator('[name="gemini-key"]').fill('fixture-secret-not-saved');
 await page.locator('[name="route-generate"]').selectOption('ollama');
 assert.equal(await page.locator('[name="gemini-key"]').isVisible(),true);
 assert.equal(await page.locator('[name="gemini-key"]').inputValue(),'fixture-secret-not-saved');
 assert.deepEqual(errors,[]);
 console.log('PASS: Gemini luôn cấu hình được và giữ nội dung khi đổi kênh ưu tiên');
}finally{await browser?.close();server.kill();}
