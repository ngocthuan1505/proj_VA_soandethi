import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {questionQuickActionsHTML} from '../reference.js';
import {buildVisualTableEditorHTML, readVisualTableRows} from '../mvp.js';
import {buildWorkshopExam} from '../assets/workshop-samples.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG_URI = `data:image/png;base64,${TINY_PNG_BASE64}`;

test('QA-R1 Unit 1: quick-table gắn data-table và title đúng khi câu đã có bảng', () => {
  const withTable = questionQuickActionsHTML(
    {id: 'q-1', v: 1, tables: [{id: 'tbl-abc', rows: [['A', 'B'], ['1', '2']]}]},
    0,
    3,
  );
  assert.ok(withTable.includes('data-action="quick-table"'));
  assert.ok(withTable.includes('data-table="tbl-abc"'), 'Nút quick-table phải gắn data-table của bảng hiện có');
  assert.ok(withTable.includes('title="Sửa bảng của câu"'));

  const withoutTable = questionQuickActionsHTML({id: 'q-2', v: 1, tables: []}, 1, 3);
  assert.ok(withoutTable.includes('data-action="quick-table"'));
  assert.ok(!withoutTable.includes('data-table='));
  assert.ok(withoutTable.includes('title="Chèn bảng"'));
});

test('QA-R1 Unit 2: buildVisualTableEditorHTML hiển thị nút chèn ảnh ô, thumbnail xem trước, chú thích và tương thích mock cũ', () => {
  const tokens = new Map();
  const html = buildVisualTableEditorHTML(
    [
      ['Kí hiệu', 'Hình minh họa'],
      ['A', {id: 'img-1', data: TINY_PNG_URI, caption: 'Đồ thị mẫu'}],
    ],
    tokens,
  );
  assert.ok(html.includes('data-action="table-cell-image"'), 'Phải có nút chèn/đổi ảnh trong bảng');
  assert.ok(html.includes('visual-table-cell-thumb'), 'Phải có thumbnail xem trước ngay trong ô có ảnh');
  assert.ok(html.includes('data-tcell-caption="1:1"'), 'Phải có ô nhập chú thích ảnh trong ô');
  assert.ok(html.includes('data-action="table-cell-image-remove"'), 'Phải có nút gỡ ảnh trong ô');
  assert.ok(html.includes('Sửa nhanh dạng văn bản (|)'));

  const legacyMockForm = {
    dataset: {tableMode: 'grid'},
    querySelector: () => ({
      querySelectorAll: () => [
        {querySelectorAll: () => [{value: 'Kí hiệu'}, {value: 'Hình minh họa'}]},
        {querySelectorAll: () => [{value: 'A'}, {value: '[Ảnh #1: Đồ thị mẫu]'}]},
      ],
    }),
  };
  const rows = readVisualTableRows(legacyMockForm, tokens);
  assert.equal(rows[1][1].data, TINY_PNG_URI);
  assert.equal(rows[1][1].caption, 'Đồ thị mẫu');
});

test('QA-R1 Unit 3: Ràng buộc CSS !important và usability.css được giữ nguyên', () => {
  const countImp = (rel) =>
    (fs.readFileSync(path.join(root, rel), 'utf8').match(/!important/g) || []).length;
  const totalCoreImp =
    countImp('assets/tokens.css') + countImp('assets/layout.css') + countImp('assets/paper.css');
  assert.ok(totalCoreImp < 30, `Tổng !important ở tokens+layout+paper phải < 30, hiện là ${totalCoreImp}`);
  assert.equal(countImp('assets/notebook.css'), 0);
  assert.equal(countImp('assets/dark-surfaces.css'), 0);
  assert.equal(countImp('home.js'), 0);
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('usability.css'));
});

