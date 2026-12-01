import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'mach-responsive-'));
const port=43000+Math.floor(Math.random()*1000);
const base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<80;i++){
  try{if((await fetch(base+'/api/status')).ok)break;}catch{}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1260,height:850}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message)); page.on('console',message=>{if(message.type()==='error')console.log('CONSOLE',message.text());}); page.on('requestfailed',request=>console.log('REQUEST',request.url(),request.failure()));
 await page.goto(base);
 await page.locator('.paper-scroll .paper').waitFor();
 const ai=page.locator('header [data-action="toggle-ai"]');
 const close=page.locator('.assistant-head [aria-label="Đóng trợ lý"]');
 const geometry=()=>page.evaluate(()=>{
  const rect=s=>{const node=document.querySelector(s),r=node.getBoundingClientRect();return {x:r.x,right:r.right,width:r.width,height:r.height};};
  return {viewport:innerWidth,document:document.documentElement.scrollWidth,main:rect('.main'),paper:rect('.paper-scroll'),assistant:rect('.assistant'),header:rect('header.top'),nav:rect('.design-rail')};
 });
 for(const width of [1440,1260,1050,900,760,390]){
  await page.setViewportSize({width,height:850});
  await page.waitForTimeout(100);
  let g=await geometry();
  assert.equal(await page.locator('.assistant').isVisible(),false,`${width}: AI should start closed`);
  assert.ok(g.main.width>Math.min(width*.72,700),`${width}: editor too narrow: ${g.main.width}`);
  assert.ok(g.paper.height>400,`${width}: paper hidden`);
  assert.ok(await page.locator('.document-page, .paper').first().isVisible(),`${width}: white page missing`);
  assert.ok(g.document<=width+1,`${width}: horizontal overflow ${g.document}`);
  await ai.click();
  await page.locator('.assistant').waitFor({state:'visible'});
  g=await geometry();
  assert.ok(g.paper.height>400,`${width}: opening AI hid the page`);
  assert.ok(g.main.width>Math.min(width*.5,500),`${width}: opening AI collapsed the editor`);
  assert.ok(g.document<=width+1,`${width}: opening AI caused horizontal overflow`);
  await close.click();
  await page.locator('.assistant').waitFor({state:'hidden'});
  if(width===900){
   await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
   assert.equal(await page.locator('.assistant').isVisible(),false);
   await ai.click();
   await page.locator('.ux-view-tabs [data-action="view-student"]').evaluate(node=>node.click());
   assert.equal(await page.locator('.assistant').isVisible(),true);
   await close.click();
  }
  console.log(`PASS ${width}px: giấy hiện; chat mở/đóng; không tràn ngang`);
 }
 await page.setViewportSize({width:1440,height:900});
 await page.locator('.stem-editor .tiptap').first().click();
 await page.locator('#paragraph-style').selectOption('h6');
 assert.equal(await page.locator('.stem-editor h6').count()>0,true);
 await page.locator('#text-color').evaluate(n=>{n.value='#cc2200';n.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.waitForTimeout(150);
 assert.ok((await page.locator('#text-color').evaluate(n=>n.parentElement.style.getPropertyValue('--selected-color'))).includes('#cc2200'));
 await page.locator('[data-ruler-handle="indentLeft"]').focus();for(let i=0;i<12;i++)await page.keyboard.press('ArrowRight');
 await page.locator('[data-editor-indent="indent"]').click();
 const readState=async()=>{const response=await page.request.get(base+'/api/kv?key=state');const payload=await response.json();return payload.value;};
 await page.waitForTimeout(600);
 let saved=await readState();let exam=saved.exams.find(e=>e.id===saved.current);
 assert.equal(exam.questions[0].richDoc.content[0].attrs.level,6);
 assert.equal(exam.questions[0].richDoc.content[0].attrs.indentLeft,72);
 const collapse=page.locator('[data-action="collapse-outline"]');await collapse.click();
 assert.ok((await page.locator('.main').boundingBox()).width>800);
 await page.locator('.document-outline-toggle').click();
 assert.ok(await page.locator('.sidebar').isVisible());
 const answers=page.locator('.option-answer-btn');if(await answers.count()){
  await answers.last().scrollIntoViewIfNeeded();const before=await page.locator('.paper-scroll').evaluate(n=>n.scrollTop);
  await answers.last().click();const after=await page.locator('.paper-scroll').evaluate(n=>n.scrollTop);
  assert.ok(Math.abs(before-after)<8,`answer scroll changed ${before} -> ${after}`);
 }
 saved=await readState();exam=saved.exams.find(e=>e.id===saved.current);
 for(const format of ['docx','pdf']){
  const response=await page.request.post(base+'/api/save-export',{headers:{Origin:base},data:{type:'exam',exam,format,teacher:false,allowDraft:true}});
  assert.ok(response.ok(),format+': '+await response.text());const data=await response.json();
  const file=await page.request.get(base+data.url);assert.ok(file.ok());const bytes=await file.body();
  assert.ok(format==='pdf'?bytes.subarray(0,4).toString()==='%PDF':bytes.subarray(0,2).toString()==='PK');
  console.log('PASS xuất '+format);
 }
 await page.locator('.menu-button[data-menu="file"]').click();
 await page.locator('.document-menu [data-action="export"]').click();
 await page.locator('#dialog [data-action="export-file"][data-format="docx"]').first().waitFor();
 assert.ok(await page.locator('#dialog [data-action="export-file"][data-format="pdf"]').count());
 await page.keyboard.press('Escape');
 await page.locator('.stem-editor .tiptap').first().click();
 await page.locator('.editor-toolbar [data-action="formula"]').click();
 await page.waitForFunction(()=>typeof document.querySelector('#visual-math-input')?.insert==='function'&&document.querySelector('.fp-tabs'));
 assert.equal(await page.locator('.compact-formula').count(),1);
 assert.equal(await page.locator('.fp-tabs [role=tab]').count(),5);
 await page.locator('#visual-math-input').evaluate(n=>{n.value='x^2+1';n.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#composer-save').click();
 await page.locator('.composer-shell').waitFor({state:'hidden'});
 assert.ok(await page.locator('.math-atom').count()>0);
 console.log('PASS chèn công thức qua một menu nhiều môn');
 console.log('PASS tiêu đề 6, màu, thước, thụt lề, thu mục lục và giữ cuộn');
 assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill();}
