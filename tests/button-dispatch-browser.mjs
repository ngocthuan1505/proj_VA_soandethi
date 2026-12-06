import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-buttons-')),port=46000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`,output=path.resolve('outputs/button-audit');await mkdir(output,{recursive:true});
const reportName=process.env.QUICK_ONLY?'quick-dispatch.json':'dispatch.json';
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;const results=[],errors=[];
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1700,height:1050}});page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{results.push({dialog:d.type(),message:d.message()});if(d.type()==='beforeunload')await d.accept();else await d.dismiss();});page.on('download',d=>results.push({download:d.suggestedFilename()}));page.on('filechooser',()=>results.push({filechooser:true}));
 await page.addInitScript(()=>{window.print=()=>document.body.dataset.testPrint='true';});
 await page.route('**/*',route=>{const url=route.request().url();if(/^https?:/.test(url)&&!url.startsWith(base))return route.abort();if(/\/api\/(?:assistant|ai\/|config\/test)/.test(url)&&route.request().method()==='POST')return route.fulfill({status:503,json:{error:'Kiểm tra giao diện: không gọi AI thật.'}});return route.continue();});
 const reset=async()=>{await page.goto('about:blank');await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));};
 const signature=()=>page.evaluate(()=>JSON.stringify({text:document.body.innerText,open:document.querySelector('dialog[open]')?.innerText,classes:document.querySelector('.workspace')?.className,hash:location.hash}));
 const targets=[];
 await reset();
 for(const action of ['design-home','library','question-bank','exam-analytics','design-teaching-tools','exam-rooms','account','memory','open-proactive-center','toggle-ai','view-teacher','view-student','new','export','source','check-one','save-to-bank'])targets.push({action});
 if(process.env.QUICK_ONLY){targets.length=0;await page.locator('.question .stem-editor').first().click();targets.push(...await page.locator('.question').first().locator('.question-citations [data-action],.answer-area [data-action="toggle-approve-question"]').evaluateAll(nodes=>nodes.map(n=>({action:n.dataset.action,disabled:n.disabled,quick:true}))));}
 for(const menu of process.env.QUICK_ONLY?[]:['file','edit','view','insert','tools']){
  await reset();await page.locator(`.menu-button[data-menu="${menu}"]`).click();
  const entries=await page.locator('.document-menu [data-action]').evaluateAll(nodes=>nodes.map(n=>({action:n.dataset.action,label:n.innerText,disabled:n.disabled})));for(const entry of entries)targets.push({...entry,menu});
 }
 if(process.env.PERF_TARGET)targets.splice(0,targets.length,...targets.filter(target=>target.action===process.env.PERF_TARGET));
 for(const target of targets){
  console.log('CHECK',target.menu||'workspace',target.action);
  if(target.disabled){results.push({...target,result:'disabled'});continue;}
  await reset();if(target.menu)await page.locator(`.menu-button[data-menu="${target.menu}"]`).click();
  if(target.quick)await page.locator('.question').first().hover();
  const scope=target.menu?page.locator('.document-menu'):page;const button=scope.locator(`[data-action="${target.action}"]`).filter({visible:true}).first();
  if(!await button.count()){results.push({...target,result:'not-visible'});continue;}
  const before=await signature(),nErrors=errors.length;
  try{const clickStart=performance.now();await button.click();const clickMs=Math.round(performance.now()-clickStart);await page.waitForTimeout(350);results.push({...target,clickMs,result:errors.length>nErrors?'javascript-error':before!==await signature()?'responded':'needs-review',errors:errors.slice(nErrors)});}catch(error){results.push({...target,result:'click-error',error:error.message.split('\n')[0]});}
 }
 if(process.env.QUICK_ONLY){await reset();await page.locator('.menu-button[data-menu="tools"]').click();await page.locator('.document-menu [data-action="check-all"]').click();await page.locator('#dialog [data-action="review"]').first().click();await page.locator('#dialog [data-action="check-one"]').click();results.push({action:'check-one',result:await page.locator('#dialog [data-action="check-one"]').isVisible()?'responded':'needs-review',context:'Rà soát / Xem căn cứ / Kiểm tra lại'});}
 await writeFile(path.join(output,reportName),JSON.stringify({results,errors,scope:'Kho tạm; chặn gọi AI thật. needs-review không tự động có nghĩa là nút chết.'},null,2));
 console.log(JSON.stringify(results.reduce((sum,r)=>(sum[r.result||'event']=(sum[r.result||'event']||0)+1,sum),{})));console.log('ERRORS',JSON.stringify(errors));
}finally{await writeFile(path.join(output,reportName),JSON.stringify({results,errors},null,2));await browser?.close();server.kill();}
