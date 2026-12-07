import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dependency, chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';
import { renderAutoCreateCardHTML, renderLiveTelemetryHTML, runAutoCreateExam } from '../matrix-synthesis.js';
import { referenceSide, referenceCompose } from '../reference.js';
import * as lessonPickerMod from '../lesson-picker.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const readText = (rel) => fs.readFile(path.join(root, rel), 'utf8');

function testStorageHarness() {
  const store = new Map();
  const prevFetch = globalThis.fetch;
  const prevIdb = globalThis.indexedDB;
  const prevCrypto = globalThis.crypto;
  const makeRequest = (executor) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.();
      } catch (err) {
        req.error = err;
        req.onerror?.();
      }
    });
    return req;
  };
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    transaction() {
      let pendingWork = 0;
      const tx = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        error: null,
        objectStore() {
          const runOp = (fn) => {
            pendingWork += 1;
            const req = { result: undefined, error: null, onsuccess: null, onerror: null };
            queueMicrotask(() => {
              try {
                req.result = fn();
                req.onsuccess?.();
              } catch (err) {
                req.error = err;
                tx.error = err;
                req.onerror?.();
              } finally {
                pendingWork -= 1;
                if (pendingWork === 0) queueMicrotask(() => tx.oncomplete?.());
              }
            });
            return req;
          };
          return {
            get: (k) => runOp(() => (store.has(k) ? structuredClone(store.get(k)) : undefined)),
            put: (v, k) => runOp(() => { store.set(k, structuredClone(v)); return k; }),
            delete: (k) => runOp(() => { store.delete(k); }),
          };
        },
      };
      return tx;
    },
  };
  globalThis.indexedDB = {
    open() {
      const req = makeRequest(() => fakeDb);
      req.onupgradeneeded = null;
      return req;
    },
  };
  return {
    restore() {
      globalThis.fetch = prevFetch;
      globalThis.indexedDB = prevIdb;
      if (prevCrypto) Object.defineProperty(globalThis, 'crypto', { value: prevCrypto, configurable: true });
    },
  };
}

