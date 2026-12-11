import {LEVELS, QUESTION_TYPES, check, clone, esc, isApproved, matrix, uid, usesTable} from './core.js';
import {richTextHTML} from './math-content.js';
import {documentPlain, renderRichDocument} from './rich-document.js';

const BANK_STRUCTURED_NODES = new Set([
  'table',
  'bulletList',
  'orderedList',
  'codeBlock',
  'blockquote',
  'heading',
]);

function hasRichDocContent(doc) {
  if (!doc || typeof doc !== 'object') return false;
  if (documentPlain(doc).trim()) return true;
  const walk = (node) => {
    if (!node || typeof node !== 'object') return false;
    if (['mathInline', 'horizontalRule', 'table', 'image'].includes(node.type)) return true;
    return Array.isArray(node.content) && node.content.some(walk);
  };
  return walk(doc);
}

function renderBankRichFieldHTML(text, richDoc, emptyFallback = '') {
  const plain = String(text ?? '');
  const nodes = Array.isArray(richDoc?.content) ? richDoc.content : null;
  const hasDoc = Boolean(nodes && hasRichDocContent(richDoc));
  if (
    hasDoc &&
    (nodes.some((node) => BANK_STRUCTURED_NODES.has(node?.type)) ||
      !plain.trim() ||
      documentPlain(richDoc).trim() !== plain.trim())
  ) {
    return renderRichDocument(richDoc);
  }
  return plain.trim() ? richTextHTML(plain) : emptyFallback;
}

function renderBankStemHTML(q) {
  return renderBankRichFieldHTML(q?.stem, q?.richDoc, richTextHTML('(Chưa có nội dung)'));
}

function hasQuestionContent(q) {
  if (!q || typeof q !== 'object') return false;
  if (String(q.stem || '').trim()) return true;
  return hasRichDocContent(q.richDoc);
}

export function examAnalyticsSignature(ex) {
  if (!ex || typeof ex !== 'object') return '';
  return JSON.stringify({
    id: ex.id ?? '',
    title: ex.title ?? '',
    subject: ex.subject ?? '',
    grade: ex.grade ?? '',
    minutes: ex.minutes ?? null,
    matrix: Array.isArray(ex.matrix) ? ex.matrix : [],
    passages: ex.passages ?? null,
    docs: Array.isArray(ex.docs)
      ? ex.docs.map((d) => ({id: d?.id ?? '', name: d?.name ?? '', version: d?.version ?? 1}))
      : [],
    quote: ex.quote ? {text: ex.quote.text ?? '', chosen: ex.quote.chosen ?? null} : null,
    questions: (Array.isArray(ex.questions) ? ex.questions : []).map((q) => ({
      id: q?.id ?? '',
      v: q?.v ?? 1,
      type: normalizeAnalyticsType(q?.type),
      topic: String(q?.topic || '').normalize('NFC'),
      choiceGroup: String(q?.choiceGroup || q?.track || '').normalize('NFC'),
      level: q?.level ?? 0,
      points: questionPoints(q),
      stem: String(q?.stem || ''),
      richDoc: q?.richDoc ?? null,
      options: Array.isArray(q?.options) ? q.options : [],
      optionDocs: q?.optionDocs ?? null,
      answer: q?.answer ?? null,
      answerText: q?.answerText ?? null,
      truthValues: q?.truthValues ?? null,
      answerKnown: q?.answerKnown ?? null,
      explanation: q?.explanation ?? '',
      explanationDoc: q?.explanationDoc ?? null,
      solutionSteps: q?.solutionSteps ?? null,
      solutionStepsDoc: q?.solutionStepsDoc ?? null,
      rubric: q?.rubric ?? null,
      passageId: q?.passageId ?? null,
      passage: q?.passage ?? null,
      passageTitle: q?.passageTitle ?? null,
      passageText: q?.passageText ?? null,
      passageRichDoc: q?.passageRichDoc ?? null,
      images: q?.images ?? null,
      source: q?.source ?? null,
      evidence: q?.evidence ?? null,
      check: q?.check ?? null,
      approval: q?.approval ?? null,
    })),
  });
}

