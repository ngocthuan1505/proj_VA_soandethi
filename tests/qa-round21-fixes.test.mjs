import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {buildMatrixActionDraft} from '../assets/ui/matrix-chat.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 21 Unit: buildMatrixActionDraft gửi header X-PoC-Config tới /assistant/solution và fallback câu tương đương', async () => {
  const exam = blank('Toán');
  exam.id = 'exam-r21-unit';
  exam.revision = 2;
  exam.questions = [
    {
      id: 'q-unit-1',
      v: 1,
      type: 'mcq',
      topic: 'Hàm số',
      level: 0,
      points: 10,
      stem: 'Cho $y = 2x + 1$. Tìm $y(1)$.',
      options: ['3', '2', '1', '0'],
      answer: 0,
      answerKnown: true,
      explanation: '',
    },
  ];
  const ctx = {
    exam: () => exam,
    qget: id => exam.questions.find(q => q.id === id),
    getState: () => ({current: exam.id, exams: [exam]}),
  };
  const slot = {cellId: 'c1', slotId: 's1', ordinal: 0, topic: 'Hàm số', type: 'mcq', level: 0, points: 10};

  // 1) Nhánh /proposals/generate thành công
  const proposalCalls = [];
  const fetchProposalOk = async (url, init = {}) => {
    proposalCalls.push({url, method: init.method || 'GET', headers: init.headers || {}});
    if (url === '/api/config') return Response.json({fingerprint: 'fp-r21-abc'});
    if (url.endsWith('/matrix/approve')) {
      return Response.json({ok: true, plan: {slots: [{...slot}]}, sources: []});
    }
    if (url === '/api/assistant/solution') {
      return Response.json({
        jobId: 'job-r21-1',
        status: 'complete',
        providerFamily: 'managed',
        proposal: {
          questions: [
            {id: 'q-unit-1', stem: exam.questions[0].stem, explanation: 'Thay $x=1$ ta có $y = 3$.', solutionSteps: ['Thay x=1 vào biểu thức 2x+1.', 'Tính 2 nhân 1 cộng 1 bằng 3.']},
          ],
        },
      });
    }
    return new Response('Not Found', {status: 404});
  };
  const solDraft = await buildMatrixActionDraft(
    ctx,
    {action: 'generate-solution', questionId: 'q-unit-1', slot},
    {fetchImpl: fetchProposalOk, configFingerprint: 'fp-r21-abc'},
  );
  assert.match(solDraft.changes[0].after.explanation, /y = 3/);
  const genCall = proposalCalls.find(c => c.url === '/api/assistant/solution');
  assert.equal(genCall?.headers['X-PoC-Config'], 'fp-r21-abc');

  // 2) Nhánh fallback /api/assistant/patch khi /proposals/generate lỗi 500
  const patchCalls = [];
  const fetchFallbackPatch = async (url, init = {}) => {
    patchCalls.push({url, method: init.method || 'GET', headers: init.headers || {}});
    if (url === '/api/config') return Response.json({fingerprint: 'fp-r21-xyz'});
    if (url.endsWith('/matrix/approve')) {
      return Response.json({ok: true, plan: {slots: [{...slot}]}, sources: []});
    }
    if (url.endsWith('/proposals/generate')) {
      return Response.json({detail: 'proposal down'}, {status: 500});
    }
    if (url === '/api/assistant/patch') {
      return Response.json({
        providerUsed: 'managed',
        edits: [{op: 'replace', field: 'explanation', content: 'Giải qua fallback patch: $y = 3$.'}],
      });
    }
    return new Response('Not Found', {status: 404});
  };
  const fallbackDraft = await buildMatrixActionDraft(
    ctx,
    {action: 'equivalent-question', questionId: 'q-unit-1', slot},
    {fetchImpl: fetchFallbackPatch, configFingerprint: 'fp-r21-xyz'},
  );
  assert.match(fallbackDraft.changes[0].after.explanation, /fallback patch/);
  const patchCall = patchCalls.find(c => c.url === '/api/assistant/patch');
  assert.equal(patchCall?.headers['X-PoC-Config'], 'fp-r21-xyz');
});

