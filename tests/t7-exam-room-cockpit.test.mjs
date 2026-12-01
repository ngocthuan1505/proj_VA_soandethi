import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

import {
  buildGradingTabHTML,
  buildHardestQuestionsSvg,
  buildRoomCsvUTF8Bom,
  buildScoreDistributionSvg,
  computeScoreBuckets5,
  getDisplayedGradingItems,
} from '../exam-rooms.js';
import { chromePath } from '../runtime.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
      spawnSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], { stdio: 'ignore', timeout: 5000 });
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
          spawnSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], { stdio: 'ignore', timeout: 5000 });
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

async function startSeededFastApi(port, dataDir, signal) {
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
        PYTHONPATH: [path.join(ROOT, 'backend', 'src'), process.env.PYTHONPATH]
          .filter(Boolean)
          .join(path.delimiter),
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
      if (signal?.aborted) {
        throw new Error('Test aborted while waiting for FastAPI');
      }
      if (proc.exitCode !== null) {
        throw new Error(`Uvicorn thoát sớm (${proc.exitCode}):\n${logs}`);
      }
      try {
        const res = await fetch(`${base}/api/status`);
        if (res.ok) return { proc, base };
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

async function launchChrome() {
  const executablePath = await chromePath();
  if (!executablePath) return null;
  return chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
}

function parseCsvLines(csvText) {
  const raw = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
  return raw.split('\r\n').map((line) => {
    const cells = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        cells.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    return cells;
  });
}

// FastAPI trả bảy khoảng, trong đó khoảng 5 – <6,5 đi qua mốc 6 của SVG năm cột.
const analyticsWithoutAttempts = {
  roomId: 'ws-demo-room-bgd2025',
  gradedCount: 6,
  submittedCount: 7,
  totalPointsP100: 1000,
  histogram: [
    { label: '0 – <2', count: 1 },
    { label: '2 – <4', count: 1 },
    { label: '4 – <5', count: 1 },
    { label: '5 – <6,5', count: 1 },
    { label: '6,5 – <8', count: 0 },
    { label: '8 – <9', count: 1 },
    { label: '9 – 10', count: 1 },
  ],
};

test('t7 SVG giữ từng khoảng của API khi thiếu chi tiết hoặc danh sách bài đã cũ', () => {
  const room = { id: analyticsWithoutAttempts.roomId };
  const partial = [{ status: 'submitted', gradingStatus: 'graded', totalScoreP100: 600 }];
  for (const details of [undefined, partial]) {
    const svg = buildScoreDistributionSvg(analyticsWithoutAttempts, room, details);
    const columns = Array.from(
      svg.matchAll(/<g data-bucket="([^"]*)" data-count="(\d+)">/g),
      ([, label, count]) => ({ label: label.replaceAll('&lt;', '<'), count: Number(count) }),
    );
    assert.deepEqual(columns, analyticsWithoutAttempts.histogram);
  }
});

test('t7 Unit: biểu đồ SVG 5 mốc, câu khó nhất, lọc bài chấm và CSV UTF-8 BOM khớp số liệu phòng thi', () => {
  const room = { id: 'ws-demo-room-bgd2025', roomCode: 'WS2025', totalPointsP100: 1000 };
  const attempts = [
    {
      id: 'att-1',
      studentName: 'Nguyễn Minh Anh',
      studentCode: '250101',
      studentClass: '12A1',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'graded',
      tabSwitchCount: 0,
      totalScoreP100: 975,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-2',
      studentName: 'Trần Quốc Bảo',
      studentCode: '250102',
      studentClass: '12A1',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'graded',
      tabSwitchCount: 0,
      totalScoreP100: 825,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-3',
      studentName: 'Lê Thảo Nguyên',
      studentCode: '250103',
      studentClass: '12A1',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'needs_manual',
      tabSwitchCount: 1,
      totalScoreP100: 600,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-4',
      studentName: 'Phạm Gia Huy',
      studentCode: '250104',
      studentClass: '12A1',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'graded',
      tabSwitchCount: 0,
      totalScoreP100: 600,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-5',
      studentName: 'Hoàng Khánh Linh',
      studentCode: '250105',
      studentClass: '12A2',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'graded',
      tabSwitchCount: 0,
      totalScoreP100: 425,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-6',
      studentName: 'Vũ Đức Mạnh',
      studentCode: '250106',
      studentClass: '12A2',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'graded',
      tabSwitchCount: 2,
      totalScoreP100: 220,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-7',
      studentName: 'Đỗ Hải Yến',
      studentCode: '250107',
      studentClass: '12A2',
      variantCode: '101',
      status: 'submitted',
      gradingStatus: 'graded',
      tabSwitchCount: 0,
      totalScoreP100: 85,
      totalPointsP100: 1000,
      submittedAt: 1764400000000,
    },
    {
      id: 'att-8',
      studentName: 'Đang Thi, Thử "CSV"',
      studentCode: '250108',
      studentClass: '12A3',
      variantCode: '102',
      status: 'in_progress',
      gradingStatus: 'auto_graded',
      tabSwitchCount: 1,
      totalScoreP100: 0,
      totalPointsP100: 1000,
      submittedAt: null,
    },
  ];

  const buckets = computeScoreBuckets5(analyticsWithoutAttempts, room, attempts);
  assert.deepEqual(buckets, [
    { label: '0–2', count: 1 },
    { label: '2–4', count: 1 },
    { label: '4–6', count: 1 },
    { label: '6–8', count: 1 },
    { label: '8–10', count: 2 },
  ]);

  const svgHist = buildScoreDistributionSvg(analyticsWithoutAttempts, room, attempts);
  assert.ok(svgHist.includes('data-bucket="6–8" data-count="1"'));
  assert.ok(svgHist.includes('data-bucket="8–10" data-count="2"'));

  // SVG câu khó nhất: loại câu có gradedCount = 0 (tự luận chưa chấm ai), sắp tăng dần theo correctRate
  const svgHardest = buildHardestQuestionsSvg([
    { order: 1, attemptCount: 7, gradedCount: 7, correctCount: 7, correctRate: 100 },
    { order: 22, attemptCount: 7, gradedCount: 7, correctCount: 0, correctRate: 0 },
    { order: 23, attemptCount: 7, gradedCount: 0, correctCount: 0, correctRate: 0 },
    { order: 14, attemptCount: 7, gradedCount: 7, correctCount: 1, correctRate: 14.3 },
  ]);
  assert.ok(svgHardest.includes('data-question-order="22" data-correct-rate="0"'));
  assert.ok(svgHardest.includes('data-question-order="14" data-correct-rate="14.3"'));
  assert.ok(!svgHardest.includes('data-question-order="23"'));

  // CSV UTF-8 BOM
  const csv = buildRoomCsvUTF8Bom(room, attempts);
  assert.ok(csv.startsWith('\uFEFFHọ và tên,Lớp,SBD'));
  assert.ok(csv.includes('\r\n'));
  const parsed = parseCsvLines(csv);
  assert.equal(parsed.length, 9);
  assert.equal(parsed[1][0], 'Nguyễn Minh Anh');
  assert.equal(parsed[1][6], '9,75');
  assert.equal(parsed[3][0], 'Lê Thảo Nguyên');
  assert.equal(parsed[3][6], '6');
  assert.equal(parsed[3][8], 'Chờ chấm tự luận');
  assert.equal(parsed[8][0], 'Đang Thi, Thử "CSV"');
  assert.equal(parsed[8][6], '');
  assert.equal(parsed[8][9], '');

  // Lọc danh sách bài đang hiển thị khi chấm tự luận
  const queue = {
    pendingCount: 2,
    gradedCount: 1,
    items: [
      { attemptId: 'a0', questionId: 'q1', studentName: 'Đã chấm', earnedPointsP100: 100, maxPointsP100: 150, questionNumber: 1 },
      { attemptId: 'a1', questionId: 'q1', studentName: 'Chờ 1', earnedPointsP100: null, maxPointsP100: 150, questionNumber: 1 },
      { attemptId: 'a2', questionId: 'q1', studentName: 'Chờ 2', earnedPointsP100: null, maxPointsP100: 150, questionNumber: 1 },
    ],
  };
  assert.deepEqual(
    getDisplayedGradingItems(queue, true).map((x) => x.attemptId),
    ['a1', 'a2'],
  );
  assert.deepEqual(
    getDisplayedGradingItems(queue, false).map((x) => x.attemptId),
    ['a0', 'a1', 'a2'],
  );
  const pendingHtml = buildGradingTabHTML(queue, room, true);
  assert.ok(!pendingHtml.includes('Đã chấm</span>'));
  assert.ok(pendingHtml.includes('Chờ 1'));
});

test('t7 Chrome: J/K chuyển đúng bài đang hiển thị và Ctrl+Enter tác động đúng một lần', async (t) => {
  let browser = null;
  let page = null;
  let server = null;
  let releasePut = null;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    if (releasePut) {
      releasePut();
      releasePut = null;
    }
    try {
      await Promise.race([
        page?.close().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2000).unref?.()),
      ]);
    } catch {}
    try {
      await closeBrowserCleanly(browser);
    } catch {}
    if (server?.listening) {
      try {
        server.closeAllConnections?.();
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 2000);
          server.close(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      } catch {}
    }
  };
  t.after(cleanup);
  t.signal?.addEventListener?.('abort', () => {
    void cleanup();
  }, { once: true });

  try {
    browser = await launchChrome();
    if (!browser) {
      t.skip('Không tìm thấy Chrome/Chromium trên máy kiểm thử');
      return;
    }

    const room = {
      id: 'room-t7',
      examId: 'ex-t7',
      roomCode: 'T7TEST',
      title: 'Phòng thi Chấm tự luận T7',
      status: 'open',
      mode: 'exam',
      attemptCount: 4,
      needsManualCount: 3,
      questionCount: 1,
      totalPointsP100: 150,
    };

    let items = [
      {
        attemptId: 'att-0',
        studentName: 'HS 0 Đã Chấm',
        studentCode: '00',
        studentClass: '12A1',
        questionId: 'q-es',
        questionNumber: 1,
        stem: 'Viết lời giải tự luận',
        rubric: [],
        explanation: '',
        maxPointsP100: 150,
        response: 'Bài làm 0',
        earnedPointsP100: 100,
        graderNote: 'Tốt',
      },
      {
        attemptId: 'att-1',
        studentName: 'HS 1 Chờ Chấm',
        studentCode: '01',
        studentClass: '12A1',
        questionId: 'q-es',
        questionNumber: 1,
        stem: 'Viết lời giải tự luận',
        rubric: [],
        explanation: '',
        maxPointsP100: 150,
        response: 'Bài làm 1',
        earnedPointsP100: null,
        graderNote: '',
      },
      {
        attemptId: 'att-2',
        studentName: 'HS 2 Chờ Chấm',
        studentCode: '02',
        studentClass: '12A1',
        questionId: 'q-es',
        questionNumber: 1,
        stem: 'Viết lời giải tự luận',
        rubric: [],
        explanation: '',
        maxPointsP100: 150,
        response: 'Bài làm 2',
        earnedPointsP100: null,
        graderNote: '',
      },
      {
        attemptId: 'att-3',
        studentName: 'HS 3 Chờ Chấm',
        studentCode: '03',
        studentClass: '12A1',
        questionId: 'q-es',
        questionNumber: 1,
        stem: 'Viết lời giải tự luận',
        rubric: [],
        explanation: '',
        maxPointsP100: 150,
        response: 'Bài làm 3',
        earnedPointsP100: null,
        graderNote: '',
      },
    ];

    const putCalls = [];
    let delayNextPut = false;
    let putStartedResolve = null;

    const harnessHtml = `<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><title>t7 grading cockpit harness</title></head>
<body>
  <dialog id="dialog">
    <div class="modal-head">
      <h2></h2>
      <button type="button" id="mock-modal-close" data-action="close">Đóng</button>
    </div>
    <div class="modal-body"></div>
  </dialog>
  <dialog id="dialog-layer2"><div class="modal-head"><h2></h2></div><div class="modal-body"></div></dialog>
  <script type="module">
    import { openExamRooms } from '/exam-rooms.js';
    const ctx = {
      exam: () => ({ id: 'ex-t7', title: 'Đề Tự luận', subject: 'Toán', grade: '12', minutes: 45, questions: [{}] }),
      workspaceHeaders: () => ({}),
      toast: (msg) => { window.__toasts = [...(window.__toasts || []), msg]; },
      modal: (title, body, _subtitle, opts) => {
        const dlg = document.getElementById(opts?.layer === 2 ? 'dialog-layer2' : 'dialog');
        dlg.querySelector('h2').textContent = title;
        dlg.querySelector('.modal-body').innerHTML = body;
        if (!dlg.open) dlg.showModal();
      },
    };
    window.__roomsReady = openExamRooms(ctx, { tab: 'grading' });
  </script>
</body>
</html>`;

    server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = reqUrl.pathname;

      if (pathname === '/__t7-grading.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(harnessHtml);
        return;
      }
      if (pathname === '/api/rooms' && req.method === 'GET') {
        const pendingCount = items.filter((it) => it.earnedPointsP100 == null).length;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ rooms: [{ ...room, needsManualCount: pendingCount }] }));
        return;
      }
      if (pathname === '/api/exports/preflight') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ready: true, blockingIssues: [] }));
        return;
      }
      if (pathname === '/api/rooms/room-t7/grading-queue' && req.method === 'GET') {
        const pendingCount = items.filter((it) => it.earnedPointsP100 == null).length;
        const gradedCount = items.length - pendingCount;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            roomId: room.id,
            markingGuidance: '',
            pendingCount,
            gradedCount,
            totalAttempts: items.length,
            attempts: items.map((it) => ({
              attemptId: it.attemptId,
              studentName: it.studentName,
              studentClass: it.studentClass,
              scoreAdjustmentP100: 0,
              adjustmentNote: '',
              totalScoreP100: it.earnedPointsP100 ?? 0,
              totalPointsP100: 150,
              isProvisionalScore: it.earnedPointsP100 == null,
            })),
            items,
          }),
        );
        return;
      }
      const gradeMatch = pathname.match(/^\/api\/rooms\/room-t7\/attempts\/([^/]+)\/grades\/([^/]+)$/);
      if (gradeMatch && req.method === 'PUT') {
        const attemptId = decodeURIComponent(gradeMatch[1]);
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', async () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          putCalls.push({ attemptId, body });
          if (delayNextPut) {
            delayNextPut = false;
            putStartedResolve?.();
            await new Promise((resolve) => {
              releasePut = resolve;
            });
          }
          const target = items.find((it) => it.attemptId === attemptId);
          if (target) {
            target.earnedPointsP100 = body.earnedPointsP100;
            target.graderNote = body.graderNote || '';
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ attemptId, earnedPointsP100: body.earnedPointsP100 }));
        });
        return;
      }

      const rel = pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(ROOT, rel);
      if (rel && fullPath.startsWith(ROOT) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        const contentType =
          ext === '.js' || ext === '.mjs'
            ? 'application/javascript; charset=utf-8'
            : ext === '.css'
              ? 'text/css; charset=utf-8'
              : 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${baseUrl}/__t7-grading.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.__roomsReady);
    await page.locator('.er-grade-item').first().waitFor();

    const activeCards = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll('.er-grade-item')).map((el) => ({
          key: el.dataset.gradeCard,
          active: el.classList.contains('is-active-grade'),
        })),
      );
    const activeInputCard = () =>
      page.evaluate(() => document.activeElement?.closest?.('.er-grade-item')?.dataset?.gradeCard || null);

    // Ban đầu chỉ hiển thị 3 bài chờ chấm (att-1, att-2, att-3)
    assert.deepEqual(await activeCards(), [
      { key: 'att-1__q-es', active: true },
      { key: 'att-2__q-es', active: false },
      { key: 'att-3__q-es', active: false },
    ]);

    // Ngay cả khi focus đang ở nút Đóng của #dialog (ngoài #exam-rooms-shell), nhấn J vẫn chuyển sang bài 2 và focus vào ô điểm
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'mock-modal-close');
    await page.keyboard.press('j');
    assert.equal(await activeInputCard(), 'att-2__q-es');
    assert.equal((await activeCards()).find((c) => c.active)?.key, 'att-2__q-es');

    // Khi đang ở trong ô điểm <input type="number"> của att-2, nhấn J tiếp vẫn phải chuyển xuống att-3!
    await page.keyboard.press('j');
    assert.equal(await activeInputCard(), 'att-3__q-es');

    // Nhấn K từ ô điểm att-3 phải quay lại att-2
    await page.keyboard.press('k');
    assert.equal(await activeInputCard(), 'att-2__q-es');

    // Gõ chữ có j/k vào ô nhận xét textarea phải giữ nguyên chữ, không nhảy thẻ
    const noteBox = page.locator('[data-grade-card="att-2__q-es"] textarea[name="graderNote"]');
    await noteBox.click();
    await noteBox.type('khai niem j');
    assert.equal(await noteBox.inputValue(), 'khai niem j');
    assert.equal(await activeInputCard(), 'att-2__q-es');

    // Ctrl+Enter khi ô điểm còn trống (invalid) không gửi PUT và KHÔNG làm rò cờ chuyển tiếp sang lần bấm nút Lưu thường
    const score2 = page.locator('[data-grade-card="att-2__q-es"] .er-score-input');
    await score2.focus();
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(40);
    assert.equal(putCalls.length, 0);

    await score2.fill('1.25');
    await page.locator('[data-grade-card="att-2__q-es"] button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.er-grade-item').length === 2);
    assert.equal(putCalls.length, 1);
    assert.equal(putCalls[0].attemptId, 'att-2');

    // Còn lại [att-1, att-3]; khi nhấn Ctrl+Enter trên att-1 và gõ lặp Control+Enter lúc PUT đang bay -> chỉ tác động ĐÚNG 1 LẦN và chuyển sang att-3
    const score1 = page.locator('[data-grade-card="att-1__q-es"] .er-score-input');
    await score1.fill('1.5');
    delayNextPut = true;
    const putStarted = new Promise((resolve) => {
      putStartedResolve = resolve;
    });
    await page.keyboard.press('Control+Enter');
    await putStarted;
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(40);
    assert.equal(putCalls.length, 2, 'Nhấn Ctrl+Enter liên tiếp khi đang lưu không được gửi PUT lần hai');
    releasePut();

    await page.waitForFunction(() => document.querySelectorAll('.er-grade-item').length === 1);
    assert.equal(putCalls.length, 2);
    assert.equal(putCalls[1].attemptId, 'att-1');
    assert.equal(putCalls[1].body.earnedPointsP100, 150);
    assert.equal(await activeInputCard(), 'att-3__q-es');

    // Bỏ chọn "Chỉ hiển thị bài chưa chấm" -> hiện cả 4 bài, J/K đi qua toàn bộ danh sách đang hiển thị
    await page.locator('#er-pending-only-chk').uncheck();
    await page.waitForFunction(() => document.querySelectorAll('.er-grade-item').length === 4);
    await page.keyboard.press('k'); // từ att-3 lên att-2
    assert.equal(await activeInputCard(), 'att-2__q-es');
    await page.keyboard.press('k'); // từ att-2 lên att-1
    await page.keyboard.press('k'); // từ att-1 lên att-0 (bài đã chấm)
    assert.equal(await activeInputCard(), 'att-0__q-es');

    // Bật lại lọc "Chỉ hiển thị bài chưa chấm" khi đang đứng ở att-0 (sẽ bị ẩn) -> active tự đồng bộ sang bài đang hiển thị (att-3)
    await page.locator('#er-pending-only-chk').check();
    await page.waitForFunction(() => document.querySelectorAll('.er-grade-item').length === 1);
    assert.deepEqual(await activeCards(), [{ key: 'att-3__q-es', active: true }]);

    // Ctrl+Enter và J/K trong form điều chỉnh toàn bài hoặc form tạo phòng không kích hoạt/nhảy khỏi form đó
    const adjPts = page.locator('.er-adjust-form .er-adjust-input').first();
    await adjPts.focus();
    await page.keyboard.press('j');
    assert.equal(await page.evaluate(() => document.activeElement?.classList?.contains('er-adjust-input')), true);
    const adjNote = page.locator('.er-adjust-form input[name="adjustmentNote"]').first();
    await adjNote.focus();
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(40);
    assert.equal(putCalls.length, 2);

    await page.locator('[data-er-action="toggle-create"]').click();
    const durInp = page.locator('#er-c-duration');
    await durInp.waitFor();
    await durInp.focus();
    await page.keyboard.press('j');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'er-c-duration');
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(40);
    assert.equal(putCalls.length, 2);
    await page.locator('[data-er-action="toggle-create"]').first().click();

    assert.deepEqual(pageErrors, []);
  } finally {
    await cleanup();
  }
});

