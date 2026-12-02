import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

import {dependency, chromePath} from '../runtime.mjs';
import {
  extractApiErrorMessage,
  evaluateQuestionCheckComparison,
  buildIndependentCheckPayload,
  resolveIndependentVerdict,
} from '../core.js';
import {dualSolutionGridHTML} from '../reference.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const PYTHON_EXE = path.join(root, 'backend', '.venv', 'Scripts', 'python.exe');
const SHOT_PATH = process.env.UI01_SCREENSHOT_PATH
  || 'C:\\Users\\nguye\\.gemini\\antigravity\\brain\\06a3daee-11f1-4cb5-9708-a8624b7f2538\\ui01-dual-solution-1280x720.png';

function stopProcess(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    proc.once('exit', done);
    if (process.platform === 'win32' && proc.pid) {
      try {
        execFileSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
      } catch {}
    } else {
      try { proc.kill('SIGKILL'); } catch {}
    }
    setTimeout(done, 1500);
  });
}

test('UI01 Unit: extractApiErrorMessage xử lý đủ biến thể FastAPI detail & không lộ [object Object]', () => {
  assert.equal(extractApiErrorMessage({detail: 'Không tìm thấy đề.'}), 'Không tìm thấy đề.');
  assert.equal(extractApiErrorMessage({detail: {code: 'stale_snapshot', message: 'Đề đã đổi.'}}), 'Đề đã đổi.');
  assert.equal(
    extractApiErrorMessage({detail: [{loc: ['body', 'exam', 'title'], msg: 'Field required'}]}),
    'exam.title: Thiếu thông tin bắt buộc',
  );
  assert.equal(
    extractApiErrorMessage('{"detail":{"message":"Lỗi phiên bản câu hỏi."}}'),
    'Lỗi phiên bản câu hỏi.',
  );
  const unknown = extractApiErrorMessage({foo: {bar: 1}}, 'Mặc định tiếng Việt');
  assert.equal(unknown, 'Mặc định tiếng Việt');
  assert.ok(!unknown.includes('[object Object]'));
});

