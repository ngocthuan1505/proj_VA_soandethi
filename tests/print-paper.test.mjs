import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {buildPrintableExamHTML,choosePrintOptionColumns,formatPrintOptionParts} from '../print-paper.js';
import {blank,uid} from '../core.js';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

function fixture(){
 const e=blank('Tiếng Anh');e.title='ĐỀ KIỂM TRA CUỐI HỌC KỲ I';e.school='TRƯỜNG THCS MINH HỌA';e.department='PHÒNG GIÁO DỤC VÀ ĐÀO TẠO';e.grade='9';e.minutes=60;e.academicYear='2026 – 2027';e.layout={font:'Times New Roman',fontSize:12,mcqLayout:'auto'};
 const doc=word=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:word.slice(0,2),marks:[{type:'underline'}]},{type:'text',text:word.slice(2)}]}]});
 const passage={passageId:'pronunciation',passageTitle:'Part 1. Pronunciation',passageText:'Write the letter A, B, C, or D on your answer sheet to indicate the word whose underlined part differs from the other three in pronunciation in each question.'};
 e.questions=Array.from({length:28},(_,i)=>({id:uid(),v:1,type:'mcq',stem:i<4?'':`I've never been on a school camping trip before. Could you tell me what ______?`,options:i<4?['chair','chef','child','lunch']:['bring','bringing','to bring','brought'],...(i<4?{optionDocs:['chair','chef','child','lunch'].map(doc),...passage}:{passageId:'grammar',passageTitle:'Part 2. Grammar, Vocabulary and Communication',passageText:'Write the letter A, B, C, or D on your answer sheet to indicate the best answer to each question.'}),answer:2,answerKnown:true,explanation:'SECRET_TEACHER_PRINT',solutionSteps:['Phân tích câu hỏi.', 'Đối chiếu đáp án.'],points:0.25}));
 e.questions.push({id:uid(),v:1,type:'short',stem:'Tính $I=\\int_0^1 x^2\\,dx$.',answer:0,answerText:'0',answerKnown:true,points:1,explanation:'SECRET_TEACHER_PRINT',solutionSteps:['Viết nguyên hàm.', 'Thay cận.']});
 return e;
}

test('Bản giấy giữ gạch chân, nhãn đáp án, LaTeX và không sửa/lộ dữ liệu học sinh',()=>{
 const e=fixture(),before=JSON.stringify(e);
 const student=buildPrintableExamHTML(e),teacher=buildPrintableExamHTML(e,{teacher:true});
 assert.equal(JSON.stringify(e),before);
 assert.ok(!student.includes('SECRET_TEACHER_PRINT'));
 assert.ok(teacher.includes('SECRET_TEACHER_PRINT'));
 assert.ok(student.includes('print-cols-4'));
 assert.match(student, /@page\s*\{[^}]*margin:\s*0;/);
 assert.match(student, /box-decoration-break:\s*clone/);
 assert.ok(student.includes('<u>ch</u>'));
 assert.equal((student.match(/Part 1. Pronunciation/g)||[]).length,1);
 assert.ok(!student.includes('PHẦN I.'));
 assert.ok(student.includes('katex'));
 assert.ok(teacher.includes('Đáp án: 0'));
 const richOnly={type:'mcq',richDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'image',attrs:{src:'/assets/fixture.png',alt:'Hình đề bài'}}]}]},optionDocs:[{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Chỉ có bản rich text'}]}]}]};
 const richHtml=buildPrintableExamHTML({...e,questions:[richOnly]});
 assert.ok(richHtml.includes('alt="Hình đề bài"'));
 assert.ok(richHtml.includes('Chỉ có bản rich text'));

 assert.equal(choosePrintOptionColumns({type:'truefalse',options:['A','B','C','D']}),1);
 assert.equal(choosePrintOptionColumns({type:'mcq',options:['a'.repeat(70),'B','C','D']}),1);
 const parts=formatPrintOptionParts('A. chair',null,'mcq',0);
 assert.equal(parts.prefix,'A.');assert.equal(parts.plainBody,'chair');
});

test('Chrome: In đề/Ctrl+P chỉ in bản giấy, chờ font, giữ dữ liệu và xuất PDF A4',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'exa-print-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser,release;
 const fontGate=new Promise(resolve=>{release=resolve;});
 try{
  const e=fixture();
  await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:e.id,exams:[e],prefs:[]}})});
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>{window.print=()=>{window.__paperPrintCalls=(window.__paperPrintCalls||0)+1;};});
  await page.route('**/assets/katex/fonts/**',async route=>{await fontGate;await route.continue();});
  await page.goto(base+'/#workspace');
  await page.locator('.menubar [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="print-exam"]').click();
  assert.equal(await page.locator('#dialog[open] .export-a4-preview-frame').count(),0);
  const frame=page.frameLocator('#exam-print-frame');
  await frame.locator('.print-exam-header').waitFor({state:'attached'});
  assert.equal(await frame.locator('body').evaluate(()=>window.__paperPrintCalls||0),0);
  release();
  await page.waitForFunction(()=>document.querySelector('#exam-print-frame')?.contentWindow?.__paperPrintCalls===1);
  assert.equal(await frame.locator('button,input,textarea,.assistant,.sidebar').count(),0);
  assert.ok(!(await page.locator('#exam-print-frame').getAttribute('srcdoc')).includes('SECRET_TEACHER_PRINT'));
  const positions=await frame.locator('.print-options').first().locator('.print-opt').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().top));
  assert.ok(Math.max(...positions)-Math.min(...positions)<2);
  const html=await page.locator('#exam-print-frame').getAttribute('srcdoc');
  const paper=await browser.newPage();await paper.setContent(html);await paper.evaluate(()=>document.fonts.ready);
  await paper.emulateMedia({media:'print'});
  assert.equal(await paper.locator('body').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await paper.locator('body').evaluate(n=>getComputedStyle(n).color),'rgb(0, 0, 0)');
  if(process.env.PRINT_PAPER_CAPTURE){
   await fs.mkdir(process.env.PRINT_PAPER_CAPTURE,{recursive:true});
   await paper.pdf({path:path.join(process.env.PRINT_PAPER_CAPTURE,'student-exam.pdf'),preferCSSPageSize:true,printBackground:false});
   await paper.setContent(buildPrintableExamHTML(e,{teacher:true,baseHref:base}));await paper.evaluate(()=>document.fonts.ready);
   await paper.pdf({path:path.join(process.env.PRINT_PAPER_CAPTURE,'teacher-exam.pdf'),preferCSSPageSize:true});
  }
  await paper.close();
  await page.locator('.menubar [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="print-exam"]').click();
  await page.waitForFunction(()=>document.querySelector('#exam-print-frame')?.contentWindow?.__paperPrintCalls===1);
  assert.equal(await page.locator('#dialog[open]').count(),0);
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  await page.keyboard.press('Control+p');
  await page.waitForFunction(()=>document.querySelector('#exam-print-frame')?.contentWindow?.__paperPrintCalls===1 && document.querySelector('#exam-print-frame')?.srcdoc.includes('SECRET_TEACHER_PRINT'));
  assert.deepEqual(errors,[]);
 }finally{release?.();await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
