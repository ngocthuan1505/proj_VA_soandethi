import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  STUDIO_KINDS,
  applyStudioArtifactToExam,
  buildQuestionsFromStudioArtifact,
  buildStudioCreatePayload,
  buildStudioPrintHTML,
  buildStudioSelectedSources,
  formatDraftQuizAnswer,
  formatDraftQuizLevel,
  formatStudioArtifactPlainText,
  formatStudioKindLabel,
  formatStudioSourceCount,
  renderStudioArtifactListHTML,
  renderStudioViewerHTML,
  saveStudioQuestionsToBank,
  studioEndpoint,
} from '../assets/ui/studio-panel.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sampleExam(overrides = {}) {
  return {
    id: 'exam-ui08-1',
    title: 'Đề kiểm tra Hình học 10',
    subject: 'Toán',
    grade: '10',
    sourceSendConsent: false,
    strictTeacherOnly: true,
    assistantSources: ['doc-1', 'doc-empty'],
    docs: [
      {
        id: 'doc-1',
        name: 'Bài giảng Hệ thức lượng.docx',
        version: 2,
        kind: 'docx',
        text: 'Định lí côsin: a^2 = b^2 + c^2 - 2bc cos A.',
        pages: [{number: 1, text: 'Định lí côsin: a^2 = b^2 + c^2 - 2bc cos A.'}],
      },
      {
        id: 'doc-empty',
        name: 'Ghi chú trống',
        version: 1,
        notebookNote: true,
        text: '   ',
        pages: [{number: 1, text: ''}],
      },
      {
        id: 'doc-unselected',
        name: 'Tài liệu không chọn.txt',
        version: 1,
        kind: 'text',
        text: 'Nội dung không được gửi vào Studio.',
        pages: [{number: 1, text: 'Nội dung không được gửi vào Studio.'}],
      },
    ],
    ...overrides,
  };
}

test('UI08: đủ 3 loại học liệu và endpoint theo examId', () => {
  assert.deepEqual(STUDIO_KINDS.map(k => k.id), ['study_guide', 'flashcards', 'draft_quiz']);
  assert.equal(formatStudioKindLabel('study_guide'), 'Đề cương ôn tập');
  assert.equal(formatStudioKindLabel('flashcards'), 'Thẻ hỏi–đáp');
  assert.equal(formatStudioKindLabel('draft_quiz'), 'Bài trắc nghiệm nháp');
  assert.equal(studioEndpoint('exam A/1'), '/api/exams/exam%20A%2F1/studio?teacher=true&audience=teacher');
  assert.equal(studioEndpoint('exam-1', 'art-9'), '/api/exams/exam-1/studio/art-9?teacher=true&audience=teacher');
});

test('UI08: buildStudioCreatePayload chỉ gửi đúng nguồn đã chọn ở UI07 và truyền đúng sourceSendConsent', () => {
  const exam = sampleExam({sourceSendConsent: false});
  const sources = buildStudioSelectedSources(exam);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].id, 'doc-1');
  assert.equal(sources[0].version, 2);
  assert.equal(sources[0].pages.length, 1);

  const payload = buildStudioCreatePayload(exam, 'flashcards', {useAi: true, count: 5});
  assert.equal(payload.kind, 'flashcards');
  assert.deepEqual(payload.sourceIds, ['doc-1']);
  assert.equal(payload.selectedSources.length, 1);
  assert.equal(payload.sourceSendConsent, false);
  assert.equal(payload.useAi, true);
  assert.equal(payload.teacher, true);
  assert.equal(payload.audience, 'teacher');
  assert.equal(payload.strictTeacherOnly, true);
  assert.equal(payload.count, 5);

  const consented = buildStudioCreatePayload(sampleExam({sourceSendConsent: true}), 'draft_quiz');
  assert.equal(consented.sourceSendConsent, true);
  assert.equal(consented.useAi, false);
});

