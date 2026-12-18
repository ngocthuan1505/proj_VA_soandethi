import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import {openExportWithPreflight} from './export-controls.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

import {
  MAX_MATRIX_QUESTIONS,
  blank,
  check,
  normalizeQuestionTypeTransition,
  prefMatchesExamScope,
  rebalanceMatrixRowsToTen,
  sample,
  validateMatrixRows,
} from '../assets/ui/core.js';
import {blocksOf, ensureBlocks, validateEdits} from '../assets/ui/blocks.js';
import {makePlan, profileFor} from '../assets/ui/subject-profiles.js';
import {parseQuestions} from '../importers.mjs';
import {
  applyAllFindReplacements,
  applySingleFindReplacement,
  collectFindMatches,
  protectedMathCommandRanges,
} from '../assets/ui/studio.js';
import {essaySample, referenceSide} from '../assets/ui/reference.js';
import {validateMath} from '../assets/ui/math-content.js';
import {chromePath} from '../runtime.mjs';

const ROOT = process.cwd();
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

test('t7 · Lưu metadata giữ nguyên E/F (5–6 phương án) và bỏ chọn đáp án trả null', () => {
  const q5 = {
    id: 'q5',
    v: 1,
    type: 'mcq',
    stem: 'Câu 5 phương án?',
    options: ['A1', 'B1', 'C1', 'D1', 'E1'],
    answer: 4,
    answerKnown: true,
    truthValues: [],
  };
  normalizeQuestionTypeTransition(q5, {type: 'mcq', answer: '4'});
  assert.deepEqual(q5.options, ['A1', 'B1', 'C1', 'D1', 'E1']);
  assert.equal(q5.answer, 4);
  assert.equal(q5.answerKnown, true);

  const q6 = {
    id: 'q6',
    v: 1,
    type: 'mcq',
    stem: 'Câu 6 phương án?',
    options: ['A2', 'B2', 'C2', 'D2', 'E2', 'F2'],
    answer: 5,
    answerKnown: true,
    truthValues: [],
  };
  normalizeQuestionTypeTransition(q6, {type: 'mcq', answer: '5'});
  assert.deepEqual(q6.options, ['A2', 'B2', 'C2', 'D2', 'E2', 'F2']);
  assert.equal(q6.answer, 5);
  assert.equal(q6.answerKnown, true);

  // Bỏ chọn đáp án trả null
  normalizeQuestionTypeTransition(q6, {type: 'mcq', answer: ''});
  assert.deepEqual(q6.options, ['A2', 'B2', 'C2', 'D2', 'E2', 'F2']);
  assert.equal(q6.answer, null);
  assert.equal(q6.answerKnown, false);
});

test('t7 · Chuyển qua lại mọi dạng câu hỏi chuẩn hóa sạch options, answer, truthValues, answerKnown và rule', () => {
  const q = {
    id: 'q1',
    v: 1,
    type: 'mcq',
    stem: 'Đề bài',
    options: ['A', 'B', 'C', 'D', 'E'],
    answer: 4,
    answerKnown: true,
    truthValues: [],
    rule: 'math-square',
  };

  // mcq -> essay
  normalizeQuestionTypeTransition(q, {type: 'essay'});
  assert.equal(q.type, 'essay');
  assert.deepEqual(q.options, []);
  assert.equal(q.answer, null);
  assert.deepEqual(q.truthValues, []);
  assert.equal(q.answerKnown, false);
  assert.equal(q.rule, null);

  // essay -> short
  normalizeQuestionTypeTransition(q, {type: 'short'});
  assert.equal(q.type, 'short');
  assert.deepEqual(q.options, []);
  assert.equal(q.answer, null);
  assert.deepEqual(q.truthValues, []);
  assert.equal(q.answerText, '');
  assert.equal(q.answerKnown, false);

  // short -> truefalse (đệm thành 4 ô rỗng, answer null, truthValues 4 phần tử)
  normalizeQuestionTypeTransition(q, {type: 'truefalse'});
  assert.equal(q.type, 'truefalse');
  assert.deepEqual(q.options, ['', '', '', '']);
  assert.equal(q.answer, null);
  assert.deepEqual(q.truthValues, [null, null, null, null]);
  assert.equal(q.answerKnown, false);

  // truefalse -> mcq (giữ nội dung 4 ô, reset truthValues và answer)
  q.options = ['Ý 1', 'Ý 2', 'Ý 3', 'Ý 4'];
  q.truthValues = [true, false, true, false];
  q.answerKnown = true;
  normalizeQuestionTypeTransition(q, {type: 'mcq'});
  assert.equal(q.type, 'mcq');
  assert.deepEqual(q.options, ['Ý 1', 'Ý 2', 'Ý 3', 'Ý 4']);
  assert.deepEqual(q.truthValues, []);
  assert.equal(q.answer, null);
  assert.equal(q.answerKnown, false);

  // essay -> mcq (<2 options -> 4 ô rỗng)
  normalizeQuestionTypeTransition(q, {type: 'essay'});
  normalizeQuestionTypeTransition(q, {type: 'mcq'});
  assert.deepEqual(q.options, ['', '', '', '']);
});