test('Round 2A Unit 1: SVG THOUGHT_* có width/height <= 20, bỏ ngôn ngữ dev lô song song và thu gọn ai-thoughts-panel khi dừng', async () => {
  const htmlRunning = renderAutoCreateCardHTML({
    status: 'running',
    running: true,
    statusText: 'Đang soạn mục Hàm số · Thông hiểu · 2/10 câu',
    currentSection: 'Hàm số · Thông hiểu',
    phases: { plan: 'done', swarm: 'running', goal: 'pending', apply: 'pending' },
    thoughts: [
      { id: 't1', kind: 'thinking', title: 'Đọc ma trận Hàm số · Thông hiểu', detail: 'Đang kiểm tra YCCĐ' },
      { id: 't2', kind: 'tool', title: 'Tra cứu nguồn SGK', detail: 'Bài 1 · Khảo sát hàm số' },
    ],
    totalBatches: 2,
    completedBatches: 1,
    completedCount: 2,
    totalSlots: 10,
    draftQuestions: [],
  });

  const svgs = [...htmlRunning.matchAll(/<svg\b([^>]*)>/g)].map((m) => m[1]);
  assert.ok(svgs.length >= 2, 'Phải có SVG trong card thoughts');
  for (const attrs of svgs) {
    const w = Number(attrs.match(/\bwidth="(\d+)"/)?.[1] || 0);
    const h = Number(attrs.match(/\bheight="(\d+)"/)?.[1] || 0);
    assert.ok(w > 0 && w <= 20, `SVG thiếu hoặc quá lớn width="${w}": ${attrs}`);
    assert.ok(h > 0 && h <= 20, `SVG thiếu hoặc quá lớn height="${h}": ${attrs}`);
  }
  assert.ok(!/lô song song|\b\d+\/\d+\s*lô\b|Hoàn thành lô/i.test(htmlRunning), `Còn chữ dev trong running card: ${htmlRunning}`);
  assert.match(htmlRunning, /details class="ai-thoughts-panel[^"]*" open/, 'Khi đang chạy phải mở panel suy nghĩ');

  const htmlDone = renderAutoCreateCardHTML({
    status: 'ready',
    running: false,
    statusText: 'Đã soạn xong 10/10 câu',
    currentSection: 'Phương trình bậc hai · Vận dụng',
    phases: { plan: 'done', swarm: 'done', goal: 'done', apply: 'pending' },
    thoughts: [{ id: 'b1', kind: 'thinking', title: 'Phương trình bậc hai · Vận dụng', detail: 'Đã tạo 10/10 câu' }],
    totalBatches: 2,
    completedBatches: 2,
    completedCount: 10,
    totalSlots: 10,
    awaitingApproval: true,
    complete: { questions: Array.from({ length: 10 }, (_, i) => ({ id: `q-${i}`, stem: `Câu ${i + 1}` })), totalPoints: 10 },
    draftQuestions: [{ id: 'q-1', ordinal: 1, topic: 'Hàm số', type: 'mcq', level: 0, stem: 'Câu nháp 1' }],
  });
  assert.ok(!/<details class="ai-thoughts-panel[^"]*"\s+open\b/.test(htmlDone), 'Khi dừng/xong phải thu gọn ai-thoughts-panel để lộ draftQuestions');
  assert.ok(htmlDone.includes('Phương trình bậc hai'));
  assert.ok(htmlDone.includes('data-action="auto-create-apply"'));

  // Kiểm SSE stream qua runAutoCreateExam không sinh "lô song song" hay "Hoàn thành lô"
  const sseChunks = [
    'event: step\ndata: {"phase":"swarm","status":"done","completedCount":4,"totalBatches":2,"totalQuestions":4}\n\n',
    'event: batch\ndata: {"matrixTopic":"Hàm số","matrixLevelLabel":"Thông hiểu","totalBatches":2,"completedCount":2,"totalSlots":4,"previewQuestions":[{"id":"q1","ordinal":1,"stem":"Câu 1","type":"mcq","level":1,"topic":"Hàm số"}]}\n\n',
    'event: complete\ndata: {"status":"ok","totalPoints":10,"questions":[{"id":"q1","stem":"Câu 1","type":"mcq","options":["A","B","C","D"],"answer":0,"points":10,"topic":"Hàm số","level":1}]}\n\n',
  ];
  let capturedCard = '';
  const encoder = new TextEncoder();
  const mockFetch = async () => ({
    ok: true,
    headers: { get: () => 'text/event-stream' },
    body: {
      getReader() {
        let i = 0;
        return {
          async read() {
            if (i < sseChunks.length) return { value: encoder.encode(sseChunks[i++]), done: false };
            return { value: undefined, done: true };
          },
        };
      },
    },
  });
  await runAutoCreateExam(
    { exam: () => ({ id: 'ex-1', subject: 'Toán', grade: '12', minutes: 45, aiConsent: true, docs: [], questions: [] }), toast() {}, persist() {}, change() {}, render() {}, getSelected: () => null, qget: () => null },
    'Soạn đề Toán 12',
    {
      fetchImpl: mockFetch,
      consentGiven: true,
      persistToStore: false,
      host: null,
      onUpdate(snapshot) {
        capturedCard += renderAutoCreateCardHTML(snapshot);
      },
    },
  );
  assert.ok(!/lô song song|Hoàn thành lô|Đã xong lô/i.test(capturedCard), `SSE status/thought vẫn chứa chữ kỹ thuật: ${capturedCard.slice(0, 600)}`);

  // Giữ nguyên renderLiveTelemetryHTML cho t10 ("Lô 9/9")
  const telemetryHtml = renderLiveTelemetryHTML({
    providerFamily: 'gemini_flash',
    batchIndex: 9,
    completedBatches: 9,
    totalBatches: 9,
    passedCount: 50,
    totalSlots: 50,
    status: 'complete',
  });
  assert.match(telemetryHtml, /Lô 9\/9/);
});

