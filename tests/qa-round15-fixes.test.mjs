import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {richPlain, textToRich} from '../assets/ui/editor.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 15 Unit: textToRich nhận diện bảng Markdown pipe nghiêm ngặt và giữ an toàn giá trị tuyệt đối', () => {
  const twoRow = textToRich('| Điểm số | 7 | 9 |\n| Số học sinh | 4 | 6 |');
  assert.equal(twoRow.content.length, 1);
  assert.equal(twoRow.content[0].type, 'table');
  assert.equal(twoRow.content[0].content.length, 2);
  assert.equal(twoRow.content[0].content[0].content.length, 3);
  assert.equal(twoRow.content[0].content[0].content[0].type, 'tableHeader');
  assert.equal(twoRow.content[0].content[1].content[0].type, 'tableCell');
  assert.equal(richPlain(twoRow), 'Điểm số | 7 | 9\nSố học sinh | 4 | 6');

  const withSep = textToRich('Cho bảng sau:\n| x | 1 | 3 |\n|---|---:|---|\n| f(x) | 0 | 0 |\nTính tổng.');
  assert.deepEqual(
    withSep.content.map((n) => n.type),
    ['paragraph', 'table', 'paragraph'],
  );
  assert.equal(withSep.content[1].content.length, 2);
  assert.equal(richPlain(withSep), 'Cho bảng sau:\nx | 1 | 3\nf(x) | 0 | 0\nTính tổng.');

  const withAbsInCell = textToRich('| Biểu thức | $|x|+1$ | 2 |\n| Kết quả | 3 | 4 |');
  assert.equal(withAbsInCell.content[0].type, 'table');
  assert.equal(withAbsInCell.content[0].content[0].content.length, 3);
  assert.equal(richPlain(withAbsInCell), 'Biểu thức | $|x|+1$ | 2\nKết quả | 3 | 4');

  // Dòng đơn có | hoặc |x| không bị biến thành bảng
  const singlePipe = textToRich('| a | b |');
  assert.equal(singlePipe.content[0].type, 'paragraph');

  const absMath = textToRich('Giải phương trình $|x| + 1 = 3$\nTính $|x - 2|$');
  assert.equal(absMath.content.every((n) => n.type === 'paragraph'), true);
});