test('t7 · check() và blocks.js hỗ trợ MCQ 2–6 phương án có nội dung; bắt buộc 4 cho truefalse', () => {
  const e = blank('Toán');
  e.docs = [{id: 'd1', name: 'Nguồn', text: 'Tài liệu'}];
  const mcq2 = {id: 'm2', v: 1, type: 'mcq', stem: 'Đúng hay sai?', options: ['Có', 'Không'], answer: 0, answerKnown: true, source: {docId: 'd1'}};
  const mcq5 = {id: 'm5', v: 1, type: 'mcq', stem: 'Chọn giao thức?', options: ['HTTP', 'FTP', 'SMTP', 'POP3', 'HTTPS'], answer: 4, answerKnown: true, source: {docId: 'd1'}};
  const tf3 = {id: 'tf3', v: 1, type: 'truefalse', stem: 'Xét các ý:', options: ['1', '2', '3'], answer: null, truthValues: [true, false, true, false], answerKnown: true, source: {docId: 'd1'}};

  assert.equal(check(e, mcq2).problems.length, 0);
  assert.equal(check(e, mcq5).problems.length, 0);
  assert.ok(check(e, tf3).problems.some((p) => p.includes('bốn phương án')));

  e.questions = [mcq5, tf3];
  ensureBlocks(e);
  const bMcq5 = blocksOf(e);
  assert.equal(bMcq5.find((b) => b.questionId === 'm5' && b.field === 'answer').content, 4);

  const scopeMcq5 = {id: 'm5', version: 1, field: 'stem', wholeField: true, start: 0, end: mcq5.stem.length, text: mcq5.stem};
  assert.doesNotThrow(() =>
    validateEdits(
      e,
      {
        edits: [
          {op: 'replace', blockId: mcq5.blockIds.stem, content: 'Giao thức an toàn?'},
          {op: 'replace', blockId: mcq5.blockIds.options, content: ['HTTP', 'FTP', 'SMTP', 'POP3', 'HTTPS']},
          {op: 'replace', blockId: mcq5.blockIds.answer, content: 4},
          {op: 'replace', blockId: mcq5.blockIds.explanation, content: 'HTTPS dùng TLS.'},
        ],
      },
      [scopeMcq5],
      validateMath,
    ),
  );

  // blocksOf giữ null khi answer chưa xác nhận
  mcq5.answer = null;
  mcq5.answerKnown = false;
  assert.equal(blocksOf(e).find((b) => b.questionId === 'm5' && b.field === 'answer').content, null);
});

