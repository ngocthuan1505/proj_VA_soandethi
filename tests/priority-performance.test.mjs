import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProgressRenderer, autoCreateTimingHTML, renderAutoCreateCardHTML} from '../assets/ui/matrix-synthesis.js';
import {chapterReadiness} from '../assets/ui/textbook-chapters.js';
import {openPdfSource} from '../assets/ui/source-pdf-preview.js';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('100 sự kiện tiến độ chỉ dựng một lần mỗi khung hình và hủy được lần dựng chờ',()=>{
  let next=0, paints=0;
  const callbacks=new Map();
  const renderer=createProgressRenderer(()=>paints++,{schedule:cb=>{callbacks.set(next,cb);return next++;},cancel:id=>callbacks.delete(id)});
  for(let i=0;i<100;i++)renderer.request();
  assert.equal(callbacks.size,1);
  callbacks.get(0)(); callbacks.delete(0);
  assert.equal(paints,1);
  renderer.request(); renderer.flush();
  assert.equal(paints,2);
  assert.equal(callbacks.size,0);
  renderer.request();renderer.dispose();renderer.request();
  assert.equal(callbacks.size,0);
  assert.equal(paints,2);
});

test('Bản xem trước cập nhật đúng khi câu đổi, giữ thời gian và trạng thái bản nháp',()=>{
  assert.ok(autoCreateTimingHTML(null).includes('0 giây'));
  const q={ordinal:1,type:'mcq',stem:'$x^2=4$',topic:'Hàm số'};
  const state={draftQuestions:[q],running:true,totalSlots:2,completedCount:1,budgetSeconds:300,timings:{planSeconds:2,swarmSeconds:8,elapsedSeconds:10}};
  const first=renderAutoCreateCardHTML(state);
  assert.equal(renderAutoCreateCardHTML(state),first);
  q.stem='Nội dung mới';
  assert.ok(renderAutoCreateCardHTML(state).includes('Nội dung mới'));
  const timing=autoCreateTimingHTML(state);
  assert.ok(timing.includes('300 giây'));
  assert.ok(timing.includes('10 giây'));
  assert.ok(timing.includes('Lập ma trận'));
  assert.ok(timing.includes('Soạn câu'));
});

test('Phạm vi chương chỉ liệt kê trang thiếu thuộc chương và phân biệt nguyên nhân',()=>{
  const doc={totalPages:6,chapters:[{title:'Chương 2',pageStart:2,pageEnd:5}],pages:[
    {number:1,needsOCR:true},{number:2,text:'Đã đọc'},
    {number:3,text:'Có chữ',needsOCR:true},{number:4,text:'Có chữ',needsReview:true},
  ]};
  const result=chapterReadiness(doc,['Chương 2']);
  assert.equal(result.readable,1);
  assert.deepEqual(result.missing.map(p=>p.number),[3,4,5]);
  assert.match(result.missing[0].reason,/OCR/);
  assert.match(result.missing[1].reason,/đối chiếu/);
  assert.match(result.missing[2].reason,/chưa có/);
  assert.throws(()=>chapterReadiness(doc,['Chương khác']));
});

test('Đối chiếu PDF nhảy đúng trang yêu cầu và không chấp nhận trang không hợp lệ',()=>{
  const source={sourceType:'textbook',sourceUrl:'/assets/textbooks/test.pdf'};
  let html='';const context={modal:(_title,body)=>{html=body;}};
  assert.equal(openPdfSource(context,source,null,{page:5}),true);
  assert.ok(html.includes('src="/assets/textbooks/test.pdf#page=5"'));
  assert.ok(!html.includes('#page=1"'));
  openPdfSource(context,source,null,{page:-1});assert.ok(!html.includes('#page='));
});

