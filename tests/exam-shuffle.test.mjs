import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

import {
  generateVariantCodes,
  validateVariantCodes,
  detectPositionDependentOptions,
  partitionExamSections,
  formatQuestionAnswer,
  describeMappingPermutation,
  buildExamDisplayPlan,
  extractEditableNumbers,
  applyNumericEditsToText,
  applyNumericEditsToRichDoc,
  suggestNumericVariantEdits,
  convertQuestionToCategory,
  applyVariantOverridesToResult,
  generateShuffledVariants,
  answerKeyMatrixToTSV,
  answerKeyMatrixToCSV,
  buildAnswerKeyPrintHTML,
  fisherYatesShuffle,
  createSeededRng,
} from '../assets/ui/exam-shuffle.js';
import { chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

function makeRichSampleExam() {
  return {
    id: 'exam-shuffle-fixture',
    title: 'Kiểm tra Giữa kì I — Toán 12',
    subject: 'Toán',
    grade: '12',
    minutes: 45,
    school: 'TRƯỜNG THPT MẪU',
    department: 'SỞ GD&ĐT TP.HCM',
    instructions: 'Chọn đáp án đúng nhất.',
    workflowStatus: 'approved',
    revision: 1,
    docs: [],
    data: [],
    matrix: [],
    questions: [
      {
        id: 'q1',
        v: 1,
        type: 'mcq',
        level: 0,
        topic: 'Hàm số',
        stem: 'Cho hàm số $y = x^2 - 2x + 1$. Giá trị tại $x = 3$ là?',
        richDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cho hàm số $y = x^2 - 2x + 1$. Giá trị tại $x = 3$ là?' }] }] },
        options: ['1', '2', '4', '9'],
        optionDocs: [
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '1' }] }] },
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '2' }] }] },
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '4' }] }] },
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '9' }] }] },
        ],
        answer: 2,
        answerKnown: true,
        explanation: 'Thay $x=3$: $(3-1)^2 = 4$.',
        solutionSteps: ['Bước 1: Thay $x=3$.', 'Bước 2: Tính $(3-1)^2 = 4$.'],
        images: [{ id: 'img1', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', caption: 'Đồ thị mẫu' }],
      },
      {
        id: 'q2',
        v: 1,
        type: 'mcq',
        level: 0,
        topic: 'Hình học',
        stem: 'Cho tam giác ABC vuông tại A có góc B = 30°. Số đo góc C là?',
        options: ['30°', '45°', '60°', '90°'],
        answer: 2,
        answerKnown: true,
        explanation: 'Tổng ba góc bằng 180° nên C = 60°.',
      },
      {
        id: 'q3',
        v: 1,
        type: 'mcq',
        level: 1,
        topic: 'Hàm số',
        stem: 'Khẳng định nào đúng về đạo hàm?',
        options: ['$(x^2)\' = 2x$', '$(x^3)\' = 3x^2$', 'Cả A và B đều đúng', 'Không có phương án nào đúng'],
        answer: 2,
        answerKnown: true,
        explanation: 'Cả hai công thức đạo hàm đều đúng.',
      },
      {
        id: 'q4',
        v: 1,
        type: 'mcq',
        level: 1,
        topic: 'Số phức',
        stem: 'Số nào sau đây là số chẵn?',
        options: ['2', '4', '6', 'Tất cả đều đúng'],
        answer: 3,
        answerKnown: true,
        explanation: '2, 4, 6 đều chia hết cho 2.',
      },
      {
        id: 'q5',
        v: 1,
        type: 'mcq',
        level: 2,
        topic: 'Tích phân',
        stem: 'Tính $\\int_0^1 2x\\,dx$.',
        options: ['0', '1', '2', '4'],
        answer: 1,
        answerKnown: true,
        explanation: '$\\left. x^2 \\right|_0^1 = 1$.',
      },
      {
        id: 'q6',
        v: 1,
        type: 'truefalse',
        level: 1,
        topic: 'Đúng sai',
        stem: 'Xét các mệnh đề sau về hàm bậc hai:',
        options: ['Đồ thị là parabol', 'Luôn đồng biến', 'Có trục đối xứng', 'Vô nghiệm với mọi m'],
        truthValues: [true, false, true, false],
        answerKnown: true,
        explanation: 'a và c đúng; b và d sai.',
      },
      {
        id: 'q7',
        v: 1,
        type: 'truefalse',
        level: 2,
        topic: 'Đúng sai',
        stem: 'Xét tập nghiệm của $x^2 - 4 = 0$:',
        options: ['Có nghiệm x = 2', 'Có nghiệm x = -2', 'Có nghiệm x = 0', 'Có 2 nghiệm thực'],
        truthValues: [true, true, false, true],
        answerKnown: true,
        explanation: 'Nghiệm là ±2.',
      },
      {
        id: 'q8',
        v: 1,
        type: 'short',
        level: 2,
        topic: 'Trả lời ngắn',
        stem: 'Tìm nghiệm dương của $x^2 = 25$.',
        options: [],
        answerText: '5',
        answerKnown: true,
        explanation: 'x = 5.',
      },
      {
        id: 'q9',
        v: 1,
        type: 'essay',
        level: 3,
        topic: 'Tự luận',
        stem: 'Giải và biện luận phương trình $ax + b = 0$.',
        options: [],
        points: 2,
        rubric: [{ text: 'Xét $a \\neq 0$', points: 1 }, { text: 'Xét $a = 0$', points: 1 }],
        explanation: 'Chia 2 trường hợp theo a.',
      },
    ],
  };
}

test('exam-shuffle: sinh mã đề & kiểm tra hợp lệ mã đề tùy chỉnh', () => {
  assert.deepEqual(generateVariantCodes({ count: 4, style: '101' }), ['101', '102', '103', '104']);
  assert.deepEqual(generateVariantCodes({ count: 3, style: '001' }), ['001', '002', '003']);
  assert.deepEqual(generateVariantCodes({ count: 2, style: '201' }), ['201', '202']);
  assert.deepEqual(
    generateVariantCodes({ count: 3, style: 'custom', prefix: 'TOAN-', startNumber: 1, padLength: 2 }),
    ['TOAN-01', 'TOAN-02', 'TOAN-03']
  );

  assert.equal(validateVariantCodes(['101', '102', 'DE-A']).valid, true);
  assert.equal(validateVariantCodes(['101', '101']).valid, false);
  assert.equal(validateVariantCodes(['101', '   ']).valid, false);
  assert.equal(validateVariantCodes(['bad/code']).valid, false);
});