test('t7 · Ma trận 60 câu: 40 câu (0.25đ), 50 câu (0.20đ), 60 câu (0.05đ) và makePlan 1..60 câu', () => {
  assert.equal(MAX_MATRIX_QUESTIONS, 60);
  const rows40 = [{topic: 'Tổng hợp', type: 'mcq', targets: [20, 10, 10, 0]}];
  const rows50 = [{topic: 'Tổng hợp', type: 'mcq', targets: [25, 15, 10, 0], points: 0.2}];
  const rows60 = [{topic: 'Tổng hợp', type: 'mcq', targets: [30, 15, 10, 5]}];

  assert.doesNotThrow(() => validateMatrixRows(rows40));
  assert.doesNotThrow(() => validateMatrixRows(rows50));
  assert.doesNotThrow(() => validateMatrixRows(rows60));
  assert.throws(() => validateMatrixRows([{topic: 'Quá tải', targets: [61, 0, 0, 0]}]));

  const bal50 = rebalanceMatrixRowsToTen([{topic: 'Tổng hợp', type: 'mcq', targets: [25, 15, 10, 0]}]);
  assert.equal(bal50[0].points, 0.2);
  assert.doesNotThrow(() => validateMatrixRows(bal50));

  for (const n of [35, 40, 50, 60]) {
    const plan = makePlan(`Tạo đề Toán lớp 9 cuối kỳ ${n} câu trắc nghiệm`, {});
    assert.equal(plan.slots.length, n);
    const total = Number(plan.slots.reduce((s, x) => s + x.points, 0).toFixed(2));
    assert.equal(total, 10);
  }
  assert.throws(() => makePlan('Tạo đề Toán lớp 9 cuối kỳ 61 câu trắc nghiệm', {}));
});

test('t7 · Chuẩn hóa dấu/i-y, mặc định lớp 10 các môn THPT, và importers essay answer: null', () => {
  assert.equal(profileFor('Hóa học').guidance, profileFor('Hoá học').guidance);
  assert.equal(profileFor('Vật lý').guidance, profileFor('Vật lí').guidance);

  const pref = {id: 'p1', text: 'Ghi rõ đơn vị', scopeType: 'subject_grade', subject: 'Vật lý', grade: '10', confirmedAt: 1};
  assert.equal(prefMatchesExamScope(pref, 'Vật lí', '10'), true);

  for (const subj of ['Hoá học', 'Hóa học', 'Vật lí', 'Vật lý', 'Sinh học', 'Địa lí', 'Địa lý', 'Lịch sử']) {
    assert.equal(blank(subj).grade, '10', `blank(${subj}) phải mặc định lớp 10`);
    assert.equal(sample(subj).grade, '10', `sample(${subj}) phải mặc định lớp 10`);
  }
  assert.equal(blank('Toán').grade, '9');
  assert.equal(blank('Ngữ văn').grade, '9');
  assert.equal(makePlan('Soạn đề Hóa học cuối kỳ', {}).grade, '10');

  const parsed = parseQuestions('Bài 1 (2 điểm). Giải phương trình 2x = 6.');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].type, 'essay');
  assert.equal(parsed[0].answer, null);
  assert.equal(essaySample().questions[0].answer, null);
});

