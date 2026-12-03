import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

import {
  bootstrapWorkbench,
  buildFigurePresetSpec,
  handleWorkbenchAction,
  handleWorkbenchSubmit,
  mountAccountControl,
  resolveAssistantStatusSubtitle,
  setReadinessState,
} from '../workbench.js';
import {
  renderAutoCreateCardHTML,
  validateProposalTargetStillCurrent,
} from '../matrix-synthesis.js';
import {connectionSettings} from '../connections.js';
import {managedAiSettings} from '../server-ai.js';
import {handleHomeAction, handleHomeSubmit, renderHomeViewHTML} from '../home.js';
import {buildCommandList, runWorkshopSeedDemo} from '../assets/command-palette.js';
import {solveFigure} from '../geometry.js';
import {chromePath} from '../runtime.mjs';

const ROOT = process.cwd();
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function ensureMinimalDom() {
  if (globalThis.document) return () => {};
  const prevDoc = globalThis.document;
  const nodes = new Map();
  const body = {classList: {toggle() {}}};
  globalThis.document = {
    body,
    querySelector: (sel) => nodes.get(sel) || null,
    getElementById: () => null,
    _set: (sel, el) => nodes.set(sel, el),
  };
  return () => {
    globalThis.document = prevDoc;
  };
}

test('FINAL05 · /api/ai/readiness phát hiện cold-start không ảo giác & fallback an toàn khi thiếu endpoint', async () => {
  const restoreDom = ensureMinimalDom();
  const prevFetch = globalThis.fetch;
  try {
    const subEl = {textContent: 'Chỉnh đúng câu · đối chiếu nguồn'};
    globalThis.document._set('.assistant-head .assistant-title small', subEl);

    assert.equal(
      resolveAssistantStatusSubtitle({model: 'qwen3:4b', config: {}}, {aiMode: {ready: false}}),
      'Công cụ tại máy sẵn sàng · Chưa kết nối AI',
    );
    assert.equal(
      resolveAssistantStatusSubtitle({model: 'qwen3:4b', config: {}}, null),
      'AI cục bộ · qwen3:4b',
    );

    globalThis.fetch = async (url) => {
      if (String(url) === '/api/account') return {ok: true, json: async () => ({localPoC: true})};
      if (String(url) === '/api/status') return {ok: true, json: async () => ({localPoC: true, matrixPython: true, aiReadiness: true, model: 'qwen3:4b', config: {}})};
      if (String(url) === '/api/ai/readiness') return {ok: true, json: async () => ({aiMode: {ready: false}})};
      return {ok: false, status: 404, json: async () => ({})};
    };
    await bootstrapWorkbench();
    assert.equal(resolveAssistantStatusSubtitle({model: 'qwen3:4b'}), 'Công cụ tại máy sẵn sàng · Chưa kết nối AI');

    globalThis.fetch = async (url) => {
      if (String(url) === '/api/account') return {ok: true, json: async () => ({localPoC: true})};
      if (String(url) === '/api/status') return {ok: true, json: async () => ({localPoC: true, matrixPython: true, aiReadiness: true, model: 'qwen3:4b', config: {}})};
      if (String(url) === '/api/ai/readiness') throw new Error('404 Not Found');
      return {ok: false, status: 404, json: async () => ({})};
    };
    await bootstrapWorkbench();
    assert.equal(resolveAssistantStatusSubtitle({model: 'qwen3:4b'}), 'AI cục bộ · qwen3:4b');

    let readinessCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url) === '/api/account') return {ok: true, json: async () => ({localPoC: true})};
      if (String(url) === '/api/status') return {ok: true, json: async () => ({localPoC: true, matrixPython: true, model: 'qwen3:4b', config: {}})};
      if (String(url) === '/api/ai/readiness') { readinessCalls++; return {ok: false, status: 503, json: async () => ({})}; }
      if (String(url) === '/api/providers/health') {
        return {ok: true, json: async () => ({agy: {available: false}, ollama: {reachable: false}, gemini: {configured: false}, deepseek: {configured: false}})};
      }
      return {ok: false, status: 404, json: async () => ({})};
    };
    await bootstrapWorkbench();
    assert.equal(readinessCalls, 0);
    assert.equal(resolveAssistantStatusSubtitle({model: 'qwen3:4b'}), 'Công cụ tại máy sẵn sàng · Chưa kết nối AI');
  } finally {
    setReadinessState(null);
    globalThis.fetch = prevFetch;
    restoreDom();
  }
});

