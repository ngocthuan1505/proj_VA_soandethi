import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Lưu ma trận chỉ dựng workspace một lần và giữ một bước hoàn tác',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'matrix-one-render-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try {
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  const before=await(await page.request.get(base+'/api/kv?key=state')).json();
  const exam=before.value.exams.find(e=>e.id===before.value.current);
  await page.locator('.menubar [data-menu="view"]').click();
  await page.locator('.document-menu [data-action="matrix"]').click();
  await page.locator('#matrix-form').waitFor();
  await page.locator('#matrix-confirm').uncheck();
  await page.evaluate(()=>{
   window.matrixWorkspacePaints=0;
   window.matrixRenderObserver=new MutationObserver(records=>{
    for(const record of records) for(const node of record.addedNodes) if(node.nodeType===1&&node.matches?.('.workspace'))window.matrixWorkspacePaints++;
   });
   window.matrixRenderObserver.observe(document.getElementById('app'),{childList:true});
  });
  await page.locator('#matrix-form button[type="submit"]').click();
  await page.waitForFunction(()=>!document.querySelector('#dialog')?.open);
  const paints=await page.evaluate(()=>{window.matrixRenderObserver.disconnect();return window.matrixWorkspacePaints;});
  assert.equal(paints,1,'Không dựng một lần trong change rồi một lần sau đóng dialog');
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  const after=await(await page.request.get(base+'/api/kv?key=state')).json();
  const saved=after.value.exams.find(e=>e.id===exam.id);
  assert.equal(saved.undo.length,exam.undo.length+1);
  assert.equal(saved.matrixConfirmed,false);
  assert.deepEqual(saved.questions.map(q=>q.id),exam.questions.map(q=>q.id));
  assert.match(await page.locator('#toast').textContent(),/chưa xác nhận/);
  assert.deepEqual(errors,[]);
 } finally {await browser?.close();await stop();}
});

test('Tiêu đề mở rộng Xuất đề đổi màu chữ ngay khi chuyển theme',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'export-theme-text-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try {
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  await page.evaluate(()=>document.documentElement.dataset.theme='light');
  await page.locator('.menubar [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
  await page.locator('#export-header-disclosure').waitFor();
  const audit=await page.evaluate(()=>{
   const nodes=[...document.querySelectorAll('#dialog summary')];
   nodes.forEach(n=>getComputedStyle(n).color);
   document.documentElement.dataset.theme='dark';
   return nodes.map(n=>{
    const style=getComputedStyle(n),token=style.getPropertyValue(n.closest('.export-extra-formats')?'--ink-muted':'--ink').trim();
    const hex=token.replace('#','');
    const expected='rgb('+[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
    return {text:n.textContent,actual:style.color,expected};
   });
  });
  assert.ok(audit.length>0);
  for(const row of audit)assert.equal(row.actual,row.expected,row.text);
 } finally {await browser?.close();await stop();}
});