test('Round 2A Unit 2: lesson-picker render bảng Markdown sạch và reference Mẫu đề thi sạch <thead>/<caption>', () => {
  const mdSample = 'Nội dung bài học:\n\n| Giá trị $x$ | $-1$ | $1$ |\n|---|---|---|\n| $y\'$ | $+$ | $-$ |\n\nKết luận cực trị.';
  assert.equal(typeof lessonPickerMod.lessonPreviewHTML, 'function', 'lesson-picker.js cần export lessonPreviewHTML');
  const previewHtml = lessonPickerMod.lessonPreviewHTML(mdSample);
  assert.ok(!previewHtml.includes('|---|'), `Vẫn lộ bảng Markdown thô: ${previewHtml}`);
  assert.match(previewHtml, /<table\b[^>]*>[\s\S]*<thead>[\s\S]*<tbody>/);
  assert.ok(previewHtml.includes('Kết luận cực trị.'));

  const diaLiCards = referenceSide({ subject: 'Địa lí', grade: '12', questions: [] }, null, 'templates');
  assert.ok(!/&lt;\/?(?:thead|caption)&gt;|<\/?(?:thead|caption)>/i.test(diaLiCards), `Tab Mẫu đề thi Địa lí vẫn lộ <thead>/<caption>: ${diaLiCards.slice(0, 400)}`);

  const vatLiCards = referenceSide({ subject: 'Vật lí', grade: '12', questions: [] }, null, 'templates');
  assert.ok(!/&lt;\/?(?:thead|caption)&gt;|<\/?(?:thead|caption)>/i.test(vatLiCards), `Tab Mẫu đề thi Vật lí vẫn lộ <thead>/<caption>: ${vatLiCards.slice(0, 400)}`);

  const composeHtml = referenceCompose({ id: 'ex', docs: [], assistantSources: [], questions: [], aiTimePreset: 'standard' }, null);
  assert.ok(composeHtml.includes('id="chat-time-preset"'));
  assert.ok(composeHtml.includes('Thời gian: Chuẩn (5 phút)'));
});