test('UI01 Unit: dualSolutionGridHTML khớp BE02 verdict, modelFamily, short KaTeX & ẩn hoàn toàn khi student', () => {
  const mismatchShort = {
    id: 'q-short-1',
    v: 1,
    type: 'short',
    stem: 'Tìm giá trị của $x$ thỏa mãn $2x - 1 = 0$.',
    options: [],
    answer: null,
    answerText: '$\\frac{1}{2}$',
    answerKnown: true,
    explanation: '**Bước 1:** Chuyển vế $2x = 1$.\n- Suy ra $x = \\frac{1}{2}$.',
    generated: {provider: 'gemini', model: 'gemini-2.5-flash', modelFamily: 'gemini'},
    independentCheck: {
      provider: 'deepseek',
      model: 'deepseek-reasoner',
      modelFamily: 'deepseek',
      answer: '$\\frac{1}{3}$',
      verdict: 'mismatch',
      matched: false,
      uncertain: false,
      reason: 'Đáp án ngắn lệch giữa $\\frac{1}{2}$ và $\\frac{1}{3}$.',
      solution: 'Biến đổi thu được $x = \\frac{1}{3}$.',
    },
  };

  assert.equal(dualSolutionGridHTML(mismatchShort, {teacher: false}), '');
  const mismatchHtml = dualSolutionGridHTML(mismatchShort, {teacher: true});
  assert.ok(mismatchHtml.includes('is-mismatch'));
  assert.ok(mismatchHtml.includes('Lệch đối chiếu'));
  assert.ok(mismatchHtml.includes('Khác họ'));
  assert.ok(mismatchHtml.includes('deepseek'));
  assert.ok(mismatchHtml.includes('deepseek-reasoner'));
  assert.ok(mismatchHtml.includes('Họ: deepseek'));
  assert.ok(mismatchHtml.includes('class="katex"'), 'Đáp án short phải render qua KaTeX');
  assert.ok(mismatchHtml.includes('Sửa câu'));
  assert.ok(mismatchHtml.includes('Kiểm lại độc lập'));
  assert.ok(mismatchHtml.includes('Sinh lại câu này'));

  const legacyUncertain = {
    id: 'q-mcq-legacy',
    v: 1,
    type: 'mcq',
    stem: 'Chọn khẳng định đúng.',
    options: ['A1', 'B1', 'C1', 'D1'],
    answer: 0,
    answerKnown: true,
    explanation: 'Chọn A.',
    generated: {provider: 'gemini', model: 'gemini-2.5-flash'},
    independentCheck: {
      provider: 'gemini',
      model: 'gemini-2.5-pro',
      answer: null,
      matched: false,
      uncertain: true,
      reason: 'Thiếu dữ kiện biên.',
      optionVerdicts: ['correct', 'incorrect', 'unknown', 'incorrect'],
      solution: 'Cần bổ sung điều kiện.',
    },
  };

  assert.equal(resolveIndependentVerdict(legacyUncertain.independentCheck), 'inconclusive');
  const uncHtml = dualSolutionGridHTML(legacyUncertain, {teacher: true});
  assert.ok(uncHtml.includes('is-inconclusive'));
  assert.ok(uncHtml.includes('Chưa đủ căn cứ'));
  assert.ok(!uncHtml.includes('Lệch đối chiếu'), 'Dữ liệu matched:false, uncertain:true không được gắn nhãn đỏ Lệch đối chiếu');
  assert.ok(uncHtml.includes('Cùng họ'));
  assert.ok(uncHtml.includes('A: Đúng'));
  assert.ok(uncHtml.includes('C: Chưa rõ'));

  // Kiểm so sánh cả 4 dạng câu hỏi không ép String.fromCharCode(65+...) cho non-MCQ
  const tfQ = {type: 'truefalse', truthValues: [true, false, true, false], answerKnown: true};
  const tfCmp = evaluateQuestionCheckComparison(tfQ, [true, true, true, false], {uncertain: false});
  assert.equal(tfCmp.verdict, 'mismatch');
  assert.ok(!tfCmp.mismatchMessage.includes('NaN'));
  assert.ok(tfCmp.mismatchMessage.includes('b) Sai'));

  const tfDualHtml = dualSolutionGridHTML({
    id: 'q-tf-verdicts',
    v: 1,
    type: 'truefalse',
    stem: 'Xét các mệnh đề sau.',
    options: ['m1', 'm2', 'm3', 'm4'],
    truthValues: [true, false, true, false],
    answerKnown: true,
    explanation: 'Giải thích đúng sai.',
    independentCheck: {
      provider: 'deepseek',
      model: 'deepseek-reasoner',
      verdict: 'mismatch',
      answer: [true, true, false, false],
      optionVerdicts: [true, false, null, 'incorrect'],
      solution: 'Đối chiếu từng ý.',
    },
  }, {teacher: true});
  assert.ok(tfDualHtml.includes('a): Đúng'));
  assert.ok(tfDualHtml.includes('b): Sai'));
  assert.ok(tfDualHtml.includes('c): Chưa rõ'));
  assert.ok(tfDualHtml.includes('d): Sai'));

  const shortPayload = buildIndependentCheckPayload(mismatchShort, {
    provider: 'deepseek',
    model: 'deepseek-reasoner',
    answer: '$\\frac{1}{2}$',
    explanation: '$x = \\frac{1}{2}$',
    uncertain: false,
  });
  assert.equal(shortPayload.verdict, 'matched');
  assert.equal(shortPayload.modelFamily, 'deepseek');
});

