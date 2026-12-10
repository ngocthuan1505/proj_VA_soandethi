import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {blank, clone, approveQuestion} from '../core.js';
import {renderRichDocument, documentPlain, richPositionMap, richSelection} from '../rich-document.js';
import {diffContentHTML, validateMath} from '../math-content.js';
import {answerLabel, selectedCheckSources} from '../question-check.js';
import {ensureBlocks, requestScopes, validateEdits, applyEdits, contentEqual} from '../blocks.js';
import {isQuestionEmpty, canMergeQuestions} from '../paper-flow.js';
import {
  duplicateQuestionInExam,
  renderMarkdownKatexHTML,
  dualSolutionGridHTML,
  rubricHTML,
  questionQuickActionsHTML,
  referenceSide,
  rowFlagForReverseReport,
} from '../reference.js';
import {parsePromptIntent} from '../home.js';

test('Wave 10 rich-document: bảo vệ doc rỗng, code mark trước KaTeX, mathInline rỗng, whitelist image và richPositionMap', () => {
  for (const invalid of [null, undefined, '', 42, []]) {
    assert.equal(renderRichDocument(invalid), '');
    assert.equal(documentPlain(invalid), '');
    assert.deepEqual(richPositionMap(invalid), {text: '', offsets: [], units: []});
    assert.equal(richSelection(invalid, 0, 1), null);
  }

  const codeInlineDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {type: 'text', text: '$HOME/a_1 <tag>', marks: [{type: 'code'}]},
          {type: 'text', text: ' và '},
          {type: 'text', text: '$PATH', marks: [{type: 'bold'}, {type: 'code'}]},
          {type: 'text', text: ' với '},
          {type: 'mathInline', attrs: {latex: 'x^2', display: false}},
        ],
      },
    ],
  };
  const codeHtml = renderRichDocument(codeInlineDoc);
  assert.ok(codeHtml.includes('<code class="inline-code">$HOME/a_1 &lt;tag&gt;</code>'));
  assert.ok(codeHtml.includes('<strong><code class="inline-code">$PATH</code></strong>'));
  assert.ok(!codeHtml.includes('HOME/a_1</span>'));
  assert.ok(codeHtml.includes('class="katex"'));

  const emptyMathDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {type: 'text', text: 'Trước'},
          {type: 'mathInline'},
          {type: 'mathInline', attrs: {}},
          {type: 'mathInline', attrs: {latex: ''}},
          {type: 'text', text: 'Sau'},
        ],
      },
    ],
  };
  assert.equal(documentPlain(emptyMathDoc), 'TrướcSau');
  const emptyMathHtml = renderRichDocument(emptyMathDoc);
  assert.ok(!emptyMathHtml.includes('undefined'));
  assert.ok(!emptyMathHtml.includes('$$'));

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const imgDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {type: 'image', attrs: {src: png, alt: 'Ảnh PNG'}},
          {type: 'image', attrs: {src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', alt: 'GIF'}},
          {type: 'image', attrs: {src: '/assets/demo.webp', alt: 'Nội bộ'}},
          {type: 'image', attrs: {src: 'blob:https://127.0.0.1:8000/1234', alt: 'Blob'}},
          {type: 'image', attrs: {src: 'https://example.com/a.jpg', alt: 'HTTPS'}},
          {type: 'image', attrs: {src: 'javascript:alert(1)', alt: 'XSS'}},
          {type: 'image', attrs: {src: 'data:image/svg+xml;base64,PHN2Zz4=', alt: 'SVG'}},
          {type: 'image', attrs: {src: '//evil.example/a.png', alt: 'ProtoRel'}},
        ],
      },
    ],
  };
  const imgHtml = renderRichDocument(imgDoc);
  assert.ok(imgHtml.includes(`<img src="${png}" alt="Ảnh PNG">`));
  assert.ok(imgHtml.includes('src="data:image/gif;base64,'));
  assert.ok(imgHtml.includes('src="/assets/demo.webp"'));
  assert.ok(imgHtml.includes('src="blob:https://127.0.0.1:8000/1234"'));
  assert.ok(imgHtml.includes('src="https://example.com/a.jpg"'));
  assert.ok(!imgHtml.includes('javascript:'));
  assert.ok(!imgHtml.includes('svg+xml'));
  assert.ok(!imgHtml.includes('//evil.example'));

  const selDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {type: 'text', text: 'Xem '},
          {type: 'image', attrs: {src: '/assets/fig.png', alt: 'Hình'}},
          {type: 'text', text: ' đáp án'},
        ],
      },
    ],
  };
  const map = richPositionMap(selDoc);
  assert.equal(map.text, 'Xem  đáp án');
  const imgUnit = map.units.find((u) => u.type === 'image');
  assert.deepEqual(imgUnit, {from: 5, to: 6, start: 4, end: 4, type: 'image'});
  assert.deepEqual(richSelection(selDoc, 6, 13), {start: 4, end: 11, text: ' đáp án'});
});

