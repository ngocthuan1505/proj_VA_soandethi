import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const root=process.cwd(),out=path.join(root,'.runtime/processing-details-check');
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
 const page=await browser.newPage({viewport:{width:1100,height:850}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/assets/processing-details.js');
 await page.setContent(`<link rel="stylesheet" href="${base}/assets/layout.css"><link rel="stylesheet" href="${base}/assets/usability.css"><style>body{margin:24px;background:#131f32;color:#e7eef9;--ink:#e7eef9;--ink-strong:#e7eef9;--ink-muted:#aabbd4;--brand:#63a5ff;--border:#35455f;--brand-soft:#233956}#host{max-width:460px;padding:16px;border:1px solid #35455f;border-radius:16px}</style><div id="host"></div>`);
 await page.evaluate(async base=>{
  const progress=await import(base+'/assets/processing-details.js');
  const solutions=await import(base+'/solution-progress.js');
  window.progress=progress;window.solutions=solutions;
  progress.mountProcessingDetails(document.querySelector('#host'));
  window.paint=update=>{
   solutions.setSolutionTask('fixture',update);
   document.querySelector('#host').innerHTML=solutions.solutionTaskHTML('fixture');
  };
  window.paint({events:[],title:'Giải chi tiết toàn bộ đề',running:true,current:4,total:10,completed:2,generated:2,failed:0,skipped:3,message:'Câu 4: Đang nhận lời giải từ AI.'});
 },base);
 const details=page.locator('.ai-progress-details'),summary=details.locator('summary');
 assert.equal(await details.getAttribute('open'),null);
 assert.ok((await summary.innerText()).includes('Đang xử lý câu 4'));
 const labelBox=await summary.locator('.ai-progress-label').boundingBox();
 const arrowBox=await summary.locator('.ai-progress-chevron').boundingBox();
 assert.ok(Math.abs(labelBox.y-arrowBox.y)<15,'Mũi tên nằm cạnh dòng trạng thái');

 assert.equal(await page.locator('.processing-event-list').isVisible(),false);
 await summary.click();await page.waitForTimeout(30);
 assert.equal(await page.locator('.processing-event-list').isVisible(),true);
 await page.evaluate(()=>window.paint({current:5,completed:3,generated:3,message:'Câu 5: Đang kiểm tra kết quả.'}));
 assert.equal(await details.getAttribute('open'),'');
 assert.ok((await summary.innerText()).includes('Đang xử lý câu 5'));
 assert.ok((await details.innerText()).includes('Câu 4: Đang nhận lời giải từ AI.'));
 assert.ok((await details.innerText()).includes('Câu 5: Đang kiểm tra kết quả.'));
 await page.screenshot({path:path.join(out,'expanded.png')});
 await summary.focus();await page.keyboard.press('Enter');await page.waitForTimeout(30);
 assert.equal(await details.getAttribute('open'),null);
 await page.evaluate(()=>window.paint({current:6,completed:4,message:'Câu 6: Đang xử lý <script>unsafe</script>'}));
 assert.equal(await details.getAttribute('open'),null);
 assert.equal(await page.locator('#host script').count(),0);
 await summary.click();await page.waitForTimeout(30);
 await page.evaluate(()=>window.paint({running:false,ready:true,message:'Đã hoàn tất. Chờ duyệt lời giải.'}));
 assert.equal(await details.getAttribute('open'),'');
 assert.equal(await details.locator('.chat-processing-spinner').count(),0);
 assert.equal(await page.locator('[data-action="preview-solution-task"]').isVisible(),true);
 await page.evaluate(()=>window.paint({events:[],running:true,ready:false,current:1,message:'Tác vụ mới'}));
 assert.equal(await details.getAttribute('open'),null);
 assert.deepEqual(errors,[]);
 console.log('PASS mũi tên mở/đóng, bàn phím, tiến độ câu thực, giữ lựa chọn qua cập nhật, lỗi/kết thúc và tác vụ mới');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
