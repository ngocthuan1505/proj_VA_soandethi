import { canonicalMathLatex } from './math-notation.js';
import { separateMarking, approveQuestion, isApproved, QUESTION_TYPES, clone, subjectScopeKey, THPT_DEFAULT_SUBJECTS } from './core.js';
import { WORKSHOP_SUBJECT_TEMPLATES } from './assets/workshop-samples.js';
import { documentPages, selectedDocumentPages, sourcePageLabel } from './assistant-sources.js';
import { documentPlain, renderRichDocument } from './rich-document.js';
import { composerHTML, mountComposer, cleanupComposer, handleComposerAction, submitComposerText, refreshComposerPreview } from './composer.js';
import { richTextHTML } from './math-content.js';
import { esc, uid, touch, check, mathSample, resolveIndependentVerdict, inferModelFamily, formatQuestionAnswerText, savedQuestionAnswerText, translateKatexError, extractIndependentAnswerUpdate } from './core.js';
import katex from './assets/katex/katex.mjs';
import { captureDOMSelection, captureEditorCursor, flushEditor, updateInlineMath, insertInlineMath, currentEditorKey, insertRichContent } from './editor.js';
import { classifySourceOrigin } from './citation-context.js';
import { mountNotebookPanel, openNotebookSourceTab, chatSourceCounterHTML, refreshNotebookSelection } from './notebook-panel.js';
import { closeCitationPopover } from './citation-popover.js';
import { buildExamDisplayPlan, resolveExamPartNumbering } from './exam-shuffle.js';
let c, formula = null, initialized = false, dropInitialized = false, activeDropHost = null, sourceModalDraft = null, mountedRefExamId = null;
const $ = s => document.querySelector(s);
const b = (action, label, attrs = '') => `<button type="button" data-action="${action}" ${attrs}>${label}</button>`;
export const effortNames = ['Nhanh', 'Trung bình', 'Kỹ hơn'];
export const CHAT_TIME_PRESETS=[
 ['fast','Nhanh · 2 phút',120],
 ['standard','Chuẩn · 5 phút',300],
 ['deep','Kỹ · 20 phút',1200],
 ['extended','Sâu · 60 phút',3600],
];
export const ASSISTANT_DROP_EXTENSIONS = ['docx', 'pdf', 'txt', 'md', 'pptx', 'png', 'jpg', 'jpeg', 'webp'];
export const MAX_ASSISTANT_DROP_BYTES = 15 * 1024 * 1024;
const DROP_ZONE_SELECTOR = '.assistant, .assistant-panel, .chat, #chat-form, #prompt, .upload-zone';

/** Kiểm tra định dạng và dung lượng tệp kéo–thả hợp lệ trước khi đọc hoặc gửi OCR. */
export function validateDroppedSourceFile(file) {
  if (!file || typeof file.name !== 'string' || !file.name.trim()) {
    return { ok: false, ext: '', error: 'Chưa có tệp hợp lệ để tải lên.' };
  }
  const dot = file.name.lastIndexOf('.');
  const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  if (!ASSISTANT_DROP_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      ext,
      error: 'Định dạng chưa hỗ trợ. Kéo thả tệp .docx, .pdf, .txt, .md, .pptx hoặc ảnh PNG/JPEG/WEBP.',
    };
  }
  if (typeof file.size === 'number') {
    if (file.size <= 0) return { ok: false, ext, error: 'Tệp đang trống (0 byte).' };
    if (file.size > MAX_ASSISTANT_DROP_BYTES) return { ok: false, ext, error: 'Tệp vượt quá giới hạn 15 MB.' };
  }
  const kind = ext === 'pdf' ? 'pdf' : ext === 'pptx' ? 'slides' : ['docx', 'txt', 'md'].includes(ext) ? 'text' : 'image';
  return { ok: true, ext, kind, name: file.name, size: file.size || 0 };
}

/** Rút danh sách File từ DataTransfer khi kéo–thả vào trình duyệt. */
export function extractDroppedFiles(dataTransfer) {
  if (!dataTransfer) return [];
  if (dataTransfer.files?.length) return Array.from(dataTransfer.files);
  if (dataTransfer.items?.length) {
    return Array.from(dataTransfer.items)
      .filter(item => item.kind === 'file' && typeof item.getAsFile === 'function')
      .map(item => item.getAsFile())
      .filter(Boolean);
  }
  return [];
}

/** Chỉ chặn/nổi bật vùng thả khi đang kéo tệp thực sự, không ảnh hưởng kéo chữ trong editor. */
export function hasDraggedFiles(dataTransfer) {
  if (!dataTransfer) return false;
  if (dataTransfer.files?.length) return true;
  const types = Array.from(dataTransfer.types || []);
  if (types.includes('Files') || types.includes('application/x-moz-file')) return true;
  return Array.from(dataTransfer.items || []).some(item => item.kind === 'file');
}

/** Lọc danh sách tệp kéo–thả thành các tệp hợp lệ và tệp bị từ chối kèm thông báo lỗi. */
export function filterDroppedSourceFiles(fileList) {
  const accepted = [], rejected = [];
  for (const file of Array.from(fileList || [])) {
    const checkFile = validateDroppedSourceFile(file);
    if (checkFile.ok) accepted.push(file);
    else rejected.push({ file, error: checkFile.error, ext: checkFile.ext });
  }
  return { accepted, rejected };
}

const REF_TYPE_ALIASES = {
  mcq: 'mcq',
  choice: 'mcq',
  multichoice: 'mcq',
  'multiple choice': 'mcq',
  'trac nghiem': 'mcq',
  tracnghiem: 'mcq',
  truefalse: 'truefalse',
  'true false': 'truefalse',
  tf: 'truefalse',
  'dung sai': 'truefalse',
  dungsai: 'truefalse',
  short: 'short',
  'short answer': 'short',
  shortanswer: 'short',
  'tra loi ngan': 'short',
  traloingan: 'short',
  essay: 'essay',
  'tu luan': 'essay',
  tuluan: 'essay',
};
function normalizeRefQuestionType(rawType) {
  const raw = String(rawType ?? '').normalize('NFC').trim().toLowerCase();
  if (!raw) return 'mcq';
  const folded = raw.replace(/[-_\s]+/g, ' ').trim();
  return REF_TYPE_ALIASES[raw] || REF_TYPE_ALIASES[folded] || 'mcq';
}
function rubricStepPoints(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.points != null && item.points !== '' && typeof item.points !== 'boolean') {
    const n = Number(item.points);
    if (Number.isFinite(n)) return n;
  }
  if (item.pointsQ4 != null && item.pointsQ4 !== '' && typeof item.pointsQ4 !== 'boolean') {
    const q4 = Number(item.pointsQ4);
    if (Number.isFinite(q4)) return q4 / 4;
  }
  return null;
}
function rubricStepText(item) {
  if (!item || typeof item !== 'object') return '';
  const raw = item.text ?? item.step ?? item.content ?? '';
  const s = String(raw).trim();
  return s || String(documentPlain(item.richDoc) || '').trim();
}

function refreshRichNodeIds(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(refreshRichNodeIds);
  const next = { ...node };
  if (next.attrs && typeof next.attrs === 'object' && next.attrs.id) next.attrs = { ...next.attrs, id: uid() };
  if (Array.isArray(next.content)) next.content = next.content.map(refreshRichNodeIds);
  return next;
}

/** Nhân bản một câu hỏi với UUID mới cho câu, block và công thức/bảng/ảnh đính kèm. */
export function duplicateQuestionInExam(exam, questionId) {
  const idx = (exam?.questions || []).findIndex(q => q.id === questionId);
  if (idx < 0) return null;
  const copy = clone(exam.questions[idx]);
  copy.id = uid();
  copy.v = 1;
  copy.check = null;
  delete copy.blockIds;
  delete copy.approval;
  delete copy.verification;
  delete copy.generated;
  delete copy.independentCheck;
  delete copy.answerReview;
  delete copy.slotId;
  delete copy.cellId;
  if (copy.richDoc) copy.richDoc = refreshRichNodeIds(copy.richDoc);
  if (copy.explanationDoc) copy.explanationDoc = refreshRichNodeIds(copy.explanationDoc);
  if (copy.passageRichDoc) copy.passageRichDoc = refreshRichNodeIds(copy.passageRichDoc);
  if (copy.solutionStepsDoc) copy.solutionStepsDoc = refreshRichNodeIds(copy.solutionStepsDoc);
  if (copy.solutionDoc) copy.solutionDoc = refreshRichNodeIds(copy.solutionDoc);
  if (Array.isArray(copy.optionDocs)) copy.optionDocs = copy.optionDocs.map(doc => doc ? refreshRichNodeIds(doc) : doc);
  if (Array.isArray(copy.rubric)) copy.rubric = copy.rubric.map(r => ({ ...r, ...(r.richDoc ? { richDoc: refreshRichNodeIds(r.richDoc) } : {}) }));
  if (Array.isArray(copy.formulas)) copy.formulas = copy.formulas.map(f => ({ ...f, id: uid() }));
  if (Array.isArray(copy.tables)) copy.tables = copy.tables.map(t => t && typeof t === 'object' ? ({
    ...t,
    id: uid(),
    ...(Array.isArray(t.rows) ? { rows: t.rows.map(row => Array.isArray(row) ? row.map(cell => cell && typeof cell === 'object' && cell.type === 'doc' ? refreshRichNodeIds(cell) : cell) : row) } : {}),
  }) : t);
  if (Array.isArray(copy.images)) copy.images = copy.images.map(im => ({ ...im, id: uid() }));
  exam.questions.splice(idx + 1, 0, copy);
  return copy;
}

/** Hoán đổi vị trí câu hỏi lên (-1) hoặc xuống (+1) trong đề. */
export function moveQuestionInExam(exam, questionId, delta) {
  const list = exam?.questions;
  if (!Array.isArray(list)) return false;
  const idx = list.findIndex(q => q.id === questionId), target = idx + delta;
  if (idx < 0 || target < 0 || target >= list.length) return false;
  [list[idx], list[target]] = [list[target], list[idx]];
  return true;
}

/** Bật/tắt trạng thái giáo viên đã duyệt trên câu hỏi mà không mất kiểm chứng cấu trúc. */
export function toggleQuestionApprovalInExam(exam, question) {
  if (!question) return false;
  if (isApproved(question)) {
    question.approval = null;
    if (question.check?.version === question.v && question.check.status === 'approved') {
      check(exam, question);
    }
    return false;
  }
  approveQuestion(question);
  if (question.answerReview?.version === question.v && Array.isArray(exam.docs)) check(exam, question);
  return true;
}

/** Tạo thanh thao tác nhanh gọn ngay trên đầu mỗi block câu hỏi. */
export function questionQuickActionsHTML(q, index, total, iconFn) {
  const approved = isApproved(q);
  const needsReview = q.check?.version === q.v && q.check.status === 'review';
  const ico = typeof iconFn === 'function' ? iconFn : () => '';
  const firstTableId = q.tables?.length ? q.tables[0]?.id : '';
  const qid = esc(q.id);
  return [
    b('quick-image', ico('image') || 'Ảnh', `class="icon q-quick-btn" data-id="${qid}" aria-label="Chèn ảnh câu ${index + 1}" title="Chèn ảnh"`),
    b('quick-table', '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 8h18M9 8v13M15 8v13"/></svg>', `class="icon q-quick-btn" data-id="${qid}"${firstTableId ? ` data-table="${esc(firstTableId)}"` : ''} aria-label="Chèn hoặc sửa bảng câu ${index + 1}" title="${firstTableId ? 'Sửa bảng của câu' : 'Chèn bảng'}"`),
    b('quick-figure', '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V4m-3 3 3-3 3 3M4 20h16m-3-3 3 3-3 3M7 16l5-8 5 8Z"/></svg>', `class="icon q-quick-btn" data-id="${qid}" aria-label="Chèn hoặc sửa hình học câu ${index + 1}" title="Hình học tọa độ"`),
    b('quick-audio', q.audio ? '🔊✓' : '🔊', `class="q-quick-btn q-quick-symbol" data-id="${qid}" aria-label="Đính kèm audio nghe câu ${index + 1}" title="Đính kèm Audio nghe (.mp3/.wav)"`),
    b('toggle-approve-question', (ico('check') || '✓') + `<span>${approved ? 'Đã duyệt' : 'Duyệt'}</span>`, `class="q-quick-btn q-approve-btn${approved ? ' is-approved' : needsReview ? ' is-review' : ''}" data-id="${qid}" aria-pressed="${approved}" aria-label="${approved ? 'Bỏ duyệt' : 'Duyệt'} câu ${index + 1}" title="${approved ? 'Bấm để bỏ duyệt câu' : 'Đánh dấu giáo viên đã duyệt'}"`),
    b('quick-move-up', '↑', `class="q-quick-btn q-quick-symbol" data-id="${qid}" ${index === 0 ? 'disabled' : ''} aria-label="Đưa câu ${index + 1} lên" title="Đưa câu lên"`),
    b('quick-move-down', '↓', `class="q-quick-btn q-quick-symbol" data-id="${qid}" ${index >= total - 1 ? 'disabled' : ''} aria-label="Đưa câu ${index + 1} xuống" title="Đưa câu xuống"`),
    b('question-meta', ico('settings') || '⚙', `class="icon q-quick-btn" data-id="${qid}" aria-label="Thông tin câu ${index + 1}" title="Thuộc tính, nguồn & xóa câu"`),
  ].join('');
}

/** Suy luận ngữ cảnh làm việc hiện tại của đề để gợi ý hành động Trợ lý phù hợp. */
export function inferAssistantContextState(exam, { selectedId = null, scope = null, matrixOpen = false, matrixPhase = null } = {}) {
  const questions = exam?.questions || [];
  const docs = exam?.docs || [];
  const attachedIds = new Set(exam?.assistantSources || []);
  const attachedDocs = docs.filter(d => attachedIds.has(d.id));
  const reviewQuestions = questions.map((q, index) => ({ q, index })).filter(({ q }) => q?.check?.version === q?.v && q.check.status === 'review');
  const unapprovedQuestions = questions.map((q, index) => ({ q, index })).filter(({ q }) => !isApproved(q));
  const activeSelectedId = scope?.id || selectedId;
  const selectedIndex = activeSelectedId ? questions.findIndex(q => q.id === activeSelectedId) : -1;
  const selectedQuestion = selectedIndex >= 0 ? questions[selectedIndex] : null;
  const reqCount = (exam?.matrix || []).reduce((n, r) => n + (r.targets || []).reduce((a, b) => a + (Number(b) || 0), 0), 0);
  const readableDocs = docs.filter(d => documentPages(d).some(p => p.text?.trim()));
  let mode = 'empty';
  if (matrixOpen) mode = 'matrix-open';
  else if (selectedQuestion || scope) mode = 'selected-question';
  else if (questions.length && (reviewQuestions.length || unapprovedQuestions.length)) mode = 'needs-review';
  else if (questions.length) mode = 'ready';
  else if (attachedDocs.length || docs.length) mode = 'has-sources';
  return {
    mode,
    matrixPhase,
    questionCount: questions.length,
    docsCount: docs.length,
    attachedCount: attachedDocs.length,
    readableDocsCount: readableDocs.length,
    reviewCount: reviewQuestions.length,
    unapprovedCount: unapprovedQuestions.length,
    approvedCount: questions.length - unapprovedQuestions.length,
    reqCount,
    selectedIndex,
    selectedQuestion,
    firstIssue: reviewQuestions[0] || unapprovedQuestions[0] || null,
  };
}

