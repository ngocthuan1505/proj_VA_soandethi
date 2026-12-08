import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../core.js';
import {menuIcon} from '../menu-icons.js';
import {renderAnalyticsModalHTML} from '../vip-tools.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 17 Unit: menuIcon toggle-left dùng sidebar không fallback more; renderAnalyticsModalHTML chỉ dựng 1 thanh SVG nhận thức và không lặp cảnh báo đã tách khối', () => {
  const toggleIcon = menuIcon('toggle-left');
  assert.ok(toggleIcon.includes('data-menu-icon="sidebar"'));
  assert.equal(toggleIcon.includes('data-menu-icon="more"'), false);
  const exam = {
    docs: [{id: 'd1', name: 'SGK.pdf'}],
    questions: [
      {id: 'q1', v: 1, type: 'mcq', stem: 'Câu 1', options: ['a', 'b'], answer: 0, topic: 'Hàm số', level: 0, points: 1, source: {docId: 'd1'}},
      {id: 'q2', v: 1, type: 'mcq', stem: 'Câu 2', options: ['a', 'b'], answer: null, answerKnown: false, topic: 'Hàm số', level: 0, points: 1, source: null},
      {id: 'q3', v: 1, type: 'mcq', stem: 'Câu 2', options: ['a', 'b'], answer: 1, topic: 'Hàm số', level: 0, points: 1, source: {docId: 'd1'}},
    ],
  };

  const report = {
    readinessScore: 68,
    totalQuestions: 3,
    totalPoints: 3,
    targetPoints: 10,
    pointsDelta: -7,
    estimatedMinutes: 5,
    examMinutes: 45,
    approvedCount: 0,
    levelDistribution: [
      {level: 0, label: 'Nhận biết', count: 3, points: 3, percent: 100},
      {level: 1, label: 'Thông hiểu', count: 0, points: 0, percent: 0},
      {level: 2, label: 'Vận dụng', count: 0, points: 0, percent: 0},
      {level: 3, label: 'Vận dụng cao', count: 0, points: 0, percent: 0},
    ],
    typeDistribution: [{type: 'mcq', label: 'Trắc nghiệm', count: 3, points: 3}],
    answerDistribution: {A: 1, B: 1, C: 0, D: 0, totalMcq: 2, maxStreak: 1, imbalanced: false, streakQuestions: []},
    sourceCoverage: {
      totalQuestions: 3,
      citedQuestions: 2,
      uncitedQuestions: 1,
      coveragePercent: 66.7,
      bySource: [{docId: 'd1', label: 'SGK.pdf', count: 2}],
    },
    matrixBalance: {
      hasMatrix: true,
      balanced: false,
      levels: [{level: 0, label: 'Nhận biết', actualCount: 3, targetCount: 1, deltaCount: 2}],
      rows: [],
      warnings: [{severity: 'warning', code: 'matrix_level_mismatch', message: 'Mức Nhận biết dư 2 câu so với ma trận.'}],
    },
    duplicates: [{q1Index: 1, q2Index: 2, similarity: 1}],
    issues: [
      {severity: 'warning', code: 'duplicate_question', questionIndex: 2, message: 'Câu 2 và Câu 3 có nội dung tương đồng cao (100%).'},
      {severity: 'warning', code: 'missing_source_citation', questionId: 'q2', questionNumber: 2, questionIndex: 1, message: 'Câu 2 chưa gắn tài liệu nguồn trích dẫn.'},
      {severity: 'warning', code: 'matrix_level_mismatch', message: 'Mức Nhận biết dư 2 câu so với ma trận.'},
      {severity: 'error', code: 'missing_answer', questionId: 'q2', questionIndex: 1, message: 'Câu 2 chưa có đáp án đúng.'},
    ],
  };

  const html = renderAnalyticsModalHTML(report, exam);
  assert.equal((html.match(/class="analytics-level-svg"/g) || []).length, 1);
  assert.equal(html.includes('analytics-level-bar'), false);
  assert.ok(html.includes('data-analytics-source-coverage'));
  assert.ok(html.includes('data-analytics-matrix-balance'));
  assert.match(html, /<h3>Cảnh báo &amp; Gợi ý \(1\)<\/h3>/);

  const bottomSection = (html.split(/<h3>Cảnh báo &amp; Gợi ý \(\d+\)<\/h3>/)[1] || '').split('</section>')[0];
  assert.ok(bottomSection.includes('Câu 2 chưa có đáp án đúng.'));
  assert.equal(bottomSection.includes('missing_source_citation'), false);
  assert.equal(bottomSection.includes('matrix_level_mismatch'), false);
  assert.equal(bottomSection.includes('duplicate_question'), false);

  const noExtraReport = {...report, issues: report.issues.slice(0, 3)};
  const noExtraHtml = renderAnalyticsModalHTML(noExtraReport, exam);
  assert.match(noExtraHtml, /<h3>Cảnh báo &amp; Gợi ý \(0\)<\/h3>/);
});

