import {openWorkspaceLibrary, openLibraryExam} from './open-workspace-library.mjs';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import {chromium} from 'playwright-core';

import {approveQuestion, isApproved} from '../assets/ui/core.js';
import {buildVariantPlan, variantStemPreviewHTML} from '../assets/ui/mvp.js';
import {chromePath} from '../runtime.mjs';
import {computeClientAnalyticsSummary, renderAnalyticsModalHTML} from '../assets/ui/vip-tools.js';

const ROOT = process.cwd();
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');
const FIXTURE_PATH = path.join(ROOT, 'tests', 'fixtures', 'qa-25-bugs.json');
const ROOT_CLIENT_MODULES = [
  'assets/ui/assistant-sources.js',
  'assets/ui/citation-context.js',
  'exam-rooms.js',
  'assets/ui/home.js',
  'assets/ui/lesson-picker.js',
  'assets/ui/sketch-board.js',
  'assets/ui/vip-tools.js',
  'assets/ui/voice-input.js',
  'assets/ui/bulk-solutions.js',
  'assets/ui/select-menu.js',
];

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
  if (!proc || proc.exitCode !== null) return;
  try {
    proc.kill();
  } catch {
    return;
  }
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32' && proc.pid) {
          spawnSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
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

async function startMvpServer(port, dataDir) {
  const proc = spawn(process.execPath, [path.join(ROOT, 'mvp-server.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      APP_DATA_DIR: dataDir,
      NO_PROXY: '127.0.0.1,localhost',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  proc.stderr?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`mvp-server thoát sớm (${proc.exitCode}):\n${logs}`);
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return {proc, base};
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  await stopProcess(proc);
  throw new Error(`Timeout chờ mvp-server trên ${base}:\n${logs}`);
}

async function startFastApiBackend(port, dataDir) {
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
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Uvicorn thoát sớm (${proc.exitCode}):\n${logs}`);
    try {
      const res = await fetch(`${base}/api/status`);
      if (res.ok) return {proc, base};
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  await stopProcess(proc);
  throw new Error(`Timeout chờ FastAPI trên ${base}:\n${logs}`);
}

function hydrateExamForApp(rawExam, {approvedIndices = []} = {}) {
  const exam = structuredClone(rawExam);
  exam.subject ??= 'Toán';
  exam.grade ??= '10';
  exam.minutes ??= 45;
  exam.school ??= 'TRƯỜNG THPT · KIỂM THỬ';
  exam.department ??= '';
  exam.workflowStatus ??= 'draft';
  exam.instructions ??= 'Đọc kỹ và làm theo yêu cầu.';
  exam.sample ??= false;
  exam.revision ??= 1;
  exam.updated ??= Date.now();
  exam.docs ??= [];
  exam.data ??= [];
  exam.matrix ??= [{topic: 'Tổng hợp', targets: [1, 0, 0, 0]}];
  exam.matrixConfirmed ??= true;
  exam.quote ??= {text: '', chosen: null, versions: []};
  exam.appliedPrefs ??= [];
  exam.chat ??= [];
  exam.history ??= [];
  exam.undo ??= [];
  exam.redo ??= [];
  exam.questions = (exam.questions || []).map((q, idx) => {
    const next = {
      v: 1,
      topic: 'Tổng hợp',
      level: 0,
      options: [],
      explanation: '',
      ...q,
    };
    if (approvedIndices.includes(idx)) {
      approveQuestion(next, 1700000000000 + idx);
    }
    return next;
  });
  return exam;
}

test('t9 · mvp-server.mjs phục vụ đủ 10 root ES module với text/javascript và chạy sạch trên Chrome', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-mvp-srv-'));
  const port = await freePort();
  const {proc, base} = await startMvpServer(port, dataDir);
  let browser;
  try {
    for (const file of ROOT_CLIENT_MODULES) {
      const res = await fetch(`${base}/${file}`);
      assert.equal(res.status, 200, `${file} phải trả HTTP 200`);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      assert.ok(ct.startsWith('text/javascript'), `${file} phải có MIME text/javascript, nhận: ${ct}`);
    }

    const chrome = chromePath();
    browser = await chromium.launch({headless: true, executablePath: chrome});
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    const pageErrors = [];
    const failedModules = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      const url = new URL(res.url());
      if (url.pathname.endsWith('.js') && res.status() >= 400) {
        failedModules.push(`${res.status()} ${url.pathname}`);
      }
    });
    await page.goto(base, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => Boolean(document.querySelector('header.top')), {timeout: 15000});
    await page.waitForTimeout(400);
    const bodyText = await page.locator('body').innerText();
    assert.ok(!bodyText.includes('Chưa tải được bàn soạn'), 'Không được hiện màn hình lỗi module');
    assert.equal(await page.locator('.workspace > .sidebar').count(), 1, 'Nguồn phải nằm trong workspace hợp lệ sau merge');
    assert.equal(await page.locator('.workspace .paper').count(), 1, 'Tờ đề phải nằm trong workspace');
    assert.doesNotMatch(bodyText, /<\s+(?:div|section|input|button|span)\b/, 'Không hiển thị thẻ HTML bị tách khoảng trắng thành văn bản');
    assert.deepEqual(failedModules, [], `Module lỗi HTTP: ${failedModules.join(', ')}`);
    assert.deepEqual(pageErrors, [], `Lỗi JS trên trang: ${pageErrors.join(', ')}`);
  } finally {
    await browser?.close();
    await stopProcess(proc);
    fs.rmSync(dataDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  }
});

test('t9 · mvp.js render LaTeX an toàn khi chọn câu và gom variant.sections cho đề BGD nhiều dạng', () => {
  // 1. Render LaTeX, cắt an toàn không xẻ $...$ và chống XSS
  const mathHtml = variantStemPreviewHTML('Tính $\\frac{3}{4}$ và <script>alert(1)</script>.');
  assert.match(mathHtml, /class="katex"/);
  assert.ok(!mathHtml.includes('<script>'));
  assert.ok(mathHtml.includes('&lt;script&gt;'));

  const longMathStem =
    'Cho biểu thức dài hơn chín mươi ký tự có chứa công thức bậc hai ở cuối câu như sau: $\\frac{x^2 - 4x + 3}{x - 1} = 0$ với điều kiện xác định.';
  const truncatedHtml = variantStemPreviewHTML(longMathStem, 90);
  assert.match(truncatedHtml, /class="katex"/, 'Công thức vượt mốc 90 ký tự vẫn không bị cắt nửa chừng');
  assert.ok(!truncatedHtml.includes('$\\frac'), 'Không được để sót LaTeX thô do cắt chuỗi giữa chừng');

  // 2. Đề BGD nhiều dạng (mixedExam): 5 MCQ + 2 Đ/S + 2 TLN + 1 Tự luận (1 đơn vị)
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
  const mixed = fixture.mixedExam;
  const plan9 = buildVariantPlan(mixed, mixed.questions.slice(0, 9).map((q) => q.id), true);
  assert.equal(plan9.valid, true);
  assert.equal(plan9.variantCount, 5);
  assert.equal(plan9.hasMcqSection, true);
  assert.deepEqual(plan9.sections, fixture.variant.sections);
  assert.equal(plan9.fixedSections.length, 0);

  // Chọn cả bài Tự luận cuối (1 đơn vị) -> vẫn mở mã đề, phần 1 đơn vị không đưa vào sections để giữ nguyên thứ tự
  const planAll10 = buildVariantPlan(mixed, mixed.questions.map((q) => q.id), true);
  assert.equal(planAll10.valid, true);
  assert.equal(planAll10.variantCount, 5);
  assert.deepEqual(planAll10.sections, fixture.variant.sections);
  assert.equal(planAll10.fixedSections.length, 1);
  assert.deepEqual(planAll10.fixedSections[0].questionIds, [mixed.questions[9].id]);

  // 3. Phần Đúng-Sai trước Trắc nghiệm và một phần chỉ có 1 khối ngữ liệu (1 đơn vị)
  const tfFirstExam = {
    questions: [
      {id: 'tf1', type: 'truefalse', passageId: 'p1', stem: 'Ý 1'},
      {id: 'tf2', type: 'truefalse', passageId: 'p1', stem: 'Ý 2'},
      {id: 'm1', type: 'mcq', stem: 'MCQ 1'},
      {id: 'm2', type: 'mcq', stem: 'MCQ 2'},
      {id: 'm3', type: 'mcq', stem: 'MCQ 3'},
    ],
  };
  const tfFirstPlan = buildVariantPlan(tfFirstExam, tfFirstExam.questions.map((q) => q.id), true);
  assert.equal(tfFirstPlan.valid, true);
  assert.equal(tfFirstPlan.hasMcqSection, true);
  assert.equal(tfFirstPlan.variantCount, 3);
  assert.deepEqual(tfFirstPlan.sections, [{questionIds: ['m1', 'm2', 'm3'], shuffleOptions: true}]);
  assert.equal(tfFirstPlan.fixedSections.length, 1);

  // Chỉ chọn phần có 1 đơn vị -> không mở trộn mã đề
  const singleUnitOnly = buildVariantPlan(tfFirstExam, ['tf1', 'tf2'], false);
  assert.equal(singleUnitOnly.valid, false);
  assert.equal(singleUnitOnly.sections.length, 0);
});

test('t9 · vip-tools.js hiển thị E/F, phân bố hiệu lực 2 hướng và đồng bộ số câu đã duyệt', () => {
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));

  // 1. Đề MCQ A-F (2..6 phương án)
  const mcqs = fixture.mixedExam.questions.filter((q) => q.type === 'mcq').map((q, idx) => {
    const item = {...q, v: 1, explanation: 'Lời giải'};
    if (idx < 2) approveQuestion(item);
    return item;
  });
  const mcqSummary = computeClientAnalyticsSummary({minutes: 45, questions: mcqs});
  assert.equal(mcqSummary.approvedCount, 2);
  assert.equal(mcqSummary.answerDistribution.E, 1);
  assert.equal(mcqSummary.answerDistribution.F, 1);
  assert.equal(mcqSummary.answerDistribution.totalMcq, 5);
  assert.equal(mcqSummary.issues.some((i) => i.code === 'incomplete_options'), false);

  const mcqModalHtml = renderAnalyticsModalHTML(mcqSummary, {questions: mcqs});
  assert.match(mcqModalHtml, /\(A \/ B \/ C \/ D \/ E \/ F\)/);
  assert.match(mcqModalHtml, /<b>E<\/b>/);
  assert.match(mcqModalHtml, /<b>F<\/b>/);
  assert.match(mcqModalHtml, /<strong>2<span>\/5<\/span><\/strong>/);

  // 2. Đề 2 hướng (choiceGroup chỉ nằm trên matrix cho câu Tự luận nhánh A)
  const twoTrack = structuredClone(fixture.twoTrackExam);
  delete twoTrack.questions[1].choiceGroup;
  twoTrack.questions[0].v = 1;
  approveQuestion(twoTrack.questions[0]);
  twoTrack.questions[2].v = 1;
  twoTrack.questions[2].check = {version: 1, status: 'approved'};
  twoTrack.questions[3].v = 2;
  twoTrack.questions[3].approval = {version: 1, status: 'approved'}; // phiên bản cũ -> không tính đã duyệt

  const twoSummary = computeClientAnalyticsSummary(twoTrack);
  assert.equal(twoSummary.totalQuestions, 4);
  assert.equal(twoSummary.totalPoints, 10);
  assert.equal(twoSummary.estimatedMinutes, 6);
  assert.equal(twoSummary.approvedCount, twoTrack.questions.filter(isApproved).length);
  assert.equal(twoSummary.approvedCount, 2);
  assert.deepEqual(twoSummary.levelDistribution.map((l) => l.percent), [33.3, 66.7, 0, 0]);
  assert.deepEqual(
    twoSummary.typeDistribution.map((t) => [t.type, t.count, t.points]),
    [
      ['mcq', 1, 2],
      ['short', 2, 8],
    ],
  );

  const twoModalHtml = renderAnalyticsModalHTML(twoSummary, twoTrack);
  assert.match(twoModalHtml, /<strong>10<span>\/10đ<\/span><\/strong>/);
  assert.match(twoModalHtml, /<strong>6<span>\/45p<\/span><\/strong>/);
  assert.match(twoModalHtml, /<strong>2<span>\/4<\/span><\/strong>/);
  assert.ok(!twoModalHtml.includes('Tự luận: <b>0</b>'), 'Không hiện chip 0 câu cho hướng không chọn');
});

test('t9 · Chrome E2E (1280x720 & 1440x900): xuất nhiều phần với LaTeX/ZIP/QR và Phân tích E/F + 2 hướng khớp thanh đáy', async (t) => {
  if (!fs.existsSync(PYTHON_EXE)) {
    t.skip('Thiếu backend/.venv/Scripts/python.exe');
    return;
  }
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
  const mixedExam = hydrateExamForApp(fixture.mixedExam, {approvedIndices: [0, 1, 2]});
  const twoTrackExam = hydrateExamForApp(fixture.twoTrackExam, {approvedIndices: [0, 2]});
  delete twoTrackExam.questions[1].choiceGroup;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-e2e-'));
  const backendPort = await freePort();
  const {proc, base} = await startFastApiBackend(backendPort, dataDir);
  let browser;
  try {
    const seedRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {version: 1, current: mixedExam.id, exams: [mixedExam, twoTrackExam], prefs: []},
      }),
    });
    assert.equal(seedRes.status, 200);

    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const pageErrors = [];
    const failedAssets = [];
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      const url = new URL(res.url());
      if (url.pathname.endsWith('.js') && res.status() >= 400) failedAssets.push(`${res.status()} ${url.pathname}`);
    });

    await page.goto(base, {waitUntil: 'networkidle'});
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 15000});

    // Kiểm tra thanh đáy & Phân tích cho mixedExam ở 1280x720 (biểu đồ E/F + số duyệt khớp thanh đáy)
    const stripApproval = await page.locator('.wf-step-edit small').innerText();
    const footerText = await page.locator('.main-footer .footer-legacy-meta').innerText();
    assert.equal(stripApproval.trim(), '3/10');
    assert.match(footerText, /3 câu đã duyệt/);

    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});
    const mixedAnalytics = await page.evaluate(() => {
      const modal = document.querySelector('#dialog .analytics-modal');
      const kpis = [...modal.querySelectorAll('.analytics-kpi')].map((el) => el.textContent.replace(/\s+/g, ' ').trim());
      const ansHeading = modal.querySelector('.analytics-sec-head h3')?.textContent?.trim() || '';
      const ansRows = [...modal.querySelectorAll('.analytics-ans-row')].map((row) => ({
        letter: row.querySelector('b')?.textContent?.trim(),
        value: row.querySelector('small')?.textContent?.trim(),
      }));
      return {kpis, ansHeading, ansRows, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1};
    });
    assert.equal(mixedAnalytics.overflowX, false);
    assert.ok(mixedAnalytics.kpis.some((k) => k.includes('Câu đã duyệt') && k.includes('3/10')), JSON.stringify(mixedAnalytics.kpis));
    assert.equal(mixedAnalytics.ansHeading, 'Phân bố đáp án trắc nghiệm (A / B / C / D / E / F)');
    assert.deepEqual(mixedAnalytics.ansRows.map((r) => r.letter), ['A', 'B', 'C', 'D', 'E', 'F']);
    assert.equal(mixedAnalytics.ansRows.find((r) => r.letter === 'E')?.value, '1 (20%)');
    assert.equal(mixedAnalytics.ansRows.find((r) => r.letter === 'F')?.value, '1 (20%)');
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Mở Xuất đề: kiểm tra LaTeX, chọn đủ 10 câu (gồm Tự luận 1 đơn vị), gửi variant.sections, preview và tải ZIP + QR
    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await page.locator('#dialog[open] #export-variants').waitFor({state: 'visible'});
    await page.locator('#export-variants summary').click();

    const katexCount = await page.locator('#export-variants label.consent .katex').count();
    assert.ok(katexCount >= 4, `Danh sách chọn câu phải render công thức KaTeX (thấy ${katexCount})`);
    const rawVariantText = await page.locator('#export-variants fieldset').innerText();
    assert.ok(!rawVariantText.includes('$\\frac'), 'Không được lộ LaTeX thô chưa render');

    const boxes = page.locator('#export-variants input[data-kind]');
    const boxCount = await boxes.count();
    assert.equal(boxCount, 10);
    for (let i = 0; i < boxCount; i += 1) await boxes.nth(i).check();
    await page.locator('#export-shuffle-options').check();

    const variantState = await page.evaluate(() => ({
      shuffleDisabled: document.querySelector('#export-shuffle-options')?.disabled,
      packHidden: document.querySelector('[data-variant-pack]')?.hidden,
      codes: [...document.querySelectorAll('#export-variant-code option')].map((o) => o.textContent),
      status: document.querySelector('[data-variant-status]')?.textContent || '',
    }));
    assert.equal(variantState.shuffleDisabled, false);
    assert.equal(variantState.packHidden, false);
    assert.deepEqual(variantState.codes, ['Đề gốc', 'Mã đề 101', 'Mã đề 102', 'Mã đề 103', 'Mã đề 104', 'Mã đề 105']);
    assert.match(variantState.status, /3 phần trộn/);
    assert.match(variantState.status, /một đơn vị giữ nguyên thứ tự/);

    // Preview Mã đề 102 và kiểm tra payload gửi variant.sections
    await page.locator('#export-variant-code').selectOption('1');
    const [previewReq, previewRes] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/preview-variant') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/preview-variant') && r.request().method() === 'POST'),
      page.locator('[data-action="preview-variant"]').click(),
    ]);
    assert.equal(previewRes.status(), 200);
    const previewBody = previewReq.postDataJSON();
    assert.deepEqual(previewBody.variant.sections, fixture.variant.sections);
    await page.locator('#dialog .variant-preview').waitFor({state: 'visible'});
    const previewItems = await page.locator('#dialog .variant-preview ol > li').allInnerTexts();
    assert.match(previewItems.at(-1) || '', /Câu gốc 10/, 'Bài Tự luận (1 đơn vị) phải giữ nguyên vị trí cuối');

    // Xuất Bộ HTML (.zip): nếu preflight hiện hộp xác nhận bản nháp thì xác nhận rồi kiểm tra payload gửi sections + ZIP
    let capturedPackReq = null;
    const onPackReq = (r) => {
      if (r.url().includes('/api/save-export') && r.method() === 'POST') capturedPackReq = r;
    };
    page.on('request', onPackReq);
    await page.locator('[data-variant-pack] [data-action="export-pack"][data-format="html"]').click();
    const confirmOrLink = page.locator('#dialog [data-action="export-file"][data-confirmed="true"], #dialog .saved-export-link').first();
    await confirmOrLink.waitFor({state: 'visible', timeout: 15000});
    if ((await page.locator('#dialog [data-action="export-file"][data-confirmed="true"]').count()) > 0) {
      const [cReq, cRes] = await Promise.all([
        page.waitForRequest((r) => r.url().includes('/api/save-export') && r.method() === 'POST'),
        page.waitForResponse((r) => r.url().includes('/api/save-export') && r.request().method() === 'POST'),
        page.locator('#dialog [data-action="export-file"][data-confirmed="true"]').click(),
      ]);
      capturedPackReq = cReq;
      assert.equal(cRes.status(), 200);
    }
    page.off('request', onPackReq);
    assert.ok(capturedPackReq, 'Phải gửi yêu cầu POST /api/save-export');
    assert.deepEqual(capturedPackReq.postDataJSON().sections, fixture.variant.sections);
    await page.locator('#dialog .saved-export-link').waitFor({state: 'visible'});
    const packLinkText = await page.locator('#dialog .modal-body p').first().innerText();
    assert.match(packLinkText, /5 mã đề/);
    const packUrl = await page.locator('#dialog .saved-export-link').getAttribute('href');
    const packZip = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}${packUrl}`)).arrayBuffer()));
    assert.deepEqual(
      Object.keys(packZip.files).sort(),
      [
        'GIAO_VIEN/Doi_chieu_dap_an.html',
        'HOC_SINH/Ma_101.html',
        'HOC_SINH/Ma_102.html',
        'HOC_SINH/Ma_103.html',
        'HOC_SINH/Ma_104.html',
        'HOC_SINH/Ma_105.html',
      ],
    );
    const teacherKeyHtml = await packZip.file('GIAO_VIEN/Doi_chieu_dap_an.html').async('string');
    assert.match(teacherKeyHtml, /<tr><th scope='row'>10<\/th><td>Xem hướng dẫn chấm <small>\(gốc: 10\)<\/small><\/td>/);
    assert.match(teacherKeyHtml, /PA gốc/);

    // Quay lại xuất đề, kiểm tra checkbox vẫn giữ và xuất Gói khóa đáp án & QR (.zip)
    await page.locator('#dialog [data-action="export"]').first().click();
    await page.locator('#dialog [data-variant-pack]').waitFor({state: 'visible'});
    const [qrReq, qrRes] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/tnmaker-pack') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/tnmaker-pack') && r.request().method() === 'POST'),
      page.locator('[data-variant-pack] [data-action="export-tnmaker"]').click(),
    ]);
    assert.equal(qrRes.status(), 200);
    assert.deepEqual(qrReq.postDataJSON().sections, fixture.variant.sections);
    const qrJson = await qrRes.json();
    assert.deepEqual(qrJson.codes, ['101', '102', '103', '104', '105']);
    const qrZip = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}${qrJson.url}`)).arrayBuffer()));
    assert.ok(qrZip.file('DapAn.xlsx'));
    assert.ok(qrZip.file('QR_DapAn.png'));
    const xlsxZip = await JSZip.loadAsync(await qrZip.file('DapAn.xlsx').async('nodebuffer'));
    const sheetXml = await xlsxZip.file('xl/worksheets/sheet1.xml').async('string');
    for (const code of ['101', '102', '103', '104', '105']) {
      assert.ok(sheetXml.includes(`>${code}<`), `DapAn.xlsx thiếu mã ${code}`);
    }
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Chuyển sang đề 2 hướng ở viewport 1440x900 và đối chiếu thống kê hiệu lực + số duyệt khớp thanh đáy
    await page.setViewportSize({width: 1440, height: 900});
    await openWorkspaceLibrary(page);
    await openLibraryExam(page,twoTrackExam.id);
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    const twoStripApproval = await page.locator('.wf-step-edit small').innerText();
    const twoFooterText = await page.locator('.main-footer .footer-legacy-meta').innerText();
    assert.equal(twoStripApproval.trim(), '2/4');
    assert.match(twoFooterText, /2 câu đã duyệt/);

    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});
    const twoAnalytics = await page.evaluate(() => {
      const modal = document.querySelector('#dialog .analytics-modal');
      return {
        kpis: [...modal.querySelectorAll('.analytics-kpi')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
        chips: [...modal.querySelectorAll('.analytics-type-chips .pill')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.equal(twoAnalytics.overflowX, false);
    assert.ok(twoAnalytics.kpis.some((k) => k.includes('Tổng điểm') && k.includes('10/10đ')), JSON.stringify(twoAnalytics.kpis));
    assert.ok(twoAnalytics.kpis.some((k) => k.includes('Thời lượng ước tính') && k.includes('6/45p')), JSON.stringify(twoAnalytics.kpis));
    assert.ok(twoAnalytics.kpis.some((k) => k.includes('Câu đã duyệt') && k.includes('2/4')), JSON.stringify(twoAnalytics.kpis));
    assert.equal(twoAnalytics.chips.length, 2, JSON.stringify(twoAnalytics.chips));
    assert.ok(twoAnalytics.chips.some((c) => c.includes('1 câu') && c.includes('2đ')), JSON.stringify(twoAnalytics.chips));
    assert.ok(twoAnalytics.chips.some((c) => c.includes('2 câu') && c.includes('8đ')), JSON.stringify(twoAnalytics.chips));

    assert.deepEqual(failedAssets, []);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await stopProcess(proc);
    fs.rmSync(dataDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  }
});
