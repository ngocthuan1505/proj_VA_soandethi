import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {essaySample} from '../assets/ui/reference.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 9 Chrome + FastAPI: nút Điều chỉnh barem & dấu phẩy 1,75 điểm, font Times New Roman ở .version-text, Ctrl+H tách dòng kết quả & mục lục dùng (đ)', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r9-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = essaySample([]);
    seedExam.id = 'exam-r9-1';
    seedExam.fullExam = true;
    seedExam.questions[0].points = 1.75;
    seedExam.questions[0].rubric = [
      {text: 'Giải đúng phương trình bậc nhất', points: 0.75},
      {text: 'Phân tích đa thức thành nhân tử', points: 0.5},
      {text: 'Kết luận đầy đủ hai nghiệm', points: 0.5},
    ];
    seedExam.quote = {
      text: 'Thầy cô đối chiếu phần tắc nghẽn trong ngữ liệu.',
      chosen: 'var-r9',
      versions: [
        {
          id: 'var-r9',
          label: 'Bản đối chiếu Vòng 9',
          text: 'Thầy cô đối chiếu phần tắc đường trong ngữ liệu.',
          location: 'Tư liệu R9',
          external: false,
        },
      ],
    };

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
    await page.locator('#marking-guide').waitFor({state: 'visible'});

    // 4. Rút gọn nhãn điểm ở mục lục trái: dùng "(1,75đ)" thay cho "(1,75 điểm)"
    const outlineFirst = (await page.locator('.sidebar .outline-item .outline-title').first().innerText()).trim();
    assert.ok(outlineFirst.startsWith('Bài 1 (1,75đ) ·'), `Nhãn mục lục phải bắt đầu bằng "Bài 1 (1,75đ) ·", nhận: ${outlineFirst}`);

    // 1. Khôi phục nút "Điều chỉnh barem", chuẩn hóa "(1,75 điểm)" & kiểm .continuation-label sạch
    const guideAudit = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.page-rubric-table td.rubric-label')].map((td) => td.textContent.trim());
      const contLabels = [...document.querySelectorAll('.page-rubric-table td.continuation-label')].map((td) => td.textContent.trim());
      const rubricBtns = [...document.querySelectorAll('.page-rubric-table button[data-action="rubric"]')].map((btn) => btn.textContent.trim());
      return {labels, contLabels, rubricBtns};
    });
    assert.ok(guideAudit.labels.some((t) => t.includes('1,75 điểm')), `Cột 1 phải hiển thị 1,75 điểm: ${JSON.stringify(guideAudit.labels)}`);
    assert.ok(guideAudit.contLabels.length >= 1, 'Phải có các dòng .continuation-label trong bảng barem');
    assert.equal(guideAudit.contLabels.some((t) => t.includes('Điều chỉnh barem') || t.includes('Sửa lời giải')), false, `Nhãn tiếp nối trang không được dính chữ nút: ${JSON.stringify(guideAudit.contLabels)}`);
    assert.ok(guideAudit.rubricBtns.length >= 1 && guideAudit.rubricBtns.every((t) => t === 'Điều chỉnh barem'), `Các nút phải mang nhãn "Điều chỉnh barem": ${JSON.stringify(guideAudit.rubricBtns)}`);

    // Sửa điểm bước lệch tổng trên .rubric-point-input -> toast hiển thị "1,75 điểm"
    const q1Id = seedExam.questions[0].id;
    const firstStepInput = page.locator(`.rubric-point-input[data-rubric-point="${q1Id}"][data-index="0"]`);
    await firstStepInput.scrollIntoViewIfNeeded();
    await firstStepInput.fill('1.5');
    await firstStepInput.evaluate((el) => el.dispatchEvent(new Event('change', {bubbles: true})));
    await page.locator('#toast.show').waitFor({state: 'visible'});
    const toastText = (await page.locator('#toast').innerText()).trim();
    assert.ok(toastText.includes('1,75 điểm'), `Toast lệch tổng phải dùng dấu phẩy "1,75 điểm", nhận: ${toastText}`);

    // Bấm ngay nút "Điều chỉnh barem" trong bảng Hướng dẫn chấm -> mở #rubric-form, lưu bước 0.75 / 0.5 / 0.5 = 1.75 & bền qua reload()
    await page.locator(`.page-rubric-table button[data-action="rubric"][data-id="${q1Id}"]`).click();
    await page.locator('#rubric-form').waitFor({state: 'visible'});
    const stepTextInputs = page.locator('#rubric-form [name="rubric-text"]');
    const stepPointInputs = page.locator('#rubric-form [name="rubric-step-points"]');
    await stepTextInputs.nth(0).fill('Bước 1 R9');
    await stepPointInputs.nth(0).fill('0.75');
    await stepPointInputs.nth(1).fill('0.5');
    await stepPointInputs.nth(2).fill('0.5');
    await page.locator('#rubric-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#marking-guide').waitFor({state: 'visible'});
    const kvAfter = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    const q1After = kvAfter.value.exams[0].questions[0];
    assert.equal(q1After.points, 1.75);
    assert.deepEqual(
      q1After.rubric.map((r) => r.points),
      [0.75, 0.5, 0.5],
    );
    assert.equal(q1After.rubric[0].text, 'Bước 1 R9');

    // Kiểm tra nút Điều chỉnh barem vẫn còn sau inlineAnswers + reload
    assert.equal(
      await page.locator(`.page-rubric-table button[data-action="rubric"][data-id="${q1Id}"]`).innerText(),
      'Điều chỉnh barem',
    );

    // 2. Font .version-text trong Đối chiếu đoạn trích dùng var(--font-paper) (Times New Roman, không Georgia)
    await page.locator('.menubar [data-menu="insert"]').click();
    await page.locator('.floating-panel [data-action="quotes"]').click();
    await page.locator('.version-text').first().waitFor({state: 'visible'});
    const versionFont = await page.locator('.version-text').first().evaluate((el) => getComputedStyle(el).fontFamily);
    assert.match(versionFont, /Times New Roman/i, `.version-text phải dùng Times New Roman, nhận: ${versionFont}`);
    assert.equal(/Georgia/i.test(versionFont), false, `.version-text không được dùng Georgia: ${versionFont}`);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Ctrl+H #find-results button dùng flex + gap và tách rõ chữ giữa b, span, small
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Control+h');
    await page.locator('.studio-find').waitFor({state: 'visible'});
    await page.locator('#find-query').fill('phương trình');
    await page.locator('#find-results button').first().waitFor({state: 'visible'});
    const findAudit = await page.evaluate(() => {
      const btn = document.querySelector('#find-results button');
      const css = getComputedStyle(btn);
      const bEl = btn.querySelector('b');
      const spanEl = btn.querySelector('span');
      const smallEl = btn.querySelector('small');
      return {
        display: css.display,
        columnGap: parseFloat(css.columnGap || css.gap || '0') || 0,
        innerText: btn.innerText.replace(/\s+/g, ' ').trim(),
        bText: bEl?.textContent?.trim() || '',
        spanText: spanEl?.textContent?.trim() || '',
        smallText: smallEl?.textContent?.trim() || '',
      };
    });
    assert.equal(findAudit.display, 'flex');
    assert.ok(findAudit.columnGap >= 4, `Khoảng cách giữa các cột trong #find-results button phải >= 4px: ${findAudit.columnGap}`);
    assert.ok(
      findAudit.innerText.includes(`${findAudit.bText} `) && findAudit.innerText.includes(` ${findAudit.smallText}`),
      `Nhãn câu, snippet và chỉ số hit phải tách rõ khoảng trắng: ${JSON.stringify(findAudit)}`,
    );

    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
    }
  }
});
