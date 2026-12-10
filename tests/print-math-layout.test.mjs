import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,uid} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: công thức trong bản in có CSS nội tuyến, không lộ lớp MathML và không tải lại CSS trong iframe',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'exa-print-math-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try{
  const e=blank('Toán');e.layout={font:'Times New Roman',fontSize:13,partGrouping:'none'};
  e.questions=[
   {type:'essay',points:3,stem:String.raw`Tìm các điểm dừng và xét cực trị địa phương của hàm số $f(x,y)=x^3+y^3-3xy$.`},
   {type:'essay',points:3.5,stem:String.raw`Tính tích phân kép $I=\iint_D(x+2y)\,dx\,dy$, với $D$ là miền phẳng giới hạn bởi các đường $y=x^2$ và $y=x$.`},
   {type:'essay',points:3.5,stem:String.raw`Giải phương trình vi phân tuyến tính cấp 1: $y'+\frac{2}{x}y=x^2$ với điều kiện đầu $y(1)=1$ $(x>0)$.`},
   {type:'mcq',points:0.25,stem:String.raw`Nhiệt nóng chảy riêng $\lambda$ của một chất rắn kết tinh có đơn vị SI là:`,options:[String.raw`$\mathrm{J/kg}$`,String.raw`$\mathrm{J/(kg\cdot K)}$`,String.raw`$\mathrm{J/m^3}$`,String.raw`$\mathrm{W/kg}$`],answer:0},
  ].map(q=>({...q,id:uid(),v:1,explanation:'PRIVATE_SOLUTION'}));
  await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:e.id,exams:[e],prefs:[]}})});
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{window.print=()=>{window.__didPrint=true;};});
  let iframeStyles=0;
  await page.route('**/assets/katex/katex.min.css',async route=>{
   if(route.request().frame().parentFrame()) {iframeStyles++;await route.abort();}
   else await route.continue();
  });
  await page.goto(base+'/#workspace');
  await page.locator('.menubar [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="print-exam"]').click();
  await page.waitForFunction(()=>document.querySelector('#exam-print-frame')?.contentWindow?.__didPrint);
  const iframe=page.frameLocator('#exam-print-frame');
  assert.equal(await iframe.locator('style[data-print-katex]').count(),1);
  assert.equal(await iframe.locator('link[rel="stylesheet"]').count(),0);
  assert.equal(iframeStyles,0);
  assert.ok((await iframe.locator('style[data-print-katex]').textContent()).includes(base+'/assets/katex/fonts/'));
  const rejected=await page.evaluate(async()=>{
    const {verifyPrintMathStyles}=await import('/print-paper.js');
    const doc=document.querySelector('#exam-print-frame').contentDocument;
    const sheet=doc.querySelector('style[data-print-katex]').sheet;
    sheet.disabled=true;
    try {verifyPrintMathStyles(doc);return false;}
    catch(error){return error.message.includes('công thức bị lặp');}
    finally{sheet.disabled=false;}
  });
  assert.equal(rejected,true);

  const html=await page.locator('#exam-print-frame').getAttribute('srcdoc');
  const paper=await browser.newPage();await paper.setContent(html);await paper.evaluate(()=>document.fonts.ready);
  for(const media of ['screen','print']) {
   await paper.emulateMedia({media});
   const styles=await paper.locator('.katex-mathml').evaluateAll(ns=>ns.map(n=>{const s=getComputedStyle(n);return {position:s.position,width:parseFloat(s.width),height:parseFloat(s.height)};}));
   assert.ok(styles.length>=10);
   assert.ok(styles.every(s=>s.position==='absolute'&&s.width<=1&&s.height<=1));
   assert.equal(await paper.locator('.katex-error').count(),0,JSON.stringify(await paper.locator('.katex-error').evaluateAll(ns=>ns.map(n=>({text:n.textContent,title:n.title})))));
   assert.ok(await paper.locator('.katex-html .base').first().evaluate(n=>getComputedStyle(n).display==='inline-block'));
  }
  if(process.env.PRINT_MATH_CAPTURE){await fs.mkdir(process.env.PRINT_MATH_CAPTURE,{recursive:true});await paper.pdf({path:path.join(process.env.PRINT_MATH_CAPTURE,'math-print.pdf'),preferCSSPageSize:true});}
  await paper.close();assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