test('t7 · Ctrl+H bảo vệ lệnh LaTeX khi tìm chữ thường, vẫn thay biến và vẫn tìm khi bắt đầu bằng \\', () => {
  const stem = 'Tìm a trong $\\frac{a}{2} = \\alpha$ và $$\\begin{cases}a+1=2\\\\a-1=0\\end{cases}$$ với a > 0.';
  const ranges = protectedMathCommandRanges(stem);
  assert.ok(ranges.length >= 4);

  const exam = {
    docs: [],
    appliedPrefs: [],
    questions: [
      {
        id: 'q1',
        v: 1,
        type: 'essay',
        stem,
        options: [],
        answer: null,
        explanation: 'Với $a = 1$, ta có $\\frac{a}{2} = \\frac{1}{2}$.',
        rubric: [{text: 'Thay a vào $\\frac{a}{2}$', points: 1}],
        tables: [[{rows: [['Hệ số a', '$\\frac{a}{3}$']]}][0]],
        formulas: [{id: 'f1', latex: '\\frac{a}{2}'}],
      },
    ],
  };

  // Tìm chữ thường 'a': không được đánh trúng chữ a trong \frac, \alpha, \begin{cases}, \end{cases}
  const hits = collectFindMatches(exam, 'a', false);
  for (const h of hits.filter((x) => x.field === 'stem')) {
    assert.ok(!ranges.some((r) => h.start < r.end && h.end > r.start), `Không được match vào lệnh LaTeX tại ${h.start}-${h.end}`);
    assert.equal(stem.slice(h.start, h.end).toLowerCase(), 'a');
  }
  assert.equal(hits.filter((h) => h.field === 'stem').length, 5); // "a" trong Tìm, {a}, a+1, \\a-1, với a

  const replaced = applyAllFindReplacements(exam, 'a', 'x', false);
  assert.ok(replaced >= 8);
  assert.equal(
    exam.questions[0].stem,
    'Tìm x trong $\\frac{x}{2} = \\alpha$ và $$\\begin{cases}x+1=2\\\\x-1=0\\end{cases}$$ với x > 0.',
  );
  assert.ok(exam.questions[0].explanation.includes('$x = 1$'));
  assert.ok(exam.questions[0].explanation.includes('\\frac{x}{2}'));
  assert.ok(exam.questions[0].rubric[0].text.includes('$\\frac{x}{2}$'));
  assert.equal(exam.questions[0].tables[0].rows[0][0], 'Hệ số x');
  assert.equal(exam.questions[0].tables[0].rows[0][1], '$\\frac{x}{3}$');

  // Tìm bắt đầu bằng '\' vẫn khớp bình thường
  const latexHits = collectFindMatches(exam, '\\frac{x}{2}', true);
  assert.equal(latexHits.length, 3);
  assert.equal(applySingleFindReplacement(exam, latexHits[0], '\\frac{x}{4}'), true);
  assert.ok(exam.questions[0].stem.includes('\\frac{x}{4}'));
});

test('t7 · referenceSide ưu tiên mẫu đúng môn/lớp và template-frame mang đúng môn hiện tại', () => {
  const geoHtml = referenceSide({subject: 'Địa lí', grade: '10', questions: []}, null, 'templates');
  assert.ok(geoHtml.indexOf('Địa lí 10') < geoHtml.indexOf('Tuyển sinh 10'));
  assert.ok(geoHtml.includes('data-action="template-frame"') && geoHtml.includes('data-subject="Địa lí"') && geoHtml.includes('data-grade="10"'));

  const chemHtml = referenceSide({subject: 'Hoá học', grade: '10', questions: []}, null, 'templates');
  assert.ok(chemHtml.indexOf('Hoá học 10') < chemHtml.indexOf('Tuyển sinh 10'));
  assert.ok(!chemHtml.includes('Giữa học kỳ · Toán 9') || chemHtml.indexOf('Hoá học 10') < chemHtml.indexOf('Toán 9'));
});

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

async function startBackend(port, dataDir) {
  const proc = spawn(
    PYTHON_EXE,
    [
      '-m',
      'uvicorn',
      'mach_backend.local_workspace:app',
      '--app-dir',
      path.join(ROOT, 'backend', 'src'),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ],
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
  proc.stdout?.on('data', (c) => (logs += c.toString()));
  proc.stderr?.on('data', (c) => (logs += c.toString()));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Uvicorn exited (${proc.exitCode}): ${logs}`);
    try {
      const r = await fetch(`${base}/api/status`);
      if (r.ok) return {proc, base};
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  proc.kill();
  throw new Error(`Uvicorn timeout: ${logs}`);
}

async function startFrontProxy(backendBase) {
  const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
  };
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/s/')) {
      const chunks = [];
      for await (const ch of req) chunks.push(ch);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const fwdHeaders = {...req.headers, host: new URL(backendBase).host};
      if (fwdHeaders.origin) fwdHeaders.origin = backendBase;
      if (fwdHeaders.referer && req.headers.host) {
        fwdHeaders.referer = fwdHeaders.referer.replace(`http://${req.headers.host}`, backendBase);
      }
      const fwd = await fetch(backendBase + url.pathname + url.search, {
        method: req.method,
        headers: fwdHeaders,
        body: ['GET', 'HEAD'].includes(req.method || 'GET') ? undefined : body,
      });
      const outBuf = Buffer.from(await fwd.arrayBuffer());
      const headers = {};
      fwd.headers.forEach((v, k) => {
        if (!['transfer-encoding', 'content-length'].includes(k.toLowerCase())) headers[k] = v;
      });
      res.writeHead(fwd.status, headers);
      res.end(outBuf);
      return;
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const full = path.resolve(ROOT, rel);
    if (full.startsWith(ROOT) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, {'Content-Type': mimeTypes[ext] || 'application/octet-stream'});
      fs.createReadStream(full).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  return {srv, base: `http://127.0.0.1:${srv.address().port}`};
}

