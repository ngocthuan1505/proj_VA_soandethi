import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank} from '../assets/ui/core.js';
import {chromePath,dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const data=await mkdtemp(path.join(os.tmpdir(),'notebook-note-layout-'));
const server=await startWorkspaceServer(data);
let browser;
try {
 const exam={...blank('Toán'),id:'note-layout-exam',revision:1,title:'Kiểm tra ghi chú',
  docs:[{id:'empty-note',name:'Ghi chú mới',kind:'text',notebookNote:true,text:'',pages:[{number:1,text:''}],version:1}],
  assistantSources:[]};
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 const current=await (await page.request.get(`${server.base}/api/kv?key=state`)).json();
 const write=await page.request.put(`${server.base}/api/kv`,{headers:{Origin:server.base,'If-Match':String(current.revision??0)},
  data:{key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[],trash:[]}}});
 assert.ok(write.ok(),await write.text());
 await page.goto(`${server.base}/?view=workspace`,{waitUntil:'networkidle'});
 const row=page.locator('[data-source-row="empty-note"]');
 await row.waitFor();
 assert.equal(await page.locator('.notebook-group-title').count(),0);
 await page.evaluate(()=>{window.__headerBeforeSourceClick=document.querySelector('header.top');});
 const checkbox=row.locator('[data-note-source]');
 assert.ok(await checkbox.isEnabled());
 const clickStarted=Date.now();
 await checkbox.check();
 assert.ok(await checkbox.isChecked());
 assert.doesNotMatch(await page.locator('[data-notebook-count]').innerText(),/có nội dung/);
 assert.ok(await page.evaluate(()=>document.querySelector('header.top')===window.__headerBeforeSourceClick),
  'Selecting a source must not recreate the header');
 const clickMs=Date.now()-clickStarted;
 await page.waitForFunction(async()=>{
  const response=await fetch('/api/kv?key=state');
  const payload=await response.json();
  return payload.value?.exams?.find(exam=>exam.id==='note-layout-exam')?.assistantSources?.includes('empty-note');
 });
 await page.reload({waitUntil:'networkidle'});
 assert.ok(await page.locator('[data-note-source="empty-note"]').isChecked(),
  'Selection must survive saving and reload');
 await page.evaluate(()=>{window.__headerBeforeSourceClick=document.querySelector('header.top');});
 await page.locator('[data-note-all]').uncheck();
 assert.ok(await page.evaluate(()=>document.querySelector('header.top')===window.__headerBeforeSourceClick),
  'Select-all must not recreate the header');
 await page.locator('[data-note-all]').check();
 await row.locator('[data-note-open]').click();
 const note=page.locator('.notebook-note');
 await note.waitFor({state:'visible'});
 for(const width of [1280,1440]){
  await page.setViewportSize({width,height:720});
  const positions=await page.evaluate(()=>({
   note:document.querySelector('.notebook-note').getBoundingClientRect().toJSON(),
   toolbar:document.querySelector('.editor-toolbar')?.getBoundingClientRect().toJSON(),
   sidebar:document.querySelector('.workspace > .sidebar')?.getBoundingClientRect().toJSON(),
   workspace:document.querySelector('.workspace')?.getBoundingClientRect().toJSON(),
   noteToolbarOverflow:(()=>{const el=document.querySelector('.notebook-note-toolbar');return el.scrollWidth-el.clientWidth})(),
   noteRadius:getComputedStyle(document.querySelector('.notebook-note')).borderRadius,
   sidebarRadius:getComputedStyle(document.querySelector('.workspace > .sidebar')).borderRadius,
  }));
  const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  assert.ok(!overlaps(positions.note,positions.toolbar),`Note overlaps toolbar at ${width}`);
  // Ghi chú là thẻ nổi gọn ở góc phải dưới, không làm hẹp tờ đề.
  assert.ok(positions.note.width<=400,`Note too wide at ${width}: ${positions.note.width}`);
  assert.ok(positions.note.height<positions.sidebar.height,`Note should be shorter than the sidebar at ${width}`);
  assert.ok(positions.note.right<=width,`Note extends past the right edge at ${width}`);
  assert.ok(positions.note.bottom<=720,`Note extends below viewport at ${width}`);
  assert.ok(positions.noteToolbarOverflow<=1,`Note toolbar scrolls horizontally at ${width}`);
 }
 console.log(`PASS: source click ${clickMs}ms, persisted selection, stable header, note floats as a compact card without covering toolbar`);
} finally {await browser?.close();server.stop();}
