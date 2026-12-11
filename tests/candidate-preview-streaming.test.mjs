import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dependency, chromePath } from '../runtime.mjs';
import { startQaFixtureServer, startWorkspaceServer } from './qa-workspace-server.mjs';
import {
  buildTelemetryEventSignature,
  cancelMatrixJob,
  createProposalTelemetryState,
  reduceProposalSseState,
  renderLivePaperPreviewHTML,
  renderLiveTelemetryHTML,
  streamProposalEvents,
} from '../matrix-synthesis.js';
import { documentPages, sourcePageLabel } from '../assistant-sources.js';

const { chromium } = dependency('playwright-core');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('candidate_preview Unit: hiển thị nhãn Đang kiểm trước khi xong, thử lại thay cùng ordinal không nhân đôi, chỉ tăng đạt khi batch_done và xóa bản nháp khi hủy', async () => {
  let s = createProposalTelemetryState({
    examId: 'exam-cp-unit',
    jobId: 'job-cp-1',
    totalSlots: 2,
    status: 'running',
  });

  // 1. Nhận candidate_preview lần 1 cho Câu 1 & Câu 2 -> trạng thái checking, passedCount vẫn 0
  s = reduceProposalSseState(s, {
    id: 1,
    event: 'candidate_preview',
    data: {
      jobId: 'job-cp-1',
      batchIndex: 0,
      matrixTopic: 'Hàm số bậc hai',
      matrixLevelLabel: 'Thông hiểu',
      previewQuestions: [
        {
          ordinal: 1,
          stem: 'Bản nháp lần 1 cho câu một dài hơn một chút',
          options: ['1', '2', '3', '4'],
          topic: 'Hàm số bậc hai',
          level: 1,
          type: 'mcq',
          matrixTopic: 'Hàm số bậc hai',
          matrixLevelLabel: 'Thông hiểu',
        },
        {
          ordinal: 2,
          stem: 'Câu hai đang đợi kiểm',
          options: ['A', 'B', 'C', 'D'],
          topic: 'Hàm số bậc hai',
          level: 1,
          type: 'mcq',
          matrixTopic: 'Hàm số bậc hai',
          matrixLevelLabel: 'Thông hiểu',
        },
      ],
    },
  });

  assert.equal(s.passedCount, 0);
  assert.equal(s.lastEventId, 1);
  assert.equal(s.previewQuestions.length, 2);
  assert.equal(s.previewQuestions.filter(q => q.status === 'checking').length, 2);

  const htmlBeforeVerify = renderLiveTelemetryHTML(s, { teacher: true });
  assert.match(htmlBeforeVerify, /0\/2 câu \(0%\)/);
  assert.match(htmlBeforeVerify, /Đang kiểm/);
  assert.match(htmlBeforeVerify, /Bản nháp lần 1 cho câu một/);

  const paperHtmlBeforeVerify = renderLivePaperPreviewHTML(s, { teacher: true });
  assert.match(paperHtmlBeforeVerify, /0\/2 câu đạt \(0%\)/);
  assert.match(paperHtmlBeforeVerify, /data-preview-status="checking"/);
  assert.match(paperHtmlBeforeVerify, /Hàm số bậc hai/);
  assert.match(paperHtmlBeforeVerify, /Thông hiểu/);

  // 2. Thử lại câu 1 trong cùng jobId (nội dung ngắn hơn) -> thay tại chỗ, vẫn 2 câu, passedCount vẫn 0
  s = reduceProposalSseState(s, {
    id: 2,
    event: 'progress',
    data: {
      type: 'candidate_preview',
      jobId: 'job-cp-1',
      batchIndex: 0,
      previewQuestions: [
        {
          ordinal: 1,
          stem: 'Bản thử lại câu 1 ngắn hơn',
          options: ['5', '6', '7', '8'],
          topic: 'Hàm số bậc hai',
          level: 1,
          type: 'mcq',
          matrixTopic: 'Hàm số bậc hai',
          matrixLevelLabel: 'Thông hiểu',
        },
      ],
    },
  });

  assert.equal(s.passedCount, 0);
  assert.equal(s.previewQuestions.length, 2);
  assert.equal(s.previewQuestions.filter(q => q.ordinal === 1).length, 1);
  assert.equal(s.previewQuestions.find(q => q.ordinal === 1)?.stem, 'Bản thử lại câu 1 ngắn hơn');

  // 3. batch_done cho Câu 1 -> ordinal 1 chuyển verified và passedCount tăng lên 1; ordinal 2 vẫn đang kiểm
  s = reduceProposalSseState(s, {
    id: 3,
    event: 'progress',
    data: {
      type: 'batch_done',
      jobId: 'job-cp-1',
      passedCount: 1,
      totalSlots: 2,
      questions: [
        {
          ordinal: 1,
          stem: 'Câu 1 đã xác minh độc lập',
          options: ['5', '6', '7', '8'],
          answer: 0,
          topic: 'Hàm số bậc hai',
          level: 1,
          type: 'mcq',
        },
      ],
    },
  });

  assert.equal(s.passedCount, 1);
  assert.equal(s.previewQuestions.length, 2);
  assert.equal(s.previewQuestions.find(q => q.ordinal === 1)?.status || '', '');
  assert.equal(s.previewQuestions.find(q => q.ordinal === 2)?.status, 'checking');

  // 4. Hủy tác vụ -> xóa mọi câu Đang kiểm và giữ nguyên câu đã xác minh
  let cancelledUrl = '';
  const cancelRes = await cancelMatrixJob('exam-cp-unit', 'job-cp-1', {
    telemetry: s,
    fetchImpl: async url => {
      cancelledUrl = url;
      return {
        ok: true,
        status: 200,
        json: async () => ({ jobId: 'job-cp-1', status: 'cancelled' }),
      };
    },
  });
  assert.match(cancelledUrl, /\/api\/exams\/exam-cp-unit\/proposals\/job-cp-1\/cancel$/);
  assert.equal(cancelRes.telemetry.previewQuestions.length, 1);
  assert.equal(cancelRes.telemetry.previewQuestions[0].ordinal, 1);
  assert.equal(cancelRes.telemetry.previewQuestions.some(q => q.status === 'checking'), false);

  // 5. SSE Last-Event-ID luôn dùng SSE id bất kể patch.sequence là 1 hay 2
  const seenHeaders = [];
  const sseAttemptBodies = [
    'id: 5\nevent: progress\ndata: {"type":"candidate_preview","previewQuestions":[{"ordinal":1,"stem":"S1","options":["A","B"],"type":"mcq"}]}\n\n',
    'id: 5\nevent: progress\ndata: {"type":"candidate_preview","previewQuestions":[{"ordinal":1,"stem":"S1 dup","options":["A","B"],"type":"mcq"}]}\n\n'
      + 'id: 6\nevent: patch\ndata: {"jobId":"job-sse-seq","sequence":1,"status":"complete","proposal":{"questions":[{"ordinal":1,"stem":"S1 xong","options":["A","B"],"answer":0,"type":"mcq"}]}}\n\n',
  ];
  let callNum = 0;
  const streamRes = await streamProposalEvents('exam-cp-unit', 'job-sse-seq', {
    maxReconnects: 1,
    reconnectDelayMs: 10,
    fetchImpl: async (_url, init) => {
      seenHeaders.push(init?.headers || {});
      const chunkText = sseAttemptBodies[callNum++] || '';
      const bytes = new TextEncoder().encode(chunkText);
      let pushed = false;
      return {
        ok: true,
        status: 200,
        headers: { get: k => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : '') },
        body: {
          getReader: () => ({
            read: async () => {
              if (pushed) return { done: true, value: undefined };
              pushed = true;
              return { done: false, value: bytes };
            },
            cancel: async () => {},
          }),
        },
      };
    },
  });
  assert.equal(streamRes.lastEventId, 6);
  assert.equal(seenHeaders[1]['Last-Event-ID'], '5');
  assert.equal(streamRes.frames.length, 2, 'Không được phát trùng frame id: 5 sau khi reconnect');

  // 6. Chữ ký chống trùng SSE vs /trace bỏ qua timestamp và giữ nguyên câu dài 240+ ký tự khi batch_done cắt ngắn
  const sseSig = buildTelemetryEventSignature('candidate_preview', { timestamp: 1733840000.123, batchIndex: 1, previewQuestions: [{ ordinal: 1, stem: 'Câu mẫu' }] }, 'job-sig');
  const traceSig = buildTelemetryEventSignature('candidate_preview', { utc: '2026-12-10T16:00:00Z', batchIndex: 1, previewQuestions: [{ ordinal: 1, stem: 'Câu mẫu' }] }, 'job-sig');
  assert.equal(sseSig, traceSig, 'Chữ ký chống trùng phải khớp giữa SSE (có timestamp) và /trace (không có timestamp)');

  const longStem = 'Tính đạo hàm và tìm cực trị của biểu thức chứa công thức ' + '$\\int_0^1 x^2\\,dx + '.padEnd(230, 'a') + '$ tại điểm cuối.';
  let longState = createProposalTelemetryState({ examId: 'exam-long', jobId: 'job-long', totalSlots: 1, status: 'running' });
  longState = reduceProposalSseState(longState, {
    id: 1,
    event: 'progress',
    data: { type: 'candidate_preview', jobId: 'job-long', batchIndex: 1, previewQuestions: [{ ordinal: 1, stem: longStem, options: ['A', 'B'], type: 'mcq' }] },
  });
  longState = reduceProposalSseState(longState, {
    id: 2,
    event: 'progress',
    data: { type: 'batch_done', jobId: 'job-long', batchIndex: 1, passedCount: 1, totalSlots: 1, previewQuestions: [{ ordinal: 1, stem: longStem.slice(0, 240), options: ['A', 'B'], type: 'mcq' }] },
  });
  assert.equal(longState.previewQuestions[0].stem, longStem, 'batch_done cắt 240 ký tự không được làm mất phần công thức cuối câu của candidate_preview');

  // 7. Gộp chunk fullBookIndexed không làm mất uncertain: true và cancelMatrixJob giữ complete nếu server đã xong trước
  const mergedUncertain = documentPages({
    fullBookIndexed: true,
    pages: [
      { number: 7, text: 'Đoạn 1', uncertain: true },
      { number: 7, text: 'Đoạn 2', uncertain: [] },
    ],
  });
  assert.equal(mergedUncertain.length, 1);
  assert.equal(mergedUncertain[0].uncertain, true);
  assert.equal(sourcePageLabel({ catalog: true }, 0), 'Chỉ mục YCCĐ');

  const completedCancel = await cancelMatrixJob('exam-long', 'job-long', {
    telemetry: longState,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ jobId: 'job-long', status: 'complete', passedCount: 1, totalSlots: 1 }) }),
  });
  assert.equal(completedCancel.telemetry.status, 'complete');
});

