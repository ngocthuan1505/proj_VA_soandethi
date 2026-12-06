import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

import {
 GDPT_2018_PRESETS,
 buildExamMatrixFromPreset,
 buildTeachingMatrixModelFromPreset,
 computeMatrixYccdAlignment,
 buildMatrixActionDraft,
 applyApprovedMatrixAction,
 renderMatrixActionApprovalModalHTML,
 createProposalTelemetryState,
 reduceProposalSseState,
 renderLiveTelemetryHTML,
 streamProposalEvents,
} from '../matrix-chat.js';
import {chromePath} from '../runtime.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');
const FIXTURE = JSON.parse(
 fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'gdpt-2018-workshop.json'), 'utf8'),
);

function sseFrame(event, data, id) {
 return `${id != null ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function makeExamContext(examObj) {
 let current = structuredClone(examObj);
 return {
  exam: () => current,
  change: (_label, fn) => {
   fn(current);
   current.revision = Number(current.revision || 1) + 1;
  },
  persist: async () => true,
 };
}

test('t10 · 4 mẫu GDPT 2018 khớp fixture Workshop và computeMatrixYccdAlignment bắt đúng thiếu / lệch điểm / lệch YCCĐ', () => {
 assert.equal(GDPT_2018_PRESETS.length, 4);
 for (const fx of FIXTURE.fixtures) {
  const built = buildExamMatrixFromPreset(fx.id);
  assert.ok(built, `Phải dựng được ma trận cho mẫu ${fx.id}`);
  assert.equal(built.preset.id, fx.id);
  const tmModel = buildTeachingMatrixModelFromPreset(fx.id);
  assert.ok(tmModel && tmModel.gdptPresetId === fx.id);

  const emptyExam = {id: `ex-${fx.id}`, revision: 1, matrix: built.matrix, matrixMeta: built.matrixMeta, questions: []};
  const emptyAlign = computeMatrixYccdAlignment(emptyExam);
  assert.equal(emptyAlign.ok, false);
  assert.equal(emptyAlign.totalStoredSlots, fx.expected.storedSlots);
  assert.equal(emptyAlign.missingTotal, fx.expected.storedSlots);

  if (fx.expected.choiceGroups) {
   assert.deepEqual(emptyAlign.tracks, ['A', 'B']);
   assert.equal(emptyAlign.trackTotals.A.expectedSlots, fx.expected.effective.A.slots);
   assert.equal(emptyAlign.trackTotals.A.expectedPointsP100, fx.expected.effective.A.pointsP100);
   assert.equal(emptyAlign.trackTotals.B.expectedSlots, fx.expected.effective.B.slots);
   assert.equal(emptyAlign.trackTotals.B.expectedPointsP100, fx.expected.effective.B.pointsP100);
  } else {
   assert.equal(emptyAlign.expectedPointsP100, fx.expected.effective.all.pointsP100);
  }
 }

 const cvBuilt = buildExamMatrixFromPreset('cv7991-21');
 const fullQuestions = [];
 for (const cell of FIXTURE.fixtures[0].cells) {
  for (let i = 0; i < cell.count; i += 1) {
   fullQuestions.push({
    id: `q-${cell.cellId}-${i}`,
    v: 1,
    type: cell.type,
    level: cell.level,
    topic: cell.topic,
    chapter: cell.chapter,
    requirement: cell.requirement,
    cellId: cell.cellId,
    slotId: `cv7991-21/${cell.cellId}/${i}`,
    points: cell.points,
    stem: `Câu hỏi ${cell.cellId} #${i + 1} với $f(x)=x^2+1$`,
   });
  }
 }

 const okAlign = computeMatrixYccdAlignment({id: 'ex-ok', revision: 2, matrix: cvBuilt.matrix, matrixMeta: cvBuilt.matrixMeta, questions: fullQuestions});
 assert.equal(okAlign.ok, true);
 assert.equal(okAlign.missingTotal, 0);
 assert.equal(okAlign.pointIssueCount, 0);
 assert.equal(okAlign.yccdIssueCount, 0);

 const mutated = structuredClone(fullQuestions);
 mutated.pop(); // thiếu 1 câu ở toi-uu-v
 mutated[0].points = 0.5; // lệch điểm ở don-dieu-b
 mutated[8].requirement = 'YCCĐ khác với ma trận đã duyệt'; // lệch YCCĐ ở cuc-tri-h
 const badAlign = computeMatrixYccdAlignment({id: 'ex-bad', revision: 2, matrix: cvBuilt.matrix, matrixMeta: cvBuilt.matrixMeta, questions: mutated});
 assert.equal(badAlign.ok, false);
 assert.equal(badAlign.missingTotal, 1);
 assert.equal(badAlign.pointIssueCount, 1);
 assert.equal(badAlign.yccdIssueCount, 1);
 assert.equal(badAlign.cells.find((c) => c.cellId === 'toi-uu-v')?.status, 'missing');
 assert.equal(badAlign.cells.find((c) => c.cellId === 'don-dieu-b')?.status, 'points_mismatch');
 assert.equal(badAlign.cells.find((c) => c.cellId === 'cuc-tri-h')?.status, 'yccd_mismatch');
});

