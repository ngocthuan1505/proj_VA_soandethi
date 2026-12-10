import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank, commit, undo, redo, exportHTML} from '../core.js';
import {auditExportOutputByRole} from '../mvp.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 24 Unit: undo/redo xóa thuộc tính mới thêm sau snapshot và exportHTML tôn trọng layout & pageBreak', () => {
  const ex = blank('Toán');
  ex.id = 'exam-r24-unit';
  ex.questions = [
    {
      id: 'q1',
      v: 1,
      type: 'mcq',
      topic: 'Hàm số',
      level: 0,
      points: 5,
      stem: 'Câu 1 thử nghiệm $y = x$.',
      options: ['1', '2', '3', '4'],
      answer: 0,
      answerKnown: true,
      explanation: 'Giải thích câu 1 bí mật.',
      pageBreak: true,
    },
    {
      id: 'q2',
      v: 1,
      type: 'mcq',
      topic: 'Hàm số',
      level: 0,
      points: 5,
      stem: 'Câu 2 thử nghiệm $y = 2x$.',
      options: ['2', '4', '6', '8'],
      answer: 0,
      answerKnown: true,
      explanation: 'Giải thích câu 2 bí mật.',
      pageBreak: true,
    },
  ];

  // 1. Snapshot trước khi thêm documentTypography / paperTextOverrides / audio -> undo phải xóa sạch các key mới
  commit(ex, 'Thêm định dạng toàn đề', target => {
    target.documentTypography = {fontWeight: 'bold', fontSize: 17};
    target.paperTextOverrides = {heading: 'ĐỀ TEST'};
    target.audio = {fileId: 'aud-1', filename: 'a.mp3', maxPlays: 2};
  });
  assert.ok(ex.documentTypography && ex.paperTextOverrides && ex.audio);
  const prevHistoryRef = ex.history;
  const prevUndoRef = ex.undo;
  const prevRedoRef = ex.redo;

  assert.equal(undo(ex), true);
  assert.equal('documentTypography' in ex, false);
  assert.equal('paperTextOverrides' in ex, false);
  assert.equal('audio' in ex, false);
  assert.equal(ex.history, prevHistoryRef);
  assert.equal(ex.undo, prevUndoRef);
  assert.equal(ex.redo, prevRedoRef);

  assert.equal(redo(ex), true);
  assert.deepEqual(ex.documentTypography, {fontWeight: 'bold', fontSize: 17});
  assert.deepEqual(ex.paperTextOverrides, {heading: 'ĐỀ TEST'});
  assert.equal(ex.audio.fileId, 'aud-1');

  // 2. exportHTML mặc định giữ đúng @page{size:A4;margin:20mm 18mm 20mm 28mm}
  const defaultEx = structuredClone(ex);
  delete defaultEx.layout;
  const defaultHtml = exportHTML(defaultEx, false);
  assert.match(defaultHtml, /@page\{size:A4;margin:20mm 18mm 20mm 28mm\}/);

  // exportHTML với layout tùy chỉnh (A5, landscape, 12mm, #fffdf5, Arial, 14pt, 1.4, 1 cột) & pageBreak chỉ áp dụng i > 0
  ex.layout = {
    paperSize: 'A5',
    orientation: 'landscape',
    marginTop: 12,
    marginRight: 12,
    marginBottom: 12,
    marginLeft: 12,
    pageColor: '#fffdf5',
    font: 'Arial',
    fontSize: 14,
    lineHeight: 1.4,
    mcqColumns: 1,
  };
  const customStudentHtml = exportHTML(ex, false);
  assert.match(customStudentHtml, /@page\{size:A5 landscape;margin:12mm 12mm 12mm 12mm\}/);
  assert.match(customStudentHtml, /background:#fffdf5;/);
  assert.match(customStudentHtml, /font:14pt\/1\.4 "Arial",Times,serif;/);
  assert.match(customStudentHtml, /\.options\{display:grid;grid-template-columns:1fr;/);

  const sections = customStudentHtml.match(/<section[^>]*>/g) || [];
  assert.equal(sections.length, 2);
  assert.equal(sections[0], '<section>');
  assert.equal(sections[1], '<section style="break-before:page">');

  const auditStudent = auditExportOutputByRole(customStudentHtml, ex, {role: 'student', kind: 'exam'});
  assert.equal(auditStudent.ok, true, `Bản học sinh không được lọt lời giải: ${JSON.stringify(auditStudent)}`);
  const customTeacherHtml = exportHTML(ex, true);
  assert.match(customTeacherHtml, /Giải thích câu 1 bí mật/);
  const auditTeacher = auditExportOutputByRole(customTeacherHtml, ex, {role: 'teacher', kind: 'exam'});
  assert.equal(auditTeacher.ok, true, `Bản giáo viên không đạt audit: ${JSON.stringify(auditTeacher)}`);
});

test('Round 24 Chrome + FastAPI: click .q-label chọn câu & chặn page-break Câu 1, Ctrl+A->Ctrl+B->Esc->blur->Ctrl+Z, toolbar 1280px & menu 390px Dark', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r24-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r24-e2e';
    seedExam.title = 'Đề kiểm thử Vòng 24';
    seedExam.grade = '11';
    seedExam.minutes = 45;
    seedExam.matrix = [{topic: 'Hàm số', type: 'mcq', pointsQ4: 40, targets: [2, 0, 0, 0]}];
    seedExam.questions = [
      {
        id: 'q-r24-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 5,
        stem: 'Tìm giá trị lớn nhất của $f(x) = x + 1$ trên $[0; 2]$.',
        options: ['3', '2', '1', '0'],
        answer: 0,
        answerKnown: true,
        explanation: 'Tại $x = 2$, $f(2) = 3$.',
      },
      {
        id: 'q-r24-2',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 5,
        stem: 'Tìm giá trị nhỏ nhất của $g(x) = x^2$ trên $\\mathbb{R}$.',
        options: ['0', '1', '-1', '2'],
        answer: 0,
        answerKnown: true,
        explanation: 'Vì $x^2 \\ge 0$ nên giá trị nhỏ nhất bằng $0$.',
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
          teachingMatrices: [],
        },
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').nth(1).waitFor({state: 'visible', timeout: 10000});

    // 1. Ở 1280x720: hai lệnh danh sách có chỗ mở khi tờ đề thu hẹp thanh công cụ.
    const toolbarAudit1280 = await page.evaluate(() => {
      const bullet = document.querySelector('.editor-toolbar [data-action="bullet-list"]');
      const numbered = document.querySelector('.editor-toolbar [data-action="number-list"]');
      return {
        bulletExists: Boolean(bullet),
        bulletHiddenAttr: bullet?.getAttribute('data-priority-hidden') || '',
        bulletVisible: Boolean(bullet && bullet.getBoundingClientRect().width > 0 && getComputedStyle(bullet).display !== 'none'),
        numberedExists: Boolean(numbered),
        numberedHiddenAttr: numbered?.getAttribute('data-priority-hidden') || '',
        numberedVisible: Boolean(numbered && numbered.getBoundingClientRect().width > 0 && getComputedStyle(numbered).display !== 'none'),
      };
    });
    assert.equal(toolbarAudit1280.bulletExists, true);
    assert.equal(toolbarAudit1280.numberedExists, true);
    const hiddenListActions = [
      ['Danh sách dấu đầu dòng', toolbarAudit1280.bulletHiddenAttr, toolbarAudit1280.bulletVisible],
      ['Danh sách đánh số', toolbarAudit1280.numberedHiddenAttr, toolbarAudit1280.numberedVisible],
    ].filter(([, hidden, visible]) => hidden === 'toolbar' || !visible);
    if (hiddenListActions.length) {
      await page.locator('.editor-toolbar [data-priority-more="toolbar"]').click();
      for (const [label] of hiddenListActions) {
        await page.locator('.priority-more-popover').getByRole('menuitem', {name: label}).waitFor({state: 'visible'});
      }
      await page.keyboard.press('Escape');
    }

    // 2. Bấm .q-label Câu 2 -> đổi ngắt trang thành công; bấm .q-label Câu 1 -> bấm page-break bị chặn thân thiện với 0 console.error
    await page.locator('#q-q-r24-2 .q-label').click();
    assert.equal(await page.locator('#q-q-r24-2').evaluate(el => el.classList.contains('selected')), true);
    await page.locator('.menubar [data-menu="insert"]').click();
    await page.locator('.document-menu [data-action="page-break"]').click();
    await page.waitForFunction(() => /ngắt trang trước Câu 2/i.test(document.getElementById('toast')?.textContent || ''));

    await page.locator('#q-q-r24-1 .q-label').click();
    assert.equal(await page.locator('#q-q-r24-1').evaluate(el => el.classList.contains('selected')), true);
    await page.locator('.menubar [data-menu="insert"]').click();
    await page.locator('.document-menu [data-action="page-break"]').click();
    await page.waitForFunction(() => /Câu 1 đã ở trang đầu tiên/i.test(document.getElementById('toast')?.textContent || ''));
    assert.deepEqual(consoleErrors, [], 'Lỗi chặn page-break Câu 1 không được tạo console.error');

    // 3. Ctrl+A -> Ctrl+B -> Esc -> blur -> Ctrl+Z phải xóa sạch documentTypography & khôi phục định dạng
    await page.locator('#q-q-r24-1 .stem-editor .tiptap').click();
    await page.keyboard.press('Control+a');
    await page.waitForFunction(() => document.querySelectorAll('.paper.document-selection').length === 1);
    await page.keyboard.press('Control+b');
    await page.waitForFunction(() => document.querySelectorAll('.stem-editor .tiptap strong').length >= 2);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('.paper.document-selection').length === 0);
    await page.evaluate(() => {
      document.activeElement?.blur?.();
    });
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('.stem-editor .tiptap strong').length === 0);
    await page.waitForTimeout(300);
    const kvAfterUndo = await (await fetch(`${base}/api/kv?key=state`)).json();
    const curExamAfterUndo = kvAfterUndo.value.exams.find(x => x.id === seedExam.id);
    assert.equal('documentTypography' in curExamAfterUndo, false);
    assert.equal('paperTextOverrides' in curExamAfterUndo, false);

    // 4. Mobile 390x844 Dark Mode: menu ⋮ mở Thiết lập trang & Đối chiếu đoạn trích, Ctrl+K có 3 lối vào mới, overflowX=false
    await page.locator('[data-theme-toggle]').click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(150);

    const openMobileInsertMenu = async () => {
      const directInsert = page.locator('.editor-toolbar [data-action="menu"][data-menu="insert"]:visible');
      if (await directInsert.count()) {
        await directInsert.first().click();
      } else {
        await page.locator('.editor-toolbar .priority-more-toolbar-btn').click();
        await page.locator('.priority-more-popover .priority-more-item').filter({hasText: 'Thêm công cụ'}).click();
      }
      await page.locator('.studio-insert-menu').waitFor({state: 'visible'});
    };

    await openMobileInsertMenu();
    const menuText = await page.locator('.studio-insert-menu').innerText();
    assert.match(menuText, /Thiết lập trang \(bố cục\)/);
    assert.match(menuText, /Đối chiếu đoạn trích/);
    assert.match(menuText, /Rút trích đề thi/);

    await page.locator('.studio-insert-menu [data-action="studio-layout"]').click();
    await page.locator('#dialog[open] #studio-layout-form').waitFor({state: 'visible'});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await openMobileInsertMenu();
    await page.locator('.studio-insert-menu [data-action="quotes"]').click();
    await page.locator('#dialog[open]').waitFor({state: 'visible'});
    assert.match(await page.locator('#dialog-title').innerText(), /Tìm nguồn & đối chiếu đoạn trích/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Ctrl+K bảng lệnh nhanh chứa 3 mục mới
    await page.keyboard.press('Control+k');
    await page.locator('#mach-command-palette-input').waitFor({state: 'visible'});
    const cmdText = await page.locator('#mach-command-palette-list').innerText();
    assert.match(cmdText, /Thiết lập trang/);
    assert.match(cmdText, /Đối chiếu đoạn trích/);
    assert.match(cmdText, /Rút trích đề thi/);
    await page.keyboard.press('Escape');

    assert.deepEqual(consoleErrors, []);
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
