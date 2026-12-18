import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 23 Chrome + FastAPI: khối ngữ liệu passageGroup trên .paper, modal Cách ra đề 390x844 không che .alert.success & #pref-edit-form chặn chuỗi toàn khoảng trắng', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r23-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Ngữ văn');
    seedExam.id = 'exam-r23-e2e';
    seedExam.title = 'Đề kiểm thử Vòng 23';
    seedExam.grade = '10';
    seedExam.minutes = 45;
    seedExam.matrix = [{topic: 'Đọc hiểu', type: 'mcq', pointsQ4: 20, targets: [2, 0, 0, 0]}];
    seedExam.questions = [
      {
        id: 'q-r23-1',
        v: 1,
        type: 'mcq',
        topic: 'Đọc hiểu',
        level: 0,
        points: 5,
        stem: 'Xác định phương thức biểu đạt chính của đoạn trích trên.',
        options: ['Tự sự', 'Nghị luận', 'Miêu tả', 'Biểu cảm'],
        answer: 0,
        answerKnown: true,
        explanation: 'Ngữ liệu kể sự việc theo trình tự thời gian.',
      },
      {
        id: 'q-r23-2',
        v: 1,
        type: 'mcq',
        topic: 'Đọc hiểu',
        level: 0,
        points: 5,
        stem: 'Chi tiết mở đầu đoạn trích gợi lên điều gì?',
        options: ['Không gian buổi sáng', 'Cơn mưa chiều', 'Cảnh đêm khuya', 'Tiếng trống trường'],
        answer: 0,
        answerKnown: true,
        explanation: 'Câu mở đầu miêu tả ánh nắng buổi sáng.',
      },
    ];

    const seedPrefs = [
      {
        id: 'pref-r23-1',
        text: 'Ưu tiên ngữ liệu ngắn gọn, rõ mạch văn.',
        kind: 'instruction',
        maxWords: 30,
        scopeType: 'all',
        subject: '',
        grade: '',
        confirmedAt: Date.now(),
      },
    ];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: seedExam.id,
          exams: [seedExam],
          trash: [],
          prefs: seedPrefs,
          teachingMatrices: [],
        },
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});

    // 1. Gắn chung passageGroup (tiêu đề + nhiều dòng) cho Câu 1 & Câu 2 qua modal Thông tin câu
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('#q-q-r23-1 [data-action="question-meta"]').first().click();
    await page.locator('#q-meta-form').waitFor({state: 'visible'});
    await page.locator('#q-meta-form .q-passage-details summary').click();
    await page.locator('#q-meta-form [name="passageTitle"]').fill('Đoạn đọc hiểu buổi sáng');
    await page.locator('#q-meta-form [name="passageText"]').fill('Dòng 1: Buổi sáng nắng nhẹ trên sân trường.\nDòng 2: Tiếng gió khẽ qua hàng cây.');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('#q-q-r23-2 [data-action="question-meta"]').first().click();
    await page.locator('#q-meta-form').waitFor({state: 'visible'});
    await page.locator('#q-meta-form .q-passage-details summary').click();
    const groupValue = await page.locator('#q-meta-form [name="passageGroup"] option').nth(1).getAttribute('value');
    assert.ok(groupValue, 'Phải có nhóm ngữ liệu vừa tạo ở Câu 1');
    await page.locator('#q-meta-form [name="passageGroup"]').selectOption(groupValue);
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Chế độ Giáo viên: 1 banner Câu 1–2, đủ 2 đoạn <p>, có nút Sửa ngữ liệu hoạt động thật
    const teacherBanner = page.locator('.paper .q-passage-banner');
    assert.equal(await teacherBanner.count(), 1);
    assert.match(await teacherBanner.innerText(), /Đoạn đọc hiểu buổi sáng/);
    assert.match(await teacherBanner.innerText(), /Câu 1–2/);
    assert.equal(await teacherBanner.locator('.q-passage-banner-body p').count(), 2);
    assert.equal(await teacherBanner.locator('.q-passage-edit-btn').count(), 1);
    await teacherBanner.locator('.q-passage-edit-btn').click();
    await page.locator('#dialog[open] #q-meta-form').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Bật Dark Mode và kiểm tra độ tương phản chữ/nút trong .q-passage-banner >= 4.5:1
    await page.locator('[data-theme-toggle]').click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

    const bannerContrast = await page.evaluate(() => {
      const parseRgb = str => {
        const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null;
      };
      const lum = ([r, g, b]) => {
        const f = c => {
          const v = c / 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (fg, bg) => {
        const l1 = lum(fg);
        const l2 = lum(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const resolveBg = el => {
        let cur = el;
        while (cur) {
          const rgba = parseRgb(getComputedStyle(cur).backgroundColor);
          if (rgba && rgba[3] > 0.1) return rgba;
          cur = cur.parentElement;
        }
        return [255, 255, 255, 1];
      };
      const banner = document.querySelector('.paper .q-passage-banner');
      return ['b', '.q-passage-range', '.q-passage-banner-body p', '.q-passage-edit-btn'].map(sel => {
        const el = banner?.querySelector(sel);
        const fg = el ? parseRgb(getComputedStyle(el).color) : null;
        const bg = el ? resolveBg(el) : null;
        return {sel, ratio: fg && bg ? ratio(fg, bg) : 0, fg: fg?.join(','), bg: bg?.join(',')};
      });
    });
    for (const item of bannerContrast) {
      assert.ok(item.ratio >= 4.5, `Dark Mode .q-passage-banner (${item.sel}) phải >= 4.5:1: ${JSON.stringify(item)}`);
    }

    // Chế độ Học sinh: giữ đúng 1 banner Câu 1–2, ẩn nút Sửa ngữ liệu
    await page.locator('.ux-view-tabs [data-action="view-student"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .q-passage-edit-btn').length === 0);
    assert.equal(await page.locator('.paper .q-passage-banner').count(), 1);
    assert.match(await page.locator('.paper .q-passage-banner').innerText(), /Câu 1–2/);

    // 2. Mở Cách ra đề của thầy cô ở 390x844 Dark Mode -> overflowX=false và .alert.success không bị .modal-foot che
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('.sidebar .design-side-actions [data-action="memory"], .menubar [data-menu="tools"]').first().waitFor({state: 'attached'});
    await page.evaluate(() => {
      document.querySelector('[data-action="memory"]')?.click();
    });
    await page.locator('#dialog[open] #pref-form').waitFor({state: 'visible'});
    await page.waitForTimeout(100);

    const memoryMobileLayout = await page.evaluate(() => {
      const dlg = document.getElementById('dialog');
      const alertEl = dlg?.querySelector('.alert.success');
      const foots = [...(dlg?.querySelectorAll('.modal-foot') || [])];
      const lastFoot = foots.at(-1);
      alertEl?.scrollIntoView({block: 'nearest'});
      const alertRect = alertEl?.getBoundingClientRect();
      const lastFootRect = lastFoot?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        hasAlert: Boolean(alertRect),
        hasLastFoot: Boolean(lastFootRect),
        alertBottom: alertRect?.bottom ?? 0,
        lastFootTop: lastFootRect?.top ?? 0,
        lastFootPos: lastFoot ? getComputedStyle(lastFoot).position : '',
      };
    });
    assert.equal(memoryMobileLayout.overflowX, false, `Mobile 390px Cách ra đề không được tràn ngang: ${JSON.stringify(memoryMobileLayout)}`);
    assert.equal(memoryMobileLayout.hasAlert, true);
    assert.equal(memoryMobileLayout.hasLastFoot, true);
    assert.equal(memoryMobileLayout.lastFootPos, 'static');
    assert.ok(
      memoryMobileLayout.alertBottom <= memoryMobileLayout.lastFootTop + 0.5,
      `.alert.success bị .modal-foot đè lên: ${JSON.stringify(memoryMobileLayout)}`,
    );

    // 3. Sửa một yêu cầu qua #pref-edit-form với chuỗi toàn khoảng trắng "   " -> [data-dialog-feedback] & 0 console.error
    await page.locator('#dialog [data-action="edit-pref"][data-id="pref-r23-1"]').click();
    await page.locator('#pref-edit-form').waitFor({state: 'visible'});
    await page.locator('#pref-edit-form [name="text"]').fill('   ');
    await page.locator('#pref-edit-form button[type="submit"]').click();
    const feedbackLoc = page.locator('#dialog [data-dialog-feedback]');
    await feedbackLoc.waitFor({state: 'visible'});
    assert.match(await feedbackLoc.innerText(), /Nhập yêu cầu trước khi lưu\./);

    assert.deepEqual(consoleErrors, [], `Không được phát sinh console.error: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
