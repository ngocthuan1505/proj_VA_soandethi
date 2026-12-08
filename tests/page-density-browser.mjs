import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-teaching-'));
const {base,stop}=await startWorkspaceServer(data);
let browser;
try{
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(15000);await page.goto(base);await page.locator('.paper').waitFor();
 await page.evaluate(async()=>{const record=await(await fetch('/api/kv?key=state')).json(),state=record.value,e=state.exams[0],q=e.questions[0];e.questions=Array.from({length:8},(_,i)=>({...q,id:crypto.randomUUID(),type:'truefalse',rule:null,source:null,stem:'Câu dài '+(i+1)+'. '+('Nội dung bài toán cần đọc kỹ. '.repeat(13)),options:Array.from({length:4},(_,j)=>'Nhận định '+(j+1)+': '+('Nội dung nhận định cần đối chiếu và tính toán. '.repeat(11))),richDoc:null,optionDocs:[],explanation:''}));await fetch('/api/kv',{method:'PUT',headers:{'If-Match':String(record.revision),'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:state})});});
 await page.reload();await page.locator('.paper').waitFor();await page.waitForTimeout(1200);
 assert.equal(await page.locator('.question').count(),8);assert.equal(await page.locator('.option').count(),32);assert.ok(await page.locator('.question-continuation').count()>0);
 assert.equal(await page.locator('.oversize-page').count(),0);
 const pages=await page.locator('.document-page').count();const gaps=await page.locator('.page-content').evaluateAll(nodes=>nodes.slice(0,-1).map(n=>n.getBoundingClientRect().bottom-n.lastElementChild.getBoundingClientRect().bottom));assert.ok(gaps.every(gap=>gap<400),JSON.stringify(gaps));
 await page.locator('.question-continuation .option .tiptap').first().fill('Đã sửa nhận định tiếp trang');await page.waitForTimeout(800);await page.reload();await page.locator('.paper').waitFor();assert.ok((await page.locator('.paper').innerText()).includes('Đã sửa nhận định tiếp trang'));
 assert.deepEqual(errors,[]);console.log('PASS câu dài chia theo phần, không tràn trang, giữ đủ phương án và sửa/lưu; '+pages+' trang');
}finally{await browser?.close();stop();await rm(data,{recursive:true,force:true});}
