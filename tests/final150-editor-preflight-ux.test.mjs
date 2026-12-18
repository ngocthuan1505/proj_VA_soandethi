import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {
  blank,
  sample,
  check,
  commitTyping,
  undo,
  touch,
  extractApiErrorMessage,
  translateKatexError,
  formatTeacherError,
  extractIndependentAnswerUpdate,
  isQuestionReadyForBatchApproval,
} from '../assets/ui/core.js';
import {dualSolutionGridHTML} from '../assets/ui/reference.js';
import {
  EXPORT_HISTORY_SCOPE_NOTICE,
  formatFriendlyFileSize,
  resolvePreflightIssueJump,
} from '../assets/ui/mvp.js';
import {
  computeClientAnalyticsSummary,
  resolveAnalyticsIssueTarget,
  renderAnalyticsModalHTML,
} from '../assets/ui/vip-tools.js';

const root = fileURLToPath(new URL('../', import.meta.url));

test('FINAL04 Unit 1: commitTyping + touch chỉ tăng Câu v1 -> v2 một lần trong phiên gộp gõ phím', () => {
  const exam = sample('Toán');
  const q = exam.questions[0];
  q.v = 1;
  exam.revision = 1;

  for (let i = 1; i <= 12; i += 1) {
    commitTyping(
      exam,
      'Sửa thân câu 1',
      (e) => {
        const tq = e.questions[0];
        tq.stem = `Nội dung gõ liên tục lần ${i}`;
        touch(tq);
      },
      `stem:${q.id}`,
    );
  }

  assert.equal(q.v, 2, 'Gõ liên tục trong cùng nhịp phải giữ Câu v2, không nhảy v23');
  assert.equal(exam.undo.length, 1);

  check(exam, q);
  assert.equal(q.check?.version, 2);

  assert.equal(undo(exam), true);
  assert.equal(exam.questions[0].v, 1);

  commitTyping(
    exam,
    'Sửa thân câu 1 mới',
    (e) => {
      const tq = e.questions[0];
      tq.stem = 'Phiên nhập mới sau hoàn tác';
      touch(tq);
    },
    `stem:${q.id}`,
  );
  assert.equal(exam.questions[0].v, 2, 'Sau hoàn tác, phiên mới tăng lại đúng 1 lần v1 -> v2');
});

test('FINAL04 Unit 2: extractApiErrorMessage, translateKatexError & formatTeacherError dịch chuẩn sư phạm', () => {
  assert.equal(
    extractApiErrorMessage({detail: [{loc: ['body', 'exam', 'title'], msg: 'Field required'}]}),
    'exam.title: Thiếu thông tin bắt buộc',
  );

  const qStemMsg = extractApiErrorMessage({
    detail: [{loc: ['body', 'questions', 0, 'stem'], msg: 'Field required'}],
  });
  assert.ok(!qStemMsg.includes('body.questions.0'), `Không lộ đường dẫn JSON: ${qStemMsg}`);
  assert.ok(qStemMsg.includes('câu hỏi 1') && qStemMsg.includes('đề bài'));
  assert.ok(qStemMsg.includes('Thiếu thông tin bắt buộc'));

  const qAnsMsg = extractApiErrorMessage({
    detail: [{loc: ['body', 'questions', 1, 'answer'], msg: 'Input should be a valid integer'}],
  });
  assert.ok(!qAnsMsg.includes('body.questions.1'));
  assert.ok(qAnsMsg.includes('câu hỏi 2') && qAnsMsg.includes('đáp án'));
  assert.ok(qAnsMsg.includes('Cần nhập số hợp lệ'));

  const katexBrace = translateKatexError("KaTeX parse error: Expected '}', got 'EOF' at position 10");
  assert.ok(!/Expected|parse error|EOF/i.test(katexBrace));
  assert.ok(katexBrace.includes('ngoặc nhọn'));

  const katexExtra = translateKatexError('KaTeX parse error: Extra close brace at position 4');
  assert.ok(katexExtra.includes('Thừa dấu ngoặc nhọn'));

  const katexCmd = translateKatexError('KaTeX parse error: Undefined control sequence: \\frca');
  assert.ok(katexCmd.includes('\\frca') && !/Undefined control sequence/i.test(katexCmd));

  assert.ok(!/Expected/i.test(formatTeacherError(Error("Expected '}' at end"))));
  assert.ok(!/TypeError|Failed to fetch/i.test(formatTeacherError(new TypeError('Failed to fetch'))));
});

