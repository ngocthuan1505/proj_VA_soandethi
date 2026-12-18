import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import {revealExportControl} from './export-controls.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank, exportHTML} from '../assets/ui/core.js';
import {pdfSourceUrl} from '../assets/ui/source-pdf-preview.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Wave 7 Unit: exportHTML gắn katex.min.css, render \\lim\\limits ở stem/instructions, tránh lặp a) a) và pdfSourceUrl lọc textbook an toàn', () => {
  assert.equal(pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/textbooks/toan-10/bai-1.pdf'}), '/assets/textbooks/toan-10/bai-1.pdf');
  assert.equal(pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/textbooks/../secrets.pdf'}), '');
  assert.equal(pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/textbooks/%2e%2e/secrets.pdf'}), '');
  assert.equal(pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/textbooks/toan:stream.pdf'}), '');
  assert.equal(pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/other/file.pdf'}), '');

  const ex = blank('Toán');
  ex.instructions = String.raw`Tính $\lim_{x\to 1} f(x)$ rồi chọn đáp án đúng.`;
  ex.questions = [
    {
      id: 'q-lim-unit',
      v: 1,
      type: 'mcq',
      topic: 'Giới hạn',
      level: 0,
      points: 5,
      stem: String.raw`Tìm $\lim_{x\to 1} \frac{x^2-1}{x-1}$.`,
      options: ['2', '1', '0', '3'],
      answer: 0,
      answerKnown: true,
    },
    {
      id: 'q-tf-unit',
      v: 1,
      type: 'truefalse',
      topic: 'Giới hạn',
      level: 1,
      points: 5,
      stem: 'Xét tính đúng sai của các mệnh đề sau:',
      options: [
        'a) Hàm số liên tục tại $x=1$.',
        'Hàm số không có giới hạn tại $x=0$.',
        'c) Đồ thị nhận $y=2$ làm tiệm cận ngang.',
        'Đồ thị đi qua gốc tọa độ.',
      ],
      truthValues: [true, false, true, false],
      answerKnown: true,
    },
  ];

  const html = exportHTML(ex, false);
  assert.match(html, /assets\/katex\/katex\.min\.css/);
  const limitMatches = html.match(/\\lim\\limits_\{x\\to 1\}/g) || [];
  assert.ok(limitMatches.length >= 2, `Cả instructions và stem phải chuẩn hóa thành \\lim\\limits, nhận: ${limitMatches.length}`);
  assert.doesNotMatch(html, /a\)\s*a\)/i);
  assert.doesNotMatch(html, /A\.\s*a\)/);
  assert.match(html, /b\)\s*Hàm số không có giới hạn/);
});

