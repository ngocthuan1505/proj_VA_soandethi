import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
import {blank} from '../core.js';
import {prepareClonedSharedExam,sanitizeClonedExam} from '../sharing.js';
import {textbookAssetUrl} from '../textbook-catalog.js';
import {sourceImportHTML} from '../source-import.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=dependency('playwright-core');

test('sharing.js prepareClonedSharedExam & sanitizeClonedExam: remap ID/audio, giữ answersIncluded, xóa trường riêng tư',()=>{
 const sourceExam={
  id:'exam-src-1',
  title:'Đề chia sẻ Wave 6',
  subject:'Toán',
  grade:'10',
  minutes:45,
  revision:7,
  workflowStatus:'approved',
  assistantSources:['doc-secret-1'],
  assistantSourcePages:{'doc-secret-1':[1,2]},
  sourceSendConsent:true,
  aiConsent:true,
  docs:[{id:'doc-secret-1',name:'Tài liệu nội bộ.pdf',text:'bí mật'}],
  data:[{id:'data-src-1',label:'A',value:10}],
  audio:{fileId:'aud_top_1',filename:'top.wav',mimeType:'audio/wav',maxPlays:2},
  passages:[
   {id:'p-custom-1',title:'Ngữ liệu 1',text:'Đoạn trích 1',audio:{fileId:'aud_pass_1',filename:'p.wav',mimeType:'audio/wav',maxPlays:2}},
   {id:'exam-listening',title:'Phần nghe chung',text:'Audio chung',audio:{fileId:'aud_listen_1',filename:'l.wav',mimeType:'audio/wav',maxPlays:2}},
  ],
  questions:[
   {
    id:'q-src-1',
    type:'mcq',
    stem:'Câu 1?',
    options:['A','B','C','D'],
    answer:2,
    answerKnown:true,
    passageId:'p-custom-1',
    formulas:[{id:'f-src-1',latex:'x^2'}],
    images:[{id:'im-src-1',data:'data:image/png;base64,iVBORw0KGgo=',caption:'Hình 1'}],
    rubric:[{id:'rb-src-1',text:'Bước 1',points:1}],
    audio:{fileId:'aud_q_1',filename:'q.wav',mimeType:'audio/wav',maxPlays:1},
    source:{docId:'doc-secret-1',page:1},
    sourceCitation:{quote:'bí mật'},
    fromStudioArtifactId:'art-secret-1',
   },
   {
    id:'q-src-2',
    type:'truefalse',
    stem:'Câu 2?',
    options:['Ý a','Ý b','Ý c','Ý d'],
    answer:null,
    answerKnown:true,
    truthValues:[true,false,true,false],
    passageId:'exam-listening',
   },
   {
    id:'q-src-3',
    type:'short',
    stem:'Câu 3?',
    options:[],
    answer:null,
    answerKnown:true,
    answerText:'42',
   },
   {
    id:'q-src-4',
    type:'truefalse',
    stem:'Câu 4 chưa chốt?',
    options:['a','b','c','d'],
    answer:null,
    answerKnown:false,
   },
   {
    id:'q-src-5',
    type:'short',
    stem:'Câu 5 chưa chốt?',
    options:[],
    answer:null,
    answerKnown:false,
   },
  ],
 };
 const filesMap={
  aud_top_1:'data:audio/wav;base64,dG9w',
  aud_pass_1:'data:audio/wav;base64,cGFzcw==',
  aud_listen_1:'data:audio/wav;base64,bGlzdGVu',
  aud_q_1:'data:audio/wav;base64,cTE=',
 };

 const withAns=prepareClonedSharedExam(sourceExam,filesMap,{answersIncluded:true});
 const ex=withAns.exam;
 assert.notEqual(ex.id,sourceExam.id);
 assert.equal(ex.revision,1);
 assert.equal(ex.workflowStatus,'draft');
 assert.equal('assistantSources' in ex,false);
 assert.equal('assistantSourcePages' in ex,false);
 assert.equal('sourceSendConsent' in ex,false);
 assert.equal('aiConsent' in ex,false);
 assert.deepEqual(ex.docs,[]);

 assert.notEqual(ex.data[0].id,'data-src-1');
 assert.notEqual(ex.passages[0].id,'p-custom-1');
 assert.equal(ex.passages[1].id,'exam-listening');
 assert.equal(ex.questions[0].passageId,ex.passages[0].id);
 assert.equal(ex.questions[1].passageId,'exam-listening');

 assert.notEqual(ex.questions[0].id,'q-src-1');
 assert.notEqual(ex.questions[0].formulas[0].id,'f-src-1');
 assert.notEqual(ex.questions[0].images[0].id,'im-src-1');
 assert.notEqual(ex.questions[0].rubric[0].id,'rb-src-1');
 assert.equal('source' in ex.questions[0],false);
 assert.equal('sourceCitation' in ex.questions[0],false);
 assert.equal('fromStudioArtifactId' in ex.questions[0],false);

 for(const fid of [ex.audio.fileId,ex.passages[0].audio.fileId,ex.passages[1].audio.fileId,ex.questions[0].audio.fileId]){
  assert.match(fid,/^aud-[0-9a-f-]{36}$/i);
  assert.ok(withAns.files[fid],'Remapped audio fileId phải có trong files');
 }
 assert.equal(withAns.files[ex.audio.fileId],filesMap.aud_top_1);
 assert.equal(withAns.files[ex.passages[0].audio.fileId],filesMap.aud_pass_1);
 assert.equal(withAns.files[ex.passages[1].audio.fileId],filesMap.aud_listen_1);
 assert.equal(withAns.files[ex.questions[0].audio.fileId],filesMap.aud_q_1);

 assert.equal(ex.questions[0].answer,2);
 assert.equal(ex.questions[0].answerKnown,true);
 assert.deepEqual(ex.questions[1].truthValues,[true,false,true,false]);
 assert.equal(ex.questions[1].answerKnown,true);
 assert.equal(ex.questions[2].answerText,'42');
 assert.equal(ex.questions[2].answerKnown,true);
 assert.deepEqual(ex.questions[3].truthValues,[null,null,null,null]);
 assert.equal(ex.questions[3].answerKnown,false);
 assert.equal(ex.questions[4].answerText,'');
 assert.equal(ex.questions[4].answerKnown,false);

 // Bản học sinh: answersIncluded: false phải xóa đáp án cả mcq, truefalse, short.
 const studentCopy=sanitizeClonedExam(structuredClone(sourceExam),false);
 assert.equal(studentCopy.questions[0].answer,null);
 assert.equal(studentCopy.questions[0].answerKnown,false);
 assert.deepEqual(studentCopy.questions[1].truthValues,[null,null,null,null]);
 assert.equal(studentCopy.questions[1].answerKnown,false);
 assert.equal(studentCopy.questions[2].answerText,'');
 assert.equal(studentCopy.questions[2].answerKnown,false);
});

