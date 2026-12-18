import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {extractDiscoveryError} from '../assets/ui/notebook-search.js';
import {renderSourceRowHTML} from '../assets/ui/notebook-panel.js';
import {auditExportOutputByRole} from '../assets/ui/vip-tools.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('QA07 Unit 1: extractDiscoveryError ẩn khóa nội bộ và đọc đúng HTTPException.detail', () => {
  const noKey = extractDiscoveryError({
    detail: 'Chưa cấu hình LANGSEARCH_API_KEY trên máy backend.',
  });
  assert.doesNotMatch(noKey, /LANGSEARCH_API_KEY/);
  assert.match(noKey, /Chọn bài SGK|Thêm nguồn/);

  assert.equal(extractDiscoveryError({detail: '404 Not Found'}), '404 Not Found');
  assert.equal(
    extractDiscoveryError({detail: {message: 'Website chặn truy cập'}}),
    'Website chặn truy cập',
  );
  assert.equal(extractDiscoveryError({}, 'Fallback thông báo'), 'Fallback thông báo');
});

test('QA07 Unit 2: renderSourceRowHTML gắn biểu tượng loại nguồn SVG inline an toàn XSS', () => {
  const pdfDoc = {
    id: 'doc-pdf-1',
    name: 'Đề ôn tập Toán 11',
    sourceUrl: 'https://example.test/on-tap-toan-11.pdf',
    kind: 'text',
    version: 1,
    pages: [{number: 1, text: 'Nội dung trang 1'}],
  };
  const ytDoc = {
    id: 'doc-yt-1',
    name: 'Bài giảng YouTube',
    sourceUrl: 'https://youtu.be/abcdefghijk',
    sourceType: 'youtube',
    kind: 'text',
    version: 1,
    pages: [{number: 1, text: 'Phụ đề bài học'}],
  };
  const noteDoc = {
    id: 'doc-note-1',
    name: '<script>alert(1)</script>',
    notebookNote: true,
    kind: 'text',
    text: 'Ghi chú quan trọng',
    version: 1,
    pages: [{number: 1, text: 'Ghi chú quan trọng'}],
  };

  const selected = new Set([pdfDoc.id]);
  const pdfHtml = renderSourceRowHTML(pdfDoc, selected);
  assert.match(pdfHtml, /class="source-type-icon source-type-pdf"/);
  assert.match(pdfHtml, /data-source-type="pdf"/);

  const ytHtml = renderSourceRowHTML(ytDoc, selected);
  assert.match(ytHtml, /class="source-type-icon source-type-youtube"/);

  const noteHtml = renderSourceRowHTML(noteDoc, selected);
  assert.match(noteHtml, /class="source-type-icon source-type-note"/);
  assert.ok(!noteHtml.includes('<script>alert(1)</script>'));
});