test('FINAL05 · Nút Thiết lập kết nối AI trong thẻ lỗi ma trận & 4 mẫu hình học ẩn tọa độ JSON', async () => {
  const errCard = renderAutoCreateCardHTML({
    status: 'error',
    running: false,
    complete: false,
    error: 'Chưa thiết lập kết nối AI cho máy này.',
    phases: {plan: 'error', swarm: 'pending', goal: 'pending', apply: 'pending'},
  });
  assert.ok(errCard.includes('data-action="connections"'));
  assert.ok(errCard.includes('Thiết lập kết nối AI'));

  const stale = validateProposalTargetStillCurrent({id: 'ex1', revision: 5}, {examId: 'ex1', baseRevision: 2});
  assert.equal(stale.ok, false);
  assert.equal(stale.message, 'Nội dung đề vừa được chỉnh sửa; bấm Tạo lại gợi ý để khớp bản mới nhất.');

  for (const presetId of ['right_triangle', 'triangle', 'circle_tangent', 'quadrilateral']) {
    const spec = buildFigurePresetSpec(presetId, 460);
    assert.equal(spec.width, 460);
    const solved = solveFigure(spec);
    assert.ok(Object.keys(solved.points).length >= 3);
  }

  let modalBody = '';
  const restoreDom = ensureMinimalDom();
  const prevFormData = globalThis.FormData;
  try {
    mountAccountControl({
      qget: () => ({id: 'q1', v: 1, figure: null}),
      getSelected: () => 'q1',
      modal: (_title, html) => {
        modalBody = html;
      },
    });
    const handled = await handleWorkbenchAction('edit-figure', {dataset: {id: 'q1'}});
    assert.equal(handled, true);
    assert.ok(modalBody.includes('class="figure-presets-bar"'));
    assert.equal((modalBody.match(/class="tiny-btn figure-preset-btn"/g) || []).length, 4);
    assert.ok(modalBody.includes('<details class="figure-advanced"><summary>Chỉnh thông số tọa độ nâng cao</summary>'));
    assert.ok(modalBody.includes('id="figure-spec"'));

    globalThis.FormData = class {
      constructor(form) { this._d = form._fields; }
      get(k) { return this._d[k] ?? ''; }
    };
    await assert.rejects(
      () => handleWorkbenchSubmit({id: 'figure-form', dataset: {id: 'q1', version: '1'}, _fields: {spec: '{invalid', width: '480'}}),
      (err) => !/JSON/i.test(err.message) && err.message.includes('Thông số tọa độ hình chưa hợp lệ'),
    );
  } finally {
    globalThis.FormData = prevFormData;
    restoreDom();
  }

  const wbSrc = readText('workbench.js');
  assert.match(wbSrc, /<details class="figure-advanced"><summary>Chỉnh thông số tọa độ nâng cao<\/summary>/);
  assert.ok(wbSrc.includes('Tam giác vuông') && wbSrc.includes('Tam giác thường'));
  assert.ok(wbSrc.includes('Đường tròn & tiếp tuyến') && wbSrc.includes('Hình chữ nhật / Hình thang'));
  assert.ok(!wbSrc.includes('theo mẫu JSON'));
});

