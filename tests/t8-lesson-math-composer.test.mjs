import {openWorkspaceLibrary, openLibraryExam} from './open-workspace-library.mjs';
import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

import {
  canonicalVolumeKey,
  lessonSubjectMatches,
  pickGradeWithLessons,
} from '../assets/ui/lesson-picker.js';
import {diffContentHTML, mathParts, richTextHTML} from '../assets/ui/math-content.js';
import {computeThumbScale} from '../assets/ui/composer.js';
import {chromePath} from '../runtime.mjs';

const ROOT = process.cwd();
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');

test('t8 · lessonSubjectMatches và canonicalVolumeKey chuẩn hóa chính tả Việt và gộp Tập 1/Tập một, Tập 2/Tập hai', () => {
  assert.equal(lessonSubjectMatches('Hóa học', 'Hoá học'), true);
  assert.equal(lessonSubjectMatches('Hoá học', 'Hóa học'), true);
  assert.equal(lessonSubjectMatches('Vật lý', 'Vật lí'), true);
  assert.equal(lessonSubjectMatches('Vật lí', 'Vật lý'), true);
  assert.equal(lessonSubjectMatches('Địa lý', 'Địa lí'), true);
  assert.equal(lessonSubjectMatches('Địa lí', 'Địa lý'), true);
  assert.equal(lessonSubjectMatches('Lịch sử và Địa lý', 'Lịch sử và Địa lí'), true);
  assert.equal(lessonSubjectMatches('Tiếng Việt', 'Ngữ văn'), true);
  assert.equal(lessonSubjectMatches('Toán', 'Vật lý'), false);

  assert.equal(canonicalVolumeKey('Tập 1'), canonicalVolumeKey('Tập một'));
  assert.equal(canonicalVolumeKey('Tập 2'), canonicalVolumeKey('Tập hai'));
  assert.notEqual(canonicalVolumeKey('Tập 1'), canonicalVolumeKey('Tập 2'));
  assert.equal(canonicalVolumeKey('Chuyên đề học tập'), 'Chuyên đề học tập');

  const sampleCols = [
    {grade: '10', subject: 'Hoá học', volume: 'Tập 1'},
    {grade: '11', subject: 'Hoá học', volume: 'Tập một'},
    {grade: '12', subject: 'Hoá học', volume: 'Tập một'},
    {grade: '9', subject: 'Vật lí', volume: 'Tập 1'},
  ];
  assert.equal(pickGradeWithLessons(sampleCols, 'Hóa học', '9'), '10');
  assert.equal(pickGradeWithLessons(sampleCols, 'Hóa học', '11'), '11');
  assert.equal(pickGradeWithLessons(sampleCols, 'Vật lý', '7'), '9');
  assert.equal(pickGradeWithLessons(sampleCols, 'Vật lý', ''), '');
});

test('t8 · richTextHTML render inline backtick ngoài vùng toán thành <code class="inline-code"> đã escape', () => {
  const html = richTextHTML('Dùng thẻ `<header>` và `<script>alert(1)</script>` với `$C$2`, rồi tính $x^2 + 1$.');
  assert.ok(html.includes('<code class="inline-code">&lt;header&gt;</code>'), html);
  assert.ok(html.includes('<code class="inline-code">&lt;script&gt;alert(1)&lt;/script&gt;</code>'), html);
  assert.ok(html.includes('<code class="inline-code">$C$2</code>'), html);
  assert.ok(!html.includes('<script>alert(1)</script>'), html);
  assert.ok(html.includes('class="katex"'), html);

  // Backtick bên trong khối toán không bị biến thành thẻ <code>
  const mathWithBacktick = richTextHTML('Công thức $\\text{`a`}$ giữ nguyên trong KaTeX.');
  assert.ok(!mathWithBacktick.includes('<code class="inline-code">'), mathWithBacktick);
  assert.ok(mathWithBacktick.includes('class="katex"'), mathWithBacktick);

  // mathParts bảo toàn `$C$2` thành text thay vì cắt nhầm `$C$`
  const parts = mathParts('Ô `$C$2` và $8$.');
  assert.equal(parts.filter((p) => p.latex).length, 1);
  assert.equal(parts.find((p) => p.latex).latex, '8');

  // diffContentHTML hỗ trợ đủ A-F
  assert.equal(diffContentHTML('answer', 4), 'E');
  assert.equal(diffContentHTML('answer', 5), 'F');
});

