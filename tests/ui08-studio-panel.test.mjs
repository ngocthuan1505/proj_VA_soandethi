import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDIO_KINDS,
  buildStudioCreatePayload,
  buildStudioSelectedSources,
  formatDraftQuizAnswer,
  formatDraftQuizLevel,
  formatStudioKindLabel,
  formatStudioSourceCount,
  renderStudioArtifactListHTML,
  renderStudioViewerHTML,
  studioEndpoint,
} from '../studio-panel.js';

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
