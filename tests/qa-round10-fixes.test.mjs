import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank, validateMatrixRows} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 10 Unit: validateMatrixRows thống nhất ngưỡng 0,05 đ/câu không còn nhắc ít nhất 0,25', () => {
  assert.throws(
    () => validateMatrixRows([{topic: 'Hàm số', targets: [4, 0, 0], pointsQ4: 1}]),
    (err) => {
      assert.ok(!err.message.includes('ít nhất 0,25'), err.message);
      assert.ok(err.message.includes('0,05') && err.message.includes('10,00'), err.message);
      return true;
    },
  );
});

test('Round 10 Chrome + FastAPI: ma trận không NaN/lặp cảnh báo, Priority+ mobile 390px không cắt Văn, mục lục 2 dòng & diffText không tô <mark> dấu cách', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r10-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r10-1';
    seedExam.title = 'Đề kiểm thử Vòng 10';
    seedExam.grade = '12';
    seedExam.minutes = 45;
    seedExam.matrix = [
      {topic: 'Hàm số đồng biến', targets: [2, 1, 1, 0], type: 'mcq', pointsQ4: 1},
    ];
    seedExam.quote = {
      text: 'Người dân giải tỏa tắc nghẽn đô thị.',
      chosen: 'var-r10',
      versions: [
        {
          id: 'var-r10',
          label: 'Bản đối chiếu Vòng 10',
          text: 'Người dân giải tỏa tắc nghẽn phố lớn.',
          location: 'Tư liệu R10',
          external: false,
        },
      ],
    };

    const q1 = {
      id: 'r10-q1',
      v: 1,
      type: 'mcq',
      stem: 'Cho hàm số $y = x^3 - 3x$ đồng biến trên khoảng nào dưới đây khi xét bảng biến thiên đầy đủ?',
      options: ['(1; +∞)', '(-1; 1)', '(0; 2)', '(-∞; 0)'],
      answer: 0,
      answerKnown: true,
      explanation: 'Đạo hàm $y\' = 3x^2 - 3$.',
      topic: 'Hàm số đồng biến',
      level: 0,
      points: 0.25,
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
    await page.locator('.document-outline-toggle').click();
    await page.locator('.sidebar [data-tab="outline"]').click();
    await page.locator('.sidebar .outline-item .outline-title').first().waitFor({state: 'visible'});

    // 4a. Mục lục trái 2 dòng: hiển thị cả "(0,25đ) · " và thân câu
    const outlineAudit = await page.evaluate(() => {
      const el = document.querySelector('.sidebar .outline-item .outline-title');
      const css = getComputedStyle(el);
      return {
        text: el.textContent.trim(),
        whiteSpace: css.whiteSpace,
        lineClamp: css.webkitLineClamp || css.lineClamp,
      };
    });
    assert.ok(outlineAudit.text.startsWith('Câu 1 (0,25đ) · Cho hàm số'), `Mục lục phải hiển thị "(0,25đ) · " và thân câu, nhận: ${outlineAudit.text}`);
    assert.equal(outlineAudit.whiteSpace, 'normal');
    assert.equal(String(outlineAudit.lineClamp), '2');

    // 4b. diffText trong quotes không tô <mark> quanh khoảng trắng ngang
    await page.locator('.menubar [data-menu="insert"]').click();
    await page.locator('.floating-panel [data-action="quotes"]').click();
    await page.locator('.version-text').first().waitFor({state: 'visible'});
    const diffAudit = await page.evaluate(() => {
      const vt = document.querySelector('.version-text');
      const marks = [...(vt?.querySelectorAll('mark') || [])].map((m) => m.textContent);
      return {html: vt?.innerHTML || '', marks};
    });
    assert.ok(diffAudit.marks.includes('phố') && diffAudit.marks.includes('lớn'), `Thiếu mark từ khác biệt: ${diffAudit.html}`);
    assert.equal(
      diffAudit.marks.some((t) => /^[ \t]+$/.test(t)),
      false,
      `Không được bọc <mark> cho dấu cách ngang: ${diffAudit.html}`,
    );
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 1 & 2. Ma trận: nhập 0 không NaN, chỉ 1 cảnh báo dòng; nhập lệch tổng 1 ở dòng 1 không nhắc "ít nhất 0,25"
    await page.locator('.menubar [data-menu="view"]').click();
    await page.locator('.floating-panel [data-action="matrix"]').click();
    await page.locator('#matrix-form').waitFor({state: 'visible'});

    const ptInput = page.locator('#matrix-form [data-matrix-row]').first().locator('[name="matrix-points"]');
    await ptInput.fill('0');
    await ptInput.dispatchEvent('input');
    const zeroAudit = await page.evaluate(() => {
      const summary = document.getElementById('matrix-live-summary');
      const warning = summary?.querySelector('.matrix-live-warning')?.textContent || '';
      const text = summary?.textContent || '';
      const count = (warning.match(/Điểm\/câu/g) || []).length;
      return {text, warning, count};
    });
    assert.equal(zeroAudit.text.includes('NaN'), false, `Không được hiển thị NaN: ${zeroAudit.text}`);
    assert.ok(zeroAudit.text.includes('Chưa hợp lệ (cần từ 0,05 đến 10,00 đ)'), zeroAudit.text);
    assert.equal(zeroAudit.count, 1, `Mỗi dòng chỉ hiện tối đa 1 cảnh báo Điểm/câu: ${zeroAudit.warning}`);

    // Nhập chữ hỏng -> vẫn không NaN
    await ptInput.fill('abc');
    await ptInput.dispatchEvent('input');
    const nanInputText = await page.locator('#matrix-live-summary').innerText();
    assert.equal(nanInputText.includes('NaN'), false, `Nhập chữ hỏng cũng không được ra NaN: ${nanInputText}`);

    // Nhập 1 (4 câu x 0,25 = 1,00đ -> lệch tổng 10,00đ) và thử submit
    await ptInput.fill('0.25');
    await ptInput.dispatchEvent('change');
    await page.locator('#matrix-form button[type="submit"]').click();
    const afterInvalidSubmit = await page.evaluate(() => ({
      toast: document.getElementById('toast')?.textContent || '',
      summary: document.getElementById('matrix-live-summary')?.textContent || '',
    }));
    assert.equal(afterInvalidSubmit.toast.includes('ít nhất 0,25'), false, afterInvalidSubmit.toast);
    assert.equal(afterInvalidSubmit.summary.includes('ít nhất 0,25'), false, afterInvalidSubmit.summary);

    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Mobile 390x844: .editor-toolbar.is-priority-active không cắt chữ "Văn", clippedByToolbar === 0, popover ⋮ dùng được select & number
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(250);
    await page.locator('.editor-toolbar.is-priority-active').waitFor({state: 'visible'});
    const mobileToolbar = await page.evaluate(() => {
      const tb = document.querySelector('.editor-toolbar');
      const tbRect = tb.getBoundingClientRect();
      const visibleChildren = [...tb.children].filter((el) => {
        if (el.hidden || el.dataset.priorityHidden === 'toolbar') return false;
        const st = getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden';
      });
      const clipped = visibleChildren.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < tbRect.left - 1 || r.right > tbRect.right + 1;
      });
      const moreBtn = tb.querySelector('[data-priority-more="toolbar"]');
      const moreRect = moreBtn ? moreBtn.getBoundingClientRect() : null;
      const para = document.getElementById('paragraph-style');
      const font = document.getElementById('doc-font');
      const fsize = document.getElementById('doc-fontsize');
      return {
        isPriorityActive: tb.classList.contains('is-priority-active'),
        scrollWidth: tb.scrollWidth,
        clientWidth: tb.clientWidth,
        clippedByToolbar: clipped.length,
        moreVisible: Boolean(moreBtn && !moreBtn.hidden && moreRect && moreRect.width > 0),
        paraHidden: para?.closest('[data-priority-hidden="toolbar"]')?.dataset.priorityHidden || '',
        paraRectCount: para ? para.getClientRects().length : -1,
        fontHidden: font?.dataset.priorityHidden || '',
        fsizeHidden: fsize?.dataset.priorityHidden || '',
      };
    });
    assert.equal(mobileToolbar.isPriorityActive, true);
    assert.equal(mobileToolbar.clippedByToolbar, 0, `Không được cắt lửng phần tử trên toolbar 390px: ${JSON.stringify(mobileToolbar)}`);
    assert.ok(mobileToolbar.scrollWidth <= mobileToolbar.clientWidth + 1, `Toolbar overflow: ${JSON.stringify(mobileToolbar)}`);
    assert.equal(mobileToolbar.moreVisible, true);
    assert.equal(mobileToolbar.paraHidden, 'toolbar', '#paragraph-style phải được gom vào ⋮ trên 390px');
    assert.equal(mobileToolbar.paraRectCount, 0, '#paragraph-style phải ẩn khỏi thanh ngang trên 390px');
    assert.equal(mobileToolbar.fontHidden, 'toolbar', '#doc-font phải được gom vào ⋮ trên 390px');
    assert.equal(mobileToolbar.fsizeHidden, 'toolbar', '#doc-fontsize phải được gom vào ⋮ trên 390px');

    // Mở popover ⋮ và đổi #doc-font + #doc-fontsize + #paragraph-style
    await page.locator('.editor-toolbar [data-priority-more="toolbar"]').click();
    await page.locator('.priority-more-popover').waitFor({state: 'visible'});
    const popoverCheck = await page.evaluate(() => {
      const pop = document.querySelector('.priority-more-popover');
      return {
        hasFontSelect: Boolean(pop.querySelector('select[aria-label="Phông chữ"]')),
        hasParaSelect: Boolean(pop.querySelector('select[aria-label="Kiểu văn bản"]')),
        hasFontSizeInput: Boolean(pop.querySelector('input[type="number"][aria-label="Cỡ chữ"]')),
        btnCount: pop.querySelectorAll('button.priority-more-item').length,
      };
    });
    assert.equal(popoverCheck.hasFontSelect, true);
    assert.equal(popoverCheck.hasParaSelect, true);
    assert.equal(popoverCheck.hasFontSizeInput, true);
    assert.ok(popoverCheck.btnCount >= 3);

    await page.locator('.priority-more-popover input[type="number"][aria-label="Cỡ chữ"]').fill('16');
    await page.locator('.priority-more-popover input[type="number"][aria-label="Cỡ chữ"]').dispatchEvent('change');
    assert.equal(await page.locator('#doc-fontsize').evaluate((el) => el.value), '16');

    await page.locator('.editor-toolbar [data-priority-more="toolbar"]').click();
    await page.locator('.priority-more-popover').waitFor({state: 'visible'});
    await page.locator('.priority-more-popover select[aria-label="Phông chữ"]').selectOption('Arial');
    assert.equal(await page.locator('#doc-font').evaluate((el) => el.value), 'Arial');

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
