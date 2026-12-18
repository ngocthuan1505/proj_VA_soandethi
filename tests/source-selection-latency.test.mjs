import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

test('Tick nguồn phản hồi ngay, gộp đồng bộ và giữ DOM bàn soạn',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'source-tick-'));
 const {base,stop}=await startQaFixtureServer(dir,{extraEnv:{MACH_TEAM_DATA_DIR:path.join(dir,'unused-team')}});let browser;
 try{
  const exam=blank('Toán');exam.docs=Array.from({length:60},(_,i)=>({id:uid(),name:`Tài liệu ${i+1}`,kind:'pdf',version:1,pages:Array.from({length:80},(_,n)=>({number:n+1,text:'Nội dung nguồn để kiểm tra phản hồi chọn tài liệu. '.repeat(12)}))}));
  assert.ok((await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})})).ok);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  if (!(await page.locator('[data-note-source]').first().isVisible())) await openWorkspaceNotebook(page);
  const result=await page.evaluate(async()=>{
   const header=document.querySelector('header.top'),paper=document.querySelector('.paper'),chat=document.querySelector('#chat-input');
   if(chat)chat.value='Nội dung đang gõ cần giữ';
   const input=document.querySelector('[data-note-source]'),times=[];
   const footer=document.querySelector('.workflow-strip');let mutations=0;
   const observer=new MutationObserver(records=>{mutations+=records.length;});observer.observe(footer.parentNode,{childList:true,subtree:true});
   for(let i=0;i<11;i++){const t=performance.now();input.click();times.push(performance.now()-t);}
   const immediate=input.checked;
   await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,40)));observer.disconnect();
   return {times,immediate,mutations,count:document.querySelector('[data-notebook-tab-count]').textContent,sameHeader:header===document.querySelector('header.top'),samePaper:paper===document.querySelector('.paper'),sameChat:chat===document.querySelector('#chat-input'),text:chat?.value};
  });
  console.log('SOURCE_TICK_TIMING',JSON.stringify(result));
  assert.equal(result.immediate,true);assert.equal(result.count,'1');assert.ok(result.mutations<=1,`Chỉ cập nhật footer một lần: ${result.mutations}`);assert.ok(result.sameHeader&&result.samePaper&&result.sameChat);assert.equal(result.text,'Nội dung đang gõ cần giữ');assert.deepEqual(errors,[]);
  const second=page.locator('[data-note-source]').nth(1);await second.focus();await page.keyboard.press('Space');
  await page.waitForFunction(()=>document.querySelector('[data-notebook-tab-count]')?.textContent==='2');
  assert.equal(await second.isChecked(),true);
  const focused=await second.evaluate(el=>el===document.activeElement);assert.equal(focused,true);
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  const stored=(await(await page.request.get(base+'/api/kv?key=state')).json()).value;
  assert.equal(stored.exams[0].assistantSources.length,2);
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await second.evaluate(el=>getComputedStyle(el).animationName),'none');
 }finally{await browser?.close();await stop();}
});