test('QA-R1 Browser E2E (1280×720): #home gọn khoảng trắng, ảnh trong ô bảng, quick-table, ma trận dấu phẩy đồng bộ điểm & preflight thẳng hàng phải', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-qa-r1-'));
  const server = await startWorkspaceServer(dataDir);
  const {base} = server;
  let browser;

  try {
    const exam = buildWorkshopExam('ws-toan-12-bgd2025');
    exam.id = 'qa-r1-toan12';
    exam.revision = 1;
    const origQuestionIds = exam.questions.map((q) => q.id);

    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: []}}),
    });
    assert.ok(kvPut.ok, `PUT /api/kv failed: ${kvPut.status}`);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Kiểm tra #home ở 1280×720: không có khoảng trắng 120px phía trên "Nhờ AI soạn bản nháp" khi bong bóng demo đang ẩn
    await page.goto(`${base}/#home`, {waitUntil: 'networkidle'});
    await page.waitForSelector('[data-home-demo]');
    const homeMetrics = await page.evaluate(() => {
      const chat = document.querySelector('#home-prompt-form .home-demo-chat');
      const bubble = chat?.querySelector('[data-demo-bubble]');
      const form = document.querySelector('#home-prompt-form');
      const label = document.querySelector('label[for="home-prompt-input"]');
      const chatBox = chat?.getBoundingClientRect();
      const formBox = form?.getBoundingClientRect();
      const labelBox = label?.getBoundingClientRect();
      return {
        bubbleHidden: Boolean(bubble?.hidden),
        chatHeight: chatBox ? Math.round(chatBox.height) : -1,
        labelOffsetInForm: formBox && labelBox ? Math.round(labelBox.top - formBox.top) : -1,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.equal(homeMetrics.overflowX, false);
    if (homeMetrics.bubbleHidden) {
      assert.ok(
        homeMetrics.chatHeight <= 24,
        `Khoảng trống .home-demo-chat khi ẩn bong bóng quá lớn (${homeMetrics.chatHeight}px)`,
      );
      assert.ok(
        homeMetrics.labelOffsetInForm <= 42,
        `Nhãn "Nhờ AI soạn bản nháp" bị đẩy xuống quá xa (${homeMetrics.labelOffsetInForm}px)`,
      );
    }

    // 2. Vào bàn soạn, bật chế độ Đáp án, chèn ảnh PNG vào ô bảng & kiểm tra quick-table mở lại đúng bảng
    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.waitForSelector('.question');
    await page.locator('.view-tab[data-action="view-teacher"]:visible').click();
    await page.waitForSelector('.q-quick-btn[data-action="quick-table"]');

    const q1Card = page.locator('.paper .question').first();
    await q1Card.locator('[data-action="quick-table"]').click();
    await page.waitForSelector('#dialog[open] #table-form');
    assert.equal((await page.locator('#dialog-title').textContent()).trim(), 'Chèn bảng vào câu');

    const imgBtn = page.locator('#table-form [data-action="table-cell-image"][data-cell="1:1"]');
    assert.equal(await imgBtn.count(), 1, 'Phải có nút chèn ảnh ở ô 1:1');
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      imgBtn.click(),
    ]);
    await fileChooser.setFiles({
      name: 'do-thi-mau.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
    });
    await page.waitForSelector('#table-form .visual-table-cell-thumb');
    const capInput = page.locator('#table-form [data-tcell-caption="1:1"]');
    await capInput.fill('Đồ thị mẫu PNG');
    await page.click('#table-form button[type="submit"]');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await q1Card.locator('.inserted-table img.cell-image').waitFor({state: 'visible'});

    await page.waitForFunction(async id => {
      const {value} = await (await fetch('/api/kv?key=state')).json();
      return Boolean(value.exams.find(e => e.id === id)?.questions[0]?.tables?.[0]?.rows?.[1]?.[1]?.id);
    }, exam.id);
    const stateAfterTable = await (await fetch(`${base}/api/kv?key=state`)).json();
    const savedExam1 = stateAfterTable.value.exams.find((x) => x.id === exam.id);
    const savedCell = savedExam1.questions[0].tables?.[0]?.rows?.[1]?.[1];
    assert.equal(savedCell?.data, TINY_PNG_URI);
    assert.equal(savedCell?.caption, 'Đồ thị mẫu PNG');
    assert.ok(savedCell?.id, 'Ảnh trong ô bảng phải có id');

    // Bấm lại quick-table trên câu đã có bảng -> phải mở "Sửa bảng của câu" kèm ảnh hiện có
    await q1Card.locator('[data-action="quick-table"]').click();
    await page.waitForSelector('#dialog[open] #table-form');
    assert.equal((await page.locator('#dialog-title').textContent()).trim(), 'Sửa bảng của câu');
    assert.equal(await page.locator('#table-form .visual-table-cell-thumb').count(), 1);
    // Kiểm tra thêm ảnh vào ô 0:1 rồi gỡ ảnh bằng nút Gỡ ảnh vẫn giữ nguyên ảnh ở ô 1:1
    const imgBtn01 = page.locator('#table-form [data-action="table-cell-image"][data-cell="0:1"]');
    const [fc01] = await Promise.all([page.waitForEvent('filechooser'), imgBtn01.click()]);
    await fc01.setFiles({
      name: 'tam-xoa.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
    });
    await page.waitForFunction(() => document.querySelectorAll('#table-form .visual-table-cell-thumb').length === 2);
    await page.click('#table-form [data-action="table-cell-image-remove"][data-cell="0:1"]');
    await page.waitForFunction(() => document.querySelectorAll('#table-form .visual-table-cell-thumb').length === 1);
    await page.click('#dialog [data-action="close"]');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Kiểm tra Ctrl+A vẫn chọn toàn đề và hiện toast hướng dẫn Esc
    const firstTiptap = q1Card.locator('.stem-editor .tiptap').first();
    await firstTiptap.click();
    await page.keyboard.press('Control+a');
    assert.equal(await page.locator('.paper.document-selection').count(), 1);
    const toastAfterCtrlA = (await page.locator('#toast').textContent()).trim();
    assert.ok(
      toastAfterCtrlA.includes('Esc'),
      `Toast Ctrl+A cần gợi ý bấm Esc để quay lại sửa câu đơn, nhận: "${toastAfterCtrlA}"`,
    );
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.paper.document-selection').count(), 0);

    // 4. Ma trận điểm lẻ dấu phẩy + sticky summary/button ở 1280×720 + đồng bộ điểm câu + hoàn tác Ctrl+Z
    await page.click('[data-action="menu"][data-menu="view"]');
    await page.waitForSelector('.document-menu [data-action="matrix"]');
    await page.click('.document-menu [data-action="matrix"]');
    await page.waitForSelector('#dialog[open] #matrix-form');

    // Tổng điểm và nút Lưu ma trận phải nằm trong khung nhìn ở 1280×720 mà không bị đẩy khuất dưới bảng
    const matrixVis = await page.evaluate(() => {
      const dlg = document.getElementById('dialog')?.getBoundingClientRect();
      const summary = document.getElementById('matrix-live-summary')?.getBoundingClientRect();
      const submitBtn = document.querySelector('#matrix-form button[type="submit"]')?.getBoundingClientRect();
      return {
        dlgBottom: dlg?.bottom ?? 0,
        summaryBottom: summary?.bottom ?? 9999,
        submitBottom: submitBtn?.bottom ?? 9999,
      };
    });
    assert.ok(
      matrixVis.summaryBottom <= windowHeightFallback(720) && matrixVis.submitBottom <= 720,
      `#matrix-live-summary (${matrixVis.summaryBottom}) và Lưu ma trận (${matrixVis.submitBottom}) phải dễ thấy ở 1280×720`,
    );

    const decimalInputs = ['0,40', '0,35', '0,35', '0,30', '0,50', '0,50', '0,50', '0,50', '0,35', '1,60'];
    const ptLocators = page.locator('#matrix-rows tr[data-matrix-row] [name="matrix-points"]');
    assert.equal(await ptLocators.count(), decimalInputs.length);
    for (let i = 0; i < decimalInputs.length; i += 1) {
      await ptLocators.nth(i).fill(decimalInputs[i]);
    }
    await ptLocators.last().dispatchEvent('change');
    const summaryText = await page.locator('#matrix-live-summary').innerText();
    assert.ok(
      summaryText.includes('10,00 / 10,00 đ (Chuẩn)'),
      `Nhập dấu phẩy phải ra tổng 10,00 / 10,00 đ (Chuẩn), thực tế: ${summaryText}`,
    );

    assert.equal(await page.locator('#matrix-sync-points').isChecked(), true);
    // Thử lưu khi bỏ trống #matrix-confirm -> lưu nháp nhưng phải toast nhắc rõ
    if (await page.locator('#matrix-confirm').isChecked()) {
      await page.locator('#matrix-confirm').uncheck();
    }
    await page.click('#matrix-form button[type="submit"]');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    const draftToast = (await page.locator('#toast').textContent()).trim();
    assert.ok(
      draftToast.includes('chưa xác nhận') && draftToast.includes('xác nhận'),
      `Bỏ trống #matrix-confirm phải toast nhắc xác nhận rõ, nhận: "${draftToast}"`,
    );

    // Kiểm tra q.points đã đồng bộ đúng 10,00 và giữ nguyên UUID
    await page.waitForFunction(async id => {
      const {value} = await (await fetch('/api/kv?key=state')).json();
      return value.exams.find(e => e.id === id)?.questions[0]?.points === 0.4;
    }, exam.id);
    const stateAfterSync = await (await fetch(`${base}/api/kv?key=state`)).json();
    const syncedExam = stateAfterSync.value.exams.find((x) => x.id === exam.id);
    assert.equal(syncedExam.matrixConfirmed, false);
    assert.deepEqual(
      syncedExam.questions.map((q) => q.id),
      origQuestionIds,
    );
    const sumPts = Math.round(syncedExam.questions.reduce((s, q) => s + Number(q.points || 0), 0) * 100) / 100;
    assert.equal(sumPts, 10, `Tổng q.points sau đồng bộ phải là 10, thực tế: ${sumPts}`);
    assert.equal(syncedExam.questions[0].points, 0.4);
    assert.equal(syncedExam.questions[4].points, 0.35);
    assert.equal(syncedExam.questions[12].points, 0.5);
    assert.equal(syncedExam.questions[16].points, 0.35);
    assert.equal(syncedExam.questions[22].points, 1.6);

    // Hoàn tác 1 lần phải trả cả ma trận lẫn điểm các câu về ban đầu
    await page.click('[data-action="undo"]');
    await page.waitForFunction(async id => {
      const {value} = await (await fetch('/api/kv?key=state')).json();
      return value.exams.find(e => e.id === id)?.questions[0]?.points === 0.25;
    }, exam.id);
    const stateAfterUndo = await (await fetch(`${base}/api/kv?key=state`)).json();
    const undoneExam = stateAfterUndo.value.exams.find((x) => x.id === exam.id);
    assert.equal(undoneExam.questions[0].points, 0.25);
    assert.equal(undoneExam.questions[22].points, 1.5);

    // Làm lại (redo) hoặc mở lại và xác nhận chính thức
    await page.click('[data-action="menu"][data-menu="view"]');
    await page.click('.document-menu [data-action="matrix"]');
    await page.waitForSelector('#dialog[open] #matrix-form');
    for (let i = 0; i < decimalInputs.length; i += 1) {
      await ptLocators.nth(i).fill(decimalInputs[i]);
    }
    await page.locator('#matrix-confirm').check();
    await page.click('#matrix-form button[type="submit"]');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 5. Preflight ở 1280×720: có ngữ cảnh (đang mở Đáp án · GV), nút Sửa Câu X -> giữ bên phải, nút Word/PDF dễ thấy
    await page.click('header.top [data-action="export"]');
    await page.waitForSelector('#export-preflight-panel[data-preflight-loaded="true"]');
    const preflightReport = await page.evaluate(() => {
      const panel = document.getElementById('export-preflight-panel');
      const items = [...panel.querySelectorAll('.preflight-list li')].map((li) => {
        const copy = li.querySelector('.preflight-issue-copy');
        const btn = li.querySelector('[data-action="preflight-jump-question"]');
        const lr = li.getBoundingClientRect();
        const cr = copy?.getBoundingClientRect();
        const br = btn?.getBoundingClientRect();
        return {
          hasCopyWrapper: Boolean(copy),
          hasBtn: Boolean(btn),
          liRight: Math.round(lr.right),
          liTop: Math.round(lr.top),
          liBottom: Math.round(lr.bottom),
          copyLeft: cr ? Math.round(cr.left) : -1,
          copyRight: cr ? Math.round(cr.right) : -1,
          btnLeft: br ? Math.round(br.left) : -1,
          btnRight: br ? Math.round(br.right) : -1,
          btnTop: br ? Math.round(br.top) : -1,
          btnBottom: br ? Math.round(br.bottom) : -1,
        };
      });
      const exportCard = document.querySelector('.export-cards-grid .export-choice-card');
      const cardRect = exportCard?.getBoundingClientRect();
      return {
        panelText: panel.innerText,
        items,
        cardTop: cardRect ? Math.round(cardRect.top) : 9999,
        cardBottom: cardRect ? Math.round(cardRect.bottom) : 9999,
      };
    });

    assert.ok(
      preflightReport.panelText.includes('(đang mở Đáp án · GV)'),
      `Preflight phải ghi rõ (đang mở Đáp án · GV) khi đang mở Đáp án: ${preflightReport.panelText}`,
    );
    const jumpItems = preflightReport.items.filter((x) => x.hasBtn);
    assert.ok(jumpItems.length >= 1, 'Cần có ít nhất 1 dòng preflight kèm nút Sửa Câu X →');
    for (const item of jumpItems) {
      assert.equal(item.hasCopyWrapper, true, 'Dòng preflight phải bọc nội dung vào .preflight-issue-copy');
      assert.ok(
        item.btnLeft >= item.copyRight - 2,
        `Nút Sửa Câu X -> phải nằm bên phải chữ, không rớt xuống lề trái: ${JSON.stringify(item)}`,
      );
      assert.ok(
        item.liRight - item.btnRight <= 28,
        `Nút Sửa Câu X -> phải sát lề phải của hàng preflight: ${JSON.stringify(item)}`,
      );
    }
    assert.ok(
      preflightReport.cardBottom <= 720,
      `Khu nút xuất Word/PDF (.export-cards-grid) nên nằm gọn trong viewport 1280×720 (bottom=${preflightReport.cardBottom})`,
    );

    // 6. Kiểm tra tương phản Dark Mode (>= 4.5:1) trên các dialog vừa sửa (Xuất đề, Ma trận, Sửa bảng) & #home
    const darkContrastAudit = async (scopeSelector) =>
      page.evaluate((sel) => {
        const rootEl = document.querySelector(sel);
        if (!rootEl) return [{error: `Không thấy ${sel}`}];
        const rgb = (v) => (v.match(/[\d.]+/g) || []).map(Number);
        const lum = (c) =>
          c
            .slice(0, 3)
            .map((x) => {
              x /= 255;
              return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            })
            .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
        const bad = [];
        for (const n of [rootEl, ...rootEl.querySelectorAll('*')]) {
          if (!n.checkVisibility?.({checkOpacity: true, checkVisibilityCSS: true})) continue;
          if (n.closest('[disabled],[aria-disabled="true"],.katex-mathml,math-field')) continue;
          const text = [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim();
          if (!text) continue;
          const css = getComputedStyle(n);
          if (Number(css.opacity) < 1) continue;
          const layers = [];
          let p = n;
          while (p) {
            const c = rgb(getComputedStyle(p).backgroundColor);
            layers.push(c);
            if (c[3] === 1) break;
            p = p.parentElement;
          }
          let bg = [11, 18, 32];
          for (const c of layers.reverse()) {
            const a = c[3] ?? 1;
            bg = bg.map((x, i) => c[i] * a + x * (1 - a));
          }
          const fg = rgb(css.color);
          const a = fg[3] ?? 1;
          const actual = fg.map((x, i) => (i < 3 ? x * a + bg[i] * (1 - a) : x));
          const l1 = lum(actual);
          const l2 = lum(bg);
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          const size = parseFloat(css.fontSize);
          const large = size >= 24 || (size >= 18.66 && Number(css.fontWeight) >= 700);
          if (ratio < (large ? 3 : 4.5)) {
            bad.push({text: text.slice(0, 60), cls: String(n.className || ''), ratio: +ratio.toFixed(2), color: css.color, bg});
          }
        }
        return bad;
      }, scopeSelector);

    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
      localStorage.setItem('theme', 'dark');
    });
    await page.waitForTimeout(450);
    assert.deepEqual(await darkContrastAudit('#dialog'), [], 'Dialog Xuất đề Dark Mode phải đạt tương phản >= 4.5:1');
    await page.click('#dialog [data-action="close"]');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.click('[data-action="menu"][data-menu="view"]');
    await page.click('.document-menu [data-action="matrix"]');
    await page.waitForSelector('#dialog[open] #matrix-form');
    assert.deepEqual(await darkContrastAudit('#dialog'), [], 'Dialog Ma trận Dark Mode phải đạt tương phản >= 4.5:1');
    await page.click('#dialog [data-action="close"]');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await q1Card.locator('[data-action="quick-table"]').click();
    await page.waitForSelector('#dialog[open] #table-form');
    assert.deepEqual(await darkContrastAudit('#dialog'), [], 'Dialog Bảng ảnh Dark Mode phải đạt tương phản >= 4.5:1');
    await page.click('#dialog [data-action="close"]');

    assert.deepEqual(pageErrors, [], `Không được có pageerror JS: ${pageErrors.join(' | ')}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.stop();
    }
    await rm(dataDir, {recursive: true, force: true}).catch(() => {});
  }
});

function windowHeightFallback(h) {
  return h;
}