test('exam-shuffle: phát hiện tự động khóa phương án đặc biệt & không khóa nhầm câu hình học ABC', () => {
  const exam = makeRichSampleExam();
  // q2 has "tam giác ABC vuông tại A có góc B = 30°" in stem, plain degree options -> MUST NOT lock
  assert.equal(detectPositionDependentOptions(exam.questions[1]).locked, false);
  // q3 has "Cả A và B đều đúng" -> MUST lock
  const g3 = detectPositionDependentOptions(exam.questions[2]);
  assert.equal(g3.locked, true);
  // q4 has "Tất cả đều đúng" -> MUST lock
  const g4 = detectPositionDependentOptions(exam.questions[3]);
  assert.equal(g4.locked, true);
});

test('exam-shuffle: Fisher-Yates không đột biến đề gốc, giữ nguyên từng phần, cập nhật đúng đáp án & dữ liệu rich', () => {
  const exam = makeRichSampleExam();
  const originalJson = JSON.stringify(exam);

  const res = generateShuffledVariants(exam, {
    codes: ['101', '102', '103', '104'],
    shuffleQuestions: true,
    groupMode: 'by-part',
    shuffleOptions: true,
    autoLockPositionalOptions: true,
    lockedQuestionIds: ['q1'],
    seed: 'unit-seed-42',
  });

  // Zero mutation of original exam
  assert.equal(JSON.stringify(exam), originalJson);
  assert.equal(res.variants.length, 4);

  for (const variant of res.variants) {
    const qs = variant.exam.questions;
    assert.equal(qs.length, exam.questions.length);

    // Locked question q1 MUST stay at index 0
    assert.equal(qs[0].id, 'q1');
    // Rich content preserved on q1
    assert.equal(qs[0].images.length, 1);
    assert.equal(qs[0].solutionSteps.length, 2);
    assert.ok(qs[0].richDoc);

    // Part isolation: 0..4 are mcq, 5..6 are truefalse, 7 is short, 8 is essay
    for (let i = 0; i <= 4; i++) assert.equal(qs[i].type, 'mcq');
    for (let i = 5; i <= 6; i++) assert.equal(qs[i].type, 'truefalse');
    assert.equal(qs[7].type, 'short');
    assert.equal(qs[8].type, 'essay');

    // Correct answer text MUST match original answer text for every MCQ!
    for (const q of qs) {
      const origQ = exam.questions.find(item => item.id === q.id);
      assert.ok(origQ);
      if (q.type === 'mcq') {
        assert.equal(q.options[q.answer], origQ.options[origQ.answer]);
        if (origQ.optionDocs) {
          assert.equal(q.optionDocs[q.answer].content[0].content[0].text, origQ.options[origQ.answer]);
        }
      }
      // q3 & q4 positional options MUST remain in exact original order
      if (q.id === 'q3' || q.id === 'q4') {
        assert.deepEqual(q.options, origQ.options);
        assert.equal(q.answer, origQ.answer);
      }
    }
  }

  // Re-shuffle with a different seed produces a valid result without mutating original
  const res2 = generateShuffledVariants(exam, {
    codes: ['101', '102'],
    shuffleQuestions: true,
    groupMode: 'by-level',
    shuffleOptions: true,
    seed: 'unit-seed-999',
  });
  // Verify by-level keeps level 0 at indices 0..1, level 1 at 2..3, level 2 at index 4
  for (const v of res2.variants) {
    assert.equal(v.exam.questions[0].level, 0);
    assert.equal(v.exam.questions[1].level, 0);
    assert.equal(v.exam.questions[2].level, 1);
    assert.equal(v.exam.questions[3].level, 1);
    assert.equal(v.exam.questions[4].level, 2);
  }
});

test('exam-shuffle: bảo toàn khối ngữ liệu đọc hiểu & cập nhật số thứ tự câu trong tiêu đề ngữ liệu', () => {
  const passageExam = {
    id: 'exam-passage',
    title: 'Đề Đọc hiểu',
    subject: 'Tiếng Anh',
    grade: '12',
    questions: [
      { id: 'p1a', type: 'mcq', passageId: 'P1', passageTitle: 'Đọc đoạn 1 và trả lời từ Câu 1–2', stem: 'P1 Q1', options: ['a', 'b', 'c', 'd'], answer: 0 },
      { id: 'p1b', type: 'mcq', passageId: 'P1', stem: 'P1 Q2', options: ['a', 'b', 'c', 'd'], answer: 1 },
      { id: 'p2a', type: 'mcq', passageId: 'P2', passageTitle: 'Đọc đoạn 2 và trả lời từ Câu 3–4', stem: 'P2 Q1', options: ['a', 'b', 'c', 'd'], answer: 2 },
      { id: 'p2b', type: 'mcq', passageId: 'P2', stem: 'P2 Q2', options: ['a', 'b', 'c', 'd'], answer: 3 },
    ],
  };

  const sections = partitionExamSections(passageExam, 'by-part');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].units.length, 2);

  const res = generateShuffledVariants(passageExam, {
    codes: ['101', '102'],
    shuffleQuestions: true,
    shuffleOptions: false,
    seed: 'passage-seed',
  });
  for (const v of res.variants) {
    const ids = v.exam.questions.map(q => q.id);
    // Passage blocks stay contiguous!
    const validOrders = ['p1a,p1b,p2a,p2b', 'p2a,p2b,p1a,p1b'];
    assert.ok(validOrders.includes(ids.join(',')), `Khối ngữ liệu bị tách: ${ids.join(',')}`);
    if (ids[0] === 'p2a') {
      assert.match(v.exam.questions[0].passageTitle, /Câu 1–2/);
      assert.match(v.exam.questions[2].passageTitle, /Câu 3–4/);
    }
  }
});

