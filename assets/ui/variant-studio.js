/**
 * @fileoverview Dedicated 2-column "Chia mã đề (Trộn đề thi)" studio modal.
 * Synced with ExaMaker Blue Whale Pro design system — zero emoji, zero decorative icons,
 * auto-resets on fresh open, live-syncs settings immediately, returns cleanly from Xuất nâng cao.
 */

import {
  clone,
  esc,
  touch,
  check,
  usesTable,
  linkedDataLabels,
  dataChartSVG,
  extractApiErrorMessage,
  formatTeacherError,
  LEVELS,
} from './core.js';
import {
  MAX_VARIANT_COUNT,
  OPTION_LABELS,
  STATEMENT_LABELS,
  SHORT_TYPE_LABELS,
  createFreshSeed,
  generateVariantCodes,
  validateVariantCodes,
  detectPositionDependentOptions,
  detectQuestionPositionReference,
  normalizeQuestionType,
  resolveQuestionCategory,
  extractMcqCorrectIndices,
  extractTrueFalseValues,
  extractShortAnswerText,
  summarizeExamQuestionTypes,
  describeMappingPermutation,
  buildExamDisplayPlan,
  resolveExamPartNumbering,
  extractEditableNumbers,
  applyNumericEditsToText,
  suggestNumericVariantEdits,
  convertQuestionToCategory,
  applyVariantOverridesToResult,
  generateShuffledVariants,
  answerKeyMatrixToTSV,
  answerKeyMatrixToCSV,
  buildAnswerKeyPrintHTML,
} from './exam-shuffle.js';
import { renderRichDocument, documentPlain } from './rich-document.js';
import { richTextHTML, mathParts } from './math-content.js';
import { canonicalMathLatex } from './math-notation.js';
import { runsHTML, notationRichDocument } from './editor.js';
import { renderFigure, formatFigureCaptionForKatex } from './geometry.js';
import { tableCellHTML, renderMarkdownKatexHTML } from './reference.js';
import { formatPrintOptionParts, choosePrintOptionColumns, printExamPaper } from './print-paper.js';
import * as db from './storage.js';

const DIALOG_ID = 'variant-studio-dialog';
const SAFE_IMG_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

let studioCtx = null;
let studioDialog = null;
let returnFocusEl = null;
let returnFromClassicExport = false;
let st = null;

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function renderRichOrMath(text, doc = null, runs = null) {
  const raw = String(text ?? '') || documentPlain(doc);
  if (doc && documentPlain(doc) === raw) {
    return renderRichDocument(notationRichDocument(doc));
  }
  if (Array.isArray(runs) && runs.length && runs.map(r => r?.text || '').join('') === raw) {
    return runsHTML(runs);
  }
  if (!raw.trim()) return '';
  const normalized = mathParts(raw)
    .map(p => (p.latex ? (p.display ? '$$' : '$') + canonicalMathLatex(p.latex) + (p.display ? '$$' : '$') : p.text))
    .join('');
  return richTextHTML(normalized, { normalize: false });
}

function richDocToMarkdown(doc, fallbackText = '') {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.content)) {
    return String(fallbackText ?? '');
  }
  let hasMarks = false;
  const serializeInline = nodes => (Array.isArray(nodes) ? nodes : []).map(node => {
    if (!node || typeof node !== 'object') return '';
    if (node.type === 'hardBreak') return '\n';
    if (node.type === 'mathInline') {
      const tex = String(node.attrs?.latex || '').trim();
      return tex ? `$${tex}$` : '';
    }
    if (node.type === 'mathBlock') {
      const tex = String(node.attrs?.latex || '').trim();
      return tex ? `$$${tex}$$` : '';
    }
    if (node.type === 'text') {
      let txt = String(node.text || '');
      const marks = Array.isArray(node.marks) ? node.marks.map(m => m?.type) : [];
      if (marks.includes('code')) {
        hasMarks = true;
        txt = `\`${txt}\``;
      }
      if (marks.includes('bold') && marks.includes('italic')) {
        hasMarks = true;
        txt = `***${txt}***`;
      } else if (marks.includes('bold')) {
        hasMarks = true;
        txt = `**${txt}**`;
      } else if (marks.includes('italic')) {
        hasMarks = true;
        txt = `*${txt}*`;
      }
      return txt;
    }
    if (Array.isArray(node.content)) return serializeInline(node.content);
    return '';
  }).join('');

  const lines = [];
  for (const block of doc.content) {
    if (!block || block.type === 'image') continue;
    if (block.type === 'mathBlock') {
      const tex = String(block.attrs?.latex || '').trim();
      if (tex) lines.push(`$$${tex}$$`);
      continue;
    }
    lines.push(serializeInline(block.content));
  }
  if (!hasMarks) return String(fallbackText ?? '') || lines.join('\n');
  return lines.join('\n');
}

function parseMarkdownInlineNodes(lineText) {
  const nodes = [];
  let hasMarkdown = false;
  const pushText = (txt, marks = []) => {
    if (!txt) return;
    nodes.push(marks.length ? { type: 'text', text: txt, marks } : { type: 'text', text: txt });
  };
  const parts = mathParts(String(lineText || ''));
  for (const part of parts) {
    if (part.latex) {
      const delim = part.display ? '$$' : '$';
      pushText(`${delim}${part.latex}${delim}`);
      continue;
    }
    const seg = String(part.text || '');
    const re = /(\*\*\*([^*\n]+?)\*\*\*|\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*|`([^`\n]+?)`)/g;
    let last = 0;
    let m;
    while ((m = re.exec(seg)) !== null) {
      if (m.index > last) pushText(seg.slice(last, m.index));
      hasMarkdown = true;
      if (m[2] !== undefined) {
        pushText(m[2], [{ type: 'bold' }, { type: 'italic' }]);
      } else if (m[3] !== undefined) {
        pushText(m[3], [{ type: 'bold' }]);
      } else if (m[4] !== undefined) {
        pushText(m[4], [{ type: 'italic' }]);
      } else if (m[5] !== undefined) {
        pushText(m[5], [{ type: 'code' }]);
      }
      last = m.index + m[0].length;
    }
    if (last < seg.length) pushText(seg.slice(last));
  }
  return { nodes, hasMarkdown };
}

function markdownTextToRichDoc(rawText, preservedImages = []) {
  const src = String(rawText ?? '');
  const lines = src.split(/\r?\n/);
  let anyMarkdown = false;
  const content = lines.map(line => {
    const parsed = parseMarkdownInlineNodes(line);
    if (parsed.hasMarkdown) anyMarkdown = true;
    return parsed.nodes.length ? { type: 'paragraph', content: parsed.nodes } : { type: 'paragraph' };
  });
  for (const img of preservedImages) {
    content.push(clone(img));
  }
  const doc = { type: 'doc', content };
  return { doc, hasMarkdown: anyMarkdown, plain: documentPlain(doc) };
}

function renderShortStemPreview(text, maxChars = 64) {
  const plain = String(text || '').replace(/\s+/g, ' ').trim();
  const clipped = plain.length > maxChars ? `${plain.slice(0, maxChars).trimEnd()}…` : plain;
  return richTextHTML(clipped);
}

function buildHeaderConfig(exam, variantCode) {
  const layout = exam?.layout || {};
  const resolvedNumbering = resolveExamPartNumbering(exam, st?.partNumbering || null);
  return {
    examPreset: layout.examPreset || exam?.examPreset || 'classic',
    officialHeader: layout.officialHeader !== undefined ? Boolean(layout.officialHeader) : true,
    department: String(exam?.department || '').trim(),
    school: String(exam?.school || '').trim(),
    teacherTeam: String(exam?.teacherTeam || '').trim(),
    examPeriod: String(exam?.examPeriod || '').trim(),
    academicYear: String(exam?.academicYear || '').trim(),
    variantCode: String(variantCode || '').trim(),
    showScoreBox: Boolean(layout.showScoreBox),
    writeOnPaper: Boolean(layout.writeOnPaper),
    partGrouping: layout.partGrouping || 'auto',
    partNumbering: resolvedNumbering,
    teacherCleanRubric: Boolean(layout.teacherCleanRubric),
    showSignatureBlock: Boolean(layout.showSignatureBlock),
  };
}

async function postJson(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { ...db.workspaceHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw Error(extractApiErrorMessage(data, `Yêu cầu thất bại (HTTP ${res.status}).`));
  }
  return data;
}

function triggerDownloadUrl(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  if (filename) link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
}

function triggerDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  triggerDownloadUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function printHtmlDocument(htmlDoc) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.srcdoc = htmlDoc;
  document.body.append(iframe);
  const cleanup = () => setTimeout(() => iframe.remove(), 2500);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
      window.open(URL.createObjectURL(blob), '_blank', 'noopener');
    } finally {
      cleanup();
    }
  };
}

function buildConfigFromState(state) {
  return {
    codes: state.codes,
    shuffleQuestions: state.shuffleQuestions,
    groupMode: state.groupMode,
    shuffleOptions: state.shuffleOptions,
    shuffleTrueFalseStatements: state.shuffleTrueFalseStatements,
    autoLockPositionalOptions: state.autoLockPositionalOptions,
    lockedQuestionIds: [...state.lockedQuestionIds],
    lockedOptionIds: [...state.lockedOptionIds],
    seed: state.seed,
  };
}

function getSourceExam() {
  return studioCtx?.exam?.() || null;
}

function clampActiveTabAndKeyCode() {
  const variants = st?.result?.variants || [];
  if (!variants.length) {
    st.activeTab = 'original';
    st.answerKeyCode = '';
    return;
  }
  if (st.activeTab.startsWith('code:')) {
    const idx = Number(st.activeTab.slice(5));
    if (!Number.isInteger(idx) || idx < 0 || idx >= variants.length) {
      st.activeTab = 'code:0';
    }
  }
  if (!variants.some(v => v.code === st.answerKeyCode)) {
    st.answerKeyCode = variants[0].code;
  }
}

function countCustomOverrides(overridesByCode, activeCodes = null) {
  if (!overridesByCode || typeof overridesByCode !== 'object') return 0;
  const activeSet = Array.isArray(activeCodes) ? new Set(activeCodes.map(c => String(c || '').trim()).filter(Boolean)) : null;
  let total = 0;
  for (const [codeKey, map] of Object.entries(overridesByCode)) {
    if (activeSet && !activeSet.has(codeKey)) continue;
    if (map && typeof map === 'object') total += Object.keys(map).length;
  }
  return total;
}

function rebuildDisplayResult() {
  if (!st?.baseResult) {
    if (st) st.result = null;
    return;
  }
  st.result = applyVariantOverridesToResult(st.baseResult, st.variantOverrides, {
    partNumbering: st.partNumbering,
  });
}

/**
 * Synchronously recompute variants whenever any setting changes so tabs, preview,
 * answer key, and .ZIP export ALWAYS match the current left-panel settings.
 */
function syncLiveVariants({ freshSeed = false } = {}) {
  const exam = getSourceExam();
  if (!exam || !Array.isArray(exam.questions) || !exam.questions.length) {
    st.baseResult = null;
    st.result = null;
    st.errorMessage = 'Đề thi hiện chưa có câu hỏi nào. Hãy thêm ít nhất 1 câu trước khi chia mã đề.';
    return false;
  }
  const codeCheck = validateVariantCodes(st.codes);
  if (!codeCheck.valid) {
    st.errorMessage = codeCheck.errors[0];
    return false;
  }
  try {
    if (freshSeed) {
      st.seed = createFreshSeed();
      st.shuffleRound += 1;
    }
    st.baseResult = generateShuffledVariants(exam, buildConfigFromState(st));
    rebuildDisplayResult();
    st.errorMessage = '';
    st.lastDownload = null;
    clampActiveTabAndKeyCode();
    return true;
  } catch (err) {
    st.errorMessage = formatTeacherError(err);
    return false;
  }
}

function createInitialState(exam) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const lockedQ = new Set(questions.filter(q => q?.lockPosition === true).map(q => String(q.id)));
  const lockedOpt = new Set(questions.filter(q => q?.lockOptions === true).map(q => String(q.id)));
  const defaultCodes = generateVariantCodes({ count: 4, style: '101' });

  const state = {
    examId: exam?.id || '',
    examRevision: exam?.revision || 1,
    count: defaultCodes.length,
    codeStyle: '101',
    codePrefix: 'DE',
    codeStart: 1,
    codePad: 2,
    codes: defaultCodes,
    shuffleQuestions: true,
    groupMode: 'by-part',
    partNumbering: resolveExamPartNumbering(exam),
    shuffleOptions: true,
    shuffleTrueFalseStatements: true,
    autoLockPositionalOptions: true,
    lockedQuestionIds: lockedQ,
    lockedOptionIds: lockedOpt,
    lockSearch: '',
    lockDetailsOpen: false,
    seed: createFreshSeed(),
    shuffleRound: 1,
    baseResult: null,
    result: null,
    variantOverrides: {},
    editingCard: null,
    activeTab: 'code:0',
    previewTeacher: false,
    showOriginalRefs: true,
    answerKeyMode: 'all',
    answerKeyCode: defaultCodes[0],
    exportFormat: 'docx',
    includeTeacherInZip: false,
    busyAction: '',
    lastDownload: null,
    errorMessage: '',
  };

  if (questions.length > 0) {
    try {
      state.baseResult = generateShuffledVariants(exam, buildConfigFromState(state));
      state.result = applyVariantOverridesToResult(state.baseResult, state.variantOverrides, {
        partNumbering: state.partNumbering,
      });
      state.answerKeyCode = state.result.variants[0]?.code || defaultCodes[0];
    } catch (err) {
      state.errorMessage = formatTeacherError(err);
    }
  }
  return state;
}

function reshuffleWithFreshSeed() {
  if (st.busyAction) return;
  const exam = getSourceExam();
  if (!exam?.questions?.length) {
    st.errorMessage = 'Đề thi hiện chưa có câu hỏi nào. Hãy thêm ít nhất 1 câu trước khi chia mã đề.';
    renderStudio();
    return;
  }
  const codeCheck = validateVariantCodes(st.codes);
  if (!codeCheck.valid) {
    st.errorMessage = codeCheck.errors[0];
    renderStudio();
    return;
  }

  st.busyAction = 'shuffle';
  renderStudio();

  const run = () => {
    let ok = false;
    try {
      ok = syncLiveVariants({ freshSeed: true });
    } catch (err) {
      st.errorMessage = formatTeacherError(err, 'Chưa trộn lại được mã đề. Vui lòng thử lại.');
    } finally {
      st.busyAction = '';
      renderStudio();
    }
    if (ok && st.result) {
      studioCtx?.toast?.(
        `Đã trộn sang phương án mới (lần #${st.shuffleRound}) cho ${st.result.variants.length} mã đề (${st.result.variants.map(v => v.code).join(', ')}).`
      );
    }
  };

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => setTimeout(run, 30));
  } else {
    run();
  }
}