test('CSS !important = 0, textbookAssetUrl chặn [:control], sourceImportHTML bỏ .xlsx',async()=>{
 const polishCss=(await readFile(path.join(ROOT,'assets/editor-polish.css'),'utf8')).replace(/\/\*[\s\S]*?\*\//g,'');
 assert.equal((polishCss.match(/!important/gi)||[]).length,0,'assets/editor-polish.css tuyệt đối không dùng !important');

 assert.equal(textbookAssetUrl('/assets/textbooks/toan-10:stream.pdf'),'');
 assert.equal(textbookAssetUrl('/assets/textbooks/toan-10%3Astream.pdf'),'');
 assert.equal(textbookAssetUrl('/assets/textbooks/toan-10\x00.pdf'),'');
 assert.equal(textbookAssetUrl('/assets/textbooks/toan-10%00.pdf'),'');
 assert.equal(textbookAssetUrl('/assets/textbooks/toan-10.pdf'),'/assets/textbooks/toan-10.pdf');

 const html=sourceImportHTML();
 assert.equal(html.includes('.xlsx'),false,'source-import.js không nhận .xlsx');
});

test('Chrome + FastAPI Wave 6 E2E: toolbar/spacing/ruler, SGK pageCount=0 & #doc-file, ?copy= & optionMarks',async()=>{
 const dataDir=await mkdtemp(path.join(os.tmpdir(),'wave6-qa-'));
 const {base,stop}=await startWorkspaceServer(dataDir);
 const browser=await chromium.launch({headless:true,executablePath:chromePath()});
 const pageErrors=[];
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900}});

  // (a) Toolbar 1440x900: bật .docs-ruler, kiểm icon vuông 15x15 & 18x18, mở .editor-spacing-menu từ ⋮ & Esc trả focus về ⋮
  const page=await context.newPage();
  page.on('pageerror',err=>pageErrors.push(err.message));
  await page.goto(base+'/#workspace',{waitUntil:'domcontentloaded'});
  await page.locator('.paper-scroll .paper').waitFor({state:'visible'});

  const rulerToggle=page.locator('.ruler-toggle').first();
  await rulerToggle.waitFor({state:'visible'});
  await rulerToggle.click();
  await page.waitForFunction(()=>document.documentElement.classList.contains('hien-thuoc'));
  await page.locator('[data-ruler-handle="indentLeft"]').waitFor({state:'visible'});

  const iconAudit=await page.evaluate(()=>{
   const toolIcons=[...document.querySelectorAll('.editor-toolbar button.tool svg.ico')].filter(svg=>{
    const btn=svg.closest('button');
    return btn&&!btn.hidden&&!btn.dataset.priorityHidden&&getComputedStyle(btn).display!=='none';
   }).map(svg=>{
    const r=svg.getBoundingClientRect();
    return {action:svg.closest('button')?.dataset?.action||svg.closest('button')?.dataset?.command||'',w:r.width,h:r.height};
   });
   const colorIcons=[...document.querySelectorAll('.editor-toolbar .color-tools:not([data-priority-hidden]) label svg.ico')].map(svg=>{
    const r=svg.getBoundingClientRect();
    return {w:r.width,h:r.height};
   });
   return {toolIcons,colorIcons};
  });
  assert.ok(iconAudit.toolIcons.length>=4,'Phải có icon .tool hiển thị trên toolbar');
  for(const icon of iconAudit.toolIcons){
   assert.ok(Math.abs(icon.w-15)<=0.5&&Math.abs(icon.h-15)<=0.5,`Icon .tool phải vuông 15x15: ${JSON.stringify(icon)}`);
  }
  assert.equal(iconAudit.colorIcons.length,2,'Hai icon màu chữ/nền phải hiển thị ở 1440px');
  for(const icon of iconAudit.colorIcons){
   assert.ok(Math.abs(icon.w-18)<=0.5&&Math.abs(icon.h-18)<=0.5,`Icon .color-tools phải vuông 18x18: ${JSON.stringify(icon)}`);
  }

  await page.locator('.stem-editor .tiptap').first().click();
  await page.locator('header [data-action="toggle-ai"]').click();
  await page.locator('.assistant').waitFor({state:'visible'});
  await page.waitForTimeout(200);
  const moreBtn=page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first();
  await moreBtn.waitFor({state:'visible'});
  const spacingHiddenInMore=await page.evaluate(()=>Boolean(document.querySelector('.editor-toolbar [data-editor-spacing]')?.dataset?.priorityHidden));
  assert.equal(spacingHiddenInMore,true,'Ở 1440px khi mở khung Trợ lý, nút giãn dòng nằm trong ⋮');
  const moreBox=await moreBtn.boundingBox();
  await moreBtn.click();
  const spacingMenuItem=page.locator('.priority-more-popover .priority-more-item').filter({hasText:'Giãn dòng và đoạn'}).first();
  await spacingMenuItem.waitFor({state:'visible'});
  await spacingMenuItem.click();
  await page.locator('.editor-spacing-menu').waitFor({state:'visible'});
  const menuBox=await page.locator('.editor-spacing-menu').boundingBox();
  assert.ok(menuBox.x>=8,'Menu giãn dòng không được văng về góc trái 0px: '+JSON.stringify(menuBox));
  assert.ok(menuBox.x+menuBox.width>=moreBox.x,`Menu giãn dòng phải mở sát ⋮ (${moreBox.x}): ${JSON.stringify(menuBox)}`);
  assert.ok(Math.abs(menuBox.y-(moreBox.y+moreBox.height+5))<=12,`Menu giãn dòng lệch dọc so với ⋮: ${JSON.stringify({moreBox,menuBox})}`);
  if(process.env.WAVE6_SCREENSHOT_PATH){
   await page.screenshot({path:process.env.WAVE6_SCREENSHOT_PATH});
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.editor-spacing-menu').count(),0);
  const focusedMore=await page.evaluate(()=>document.activeElement?.dataset?.priorityMore==='toolbar');
  assert.equal(focusedMore,true,'Escape khỏi .editor-spacing-menu phải trả focus về nút ⋮');
  await page.locator('.assistant-head [aria-label="Đóng trợ lý"]').click();
  await page.locator('.assistant').waitFor({state:'hidden'});

  // (b1) textbook-catalog.js + mvp.js: PDF pageCount=0 vẫn mở ô chọn trang + lỗi role="alert" khi trang rỗng/API lỗi + thành công
  await page.route('**/assets/textbook-catalog.json',async route=>{
   await route.fulfill({
    status:200,
    contentType:'application/json; charset=utf-8',
    body:JSON.stringify({
     version:1,
     books:[{id:'sgk-toan-10-zero',title:'Toán 10 KNTT Tập 1',authors:'Nhóm tác giả',category:'Toán học',fileUrl:'/assets/textbooks/toan-10-tap-1.pdf',pageCount:0}],
    }),
   });
  });
  let textbookPosts=0;
  let textbookMockMode='400';
  await page.route('**/api/notebook/textbook',async route=>{
   textbookPosts+=1;
   if(textbookMockMode==='400'){
    await route.fulfill({status:400,contentType:'application/json; charset=utf-8',body:JSON.stringify({detail:'Trang cần nằm trong khoảng 1-120.'})});
    return;
   }
   await route.fulfill({
    status:200,
    contentType:'application/json; charset=utf-8',
    body:JSON.stringify({
     title:'Toán 10 KNTT Tập 1',
     bookId:'sgk-toan-10-zero',
     fileUrl:'/assets/textbooks/toan-10-tap-1.pdf',
     selectedPages:[1,2],
     pages:[{number:1,text:'Chương 1. Mệnh đề và tập hợp.'},{number:2,text:'Bài tập mệnh đề.'}],
    }),
   });
  });
  await page.locator('.menubar .menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="import-doc"]').click();
  await page.locator('#dialog [data-action="open-textbook-catalog"]').click();
  await page.locator('[data-textbook-select="sgk-toan-10-zero"]').waitFor({state:'visible'});
  await page.locator('[data-textbook-select="sgk-toan-10-zero"]').click();
  const pageRangeLabel=page.locator('[data-textbook-card="sgk-toan-10-zero"] .textbook-page-range');
  const pageRangeInput=page.locator('[data-textbook-pages="sgk-toan-10-zero"]');
  await pageRangeLabel.waitFor({state:'visible'});
  assert.equal(await pageRangeInput.getAttribute('maxlength'),'200');
  assert.equal(await pageRangeInput.inputValue(),'1-20');
  await pageRangeInput.fill('');
  await pageRangeInput.blur();
  assert.equal(await pageRangeInput.inputValue(),'','Xóa rỗng ô trang không được tự ghi đè lại 1-20');
  await page.locator('[data-textbook-add]').click();
  assert.equal(textbookPosts,0,'Trang rỗng không được gửi request tới /api/notebook/textbook');
  const inlineAlert=page.locator('.textbook-picker [role="alert"]');
  await inlineAlert.waitFor({state:'visible'});
  assert.match(await inlineAlert.innerText(),/Nhập khoảng trang/);

  await pageRangeInput.fill('999');
  await page.locator('[data-textbook-add]').click();
  await inlineAlert.waitFor({state:'visible'});
  assert.match(await inlineAlert.innerText(),/1-120/);

  textbookMockMode='200';
  await pageRangeInput.fill('1-2');
  await page.locator('[data-textbook-add]').click();
  await page.locator('#dialog #source-text-form').waitFor({state:'visible'});
  assert.match(await page.locator('#dialog h2').innerText(),/Toán 10 KNTT Tập 1 · Trang 1-2/);
  await page.locator('#dialog [data-action="close"]').click();
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open);
  await page.unroute('**/assets/textbook-catalog.json');
  await page.unroute('**/api/notebook/textbook');

  // (b2) source-import.js: #doc-file change listener, stopPropagation, reset input.value, ẩn .source-picker-error
  const docFileAudit=await page.evaluate(async()=>{
   const {sourceImportHTML,mountSourceImport}=await import('/source-import.js');
   const host=document.createElement('dialog');
   host.innerHTML=sourceImportHTML();
   document.body.append(host);
   let bubbled=0;
   const docListener=()=>{bubbled+=1;};
   document.addEventListener('change',docListener);
   let calls=0;
   const seenNames=[];
   mountSourceImport(host,{
    onFiles:async files=>{
     calls+=1;
     if(calls===1)throw Error('Lỗi thử nghiệm ban đầu');
     seenNames.push(...files.map(f=>f.name));
    },
   });
   const input=host.querySelector('#doc-file');
   const dt1=new DataTransfer();
   dt1.items.add(new File(['a'],'loi.txt',{type:'text/plain'}));
   input.files=dt1.files;
   input.dispatchEvent(new Event('change',{bubbles:true}));
   await new Promise(r=>setTimeout(r,20));
   const errAfterFirst={text:host.querySelector('.source-picker-error')?.textContent||'',hidden:host.querySelector('.source-picker-error')?.hidden};

   const dt2=new DataTransfer();
   dt2.items.add(new File(['ok'],'hop-le.txt',{type:'text/plain'}));
   input.files=dt2.files;
   input.dispatchEvent(new Event('change',{bubbles:true}));
   await new Promise(r=>setTimeout(r,20));
   const errAfterSecond={text:host.querySelector('.source-picker-error')?.textContent||'',hidden:host.querySelector('.source-picker-error')?.hidden,value:input.value};
   document.removeEventListener('change',docListener);
   host.remove();
   return {bubbled,calls,seenNames,errAfterFirst,errAfterSecond};
  });
  assert.equal(docFileAudit.bubbled,0,'change trên #doc-file phải stopPropagation');
  assert.equal(docFileAudit.calls,2);
  assert.deepEqual(docFileAudit.seenNames,['hop-le.txt']);
  assert.equal(docFileAudit.errAfterFirst.hidden,false);
  assert.match(docFileAudit.errAfterFirst.text,/Lỗi thử nghiệm ban đầu/);
  assert.equal(docFileAudit.errAfterSecond.hidden,true);
  assert.equal(docFileAudit.errAfterSecond.value,'');

  // (c1) optionMarks + apply-old-questions giữ answerKnown: true + sửa tay #source-text-form xóa p.optionMarks
  const seededState=(await (await page.request.get(base+'/api/kv?key=state')).json()).value;
  const curExam=seededState.exams.find(e=>e.id===seededState.current);
  curExam.docs=[{
   id:'doc-marks-1',
   name:'de-cu-gach-chan.docx',
   kind:'text',
   version:1,
   text:'Câu 1. Thủ đô của Việt Nam là?\nA. TP.HCM\nB. Hà Nội\nC. Đà Nẵng\nD. Huế',
   pages:[{
    number:1,
    text:'Câu 1. Thủ đô của Việt Nam là?\nA. TP.HCM\nB. Hà Nội\nC. Đà Nẵng\nD. Huế',
    optionMarks:[{offset:43,label:'B',underline:true}],
   }],
  }];
  const putMarksRes=await page.request.put(base+'/api/kv',{
   headers:{Origin:base,'Content-Type':'application/json'},
   data:{key:'state',value:seededState},
  });
  assert.equal(putMarksRes.status(),200);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.paper-scroll .paper').waitFor({state:'visible'});

  const parseRequests=[];
  let interceptParse=true;
  await page.route('**/api/parse-questions',async route=>{
   const postData=route.request().postDataJSON();
   parseRequests.push(postData);
   if(!interceptParse){
    await route.continue();
    return;
   }
   await route.fulfill({
    status:200,
    contentType:'application/json; charset=utf-8',
    body:JSON.stringify({
     questions:[{
      stem:'Thủ đô của Việt Nam là?',
      type:'mcq',
      options:['TP.HCM','Hà Nội','Đà Nẵng','Huế'],
      answer:1,
      answerKnown:true,
      incomplete:false,
      needsReview:false,
      sourcePage:1,
      sourceLabel:'Câu 1',
      questionNumber:1,
     }],
     issues:[],
     summary:{totalQuestions:1,completeCount:1,incompleteCount:0,needsReviewCount:0,pagesScanned:1,issueCount:0},
    }),
   });
  });

  await page.evaluate(()=>{
   const btn=document.createElement('button');
   btn.dataset.action='parse-old';
   btn.dataset.doc='doc-marks-1';
   document.body.append(btn);
   btn.click();
   btn.remove();
  });
  await page.locator('#dialog .generated-preview .small-card').first().waitFor({state:'visible'});
  assert.equal(parseRequests.length,1);
  assert.deepEqual(parseRequests[0].optionMarks,[{offset:43,label:'B',underline:true}]);
  const cardAudit=await page.evaluate(()=>{
   const card=document.querySelector('#dialog .generated-preview .small-card');
   return {
    pills:[...card.querySelectorAll('.pill')].map(n=>n.textContent.trim()),
    pCount:card.querySelectorAll('p').length,
   };
  });
  assert.ok(cardAudit.pills.includes('Đáp án B'));
  assert.equal(cardAudit.pCount,1,'Không được thêm thẻ <p> phụ trong oldQuestionCardHTML');

  await page.locator('#dialog [data-action="apply-old-questions"]').first().click();
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open);
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout:10000});
  const afterApply=(await (await page.request.get(base+'/api/kv?key=state')).json()).value;
  const appliedQ=afterApply.exams.find(e=>e.id===afterApply.current).questions.at(-1);
  assert.equal(appliedQ.answerKnown,true);
  assert.equal(appliedQ.answer,1);
  assert.match(appliedQ.explanation,/nhận diện đáp án đánh dấu/i);

  // Sửa tay #source-text-form -> xóa p.optionMarks, lần tách câu sau gửi bản không có optionMarks lên FastAPI thật
  await page.evaluate(()=>{
   const btn=document.createElement('button');
   btn.dataset.action='open-source';
   btn.dataset.doc='doc-marks-1';
   document.body.append(btn);
   btn.click();
   btn.remove();
  });
  await page.locator('#source-text-form textarea[name="text"]').waitFor({state:'visible'});
  await page.locator('#source-text-form textarea[name="text"]').fill('Câu 1. Thủ đô của Việt Nam là thành phố nào?\nA. TP.HCM\nB. Hà Nội\nC. Đà Nẵng\nD. Huế');
  await page.locator('#source-text-form button[type="submit"]').click();
  await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout:10000});
  const afterManualEdit=(await (await page.request.get(base+'/api/kv?key=state')).json()).value;
  const editedDoc=afterManualEdit.exams.find(e=>e.id===afterManualEdit.current).docs.find(d=>d.id==='doc-marks-1');
  assert.equal('optionMarks' in editedDoc.pages[0],false,'Sửa tay #source-text-form phải xóa p.optionMarks');

  interceptParse=false;
  await page.locator('#dialog [data-action="parse-old"]').click();
  await page.locator('#dialog .generated-preview .small-card').first().waitFor({state:'visible'});
  assert.equal(parseRequests.length,2);
  assert.equal('optionMarks' in parseRequests[1],false);
  await page.unroute('**/api/parse-questions');
  await page.locator('#dialog [data-action="close"]').click();
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open);

  // (c2) ?copy={token} E2E trên FastAPI + Chrome: chỉ gọi GET /api/share/read 1 lần, mở thẳng workspace từ home, giữ answers & remap fileId/ID + giữ history.state
  const wavDataUri='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  await page.request.put(base+'/api/kv',{
   headers:{Origin:base,'Content-Type':'application/json'},
   data:{key:'file:aud_seed_copy_1',value:wavDataUri},
  });
  const shareSeedExam=blank('Tiếng Anh');
  const origShareExamId=shareSeedExam.id;
  shareSeedExam.title='Đề Nghe & Đọc hiểu chia sẻ W6';
  shareSeedExam.audio={fileId:'aud_seed_copy_1',filename:'nghe.wav',mimeType:'audio/wav',maxPlays:2};
  shareSeedExam.passages=[
   {id:'p-share-1',title:'Bài đọc',text:'Đoạn văn mẫu cho câu đọc hiểu.'},
   {id:'exam-listening',title:'Phần nghe',text:'Nghe đoạn hội thoại.'},
  ];
  shareSeedExam.questions=[
   {id:'q-share-mcq',v:1,type:'mcq',stem:'Chọn B?',options:['A','B','C','D'],answer:1,answerKnown:true,explanation:'Vì B đúng.',topic:'Ngữ pháp',level:0,points:1,passageId:'p-share-1'},
   {id:'q-share-tf',v:1,type:'truefalse',stem:'Đúng hay sai?',options:['a','b','c','d'],answer:null,answerKnown:true,truthValues:[true,false,true,false],explanation:'Đúng sai.',topic:'Đọc hiểu',level:1,points:1,passageId:'exam-listening'},
   {id:'q-share-short',v:1,type:'short',stem:'Điền số?',options:[],answer:null,answerKnown:true,answerText:'15',explanation:'Kết quả 15.',topic:'Nghe',level:1,points:1},
  ];
  const latestState=(await (await page.request.get(base+'/api/kv?key=state')).json()).value;
  latestState.exams.push(shareSeedExam);
  latestState.current=shareSeedExam.id;
  const saveShareSeedRes=await page.request.put(base+'/api/kv',{
   headers:{Origin:base,'Content-Type':'application/json'},
   data:{key:'state',value:latestState},
  });
  assert.equal(saveShareSeedRes.status(),200);
  const seedKvMeta=await saveShareSeedRes.json();
  const createShareRes=await page.request.post(base+'/api/share',{
   headers:{Origin:base,'Content-Type':'application/json'},
   data:{examId:shareSeedExam.id,baseRevision:1,answers:true,allowCopy:true},
  });
  assert.equal(createShareRes.status(),200,String(seedKvMeta?.revision));
  const createdShare=await createShareRes.json();
  const token=new URL(createdShare.url,base).pathname.split('/').filter(Boolean).pop();
  await page.close();

  const copyPage=await context.newPage();
  copyPage.on('pageerror',err=>pageErrors.push(err.message));
  const shareReadUrls=[];
  copyPage.on('request',req=>{
   if(req.url().includes('/api/share/read/'))shareReadUrls.push(req.url());
  });
  await copyPage.goto(`${base}/?view=home&copy=${encodeURIComponent(token)}`,{waitUntil:'domcontentloaded'});
  await copyPage.waitForFunction(()=>!new URLSearchParams(location.search).has('copy'),{timeout:15000});
  await copyPage.locator('.workspace .paper .question').first().waitFor({state:'visible',timeout:15000});
  await copyPage.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout:10000});

  assert.equal(shareReadUrls.length,1,`GET /api/share/read/{token} chỉ được gọi 1 lần, thực tế: ${shareReadUrls.length}`);
  const navCheck=await copyPage.evaluate(()=>({
   hash:location.hash,
   search:location.search,
   nav:history.state?.examakerNavigation||null,
   hasHomeShell:Boolean(document.querySelector('.home-shell')),
  }));
  assert.equal(navCheck.hasHomeShell,false,'?copy= từ ?view=home phải mở thẳng workspace');
  assert.equal(navCheck.search,'');
  assert.ok(navCheck.nav?.mode==='workspace'&&navCheck.nav?.examId,'history.state.examakerNavigation phải được giữ lại');

  const copiedState=(await (await copyPage.request.get(base+'/api/kv?key=state')).json()).value;
  const copiedExam=copiedState.exams.find(e=>e.id===copiedState.current);
  assert.equal(navCheck.nav.examId,copiedExam.id);
  assert.notEqual(copiedExam.id,origShareExamId);
  assert.match(copiedExam.audio.fileId,/^aud-[0-9a-f-]{36}$/i);
  assert.notEqual(copiedExam.audio.fileId,'aud_seed_copy_1');
  const remappedFileRes=await copyPage.request.get(base+'/api/kv?key='+encodeURIComponent('file:'+copiedExam.audio.fileId));
  assert.equal(remappedFileRes.status(),200);
  assert.equal((await remappedFileRes.json()).value,wavDataUri);
  assert.notEqual(copiedExam.passages[0].id,'p-share-1');
  assert.equal(copiedExam.passages[1].id,'exam-listening');
  assert.equal(copiedExam.questions[0].passageId,copiedExam.passages[0].id);
  assert.equal(copiedExam.questions[1].passageId,'exam-listening');
  assert.equal(copiedExam.questions[0].answer,1);
  assert.equal(copiedExam.questions[0].answerKnown,true);
  assert.deepEqual(copiedExam.questions[1].truthValues,[true,false,true,false]);
  assert.equal(copiedExam.questions[1].answerKnown,true);
  assert.equal(copiedExam.questions[2].answerText,'15');
  assert.equal(copiedExam.questions[2].answerKnown,true);

  await copyPage.close();
  assert.deepEqual(pageErrors,[]);
 }finally{
  try{await browser?.close();}
  finally{
   stop();
   await rm(dataDir,{recursive:true,force:true}).catch(()=>{});
  }
 }
});
