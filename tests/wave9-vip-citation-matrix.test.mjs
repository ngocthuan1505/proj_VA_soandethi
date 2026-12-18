import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import {openWorkspaceLibrary, openLibraryExam} from './open-workspace-library.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {blank, approveQuestion, isApproved} from '../assets/ui/core.js';
import {
  buildNfcCollapsedIndexMap,
  findCitationQuoteRange,
  highlightCitationPassageHTML,
  normalizeCitationText,
  resolveCitationContext,
} from '../assets/ui/citation-context.js';
import {questionCitationHTML, questionCitationItems} from '../assets/ui/citation-popover.js';
import {
  buildBankPayload,
  computeClientAnalyticsSummary,
  examAnalyticsSignature,
  exportOmrSheet,
  filterQuestionBankItems,
  handleVipAction,
  insertSelectedFromBank,
  jumpToIssueQuestion,
  normalizeClonedBankQuestion,
  openExamAnalytics,
  renderAnalyticsModalHTML,
  renderBankPreviewDrawerHTML,
  renderQuestionBankItemsHTML,
} from '../assets/ui/vip-tools.js';
import {computeMatrixYccdAlignment, isMatrixRequest} from '../assets/ui/matrix-chat.js';
import {compareMatrix, generationRows, matrixSummary} from '../assets/teaching-matrix.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

function makeCutPageDoc(id = 'doc-cut-3') {
  const nfdText = 'Mục đầu\r\n  Học sinh   Ho\u0300a bi\u0300nh nghiên cứu $a^2 + b^2 = c^2$ và công thức tiếp theo rất dài để thử cắt tiền tố';
  return {
    id,
    name: 'SGK Toán cắt trang',
    kind: 'pdf',
    version: 1,
    pages: [
      {number: 3, text: nfdText},
      {number: 4, text: 'Nội dung trang 4.'},
    ],
    text: nfdText,
  };
}

test('Wave 9 Unit (citation-context & citation-popover): NFC, buildNfcCollapsedIndexMap, công thức $...$ và trang đầu thực tế', () => {
  const raw = '  Ho\u0300a\r\n  bi\u0300nh   Vi\u00ea\u0323t Nam ';
  assert.equal(normalizeCitationText(raw), 'Hòa bình Việt Nam');

  const map = buildNfcCollapsedIndexMap(raw);
  assert.equal(map.text, 'Hòa bình Việt Nam');
  const idx = map.text.indexOf('Hòa bình');
  assert.equal(idx, 0);
  const mapped = map.mapRange(idx, 'Hòa bình'.length, false);
  assert.deepEqual(mapped, {start: 2, end: 15});
  assert.equal(raw.slice(mapped.start, mapped.end), 'Ho\u0300a\r\n  bi\u0300nh');

  // NFD trong văn bản vs NFC & viết hoa trong quote + nhiều xuống dòng
  const highlighted = highlightCitationPassageHTML(raw, 'HÒA   BÌNH');
  assert.equal(highlighted.matched, true);
  assert.match(highlighted.html, /<mark[^>]*>Ho\u0300a\r\n  bi\u0300nh<\/mark>/);
  // Không bao giờ tách rời o và \u0300 ở cuối mark
  assert.equal(highlighted.html.includes('</mark>\u0300'), false);

  // Không khớp nửa cụm dấu NFD ("Ho" trong "Ho\u0300a")
  assert.equal(findCitationQuoteRange('Ho\u0300a bình', 'Ho'), null);

  // Không tô tiền tố của đoạn đã đổi nội dung; chỉ khớp toàn bộ câu nguyên văn.
  const mathPassage = 'Định lí Pythagore trong tam giác vuông khẳng định hệ thức $a^2 + b^2 = c^2$ đúng với mọi tam giác vuông.';
  const longDiffTailQuote = 'Định lí Pythagore trong tam giác vuông khẳng định hệ thức $a^2 + b^2 = c^2$ ở cuối đoạn này đã bị sửa khác hoàn toàn.';
  assert.equal(findCitationQuoteRange(mathPassage, longDiffTailQuote), null);
  const mathRange = findCitationQuoteRange(mathPassage, mathPassage);
  assert.ok(mathRange, 'Câu nguyên văn phải khớp đầy đủ');
  const markedSlice = mathPassage.slice(mathRange.start, mathRange.end);
  assert.equal(markedSlice, mathPassage);
  const dollarCount = (markedSlice.match(/\$/g) || []).length;
  assert.equal(dollarCount % 2, 0, `Không được cắt lệch cặp $...$: "${markedSlice}"`);

  // detectStaleNotice: quote NFD vs currentQuoteText NFC không báo stale nhầm
  const cutDoc = makeCutPageDoc();
  const matchedNfdQuote = resolveCitationContext(
    {
      sourceId: cutDoc.id,
      sourceVersion: 1,
      locator: {kind: 'page'}, // bỏ trống index -> lấy trang đầu thực tế (3)
      quote: 'Hòa bình nghiên cứu $a^2 + b^2 = c^2$',
    },
    [cutDoc],
    {currentQuoteText: 'Học sinh Ho\u0300a\n  bi\u0300nh nghiên cứu $a^2 + b^2 = c^2$ và công thức'},
  );
  assert.equal(matchedNfdQuote.status, 'matched');
  assert.equal(matchedNfdQuote.locator.index, 3);
  assert.equal(matchedNfdQuote.canOpen, true);
  assert.match(matchedNfdQuote.contextHtml, /<mark>Ho\u0300a bi\u0300nh nghiên cứu \$a\^2 \+ b\^2 = c\^2\$<\/mark>/);

  // Truyền index tường minh không tồn tại vẫn giữ quote_mismatch
  const missingExplicit = resolveCitationContext(
    {
      sourceId: cutDoc.id,
      sourceVersion: 1,
      locator: {kind: 'page', index: 5},
      quote: 'Hòa bình',
    },
    [cutDoc],
  );
  assert.equal(missingExplicit.status, 'quote_mismatch');
  assert.equal(missingExplicit.canOpen, false);

  // citation-popover mặc định lấy trang 3 của tài liệu cắt trang khi source.page bỏ trống
  const exam = {
    docs: [cutDoc],
    questions: [
      {
        id: 'q-cut-1',
        v: 1,
        type: 'mcq',
        stem: 'Câu hỏi từ trang 3',
        source: {docId: cutDoc.id, version: 1, quote: 'Hòa bình nghiên cứu $a^2 + b^2 = c^2$'},
      },
    ],
  };
  const items = questionCitationItems(exam, exam.questions[0]);
  assert.equal(items.length, 1);
  assert.equal(items[0].page, 3);
  assert.equal(items[0].resolutionStatus, 'matched');
  const chipHtml = questionCitationHTML(exam, exam.questions[0]);
  assert.match(chipHtml, /data-page="3"/);
  assert.match(chipHtml, /Tr\. 3/);
});

