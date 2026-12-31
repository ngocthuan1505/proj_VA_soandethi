import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

function buildExam4046() {
  const questions = [];
  for (let i = 1; i <= 40; i += 1) {
    const ans = (i - 1) % 4;
    const q = {
      id: `mcq-${String(i).padStart(2, '0')}`,
      v: 1,
      type: 'mcq',
      level: (i - 1) % 4,
      topic: 'Hàm số',
      points: 0.25,
      stem: `Mục MCQ M${i}: Giá trị $x + ${i}$ bằng bao nhiêu?`,
      options: [`Đáp ${i}-A`, `Đáp ${i}-B`, `Đáp ${i}-C`, `Đáp ${i}-D`],
      answer: ans,
      answerKnown: true,
      explanation: `BI_MAT_MCQ_${i}`,
      independentCheck: {
        verdict: 'matched',
        matched: true,
        answer: ans,
        optionVerdicts: [0, 1, 2, 3].map((k) => ({
          option: 'ABCD'[k],
          verdict: k === ans ? 'correct' : 'incorrect',
        })),
      },
    };
    if (i === 3 || i === 4) {
      q.passageId = 'p-group-102';
      if (i === 3) {
        q.passageTitle = 'Đoạn ngữ liệu mẫu';
        q.passageText = 'Cho bảng số liệu thực nghiệm.';
      }
    }
    questions.push(q);
  }
  const tfVals = [
    [true, false, true, false],
    [false, true, false, true],
    [true, true, false, false],
    [false, false, true, true],
  ];
  for (let i = 1; i <= 4; i += 1) {
    questions.push({
      id: `tf-${String(i).padStart(2, '0')}`,
      v: 1,
      type: 'truefalse',
      level: 1,
      topic: 'Xác suất',
      points: 1.0,
      stem: `Mệnh đề Đúng/Sai T${i}: Xét các phát biểu.`,
      options: ['a', 'b', 'c', 'd'],
      truthValues: tfVals[i - 1],
      answerKnown: true,
      explanation: `BI_MAT_TF_${i}`,
    });
  }
  const shortAnswers = ['-12,5', '3/4', '0', '-123,5', '2025', '9,75'];
  for (let i = 1; i <= 6; i += 1) {
    questions.push({
      id: `short-${String(i).padStart(2, '0')}`,
      v: 1,
      type: 'short',
      level: 2,
      topic: 'Hình học',
      points: 0.5,
      stem: `Bài toán Trả lời ngắn S${i}: Tính kết quả.`,
      answerText: shortAnswers[i - 1],
      answerKnown: true,
      explanation: `BI_MAT_SHORT_${i}`,
    });
  }
  return {
    id: '99999999-1111-4222-8333-000000000108',
    revision: 1,
    title: 'Đề kiểm tra · Mã đề 108',
    variantCode: '108',
    examCode: '108',
    department: 'SỞ GD&ĐT TP. HỒ CHÍ MINH',
    school: 'TRƯỜNG THPT MẪU',
    teacherTeam: 'TỔ TOÁN',
    examPeriod: 'KIỂM TRA CUỐI KỲ',
    academicYear: '2025 - 2026',
    subject: 'Toán',
    grade: '12',
    minutes: 90,
    workflowStatus: 'approved',
    matrixConfirmed: true,
    matrix: [],
    docs: [],
    passages: [],
    questions,
    quote: {versions: []},
    data: [],
    chat: [],
    history: [],
    undo: [],
    redo: [],
    appliedPrefs: [],
  };
}