test('exam-shuffle: bảng đáp án TSV/CSV chống công thức & HTML in sạch', () => {
  const exam = makeRichSampleExam();
  exam.questions[7].answerText = '=SUM(A1:A5)';
  const res = generateShuffledVariants(exam, { codes: ['101', '102'], seed: 'key-seed' });

  assert.equal(res.answerKeyMatrix.codes.length, 2);
  assert.equal(res.answerKeyMatrix.rows.length, exam.questions.length);

  const csv = answerKeyMatrixToCSV(res.answerKeyMatrix);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes("'=SUM(A1:A5)"));
  const tsv = answerKeyMatrixToTSV(res.answerKeyMatrix);
  assert.ok(tsv.includes("'=SUM(A1:A5)"));

  const htmlAll = buildAnswerKeyPrintHTML(res.originalExam, res.variants, { mode: 'all' });
  assert.match(htmlAll, /BẢNG ĐÁP ÁN MÃ ĐỀ/);
  assert.match(htmlAll, /Mã 101/);
  assert.match(htmlAll, /Mã 102/);

  // Deterministic Fisher-Yates sanity
  const a1 = fisherYatesShuffle([1, 2, 3, 4, 5, 6], createSeededRng('same'));
  const a2 = fisherYatesShuffle([1, 2, 3, 4, 5, 6], createSeededRng('same'));
  assert.deepEqual(a1, a2);
});

test('variant-studio CSS có 0 !important và giao diện không chứa emoji hay icon SVG trang trí', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'assets', 'variant-studio.css'), 'utf8');
  const impMatches = css.match(/!\s*important\b/gi) || [];
  assert.equal(impMatches.length, 0, `assets/variant-studio.css không được dùng !important (tìm thấy ${impMatches.length})`);

  const studioJs = fs.readFileSync(path.join(process.cwd(), 'assets/ui/variant-studio.js'), 'utf8');
  const emojiMatches = studioJs.match(/\p{Extended_Pictographic}/gu) || [];
  assert.deepEqual(emojiMatches, [], `variant-studio.js không được chứa emoji (tìm thấy: ${emojiMatches.join(', ')})`);
  assert.equal(/<svg\b/i.test(studioJs), false, 'variant-studio.js không được chứa icon SVG trang trí');
});