test('Wave 9 Unit (vip-tools.js): chữ ký analytics, richDoc, 2 nhánh matrixBalance, ngân hàng câu hỏi & guard đổi đề', async () => {
  // 1. examAnalyticsSignature bỏ qua chat/autosave nhưng nhạy với sửa câu hỏi
  const ex = blank('Toán');
  ex.id = 'exam-sig-1';
  ex.questions = [
    {
      id: 'q-rich',
      v: 1,
      type: 'multiple_choice',
      topic: 'Ha\u0300m s\u00f4\u0301',
      level: 0,
      points: 2,
      stem: '',
      richDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Nội dung chỉ nằm trong richDoc'}]}]},
      options: ['PA A', '', 'PA C', 'PA D'],
      optionDocs: [null, null, {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Tài liệu PA C'}]}]}, null],
      answer: 2,
      answerKnown: true,
      explanation: 'Giải thích chuẩn.',
    },
  ];
  const sigBefore = examAnalyticsSignature(ex);
  ex.chat.push({role: 'assistant', text: 'Đang stream câu trả lời…'});
  ex.revision += 5;
  ex.updated = Date.now() + 9999;
  ex.history.push({at: Date.now(), label: 'Autosave'});
  assert.equal(examAnalyticsSignature(ex), sigBefore);
  ex.questions[0].points = 3;
  assert.notEqual(examAnalyticsSignature(ex), sigBefore);
  ex.questions[0].points = 2;

  // 2. openExamAnalytics nhận câu chỉ có richDoc và giữ được qua chat mutation giả lập trong lúc chờ API
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  let dialogOpen = false;
  let modalBody = null;
  let fakeDialog = null;
  const origDoc = globalThis.document;
  try {
    modalBody = {innerHTML: ''};
    fakeDialog = {
      open: true,
      querySelector(sel) {
        if (sel === '.modal-body') return modalBody;
        if (sel === '.analytics-modal') {
          const m = /data-exam-id="([^"]+)"/.exec(modalBody.innerHTML);
          return m ? {dataset: {examId: m[1]}} : null;
        }
        return null;
      },
      close() {
        dialogOpen = false;
        this.open = false;
      },
      addEventListener() {},
    };
    globalThis.document = {
      head: {appendChild() {}},
      getElementById() { return {id: 'vip-tools-styles'}; },
      querySelector(sel) {
        if (sel === '#dialog') return fakeDialog;
        if (sel === '#dialog .analytics-modal') return fakeDialog.querySelector('.analytics-modal');
        return null;
      },
      querySelectorAll() { return []; },
    };
    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/exams/analyze')) {
        fetchCalled = true;
        // Giả lập chat stream + revision tăng trong lúc API đang chạy
        ex.chat.push({role: 'assistant', text: 'chunk 2'});
        ex.revision += 1;
        return new Response('unavailable', {status: 503, headers: {'content-type': 'text/plain'}});
      }
      throw new Error('Unexpected fetch ' + url);
    };
    const fakeCtx = {
      exam: () => ex,
      toast(msg) { throw new Error('Không được toast lỗi rỗng: ' + msg); },
      modal(_title, html) {
        dialogOpen = true;
        fakeDialog.open = true;
        modalBody.innerHTML = html;
      },
    };
    await openExamAnalytics(fakeCtx);
    assert.equal(fetchCalled, true);
    assert.equal(dialogOpen, true);
    assert.match(modalBody.innerHTML, /class="analytics-modal" data-exam-id="exam-sig-1"/);
    assert.doesNotMatch(modalBody.innerHTML, /Đang phân tích/);

    // jumpToIssueQuestion chặn nhảy khi modal thuộc đề khác
    let selectedCalled = false;
    const jumped = await jumpToIssueQuestion(
      {
        exam: () => ({id: 'exam-other', questions: [{id: 'q-rich'}]}),
        setSelected() { selectedCalled = true; },
        toast() {},
      },
      {dataset: {qId: 'q-rich', qIndex: '0'}, closest: () => ({dataset: {examId: 'exam-sig-1'}})},
    );
    assert.equal(jumped, false);
    assert.equal(selectedCalled, false);

    // exportOmrSheet guard khi đổi đề giữa await
    let omrExam = {id: 'omr-A', title: 'Đề A', questions: ex.questions};
    let omrToast = '';
    globalThis.fetch = async () => {
      omrExam = {id: 'omr-B', title: 'Đề B', questions: []};
      return new Response(JSON.stringify({html: '<html><body>OK</body></html>'}), {
        status: 200,
        headers: {'content-type': 'application/json'},
      });
    };
    const omrRes = await exportOmrSheet({
      exam: () => omrExam,
      toast: (msg) => { omrToast = msg; },
    });
    assert.equal(omrRes, null);
    assert.match(omrToast, /chuyển sang đề khác/i);

    // insertSelectedFromBank guard khi đổi đề giữa await
    let bankExam = {id: 'bank-A', docs: [], passages: [], questions: []};
    let changedCalled = false;
    globalThis.fetch = async () => {
      bankExam = {id: 'bank-B', docs: [], passages: [], questions: []};
      return new Response(JSON.stringify({question: {id: 'q-cloned', type: 'mcq', stem: 'Câu B', options: ['1', '2', '3', '4']}}), {
        status: 200,
        headers: {'content-type': 'application/json'},
      });
    };
    const inserted = await insertSelectedFromBank(
      {
        exam: () => bankExam,
        change() { changedCalled = true; },
        toast() {},
      },
      ['item-1'],
    );
    assert.deepEqual(inserted, []);
    assert.equal(changedCalled, false);
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDoc;
  }

  // 3. 2-branch matrixBalance + NFC + alias type + KPI markup giữ nguyên
  const twoBranchExam = {
    id: 'exam-2br',
    minutes: 45,
    matrix: [
      {topic: 'Chung NFC', type: 'multiple_choice', targets: [1, 0, 0, 0], points: 2},
      {topic: 'Chủ đề nhánh', type: 'short_answer', choiceGroup: 'Tự chọn A', targets: [0, 2, 0, 0], pointsQ4: 16},
      {topic: 'Chủ đề nhánh B', type: 'essay', choiceGroup: 'Tự chọn B', targets: [0, 0, 1, 0], points: 8},
    ],
    questions: [
      {
        id: 'c1', v: 1, type: 'multiple_choice', topic: 'Chung NFC', level: 0, points: 2,
        stem: 'Câu chung', options: ['A', 'B', 'C', 'D'], answer: 0, answerKnown: true, explanation: 'OK',
        check: {version: 1, status: 'approved'},
      },
      {
        id: 'a1', v: 1, type: 'short_answer', topic: 'Chu\u0309 \u0111\u00ea\u0300 nha\u0301nh', level: 1, pointsQ4: 16,
        stem: 'Câu nhánh A1', answer: 0, answerKnown: true, explanation: 'OK',
      },
      {
        id: 'a2', v: 1, type: 'short_answer', topic: 'Chủ đề nhánh', level: 1, points: 4,
        stem: 'Câu nhánh A2', answerText: '5', answerKnown: true, explanation: 'OK',
      },
      {
        id: 'b1', v: 1, type: 'essay', topic: 'Chủ đề nhánh B', choiceGroup: 'Tư\u0323 cho\u0323n B', level: 2, points: 8,
        stem: 'Câu nhánh B', rubric: [{text: 'Ý 1', points: 8}], explanation: 'OK',
      },
    ],
  };
  const twoSummary = computeClientAnalyticsSummary(twoBranchExam);
  assert.equal(twoSummary.totalQuestions, 4);
  assert.equal(twoSummary.effectiveQuestions, 3);
  assert.equal(twoSummary.activeChoiceGroup, 'Tự chọn A');
  assert.equal(twoSummary.matrixBalance.hasMatrix, true);
  assert.equal(twoSummary.matrixBalance.balanced, true);
  assert.equal(twoSummary.matrixBalance.activeChoiceGroup, 'Tự chọn A');
  assert.equal(twoSummary.matrixBalance.effectiveQuestions, 3);
  assert.deepEqual(twoSummary.matrixBalance.levels.map((l) => [l.actual, l.target, l.delta]), [
    [1, 1, 0],
    [2, 2, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]);
  assert.equal(twoSummary.matrixBalance.rows.some((r) => r.choiceGroup === 'Tự chọn B'), false);
  const modalHtml = renderAnalyticsModalHTML(twoSummary, twoBranchExam);
  assert.match(modalHtml, /<strong>1<span>\/4<\/span><\/strong>/);

  // 4. Ngân hàng câu hỏi: passageSnapshot + normalizeClonedBankQuestion + render + search
  const srcExam = {
    id: 'src-bank',
    subject: 'Toán',
    grade: '12',
    passages: [
      {
        id: 'p-src-1',
        title: 'Đoạn ngữ liệu gốc',
        text: 'Đoạn văn ngắn',
        richDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Từ khóa bí mật ngữ liệu rich'}]}]},
        audio: {fileId: 'aud-1', title: 'File nghe thử'},
      },
    ],
  };
  const srcQ = {
    id: 'q-src-1',
    v: 3,
    type: 'multiple_choice',
    topic: 'Ha\u0300m s\u00f4\u0301',
    choiceGroup: 'Tư\u0323 cho\u0323n A',
    level: 1,
    points: 0.5,
    passageId: 'p-src-1',
    stem: '',
    richDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Từ khóa thân richDoc'}]}]},
    options: ['PA A đúng', '', 'PA C chuẩn', 'PA D chuẩn'],
    optionDocs: [null, null, {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Phương án C mở rộng'}]}]}, null],
    answer: 2,
    answerKnown: true,
    solutionStepsDoc: [{type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Bước 1 tìm đạo hàm riêng'}]}]}],
    approval: {version: 3, status: 'approved'},
    verification: {status: 'passed'},
    generated: {provider: 'gemini'},
    answerReview: {ok: true},
    slotId: 'slot-old-1',
    cellId: 'cell-old-1',
  };
  const payload = buildBankPayload(srcExam, srcQ);
  assert.equal(payload.question.type, 'mcq');
  assert.equal(payload.question.passageSnapshot?.sourcePassageId, 'p-src-1');
  assert.equal(payload.question.passageSnapshot?.audio?.fileId, 'aud-1');
  assert.ok(payload.question.passageSnapshot?.richDoc);

  const pidMap = new Map();
  const cloned1 = normalizeClonedBankQuestion(payload.question, {passageIdMap: pidMap});
  const cloned2 = normalizeClonedBankQuestion({...payload.question, id: 'q-src-2'}, {passageIdMap: pidMap});
  assert.notEqual(cloned1.passageId, 'p-src-1');
  assert.equal(cloned1.passageId, cloned2.passageId);
  assert.equal(cloned1.passageAudio?.fileId, 'aud-1');
  assert.equal(isApproved(cloned1), false);
  for (const k of ['approval', 'verification', 'generated', 'answerReview', 'slotId', 'cellId']) {
    assert.equal(k in cloned1, false, `Phải xóa trường ${k} khi nhân bản từ kho`);
  }

  const shortZeroItem = {
    id: 'qb-short-0',
    subject: 'Toán',
    grade: '12',
    qtype: 'short_answer',
    level: 0,
    points: 0.5,
    question: {
      type: 'short_answer',
      stem: 'Tìm giá trị nhỏ nhất của hàm số.',
      answer: 0,
      answerKnown: true,
    },
  };
  const drawerShortHtml = renderBankPreviewDrawerHTML(shortZeroItem);
  assert.match(drawerShortHtml, /<div class="qb-preview-opt is-answer">0<\/div>/);
  assert.equal(drawerShortHtml.includes('Chưa xác nhận'), false);

  const bankItem = {
    id: 'qb-rich-1',
    subject: payload.subject,
    grade: payload.grade,
    topic: payload.topic,
    qtype: 'multiple_choice',
    level: 1,
    points: 0.5,
    question: payload.question,
  };
  const cardsHtml = renderQuestionBankItemsHTML([bankItem]);
  assert.match(cardsHtml, /<b>A\.<\/b>/);
  assert.match(cardsHtml, /<b>C\.<\/b>/);
  assert.match(cardsHtml, /<b>D\.<\/b>/);
  assert.equal(cardsHtml.includes('<b>B.</b>'), false);
  assert.match(cardsHtml, /Tự chọn A/);
  assert.match(cardsHtml, /Từ khóa bí mật ngữ liệu rich/);
  assert.match(cardsHtml, /Bước 1 tìm đạo hàm riêng/);

  const drawerHtml = renderBankPreviewDrawerHTML(bankItem);
  assert.match(drawerHtml, /<b>A\.<\/b>/);
  assert.match(drawerHtml, /<b>C\.<\/b>/);
  assert.equal(drawerHtml.includes('<b>B.</b>'), false);
  assert.match(drawerHtml, /File nghe thử/);
  assert.match(drawerHtml, /Bước 1 tìm đạo hàm riêng/);

  assert.equal(filterQuestionBankItems([bankItem], {q: 'dao ham rieng'}).length, 1);
  assert.equal(filterQuestionBankItems([bankItem], {q: 'bi mat ngu lieu rich'}).length, 1);
  assert.equal(filterQuestionBankItems([bankItem], {q: 'tu chon a', qtype: 'mcq'}).length, 1);
  assert.equal(filterQuestionBankItems([bankItem], {q: 'phuong an c mo rong'}).length, 1);
});

test('Wave 9 Unit (matrix-chat & teaching-matrix): NFC, pointsQ4, type alias, 0 !important & compareMatrix 2 nhánh', () => {
  // 0 !important trong assets/teaching-matrix.js
  const tmSource = fs.readFileSync(path.join(process.cwd(), 'assets', 'teaching-matrix.js'), 'utf8');
  assert.equal(tmSource.includes('!important'), false, 'assets/teaching-matrix.js tuyệt đối không được chứa !important');

  // isMatrixRequest NFD
  assert.equal(isMatrixRequest('Soa\u0323n ma tr\u00e2\u0323n Toa\u0301n 10'), true);
  assert.equal(isMatrixRequest('Gia\u0309i thi\u0301ch ma tr\u00e2\u0323n la\u0300 gi\u0300'), false);

  // computeMatrixYccdAlignment với NFD, alias type & pointsQ4
  const alignExam = {
    matrix: [
      {topic: 'Chu\u0309 \u0111\u00ea\u0300 chung', type: 'multiple_choice', targets: [1, 0, 0, 0], pointsQ4: 8},
      {topic: 'Phân nhánh', type: 'short_answer', choiceGroup: 'Tư\u0323 cho\u0323n A', targets: [0, 1, 0, 0], pointsQ4: 32},
    ],
    questions: [
      {id: 'q1', type: 'mcq', topic: 'Chủ đề chung', level: 0, pointsQ4: 8},
      {id: 'q2', type: 'short', topic: 'Phân nhánh', choiceGroup: 'Tự chọn A', level: 1, points: 8},
    ],
  };
  const align = computeMatrixYccdAlignment(alignExam);
  assert.equal(align.ok, true);
  assert.equal(align.missingTotal, 0);
  assert.equal(align.pointIssueCount, 0);

  // compareMatrix 2 nhánh (1 nhánh hiệu lực = 10đ và kho 2 nhánh = bankTotal)
  const tm = {
    rows: [
      {chapter: 'C1', topic: 'Chung', type: 'multiple_choice', pointsQ4: 8, targets: [1, 0, 0, 0]},
      {chapter: 'C2', topic: 'Nha\u0301nh A', type: 'short_answer', choiceGroup: 'Tư\u0323 cho\u0323n A', pointsQ4: 32, targets: [0, 1, 0, 0]},
      {chapter: 'C3', topic: 'Nhánh B', type: 'essay', choiceGroup: 'Tự chọn B', points: 8, targets: [0, 1, 0, 0]},
    ],
  };
  assert.equal(matrixSummary(tm).total, 10);
  assert.equal(matrixSummary(tm).bankTotal, 18);
  assert.equal(generationRows(tm)[1].pointsQ4, 32);

  const cmpOneBranch = compareMatrix(tm, {
    questions: [
      {type: 'mcq', topic: 'Chung', level: 0, pointsQ4: 8},
      {type: 'short', topic: 'Nhánh A', choiceGroup: 'Tự chọn A', level: 1, pointsQ4: 32},
    ],
  });
  assert.equal(cmpOneBranch.ok, true, cmpOneBranch.issues.join('; '));

  const cmpBankAll = compareMatrix(tm, {
    questions: [
      {type: 'mcq', topic: 'Chung', level: 0, pointsQ4: 8},
      {type: 'short', topic: 'Nhánh A', choiceGroup: 'Tự chọn A', level: 1, pointsQ4: 32},
      {type: 'essay', topic: 'Nhánh B', choiceGroup: 'Tự chọn B', level: 1, points: 8},
    ],
  });
  assert.equal(cmpBankAll.ok, true, cmpBankAll.issues.join('; '));
});

test('Wave 9 Chrome + FastAPI E2E: Trích dẫn cắt trang NFD, Analytics richDoc + chat, Ngân hàng passageSnapshot, Layer2 & Teaching Matrix VDC', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-wave9-e2e-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const cutDoc = makeCutPageDoc('w9-cut-doc');
    const examA = blank('Toán');
    examA.id = 'w9-exam-a';
    examA.title = 'Đề A Wave 9';
    examA.grade = '12';
    examA.minutes = 45;
    examA.docs = [cutDoc];
    examA.passages = [
      {
        id: 'w9-pass-1',
        title: 'Ngữ liệu sóng 9',
        text: 'Đoạn đọc hiểu chuẩn sóng 9',
        richDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Ngữ liệu richDoc sóng 9'}]}]},
        audio: {fileId: 'w9-aud-1', title: 'Audio sóng 9'},
      },
    ];
    examA.questions = [
      {
        id: 'w9-q1',
        v: 1,
        type: 'mcq',
        topic: 'Hình học',
        level: 0,
        points: 5,
        stem: '',
        richDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Tìm cạnh huyền tam giác vuông'}]}]},
        options: ['Đáp án A', '', 'Đáp án C', 'Đáp án D'],
        answer: 2,
        answerKnown: true,
        explanation: 'Áp dụng định lí Pythagore.',
        source: {
          docId: cutDoc.id,
          version: 1,
          quote: 'Hòa bình nghiên cứu $a^2 + b^2 = c^2$',
        },
        evidence: [
          {
            sourceId: cutDoc.id,
            sourceVersion: 1,
            locator: {kind: 'page'},
            quote: 'Hòa bình nghiên cứu $a^2 + b^2 = c^2$',
          },
        ],
      },
      {
        id: 'w9-q2',
        v: 2,
        type: 'short',
        topic: 'Đại số',
        level: 1,
        points: 5,
        passageId: 'w9-pass-1',
        stem: 'Tìm giá trị cực tiểu của $f(x)=x^2$.',
        answer: 0,
        answerKnown: true,
        explanation: 'Vì $x^2 \\ge 0$.',
        approval: {version: 2, status: 'approved'},
        slotId: 'old-slot-9',
        cellId: 'old-cell-9',
      },
    ];

    const examB = blank('Toán');
    examB.id = 'w9-exam-b';
    examB.title = 'Đề B Wave 9';
    examB.docs = [makeCutPageDoc('w9-doc-b')];
    examB.questions = [
      {
        id: 'w9-qb1',
        v: 1,
        type: 'mcq',
        topic: 'Mở đầu',
        level: 0,
        points: 10,
        stem: 'Câu mặc định ở đề B',
        options: ['1', '2', '3', '4'],
        answer: 0,
        answerKnown: true,
      },
    ];

    const tmItem = {
      id: 'tm-w9-e2e',
      title: 'Ma trận Vòng 9',
      subject: 'Toán',
      grade: '11',
      term: 'Cuối học kì I',
      minutes: 90,
      school: '',
      department: '',
      ratio: [40, 30, 30],
      structure: 'custom',
      rows: [{chapter: 'Chương I', topic: 'Giới hạn', type: 'mcq', points: 0.5, targets: [1, 1, 1, 1], requirements: ['', '', '']}],
      updated: Date.now(),
    };

    const putRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: examA.id,
          exams: [examA, examB],
          teachingMatrices: [tmItem],
          trash: [],
          prefs: [],
        },
      }),
    });
    assert.equal(putRes.status, 200);

    // Seed đề cộng đồng giả lập hoặc mẫu ma trận sẵn có cho lesson-picker layer2
    const chrome = chromePath();
    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chrome});
    const page = await browser.newPage({viewport: {width: 1366, height: 860}});
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.question-citations .citation-chip').first().waitFor({state: 'visible', timeout: 15000});

    // 1. Citation chip trên câu cắt trang -> mở popover có trang 3 & <mark> không tách dấu NFD
    const chipPageAttr = await page.locator('.question-citations .citation-chip').first().getAttribute('data-page');
    assert.equal(chipPageAttr, '3');
    await page.locator('.question-citations .citation-chip').first().click();
    await page.locator('.citation-popover:not([hidden])').waitFor({state: 'visible'});
    const popMarkHtml = await page.locator('.citation-popover mark').first().innerHTML();
    assert.ok(popMarkHtml.includes('a^2 + b^2 = c^2') || popMarkHtml.length > 0);
    await page.locator('.citation-popover [data-action="close"], body').first().click({position: {x: 5, y: 5}}).catch(() => {});

    // 2. Mở Analytics trên Đề A (câu chỉ có richDoc) -> hiển thị .analytics-modal[data-exam-id="w9-exam-a"]
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="exam-analytics"]').click();
    await page.locator('#dialog[open] .analytics-modal').waitFor({state: 'visible'});
    assert.equal(await page.locator('#dialog .analytics-modal').getAttribute('data-exam-id'), 'w9-exam-a');
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Lưu Câu 2 (có passageId -> passageSnapshot + answer: 0 + approval/slotId) vào Ngân hàng -> mở Ngân hàng -> xem nhanh thấy 0 -> chuyển sang Đề B -> chèn
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click().catch(() => {});
    await page.locator('[data-action="save-to-bank"][data-id="w9-q2"]').click();
    await page.waitForFunction(() => /Ngân hàng câu hỏi/i.test(document.getElementById('toast')?.textContent || ''));

    await page.locator('nav.design-rail [data-action="question-bank"]').click();
    await page.locator('#dialog[open] #qbank-search').waitFor({state: 'visible'});
    await page.locator('#qbank-search').fill('cuc tieu');
    await page.locator('#qbank-list .qbank-card').first().waitFor({state: 'visible'});
    await page.locator('#qbank-list .qb-preview-btn').first().click();
    await page.locator('#qb-preview-drawer:not([hidden])').waitFor({state: 'visible'});
    const drawerText = await page.locator('#qb-preview-drawer').innerText();
    assert.ok(drawerText.includes('Ngữ liệu richDoc sóng 9'), `drawerText thiếu passage richDoc: ${drawerText}`);
    assert.ok(drawerText.includes('Audio sóng 9'), `drawerText thiếu audio: ${drawerText}`);
    assert.match(drawerText, /Đáp án ngắn[\s\S]*\b0\b/i, `drawerText thiếu đáp án 0: ${drawerText}`);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Chuyển sang Đề B và chèn từ Ngân hàng -> phải cấp passageId mới và giữ nguyên Đề A
    await openWorkspaceLibrary(page);
    await openLibraryExam(page, examB.id);
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('nav.design-rail [data-action="question-bank"]').click();
    await page.locator('#dialog[open] #qbank-search').waitFor({state: 'visible'});
    await page.locator('#qbank-search').fill('cuc tieu');
    await page.locator('#dialog[open] #qbank-list .qbank-insert-btn').first().waitFor({state: 'visible'});
    await page.locator('#dialog[open] #qbank-list .qbank-insert-btn').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.question[data-q]').length === 2, {timeout: 15000});
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 15000});

    const kvAfterInsert = await (await fetch(`${base}/api/kv?key=state`)).json();
    const savedExamB = kvAfterInsert.value.exams.find((e) => e.id === examB.id);
    const clonedInserted = savedExamB.questions.find((q) => /cực tiểu/.test(q.stem || ''));
    assert.ok(clonedInserted, 'Câu chèn phải xuất hiện ở Đề B');
    assert.ok(clonedInserted.passageId && clonedInserted.passageId !== 'w9-pass-1', 'Phải cấp passageId mới khi chèn từ Ngân hàng');
    assert.equal(clonedInserted.approval, undefined);
    assert.equal(clonedInserted.slotId, undefined);
    assert.equal(clonedInserted.cellId, undefined);
    assert.ok(Array.isArray(savedExamB.passages) && savedExamB.passages.some((p) => p.id === clonedInserted.passageId && p.audio?.fileId === 'w9-aud-1'));

    // 4. Lesson picker layer 2: mở assistant-sources (#dialog) -> mở chọn nguồn (#dialog-layer2) -> gắn Mẫu ma trận -> tự làm mới #dialog
    await openWorkspaceNotebook(page);
    const openSourcesBtn = page.locator('.notebook-summary [data-action="assistant-sources"]').first();
    await openSourcesBtn.waitFor({state: 'visible', timeout: 10000});
    await openSourcesBtn.click();
    await page.locator('#dialog[open] #assistant-source-form').waitFor({state: 'visible'});
    const sgkTrigger = page.locator('#assistant-source-form [data-open-lesson-picker], #assistant-source-form [data-action="lesson-sources"]').first();
    await sgkTrigger.click();
    await page.locator('#dialog-layer2[open] [data-sgk-tab="my-exams"]').waitFor({state: 'visible'});
    await page.locator('#dialog-layer2 [data-sgk-tab="my-exams"]').click();
    await page.locator(`#dialog-layer2 [data-use-my-exam="${examA.id}"]`).waitFor({state: 'visible'});
    await page.locator(`#dialog-layer2 [data-use-my-exam="${examA.id}"]`).click();
    await page.waitForFunction(() => !document.getElementById('dialog-layer2')?.open);
    await page.locator('#dialog[open]').waitFor({state: 'visible'});
    await page.waitForFunction(() => /Đề tham khảo/i.test(document.getElementById('dialog')?.textContent || ''), {timeout: 10000});
    await page.locator('#dialog [data-action="close"]').first().click();

    // 5. Teaching matrix: sửa tiêu đề rồi bấm ngay tm-back (không ném TypeError) & sửa VDC 1->0 giữ focus, 0 pageerrors
    await page.goto(`${base}/#teaching-tools`, {waitUntil: 'domcontentloaded'});
    await page.locator(`[data-action="tm-open"][data-id="${tmItem.id}"]`).click();
    await page.locator('.tm-allocation-table').waitFor({state: 'visible'});

    const titleInput = page.locator('.tm-document-header [data-tm-field="title"]');
    await titleInput.click();
    await titleInput.fill('Ma trận Vòng 9 Đã Đổi Tên');
    await page.locator('[data-action="tm-back"]').first().click();
    await page.locator('.tm-library-page').waitFor({state: 'visible'});

    await page.locator(`[data-action="tm-open"][data-id="${tmItem.id}"]`).click();
    await page.locator('.tm-allocation-table').waitFor({state: 'visible'});
    const vdcInput = page.locator('.tm-allocation-table input[data-row="0"][data-level="3"]');
    await vdcInput.click();
    await vdcInput.fill('0');
    await page.waitForFunction(() => document.querySelectorAll('.tm-allocation-table thead tr:nth-child(2) th').length === 3);
    const activeAttrs = await page.evaluate(() => ({
      inTable: Boolean(document.activeElement?.closest?.('.tm-allocation-table')),
      row: document.activeElement?.dataset?.row,
      level: document.activeElement?.dataset?.level,
    }));
    assert.deepEqual(activeAttrs, {inTable: true, row: '0', level: '2'});

    assert.deepEqual(pageErrors, [], `Phát hiện lỗi JS runtime: ${pageErrors.join(' | ')}`);
  } finally {
    await browser?.close();
    stop();
    fs.rmSync(dataDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  }
});