test('t10 · Fixture SSE đọc frame bị cắt chunk, cập nhật kênh AI/failover và tiến độ batch 50 câu', async () => {
 const sseFx = FIXTURE.regressions.sse50;
 const frames = [
  ...sseFx.providerExample.expectedSse,
  ...sseFx.firstFrames,
  ...sseFx.lastFrames,
 ];
 const rawSse = frames.map((f) => sseFrame(f.event, f.data)).join('');
 const encoded = new TextEncoder().encode(rawSse);

 const mockFetch = async () => ({
  ok: true,
  headers: {get: (k) => (k.toLowerCase() === 'content-type' ? 'text/event-stream; charset=utf-8' : '')},
  body: new ReadableStream({
   start(controller) {
    // Cố ý cắt nhỏ mỗi 19 byte để kiểm ghép frame không mất dữ liệu
    for (let offset = 0; offset < encoded.length; offset += 19) {
     controller.enqueue(encoded.slice(offset, offset + 19));
    }
    controller.close();
   },
  }),
 });

 let telemetry = createProposalTelemetryState({totalSlots: 50});
 let afterProvider = null;
 const streamed = await streamProposalEvents('ex-50', 'job-50', {
  fetchImpl: mockFetch,
  onFrame: (rec) => {
   telemetry = reduceProposalSseState(telemetry, rec);
   if (rec.data?.type === 'router_decision') afterProvider = structuredClone(telemetry);
  },
 });

 assert.equal(streamed.supported, true);
 assert.equal(streamed.frames.length, frames.length);
 assert.equal(afterProvider.providerFamily, sseFx.providerExample.expectedUi.providerFamily);
 assert.equal(afterProvider.fallbackFrom, sseFx.providerExample.expectedUi.fallbackFrom);
 assert.equal(afterProvider.fallbackReason, sseFx.providerExample.expectedUi.fallbackReason);
 assert.equal(afterProvider.passedCount, sseFx.providerExample.expectedUi.passedCount);

 assert.equal(telemetry.batchIndex, 9);
 assert.equal(telemetry.completedBatches, 9);
 assert.equal(telemetry.totalBatches, 9);
 assert.equal(telemetry.passedCount, 50);
 assert.equal(telemetry.totalSlots, 50);

 const html = renderLiveTelemetryHTML(telemetry);
 assert.match(html, /Gemini Flash/);
 assert.match(html, /DeepSeek Chat/);
 assert.match(html, /hết hạn mức/);
 assert.match(html, /Lô 9\/9/);
 assert.match(html, /50\/50 câu \(100%\)/);
});