test('UI01 Browser 1280x720: A1 giải sạch + toggle Tiptap, Lỗi 44-47, hành động sửa/kiểm/sinh lại câu và ảnh chụp', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-ui01-'));
  const port = 44200 + Math.floor(Math.random() * 1000);
  const base = `http://127.0.0.1:${port}`;
  const pythonBin = fs.existsSync(PYTHON_EXE) ? PYTHON_EXE : 'python';
  const server = spawn(
    pythonBin,
    ['-m', 'uvicorn', 'mach_backend.local_workspace:app', '--app-dir', path.join(root, 'backend', 'src'), '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: root,
      env: {
        ...process.env,
        MACH_DATA_DIR: dataDir,
        PYTHONPATH: [path.join(root, 'backend', 'src'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
        NO_PROXY: '127.0.0.1,localhost',
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: 'ignore',
      windowsHide: true,
    },
  );

  let browser;
  const cleanup = async () => {
    await browser?.close().catch(() => {});
    await stopProcess(server);
  };

  try {
    let up = false;
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(`${base}/api/status`);
        if (res.ok) { up = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(up, 'Backend không khởi động trong thời gian chờ');

    const examId = 'exam-ui01-dual';
    const q1Id = '11111111-1111-4111-8111-111111111111';
    const q2Id = '22222222-2222-4222-8222-222222222222';
    const q3Id = '33333333-3333-4333-8333-333333333333';
    const seedExam = {
      id: examId,
      revision: 1,
      title: 'Kiểm tra Toán 12 · Đọc hai lời giải',
      subject: 'Toán',
      grade: '12',
      minutes: 45,
      school: 'TRƯỜNG THPT MẪU',
      department: 'SỞ GD&ĐT MẪU',
      workflowStatus: 'draft',
      instructions: 'Chọn đáp án đúng.',
      sample: false,
      matrixConfirmed: true,
      matrix: [
        {topic: 'Phương trình', type: 'mcq', targets: [2, 0, 0, 0]},
        {topic: 'Giá trị biểu thức', type: 'short', targets: [1, 0, 0, 0]},
      ],
      docs: [],
      questions: [
        {
          id: q1Id,
          v: 1,
          type: 'mcq',
          stem: 'Tìm tất cả nghiệm thực của phương trình $x^2 - 5x + 6 = 0$.',
          options: ['$x = 2$', '$x = 2$ hoặc $x = 3$', '$x = -2$ hoặc $x = -3$', '$x = 3$'],
          answer: 0,
          answerKnown: true,
          points: 4,
          topic: 'Phương trình',
          level: 0,
          explanation: '**Bước 1:** Phân tích nhân tử $(x-2)(x-3) = 0$.\n- Kết luận tạm chọn phương án A.',
          solutionSteps: ['**Phân tích:** $(x-2)(x-3)=0$', 'Tìm được hai nghiệm $x=2, x=3$.'],
          generated: {provider: 'gemini', model: 'gemini-2.5-flash', modelFamily: 'gemini'},
          independentCheck: {
            provider: 'deepseek',
            model: 'deepseek-reasoner',
            modelFamily: 'deepseek',
            answer: 1,
            verdict: 'mismatch',
            matched: false,
            uncertain: false,
            reason: 'Phương trình bậc hai có đủ 2 nghiệm phân biệt nên phương án B đúng.',
            optionVerdicts: ['incorrect', 'correct', 'incorrect', 'incorrect'],
            solution: '**Kiểm độc lập:** $\\Delta = 25 - 24 = 1 > 0$ nên $x \\in \\{2; 3\\}$.',
          },
        },
        {
          id: q2Id,
          v: 1,
          type: 'short',
          stem: 'Tính giá trị $P = \\frac{1}{2}$ khi biết $2P = 1$.',
          options: [],
          answer: null,
          answerText: '$\\frac{1}{2}$',
          answerKnown: true,
          points: 3,
          topic: 'Giá trị biểu thức',
          level: 0,
          explanation: '**Bước 1:** Chia hai vế cho $2$ thu được $P = \\frac{1}{2}$.',
          generated: {provider: 'gemini', model: 'gemini-2.5-flash', modelFamily: 'gemini'},
          independentCheck: {
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            answer: '$\\frac{1}{2}$',
            matched: false,
            uncertain: true,
            reason: 'Cần xác minh đơn vị đo đi kèm.',
            solution: 'Giải ra $P = \\frac{1}{2}$ nhưng chưa rõ đơn vị.',
          },
        },
        {
          id: q3Id,
          v: 1,
          type: 'mcq',
          stem: 'Tính đạo hàm của $y = x^3 - 3x$.',
          options: ["$y' = 3x^2 - 3$", "$y' = 3x^2$", "$y' = x^2 - 3$", "$y' = 3x - 3$"],
          answer: 0,
          answerKnown: true,
          points: 3,
          topic: 'Phương trình',
          level: 0,
          explanation: '**Bước 1:** Áp dụng quy tắc lũy thừa.\n- Thu được $y\' = 3x^2 - 3$.',
          solutionSteps: ['**Đạo hàm:** $(x^3)\' = 3x^2$', 'Suy ra $y\' = 3x^2 - 3$.'],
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
    assert.ok(kvPut.ok, `kvPut failed ${kvPut.status}: ${await kvPut.text()}`);

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Lỗi 47: giả lập dữ liệu cũ từ máy chủ thiếu state.prefs khi tải lần đầu
    let corruptedPrefsOnce = true;
    await page.route('**/api/kv?key=state', async (route) => {
      if (!corruptedPrefsOnce) return route.continue();
      corruptedPrefsOnce = false;
      const realRes = await route.fetch();
      const body = await realRes.json();
      if (body?.value && typeof body.value === 'object') {
        delete body.value.prefs;
      }
      await route.fulfill({response: realRes, json: body});
    });

    await page.route('**/api/exports/preflight', async (route) => {
      await route.fulfill({
        status: 200,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          ready: true,
          needsAttention: true,
          pageBreakAlignment: {
            editorPageCount: 1,
            estimatedPageCount: 1,
            paperLabel: 'A4 dọc',
            pageMismatches: [],
          },
          ocrReviewItems: [],
          blockingIssues: [],
          warnings: [
            {code: 'independent_check_mismatch', message: 'Câu 1 đang lệch đáp án độc lập.'},
            {code: 'independent_check_inconclusive', message: 'Câu 2 chưa đủ căn cứ kiểm độc lập.'},
          ],
        }),
      });
    });

    await page.route(`**/api/exams/${examId}/matrix/approve`, async (route) => {
      await route.fulfill({
        status: 200,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          plan: {subject: 'Toán', grade: '12', slots: [{ordinal: 0, topic: 'Phương trình', type: 'mcq', level: 0, points: 4}]},
          sources: [],
        }),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/generate`, async (route) => {
      await route.fulfill({
        status: 200,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          jobId: 'job-regen-q1',
          status: 'complete',
          providerFamily: 'gemini',
          proposal: {
            questions: [
              {
                id: q1Id,
                type: 'mcq',
                stem: 'Phương trình $x^2 - 5x + 6 = 0$ có tổng hai nghiệm bằng bao nhiêu?',
                options: ['5', '-5', '6', '-6'],
                answer: 0,
                answerKnown: true,
                points: 4,
                topic: 'Phương trình',
                level: 0,
                explanation: '**Theo định lí Viète:** $x_1 + x_2 = 5$.',
              },
            ],
          },
        }),
      });
    });

    await page.route(`**/api/exams/${examId}/proposals/job-regen-q1/confirm`, async (route) => {
      await route.fulfill({status: 200, headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ok: true})});
    });

    await page.goto(base, {waitUntil: 'networkidle'});
    await page.locator('.paper-scroll .paper').waitFor();
    assert.match(await page.locator('.design-side-actions [data-action="memory"]').innerText(), /Cách ra đề \(0\)/);

    // V2 toast: tạo đề mới không prefs -> không hiện "0 yêu cầu được áp dụng"
    await page.locator('.header-actions [data-action="new"], .design-rail [data-action="new"]').first().click();
    await page.locator('#dialog[open] [data-action="create-blank"]').click();
    const toastText = await page.locator('#toast').innerText();
    assert.ok(!toastText.includes('0 yêu cầu được áp dụng'), `Toast lỗi V2 vẫn xuất hiện: ${toastText}`);

    // Quay lại đề seed UI01
    await page.locator('[data-action="library"]').first().click();
    await page.locator(`#dialog[open] [data-action="open-exam"][data-id="${examId}"]`).click();
    await page.locator(`#q-${q1Id}`).waitFor();

    // Student view: 0 solutions, 0 answers, 0 dual-solution actions
    assert.equal(await page.locator('.paper .dual-solution-grid').count(), 0);
    assert.equal(await page.locator('.paper .dual-solution-actions').count(), 0);
    assert.equal(await page.locator('.paper .answer-area').count(), 0);

    // Teacher view
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').first().click();
    await page.locator(`#q-${q1Id} .dual-solution-grid`).waitFor({state: 'visible'});

    // A1 trên câu 3 (không dual-grid): chỉ 1 khối Markdown+KaTeX sạch, không raw **Bước 1:**, click mở Tiptap -> Xong quay lại view
    const q3Area = page.locator(`#q-${q3Id} .answer-area`);
    await q3Area.scrollIntoViewIfNeeded();
    await q3Area.locator('.solution-short-view strong').waitFor({state: 'visible'});
    assert.ok((await q3Area.locator('.solution-short-view .katex').count()) >= 1);
    assert.equal(await q3Area.locator('.solution-short-pane .tiptap').count(), 0);
    assert.ok(!(await q3Area.locator('.solution-short-pane').innerText()).includes('**Bước 1:**'));

    await q3Area.locator('[data-action="toggle-solution-edit"]').first().click();
    await q3Area.locator('.solution-short-pane .tiptap').waitFor({state: 'visible'});
    await q3Area.locator('[data-action="close-solution-edit"]').click();
    await q3Area.locator('.solution-short-view strong').waitFor({state: 'visible'});

    // solutionSteps render sạch & sửa giữ mảng + UUID + v + Undo
    await q3Area.locator('[data-mode="steps"]').click();
    await q3Area.locator('.solution-steps-view .solution-steps-list li').first().waitFor({state: 'visible'});
    assert.ok(!(await q3Area.locator('.solution-steps-pane').innerText()).includes('**Đạo hàm:**'));
    await q3Area.locator('button[data-action="toggle-steps-edit"]').click();
    const stepsEditor = q3Area.locator('[data-rich-field="solutionSteps"] .tiptap');
    await stepsEditor.waitFor({state: 'visible'});
    await stepsEditor.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Buoc bo sung UI01');
    await q3Area.locator('[data-action="close-steps-edit"]').click();
    await page.waitForTimeout(300);
    const kvAfterSteps = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    const q3Saved = kvAfterSteps.value.exams.find((x) => x.id === examId).questions.find((x) => x.id === q3Id);
    assert.equal(q3Saved.id, q3Id);
    assert.ok(q3Saved.v >= 2);
    assert.ok(Array.isArray(q3Saved.solutionSteps) && q3Saved.solutionSteps.some((s) => s.includes('Buoc bo sung UI01')));

    // Lỗi 44 + BE02 side-by-side 2 cột trên 1280x720 + ảnh chụp màn hình
    const q1Card = page.locator(`#q-${q1Id}`);
    await q1Card.locator('.dual-solution-grid').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const authorBox = await q1Card.locator('.dual-solution-col.is-author').boundingBox();
    const indBox = await q1Card.locator('.dual-solution-col.is-independent').boundingBox();
    assert.ok(authorBox && indBox);
    assert.ok(authorBox.x + authorBox.width <= indBox.x + 2, 'Hai lời giải phải xếp cạnh nhau theo 2 cột trên PC 1280x720');
    assert.equal(await q1Card.locator('[data-action="toggle-solution-edit"]:visible').count(), 1);

    assert.match(await q1Card.locator('.dual-solution-col.is-independent').innerText(), /Khác họ/);
    assert.match(await q1Card.locator('.dual-solution-col.is-independent').innerText(), /Lệch đối chiếu/);
    assert.match(await q1Card.locator('.dual-solution-col.is-independent').innerText(), /deepseek-reasoner/);
    assert.match(await q1Card.locator('.dual-solution-option-verdicts').innerText(), /B: Đúng/);

    const q2Ind = page.locator(`#q-${q2Id} .dual-solution-col.is-independent`);
    assert.ok(await q2Ind.evaluate((el) => el.classList.contains('is-inconclusive') && !el.classList.contains('is-mismatch')));
    assert.match(await q2Ind.innerText(), /Chưa đủ căn cứ/);
    assert.ok((await page.locator(`#q-${q2Id} .dual-solution-badge .katex, #q-${q2Id} .dual-solution-meta .katex`).count()) >= 1);

    await fs.promises.mkdir(path.dirname(SHOT_PATH), {recursive: true});
    await page.screenshot({path: SHOT_PATH});

    // Inline Kiểm lại độc lập trên Q1: mở đúng hộp kiểm chứng cho Q1
    await q1Card.locator('[data-action="q-recheck"]').click();
    await page.locator('#dialog[open] #question-check-form').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Kiểm tra Lỗi 45 preflight không gắn nhầm nhãn OCR khi chỉ có cảnh báo kiểm độc lập
    await page.locator('.header-actions [data-action="export"], .editing-bar [data-action="export"]').first().click();
    await page.locator('#export-preflight-panel[data-preflight-loaded="true"]').waitFor({state: 'visible'});
    const preflightText = await page.locator('#export-preflight-panel').innerText();
    assert.ok(!preflightText.includes('Cần rà soát ngắt trang / OCR trước khi in'), `Preflight gắn sai nhãn OCR: ${preflightText}`);
    assert.match(preflightText, /đối chiếu|căn cứ/i);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Inline Sửa câu trên Q1: Hủy không đổi, Lưu giữ UUID, tăng v, Undo khôi phục đúng Q1
    await q1Card.locator('[data-action="q-inline-edit"]').click();
    await page.locator('#inline-question-edit-form').waitFor({state: 'visible'});
    await page.locator('#inline-question-edit-form [name="stem"]').fill('Tam thời chưa lưu');
    await page.locator('#dialog [data-action="close"]').first().click();
    assert.match(await q1Card.innerText(), /x\^2 - 5x \+ 6|Tìm tất cả nghiệm/);

    await q1Card.locator('[data-action="q-inline-edit"]').click();
    await page.locator('#inline-question-edit-form [name="answer"]').selectOption('1');
    await page.locator('#inline-question-edit-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    assert.match(await q1Card.locator('.answer-area .key').innerText(), /Câu v2/);

    await page.locator('[data-action="undo"]').first().click();
    await page.waitForFunction((id) => document.querySelector(`#q-${id} .answer-area .key`)?.textContent === 'Câu v1', q1Id);

    // Inline Sinh lại câu này trên Q1: mở modal xem trước, xác nhận mới ghi, giữ UUID & tăng v
    await q1Card.locator('[data-action="q-regenerate"]').click();
    await page.locator('#dialog[open] [data-action="confirm-matrix-action"]').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="confirm-matrix-action"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.waitForFunction((id) => document.querySelector(`#q-${id} .answer-area .key`)?.textContent === 'Câu v2', q1Id);
    assert.match(await q1Card.innerText(), /định lí Viète|tổng hai nghiệm/i);

    assert.deepEqual(pageErrors, []);
  } finally {
    await cleanup();
  }
});
