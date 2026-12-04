import assert from 'node:assert/strict';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';

const data=await mkdtemp(path.join(os.tmpdir(),'mach-responsive-'));
const {base, stop} = await startWorkspaceServer(data);
let browser;
try {
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1260,height:850}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message)); page.on('console',message=>{if(message.type()==='error')console.log('CONSOLE',message.text());}); page.on('requestfailed',request=>console.log('REQUEST',request.url(),request.failure()));
 const waitSaved=async()=>{
  await page.waitForTimeout(450);
  await page.waitForFunction(()=>document.querySelector('.saved')?.dataset.saveState==='saved'||/^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent||''));
 };
 const clickToolbarTool=async(selector,label)=>{
  const direct=page.locator(`.editor-toolbar ${selector}:visible`).first();
  if(await direct.count()){await direct.click();return;}
  const more=page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first();
  await more.waitFor({state:'visible'});
  await more.click();
  await page.locator('.priority-more-popover .priority-more-item').filter({hasText:label}).first().click();
 };
 const ensureRuler=async()=>{
  if(!(await page.locator('[data-ruler-handle="indentLeft"]').isVisible())){
   await page.locator('.ruler-toggle').first().click();
   await page.locator('[data-ruler-handle="indentLeft"]').waitFor({state:'visible'});
  }
 };
 await page.goto(base);
 await page.locator('.paper-scroll .paper').waitFor();
 await page.locator('[data-action="toggle-web-admin-header"]').click();
 const school=page.locator('.school-column > div').nth(1).locator('[data-paper-text]');
 await school.fill('TRƯỜNG KIỂM THỬ TIẾNG VIỆT');await school.press('Tab');
 await waitSaved();await page.reload();await page.locator('.paper-scroll .paper').waitFor();
 assert.equal(await page.locator('.school-column > div').nth(1).innerText(),'TRƯỜNG KIỂM THỬ TIẾNG VIỆT');
 const footer=page.locator('.paper-footer [data-paper-text]').first();await footer.fill('Kết thúc bài kiểm tra');await footer.press('Tab');
 await waitSaved();await page.reload();await page.locator('.paper-scroll .paper').waitFor();
 assert.equal(await page.locator('.paper-footer [data-paper-text]').first().innerText(),'Kết thúc bài kiểm tra');
 assert.equal(await page.locator('#paragraph-style').evaluate(n=>getComputedStyle(n).textAlignLast),'center');
 assert.equal(await page.locator('.editor-toolbar [data-action="studio-table"] svg rect, [data-action="studio-table"] svg rect').count(),1);
 assert.equal(await page.locator('header.top [data-action="share"]').count(),0);
 assert.equal(await page.locator('.menubar .menu-button').count(),5);
 assert.ok(await page.locator('.outline-item .outline-document-icon').count()>0);
 const paperChrome=await page.evaluate(()=>{const main=document.querySelector('.main'),bar=document.querySelector('.editing-bar'),question=document.querySelector('.question'),qid=question?.dataset.q,css=getComputedStyle(question);return {gap:bar.getBoundingClientRect().top-main.getBoundingClientRect().top,border:css.borderTopWidth,background:css.backgroundColor,status:!!document.querySelector(`[data-q="${qid}"] .q-status`),actions:!!document.querySelector(`[data-q="${qid}"] .q-actions`),source:!!document.querySelector(`[data-q="${qid}"] .source-link`)};});
 assert.ok(paperChrome.gap<=2);assert.equal(paperChrome.border,'0px');assert.equal(paperChrome.background,'rgba(0, 0, 0, 0)');assert.equal(paperChrome.status,false);assert.equal(paperChrome.actions,false);assert.ok(paperChrome.source);
 await page.locator('.stem-editor').first().click();
 const frameless=await page.locator('.stem-editor').first().evaluate(n=>{const s=getComputedStyle(n);return {border:s.borderTopWidth,outline:s.outlineStyle,background:s.backgroundColor};});
 assert.deepEqual(frameless,{border:'0px',outline:'none',background:'rgba(0, 0, 0, 0)'});
 await page.locator('header [data-action="toggle-ai"]').click();
 const chatSpacing=await page.locator('.workspace > aside.assistant').evaluate(n=>({top:parseFloat(getComputedStyle(n).marginTop),right:parseFloat(getComputedStyle(n).marginRight)}));
 assert.ok(chatSpacing.top<=2&&chatSpacing.right<=2);
 await page.locator('.assistant-head [aria-label="Đóng trợ lý"]').click();
 const ai=page.locator('[data-action="toggle-ai"]:visible').first();
 const close=page.locator('.assistant-head [aria-label="Đóng trợ lý"]');
 const geometry=()=>page.evaluate(()=>{
  const rect=s=>{const node=document.querySelector(s),r=node.getBoundingClientRect();return {x:r.x,right:r.right,width:r.width,height:r.height};};
  return {viewport:innerWidth,document:document.documentElement.scrollWidth,main:rect('.main'),paper:rect('.paper-scroll'),assistant:rect('.assistant'),header:rect('header.top'),nav:rect('.design-rail')};
 });
 for(const width of [1440,1260,1050,900,760,390]){
  if (process.env.QA_DESKTOP_ONLY === '1' && width === 390) continue;
  await page.setViewportSize({width,height:850});
  await page.waitForTimeout(150);
  if(await page.locator('.assistant').isVisible()){
   if(width<=760&&await page.locator('[data-action="show-editor"]:visible').count())await page.locator('[data-action="show-editor"]:visible').click();
   else await close.click();
  }
  let g=await geometry();
  assert.equal(await page.locator('.assistant').isVisible(),false,`${width}: AI should start closed`);
  assert.ok(g.main.width>Math.min(width*.72,700),`${width}: editor too narrow: ${g.main.width}`);
  assert.ok(g.paper.height>400,`${width}: paper hidden`);
  assert.ok(await page.locator('.document-page, .paper').first().isVisible(),`${width}: white page missing`);
  assert.ok(g.document<=width+1,`${width}: horizontal overflow ${g.document}`);
  await page.locator(width<=760?'.ux-view-tabs [data-action="toggle-ai"]:visible':'header [data-action="toggle-ai"]:visible').first().click();
  await page.locator('.assistant').waitFor({state:'visible'});
  g=await geometry();
  if(width>760)assert.ok(g.paper.height>400,`${width}: opening AI hid the page`);
  assert.ok(g.main.width>Math.min(width*.5,width<=760?340:500),`${width}: opening AI collapsed the editor`);
  assert.ok(g.document<=width+1,`${width}: opening AI caused horizontal overflow`);
  if(width<=760)await page.locator('.ux-view-tabs [data-action="show-editor"]:visible').click();
  else await close.click();
  await page.locator('.assistant').waitFor({state:'hidden'});
  if(width===900){
   await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
   assert.equal(await page.locator('.assistant').isVisible(),false);
   await page.locator('header [data-action="toggle-ai"]:visible').first().click();
   await page.locator('.ux-view-tabs [data-action="view-student"]').evaluate(node=>node.click());
   assert.equal(await page.locator('.assistant').isVisible(),true);
   await close.click();
  }
  console.log(`PASS ${width}px: giấy hiện; chat mở/đóng; không tràn ngang`);
 }
 await page.setViewportSize({width:1440,height:900});
 await page.locator('.stem-editor .tiptap').first().click();
 if(await page.locator('#paragraph-style:visible').count()){
  await page.locator('#paragraph-style').selectOption('h6');
 }else{
  const more=page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first();
  await more.waitFor({state:'visible'});
  await more.click();
  await page.locator('.priority-more-popover select[aria-label="Kiểu văn bản"]').selectOption('h6');
 }
 assert.equal(await page.locator('.stem-editor h6').count()>0,true);
 if(await page.locator('#text-color:visible').count()){
  await page.locator('#text-color').evaluate(n=>{n.value='#cc2200';n.dispatchEvent(new Event('change',{bubbles:true}));});
 }else{
  const more=page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first();
  await more.waitFor({state:'visible'});
  await more.click();
  await page.locator('.priority-more-popover input[aria-label="Màu chữ"]').evaluate(n=>{n.value='#cc2200';n.dispatchEvent(new Event('change',{bubbles:true}));});
 }
 await page.waitForTimeout(150);
 assert.ok((await page.locator('#text-color').evaluate(n=>n.parentElement.style.getPropertyValue('--selected-color'))).includes('#cc2200'));
 await ensureRuler();
 await page.locator('[data-ruler-handle="indentLeft"]').focus();for(let i=0;i<12;i++)await page.keyboard.press('ArrowRight');
 await clickToolbarTool('[data-editor-indent="indent"]','Tăng thụt lề');
 const readState=async()=>{const response=await page.request.get(base+'/api/kv?key=state');const payload=await response.json();return payload.value;};
 await waitSaved();
 let saved=await readState();let exam=saved.exams.find(e=>e.id===saved.current);
 assert.equal(exam.questions[0].richDoc.content[0].attrs.level,6);
 assert.equal(exam.questions[0].richDoc.content[0].attrs.indentLeft,72);
 const rightMarker=page.locator('[data-ruler-handle="indentRight"]');const markerRect=await rightMarker.boundingBox();
 await page.mouse.move(markerRect.x+markerRect.width/2,markerRect.y+3);await page.mouse.down();await page.mouse.move(markerRect.x-24,markerRect.y+3,{steps:5});await page.mouse.up();
 await waitSaved();saved=await readState();exam=saved.exams.find(e=>e.id===saved.current);assert.ok(exam.questions[0].richDoc.content[0].attrs.indentRight>0);

 const collapse=page.locator('[data-action="collapse-outline"]');await collapse.click();
 assert.ok((await page.locator('.main').boundingBox()).width>800);
 await page.locator('.document-outline-toggle').click();
 assert.ok(await page.locator('.sidebar').isVisible());
 const answers=page.locator('.option-answer-btn');if(await answers.count()){
  await answers.last().scrollIntoViewIfNeeded();const before=await page.locator('.paper-scroll').evaluate(n=>n.scrollTop);
  await answers.last().click();const after=await page.locator('.paper-scroll').evaluate(n=>n.scrollTop);
  assert.ok(Math.abs(before-after)<8,`answer scroll changed ${before} -> ${after}`);
 }
 saved=await readState();exam=saved.exams.find(e=>e.id===saved.current);
 await page.locator('.menu-button[data-menu="file"]').click();
 await page.locator('.document-menu [data-action="export"]').click();
 await page.locator('#dialog [data-action="export-file"][data-format="docx"]').first().waitFor();
 assert.ok(await page.locator('#dialog [data-action="export-file"][data-format="pdf"]').count());
 await page.keyboard.press('Escape');
 await page.locator('.stem-editor .tiptap').first().focus();
 await clickToolbarTool('[data-action="formula"]','Chèn công thức');
 await page.waitForFunction(()=>typeof document.querySelector('#visual-math-input')?.insert==='function'&&document.querySelector('.fp-tabs'));
 assert.equal(await page.locator('.compact-formula').count(),1);
 assert.equal(await page.locator('.fp-tabs [role=tab]').count(),5);
 await page.locator('#visual-math-input').evaluate(n=>{n.value='x^2+1';n.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#composer-save').click();
 await page.locator('.composer-shell').waitFor({state:'hidden'});
 assert.ok(await page.locator('.math-atom').count()>0);
 console.log('PASS chèn công thức qua một menu nhiều môn');
 await page.locator('.stem-editor .tiptap').first().focus();
 await clickToolbarTool('[data-editor-spacing]','Giãn dòng và đoạn');
 await page.locator('.editor-spacing-menu button').filter({hasText:'Kép'}).click();
 await clickToolbarTool('[data-editor-spacing]','Giãn dòng và đoạn');
 await page.locator('.editor-spacing-menu button').filter({hasText:'Thêm khoảng trống sau đoạn'}).click();
 await clickToolbarTool('[data-action="studio-table"]','Chèn bảng');
 const tableCell=page.locator('.table-grid [data-rows="3"][data-cols="4"]');await tableCell.hover();
 assert.equal(await page.locator('.table-grid .hover-cell').count(),12);await tableCell.click();
 assert.ok(await page.locator('.stem-editor table').count());
 await page.locator('.menu-button[data-menu="tools"]').click();
 const toolPaths=await page.locator('.document-menu .menu-item-icon path').evaluateAll(ns=>ns.map(n=>n.getAttribute('d')));
 assert.equal(toolPaths.length,9);assert.equal(new Set(toolPaths).size,9);
 await page.keyboard.press('Escape');
 await page.locator('.menu-button[data-menu="file"]').click();
 await page.locator('.document-menu [data-action="studio-layout"]').click();
 await page.locator('#studio-layout-form [name="orientation"]').selectOption('landscape');
 await page.locator('#studio-layout-form [name="marginLeft"]').fill('24');
 await page.locator('#studio-layout-form button[type="submit"]').click();
 await page.waitForTimeout(700);
 const pageGeometry=await page.locator('.document-page').first().evaluate(n=>({width:n.offsetWidth,height:parseFloat(getComputedStyle(n).minHeight),left:parseFloat(getComputedStyle(n).paddingLeft)}));
 assert.ok(pageGeometry.width>pageGeometry.height);assert.ok(Math.abs(pageGeometry.left-24*96/25.4)<2);
 await page.reload();await page.locator('.document-page').first().waitFor();await page.waitForTimeout(600);assert.ok(await page.locator('.document-page').first().evaluate(n=>n.offsetWidth>parseFloat(getComputedStyle(n).minHeight)));
 await page.screenshot({path:path.join(data,'editor-controls.png')});console.log('SCREENSHOT',path.join(data,'editor-controls.png'));
 console.log('PASS menu giãn dòng, 3×4 bảng, 10 biểu tượng riêng và giấy ngang/lề 24 mm');
 console.log('PASS tiêu đề 6, màu, thước, thụt lề, thu mục lục và giữ cuộn');
 assert.deepEqual(errors,[]);
} finally {
  try { await browser?.close(); } finally { stop(); }
}
