import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {buildBankPayload, renderQuestionBankItemsHTML} from '../assets/ui/vip-tools.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

function createMemoryStorageEnv(initialFetch) {
  const data = new Map();
  const prev = {
    indexedDB: globalThis.indexedDB,
    fetch: globalThis.fetch,
    sessionStorage: globalThis.sessionStorage,
  };
  function transaction() {
    let remaining = 0;
    const enqueue = (cb) => {
      remaining++;
      queueMicrotask(() => {
        cb();
        if (--remaining === 0) tx.oncomplete?.();
      });
    };
    const store = {
      get(key) {
        const req = {};
        enqueue(() => {
          req.result = structuredClone(data.get(key));
          req.onsuccess?.();
        });
        return req;
      },
      put(value, key) {
        const copy = structuredClone(value);
        enqueue(() => data.set(key, copy));
      },
      delete(key) {
        enqueue(() => data.delete(key));
      },
    };
    const tx = {objectStore: () => store};
    return tx;
  }
  const session = new Map();
  globalThis.indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {transaction};
        request.onsuccess?.();
      });
      return request;
    },
  };
  globalThis.sessionStorage = {
    getItem: (k) => session.get(k) ?? null,
    setItem: (k, v) => session.set(k, String(v)),
  };
  globalThis.fetch = initialFetch;
  return {
    restore() {
      Object.assign(globalThis, prev);
    },
  };
}

test('Round 25 Unit: storage.hasRemoteState phân biệt trạng thái rỗng vs đã có bản lưu từ server', async () => {
  let remotePayload = {value: null, revision: 0};
  const env = createMemoryStorageEnv(async (_url, options) => {
    if (!options?.body) {
      return {ok: true, status: 200, json: async () => structuredClone(remotePayload)};
    }
    return {ok: true, status: 200, json: async () => ({revision: 1})};
  });
  try {
    const db = await import('../assets/ui/storage.js?r25=' + crypto.randomUUID());
    assert.equal(db.hasRemoteState(), false);

    await db.get('state');
    assert.equal(db.hasRemoteState(), false);

    remotePayload = {value: {title: 'Đề trên server'}, revision: 3};
    await db.get('state');
    assert.equal(db.hasRemoteState(), true);
    assert.equal(db.hasPendingWrites(), false);
  } finally {
    env.restore();
  }
});

test('Round 25 Unit: renderQuestionBankItemsHTML gắn huy hiệu Đã có trong đề đúng chuẩn hóa và bỏ qua stem < 6 ký tự', () => {
  const exam = blank('Toán');
  exam.questions = [
    {
      id: 'q1',
      type: 'mcq',
      stem: 'Tìm giá trị lớn nhất của biểu thức $P = x(1 - x)$ trên đoạn $[0; 1]$.',
      options: ['1/4', '1/2', '1', '0'],
      answer: 0,
      level: 1,
      points: 2,
    },
    {
      id: 'q2',
      type: 'short',
      stem: 'Câu 1',
      level: 0,
      points: 1,
    },
  ];
  const items = [
    {
      id: 'b-dup',
      subject: 'Toán',
      grade: '10',
      topic: 'Bất đẳng thức',
      level: 1,
      points: 2,
      question: {
        type: 'mcq',
        stem: '  tìm   GIÁ TRỊ lớn nhất của biểu thức $P = x(1 - x)$   trên đoạn $[0; 1]$.  ',
        options: ['1/4', '1/2', '1', '0'],
      },
    },
    {
      id: 'b-short',
      subject: 'Toán',
      grade: '10',
      topic: 'Ngắn',
      level: 0,
      points: 1,
      question: {
        type: 'short',
        stem: '  câu 1 ',
      },
    },
    {
      id: 'b-unique',
      subject: 'Toán',
      grade: '10',
      topic: 'Tích phân',
      level: 2,
      points: 3,
      question: {
        type: 'mcq',
        stem: 'Tính nguyên hàm của hàm số $f(x) = \\sin x + \\cos x$.',
        options: ['A', 'B', 'C', 'D'],
      },
    },
  ];
  const html = renderQuestionBankItemsHTML(items, new Set(), exam);
  assert.match(
    html,
    /data-bank-id="b-dup"[\s\S]*?<span class="qbank-badge qbank-badge-in-exam" data-in-exam-ordinal="1">Đã có trong đề \(Câu 1\)<\/span>/,
  );
  const shortCardSlice = html.slice(html.indexOf('data-bank-id="b-short"'), html.indexOf('data-bank-id="b-unique"'));
  assert.doesNotMatch(shortCardSlice, /qbank-badge-in-exam/);
  const uniqueCardSlice = html.slice(html.indexOf('data-bank-id="b-unique"'));
  assert.doesNotMatch(uniqueCardSlice, /qbank-badge-in-exam/);
});