test('Round 17 Chrome + FastAPI: Mobile 390x844 mở được Mục lục/Nguồn/Studio, Esc & Xem menu hoạt động, Analytics 1 thanh SVG không lặp cảnh báo', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r17-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.title = 'Đề kiểm thử Vòng 17';
    const baseQ = {
      id: crypto.randomUUID(),
      v: 1,
      type: 'mcq',
      stem: 'Câu hỏi mẫu',
      options: ['A', 'B', 'C', 'D'],
      answer: 0,
      answerKnown: true,
      explanation: '',
      topic: 'Đại số',
      level: 0,
      points: 1,
      check: null,
    };
    seedExam.questions = [
      {...structuredClone(baseQ), id: crypto.randomUUID(), stem: 'Giải phương trình bậc hai $x^2 - 5x + 6 = 0$.', source: null, answer: 1, answerKnown: true},
      {...structuredClone(baseQ), id: crypto.randomUUID(), stem: 'Giải phương trình bậc hai $x^2 - 5x + 6 = 0$.', source: null, answer: 0, answerKnown: true},
      {...structuredClone(baseQ), id: crypto.randomUUID(), stem: 'Tính đạo hàm của hàm số $y = x^3$.', source: null, answer: null, answerKnown: false},
    ];
    seedExam.matrix = [{topic: 'Đại số', type: 'mcq', targets: [1, 0, 0, 0], points: 10}];

    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.equal(kvRes.status, 200);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });

    // 1. Mobile 390x844: Mục lục -> mở .sidebar.open dùng Nguồn/Studio/× -> Trợ lý/Bàn soạn/Esc đóng gọn gàng
    const mobilePage = await browser.newPage({viewport: {width: 390, height: 844}});
    const pageErrors = [];
    const consoleErrors = [];
    mobilePage.on('pageerror', (err) => pageErrors.push(err.message));
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await mobilePage.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').waitFor({state: 'visible'});

    const tabsLayout = await mobilePage.evaluate(() => {
      const leftBtn = document.querySelector('.ux-view-tabs [data-action="toggle-left"]');
      const editBtn = document.querySelector('.ux-view-tabs [data-action="show-editor"]');
      const aiBtn = document.querySelector('.ux-view-tabs [data-action="toggle-ai"]');
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        leftBox: leftBtn?.getBoundingClientRect().toJSON(),
        editBox: editBtn?.getBoundingClientRect().toJSON(),
        aiBox: aiBtn?.getBoundingClientRect().toJSON(),
        expanded: leftBtn?.getAttribute('aria-expanded'),
      };
    });
    assert.equal(tabsLayout.overflowX, false);
    assert.equal(tabsLayout.expanded, 'false');
    assert.ok(tabsLayout.leftBox.height >= 40 && tabsLayout.aiBox.right <= 390, JSON.stringify(tabsLayout));

    // Bấm Mục lục -> mở .sidebar.open trên 390x844
    await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').click();
    await mobilePage.locator('.sidebar.open').waitFor({state: 'visible'});
    const openAudit = await mobilePage.evaluate(() => {
      const sb = document.querySelector('.sidebar.open');
      const closeBtn = sb?.querySelector('[data-action="collapse-outline"], [data-action="toggle-left"]');
      const tabs = [...sb.querySelectorAll('.tabs button')].map((b) => ({
        text: b.textContent.trim(),
        rect: b.getBoundingClientRect().toJSON(),
      }));
      const toggleLeftBtn = document.querySelector('.ux-view-tabs [data-action="toggle-left"]');
      return {
        sbRect: sb.getBoundingClientRect().toJSON(),
        closeVisible: Boolean(closeBtn && closeBtn.getBoundingClientRect().width > 0 && closeBtn.getBoundingClientRect().height > 0),
        tabs,
        expanded: toggleLeftBtn?.getAttribute('aria-expanded'),
        active: toggleLeftBtn?.classList.contains('active'),
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    assert.equal(openAudit.expanded, 'true');
    assert.equal(openAudit.active, true);
    assert.equal(openAudit.closeVisible, true);
    assert.equal(openAudit.overflowX, false);
    assert.ok(openAudit.sbRect.right <= 390 && openAudit.sbRect.top >= 56, JSON.stringify(openAudit.sbRect));
    assert.ok(openAudit.tabs.some((t) => /Nguồn/i.test(t.text)) && openAudit.tabs.some((t) => /Studio/i.test(t.text)));

    // Bấm tab Nguồn & Studio trong .sidebar.open vẫn giữ drawer mở
    await mobilePage.locator('.sidebar.open .tabs button').filter({hasText: 'Studio'}).click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 1);
    await mobilePage.locator('.sidebar.open .tabs button').filter({hasText: 'Nguồn'}).click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 1);

    // Bấm nút đóng ngay trong header của .sidebar.open -> đóng gọn
    await mobilePage.locator('.sidebar.open [data-action="collapse-outline"], .sidebar.open [data-action="toggle-left"]').first().click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 0);
    assert.equal(await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').getAttribute('aria-expanded'), 'false');

    // Mở lại Mục lục để kiểm tra chuyển qua Trợ lý
    await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 1);

    // Bấm Trợ lý -> đóng .sidebar.open & mở aside.assistant.open
    await mobilePage.locator('.ux-view-tabs [data-action="toggle-ai"]').click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 0);
    assert.equal(await mobilePage.locator('aside.assistant.open').count(), 1);
    assert.equal(await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').getAttribute('aria-expanded'), 'false');

    // Bấm Mục lục lại -> đóng assistant & mở lại .sidebar.open; rồi bấm Bàn soạn -> đóng gọn
    await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 1);
    assert.equal(await mobilePage.locator('aside.assistant.open').count(), 0);
    await mobilePage.locator('.ux-view-tabs [data-action="show-editor"]').click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 0);

    // Mở lại Mục lục rồi nhấn Escape -> đóng .sidebar.open
    await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').click();
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 1);
    await mobilePage.keyboard.press('Escape');
    assert.equal(await mobilePage.locator('.sidebar.open').count(), 0);
    assert.equal(await mobilePage.locator('.ux-view-tabs [data-action="toggle-left"]').getAttribute('aria-expanded'), 'false');

    await mobilePage.close();

    // 2. Desktop 1280x800: ẩn nút Mục lục mobile trên .ux-view-tabs, mở được qua menu Xem, và Analytics chỉ có 1 thanh SVG & không lặp cảnh báo
    const deskPage = await browser.newPage({viewport: {width: 1280, height: 800}});
    deskPage.on('pageerror', (err) => pageErrors.push(err.message));
    deskPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await deskPage.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await deskPage.locator('.paper').waitFor({state: 'visible'});
    assert.equal(await deskPage.locator('.ux-view-tabs [data-action="toggle-left"]').isVisible(), false);

    // Menu Xem có mục Mở / đóng Tài liệu · Studio
    await deskPage.locator('.menubar [data-menu="view"]').click();
    const viewMenuToggle = deskPage.locator('.document-menu [data-action="toggle-left"]');
    await viewMenuToggle.waitFor({state: 'visible'});
    assert.match(await viewMenuToggle.textContent(), /Tài liệu\s*·\s*Studio/i);
    await viewMenuToggle.click();
    assert.equal(await deskPage.locator('.workspace.outline-collapsed').count(), 1);
    await deskPage.locator('.menubar [data-menu="view"]').click();
    await deskPage.locator('.document-menu [data-action="toggle-left"]').click();
    assert.equal(await deskPage.locator('.workspace.outline-collapsed').count(), 0);

    // Mở Mở rộng -> Phân tích
    await deskPage.locator('header.top .teaching-nav summary').click();
    await deskPage.locator('header.top [data-action="exam-analytics"]').click();
    await deskPage.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});

    const analyticsAudit = await deskPage.evaluate(() => {
      const modal = document.querySelector('#dialog .analytics-modal');
      const sections = [...modal.querySelectorAll('.analytics-section')];
      const bottomSection = modal.querySelector('[data-analytics-issues]') || sections.at(-1);
      const svg = modal.querySelector('.analytics-level-svg');
      const rects = [...(svg?.querySelectorAll('rect') || [])];
      return {
        svgCount: modal.querySelectorAll('.analytics-level-svg').length,
        barCount: modal.querySelectorAll('.analytics-level-bar').length,
        svgWidth: svg?.getBoundingClientRect().width || 0,
        rectWidthSum: rects.reduce((s, r) => s + r.getBoundingClientRect().width, 0),
        bottomHeading: bottomSection?.querySelector('h3')?.textContent || '',
        bottomIssueCodes: [...(bottomSection?.querySelectorAll('[data-issue-code]') || [])].map((el) => el.dataset.issueCode),
        bottomText: bottomSection?.textContent || '',
      };
    });
    assert.equal(analyticsAudit.svgCount, 1);
    assert.equal(analyticsAudit.barCount, 0);
    assert.ok(analyticsAudit.svgWidth > 100 && analyticsAudit.rectWidthSum >= analyticsAudit.svgWidth - 2, JSON.stringify(analyticsAudit));
    assert.equal(analyticsAudit.bottomIssueCodes.includes('duplicate_question'), false);
    assert.equal(analyticsAudit.bottomIssueCodes.includes('missing_source_citation'), false);
    assert.equal(analyticsAudit.bottomIssueCodes.includes('matrix_level_mismatch'), false);

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
