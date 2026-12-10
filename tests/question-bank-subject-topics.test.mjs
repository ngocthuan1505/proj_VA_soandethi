import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: chủ đề lọc theo môn, bỏ chủ đề cũ khi đổi môn và trả đủ khi chọn tất cả',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'exa-bank-topics-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try{
  for(const [subject,topic] of [['Lịch sử','Cách mạng tháng Tám'],['Lịch sử','Lịch sử thế giới'],['Toán','Đạo hàm'],['Toán','Hàm số']]) {
   const response=await fetch(base+'/api/question-bank',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({subject,grade:'12',topic,question:{type:'mcq',stem:`Câu hỏi về ${topic}?`,options:['A','B','C','D'],answer:0,points:0.25}})});
   assert.equal(response.status,201);
  }
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="question-bank"]').click();
  const subject=page.locator('#qbank-subject'),topic=page.locator('#qbank-topic');
  await page.waitForFunction(()=>document.querySelectorAll('#qbank-subject option').length===3);
  await subject.selectOption('Lịch sử',{force:true});
  await page.waitForFunction(()=>[...document.querySelectorAll('#qbank-topic option')].some(n=>n.value==='Cách mạng tháng Tám'));
  assert.deepEqual(await topic.locator('option').evaluateAll(ns=>ns.map(n=>n.value)),['','Cách mạng tháng Tám','Lịch sử thế giới']);
  await topic.selectOption('Cách mạng tháng Tám',{force:true});
  await page.waitForFunction(()=>document.querySelector('#qbank-count')?.textContent.includes('1 / 1'));
  await subject.selectOption('Toán',{force:true});
  await page.waitForFunction(()=>[...document.querySelectorAll('#qbank-topic option')].some(n=>n.value==='Đạo hàm'));
  assert.equal(await topic.inputValue(),'');
  assert.deepEqual(await topic.locator('option').evaluateAll(ns=>ns.map(n=>n.value)),['','Đạo hàm','Hàm số']);
  await page.waitForFunction(()=>document.querySelector('#qbank-count')?.textContent.includes('2 / 2'));
  await subject.selectOption('',{force:true});
  await page.waitForFunction(()=>document.querySelectorAll('#qbank-topic option').length===5);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