test('Round 2A Unit 3: CSS định nghĩa đủ 15 lớp AI Thoughts/Telemetry/Routing và giữ nguyên bất biến !important', async () => {
  const layoutCss = await readText('assets/layout.css');
  const tokensCss = await readText('assets/tokens.css');
  const paperCss = await readText('assets/paper.css');
  const notebookCss = await readText('assets/notebook.css');
  const darkCss = await readText('assets/dark-surfaces.css');
  const homeJs = await readText('home.js');
  const indexHtml = await readText('index.html');
  const matrixChatJs = await readText('matrix-chat.js');

  const countImportant = (s) => (s.match(/!important/g) || []).length;
  const totalImp = countImportant(tokensCss) + countImportant(layoutCss) + countImportant(paperCss);
  assert.ok(totalImp < 30, `Tổng !important phải < 30, hiện là ${totalImp}`);
  assert.equal(countImportant(notebookCss), 0);
  assert.equal(countImportant(darkCss), 0);
  assert.equal(countImportant(homeJs), 0);
  assert.ok(!indexHtml.includes('assets/usability.css'));
  assert.equal((matrixChatJs.match(/#(1d4ed8|2563eb|3b82f6|eff6ff|bfdbfe|93c5fd|172554)\b/gi) || []).length, 0);

  for (const sel of [
    '.ai-thoughts-panel',
    '.ai-thoughts-summary',
    '.ai-thoughts-dot',
    '.ai-thoughts-chevron',
    '.ai-thoughts-list',
    '.ai-thought-item',
    '.ai-thought-icon',
    '.ai-thought-icon svg',
    '.ai-thought-body',
    '.ai-thought-title',
    '.ai-thought-detail',
    '.auto-create-consent',
    '.auto-create-error',
    '.matrix-live-telemetry',
    '.chat-confirm-preview',
    '.role-routing-panel',
  ]) {
    assert.ok(layoutCss.includes(sel), `Thiếu CSS cho ${sel}`);
  }
  assert.match(layoutCss, /\.assistant-body\s*\{[^}]*overflow-x:\s*hidden/);
  assert.match(layoutCss, /\.auto-create-card\s*\{[^}]*overflow:\s*hidden/);
  assert.ok(!homeJs.includes('TRƯỜNG THPT MẪU'), 'home.js vẫn giữ TRƯỜNG THPT MẪU');
});

test('Round 2B Unit 4: storage.resolveStateConflict hỗ trợ merge-exam và save-as-copy chống mất dữ liệu 409', async () => {
  const harness = testStorageHarness();
  let revision = 1;
  let serverState = {
    current: 'ex-1',
    exams: [
      {
        id: 'ex-1',
        title: 'Đề Toán 12',
        revision: 1,
        questions: [
          { id: 'q1', v: 1, stem: 'Câu 1 gốc', options: ['A', 'B', 'C', 'D'], answer: 0 },
          { id: 'q2', v: 1, stem: 'Câu 2 gốc', options: ['A', 'B', 'C', 'D'], answer: 1 },
        ],
      },
    ],
  };
  globalThis.fetch = async (url, options = {}) => {
    if (!options.body) return { ok: true, json: async () => ({ value: structuredClone(serverState), revision }) };
    const body = JSON.parse(options.body);
    if (Number(options.headers['If-Match']) !== revision) {
      return { ok: false, status: 409, json: async () => ({ code: 'stale_snapshot', error: 'Đã đổi ở cửa sổ khác' }) };
    }
    serverState = body.value;
    revision += 1;
    return { ok: true, json: async () => ({ revision }) };
  };

  try {
    const storage = await import(`../storage.js?r2test=${Date.now()}`);
    storage.setIdentity('local');
    const localDraft = await storage.get('state');
    // Tab A lưu sửa Câu 1 lên server (revision 1 -> 2)
    serverState.exams[0].revision = 2;
    serverState.exams[0].questions[0] = { id: 'q1', v: 2, stem: 'Câu 1 đã sửa từ Tab A', options: ['A', 'B', 'C', 'D'], answer: 0 };
    revision = 2;

    // Tab B sửa Câu 2 -> gặp 409
    localDraft.exams[0].questions[1] = { id: 'q2', v: 2, stem: 'Câu 2 đã sửa từ Tab B', options: ['A', 'B', 'C', 'D'], answer: 2 };
    await assert.rejects(storage.put('state', localDraft));
    assert.equal(storage.hasStateConflict(), true);

    const merged = await storage.resolveStateConflict('merge-exam', 'ex-1');
    assert.equal(merged.exams[0].questions[0].stem, 'Câu 1 đã sửa từ Tab A', 'Phải giữ sửa Câu 1 từ Tab A');
    assert.equal(merged.exams[0].questions[1].stem, 'Câu 2 đã sửa từ Tab B', 'Phải giữ sửa Câu 2 từ Tab B');
    assert.equal(storage.hasStateConflict(), false);

    // Ca trùng cùng Câu 1: merge-exam phải báo lỗi rõ câu trùng và save-as-copy tách thành 2 đề
    const draftOverlap = await storage.get('state');
    serverState.exams[0].revision = 3;
    serverState.exams[0].questions[0] = { id: 'q1', v: 3, stem: 'Câu 1 Tab A mới hơn', options: ['A', 'B', 'C', 'D'], answer: 0 };
    revision = 4;
    draftOverlap.exams[0].questions[0] = { id: 'q1', v: 3, stem: 'Câu 1 Tab B xung đột', options: ['A', 'B', 'C', 'D'], answer: 3 };
    await assert.rejects(storage.put('state', draftOverlap));

    await assert.rejects(storage.resolveStateConflict('merge-exam', 'ex-1'), /Câu 1/);
    assert.equal(storage.hasStateConflict(), true);

    const savedAsCopy = await storage.resolveStateConflict('save-as-copy', 'ex-1');
    assert.equal(savedAsCopy.exams.length, 2, 'Phải giữ đủ cả 2 bản đề trong kho');
    assert.notEqual(savedAsCopy.exams[0].id, savedAsCopy.exams[1].id);
    assert.equal(savedAsCopy.exams.find((x) => x.id === 'ex-1').questions[0].stem, 'Câu 1 Tab A mới hơn');
    assert.equal(savedAsCopy.exams.find((x) => x.id !== 'ex-1').questions[0].stem, 'Câu 1 Tab B xung đột');
    assert.equal(storage.hasStateConflict(), false);
  } finally {
    harness.restore();
  }
});

test('Round 2A+2B Browser E2E: Chrome 1280x720 Sáng/Tối thực tế trên FastAPI', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mach-r2-e2e-'));
  const server = await startWorkspaceServer(dataDir);
  let browser;

  async function measureContrast(locator) {
    return locator.evaluate((node) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const paint = (c) => { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); };
      const lum = () => {
        const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
        const lin = Array.from(rgb, (n) => {
          const v = n / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return lin[0] * 0.2126 + lin[1] * 0.7152 + lin[2] * 0.0722;
      };
      const parents = [];
      for (let el = node; el; el = el.parentElement) parents.unshift(el);
      paint('white');
      for (const p of parents) paint(getComputedStyle(p).backgroundColor);
      const bg = lum();
      paint(getComputedStyle(node).color);
      const fg = lum();
      return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
    });
  }

  try {
    browser = await dependency('playwright-core').chromium.launch({ headless: true, executablePath: chromePath() });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    // 1. Trang chủ không có TRƯỜNG THPT MẪU & không tràn ngang
    await page.goto(`${server.base}/#home`, { waitUntil: 'networkidle' });
    await page.locator('.home-demo-paper').waitFor();
    const homeInfo = await page.evaluate(() => ({
      text: document.querySelector('.home-demo-paper')?.innerText || '',
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    assert.ok(!homeInfo.text.includes('TRƯỜNG THPT MẪU'), `Home demo paper vẫn hiện TRƯỜNG THPT MẪU: ${homeInfo.text}`);
    assert.equal(homeInfo.overflowX, false);

    // 2. Ma trận & đặc tả Sáng/Tối
    await page.goto(`${server.base}/#teaching-tools`, { waitUntil: 'networkidle' });
    await page.locator('.tm-library-page').waitFor();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : ''; }, theme);
      await page.waitForTimeout(380);
      const tmRatio = await measureContrast(page.locator('.tm-library-page h1'));
      assert.ok(tmRatio >= 4.5, `Ma trận & đặc tả (${theme}) heading contrast ${tmRatio.toFixed(2)} < 4.5`);
      const gdptRatio = await measureContrast(page.locator('#gdpt-2018-presets .gdpt-preset-card h3').first());
      assert.ok(gdptRatio >= 4.5, `GDPT preset (${theme}) contrast ${gdptRatio.toFixed(2)} < 4.5`);
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = ''; });
    await page.waitForTimeout(250);

    // 3. Bàn soạn Toán 12 & Preflight GV / Dấu phẩy điểm / Click Q3 / Sửa lời giải focus
    await page.goto(`${server.base}/?view=workspace`, { waitUntil: 'networkidle' });
    await page.locator('.paper-scroll .paper').waitFor();
    await page.locator('aside .tabs [data-tab="templates"]').click();
    await page.locator('[data-action="load-workshop-sample"][data-template-id="ws-toan-12-bgd2025"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length >= 10);

    const firstPointLabel = await page.locator('.question .q-label').first().innerText();
    assert.ok(!/\d+\.\d+\s*điểm/.test(firstPointLabel), `Điểm cạnh câu vẫn dùng dấu chấm: ${firstPointLabel}`);
    assert.match(firstPointLabel, /0,25 điểm/);

    // Bấm Tab Mẫu đề thi ở Địa lí -> không lộ <thead>/<caption>
    await page.evaluate(async () => {
      const btn = document.querySelector('[data-action="load-workshop-sample"][data-template-id="ws-dia-li-12-tunhien-vung"]');
      btn?.scrollIntoView?.();
    });
    const templateCardsText = await page.locator('.side-content').innerText();
    assert.ok(!/<thead>|<caption>/i.test(templateCardsText), `Tab Mẫu đề thi lộ thẻ HTML thô: ${templateCardsText}`);

    // Bấm các vị trí chữ thường Q3 không được mở .composer-shell; bấm trực tiếp .katex-html mới mở
    const q3 = page.locator('.paper .question').nth(2);
    await q3.scrollIntoViewIfNeeded();
    const q3Pts = await q3.evaluate((el) => {
      const pm = el.querySelector('.stem-editor .ProseMirror');
      const r = pm.getBoundingClientRect();
      const katexRect = pm.querySelector('.math-atom .katex-html')?.getBoundingClientRect()?.toJSON() || null;
      return {
        plainLeft: { x: Math.round(r.left + 20), y: Math.round(r.top + 12) },
        plainEndLine2: { x: Math.round(r.left + r.width * 0.7), y: Math.round(r.bottom - 8) },
        atomCenter: katexRect ? { x: Math.round(katexRect.left + katexRect.width / 2), y: Math.round(katexRect.top + katexRect.height / 2) } : null,
      };
    });
    await page.mouse.click(q3Pts.plainLeft.x, q3Pts.plainLeft.y);
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.composer-shell').count(), 0, 'Bấm chữ thường đầu Q3 không được mở MathLive');
    await page.mouse.click(q3Pts.plainEndLine2.x, q3Pts.plainEndLine2.y);
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.composer-shell').count(), 0, 'Bấm khoảng trống/chữ dòng 2 Q3 không được mở MathLive');
    assert.ok(q3Pts.atomCenter);
    await page.mouse.click(q3Pts.atomCenter.x, q3Pts.atomCenter.y);
    await page.locator('.composer-shell').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.composer-shell'));

    // Chế độ Đáp án GV: Sửa lời giải phải tự đặt focus vào .ProseMirror & Preflight không cảnh báo ngắt trang giả
    await page.locator('.editing-bar [data-action="view-teacher"]').click();
    await page.locator('[data-action="toggle-solution-edit"]').first().click();
    await page.waitForTimeout(120);
    const activeIsEditor = await page.evaluate(() => Boolean(document.activeElement?.closest?.('.solution-short-pane .ProseMirror')));
    assert.equal(activeIsEditor, true, 'Bấm Sửa lời giải phải đặt focus ngay vào .solution-short-pane .ProseMirror');
    await page.locator('.solution-short-pane [data-action="close-solution-edit"]').first().click();

    await page.locator('header [data-action="export"]').click();
    await page.waitForFunction(() => document.querySelector('#export-preflight-panel')?.dataset?.preflightLoaded === 'true');
    const preflightPill = await page.locator('#export-preflight-panel .pill').innerText();
    assert.ok(!preflightPill.includes('Cần rà soát ngắt trang / OCR trước khi in'), `Preflight GV bật cờ ngắt trang giả: ${preflightPill}`);

    // Bấm đúp nút backup-local chỉ tải 1 tệp
    const downloads = [];
    page.on('download', (d) => downloads.push(d.suggestedFilename()));
    await Promise.all([
      page.waitForEvent('download', { timeout: 8000 }),
      page.locator('#dialog [data-action="backup-local"]').dblclick(),
    ]);
    await page.waitForTimeout(400);
    assert.equal(downloads.length, 1, `Bấm đúp backup-local tải ${downloads.length} tệp thay vì 1`);
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => Boolean(document.querySelector('#dialog')?.open))) {
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // 4. Trợ lý AI Auto-Create: mock SSE stream, icon <= 20px, không tràn ngang, Sáng/Tối >= 4.5:1, select không cắt chữ
    if (!(await page.locator('#chat-input').isVisible())) {
      await page.locator('.editing-bar [data-action="toggle-ai"], header [data-action="toggle-ai"]').first().click();
    }
    await page.locator('#chat-time-preset').waitFor();
    const timePresetFit = await page.evaluate(() => {
      const sel = document.getElementById('chat-time-preset');
      const cs = getComputedStyle(sel);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = cs.font;
      const selectedText = sel.selectedOptions[0]?.textContent || '';
      const textW = ctx.measureText(selectedText).width;
      return { text: selectedText, clientW: sel.clientWidth, textW, fits: sel.clientWidth >= textW + 18 };
    });
    assert.ok(timePresetFit.fits, `#chat-time-preset bị cắt chữ: ${JSON.stringify(timePresetFit)}`);

    await page.route('**/api/exams/*/agent/auto-create', async (route) => {
      const sse = [
        'event: step\ndata: {"phase":"plan","status":"done","totalQuestions":2,"subject":"Toán","grade":"12"}\n\n',
        'event: batch\ndata: {"matrixTopic":"Hàm số","matrixLevelLabel":"Thông hiểu","totalBatches":2,"completedCount":1,"totalSlots":2,"previewQuestions":[{"id":"d1","ordinal":1,"topic":"Hàm số","type":"mcq","level":1,"stem":"Câu nháp 1"}]}\n\n',
        'event: step\ndata: {"phase":"swarm","status":"done","completedCount":2,"totalBatches":2}\n\n',
        'event: complete\ndata: {"status":"ok","totalPoints":10,"questions":[{"id":"d1","stem":"Câu 1","type":"mcq","options":["A","B","C","D"],"answer":0,"points":5,"topic":"Hàm số","level":1},{"id":"d2","stem":"Câu 2","type":"mcq","options":["A","B","C","D"],"answer":1,"points":5,"topic":"Hàm số","level":1}]}\n\n',
      ].join('');
      await route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body: sse });
    });

    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('mach:auto-create-exam', {
        detail: { prompt: 'Soạn đề mới Toán 12', consentGiven: true },
      }));
    });
    await page.locator('.auto-create-card[data-status="review"], .auto-create-card[data-status="complete"]').waitFor({ timeout: 10000 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : ''; }, theme);
      await page.waitForTimeout(380);
      const aiMetrics = await page.evaluate(() => {
        const body = document.querySelector('.assistant-body');
        const card = document.querySelector('.auto-create-card');
        const svgs = [...document.querySelectorAll('.ai-thought-icon svg')].map((s) => {
          const r = s.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height) };
        });
        const details = document.querySelector('.ai-thoughts-panel');
        return {
          bodyScrollW: body.scrollWidth,
          bodyClientW: body.clientWidth,
          noHScroll: body.scrollWidth <= body.clientWidth + 1,
          svgs,
          detailsOpen: Boolean(details?.open),
          cardText: card?.innerText || '',
        };
      });
      assert.equal(aiMetrics.noHScroll, true, `.assistant-body bị cuộn ngang (${theme}): ${JSON.stringify(aiMetrics)}`);
      assert.ok(aiMetrics.svgs.length >= 1 && aiMetrics.svgs.every((s) => s.w <= 20 && s.h <= 20), `SVG icon lớn > 20px: ${JSON.stringify(aiMetrics.svgs)}`);
      assert.equal(aiMetrics.detailsOpen, false, '.ai-thoughts-panel phải thu gọn khi chạy xong');
      assert.ok(!/lô song song|Hoàn thành lô/i.test(aiMetrics.cardText), `Còn chữ dev trong card: ${aiMetrics.cardText}`);

      // Mở thử details để đo tương phản chữ suy nghĩ ở cả Sáng/Tối
      await page.evaluate(() => { const d = document.querySelector('.ai-thoughts-panel'); if (d) d.open = true; });
      await page.waitForTimeout(100);
      const titleRatio = await measureContrast(page.locator('.ai-thought-title').first());
      const detailRatio = await measureContrast(page.locator('.ai-thought-detail').first());
      assert.ok(titleRatio >= 4.5, `ai-thought-title (${theme}) contrast ${titleRatio.toFixed(2)} < 4.5`);
      assert.ok(detailRatio >= 4.5, `ai-thought-detail (${theme}) contrast ${detailRatio.toFixed(2)} < 4.5`);
      await page.evaluate(() => { const d = document.querySelector('.ai-thoughts-panel'); if (d) d.open = false; });
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = ''; });

    // 5. SGK Modal & Kho đề không bị cắt đáy ở 1280x720 (kể cả sau khi tick bài hiện chip ở .sgk-footer)