test('candidate_preview Chrome E2E: đọc câu Đang kiểm trước khi giải độc lập, thử lại không nhân đôi, nối lại Last-Event-ID và hủy không lưu câu nháp', async () => {
  const dataDir = makeTempDir('cand-prev-e2e-');
  const examId = '11111111-1111-4111-8111-111111111101';
  const seed = {
    version: 1,
    current: examId,
    prefs: [],
    exams: [
      {
        id: examId,
        title: 'Đề Kiểm thử Sinh Live',
        subject: 'Toán',
        grade: '11',
        minutes: 45,
        matrixConfirmed: true,
        matrix: [{ topic: 'Lượng giác', targets: [2, 0, 0, 0] }],
        questions: [
          {
            id: '22222222-2222-4222-8222-222222222201',
            v: 1,
            type: 'mcq',
            stem: 'Câu gốc ban đầu trên đề',
            options: ['1', '2', '3', '4'],
            answer: 0,
            answerKnown: true,
            points: 1,
            topic: 'Lượng giác',
            level: 0,
          },
        ],
        docs: [],
        chat: [],
        history: [],
        undo: [],
        redo: [],
      },
    ],
  };
  const { base, stop } = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const putRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ key: 'state', value: seed }),
    });
    assert.equal(putRes.ok, true);

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    const jobUuid = '99999999-9999-4999-8999-999999999901';
    const lastEventIds = [];
    let eventCall = 0;
    let cancelledOnServer = false;
    let approveBody = null;
    const allowBatchDone = Promise.withResolvers();
    const waitCancelTrace = Promise.withResolvers();

    await page.route(`**/api/exams/${examId}/matrix/approve`, async route => {
      approveBody = JSON.parse(route.request().postData() || '{}');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          plan: { slots: [{ topic: 'Lượng giác', level: 0, type: 'mcq', points: 1 }, { topic: 'Lượng giác', level: 0, type: 'mcq', points: 1 }] },
          sources: [],
        }),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/generate`, async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jobId: jobUuid,
          status: 'running',
          providerFamily: 'gemini',
          totalSlots: 2,
          passedCount: 0,
        }),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/${jobUuid}/status`, async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jobId: jobUuid,
          status: cancelledOnServer ? 'cancelled' : 'running',
          passedCount: 1,
          totalSlots: 2,
        }),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/${jobUuid}/trace`, async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            event: 'candidate_preview',
            ordinal: 2,
            batchIndex: 1,
            matrixTopic: 'Lượng giác',
            matrixLevelLabel: 'Nhận biết',
            previewQuestions: [
              {
                ordinal: 2,
                stem: 'Câu 2 nháp chờ kiểm từ trace',
                options: ['a', 'b', 'c', 'd'],
                type: 'mcq',
                topic: 'Lượng giác',
                level: 0,
              },
            ],
          },
        ]),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/${jobUuid}/cancel`, async route => {
      cancelledOnServer = true;
      waitCancelTrace.resolve();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ jobId: jobUuid, status: 'cancelled' }),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/${jobUuid}/events`, async route => {
      eventCall += 1;
      lastEventIds.push(route.request().headers()['last-event-id'] || '');
      if (eventCall === 1) {
        const streamBody = [
          'id: 1\nevent: candidate_preview\ndata: ' + JSON.stringify({
            jobId: jobUuid,
            batchIndex: 0,
            matrixTopic: 'Lượng giác',
            matrixLevelLabel: 'Nhận biết',
            previewQuestions: [
              { ordinal: 1, stem: 'Nháp ban đầu câu một dài hơn', options: ['1', '2', '3', '4'], type: 'mcq', matrixTopic: 'Lượng giác', matrixLevelLabel: 'Nhận biết' },
              { ordinal: 2, stem: 'Nháp câu hai chờ kiểm', options: ['x', 'y', 'z', 't'], type: 'mcq', matrixTopic: 'Lượng giác', matrixLevelLabel: 'Nhận biết' },
            ],
          }),
          'id: 2\nevent: progress\ndata: ' + JSON.stringify({
            type: 'candidate_preview',
            jobId: jobUuid,
            batchIndex: 0,
            previewQuestions: [
              { ordinal: 1, stem: 'Nháp thử lại câu 1', options: ['10', '20', '30', '40'], type: 'mcq', matrixTopic: 'Lượng giác', matrixLevelLabel: 'Nhận biết' },
            ],
          }),
        ].join('\n\n') + '\n\n';
        await route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          body: streamBody,
        });
        return;
      }

      if (eventCall === 2) {
        await allowBatchDone.promise;
        const body2 = [
          'id: 2\nevent: progress\ndata: ' + JSON.stringify({
            type: 'candidate_preview',
            jobId: jobUuid,
            previewQuestions: [
              { ordinal: 1, stem: 'Nháp thử lại câu 1 bị phát trùng', options: ['10', '20', '30', '40'], type: 'mcq' },
            ],
          }),
          'id: 3\nevent: progress\ndata: ' + JSON.stringify({
            type: 'batch_done',
            passedCount: 1,
            totalSlots: 2,
            questions: [
              { ordinal: 1, stem: 'Câu 1 đã xác minh xong', options: ['10', '20', '30', '40'], answer: 1, type: 'mcq', topic: 'Lượng giác', level: 0 },
            ],
          }),
        ].join('\n\n') + '\n\n';
        await route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          body: body2,
        });
        return;
      }

      await waitCancelTrace.promise.catch(() => {});
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: '',
      });
    });

    await page.goto(`${base}/?view=workspace`, { waitUntil: 'networkidle' });
    await page.locator('.paper .question').first().waitFor({ state: 'visible' });
    await page.locator('header.top [data-menu="view"]').click();
    await page.locator('.menu-list [data-action="matrix"]').click();
    await page.locator('#open-matrix-synthesis').waitFor({ state: 'visible' });
    await page.locator('#open-matrix-synthesis').click();
    await page.locator('#matrix-inputs').waitFor({ state: 'attached' });
    if (!(await page.locator('#matrix-inputs').evaluate(el => el.open))) {
      await page.locator('#matrix-inputs summary').click();
    }
    await page.locator('#matrix-consent').waitFor({ state: 'visible' });
    await page.locator('#matrix-consent').check();
    await page.locator('#matrix-start').click();

    // Trước khi batch_done chạy: phải đọc được cả 2 câu nháp với nhãn Đang kiểm và đạt vẫn 0/2
    await page.waitForFunction(() => {
      const strip = document.querySelector('#matrix-live-telemetry');
      return strip && /Nháp thử lại câu 1/.test(strip.textContent || '');
    }, null, { timeout: 10000 });

    const beforeVerify = await page.evaluate(() => ({
      ord1Count: document.querySelectorAll('#matrix-live-telemetry [data-preview-ordinal="1"]').length,
      checkingCount: document.querySelectorAll('#matrix-live-telemetry [data-preview-status="checking"]').length,
      text: document.querySelector('#matrix-live-telemetry')?.textContent || '',
    }));
    assert.equal(beforeVerify.ord1Count, 1, 'Thử lại câu 1 không được nhân đôi thẻ');
    assert.equal(beforeVerify.checkingCount, 2, 'Cả 2 câu nháp phải đang ở trạng thái Đang kiểm');
    assert.match(beforeVerify.text, /0\/2 câu \(0%\)/, 'Số câu đạt tuyệt đối không được tăng khi mới ở candidate_preview');

    // Cho phép SSE reconnect gửi batch_done câu 1
    allowBatchDone.resolve();
    await page.waitForFunction(() => /1\/2 câu \(50%\)/.test(document.querySelector('#matrix-live-telemetry')?.textContent || ''), null, { timeout: 10000 });

    const midVerify = await page.evaluate(() => ({
      ord1Count: document.querySelectorAll('#matrix-live-telemetry [data-preview-ordinal="1"]').length,
      ord1Status: document.querySelector('#matrix-live-telemetry [data-preview-ordinal="1"]')?.dataset.previewStatus,
      ord2Status: document.querySelector('#matrix-live-telemetry [data-preview-ordinal="2"]')?.dataset.previewStatus,
      text: document.querySelector('#matrix-live-telemetry')?.textContent || '',
    }));
    assert.equal(midVerify.ord1Count, 1);
    assert.equal(midVerify.ord1Status, 'verified');
    assert.equal(midVerify.ord2Status, 'checking');
    assert.match(midVerify.text, /Câu 1 đã xác minh xong/);
    assert.equal(lastEventIds[1], '2', 'Nối lại SSE phải gửi Last-Event-ID=2');
    assert.ok(!('plan' in (approveBody || {})) || approveBody.plan == null, 'matrix/approve không nhận plan tùy ý');

    // Bấm Dừng giữa chừng -> xóa câu 2 đang kiểm, giữ câu 1 đã xác minh và đề gốc
    await page.locator('#matrix-composer-stop, #matrix-stop:visible').first().click();
    await page.waitForFunction(() => !document.querySelector('#matrix-live-telemetry [data-preview-status="checking"]'), null, { timeout: 10000 });

    const afterCancel = await page.evaluate(() => ({
      checkingLeft: document.querySelectorAll('#matrix-live-telemetry [data-preview-status="checking"]').length,
      verifiedCount: document.querySelectorAll('#matrix-live-telemetry [data-preview-status="verified"]').length,
      paperCount: document.querySelectorAll('.paper .question').length,
      paperStem: document.querySelector('.paper .question .stem-editor')?.textContent || document.querySelector('.paper .question')?.textContent || '',
    }));
    assert.equal(afterCancel.checkingLeft, 0, 'Hủy phải xóa toàn bộ câu còn Đang kiểm');
    assert.equal(afterCancel.verifiedCount, 1, 'Hủy phải giữ lại câu nháp đã xác minh trong live feed');
    assert.equal(afterCancel.paperCount, 1);
    assert.match(afterCancel.paperStem, /Câu gốc ban đầu/);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('FastAPI thật (0 mock): dữ liệu thiếu revision tự đồng bộ an toàn trước matrix/approve (200/202/cancel) và bảo toàn xung đột 409 stale_snapshot', async () => {
  const dataDir = makeTempDir('cand-prev-real-fastapi-');
  const examId = '11111111-1111-4111-8111-111111111202';
  const legacySeed = {
    version: 1,
    current: examId,
    prefs: [],
    exams: [
      {
        id: examId,
        title: 'Đề Dữ Liệu Cũ Thiếu Revision',
        subject: 'Toán',
        grade: '11',
        minutes: 45,
        matrixConfirmed: true,
        matrix: [{ topic: 'Lượng giác', targets: [2, 0, 0, 0] }],
        questions: [
          {
            id: '22222222-2222-4222-8222-222222222209',
            v: 1,
            type: 'mcq',
            stem: 'Câu gốc ban đầu trên đề thiếu revision',
            options: ['1', '2', '3', '4'],
            answer: 0,
            answerKnown: true,
            points: 1,
            topic: 'Lượng giác',
            level: 0,
          },
        ],
        docs: [],
        chat: [],
        history: [],
        undo: [],
        redo: [],
      },
    ],
  };
  const { base, stop } = await startQaFixtureServer(dataDir);
  let browser;
  try {
    await fetch(`${base}/__qa/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delayMs: 6000 }),
    });
    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ key: 'state', value: legacySeed }),
    });
    assert.equal(putInit.ok, true);

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    const httpLog = [];
    let lastApproveBody = null;
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().includes('/matrix/approve')) {
        try { lastApproveBody = req.postDataJSON(); } catch {}
      }
    });
    page.on('response', res => {
      const urlPath = new URL(res.url()).pathname;
      if ((res.request().method() === 'PUT' && urlPath === '/api/kv') || /\/matrix\/approve$|\/proposals\/generate$|\/events$|\/cancel$/.test(urlPath)) {
        httpLog.push({ method: res.request().method(), urlPath, status: res.status() });
      }
    });

    await page.goto(`${base}/?view=workspace`, { waitUntil: 'networkidle' });
    await page.locator('.paper .question').first().waitFor({ state: 'visible' });
    await page.locator('header.top [data-menu="view"]').click();
    await page.locator('.menu-list [data-action="matrix"]').click();
    await page.locator('#open-matrix-synthesis').click();
    await page.locator('#matrix-inputs').waitFor({ state: 'attached' });
    if (!(await page.locator('#matrix-inputs').evaluate(el => el.open))) {
      await page.locator('#matrix-inputs summary').click();
    }
    await page.locator('#matrix-consent').check();
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/matrix/approve') && r.request().method() === 'POST', { timeout: 20000 }),
      page.waitForResponse(r => r.url().includes('/proposals/generate') && r.request().method() === 'POST', { timeout: 20000 }),
      page.waitForResponse(r => /\/proposals\/[^/]+\/events$/.test(new URL(r.url()).pathname), { timeout: 20000 }),
      page.locator('#matrix-start').click(),
    ]);

    await page.waitForFunction(
      () => {
        const stopVisible = [...document.querySelectorAll('#matrix-composer-stop, #matrix-stop')]
          .some(el => !el.hidden && !el.disabled && el.offsetParent !== null);
        const txt = document.querySelector('#matrix-live-telemetry')?.textContent || '';
        return stopVisible && Boolean(txt.trim());
      },
      null,
      { timeout: 15000 },
    );
    const approveEntry = httpLog.find(x => x.urlPath.endsWith('/matrix/approve'));
    const genEntry = httpLog.find(x => x.urlPath.endsWith('/proposals/generate'));
    const eventsEntry = httpLog.find(x => x.urlPath.endsWith('/events'));
    assert.equal(approveEntry?.status, 200, `matrix/approve phải trả 200 với dữ liệu thiếu revision: ${JSON.stringify(httpLog)}`);
    assert.equal(lastApproveBody?.baseRevision, 1);
    assert.equal(genEntry?.status, 202);
    assert.equal(eventsEntry?.status, 200);

    await Promise.all([
      page.waitForResponse(
        r => /\/proposals\/[^/]+\/cancel$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST',
        { timeout: 15000 },
      ),
      page.locator('#matrix-composer-stop:visible, #matrix-stop:visible').first().click(),
    ]);
    await page.waitForFunction(
      () => !document.querySelector('#matrix-live-telemetry [data-preview-status="checking"]') && !document.querySelector('#matrix-start')?.disabled,
      null,
      { timeout: 15000 },
    );
    const cancelEntry = httpLog.find(x => x.urlPath.endsWith('/cancel'));
    assert.equal(cancelEntry?.status, 200);
    const kvAfterCancel = await (await fetch(`${base}/api/kv?key=state`)).json();
    assert.equal(kvAfterCancel.value.exams[0].questions.length, 1);
    assert.equal(kvAfterCancel.value.exams[0].revision, 1);

    // Kiểm tra bảo toàn phát hiện xung đột: tab khác nâng revision lên 2 -> matrix/approve từ bản cũ phải 409
    const bumped = structuredClone(kvAfterCancel.value);
    bumped.exams[0].revision = 2;
    const putBump = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: base, 'If-Match': String(kvAfterCancel.revision) },
      body: JSON.stringify({ key: 'state', value: bumped }),
    });
    assert.equal(putBump.ok, true);

    httpLog.length = 0;
    if (!(await page.locator('#matrix-start').isVisible())) {
      if (await page.locator('#matrix-retry').isVisible()) await page.locator('#matrix-retry').click();
      else await page.locator('#matrix-request-settings summary').click();
    }
    await page.locator('#matrix-start').click();
    await page.waitForFunction(
      () => document.querySelector('#matrix-status')?.dataset.error === 'true',
      null,
      { timeout: 10000 },
    );
    const conflict409 = httpLog.find(x => x.status === 409 && (x.urlPath === '/api/kv' || x.urlPath.endsWith('/matrix/approve')));
    assert.equal(conflict409?.status, 409, `Không được gán revision che mất xung đột 409 stale_snapshot: ${JSON.stringify(httpLog)}`);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
