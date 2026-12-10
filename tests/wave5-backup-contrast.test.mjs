import {openWorkspaceFileMenu} from './open-workspace-file-menu.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=dependency('playwright-core');

function createStorageHarness(){
 const data=new Map();
 const previous={indexedDB:globalThis.indexedDB,fetch:globalThis.fetch,sessionStorage:globalThis.sessionStorage};
 function transaction(){
  let remaining=0;
  const enqueue=callback=>{remaining++;queueMicrotask(()=>{callback();if(--remaining===0)tx.oncomplete?.();});};
  const store={
   get(key){const req={};enqueue(()=>{req.result=structuredClone(data.get(key));req.onsuccess?.();});return req;},
   put(value,key){const copy=structuredClone(value);enqueue(()=>data.set(key,copy));},
   delete(key){enqueue(()=>data.delete(key));},
  };
  const tx={objectStore:()=>store};
  return tx;
 }
 globalThis.indexedDB={open(){const req={};queueMicrotask(()=>{req.result={transaction};req.onsuccess?.();});return req;}};
 async function open(){
  const session=new Map();
  globalThis.sessionStorage={getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v)};
  const storage=await import('../storage.js');
  const sharing=await import('../sharing.js');
  return {storage,sharing};
 }
 return {data,open,restore(){Object.assign(globalThis,previous);}};
}

function auditDarkContrast(){
 const rgb=v=>(v.match(/[\d.]+/g)||[]).map(Number);
 const lum=c=>c.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
 const findings=[];
 for(const n of document.querySelectorAll('body *')){
  if(!n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||n.closest('[disabled],[aria-disabled="true"],.paper,.katex-mathml,math-field'))continue;
  const text=[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.textContent).join('').trim();
  if(!text)continue;
  const css=getComputedStyle(n);
  if(Number(css.opacity)<1)continue;
  const layers=[];let p=n;
  while(p){const c=rgb(getComputedStyle(p).backgroundColor);layers.push(c);if(c[3]===1)break;p=p.parentElement;}
  let bg=[255,255,255];
  for(const c of layers.reverse()){const a=c[3]??1;bg=bg.map((x,i)=>c[i]*a+x*(1-a));}
  const fg=rgb(css.color);const a=fg[3]??1;
  const actual=fg.map((x,i)=>i<3?x*a+bg[i]*(1-a):x);
  const l1=lum(actual),l2=lum(bg),ratio=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
  const size=parseFloat(css.fontSize),large=size>=24||(size>=18.66&&Number(css.fontWeight)>=700);
  if(ratio<(large?3:4.5))findings.push({text:text.slice(0,80),id:n.id,class:n.className,ratio:+ratio.toFixed(2),color:css.color,bg});
 }
 return findings;
}