test('t10 · 4 thao tác bù ô, câu tương đương, đổi mức, sinh lời giải đúng ô/phiên bản/công thức và chặn 409/LaTeX lỗi', async () => {
 const qVerEx = FIXTURE.contract.questionVersion.example;
 const cvBuilt = buildExamMatrixFromPreset('cv7991-21');
 const targetCell = FIXTURE.fixtures[0].cells[0]; // don-dieu-b
 const origQuestion = {
  id: qVerEx.stored.id,
  v: qVerEx.stored.v,
  type: 'mcq',
  level: 0,
  topic: targetCell.topic,
  chapter: targetCell.chapter,
  requirement: targetCell.requirement,
  cellId: targetCell.cellId,
  slotId: qVerEx.slotId,
  points: 0.25,
  stem: 'Cho hàm số $y = x^3 - 3x^2 + 2$. Hàm số đồng biến trên khoảng nào?',
  options: ['$(-\\infty;0)$ và $(2;+\\infty)$', '$(0;2)$', '$(-\\infty;2)$', '$(0;+\\infty)$'],
  answer: 0,
  explanation: '',
 };
 const siblingQuestion = {
  id: '22222222-2222-4222-8222-222222222222',
  v: 1,
  type: 'mcq',
  level: 1,
  topic: 'Cực trị',
  chapter: 'Hàm số và đồ thị',
  requirement: FIXTURE.fixtures[0].cells[1].requirement,
  cellId: 'cuc-tri-h',
  slotId: 'cv7991-21/cuc-tri-h/0',
  points: 0.25,
  stem: 'Tìm cực trị của hàm số $g(x) = \\frac{x^2+1}{x}$.',
  options: ['A', 'B', 'C', 'D'],
  answer: 0,
 };
 const ctx = makeExamContext({
  id: 'ex-actions',
  revision: qVerEx.baseRevision,
  matrix: cvBuilt.matrix,
  questions: [origQuestion, siblingQuestion],
 });

 // 1) Bù ô thiếu (fill-cell) bằng SSE replay
 const fillSlot = {
  cellId: 'dao-ham-b',
  slotId: 'cv7991-21/dao-ham-b/0',
  ordinal: 2,
  type: 'short',
  level: 0,
  topic: 'Đạo hàm',
  chapter: 'Hàm số và đồ thị',
  requirement: 'Tính giá trị đạo hàm của hàm đa thức tại một điểm cho trước.',
  points: 0.5,
 };
 const fillSse = [
  sseFrame('progress', {type: 'router_decision', providerFamily: 'gemini_flash', attempt: 1}),
  sseFrame('progress', {type: 'batch_started', batchIndex: 1, totalBatches: 1, questionType: 'short', slotCount: 1, passedCount: 0, totalSlots: 1}),
  sseFrame('progress', {type: 'batch_done', batchIndex: 1, totalBatches: 1, batchPassed: 1, passedCount: 1, totalSlots: 1}),
  sseFrame('patch', {
   status: 'complete',
   proposal: {
    questions: [{
     slotId: fillSlot.slotId,
     cellId: fillSlot.cellId,
     type: 'short',
     level: 0,
     topic: fillSlot.topic,
     stem: 'Tính $f\'(2)$ biết $f(x) = x^3 - 2x + 5$.',
     answerText: '10',
     explanation: 'Ta có $f\'(x) = 3x^2 - 2 \\Rightarrow f\'(2) = 10$.',
    }],
   },
  }, 1),
 ].join('');
 const fillDraft = await buildMatrixActionDraft(ctx, {action: 'fill-cell', slot: fillSlot, missingCount: 1}, {sseText: fillSse});
 assert.equal(fillDraft.mathCheck.ok, true);
 const modalHtml = renderMatrixActionApprovalModalHTML(fillDraft);
 assert.match(modalHtml, /Gemini Flash/);
 assert.match(modalHtml, /Công thức LaTeX nguyên vẹn/);
 await applyApprovedMatrixAction(ctx, fillDraft);
 assert.equal(ctx.exam().questions.length, 3);
 assert.equal(ctx.exam().questions[2].cellId, 'dao-ham-b');
 assert.equal(ctx.exam().questions[2].v, 1);
 assert.equal(ctx.exam().questions[2].requirement, fillSlot.requirement);

 // 2) Tạo câu tương đương (giữ UUID, tăng v từ 2 -> 3, giữ nguyên câu khác)
 const eqDraft = await buildMatrixActionDraft(
  ctx,
  {action: 'equivalent-question', questionId: origQuestion.id, slot: {cellId: targetCell.cellId, slotId: qVerEx.slotId, type: 'mcq', level: 0, topic: targetCell.topic, chapter: targetCell.chapter, requirement: targetCell.requirement, points: 0.25}},
  {
   proposalJob: {
    status: 'complete',
    proposal: {
     questions: [{
      id: origQuestion.id,
      slotId: qVerEx.slotId,
      cellId: targetCell.cellId,
      type: 'mcq',
      level: 0,
      topic: targetCell.topic,
      stem: 'Cho hàm số $y = x^3 - 3x + 1$. Hàm số đồng biến trên khoảng nào?',
      options: ['$(-\\infty;-1)$ và $(1;+\\infty)$', '$(-1;1)$', '$(-\\infty;1)$', '$(-1;+\\infty)$'],
      answer: 0,
     }],
    },
   },
  },
 );
 await applyApprovedMatrixAction(ctx, eqDraft);
 assert.equal(ctx.exam().questions[0].id, qVerEx.expectedApplied.id);
 assert.equal(ctx.exam().questions[0].v, qVerEx.expectedApplied.v);
 assert.equal(ctx.exam().questions[1].stem, siblingQuestion.stem);

 // 3) Đổi mức nhận thức (level 0 -> 2, giữ UUID, tăng v từ 3 -> 4)
 const lvlDraft = await buildMatrixActionDraft(
  ctx,
  {action: 'change-level', questionId: origQuestion.id, targetLevel: 2, slot: {cellId: targetCell.cellId, slotId: qVerEx.slotId, type: 'mcq', level: 2, topic: targetCell.topic, chapter: targetCell.chapter, requirement: targetCell.requirement, points: 0.25}},
  {
   proposalJob: {
    status: 'complete',
    proposal: {
     questions: [{
      id: origQuestion.id,
      type: 'mcq',
      level: 2,
      stem: 'Tìm tham số $m$ để $y = x^3 - 3mx^2 + 3m$ đồng biến trên $(2;+\\infty)$.',
      options: ['$m \\le 1$', '$m \\ge 1$', '$m < 0$', '$m > 2$'],
      answer: 0,
     }],
    },
   },
  },
 );
 await applyApprovedMatrixAction(ctx, lvlDraft);
 assert.equal(ctx.exam().questions[0].id, origQuestion.id);
 assert.equal(ctx.exam().questions[0].level, 2);
 assert.equal(ctx.exam().questions[0].v, 4);

 // 4) Sinh lời giải (giữ nguyên 100% stem & công thức, chỉ cập nhật explanation, tăng v từ 4 -> 5)
 const stemBeforeSol = ctx.exam().questions[0].stem;
 const solDraft = await buildMatrixActionDraft(
  ctx,
  {action: 'generate-solution', questionId: origQuestion.id, slot: {cellId: targetCell.cellId, slotId: qVerEx.slotId}},
  {
   proposalJob: {
    status: 'complete',
    proposal: {
     questions: [{
      id: origQuestion.id,
      stem: 'Đề bị model đổi nhầm không được phép ghi đè',
      solutionSteps: ['Tính đạo hàm và đặt nhân tử chung $y\'=3x(x-2m)$.', 'Vì $x>2$ nên $3x>0$; cần $x-2m\ge0$ với mọi $x>2$.', 'Điều kiện là $2m\le2$, do đó $m\le1$.'],
      explanation: 'Ta có $y\' = 3x^2 - 6mx \\ge 0 \\;\\forall x > 2 \\Leftrightarrow m \\le 1$.',
     }],
    },
   },
  },
 );
 await applyApprovedMatrixAction(ctx, solDraft);
 assert.equal(ctx.exam().questions[0].stem, stemBeforeSol);
 assert.match(ctx.exam().questions[0].explanation, /3x\^2 - 6mx/);
 assert.equal(ctx.exam().questions[0].v, 5);

 // 5) Chặn lưu khi sai phiên bản (409 stale_snapshot)
 const staleDraft = structuredClone(solDraft);
 staleDraft.questionVersion = qVerEx.staleTargetVersion;
 await assert.rejects(
  () => applyApprovedMatrixAction(ctx, staleDraft),
  (err) => err.status === 409 && err.code === 'stale_snapshot',
 );

 // 6) Chặn lưu khi đề xuất có công thức LaTeX hỏng
 const brokenMathDraft = await buildMatrixActionDraft(
  ctx,
  {action: 'equivalent-question', questionId: origQuestion.id, slot: {cellId: targetCell.cellId, slotId: qVerEx.slotId}},
  {
   proposalJob: {
    status: 'complete',
    proposal: {
     questions: [{
      id: origQuestion.id,
      stem: 'Tính $\\frac{1}{2$ bị thiếu dấu ngoặc nhọn',
      options: ['A', 'B', 'C', 'D'],
      answer: 0,
     }],
    },
   },
  },
 );
 assert.equal(brokenMathDraft.mathCheck.ok, false);
 assert.match(renderMatrixActionApprovalModalHTML(brokenMathDraft), /disabled/);
 await assert.rejects(() => applyApprovedMatrixAction(ctx, brokenMathDraft), /LaTeX/i);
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
     spawn('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
    } else {
     proc.kill('SIGKILL');
    }
   } catch {}
   resolve();
  }, 3000);
  proc.once('exit', () => {
   clearTimeout(timer);
   resolve();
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
    MACH_DEMO_SEED: '1',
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
  if (proc.exitCode !== null) throw new Error(`Uvicorn thoát sớm (${proc.exitCode}): ${logs}`);
  try {
   const r = await fetch(`${base}/api/status`);
   if (r.ok) return {proc, base};
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
 }
 await stopProcess(proc);
 throw new Error(`Timeout chờ FastAPI: ${logs}`);
}

test('t10 · Chrome E2E: #teaching-tools 4 mẫu -> Bàn soạn Khớp ma trận & YCCĐ -> SSE bù ô duyệt trước khi lưu -> Dark Mode WCAG AA & giấy A4 #ffffff', async (t) => {
 if (!fs.existsSync(PYTHON_EXE)) {
  t.skip('Thiếu backend/.venv/Scripts/python.exe');
  return;
 }
 const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't10-matrix-e2e-'));
 const port = await freePort();
 const {proc, base} = await startBackend(port, dataDir);
 const executablePath = await chromePath();
 const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
 });
 const pageErrors = [];
 const consoleErrors = [];
 try {
  const context = await browser.newContext({viewport: {width: 1280, height: 720}});
  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
   if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  // Mock luồng SSE cho nút Bù ô trên Bàn soạn
  const sseBody = [
   sseFrame('progress', {
    type: 'router_fallback',
    fromFamily: 'deepseek_chat',
    toFamily: 'gemini_flash',
    reason: 'provider_quota',
   }),
   sseFrame('progress', {
    type: 'router_decision',
    providerFamily: 'gemini_flash',
    attempt: 2,
    fallbackFrom: 'deepseek_chat',
   }),
   sseFrame('progress', {
    type: 'batch_started',
    batchIndex: 1,
    totalBatches: 1,
    questionType: 'mcq',
    slotCount: 1,
    passedCount: 0,
    totalSlots: 1,
   }),
   sseFrame('progress', {
    type: 'batch_done',
    batchIndex: 1,
    totalBatches: 1,
    batchPassed: 1,
    passedCount: 1,
    totalSlots: 1,
   }),
   sseFrame(
    'patch',
    {
     status: 'complete',
     proposal: {
      questions: [
       {
        slotId: 'cv7991-21/don-dieu-b/0',
        cellId: 'don-dieu-b',
        type: 'mcq',
        level: 0,
        topic: 'Tính đơn điệu',
        chapter: 'Hàm số và đồ thị',
        requirement: 'Đọc được khoảng đồng biến hoặc nghịch biến từ bảng biến thiên.',
        points: 0.25,
        stem: 'Cho hàm số $y = x^3 - 3x + 2$. Khoảng đồng biến của hàm số là?',
        options: ['$(-\\infty;-1)$ và $(1;+\\infty)$', '$(-1;1)$', '$(0;2)$', '$(-\\infty;1)$'],
        answer: 0,
        explanation: 'Ta có $y\' = 3x^2 - 3 > 0 \\Leftrightarrow |x| > 1$.',
       },
      ],
     },
    },
    1,
   ),
  ].join('');

  await page.route('**/api/exams/*/matrix/approve', async (route) => {
   const reqBody = route.request().postDataJSON() || {};
   await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
     plan: reqBody.plan || {slots: [{topic: 'Tính đơn điệu', type: 'mcq', level: 0, points: 0.25}]},
     sources: [],
    }),
   });
  });
  await page.route('**/api/exams/*/proposals/generate', async (route) => {
   await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({jobId: 'job-t10-sse', status: 'running', providerFamily: 'deepseek_chat'}),
   });
  });
  await page.route('**/api/exams/*/proposals/job-t10-sse/events', async (route) => {
   await route.fulfill({
    status: 200,
    headers: {'Content-Type': 'text/event-stream; charset=utf-8'},
    body: sseBody,
   });
  });

  // 1) Mở #teaching-tools và kiểm đủ 4 mẫu GDPT 2018
  await page.goto(`${base}/#teaching-tools`, {waitUntil: 'networkidle'});
  await page.waitForSelector('#gdpt-2018-presets .gdpt-preset-card', {timeout: 15000});
  const presetCount = await page.locator('#gdpt-2018-presets .gdpt-preset-card').count();
  assert.equal(presetCount, 4, 'Phải hiển thị đủ 4 mẫu ma trận GDPT 2018 trong #teaching-tools');

  // Kiểm tra Dark Mode WCAG AA trên #teaching-tools
  const darkTeaching = await page.evaluate(() => {
   document.documentElement.setAttribute('data-theme', 'dark');
   const parseRgb = (str) => {
    const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
   };
   const lum = ([r, g, b]) => {
    const f = (c) => {
     const v = c / 255;
     return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
   };
   const ratio = (fg, bg) => {
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
   };
   const card = document.querySelector('#gdpt-2018-presets .gdpt-preset-card');
   const title = card?.querySelector('h3');
   const badge = card?.querySelector('.gdpt-preset-badge');
   const cardBg = parseRgb(getComputedStyle(card).backgroundColor);
   const titleFg = parseRgb(getComputedStyle(title).color);
   const badgeFg = parseRgb(getComputedStyle(badge).color);
   const badgeBg = parseRgb(getComputedStyle(badge).backgroundColor);
   return {
    titleRatio: ratio(titleFg, cardBg),
    badgeRatio: ratio(badgeFg, badgeBg),
   };
  });
  assert.ok(darkTeaching.titleRatio >= 4.5, `Dark Mode tiêu đề mẫu GDPT phải >= 4.5:1 (thực tế ${darkTeaching.titleRatio.toFixed(2)})`);
  assert.ok(darkTeaching.badgeRatio >= 4.5, `Dark Mode nhãn mẫu GDPT phải >= 4.5:1 (thực tế ${darkTeaching.badgeRatio.toFixed(2)})`);

  // 2) Bấm "Mở trên Bàn soạn" cho mẫu CV 7991
  await page.click('#gdpt-2018-presets [data-action="gdpt-apply-workspace"][data-preset-id="cv7991-21"]');
  await page.waitForSelector('#workbench-alignment-panel .alignment-table tbody tr', {timeout: 15000});
  const rowCount = await page.locator('#workbench-alignment-panel .alignment-table tbody tr').count();
  assert.equal(rowCount, 7, 'Mẫu CV 7991 phải có đủ 7 ô trong bảng Khớp ma trận & YCCĐ');

  // 3) Bấm nút Bù ô trên dòng don-dieu-b -> xác nhận cho phép gửi AI (Vòng 21) -> mở hộp thoại xem trước duyệt
  await page.click('#workbench-alignment-panel tr[data-cell-id="don-dieu-b"] [data-action="matrix-fill-cell"]');
  await page.waitForSelector('#dialog[open] [data-action="confirm-matrix-ai-consent"]', {timeout: 15000});
  await page.click('#dialog[open] [data-action="confirm-matrix-ai-consent"]');
  await page.waitForSelector('.matrix-approval-modal', {timeout: 15000});
  const modalText = await page.locator('.matrix-approval-modal').innerText();
  assert.match(modalText, /Gemini Flash/);
  assert.match(modalText, /DeepSeek Chat/);
  assert.match(modalText, /Công thức LaTeX nguyên vẹn/);
  assert.match(modalText, /Đọc được khoảng đồng biến/);

  // 4) Bấm Duyệt và áp dụng lên đề -> xuất hiện câu mới trên giấy A4 và giảm số câu thiếu
  await page.click('[data-action="confirm-matrix-action"]');
  await page.waitForSelector('.paper .question', {timeout: 15000});
  const afterCellText = await page.locator('#workbench-alignment-panel tr[data-cell-id="don-dieu-b"]').innerText();
  assert.match(afterCellText, /1\/8/);

  // 5) Kiểm tra Dark Mode WCAG AA trên Bàn soạn và giấy A4 giữ nền #ffffff
  const darkWorkbench = await page.evaluate(() => {
   document.documentElement.setAttribute('data-theme', 'dark');
   const parseRgb = (str) => {
    const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
   };
   const lum = ([r, g, b]) => {
    const f = (c) => {
     const v = c / 255;
     return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
   };
   const ratio = (fg, bg) => {
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
   };
   const panel = document.querySelector('#workbench-alignment-panel');
   const td = panel?.querySelector('.alignment-table td');
   const telemetry = panel?.querySelector('.matrix-telemetry-strip');
   const providerChip = telemetry?.querySelector('.matrix-provider-chip');
   const paper = document.querySelector('.paper');
   const panelBg = parseRgb(getComputedStyle(panel).backgroundColor);
   const tdFg = parseRgb(getComputedStyle(td).color);
   const telBg = parseRgb(getComputedStyle(telemetry).backgroundColor);
   const telFg = parseRgb(getComputedStyle(telemetry).color);
   const chipBg = parseRgb(getComputedStyle(providerChip).backgroundColor);
   const chipFg = parseRgb(getComputedStyle(providerChip).color);
   const paperBg = getComputedStyle(paper).backgroundColor;
   return {
    tdRatio: ratio(tdFg, panelBg),
    telRatio: ratio(telFg, telBg),
    chipRatio: ratio(chipFg, chipBg),
    paperBg,
   };
  });
  assert.ok(darkWorkbench.tdRatio >= 4.5, `Dark Mode bảng đối chiếu phải >= 4.5:1 (thực tế ${darkWorkbench.tdRatio.toFixed(2)})`);
  assert.ok(darkWorkbench.telRatio >= 4.5, `Dark Mode thanh tiến độ AI phải >= 4.5:1 (thực tế ${darkWorkbench.telRatio.toFixed(2)})`);
  assert.ok(darkWorkbench.chipRatio >= 4.5, `Dark Mode chip kênh AI phải >= 4.5:1 (thực tế ${darkWorkbench.chipRatio.toFixed(2)})`);
  assert.equal(darkWorkbench.paperBg, 'rgb(255, 255, 255)', 'Giấy A4 (.paper) trong Dark Mode phải giữ nền #ffffff');

  assert.deepEqual(pageErrors, [], `Không được có pageerror: ${pageErrors.join('; ')}`);
  assert.deepEqual(consoleErrors, [], `Không được có console error: ${consoleErrors.join('; ')}`);
 } finally {
  await browser.close();
  await stopProcess(proc);
  fs.rmSync(dataDir, {recursive: true, force: true});
 }
});
