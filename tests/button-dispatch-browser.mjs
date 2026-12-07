import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-buttons-'));
const output=process.env.QA_OUTPUT||data;
await mkdir(output,{recursive:true});
const reportName=process.env.QUICK_ONLY?'quick-dispatch.json':'dispatch.json';
const {base,stop}=await startWorkspaceServer(data);
const HEADER_LABELS={
 'design-home':/Trang chủ|Soạn đề thi/i,
 'library':/Kho đề|Mở kho đề/i,
 'question-bank':/Ngân hàng/i,
 'open-proactive-center':/Trợ lý Chủ động/i,
 'account':/Tài khoản|Máy này/i,
 'toggle-ai':/Hỏi AI/i,
 'new':/Tạo đề mới/i,
 'export':/Xuất đề/i
};
let browser;const results=[],errors=[];
try{
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1700,height:1050}});page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{results.push({dialog:d.type(),message:d.message()});if(d.type()==='beforeunload')await d.accept();else await d.dismiss();});page.on('download',d=>results.push({download:d.suggestedFilename()}));page.on('filechooser',()=>results.push({filechooser:true}));
 await page.addInitScript(()=>{window.print=()=>document.body.dataset.testPrint='true';});
 await page.route('**/*',route=>{const url=route.request().url();if(/^https?:/.test(url)&&!url.startsWith(base))return route.abort();if(/\/api\/(?:assistant|ai\/|config\/test)/.test(url)&&route.request().method()==='POST')return route.fulfill({status:503,json:{error:'Kiểm tra giao diện: không gọi AI thật.'}});return route.continue();});
 const reset=async()=>{await page.goto('about:blank');await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));};
 const signature=()=>page.evaluate(()=>JSON.stringify({text:document.body.innerText,open:document.querySelector('dialog[open]')?.innerText,classes:document.querySelector('.workspace')?.className,hash:location.hash,bodyClass:document.body.className,popover:document.querySelector('.citation-popover:not([hidden])')?.innerText}));
 const findVisibleAction=async(scope,action)=>{
  const direct=scope.locator(`[data-action="${action}"]`).filter({visible:true}).first();
  if(await direct.count())return direct;
  if(HEADER_LABELS[action]){
   const more=page.locator('header.top [data-priority-more="header"]:visible').first();
   if(await more.count()){
    await more.click();
    const item=page.locator('.priority-more-popover .priority-more-item').filter({hasText:HEADER_LABELS[action]}).first();
    if(await item.count())return item;
   }
  }
  return null;
 };
 const targets=[];
 await reset();
 assert.equal(await page.locator('[data-action="exam-rooms"]').count(),0);
 for(const action of ['design-home','library','question-bank','open-proactive-center','account','memory','toggle-ai','view-teacher','new','export','citation-popover'])targets.push({action});
 targets.push({action:'exam-analytics',pre:'teaching-nav'},{action:'design-teaching-tools',pre:'teaching-nav'},{action:'view-student',pre:'teacher'},{action:'save-to-bank',pre:'teacher-hover'});
 if(process.env.QUICK_ONLY){targets.length=0;await page.locator('.question .stem-editor').first().click();targets.push(...await page.locator('.question').first().locator('.question-citations [data-action],.answer-area [data-action="toggle-approve-question"]').evaluateAll(nodes=>nodes.map(n=>({action:n.dataset.action,disabled:n.disabled,quick:true}))));}
 for(const menu of process.env.QUICK_ONLY?[]:['file','edit','view','insert','tools']){
  await reset();await page.locator(`.menu-button[data-menu="${menu}"]`).click();
  const entries=await page.locator('.document-menu [data-action]').evaluateAll(nodes=>nodes.map(n=>({action:n.dataset.action,label:n.innerText,disabled:n.disabled})));for(const entry of entries)targets.push({...entry,menu});
 }
 for(const target of targets){
  console.log('CHECK',target.menu||'workspace',target.action);
  if(target.disabled){results.push({...target,result:'disabled'});continue;}
  await reset();
  if(target.menu)await page.locator(`.menu-button[data-menu="${target.menu}"]`).click();
  else if(target.pre==='teaching-nav')await page.locator('.teaching-nav summary').click();
  else if(target.pre==='teacher')await page.locator('[data-action="view-teacher"]:visible').first().click();
  else if(target.pre==='teacher-hover'){await page.locator('[data-action="view-teacher"]:visible').first().click();await page.locator('.question').first().hover();}
  if(target.quick)await page.locator('.question').first().hover();
  const scope=target.menu?page.locator('.document-menu'):page;
  const button=await findVisibleAction(scope,target.action);
  if(!button){results.push({...target,result:'not-visible'});continue;}
  const before=await signature(),nErrors=errors.length;
  try{
   await button.click();await page.waitForTimeout(350);
   const after=await signature();
   if(target.action==='citation-popover'){
    const openSrc=page.locator('.citation-popover [data-action="citation-open-source"]:visible').first();
    if(await openSrc.count()){await openSrc.click();await page.waitForTimeout(250);}
   }
   results.push({...target,result:errors.length>nErrors?'javascript-error':before!==after?'responded':'needs-review',errors:errors.slice(nErrors)});
  }catch(error){results.push({...target,result:'click-error',error:error.message.split('\n')[0]});}
 }
 await reset();await page.locator('.menu-button[data-menu="tools"]').click();await page.locator('.document-menu [data-action="check-all"]').click();await page.locator('#dialog [data-action="review"]').first().click();await page.locator('#dialog [data-action="check-one"]').click();
 results.push({action:'check-one',result:await page.locator('#dialog [data-action="check-one"]').isVisible()?'responded':'needs-review',context:'Rà soát / Xem căn cứ / Kiểm tra lại'});
 await writeFile(path.join(output,reportName),JSON.stringify({results,errors,scope:'Kho tạm; chặn gọi AI thật. needs-review không tự động có nghĩa là nút chết.'},null,2));
 const summary=results.reduce((sum,r)=>(sum[r.result||'event']=(sum[r.result||'event']||0)+1,sum),{});
 console.log(JSON.stringify(summary));console.log('ERRORS',JSON.stringify(errors));
 assert.deepEqual(errors,[]);
 assert.deepEqual(results.filter(r=>['javascript-error','click-error','not-visible'].includes(r.result)),[]);
}finally{await writeFile(path.join(output,reportName),JSON.stringify({results,errors},null,2)).catch(()=>{});try{await browser?.close();}finally{stop();}}