function buildValidWave5Extras(examId,otherExamId){
 return {
  studioArtifacts:[
   {
    id:'11111111-1111-4111-8111-111111111111',
    owner_id:'secret-owner-a',
    exam_id:examId,
    kind:'draft_quiz',
    title:'Bài trắc nghiệm nháp Wave 5',
    payload:{
     questions:[
      {
       id:'22222222-2222-4222-8222-222222222222',
       type:'mcq',
       level:0,
       points:1,
       topic:'Đại số',
       stem:'Nghiệm của $2x - 4 = 0$ là bao nhiêu?',
       options:['$x = 1$','$x = 2$','$x = 3$','$x = 4$'],
       answer:1,
       answerKnown:true,
       explanation:'Giải ra $x = 2$.',
      },
     ],
    },
    sources:[{sourceId:'doc-1',name:'Tài liệu nguồn',version:1}],
    created_at:1700000001.5,
    updated_at:1700000002.5,
   },
   {
    id:'33333333-3333-4333-8333-333333333333',
    owner_id:'secret-owner-a',
    exam_id:otherExamId,
    kind:'study_guide',
    title:'Đề cương đề khác',
    payload:{content:'Nội dung đề khác',sections:[]},
    sources:[],
    created_at:1700000003.5,
    updated_at:1700000004.5,
   },
  ],
  notebookChatTurns:[
   {
    turn_id:'turn-wave5-1',
    owner_id:'secret-owner-a',
    exam_id:examId,
    user_text:'Nêu công thức nghiệm phương trình bậc nhất.',
    assistant_message:'Phương trình $ax + b = 0$ ($a \\neq 0$) có nghiệm $x = -\\frac{b}{a}$ [1].',
    selected_sources:[{sourceId:'doc-1',sourceName:'Tài liệu nguồn',sourceVersion:1}],
    citations:[{index:1,marker:'[1]',sourceId:'doc-1',sourceName:'Tài liệu nguồn',sourceVersion:1,page:1,excerpt:'Phương trình bậc nhất.'}],
    missing_evidence:false,
    created_at:1700000005.5,
   },
   {
    turn_id:'turn-wave5-other',
    owner_id:'secret-owner-a',
    exam_id:otherExamId,
    user_text:'Câu hỏi của đề khác',
    assistant_message:'Trả lời đề khác.',
    selected_sources:[],
    citations:[],
    missing_evidence:false,
    created_at:1700000006.5,
   },
  ],
  examCampaigns:[
   {
    id:'44444444-4444-4444-8444-444444444444',
    owner_id:'secret-owner-a',
    title:'Chiến dịch giữa kỳ I',
    subject:'Toán',
    grade:'9',
    targetCount:2,
    examIds:[examId],
    dueAt:1800000000000,
    status:'active',
    note:'Ghi chú chiến dịch',
    createdAt:1700000001000,
    updatedAt:1700000002000,
   },
  ],
  teacherReminders:[
   {
    id:'55555555-5555-4555-8555-555555555555',
    owner_id:'secret-owner-a',
    title:'Rà soát đáp án trước khi in',
    kind:'review',
    targetType:'exam',
    targetId:examId,
    remindAt:1800000000000,
    snoozedUntil:null,
    doneAt:null,
    createdAt:1700000001000,
   },
  ],
 };
}

test('Ràng buộc CSS !important và nối import/export ở mã nguồn frontend Wave 5',async()=>{
 const teamCss=await readFile(path.join(ROOT,'assets/team-login.css'),'utf8');
 const onlineCss=await readFile(path.join(ROOT,'assets/online-login.css'),'utf8');
 const storageSrc=await readFile(path.join(ROOT,'storage.js'),'utf8');
 const appSrc=await readFile(path.join(ROOT,'app.js'),'utf8');
 const sharingSrc=await readFile(path.join(ROOT,'sharing.js'),'utf8');

 assert.equal((teamCss.match(/!important/g)||[]).length,1);
 assert.equal((onlineCss.match(/!important/g)||[]).length,2);
 assert.ok(storageSrc.includes('export async function allWorkspaceExtras()'));
 assert.ok(appSrc.includes('db.allWorkspaceExtras()'));
 assert.ok(sharingSrc.includes('allWorkspaceExtras'));
});

