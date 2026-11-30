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
 const page=await browser.newPage({viewport:{width:1440,height:850}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message)); page.on('console',message=>{if(message.type()==='error')console.log('CONSOLE',message.text());}); page.on('requestfailed',request=>console.log('REQUEST',request.url(),request.failure()));
 await page.goto(base);
 await page.locator('.paper-scroll .paper').waitFor();
 assert.equal(await page.locator('.design-rail [data-action="exam-rooms"]').count(),0);
 const paperSize=await page.locator('.document-page').first().evaluate(n=>({width:n.offsetWidth,height:n.offsetHeight}));
 assert.ok(Math.abs(paperSize.width-794)<=1);
 assert.ok(paperSize.height>=1122);
 assert.ok((await page.locator('#paragraph-style').boundingBox()).width>=160);
 const title=page.locator('.header-title');await title.fill('Đề ngắn');
 const shortWidth=(await title.boundingBox()).width;await title.fill('Đề kiểm tra học kì môn Toán lớp 12');
 assert.ok((await title.boundingBox()).width>shortWidth+40);
 const gap=await page.evaluate(()=>document.querySelector('.saved').getBoundingClientRect().left-document.querySelector('.header-title').getBoundingClientRect().right);
 assert.ok(gap>=0&&gap<=16,`Title/save gap: ${gap}`);
 assert.equal(await page.locator('#workflow-status-select option').count(),4);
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
 assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill();}