function renderQuestionLockItemsHTML(exam) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const plan = buildExamDisplayPlan(exam, { partNumbering: st.partNumbering });
  const qQuery = st.lockSearch.trim().toLocaleLowerCase('vi-VN');
  const rows = [];
  let lastPartTitle = '';

  questions.forEach((q, idx) => {
    const planItem = plan.items[idx];
    const num = planItem?.displayNumber ?? (idx + 1);
    const prefix = planItem?.prefix || (normalizeQuestionType(q?.type) === 'essay' ? 'Bài' : 'Câu');
    const shortLbl = planItem?.shortLabel || `${prefix} ${num}`;
    const stemPlain = String(q?.stem || documentPlain(q?.richDoc) || '').trim();
    if (qQuery) {
      const hay = `${shortLbl} câu ${idx + 1} bài ${idx + 1} ${stemPlain} ${q?.topic || ''}`.toLocaleLowerCase('vi-VN');
      if (!hay.includes(qQuery)) return;
    }
    if (planItem?.partTitle && planItem.partTitle !== lastPartTitle && plan.parts.length > 1) {
      lastPartTitle = planItem.partTitle;
      rows.push(`<div class="vs-lock-part-sep">${esc(planItem.partTitle)}</div>`);
    }
    const qId = String(q?.id || '');
    const qType = normalizeQuestionType(q?.type);
    const qCat = resolveQuestionCategory(q);
    const hasChoices = qType === 'mcq' || qType === 'truefalse';
    const choiceLabel = qType === 'truefalse' ? 'a–d' : 'A–D';
    const posLocked = st.lockedQuestionIds.has(qId);
    const optManualLocked = st.lockedOptionIds.has(qId);
    const autoGuard = hasChoices ? detectPositionDependentOptions(q) : { locked: false, reason: '' };
    const refGuard = detectQuestionPositionReference(q);
    const isAutoOptLocked = st.autoLockPositionalOptions && autoGuard.locked;
    const levelLabel = Number.isInteger(q?.level) && LEVELS[q.level] ? LEVELS[q.level] : '';
    const hasPassage = Boolean(q?.passageId || q?.groupId);
    const metaText = [
      SHORT_TYPE_LABELS[qCat] || SHORT_TYPE_LABELS[qType] || 'Trắc nghiệm',
      levelLabel,
      hasPassage ? 'Khối ngữ liệu' : '',
    ].filter(Boolean).join(' · ');

    rows.push(`<div class="vs-lock-item" data-vs-qid="${esc(qId)}">
      <div class="vs-lock-item-top">
        <span class="vs-lock-qnum">${esc(shortLbl)}</span>
        <span class="vs-lock-qstem" title="${esc(stemPlain)}">${renderShortStemPreview(stemPlain || '(Chưa nhập nội dung)')}</span>
      </div>
      <div class="vs-lock-controls">
        <span class="vs-lock-meta-text">${esc(metaText)}</span>
        <div class="vs-lock-btn-group">
          <button type="button" class="vs-lock-chip ${posLocked ? 'is-locked' : ''}" data-vs-action="toggle-lock-pos" data-qid="${esc(qId)}" aria-pressed="${posLocked ? 'true' : 'false'}" title="Giữ nguyên vị trí ${esc(shortLbl)} khi trộn đề">${posLocked ? 'Đã giữ vị trí' : 'Giữ vị trí'}</button>
          ${hasChoices ? (isAutoOptLocked
            ? `<span class="vs-lock-auto-note" title="${esc(autoGuard.reason)}">Tự giữ ${choiceLabel}</span>`
            : `<button type="button" class="vs-lock-chip ${optManualLocked ? 'is-locked' : ''}" data-vs-action="toggle-lock-opt" data-qid="${esc(qId)}" aria-pressed="${optManualLocked ? 'true' : 'false'}" title="Không đảo thứ tự ${choiceLabel} của ${esc(shortLbl)}">${optManualLocked ? `Đã giữ ${choiceLabel}` : `Giữ ${choiceLabel}`}</button>`
          ) : ''}
        </div>
        ${refGuard.hasRef ? `<span class="vs-lock-warn-note">Có nhắc "${esc(refGuard.match)}" — nên giữ cố định vị trí câu này.</span>` : ''}
      </div>
    </div>`);
  });

  if (!rows.length) {
    return '<p class="vs-lock-meta-text" style="padding:10px 0;margin:0">Không tìm thấy câu hỏi phù hợp.</p>';
  }
  return rows.join('');
}

function formatTypeComposition(exam) {
  const counts = summarizeExamQuestionTypes(exam);
  const items = [];
  if (counts.mcq) items.push(`${counts.mcq} Trắc nghiệm`);
  if (counts.multi) items.push(`${counts.multi} Nhiều đáp án`);
  if (counts.truefalse) items.push(`${counts.truefalse} Đúng–Sai`);
  if (counts.short) items.push(`${counts.short} Trả lời ngắn`);
  if (counts.essay) items.push(`${counts.essay} Tự luận`);
  return items.join(' · ');
}

function renderSidebarHTML(exam) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const codeCheck = validateVariantCodes(st.codes);
  const autoLockedCount = questions.filter(q => detectPositionDependentOptions(q).locked).length;
  const lockedPosCount = st.lockedQuestionIds.size;
  const lockedOptCount = st.lockedOptionIds.size;
  const isBusy = Boolean(st.busyAction);
  const typeCounts = summarizeExamQuestionTypes(exam);
  const hasMcq = (typeCounts.mcq + typeCounts.multi) > 0;
  const hasTf = typeCounts.truefalse > 0;
  const hasChoiceItems = hasMcq || hasTf;
  const canAutoLock = (hasMcq && st.shuffleOptions) || (hasTf && st.shuffleTrueFalseStatements);
  const lockCountSummary = (lockedPosCount || lockedOptCount)
    ? `${lockedPosCount} vị trí · ${lockedOptCount} phương án`
    : 'Chưa khóa';

  return `<aside class="vs-sidebar" aria-label="Cấu hình chia mã đề">
    <div class="vs-sidebar-scroll">
      <section class="vs-section">
        <div class="vs-section-head">
          <h3 class="vs-section-title">Số lượng &amp; đánh mã</h3>
          <span class="vs-section-meta">${st.codes.length} mã đề</span>
        </div>
        <div class="vs-count-row">
          <div class="vs-preset-pills" role="group" aria-label="Chọn nhanh số mã đề">
            ${[2, 4, 6, 8].map(n => `<button type="button" class="vs-pill-btn ${st.count === n ? 'is-active' : ''}" data-vs-action="set-count" data-count="${n}">${n}</button>`).join('')}
          </div>
          <label class="vs-count-custom">
            <span>Khác</span>
            <input type="number" id="vs-count-input" class="vs-count-input" min="1" max="${MAX_VARIANT_COUNT}" value="${st.count}" aria-label="Số lượng mã đề">
          </label>
        </div>
        <label class="vs-field">
          <span>Kiểu đánh mã tự động</span>
          <select id="vs-code-style">
            <option value="101" ${st.codeStyle === '101' ? 'selected' : ''}>101, 102, 103… (Chuẩn THPT)</option>
            <option value="001" ${st.codeStyle === '001' ? 'selected' : ''}>001, 002, 003…</option>
            <option value="201" ${st.codeStyle === '201' ? 'selected' : ''}>201, 202, 203…</option>
            <option value="custom" ${st.codeStyle === 'custom' ? 'selected' : ''}>Tự đặt tiền tố và số bắt đầu</option>
          </select>
        </label>
        ${st.codeStyle === 'custom' ? `<div class="vs-custom-code-grid">
          <label class="vs-field"><span>Tiền tố</span><input type="text" id="vs-code-prefix" maxlength="12" value="${esc(st.codePrefix)}" placeholder="DE"></label>
          <label class="vs-field"><span>Bắt đầu</span><input type="number" id="vs-code-start" min="0" max="9999" value="${st.codeStart}"></label>
          <label class="vs-field"><span>Đệm số 0</span><input type="number" id="vs-code-pad" min="0" max="6" value="${st.codePad}"></label>
        </div>` : ''}
        <div class="vs-field">
          <span>Sửa trực tiếp từng mã đề</span>
          <div class="vs-code-chips">
            ${st.codes.map((code, idx) => {
              const isErr = codeCheck.emptyIndices.includes(idx) || codeCheck.duplicateIndices.includes(idx);
              return `<div class="vs-code-chip ${isErr ? 'is-error' : ''}" data-vs-chip-idx="${idx}">
                <span class="vs-code-chip-label">${String(idx + 1).padStart(2, '0')}</span>
                <input type="text" maxlength="20" value="${esc(code)}" data-vs-code-idx="${idx}" aria-label="Mã đề thứ ${idx + 1}">
              </div>`;
            }).join('')}
          </div>
        </div>
        <div id="vs-code-errors">${codeCheck.valid ? '' : `<p class="vs-inline-error" role="alert">${esc(codeCheck.errors.join(' '))}</p>`}</div>
      </section>

      <section class="vs-section">
        <div class="vs-section-head">
          <h3 class="vs-section-title">Trộn thứ tự câu hỏi</h3>
          ${st.result?.sections?.length ? `<span class="vs-section-meta">${st.result.sections.length} nhóm</span>` : ''}
        </div>
        <label class="vs-toggle-row">
          <input type="checkbox" id="vs-shuffle-questions" ${st.shuffleQuestions ? 'checked' : ''}>
          <span><b>Đảo thứ tự câu hỏi</b><small>Giữ nguyên các khối ngữ liệu đọc hiểu và không làm thay đổi đề gốc.</small></span>
        </label>
        <div class="vs-radio-group ${st.shuffleQuestions ? '' : 'is-disabled'}" role="radiogroup" aria-label="Phạm vi đảo câu hỏi" aria-disabled="${st.shuffleQuestions ? 'false' : 'true'}">
          <label class="vs-toggle-row">
            <input type="radio" name="vs-group-mode" value="by-part" ${st.groupMode === 'by-part' ? 'checked' : ''} ${st.shuffleQuestions ? '' : 'disabled'}>
            <span>Trong từng Phần (I, II, III, IV)<small>Giữ đúng thứ tự các Phần theo đề gốc; không trộn lẫn giữa các dạng câu hoặc nhánh tự chọn.</small></span>
          </label>
          <label class="vs-toggle-row">
            <input type="radio" name="vs-group-mode" value="by-level" ${st.groupMode === 'by-level' ? 'checked' : ''} ${st.shuffleQuestions ? '' : 'disabled'}>
            <span>Theo mức độ nhận thức trong từng Phần<small>Giữ nhịp Nhận biết, Thông hiểu, Vận dụng, Vận dụng cao.</small></span>
          </label>
        </div>
        <label class="vs-field" style="margin-top:8px">
          <span>Đánh số câu / bài trong đề</span>
          <select id="vs-part-numbering" aria-label="Cách đánh số câu trong đề">
            <option value="continuous" ${st.partNumbering === 'continuous' ? 'selected' : ''}>Liên tục toàn đề (khớp bàn soạn)</option>
            <option value="per_part" ${st.partNumbering === 'per_part' ? 'selected' : ''}>Đánh lại từ 1 ở mỗi Phần (I, II, III…)</option>
          </select>
        </label>
      </section>

      ${countCustomOverrides(st.variantOverrides, st.codes) > 0 ? `<section class="vs-section vs-override-summary">
        <div class="vs-section-head">
          <h3 class="vs-section-title">Chỉnh sửa riêng theo mã</h3>
          <span class="vs-section-meta is-warn">${countCustomOverrides(st.variantOverrides, st.codes)} câu</span>
        </div>
        <p class="vs-sidebar-note">Các chỉnh sửa số liệu, dạng câu hoặc đáp án riêng từng mã sẽ được giữ nguyên khi xem trước, lập bảng đáp án và tải bộ tệp.</p>
        <button type="button" class="vs-text-link" data-vs-action="clear-all-overrides">Xóa hết chỉnh riêng (khôi phục theo đề gốc)</button>
      </section>` : ''}

      <section class="vs-section">
        <div class="vs-section-head">
          <h3 class="vs-section-title">Đảo phương án &amp; mệnh đề</h3>
          ${autoLockedCount ? `<span class="vs-section-meta is-warn">${autoLockedCount} câu tự giữ</span>` : ''}
        </div>
        ${!hasChoiceItems ? `<p class="vs-sidebar-note">Đề hiện tại chỉ gồm Tự luận / Trả lời ngắn nên không có phương án A–D hay ý Đúng–Sai để đảo; hệ thống vẫn đảo thứ tự các câu/bài theo cấu hình ở trên.</p>` : ''}
        <label class="vs-toggle-row" style="${hasMcq ? '' : 'opacity:0.48'}">
          <input type="checkbox" id="vs-shuffle-options" ${st.shuffleOptions ? 'checked' : ''} ${hasMcq ? '' : 'disabled'}>
          <span><b>Đảo phương án A, B, C, D</b><small>${typeCounts.multi ? 'Tự động cập nhật chính xác cả câu 1 đáp án và câu nhiều đáp án đúng.' : 'Tự động cập nhật đáp án đúng và giữ nguyên công thức, hình ảnh kèm theo.'}</small></span>
        </label>
        ${hasTf ? `<label class="vs-toggle-row">
          <input type="checkbox" id="vs-shuffle-tf-statements" ${st.shuffleTrueFalseStatements ? 'checked' : ''}>
          <span><b>Đảo thứ tự các ý a, b, c, d (Đúng–Sai)</b><small>Tự cập nhật bảng Đúng/Sai theo thứ tự mới. Bỏ chọn nếu muốn giữ mạch tăng dần a → d.</small></span>
        </label>` : ''}
        <label class="vs-toggle-row" style="padding-left:24px;${canAutoLock ? '' : 'opacity:0.48'}">
          <input type="checkbox" id="vs-auto-lock-options" ${st.autoLockPositionalOptions ? 'checked' : ''} ${canAutoLock ? '' : 'disabled'}>
          <span>Tự động giữ nguyên phương án / ý đặc biệt<small>Không đảo câu chứa “Cả A và B đều đúng”, “Tất cả đều đúng”, “từ ý a…”, “các nhận định trên”.</small></span>
        </label>
      </section>

      <details class="vs-lock-details" id="vs-lock-details" ${st.lockDetailsOpen ? 'open' : ''}>
        <summary>
          <span class="vs-lock-summary-title">Cố định câu hỏi &amp; đáp án</span>
          <span class="vs-lock-summary-state">${esc(lockCountSummary)}</span>
        </summary>
        <div class="vs-lock-body">
          <div class="vs-lock-toolbar">
            <input type="search" id="vs-lock-search" class="vs-lock-search" placeholder="Lọc theo số câu hoặc từ khóa…" value="${esc(st.lockSearch)}">
          </div>
          <div class="vs-lock-actions-row">
            <button type="button" class="vs-text-link" data-vs-action="unlock-all" ${(lockedPosCount || lockedOptCount) ? '' : 'disabled'}>Bỏ khóa hết</button>
            <button type="button" class="vs-text-link" data-vs-action="save-locks-to-exam" title="Lưu trạng thái cố định câu và phương án vào đề gốc">Lưu khóa vào đề gốc</button>
          </div>
          <div class="vs-lock-list" id="vs-lock-list">
            ${renderQuestionLockItemsHTML(exam)}
          </div>
        </div>
      </details>
    </div>

    <div class="vs-sidebar-foot">
      <button type="button" class="vs-primary-cta" id="vs-generate-btn" data-vs-action="generate" ${isBusy || !codeCheck.valid || !questions.length ? 'disabled' : ''}>
        ${st.busyAction === 'shuffle' ? '<span class="vs-spinner"></span>Đang trộn thứ tự mới…' : 'Trộn thứ tự mới'}
      </button>
      <p class="vs-foot-hint">Cấu hình tự áp dụng ngay bên phải. Bấm nút trên để đổi sang một phương án sắp xếp ngẫu nhiên khác.</p>
      <label class="vs-toggle-row" style="font-size:12px">
        <input type="checkbox" id="vs-include-teacher-zip" ${st.includeTeacherInZip ? 'checked' : ''}>
        <span>Kèm đề bản giáo viên (có lời giải)</span>
      </label>
      <div class="vs-export-bar">
        <select id="vs-export-format" aria-label="Định dạng xuất bộ mã đề">
          <option value="docx" ${st.exportFormat === 'docx' ? 'selected' : ''}>Word (.docx)</option>
          <option value="pdf" ${st.exportFormat === 'pdf' ? 'selected' : ''}>PDF (.pdf)</option>
          <option value="html" ${st.exportFormat === 'html' ? 'selected' : ''}>HTML (.html)</option>
        </select>
        <button type="button" class="vs-btn is-brand is-full" data-vs-action="export-zip" ${isBusy || !st.result || !codeCheck.valid ? 'disabled' : ''}>
          ${st.busyAction === 'export-zip' ? '<span class="vs-spinner"></span>Đang download…' : 'Download'}
        </button>
      </div>
    </div>
  </aside>`;
}

