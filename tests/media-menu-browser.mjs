import assert from 'node:assert/strict';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';

const data=await mkdtemp(path.join(os.tmpdir(),'mach-responsive-'));
const {base, stop} = await startWorkspaceServer(data);
let browser;
try {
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


 const openMedia=async()=>{
  const direct=page.locator('.editor-toolbar [data-action="studio-media"]:visible').first();
  if(await direct.count()){await direct.click();return;}
  const more=page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first();
  await more.waitFor({state:'visible'});
  await more.click();
  await page.locator('.priority-more-popover .priority-more-item').filter({hasText:'Đa phương tiện'}).first().click();
 };
 assert.equal(await page.locator('.editor-toolbar [data-action="exam-audio"]').count(),0);
 await openMedia();const firstAudio=page.locator('.media-menu [data-action="exam-audio"],.media-menu [data-action="insert-audio"]');const expectedScope=await firstAudio.getAttribute('data-action')==='exam-audio'?'exam':'question';await firstAudio.click();
 await page.locator('#audio-attach-form').waitFor();assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'),expectedScope);await page.keyboard.press('Escape');
 await page.locator('.stem-editor .tiptap').first().focus();await openMedia();
 assert.equal(await page.locator('.media-menu [role="menuitem"]').count(),2);
 const chooser=page.waitForEvent('filechooser');await page.locator('.media-menu [data-action="insert-image"]').click();
 await (await chooser).setFiles({name:'media-test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X2kAAAAASUVORK5CYII=','base64')});
 await page.waitForFunction(()=>!!document.querySelector('.question-assets img'));
 await openMedia();await page.locator('.media-menu [data-action="insert-audio"]').click();
 await page.locator('#audio-attach-form').waitFor();assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'),'question');await page.keyboard.press('Escape');
 assert.deepEqual(errors,[]);console.log('PASS Media: âm thanh cho đề/câu và chèn ảnh từ máy');
} finally {
  try { await browser?.close(); } finally { stop(); }
}
