import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {documentPlain} from '../assets/ui/rich-document.js';
import {renderQuestionBankItemsHTML} from '../assets/ui/vip-tools.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 16 Unit: renderQuestionBankItemsHTML hiển thị bảng richDoc và nhãn a)b)c)d) cho Đúng–Sai', () => {
  const tableDoc = {
    type: 'doc',
    content: [
      {type: 'paragraph', content: [{type: 'text', text: 'Cho hàm số $y = 2x + 1$ theo bảng:'}]},
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {type: 'tableHeader', content: [{type: 'paragraph', content: [{type: 'text', text: 'x'}]}]},
              {type: 'tableHeader', content: [{type: 'paragraph', content: [{type: 'text', text: '1'}]}]},
            ],
          },
          {
            type: 'tableRow',
            content: [
              {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'y'}]}]},
              {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '3'}]}]},
            ],
          },
        ],
      },
    ],
  };

  const html = renderQuestionBankItemsHTML([
    {
      id: 'qb-r16-tbl',
      subject: 'Toán',
      grade: '9',
      topic: 'Hàm số bậc nhất',
      qtype: 'essay',
      level: 1,
      points_real: 2.5,
      question: {
        id: 'orig-tbl',
        type: 'essay',
        stem: documentPlain(tableDoc),
        richDoc: tableDoc,
        options: [],
      },
    },
    {
      id: 'qb-r16-tf',
      subject: 'Toán',
      grade: '12',
      topic: 'Đúng sai',
      qtype: 'truefalse',
      level: 0,
      points_real: 1,
      question: {
        id: 'orig-tf',
        type: 'truefalse',
        stem: 'Xét các mệnh đề sau:',
        options: ['Ý 1', 'Ý 2', 'Ý 3', 'Ý 4'],
      },
    },
  ]);

  assert.match(html, /<div class="qbank-stem read-formula">[\s\S]*<table>[\s\S]*<th>.*x.*<\/th>/);
  assert.equal(html.includes('x | 1'), false);
  assert.ok(html.includes('<b>a)</b>') && html.includes('<b>d)</b>'));
  assert.equal(html.includes('<b>A.</b>'), false);
});

