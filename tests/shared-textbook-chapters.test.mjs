import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

test('Chọn chương lấy toàn bộ trang backend, giữ trang tự sửa và không dựng lại bàn soạn',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'shared-chapters-'));
 const {base,stop}=await startQaFixtureServer(dir,{extraEnv:{MACH_TEAM_DATA_DIR:path.join(dir,'unused-team')}});let browser;
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage();await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  const result=await page.evaluate(async()=>{
   const {mountTextbookChapters}=await import('/assets/ui/textbook-chapters.js');
   const header=document.querySelector('header.top'),paper=document.querySelector('.paper');
   const root=document.createElement('section');document.body.append(root);
   const chapters=[{title:'Chương 2',pageStart:2,pageEnd:4}];
   const doc={id:'book',version:1,textbookId:'fixture',totalPages:4,chapters,pages:[{number:1,text:'Chương khác'},{number:3,text:'Bản sửa của giáo viên',teacherReviewed:true}]};
   const exam={docs:[doc],assistantSources:[]};let request,options;
   const done=new Promise((resolve,reject)=>{
    mountTextbookChapters({
     loadChapters:async(id,titles)=>{request={id,titles};return {chapters,sharedLibrary:true,selectedPages:[2,3,4],pages:[2,3,4].map(number=>({number,text:'Nội dung trang '+number,needsOCR:false,needsReview:false}))};},
     change:(_label,fn,opts)=>{try{fn(exam);options=opts;resolve();}catch(e){reject(e);}},
    },doc,root);
   });
   root.querySelector('input').checked=true;root.querySelector('button').click();await done;
   return {request,options,selected:exam.assistantSourcePages.book,pages:doc.pages,sameHeader:header===document.querySelector('header.top'),samePaper:paper===document.querySelector('.paper')};
  });
  assert.deepEqual(result.request,{id:'fixture',titles:['Chương 2']});
  assert.deepEqual(result.selected,[2,3,4]);assert.equal(result.pages.length,4);
  assert.equal(result.pages.find(p=>p.number===3).text,'Bản sửa của giáo viên');
  assert.equal(result.pages.find(p=>p.number===4).text,'Nội dung trang 4');
  assert.equal(result.options.sourceSelectionOnly,true);assert.equal(result.options.renderPage,'none');
  assert.ok(result.sameHeader&&result.samePaper);
 }finally{await browser?.close();await stop();}
});