test('t7 Chrome + FastAPI thật (WS2025): đồng bộ SVG, xuất CSV, J/K và Ctrl+Enter theo dữ liệu Workshop', async (t) => {
  if (!fs.existsSync(PYTHON_EXE)) {
    t.skip('Thiếu backend/.venv Python để chạy FastAPI thật');
    return;
  }
  let browser = null;
  let context = null;
  let proc = null;
  let tmpDir = null;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try {
      await stopProcess(proc);
    } catch {}
    try {
      await Promise.race([
        context?.close().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2000).unref?.()),
      ]);
    } catch {}
    try {
      await closeBrowserCleanly(browser);
    } catch {}
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {}
    }
  };
  t.after(cleanup);
  t.signal?.addEventListener?.('abort', () => {
    void cleanup();
  }, { once: true });

  try {
    browser = await launchChrome();
    if (!browser) {
      t.skip('Không tìm thấy Chrome/Chromium trên máy kiểm thử');
      return;
    }

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 't7-room-ws2025-'));
    const port = await freePort();
    const started = await startSeededFastApi(port, tmpDir, t.signal);
    proc = started.proc;
    const base = started.base;

    context = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('#home-view, .paper').first().waitFor();

    // Mở Phòng thi đang mở (WS2025)
    const homeRoomBtn = page.locator('[data-action="home-open-active-room"]');
    const visibleRoomBtn = page.locator('[data-action="exam-rooms"]:visible');
    if ((await homeRoomBtn.count()) > 0 && (await homeRoomBtn.isVisible())) {
      await homeRoomBtn.click();
    } else if ((await visibleRoomBtn.count()) > 0) {
      await visibleRoomBtn.first().click();
    } else {
      await page.locator('.design-rail .teaching-nav summary').click();
      await page.locator('.teaching-nav-menu [data-action="exam-rooms"]').click();
    }
    await page.locator('#dialog[open] #exam-rooms-shell .er-tabs').waitFor();

    // Đảm bảo đang chọn đúng phòng WS2025
    const wsPill = page.locator('#exam-rooms-shell [data-er-action="select-room"]', { hasText: 'WS2025' });
    if ((await wsPill.count()) === 0) {
      await page.locator('#exam-rooms-shell [data-er-action="scope-filter"][data-scope="all"]').click();
      await wsPill.waitFor();
    }
    if (!(await wsPill.evaluate((el) => el.classList.contains('is-active')))) {
      await wsPill.click();
    }

    // 1. Tab Thống kê & Excel -> kiểm tra số liệu SVG khớp 100% fixture WS2025 (1, 1, 1, 1, 2)
    await page.locator('#er-tab-analytics').click();
    await page.locator('.er-svg-histogram g[data-bucket]').first().waitFor();

    const readSvgBuckets = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll('.er-svg-histogram g[data-bucket]')).map((g) => ({
          bucket: g.getAttribute('data-bucket'),
          count: Number(g.getAttribute('data-count')),
        })),
      );

    assert.deepEqual(await readSvgBuckets(), [
      { bucket: '0–2', count: 1 },
      { bucket: '2–4', count: 1 },
      { bucket: '4–6', count: 1 },
      { bucket: '6–8', count: 1 },
      { bucket: '8–10', count: 2 },
    ]);

    const hardestRows = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.er-svg-hardest g[data-question-order]')).map((g) => ({
        order: Number(g.getAttribute('data-question-order')),
        rate: Number(g.getAttribute('data-correct-rate')),
      })),
    );
    assert.equal(hardestRows.length, 6);
    assert.deepEqual(hardestRows[0], { order: 22, rate: 0 });

    // 2. Xuất CSV trên tab Giám sát trực tiếp -> khớp đúng các dòng bảng đang hiển thị của WS2025
    await page.locator('#er-tab-monitor').click();
    await page.locator('#er-monitor-results tbody tr').first().waitFor();
    const monitorNames = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#er-monitor-results tbody tr td:first-child strong')).map((el) =>
        el.textContent?.trim(),
      ),
    );
    assert.equal(monitorNames.length, 7);

    const downloadMonitorPromise = page.waitForEvent('download');
    await page.locator('#exam-rooms-shell [data-er-action="export-csv"]').click();
    const dlMon = await downloadMonitorPromise;
    assert.equal(dlMon.suggestedFilename(), 'BangDiem_WS2025.csv');
    const csvMonRows = parseCsvLines(fs.readFileSync(await dlMon.path(), 'utf8'));
    assert.deepEqual(
      csvMonRows.slice(1).map((r) => r[0]),
      monitorNames,
    );

    // 3. Xuất CSV trên tab Thống kê -> khớp 7 bài của WS2025
    await page.locator('#er-tab-analytics').click();
    await page.locator('.er-svg-histogram g[data-bucket]').first().waitFor();
    const download1Promise = page.waitForEvent('download');
    await page.locator('#exam-rooms-shell [data-er-action="export-csv"]').click();
    const dl1 = await download1Promise;
    assert.equal(dl1.suggestedFilename(), 'BangDiem_WS2025.csv');
    const csv1Path = await dl1.path();
    const csv1Raw = fs.readFileSync(csv1Path);
    assert.deepEqual([...csv1Raw.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    const csv1Rows = parseCsvLines(csv1Raw.toString('utf8'));
    assert.equal(csv1Rows.length, 8);
    const nguyenRow1 = csv1Rows.find((r) => r[0] === 'Lê Thảo Nguyên');
    assert.ok(nguyenRow1);
    assert.equal(nguyenRow1[6], '6');
    assert.equal(nguyenRow1[8], 'Chờ chấm tự luận');

    // 4. Chuyển sang Chấm tự luận -> kiểm J/K trên toàn bộ 7 bài và Ctrl+Enter chấm Lê Thảo Nguyên 1 lần
    await page.locator('#er-tab-grading').click();
    await page.locator('.er-grade-item').first().waitFor();
    assert.equal(await page.locator('.er-grade-item').count(), 1);

    await page.locator('#er-pending-only-chk').uncheck();
    await page.waitForFunction(() => document.querySelectorAll('.er-grade-item').length === 7);
    const allDisplayedKeys = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.er-grade-item')).map((el) => el.dataset.gradeCard),
    );
    await page.keyboard.press('j');
    assert.equal(
      await page.evaluate(() => document.activeElement?.closest?.('.er-grade-item')?.dataset?.gradeCard),
      allDisplayedKeys[1],
    );
    await page.keyboard.press('j');
    assert.equal(
      await page.evaluate(() => document.activeElement?.closest?.('.er-grade-item')?.dataset?.gradeCard),
      allDisplayedKeys[2],
    );
    await page.keyboard.press('k');
    assert.equal(
      await page.evaluate(() => document.activeElement?.closest?.('.er-grade-item')?.dataset?.gradeCard),
      allDisplayedKeys[1],
    );

    // Chấm 1,5 đ cho Lê Thảo Nguyên bằng Ctrl+Enter (gắn intercept đếm số PUT)
    let putCount = 0;
    await page.route('**/api/rooms/**/grades/**', async (route) => {
      putCount += 1;
      await route.continue();
    });

    await page.locator('#er-pending-only-chk').check();
    await page.waitForFunction(() => document.querySelectorAll('.er-grade-item').length === 1);
    await page.keyboard.press('j');
    const nguyenScoreInp = page.locator('.er-grade-item .er-score-input');
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('er-score-input')), true);
    await nguyenScoreInp.fill('1.5');
    await page.keyboard.press('Control+Enter');
    await page.locator('.er-empty', { hasText: 'Tất cả bài tự luận đã được chấm đủ!' }).waitFor();
    assert.equal(putCount, 1);

    // 4. Quay lại Thống kê & Excel -> SVG và CSV phải cập nhật ngay theo bài vừa chấm (Lê Thảo Nguyên 6 + 1,5 = 7,5 -> mốc 6–8 tăng lên 2)
    await page.locator('#er-tab-analytics').click();
    await page.waitForFunction(() =>
      document.querySelector('.er-svg-histogram g[data-bucket="6–8"]')?.getAttribute('data-count') === '2',
    );
    assert.deepEqual(await readSvgBuckets(), [
      { bucket: '0–2', count: 1 },
      { bucket: '2–4', count: 1 },
      { bucket: '4–6', count: 1 },
      { bucket: '6–8', count: 2 },
      { bucket: '8–10', count: 2 },
    ]);

    const download2Promise = page.waitForEvent('download');
    await page.locator('#exam-rooms-shell [data-er-action="export-csv"]').click();
    const dl2 = await download2Promise;
    const csv2Rows = parseCsvLines(fs.readFileSync(await dl2.path(), 'utf8'));
    const nguyenRow2 = csv2Rows.find((r) => r[0] === 'Lê Thảo Nguyên');
    assert.ok(nguyenRow2);
    assert.equal(nguyenRow2[6], '7,5');
    assert.equal(nguyenRow2[8], 'Đã chấm đủ');

    assert.deepEqual(pageErrors, []);
    await context.close();
    context = null;
  } finally {
    await cleanup();
  }
});
