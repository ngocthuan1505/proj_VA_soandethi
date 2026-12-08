import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank} from '../core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 13 Chrome + FastAPI: Lối vào Định dạng trang & 2 cột, khử lặp .passage-box khi xem trước mã đề, đồng bộ Kho đề sau ?copy= & banner 409 Thùng rác', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r13-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const passageId = 'p-r13-1';
    const seedExam = blank('Ngữ văn');
    seedExam.title = 'Đề kiểm thử Vòng 13';
    seedExam.grade = '10';
    seedExam.minutes = 45;
    seedExam.passages = [
      {
        id: passageId,
        title: 'Đoạn ngữ liệu chung R13',
        text: 'Đây là đoạn văn chung cho Câu 1 và Câu 2 trong kiểm thử Vòng 13.',
      },
    ];

    const makeMcq = (id, stem, extra = {}) => {
      const q = {
        id,
        v: 1,
        type: 'mcq',
        stem,
        options: ['PA A', 'PA B', 'PA C', 'PA D'],
        answer: 0,
        answerKnown: true,
        explanation: 'Giải thích mẫu.',
        topic: 'Đọc hiểu',
        level: 0,
        points: 2.5,
        check: {version: 1, status: 'consistent', problems: []},
        ...extra,
      };
      approveQuestion(q);
      return q;
    };

    seedExam.questions = [
      makeMcq('r13-q1', 'Ý chính của đoạn đọc hiểu trên là gì?', {passageId}),
      makeMcq('r13-q2', 'Biện pháp tu từ nổi bật trong đoạn trích là gì?', {passageId}),
      makeMcq('r13-q3', 'Đoạn thơ lục bát độc lập sử dụng vần nào?'),
    ];

    const trashedExam = blank('Toán');
    trashedExam.title = 'Đề trong Thùng rác R13';
    trashedExam.grade = '11';
    trashedExam.deletedAt = Date.now() - 10000;
    trashedExam.questions = [makeMcq('r13-tq1', 'Câu hỏi trong thùng rác.')];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: seedExam.id,
          exams: [seedExam],
          trash: [trashedExam],
          prefs: [],
        },
      }),
    });
    assert.equal(putInit.status, 200);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const context = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible'});

    // 1. Giữ nguyên đúng 5 menu chính và mở #layout-form qua Tệp, Thiết lập trang, và Ctrl+K
    assert.equal(await page.locator('.menubar .menu-button').count(), 5);

    await page.locator('.menubar .menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="layout"]').waitFor({state: 'visible'});
    await page.locator('.document-menu [data-action="layout"]').click();
    await page.locator('#layout-form').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('.menubar .menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="studio-layout"]').click();
    await page.locator('#studio-layout-form').waitFor({state: 'visible'});
    await page.locator('#studio-layout-form button[data-action="layout"]').click();
    await page.locator('#layout-form').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.keyboard.press('Control+k');
    await page.locator('#mach-command-palette-input').waitFor({state: 'visible'});
    await page.locator('#mach-command-palette-input').fill('2 cot');
    await page.locator('[data-cmd-id="tool-page-layout"]').waitFor({state: 'visible'});
    await page.locator('[data-cmd-id="tool-page-layout"]').click();
    await page.locator('#layout-form').waitFor({state: 'visible'});

    const mcqTwoColBox = page.locator('#layout-form input[name="mcqColumns"]');
    await mcqTwoColBox.check();
    await page.locator('#layout-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('.paper.mcq-two-col').waitFor({state: 'visible'});
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('.paper.mcq-two-col').waitFor({state: 'visible'});

    // 2. Khử lặp .passage-box trong xem trước mã đề (.variant-preview)
    await page.locator('header.top [data-action="export"]:visible').first().click();
    await page.locator('#export-variants summary').waitFor({state: 'visible'});
    await page.locator('#export-variants summary').click();
    await page.locator('#export-variants [data-action="variant-select-all"]').click();
    await page.locator('#export-variant-code').selectOption('0');
    const [pvRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/preview-variant') && res.request().method() === 'POST'),
      page.locator('#export-variants [data-action="preview-variant"]').click(),
    ]);
    const pvBody = await pvRes.text();
    assert.equal(pvRes.status(), 200, `preview-variant status=${pvRes.status()}: ${pvBody}`);
    await page.locator('.variant-preview ol[aria-label="Thứ tự câu hỏi và phương án"]').waitFor({state: 'visible', timeout: 5000});
    const variantAudit = await page.evaluate(() => ({
      items: document.querySelectorAll('.variant-preview ol[aria-label="Thứ tự câu hỏi và phương án"] > li').length,
      passageBoxes: document.querySelectorAll('.variant-preview .passage-box').length,
    }));
    assert.equal(variantAudit.items, 3);
    assert.equal(variantAudit.passageBoxes, 1, `Phải khử lặp .passage-box còn đúng 1: ${JSON.stringify(variantAudit)}`);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Tạo liên kết chia sẻ allowCopy -> Tab 2 mở ?copy= -> Tab 1 mở Kho đề tự đồng bộ, thao tác Thùng rác HTTP 200
    await page.locator('.menubar .menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="share"]').click();
    await page.locator('#share-form button[type="submit"]').waitFor({state: 'visible'});
    await page.locator('#share-form button[type="submit"]').click();
    await page.locator('#share-url').waitFor({state: 'visible'});
    const shareUrl = await page.locator('#share-url').inputValue();
    const shareToken = new URL(shareUrl, base).pathname.split('/').filter(Boolean).pop();
    assert.ok(shareToken, `Phải tạo được token chia sẻ từ ${shareUrl}`);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    const page2 = await context.newPage();
    page2.on('pageerror', (err) => pageErrors.push(err.message));
    await page2.goto(`${base}/?copy=${encodeURIComponent(shareToken)}`, {waitUntil: 'domcontentloaded'});
    await page2.waitForFunction(() => !new URLSearchParams(location.search).has('copy'), {timeout: 15000});
    await page2.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});
    await page2.close();

    // Tab 1 (chưa reload) mở Kho đề -> syncLatestRemoteStateIfClean cập nhật ngay thành 2 đề Đang sử dụng
    await page.locator('header.top [data-action="library"]').dispatchEvent('click');
    await page.locator('#library-tab-active-count').waitFor({state: 'visible'});
    await page.waitForFunction(() => document.getElementById('library-tab-active-count')?.textContent === '2');

    // Chuyển sang Thùng rác -> Khôi phục trả HTTP 200
    await page.locator('#dialog [data-action="library-tab"][data-tab="trash"]').click();
    const [restoreRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/kv') && res.request().method() === 'PUT'),
      page.locator('#dialog [data-action="restore-trashed-exam"]').first().click(),
    ]);
    assert.equal(restoreRes.status(), 200);
    await page.waitForFunction(
      () =>
        document.getElementById('library-tab-active-count')?.textContent === '3' &&
        document.getElementById('library-tab-trash-count')?.textContent === '0',
    );

    // Chuyển 1 đề lại Thùng rác (HTTP 200) để kiểm thử kịch bản xung đột 409 khi modal đang mở
    await page.locator('#dialog [data-action="library-tab"][data-tab="active"]').click();
    await page.locator('#dialog .wb-library-select').last().check();
    const [trashRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/kv') && res.request().method() === 'PUT'),
      page.locator('#dialog [data-action="library-batch-delete"]').click(),
    ]);
    assert.equal(trashRes.status(), 200);
    await page.waitForFunction(() => document.getElementById('library-tab-trash-count')?.textContent === '1');

    // Mở tab Thùng rác trên Tab 1, đồng thời Tab 3 mở ?copy= để đẩy revision máy chủ lên -> gây 409 thật khi bấm Xóa hẳn
    await page.locator('#dialog [data-action="library-tab"][data-tab="trash"]').click();
    await page.locator('#dialog [data-action="purge-trashed-exam"]').first().waitFor({state: 'visible'});

    const page3 = await context.newPage();
    page3.on('pageerror', (err) => pageErrors.push(err.message));
    await page3.goto(`${base}/?copy=${encodeURIComponent(shareToken)}`, {waitUntil: 'domcontentloaded'});
    await page3.waitForFunction(() => !new URLSearchParams(location.search).has('copy'), {timeout: 15000});
    await page3.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});
    await page3.close();

    const [conflictPurgeRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/kv') && res.request().method() === 'PUT'),
      page.locator('#dialog [data-action="purge-trashed-exam"]').first().click(),
    ]);
    assert.equal(conflictPurgeRes.status(), 409);

    await page.locator('#dialog [data-library-conflict-banner]').waitFor({state: 'visible'});
    await page.locator('#dialog [data-library-conflict-banner] [data-action="save-conflict"]').click();
    await page.locator('[data-action="save-conflict-resolve"][data-mode="remote"]').waitFor({state: 'visible'});
    await page.locator('[data-action="save-conflict-resolve"][data-mode="remote"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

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