test('Round 25 Chrome + FastAPI: không PUT /api/kv khi mở tab 2, click badge đỏ mở modal conflict, và badge Đã có trong đề WCAG AA', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r25-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r25-e2e';
    seedExam.title = 'Đề kiểm thử Vòng 25';
    seedExam.grade = '10';
    seedExam.minutes = 45;
    seedExam.matrix = [{topic: 'Hàm số', type: 'mcq', pointsQ4: 40, targets: [1, 0, 0, 0]}];
    seedExam.questions = [
      {
        id: 'q-r25-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 10,
        stem: 'Cho hàm số $y = x^3 - 3x + 1$. Tìm giá trị cực đại của hàm số.',
        options: ['3', '1', '-1', '0'],
        answer: 0,
        answerKnown: true,
        explanation: 'Cực đại tại $x = -1$, $y = 3$.',
      },
    ];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: seedExam.id,
          exams: [seedExam],
          trash: [],
          prefs: [],
        },
      }),
    });
    assert.equal(putInit.status, 200);
    const kvInitial = await (await fetch(`${base}/api/kv?key=state`)).json();
    const initialRevision = kvInitial.revision;
    assert.ok(initialRevision >= 1);

    const postDupRes = await fetch(`${base}/api/question-bank`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify(
        buildBankPayload(seedExam, {
          ...seedExam.questions[0],
          id: 'q-bank-src-1',
          stem: '  cho hàm số $y = x^3 - 3x + 1$.   tìm giá trị CỰC ĐẠI của hàm số.  ',
        }),
      ),
    });
    assert.equal(postDupRes.ok, true);
    const dupBankId = String((await postDupRes.json())?.item?.id || '');
    assert.ok(dupBankId);

    const postUniqueRes = await fetch(`${base}/api/question-bank`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify(
        buildBankPayload(seedExam, {
          id: 'q-bank-src-2',
          type: 'mcq',
          topic: 'Tích phân',
          level: 1,
          points: 2,
          stem: 'Tính tích phân xác định $\\int_0^1 (3x^2 + 1)\\,dx$ bằng bao nhiêu?',
          options: ['2', '1', '3', '4'],
          answer: 0,
          answerKnown: true,
        }),
      ),
    });
    assert.equal(postUniqueRes.ok, true);
    const uniqueBankId = String((await postUniqueRes.json())?.item?.id || '');
    assert.ok(uniqueBankId);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});

    // Tab 1: mở workspace trên state đã seed, không được tạo revision rác khi khởi tạo
    const ctx1 = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page1 = await ctx1.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const tab1Conflicts = [];
    let expected409Remaining = 0;
    page1.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (expected409Remaining > 0 && txt.includes('409 (Conflict)')) {
          expected409Remaining--;
          return;
        }
        consoleErrors.push(txt);
      }
    });
    page1.on('pageerror', (err) => pageErrors.push(err.message));
    page1.on('response', (res) => {
      if (res.status() === 409 && res.url().includes('/api/kv')) tab1Conflicts.push(res.status());
    });

    await page1.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page1.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});
    await page1.waitForTimeout(300);

    const kvAfterTab1Load = await (await fetch(`${base}/api/kv?key=state`)).json();
    assert.equal(kvAfterTab1Load.revision, initialRevision, 'Tải Tab 1 khi đã có remote state không được tự PUT /api/kv');

    // Context 2: mở /, /#home và /phong-thi/ABC123 -> 0 PUT /api/kv & giữ nguyên revision server
    const ctx2 = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page2 = await ctx2.newPage();
    const ctx2KvPuts = [];
    const roomStatuses = [];
    page2.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[ctx2] ${msg.text()}`);
    });
    page2.on('pageerror', (err) => pageErrors.push(`[ctx2] ${err.message}`));
    page2.on('request', (req) => {
      if (req.method() === 'PUT' && req.url().includes('/api/kv')) {
        ctx2KvPuts.push(req.url());
      }
    });
    page2.on('response', (res) => {
      if (res.url().includes('/phong-thi/ABC123')) {
        roomStatuses.push(res.status());
      }
    });

    await page2.goto(`${base}/`, {waitUntil: 'networkidle'});
    await page2.waitForTimeout(200);
    await page2.goto(`${base}/#home`, {waitUntil: 'networkidle'});
    await page2.waitForTimeout(200);
    await page2.goto(`${base}/phong-thi/ABC123`, {waitUntil: 'networkidle'});
    await page2.waitForTimeout(250);

    assert.ok(roomStatuses.includes(303), `/phong-thi/ABC123 phải redirect 303, thấy: ${JSON.stringify(roomStatuses)}`);
    assert.ok(page2.url().endsWith('/#home'), `URL cuối sau /phong-thi/ABC123 phải là /#home, thấy: ${page2.url()}`);
    assert.deepEqual(ctx2KvPuts, [], 'Mở tab 2 ở /, /#home, /phong-thi/ABC123 không được phát sinh PUT /api/kv');

    const kvAfterCtx2 = await (await fetch(`${base}/api/kv?key=state`)).json();
    assert.equal(kvAfterCtx2.revision, initialRevision, 'Revision server phải giữ nguyên sau khi tab 2 mở các route');
    await ctx2.close();

    // Tab 1 sửa tiêu đề và lưu thành công 200 OK (0 xung đột 409)
    const save200Promise = page1.waitForResponse(
      (res) => res.url().includes('/api/kv') && res.request().method() === 'PUT' && res.status() === 200,
      {timeout: 10000},
    );
    await page1.locator('.header-title').fill('Đề kiểm thử Vòng 25 · Tab 1');
    await save200Promise;
    await page1.waitForFunction(
      () => document.querySelector('.saved')?.dataset?.saveState === 'saved',
      null,
      {timeout: 5000},
    );
    assert.deepEqual(tab1Conflicts, [], 'Tab 1 lưu lần đầu không được dính 409');

    const kvAfterTab1Save = await (await fetch(`${base}/api/kv?key=state`)).json();
    assert.ok(kvAfterTab1Save.revision > initialRevision);

    // Giả lập tab khác ghi bản mới lên server sau khi Tab 1 đã mở
    const remoteState = structuredClone(kvAfterTab1Save.value);
    remoteState.exams[0].minutes = 60;
    const putOtherTab = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        'If-Match': String(kvAfterTab1Save.revision),
      },
      body: JSON.stringify({key: 'state', value: remoteState}),
    });
    assert.equal(putOtherTab.status, 200);

    // Tab 1 sửa tiêu đề tiếp -> dính 409 -> badge .saved chuyển sang conflict + title đúng -> bấm badge mở modal chọn bản
    expected409Remaining = 1;
    const conflictWait = page1.waitForResponse(
      (res) => res.url().includes('/api/kv') && res.request().method() === 'PUT' && res.status() === 409,
      {timeout: 10000},
    );
    await page1.locator('.header-title').fill('Đề Vòng 25 đã sửa');
    await conflictWait;

    await page1.waitForFunction(
      () => document.querySelector('.saved')?.dataset?.saveState === 'conflict',
      null,
      {timeout: 5000},
    );
    const conflictTitle = await page1.locator('.saved').getAttribute('title');
    assert.equal(
      conflictTitle,
      'Có bản mới ở cửa sổ khác · Bấm để chọn bản tiếp tục hoặc gộp sửa đổi',
    );

    await page1.locator('.saved[data-save-state="conflict"]').click();
    await page1.waitForFunction(() => document.getElementById('dialog')?.open === true, null, {timeout: 5000});
    assert.match(await page1.locator('#dialog-title').textContent(), /Chọn bản đề để tiếp tục/);
    const mergeBtn = page1.locator('button[data-action="save-conflict-resolve"][data-mode="merge-exam"]');
    await mergeBtn.waitFor({state: 'visible'});

    const resolveSaveWait = page1.waitForResponse(
      (res) => res.url().includes('/api/kv') && res.request().method() === 'PUT' && res.status() === 200,
      {timeout: 10000},
    );
    await mergeBtn.click();
    await resolveSaveWait;
    await page1.waitForFunction(() => !document.getElementById('dialog')?.open, null, {timeout: 5000});
    await page1.waitForFunction(
      () => document.querySelector('.saved')?.dataset?.saveState === 'saved',
      null,
      {timeout: 5000},
    );
    assert.equal(
      await page1.locator('.saved').getAttribute('title'),
      'Đã lưu tự động · Bấm để xem lịch sử khôi phục',
    );
    const kvAfterMerge = await (await fetch(`${base}/api/kv?key=state`)).json();
    assert.equal(kvAfterMerge.value.exams[0].minutes, 60);
    assert.equal(kvAfterMerge.value.exams[0].title, 'Đề Vòng 25 đã sửa');

    // Ngân hàng câu hỏi: Light Mode & 390x844 Dark Mode kiểm tra badge Đã có trong đề + WCAG AA >= 4.5 + cảnh báo chèn trùng
    const readBadgeContrast = async () => {
      return await page1.evaluate(
        ({dupId, uniqId}) => {
          const parseRgb = (cssColor) => {
            const m = String(cssColor || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (!m) return [0, 0, 0];
            return [Number(m[1]), Number(m[2]), Number(m[3])];
          };
          const relLum = ([r, g, b]) => {
            const c = [r, g, b].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
          };
          const dupBadge = document.querySelector(`[data-bank-id="${dupId}"] .qbank-badge-in-exam`);
          const uniqBadge = document.querySelector(`[data-bank-id="${uniqId}"] .qbank-badge-in-exam`);
          if (!dupBadge) return {found: false};
          const cs = getComputedStyle(dupBadge);
          const l1 = relLum(parseRgb(cs.color));
          const l2 = relLum(parseRgb(cs.backgroundColor));
          const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          return {
            found: true,
            text: dupBadge.textContent?.trim(),
            ordinal: dupBadge.getAttribute('data-in-exam-ordinal'),
            uniqHasBadge: Boolean(uniqBadge),
            color: cs.color,
            bg: cs.backgroundColor,
            contrast,
            theme: document.documentElement.dataset.theme || 'light',
            overflowX: document.documentElement.scrollWidth > window.innerWidth,
          };
        },
        {dupId: dupBankId, uniqId: uniqueBankId},
      );
    };

    await page1.locator('.menubar [data-menu="tools"]').click();
    await page1.locator('.document-menu [data-action="question-bank"]').click();
    await page1.locator('#qbank-list .qbank-card').first().waitFor({state: 'visible', timeout: 10000});

    const lightAudit = await readBadgeContrast();
    assert.equal(lightAudit.found, true, `Phải hiện badge trong Light Mode: ${JSON.stringify(lightAudit)}`);
    assert.equal(lightAudit.text, 'Đã có trong đề (Câu 1)');
    assert.equal(lightAudit.ordinal, '1');
    assert.equal(lightAudit.uniqHasBadge, false);
    assert.ok(lightAudit.contrast >= 4.5, `Contrast Light Mode phải >= 4.5:1, thấy ${lightAudit.contrast.toFixed(2)}`);

    await page1.locator('#dialog [data-action="close"]').first().click();
    await page1.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page1.locator('[data-theme-toggle]').click();
    await page1.locator('.menubar [data-menu="tools"]').click();
    await page1.locator('.document-menu [data-action="question-bank"]').click();
    await page1.locator('#qbank-list .qbank-card').first().waitFor({state: 'visible', timeout: 10000});
    await page1.setViewportSize({width: 390, height: 844});
    await page1.waitForTimeout(150);

    const darkAudit = await readBadgeContrast();
    assert.equal(darkAudit.theme, 'dark');
    assert.equal(darkAudit.overflowX, false, `Mobile Dark 390px không được tràn ngang: ${JSON.stringify(darkAudit)}`);
    assert.equal(darkAudit.found, true);
    assert.equal(darkAudit.text, 'Đã có trong đề (Câu 1)');
    assert.ok(darkAudit.contrast >= 4.5, `Contrast Dark Mode phải >= 4.5:1, thấy ${darkAudit.contrast.toFixed(2)}`);

    // Chèn câu đã có trong đề -> hiện thông báo cảnh báo trùng với Câu 1
    await page1.locator(`[data-bank-id="${dupBankId}"] [data-action="insert-from-bank"]`).click();
    await page1.waitForFunction(
      () => /trùng nội dung với Câu 1 · Ctrl\+Z để hoàn tác/.test(
        document.querySelector('#dialog [data-dialog-feedback]')?.textContent ||
          document.getElementById('toast')?.textContent ||
          '',
      ),
      null,
      {timeout: 5000},
    );

    // Chèn câu chưa có trong đề -> thông báo chuẩn và card lập tức cập nhật nhãn Đã có trong đề
    await page1.locator(`[data-bank-id="${uniqueBankId}"] [data-action="insert-from-bank"]`).click();
    await page1.waitForFunction(
      (uniqId) => Boolean(document.querySelector(`[data-bank-id="${uniqId}"] .qbank-badge-in-exam`)),
      uniqueBankId,
      {timeout: 5000},
    );
    const feedbackAfterUnique = await page1.evaluate(
      () =>
        document.querySelector('#dialog [data-dialog-feedback]')?.textContent ||
        document.getElementById('toast')?.textContent ||
        '',
    );
    assert.equal(feedbackAfterUnique, 'Đã chèn câu hỏi từ Ngân hàng vào đề (Ctrl+Z để hoàn tác).');
    assert.equal(
      await page1.locator(`[data-bank-id="${uniqueBankId}"] .qbank-badge-in-exam`).textContent(),
      'Đã có trong đề (Câu 3)',
    );

    assert.deepEqual(consoleErrors, [], `Không được có consoleErrors: ${JSON.stringify(consoleErrors)}`);
    assert.deepEqual(pageErrors, [], `Không được có pageErrors: ${JSON.stringify(pageErrors)}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