test('FINAL05 · Sạch thuật ngữ Dev cho giáo viên, giữ nguyên chuỗi khóa test và không thêm !important', async () => {
  const matSrc = readText('matrix-synthesis.js');
  assert.ok(!matSrc.includes('Khởi động lại backend sau khi cập nhật'));
  assert.ok(!matSrc.includes('AI trả lời chưa đúng cấu trúc công cụ'));
  assert.ok(!matSrc.includes('Tải log'));
  assert.ok(!matSrc.includes('tải log'));
  assert.ok(matSrc.includes('Mở lại ứng dụng và thử lại'));
  assert.ok(matSrc.includes('tải biên bản chi tiết'));
  assert.ok(matSrc.includes('Tải biên bản chi tiết'));
  assert.ok(matSrc.includes('Trợ lý AI trả về định dạng câu hỏi chưa hoàn chỉnh'));

  const connHtml = connectionSettings({localPoC: true, fixedRouter: {}, gemini: {}, deepseek: {}, ollama: {}});
  assert.ok(!connHtml.includes('tiết kiệm token'));
  assert.ok(!connHtml.includes('Failover'));
  assert.ok(connHtml.includes('phản hồi nhanh, tiết kiệm hạn mức'));
  assert.ok(connHtml.includes('Tự động chuyển kênh dự phòng'));
  assert.ok(connHtml.includes('AGY CLI (Antigravity)'));
  assert.ok(connHtml.includes('Gemini Developer API'));
  assert.ok(connHtml.includes('Tầng 1') && connHtml.includes('Tầng 2'));

  const srvHtml = managedAiSettings({admin: false, managedAi: true, config: {}});
  assert.ok(srvHtml.includes('Không cần nhập khóa API'));
  assert.ok(srvHtml.includes('1. AGY') && srvHtml.includes('4. Ollama'));
  assert.ok(srvHtml.includes('Chế độ máy dùng chung'));

  const homeHtml = renderHomeViewHTML({exams: [], bank: [], teachingMatrices: []}, {});
  assert.ok(homeHtml.includes('Bộ đề mẫu các môn · Dùng thử ngay'));
  assert.ok(homeHtml.includes('id="btn-seed-workshop"'));
  assert.ok(homeHtml.includes('data-seed-workshop'));
  assert.ok(homeHtml.includes('data-action="home-seed-workshop"'));
  assert.ok(!homeHtml.includes('Bộ dữ liệu Workshop'));

  const cmds = buildCommandList({});
  const seedCmd = cmds.find((x) => x.id === 'sys-seed-workshop');
  assert.ok(seedCmd && !/Workshop/i.test(seedCmd.title));

  const restoreDom = ensureMinimalDom();
  const prevFetch = globalThis.fetch;
  const prevFormData = globalThis.FormData;
  const prevHtmlElement = globalThis.HTMLElement;
  const toasts = [];
  try {
    globalThis.HTMLElement = class {};
    globalThis.fetch = async () => ({ok: false, status: 500, json: async () => ({detail: 'Dịch vụ bận'})});
    await runWorkshopSeedDemo({toast: (m) => toasts.push(m)});
    assert.ok(!toasts[0].includes('500') && !/HTTP/i.test(toasts[0]));

    toasts.length = 0;
    await handleHomeAction('home-seed-workshop', null, {toast: (m) => toasts.push(m)});
    assert.ok(!toasts[0].includes('500') && !/HTTP/i.test(toasts[0]));

    globalThis.FormData = class {
      constructor(form) { this._d = form._fields; }
      get(k) { return this._d[k] ?? ''; }
    };
    await assert.rejects(
      () => handleHomeSubmit({id: 'new-campaign-form', _fields: {title: 'Chiến dịch A'}}, {}),
      (err) => !err.message.includes('500') && !/HTTP/i.test(err.message),
    );
    await assert.rejects(
      () => handleHomeSubmit({id: 'new-reminder-form', _fields: {title: 'Nhắc lịch A'}}, {}),
      (err) => !err.message.includes('500') && !/HTTP/i.test(err.message),
    );
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.FormData = prevFormData;
    globalThis.HTMLElement = prevHtmlElement;
    restoreDom();
  }

  const countImp = (css) => (css.match(/!\s*important\b/gi) || []).length;
  const tokensCss = readText('assets/tokens.css');
  const layoutCss = readText('assets/layout.css');
  const paperCss = readText('assets/paper.css');
  const homeSrc = readText('home.js');
  assert.equal(countImp(tokensCss) + countImp(layoutCss) + countImp(paperCss), 12);
  assert.equal(countImp(homeSrc), 0);
  assert.match(paperCss, /\.dual-solution-body\s*\{[^}]*overflow-x:\s*auto;[^}]*overflow-y:\s*hidden;/);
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
  throw new Error(`Timeout waiting for uvicorn: ${logs}`);
}