test('Wave 7 Chrome + FastAPI E2E: commitSelection giữ DOM .paper, exportHTML \\lim\\limits & a), Ctrl+A đổi cỡ chữ giữ nguyên check & flush bẩn', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-wave7-ui-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-w7-ui';
    seedExam.title = 'Đề kiểm thử Wave 7 UI';
    seedExam.grade = '11';
    seedExam.minutes = 45;
    seedExam.instructions = String.raw`Tính $\lim_{x\to 1} f(x)$ và kiểm tra từng mệnh đề.`;
    seedExam.docs = [
      {
        id: 'doc-w7-1',
        name: 'SGK Toán 11 · Giới hạn.pdf',
        kind: 'pdf',
        sourceType: 'textbook',
        sourceUrl: '/assets/textbooks/toan-11-gioi-han.pdf',
        version: 1,
        pages: [{number: 1, text: 'Định nghĩa giới hạn hàm số tại một điểm.'}],
        text: 'Định nghĩa giới hạn hàm số tại một điểm.',
      },
      {
        id: 'doc-w7-2',
        name: 'Ghi chú ôn tập chương 5',
        kind: 'text',
        notebookNote: true,
        version: 1,
        pages: [{number: 1, text: 'Lưu ý khử dạng vô định 0/0 bằng phân tích nhân tử.'}],
        text: 'Lưu ý khử dạng vô định 0/0 bằng phân tích nhân tử.',
      },
    ];
    seedExam.assistantSources = [];

    const q1Check = {version: 1, status: 'consistent', problems: [], evidence: 'Khớp công thức giới hạn tại máy'};
    const q1 = {
      id: 'q-w7-1',
      v: 1,
      type: 'mcq',
      topic: 'Giới hạn hàm số',
      level: 0,
      points: 5,
      stem: String.raw`Tính giới hạn $\lim_{x\to 1} \frac{x^2-1}{x-1}$.`,
      options: ['2', '1', '0', 'Không tồn tại'],
      answer: 0,
      answerKnown: true,
      explanation: String.raw`Phân tích $\frac{x^2-1}{x-1}=x+1$ nên giới hạn bằng $2$.`,
      source: {docId: 'doc-w7-1', page: 1, version: 1},
      check: q1Check,
    };
    approveQuestion(q1, 1700000000000);
    const q1Approval = structuredClone(q1.approval);

    const q2Check = {version: 1, status: 'consistent', problems: [], evidence: 'Đủ 4 mệnh đề đúng-sai'};
    const q2 = {
      id: 'q-w7-2',
      v: 1,
      type: 'truefalse',
      topic: 'Hàm số liên tục',
      level: 1,
      points: 5,
      stem: 'Xét tính đúng sai của các khẳng định sau:',
      options: [
        'a) Mệnh đề đã có tiền tố sẵn.',
        'Mệnh đề chưa có tiền tố thứ hai.',
        'c) Mệnh đề đã có tiền tố thứ ba.',
        'Mệnh đề chưa có tiền tố thứ tư.',
      ],
      truthValues: [true, false, true, false],
      answerKnown: true,
      source: {docId: 'doc-w7-1', page: 1, version: 1},
      check: q2Check,
    };
    seedExam.matrix = [
      {topic: 'Giới hạn hàm số', type: 'mcq', pointsQ4: 20, targets: [1, 0, 0, 0]},
      {topic: 'Hàm số liên tục', type: 'truefalse', pointsQ4: 20, targets: [0, 1, 0, 0]},
    ];
    seedExam.questions = [q1, q2];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {version: 1, current: seedExam.id, exams: [seedExam], trash: [], prefs: []},
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('#q-q-w7-1 .stem-editor .tiptap').waitFor({state: 'visible', timeout: 10000});

    // (a) Mở trợ lý + tab Nguồn, lưu tham chiếu DOM của .paper và từng .question rồi bấm tích chọn nguồn
    await toggleWorkspaceAssistant(page);
    assert.equal(await page.locator('aside.assistant [data-notebook-chat-count]').count(), 0);
    await openWorkspaceNotebook(page);
    await page.locator('[data-note-source="doc-w7-1"]').waitFor({state: 'visible'});

    await page.evaluate(() => {
      window.__w7PaperRef = document.querySelector('.paper');
      window.__w7Q1Ref = document.getElementById('q-q-w7-1');
      window.__w7Q2Ref = document.getElementById('q-q-w7-2');
    });

    await page.locator('[data-note-source="doc-w7-1"]').check();
    await page.waitForFunction(() => document.querySelector('[data-notebook-count]')?.dataset.used === '1');

    const afterSinglePick = await page.evaluate(() => ({
      samePaper: document.querySelector('.paper') === window.__w7PaperRef,
      sameQ1: document.getElementById('q-q-w7-1') === window.__w7Q1Ref,
      sameQ2: document.getElementById('q-q-w7-2') === window.__w7Q2Ref,
      chatCount: document.querySelector('[data-notebook-count]')?.dataset.used,
      chatLabel: document.querySelector('[data-notebook-count]')?.textContent || '',
      disclosureOpen: Boolean(document.querySelector('details.assistant-source-disclosure')?.open),
      disclosureSummary: document.querySelector('details.assistant-source-disclosure .assistant-source-summary')?.textContent || '',
      disclosureHeading: document.querySelector('details.assistant-source-disclosure .assistant-sources b')?.textContent || '',
      disclosureChips: document.querySelectorAll('details.assistant-source-disclosure .source-chip').length,
      notebookUsed: document.querySelector('[data-notebook-count]')?.dataset.used,
    }));
    assert.equal(afterSinglePick.samePaper, true, 'commitSelection không được dựng lại DOM .paper');
    assert.equal(afterSinglePick.sameQ1, true, 'commitSelection phải giữ nguyên reference #q-q-w7-1');
    assert.equal(afterSinglePick.sameQ2, true, 'commitSelection phải giữ nguyên reference #q-q-w7-2');
    assert.equal(afterSinglePick.chatCount, '1');
    assert.match(afterSinglePick.chatLabel, /Đang dùng 1\/2 nguồn/);
    assert.equal(afterSinglePick.disclosureOpen, false);
    assert.equal(afterSinglePick.disclosureSummary, '');
    assert.equal(afterSinglePick.disclosureHeading, '');
    assert.equal(afterSinglePick.disclosureChips, 0);
    assert.equal(afterSinglePick.notebookUsed, '1');

    await page.waitForFunction(async () => {
      const res = await fetch('/api/kv?key=state');
      const data = await res.json();
      const ex = data.value?.exams?.find(x => x.id === 'exam-w7-ui');
      return Array.isArray(ex?.assistantSources) && ex.assistantSources.length === 1 && ex.assistantSources[0] === 'doc-w7-1';
    });

    await page.locator('[data-note-all]').check();
    await page.waitForFunction(() => document.querySelector('[data-notebook-count]')?.dataset.used === '2');
    assert.equal(await page.evaluate(() => document.querySelector('.paper') === window.__w7PaperRef && document.getElementById('q-q-w7-1') === window.__w7Q1Ref), true);
    assert.equal(await page.locator('details.assistant-source-disclosure').count(), 0);

    await page.locator('[data-note-all]').uncheck();
    await page.waitForFunction(() => document.querySelector('[data-notebook-count]')?.dataset.used === '0');
    assert.equal(await page.evaluate(() => document.querySelector('.paper') === window.__w7PaperRef && document.getElementById('q-q-w7-1') === window.__w7Q1Ref), true);
    assert.equal(await page.locator('details.assistant-source-disclosure').count(), 0);

    // Đóng trợ lý để tránh che vùng câu hỏi/công cụ nếu cần
    if (!await page.locator('.workspace.chat-hidden').count()) await toggleWorkspaceAssistant(page);

    // (b) Kiểm tra Đúng/Sai trên .paper không lặp a) a) và xuất HTML thật qua modal
    const tfOptionInfo = await page.evaluate(() => {
      const q2El = document.getElementById('q-q-w7-2');
      const spans = [...q2El.querySelectorAll('.options .statement-index')].map(el => el.textContent);
      const optionTexts = [...q2El.querySelectorAll('.options [data-rich-field="option"], .options input[data-q-field="option"]')].map(el => (el.value ?? el.textContent ?? '').trim());
      const firstOptContainerText = q2El.querySelector('.options .option')?.innerText || '';
      return {spans, optionTexts, firstOptContainerText};
    });
    assert.deepEqual(tfOptionInfo.spans, ['b)', 'd)']);
    assert.equal(tfOptionInfo.optionTexts[0], 'a) Mệnh đề đã có tiền tố sẵn.');
    assert.doesNotMatch(tfOptionInfo.firstOptContainerText, /a\.\s*a\)|a\)\s*a\)/i);

    const exportedHtml = await page.evaluate(async () => {
      const {exportHTML} = await import('/assets/ui/core.js');
      const kv = await (await fetch('/api/kv?key=state')).json();
      const currentExam = kv.value.exams.find(x => x.id === 'exam-w7-ui');
      return exportHTML(currentExam, false);
    });
    assert.match(exportedHtml, /assets\/katex\/katex\.min\.css/);
    const limMatches = exportedHtml.match(/\\lim\\limits_\{x\\to 1\}/g) || [];
    assert.ok(limMatches.length >= 2, `HTML xuất phải chứa \\lim\\limits ở cả stem và instructions, nhận ${limMatches.length}`);
    assert.doesNotMatch(exportedHtml, /a\)\s*a\)|A\.\s*a\)/i);

    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await revealExportControl(page, '#dialog [data-action="export-file"][data-format="html"][data-teacher="false"]');
    await page.locator('#dialog [data-action="export-file"][data-format="html"][data-teacher="false"]').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="export-file"][data-format="html"][data-teacher="false"]').click();
    const confirmDraftBtn = page.locator('#dialog [data-action="export-file"][data-confirmed="true"]');
    const savedLink = page.locator('#dialog .saved-export-link');
    await page.waitForFunction(
      () => Boolean(
        document.querySelector('#dialog [data-action="export-file"][data-confirmed="true"]')
        || document.querySelector('#dialog .saved-export-link')
      ),
      {timeout: 25000},
    );
    if (await confirmDraftBtn.count()) {
      await confirmDraftBtn.click();
    }
    await savedLink.waitFor({state: 'visible', timeout: 15000});
    const savedHref = await page.locator('#dialog .saved-export-link').getAttribute('href');
    const savedHtmlRes = await fetch(new URL(savedHref, base));
    assert.equal(savedHtmlRes.status, 200);
    const savedHtml = await savedHtmlRes.text();
    assert.doesNotMatch(savedHtml, /a\)\s*a\)/i);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // (c) Ctrl+A -> đổi cỡ chữ (formatWholeDocument) KHÔNG gọi lại check() xóa/đổi trạng thái kiểm câu khi văn bản giữ nguyên
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('#q-q-w7-1 .q-status').waitFor({state: 'visible'});
    await page.locator('#q-q-w7-1 .stem-editor .tiptap').click();
    await page.keyboard.press('Control+a');
    await page.locator('.paper.document-selection').waitFor({state: 'attached'});

    const sizeInput = page.locator('.editor-toolbar #doc-fontsize:visible').first();
    if (await sizeInput.count()) {
      await sizeInput.fill('16');
      await sizeInput.dispatchEvent('change');
    } else {
      await page.locator('.editor-toolbar [data-action="font-larger"]:visible').first().click();
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.paper.document-selection'));
    await page.waitForFunction(() => document.querySelector('header.top .saved')?.dataset.saveState === 'saved');

    const afterFontKv = await (await fetch(`${base}/api/kv?key=state`)).json();
    const afterFontExam = afterFontKv.value.exams.find(x => x.id === seedExam.id);
    const savedQ1 = afterFontExam.questions.find(q => q.id === 'q-w7-1');
    const savedQ2 = afterFontExam.questions.find(q => q.id === 'q-w7-2');
    assert.equal(savedQ1.v, 1, 'Đổi cỡ chữ toàn đề không được tăng version câu khi văn bản giữ nguyên');
    assert.equal(savedQ2.v, 1, 'Đổi cỡ chữ toàn đề không được tăng version câu 2');
    assert.deepEqual(savedQ1.check, q1Check, 'Đổi cỡ chữ toàn đề không được xóa/ghi đè check câu 1');
    assert.deepEqual(savedQ1.approval, q1Approval, 'Đổi cỡ chữ toàn đề không được xóa duyệt thủ công câu 1');
    assert.deepEqual(savedQ2.check, q2Check, 'Đổi cỡ chữ toàn đề không được xóa/ghi đè check câu 2');
    assert.ok(afterFontExam.documentTypography?.fontSize, 'Phải lưu documentTypography.fontSize sau formatWholeDocument');

    // (d) Kiểm tra handleMVPAction vẫn flushEditor ngay khi có chỉnh sửa đang chờ (chưa hết debounce 550ms)
    const stemEd = page.locator('#q-q-w7-1 .stem-editor .tiptap');
    await stemEd.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' (da-flush-w7)');
    await toggleWorkspaceAssistant(page);
    await page.waitForFunction(async () => {
      const res = await fetch('/api/kv?key=state');
      const data = await res.json();
      const ex = data.value?.exams?.find(x => x.id === 'exam-w7-ui');
      const stem = ex?.questions?.find(q => q.id === 'q-w7-1')?.stem || '';
      return stem.includes('(da-flush-w7)');
    });

    assert.deepEqual(consoleErrors, [], `Không được có console.error: ${JSON.stringify(consoleErrors)}`);
    assert.deepEqual(pageErrors, [], `Không được có pageerror: ${JSON.stringify(pageErrors)}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
