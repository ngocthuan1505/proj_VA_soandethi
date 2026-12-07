import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../core.js';
import {renderAnalyticsModalHTML, renderBankPreviewDrawerHTML, renderQuestionBankItemsHTML} from '../vip-tools.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

function createTinyWavBuffer() {
  const buf = Buffer.alloc(52);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(44, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(8000, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(8, 40);
  buf.fill(0x80, 44, 52);
  return buf;
}

test('Round 6 unit: vip-tools định dạng dấu phẩy tiếng Việt cho điểm câu ngân hàng và phần trăm phân tích', () => {
  const bankHtml = renderQuestionBankItemsHTML([
    {
      id: 'qb-vi-1',
      subject: 'Toán',
      grade: '9',
      topic: 'Hàm số',
      qtype: 'mcq',
      level: 0,
      points: 0.5,
      question: {stem: 'Câu 0,5 điểm', options: ['A', 'B', 'C', 'D'], points: 0.5},
    },
    {
      id: 'qb-vi-2',
      subject: 'Toán',
      grade: '9',
      topic: 'Hình học',
      qtype: 'short',
      level: 1,
      points: 0.25,
      question: {stem: 'Câu 0,25 điểm', answerText: '4', points: 0.25},
    },
  ]);
  assert.ok(bankHtml.includes('0,5 điểm'));
  assert.ok(bankHtml.includes('0,25 điểm'));
  assert.ok(!bankHtml.includes('0.5 điểm'));
  assert.ok(!bankHtml.includes('0.25 điểm'));

  const drawerHtml = renderBankPreviewDrawerHTML({
    id: 'qb-vi-3',
    subject: 'Ngữ văn',
    grade: '9',
    qtype: 'essay',
    level: 2,
    points: 1.5,
    question: {stem: 'Viết đoạn văn', points: 1.5, rubric: [{text: 'Ý chính', points: 0.75}]},
  });
  assert.ok(drawerHtml.includes('1,5 điểm'));
  assert.ok(drawerHtml.includes('0,75 đ'));

  const analyticsHtml = renderAnalyticsModalHTML(
    {
      readinessScore: 72,
      totalQuestions: 23,
      totalPoints: 1.5,
      targetPoints: 10,
      pointsDelta: -8.5,
      estimatedMinutes: 20,
      examMinutes: 45,
      approvedCount: 1,
      levelDistribution: [
        {level: 0, label: 'Nhận biết', count: 6, points: 1.5, percent: 26.1},
        {level: 1, label: 'Thông hiểu', count: 17, points: 8.5, percent: 73.9},
        {level: 2, label: 'Vận dụng', count: 0, points: 0, percent: 0},
        {level: 3, label: 'Vận dụng cao', count: 0, points: 0, percent: 0},
      ],
      typeDistribution: [{type: 'mcq', label: 'Trắc nghiệm', count: 23, points: 1.5}],
      answerDistribution: {A: 6, B: 6, C: 6, D: 5, totalMcq: 23, maxStreak: 1, imbalanced: false},
      duplicates: [],
      issues: [],
    },
    {minutes: 45, questions: []},
  );
  assert.ok(analyticsHtml.includes('(26,1%)'));
  assert.ok(analyticsHtml.includes('(73,9%)'));
  assert.ok(analyticsHtml.includes('1,5 điểm'));
  assert.ok(analyticsHtml.includes('<strong>1,5<span>/10đ</span></strong>'));
  assert.ok(analyticsHtml.includes('style="width:26.1%'));
  assert.ok(!analyticsHtml.includes('>26.1%<'));
});

test('Round 6 Chrome + FastAPI: Escape đóng modal #home, SGK 1280x720/390x844, nhãn Priority+, lỗi SVG Đặt lại, Audio scope & Thống kê tiếng Việt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r6-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r6-1';
    seedExam.title = 'Đề kiểm thử Vòng 6';
    seedExam.grade = '9';
    seedExam.minutes = 45;
    seedExam.questions = [
      {
        id: 'r6-q1',
        v: 1,
        type: 'mcq',
        stem: 'Câu 1 hình học để sửa SVG và gắn Audio',
        options: ['A', 'B', 'C', 'D'],
        answer: 0,
        answerKnown: true,
        level: 0,
        points: 0.25,
      },
    ];
    for (let i = 2; i <= 23; i += 1) {
      seedExam.questions.push({
        id: `r6-q${i}`,
        v: 1,
        type: 'mcq',
        stem: `Câu ${i} nội dung khác nhau để kiểm tra tỷ lệ phần trăm`,
        options: ['1', '2', '3', '4'],
        answer: i % 4,
        answerKnown: true,
        level: i <= 6 ? 0 : 1,
        points: i <= 6 ? 0.25 : 0.5,
      });
    }

    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.equal(kvRes.status, 200);

    const bankRes = await fetch(`${base}/api/question-bank`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        subject: 'Toán',
        grade: '9',
        topic: 'Hàm số',
        qtype: 'mcq',
        level: 1,
        points: 0.5,
        question: {stem: 'Câu ngân hàng nửa điểm R6', options: ['A', 'B', 'C', 'D'], answer: 0, points: 0.5},
      }),
    });
    assert.ok([200, 201].includes(bankRes.status), `POST /api/question-bank status=${bankRes.status}`);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1 + 5c. #home: nút trong Trợ lý Chủ động + phím Escape đóng cả 3 modal
    await page.goto(`${base}/#home`, {waitUntil: 'domcontentloaded'});
    await page.locator('.proactive-bell-btn, [data-action="open-proactive-center"]').first().waitFor({state: 'visible'});

    await page.locator('[data-action="open-proactive-center"]').first().click();
    await page.locator('#dialog[open]').waitFor({state: 'visible'});
    const centerBtns = page.locator('#dialog .proactive-center-head .buttons button');
    assert.equal(await centerBtns.count(), 2);
    assert.equal((await centerBtns.nth(0).innerText()).trim(), '+ Chiến dịch mới');
    assert.equal((await centerBtns.nth(1).innerText()).trim(), '+ Nhắc lịch');

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('[data-action="open-new-campaign"]:visible').first().click();
    await page.locator('#new-campaign-form').waitFor({state: 'visible'});
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('[data-action="open-new-reminder"]:visible').first().click();
    await page.locator('#new-reminder-form').waitFor({state: 'visible'});
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Kiểm tra nút "+ Chiến dịch mới" bên trong Trợ lý Chủ động mở thẳng form chiến dịch
    await page.locator('[data-action="open-proactive-center"]').first().click();
    await page.locator('#dialog .proactive-center-head [data-action="open-new-campaign"]').click();
    await page.locator('#new-campaign-form').waitFor({state: 'visible'});
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 5b. Kho đề: giữ collapsed mặc định và đổi nhãn <summary>
    await page.locator('header.top [data-action="library"]').click();
    await page.locator('#dialog .wb-library-backup').waitFor({state: 'visible'});
    const backupState = await page.evaluate(() => {
      const det = document.querySelector('#dialog .wb-library-backup');
      return {
        open: Boolean(det?.open),
        summary: det?.querySelector('summary')?.textContent?.trim() || '',
      };
    });
    assert.equal(backupState.open, false);
    assert.equal(backupState.summary, 'Sao lưu & khôi phục (.json)');
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Vào bàn soạn
    await page.goto(base, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});

    // 2. SGK modal tại 1280x720 và 390x844
    if (!(await page.locator('[data-action="lesson-sources"]:visible').count())) {
      const srcTab = page.locator('.sidebar-tabs button, .nav-tabs button, [data-tab="sources"], [data-notebook-tab]').filter({hasText: 'Nguồn'}).first();
      if (await srcTab.count()) await srcTab.click();
    }
    if (!(await page.locator('[data-action="lesson-sources"]:visible').count())) {
      await page.locator('header.top [data-action="toggle-ai"]:visible').first().click();
    }
    const disclosureSummary = page.locator('details.assistant-source-disclosure:not([open]) > summary');
    if (!(await page.locator('[data-action="lesson-sources"]:visible').count()) && await disclosureSummary.count()) {
      await disclosureSummary.first().click();
    }
    await page.locator('[data-action="lesson-sources"]:visible').first().click();
    await page.locator('#dialog .sgk-modal').waitFor({state: 'visible'});
    await page.locator('#dialog .sgk-lesson-row input[type="checkbox"]').first().waitFor({state: 'visible'});

    const personalSummaryBox = await page.evaluate(() => {
      const sum = document.querySelector('#dialog .sgk-personal-box summary');
      const filters = document.querySelector('#dialog .sgk-filters');
      const rSum = sum?.getBoundingClientRect();
      const rFilt = filters?.getBoundingClientRect();
      return {
        h: rSum?.height || 0,
        bottom: rSum?.bottom || 0,
        filtersTop: rFilt?.top || 0,
      };
    });
    assert.ok(personalSummaryBox.h >= 16, `summary SGK cá nhân bị co còn ${personalSummaryBox.h}px`);
    assert.ok(personalSummaryBox.bottom <= personalSummaryBox.filtersTop + 2, 'summary SGK cá nhân bị bộ lọc che');
    await page.locator('#dialog .sgk-personal-box > summary').click();
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('#dialog .sgk-personal-box')?.open)), true);
    await page.locator('#dialog .sgk-personal-box > summary').click();
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('#dialog .sgk-personal-box')?.open)), false);

    const cbs = page.locator('#dialog .sgk-lesson-row input[type="checkbox"]');
    const pickCount = Math.min(4, await cbs.count());
    assert.ok(pickCount >= 4, 'Phải có ít nhất 4 bài SGK để kiểm chứng chips ở 1280x720');
    for (let i = 0; i < 4; i += 1) {
      await cbs.nth(i).check();
    }
    await page.locator('#dialog [data-lesson-selected-chips]:not([hidden])').waitFor({state: 'visible'});
    assert.equal(await page.locator('#dialog [data-lesson-selected-chips] button').count(), 4);

    const sgkDesktopMetrics = await page.evaluate(() => {
      const dlg = document.getElementById('dialog');
      const dlgRect = dlg.getBoundingClientRect();
      const chips = dlg.querySelector('.sgk-footer-summary .lesson-selected-chips');
      const chipsRect = chips.getBoundingClientRect();
      const footBtns = [...dlg.querySelectorAll('.sgk-footer-actions button')];
      const maxBtnBottom = Math.max(...footBtns.map((b) => b.getBoundingClientRect().bottom));
      return {
        dlgBottom: dlgRect.bottom,
        maxBtnBottom,
        chipsHeight: chipsRect.height,
        chipsMaxHeight: getComputedStyle(chips).maxHeight,
      };
    });
    assert.ok(
      sgkDesktopMetrics.maxBtnBottom <= sgkDesktopMetrics.dlgBottom + 1,
      `Nút .sgk-footer tràn khỏi #dialog (${sgkDesktopMetrics.maxBtnBottom} > ${sgkDesktopMetrics.dlgBottom})`,
    );
    assert.ok(sgkDesktopMetrics.chipsHeight <= 56, `Khung chips quá cao (${sgkDesktopMetrics.chipsHeight}px)`);

    // Kiểm cả khi mở đồng thời Thêm học liệu cá nhân + 4 chips ở 1280x720 không tràn đáy #dialog
    await page.locator('#dialog .sgk-personal-box > summary').click();
    const sgkOpenMetrics = await page.evaluate(() => {
      const dlg = document.getElementById('dialog');
      const dlgRect = dlg.getBoundingClientRect();
      const footBtns = [...dlg.querySelectorAll('.sgk-footer-actions button')];
      return {
        dlgBottom: dlgRect.bottom,
        maxBtnBottom: Math.max(...footBtns.map((b) => b.getBoundingClientRect().bottom)),
      };
    });
    assert.ok(
      sgkOpenMetrics.maxBtnBottom <= sgkOpenMetrics.dlgBottom + 1,
      `Khi mở .sgk-personal-box + 4 chips ở 1280x720 vẫn tràn đáy (${sgkOpenMetrics.maxBtnBottom} > ${sgkOpenMetrics.dlgBottom})`,
    );
    await page.locator('#dialog .sgk-personal-box > summary').click();

    // 390x844 SGK tabs wrap
    await page.setViewportSize({width: 390, height: 844});
    const sgkMobileTabs = await page.evaluate(() => {
      const dlg = document.getElementById('dialog');
      const dlgRect = dlg.getBoundingClientRect();
      const tabsEl = dlg.querySelector('.sgk-tabs');
      const tabsStyle = getComputedStyle(tabsEl);
      const tabs = [...dlg.querySelectorAll('.sgk-tab')];
      const maxTabRight = Math.max(...tabs.map((t) => t.getBoundingClientRect().right));
      return {
        flexWrap: tabsStyle.flexWrap,
        overflowX: tabsStyle.overflowX,
        dlgRight: dlgRect.right,
        maxTabRight,
        tabCount: tabs.length,
      };
    });
    assert.equal(sgkMobileTabs.tabCount, 5);
    assert.equal(sgkMobileTabs.flexWrap, 'wrap');
    assert.equal(sgkMobileTabs.overflowX, 'visible');
    assert.ok(sgkMobileTabs.maxTabRight <= sgkMobileTabs.dlgRight + 1, 'Tab SGK vẫn tràn mép phải 390x844');

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Nhãn Priority+ trên màn hình hẹp ép tràn toolbar (900x720 mở AI)
    await page.setViewportSize({width: 900, height: 720});
    if (await page.locator('.workspace.chat-hidden').count()) {
      await page.locator('header.top [data-action="toggle-ai"]:visible').first().click();
    }
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.locator('[data-priority-more="toolbar"]:visible').first().waitFor({state: 'visible'});
    await page.locator('[data-priority-more="toolbar"]:visible').first().click();
    await page.locator('.priority-more-popover').waitFor({state: 'visible'});
    const priorityLabels = await page.evaluate(() =>
      [...document.querySelectorAll('.priority-more-popover .priority-more-item-label')].map((el) => el.textContent.trim()),
    );
    assert.ok(priorityLabels.includes('Giảm cỡ chữ') || await page.locator('.font-size-control [aria-label="Giảm cỡ chữ"]:visible').count(), `Thiếu nhãn Giảm cỡ chữ: ${JSON.stringify(priorityLabels)}`);
    assert.ok(priorityLabels.includes('Tăng cỡ chữ') || await page.locator('.font-size-control [aria-label="Tăng cỡ chữ"]:visible').count(), `Thiếu nhãn Tăng cỡ chữ: ${JSON.stringify(priorityLabels)}`);
    assert.ok(priorityLabels.includes('Thêm công cụ'), `Thiếu nhãn Thêm công cụ: ${JSON.stringify(priorityLabels)}`);
    for (const lbl of priorityLabels) {
      assert.match(lbl, /[\p{L}\p{N}]/u, `Nhãn Priority+ chỉ toàn ký tự biểu tượng: ${lbl}`);
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.priority-more-popover'));

    // Trở về 1280x720 kiểm tra 4, 5a, 6
    await page.setViewportSize({width: 1280, height: 720});

    // 4. SVG figure: lỗi JSON rõ ràng + Đặt lại xóa #figure-error
    await page.locator('.stem-editor .tiptap').first().click();
    const insertMenuBtn = page.locator('.editor-toolbar [data-menu="insert"]:visible').first();
    if (await insertMenuBtn.count()) {
      await insertMenuBtn.click();
    } else {
      await page.locator('[data-priority-more="toolbar"]:visible').first().click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: 'Thêm công cụ'}).first().click();
    }
    await page.locator('.floating-panel [data-action="geometry"]').click();
    await page.locator('#figure-form').waitFor({state: 'visible'});
    await page.locator('#figure-form details.figure-advanced summary').click();
    await page.locator('#figure-spec').fill('{bad-json');
    const liveErr = (await page.locator('#figure-error').innerText()).trim();
    assert.ok(liveErr.includes('Thông số tọa độ hình') || liveErr.includes('cú pháp JSON'));
    assert.ok(!liveErr.includes('Kết nối hoặc dữ liệu vừa nhận'));

    await page.locator('#figure-form button[type="submit"]').click();
    const submitFeedback = (await page.locator('#dialog [data-dialog-feedback]').innerText()).trim();
    const afterSubmitErr = (await page.locator('#figure-error').innerText()).trim();
    assert.ok(!submitFeedback.includes('Kết nối hoặc dữ liệu vừa nhận'), `Toast bị nhầm thành lỗi kết nối: ${submitFeedback}`);
    assert.ok(submitFeedback.includes('Thông số tọa độ hình'));
    assert.ok(afterSubmitErr.includes('Thông số tọa độ hình'));

    await page.locator('#figure-form [data-action="studio-reset-figure"]').click();
    await page.waitForFunction(() => (document.getElementById('figure-error')?.textContent || '').trim() === '');
    assert.ok((await page.locator('#figure-preview svg').count()) >= 1);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 5a. Đổi phạm vi Câu/Đề ngay trong #audio-attach-form
    const directMedia = page.locator('.editor-toolbar [data-action="studio-media"]:visible').first();
    if (await directMedia.count()) {
      await directMedia.click();
    } else {
      await page.locator('[data-priority-more="toolbar"]:visible').first().click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: 'Đa phương tiện'}).first().click();
    }
    await page.locator('.media-menu [data-action="insert-audio"], .media-menu [data-action="exam-audio"]').first().click();
    await page.locator('#audio-attach-form').waitFor({state: 'visible'});
    const targetSelect = page.locator('#audio-attach-form [data-audio-target-select]');
    await targetSelect.selectOption('exam');
    assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'), 'exam');
    await targetSelect.selectOption('question:r6-q1');
    assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'), 'question');
    assert.equal(await page.locator('#audio-attach-form').getAttribute('data-id'), 'r6-q1');
    await page.locator('#audio-attach-form input[name="audioFile"]').setInputFiles({
      name: 'r6-q1.wav',
      mimeType: 'audio/wav',
      buffer: createTinyWavBuffer(),
    });
    await page.locator('#audio-attach-form input[name="title"]').fill('Audio riêng câu 1');
    await page.locator('#audio-attach-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('#q-r6-q1 audio').waitFor({state: 'attached'});
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});
    const kvAfterAudio = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    const savedExam = kvAfterAudio.value.exams.find((x) => x.id === 'exam-r6-1');
    assert.equal(savedExam.audio, undefined);
    assert.equal(savedExam.questions[0].audio?.title, 'Audio riêng câu 1');

    // 6. Dấu phẩy tiếng Việt trong Ngân hàng câu hỏi & Phân tích đề trên Chrome thật
    await page.locator('.design-rail [data-action="question-bank"]').click();
    await page.locator('#dialog .qbank-card').first().waitFor({state: 'visible'});
    const bankText = await page.locator('#dialog').innerText();
    assert.ok(bankText.includes('0,5 điểm'), `Ngân hàng câu hỏi chưa hiện 0,5 điểm: ${bankText}`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('.design-rail .teaching-nav summary').click();
    await page.locator('.design-rail .teaching-nav-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog .analytics-modal').waitFor({state: 'visible'});
    const analyticsText = await page.locator('#dialog .analytics-modal').innerText();
    assert.ok(analyticsText.includes('26,1%'), `Phân tích đề chưa dùng dấu phẩy 26,1%: ${analyticsText}`);
    assert.ok(analyticsText.includes('73,9%'), `Phân tích đề chưa dùng dấu phẩy 73,9%: ${analyticsText}`);
    assert.ok(analyticsText.includes('1,5 điểm'), `Phân tích đề chưa dùng dấu phẩy 1,5 điểm: ${analyticsText}`);
    assert.ok(analyticsText.includes('8,5 điểm'), `Phân tích đề chưa dùng dấu phẩy 8,5 điểm: ${analyticsText}`);

    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
    }
  }
});