test('UI08: danh sách Studio hiển thị trống, tên, loại và số nguồn', () => {
  const emptyHtml = renderStudioArtifactListHTML([]);
  assert.match(emptyHtml, /data-studio-empty/);
  assert.match(emptyHtml, /chưa có học liệu Studio/);

  const items = [
    {id: 'a1', kind: 'study_guide', title: 'Đề cương chương 3', sources: [{sourceId: 'd1'}, {sourceId: 'd2'}]},
    {id: 'a2', kind: 'flashcards', title: 'Thẻ công thức lượng giác', sources: [{sourceId: 'd1'}]},
    {id: 'a3', kind: 'draft_quiz', title: 'Trắc nghiệm nháp 4 câu', sources: []},
  ];
  assert.equal(formatStudioSourceCount(items[0]), '2 nguồn');
  assert.equal(formatStudioSourceCount(items[2]), '0 nguồn');

  const listHtml = renderStudioArtifactListHTML(items, 'a2');
  assert.match(listHtml, /Đề cương chương 3/);
  assert.match(listHtml, /Đề cương ôn tập/);
  assert.match(listHtml, /2 nguồn/);
  assert.match(listHtml, /Thẻ hỏi–đáp/);
  assert.match(listHtml, /Bài trắc nghiệm nháp/);
  assert.match(listHtml, /class="studio-item is-active" data-studio-id="a2"/);
});

test('UI08: viewer hiển thị đúng 3 loại học liệu, lật 2 mặt flashcards và cảnh báo không ghi đè draft_quiz', () => {
  const guideHtml = renderStudioViewerHTML({
    id: 'sg-1',
    kind: 'study_guide',
    title: 'Đề cương Hệ thức lượng',
    sources: [{sourceId: 'doc-1', name: 'Bài giảng.docx', version: 2}],
    sections: [{heading: 'Định lí côsin', summary: 'Tính cạnh khi biết 2 cạnh và góc xen giữa.', bullets: ['Áp dụng cho mọi tam giác'], page: 1}],
  });
  assert.match(guideHtml, /Định lí côsin/);
  assert.match(guideHtml, /Bài giảng\.docx \(v2\)/);

  const cardArtifact = {
    id: 'fc-1',
    kind: 'flashcards',
    title: 'Thẻ ôn tập',
    sources: [{sourceId: 'doc-1', name: 'Bài giảng.docx', version: 1}],
    items: [{id: 'c1', front: 'Công thức định lí côsin?', back: 'a^2 = b^2 + c^2 - 2bc cos A', page: 1}],
  };
  const frontHtml = renderStudioViewerHTML(cardArtifact, {cardIndex: 0, flipped: false});
  assert.match(frontHtml, /data-flipped="false"/);
  assert.match(frontHtml, /Công thức định lí côsin\?/);
  assert.doesNotMatch(frontHtml, /2bc cos A/);

  const backHtml = renderStudioViewerHTML(cardArtifact, {cardIndex: 0, flipped: true});
  assert.match(backHtml, /data-flipped="true"/);
  assert.match(backHtml, /2bc cos A/);

  const draftArtifact = {
    id: 'dq-1',
    kind: 'draft_quiz',
    title: 'Trắc nghiệm nháp',
    sources: [{sourceId: 'doc-1', name: 'Bài giảng.docx', version: 1}],
    questions: [{id: 'q1', stem: 'Định lí côsin viết như thế nào?', options: ['a² = b² + c² - 2bc cos A', 'a² = b² + c²'], answer: 'A', explanation: 'Theo SGK Toán 10.'}],
  };
  const hiddenAns = renderStudioViewerHTML(draftArtifact, {showAnswers: false});
  assert.match(hiddenAns, /không ghi đè câu hỏi trong đề đang soạn/);
  assert.doesNotMatch(hiddenAns, /data-studio-draft-answer/);

  const shownAns = renderStudioViewerHTML(draftArtifact, {showAnswers: true});
  assert.match(shownAns, /data-studio-draft-answer/);
  assert.match(shownAns, /Theo SGK Toán 10/);
});