/** Sinh các hành động gợi ý thông minh theo 5 trạng thái đề thay cho 3 nút tĩnh. */
export function buildContextualAssistantSuggestions(exam, options = {}) {
  const st = inferAssistantContextState(exam, options);
  const subject = exam?.subject || 'Môn học';
  const grade = exam?.grade ? `Lớp ${exam.grade}` : '';
  if (st.mode === 'matrix-open') {
    return {
      ...st,
      badge: 'Đang mở ma trận đề',
      summary: st.matrixPhase === 'running'
        ? 'Trợ lý đang tự sinh và giải lại từng câu theo ma trận.'
        : st.matrixPhase === 'review'
          ? 'Xem bản đề xuất trên trang rồi bấm ✓ Chấp nhận hoặc ✕ Bỏ đề xuất.'
          : `Kiểm tra chủ đề, điểm và ${st.attachedCount ? st.attachedCount + ' nguồn đang gắn' : 'gắn nguồn'} trước khi sinh.`,
      actions: [
        { kind: 'action', action: 'assistant-sources', label: st.attachedCount ? `Nguồn đang gắn (${st.attachedCount})` : 'Gắn nguồn cho ma trận', hint: 'SGK, Đề cá nhân, Cộng đồng, Tệp', tag: 'Nguồn đối chiếu' },
        { kind: 'action', action: 'matrix', label: 'Mở bảng ma trận đầy đủ', hint: `${st.reqCount} câu yêu cầu`, tag: 'Cơ cấu đề' },
      ],
    };
  }
  if (st.mode === 'selected-question' && st.selectedQuestion) {
    const qNum = st.selectedIndex + 1;
    const q = st.selectedQuestion;
    const typeLabel = QUESTION_TYPES[normalizeRefQuestionType(q.type)] || 'Câu hỏi';
    return {
      ...st,
      badge: options.scope?.text && !options.scope.wholeField ? `Đang bôi đen Câu ${qNum}` : `Đang chọn Câu ${qNum} · ${typeLabel}`,
      summary: `Sửa đúng Câu ${qNum} hoặc kiểm tra độc lập trước khi duyệt.`,
      actions: [
        { kind: 'prompt', action: 'studio-prompt', label: `Viết lại Câu ${qNum} rõ hơn, giữ đáp án`, prompt: `Viết lại câu ${qNum} cho rõ ràng và chuẩn mực hơn, giữ nguyên ý chính và đáp án đúng.`, hint: 'So sánh trước/sau 2 cột để đối chiếu', tag: 'Sửa đúng câu chọn', primary: true },
        { kind: 'action', action: 'ai-check', label: `Giải lại độc lập Câu ${qNum} bằng AI`, dataId: q.id, hint: 'Không đưa đáp án lưu cho AI', tag: 'Kiểm tra độc lập' },
        { kind: 'action', action: 'quick-formula', label: `Chèn công thức / mẫu Câu ${qNum}`, dataId: q.id, hint: 'Mở trình soạn công thức & mẫu trực quan', tag: 'Công thức & mẫu' },
      ],
    };
  }
  if (st.mode === 'needs-review' && st.firstIssue) {
    const issueNum = st.firstIssue.index + 1;
    return {
      ...st,
      badge: st.reviewCount ? `${st.reviewCount} câu cần rà · ${st.approvedCount}/${st.questionCount} đã duyệt` : `${st.unapprovedCount}/${st.questionCount} câu chờ duyệt`,
      summary: 'Mở nhanh câu cần kiểm tra, giải lại bằng AI hoặc lập ma trận ngược từ đề.',
      actions: [
        { kind: 'action', action: 'jump-first-review', label: `Mở câu cần rà đầu tiên (Câu ${issueNum})`, dataId: st.firstIssue.q.id, hint: st.reviewCount ? 'Có cảnh báo cần xem lại' : 'Chưa gắn dấu duyệt', tag: 'Ưu tiên rà soát', primary: true },
        { kind: 'action', action: 'ai-check', label: `Giải lại Câu ${issueNum} bằng AI`, dataId: st.firstIssue.q.id, hint: 'Đối chiếu đáp án & căn cứ', tag: 'Giải độc lập' },
        { kind: 'action', action: 'local-matrix', label: exam?.matrixConfirmed ? 'Sinh thêm theo ma trận' : 'Lập ma trận ngược từ đề', hint: `${st.questionCount} câu hiện có`, tag: 'Ma trận đề' },
      ],
    };
  }
  if (st.mode === 'has-sources') {
    const srcCount = st.attachedCount || st.docsCount;
    const actions = [
      { kind: 'action', action: 'local-matrix', label: `Sinh đề từ ${srcCount} nguồn đã nạp`, hint: exam?.matrixConfirmed ? `Ma trận ${st.reqCount} câu đã xác nhận` : 'Đề xuất / chỉnh ma trận rồi sinh', tag: 'Theo nguồn đã gắn', primary: true },
      { kind: 'action', action: 'assistant-sources', label: 'Chọn trang & 4 kênh nguồn', hint: `${st.attachedCount} đang gắn · ${st.docsCount} tài liệu`, tag: 'Quản lý nguồn' },
    ];
    if (st.readableDocsCount) actions.push({ kind: 'action', action: 'parse-first-doc', label: 'Tách câu từ đề cũ trong nguồn', hint: 'Nhận diện Câu 1 / Bài 1 tại máy', tag: 'Tách câu nhanh' });
    return {
      ...st,
      badge: `Đã có ${srcCount} nguồn sẵn sàng`,
      summary: 'Sinh đề bám sát trang nguồn đã chọn hoặc tách câu hỏi từ tệp vừa nạp.',
      actions,
    };
  }
  if (st.mode === 'ready') {
    return {
      ...st,
      badge: `Đã duyệt ${st.questionCount}/${st.questionCount} câu`,
      summary: 'Đề đã sẵn sàng kiểm tra ngắt trang A4, tạo nhiều mã đề hoặc lập ma trận đối chiếu.',
      actions: [
        { kind: 'action', action: 'export', label: 'Kiểm tra A4 & Xuất đề / Mã đề', hint: 'Kiểm tra khổ in A4 · Word, PDF, HTML', tag: 'Sẵn sàng xuất', primary: true },
        { kind: 'action', action: 'local-matrix', label: 'Lập ma trận ngược / Sinh thêm', hint: 'Đối chiếu chủ đề & mức độ', tag: 'Ma trận đối chiếu' },
        { kind: 'action', action: 'assistant-sources', label: 'Xem nguồn đang gắn', hint: `${st.attachedCount} nguồn`, tag: 'Nguồn tài liệu' },
      ],
    };
  }
  return {
    ...st,
    badge: `Đề trống · ${subject}${grade ? ' ' + grade : ''}`,
    summary: 'Kéo–thả tệp (.docx, .pdf, ảnh…) vào khung này hoặc chọn học liệu, ma trận để bắt đầu.',
    actions: [
      { kind: 'action', action: 'import-doc', label: 'Tải hoặc kéo–thả nguồn tài liệu', hint: '.docx, .pdf, .txt, .md, .pptx, ảnh', tag: 'Từ kho của thầy cô', primary: true },
      { kind: 'action', action: 'lesson-sources', label: 'Chọn học liệu mẫu / SGK', hint: [subject, grade].filter(Boolean).join(' · '), tag: 'Bám sát chương trình' },
      { kind: 'action', action: 'local-matrix', label: `Soạn đề ${subject} theo ma trận`, hint: 'Gợi ý cơ cấu & tự kiểm câu', tag: 'Đề xuất theo ma trận' },
    ],
  };
}

export function contextualSuggestionsHTML(exam, options = {}) {
  const plan = buildContextualAssistantSuggestions(exam, options);
  const contextHeaderHTML = `<div class="assistant-context-head"><span class="ctx-badge assistant-context-badge">${esc(plan.badge)}</span><p class="ctx-summary">${esc(plan.summary)}</p></div>`;
  const buttons = plan.actions.map(item => {
    const attrs = item.kind === 'prompt'
      ? `class="suggestion-card${item.primary ? ' is-primary' : ''}" data-prompt="${esc(item.prompt)}"`
      : `class="suggestion-card${item.primary ? ' is-primary' : ''}"${item.dataId ? ` data-id="${esc(item.dataId)}"` : ''}`;
    const sub = item.hint ? `<small>${esc(item.hint)}</small>` : '';
    const tag = item.tag ? `<em class="suggestion-tag">${esc(item.tag)}</em>` : '';
    return b(item.action, `<span><b>${esc(item.label)}</b>${sub}${tag}</span><span>→</span>`, attrs);
  }).join('');
  return { plan, buttons, contextHeaderHTML };
}

function setDropOverlayState(active, message = '') {
  document.querySelectorAll('.assistant, .assistant-panel, .chat, #chat-form, #prompt, .upload-zone').forEach(el => {
    if (el !== activeDropHost) el.classList.remove('is-drop-active');
  });
  const overlay = document.querySelector('.assistant-drop-overlay');
  if (overlay) {
    overlay.hidden = !active || activeDropHost?.classList?.contains('upload-zone');
    overlay.style.display = overlay.hidden ? 'none' : 'grid';
    if (message && overlay.querySelector('strong')) overlay.querySelector('strong').textContent = message;
  }
}

function clearDropState() {
  if (activeDropHost) activeDropHost.classList.remove('is-drop-active');
  activeDropHost = null;
  setDropOverlayState(false);
}

function bindAssistantDropZone() {
  const assistant = document.querySelector('.assistant');
  if (assistant && !assistant.querySelector('.assistant-drop-overlay')) {
    const overlay = document.createElement('div');
    overlay.className = 'assistant-drop-overlay';
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = 'position:absolute;inset:8px;z-index:25;display:none;place-items:center;pointer-events:none;border:2px dashed var(--brand, #0f4c81);border-radius:14px;background:rgba(232,242,252,0.94);color:var(--brand-hover, #0b3a63);text-align:center;padding:20px';
    overlay.innerHTML = '<div class="assistant-drop-card"><strong>Thả tệp để nạp nguồn cho Trợ lý</strong><p style="margin:6px 0 0;font-size:12px;color:var(--ink-muted, #4b6178)">Hỗ trợ .docx, .pdf, .txt, .md, .pptx và ảnh PNG/JPEG/WEBP (tối đa 15 MB)</p></div>';
    assistant.append(overlay);
  }
  if (dropInitialized) return;
  dropInitialized = true;
  const resolveZone = target => target?.closest?.(DROP_ZONE_SELECTOR) || null;
  const resolveHost = zone => !zone ? null : zone.classList.contains('upload-zone') ? zone : (zone.closest('.assistant, .assistant-panel, .chat') || zone);
  document.addEventListener('dragenter', event => {
    if (!hasDraggedFiles(event.dataTransfer)) return;
    const host = resolveHost(resolveZone(event.target));
    if (!host) return;
    event.preventDefault();
    activeDropHost = host;
    host.classList.add('is-drop-active');
    setDropOverlayState(true);
  });
  document.addEventListener('dragover', event => {
    if (!hasDraggedFiles(event.dataTransfer)) return;
    const host = resolveHost(resolveZone(event.target));
    if (!host) { clearDropState(); return; }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (activeDropHost !== host) {
      activeDropHost?.classList.remove('is-drop-active');
      activeDropHost = host;
    }
    host.classList.add('is-drop-active');
    setDropOverlayState(true);
  });
  document.addEventListener('dragleave', event => {
    if (!activeDropHost) return;
    if (event.relatedTarget && activeDropHost.contains(event.relatedTarget)) return;
    if (!event.relatedTarget || !resolveHost(resolveZone(event.relatedTarget))) clearDropState();
  });
  document.addEventListener('dragend', clearDropState);
  document.addEventListener('drop', async event => {
    const zone = resolveZone(event.target);
    const host = resolveHost(zone);
    clearDropState();
    if (!host) return;
    const files = extractDroppedFiles(event.dataTransfer);
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (document.querySelector('.paper.ai-writing')) {
      c?.toast?.('Chờ AI xử lý xong rồi nạp thêm nguồn.');
      return;
    }
    const { accepted, rejected } = filterDroppedSourceFiles(files);
    if (!accepted.length) {
      c?.toast?.(rejected[0]?.error || 'Định dạng tệp chưa hỗ trợ.');
      return;
    }
    if (rejected.length) c?.toast?.(rejected[0].error);
    else if (accepted.length > 1) c?.toast?.(`Đang nạp tệp "${accepted[0].name}" (hỗ trợ đối chiếu từng tệp một).`);
    const attachToAssistant = !host.classList.contains('upload-zone');
    try {
      if (typeof c?.importDroppedFile === 'function') await c.importDroppedFile(accepted[0], { attachToAssistant });
      else c?.toast?.('Chưa sẵn sàng bộ đọc tệp tại đây.');
    } catch (err) {
      c?.toast?.(err?.message || 'Chưa đọc được tệp đã thả.');
    }
  });
}
export function formatProviderName(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'local_verifier' || low === 'client_verifier' || low === 'local') return 'Kiểm tra tại máy';
  if (low === 'agy_orchestrator' || low === 'agy-orchestrator') return 'Trợ lý AGY';
  if (low === 'fixture' || low === 'mock') return 'Mẫu kiểm tra';
  if (low === 'deepseek' || low.startsWith('deepseek')) return 'DeepSeek';
  if (low === 'gemini' || low.startsWith('gemini')) return 'Gemini';
  if (low === 'ollama' || low.startsWith('ollama')) return 'Ollama';
  if (low === 'agy' || low === 'agy_cli' || low === 'agy-cli' || low.startsWith('agy')) return 'AGY CLI';
  if (low === 'openai' || low.startsWith('gpt')) return 'OpenAI';
  return s;
}
export function formatLatencyLabel(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  return Math.max(0.1, n / 1000).toFixed(1).replace('.', ',') + 's';
}
export function chatMetaBadgeText(m) {
  const provider = formatProviderName(m?.providerUsed);
  const fallbackFrom = formatProviderName(m?.fallbackFrom);
  const model = String(m?.modelUsed || '').trim();
  const latency = formatLatencyLabel(m?.latencyMs);
  const label = fallbackFrom ? (provider ? `${provider} (dự phòng từ ${fallbackFrom})` : `Dự phòng từ ${fallbackFrom}`) : provider;
  return [label, model, latency].filter(Boolean).join(' · ');
}
export function effortInstruction(e) { return ['Trả lời ngắn gọn, giữ đủ đáp án và căn cứ cần thiết.', 'Trình bày lời giải theo các bước chính và đối chiếu các điều kiện.', 'Phân tích kỹ điều kiện, trường hợp đặc biệt; tự kiểm tra kết quả và nêu các bước giải, thang điểm chi tiết.'][e.aiEffort ?? 1]; }

function formatCheckAnswerLabel(ans, qType = 'mcq') {
  return formatQuestionAnswerText(ans, qType);
}
function renderInlineAnswerHTML(ans, qType = 'mcq') {
  const text = formatQuestionAnswerText(ans, qType);
  if (!text) return '';
  const html = renderMarkdownKatexHTML(text).trim();
  return html.replace(/^<p>([\s\S]*)<\/p>$/i, '$1');
}

/** Render an toàn Markdown cơ bản (**đậm**, *nghiêng*, danh sách gạch đầu dòng, xuống dòng) kết hợp KaTeX; chống XSS bằng esc() trước khi chuyển thẻ. */
export function renderMarkdownKatexHTML(raw) {
  const src = String(raw ?? '').replace(/\u0000/g, '');
  if (!src.trim()) return '';
  const codeBlocks = [], inlineCodes = [], mathTokens = [];
  const pushCodeBlock = (lang, body) => {
    const idx = codeBlocks.length;
    const safeLang = typeof lang === 'string' && /^[a-z0-9_+-]{1,32}$/i.test(lang) ? ` class="language-${esc(lang)}"` : '';
    const trimmed = String(body || '').replace(/^\r?\n|\r?\n$/g, '');
    codeBlocks.push(`<pre><code${safeLang}>${esc(trimmed)}</code></pre>`);
    return `\n\u0000KCBLOCK_${idx}\u0000\n`;
  };
  const pushInlineCode = body => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code>${esc(body)}</code>`);
    return `\u0000KICODE_${idx}\u0000`;
  };
  const pushMath = (tex, display) => {
    const idx = mathTokens.length;
    const normalized = canonicalMathLatex(String(tex || '').trim());
    let rendered = '';
    if (normalized) {
      try {
        rendered = katex.renderToString(normalized, { throwOnError: false, trust: false, displayMode: Boolean(display) });
      } catch {
        rendered = esc(normalized);
      }
    }
    mathTokens.push(display ? `<span class="md-katex-display">${rendered}</span>` : rendered);
    return `\u0000KMATH_${idx}\u0000`;
  };
  const withProtectedCode = src
    .replace(/```(?:([a-z0-9_+-]+)[ \t]*\r?\n)?([\s\S]*?)```/gi, (_, lang, body) => pushCodeBlock(lang, body))
    .replace(/(?<!`)`([^`\n]+?)`(?!`)/g, (_, body) => pushInlineCode(body));
  const withTokens = withProtectedCode
    .replace(/(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g, (_, tex) => pushMath(tex, true))
    .replace(/(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]/g, (_, tex) => pushMath(tex, true))
    .replace(/(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)/g, (_, tex) => pushMath(tex, false))
    .replace(/(?<!\\)\$(?!\s)((?:\\.|[^$\n])+?)(?<!\s|\\)\$/g, (_, tex) => pushMath(tex, false));
  const escaped = esc(withTokens);
  const renderInline = line => line
    .replace(/\*\*(?!\s)([^*\n][\s\S]*?\S|\S)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(?!\s)([^*\n]*?\S|\S)\*(?!\*)/g, '<em>$1</em>');
  const lines = escaped.split(/\r?\n/);
  const blocks = [];
  let listItems = [], paraLines = [];
  const flushPara = () => {
    if (!paraLines.length) return;
    blocks.push(`<p>${paraLines.map(renderInline).join('<br>')}</p>`);
    paraLines = [];
  };
  const flushList = () => {
    if (!listItems.length) return;
    blocks.push(`<ul class="md-list">${listItems.map(item => `<li>${renderInline(item)}</li>`).join('')}</ul>`);
    listItems = [];
  };
  for (const line of lines) {
    const codeBlockMatch = line.trim().match(/^\u0000KCBLOCK_(\d+)\u0000$/);
    if (codeBlockMatch) {
      flushList();
      flushPara();
      blocks.push(codeBlocks[Number(codeBlockMatch[1])] || '');
      continue;
    }
    const bullet = line.match(/^\s*(?:[-•]|\*(?!\*))\s+(.+)$/);
    if (bullet) {
      flushPara();
      listItems.push(bullet[1]);
    } else if (!line.trim()) {
      flushList();
      flushPara();
    } else {
      flushList();
      paraLines.push(line);
    }
  }
  flushList();
  flushPara();
  return blocks.join('')
    .replace(/\u0000KMATH_(\d+)\u0000/g, (_, idx) => mathTokens[Number(idx)] || '')
    .replace(/\u0000KICODE_(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)] || '')
    .replace(/\u0000KCBLOCK_(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || '');
}