test('E2E Browser: mở phòng Chia mã đề 2 cột, sửa mã đề, cố định câu, xem trước, bảng đáp án & tải gói .ZIP', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-vstudio-'));
  const { base, stop } = await startWorkspaceServer(dataDir);
  let browser;
  const pageErrors = [];
  try {
    browser = await chromium.launch({ headless: true, executablePath: chromePath() });
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`);
    await page.locator('.paper').waitFor({ timeout: 10000 });

    // Open via dedicated header button "Chia mã đề"
    await page.locator('.menubar [data-action="menu"][data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="open-variant-studio"]').click();
    const dialog = page.locator('#variant-studio-dialog[open]');
    await dialog.waitFor({ timeout: 5000 });

    // Verify 2-column layout on desktop
    const layoutMetrics = await page.evaluate(() => {
      const side = document.querySelector('#variant-studio-dialog .vs-sidebar')?.getBoundingClientRect();
      const main = document.querySelector('#variant-studio-dialog .vs-main')?.getBoundingClientRect();
      return {
        sideWidth: Math.round(side?.width || 0),
        mainWidth: Math.round(main?.width || 0),
        sideBySide: Boolean(side && main && main.left >= side.right - 2),
      };
    });
    assert.equal(layoutMetrics.sideBySide, true, `Phải là bố cục 2 cột trên desktop: ${JSON.stringify(layoutMetrics)}`);

    // Switch 8 -> 2 codes and verify tabs IMMEDIATELY update live (never stuck at 8!)
    await dialog.locator('[data-vs-action="set-count"][data-count="8"]').click();
    assert.equal(await dialog.locator('.vs-tab[data-tab^="code:"]').count(), 8);
    await dialog.locator('[data-vs-action="set-count"][data-count="2"]').click();
    assert.equal(await dialog.locator('.vs-tab[data-tab^="code:"]').count(), 2);

    // Edit second code from 102 -> 999 and verify live tab update WITHOUT clicking generate
    const code2Input = dialog.locator('input[data-vs-code-idx="1"]');
    await code2Input.fill('999');
    await dialog.locator('.vs-tab', { hasText: 'Mã 999' }).waitFor({ timeout: 3000 });

    // Lock Câu 1 position via lock panel (live syncs immediately)
    await dialog.locator('#vs-lock-details summary').click();
    await dialog.locator('[data-vs-action="toggle-lock-pos"]').first().click();

    // Click "Trộn thứ tự mới" -> increments Lần trộn #1 -> #2
    await dialog.locator('#vs-generate-btn').click();
    await page.waitForTimeout(100);
    assert.match(await dialog.locator('#vs-header-meta').innerText(), /Lần trộn #2/);

    // Switch to tab "Mã 999" and verify live preview + pinned Q1 + teacher view
    await dialog.locator('.vs-tab', { hasText: 'Mã 999' }).click();
    assert.match(await dialog.locator('.vs-paper-code-box').innerText(), /Mã đề:\s*999/iu);
    assert.match(await dialog.locator('.vs-q-card').first().innerText(), /Câu gốc #1/);

    await dialog.locator('[data-vs-action="set-preview-role"][data-teacher="true"]').click();
    assert.ok((await dialog.locator('.vs-option.is-correct').count()) >= 1);

    // Switch to "Bảng đáp án" tab and verify comparison matrix (2 codes) + single view
    await dialog.locator('.vs-tab[data-tab="answer-key"]').click();
    assert.match(await dialog.locator('.vs-key-table').innerText(), /Mã 999/);
    assert.equal(await dialog.locator('.vs-key-table thead th').count(), 3); // Câu + Mã 101 + Mã 999
    await dialog.locator('[data-vs-action="set-key-mode"][data-mode="single"]').click();
    assert.ok((await dialog.locator('.vs-single-key-tile').count()) >= 4);

    // Export full .ZIP pack and verify contents (2 codes: 101 & 999)
    const [zipResponse] = await Promise.all([
      page.waitForResponse(res => res.url().includes('/api/variants/export-pack') && res.request().method() === 'POST').catch(async error => {
        error.message += '\nTrạng thái Chia mã đề: ' + await dialog.innerText() + '\nLỗi trang: ' + JSON.stringify(pageErrors);
        throw error;
      }),
      dialog.locator('[data-vs-action="export-zip"]').click(),
    ]);
    assert.equal(zipResponse.status(), 200);
    const zipInfo = await zipResponse.json();
    assert.ok(zipInfo.url && zipInfo.filename.endsWith('.zip'));
    const zipBytes = Buffer.from(await (await fetch(`${base}${zipInfo.url}`)).arrayBuffer());
    const archive = await JSZip.loadAsync(zipBytes);
    const entryNames = Object.keys(archive.files);
    assert.ok(entryNames.includes('HOC_SINH/Ma_101.docx'));
    assert.ok(entryNames.includes('HOC_SINH/Ma_999.docx'));
    assert.equal(entryNames.includes('HOC_SINH/Ma_103.docx'), false);
    assert.ok(entryNames.includes('GIAO_VIEN/Bang_dap_an_tong_hop.docx'));
    assert.ok(entryNames.includes('GIAO_VIEN/Bang_dap_an_tong_hop.html'));
    assert.ok(entryNames.includes('GIAO_VIEN/Bang_dap_an_tong_hop.csv'));

    // Click "Xuất nâng cao" -> classic #dialog opens -> close #dialog -> Chia mã đề auto-reopens with Mã 999 intact!
    await dialog.locator('[data-vs-action="open-classic-export"]').click();
    await page.locator('#dialog[open]').waitFor({ timeout: 5000 });
    await page.locator('#dialog [data-action="close"]').click();
    await dialog.waitFor({ timeout: 5000 });
    assert.equal(await dialog.locator('.vs-tab[data-tab^="code:"]').count(), 2);
    assert.ok((await dialog.locator('.vs-tab', { hasText: 'Mã 999' }).count()) === 1);

    // Close Chia mã đề completely, reopen freshly -> MUST reset back to default 4 codes (101..104) & Lần trộn #1!
    await dialog.locator('[data-vs-action="close"]').click();
    assert.equal(await page.locator('#variant-studio-dialog[open]').count(), 0);
    await page.locator('.menubar [data-action="menu"][data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="open-variant-studio"]').click();
    await dialog.waitFor({ timeout: 5000 });
    assert.equal(await dialog.locator('.vs-tab[data-tab^="code:"]').count(), 4);
    assert.match(await dialog.locator('#vs-header-meta').innerText(), /4 mã · Lần trộn #1/);
    assert.equal(await dialog.locator('.vs-tab', { hasText: 'Mã 999' }).count(), 0);

    // Regression Lỗi 24: Unchecking "Đảo thứ tự câu hỏi" MUST set real HTML disabled on both radios
    await dialog.locator('#vs-shuffle-questions').uncheck();
    const radioDisabledStates = await dialog.locator('input[name="vs-group-mode"]').evaluateAll(
      els => els.map(el => el.disabled)
    );
    assert.deepEqual(radioDisabledStates, [true, true], 'Lỗi 24: 2 nút radio phải gắn thuộc tính disabled thật');
    await dialog.locator('#vs-shuffle-questions').check();

    // Regression Lỗi 21, 22, 23: Narrow desktop viewport (1024px) with 10 codes
    await page.setViewportSize({ width: 1024, height: 900 });
    await dialog.locator('#vs-count-input').fill('10');
    await dialog.locator('#vs-count-input').dispatchEvent('change');
    assert.equal(await dialog.locator('.vs-tab[data-tab^="code:"]').count(), 10);
    assert.equal(await dialog.locator('.vs-notice-warn').count(), 0, '4 câu trắc nghiệm trộn 10 mã với đảo phương án phải đạt 10/10 mã khác nhau, không hiện cảnh báo trùng giả');

    // Lỗi 21: Scroll tabs right, click "Bảng đáp án" -> active tab MUST stay inside .vs-tabs-bar viewport!
    await dialog.locator('.vs-tabs-bar').evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await dialog.locator('.vs-tab[data-tab="answer-key"]').click();
    const tabVis = await dialog.evaluate(() => {
      const bar = document.querySelector('#variant-studio-dialog .vs-tabs-bar');
      const active = document.querySelector('#variant-studio-dialog .vs-tab.is-active');
      if (!bar || !active) return null;
      const b = bar.getBoundingClientRect();
      const a = active.getBoundingClientRect();
      return {
        scrollLeft: Math.round(bar.scrollLeft),
        visible: a.left >= b.left - 1 && a.right <= b.right + 1,
      };
    });
    assert.ok(tabVis?.visible, `Lỗi 21: Tab Bảng đáp án phải hiển thị trong tầm nhìn: ${JSON.stringify(tabVis)}`);

    // Lỗi 22: 10-column matrix table headers must stay single-line, table scrollable, Câu sticky left
    const matrixMetrics = await dialog.evaluate(() => {
      const table = document.querySelector('#variant-studio-dialog .vs-key-table.is-matrix');
      const wrap = document.querySelector('#variant-studio-dialog .vs-table-scroll');
      const ths = Array.from(table?.querySelectorAll('thead th') || []);
      const firstTh = ths[0];
      return {
        colCount: ths.length,
        maxThHeight: Math.max(...ths.map(el => Math.round(el.getBoundingClientRect().height))),
        stickyLeft: firstTh ? getComputedStyle(firstTh).position : '',
        scrollable: Boolean(table && wrap && table.scrollWidth >= wrap.clientWidth),
      };
    });
    assert.equal(matrixMetrics.colCount, 11);
    assert.equal(matrixMetrics.stickyLeft, 'sticky');
    assert.ok(matrixMetrics.maxThHeight <= 44, `Lỗi 22: Tiêu đề cột bảng 10 mã không được gãy 2 dòng: ${JSON.stringify(matrixMetrics)}`);

    // Lỗi 23: "Chi tiết từng mã" 10 code pills must wrap cleanly with single-line text per pill
    await dialog.locator('[data-vs-action="set-key-mode"][data-mode="single"]').click();
    const detailMetrics = await dialog.evaluate(() => {
      const pills = Array.from(document.querySelectorAll('#variant-studio-dialog .vs-code-picker-pills .vs-pill-btn'));
      const ths = Array.from(document.querySelectorAll('#variant-studio-dialog .vs-key-table.is-detail thead th'));
      return {
        pillCount: pills.length,
        maxPillHeight: Math.max(...pills.map(el => Math.round(el.getBoundingClientRect().height))),
        maxDetailThHeight: Math.max(...ths.map(el => Math.round(el.getBoundingClientRect().height))),
      };
    });
    assert.equal(detailMetrics.pillCount, 10);
    assert.ok(detailMetrics.maxPillHeight <= 34, `Lỗi 23: Nút chọn mã không được gãy 2 dòng: ${JSON.stringify(detailMetrics)}`);
    assert.ok(detailMetrics.maxDetailThHeight <= 44, `Lỗi 23: Tiêu đề cột Đáp án không được gãy 2 dòng: ${JSON.stringify(detailMetrics)}`);

    await dialog.locator('[data-vs-action="close"]').click();
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
  }
});

test('exam-shuffle: hỗ trợ đầy đủ Đúng–Sai đảo ý a–d, Nhiều đáp án, Trả lời ngắn, Tự luận & ngữ liệu by-level', () => {
  const mixedExam = {
    id: 'exam-all-types',
    title: 'Đề hỗn hợp đủ mọi dạng câu',
    subject: 'Toán',
    grade: '12',
    questions: [
      {
        id: 'm1',
        type: 'multi',
        level: 0,
        stem: 'Chọn các số nguyên tố:',
        options: ['2', '4', '5', '9'],
        answers: [0, 2],
        answerKnown: true,
      },
      {
        id: 'tf1',
        type: 'truefalse',
        level: 1,
        stem: 'Xét các mệnh đề độc lập:',
        options: ['2 là số chẵn', '3 là số chẵn', '5 là số lẻ', '8 chia hết cho 4'],
        truthValues: [true, false, true, true],
        answerKnown: true,
      },
      {
        id: 'tf2_dep',
        type: 'truefalse',
        level: 1,
        stem: 'Xét mệnh đề phụ thuộc:',
        options: ['Đặt $x = 2$', 'Từ ý a suy ra $x^2 = 4$', 'Giá trị $x^3 = 8$', 'x âm'],
        truthValues: [true, true, true, false],
        answerKnown: true,
      },
      {
        id: 's1',
        type: 'short',
        level: 2,
        stem: 'Tính $2 - 2$.',
        answerText: 0,
        answerKnown: true,
      },
      {
        id: 'e1',
        type: 'essay',
        level: 3,
        stem: 'Bài 1: Giải hệ phương trình.',
        rubric: [{ text: 'Tìm x', pointsQ4: 4 }, { text: 'Tìm y', pointsQ4: 6 }],
      },
      {
        id: 'e2',
        type: 'essay',
        level: 3,
        stem: 'Bài 2: Chứng minh bất đẳng thức.',
        points: 3,
        rubric: [{ text: 'Lập luận đúng', points: 3 }],
      },
    ],
  };

  // tf2_dep MUST auto-lock because of "Từ ý a suy ra..."
  assert.equal(detectPositionDependentOptions(mixedExam.questions[1]).locked, false);
  assert.equal(detectPositionDependentOptions(mixedExam.questions[2]).locked, true);

  // Check formatting for every question type
  assert.equal(formatQuestionAnswer(mixedExam.questions[0]), 'A, C');
  assert.equal(formatQuestionAnswer(mixedExam.questions[1]), 'a)Đ b)S c)Đ d)Đ');
  assert.equal(formatQuestionAnswer(mixedExam.questions[3]), '0');
  assert.equal(formatQuestionAnswer(mixedExam.questions[4]), 'Tự luận (2,5đ)');

  // Shuffle with True/False statements enabled
  const res = generateShuffledVariants(mixedExam, {
    codes: ['101', '102', '103', '104', '105', '106'],
    shuffleQuestions: true,
    shuffleOptions: true,
    shuffleTrueFalseStatements: true,
    autoLockPositionalOptions: true,
    seed: 'mixed-all-seed',
  });

  assert.equal(res.stats.typeCounts.multi, 1);
  assert.equal(res.stats.typeCounts.truefalse, 2);
  assert.equal(res.stats.typeCounts.short, 1);
  assert.equal(res.stats.typeCounts.essay, 2);
  assert.equal(res.stats.uniqueVariantCount, 6);
  assert.equal(res.stats.duplicateVariantCount, 0);

  let tf1ShuffledAtLeastOnce = false;
  for (const v of res.variants) {
    const qs = v.exam.questions;
    // Multi-select stays in its own section (index 0) and remaps BOTH answers accurately!
    const m1 = qs[0];
    assert.equal(m1.id, 'm1');
    const chosenSet = new Set(m1.answers.map(idx => m1.options[idx]));
    assert.deepEqual(chosenSet, new Set(['2', '5']));

    // True/False tf1 preserves exact (statement -> truthValue) pairing after shuffling!
    const tf1 = qs.find(q => q.id === 'tf1');
    assert.ok(tf1);
    const origPairs = new Map(mixedExam.questions[1].options.map((t, i) => [t, mixedExam.questions[1].truthValues[i]]));
    tf1.options.forEach((txt, i) => {
      assert.equal(tf1.truthValues[i], origPairs.get(txt));
    });
    if (tf1.options.join('|') !== mixedExam.questions[1].options.join('|')) {
      tf1ShuffledAtLeastOnce = true;
    }

    // Dependent True/False tf2_dep MUST stay in exact original order
    const tf2 = qs.find(q => q.id === 'tf2_dep');
    assert.deepEqual(tf2.options, mixedExam.questions[2].options);
    assert.deepEqual(tf2.truthValues, mixedExam.questions[2].truthValues);

    // Check clean permutation labels for short & essay
    const sMap = v.questionMappings.find(m => m.questionId === 's1');
    const eMap = v.questionMappings.find(m => m.questionId === 'e1');
    assert.equal(describeMappingPermutation(sMap), 'Không áp dụng (Trả lời ngắn)');
    assert.match(describeMappingPermutation(eMap), /Hướng dẫn chấm \(2 ý · 2,5đ\)/);
  }
  assert.equal(tf1ShuffledAtLeastOnce, true, 'Câu Đúng–Sai độc lập phải đảo được ý a–d');

  // When shuffleTrueFalseStatements = false, tf1 stays fixed even if shuffleOptions = true
  const resKeepTf = generateShuffledVariants(mixedExam, {
    codes: ['101', '102'],
    shuffleOptions: true,
    shuffleTrueFalseStatements: false,
    seed: 'mixed-keep-tf',
  });
  for (const v of resKeepTf.variants) {
    const tf1 = v.exam.questions.find(q => q.id === 'tf1');
    assert.deepEqual(tf1.options, mixedExam.questions[1].options);
  }

  // Landscape CSS triggers at >= 6 codes
  const html6 = buildAnswerKeyPrintHTML(res.originalExam, res.variants, { mode: 'all' });
  assert.match(html6, /A4 landscape/);

  // 100% Essay exam with 2 problems split into 6 codes -> MUST report duplicateVariantCount > 0 (max 2! = 2 unique orders)
  const essayOnly = {
    id: 'essay-only',
    title: 'Đề Tự luận Ngữ văn',
    questions: [
      { id: 'v1', type: 'essay', level: 2, stem: 'Đọc hiểu văn bản.', points: 3 },
      { id: 'v2', type: 'essay', level: 3, stem: 'Nghị luận xã hội.', points: 7 },
    ],
  };
  const essayRes = generateShuffledVariants(essayOnly, { codes: ['01', '02', '03', '04', '05', '06'], seed: 'essay-seed' });
  assert.equal(essayRes.stats.uniqueVariantCount, 2);
  assert.equal(essayRes.stats.duplicateVariantCount, 4);

  // Reading passage with mixed cognitive levels MUST NEVER split under by-level!
  const mixedLevelPassage = {
    id: 'passage-by-level',
    title: 'Đề Đọc hiểu đa mức độ',
    questions: [
      { id: 's0', type: 'mcq', level: 0, stem: 'Câu lẻ NB', options: ['1', '2', '3', '4'], answer: 0 },
      { id: 'p1', type: 'mcq', level: 0, passageId: 'P1', stem: 'Đọc hiểu NB', options: ['1', '2', '3', '4'], answer: 0 },
      { id: 'p2', type: 'mcq', level: 1, passageId: 'P1', stem: 'Đọc hiểu TH', options: ['1', '2', '3', '4'], answer: 1 },
      { id: 'p3', type: 'mcq', level: 2, passageId: 'P1', stem: 'Đọc hiểu VD', options: ['1', '2', '3', '4'], answer: 2 },
    ],
  };
  const byLevelRes = generateShuffledVariants(mixedLevelPassage, {
    codes: ['101', '102', '103', '104'],
    groupMode: 'by-level',
    shuffleQuestions: true,
    shuffleOptions: false,
    seed: 'passage-level-seed',
  });
  for (const v of byLevelRes.variants) {
    const ids = v.exam.questions.map(q => q.id);
    const p1Idx = ids.indexOf('p1');
    assert.deepEqual(ids.slice(p1Idx, p1Idx + 3), ['p1', 'p2', 'p3'], `Khối đọc hiểu bị tách ở by-level: ${ids.join(',')}`);
  }
});

test('exam-shuffle: đề Tự luận trước + Trắc nghiệm sau luôn đánh PHẦN I, PHẦN II tuần tự (không còn PHẦN IV trên PHẦN I) + sửa số liệu & đổi dạng theo mã', () => {
  const essayFirstExam = {
    id: 'essay-first-prof',
    title: 'Kiểm tra Giải tích',
    subject: 'Toán',
    grade: 'ĐH',
    minutes: 90,
    questions: [
      {
        id: 'b1',
        type: 'essay',
        points: 3,
        stem: 'Tìm cực trị hàm số $f(x,y) = x^3 + y^3 - 3xy$.',
        richDoc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Tìm cực trị hàm số ' },
                { type: 'mathInline', attrs: { latex: 'f(x,y) = x^3 + y^3 - 3xy', display: false } },
                { type: 'text', text: '.' },
              ],
            },
            {
              type: 'image',
              attrs: { id: 'keep-img', src: 'data:image/png;base64,AAAA', alt: 'Minh họa' },
            },
          ],
        },
        rubric: [{ text: 'Tính đạo hàm riêng', points: 1.5 }, { text: 'Kết luận cực trị', points: 1.5 }],
      },
      { id: 'b2', type: 'essay', points: 3.5, stem: 'Tính tích phân $I = \\iint_D (x + 2y)\\,dx\\,dy$.' },
      { id: 'b3', type: 'essay', points: 3.5, stem: "Giải $y' + \\frac{2}{x}y = x^2$ với $y(1) = 1$." },
      {
        id: 'c4',
        type: 'mcq',
        points: 0.25,
        stem: 'Nhiệt nóng chảy riêng có đơn vị SI là:',
        options: ['J/kg', 'J/(kg.K)', 'W/m', 'N/m'],
        answer: 0,
        answerKnown: true,
      },
    ],
  };

  // 1. Thứ tự PHẦN phải là PHẦN I. TỰ LUẬN (10,0 điểm) rồi mới tới PHẦN II. TRẮC NGHIỆM NHIỀU LỰA CHỌN (0,25 điểm)
  const planCont = buildExamDisplayPlan(essayFirstExam, { partNumbering: 'continuous' });
  assert.equal(planCont.parts.length, 2);
  assert.equal(planCont.parts[0].title, 'PHẦN I. TỰ LUẬN (10,0 điểm)');
  assert.equal(planCont.parts[1].title, 'PHẦN II. TRẮC NGHIỆM NHIỀU LỰA CHỌN (0,25 điểm)');
  assert.deepEqual(planCont.items.map(it => it.shortLabel), ['Bài 1', 'Bài 2', 'Bài 3', 'Câu 4']);

  const planPerPart = buildExamDisplayPlan(essayFirstExam, { partNumbering: 'per_part' });
  assert.deepEqual(planPerPart.items.map(it => it.shortLabel), ['Bài 1', 'Bài 2', 'Bài 3', 'Câu 1']);
  assert.equal(planPerPart.items[3].fullLabel, 'Phần II · Câu 1');

  const sections = partitionExamSections(essayFirstExam, 'by-part');
  assert.match(sections[0].title, /^PHẦN I\. TỰ LUẬN/);
  assert.match(sections[1].title, /^PHẦN II\. TRẮC NGHIỆM NHIỀU LỰA CHỌN/);

  // 2. Sửa số liệu bảo toàn công thức mathInline và hình ảnh RichImage trong richDoc
  const nums = extractEditableNumbers(essayFirstExam.questions[0].stem);
  assert.equal(nums.length, 3); // 3, 3, 3
  assert.equal(nums[0].isExponent, true);
  assert.equal(nums[2].isExponent, false);
  const editedStem = applyNumericEditsToText(essayFirstExam.questions[0].stem, { 2: '6' });
  assert.equal(editedStem, 'Tìm cực trị hàm số $f(x,y) = x^3 + y^3 - 6xy$.');
  const editedRich = applyNumericEditsToRichDoc(
    essayFirstExam.questions[0].richDoc,
    essayFirstExam.questions[0].stem,
    { 2: '6' }
  );
  assert.equal(editedRich.content[0].content[1].attrs.latex, 'f(x,y) = x^3 + y^3 - 6xy');
  assert.equal(editedRich.content[1].type, 'image');

  const suggested = suggestNumericVariantEdits(nums, '102');
  assert.equal(suggested[0], undefined, 'Không tự đổi số mũ khi gợi ý đổi số');
  assert.ok(suggested[2] && suggested[2] !== '3', 'Phải gợi ý đổi hệ số 3 sang số khác');

  // 3. Chuyển đổi dạng câu & áp dụng chỉnh sửa riêng theo mã đề
  const shortQ = convertQuestionToCategory(essayFirstExam.questions[3], 'short');
  assert.equal(shortQ.type, 'short');
  shortQ.answerText = 'J/kg';
  shortQ.answer = 'J/kg';
  shortQ.answerKnown = true;

  const baseRes = generateShuffledVariants(essayFirstExam, { codes: ['101', '102'], seed: 'prof-seed' });
  const patchedRes = applyVariantOverridesToResult(baseRes, {
    102: {
      b1: { stem: editedStem, richDoc: editedRich },
      c4: shortQ,
    },
  });
  const v101 = patchedRes.variants.find(v => v.code === '101');
  const v102 = patchedRes.variants.find(v => v.code === '102');
  assert.equal(v101.exam.questions.find(q => q.id === 'b1').stem, essayFirstExam.questions[0].stem);
  assert.equal(v102.exam.questions.find(q => q.id === 'b1').stem, editedStem);
  assert.equal(v102.exam.questions.find(q => q.id === 'c4').type, 'short');
  assert.equal(v102.questionMappings.find(m => m.questionId === 'c4').variantAnswer, 'J/kg');
  assert.equal(v102.questionMappings.find(m => m.questionId === 'c4').customized, true);
});

test('E2E Browser: Chia mã đề sửa số liệu & đổi dạng câu riêng theo mã + không bao giờ để PHẦN IV trên PHẦN I', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-vs-edit-'));
  const { base, stop } = await startWorkspaceServer(dataDir);
  let browser;
  const pageErrors = [];
  try {
    browser = await chromium.launch({ headless: true, executablePath: chromePath() });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`);
    await page.locator('.paper').waitFor({ timeout: 10000 });

    // Mở Chia mã đề trên đề mẫu Địa lí 10
    await page.locator('.menubar [data-action="menu"][data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="open-variant-studio"]').click();
    const dialog = page.locator('#variant-studio-dialog[open]');
    await dialog.waitFor({ timeout: 5000 });

    // 1. Đổi Câu 1 trên Mã 101 sang Tự luận -> phần đầu phải mang nhãn PHẦN I. TỰ LUẬN, phần sau là PHẦN II. TRẮC NGHIỆM NHIỀU LỰA CHỌN!
    const firstCard = dialog.locator('.vs-q-card').first();
    await firstCard.locator('[data-vs-action="open-q-editor"][data-mode="full"]').click();
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="category"]').selectOption('essay');
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="points"]').fill('3');
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="stem"]').fill('Giải phương trình $x^2 + 3x - 4 = 0$.');
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-save"]').click();

    const partHeadings = await dialog.locator('.vs-part-heading').allInnerTexts();
    assert.ok(partHeadings.length >= 2, `Phải có ít nhất 2 phần sau khi đổi câu 1 sang Tự luận: ${partHeadings.join(' | ')}`);
    assert.match(partHeadings[0], /^PHẦN I\. TỰ LUẬN/, `Phần đầu phải là PHẦN I. TỰ LUẬN, không được là PHẦN IV: ${partHeadings[0]}`);
    assert.match(partHeadings[1], /^PHẦN II\. TRẮC NGHIỆM NHIỀU LỰA CHỌN/, `Phần hai phải là PHẦN II: ${partHeadings[1]}`);

    // 2. Mở Sửa số liệu ngay trên bài Tự luận vừa sửa -> KHÔNG còn cụm ô số rời, sửa trực tiếp Markdown & LaTeX trên đề + Gợi ý đổi số
    await dialog.locator('.vs-q-card').first().locator('[data-vs-action="open-q-editor"][data-mode="numbers"]').click();
    assert.equal(await dialog.locator('.vs-qe-panel input[data-vs-qe-num]').count(), 0, 'Không còn cụm ô tách số rời màu đỏ');
    const mdTextarea = dialog.locator('.vs-qe-panel textarea[data-vs-qe-field="stem"]');
    await mdTextarea.waitFor({ timeout: 3000 });
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-suggest-numbers"]').click();
    const afterSuggest = await mdTextarea.inputValue();
    assert.notEqual(afterSuggest, 'Giải phương trình $x^2 + 3x - 4 = 0$.', 'Gợi ý đổi số phải cập nhật trực tiếp vào ô đề bài');
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-reset-numbers"]').click();
    assert.equal(await mdTextarea.inputValue(), 'Giải phương trình $x^2 + 3x - 4 = 0$.', 'Khôi phục đề gốc phải trả về nguyên bản');
    await mdTextarea.fill('Giải **phương trình bậc hai** $x^2 + 7x - 4 = 0$.');
    const livePreviewHtml = await dialog.locator('#vs-qe-live-preview').innerHTML();
    assert.match(livePreviewHtml, /<strong>phương trình bậc hai<\/strong>/, 'Xem trước phải render được Markdown in đậm');
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-save"]').click();
    assert.match(await dialog.locator('.vs-q-card').first().innerHTML(), /<strong>phương trình bậc hai<\/strong>/);
    assert.match(await dialog.locator('.vs-q-card').first().innerText(), /7/);
    assert.match(await dialog.locator('.vs-q-card').first().innerText(), /Đã sửa riêng Mã 101/);

    // 2b. Mở Sửa câu & Đổi dạng -> thử AI tạo câu dạng mới (Trắc nghiệm 1 đáp án) giữ nguyên mức độ khó (Vận dụng)
    let capturedAiReq = null;
    await page.route('**/api/variants/ai-transform-question', async route => {
      capturedAiReq = JSON.parse(route.request().postData() || '{}');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          targetCategory: capturedAiReq.targetCategory,
          keptLevel: capturedAiReq.targetLevel,
          keptLevelLabel: 'Vận dụng',
          provider: 'mock',
          model: 'mock-ai',
          question: {
            ...capturedAiReq.question,
            type: 'mcq',
            stem: 'Phương trình $x^2 - 5x + 6 = 0$ có tổng hai nghiệm bằng bao nhiêu?',
            options: ['$5$', '$-5$', '$6$', '$-6$'],
            answer: 0,
            answerKnown: true,
            level: capturedAiReq.targetLevel,
            explanation: 'Theo định lí Viète, $x_1 + x_2 = 5$.',
            rubric: [],
          },
        }),
      });
    });
    await dialog.locator('.vs-q-card').first().locator('[data-vs-action="open-q-editor"][data-mode="full"]').click();
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="level"]').selectOption('2');
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="category"]').selectOption('mcq');
    assert.match(await dialog.locator('.vs-qe-ai-level-pill').innerText(), /Giữ đúng mức độ: Vận dụng/);
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-ai-transform"]').click();
    // Nếu chưa có consent thì xác nhận ngay trong hộp thoại nội tuyến
    const confirmConsentBtn = dialog.locator('.vs-qe-panel [data-vs-action="qe-ai-confirm-consent"]');
    if (await confirmConsentBtn.isVisible().catch(() => false)) {
      await confirmConsentBtn.click();
    }
    await dialog.locator('.vs-qe-ai-ok').waitFor({ timeout: 5000 });
    assert.equal(capturedAiReq?.targetCategory, 'mcq');
    assert.equal(capturedAiReq?.targetLevel, 2);
    assert.equal(capturedAiReq?.consent, true);
    assert.match(await dialog.locator('.vs-qe-panel textarea[data-vs-qe-field="stem"]').inputValue(), /x\^2 - 5x \+ 6 = 0/);
    // Thử hoàn tác bản AI rồi quay lại hủy để giữ bản Tự luận cho kiểm tra Mã 102 & ZIP
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-ai-undo"]').click();
    assert.match(await dialog.locator('.vs-qe-panel textarea[data-vs-qe-field="stem"]').inputValue(), /phương trình bậc hai/);
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-cancel"]').first().click();
    await page.unroute('**/api/variants/ai-transform-question');

    // Kiểm tra Mã 102 vẫn giữ nguyên đề gốc (không bị ảnh hưởng bởi bản sửa riêng Mã 101)
    await dialog.locator('.vs-tab', { hasText: 'Mã 102' }).click();
    assert.equal(await dialog.locator('.vs-q-card.is-customized').count(), 0);

    // 3. Xuất gói Word (.zip) kèm bản sửa riêng Mã 101 -> HTTP 200 OK
    const [packRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/variants/export-pack') && r.request().method() === 'POST'),
      dialog.locator('[data-vs-action="export-zip"]').click(),
    ]);
    assert.equal(packRes.status(), 200);

    // 4. Đổi Câu 1 trên Đề gốc sang Tự luận -> đóng Chia mã đề -> Mục lục (Cấu trúc tài liệu) và tờ đề phải khớp 100% PHẦN I. TỰ LUẬN + PHẦN II. TRẮC NGHIỆM NHIỀU LỰA CHỌN
    await dialog.locator('.vs-tab', { hasText: 'Đề gốc' }).click();
    await dialog.locator('.vs-q-card').first().locator('[data-vs-action="open-q-editor"][data-mode="full"]').click();
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="category"]').selectOption('essay');
    await dialog.locator('.vs-qe-panel [data-vs-qe-field="points"]').fill('3');
    await dialog.locator('.vs-qe-panel [data-vs-action="qe-save"]').click();
    await dialog.locator('[data-vs-action="close"]').click();

    await page.locator('.paper-section[data-section-part="1"]').waitFor({ timeout: 5000 });
    const paperSections = await page.locator('.paper-section[data-section-part]').allInnerTexts();
    const outlineSections = await page.locator('.outline-section[data-section-part]').allInnerTexts();
    assert.equal(outlineSections.length, paperSections.length, `Mục lục phải có đúng số phần như tờ đề: outline=${outlineSections.join(' | ')} vs paper=${paperSections.join(' | ')}`);
    assert.match(outlineSections[0], /^PHẦN I\. TỰ LUẬN/, `Mục lục phần I phải khớp tờ đề: ${outlineSections[0]}`);
    assert.match(outlineSections[1], /^PHẦN II\. TRẮC NGHIỆM NHIỀU LỰA CHỌN/, `Mục lục phần II phải khớp tờ đề: ${outlineSections[1]}`);
    assert.deepEqual(outlineSections.map(s => s.trim()), paperSections.map(s => s.trim()));

    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
  }
});