test('Wave 10 math-content: diffContentHTML hỗ trợ pointsQ4/step/content và validateMath bỏ qua $ trong inline code', () => {
  const html = diffContentHTML('rubric', [
    {step: 'Lập luận $\\frac{1}{2}$', pointsQ4: 2},
    {content: 'Kết luận nghiệm', pointsQ4: 1},
  ]);
  assert.ok(html.includes('<b>Bước 1.</b>'));
  assert.ok(html.includes('(0.5 điểm)'));
  assert.ok(html.includes('<b>Bước 2.</b>'));
  assert.ok(html.includes('(0.25 điểm)'));
  assert.ok(html.includes('class="katex"'));

  assert.doesNotThrow(() => validateMath('Biến `$HOME` và `$1` khi $x^2 + 1 = 0$.'));
  assert.throws(() => validateMath('Biến `$HOME` nhưng thiếu $x + 1'), /thiếu dấu đóng/);
});

test('Wave 10 question-check: selectedCheckSources khóa trang và alias q.type', () => {
  assert.deepEqual(selectedCheckSources(null, null), []);
  assert.deepEqual(selectedCheckSources({docs: null}, {source: {docId: 'd1', page: 1}}), []);

  const doc = {
    id: 'd1',
    name: 'Tài liệu',
    version: 2,
    selectedPages: [2],
    pages: [
      {number: 1, text: 'Trang 1 ngoài vùng khóa'},
      {number: 2, text: 'Trang 2 trong vùng khóa'},
      {number: 3, text: 'Trang 3 ngoài vùng khóa'},
    ],
  };
  const examLockedByDoc = {docs: [doc], assistantSources: ['d1']};
  const res1 = selectedCheckSources(examLockedByDoc, {source: {docId: 'd1', page: 1}});
  assert.deepEqual(res1.map((s) => s.locator.index), [2]);

  const examLockedByMap = {
    docs: [{...doc, selectedPages: undefined}],
    assistantSources: ['d1'],
    assistantSourcePages: {d1: [2]},
  };
  const res2 = selectedCheckSources(examLockedByMap, {source: {docId: 'd1', page: 1}});
  assert.deepEqual(res2.map((s) => s.locator.index), [2]);

  const examUnlocked={docs:[{...doc,selectedPages:undefined}],assistantSources:[]};
  const res3=selectedCheckSources(examUnlocked,{source:{docId:'d1',page:1}});
  assert.deepEqual(res3.map((s)=>s.locator.index),[1,2,3]);

  const examEmptySelected={docs:[{...doc,selectedPages:undefined}],assistantSources:[],assistantSourcePages:{d1:[]}};
  const res4=selectedCheckSources(examEmptySelected,{source:{docId:'d1',page:1}});
  assert.deepEqual(res4.map((s)=>s.locator.index),[1]);

  for (const mcqAlias of ['', 'choice', 'multichoice', 'multiple-choice']) {
    assert.equal(answerLabel(mcqAlias, 2), 'C');
  }
  for (const tfAlias of ['true-false', 'tf']) {
    assert.equal(answerLabel(tfAlias, [true, false, true, false]), '1. Đúng · 2. Sai · 3. Đúng · 4. Sai');
  }
  assert.equal(answerLabel('short-answer', '42'), '42');
  assert.equal(answerLabel('shortanswer', '3/4'), '3/4');
  assert.equal(answerLabel('tu_luan', null), 'Chưa kết luận');
});

