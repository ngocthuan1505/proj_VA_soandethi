import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import {openWorkspaceAssistant, toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import fs from 'node:fs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {revealExportControl} from './export-controls.mjs';
import {fileURLToPath} from 'node:url';

import {dependency, chromePath} from '../runtime.mjs';
import {renderMarkdownKatexHTML, dualSolutionGridHTML, rubricHTML} from '../assets/ui/reference.js';
import {
  createProposalTelemetryState,
  reduceProposalSseState,
  renderLiveTelemetryHTML,
} from '../assets/ui/matrix-synthesis.js';
import {buildDynamicQuickChips} from '../assets/ui/workbench.js';

const root = fileURLToPath(new URL('../', import.meta.url));

async function closeBrowserCleanly(browser) {
  if (!browser) return;
  try {
    const proc = typeof browser.process === 'function' ? browser.process() : null;
    await Promise.race([
      browser.close().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
    if (proc && process.platform === 'win32' && proc.pid && proc.exitCode === null) {
      try {
        execFileSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
      } catch {}
    }
  } catch {}
}

test('W3: renderMarkdownKatexHTML định dạng đậm, nghiêng, bullet, xuống dòng, KaTeX và chống XSS', () => {
  const input = [
    '**Bước 1:** Tính $x_1 * x_2 = 5$ và *ghi chú* `tag`',
    '- Ý thứ nhất với $$\\frac{a+b}{2}$$',
    '- Ý thứ hai <script>alert(1)</script> <img src=x onerror=alert(2)>',
  ].join('\n');
  const html = renderMarkdownKatexHTML(input);
  assert.ok(html.includes('<strong>Bước 1:</strong>'), html);
  assert.ok(html.includes('<em>ghi chú</em>'), html);
  assert.ok(html.includes('<code>tag</code>'), html);
  assert.ok(html.includes('<ul class="md-list">'), html);
  assert.ok(html.includes('<li>'), html);
  assert.ok(html.includes('class="katex"'), html);
  assert.ok(!html.includes('$$\\frac'), 'Không được lộ LaTeX thô $$...$$');
  assert.ok(!html.includes('$x_1 * x_2'), 'Không được lộ LaTeX thô $...$');
  assert.ok(!html.includes('<script>'), 'Phải thoát thẻ <script>');
  assert.ok(!html.includes('<img '), 'Phải thoát thẻ <img>');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('W2 & W3: dualSolutionGridHTML hiển thị 2 cột ở chế độ GV, ẩn sạch ở chế độ HS, rubricHTML dùng Markdown+KaTeX', () => {
  const q = {
    id: 'q-w2',
    type: 'mcq',
    stem: 'Tìm nghiệm của phương trình $2x - 4 = 0$.',
    options: ['$x = 1$', '$x = 2$', '$x = 3$', '$x = 4$'],
    answer: 1,
    answerKnown: true,
    explanation: '**Cách 1:**\n- Chuyển vế: $2x = 4$\n- Suy ra $x = 2$.',
    rubric: [{text: '**Nêu đúng** nghiệm $x = 2$', points: 1}],
    independentCheck: {
      provider: 'gemini',
      model: 'gemini-4-hydrogen-medium',
      answer: 1,
      matched: true,
      uncertain: false,
      solution: '*Kiểm tra độc lập:*\n- Thay $x = 2$: $2(2) - 4 = 0$ (đúng).',
    },
  };

  const teacherHtml = dualSolutionGridHTML(q, {teacher: true});
  assert.ok(teacherHtml.includes('dual-solution-grid'));
  assert.ok(teacherHtml.includes('Lời giải người ra đề'));
  assert.ok(teacherHtml.includes('Đối chiếu giải độc lập'));
  assert.ok(teacherHtml.includes('gemini · gemini-4-hydrogen-medium'));
  assert.ok(teacherHtml.includes('Khớp đáp án'));
  assert.ok(teacherHtml.includes('<strong>Cách 1:</strong>'));
  assert.ok(teacherHtml.includes('<em>Kiểm tra độc lập:</em>'));
  assert.ok(teacherHtml.includes('class="katex"'));

  const mismatchHtml = dualSolutionGridHTML(
    {...q, independentCheck: {...q.independentCheck, matched: false, answer: 0}},
    {teacher: true},
  );
  assert.ok(mismatchHtml.includes('Lệch đối chiếu'));

  const studentHtml = dualSolutionGridHTML(q, {teacher: false});
  assert.equal(studentHtml, '');

  const rubricMarkup = rubricHTML(q);
  assert.ok(rubricMarkup.includes('<strong>Nêu đúng</strong>'));
  assert.ok(rubricMarkup.includes('class="katex"'));
});

test('W2, W3 & W5: SSE matrixTopic/matrixLevelLabel và previewQuestions render Markdown+KaTeX + đối chiếu 2 cột', () => {
  let state = createProposalTelemetryState({totalSlots: 4, totalBatches: 2});
  state = reduceProposalSseState(state, {
    type: 'progress',
    data: {
      type: 'batch_started',
      batchIndex: 1,
      totalBatches: 2,
      questionType: 'mcq',
      slotCount: 2,
      passedCount: 0,
      totalSlots: 4,
      matrixTopic: 'Hàm số bậc hai',
      matrixLevelLabel: 'Thông hiểu',
    },
  });
  assert.equal(state.matrixTopic, 'Hàm số bậc hai');
  assert.equal(state.matrixLevelLabel, 'Thông hiểu');
  assert.match(state.statusText, /Hàm số bậc hai/);
  assert.match(state.statusText, /Thông hiểu/);

  state = reduceProposalSseState(state, {
    type: 'progress',
    data: {
      type: 'batch_done',
      batchIndex: 1,
      totalBatches: 2,
      passedCount: 2,
      totalSlots: 4,
      matrixTopic: 'Hàm số bậc hai',
      matrixLevelLabel: 'Thông hiểu',
      previewQuestions: [
        {
          ordinal: 1,
          type: 'mcq',
          stem: '**Đề bài:** Cho $y = x^2$. Tìm $y(2)$.',
          options: ['$y = 2$', '$y = 4$', '$y = 6$', '$y = 8$'],
          topic: 'Hàm số bậc hai',
          level: 1,
          points: 2.5,
          answer: 1,
          explanation: '- Thay $x=2$ được $y=4$.',
          independentCheck: {
            provider: 'agy',
            model: 'gemini-4-hydrogen-medium',
            answer: 1,
            matched: true,
            solution: '*Độc lập:* $2^2 = 4$.',
          },
        },
      ],
    },
  });

  const teacherPreview = renderLiveTelemetryHTML(state, {teacher: true});
  assert.ok(teacherPreview.includes('data-matrix-topic-chip'));
  assert.ok(teacherPreview.includes('Hàm số bậc hai · Thông hiểu'));
  assert.ok(teacherPreview.includes('<strong>Đề bài:</strong>'));
  assert.ok(teacherPreview.includes('class="katex"'));
  assert.ok(teacherPreview.includes('dual-solution-grid'));
  assert.ok(teacherPreview.includes('Đối chiếu giải độc lập'));

  const studentPreview = renderLiveTelemetryHTML(state, {teacher: false});
  assert.ok(!studentPreview.includes('dual-solution-grid'));
  assert.ok(!studentPreview.includes('Đối chiếu giải độc lập'));
});

test('W9 & W8 & CSS invariants: dynamic quick chips, không lưu placeholder, !important < 30', () => {
  const exam = {questions: [{id: 'q1'}, {id: 'q2'}, {id: 'q3'}]};
  assert.deepEqual(
    buildDynamicQuickChips(exam, 'q2').map((c) => c.label),
    ['Viết lại câu 2', 'Giải độc lập kiểm tra câu 2', 'Tăng độ khó câu 2', 'Sửa đáp án câu 2'],
  );
  assert.deepEqual(
    buildDynamicQuickChips(exam, null).map((c) => c.label),
    ['Viết lại câu 1', 'Giải độc lập kiểm tra câu 1', 'Tăng độ khó câu 1', 'Sửa đáp án câu 1'],
  );
  const emptyChips = buildDynamicQuickChips({questions: []}, null);
  assert.equal(emptyChips.length, 4);

  let importantTotal = 0;
  for (const rel of ['assets/tokens.css', 'assets/layout.css', 'assets/paper.css']) {
    const css = fs.readFileSync(path.join(root, rel), 'utf8');
    importantTotal += (css.match(/!\s*important\b/gi) || []).length;
  }
  assert.ok(importantTotal < 30, `Tổng !important phải < 30, hiện là ${importantTotal}`);

  const appSrc = fs.readFileSync(path.join(root, 'assets/ui/app.js'), 'utf8');
  const refSrc = fs.readFileSync(path.join(root, 'assets/ui/reference.js'), 'utf8');
  const wbSrc = fs.readFileSync(path.join(root, 'assets/ui/workbench.js'), 'utf8');
  assert.ok(!/stem:\s*'Nhập nội dung bài tự luận…'/.test(refSrc));
  assert.ok(!/stem:\s*'Nhập nội dung câu hỏi…'/.test(appSrc));
  assert.ok(!/stem:\s*'Nhập nội dung bài '\+topic/.test(wbSrc));
  for (const src of [appSrc, refSrc, wbSrc]) {
    assert.ok(!src.includes('giải mù chéo'));
  }
});

test('E2E Chrome thật: kiểm chứng W2, W3, W4, W5 (.tex + nav + toggles), W8 (L02/L03 Ctrl+Z/Y) và W9 (quick chips)', async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-r2-ui-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  const cleanup = async () => {
    await closeBrowserCleanly(browser);
    stop();
    fs.rmSync(dataDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  };


  try {
    const seedExam = {
      id: 'exam-r2-e2e',
      title: 'Đề kiểm tra Round 2 UI',
      subject: 'Toán',
      grade: '9',
      minutes: 45,
      department: 'SỞ GD&ĐT MẪU',
      school: 'TRƯỜNG THCS MẪU',
      workflowStatus: 'approved',
      approvalStatus: 'approved',
      revision: 1,
      fullExam: true,
      aiConsent: true,
      instructions: 'Làm bài vào giấy thi.',
      docs: [{id: 'doc-1', name: 'Tài liệu riêng GV', kind: 'text', version: 1, text: 'Nội dung mẫu.', pages: [{number: 1, text: 'Nội dung mẫu.'}]}],
      assistantSources: ['doc-1'],
      matrix: [{topic: 'Phương trình', type: 'mcq', targets: [1, 1, 0, 0]}],
      matrixConfirmed: true,
      questions: [
        {
          id: 'q-r2-1',
          v: 1,
          type: 'mcq',
          stem: 'Giải phương trình $x^2 - 9 = 0$.',
          options: ['$x = 3$', '$x = \\pm 3$', '$x = -3$', 'Vô nghiệm'],
          answer: 1,
          answerKnown: true,
          points: 5,
          topic: 'Phương trình',
          level: 0,
          approved: true,
          explanation: '**Bước 1:** $x^2 = 9$\n- Suy ra $x = \\pm 3$ <script>window.__xss1=1</script>',
          solutionSteps: ['**Chuyển vế:** $x^2 = 9$', 'Khai căn: $x = \\pm 3$'],
          independentCheck: {
            provider: 'gemini',
            model: 'gemini-4-hydrogen-medium',
            answer: 1,
            matched: true,
            uncertain: false,
            solution: '*Giải độc lập:* Thử lại $(\\pm 3)^2 - 9 = 0$.',
          },
        },
        {
          id: 'q-r2-2',
          v: 1,
          type: 'essay',
          stem: 'Chứng minh bất đẳng thức $a^2 + b^2 \\ge 2ab$.',
          options: [],
          answer: null,
          answerKnown: false,
          points: 5,
          topic: 'Phương trình',
          level: 1,
          approved: true,
          explanation: '**Biến đổi tương đương:**\n- Xét $(a - b)^2 \\ge 0$ luôn đúng.',
          rubric: [{text: '**Viết được** $(a - b)^2 \\ge 0$', points: 5}],
          independentCheck: {
            provider: 'deepseek',
            model: 'deepseek-reasoner',
            matched: false,
            uncertain: false,
            solution: 'Cần bổ sung dấu bằng xảy ra khi $a = b$.',
          },
        },
      ],
      data: [],
      chat: [],
      history: [],
      appliedPrefs: [],
    };
    // Một số đề đã lưu trước đây thiếu cả phiên bản câu và lịch sử biên tập.
    delete seedExam.questions[1].v;
    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.ok(kvPut.ok);

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    let latexPayload = null;
    await page.route('**/api/export/latex', async (route) => {
      latexPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/x-tex; charset=utf-8',
          'Content-Disposition': 'attachment; filename="de-thi-round2.tex"',
        },
        body: '\\documentclass[12pt,a4paper]{article}\n\\begin{document}\nRound 2 LaTeX\n\\end{document}\n',
      });
    });

    let chatStreamPayload = null;
    await page.route('**/api/assistant/chat/stream', async (route) => {
      chatStreamPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({message: 'Đã nhận yêu cầu với chế độ khóa nguồn.', credits: {balance: 990}}),
      });
    });

    let autoCreatePayload = null;
    await page.route('**/api/exams/*/agent/auto-create', async (route) => {
      autoCreatePayload = route.request().postDataJSON();
      const sse = [
        'event: step\ndata: {"phase":"plan","status":"done","totalQuestions":1,"subject":"Toán","grade":"9"}\n\n',
        'event: batch\ndata: {"completedCount":1,"totalSlots":1,"totalBatches":1,"matrixTopic":"Phương trình bậc hai","matrixLevelLabel":"Vận dụng"}\n\n',
        'event: complete\ndata: {"questions":[{"id":"q-auto-1","v":1,"type":"mcq","stem":"Giải $x^2=1$.","options":["1","-1","1 hoặc -1","0"],"answer":2,"answerKnown":true,"points":10,"topic":"Phương trình","level":0,"explanation":"$x=\\\\pm 1$"}],"matrix":[{"topic":"Phương trình","type":"mcq","targets":[1,0,0,0]}]}\n\n',
      ].join('');
      await route.fulfill({
        status: 200,
        headers: {'Content-Type': 'text/event-stream; charset=utf-8'},
        body: sse,
      });
    });

    await page.goto(base, {waitUntil: 'networkidle'});
    await page.locator('.paper-scroll .paper').waitFor();

    // W5 top-rail: 4 core buttons + command + dropdown Mở rộng chứa Ma trận & đặc tả và Phân tích chất lượng đề (bỏ Phòng thi)
    const railDirectCount = await page.locator('.design-rail > button').count();
    assert.equal(railDirectCount, 4); // Trang chủ, Soạn đề, Kho đề, Ngân hàng, Tìm nhanh
    assert.equal(await page.locator('.design-rail .teaching-nav > summary').innerText().then((s) => s.trim()), 'Kho đề');
    assert.deepEqual(await page.locator('.design-rail .teaching-nav-menu button').evaluateAll(
      buttons => buttons.map(button => button.dataset.action).sort()),
      ['community-exams', 'library']);
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // W4: mặc định ẩn .school-column trên tờ đề web, có nút bật/tắt
    assert.equal(await page.locator('.paper .school-column').count(), 0);
    await page.locator('.paper [data-action="toggle-web-admin-header"]').click();
    assert.equal(await page.locator('.paper .school-column').count(), 1);
    assert.match(await page.locator('.paper .school-column').innerText(), /TRƯỜNG THCS MẪU/);
    await page.locator('.paper [data-action="toggle-web-admin-header"]').click();
    assert.equal(await page.locator('.paper .school-column').count(), 0);

    // W2 & W3 + UI03: student mode hides 100% dual-solution-grid & q-matrix-bar; header has 0 share buttons
    assert.equal(await page.locator('header.top [data-action="share"]').count(), 0);
    assert.equal(await page.locator('.paper .q-matrix-bar').count(), 0);
    assert.equal(await page.locator('.paper .dual-solution-grid').count(), 0);
    assert.ok(!(await page.locator('.paper').innerText()).includes('Giải độc lập:'));

    await page.locator('.view-tab[data-action="view-teacher"]:visible').click();
    await page.locator('.paper .dual-solution-grid').first().waitFor({state: 'visible'});
    assert.ok((await page.locator('.paper .q-more-actions').count()) >= 1);
    assert.deepEqual(
      await page.locator('#q-q-r2-1 .q-more-actions-menu button').evaluateAll(btns => btns.map(b => b.dataset.action)),
      ['q-equivalent', 'q-change-level', 'q-generate-solution', 'q-guided-solution'],
    );
    assert.equal(await page.locator('.paper .dual-solution-grid').count(), 2);
    assert.equal(await page.locator('.paper .solution-short-preview').count(), 0);
    assert.ok((await page.locator('.paper .dual-solution-col.is-author .katex').count()) >= 1);
    assert.ok((await page.locator('.paper .dual-solution-grid strong').count()) >= 1);
    assert.ok(!(await page.locator('#q-q-r2-1 .answer-area').innerText()).includes('**Bước 1:**'));
    await page.locator('#q-q-r2-1 [data-action="toggle-solution-edit"]').first().click();
    await page.locator('#q-q-r2-1 .solution-short-pane .tiptap').waitFor({state: 'visible'});
    await page.locator('#q-q-r2-1 [data-action="close-solution-edit"]').click();
    await page.locator('#q-q-r2-1 .dual-solution-col.is-author .katex').first().waitFor({state: 'visible'});
    assert.equal(await page.evaluate(() => Boolean(window.__xss1)), false);

    // W5 export .tex button calls POST /api/export/latex & downloads real .tex
    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await revealExportControl(page, '#dialog [data-action="export-latex"][data-teacher="true"]');
    await page.locator('#dialog[open] [data-action="export-latex"][data-teacher="true"]').waitFor({state: 'visible'});
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#dialog [data-action="export-latex"][data-teacher="true"]').click(),
    ]);
    assert.equal(download.suggestedFilename(), 'de-thi-round2.tex');
    assert.ok(latexPayload);
    assert.equal(latexPayload.teacher, true);
    assert.equal(latexPayload.officialHeader, true);
    assert.equal(latexPayload.headerConfig.department, 'SỞ GD&ĐT MẪU');
    assert.equal(latexPayload.headerConfig.school, 'TRƯỜNG THCS MẪU');
    const moodleButton = page.locator('#dialog .is-teacher [data-action="export-moodle"]');
    const capabilities = await (await fetch(base + '/api/status')).json();
    assert.equal(await page.locator('#dialog .is-student [data-action="export-moodle"]').count(), 0);
    if (capabilities.moodleXml) {
    await revealExportControl(page, '#export-class-label');
    await page.locator('#export-class-label').fill('9A');
      const [xmlDownload] = await Promise.all([page.waitForEvent('download'), moodleButton.click()]);
      assert.match(xmlDownload.suggestedFilename(), /9A.*_GV\.xml$/);
      const xml = fs.readFileSync(await xmlDownload.path(), 'utf8');
      assert.ok(xml.includes('<question type="multichoice">'));
      assert.ok(xml.includes('<question type="essay">'));
      assert.ok(xml.includes('<graderinfo'));
    } else {
      assert.equal(await moodleButton.count(), 0);
    }
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // W5 toggles & payload + W9 selected question sync (compact composer hides quick chips)
    await openWorkspaceAssistant(page);
    await page.locator('#chat-input').waitFor({state: 'visible'});
    await page.locator('#q-q-r2-2 .q-label').click();
    assert.equal(await page.locator('#workbench-quick-chips').isVisible(), false);
    const dynamicChips = await page.evaluate(async () => {
      const mod = await import('/assets/ui/workbench.js');
      const rec = await (await fetch('/api/kv?key=state')).json();
      const ex = rec.value.exams[0];
      return mod.buildDynamicQuickChips(ex, 'q-r2-2').map((c) => c.label);
    });
    assert.deepEqual(dynamicChips, [
      'Viết lại câu 2',
      'Giải độc lập kiểm tra câu 2',
      'Tăng độ khó câu 2',
      'Sửa đáp án câu 2',
    ]);

    await openWorkspaceNotebook(page);
    await page.locator('.notebook-summary [data-action="assistant-sources"]').click();
    await page.locator('#assistant-source-form [name="strictTeacherOnly"]').check();
    await page.locator('#assistant-source-form [name="curriculumCustomSource"]').check();
    await page.locator('#source-send-consent').check();
    await page.locator('#assistant-source-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('#chat-input').fill('Giải thích giúp tôi câu 1 theo tài liệu nguồn giáo viên?');
    await page.locator('#chat-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.assistant-message').length > 0);
    assert.ok(chatStreamPayload);
    assert.equal(chatStreamPayload.strictTeacherOnly, true);
    assert.equal(chatStreamPayload.teacherFilesOnly, true);
    assert.equal(chatStreamPayload.curriculumMode, 'custom_source');

    // Kiểm tra thêm luồng tạo đề gửi cả strictTeacherOnly & curriculumMode và hiển thị SSE matrixTopic
    await page.locator('#chat-input').fill('Soạn một đề Toán mới từ tài liệu ngoài SGK');
    await page.locator('#chat-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 1 && document.querySelectorAll('.assistant-message').length >= 4);
    assert.ok(autoCreatePayload);
    assert.equal(autoCreatePayload.strictTeacherOnly, true);
    assert.equal(autoCreatePayload.curriculumMode, 'custom_source');
    const autoText = await page.locator('.assistant-body .ai-progress-details').last().textContent();
    assert.match(autoText || '', /Phương trình bậc hai/);
    assert.match(autoText || '', /Vận dụng/);

    // W8 L02 + L03: add new question -> stem stays '' with data-placeholder; Ctrl+Z/Ctrl+Y in editor undo local text and NEVER delete question
    await page.locator('[data-action="add-question"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 2);
    const qNewStemEditor = page.locator('.paper .question').nth(1).locator('.stem-editor .ProseMirror');
    await qNewStemEditor.waitFor({state: 'visible'});
    const ph = await qNewStemEditor.getAttribute('data-placeholder');
    assert.ok(ph && ph.includes('Nhập nội dung'), `Thiếu data-placeholder: ${ph}`);

    await page.waitForTimeout(700);
    const currentKv = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    const qNew = currentKv.value.exams[0].questions[1];
    assert.equal(qNew.stem, '');

    await qNewStemEditor.click();
    await page.keyboard.type('Van ban thu nghiem', {delay: 15});
    await page.waitForTimeout(550); // qua newGroupDelay để tạo bước Undo riêng
    await page.keyboard.type(' them dong', {delay: 15});
    await page.keyboard.press('Enter');
    await page.keyboard.type('Dong thu hai', {delay: 15});
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');

    const beforeLocalUndo = await qNewStemEditor.innerText();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await page.locator('.paper .question').count(), 2, 'Ctrl+Z trong editor tuyệt đối không được xóa câu hỏi');
    const afterLocalUndo = await qNewStemEditor.innerText();
    assert.notEqual(afterLocalUndo, beforeLocalUndo, 'Ctrl+Z phải đổi văn bản trong editor');
    assert.ok(afterLocalUndo.startsWith('Van ban thu nghiem'), 'Hoàn tác phải giữ nhóm văn bản trước đó');

    await page.keyboard.press('ControlOrMeta+y');
    assert.equal(await page.locator('.paper .question').count(), 2, 'Ctrl+Y trong editor không được nổi bọt làm lệch đề');
    assert.equal(await qNewStemEditor.innerText(), beforeLocalUndo, 'Ctrl+Y phải khôi phục đúng văn bản trước hoàn tác');

    assert.deepEqual(pageErrors, []);
  } finally {
    await cleanup();
  }
});
