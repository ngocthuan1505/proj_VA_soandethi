import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank,approveQuestion} from '../assets/ui/core.js';
import {ensureBlocks} from '../assets/ui/blocks.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Duyệt cả đề giữ câu bị từ chối, dấu duyệt cũ và hoàn tác đúng',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'workflow-approval-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try{
  const exam=blank('Toán');
  exam.questions=['old','rejected','draft'].map((id,i)=>({id,v:1,type:'mcq',topic:'Số học',level:0,stem:`Giá trị ${i}+1?`,options:['1','2','3','4'],answer:i,answerKnown:true,points:1,approvalStatus:id==='rejected'?'rejected':'draft'}));
  approveQuestion(exam.questions[0],123456);
  ensureBlocks(exam);
  const saved=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});
  assert.equal(saved.status,200);
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1600,height:900}});
  await page.goto(base+'/#workspace');await page.locator('#workflow-status-select').selectOption('approved');
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  const load=async()=>{const state=await(await fetch(base+'/api/kv?key=state')).json();return state.value.exams.find(e=>e.id===exam.id);};
  const approved=await load();
  assert.equal(approved.workflowStatus,'approved');
  assert.equal(approved.questions[0].approval.at,123456);
  assert.equal(approved.questions[1].approvalStatus,'rejected');
  assert.equal(approved.questions[1].approval,undefined);
  assert.equal(approved.questions[2].approval.version,1);
  assert.equal(approved.questions[2].approvalStatus,'approved');
  await page.locator('.editor-toolbar [data-action="undo"]').click();
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
  const undone=await load();
  assert.equal(undone.workflowStatus,exam.workflowStatus);
  assert.deepEqual(undone.questions,exam.questions);
 }finally{await browser?.close();await stop();await rm(dir,{recursive:true,force:true});}
});