function renderQuestionAssetsPreview(q) {
  const parts = [];
  if (Array.isArray(q.formulas) && q.formulas.length) {
    parts.push(...q.formulas.map(f => `<div class="vs-formula-block">${richTextHTML(`$$${canonicalMathLatex(f.latex || '')}$$`, { normalize: false })}</div>`));
  }
  const allFigures = [
    ...(q.figure && typeof q.figure === 'object' ? [q.figure] : []),
    ...(Array.isArray(q.figures) ? q.figures.filter(fig => fig && typeof fig === 'object') : []),
  ];
  if (allFigures.length) {
    parts.push(...allFigures.map(fig => {
      try {
        const svg = renderFigure(fig);
        const width = Math.min(540, Math.max(180, Number(fig.width) || 440));
        return `<figure style="max-width:${width}px;margin:8px auto;text-align:center">${svg}${fig.caption ? `<figcaption>${richTextHTML(formatFigureCaptionForKatex(fig.caption))}</figcaption>` : ''}</figure>`;
      } catch {
        return '';
      }
    }));
  }
  if (Array.isArray(q.tables) && q.tables.length) {
    parts.push(...q.tables.map(tbl => {
      const rows = Array.isArray(tbl?.rows) ? tbl.rows : [];
      if (!rows.length) return '';
      const head = rows[0].map(cell => `<th>${tableCellHTML(cell)}</th>`).join('');
      const body = rows.slice(1).map(r => `<tr>${r.map(cell => `<td>${tableCellHTML(cell)}</td>`).join('')}</tr>`).join('');
      return `<table class="vs-q-table"><thead><tr>${head}</tr></thead>${body ? `<tbody>${body}</tbody>` : ''}</table>`;
    }));
  }
  if (Array.isArray(q.images) && q.images.length) {
    parts.push(...q.images
      .filter(im => typeof im?.data === 'string' && SAFE_IMG_RE.test(im.data))
      .map(im => `<figure><img src="${esc(im.data)}" alt="${esc(im.caption || 'Hình câu hỏi')}">${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''}</figure>`));
  }
  if (q.audio?.name) {
    parts.push(`<div class="vs-audio-caption">Tệp âm thanh nghe: ${esc(q.audio.name)}</div>`);
  }
  const joined = parts.filter(Boolean).join('');
  return joined ? `<div class="vs-q-assets">${joined}</div>` : '';
}

function resolvePassageForQuestion(targetExam, q) {
  if (!q || typeof q !== 'object') return null;
  if (q.passageTitle || q.passageText || q.passageRichDoc) {
    return {
      key: `${q.passageId || q.groupId || ''}::${q.passageTitle || ''}::${q.passageText || ''}`,
      title: q.passageTitle || '',
      text: q.passageText || '',
      richDoc: q.passageRichDoc || null,
    };
  }
  const pid = q.passageId == null ? '' : String(q.passageId).trim();
  const rawPassages = targetExam?.passages;
  if (!pid || !rawPassages) return null;
  let found = null;
  if (Array.isArray(rawPassages)) {
    found = rawPassages.find(p => p && typeof p === 'object' && String(p.id ?? p.passageId ?? '').trim() === pid) || null;
  } else if (typeof rawPassages === 'object') {
    found = rawPassages[pid] || Object.values(rawPassages).find(
      p => p && typeof p === 'object' && String(p.id ?? p.passageId ?? '').trim() === pid
    ) || null;
  }
  if (!found) return null;
  if (typeof found === 'string') {
    return { key: `pid:${pid}`, title: '', text: found, richDoc: null };
  }
  const title = found.title || found.passageTitle || found.groupTitle || '';
  const text = found.text || found.passageText || found.lead || found.description || '';
  const richDoc = found.richDoc || found.passageRichDoc || null;
  if (!title && !text && !richDoc) return null;
  return { key: `pid:${pid}`, title, text, richDoc };
}

