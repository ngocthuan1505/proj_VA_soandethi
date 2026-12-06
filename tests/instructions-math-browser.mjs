import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const root=process.cwd(),out=path.join(root,'.runtime/instructions-math-check');
await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 try{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(root+path.sep))throw Error('path');
  res.setHeader('Content-Type',file.endsWith('.css')?'text/css':/\.m?js$/.test(file)?'text/javascript':'application/octet-stream');
  res.end(await readFile(file));
 }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
let browser;
try{
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1100,height:400}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/core.js');
 const source=String.raw`Cho $\text{H}=1, \text{C}=12, \text{O}=16, \text{Na}=23$. Tổng điểm 10,0.`;
 await page.setContent(`<link rel="stylesheet" href="${base}/assets/katex/katex.min.css"><link rel="stylesheet" href="${base}/assets/paper.css"><style>body{margin:30px;background:white}.paper{padding:20px;--font-paper:"Times New Roman";width:940px}</style><article class="paper"><textarea class="instructions" rows="1"></textarea><button id="away">Xong</button></article>`);
 await page.evaluate(async({base,source})=>{
  const {mountInstructionMath}=await import(base+'/assets/paper-text.js');
  const paper=document.querySelector('.paper');paper.querySelector('textarea').value=source;
  mountInstructionMath(paper);mountInstructionMath(paper);
 },{base,source});
 const input=page.locator('textarea.instructions'),preview=page.locator('.instructions-preview');
 await assert.equal(await preview.count(),1);
 await preview.waitFor({state:'visible'});
 assert.equal(await input.isVisible(),false);
 assert.equal(await preview.locator('.katex').count(),1);
 assert.equal(await input.inputValue(),source);
 await page.screenshot({path:path.join(out,'rendered.png')});
 await preview.click();assert.equal(await input.isVisible(),true);
 assert.equal(await input.inputValue(),source);
 await input.fill(source+' Đã sửa.');await page.locator('#away').click();
 assert.equal(await input.isVisible(),false);
 assert.ok((await preview.innerText()).includes('Đã sửa.'));
 await preview.focus();await page.keyboard.press('Enter');
 assert.equal(await input.isVisible(),true);
 await input.fill('Chỉ văn bản <img src=x onerror=alert(1)>');await page.locator('#away').click();
 assert.equal(await preview.isVisible(),false);assert.equal(await input.isVisible(),true);
 assert.equal(await page.locator('.paper img').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS công thức hướng dẫn, sửa bằng chuột/bàn phím, giữ nguyên nguồn, văn bản thường và chống HTML injection');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
