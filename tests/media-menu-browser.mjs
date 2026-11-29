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


 const media=page.locator('.editor-toolbar [data-action="studio-media"]');
 assert.equal(await page.locator('.editor-toolbar [data-action="exam-audio"]').count(),0);
 await media.click();const firstAudio=page.locator('.media-menu [data-action="exam-audio"],.media-menu [data-action="insert-audio"]');const expectedScope=await firstAudio.getAttribute('data-action')==='exam-audio'?'exam':'question';await firstAudio.click();
 await page.locator('#audio-attach-form').waitFor();assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'),expectedScope);await page.keyboard.press('Escape');
 await page.locator('.stem-editor .tiptap').first().focus();await media.click();
 assert.equal(await page.locator('.media-menu [role="menuitem"]').count(),2);
 const chooser=page.waitForEvent('filechooser');await page.locator('.media-menu [data-action="insert-image"]').click();
 await (await chooser).setFiles({name:'media-test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X2kAAAAASUVORK5CYII=','base64')});
 await page.waitForFunction(()=>!!document.querySelector('.question-assets img'));
 await media.click();await page.locator('.media-menu [data-action="insert-audio"]').click();
 await page.locator('#audio-attach-form').waitFor();assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'),'question');await page.keyboard.press('Escape');
 assert.deepEqual(errors,[]);console.log('PASS Media: âm thanh cho đề/câu và chèn ảnh từ máy');
}finally{await browser?.close();server.kill();}