test('QA07 Chrome + FastAPI: tìm nguồn LangSearch (cold-start + fixture nhập/PDF preview), /api/assistant/solution và xuất đề đầu đề chuẩn không rò đáp án', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-qa07-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-qa07-e2e';
    seedExam.title = 'Đề kiểm tra học kì I Toán 11 — Tổng hợp & Đọc nguồn';
    seedExam.grade = '11';
    seedExam.minutes = 90;
    seedExam.department = 'SỞ GD&ĐT TP.HCM';
    seedExam.school = 'TRƯỜNG THPT MẪU QA07';
    seedExam.questions = [
      {
        id: 'q-qa07-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số lượng giác',
        level: 0,
        points: 1,
        stem: 'Tìm tập xác định của hàm số $y = \\tan x$.',
        options: ['D = \\mathbb{R} \\setminus \\{\\frac{\\pi}{2} + k\\pi\\}', 'D = \\mathbb{R}', 'D = (0; +\\infty)', 'D = [-1; 1]'],
        answer: 0,
        answerKnown: true,
        explanation: 'SECRET_QA07_SOL Điều kiện $\\cos x \\neq 0$.',
        solutionSteps: ['SECRET_QA07_STEP1 Xét $\\cos x \\neq 0$.', 'SECRET_QA07_STEP2 Suy ra $x \\neq \\frac{\\pi}{2} + k\\pi$.'],
      },
    ];

    const kvPut = await fetch(`${base}/api/kv`, {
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
          teachingMatrices: [],
        },
      }),
    });
    assert.equal(kvPut.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const page = await context.newPage();

    const pageErrors = [];
    const runtimeConsoleErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('console', msg => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (/status of 503|Failed to load resource/i.test(text)) return;
      runtimeConsoleErrors.push(text);
    });

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});

    // 1. Cold-start thật /api/notebook/discover (không mock): hiện thông báo thân thiện, 0 jargon LANGSEARCH_API_KEY
    await openWorkspaceNotebook(page);
    await page.locator('#source-search-query').waitFor({state: 'visible'});
    await page.locator('#source-search-query').fill('SGK Toán 11');
    const [coldRes] = await Promise.all([
      page.waitForResponse(res => res.url().includes('/api/notebook/discover') && res.request().method() === 'POST'),
      page.locator('.notebook-search-input button[type="submit"]').click(),
    ]);
    assert.equal(coldRes.status(), 503);
    const coldMsgEl = page.locator('.notebook-search-preview p');
    await coldMsgEl.waitFor({state: 'visible'});
    const coldMsg = await coldMsgEl.innerText();
    assert.doesNotMatch(coldMsg, /LANGSEARCH_API_KEY/);
    assert.match(coldMsg, /Chọn bài SGK|Thêm nguồn/);

    // 2. Bật fixture có kiểm soát cho gọi mạng LangSearch & URL ngoài; persistence vẫn đi FastAPI /api/kv thật
    await page.route('**/api/notebook/discover', async route => {
      await route.fulfill({
        status: 200,
        json: {
          query: 'Toán 11',
          status: 'complete',
          summary: 'Tìm thấy 3 nguồn liên quan qua LangSearch.',
          results: [
            {title: 'Chuyên đề Lượng giác 11.pdf', url: 'https://example.test/luong-giac-11.pdf', snippet: 'Tài liệu PDF công thức lượng giác.'},
            {title: 'Bài giảng Hàm số lượng giác', url: 'https://example.test/bai-giang-11', snippet: 'Trang học liệu công khai.'},
            {title: 'Liên kết đã gỡ 404', url: 'https://example.test/missing-404', snippet: 'Link bị hỏng.'},
          ],
        },
      });
    });
    await page.route('**/api/notebook/source', async route => {
      const reqBody = route.request().postDataJSON();
      if (reqBody?.url?.includes('missing-404')) {
        await route.fulfill({status: 404, json: {detail: '404 Not Found'}});
        return;
      }
      const isPdf = reqBody?.url?.endsWith('.pdf');
      await route.fulfill({
        status: 200,
        json: {
          title: isPdf ? 'Chuyên đề Lượng giác 11.pdf' : 'Bài giảng Hàm số lượng giác',
          url: reqBody.url,
          resolvedUrl: reqBody.url,
          sourceType: isPdf ? 'web' : 'web',
          contentType: isPdf ? 'application/pdf' : 'text/html',
          fetchedAt: Date.now(),
          pages: [{number: 1, text: isPdf ? 'Công thức cộng lượng giác trang 1.' : 'Tập xác định hàm tan x.'}],
        },
      });
    });
    await page.route('https://example.test/luong-giac-11.pdf', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        body: '%PDF-1.4\n%%EOF\n',
      });
    });

    await page.locator('#source-search-query').fill('Toán 11 PDF');
    await page.locator('.notebook-search-input button[type="submit"]').click();
    await page.locator('[data-explore]').first().waitFor({state: 'visible'});
    await page.locator('[data-explore]').first().click();
    await page.locator('#notebook-explore').waitFor({state: 'visible'});

    // 3. Xem trước PDF trong modal Khám phá & quay lại
    await page.locator('#notebook-explore .notebook-result-text a', {hasText: 'Chuyên đề Lượng giác 11.pdf'}).click();
    await page.locator('.source-pdf-view .source-pdf-frame').waitFor({state: 'visible'});
    assert.equal(await page.locator('.source-pdf-view .source-pdf-frame').getAttribute('src'), 'https://example.test/luong-giac-11.pdf');
    await page.locator('[data-pdf-back]').click();
    await page.locator('#notebook-explore').waitFor({state: 'visible'});

    // 4. Chọn tất cả & nhập vào đề (lưu thật qua PUT /api/kv -> SQLite)
    await page.locator('[data-discovery-all]').check();
    await Promise.all([
      page.waitForResponse(res => res.url().includes('/api/kv') && res.request().method() === 'PUT' && res.status() === 200),
      page.locator('#notebook-explore button[type="submit"]').click(),
    ]);
    await page.locator('.notebook-explore-row.source-imported').first().waitFor({state: 'visible'});
    await page.locator('#dialog .modal-head button[data-action="close"], #dialog button.close').first().click().catch(async () => {
      await page.keyboard.press('Escape');
    });
    await page.locator('.source-import-errors summary').waitFor({state: 'visible'});
    await page.locator('.source-import-errors summary').click();
    const importErrText = await page.locator('.source-import-errors').innerText();
    assert.match(importErrText, /404/);

    // 5. Mở showSource từ nguồn đã nhập & kiểm tra nút Xem PDF gốc
    await page.locator('.notebook-source-row [data-source-type="pdf"]').waitFor({state: 'visible'});
    await page.locator('.notebook-source-open', {hasText: 'Chuyên đề Lượng giác 11.pdf'}).click();
    await page.locator('.source-reader').waitFor({state:'visible'});
    const originalToggle=page.locator('.source-reader-original-toggle summary');
    if(await originalToggle.count()) await originalToggle.click();
    await page.locator('.source-reader-original').waitFor({state:'visible'});
    assert.match(await page.locator('.source-reader-original').getAttribute('src'), /#page=1$/);
    assert.equal(await page.locator('#source-text-form').count(),0);
    await page.keyboard.press('Escape');

    // 6. Tải lại trang kiểm tra bền vững trên SQLite & Xóa lượt tìm kiếm giữ nguyên nguồn
    await page.reload({waitUntil: 'domcontentloaded'});
    await openWorkspaceNotebook(page);
    await page.locator('.notebook-source-row [data-source-type="pdf"]').waitFor({state: 'visible'});
    assert.ok(await page.locator('.notebook-source-row').count() >= 2);

    // 7. Kiểm responsive 768x720 & 390x844 Dark Mode không tràn ngang
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    for (const vp of [{width: 768, height: 720}, {width: 390, height: 844}]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `Viewport ${vp.width}x${vp.height} Dark Mode bị tràn ngang`);
    }

    // 8. Kiểm tra hợp đồng thật /api/assistant/solution & xuất đề đầu đề mới không rò đáp án HS
    const cfgRes = await fetch(`${base}/api/config`, {headers: {Origin: base}});
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    const solRes = await fetch(`${base}/api/assistant/solution`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json', 'X-PoC-Config': cfg.fingerprint},
      body: JSON.stringify({
        examId: seedExam.id,
        baseRevision: 2,
        questionId: 'q-qa07-1',
        questionVersion: 1,
        consent: false,
      }),
    });
    assert.ok([403, 409, 503].includes(solRes.status), `Expected clean 4xx/503, got ${solRes.status}`);

    const stuHtmlRes = await fetch(`${base}/api/save-export`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        type: 'exam',
        format: 'html',
        teacher: false,
        officialHeader: true,
        exam: seedExam,
      }),
    });
    assert.equal(stuHtmlRes.status, 200);
    const stuHtmlMeta = await stuHtmlRes.json();
    const stuHtmlText = await (await fetch(`${base}${stuHtmlMeta.url}`)).text();
    assert.match(stuHtmlText, /exam-header-official/);
    assert.ok(!stuHtmlText.includes('SECRET_QA07_SOL'));
    assert.ok(!stuHtmlText.includes('SECRET_QA07_STEP1'));
    const roleAudit = auditExportOutputByRole(stuHtmlText, seedExam, {role: 'student', kind: 'exam'});
    assert.equal(roleAudit.ok, true);

    const teaTexRes = await fetch(`${base}/api/export/latex`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({exam: seedExam, teacher: true, officialHeader: true}),
    });
    assert.equal(teaTexRes.status, 200);
    const teaTex = await teaTexRes.text();
    assert.match(teaTex, /\\begin\{minipage\}/);
    assert.equal((teaTex.match(/\\begin\{minipage\}/g)||[]).length, (teaTex.match(/\\end\{minipage\}/g)||[]).length);
    assert.match(teaTex.replaceAll('\\_', '_'), /SECRET_QA07_SOL/);

    const stuTexRes = await fetch(`${base}/api/export/latex`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({exam: seedExam, teacher: false, officialHeader: true}),
    });
    assert.equal(stuTexRes.status, 200);
    const stuTex = await stuTexRes.text();
    const stuTexUnescaped = stuTex.replaceAll('\\_', '_');
    assert.ok(!stuTexUnescaped.includes('SECRET_QA07_SOL'));
    assert.ok(!stuTexUnescaped.includes('SECRET_QA07_STEP1'));

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(runtimeConsoleErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
