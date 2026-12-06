import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-mirrored-panels-'));
const port=48000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 if(!await page.locator('.assistant').isVisible())await page.locator('header [data-action="toggle-ai"]').click();
 await page.evaluate(()=>window.__headerBeforeRepeatView=document.querySelector('header.top'));
 await page.locator('.ux-view-tabs [data-action="view-student"]').click();
 assert.ok(await page.evaluate(()=>document.querySelector('header.top')===window.__headerBeforeRepeatView),'Repeated active view must not rebuild the page');
 for(const width of [1920,1440,1271]){
  await page.setViewportSize({width,height:1000});
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   const metrics=await page.evaluate(()=>{
    const left=document.querySelector('.workspace > .sidebar'),right=document.querySelector('.workspace > .assistant');
    const rect=n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,radius:s.borderRadius,border:s.borderWidth};};
    return {left:rect(left),right:rect(right),overflow:document.documentElement.scrollWidth>innerWidth+1};
   });
   for(const key of ['width','height','y','bottom'])assert.ok(Math.abs(metrics.left[key]-metrics.right[key])<=1,JSON.stringify({width,key,...metrics}));
   assert.equal(metrics.left.radius,metrics.right.radius);
   assert.equal(metrics.left.border,metrics.right.border);
   assert.equal(metrics.overflow,false);
   await page.screenshot({path:path.join(data,`panels-${width}-${theme}.png`)});
  }
 }
 await page.locator('.sidebar [data-action="collapse-outline"]').click();
 assert.equal(await page.locator('.sidebar').isVisible(),false);
 assert.equal(await page.locator('.assistant').isVisible(),true);
 console.log('PASS hai panel đối xứng rộng/cao/vị trí/bo góc ở 1920/1440/1271 sáng/tối; thu gọn bên trái vẫn hoạt động. '+data);
}finally{await browser?.close();server.kill();}