test('Round 16 Chrome + FastAPI: Bảng Ngân hàng câu hỏi, không rớt phím ở .rich-pending/vượt 1200ms & sạch console.error ở #rubric-form', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r16-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r16-1';
    seedExam.title = 'Đề kiểm thử Vòng 16';
    seedExam.grade = '9';
    seedExam.minutes = 45;

    const essayRichDoc = {
      type: 'doc',
      content: [
        {type: 'paragraph', content: [{type: 'text', text: 'Cho hàm số $y = 2x + 1$ theo bảng giá trị:'}]},
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {type: 'tableHeader', content: [{type: 'paragraph', content: [{type: 'text', text: 'x'}]}]},
                {type: 'tableHeader', content: [{type: 'paragraph', content: [{type: 'text', text: '1'}]}]},
              ],
            },
            {
              type: 'tableRow',
              content: [
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: 'y'}]}]},
                {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '3'}]}]},
              ],
            },
          ],
        },
      ],
    };

    const sampleMcq = structuredClone(seedExam.questions[0]);
    const mcqFiller = (idx) => ({
      ...structuredClone(sampleMcq),
      id: `r16-mcq-${idx}`,
      rule: null,
      stem: `Câu trắc nghiệm R16 ${idx}: tính giá trị biểu thức $x + ${idx}$`,
      options: ['', 'Hai', 'Ba', 'Bốn'],
      richDoc: null,
      optionDocs: [],
      topic: 'Đại số',
      points: 0.25,
    });

    const essayQ = {
      id: 'r16-essay',
      v: 1,
      type: 'essay',
      stem: documentPlain(essayRichDoc),
      richDoc: essayRichDoc,
      options: [],
      answer: null,
      answerKnown: false,
      points: 2.5,
      topic: 'Hàm số bậc nhất',
      level: 1,
      explanation: 'Thay $x=1$ ta được $y = 3$.',
      rubric: [
        {text: 'Lập bảng giá trị', points: 1},
        {text: 'Tính đúng kết quả', points: 1.5},
      ],
      check: {version: 1, status: 'consistent', problems: []},
    };

    // Đặt nhiều câu trước r16-mcq-tail để option cuối ban đầu là .rich-pending ngoài rootMargin 350px
    seedExam.questions = [
      essayQ,
      mcqFiller(1),
      mcqFiller(2),
      mcqFiller(3),
      mcqFiller(4),
      mcqFiller(5),
      mcqFiller(6),
    ];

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
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .stem-editor .tiptap').first().waitFor({state: 'visible'});

    // 1. Lưu bài tự luận bảng 2x2 + $y=2x+1$ vào Ngân hàng câu hỏi -> tìm "ham so" -> card & preview drawer đều render <table> 2x2
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('[data-action="save-to-bank"][data-id="r16-essay"]').click();
    await page.waitForFunction(() => /Ngân hàng câu hỏi/i.test(document.getElementById('toast')?.textContent || ''));

    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="question-bank"]').click();
    await page.locator('#dialog[open] #qbank-search').waitFor({state: 'visible'});
    await page.locator('#qbank-search').fill('ham so');
    await page.locator('#qbank-list .qbank-card').first().waitFor({state: 'visible'});

    const cardAudit = await page.evaluate(() => {
      const stem = document.querySelector('#qbank-list .qbank-card .qbank-stem');
      const tbl = stem?.querySelector('table');
      return {
        text: stem?.textContent || '',
        hasKatex: Boolean(stem?.querySelector('.katex')),
        rows: tbl ? tbl.querySelectorAll('tr').length : 0,
        cols: tbl?.querySelector('tr') ? tbl.querySelectorAll('tr')[0].querySelectorAll('th,td').length : 0,
      };
    });
    assert.equal(cardAudit.hasKatex, true);
    assert.equal(cardAudit.rows, 2);
    assert.equal(cardAudit.cols, 2);
    assert.equal(cardAudit.text.includes('x | 1'), false);

    await page.locator('#qbank-list .qb-preview-btn').first().click();
    await page.locator('#qb-preview-drawer:not([hidden])').waitFor({state: 'visible'});
    const drawerAudit = await page.evaluate(() => {
      const sec = document.querySelector('#qb-preview-drawer .qb-preview-section');
      const tbl = sec?.querySelector('table');
      return {
        text: sec?.textContent || '',
        rows: tbl ? tbl.querySelectorAll('tr').length : 0,
        cols: tbl?.querySelector('tr') ? tbl.querySelectorAll('tr')[0].querySelectorAll('th,td').length : 0,
      };
    });
    assert.equal(drawerAudit.rows, 2);
    assert.equal(drawerAudit.cols, 2);
    assert.equal(drawerAudit.text.includes('x | 1'), false);

    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 2. Bấm vào Phương án A (.rich-pending ở câu cuối) và gõ nhanh liên tiếp vượt mốc 1200ms không chờ -> đủ 100% ký tự sau reload
    const typedPayload = '<script> & a < b > c';
    const pendingOpt = page.locator('#q-r16-mcq-6 [data-rich-field="option"][data-rich-index="0"]');
    const isPendingBefore = await pendingOpt.evaluate((el) => el.classList.contains('rich-pending'));
    assert.equal(isPendingBefore, true, 'Phương án A ở cuối trang phải bắt đầu ở trạng thái .rich-pending');

    await pendingOpt.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const el = document.querySelector('#q-r16-mcq-6 [data-rich-field="option"][data-rich-index="0"]');
      if (el) {
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, button: 0, clientX: rect.left + 8, clientY: rect.top + 8}));
      }
    });
    const isActiveImmediately = await page.evaluate(() => {
      const opt = document.querySelector('#q-r16-mcq-6 [data-rich-field="option"][data-rich-index="0"]');
      return Boolean(opt && opt.querySelector('.ProseMirror') && document.activeElement === opt.querySelector('.ProseMirror'));
    });
    assert.equal(isActiveImmediately, true, '.ProseMirror phải nhận focus ngay sau pointerdown trên .rich-pending');

    // Gõ liên tiếp vượt qua mốc 1200ms của deferredTimer (~21 * 75ms = 1575ms) không nghỉ giữa chừng
    await page.keyboard.type(typedPayload, {delay: 75});
    await page.locator('#q-r16-mcq-6 [data-rich-field="option"][data-rich-index="0"] .ProseMirror').evaluate((el) => el.blur());
    await page.waitForTimeout(800);
    await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));

    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#q-r16-mcq-6 [data-rich-field="option"][data-rich-index="0"]').waitFor({state: 'visible'});
    const savedStateOpt = await page.evaluate(async () => {
      const rec = await (await fetch('/api/kv?key=state')).json();
      const ex = rec.value.exams.find((x) => x.id === 'exam-r16-1');
      const q = ex.questions.find((x) => x.id === 'r16-mcq-6');
      return q?.options?.[0] || '';
    });
    assert.equal(savedStateOpt, typedPayload);

    // Kiểm tra thêm gõ liên tục vượt 1200ms trực tiếp vào ô bảng trong r16-essay cũng giữ đủ 100% ký tự sau reload
    const cellPayload = 'abc < 123 > xyz';
    const firstTd = page.locator('#q-r16-essay .stem-editor table td').first();
    await firstTd.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' ' + cellPayload, {delay: 90});
    await page.locator('#q-r16-essay .stem-editor .tiptap').evaluate((el) => el.blur());
    await page.waitForTimeout(800);
    await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));

    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#q-r16-essay .stem-editor table td').first().waitFor({state: 'visible'});
    assert.ok((await page.locator('#q-r16-essay .stem-editor table td').first().textContent()).includes(cellPayload));

    // 3. Mở #rubric-form -> nhập tổng bước 2,75 != 2,50 -> kiểm toast, .is-mismatch và 0 console.error; sửa khớp -> lưu sạch
    await page.locator('[data-action="rubric"][data-id="r16-essay"]').first().click();
    await page.locator('#dialog[open] #rubric-form').waitFor({state: 'visible'});
    await page.locator('#rubric-form [name="rubric-step-points"]').first().fill('1.25');
    await page.locator('#rubric-form [name="rubric-step-points"]').first().dispatchEvent('input');

    const mismatchAudit = await page.evaluate(() => {
      const el = document.getElementById('rubric-sum-status');
      return {
        text: el?.textContent || '',
        hasClass: Boolean(el?.classList.contains('is-mismatch')),
      };
    });
    assert.equal(mismatchAudit.hasClass, true);
    assert.match(mismatchAudit.text, /2,75\s*\/\s*2,50/);

    await page.locator('#rubric-form button[type="submit"]').click();
    await page.locator('#dialog [data-dialog-feedback]').waitFor({state: 'visible'});
    assert.match(await page.locator('#dialog [data-dialog-feedback]').textContent(), /tổng thang điểm phải bằng điểm bài/i);
    assert.equal(await page.locator('#dialog[open] #rubric-form').count(), 1);
    assert.deepEqual(consoleErrors, [], `Không được phát sinh console.error khi validate rubric: ${JSON.stringify(consoleErrors)}`);

    // Chỉnh khớp về 1,00 + 1,50 = 2,50 -> lưu đóng modal với 0 lỗi
    await page.locator('#rubric-form [name="rubric-step-points"]').first().fill('1');
    await page.locator('#rubric-form [name="rubric-step-points"]').first().dispatchEvent('input');
    const matchedAudit = await page.evaluate(() => {
      const el = document.getElementById('rubric-sum-status');
      return {text: el?.textContent || '', hasClass: Boolean(el?.classList.contains('is-mismatch'))};
    });
    assert.equal(matchedAudit.hasClass, false);
    assert.match(matchedAudit.text, /Khớp/);

    await page.locator('#rubric-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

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