const LEVEL_COLORS = ['#0f4c81', '#1e78c8', '#d97706', '#dc2626'];
const LEVEL_SHORT = ['NB', 'TH', 'VD', 'VDC'];
const ESTIMATED_MINUTES_BY_TYPE = {mcq: 1.5, truefalse: 2.5, short: 2.5, essay: 10};
const ESTIMATED_MINUTES_BY_TYPE_LEVEL = {
  mcq: [1.0, 1.5, 2.5, 3.5],
  truefalse: [2.0, 3.0, 4.0, 5.0],
  short: [2.0, 2.5, 3.5, 4.5],
  essay: [5.0, 8.0, 12.0, 15.0],
};
const MCQ_LETTERS = 'ABCDEF';
const MATRIX_POINT_SUFFIX_RE = /\s*\((?:[\d.,]+\s*đ|chưa có điểm)(?:\s*·\s*#\d+)?\)$/u;
const SAFE_CELL_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
const ANSWER_ISSUE_CODES = new Set([
  'empty_selected_option',
  'missing_answer',
  'unconfirmed_answer',
  'missing_explanation',
  'missing_rubric',
  'answer_imbalance',
]);
const BANK_MODAL_ACTIONS = new Set([
  'save-all-to-bank',
  'preview-bank-item',
  'close-bank-preview',
  'insert-from-bank',
  'delete-bank-item',
  'load-more-bank',
  'reset-bank-filters',
  'bank-select-all',
  'bank-clear-selection',
  'bank-batch-insert',
  'bank-batch-delete',
]);

let activeCtx = null;
let bankCache = [];
let bankTotal = 0;
let bankHasMore = false;
let bankFacets = null;
let bankFilters = {q: '', subject: '', grade: '', topic: '', qtype: '', level: ''};
let bankSelectedIds = new Set();
let bankSearchTimer = null;
let bankRequestSeq = 0;
let previewedBankId = null;
let dragState = {draggedId: null, listenersBound: false, refreshBound: false};

function ensureVipStyles() {
  if (typeof document === 'undefined' || document.getElementById('vip-tools-styles')) return;
  const style = document.createElement('style');
  style.id = 'vip-tools-styles';
  style.textContent = `
    .analytics-level-stack {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .analytics-level-svg {
      width: 100%;
      height: 18px;
      display: block;
      border-radius: 999px;
      overflow: hidden;
      background: var(--bg-subtle, #edf3fa);
    }
    .analytics-level-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .analytics-level-tile {
      background: var(--bg-elevated, #fafcff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 9px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .analytics-level-tile-head {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 700;
      color: var(--ink-strong, #0f1e2e);
    }
    .analytics-level-tile-head i {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .analytics-level-tile-val {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink, #1a2b3c);
    }
    .analytics-level-tile-sub {
      font-size: 11.5px;
      color: var(--ink-muted, #4b6075);
    }
    .qbank-workspace {
      display: flex;
      gap: 14px;
      align-items: stretch;
      min-width: 0;
      position: relative;
    }
    .qbank-main-col {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .qbank-card.is-previewing {
      border-color: var(--brand, #0f4c81);
      box-shadow: 0 0 0 2px var(--brand-glow, rgba(15, 76, 129, 0.14));
    }
    .qb-preview-drawer {
      flex: 0 0 360px;
      width: 360px;
      max-width: 100%;
      background: var(--bg-surface, #ffffff);
      color: var(--ink, #1a2b3c);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 12px;
      box-shadow: var(--shadow-lg, 0 18px 42px rgba(15, 30, 46, 0.16));
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 62vh;
      overflow-y: auto;
      animation: qbDrawerSlideIn 160ms var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
    }
    .qb-preview-drawer[hidden] {
      display: none !important;
    }
    @keyframes qbDrawerSlideIn {
      from { opacity: 0; transform: translateX(14px); }
      to { opacity: 1; transform: translateX(0); }
    }
    .qb-preview-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border, var(--line, #dbe6f2));
    }
    .qb-preview-head strong {
      font-size: 14px;
      color: var(--ink-strong, #0f1e2e);
    }
    .qb-preview-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13.5px;
      line-height: 1.5;
    }
    .qb-preview-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-muted, #4b6075);
    }
    .qb-preview-opt {
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid var(--border, var(--line, #dbe6f2));
      background: var(--bg-elevated, #fafcff);
      font-size: 13px;
    }
    .qb-preview-opt.is-answer {
      border-color: var(--ok, #15803d);
      background: var(--ok-bg, #f0fdf4);
      color: var(--ink-strong, #0f1e2e);
      font-weight: 600;
    }
    .qb-preview-solution {
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--bg-subtle, #edf3fa);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      font-size: 13px;
    }
    .qbank-stem table,
    .qb-preview-section table {
      border-collapse: collapse;
      width: 100%;
      margin: 6px 0;
      font-size: 12.5px;
    }
    .qbank-stem th,
    .qbank-stem td,
    .qb-preview-section th,
    .qb-preview-section td {
      border: 1px solid var(--border, var(--line, #dbe6f2));
      padding: 4px 8px;
      text-align: left;
      vertical-align: top;
    }
    .qbank-stem th,
    .qb-preview-section th {
      background: var(--bg-subtle, #edf3fa);
      font-weight: 600;
    }
    .qb-preview-foot {
      margin-top: auto;
      padding-top: 10px;
      border-top: 1px solid var(--border, var(--line, #dbe6f2));
      display: flex;
      gap: 8px;
      justify-content: flex-end;
    }
    .qbank-batch-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 10px;
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 10px;
      background: var(--bg-elevated, #fafcff);
    }
    .qbank-batch-left,
    .qbank-batch-actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .qbank-selected-count {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink-muted, #4b6075);
    }
    .qbank-meta .qbank-badge-in-exam {
      background: #e6f4ea;
      color: #137333;
      font-weight: 700;
    }
    html[data-theme="dark"] .qbank-meta .qbank-badge-in-exam {
      background: #143625;
      color: #a7f3d0;
    }
    .qbank-card-lead {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      min-width: 0;
      flex: 1 1 220px;
    }
    .qbank-select-label {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      min-height: 24px;
      padding: 2px;
      margin-top: -1px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .qbank-select {
      width: 17px;
      height: 17px;
      margin: 0;
      accent-color: var(--brand, #0f4c81);
      cursor: pointer;
    }
    .qbank-card.is-selected {
      border-color: var(--brand, #0f4c81);
      background: var(--brand-soft, #eef5fc);
    }
    .analytics-issue.is-dup-row {
      cursor: default;
    }
    .analytics-issue.is-dup-row:hover {
      border-color: var(--line, #dbe6f2);
      background: var(--bg-elevated, #fafcff);
    }
    .analytics-dup-actions {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      margin-left: auto;
      flex-shrink: 0;
    }
    .analytics-jump-btn {
      border: 1px solid var(--border, var(--line, #dbe6f2));
      background: var(--bg-surface, #ffffff);
      border-radius: 7px;
      padding: 4px 8px;
      min-height: 28px;
      cursor: pointer;
    }
    .analytics-jump-btn:hover {
      border-color: var(--brand, #0f4c81);
      background: var(--brand-soft, #eef5fc);
    }
    .analytics-two-col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .analytics-subcard {
      background: var(--bg-elevated, #fafcff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 10px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    .analytics-progress-track {
      width: 100%;
      height: 10px;
      border-radius: 999px;
      background: var(--bg-subtle, #edf3fa);
      overflow: hidden;
    }
    .analytics-progress-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--brand, #0f4c81);
      transition: width 0.2s ease;
    }
    .analytics-progress-fill.is-good { background: var(--ok, #15803d); }
    .analytics-progress-fill.is-warn { background: var(--warn, #d97706); }
    .analytics-progress-fill.is-bad { background: var(--danger, #dc2626); }
    .analytics-source-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .analytics-balance-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .analytics-balance-table th,
    .analytics-balance-table td {
      padding: 5px 6px;
      border-bottom: 1px solid var(--border, var(--line, #dbe6f2));
      text-align: left;
    }
    .analytics-balance-table th.num,
    .analytics-balance-table td.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .analytics-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
    }
    .analytics-badge.is-good { background: var(--ok-bg, #f0fdf4); color: var(--ok, #15803d); }
    .analytics-badge.is-warn { background: var(--warn-bg, #fffbeb); color: var(--warn, #b45309); }
    .analytics-badge.is-bad { background: var(--danger-bg, #fef2f2); color: var(--danger, #b91c1c); }
    @media (max-width: 820px) {
      .analytics-level-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .analytics-two-col { grid-template-columns: 1fr; }
      .qbank-workspace { flex-direction: column; }
      .qb-preview-drawer { width: 100%; flex: 0 0 auto; max-height: none; }
    }
  `;
  document.head.appendChild(style);
}

export function stripVietnameseDiacritics(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function normalizedTokens(text) {
  const clean = stripVietnameseDiacritics(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  return new Set(clean);
}

function jaccardSimilarity(tokensA, tokensB) {
  if (!tokensA.size || !tokensB.size) return 0;
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared += 1;
  }
  const union = tokensA.size + tokensB.size - shared;
  return union > 0 ? shared / union : 0;
}

function questionPoints(q) {
  if (q && q.points_real != null && q.points_real !== '' && Number.isFinite(Number(q.points_real))) {
    return Number(q.points_real);
  }
  if (q && q.points != null && q.points !== '' && Number.isFinite(Number(q.points))) {
    return Number(q.points);
  }
  if (q && q.pointsQ4 != null && Number.isFinite(Number(q.pointsQ4))) {
    return Number(q.pointsQ4) / 4;
  }
  if (q && q.points_q4 != null && Number.isFinite(Number(q.points_q4))) {
    return Number(q.points_q4) / 4;
  }
  return 0;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatViNumber(value, maxDigits = 4) {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? '');
  const clean = Object.is(num, -0) || Math.abs(num) < 1e-12 ? 0 : num;
  return clean.toLocaleString('vi-VN', {maximumFractionDigits: maxDigits});
}

export function filterQuestionBankItems(items, filters = {}) {
  const list = Array.isArray(items) ? items : [];
  const qNeedle = stripVietnameseDiacritics(filters.q || '');
  const subjectNeedle = stripVietnameseDiacritics(filters.subject || '');
  const gradeNeedle = String(filters.grade ?? '').trim();
  const topicNeedle = stripVietnameseDiacritics(filters.topic || '');
  const typeNeedle = String(filters.qtype ?? '').trim() ? normalizeAnalyticsType(filters.qtype) : '';
  const hasLevel = filters.level !== '' && filters.level !== null && filters.level !== undefined;
  const levelNeedle = hasLevel ? Number(filters.level) : null;

  return list.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const q = item.question && typeof item.question === 'object' ? item.question : {};
    const subject = item.subject || q.subject || '';
    const grade = String(item.grade ?? q.grade ?? '').trim();
    const topic = item.topic || q.topic || '';
    const qtype = normalizeAnalyticsType(item.qtype || q.type || 'mcq');
    const level = item.level != null ? Number(item.level) : Number(q.level ?? 0);

    if (subjectNeedle && stripVietnameseDiacritics(subject) !== subjectNeedle) return false;
    if (gradeNeedle && grade !== gradeNeedle) return false;
    if (topicNeedle && stripVietnameseDiacritics(topic) !== topicNeedle) return false;
    if (typeNeedle && qtype !== typeNeedle) return false;
    if (hasLevel && Number.isFinite(levelNeedle) && level !== levelNeedle) return false;

    if (qNeedle) {
      const snap = q.passageSnapshot && typeof q.passageSnapshot === 'object' ? q.passageSnapshot : null;
      const passageText = typeof q.passage === 'string' ? q.passage : '';
      const haystack = stripVietnameseDiacritics(
        [
          item.topic,
          subject,
          grade,
          q.stem,
          q.richDoc ? documentPlain(q.richDoc) : '',
          q.topic,
          q.choiceGroup || q.track || item.choiceGroup || '',
          q.explanation,
          q.explanationDoc ? documentPlain(q.explanationDoc) : '',
          ...(Array.isArray(q.solutionSteps) ? q.solutionSteps : []),
          q.solutionStepsDoc
            ? (Array.isArray(q.solutionStepsDoc)
                ? q.solutionStepsDoc.map((d) => (d ? documentPlain(d) : '')).join(' ')
                : documentPlain(q.solutionStepsDoc))
            : '',
          q.passageTitle,
          q.passageLead,
          q.passageText,
          passageText,
          q.passageRichDoc ? documentPlain(q.passageRichDoc) : '',
          snap?.title,
          snap?.lead,
          snap?.text,
          snap?.richDoc ? documentPlain(snap.richDoc) : '',
          ...(Array.isArray(q.options) ? q.options : []),
          ...(Array.isArray(q.optionDocs) ? q.optionDocs.map((d) => (d ? documentPlain(d) : '')) : []),
          ...(Array.isArray(q.rubric)
            ? q.rubric.flatMap((r) => [r?.text, r?.richDoc ? documentPlain(r.richDoc) : ''])
            : []),
          ...(Array.isArray(item.tags) ? item.tags : []),
        ]
          .filter(Boolean)
          .join(' '),
      );
      const parts = qNeedle.split(/\s+/).filter(Boolean);
      if (!parts.every((part) => haystack.includes(part))) return false;
    }
    return true;
  });
}

function normalizeAnalyticsType(rawType) {
  const raw = String(rawType || 'mcq').trim().toLowerCase();
  return (
    {
      mcq: 'mcq',
      multiple_choice: 'mcq',
      truefalse: 'truefalse',
      true_false: 'truefalse',
      short: 'short',
      short_answer: 'short',
      essay: 'essay',
    }[raw] || 'mcq'
  );
}

function normalizeMatrixTopicKey(rawTopic) {
  const raw = String(rawTopic || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
  return raw.replace(MATRIX_POINT_SUFFIX_RE, '').trim() || raw;
}

function resolveQuestionChoiceGroups(questions, matrixRows) {
  const groupsByCell = new Map();
  const groupsByPair = new Map();
  const groupsByTopic = new Map();
  const cellQuota = new Map();
  const pairQuota = new Map();
  const topicQuota = new Map();

  const incQuota = (store, key, grpKey, n) => {
    let bucket = store.get(key);
    if (!bucket) {
      bucket = new Map();
      store.set(key, bucket);
    }
    bucket.set(grpKey, (bucket.get(grpKey) || 0) + n);
  };
  const consumeQuota = (topic, qtype, level, grpKey, includeCell = true) => {
    if (includeCell) {
      const cq = cellQuota.get(`${topic}\0${qtype}\0${level}`);
      if (cq && (cq.get(grpKey) || 0) > 0) cq.set(grpKey, cq.get(grpKey) - 1);
    }
    const pq = pairQuota.get(`${topic}\0${qtype}`);
    if (pq && (pq.get(grpKey) || 0) > 0) pq.set(grpKey, pq.get(grpKey) - 1);
    const tq = topicQuota.get(topic);
    if (tq && (tq.get(grpKey) || 0) > 0) tq.set(grpKey, tq.get(grpKey) - 1);
  };

  for (const row of Array.isArray(matrixRows) ? matrixRows : []) {
    if (!row || typeof row !== 'object') continue;
    const topic = normalizeMatrixTopicKey(row.topic);
    const targets = Array.isArray(row.targets) ? row.targets : null;
    if (!topic || !targets) continue;
    const qtype = normalizeAnalyticsType(row.type);
    const group = String(row.choiceGroup || row.track || '').normalize('NFC').trim();
    const groupKey = group.toLocaleLowerCase('vi-VN');
    for (let lvl = 0; lvl < Math.min(4, targets.length); lvl += 1) {
      const cnt = targets[lvl];
      if (Number.isInteger(cnt) && cnt > 0) {
        const cellKey = `${topic}\0${qtype}\0${lvl}`;
        const pairKey = `${topic}\0${qtype}`;
        if (!groupsByCell.has(cellKey)) groupsByCell.set(cellKey, new Map());
        groupsByCell.get(cellKey).set(groupKey, group);
        if (!groupsByPair.has(pairKey)) groupsByPair.set(pairKey, new Map());
        groupsByPair.get(pairKey).set(groupKey, group);
        if (!groupsByTopic.has(topic)) groupsByTopic.set(topic, new Map());
        groupsByTopic.get(topic).set(groupKey, group);
        incQuota(cellQuota, cellKey, groupKey, cnt);
        incQuota(pairQuota, pairKey, groupKey, cnt);
        incQuota(topicQuota, topic, groupKey, cnt);
      }
    }
  }

  const qList = Array.isArray(questions) ? questions : [];
  const result = new Array(qList.length).fill('');
  const unresolved = [];

  qList.forEach((q, idx) => {
    const direct = String(q?.choiceGroup || q?.track || '').normalize('NFC').trim();
    const topic = normalizeMatrixTopicKey(q?.topic || q?.chapter);
    const qtype = normalizeAnalyticsType(q?.type);
    const lvl = Number.isInteger(q?.level) && q.level >= 0 && q.level <= 3 ? q.level : 0;
    if (direct) {
      result[idx] = direct;
      if (topic) consumeQuota(topic, qtype, lvl, direct.toLocaleLowerCase('vi-VN'), true);
    } else if (topic) {
      unresolved.push({idx, topic, qtype, lvl});
    }
  });

  const stillUnresolved = [];
  for (const entry of unresolved) {
    const {idx, topic, qtype, lvl} = entry;
    const cellKey = `${topic}\0${qtype}\0${lvl}`;
    const candidates = groupsByCell.get(cellKey);
    if (candidates && candidates.size === 1) {
      const [gKey, gVal] = candidates.entries().next().value;
      result[idx] = gVal;
      consumeQuota(topic, qtype, lvl, gKey, true);
    } else if (candidates && candidates.size >= 2) {
      const cq = cellQuota.get(cellKey);
      const pq = pairQuota.get(`${topic}\0${qtype}`);
      let chosenKey = null;
      if (cq) {
        for (const [k, rem] of cq.entries()) {
          if (rem > 0 && (pq?.get(k) || 0) > 0) {
            chosenKey = k;
            break;
          }
        }
        if (chosenKey === null) {
          for (const [k, rem] of cq.entries()) {
            if (rem > 0) {
              chosenKey = k;
              break;
            }
          }
        }
      }
      if (chosenKey !== null) {
        result[idx] = candidates.get(chosenKey) || '';
        consumeQuota(topic, qtype, lvl, chosenKey, true);
      }
    } else {
      stillUnresolved.push(entry);
    }
  }

  const fallbackTopicOnly = [];
  for (const entry of stillUnresolved) {
    const {idx, topic, qtype, lvl} = entry;
    const pairKey = `${topic}\0${qtype}`;
    const candidates = groupsByPair.get(pairKey);
    if (candidates && candidates.size === 1) {
      const [gKey, gVal] = candidates.entries().next().value;
      result[idx] = gVal;
      consumeQuota(topic, qtype, lvl, gKey, false);
    } else if (candidates && candidates.size >= 2) {
      const pq = pairQuota.get(pairKey);
      let chosenKey = null;
      if (pq) {
        for (const [k, rem] of pq.entries()) {
          if (rem > 0) {
            chosenKey = k;
            break;
          }
        }
      }
      if (chosenKey !== null) {
        result[idx] = candidates.get(chosenKey) || '';
        consumeQuota(topic, qtype, lvl, chosenKey, false);
      }
    } else {
      fallbackTopicOnly.push(entry);
    }
  }

  for (const {idx, topic} of fallbackTopicOnly) {
    const candidates = groupsByTopic.get(topic);
    if (candidates && candidates.size === 1) {
      result[idx] = candidates.values().next().value;
    }
  }

  return result;
}

function mcqSelectedIndex(question) {
  const ans = question?.answer;
  if (typeof ans === 'boolean') return null;
  if (Number.isInteger(ans) && ans >= 0 && ans < MCQ_LETTERS.length) return ans;
  if (typeof ans === 'number' && Number.isFinite(ans) && Number.isInteger(ans) && ans >= 0 && ans < MCQ_LETTERS.length) {
    return ans;
  }
  if (typeof ans === 'string') {
    const clean = ans.trim().toUpperCase();
    if (clean.length === 1 && MCQ_LETTERS.includes(clean)) {
      return MCQ_LETTERS.indexOf(clean);
    }
  }
  return null;
}

export function computeClientAnalyticsSummary(exam) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const totalQuestions = questions.length;
  const targetPoints = 10;
  const examMinutes = Number(exam?.minutes) > 0 ? Number(exam.minutes) : 45;

  const choiceGroups = resolveQuestionChoiceGroups(questions, exam?.matrix);
  const groupKeys = choiceGroups.map((g) => g.normalize('NFC').toLocaleLowerCase('vi-VN'));
  const trackStats = new Map();
  questions.forEach((q, idx) => {
    const grpKey = groupKeys[idx];
    if (!grpKey) return;
    const cur = trackStats.get(grpKey) || {points: 0, count: 0, display: choiceGroups[idx]};
    cur.points += questionPoints(q);
    cur.count += 1;
    if (!cur.display && choiceGroups[idx]) cur.display = choiceGroups[idx];
    trackStats.set(grpKey, cur);
  });
  let primaryTrackKey = null;
  let primaryTrackDisplay = null;
  let bestScore = [-1, -1];
  for (const [grpKey, stat] of trackStats.entries()) {
    const roundedPts = Math.round(stat.points * 10000);
    if (roundedPts > bestScore[0] || (roundedPts === bestScore[0] && stat.count > bestScore[1])) {
      bestScore = [roundedPts, stat.count];
      primaryTrackKey = grpKey;
      primaryTrackDisplay = stat.display || null;
    }
  }

  let effectiveCount = 0;
  let effectivePointsRaw = 0;
  let estimatedMinutesRaw = 0;
  let approvedCount = 0;

  const levelCounts = [0, 0, 0, 0];
  const levelPoints = [0, 0, 0, 0];
  const typeBuckets = new Map();
  const answerCounts = {A: 0, B: 0, C: 0, D: 0};
  const mcqAnswers = [];
  const issues = [];
  const tokenSets = [];

  questions.forEach((q, idx) => {
    const qType = normalizeAnalyticsType(q?.type);
    const qPts = questionPoints(q);
    const lvl = Number.isInteger(q?.level) && q.level >= 0 && q.level <= 3 ? q.level : 0;
    const grpKey = groupKeys[idx];
    const isEffective = !grpKey || grpKey === primaryTrackKey;

    if (isEffective) {
      effectiveCount += 1;
      effectivePointsRaw += qPts;
      estimatedMinutesRaw += ESTIMATED_MINUTES_BY_TYPE_LEVEL[qType]?.[lvl] ?? ESTIMATED_MINUTES_BY_TYPE[qType] ?? 2;
      levelCounts[lvl] += 1;
      levelPoints[lvl] += qPts;

      if (!typeBuckets.has(qType)) {
        typeBuckets.set(qType, {type: qType, label: QUESTION_TYPES[qType] || qType, count: 0, points: 0});
      }
      const bucket = typeBuckets.get(qType);
      bucket.count += 1;
      bucket.points = round2(bucket.points + qPts);
    }

    if (isApproved(q)) approvedCount += 1;

    const stemText =
      String(q?.stem || '').trim() || (q?.richDoc ? documentPlain(q.richDoc).trim() : '');
    const hasStemContent = hasQuestionContent(q);
    tokenSets.push(normalizedTokens(stemText));

    if (!hasStemContent || /^nhập nội dung câu hỏi/i.test(stemText)) {
      issues.push({
        severity: 'error',
        code: 'empty_stem',
        message: `Câu ${idx + 1} chưa có nội dung thân câu hoàn chỉnh.`,
        questionIndex: idx,
      });
    }

    if (qType === 'mcq') {
      const opts = Array.isArray(q?.options) ? q.options : [];
      const optDocs = Array.isArray(q?.optionDocs) ? q.optionDocs : [];
      const optCount = Math.max(opts.length, optDocs.length);
      for (const letter of MCQ_LETTERS.slice(4, Math.min(MCQ_LETTERS.length, optCount))) {
        if (!Object.prototype.hasOwnProperty.call(answerCounts, letter)) {
          answerCounts[letter] = 0;
        }
      }
      const optTextAt = (oIdx) => {
        const plain = String(opts[oIdx] || '').trim();
        if (plain) return plain;
        return optDocs[oIdx] ? documentPlain(optDocs[oIdx]).trim() : '';
      };
      const filled = [];
      for (let oIdx = 0; oIdx < optCount; oIdx += 1) {
        const val = optTextAt(oIdx);
        if (val || hasRichDocContent(optDocs[oIdx])) filled.push(val || `__rich_${oIdx}`);
      }
      const expectedOpts = optCount ? Math.max(2, Math.min(MCQ_LETTERS.length, optCount)) : 4;
      if (filled.length < expectedOpts) {
        issues.push({
          severity: 'warning',
          code: 'incomplete_options',
          message: `Câu ${idx + 1} mới có ${filled.length}/${expectedOpts} phương án trả lời.`,
          questionIndex: idx,
        });
      } else {
        const uniqueOpts = new Set(filled.map((option) => option.normalize('NFC').replace(/\s+/gu, ' ')));
        if (uniqueOpts.size < filled.length) {
          issues.push({
            severity: 'warning',
            code: 'duplicate_options',
            message: `Câu ${idx + 1} có phương án bị trùng nội dung.`,
            questionIndex: idx,
          });
        }
      }
      const selectedIdx = mcqSelectedIndex(q);
      if (q?.answerKnown !== false) {
        if (selectedIdx === null || optCount < 2 || selectedIdx >= optCount) {
          issues.push({
            severity: 'error',
            code: 'missing_answer',
            message: `Câu ${idx + 1} chưa có đáp án đúng.`,
            questionIndex: idx,
          });
        } else {
          const selectedOptText = optTextAt(selectedIdx);
          const letter = MCQ_LETTERS[selectedIdx];
          if (!selectedOptText && !hasRichDocContent(optDocs[selectedIdx])) {
            issues.push({
              severity: 'error',
              code: 'empty_selected_option',
              message: `Câu ${idx + 1} đang chọn đáp án ${letter} nhưng nội dung phương án đó còn trống.`,
              questionIndex: idx,
            });
          }
          if (!Object.prototype.hasOwnProperty.call(answerCounts, letter)) {
            answerCounts[letter] = 0;
          }
          answerCounts[letter] += 1;
          mcqAnswers.push({letter, index: idx});
        }
      }
    } else if (q?.answerKnown !== false) {
      if (qType === 'truefalse') {
        const tf = Array.isArray(q?.truthValues) ? q.truthValues : null;
        if (!tf || tf.length !== 4 || tf.some((v) => typeof v !== 'boolean')) {
          issues.push({
            severity: 'error',
            code: 'missing_answer',
            message: `Câu ${idx + 1} chưa đủ 4 đáp án Đúng / Sai.`,
            questionIndex: idx,
          });
        }
      } else if (qType === 'short') {
        const hasShort =
          String(q?.answerText ?? '').trim() !== '' ||
          (q?.answer !== null && q?.answer !== undefined && typeof q?.answer !== 'boolean' && String(q.answer).trim() !== '');
        if (!hasShort) {
          issues.push({
            severity: 'error',
            code: 'missing_answer',
            message: `Câu ${idx + 1} chưa có đáp án trả lời ngắn.`,
            questionIndex: idx,
          });
        }
      }
    }

    if (q?.answerKnown === false) {
      issues.push({
        severity: 'warning',
        code: 'unconfirmed_answer',
        message: `Câu ${idx + 1} chưa xác nhận đáp án đúng.`,
        questionIndex: idx,
      });
    }

    if (q?.check?.status === 'review' && q.check.version === q.v) {
      issues.push({
        severity: 'warning',
        code: 'needs_review',
        message: `Câu ${idx + 1} đang có cảnh báo cần rà soát lại.`,
        questionIndex: idx,
      });
    }

    const hasSolutionSteps =
      (Array.isArray(q?.solutionSteps) && q.solutionSteps.some((s) => String(s || '').trim())) ||
      (Array.isArray(q?.solutionStepsDoc)
        ? q.solutionStepsDoc.some((d) => hasRichDocContent(d))
        : hasRichDocContent(q?.solutionStepsDoc));
    if (!String(q?.explanation || '').trim() && !hasRichDocContent(q?.explanationDoc) && !hasSolutionSteps) {
      issues.push({
        severity: 'info',
        code: 'missing_explanation',
        message: `Câu ${idx + 1} chưa có lời giải hoặc giải thích cho giáo viên.`,
        questionIndex: idx,
      });
    }
  });

  const totalPoints = round2(effectivePointsRaw);
  const pointsDelta = round2(totalPoints - targetPoints);
  const estimatedMinutes = Math.round(estimatedMinutesRaw);

  if (totalQuestions === 0) {
    issues.push({
      severity: 'error',
      code: 'empty_exam',
      message: 'Đề thi chưa có câu hỏi nào.',
      questionIndex: null,
    });
  } else if (totalPoints > 0 && Math.abs(pointsDelta) > 0.01) {
    issues.push({
      severity: 'warning',
      code: 'points_mismatch',
      message: `Tổng điểm hiện tại là ${formatViNumber(totalPoints, 2)} điểm (lệch ${pointsDelta > 0 ? '+' : ''}${formatViNumber(pointsDelta, 2)} so với thang ${formatViNumber(targetPoints, 2)} điểm).`,
      questionIndex: null,
    });
  }

  let maxStreak = 0;
  let curStreak = 0;
  let prevLetter = null;
  let curRun = [];
  let streakQuestions = [];
  for (const entry of mcqAnswers) {
    if (entry.letter === prevLetter) {
      curStreak += 1;
      curRun.push(entry.index);
    } else {
      prevLetter = entry.letter;
      curStreak = 1;
      curRun = [entry.index];
    }
    if (curStreak > maxStreak) {
      maxStreak = curStreak;
      streakQuestions = [...curRun];
    }
  }

  const totalMcq = mcqAnswers.length;
  const maxLetterCount = Math.max(...Object.values(answerCounts));
  const imbalanced = totalMcq >= 4 && (maxLetterCount / totalMcq > 0.5 || maxStreak >= 4);

  if (imbalanced) {
    issues.push({
      severity: 'info',
      code: 'answer_imbalance',
      message:
        maxStreak >= 4
          ? `Có chuỗi ${maxStreak} câu trắc nghiệm liên tiếp trùng một đáp án.`
          : `Phân bố đáp án ${Object.keys(answerCounts).join('/')} đang lệch nhiều về một lựa chọn.`,
      questionIndex: streakQuestions[0] ?? null,
    });
  }

  const duplicates = [];
  for (let i = 0; i < totalQuestions; i += 1) {
    if (tokenSets[i].size < 3) continue;
    for (let j = i + 1; j < totalQuestions; j += 1) {
      if (tokenSets[j].size < 3) continue;
      const sim = jaccardSimilarity(tokenSets[i], tokenSets[j]);
      if (sim >= 0.72) {
        const rounded = round2(sim);
        duplicates.push({q1Index: i, q2Index: j, similarity: rounded});
        issues.push({
          severity: 'warning',
          code: 'duplicate_question',
          message: `Câu ${i + 1} và Câu ${j + 1} có nội dung tương đồng cao (${Math.round(rounded * 100)}%).`,
          questionIndex: j,
        });
      }
    }
  }

  const levelDistribution = LEVELS.map((label, level) => ({
    level,
    label,
    count: levelCounts[level],
    points: round2(levelPoints[level]),
    percent: effectiveCount ? Math.round((levelCounts[level] / effectiveCount) * 1000) / 10 : 0,
  }));

  const typeDistribution = [...typeBuckets.values()];

  let readinessScore = 0;
  if (totalQuestions > 0) {
    const errorCount = issues.filter((it) => it.severity === 'error').length;
    const warnCount = issues.filter((it) => it.severity === 'warning').length;
    const unapprovedRatio = (totalQuestions - approvedCount) / totalQuestions;
    readinessScore = Math.max(
      0,
      Math.min(100, Math.round(100 - errorCount * 16 - warnCount * 6 - unapprovedRatio * 18)),
    );
  }

  const examDocs = Array.isArray(exam?.docs) ? exam.docs : [];
  const docMap = new Map(examDocs.filter((d) => d?.id).map((d) => [d.id, d]));
  const bySourceMap = new Map();
  const uncitedQuestions = [];
  let citedQuestions = 0;
  questions.forEach((q, idx) => {
    if (!q) return;
    const docId = String(q?.source?.docId || '').trim();
    const doc = docId ? docMap.get(docId) : null;
    const quote = String(q?.source?.quote || '').trim();
    const isCited = Boolean(doc || (docId && examDocs.length === 0) || (docId && quote));
    if (isCited) {
      citedQuestions += 1;
      const key = doc?.id || docId || '_attached';
      const entry = bySourceMap.get(key) || {
        docId: doc?.id || docId || '',
        name: doc?.name || q?.source?.location || 'Nguồn đính kèm',
        count: 0,
        questionNumbers: [],
      };
      entry.count += 1;
      entry.questionNumbers.push(idx + 1);
      bySourceMap.set(key, entry);
    } else {
      uncitedQuestions.push({
        questionId: q.id || '',
        questionNumber: idx + 1,
        questionIndex: idx,
        topic: q.topic || '',
        message: `Câu ${idx + 1} chưa gắn tài liệu nguồn trích dẫn.`,
      });
    }
  });
  const sourceCoverage = {
    totalQuestions,
    citedQuestions,
    uncitedCount: uncitedQuestions.length,
    coveragePercent: totalQuestions ? Math.round((citedQuestions / totalQuestions) * 100) : 0,
    bySource: [...bySourceMap.values()],
    uncitedQuestions,
    docsCount: examDocs.length,
  };

  const rawMatrixList = Array.isArray(exam?.matrix) ? exam.matrix : [];
  let effectiveMatrixTrackKey = primaryTrackKey;
  let activeChoiceGroup = primaryTrackDisplay;
  if (effectiveMatrixTrackKey === null && rawMatrixList.length) {
    const matrixTrackStats = new Map();
    for (const row of rawMatrixList) {
      if (!row || typeof row !== 'object') continue;
      const rgRaw = String(row.choiceGroup || row.track || '').normalize('NFC').trim();
      const rgKey = rgRaw.toLocaleLowerCase('vi-VN');
      if (!rgKey || !Array.isArray(row.targets)) continue;
      let rowCnt = 0;
      let rowPts = 0;
      const fallbackPts = questionPoints(row);
      for (let lv = 0; lv < Math.min(4, row.targets.length); lv += 1) {
        const cnt = row.targets[lv];
        if (!Number.isInteger(cnt) || cnt <= 0) continue;
        rowCnt += cnt;
        const lvQ4 = Array.isArray(row.pointsByLevelQ4) ? row.pointsByLevelQ4[lv] : null;
        const lvDec = Array.isArray(row.pointsByLevel) ? row.pointsByLevel[lv] : null;
        const perQ =
          lvQ4 != null && Number.isFinite(Number(lvQ4))
            ? Number(lvQ4) / 4
            : lvDec != null && Number.isFinite(Number(lvDec))
              ? Number(lvDec)
              : fallbackPts;
        rowPts += perQ * cnt;
      }
      const prev = matrixTrackStats.get(rgKey) || {points: 0, count: 0, display: rgRaw};
      prev.points += rowPts;
      prev.count += rowCnt;
      if (!prev.display && rgRaw) prev.display = rgRaw;
      matrixTrackStats.set(rgKey, prev);
    }
    let bestMatrixScore = [-1, -1];
    for (const [rgKey, stat] of matrixTrackStats.entries()) {
      const roundedPts = Math.round(stat.points * 10000);
      if (
        roundedPts > bestMatrixScore[0] ||
        (roundedPts === bestMatrixScore[0] && stat.count > bestMatrixScore[1])
      ) {
        bestMatrixScore = [roundedPts, stat.count];
        effectiveMatrixTrackKey = rgKey;
        activeChoiceGroup = stat.display || null;
      }
    }
  }

  const effectiveMatrixInputRows = rawMatrixList
    .filter((row) => {
      if (!row || typeof row !== 'object') return false;
      const rgKey = String(row.choiceGroup || row.track || '')
        .normalize('NFC')
        .trim()
        .toLocaleLowerCase('vi-VN');
      return !rgKey || rgKey === effectiveMatrixTrackKey;
    })
    .map((row) => ({
      ...row,
      topic: String(row.topic || '').normalize('NFC'),
      ...(row.type ? {type: normalizeAnalyticsType(row.type)} : {}),
      ...(row.choiceGroup || row.track
        ? {choiceGroup: String(row.choiceGroup || row.track || '').normalize('NFC').trim()}
        : {}),
    }));

  const effectiveQuestionSnapshots = [];
  questions.forEach((q, idx) => {
    if (!q || typeof q !== 'object') return;
    const grpKey = groupKeys[idx];
    if (grpKey && grpKey !== primaryTrackKey) return;
    effectiveQuestionSnapshots.push({
      ...q,
      type: normalizeAnalyticsType(q.type),
      topic: String(q.topic || q.chapter || '').normalize('NFC'),
      ...(choiceGroups[idx] ? {choiceGroup: choiceGroups[idx]} : {}),
    });
  });

  const matrixRows = effectiveMatrixInputRows.length
    ? matrix({...(exam || {}), matrix: effectiveMatrixInputRows, questions: effectiveQuestionSnapshots})
    : [];
  const hasMatrix = matrixRows.length > 0;
  const mbLevels = LEVELS.map((label, level) => {
    const target = matrixRows.reduce(
      (sum, row) => sum + (Number(row?.cells?.[level]?.target ?? row?.targets?.[level]) || 0),
      0,
    );
    const actual = levelCounts[level] || 0;
    return {
      level,
      short: LEVEL_SHORT[level] || String(level),
      label,
      actual,
      target,
      delta: actual - target,
    };
  });
  const mbWarnings = [];
  if (hasMatrix) {
    mbLevels.forEach((lv) => {
      if (lv.delta !== 0) {
        mbWarnings.push({
          severity: 'warning',
          message:
            lv.delta > 0
              ? `Mức ${lv.label} đang dư ${lv.delta} câu so với ma trận (${lv.actual}/${lv.target}).`
              : `Mức ${lv.label} đang thiếu ${Math.abs(lv.delta)} câu so với ma trận (${lv.actual}/${lv.target}).`,
        });
      }
    });
  }
  const mbRows = matrixRows.map((row) => {
    const target = (row.cells || []).reduce((s, cell) => s + (Number(cell?.target) || 0), 0);
    const actual = (row.cells || []).reduce((s, cell) => s + (Number(cell?.actual) || 0), 0);
    const rowGroup = String(row.choiceGroup || row.track || '').normalize('NFC').trim();
    return {
      topic: String(row.topic || 'Chủ đề').normalize('NFC'),
      ...(rowGroup ? {choiceGroup: rowGroup} : {}),
      actual,
      target,
      delta: actual - target,
    };
  });
  const matrixBalance = {
    hasMatrix,
    balanced: hasMatrix ? mbLevels.every((lv) => lv.delta === 0) && mbRows.every((r) => r.delta === 0) : null,
    activeChoiceGroup,
    effectiveQuestions: effectiveCount,
    levels: mbLevels,
    rows: mbRows,
    warnings: mbWarnings,
  };

  return {
    readinessScore,
    totalQuestions,
    effectiveQuestions: effectiveCount,
    activeChoiceGroup,
    totalPoints,
    targetPoints,
    pointsDelta,
    estimatedMinutes,
    examMinutes,
    approvedCount,
    levelDistribution,
    typeDistribution,
    answerDistribution: {
      ...answerCounts,
      totalMcq,
      maxStreak,
      imbalanced,
      streakQuestions,
    },
    sourceCoverage,
    matrixBalance,
    duplicates,
    issues,
  };
}

export function reorderQuestionsByIds(questions, draggedId, targetId, position = 'before') {
  if (!Array.isArray(questions)) return [];
  const next = [...questions];
  if (!draggedId || !targetId || draggedId === targetId) return next;
  const fromIdx = next.findIndex((q) => q && q.id === draggedId);
  const targetIdx = next.findIndex((q) => q && q.id === targetId);
  if (fromIdx < 0 || targetIdx < 0) return next;
  const [moved] = next.splice(fromIdx, 1);
  const adjustedTarget = next.findIndex((q) => q && q.id === targetId);
  const insertAt = position === 'after' ? adjustedTarget + 1 : adjustedTarget;
  next.splice(insertAt, 0, moved);
  return next;
}

function normalizeSelectedIdSet(selectedIds) {
  if (selectedIds instanceof Set) return selectedIds;
  if (Array.isArray(selectedIds)) return new Set(selectedIds.filter(Boolean).map(String));
  return bankSelectedIds;
}

export function resolveSelectedBankIds(selectedIds, availableItems = null) {
  const unique = [];
  const seen = new Set();
  for (const raw of selectedIds || []) {
    const id = raw == null ? '' : String(raw).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  if (!Array.isArray(availableItems)) return unique;
  const availableSet = new Set(availableItems.map((it) => it?.id).filter(Boolean));
  return unique.filter((id) => availableSet.has(id));
}

function normBankStemKey(text) {
  return String(text || '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('vi-VN');
}

function bankStemKeyFromQuestion(q) {
  if (!q || typeof q !== 'object') return '';
  const raw = String(q.stem || '').trim() || (q.richDoc ? documentPlain(q.richDoc) : '');
  return normBankStemKey(raw);
}

function resolvePassageViewData(q, item = null) {
  const snap = q?.passageSnapshot && typeof q.passageSnapshot === 'object' ? q.passageSnapshot : null;
  const title = String(snap?.title || q?.passageTitle || q?.groupTitle || '').trim();
  const lead = String(snap?.lead || q?.passageLead || q?.groupLead || q?.lead || '').trim();
  const text = String(
    snap?.text || q?.passageText || (typeof q?.passage === 'string' ? q.passage : '') || item?.passage || '',
  ).trim();
  const richDoc =
    snap?.richDoc || q?.passageRichDoc || (q?.passage && typeof q.passage === 'object' ? q.passage : null) || null;
  const audio = snap?.audio || q?.passageAudio || null;
  const hasContent = Boolean(title || lead || text || hasRichDocContent(richDoc) || audio);
  return {hasContent, title, lead, text, richDoc, audio};
}

function renderBankPassageHTML(q, item = null) {
  const p = resolvePassageViewData(q, item);
  if (!p.hasContent) return '';
  const bodyHtml = renderBankRichFieldHTML(p.text, p.richDoc);
  const titleHtml = p.title ? `<div class="qbank-passage-title"><b>${esc(p.title)}</b></div>` : '';
  const leadHtml = p.lead ? `<div class="qbank-passage-lead">${richTextHTML(p.lead)}</div>` : '';
  const audioHtml = p.audio
    ? `<div class="qbank-passage-audio">Audio: ${esc(p.audio.title || p.audio.filename || 'Tệp nghe đính kèm')}</div>`
    : '';
  return `<div class="qbank-passage read-formula">${titleHtml}${leadHtml}${bodyHtml}${audioHtml}</div>`;
}

function renderBankSolutionStepsHTML(q) {
  const doc = q?.solutionStepsDoc;
  if (Array.isArray(doc)) {
    const items = doc
      .map((stepDoc, idx) => {
        if (!hasRichDocContent(stepDoc)) return '';
        return `<li>${renderBankRichFieldHTML(q?.solutionSteps?.[idx] || '', stepDoc)}</li>`;
      })
      .filter(Boolean);
    if (items.length) return `<ol class="qbank-solution-steps">${items.join('')}</ol>`;
  } else if (hasRichDocContent(doc)) {
    return `<div class="qbank-solution-steps read-formula">${renderRichDocument(doc)}</div>`;
  }
  if (Array.isArray(q?.solutionSteps) && q.solutionSteps.some((s) => String(s || '').trim())) {
    return `<ol class="qbank-solution-steps">${q.solutionSteps
      .filter((s) => String(s || '').trim())
      .map((s) => `<li>${richTextHTML(s)}</li>`)
      .join('')}</ol>`;
  }
  return '';
}

function collectVisibleBankOptions(q) {
  const rawOpts = Array.isArray(q?.options) ? q.options : [];
  const rawOptDocs = Array.isArray(q?.optionDocs) ? q.optionDocs : [];
  const len = Math.max(rawOpts.length, rawOptDocs.length);
  const out = [];
  for (let idx = 0; idx < len; idx += 1) {
    const optText = String(rawOpts[idx] ?? '');
    const optDoc = rawOptDocs[idx] || null;
    if (optText.trim() || hasRichDocContent(optDoc)) {
      out.push({idx, text: optText, doc: optDoc, html: renderBankRichFieldHTML(optText, optDoc)});
    }
  }
  return out;
}

export function renderQuestionBankItemsHTML(
  items,
  selectedIds = bankSelectedIds,
  currentExam = activeCtx?.exam?.()
) {
  const list = Array.isArray(items) ? items : [];
  const selectedSet = normalizeSelectedIdSet(selectedIds);
  if (!list.length) {
    return '<div class="qbank-empty">Chưa có câu hỏi nào khớp bộ lọc. Bấm biểu tượng <b>★</b> trên câu hỏi hoặc <b>★ Lưu cả đề vào kho</b> để tái sử dụng nhanh.</div>';
  }
  const examStemOrd = new Map();
  const examQuestions = Array.isArray(currentExam?.questions) ? currentExam.questions : [];
  examQuestions.forEach((eq, idx) => {
    const k = bankStemKeyFromQuestion(eq);
    if (k.length >= 6 && !examStemOrd.has(k)) {
      examStemOrd.set(k, idx + 1);
    }
  });
  return list
    .map((item) => {
      const q = item.question && typeof item.question === 'object' ? item.question : {};
      const qType = normalizeAnalyticsType(item.qtype || q.type || 'mcq');
      const typeLabel = QUESTION_TYPES[qType] || qType;
      const lvl = Number.isInteger(item.level) ? item.level : Number(q.level ?? 0);
      const levelLabel = LEVELS[lvl] || LEVELS[0];
      const exactPts =
        item.points_real ??
        (item.points != null && item.points !== '' ? item.points : null) ??
        (q.points != null && q.points !== '' ? q.points : null);
      const pts =
        exactPts != null && Number.isFinite(Number(exactPts))
          ? Number(exactPts)
          : questionPoints(item) || questionPoints(q);
      const subject = item.subject || q.subject || 'Chưa rõ môn';
      const rawGrade = String(item.grade || q.grade || '').trim();
      const grade = rawGrade ? `Lớp ${rawGrade}` : '';
      const topic = String(item.topic || q.topic || '').normalize('NFC');
      const choiceGroup = String(q.choiceGroup || q.track || item.choiceGroup || '').normalize('NFC').trim();
      const normTagKey = (v) => String(v || '').trim().replace(/^#/, '').toLocaleLowerCase('vi-VN');
      const seenTagKeys = new Set([subject, rawGrade, grade, topic].map(normTagKey).filter(Boolean));
      const tags = (Array.isArray(item.tags) ? item.tags : [])
        .filter((t) => {
          const key = normTagKey(t);
          if (!key || seenTagKeys.has(key)) return false;
          seenTagKeys.add(key);
          return true;
        })
        .slice(0, 5);
      const visibleOpts = collectVisibleBankOptions(q);
      const passageHTML = renderBankPassageHTML(q, item);
      const stepsHTML = q?.solutionStepsDoc || (Array.isArray(q?.solutionSteps) && q.solutionSteps.length)
        ? renderBankSolutionStepsHTML(q)
        : '';
      const thumbImg = Array.isArray(q.images)
        ? q.images.find((im) => typeof im?.data === 'string' && SAFE_CELL_IMAGE_RE.test(im.data))
        : null;
      const itemId = String(item.id ?? '');
      const isSelected = Boolean(itemId && selectedSet.has(itemId));
      const selectLabel = `Chọn câu hỏi ${topic || subject || itemId}`;
      const qStemKey = bankStemKeyFromQuestion(q) || normBankStemKey(item?.stem || '');
      const inExamOrd = qStemKey.length >= 6 ? examStemOrd.get(qStemKey) || 0 : 0;
      return `<article class="qbank-card${isSelected ? ' is-selected' : ''}" data-bank-id="${esc(itemId)}">
        <div class="qbank-card-head">
          <div class="qbank-card-lead">
            <label class="qbank-select-label" title="Chọn câu để thao tác theo lô">
              <input type="checkbox" class="qbank-select" data-bank-select="${esc(itemId)}" value="${esc(itemId)}" aria-label="${esc(selectLabel)}" ${isSelected ? 'checked' : ''}>
            </label>
            <div class="qbank-meta">
              <span class="qbank-badge qbank-badge-subject">${esc(subject)}${grade ? ' · ' + esc(grade) : ''}</span>
              <span class="qbank-badge qbank-badge-type">${esc(typeLabel)}</span>
              <span class="qbank-badge qbank-badge-level" data-level="${lvl}">${esc(levelLabel)}</span>
              ${choiceGroup ? `<span class="qbank-badge qbank-badge-track">${esc(choiceGroup)}</span>` : ''}
              ${pts ? `<span class="qbank-badge">${esc(formatViNumber(pts))} điểm</span>` : ''}
              ${inExamOrd ? `<span class="qbank-badge qbank-badge-in-exam" data-in-exam-ordinal="${inExamOrd}">Đã có trong đề (Câu ${inExamOrd})</span>` : ''}
            </div>
          </div>
          <div class="qbank-card-actions">
            <button type="button" class="tiny-btn qb-preview-btn" data-action="preview-bank-item" data-id="${esc(itemId)}">Xem nhanh</button>
            <button type="button" class="primary qbank-insert-btn" data-action="insert-from-bank" data-id="${esc(itemId)}">＋ Chèn vào đề</button>
            <button type="button" class="danger tiny-btn" data-action="delete-bank-item" data-id="${esc(itemId)}" aria-label="Xóa câu khỏi ngân hàng">Xóa</button>
          </div>
        </div>
        ${topic ? `<div class="qbank-topic">Chủ đề: <b>${esc(topic)}</b></div>` : ''}
        ${passageHTML}
        <div class="qbank-stem read-formula">${renderBankStemHTML(q)}</div>
        ${thumbImg ? `<div class="qbank-thumb-wrap"><img class="qbank-thumb" src="${esc(thumbImg.data)}" alt="${esc(thumbImg.caption || 'Hình câu hỏi')}"></div>` : ''}
        ${visibleOpts.length ? `<div class="qbank-options">${visibleOpts.map((opt) => `<div class="qbank-opt"><b>${qType === 'truefalse' ? `${String.fromCharCode(97 + opt.idx)})` : `${String.fromCharCode(65 + opt.idx)}.`}</b> ${opt.html}</div>`).join('')}</div>` : ''}
        ${stepsHTML ? `<div class="qbank-solution-preview">${stepsHTML}</div>` : ''}
        ${tags.length ? `<div class="qbank-tags">${tags.map((t) => `<span class="qbank-tag">#${esc(t)}</span>`).join('')}</div>` : ''}
      </article>`;
    })
    .join('');
}

export function resolveAnalyticsIssueTarget(issue, exam = null, report = null) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const rawQId = issue?.questionId || issue?.qId || '';
  if (rawQId) {
    const byIdIdx = questions.findIndex((q) => q && q.id === rawQId);
    if (byIdIdx >= 0) {
      return {questionIndex: byIdIdx, questionId: questions[byIdIdx].id};
    }
    if (questions.length) return null;
  }
  const rawIdx = issue?.questionIndex;
  if (Number.isInteger(rawIdx) && rawIdx >= 0) {
    if (!questions.length || rawIdx < questions.length) {
      return {questionIndex: rawIdx, questionId: questions[rawIdx]?.id || rawQId || null};
    }
  }
  const rawNum = Number(issue?.questionNumber ?? issue?.ordinal ?? 0);
  if (Number.isInteger(rawNum) && rawNum >= 1) {
    const numIdx = rawNum - 1;
    if (!questions.length || numIdx < questions.length) {
      return {questionIndex: numIdx, questionId: questions[numIdx]?.id || rawQId || null};
    }
  }
  if (issue?.code === 'answer_imbalance') {
    const streak = report?.answerDistribution?.streakQuestions;
    if (Array.isArray(streak) && streak.length > 0) {
      const firstIdx = Number(streak[0]);
      if (Number.isInteger(firstIdx) && firstIdx >= 0 && (!questions.length || firstIdx < questions.length)) {
        return {questionIndex: firstIdx, questionId: questions[firstIdx]?.id || null};
      }
    }
  }
  return null;
}

export function renderAnalyticsModalHTML(report, exam = null, {clientFallback = false} = {}) {
  const r = report || computeClientAnalyticsSummary(exam || {});
  const score = Math.max(0, Math.min(100, Math.round(Number(r.readinessScore) || 0)));
  const scoreTone = score >= 80 ? 'is-good' : score >= 55 ? 'is-warn' : 'is-bad';
  const totalPts = round2(r.totalPoints ?? 0);
  const targetPts = round2(r.targetPoints ?? 10);
  const delta = round2(r.pointsDelta ?? totalPts - targetPts);
  const ptsOk = Math.abs(delta) <= 0.01 && totalPts > 0;
  const estMin = Math.round(Number(r.estimatedMinutes) || 0);
  const examMin = Math.round(Number(r.examMinutes ?? exam?.minutes) || 45);
  const approved = Number(r.approvedCount) || 0;
  const totalQ = Number(r.totalQuestions) || 0;

  const levels = Array.isArray(r.levelDistribution) && r.levelDistribution.length
    ? r.levelDistribution
    : LEVELS.map((label, level) => ({level, label, count: 0, points: 0, percent: 0}));
  const types = Array.isArray(r.typeDistribution) ? r.typeDistribution : [];
  const ans = r.answerDistribution || {A: 0, B: 0, C: 0, D: 0, totalMcq: 0, maxStreak: 0, imbalanced: false};
  const duplicates = Array.isArray(r.duplicates) ? r.duplicates : [];
  const issues = Array.isArray(r.issues) ? r.issues : [];

  let svgOffset = 0;
  const levelSvgRects = levels
    .map((item, idx) => {
      const pct = Math.max(0, Math.min(100, Number(item.percent) || 0));
      if (!pct) return '';
      const color = LEVEL_COLORS[item.level ?? idx] || LEVEL_COLORS[0];
      const rect = `<rect x="${svgOffset.toFixed(2)}%" y="0" width="${pct.toFixed(2)}%" height="18" style="width:${pct}%" fill="${color}"><title>${esc(item.label)}: ${item.count} câu (${formatViNumber(pct, 1)}%)</title></rect>`;
      svgOffset += pct;
      return rect;
    })
    .join('');

  const hasF =
    Object.prototype.hasOwnProperty.call(ans, 'F') ||
    (Array.isArray(exam?.questions) &&
      exam.questions.some(
        (q) => normalizeAnalyticsType(q?.type) === 'mcq' && Array.isArray(q.options) && q.options.length >= 6,
      ));
  const hasE =
    hasF ||
    Object.prototype.hasOwnProperty.call(ans, 'E') ||
    (Array.isArray(exam?.questions) &&
      exam.questions.some(
        (q) => normalizeAnalyticsType(q?.type) === 'mcq' && Array.isArray(q.options) && q.options.length >= 5,
      ));
  const answerLetters = ['A', 'B', 'C', 'D', ...(hasE ? ['E'] : []), ...(hasF ? ['F'] : [])];
  const ansTotal = Math.max(1, Number(ans.totalMcq) || 0);
  const answerBars = answerLetters
    .map((letter) => {
      const count = Number(ans[letter]) || 0;
      const pct = ans.totalMcq ? Math.round((count / ansTotal) * 100) : 0;
      return `<div class="analytics-ans-row">
        <b>${letter}</b>
        <div class="analytics-ans-track"><span style="width:${pct}%"></span></div>
        <small>${count} (${formatViNumber(pct, 1)}%)</small>
      </div>`;
    })
    .join('');
  const visibleTypes = types.filter((t) => Number(t?.count) > 0);

  const fallbackExtra = (!r.sourceCoverage || !r.matrixBalance) && exam ? computeClientAnalyticsSummary(exam) : null;
  const sc = r.sourceCoverage || fallbackExtra?.sourceCoverage || {
    totalQuestions: totalQ,
    citedQuestions: 0,
    uncitedCount: totalQ,
    coveragePercent: 0,
    bySource: [],
    uncitedQuestions: [],
  };
  const mb = r.matrixBalance || fallbackExtra?.matrixBalance || {
    hasMatrix: false,
    balanced: null,
    levels: [],
    rows: [],
    warnings: [],
  };

  const renderIssueRow = (item, defaultSev = 'warning', defaultCode = '') => {
    const obj = typeof item === 'string' ? {message: item, severity: defaultSev} : (item || {});
    const sev =
      obj.severity === 'error'
        ? 'error'
        : obj.severity === 'warning' || obj.severity === 'warn'
          ? 'warning'
          : obj.severity === 'info'
            ? 'info'
            : defaultSev;
    const sevLabel = sev === 'error' ? 'Lỗi' : sev === 'warning' ? 'Cảnh báo' : 'Gợi ý';
    const target = resolveAnalyticsIssueTarget(obj, exam, r);
    const msgText = obj.message || (target ? `Câu ${target.questionIndex + 1} cần rà soát` : '');
    if (!msgText) return '';
    if (target) {
      const attrs = [
        'data-action="jump-issue-question"',
        `data-q-index="${target.questionIndex}"`,
        target.questionId ? `data-q-id="${esc(target.questionId)}"` : '',
        obj.code || defaultCode ? `data-issue-code="${esc(obj.code || defaultCode)}"` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<button type="button" class="analytics-issue is-${sev}" ${attrs}>
        <span class="analytics-sev">${sevLabel}</span>
        <span class="analytics-issue-msg">${esc(msgText)}</span>
        <span class="analytics-jump">Đến Câu ${target.questionIndex + 1} →</span>
      </button>`;
    }
    return `<div class="analytics-issue is-${sev} is-static">
      <span class="analytics-sev">${sevLabel}</span>
      <span class="analytics-issue-msg">${esc(msgText)}</span>
    </div>`;
  };

  const scTotal = Number(sc.totalQuestions ?? sc.total ?? totalQ) || 0;
  const scCited = Number(sc.citedQuestions ?? sc.citedCount ?? sc.coveredCount ?? 0) || 0;
  const scUncitedNum =
    typeof sc.uncitedQuestions === 'number'
      ? sc.uncitedQuestions
      : typeof sc.uncited === 'number'
        ? sc.uncited
        : null;
  let scUncitedList = Array.isArray(sc.uncitedQuestions)
    ? sc.uncitedQuestions
    : Array.isArray(sc.uncited)
      ? sc.uncited
      : [];
  const scUncitedCount = Number(sc.uncitedCount ?? scUncitedNum ?? (scUncitedList.length || Math.max(0, scTotal - scCited))) || 0;
  if (!scUncitedList.length && scUncitedCount > 0) {
    const issueUncited = issues.filter((it) => it && it.code === 'missing_source_citation');
    if (issueUncited.length) {
      scUncitedList = issueUncited;
    } else if (exam) {
      const clientFallbackSc = fallbackExtra?.sourceCoverage || computeClientAnalyticsSummary(exam).sourceCoverage;
      if (Array.isArray(clientFallbackSc?.uncitedQuestions)) {
        scUncitedList = clientFallbackSc.uncitedQuestions;
      }
    }
  }
  const scPct = Math.max(
    0,
    Math.min(100, Math.round(Number(sc.coveragePercent ?? sc.percent ?? (scTotal ? (scCited / scTotal) * 100 : 0)) || 0)),
  );
  const scTone = !scTotal ? 'is-warn' : scPct >= 80 ? 'is-good' : scPct >= 40 ? 'is-warn' : 'is-bad';
  const scSources = Array.isArray(sc.bySource) ? sc.bySource : Array.isArray(sc.sources) ? sc.sources : [];
  const scWarnings = Array.isArray(sc.warnings) ? sc.warnings : [];
  const scUncitedDisplayed = scUncitedList.slice(0, 6);
  const scAlertsToShow = [...scWarnings, ...scUncitedDisplayed];
  const scAlertItems = scAlertsToShow
    .map((item) => renderIssueRow(item, 'warning', 'missing_source_citation'))
    .filter(Boolean)
    .join('');

  const sourceCoverageHTML = `<section class="analytics-section" data-analytics-source-coverage>
    <div class="analytics-sec-head">
      <h3>Độ phủ nguồn trích dẫn</h3>
      <span class="analytics-badge ${scTone}">${scCited}/${scTotal} câu có trích nguồn (${formatViNumber(scPct, 1)}%)</span>
    </div>
    <div class="analytics-progress-track" aria-hidden="true"><div class="analytics-progress-fill ${scTone}" style="width:${scPct}%"></div></div>
    ${scSources.length ? `<div class="analytics-source-chips">${scSources.map((src) => `<span class="pill">${esc(src.label || src.name || src.docName || 'Nguồn đính kèm')}: <b>${Number(src.count ?? src.questionCount) || 0}</b> câu</span>`).join('')}</div>` : '<p class="hint">Chưa có câu hỏi nào gắn tài liệu nguồn trích dẫn.</p>'}
    ${scUncitedCount > 0 && !scAlertItems ? `<p class="hint">Còn ${scUncitedCount} câu chưa gắn tài liệu nguồn.</p>` : ''}
    ${scAlertItems ? `<div class="analytics-issue-list">${scAlertItems}</div>` : ''}
  </section>`;

  const mbLevels = Array.isArray(mb.levels) ? mb.levels : Array.isArray(mb.byLevel) ? mb.byLevel : [];
  const mbRows = Array.isArray(mb.rows) ? mb.rows : Array.isArray(mb.topics) ? mb.topics : [];
  const explicitMbWarnings = Array.isArray(mb.warnings) ? mb.warnings : Array.isArray(mb.alerts) ? mb.alerts : [];
  const issueMbWarnings = issues.filter((it) =>
    it && ['matrix_level_mismatch', 'cognitive_imbalance', 'cognitive_verb_mismatch'].includes(it.code),
  );
  const mbWarnings = explicitMbWarnings.length ? explicitMbWarnings : issueMbWarnings;
  const lvTargetVal = (lv) => Number(lv?.targetCount ?? lv?.target ?? lv?.expected ?? 0) || 0;
  const lvActualVal = (lv) => Number(lv?.actualCount ?? lv?.actual ?? lv?.count ?? 0) || 0;
  const lvDeltaVal = (lv) => Number(lv?.deltaCount ?? lv?.delta ?? (lvActualVal(lv) - lvTargetVal(lv))) || 0;
  const hasMatrixData = Boolean(
    mb.hasMatrix ??
      (mbLevels.some((lv) => lvTargetVal(lv) > 0) || mbRows.length > 0),
  );
  const mbBalanced =
    typeof mb.balanced === 'boolean'
      ? mb.balanced
      : mb.status === 'balanced'
        ? true
        : hasMatrixData
          ? mbLevels.every((lv) => lvDeltaVal(lv) === 0) &&
            mbRows.every((row) => Number(row?.deltaCount ?? row?.delta ?? ((Number(row?.actualCount ?? row?.actual ?? 0) || 0) - (Number(row?.targetCount ?? row?.target ?? 0) || 0))) === 0)
          : null;
  const mbBadgeCls = !hasMatrixData ? 'is-warn' : mbBalanced ? 'is-good' : 'is-warn';
  const mbBadgeText = !hasMatrixData ? 'Chưa khai báo ma trận' : mbBalanced ? 'Cân đối ma trận' : 'Lệch so với ma trận';
  const mbAlertItems = mbWarnings.map((w) => renderIssueRow(w, 'warning', 'matrix_balance')).filter(Boolean).join('');

  const displayedMessages = new Set();
  const recordDisplayedMessage = (item) => {
    const norm = String(typeof item === 'string' ? item : item?.message || '').trim();
    if (norm) displayedMessages.add(norm);
  };
  scAlertsToShow.forEach(recordDisplayedMessage);
  mbWarnings.forEach(recordDisplayedMessage);

  const uncitedDisplayedIds = new Set(scUncitedDisplayed.map((u) => u?.questionId).filter(Boolean));
  const uncitedDisplayedIdxs = new Set(
    scUncitedDisplayed
      .map((u) => (Number.isInteger(u?.questionIndex) ? u.questionIndex : Number.isInteger(u?.questionNumber) ? u.questionNumber - 1 : null))
      .filter((idx) => Number.isInteger(idx) && idx >= 0),
  );
  const mbCodesShown = new Set(mbWarnings.map((w) => w?.code).filter(Boolean));
  const hasShownMbSection = Boolean(mbAlertItems);

  const isIssueDisplayedAbove = (issue) => {
    if (!issue) return false;
    const code = String(issue.code || '').trim();
    const msg = String(issue.message || '').trim();
    if (code === 'duplicate_question' && duplicates.length > 0) return true;
    if (code === 'missing_source_citation') {
      if (issue.questionId && uncitedDisplayedIds.has(issue.questionId)) return true;
      if (Number.isInteger(issue.questionIndex) && uncitedDisplayedIdxs.has(issue.questionIndex)) return true;
      if (Number.isInteger(issue.questionNumber) && uncitedDisplayedIdxs.has(issue.questionNumber - 1)) return true;
      if (msg && displayedMessages.has(msg)) return true;
    }
    if (['matrix_level_mismatch', 'cognitive_imbalance', 'cognitive_verb_mismatch'].includes(code) && hasShownMbSection) {
      if (mbWarnings.includes(issue) || mbCodesShown.has(code) || (msg && displayedMessages.has(msg))) return true;
      if (explicitMbWarnings.length && code === 'matrix_level_mismatch') return true;
    }
    return Boolean(msg && displayedMessages.has(msg));
  };

  const remainingIssues = issues.filter((issue) => !isIssueDisplayedAbove(issue));
  const issueItems = remainingIssues.length
    ? remainingIssues.map((issue) => renderIssueRow(issue, 'info')).filter(Boolean).join('')
    : issues.length
      ? '<p class="analytics-all-good">✓ Toàn bộ các cảnh báo và gợi ý chi tiết đã được tổng hợp theo từng mục phía trên.</p>'
      : '<p class="analytics-all-good">✓ Chưa phát hiện vấn đề cấu trúc đáng kể. Đề sẵn sàng để giáo viên rà soát cuối và xuất bản.</p>';

  const matrixBalanceHTML = `<section class="analytics-section" data-analytics-matrix-balance>
    <div class="analytics-sec-head">
      <h3>Cân đối ma trận nhận thức</h3>
      <span class="analytics-badge ${mbBadgeCls}">${esc(mbBadgeText)}</span>
    </div>
    ${hasMatrixData && mbLevels.length ? `<table class="analytics-balance-table"><thead><tr><th>Mức nhận thức</th><th class="num">Hiện có</th><th class="num">Ma trận</th><th class="num">Chênh</th></tr></thead><tbody>${mbLevels.map((lv, idx) => {
      const target = lvTargetVal(lv);
      const actual = lvActualVal(lv);
      const d = lvDeltaVal(lv);
      const dStr = d > 0 ? `+${d}` : String(d);
      return `<tr><td>${esc(lv.levelName || lv.label || LEVELS[lv.level ?? idx] || '')}</td><td class="num">${actual}</td><td class="num">${target}</td><td class="num">${d === 0 ? 'Khớp' : esc(dStr)}</td></tr>`;
    }).join('')}</tbody></table>` : hasMatrixData && mbRows.length ? `<table class="analytics-balance-table"><thead><tr><th>Chủ đề ma trận</th><th class="num">Hiện có</th><th class="num">Ma trận</th><th class="num">Chênh</th></tr></thead><tbody>${mbRows.map((row) => {
      const target = lvTargetVal(row);
      const actual = lvActualVal(row);
      const d = lvDeltaVal(row);
      const dStr = d > 0 ? `+${d}` : String(d);
      return `<tr><td>${esc(row.topic || row.name || 'Chủ đề')}</td><td class="num">${actual}</td><td class="num">${target}</td><td class="num">${d === 0 ? 'Khớp' : esc(dStr)}</td></tr>`;
    }).join('')}</tbody></table>` : '<p class="hint">Chưa có ma trận mục tiêu để đối chiếu cân đối câu hỏi.</p>'}
    ${mbAlertItems ? `<div class="analytics-issue-list">${mbAlertItems}</div>` : ''}
  </section>`;

  const dupHTML = duplicates.length
    ? `<section class="analytics-section">
        <h3>Cặp câu có nguy cơ trùng lặp (${duplicates.length})</h3>
        <div class="analytics-dup-list">${duplicates
          .map((d) => {
            const q1 = Number(d.q1Index);
            const q2 = Number(d.q2Index);
            const pct = Math.round((Number(d.similarity) || 0) * 100);
            const q1Obj = Array.isArray(exam?.questions) ? exam.questions[q1] : null;
            const q2Obj = Array.isArray(exam?.questions) ? exam.questions[q2] : null;
            return `<div class="analytics-issue is-warning is-dup-row">
              <span class="analytics-sev">${formatViNumber(pct, 1)}%</span>
              <span class="analytics-issue-msg">Câu ${q1 + 1} và Câu ${q2 + 1} có nội dung tương đồng cao</span>
              <div class="analytics-dup-actions">
                <button type="button" class="analytics-jump analytics-jump-btn" data-action="jump-issue-question" data-q-index="${q1}"${q1Obj?.id ? ` data-q-id="${esc(q1Obj.id)}"` : ''} data-issue-code="duplicate_question">Xem Câu ${q1 + 1} →</button>
                <button type="button" class="analytics-jump analytics-jump-btn" data-action="jump-issue-question" data-q-index="${q2}"${q2Obj?.id ? ` data-q-id="${esc(q2Obj.id)}"` : ''} data-issue-code="duplicate_question">Xem Câu ${q2 + 1} →</button>
              </div>
            </div>`;
          })
          .join('')}</div>
      </section>`
    : '';

  const examIdAttr = exam?.id ? ` data-exam-id="${esc(exam.id)}"` : '';
  return `<div class="analytics-modal"${examIdAttr}>
    ${clientFallback ? '<p class="hint">Đang hiển thị phân tích tính trực tiếp trên trình duyệt (máy chủ phân tích chưa phản hồi).</p>' : ''}
    <div class="analytics-kpi-grid">
      <div class="analytics-kpi ${scoreTone}">
        <small>Điểm sẵn sàng</small>
        <strong>${score}<span>/100</span></strong>
      </div>
      <div class="analytics-kpi ${ptsOk ? 'is-good' : 'is-warn'}">
        <small>Tổng điểm</small>
        <strong>${esc(formatViNumber(totalPts, 2))}<span>/${esc(formatViNumber(targetPts, 2))}đ</span></strong>
      </div>
      <div class="analytics-kpi ${estMin <= examMin ? 'is-good' : 'is-warn'}">
        <small>Thời lượng ước tính</small>
        <strong>${estMin}<span>/${examMin}p</span></strong>
      </div>
      <div class="analytics-kpi ${totalQ > 0 && approved === totalQ ? 'is-good' : ''}">
        <small>Câu đã duyệt</small>
        <strong>${approved}<span>/${totalQ}</span></strong>
      </div>
    </div>

    <section class="analytics-section analytics-issues-top" data-analytics-issues>
      <h3>Cảnh báo &amp; Gợi ý (${remainingIssues.length})</h3>
      <div class="analytics-issue-list">${issueItems}</div>
    </section>

    <section class="analytics-section">
      <h3>Phân bố 4 mức độ nhận thức (NB / TH / VD / VDC)</h3>
      <div class="analytics-level-stack">
        <svg class="analytics-level-svg" viewBox="0 0 400 18" preserveAspectRatio="none" role="img" aria-label="Thanh phân bổ nhận thức NB TH VD VDC">${levelSvgRects}</svg>
        <div class="analytics-level-grid">
          ${levels
            .map((item, idx) => {
              const color = LEVEL_COLORS[item.level ?? idx] || LEVEL_COLORS[0];
              const code = LEVEL_SHORT[item.level ?? idx] || '';
              return `<div class="analytics-level-tile">
                <div class="analytics-level-tile-head"><i style="background:${color}"></i><span>${esc(code)} · ${esc(item.label)}</span></div>
                <div class="analytics-level-tile-val">${item.count} câu (${formatViNumber(item.percent ?? 0, 1)}%)</div>
                <div class="analytics-level-tile-sub">${esc(formatViNumber(round2(item.points ?? 0), 2))} điểm</div>
              </div>`;
            })
            .join('')}
        </div>
      </div>
      ${visibleTypes.length ? `<div class="analytics-type-chips">${visibleTypes.map((t) => `<span class="pill">${esc(t.label)}: <b>${t.count}</b> câu${t.points ? ` · ${esc(formatViNumber(round2(t.points), 2))}đ` : ''}</span>`).join('')}</div>` : ''}
    </section>

    <section class="analytics-section">
      <div class="analytics-sec-head">
        <h3>Phân bố đáp án trắc nghiệm (${answerLetters.join(' / ')})</h3>
        <span class="hint">${ans.totalMcq ? `${ans.totalMcq} câu trắc nghiệm · Chuỗi dài nhất: ${ans.maxStreak || 0}` : 'Chưa có câu trắc nghiệm đã xác nhận đáp án'}</span>
      </div>
      <div class="analytics-ans-grid">${answerBars}</div>
      ${ans.imbalanced && !remainingIssues.some((issue) => /đáp án/i.test(String(issue.message || ''))) ? '<div class="alert analytics-mini-alert">Phân bố đáp án chưa đều hoặc có chuỗi trùng đáp án dài. Cân nhắc trộn phương án khi tạo mã đề.</div>' : ''}
    </section>

    <div class="analytics-two-col">${sourceCoverageHTML}${matrixBalanceHTML}</div>

    ${dupHTML}

  </div>`;
}

async function getWorkspaceHeaders() {
  if (typeof activeCtx?.workspaceHeaders === 'function') {
    return activeCtx.workspaceHeaders() || {};
  }
  if (typeof indexedDB !== 'undefined') {
    const db = await import('./storage.js');
    return db.workspaceHeaders();
  }
  return {};
}

async function vipApi(path, {method = 'GET', body} = {}) {
  const headers = {...(await getWorkspaceHeaders())};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    ...(body !== undefined ? {body: JSON.stringify(body)} : {}),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const msg = data?.detail?.message || (typeof data?.detail === 'string' ? data.detail : '') || data?.error || `Lỗi máy chủ (${response.status})`;
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }
  return data;
}

function findPassageInExam(exam, passageId) {
  const pid = String(passageId || '').trim();
  if (!pid || !exam || typeof exam !== 'object') return null;
  const raw = exam.passages;
  if (Array.isArray(raw)) {
    return raw.find((p) => p && String(p.id ?? '').trim() === pid) || null;
  }
  if (raw && typeof raw === 'object') {
    const direct = raw[pid];
    if (direct && typeof direct === 'object') return direct;
    if (typeof direct === 'string') return {id: pid, text: direct};
  }
  return null;
}

export function buildBankPayload(exam, q) {
  const subject = String(q?.subject || exam?.subject || '').trim();
  const grade = String(q?.grade ?? exam?.grade ?? '').trim();
  const topic = String(q?.topic || '').normalize('NFC').trim();
  const points = questionPoints(q) || 1;
  const tags = [subject, grade ? `Lớp ${grade}` : '', topic].filter(Boolean);
  const questionCopy = clone(q) || {};
  questionCopy.type = normalizeAnalyticsType(questionCopy.type || q?.qtype);
  if (typeof questionCopy.topic === 'string') questionCopy.topic = questionCopy.topic.normalize('NFC');
  if (typeof questionCopy.choiceGroup === 'string') {
    questionCopy.choiceGroup = questionCopy.choiceGroup.normalize('NFC').trim();
  }
  if (typeof questionCopy.track === 'string') {
    questionCopy.track = questionCopy.track.normalize('NFC').trim();
  }
  if (subject && !questionCopy.subject) questionCopy.subject = subject;
  if (grade && !questionCopy.grade) questionCopy.grade = grade;
  questionCopy.points = points;

  const pid = String(q?.passageId || '').trim();
  const matchedPassage = pid ? findPassageInExam(exam, pid) : null;
  const pTitle = matchedPassage?.title || matchedPassage?.passageTitle || q?.passageTitle || q?.groupTitle || '';
  const pLead = matchedPassage?.lead || matchedPassage?.passageLead || q?.passageLead || q?.groupLead || q?.lead || '';
  const pText =
    matchedPassage?.text ||
    matchedPassage?.passageText ||
    q?.passageText ||
    (typeof q?.passage === 'string' ? q.passage : '') ||
    '';
  const pRichDoc =
    matchedPassage?.richDoc ||
    q?.passageRichDoc ||
    (q?.passage && typeof q.passage === 'object' ? q.passage : null) ||
    null;
  const pAudio = matchedPassage?.audio || q?.passageAudio || null;
  if (matchedPassage || pTitle || pLead || pText || pRichDoc || pAudio) {
    questionCopy.passageSnapshot = {
      ...(pid ? {sourcePassageId: pid} : {}),
      ...(pTitle ? {title: String(pTitle)} : {}),
      ...(pLead ? {lead: String(pLead)} : {}),
      ...(pText ? {text: String(pText)} : {}),
      ...(pRichDoc ? {richDoc: clone(pRichDoc)} : {}),
      ...(pAudio ? {audio: clone(pAudio)} : {}),
    };
    if (pTitle && !questionCopy.passageTitle) questionCopy.passageTitle = String(pTitle);
    if (pLead && !questionCopy.passageLead) questionCopy.passageLead = String(pLead);
    if (pText && !questionCopy.passageText) questionCopy.passageText = String(pText);
    if (pRichDoc && !questionCopy.passageRichDoc) questionCopy.passageRichDoc = clone(pRichDoc);
    if (pAudio && !questionCopy.passageAudio) questionCopy.passageAudio = clone(pAudio);
  }

  return {subject, grade, topic, points, question: questionCopy, tags};
}

export async function saveQuestionToBank(c, questionId) {
  const e = c.exam();
  const targetId = questionId || c.getSelected?.();
  const idx = e.questions.findIndex((q) => q.id === targetId);
  if (idx < 0) {
    c.toast('Chọn một câu hỏi để lưu vào Ngân hàng câu hỏi.');
    return null;
  }
  const q = e.questions[idx];
  const res = await vipApi('/api/question-bank', {method: 'POST', body: buildBankPayload(e, q)});
  if (res?.duplicateOf) {
    c.toast(`Câu ${idx + 1} tương tự câu đã có trong Ngân hàng (trùng lặp).`);
  } else {
    c.toast(`Đã lưu Câu ${idx + 1} vào Ngân hàng câu hỏi`);
  }
  return res?.item || null;
}

export async function saveSelectedQuestionsToBank(c, questionIds = []) {
  const e = c.exam();
  const wanted = new Set(resolveSelectedBankIds(questionIds));
  const targets = e.questions.filter((q) => q && wanted.has(q.id));
  if (!targets.length) {
    c.toast('Chọn ít nhất một câu hỏi hợp lệ trong đề để lưu vào Ngân hàng.');
    return 0;
  }
  let saved = 0;
  let dupCount = 0;
  for (const q of targets) {
    const res = await vipApi('/api/question-bank', {method: 'POST', body: buildBankPayload(e, q)});
    if (res?.duplicateOf) dupCount += 1;
    else saved += 1;
  }
  c.toast(
    dupCount
      ? `Đã lưu ${saved} câu mới vào Ngân hàng (${dupCount} câu đã có/trùng lặp).`
      : `Đã lưu ${saved}/${targets.length} câu đã chọn vào Ngân hàng câu hỏi`,
  );
  if (typeof document !== 'undefined' && document.querySelector('#qbank-list')) {
    await refreshQuestionBankList(c);
  }
  return saved + dupCount;
}

export async function saveAllQuestionsToBank(c) {
  const e = c.exam();
  if (!e.questions.length) {
    c.toast('Đề hiện tại chưa có câu hỏi nào để lưu vào Ngân hàng.');
    return 0;
  }
  return saveSelectedQuestionsToBank(
    c,
    e.questions.map((q) => q.id),
  );
}

function hasActiveBankFilters() {
  return Boolean(
    bankFilters.q.trim() ||
    bankFilters.subject ||
    bankFilters.grade ||
    bankFilters.topic ||
    bankFilters.qtype ||
    (bankFilters.level !== '' && bankFilters.level != null),
  );
}

function syncBankSelectionUI() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('#qbank-list .qbank-card').forEach((card) => {
    const id = card.dataset.bankId || '';
    const checked = Boolean(id && bankSelectedIds.has(id));
    card.classList.toggle('is-selected', checked);
    const box = card.querySelector('.qbank-select');
    if (box) box.checked = checked;
  });

  const totalSelected = bankSelectedIds.size;
  const visibleSelected = bankCache.filter((it) => it?.id && bankSelectedIds.has(it.id)).length;
  const countLabel = document.querySelector('#qbank-selected-count');
  if (countLabel) {
    if (totalSelected === 0) {
      countLabel.textContent = 'Chưa chọn câu nào';
    } else if (visibleSelected < totalSelected) {
      countLabel.textContent = `Đã chọn ${totalSelected} câu (${visibleSelected} đang hiển thị)`;
    } else {
      countLabel.textContent = `Đã chọn ${totalSelected} câu`;
    }
  }

  const selectAllBtn = document.querySelector('#qbank-select-all');
  if (selectAllBtn) {
    const allVisibleSelected =
      bankCache.length > 0 && bankCache.every((it) => it?.id && bankSelectedIds.has(it.id));
    selectAllBtn.disabled = bankCache.length === 0;
    selectAllBtn.textContent = allVisibleSelected ? 'Bỏ chọn trang này' : 'Chọn tất cả';
    selectAllBtn.setAttribute('aria-pressed', String(allVisibleSelected));
  }

  const clearBtn = document.querySelector('#qbank-clear-selection');
  if (clearBtn) {
    clearBtn.hidden = totalSelected === 0;
    clearBtn.disabled = totalSelected === 0;
  }

  const batchActionsWrap = document.querySelector('.qbank-batch-actions');
  if (batchActionsWrap) {
    batchActionsWrap.hidden = totalSelected === 0;
  }

  const batchInsertBtn = document.querySelector('#qbank-batch-insert');
  if (batchInsertBtn) {
    batchInsertBtn.hidden = totalSelected === 0;
    batchInsertBtn.disabled = totalSelected === 0;
    batchInsertBtn.textContent = totalSelected ? `＋ Chèn đã chọn (${totalSelected})` : '＋ Chèn đã chọn';
  }

  const batchDeleteBtn = document.querySelector('#qbank-batch-delete');
  if (batchDeleteBtn) {
    batchDeleteBtn.hidden = totalSelected === 0;
    batchDeleteBtn.disabled = totalSelected === 0;
    batchDeleteBtn.textContent = totalSelected ? `Xóa đã chọn (${totalSelected})` : 'Xóa đã chọn';
  }
}

function toggleSelectAllBankItems() {
  const visibleIds = bankCache.map((it) => it?.id).filter(Boolean);
  if (!visibleIds.length) {
    syncBankSelectionUI();
    return;
  }
  const allVisibleSelected = visibleIds.every((id) => bankSelectedIds.has(id));
  if (allVisibleSelected) {
    for (const id of visibleIds) bankSelectedIds.delete(id);
  } else {
    for (const id of visibleIds) bankSelectedIds.add(id);
  }
  syncBankSelectionUI();
}

function clearBankSelection() {
  bankSelectedIds.clear();
  syncBankSelectionUI();
}

function paintQuestionBankList() {
  if (typeof document === 'undefined') return;
  const listEl = document.querySelector('#qbank-list');
  const countEl = document.querySelector('#qbank-count');
  const resetBtn = document.querySelector('#qbank-reset');
  const loadMoreBtn = document.querySelector('#qbank-load-more');
  if (!listEl) return;
  const total = Math.max(bankTotal || 0, bankCache.length);
  if (countEl) {
    countEl.textContent = `Hiển thị ${bankCache.length} / ${total} câu hỏi trong kho`;
  }
  if (resetBtn) {
    resetBtn.hidden = !hasActiveBankFilters();
  }
  listEl.innerHTML = renderQuestionBankItemsHTML(bankCache, bankSelectedIds);
  if (loadMoreBtn) {
    loadMoreBtn.hidden = !bankHasMore;
    loadMoreBtn.disabled = false;
  }
  syncBankSelectionUI();
}

function populateQuestionBankFilterOptions(e) {
  const subjectSel = document.querySelector('#qbank-subject');
  const gradeSel = document.querySelector('#qbank-grade');
  const topicSel = document.querySelector('#qbank-topic');
  const facetSubjects = Array.isArray(bankFacets?.subjects) ? bankFacets.subjects : [];
  const facetGrades = Array.isArray(bankFacets?.grades) ? bankFacets.grades : [];
  const facetTopics = Array.isArray(bankFacets?.topics) ? bankFacets.topics : [];
  if (subjectSel) {
    const subjects = [
      ...new Set([
        ...(facetSubjects.length ? facetSubjects : []),
        ...(bankFilters.subject ? [bankFilters.subject] : []),
        ...(!facetSubjects.length && e?.subject ? [e.subject] : []),
        ...(!facetSubjects.length ? bankCache.map((it) => it.subject || it.question?.subject) : []),
      ].filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b, 'vi-VN'));
    subjectSel.innerHTML = `<option value="">Tất cả môn</option>${subjects.map((s) => `<option value="${esc(s)}" ${bankFilters.subject === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}`;
  }
  if (gradeSel) {
    const grades = [
      ...new Set([
        ...(facetGrades.length ? facetGrades : []),
        ...(bankFilters.grade ? [bankFilters.grade] : []),
        ...(!facetGrades.length && e?.grade ? [String(e.grade)] : []),
        ...(!facetGrades.length ? bankCache.map((it) => String(it.grade ?? it.question?.grade ?? '').trim()) : []),
      ].filter(Boolean)),
    ].sort((a, b) => Number(a) - Number(b));
    gradeSel.innerHTML = `<option value="">Tất cả lớp</option>${grades.map((g) => `<option value="${esc(g)}" ${bankFilters.grade === g ? 'selected' : ''}>Lớp ${esc(g)}</option>`).join('')}`;
  }
  if (topicSel) {
    // Server facets cover the entire selected subject, including pages not loaded yet.
    const topicValues = Array.isArray(bankFacets?.topics)
      ? facetTopics
      : bankCache.filter(it => !bankFilters.subject || stripVietnameseDiacritics(it.subject || it.question?.subject || '') === stripVietnameseDiacritics(bankFilters.subject))
        .map(it => it.topic || it.question?.topic);
    const topics = [...new Set(topicValues.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi-VN'));
    if (bankFilters.topic && !topics.includes(bankFilters.topic)) bankFilters.topic = '';
    topicSel.disabled = false;
    topicSel.innerHTML = `<option value="">Tất cả chủ đề</option>${topics.map((t) => `<option value="${esc(t)}" ${bankFilters.topic === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
  }
}

async function refreshQuestionBankList(c, {append = false} = {}) {
  const originExamId = c?.exam?.()?.id;
  const listEl = document.querySelector('#qbank-list');
  const loadMoreBtn = document.querySelector('#qbank-load-more');
  const seq = ++bankRequestSeq;
  if (!append && listEl) {
    listEl.innerHTML = '<div class="busy"><span class="spinner"></span>Đang tải Ngân hàng câu hỏi…</div>';
  }
  if (append && loadMoreBtn) {
    loadMoreBtn.disabled = true;
  }
  try {
    const params = new URLSearchParams();
    if (bankFilters.q.trim()) params.set('q', bankFilters.q.trim());
    if (bankFilters.subject) params.set('subject', bankFilters.subject);
    if (bankFilters.grade) params.set('grade', bankFilters.grade);
    if (bankFilters.topic) params.set('topic', bankFilters.topic);
    if (bankFilters.qtype) params.set('qtype', bankFilters.qtype);
    if (bankFilters.level !== '' && bankFilters.level != null) params.set('level', String(bankFilters.level));
    params.set('limit', '50');
    params.set('offset', String(append ? bankCache.length : 0));

    const data = await vipApi(`/api/question-bank?${params.toString()}`);
    if (seq !== bankRequestSeq || c?.exam?.()?.id !== originExamId) return;
    const incoming = Array.isArray(data?.items) ? data.items : [];
    if (append) {
      const seen = new Set(bankCache.map((it) => it.id));
      bankCache = [...bankCache, ...incoming.filter((it) => !seen.has(it.id))];
    } else {
      bankCache = incoming;
    }
    bankTotal = Number.isFinite(Number(data?.total)) ? Number(data.total) : bankCache.length;
    bankHasMore = typeof data?.hasMore === 'boolean' ? data.hasMore : bankCache.length < bankTotal;
    if (data?.facets && typeof data.facets === 'object') {
      bankFacets = data.facets;
    } else {
      bankFacets = null;
    }
    const previousTopic = bankFilters.topic;
    populateQuestionBankFilterOptions(c.exam());
    if (previousTopic && !bankFilters.topic) {
      // A topic may disappear after deletion; fetch again with the visible filter state.
      await refreshQuestionBankList(c);
      return;
    }
    paintQuestionBankList();
  } catch (err) {
    if (seq !== bankRequestSeq || c?.exam?.()?.id !== originExamId) return;
    const topicSelect = document.querySelector('#qbank-topic');
    if (topicSelect) topicSelect.disabled = false;
    if (loadMoreBtn) loadMoreBtn.disabled = false;
    if (!append && listEl) {
      listEl.innerHTML = `<div class="alert">Chưa tải được Ngân hàng câu hỏi: ${esc(err.message)}</div>`;
    } else {
      c.toast(`Chưa tải thêm được câu hỏi: ${err.message}`);
    }
  }
}

export function renderBankPreviewDrawerHTML(item) {
  if (!item || typeof item !== 'object') return '';
  const q = item.question && typeof item.question === 'object' ? item.question : {};
  const qType = normalizeAnalyticsType(item.qtype || q.type || 'mcq');
  const typeLabel = QUESTION_TYPES[qType] || qType;
  const lvl = Number.isInteger(item.level) ? item.level : Number(q.level ?? 0);
  const levelLabel = LEVELS[lvl] || LEVELS[0];
  const levelShort = LEVEL_SHORT[lvl] || 'NB';
  const pts =
    item.points_real ??
    (item.points != null && item.points !== '' ? item.points : null) ??
    (q.points != null && q.points !== '' ? q.points : null) ??
    (questionPoints(item) || questionPoints(q));
  const subject = item.subject || q.subject || 'Chưa rõ môn';
  const grade = item.grade || q.grade ? `Lớp ${item.grade || q.grade}` : '';
  const topic = String(item.topic || q.topic || '').normalize('NFC');
  const choiceGroup = String(q.choiceGroup || q.track || item.choiceGroup || '').normalize('NFC').trim();
  const visibleOpts = collectVisibleBankOptions(q);
  const passageHTML = renderBankPassageHTML(q, item);
  const thumbImg = Array.isArray(q.images)
    ? q.images.find((im) => typeof im?.data === 'string' && SAFE_CELL_IMAGE_RE.test(im.data))
    : null;
  const ansIdx = mcqSelectedIndex(q);

  let answerBlockHTML = '';
  if (qType === 'mcq' && visibleOpts.length) {
    answerBlockHTML = `<div class="qb-preview-section">
      <div class="qb-preview-label">Phương án &amp; Đáp án</div>
      ${visibleOpts
        .map((opt) => {
          const isAns = q.answerKnown !== false && ansIdx === opt.idx;
          return `<div class="qb-preview-opt ${isAns ? 'is-answer' : ''}">
            <b>${String.fromCharCode(65 + opt.idx)}.</b> ${opt.html}${isAns ? ' <span>✓ Đúng</span>' : ''}
          </div>`;
        })
        .join('')}
    </div>`;
  } else if (qType === 'truefalse') {
    const tv = Array.isArray(q.truthValues) ? q.truthValues : [];
    const tfOpts = visibleOpts.filter((opt) => opt.idx < 4);
    answerBlockHTML = `<div class="qb-preview-section">
      <div class="qb-preview-label">Các ý Đúng / Sai</div>
      ${tfOpts
        .map((opt) => {
          const val = tv[opt.idx];
          const tag = val === true ? 'Đúng' : val === false ? 'Sai' : 'Chưa xác nhận';
          return `<div class="qb-preview-opt ${val === true || val === false ? 'is-answer' : ''}">
            <b>${String.fromCharCode(97 + opt.idx)})</b> ${opt.html} — <b>${tag}</b>
          </div>`;
        })
        .join('')}
    </div>`;
  } else if (qType === 'short') {
    const hasAnswerText = q.answerText !== null && q.answerText !== undefined && String(q.answerText).trim() !== '';
    const hasRawAnswer =
      q.answer !== null && q.answer !== undefined && typeof q.answer !== 'boolean' && String(q.answer).trim() !== '';
    const shortAnsText =
      q.answerKnown === false
        ? 'Chưa xác nhận'
        : hasAnswerText
          ? String(q.answerText)
          : hasRawAnswer
            ? String(q.answer)
            : 'Chưa xác nhận';
    answerBlockHTML = `<div class="qb-preview-section">
      <div class="qb-preview-label">Đáp án ngắn</div>
      <div class="qb-preview-opt is-answer">${esc(shortAnsText)}</div>
    </div>`;
  } else if (qType === 'essay' && Array.isArray(q.rubric) && q.rubric.length) {
    answerBlockHTML = `<div class="qb-preview-section">
      <div class="qb-preview-label">Thang điểm tự luận</div>
      ${q.rubric
        .map(
          (r, i) =>
            `<div class="qb-preview-opt"><b>Ý ${i + 1}:</b> ${renderBankRichFieldHTML(r.text || '', r.richDoc)} (${esc(r.points !== '' && r.points != null && Number.isFinite(Number(r.points)) ? formatViNumber(r.points) : String(r.points ?? ''))} đ)</div>`,
        )
        .join('')}
    </div>`;
  }

  const hasExplanation = Boolean(String(q.explanation || '').trim() || hasRichDocContent(q.explanationDoc));
  const explanationHTML = hasExplanation ? renderBankRichFieldHTML(q.explanation, q.explanationDoc) : '';
  const solutionStepsHTML = renderBankSolutionStepsHTML(q);

  return `
    <div class="qb-preview-head">
      <strong>Chi tiết câu hỏi</strong>
      <button type="button" class="tiny-btn ghost" data-action="close-bank-preview" aria-label="Đóng xem nhanh">✕</button>
    </div>
    <div class="qbank-meta">
      <span class="qbank-badge qbank-badge-subject">${esc(subject)}${grade ? ' · ' + esc(grade) : ''}</span>
      <span class="qbank-badge qbank-badge-type">${esc(typeLabel)}</span>
      <span class="qbank-badge qbank-badge-level" data-level="${lvl}">${esc(levelShort)} · ${esc(levelLabel)}</span>
      ${choiceGroup ? `<span class="qbank-badge qbank-badge-track">${esc(choiceGroup)}</span>` : ''}
      ${pts ? `<span class="qbank-badge">${esc(formatViNumber(pts))} điểm</span>` : ''}
    </div>
    ${topic ? `<div class="qbank-topic">Chủ đề: <b>${esc(topic)}</b></div>` : ''}
    ${
      passageHTML
        ? `<div class="qb-preview-section">
            <div class="qb-preview-label">Ngữ liệu đọc hiểu / Bài nghe</div>
            ${passageHTML}
          </div>`
        : ''
    }
    <div class="qb-preview-section">
      <div class="qb-preview-label">Đề bài</div>
      <div class="read-formula">${renderBankStemHTML(q)}</div>
      ${thumbImg ? `<div class="qbank-thumb-wrap"><img class="qbank-thumb" src="${esc(thumbImg.data)}" alt="${esc(thumbImg.caption || 'Hình câu hỏi')}"></div>` : ''}
    </div>
    ${answerBlockHTML}
    ${
      explanationHTML || solutionStepsHTML
        ? `<div class="qb-preview-section">
            <div class="qb-preview-label">Lời giải / Hướng dẫn</div>
            <div class="qb-preview-solution read-formula">${explanationHTML}${solutionStepsHTML}</div>
          </div>`
        : ''
    }
    <div class="qb-preview-foot">
      <button type="button" class="tiny-btn ghost" data-action="close-bank-preview">Đóng</button>
      <button type="button" class="primary" data-action="insert-from-bank" data-id="${esc(item.id)}">＋ Chèn vào đề hiện tại</button>
    </div>
  `;
}

function openBankPreviewDrawer(itemId) {
  if (typeof document === 'undefined') return;
  const drawer = document.getElementById('qb-preview-drawer');
  if (!drawer) return;
  const item = bankCache.find((it) => it && it.id === itemId);
  if (!item) return;
  previewedBankId = itemId;
  drawer.innerHTML = renderBankPreviewDrawerHTML(item);
  drawer.hidden = false;
  document.querySelectorAll('#qbank-list .qbank-card').forEach((card) => {
    card.classList.toggle('is-previewing', card.dataset.bankId === itemId);
  });
}

function closeBankPreviewDrawer() {
  previewedBankId = null;
  if (typeof document === 'undefined') return;
  const drawer = document.getElementById('qb-preview-drawer');
  if (drawer) {
    drawer.hidden = true;
    drawer.innerHTML = '';
  }
  document.querySelectorAll('#qbank-list .qbank-card.is-previewing').forEach((card) => {
    card.classList.remove('is-previewing');
  });
}

export async function openQuestionBank(c) {
  ensureVipStyles();
  clearTimeout(bankSearchTimer);
  bankFilters = {q: '', subject: '', grade: '', topic: '', qtype: '', level: ''};
  bankSelectedIds.clear();
  bankCache = [];
  bankTotal = 0;
  bankHasMore = false;
  bankFacets = null;
  previewedBankId = null;
  c.modal(
    'Ngân hàng câu hỏi thông minh',
    `<div class="qbank-modal">
      <div class="qbank-toolbar">
        <input id="qbank-search" type="text" placeholder="Tìm câu hỏi, chủ đề, thẻ (không dấu)…" aria-label="Tìm trong ngân hàng câu hỏi">
        <button type="button" class="qbank-save-all-btn" data-action="save-all-to-bank">★ Lưu cả đề vào kho</button>
      </div>
      <div class="qbank-filters">
        <select id="qbank-subject" aria-label="Lọc theo môn"><option value="">Tất cả môn</option></select>
        <select id="qbank-grade" aria-label="Lọc theo lớp"><option value="">Tất cả lớp</option></select>
        <select id="qbank-topic" aria-label="Lọc theo chủ đề"><option value="">Tất cả chủ đề</option></select>
        <select id="qbank-qtype" aria-label="Lọc theo dạng câu">
          <option value="">Tất cả dạng</option>
          ${Object.entries(QUESTION_TYPES).map(([k, label]) => `<option value="${esc(k)}">${esc(label)}</option>`).join('')}
        </select>
        <select id="qbank-level" aria-label="Lọc theo mức độ">
          <option value="">Tất cả mức độ</option>
          ${LEVELS.map((label, idx) => `<option value="${idx}">${esc(label)}</option>`).join('')}
        </select>
      </div>
      <div class="qbank-count-row">
        <div id="qbank-count" class="qbank-count">Đang tải…</div>
        <button type="button" id="qbank-reset" class="tiny-btn ghost" data-action="reset-bank-filters" hidden>Xóa bộ lọc</button>
      </div>
      <div class="qbank-batch-bar" role="region" aria-label="Thao tác hàng loạt với câu hỏi đã chọn">
        <div class="qbank-batch-left">
          <button type="button" id="qbank-select-all" class="tiny-btn" data-action="bank-select-all" aria-pressed="false" disabled>Chọn tất cả</button>
          <button type="button" id="qbank-clear-selection" class="tiny-btn ghost" data-action="bank-clear-selection" hidden disabled>Bỏ chọn</button>
          <span id="qbank-selected-count" class="qbank-selected-count" aria-live="polite">Chưa chọn câu nào</span>
        </div>
        <div class="qbank-batch-actions" hidden>
          <button type="button" id="qbank-batch-insert" class="primary tiny-btn" data-action="bank-batch-insert" hidden disabled>＋ Chèn đã chọn</button>
          <button type="button" id="qbank-batch-delete" class="danger tiny-btn" data-action="bank-batch-delete" hidden disabled>Xóa đã chọn</button>
        </div>
      </div>
      <div class="qbank-workspace">
        <div class="qbank-main-col">
          <div id="qbank-list" class="qbank-list"></div>
          <div class="qbank-more-wrap"><button type="button" id="qbank-load-more" data-action="load-more-bank" hidden>Tải thêm</button></div>
        </div>
        <aside id="qb-preview-drawer" class="qb-preview-drawer" aria-label="Xem nhanh câu hỏi" hidden></aside>
      </div>
    </div>`,
    'Lưu câu hỏi hay từ mọi đề thi, tìm không dấu tiếng Việt và chèn lại kèm hoàn tác Ctrl+Z.',
  );

  const modalRoot = document.querySelector('.qbank-modal');
  if (modalRoot) {
    modalRoot.addEventListener('input', (ev) => {
      if (ev.target.id === 'qbank-search') {
        bankFilters.q = ev.target.value;
        clearTimeout(bankSearchTimer);
        bankSearchTimer = setTimeout(() => {
          refreshQuestionBankList(c);
        }, 200);
      }
    });
    modalRoot.addEventListener('change', (ev) => {
      const target = ev.target;
      if (target?.matches?.('.qbank-select, [data-bank-select]')) {
        const itemId = target.dataset.bankSelect || target.value;
        if (itemId) {
          if (target.checked) bankSelectedIds.add(itemId);
          else bankSelectedIds.delete(itemId);
          syncBankSelectionUI();
        }
        return;
      }
      const id = target?.id;
      if (id === 'qbank-subject') {
        bankFilters.subject = target.value;
        bankFilters.topic = '';
        const topicSelect = modalRoot.querySelector('#qbank-topic');
        if (topicSelect) {
          topicSelect.innerHTML = '<option value="">Tất cả chủ đề</option>';
          topicSelect.disabled = true;
        }
      }
      else if (id === 'qbank-grade') bankFilters.grade = target.value;
      else if (id === 'qbank-topic') bankFilters.topic = target.value;
      else if (id === 'qbank-qtype') bankFilters.qtype = target.value;
      else if (id === 'qbank-level') bankFilters.level = target.value;
      else return;
      refreshQuestionBankList(c);
    });
    modalRoot.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-action]');
      const action = btn?.dataset?.action;
      if (!btn || !action || !BANK_MODAL_ACTIONS.has(action)) return;
      ev.preventDefault();
      ev.stopPropagation();
      Promise.resolve(handleVipAction(action, btn, c)).catch((err) => {
        c.toast?.(err?.message || 'Chưa thực hiện được thao tác ngân hàng câu hỏi.');
      });
    });
  }

  await refreshQuestionBankList(c);
}

function attachQuestionPassageToExam(exam, q) {
  if (!exam || !q?.passageId) return;
  const pid = String(q.passageId).trim();
  if (!pid) return;
  const title = q.passageTitle || q.groupTitle || '';
  const lead = q.passageLead || q.groupLead || q.lead || '';
  const text = q.passageText || (typeof q.passage === 'string' ? q.passage : '') || '';
  const richDoc =
    q.passageRichDoc || (q.passage && typeof q.passage === 'object' ? q.passage : null) || null;
  const audio = q.passageAudio || null;
  if (!title && !lead && !text && !richDoc && !audio) return;
  if (!Array.isArray(exam.passages)) exam.passages = [];
  if (exam.passages.some((p) => p && String(p.id ?? '').trim() === pid)) return;
  exam.passages.push({
    id: pid,
    ...(title ? {title: String(title)} : {}),
    ...(lead ? {lead: String(lead)} : {}),
    ...(text ? {text: String(text)} : {}),
    ...(richDoc ? {richDoc: clone(richDoc)} : {}),
    ...(audio ? {audio: clone(audio)} : {}),
  });
}

export function normalizeClonedBankQuestion(rawQuestion, options = {}) {
  const cloned = rawQuestion ? clone(rawQuestion) : null;
  if (!cloned) return null;
  if (!cloned.id) cloned.id = uid();
  cloned.v = 1;
  cloned.check = null;
  for (const staleKey of [
    'approval',
    'verification',
    'generated',
    'answerReview',
    'slotId',
    'cellId',
    'matrixCellId',
  ]) {
    delete cloned[staleKey];
  }
  cloned.type = normalizeAnalyticsType(cloned.type || cloned.qtype);
  if (typeof cloned.topic === 'string') cloned.topic = cloned.topic.normalize('NFC');
  if (typeof cloned.choiceGroup === 'string') cloned.choiceGroup = cloned.choiceGroup.normalize('NFC').trim();
  if (typeof cloned.track === 'string') cloned.track = cloned.track.normalize('NFC').trim();
  if (!Array.isArray(cloned.options)) {
    cloned.options = ['mcq', 'truefalse'].includes(cloned.type) ? ['', '', '', ''] : [];
  }

  const snap = cloned.passageSnapshot && typeof cloned.passageSnapshot === 'object' ? cloned.passageSnapshot : null;
  const sourcePid = String(snap?.sourcePassageId || cloned.passageId || '').trim();
  const hasPassagePayload = Boolean(
    snap ||
      sourcePid ||
      cloned.passageTitle ||
      cloned.passageLead ||
      cloned.passageText ||
      cloned.passageRichDoc ||
      cloned.passageAudio ||
      cloned.passage,
  );
  if (hasPassagePayload) {
    const pidMap = options?.passageIdMap instanceof Map ? options.passageIdMap : null;
    let nextPid = pidMap && sourcePid ? pidMap.get(sourcePid) : '';
    if (!nextPid) {
      nextPid = `p-${uid()}`;
      if (pidMap && sourcePid) pidMap.set(sourcePid, nextPid);
    }
    cloned.passageId = nextPid;
    if (snap) {
      if (snap.title && !cloned.passageTitle) cloned.passageTitle = String(snap.title);
      if (snap.lead && !cloned.passageLead) cloned.passageLead = String(snap.lead);
      if (snap.text && !cloned.passageText) cloned.passageText = String(snap.text);
      if (snap.richDoc && !cloned.passageRichDoc) cloned.passageRichDoc = clone(snap.richDoc);
      if (snap.audio && !cloned.passageAudio) cloned.passageAudio = clone(snap.audio);
    }
  }
  delete cloned.passageSnapshot;

  return cloned;
}

async function insertFromBank(c, itemId) {
  if (!itemId) return null;
  const originExamId = typeof c?.exam === 'function' ? c.exam()?.id : activeCtx?.exam?.()?.id;
  const res = await vipApi(`/api/question-bank/${encodeURIComponent(itemId)}/clone`, {method: 'POST'});
  const currentExam = typeof c?.exam === 'function' ? c.exam() : activeCtx?.exam?.();
  if (!currentExam || currentExam.id !== originExamId) {
    c.toast?.('Đã chuyển sang đề khác, thao tác chèn câu đã được hủy.');
    return null;
  }
  const cloned = normalizeClonedBankQuestion(res?.question);
  if (!cloned) throw new Error('Không lấy được bản sao câu hỏi từ Ngân hàng.');
  const clonedKey = bankStemKeyFromQuestion(cloned);
  const existingQuestions = Array.isArray(currentExam?.questions) ? currentExam.questions : [];
  const dupIdx =
    clonedKey.length >= 6
      ? existingQuestions.findIndex((eq) => bankStemKeyFromQuestion(eq) === clonedKey)
      : -1;
  c.change('Chèn câu từ Ngân hàng câu hỏi', (e) => {
    if (!Array.isArray(e.docs)) e.docs = [];
    e.questions.push(cloned);
    attachQuestionPassageToExam(e, cloned);
    check(e, cloned);
  });
  if (typeof c.getViewMode === 'function' && c.getViewMode() !== 'workspace') {
    c.setViewMode?.('workspace');
  }
  c.setSelected?.(cloned.id);
  paintQuestionBankList();
  c.toast(
    dupIdx >= 0
      ? `Đã chèn câu hỏi từ Ngân hàng vào đề (trùng nội dung với Câu ${dupIdx + 1} · Ctrl+Z để hoàn tác).`
      : 'Đã chèn câu hỏi từ Ngân hàng vào đề (Ctrl+Z để hoàn tác).'
  );
  return cloned;
}

export async function insertSelectedFromBank(c, explicitIds = null) {
  const originExamId = typeof c?.exam === 'function' ? c.exam()?.id : activeCtx?.exam?.()?.id;
  const targetIds = resolveSelectedBankIds(explicitIds ?? [...bankSelectedIds]);
  if (!targetIds.length) {
    c.toast('Chọn ít nhất một câu hỏi trong Ngân hàng để chèn vào đề.');
    return [];
  }

  const passageIdMap = new Map();
  const clonedQuestions = [];
  const succeededIds = [];
  let firstError = null;
  for (const id of targetIds) {
    const loopExamId = typeof c?.exam === 'function' ? c.exam()?.id : activeCtx?.exam?.()?.id;
    if (loopExamId !== originExamId) break;
    try {
      const res = await vipApi(`/api/question-bank/${encodeURIComponent(id)}/clone`, {method: 'POST'});
      const afterId = typeof c?.exam === 'function' ? c.exam()?.id : activeCtx?.exam?.()?.id;
      if (afterId !== originExamId) break;
      const cloned = normalizeClonedBankQuestion(res?.question, {passageIdMap});
      if (!cloned) throw new Error('Không lấy được bản sao câu hỏi từ Ngân hàng.');
      clonedQuestions.push(cloned);
      succeededIds.push(id);
    } catch (err) {
      if (!firstError) firstError = err;
    }
  }

  const currentExam = typeof c?.exam === 'function' ? c.exam() : activeCtx?.exam?.();
  if (!currentExam || currentExam.id !== originExamId) {
    c.toast?.('Đã chuyển sang đề khác, thao tác chèn hàng loạt đã được hủy.');
    return [];
  }

  if (!clonedQuestions.length) {
    throw firstError || new Error('Không chèn được các câu hỏi đã chọn từ Ngân hàng.');
  }

  c.change(`Chèn ${clonedQuestions.length} câu từ Ngân hàng câu hỏi`, (e) => {
    if (!Array.isArray(e.docs)) e.docs = [];
    for (const q of clonedQuestions) {
      e.questions.push(q);
      attachQuestionPassageToExam(e, q);
      check(e, q);
    }
  });
  if (typeof c.getViewMode === 'function' && c.getViewMode() !== 'workspace') {
    c.setViewMode?.('workspace');
  }
  c.setSelected?.(clonedQuestions[0].id);

  for (const id of succeededIds) {
    bankSelectedIds.delete(id);
  }
  syncBankSelectionUI();

  const failedCount = targetIds.length - succeededIds.length;
  c.toast(
    failedCount
      ? `Đã chèn ${clonedQuestions.length} câu vào đề (${failedCount} câu chưa lấy được · Ctrl+Z để hoàn tác).`
      : `Đã chèn ${clonedQuestions.length} câu hỏi từ Ngân hàng vào đề (Ctrl+Z để hoàn tác).`,
  );
  return clonedQuestions;
}

async function deleteBankItem(c, itemId) {
  if (!itemId) return;
  await vipApi(`/api/question-bank/${encodeURIComponent(itemId)}`, {method: 'DELETE'});
  bankCache = bankCache.filter((it) => it.id !== itemId);
  bankSelectedIds.delete(itemId);
  if (previewedBankId === itemId) closeBankPreviewDrawer();
  bankTotal = Math.max(bankCache.length, bankTotal - 1);
  paintQuestionBankList();
  c.toast('Đã xóa câu hỏi khỏi Ngân hàng.');
}

export async function deleteSelectedFromBank(c, explicitIds = null) {
  const targetIds = resolveSelectedBankIds(explicitIds ?? [...bankSelectedIds]);
  if (!targetIds.length) {
    c.toast('Chọn ít nhất một câu hỏi trong Ngân hàng để xóa.');
    return [];
  }

  const deletedIds = [];
  let firstError = null;
  for (const id of targetIds) {
    try {
      await vipApi(`/api/question-bank/${encodeURIComponent(id)}`, {method: 'DELETE'});
      deletedIds.push(id);
    } catch (err) {
      if (err?.status === 404) {
        deletedIds.push(id);
      } else if (!firstError) {
        firstError = err;
      }
    }
  }

  if (!deletedIds.length) {
    throw firstError || new Error('Không xóa được các câu hỏi đã chọn khỏi Ngân hàng.');
  }

  const deletedSet = new Set(deletedIds);
  bankCache = bankCache.filter((it) => !deletedSet.has(it.id));
  for (const id of deletedIds) {
    bankSelectedIds.delete(id);
  }
  if (previewedBankId && deletedSet.has(previewedBankId)) {
    closeBankPreviewDrawer();
  }
  bankTotal = Math.max(bankCache.length, bankTotal - deletedIds.length);
  paintQuestionBankList();

  const failedCount = targetIds.length - deletedIds.length;
  c.toast(
    failedCount
      ? `Đã xóa ${deletedIds.length} câu khỏi Ngân hàng (${failedCount} câu lỗi chưa xóa).`
      : `Đã xóa ${deletedIds.length} câu hỏi đã chọn khỏi Ngân hàng.`,
  );
  return deletedIds;
}

let analyticsRequest = 0;
export async function openExamAnalytics(c) {
  ensureVipStyles();
  const request = ++analyticsRequest;
  const e = clone(c.exam());
  if (!e?.questions?.some(hasQuestionContent)) {
    c.toast('Đề chưa có nội dung để phân tích.');
    return;
  }
  const signature = examAnalyticsSignature(e);
  c.modal(
    'Phân tích chất lượng & Ma trận đề',
    '<div class="busy"><span class="spinner"></span>Đang phân tích cấu trúc, mức độ nhận thức và đáp án của đề…</div>',
    `${esc(e.title)} · ${e.questions.length} câu`,
  );
  const openedDialog = document.querySelector('#dialog');
  const openedBody = openedDialog?.querySelector('.modal-body');
  const pendingHTML = openedBody?.innerHTML;
  let report = null;
  let clientFallback = false;
  try {
    report = await vipApi('/api/exams/analyze', {method: 'POST', body: {exam: e}});
  } catch {
    report = computeClientAnalyticsSummary(e);
    clientFallback = true;
  }
  const dialog = document.querySelector('#dialog');
  if (request !== analyticsRequest || !dialog?.open || dialog !== openedDialog
      || dialog.querySelector('.modal-body') !== openedBody
      || openedBody?.innerHTML !== pendingHTML
      || examAnalyticsSignature(c.exam()) !== signature) return;
  const body = dialog.querySelector('.modal-body');
  if (body) {
    body.innerHTML = renderAnalyticsModalHTML(report, e, {clientFallback});
  }
}

function normalizeAuditText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('vi-VN');
}

function decodeHtmlEntities(text) {
  return String(text ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function htmlToAuditPlainText(htmlContent) {
  const withoutBlocks = String(htmlContent ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/?(?:p|div|li|tr|h[1-6]|br|section|article|blockquote|aside|td|th|header|footer)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutBlocks);
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectStudentAllowlistCorpus(exam) {
  if (!exam || typeof exam !== 'object') return '';
  const chunks = [];
  const pushText = (val) => {
    const clean = normalizeAuditText(val);
    if (clean) chunks.push(clean);
  };
  const pushDoc = (doc) => {
    if (!doc || typeof doc !== 'object') return;
    try {
      pushText(documentPlain(doc));
    } catch {
      // ignore malformed doc
    }
  };
  for (const key of ['title', 'school', 'department', 'subject', 'grade', 'instructions']) {
    pushText(exam[key]);
  }
  if (exam.quote?.text) pushText(exam.quote.text);
  if (Array.isArray(exam.data)) {
    for (const row of exam.data) pushText(row?.label);
  }
  const rawPassages = exam.passages;
  const passageList = Array.isArray(rawPassages)
    ? rawPassages
    : rawPassages && typeof rawPassages === 'object'
      ? Object.values(rawPassages)
      : [];
  for (const p of passageList) {
    if (typeof p === 'string') pushText(p);
    else if (p && typeof p === 'object') {
      for (const k of ['title', 'lead', 'text', 'description', 'passageTitle', 'passageLead', 'passageText']) {
        pushText(p[k]);
      }
      if (p.richDoc) pushDoc(p.richDoc);
    }
  }
  for (const q of Array.isArray(exam.questions) ? exam.questions : []) {
    if (!q || typeof q !== 'object') continue;
    for (const k of ['stem', 'passageTitle', 'passageLead', 'passageText', 'groupTitle', 'groupLead', 'lead']) {
      pushText(q[k]);
    }
    if (q.richDoc) pushDoc(q.richDoc);
    for (const opt of Array.isArray(q.options) ? q.options : []) pushText(opt);
    for (const doc of Array.isArray(q.optionDocs) ? q.optionDocs : []) pushDoc(doc);
    for (const tbl of Array.isArray(q.tables) ? q.tables : []) {
      pushText(tbl?.caption || tbl?.title);
      for (const h of Array.isArray(tbl?.headers) ? tbl.headers : []) pushText(h);
      for (const row of Array.isArray(tbl?.rows) ? tbl.rows : []) {
        for (const cell of Array.isArray(row) ? row : []) {
          if (cell && typeof cell === 'object') {
            if (cell.type === 'doc') pushDoc(cell);
            else pushText(cell.text || cell.caption);
          } else {
            pushText(cell);
          }
        }
      }
    }
    for (const im of Array.isArray(q.images) ? q.images : []) pushText(im?.caption);
    if (q.figure?.caption) pushText(q.figure.caption);
    for (const f of Array.isArray(q.formulas) ? q.formulas : []) pushText(f?.latex);
  }
  return chunks.join(' \n ');
}

function extractAuditTextChunks(value, out = [], depth = 0) {
  if (value == null || depth > 5) return out;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractAuditTextChunks(item, out, depth + 1);
    return out;
  }
  if (typeof value === 'object') {
    if (value.type === 'doc' && Array.isArray(value.content)) {
      const plain = String(documentPlain(value) || '').trim();
      if (plain) out.push(plain);
      return out;
    }
    for (const key of ['text', 'content', 'body', 'message', 'reason', 'explanation', 'solution', 'summary', 'note', 'comment', 'criterion', 'step', 'quote', 'answer', 'answerText']) {
      if (value[key] != null) extractAuditTextChunks(value[key], out, depth + 1);
    }
    if (value.richDoc) extractAuditTextChunks(value.richDoc, out, depth + 1);
    if (value.optionVerdicts && typeof value.optionVerdicts === 'object') {
      extractAuditTextChunks(Object.values(value.optionVerdicts), out, depth + 1);
    }
    if (Array.isArray(value.issues)) extractAuditTextChunks(value.issues, out, depth + 1);
    if (Array.isArray(value.steps)) extractAuditTextChunks(value.steps, out, depth + 1);
  }
  return out;
}

export function redactExamForStudent(exam) {
  if (!exam || typeof exam !== 'object') return {questions: []};
  const cleaned = clone(exam);
  for (const secretKey of [
    'chat',
    'history',
    'undo',
    'redo',
    'appliedPrefs',
    'aiConfig',
    'apiKey',
    'secret',
    'token',
    'notes',
    'aiNotes',
    'aiPendingPatch',
    'draftWarnings',
    'isDraft',
    'activeAIJob',
    'aiPlan',
    'aiClarification',
    'markingGuidance',
    'comments',
    'comment',
    'teacherNote',
    'reviewNotes',
    'graderNote',
    'answerKey',
    'solutionSteps',
    'solutionStepsDoc',
    'solutionDoc',
    'independentCheck',
  ]) {
    delete cleaned[secretKey];
  }
  if (Array.isArray(cleaned.questions)) {
    for (const q of cleaned.questions) {
      if (!q || typeof q !== 'object') continue;
      q.answer = null;
      q.answerKnown = false;
      for (const key of [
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
        'variantOptionNote',
        'evidence',
        'check',
        'approval',
        'verification',
        'generated',
        'notes',
        'aiNotes',
        'aiDraft',
        'aiSummary',
        'solutionSummary',
        'solutionBasis',
        'aiPendingPatch',
        'aiPlan',
        'aiClarification',
        'activeAIJob',
        'markingGuidance',
        'comments',
        'comment',
        'teacherNote',
        'teacherComment',
        'reviewNotes',
        'graderNote',
        'gradingNotes',
        'rubricDoc',
        'draftWarnings',
        'isDraft',
        'answerKey',
        'answerOriginal',
        'answerReview',
      ]) {
        delete q[key];
      }
    }
  }
  return cleaned;
}

export function auditExportOutputByRole(htmlContent, exam = null, {role = 'student', kind = 'exam'} = {}) {
  const raw = String(htmlContent ?? '');
  const normRole = role === 'teacher' ? 'teacher' : 'student';
  const violations = [];
  const plainText = htmlToAuditPlainText(raw);
  const plainNorm = normalizeAuditText(plainText);

  if (normRole === 'student') {
    if (kind === 'answer-key-rubric') {
      violations.push('Bản Đáp án & Barem chỉ dành cho vai trò Giáo viên.');
      return {ok: false, role: normRole, kind, violations};
    }

    if (
      /class\s*=\s*["'][^"']*\b(?:is-correct-option|is-correct|question-draft-note|draft-banner|rubric-title|rubric-table|teacher-badge|is-filled|dual-solution-grid|dual-solution-col|solution-steps|solution-short-view|teacher-note|grader-note|q-matrix-bar|q-more-actions)\b/i.test(
        raw,
      )
    ) {
      violations.push('Phát hiện đánh dấu giao diện đáp án hoặc ghi chú giáo viên trong bản học sinh.');
    }
    if (/data-filled\s*=\s*["']true["']/i.test(raw)) {
      violations.push('Phát hiện ô tô sẵn đáp án trong bản học sinh.');
    }
    if (
      /<b[^>]*>\s*(?:Lời giải tham khảo|Hướng dẫn giải|Hướng dẫn chấm|Đáp án lưu:|Giải từng bước:|Đáp án\s+(?:[A-F]\b|Đúng|Sai|Chưa nhập đáp án|[0-9]+(?:[.,/][0-9]+)?))/i.test(
        raw,
      )
    ) {
      violations.push('Phát hiện thẻ nhãn đáp án hoặc lời giải trong bản học sinh.');
    }

    const forbiddenPhrases = [
      'BẢN GIÁO VIÊN',
      'BẢN DÀNH CHO GIÁO VIÊN',
      'Bản đáp án giáo viên',
      'Đối chiếu đáp án · Bản giáo viên',
      'ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM',
      'HƯỚNG DẪN CHẤM VÀ BIỂU ĐIỂM',
      'BẢN NHÁP — CẦN RÀ SOÁT TRƯỚC KHI PHÁT',
      'Giáo viên đã duyệt bản hiện tại.',
      'Chưa được giáo viên duyệt bản hiện tại.',
      'Đối chiếu giải độc lập',
      'Lời giải người ra đề',
      'Giải từng bước:',
      'Bản nháp do thầy cô biên soạn',
      'VÍ DỤ MẪU',
      'Ghi chú chấm',
      'Ghi chú giáo viên',
      'Đề mẫu dùng để trải nghiệm',
      'Ngữ liệu tự soạn minh họa',
      'Ngữ liệu chưa duyệt',
    ];
    for (const phrase of forbiddenPhrases) {
      if (plainNorm.includes(normalizeAuditText(phrase))) {
        violations.push(`Xuất hiện nhãn dành riêng cho giáo viên: "${phrase}".`);
      }
    }

    if (
      /(?:^|\n)\s*(?:Lời giải tham khảo|Hướng dẫn chấm|Hướng dẫn giải|Đáp án lưu:|Giải từng bước:)/im.test(plainText) ||
      /(?:^|\n)\s*Đáp án\s+(?:[A-F]\b(?:\s*\(|[.:]|$)|Đúng\b|Sai\b|lưu:|chưa nhập)/im.test(plainText)
    ) {
      violations.push('Xuất hiện dòng đáp án hoặc hướng dẫn chấm trong bản học sinh.');
    }

    if (exam && Array.isArray(exam.questions)) {
      const allowCorpus = collectStudentAllowlistCorpus(exam);
      const hasChunkLeak = (value, minLen = 6) => {
        const chunks = extractAuditTextChunks(value);
        for (const chunk of chunks) {
          const norm = normalizeAuditText(chunk);
          if (norm.length >= minLen && !allowCorpus.includes(norm) && plainNorm.includes(norm)) {
            return true;
          }
        }
        return false;
      };
      exam.questions.forEach((q, idx) => {
        if (!q || typeof q !== 'object') return;
        const expText = q.explanation || (q.explanationDoc ? documentPlain(q.explanationDoc) : '');
        const expNorm = normalizeAuditText(expText);
        if (expNorm.length >= 6 && !allowCorpus.includes(expNorm) && plainNorm.includes(expNorm)) {
          violations.push(`Lộ lời giải của Câu ${idx + 1} trong bản xuất học sinh.`);
        }
        const solNorm = normalizeAuditText(q.solution || '');
        if (solNorm.length >= 6 && !allowCorpus.includes(solNorm) && plainNorm.includes(solNorm)) {
          violations.push(`Lộ lời giải của Câu ${idx + 1} trong bản xuất học sinh.`);
        }
        if (hasChunkLeak([q.solutionSteps, q.solutionStepsDoc, q.solutionDoc], 6)) {
          violations.push(`Lộ lời giải từng bước của Câu ${idx + 1} trong bản xuất học sinh.`);
        }
        if (q.independentCheck && hasChunkLeak(q.independentCheck, 6)) {
          violations.push(`Lộ kết quả đối chiếu giải độc lập của Câu ${idx + 1} trong bản xuất học sinh.`);
        }
        if (
          hasChunkLeak(
            [
              q.comments,
              q.comment,
              q.teacherNote,
              q.reviewNotes,
              q.graderNote,
              q.notes,
              q.aiNotes,
              q.draftWarnings,
              q.markingGuidance,
              q.aiPendingPatch,
              q.aiPlan,
              q.aiClarification,
              q.answerKey,
            ],
            6,
          )
        ) {
          violations.push(`Lộ ghi chú giáo viên hoặc bản nháp của Câu ${idx + 1} trong bản xuất học sinh.`);
        }
        for (const step of Array.isArray(q.rubric) ? q.rubric : []) {
          const stepRaw =
            typeof step === 'string'
              ? step
              : step?.text || step?.criterion || step?.content || step?.step || (step?.richDoc ? documentPlain(step.richDoc) : '');
          const stepNorm = normalizeAuditText(stepRaw);
          if (stepNorm.length >= 6 && !allowCorpus.includes(stepNorm) && plainNorm.includes(stepNorm)) {
            violations.push(`Lộ tiêu chí barem của Câu ${idx + 1} trong bản xuất học sinh.`);
            break;
          }
        }
        if (normalizeAnalyticsType(q.type) === 'short' && q.answerText != null) {
          const ansNorm = normalizeAuditText(q.answerText);
          if (ansNorm.length >= 2 && !allowCorpus.includes(ansNorm)) {
            const longTextLeak = ansNorm.length >= 8 && /[a-zà-ỹ]/i.test(ansNorm) && plainNorm.includes(ansNorm);
            const keyedLeak = new RegExp(`(?:đáp\\s*án|lời\\s*giải)[^\\n]{0,24}${escapeRegExp(ansNorm)}`, 'i').test(plainText);
            if (longTextLeak || keyedLeak) {
              violations.push(`Lộ đáp án trả lời ngắn của Câu ${idx + 1} trong bản xuất học sinh.`);
            }
          }
        }
        for (const ev of Array.isArray(q.evidence) ? q.evidence : []) {
          const evNorm = normalizeAuditText(ev?.quote || '');
          if (evNorm.length >= 10 && !allowCorpus.includes(evNorm) && plainNorm.includes(evNorm)) {
            violations.push(`Lộ trích dẫn lời giải của Câu ${idx + 1} trong bản xuất học sinh.`);
            break;
          }
        }
      });

      for (const msg of Array.isArray(exam.chat) ? exam.chat : []) {
        const msgNorm = normalizeAuditText(msg?.text || '');
        if (msgNorm.length >= 12 && !allowCorpus.includes(msgNorm) && plainNorm.includes(msgNorm)) {
          violations.push('Lộ nội dung hội thoại trợ lý trong bản xuất học sinh.');
          break;
        }
      }
      if (
        hasChunkLeak(
          [
            exam.comments,
            exam.comment,
            exam.teacherNote,
            exam.reviewNotes,
            exam.graderNote,
            exam.notes,
            exam.aiNotes,
            exam.draftWarnings,
            exam.markingGuidance,
            exam.aiPendingPatch,
            exam.aiPlan,
            exam.aiClarification,
            exam.answerKey,
          ],
          6,
        )
      ) {
        violations.push('Lộ ghi chú giáo viên hoặc dữ liệu nội bộ trong bản xuất học sinh.');
      }
    }
  } else {
    if (kind === 'exam') {
      if (plainNorm.includes('bản học sinh') && plainNorm.includes('không kèm đáp án')) {
        violations.push('Đầu ra bản giáo viên đang mang nhãn của bản học sinh.');
      }
      if (Array.isArray(exam?.questions) && exam.questions.length > 0) {
        const hasTeacherSignal =
          plainNorm.includes('bản giáo viên') ||
          plainNorm.includes('đáp án') ||
          plainNorm.includes('lời giải tham khảo') ||
          plainNorm.includes('hướng dẫn chấm') ||
          plainNorm.includes('hướng dẫn giải');
        if (!hasTeacherSignal) {
          violations.push('Bản xuất giáo viên thiếu phần hiển thị đáp án hoặc hướng dẫn chấm.');
        }
      }
    } else if (kind === 'answer-key-rubric') {
      if (!plainNorm.includes('giáo viên') && !plainNorm.includes('đáp án')) {
        violations.push('Bản Đáp án & Barem thiếu nhận diện bản dành cho giáo viên.');
      }
    } else if (kind === 'omr') {
      if (!/teacher-badge/i.test(raw) && !plainNorm.includes('bản đáp án giáo viên')) {
        violations.push('Phiếu OMR giáo viên thiếu nhãn nhận diện bản đáp án giáo viên.');
      }
    }
  }

  return {ok: violations.length === 0, role: normRole, kind, violations};
}

export function auditOmrOutputByRole(htmlContent, {teacher = false} = {}) {
  const raw = String(htmlContent ?? '');
  const base = auditExportOutputByRole(raw, null, {role: teacher ? 'teacher' : 'student', kind: 'omr'});
  const violations = [...base.violations];
  if (!teacher) {
    if (/<td[^>]*class\s*=\s*["'][^"']*\bwrite-cell\b[^"']*["'][^>]*>[^<\s]+<\/td>/i.test(raw)) {
      violations.push('Phiếu OMR học sinh có ô điền sẵn đáp án hoặc mã đề.');
    }
  }
  return {ok: violations.length === 0, role: base.role, kind: 'omr', violations};
}

function getIssueFocusTarget(cardEl, issueCode) {
  if (!cardEl) return null;
  if (issueCode === 'missing_explanation') {
    const exp = cardEl.querySelector('textarea[data-q-field="explanation"]');
    if (exp) return exp;
  }
  if (ANSWER_ISSUE_CODES.has(issueCode)) {
    const ans = cardEl.querySelector(
      '.answer-area [data-q-field="answer"], .answer-area [data-q-field="answerText"], .answer-area [data-q-field="truthValue"], .option-answer-btn',
    );
    if (ans) return ans;
  }
  return cardEl.querySelector('.stem-editor .tiptap, textarea.stem, [contenteditable="true"]') || cardEl;
}

export async function jumpToIssueQuestion(c, node) {
  const e = c.exam();
  const originExamId = e?.id;
  const modalEl =
    node?.closest?.('.analytics-modal') ||
    (typeof document !== 'undefined' ? document.querySelector('#dialog .analytics-modal') : null);
  const modalExamId = modalEl?.dataset?.examId || '';
  if (modalExamId && originExamId && modalExamId !== String(originExamId)) {
    c.toast?.('Báo cáo phân tích thuộc đề khác với đề đang mở.');
    return false;
  }
  const qIdAttr = node?.dataset?.qId || '';
  const rawIdx = node?.dataset?.qIndex;
  const qIdx = rawIdx !== undefined && rawIdx !== null && String(rawIdx).trim() !== '' ? Number(rawIdx) : NaN;
  const issueCode = node?.dataset?.issueCode || '';
  const issueTarget = resolveAnalyticsIssueTarget({questionId: qIdAttr, questionIndex: qIdx}, e);
  const target = issueTarget && e.questions[issueTarget.questionIndex];
  if (!target) {
    c.toast('Không tìm thấy câu hỏi tương ứng trên trang đề.');
    return false;
  }

  if (typeof c.getViewMode === 'function' && c.getViewMode() !== 'workspace') {
    c.setViewMode?.('workspace');
  }
  if (ANSWER_ISSUE_CODES.has(issueCode) && typeof c.isTeacher === 'function' && !c.isTeacher() && typeof c.act === 'function') {
    await c.act('view-teacher');
    if (c.exam()?.id !== originExamId) return false;
  }
  c.setSelected?.(target.id);
  if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('question-selected', {detail: {id: target.id}}));
  }

  const focusAndHighlight = () => {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.outline-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.id === target.id);
    });
    const el = document.getElementById('q-' + target.id);
    if (!el) return;
    el.scrollIntoView?.({block: 'center', behavior: 'smooth'});
    el.classList.add('is-jump-highlight');
    setTimeout(() => el.classList.remove('is-jump-highlight'), 1400);
    const focusEl = getIssueFocusTarget(el, issueCode);
    if (focusEl === el && !el.hasAttribute('tabindex')) {
      el.setAttribute('tabindex', '-1');
    }
    focusEl?.focus?.({preventScroll: true});
  };

  if (typeof document !== 'undefined') {
    const layer2 = document.querySelector('#dialog-layer2');
    if (layer2?.open) layer2.close();
    const dialog = document.querySelector('#dialog');
    if (dialog?.open) {
      dialog.addEventListener('close', () => setTimeout(focusAndHighlight, 0), {once: true});
      dialog.close();
      return true;
    }
  }

  focusAndHighlight();
  return true;
}

function readExportVariantFromDom(originExam = null) {
  if (typeof document === 'undefined') return null;
  const codeEl = document.querySelector('#export-variant-code');
  const rawCode = codeEl?.value;
  if (rawCode === undefined || rawCode === null || rawCode === '') return null;
  const offset = Number(rawCode);
  if (!Number.isInteger(offset) || offset < 0) return null;
  const allInputs = [...document.querySelectorAll('#export-variants input[data-kind]')];
  if (allInputs.length < 2) return null;

  const questions = Array.isArray(originExam?.questions) ? originExam.questions : [];
  const qById = new Map();
  const resolvedGroups = questions.length ? resolveQuestionChoiceGroups(questions, originExam?.matrix) : [];
  const groupById = new Map();
  questions.forEach((q, idx) => {
    if (q?.id) {
      qById.set(String(q.id), q);
      groupById.set(String(q.id), resolvedGroups[idx] || '');
    }
  });

  const runs = [];
  let curSig = null;
  let curItems = [];
  for (const el of allInputs) {
    const id = String(el.value || '').trim();
    if (!id) continue;
    const q = qById.get(id);
    const type = String(el.dataset.kind || q?.type || 'mcq').trim() || 'mcq';
    const hasTable =
      el.dataset.hasTable === 'true' ||
      el.dataset.table === 'true' ||
      (q ? usesTable(q) : false);
    const secId = el.dataset.sectionId ?? (q?.sectionId == null ? null : String(q.sectionId));
    const rawGroup =
      el.dataset.choiceGroup ?? groupById.get(id) ?? q?.choiceGroup ?? q?.track ?? '';
    const choiceGroup = String(rawGroup).normalize('NFC').trim().toLocaleLowerCase('vi-VN');
    const sig = JSON.stringify([type, hasTable, secId, choiceGroup]);
    const item = {
      id,
      type,
      checked: Boolean(el.checked),
      unitKey: el.dataset.unit || id,
    };
    if (sig !== curSig) {
      if (curItems.length) runs.push(curItems);
      curSig = sig;
      curItems = [item];
    } else {
      curItems.push(item);
    }
  }
  if (curItems.length) runs.push(curItems);

  const shuffleEl = document.querySelector('#export-shuffle-options');
  const shuffleOptions = Boolean(shuffleEl?.checked && !shuffleEl.disabled);
  const activeSections = [];
  for (const run of runs) {
    const chosen = run.filter((item) => item.checked);
    if (chosen.length < 2) continue;
    const unitCount = new Set(chosen.map((item) => item.unitKey).filter(Boolean)).size;
    if (unitCount < 2) continue;
    const secType = chosen[0].type;
    activeSections.push({
      unitCount,
      questionIds: chosen.map((item) => item.id),
      shuffleOptions: (secType === 'mcq' || secType === 'multiple_choice') && shuffleOptions,
    });
  }

  const maxUnits = activeSections.length
    ? Math.max(...activeSections.map((sec) => sec.unitCount))
    : 0;
  if (!activeSections.length || maxUnits < 2) return null;

  return {
    questionIds: activeSections.flatMap((sec) => sec.questionIds),
    shuffleOptions,
    sections: activeSections.map(({questionIds, shuffleOptions: shuf}) => ({
      questionIds,
      shuffleOptions: shuf,
    })),
    offset,
  };
}

export async function exportOmrSheet(c, {teacher = false, format = 'html'} = {}) {
  const isTeacher = Boolean(teacher);
  const originExam = typeof c?.exam === 'function' ? c.exam() : null;
  const originExamId = originExam?.id;
  const rawExam = clone(originExam);
  c?.applyExportDialogOverrides?.(rawExam);
  const payloadExam = isTeacher ? rawExam : redactExamForStudent(rawExam);
  const variant =
    typeof c?.getExportVariant === 'function'
      ? c.getExportVariant()
      : readExportVariantFromDom(originExam);
  const hasValidVariantOffset = Boolean(
    variant && Number.isInteger(variant.offset) && variant.offset >= 0,
  );
  const codeSelect = typeof document !== 'undefined' ? document.querySelector('#export-variant-code') : null;
  const rawCode = codeSelect?.value;
  const parsedCode = rawCode !== undefined && rawCode !== '' ? Number(rawCode) : NaN;
  const dialogExamCode = typeof document !== 'undefined' ? String(document.querySelector('#export-exam-code')?.value || '').trim() : '';
  const variantCode = hasValidVariantOffset
    ? String(101 + variant.offset)
    : Number.isInteger(parsedCode) && parsedCode >= 0
      ? String(101 + parsedCode)
      : (dialogExamCode || String(rawExam?.variantCode || rawExam?.examCode || '').trim() || '101');

  if (payloadExam && typeof payloadExam === 'object') {
    payloadExam.variantCode = variantCode;
    payloadExam.examCode = variantCode;
  }

  const result = await vipApi('/api/exports/omr-sheet', {
    method: 'POST',
    body: {exam: payloadExam, teacher: isTeacher, variantCode, format, ...(variant ? {variant} : {})},
  });
  if (typeof c?.exam === 'function' && c.exam()?.id !== originExamId) {
    c.toast?.('Đã chuyển sang đề khác, thao tác xuất phiếu OMR đã được hủy.');
    return null;
  }

  if (format === 'pdf') {
    if (result?.html) {
      const audit = auditOmrOutputByRole(result.html, {teacher: isTeacher});
      if (!audit.ok) {
        throw new Error(`Kiểm tra đầu ra phiếu OMR thất bại: ${audit.violations[0]}`);
      }
    }
    if (!result?.downloadUrl) throw new Error('Máy chủ chưa trả đường dẫn tải phiếu OMR PDF.');
    const link = document.createElement('a');
    link.href = result.downloadUrl;
    link.download = result.name || (isTeacher ? `Phieu-OMR-Dap-An-GV-${variantCode}.pdf` : `Phieu-OMR-${variantCode}.pdf`);
    document.body.append(link);
    link.click();
    link.remove();
    c.toast(
      isTeacher
        ? `Đã tải Phiếu OMR đáp án giáo viên PDF (${result.name || 'Bộ GD&ĐT 2025'}).`
        : `Đã tải phiếu tô OMR PDF (${result.name || 'Bộ GD&ĐT 2025'}).`,
    );
    return result;
  }

  if (result?.html) {
    const audit = auditOmrOutputByRole(result.html, {teacher: isTeacher});
    if (!audit.ok) {
      throw new Error(`Kiểm tra đầu ra phiếu OMR thất bại: ${audit.violations[0]}`);
    }
    const win = window.open('about:blank', '_blank');
    if (win) {
      win.document.write(result.html);
      win.document.close();
      c.toast(isTeacher ? 'Đã mở Phiếu OMR đáp án giáo viên (Bộ GD&ĐT 2025).' : 'Đã mở Phiếu tô OMR học sinh A4 (Bộ GD&ĐT 2025).');
      return result;
    }
  }
  if (result?.downloadUrl) {
    window.open(result.downloadUrl, '_blank', 'noopener');
    c.toast('Đã xuất Phiếu tô OMR (Bộ GD&ĐT 2025).');
    return result;
  }
  throw new Error('Không thể mở bản xem in phiếu OMR.');
}

function clearOutlineDragClasses() {
  document
    .querySelectorAll('.outline-item.is-dragging, .outline-item.is-drop-before, .outline-item.is-drop-after')
    .forEach((node) => node.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after'));
}

function markOutlineItemsDraggable() {
  document.querySelectorAll('.side-content .outline-item[data-id], .outline .outline-item[data-id]').forEach((item) => {
    item.setAttribute('draggable', 'true');
  });
}

export function bindOutlineDragReorder(c) {
  activeCtx = c;
  markOutlineItemsDraggable();

  if (!dragState.refreshBound) {
    dragState.refreshBound = true;
    document.addEventListener('studio-refreshed', markOutlineItemsDraggable);
  }

  if (dragState.listenersBound) return;
  dragState.listenersBound = true;

  const findOutlineItem = (target) => target?.closest?.('.side-content .outline-item[data-id], .outline .outline-item[data-id]') || null;

  document.addEventListener('dragstart', (event) => {
    const item = findOutlineItem(event.target);
    if (!item) return;
    const id = item.dataset.id;
    if (!id) return;
    dragState.draggedId = id;
    item.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    }
  });

  document.addEventListener('dragover', (event) => {
    if (!dragState.draggedId) return;
    const item = findOutlineItem(event.target);
    if (!item || item.dataset.id === dragState.draggedId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = item.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    document
      .querySelectorAll('.outline-item.is-drop-before, .outline-item.is-drop-after')
      .forEach((n) => {
        if (n !== item) n.classList.remove('is-drop-before', 'is-drop-after');
      });
    item.classList.toggle('is-drop-before', !after);
    item.classList.toggle('is-drop-after', after);
  });

  document.addEventListener('dragleave', (event) => {
    if (!dragState.draggedId) return;
    const item = findOutlineItem(event.target);
    if (!item) return;
    if (event.relatedTarget && item.contains(event.relatedTarget)) return;
    item.classList.remove('is-drop-before', 'is-drop-after');
  });

  document.addEventListener('drop', (event) => {
    const draggedId = dragState.draggedId;
    if (!draggedId) return;
    const item = findOutlineItem(event.target);
    if (!item) {
      dragState.draggedId = null;
      clearOutlineDragClasses();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const targetId = item.dataset.id;
    const position = item.classList.contains('is-drop-after') ? 'after' : 'before';
    dragState.draggedId = null;
    clearOutlineDragClasses();

    if (!activeCtx || !targetId || draggedId === targetId) return;
    const e = activeCtx.exam();
    const beforeIds = e.questions.map((q) => q.id);
    const reordered = reorderQuestionsByIds(e.questions, draggedId, targetId, position);
    const afterIds = reordered.map((q) => q.id);
    if (beforeIds.every((id, i) => id === afterIds[i])) return;

    activeCtx.change('Sắp xếp lại thứ tự câu hỏi', (draft) => {
      draft.questions = reorderQuestionsByIds(draft.questions, draggedId, targetId, position);
    });
    activeCtx.setSelected?.(draggedId);
    activeCtx.toast('Đã đổi thứ tự câu hỏi (Ctrl+Z để hoàn tác).');
  });

  document.addEventListener('dragend', () => {
    if (!dragState.draggedId) return;
    dragState.draggedId = null;
    clearOutlineDragClasses();
  });
}

export function mountVipTools(c) {
  activeCtx = c;
  ensureVipStyles();
  bindOutlineDragReorder(c);
}

function parseActionIds(node) {
  const raw = node?.dataset?.ids || '';
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return null;
}

export async function handleVipAction(action, node, c) {
  if (c) activeCtx = c;
  switch (action) {
    case 'save-to-bank':
      await saveQuestionToBank(c, node?.dataset?.id);
      return true;
    case 'save-selected-to-bank':
      await saveSelectedQuestionsToBank(c, parseActionIds(node) || []);
      return true;
    case 'save-all-to-bank':
      await saveAllQuestionsToBank(c);
      return true;
    case 'question-bank':
      await openQuestionBank(c);
      return true;
    case 'bank-select-all':
      toggleSelectAllBankItems();
      return true;
    case 'bank-clear-selection':
      clearBankSelection();
      return true;
    case 'bank-batch-insert':
      await insertSelectedFromBank(c, parseActionIds(node));
      return true;
    case 'bank-batch-delete':
      await deleteSelectedFromBank(c, parseActionIds(node));
      return true;
    case 'preview-bank-item':
      openBankPreviewDrawer(node?.dataset?.id);
      return true;
    case 'close-bank-preview':
      closeBankPreviewDrawer();
      return true;
    case 'insert-from-bank':
      await insertFromBank(c, node?.dataset?.id);
      return true;
    case 'delete-bank-item':
      await deleteBankItem(c, node?.dataset?.id);
      return true;
    case 'load-more-bank':
      await refreshQuestionBankList(c, {append: true});
      return true;
    case 'reset-bank-filters':
      clearTimeout(bankSearchTimer);
      bankFilters = {q: '', subject: '', grade: '', topic: '', qtype: '', level: ''};
      for (const [sel, val] of [
        ['#qbank-search', ''],
        ['#qbank-subject', ''],
        ['#qbank-grade', ''],
        ['#qbank-topic', ''],
        ['#qbank-qtype', ''],
        ['#qbank-level', ''],
      ]) {
        const el = document.querySelector(sel);
        if (el) el.value = val;
      }
      await refreshQuestionBankList(c);
      return true;
    case 'exam-analytics':
      await openExamAnalytics(c);
      return true;
    case 'jump-issue-question':
      await jumpToIssueQuestion(c, node);
      return true;
    case 'export-omr-student':
      await exportOmrSheet(c, {teacher: false, format: 'html'});
      return true;
    case 'export-omr-teacher':
      await exportOmrSheet(c, {teacher: true, format: 'html'});
      return true;
    case 'export-omr-pdf':
      await exportOmrSheet(c, {teacher: false, format: 'pdf'});
      return true;
    case 'export-omr-teacher-pdf':
      await exportOmrSheet(c, {teacher: true, format: 'pdf'});
      return true;
    default:
      return false;
  }
}
