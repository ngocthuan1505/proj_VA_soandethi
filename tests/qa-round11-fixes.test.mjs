import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank} from '../assets/ui/core.js';
import {documentPlain} from '../assets/ui/rich-document.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 11 Chrome + FastAPI: giãn dòng giữ căn giữa nhiều đoạn + bảng, Priority+ 390px đủ nhãn & glyph, Xuất đề không cắt Sở/Phòng & báo rõ gói ZIP chỉ xuất MCQ', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r11-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r11-1';
    seedExam.title = 'Đề kiểm thử Vòng 11';
    seedExam.grade = '12';
    seedExam.minutes = 45;

    const q1RichDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: {textAlign: 'center'},
          content: [{type: 'text', text: 'Đoạn căn giữa đầu câu'}],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'A1'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'B1'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'C1'}]}]},
              ],
            },
            {
              type: 'tableRow',
              content: [
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'A2'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'B2'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'C2'}]}]},
              ],
            },
          ],
        },
        {
          type: 'paragraph',
          attrs: {textAlign: 'left'},
          content: [{type: 'text', text: 'Đoạn cuối'}],
        },
      ],
    };
    const q1 = {
      id: 'r11-q1',
      v: 1,
      type: 'mcq',
      stem: documentPlain(q1RichDoc),
      richDoc: q1RichDoc,
      options: ['A', 'B', 'C', 'D'],
      answer: 0,
      answerKnown: true,
      explanation: 'Giải thích R11 Q1',
      topic: 'Hàm số',
      level: 0,
      points: 5,
      check: {version: 1, status: 'consistent', problems: []},
    };
    const q2 = {
      id: 'r11-q2',
      v: 1,
      type: 'truefalse',
      stem: 'Câu đúng sai R11',
      options: ['Ý a', 'Ý b', 'Ý c', 'Ý d'],
      truthValues: [true, false, true, false],
      answer: null,
      answerKnown: true,
      explanation: 'Giải thích R11 Q2',
      topic: 'Hàm số',
      level: 1,
      points: 2.5,
      check: {version: 1, status: 'consistent', problems: []},
    };
    const q3 = {
      id: 'r11-q3',
      v: 1,
      type: 'essay',
      stem: 'Bài tự luận R11',
      options: [],
      answer: null,
      answerKnown: false,
      explanation: 'Lời giải tự luận R11',
      rubric: [{text: 'Bước 1', points: 2.5}],
      topic: 'Hàm số',
      level: 2,
      points: 2.5,
      check: {version: 1, status: 'consistent', problems: []},
    };
    [q1, q2, q3].forEach(approveQuestion);
    seedExam.questions = [q1, q2, q3];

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
    await page.locator('#q-r11-q1 .stem-editor .tiptap').waitFor({state: 'visible'});

    // 1. Chọn tất cả (đoạn căn giữa + bảng 2x3 + đoạn cuối) -> Giãn dòng Kép (lineHeight: 2) vẫn giữ text-align: center
    const tiptap1 = page.locator('#q-r11-q1 .stem-editor .tiptap');
    await tiptap1.click();
    await page.keyboard.press('Control+a');

    const spacingDirect = page.locator('.editor-toolbar [data-editor-spacing]:visible').first();
    if (await spacingDirect.count()) {
      await spacingDirect.click();
    } else {
      await page.locator('.editor-toolbar [data-priority-more="toolbar"]:visible').first().click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: 'Giãn dòng'}).first().click();
    }
    await page.locator('.editor-spacing-menu button').filter({hasText: 'Kép'}).click();
    await page.waitForTimeout(200);

    const alignBeforeReload = await tiptap1.locator('> p').first().evaluate((p) => ({
      textAlign: p.style.textAlign || getComputedStyle(p).textAlign,
      lineHeight: p.style.lineHeight,
    }));
    assert.equal(alignBeforeReload.textAlign, 'center', `Trước reload phải giữ text-align: center: ${JSON.stringify(alignBeforeReload)}`);
    assert.equal(String(alignBeforeReload.lineHeight), '2');

    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#q-r11-q1 .stem-editor .tiptap').waitFor({state: 'visible'});

    const kvAfter = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    const firstParaAttrs = kvAfter.value.exams[0].questions[0].richDoc.content[0].attrs;
    assert.equal(firstParaAttrs.textAlign, 'center', `Sau reload richDoc phải giữ textAlign=center: ${JSON.stringify(firstParaAttrs)}`);
    assert.equal(firstParaAttrs.lineHeight, 2);

    const alignAfterReload = await page.locator('#q-r11-q1 .stem-editor .tiptap > p').first().evaluate((p) => p.style.textAlign || getComputedStyle(p).textAlign);
    assert.equal(alignAfterReload, 'center');

    // 3 & 4. Modal Xuất đề ở 1280x800: #export-header-department đủ rộng chứa placeholder & gói ZIP báo rõ chỉ gồm MCQ
    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await page.locator('#export-header-disclosure > summary').click();
    await page.locator('#export-header-department').waitFor({state: 'visible'});
    const deptAudit = await page.evaluate(() => {
      const inp = document.getElementById('export-header-department');
      const lbl = inp?.closest('label');
      const inpRect = inp.getBoundingClientRect();
      const lblStyle = getComputedStyle(lbl);
      const placeholder = inp.getAttribute('placeholder') || '';
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const inpCss = getComputedStyle(inp);
      ctx.font = `${inpCss.fontWeight} ${inpCss.fontSize} ${inpCss.fontFamily}`;
      const phWidth = ctx.measureText(placeholder).width;
      const padH = (parseFloat(inpCss.paddingLeft) || 0) + (parseFloat(inpCss.paddingRight) || 0);
      return {
        flexDirection: lblStyle.flexDirection,
        inputWidth: inpRect.width,
        neededWidth: phWidth + padH,
        placeholder,
      };
    });
    assert.equal(deptAudit.flexDirection, 'column', `Nhãn Sở/Phòng phải xếp trên ô nhập: ${JSON.stringify(deptAudit)}`);
    assert.ok(deptAudit.inputWidth >= deptAudit.neededWidth, `Ô #export-header-department (${deptAudit.inputWidth}px) phải chứa trọn placeholder "${deptAudit.placeholder}" (~${deptAudit.neededWidth}px)`);

    await page.locator('#export-extended-a4 > summary').click();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/exports/tnmaker-pack') && res.request().method() === 'POST'),
      page.locator('#export-extended-a4 [data-action="export-tnmaker"]').click(),
    ]);
    await page.locator('#dialog [data-tnmaker-non-mcq-notice]').waitFor({state: 'visible'});
    const noticeText = (await page.locator('#dialog [data-tnmaker-non-mcq-notice]').innerText()).trim();
    assert.ok(noticeText.includes('MCQ') && noticeText.includes('2 câu Đúng–Sai, Trả lời ngắn và Tự luận'), `Thông báo chưa rõ số câu bỏ qua: ${noticeText}`);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 2. Mobile 390x844: bấm ⋮ mở .priority-more-popover hiện nhãn đầy đủ + glyph thẳng hàng
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(250);
    await page.locator('.editor-toolbar [data-priority-more="toolbar"]').click();
    await page.locator('.priority-more-popover').waitFor({state: 'visible'});
    const popoverItems = await page.evaluate(() =>
      [...document.querySelectorAll('.priority-more-popover .priority-more-item')].map((btn) => ({
        label: btn.querySelector('.priority-more-item-label')?.textContent?.trim() || '',
        glyph: btn.querySelector('.priority-more-item-glyph')?.textContent?.trim() || '',
        glyphBold: btn.querySelector('.priority-more-item-glyph')?.dataset?.glyphBold || '',
      })),
    );
    const findItem = (lbl) => popoverItems.find((x) => x.label === lbl);
    assert.equal(findItem('In đậm')?.glyph, 'B', JSON.stringify(popoverItems));
    assert.equal(findItem('In đậm')?.glyphBold, 'true', JSON.stringify(popoverItems));
    assert.equal(findItem('Giảm cỡ chữ')?.glyph, '−', JSON.stringify(popoverItems));
    assert.equal(findItem('Tăng cỡ chữ')?.glyph, '+', JSON.stringify(popoverItems));
    const formulaItem = findItem('Chèn công thức');
    if (formulaItem) {
      assert.equal(formulaItem.glyph, '∑', JSON.stringify(popoverItems));
    } else {
      const toolbarFormula = await page.evaluate(() => {
        const tb = document.querySelector('.editor-toolbar');
        const btn = tb?.querySelector('[data-action="formula"]');
        if (!tb || !btn) return null;
        const tbRect = tb.getBoundingClientRect();
        const r = btn.getBoundingClientRect();
        return {
          hidden: btn.hidden || btn.dataset.priorityHidden === 'true',
          text: btn.textContent?.trim() || '',
          fits: r.width > 0 && r.left >= tbRect.left - 1 && r.right <= tbRect.right + 1,
        };
      });
      assert.ok(toolbarFormula && !toolbarFormula.hidden && toolbarFormula.fits, JSON.stringify({popoverItems, toolbarFormula}));
      assert.equal(toolbarFormula.text, '∑', JSON.stringify(toolbarFormula));
    }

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
