import assert from 'node:assert/strict';
import {test} from 'node:test';
import {exportHTML, sample} from '../assets/ui/core.js';
import {auditExportOutputByRole, redactExamForStudent} from '../assets/ui/vip-tools.js';

function buildSensitiveExam() {
  const exam = sample('Toán');
  exam.sample = true;
  exam.school = 'TRƯỜNG THCS MẪU • BẢN DEMO';
  exam.quote = {
    text: 'Đoạn ngữ liệu cho học sinh đọc hiểu.',
    chosen: null,
    versions: [],
  };
  exam.comments = [{author: 'GV', text: 'CANARY_EXAM_COMMENTS_001'}];
  exam.comment = 'CANARY_EXAM_COMMENT_002';
  exam.teacherNote = 'CANARY_EXAM_TEACHER_NOTE_003';
  exam.reviewNotes = ['CANARY_EXAM_REVIEW_NOTES_004'];
  exam.graderNote = 'CANARY_EXAM_GRADER_NOTE_005';
  exam.draftWarnings = ['CANARY_EXAM_DRAFT_WARNING_006'];
  exam.isDraft = true;
  exam.aiNotes = 'CANARY_EXAM_AI_NOTES_007';
  exam.aiPendingPatch = {reason: 'CANARY_EXAM_AI_PATCH_008'};
  exam.aiPlan = {summary: 'CANARY_EXAM_AI_PLAN_009'};
  exam.aiClarification = {message: 'CANARY_EXAM_AI_CLARIF_010'};
  exam.activeAIJob = 'job-secret-011';
  exam.markingGuidance = 'CANARY_EXAM_MARKING_GUIDANCE_012';
  exam.answerKey = 'CANARY_EXAM_ANSWER_KEY_013';

  const q0 = exam.questions[0];
  q0.explanation = 'CANARY_Q0_EXPLANATION_101';
  q0.solutionSteps = ['CANARY_Q0_STEP_ONE_102', 'CANARY_Q0_STEP_TWO_103'];
  q0.solutionStepsDoc = {
    type: 'doc',
    content: [{type: 'paragraph', content: [{type: 'text', text: 'CANARY_Q0_STEPS_DOC_104'}]}],
  };
  q0.solutionDoc = {
    type: 'doc',
    content: [{type: 'paragraph', content: [{type: 'text', text: 'CANARY_Q0_SOL_DOC_105'}]}],
  };
  q0.independentCheck = {
    verdict: 'mismatch',
    matched: false,
    provider: 'deepseek',
    model: 'deepseek-chat',
    explanation: 'CANARY_Q0_IND_EXPL_106',
    solution: 'CANARY_Q0_IND_SOL_107',
    reason: 'CANARY_Q0_IND_REASON_108',
    optionVerdicts: {A: 'CANARY_Q0_OPT_VERDICT_109'},
  };
  q0.comments = [{text: 'CANARY_Q0_COMMENTS_110'}];
  q0.comment = 'CANARY_Q0_COMMENT_111';
  q0.teacherNote = 'CANARY_Q0_TEACHER_NOTE_112';
  q0.reviewNotes = ['CANARY_Q0_REVIEW_NOTES_113'];
  q0.graderNote = 'CANARY_Q0_GRADER_NOTE_114';
  q0.draftWarnings = ['CANARY_Q0_DRAFT_WARN_115'];
  q0.isDraft = true;
  q0.aiNotes = 'CANARY_Q0_AI_NOTES_116';
  q0.aiPendingPatch = {text: 'CANARY_Q0_AI_PATCH_117'};
  q0.aiPlan = {summary: 'CANARY_Q0_AI_PLAN_118'};
  q0.aiClarification = {message: 'CANARY_Q0_AI_CLARIF_119'};
  q0.activeAIJob = 'q0-job-120';
  q0.markingGuidance = 'CANARY_Q0_MARKING_121';
  q0.answerKey = 'CANARY_Q0_ANSWER_KEY_122';
  q0.answerOriginal = 0;
  q0.answerReview = {version: q0.v, status: 'pending'};
  return exam;
}

test('QA03-client: redactExamForStudent loại bỏ 100% trường nhạy cảm ở cấp đề và cấp câu hỏi', () => {
  const exam = buildSensitiveExam();
  const redacted = redactExamForStudent(exam);
  const serialized = JSON.stringify(redacted);

  assert.equal(serialized.includes('CANARY_'), false, 'Không được còn bất kỳ canary nhạy cảm nào sau khi redact');
  for (const examKey of [
    'chat',
    'history',
    'undo',
    'redo',
    'appliedPrefs',
    'comments',
    'comment',
    'teacherNote',
    'reviewNotes',
    'graderNote',
    'draftWarnings',
    'isDraft',
    'aiNotes',
    'aiPendingPatch',
    'aiPlan',
    'aiClarification',
    'activeAIJob',
    'markingGuidance',
    'answerKey',
  ]) {
    assert.equal(Object.hasOwn(redacted, examKey), false, `Đề đã rút gọn vẫn còn trường ${examKey}`);
  }

  const q0 = redacted.questions[0];
  assert.equal(q0.answer, null);
  assert.equal(q0.answerKnown, false);
  for (const qKey of [
    'answerText',
    'truthValues',
    'explanation',
    'explanationDoc',
    'rubric',
    'solution',
    'solutionSteps',
    'solutionStepsDoc',
    'solutionDoc',
    'independentCheck',
    'evidence',
    'check',
    'approval',
    'verification',
    'generated',
    'notes',
    'aiNotes',
    'aiPendingPatch',
    'aiPlan',
    'aiClarification',
    'activeAIJob',
    'markingGuidance',
    'comments',
    'comment',
    'teacherNote',
    'reviewNotes',
    'graderNote',
    'draftWarnings',
    'isDraft',
    'answerKey',
    'answerOriginal',
    'answerReview',
  ]) {
    assert.equal(Object.hasOwn(q0, qKey), false, `Câu hỏi đã rút gọn vẫn còn trường ${qKey}`);
  }
  assert.equal(q0.stem, exam.questions[0].stem, 'Thân câu hỏi của học sinh phải được giữ nguyên');
});