test('Trình duyệt: chọn trang thiếu đúng phạm vi và gộp tiến độ không dựng lại trang chính',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'priority-ui-'));
  const {base,stop}=await startWorkspaceServer(dir);let browser;
  try {
    browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
    const snapshot=await (await page.request.get(base+'/api/kv?key=state')).json();
    const realExam=snapshot.value.exams.find(e=>e.id===snapshot.value.current);
    realExam.docs.push({id:'sparse-source',kind:'pdf',name:'Nguồn thưa trang',sourceType:'textbook',textbookId:'fake-book',fullBookIndexed:true,sourceUrl:'/assets/textbooks/test.pdf',totalPages:6,version:1,selectedChapters:['Chương 2'],chapters:[{title:'Chương 2',pageStart:2,pageEnd:5}],pages:[{number:2,text:'TRANG_HAI_KHONG_DUOC_HIEN_O_TRANG_NAM'}]});
    realExam.questions[0].source={docId:'sparse-source',version:1,page:2,location:'Trang 2'};
    const saved=await page.request.put(base+'/api/kv',{headers:{Origin:base,'If-Match':String(snapshot.revision)},data:{key:'state',value:snapshot.value}});
    assert.ok(saved.ok());await page.reload();await page.locator('.paper').waitFor();
    await openWorkspaceNotebook(page);
    await page.locator('[data-action="source"][data-doc="sparse-source"]').first().click();
    await page.locator('.source-reader-original').waitFor();
    const originalSource = await page.locator('.source-reader-original').getAttribute('src');
    await page.locator('#source-page').selectOption('5');
    await page.waitForFunction(()=>document.querySelector('#dialog .modal-body')?.dataset.sourcePage==='5');
    assert.equal(await page.locator('.source-reader-original').getAttribute('src'), originalSource);
    assert.match(await page.locator('.source-reader > header').innerText(), /Trang 5/);
    assert.ok(!(await page.locator('#dialog').innerText()).includes('TRANG_HAI_KHONG_DUOC_HIEN_O_TRANG_NAM'));
    await page.locator('#dialog [data-action="close"]').first().click();
    const sparseSnapshot=await (await page.request.get(base+'/api/kv?key=state')).json();
    const sparseExam=sparseSnapshot.value.exams.find(e=>e.id===sparseSnapshot.value.current);
    const sparseDoc=sparseExam.docs.find(d=>d.id==='sparse-source');sparseDoc.kind='text';delete sparseDoc.sourceUrl;
    assert.ok((await page.request.put(base+'/api/kv',{headers:{Origin:base,'If-Match':String(sparseSnapshot.revision)},data:{key:'state',value:sparseSnapshot.value}})).ok());
    await page.reload();await page.locator('.paper').waitFor();
    await openWorkspaceNotebook(page);
    await page.locator('[data-action="source"][data-doc="sparse-source"]').first().click();
    await page.locator('#source-page').selectOption('5');
    await page.waitForFunction(()=>document.querySelector('#source-page')?.value==='5');
    assert.equal(await page.locator('#source-page option').count(),6);
    assert.ok(!(await page.locator('#dialog').innerText()).includes('TRANG_HAI_KHONG_DUOC_HIEN_O_TRANG_NAM'));
    await page.locator('#dialog [data-action="close"]').first().click();
    const result=await page.evaluate(async()=>{
      const {mountTextbookChapters}=await import('/assets/ui/textbook-chapters.js');
      const {runAutoCreateExam}=await import('/assets/ui/matrix-synthesis.js');
      const header=document.querySelector('header.top'),paper=document.querySelector('.paper');
      const root=document.createElement('section');
      root.innerHTML='<input id="textbook-ocr-range"><button>OCR bằng AI</button>';
      document.body.append(root);
      const doc={id:'chapter-doc',textbookId:'book',totalPages:6,selectedChapters:['Chương 2'],chapters:[{title:'Chương 2',pageStart:2,pageEnd:5}],pages:[{number:1,needsOCR:true},{number:2,text:'Đã đọc'},{number:3,needsOCR:true},{number:4,text:'Cần rà',needsReview:true}]};
      const exam={id:'fake-exam',revision:1,aiTimePreset:'standard',docs:[doc],assistantSources:[]};
      let reviewed=null,changed=0;
      mountTextbookChapters({change:(_label,fn)=>fn(exam),showSource:(_id,_qid,page)=>{reviewed=page;}},doc,root);
      const initial=root.querySelector('[role=status]').textContent;
      root.querySelector('[data-review-page]').click();
      root.querySelector('[data-ocr-missing]').click();
      const range=root.querySelector('#textbook-ocr-range').value;
      root.querySelector('[data-chapter-scope] > button').click();
      const selected=[...doc.selectedPages];
      const assistant=document.querySelector('.assistant-body');
      let redraws=0;
      const observer=new MutationObserver(records=>{redraws+=records.filter(r=>r.target.classList?.contains('auto-create-session')).length;});
      observer.observe(assistant,{childList:true,subtree:true});
      const frames=Array.from({length:100},(_,i)=>`event: thought\ndata: ${JSON.stringify({id:'thought-'+i,title:'Đang soạn '+i})}\n\n`).join('');
      const complete={questions:[{id:'q',type:'mcq',stem:'Câu giả lập',options:['1','2','3','4'],answer:0,explanation:'Giải thích',solutionSteps:['Bước một','Bước hai']}],timings:{budgetSeconds:300,planSeconds:2,swarmSeconds:8,elapsedSeconds:10}};
      const response=await runAutoCreateExam({exam:()=>exam,change:()=>{changed++;}},'Soạn đề giả lập',{
        sources:[],requireApproval:true,
        fetchImpl:async()=>new Response(frames+`event: complete\ndata: ${JSON.stringify(complete)}\n\n`,{headers:{'content-type':'text/event-stream'}}),
      });
      await new Promise(resolve=>setTimeout(resolve,40));observer.disconnect();
      const card=document.querySelector('.auto-create-session');
      const timing=card.querySelector('[data-auto-create-timing]').textContent;
      let liveController;
      const interactive=runAutoCreateExam({exam:()=>exam},'Soạn đề giả lập tiếp',{
        sources:[],requireApproval:true,
        fetchImpl:async()=>new Response(new ReadableStream({start(c){liveController=c;}}),{headers:{'content-type':'text/event-stream'}}),
      });
      const encoder=new TextEncoder();
      const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      liveController.enqueue(encoder.encode('event: thought\ndata: {"id":"first","title":"Đang soạn"}\n\n'));
      await settle();
      const liveCard=document.querySelector('.auto-create-session');
      liveCard.style.minHeight='1000px';assistant.style.maxHeight='120px';assistant.style.overflow='auto';
      const details=liveCard.querySelector('details');if(details)details.open=true;
      liveCard.querySelector('[data-action="auto-create-cancel"]').focus({preventScroll:true});
      assistant.scrollTop=0;
      liveController.enqueue(encoder.encode('event: thought\ndata: {"id":"second","title":"Đang rà soát"}\n\n'));
      await settle();
      const keptScroll=assistant.scrollTop===0;
      const keptDetails=!details||liveCard.querySelector('details').open;
      const keptFocus=document.activeElement?.dataset.action==='auto-create-cancel';
      liveController.enqueue(encoder.encode(`event: complete\ndata: ${JSON.stringify(complete)}\n\n`));liveController.close();
      await interactive;
      return {initial,reviewed,range,selected,redraws,changed,awaiting:response.awaitingApproval,timing,keptScroll,keptDetails,keptFocus,sameHeader:header===document.querySelector('header.top'),samePaper:paper===document.querySelector('.paper')};
    });
    assert.match(result.initial,/1\/4/);
    assert.equal(result.reviewed,3);assert.equal(result.range,'3,4,5');
    assert.deepEqual(result.selected,[2,3,4,5]);
    assert.ok(result.redraws<=4,`100 sự kiện gây ${result.redraws} lần dựng lại`);
    assert.equal(result.changed,0);assert.equal(result.awaiting,true);
    assert.match(result.timing,/300 giây/);assert.match(result.timing,/10 giây/);
    assert.ok(result.keptScroll&&result.keptDetails&&result.keptFocus,'Giữ vị trí đọc, trạng thái mở chi tiết và focus nút');
    assert.ok(result.sameHeader&&result.samePaper);assert.deepEqual(errors,[]);
  } finally {await browser?.close();await stop();}
});