test('Wave 10 blocks: alias q.type, barem CV 7991 bước 0.01 + pointsQ4 và xóa stale approval/check khi nâng v', () => {
  const exam = blank('Toán');
  exam.questions = [
    {
      id: 'q-mcq-alias',
      v: 1,
      type: 'multiple-choice',
      stem: 'Giải $2x = 8$.',
      options: ['1', '2', '3', '4'],
      answer: 3,
      answerKnown: true,
      points: 0.4,
      explanation: '$x = 4$.',
    },
    {
      id: 'q-short-alias',
      v: 1,
      type: 'short-answer',
      stem: 'Tìm $x$ biết $x + 1 = 5$.',
      options: [],
      answerText: '4',
      answerKnown: true,
      points: 1,
      explanation: '$x = 4$.',
      rubric: [{text: 'Đúng', points: 1}],
    },
    {
      id: 'q-essay-cv7991',
      v: 1,
      type: 'tu_luan',
      stem: 'Chứng minh biểu thức $x^2 + 1 > 0$.',
      options: [],
      answer: null,
      answerKnown: false,
      pointsQ4: 4,
      explanation: 'Vì $x^2 \\ge 0$.',
      rubric: [{text: 'Cũ', pointsQ4: 4}],
      approval: {version: 1, status: 'approved'},
      independentCheck: {verdict: 'matched', matched: true},
      answerReview: {version: 1, status: 'pending'},
    },
  ];
  ensureBlocks(exam);

  assert.equal(requestScopes(exam, 'sửa đáp án câu 1')[0].field, 'answer');
  assert.equal(requestScopes(exam, 'sửa đáp án câu 2')[0].field, 'answerText');

  assert.equal(contentEqual('rubric', [{text: 'A', pointsQ4: 2}], [{text: 'A', points: 0.5}]), true);
  assert.equal(contentEqual('rubric', [{text: 'A', points: 0.33}], [{text: 'A', points: 0.34}]), false);

  const qEssay = exam.questions[2];
  const scopeRubric = requestScopes(exam, 'sửa barem bài 3');
  assert.equal(scopeRubric[0].field, 'rubric');

  const validProposal = {
    edits: [
      {
        op: 'replace',
        blockId: qEssay.blockIds.rubric,
        content: [
          {text: 'Bước 1', points: 0.33},
          {text: 'Bước 2', points: 0.33},
          {text: 'Bước 3', points: 0.34},
        ],
      },
    ],
  };
  const validated = validateEdits(exam, validProposal, scopeRubric, validateMath);
  assert.equal(validated.edits[0].content[2].points, 0.34);

  const validTen = [
    {text: 'Bước A', points: 0.1},
    {text: 'Bước B', points: 0.2},
    {text: 'Bước C', points: 0.3},
    {text: 'Bước D', points: 0.4},
  ];
  assert.doesNotThrow(() =>
    validateEdits(exam, {edits: [{op: 'replace', blockId: qEssay.blockIds.rubric, content: validTen}]}, scopeRubric, validateMath),
  );

  assert.throws(
    () =>
      validateEdits(
        exam,
        {edits: [{op: 'replace', blockId: qEssay.blockIds.rubric, content: [{text: 'Nhỏ quá', points: 0.04}, {text: 'Còn lại', points: 0.96}]}]},
        scopeRubric,
        validateMath,
      ),
    /0,05/,
  );

  applyEdits(exam, validated.edits);
  assert.equal(qEssay.v, 2);
  assert.equal(qEssay.check, null);
  assert.equal(qEssay.approval, null);
  assert.equal(qEssay.independentCheck, null);
  assert.equal(qEssay.answerReview, null);
});

