import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {buildCommandList,filterCommands} from '../assets/command-palette.js';
import {blank,uid} from '../assets/ui/core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Tìm đề không dấu theo tên/môn/lớp, loại thùng rác và kiểm tra lại trước khi mở',()=>{
 const first={id:'first',title:'Đề giữa học kỳ',subject:'Toán',grade:'12',minutes:45,updated:10,questions:[{}]};
 const second={...first,id:'second',title:'Đạo hàm & ứng dụng',updated:20};
 const deleted={...first,id:'deleted',title:'Đề đã xóa',deletedAt:1};
 const state={exams:[first,second,deleted],trash:[{...first,id:'trash'}]},opened=[],messages=[];
 const ctx={getState:()=>state,exam:()=>first,flushEditor:()=>true,openExamInWorkspace:id=>opened.push(id),toast:text=>messages.push(text)};
 const all=buildCommandList(ctx),exams=all.filter(c=>c.kind==='exam');
 assert.deepEqual(exams.map(c=>c.id),['exam-second','exam-first']);
 for(const query of ['dao ham','ĐẠO HÀM','toan 12','Toán12','lop12']) assert.ok(filterCommands(all,query).some(c=>c.id==='exam-second'),query);
 assert.equal(filterCommands(all,'Toán12')[0].id,'exam-second');
 const result=exams[0];result.run();assert.deepEqual(opened,['second']);
 state.exams=state.exams.filter(e=>e.id!=='second');result.run();
 assert.deepEqual(opened,['second']);assert.match(messages[0],/không còn trong kho/);
 ctx.flushEditor=()=>false;exams[1].run();assert.deepEqual(opened,['second']);
 assert.ok(all.some(c=>c.id==='nav-matrix'));
});

test('Chrome: tìm và mở đề bằng Enter/click, giữ sửa chưa lưu và giới hạn DOM kết quả',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'examaker-exam-search-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try{
  const exams=Array.from({length:70},(_,i)=>{
   const e=blank(i===69?'Toán':'Vật lí');e.grade='12';e.title=i===69?'Đạo hàm & ứng dụng <img src=x>':`Đề ôn tập vật lí ${i+1}`;
   e.questions=[{id:uid(),v:1,type:'mcq',stem:'Tính $1+1$.',options:['1','2','3','4'],answer:1,answerKnown:true,points:1,explanation:''}];return e;
  });
  assert.equal((await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exams[0].id,exams,prefs:[]}})})).status,200);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');
  await page.locator('.stem-editor .tiptap').first().fill('Nội dung đang sửa trước khi tìm đề');
  await page.keyboard.press('Control+k');
  const input=page.locator('#mach-command-palette-input');await input.waitFor({state:'visible'});
  assert.ok(await page.locator('#mach-command-palette [data-cmd-item]').count()<=40);
  await input.fill('dao ham lop12');
  const target=page.locator(`[data-cmd-id="exam-${exams[69].id}"]`);await target.waitFor();
  assert.equal(await target.locator('img').count(),0);
  await page.keyboard.press('Enter');
  await page.waitForFunction(id=>document.querySelector('.workspace')?.dataset.examId===id,exams[69].id);
  assert.equal(await page.locator('.title-input').inputValue(),exams[69].title);
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  const saved=await(await fetch(base+'/api/kv?key=state')).json();
  assert.equal(saved.value.current,exams[69].id);
  assert.match(saved.value.exams[0].questions[0].stem,/Nội dung đang sửa trước khi tìm đề/);
  await page.locator('header.top .rail-icon-only[data-command-palette-trigger]').click();
  await input.fill('on tap vat li 1');
  await page.locator(`[data-cmd-id="exam-${exams[0].id}"]`).click();
  await page.waitForFunction(id=>document.querySelector('.workspace')?.dataset.examId===id,exams[0].id);
  await page.keyboard.press('Control+k');await input.fill('ma tran');
  assert.ok(await page.locator('[data-cmd-id="nav-matrix"]').isVisible());
  await input.fill('khongcotukhoanaokhop');
  assert.match(await page.locator('.cmd-empty').innerText(),/Không tìm thấy đề hoặc công cụ/);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
