import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const shotDir = process.env.UI06_SHOT_DIR || '';
const videoPath = process.env.UI06_VIDEO_PATH;
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-ui06-'));
const {base, stop} = await startWorkspaceServer(dataDir);
let browser;

try {
  const seedExam = {
    id: '11111111-1111-4111-8111-111111111106',
    title: 'Đề kiểm tra UI06 — Tiến trình sống & chọn câu',
    subject: 'Toán',
    grade: '11',
    minutes: 45,
    school: 'TRƯỜNG THPT MẪU',
    department: '',
    instructions: 'Làm bài cẩn thận.',
    sample: false,
    revision: 1,
    updated: Date.now(),
    appliedPrefs: [],
    quote: {text: '', chosen: null, versions: []},
    data: [],
    docs: [{id: '22222222-2222-4222-8222-222222222206', name: 'SGK Toán 11.pdf', kind: 'text', version: 1, text: 'Nội dung hàm số lượng giác và hình học không gian.'}],
    matrixConfirmed: true,
    matrix: [
      {topic: 'Đại số', type: 'mcq', points: 3, targets: [1, 0, 0, 0]},
      {topic: 'Hàm số', type: 'truefalse', points: 3, targets: [0, 1, 0, 0]},
      {topic: 'Hình học không gian', type: 'essay', points: 4, targets: [0, 0, 1, 0]},
    ],
    questions: [
      {
        id: '33333333-3333-4333-8333-333333333301',
        v: 1,
        type: 'mcq',
        topic: 'Đại số',
        level: 0,
        points: 3,
        stem: 'Câu gốc 1: Giải phương trình $2x - 4 = 0$.',
        options: ['$x = 2$', '$x = -2$', '$x = 4$', '$x = 0$'],
        answer: 0,
        answerKnown: true,
        explanation: 'Ta có $2x = 4 \\Rightarrow x = 2$.',
        source: {docId: '22222222-2222-4222-8222-222222222206', page: 1, location: 'Mục 1'},
      },
      {
        id: '33333333-3333-4333-8333-333333333302',
        v: 1,
        type: 'truefalse',
        topic: 'Hàm số',
        level: 1,
        points: 3,
        stem: 'Câu gốc 2: Xét tính đúng sai của hàm số $y = \\sin x$.',
        options: ['Hàm lẻ', 'Chu kì $2\\pi$', 'Tập giá trị $[0;1]$', 'Đồng biến trên $\\mathbb{R}$'],
        truthValues: [true, true, false, false],
        answer: null,
        answerKnown: true,
        explanation: 'Tập giá trị là $[-1;1]$.',
        source: {docId: '22222222-2222-4222-8222-222222222206', page: 1, location: 'Mục 2'},
      },
      {
        id: '33333333-3333-4333-8333-333333333303',
        v: 1,
        type: 'essay',
        topic: 'Hình học không gian',
        level: 2,
        points: 4,
        stem: 'Câu gốc 3: Cho hình chóp $S.ABCD$ có $SA \\perp (ABCD)$. Chứng minh $BC \\perp (SAB)$.',
        options: [],
        answer: null,
        answerKnown: false,
        explanation: 'Vì $BC \\perp AB$ và $BC \\perp SA$ nên $BC \\perp (SAB)$.',
        rubric: [{text: 'Chỉ ra $BC \\perp AB$ và $BC \\perp SA$', points: 2}, {text: 'Kết luận $BC \\perp (SAB)$', points: 2}],
        source: {docId: '22222222-2222-4222-8222-222222222206', page: 1, location: 'Mục 3'},
      },
    ],
    chat: [],
    history: [],
    undo: [],
    redo: [],
  };

  const putRes = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', Origin: base},
    body: JSON.stringify({
      key: 'state',
      value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []},
    }),
  });
  assert.equal(putRes.ok, true);

  browser = await dependency('playwright-core').chromium.launch({
    headless: true,
    executablePath: chromePath(),
  });
  const context = await browser.newContext({viewport: {width: 1280, height: 720}});
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  let jobSeq = 0;
  let sseCallForJob1 = 0;
  const showSecondQuestion = Promise.withResolvers();
  const lastEventIdsReceived = [];
  let cancelCalled = false;

  const draftQ1 = {
    id: 'live-draft-1',
    ordinal: 1,
    type: 'mcq',
    topic: 'Đại số',
    level: 0,
    points: 0.5,
    stem: 'Câu nháp sống 1: Tìm nghiệm của phương trình $3x - 9 = 0$.',
    options: ['$x = 3$', '$x = -3$', '$x = 9$', '$x = 0$'],
    answer: 0,
    explanation: 'Chia cả hai vế cho 3 ta được $x = 3$.',
  };
  const draftQ2 = {
    id: 'live-draft-2',
    ordinal: 2,
    type: 'essay',
    topic: 'Hình học không gian',
    level: 2,
    points: 2,
    stem: 'Câu nháp sống 2: Chứng minh $(SAC) \\perp (SBD)$ trong hình chóp $S.ABCD$ đáy hình vuông.',
    options: [],
    answer: null,
    explanation: 'Do $BD \\perp AC$ và $BD \\perp SA$ nên $BD \\perp (SAC)$.',
    rubric: [{text: 'Chứng minh $BD \\perp (SAC)$', points: 2}],
  };

  await page.route('**/api/exams/*/matrix/approve', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        plan: {rows: seedExam.matrix},
        sources: [{docId: 'doc-ui06', name: 'SGK Toán 11.pdf', page: 1, location: 'Mục 1', text: 'Nguồn chuẩn.'}],
      }),
    });
  });

  await page.route('**/api/exams/*/proposals/generate', async (route) => {
    jobSeq++;
    const jid = `job-ui06-${jobSeq}`;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({jobId: jid, status: 'running', saved: false}),
    });
  });

  await page.route('**/api/exams/*/proposals/*/events', async (route) => {
    const url = route.request().url();
    const lastId = route.request().headers()['last-event-id'] || '';
    lastEventIdsReceived.push({url, lastId});
    if (url.includes('job-ui06-1')) {
      sseCallForJob1++;
      if (sseCallForJob1 === 1) {
        // Đợt 1: gửi câu 1 rồi kết thúc sớm (mô phỏng mất kết nối giữa chừng trước terminal patch)
        const body = [
          'id: 1\nevent: progress\ndata: ' + JSON.stringify({
            type: 'batch_started',
            batchIndex: 1,
            totalBatches: 2,
            questionType: 'mcq',
            slotCount: 1,
            totalSlots: 2,
            matrixSection: 'Phần I · Đại số · Nhận biết',
            matrixTopic: 'Đại số',
            matrixLevelLabel: 'Nhận biết',
          }),
          'id: 2\nevent: progress\ndata: ' + JSON.stringify({
            type: 'question_done',
            totalSlots: 2,
            matrixTopic: 'Đại số',
            matrixLevelLabel: 'Nhận biết',
            question: draftQ1,
          }),
        ].join('\n\n') + '\n\n';
        await route.fulfill({
          status: 200,
          headers: {'Content-Type': 'text/event-stream; charset=utf-8'},
          body,
        });
        return;
      }
      // Đợt 2 (nối lại với Last-Event-ID: 2): phát trùng id:2 + câu 2 + patch complete
      await showSecondQuestion.promise;
      const body = [
        'id: 2\nevent: progress\ndata: ' + JSON.stringify({
          type: 'question_done',
          totalSlots: 2,
          question: draftQ1,
        }),
        'id: 3\nevent: progress\ndata: ' + JSON.stringify({
          type: 'question_done',
          totalSlots: 2,
          matrixSection: 'Phần II · Hình học không gian · Vận dụng',
          matrixTopic: 'Hình học không gian',
          matrixLevelLabel: 'Vận dụng',
          question: draftQ2,
        }),
        'id: 4\nevent: patch\ndata: ' + JSON.stringify({
          jobId: 'job-ui06-1',
          status: 'complete',
          saved: false,
          passedCount: 2,
          totalSlots: 2,
          proposal: {questions: [draftQ1, draftQ2]},
        }),
      ].join('\n\n') + '\n\n';
      await route.fulfill({
        status: 200,
        headers: {'Content-Type': 'text/event-stream; charset=utf-8'},
        body,
      });
      return;
    }

    // job-ui06-2: gửi câu 1 xong chờ bị hủy (hoặc trả về status running)
    const body = [
      'id: 1\nevent: progress\ndata: ' + JSON.stringify({
        type: 'batch_started',
        batchIndex: 1,
        totalBatches: 2,
        totalSlots: 2,
        matrixSection: 'Phần I · Đại số · Nhận biết',
        matrixTopic: 'Đại số',
        matrixLevelLabel: 'Nhận biết',
      }),
      'id: 2\nevent: progress\ndata: ' + JSON.stringify({
        type: 'question_done',
        totalSlots: 2,
        question: draftQ1,
      }),
    ].join('\n\n') + '\n\n';
    await route.fulfill({
      status: 200,
      headers: {'Content-Type': 'text/event-stream; charset=utf-8'},
      body,
    });
  });

  await page.route('**/api/exams/*/proposals/*/cancel', async (route) => {
    cancelCalled = true;
    const jid = route.request().url().includes('job-ui06-2') ? 'job-ui06-2' : 'job-ui06-1';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({jobId: jid, status: 'cancelled', saved: false}),
    });
  });

  await page.route('**/api/exams/*/proposals/*/status', async (route) => {
    const isJob2 = route.request().url().includes('job-ui06-2');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        isJob2
          ? {jobId: 'job-ui06-2', status: cancelCalled ? 'cancelled' : 'running', saved: false}
          : {jobId: 'job-ui06-1', status: 'complete', saved: false, proposal: {questions: [draftQ1, draftQ2]}},
      ),
    });
  });

  await page.route('**/api/exams/*/proposals/*/trace', async (route) => {
    await route.fulfill({status: 200, contentType: 'application/json', body: '[]'});
  });
  await page.route('**/api/exams/*/proposals/*/report', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({generationAttempt: 1, candidateHash: 'ui06-hash', checks: []}),
    });
  });
  await page.route('**/api/exams/*/proposals/*/audit', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({traceVerified: true, successfulRepairObserved: false}),
    });
  });
  await page.route('**/api/exams/*/proposals/*/discard', async (route) => {
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({ok: true})});
  });

  await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});

  // Mở Trợ lý AI
  await toggleWorkspaceAssistant(page);
  await page.locator('aside.assistant.open').waitFor({state: 'visible'});

  // --- Phần 1: Gợi ý sửa theo câu đang chọn (Câu 1 -> Câu 3) ---
  await page.locator('.outline-item[data-id="33333333-3333-4333-8333-333333333301"]').click();
  await page.waitForFunction(() => document.querySelector('#workbench-quick-chips .quick-chip-btn')?.dataset.questionOrdinal === '1');
  assert.equal(await page.locator('.outline-item[data-id="33333333-3333-4333-8333-333333333301"].active').count(), 1);
  const chip1Prompt = await page.locator('#workbench-quick-chips .quick-chip-btn').first().getAttribute('data-prompt');
  assert.match(chip1Prompt || '', /câu 1.*Đại số.*Nhiều lựa chọn.*Nhận biết/i);

  // Chuyển sang Câu 3 -> chip, mục lục active và ngữ cảnh câu phải đổi ngay theo Câu 3
  await page.locator('.outline-item[data-id="33333333-3333-4333-8333-333333333303"]').click();
  await page.waitForFunction(() => document.querySelector('#workbench-quick-chips .quick-chip-btn')?.dataset.questionOrdinal === '3');
  assert.equal(await page.locator('.outline-item[data-id="33333333-3333-4333-8333-333333333303"].active').count(), 1);
  const chip3Labels = await page.locator('#workbench-quick-chips .quick-chip-btn').evaluateAll((btns) => btns.map((b) => b.textContent.trim()));
  assert.deepEqual(chip3Labels, [
    'Viết lại câu 3',
    'Giải độc lập kiểm tra câu 3',
    'Tăng độ khó câu 3',
    'Sửa đáp án câu 3',
  ]);
  const chip3AnswerPrompt = await page.locator('#workbench-quick-chips .quick-chip-btn').nth(3).getAttribute('data-prompt');
  assert.match(chip3AnswerPrompt || '', /thang điểm.*câu 3.*Hình học không gian.*Tự luận.*Vận dụng/i);

  // --- Phần 2: Tiến trình sống SSE + ngắt/nối lại (Last-Event-ID) + không ghi đè đề chính trước khi duyệt ---
  await page.locator('header.top [data-menu="view"]').click(); await page.locator('.menu-list [data-action="matrix"]').click();
  await page.locator('#open-matrix-synthesis').waitFor({state: 'visible'});
  await page.locator('#open-matrix-synthesis').click();
  await page.locator('#matrix-start').waitFor({state: 'visible'});
  await page.locator('#matrix-consent').check();
  if (videoPath) await page.screencast.start({path: videoPath, size: {width:1280, height:720}});
  await page.locator('#matrix-start').click();

  const liveDrafts = page.locator('#matrix-live-telemetry .telemetry-live-card');
  try {
    const firstDraft = liveDrafts.first();
    await firstDraft.waitFor({state:'visible'});
    await firstDraft.scrollIntoViewIfNeeded();
    assert.equal(await liveDrafts.count(),1);
    assert.match(await firstDraft.innerText(),/Câu nháp sống 1/);
    assert.match(await firstDraft.innerText(),/Đại số/);
    assert.equal(await page.locator('.paper .question').count(),3);
    if (videoPath) await page.waitForTimeout(2000);
  } finally {
    showSecondQuestion.resolve();
  }
  // Chờ luồng nối lại hoàn tất 2 câu nháp (đảm bảo không nhân đôi câu 1)
  await page.waitForFunction(() => document.querySelectorAll('#matrix-live-telemetry .telemetry-live-card').length === 2, {timeout: 15000});
  const draftCount = await page.locator('#matrix-live-telemetry .telemetry-live-card').count();
  assert.equal(draftCount, 2, 'Sau khi mất kết nối và nối lại chỉ có đúng 2 câu nháp (0 nhân đôi)');
  if (videoPath) {
    await liveDrafts.nth(1).scrollIntoViewIfNeeded();
    await page.waitForTimeout(2000);
    await page.screencast.stop();
  }
  const reconnectCall = lastEventIdsReceived.find((r) => r.url.includes('job-ui06-1') && r.lastId === '2');
  assert.ok(reconnectCall, 'Phải gửi Last-Event-ID: 2 khi nối lại luồng SSE');

  // Kiểm đề chính trên trang A4 vẫn giữ nguyên 3 câu gốc (chưa ghi đè trước khi bấm xác nhận lưu!)
  const mainQuestionsBeforeApprove = await page.locator('.paper .question').count();
  assert.equal(mainQuestionsBeforeApprove, 3);
  const mainPaperText = await page.locator('.paper').innerText();
  assert.ok(mainPaperText.includes('Câu gốc 1'), 'Đề chính phải giữ nguyên câu gốc trước khi bấm duyệt');
  assert.equal(mainPaperText.includes('Câu nháp sống 1'), false, 'Không được tự ghi câu nháp vào đề chính trước khi duyệt');

  // Chụp ảnh Light 1280x720 (hiển thị cả luồng tiến trình sống + bản nháp 2 câu + gợi ý Câu 3)
  if (shotDir) {
    await page.screenshot({path: path.join(shotDir, 'ui06-live-light-1280x720.png')});
  }

  // --- Phần 3: Chuyển Dark Mode & kiểm tra Hủy giữa chừng giữ nguyên đề chính ---
  if (await page.locator('#btn-theme-toggle:visible').count()) {
    await page.locator('#btn-theme-toggle:visible').click();
  } else {
    await page.evaluate(() => document.getElementById('btn-theme-toggle')?.click());
  }
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

  // Mở lại cài đặt lượt soạn và chạy lượt 2 (dừng giữa chừng)
  await page.evaluate(() => {
    const det = document.getElementById('matrix-request-settings');
    if (det) det.open = true;
  });
  await page.locator('#matrix-start').click();
  await page.waitForFunction(
    () => !document.getElementById('matrix-stop')?.disabled && document.querySelectorAll('#matrix-live-telemetry .telemetry-live-card').length === 1,
    {timeout: 15000},
  );
  await page.evaluate(() => document.getElementById('matrix-stop')?.click());
  await page.waitForFunction(() => document.querySelector('#matrix-status')?.textContent?.includes('Đã dừng'), {timeout: 10000});
  assert.equal(cancelCalled, true, 'Phải gọi API /cancel khi bấm dừng giữa chừng');

  // Đề chính vẫn nguyên 3 câu gốc sau khi hủy
  assert.equal(await page.locator('.paper .question').count(), 3);
  if (shotDir) {
    await page.screenshot({path: path.join(shotDir, 'ui06-live-dark-1280x720.png')});
  }

  // Soạn nhanh từ một bài SGK. Backend dừng sau một lô hợp lệ, trước khi duyệt.
  await page.reload({waitUntil:'networkidle'});
  await page.route('**/api/exams/*/agent/auto-create',route=>route.fulfill({
    contentType:'text/event-stream',
    body:'event: early_stopped\ndata: '+JSON.stringify({
      stoppedReason:'invalid_response',totalSlots:8,passedCount:1,
      partialQuestions:[{id:'partial-7',ordinal:7,type:'mcq',stem:'Câu thứ bảy trong bản nháp'}],
    })+'\n\n',
  }));
  if (!await page.locator('aside.assistant.open').count()) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor({state: 'visible'});
  }
  const sourceDisclosureSummary = page.locator('aside.assistant details.assistant-source-disclosure:not([open]) > summary');
  if (await sourceDisclosureSummary.count()) {
    await sourceDisclosureSummary.first().click();
  }
  await page.locator('[data-action="lesson-sources"]:visible').first().click();
  await page.locator('#lesson-picker .sgk-lesson-row').first().click();
  await page.locator('#lesson-picker [data-sgk-quick-compose]').click();
  const stoppedCard=page.locator('.auto-create-card[data-status="early_stopped"]');
  await stoppedCard.waitFor();
  assert.match(await stoppedCard.innerText(),/1\/8 câu/);
  assert.match(await stoppedCard.innerText(),/Câu thứ bảy trong bản nháp/);
  assert.match(await stoppedCard.innerText(),/chưa hợp lệ/);
  assert.equal(await stoppedCard.locator('[data-action="auto-create-retry"]').count(),1);
  assert.equal(await stoppedCard.locator('[data-action="auto-create-apply"]').count(),0);
  assert.equal(await page.locator('.paper .question').count(),3);
  assert.ok((await page.locator('.paper').innerText()).includes('Câu gốc 1'));

  // Giữ phản hồi cho tới sau khi giáo viên đã gõ thêm vào đề đang mở.
  const requestPending=page.waitForRequest(r=>r.url().endsWith('/agent/auto-create'));
  let finishReply;
  const replyGate=new Promise(resolve=>{finishReply=resolve;});
  await page.route('**/api/exams/*/agent/auto-create',async route=>{
    await replyGate;
    await route.fulfill({contentType:'text/event-stream',body:'event: complete\ndata: {"questions":[{"stem":"Đề từ phiên bản cũ"}]}\n\n'});
  });
  await stoppedCard.locator('[data-action="auto-create-retry"]').click();
  await requestPending;
  try{
    const editor=page.locator('.paper .stem-editor .ProseMirror[contenteditable="true"]').first();
    await editor.click({position:{x:12,y:12}});
    await page.keyboard.press('End');
    await page.keyboard.insertText(' abc123');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('.paper')?.textContent.includes('abc123'));
  }finally{finishReply();}
  const conflict=page.locator('.auto-create-card[data-status="error"]');
  await conflict.waitFor();
  assert.match(await conflict.innerText(),/Đề đã được chỉnh sửa/);
  assert.equal(await page.locator('.paper .question').count(),3);
  assert.match(await page.locator('.paper').innerText(),/abc123/);

  assert.deepEqual(pageErrors, [], `Không được có lỗi JS trang: ${pageErrors.join('; ')}`);
  console.log('PASS UI06 browser: tiến trình sống SSE, ngắt/nối lại 0 trùng, hủy giữ nguyên đề chính, đổi Câu 1->3 cập nhật gợi ý Sáng & Tối.');
} finally {
  try {
    await browser?.close();
  } finally {
    stop();
  }
}