test('FINAL05 · Chrome E2E: Cold-start readiness=false, CTA lỗi kết nối AI & tương phản Sáng/Tối >= 4.5:1', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'final05-ui-'));
  const port = await freePort();
  let backend = null;
  let browser = null;
  let context = null;
  let page = null;
  try {
    backend = await startBackend(port, dataDir);
    const seedExam = {
      id: 'ex-coldstart-1',
      title: 'Đề minh họa Onboarding',
      subject: 'Toán',
      grade: '9',
      minutes: 60,
      revision: 1,
      aiConsent: true,
      questions: [],
      docs: [],
      chat: [],
      matrix: [],
      undo: [],
      redo: [],
    };
    await fetch(`${backend.base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: backend.base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });

    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    context = await browser.newContext({viewport: {width: 1280, height: 720}});
    page = await context.newPage();

    await page.route('**/api/status', async (route) => {
      try {
        const resp = await route.fetch();
        const json = await resp.json().catch(() => ({}));
        await route.fulfill({
          status: resp.status(),
          contentType: 'application/json',
          body: JSON.stringify({...json, aiReadiness: true}),
        });
      } catch {
        try { await route.abort(); } catch {}
      }
    });

    await page.route('**/api/ai/readiness', async (route) => {
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            offlineMode: {ready: true, status: 'always_ready'},
            aiMode: {ready: false, status: 'needs_setup'},
          }),
        });
      } catch {
        try { await route.abort(); } catch {}
      }
    });

    await page.goto(`${backend.base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper-scroll .paper').waitFor({state: 'visible', timeout: 15000});
    if (!(await page.locator('#chat-input').isVisible())) {
      await page.locator('header [data-action="toggle-ai"]').first().click();
    }
    await page.locator('.assistant-onboarding-card').waitFor({state: 'visible', timeout: 15000});

    const headSub = await page.locator('.assistant-head .assistant-title small, .assistant-status-bar small').first().innerText();
    assert.equal(headSub.trim(), 'Công cụ tại máy sẵn sàng · Chưa kết nối AI');

    const cardText = await page.locator('.assistant-onboarding-card').innerText();
    assert.ok(cardText.includes('không cần khóa AI'));
    await page.locator('.assistant-onboarding-card [data-action="connections"]').waitFor({state: 'visible'});
    await page.locator('.assistant-onboarding-card [data-action="local-matrix"]').waitFor({state: 'visible'});

    const checkContrastAndOverflow = async (themeLabel, selectors) => {
      const report = await page.evaluate((sels) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const paint = (color) => {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
        };
        const lum = () => {
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          const lin = [r, g, b].map((c) => {
            const v = c / 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
          return lin[0] * 0.2126 + lin[1] * 0.7152 + lin[2] * 0.0722;
        };
        const contrastOf = (el) => {
          const parents = [];
          for (let cur = el; cur; cur = cur.parentElement) parents.unshift(cur);
          paint('white');
          for (const p of parents) paint(getComputedStyle(p).backgroundColor);
          const bg = lum();
          paint(getComputedStyle(el).color);
          const fg = lum();
          return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
        };
        const ratios = {};
        for (const sel of sels) {
          const el = document.querySelector(sel);
          ratios[sel] = el ? contrastOf(el) : 0;
        }
        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
        return {ratios, overflow};
      }, selectors);
      for (const [sel, ratio] of Object.entries(report.ratios)) {
        assert.ok(ratio >= 4.5, `${themeLabel} (${sel}) contrast quá thấp: ${ratio.toFixed(2)}`);
      }
      assert.equal(report.overflow, false, `${themeLabel} bị tràn ngang viewport 1280x720`);
    };

    const onboardingTargets = [
      '.assistant-readiness-subtitle',
      '.assistant-onboarding-badge',
      '.assistant-onboarding-desc',
      '.assistant-onboarding-actions button.primary',
      '.assistant-onboarding-actions [data-action="local-matrix"]',
    ];
    await checkContrastAndOverflow('Light-Workspace', onboardingTargets);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await checkContrastAndOverflow('Dark-Workspace', onboardingTargets);
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    await page.route('**/api/assistant/**', async (route) => {
      try {
        await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({error: 'Chưa cấu hình AI'})});
      } catch {
        try { await route.abort(); } catch {}
      }
    });
    await page.locator('#chat-input').fill('Giải thích cách giải phương trình bậc hai có chứa tham số m?');
    await page.locator('#chat-form button[type="submit"]').click();
    const errConnectBtn = page.locator('.assistant-message.is-error [data-action="connections"]').first();
    await errConnectBtn.waitFor({state: 'visible', timeout: 10000});
    await errConnectBtn.click();
    await page.locator('#dialog .server-ai-panel, #dialog #connections-form').first().waitFor({state: 'visible', timeout: 10000});
    const advBtn = page.locator('#dialog [data-server-ai-advanced]');
    if (await advBtn.isVisible()) {
      await advBtn.click();
      await page.locator('#dialog #connections-form').waitFor({state: 'visible', timeout: 10000});
    }

    await page.goto(`${backend.base}/?view=home`, {waitUntil: 'domcontentloaded'});
    await page.locator('#btn-seed-workshop').waitFor({state: 'visible', timeout: 10000});
    const workshopTitle = await page.locator('.home-workshop-card h2').innerText();
    assert.equal(workshopTitle.trim(), 'Bộ đề mẫu các môn · Dùng thử ngay');
  } finally {
    await page?.unrouteAll({behavior: 'ignoreErrors'}).catch(() => {});
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    backend?.proc.kill();
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
});
