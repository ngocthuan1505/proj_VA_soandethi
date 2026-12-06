import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'parallel-source-'));
const port=47000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
const serial=process.argv.includes('--serial');
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const exam=sample('Toán');exam.docs=[];exam.assistantSources=[];
 await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{exams:[exam],current:exam.id,prefs:[]}})});
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 if(serial)await page.route('**/notebook-search.js*',async route=>{
  const response=await route.fetch();const text=await response.text();
  assert.ok(text.includes('Math.min(3,jobs.length)'));
  await route.fulfill({response,body:text.replace('Math.min(3,jobs.length)','Math.min(1,jobs.length)')});
 });
 const results=Array.from({length:6},(_,i)=>({title:`Nguồn ${i}`,url:`https://example.com/${i}`,snippet:'Tài liệu toán'}));
 await page.route('**/api/notebook/discover',r=>r.fulfill({json:{status:'complete',results:[...results,results[0]],summary:'Fixture'}}));
 let active=0,maxActive=0;const calls=[];
 let releaseFirst;const firstWave=new Promise(r=>releaseFirst=r);
 await page.route('**/api/notebook/source',async route=>{
  const {url}=route.request().postDataJSON(),i=Number(url.split('/').at(-1));
  active++;maxActive=Math.max(maxActive,active);calls.push(i);
  if(calls.length===3)releaseFirst();
  // Nếu còn chạy tuần tự, gate hết giờ làm test thất bại thay vì chỉ đo thời gian máy.
  if(!serial)await Promise.race([firstWave,new Promise((_,reject)=>setTimeout(()=>reject(Error('Chưa mở được ba request đồng thời')),5000))]);
  await new Promise(r=>setTimeout(r,120));
  active--;
  await route.fulfill(i===4?{status:404,json:{error:'404 fixture'}}:{json:{url,title:`Nguồn ${i}`,pages:[{number:1,text:`Nội dung ${i}`}]}});
 });
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.locator('#source-search-query').fill('Tài liệu toán');await page.locator('#source-search-query').press('Enter');
 await page.locator('[data-explore]').first().click();
 await page.locator('[data-discovery-all]').check();const started=performance.now();await page.locator('#notebook-explore [type="submit"]').click();
 await page.waitForFunction(()=>document.querySelector('[data-discovery-status]')?.textContent==='Đã nhập 5/7 nguồn.');
 const elapsedMs=Math.round(performance.now()-started);assert.equal(maxActive,serial?1:3);assert.equal(calls.length,6);assert.equal(calls.filter(i=>i===0).length,1);
 assert.equal(await page.locator('#notebook-explore .source-import-error').count(),1);
 await page.locator('#dialog [data-action="close"]').first().click();
 await page.waitForFunction(()=>document.querySelector('.saved[data-save-state="saved"]'));
 const state=(await (await fetch(base+'/api/kv?key=state')).json()).value;
 assert.deepEqual(state.exams[0].docs.map(d=>d.name),['Nguồn 0','Nguồn 1','Nguồn 2','Nguồn 3','Nguồn 5']);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({passed:true,fixtureOnly:true,serial,elapsedMs,maxConcurrent:maxActive,selected:7,networkCalls:calls.length,imported:5,errors:1,ordered:true}));
}finally{await browser?.close();server.kill();}