test('QA03-client: exportHTML(exam, false) sạch hoàn toàn và qua kiểm định auditExportOutputByRole', () => {
  const exam = buildSensitiveExam();
  const studentHtml = exportHTML(exam, false);
  const teacherHtml = exportHTML(exam, true);

  assert.equal(studentHtml.includes('CANARY_'), false);
  assert.equal(studentHtml.includes('BẢN DEMO'), false);
  assert.equal(studentHtml.includes('Đề mẫu dùng để trải nghiệm'), false);
  assert.equal(studentHtml.includes('Ngữ liệu tự soạn minh họa'), false);
  assert.equal(studentHtml.includes('Ngữ liệu chưa duyệt'), false);
  assert.equal(studentHtml.includes('Giải từng bước:'), false);
  assert.ok(studentHtml.includes('TRƯỜNG THCS MẪU'));

  const studentAudit = auditExportOutputByRole(studentHtml, exam, {role: 'student', kind: 'exam'});
  assert.equal(studentAudit.ok, true, `Student HTML phải sạch: ${studentAudit.violations.join('; ')}`);

  assert.ok(teacherHtml.includes('CANARY_Q0_EXPLANATION_101'));
  assert.ok(teacherHtml.includes('CANARY_Q0_STEP_ONE_102'));
  assert.ok(teacherHtml.includes('Giải từng bước:'));
  const teacherAudit = auditExportOutputByRole(teacherHtml, exam, {role: 'teacher', kind: 'exam'});
  assert.equal(teacherAudit.ok, true, `Teacher HTML phải hợp lệ: ${teacherAudit.violations.join('; ')}`);
});

test('QA03-client: auditExportOutputByRole bắt được rò rỉ lớp CSS, nhãn nháp, lời giải từng bước, đối chiếu độc lập và ghi chú GV', () => {
  const exam = buildSensitiveExam();
  const baseStudent = exportHTML(exam, false);

  const leakCases = [
    ['class dual-solution-grid', baseStudent.replace('</body>', '<div class="dual-solution-grid">Nội dung</div></body>')],
    ['class solution-steps', baseStudent.replace('</body>', '<ol class="solution-steps"><li>A</li></ol></body>')],
    ['class teacher-note', baseStudent.replace('</body>', '<div class="teacher-note">Nháp</div></body>')],
    ['phrase Đối chiếu giải độc lập', baseStudent.replace('</body>', '<p>Đối chiếu giải độc lập</p></body>')],
    ['phrase Bản nháp do thầy cô biên soạn', baseStudent.replace('</body>', '<p>Bản nháp do thầy cô biên soạn</p></body>')],
    ['phrase VÍ DỤ MẪU', baseStudent.replace('</body>', '<p>VÍ DỤ MẪU</p></body>')],
    ['canary solutionSteps', baseStudent.replace('</body>', '<p>CANARY_Q0_STEP_ONE_102</p></body>')],
    ['canary independentCheck reason', baseStudent.replace('</body>', '<p>CANARY_Q0_IND_REASON_108</p></body>')],
    ['canary independentCheck explanation', baseStudent.replace('</body>', '<p>CANARY_Q0_IND_EXPL_106</p></body>')],
    ['canary question teacherNote', baseStudent.replace('</body>', '<p>CANARY_Q0_TEACHER_NOTE_112</p></body>')],
    ['canary question graderNote', baseStudent.replace('</body>', '<p>CANARY_Q0_GRADER_NOTE_114</p></body>')],
    ['canary question draftWarnings', baseStudent.replace('</body>', '<p>CANARY_Q0_DRAFT_WARN_115</p></body>')],
    ['canary exam comments', baseStudent.replace('</body>', '<p>CANARY_EXAM_COMMENTS_001</p></body>')],
    ['canary exam markingGuidance', baseStudent.replace('</body>', '<p>CANARY_EXAM_MARKING_GUIDANCE_012</p></body>')],
  ];

  for (const [label, leakedHtml] of leakCases) {
    const result = auditExportOutputByRole(leakedHtml, exam, {role: 'student', kind: 'exam'});
    assert.equal(result.ok, false, `Phải phát hiện rò rỉ (${label})`);
    assert.ok(result.violations.length >= 1, `Phải ghi rõ lỗi cho (${label})`);
  }
});