function renderInlineEditorAnswerBlock(draft, cat) {
  if (cat === 'mcq' || cat === 'multi') {
    const opts = Array.isArray(draft.options) && draft.options.length ? draft.options : ['', '', '', ''];
    const correctSet = new Set(extractMcqCorrectIndices(draft));
    return `<div class="vs-qe-block">
      <div class="vs-qe-block-head">
        <span>${cat === 'multi' ? 'Các phương án & đánh dấu nhiều đáp án đúng' : 'Các phương án & chọn đáp án đúng'}</span>
        ${opts.length < 6 ? '<button type="button" class="vs-text-link" data-vs-action="qe-add-option">+ Thêm phương án</button>' : ''}
      </div>
      <div class="vs-qe-opt-list">
        ${opts.map((opt, oi) => {
          const letter = OPTION_LABELS[oi] || String(oi + 1);
          const isChecked = correctSet.has(oi);
          return `<div class="vs-qe-opt-row">
            <label class="vs-qe-opt-check" title="Đánh dấu ${letter} là đáp án đúng">
              <input type="${cat === 'multi' ? 'checkbox' : 'radio'}" name="vs-qe-correct" data-vs-qe-correct="${oi}" ${isChecked ? 'checked' : ''}>
              <span>${letter}</span>
            </label>
            <input type="text" class="vs-qe-input" data-vs-qe-opt="${oi}" value="${esc(opt)}" placeholder="Nội dung phương án ${letter}…">
            ${opts.length > 2 ? `<button type="button" class="vs-qe-del-btn" data-vs-action="qe-del-option" data-opt-idx="${oi}" title="Xóa phương án ${letter}">Xóa</button>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }
  if (cat === 'truefalse') {
    const opts = Array.isArray(draft.options) && draft.options.length ? draft.options : ['', '', '', ''];
    const tfVals = extractTrueFalseValues(draft);
    return `<div class="vs-qe-block">
      <div class="vs-qe-block-head">
        <span>Các nhận định Đúng – Sai (a, b, c, d)</span>
        ${opts.length < 6 ? '<button type="button" class="vs-text-link" data-vs-action="qe-add-option">+ Thêm ý</button>' : ''}
      </div>
      <div class="vs-qe-opt-list">
        ${opts.map((opt, oi) => {
          const letter = STATEMENT_LABELS[oi] || String(oi + 1);
          const tv = oi < tfVals.length ? tfVals[oi] : true;
          return `<div class="vs-qe-opt-row">
            <span class="vs-qe-stmt-lbl">${letter})</span>
            <input type="text" class="vs-qe-input" data-vs-qe-opt="${oi}" value="${esc(opt)}" placeholder="Nội dung nhận định ${letter}…">
            <select class="vs-qe-tf-select" data-vs-qe-tf="${oi}" aria-label="Đáp án ý ${letter}">
              <option value="true" ${tv === true ? 'selected' : ''}>Đúng</option>
              <option value="false" ${tv === false ? 'selected' : ''}>Sai</option>
            </select>
            ${opts.length > 2 ? `<button type="button" class="vs-qe-del-btn" data-vs-action="qe-del-option" data-opt-idx="${oi}" title="Xóa ý ${letter}">Xóa</button>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }
  if (cat === 'short') {
    const val = extractShortAnswerText(draft);
    return `<div class="vs-qe-block">
      <label class="vs-field">
        <span>Đáp án trả lời ngắn</span>
        <input type="text" class="vs-qe-input" data-vs-qe-field="answerText" value="${esc(val)}" placeholder="Nhập đáp án ngắn (VD: 12,5 hoặc 3/4)…">
      </label>
    </div>`;
  }
  const rubric = Array.isArray(draft.rubric) ? draft.rubric : [];
  return `<div class="vs-qe-block">
    <div class="vs-qe-block-head">
      <span>Hướng dẫn chấm / Barem tự luận</span>
      <button type="button" class="vs-text-link" data-vs-action="qe-add-rubric">+ Thêm ý chấm</button>
    </div>
    ${rubric.length ? `<div class="vs-qe-opt-list">
      ${rubric.map((r, ri) => {
        const txt = String(r?.text ?? r?.step ?? r?.content ?? '');
        const pts = r?.points != null ? Number(r.points) : (r?.pointsQ4 != null ? Number(r.pointsQ4) / 4 : 0.5);
        return `<div class="vs-qe-opt-row">
          <input type="text" class="vs-qe-input" data-vs-qe-rubric-text="${ri}" value="${esc(txt)}" placeholder="Nội dung bước chấm ${ri + 1}…">
          <input type="number" class="vs-qe-pts-sm" data-vs-qe-rubric-pts="${ri}" min="0" max="20" step="0.25" value="${Number.isFinite(pts) ? pts : 0.5}" aria-label="Điểm bước ${ri + 1}">
          <button type="button" class="vs-qe-del-btn" data-vs-action="qe-del-rubric" data-rubric-idx="${ri}">Xóa</button>
        </div>`;
      }).join('')}
    </div>` : '<p class="vs-qe-hint">Chưa có dòng barem. Bấm “+ Thêm ý chấm” nếu muốn ghi rõ thang điểm chi tiết.</p>'}
  </div>`;
}

function renderInlineQuestionEditorHTML(ed) {
  const { code, mode, scope, draft } = ed;
  const cat = resolveQuestionCategory(draft);
  const currentStem = String(draft.stem ?? '');
  const previewHTML = renderMarkdownKatexHTML(currentStem);
  const ptsVal = draft.points != null && draft.points !== '' ? draft.points : '';
  const levelVal = Number.isInteger(draft.level) ? draft.level : 0;
  const levelLabel = LEVELS[levelVal] || LEVELS[0];
  const catLabel = SHORT_TYPE_LABELS[cat] || cat;
  const origCatLabel = SHORT_TYPE_LABELS[ed.origCategory || cat] || catLabel;
  const isChangedType = Boolean(ed.origCategory && ed.origCategory !== cat);

  let bodyHTML = '';
  if (mode === 'numbers') {
    const hasStemChange = currentStem !== String(ed.baseMarkdown ?? ed.baseStem ?? '');
    bodyHTML = `<div class="vs-qe-num-toolbar">
        <span class="vs-qe-hint">Sửa trực tiếp ngay trên đề bài (hỗ trợ Markdown <b>**đậm**</b>, <i>*nghiêng*</i> &amp; công thức LaTeX <code>$…$</code>):</span>
        <div class="vs-qe-num-actions">
          <button type="button" class="vs-btn is-sm is-soft" data-vs-action="qe-suggest-numbers">Gợi ý đổi số cho ${code ? `Mã ${esc(code)}` : 'câu này'}</button>
          <button type="button" class="vs-btn is-sm" data-vs-action="qe-reset-numbers" ${hasStemChange ? '' : 'disabled'}>Khôi phục đề gốc</button>
        </div>
      </div>
      <label class="vs-field">
        <span class="vs-sr-only">Nội dung đề bài (Markdown &amp; LaTeX)</span>
        <textarea class="vs-qe-textarea vs-qe-md-textarea" rows="4" data-vs-qe-field="stem" placeholder="Sửa trực tiếp đề bài, số liệu, văn bản Markdown hoặc công thức $…$…">${esc(currentStem)}</textarea>
      </label>
      <div class="vs-qe-preview-box">
        <span class="vs-qe-preview-label">Xem trước nội dung đề bài</span>
        <div class="vs-qe-preview-body" id="vs-qe-live-preview">${previewHTML || '<span class="vs-qe-hint">(Trống)</span>'}</div>
      </div>
      ${renderInlineEditorAnswerBlock(draft, cat)}
      <label class="vs-field">
        <span>Lời giải / Giải thích cập nhật theo nội dung mới</span>
        <textarea class="vs-qe-textarea" rows="2" data-vs-qe-field="explanation" placeholder="Cập nhật kết quả và lời giải tương ứng sau khi sửa đề…">${esc(draft.explanation || '')}</textarea>
      </label>
      <p class="vs-qe-warn">Lưu ý: sau khi sửa số liệu hoặc nội dung đề, thầy cô nhớ kiểm tra và cập nhật lại đáp án / lời giải cho khớp.</p>`;
  } else {
    const consentPromptHTML = ed.aiNeedConsent
      ? `<div class="vs-qe-ai-consent" role="region" aria-label="Xác nhận gửi câu hỏi tới AI">
          <p>Cho phép gửi nội dung câu hỏi này tới AI đã cấu hình để tạo câu <b>${esc(catLabel)}</b> mới (giữ đúng mức <b>${esc(levelLabel)}</b>)?</p>
          <div class="vs-qe-ai-consent-btns">
            <button type="button" class="vs-btn is-sm is-brand" data-vs-action="qe-ai-confirm-consent">Đồng ý &amp; tạo câu</button>
            <button type="button" class="vs-btn is-sm" data-vs-action="qe-ai-cancel-consent">Để sau</button>
          </div>
        </div>`
      : '';
    const aiFeedbackHTML = ed.aiError
      ? `<p class="vs-qe-ai-err" role="alert">${esc(ed.aiError)}</p>`
      : (ed.aiNotice ? `<p class="vs-qe-ai-ok" role="status">${esc(ed.aiNotice)}</p>` : '');

    bodyHTML = `<div class="vs-qe-meta-grid">
        <label class="vs-field">
          <span>Dạng câu hỏi</span>
          <select class="vs-qe-select" data-vs-qe-field="category" ${ed.aiBusy ? 'disabled' : ''}>
            <option value="mcq" ${cat === 'mcq' ? 'selected' : ''}>Trắc nghiệm 1 đáp án</option>
            <option value="multi" ${cat === 'multi' ? 'selected' : ''}>Trắc nghiệm nhiều đáp án</option>
            <option value="truefalse" ${cat === 'truefalse' ? 'selected' : ''}>Trắc nghiệm Đúng – Sai (4 ý)</option>
            <option value="short" ${cat === 'short' ? 'selected' : ''}>Trả lời ngắn</option>
            <option value="essay" ${cat === 'essay' ? 'selected' : ''}>Tự luận</option>
          </select>
        </label>
        <label class="vs-field">
          <span>Điểm số</span>
          <input type="number" class="vs-qe-input" data-vs-qe-field="points" min="0" max="20" step="0.05" value="${esc(ptsVal)}" placeholder="VD: 0.25" ${ed.aiBusy ? 'disabled' : ''}>
        </label>
        <label class="vs-field">
          <span>Mức độ nhận thức</span>
          <select class="vs-qe-select" data-vs-qe-field="level" ${ed.aiBusy ? 'disabled' : ''}>
            ${LEVELS.map((lvl, li) => `<option value="${li}" ${levelVal === li ? 'selected' : ''}>${esc(lvl)}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="vs-qe-ai-box ${isChangedType ? 'is-highlighted' : ''}">
        <div class="vs-qe-ai-head">
          <div class="vs-qe-ai-title">
            <strong>AI tạo câu dạng mới</strong>
            <span class="vs-qe-ai-level-pill">Giữ đúng mức độ: ${esc(levelLabel)}</span>
          </div>
          ${ed.aiPrevDraft ? `<button type="button" class="vs-text-link" data-vs-action="qe-ai-undo" ${ed.aiBusy ? 'disabled' : ''}>Hoàn tác bản AI</button>` : ''}
        </div>
        <p class="vs-qe-hint">${isChangedType
          ? `Đang chuyển từ <b>${esc(origCatLabel)}</b> sang <b>${esc(catLabel)}</b> — AI sẽ viết câu hỏi mới phù hợp dạng này và giữ nguyên độ khó <b>${esc(levelLabel)}</b>.`
          : `AI sẽ tạo một câu hỏi <b>${esc(catLabel)}</b> mới cùng kiến thức nhưng vẫn giữ đúng mức độ <b>${esc(levelLabel)}</b>.`}</p>
        <div class="vs-qe-ai-row">
          <input type="text" class="vs-qe-input" data-vs-qe-field="aiInstruction" value="${esc(ed.aiInstruction || '')}" placeholder="Yêu cầu thêm cho AI (tùy chọn), VD: đổi ngữ cảnh thực tế, giữ cùng công thức…" ${ed.aiBusy ? 'disabled' : ''}>
          <button type="button" class="vs-btn is-sm is-soft vs-qe-ai-btn" data-vs-action="qe-ai-transform" ${ed.aiBusy ? 'disabled' : ''}>
            ${ed.aiBusy ? '<span class="vs-spinner"></span>Đang tạo câu mới…' : `AI tạo câu ${esc(catLabel)}`}
          </button>
        </div>
        ${consentPromptHTML}
        ${aiFeedbackHTML}
      </div>
      <label class="vs-field">
        <span>Nội dung đề bài (hỗ trợ Markdown &amp; công thức LaTeX trong dấu $…$)</span>
        <textarea class="vs-qe-textarea vs-qe-md-textarea" rows="3" data-vs-qe-field="stem" placeholder="Nhập nội dung câu hỏi…">${esc(currentStem)}</textarea>
      </label>
      <div class="vs-qe-preview-box">
        <span class="vs-qe-preview-label">Xem trước hiển thị nội dung &amp; công thức</span>
        <div class="vs-qe-preview-body" id="vs-qe-live-preview">${previewHTML || '<span class="vs-qe-hint">(Trống)</span>'}</div>
      </div>
      ${renderInlineEditorAnswerBlock(draft, cat)}
      <label class="vs-field">
        <span>Lời giải / Giải thích</span>
        <textarea class="vs-qe-textarea" rows="2" data-vs-qe-field="explanation" placeholder="Nhập lời giải chi tiết hoặc ghi chú chấm…">${esc(draft.explanation || '')}</textarea>
      </label>`;
  }

  const scopeHTML = code
    ? `<div class="vs-qe-scope" role="radiogroup" aria-label="Phạm vi áp dụng chỉnh sửa">
        <label><input type="radio" name="vs-qe-scope" value="variant" ${scope === 'variant' ? 'checked' : ''}> Chỉ áp dụng cho <b>Mã ${esc(code)}</b></label>
        <label><input type="radio" name="vs-qe-scope" value="original" ${scope === 'original' ? 'checked' : ''}> Cập nhật <b>Đề gốc &amp; tất cả mã</b></label>
      </div>`
    : '<span class="vs-qe-hint">Đang chỉnh trực tiếp trên <b>Đề gốc</b> (tự động đồng bộ toàn bộ mã đề và lưu lịch sử hoàn tác).</span>';

  return `<section class="vs-qe-panel" aria-label="Chỉnh sửa nhanh câu hỏi trong Chia mã đề">
    <div class="vs-qe-head">
      <div class="vs-segmented" role="tablist" aria-label="Chế độ sửa câu">
        <button type="button" role="tab" class="vs-seg-btn ${mode === 'numbers' ? 'is-active' : ''}" aria-selected="${mode === 'numbers'}" data-vs-action="qe-set-mode" data-mode="numbers">Sửa số liệu</button>
        <button type="button" role="tab" class="vs-seg-btn ${mode === 'full' ? 'is-active' : ''}" aria-selected="${mode === 'full'}" data-vs-action="qe-set-mode" data-mode="full">Sửa câu &amp; Đổi dạng</button>
      </div>
      <button type="button" class="vs-btn is-sm is-quiet" data-vs-action="qe-cancel">Đóng</button>
    </div>
    <div class="vs-qe-body">${bodyHTML}</div>
    <div class="vs-qe-foot">
      ${scopeHTML}
      <div class="vs-qe-foot-btns">
        <button type="button" class="vs-btn is-sm" data-vs-action="qe-cancel">Hủy</button>
        <button type="button" class="vs-btn is-sm is-brand" data-vs-action="qe-save" ${ed.aiBusy ? 'disabled' : ''}>Áp dụng thay đổi</button>
      </div>
    </div>
  </section>`;
}

function renderExamPaperPreviewHTML(targetExam, { code = null, mappings = null } = {}) {
  const questions = Array.isArray(targetExam?.questions) ? targetExam.questions : [];
  const dept = String(targetExam?.department || '').trim();
  const school = String(targetExam?.school || 'TRƯỜNG HỌC').trim();
  const baseTitle = String(targetExam?.title || 'Đề thi').replace(/\s*·\s*Mã đề\s+\S+$/i, '').trim();
  const examPeriod = String(targetExam?.examPeriod || baseTitle).trim();
  const subject = String(targetExam?.subject || '').trim();
  const grade = String(targetExam?.grade || '').trim();
  const minutes = targetExam?.minutes || 45;
  const teacher = st.previewTeacher;

  let sharedDataHTML = '';
  if (Array.isArray(targetExam?.data) && targetExam.data.length && questions.some(usesTable)) {
    const labels = linkedDataLabels(targetExam);
    const dataRows = targetExam.data.map(row => `<tr><td>${esc(row.label)}</td><td style="text-align:right">${esc(row.value)}</td></tr>`).join('');
    let chart = '';
    try {
      chart = dataChartSVG(targetExam.data, labels.chart);
    } catch {
      chart = '';
    }
    sharedDataHTML = `<section class="vs-shared-data-box">
      <b>${esc(labels.title)}</b>
      <table><thead><tr><th>${esc(labels.headers[0])}</th><th style="text-align:right">${esc(labels.headers[1])}</th></tr></thead><tbody>${dataRows}</tbody></table>
      ${chart ? `<div style="margin-top:8px;text-align:center">${chart}</div>` : ''}
    </section>`;
  }

  const displayPlan = buildExamDisplayPlan(targetExam, { partNumbering: st.partNumbering });
  const origExamForRef = st.result?.originalExam || targetExam;
  const origPlan = buildExamDisplayPlan(origExamForRef, { partNumbering: st.partNumbering });
  let lastPassageKey = '';
  const bodyChunks = [];

  questions.forEach((q, idx) => {
    const qType = normalizeQuestionType(q?.type);
    const planItem = displayPlan.items[idx];
    if (planItem?.isPartStart) {
      bodyChunks.push(`<div class="vs-part-heading">${esc(planItem.partTitle)}</div>`);
    }

    const passage = resolvePassageForQuestion(targetExam, q);
    if (passage && passage.key !== lastPassageKey) {
      lastPassageKey = passage.key;
      const pContent = passage.richDoc
        ? renderRichDocument(notationRichDocument(passage.richDoc))
        : renderRichOrMath(passage.text || '');
      bodyChunks.push(`<div class="vs-passage-box">${passage.title ? `<h4>${esc(passage.title)}</h4>` : ''}<div>${pContent}</div></div>`);
    } else if (!passage) {
      lastPassageKey = '';
    }

    const mapping = Array.isArray(mappings) ? mappings[idx] : null;
    const origIdx = mapping ? Math.max(0, (mapping.originalNumber || 1) - 1) : idx;
    const origItem = origPlan.items[origIdx];
    const isCustomized = Boolean(code && st.variantOverrides?.[code]?.[String(q.id || '')]);
    const traces = [];
    if (isCustomized) {
      traces.push(`<span class="vs-q-trace-item is-custom">Đã sửa riêng Mã ${esc(code)}</span>`);
    }
    if (st.showOriginalRefs && mapping) {
      const origRefLabel = origItem
        ? (displayPlan.partNumbering === 'per_part' && origPlan.parts.length > 1
          ? `Gốc: ${origItem.fullLabel}`
          : `${origItem.prefix} gốc #${origItem.displayNumber}`)
        : `${qType === 'essay' ? 'Bài' : 'Câu'} gốc #${mapping.originalNumber}`;
      traces.push(`<span class="vs-q-trace-item">${esc(origRefLabel)}</span>`);
      if (mapping.lockedPosition) {
        traces.push('<span class="vs-q-trace-item is-lock">Cố định vị trí</span>');
      }
      if (mapping.optionsShuffled) {
        const pairs = Object.entries(mapping.optionMapping).map(([o, n]) => `${o}-${n}`).join(', ');
        const prefix = qType === 'truefalse' ? 'Hoán vị ý' : 'Hoán vị';
        traces.push(`<span class="vs-q-trace-item is-map" title="Ánh xạ từ đề gốc sang mã này">${prefix}: ${esc(pairs)}</span>`);
      } else if (mapping.optionsLockReason) {
        traces.push(`<span class="vs-q-trace-item is-lock" title="${esc(mapping.optionsLockReason)}">${qType === 'truefalse' ? 'Giữ nguyên a–d' : 'Giữ nguyên A–D'}</span>`);
      }
    }

    const stemHTML = renderRichOrMath(q.stem, q.richDoc, q.runs);
    const assetsHTML = renderQuestionAssetsPreview(q);
    const mcqCorrectIndices = qType === 'mcq' ? extractMcqCorrectIndices(q) : [];

    let optionsHTML = '';
    if (qType === 'mcq' && Array.isArray(q.options) && q.options.length) {
      const cols = choosePrintOptionColumns(q, targetExam.layout);
      const colCls = cols === 4 ? 'cols-4' : cols === 2 ? 'cols-2' : 'cols-1';
      optionsHTML = `<ul class="vs-options ${colCls}">${q.options.map((opt, oi) => {
        const parts = formatPrintOptionParts(opt, q.optionDocs?.[oi], 'mcq', oi, targetExam.layout);
        const isCorrect = teacher && q.answerKnown !== false && mcqCorrectIndices.includes(oi);
        return `<li class="vs-option ${isCorrect ? 'is-correct' : ''}"><span class="vs-option-prefix">${esc(parts.prefix)}</span><span>${parts.bodyHTML}</span></li>`;
      }).join('')}</ul>`;
    } else if (qType === 'truefalse' && Array.isArray(q.options) && q.options.length) {
      const tfVals = extractTrueFalseValues(q);
      optionsHTML = `<ul class="vs-options cols-1">${q.options.map((opt, oi) => {
        const parts = formatPrintOptionParts(opt, q.optionDocs?.[oi], 'truefalse', oi, targetExam.layout);
        const tv = oi < tfVals.length ? tfVals[oi] : null;
        const badge = teacher && typeof tv === 'boolean'
          ? `<span class="vs-tf-tag ${tv ? 'is-true' : 'is-false'}">${tv ? 'ĐÚNG' : 'SAI'}</span>`
          : '';
        return `<li class="vs-option"><span class="vs-option-prefix">${esc(parts.prefix)}</span><span>${parts.bodyHTML}</span>${badge}</li>`;
      }).join('')}</ul>`;
    } else if (qType === 'short') {
      const shortAns = extractShortAnswerText(q);
      optionsHTML = teacher
        ? `<div class="vs-solution-box"><b>Đáp án trả lời ngắn:</b> ${shortAns ? renderRichOrMath(shortAns) : 'Chưa nhập đáp án'}</div>`
        : '<p class="vs-short-line">Trả lời: ……………………………………</p>';
    } else if (qType === 'essay' && !teacher && targetExam?.layout?.writeOnPaper) {
      optionsHTML = '<div class="vs-essay-lines" aria-hidden="true"><span></span><span></span><span></span></div>';
    }

    let solutionHTML = '';
    if (teacher) {
      const solParts = [];
      if (qType === 'mcq' && q.answerKnown !== false && mcqCorrectIndices.length) {
        const ansStr = mcqCorrectIndices.map(i => OPTION_LABELS[i]).join(', ');
        solParts.push(`<p><b>${mcqCorrectIndices.length > 1 ? 'Các đáp án đúng' : 'Đáp án đúng'}:</b> ${esc(ansStr)}</p>`);
      }
      if (q.explanationDoc || (q.explanation && String(q.explanation).trim())) {
        const expHtml = q.explanationDoc
          ? renderRichDocument(notationRichDocument(q.explanationDoc))
          : renderMarkdownKatexHTML(String(q.explanation));
        solParts.push(`<div><b>Giải thích:</b> ${expHtml}</div>`);
      }
      if (q.variantOptionNote && String(q.variantOptionNote).trim()) {
        solParts.push(`<p style="font-size:12px;opacity:.82;margin:4px 0 0"><i>${esc(String(q.variantOptionNote))}</i></p>`);
      }
      if (Array.isArray(q.solutionSteps) && q.solutionSteps.length) {
        const steps = q.solutionSteps.map(step => `<li>${renderMarkdownKatexHTML(typeof step === 'string' ? step : (step?.text || step?.content || ''))}</li>`).join('');
        solParts.push(`<div><b>Các bước giải:</b><ol style="margin:4px 0 0 18px;padding:0">${steps}</ol></div>`);
      }
      if (Array.isArray(q.rubric) && q.rubric.length) {
        const rRows = q.rubric.map(r => {
          const ptsVal = r?.points != null
            ? Number(r.points)
            : (r?.pointsQ4 != null ? Number(r.pointsQ4) / 4 : null);
          const ptsStr = Number.isFinite(ptsVal) ? `${ptsVal.toLocaleString('vi-VN')} đ` : '';
          const txtHtml = renderMarkdownKatexHTML(String(r?.text || r?.criterion || r?.step || ''));
          return `<li>${txtHtml}${ptsStr ? ` <b>(${esc(ptsStr)})</b>` : ''}</li>`;
        }).join('');
        solParts.push(`<div><b>Hướng dẫn chấm:</b><ul style="margin:4px 0 0 18px;padding:0">${rRows}</ul></div>`);
      }
      if (solParts.length) {
        solutionHTML = `<div class="vs-solution-box">${solParts.join('')}</div>`;
      }
    }

    const ptsLabel = q.points ? ` (${Number(q.points).toLocaleString('vi-VN')} điểm)` : '';
    const pinnedCls = mapping?.lockedPosition ? ' is-pinned' : '';
    const customCls = isCustomized ? ' is-customized' : '';
    const qPrefix = planItem?.prefix || (qType === 'essay' ? 'Bài' : 'Câu');
    const qDisplayNum = planItem?.displayNumber ?? (idx + 1);
    const qIdStr = String(q.id || '');
    const isEditingThis = Boolean(
      st.editingCard
      && st.editingCard.qid === qIdStr
      && (st.editingCard.code || null) === (code || null)
    );
    const codeAttr = code ? `data-code="${esc(code)}"` : '';
    const editActionsHTML = `<div class="vs-q-edit-actions">
      <button type="button" class="vs-q-mini-btn ${isEditingThis && st.editingCard.mode === 'numbers' ? 'is-active' : ''}" data-vs-action="open-q-editor" data-mode="numbers" data-qid="${esc(qIdStr)}" ${codeAttr} title="Sửa nhanh các số liệu trong câu hỏi này">Sửa số liệu</button>
      <button type="button" class="vs-q-mini-btn ${isEditingThis && st.editingCard.mode === 'full' ? 'is-active' : ''}" data-vs-action="open-q-editor" data-mode="full" data-qid="${esc(qIdStr)}" ${codeAttr} title="Sửa nội dung, đổi dạng câu hỏi, điểm, đáp án hoặc lời giải">Sửa câu / Đổi dạng</button>
      ${isCustomized ? `<button type="button" class="vs-q-mini-btn is-reset" data-vs-action="reset-q-override" data-qid="${esc(qIdStr)}" data-code="${esc(code)}" title="Khôi phục câu này về đúng đề gốc">Khôi phục</button>` : ''}
    </div>`;

    bodyChunks.push(`<article class="vs-q-card${pinnedCls}${customCls}" data-vs-card-qid="${esc(qIdStr)}">
      <div class="vs-q-top">
        <span class="vs-q-num">${esc(qPrefix)} ${qDisplayNum}${esc(ptsLabel)}.</span>
        <div class="vs-q-top-right">
          ${traces.length ? `<div class="vs-q-trace">${traces.join('<span aria-hidden="true">·</span>')}</div>` : ''}
          ${editActionsHTML}
        </div>
      </div>
      ${isEditingThis ? renderInlineQuestionEditorHTML(st.editingCard) : `<div class="vs-q-stem">${stemHTML}</div>${assetsHTML}${optionsHTML}${solutionHTML}`}
    </article>`);
  });

  return `<article class="vs-paper" aria-label="Xem trước ${code ? `Mã đề ${esc(code)}` : 'Đề gốc'}">
    <div class="vs-paper-head">
      <div class="vs-paper-school">
        ${dept ? `<div>${esc(dept)}</div>` : ''}
        <strong>${esc(school)}</strong>
        <div>${teacher ? 'Bản giáo viên (có đáp án)' : 'Đề kiểm tra chính thức'}</div>
      </div>
      <div class="vs-paper-exam-meta">
        <h3>${esc(examPeriod)}</h3>
        <div>${subject ? `Môn: <b>${esc(subject)}</b>` : ''}${grade ? ` · Lớp ${esc(grade)}` : ''} · Thời gian: ${esc(minutes)} phút</div>
        <div class="vs-paper-code-box">${code ? `Mã đề: ${esc(code)}` : 'Đề gốc'}</div>
      </div>
    </div>
    ${targetExam?.instructions ? `<p class="vs-paper-instructions">${esc(targetExam.instructions)}</p>` : ''}
    ${sharedDataHTML}
    ${bodyChunks.join('')}
  </article>`;
}

function renderAnswerKeyPanelHTML() {
  if (!st.result) {
    return '<div class="vs-empty-state"><h3>Chưa có bảng đáp án</h3><p>Hãy kiểm tra cấu hình mã đề ở cột bên trái để sinh bảng đối chiếu đáp án.</p></div>';
  }
  const { answerKeyMatrix: matrix, variants } = st.result;
  const activeCode = variants.some(v => v.code === st.answerKeyCode) ? st.answerKeyCode : (variants[0]?.code || '');
  const selectedVariant = variants.find(v => v.code === activeCode) || variants[0];

  if (st.answerKeyMode === 'single' && selectedVariant) {
    const origPlan = buildExamDisplayPlan(st.result.originalExam, { partNumbering: st.partNumbering });
    const varPlan = buildExamDisplayPlan(selectedVariant.exam, { partNumbering: st.partNumbering });
    const pills = variants.map(v =>
      `<button type="button" class="vs-pill-btn ${v.code === selectedVariant.code ? 'is-active' : ''}" data-vs-action="pick-key-code" data-code="${esc(v.code)}">Mã ${esc(v.code)}</button>`
    ).join('');
    const tiles = selectedVariant.questionMappings.map((m, idx) => {
      const vLbl = varPlan.items[idx]?.shortLabel || `${m.type === 'essay' ? 'Bài' : 'Câu'} ${m.questionNumber}`;
      const oLbl = origPlan.items[Math.max(0, (m.originalNumber || 1) - 1)]?.shortLabel || `Câu ${m.originalNumber}`;
      return `<div class="vs-single-key-tile ${m.customized ? 'is-customized' : ''}"><span><strong>${esc(vLbl)}</strong><span class="vs-key-orig">Gốc: ${esc(oLbl)}${m.customized ? ' · Sửa riêng' : ''}</span></span><span class="vs-key-ans">${esc(m.variantAnswer)}</span></div>`;
    }).join('');
    const detailRows = selectedVariant.questionMappings.map((m, idx) => {
      const mapText = describeMappingPermutation(m);
      const catKey = m.category || m.type || 'mcq';
      const vLbl = varPlan.items[idx]?.fullLabel || `${m.type === 'essay' ? 'Bài' : 'Câu'} ${m.questionNumber}`;
      const oLbl = origPlan.items[Math.max(0, (m.originalNumber || 1) - 1)]?.fullLabel || `Câu ${m.originalNumber}`;
      return `<tr>
        <th scope="row">${esc(vLbl)}</th>
        <td><span class="vs-key-ans">${esc(m.variantAnswer)}</span></td>
        <td>${esc(oLbl)} (${esc(m.originalAnswer)})</td>
        <td>${esc(SHORT_TYPE_LABELS[catKey] || catKey)}</td>
        <td style="text-align:left">${esc(m.customized ? `${mapText} · Đã sửa riêng mã này` : mapText)}</td>
      </tr>`;
    }).join('');
    return `<div class="vs-answer-wrap">
      <section class="vs-answer-sheet">
        <div class="vs-answer-sheet-head">
          <h3>Đáp án chi tiết — Mã đề ${esc(selectedVariant.code)}</h3>
          <div class="vs-code-picker-pills" role="group" aria-label="Chọn mã đề xem đáp án">${pills}</div>
        </div>
        <div class="vs-single-key-grid">${tiles}</div>
        <div class="vs-table-scroll">
          <table class="vs-key-table is-detail">
            <thead><tr><th>Câu</th><th>Đáp án</th><th>Đối chiếu đề gốc</th><th>Dạng câu</th><th style="text-align:left">Hoán vị / Ghi chú</th></tr></thead>
            <tbody>${detailRows}</tbody>
          </table>
        </div>
      </section>
    </div>`;
  }

  const hasWideAnswers = matrix.rows.some(r =>
    r.cells.some(c => String(c.answer || '').length > 3)
  );
  const headCols = matrix.codes.map(c => `<th scope="col">Mã ${esc(c)}</th>`).join('');
  const rowsHtml = matrix.rows.map(row => {
    const cells = row.cells.map(cell =>
      `<td class="${cell.customized ? 'is-customized-cell' : ''}"><span class="vs-key-ans">${esc(cell.answer)}</span><span class="vs-key-orig">Gốc: ${esc(cell.originalLabel || `#${cell.originalNumber}`)}${cell.customized ? ' · Sửa riêng' : ''}</span></td>`
    ).join('');
    return `<tr><th scope="row">${esc(row.rowLabel || `${row.type === 'essay' ? 'Bài' : 'Câu'} ${row.questionNumber}`)}</th>${cells}</tr>`;
  }).join('');

  return `<div class="vs-answer-wrap">
    <section class="vs-answer-sheet">
      <div class="vs-answer-sheet-head">
        <h3>Bảng đáp án tổng hợp</h3>
        <span class="vs-answer-sheet-meta">${matrix.codes.length} mã đề · ${matrix.questionCount} câu hỏi</span>
      </div>
      <div class="vs-table-scroll">
        <table class="vs-key-table is-matrix ${hasWideAnswers ? 'has-wide-answers' : ''}">
          <thead><tr><th scope="col">Câu</th>${headCols}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </section>
  </div>`;
}

function renderMainAreaHTML(exam) {
  const variants = st.result?.variants || [];
  const isBusy = Boolean(st.busyAction);
  const isAnswerTab = st.activeTab === 'answer-key';
  const activeVariant = st.activeTab.startsWith('code:')
    ? variants[Number(st.activeTab.slice(5))] || null
    : null;
  const activeCode = activeVariant?.code || null;

  const tabsHTML = `<div class="vs-tabs-bar" role="tablist" aria-label="Danh sách mã đề và bảng đáp án">
    <button type="button" role="tab" class="vs-tab ${st.activeTab === 'original' ? 'is-active' : ''}" aria-selected="${st.activeTab === 'original'}" data-vs-action="select-tab" data-tab="original">Đề gốc</button>
    ${variants.length ? '<span class="vs-tab-divider" aria-hidden="true"></span>' : ''}
    ${variants.map((v, idx) => {
      const hasCustom = Boolean(st.variantOverrides?.[v.code] && Object.keys(st.variantOverrides[v.code]).length);
      return `<button type="button" role="tab" class="vs-tab ${st.activeTab === `code:${idx}` ? 'is-active' : ''}" aria-selected="${st.activeTab === `code:${idx}`}" data-vs-action="select-tab" data-tab="code:${idx}">Mã ${esc(v.code)}${hasCustom ? '<span class="vs-tab-custom-dot" title="Có câu chỉnh riêng cho mã này" aria-hidden="true"></span>' : ''}</button>`;
    }).join('')}
    <span class="vs-tab-divider" aria-hidden="true"></span>
    <button type="button" role="tab" class="vs-tab is-answer-tab ${isAnswerTab ? 'is-active' : ''}" aria-selected="${isAnswerTab}" data-vs-action="select-tab" data-tab="answer-key">Bảng đáp án</button>
  </div>`;

  let subbarHTML = '';
  if (isAnswerTab) {
    subbarHTML = `<div class="vs-subbar">
      <div class="vs-subbar-group">
        <div class="vs-segmented" role="group" aria-label="Chế độ xem bảng đáp án">
          <button type="button" class="vs-seg-btn ${st.answerKeyMode === 'all' ? 'is-active' : ''}" data-vs-action="set-key-mode" data-mode="all">Tổng hợp tất cả mã</button>
          <button type="button" class="vs-seg-btn ${st.answerKeyMode === 'single' ? 'is-active' : ''}" data-vs-action="set-key-mode" data-mode="single">Chi tiết từng mã</button>
        </div>
      </div>
      <div class="vs-subbar-group">
        <button type="button" class="vs-btn is-sm" data-vs-action="copy-answer-key" ${!st.result ? 'disabled' : ''}>Sao chép bảng</button>
        <button type="button" class="vs-btn is-sm" data-vs-action="export-key-csv" ${!st.result ? 'disabled' : ''}>Tải CSV</button>
        <button type="button" class="vs-btn is-sm is-soft" data-vs-action="export-key-docx" ${isBusy || !st.result ? 'disabled' : ''}>
          ${st.busyAction === 'export-key-docx' ? '<span class="vs-spinner"></span>Đang xuất…' : 'Tải Word (.docx)'}
        </button>
        <button type="button" class="vs-btn is-sm" data-vs-action="print-answer-key" ${!st.result ? 'disabled' : ''}>In bảng đáp án</button>
      </div>
    </div>`;
  } else {
    subbarHTML = `<div class="vs-subbar">
      <div class="vs-subbar-group">
        <div class="vs-segmented" role="group" aria-label="Chế độ xem đề">
          <button type="button" class="vs-seg-btn ${!st.previewTeacher ? 'is-active' : ''}" data-vs-action="set-preview-role" data-teacher="false">Bản học sinh</button>
          <button type="button" class="vs-seg-btn ${st.previewTeacher ? 'is-active' : ''}" data-vs-action="set-preview-role" data-teacher="true">Kèm đáp án &amp; lời giải</button>
        </div>
        ${activeVariant ? `<label class="vs-toggle-row" style="font-size:12px;align-items:center">
          <input type="checkbox" id="vs-show-orig-refs" ${st.showOriginalRefs ? 'checked' : ''} style="margin:0">
          <span>Hiện đối chiếu câu gốc</span>
        </label>` : ''}
      </div>
      <div class="vs-subbar-group">
        <button type="button" class="vs-btn is-sm is-soft" data-vs-action="export-single" data-format="docx" ${isBusy || !exam?.questions?.length ? 'disabled' : ''}>
          ${st.busyAction === 'export-single-docx' ? '<span class="vs-spinner"></span>Đang xuất…' : `Word (${activeCode ? `Mã ${esc(activeCode)}` : 'Đề gốc'})`}
        </button>
        <button type="button" class="vs-btn is-sm" data-vs-action="export-single" data-format="pdf" ${isBusy || !exam?.questions?.length ? 'disabled' : ''}>
          ${st.busyAction === 'export-single-pdf' ? '<span class="vs-spinner"></span>Đang xuất…' : 'PDF'}
        </button>
        <button type="button" class="vs-btn is-sm" data-vs-action="print-single" ${!exam?.questions?.length ? 'disabled' : ''}>In mã này</button>
      </div>
    </div>`;
  }

  let bannerHTML = '';
  if (st.errorMessage) {
    bannerHTML = `<div class="vs-inline-error" role="alert" style="max-width:820px;margin:0 auto 14px">${esc(st.errorMessage)}</div>`;
  } else if (st.lastDownload) {
    bannerHTML = `<div class="vs-banner" role="status">
      <span>Đã tạo <b>${esc(st.lastDownload.label)}</b> (${esc(st.lastDownload.filename)} · ${esc(formatBytes(st.lastDownload.bytes))}).</span>
      <a href="${esc(st.lastDownload.url)}" download="${esc(st.lastDownload.filename)}">Tải lại tệp</a>
    </div>`;
  }

  const notices = [];
  const stats = st.result?.stats;
  if (stats?.duplicateVariantCount > 0) {
    notices.push(
      `Với ${stats.questionCount} câu hỏi và cấu hình trộn/khóa hiện tại, chỉ tạo được ${stats.uniqueVariantCount}/${stats.variantCount} phương án sắp xếp khác nhau — có ${stats.duplicateVariantCount} mã có thứ tự trùng với mã khác.`
    );
  }
  if (stats?.unconfirmedAnswerCount > 0) {
    notices.push(
      `Đề còn ${stats.unconfirmedAnswerCount} câu chưa xác nhận đáp án (hiển thị dấu — trong bảng đáp án).`
    );
  }
  const noticeHTML = notices.length
    ? `<div class="vs-notice-warn" role="status">${notices.map(msg => `<p>${esc(msg)}</p>`).join('')}</div>`
    : '';

  let viewportContent = '';
  if (!exam?.questions?.length) {
    viewportContent = '<div class="vs-empty-state"><h3>Đề thi chưa có câu hỏi</h3><p>Hãy thêm ít nhất một câu hỏi trên bàn soạn rồi quay lại để chia mã đề.</p></div>';
  } else if (isAnswerTab) {
    viewportContent = renderAnswerKeyPanelHTML();
  } else if (activeVariant) {
    viewportContent = renderExamPaperPreviewHTML(activeVariant.exam, {
      code: activeVariant.code,
      mappings: activeVariant.questionMappings,
    });
  } else {
    viewportContent = renderExamPaperPreviewHTML(st.result?.originalExam || exam, {
      code: null,
      mappings: null,
    });
  }

  return `<section class="vs-main" aria-label="Xem trước mã đề và bảng đáp án">
    ${tabsHTML}
    ${subbarHTML}
    <div class="vs-preview-scroll">
      ${bannerHTML}
      ${noticeHTML}
      ${viewportContent}
    </div>
  </section>`;
}

function restoreTabsScroll(root, prevTabsScroll, ensureActiveVisible = false) {
  const tabsBar = root?.querySelector?.('.vs-tabs-bar');
  if (!tabsBar) return;
  if (prevTabsScroll) tabsBar.scrollLeft = prevTabsScroll;
  if (!ensureActiveVisible) return;
  const activeBtn = tabsBar.querySelector('.vs-tab.is-active');
  if (!activeBtn) return;
  const barRect = tabsBar.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  if (barRect.width > 0 && btnRect.width > 0) {
    if (btnRect.left < barRect.left) {
      tabsBar.scrollLeft = Math.max(0, tabsBar.scrollLeft - (barRect.left - btnRect.left) - 14);
    } else if (btnRect.right > barRect.right) {
      tabsBar.scrollLeft += (btnRect.right - barRect.right) + 14;
    }
  } else if (typeof activeBtn.scrollIntoView === 'function') {
    activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function formatHeaderMetaInfo() {
  if (!st?.result) {
    return { text: 'Chưa trộn', title: '' };
  }
  const mappings = st.result.variants?.[0]?.questionMappings || [];
  const autoLocked = mappings.filter(
    m => m?.optionsLockReason && !st.lockedOptionIds?.has?.(String(m.questionId || '')),
  );
  const fullSeed = String(st.seed || '').trim();
  const shortSeed = fullSeed.length > 10 ? fullSeed.slice(0, 8) : fullSeed;
  const parts = [
    `${st.result.variants.length} mã`,
    `Lần trộn #${st.shuffleRound}`,
    ...(shortSeed ? [`Seed ${shortSeed}`] : []),
  ];
  if (autoLocked.length > 0) {
    parts.push(`Tự khóa ${autoLocked.length} câu đặc biệt`);
  }
  const titleParts = [
    `Thuật toán Fisher-Yates xác định theo Seed ${fullSeed} (cùng seed và cấu hình sẽ cho kết quả trùng khớp 100%)`,
  ];
  if (autoLocked.length > 0) {
    titleParts.push(
      `Đã tự động giữ nguyên phương án cho ${autoLocked.length} câu chứa phương án phụ thuộc vị trí (VD: "Tất cả đều đúng", "Cả A và B")`,
    );
  }
  return { text: parts.join(' · '), title: titleParts.join('. ') };
}

function renderStudio({ ensureActiveTabVisible = false } = {}) {
  if (!studioDialog || !st) return;
  const exam = getSourceExam();
  const qCount = exam?.questions?.length || 0;
  const prevPreviewScroll = studioDialog.querySelector('.vs-preview-scroll')?.scrollTop || 0;
  const prevSidebarScroll = studioDialog.querySelector('.vs-sidebar-scroll')?.scrollTop || 0;
  const prevTabsScroll = studioDialog.querySelector('.vs-tabs-bar')?.scrollLeft || 0;
  const composition = formatTypeComposition(exam);
  const subjectLine = [
    exam?.title || 'Đề thi',
    exam?.subject ? `${exam.subject}${exam?.grade ? ` lớp ${exam.grade}` : ''}` : '',
    composition || `${qCount} câu hỏi`,
  ].filter(Boolean).join(' · ');
  const headerMeta = formatHeaderMetaInfo();

  studioDialog.innerHTML = `
    <header class="vs-header">
      <div class="vs-title-group">
        <div class="vs-title-row">
          <h2 id="vs-dialog-title">Chia mã đề</h2>
          <span class="vs-meta-tag" id="vs-header-meta" title="${esc(headerMeta.title)}">${esc(headerMeta.text)}</span>
        </div>
        <p class="vs-subtitle">${esc(subjectLine)}</p>
      </div>
      <div class="vs-header-actions">
        <button type="button" class="vs-btn" data-vs-action="open-classic-export" title="Mở hộp thoại Xuất đề (OMR, Ma trận, Moodle, LaTeX…); đóng lại sẽ quay về đây">Xuất nâng cao</button>
        <button type="button" class="vs-btn is-quiet" data-vs-action="close" aria-label="Đóng phòng chia mã đề">Đóng</button>
      </div>
    </header>
    <div class="vs-body">
      ${renderSidebarHTML(exam)}
      ${renderMainAreaHTML(exam)}
    </div>
  `;

  const nextPreview = studioDialog.querySelector('.vs-preview-scroll');
  if (nextPreview && prevPreviewScroll) nextPreview.scrollTop = prevPreviewScroll;
  const nextSidebar = studioDialog.querySelector('.vs-sidebar-scroll');
  if (nextSidebar && prevSidebarScroll) nextSidebar.scrollTop = prevSidebarScroll;
  restoreTabsScroll(studioDialog, prevTabsScroll, ensureActiveTabVisible);
}

/**
 * Update ONLY validation status + right preview pane when editing code inputs inline
 * so the user's typing cursor inside input[data-vs-code-idx] NEVER loses focus.
 */
function updateLiveAfterCodeInput() {
  if (!studioDialog || !st) return;
  const check = validateVariantCodes(st.codes);
  studioDialog.querySelectorAll('.vs-code-chip[data-vs-chip-idx]').forEach(chip => {
    const idx = Number(chip.dataset.vsChipIdx);
    const isErr = check.emptyIndices.includes(idx) || check.duplicateIndices.includes(idx);
    chip.classList.toggle('is-error', isErr);
  });
  const errBox = studioDialog.querySelector('#vs-code-errors');
  if (errBox) {
    errBox.innerHTML = check.valid ? '' : `<p class="vs-inline-error" role="alert">${esc(check.errors.join(' '))}</p>`;
  }
  const genBtn = studioDialog.querySelector('#vs-generate-btn');
  const zipBtn = studioDialog.querySelector('[data-vs-action="export-zip"]');
  const canRun = !st.busyAction && check.valid && Boolean(getSourceExam()?.questions?.length);
  if (genBtn) genBtn.disabled = !canRun;
  if (zipBtn) zipBtn.disabled = !canRun;

  if (check.valid && syncLiveVariants({ freshSeed: false })) {
    const prevScroll = studioDialog.querySelector('.vs-preview-scroll')?.scrollTop || 0;
    const prevTabsScroll = studioDialog.querySelector('.vs-tabs-bar')?.scrollLeft || 0;
    const oldMain = studioDialog.querySelector('.vs-main');
    if (oldMain) {
      const tpl = document.createElement('template');
      tpl.innerHTML = renderMainAreaHTML(getSourceExam()).trim();
      const nextMain = tpl.content.firstElementChild;
      if (nextMain) {
        oldMain.replaceWith(nextMain);
        const nextScroll = nextMain.querySelector('.vs-preview-scroll');
        if (nextScroll && prevScroll) nextScroll.scrollTop = prevScroll;
        restoreTabsScroll(nextMain, prevTabsScroll, false);
      }
    }
    const metaTag = studioDialog.querySelector('#vs-header-meta');
    if (metaTag && st.result) {
      const headerMeta = formatHeaderMetaInfo();
      metaTag.textContent = headerMeta.text;
      metaTag.title = headerMeta.title;
    }
  }
}

async function handleExportSingle(format) {
  if (st.busyAction) return;
  const exam = getSourceExam();
  if (!exam?.questions?.length) return;
  const variants = st.result?.variants || [];
  const activeVariant = st.activeTab.startsWith('code:')
    ? variants[Number(st.activeTab.slice(5))] || null
    : null;
  const targetExam = clone(activeVariant ? activeVariant.exam : (st.result?.originalExam || exam));
  const code = activeVariant?.code || '';
  const teacher = st.previewTeacher;

  st.busyAction = `export-single-${format}`;
  st.errorMessage = '';
  renderStudio();
  try {
    const res = await postJson('/api/save-export', {
      type: 'exam',
      exam: targetExam,
      format,
      teacher,
      headerConfig: buildHeaderConfig(targetExam, code),
      allowDraft: true,
    });
    const label = `${code ? `Mã đề ${code}` : 'Đề gốc'} (${teacher ? 'Bản giáo viên' : 'Bản học sinh'} · ${format.toUpperCase()})`;
    st.lastDownload = { label, url: res.url, filename: res.filename, bytes: res.bytes };
    triggerDownloadUrl(res.url, res.filename);
    studioCtx?.toast?.(`Đã xuất ${label}.`);
  } catch (err) {
    st.errorMessage = formatTeacherError(err, `Chưa xuất được tệp ${format.toUpperCase()}.`);
    studioCtx?.toast?.(st.errorMessage);
  } finally {
    st.busyAction = '';
    renderStudio();
  }
}

async function handleExportZipPack() {
  if (!st.result || st.busyAction) return;
  st.busyAction = 'export-zip';
  st.errorMessage = '';
  renderStudio();
  try {
    const res = await postJson('/api/variants/export-pack', {
      exam: st.result.originalExam,
      variants: st.result.variants,
      format: st.exportFormat,
      includeTeacherCopies: st.includeTeacherInZip,
      includeAnswerKey: true,
      headerConfig: buildHeaderConfig(st.result.originalExam, ''),
      allowDraft: true,
    });
    const label = `Bộ ${res.variantCount || st.result.variants.length} mã đề (${st.exportFormat.toUpperCase()}) và bảng đáp án`;
    st.lastDownload = { label, url: res.url, filename: res.filename, bytes: res.bytes };
    triggerDownloadUrl(res.url, res.filename);
    studioCtx?.toast?.(`Đã download ${label}.`);
  } catch (err) {
    st.errorMessage = formatTeacherError(err, 'Chưa download được bộ mã đề.');
    studioCtx?.toast?.(st.errorMessage);
  } finally {
    st.busyAction = '';
    renderStudio();
  }
}

async function handleExportAnswerKeyDocx() {
  if (!st.result || st.busyAction) return;
  st.busyAction = 'export-key-docx';
  st.errorMessage = '';
  renderStudio();
  try {
    const res = await postJson('/api/variants/export-answer-key', {
      exam: st.result.originalExam,
      variants: st.result.variants,
      format: 'docx',
    });
    st.lastDownload = { label: 'Bảng đáp án tổng hợp (.docx)', url: res.url, filename: res.filename, bytes: res.bytes };
    triggerDownloadUrl(res.url, res.filename);
    studioCtx?.toast?.('Đã tải Bảng đáp án tổng hợp (.docx).');
  } catch (err) {
    st.errorMessage = formatTeacherError(err, 'Chưa xuất được Bảng đáp án Word.');
    studioCtx?.toast?.(st.errorMessage);
  } finally {
    st.busyAction = '';
    renderStudio();
  }
}

function handleSinglePrint() {
  const exam = getSourceExam();
  if (!exam?.questions?.length) return;
  const variants = st.result?.variants || [];
  const activeVariant = st.activeTab.startsWith('code:')
    ? variants[Number(st.activeTab.slice(5))] || null
    : null;
  const targetExam = clone(activeVariant ? activeVariant.exam : (st.result?.originalExam || exam));
  if (activeVariant) {
    targetExam.variantCode = activeVariant.code;
    targetExam.examCode = activeVariant.code;
  }
  printExamPaper(targetExam, { teacher: st.previewTeacher });
  studioCtx?.toast?.(`Đang mở hộp thoại in ${activeVariant ? `Mã đề ${activeVariant.code}` : 'Đề gốc'}…`);
}

function openInlineQuestionEditor(code, qid, mode = 'numbers') {
  const variantObj = code ? st.result?.variants?.find(v => v.code === code) : null;
  const targetExam = variantObj ? variantObj.exam : (st.result?.originalExam || getSourceExam());
  const q = targetExam?.questions?.find(item => String(item?.id || '') === String(qid || ''));
  if (!q) return;
  const variantMapping = variantObj?.questionMappings?.find(m => String(m?.questionId || '') === String(qid || '')) || null;
  const draft = clone(q);
  const baseStem = String(q.stem ?? '') || documentPlain(q.richDoc);
  const baseMarkdown = richDocToMarkdown(q.richDoc, baseStem);
  draft.stem = baseMarkdown;
  draft.explanation = String(q.explanation ?? '') || documentPlain(q.explanationDoc);
  draft._origExpl = draft.explanation;
  if (normalizeQuestionType(draft.type) === 'truefalse') {
    const tfVals = extractTrueFalseValues(q);
    const optLen = Array.isArray(draft.options) ? draft.options.length : tfVals.length;
    draft.truthValues = Array.from({ length: optLen }, (_, oi) => (oi < tfVals.length && typeof tfVals[oi] === 'boolean' ? tfVals[oi] : true));
  }
  if (Array.isArray(draft.rubric)) {
    draft.rubric = draft.rubric.map(r => {
      const txt = String(r?.text ?? r?.criterion ?? r?.step ?? r?.content ?? '').trim();
      const pts = r?.points != null ? Number(r.points) : (r?.pointsQ4 != null ? Number(r.pointsQ4) / 4 : 0);
      return {
        ...r,
        text: txt,
        points: Number.isFinite(pts) ? pts : 0,
        _origText: txt,
      };
    });
  }
  const origCat = resolveQuestionCategory(q);
  st.editingCard = {
    code: code || null,
    qid: String(q.id),
    mode: mode === 'full' ? 'full' : 'numbers',
    scope: code ? 'variant' : 'original',
    baseStem,
    baseMarkdown,
    baseRichDoc: q.richDoc ? clone(q.richDoc) : null,
    variantOptionMapping: variantMapping?.optionsShuffled ? clone(variantMapping.optionMapping || {}) : null,
    variantOrigCategory: origCat,
    origCategory: origCat,
    suggestSeq: 0,
    aiBusy: false,
    aiNeedConsent: false,
    aiError: '',
    aiNotice: '',
    aiInstruction: '',
    aiPrevDraft: null,
    draft,
  };
  renderStudio();
}

async function handleAiTransformQuestion({ consentConfirmed = false } = {}) {
  const ed = st?.editingCard;
  if (!ed || ed.aiBusy) return;
  const exam = getSourceExam();
  const hasConsent = Boolean(
    consentConfirmed ||
    st.aiConsentGranted ||
    exam?.aiConsent ||
    document.querySelector('#ai-consent')?.checked
  );
  if (!hasConsent) {
    ed.aiNeedConsent = true;
    ed.aiError = '';
    renderStudio();
    return;
  }
  st.aiConsentGranted = true;
  ed.aiNeedConsent = false;
  ed.aiBusy = true;
  ed.aiError = '';
  ed.aiNotice = '';
  const targetCategory = resolveQuestionCategory(ed.draft);
  const targetLevel = Number.isInteger(Number(ed.draft.level))
    ? Math.max(0, Math.min(LEVELS.length - 1, Number(ed.draft.level)))
    : 0;
  const editSessionRef = ed;
  const prevSnapshot = clone(ed.draft);
  renderStudio();

  try {
    const res = await postJson('/api/variants/ai-transform-question', {
      question: prevSnapshot,
      targetCategory,
      targetLevel,
      subject: String(exam?.subject || ''),
      grade: exam?.grade ?? null,
      examTitle: String(exam?.title || ''),
      variantCode: String(ed.code || ''),
      instruction: String(ed.aiInstruction || '').trim(),
      curriculumMode: String(exam?.curriculumMode || 'strict_gdpt2018'),
      consent: true,
    });
    if (!st || st.editingCard !== editSessionRef) return;
    if (!res?.question || typeof res.question !== 'object') {
      throw new Error('AI chưa trả về câu hỏi hợp lệ.');
    }
    const nextQ = clone(res.question);
    nextQ.id = prevSnapshot.id;
    nextQ.level = Number.isInteger(res.keptLevel) ? res.keptLevel : targetLevel;
    if (prevSnapshot.points != null && prevSnapshot.points !== '' && Number(prevSnapshot.points) > 0) {
      nextQ.points = Number(prevSnapshot.points);
    }
    nextQ._origExpl = '';
    if (normalizeQuestionType(nextQ.type) === 'truefalse') {
      const tfVals = extractTrueFalseValues(nextQ);
      const optLen = Array.isArray(nextQ.options) ? nextQ.options.length : tfVals.length;
      nextQ.truthValues = Array.from({ length: optLen }, (_, oi) => (oi < tfVals.length && typeof tfVals[oi] === 'boolean' ? tfVals[oi] : true));
    }
    if (Array.isArray(nextQ.rubric)) {
      nextQ.rubric = nextQ.rubric.map(r => ({
        ...r,
        text: String(r?.text ?? r?.criterion ?? r?.step ?? r?.content ?? '').trim(),
        points: Number(r?.points) || 0,
      }));
    }
    ed.aiPrevDraft = prevSnapshot;
    ed.draft = nextQ;
    const catLbl = SHORT_TYPE_LABELS[targetCategory] || targetCategory;
    const lvlLbl = res.keptLevelLabel || LEVELS[nextQ.level] || LEVELS[0];
    ed.aiNotice = `AI đã tạo câu ${catLbl} mới (giữ đúng mức độ ${lvlLbl}). Kiểm tra nội dung & đáp án bên dưới rồi bấm “Áp dụng thay đổi”.`;
    studioCtx?.toast?.(`AI đã tạo câu ${catLbl} mới (mức ${lvlLbl}).`);
  } catch (err) {
    if (!st || st.editingCard !== editSessionRef) return;
    ed.aiError = formatTeacherError(err, 'Chưa tạo được câu dạng mới bằng AI. Thầy cô kiểm tra kết nối AI hoặc tự sửa trực tiếp.');
  } finally {
    if (st && st.editingCard === editSessionRef) {
      ed.aiBusy = false;
      renderStudio();
    }
  }
}

function unshuffleQuestionBackToOriginalOrder(updatedQ, optionMapping) {
  if (!optionMapping || typeof optionMapping !== 'object') return updatedQ;
  const entries = Object.entries(optionMapping);
  if (!entries.length) return updatedQ;
  const qType = normalizeQuestionType(updatedQ.type);
  const labels = qType === 'truefalse' ? ['a', 'b', 'c', 'd', 'e', 'f'] : OPTION_LABELS;
  const opts = Array.isArray(updatedQ.options) ? updatedQ.options : [];
  if (opts.length !== entries.length) return updatedQ;
  // optionMapping maps originalLabel -> variantLabel; build variantIdx -> origIdx
  const origToVar = new Array(opts.length).fill(-1);
  const varToOrig = new Array(opts.length).fill(-1);
  for (const [origLbl, varLbl] of entries) {
    const oi = labels.indexOf(origLbl);
    const vi = labels.indexOf(varLbl);
    if (oi < 0 || vi < 0 || oi >= opts.length || vi >= opts.length) return updatedQ;
    origToVar[oi] = vi;
    varToOrig[vi] = oi;
  }
  if (origToVar.some(x => x < 0) || varToOrig.some(x => x < 0)) return updatedQ;

  const next = clone(updatedQ);
  next.options = origToVar.map(vi => opts[vi]);
  if (Array.isArray(updatedQ.optionDocs) && updatedQ.optionDocs.length === opts.length) {
    next.optionDocs = origToVar.map(vi => updatedQ.optionDocs[vi]);
  }
  if (qType === 'truefalse' && Array.isArray(updatedQ.truthValues) && updatedQ.truthValues.length === opts.length) {
    next.truthValues = origToVar.map(vi => updatedQ.truthValues[vi]);
    next.answer = next.truthValues.map(v => (v ? 'Đ' : 'S')).join('');
  } else if (qType === 'mcq') {
    if (resolveQuestionCategory(next) === 'multi') {
      const varIndices = extractMcqCorrectIndices(updatedQ);
      const origIndices = varIndices.map(vi => varToOrig[vi]).filter(i => i >= 0).sort((a, b) => a - b);
      next.answers = origIndices.length ? origIndices : [0];
      next.answer = next.answers[0];
    } else if (Number.isInteger(updatedQ.answer) && updatedQ.answer >= 0 && updatedQ.answer < opts.length) {
      next.answer = varToOrig[updatedQ.answer];
    }
  }
  return next;
}

function buildFinalQuestionFromEditor(ed) {
  const draft = clone(ed.draft);
  const rawStem = String(draft.stem ?? '');
  const baseMd = String(ed.baseMarkdown ?? ed.baseStem ?? '');
  const origImages = Array.isArray(ed.baseRichDoc?.content)
    ? ed.baseRichDoc.content.filter(n => n?.type === 'image')
    : [];
  if (rawStem === baseMd) {
    draft.stem = ed.baseStem;
    if (ed.baseRichDoc) draft.richDoc = clone(ed.baseRichDoc);
  } else {
    const parsedMd = markdownTextToRichDoc(rawStem, origImages);
    if (parsedMd.hasMarkdown || origImages.length) {
      draft.richDoc = parsedMd.doc;
      draft.stem = parsedMd.plain;
    } else {
      draft.stem = rawStem;
      draft.richDoc = null;
    }
    draft.runs = null;
  }

  const nextExpl = String(draft.explanation ?? '');
  const origExpl = String(ed.draft._origExpl ?? '');
  if (nextExpl !== origExpl) {
    draft.explanation = nextExpl;
    draft.explanationDoc = null;
  }
  delete draft._origExpl;

  const cat = resolveQuestionCategory(draft);
  if (cat === 'mcq' || cat === 'multi') {
    draft.options = (Array.isArray(draft.options) ? draft.options : []).map(o => String(o ?? ''));
    if (Array.isArray(draft.optionDocs)) {
      draft.optionDocs = draft.options.map((o, idx) => {
        const d = draft.optionDocs[idx];
        return d && documentPlain(d) === o ? d : null;
      });
    }
    const indices = extractMcqCorrectIndices(draft);
    if (cat === 'multi') {
      draft.type = 'mcq';
      draft.multiSelect = true;
      draft.answers = indices.length ? indices : [0];
      draft.answer = draft.answers[0];
      draft.answerKnown = true;
    } else {
      draft.type = 'mcq';
      delete draft.multiSelect;
      delete draft.answers;
      delete draft.correctAnswers;
      draft.answer = indices.length ? indices[0] : 0;
      draft.answerKnown = true;
    }
  } else if (cat === 'truefalse') {
    draft.type = 'truefalse';
    draft.options = (Array.isArray(draft.options) ? draft.options : []).map(o => String(o ?? ''));
    const tfVals = draft.options.map((_, i) => Boolean(draft.truthValues?.[i]));
    draft.truthValues = tfVals;
    draft.answer = tfVals.map(v => (v ? 'Đ' : 'S')).join('');
    draft.answerKnown = true;
    if (Array.isArray(draft.optionDocs)) {
      draft.optionDocs = draft.options.map((o, idx) => {
        const d = draft.optionDocs[idx];
        return d && documentPlain(d) === o ? d : null;
      });
    }
  } else if (cat === 'short') {
    draft.type = 'short';
    draft.options = [];
    draft.optionDocs = [];
    const ans = String(draft.answerText ?? draft.answer ?? '').trim();
    draft.answerText = ans;
    draft.answer = ans;
    draft.answerKnown = Boolean(ans);
  } else if (cat === 'essay') {
    draft.type = 'essay';
    draft.options = [];
    draft.optionDocs = [];
    draft.answer = null;
    draft.answerKnown = false;
    draft.rubric = (Array.isArray(draft.rubric) ? draft.rubric : [])
      .map(r => {
        const txt = String(r?.text ?? r?.criterion ?? r?.step ?? r?.content ?? '').trim();
        if (!txt) return null;
        const ptsRaw = r?.points != null ? Number(r.points) : (r?.pointsQ4 != null ? Number(r.pointsQ4) / 4 : 0);
        const origTxt = r?._origText;
        const nextR = {
          ...r,
          text: txt,
          points: Math.max(0, Number.isFinite(ptsRaw) ? ptsRaw : 0),
          richDoc: origTxt !== undefined && txt === origTxt ? (r.richDoc || null) : null,
        };
        delete nextR.pointsQ4;
        delete nextR._origText;
        return nextR;
      })
      .filter(Boolean);
  }

  const ptsNum = Number(draft.points);
  if (Number.isFinite(ptsNum) && ptsNum > 0) {
    draft.points = Math.round(ptsNum * 100) / 100;
    delete draft.pointsQ4;
  } else {
    delete draft.points;
    delete draft.pointsQ4;
  }
  const lvlNum = Number(draft.level);
  draft.level = Number.isInteger(lvlNum) && lvlNum >= 0 && lvlNum < LEVELS.length ? lvlNum : 0;
  return draft;
}

function saveInlineQuestionEditor() {
  const ed = st?.editingCard;
  if (!ed) return;
  const updatedQ = buildFinalQuestionFromEditor(ed);
  if (ed.scope === 'original' || !ed.code) {
    const forOriginal = (ed.code && ed.variantOptionMapping && resolveQuestionCategory(updatedQ) === ed.variantOrigCategory)
      ? unshuffleQuestionBackToOriginalOrder(updatedQ, ed.variantOptionMapping)
      : updatedQ;
    if (studioCtx?.change) {
      studioCtx.change('Sửa câu hỏi trong Chia mã đề', targetExam => {
        const idx = (targetExam.questions || []).findIndex(item => String(item?.id || '') === ed.qid);
        if (idx === -1) return;
        const prevQ = targetExam.questions[idx];
        const merged = {
          ...prevQ,
          ...forOriginal,
          id: prevQ.id,
          pageBreak: prevQ.pageBreak,
        };
        targetExam.questions[idx] = merged;
        touch(merged);
        check(targetExam, merged);
      });
    }
    // Remove per-code override on this question since user promoted edits to Đề gốc
    for (const codeKey of Object.keys(st.variantOverrides || {})) {
      if (st.variantOverrides[codeKey]?.[ed.qid]) {
        delete st.variantOverrides[codeKey][ed.qid];
        if (!Object.keys(st.variantOverrides[codeKey]).length) delete st.variantOverrides[codeKey];
      }
    }
    st.editingCard = null;
    syncLiveVariants({ freshSeed: false });
    renderStudio();
    studioCtx?.toast?.('Đã cập nhật câu hỏi vào Đề gốc và đồng bộ toàn bộ mã đề.');
  } else {
    if (!st.variantOverrides[ed.code]) st.variantOverrides[ed.code] = {};
    st.variantOverrides[ed.code][ed.qid] = updatedQ;
    st.editingCard = null;
    rebuildDisplayResult();
    renderStudio();
    studioCtx?.toast?.(`Đã lưu chỉnh sửa riêng cho Mã ${ed.code} (đồng bộ bảng đáp án và tệp xuất).`);
  }
}

function applyCountAndStyle(nextCount, nextStyle = st.codeStyle) {
  const prevCodes = Array.isArray(st.codes) ? st.codes.slice() : [];
  const clamped = Math.max(1, Math.min(MAX_VARIANT_COUNT, Math.floor(Number(nextCount) || 1)));
  st.count = clamped;
  st.codeStyle = nextStyle;
  st.codes = generateVariantCodes({
    count: st.count,
    style: st.codeStyle,
    prefix: st.codePrefix,
    startNumber: st.codeStart,
    padLength: st.codePad,
  });
  // Ánh xạ lại các chỉnh sửa riêng theo vị trí mã mới (và bỏ các mã đã giảm đi) để không mồ côi
  if (st.variantOverrides && Object.keys(st.variantOverrides).length) {
    const remapped = {};
    for (let i = 0; i < st.codes.length; i++) {
      const oldCode = prevCodes[i];
      const newCode = st.codes[i];
      if (oldCode && st.variantOverrides[oldCode]) {
        remapped[newCode] = st.variantOverrides[oldCode];
      }
    }
    st.variantOverrides = remapped;
  }
  syncLiveVariants({ freshSeed: false });
}

function openClassicExportWithReturn(dialog) {
  returnFromClassicExport = true;
  dialog.close();
  studioCtx?.act?.('export');
  const mainDialog = document.getElementById('dialog');
  if (mainDialog) {
    const onClassicClose = () => {
      mainDialog.removeEventListener('close', onClassicClose);
      if (!returnFromClassicExport) return;
      returnFromClassicExport = false;
      if (studioCtx && st && getSourceExam()?.id === st.examId) {
        openVariantStudio(studioCtx, { resume: true });
      }
    };
    mainDialog.addEventListener('close', onClassicClose);
  } else {
    returnFromClassicExport = false;
  }
}

function bindDialogEvents(dialog) {
  dialog.addEventListener('close', () => {
    if (!returnFromClassicExport && returnFocusEl && returnFocusEl.isConnected) {
      returnFocusEl.focus({ preventScroll: true });
    }
    if (!returnFromClassicExport) returnFocusEl = null;
  });

  dialog.addEventListener('click', ev => {
    if (ev.target === dialog) {
      dialog.close();
      return;
    }
    const btn = ev.target?.closest?.('[data-vs-action]');
    if (!btn || !st) return;
    const action = btn.dataset.vsAction;

    switch (action) {
      case 'close':
        returnFromClassicExport = false;
        dialog.close();
        return;
      case 'open-classic-export':
        openClassicExportWithReturn(dialog);
        return;
      case 'set-count':
        applyCountAndStyle(Number(btn.dataset.count), st.codeStyle);
        renderStudio();
        return;
      case 'generate':
      case 'reshuffle':
        reshuffleWithFreshSeed();
        return;
      case 'select-tab':
        st.activeTab = btn.dataset.tab || 'original';
        st.editingCard = null;
        renderStudio({ ensureActiveTabVisible: true });
        return;
      case 'open-q-editor':
        openInlineQuestionEditor(btn.dataset.code || null, btn.dataset.qid || '', btn.dataset.mode || 'numbers');
        return;
      case 'qe-set-mode':
        if (st.editingCard) {
          st.editingCard.mode = btn.dataset.mode === 'full' ? 'full' : 'numbers';
          renderStudio();
        }
        return;
      case 'qe-suggest-numbers':
        if (st.editingCard) {
          const baseText = String(st.editingCard.baseMarkdown ?? st.editingCard.baseStem ?? st.editingCard.draft.stem ?? '');
          const tokens = extractEditableNumbers(baseText);
          if (!tokens.length) {
            studioCtx?.toast?.('Câu này chưa có số liệu để gợi ý đổi tự động; thầy cô có thể sửa trực tiếp văn bản bên dưới.');
            return;
          }
          st.editingCard.suggestSeq = (st.editingCard.suggestSeq || 0) + 1;
          const seedKey = `${st.editingCard.code || 'orig'}::${st.editingCard.qid}::${st.shuffleRound}::${st.editingCard.suggestSeq}`;
          const suggested = suggestNumericVariantEdits(tokens, seedKey);
          const nextValues = Object.fromEntries(tokens.map(t => [t.index, suggested[t.index] ?? t.value]));
          st.editingCard.draft.stem = applyNumericEditsToText(baseText, nextValues);
          renderStudio();
        }
        return;
      case 'qe-reset-numbers':
        if (st.editingCard) {
          st.editingCard.draft.stem = String(st.editingCard.baseMarkdown ?? st.editingCard.baseStem ?? '');
          renderStudio();
        }
        return;
      case 'qe-ai-transform':
        void handleAiTransformQuestion();
        return;
      case 'qe-ai-confirm-consent':
        void handleAiTransformQuestion({ consentConfirmed: true });
        return;
      case 'qe-ai-cancel-consent':
        if (st.editingCard) {
          st.editingCard.aiNeedConsent = false;
          renderStudio();
        }
        return;
      case 'qe-ai-undo':
        if (st.editingCard?.aiPrevDraft) {
          st.editingCard.draft = clone(st.editingCard.aiPrevDraft);
          st.editingCard.aiPrevDraft = null;
          st.editingCard.aiNotice = '';
          st.editingCard.aiError = '';
          renderStudio();
          studioCtx?.toast?.('Đã hoàn tác về nội dung câu hỏi trước khi AI tạo mới.');
        }
        return;
      case 'qe-add-option':
        if (st.editingCard) {
          const opts = Array.isArray(st.editingCard.draft.options) ? st.editingCard.draft.options : [];
          if (opts.length < 6) {
            opts.push('');
            st.editingCard.draft.options = opts;
            if (Array.isArray(st.editingCard.draft.truthValues)) {
              st.editingCard.draft.truthValues.push(false);
            }
            renderStudio();
          }
        }
        return;
      case 'qe-del-option':
        if (st.editingCard) {
          const oi = Number(btn.dataset.optIdx);
          const opts = Array.isArray(st.editingCard.draft.options) ? st.editingCard.draft.options : [];
          if (opts.length > 2 && Number.isInteger(oi) && oi >= 0 && oi < opts.length) {
            opts.splice(oi, 1);
            if (Array.isArray(st.editingCard.draft.optionDocs)) st.editingCard.draft.optionDocs.splice(oi, 1);
            if (Array.isArray(st.editingCard.draft.truthValues)) st.editingCard.draft.truthValues.splice(oi, 1);
            if (resolveQuestionCategory(st.editingCard.draft) === 'multi') {
              const cur = extractMcqCorrectIndices(st.editingCard.draft)
                .filter(idx => idx !== oi)
                .map(idx => (idx > oi ? idx - 1 : idx));
              st.editingCard.draft.answers = cur.length ? cur : [0];
              st.editingCard.draft.answer = st.editingCard.draft.answers[0];
            } else if (normalizeQuestionType(st.editingCard.draft.type) === 'mcq') {
              const cur = Number(st.editingCard.draft.answer) || 0;
              st.editingCard.draft.answer = cur === oi ? 0 : (cur > oi ? cur - 1 : cur);
            }
            renderStudio();
          }
        }
        return;
      case 'qe-add-rubric':
        if (st.editingCard) {
          if (!Array.isArray(st.editingCard.draft.rubric)) st.editingCard.draft.rubric = [];
          st.editingCard.draft.rubric.push({ text: '', points: 0.5 });
          renderStudio();
        }
        return;
      case 'qe-del-rubric':
        if (st.editingCard && Array.isArray(st.editingCard.draft.rubric)) {
          const ri = Number(btn.dataset.rubricIdx);
          if (Number.isInteger(ri) && ri >= 0 && ri < st.editingCard.draft.rubric.length) {
            st.editingCard.draft.rubric.splice(ri, 1);
            renderStudio();
          }
        }
        return;
      case 'qe-save':
        saveInlineQuestionEditor();
        return;
      case 'qe-cancel':
        st.editingCard = null;
        renderStudio();
        return;
      case 'reset-q-override': {
        const code = btn.dataset.code || '';
        const qid = btn.dataset.qid || '';
        if (code && qid && st.variantOverrides?.[code]?.[qid]) {
          delete st.variantOverrides[code][qid];
          if (!Object.keys(st.variantOverrides[code]).length) delete st.variantOverrides[code];
          if (st.editingCard?.code === code && st.editingCard?.qid === qid) st.editingCard = null;
          rebuildDisplayResult();
          renderStudio();
          studioCtx?.toast?.(`Đã khôi phục câu hỏi trên Mã ${code} về đúng đề gốc.`);
        }
        return;
      }
      case 'clear-all-overrides':
        st.variantOverrides = {};
        st.editingCard = null;
        rebuildDisplayResult();
        renderStudio();
        studioCtx?.toast?.('Đã xóa toàn bộ chỉnh sửa riêng theo mã.');
        return;
      case 'set-preview-role':
        st.previewTeacher = btn.dataset.teacher === 'true';
        renderStudio();
        return;
      case 'set-key-mode':
        st.answerKeyMode = btn.dataset.mode === 'single' ? 'single' : 'all';
        renderStudio();
        return;
      case 'pick-key-code':
        st.answerKeyCode = btn.dataset.code || '';
        renderStudio();
        return;
      case 'toggle-lock-pos': {
        const qid = btn.dataset.qid || '';
        if (st.lockedQuestionIds.has(qid)) st.lockedQuestionIds.delete(qid);
        else st.lockedQuestionIds.add(qid);
        st.lockDetailsOpen = true;
        syncLiveVariants({ freshSeed: false });
        renderStudio();
        return;
      }
      case 'toggle-lock-opt': {
        const qid = btn.dataset.qid || '';
        if (st.lockedOptionIds.has(qid)) st.lockedOptionIds.delete(qid);
        else st.lockedOptionIds.add(qid);
        st.lockDetailsOpen = true;
        syncLiveVariants({ freshSeed: false });
        renderStudio();
        return;
      }
      case 'unlock-all':
        st.lockedQuestionIds.clear();
        st.lockedOptionIds.clear();
        st.lockDetailsOpen = true;
        syncLiveVariants({ freshSeed: false });
        renderStudio();
        return;
      case 'save-locks-to-exam': {
        if (!studioCtx?.change) return;
        const posSet = new Set(st.lockedQuestionIds);
        const optSet = new Set(st.lockedOptionIds);
        studioCtx.change('Lưu cấu hình cố định câu & phương án', targetExam => {
          for (const q of targetExam.questions || []) {
            const qid = String(q.id || '');
            if (posSet.has(qid)) q.lockPosition = true;
            else delete q.lockPosition;
            if (optSet.has(qid)) q.lockOptions = true;
            else delete q.lockOptions;
          }
        }, { renderPage: false });
        studioCtx?.toast?.('Đã lưu trạng thái cố định câu và phương án vào đề gốc.');
        return;
      }
      case 'export-single':
        void handleExportSingle(btn.dataset.format || 'docx');
        return;
      case 'print-single':
        handleSinglePrint();
        return;
      case 'export-zip':
        void handleExportZipPack();
        return;
      case 'copy-answer-key': {
        if (!st.result) return;
        const tsv = answerKeyMatrixToTSV(st.result.answerKeyMatrix);
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(tsv)
            .then(() => studioCtx?.toast?.('Đã sao chép bảng đáp án — dán trực tiếp vào Excel hoặc Google Sheets.'))
            .catch(() => studioCtx?.toast?.('Không thể truy cập bộ nhớ tạm; hãy dùng nút Tải CSV.'));
        } else {
          studioCtx?.toast?.('Trình duyệt không hỗ trợ sao chép nhanh; hãy dùng nút Tải CSV.');
        }
        return;
      }
      case 'export-key-csv': {
        if (!st.result) return;
        const csv = answerKeyMatrixToCSV(st.result.answerKeyMatrix);
        triggerDownloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'Bang_dap_an_tong_hop.csv');
        studioCtx?.toast?.('Đã tải Bảng đáp án (.csv).');
        return;
      }
      case 'export-key-docx':
        void handleExportAnswerKeyDocx();
        return;
      case 'print-answer-key': {
        if (!st.result) return;
        const htmlDoc = buildAnswerKeyPrintHTML(st.result.originalExam, st.result.variants, {
          mode: st.answerKeyMode,
          selectedCode: st.answerKeyCode,
        });
        printHtmlDocument(htmlDoc);
        return;
      }
      default:
        return;
    }
  });

  dialog.addEventListener('toggle', ev => {
    if (ev.target?.id === 'vs-lock-details' && st) {
      st.lockDetailsOpen = ev.target.open;
    }
  }, true);

  dialog.addEventListener('input', ev => {
    if (!st) return;
    const t = ev.target;
    if (st.editingCard) {
      if (t.matches?.('[data-vs-qe-field="stem"]')) {
        st.editingCard.draft.stem = t.value;
        const previewEl = dialog.querySelector('#vs-qe-live-preview');
        if (previewEl) previewEl.innerHTML = renderMarkdownKatexHTML(t.value) || '<span class="vs-qe-hint">(Trống)</span>';
        const resetBtn = dialog.querySelector('[data-vs-action="qe-reset-numbers"]');
        if (resetBtn) {
          resetBtn.disabled = t.value === String(st.editingCard.baseMarkdown ?? st.editingCard.baseStem ?? '');
        }
        return;
      }
      if (t.matches?.('[data-vs-qe-field="aiInstruction"]')) {
        st.editingCard.aiInstruction = t.value;
        return;
      }
      if (t.matches?.('[data-vs-qe-field="explanation"]')) {
        st.editingCard.draft.explanation = t.value;
        return;
      }
      if (t.matches?.('[data-vs-qe-field="answerText"]')) {
        st.editingCard.draft.answerText = t.value;
        st.editingCard.draft.answer = t.value;
        return;
      }
      if (t.matches?.('[data-vs-qe-field="points"]')) {
        st.editingCard.draft.points = t.value === '' ? null : Number(t.value);
        return;
      }
      if (t.matches?.('input[data-vs-qe-opt]')) {
        const oi = Number(t.dataset.vsQeOpt);
        if (!Array.isArray(st.editingCard.draft.options)) st.editingCard.draft.options = [];
        st.editingCard.draft.options[oi] = t.value;
        return;
      }
      if (t.matches?.('input[data-vs-qe-rubric-text]')) {
        const ri = Number(t.dataset.vsQeRubricText);
        if (Array.isArray(st.editingCard.draft.rubric) && st.editingCard.draft.rubric[ri]) {
          st.editingCard.draft.rubric[ri].text = t.value;
        }
        return;
      }
      if (t.matches?.('input[data-vs-qe-rubric-pts]')) {
        const ri = Number(t.dataset.vsQeRubricPts);
        if (Array.isArray(st.editingCard.draft.rubric) && st.editingCard.draft.rubric[ri]) {
          st.editingCard.draft.rubric[ri].points = Number(t.value) || 0;
        }
        return;
      }
    }
    if (t.matches?.('input[data-vs-code-idx]')) {
      const idx = Number(t.dataset.vsCodeIdx);
      if (Number.isInteger(idx) && idx >= 0 && idx < st.codes.length) {
        const oldCode = String(st.codes[idx] || '').trim();
        const nextCode = String(t.value || '').trim();
        if (oldCode && nextCode && oldCode !== nextCode && st.variantOverrides?.[oldCode] && !st.variantOverrides[nextCode]) {
          st.variantOverrides[nextCode] = st.variantOverrides[oldCode];
          delete st.variantOverrides[oldCode];
        }
        st.codes[idx] = t.value;
        updateLiveAfterCodeInput();
      }
      return;
    }
    if (t.id === 'vs-lock-search') {
      st.lockSearch = t.value;
      const list = dialog.querySelector('#vs-lock-list');
      if (list) list.innerHTML = renderQuestionLockItemsHTML(getSourceExam());
      return;
    }
    if (t.id === 'vs-code-prefix') {
      const pos = t.selectionStart ?? t.value.length;
      st.codePrefix = t.value;
      applyCountAndStyle(st.count, 'custom');
      renderStudio();
      const nextInp = dialog.querySelector('#vs-code-prefix');
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch { }
      }
    }
  });

  dialog.addEventListener('change', ev => {
    if (!st) return;
    const t = ev.target;
    if (st.editingCard) {
      if (t.matches?.('[data-vs-qe-field="category"]')) {
        st.editingCard.draft = convertQuestionToCategory(st.editingCard.draft, t.value);
        st.editingCard.aiError = '';
        st.editingCard.aiNotice = '';
        renderStudio();
        return;
      }
      if (t.matches?.('[data-vs-qe-field="level"]')) {
        st.editingCard.draft.level = Number(t.value) || 0;
        renderStudio();
        return;
      }
      if (t.matches?.('input[data-vs-qe-correct]')) {
        const cat = resolveQuestionCategory(st.editingCard.draft);
        const oi = Number(t.dataset.vsQeCorrect);
        if (cat === 'multi') {
          const checked = [...dialog.querySelectorAll('input[data-vs-qe-correct]:checked')].map(el => Number(el.dataset.vsQeCorrect));
          st.editingCard.draft.answers = checked.length ? checked : [oi];
          st.editingCard.draft.answer = st.editingCard.draft.answers[0];
          st.editingCard.draft.answerKnown = true;
        } else {
          st.editingCard.draft.answer = oi;
          st.editingCard.draft.answerKnown = true;
        }
        return;
      }
      if (t.matches?.('select[data-vs-qe-tf]')) {
        const oi = Number(t.dataset.vsQeTf);
        if (!Array.isArray(st.editingCard.draft.truthValues)) {
          st.editingCard.draft.truthValues = (st.editingCard.draft.options || []).map(() => true);
        }
        st.editingCard.draft.truthValues[oi] = t.value === 'true';
        st.editingCard.draft.answer = st.editingCard.draft.truthValues.map(v => (v ? 'Đ' : 'S')).join('');
        st.editingCard.draft.answerKnown = true;
        return;
      }
      if (t.name === 'vs-qe-scope') {
        st.editingCard.scope = t.value === 'original' ? 'original' : 'variant';
        return;
      }
    }
    if (t.id === 'vs-part-numbering') {
      st.partNumbering = t.value === 'per_part' ? 'per_part' : 'continuous';
      rebuildDisplayResult();
      renderStudio();
      return;
    }
    if (t.id === 'vs-count-input') {
      applyCountAndStyle(Number(t.value), st.codeStyle);
      renderStudio();
      return;
    }
    if (t.id === 'vs-code-style') {
      applyCountAndStyle(st.count, t.value);
      renderStudio();
      return;
    }
    if (t.id === 'vs-code-start') {
      st.codeStart = Math.max(0, Math.floor(Number(t.value) || 0));
      applyCountAndStyle(st.count, 'custom');
      renderStudio();
      return;
    }
    if (t.id === 'vs-code-pad') {
      st.codePad = Math.max(0, Math.min(6, Math.floor(Number(t.value) || 0)));
      applyCountAndStyle(st.count, 'custom');
      renderStudio();
      return;
    }
    if (t.id === 'vs-shuffle-questions') {
      st.shuffleQuestions = Boolean(t.checked);
      syncLiveVariants({ freshSeed: false });
      renderStudio();
      return;
    }
    if (t.name === 'vs-group-mode') {
      st.groupMode = t.value === 'by-level' ? 'by-level' : 'by-part';
      syncLiveVariants({ freshSeed: false });
      renderStudio();
      return;
    }
    if (t.id === 'vs-shuffle-options') {
      st.shuffleOptions = Boolean(t.checked);
      syncLiveVariants({ freshSeed: false });
      renderStudio();
      return;
    }
    if (t.id === 'vs-shuffle-tf-statements') {
      st.shuffleTrueFalseStatements = Boolean(t.checked);
      syncLiveVariants({ freshSeed: false });
      renderStudio();
      return;
    }
    if (t.id === 'vs-auto-lock-options') {
      st.autoLockPositionalOptions = Boolean(t.checked);
      syncLiveVariants({ freshSeed: false });
      renderStudio();
      return;
    }
    if (t.id === 'vs-show-orig-refs') {
      st.showOriginalRefs = Boolean(t.checked);
      renderStudio();
      return;
    }
    if (t.id === 'vs-export-format') {
      st.exportFormat = ['docx', 'pdf', 'html'].includes(t.value) ? t.value : 'docx';
      return;
    }
    if (t.id === 'vs-include-teacher-zip') {
      st.includeTeacherInZip = Boolean(t.checked);
    }
  });
}

function ensureStudioDialog() {
  let existing = document.getElementById(DIALOG_ID);
  if (existing) {
    studioDialog = existing;
    return existing;
  }
  const dialog = document.createElement('dialog');
  dialog.id = DIALOG_ID;
  dialog.className = 'variant-studio-dialog';
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'vs-dialog-title');
  document.body.append(dialog);
  bindDialogEvents(dialog);
  studioDialog = dialog;
  return dialog;
}