<<<<<<< HEAD
    const directLessonBtn = page.locator('[data-action="lesson-sources"]:visible').first();
    if (await directLessonBtn.count()) {
      await directLessonBtn.click();
    } else {
      await page.locator('[data-notebook-tab]').click();
      await page.locator('.notebook-source-tools [data-action="assistant-sources"]').first().click();
      await page.locator('#dialog [data-action="lesson-sources"]').first().click();
    }
=======
    const srcDisclosure = page.locator('details.assistant-source-disclosure:not([open]) > summary');
    if (!(await page.locator('[data-action="lesson-sources"]:visible').count()) && await srcDisclosure.count()) {
      await srcDisclosure.first().click();
    }
    await page.locator('[data-action="lesson-sources"]:visible').first().click();
>>>>>>> origin/main
    await page.locator('.sgk-modal').waitFor();
    const firstCb = page.locator('.sgk-lesson-row input[type="checkbox"]').first();
    await firstCb.check();
    await page.locator('[data-lesson-selected-chips]:not([hidden])').waitFor();
    await page.waitForTimeout(150);
    const sgkCheck = await page.evaluate(() => {
      const dlg = (document.querySelector('.sgk-modal')?.closest('dialog') || document.querySelector('#dialog')).getBoundingClientRect();
      const foot = document.querySelector('.sgk-footer').getBoundingClientRect();
      const btns = [...document.querySelectorAll('.sgk-footer button')];
      const allBtnsInside = btns.every((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= dlg.top - 1 && r.bottom <= dlg.bottom + 1 && r.bottom <= innerHeight;
      });
      return {
        dlgBottom: Math.round(dlg.bottom),
        footBottom: Math.round(foot.bottom),
        vh: innerHeight,
        footInside: foot.bottom <= dlg.bottom + 1 && foot.bottom <= innerHeight,
        allBtnsInside,
        chipsVisible: !document.querySelector('[data-lesson-selected-chips]')?.hidden,
      };
    });
    assert.equal(sgkCheck.chipsVisible, true, 'Phải hiện chip bài đã chọn');
    assert.equal(sgkCheck.footInside && sgkCheck.allBtnsInside, true, `Nút đáy SGK bị cắt ở 1280x720: ${JSON.stringify(sgkCheck)}`);
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => Boolean(document.querySelector('#dialog')?.open))) {
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    await page.locator('[data-action="library"]:visible').first().click();
    await page.locator('.wb-library').waitFor();
    const libCheck = await page.evaluate(() => {
      const dlg = document.querySelector('#dialog').getBoundingClientRect();
      const foot = document.querySelector('#dialog .modal-foot').getBoundingClientRect();
      return { dlgBottom: Math.round(dlg.bottom), footBottom: Math.round(foot.bottom), vh: innerHeight, footInside: foot.bottom <= dlg.bottom + 1 && foot.bottom <= innerHeight };
    });
    assert.equal(libCheck.footInside, true, `Đáy Kho đề bị cắt ở 1280x720: ${JSON.stringify(libCheck)}`);
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => Boolean(document.querySelector('#dialog')?.open))) {
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // 6. Xóa [data-dialog-feedback] cũ khi đóng/mở hộp thoại
    const directImport = page.locator('[data-action="import-doc"]:visible');
    if ((await directImport.count()) > 0) {
      await directImport.first().click();
    } else {
      await page.locator('[data-action="menu"][data-menu="file"]').click();
      await page.locator('.document-menu [data-action="import-doc"]').click();
    }
    await page.locator('#mvp-file').waitFor({ state: 'attached' });
    await page.locator('#mvp-file').setInputFiles({ name: 'bad.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await page.locator('#dialog [data-dialog-feedback]').waitFor();
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => Boolean(document.querySelector('#dialog')?.open))) {
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
    await page.locator('[data-action="export"]').first().click();
    await page.locator('#export-preflight-panel').waitFor();
    assert.equal(await page.locator('#dialog [data-dialog-feedback]').count(), 0, 'Phải dọn [data-dialog-feedback] cũ khi mở modal mới');
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => Boolean(document.querySelector('#dialog')?.open))) {
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // 7. Hai tab Chrome song song (HTTP 409): Tab A sửa Câu 1, Tab B sửa Câu 2 -> Gộp giữ đủ cả hai
    const pageB = await context.newPage();
    pageB.setDefaultTimeout(15000);
    await pageB.goto(`${server.base}/?view=workspace`, { waitUntil: 'networkidle' });
    await pageB.locator('.paper-scroll .paper .question').first().waitFor();

    // Tab A sửa Câu 1 và lưu lên server
    const q1EdA = page.locator('.paper .question').nth(0).locator('.stem-editor .ProseMirror');
    await q1EdA.click();
    await page.keyboard.type(' (TabA-Q1)');
    await page.waitForTimeout(800);
    await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));

    // Tab B sửa Câu 2 -> gặp 409 Conflict -> hiện nút Chọn bản để tiếp tục -> Gộp sửa đổi
    const q2EdB = pageB.locator('.paper .question').nth(1).locator('.stem-editor .ProseMirror');
    await q2EdB.click();
    await pageB.keyboard.type(' (TabB-Q2)');
    await pageB.waitForTimeout(900);
    await pageB.locator('[data-action="save-conflict"]:visible').waitFor({ timeout: 10000 });
    await pageB.locator('[data-action="save-conflict"]:visible').click();
    await pageB.locator('[data-action="save-conflict-resolve"][data-mode="merge-exam"]').waitFor();
    await pageB.locator('[data-action="save-conflict-resolve"][data-mode="merge-exam"]').click();
    await pageB.waitForFunction(() => !document.querySelector('#dialog')?.open);

    const mergedKv = await (await pageB.request.get(`${server.base}/api/kv?key=state`)).json();
    const mergedExam = mergedKv.value.exams.find((x) => x.id === mergedKv.value.current);
    assert.ok(mergedExam.questions[0].stem.includes('(TabA-Q1)'), `Mất sửa Câu 1 Tab A sau merge: ${mergedExam.questions[0].stem}`);
    assert.ok(mergedExam.questions[1].stem.includes('(TabB-Q2)'), `Mất sửa Câu 2 Tab B sau merge: ${mergedExam.questions[1].stem}`);
    await pageB.close();

    assert.deepEqual(pageErrors, []);
  } finally {
    try { await browser?.close(); } finally { server.stop(); }
    await fs.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
});