test('Round 15 Chrome + FastAPI: Ctrl+A toàn đề bền vững 5 lần lặp, Đúng–Sai a)b)c)d) & bảng Markdown qua tách câu', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r15-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r15-1';
    seedExam.title = 'Đề kiểm thử Vòng 15';
    seedExam.instructions = 'Lời dặn dài để kiểm tra xóa dòng. '.repeat(10);
    const sampleQ = seedExam.questions[0];
    seedExam.questions = [1, 2, 3].map((idx) => ({
      ...structuredClone(sampleQ),
      id: `r15-q${idx}`,
      rule: null,
      stem: `Câu kiểm thử R15 ${idx}`,
      options: ['Một', 'Hai', 'Ba', 'Bốn'],
      richDoc: null,
      optionDocs: [],
    }));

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
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .stem-editor .tiptap').first().waitFor({state: 'visible'});

    // 1. Xóa lời dặn, rồi nhấn Ctrl+A liên tiếp 5 lần từ .stem-editor .tiptap không bị collapsed về 0
    await page.locator('.instructions').fill('');
    await page.locator('.instructions').blur();
    await page.waitForTimeout(1600);

    for (let run = 1; run <= 5; run += 1) {
      await page.locator('.stem-editor .tiptap').first().click();
      await page.keyboard.press('Control+a');
      await page.waitForTimeout(100);
      const selAudit = await page.evaluate(() => {
        const sel = getSelection();
        return {
          paperSelCount: document.querySelectorAll('.paper.document-selection').length,
          text: sel ? sel.toString() : '',
          collapsed: sel ? sel.isCollapsed : true,
          activeTag: document.activeElement?.className || document.activeElement?.tagName || '',
        };
      });
      assert.equal(selAudit.paperSelCount, 1, `Lần ${run}: thiếu .paper.document-selection`);
      assert.equal(selAudit.collapsed, false, `Lần ${run}: selection bị thu về collapsed`);
      assert.ok(
        selAudit.text.includes('Câu kiểm thử R15 1') && selAudit.text.includes('Câu kiểm thử R15 3'),
        `Lần ${run}: thiếu nội dung toàn đề: ${JSON.stringify(selAudit)}`,
      );
    }

    // Đổi cỡ chữ ở toolbar + nhấn Ctrl+B khi focus đang ở toolbar vẫn định dạng toàn đề, rồi Esc thoát chọn toàn đề
    await page.locator('#doc-fontsize').fill('17');
    await page.locator('#doc-fontsize').dispatchEvent('change');
    await page.waitForTimeout(250);
    await page.locator('#doc-fontsize').focus();
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(500);
    const afterFormat = await page.evaluate(() => ({
      docSelCount: document.querySelectorAll('.paper.document-selection').length,
      font17Count: document.querySelectorAll('.stem-editor .tiptap span[style*="17pt"]').length,
      boldCount: document.querySelectorAll('.stem-editor .tiptap strong').length,
    }));
    assert.equal(afterFormat.docSelCount, 1);
    assert.equal(afterFormat.font17Count, 3);
    assert.ok(afterFormat.boldCount >= 3, `Phải in đậm cả 3 câu khi Ctrl+B từ toolbar: ${JSON.stringify(afterFormat)}`);

    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.paper.document-selection').count(), 0);

    // 2. Nhập đề cũ có MCQ + Đúng-Sai (a)b)c)d)) + Bài tự luận chứa bảng Markdown pipe -> kiểm preview & bảng TipTap bền qua reload
    const srcText = [
      'Câu 1. Nghiệm của phương trình $x-2=0$ là:',
      'A. $1$',
      'B. $2$',
      'C. $3$',
      'D. $4$',
      '',
      'Câu 2. Cho hàm số $f(x)=x^2-1$. Xét tính đúng sai các khẳng định:',
      'a) $f(0)=-1$',
      'b) $f(1)=0$',
      'c) $f(2)=3$',
      'd) $f(-1)=0$',
      '',
      'Bài 3. Thống kê điểm kiểm tra của nhóm học sinh được cho trong bảng sau:',
      '| Điểm số | 7 | 9 |',
      '| Số học sinh | 4 | 6 |',
      'Tính điểm trung bình.',
    ].join('\n');

    await page.locator('.menubar .menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="import-doc"]').click();
    await page.locator('#dialog[open] #mvp-file').setInputFiles({
      name: 'de-cu-r15.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(srcText, 'utf8'),
    });
    await page.locator('#dialog [data-action="parse-old"]').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="parse-old"]').click();
    await page.locator('#dialog .generated-preview').waitFor({state: 'visible'});

    const previewAudit = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#dialog .generated-preview .small-card')];
      return cards.map((card) => {
        const pTexts = [...card.querySelectorAll('p')].map((p) => p.textContent || '');
        const table = card.querySelector('table.import-preview-table');
        return {
          text: card.textContent || '',
          pills: [...card.querySelectorAll('.pill')].map((el) => el.textContent.trim()),
          pTexts,
          hasEmptyP: pTexts.some((t) => !t.trim()),
          tableRows: table ? table.querySelectorAll('tr').length : 0,
          tableCols: table?.querySelector('tr') ? table.querySelectorAll('tr')[0].querySelectorAll('th,td').length : 0,
        };
      });
    });

    assert.equal(previewAudit.length, 3);
    // Câu 1 MCQ giữ A..D
    assert.ok(previewAudit[0].pTexts[0].includes('A.') && previewAudit[0].pTexts[0].includes('D.'));
    // Câu 2 Đúng-Sai hiển thị badge Đúng-Sai & nhãn a) b) c) d), không hiện A.
    assert.ok(previewAudit[1].pills.includes('Đúng–Sai'));
    assert.ok(previewAudit[1].pTexts[0].includes('a)') && previewAudit[1].pTexts[0].includes('d)'));
    assert.equal(previewAudit[1].pTexts[0].includes('A.'), false);
    // Bài 3 Essay không hiện <p> rỗng và render table.import-preview-table 2x3
    assert.equal(previewAudit[2].hasEmptyP, false);
    assert.equal(previewAudit[2].tableRows, 2);
    assert.equal(previewAudit[2].tableCols, 3);

    await page.locator('#dialog [data-action="apply-old-questions"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('.question .stem-editor table').waitFor({state: 'visible'});
    await page.waitForTimeout(800);

    const readPaperTable = () =>
      page.evaluate(() => {
        const table = document.querySelector('.question .stem-editor table');
        if (!table) return null;
        const rows = [...table.querySelectorAll('tr')].map((tr) =>
          [...tr.querySelectorAll('th,td')].map((cell) => cell.textContent.trim()),
        );
        return {rowCount: rows.length, colCount: rows[0]?.length || 0, rows};
      });

    const beforeReloadTable = await readPaperTable();
    assert.ok(beforeReloadTable);
    assert.equal(beforeReloadTable.rowCount, 2);
    assert.equal(beforeReloadTable.colCount, 3);
    assert.deepEqual(beforeReloadTable.rows, [
      ['Điểm số', '7', '9'],
      ['Số học sinh', '4', '6'],
    ]);

    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('.question .stem-editor table').waitFor({state: 'visible'});
    const afterReloadTable = await readPaperTable();
    assert.deepEqual(afterReloadTable, beforeReloadTable);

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
