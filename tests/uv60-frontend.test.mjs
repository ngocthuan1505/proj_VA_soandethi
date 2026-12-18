// Kiểm tra nội dung mã, không phụ thuộc khoảng trắng do formatter.
const hasSource = (source, fragment) => source.replace(/\s+/g, '').includes(fragment.replace(/\s+/g, ''));
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  blank,
  duplicateExam,
  filterPrefsForExam,
  prefMatchesExamScope,
  rebalanceMatrixRowsToTen,
  separateMarking,
  validateMatrixRows,
} from '../assets/ui/core.js';
import {buildBankPayload, filterQuestionBankItems} from '../assets/ui/vip-tools.js';
import {shouldDeferPageLayout} from '../assets/ui/pages.js';
import {
  shouldConfirmStudentExport,
  shouldRequireDraftConfirmation,
  WORKFLOW_STATUS_LABELS,
  normalizeWorkflowStatus,
} from '../assets/ui/mvp.js';
import {examLibrarySearchText, filterAndSortLibraryExams} from '../assets/ui/workbench.js';
import {lessonSubjectMatches} from '../assets/ui/lesson-picker.js';
import {CHAT_TIME_PRESETS} from '../assets/ui/reference.js';

const readText = (relPath) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('UV60 BUG-P0-01: app.js gọi allQuestionBank() khi backup và hiển thị preview.questionBank khi import-backup', () => {
  const appSrc = readText('assets/ui/app.js');
  assert.ok(hasSource(appSrc, 'db.allQuestionBank()'));
  assert.ok(hasSource(appSrc, '...(questionBank?{questionBank}:{})'));
  assert.ok(hasSource(appSrc, 'preview.questionBank'));
});

test('UV60 BUG-P1-01 & BUG-P1-02: buildBankPayload gửi top-level subject/grade/topic/points và UI dùng step="0.05"', () => {
  const payload = buildBankPayload(
    {subject: 'Toán', grade: '9'},
    {id: 'q1', type: 'mcq', stem: 'Câu 0.4đ', topic: 'Hàm số', points: 0.4, options: ['A', 'B', 'C', 'D'], answer: 0},
  );
  assert.equal(payload.subject, 'Toán');
  assert.equal(payload.grade, '9');
  assert.equal(payload.topic, 'Hàm số');
  assert.equal(payload.points, 0.4);
  assert.equal(payload.question.points, 0.4);

  const items = [
    {id: '1', subject: 'Toán', grade: '9', topic: 'Hàm số', qtype: 'mcq', level: 0, question: {stem: 'A'}},
    {id: '2', subject: 'Toán', grade: '9', topic: 'Phương trình', qtype: 'mcq', level: 0, question: {stem: 'B'}},
  ];
  assert.deepEqual(filterQuestionBankItems(items, {topic: 'ham so'}).map((x) => x.id), ['1']);

  assert.ok(hasSource(readText('assets/ui/app.js'), 'min="0.05" max="10" step="0.05"'));
  assert.ok(hasSource(readText('assets/ui/reference.js'), 'min="0.05" max="10" step="0.05"'));
  const studioSrc = readText('assets/ui/studio.js');
  assert.ok(hasSource(studioSrc, 'min="0.05" max="10" step="0.05"'));
  assert.ok(hasSource(studioSrc, 'Math.abs(value*20-Math.round(value*20))>0.001'));
});

