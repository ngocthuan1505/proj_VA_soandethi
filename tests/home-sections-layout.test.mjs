import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank, uid} from '../assets/ui/core.js';
import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: bố cục tiếp tục bàn soạn, KPI và môn học dùng theme hiện có', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-home-sections-'));
  const {base, stop} = await startWorkspaceServer(dir);
  let browser;
  try {
    const exams = Array.from({length: 4}, (_, i) => {
      const e = blank(['Toán', 'Tin học', 'Ngữ văn', 'Vật lí'][i]);
      e.title = ['Đề giữa học kỳ I', 'KHMT & ứng dụng', 'Đọc hiểu văn bản', 'Ôn tập vật lí'][i];
      e.grade = i === 2 ? '10' : '12'; e.updated = Date.now() - i * 60000;
      e.questions = [{id: uid(), v: 1, type: 'mcq', stem: 'Giá trị của $1+1$ bằng bao nhiêu?', options: ['1','2','3','4'], answer: 1, answerKnown: true, points: 1, explanation: ''}];
      return e;
    });
    assert.equal((await fetch(base + '/api/kv', {method:'PUT', headers:{Origin:base,'Content-Type':'application/json'}, body:JSON.stringify({key:'state',value:{version:1,current:exams[0].id,exams,prefs:[]}})})).status,200);
    browser = await dependency('playwright-core').chromium.launch({headless:true, executablePath:chromePath()});
    const page = await browser.newPage({viewport:{width:1600,height:1200}});
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/#home');
    await page.locator('.home-recent-section').waitFor();
    assert.equal(await page.locator('.home-recent-card').count(),3);
    assert.equal(await page.locator('.home-kpi-card').count(),3);
    assert.deepEqual(await page.locator('.home-subj-number').allTextContents(),['01','02','03','04','05','06','07','08','09']);
    assert.deepEqual(await page.locator('.home-subj-btn').evaluateAll(nodes=>nodes.map(n=>n.dataset.subjectId)),['toan-12','van-12','anh-12','ly-12','hoa-12','sinh-11','su-12','dia-12','tin-12']);
    const desktop=await page.locator('.home-recent-card').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {top:r.top,width:r.width,height:r.height};}));
    assert.ok(Math.max(...desktop.map(r=>r.top))-Math.min(...desktop.map(r=>r.top))<=2);
    assert.ok(Math.max(...desktop.map(r=>r.height))-Math.min(...desktop.map(r=>r.height))<=2);
    assert.ok(desktop.every(r=>r.height>=220));
    const colors=[];
    for(const theme of ['light','dark']) {
      await page.evaluate(async value=>(await import('/assets/responsive-shell.js')).setTheme(value),theme);
      await page.locator('.home-recent-card').first().evaluate(async n=>{getComputedStyle(n).backgroundColor;await Promise.all(n.getAnimations().map(a=>a.finished.catch(()=>{})));});
      colors.push(await page.locator('.home-recent-card').first().evaluate(n=>getComputedStyle(n).backgroundColor));
      if(process.env.HOME_SECTION_CAPTURE) {
        await page.locator('.home-recent-section').evaluate(n=>n.scrollIntoView({block:'start',behavior:'instant'}));
        await page.screenshot({path:path.join(process.env.HOME_SECTION_CAPTURE,`home-sections-${theme}.png`)});
      }
    }
    assert.notEqual(colors[0],colors[1], 'Thẻ dùng theme động, không khóa palette demo');
    await page.setViewportSize({width:390,height:844});
    const mobile=await page.locator('.home-recent-card').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
    assert.ok(mobile[0]<mobile[1]&&mobile[1]<mobile[2]);
    assert.ok(await page.locator('.home-view').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await page.setViewportSize({width:1600,height:1200});
    await page.locator('.home-recent-card').first().click();
    await page.locator('.paper').waitFor();
    assert.equal(await page.locator('.title-input').inputValue(),exams[0].title);
    assert.deepEqual(errors,[]);
  } finally {await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
