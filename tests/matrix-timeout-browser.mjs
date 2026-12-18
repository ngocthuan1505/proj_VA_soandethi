import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
const {base,stop}=await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'matrix-terminal-')));
let browser;
try{
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage();
 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 const exam={id:'11111111-1111-4111-8111-111111111111',subject:'Toán',grade:'10',revision:1,matrixConfirmed:true,questions:[],docs:[],assistantSources:[],matrix:[{topic:'Hàm số',targets:[2,0,0,0],type:'mcq',points:5}]};
 let terminal={jobId:'22222222-2222-4222-8222-222222222222',examId:exam.id,baseRevision:1,status:'early_stopped',partialQuestions:[{stem:'Câu đã kiểm thử',options:['A','B'],explanation:'Lời giải mẫu'}],passedCount:1,totalSlots:2};
 await page.route('**/api/status',r=>r.fulfill({json:{matrixPython:true,matrixAgent:true,localPoC:true,runBudget:{maxModelCalls:12,timeoutSeconds:120}}}));
 await page.route('**/proposals/latest',r=>r.fulfill({json:terminal}));
 await page.route('**/proposals/*/report',()=>{});
 await page.route('**/proposals/*/audit',r=>r.fulfill({status:500,json:{error:'Fixture unavailable audit'}}));
 const open=()=>page.evaluate(async exam=>{
  const {openMatrixSynthesis}=await import('/assets/ui/matrix-synthesis.js');
  await openMatrixSynthesis({exam:()=>exam,persist:async()=>{},toast:()=>{},icon:()=>'',getState:()=>({exams:[exam]}),modal:(title,html)=>{const d=document.querySelector('#dialog');d.innerHTML=html;if(!d.open)d.showModal();}});
 },exam);
 await open();
 assert.match(await page.locator('#matrix-preview').innerText(),/Câu đã kiểm thử/);
 assert.equal(await page.locator('#matrix-confirm-save').isDisabled(),true);
 assert.equal(await page.locator('#matrix-start').isEnabled(),true);
 assert.equal(await page.locator('#matrix-poll-retry').isHidden(),true);
 await page.evaluate(()=>document.querySelector('#dialog').close());
 terminal={...terminal,status:'failed',errorCode:'timeout',partialQuestions:null};
 await open();
 assert.match(await page.locator('#matrix-status').innerText(),/Đã hết thời gian/);
 assert.equal(await page.locator('#matrix-start').isEnabled(),true);
 assert.equal(await page.locator('#matrix-confirm-save').isDisabled(),true);
 console.log('PASS: partial/timeout terminal shown despite stalled report; incomplete result cannot save.');
}finally{await browser?.close();stop();}