test('UV60 BUG-P1-05: Nhãn thời gian đồng nhất, không gắn cứng nhà cung cấp và CSS tắt đánh số mặc định', () => {
  const expected = new Map([
    ['fast', 'Nhanh · 2 phút'],
    ['standard', 'Chuẩn · 5 phút'],
    ['deep', 'Kỹ · 20 phút'],
    ['extended', 'Sâu · 60 phút'],
  ]);
  for (const [id, label] of CHAT_TIME_PRESETS) {
    assert.equal(label, expected.get(id));
  }
  const usabilityJs = readText('assets/usability.js');
  for (const label of expected.values()) {
    assert.ok(hasSource(usabilityJs, label), label);
  }
  const workbenchSrc = readText('assets/ui/workbench.js');
  assert.ok(/teacherFilesOnly\s*:\s*Boolean\(e\.strictTeacherOnly\)/.test(workbenchSrc));
  assert.ok(/fallbackFrom\s*:\s*result\.fallbackFrom/.test(workbenchSrc));

  const css = readText('assets/layout.css');
  assert.match(css, /#matrix-live-steps[^}]*list-style:\s*none/);
});

test('UV60 BUG-P1-06: shouldDeferPageLayout hoãn layout khi đang gõ trong editor chưa tràn +80px và app.js có beforeunload', () => {
  const paperEl = {};
  const oldGetComputed = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({getPropertyValue: () => '1000px'});
  try {
    const insideEditor = (scrollHeight) => ({
      closest: (sel) =>
        sel.includes('#paper') || sel.includes('.ProseMirror')
          ? {closest: () => ({scrollHeight})}
          : null,
    });
    assert.equal(shouldDeferPageLayout(insideEditor(900), paperEl), true);
    assert.equal(shouldDeferPageLayout(insideEditor(1080), paperEl), true);
    assert.equal(shouldDeferPageLayout(insideEditor(1081), paperEl), false);
    assert.equal(shouldDeferPageLayout({closest: () => null}, paperEl), false);
  } finally {
    globalThis.getComputedStyle = oldGetComputed;
  }

  const appSrc = readText('assets/ui/app.js');
  assert.ok(hasSource(appSrc, "window.addEventListener('beforeunload'"));
  assert.ok(/persistRunning\s*\|\|\s*db\.hasPendingWrites\(\)\s*\|\|\s*hasPendingEditorChanges\(\)/.test(appSrc));
});

test('UV60 BUG-P2-01: shouldConfirmStudentExport bảo vệ khi xuất Bản học sinh có lớp/đã duyệt mà chưa duyệt hết câu, không chặn đề nháp E2E', () => {
  assert.equal(
    shouldConfirmStudentExport({batch: false, teacher: false, confirmed: false, classLabel: '', workflowStatus: 'draft', unapprovedCount: 3, preflightFailed: false}),
    false,
  );
  assert.equal(
    shouldConfirmStudentExport({batch: false, teacher: false, confirmed: false, classLabel: 'Lớp 9A', workflowStatus: 'draft', unapprovedCount: 2, preflightFailed: false}),
    true,
  );
  assert.equal(
    shouldConfirmStudentExport({batch: false, teacher: false, confirmed: false, classLabel: '', workflowStatus: 'approved', unapprovedCount: 1, preflightFailed: false}),
    true,
  );
  assert.equal(
    shouldConfirmStudentExport({batch: false, teacher: false, confirmed: true, classLabel: 'Lớp 9A', workflowStatus: 'draft', unapprovedCount: 2, preflightFailed: false}),
    false,
  );
  assert.equal(
    shouldConfirmStudentExport({batch: false, teacher: true, confirmed: false, classLabel: 'Lớp 9A', workflowStatus: 'draft', unapprovedCount: 2, preflightFailed: false}),
    false,
  );
});

test('UV60 BUG-P2-02 & P2-04 CSS: save-warning nổi trên footer, responsive mobile giữ .wf-mode-pill & menubar, hiện .q-status cần rà', () => {
  const layoutCss = readText('assets/layout.css');
  const paperCss = readText('assets/paper.css');
  const html = readText('index.html');
  assert.match(layoutCss, /\[data-save-warning\]:not\(\[hidden\]\)[^}]*position:\s*absolute/);
  assert.match(layoutCss, /\.wf-mode-pill\s*\{[^}]*display:\s*inline-flex/);
  assert.match(layoutCss, /\.menubar\s*\{[^}]*display:\s*flex;[^}]*overflow-x:\s*auto/);
  assert.match(paperCss, /\.q-status\.review,\s*\.q-status\.is-stale-source\s*\{[^}]*display:\s*inline-flex/);
  assert.ok(!/href=["'](?:\.\/)?studio\.css["']/.test(html) && !hasSource(layoutCss, '.menubar button:nth-child(n+5){display:none}'));
});

test('UV60 BUG-P2-05: Quy tắc phạm vi Toán 9 không rò sang Ngữ văn 7C và blank() kế thừa teacherProfile', () => {
  const prefs = [
    {id: 'all', text: 'Chung mọi môn', scopeType: 'all', confirmedAt: 1},
    {id: 'math9', text: 'Chuẩn Toán 9', scopeType: 'subject_grade', subject: 'Toán', grade: '9', confirmedAt: 2},
    {id: 'van', text: 'Ngữ văn chuẩn', scopeType: 'subject', subject: 'Ngữ văn', confirmedAt: 3},
    {id: 'draft', text: 'Chưa xác nhận', scopeType: 'all'},
  ];
  assert.equal(prefMatchesExamScope(prefs[1], 'Toán', '9'), true);
  assert.equal(prefMatchesExamScope(prefs[1], 'Ngữ văn', '7C'), false);
  assert.equal(prefMatchesExamScope(prefs[1], 'Toán', '10'), false);
  assert.equal(prefMatchesExamScope(prefs[2], 'Tiếng Việt', '5'), true);

  assert.deepEqual(filterPrefsForExam(prefs, 'Toán', '9').map((p) => p.id), ['all', 'math9']);
  assert.deepEqual(filterPrefsForExam(prefs, 'Ngữ văn', '7C').map((p) => p.id), ['all', 'van']);

  const e = blank('Ngữ văn', prefs, {
    school: 'THCS LÊ QUÝ ĐÔN',
    department: 'PHÒNG GD&ĐT QUẬN 1',
    grade: '7C',
    layout: {font: 'Arial', fontSize: 13},
  });
  assert.equal(e.school, 'THCS LÊ QUÝ ĐÔN');
  assert.equal(e.department, 'PHÒNG GD&ĐT QUẬN 1');
  assert.equal(e.grade, '7C');
  assert.equal(e.layout.font, 'Arial');
  assert.deepEqual(e.appliedPrefs.map((p) => p.id), ['all', 'van']);
  assert.equal(e.workflowStatus, 'draft');

  e.workflowStatus = 'printed';
  const copied = duplicateExam(e);
  assert.equal(copied.workflowStatus, 'draft');
});

test('UV60 BUG-P2-07: Tìm kiếm không dấu trên Kho đề qua thân câu và barem, lọc & sắp xếp chuẩn xác', () => {
  const exams = [
    {
      id: 'e1',
      title: 'Đề ôn giữa kì',
      subject: 'Toán',
      grade: '9A',
      workflowStatus: 'approved',
      updated: 200,
      questions: [
        {stem: 'Giải bất phương trình bậc nhất', rubric: [{text: 'Biến đổi tương đương', points: 1}]},
      ],
    },
    {
      id: 'e2',
      title: 'Đề đọc hiểu',
      subject: 'Ngữ văn',
      grade: '7C',
      workflowStatus: 'draft',
      updated: 300,
      questions: [
        {stem: 'Phân tích biện pháp nhân hóa', rubric: [{text: 'Nêu được tác dụng gợi hình', points: 1}]},
      ],
    },
  ];
  assert.ok(examLibrarySearchText(exams[1]).includes('tac dung goi hinh'));
  assert.deepEqual(filterAndSortLibraryExams(exams, {q: 'bien doi tuong duong'}).map((e) => e.id), ['e1']);
  assert.deepEqual(filterAndSortLibraryExams(exams, {q: 'goi hinh', status: 'draft'}).map((e) => e.id), ['e2']);
  assert.deepEqual(filterAndSortLibraryExams(exams, {sort: 'title'}).map((e) => e.id), ['e2', 'e1']);
});

test('UV60 VIP M05-01 & UX-02/03/04 & P3: rebalanceMatrixRowsToTen cân về 10,00đ và lessonSubjectMatches Tiếng Việt <-> Ngữ văn', () => {
  const rows = [
    {topic: 'Đại số', type: 'mcq', targets: [4, 4, 0, 0], points: 1},
    {topic: 'Hình học', type: 'essay', targets: [0, 1, 1, 0], points: 1},
  ];
  const balanced = rebalanceMatrixRowsToTen(rows);
  assert.doesNotThrow(() => validateMatrixRows(balanced));

  const branched = [
    {topic: 'Chung', type: 'mcq', targets: [10, 0, 0, 0], points: 0.5},
    {topic: 'Riêng A', type: 'essay', choiceGroup: 'Tự chọn A', targets: [0, 2, 0, 0], points: 1},
    {topic: 'Riêng B', type: 'essay', choiceGroup: 'Tự chọn B', targets: [0, 2, 0, 0], points: 3},
  ];
  const balancedBranched = rebalanceMatrixRowsToTen(branched);
  assert.doesNotThrow(() => validateMatrixRows(balancedBranched));

  assert.equal(lessonSubjectMatches('Tiếng Việt', 'Ngữ văn'), true);
  assert.equal(lessonSubjectMatches('Ngữ văn', 'Tiếng Việt'), true);
  assert.equal(lessonSubjectMatches('Toán', 'Ngữ văn'), false);

  assert.equal(separateMarking({fullExam: true, questions: []}), false);
  assert.equal(separateMarking({fullExam: true, questions: [{type: 'essay'}]}), true);
  assert.ok(hasSource(readText('assets/ui/mvp.js'), "'studio-replace','Tìm và thay thế (Ctrl+H)'"));
  assert.ok(hasSource(readText('assets/ui/design.js'), "'studio-replace','Tìm và thay thế'"));
  assert.ok(hasSource(readText('assets/ui/reference.js'), 'captureAssistantSourceDraft'));
  assert.ok(hasSource(readText('assets/ui/reference.js'), 'strictTeacherOnly'));
});

test('UV60 M02-03/UX-05: studio.js tích hợp reconcileEditorRich để bảo toàn richDoc khi Tìm & Thay thế', () => {
  const studioSrc = readText('assets/ui/studio.js');
  assert.ok(hasSource(studioSrc, 'reconcileEditorRich'));
  assert.ok(hasSource(studioSrc, 'preserveRich'));
  assert.ok(hasSource(studioSrc, 'replaceStringPreservingRich'));
  assert.ok(hasSource(studioSrc, 'captureFindState'));
  assert.ok(hasSource(studioSrc, 'restoreFindAfterChange'));
  assert.ok(hasSource(studioSrc, 'if(!countEl||!resultsEl)return;'));
});

test('UV60 BUG-IT01-01: pages.js bảo vệ input/textarea/select trong .paper khỏi mất focus khi layoutPages', () => {
  const pagesSrc = readText('assets/ui/pages.js');
  assert.ok(hasSource(pagesSrc, '.paper input, .paper textarea, .paper select'));
  assert.ok(hasSource(pagesSrc, 'paper.contains(active)'));
  assert.ok(hasSource(pagesSrc, 'setSelectionRange'));
  assert.ok(hasSource(pagesSrc, "document.fonts?.status!=='loaded'"));
});

test('Blue Whale workflow reviewed + UC8 preflight draft gate + UC9 apply-quote stale tracking', () => {
  assert.equal(WORKFLOW_STATUS_LABELS.reviewed, 'Đã rà soát');
  assert.equal(normalizeWorkflowStatus('reviewed'), 'reviewed');
  assert.equal(normalizeWorkflowStatus('invalid_status'), 'draft');

  assert.equal(shouldRequireDraftConfirmation({batch: false, teacher: false, confirmed: false, classLabel: '', workflowStatus: 'draft', unapprovedCount: 0, preflightFailed: true}), true);
  assert.equal(shouldRequireDraftConfirmation({batch: false, teacher: true, confirmed: false, classLabel: '', workflowStatus: 'draft', unapprovedCount: 0, preflightFailed: true}), true);
  assert.equal(shouldRequireDraftConfirmation({batch: true, teacher: false, confirmed: false, classLabel: '', workflowStatus: 'draft', unapprovedCount: 0, preflightFailed: true}), true);
  assert.equal(shouldRequireDraftConfirmation({batch: false, teacher: true, confirmed: true, classLabel: '', workflowStatus: 'draft', unapprovedCount: 0, preflightFailed: true}), false);

  const appSrc = readText('assets/ui/app.js');
  const mvpSrc = readText('assets/ui/mvp.js');
  assert.ok(hasSource(appSrc, 'data-unified-header="1"'));
  assert.ok(hasSource(appSrc, 'aria-label="Soạn đề thi · Bàn soạn"'));
  assert.ok(/staleReason:\s*'quote_variant_changed'/.test(appSrc));
  assert.ok(/currentSource:\s*q\.source/.test(appSrc));
  assert.ok(hasSource(mvpSrc, 'allowDraft:true'));
  assert.ok(hasSource(mvpSrc, 'requiresDraftConfirmation'));
  assert.ok(hasSource(mvpSrc, 'Vẫn tải bản nháp'));
  assert.ok(hasSource(mvpSrc, 'latestExportPreflightPromise'));
  assert.ok(hasSource(mvpSrc, 'data-official-header='));
  assert.ok(hasSource(mvpSrc, 'data-solution-mode='));

  const ownedFiles = ['assets/ui/app.js', 'assets/ui/mvp.js', 'assets/ui/workbench.js', 'assets/ui/reference.js', 'assets/ui/studio.js', 'assets/ui/lesson-picker.js', 'assets/ui/connections.js', 'assets/ui/citation-context.js', 'exam-rooms.js', 'assets/exam-room.js', 'assets/ui/vip-tools.js', 'assets/ui/sharing.js', 'assets/ui/sketch-board.js'];
  for (const file of ownedFiles) {
    const src = readText(file);
    for (const forbidden of ['bản PoC', 'Điểm MVP', 'Guardrail', 'giải mù chéo', 'M01–M11', 'M01-M11']) {
      assert.ok(!hasSource(src, forbidden), `${file} chứa từ cấm: ${forbidden}`);
    }
  }
});