test('UI08: draft_quiz ánh xạ chuẩn answer 0..3 và level 0..3 theo hợp đồng BE14', () => {
  assert.equal(formatDraftQuizAnswer(0), 'A');
  assert.equal(formatDraftQuizAnswer(1), 'B');
  assert.equal(formatDraftQuizAnswer(2), 'C');
  assert.equal(formatDraftQuizAnswer(3), 'D');
  assert.equal(formatDraftQuizAnswer('B'), 'B');
  assert.equal(formatDraftQuizAnswer('42'), '42');
  assert.equal(formatDraftQuizAnswer(null), 'Chưa xác định');
  assert.equal(formatDraftQuizAnswer(undefined), 'Chưa xác định');
  assert.equal(formatDraftQuizAnswer(''), 'Chưa xác định');

  assert.equal(formatDraftQuizLevel(0), 'Nhận biết');
  assert.equal(formatDraftQuizLevel(1), 'Thông hiểu');
  assert.equal(formatDraftQuizLevel(2), 'Vận dụng');
  assert.equal(formatDraftQuizLevel(3), 'Vận dụng cao');
  assert.equal(formatDraftQuizLevel('Thông hiểu'), 'Thông hiểu');
  assert.equal(formatDraftQuizLevel(null), '');

  const html = renderStudioViewerHTML({
    id: 'dq-be14',
    kind: 'draft_quiz',
    title: 'Trắc nghiệm nháp BE14',
    sources: [{sourceId: 'doc-1', name: 'SGK.pdf', version: 1}],
    questions: [
      {id: 'q0', level: 0, topic: 'Côsin', stem: 'Câu 0?', options: ['Đúng A', 'Sai B', 'Sai C', 'Sai D'], answer: 0, explanation: 'Chọn A.'},
      {id: 'q2', level: 2, topic: 'Heron', stem: 'Câu 2?', options: ['A', 'B', 'Đúng C', 'D'], answer: 2, explanation: 'Chọn C.'},
    ],
  }, {showAnswers: true});
  assert.match(html, /Nhận biết · Côsin/);
  assert.match(html, /Vận dụng · Heron/);
  assert.match(html, /<b>Đáp án gợi ý:<\/b> A/);
  assert.match(html, /<b>Đáp án gợi ý:<\/b> C/);
  assert.doesNotMatch(html, /Chưa xác định/);
});

test('UI08 Final 150%: lọc đúng selectedDocumentPages và gửi kèm selectedPages', () => {
  const multiExam = {
    id: 'exam-pages-filter',
    sourceSendConsent: true,
    strictTeacherOnly: true,
    assistantSources: ['doc-multi'],
    assistantSourcePages: {'doc-multi': [2, 3]},
    docs: [
      {
        id: 'doc-multi',
        name: 'Chuyên đề Hàm số.pdf',
        version: 3,
        kind: 'pdf',
        text: 'Trang 1 bỏ qua\n\nTrang 2 hàm bậc hai\n\nTrang 3 cực trị\n\nTrang 4 bỏ qua',
        pages: [
          {number: 1, text: 'Trang 1 bỏ qua'},
          {number: 2, title: 'Hàm bậc hai', text: 'Trang 2 hàm bậc hai'},
          {number: 3, title: 'Cực trị', text: 'Trang 3 cực trị'},
          {number: 4, text: 'Trang 4 bỏ qua'},
        ],
      },
    ],
  };

  const sources = buildStudioSelectedSources(multiExam);
  assert.equal(sources.length, 1);
  assert.deepEqual(sources[0].selectedPages, [2, 3]);
  assert.deepEqual(
    sources[0].pages.map(p => p.number),
    [2, 3],
  );
  assert.match(sources[0].text, /Trang 2 hàm bậc hai/);
  assert.match(sources[0].text, /Trang 3 cực trị/);
  assert.doesNotMatch(sources[0].text, /Trang 1 bỏ qua/);
  assert.doesNotMatch(sources[0].text, /Trang 4 bỏ qua/);

  const payload = buildStudioCreatePayload(multiExam, 'study_guide');
  assert.deepEqual(payload.selectedPages, {'doc-multi': [2, 3]});
  assert.deepEqual(payload.selectedSources[0].selectedPages, [2, 3]);
});

