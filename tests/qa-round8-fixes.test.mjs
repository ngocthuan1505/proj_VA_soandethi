import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {approveQuestion, blank} from '../core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 8 Chrome + FastAPI: NFD diffText không tách dấu, xóa trắng tiêu đề có báo lỗi, bấm 1 lần sửa bước gõ ngay & OCR offline highlight nút nhập tay', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r8-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r8-1';
    seedExam.title = 'Đề kiểm thử Vòng 8';
    seedExam.grade = '9';
    seedExam.minutes = 45;
    seedExam.quote = {
      text: 'Góp phần tắc nghẽn giao thông đô thị.',
      chosen: 'var-nfd',
      versions: [
        {
          id: 'var-nfd',
          label: 'Bản dùng dấu tổ hợp NFD',
          text: 'Go\u0301p pha\u0302\u0300n ta\u0306\u0301c nghe\u0303n pho\u0302\u0301 lo\u031b\u0301n.',
          location: 'Ngữ liệu NFD R8',
          external: false,
        },
      ],
    };

    const q1 = {
      id: 'r8-q1',
      v: 1,
      type: 'mcq',
      stem: 'Giải phương trình $x + 2 = 5$.',
      options: ['1', '2', '3', '4'],
      answer: 2,
      answerKnown: true,
      explanation: 'Chuyển vế ta được $x = 3$.',
      solutionSteps: ['Chuyển $2$ sang vế phải: $x = 5 - 2$.', 'Kết luận $x = 3$.'],
      topic: 'Phương trình',
      level: 0,
      points: 5,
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
    await page.locator('.header-title').waitFor({state: 'visible'});

    // 1. NFD tiếng Việt trong diffText / Đối chiếu đoạn trích không cắt rời dấu tổ hợp
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.floating-panel [data-action="quotes"]').click();
    await page.locator('.version-text').first().waitFor({state: 'visible'});
    const diffAudit = await page.evaluate(() => {
      const vt = document.querySelector('.version-text');
      const html = vt?.innerHTML || '';
      const marks = [...(vt?.querySelectorAll('mark') || [])].map((m) => m.textContent || '');
      const hasCombiningMarks = /[\u0300-\u036f]/.test(vt?.textContent || '');
      return {html, marks, text: vt?.textContent || '', hasCombiningMarks};
    });
    assert.equal(diffAudit.hasCombiningMarks, false, `Phải chuẩn hóa NFC, nhận: ${diffAudit.text}`);
    assert.ok(
      !diffAudit.marks.some((m) => m === 'n' || m === 'c' || m === 'p' || m.length === 1 && /[\p{L}\p{M}]/u.test(m)),
      `Không được tách dấu thành token chữ 1 ký tự trong <mark>: ${JSON.stringify(diffAudit)}`,
    );
    assert.ok(diffAudit.marks.includes('phố') && diffAudit.marks.includes('lớn'), `Từ khác biệt NFD phải được giữ nguyên cả từ: ${diffAudit.html}`);
    assert.ok(!diffAudit.marks.includes('Góp') && !diffAudit.marks.includes('phần') && !diffAudit.marks.includes('tắc'), `Từ giống nhau dùng NFD không được tô <mark>: ${diffAudit.html}`);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 2. Xóa trắng .header-title: giữ rỗng + aria-invalid trong 600ms, blur hoặc change mới khôi phục & báo toast rõ
    const hdrTitle = page.locator('.header-title');
    await hdrTitle.click();
    await hdrTitle.fill('');
    await page.waitForTimeout(600);
    const duringEdit = await page.evaluate(() => {
      const el = document.querySelector('.header-title');
      const status = document.querySelector('[data-save-status]')?.textContent?.trim() || '';
      return {
        value: el?.value,
        ariaInvalid: el?.getAttribute('aria-invalid'),
        status,
        focused: document.activeElement === el,
      };
    });
    assert.equal(duringEdit.focused, true);
    assert.equal(duringEdit.value, '');
    assert.equal(duringEdit.ariaInvalid, 'true');
    assert.equal(duringEdit.status, 'Nhập tên đề thi…');

    // Blur khỏi .header-title -> khôi phục tên cũ ở cả header và paper + hiện toast
    await page.locator('.paper-section').click();
    await page.locator('#toast.show').waitFor({state: 'visible'});
    const afterBlur = await page.evaluate(() => ({
      toast: document.getElementById('toast')?.textContent?.trim() || '',
      hdrVal: document.querySelector('.header-title')?.value,
      paperVal: document.querySelector('.paper [data-exam-field="title"]')?.value,
      hdrInvalid: document.querySelector('.header-title')?.getAttribute('aria-invalid'),
    }));
    assert.ok(afterBlur.toast.includes('Tên đề thi không được để trống'), `Toast nhận được: ${afterBlur.toast}`);
    assert.equal(afterBlur.hdrVal, 'Đề kiểm thử Vòng 8');
    assert.equal(afterBlur.paperVal, 'Đề kiểm thử Vòng 8');
    assert.equal(afterBlur.hdrInvalid, null);

    // Test thêm nhánh dispatch change trực tiếp khi xóa trắng .header-title đang focus
    await hdrTitle.click();
    await hdrTitle.fill('   ');
    await hdrTitle.evaluate((el) => el.dispatchEvent(new Event('change', {bubbles: true})));
    await page.locator('#toast.show').waitFor({state: 'visible'});
    assert.equal(await hdrTitle.inputValue(), 'Đề kiểm thử Vòng 8');
    assert.equal(await hdrTitle.getAttribute('aria-invalid'), null);

    // 3. Bấm 1 lần button[data-action="toggle-steps-edit"] mount .tiptap, focus sẵn trong .tiptap & gõ lưu bền
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    const q1Area = page.locator('#q-r8-q1 .answer-area');
    await q1Area.scrollIntoViewIfNeeded();
    await q1Area.locator('[data-mode="steps"]').click();
    await q1Area.locator('.solution-steps-view .solution-steps-list li').first().waitFor({state: 'visible'});

    await q1Area.locator('button[data-action="toggle-steps-edit"]').click();
    await q1Area.locator('[data-rich-field="solutionSteps"] .tiptap').waitFor({state: 'visible'});
    await page.waitForFunction(() => Boolean(document.activeElement?.closest?.('#q-r8-q1 [data-rich-field="solutionSteps"] .tiptap')));
    await page.keyboard.press('Enter');
    await page.keyboard.type('Bước mới Round 8');
    await q1Area.locator('[data-action="close-steps-edit"]').click();
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    const kvAfterSteps = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    const savedSteps = kvAfterSteps.value.exams[0].questions[0].solutionSteps || [];
    assert.ok(savedSteps.some((s) => s.includes('Bước mới Round 8')), `Chưa lưu bước mới: ${JSON.stringify(savedSteps)}`);

    // Kiểm tra toggle-solution-edit cũng mount & focus ngay vào .tiptap chỉ với 1 click
    await q1Area.locator('[data-mode="short"]').click();
    await q1Area.locator('button[data-action="toggle-solution-edit"]').click();
    await q1Area.locator('[data-rich-field="explanation"] .tiptap').waitFor({state: 'visible'});
    await page.waitForFunction(() => Boolean(document.activeElement?.closest?.('#q-r8-q1 [data-rich-field="explanation"] .tiptap')));
    await q1Area.locator('[data-action="close-solution-edit"]').click();

    // 4. Upload ảnh scan khi không có AI key -> hiện [data-ocr-offline-hint] & [data-action="save-source-original"].primary
    await page.locator('.menubar [data-menu="file"]').click();
    await page.locator('.floating-panel [data-action="import-doc"]').click();
    await page.locator('#mvp-file').waitFor({state: 'visible'});
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    await page.locator('#mvp-file').setInputFiles({
      name: 'scan-r8.png',
      mimeType: 'image/png',
      buffer: pngBytes,
    });
    await page.locator('#source-ocr-form').waitFor({state: 'visible'});
    const ocrAudit = await page.evaluate(() => ({
      hintText: document.querySelector('#source-ocr-form [data-ocr-offline-hint]')?.textContent?.trim() || '',
      saveOrigPrimary: Boolean(document.querySelector('#source-ocr-form [data-action="save-source-original"].primary')),
      geminiPrimary: Boolean(document.querySelector('#source-ocr-form button[type="submit"].primary')),
    }));
    assert.ok(ocrAudit.hintText.includes('Lưu bản gốc và nhập chữ'), `Thiếu [data-ocr-offline-hint]: ${ocrAudit.hintText}`);
    assert.equal(ocrAudit.saveOrigPrimary, true, 'Nút Lưu bản gốc phải có class primary khi chưa nối AI');
    assert.equal(ocrAudit.geminiPrimary, false, 'Nút Đọc bằng Gemini không được mang class primary khi chưa nối AI');

    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
    }
  }
});