test('FINAL04 Unit 3: dualSolutionGridHTML che tên kỹ thuật nội bộ, hiện authorFamily & nút Dùng đáp án đối chiếu', () => {
  const internalQ = {
    id: 'q-internal-1',
    v: 1,
    type: 'mcq',
    stem: 'Tính $2 + 2$.',
    options: ['3', '4', '5', '6'],
    answer: 0,
    answerKnown: true,
    explanation: 'Chọn nhầm A.',
    generated: {provider: 'gemini', model: 'gemini-2.5-flash', modelFamily: 'gemini'},
    independentCheck: {
      provider: 'agy_orchestrator',
      model: 'local_verifier',
      answer: 1,
      verdict: 'mismatch',
      matched: false,
      solution: '$2 + 2 = 4$ nên chọn B.',
    },
  };

  const html = dualSolutionGridHTML(internalQ, {teacher: true});
  assert.ok(!html.includes('agy_orchestrator'), 'Không được lộ chuỗi agy_orchestrator');
  assert.ok(!html.includes('local_verifier'), 'Không được lộ chuỗi local_verifier');
  assert.ok(html.includes('Trợ lý AGY'));
  assert.ok(html.includes('Kiểm tra tại máy'));
  assert.ok(html.includes('Họ: gemini'), 'Phải hiện huy hiệu họ mô hình ra đề ở cột trái');
  assert.ok(html.includes('data-action="q-apply-independent"'));
  assert.ok(html.includes('Dùng đáp án đối chiếu'));

  const candidate = extractIndependentAnswerUpdate(internalQ, internalQ.independentCheck);
  assert.deepEqual(candidate, {type: 'mcq', value: 1, label: 'B'});

  assert.equal(
    extractIndependentAnswerUpdate({id: 'e1', type: 'essay'}, {answer: 'Bài làm'}),
    null,
  );
  assert.deepEqual(
    extractIndependentAnswerUpdate(
      {id: 'tf1', type: 'truefalse'},
      {answer: [true, false, true, false]},
    ),
    {type: 'truefalse', value: [true, false, true, false], label: 'a) Đúng, b) Sai, c) Đúng, d) Sai'},
  );
  assert.deepEqual(
    extractIndependentAnswerUpdate({id: 's1', type: 'short'}, {answer: '42'}),
    {type: 'short', value: '42', label: '42'},
  );
});

test('FINAL04 Unit 4: isQuestionReadyForBatchApproval lọc an toàn tuyệt đối', () => {
  const exam = blank('Toán');
  const doc = {id: 'doc-1', name: 'SGK Toán.pdf', kind: 'pdf', version: 1, text: 'Nội dung mẫu'};
  exam.docs = [doc];
  const readyQ = {
    id: 'q-ready',
    v: 1,
    type: 'mcq',
    stem: 'Giá trị $1 + 1$ bằng bao nhiêu?',
    options: ['1', '2', '3', '4'],
    answer: 1,
    answerKnown: true,
    source: {docId: 'doc-1', page: 1},
    independentCheck: {verdict: 'matched', matched: true, answer: 1},
  };
  const mismatchQ = {...readyQ, id: 'q-mismatch', independentCheck: {verdict: 'mismatch', matched: false, answer: 2}};
  const incQ = {...readyQ, id: 'q-inc', independentCheck: {verdict: 'inconclusive', uncertain: true}};
  const noDocQ = {...readyQ, id: 'q-nodoc', source: null};
  const noAnsQ = {...readyQ, id: 'q-noans', answer: null, answerKnown: false};
  const alreadyApproved = {...readyQ, id: 'q-approved', approval: {version: 1, status: 'approved'}};

  assert.equal(isQuestionReadyForBatchApproval(exam, readyQ), true);
  assert.equal(isQuestionReadyForBatchApproval(exam, mismatchQ), false);
  assert.equal(isQuestionReadyForBatchApproval(exam, incQ), false);
  assert.equal(isQuestionReadyForBatchApproval(exam, noDocQ), false);
  assert.equal(isQuestionReadyForBatchApproval(exam, noAnsQ), false);
  assert.equal(isQuestionReadyForBatchApproval(exam, alreadyApproved), false);
});