test('Round 21 Chrome + FastAPI: consent q-generate-solution, validation #matrix-form, focus xóa nguồn & mobile Dark #qbank-search', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r21-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r21-e2e';
    seedExam.title = 'Đề kiểm thử Vòng 21';
    seedExam.grade = '10';
    seedExam.minutes = 45;
    seedExam.aiConsent = false;
    seedExam.assistantSources = ['doc-r21-1', 'doc-r21-2'];
    seedExam.docs = [
      {
        id: 'doc-r21-1',
        name: 'Tài liệu 1.txt',
        kind: 'text',
        version: 1,
        text: 'Nội dung nguồn số 1.',
        pages: [{number: 1, text: 'Nội dung nguồn số 1.'}],
      },
      {
        id: 'doc-r21-2',
        name: 'Tài liệu 2.txt',
        kind: 'text',
        version: 1,
        text: 'Nội dung nguồn số 2.',
        pages: [{number: 1, text: 'Nội dung nguồn số 2.'}],
      },
    ];
    seedExam.matrix = [{topic: 'Hàm số', type: 'mcq', pointsQ4: 40, targets: [1, 0, 0, 0]}];
    seedExam.questions = [
      {
        id: 'q-r21-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 10,
        stem: 'Tìm giá trị của $y = 2x + 1$ tại $x = 2$.',
        options: ['5', '4', '3', '2'],
        answer: 0,
        answerKnown: true,
        explanation: '',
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

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});

    // 1. q-generate-solution khi !aiConsent -> mở modal consent -> xác nhận -> persist 200 (0 409) -> modal chưa sẵn sàng AI, 0 console.error
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('#q-q-r21-1').click();
    await page.locator('#q-q-r21-1 .q-more-actions summary').click();
    await page.locator('#q-q-r21-1 .q-more-actions-menu [data-action="q-generate-solution"]').click();
    await page.locator('#matrix-action-consent-check').waitFor({state: 'visible'});

    // Bỏ tích xác nhận rồi bấm gửi -> báo lỗi validation không ghi console.error
    await page.locator('#matrix-action-consent-check').uncheck();
    await page.locator('[data-action="confirm-matrix-ai-consent"]').click();
    await page.locator('#dialog [data-dialog-feedback]').waitFor({state: 'visible'});
    assert.deepEqual(consoleErrors, [], 'Lỗi chưa tích consent không được ghi console.error');

    // Tích lại + giả lập /api/status báo aiReadiness=false -> persist() 200 (0 409), hiện modal Chưa có kết nối AI sẵn sàng, 0 console.error
    await page.route('**/api/status', async route => {
      const upstream = await route.fetch();
      const body = await upstream.json();
      body.aiReadiness = false;
      await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
    });
    await page.locator('#matrix-action-consent-check').check();
    await page.locator('[data-action="confirm-matrix-ai-consent"]').click();
    await page.waitForFunction(
      () => /Chưa có kết nối AI sẵn sàng/.test(document.getElementById('dialog-title')?.textContent || ''),
      null,
      {timeout: 5000},
    );
    await page.unroute('**/api/status');
    assert.deepEqual(conflictResponses, [], 'Không được phát sinh HTTP 409 khi chốt consent');
    assert.deepEqual(consoleErrors, []);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 2 & 3. #matrix-form: nhập "abc" báo validation với 0 consoleErrors; sửa lại 10,00 đ tự xóa [data-dialog-feedback]
    await page.locator('.menubar .menu-button[data-menu="view"]').click();
    await page.locator('.document-menu [data-action="matrix"]').click();
    await page.locator('#matrix-form').waitFor({state: 'visible'});

    const pointInput = page.locator('#matrix-form [name="matrix-points"]').first();
    await pointInput.fill('abc');
    await page.locator('#matrix-form button[type="submit"]').click();
    await page.locator('#dialog [data-dialog-feedback]').waitFor({state: 'visible'});
    assert.deepEqual(consoleErrors, [], 'Lỗi nhập "abc" ở #matrix-form không được ghi console.error');

    await pointInput.fill('10');
    await pointInput.dispatchEvent('input');
    await page.waitForFunction(() => document.querySelectorAll('#dialog [data-dialog-feedback]').length === 0, null, {timeout: 3000});
    assert.match(await page.locator('#matrix-live-summary').textContent(), /Cơ cấu hợp lệ 10,00 đ/);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 4. [data-source-delete] giữ focus trong .sidebar (không rơi về BODY)
    await openWorkspaceNotebook(page);
    await page.locator('[data-source-row="doc-r21-1"] .notebook-source-menu > summary').click();
    await page.locator('[data-source-delete="doc-r21-1"]').waitFor({state: 'visible'});
    await page.locator('[data-source-delete="doc-r21-1"]').focus();
    await page.locator('[data-source-delete="doc-r21-1"]').click();
    await page.locator('[data-source-delete-confirm]').click();
    await page.waitForFunction(() => !document.querySelector('[data-source-delete="doc-r21-1"]'));
    const focusAfterFirstDelete = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      insideSidebar: Boolean(document.activeElement?.closest('.sidebar')),
      targetAttr: document.activeElement?.closest('[data-source-row]')?.getAttribute('data-source-row') || '',
    }));
    assert.equal(focusAfterFirstDelete.insideSidebar, true, `Focus phải ở trong .sidebar: ${JSON.stringify(focusAfterFirstDelete)}`);
    assert.equal(focusAfterFirstDelete.targetAttr, 'doc-r21-2');

    await page.locator('[data-source-row="doc-r21-2"] .notebook-source-menu > summary').click();
    await page.locator('[data-source-delete="doc-r21-2"]').click();
    await page.locator('[data-source-delete-confirm]').click();
    await page.waitForFunction(() => !document.querySelector('[data-source-delete="doc-r21-2"]'));
    const focusAfterLastDelete = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      insideSidebar: Boolean(document.activeElement?.closest('.sidebar')),
      actionAttr: document.activeElement?.getAttribute?.('data-action') || '',
    }));
    assert.equal(focusAfterLastDelete.insideSidebar, true, `Xóa nguồn cuối vẫn giữ focus trong .sidebar: ${JSON.stringify(focusAfterLastDelete)}`);
    assert.ok(['lesson-sources', 'import-doc', 'import-notebook-source'].includes(focusAfterLastDelete.actionAttr));

    // 5. Mobile 390x844 Dark Mode Ngân hàng câu hỏi: #qbank-search không cắt placeholder & overflowX = false
    await page.locator('[data-theme-toggle]').click();
    await page.locator('.design-rail [data-action="question-bank"]').click();
    await page.locator('#qbank-search').waitFor({state: 'visible'});
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(150);

    const qbankAudit = await page.evaluate(() => {
      const input = document.getElementById('qbank-search');
      const cs = getComputedStyle(input);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const placeholderWidth = ctx.measureText(input.placeholder).width;
      const innerWidth = input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return {
        theme: document.documentElement.dataset.theme,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        placeholder: input.placeholder,
        placeholderWidth,
        inputInnerWidth: innerWidth,
      };
    });
    assert.equal(qbankAudit.theme, 'dark');
    assert.equal(qbankAudit.overflowX, false, `Mobile 390px không được tràn ngang: ${JSON.stringify(qbankAudit)}`);
    assert.equal(qbankAudit.placeholder, 'Tìm câu hỏi, chủ đề, thẻ (không dấu)…');
    assert.ok(
      qbankAudit.placeholderWidth <= qbankAudit.inputInnerWidth + 1,
      `Placeholder #qbank-search bị cắt: text=${qbankAudit.placeholderWidth.toFixed(1)}px > input=${qbankAudit.inputInnerWidth.toFixed(1)}px`,
    );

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
