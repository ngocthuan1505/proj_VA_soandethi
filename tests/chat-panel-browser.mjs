import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'chat-panel-'));
const out=process.argv[2]||data;await mkdir(out,{recursive:true});
const port=49500+Math.floor(Math.random()*300),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('.paper').waitFor();
 await page.locator('header [data-action="toggle-ai"]').click();
 await page.screenshot({path:path.join(out,'chat-ai-desktop.png')});
 const response=await fetch(base+'/api/kv?key=state'),state=(await response.json()).value;
 const exam=state.exams.find(e=>e.id===state.current);exam.aiConsent=true;
 exam.chat=Array.from({length:16},(_,i)=>({role:i%2?'assistant':'user',text:i%2?'Có thể chia lời giải thành ba bước.\n\n1. Xác định dữ kiện.\n2. Chọn phương pháp phù hợp.\n3. Kiểm tra kết quả.\n\n```python\nvalue = "'+ 'x'.repeat(180) +'"\n```':'Giúp tôi giải thích cách làm và các điểm cần lưu ý.'}));
 await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});
 await page.reload();await page.locator('.assistant-message').first().waitFor({state:'attached'});
 if(!await page.locator('.assistant').isVisible())await page.locator('header [data-action="toggle-ai"]').click();
 for(const [width,height] of [[1440,900],[1024,768],[390,844],[360,640],[390,560],[740,390]]){
  await page.setViewportSize({width,height});
  if(!await page.locator('.assistant').isVisible())await page.locator('header [data-action="toggle-ai"]').click();
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   await page.waitForTimeout(120);
   const r=await page.locator('.assistant').evaluate(n=>{
    const rect=s=>{const r=n.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
    return {body:rect('.assistant-body'),form:rect('#chat-form'),send:rect('#chat-send'),time:rect('#chat-time-preset'),panel:n.getBoundingClientRect().toJSON(),overflow:document.documentElement.scrollWidth>innerWidth+1};
   });
   assert.equal(r.overflow,false,`${width}/${height}/${theme}: page overflow`);
   assert.ok(r.body.height>=90,`${width}/${height}: body ${r.body.height}`);
   assert.ok(r.form.height<=(width<=760?250:220),`${width}/${height}: composer ${r.form.height}`);
   if(width<=760)assert.ok(r.panel.y<=1,`${width}/${height}: mobile chat should fill screen`);
   assert.ok(r.send.right<=r.panel.right+1&&r.send.bottom<=height+1,`${width}/${height}: send outside`);
   assert.ok(r.time.width>=95,`${width}/${height}: time ${r.time.width}`);
   await page.locator('#chat-input').fill('Nháp còn giữ khi cuộn');
   const y=await page.locator('#chat-form').evaluate(n=>n.getBoundingClientRect().y);
   await page.locator('.assistant-body').evaluate(n=>n.scrollTop=0);
   assert.ok(Math.abs(await page.locator('#chat-form').evaluate(n=>n.getBoundingClientRect().y)-y)<1);
   assert.equal(await page.locator('#chat-input').inputValue(),'Nháp còn giữ khi cuộn');
   if(width===390&&height===844)await page.screenshot({path:path.join(out,`chat-ai-mobile-${theme}.png`)});
   console.log(`PASS ${width}x${height} ${theme}: body=${Math.round(r.body.height)}, composer=${Math.round(r.form.height)}`);
  }
 }
 await page.setViewportSize({width:1440,height:900});
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 await page.locator('#chat-input').fill('Dòng một');await page.locator('#chat-input').press('Shift+Enter');
 assert.match(await page.locator('#chat-input').inputValue(),/Dòng một\n/);
 await page.locator('.prompt-library-trigger').click();
 await page.locator('.prompt-library-item').first().waitFor({state:'visible'});
 await page.locator('.prompt-library-item').first().click();
 assert.ok((await page.locator('#chat-input').inputValue()).length>10);
 assert.deepEqual(errors,[]);
 console.log('PASS: Shift+Enter, mẫu lệnh, không lỗi JS; chỉ dùng dữ liệu giả');
}finally{await browser?.close();server.kill();}