test('FINAL04 Unit 5: formatFriendlyFileSize, preflight jump & analytics sourceCoverage/matrixBalance', () => {
  assert.equal(formatFriendlyFileSize(512), '512 B');
  assert.equal(formatFriendlyFileSize(2048), '2,0 KB');
  assert.equal(formatFriendlyFileSize(15360), '15 KB');
  assert.equal(formatFriendlyFileSize(2 * 1024 * 1024), '2,00 MB');

  const exam = {
    docs: [{id: 'd1', name: 'Tài liệu A.pdf'}],
    matrix: [{topic: 'Hàm số', type: 'mcq', targets: [2, 1, 0, 0]}],
    questions: [
      {id: 'q1', v: 1, type: 'mcq', stem: 'Câu 1', options: ['a', 'b'], answer: 0, topic: 'Hàm số', level: 0, points: 1, source: {docId: 'd1'}},
      {id: 'q2', v: 1, type: 'mcq', stem: 'Câu 2', options: ['a', 'b'], answer: 1, topic: 'Hàm số', level: 1, points: 1, source: null},
    ],
  };

  assert.deepEqual(
    resolvePreflightIssueJump({ordinal: 2, code: 'independent_check_mismatch', suggestion: 'Kiểm lại đáp án'}, exam),
    {qid: 'q2', ordinal: 2, target: 'independent', suggestion: 'Kiểm lại đáp án'},
  );
  assert.deepEqual(
    resolveAnalyticsIssueTarget({questionNumber: 2, message: 'Cần rà soát'}, exam),
    {questionIndex: 1, questionId: 'q2'},
  );

  const summary = computeClientAnalyticsSummary(exam);
  assert.equal(summary.sourceCoverage.citedQuestions, 1);
  assert.equal(summary.sourceCoverage.uncitedCount, 1);
  assert.equal(summary.sourceCoverage.coveragePercent, 50);
  assert.equal(summary.matrixBalance.balanced, false);

  const html = renderAnalyticsModalHTML(summary, exam);
  assert.ok(html.includes('Độ phủ nguồn trích dẫn'));
  assert.ok(html.includes('1/2 câu có trích nguồn (50%)'));
  assert.ok(html.includes('Cân đối ma trận nhận thức'));
  assert.ok(html.includes('Đến Câu 2 →'));
  assert.ok(EXPORT_HISTORY_SCOPE_NOTICE.includes('không di chuyển sang kho mới'));
  assert.ok(!EXPORT_HISTORY_SCOPE_NOTICE.includes('exam_exports'));
});