/**
 * Open the 2-column "Chia mã đề (Trộn đề thi)" studio for the current exam.
 * Always resets to clean defaults on fresh open; preserves session only when resuming from Xuất nâng cao.
 * @param {any} ctx Workspace context (mvpContext)
 * @param {{ resume?: boolean }} [opts]
 */
export function openVariantStudio(ctx, opts = {}) {
  studioCtx = ctx;
  const resume = opts?.resume === true;
  if (!resume) {
    returnFromClassicExport = false;
  }
  if (ctx?.flushEditor && !ctx.flushEditor()) {
    ctx.toast?.('Gõ xong nội dung đang nhập rồi mở lại Chia mã đề.');
    return;
  }
  const mainDialog = document.getElementById('dialog');
  if (mainDialog?.open) mainDialog.close();

  const exam = getSourceExam();
  if (!exam) {
    ctx?.toast?.('Chưa chọn đề thi để chia mã đề.');
    return;
  }

  if (!resume) {
    returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    st = createInitialState(exam);
  } else if (!st || st.examId !== exam.id) {
    st = createInitialState(exam);
  }
  st.lastDownload = null;
  st.busyAction = '';

  const dialog = ensureStudioDialog();
  renderStudio();
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('#vs-generate-btn, [data-vs-action="close"]')?.focus?.({ preventScroll: true });
}
