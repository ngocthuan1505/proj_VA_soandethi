import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank} from '../assets/ui/core.js';
import {documentPlain} from '../assets/ui/rich-document.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 12 Chrome + FastAPI: Ctrl+A formatWholeDocument giữ bảng 2x3/In đậm/16pt/giãn dòng 2/KaTeX sau reload, xuất Word 200 sạch 409, Ngân hàng câu hỏi giữ bảng & Ctrl+K mobile 390px không cắt placeholder', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r12-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r12-1';
    seedExam.title = 'Đề kiểm thử Vòng 12';
    seedExam.grade = '12';
    seedExam.minutes = 45;

    const q1RichDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{type: 'text', text: 'Cho hàm số $f(x) = x^2 - 4x + 3$ và trung bình cộng $\\frac{a+b}{2}$.'}],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'x'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '1'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '3'}]}]},
              ],
            },
            {
              type: 'tableRow',
              content: [
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'f(x)'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '0'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '0'}]}]},
              ],
            },
          ],
        },
      ],
    };

    const q1 = {
      id: 'r12-q1',
      v: 1,
      type: 'mcq',
      stem: documentPlain(q1RichDoc),
      richDoc: q1RichDoc,
      options: ['PA A R12', 'PA B R12', 'PA C R12', 'PA D R12'],
      answer: 1,
      answerKnown: true,
      explanation: 'Giải thích bí mật R12: dùng $f(1)=0$.',
      topic: 'Hàm số',
      level: 0,
      points: 10,
      check: {version: 1, status: 'consistent', problems: []},
    };
    approveQuestion(q1);
    seedExam.questions = [q1];

    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.equal(kvRes.status, 200);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const page = await browser.newPage({viewport: {width: 1280, height: 800}});
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('#q-r12-q1 .stem-editor .tiptap').waitFor({state: 'visible'});

    const clickToolbarTool = async (selector, label) => {
      const direct = page.locator(`.editor-toolbar ${selector}:visible`).first();
      if (await direct.count()) {
        await direct.click();
        return;
      }
      await page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first().click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: label}).first().click();
    };

    // 1. Ctrl+A toàn đề -> In đậm + 16pt + Giãn dòng Kép (2) -> lưu -> reload()
    const tiptap1 = page.locator('#q-r12-q1 .stem-editor .tiptap');
    await tiptap1.click();
    await page.keyboard.press('Control+a');
    assert.equal(await page.locator('.paper.document-selection').count(), 1);

    await clickToolbarTool('[data-command="bold"]', 'In đậm');

    const sizeInput = page.locator('.editor-toolbar #doc-fontsize:visible').first();
    if (await sizeInput.count()) {
      await sizeInput.fill('16');
      await sizeInput.dispatchEvent('change');
    } else {
      await page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first().click();
      const popSize = page.locator('.priority-more-popover input[type="number"][aria-label="Cỡ chữ"]');
      await popSize.fill('16');
      await popSize.dispatchEvent('change');
      await page.keyboard.press('Escape');
    }

    await clickToolbarTool('[data-editor-spacing]', 'Giãn dòng');
    await page.locator('.editor-spacing-menu button').filter({hasText: 'Kép'}).click();

    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#q-r12-q1 .stem-editor .tiptap').waitFor({state: 'visible'});

    const afterReload = await page.evaluate(() => {
      const root = document.querySelector('#q-r12-q1 .stem-editor .tiptap');
      const table = root?.querySelector('table');
      const p = root?.querySelector('p');
      return {
        strongCount: root?.querySelectorAll('strong').length || 0,
        size16Count: root?.querySelectorAll('span[style*="16pt"]').length || 0,
        lineHeight: p?.style?.lineHeight || '',
        katexCount: root?.querySelectorAll('.math-atom .katex').length || 0,
        tableRows: table?.querySelectorAll('tr').length || 0,
        tableCells: table?.querySelectorAll('td, th').length || 0,
      };
    });
    assert.ok(afterReload.strongCount >= 1, `Phải giữ In đậm sau reload: ${JSON.stringify(afterReload)}`);
    assert.ok(afterReload.size16Count >= 1, `Phải giữ cỡ chữ 16pt sau reload: ${JSON.stringify(afterReload)}`);
    assert.equal(String(afterReload.lineHeight), '2', `Phải giữ line-height 2 sau reload: ${JSON.stringify(afterReload)}`);
    assert.ok(afterReload.katexCount >= 2, `Phải giữ công thức KaTeX sau reload: ${JSON.stringify(afterReload)}`);
    assert.equal(afterReload.tableRows, 2, `Phải giữ bảng 2 hàng sau reload: ${JSON.stringify(afterReload)}`);
    assert.equal(afterReload.tableCells, 6, `Phải giữ đủ 6 ô bảng 2x3 sau reload: ${JSON.stringify(afterReload)}`);

    // Kiểm tra xuất Word Học sinh & Giáo viên qua /api/save-export: HTTP 200, 0 lỗi 409, bảng 2x3 + <m:oMath>, HS không lộ đáp án
    for (const isTeacher of [false, true]) {
      await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
      await page.locator(`#dialog [data-action="export-file"][data-format="docx"][data-teacher="${isTeacher}"]`).waitFor({state: 'visible'});
      const [exportRes] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/api/save-export') && res.request().method() === 'POST').catch(async error => {
          error.message += '\nHộp thoại khi xuất: ' + await page.locator('#dialog').innerText();
          throw error;
        }),
        page.locator(`#dialog [data-action="export-file"][data-format="docx"][data-teacher="${isTeacher}"]`).click(),
      ]);
      const exportBody = exportRes.status() === 200 ? '' : await exportRes.text();
      assert.equal(exportRes.status(), 200, `Xuất Word (teacher=${isTeacher}) phải đạt HTTP 200, nhận ${exportRes.status()}: ${exportBody}`);
      await page.locator('#dialog a.saved-export-link').waitFor({state: 'visible'});
      const href = await page.locator('#dialog a.saved-export-link').getAttribute('href');
      const docxBuf = Buffer.from(await (await page.request.get(new URL(href, base).href)).body());
      const zip = await JSZip.loadAsync(docxBuf);
      const docXml = await zip.file('word/document.xml').async('string');
      assert.ok(docXml.includes('<w:tbl>'), `Word (teacher=${isTeacher}) phải chứa bảng <w:tbl>`);
      assert.ok(docXml.includes('<m:oMath>'), `Word (teacher=${isTeacher}) phải chứa công thức <m:oMath>`);
      assert.ok(docXml.includes('f(x)') || docXml.includes('>A1<') || docXml.includes('>3<'), 'Word phải giữ dữ liệu bảng');
      if (!isTeacher) {
        assert.equal(docXml.includes('Giải thích bí mật R12'), false, 'Bản Học sinh không được lộ lời giải');
      } else {
        assert.ok(docXml.includes('Giải thích bí mật R12'), 'Bản Giáo viên phải có lời giải');
      }
      await page.locator('#dialog [data-action="close"]').click();
      await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    }

    // Lưu Q1 vào Ngân hàng câu hỏi (save-to-bank) -> tạo đề mới -> chèn lại (insert-from-bank) giữ bảng 2x3 & KaTeX
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('#q-r12-q1 [data-action="save-to-bank"]').waitFor({state: 'visible'});
    const [bankSaveRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/question-bank') && res.request().method() === 'POST'),
      page.locator('#q-r12-q1 [data-action="save-to-bank"]').click(),
    ]);
    assert.ok([200, 201].includes(bankSaveRes.status()));
    const savedBankItemId = (await bankSaveRes.json())?.item?.id;
    assert.ok(savedBankItemId, 'Phải nhận item.id từ Ngân hàng câu hỏi');

    await page.locator('header.top .design-rail [data-action="design-workspace"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 0);

    await page.locator('header.top .design-rail [data-action="question-bank"]').click();
    await page.locator(`#dialog [data-action="insert-from-bank"][data-id="${savedBankItemId}"]`).waitFor({state: 'visible'});
    await page.locator(`#dialog [data-action="insert-from-bank"][data-id="${savedBankItemId}"]`).click();
    await page.locator('.paper .question .stem-editor .tiptap table').waitFor({state: 'visible'});
    if (await page.evaluate(() => Boolean(document.getElementById('dialog')?.open))) {
      await page.locator('#dialog [data-action="close"]').click();
      await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    }

    const clonedCheck = await page.evaluate(() => {
      const root = document.querySelector('.paper .question .stem-editor .tiptap');
      return {
        tableRows: root?.querySelectorAll('table tr').length || 0,
        tableCells: root?.querySelectorAll('table td, table th').length || 0,
        katexCount: root?.querySelectorAll('.math-atom .katex').length || 0,
      };
    });
    assert.equal(clonedCheck.tableRows, 2, `Câu chèn từ Ngân hàng phải giữ bảng 2 hàng: ${JSON.stringify(clonedCheck)}`);
    assert.equal(clonedCheck.tableCells, 6, `Câu chèn từ Ngân hàng phải giữ bảng 6 ô: ${JSON.stringify(clonedCheck)}`);
    assert.ok(clonedCheck.katexCount >= 2, `Câu chèn từ Ngân hàng phải giữ KaTeX: ${JSON.stringify(clonedCheck)}`);

    // 2. Mobile 390x844 Ctrl+K: placeholder hiện trọn vẹn và không tràn ngang
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Control+k');
    await page.locator('#mach-command-palette-input').waitFor({state: 'visible'});
    const paletteAudit = await page.evaluate(() => {
      const inp = document.getElementById('mach-command-palette-input');
      const panel = document.querySelector('#mach-command-palette .cmd-palette-panel');
      const css = getComputedStyle(inp);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      const phWidth = ctx.measureText(inp.placeholder || '').width;
      const padH = (parseFloat(css.paddingLeft) || 0) + (parseFloat(css.paddingRight) || 0);
      return {
        placeholder: inp.placeholder,
        inputClientWidth: inp.clientWidth,
        neededPhWidth: phWidth + padH,
        panelRight: panel.getBoundingClientRect().right,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    assert.equal(paletteAudit.placeholder, 'Tìm đề, môn, lớp hoặc công cụ (không dấu)…');
    assert.ok(
      paletteAudit.inputClientWidth >= paletteAudit.neededPhWidth,
      `Placeholder Ctrl+K bị cắt ở 390px: ${JSON.stringify(paletteAudit)}`,
    );
    assert.equal(paletteAudit.scrollWidth <= paletteAudit.innerWidth, true, `Tràn ngang ở 390px: ${JSON.stringify(paletteAudit)}`);
    assert.ok(paletteAudit.panelRight <= paletteAudit.innerWidth + 1);

    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