test('FINAL04 Unit 6: renderAnalyticsModalHTML tương thích đúng schema FINAL02 (bySource[].label, uncitedQuestions int, actualCount/targetCount/deltaCount)', () => {
  const exam = {
    docs: [{id: 'd1', name: 'SGK Toán 9.pdf'}],
    questions: [
      {id: 'q1', v: 1, type: 'mcq', stem: 'Câu 1', options: ['a', 'b'], answer: 0, topic: 'Hàm số', level: 0, points: 1, source: {docId: 'd1'}},
      {id: 'q2', v: 1, type: 'mcq', stem: 'Câu 2', options: ['a', 'b'], answer: 1, topic: 'Hàm số', level: 0, points: 1, source: {docId: 'd1'}},
      {id: 'q3', v: 1, type: 'mcq', stem: 'Câu 3', options: ['a', 'b'], answer: 0, topic: 'Hàm số', level: 1, points: 1, source: null},
    ],
  };

  const final02Report = {
    readinessScore: 76,
    totalQuestions: 3,
    totalPoints: 3,
    targetPoints: 10,
    pointsDelta: -7,
    estimatedMinutes: 5,
    examMinutes: 45,
    approvedCount: 0,
    levelDistribution: [
      {level: 0, label: 'Nhận biết', count: 2, points: 2, percent: 66.7},
      {level: 1, label: 'Thông hiểu', count: 1, points: 1, percent: 33.3},
      {level: 2, label: 'Vận dụng', count: 0, points: 0, percent: 0},
      {level: 3, label: 'Vận dụng cao', count: 0, points: 0, percent: 0},
    ],
    typeDistribution: [{type: 'mcq', label: 'Trắc nghiệm', count: 3, points: 3}],
    answerDistribution: {A: 2, B: 1, C: 0, D: 0, totalMcq: 3, maxStreak: 1, imbalanced: false, streakQuestions: []},
    duplicates: [],
    sourceCoverage: {
      totalQuestions: 3,
      citedQuestions: 2,
      uncitedQuestions: 1,
      coveragePercent: 66.7,
      bySource: [{docId: 'd1', label: 'SGK Toán 9.pdf', count: 2}],
    },
    matrixBalance: {
      hasMatrix: true,
      balanced: false,
      levels: [
        {level: 0, label: 'Nhận biết', actualCount: 2, targetCount: 1, deltaCount: 1},
        {level: 1, label: 'Thông hiểu', actualCount: 1, targetCount: 2, deltaCount: -1},
      ],
      rows: [{topic: 'Hàm số', actualCount: 3, targetCount: 3, deltaCount: 0}],
    },
    issues: [
      {
        severity: 'info',
        code: 'missing_source_citation',
        questionId: 'q3',
        questionNumber: 3,
        questionIndex: 2,
        message: 'Câu 3 chưa gắn tài liệu nguồn trích dẫn.',
      },
      {
        severity: 'warning',
        code: 'matrix_level_mismatch',
        message: 'Mức Nhận biết đang dư 1 câu so với ma trận.',
      },
    ],
  };

  const html = renderAnalyticsModalHTML(final02Report, exam);
  assert.ok(html.includes('SGK Toán 9.pdf'), 'Phải đọc src.label từ FINAL02 bySource');
  assert.ok(!html.includes('Nguồn đính kèm'), 'Không được rơi về nhãn dự phòng khi có label');
  assert.ok(html.includes('2/3 câu có trích nguồn (67%)'));
  assert.ok(html.includes('data-analytics-source-coverage'));
  assert.match(html, /data-analytics-source-coverage[\s\S]*data-action="jump-issue-question"[\s\S]*Đến Câu 3 →/);
  assert.ok(html.includes('Lệch so với ma trận'));
  assert.ok(html.includes('<td class="num">2</td><td class="num">1</td><td class="num">+1</td>'));
  assert.ok(html.includes('<td class="num">1</td><td class="num">2</td><td class="num">-1</td>'));
  assert.ok(html.includes('Mức Nhận biết đang dư 1 câu so với ma trận.'));
});

test('FINAL04 Guard: Không còn chuỗi thuật ngữ dev lộ ra UI trong các tệp nguồn sở hữu', async () => {
  const mvpSrc = await fs.promises.readFile(path.join(root, 'assets/ui/mvp.js'), 'utf8');
  const appSrc = await fs.promises.readFile(path.join(root, 'assets/ui/app.js'), 'utf8');
  const refSrc = await fs.promises.readFile(path.join(root, 'assets/ui/reference.js'), 'utf8');
  const sharingSrc = await fs.promises.readFile(path.join(root, 'assets/ui/sharing.js'), 'utf8');

  assert.ok(!mvpSrc.includes('trùng nội dung SHA-256'));
  assert.ok(!mvpSrc.includes('(lỗi ${response.status})'));
  assert.ok(!mvpSrc.includes('Tệp ${format.toUpperCase()} thật'));
  assert.ok(!appSrc.includes('Step-by-step'));
  assert.ok(!appSrc.includes('Đã ghi tệp thật:'));
  assert.ok(!refSrc.includes('Qwen3:8b đã tạo'));
  assert.ok(!sharingSrc.includes('UUID mới'));
  assert.ok(sharingSrc.includes('Đã lưu bản sao riêng về kho đề của thầy cô.'));
});

