import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const root=process.cwd(),out=path.join(root,'.runtime/chat-feedback-check');
await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 try{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(root+path.sep))throw Error('path');
  res.setHeader('Content-Type',file.endsWith('.css')?'text/css':'text/javascript');
  res.end(await readFile(file));
 }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
let browser;
try{
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1100,height:750}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/assets/chat-feedback.js');
 await page.setContent(`<link rel="stylesheet" href="${base}/assets/layout.css"><link rel="stylesheet" href="${base}/assets/usability.css"><link rel="stylesheet" href="${base}/assets/ui-polish.css"><body class="mach"><div class="workspace"><aside class="assistant open"><div class="assistant-body"><div class="assistant-welcome">Gợi ý thao tác tiếp theo</div><div class="welcome-prompts"><button>Mẫu lệnh</button></div><div class="chat-followup-list">Gợi ý tiếp</div><div class="assistant-message">Lịch sử cần giữ</div><div id="status"></div></div><div class="chat-compose"><div class="compose-box"><textarea id="chat-input"></textarea><button id="send">Gửi</button></div></div></aside></div><button id="outside">Ngoài chat</button></body>`);
 await page.evaluate(async base=>{
  const module=await import(base+'/assets/chat-feedback.js');
  window.feedback=module;
  module.mountChatFeedback(document.querySelector('.assistant'));
 },base);
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  await page.locator('#outside').focus();
  assert.equal(await page.locator('.welcome-prompts').isVisible(),true);
  await page.locator('#chat-input').focus();
  assert.equal(await page.locator('.welcome-prompts').isVisible(),false);
  assert.equal(await page.locator('.assistant-welcome').isVisible(),false);
  assert.equal(await page.locator('.assistant-message').isVisible(),true);
  await page.locator('#chat-input').fill('Nội dung nháp');
  await page.locator('#outside').focus();
  assert.equal(await page.locator('.chat-followup-list').isVisible(),false);
  // Cập nhật chat khi đang có nháp vẫn phải ẩn các gợi ý.
  await page.evaluate(()=>window.feedback.mountChatFeedback(document.querySelector('.assistant')));
  assert.equal(await page.locator('.welcome-prompts').isVisible(),false);
  await page.locator('#chat-input').fill('');await page.locator('#outside').focus();
  assert.equal(await page.locator('.welcome-prompts').isVisible(),true);
  await page.evaluate(()=>{
   document.querySelector('#status').innerHTML=window.feedback.chatLoadingHTML+' Đang xử lý…';
   window.feedback.mountChatFeedback(document.querySelector('.assistant'),{busy:true});
  });
  assert.equal(await page.locator('.assistant-body').getAttribute('aria-busy'),'true');
  assert.equal(await page.locator('.welcome-prompts').isVisible(),false);
  assert.equal(await page.locator('.chat-processing-spinner').evaluate(n=>getComputedStyle(n).animationName),'chat-processing-spin');
  await page.screenshot({path:path.join(out,theme+'-loading.png')});
  await page.evaluate(()=>{
   document.querySelector('#status').replaceChildren();
   window.feedback.mountChatFeedback(document.querySelector('.assistant'),{busy:false});
  });
  assert.equal(await page.locator('.assistant-body').getAttribute('aria-busy'),'false');
  assert.equal(await page.locator('.chat-processing-spinner').count(),0);
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>document.querySelector('#status').innerHTML=window.feedback.chatLoadingHTML);
 assert.equal(await page.locator('.chat-processing-spinner').evaluate(n=>getComputedStyle(n).animationName),'none');
 assert.deepEqual(errors,[]);
 console.log('PASS ẩn gợi ý khi focus/có nháp/đang chạy, giữ lịch sử, vòng xoay sáng/tối, kết thúc và reduced motion');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