test('Wave 10 paper-flow: isQuestionEmpty xét richDoc/optionDocs/passage và canMergeQuestions chuẩn hóa alias + chặn optionDocs', () => {
  assert.equal(isQuestionEmpty({id: 'q0', stem: '', options: []}), true);
  assert.equal(
    isQuestionEmpty({
      id: 'q1',
      stem: '',
      richDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'image', attrs: {src: '/a.png'}}]}]},
    }),
    false,
  );
  assert.equal(
    isQuestionEmpty({
      id: 'q2',
      stem: '',
      optionDocs: [{type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Nội dung'}]}]}],
    }),
    false,
  );
  assert.equal(isQuestionEmpty({id: 'q3', stem: '', passageText: 'Đoạn văn ngữ liệu'}), false);
  assert.equal(
    isQuestionEmpty({
      id: 'q4',
      stem: '',
      passageRichDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Ngữ liệu rich'}]}]},
    }),
    false,
  );

  assert.equal(canMergeQuestions({id: 'a', type: 'multiple-choice', stem: 'A'}, {id: 'b', type: 'choice', stem: 'B'}), false);
  assert.equal(canMergeQuestions({id: 'a', type: 'true-false', stem: 'A'}, {id: 'b', type: 'tf', stem: 'B'}), false);
  assert.equal(
    canMergeQuestions(
      {id: 'a', type: 'tu_luan', stem: 'A', optionDocs: [{type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Opt'}]}]}]},
      {id: 'b', type: 'essay', stem: 'B'},
    ),
    false,
  );
  assert.equal(canMergeQuestions({id: 'a', type: 'tu_luan', stem: 'Phần 1'}, {id: 'b', type: 'essay', stem: 'Phần 2'}), true);
  assert.equal(canMergeQuestions({id: 'a', type: 'short-answer', stem: 'Phần 1'}, {id: 'b', type: 'shortanswer', stem: 'Phần 2'}), true);
});

test('Wave 10 reference: nhân bản câu, code trước KaTeX, dualSolutionGridHTML/rubricHTML pointsQ4, reverse matrix NFC+alias và escape data-id', () => {
  const exam = blank('Toán');
  const q = {
    id: 'q" onclick="alert(1)',
    v: 2,
    type: 'tu_luan',
    stem: 'Câu hỏi',
    options: [],
    pointsQ4: 4,
    explanation: '',
    explanationDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Giải: $x = 2$.'}]}]},
    passageRichDoc: {type: 'doc', content: [{type: 'paragraph', attrs: {id: 'old-pass'}, content: [{type: 'text', text: 'Ngữ liệu'}]}]},
    solutionStepsDoc: {type: 'doc', content: [{type: 'paragraph', attrs: {id: 'old-step'}, content: [{type: 'text', text: 'Bước 1'}]}]},
    tables: [{id: 'tbl-1', rows: [[{type: 'doc', content: [{type: 'paragraph', attrs: {id: 'old-cell'}, content: [{type: 'text', text: 'Ô'}]}]}]]}],
    rubric: [{step: 'Nêu công thức', pointsQ4: 2}, {content: 'Tính đúng', pointsQ4: 2}],
    independentCheck: {provider: 'gemini', model: 'gemini-4', answer: null, matched: true, solution: 'Khớp'},
    answerReview: {version: 2, status: 'pending'},
    slotId: 'slot-1',
    cellId: 'cell-1',
  };
  approveQuestion(q);
  exam.questions = [q];

  const copy = duplicateQuestionInExam(exam, q.id);
  assert.equal(copy.independentCheck, undefined);
  assert.equal(copy.answerReview, undefined);
  assert.equal(copy.slotId, undefined);
  assert.equal(copy.cellId, undefined);
  assert.notEqual(copy.passageRichDoc.content[0].attrs.id, 'old-pass');
  assert.notEqual(copy.solutionStepsDoc.content[0].attrs.id, 'old-step');
  assert.notEqual(copy.tables[0].rows[0][0].content[0].attrs.id, 'old-cell');

  const mdHtml = renderMarkdownKatexHTML('```bash\necho $HOME $1\n```\nInline `$HOME` và `$1` và `**no-bold**`, còn $x^2 = 4$.');
  assert.ok(mdHtml.includes('<pre><code class="language-bash">echo $HOME $1</code></pre>'));
  assert.ok(mdHtml.includes('<code>$HOME</code>'));
  assert.ok(mdHtml.includes('<code>$1</code>'));
  assert.ok(mdHtml.includes('<code>**no-bold**</code>'));
  assert.ok(mdHtml.includes('class="katex"'));
  assert.ok(!mdHtml.includes('HOME</span>'));

  const dualHtml = dualSolutionGridHTML(q, {teacher: true});
  assert.ok(dualHtml.includes('Giải:'));
  assert.ok(dualHtml.includes('class="katex"'));

  const rHtml = rubricHTML(q);
  assert.ok(rHtml.includes('Nêu công thức'));
  assert.ok(rHtml.includes('<td>0.5</td>'));
  assert.ok(rHtml.includes('data-id="q&quot; onclick=&quot;alert(1)"'));
  assert.ok(!rHtml.includes('data-id="q" onclick='));

  const qaHtml = questionQuickActionsHTML(q, 0, 1);
  assert.ok(qaHtml.includes('data-id="q&quot; onclick=&quot;alert(1)"'));
  assert.ok(!qaHtml.includes('data-id="q" onclick='));

  const outlineHtml = referenceSide(exam, q.id, 'outline');
  assert.ok(outlineHtml.includes('data-id="q&quot; onclick=&quot;alert(1)"'));
  assert.ok(outlineHtml.includes('Bài 1 (1đ)'));

  const report = {
    reviewRequired: true,
    pointConflicts: [
      {
        topic: 'Chu\u0309 \u0111\u00ea\u0300 nha\u0301nh',
        type: 'short_answer',
        choiceGroup: 'Tư\u0323 cho\u0323n A',
        distinctPoints: [0.5, 1],
      },
    ],
  };
  const flag = rowFlagForReverseReport(report, {
    topic: 'Chủ đề nhánh',
    type: 'short-answer',
    choiceGroup: 'Tự chọn A',
  });
  assert.deepEqual(flag, {pointConflict: true, needsReview: true, label: 'Lệch điểm'});
});

test('Wave 10 home: parsePromptIntent ưu tiên môn nhiều từ, chặn hoa giả và tránh hoc đứng lẻ', () => {
  const cases = [
    ['Đề Khoa học tự nhiên 8 giữa kì', 'Khoa học tự nhiên', '8'],
    ['Đề minh họa KHTN 7', 'Khoa học tự nhiên', '7'],
    ['Đề Khoa học máy tính 12', 'Tin học', '12'],
    ['Đề Giáo dục kinh tế và pháp luật 11', 'Giáo dục kinh tế và pháp luật', '11'],
    ['Đề GDKTPL 10 cuối kỳ', 'Giáo dục kinh tế và pháp luật', '10'],
    ['Đề KTPL 12', 'Giáo dục kinh tế và pháp luật', '12'],
    ['Đề Lịch sử và Địa lí 6', 'Lịch sử và Địa lí', '6'],
    ['Đề Công nghệ 9', 'Công nghệ', '9'],
    ['Đề minh họa Sinh học 11', 'Sinh học', '11'],
    ['Đề chuyển hóa năng lượng Sinh học 10', 'Sinh học', '10'],
    ['Đề văn hóa Lịch sử 12', 'Lịch sử', '12'],
    ['Đề minh họa Địa lí 10', 'Địa lí', '10'],
    ['Đề số hóa Tin học 12', 'Tin học', '12'],
    ['Đề phân hóa Vật lí 12', 'Vật lí', '12'],
    ['Đề hàng hóa Tiếng Anh 11', 'Tiếng Anh', '11'],
    ['Đề tiêu hóa GDCD 8', 'GDCD', '8'],
    ['Đề Biên Hòa lớp 12', 'Toán', '12'],
    ['Đề minh họa 12', 'Toán', '10'],
    ['Đề minh họa Hóa 12', 'Hoá học', '12'],
    ['Đề Hóa học 10', 'Hoá học', '10'],
    ['Đề môn Hóa', 'Hoá học', '10'],
    ['Bài học 3 môn Toán', 'Toán', '10'],
    ['Đề tự học 2', 'Toán', '10'],
    ['Đề kì học 1 môn Ngữ văn 11', 'Ngữ văn', '11'],
    ['Đề Tiếng Việt 4', 'Tiếng Việt', '4'],
  ];
  for (const [prompt, expectedSubject, expectedGrade] of cases) {
    const res = parsePromptIntent(prompt);
    assert.equal(res.subject, expectedSubject, prompt);
    assert.equal(res.grade, expectedGrade, prompt);
  }
});

test('Wave 10 Chrome + FastAPI E2E: rubric step=0.01 chia đều, pipeText dấu phẩy/lỗi, code inline & khóa trang kiểm câu', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-w10-e2e-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-w10-e2e';
    seedExam.title = 'Đề kiểm thử Wave 10 E2E';
    seedExam.grade = '11';
    seedExam.minutes = 45;
    seedExam.docs = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'SGK Toán 11 mẫu',
        kind: 'text',
        version: 1,
        selectedPages: [2],
        pages: [
          {number: 1, text: 'Trang 1 ngoài khóa'},
          {number: 2, text: 'Trang 2 trong khóa'},
        ],
      },
    ];
    seedExam.assistantSources = ['11111111-1111-4111-8111-111111111111'];
    seedExam.questions = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        v: 1,
        type: 'essay',
        topic: 'Phương trình',
        level: 1,
        pointsQ4: 4,
        stem: 'Biến $HOME và giải $2x = 6$.',
        richDoc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {type: 'text', text: 'Biến '},
                {type: 'text', text: '$HOME', marks: [{type: 'code'}]},
                {type: 'text', text: ' và giải '},
                {type: 'mathInline', attrs: {latex: '2x = 6', display: false}},
                {type: 'text', text: '.'},
              ],
            },
          ],
        },
        options: [],
        answer: null,
        answerKnown: false,
        explanation: '',
        explanationDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Ta có $x = 3$.'}]}]},
        passageRichDoc: {type: 'doc', content: [{type: 'paragraph', attrs: {id: 'e2e-pass-id'}, content: [{type: 'text', text: 'Đoạn ngữ liệu'}]}]},
        solutionStepsDoc: {type: 'doc', content: [{type: 'paragraph', attrs: {id: 'e2e-step-id'}, content: [{type: 'text', text: 'Bước 1'}]}]},
        tables: [{id: 'e2e-tbl-1', rows: [[{type: 'doc', content: [{type: 'paragraph', attrs: {id: 'e2e-cell-id'}, content: [{type: 'text', text: 'Ô bảng'}]}]}]]}],
        rubric: [
          {step: 'Chuyển vế', pointsQ4: 2},
          {content: 'Kết luận', pointsQ4: 2},
        ],
        source: {docId: '11111111-1111-4111-8111-111111111111', page: 1, location: 'Trang 1'},
        independentCheck: {provider: 'gemini', model: 'gemini-4', answer: null, matched: true, solution: 'Đúng $x=3$.'},
        answerReview: {version: 1, status: 'pending'},
        slotId: 'slot-e2e',
        cellId: 'cell-e2e',
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        v: 1,
        type: 'short-answer',
        topic: 'Số học',
        level: 0,
        points: 1,
        stem: 'Tính $2 + 3$.',
        options: [],
        answerText: '5',
        answerKnown: true,
        explanation: '',
        explanationDoc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: 'Tổng bằng $5$.'}]}]},
        independentCheck: {provider: 'gemini', model: 'gemini-4', answer: '5', matched: true, solution: 'Đáp số $5$.'},
      },
    ];

    const putRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.equal(putRes.status, 200);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const page = await browser.newPage({viewport: {width: 1280, height: 860}});
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible'});

    // Kiểm tra code inline '$HOME' không biến thành KaTeX trong stem-editor
    const stemCodeAudit = await page.evaluate(() => {
      const firstStem = document.querySelector('#q-22222222-2222-4222-8222-222222222222 .stem-editor');
      const codeEl = firstStem?.querySelector('code');
      return {
        codeText: codeEl?.textContent || '',
        codeHasKatex: Boolean(codeEl?.querySelector('.katex')),
        stemHasKatex: Boolean(firstStem?.querySelector('.katex')),
      };
    });
    assert.equal(stemCodeAudit.codeText, '$HOME');
    assert.equal(stemCodeAudit.codeHasKatex, false);
    assert.equal(stemCodeAudit.stemHasKatex, true);

    // Mở chế độ giáo viên và kiểm tra rubricHTML + dualSolutionGridHTML với pointsQ4, explanationDoc và alias short-answer
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('.rubric-table').first().waitFor({state: 'visible'});
    const teacherAudit = await page.evaluate(() => ({
      rubricText: document.querySelector('.rubric-table')?.textContent || '',
      dualAuthorText: document.querySelector('.dual-solution-col.is-author .dual-solution-body')?.textContent || '',
      hasDualKatex: Boolean(document.querySelector('.dual-solution-col.is-author .katex')),
      secondDualText: document.querySelectorAll('.dual-solution-col.is-author')[1]?.textContent || '',
    }));
    assert.ok(teacherAudit.rubricText.includes('Chuyển vế'));
    assert.ok(teacherAudit.rubricText.includes('0.5'));
    assert.ok(teacherAudit.dualAuthorText.includes('Ta có'));
    assert.equal(teacherAudit.hasDualKatex, true);
    assert.ok(teacherAudit.secondDualText.includes('Đáp án: 5'));
    assert.ok(teacherAudit.secondDualText.includes('Tổng bằng'));

    // Mở rubric modal -> thêm bước thành 3 bước -> Chia đều 0.01 (0.34, 0.33, 0.33) -> lưu sạch
    await page.locator('#q-22222222-2222-4222-8222-222222222222 [data-action="rubric"]').first().click();
    await page.locator('#dialog[open] #rubric-form').waitFor({state: 'visible'});
    await page.locator('#rubric-form [data-action="rubric-step-add"]').click();
    await page.locator('#rubric-form [name="rubric-text"]').nth(2).fill('Kiểm tra nghiệm');
    await page.locator('#rubric-form [data-action="rubric-step-split"]').click();
    const splitValues = await page.evaluate(() =>
      [...document.querySelectorAll('#rubric-form [name="rubric-step-points"]')].map((el) => el.value),
    );
    assert.deepEqual(splitValues, ['0.34', '0.33', '0.33']);
    assert.match(await page.locator('#rubric-sum-status').textContent(), /Khớp/);

    await page.locator('#rubric-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Kiểm tra pipeText có dấu phẩy và dòng thiếu '|'
    await page.locator('#q-22222222-2222-4222-8222-222222222222 [data-action="rubric"]').first().click();
    await page.locator('#dialog[open] #rubric-form').waitFor({state: 'visible'});
    await page.locator('#rubric-form [data-action="rubric-step-remove"]').evaluateAll((btns) => btns.forEach((b) => b.click()));
    await page.locator('#rubric-form details summary').click();
    await page.locator('#rubric-form [name="rubric"]').fill('Dòng thiếu dấu gạch');
    await page.locator('#rubric-form button[type="submit"]').click();
    await page.locator('#dialog [data-dialog-feedback]').waitFor({state: 'visible'});

    await page.locator('#rubric-form [name="rubric"]').fill('Bước A | 0,4\nBước B | 0,6');
    await page.locator('#rubric-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    const updatedRubricText = await page.locator('.rubric-table').first().textContent();
    assert.ok(updatedRubricText.includes('Bước A'));
    assert.ok(updatedRubricText.includes('0.4'));

    // Kiểm tra Giải lại & đối chiếu chỉ hiển thị trang 2 trong vùng khóa trang
    if (await page.locator('.workspace.chat-hidden').count()) {
      await page.locator('header.top [data-action="toggle-ai"]').first().click();
    }
    await page.locator('#q-22222222-2222-4222-8222-222222222222 .q-label').click();
    await page.locator('aside.assistant [data-action="ai-check"]').first().click();
    await page.locator('#dialog[open] #question-check-form').waitFor({state: 'visible'});
    const checkLabels = await page.evaluate(() =>
      [...document.querySelectorAll('#question-check-form fieldset label')].map((el) => el.textContent.trim()),
    );
    assert.equal(checkLabels.length, 1);
    assert.ok(checkLabels[0].includes('Trang 2'));
    assert.ok(!checkLabels[0].includes('Trang 1'));
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // Nhân bản câu 1 -> xóa independentCheck/answerReview/slotId/cellId và đổi UUID nút richDoc
    const sourceId = seedExam.questions[0].id;
    await page.locator(`.paper .question[data-q="${sourceId}"] .stem-editor .tiptap`).click();
    await page.locator(`.paper .question.selected[data-q="${sourceId}"]`).waitFor();
    await page.locator('.menubar [data-menu="edit"]').click();
    await page.locator('.floating-panel [data-action="duplicate-question"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 3);
    await page.waitForFunction(async () => {
      const snapshot = await (await fetch('/api/kv?key=state')).json();
      return snapshot.value.exams.find(x => x.id === 'exam-w10-e2e')?.questions.length === 3;
    });
    const originalIds = seedExam.questions.map(q => q.id);
    const {duplicate: dupCheck, previousId} = await page.evaluate(async ids => {
      const rec = await (await fetch('/api/kv?key=state')).json();
      const ex = rec.value.exams.find((x) => x.id === 'exam-w10-e2e');
      const pos = ex.questions.findIndex(q => !ids.includes(q.id));
      return {duplicate: ex.questions[pos], previousId: ex.questions[pos - 1]?.id};
    }, originalIds);
    assert.equal(previousId, sourceId);
    assert.equal(dupCheck.independentCheck, undefined);
    assert.equal(dupCheck.answerReview, undefined);
    assert.equal(dupCheck.slotId, undefined);
    assert.equal(dupCheck.cellId, undefined);
    assert.notEqual(dupCheck.passageRichDoc.content[0].attrs.id, 'e2e-pass-id');
    assert.notEqual(dupCheck.solutionStepsDoc.content[0].attrs.id, 'e2e-step-id');
    assert.notEqual(dupCheck.tables[0].rows[0][0].content[0].attrs.id, 'e2e-cell-id');

    // Kiểm tra Trang chủ DOM thật không lỗi
    await page.goto(`${base}/#home`, {waitUntil: 'domcontentloaded'});
    await page.locator('#home-prompt-input').waitFor({state: 'visible'});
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
