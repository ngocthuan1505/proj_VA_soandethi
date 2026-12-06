import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=await mkdtemp(path.join(os.tmpdir(),'examaker-contrast-'));
const port=49000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const python=process.env.QA_PYTHON||path.join(root,process.platform==='win32'?'backend/.venv/Scripts/python.exe':'backend/.venv/bin/python');
const server=spawn(python,['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:out,MACH_SECRETS_FILE:process.env.MACH_SECRETS_FILE||path.join(out,'absent.env'),AI_GATEWAY_API_KEY:'',PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
const audit=()=>{
 const rgb=v=>(v.match(/[\d.]+/g)||[]).map(Number);
 const lum=c=>c.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
 const findings=[];
 for(const n of document.querySelectorAll('body *')){
  if(!n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||n.closest('[disabled],[aria-disabled="true"],.paper,.katex-mathml,math-field'))continue;
  const text=[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.textContent).join('').trim();if(!text)continue;
  const css=getComputedStyle(n);if(Number(css.opacity)<1)continue;
  const layers=[];let p=n;
  while(p){const c=rgb(getComputedStyle(p).backgroundColor);layers.push(c);if(c[3]===1)break;p=p.parentElement;}
  let bg=[255,255,255];for(const c of layers.reverse()){const a=c[3]??1;bg=bg.map((x,i)=>c[i]*a+x*(1-a));}
  const fg=rgb(css.color);const a=fg[3]??1;const actual=fg.map((x,i)=>i<3?x*a+bg[i]*(1-a):x);
  const l1=lum(actual),l2=lum(bg),ratio=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
  const size=parseFloat(css.fontSize),large=size>=24||(size>=18.66&&Number(css.fontWeight)>=700);
  if(ratio<(large?3:4.5))findings.push({text:text.slice(0,80),class:n.className,ratio:+ratio.toFixed(2),color:css.color,bg});
 }
 return findings;
};
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),results={};
 await page.goto(base+'/#home');await page.locator('header.top').waitFor();
 await page.evaluate(()=>{document.documentElement.dataset.theme='dark';localStorage.setItem('theme','dark');});
 await page.waitForTimeout(500);
 results.home=await page.evaluate(audit);
 await page.locator('.teaching-nav summary').click();results.navigation=await page.evaluate(audit);
 await page.keyboard.press('Escape');
 await page.goto(base+'/#workspace');await page.locator('.editor-toolbar').waitFor();
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');
 results.workspace=await page.evaluate(audit);
 await page.locator('.editor-toolbar [data-action="formula"]').click();await page.locator('.fp-symbols button').first().waitFor();
 await page.waitForTimeout(300);results.formula=await page.evaluate(audit);
 await page.screenshot({path:path.join(out,'formula-dark.png')});
 const colors=await page.locator('.fp-symbols button').first().evaluate(n=>({fg:getComputedStyle(n).color,bg:getComputedStyle(n).backgroundColor}));
 assert.notEqual(colors.bg,'rgb(255, 255, 255)');
 assert.equal(results.formula.filter(x=>String(x.class).includes('katex')||x.text==='AC').length,0);
 await page.locator('.math-editor-foot [data-action="floating-close"]').click();
 for(const action of ['library','question-bank','connections','design-teaching-tools']){
  await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));
  await page.evaluate(action=>{const b=document.createElement('button');b.dataset.action=action;document.body.append(b);b.click();b.remove();},action);
  await page.waitForTimeout(600);results[action]=await page.evaluate(audit);
 }
 for(const file of ['team-login.html','online-login.html','exam-room.html']){
  if(file==='exam-room.html'){
   await page.goto(base+'/assets/'+file);
   await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  }else{
   if(!page.url().startsWith(base))await page.goto(base+'/');
   await page.evaluate(()=>localStorage.setItem('theme','dark'));
   const rawHtml=await readFile(path.join(root,'assets',file),'utf8');
   const htmlWithBase=rawHtml.replace('<html lang="vi">',`<html lang="vi"><base href="${base}/">`);
   assert.ok(htmlWithBase.includes(`<base href="${base}/">`),file);
   await page.setContent(htmlWithBase,{waitUntil:'networkidle'});
   assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark',file);
   await page.evaluate(()=>{localStorage.setItem('theme','dark');document.documentElement.dataset.theme='dark';});
   const loginCheck=await page.evaluate(()=>({
    hasForm:document.querySelector('form')!==null,
    mainBg:getComputedStyle(document.querySelector('main')).backgroundColor,
   }));
   assert.equal(loginCheck.hasForm,true,file);
   assert.notEqual(loginCheck.mainBg,'rgb(255, 255, 255)',file);
  }
  await page.waitForTimeout(300);results[file]=await page.evaluate(audit);
 }
 await writeFile(path.join(out,'contrast.json'),JSON.stringify(results,null,2));
 for(const [area,findings] of Object.entries(results))assert.deepEqual(findings,[],area);
 console.log(JSON.stringify({out,results}));
}finally{await browser?.close();server.kill();}