test('E2E Chrome + FastAPI: OMR Mã đề 102 (40+4+6) khớp hình học HS/GV <= 1.5px, không rò 108 và khớp đáp án theo questionId', async () => {
  const dataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mach-omr-102-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = buildExam4046();
    const putRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []},
      }),
    });
    assert.equal(putRes.status, 200);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({viewport: {width: 1280, height: 900}});
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.locator('.paper-scroll .paper .question').first().waitFor();

    // Vào hộp thoại Xuất -> mở #export-variants -> chọn tất cả -> trộn phương án -> chọn Mã đề 102
    await page.locator('header.top [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
    await page.locator('#dialog[open] #export-variants').waitFor({state: 'visible'});
    await page.locator('#export-variants > summary').click();
    await page.locator('#export-variants [data-action="variant-select-all"]').click();
    assert.equal(await page.locator('#export-variants input[data-kind]:checked').count(), 50);

    await page.locator('#export-shuffle-options').check();
    await page.locator('#export-variant-code').selectOption('1');
    assert.equal(await page.locator('#export-exam-code').inputValue(), '108');

    await page.locator('#export-omr-disclosure > summary').click();
    await page.locator('#dialog [data-action="export-omr-teacher"]').waitFor({state: 'visible'});

    // 1. Xuất Phiếu OMR GV Mã đề 102 (không mock backend)
    const [teacherReq, teacherRes, teacherPopup] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/omr-sheet') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/omr-sheet') && r.request().method() === 'POST'),
      page.waitForEvent('popup'),
      page.locator('#dialog [data-action="export-omr-teacher"]').click(),
    ]);
    assert.equal(teacherRes.status(), 200);
    const teacherReqBody = teacherReq.postDataJSON();
    assert.equal(teacherReqBody.teacher, true);
    assert.equal(teacherReqBody.variantCode, '102');
    assert.equal(teacherReqBody.variant?.offset, 1);
    assert.equal(teacherReqBody.variant?.shuffleOptions, true);
    assert.equal(teacherReqBody.variant?.sections?.length, 3);
    assert.equal(teacherReqBody.variant?.questionIds?.length, 50);

    await teacherPopup.waitForLoadState('domcontentloaded');
    await teacherPopup.setViewportSize({width: 1280, height: 900});

    // 2. Xuất Phiếu OMR HS Mã đề 102 (không mock backend)
    const [studentReq, studentRes, studentPopup] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/omr-sheet') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/omr-sheet') && r.request().method() === 'POST'),
      page.waitForEvent('popup'),
      page.locator('#dialog [data-action="export-omr-student"]').click(),
    ]);
    assert.equal(studentRes.status(), 200);
    const studentReqBody = studentReq.postDataJSON();
    assert.equal(studentReqBody.teacher, false);
    assert.equal(studentReqBody.variantCode, '102');
    assert.equal(studentReqBody.variant?.offset, 1);

    await studentPopup.waitForLoadState('domcontentloaded');
    await studentPopup.setViewportSize({width: 1280, height: 900});

    const collectPopupGeometry = () => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {x: r.x, y: r.y, w: r.width, h: r.height};
      };
      const marks = ['tl', 'tr', 'bl', 'br'].map((pos) =>
        box(document.querySelector(`.omr-mark.${pos}`)),
      );
      const mcqRows = [...document.querySelectorAll('.mcq-row')].map((el) => ({
        q: Number(el.dataset.q),
        rect: box(el),
        filled: [...el.querySelectorAll('[data-filled="true"]')].map((b) => b.textContent.trim()),
      }));
      const tfCards = [...document.querySelectorAll('.tf-card')].map((el) => ({
        q: Number(el.dataset.tfQ),
        rect: box(el),
      }));
      const shortCards = [...document.querySelectorAll('.short-card')].map((el) => ({
        q: Number(el.dataset.shortQ),
        rect: box(el),
        cells: [...el.querySelectorAll('.write-cell')].map((td) => td.textContent.trim()),
      }));
      return {
        text: document.body.innerText,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        filledTotal: document.querySelectorAll('[data-filled="true"]').length,
        hasTeacherBadge: Boolean(document.querySelector('.teacher-badge')),
        marks,
        mcqRows,
        tfCards,
        shortCards,
      };
    };

    const tGeo = await teacherPopup.evaluate(collectPopupGeometry);
    const sGeo = await studentPopup.evaluate(collectPopupGeometry);

    assert.equal(tGeo.overflowX, false);
    assert.equal(sGeo.overflowX, false);
    assert.equal(tGeo.hasTeacherBadge, true);
    assert.equal(sGeo.hasTeacherBadge, false);
    assert.equal(sGeo.filledTotal, 0);
    assert.ok(tGeo.text.includes('Mã đề 102'));
    assert.ok(sGeo.text.includes('Mã đề 102'));
    assert.equal(tGeo.text.includes('108'), false, 'Phiếu GV mã 102 không được dính mã cũ 108');
    assert.equal(sGeo.text.includes('108'), false, 'Phiếu HS mã 102 không được dính mã cũ 108');

    // Khớp hình học tuyệt đối (<= 1.5px) giữa HS và GV trên 4 mốc định vị + 40 MCQ + 4 TF + 6 Short
    assert.equal(tGeo.marks.length, 4);
    assert.equal(sGeo.marks.length, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.ok(Math.abs(tGeo.marks[i].x - sGeo.marks[i].x) <= 1.5, `Mark ${i} X lệch`);
      assert.ok(Math.abs(tGeo.marks[i].y - sGeo.marks[i].y) <= 1.5, `Mark ${i} Y lệch`);
    }
    assert.equal(tGeo.mcqRows.length, 40);
    assert.equal(sGeo.mcqRows.length, 40);
    for (let i = 0; i < 40; i += 1) {
      assert.ok(Math.abs(tGeo.mcqRows[i].rect.x - sGeo.mcqRows[i].rect.x) <= 1.5, `MCQ ${i + 1} X lệch`);
      assert.ok(Math.abs(tGeo.mcqRows[i].rect.y - sGeo.mcqRows[i].rect.y) <= 1.5, `MCQ ${i + 1} Y lệch`);
    }
    assert.equal(tGeo.tfCards.length, 4);
    assert.equal(sGeo.tfCards.length, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.ok(Math.abs(tGeo.tfCards[i].rect.x - sGeo.tfCards[i].rect.x) <= 1.5, `TF ${i + 1} X lệch`);
      assert.ok(Math.abs(tGeo.tfCards[i].rect.y - sGeo.tfCards[i].rect.y) <= 1.5, `TF ${i + 1} Y lệch`);
    }
    assert.equal(tGeo.shortCards.length, 6);
    assert.equal(sGeo.shortCards.length, 6);
    for (let i = 0; i < 6; i += 1) {
      assert.equal(tGeo.shortCards[i].cells.length, 6);
      assert.deepEqual(sGeo.shortCards[i].cells, ['', '', '', '', '', '']);
      assert.ok(Math.abs(tGeo.shortCards[i].rect.x - sGeo.shortCards[i].rect.x) <= 1.5, `Short ${i + 1} X lệch`);
      assert.ok(Math.abs(tGeo.shortCards[i].rect.y - sGeo.shortCards[i].rect.y) <= 1.5, `Short ${i + 1} Y lệch`);
    }

    // Đối chiếu ô tô GV mã 102 khớp 100% đáp án sau đảo theo questionId từ /api/preview-variant
    const previewRes = await fetch(`${base}/api/preview-variant`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({exam: seedExam, variant: teacherReqBody.variant}),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.questionMappings.length, 50);

    let mcqSlot = 0;
    for (const mapping of preview.questionMappings) {
      assert.ok(mapping.questionId, 'questionMappings phải mang questionId');
      if (mapping.questionId.startsWith('mcq-')) {
        assert.deepEqual(tGeo.mcqRows[mcqSlot].filled, [mapping.variantAnswer]);
        mcqSlot += 1;
      }
    }
    assert.equal(mcqSlot, 40);

    await teacherPopup.close();
    await studentPopup.close();
    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      await fs.promises.rm(dataDir, {recursive: true, force: true});
    }
  }
});
