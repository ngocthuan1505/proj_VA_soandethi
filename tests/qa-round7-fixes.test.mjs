import test from 'node:test';
import {revealExportControl} from './export-controls.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 7 Chrome + FastAPI: bảo vệ Esc #sketch-board, #q-meta-form đổi loại + Ctrl+Z + choiceGroup xuất HTML & Dark contrast bell badge', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r7-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r7-1';
    seedExam.title = 'Đề kiểm thử Vòng 7';
    seedExam.grade = '9';
    seedExam.minutes = 45;

    const mkQ = (id, stem, points) => {
      const q = {
        id,
        v: 1,
        type: 'mcq',
        stem,
        options: [`PA A (${id})`, `PA B (${id})`, `PA C (${id})`, `PA D (${id})`],
        answer: 1,
        answerKnown: true,
        explanation: 'Giải thích R7',
        topic: 'Hàm số',
        level: 0,
        points,
        check: {version: 1, status: 'consistent', problems: []},
      };
      approveQuestion(q);
      return q;
    };

    seedExam.questions = [
      mkQ('r7-q1', 'Câu 1 dùng chung R7 ($x + 1 = 2$)', 5),
      mkQ('r7-q2', 'Câu 2 nhánh A R7 ($2x = 4$)', 5),
      mkQ('r7-q3', 'Câu 3 nhánh B R7 ($3x = 6$)', 5),
    ];

    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.equal(kvRes.status, 200);

    // Tạo 1 nhắc lịch đến hạn để .proactive-bell-badge hiển thị badgeCount >= 1 trên #home
    const remRes = await fetch(`${base}/api/reminders`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Nhắc rà soát đề R7',
        kind: 'review',
        targetType: 'exam',
        targetId: seedExam.id,
        remindAt: Date.now() - 60_000,
      }),
    });
    assert.ok([200, 201].includes(remRes.status), `POST /api/reminders failed: ${remRes.status}`);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const page = await browser.newPage({viewport: {width: 1280, height: 800}});
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 3. Dark Mode contrast cho .proactive-bell-badge >= 4.5 và .home-cta-row không kẹt transition background
    await page.goto(`${base}/#home`, {waitUntil: 'domcontentloaded'});
    await page.locator('.proactive-bell-badge').first().waitFor({state: 'visible'});
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
      localStorage.setItem('theme', 'dark');
    });
    await page.waitForTimeout(300);

    const badgeAudit = await page.evaluate(() => {
      const lum = (rgb) =>
        rgb
          .slice(0, 3)
          .map((x) => {
            const c = x / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          })
          .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
      const parseRgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);

      const badge = document.querySelector('.proactive-bell-badge');
      const badgeCss = getComputedStyle(badge);
      const fg = parseRgb(badgeCss.color);
      const bg = parseRgb(badgeCss.backgroundColor);
      const l1 = lum(fg);
      const l2 = lum(bg);
      const badgeRatio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

      const ctaSecondary = document.querySelector('.home-cta-row button:not(.primary)');
      const ctaTransition = getComputedStyle(ctaSecondary).transitionProperty;
      return {
        badgeText: badge.textContent.trim(),
        badgeBg: badgeCss.backgroundColor,
        badgeRatio: +badgeRatio.toFixed(2),
        ctaTransition,
      };
    });
    assert.ok(Number(badgeAudit.badgeText) >= 1, `Badge phải >= 1, nhận ${badgeAudit.badgeText}`);
    assert.ok(badgeAudit.badgeRatio >= 4.5, `Badge dark mode contrast ${badgeAudit.badgeRatio} < 4.5 (${badgeAudit.badgeBg})`);
    assert.ok(!/background/i.test(badgeAudit.ctaTransition), `home-cta-row không được transition background: ${badgeAudit.ctaTransition}`);

    // Về Light mode và vào bàn soạn
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
      localStorage.setItem('theme', 'light');
    });
    await page.goto(base, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
    await page.locator('#q-r7-q1').waitFor({state: 'visible'});

    // 1. #sketch-board: rỗng nét -> Esc đóng ngay; có nét -> focus canvas -> Esc hiện cảnh báo giữ nét -> Tiếp tục -> Esc -> Thoát
    await page.locator('#q-r7-q1 .stem-editor .tiptap').first().click();
    await page.locator('.menubar .menu-button[data-menu="insert"]').click();
    await page.locator('.floating-panel [data-action="studio-sketch"]').click();
    await page.locator('#sketch-board canvas').waitFor({state: 'visible'});

    await page.locator('#sketch-board canvas').focus();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('.menubar .menu-button[data-menu="insert"]').click();
    await page.locator('.floating-panel [data-action="studio-sketch"]').click();
    await page.locator('#sketch-board canvas').waitFor({state: 'visible'});

    const box = await page.locator('#sketch-board canvas').boundingBox();
    await page.mouse.move(box.x + 80, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + 130, {steps: 5});
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector('#sketch-board [type="submit"]')?.disabled);

    await page.locator('#sketch-board canvas').focus();
    await page.keyboard.press('Escape');
    await page.locator('#sketch-board [data-sketch-confirm-close]').waitFor({state: 'visible'});
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('dialog')?.open)), true);
    assert.equal(
      await page.evaluate(() => Boolean(document.activeElement?.matches?.('[data-sketch-keep]'))),
      true,
      'Sau Esc có nét vẽ phải focus nút Tiếp tục vẽ',
    );

    await page.locator('#sketch-board [data-sketch-keep]').click();
    await page.waitForFunction(() => document.querySelector('#sketch-board [data-sketch-confirm-close]')?.hidden === true);
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('dialog')?.open)), true);

    await page.keyboard.press('Escape');
    await page.locator('#sketch-board [data-sketch-discard]').waitFor({state: 'visible'});
    await page.locator('#sketch-board [data-sketch-discard]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 2a. #q-meta-form: đổi MCQ -> Tự luận hiện [data-type-change-warning], lưu rồi Ctrl+Z khôi phục nguyên 4 PA + đáp án
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('#q-r7-q1 [data-action="question-meta"]').click();
    await page.locator('#q-meta-form').waitFor({state: 'visible'});

    await page.locator('#q-meta-form select[name="type"]').selectOption('essay');
    await page.locator('#q-meta-form [data-type-change-warning]').waitFor({state: 'visible'});
    const warnText = (await page.locator('#q-meta-form [data-type-change-warning]').innerText()).trim();
    assert.ok(warnText.includes('Ctrl+Z') && warnText.includes('phương án'));

    await page.locator('#q-meta-form select[name="type"]').selectOption('mcq');
    await page.waitForFunction(() => document.querySelector('#q-meta-form [data-type-change-warning]')?.hidden === true);

    await page.locator('#q-meta-form select[name="type"]').selectOption('essay');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    let kvState = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    let q1 = kvState.value.exams.find((x) => x.id === 'exam-r7-1').questions[0];
    assert.equal(q1.type, 'essay');
    assert.deepEqual(q1.options, []);

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => {
      const opts = document.querySelectorAll('#q-r7-q1 .option');
      return opts.length === 4;
    });
    const restoredOptTexts = await page.locator('#q-r7-q1 .option').evaluateAll((els) =>
      els.map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
    );
    assert.ok(restoredOptTexts.some((t) => t.includes('PA A (r7-q1)')));
    assert.ok(restoredOptTexts.some((t) => t.includes('PA D (r7-q1)')));
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    kvState = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    q1 = kvState.value.exams.find((x) => x.id === 'exam-r7-1').questions[0];
    assert.equal(q1.type, 'mcq');
    assert.deepEqual(q1.options, ['PA A (r7-q1)', 'PA B (r7-q1)', 'PA C (r7-q1)', 'PA D (r7-q1)']);
    assert.equal(q1.answer, 1);
    assert.equal(q1.answerKnown, true);

    // 2b. Gán choiceGroup = Tự chọn A / Tự chọn B qua #q-meta-form và xuất /api/save-export
    await page.locator('#q-r7-q2 [data-action="question-meta"]').click();
    await page.locator('#q-meta-form select[name="choiceGroup"]').selectOption('Tự chọn A');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('#q-r7-q3 [data-action="question-meta"]').click();
    await page.locator('#q-meta-form select[name="choiceGroup"]').selectOption('Tự chọn B');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    const [saveExportRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/save-export') && res.request().method() === 'POST'),
      (async () => {
        await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
        await page.locator('.document-menu [data-action="export"]').click();
        await revealExportControl(page, '#dialog [data-action="export-file"][data-format="html"][data-teacher="false"]');
        await page.locator('#dialog [data-action="export-file"][data-format="html"][data-teacher="false"]').click();
      })(),
    ]);
    assert.equal(saveExportRes.status(), 200);
    await page.locator('#dialog a.saved-export-link').waitFor({state: 'visible'});
    const exportHref = await page.locator('#dialog a.saved-export-link').getAttribute('href');
    const htmlRes = await page.request.get(new URL(exportHref, base).href);
    assert.equal(htmlRes.status(), 200);
    const exportedHtml = await htmlRes.text();
    assert.ok(exportedHtml.includes('PHẦN CHUNG'), 'Bản xuất phải có PHẦN CHUNG');
    assert.ok(exportedHtml.includes('Tự chọn A'), 'Bản xuất phải có Tự chọn A');
    assert.ok(exportedHtml.includes('Tự chọn B'), 'Bản xuất phải có Tự chọn B');

    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
    }
  }
});