test('allWorkspaceExtras() và selectedExamBackup() chuẩn hóa owner_id, lọc theo examIds và fallback null khi offline/404',async()=>{
 const h=createStorageHarness();
 try{
  const selectedId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const otherId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const payload=buildValidWave5Extras(selectedId,otherId);

  const {storage,sharing}=await h.open();
  storage.setIdentity('team:gv-a');
  const seenRequests=[];
  globalThis.fetch=async(url,options={})=>{
   seenRequests.push({url,headers:options.headers||{}});
   if(url==='/api/workspace/backup/extras'){
    return {ok:true,status:200,json:async()=>structuredClone(payload)};
   }
   return {ok:true,status:200,json:async()=>({value:null,revision:0})};
  };

  const extras=await storage.allWorkspaceExtras();
  assert.equal(seenRequests[0].url,'/api/workspace/backup/extras');
  assert.equal(seenRequests[0].headers['X-Workspace-Context'],'team:gv-a');
  assert.equal(extras.studioArtifacts.length,2);
  assert.equal(extras.notebookChatTurns.length,2);
  assert.equal(extras.examCampaigns.length,1);
  assert.equal(extras.teacherReminders.length,1);
  for(const list of [extras.studioArtifacts,extras.notebookChatTurns,extras.examCampaigns,extras.teacherReminders]){
   assert.ok(list.every(item=>!Object.hasOwn(item,'owner_id')));
  }

  // Đảm bảo sharing.js dùng chung context identity với storage.js.
  const batch=await sharing.selectedExamBackup([{id:selectedId,title:'Đề chọn',questions:[]}]);
  assert.equal(seenRequests.at(-1).headers['X-Workspace-Context'],'team:gv-a');
  assert.equal(batch.format,'tro-ly-soan-de-batch');
  assert.equal(batch.studioArtifacts.length,1);
  assert.equal(batch.studioArtifacts[0].exam_id,selectedId);
  assert.equal(batch.studioArtifacts[0].owner_id,undefined);
  assert.equal(batch.notebookChatTurns.length,1);
  assert.equal(batch.notebookChatTurns[0].exam_id,selectedId);
  assert.equal(batch.notebookChatTurns[0].owner_id,undefined);

  // Đề không có artifact/chat -> không đính kèm trường rỗng.
  const emptyBatch=await sharing.selectedExamBackup([{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',title:'Đề trống',questions:[]}]);
  assert.equal('studioArtifacts' in emptyBatch,false);
  assert.equal('notebookChatTurns' in emptyBatch,false);

  // 404 hoặc 503 not_migrated -> allWorkspaceExtras trả null; selectedExamBackup vẫn xuất gói lô sạch.
  globalThis.fetch=async()=>({ok:false,status:404,json:async()=>({detail:'Not Found'})});
  assert.equal(await storage.allWorkspaceExtras(),null);
  globalThis.fetch=async()=>({ok:false,status:503,json:async()=>({code:'not_migrated',error:'Chưa chuyển'})});
  assert.equal(await storage.allWorkspaceExtras(),null);
  const batch404=await sharing.selectedExamBackup([{id:selectedId,title:'Đề chọn',questions:[]}]);
  assert.equal(batch404.exams.length,1);
  assert.equal('studioArtifacts' in batch404,false);
  assert.equal('notebookChatTurns' in batch404,false);

  // Offline (fetch reject) -> allWorkspaceExtras trả null; selectedExamBackup không ném lỗi.
  globalThis.fetch=async()=>{throw Error('Failed to fetch');};
  assert.equal(await storage.allWorkspaceExtras(),null);
  const batchOffline=await sharing.selectedExamBackup([{id:selectedId,title:'Đề chọn',questions:[]}]);
  assert.equal(batchOffline.exams.length,1);

  // Lỗi HTTP 500 -> allWorkspaceExtras ném Error tiếng Việt; selectedExamBackup fallback an toàn.
  globalThis.fetch=async()=>({ok:false,status:500,json:async()=>({error:'Lỗi máy chủ'})});
  await assert.rejects(storage.allWorkspaceExtras(),/Lỗi máy chủ|sao lưu mở rộng|Chưa đọc được/);
  const batch500=await sharing.selectedExamBackup([{id:selectedId,title:'Đề chọn',questions:[]}]);
  assert.equal(batch500.exams.length,1);
  assert.equal('studioArtifacts' in batch500,false);
 }finally{
  h.restore();
 }
});

test('Chrome + FastAPI: Dark Mode tự kích hoạt trên team-login & online-login (đóng/mở tab đăng ký), backup() và previewRestore/restoreBackup',async()=>{
 const dataDir=await mkdtemp(path.join(os.tmpdir(),'wave5-backup-contrast-'));
 const server=await startWorkspaceServer(dataDir);
 const browser=await chromium.launch({headless:true,executablePath:chromePath()});
 try{
  const context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true});
  const loginPage=await context.newPage();
  const pageErrors=[];
  loginPage.on('pageerror',err=>pageErrors.push(err.message));

  await loginPage.goto(server.base+'/#home',{waitUntil:'domcontentloaded'});
  await loginPage.locator('header.top .design-rail').waitFor({state:'visible',timeout:15000});
  await loginPage.evaluate(()=>localStorage.setItem('theme','dark'));

  // 1a) team-login.html: tự kích hoạt Dark Mode, mở/đóng tab đăng ký, hiện lỗi & đạt AA.
  await loginPage.route(server.base+'/api/account/*',async route=>{
   await route.fulfill({status:400,contentType:'application/json; charset=utf-8',body:JSON.stringify({error:'Mã mời thử nghiệm không hợp lệ.'})});
  });
  const teamHtml=(await readFile(path.join(ROOT,'assets/team-login.html'),'utf8')).replace('<html lang="vi">',`<html lang="vi"><base href="${server.base}/">`);
  await loginPage.setContent(teamHtml,{waitUntil:'networkidle'});
  assert.equal(await loginPage.evaluate(()=>document.documentElement.dataset.theme),'dark');
  assert.equal(await loginPage.evaluate(()=>getComputedStyle(document.querySelector('main')).backgroundColor),'rgb(17, 24, 39)');
  assert.deepEqual(await loginPage.evaluate(auditDarkContrast),[],'team-login login tab');

  await loginPage.locator('[data-mode="register"]').click();
  await loginPage.locator('#team-login [name="name"]').waitFor({state:'visible'});
  await loginPage.locator('#team-login [name="name"]').fill('Giáo viên A');
  await loginPage.locator('#team-login [name="email"]').fill('giaovien@example.test');
  await loginPage.locator('#team-login [name="password"]').fill('matkhau123456');
  await loginPage.locator('#team-login [name="inviteCode"]').fill('INVITE-CODE-1234567890');
  await loginPage.locator('#team-login button[type="submit"]').click();
  await loginPage.waitForFunction(()=>Boolean(document.querySelector('#login-feedback')?.textContent?.trim()));
  assert.deepEqual(await loginPage.evaluate(auditDarkContrast),[],'team-login register tab + feedback');

  await loginPage.locator('[data-mode="login"]').click();
  await loginPage.waitForFunction(()=>document.querySelector('#team-login [name="inviteCode"]')?.disabled===true);
  assert.deepEqual(await loginPage.evaluate(auditDarkContrast),[],'team-login back to login tab');

  // 1b) online-login.html: tự kích hoạt Dark Mode, mở/đóng đăng ký, hiện lỗi & đạt AA.
  const onlineHtml=(await readFile(path.join(ROOT,'assets/online-login.html'),'utf8')).replace('<html lang="vi">',`<html lang="vi"><base href="${server.base}/">`);
  await loginPage.setContent(onlineHtml,{waitUntil:'networkidle'});
  assert.equal(await loginPage.evaluate(()=>document.documentElement.dataset.theme),'dark');
  assert.equal(await loginPage.evaluate(()=>getComputedStyle(document.querySelector('main')).backgroundColor),'rgb(17, 24, 39)');
  assert.deepEqual(await loginPage.evaluate(auditDarkContrast),[],'online-login initial');

  await loginPage.locator('#registration-toggle').click();
  await loginPage.locator('#registration-fields').waitFor({state:'visible'});
  await loginPage.locator('#online-login [name="email"]').fill('giaovien@example.test');
  await loginPage.locator('#online-login [name="password"]').fill('matkhau123456');
  await loginPage.locator('#online-login [name="name"]').fill('Giáo viên A');
  await loginPage.locator('#online-login [name="inviteCode"]').fill('INVITE-CODE-1234567890');
  await loginPage.locator('#login-submit').click();
  await loginPage.waitForFunction(()=>Boolean(document.querySelector('#login-error')?.textContent?.trim()));
  assert.deepEqual(await loginPage.evaluate(auditDarkContrast),[],'online-login register open + error');

  await loginPage.locator('#registration-toggle').click();
  await loginPage.waitForFunction(()=>document.querySelector('#registration-fields')?.hidden===true);
  assert.deepEqual(await loginPage.evaluate(auditDarkContrast),[],'online-login register closed');
  await loginPage.unroute(server.base+'/api/account/*');
  await loginPage.close();

  // 2) app.js backup() nối /api/workspace/backup/extras (mocked route) và fallback 404 an toàn.
  const page=await context.newPage();
  page.on('pageerror',err=>pageErrors.push(err.message));
  await page.goto(server.base+'/#home',{waitUntil:'domcontentloaded'});
  await page.locator('header.top .design-rail').waitFor({state:'visible',timeout:15000});
  const examId='66666666-6666-4666-8666-666666666666';
  const extrasFixture=buildValidWave5Extras(examId,'77777777-7777-4777-8777-777777777777');
  await page.route('**/api/workspace/backup/extras',async route=>{
   await route.fulfill({status:200,contentType:'application/json; charset=utf-8',body:JSON.stringify(extrasFixture)});
  });

  await page.locator('.exam-nav > summary').click();
    await page.locator('.exam-nav[open] [data-action="library"]').click();
  await openWorkspaceFileMenu(page);
  const [download200]=await Promise.all([
   page.waitForEvent('download'),
   page.locator('.floating-panel [data-action="backup-local"]').click(),
  ]);
  const downloaded200=JSON.parse(await readFile(await download200.path(),'utf8'));
  assert.equal(downloaded200.format,'tro-ly-soan-de');
  assert.equal(downloaded200.studioArtifacts.length,2);
  assert.equal(downloaded200.notebookChatTurns.length,2);
  assert.equal(downloaded200.examCampaigns.length,1);
  assert.equal(downloaded200.teacherReminders.length,1);
  assert.equal(downloaded200.studioArtifacts[0].owner_id,undefined);
  assert.equal(downloaded200.notebookChatTurns[0].owner_id,undefined);
  assert.equal(downloaded200.examCampaigns[0].owner_id,undefined);
  assert.equal(downloaded200.teacherReminders[0].owner_id,undefined);

  await page.unroute('**/api/workspace/backup/extras');
  await page.route('**/api/workspace/backup/extras',async route=>{
   await route.fulfill({status:404,contentType:'application/json; charset=utf-8',body:JSON.stringify({detail:'Not Found'})});
  });
  await page.waitForTimeout(1400);
  await openWorkspaceFileMenu(page);
  const [download404]=await Promise.all([
   page.waitForEvent('download'),
   page.locator('.floating-panel [data-action="backup-local"]').click(),
  ]);
  const downloaded404=JSON.parse(await readFile(await download404.path(),'utf8'));
  assert.equal(downloaded404.format,'tro-ly-soan-de');
  assert.equal('studioArtifacts' in downloaded404,false);
  assert.equal('notebookChatTurns' in downloaded404,false);
  await page.unroute('**/api/workspace/backup/extras');

  // 3) startWorkspaceServer: previewRestore + restoreBackup với bản sao chứa studioArtifacts (draft_quiz) & notebookChatTurns.
  const fullBackup={
   format:'tro-ly-soan-de',
   version:1,
   savedAt:new Date().toISOString(),
   state:{
    current:examId,
    prefs:[{id:'pref-1',text:'Giữ chuẩn GDPT 2018',scopeType:'all'}],
    exams:[
     {
      id:examId,
      revision:2,
      title:'Đề khôi phục Wave 5',
      subject:'Toán',
      grade:'9',
      minutes:45,
      questions:[
       {
        id:'88888888-8888-4888-8888-888888888888',
        v:1,
        type:'mcq',
        level:0,
        stem:'Nghiệm của $2x - 4 = 0$ là?',
        options:['$x = 1$','$x = 2$','$x = 3$','$x = 4$'],
        answer:1,
        answerKnown:true,
        points:1,
       },
      ],
      docs:[],
      matrix:[],
      history:[],
      undo:[],
      redo:[],
      chat:[],
      data:[],
      quote:{text:'',versions:[]},
     },
    ],
   },
   files:{},
   studioArtifacts:[extrasFixture.studioArtifacts[0]].map(({owner_id,...rest})=>rest),
   notebookChatTurns:[extrasFixture.notebookChatTurns[0]].map(({owner_id,...rest})=>rest),
   examCampaigns:extrasFixture.examCampaigns.map(({owner_id,...rest})=>rest),
   teacherReminders:extrasFixture.teacherReminders.map(({owner_id,...rest})=>rest),
  };

  const restoreOut=await page.evaluate(async backup=>{
   const db=await import('/storage.js');
   await db.get('state');
   const preview=await db.previewRestore(backup);
   const restored=await db.restoreBackup(backup,preview.revision);
   const extrasAfter=await db.allWorkspaceExtras();
   return {preview,restored,extrasAfter};
  },fullBackup);

  assert.ok(Number.isSafeInteger(restoreOut.preview.revision));
  assert.equal(restoreOut.restored.restored,true);
  assert.equal(restoreOut.restored.revision,restoreOut.preview.revision+1);

  const stateRes=await fetch(server.base+'/api/kv?key=state');
  assert.equal(stateRes.status,200);
  const stateJson=await stateRes.json();
  assert.equal(stateJson.value.current,examId);
  assert.equal(stateJson.value.exams[0].title,'Đề khôi phục Wave 5');

  const campsJson=await (await fetch(server.base+'/api/campaigns')).json();
  assert.equal(campsJson.campaigns.length,1);
  assert.equal(campsJson.campaigns[0].id,extrasFixture.examCampaigns[0].id);

  const remsJson=await (await fetch(server.base+'/api/reminders')).json();
  assert.equal(remsJson.reminders.length,1);
  assert.equal(remsJson.reminders[0].id,extrasFixture.teacherReminders[0].id);

  assert.equal(restoreOut.preview.studioArtifacts,1);
  assert.equal(restoreOut.preview.notebookChatTurns,1);
  assert.notEqual(restoreOut.extrasAfter,null);
  assert.equal(restoreOut.extrasAfter.studioArtifacts.length,1);
  assert.equal(restoreOut.extrasAfter.studioArtifacts[0].kind,'draft_quiz');
  assert.equal(restoreOut.extrasAfter.notebookChatTurns.length,1);
  assert.equal(restoreOut.extrasAfter.notebookChatTurns[0].turn_id,'turn-wave5-1');

  // 4) Mở lại Workspace -> tab Studio thấy nguyên vẹn bài trắc nghiệm nháp vừa khôi phục,
  // tạo thêm 1 bộ Thẻ hỏi-đáp thật vào SQLite rồi bấm Sao lưu JSON thật (không mock).
  await page.goto('about:blank');
  await page.goto(server.base+'/#workspace',{waitUntil:'domcontentloaded'});
  await page.locator('.sidebar .tabs [data-studio-tab]').waitFor({state:'visible',timeout:15000});
  await page.locator('.sidebar .tabs [data-studio-tab]').click();
  await page.locator('[data-studio-list]').filter({hasText:'Bài trắc nghiệm nháp Wave 5'}).waitFor({timeout:15000});
  await page.locator('[data-studio-create="flashcards"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-studio-tab-count]')?.textContent?.trim()==='2',{},{timeout:15000});

  await page.waitForTimeout(1400);
  await page.locator('.exam-nav > summary').click();
    await page.locator('.exam-nav[open] [data-action="library"]').click();
  await openWorkspaceFileMenu(page);
  const [downloadReal]=await Promise.all([
   page.waitForEvent('download'),
   page.locator('.floating-panel [data-action="backup-local"]').click(),
  ]);
  const downloadedReal=JSON.parse(await readFile(await downloadReal.path(),'utf8'));
  assert.equal(downloadedReal.studioArtifacts.length,2);
  assert.ok(downloadedReal.studioArtifacts.some(a=>a.kind==='draft_quiz'&&a.title==='Bài trắc nghiệm nháp Wave 5'));
  assert.ok(downloadedReal.studioArtifacts.some(a=>a.kind==='flashcards'));
  assert.equal(downloadedReal.notebookChatTurns.length,1);
  assert.equal(downloadedReal.notebookChatTurns[0].turn_id,'turn-wave5-1');
  assert.equal(downloadedReal.examCampaigns.length,1);
  assert.equal(downloadedReal.teacherReminders.length,1);

  assert.deepEqual(pageErrors,[]);
 }finally{
  await browser.close();
  server.stop();
  await rm(dataDir,{recursive:true,force:true}).catch(()=>{});
 }
});