test('t7 · Chrome E2E + FastAPI restore: giữ E/F, bỏ chọn null, chuyển mọi dạng, Ctrl+H LaTeX, DOM học sinh, mẫu theo môn & trạng thái lưu', async (t) => {
  if (!fs.existsSync(PYTHON_EXE)) {
    t.skip('Thiếu backend/.venv/Scripts/python.exe');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't7-e2e-'));
  const backendPort = await freePort();
  const {proc, base: backendBase} = await startBackend(backendPort, dataDir);
  const {srv, base} = await startFrontProxy(backendBase);
  let browser;

  try {
    const q5Id = crypto.randomUUID();
    const q6Id = crypto.randomUUID();
    const qMathId = crypto.randomUUID();
    const examId = crypto.randomUUID();
    const initialState = {
      version: 1,
      current: examId,
      prefs: [],
      exams: [
        {
          id: examId,
          title: 'Đề kiểm chứng t7',
          subject: 'Toán',
          grade: '9',
          minutes: 45,
          school: 'TRƯỜNG THCS',
          department: '',
          workflowStatus: 'draft',
          instructions: 'Làm bài cẩn thận.',
          sample: false,
          revision: 1,
          updated: Date.now(),
          docs: [{id: 'doc-1', name: 'Tài liệu', kind: 'text', text: 'Nguồn', sample: false}],
          data: [],
          matrix: [{topic: 'Tổng hợp', targets: [2, 1, 0, 0]}],
          matrixConfirmed: true,
          quote: {text: '', chosen: null, versions: []},
          appliedPrefs: [],
          chat: [],
          history: [],
          undo: [],
          redo: [],
          questions: [
            {
              id: q5Id,
              v: 1,
              type: 'mcq',
              stem: 'Giao thức bảo mật nào ở lớp ứng dụng?',
              options: ['HTTP', 'FTP', 'SMTP', 'POP3', 'HTTPS'],
              answer: 4,
              answerKnown: true,
              truthValues: [],
              explanation: 'HTTPS',
              topic: 'Tổng hợp',
              level: 0,
              points: 1,
              source: {docId: 'doc-1', location: 'Trang 1'},
              check: null,
            },
            {
              id: q6Id,
              v: 1,
              type: 'mcq',
              stem: 'Câu 6 phương án?',
              options: ['PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6'],
              answer: 5,
              answerKnown: true,
              truthValues: [],
              explanation: 'PA6',
              topic: 'Tổng hợp',
              level: 0,
              points: 1,
              source: {docId: 'doc-1', location: 'Trang 1'},
              check: null,
            },
            {
              id: qMathId,
              v: 1,
              type: 'essay',
              stem: 'Tìm a trong $\\frac{a}{2} = \\alpha$ với a > 0.',
              options: [],
              answer: null,
              answerKnown: false,
              truthValues: [],
              explanation: '',
              rubric: [],
              topic: 'Tổng hợp',
              level: 1,
              points: 2,
              source: {docId: 'doc-1', location: 'Trang 1'},
              check: null,
            },
          ],
        },
      ],
    };
    const seedRes = await fetch(`${backendBase}/api/kv`, {
      method: 'PUT',
      headers: {Origin: backendBase, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: initialState}),
    });
    assert.equal(seedRes.status, 200);

    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(base, {waitUntil: 'domcontentloaded'});
    await page.locator(`#q-${q5Id}`).waitFor({state: 'visible', timeout: 15000});
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved');

    const readKvState = async () => (await (await fetch(`${backendBase}/api/kv?key=state`)).json()).value;
    const waitSaved = async () => {
      await page.waitForTimeout(250);
      await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 10000});
    };

    // 1. DOM học sinh không đánh dấu đáp án đúng
    const studentCheck = await page.evaluate(() => ({
      isStudent: document.body.classList.contains('view-student'),
      correctOpts: document.querySelectorAll('.option.is-correct-option').length,
      correctBtns: document.querySelectorAll('.option-answer-btn.is-correct').length,
      pressedTrue: document.querySelectorAll('.option-answer-btn[aria-pressed="true"]').length,
      answerAreas: document.querySelectorAll('.answer-area').length,
    }));
    assert.deepEqual(studentCheck, {
      isStudent: true,
      correctOpts: 0,
      correctBtns: 0,
      pressedTrue: 0,
      answerAreas: 0,
    });

    const openQuestionMeta = async (qid) => {
      const card = page.locator(`#q-${qid}`);
      await card.scrollIntoViewIfNeeded();
      await openWorkspaceNotebook(page);
      await page.locator('.sidebar [data-tab="outline"]').click();
      await page.locator(`.outline-item[data-id="${qid}"]`).click();
      await page.locator('.menu-button[data-menu="edit"]').click();
      await page.locator('.document-menu [data-action="question-meta"]').click();
      await page.locator('#q-meta-form').waitFor({state: 'visible'});
    };

    // 2. Mở Thông tin câu trên MCQ 5 & 6 phương án -> giữ nguyên E/F
    await openQuestionMeta(q5Id);
    const q5SelectValues = await page.locator('#q-meta-form select[name="answer"] option').evaluateAll((opts) => opts.map((o) => o.value));
    assert.deepEqual(q5SelectValues, ['', '0', '1', '2', '3', '4']);
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();

    await openQuestionMeta(q6Id);
    const q6SelectValues = await page.locator('#q-meta-form select[name="answer"] option').evaluateAll((opts) => opts.map((o) => o.value));
    assert.deepEqual(q6SelectValues, ['', '0', '1', '2', '3', '4', '5']);
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();

    let st = await readKvState();
    let cur = st.exams.find((x) => x.id === examId);
    assert.deepEqual(cur.questions.find((q) => q.id === q5Id).options, ['HTTP', 'FTP', 'SMTP', 'POP3', 'HTTPS']);
    assert.equal(cur.questions.find((q) => q.id === q5Id).answer, 4);
    assert.deepEqual(cur.questions.find((q) => q.id === q6Id).options, ['PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6']);
    assert.equal(cur.questions.find((q) => q.id === q6Id).answer, 5);

    // 3. Chuyển tab Đáp án -> bỏ chọn trên trang và trong metadata trả null
    await page.locator('.view-tab[data-action="view-teacher"]').click();
    await page.waitForFunction(() => document.body.classList.contains('view-teacher'));
    assert.ok((await page.locator('.option.is-correct-option').count()) >= 2);
    await page.locator(`#q-${q5Id} select[data-q-field="answer"]`).selectOption('');
    await waitSaved();

    await openQuestionMeta(q6Id);
    await page.locator('#q-meta-form select[name="answer"]').selectOption('');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();

    st = await readKvState();
    cur = st.exams.find((x) => x.id === examId);
    assert.equal(cur.questions.find((q) => q.id === q5Id).answer, null);
    assert.equal(cur.questions.find((q) => q.id === q5Id).answerKnown, false);
    assert.equal(cur.questions.find((q) => q.id === q6Id).answer, null);
    assert.equal(cur.questions.find((q) => q.id === q6Id).answerKnown, false);

    // 4. Tạo mới mọi dạng & chuyển dạng rồi nhập lại JSON qua FastAPI restore/preview & restore
    for (const qtype of ['essay', 'short', 'truefalse', 'mcq']) {
      await page.locator('.paper-add-actions [data-action="studio-question"]').click();
      await page.locator(`.studio-question-menu [data-action="studio-add-question"][data-type="${qtype}"]`).click();
      await waitSaved();
    }

    // Chuyển q6 (mcq) -> truefalse và điền 4 ý Đúng/Sai; chuyển q5 (mcq) -> short
    await openQuestionMeta(q6Id);
    await page.locator('#q-meta-form select[name="type"]').selectOption('truefalse');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();
    for (let idx = 0; idx < 4; idx++) {
      await page.locator(`#q-${q6Id} select[data-q-field="truthValue"][data-index="${idx}"]`).selectOption(idx % 2 === 0 ? 'true' : 'false');
    }
    await waitSaved();

    await openQuestionMeta(q5Id);
    await page.locator('#q-meta-form select[name="type"]').selectOption('short');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();
    await page.locator(`#q-${q5Id} input[data-q-field="answerText"]`).fill('3/4');
    await page.locator(`#q-${q5Id} input[data-q-field="answerText"]`).dispatchEvent('change');
    await waitSaved();

    await openQuestionMeta(q5Id);
    await page.locator('#q-meta-form select[name="type"]').selectOption('essay');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();

    st = await readKvState();
    const keptEssay = st.exams[0].questions[3];
    const addedTrueFalse = st.exams[0].questions[5];
    assert.equal(keptEssay.type, 'essay');
    assert.equal(addedTrueFalse.type, 'truefalse');
    await openQuestionMeta(addedTrueFalse.id);
    await page.locator('#q-meta-form select[name="type"]').selectOption('mcq');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await waitSaved();

    const exportedState = await readKvState();
    const backupPayload = {
      format: 'tro-ly-soan-de',
      version: 1,
      savedAt: new Date().toISOString(),
      state: exportedState,
      files: {},
    };
    const previewRes = await fetch(`${backendBase}/api/workspace/restore/preview`, {
      method: 'POST',
      headers: {Origin: backendBase, 'Content-Type': 'application/json'},
      body: JSON.stringify(backupPayload),
    });
    assert.equal(previewRes.status, 200, await previewRes.clone().text());
    const previewBody = await previewRes.json();
    const restoreRes = await fetch(`${backendBase}/api/workspace/restore`, {
      method: 'POST',
      headers: {Origin: backendBase, 'Content-Type': 'application/json', 'If-Match': String(previewBody.revision)},
      body: JSON.stringify(backupPayload),
    });
    assert.equal(restoreRes.status, 200, await restoreRes.clone().text());

    // Tải lại trang để đồng bộ revision mới sau khi khôi phục JSON qua FastAPI
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator(`#q-${qMathId}`).waitFor({state: 'visible', timeout: 15000});
    await waitSaved();

    st = await readKvState();
    const restoredQuestions = st.exams.find((exam) => exam.id === examId).questions;
    assert.equal(restoredQuestions.find((q) => q.id === q5Id).type, 'essay');
    assert.equal(restoredQuestions.find((q) => q.id === keptEssay.id).type, 'essay');
    assert.equal(restoredQuestions.find((q) => q.id === q6Id).type, 'truefalse');
    assert.equal(restoredQuestions.find((q) => q.id === addedTrueFalse.id).type, 'mcq');
    if (!(await page.locator('body').evaluate((body) => body.classList.contains('view-teacher')))) {
      await page.locator('.view-tab[data-action="view-teacher"]').click();
    }
    const unsetAnswer = page.locator('#q-' + addedTrueFalse.id + ' select[data-q-field="answer"]');
    assert.equal(await unsetAnswer.inputValue(), '');
    assert.equal(await unsetAnswer.locator('option:checked').textContent(), 'Chưa xác nhận');
    assert.equal(await unsetAnswer.evaluate((node) => node.getBoundingClientRect().width >= 110), true);

    await page.getByRole('button', {name: 'Tệp', exact: true}).click();
    await page.locator('[data-action="studio-layout"]:visible').click();
    await page.locator('#studio-layout-form select[name="paperSize"]').selectOption('Letter');
    await page.locator('#studio-layout-form select[name="orientation"]').selectOption('landscape');
    await page.locator('#studio-layout-form button[type="submit"]').click();
    await waitSaved();
    assert.equal(await page.locator('#page-jump').isVisible(), true);
    assert.equal(await page.locator('#page-jump').evaluate((input) => Boolean(input.closest('.main-footer'))), true);
    await page.locator('#page-jump').click();
    assert.equal(await page.locator('#page-jump').evaluate((input) => input === document.activeElement), true);
    const preflightReport = await openExportWithPreflight(page);
    assert.equal(await page.locator('#export-preflight-panel').isVisible(),false);
    assert.match(preflightReport.pageBreakAlignment.paperLabel, /Letter ngang/);
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state: 'hidden'});

    // 5. Ctrl+H giữ lệnh LaTeX khi tìm chữ thường
    await page.keyboard.press('Control+h');
    await page.locator('.studio-find').waitFor({state: 'visible'});
    await page.locator('#find-query').fill('a');
    await page.locator('#replace-query').fill('x');
    await page.locator('[data-action="studio-replace-all"]').click();
    await waitSaved();

    st = await readKvState();
    const updatedMath = st.exams[0].questions.find((q) => q.id === qMathId);
    assert.equal(updatedMath.stem, 'Tìm x trong $\\frac{x}{2} = \\alpha$ với x > 0.');
    await page.locator('[data-action="studio-find-close"]').click();

    // 6. Mẫu theo môn/lớp (tạo đề Địa lí 10 -> tab Mẫu đề thi -> tạo khung đúng môn)
    await page.locator('.menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="new"]').click();
    await page.locator('[data-action="design-new-subject"][data-subject="Hoá học"]').click();
    await page.locator('[data-action="create-blank"]').click();
    await waitSaved();
    await openWorkspaceNotebook(page);
    await page.locator('[data-action="tab"][data-tab="templates"]').click();
    const frameBtn = page.locator('[data-action="template-frame"]').first();
    await frameBtn.waitFor({state: 'visible'});
    assert.equal(await frameBtn.getAttribute('data-subject'), 'Hoá học');
    assert.equal(await frameBtn.getAttribute('data-grade'), '10');
    await frameBtn.click();
    await waitSaved();
    st = await readKvState();
    const curFrame = st.exams.find((x) => x.id === st.current);
    assert.equal(curFrame.subject, 'Hoá học');
    assert.equal(curFrame.grade, '10');
    assert.equal(curFrame.questions[0].answer, null);

    await page.locator('.menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="new"]').click();
    await page.locator('[data-action="design-new-subject"][data-subject="Tiếng Anh"]').click();
    await page.locator('[data-action="create-blank"]').click();
    await waitSaved();
    await openWorkspaceNotebook(page);
    await page.locator('[data-action="tab"][data-tab="templates"]').click();
    const englishFrame = page.locator('[data-action="template-frame"][data-subject="Tiếng Anh"]').first();
    await englishFrame.waitFor({state: 'visible'});

    // 7. Trạng thái lưu conflict không chứa dấu ✓
    await page.route('**/api/kv', async (route) => {
      if (route.request().method() === 'PUT') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({error: 'Đề đã đổi ở cửa sổ khác', code: 'stale_snapshot'}),
        });
        return;
      }
      await route.continue();
    });
    await page.locator('.header-title').fill('Đề gây xung đột');
    await page.locator('.header-title').dispatchEvent('change');
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'conflict', {timeout: 10000});
    const conflictText = await page.locator('.saved').textContent();
    assert.ok(conflictText.includes('Có bản mới ở cửa sổ khác'));
    assert.ok(!conflictText.includes('✓'));

    assert.deepEqual(pageErrors, []);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => srv.close(resolve));
    proc.kill();
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
});