/** Hộp 2 cột đối chiếu lời giải người ra đề và kết quả giải độc lập (chỉ hiện trong chế độ giáo viên). */
export function dualSolutionGridHTML(q, { teacher = true } = {}) {
  if (!teacher) return '';
  const ic = q?.independentCheck;
  if (!ic || typeof ic !== 'object') return '';
  const qType = normalizeRefQuestionType(q?.type);
  const normQ = q && typeof q === 'object' && q.type !== qType ? { ...q, type: qType } : q;
  const authorAns = savedQuestionAnswerText(normQ);
  const authorAnsHTML = renderInlineAnswerHTML(authorAns, qType);
  const authorExpl = String(q?.explanation || '').trim() || String(documentPlain(q?.explanationDoc) || '').trim();
  const authorSteps = Array.isArray(q?.solutionSteps) && q.solutionSteps.length
    ? q.solutionSteps.map((s, i) => `**Bước ${i + 1}**\n\n${s}`).join('\n\n')
    : String(documentPlain(q?.solutionStepsDoc) || '').trim();
  const authorRubric = Array.isArray(q?.rubric) && q.rubric.length
    ? q.rubric.map(r => { const pt = rubricStepPoints(r), txt = rubricStepText(r); return `- ${txt}${pt != null ? ` (${pt}đ)` : ''}`; }).join('\n')
    : '';
  const authorRaw = [authorExpl && `**Giải thích đáp án**\n\n${authorExpl}`, authorSteps && `**Lời giải chi tiết**\n\n${authorSteps}`, !authorExpl && !authorSteps ? authorRubric : ''].filter(Boolean).join('\n\n');
  const authorBody = authorRaw ? renderMarkdownKatexHTML(authorRaw) : '<p class="hint">Chưa có lời giải chi tiết.</p>';
  const checkAns = formatCheckAnswerLabel(ic.answer, qType);
  const checkAnsHTML = renderInlineAnswerHTML(checkAns, qType);
  const rawProvider = String(ic.provider || '').trim();
  const rawModel = String(ic.model || '').trim();
  const internalMetaRe = /^(?:local_verifier|client_verifier|agy_orchestrator|agy-orchestrator|agy_cli|agy|fixture|mock|local)$/i;
  const cleanMeta = s => internalMetaRe.test(s) || s.includes('_') ? formatProviderName(s) : s;
  const checkProvider = cleanMeta(rawProvider);
  const checkModel = cleanMeta(rawModel);
  const checkFamily = cleanMeta(inferModelFamily(rawProvider, rawModel, ic.modelFamily));
  const authorFamily = cleanMeta(inferModelFamily(q?.generated?.provider, q?.generated?.model, q?.generated?.modelFamily));
  const hasExplicitCross = typeof ic.crossFamily === 'boolean' ? ic.crossFamily : (typeof ic.sameModelFamily === 'boolean' ? !ic.sameModelFamily : null);
  const familyRelation = hasExplicitCross !== null ? hasExplicitCross : (authorFamily && checkFamily ? authorFamily !== checkFamily : null);
  const familyBadgeHTML = familyRelation === true
    ? '<span class="dual-solution-badge is-cross-family">Khác họ</span>'
    : familyRelation === false
      ? '<span class="dual-solution-badge is-same-family">Cùng họ</span>'
      : '';
  const authorFamilyBadgeHTML = authorFamily ? `<span class="dual-solution-badge">Họ: ${esc(authorFamily)}</span>` : '';
  const checkMetaParts = [checkProvider, checkModel && checkModel !== checkProvider ? checkModel : '', checkFamily ? `Họ: ${checkFamily}` : ''].filter(Boolean);
  const checkMeta = checkMetaParts.join(' · ') || 'Kiểm tra độc lập';
  const verdict = resolveIndependentVerdict(ic);
  const statusCls = verdict === 'matched' ? 'is-matched' : verdict === 'inconclusive' ? 'is-inconclusive' : 'is-mismatch';
  const statusLabel = verdict === 'matched' ? 'Khớp đáp án' : verdict === 'inconclusive' ? 'Chưa đủ căn cứ' : 'Lệch đối chiếu';
  const checkSol = String(ic.solution || ic.explanation || '').trim();
  const checkBody = checkSol ? renderMarkdownKatexHTML(checkSol) : '<p class="hint">Không có diễn giải chi tiết từ lượt giải độc lập.</p>';
  const reasonText = String(ic.reason || '').trim();
  const reasonHTML = reasonText ? `<div class="dual-solution-reason read-formula">${renderMarkdownKatexHTML(reasonText)}</div>` : '';
  const optionVerdicts = Array.isArray(ic.optionVerdicts) ? ic.optionVerdicts : [];
  const optionVerdictsHTML = optionVerdicts.length
    ? `<div class="dual-solution-option-verdicts">${optionVerdicts.map((v, idx) => {
      const norm = v === true || v === 'correct' ? 'correct' : v === false || v === 'incorrect' ? 'incorrect' : 'unknown';
      const lbl = norm === 'correct' ? 'Đúng' : norm === 'incorrect' ? 'Sai' : 'Chưa rõ';
      const optTag = qType === 'truefalse' ? `${String.fromCharCode(97 + idx)})` : String.fromCharCode(65 + idx);
      return `<span class="option-verdict-pill is-${norm}">${optTag}: ${lbl}</span>`;
    }).join('')}</div>`
    : '';
  const needsAction = verdict === 'mismatch' || verdict === 'inconclusive';
  const applyCandidate = verdict === 'mismatch' && q?.id ? extractIndependentAnswerUpdate(normQ, ic) : null;
  const applyBtnHTML = applyCandidate ? b('q-apply-independent', 'Dùng đáp án đối chiếu', `class="tiny-btn primary" data-id="${esc(q.id)}"`) : '';
  const actionsHTML = needsAction && q?.id
    ? `<div class="dual-solution-actions" data-dual-actions="${esc(q.id)}">${applyBtnHTML}${b('q-inline-edit', 'Sửa câu', `class="tiny-btn" data-id="${esc(q.id)}"`)}${b('q-recheck', 'Kiểm lại độc lập', `class="tiny-btn" data-id="${esc(q.id)}"`)}${b('q-regenerate', 'Sinh lại câu này', `class="tiny-btn" data-id="${esc(q.id)}"`)}</div>`
    : '';
  return `<div class="dual-solution-grid" data-dual-solution-grid data-verdict="${esc(verdict || '')}">
  <section class="dual-solution-col is-author">
   <header class="dual-solution-head"><strong>Lời giải người ra đề</strong><div class="dual-solution-badges">${authorFamilyBadgeHTML}${authorAnsHTML ? `<span class="dual-solution-badge">Đáp án: ${authorAnsHTML}</span>` : ''}${q?.id && qType !== 'essay' ? b('toggle-solution-edit', 'Sửa lời giải', `class="tiny-btn" data-id="${esc(q.id)}"`) : ''}</div></header>
   <div class="dual-solution-body read-formula">${authorBody}</div>
  </section>
  <section class="dual-solution-col is-independent ${statusCls}">
   <header class="dual-solution-head"><strong>Đối chiếu giải độc lập</strong><div class="dual-solution-badges">${familyBadgeHTML}<span class="dual-solution-badge ${statusCls}">${esc(statusLabel)}</span></div></header>
   <div class="dual-solution-meta">${esc(checkMeta)}${checkAnsHTML ? ` · Đáp án: <b>${checkAnsHTML}</b>` : ''}</div>
   ${reasonHTML}
   ${optionVerdictsHTML}
   <div class="dual-solution-body read-formula">${checkBody}</div>
   ${actionsHTML}
  </section>
 </div>`;
}
function cleanTemplateCardText(text) {
  return String(text ?? '')
    .replace(/\(bảng thống kê\s*<thead>\)/gi, '(bảng thống kê)')
    .replace(/chuẩn\s*<thead>\s*\/\s*<caption>/gi, 'chuẩn bảng số liệu')
    .replace(/chuẩn\s*<thead>/gi, 'chuẩn bảng tiêu đề')
    .replace(/<\/?(?:thead|tbody|tfoot|caption)\b[^>]*>/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
function formatOutlinePoints(points) {
  const n = Number(points);
  return Number.isFinite(n) ? n.toLocaleString('vi-VN') : String(points ?? '');
}
// Lọc tab Mẫu đề thi theo môn và lớp; giữ lựa chọn khi thanh bên vẽ lại.
const templateFilter = {subject: '', grade: ''};
function templateFilterAttrs(subject, grade) {
  const hidden = (templateFilter.subject && subjectScopeKey(subject) !== templateFilter.subject) || (templateFilter.grade && String(grade || '') !== templateFilter.grade);
  return ` data-filter-subject="${esc(subjectScopeKey(subject))}" data-filter-grade="${esc(String(grade || ''))}"${hidden ? ' hidden' : ''}`;
}
function templateFilterPanelHTML(cards, listHTML) {
  const subjects = new Map();
  for (const c of cards) if (c.subject && !subjects.has(subjectScopeKey(c.subject))) subjects.set(subjectScopeKey(c.subject), c.subject);
  const grades = [...new Set(cards.map(c => String(c.grade || '')).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  const subjectOptions = [...subjects].sort((a, b) => a[1].localeCompare(b[1], 'vi')).map(([key, label]) => `<option value="${esc(key)}"${templateFilter.subject === key ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const gradeOptions = grades.map(g => `<option value="${esc(g)}"${templateFilter.grade === g ? ' selected' : ''}>Lớp ${esc(g)}</option>`).join('');
  return `<div class="template-panel" data-template-panel><div class="template-filter" role="group" aria-label="Lọc mẫu đề"><label><span>Môn</span><select data-template-filter="subject"><option value="">Tất cả môn</option>${subjectOptions}</select></label><label><span>Lớp</span><select data-template-filter="grade"><option value="">Tất cả lớp</option>${gradeOptions}</select></label></div><div class="template-list" data-template-list>${markEmptyIntros(listHTML)}</div><p class="template-filter-empty" data-template-empty${hasVisibleCard(listHTML) ? ' hidden' : ''}>Không có mẫu cho môn và lớp đã chọn. Chọn "Tất cả" để xem lại.</p></div>`;
}
function hasVisibleCard(html) {
  return [...html.matchAll(/<button[^>]*>/g)].some(m => m[0].includes('template-card') && !/\shidden(?=[\s>])/.test(m[0]));
}
// Ẩn tiêu đề nhóm khi mọi thẻ trong nhóm bị lọc.
function markEmptyIntros(html) {
  return html.split('<div class="template-intro">').map((part, i) => i === 0 ? part : (hasVisibleCard(part) ? '<div class="template-intro">' : '<div class="template-intro" hidden>') + part).join('');
}
function applyTemplateFilter(panel) {
  const list = panel.querySelector('[data-template-list]');
  if (!list) return;
  let visibleTotal = 0, intro = null, introCount = 0;
  const closeIntro = () => { if (intro) intro.hidden = introCount === 0; };
  for (const el of list.children) {
    if (el.classList.contains('template-intro')) { closeIntro(); intro = el; introCount = 0; continue; }
    if (!el.matches('.template-card')) continue;
    const hide = (templateFilter.subject && el.dataset.filterSubject !== templateFilter.subject) || (templateFilter.grade && el.dataset.filterGrade !== templateFilter.grade);
    el.hidden = Boolean(hide);
    if (!hide) { visibleTotal++; introCount++; }
  }
  closeIntro();
  const empty = panel.querySelector('[data-template-empty]');
  if (empty) empty.hidden = visibleTotal > 0;
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('change', (event) => {
    const select = event.target?.closest?.('[data-template-filter]');
    if (!select) return;
    templateFilter[select.dataset.templateFilter] = select.value;
    const panel = select.closest('[data-template-panel]');
    if (panel) applyTemplateFilter(panel);
  });
}

export function referenceSide(e, selected, tab) {
  if (tab === 'templates') {
    const curSubject = String(e?.subject || 'Toán').trim() || 'Toán';
    const curKey = subjectScopeKey(curSubject);
    const curGrade = String(e?.grade || (THPT_DEFAULT_SUBJECTS.has(curKey) ? '10' : '9')).trim();
    const framePeriods = curGrade === '9' ? [['Tuyển sinh vào lớp 10', 120], ['Giữa học kỳ', 90], ['Cuối học kỳ II', 90]] : [['Giữa học kỳ I', 45], ['Cuối học kỳ I', 90], ['Cuối học kỳ II', 90]];
    const frameHTML = framePeriods.map(([period, minutes]) => `<button class="template-card reference-featured"${templateFilterAttrs(curSubject, curGrade)} data-action="template-frame" data-period="${esc(period)}" data-minutes="${minutes}" data-subject="${esc(curSubject)}" data-grade="${esc(curGrade)}"><strong>${esc(period)} · ${esc(curSubject)} ${esc(curGrade)}</strong><small>Khung 5 câu/bài, tổng 10 điểm, đáp án và barem</small></button>`).join('');
    const samples = [
      { action: 'load-reference-exam', subject: 'Toán', grade: '9', title: 'Tuyển sinh 10 · Đề hoàn chỉnh', desc: '5 bài · 10 điểm · hình, tham số và barem chi tiết', featured: true },
      { action: 'load-ai-demo', subject: 'Toán', grade: '9', title: 'Đề minh họa AI · 5 bài + hình', desc: 'Trợ lý AI tạo sẵn · cần giáo viên rà soát' },
      { action: 'essay-sample', subject: 'Toán', grade: '9', title: 'Toán 9 · Tự luận', desc: '5 bài · 90 phút · đáp án và thang điểm', mini: true },
      { action: 'create-sample', subject: 'Toán', grade: '9', title: 'Toán 9 · Trắc nghiệm', desc: 'Phương trình, hàm số, hình học', mini: true },
      { action: 'create-sample', subject: 'Địa lí', grade: '10', title: 'Địa lí 10', desc: 'Bảng số liệu và biểu đồ', mini: true },
      { action: 'create-sample', subject: 'Ngữ văn', grade: '9', title: 'Ngữ văn 9', desc: 'Đọc hiểu và đối chiếu ngữ liệu', mini: true },
    ];
    const rank = item => {
      if (subjectScopeKey(item.subject) !== curKey) return 0;
      return String(item.grade) === curGrade ? 2 : 1;
    };
    const workshopSorted = WORKSHOP_SUBJECT_TEMPLATES.map((tpl, idx) => ({ tpl, idx, r: rank(tpl) })).sort((a, b) => b.r - a.r || a.idx - b.idx).map(x => x.tpl);
    const workshopHTML = workshopSorted.map(tpl => `<button${templateFilterAttrs(tpl.subject, tpl.grade)} class="template-card workshop-template-card${subjectScopeKey(tpl.subject) === curKey ? ' reference-featured' : ''}" data-action="load-workshop-sample" data-template-id="${esc(tpl.id)}" data-subject="${esc(tpl.subject)}" data-grade="${esc(tpl.grade)}"><strong>${esc(cleanTemplateCardText(tpl.shortTitle || tpl.title))}${tpl.badge ? ` <span class="pill">${esc(tpl.badge)}</span>` : ''}</strong><small>${esc(cleanTemplateCardText(tpl.desc))}</small></button>`).join('');
    const sorted = samples.map((item, idx) => ({ item, idx, r: rank(item) })).sort((a, b) => b.r - a.r || a.idx - b.idx).map(x => x.item);
    const hasSubjectSample = sorted.some(item => subjectScopeKey(item.subject) === curKey) || workshopSorted.some(item => subjectScopeKey(item.subject) === curKey);
    const extraSubjectCard = hasSubjectSample ? '' : `<button class="template-card reference-featured"${templateFilterAttrs(curSubject, curGrade)} data-action="create-sample" data-subject="${esc(curSubject)}"><div class="mini-sheet">${Array.from({ length: 5 }, () => '<i></i>').join('')}</div><strong>${esc(curSubject)} ${esc(curGrade)} · Mẫu khởi tạo</strong><small>Khởi tạo đề ${esc(curSubject)} lớp ${esc(curGrade)} theo cấu hình môn</small></button>`;
    const sampleHTML = sorted.map(item => `<button class="template-card${item.featured ? ' reference-featured' : ''}"${templateFilterAttrs(item.subject, item.grade)} data-action="${item.action}"${item.action === 'create-sample' || item.action === 'essay-sample' ? ` data-subject="${esc(item.subject)}"` : ''}>${item.mini ? `<div class="mini-sheet">${Array.from({ length: 5 }, () => '<i></i>').join('')}</div>` : ''}<strong>${esc(cleanTemplateCardText(item.title))}</strong><small>${esc(cleanTemplateCardText(item.desc))}</small></button>`).join('');
    const listHTML = hasSubjectSample
      ? `<div class="template-intro">Kho mẫu đề 9 môn Workshop (BGD 2025)</div>${workshopHTML}<div class="template-intro">Mẫu minh họa bổ sung (${esc(curSubject)} ${esc(curGrade)})</div>${sampleHTML}<div class="template-intro">Tạo khung nhanh theo môn đang soạn</div>${frameHTML}`
      : `<div class="template-intro">Khung &amp; mẫu cho ${esc(curSubject)} ${esc(curGrade)}</div>${extraSubjectCard}${frameHTML}<div class="template-intro">Kho mẫu đề 9 môn Workshop (BGD 2025)</div>${workshopHTML}<div class="template-intro">Mẫu tham khảo khác</div>${sampleHTML}`;
    const allCards = [...WORKSHOP_SUBJECT_TEMPLATES, ...samples, {subject: curSubject, grade: curGrade}];
    return templateFilterPanelHTML(allCards, listHTML);
  }
  if (tab !== 'outline') return null;
  if (!e.questions.length) return '<p class="outline-empty">Các tiêu đề và câu hỏi trong tài liệu sẽ xuất hiện ở đây.</p>';
  const outlinePlan = buildExamDisplayPlan(e, { partNumbering: resolveExamPartNumbering(e) });
  const outlinePartsHTML = outlinePlan.parts.map(part => {
    const partDomIdx = part.partIndex - 1;
    const partItemsHTML = part.indices.map(i => {
      const q = e.questions[i];
      const itemMeta = outlinePlan.items[i];
      const qType = normalizeRefQuestionType(q.type);
      const qPts = rubricStepPoints(q);
      const qStem = q.stem || documentPlain(q.richDoc);
      const grp = String(q.choiceGroup || '').trim();
      const qLabel = itemMeta?.shortLabel || `${qType === 'essay' ? 'Bài' : 'Câu'} ${i + 1}`;
      return `<button class="outline-item ${selected === q.id ? 'active' : ''}" data-action="select" data-id="${esc(q.id)}" title="${esc(qStem)}"><svg class="outline-document-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg><span class="outline-title">${esc(qLabel)}${qPts ? ' (' + formatOutlinePoints(qPts) + 'đ)' : ''}${grp ? ` [${esc(grp)}]` : ''} · ${esc(qStem || 'Câu hỏi mới')}</span></button>`;
    }).join('');
    return `<button class="outline-section" data-action="scroll-heading" data-section-part="${partDomIdx}" title="${esc(part.title)}">${esc(part.title)}</button>${partItemsHTML}`;
  }).join('');
  return `${outlinePartsHTML}${b(separateMarking(e) ? 'scroll-marking' : 'view-teacher', 'HƯỚNG DẪN CHẤM VÀ THANG ĐIỂM', 'class="outline-section"')}${separateMarking(e) ? b('scroll-marking', 'A. HƯỚNG DẪN CHUNG', 'class="outline-section" data-target="marking-general"') + b('scroll-marking', 'B. ĐÁP ÁN VÀ THANG ĐIỂM', 'class="outline-section" data-target="marking-table"') : ''}`;
}
export function referenceChat(e, options = {}) {
  const welcome = e.chat.length <= 1;
  const { plan, buttons, contextHeaderHTML } = contextualSuggestionsHTML(e, options);
  return `${welcome ? `<div class="assistant-welcome"><span class="whale-badge">Trợ lý Cá Voi Xanh</span><h2>Thầy cô muốn soạn đề<br>cho lớp nào trước?</h2><p class="ctx-summary">${esc(plan.summary)}</p></div>` : e.chat.filter((m, i) => !(i === 0 && m.role === 'assistant' && /^(Đây là ví dụ Toán|Thầy cô đang mở ví dụ|Đề mới đã áp dụng|Đề mẫu Workshop)/.test(m.text))).map(m => `<div class="assistant-message ${m.role === 'assistant' ? 'role-assistant' : 'user'}">${m.role === 'assistant' ? '<span class="chat-spark">✧</span>' : ''}<div>${esc(m.text).replace(/\n/g, '<br>')}</div></div>`).join('')}<div class="assistant-shortcuts" data-context-mode="${esc(plan.mode)}">${contextHeaderHTML}${buttons}</div>`;
}
export function sourceBadge(d) {
  if (d?.personalLesson) return 'TÀI LIỆU CÁ NHÂN';
  if (d?.catalog || d?.sourceOrigin === 'lesson_catalog') return 'HỌC LIỆU MẪU';
  if (d?.communityToken || d?.sourceOrigin === 'community') return 'CỘNG ĐỒNG';
  if (d?.sourceExamId || d?.sourceOrigin === 'teacher_exam') return 'ĐỀ';
  return 'TỆP';
}
export function sourceChannelKey(d) {
  if (d?.personalLesson) return 'personal';
  if (d?.catalog || d?.sourceOrigin === 'lesson_catalog') return 'sample';
  if (d?.communityToken || d?.sourceOrigin === 'community') return 'community';
  if (d?.sourceExamId || d?.sourceOrigin === 'teacher_exam') return 'exam';
  return 'file';
}
export function sourceChannelStatusLabel(d) {
  return classifySourceOrigin(d, null, '').label;
}
function isSelectableDoc(d) { return Boolean(d && (d.notebookNote || d.textbookId || d.fullBookIndexed || String(d.text || '').trim() || (Array.isArray(d.pages) && d.pages.some(p => String(p?.text || '').trim())))); }
export function getExamSourcePermissionState(e) {
  const docs = Array.isArray(e?.docs) ? e.docs : [];
  const docIds = new Set(docs.filter(isSelectableDoc).map(d => d?.id).filter(Boolean));
  const attachedIds = (Array.isArray(e?.assistantSources) ? e.assistantSources : []).filter(id => docIds.has(id));
  const sourceSendConsent = Boolean(e?.sourceSendConsent);
  const strictTeacherOnly = Boolean(e?.strictTeacherOnly);
  const curriculumMode = e?.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018';
  return {
    examId: String(e?.id || ''),
    attachedIds,
    attachedCount: attachedIds.length,
    sourceSendConsent,
    strictTeacherOnly,
    curriculumMode,
    needsConsentBeforeSend: attachedIds.length > 0 && !sourceSendConsent,
    missingSourceWarning: strictTeacherOnly && attachedIds.length === 0,
  };
}
export function resetReferenceExamTransientState(nextExamId = '') {
  const id = String(nextExamId || '');
  if (mountedRefExamId !== id) {
    sourceModalDraft = null;
    closeCitationPopover(false);
    mountedRefExamId = id;
  }
}
function examSummaryText(ex) { return (ex.questions || []).map((q, i) => `Câu ${i + 1}. ${q.stem || ''}`).join('\n').trim() || (ex.instructions || '').trim() || ex.title || 'Đề cá nhân'; }
export const PEDAGOGICAL_PROMPT_LIBRARY = [
  {
    group: 'Tạo đề & ma trận', items: [
      { title: 'Lập ma trận đề 45 phút (GDPT 2018)', hint: 'Cân đối 4 mức độ NB–TH–VD–VDC, tổng 10 điểm', prompt: 'Hãy lập ma trận đề kiểm tra 45 phút bám sát Chương trình GDPT 2018 cho môn và lớp hiện tại, đủ 4 mức nhận thức và đúng 10 điểm.' },
      { title: 'Tạo 5 câu trắc nghiệm từ nguồn đang gắn', hint: 'Kèm 4 phương án, đáp án đúng & giải thích ngắn', prompt: 'Từ các tài liệu nguồn đang gắn, hãy đề xuất 5 câu trắc nghiệm 4 lựa chọn phân hóa từ Nhận biết đến Vận dụng kèm lời giải ngắn gọn.' },
    ]
  },
  {
    group: 'Biên tập & chuẩn hóa', items: [
      { title: 'Chuẩn hóa văn phong sư phạm câu đang chọn', hint: 'Diễn đạt mạch lạc, giữ nguyên dữ kiện & đáp án', prompt: 'Hãy viết lại câu đang chọn cho rõ ràng, chuẩn xác và phù hợp lứa tuổi học sinh hơn, giữ nguyên đáp án đúng.' },
      { title: 'Chuyển sang trắc nghiệm Đúng–Sai (4 ý)', hint: 'Cấu trúc đề thi mới của Bộ GD&ĐT', prompt: 'Hãy chuyển nội dung câu đang chọn thành dạng trắc nghiệm Đúng–Sai gồm 4 nhận định a, b, c, d phân hóa tăng dần.' },
    ]
  },
  {
    group: 'Kiểm tra & hướng dẫn chấm', items: [
      { title: 'Soát lại đáp án & điểm dễ nhầm lẫn', hint: 'Chỉ ra bẫy thường gặp của học sinh', prompt: 'Hãy giải độc lập câu đang chọn, kiểm tra tính hợp lý của các phương án nhiễu và nêu lỗi sai học sinh dễ mắc phải.' },
      { title: 'Chi tiết hóa biểu điểm tự luận', hint: 'Tách thang điểm theo từng bước 0,25–0,5 điểm', prompt: 'Hãy lập hướng dẫn chấm và phân bổ thang điểm chi tiết từng bước (bước 0,25–0,5 điểm) cho bài đang chọn.' },
    ]
  },
];

export function promptLibraryHTML() {
  return `<div id="prompt-library-drawer" class="prompt-library-drawer" hidden aria-label="Thư viện mẫu lệnh sư phạm"><div class="row space" style="margin-bottom:8px"><b>Thư viện mẫu lệnh sư phạm</b>${b('toggle-prompt-library', '×', 'class="tiny-btn" aria-label="Đóng thư viện mẫu lệnh"')}</div>${PEDAGOGICAL_PROMPT_LIBRARY.map(g => `<div class="prompt-library-group"><h4>${esc(g.group)}</h4>${g.items.map(it => b('pick-prompt-template', `<b>${esc(it.title)}</b><small>${esc(it.hint)}</small>`, `class="prompt-library-item" data-prompt="${esc(it.prompt)}"`)).join('')}</div>`).join('')}</div>`;
}

export function computeAttachmentState(isSaved, isDraft) {
  if (isSaved && isDraft) return { status: 'attached', label: 'Đang gắn', className: 'source-attached-tag' };
  if (!isSaved && isDraft) return { status: 'pending', label: 'Sắp gắn (chưa lưu)', className: 'source-pending-tag' };
  if (isSaved && !isDraft) return { status: 'removing', label: 'Sẽ gỡ khi lưu', className: 'source-detach-tag' };
  return { status: 'none', label: '', className: '' };
}

function sourcePermissionBarHTML(e){const perm=getExamSourcePermissionState(e);const shieldAlertIcon='<svg class="source-perm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.5 8.5 8 9.8 4.5-1.3 8-4.8 8-9.8V7l-8-4Z"/><path d="M12 8v4.5"/><circle cx="12" cy="15.8" r=".95" fill="currentColor" stroke="none"/></svg>';const shieldCheckIcon='<svg class="source-perm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.5 8.5 8 9.8 4.5-1.3 8-4.8 8-9.8V7l-8-4Z"/><path d="m8.8 12.2 2.2 2.2 4.4-4.5"/></svg>';return perm.attachedCount>0?(perm.sourceSendConsent?`<details class="source-permission-bar is-granted" data-source-permission-bar data-exam-id="${esc(perm.examId)}" data-consent="1"><summary>${shieldCheckIcon}<span>Đã cho phép gửi nguồn</span><span class="source-perm-chevron" aria-hidden="true"></span></summary><div class="source-perm-expanded"><span>Đang dùng ${perm.attachedCount} nguồn · riêng đề này</span>${b('revoke-source-consent','Thu hồi',`class="tiny-btn source-consent-revoke" data-exam-id="${esc(perm.examId)}"`)}</div></details>`:`<div class="source-permission-bar is-pending" data-source-permission-bar data-exam-id="${esc(perm.examId)}" data-consent="0" role="status">${shieldAlertIcon}<span class="source-perm-copy"><strong>Chưa cấp quyền gửi nguồn</strong><small>${perm.attachedCount} nguồn đã chọn chưa gửi tới AI</small></span><div class="source-perm-actions">${b('ask-source-consent','Cho phép gửi',`class="tiny-btn source-consent-btn" data-exam-id="${esc(perm.examId)}"`)}</div></div>`):perm.missingSourceWarning?`<div class="source-permission-bar is-missing" data-missing-source-guide data-exam-id="${esc(perm.examId)}" role="status">${shieldAlertIcon}<span class="source-perm-copy"><strong>Đang bật Khóa nguồn nhưng chưa có tài liệu</strong><small>Chọn nguồn hoặc tắt khóa để tiếp tục</small></span><div class="source-perm-actions">${b('lesson-sources','Chọn bài SGK','class="tiny-btn"')}${b('import-doc','Tải tệp','class="tiny-btn"')}${b('continue-without-source-lock','Tiếp tục không khóa nguồn',`class="tiny-btn" data-exam-id="${esc(perm.examId)}"`)}</div></div>`:`<div class="source-permission-bar is-empty" data-missing-source-hint data-exam-id="${esc(perm.examId)}"><span class="source-perm-dot" aria-hidden="true"></span><span>Chưa gắn nguồn — soạn tự do hoặc chọn SGK, tải tệp</span></div>`;}
export function referenceCompose(e,scope){const ico=k=>c?.icon?.(k)||'';const attached=(e.assistantSources||[]).map(id=>e.docs.find(d=>d.id===id)).filter(isSelectableDoc);const currentPreset=CHAT_TIME_PRESETS.some(([id])=>id===e?.aiTimePreset)?e.aiTimePreset:'standard';const permBarHTML=sourcePermissionBarHTML(e);return `${promptLibraryHTML()}${permBarHTML}<div class="compose-box"><div class="compose-sources-summary" data-has-sources="${attached.length?'1':'0'}">${attached.length} nguồn đã chọn</div>${scope?`<div class="selection-chip" title="${esc(scope.text)}">${b('scope-details',`↳ Câu ${e.questions.findIndex(q=>q.id===scope.id)+1} · ${esc(scope.text.slice(0,64))}`)}</div>`:''}<textarea id="chat-input" aria-label="Nhắn với trợ lý" placeholder="Nhập yêu cầu tạo, sửa đề hoặc kéo thả tệp nguồn vào đây…" rows="2"></textarea><div class="compose-bottom">${b('lesson-sources','+','class="compose-lesson-picker" aria-label="Chọn chương, bài SGK" title="Chọn chương, bài SGK"')}${b('toggle-prompt-library',`${ico('book')}<span>Mẫu lệnh</span>`,'class="prompt-library-trigger" aria-label="Mẫu lệnh" title="Mở Thư viện mẫu lệnh sư phạm" aria-expanded="false" aria-controls="prompt-library-drawer"')}<select id="chat-time-preset" name="chat-time-preset" class="chat-time-select" aria-label="Thời gian chạy AI" title="${esc(({fast:'Thời gian: Nhanh (2 phút)',standard:'Thời gian: Chuẩn (5 phút)',deep:'Thời gian: Kỹ (20 phút)',extended:'Thời gian: Sâu (60 phút)'}[currentPreset])||'Thời gian: Chuẩn (5 phút)')}">${CHAT_TIME_PRESETS.map(([id,label])=>`<option value="${id}"${currentPreset===id?' selected':''}>${label}</option>`).join('')}</select><button id="chat-send" class="primary" type="submit" aria-label="Gửi yêu cầu">${ico('send')}</button></div></div><div class="chat-foot">Trợ lý AI có thể mắc sai sót · Hãy kiểm tra lại nội dung</div>`;}
export function syncComposeSourceSummary(exam, root = typeof document !== 'undefined' ? document : null) {
  if (!exam || !root || typeof document === 'undefined') return;
  const ids = new Set(exam.assistantSources || []);
  const count = (exam.docs || []).filter(doc => ids.has(doc.id) && isSelectableDoc(doc)).length;
  root.querySelectorAll('.compose-sources-summary').forEach(node => {
    node.textContent = `${count} nguồn đã chọn`; node.dataset.hasSources = count ? '1' : '0';
  });
  const signature = JSON.stringify([exam.id, [...ids], count, exam.sourceSendConsent, exam.strictTeacherOnly]);
  root.querySelectorAll('.chat-compose').forEach(compose => {
    if (compose.dataset.sourceSummarySignature === signature) return;
    const holder = document.createElement('div');
    holder.innerHTML = sourcePermissionBarHTML(exam);
    const selector = '[data-source-permission-bar],[data-missing-source-guide],[data-missing-source-hint]';
    const oldBar = compose.querySelector(selector), nextBar = holder.querySelector(selector);
    if (oldBar && nextBar) oldBar.replaceWith(nextBar);
    else if (nextBar) compose.querySelector('.compose-box')?.before(nextBar);
    else oldBar?.remove();
    compose.dataset.sourceSummarySignature = signature;
  });
}

export function mountReference(context) {
  c = context; resetReferenceExamTransientState(c.exam()?.id); const sideTop = $('.sidebar-top'); if (sideTop && !sideTop.querySelector('.sidebar-title')) { sideTop.innerHTML = `<div class="sidebar-title">Tài liệu ${b('collapse-outline', '◧', 'title="Thu gọn mục lục" aria-label="Thu gọn mục lục"')}</div>`; } $('.chat-compose').innerHTML = referenceCompose(c.exam(), c.currentScope()); const headTitle = $('.assistant-head .assistant-title'); if (headTitle && !headTitle.querySelector('.assistant-memory-btn')) { headTitle.innerHTML = `<span>Trợ lý AI soạn đề</span>${b('memory', '· Trí nhớ', 'class="assistant-memory-btn" title="Cách ra đề của thầy cô (Trí nhớ trợ lý)" aria-label="Mở Trí nhớ trợ lý"')}`; } const headRow = $('.assistant-head .row'); if (headRow && !headRow.querySelector('[data-action="reset-chat"]')) { headRow.innerHTML = b('reset-chat', '↶', 'title="Xóa lịch sử trò chuyện" aria-label="Xóa lịch sử trò chuyện"') + b('connections', c.icon('settings'), 'title="Kết nối AI" aria-label="Xem kết nối"') + b('toggle-ai', '×', 'title="Đóng trợ lý" aria-label="Đóng trợ lý"'); }
  bindAssistantDropZone(); mountNotebookPanel(c);
  if (!$('.reference-toolbar-extra')) { const more = document.createElement('div'); more.className = 'reference-toolbar-extra'; more.innerHTML = `<select id="paragraph-style" aria-label="Kiểu văn bản"><option value="normal">Văn bản</option><option value="h1">Tiêu đề 1</option><option value="h2">Tiêu đề 2</option><option value="h3">Tiêu đề 3</option><option value="h4">Tiêu đề 4</option><option value="h5">Tiêu đề 5</option><option value="h6">Tiêu đề 6</option></select>`; $('.toolbar-divider')?.after(more); } const size = $('#doc-fontsize');
  if (size && !size.closest('.font-size-control')) {
    const group = document.createElement('div'); group.className = 'font-size-control';
    size.before(group);
    for (const [action, label, text] of [['font-smaller', 'Giảm cỡ chữ', '−'], ['font-larger', 'Tăng cỡ chữ', '+']]) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.action = action;
      button.setAttribute('aria-label', label); button.title = label; button.textContent = text;
      if (action === 'font-smaller') group.append(button, size); else group.append(button);
    }
  }

  if (!$('.color-tools')) { const formats = document.createElement('span'); formats.className = 'color-tools'; formats.innerHTML = `<label title="Màu chữ" style="--selected-color:#111111">A<input type="color" id="text-color" value="#111111" aria-label="Màu chữ"></label><label title="Màu đánh dấu" style="--selected-color:#ffe500">▰<input type="color" id="highlight-color" value="#ffe500" aria-label="Màu đánh dấu"></label>`; $('.formula-tool')?.before(formats); }
  const section = $('.paper-section'), instructions = $('.paper .instructions'); if (section && instructions && section.compareDocumentPosition(instructions) & Node.DOCUMENT_POSITION_PRECEDING) instructions.before(section); $('.paper').classList.toggle('empty-paper', !c.exam().questions.length); const secFirst = $('.paper-section'); if (secFirst && !secFirst.dataset.sectionPart && secFirst.firstChild) secFirst.firstChild.textContent = c.isTeacher() ? 'HƯỚNG DẪN CHẤM VÀ THANG ĐIỂM' : c.exam().questions.every(q => normalizeRefQuestionType(q.type) === 'essay') ? 'PHẦN I. CÂU HỎI TỰ LUẬN' : 'PHẦN I. CÂU TRẮC NGHIỆM NHIỀU LỰA CHỌN';
  $('.paper-scroll').addEventListener('scroll', () => { if (!document.querySelector('.inline-math-panel,.document-menu,.studio-question-menu')) closeFloating(); }, { passive: true }); if (!initialized) { initialized = true; document.addEventListener('pointerdown', ev => { if (!ev.target.closest('.floating-panel,.app-select-menu,[data-action="menu"],[data-action="effort-menu"],.formula-block')) closeFloating(); }); document.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeFloating({ restoreFocus: true }); }); document.addEventListener('selectionchange', selectionAsk); document.addEventListener('input', ev => { if (ev.target.id === 'inline-math-input') preview(); }); document.addEventListener('change', ev => { if (ev.target.id === 'formula-display') preview(); if (ev.target.id === 'toggle-strict-teacher-only') { const cur = c?.exam?.(); if (cur) { cur.strictTeacherOnly = Boolean(ev.target.checked); const compose = $('.chat-compose'); if (compose) { const prevVal = $('#chat-input')?.value || ''; compose.innerHTML = referenceCompose(cur, c.currentScope()); if ($('#chat-input')) $('#chat-input').value = prevVal; } } } if (ev.target.id === 'effort-range') { const value = Number(ev.target.value); c.change('Đổi mức trình bày của trợ lý', e => e.aiEffort = value, { renderPage: false }); const cur = $('#effort-current'), toggle = $('.effort-toggle'); if (cur) cur.textContent = effortNames[value]; if (toggle) toggle.textContent = 'Mức: ' + effortNames[value] + '⌄'; } }); }
}
let floatingReturnFocus = null, floatingAnchor = null;
export function closeFloating(options = {}) { cleanupComposer(); if (floatingAnchor?.isConnected) floatingAnchor.setAttribute?.('aria-expanded', 'false'); floatingAnchor = null; const returnTarget = floatingReturnFocus; floatingReturnFocus = null; const panels = [...document.querySelectorAll('.floating-panel')]; const activeEl = document.activeElement; const shouldRestore = Boolean(options?.restoreFocus && panels.length && returnTarget?.isConnected && typeof returnTarget.focus === 'function' && (activeEl === document.body || activeEl === returnTarget || Boolean(activeEl?.closest?.('.floating-panel')) || panels.some(p => p.classList.contains('document-menu') || p.classList.contains('inline-math-panel') || p.classList.contains('studio-question-menu')))); panels.forEach(n => n.remove()); if (shouldRestore) returnTarget.focus({ preventScroll: true }); }
export function showDropdown(anchor, html, cls = '') { const visibleAnchor = anchor.getClientRects().length ? anchor : anchor.closest('.editor-toolbar')?.querySelector('[data-priority-more="toolbar"]') || anchor; const anchorRect = visibleAnchor.getBoundingClientRect(); closeFloating(); floatingReturnFocus = visibleAnchor; floatingAnchor = visibleAnchor; visibleAnchor.setAttribute?.('aria-expanded', 'true'); const panel = document.createElement('div'); panel.className = 'floating-panel ' + cls; if (cls === 'document-menu' && anchor.dataset.menu) panel.dataset.menuSource = anchor.dataset.menu; panel.innerHTML = html; document.body.append(panel); if (!panel.classList.contains('composer-shell')) { const r = anchorRect; panel.style.left = Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 8)) + 'px'; let top = r.bottom + 6, placement = 'bottom'; if (top + panel.offsetHeight > innerHeight - 8 && r.top - panel.offsetHeight - 6 >= 8) { top = r.top - panel.offsetHeight - 6; placement = 'top'; } else { top = Math.max(8, Math.min(top, innerHeight - panel.offsetHeight - 8)); } panel.style.top = top + 'px'; panel.dataset.placement = placement; } return panel; }
function selectionAsk() { setTimeout(() => { const sel = getSelection(), n = sel?.anchorNode?.parentElement?.closest('.stem-editor,.rich-field-editor'); $('.selection-ask')?.remove(); if (!n || sel.isCollapsed || !sel.toString().trim()) return; const scope = captureDOMSelection(); if (!scope) return; const r = sel.getRangeAt(0).getBoundingClientRect(); const ask = document.createElement('button'); ask.className = 'selection-ask'; ask.dataset.action = 'ask-selection'; ask.textContent = '✧ Hỏi AI'; ask.style.left = Math.max(8, Math.min(r.left, innerWidth - 140)) + 'px'; ask.style.top = Math.max(8, Math.min(r.top - 39, innerHeight - 55)) + 'px'; ask.addEventListener('mousedown', e => e.preventDefault()); document.body.append(ask); }, 0); }
function mathEditor(node, chemistry = false) { const preferredKey = node.dataset.editorKey || currentEditorKey() || node.dataset.id || c.getSelected(); const savedCursor = captureEditorCursor(preferredKey); flushEditor(); const q = c.qget(node.dataset.id || c.getSelected()); const f = q?.formulas?.find(x => x.id === node.dataset.formula); formula = { qid: q?.id, id: f?.id, version: q?.v, examRevision: c.exam().revision, examId: c.exam().id, chemistry, inlinePos: node.dataset.pos, editorKey: node.dataset.editorKey || savedCursor?.key || currentEditorKey(), cursor: savedCursor }; const latex = canonicalMathLatex(f?.latex || node.dataset.latex || ''), editing = !!f || node.dataset.pos !== undefined; const panel = showDropdown(node, composerHTML({ latex, subject: chemistry ? 'Hoá học' : node.dataset.subject || c.exam().subject, editing, display: f ? f.display !== false : node.dataset.display !== 'false', canDelete: editing, aiButton: node.dataset.pos !== undefined ? b('ask-formula-ai', 'Hỏi AI', `data-id="${esc(q.id)}" data-editor-key="${esc(formula.editorKey || q.id)}" data-pos="${esc(formula.inlinePos)}" data-latex="${esc(latex)}"`) : '' }), 'inline-math-panel composer-shell'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', editing ? 'Sửa nội dung theo môn' : 'Chèn nội dung theo môn'); if (node.dataset.action !== 'subject-library') panel.classList.add('compact-formula'); mountComposer(panel, { subject: chemistry ? 'Hoá học' : node.dataset.subject || c.exam().subject, latex, editing, onText: content => { const target = validFormula(), targetKey = formula?.editorKey, targetCursor = formula?.cursor; closeFloating(); if (target) insertRichContent(target.id, content, targetKey, targetCursor); else createContentQuestion(content); } }); }

function preview() { if (document.querySelector('.composer-shell')) { refreshComposerPreview(); return; } const area = $('#inline-math-input'); if (!area) return; try { $('#inline-math-preview').innerHTML = katex.renderToString(area.value, { throwOnError: true, trust: false, displayMode: $('#formula-display').value === 'block' }); area.setCustomValidity(''); } catch (e) { $('#inline-math-preview').textContent = 'Kiểm tra cú pháp: ' + translateKatexError(e.message); area.setCustomValidity('Công thức chưa hợp lệ.'); } const panel = area.closest('.floating-panel'); if (panel) { const r = panel.getBoundingClientRect(); if (r.bottom > innerHeight - 8) panel.style.top = Math.max(8, innerHeight - panel.offsetHeight - 8) + 'px'; } }
function createContentQuestion(content) { const doc = { type: 'doc', content }, id = uid(); c.change('Chèn nội dung vào câu đầu tiên', e => { e.questions.push({ id, v: 1, type: 'essay', stem: documentPlain(doc), richDoc: doc, options: [], answer: null, answerKnown: false, truthValues: [], points: 1, explanation: '', rubric: [], topic: e.matrix[0]?.topic || 'Chủ đề mới', level: 0, source: null, check: null }); }); c.setSelected(id); }
function validFormula() { if (formula && !formula.qid) { if (c.exam().id !== formula.examId || c.exam().revision !== formula.examRevision) throw Error('Đề đã thay đổi. Mở lại thư viện để chọn vị trí chèn.'); return null; } const q = c.qget(formula?.qid); if (!q || c.exam().id !== formula.examId || q.v !== formula.version) throw Error('Câu đã đổi. Mở lại công thức để chỉnh sửa.'); return q; }
export function captureAssistantSourceDraft(form, examId) {
  if (!form || !examId) return null;
  const groups = [...form.querySelectorAll('[data-source-group]')];
  const pages = Object.fromEntries(groups.map(group => [group.dataset.sourceGroup, [...group.querySelectorAll('[name=page]:checked')].map(input => Number(input.value))]));
  const sources = groups.filter(group => group.querySelector('[name=source]')?.checked).map(group => group.dataset.sourceGroup);
  const personalExams = [...form.querySelectorAll('[name=personalExam]:checked')].map(input => input.value);
  const strictTeacherOnly = Boolean(form.querySelector('[name=strictTeacherOnly]')?.checked);
  const curriculumMode = form.querySelector('[name=curriculumCustomSource]')?.checked ? 'custom_source' : 'gdpt2018';
  const sourceSendConsent = Boolean(form.querySelector('[name=sourceSendConsent]')?.checked);
  sourceModalDraft = { examId, sources, pages, personalExams, strictTeacherOnly, curriculumMode, sourceSendConsent };
  return sourceModalDraft;
}
export function mergeAssistantSourceDraft(examId, addIds = [], pageMap = {}, removeIds = []) {
  if (!sourceModalDraft || sourceModalDraft.examId !== examId) return;
  const srcSet = new Set(sourceModalDraft.sources || []);
  for (const id of removeIds || []) srcSet.delete(id);
  for (const id of addIds || []) srcSet.add(id);
  sourceModalDraft.sources = [...srcSet];
  sourceModalDraft.pages = sourceModalDraft.pages || {};
  for (const id of removeIds || []) delete sourceModalDraft.pages[id];
  for (const [id, nums] of Object.entries(pageMap || {})) {
    if (Array.isArray(nums) && nums.length) sourceModalDraft.pages[id] = [...nums];
  }
}
export function handleReferenceSubmit(f) {
  if (f.id === 'inline-math-form') { if (submitComposerText()) return true; const q = validFormula(), latex = canonicalMathLatex($('#inline-math-input').value), display = $('#formula-display').value === 'block'; katex.renderToString(latex, { throwOnError: true, trust: false }); const savedFormula = formula; if (!q) { closeFloating(); createContentQuestion([{ type: 'paragraph', content: [{ type: 'mathInline', attrs: { id: uid(), latex, display } }] }]); return true; } if (savedFormula.inlinePos !== undefined) { closeFloating(); updateInlineMath(q.id, savedFormula.inlinePos, { latex, display }, false, savedFormula.editorKey); return true; } if (!savedFormula.id) { closeFloating(); if (insertInlineMath(q.id, latex, display, savedFormula.editorKey, savedFormula.cursor)) return true; } else closeFloating(); c.change('Sửa công thức trên trang', () => { q.formulas ??= []; const old = q.formulas.find(x => x.id === savedFormula.id); if (old) Object.assign(old, { latex, display }); else q.formulas.push({ id: uid(), latex, display }); touch(q); check(c.exam(), q); }); return true; } if (f.id === 'assistant-source-form') {
    const groups = [...f.querySelectorAll('[data-source-group]')];
    const pages = Object.fromEntries(groups.filter(group => group.querySelector('[name=source]').checked)
      .map(group => [group.dataset.sourceGroup, [...group.querySelectorAll('[name=page]:checked')].map(input => Number(input.value))])
      .filter(([, numbers]) => numbers.length));
    const pickedExams = [...f.querySelectorAll('[name=personalExam]:checked')].map(input => input.value);
    const strictTeacherOnly = Boolean(f.querySelector('[name=strictTeacherOnly]')?.checked);
    const curriculumMode = f.querySelector('[name=curriculumCustomSource]')?.checked ? 'custom_source' : 'gdpt2018';
    const sourceSendConsent = Boolean(f.querySelector('[name=sourceSendConsent]')?.checked);
    const allExams = c.getState?.().exams || [];
    sourceModalDraft = null;
    c.change('Chọn nguồn cho trợ lý', e => {
      const attached = new Set(Object.keys(pages)), nextPages = { ...pages };
      for (const exId of pickedExams) {
        const target = allExams.find(x => x.id === exId);
        if (!target) continue;
        const text = examSummaryText(target), docId = 'exam-src-' + target.id;
        const rec = { id: docId, sourceExamId: target.id, name: target.title || 'Đề cá nhân', kind: 'text', version: target.revision || 1, text, pages: [{ number: 1, text }], sample: false };
        const old = e.docs.find(d => d.id === docId);
        if (old) Object.assign(old, rec); else e.docs.push(rec);
        attached.add(docId); nextPages[docId] = [1];
      }
      e.assistantSources = [...attached]; e.assistantSourcePages = nextPages; e.strictTeacherOnly = strictTeacherOnly; e.curriculumMode = curriculumMode; e.sourceSendConsent = attached.size > 0 && sourceSendConsent;
    }, { renderPage: pickedExams.length ? true : 'none', sourceSelectionOnly: !pickedExams.length }); $('#dialog').close(); if (!pickedExams.length) { syncComposeSourceSummary(c.exam()); refreshNotebookSelection(); const st = $('#toggle-strict-teacher-only'); if (st) st.checked = Boolean(c.exam().strictTeacherOnly); const cs = $('#toggle-custom-source'); if (cs) cs.checked = c.exam().curriculumMode === 'custom_source'; document.dispatchEvent(new CustomEvent('studio-refreshed')); } if (pickedExams.length || Object.keys(pages).length) c.setAssistantOpen?.(true); return true;
  } return false;
}
export async function handleReferenceAction(action, node) {
  if (handleComposerAction(action, node)) return true; switch (action) {
    case 'quick-formula': { const qid = node.dataset.id || c.getSelected(); if (qid) c.setSelected(qid); const saved = captureEditorCursor(qid); const activeKey = saved?.key || currentEditorKey(); if (qid && (!activeKey || activeKey !== qid && !activeKey.startsWith(qid + ':'))) node.dataset.editorKey = qid; else if (activeKey) node.dataset.editorKey = activeKey; mathEditor(node, false); return true; }
    case 'subject-library': case 'formula': case 'formula-edit': case 'chemistry': case 'math-inline-edit': mathEditor(node, action === 'chemistry'); return true;
    case 'math-symbol': { const a = $('#inline-math-input'), start = a.selectionStart, end = a.selectionEnd; a.setRangeText(node.dataset.latex, start, end, 'end'); a.focus(); preview(); return true; }
    case 'math-tab': { const chemistry = node.dataset.mode === 'chemistry'; formula.chemistry = chemistry; document.querySelectorAll('.math-editor-tabs button').forEach(n => n.classList.toggle('active', n === node)); $('#inline-math-input').placeholder = chemistry ? 'Ví dụ: H_{2}O, CO_{2}' : 'Nhập công thức LaTeX'; return true; }
    case 'inline-math-delete': { const q = validFormula(); if (formula.inlinePos !== undefined) { updateInlineMath(q.id, formula.inlinePos, {}, true, formula.editorKey); closeFloating(); return true; } closeFloating(); c.change('Xóa công thức', () => { q.formulas = q.formulas.filter(x => x.id !== formula.id); touch(q); check(c.exam(), q); }); return true; }
    case 'floating-close': closeFloating(); return true;
    case 'font-smaller': case 'font-larger': { const n = $('#doc-fontsize'); n.value = Math.min(22, Math.max(10, Number(n.value) + (action === 'font-larger' ? 1 : -1))); n.dispatchEvent(new Event('change', { bubbles: true })); return true; }
    case 'scroll-heading': {
      const partIdx = node?.dataset?.sectionPart;
      const targetPart = partIdx != null && partIdx !== ''
        ? document.querySelector(`.paper-section[data-section-part="${CSS.escape(partIdx)}"]`)
        : null;
      if (targetPart) targetPart.scrollIntoView({ block: 'start', behavior: 'smooth' });
      else $('.paper-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    case 'ask-selection': { const scope = c.currentScope(); if (!scope) return true; $('.selection-ask')?.remove(); $('.workspace').classList.remove('chat-hidden'); $('aside.assistant').classList.add('open'); $('.chat-compose').innerHTML = referenceCompose(c.exam(), scope); $('#chat-input').focus(); return true; }
    case 'scope-details': { const q = c.qget(c.getSelected()); if (q) c.modal('Nội dung đang chọn', `<p>${esc(c.currentScope()?.text)}</p><div class="buttons">${b('question-meta', 'Thuộc tính câu', `data-id="${esc(q.id)}"`)}${b('review', 'Xem rà soát và căn cứ', `data-id="${esc(q.id)}"`)}${b('ai-check', 'Giải lại bằng AI')}</div>`); return true; }
    case 'chat-suggestion': $('#chat-input').value = node.dataset.prompt; $('#chat-input').focus(); return true;
    case 'reset-chat': c.modal('Xóa lịch sử trò chuyện?', `<p>Đề thi và các tài liệu vẫn được lưu. Có thể hoàn tác từ menu Chỉnh sửa.</p><div class="modal-foot">${b('close', 'Hủy')}${b('confirm-reset-chat', 'Xóa hội thoại', 'class="danger"')}</div>`); return true;
    case 'confirm-reset-chat': c.change('Xóa lịch sử trợ lý', e => e.chat = []); $('#dialog').close(); return true;
    case 'effort-menu': showDropdown(node, `<div class="effort-heading">Mức trình bày <b id="effort-current">${effortNames[c.exam().aiEffort ?? 1]}</b></div><p>Điều chỉnh độ chi tiết của hướng dẫn gửi cho AI.</p><input id="effort-range" type="range" min="0" max="2" step="1" value="${c.exam().aiEffort ?? 1}" aria-label="Mức trình bày của AI"><div class="effort-labels"><span>Ngắn gọn</span><span>Kỹ hơn</span></div>`, 'effort-panel'); return true;
    case 'detach-source': {
      const id = node.dataset.doc;
      const detachBtns = typeof document !== 'undefined' ? [...document.querySelectorAll('.assistant-sources .source-detach')] : [];
      const idx = Math.max(0, detachBtns.indexOf(node));
      c.change('Gỡ nguồn khỏi trợ lý', e => { e.assistantSources = (e.assistantSources || []).filter(x => x !== id); if (e.assistantSourcePages) delete e.assistantSourcePages[id]; if (!e.assistantSources.length) e.sourceSendConsent = false; }, { renderPage: 'none', sourceSelectionOnly: true }); syncComposeSourceSummary(c.exam()); refreshNotebookSelection(); document.dispatchEvent(new CustomEvent('studio-refreshed'));
      pickDetachFocusTarget(idx)?.focus?.();
      return true;
    }
    case 'notebook-choose-source': { openNotebookSourceTab(c); return true; }
    case 'ask-source-consent': {
      const e = c.exam();
      if (node.dataset.examId && node.dataset.examId !== e.id) return true;
      const attached = (e.assistantSources || []).map(id => e.docs.find(d => d.id === id)).filter(Boolean);
      if (!attached.length) {
        c.modal('Chưa có nguồn tài liệu để gửi', `<p class="hint">Đề <b>${esc(e.title || 'hiện tại')}</b> chưa gắn tài liệu nguồn nào. Thầy cô có thể chọn bài SGK, tải tệp lên hoặc tiếp tục soạn không khóa nguồn.</p><div class="modal-foot">${b('lesson-sources', 'Chọn bài SGK')}${b('import-doc', 'Tải tệp từ máy')}${b('continue-without-source-lock', 'Tiếp tục không khóa nguồn', 'class="primary"')}</div>`);
        return true;
      }
      c.modal('Xác nhận quyền gửi nguồn cho đề này', `<div class="alert" role="status" data-source-consent-dialog data-exam-id="${esc(e.id)}">Quyền này chỉ áp dụng riêng cho đề <b>${esc(e.title || 'hiện tại')}</b> và <b>không tự mang sang đề khác</b>.</div><ul class="source-consent-list">${attached.map(d => `<li><span class="pill source-channel-badge" data-channel="${sourceChannelKey(d)}">${esc(sourceChannelStatusLabel(d))}</span> <b>${esc(d.name)}</b></li>`).join('')}</ul><p class="hint">Nếu chưa muốn gửi tài liệu đi, thầy cô có thể giữ nguồn để đối chiếu tại máy.</p><div class="modal-foot">${b('close', 'Giữ chỉ đối chiếu tại máy')}${b('confirm-source-consent', 'Cho phép gửi nguồn cho đề này', `class="primary" data-exam-id="${esc(e.id)}"`)}</div>`);
      return true;
    }
    case 'confirm-source-consent':
    case 'grant-source-consent': {
      const e = c.exam();
      if (node.dataset.examId && node.dataset.examId !== e.id) return true;
      c.change('Cấp quyền gửi nguồn cho đề hiện tại', cur => { cur.sourceSendConsent = true; }, { renderPage: 'none', sourceSelectionOnly: true }); syncComposeSourceSummary(c.exam()); refreshNotebookSelection();
      $('#dialog')?.close?.();
      c.toast?.('Đã cấp quyền gửi nguồn riêng cho đề này.');
      return true;
    }
    case 'revoke-source-consent': {
      const e = c.exam();
      if (node.dataset.examId && node.dataset.examId !== e.id) return true;
      c.change('Thu hồi quyền gửi nguồn của đề hiện tại', cur => { cur.sourceSendConsent = false; }, { renderPage: 'none', sourceSelectionOnly: true }); syncComposeSourceSummary(c.exam()); refreshNotebookSelection();
      c.toast?.('Đã thu hồi quyền gửi nguồn của đề này.');
      return true;
    }
    case 'continue-without-source-lock': {
      const e = c.exam();
      if (node.dataset.examId && node.dataset.examId !== e.id) return true;
      c.change('Tiếp tục soạn không khóa nguồn', cur => { cur.strictTeacherOnly = false; }, { renderPage: 'none', sourceSelectionOnly: true }); syncComposeSourceSummary(c.exam()); refreshNotebookSelection(); const st = $('#toggle-strict-teacher-only'); if (st) st.checked = false;
      $('#dialog')?.close?.();
      $('#chat-input')?.focus?.();
      c.toast?.('Đã tắt khóa nguồn — thầy cô có thể tiếp tục soạn đề ngay.');
      return true;
    }
    case 'toggle-prompt-library': {
      const drawer = $('#prompt-library-drawer'), trig = document.querySelector('.prompt-library-trigger[data-action="toggle-prompt-library"]');
      if (drawer) { const open = drawer.hidden; drawer.hidden = !open; trig?.setAttribute('aria-expanded', String(open)); }
      return true;
    }
    case 'pick-prompt-template': {
      const prompt = node.dataset.prompt || '', input = $('#chat-input'), drawer = $('#prompt-library-drawer');
      if (input) { input.value = prompt; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); }
      if (drawer) drawer.hidden = true;
      document.querySelector('.prompt-library-trigger[data-action="toggle-prompt-library"]')?.setAttribute('aria-expanded', 'false');
      return true;
    }
    case 'lesson-sources': captureAssistantSourceDraft($('#assistant-source-form'), c.exam()?.id); await (await import('./lesson-picker.js')).openLessonPicker(c); return true;
    case 'assistant-sources': {
      const e = c.exam(), allExams = (c.getState?.().exams || []).filter(x => x.id !== e.id);
      const draft = sourceModalDraft && sourceModalDraft.examId === e.id ? sourceModalDraft : null;
      if (!draft) sourceModalDraft = null;
      const savedSet = new Set(e.assistantSources || []);
      const draftSet = new Set(draft ? draft.sources : (e.assistantSources || []));
      const savedPersonalSet = new Set(allExams.filter(ex => savedSet.has('exam-src-' + ex.id)).map(ex => ex.id));
      const draftPersonalSet = new Set(draft ? draft.personalExams : [...savedPersonalSet]);
      const strictTeacherOnly = draft ? draft.strictTeacherOnly : Boolean(e.strictTeacherOnly);
      const curriculumMode = draft ? draft.curriculumMode : (e.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018');
      const sourceSendConsent = draft ? Boolean(draft.sourceSendConsent) : Boolean(e.sourceSendConsent);
      const renderStateTag = (isSaved, isDraft) => {
        const st = computeAttachmentState(isSaved, isDraft);
        return st.label ? ` · <b class="${st.className}">${st.label}</b>` : '';
      };
      const groups = e.docs.map(d => {
        const pages = documentPages(d).filter(p => p.text?.trim());
        const selected = new Set(draft && Array.isArray(draft.pages?.[d.id]) ? draft.pages[d.id] : selectedDocumentPages(e, d).map(p => p.number));
        const warn = (d.warnings || []).map(w => `<p class="alert">${esc(w.message)}</p>`).join('');
        const isSaved = savedSet.has(d.id), isDraft = draftSet.has(d.id);
        return `<div class="small-card source-group-card ${isDraft ? 'is-attached' : ''}" data-source-group="${esc(d.id)}" data-saved-attached="${isSaved ? '1' : '0'}"><div class="source-group-head"><label class="source-group-label"><input type="checkbox" name="source" value="${esc(d.id)}" ${isDraft ? 'checked' : ''} ${pages.length ? '' : 'disabled'}> <span class="pill source-channel-badge" data-channel="${sourceChannelKey(d)}">${sourceBadge(d)}</span> <span class="source-group-title">${esc(d.name)}</span></label><span class="source-group-meta">${esc(sourceChannelStatusLabel(d))} · ${pages.length} ${d.catalog ? 'bài' : 'trang'}<span data-attach-state>${renderStateTag(isSaved, isDraft)}</span></span></div>${warn}<details><summary>Xem và chọn từng trang</summary>${pages.map(p => `<label class="source-choice"><input type="checkbox" name="page" value="${esc(p.number)}" ${selected.has(p.number) ? 'checked' : ''}><span><b>${esc(sourcePageLabel(d, p.number))}${p.title ? ' · ' + esc(p.title) : ''}</b><small>${esc(p.text.trim().slice(0, 150))}</small></span></label>`).join('') || '<p>Đọc hoặc đối chiếu tài liệu trước khi chọn trang.</p>'}</details></div>`;
      });
      const personalCards = allExams.map(ex => {
        const text = examSummaryText(ex), isSaved = savedPersonalSet.has(ex.id), isDraft = draftPersonalSet.has(ex.id);
        return `<div class="small-card source-group-card ${isDraft ? 'is-attached' : ''}" data-personal-group="${esc(ex.id)}" data-saved-attached="${isSaved ? '1' : '0'}"><div class="source-group-head"><label class="source-group-label"><input type="checkbox" name="personalExam" value="${esc(ex.id)}" ${isDraft ? 'checked' : ''}> <span class="pill source-channel-badge" data-channel="exam">ĐỀ</span> <span class="source-group-title">${esc(ex.title)}</span></label><span class="source-group-meta">Nguồn giáo viên · ${ex.questions.length} câu · v${ex.revision || 1}<span data-attach-state>${renderStateTag(isSaved, isDraft)}</span></span></div><details><summary>Xem nhanh nội dung (${text.length} ký tự)</summary><pre class="source-preview">${esc(text.slice(0, 600))}</pre></details></div>`;
      });
      const savedTotalCount = savedSet.size;
      const pendingNewCount = [...draftSet].filter(id => !savedSet.has(id)).length + [...draftPersonalSet].filter(id => !savedSet.has('exam-src-' + id)).length;
      const missingInModal = strictTeacherOnly && !draftSet.size && !draftPersonalSet.size;
      c.modal('Nguồn cho trợ lý (4 kênh)', `<form id="assistant-source-form" data-exam-id="${esc(e.id)}"><div class="source-summary-banner"><span id="source-summary-counts">Đang gắn: <b>${savedTotalCount}</b>${pendingNewCount ? ` · Sắp gắn mới: <b>${pendingNewCount}</b>` : ''}</span><div class="source-legend"><span class="pill source-channel-badge" data-channel="personal">TÀI LIỆU CÁ NHÂN</span><span class="pill source-channel-badge" data-channel="sample">HỌC LIỆU MẪU</span><span class="pill source-channel-badge" data-channel="exam">ĐỀ</span><span class="pill source-channel-badge" data-channel="community">CỘNG ĐỒNG</span><span class="pill source-channel-badge" data-channel="file">TỆP</span></div></div><label class="source-strict-toggle"><input type="checkbox" name="strictTeacherOnly" ${strictTeacherOnly ? 'checked' : ''}> Khóa nguồn (chỉ bám tài liệu đã chọn)</label><label class="source-strict-toggle"><input type="checkbox" name="curriculumCustomSource" ${curriculumMode === 'custom_source' ? 'checked' : ''}> Dùng tài liệu ngoài thay SGK</label><label class="source-strict-toggle source-consent-toggle"><input type="checkbox" id="source-send-consent" name="sourceSendConsent" ${sourceSendConsent ? 'checked' : ''}> Cho phép gửi tài liệu nguồn đã chọn cho Trợ lý AI (chỉ áp dụng riêng cho đề này)</label><div class="alert source-missing-modal-guide" data-missing-source-modal-guide ${missingInModal ? '' : 'hidden'}><b>Đang bật Khóa nguồn nhưng chưa chọn tài liệu.</b> Hãy chọn bài SGK, tải tệp hoặc ${b('continue-without-source-lock', 'Tiếp tục không khóa nguồn', `class="tiny-btn" data-exam-id="${esc(e.id)}"`)}</div><div class="source-tabs" role="tablist"><button type="button" role="tab" aria-selected="true" data-src-tab="docs" class="active">Tệp &amp; Tài liệu đề (${e.docs.length})</button><button type="button" role="tab" aria-selected="false" data-src-tab="personal">Đề cá nhân (${allExams.length})</button>${b('lesson-sources', 'SGK / Bài học', 'class="source-tab-link" data-channel="sgk"')}${b('community-exams', 'Đề cộng đồng', 'class="source-tab-link" data-channel="community"')}</div><div data-src-panel="docs">${groups.join('') || '<p class="hint">Chưa có tài liệu/SGK trong đề này. Dùng Thêm tệp tại máy hoặc SGK / Bài học.</p>'}</div><div data-src-panel="personal" hidden><p class="hint">Hiển thị toàn bộ đề cá nhân (gồm cả đề ngắn). Xem nhanh tách biệt khỏi ô chọn.</p>${personalCards.join('') || '<p class="hint">Chưa có đề cá nhân khác trong kho.</p>'}</div><div class="modal-foot">${b('import-doc', 'Thêm tệp tại máy')}${b('close', 'Hủy')}<button class="primary" type="submit">Dùng các nguồn đã chọn</button></div></form>`);
      const form = $('#assistant-source-form'), dlg = $('#dialog');
      if (dlg && !dlg.dataset.sourceDraftBound) { dlg.dataset.sourceDraftBound = '1'; dlg.addEventListener('close', () => { sourceModalDraft = null; }); }
      const syncLiveSourceBadges = () => {
        form.querySelectorAll('[data-source-group]').forEach(card => {
          const isSaved = card.dataset.savedAttached === '1', isDraft = Boolean(card.querySelector('[name=source]')?.checked);
          card.classList.toggle('is-attached', isDraft);
          const span = card.querySelector('[data-attach-state]'); if (span) span.innerHTML = renderStateTag(isSaved, isDraft);
        });
        form.querySelectorAll('[data-personal-group]').forEach(card => {
          const isSaved = card.dataset.savedAttached === '1', isDraft = Boolean(card.querySelector('[name=personalExam]')?.checked);
          card.classList.toggle('is-attached', isDraft);
          const span = card.querySelector('[data-attach-state]'); if (span) span.innerHTML = renderStateTag(isSaved, isDraft);
        });
        const pendingCnt = form.querySelectorAll('[name=source]:checked,[name=personalExam]:checked').length;
        const summaryEl = form.querySelector('#source-summary-counts');
        if (summaryEl) summaryEl.innerHTML = `Đang gắn: <b>${savedTotalCount}</b> · Đã tick trong danh sách: <b>${pendingCnt}</b>`;
        const missingGuide = form.querySelector('[data-missing-source-modal-guide]');
        if (missingGuide) missingGuide.hidden = !(Boolean(form.querySelector('[name=strictTeacherOnly]')?.checked) && pendingCnt === 0);
      };
      form.addEventListener('click', ev => { const t = ev.target.closest('[data-src-tab]'); if (!t) return; form.querySelectorAll('[data-src-tab]').forEach(x => { const on = x === t; x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on)); }); form.querySelectorAll('[data-src-panel]').forEach(p => p.hidden = p.dataset.srcPanel !== t.dataset.srcTab); });
      form.addEventListener('change', event => {
        if (event.target.name === 'page' && event.target.checked) event.target.closest('[data-source-group]').querySelector('[name=source]').checked = true;
        captureAssistantSourceDraft(form, e.id);
        syncLiveSourceBadges();
      });
      return true;
    }
    case 'essay-sample': { const e = essaySample(c.getState().prefs); e.fullExam = true; c.getState().exams.push(e); c.getState().current = e.id; c.setTab('outline'); c.setSelected(e.questions[0].id); c.persist(); $('#dialog').close(); c.render(); return true; }
    case 'add-essay': { const q = { id: uid(), v: 1, type: 'essay', stem: '', options: [], answer: null, answerKnown: false, truthValues: [], points: 2, explanation: '', rubric: [], topic: c.exam().matrix[0]?.topic || 'Chủ đề mới', level: 1, source: null }; c.change('Thêm bài tự luận', e => e.questions.push(q)); c.setSelected(q.id); c.render(); return true; }
    case 'rubric': { const q = c.qget(node.dataset.id || c.getSelected()); if (!q) return true; const qPts = rubricStepPoints(q) ?? 2; const rows = q.rubric?.length ? q.rubric : [{ text: '', points: qPts }]; const rowHTML = (r = { text: '', points: 0.5 }) => { const stepPts = rubricStepPoints(r) ?? 0.5; return `<div class="visual-rubric-row" data-rubric-step-row><input name="rubric-text" value="${esc(rubricStepText(r))}" placeholder="Nội dung bước chấm…"><input name="rubric-step-points" type="number" min="0.05" max="10" step="0.01" value="${esc(stepPts)}" aria-label="Điểm bước"><button type="button" class="tiny-btn danger" data-action="rubric-step-remove" aria-label="Xóa bước chấm">×</button></div>`; }; const explText = String(q.explanation || '').trim() ? q.explanation : documentPlain(q.explanationDoc); const stepsText = Array.isArray(q.solutionSteps) ? q.solutionSteps.join('\n') : ''; c.modal('Lời giải và thang điểm trực quan', `<form id="rubric-form" data-id="${esc(q.id)}"><label>Tổng điểm của bài<input name="points" type="number" min="0.05" max="10" step="0.05" required value="${esc(qPts)}"></label><label>Giải thích đáp án<textarea name="explanation" rows="3">${esc(explText)}</textarea></label><label>Đáp án chi tiết từng bước (mỗi dòng 1 bước: Bước 1, Bước 2…)<textarea name="solutionSteps" rows="4" placeholder="Bước 1: …&#10;Bước 2: …&#10;Bước 3: …">${esc(stepsText)}</textarea></label><div class="row space" style="margin-top:10px"><b>Thang điểm từng bước</b><div class="buttons">${b('rubric-step-add', '＋ Thêm bước', 'class="tiny-btn"')}${b('rubric-step-split', 'Chia đều điểm', 'class="tiny-btn"')}</div></div><div id="visual-rubric-rows">${rows.map(rowHTML).join('')}</div><p id="rubric-sum-status" class="hint" role="status"></p><details><summary class="hint">Hoặc dán nhanh nhiều dòng “Nội dung | Điểm”</summary><textarea name="rubric" rows="4" placeholder="Bước 1 | 1&#10;Bước 2 | 1">${esc((q.rubric || []).map(r => `${rubricStepText(r)} | ${rubricStepPoints(r) ?? ''}`).join('\n'))}</textarea></details><div class="modal-foot">${b('q-generate-solution', 'Sinh đáp án chi tiết', `class="ghost" data-id="${esc(q.id)}" data-cell-id="${esc(q.cellId || '')}"`)}<button type="submit" class="primary">Lưu thang điểm</button></div></form>`); const rf = $('#rubric-form'); const syncRubricSum = () => { const target = Number(String(rf.elements.points.value || '').replace(',', '.')) || 0; const sum = [...rf.querySelectorAll('[name="rubric-step-points"]')].reduce((s, el) => s + (Number(String(el.value || '').replace(',', '.')) || 0), 0); const el = rf.querySelector('#rubric-sum-status'); const mismatch = Math.abs(sum - target) >= 0.001; if (el) { el.textContent = `Tổng các bước: ${sum.toFixed(2).replace('.', ',')} / ${target.toFixed(2).replace('.', ',')} điểm` + (mismatch ? ' (Cần bằng tổng điểm bài)' : ' (Khớp ✓)'); el.classList.toggle('is-mismatch', mismatch); } }; rf.addEventListener('input', syncRubricSum); syncRubricSum(); return true; }
    case 'rubric-step-add': { const list = $('#visual-rubric-rows'); if (list) { list.insertAdjacentHTML('beforeend', `<div class="visual-rubric-row" data-rubric-step-row><input name="rubric-text" value="" placeholder="Nội dung bước chấm…"><input name="rubric-step-points" type="number" min="0.05" max="10" step="0.01" value="0.5" aria-label="Điểm bước"><button type="button" class="tiny-btn danger" data-action="rubric-step-remove" aria-label="Xóa bước chấm">×</button></div>`); list.closest('form')?.dispatchEvent(new Event('input', { bubbles: true })); } return true; }
    case 'rubric-step-remove': { const row = node.closest('[data-rubric-step-row]'); const form = row?.closest('form'); row?.remove(); form?.dispatchEvent(new Event('input', { bubbles: true })); return true; }
    case 'rubric-step-split': { const rf = $('#rubric-form'); if (!rf) return true; const target = Math.max(1, Math.round((Number(String(rf.elements.points.value || '').replace(',', '.')) || 1) * 100)); const inputs = [...rf.querySelectorAll('[name="rubric-step-points"]')]; if (!inputs.length) return true; const each = Math.floor(target / inputs.length); let rem = target - each * inputs.length; inputs.forEach(inp => { const extra = rem > 0 ? (rem--, 1) : 0; inp.value = ((each + extra) / 100).toFixed(2); }); rf.dispatchEvent(new Event('input', { bubbles: true })); return true; }
    default: return false;
  }
}
export function handleRubricSubmit(f) { if (f.id !== 'rubric-form') return false; const q = c.qget(f.dataset.id), fd = new FormData(f), points = Number(String(fd.get('points') ?? '').trim().replace(',', '.')); let rubric = []; const visualRows = [...f.querySelectorAll('[data-rubric-step-row]')]; const pipeText = String(fd.get('rubric') || '').trim(); if (visualRows.length) { rubric = visualRows.map(r => ({ text: String(r.querySelector('[name="rubric-text"]')?.value || '').trim(), points: Number(String(r.querySelector('[name="rubric-step-points"]')?.value ?? '').trim().replace(',', '.')) })).filter(r => r.text); } if (!rubric.length && pipeText) { rubric = pipeText.split(/\r?\n/).filter(x => x.trim()).map(line => { const i = line.lastIndexOf('|'); if (i <= 0) return { text: '', points: NaN }; return { text: line.slice(0, i).trim(), points: Number(line.slice(i + 1).trim().replace(',', '.')) }; }); } if (!Number.isFinite(points) || points <= 0 || rubric.some(r => !r.text || !Number.isFinite(r.points) || r.points <= 0 || Math.abs(r.points * 100 - Math.round(r.points * 100)) > 0.001) || rubric.length && Math.abs(rubric.reduce((s, r) => s + r.points, 0) - points) > 0.001) throw Object.assign(Error('Các dòng phải có nội dung và điểm dương; tổng thang điểm phải bằng điểm bài.'), { isValidation: true }); const hasStepsField = fd.has('solutionSteps'); const rawStepsLines = hasStepsField ? String(fd.get('solutionSteps') ?? '').split(/\r?\n+/).map(s => s.replace(/^Bước\s*\d+\s*[:.)-]\s*/i, '').trim()).filter(Boolean) : []; c.change('Sửa lời giải và thang điểm', () => { q.points = points; delete q.pointsQ4; q.rubric = rubric; const nextExpl = String(fd.get('explanation') ?? ''); if (nextExpl !== String(q.explanation ?? '')) delete q.explanationDoc; q.explanation = nextExpl; if (hasStepsField) { if (rawStepsLines.length) { q.solutionSteps = rawStepsLines; delete q.solutionStepsDoc; } else if (Array.isArray(q.solutionSteps)) { delete q.solutionSteps; delete q.solutionStepsDoc; } } touch(q); check(c.exam(), q); }); $('#dialog').close(); return true; }
export function rubricHTML(q, { omitExplanation = false } = {}) { const explRaw = String(q?.explanation || '').trim() ? q.explanation : documentPlain(q?.explanationDoc); return `<div class="essay-answer">${omitExplanation ? '' : `<b>Hướng dẫn giải</b><div class="essay-explanation read-formula">${renderMarkdownKatexHTML(explRaw)}</div>`}${q?.rubric?.length ? `<table class="rubric-table"><thead><tr><th>Nội dung</th><th>Điểm</th></tr></thead><tbody>${q.rubric.map(r => { const pts = rubricStepPoints(r); return `<tr><td class="read-formula">${renderMarkdownKatexHTML(rubricStepText(r))}</td><td>${pts != null ? esc(pts) : ''}</td></tr>`; }).join('')}</tbody></table>` : ''}${b('rubric', omitExplanation ? 'Sửa thang điểm' : 'Sửa lời giải và thang điểm', `class="tiny-btn" data-id="${esc(q?.id)}"`)}</div>`; }
export function essaySample(prefs = []) { const e = mathSample(prefs), doc = e.docs[0]; e.title = 'Đề kiểm tra cuối học kỳ II'; e.school = 'TRƯỜNG THCS …'; e.minutes = 90; e.layout = { font: 'Times New Roman', fontSize: 15 }; e.instructions = 'Thí sinh trình bày lời giải đầy đủ. Đề gồm 5 bài tự luận.'; e.chat = []; const entries = [['Phương trình', 'Giải các phương trình sau:\na) 2x + 3 = 11.\nb) x² − 5x + 6 = 0.', 'a) 2x = 8, suy ra x = 4.\nb) (x − 2)(x − 3) = 0, suy ra x = 2 hoặc x = 3.', [['Giải đúng phương trình bậc nhất', 1], ['Phân tích được đa thức thành nhân tử', 0.5], ['Kết luận đầy đủ hai nghiệm', 0.5]]], ['Hàm số', 'Cho hàm số y = 2x + 1.\na) Tính y khi x = 3.\nb) Tìm x để y = 9.', 'a) Khi x = 3, y = 2 × 3 + 1 = 7.\nb) 2x + 1 = 9 nên x = 4.', [['Tính đúng giá trị y = 7', 1], ['Tìm đúng x = 4', 1]]], ['Hình học', 'Một tam giác ABC vuông tại A có AB = 6 cm, AC = 8 cm.\na) Tính BC.\nb) Tính diện tích tam giác ABC.', 'a) BC² = AB² + AC² = 36 + 64 = 100 nên BC = 10 cm.\nb) S = AB × AC / 2 = 24 cm².', [['Áp dụng định lý Pythagore và tính BC = 10 cm', 1], ['Tính diện tích bằng 24 cm²', 1]]], ['Xác suất', 'Gieo một xúc xắc cân đối sáu mặt một lần.\na) Liệt kê các kết quả có thể xảy ra.\nb) Tính xác suất xuất hiện số chấm chẵn.', 'a) Không gian mẫu Ω = {1; 2; 3; 4; 5; 6}.\nb) Có 3 kết quả thuận lợi là 2, 4, 6; xác suất bằng 3/6 = 1/2.', [['Liệt kê đủ sáu kết quả', 1], ['Xác định 3 kết quả thuận lợi và tính xác suất 1/2', 1]]], ['Phương trình', 'Một hình chữ nhật có chiều dài hơn chiều rộng 3 cm và diện tích 40 cm². Tính chiều dài và chiều rộng.', 'Gọi chiều rộng là x cm (x > 0), chiều dài x + 3 cm.\nTa có x(x + 3) = 40 ⇔ (x + 8)(x − 5) = 0.\nDo x > 0, chọn x = 5. Chiều rộng 5 cm, chiều dài 8 cm.', [['Đặt ẩn và điều kiện', 0.5], ['Lập đúng phương trình', 0.5], ['Giải được x = 5, loại nghiệm âm', 0.5], ['Kết luận đúng hai kích thước', 0.5]]]]; e.questions = entries.map(([topic, stem, explanation, rubric]) => ({ id: uid(), v: 1, type: 'essay', stem, explanation, options: [], answer: null, points: 2, topic, level: 1, source: { docId: doc.id, location: 'Tư liệu ôn tập tự soạn' }, rubric: rubric.map(([text, points]) => ({ text, points })) })); e.matrix = [...new Set(entries.map(x => x[0]))].map(topic => ({ topic, targets: [0, e.questions.filter(q => q.topic === topic).length, 0] })); e.questions.forEach(q => check(e, q)); return e; }

export function refreshReferenceScope(context) { c = context; const box = $('.compose-box'); if (!box) return; box.querySelector('.selection-chip')?.remove(); const scope = c.currentScope(); if (scope) { const chip = document.createElement('div'); chip.className = 'selection-chip'; chip.title = scope.text; chip.innerHTML = b('scope-details', `↳ Câu ${c.exam().questions.findIndex(q => q.id === scope.id) + 1} · ${esc(scope.text.slice(0, 64))}`); box.prepend(chip); } }

const isVisibleFocusable = el => Boolean(el && !el.hidden && !el.disabled && (!el.closest || !el.closest('[hidden]')) && (typeof el.getClientRects !== 'function' || el.getClientRects().length > 0 || typeof document === 'undefined'));
/** Chọn phần tử nhận focus kế tiếp hợp lệ sau khi gỡ nguồn khỏi Trợ lý AI. */
export function pickDetachFocusTarget(prevIndex = 0, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return null;
  const detachBtns = [...doc.querySelectorAll('.assistant-sources .source-detach')].filter(isVisibleFocusable);
  if (detachBtns.length) return detachBtns[Math.min(Math.max(0, prevIndex), detachBtns.length - 1)];
  for (const sel of ['.assistant-sources .add-source', '[data-action="add-source"]', '[data-ux-action="attach"]', '[data-action="lesson-sources"]', '#chat-input', '#prompt']) {
    const found = [...doc.querySelectorAll(sel)].find(isVisibleFocusable);
    if (found) return found;
  }
  return null;
}

const SAFE_CELL_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
export function tableCellHTML(cell) {
  if (cell && typeof cell === 'object') {
    if (typeof cell.data === 'string' && cell.data.length) {
      const cap = cell.caption ? `<small class="cell-caption">${esc(cell.caption)}</small>` : '';
      if (SAFE_CELL_IMAGE_RE.test(cell.data)) {
        return `<img class="cell-image" src="${esc(cell.data)}" alt="${esc(cell.caption || 'Hình câu hỏi')}">${cap}`;
      }
      return cap || esc('[Ảnh chưa hợp lệ]');
    }
    if (cell.type === 'doc') return renderRichDocument(cell);
    if (cell.text != null) return richTextHTML(String(cell.text), { normalize: false });
    return '';
  }
  return richTextHTML(String(cell ?? ''), { normalize: false });
}
export function questionTablesHTML(q, actionBtn = b) {
  return (q.tables || []).map(t => {
    const rows = Array.isArray(t.rows) ? t.rows : [];
    const caption = t.caption ? `<caption>${esc(t.caption)}</caption>` : '';
    const headers = Array.isArray(t.headers) && t.headers.length ? t.headers : (t.hasHeader && rows.length ? rows[0] : null);
    const bodyRows = headers === rows[0] ? rows.slice(1) : rows;
    const bodyHTML = headers
      ? `<thead><tr>${headers.map(cell => `<th scope="col">${tableCellHTML(cell)}</th>`).join('')}</tr></thead><tbody>${bodyRows.map(row => `<tr>${row.map(cell => `<td>${tableCellHTML(cell)}</td>`).join('')}</tr>`).join('')}</tbody>`
      : rows.map(row => `<tr>${row.map(cell => `<td>${tableCellHTML(cell)}</td>`).join('')}</tr>`).join('');
    return `<div class="asset-tools">${actionBtn('edit-table', 'Sửa bảng', 'tiny-btn', `data-id="${esc(q.id)}" data-table="${esc(t.id)}"`)}</div><table class="inserted-table">${caption}${bodyHTML}</table>`;
  }).join('');
}

const normMatrixKey = v => String(v || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
const formatReversePts = v => v == null ? 'chưa rõ điểm' : `${Number(v).toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}đ`;

/** Tổng hợp đầy đủ cảnh báo P2, lệch điểm và cờ cần rà từ reverse_matrix hoặc dòng ma trận. */
export function summarizeReverseMatrixReport(report) {
  if (!report || typeof report !== 'object') {
    return { hasIssues: false, reviewRequired: false, warnings: [], pointConflicts: [], flaggedOrdinals: [], conflictOrdinals: [], slots: [], matrix: [] };
  }
  const warnings = [], seenWarn = new Set();
  const pushWarn = msg => {
    const text = String(msg || '').trim();
    if (text && !seenWarn.has(text)) { seenWarn.add(text); warnings.push(text); }
  };
  for (const w of report.warnings || []) pushWarn(w);
  const pointConflicts = Array.isArray(report.pointConflicts) ? report.pointConflicts.filter(Boolean) : [];
  const slots = Array.isArray(report.slots) ? report.slots.filter(Boolean) : [];
  const matrix = Array.isArray(report.matrix) ? report.matrix.filter(Boolean) : [];
  const flaggedOrdinals = [], conflictOrdinals = [];
  for (const s of slots) {
    if (s.pointConflict && Number.isInteger(s.ordinal)) conflictOrdinals.push(s.ordinal);
    if ((s.needsReview || s.pointConflict) && Number.isInteger(s.ordinal)) flaggedOrdinals.push(s.ordinal);
  }
  if (Array.isArray(report.missingPointsOrdinals)) {
    for (const ord of report.missingPointsOrdinals) {
      if (Number.isInteger(ord) && !flaggedOrdinals.includes(ord)) flaggedOrdinals.push(ord);
    }
  }
  const rowHasFlag = matrix.some(r => r.needsReview || r.pointConflict || (Array.isArray(r.warnings) && r.warnings.length));
  for (const r of matrix) {
    for (const w of r.warnings || []) pushWarn(w);
  }
  if ((report.pointConflict || pointConflicts.length) && !warnings.length) {
    const summary = pointConflicts.map(c => `${c.topic || 'Chủ đề'} (${(c.distinctPoints || []).map(formatReversePts).join(', ')})`).join('; ');
    pushWarn(summary ? `Phát hiện lệch điểm trong cùng chủ đề/mức: ${summary}. Giáo viên cần kiểm tra lại trước khi xác nhận.` : 'Phát hiện lệch điểm giữa các câu cùng chủ đề/mức; cần giáo viên kiểm lại.');
  }
  const reviewRequired = Boolean(report.reviewRequired || report.needsReview || report.pointConflict || pointConflicts.length || flaggedOrdinals.length || rowHasFlag || warnings.length);
  if (reviewRequired && !warnings.length) {
    pushWarn('Có câu hoặc dòng ma trận được gắn cờ cần rà (thiếu điểm, chủ đề, mức hoặc lệch điểm).');
  }
  return {
    hasIssues: reviewRequired,
    reviewRequired,
    warnings,
    pointConflicts,
    flaggedOrdinals: [...new Set(flaggedOrdinals)].sort((a, b) => a - b),
    conflictOrdinals: [...new Set(conflictOrdinals)].sort((a, b) => a - b),
    slots,
    matrix,
  };
}

/** Khớp từng dòng ma trận với cờ `pointConflict` / `needsReview` từ báo cáo reverse_matrix hoặc ngay trên dòng. */
export function rowFlagForReverseReport(report, row) {
  if (!row) return null;
  const directConflict = Boolean(row.pointConflict || (Array.isArray(row.pointConflicts) && row.pointConflicts.length));
  const directReview = Boolean(row.needsReview || (Array.isArray(row.warnings) && row.warnings.length));
  const summary = summarizeReverseMatrixReport(report);
  const topic = normMatrixKey(row.topic), type = normalizeRefQuestionType(row.type), grp = normMatrixKey(row.choiceGroup);
  const matchTarget = (itemTopic, itemType, itemGroup) => {
    const t = normMatrixKey(itemTopic);
    if (normalizeRefQuestionType(itemType) !== type || normMatrixKey(itemGroup) !== grp) return false;
    return topic === t || topic.startsWith(t + ' (');
  };
  const matchedConflict = summary.pointConflicts?.some(c => matchTarget(c.topic, c.type, c.choiceGroup)) || summary.slots?.some(s => s.pointConflict && matchTarget(s.topic, s.type, s.choiceGroup));
  const matchedReview = summary.slots?.some(s => s.needsReview && matchTarget(s.topic, s.type, s.choiceGroup));
  const pointConflict = directConflict || Boolean(matchedConflict);
  const needsReview = pointConflict || directReview || Boolean(matchedReview);
  if (!needsReview) return null;
  return { pointConflict, needsReview, label: pointConflict ? 'Lệch điểm' : 'Cần rà' };
}

/** Dựng HTML banner cảnh báo P2 reverse_matrix ngay trong modal/khung Ma trận. */
export function reverseMatrixWarningBannerHTML(report) {
  const summary = summarizeReverseMatrixReport(report);
  if (!summary.hasIssues) return '';
  const conflictItems = summary.pointConflicts.map(c => {
    const pts = (c.distinctPoints || []).map(formatReversePts).join(', ');
    const grp = c.choiceGroup ? ` · nhánh ${esc(c.choiceGroup)}` : '';
    const mode = c.action === 'requires_manual_decision' ? 'Vượt giới hạn dòng — cần chốt tay' : 'Đã tách dòng theo từng mức điểm';
    const cType = normalizeRefQuestionType(c.type);
    return `<li><b>${esc(c.topic || 'Chủ đề')}</b> (${esc(QUESTION_TYPES[cType] || cType)}${grp}): ${esc(pts)} — ${esc(mode)}</li>`;
  }).join('');
  const ordBadge = summary.flaggedOrdinals.length
    ? `<p class="matrix-reverse-ordinals"><b>Câu cần rà:</b> ${summary.flaggedOrdinals.map(n => `<span class="pill warn">Câu ${n}${summary.conflictOrdinals.includes(n) ? ' · lệch điểm' : ''}</span>`).join(' ')}</p>`
    : '';
  const warnList = summary.warnings.map(w => `<li>${esc(w)}</li>`).join('');
  return `<div id="matrix-reverse-warnings" class="alert matrix-reverse-alert" role="alert" data-reverse-warnings="true"><b>⚠ Ma trận lập ngược cần giáo viên kiểm lại trước khi xác nhận</b><ul>${warnList}${conflictItems}</ul>${ordBadge}</div>`;
}

/** Đánh dấu 1-click đáp án đúng trắc nghiệm (A/B/C/D) ngay trên thẻ câu hỏi. */
export function setQuestionMcqAnswer(exam, questionId, optionIndex) {
  const q = exam?.questions?.find(item => item.id === questionId);
  if (!q) return null;
  const type = normalizeRefQuestionType(q.type);
  if (type !== 'mcq') return null;
  const idx = Number(optionIndex);
  const max = Array.isArray(q.options) ? q.options.length : 4;
  if (!Number.isInteger(idx) || idx < 0 || idx >= max) return null;
  if (q.answer === idx && q.answerKnown !== false) return q;
  const previous = q.answerKnown === false ? null : q.answer;
  if (!Object.hasOwn(q, 'answerOriginal')) q.answerOriginal = q.answerReview?.originalAnswer ?? q.answerReview?.previousAnswer ?? previous;
  q.answer = idx;
  q.answerKnown = true;
  touch(q);
  q.answerReview = { version: q.v, originalAnswer: q.answerOriginal, previousAnswer: previous, answer: idx, status: 'pending', at: Date.now() };
  return q;
}

/** Kiểm tra magic bytes thực tế của tệp âm thanh .wav (RIFF/WAVE) hoặc .mp3 (ID3 / MPEG frame sync). */
export function hasValidAudioMagicBytes(bytes, filenameOrMime = '') {
  const buf = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes || []);
  const isWav = buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x41 && buf[10] === 0x56 && buf[11] === 0x45;
  const isMp3 = (buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf.length >= 2 && buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0 && (buf[1] & 0x06) !== 0);
  const hint = String(filenameOrMime || '').trim().toLowerCase();
  if (!hint) return isWav || isMp3;
  if (hint === 'wav' || /\.wav(?:$|\?)/i.test(hint) || /^audio\/(?:x-wav|vnd\.wave|wave|wav)(?:$|;)/i.test(hint)) return isWav;
  if (hint === 'mp3' || /\.mp3(?:$|\?)/i.test(hint) || /^audio\/(?:mpeg|mp3)(?:$|;)/i.test(hint)) return isMp3;
  return false;
}

/** Kiểm tra và chuẩn hóa siêu dữ liệu tệp Audio nghe (.mp3/.wav) cho đề hoặc câu hỏi. */
export function buildAudioAttachmentMeta({ fileId, filename, mimeType = '', sizeBytes = 0, maxPlays = 2, title = '' } = {}) {
  const name = String(filename || 'audio.mp3').trim();
  const lowerName = name.toLowerCase();
  const lowerMime = String(mimeType || '').toLowerCase();
  const validExt = /\.(mp3|wav)$/i.test(lowerName);
  const validMime = !lowerMime || /^audio\/(?:mpeg|mp3|wav|x-wav|wave)$/i.test(lowerMime);
  if (!validExt && !validMime) throw Error('Chỉ hỗ trợ tệp âm thanh .mp3 hoặc .wav.');
  if (Number(sizeBytes) > 20 * 1024 * 1024) throw Error('Tệp âm thanh tối đa 20 MB.');
  const id = String(fileId || '').trim() || `aud-${uid()}`;
  const clampedPlays = Math.max(1, Math.min(20, Math.round(Number(maxPlays) || 2)));
  return {
    fileId: id,
    filename: name,
    mimeType: lowerMime || (lowerName.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg'),
    maxPlays: clampedPlays,
    ...(String(title || '').trim() ? { title: String(title).trim() } : {}),
  };
}

/** Dựng HTML thẻ trình phát Audio nghe sạch sẽ cho đề hoặc từng câu hỏi. */
export function audioAttachmentCardHTML(audio, { scope = 'question', targetId = '', label = 'Audio nghe' } = {}) {
  if (!audio || !audio.fileId) return '';
  const isExam = scope === 'exam' || scope === 'group';
  const editAction = isExam ? 'exam-audio' : 'insert-audio';
  const cls = isExam ? 'exam-audio-bar' : 'question-audio-card';
  const plays = Math.max(1, Math.min(20, Number(audio.maxPlays) || 2));
  return `<div class="${cls}" data-audio-scope="${esc(scope)}"><div class="row space"><div><b>🔊 ${esc(label)}: ${esc(audio.title || audio.filename || 'Bài nghe')}</b> <span class="pill">Tối đa ${plays} lượt nghe</span></div><div class="buttons">${b(editAction, 'Đổi Audio', `class="tiny-btn" data-id="${esc(targetId)}" data-scope="${esc(scope)}"`)}${b('remove-audio', 'Xóa Audio', `class="tiny-btn danger" data-id="${esc(targetId)}" data-scope="${esc(scope)}"`)}</div></div><audio controls preload="metadata" data-audio-file-id="${esc(audio.fileId)}"></audio></div>`;
}

/** Empty Canvas hành động nhanh khi đề chưa có câu hỏi nào. */
export function emptyCanvasHTML(e) {
  return `<div class="empty-paper-canvas paper-empty" role="region" aria-label="Bắt đầu soạn đề"><div class="empty-whale-art" aria-hidden="true"><svg viewBox="0 0 64 40" width="64" height="40"><path d="M8 22c0-8 7.5-14 18-14 8 0 14 3.5 16.2 9l6.8-3.6c.8-.4 1.6.3 1.3 1.1-1 3.7-3 6.5-6.2 8.2C41.8 27.6 35 30 26.5 30 15.2 30 8 27.2 8 22z" fill="#e8f2fc" stroke="#0f4c81" stroke-width="2" stroke-linejoin="round"/><circle cx="17.5" cy="19.5" r="1.7" fill="#0f4c81"/><path d="M6 34.5c5.5 2.4 11 2.4 16.5 0s11-2.4 16.5 0c4.8 2.1 9.5 2.3 14.5.7" fill="none" stroke="#1e78c8" stroke-width="2" stroke-linecap="round"/></svg></div><h3>Bắt đầu đề thi ${esc(e?.subject || 'mới')} · Lớp ${esc(e?.grade || '')}</h3><p>Chọn cách tạo đề hoặc thêm từng câu bằng nút bên dưới.</p><div class="empty-canvas-actions">${b('local-matrix', 'Soạn theo ma trận', 'class="primary"')}${b('import-doc', 'Tạo từ tài liệu')}${b('load-ai-demo', 'Mở đề mẫu')}</div></div>`;
}
