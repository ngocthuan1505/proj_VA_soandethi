import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 20 Chrome + FastAPI: validation không console.error, jump-first-review, nhãn choiceGroup & toast hạ duyệt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r20-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const q1 = {
      id: 'q-r20-1',
      v: 1,
      type: 'mcq',
      topic: 'Phần chung',
      level: 0,
      points: 2.5,
      stem: 'Câu 1 phần chung: Giá trị của $2 + 3$ là?',
      options: ['5', '4', '6', '7'],
      answer: 0,
      answerKnown: true,
      explanation: '$2 + 3 = 5$.',
      check: {version: 1, status: 'consistent', problems: []},
    };
    const q2 = {
      id: 'q-r20-2',
      v: 1,
      type: 'mcq',
      topic: 'Thuật toán',
      choiceGroup: 'Tự chọn A',
      level: 1,
      points: 2.5,
      stem: 'Câu 2 nhánh Tự chọn A: Độ phức tạp tìm kiếm nhị phân?',
      options: ['O(log n)', 'O(n)', 'O(1)', 'O(n^2)'],
      answer: 0,
      answerKnown: true,
      explanation: 'Mỗi bước chia đôi.',
      check: {version: 1, status: 'consistent', problems: []},
    };
    const q3 = {
      id: 'q-r20-3',
      v: 1,
      type: 'essay',
      topic: 'CSDL',
      choiceGroup: 'Tự chọn B',
      level: 2,
      points: 2.5,
      stem: 'Câu 3 nhánh Tự chọn B: Trình bày khóa chính và khóa ngoại.',
      options: [],
      answer: null,
      answerKnown: false,
      rubric: [{text: 'Nêu đúng định nghĩa', points: 2.5}],
    };
    approveQuestion(q1);

    const seedExam = blank('Tin học');
    seedExam.id = 'exam-r20-1';
    seedExam.title = 'Đề kiểm thử Vòng 20 nhiều định hướng';
    seedExam.grade = '12';
    seedExam.minutes = 45;
    seedExam.questions = [q1, q2, q3];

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
        },
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});

    // 1. Kiểm tra nhãn choiceGroup trên Canvas (pill) & Mục lục
    const trackAuditStudent = await page.evaluate(() => ({
      pills: [...document.querySelectorAll('.paper .q-choice-track-pill')].map(el => ({
        track: el.dataset.choiceTrack,
        text: el.textContent.trim(),
      })),
      outlineTitles: [...document.querySelectorAll('.outline-item .outline-title')].map(el => el.textContent.trim()),
    }));
    assert.deepEqual(
      trackAuditStudent.pills.map(p => p.text),
      ['Phần chung', 'Hướng: Tự chọn A', 'Hướng: Tự chọn B'],
    );
    assert.equal(trackAuditStudent.pills[0].track, 'common');
    assert.equal(trackAuditStudent.pills[1].track, 'Tự chọn A');
    assert.equal(trackAuditStudent.pills[2].track, 'Tự chọn B');
    assert.equal(/\[Tự chọn/.test(trackAuditStudent.outlineTitles[0]), false, 'Phần chung không thêm ngoặc nhánh ở Mục lục');
    assert.match(trackAuditStudent.outlineTitles[1], /\[Tự chọn A\]/);
    assert.match(trackAuditStudent.outlineTitles[2], /\[Tự chọn B\]/);

    // 2. Bật chế độ Đáp án & Rà soát: hiện matrix badge hướng + nút jump-first-review
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('[data-teacher-mode-bar]').waitFor({state: 'visible'});

    const matrixBarTexts = await page.evaluate(() =>
      [...document.querySelectorAll('[data-q-matrix-bar]')].map(el => el.textContent),
    );
    assert.match(matrixBarTexts[0], /Phần chung/);
    assert.match(matrixBarTexts[1], /Hướng: Tự chọn A/);
    assert.match(matrixBarTexts[2], /Hướng: Tự chọn B/);

    // Câu 1 đã duyệt, Câu 2 chưa duyệt -> bấm Mở câu cần rà đầu tiên nhảy thẳng tới Câu 2 & focus editor
    const jumpBtn = page.locator('[data-teacher-mode-bar] .teacher-mode-bar-actions [data-action="jump-first-review"]');
    await jumpBtn.waitFor({state: 'visible'});
    await jumpBtn.click();
    await page.waitForFunction(() => {
      const q2El = document.getElementById('q-q-r20-2');
      return q2El?.classList.contains('selected') && q2El.contains(document.activeElement);
    }, {timeout: 4000});

    // 3. Mở #figure-form trên Câu 3 & nộp {invalid json -> #figure-error báo lỗi rõ & 0 console.error
    await page.locator('.menubar .menu-button[data-menu="insert"]').click();
    await page.locator('.studio-insert-menu [data-action="geometry"]').click();
    await page.locator('#figure-form').waitFor({state: 'visible'});
    await page.locator('#figure-form .figure-advanced summary').click();
    await page.locator('#figure-spec').fill('{invalid json');
    await page.locator('#figure-form button[type="submit"]').click();
    await page.waitForFunction(() => /JSON|ngoặc/.test(document.getElementById('figure-error')?.textContent || ''));
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('dialog')?.open)), true);
    assert.deepEqual(consoleErrors, [], 'Lỗi JSON #figure-form không được ghi console.error');
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Kiểm tra thêm validation action throw từ workbench (ask-formula-ai hoặc undo-ai) cũng không log console.error
    const noTargetToast = await page.evaluate(async () => {
      // Đóng selection rồi bấm geometry trên trạng thái không hợp lệ thông qua clone giả không id
      const btn = document.createElement('button');
      btn.dataset.action = 'clone-exam-target';
      btn.dataset.id = 'exam-khong-ton-tai';
      document.body.append(btn);
      btn.click();
      await new Promise(r => setTimeout(r, 80));
      const msg = document.getElementById('toast')?.textContent || '';
      btn.remove();
      return msg;
    });
    assert.match(noTargetToast, /Không tìm thấy đề cần nhân bản/);
    assert.deepEqual(consoleErrors, [], 'Validation ở click handler không được ghi console.error');

    // 4. Sửa thân Câu 1 (đang duyệt) -> toast báo chuyển về chờ rà soát · Ctrl+Z để hoàn tác
    const q1Editor = page.locator('#q-q-r20-1 [data-rich-field="stem"] .tiptap, #q-q-r20-1 textarea.stem').first();
    await q1Editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' (đã chỉnh)');
    await page.locator('body').click({position: {x: 10, y: 10}});
    await page.waitForFunction(
      () => /chuyển về chờ rà soát · Ctrl\+Z/.test(document.getElementById('toast')?.textContent || ''),
      {timeout: 5000},
    );
    const toastText = await page.locator('#toast').textContent();
    assert.match(toastText, /Câu 1 vừa chỉnh sửa nên đã chuyển về chờ rà soát · Ctrl\+Z để hoàn tác/);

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
