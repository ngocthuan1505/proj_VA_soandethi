import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {blank,uid} from '../assets/ui/core.js';import {documentPlain} from '../assets/ui/rich-document.js';import {dependency,chromePath} from '../runtime.mjs';import {startWorkspaceServer} from './qa-workspace-server.mjs';
test('Chia sẻ tự sửa richDoc lệch, giữ nguyên chữ/công thức/ảnh/định dạng và lưu đúng đề từ kho',{timeout:60000},async()=>{
 const server=await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'share-rich-sync-')));let browser;
 try{
  const current=blank('Toán'),exam=blank('Toán');exam.title='Đề kiểm thử đồng bộ';exam.revision=2;exam.updated=Date.now()+1000;
  const image={type:'image',attrs:{id:uid(),src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGP8//8/AwwwwVl4OQCWbgMF7ZjH1AAAAABJRU5ErkJggg==',width:32,height:32,alt:'Ảnh kiểm thử'}};
  const math={type:'mathInline',attrs:{id:uid(),latex:'x^2+1',display:false}};
  const richDoc={type:'doc',content:[{type:'paragraph',attrs:{id:uid(),textAlign:'left'},content:[{type:'text',text:'Tính ',marks:[{type:'bold'}]},math,{type:'text',text:' với $x=2$.'}]},image]};
  const q={id:uid(),v:1,type:'mcq',stem:'Tính nhanh $x^2+1$ với $x=2$.\n',richDoc,options:['5','4','3','2'],answer:0,answerKnown:true,points:1,explanation:'Kết quả là $5$.',explanationDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Kết quả $5$.'}]}]},rubric:[{id:uid(),text:'Thay đúng số',points:1,richDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Thay số'}]}]}}],optionDocs:[{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'4'}]}]}],images:[]};
  exam.questions=[q];const original=structuredClone(q);
  const request=async(url,body,method='POST')=>fetch(server.base+url,{method,headers:{Origin:server.base,'Content-Type':'application/json'},body:JSON.stringify(body)});
  await request('/api/kv',{key:'state',value:{current:current.id,exams:[current,exam],prefs:[]}},'PUT');
  const before=await request('/api/share',{examId:exam.id,baseRevision:2,community:true,answers:true,consentPublic:true});assert.equal(before.status,409);assert.equal((await before.json()).code,'stale_document');
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(server.base+'/#library');const card=page.locator('.wb-library-card').filter({hasText:exam.title});await card.locator('summary').click();await page.locator('.library-card-menu-items:popover-open [data-action=library-share]').click();
  await page.locator('#share-form [name=answers]').check();await page.locator('#share-form [name=consentPublic]').check();
  const response=page.waitForResponse(r=>r.url().endsWith('/api/share')&&r.request().method()==='POST',{timeout:15000}).catch(async e=>{console.log('ERROR UI',await page.locator('#dialog').innerText());throw e;});await page.locator('#share-form [type=submit]').click();const published=await response;assert.equal(published.status(),200,await published.text());
  await page.locator('.share-result').waitFor();const shared=await published.json();
  const saved=(await(await fetch(server.base+'/api/kv?key=state')).json()).value;assert.equal(saved.current,current.id);
  const revised=saved.exams.find(e=>e.id===exam.id).questions[0];assert.equal(revised.stem,original.stem);assert.equal(revised.explanation,original.explanation);assert.deepEqual(revised.options,original.options);
  assert.equal(documentPlain(revised.richDoc),original.stem);assert.equal(documentPlain(revised.explanationDoc),original.explanation);assert.equal(documentPlain(revised.optionDocs[0]),'5');assert.equal(documentPlain(revised.rubric[0].richDoc),original.rubric[0].text);
  const retained=revised.richDoc.content[0].content.find(n=>n.type==='mathInline');assert.deepEqual(retained,math);assert.deepEqual(revised.richDoc.content.find(n=>n.type==='image'),image);
  assert.ok(revised.richDoc.content[0].content.some(n=>n.marks?.some(m=>m.type==='bold')));
  const repairs=await page.evaluate(async()=>{
   const {prepareExamRichSync}=await import('/assets/ui/editor.js');const {documentPlain}=await import('/assets/ui/rich-document.js');
   const table={type:'table',attrs:{id:'table-fixture'},content:[{type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text:'A'}]}]},{type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text:'2'}]}]}]}]};
   const model={questions:[{stem:'A | 3',richDoc:{type:'doc',content:[table]},options:[]},{stem:'Nội dung mới',runs:[{text:'Nội dung cũ',bold:true}],options:[]}]};
   const prepared=prepareExamRichSync(model);prepared.apply();
   return {table:model.questions[0].richDoc.content[0].type,text:documentPlain(model.questions[0].richDoc),runsText:documentPlain(model.questions[1].richDoc),marks:model.questions[1].richDoc.content[0].content[0].marks};
  });
  assert.equal(repairs.table,'table');assert.equal(repairs.text,'A | 3');assert.equal(repairs.runsText,'Nội dung mới');assert.ok(repairs.marks.some(m=>m.type==='bold'));
  const atomic=await page.evaluate(async()=>{
   const {prepareExamRichSync}=await import('/assets/ui/editor.js');const {documentPlain}=await import('/assets/ui/rich-document.js');
   const formula={type:'mathInline',attrs:{id:'math-fixture',latex:'x^2',display:false}};
   const changed={questions:[{stem:'$x^3$',richDoc:{type:'doc',content:[{type:'paragraph',content:[formula]}]},options:[]}]};
   prepareExamRichSync(changed).apply();
   const invalid={questions:[{stem:'Mới',richDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Cũ'}]}]},options:[]},{stem:'Bỏ hết',richDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'A'}]},{type:'image',attrs:{src:'data:image/png;base64,AA=='}},{type:'paragraph',content:[{type:'text',text:'B'}]}]},options:[]}]};
   const before=JSON.stringify(invalid);let error='';try{prepareExamRichSync(invalid).apply();}catch(e){error=e.message;}
   return {text:documentPlain(changed.questions[0].richDoc),latex:changed.questions[0].richDoc.content[0].content[0].attrs.latex,unchanged:JSON.stringify(invalid)===before,error};
  });
  assert.equal(atomic.text,'$x^3$');assert.equal(atomic.latex,'x^3');assert.equal(atomic.unchanged,true);assert.match(atomic.error,/Câu 2/);
  const html=await(await fetch(server.base+'/s/'+shared.token+'?mode=teacher')).text();assert.ok(html.includes('katex'));assert.equal(html.includes('stale_document'),false);
 }finally{await browser?.close();await server.stop();}
});