test('t8 · computeThumbScale co công thức dài theo khung mẫu và CSS composer có độ rộng linh hoạt', () => {
  assert.equal(computeThumbScale(60, 20, 100, 38), 1);
  const wideScale = computeThumbScale(240, 24, 124, 38);
  assert.ok(wideScale > 0.45 && wideScale < 0.55, `wideScale=${wideScale}`);
  const tallScale = computeThumbScale(80, 60, 124, 38);
  assert.ok(tallScale > 0.55 && tallScale < 0.65, `tallScale=${tallScale}`);

  const css = fs.readFileSync(path.join(ROOT, 'assets/ui/composer.css'), 'utf8');
  assert.match(css, /\.catalog-thumb\s*\{[^}]*min-width:\s*78px;[^}]*max-width:\s*140px;[^}]*padding:\s*4px 8px/);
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
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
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
        if (!['transfer-encoding', 'content-length', 'content-encoding'].includes(k.toLowerCase())) headers[k] = v;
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

test('t8 · Chrome E2E: SGK Hóa/Lý/Địa, fallback lớp có bài, gộp Tập 1/Tập một, inline-code an toàn và công thức dài không cắt 2 đầu', async (t) => {
  if (!fs.existsSync(PYTHON_EXE)) {
    t.skip('Thiếu backend/.venv/Scripts/python.exe');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't8-e2e-'));
  const backendPort = await freePort();
  const {proc, base: backendBase} = await startBackend(backendPort, dataDir);
  const {srv, base} = await startFrontProxy(backendBase);
  let browser;
  let page;
  const pageErrors = [];
  const consoleErrors = [];
  const httpErrors = [];

  try {
    const makeExam = (subject, grade) => ({
      id: crypto.randomUUID(),
      title: `Đề ${subject} ${grade}`,
      subject,
      grade,
      minutes: 45,
      school: 'TRƯỜNG THPT',
      department: '',
      workflowStatus: 'draft',
      instructions: 'Chọn phương án đúng.',
      sample: false,
      revision: 1,
      updated: Date.now(),
      docs: [],
      data: [],
      matrix: [{topic: 'Tổng hợp', targets: [1, 0, 0, 0]}],
      matrixConfirmed: true,
      quote: {text: '', chosen: null, versions: []},
      appliedPrefs: [],
      chat: [],
      history: [],
      undo: [],
      redo: [],
      questions: [],
    });

    const exams = [
      makeExam('Hóa học', '9'),   // sai lớp (Hoá học chỉ có 10-12) + chính tả Hóa học
      makeExam('Vật lý', '10'),   // chính tả Vật lý
      makeExam('Địa lý', '9'),    // sai lớp (Địa lí chỉ có 10-12) + chính tả Địa lý
      makeExam('Toán', '9'),      // có cả Tập 1 (7) và Tập một (5)
      makeExam('Tin học', '10'),  // có inline backticks (<header>, $C$2, SQL...)
    ];

    const seedRes = await fetch(`${backendBase}/api/kv`, {
      method: 'PUT',
      headers: {Origin: backendBase, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: exams[0].id, exams, prefs: []}}),
    });
    assert.equal(seedRes.status, 200);

    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(base, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 15000});

    const openPickerForExam = async (exam) => {
      await openWorkspaceLibrary(page);
      await page.locator('.library-page').waitFor({state: 'visible', timeout: 10000});
      await openLibraryExam(page,exam.id);
      await page.waitForFunction(() => !document.getElementById('dialog')?.open);
      if (!(await page.locator('[data-action="lesson-sources"]:visible').count())) {
        await toggleWorkspaceAssistant(page);
      }
      await page.locator('[data-action="lesson-sources"]:visible').first().waitFor({state: 'visible', timeout: 10000});
      await page.locator('[data-action="lesson-sources"]:visible').first().click();
      await page.locator('#dialog[open] #lesson-picker').waitFor({state: 'visible', timeout: 10000});
    };

    // 1. Hóa học lớp 9 -> khớp Hoá học và fallback về lớp 10 có bài + gộp Tập 1/Tập một thành 1 nút
    await openPickerForExam(exams[0]);
    const chemState = await page.evaluate(() => ({
      subject: document.querySelector('#lesson-picker select[name="subject"]')?.value,
      grade: document.querySelector('#lesson-picker select[name="grade"]')?.value,
      rowCount: document.querySelectorAll('#lesson-picker .sgk-lesson-row').length,
      pills: [...document.querySelectorAll('#lesson-picker .sgk-vol-pill')].map((b) => ({
        vol: b.dataset.sgkVolume,
        text: b.textContent.trim(),
      })),
    }));
    assert.equal(chemState.subject, 'Hoá học');
    assert.equal(chemState.grade, '10');
    assert.ok(chemState.rowCount >= 5, `Hoá học 10 phải có >= 5 bài, nhận ${chemState.rowCount}`);
    const chemTap1Pills = chemState.pills.filter((p) => /tập\s*(1|một)/i.test(p.text));
    assert.equal(chemTap1Pills.length, 1, `Hoá học 10 phải gộp Tập 1/Tập một thành 1 nút: ${JSON.stringify(chemState.pills)}`);
    assert.ok(chemTap1Pills[0].text.includes('5'), `Nút Tập 1/Tập một Hoá học 10 phải gộp đủ 5 bài: ${chemTap1Pills[0].text}`);
    await page.locator('#dialog [data-action="close"]').first().click();

    // 2. Vật lý lớp 10 -> khớp Vật lí lớp 10 có bài
    await openPickerForExam(exams[1]);
    const physState = await page.evaluate(() => ({
      subject: document.querySelector('#lesson-picker select[name="subject"]')?.value,
      grade: document.querySelector('#lesson-picker select[name="grade"]')?.value,
      rowCount: document.querySelectorAll('#lesson-picker .sgk-lesson-row').length,
    }));
    assert.equal(physState.subject, 'Vật lí');
    assert.equal(physState.grade, '10');
    assert.ok(physState.rowCount >= 4);
    await page.locator('#dialog [data-action="close"]').first().click();

    // 3. Địa lý lớp 9 -> khớp Địa lí và fallback về lớp 10 có bài
    await openPickerForExam(exams[2]);
    const geoState = await page.evaluate(() => ({
      subject: document.querySelector('#lesson-picker select[name="subject"]')?.value,
      grade: document.querySelector('#lesson-picker select[name="grade"]')?.value,
      rowCount: document.querySelectorAll('#lesson-picker .sgk-lesson-row').length,
    }));
    assert.equal(geoState.subject, 'Địa lí');
    assert.equal(geoState.grade, '10');
    assert.ok(geoState.rowCount >= 2);
    await page.locator('#dialog [data-action="close"]').first().click();

    // 4. Toán 9 -> Tập 1/Tập một chung 1 nút (12 bài) và Tập 2/Tập hai chung 1 nút (9 bài)
    await openPickerForExam(exams[3]);
    const mathPills = await page.evaluate(() =>
      [...document.querySelectorAll('#lesson-picker .sgk-vol-pill')].map((b) => ({
        vol: b.dataset.sgkVolume,
        text: b.textContent.trim(),
      })),
    );
    assert.equal(mathPills.length, 3, `Toán 9 phải có đúng 3 nút (Tất cả, Tập một/1, Tập hai/2): ${JSON.stringify(mathPills)}`);
    const tap1Btn = page.locator('#lesson-picker .sgk-vol-pill').nth(1);
    await tap1Btn.click();
    await page.waitForTimeout(100);
    const tap1Collections = await page.locator('#lesson-picker [data-lesson-collection]').count();
    const tap1Rows = await page.locator('#lesson-picker .sgk-lesson-row').count();
    assert.equal(tap1Collections, 3, 'Chọn nút Tập 1/Tập một Toán 9 phải hiện cả 3 bộ (Đại số, Hình học, KNTT)');
    assert.equal(tap1Rows, 12);

    // Đổi môn từ Toán (đang ở lớp 9) sang Địa lí ngay trong modal -> tự chọn lớp 10 có bài
    await page.locator('#lesson-picker select[name="subject"]').selectOption('Địa lí');
    await page.waitForTimeout(100);
    const switchedGeo = await page.evaluate(() => ({
      grade: document.querySelector('#lesson-picker select[name="grade"]')?.value,
      rows: document.querySelectorAll('#lesson-picker .sgk-lesson-row').length,
    }));
    assert.equal(switchedGeo.grade, '10');
    assert.ok(switchedGeo.rows >= 2);
    await page.locator('#dialog [data-action="close"]').first().click();

    // 5. Tin học -> Inline code render <code class="inline-code"> an toàn (không thực thi HTML, không vỡ $C$2)
    await openPickerForExam(exams[4]);
    await page.locator('#lesson-picker select[name="grade"]').selectOption('');
    await page.locator('#lesson-picker input[name="query"]').fill('HTML');
    await page.waitForTimeout(120);
    await page.locator('#lesson-picker .sgk-lesson-row').first().click();
    await page.waitForTimeout(120);
    const htmlCodeCheck = await page.evaluate(() => {
      const detail = document.querySelector('[data-sgk-detail]');
      const codes = [...(detail?.querySelectorAll('code.inline-code') || [])].map((el) => el.textContent);
      return {
        count: codes.length,
        hasHeaderTagText: codes.includes('<header>'),
        hasInjectedHeaderEl: Boolean(detail?.querySelector('header, form')),
        rawBackticksLeft: (detail?.innerText || '').includes('`'),
      };
    });
    assert.ok(htmlCodeCheck.count >= 3, `Phải render thẻ <code class="inline-code">: ${JSON.stringify(htmlCodeCheck)}`);
    assert.equal(htmlCodeCheck.hasHeaderTagText, true);
    assert.equal(htmlCodeCheck.hasInjectedHeaderEl, false, '<header>/<form> trong backtick phải được escape, không chèn DOM thật');
    assert.equal(htmlCodeCheck.rawBackticksLeft, false);

    // Kiểm thêm ca `$C$2` trong bảng tính
    await page.locator('#lesson-picker input[name="query"]').fill('COUNTIF');
    await page.waitForTimeout(120);
    await page.locator('#lesson-picker .sgk-lesson-row').first().click();
    await page.waitForTimeout(120);
    const cellRefCheck = await page.evaluate(() => {
      const detail = document.querySelector('[data-sgk-detail]');
      const codes = [...(detail?.querySelectorAll('code.inline-code') || [])].map((el) => el.textContent);
      return {codes, katexCount: detail?.querySelectorAll('.katex').length || 0};
    });
    assert.ok(cellRefCheck.codes.includes('$C$2'), `Phải giữ nguyên $C$2 trong inline code: ${JSON.stringify(cellRefCheck)}`);
    assert.ok(cellRefCheck.katexCount >= 1);
    await page.locator('#dialog [data-action="close"]').first().click();

    // 6. Composer: Công thức dài trong catalog không bị cắt hai đầu ở cả 1280x720 và 1440x900
    for (const viewport of [{width: 1280, height: 720}, {width: 1440, height: 900}]) {
      await page.setViewportSize(viewport);
      await page.locator('.menu-button[data-menu="insert"]').click();
      await page.locator('.studio-insert-menu [data-action="subject-library"]').click();
      await page.locator('.composer-shell').waitFor({state: 'visible', timeout: 10000});
      const checks = [
        {subject: 'math', q: 'Nghiệm phương trình bậc hai'},
        {subject: 'math', q: 'Heron'},
        {subject: 'math', q: 'Đạo hàm sin, cos'},
        {subject: 'math', q: 'Khoảng cách hai điểm Oxyz'},
        {subject: 'math', q: 'Ma trận 3'},
        {subject: 'chemistry', q: 'Enthalpy phản ứng'},
        {subject: 'physics', q: 'Phương trình sóng'},
      ];
      for (const {subject, q} of checks) {
        await page.locator('#catalog-subject').selectOption(subject);
        await page.locator('#catalog-grade').selectOption('');
        await page.locator('#catalog-type').selectOption('');
        await page.locator('#catalog-search').fill(q);
        await page.waitForTimeout(120);
        const measurements = await page.evaluate(() => {
          return [...document.querySelectorAll('#catalog-items .catalog-thumb')].map((thumb) => {
            const katex = thumb.querySelector('.katex');
            const tr = thumb.getBoundingClientRect();
            const kr = katex ? katex.getBoundingClientRect() : null;
            const cs = getComputedStyle(thumb);
            return {
              width: tr.width,
              minWidth: cs.minWidth,
              maxWidth: cs.maxWidth,
              katexTransform: katex ? getComputedStyle(katex).transform : null,
              clippedLeft: kr ? kr.left < tr.left - 0.5 : false,
              clippedRight: kr ? kr.right > tr.right + 0.5 : false,
              clippedTop: kr ? kr.top < tr.top - 0.5 : false,
              clippedBottom: kr ? kr.bottom > tr.bottom + 0.5 : false,
              tr: {left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom},
              kr: kr ? {left: kr.left, right: kr.right, top: kr.top, bottom: kr.bottom} : null,
            };
          });
        });
        assert.ok(measurements.length >= 1, `Không thấy mẫu cho "${q}"`);
        for (const m of measurements) {
          assert.ok(m.width >= 77 && m.width <= 141, `Độ rộng .catalog-thumb ngoài khoảng 78..140: ${JSON.stringify(m)}`);
          assert.equal(m.clippedLeft, false, `Công thức "${q}" bị cắt mép trái (${viewport.width}): ${JSON.stringify(m)}`);
          assert.equal(m.clippedRight, false, `Công thức "${q}" bị cắt mép phải (${viewport.width}): ${JSON.stringify(m)}`);
          assert.equal(m.clippedTop, false, `Công thức "${q}" bị cắt mép trên (${viewport.width}): ${JSON.stringify(m)}`);
          assert.equal(m.clippedBottom, false, `Công thức "${q}" bị cắt mép dưới (${viewport.width}): ${JSON.stringify(m)}`);
        }
      }
      await page.locator('.composer-close').click();
      await page.waitForFunction(() => !document.querySelector('.composer-shell'));
    }

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(httpErrors, []);

    // Kho SGK dùng consent của một lượt, kể cả ở chế độ FastAPI chạy cá nhân.
    await openPickerForExam(exams[3]);
    const picker = page.locator('#lesson-picker');
    await picker.locator('.sgk-lesson-row:visible').first().getByRole('checkbox').check();
    const request = page.waitForResponse(res => res.url().endsWith('/agent/auto-create'));
    await picker.locator('[data-sgk-quick-compose]').click();
    const result = await request;
    assert.equal(result.status(), 400);
    assert.equal((await result.json()).code, 'consent_required');
    const sent = result.request().postDataJSON();
    assert.equal(sent.consentGiven, false);
    assert.equal(sent.saveWorkspaceConsent, false);
    assert.equal(sent.sources.length, 1);
    await page.locator('[data-action="auto-create-consent-retry"]').waitFor();
    assert.deepEqual(pageErrors, []);
  } catch (err) {
    console.error('t8 Chrome failure context:', {
      pageErrors,
      consoleErrors,
      httpErrors,
      dialogOpen: await page?.evaluate(() => document.querySelector('#dialog')?.open).catch(() => null),
      dialogHtml: await page?.evaluate(() => document.querySelector('#dialog')?.innerHTML?.slice(0, 400)).catch(() => null),
      toast: await page?.evaluate(() => document.querySelector('#toast')?.textContent).catch(() => null),
    });
    throw err;
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => srv.close(resolve));
    proc.kill();
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
});
