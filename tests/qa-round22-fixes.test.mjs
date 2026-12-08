import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 22 Chrome + FastAPI: chặn file ma trận 0 byte/.exe, Dark Mode contrast #home-prompt-submit & .tm-primary, #home mở thẳng GDPT 2018 & tablet 768x1024', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r22-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r22-e2e';
    seedExam.title = 'Đề kiểm thử Vòng 22';
    seedExam.grade = '11';
    seedExam.minutes = 45;
    seedExam.matrix = [{topic: 'Hàm số', type: 'mcq', pointsQ4: 40, targets: [1, 0, 0, 0]}];
    seedExam.questions = [
      {
        id: 'q-r22-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 10,
        stem: 'Tìm giá trị của $y = x + 1$ tại $x = 1$.',
        options: ['2', '1', '0', '-1'],
        answer: 0,
        answerKnown: true,
        explanation: 'Thay $x = 1$ thu được $y = 2$.',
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
          prefs: [],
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
    const conflictResponses = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('response', res => {
      if (res.status() === 409) conflictResponses.push({url: res.url(), status: res.status()});
    });

    // 1. Chặn file ma trận 0 byte và .exe tại client cho [data-read-matrix-file]
    let matrixApiCalls = 0;
    await page.route('**/api/ai/matrix', async route => {
      matrixApiCalls += 1;
      await route.fulfill({status: 200, json: {matrix: [], count: 0, sentToAI: false}});
    });

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});
    await page.locator('header.top [data-menu="view"]').click(); await page.locator('.menu-list [data-action="matrix"]').click();
    await page.locator('#dialog[open]').waitFor({state: 'visible'});
    await page.getByRole('button', {name: 'Đọc ma trận từ tệp'}).click();
    await page.locator('.matrix-chat-session .matrix-file-import[open] [data-matrix-file]').waitFor({state: 'visible'});

    await page.locator('.matrix-chat-session [data-matrix-file]').setInputFiles({
      name: 'rong.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.alloc(0),
    });
    await page.locator('.matrix-chat-session [data-read-matrix-file]').click();
    const statusLoc = page.locator('.matrix-chat-session [data-matrix-file-status]');
    await statusLoc.filter({hasText: 'Tệp đang rỗng (0 byte)'}).waitFor({timeout: 5000});

    await page.locator('.matrix-chat-session [data-matrix-file]').setInputFiles({
      name: 'khong-hop-le.exe',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('MZ\x90\x00', 'binary'),
    });
    await page.waitForTimeout(50);
    await page.locator('.matrix-chat-session [data-read-matrix-file]').click();
    await statusLoc.filter({hasText: 'Định dạng tệp chưa hỗ trợ'}).waitFor({timeout: 5000});

    assert.equal(matrixApiCalls, 0, 'Tệp 0 byte và .exe phải bị chặn ở client, không gọi /api/ai/matrix');
    assert.deepEqual(conflictResponses, [], 'Không được có HTTP 409 khi chặn file tại client');
    assert.deepEqual(consoleErrors, [], 'Chặn file 0 byte/.exe không được tạo console.error');
    await page.locator('.matrix-chat-session [data-close-plan]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.unroute('**/api/ai/matrix');

    // 2. Dark Mode WCAG AA (>= 4.5:1) trên #home-prompt-submit (#home) và .tm-primary (#teaching-tools editor)
    await page.goto(`${base}/#home`, {waitUntil: 'domcontentloaded'});
    await page.locator('#home-prompt-submit').waitFor({state: 'visible', timeout: 10000});
    await page.locator('[data-theme-toggle]').click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

    const measureContrast = () => page.evaluate(() => {
      const parseRgb = str => {
        const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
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
      const inspect = el => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        const fg = parseRgb(cs.color);
        const bg = parseRgb(cs.backgroundColor);
        return {
          color: cs.color,
          bg: cs.backgroundColor,
          ratio: fg && bg ? ratio(fg, bg) : 0,
        };
      };
      return {
        homeSubmit: inspect(document.getElementById('home-prompt-submit')),
        tmPrimary: inspect(document.querySelector('.tm-editor-page .tm-primary')),
      };
    });

    const homeContrast = await measureContrast();
    assert.ok(
      homeContrast.homeSubmit && homeContrast.homeSubmit.ratio >= 4.5,
      `#home-prompt-submit Dark Mode phải >= 4.5:1 (thực tế ${JSON.stringify(homeContrast.homeSubmit)})`,
    );

    // Kiểm tra nút "Ma trận GDPT 2018" và "Ma trận CV 7991 / THPT 2025" dùng open-gdpt-presets
    const homePresetActions = await page.evaluate(() => ({
      heroBtn: document.querySelector('.home-tools-strip button:first-child')?.getAttribute('data-action'),
      bentoBtn: Array.from(document.querySelectorAll('.home-bento-card button')).find(b => /Ma trận GDPT 2018/.test(b.textContent || ''))?.getAttribute('data-action'),
    }));
    assert.equal(homePresetActions.heroBtn, 'open-gdpt-presets');
    assert.equal(homePresetActions.bentoBtn, 'open-gdpt-presets');

    // 3. Mở 1 ma trận trong editor -> quay về #home -> bấm "Ma trận GDPT 2018" mở thẳng thư viện & #gdpt-2018-presets (4 thẻ)
    await page.locator('.home-bento-card [data-action="open-gdpt-presets"]').click();
    await page.locator('[data-action="tm-new"]').waitFor({state: 'visible', timeout: 10000});
    await page.locator('[data-action="tm-new"]').click();
    await page.locator('.tm-editor-page .tm-primary').waitFor({state: 'visible', timeout: 10000});

    const tmContrast = await measureContrast();
    assert.ok(
      tmContrast.tmPrimary && tmContrast.tmPrimary.ratio >= 4.5,
      `.tm-primary Dark Mode phải >= 4.5:1 (thực tế ${JSON.stringify(tmContrast.tmPrimary)})`,
    );

    // Kiểm tra tablet 768x1024 trong .tm-editor-page: .tm-header-tag[data-action="tm-back"] hiển thị & overflowX=false
    await page.setViewportSize({width: 768, height: 1024});
    await page.waitForTimeout(100);
    const tabletAudit = await page.evaluate(() => {
      const backBtn = document.querySelector('.tm-header-tag[data-action="tm-back"]');
      const cs = backBtn ? getComputedStyle(backBtn) : null;
      const rect = backBtn?.getBoundingClientRect();
      return {
        exists: Boolean(backBtn),
        display: cs?.display || '',
        width: rect?.width || 0,
        height: rect?.height || 0,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    assert.equal(tabletAudit.exists, true);
    assert.notEqual(tabletAudit.display, 'none', `Nút ‹ Ma trận & đặc tả phải hiện ở 768x1024: ${JSON.stringify(tabletAudit)}`);
    assert.ok(tabletAudit.width > 40 && tabletAudit.height > 20, `Kích thước .tm-header-tag bất thường: ${JSON.stringify(tabletAudit)}`);
    assert.equal(tabletAudit.overflowX, false, `Tablet 768x1024 không được tràn ngang: ${JSON.stringify(tabletAudit)}`);

    // Quay về #home qua logo (không bấm tm-back, activeId vẫn còn trong teaching-matrix.js)
    await page.locator('.tm-document-header .mach-logo').click();
    await page.locator('#home-prompt-submit').waitFor({state: 'visible', timeout: 10000});

    // Bấm "Ma trận GDPT 2018" -> phải reset activeId để mở thẳng thư viện & 4 thẻ #gdpt-2018-presets
    await page.locator('.home-bento-card [data-action="open-gdpt-presets"]').click();
    await page.locator('#gdpt-2018-presets .gdpt-preset-card').first().waitFor({state: 'visible', timeout: 10000});
    assert.equal(await page.locator('#gdpt-2018-presets .gdpt-preset-card').count(), 4);
    assert.equal(await page.locator('.tm-library').count(), 1);
    assert.equal(await page.locator('.tm-editor-page').count(), 0);

    assert.deepEqual(conflictResponses, []);
    assert.deepEqual(consoleErrors, []);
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