test('FINAL04 Browser E2E: TipTap v1->v2, Duyệt nhanh Ctrl+Z, Áp dụng đáp án, BE04 Rubric, Preflight Jump, Analytics & Phím tắt', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-final04-'));
  const server = await startWorkspaceServer(dataDir);
  const {base} = server;
  let browser;

  try {
    const examId = '66666666-6666-4666-8666-666666666666';
    const docId = '77777777-7777-4777-8777-777777777777';
    const q1Id = '11111111-1111-4111-8111-111111111101';
    const q2Id = '22222222-2222-4222-8222-222222222202';
    const q3Id = '33333333-3333-4333-8333-333333333303';

    const seedExam = {
      id: examId,
      revision: 1,
      title: 'Kiểm thử FINAL04 · Toán 9',
      subject: 'Toán',
      grade: '9',
      minutes: 45,
      workflowStatus: 'draft',
      instructions: 'Khoanh tròn chữ cái đứng trước câu trả lời đúng.',
      sample: false,
      matrixConfirmed: true,
      matrix: [{topic: 'Phương trình', type: 'mcq', targets: [2, 1, 0, 0]}],
      docs: [{id: docId, name: 'SGK Toán 9.pdf', kind: 'pdf', version: 1, text: 'Nội dung SGK chuẩn', pages: [{number: 1, text: 'Nội dung SGK chuẩn'}]}],
      questions: [
        {
          id: q1Id,
          v: 1,
          type: 'mcq',
          stem: 'Giải phương trình $x - 3 = 0$.',
          options: ['$x = 1$', '$x = 3$', '$x = -3$', '$x = 0$'],
          answer: 1,
          answerKnown: true,
          points: 4,
          topic: 'Phương trình',
          level: 0,
          explanation: '$x = 3$.',
          source: {docId, page: 1, location: 'Trang 1'},
          generated: {provider: 'gemini', model: 'gemini-2.5-flash', modelFamily: 'gemini'},
          independentCheck: {
            provider: 'agy_orchestrator',
            model: 'local_verifier',
            answer: 1,
            verdict: 'matched',
            matched: true,
            uncertain: false,
            solution: 'Thay $x = 3$: $3 - 3 = 0$.',
          },
        },
        {
          id: q2Id,
          v: 1,
          type: 'mcq',
          stem: 'Nghiệm của $2x - 6 = 0$ là:',
          options: ['$x = 2$', '$x = 3$', '$x = 4$', '$x = 6$'],
          answer: 0,
          answerKnown: true,
          points: 3,
          topic: 'Phương trình',
          level: 0,
          explanation: 'Ghi nhầm A.',
          source: {docId, page: 1, location: 'Trang 1'},
          generated: {provider: 'gemini', model: 'gemini-2.5-flash', modelFamily: 'gemini'},
          independentCheck: {
            provider: 'deepseek',
            model: 'deepseek-reasoner',
            modelFamily: 'deepseek',
            answer: 1,
            verdict: 'mismatch',
            matched: false,
            uncertain: false,
            reason: '2x = 6 suy ra x = 3 (phương án B).',
            solution: '$2x = 6 \\Rightarrow x = 3$.',
          },
        },
        {
          id: q3Id,
          v: 1,
          type: 'mcq',
          stem: 'Chứng minh phương trình bậc hai vô nghiệm khi $\\Delta < 0$.',
          options: ['Đúng', 'Sai', 'Không xác định', 'Tùy hệ số'],
          answer: 0,
          answerKnown: true,
          points: 3,
          topic: 'Phương trình',
          level: 1,
          explanation: 'Chưa gắn nguồn.',
          source: null,
        },
      ],
      quote: {versions: []},
      data: [],
      chat: [],
      history: [],
      undo: [],
      redo: [],
      appliedPrefs: [],
    };

    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: examId, exams: [seedExam], prefs: []}}),
    });
    assert.ok(kvPut.ok, `kvPut failed ${kvPut.status}`);

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.waitForSelector('.question');

    // Chế độ Đề (học sinh): tuyệt đối ẩn matrix bar, dual solution, teacher mode bar
    assert.equal(await page.locator('.paper .q-matrix-bar').count(), 0);
    assert.equal(await page.locator('.paper .dual-solution-grid').count(), 0);
    assert.equal(await page.locator('[data-teacher-mode-bar]').count(), 0);

    // Kiểm nhãn Lưu mở lịch sử + tiêu đề trang bất biến
    assert.equal(await page.title(), 'ExaMaker');
    const saveText = (await page.locator('.saved [data-save-status]').textContent()).trim();
    assert.ok(saveText.startsWith('Đã lưu'), `Nhãn lưu phải bắt đầu bằng "Đã lưu": ${saveText}`);
    await page.click('.saved[data-action="history"]');
    await page.waitForSelector('#dialog[open]');
    assert.ok((await page.locator('#dialog-title').textContent()).includes('Lịch sử'));
    await page.click('#dialog [data-action="close"]');
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // Chuyển sang chế độ Đáp án
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.waitForSelector('[data-teacher-mode-bar]');
    await page.waitForSelector('.dual-solution-grid');

    // Bảo toàn 3 nút trong .q-more-actions-menu và kiểm BE04 rubric nằm ở .q-matrix-bar
    const q1MoreActions = await page.locator(`[data-q="${q1Id}"] .q-more-actions-menu button`).evaluateAll(
      (els) => els.map((el) => el.dataset.action),
    );
    assert.deepEqual(q1MoreActions, ['q-equivalent', 'q-change-level', 'q-generate-solution', 'q-guided-solution']);

    // Test không lộ chuỗi thô trên Q1 & có authorFamily bên cột trái
    const q1DualText = await page.locator(`[data-q="${q1Id}"] [data-dual-solution-grid]`).textContent();
    assert.ok(!q1DualText.includes('agy_orchestrator'));
    assert.ok(!q1DualText.includes('local_verifier'));
    assert.ok(q1DualText.includes('Trợ lý AGY'));
    assert.ok(q1DualText.includes('Họ: gemini'));

    // Test gõ phím liên tục vào thân Câu 1: Câu v1 -> Câu v2 (KHÔNG nhảy v23)
    const stemEditor = page.locator(`[data-q="${q1Id}"] .stem-editor .ProseMirror, [data-q="${q1Id}"] .stem-editor [contenteditable="true"]`).first();
    if ((await stemEditor.count()) > 0) {
      await stemEditor.click();
      await page.keyboard.type(' (da kiem)');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.type('x');
      await page.waitForTimeout(800);
    } else {
      const stemArea = page.locator(`[data-q="${q1Id}"] textarea.stem`).first();
      await stemArea.click();
      await page.keyboard.type(' (da kiem)');
      await page.waitForTimeout(600);
    }
    const q1KeyText = (await page.locator(`[data-q="${q1Id}"] .answer-area .key`).textContent()).trim();
    assert.equal(q1KeyText, 'Câu v2', `Sau khi gõ liên tục, phiên bản câu phải là Câu v2 thay vì ${q1KeyText}`);

    // Hoàn tác để khôi phục Q1 về trạng thái sạch ban đầu
    await page.click('[data-action="undo"]');
    await page.waitForFunction((id) => document.querySelector(`[data-q="${id}"] .answer-area .key`)?.textContent?.trim() === 'Câu v1', q1Id);

    // Duyệt nhanh các câu đạt chuẩn: chỉ Q1 được duyệt, Q2 (mismatch) và Q3 (thiếu nguồn) giữ nguyên chưa duyệt
    await page.click('[data-action="approve-ready-questions"]');
    await page.waitForFunction(
      (id) => document.querySelector(`[data-q="${id}"] .q-approve-btn`)?.classList.contains('is-approved'),
      q1Id,
    );
    assert.equal(
      await page.locator(`[data-q="${q2Id}"] .q-approve-btn`).evaluate((el) => el.classList.contains('is-approved')),
      false,
    );
    assert.equal(
      await page.locator(`[data-q="${q3Id}"] .q-approve-btn`).evaluate((el) => el.classList.contains('is-approved')),
      false,
    );

    // Ctrl+Z / Hoàn tác bỏ duyệt hàng loạt Q1
    await page.click('[data-action="undo"]');
    await page.waitForFunction(
      (id) => !document.querySelector(`[data-q="${id}"] .q-approve-btn`)?.classList.contains('is-approved'),
      q1Id,
    );

    // Dùng đáp án đối chiếu trên Q2 (UUID giữ nguyên, chuyển B=1, thành Khớp đáp án)
    await page.click(`[data-q="${q2Id}"] [data-action="q-apply-independent"]`);
    await page.waitForFunction(
      (id) => {
        const grid = document.querySelector(`[data-q="${id}"] [data-dual-solution-grid]`);
        return grid?.dataset.verdict === 'matched';
      },
      q2Id,
    );
    assert.equal(await page.locator(`[data-q="${q2Id}"]`).count(), 1, 'Phải giữ nguyên UUID của Câu 2');
    assert.equal(await page.locator(`[data-q="${q2Id}"] select[data-q-field="answer"]`).inputValue(), '1');

    // Kiểm BE04 Rubric nhận thức trên Câu 3 (hover/chọn câu để mở thanh .q-matrix-bar)
    await page.locator(`[data-q="${q3Id}"]`).hover();
    await page.waitForSelector(`[data-q="${q3Id}"] [data-action="q-cognitive-rubric"]`, {state: 'visible'});
    await page.click(`[data-q="${q3Id}"] [data-action="q-cognitive-rubric"]`);
    await page.waitForFunction(() => document.querySelector('#dialog[open] .cognitive-rubric-card') !== null);
    const rubricHtml = await page.locator('#dialog .cognitive-rubric-card').textContent();
    assert.ok(rubricHtml.includes('Khai báo:') && rubricHtml.includes('Gợi ý:'));
    assert.ok(rubricHtml.includes('Yêu cầu cần đạt (YCCĐ):'), `Phải hiển thị YCCĐ từ BE04 rubricReference: ${rubricHtml}`);
    await page.click('#dialog [data-action="close"]');
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // Kiểm menu Chỉnh sửa -> Phím tắt bàn soạn
    await page.click('[data-action="menu"][data-menu="edit"]');
    await page.waitForSelector('.floating-panel.document-menu [data-action="shortcuts-help"]');
    await page.click('.floating-panel.document-menu [data-action="shortcuts-help"]');
    await page.waitForSelector('#dialog[open] .shortcuts-grid');
    assert.ok((await page.locator('#dialog-title').textContent()).includes('Phím tắt'));
    await page.click('#dialog [data-action="close"]');
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // Kiểm Analytics modal có Độ phủ nguồn & Cân đối ma trận + nút nhảy Câu 3
    await page.click('.menubar [data-menu="tools"]');
    await page.waitForSelector('.document-menu [data-action="exam-analytics"]', {state: 'visible'});
    await page.click('.document-menu [data-action="exam-analytics"]');
    await page.waitForSelector('#dialog[open] [data-analytics-source-coverage]');
    await page.waitForSelector('#dialog[open] [data-analytics-matrix-balance]');
    const analyticsJump = page.locator('#dialog [data-analytics-source-coverage] [data-action="jump-issue-question"]').first();
    assert.ok((await analyticsJump.count()) >= 1);
    await analyticsJump.click();
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // Khung kiểm tra đã bỏ khỏi UI xuất; dữ liệu kiểm tra vẫn có cho luồng xuất.
    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await page.waitForFunction(() => document.querySelector('#export-preflight-panel')?.dataset.preflightLoaded === 'true');
    assert.equal(await page.locator('#export-preflight-panel').isVisible(), false);
    assert.equal(await page.locator('#export-preflight-panel [data-action="preflight-jump-question"]').count(), 0);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    assert.deepEqual(pageErrors, [], `Không được có pageerror JS: ${pageErrors.join(' | ')}`);
  } finally {
    try { await browser?.close(); } finally { await server.stop(); }
    await rm(dataDir, {recursive: true, force: true}).catch(() => {});
  }
});
