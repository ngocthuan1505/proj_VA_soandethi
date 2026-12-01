import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';

/** Kiểm tra giấy soạn đề hoạt động liền mạch như Google Docs và chip trích nguồn kiểu NotebookLM. */
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'mach-paperflow-'));
const port=44000+Math.floor(Math.random()*1000);
const base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
const activeId=page=>page.evaluate(()=>document.activeElement?.closest?.('.stem-editor,.rich-field-editor')?.dataset.editorKey||null);
try{
 for(let i=0;i<80;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1260,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);
 await page.locator('.paper-scroll .paper').waitFor();
 await page.waitForTimeout(800);
 const dom=await page.evaluate(()=>({
  questions:document.querySelectorAll('.paper .question').length,
  actions:document.querySelectorAll('.paper .q-actions').length,
  status:document.querySelectorAll('.paper .q-status').length,
  citations:document.querySelectorAll('.paper .question-citations').length,
  slots:document.querySelectorAll('.paper .stem-editor').length,
  answerBtnsInStudent:document.querySelectorAll('.paper .option-answer-btn').length,
  answerLabelsInStudent:document.querySelectorAll('.paper .option-answer-label').length,
  correctHighlightInStudent:document.querySelectorAll('.paper .option.is-correct-option').length}));
 console.log('DOM',JSON.stringify(dom));
 assert.equal(dom.actions,0,'không còn thanh công cụ trên câu hỏi');
 assert.equal(dom.status,0,'không còn nhãn trạng thái trên câu hỏi');
 assert.equal(dom.answerBtnsInStudent,0,'phần Đề không có nút chuyển đáp án');
 assert.equal(dom.correctHighlightInStudent,0,'phần Đề không tô xanh đáp án đúng');
 assert.ok(dom.answerLabelsInStudent>=1,'phần Đề vẫn giữ ký hiệu A/B/C/D');
 if(dom.questions){
  assert.ok(dom.citations>=1,'mỗi câu có vùng trích nguồn');
  console.log('PASS giấy sạch: chỉ giữ trích nguồn');
 }
 if(dom.slots>=2){
  const first=page.locator('.paper .stem-editor').first();
  await first.scrollIntoViewIfNeeded();await first.click();
  await page.waitForSelector('.paper .stem-editor .ProseMirror:focus',{timeout:3000}).catch(()=>{});
  const k1=await activeId(page);
  await page.keyboard.press('Control+End');
  let k2=k1;for(let i=0;i<8&&k2===k1;i++){await page.keyboard.press('ArrowDown');await page.waitForTimeout(60);k2=await activeId(page);}
  console.log('ARROW',k1,'->',k2);
  assert.ok(k1&&k2&&k1!==k2,'ArrowDown ở dòng cuối nhảy sang ô kế tiếp');
  let k3=k2;for(let i=0;i<8&&k3===k2;i++){await page.keyboard.press('ArrowUp');await page.waitForTimeout(60);k3=await activeId(page);}
  assert.ok(k3&&k3!==k2,'ArrowUp ở dòng đầu quay lại ô trước');
  console.log('PASS mũi tên lên/xuống đi xuyên các câu');
  // Enter tạo dòng trống, Backspace xoá dòng trống và chữ không bị mất.
  await first.click();await page.keyboard.press('Control+End');
  const before=await first.innerText();
  await page.keyboard.press('Enter');await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  assert.equal((await first.innerText()).trim(),before.trim(),'Backspace xoá dòng trống');
  // Backspace ở đầu câu 2 thu gọn khoảng cách lên trên, Enter ở đầu câu khôi phục lại.
  const second=page.locator('.paper .stem-editor').nth(1);
  if(await second.count()){
   await second.scrollIntoViewIfNeeded();await second.click();
   const expectedKey=await second.getAttribute('data-editor-key');
   await page.keyboard.press('Control+Home');
   await page.waitForFunction(key=>{
    const selection=document.getSelection();
    const editor=document.activeElement?.closest('.stem-editor');
    return editor?.dataset.editorKey===key&&selection?.isCollapsed&&selection.anchorOffset===0;
   },expectedKey);
   await page.keyboard.press('Backspace');
   await page.waitForTimeout(150);
   const compact1=await page.locator('.paper .question').nth(1).evaluate(el=>el.classList.contains('is-compact-top'));
   assert.ok(compact1,'Backspace ở đầu câu 2 thu gọn khoảng cách');
   await page.keyboard.press('Enter');await page.waitForTimeout(150);
   const compact2=await page.locator('.paper .question').nth(1).evaluate(el=>el.classList.contains('is-compact-top'));
   assert.ok(!compact2,'Enter ở đầu câu khôi phục khoảng cách');
  }
  console.log('PASS Enter/Backspace dòng trống & thu gọn khoảng cách');
 }
 // Popover trích nguồn kiểu NotebookLM: rê chuột mở, Escape đóng, bấm thì ghim.
 const chip=page.locator('.paper .citation-chip').first();
 if(await chip.count()){
  await chip.scrollIntoViewIfNeeded();await chip.hover();
  const pop=page.locator('.citation-popover');
  await pop.waitFor({state:'visible',timeout:3000});
  const info=await pop.evaluate(el=>({title:el.querySelector('.citation-popover-title')?.textContent.trim(),action:el.querySelector('[data-action="citation-open-source"]')?.textContent.trim(),bg:getComputedStyle(el).backgroundColor,r:el.getBoundingClientRect().toJSON(),vw:innerWidth}));
  console.log('POPOVER',JSON.stringify(info));
  assert.ok(info.title,'popover có tiêu đề nguồn');
  assert.equal(info.action,'Xem nguồn');
  assert.ok(info.r.left>=0&&info.r.right<=info.vw,'popover nằm trong màn hình');
  await page.screenshot({path:path.join(data,'citation-popover.png')});
  await page.keyboard.press('Escape');
  await pop.waitFor({state:'hidden',timeout:2000});
  await chip.click();await pop.waitFor({state:'visible',timeout:2000});
  await page.mouse.move(5,5);await page.waitForTimeout(400);
  assert.ok(await pop.isVisible(),'bấm chip thì popover được ghim');
  await page.locator('.citation-popover [data-action="citation-open-source"]').click();
  await page.waitForTimeout(400);
  assert.ok(await pop.isHidden(),'Xem nguồn đóng popover');
  console.log('PASS popover trích nguồn: rê chuột, Escape, ghim, Xem nguồn');
  await page.keyboard.press('Escape');await page.evaluate(()=>document.querySelector('#dialog')?.open&&document.querySelector('#dialog').close());
  // Mobile 390px: popover trích nguồn vẫn nằm gọn trong màn hình.
  await page.setViewportSize({width:390,height:844});
  await chip.scrollIntoViewIfNeeded();await chip.click();await pop.waitFor({state:'visible',timeout:2000});
  const mRect=await pop.evaluate(el=>({r:el.getBoundingClientRect().toJSON(),vw:innerWidth}));
  assert.ok(mRect.r.left>=0&&mRect.r.right<=mRect.vw,'popover mobile nằm trong màn hình');
  await page.keyboard.press('Escape');await page.setViewportSize({width:1260,height:900});
 }
 // Câu mới chưa có nguồn: "Chưa gắn nguồn" mở form gắn đúng câu đó.
 await page.reload();await page.locator('.paper-scroll .paper').waitFor();await page.waitForTimeout(600);
 // Tạo câu mới (chưa gắn nguồn) bằng nút thêm câu ngay trên giấy.
 const addBtn=page.locator('.paper .add-question[data-action]').first();
 console.log('ADD',await addBtn.count(),await addBtn.getAttribute('data-action').catch(()=>null));
 await addBtn.scrollIntoViewIfNeeded();await addBtn.click({timeout:5000});
 await page.waitForTimeout(500);
 const empty=page.locator('.paper .source-link-empty').last();
 if(await empty.count()){
  const qid=await empty.getAttribute('data-id');
  await empty.scrollIntoViewIfNeeded();await empty.click();
  const form=page.locator('#dialog[open] #quick-attach-source-form');
  await form.waitFor({timeout:3000});
  assert.equal(await form.getAttribute('data-id'),qid,'form gắn nguồn đúng câu được bấm');
  await form.locator('[name="location"]').fill('Trang 1');
  await form.locator('[name="quote"]').fill('Đoạn trích kiểm thử');
  await form.locator('button[type="submit"]').click();
  await page.waitForTimeout(500);
  const chips=await page.locator(`.paper [data-q-citations="${qid}"] .citation-chip`).count();
  assert.ok(chips>=1,'sau khi gắn nguồn, câu hiện chip trích dẫn');
  console.log('PASS gắn nguồn nhanh cho câu chưa có nguồn');
 }else console.log('SKIP không tạo được câu chưa có nguồn');
 const shot=path.join(data,'paper-flow.png');await page.screenshot({path:shot});console.log('SCREENSHOT',shot);
 assert.deepEqual(errors,[],'không có lỗi JS');
 console.log('PASS không lỗi JS');
}finally{await browser?.close();server.kill();}