test('UI08 Final 150%: renderStudioViewerHTML đủ nút chọn câu, sao chép, in A4, chuyển thẻ và plain text/print an toàn', () => {
  const guide = {
    id: 'sg-a4',
    kind: 'study_guide',
    title: 'Đề cương Chương 1 <script>alert(1)</script>',
    sections: [{heading: 'Mục 1', summary: 'Tóm tắt trọng tâm.', bullets: ['Ý A', 'Ý B'], page: 2}],
  };
  const guideHtml = renderStudioViewerHTML(guide);
  assert.match(guideHtml, /data-studio-copy/);
  assert.match(guideHtml, /data-studio-print/);

  const plain = formatStudioArtifactPlainText(guide);
  assert.match(plain, /1\. Mục 1 \(Trang 2\)/);
  assert.match(plain, /- Ý A/);

  const printHtml = buildStudioPrintHTML(guide, {subject: 'Toán', grade: '10', title: 'Đề kiểm tra'});
  assert.match(printHtml, /@page\{size:A4/);
  assert.match(printHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(printHtml, /<script>alert/);

  const cardsHtml = renderStudioViewerHTML({
    id: 'fc-2',
    kind: 'flashcards',
    title: 'Thẻ ôn',
    items: [{id: 'c1', front: 'Hỏi 1', back: 'Đáp 1', page: 1}],
  });
  assert.match(cardsHtml, /data-studio-copy/);
  assert.match(cardsHtml, /data-studio-print/);
  assert.match(cardsHtml, /data-studio-apply-quiz/);
  assert.match(cardsHtml, /Chuyển thành câu hỏi ngắn vào đề/);
  assert.match(cardsHtml, /data-studio-select-card="0" checked/);

  const draftHtml = renderStudioViewerHTML(
    {
      id: 'dq-2',
      kind: 'draft_quiz',
      title: 'Trắc nghiệm nháp',
      questions: [
        {id: 'q1', stem: 'Câu 1', options: ['A', 'B'], answer: 0},
        {id: 'q2', stem: 'Câu 2', options: ['C', 'D'], answer: 1},
      ],
    },
    {selectedIndices: [1]},
  );
  assert.match(draftHtml, /data-studio-select-all/);
  assert.match(draftHtml, /data-studio-deselect-all/);
  assert.match(draftHtml, /data-studio-apply-quiz/);
  assert.match(draftHtml, /data-studio-save-bank/);
  assert.match(draftHtml, /data-studio-select-q="0"\s+aria-label/);
  assert.match(draftHtml, /data-studio-select-q="1" checked/);
});

test('UI08: học liệu đã xóa ở tab khác không được thêm từ bản đang mở', async () => {
  const exam = sampleExam({revision: 3, questions: []});
  const artifact = {id: 'da-xoa', kind: 'flashcards', items: [{front: 'Câu cũ?', back: 'Đáp án cũ.'}]};
  const before = structuredClone(exam);
  const notices = [];
  const ctx = {exam: () => exam, toast: message => notices.push(message)};
  const message = 'Không tìm thấy sản phẩm Studio trong đề hiện tại.';
  await assert.rejects(
    applyStudioArtifactToExam(ctx, artifact, [0], {
      fetchImpl: async () => Response.json({code: 'artifact_not_found', error: message}, {status: 404}),
    }),
    {code: 'artifact_not_found', message},
  );
  assert.deepEqual(exam, before);
  assert.deepEqual(notices, []);
});

test('UI08 Final 150%: đưa câu từ draft_quiz và flashcards vào cuối đề không ghi đè đề cũ, và lưu Ngân hàng', async () => {
  const exam = sampleExam({
    revision: 3,
    questions: [
      {
        id: 'orig-q-1',
        v: 1,
        type: 'mcq',
        stem: 'Câu hỏi gốc của đề.',
        options: ['Đúng', 'Sai'],
        answer: 0,
        answerKnown: true,
        source: {docId: 'doc-1', version: 2, page: 1},
      },
    ],
  });
  const toasts = [];
  const changeLabels = [];
  const ctx = {
    exam: () => exam,
    change: (label, fn) => {
      changeLabels.push(label);
      fn(exam);
      exam.revision += 1;
    },
    toast: msg => toasts.push(msg),
    render: () => {},
  };

  const draftArtifact = {
    id: 'dq-apply',
    kind: 'draft_quiz',
    title: 'Nháp 2 câu',
    sources: [{sourceId: 'doc-1', name: 'Bài giảng Hệ thức lượng.docx', version: 2}],
    questions: [
      {id: 'dq-1', type: 'mcq', level: 0, stem: 'Câu nháp 1 bị bỏ qua?', options: ['A1', 'B1'], answer: 0, page: 1},
      {id: 'dq-2', type: 'mcq', level: 2, topic: 'Côsin', stem: 'Câu nháp 2 được chọn?', options: ['A2', 'B2'], answer: 1, explanation: 'Giải thích 2', page: 2},
    ],
  };

  let sentApplyPayload = null;
  const applyRes = await applyStudioArtifactToExam(ctx, draftArtifact, [1], {
    skipPersist: true,
    syncKv: false,
    fetchImpl: async (_url, init) => {
      sentApplyPayload = JSON.parse(init.body);
      return new Response(JSON.stringify({detail: 'Not Found'}), {status: 404});
    },
  });

  assert.equal(applyRes.fallback, true);
  assert.equal(applyRes.addedCount, 1);
  assert.deepEqual(sentApplyPayload.selectedIndices, [1]);
  assert.equal(sentApplyPayload.expectedRevision, 3);
  assert.equal(sentApplyPayload.teacher, true);
  assert.equal(sentApplyPayload.audience, 'teacher');
  assert.equal(changeLabels[0], 'Đưa câu hỏi từ Studio vào đề');
  assert.equal(exam.questions.length, 2);
  assert.equal(exam.questions[0].id, 'orig-q-1');
  assert.notEqual(exam.questions[1].id, 'dq-2');
  assert.equal(exam.questions[1].v, 1);
  assert.equal(exam.questions[1].stem, 'Câu nháp 2 được chọn?');
  assert.equal(exam.questions[1].source.docId, 'doc-1');
  assert.equal(exam.questions[1].source.page, 2);
  assert.equal(toasts[0], 'Đã thêm 1 câu hỏi vào cuối đề · bấm Ctrl+Z để hoàn tác nếu cần.');

  const flashArtifact = {
    id: 'fc-apply',
    kind: 'flashcards',
    sources: [{sourceId: 'doc-1', name: 'Bài giảng Hệ thức lượng.docx', version: 2}],
    items: [{id: 'c1', front: 'Phát biểu định lí côsin?', back: 'a² = b² + c² - 2bc cos A', page: 1}],
  };
  const builtShort = buildQuestionsFromStudioArtifact(exam, flashArtifact, [0]);
  assert.equal(builtShort.length, 1);
  assert.equal(builtShort[0].type, 'short');
  assert.equal(builtShort[0].answerText, 'a² = b² + c² - 2bc cos A');
  assert.equal(builtShort[0].source.docId, 'doc-1');

  const bankPayloads = [];
  const savedCount = await saveStudioQuestionsToBank(ctx, draftArtifact, [1], {
    fetchImpl: async (_url, init) => {
      bankPayloads.push(JSON.parse(init.body));
      return new Response(JSON.stringify({item: {id: 'bank-1'}, duplicateOf: null}), {status: 201});
    },
  });
  assert.equal(savedCount, 1);
  assert.equal(bankPayloads[0].subject, 'Toán');
  assert.equal(bankPayloads[0].question.stem, 'Câu nháp 2 được chọn?');
  assert.match(toasts.at(-1), /Ngân hàng câu hỏi/);

  const offlineBank = await saveStudioQuestionsToBank(ctx, draftArtifact, [1], {
    fetchImpl: async () => new Response(JSON.stringify({detail: 'Not Found'}), {status: 404}),
  });
  assert.equal(offlineBank, 0);
  assert.match(toasts.at(-1), /Ngân hàng câu hỏi hiện chưa sẵn sàng/);

  const serverOkRes = await applyStudioArtifactToExam(ctx, draftArtifact, [0], {
    skipPersist: true,
    syncKv: false,
    fetchImpl: async () => new Response(
      JSON.stringify({
        ok: true,
        addedCount: 1,
        questions: [{id: 'srv-q-1', v: 1, type: 'mcq', stem: 'Câu từ server', options: ['A', 'B'], answer: 0, answerKnown: true}],
      }),
      {status: 200},
    ),
  });
  assert.equal(serverOkRes.ok, true);
  assert.equal(serverOkRes.addedCount, 1);
  assert.equal(exam.questions.length, 3);
  assert.equal(exam.questions[2].id, 'srv-q-1');

  const studioSrc = fs.readFileSync(path.join(ROOT, 'assets/ui/studio-panel.js'), 'utf8');
  assert.doesNotMatch(studioSrc, /\(mã \$\{res\.status\}\)/);
});
