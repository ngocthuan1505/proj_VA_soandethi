import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import {chromium} from 'playwright-core';

import {approveQuestion} from '../core.js';
import {auditExportOutputByRole, redactExamForStudent} from '../mvp.js';
import {chromePath} from '../runtime.mjs';
import {
  auditOmrOutputByRole,
  computeClientAnalyticsSummary,
  deleteSelectedFromBank,
  insertSelectedFromBank,
  jumpToIssueQuestion,
  renderAnalyticsModalHTML,
  renderQuestionBankItemsHTML,
  resolveAnalyticsIssueTarget,
  resolveSelectedBankIds,
  saveSelectedQuestionsToBank,
} from '../vip-tools.js';

const ROOT = process.cwd();
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');

async function freePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function stopProcess(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  if (process.platform === 'win32' && proc.pid) {
    try {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore', timeout: 5000});
    } catch {
      // fallback below
    }
    await new Promise((resolve) => setImmediate(resolve));
    if (proc.exitCode !== null || proc.signalCode !== null) return;
  }
  try {
    proc.kill();
  } catch {
    return;
  }
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32' && proc.pid) {
          spawnSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore', timeout: 5000});
        } else {
          proc.kill('SIGKILL');
        }
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function closeBrowserCleanly(browser) {
  if (!browser) return;
  const browserProc = typeof browser.process === 'function' ? browser.process() : null;
  let timer;
  try {
    await Promise.race([
      browser.close().catch(() => {}),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 3000);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  await stopProcess(browserProc);
}

async function startFastApiBackend(port, dataDir, signal) {
  const proc = spawn(
    PYTHON_EXE,
    ['-m', 'uvicorn', 'mach_backend.local_workspace:app', '--app-dir', path.join(ROOT, 'backend', 'src'), '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        MACH_DATA_DIR: dataDir,
        PYTHONPATH: [path.join(ROOT, 'backend', 'src'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
        NO_PROXY: '127.0.0.1,localhost',
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let logs = '';
  proc.stdout?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  proc.stderr?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 45000;
  try {
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new Error('Test aborted while starting FastAPI');
      if (proc.exitCode !== null) throw new Error(`Uvicorn thoát sớm (${proc.exitCode}):\n${logs}`);
      try {
        const res = await fetch(`${base}/api/status`);
        if (res.ok) return {proc, base};
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Timeout chờ FastAPI trên ${base}:\n${logs}`);
  } catch (err) {
    await stopProcess(proc);
    throw err;
  }
}

function makeRichSampleExam() {
  const exam = {
    id: 'exam-t6-audit',
    title: 'Đề kiểm tra Ngữ văn & Khoa học T6',
    school: 'TRƯỜNG THCS KIỂM THỬ T6',
    department: 'TỔ KHOA HỌC',
    subject: 'Toán',
    grade: '9',
    minutes: 45,
    workflowStatus: 'draft',
    instructions: 'Đọc kỹ đề bài trước khi làm.',
    sample: false,
    revision: 1,
    updated: Date.now(),
    docs: [],
    data: [],
    matrix: [{topic: 'Hàm số & Hình học', targets: [4, 2, 1, 0]}],
    matrixConfirmed: true,
    quote: {text: '', chosen: null, versions: []},
    appliedPrefs: [],
    chat: [{role: 'assistant', text: 'UNIQUE_CHAT_LEAK_TOKEN_987654'}],
    history: [],
    undo: [],
    redo: [],
    questions: [
      {
        id: 'qt6-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 1,
        stem: 'Giá trị của biểu thức $2^3 + 1$ là bao nhiêu?',
        options: ['9', '7', '8', '10'],
        answer: 0,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q1_NINE_PLUS_ONE',
      },
      {
        id: 'qt6-2',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 1,
        stem: 'Hàm số $y = 2x + 3$ cắt trục tung tại điểm nào?',
        options: ['$(0;3)$', '$(3;0)$', '$(0;-3)$', '$(2;0)$'],
        answer: 0,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q2_INTERCEPT_ZERO_THREE',
      },
      {
        id: 'qt6-3',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 1,
        points: 1,
        stem: 'Phương trình $x - 5 = 0$ có nghiệm duy nhất nào?',
        options: ['5', '-5', '0', '1'],
        answer: 0,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q3_ROOT_FIVE',
      },
      {
        id: 'qt6-4',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 1,
        points: 1,
        stem: 'Nghiệm của bất phương trình $x > 2$ là giá trị nào dưới đây?',
        options: ['3', '1', '0', '-2'],
        answer: 0,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q4_GT_TWO',
      },
      {
        id: 'qt6-5',
        v: 1,
        type: 'truefalse',
        topic: 'Hình học',
        level: 1,
        points: 1,
        stem: 'Xét các khẳng định về tam giác vuông cân:',
        options: [
          'Hai góc nhọn bằng $45^\\circ$',
          'Hai cạnh góc vuông bằng nhau',
          'Có hai góc tù',
          'Đường cao ứng với cạnh huyền dài gấp đôi cạnh huyền',
        ],
        truthValues: [true, true, false, false],
        answer: null,
        answerKnown: true,
        explanation: '',
      },
      {
        id: 'qt6-6',
        v: 1,
        type: 'short',
        topic: 'Hình học',
        level: 2,
        points: 1,
        stem: 'Tính diện tích hình chữ nhật có chiều dài 8 cm và chiều rộng 5 cm.',
        options: [],
        answer: null,
        answerText: 'UNIQUE_SHORT_ANS_FORTY_CM2',
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q6_RECT_AREA',
      },
      {
        id: 'qt6-7',
        v: 1,
        type: 'mcq',
        topic: 'Đại số',
        level: 0,
        points: 1,
        stem: 'Câu hỏi kiểm tra trùng lặp về nghiệm phương trình bậc nhất một ẩn x cộng hai bằng năm',
        options: ['x = 3', 'x = 2', 'x = 5', 'x = 7'],
        answer: 1,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q7_LINEAR_DUP',
      },
      {
        id: 'qt6-8',
        v: 1,
        type: 'mcq',
        topic: 'Đại số',
        level: 0,
        points: 1,
        stem: 'Câu hỏi kiểm tra trùng lặp về nghiệm phương trình bậc nhất một ẩn x cộng hai bằng năm',
        options: ['x = 3', 'x = 2', 'x = 4', 'x = 6'],
        answer: 2,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q8_LINEAR_DUP',
      },
      {
        id: 'qt6-9',
        v: 1,
        type: 'mcq',
        topic: 'Thiếu đáp án',
        level: 0,
        points: 1,
        stem: 'Câu hỏi cố tình chưa chốt đáp án để kiểm tra mở đúng câu từ Phân tích.',
        options: ['Lựa chọn 1', 'Lựa chọn 2', 'Lựa chọn 3', 'Lựa chọn 4'],
        answer: null,
        answerKnown: false,
        explanation: 'UNIQUE_EXP_Q9_MISSING_ANS',
      },
      {
        id: 'qt6-10',
        v: 1,
        type: 'essay',
        topic: 'Tự luận',
        level: 2,
        points: 1,
        stem: 'Giải phương trình bậc hai $x^2 - 7x + 12 = 0$ và nêu kết luận.',
        options: [],
        answer: null,
        answerKnown: true,
        explanation: 'UNIQUE_EXP_Q10_QUADRATIC',
        rubric: [
          {text: 'UNIQUE_RUBRIC_DELTA_STEP_ONE', points: 0.5},
          {text: 'UNIQUE_RUBRIC_ROOTS_STEP_TWO', points: 0.5},
        ],
      },
    ],
  };
  exam.questions.forEach((q, idx) => {
    if (idx !== 8) approveQuestion(q, 1700000000000 + idx);
  });
  return exam;
}

test('t6 · Ngân hàng câu hỏi: lọc ID chọn và thao tác lô chỉ tác động đúng các ID đã chọn', async () => {
  const sampleItems = [
    {
      id: 'qb-sel-1',
      subject: 'Toán',
      grade: '9',
      topic: 'Đại số',
      qtype: 'mcq',
      level: 0,
      points: 1,
      question: {id: 'orig-1', type: 'mcq', stem: 'Câu ngân hàng 1', options: ['A', 'B', 'C', 'D'], answer: 0},
    },
    {
      id: 'qb-sel-2',
      subject: 'Toán',
      grade: '9',
      topic: 'Đại số',
      qtype: 'mcq',
      level: 1,
      points: 1,
      question: {id: 'orig-2', type: 'mcq', stem: 'Câu ngân hàng 2 (không chọn)', options: ['A', 'B', 'C', 'D'], answer: 1},
    },
    {
      id: 'qb-sel-3',
      subject: 'Toán',
      grade: '9',
      topic: 'Hình học',
      qtype: 'short',
      level: 2,
      points: 1,
      question: {id: 'orig-3', type: 'short', stem: 'Câu ngân hàng 3', answerText: '42'},
    },
  ];

  assert.deepEqual(resolveSelectedBankIds(['qb-sel-1', '', 'qb-sel-1', 'qb-sel-3']), ['qb-sel-1', 'qb-sel-3']);
  assert.deepEqual(resolveSelectedBankIds(['qb-sel-1', 'qb-ghost'], sampleItems), ['qb-sel-1']);

  const html = renderQuestionBankItemsHTML(sampleItems, ['qb-sel-1', 'qb-sel-3']);
  assert.match(html, /class="qbank-card is-selected" data-bank-id="qb-sel-1"/);
  assert.match(html, /data-bank-select="qb-sel-1"[^>]*checked>/);
  assert.doesNotMatch(html, /data-bank-select="qb-sel-2"[^>]*checked>/);
  assert.match(html, /data-bank-select="qb-sel-3"[^>]*checked>/);

  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null});
    const cloneMatch = String(url).match(/\/api\/question-bank\/([^/]+)\/clone$/);
    if (cloneMatch && opts.method === 'POST') {
      const found = sampleItems.find((it) => it.id === decodeURIComponent(cloneMatch[1]));
      return new Response(JSON.stringify({question: found.question}), {status: 200});
    }
    if (String(url) === '/api/question-bank' && opts.method === 'POST') {
      return new Response(JSON.stringify({item: {id: 'saved-' + calls.length}}), {status: 200});
    }
    if (String(url).startsWith('/api/question-bank/') && opts.method === 'DELETE') {
      return new Response(JSON.stringify({ok: true}), {status: 200});
    }
    return new Response(JSON.stringify({ok: true}), {status: 200});
  };

  try {
    const exam = {
      id: 'ex-bank-batch',
      subject: 'Toán',
      grade: '9',
      docs: [],
      questions: [
        {id: 'eq-1', type: 'mcq', stem: 'Câu đề 1', options: ['A', 'B', 'C', 'D'], answer: 0, points: 1},
        {id: 'eq-2', type: 'mcq', stem: 'Câu đề 2 (không lưu)', options: ['A', 'B', 'C', 'D'], answer: 1, points: 1},
        {id: 'eq-3', type: 'short', stem: 'Câu đề 3', answerText: '9', points: 1},
      ],
    };
    const changeTitles = [];
    const toasts = [];
    let selectedId = null;
    const mockCtx = {
      exam: () => exam,
      workspaceHeaders: () => ({'X-Workspace-Id': 'ws-test'}),
      toast: (msg) => toasts.push(msg),
      setSelected: (id) => {
        selectedId = id;
      },
      change: (title, fn) => {
        changeTitles.push(title);
        fn(exam);
      },
    };

    const savedTotal = await saveSelectedQuestionsToBank(mockCtx, ['eq-1', 'eq-3', 'eq-not-in-exam']);
    assert.equal(savedTotal, 2);
    const savedStems = calls.filter((c) => c.url === '/api/question-bank' && c.method === 'POST').map((c) => c.body.question.id);
    assert.deepEqual(savedStems, ['eq-1', 'eq-3']);
    assert.ok(!savedStems.includes('eq-2'));

    calls.length = 0;
    const inserted = await insertSelectedFromBank(mockCtx, ['qb-sel-1', 'qb-sel-3']);
    assert.equal(inserted.length, 2);
    assert.equal(changeTitles.length, 1, 'Chèn theo lô phải gộp thành 1 bước Ctrl+Z duy nhất');
    assert.equal(selectedId, inserted[0].id);
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      ['POST /api/question-bank/qb-sel-1/clone', 'POST /api/question-bank/qb-sel-3/clone'],
    );
    assert.ok(exam.questions.some((q) => q.stem === 'Câu ngân hàng 1'));
    assert.ok(exam.questions.some((q) => q.stem === 'Câu ngân hàng 3'));
    assert.ok(!exam.questions.some((q) => q.stem.includes('không chọn')));

    calls.length = 0;
    const deleted = await deleteSelectedFromBank(mockCtx, ['qb-sel-3', 'qb-sel-1']);
    assert.deepEqual(deleted, ['qb-sel-3', 'qb-sel-1']);
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      ['DELETE /api/question-bank/qb-sel-3', 'DELETE /api/question-bank/qb-sel-1'],
    );
    assert.ok(toasts.length >= 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('t6 · Phân tích đề: phân giải đúng câu đích (kể cả answer_imbalance và cặp trùng lặp) và chuyển view/focus chuẩn', async () => {
  const exam = makeRichSampleExam();
  const clientReport = computeClientAnalyticsSummary(exam);
  assert.equal(resolveAnalyticsIssueTarget({code: 'empty_stem', questionIndex: ''}, exam, clientReport), null);
  assert.equal(resolveAnalyticsIssueTarget({code: 'missing_answer', questionId: 'qt6-9'}, exam, clientReport)?.questionIndex, 8);
  assert.equal(
    resolveAnalyticsIssueTarget({code: 'answer_imbalance'}, exam, {
      ...clientReport,
      answerDistribution: {streakQuestions: [2, 3, 4]},
    })?.questionId,
    'qt6-3',
  );

  const dupHtml = renderAnalyticsModalHTML(clientReport, exam);
  assert.match(dupHtml, /data-q-id="qt6-7"/);
  assert.match(dupHtml, /data-q-id="qt6-8"/);
  assert.match(dupHtml, /data-q-id="qt6-1"[^>]*data-issue-code="answer_imbalance"/);

  const origDoc = globalThis.document;
  let currentView = 'home';
  let teacherMode = false;
  let selectedId = null;
  let dialogOpen = true;
  let focusCalls = [];
  const outlineItems = [
    {dataset: {id: 'qt6-1'}, classes: new Set(), classList: {toggle: (cls, force) => (force ? outlineItems[0].classes.add(cls) : outlineItems[0].classes.delete(cls))}},
    {dataset: {id: 'qt6-9'}, classes: new Set(), classList: {toggle: (cls, force) => (force ? outlineItems[1].classes.add(cls) : outlineItems[1].classes.delete(cls))}},
  ];
  const answerFocusTarget = {focus: (opts) => focusCalls.push({target: 'answer', opts})};
  const cardEl = {
    classList: {add: () => {}, remove: () => {}},
    scrollIntoView: () => {},
    hasAttribute: () => true,
    setAttribute: () => {},
    querySelector: (sel) => (sel.includes('.answer-area') ? answerFocusTarget : null),
  };
  const dialogListeners = new Map();
  const fakeDialog = {
    open: true,
    addEventListener: (ev, fn) => dialogListeners.set(ev, fn),
    close: () => {
      dialogOpen = false;
      fakeDialog.open = false;
      const fn = dialogListeners.get('close');
      if (fn) fn();
    },
  };
  globalThis.document = {
    dispatchEvent: () => {},
    querySelectorAll: (sel) => (sel === '.outline-item' ? outlineItems : []),
    getElementById: (id) => (id === 'q-qt6-9' ? cardEl : null),
    querySelector: (sel) => (sel === '#dialog' ? fakeDialog : null),
  };
  try {
    const ok = await jumpToIssueQuestion(
      {
        exam: () => exam,
        getViewMode: () => currentView,
        setViewMode: (m) => {
          currentView = m;
        },
        isTeacher: () => teacherMode,
        act: async (action) => {
          if (action === 'view-teacher') teacherMode = true;
        },
        setSelected: (id) => {
          selectedId = id;
        },
        toast: () => {},
      },
      {dataset: {qId: 'qt6-9', qIndex: '', issueCode: 'missing_answer'}},
    );
    assert.equal(ok, true);
    assert.equal(currentView, 'workspace');
    assert.equal(teacherMode, true, 'Cảnh báo thiếu đáp án phải tự bật chế độ Giáo viên để sửa ngay');
    assert.equal(selectedId, 'qt6-9');
    assert.equal(dialogOpen, false);
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(outlineItems[1].classes.has('active'));
    assert.equal(focusCalls.length, 1);
    assert.equal(focusCalls[0].target, 'answer');
  } finally {
    globalThis.document = origDoc;
  }
});

test('t6 · Phân tích chỉ dùng chỉ mục nếu kết quả thiếu ID câu hỏi', async () => {
  const exam = {questions: [{id: 'B'}]};
  const selected = [];
  const messages = [];
  const ctx = {exam: () => exam, setSelected: id => selected.push(id), toast: msg => messages.push(msg)};
  assert.equal(await jumpToIssueQuestion(ctx, {dataset: {qId: 'A', qIndex: '0'}}), false);
  assert.deepEqual(selected, []);
  assert.match(messages[0], /Không tìm thấy câu hỏi/);
  assert.equal(resolveAnalyticsIssueTarget({questionId: 'A', questionIndex: 0}, exam), null);
  assert.equal(await jumpToIssueQuestion(ctx, {dataset: {qIndex: '0'}}), true);
  assert.deepEqual(selected, ['B']);
});

test('t6 · Kiểm tra đầu ra theo vai trò: redactExamForStudent, auditExportOutputByRole và auditOmrOutputByRole', () => {
  const exam = makeRichSampleExam();
  const redacted = redactExamForStudent(exam);
  assert.equal(redacted.chat, undefined);
  for (const q of redacted.questions) {
    assert.equal(q.answer, null);
    assert.equal(q.answerKnown, false);
    assert.equal(q.answerText, undefined);
    assert.equal(q.truthValues, undefined);
    assert.equal(q.explanation, undefined);
    assert.equal(q.rubric, undefined);
  }
  assert.equal(exam.questions[0].answer, 0, 'Không làm biến đổi đề gốc');

  const cleanStudentHtml = `<!doctype html><html><body><h1>ĐỀ KIỂM TRA</h1><p>BẢN HỌC SINH · KHÔNG KÈM ĐÁP ÁN &amp; BAREM</p><section><p>Giá trị của biểu thức 2^3 + 1?</p><ol type="A"><li>9</li><li>7</li></ol></section></body></html>`;
  const cleanCheck = auditExportOutputByRole(cleanStudentHtml, exam, {role: 'student', kind: 'exam'});
  assert.equal(cleanCheck.ok, true, cleanCheck.violations.join('; '));

  const leakedExplanationHtml = cleanStudentHtml.replace('</body>', '<p>Giải thích: UNIQUE_EXP_Q1_NINE_PLUS_ONE</p></body>');
  assert.equal(auditExportOutputByRole(leakedExplanationHtml, exam, {role: 'student', kind: 'exam'}).ok, false);

  const leakedAnswerLabelHtml = cleanStudentHtml.replace('</body>', '<p><b>Đáp án A.</b></p></body>');
  assert.equal(auditExportOutputByRole(leakedAnswerLabelHtml, exam, {role: 'student', kind: 'exam'}).ok, false);

  const leakedRubricHtml = cleanStudentHtml.replace('</body>', '<ul><li>UNIQUE_RUBRIC_DELTA_STEP_ONE</li></ul></body>');
  assert.equal(auditExportOutputByRole(leakedRubricHtml, exam, {role: 'student', kind: 'exam'}).ok, false);

  assert.equal(auditExportOutputByRole('<html></html>', exam, {role: 'student', kind: 'answer-key-rubric'}).ok, false);

  const cleanOmrStudent = `<html><body><div class="bubble-grid"><span class="bubble">A</span></div><td class="write-cell"></td></body></html>`;
  assert.equal(auditOmrOutputByRole(cleanOmrStudent, {teacher: false}).ok, true);

  const leakedOmrFilled = `<html><body><span class="bubble is-filled" data-filled="true">A</span></body></html>`;
  assert.equal(auditOmrOutputByRole(leakedOmrFilled, {teacher: false}).ok, false);

  const leakedOmrWriteCell = `<html><body><td class="write-cell">4</td></body></html>`;
  assert.equal(auditOmrOutputByRole(leakedOmrWriteCell, {teacher: false}).ok, false);

  const teacherOmr = `<html><body><span class="teacher-badge">Bản đáp án giáo viên · Đã tô sẵn đáp án đúng</span><span class="bubble is-filled" data-filled="true">A</span></body></html>`;
  assert.equal(auditOmrOutputByRole(teacherOmr, {teacher: true}).ok, true);
});

test('t6 · Chrome E2E với FastAPI thật: chọn nhiều câu ngân hàng, nhảy đúng câu từ phân tích và xác nhận đầu ra học sinh 0 đáp án/lời giải', async (t) => {
  if (!fs.existsSync(PYTHON_EXE)) {
    t.skip('Thiếu backend/.venv/Scripts/python.exe');
    return;
  }
  let dataDir = null;
  let proc = null;
  let browser = null;
  let page = null;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try {
      await stopProcess(proc);
    } catch {}
    try {
      await Promise.race([
        page?.close().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2000).unref?.()),
      ]);
    } catch {}
    try {
      await closeBrowserCleanly(browser);
    } catch {}
    if (dataDir) {
      try {
        fs.rmSync(dataDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
      } catch {}
    }
  };
  t.after(cleanup);
  t.signal?.addEventListener?.('abort', () => {
    void cleanup();
  }, {once: true});

  try {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't6-e2e-'));
    const backendPort = await freePort();
    const started = await startFastApiBackend(backendPort, dataDir, t.signal);
    proc = started.proc;
    const base = started.base;
    const exam = makeRichSampleExam();
    const seedState = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: []}}),
    });
    assert.equal(seedState.status, 200);

    const bankItemsSeed = [
      {
        subject: 'Toán',
        grade: '9',
        topic: 'Ngân hàng E2E',
        points: 1,
        tags: ['E2E', 'Batch-1'],
        question: {id: 'bk-e2e-1', type: 'mcq', stem: 'BANK_BATCH_STEM_ONE', options: ['1', '2', '3', '4'], answer: 0, points: 1},
      },
      {
        subject: 'Toán',
        grade: '9',
        topic: 'Ngân hàng E2E',
        points: 1,
        tags: ['E2E', 'Batch-2'],
        question: {id: 'bk-e2e-2', type: 'mcq', stem: 'BANK_BATCH_STEM_TWO_UNSELECTED', options: ['5', '6', '7', '8'], answer: 1, points: 1},
      },
      {
        subject: 'Toán',
        grade: '9',
        topic: 'Ngân hàng E2E',
        points: 1,
        tags: ['E2E', 'Batch-3'],
        question: {id: 'bk-e2e-3', type: 'short', stem: 'BANK_BATCH_STEM_THREE', options: [], answerText: '42', points: 1},
      },
    ];
    const bankIds = [];
    for (const payload of bankItemsSeed) {
      const res = await fetch(`${base}/api/question-bank`, {
        method: 'POST',
        headers: {Origin: base, 'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      assert.ok(res.ok, `POST /api/question-bank failed with ${res.status}`);
      const data = await res.json();
      bankIds.push(data.item.id);
    }

    browser = await chromium.launch({
      headless: true,
      executablePath: chromePath(),
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check'],
    });
    const pageErrors = [];
    const failedAssets = [];
    page = await browser.newPage({viewport: {width: 1280, height: 800}});
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      const url = new URL(res.url());
      if (url.pathname.endsWith('.js') && res.status() >= 400) failedAssets.push(`${res.status()} ${url.pathname}`);
    });

    await page.goto(base, {waitUntil: 'networkidle'});
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 15000});

    // 1. Phân tích đề -> nhảy chính xác từng câu (câu trùng qt6-7 và câu thiếu đáp án qt6-9)
    await page.locator('.design-rail .teaching-nav summary').click();
    await page.locator('.design-rail .teaching-nav-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});

    const dupJump7 = page.locator(`#dialog .analytics-dup-list [data-action="jump-issue-question"][data-q-id="qt6-7"]`).first();
    const dupJump8 = page.locator(`#dialog .analytics-dup-list [data-action="jump-issue-question"][data-q-id="qt6-8"]`).first();
    assert.equal(await dupJump7.count(), 1, 'Phải có nút mở câu thứ nhất của cặp trùng');
    assert.equal(await dupJump8.count(), 1, 'Phải có nút mở câu thứ hai của cặp trùng');

    await dupJump7.click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.waitForTimeout(80);
    const jump7State = await page.evaluate(() => ({
      outlineActive: document.querySelector('.outline-item[data-id="qt6-7"]')?.classList.contains('active'),
      focusInsideCard: Boolean(document.getElementById('q-qt6-7')?.contains(document.activeElement)),
    }));
    assert.equal(jump7State.outlineActive, true);
    assert.equal(jump7State.focusInsideCard, true, 'Sau khi đóng modal phân tích, focus phải giữ trên câu 7');

    // Chuyển sang Chế độ Học sinh để kiểm tra cảnh báo thiếu đáp án tự mở lại view-teacher và focus ô đáp án câu 9
    await page.locator('.editing-bar [data-action="view-student"], [data-action="view-student"]').first().click();
    await page.locator('.design-rail .teaching-nav summary').click();
    await page.locator('.design-rail .teaching-nav-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});
    await page.locator(`#dialog .analytics-issue-list [data-action="jump-issue-question"][data-q-id="qt6-9"]`).first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.waitForTimeout(80);
    const jump9State = await page.evaluate(() => ({
      outlineActive: document.querySelector('.outline-item[data-id="qt6-9"]')?.classList.contains('active'),
      answerVisible: Boolean(document.querySelector('#q-qt6-9 .answer-area')),
      focusInsideCard: Boolean(document.getElementById('q-qt6-9')?.contains(document.activeElement)),
    }));
    assert.equal(jump9State.outlineActive, true);
    assert.equal(jump9State.answerVisible, true, 'Mở câu thiếu đáp án phải tự bật vùng nhập đáp án giáo viên');
    assert.equal(jump9State.focusInsideCard, true);

    // 2. Ngân hàng câu hỏi: chọn lô 2/3 câu -> chèn đúng 2 câu; chọn lô 1 câu -> xóa đúng 1 câu
    const cloneRequests = [];
    const deleteRequests = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && /\/api\/question-bank\/[^/]+\/clone$/.test(req.url())) {
        cloneRequests.push(req.url());
      } else if (req.method() === 'DELETE' && /\/api\/question-bank\/[^/]+$/.test(req.url())) {
        deleteRequests.push(req.url());
      }
    });

    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="question-bank"]').click();
    await page.locator(`#qbank-list .qbank-select[data-bank-select="${bankIds[0]}"]`).waitFor({state: 'visible'});
    await page.locator(`#qbank-list .qbank-select[data-bank-select="${bankIds[0]}"]`).check();
    await page.locator(`#qbank-list .qbank-select[data-bank-select="${bankIds[2]}"]`).check();
    assert.equal(await page.locator('#qbank-selected-count').innerText(), 'Đã chọn 2 câu');
    assert.equal(await page.locator('#qbank-batch-insert').innerText(), '＋ Chèn đã chọn (2)');

    await page.locator('#qbank-batch-insert').click();
    await page.waitForFunction(() => document.querySelectorAll('#questions-list .question, .question[data-q]').length >= 12, {timeout: 10000});
    assert.equal(cloneRequests.length, 2);
    assert.ok(cloneRequests.some((u) => u.includes(bankIds[0])));
    assert.ok(cloneRequests.some((u) => u.includes(bankIds[2])));
    assert.ok(!cloneRequests.some((u) => u.includes(bankIds[1])), 'Không được gọi clone cho câu không được chọn');

    const examTextAfterBatchInsert = await page.locator('.paper').innerText();
    assert.ok(examTextAfterBatchInsert.includes('BANK_BATCH_STEM_ONE'));
    assert.ok(examTextAfterBatchInsert.includes('BANK_BATCH_STEM_THREE'));
    assert.ok(!examTextAfterBatchInsert.includes('BANK_BATCH_STEM_TWO_UNSELECTED'));

    // Kiểm tra Undo 1 lần hoàn tác trọn lô vừa chèn
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('.question[data-q]').length === 10, {timeout: 10000});

    // Mở lại từ Trang chủ -> xóa lô chỉ đúng bankIds[1] và giữ nguyên không thoát Trang chủ
    await page.locator('.design-rail [data-action="design-home"]').first().click();
    await page.locator('.home-shell').waitFor({state: 'visible', timeout: 5000});
    await page.locator('.design-rail .exam-nav > summary').click();
    await page.locator('.exam-nav[open] [data-action="question-bank"]').click();
    await page.locator(`#qbank-list .qbank-select[data-bank-select="${bankIds[1]}"]`).waitFor({state: 'visible'});
    await page.locator(`#qbank-list .qbank-select[data-bank-select="${bankIds[1]}"]`).check();
    await page.locator('#qbank-batch-delete').click();
    await page.waitForFunction((id) => !document.querySelector(`.qbank-card[data-bank-id="${id}"]`), bankIds[1], {timeout: 10000});
    assert.equal(deleteRequests.length, 1);
    assert.ok(deleteRequests[0].includes(bankIds[1]));
    assert.equal(await page.locator(`.qbank-card[data-bank-id="${bankIds[0]}"]`).count(), 1);
    assert.equal(await page.locator(`.qbank-card[data-bank-id="${bankIds[2]}"]`).count(), 1);
    assert.equal(await page.locator('.home-shell').count(), 1);

    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('.design-rail [data-action="design-workspace"]').first().click();
    await page.locator('.paper').waitFor({state: 'visible', timeout: 5000});

    // 3. Kiểm tra đầu ra theo vai trò nhận đề: Học sinh HTML (0 đáp án/lời giải), Giáo viên HTML, OMR, ZIP mã đề
    await page.locator('.header-actions [data-action="export"]').click();
    await page.locator('#dialog[open] #export-variants').waitFor({state: 'visible'});
    await page.locator('#export-variants summary').click();
    await page.locator('#export-variants [data-action="variant-select-all"]').click();
    assert.equal(await page.locator('#export-variants input[data-kind]:checked').count(), 10);
    await page.locator('#export-variants [data-action="variant-clear-all"]').click();
    assert.equal(await page.locator('#export-variants input[data-kind]:checked').count(), 0);

    // 3a. Xuất Bản học sinh HTML (xác nhận bản nháp nếu được hỏi)
    const triggerExportWithDraftConfirm = async (selector) => {
      const action = page.locator(selector);
      const disclosure = action.locator('xpath=ancestor::details[contains(@class, "export-extra-formats")]');
      if (await disclosure.count() && await disclosure.getAttribute('open') === null) {
        await disclosure.locator('summary').click();
      }
      await action.click();
      await page.waitForFunction(
        () =>
          Boolean(
            document.querySelector('#dialog a.saved-export-link') ||
              document.querySelector('#dialog [data-action="export-file"][data-confirmed="true"]') ||
              document.querySelector('#dialog .alert[role="alert"]'),
          ),
        {timeout: 65000},
      );
      const confirmBtn = page.locator('#dialog [data-action="export-file"][data-confirmed="true"]');
      if ((await confirmBtn.count()) > 0) {
        await confirmBtn.click();
      }
    };

    await triggerExportWithDraftConfirm('#dialog [data-action="export-file"][data-teacher="false"][data-format="html"]');
    await page.locator('#dialog a.saved-export-link').waitFor({state: 'visible', timeout: 65000});
    assert.equal(await page.locator('#dialog [data-role-audit="passed"][data-role="student"]').count(), 1);
    const studentHref = await page.locator('#dialog a.saved-export-link').getAttribute('href');
    const studentHtml = await (await fetch(`${base}${studentHref}`)).text();

    const studentAudit = auditExportOutputByRole(studentHtml, exam, {role: 'student', kind: 'exam'});
    assert.equal(studentAudit.ok, true, `Bản học sinh vi phạm: ${studentAudit.violations.join(' | ')}`);
    for (const leakedToken of [
      'UNIQUE_EXP_Q1_NINE_PLUS_ONE',
      'UNIQUE_EXP_Q6_RECT_AREA',
      'UNIQUE_EXP_Q10_QUADRATIC',
      'UNIQUE_RUBRIC_DELTA_STEP_ONE',
      'UNIQUE_RUBRIC_ROOTS_STEP_TWO',
      'UNIQUE_SHORT_ANS_FORTY_CM2',
      'UNIQUE_CHAT_LEAK_TOKEN_987654',
      'Lời giải tham khảo',
      'Hướng dẫn chấm',
      'BẢN GIÁO VIÊN',
    ]) {
      assert.ok(!studentHtml.includes(leakedToken), `Bản học sinh tuyệt đối không được chứa "${leakedToken}"`);
    }
    assert.match(studentHtml, /Đề kiểm tra Ngữ văn &amp; Khoa học T6/);
    assert.doesNotMatch(studentHtml, /BẢN GIÁO VIÊN|Hướng dẫn chấm|Lời giải tham khảo/);

    // 3b. Xuất Bản giáo viên HTML
    await page.locator('#dialog [data-action="export"]').click();
    await triggerExportWithDraftConfirm('#dialog [data-action="export-file"][data-teacher="true"][data-format="html"]');
    await page.locator('#dialog a.saved-export-link').waitFor({state: 'visible', timeout: 65000});
    assert.equal(await page.locator('#dialog [data-role-audit="passed"][data-role="teacher"]').count(), 1);
    const teacherHref = await page.locator('#dialog a.saved-export-link').getAttribute('href');
    const teacherHtml = await (await fetch(`${base}${teacherHref}`)).text();
    const teacherAudit = auditExportOutputByRole(teacherHtml, exam, {role: 'teacher', kind: 'exam'});
    assert.equal(teacherAudit.ok, true, `Bản giáo viên thiếu thông tin: ${teacherAudit.violations.join(' | ')}`);
    assert.ok(teacherHtml.includes('UNIQUE_EXP_Q10_QUADRATIC'));
    assert.ok(teacherHtml.includes('UNIQUE_RUBRIC_DELTA_STEP_ONE'));

    // 3c. Kiểm tra Phiếu OMR Học sinh vs Giáo viên qua mạng + đầu ra
    await page.locator('#dialog [data-action="export"]').click();
    await page.locator('#dialog #export-omr-disclosure > summary').click();
    const [omrStuReq, omrStuRes] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/omr-sheet') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/omr-sheet') && r.request().method() === 'POST'),
      page.locator('#dialog [data-action="export-omr-student"]').click(),
    ]);
    assert.equal(omrStuRes.status(), 200);
    const omrStuBody = omrStuReq.postDataJSON();
    assert.equal(omrStuBody.teacher, false);
    assert.ok(omrStuBody.exam.questions.every((q) => q.answer === null && q.explanation === undefined && q.rubric === undefined));
    const omrStuJson = await omrStuRes.json();
    assert.equal(auditOmrOutputByRole(omrStuJson.html, {teacher: false}).ok, true);
    assert.ok(!omrStuJson.html.includes('class="teacher-badge"'));
    assert.ok(!omrStuJson.html.includes('data-filled="true"'));

    const [, omrTeaRes] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/omr-sheet') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/omr-sheet') && r.request().method() === 'POST'),
      page.locator('#dialog [data-action="export-omr-teacher"]').click(),
    ]);
    assert.equal(omrTeaRes.status(), 200);
    const omrTeaJson = await omrTeaRes.json();
    assert.equal(auditOmrOutputByRole(omrTeaJson.html, {teacher: true}).ok, true);
    assert.ok(omrTeaJson.html.includes('class="teacher-badge"'));

    // 3d. Xuất Bộ mã đề HTML (.zip) và kiểm tra 100% tệp HOC_SINH/ sạch đáp án/lời giải
    if (!(await page.locator('#export-variants').isVisible())) {
      await page.locator('#dialog [data-action="export"]').click();
    }
    await page.locator('#export-variants summary').click();
    await page.locator('#export-variants [data-action="variant-select-all"]').click();
    await triggerExportWithDraftConfirm('#dialog [data-action="export-pack"][data-format="html"]');
    await page.locator('#dialog a.saved-export-link').waitFor({state: 'visible', timeout: 65000});
    const zipHref = await page.locator('#dialog a.saved-export-link').getAttribute('href');
    const packZip = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}${zipHref}`)).arrayBuffer()));
    const studentEntries = Object.keys(packZip.files).filter((name) => name.startsWith('HOC_SINH/') && name.endsWith('.html'));
    assert.ok(studentEntries.length >= 2, `Phải có ít nhất 2 mã đề học sinh trong ZIP (${studentEntries.length})`);
    for (const entry of studentEntries) {
      const htmlContent = await packZip.file(entry).async('string');
      const checkZipStudent = auditExportOutputByRole(htmlContent, exam, {role: 'student', kind: 'exam'});
      assert.equal(checkZipStudent.ok, true, `${entry} bị lộ: ${checkZipStudent.violations.join('; ')}`);
      assert.ok(!htmlContent.includes('UNIQUE_EXP_Q10_QUADRATIC'));
      assert.ok(!htmlContent.includes('UNIQUE_RUBRIC_DELTA_STEP_ONE'));
    }

    // 3e. Kiểm tra cơ chế chặn tại trình duyệt khi phát hiện bản học sinh rò đáp án/lời giải
    await page.locator('#dialog [data-action="export"]').click();
    const leakRouteHandler = async (route) => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname;
      if (req.method() === 'GET' && pathname.endsWith('.html') && !pathname.endsWith('index.html') && !pathname.endsWith('home.html')) {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><body><h1>ĐỀ THI</h1><p><b>Đáp án A.</b></p><p>UNIQUE_EXP_Q1_NINE_PLUS_ONE</p></body></html>',
        });
        return;
      }
      await route.continue();
    };
    await page.route('**/*', leakRouteHandler);
    try {
      await triggerExportWithDraftConfirm('#dialog [data-action="export-file"][data-teacher="false"][data-format="html"]');
      await page.locator('#dialog .alert[role="alert"]').waitFor({state: 'visible', timeout: 65000});
      const blockAlert = await page.locator('#dialog .alert[role="alert"]').innerText();
      assert.match(blockAlert, /Phát hiện nội dung lệch vai trò người nhận/);
      assert.equal(await page.locator('#dialog a.saved-export-link').count(), 0);
    } finally {
      await page.unroute('**/*', leakRouteHandler);
    }

    await t.test('Đọc HTML học sinh gặp HTTP 503 thì không hiện liên kết tải', async () => {
      await page.locator('#dialog [data-action="export"]').click();
      const exportUrl = '**/api/exports/*.html';
      await page.route(exportUrl, route => route.fulfill({status: 503, body: 'Service unavailable'}));
      try {
        const [response] = await Promise.all([
          page.waitForResponse(exportUrl, {timeout: 65000}),
          triggerExportWithDraftConfirm('#dialog [data-action="export-file"][data-teacher="false"][data-format="html"]'),
        ]);
        assert.equal(response.status(), 503);
        await page.locator('#dialog .saved-export-link, #dialog .alert[role="alert"]').first().waitFor({timeout: 65000});
        assert.equal(await page.locator('#dialog .saved-export-link').count(), 0);
        assert.match(await page.locator('#dialog [role="alert"]').innerText(), /chưa thể kiểm tra/i);
      } finally {
        await page.unroute(exportUrl);
      }
    });
    assert.deepEqual(failedAssets, []);
    assert.deepEqual(pageErrors, []);
  } finally {
    await cleanup();
  }
});
