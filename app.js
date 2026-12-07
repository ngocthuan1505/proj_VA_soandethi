import { prepareClonedSharedExam } from './sharing.js';
import { openPdfSource } from './source-pdf-preview.js';
import { textbookCatalogHTML, mountTextbookCatalog, textbookAssetUrl } from './textbook-catalog.js';
import { sourceImportHTML, mountSourceImport } from './source-import.js';
import './select-menu.js';
import { detailedSolutionSteps, hasSavedAnswer, needsAnswerOrSolution } from './solution-steps.js';
import { statementIndexLabel } from './statement-index.js';
import { flushEditor, hasPendingEditorChanges, reconcileEditorRich, openRichEditorField, placeEditorCursorAtPoint } from './editor.js';
import { protectAiSettingsDialog, isAiSettingsDialog, allowAiSettingsClose } from './ai-settings-guard.js';
import { teachingPage, teachingHeader, mountTeachingPage, handleTeachingAction, generationRows, resetTeachingActiveMatrix } from './assets/teaching-matrix.js';
import { richTextHTML, validateMath } from './math-content.js';
import { mountStudio, refreshStudio, handleStudioAction, handleStudioSubmit } from './studio.js';
import { openMatrixChat as openMatrixSynthesis, mountMatrixChat, reverseMatrixWarningBannerHTML, rowFlagForReverseReport, getReverseMatrixReport, clearReverseMatrixReport, requestReverseMatrix, buildExamMatrixFromPreset, buildTeachingMatrixModelFromPreset, computeMatrixYccdAlignment, renderGdptPresetsSectionHTML, renderWorkbenchAlignmentPanelHTML, ensureMatrixWorkbenchStyles, buildMatrixActionDraft, applyApprovedMatrixAction, renderMatrixActionApprovalModalHTML } from './matrix-chat.js';
import { mountAccountControl, bootstrapWorkbench, scheduleAutoReconcile, friendlyClientMessage, accountSaveLabel, initWorkbench, mountWorkbench, refreshWorkbench, paintAccount, handleWorkbenchAction, handleWorkbenchSubmit } from './workbench.js';
import { ensureBlocks, questionScope } from './blocks.js';
import { referenceSide, referenceChat, questionQuickActionsHTML, rubricHTML, refreshReferenceScope, closeFloating, duplicateQuestionInExam, moveQuestionInExam, toggleQuestionApprovalInExam, setQuestionMcqAnswer, buildAudioAttachmentMeta, hasValidAudioMagicBytes, audioAttachmentCardHTML, emptyCanvasHTML, renderMarkdownKatexHTML, dualSolutionGridHTML } from './reference.js';
import { mountMVP, initMVP, handleMVPAction, handleMVPSubmit, WORKFLOW_STATUS_LABELS, normalizeWorkflowStatus, formatFriendlyFileSize, getSelectedExportVariant } from './mvp.js';
import { mountVipTools, handleVipAction } from './vip-tools.js';
import { mountDesign, setActiveWorkspaceNav } from './design.js';
import { renderHomeViewHTML, renderTeachingToolsHTML, mountHomeView, mountTeachingToolsView, refreshProactiveUI, handleHomeAction, handleHomeSubmit } from './home.js';
import { mountVoiceButton } from './voice-input.js';
import { citationContextHTML } from './citation-context.js';
import { questionCitationHTML, mountCitationPopovers, handleCitationAction } from './citation-popover.js';
import { initCommandPalette, openCommandPalette } from './assets/command-palette.js';
import { mountResponsiveShell, toggleTheme, getTheme } from './assets/responsive-shell.js';
import { linkedDataLabels, approveQuestion, isApproved, isConfirmedPreference, filterPrefsForExam, rebalanceMatrixRowsToTen, LEVELS, clone, uid, esc, sample, blank, commit, commitTyping, undo, redo, touch, derive, check, planDataUpdate, matrix, exportHTML, snapshot, usesTable, dataChartSVG, QUESTION_TYPES, validateMatrixRows, MAX_MATRIX_QUESTIONS, normalizeQuestionTypeTransition, extractApiErrorMessage, translateKatexError, formatTeacherError, extractIndependentAnswerUpdate, isQuestionReadyForBatchApproval } from './core.js';
import { mountNotebookPanel, unmountNotebookPanel } from './notebook-panel.js';
import * as db from './storage.js';
const paths = { home: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M13.73 21a2 2 0 0 1-3.46 0', search: 'M21 21l-5-5 M10 3a7 7 0 1 0 0 14a7 7 0 0 0 0-14', print: 'M6 9V3h12v6 M6 18H3V9h18v9h-3 M6 14h12v8H6z M17 12h1', image: 'M4 5h16v15H4z M4 16l5-5 5 5 3-3 3 3 M8 8h1', paperclip: 'M9 13l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8 M7 15l8-8', chemistry: 'M9 3h6 M10 3v7L5 19q-1 2 2 2h10q3 0 2-2l-5-9V3 M8 15h8', globe: 'M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0 M3 12h18 M12 3c-5 5-5 13 0 18c5-5 5-13 0-18', book: 'M4 4h6c2 0 2 2 2 2s0-2 2-2h6v15h-6c-2 0-2 1-2 1s0-1-2-1H4z M12 6v14', plus: 'M12 5v14 M5 12h14', folder: 'M3 6h7l2 3h9v11H3z', save: 'M4 3h13l3 3v15H4z M8 3v6h8V3 M8 21v-7h8v7', download: 'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4', undo: 'M8 4L3 9l5 5 M3 9h10a7 7 0 0 1 0 14', redo: 'M16 4l5 5-5 5 M21 9h-10a7 7 0 0 0 0 14', spark: 'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3z', check: 'M4 12l5 5L20 6', alert: 'M12 3l10 18H2z M12 9v5 M12 17v1', link: 'M9 15l6-6 M8 17H6a4 4 0 0 1 0-8h4 M14 7h4a4 4 0 0 1 0 8h-4', file: 'M5 2h9l5 5v15H5z M14 2v6h5 M8 12h8 M8 16h8', grid: 'M3 3h18v18H3z M9 3v18 M15 3v18 M3 9h18 M3 15h18', clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18 M12 7v5l4 2', settings: 'M4 7h16 M4 17h16 M8 4v6 M16 14v6', close: 'M6 6l12 12 M18 6L6 18', arrow: 'M5 12h14 M14 7l5 5-5 5', send: 'M12 20V4 M5 11l7-7 7 7', trash: 'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7', chat: 'M3 3h18v14H8l-5 4z', list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h1 M3 12h1 M3 18h1', memory: 'M12 3a7 7 0 0 0-5 12v4h10v-4A7 7 0 0 0 12 3 M9 22h6 M10 10l2 2 3-3', eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12 M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6', edit: 'M4 16L16 4l4 4L8 20H4z M13 7l4 4' };
const icon = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[n] || paths.file}"/></svg>`;
const $ = s => document.querySelector(s);
let inlineTimer;
let state, tab = 'outline', selected = null, selection = null, teacher = false, assistantOpen = false, sidebarOpen = false, outlineCollapsed = false, saveChain = Promise.resolve(), pending = null, toastTimer, activeRailNav = 'design-workspace', viewMode = 'workspace', lastDigestFetchAt = 0, alignmentCollapsed = true, alignmentForcedOpen = false, pendingMatrixDraft = null, pendingMatrixAiConsent = null, activeMatrixTelemetry = null;
const validationError = message => Object.assign(Error(message), { isValidation: true });
const solutionModeById = new Map(), editingExplanationIds = new Set(), editingStepsIds = new Set();
function normalizeLoadedState(next) {
  if (!next || typeof next !== 'object') return next;
  if (!Array.isArray(next.prefs)) next.prefs = [];
  if (!Array.isArray(next.exams)) next.exams = [];
  for (const ex of next.exams) {
    if (!ex || typeof ex !== 'object') continue;
    for (const field of ['appliedPrefs', 'undo', 'redo', 'history', 'data', 'chat', 'docs', 'matrix', 'questions']) {
      if (!Array.isArray(ex[field])) ex[field] = [];
    }
    if (!ex.quote || typeof ex.quote !== 'object') {
      ex.quote = { text: typeof ex.quote === 'string' ? ex.quote : '', chosen: null, versions: [] };
    }
    if (!Array.isArray(ex.quote.versions)) ex.quote.versions = [];
    for (const question of ex.questions) question.v ??= 1;
  }
  return next;
}
let activeSourceBlobUrl = null, activeSourceViewer = null;
function revokeActiveSourceBlob() {
  if (activeSourceBlobUrl) { try { URL.revokeObjectURL(activeSourceBlobUrl); } catch { } activeSourceBlobUrl = null; }
}
function dataUriToBlobUrl(dataUri) {
  if (!dataUri || typeof dataUri !== 'string' || !dataUri.startsWith('data:')) return dataUri || '';
  try {
    const comma = dataUri.indexOf(',');
    if (comma < 0) return dataUri;
    const meta = dataUri.slice(5, comma);
    const mime = (meta.split(';')[0] || 'application/octet-stream').trim();
    const isBase64 = /;base64/i.test(meta);
    const raw = dataUri.slice(comma + 1);
    let bytes;
    if (isBase64) {
      const bin = atob(raw.replace(/\s+/g, ''));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++)bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(raw));
    }
    revokeActiveSourceBlob();
    activeSourceBlobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
    return activeSourceBlobUrl;
  } catch { return dataUri; }
}
function deriveSolutionSteps(q) {
  const explicit = Array.isArray(q?.solutionSteps) ? q.solutionSteps.map(s => String(s || '').trim()).filter(Boolean) : [];
  if (explicit.length) return { steps: explicit, explicit: true };
  const raw = String(q?.explanation || '').trim();
  if (!raw) return { steps: [], explicit: false };
  const lines = raw.split(/\r?\n+/).map(s => s.replace(/^(?:bước\s*\d+\s*[:.)-]\s*|\d+\s*[.)]\s*|[-•*]\s*)/i, '').trim()).filter(Boolean);
  if (lines.length >= 2) return { steps: lines, explicit: false };
  const byStepWord = raw.split(/(?=\bBước\s*\d+\s*[:.)-])/i).map(s => s.replace(/^Bước\s*\d+\s*[:.)-]\s*/i, '').trim()).filter(Boolean);
  if (byStepWord.length >= 2) return { steps: byStepWord, explicit: false };
  const sentences = raw.split(/(?<=[.!?])\s+(?=[A-ZĐÀ-Ỹ0-9$\\(])/).map(s => s.trim()).filter(Boolean);
  if (sentences.length >= 2) return { steps: sentences, explicit: false };
  return { steps: [raw], explicit: false };
}
function highlightSourceTextHTML(text, quote) {
  const body = String(text || '');
  const needle = String(quote || '').trim();
  if (!needle || !body) return esc(body);
  const lowerBody = body.toLocaleLowerCase('vi-VN');
  const lowerNeedle = needle.toLocaleLowerCase('vi-VN');
  let idx = lowerBody.indexOf(lowerNeedle);
  let matchLen = needle.length;
  if (idx < 0 && needle.length > 24) {
    const prefix = lowerNeedle.slice(0, Math.min(48, needle.length)).trim();
    idx = lowerBody.indexOf(prefix);
    matchLen = prefix.length;
  }
  if (idx < 0) return esc(body);
  return `${esc(body.slice(0, idx))}<mark class="citation-jump-mark" id="citation-jump-target">${esc(body.slice(idx, idx + matchLen))}</mark>${esc(body.slice(idx + matchLen))}`;
}
function detectInitialViewMode() {
  if (location.hash === '#teaching-tools') return 'teaching-tools';
  if (location.hash === '#workspace') return 'workspace';
  const p = location.pathname.replace(/\/+$/, ''), q = new URLSearchParams(location.search);
  return p === '/home' || q.get('view') === 'home' || location.hash === '#home' ? 'home' : 'workspace';
}
function syncHomeUrl(mode) {
  const url = new URL(location.href);
  if (url.pathname.replace(/\/+$/, '') === '/home') url.pathname = '/';
  if (url.searchParams.get('view') === 'home') url.searchParams.delete('view');
  url.hash = mode === 'workspace' ? 'workspace' : mode;
  const navigation = { mode, examId: state?.current };
  const previous = history.state?.examakerNavigation;
  if (url.href !== location.href || previous?.examId !== navigation.examId || previous?.mode !== mode) {
    history.pushState({ examakerNavigation: navigation }, '', url);
  }
}
function restoreNavigation() {
  if (!state) return;
  flushEditor();
  const prevCurrent = state.current;
  const navigation = history.state?.examakerNavigation;
  if (navigation?.examId && state.exams.some(e => e.id === navigation.examId)) state.current = navigation.examId;
  const currentChanged = state.current !== prevCurrent;
  viewMode = detectInitialViewMode();
  activeRailNav = viewMode === 'home' ? 'design-home' : viewMode === 'teaching-tools' ? 'design-teaching-tools' : 'design-workspace';
  selected = null; selection = null;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (currentChanged || !db.hasRemoteState?.() || db.hasPendingWrites?.()) persist().catch(() => { });
  render();
}
function ensureWorkspaceVoiceButton() {
  const form = $('#chat-form'), bottom = form?.querySelector('.compose-bottom'), input = $('#chat-input');
  if (!bottom || !input) return;
  const submitBtn = bottom.querySelector('button[type="submit"]');
  mountVoiceButton(bottom, { targetInput: input, insertBefore: submitBtn, lang: 'vi-VN', onNotify: toast });
}
const app = $('#app'), dialog = $('#dialog'), dialogLayer2 = $('#dialog-layer2');
const exam = () => state.exams.find(e => e.id === state.current);
const qget = id => exam().questions.find(q => q.id === id);
const sourceWarningText = (q, e) => {
  if (Array.isArray(q?.evidence) && q.evidence.some(ev => ev?.stale)) return 'Ngữ liệu đã đổi · cần đối chiếu';
  const docId = q?.source?.docId;
  if (!docId || !e?.docs) return '';
  const doc = e.docs.find(d => d.id === docId);
  if (!doc) return 'Nguồn đã gỡ';
  const docVer = Number(doc.version || 1);
  const parsedSrcVer = Number(q.source?.version);
  const srcVer = Number.isFinite(parsedSrcVer) && parsedSrcVer >= 1 ? parsedSrcVer : 1;
  if (srcVer !== docVer) return `Nguồn đổi v${srcVer}→v${docVer}`;
  return '';
};
const statusText = (q, e = state ? exam() : null) => {
  const srcWarn = sourceWarningText(q, e);
  const hasCurrentCheck = Boolean(q?.check && q.v != null && q.check.version === q.v);
  const reviewTag = q?.needsReview && !(hasCurrentCheck && q.check.status === 'review') ? 'Cần rà soát' : '';
  return [isApproved(q) ? 'Giáo viên đã duyệt' : '', srcWarn, reviewTag, hasCurrentCheck ? ({ review: 'Cần xem lại', consistent: 'Chưa thấy bất đồng trong lần kiểm', unverified: 'Chưa giải lại nội dung' }[q.check.status] || '') : 'Chưa kiểm tra'].filter(Boolean).join(' · ');
};
const statusClass = (q, e = state ? exam() : null) => {
  const srcWarn = sourceWarningText(q, e);
  const hasCurrentCheck = Boolean(q?.check && q.v != null && q.check.version === q.v);
  if (srcWarn) return 'review is-stale-source';
  if (hasCurrentCheck && q.check.status === 'review') return 'review';
  if (q?.needsReview && !isApproved(q)) return 'review';
  return isApproved(q) ? 'approved' : hasCurrentCheck ? q.check.status : '';
};
const date = n => new Date(n).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
function activeModalDialog() { return dialogLayer2?.open ? dialogLayer2 : (dialog?.open ? dialog : null); }
function closeTopModal() { const top = activeModalDialog(); if (top) top.close(); }
function toast(text) { const topDialog = activeModalDialog(); if (topDialog) { let feedback = topDialog.querySelector('[data-dialog-feedback]'); if (!feedback) { feedback = document.createElement('p'); feedback.dataset.dialogFeedback = ''; feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite'); const foot = topDialog.querySelector('.modal-foot'); if (foot) foot.before(feedback); else topDialog.querySelector('.modal-body')?.append(feedback); } feedback.textContent = text; feedback.scrollIntoView({ block: 'nearest' }); return; } const composerFeedback = $('.composer-shell #composer-feedback'); if (composerFeedback) { composerFeedback.textContent = text; composerFeedback.scrollIntoView({ block: 'nearest' }); return; } $('#toast').textContent = text; $('#toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3500); }
let saveRequested = 0, persistRunning = false, saveWarning = false;
function saveWarningText() {
  return db.hasStateConflict() ? 'Có bản mới ở cửa sổ khác. Bản đang soạn vẫn còn trên máy này.' : 'Chưa đồng bộ · Kiểm tra mạng hoặc đăng nhập lại';
}
function showSaveWarning(active) {
  saveWarning = active;
  const node = $('[data-save-warning]');
  if (!node) return;
  node.hidden = !active;
  node.querySelector('[data-save-message]').textContent = saveWarningText();
  for (const button of node.querySelectorAll('button')) button.hidden = !db.hasStateConflict();
}
function saveStatusLabel() {
  if (persistRunning) return 'Đang lưu…';
  if (db.hasStateConflict()) return 'Có bản mới ở cửa sổ khác';
  return db.hasPendingWrites() ? 'Đã lưu tạm · chờ đồng bộ' : accountSaveLabel();
}
function saveStateKey() {
  if (persistRunning) return 'saving';
  if (db.hasStateConflict()) return 'conflict';
  return db.hasPendingWrites() ? 'pending' : 'saved';
}
function updateSaveBadges(label = saveStatusLabel(), stateKey = saveStateKey()) {
  const conflict = stateKey === 'conflict';
  document.querySelectorAll('[data-save-status]').forEach(node => {
    node.textContent = label;
    const badge = node.closest('.saved');
    if (badge) {
      badge.dataset.saveState = stateKey;
      if (badge.classList.contains('saved')) badge.title = conflict ? 'Có bản mới ở cửa sổ khác · Bấm để chọn bản tiếp tục hoặc gộp sửa đổi' : 'Đã lưu tự động · Bấm để xem lịch sử khôi phục';
    }
  });
}
window.addEventListener('online', async () => {
  if (!db.hasPendingWrites()) return;
  await db.retryPendingWrites().catch(() => { });
  if (persistRunning) return;
  updateSaveBadges();
  showSaveWarning(db.hasPendingWrites());
});
window.addEventListener('beforeunload', event => {
  if (persistRunning || db.hasPendingWrites() || hasPendingEditorChanges()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
function persist() {
  saveRequested++; updateSaveBadges('Đang lưu…', 'saving'); if (persistRunning) return saveChain; persistRunning = true; saveChain = (async () => { let failure = null; try { for (; ;) { const epoch = saveRequested; try { await db.put('state', clone(state)); failure = null; } catch (err) { failure = err; } if (epoch === saveRequested) break; } if (failure) { const conflict = db.hasStateConflict(); updateSaveBadges(conflict ? 'Có bản mới ở cửa sổ khác' : 'Đã lưu tạm · chờ đồng bộ', conflict ? 'conflict' : 'pending'); showSaveWarning(true); throw failure; } updateSaveBadges(accountSaveLabel(), 'saved'); showSaveWarning(false); } finally { persistRunning = false; } })();
  // Autosave hiển thị lỗi qua huy hiệu. Thao tác cần chờ lưu vẫn nhận promise gốc để xử lý lỗi.
  saveChain.catch(() => { });
  return saveChain;
}

let warnedApprovedRevision = null;
function change(label, fn, { renderPage = true, coalesceKey = null } = {}) { const cur = exam(), wasLocked = ['approved', 'printed'].includes(cur?.workflowStatus); const prevApprovedIds = new Set((cur?.questions || []).filter(isApproved).map(q => q.id)); if (coalesceKey) commitTyping(cur, label, fn, coalesceKey); else commit(cur, label, fn); if (!wasLocked && prevApprovedIds.size && !/^(?:Duyệt|Bỏ duyệt|Đổi trạng thái duyệt)\b/.test(String(label || ''))) { const revokedIdx = (cur?.questions || []).findIndex(q => prevApprovedIds.has(q.id) && !isApproved(q)); if (revokedIdx >= 0) toast(`Câu ${revokedIdx + 1} vừa chỉnh sửa nên đã chuyển về chờ rà soát · Ctrl+Z để hoàn tác.`); } if (wasLocked && cur.workflowStatus === exam().workflowStatus && warnedApprovedRevision !== cur.id) { warnedApprovedRevision = cur.id; toast('Đang sửa từ bản ' + WORKFLOW_STATUS_LABELS[cur.workflowStatus] + '. Đã tạo bản nháp mới · Ctrl+Z để hoàn tác.'); } persist().catch(() => { }); if (renderPage === 'none') return; if (renderPage) render(); else mountMatrixChat(mvpContext); }
const MODAL_FOCUSABLE_SELECTOR = 'a[href]:not([tabindex="-1"]),button:not([disabled]):not([tabindex="-1"]),input:not([disabled]):not([tabindex="-1"]),select:not([disabled]):not([tabindex="-1"]),textarea:not([disabled]):not([tabindex="-1"]),summary:not([tabindex="-1"]),[tabindex]:not([tabindex="-1"])';
function isHiddenByClosedDetails(el) {
  let cur = el?.parentElement;
  while (cur && cur.tagName !== 'DIALOG') {
    if (cur.tagName === 'DETAILS' && !cur.hasAttribute?.('open')) {
      if (el.tagName !== 'SUMMARY' || el.parentElement !== cur) return true;
    }
    cur = cur.parentElement;
  }
  return false;
}
function modalFocusables(dlg) {
  if (!dlg) return [];
  return [...dlg.querySelectorAll(MODAL_FOCUSABLE_SELECTOR)].filter(el => {
    if (el.disabled || el.hasAttribute?.('hidden') || el.closest?.('[hidden],[inert]') || el.getAttribute?.('tabindex') === '-1' || isHiddenByClosedDetails(el)) return false;
    if (typeof getComputedStyle === 'function' && getComputedStyle(el).visibility === 'hidden') return false;
    return el.offsetParent !== null || (typeof el.getClientRects === 'function' && el.getClientRects().length > 0);
  });
}
function firstFocusableInModal(dlg) {
  return modalFocusables(dlg)[0] || null;
}
let modalReturnFocus = null, layer2ReturnFocus = null;
function modal(title, body, subtitle = '', opts = {}) {
  const useLayer2 = (opts?.layer === 2 || (!opts?.layer && opts?.nested)) && dialogLayer2;
  const target = useLayer2 ? dialogLayer2 : dialog;
  const wasOpen = Boolean(target.open);
  const titleId = useLayer2 ? 'dialog2-title' : 'dialog-title';
  const documentMenu = document.querySelector('.floating-panel.document-menu');
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const returnFocus = documentMenu?.contains(trigger) && documentMenu.dataset.menuSource
    ? document.querySelector(`[data-action="menu"][data-menu="${CSS.escape(documentMenu.dataset.menuSource)}"]`)
    : trigger;
  documentMenu?.remove();
  if (!wasOpen && returnFocus instanceof HTMLElement) {
    if (useLayer2) layer2ReturnFocus = returnFocus;
    else modalReturnFocus = returnFocus;
  }
  if (useLayer2) {
    if (dialog?.open) dialog.inert = true;
  } else if (dialog) {
    dialog.inert = false;
  }
  target.querySelectorAll('[data-dialog-feedback]').forEach(el => el.remove());
  $('#toast')?.classList.remove('show'); clearTimeout(toastTimer);
  target.innerHTML = `<div class="modal-head"><div><h2 id="${titleId}">${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div><button type="button" class="icon ghost" data-action="${useLayer2 ? 'close-top-modal' : 'close'}" aria-label="Đóng">${icon('close')}</button></div><div class="modal-body">${body}</div>`;
  protectAiSettingsDialog(target);
  if (!target.open) target.showModal();
  if (wasOpen || !target.contains(document.activeElement)) {
    const focusTarget = target.querySelector('[autofocus]') || firstFocusableInModal(target) || target;
    if (focusTarget === target && !target.hasAttribute('tabindex')) target.tabIndex = -1;
    focusTarget?.focus?.({ preventScroll: true });
  }
}
const foot = html => `<div class="modal-foot">${html}</div>`;
const button = (action, label, cls = '', attrs = '') => `<button type="button" data-action="${action}" class="${cls}" ${attrs}>${label}</button>`;
const empty = message => `<div class="empty">${message}</div>`;
const mvpContext = { setAssistantOpen: setAssistantVisibility, flushEditor, openAlignmentPanel: () => { alignmentForcedOpen = true; alignmentCollapsed = false; if (viewMode !== 'workspace') { viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); } render(); setTimeout(() => document.getElementById('workbench-alignment-panel')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 20); }, onManualChange: q => scheduleAutoReconcile(q), act: (a, n) => handleAction(a, n || document.createElement('button')), exam, qget, getState: () => state, workspaceHeaders: () => db.workspaceHeaders(), getViewMode: () => viewMode, setViewMode: mode => { viewMode = ['home', 'teaching-tools'].includes(mode) ? mode : 'workspace'; activeRailNav = viewMode === 'home' ? 'design-home' : viewMode === 'teaching-tools' ? 'design-teaching-tools' : 'design-workspace'; syncHomeUrl(viewMode); render(); }, openExamInWorkspace: id => { if (!state.exams.some(x => x.id === id)) return; state.current = id; selected = null; selection = null; alignmentCollapsed = true; alignmentForcedOpen = false; viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); dialog.close(); persist(); render(); }, createBlankExamForHome: ({ subject, grade, title } = {}) => { const e = blank(subject || 'Toán', state.prefs, state.teacherProfile, grade); if (title) e.title = String(title); state.exams.push(e); state.current = e.id; selected = null; selection = null; teacher = false; persist(); return e; }, onAutoCreateExam: ({ prompt, examId, campaignId, subject, grade, durationMinutes, consentGiven, saveWorkspaceConsent } = {}) => { if (examId && state.exams.some(x => x.id === examId)) state.current = examId; viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); assistantOpen = true; dialog.close(); if (dialogLayer2?.open) dialogLayer2.close(); render(); setTimeout(() => { if (!prompt) return; const cur = exam(); const resolvedConsent = consentGiven !== undefined ? Boolean(consentGiven) : Boolean(cur?.aiConsent); window.dispatchEvent(new CustomEvent('mach:auto-create-exam', { detail: { prompt, examId: cur?.id || examId, campaignId: campaignId || null, subject: subject || cur?.subject || '', grade: grade || cur?.grade || '', durationMinutes: durationMinutes || cur?.minutes || null, consentGiven: resolvedConsent, saveWorkspaceConsent: saveWorkspaceConsent === true } })); }, 40); }, setTab: value => { tab = ['outline', 'templates'].includes(value) ? value : 'outline'; }, getSelected: () => selected, setSelected: id => { const changed = selected !== id; selected = id; document.querySelectorAll('.question').forEach(n => n.classList.toggle('selected', n.dataset.q === id)); if (changed) refreshWorkbench(); }, setSelection: s => { selection = s; }, isTeacher: () => teacher, getExportVariant: () => getSelectedExportVariant(exam()), change, persist, render, modal, toast, icon, refreshInline, currentScope, showSource, showQuotes, showMatrix, chooseFile, importDroppedFile: file => importFile(file), addChat };
async function hydratePaperAudioPlayers() {
  const players = [...document.querySelectorAll('audio[data-audio-file-id]')];
  for (const el of players) {
    const fid = el.dataset.audioFileId;
    if (!fid || el.dataset.loaded === '1') continue;
    try {
      const data = await db.get('file:' + fid);
      if (typeof data === 'string' && data.startsWith('data:audio/') && el.isConnected) {
        el.src = data;
        el.dataset.loaded = '1';
      }
    } catch { }
  }
}
const normMatrixKey = v => String(v || '').trim().toLocaleLowerCase('vi-VN');
function rowUnitPointsForLevel(row, level) {
  const lvl = row?.pointsByLevelQ4 || row?.pointsByLevel;
  if (Array.isArray(lvl) && lvl[level] != null) {
    const val = Number(lvl[level]);
    if (Number.isFinite(val)) return row.pointsByLevelQ4 ? val / 4 : val;
  }
  if (row?.pointsQ4 != null && Number.isFinite(Number(row.pointsQ4))) return Number(row.pointsQ4) / 4;
  if (row?.points != null && Number.isFinite(Number(row.points))) return Number(row.points);
  return null;
}
function rowMatchesQuestionShape(row, q) {
  const rTopic = normMatrixKey(row?.topic), qTopic = normMatrixKey(q?.topic);
  if (!rTopic || !qTopic) return false;
  if (rTopic !== qTopic && !rTopic.startsWith(qTopic + ' (')) return false;
  if (row.type && (q.type || 'mcq') !== row.type) return false;
  if (normMatrixKey(row.choiceGroup) !== normMatrixKey(q.choiceGroup)) return false;
  return true;
}
function computeMatrixRowActuals(rows, questions) {
  const list = Array.isArray(rows) ? rows : [], qs = Array.isArray(questions) ? questions : [];
  const counts = list.map(() => LEVELS.map(() => 0));
  const matchedQ = new Set();
  for (const q of qs) {
    const l = Number(q?.level);
    const qPt = Number(q?.points);
    const candidates = list.map((r, idx) => ({ r, idx })).filter(({ r }) => rowMatchesQuestionShape(r, q));
    if (!candidates.length) continue;
    let picked = candidates;
    if (candidates.length > 1 && Number.isFinite(qPt)) {
      const byPt = candidates.filter(({ r }) => {
        const rp = rowUnitPointsForLevel(r, Number.isInteger(l) ? l : 0);
        return rp != null && Math.abs(rp - qPt) < 0.005;
      });
      if (byPt.length) picked = byPt;
    }
    const exactTopic = picked.filter(({ r }) => normMatrixKey(r.topic) === normMatrixKey(q.topic));
    const chosen = (exactTopic.length ? exactTopic : picked)[0];
    matchedQ.add(q);
    if (Number.isInteger(l) && l >= 0 && l < LEVELS.length) counts[chosen.idx][l]++;
  }
  return { counts, unmappedCount: qs.filter(q => !matchedQ.has(q)).length };
}
function questionChoiceGroup(e, q) {
  const direct = String(q?.choiceGroup || '').trim();
  if (direct) return direct;
  if (!Array.isArray(e?.matrix) || !e.matrix.some(r => String(r?.choiceGroup || '').trim())) return '';
  const qTopic = normMatrixKey(q?.topic);
  if (!qTopic) return '';
  const qType = q?.type || 'mcq';
  const groups = [...new Set(e.matrix.filter(r => (normMatrixKey(r?.topic) === qTopic || normMatrixKey(r?.topic).startsWith(qTopic + ' (')) && (!r.type || r.type === qType)).map(r => String(r.choiceGroup || '').trim()))];
  return groups.length === 1 ? groups[0] : '';
}
function effectiveExamTotals(e) {
  const qs = Array.isArray(e?.questions) ? e.questions : [];
  let commonCount = 0, commonPts100 = 0;
  const tracks = new Map();
  for (const q of qs) {
    const grp = questionChoiceGroup(e, q);
    const pt100 = Math.round((Number(q?.points) || 0) * 100);
    if (!grp) {
      commonCount++;
      commonPts100 += pt100;
    } else {
      const key = normMatrixKey(grp);
      const cur = tracks.get(key) || { count: 0, pts100: 0 };
      cur.count++;
      cur.pts100 += pt100;
      tracks.set(key, cur);
    }
  }
  const hasTracks = tracks.size > 0;
  const maxTrackCount = hasTracks ? Math.max(...[...tracks.values()].map(v => v.count)) : 0;
  const maxTrackPts100 = hasTracks ? Math.max(...[...tracks.values()].map(v => v.pts100)) : 0;
  const effectiveCount = commonCount + maxTrackCount;
  const effectivePoints = (commonPts100 + maxTrackPts100) / 100;
  const rawPoints = (commonPts100 + [...tracks.values()].reduce((s, v) => s + v.pts100, 0)) / 100;
  return { hasTracks, effectiveCount, effectivePoints, rawCount: qs.length, rawPoints };
}
function examFooterSummaryText(e) {
  if (!e?.questions?.length) return 'Đề trống · Chọn thao tác bên trên hoặc hỏi Trợ lý AI';
  const totals = effectiveExamTotals(e), approved = e.questions.filter(isApproved).length;
  if (totals.hasTracks) {
    const pts = totals.effectivePoints.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${totals.effectiveCount} câu hiệu lực · ${pts} điểm (Phần chung + max/hướng) · ${approved} câu đã duyệt · Bản ${e.revision}`;
  }
  return `${e.questions.length} câu · ${totals.rawPoints.toLocaleString('vi-VN')} điểm · ${approved} câu đã duyệt · Bản ${e.revision}`;
}
function syncDocumentSummary(e) {
  const totals = effectiveExamTotals(e);
  const summary = $('.document-summary');
  if (summary && e?.questions?.length) {
    if (totals.hasTracks) {
      const pts = totals.effectivePoints.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      summary.textContent = `Tổng điểm hiệu lực: ${pts} (Phần chung + max/hướng · ${totals.effectiveCount}/${e.questions.length} câu)`;
    } else {
      summary.textContent = 'Tổng điểm: ' + totals.rawPoints.toLocaleString('vi-VN');
    }
  }
  const qCount = $('.studio-q-count');
  if (qCount && e?.questions?.length && totals.hasTracks) {
    const pts = totals.effectivePoints.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    qCount.textContent = `${totals.effectiveCount} câu hiệu lực · ${pts}đ`;
  }
}
function ensureFinalEditorStyles() {
  if (typeof document === 'undefined' || document.getElementById('final-editor-ux-styles')) return;
  const s = document.createElement('style');
  s.id = 'final-editor-ux-styles';
  s.textContent = `
  header.top .saved[data-action="history"]{cursor:pointer;transition:background-color .15s ease,border-color .15s ease;}
  header.top .saved[data-action="history"]:hover{border-color:var(--brand,#0f4c81);background:var(--brand-soft,#eef5fc);}
  header.top .saved[data-action="history"]:focus-visible{border-color:var(--brand,#0f4c81);background:var(--brand-soft,#eef5fc);outline:2px solid var(--accent,#2563eb);outline-offset:2px;}
  .teacher-mode-bar{width:100%;max-width:210mm;margin:0 auto 10px;padding:8px 12px;border-radius:10px;border:1px solid var(--border,var(--line,#dbe6f2));background:var(--bg-elevated,#fafcff);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;box-sizing:border-box;font-size:13px;color:var(--ink,#1f2937);}
  .teacher-mode-bar-info{display:flex;align-items:center;flex-wrap:wrap;gap:6px;}
  .shortcuts-grid{display:grid;grid-template-columns:1fr;gap:8px;margin-top:8px;}
  .shortcut-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 10px;border:1px solid var(--border,var(--line,#dbe6f2));border-radius:8px;background:var(--bg-elevated,#fafcff);}
  .shortcut-keys{display:inline-flex;align-items:center;gap:4px;flex-shrink:0;}
  .shortcut-keys kbd{padding:2px 7px;border-radius:6px;border:1px solid var(--border,var(--line,#dbe6f2));background:var(--bg-surface,#fff);font-family:inherit;font-size:12px;font-weight:600;color:var(--ink-strong,#0f1e2e);}
  .cognitive-rubric-card{display:flex;flex-direction:column;gap:10px;}
  .cognitive-rubric-meta{display:flex;flex-wrap:wrap;gap:8px;}
  .cognitive-ops-list{margin:4px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px;}
 `;
  document.head.appendChild(s);
}
function teacherModeBarHTML(e) {
  if (!teacher || !e || !Array.isArray(e.questions) || !e.questions.length) return '';
  const readyQs = e.questions.filter(q => isQuestionReadyForBatchApproval(e, q));
  const approvedCount = e.questions.filter(isApproved).length;
  const unapprovedCount = e.questions.length - approvedCount;
  const count = readyQs.length;
  const tip = count
    ? `Có ${count} câu đạt chuẩn (không có cảnh báo hay lệch đối chiếu) sẵn sàng duyệt nhanh.`
    : approvedCount === e.questions.length
      ? 'Tất cả câu hỏi trong đề đã được giáo viên duyệt.'
      : 'Chưa có câu mới đủ điều kiện duyệt nhanh (cần đủ đáp án, nguồn và không có cảnh báo).';
  return `<div class="teacher-mode-bar" data-teacher-mode-bar contenteditable="false"><span class="teacher-mode-bar-info"><b>Chế độ Đáp án &amp; Rà soát:</b> ${approvedCount}/${e.questions.length} câu đã duyệt${count ? ` · <span>${count} câu sẵn sàng</span>` : ''}</span><div class="teacher-mode-bar-actions">${unapprovedCount > 0 ? button('jump-first-review', 'Mở câu cần rà đầu tiên', 'tiny-btn', 'title="Cuộn và đặt con trỏ vào câu có cảnh báo hoặc chưa duyệt đầu tiên"') : ''}${button('approve-ready-questions', `✓ Duyệt nhanh các câu đạt chuẩn${count ? ` (${count})` : ''}`, `tiny-btn${count ? ' primary' : ''}`, `title="${esc(tip)}"${count ? '' : ' disabled'}`)}</div></div>`;
}
function enrichGenerationMatrixFromModel(model) {
  const srcRows = Array.isArray(model?.rows) ? model.rows : [];
  const baseRows = Array.isArray(model?.generationMatrix) && model.generationMatrix.length ? model.generationMatrix : srcRows;
  return baseRows.filter(r => (r.targets || []).some(x => Number(x) > 0)).map((r, idx) => {
    const match = srcRows.find(sr => sr.topic === r.topic && (sr.type || 'mcq') === (r.type || 'mcq') && String(sr.choiceGroup || '') === String(r.choiceGroup || '')) || srcRows[idx];
    const row = {
      ...clone(r),
      ...(match?.chapter ? { chapter: match.chapter } : {}),
      ...(Array.isArray(match?.requirements) ? { requirements: clone(match.requirements) } : {}),
      ...(match?.scoringMode ? { scoringMode: match.scoringMode } : {}),
    };
    if (row.points != null) delete row.pointsQ4;
    if (row.pointsByLevel != null) delete row.pointsByLevelQ4;
    return row;
  });
}
async function generateExamFromTeachingModel(model, { startAuto = true } = {}) {
  const target = blank(model.subject, state.prefs, state.teacherProfile);
  Object.assign(target, {
    title: model.title + ' · Đề',
    grade: model.grade,
    minutes: model.minutes,
    school: model.school,
    department: model.department,
    matrix: enrichGenerationMatrixFromModel(model),
    matrixConfirmed: true,
    teachingMatrixId: model.id,
    teachingMatrixSnapshot: clone(model),
    ...(model.matrixMeta ? { matrixMeta: clone(model.matrixMeta) } : {}),
  });
  target.generationRequest = 'Soạn đề theo ma trận ' + model.title + ', đúng số câu, dạng câu, mức độ và điểm; kèm đáp án, hướng dẫn chấm.\n' + [...new Set(model.rows.flatMap(r => (r.requirements || []).map((text, i) => text ? r.topic + ' · ' + LEVELS[i] + ': ' + text : '')).filter(Boolean))].join('\n');
  target.chat.push({ role: 'user', text: 'Soạn đề theo ma trận “' + model.title + '”, kèm đáp án và hướng dẫn chấm.', at: Date.now() });
  state.exams.push(target); state.current = target.id; selected = null; selection = null;
  viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
  assistantOpen = true; alignmentForcedOpen = true; alignmentCollapsed = false;
  await persist(); render();
  if (startAuto) await openMatrixSynthesis(mvpContext, { compact: true, autoStart: true, request: target.generationRequest });
}
function render() {
  ensureFinalEditorStyles(); const e = ensureBlocks(exam()); if (!['outline', 'templates'].includes(tab)) tab = 'outline'; if (!e.questions.some(q => q.id === selected)) { selected = e.questions[0]?.id || null; selection = null; }
  document.body.classList.toggle('view-teacher', teacher); document.body.classList.toggle('view-student', !teacher);
  const saveLabel = saveStatusLabel();
  const wf = normalizeWorkflowStatus(e.workflowStatus);
  const menus = [['file', 'Tệp'], ['edit', 'Chỉnh sửa'], ['view', 'Xem'], ['insert', 'Chèn'], ['tools', 'Công cụ']].map(([id, name]) => button('menu', name, 'menu-button', `data-menu="${id}"`)).join('');
  const analyticsMenuHTML = viewMode === 'workspace'
    ? `<section><small>Kiểm định &amp; phân tích</small><button type="button" data-action="exam-analytics">${icon("spark")}<span><b>Phân tích</b><span>Phân tích chất lượng đề, phân bố đáp án và câu trùng.</span></span></button></section>`
    : '';
  const isTeachingNavActive = activeRailNav === 'design-teaching-tools' || activeRailNav === 'exam-analytics';
  const railItems = [
    ['design-home', 'home', 'Trang chủ', 'Trang chủ'],
    ['design-workspace', 'edit', 'Soạn đề', 'Bàn soạn đề'],
    ['library', 'folder', 'Kho đề', 'Mở kho đề'],
    ['question-bank', 'book', 'Ngân hàng', 'Ngân hàng câu hỏi'],
    ['design-teaching-tools', 'grid', 'Mở rộng', 'Mở rộng và công cụ giảng dạy'],
  ].map(([act, ic, lbl, aria]) => act === 'design-teaching-tools' ? `<details class="teaching-nav${isTeachingNavActive ? ' rail-active' : ''}"><summary class="${isTeachingNavActive ? 'rail-active' : ''}" aria-label="${esc(aria)}" title="${esc(aria)}">${icon("grid")}<span>Mở rộng</span><svg class="teaching-nav-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div class="teaching-nav-menu${analyticsMenuHTML ? '' : ' is-single-section'}"><section><small>Ra đề</small><button type="button" data-action="design-teaching-tools">${icon("grid")}<span><b>Ma trận &amp; đặc tả</b><span>Lập ma trận, bản đặc tả, xuất Word và soạn đề theo ma trận.</span></span></button></section>${analyticsMenuHTML}</div></details>` : `<button type="button" data-action="${act}" class="${activeRailNav === act ? 'rail-active' : ''}" aria-label="${esc(aria)}" title="${esc(aria)}">${icon(ic)}<span class="rail-label">${esc(lbl)}</span></button>`).join('')
    + `<button type="button" data-action="design-command" data-command-palette-trigger class="rail-icon-only" aria-label="Tìm nhanh công cụ (Ctrl+K)" title="Tìm nhanh công cụ (Ctrl+K)">${icon('search')}</button>`;
  const summaryText = examFooterSummaryText(e);
  const isDark = getTheme() === 'dark';
  const headerHTML = `<header class="top${viewMode !== 'workspace' ? ' home-top' : ''}" data-unified-header="1">
  <div class="mvp-document">
   <a class="mach-logo" href="#home" data-action="design-home" aria-label="Soạn đề thi · Bàn soạn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13c0-4.2 3.8-7 8.8-7 3.6 0 6.2 1.8 6.8 4.4l2.9-1.7c.3-.2.7.1.6.4-.5 2-1.4 3.4-2.8 4.2-.8 2.4-3.7 3.7-7.7 3.7C6.6 17 3 15.6 3 13z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="7.5" cy="11.8" r="1" fill="currentColor"/><path d="M4 19.2c2.2 1.1 4.4 1.1 6.6 0s4.4-1.1 6.6 0c1.1.5 2 .7 2.8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></a>
   ${viewMode !== 'workspace' ? '<span class="home-brand-label">Cá Voi Xanh · Soạn đề</span>' : `<input class="header-title" maxLength="180" value="${esc(e.title)}" data-exam-field="title" aria-label="Tên tài liệu">
   <span class="saved" data-save-state="${esc(saveStateKey())}" data-action="history" role="button" tabindex="0" title="${saveStateKey() === 'conflict' ? 'Có bản mới ở cửa sổ khác · Bấm để chọn bản tiếp tục hoặc gộp sửa đổi' : 'Đã lưu tự động · Bấm để xem lịch sử khôi phục'}"><span data-save-status>${esc(saveLabel)}</span></span>
   <select id="workflow-status-select" class="workflow-status-select" data-wf="${esc(wf)}" aria-label="Trạng thái quy trình đề">${Object.entries(WORKFLOW_STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${wf === k ? 'selected' : ''}>${lbl}</option>`).join('')}</select>`}
  </div>
  <nav class="design-rail" aria-label="Không gian làm việc">${railItems}</nav>
  <div class="header-actions"><button type="button" class="ghost sm cmd-trigger-btn" id="btn-command-palette" data-command-palette-trigger title="Mở bảng lệnh nhanh (Ctrl+K)">Lệnh nhanh <kbd>Ctrl+K</kbd></button><button type="button" class="ghost sm theme-toggle-btn" id="btn-theme-toggle" data-theme-toggle aria-pressed="${isDark ? 'true' : 'false'}" title="Đổi giao diện Sáng / Tối">${isDark ? 'Sáng' : 'Tối'}</button>${button('open-proactive-center', icon('bell'), 'proactive-bell-btn', 'aria-label="Thông báo Trợ lý Chủ động" title="Trợ lý Chủ động · Chiến dịch & nhắc lịch"')}${viewMode === 'workspace' ? button('new', icon('plus') + '<span>Tạo đề mới</span>', 'header-new-btn', 'aria-label="Tạo đề mới"') + button('export', icon('download') + '<span>Xuất đề</span>', 'header-export-btn primary', 'aria-label="Xuất đề"') : ''}${button('toggle-ai', icon('chat') + '<span>Hỏi AI</span>', 'ai-button', 'aria-label="Hỏi AI"')}</div>
 </header>`;
  if (viewMode === 'home') {
    unmountNotebookPanel();
    app.innerHTML = headerHTML + renderHomeViewHTML(state);
    mountDesign(mvpContext);
    setActiveWorkspaceNav('design-home');
    mountHomeView(mvpContext);
    mountAccountControl(mvpContext);
    updateSaveBadges(saveLabel, saveStateKey());
    mountResponsiveShell();
    return;
  }
  if (viewMode === 'teaching-tools') {
    unmountNotebookPanel();
    ensureMatrixWorkbenchStyles();
    app.innerHTML = (teachingHeader(state, headerHTML.match(/<a class="mach-logo"[\s\S]*?<\/a>/)?.[0] || '') || headerHTML) + teachingPage(state);
    mountDesign(mvpContext);
    mountTeachingToolsView();
    mountTeachingPage({ state, persist, render, toast, generate: model => generateExamFromTeachingModel(model, { startAuto: true }), openExam: id => mvpContext.openExamInWorkspace(id) });
    const tmLib = document.querySelector('.tm-library');
    if (tmLib && !document.getElementById('gdpt-2018-presets')) tmLib.insertAdjacentHTML('beforeend', renderGdptPresetsSectionHTML());
    const tmEditorPage = document.querySelector('.tm-editor-page');
    const tmCtrlActions = tmEditorPage?.querySelector('.tm-control-actions');
    const activeTmId = tmEditorPage?.dataset?.tmActiveId;
    const titleVal = document.querySelector('.tm-document-header [data-tm-field="title"], .tm-editor-page [data-tm-field="title"]')?.value;
    const activeModel = (state.teachingMatrices || []).find(m => (activeTmId ? m.id === activeTmId : m.title === titleVal) && m.rows?.some(r => r.choiceGroup));
    if (tmCtrlActions && activeModel && !document.querySelector('[data-action="gdpt-generate-active-multi"]')) {
      tmCtrlActions.insertAdjacentHTML('beforeend', `<button type="button" class="tm-multi-track-cta" data-action="gdpt-generate-active-multi" data-tm-id="${esc(activeModel.id)}">Soạn đề 2 hướng (Chung + A/B) trên Bàn soạn</button>`);
    }
    setActiveWorkspaceNav('design-teaching-tools');
    paintAccount();
    mountResponsiveShell();
    return;
  }
  ensureMatrixWorkbenchStyles();
  const showAdminHeader = Boolean(e.layout?.showAdminHeaderOnWeb);
  const adminDeptLabel = String(e.department || '').trim() || 'Đơn vị quản lý';
  const adminSchoolLabel = String(e.school || '').replace(/\s*[•·-]\s*BẢN\s*DEMO\b/iu, '').trim().replace(/^TRƯỜNG\s*HỌC$/iu, '') || 'Tên trường';
  const schoolColumnHTML = showAdminHeader ? `<div class="school-column"><div>${esc(adminDeptLabel)}</div><div>${esc(adminSchoolLabel)}</div><span class="official-label">${e.sample ? 'ĐỀ MINH HỌA' : wf === 'printed' ? 'BẢN ĐÃ IN' : wf === 'approved' ? 'ĐỀ CHÍNH THỨC' : 'ĐỀ KIỂM TRA'}</span></div>` : '';
  const headingToggleHTML = `<button type="button" class="web-admin-header-toggle tiny-btn" data-action="toggle-web-admin-header" title="${showAdminHeader ? 'Ẩn khối Sở/Phòng/Trường trên web' : 'Hiện khối Sở/Phòng/Trường trên tờ đề'}">${showAdminHeader ? 'Ẩn tiêu đề hành chính' : '+ Tiêu đề hành chính'}</button>`;
  app.innerHTML = headerHTML + `
 <div class="workspace ${assistantOpen ? '' : 'chat-hidden'} ${outlineCollapsed ? 'outline-collapsed' : ''}"><aside class="sidebar ${sidebarOpen ? 'open' : ''}"><div class="sidebar-top"><button type="button" class="icon ghost mobile-nav" data-action="toggle-left" style="float:right" aria-label="Đóng mục lục">${icon('close')}</button><div class="eyebrow">Tài liệu &amp; cấu trúc</div><h2>${esc(e.subject)} · Lớp ${esc(e.grade)}</h2><div class="meta">${e.questions.length} câu hỏi · ${e.minutes} phút ${e.sample ? '· Ví dụ mẫu' : ''}</div></div><nav class="tabs" aria-label="Nội dung bên trái">${[['outline', 'Mục lục'], ['templates', 'Mẫu đề thi']].map(([id, t]) => button('tab', t, tab === id ? 'active' : '', `data-tab="${id}"`)).join('')}</nav><div class="side-content">${sideHTML()}</div><div class="design-side-actions">${button('library', icon('folder') + 'Xem kho đề của tôi', 'design-library-open')}${button('memory', icon('memory') + `Cách ra đề (${(state.prefs || []).length})`, 'subtle')}</div></aside>
 <main class="main">
  <div class="menubar-row"><div class="menubar" aria-label="Trình đơn thao tác">${menus}</div><div class="breadcrumb">${button('toggle-left', icon('list'), 'icon mobile-nav', 'aria-label="Mở mục lục"')}<span>${esc(e.subject)} · Lớp ${esc(e.grade)}</span><span>·</span><b>${esc(e.title)}</b></div></div>
  <div class="editing-bar"><div class="editor-toolbar">${button('toggle-left', icon('list'), 'tool mobile-nav', 'aria-label="Mở mục lục"')}<div class="toolgroup">${button('undo', icon('undo'), 'tool', `title="Hoàn tác" aria-label="Hoàn tác" ${(e.undo.length || hasPendingEditorChanges()) ? '' : 'disabled'}`)}${button('redo', icon('redo'), 'tool', `title="Làm lại" aria-label="Làm lại" ${e.redo.length ? '' : 'disabled'}`)}${button('export', icon('print'), 'tool', 'title="In / Xuất Word, PDF" aria-label="Xuất đề"')}<select id="zoom" aria-label="Độ thu phóng"><option value="75">75%</option><option value="85">85%</option><option value="90">90%</option><option value="100" selected>100%</option><option value="110">110%</option></select></div><span class="toolbar-divider"></span><select id="doc-font" aria-label="Phông chữ">${['Times New Roman', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Arial Narrow', 'Courier New', 'Garamond', 'Palatino Linotype'].map(font => `<option ${font === (e.layout?.font || 'Times New Roman') ? 'selected' : ''}>${font}</option>`).join('')}</select><input id="doc-fontsize" aria-label="Cỡ chữ" type="number" min="10" max="22" value="${e.layout?.fontSize || 15}"><span class="toolbar-divider"></span>${button('format', '<b>B</b>', 'tool', 'data-command="bold" title="In đậm" aria-label="In đậm"')}${button('format', '<i>I</i>', 'tool', 'data-command="italic" title="In nghiêng" aria-label="In nghiêng"')}${button('format', '<u>U</u>', 'tool', 'data-command="underline" title="Gạch chân" aria-label="Gạch chân"')}<span class="toolbar-divider"></span>${button('formula', '∑', 'tool formula-tool', 'title="Chèn công thức" aria-label="Chèn công thức"')}${button('studio-media', '<svg class="ico media-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18H3V3h15v7M3 13l4-4 5 5 3-3M7 6h.01"/><g transform="translate(1 1)"><path d="M12 14h3l3-2v9l-3-2h-3zM20 14a4 4 0 0 1 0 5"/></g></svg><span>Đa phương tiện</span><svg class="media-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>', 'tool media-tool', 'title="Chèn ảnh hoặc âm thanh" aria-label="Chèn đa phương tiện: ảnh hoặc âm thanh" aria-haspopup="menu"')}${button('align-left', '☰', 'tool', 'title="Căn trái" aria-label="Căn trái"')}${button('align-center', '☰', 'tool', 'title="Căn giữa" aria-label="Căn giữa"')}${button('align-right', '☰', 'tool', 'title="Căn phải" aria-label="Căn phải"')}<select id="doc-line-spacing" aria-label="Giãn dòng" title="Giãn dòng"><option value="1">1</option><option value="1.15">1,15</option><option value="1.5" selected>1,5</option><option value="2">2</option></select>${button('bullet-list', '☷', 'tool', 'title="Danh sách dấu đầu dòng" aria-label="Danh sách dấu đầu dòng"')}${button('number-list', '☷', 'tool', 'title="Danh sách đánh số" aria-label="Danh sách đánh số"')}${button('insert-table', icon('grid'), 'tool', 'title="Chèn bảng" aria-label="Chèn bảng"')}${button('menu', '⋮', 'tool', 'data-menu="insert" title="Thêm công cụ" aria-label="Thêm công cụ"')}</div><div class="ux-view-tabs" role="tablist" aria-label="Chế độ xem">${button('view-student', 'Đề', !teacher ? 'view-tab active' : 'view-tab')}${button('view-teacher', 'Đáp án', teacher ? 'view-tab active' : 'view-tab')}<button type="button" class="view-tab ux-mobile-only ${sidebarOpen ? 'active' : ''}" data-action="toggle-left" aria-label="Mở mục lục, nguồn và Studio" aria-expanded="${sidebarOpen}">Mục lục</button><button type="button" class="view-tab ux-mobile-only ${assistantOpen || sidebarOpen ? '' : 'active'}" data-action="show-editor">Bàn soạn</button><button type="button" class="view-tab ux-mobile-only ${assistantOpen ? 'active' : ''}" data-action="toggle-ai" aria-expanded="${assistantOpen}">Trợ lý</button></div></div>
  <div class="document-bar"><div class="ruler"><i></i>${Array.from({ length: 17 }, (_, i) => `<span>${i + 1}</span>`).join('')}<i></i></div></div>
  <div class="paper-scroll">${renderWorkbenchAlignmentPanelHTML(e, { collapsed: alignmentCollapsed, forceOpen: alignmentForcedOpen, telemetry: activeMatrixTelemetry, selectedId: selected })}${teacherModeBarHTML(e)}<article class="paper ${!e.questions.length ? 'empty-paper' : ''}"><span class="paper-ribbon">${e.sample ? 'VÍ DỤ MẪU' : 'BẢN NHÁP'}</span><div class="exam-heading ${showAdminHeader ? '' : 'is-compact-heading'}">${schoolColumnHTML}<div class="exam-heading-main"><input class="title-input" aria-label="Tên đề" data-exam-field="title" value="${esc(e.title)}"><div class="paper-subtitle">Môn: ${esc(e.subject)} &nbsp; | &nbsp; Lớp ${esc(e.grade)} &nbsp; | &nbsp; Thời gian: ${e.minutes} phút</div>${headingToggleHTML}</div></div><div class="student-line"><span>Họ và tên: ................................................</span><span>Lớp: .................</span></div><textarea class="instructions" aria-label="Hướng dẫn làm bài" data-exam-field="instructions" rows="1">${esc(e.instructions)}</textarea>${e.audio ? audioAttachmentCardHTML(e.audio, { scope: 'exam', label: 'Audio đề thi' }) : ''}${e.appliedPrefs.length ? `<div class="apply-pref">Yêu cầu đang áp dụng: ${e.appliedPrefs.map(p => esc(p.text)).join(' · ')}</div>` : ''}${e.questions.length ? `<div class="paper-section">${teacher ? 'ĐÁP ÁN & GIẢI THÍCH' : 'PHẦN ĐỀ THI'} <span>${e.questions.length} câu hỏi</span></div>` : ''}${(e.subject === 'Ngữ văn' || e.quote.chosen) && e.quote.text ? `<div class="quote-box">${esc(e.quote.text)}<div class="quote-caption"><span>${e.quote.chosen ? 'Đã chọn bản dùng' : 'Ngữ liệu tự soạn · chưa duyệt'}</span>${button('quotes', 'Đối chiếu', 'tiny-btn')}</div></div>` : ''}${e.questions.some(usesTable) ? dataHTML() : ''}${e.questions.map((q, i) => questionHTML(q, i)).join('')}${!e.questions.length ? emptyCanvasHTML(e) : ''}<div class="paper-add-actions">${button('add-question', icon('plus') + 'Thêm câu hỏi', 'add-question')}${button('studio-question', icon('plus') + 'Thêm câu theo dạng ▾', 'add-question')}</div><div class="paper-footer">— Hết —<br><span style="font-size:9px">${e.sample ? 'Ngữ liệu và số liệu tự tạo để trải nghiệm; thầy cô duyệt trước khi sử dụng.' : 'Bản nháp do thầy cô biên soạn.'}</span></div></article></div>
  <div class="main-footer"><span class="footer-legacy-meta">${esc(summaryText)}</span><span data-save-warning role="status" ${saveWarning ? '' : 'hidden'}><span data-save-message>${saveWarningText()}</span> <button type="button" data-action="save-conflict" ${db.hasStateConflict() ? '' : 'hidden'}>Chọn bản để tiếp tục</button> <button type="button" data-action="backup" ${db.hasStateConflict() ? '' : 'hidden'}>Tải bản đang soạn</button></span></div>
 </main>
 <aside class="assistant ${assistantOpen ? 'open' : ''}"><div class="assistant-head"><div class="assistant-title"><span class="ai-symbol">${icon('spark')}</span><div>Trợ lý AI soạn đề<small>Chỉnh đúng câu · có nguồn để đối chiếu</small></div></div><div class="row">${button('connections', icon('settings'), 'icon ghost', 'aria-label="Kết nối AI & tìm nguồn"')}${button('toggle-chat', icon('close'), 'icon ghost mobile-nav', 'aria-label="Đóng trợ lý"')}</div></div><div class="mode-notice">Chưa kết nối AI · Đang dùng công cụ tại máy<br>Gợi ý mẫu luôn được ghi rõ trước khi áp dụng.</div><div class="assistant-body" id="assistant-body">${rightHTML()}</div><form id="chat-form" class="chat-compose"><div class="compose-box"><textarea id="chat-input" aria-label="Nhắn với trợ lý" placeholder="Nhập yêu cầu tạo, sửa hoặc kiểm tra đề…" rows="2"></textarea><div class="compose-bottom"><small>${selected ? 'Đang chọn câu ' + (e.questions.findIndex(q => q.id === selected) + 1) : 'Chưa chọn câu'}</small><button id="chat-send" class="primary" type="submit" aria-label="Gửi yêu cầu">${icon('send')}</button></div></div><div class="chat-foot">Thầy cô xem và xác nhận mọi đề xuất sửa.</div></form></aside></div>`;
  autosize(); mountMVP(mvpContext); mountWorkbench(mvpContext); syncAnswerControls(e); mountStudio(mvpContext); mountCitationPopovers(mvpContext); syncDocumentSummary(e); mountMatrixChat(mvpContext); mountVipTools(mvpContext);
  ensureWorkspaceVoiceButton();
  setActiveWorkspaceNav(activeRailNav);
  void hydratePaperAudioPlayers();
  if (Date.now() - lastDigestFetchAt > 30000) { lastDigestFetchAt = Date.now(); void refreshProactiveUI(mvpContext); }
  updateSaveBadges(saveLabel, saveStateKey());
  syncMobileWorkspaceTabs();
  mountResponsiveShell();
}
function syncMobileWorkspaceTabs() {
  const workspace = $('.workspace');
  if ((sidebarOpen || assistantOpen) && typeof innerWidth === 'number' && innerWidth <= 760) {
    const barBottom = document.querySelector('.editing-bar')?.getBoundingClientRect().bottom;
    if (workspace && barBottom && barBottom > 0) {
      const topPx = Math.ceil(barBottom) + 'px';
      workspace.style.setProperty('--mobile-ai-top', topPx);
      workspace.style.setProperty('--mobile-drawer-top', topPx);
    }
  }
  document.querySelectorAll('.ux-view-tabs [data-action="toggle-left"]').forEach(button => {
    button.setAttribute('aria-expanded', String(sidebarOpen));
    button.classList.toggle('active', sidebarOpen);
  });
  document.querySelectorAll('[data-action="toggle-ai"]').forEach(button => {
    button.setAttribute('aria-expanded', String(assistantOpen));
    button.classList.toggle('active', assistantOpen);
  });
  document.querySelector('[data-action="show-editor"]')?.classList.toggle('active', !assistantOpen && !sidebarOpen);
}
function closeSidebarDrawer() {
  if (!sidebarOpen && !$('.sidebar.open')) return false;
  sidebarOpen = false;
  $('.sidebar')?.classList.remove('open');
  syncMobileWorkspaceTabs();
  return true;
}
function setAssistantVisibility(open, { skipFocus = false } = {}) {
  const wasOpen = assistantOpen;
  assistantOpen = Boolean(open);
  if (typeof innerWidth === 'number' && innerWidth <= 760 && (assistantOpen || !skipFocus)) closeSidebarDrawer();
  const workspace = $('.workspace');
  workspace?.classList.toggle('chat-hidden', !assistantOpen);
  workspace?.classList.remove('mobile-ai-view', 'focus-mode');
  $('aside.assistant')?.classList.toggle('open', assistantOpen);
  syncMobileWorkspaceTabs();
  if (wasOpen && !assistantOpen && !skipFocus) document.querySelector('[data-action="toggle-ai"]')?.focus();
}
function autosize() { document.querySelectorAll('textarea.stem,textarea.instructions').forEach(t => { const empty = t.matches('.instructions') && !t.value.trim(); t.classList.toggle('is-empty-instructions', empty); t.style.height = empty ? '0px' : 'auto'; if (!empty) t.style.height = t.scrollHeight + 'px'; }); }
function syncAnswerControls(e) {
  for (const q of e.questions) {
    if (q.type && q.type !== 'mcq') continue; const cards = document.querySelectorAll('.paper [data-q="' + q.id + '"]'); for (const card of cards) {
      const known = q.answerKnown !== false && Number.isInteger(q.answer), pending = q.answerReview?.version === q.v && q.answerReview.status === 'pending';
      card.querySelectorAll('.option-answer-btn').forEach(button => { const selected = known && Number(button.dataset.index) === q.answer, original = Object.hasOwn(q, 'answerOriginal') ? q.answerOriginal : q.answerReview?.originalAnswer ?? q.answerReview?.previousAnswer ?? q.answer, changed = selected && q.answer !== original && !isApproved(q); button.classList.toggle('is-answer-changed', changed); button.classList.toggle('is-correct', selected); button.setAttribute('aria-pressed', String(selected)); const option = button.closest('.option'); option?.classList.toggle('is-correct-option', selected); option?.classList.toggle('is-answer-changed', changed); button.title = selected ? 'Đáp án đang lưu; xem trạng thái kiểm tra để biết đã được rà soát hay chưa' : 'Chọn ' + String.fromCharCode(65 + Number(button.dataset.index)) + ' làm đáp án lưu'; button.setAttribute('aria-label', 'Chọn ' + String.fromCharCode(65 + Number(button.dataset.index)) + ' làm đáp án lưu Câu ' + (e.questions.indexOf(q) + 1)); });
      card.querySelectorAll('[data-q-field="answer"]').forEach(select => { select.value = known ? String(q.answer) : ''; const original = Object.hasOwn(q, 'answerOriginal') ? q.answerOriginal : q.answerReview?.originalAnswer ?? q.answerReview?.previousAnswer ?? q.answer; select.classList.toggle('is-answer-changed', known && q.answer !== original && !isApproved(q)); });
      const label = card.querySelector('.answer-area>.row>span:first-child'); if (label) label.textContent = known ? 'Đáp án lưu:' : 'Chưa nhập đáp án:';
      const version = card.querySelector('.answer-area .key'); if (version) version.textContent = 'Câu v' + q.v;
      let notice = card.querySelector('[data-answer-notice]'); if (pending) { if (!notice) { notice = document.createElement('p'); notice.dataset.answerNotice = ''; notice.className = 'answer-change-notice'; notice.setAttribute('role', 'status'); card.querySelector('.q-top')?.after(notice); } const mismatch = q.check?.version === q.v ? q.check.problems?.find(p => p.startsWith('Bất đồng:')) : null; notice.textContent = mismatch || 'Vừa đổi đáp án lưu; cần rà soát lại lời giải trước khi duyệt. Màu vàng là đáp án thay đổi đang chờ giáo viên duyệt.'; notice.classList.toggle('has-mismatch', Boolean(mismatch)); } else notice?.remove();
    }
  }
}
function refreshInline() { const e = exam(); syncAnswerControls(e); const outlineHTML = sideHTML(); if ($('.side-content') && $('.side-content')._markup !== outlineHTML) { $('.side-content').innerHTML = outlineHTML; $('.side-content')._markup = outlineHTML; } const curPanel = $('#workbench-alignment-panel'), nextPanelHTML = renderWorkbenchAlignmentPanelHTML(e, { collapsed: alignmentCollapsed, forceOpen: alignmentForcedOpen, telemetry: activeMatrixTelemetry, selectedId: selected }); if (curPanel && curPanel._markup !== nextPanelHTML) { if (nextPanelHTML) { curPanel.outerHTML = nextPanelHTML; const rep = $('#workbench-alignment-panel'); if (rep) rep._markup = nextPanelHTML; } else curPanel.remove(); } else if (!curPanel && nextPanelHTML) { $('.paper-scroll')?.insertAdjacentHTML('afterbegin', nextPanelHTML); const added = $('#workbench-alignment-panel'); if (added) added._markup = nextPanelHTML; } const curTeacherBar = document.querySelector('[data-teacher-mode-bar]'), nextTeacherBarHTML = teacherModeBarHTML(e); if (curTeacherBar && nextTeacherBarHTML) { if (curTeacherBar._markup !== nextTeacherBarHTML) { curTeacherBar.outerHTML = nextTeacherBarHTML; const repBar = document.querySelector('[data-teacher-mode-bar]'); if (repBar) repBar._markup = nextTeacherBarHTML; } } else if (curTeacherBar && !nextTeacherBarHTML) { curTeacherBar.remove(); } else if (!curTeacherBar && nextTeacherBarHTML) { $('.paper-scroll .paper')?.insertAdjacentHTML('beforebegin', nextTeacherBarHTML); const addedBar = document.querySelector('[data-teacher-mode-bar]'); if (addedBar) addedBar._markup = nextTeacherBarHTML; } refreshReferenceScope(mvpContext); ensureWorkspaceVoiceButton(); refreshWorkbench(); refreshStudio(); syncDocumentSummary(e); if ($('.breadcrumb b')) $('.breadcrumb b').textContent = e.title; if ($('.header-title') && document.activeElement !== $('.header-title')) $('.header-title').value = e.title; const wfSel = $('#workflow-status-select'); if (wfSel) { const wf = normalizeWorkflowStatus(e.workflowStatus); wfSel.value = wf; wfSel.dataset.wf = wf; } const metaSpan = $('.main-footer .footer-legacy-meta') || $('.main-footer span'); if (metaSpan) metaSpan.textContent = examFooterSummaryText(e); for (const [idx, q] of e.questions.entries()) { const card = document.querySelector(`[data-q="${q.id}"]`), el = card?.querySelector('.q-status'); if (el) { const sc = statusClass(q, e); el.className = 'q-status ' + sc; el.innerHTML = `<span class="dot ${sc}"></span>${esc(statusText(q, e))}`; } const citHost = document.querySelector(`.paper [data-q="${q.id}"] [data-q-citations]`) || document.querySelector(`[data-q-citations="${q.id}"]`); if (citHost) { const tmp = document.createElement('div'); tmp.innerHTML = questionCitationHTML(e, q, icon); const nextCit = tmp.firstElementChild; if (nextCit && citHost.innerHTML !== nextCit.innerHTML) citHost.innerHTML = nextCit.innerHTML; } const appBtn = document.querySelector(`.paper [data-q="${q.id}"] .q-approve-btn`); if (appBtn) { const approved = isApproved(q), needsReview = q.check?.version === q.v && q.check.status === 'review'; appBtn.className = 'q-quick-btn q-approve-btn' + (approved ? ' is-approved' : needsReview ? ' is-review' : ''); appBtn.setAttribute('aria-pressed', String(approved)); appBtn.setAttribute('aria-label', `${approved ? 'Bỏ duyệt' : 'Duyệt'} câu ${idx + 1}`); appBtn.title = approved ? 'Bấm để bỏ duyệt câu' : 'Đánh dấu giáo viên đã duyệt'; const span = appBtn.querySelector('span'); if (span) span.textContent = approved ? 'Đã duyệt' : 'Duyệt'; } if (teacher && card) { const nextDualHtml = dualSolutionGridHTML(q, { teacher }); const qSel = `.paper [data-q="${CSS.escape(q.id)}"]`; const curDual = document.querySelector(`${qSel} [data-dual-solution-grid]`) || card.querySelector('[data-dual-solution-grid]'); if (nextDualHtml) { const tmpDual = document.createElement('div'); tmpDual.innerHTML = nextDualHtml; const nextDualEl = tmpDual.firstElementChild; if (curDual && nextDualEl && curDual.outerHTML !== nextDualEl.outerHTML) curDual.replaceWith(nextDualEl); else if (!curDual && nextDualEl) (document.querySelector(`${qSel} .answer-area`) || card.querySelector('.answer-area') || card).append(nextDualEl); } else if (curDual) { curDual.remove(); } } } document.querySelectorAll('[data-action="undo"]').forEach(n => n.disabled = !e.undo.length && !hasPendingEditorChanges()); document.querySelectorAll('[data-action="redo"]').forEach(n => n.disabled = !e.redo.length); }
function sideHTML() { const e = exam(); const ref = referenceSide(e, selected, tab); if (ref !== null) return ref; return `<div class="section-label"><span>NỘI DUNG ĐỀ</span><span>${String(e.questions.length).padStart(2, '0')}</span></div>${e.questions.map((q, i) => `<button class="outline-item ${selected === q.id ? 'active' : ''}" data-action="select" data-id="${q.id}"><span class="number">${String(i + 1).padStart(2, '0')}</span><span style="flex:1"><span class="outline-title">${esc(q.stem || 'Câu hỏi mới')}</span><span class="outline-sub">${esc(q.topic)} · ${LEVELS[q.level]}</span></span><span class="dot ${statusClass(q)}" title="${statusText(q)}"></span></button>`).join('')}${button('add-question', icon('plus') + 'Thêm câu hỏi', 'wide ghost')}<div class="section-label" style="margin-top:18px">CÔNG CỤ NHANH</div>${button('assistant-sources', icon('paperclip') + 'Tài liệu nguồn (' + e.docs.length + ')', 'wide ghost')}${button('matrix', icon('grid') + 'Ma trận đề', 'wide ghost')}${button('design-alignment', icon('grid') + 'Khớp ma trận & YCCĐ', 'wide ghost')}${button('quotes', icon('book') + 'Đối chiếu đoạn trích', 'wide ghost')}${button('extract', icon('file') + 'Rút trích đề thi', 'wide ghost')}${button('library', icon('folder') + 'Đề đã lưu', 'wide ghost')}`; }
function unmappedHTML() { const e = exam(); const { unmappedCount } = computeMatrixRowActuals(e.matrix, e.questions); return unmappedCount ? `<p class="unmapped">${unmappedCount} câu thuộc chủ đề chưa có trong ma trận.</p>` : ''; }
function dataHTML() { const e = exam(), labels = linkedDataLabels(e); let diagram; try { diagram = dataChartSVG(e.data, labels.chart); } catch { diagram = '<p role="alert">Dữ kiện chưa hợp lệ. Chọn Sửa dữ kiện để kiểm tra.</p>'; } return `<div class="data-card"><div class="data-heading">${esc(labels.title)} ${button('data', icon('edit') + 'Sửa dữ kiện')}</div><div class="data-body"><table><tr><th>${esc(labels.headers[0])}</th><th class="num">${esc(labels.headers[1])}</th></tr>${e.data.map(d => `<tr><td>${esc(d.label)}</td><td class="num">${esc(d.value)}</td></tr>`).join('')}</table>${diagram}</div></div>`; }
function answerInputs(q, i) {
  if (q.type === 'short') return `<input data-q-field="answerText" data-id="${q.id}" aria-label="Đáp án ngắn câu ${i + 1}" value="${esc(q.answerText || '')}">`;
  if (q.type === 'truefalse') {
    const allUnconfirmed = q.answerKnown === false && !q.truthValues?.some(x => x === null);
    return [0, 1, 2, 3].map(j => {
      const val = allUnconfirmed ? null : q.truthValues?.[j];
      return `<label>${String.fromCharCode(97 + j)}. <select data-q-field="truthValue" data-index="${j}" data-id="${q.id}" aria-label="Nhận định ${j + 1} câu ${i + 1}"><option value="" ${val !== true && val !== false ? 'selected' : ''}>Chưa xác nhận</option>${[true, false].map(value => `<option value="${value}" ${val === value ? 'selected' : ''}>${value ? 'Đúng' : 'Sai'}</option>`).join('')}</select></label>`;
    }).join('');
  }
  const opts = Array.isArray(q.options) ? q.options.slice(0, 6) : [];
  const hasValidAnswer = q.answerKnown !== false && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < opts.length;
  return `<select class="answer-select" aria-label="Đáp án câu ${i + 1}" data-q-field="answer" data-id="${q.id}"><option value="" ${hasValidAnswer ? '' : 'selected'}>Chưa xác nhận</option>${opts.map((_, j) => `<option value="${j}" ${hasValidAnswer && j === q.answer ? 'selected' : ''}>${String.fromCharCode(65 + j)}</option>`).join('')}</select>`;
}
function questionMatrixBarHTML(q, i, e) { if (!teacher) return ''; const grp = questionChoiceGroup(e, q); const trackBadge = grp ? `<span class="q-matrix-badge">Hướng: ${esc(grp)}</span>` : effectiveExamTotals(e).hasTracks ? '<span class="q-matrix-badge">Phần chung</span>' : ''; const cellTag = q.cellId || q.slotId || ''; const req = String(q.requirement || '').trim(); const hasMat = Array.isArray(e.matrix) && e.matrix.length > 0; const hasDeclaredYccd = hasMat && e.matrix.some(r => Array.isArray(r?.requirements) && r.requirements.some(x => String(x || '').trim())); const yccdBadge = hasDeclaredYccd && !req ? '<span class="q-matrix-badge is-yccd">Thiếu YCCĐ</span>' : req ? `<span class="q-matrix-badge" title="${esc(req)}">YCCĐ: ${esc(req.slice(0, 55))}${req.length > 55 ? '…' : ''}</span>` : ''; return `<div class="q-matrix-bar" data-q-matrix-bar="${esc(q.id)}" contenteditable="false">${hasDeclaredYccd && cellTag ? `<span class="q-matrix-badge">Ô ${esc(cellTag)}</span>` : ''}${trackBadge}<span class="q-matrix-badge">${esc(q.topic || 'Chủ đề')} · ${esc(LEVELS[q.level] || 'Nhận biết')} · ${(Number(q.points) || 0).toLocaleString('vi-VN')}đ</span>${yccdBadge}${button('q-cognitive-rubric', 'Đối chiếu mức nhận thức (Rubric)', 'tiny-btn', `data-id="${esc(q.id)}" title="Đối chiếu mức độ nhận thức và YCCĐ theo chuẩn chương trình"`)}<details class="q-more-actions" contenteditable="false"><summary class="tiny-btn" aria-label="Thao tác thêm cho câu ${i + 1}">Thao tác câu ▾</summary><div class="q-more-actions-menu">${button('q-equivalent', 'Tương đương', 'tiny-btn', `data-id="${esc(q.id)}" data-cell-id="${esc(q.cellId || '')}"`)}${button('q-change-level', 'Đổi mức', 'tiny-btn', `data-id="${esc(q.id)}" data-cell-id="${esc(q.cellId || '')}"`)}${button('q-generate-solution', 'Sinh lời giải', 'tiny-btn', `data-id="${esc(q.id)}" data-cell-id="${esc(q.cellId || '')}"`)}</div></details></div>`; }
function resolveQuestionPassage(e, q) {
  const pid = q?.passageId == null ? '' : String(q.passageId).trim();
  const group = pid && Array.isArray(e?.passages) ? e.passages.find(p => p && String(p.id).trim() === pid) : null;
  if (pid === 'exam-listening' && !String(q?.passageText || group?.text || '').trim()) return null;
  const title = String(q?.passageTitle || group?.title || '').trim();
  const text = String(q?.passageText || group?.text || group?.passageText || '').trim();
  if (!title && !text) return null;
  return { key: `${pid}::${title}::${text}`, pid, title, text };
}
function questionPassageBannerHTML(q, i, e) {
  const cur = resolveQuestionPassage(e, q);
  if (!cur) return '';
  const prev = i > 0 ? resolveQuestionPassage(e, e.questions[i - 1]) : null;
  if (prev && prev.key === cur.key) return '';
  let endIdx = i;
  while (endIdx + 1 < (e.questions?.length || 0) && resolveQuestionPassage(e, e.questions[endIdx + 1])?.key === cur.key) endIdx++;
  const rangeLabel = endIdx > i ? `Câu ${i + 1}–${endIdx + 1}` : `Câu ${i + 1}`;
  const bodyHTML = cur.text ? cur.text.split(/\n+/).map(line => line.trim() ? `<p>${richTextHTML(line, { normalize: false })}</p>` : '').join('') : '';
  return `<div class="q-passage-banner" data-passage-banner="${esc(cur.pid || 'inline')}" contenteditable="false"><div class="q-passage-banner-head"><b>${esc(cur.title || 'Ngữ liệu đọc hiểu')}</b><span class="q-passage-meta"><span class="q-passage-range">${rangeLabel}</span>${teacher ? button('question-meta', 'Sửa ngữ liệu', 'tiny-btn q-passage-edit-btn', `data-id="${esc(q.id)}"`) : ''}</span></div>${bodyHTML ? `<div class="q-passage-banner-body read-formula">${bodyHTML}</div>` : ''}</div>`;
}
function questionHTML(q, i) { const e = exam(), totals = effectiveExamTotals(e), trackGrp = totals.hasTracks ? questionChoiceGroup(e, q) : '', trackPill = totals.hasTracks ? `<span class="q-choice-track-pill" data-choice-track="${esc(trackGrp || 'common')}" contenteditable="false">${trackGrp ? `Hướng: ${esc(trackGrp)}` : 'Phần chung'}</span>` : '', sc = statusClass(q, e), st = statusText(q, e), isMcq = !q.type || q.type === 'mcq', solMode = solutionModeById.get(q.id) === 'steps' ? 'steps' : 'short', stepInfo = deriveSolutionSteps(q), stemPh = q.type === 'essay' ? 'Nhập nội dung bài tự luận…' : 'Nhập nội dung câu hỏi…', dualHtml = dualSolutionGridHTML(q, { teacher }), hasDual = Boolean(dualHtml), isEditingExpl = editingExplanationIds.has(q.id), isEditingSteps = editingStepsIds.has(q.id), stepsList = Array.isArray(q.solutionSteps) && q.solutionSteps.length ? q.solutionSteps : stepInfo.steps; return `<section class="question ${selected === q.id ? 'selected' : ''} ${q.compactTop ? 'is-compact-top' : ''}" id="q-${q.id}" data-q="${q.id}">${questionPassageBannerHTML(q, i, e)}<div class="q-top"><b class="q-label">Câu ${i + 1}.</b>${trackPill}${teacher ? `<div class="q-actions">${questionQuickActionsHTML(q, i, e.questions.length, icon)}${button('save-to-bank', '★', 'tiny-btn q-quick-btn q-bank-star', `data-id="${q.id}" title="Lưu vào Ngân hàng câu hỏi" aria-label="Lưu vào Ngân hàng câu hỏi"`)}</div><span class="q-status ${sc}"><span class="dot ${sc}"></span>${esc(st === 'Chưa thấy bất đồng trong phép tính' ? 'Phép tính chưa thấy bất đồng' : st)}</span>` : ''}</div><textarea class="stem" rows="1" data-q-field="stem" data-id="${q.id}" aria-label="Nội dung câu ${i + 1}" placeholder="${esc(stemPh)}" data-placeholder="${esc(stemPh)}">${esc(q.stem)}</textarea>${q.audio ? audioAttachmentCardHTML(q.audio, { scope: 'question', targetId: q.id, label: 'Audio câu ' + (i + 1) }) : ''}<div class="options">${(q.options ?? []).map((o, j) => { const isCorrect = teacher && isMcq && q.answerKnown !== false && q.answer === j; const tfIndex = isMcq ? '' : statementIndexLabel(o, j); return `<div class="option ${isCorrect ? 'is-correct-option' : ''}">${isMcq ? (teacher ? `<button type="button" class="option-answer-btn ${isCorrect ? 'is-correct' : ''}" data-action="set-mcq-answer" data-id="${q.id}" data-index="${j}" aria-pressed="${isCorrect}" title="Đánh dấu ${String.fromCharCode(65 + j)} là đáp án đúng" aria-label="Đánh dấu ${String.fromCharCode(65 + j)} là đáp án đúng câu ${i + 1}">${String.fromCharCode(65 + j)}</button>` : `<span class="option-answer-label" aria-hidden="true">${String.fromCharCode(65 + j)}</span>`) : (tfIndex ? `<span class="statement-index">${tfIndex}</span>` : '')}<input data-q-field="option" data-index="${j}" data-id="${q.id}" aria-label="Phương án ${String.fromCharCode(65 + j)} câu ${i + 1}" value="${esc(o)}"></div>`; }).join('')}</div>${questionCitationHTML(e, q, icon)}${questionMatrixBarHTML(q, i, e)}${q.type === 'essay' ? button('rubric', 'Lời giải & thang điểm', 'essay-rubric-link', `data-id="${q.id}"`) : ''}${teacher && q.type === 'essay' ? `${rubricHTML(q, { omitExplanation: hasDual })}${dualHtml}` : teacher ? `<div class="answer-area" data-solution-mode="${solMode}"><div class="row"><span>${q.answerKnown === false ? 'Chưa nhập đáp án (chọn lại để xác nhận):' : 'Đáp án lưu:'}</span>${answerInputs(q, i)}<span class="key">Câu v${q.v}</span></div><div class="solution-mode-bar" role="group" aria-label="Chế độ xem lời giải câu ${i + 1}"><button type="button" class="solution-mode-btn ${solMode === 'short' ? 'is-active' : ''}" data-action="solution-view-mode" data-id="${q.id}" data-mode="short" aria-pressed="${solMode === 'short'}">1. Giải ngắn gọn</button><button type="button" class="solution-mode-btn ${solMode === 'steps' ? 'is-active' : ''}" data-action="solution-view-mode" data-id="${q.id}" data-mode="steps" aria-pressed="${solMode === 'steps'}">2. Lời giải chi tiết từng bước</button></div><div class="solution-pane solution-short-pane" ${solMode === 'steps' || (hasDual && !isEditingExpl) ? 'hidden' : ''}>${isEditingExpl ? `<textarea data-q-field="explanation" data-id="${q.id}" aria-label="Giải thích câu ${i + 1}" rows="2" placeholder="Lời giải ngắn gọn / đáp án giải thích…">${esc(q.explanation)}</textarea><div class="solution-short-actions">${button('close-solution-edit', 'Xong', 'tiny-btn primary', `data-id="${esc(q.id)}"`)}</div>` : hasDual ? '' : `<div class="solution-short-view read-formula" data-action="toggle-solution-edit" data-id="${esc(q.id)}" tabindex="0" role="button" aria-label="Nhấn để sửa lời giải câu ${i + 1}">${String(q.explanation || '').trim() ? renderMarkdownKatexHTML(q.explanation) : '<span class="hint">Chưa có lời giải. Nhấn hoặc bấm “Sửa lời giải” để nhập…</span>'}</div><div class="solution-short-actions">${button('toggle-solution-edit', 'Sửa lời giải', 'tiny-btn', `data-id="${esc(q.id)}"`)}</div>`}</div><div class="solution-pane solution-steps-pane" ${solMode !== 'steps' ? 'hidden' : ''}>${isEditingSteps ? `<textarea class="rich-field" data-rich-field="solutionSteps" data-q-field="solutionSteps" data-id="${q.id}" aria-label="Giải từng bước câu ${i + 1}" rows="3" placeholder="Nhập mỗi bước trên một dòng (Bước 1, Bước 2, …)">${esc(stepsList.join('\n'))}</textarea><div class="solution-steps-foot"><span class="hint">Mỗi dòng lưu thành 1 bước giải độc lập khi in bản giáo viên.</span><div class="solution-steps-btns">${button('close-steps-edit', 'Xong', 'tiny-btn primary', `data-id="${esc(q.id)}"`)}${button('q-generate-solution', 'Tạo / tách bước bằng AI', 'tiny-btn', `data-id="${esc(q.id)}" data-cell-id="${esc(q.cellId || '')}"`)}</div></div>` : `<div class="solution-steps-view" data-action="toggle-steps-edit" data-id="${esc(q.id)}" tabindex="0" role="button" aria-label="Nhấn để sửa lời giải từng bước câu ${i + 1}">${stepsList.length ? `<ol class="solution-steps-list">${stepsList.map((s, idx) => `<li><span class="step-badge">Bước ${idx + 1}</span><div class="step-body read-formula">${renderMarkdownKatexHTML(s)}</div></li>`).join('')}</ol>` : '<span class="hint">Chưa có lời giải từng bước. Nhấn hoặc bấm “Sửa từng bước” để nhập…</span>'}</div><div class="solution-steps-foot"><span class="hint">Mỗi dòng lưu thành 1 bước giải độc lập khi in bản giáo viên.</span><div class="solution-steps-btns">${button('toggle-steps-edit', 'Sửa từng bước', 'tiny-btn', `data-id="${esc(q.id)}"`)}${button('q-generate-solution', 'Tạo / tách bước bằng AI', 'tiny-btn', `data-id="${esc(q.id)}" data-cell-id="${esc(q.cellId || '')}"`)}</div></div>`}</div>${dualHtml}</div>` : ''}</section>`; }
function audioPreviewHTML(cur) { return cur ? `<div class="audio-attach-preview"><span>🔊 Đang gắn: <b>${esc(cur.title || cur.filename)}</b> (${cur.maxPlays || 2} lượt nghe)</span></div>` : ''; }
function syncAudioModalScope(form, nextScope, nextId) {
  const e = exam();
  const scope = nextScope === 'exam' ? 'exam' : 'question';
  const q = scope === 'question' ? qget(nextId || selected || e.questions[0]?.id) : null;
  const resolvedScope = q ? scope : 'exam';
  const cur = resolvedScope === 'exam' ? e.audio : q?.audio;
  const resolvedId = resolvedScope === 'question' ? (q?.id || '') : '';
  form.dataset.scope = resolvedScope;
  form.dataset.id = resolvedId;
  const headingEl = document.getElementById('dialog-title');
  if (headingEl) headingEl.textContent = resolvedScope === 'exam' ? 'Gắn Audio nghe cho đề thi' : `Gắn Audio nghe · Câu ${e.questions.indexOf(q) + 1}`;
  const previewWrap = form.querySelector('#audio-attach-cur');
  if (previewWrap) previewWrap.innerHTML = audioPreviewHTML(cur);
  const hintEl = form.querySelector('#audio-file-hint');
  if (hintEl) hintEl.textContent = cur ? ' — để trống nếu chỉ đổi số lượt nghe' : '';
  const fileInput = form.elements.audioFile;
  if (fileInput) fileInput.required = !cur;
  if (form.elements.title && !form.elements.title.dataset.dirty) form.elements.title.value = cur?.title || '';
  if (form.elements.maxPlays) form.elements.maxPlays.value = String(Number(cur?.maxPlays) || 2);
  const footEl = form.querySelector('.modal-foot');
  if (footEl) {
    let rmBtn = footEl.querySelector('[data-action="remove-audio"]');
    if (cur) {
      if (!rmBtn) { footEl.insertAdjacentHTML('afterbegin', button('remove-audio', 'Xóa Audio', 'danger', `type="button" data-scope="${esc(resolvedScope)}" data-id="${esc(resolvedId)}"`)); }
      else { rmBtn.dataset.scope = resolvedScope; rmBtn.dataset.id = resolvedId; }
    } else {
      rmBtn?.remove();
    }
  }
}
function showAudioModal({ scope = 'question', questionId = null } = {}) {
  const e = exam();
  const reqScope = scope === 'exam' ? 'exam' : 'question';
  const q = reqScope === 'question' ? qget(questionId || selected || e.questions[0]?.id) : null;
  const resolvedScope = q ? reqScope : 'exam';
  const cur = resolvedScope === 'exam' ? e.audio : q?.audio;
  const heading = resolvedScope === 'exam' ? 'Gắn Audio nghe cho đề thi' : `Gắn Audio nghe · Câu ${e.questions.indexOf(q) + 1}`;
  const targetValue = resolvedScope === 'exam' ? 'exam' : `question:${q?.id || ''}`;
  const targetOptions = [`<option value="exam"${targetValue === 'exam' ? ' selected' : ''}>Gắn cho toàn bộ đề thi${e.audio ? ' (đã có audio)' : ''}</option>`, ...e.questions.map((item, idx) => { const val = `question:${item.id}`; return `<option value="${esc(val)}"${targetValue === val ? ' selected' : ''}>Câu ${idx + 1}${item.audio ? ' (đã có audio)' : ''}</option>`; })].join('');
  modal(heading, `<form id="audio-attach-form" data-scope="${esc(resolvedScope)}" data-id="${esc(q?.id || '')}">
  <p class="hint">Đính kèm tệp âm thanh <code>.mp3</code> hoặc <code>.wav</code> (tối đa 20 MB). Tệp được lưu riêng và gắn với đề.</p>
  <label>Phạm vi gắn Audio<select name="targetScope" data-audio-target-select aria-label="Phạm vi gắn Audio">${targetOptions}</select></label>
  <div id="audio-attach-cur">${audioPreviewHTML(cur)}</div>
  <label>Chọn tệp âm thanh (.mp3 / .wav)<span id="audio-file-hint">${cur ? ' — để trống nếu chỉ đổi số lượt nghe' : ''}</span><input type="file" name="audioFile" accept=".mp3,.wav,audio/mpeg,audio/wav" ${cur ? '' : 'required'}></label>
  <label>Tên hiển thị đoạn nghe (tùy chọn)<input type="text" name="title" maxlength="120" value="${esc(cur?.title || '')}" placeholder="Ví dụ: Listening Part 1 · At the Library" oninput="this.dataset.dirty='1'"></label>
  <label>Số lượt nghe tối đa cho thí sinh (1–20)<input type="number" name="maxPlays" min="1" max="20" value="${Number(cur?.maxPlays) || 2}" required></label>
  ${foot((cur ? button('remove-audio', 'Xóa Audio', 'danger', `type="button" data-scope="${esc(resolvedScope)}" data-id="${esc(q?.id || '')}"`) : '') + '<button type="submit" class="primary">Lưu Audio nghe</button>')}
 </form>`);
}
function rightHTML() { return referenceChat(exam()); }
function selectQ(id, scroll = true) { const q = qget(id); if (!q) return; selected = id; selection = null; document.querySelectorAll('.question').forEach(n => n.classList.toggle('selected', n.dataset.q === id)); document.querySelectorAll('.outline-item').forEach(n => n.classList.toggle('active', n.dataset.id === id)); if (scroll) document.getElementById('q-' + id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); sidebarOpen = false; document.querySelector('.sidebar')?.classList.remove('open'); if (typeof document !== 'undefined' && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('question-selected', { detail: { id } })); }
function addChat(role, text) { exam().chat.push({ role, text, at: Date.now() }); persist(); }
function currentScope() { const q = qget(selected); if (!q) return null; if (selection?.id === q.id) return clone(selection); return questionScope(q); }
function showNew() { modal('Tạo đề mới', `<p class="hint">Chọn môn học. Thầy cô có thể nhập nội dung, dùng mẫu hoặc nhờ trợ lý soạn sau đó.</p><div class="new-subject-grid">${[['Toán', 'ƒ', 'Biểu thức và hình học'], ['Vật lí', 'Ω', 'Công thức và đại lượng'], ['Hoá học', 'H₂', 'Chất và phản ứng'], ['Sinh học', 'Aa', 'Di truyền và tế bào'], ['Ngữ văn', '“', 'Ngữ liệu và câu hỏi'], ['Tiếng Anh', 'En', 'Reading và bài tập']].map(([name, symbol, hint]) => `<button type="button" data-action="design-new-subject" data-subject="${name}" aria-pressed="${exam().subject === name}"><span>${symbol}</span><b>${name}</b><small>${hint}</small></button>`).join('')}</div><label for="new-subject">Môn học (có thể nhập môn khác)</label><input id="new-subject" value="${esc(exam().subject)}" maxlength="80"><label for="new-grade">Khối lớp</label><select id="new-grade"><option value="">Theo mặc định của môn</option>${Array.from({ length: 12 }, (_, i) => i + 1).map(g => `<option value="${g}">Lớp ${g}</option>`).join('')}</select><p class="hint">Các yêu cầu soạn đề đã lưu sẽ được áp dụng cho đề mới.</p><details class="new-examples"><summary>Hoặc mở đề minh họa có sẵn</summary><div class="buttons">${button('essay-sample', 'Toán · 5 bài tự luận')}${button('create-sample', 'Địa lí · Bảng số liệu', '', 'data-subject="Địa lí"')}${button('create-sample', 'Ngữ văn · Đọc hiểu', '', 'data-subject="Ngữ văn"')}</div></details>${foot(button('create-blank', icon('plus') + 'Tạo đề mới', 'primary'))}`); }

function openInlineQuestionEditModal(q, idx) {
  const qType = q?.type || 'mcq';
  const opts = Array.isArray(q?.options) ? q.options : [];
  const optionsHTML = (qType === 'mcq' || qType === 'truefalse')
    ? opts.map((opt, j) => `<div class="row" style="gap:8px;margin-bottom:6px"><span style="min-width:24px;font-weight:600">${qType === 'mcq' ? String.fromCharCode(65 + j) : String.fromCharCode(97 + j) + '.'}</span><input name="opt-${j}" value="${esc(opt)}" required aria-label="Phương án ${String.fromCharCode(65 + j)}"></div>`).join('')
    : '';
  const answerHTML = qType === 'mcq'
    ? `<label>Đáp án đúng<select name="answer"><option value="" ${q.answerKnown === false || !Number.isInteger(q.answer) ? 'selected' : ''}>Chưa xác nhận</option>${opts.map((_, j) => `<option value="${j}" ${q.answerKnown !== false && q.answer === j ? 'selected' : ''}>${String.fromCharCode(65 + j)}</option>`).join('')}</select></label>`
    : qType === 'short'
      ? `<label>Đáp án ngắn<input name="answerText" value="${esc(q.answerText || '')}"></label>`
      : qType === 'truefalse'
        ? `<div class="grid2">${[0, 1, 2, 3].map(j => { const v = q.truthValues?.[j]; return `<label>${String.fromCharCode(97 + j)}. Đáp án<select name="tf-${j}"><option value="" ${v !== true && v !== false ? 'selected' : ''}>Chưa xác nhận</option><option value="true" ${v === true ? 'selected' : ''}>Đúng</option><option value="false" ${v === false ? 'selected' : ''}>Sai</option></select></label>`; }).join('')}</div>`
        : '';
  const stepsValue = Array.isArray(q.solutionSteps) ? q.solutionSteps.join('\n') : '';
  modal(`Sửa câu ${idx + 1}`, `<form id="inline-question-edit-form" data-id="${esc(q.id)}"><p class="hint">Chỉnh sửa chỉ được áp dụng lên đề khi thầy cô bấm “Lưu thay đổi” (giữ nguyên mã câu và tăng phiên bản câu).</p><label>Nội dung câu hỏi<textarea name="stem" rows="3" required>${esc(q.stem || '')}</textarea></label>${optionsHTML}${answerHTML}<label>Lời giải chi tiết (Markdown + LaTeX)<textarea name="explanation" rows="4">${esc(q.explanation || '')}</textarea></label><label>Giải từng bước (mỗi bước 1 dòng)<textarea name="solutionSteps" rows="3">${esc(stepsValue)}</textarea></label>${foot('<button type="button" data-action="close">Hủy</button><button type="submit" class="primary">Lưu thay đổi</button>')}</form>`);
}
function createExam(subject, isSample, grade) { tab = 'outline'; alignmentCollapsed = true; alignmentForcedOpen = false; viewMode = 'workspace'; activeRailNav = 'design-workspace'; editingExplanationIds.clear(); editingStepsIds.clear(); const prefs = Array.isArray(state?.prefs) ? state.prefs : []; const e = isSample ? sample(subject, prefs) : blank(subject, prefs, state.teacherProfile, grade); if (isSample) e.questions.forEach(q => check(e, q)); state.exams.push(e); state.current = e.id; syncHomeUrl('workspace'); selected = null; selection = null; teacher = false; dialog.close(); persist(); render(); const appliedCount = Array.isArray(e.appliedPrefs) ? e.appliedPrefs.length : 0; toast(appliedCount ? `Đã tạo đề riêng · ${appliedCount} yêu cầu được áp dụng` : 'Đã tạo đề riêng.'); }
function showLibrary() { modal('Đề của tôi', `${state.exams.map(e => `<div class="small-card library-meta"><div><b>${esc(e.title)}</b><p>${esc(e.subject)} · ${e.questions.length} câu · ${date(e.updated)}${e.sample ? ' · Mẫu' : ''}</p></div><div class="buttons">${button('open-exam', e.id === state.current ? 'Đang mở' : 'Mở đề', e.id === state.current ? 'ghost' : '', `data-id="${e.id}"`)}${button('delete-exam', icon('trash'), 'icon danger', `data-id="${e.id}" aria-label="Xóa đề ${esc(e.title)}"`)}</div></div>`).join('')}<p class="hint">Đề và hội thoại được lưu trong trình duyệt này. Tải bản sao để giữ đề và hội thoại ngoài trình duyệt.</p>${foot(button('import-backup', 'Nhập bản sao') + button('backup', 'Tải bản sao toàn bộ') + button('new', 'Tạo đề mới', 'primary'))}`); }
function parseMatrixPointInput(raw) {
  const text = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!text) return { empty: true, value: null };
  const normalized = text.replace(/,/g, '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return { empty: false, value: NaN };
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0.05 || num > 10) return { empty: false, value: NaN };
  const snapped = Math.round(num * 20) / 20;
  return { empty: false, value: Math.round(snapped * 100) / 100 };
}
function syncMatrixPointsToQuestions(targetExam, rows) {
  const qs = Array.isArray(targetExam?.questions) ? targetExam.questions : [];
  const list = Array.isArray(rows) ? rows : [];
  if (!qs.length || !list.length) return 0;
  const remaining = list.map(r => LEVELS.map((_, l) => Math.max(0, Number(r?.targets?.[l]) || 0)));
  let updatedCount = 0;
  for (const q of qs) {
    if (!q) continue;
    const l = Number.isInteger(q.level) && q.level >= 0 && q.level < LEVELS.length ? q.level : 0;
    const candidates = list.map((r, idx) => ({ r, idx })).filter(({ r }) => rowMatchesQuestionShape(r, q));
    if (!candidates.length) continue;
    const withSlot = candidates.filter(({ idx }) => remaining[idx][l] > 0);
    const pool = withSlot.length ? withSlot : candidates;
    const qPt = Number(q.points);
    let chosen = null;
    if (Number.isFinite(qPt)) {
      chosen = pool.find(({ r }) => {
        const rp = rowUnitPointsForLevel(r, l);
        return rp != null && Math.abs(rp - qPt) < 0.005;
      }) || null;
    }
    if (!chosen) chosen = pool.find(({ r }) => rowUnitPointsForLevel(r, l) != null) || pool[0];
    if (chosen && remaining[chosen.idx][l] > 0) remaining[chosen.idx][l]--;
    const nextPt = chosen ? rowUnitPointsForLevel(chosen.r, l) : null;
    if (nextPt == null || !Number.isFinite(nextPt)) continue;
    const cleanPt = Math.round(nextPt * 100) / 100;
    if (q.points == null || !Number.isFinite(qPt) || Math.abs(qPt - cleanPt) >= 0.005) {
      q.points = cleanPt;
      delete q.pointsQ4;
      touch(q);
      check(targetExam, q);
      updatedCount++;
    }
  }
  return updatedCount;
}
function readMatrixFormRows(form) {
  const ptField = val => {
    const parsed = parseMatrixPointInput(val);
    if (parsed.empty) return {};
    if (!Number.isFinite(parsed.value)) throw validationError('Điểm mỗi câu cần từ 0,05 đến 10,00 (bước 0,05).');
    const n = parsed.value;
    return Number.isInteger(Math.round(n * 100) / 25) ? { pointsQ4: Math.round(n * 4) } : { points: Math.round(n * 100) / 100 };
  };
  const rows = [...form.querySelectorAll('[data-matrix-row]')].map(r => {
    const lvlInputs = [...r.querySelectorAll('[name=matrix-level-points]')];
    const lvlVals = lvlInputs.map(n => {
      const parsed = parseMatrixPointInput(n.value);
      if (parsed.empty) return null;
      if (!Number.isFinite(parsed.value)) throw validationError('Điểm theo mức cần từ 0,05 đến 10,00 (bước 0,05).');
      return parsed.value;
    });
    const useDecLvl = lvlInputs.length && lvlVals.some(v => v != null && !Number.isInteger(Math.round(v * 100) / 25));
    const grp = r.dataset.choiceGroup?.trim();
    const type = r.querySelector('[name=matrix-type]').value;
    const targets = [...r.querySelectorAll('[data-matrix-target]')].map(n => Number(n.value));
    const previous = r.dataset.statementPlan ? JSON.parse(r.dataset.statementPlan) : null;
    return {
      topic: r.querySelector('.topic').value.trim(),
      type,
      ...(type === 'truefalse' && previous?.scoringMode ? { scoringMode: previous.scoringMode } : {}),
      ...(type === 'truefalse' && previous?.subLevels && targets.every((n, i) => n === (previous.targets[i] || 0)) ? { subLevels: previous.subLevels } : {}),
      ...(grp ? { choiceGroup: grp } : {}),
      ...(!lvlInputs.length ? ptField(r.querySelector('[name=matrix-points]').value) : {}),
      targets,
      ...(lvlInputs.length ? (useDecLvl ? { pointsByLevel: lvlVals.map(v => v == null ? null : Math.round(v * 100) / 100) } : { pointsByLevelQ4: lvlVals.map(v => v == null ? null : Math.round(v * 4)) }) : {}),
    };
  });
  try { validateMatrixRows(rows); } catch (err) { throw validationError(err?.message || String(err)); }
  return rows;
}
function mountMatrixTemplates(e) {
  const panel = document.getElementById('matrix-templates-panel'), list = document.getElementById('matrix-templates-list'), saveBtn = document.getElementById('matrix-template-save'), nameInput = document.getElementById('matrix-template-name');
  if (!panel || !list) return;
  const renderList = async () => {
    const response = await fetch('/api/matrix-templates', { headers: db.workspaceHeaders() }).catch(() => null);
    if (!response || response.status === 404) { panel.hidden = true; return; }
    if (!response.ok) { list.innerHTML = '<p class="hint">Chưa tải được mẫu ma trận cá nhân.</p>'; return; }
    const { templates = [] } = await response.json();
    if (!templates.length) { list.innerHTML = '<p class="hint">Chưa có mẫu ma trận đã lưu.</p>'; return; }
    list.innerHTML = templates.map(t => `<div class="small-card library-meta" data-template-id="${esc(t.id)}"><div><b>${esc(t.name)}</b><p>${esc(t.subject)} · Lớp ${esc(t.grade)} · ${t.total_questions} câu</p></div><div class="buttons"><button type="button" data-apply-template="${esc(t.id)}">Áp dụng mẫu</button><button type="button" class="danger" data-delete-template="${esc(t.id)}">Xóa</button></div></div>`).join('');
    list.querySelectorAll('[data-apply-template]').forEach(btn => btn.onclick = () => {
      const tpl = templates.find(item => item.id === btn.dataset.applyTemplate); if (!tpl) return;
      validateMatrixRows(tpl.rows);
      change('Áp dụng mẫu ma trận cá nhân (chưa xác nhận)', target => { target.matrix = clone(tpl.rows); target.matrixConfirmed = false; });
      showMatrix(); toast('Đã nạp mẫu “' + tpl.name + '”. Hãy kiểm và xác nhận trước khi sinh.');
    });
    list.querySelectorAll('[data-delete-template]').forEach(btn => btn.onclick = async () => {
      const res = await fetch('/api/matrix-templates/' + encodeURIComponent(btn.dataset.deleteTemplate), { method: 'DELETE', headers: db.workspaceHeaders() });
      if (!res.ok) throw Error('Chưa xóa được mẫu ma trận.');
      await renderList(); toast('Đã xóa mẫu ma trận.');
    });
  };
  saveBtn.onclick = async () => {
    try {
      const rows = readMatrixFormRows(document.getElementById('matrix-form'));
      const name = (nameInput.value || '').trim() || `${e.subject} ${e.grade} · ${rows.length} chủ đề`;
      const res = await fetch('/api/matrix-templates', { method: 'POST', headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() }, body: JSON.stringify({ name, subject: e.subject || 'Chưa rõ môn', grade: String(e.grade || '10'), rows }) });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw Error(extractApiErrorMessage(err, 'Chưa lưu được mẫu ma trận.')); }
      nameInput.value = ''; await renderList(); toast('Đã lưu mẫu ma trận cá nhân.');
    } catch (error) { toast(error.message); }
  };
  void renderList().catch(err => { list.innerHTML = '<p class="hint">' + esc(err.message) + '</p>'; });
}
const formatPoints = n => (n / 100).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function updateMatrixSummary(form) {
  if (!form) return;
  const e = exam(), rows = [...form.querySelectorAll('[data-matrix-row]')];
  const eff = effectiveExamTotals(e);
  let commonQ = 0, commonFixed = 0, commonAuto = 0, actualTotal = eff.hasTracks ? eff.effectiveCount : e.questions.length;
  const levelReq = [0, 0, 0, 0], trackQ = new Map(), trackFixed = new Map(), trackAuto = new Map(), keys = new Set();
  const issues = [];
  let hasInvalidPoints = false;
  for (const r of rows) {
    const topic = (r.querySelector('.topic')?.value || '').trim(), type = r.querySelector('[name=matrix-type]')?.value || 'mcq', grp = (r.dataset.choiceGroup || '').trim();
    const key = topic.toLocaleLowerCase('vi-VN') + '|' + type + '|' + grp.toLocaleLowerCase('vi-VN');
    if (!topic) issues.push('Có dòng chưa nhập tên chủ đề.');
    else if (keys.has(key)) issues.push(`Trùng chủ đề/loại/nhánh “${topic}”.`);
    keys.add(key);
    const ptInput = r.querySelector('[name=matrix-points]'), lvlInputs = [...r.querySelectorAll('[name=matrix-level-points]')];
    const parsedBase = ptInput && !ptInput.disabled ? parseMatrixPointInput(ptInput.value) : { empty: true, value: null };
    const basePt = parsedBase.empty ? null : (Number.isFinite(parsedBase.value) ? Math.round(parsedBase.value * 100) : NaN);
    const targets = [...r.querySelectorAll('[data-matrix-target]')];
    let rowPointWarned = false;
    targets.forEach((inp, l) => {
      const n = Math.max(0, Number(inp.value) || 0);
      const hintEl = inp.parentElement?.querySelector('.matrix-cell-actual');
      if (hintEl) { const act = Number(hintEl.dataset.actual || 0); hintEl.classList.toggle('match', act === n); hintEl.classList.toggle('miss', act !== n); }
      let p100 = basePt;
      if (lvlInputs.length && lvlInputs[l]) {
        const parsedLvl = parseMatrixPointInput(lvlInputs[l].value);
        p100 = parsedLvl.empty ? null : (Number.isFinite(parsedLvl.value) ? Math.round(parsedLvl.value * 100) : NaN);
      }
      const cellInvalid = p100 != null && (!Number.isFinite(p100) || p100 < 5 || p100 > 1000);
      if (cellInvalid) {
        hasInvalidPoints = true;
        if (!rowPointWarned) {
          issues.push(`Điểm/câu “${topic || 'chủ đề'}” cần từ 0,05 đến 10,00.`);
          rowPointWarned = true;
        }
      }
      if (!grp) levelReq[l] += n;
      if (grp) { trackQ.set(grp, (trackQ.get(grp) || 0) + n); if (p100 == null) trackAuto.set(grp, (trackAuto.get(grp) || 0) + n); else if (!cellInvalid && Number.isFinite(p100)) trackFixed.set(grp, (trackFixed.get(grp) || 0) + n * p100); }
      else { commonQ += n; if (p100 == null) commonAuto += n; else if (!cellInvalid && Number.isFinite(p100)) commonFixed += n * p100; }
    });
  }
  const maxTrackQ = trackQ.size ? Math.max(...trackQ.values()) : 0;
  if (trackQ.size) {
    const firstGrp = [...trackQ.keys()][0];
    for (const r of rows) if ((r.dataset.choiceGroup || '').trim() === firstGrp) [...r.querySelectorAll('[data-matrix-target]')].forEach((inp, l) => { levelReq[l] += Math.max(0, Number(inp.value) || 0); });
  }
  const reqTotal = commonQ + maxTrackQ;
  if (reqTotal < 1 || reqTotal > MAX_MATRIX_QUESTIONS) issues.push(`Tổng số câu hiệu lực cần từ 1 đến ${MAX_MATRIX_QUESTIONS}.`);
  const tracks = trackQ.size ? [...trackQ.keys()] : [''];
  let primaryFixed = commonFixed, primaryAuto = commonAuto;
  const trackBadges = [];
  for (const grp of tracks) {
    const fixed = commonFixed + (grp ? trackFixed.get(grp) || 0 : 0), auto = commonAuto + (grp ? trackAuto.get(grp) || 0 : 0), rem = 1000 - fixed;
    if (grp) primaryFixed = fixed, primaryAuto = auto;
    if (!hasInvalidPoints) {
      if (auto && rem < auto * 5) issues.push(`${grp ? `Nhánh ${grp}: ` : ''}Điểm cố định (${formatPoints(fixed)} đ) quá cao, phần tự chia không đủ tối thiểu 0,05 đ/câu.`);
      else if (!auto && rem !== 0 && reqTotal > 0) issues.push(`${grp ? `Nhánh ${grp}: ` : ''}Tổng điểm cố định đang là ${formatPoints(fixed)}/10,00 đ (cần đúng 10,00 đ).`);
    }
    if (grp) {
      const gTotal = commonQ + (trackQ.get(grp) || 0);
      trackBadges.push(`<span class="pill ${!hasInvalidPoints && ((auto && rem >= auto * 5) || rem === 0) ? 'ok' : 'warn'}">Nhánh ${esc(grp)}: ${gTotal} câu · ${hasInvalidPoints ? 'Chờ điểm hợp lệ' : auto ? `${formatPoints(fixed)} đ + ${auto} ô tự chia` : `${formatPoints(fixed)} đ`}</span>`);
    }
  }
  const ratioSum = Math.max(1, levelReq.reduce((a, b) => a + b, 0));
  const ratioColors = ['#1a7a68', '#2b6cb0', '#d97706', '#c53030'];
  const ratioBar = `<div class="matrix-ratio-bar" aria-label="Tỉ lệ mức nhận thức">${LEVELS.map((_, l) => { const pct = Math.round((levelReq[l] / ratioSum) * 100); return pct ? `<span style="width:${pct}%;background:${ratioColors[l]}" title="${LEVELS[l]}: ${levelReq[l]} câu (${pct}%)"></span>` : ''; }).join('')}</div>`;
  const ratioPills = LEVELS.map((name, l) => { const pct = reqTotal ? Math.round((levelReq[l] / ratioSum) * 100) : 0; return `<span class="matrix-level-chip" style="--lvl-color:${ratioColors[l]}"><i></i><b>${name}</b> ${levelReq[l]} (${pct}%)</span>`; }).join('');
  const pointsStatus = !reqTotal ? 'Chưa có câu yêu cầu' : hasInvalidPoints ? 'Chưa hợp lệ (cần từ 0,05 đến 10,00 đ)' : primaryAuto ? (1000 - primaryFixed >= primaryAuto * 5 ? `10,00 đ (${formatPoints(primaryFixed)} đ cố định + ${primaryAuto} câu tự chia)` : `${formatPoints(primaryFixed)} / 10,00 đ · Quá 10 đ`) : (primaryFixed === 1000 ? '10,00 / 10,00 đ (Chuẩn)' : 'Lệch ' + formatPoints(primaryFixed) + ' / 10,00 đ');
  const box = form.querySelector('#matrix-live-summary');
  if (!box) return;
  box.innerHTML = `<div class="matrix-kpi-row"><span class="matrix-kpi ${actualTotal === reqTotal ? 'is-ok' : 'is-warn'}"><b>Thực có:</b> ${actualTotal} câu · <b>Yêu cầu:</b> ${reqTotal} câu</span><span class="matrix-kpi ${!issues.length ? 'is-ok' : 'is-warn'}"><b>Tổng điểm:</b> ${esc(pointsStatus)}</span><span class="pill ${issues.length ? 'warn' : 'preflight-status-ok'}">${issues.length ? 'Cần điều chỉnh' : 'Cơ cấu hợp lệ 10,00 đ'}</span></div>${trackBadges.length ? `<div class="matrix-track-row">${trackBadges.join('')}</div>` : ''}${ratioBar}<div class="matrix-level-chips">${ratioPills}</div>${issues.length ? `<div class="alert matrix-live-warning" role="status">${issues.slice(0, 3).map(esc).join(' · ')}</div>` : ''}`;
  if (!issues.length) form.closest('dialog')?.querySelectorAll('[data-dialog-feedback]').forEach(el => el.remove());
}
function showMatrix() { const e = exam(), report = getReverseMatrixReport(e.id, e.revision) || { matrix: e.matrix }; modal('Ma trận đề', `<p class="hint">Mỗi ô gồm số câu thực tế (<i>Có X</i>) và số câu yêu cầu. Hỗ trợ điểm thập phân bước <code>0,05</code> (như <code>0,10</code> · <code>0,20</code> · <code>0,40</code> đ/câu) và 2 nhánh tự chọn (<code>+ Nhánh</code>).</p><form id="matrix-form"><div id="matrix-reverse-warnings-host">${reverseMatrixWarningBannerHTML(report)}</div><div class="matrix-table-scroll"><table class="matrix-full"><thead><tr><th>Chủ đề / Nhánh</th><th>Loại câu</th><th>Điểm/câu</th>${LEVELS.map(l => `<th>${l}</th>`).join('')}<th></th></tr></thead><tbody id="matrix-rows">${matrix(e).map((r, i) => matrixRow(r.topic, r.targets, r.cells.map(c => c.actual), i, r, report)).join('')}</tbody></table></div><div class="matrix-actions-bar">${button('matrix-add', icon('plus') + 'Thêm chủ đề', 'ghost', 'type="button"')}${button('matrix-rebalance', 'Phân bổ lại về 10,00đ', 'ghost', 'type="button"')}${e.questions.length ? button('reverse-matrix', '↻ Lập ma trận từ đề', 'ghost', 'type="button"') : ''}<span class="hint">Nhấn <b>+ Nhánh</b> để gán các dòng thuộc nhánh Tự chọn A / Tự chọn B.</span></div><div id="matrix-live-summary" class="matrix-total">Thực có: ${e.questions.length} câu · Yêu cầu: ${e.matrix.flatMap(r => r.targets).reduce((a, b) => a + b, 0)} câu</div>${unmappedHTML()}<p class="hint">NB = Nhận biết · TH = Thông hiểu · VD = Vận dụng · VDC = Vận dụng cao. Nhãn nhận thức do thầy cô tự gán.</p><label class="consent"><input type="checkbox" id="matrix-sync-points" checked> Đồng bộ điểm/câu mới sang các câu cùng chủ đề · dạng · mức trong đề</label><label class="consent"><input type="checkbox" id="matrix-confirm" ${e.matrixConfirmed ? 'checked' : ''}> Tôi xác nhận cơ cấu này</label>${foot('<button class="primary" type="submit">Lưu ma trận</button>')}</form><p class="hint">Lưu cơ cấu sau khi chỉnh. Nếu đã có ma trận, chọn tệp để xem lại trước khi dùng.</p><div class="toolbar-row">${button('open-matrix-file', 'Đọc ma trận từ tệp')}<button type="button" id="open-matrix-synthesis">Soạn đề theo ma trận</button></div><details><summary>Sao lưu và khôi phục ma trận</summary><p class="hint">Dùng bản sao do ứng dụng xuất để chuyển ma trận sang đề khác.</p><div class="toolbar-row">${button('matrix-import', 'Khôi phục từ bản sao')}${button('matrix-export', 'Tải bản sao ma trận')}</div></details><details id="matrix-templates-panel"><summary>Mẫu ma trận cá nhân tái sử dụng</summary><div class="matrix-template-save-row"><input id="matrix-template-name" maxlength="160" placeholder="Ví dụ: Giữa kỳ I Toán 9 · Chuẩn 10đ" aria-label="Tên mẫu ma trận"><button type="button" id="matrix-template-save">Lưu mẫu hiện tại</button></div><div id="matrix-templates-list" class="matrix-templates-list"><p class="hint">Đang tải mẫu đã lưu…</p></div></details>`); const mForm = document.getElementById('matrix-form'); mForm.addEventListener('input', () => updateMatrixSummary(mForm)); mForm.addEventListener('change', ev => { const t = ev.target; if (t?.matches?.('[name=matrix-points],[name=matrix-level-points]')) { const parsed = parseMatrixPointInput(t.value); if (!parsed.empty && Number.isFinite(parsed.value)) { const rawNum = Number(t.value.trim().replace(/\s+/g, '').replace(',', '.')); if (!Number.isFinite(rawNum) || Math.abs(rawNum - parsed.value) > 0.001) { const useComma = t.value.includes(','); const fixedStr = parsed.value.toFixed(2).replace(/0$/, ''); t.value = useComma ? fixedStr.replace('.', ',') : fixedStr; } } } updateMatrixSummary(mForm); }); updateMatrixSummary(mForm); document.getElementById('open-matrix-synthesis').onclick = () => openMatrixSynthesis(mvpContext).catch(error => toast(error.message)); mountMatrixTemplates(e); }
function matrixRow(topic, targets, counts, i, row = {}, report = null) { const ptVal = row.pointsQ4 != null ? row.pointsQ4 / 4 : (row.points ?? ''); const lvlPts = row.pointsByLevelQ4 || row.pointsByLevel; const lvlScale = row.pointsByLevelQ4 ? 4 : 1; const grp = row.choiceGroup || ''; const flag = rowFlagForReverseReport(report, row); const plan = row.type === 'truefalse' ? esc(JSON.stringify({ targets, subLevels: row.subLevels || row.statementLevels, scoringMode: row.scoringMode })) : ''; return `<tr data-matrix-row="${i}" ${plan ? `data-statement-plan="${plan}"` : ''} ${grp ? `data-choice-group="${esc(grp)}"` : ''}><td><input class="topic" aria-label="Chủ đề ${i + 1}" value="${esc(topic)}" maxlength="80" required placeholder="Tên chủ đề…"><div class="matrix-topic-meta">${grp ? `<span class="pill matrix-group-pill">${esc(grp)}</span>` : ''}${flag ? `<span class="pill warn matrix-row-flag" data-row-flag="${flag.pointConflict ? 'pointConflict' : 'needsReview'}">${esc(flag.label)}</span>` : ''}<button type="button" class="matrix-group-toggle tiny-btn" data-action="matrix-cycle-group" title="Gắn hoặc đổi nhánh tự chọn">${grp ? 'Đổi nhánh' : '+ Nhánh'}</button></div></td><td><select name="matrix-type" aria-label="Loại câu chủ đề ${i + 1}">${Object.entries(QUESTION_TYPES).map(([key, label]) => `<option value="${key}" ${(row.type || 'mcq') === key ? 'selected' : ''}>${label}</option>`).join('')}</select></td><td><input name="matrix-points" aria-label="Điểm mỗi câu chủ đề ${i + 1}" type="text" inputmode="decimal" placeholder="Tự chia" value="${ptVal}" ${lvlPts ? 'disabled' : ''}></td>${LEVELS.map((_, l) => `<td><div class="hint matrix-cell-actual ${counts[l] === (targets[l] || 0) ? 'match' : 'miss'}" data-actual="${counts[l]}">Có ${counts[l]}</div><input aria-label="${LEVELS[l]} chủ đề ${i + 1}" data-matrix-target type="number" min="0" max="${MAX_MATRIX_QUESTIONS}" value="${targets[l] || 0}" required>${lvlPts ? `<label class="hint matrix-lvl-pt">Điểm/câu<input name="matrix-level-points" type="text" inputmode="decimal" value="${lvlPts[l] == null ? '' : lvlPts[l] / lvlScale}"></label>` : ''}</td>`).join('')}<td>${button('matrix-remove', icon('trash'), 'icon ghost', 'type="button" aria-label="Xóa dòng ma trận"')}</td></tr>`; }
function showMetadata() { const e = exam(), prof = state.teacherProfile || {}; modal('Thông tin đề', `<form id="meta-form"><label>Tên đề</label><input name="title" value="${esc(e.title)}" required maxlength="180"><label>Sở / Phòng GD&amp;ĐT / Đơn vị quản lý</label><input name="department" value="${esc(e.department ?? prof.department ?? '')}" maxlength="180" placeholder="Ví dụ: PHÒNG GIÁO DỤC VÀ ĐÀO TẠO"><label>Đơn vị / trường</label><input name="school" value="${esc(e.school || prof.school || '')}" required maxlength="180"><div class="grid3"><div><label>Môn</label><input name="subject" value="${esc(e.subject)}" required maxlength="80"></div><div><label>Lớp</label><input name="grade" value="${esc(e.grade)}" required maxlength="40"></div><div><label>Thời gian (phút)</label><input name="minutes" type="number" min="1" max="300" value="${e.minutes}" required></div></div><label>Trạng thái quy trình đề</label><select name="workflowStatus">${Object.entries(WORKFLOW_STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${normalizeWorkflowStatus(e.workflowStatus) === k ? 'selected' : ''}>${lbl}</option>`).join('')}</select><label class="consent"><input type="checkbox" name="showAdminHeaderOnWeb" ${e.layout?.showAdminHeaderOnWeb ? 'checked' : ''}> Hiện khối tiêu đề hành chính (Sở/Phòng/Trường) trên tờ đề web</label><label class="consent"><input type="checkbox" name="saveProfileDefault"> Lưu đơn vị/trường làm mặc định cho đề mới</label><label>Hướng dẫn làm bài</label><textarea name="instructions" rows="3">${esc(e.instructions)}</textarea>${foot('<button type="submit" class="primary">Lưu thông tin</button>')}</form>`); }
function collectPassageGroups(examObj) {
  const map = new Map();
  for (const p of examObj?.passages || []) {
    if (!p?.id) continue;
    const title = String(p.title || p.passageTitle || '').trim();
    const text = String(p.text || p.passageText || p.description || '').trim();
    if (p.id === 'exam-listening' && !text && !(examObj?.questions || []).some(q => q?.passageId === p.id)) continue;
    map.set(p.id, { id: p.id, title, text });
  }
  for (const q of examObj?.questions || []) {
    const pid = q?.passageId == null ? '' : String(q.passageId).trim();
    if (!pid) continue;
    const prev = map.get(pid);
    const title = String(q.passageTitle || prev?.title || '').trim();
    const text = String(q.passageText || prev?.text || '').trim();
    map.set(pid, { id: pid, title, text });
  }
  return [...map.values()];
}
function applyQuestionPassageFields(examObj, q, rawGroup, rawTitle, rawText) {
  const prevPid = q?.passageId ? String(q.passageId).trim() : '';
  const groupVal = String(rawGroup || '').trim();
  const title = String(rawTitle || '').trim();
  const text = String(rawText || '').trim();
  if (!title && !text) {
    delete q.passageId;
    delete q.passageTitle;
    delete q.passageText;
  } else {
    const pid = groupVal || ('p-' + uid());
    q.passageId = pid;
    if (title) q.passageTitle = title; else delete q.passageTitle;
    if (text) q.passageText = text; else delete q.passageText;
    for (const sibling of examObj.questions || []) {
      if (sibling && sibling !== q && sibling.passageId === pid) {
        if (title) sibling.passageTitle = title; else delete sibling.passageTitle;
        if (text) sibling.passageText = text; else delete sibling.passageText;
      }
    }
    examObj.passages = Array.isArray(examObj.passages) ? examObj.passages : [];
    const existing = examObj.passages.find(p => p && p.id === pid);
    if (existing) {
      if (title) existing.title = title; else delete existing.title;
      if (text) existing.text = text; else delete existing.text;
    } else {
      examObj.passages.push({ id: pid, title, text });
    }
  }
  if (prevPid && prevPid !== (q.passageId || '') && Array.isArray(examObj.passages) && !(examObj.questions || []).some(x => x && x.passageId === prevPid)) {
    examObj.passages = examObj.passages.filter(p => !(p && p.id === prevPid && !p.audio));
  }
}
function showQuestionMeta(id) { const e = exam(), q = qget(id); if (!q) return; const qType = q.type || 'mcq', opts = Array.isArray(q.options) ? q.options.slice(0, 6) : [], hasValidAnswer = q.answerKnown !== false && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < opts.length, groups = collectPassageGroups(e), curGroup = q.passageId ? groups.find(g => g.id === q.passageId) : null, curPTitle = q.passageTitle || curGroup?.title || '', curPText = q.passageText || curGroup?.text || '', choiceGroupOpts = ['Tự chọn A', 'Tự chọn B']; for (const row of e.matrix || []) { const g = String(row?.choiceGroup || '').trim(); if (g && !choiceGroupOpts.includes(g)) choiceGroupOpts.push(g); } for (const item of e.questions || []) { const g = String(item?.choiceGroup || '').trim(); if (g && !choiceGroupOpts.includes(g)) choiceGroupOpts.push(g); } const curChoiceGroup = String(q.choiceGroup || '').trim(); modal('Thông tin câu ' + (e.questions.indexOf(q) + 1), `<form id="q-meta-form" data-id="${q.id}"><div class="grid2"><div><label>Chủ đề</label><input name="topic" value="${esc(q.topic)}" list="topics" required maxlength="80"><datalist id="topics">${e.matrix.map(r => `<option>${esc(r.topic)}</option>`).join('')}</datalist></div><div><label>Mức nhận thức (thầy cô gán)</label><select name="level">${LEVELS.map((l, i) => `<option value="${i}" ${i === q.level ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div><label>Tài liệu căn cứ</label><select name="docId"><option value="">Chưa gắn nguồn</option>${e.docs.map(d => `<option value="${d.id}" ${q.source?.docId === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select><div class="grid2"><div><label>Số trang trong nguồn</label><input name="page" type="number" min="1" max="9999" value="${Number(q.source?.page) || 1}"></div><div><label>Câu / mục tham chiếu</label><input name="location" value="${esc(q.source?.location || '')}" maxlength="180" placeholder="Ví dụ: Câu 12 · Mục 2"></div></div><label>Loại câu hỏi</label><select name="type">${Object.entries(QUESTION_TYPES).map(([key, label]) => `<option value="${key}" ${qType === key ? 'selected' : ''}>${label}</option>`).join('')}</select><div class="alert" data-type-change-warning hidden></div><div class="grid2"><div><label>Điểm</label><input name="points" type="number" min="0.05" max="10" step="0.05" value="${q.points || 1}"></div><div><label>Nhánh phần thi (tùy chọn)</label><select name="choiceGroup"><option value=""${curChoiceGroup ? '' : ' selected'}>Phần chung (bắt buộc)</option>${choiceGroupOpts.map(g => `<option value="${esc(g)}"${curChoiceGroup === g ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></div></div><label class="consent"><input type="checkbox" name="lockPosition" ${q.lockPosition ? 'checked' : ''}> Giữ nguyên vị trí khi trộn mã đề</label><details class="q-passage-details" ${q.passageId || curPTitle || curPText ? 'open' : ''}><summary>Nhóm câu theo đoạn ngữ liệu chung (Đọc hiểu / Bài nghe)</summary><div class="q-passage-fields"><label>Nhóm ngữ liệu sẵn có trong đề<select name="passageGroup"><option value="">Tạo nhóm mới (khi nhập bên dưới)</option>${groups.map(g => `<option value="${esc(g.id)}" data-title="${esc(g.title)}" data-text="${esc(g.text)}" ${q.passageId === g.id ? 'selected' : ''}>${esc(g.title || ('Nhóm ' + g.id))}</option>`).join('')}</select></label><label>Tiêu đề đoạn ngữ liệu<input name="passageTitle" maxlength="180" value="${esc(curPTitle)}" placeholder="Ví dụ: Đoạn đọc hiểu 1"></label><label>Nội dung đoạn ngữ liệu chung<textarea name="passageText" rows="3" placeholder="Dán đoạn văn hoặc ngữ liệu chung; xóa trắng cả 2 ô để gỡ nhóm…">${esc(curPText)}</textarea></label></div></details>${qType === 'mcq' ? `<label>Đáp án lưu (trắc nghiệm)</label><select name="answer"><option value="" ${hasValidAnswer ? '' : 'selected'}>Chưa xác nhận</option>${opts.map((o, i) => `<option value="${i}" ${hasValidAnswer && q.answer === i ? 'selected' : ''}>${String.fromCharCode(65 + i)}. ${esc(o)}</option>`).join('')}</select>` : '<p class="hint">Sửa đáp án đúng–sai/ngắn ở tab Đáp án trên trang đề.</p>'}<label>Giải thích</label><textarea name="explanation" rows="3">${esc(q.explanation)}</textarea><div class="hint">Liên kết do thầy cô chọn. Hệ thống không tự xác nhận nguồn hỗ trợ nội dung câu hỏi.</div>${q.rule?.startsWith('math-') ? '<div class="alert">Phép kiểm Toán chỉ hỗ trợ đúng dạng câu mẫu. Có thể đổi các số trong câu; dạng chưa hỗ trợ sẽ báo chưa giải lại nội dung. Không dùng AI.</div>' : q.rule ? '<div class="alert">Câu này dùng phép tính liên kết với Bảng 1. Sửa thân câu thủ công sẽ ngừng phép giải theo mẫu; bảng vẫn giữ liên kết dữ kiện.</div>' : ''}${foot(button('delete-question', 'Xóa câu', 'danger', `type="button" data-id="${q.id}"`) + button('move-up', '↑ Đưa lên', '', `type="button" data-id="${q.id}" ${e.questions.indexOf(q) === 0 ? 'disabled' : ''}`) + button('move-down', '↓ Đưa xuống', '', `type="button" data-id="${q.id}" ${e.questions.indexOf(q) === e.questions.length - 1 ? 'disabled' : ''}`) + '<button class="primary" type="submit">Lưu câu</button>')}</form>`); const mf = document.getElementById('q-meta-form'); const pSel = mf?.elements?.namedItem('passageGroup'); if (pSel) pSel.addEventListener('change', () => { const opt = pSel.selectedOptions?.[0]; const pT = mf.elements.namedItem('passageTitle'), pX = mf.elements.namedItem('passageText'); if (!pSel.value) { if (pT) pT.value = ''; if (pX) pX.value = ''; return; } if (pT) pT.value = opt?.dataset?.title || ''; if (pX) pX.value = opt?.dataset?.text || ''; }); const tSel = mf?.elements?.namedItem('type'), tWarn = mf?.querySelector?.('[data-type-change-warning]'); if (tSel && tWarn) { const hasChoices = ['mcq', 'truefalse'].includes(qType) && ((Array.isArray(q.options) && q.options.some(o => String(o || '').trim() !== '')) || (q.answerKnown !== false && Number.isInteger(q.answer)) || (Array.isArray(q.truthValues) && q.truthValues.some(v => typeof v === 'boolean'))); const syncTypeWarn = () => { if (hasChoices && ['short', 'essay'].includes(String(tSel.value || ''))) { tWarn.textContent = 'Đổi sang Trả lời ngắn / Tự luận sẽ ẩn và xóa các phương án & đáp án trắc nghiệm hiện có (có thể bấm Hoàn tác Ctrl+Z nếu đổi nhầm).'; tWarn.hidden = false; } else { tWarn.textContent = ''; tWarn.hidden = true; } }; tSel.addEventListener('change', syncTypeWarn); syncTypeWarn(); } }
function showReplace(sampleMode = false) {
  const s = currentScope(); if (!s) { toast('Thêm hoặc chọn một câu trước.'); return; } if (s.field && s.field !== 'stem') { toast('Chọn thân câu để dùng lệnh thay đoạn. Có thể sửa lời giải hoặc phương án trực tiếp trên trang.'); return; } const q = qget(s.id); pending = { ...s, type: 'replace' }; const suggestion = sampleMode ? (q.rule === 'math-square' ? s.text.replace(/=\s*[−-]?\d+/, '= −9') : q.rule === 'max' ? 'Khu vực nào có nhiều người sử dụng thư viện nhất theo Bảng 1?' : q.rule === 'difference' ? 'Theo Bảng 1, chênh lệch số người sử dụng thư viện giữa khu vực B và A là bao nhiêu?' : s.text.replace(/^Theo tư liệu, /, '').replace(/^Ngữ liệu lấy bối cảnh ở đâu\?$/, 'Câu chuyện diễn ra ở đâu?')) : s.text;
  modal(sampleMode ? 'Thử gợi ý mẫu' : 'Sửa phần đã chọn', `<div class="scope"><small>CÂU ${exam().questions.indexOf(q) + 1} · v${q.v} · ${s.start === 0 && s.end === q.stem.length ? 'TOÀN BỘ THÂN CÂU' : 'ĐOẠN ĐƯỢC CHỌN'}</small><div class="read-formula">${richTextHTML(s.text)}</div></div>${sampleMode ? '<div class="alert">Gợi ý dựng sẵn để thử luồng duyệt thay đổi. Đây không phải câu trả lời từ AI.</div>' : '<p class="hint">Nhập nội dung thay thế. Thầy cô sẽ xem trước thay đổi trước khi áp dụng.</p>'}<label for="replacement">Nội dung thay thế</label><textarea id="replacement" rows="4">${esc(suggestion)}</textarea>${foot(button('preview-replace', 'Xem thay đổi', 'primary'))}`);
}
function previewReplace(value) {
  const scope = pending;
  if (scope?.type !== 'replace') return;
  const q = qget(scope.id);
  if (scope.field && scope.field !== 'stem') { toast('Chọn thân câu để dùng lệnh thay đoạn.'); return; }
  if (!q || q.v !== scope.version || q.stem.slice(scope.start, scope.end) !== scope.text) {
    toast('Câu đã đổi phiên bản. Vui lòng chọn lại đoạn cần sửa.'); return;
  }
  if (value === scope.text) { toast('Nội dung chưa thay đổi.'); return; }
  const next = q.stem.slice(0, scope.start) + value + q.stem.slice(scope.end);
  try { validateMath(next); } catch (error) { toast('Công thức chưa hợp lệ trong thân câu mới. Kiểm tra cú pháp hoặc dấu đóng. ' + error.message); return; }
  pending = { ...scope, next, examId: exam().id };
  modal('Xem thay đổi trước khi áp dụng', `<div class="diff manual-diff diff-side-by-side"><div class="diff-col"><span class="diff-col-label">TRƯỚC</span><del>${richTextHTML(q.stem)}</del></div><div class="diff-col"><span class="diff-col-label">SAU</span><ins>${richTextHTML(next)}</ins></div></div><div class="alert">Phạm vi: thân câu ${exam().questions.indexOf(q) + 1}. Đáp án và giải thích được giữ để thầy cô rà soát; trạng thái duyệt cũ hết hiệu lực.${q.rule?.startsWith('math-') ? ' Phép kiểm Toán đọc lại dữ kiện từ thân câu nếu dạng mới được hỗ trợ.' : q.rule ? ' Phép giải theo câu mẫu sẽ dừng sau khi đổi nội dung.' : ''} Các câu khác và ngữ liệu đã chọn không thay đổi.</div>${foot(button('close', '✕ Bỏ đề xuất') + button('apply-replace', 'Xác nhận thay đổi', 'primary'))}`);
}
function showData() { const e = exam(), labels = linkedDataLabels(e); if (!e.data.length) { modal('Dữ kiện của đề Toán', '<p class="hint">Các dữ kiện nằm trực tiếp trong câu hỏi. Thầy cô sửa số ngay trên trang đề, ví dụ x² = 9 thành x² = −9. Phép kiểm đọc nội dung hiện tại cho các dạng được hỗ trợ.</p>'); return; } modal('Dữ kiện dùng chung cho bảng & biểu đồ', `<p class="hint">Một lần cập nhật sẽ đổi bảng, cột biểu đồ và rà soát các câu đang liên kết.</p><form id="data-form" data-exam="${esc(e.id)}" data-revision="${e.revision}"><table><tr><th>${esc(labels.headers[0])}</th><th>${esc(labels.headers[1])}</th></tr>${e.data.map((d, i) => `<tr><td>${esc(d.label)}</td><td><input class="data-value" aria-label="${esc(labels.headers[1])} ${esc(d.label)}" data-data-index="${i}" type="number" min="0" max="1000000" step="1" value="${d.value}" required></td></tr>`).join('')}</table><div class="alert">Đáp án không tự chốt theo số mới. Hệ thống tính lại, báo bất đồng hoặc phương án chưa khớp; thầy cô xem đề xuất sửa rồi duyệt.</div>${foot('<button type="submit" class="primary">Xem ảnh hưởng</button>')}</form>`); }
function showDataPreview(values) { const e = exam(), test = planDataUpdate(e, values); if (!test) return toast('Dữ kiện chưa thay đổi.'); pending = { type: 'data', update: test, examId: e.id, revision: e.revision }; modal('Xem ảnh hưởng khi đổi dữ kiện', `<div class="diff"><del>${e.data.map(d => `${esc(d.label)}: ${d.value}`).join(' · ')}</del><ins>${test.data.map(d => `${esc(d.label)}: ${d.value}`).join(' · ')}</ins></div><h3>Phần sẽ cập nhật</h3><p class="hint">Bảng 1, biểu đồ cột và trạng thái các câu liên kết. Giữ nguyên nội dung các câu khác và đoạn trích đã duyệt.</p>${test.questions.filter(usesTable).map(q => `<div class="small-card"><b>Câu ${test.questions.indexOf(q) + 1} · ${statusText(q)}</b><p>${esc(q.check.evidence)}</p>${q.check.problems.length ? `<p>${esc(q.check.problems.join(' '))}</p>` : ''}</div>`).join('')}${foot(button('apply-data', 'Xác nhận cập nhật', 'primary'))}`); }
function runCheck(id) { change('Kiểm tra câu ' + (exam().questions.findIndex(q => q.id === id) + 1), e => check(e, e.questions.find(q => q.id === id))); showReview(id); }
function questionCitationBlocks(e, q) {
  const citationOptions = {
    currentSource: q.source,
    questionVersion: q.v,
    currentQuoteText: q.quote ? e.quote?.text : undefined,
    chosenQuoteId: q.quote ? e.quote?.chosen : undefined,
  };
  if (Array.isArray(q.evidence) && q.evidence.length) return q.evidence.map(ev => citationContextHTML(ev, e.docs, citationOptions)).join('');
  if (q.source?.docId || q.source?.quote) {
    const doc = e.docs.find(d => d.id === q.source.docId);
    const page = Number(q.source.page) || 1;
    const parsedSrcVer = Number(q.source.version);
    const srcVer = Number.isFinite(parsedSrcVer) && parsedSrcVer >= 1 ? parsedSrcVer : 1;
    return citationContextHTML({
      sourceId: q.source.docId || 'unknown',
      sourceVersion: srcVer,
      locator: { kind: 'page', index: page },
      quote: q.source.quote || doc?.pages?.find(p => p.number === page)?.text?.slice(0, 140) || doc?.text?.slice(0, 140) || q.source.location || '',
    }, e.docs, {
      ...citationOptions,
      currentSource: q.source?.docId ? q.source : undefined,
    });
  }
  return '';
}
function showReview(id) { const e = exam(), q = qget(id); if (!q) return; const c = q.check?.version === q.v ? q.check : null; const d = derive(e, q); const citations = questionCitationBlocks(e, q); modal('Rà soát câu ' + (e.questions.indexOf(q) + 1), `<div class="scope"><small>CÂU v${q.v}</small><div class="read-formula">${richTextHTML(q.stem)}</div></div>${c ? `<div class="alert ${c.status === 'review' ? '' : 'success'}"><b>${statusText(q, e)}</b><br>${esc(c.problems.join(' ') || c.evidence)}</div><p class="hint">${esc(c.method || 'Thầy cô tự duyệt')} · Lần kiểm tra ${date(c.at)} · Gắn với câu v${c.version}</p><h3>Căn cứ của phép kiểm</h3><p>${esc(c.evidence)}</p>` : '<div class="alert">Bản hiện tại chưa kiểm tra. Kết quả cũ không được dùng cho phiên bản mới.</div>'}${citations ? `<div class="review-citations"><h3>Đối chiếu trích dẫn nguồn</h3>${citations}</div>` : ''}${usesTable(q) ? dataHTML() : ''}<div class="toolbar-row">${button('source', icon('link') + 'Mở nguồn', '', `data-id="${id}"`)}${button('check-one', 'Kiểm tra lại', '', `data-id="${id}"`)}</div>${d && (!d.error || d.result !== undefined) ? `<div class="small-card"><b>Đề xuất sửa có căn cứ phép tính</b><p>${esc(d.explanation)}${d.answer === null ? ' Cần thay một phương án để chứa kết quả này.' : ''}</p>${button('repair-preview', 'Xem đề xuất sửa', '', `data-id="${id}"`)}</div>` : ''}<p class="hint">Phép kiểm này không đánh giá mọi khía cạnh kiến thức, cách diễn đạt hoặc mức nhận thức. Thầy cô quyết định bản dùng.</p>${foot(button('approve-question', 'Tôi đã rà soát · duyệt câu', 'primary', `data-id="${id}" data-version="${q.v}"`))}`); }
function showRepair(id) { const e = exam(), q = qget(id), d = derive(e, q); if (!d || d.error && d.result === undefined) { toast('Cần sửa thủ công câu hoặc phương án trước.'); return; } const options = clone(q.options); let answer = d.answer; if (answer === null) { answer = 0; options[0] = d.replacement ?? d.result + ' người'; } pending = { type: 'repair', id, version: q.v, answer, options, explanation: d.explanation }; modal('Đề xuất sửa theo phép tính', `<p class="hint">Câu ${e.questions.indexOf(q) + 1} · v${q.v}. Chỉ cập nhật đáp án, giải thích và phương án cần thiết của câu này.</p><div class="diff"><del>Đáp án: ${String.fromCharCode(65 + q.answer)}\n${richTextHTML(q.explanation)}${d.answer === null ? '\nA. ' + richTextHTML(q.options[0]) : ''}</del><ins>Đáp án: ${String.fromCharCode(65 + answer)}\n${richTextHTML(d.explanation)}${d.answer === null ? '\nA. ' + richTextHTML(options[0]) : ''}</ins></div><div class="alert">Sau khi áp dụng, công cụ tính lại từ dữ kiện và lưu kết quả ở phiên bản mới. Thầy cô vẫn cần duyệt nội dung.</div>${foot(button('apply-repair', 'Áp dụng & kiểm tra lại', 'primary'))}`); }
async function showSource(docId, qid, targetPage = 0, targetQuote = '', opts = {}) {
  const e = exam(), q = qget(qid);
  const doc = opts.forceAttach ? null : e.docs.find(d => d.id === (docId || q?.source?.docId));
  if (!doc) {
    if (q && e.docs.length) {
      modal('Gắn nguồn cho câu hỏi', `<form id="quick-attach-source-form" data-id="${esc(q.id)}"><label>Chọn tài liệu có trong đề<select name="docId" required>${e.docs.map(d => `<option value="${esc(d.id)}" ${q.source?.docId === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label><div class="grid2"><div><label>Số trang<input name="page" type="number" min="1" max="9999" value="${Number(q.source?.page) || 1}"></label></div><div><label>Câu / mục tham chiếu<input name="location" maxlength="180" placeholder="Ví dụ: Câu 12 · Đoạn 1" value="${esc(q.source?.location || '')}"></label></div></div><label>Đoạn trích dẫn (tùy chọn)<textarea name="quote" rows="3" maxlength="1200" placeholder="Dán đoạn căn cứ để hiển thị khi rê chuột và tô sáng khi bấm mở trang…">${esc(q.source?.quote || '')}</textarea></label>${foot(button('import-doc', 'Thêm tài liệu mới') + '<button type="submit" class="primary">Gắn nguồn</button>')}</form>`);
      return;
    }
    modal('Nguồn của câu hỏi', '<p class="hint">Chưa gắn tài liệu cho câu này. Thầy cô có thể thêm tài liệu và chọn nguồn trong thuộc tính câu.</p>' + foot(button('import-doc', 'Thêm tài liệu', 'primary')));
    return;
  }
  const rawPages = Array.isArray(doc.pages) && doc.pages.length
    ? doc.pages.map((p, idx) => ({ number: Number(p.number) || idx + 1, text: String(p.text || '') }))
    : (doc.text ? [{ number: 1, text: String(doc.text) }] : []);
  const totalPages = rawPages.length || Number(doc.pageCount) || 1;
  const requestedPage = Number(targetPage) || Number(q?.source?.page) || (rawPages[0]?.number || 1);
  const activePage = Math.max(1, Math.min(Math.max(totalPages, requestedPage), requestedPage));
  const quoteToHighlight = String(targetQuote || q?.source?.quote || '').trim();
  activeSourceViewer = { docId: doc.id, qid: q?.id || '', page: activePage, totalPages, quote: quoteToHighlight };
  const original = doc.fileId ? await db.get('file:' + doc.fileId) : null;
  const pageEntry = rawPages.find(p => p.number === activePage) || rawPages[activePage - 1] || rawPages[0] || null;
  const pdfSrc = doc.kind === 'pdf' && original ? `${dataUriToBlobUrl(original)}#page=${activePage}` : '';
  const pageOptions = Array.from({ length: Math.max(totalPages, activePage) }, (_, i) => i + 1)
    .map(pNum => `<option value="${pNum}" ${pNum === activePage ? 'selected' : ''}>Trang ${pNum}</option>`).join('');
  const jumpBarHTML = `<div class="source-jump-bar" data-source-active-page="${activePage}"><div><b>Trang ${activePage}${totalPages > 1 ? ' / ' + totalPages : ''}</b>${q?.source?.location ? ` · <span>${esc(q.source.location)}</span>` : ''}</div><div class="source-jump-controls">${(totalPages > 1 || doc.kind === 'pdf') ? `<button type="button" data-action="source-jump-page" data-page="${Math.max(1, activePage - 1)}" ${activePage <= 1 ? 'disabled' : ''}>← Trang trước</button><select id="source-page-select" aria-label="Chuyển nhanh tới trang nguồn">${pageOptions}</select><button type="button" data-action="source-jump-page" data-page="${activePage + 1}" ${totalPages > 1 && activePage >= totalPages && doc.kind !== 'pdf' ? 'disabled' : ''}>Trang sau →</button>` : ''}</div></div>`;
  const textBlockHTML = pageEntry?.text
    ? `<div class="source-preview source-page-viewer" data-active-page="${activePage}">${highlightSourceTextHTML(pageEntry.text, quoteToHighlight)}</div>`
    : '';
  let bodyContent = '';
  if (doc.kind === 'text') {
    bodyContent = textBlockHTML || `<div class="source-preview">${esc(doc.text || '')}</div>`;
  } else if (original) {
    bodyContent = `${doc.kind === 'image' ? `<img class="source-frame" src="${original}" alt="Bản gốc ${esc(doc.name)}">` : doc.kind === 'pdf' ? `<iframe class="source-frame" title="PDF gốc · Trang ${activePage}" src="${pdfSrc}"></iframe>` : '<p class="hint">Trình xem slide chưa kết nối. Tải tệp gốc để mở bằng phần mềm trình chiếu.</p>'}${textBlockHTML ? `<details open style="margin-top:10px"><summary>Nội dung trích xuất · Trang ${activePage}</summary>${textBlockHTML}</details>` : ''}`;
  } else if (textBlockHTML) {
    bodyContent = textBlockHTML;
  } else {
    bodyContent = '<div class="alert">Không tìm thấy tệp gốc trong trình duyệt này.</div>';
  }
  modal('Tài liệu căn cứ', `<h3>${esc(doc.name)}</h3><p class="hint">${esc(q?.source?.location || doc.location || 'Toàn bộ tài liệu')}${doc.sample ? ' · Ngữ liệu minh họa do nhóm tự soạn' : ''}</p>${jumpBarHTML}${bodyContent}${foot((q ? button('source-reattach', 'Đổi trang / nguồn', '', `data-id="${esc(q.id)}"`) : '') + (original ? button('download-original', 'Tải tệp gốc', '', `data-doc="${esc(doc.id)}"`) : ''))}${q ? `<p class="hint">Liên kết nguồn giúp nhảy đúng trang và đối chiếu đoạn trích. Thầy cô quyết định nội dung cuối cùng.</p>` : ''}`);
  setTimeout(() => { document.getElementById('citation-jump-target')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, 40);
}
function showImport() { modal('Thêm tài liệu', `<p class="hint">Tài liệu được lưu tại trình duyệt này. Chưa gửi đi dịch vụ ngoài.</p><div class="upload-zone"><label for="doc-file">Chọn tệp TXT, MD, PDF, PPTX hoặc ảnh</label><input id="doc-file" type="file" accept=".txt,.md,.pdf,.pptx,.png,.jpg,.jpeg,.webp"><p class="hint">Tối đa 15 MB/tệp. TXT/MD đọc được ngay. PDF/PPTX/ảnh chỉ lưu bản gốc khi chưa có kết nối.</p></div><div class="alert">Chưa kết nối AI: hệ thống không tự sinh câu từ tệp vừa tải. Có thể đọc văn bản, thêm câu bằng tay và gắn nguồn.</div><h3>Hoặc dán nội dung</h3><form id="paste-doc-form"><label>Tên tài liệu</label><input name="name" placeholder="Ví dụ: Bài 3 — Đô thị hóa" required maxlength="180"><label>Nội dung tư liệu</label><textarea name="text" rows="6" required maxlength="1000000"></textarea>${foot('<button class="primary" type="submit">Lưu tư liệu tại máy</button>')}</form>`); }
function prefScopeLabel(p) {
  const s = p?.scopeType || 'all';
  if (s === 'subject') return p.subject ? `Môn ${p.subject}` : 'Môn cụ thể';
  if (s === 'subject_grade') return [p.subject || '', p.grade ? 'Lớp ' + p.grade : ''].filter(Boolean).join(' · ') || 'Môn & lớp';
  return 'Mọi môn & lớp';
}
function showMemory() { const e = exam(), prefs = Array.isArray(state?.prefs) ? state.prefs : []; modal('Cách ra đề của thầy cô', `<p class="hint">Chỉ lưu những yêu cầu thầy cô xác nhận và gắn phạm vi (môn/lớp) để tránh rò quy tắc sang môn khác.</p>${prefs.length ? prefs.map(p => `<div class="preference-row"><div class="row"><span class="grow"><b>${esc(p.text)}</b><p class="hint" style="margin-bottom:0">${isConfirmedPreference(p) ? 'Đã xác nhận' : 'Chưa xác nhận'} · Phạm vi: <b>${esc(prefScopeLabel(p))}</b></p></span>${button('edit-pref', 'Sửa', '', `data-id="${p.id}"`)}${button('delete-pref', icon('trash'), 'icon danger', `data-id="${p.id}" aria-label="Xóa yêu cầu"`)}</div></div>`).join('') : empty('Chưa có yêu cầu dùng lâu dài.')}<form id="pref-form"><label for="pref-text">Yêu cầu muốn dùng lại</label><textarea id="pref-text" rows="3" required placeholder="Ví dụ: Câu hỏi ngắn, tránh dùng phủ định kép." maxlength="500"></textarea><div class="grid3"><div><label for="pref-scope-type">Phạm vi áp dụng</label><select id="pref-scope-type" name="scopeType"><option value="all">Mọi môn &amp; mọi lớp</option><option value="subject">Theo môn</option><option value="subject_grade">Đúng môn &amp; lớp</option></select></div><div><label for="pref-scope-subject">Môn</label><input id="pref-scope-subject" name="subject" value="${esc(e.subject || '')}" maxlength="80" placeholder="Ví dụ: Toán"></div><div><label for="pref-scope-grade">Lớp</label><input id="pref-scope-grade" name="grade" value="${esc(e.grade || '')}" maxlength="40" placeholder="Ví dụ: 9"></div></div><label>Cách áp dụng khi rà soát đề mới</label><select id="pref-kind"><option value="instruction">Lưu làm yêu cầu biên soạn</option><option value="short">Nhắc khi thân câu dài hơn 30 từ</option></select><label><input id="pref-confirm" type="checkbox" required style="width:auto"> Tôi xác nhận dùng yêu cầu này cho những đề sau</label>${foot('<button type="submit" class="primary">Xác nhận & ghi nhớ</button>')}</form><div class="alert success" style="margin-top:14px">Đề hiện tại đang áp dụng ${(e.appliedPrefs || []).filter(isConfirmedPreference).length} yêu cầu phù hợp phạm vi (${esc(e.subject)} · Lớp ${esc(e.grade)}).</div>${foot(button('apply-prefs-current', 'Áp dụng các yêu cầu khớp phạm vi cho đề này'))}`); }
function showQuotes() { const e = exam(); modal('Tìm nguồn & đối chiếu đoạn trích', `<div class="toolbar-row">${button('web-search', 'Tìm các bản trên web')}${button('add-variant', 'Thêm bản để đối chiếu')}</div><div class="alert">Có thể bấm tìm nguồn để truy vấn dịch vụ đã cấu hình. Các bản dưới đây là ${e.quote.versions.some(v => v.external) ? 'nội dung nhập tay và ví dụ mẫu' : 'ví dụ tự soạn hoặc nội dung nhập tay'}, không phải kết quả vừa tìm trên mạng. Khác biệt không mặc nhiên là lỗi.</div><label>Đoạn đang dùng trong đề ${e.quote.chosen ? '· đã được giáo viên chọn' : ''}</label><div class="source-preview">${esc(e.quote.text || 'Chưa có đoạn trích')}</div><p class="hint">Các từ, dấu câu và xuống dòng khác so với đoạn đang dùng được tô vàng. Phần bị lược trong một bản sẽ thấy ở bản đối chiếu. Thầy cô quyết định bản phù hợp.</p><div class="grid2">${e.quote.versions.map(v => `<div class="variant"><div class="row space"><b>${esc(v.label)}</b>${e.quote.chosen === v.id ? '<span class="pill">Đang dùng</span>' : ''}</div><div class="version-text">${diffText(e.quote.text, v.text)}</div><p class="hint">${esc(v.location || 'Người dùng nhập')} · ${v.webRetrieved ? 'Đã truy cập web, chưa xác minh bản chuẩn' : v.external ? 'Nguồn do người dùng nhập, chưa xác minh' : 'Ngữ liệu tự soạn minh họa'}</p><div class="row">${v.docId ? button('source', 'Mở nguồn', 'tiny-btn', `data-doc="${v.docId}" data-page="${Number.isInteger(v.page) && v.page > 0 ? v.page : 1}"`) : v.url ? `<a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">Mở nguồn đã nhập</a>` : ''}${button('choose-variant', 'Chọn bản này', 'tiny-btn', `data-id="${v.id}"`)}</div></div>`).join('')}</div>`); }
function diffText(a, b) { const na = String(a ?? '').normalize('NFC'), nb = String(b ?? '').normalize('NFC'), tokRe = /\s+|[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu, aa = na.match(tokRe) || [], bb = nb.match(tokRe) || []; if (aa.length * bb.length > 200000) return esc(nb) + '<p class="hint">Văn bản dài: thu ngắn hai bản để tô khác biệt.</p>'; const dp = Array.from({ length: aa.length + 1 }, () => new Uint16Array(bb.length + 1)); for (let i = aa.length - 1; i >= 0; i--)for (let j = bb.length - 1; j >= 0; j--)dp[i][j] = aa[i] === bb[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]); const same = new Set(); let i = 0, j = 0; while (i < aa.length && j < bb.length) { if (aa[i] === bb[j]) { same.add(j); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; } return bb.map((t, i) => same.has(i) || /^[ \t]+$/.test(t) ? esc(t) : `<mark>${esc(t).replace(/\n/g, '↵<br>')}</mark>`).join(''); }
function showAddVariant() { modal('Thêm bản đối chiếu', `<p class="hint">Dán bản thầy cô đã tìm được, ghi nguồn và vị trí. Hệ thống chỉ đối chiếu văn bản; chưa xác minh tác giả hay độ tin cậy.</p><form id="variant-form"><label>Tên bản / ấn bản</label><input name="label" required maxlength="120"><label>Nội dung đoạn trích</label><textarea name="text" rows="7" required maxlength="6000"></textarea><label>Nguồn web (nếu có, https://…)</label><input name="url" type="url" placeholder="https://…"><label>Hoặc tài liệu đã nhập</label><select name="docId"><option value="">Không gắn tệp</option>${exam().docs.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select><label>Vị trí / ghi chú</label><input name="location" required maxlength="180">${foot('<button type="submit" class="primary">Thêm & đối chiếu</button>')}</form>`); }
function showHistory() { const e = exam(); modal('Lịch sử của đề', `<p class="hint">Mỗi thay đổi lưu cả nội dung và phần phụ thuộc. Khôi phục tạo thêm một mốc lịch sử; vẫn có thể hoàn tác.</p>${e.history.length ? [...e.history].reverse().slice(0, 50).map(h => `<div class="history-row"><b>${esc(h.label)}</b><small>${date(h.at)} · Bản đề ${h.revision} · ${h.state.questions.length} câu</small><div class="buttons">${button('rename-history', 'Đặt tên mốc', 'ghost', `data-id="${h.id}"`)}${button('restore', 'Xem bản này', '', `data-id="${h.id}"`)}</div></div>`).join('') : empty('Chưa có thay đổi. Hãy sửa một câu để tạo mốc lịch sử.')}`); }
function showExport() { modal('Xuất đề đang soạn', `<p class="hint">Bản xuất lấy trực tiếp từ nội dung hiện tại. Thầy cô có thể tải HTML, mở và chọn In / Lưu PDF trong trình duyệt.</p><div class="grid2"><div class="choice-card"><h3>Bản học sinh</h3><p>Câu hỏi, phương án, bảng và ngữ liệu. Không chứa đáp án, giải thích hoặc hội thoại.</p>${button('export-html', 'Tải bản học sinh', 'primary', 'data-teacher="false"')}${button('save-local', 'Lưu tệp tại máy', '', 'data-teacher="false"')}${button('print', 'Xem / In', 'ghost', 'data-teacher="false"')}</div><div class="choice-card"><h3>Bản giáo viên</h3><p>Thêm đáp án lưu, giải thích, vị trí nguồn và trạng thái kiểm tra của từng câu.</p>${button('export-html', 'Tải bản giáo viên', '', 'data-teacher="true"')}${button('save-local', 'Lưu tệp tại máy', '', 'data-teacher="true"')}${button('print', 'Xem / In', 'ghost', 'data-teacher="true"')}</div></div><div class="alert">${exam().questions.filter(q => statusClass(q) !== 'approved').length} câu chưa được giáo viên duyệt. Bản xuất giữ nguyên trạng thái nội dung, không tự sửa đáp án.</div><p class="hint">Chưa hỗ trợ DOCX. HTML tải về là tệp HTML đúng định dạng. Lưu PDF qua hộp thoại in.</p>${foot(button('backup-local', 'Tải bản sao tất cả đề'))}`); }
function showConnections() { modal('Kết nối & dữ liệu', `<div class="config-row"><div><strong>Soạn đề tại máy</strong><p>Sửa, lưu, ma trận, lịch sử, đối chiếu văn bản và xuất HTML.</p></div><span class="pill">Đang hoạt động</span></div>${[['Sinh & sửa câu bằng AI', 'Cần cấu hình máy chủ mô hình hoặc dịch vụ được cho phép.'], ['Giải lại bằng AI theo phiên bản', 'Hiện chỉ có phép tính bảng và kiểm tra cấu trúc tại máy.'], ['Rút trích PDF, slide và ảnh scan', 'Hiện lưu tệp gốc, đối chiếu và nhập văn bản bằng tay.'], ['Tìm các bản trên web', 'Hiện đối chiếu các bản mẫu hoặc bản thầy cô dán vào.']].map(([t, d]) => `<div class="config-row"><div><strong>${t}</strong><p>${d}</p></div><span class="pill warn">Chưa kết nối</span></div>`).join('')}<p class="hint" style="margin-top:20px">Hệ thống chỉ kết nối máy chủ tại máy để mở và lưu bản xuất, không gửi dữ liệu ra dịch vụ ngoài. Dữ liệu nằm trong bộ nhớ cục bộ của trình duyệt, theo địa chỉ mở trang web. Xóa dữ liệu trình duyệt sẽ xóa bản lưu tại đây; nên tải một bản sao trước.</p>`); }
async function showExtract(docId) { const docs = exam().docs.filter(d => d.kind === 'image' || d.kind === 'pdf'); const d = docs.find(d => d.id === docId) || docs[0]; const original = d?.fileId ? await db.get('file:' + d.fileId) : null; modal('Rút trích đề thi', `<div class="alert">Chưa kết nối nhận dạng ảnh/scan. Thầy cô có thể đối chiếu bản gốc và gõ hoặc dán nội dung thủ công; hệ thống không tự báo đã nhận dạng.</div><div class="toolbar-row">${button('import-doc', 'Thêm ảnh / PDF gốc')}${docs.length ? `<select id="scan-doc" aria-label="Chọn bản gốc">${docs.map(x => `<option value="${x.id}" ${x.id === d?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}</div><div class="scan-layout"><div><h3>Bản gốc</h3>${original ? d.kind === 'image' ? `<img class="source-frame" src="${original}" alt="Ảnh đề gốc">` : `<iframe class="source-frame" title="PDF đề gốc" src="${original}"></iframe>` : empty('Thêm ảnh hoặc PDF để đối chiếu tại đây.')}</div><div><h3>Văn bản nhập thủ công</h3><form id="scan-form" data-doc="${d?.id || ''}"><textarea name="text" rows="12" required aria-label="Văn bản đối chiếu bản gốc" placeholder="Gõ lại nội dung tại đây. Dùng [chưa rõ: …] để đánh dấu chỗ cần xem bản gốc.">${esc(d?.manualText || '')}</textarea><p class="hint">Các chỗ [chưa rõ: …] được giữ trong tư liệu để thầy cô rà soát.</p><button class="primary" type="submit">Lưu bản nhập tay</button></form></div></div>`); }
function download(name, content, type) { const a = document.createElement('a'); const url = URL.createObjectURL(new Blob([content], { type })); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
function safeName(s) { return s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 100); }
let backupInFlight = false, lastBackupAt = 0;
function decodeDataUriHead(dataUri) {
  if (typeof dataUri !== 'string') return null;
  const m = /^data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUri);
  if (!m) return null;
  const clean = m[2].replace(/\s+/g, '').slice(0, 32);
  const aligned = clean.slice(0, clean.length - (clean.length % 4));
  if (!aligned) return null;
  try {
    const bin = atob(aligned);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++)bytes[i] = bin.charCodeAt(i);
    return { mime: (m[1] || '').toLowerCase(), bytes };
  } catch { return null; }
}
function collectFileIds(root) {
  const ids = new Set(), stack = [root];
  while (stack.length) {
    const item = stack.pop();
    if (!item || typeof item !== 'object') continue;
    if (item.fileId) ids.add(item.fileId);
    stack.push(...Object.values(item).filter(v => v && typeof v === 'object'));
  }
  return ids;
}
function collectActiveAudioIds(workspaceState) {
  const active = new Set();
  for (const ex of [...(workspaceState?.exams || []), ...(workspaceState?.trash || [])]) {
    if (ex?.audio?.fileId) active.add(ex.audio.fileId);
    for (const p of ex?.passages || []) if (p?.audio?.fileId) active.add(p.audio.fileId);
    for (const q of ex?.questions || []) if (q?.audio?.fileId) active.add(q.audio.fileId);
  }
  return active;
}
function stripCorruptHistoryAudio(workspaceState, activeAudioIds, files) {
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const item of node) visit(item); return; }
    const aud = node.audio;
    if (aud && typeof aud === 'object' && aud.fileId && !activeAudioIds.has(aud.fileId)) {
      const uri = files[aud.fileId];
      if (typeof uri === 'string' && uri.toLowerCase().startsWith('data:audio/')) {
        const parsed = decodeDataUriHead(uri);
        const mimeOk = parsed && hasValidAudioMagicBytes(parsed.bytes, parsed.mime);
        const nameHint = aud.filename ? hasValidAudioMagicBytes(parsed?.bytes, aud.filename) : true;
        if (!mimeOk || !nameHint) delete node.audio;
      }
    }
    for (const val of Object.values(node)) if (val && typeof val === 'object') visit(val);
  };
  for (const ex of [...(workspaceState?.exams || []), ...(workspaceState?.trash || [])]) {
    for (const key of ['history', 'undo', 'redo']) visit(ex?.[key]);
  }
}

// Only declarative data is restored from backups. No HTML or code is executed.

const commitBeforeAction = new Set(['ai-check', 'approve-question', 'toggle-approve-question', 'approve-ready-questions', 'duplicate-question', 'quick-move-up', 'quick-move-down', 'quick-formula', 'quick-image', 'quick-table', 'quick-figure', 'quick-audio', 'exam-audio', 'insert-audio', 'set-mcq-answer', 'q-apply-independent', 'reverse-matrix', 'apply-block-patch', 'show-block-diff', 'undo', 'redo', 'view-student', 'view-teacher', 'export', 'export-html', 'print', 'save-local', 'backup', 'backup-local', 'save-to-bank', 'save-all-to-bank', 'exam-analytics', 'export-omr-student', 'export-omr-teacher', 'export-omr-pdf', 'matrix-fill-cell', 'matrix-fix-cell-points', 'matrix-sync-cell-yccd', 'q-equivalent', 'q-change-level', 'q-change-level-pick', 'q-generate-solution', 'q-cognitive-rubric', 'confirm-matrix-action', 'toggle-solution-edit', 'close-solution-edit', 'toggle-steps-edit', 'close-steps-edit', 'q-inline-edit', 'q-recheck', 'q-regenerate']);
async function openMatrixActionPreview(action, n, opts = {}) {
  const e = exam();
  const alignment = computeMatrixYccdAlignment(e);
  const qid = opts.questionId || n?.dataset?.id || selected;
  const q = qid ? qget(qid) : null;
  const cellId = opts.cellId || n?.dataset?.cellId || q?.cellId || '';
  const cell = alignment.cells.find(c => c.cellId === cellId) || (q ? alignment.cells.find(c => c.matchedQuestions.some(m => m.question.id === q.id)) : null);
  const slot = opts.slot || cell?.primarySlot || (q ? { slotId: q.slotId || '', cellId: q.cellId || '', ordinal: e.questions.indexOf(q), topic: q.topic || '', chapter: q.chapter || '', requirement: q.requirement || '', type: q.type || 'mcq', level: q.level || 0, points: q.points ?? 0.25 } : null);
  if (!slot) throw validationError('Không xác định được ô ma trận cho thao tác này.');
  let configFingerprint = '';
  if (!['fix-cell-points', 'sync-cell-yccd'].includes(action)) {
    await persist();
    const stData = await fetch('/api/status', { headers: db.workspaceHeaders() }).then(r => r.ok ? r.json() : null).catch(() => null);
    configFingerprint = stData?.config?.fingerprint || '';
    if (stData && stData.aiReadiness === false) {
      modal('Chưa có kết nối AI sẵn sàng', '<p>Hệ thống chưa có khóa hoặc kênh AI khả dụng để tạo bản xem trước. Thầy cô có thể mở Cài đặt AI để cấu hình hoặc tự nhập lời giải trên trang.</p>' + foot('<button type="button" data-action="close">Đóng</button><button type="button" class="primary" data-action="connections">Mở Cài đặt AI</button>'));
      return;
    }
    const hasConsent = Boolean(e.aiConsent || $('#ai-consent')?.checked || stData?.config?.fixedRouter?.workspaceAiConsent || opts.consentConfirmed);
    if (!hasConsent) {
      pendingMatrixAiConsent = { action, opts: { ...opts, questionId: q?.id || null, cellId, slot, consentConfirmed: true } };
      modal('Cho phép gửi câu hỏi tới Trợ lý AI?', `<p>Thao tác này gửi nội dung ${q ? 'Câu ' + (e.questions.indexOf(q) + 1) : 'ô ma trận đang chọn'} tới Trợ lý AI để tạo bản xem trước (chưa sửa đề cho đến khi thầy cô duyệt).</p><label class="consent"><input type="checkbox" id="matrix-action-consent-check" checked> Cho phép bật Trợ lý AI cho đề này và tạo bản xem trước</label>${foot('<button type="button" data-action="close">Để sau</button><button type="button" class="primary" data-action="confirm-matrix-ai-consent">✓ Cho phép &amp; tạo bản xem trước</button>')}`);
      return;
    }
    if (!e.aiConsent) {
      e.aiConsent = true;
      const aiChk = $('#ai-consent');
      if (aiChk && !aiChk.checked) aiChk.checked = true;
      await persist();
    }
    modal('Đang tạo bản xem trước…', '<p class="busy" role="status">Đang đối chiếu ma trận, YCCĐ và kiểm công thức qua kênh AI (chưa sửa đề)…</p>');
  }
  const draft = await buildMatrixActionDraft(mvpContext, {
    action,
    exam: e,
    questionId: q?.id || null,
    slot,
    targetLevel: opts.targetLevel,
    missingCount: opts.missingCount ?? cell?.missingCount ?? 1,
    questions: opts.questions || (cell ? cell.matchedQuestions.map(m => m.question) : q ? [q] : []),
    onTelemetry: t => { activeMatrixTelemetry = t; },
  }, { skipStatusCheck: false, configFingerprint });
  pendingMatrixDraft = draft;
  if (draft.telemetry) activeMatrixTelemetry = draft.telemetry;
  modal(draft.title, renderMatrixActionApprovalModalHTML(draft));
}
async function handleAction(a, n) {
  if (viewMode === 'teaching-tools' && await handleTeachingAction(a, n)) return;
  if (commitBeforeAction.has(a) && !flushEditor()) { toast('Gõ xong chữ đang nhập rồi thử lại.'); return; }
  if (['design-home', 'design-workspace', 'design-teaching-tools', 'library', 'question-bank', 'exam-analytics'].includes(a)) { activeRailNav = a; setActiveWorkspaceNav(a); }
  if (a === 'design-command') { openCommandPalette(); return; }
  if (a === 'design-home') { viewMode = 'home'; activeRailNav = 'design-home'; syncHomeUrl('home'); render(); return; }
  if (a === 'design-teaching-tools') { viewMode = 'teaching-tools'; activeRailNav = 'design-teaching-tools'; syncHomeUrl('teaching-tools'); render(); return; }
  if (a === 'design-workspace') {
    flushEditor();
    editingExplanationIds.clear(); editingStepsIds.clear();
    if (viewMode === 'workspace') {
      const previous = exam();
      const fresh = blank(previous?.subject || 'Toán', state.prefs, state.teacherProfile, previous?.grade);
      fresh.instructions = '';
      state.exams.push(fresh); state.current = fresh.id; selected = null; selection = null; teacher = false; pending = null;
      tab = 'outline'; alignmentCollapsed = true; alignmentForcedOpen = false;
      viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
      assistantOpen = false; outlineCollapsed = false; sidebarOpen = false;
      await persist(); render(); $('.workspace')?.classList.remove('focus-mode', 'outline-collapsed', 'mobile-ai-view'); $('aside.assistant')?.classList.remove('open'); return;
    }
    viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
    assistantOpen = false; outlineCollapsed = false; sidebarOpen = false;
    render(); $('.workspace')?.classList.remove('focus-mode', 'outline-collapsed', 'mobile-ai-view'); $('aside.assistant')?.classList.remove('open'); return;
  }
  if (await handleHomeAction(a, n, mvpContext)) return;
  const stayHome = new Set(['close', 'close-top-modal', 'open-proactive-center', 'open-new-campaign', 'open-new-reminder', 'design-teaching-tools', 'open-gdpt-presets', 'teaching-matrix-new', 'teaching-matrix-open', 'library', 'library-tab', 'library-select-all', 'library-batch-duplicate', 'library-batch-export', 'library-batch-delete', 'library-batch-restore', 'library-batch-purge', 'delete-exam', 'confirm-delete-exam', 'restore-trashed-exam', 'purge-trashed-exam', 'duplicate-exam', 'clone-exam-target', 'question-bank', 'save-to-bank', 'save-all-to-bank', 'delete-bank-item', 'load-more-bank', 'reset-bank-filters', 'exam-analytics', 'design-command', 'design-execute', 'new', 'backup', 'backup-local', 'import-backup', 'confirm-backup', 'community-exams', 'community-clone', 'community-source', 'share', 'copy-share', 'revoke-share', 'connections', 'refresh-providers-health', 'test-single-provider', 'pick-ollama-model', 'export', 'export-file', 'export-extended', 'export-tnmaker', 'export-pack', 'preview-variant', 'export-omr-student', 'export-omr-teacher', 'export-omr-pdf']);
  if (viewMode === 'home' && !stayHome.has(a) && !a.startsWith('home-') && !a.startsWith('proactive-') && !a.startsWith('er-')) {
    viewMode = 'workspace';
    syncHomeUrl('workspace');
    if (activeRailNav === 'design-home') activeRailNav = 'design-workspace';
    if (a === 'toggle-ai' || a === 'toggle-chat') {
      assistantOpen = true;
      render();
      $('.workspace')?.classList.remove('chat-hidden', 'focus-mode');
      document.querySelector('[data-action="show-editor"]')?.classList.remove('active');
      document.querySelector('.ux-view-tabs [data-action="toggle-ai"]')?.classList.add('active');
      return;
    }
    render();
  }
  if (handleCitationAction(a, n, mvpContext)) return; if (await handleStudioAction(a, n)) return; if (a !== 'menu' && !n?.closest?.('.floating-panel:not(.document-menu),.inline-math-panel,.composer-shell')) closeFloating(); if (await handleVipAction(a, n, mvpContext)) return; if (await handleWorkbenchAction(a, n)) return; if (await handleMVPAction(a, n)) return; const e = exam(); switch (a) {
    case 'close': if (allowAiSettingsClose(dialog)) dialog.close(); break;
    case 'close-top-modal': if (allowAiSettingsClose(dialogLayer2)) closeTopModal(); break;
    case 'new': showNew(); break;
    case 'create-sample': createExam(n.dataset.subject, true); break;
    case 'create-blank': { const s = $('#new-subject').value.trim(); if (!s) return toast('Nhập môn học.'); createExam(s, false, $('#new-grade').value || null); break; }
    case 'library': showLibrary(); break;
    case 'teaching-matrix-new': { const options = state.exams.map(target => `<div class="small-card library-meta"><div><b>${esc(target.title || 'Đề chưa đặt tên')}</b><p>${esc(target.subject || 'Môn học')} · Lớp ${esc(target.grade || '—')} · ${target.matrix?.length || 0} chủ đề</p></div>${button('teaching-matrix-open', 'Soạn ma trận', 'primary', `data-id="${esc(target.id)}"`)}</div>`).join(''); modal('Chọn đề để soạn ma trận', options || `<p class="hint">Chưa có đề để gắn ma trận. Tạo đề trước rồi quay lại đây.</p>${button('design-workspace', 'Bắt đầu soạn đề', 'primary')}`); break; }
    case 'teaching-matrix-open': { const target = state.exams.find(item => item.id === n.dataset.id); if (!target) { toast('Không tìm thấy đề này trong kho.'); break; } state.current = target.id; selected = null; selection = null; persist().catch(() => { }); dialog.close(); showMatrix(); break; }
    case 'library-open-preview':
    case 'open-exam': editingExplanationIds.clear(); editingStepsIds.clear(); state.current = n.dataset.id; selected = null; selection = null; alignmentCollapsed = true; alignmentForcedOpen = false; viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); dialog.close(); persist().catch(() => { }); render(); break;
    case 'save-conflict': {
      if (!db.hasStateConflict()) break;
      modal('Chọn bản đề để tiếp tục', `<p>Đề đã được lưu ở cửa sổ khác. Hãy chọn cách giữ trọn sửa đổi mà không mất chữ:</p><div class="wb-conflict-grid"><div class="wb-conflict-card"><b>1. Gộp tự động hai cửa sổ (Khuyên dùng)</b><p class="hint">Giữ cả câu thầy cô sửa ở cửa sổ này và câu đã sửa ở cửa sổ kia nếu khác câu nhau.</p></div><div class="wb-conflict-card"><b>2. Tách thành đề riêng trong kho</b><p class="hint">Lưu toàn bộ bản đang soạn ở cửa sổ này thành một đề độc lập bên cạnh bản kia.</p></div></div><div class="toolbar-row">${button('backup', 'Tải bản đang soạn (.json)')}</div>${foot(button('save-conflict-resolve', 'Mở bản đã lưu', '', 'data-mode="remote"') + button('save-conflict-resolve', 'Lưu đè bản đang soạn', '', 'data-mode="keep-exam"') + button('save-conflict-resolve', 'Lưu bản này thành đề riêng', '', 'data-mode="save-as-copy"') + button('save-conflict-resolve', 'Gộp sửa đổi cả 2 cửa sổ', 'primary', 'data-mode="merge-exam"'))}`);
      break;
    }
    case 'save-conflict-resolve': {
      if (!flushEditor()) break;
      const actionDialog = activeModalDialog();
      const buttons = [...(actionDialog?.querySelectorAll('[data-action="save-conflict-resolve"]') || [])];
      buttons.forEach(button => button.disabled = true);
      try {
        await saveChain.catch(() => { });
        state = normalizeLoadedState(await db.resolveStateConflict(n.dataset.mode, exam().id));
        editingExplanationIds.clear(); editingStepsIds.clear();
        selected = null; selection = null; pending = null;
        closeTopModal(); showSaveWarning(db.hasPendingWrites()); render();
        const msgs = { 'merge-exam': 'Đã gộp sửa đổi cả 2 cửa sổ an toàn.', 'save-as-copy': 'Đã lưu bản này thành đề riêng; bản kia được giữ nguyên.', 'keep-exam': 'Đã lưu đề đang soạn.', 'remote': 'Đã mở bản mới nhất.' };
        toast(msgs[n.dataset.mode] || 'Đã cập nhật bản đề.');
      } finally { buttons.forEach(button => button.disabled = false); }
      break;
    }
    case 'delete-exam': { const target = state.exams.find(x => x.id === n.dataset.id); modal('Chuyển đề vào thùng rác?', `<p>${esc(target.title)}</p><p class="hint">Đề sẽ nằm trong Thùng rác để khôi phục nếu cần. Thầy cô cũng có thể tải một bản sao trước.</p>${foot(button('backup', 'Tải bản sao') + button('confirm-delete-exam', 'Chuyển vào thùng rác', 'danger', `data-id="${target.id}"`))}`); break; }
    case 'confirm-delete-exam': { const victim = state.exams.find(x => x.id === n.dataset.id); if (victim) { state.trash = Array.isArray(state.trash) ? state.trash : []; state.trash.unshift({ ...clone(victim), deletedAt: Date.now() }); } state.exams = state.exams.filter(x => x.id !== n.dataset.id); if (!state.exams.length) state.exams.push(blank('Lịch sử', state.prefs, state.teacherProfile)); if (!state.exams.some(x => x.id === state.current)) state.current = state.exams[0].id; persist(); render(); await handleAction('library', n); break; }
    case 'tab': tab = ['outline', 'templates'].includes(n.dataset.tab) ? n.dataset.tab : 'outline'; render(); break;
    case 'select': selectQ(n.dataset.id); if (n.classList.contains('q-quick-btn') && !assistantOpen) setAssistantVisibility(true); document.dispatchEvent(new CustomEvent('question-selected')); refreshInline(); break;
    case 'jump-first-review': { const target = qget(n.dataset.id) || e.questions.find(q => q.check?.version === q.v && q.check.status === 'review') || e.questions.find(q => !isApproved(q)) || e.questions[0]; if (!target) return toast('Chưa có câu hỏi trong đề.'); selectQ(target.id, true); document.dispatchEvent(new CustomEvent('question-selected')); refreshInline(); const focusEl = document.querySelector(`#q-${CSS.escape(target.id)} .tiptap`) || document.querySelector(`#q-${CSS.escape(target.id)} textarea.stem`); focusEl?.focus?.(); break; }
    case 'toggle-ai': case 'toggle-chat': setAssistantVisibility(!assistantOpen); break;
    case 'show-editor': setAssistantVisibility(false); closeSidebarDrawer(); break;
    case 'collapse-outline':
    case 'toggle-left': {
      const workspace = $('.workspace'), sidebar = $('.sidebar');
      if (innerWidth > 1270) {
        outlineCollapsed = a === 'collapse-outline' || !outlineCollapsed;
        sidebarOpen = false;
      } else {
        outlineCollapsed = false;
        sidebarOpen = a !== 'collapse-outline' && !sidebar.classList.contains('open');
        if (sidebarOpen && innerWidth <= 760 && assistantOpen) setAssistantVisibility(false, { skipFocus: true });
      }
      workspace.classList.toggle('outline-collapsed', outlineCollapsed);
      sidebar.classList.toggle('open', sidebarOpen);
      syncMobileWorkspaceTabs();
      if (outlineCollapsed || a === 'collapse-outline') { const deskBtn = $('.document-outline-toggle:not([hidden])'); if (deskBtn && deskBtn.offsetParent !== null) deskBtn.focus(); else if (!sidebarOpen) document.querySelector('.ux-view-tabs [data-action="toggle-left"]')?.focus(); }
      break;
    }
    case 'view-student': teacher = false; editingExplanationIds.clear(); editingStepsIds.clear(); render(); break;
    case 'view-teacher': teacher = true; render(); break;
    case 'toggle-web-admin-header': change('Bật/tắt tiêu đề hành chính trên web', target => { target.layout = { ...(target.layout || {}), showAdminHeaderOnWeb: !target.layout?.showAdminHeaderOnWeb }; }); break;
    case 'metadata': showMetadata(); break;
    case 'question-meta': showQuestionMeta(n.dataset.id || selected); break;
    case 'set-mcq-answer': { const qid = n.dataset.id, idx = Number(n.dataset.index), targetQ = qget(qid); if (!targetQ || targetQ.answer === idx && targetQ.answerKnown !== false) break; change('Đổi đáp án lưu Câu ' + (e.questions.indexOf(targetQ) + 1), target => { setQuestionMcqAnswer(target, qid, idx); check(target, targetQ); }, { renderPage: false }); refreshInline(); toast('Đã đổi đáp án lưu. Cần đối chiếu lại lời giải trước khi duyệt.'); break; }
    case 'exam-audio': showAudioModal({ scope: 'exam' }); break;
    case 'insert-audio': case 'quick-audio': showAudioModal({ scope: 'question', questionId: n.dataset.id || selected }); break;
    case 'remove-audio': { const scope = n.dataset.scope || 'question', qid = n.dataset.id || selected; change('Xóa Audio nghe', target => { if (scope === 'exam') { delete target.audio; if (Array.isArray(target.passages)) target.passages = target.passages.filter(p => p?.id !== 'exam-listening'); } else { const q = target.questions.find(x => x.id === qid); if (q) delete q.audio; } }); dialog.close(); toast('Đã xóa tệp Audio nghe.'); break; }
    case 'add-question': { const q = { id: uid(), v: 1, type: 'mcq', stem: '', options: ['', '', '', ''], answer: null, answerKnown: false, truthValues: [], explanation: '', topic: e.matrix[0]?.topic || 'Chủ đề mới', level: 0, source: null, check: null }; change('Thêm câu hỏi', e => { e.questions.push(q); check(e, q); }); selectQ(q.id); break; }
    case 'duplicate-question': { const qid = n.dataset.id || selected; let copy = null; change('Nhân bản câu hỏi', target => { copy = duplicateQuestionInExam(target, qid); if (copy) check(target, copy); }); if (copy) { selectQ(copy.id); refreshInline(); toast('Đã nhân bản câu hỏi.'); } break; }
    case 'toggle-approve-question': { const q = qget(n.dataset.id || selected); if (!q) return toast('Chọn câu cần duyệt.'); let approvedNow = false; change('Đổi trạng thái duyệt câu ' + (e.questions.indexOf(q) + 1), target => { approvedNow = toggleQuestionApprovalInExam(target, target.questions.find(x => x.id === q.id)); }, { renderPage: false }); refreshInline(); toast(approvedNow ? 'Đã đánh dấu duyệt câu.' : 'Đã đưa câu về chờ rà soát.'); break; }
    case 'delete-question': { const id = n.dataset.id; modal('Xóa câu hỏi?', `<p class="hint">Câu sẽ được bỏ khỏi trang đề và số đếm ma trận. Có thể hoàn tác.</p>${foot(button('confirm-delete-question', 'Xóa câu', 'danger', `data-id="${id}"`))}`); break; }
    case 'confirm-delete-question': change('Xóa câu hỏi', e => { e.questions = e.questions.filter(q => q.id !== n.dataset.id); }); dialog.close(); break;
    case 'move-up': case 'move-down': { const i = e.questions.findIndex(q => q.id === n.dataset.id), j = i + (a === 'move-up' ? -1 : 1); if (j < 0 || j >= e.questions.length) return; change('Đổi thứ tự câu', e => { [e.questions[i], e.questions[j]] = [e.questions[j], e.questions[i]]; }); showQuestionMeta(n.dataset.id); break; }
    case 'quick-move-up': case 'quick-move-down': { const qid = n.dataset.id || selected; let moved = false; change('Đổi thứ tự câu', target => { moved = moveQuestionInExam(target, qid, a === 'quick-move-up' ? -1 : 1); }); if (moved) selectQ(qid); break; }
    case 'matrix': showMatrix(); break;
    case 'open-matrix-file': {
      await openMatrixSynthesis(mvpContext, { manual: true });
      const filePanel = document.querySelector('.matrix-chat-session .matrix-file-import');
      if (filePanel) filePanel.open = true;
      else toast('Hãy hoàn tất hoặc đóng lượt soạn đang mở trước khi đọc ma trận mới.');
      break;
    }
    case 'reverse-matrix': {
      n.disabled = true;
      try {
        await persist();
        const res = await requestReverseMatrix(e);
        const host = $('#matrix-reverse-warnings-host'), tbody = $('#matrix-rows'), mForm = $('#matrix-form');
        if (!tbody || !mForm) break;
        if (host) host.innerHTML = reverseMatrixWarningBannerHTML(res);
        const { counts: revCounts } = computeMatrixRowActuals(res.matrix, e.questions);
        tbody.innerHTML = res.matrix.map((r, idx) => matrixRow(r.topic, r.targets, revCounts[idx] || [0, 0, 0, 0], idx, r, res)).join('');
        const confirmBox = $('#matrix-confirm');
        if (confirmBox) confirmBox.checked = false;
        updateMatrixSummary(mForm);
        toast(res.warnings?.length ? 'Đã lập ma trận từ đề · có cảnh báo cần rà lại ở bảng trên.' : 'Đã lập ma trận ngược từ ' + res.totalQuestions + ' câu của đề.');
        const dlgBody = mForm.closest('.modal-body');
        if (dlgBody) dlgBody.scrollTop = 0;
        if (host && host.innerHTML.trim()) host.scrollIntoView?.({ block: 'start', behavior: 'auto' });
      } finally { if (n.isConnected) n.disabled = false; }
      break;
    }
    case 'matrix-add': $('#matrix-rows').insertAdjacentHTML('beforeend', matrixRow('', [0, 0, 0, 0], [0, 0, 0, 0], $('#matrix-rows').children.length)); updateMatrixSummary($('#matrix-form')); break;
    case 'matrix-rebalance': {
      const form = $('#matrix-form'), tbody = $('#matrix-rows');
      if (!form || !tbody) break;
      const rawRows = [...form.querySelectorAll('[data-matrix-row]')].map(r => {
        const pt = r.querySelector('[name=matrix-points]')?.value;
        const parsedPt = parseMatrixPointInput(pt);
        const lvlInputs = [...r.querySelectorAll('[name=matrix-level-points]')];
        const lvlVals = lvlInputs.map(x => {
          const p = parseMatrixPointInput(x.value);
          return p.empty || !Number.isFinite(p.value) ? null : p.value;
        });
        const grp = r.dataset.choiceGroup?.trim();
        return {
          topic: (r.querySelector('.topic')?.value || '').trim() || 'Chủ đề',
          type: r.querySelector('[name=matrix-type]')?.value || 'mcq',
          ...(grp ? { choiceGroup: grp } : {}),
          ...(!lvlInputs.length && !parsedPt.empty && Number.isFinite(parsedPt.value) ? { points: parsedPt.value } : {}),
          ...(lvlInputs.length ? { pointsByLevel: lvlVals } : {}),
          targets: [...r.querySelectorAll('[data-matrix-target]')].map(x => Math.max(0, Number(x.value) || 0)),
        };
      });
      const balanced = rebalanceMatrixRowsToTen(rawRows);
      const { counts: balCounts } = computeMatrixRowActuals(balanced, e.questions);
      const revReport = getReverseMatrixReport(e.id, e.revision);
      tbody.innerHTML = balanced.map((r, idx) => matrixRow(r.topic, r.targets, balCounts[idx] || [0, 0, 0, 0], idx, r, revReport)).join('');
      updateMatrixSummary(form);
      toast('Đã phân bổ lại điểm ma trận về đúng 10,00đ.');
      break;
    }
    case 'matrix-remove': n.closest('tr').remove(); updateMatrixSummary($('#matrix-form')); break;
    case 'matrix-cycle-group': { const tr = n.closest('tr'); if (!tr) break; const order = ['', 'Tự chọn A', 'Tự chọn B']; const cur = tr.dataset.choiceGroup || ''; const next = order.includes(cur) ? order[(order.indexOf(cur) + 1) % order.length] : ''; if (next) tr.dataset.choiceGroup = next; else delete tr.dataset.choiceGroup; const meta = tr.querySelector('.matrix-topic-meta'); if (meta) meta.innerHTML = `${next ? `<span class="pill matrix-group-pill">${esc(next)}</span>` : ''}<button type="button" class="matrix-group-toggle tiny-btn" data-action="matrix-cycle-group" title="Gắn hoặc đổi nhánh tự chọn">${next ? 'Đổi nhánh' : '+ Nhánh'}</button>`; updateMatrixSummary($('#matrix-form')); break; }
    case 'matrix-export': download('Ma-tran.json', JSON.stringify(e.matrix, null, 2), 'application/json'); break;
    case 'matrix-import': chooseFile('.json', async f => { let rows; try { rows = JSON.parse(await f.text()); validateMatrixRows(rows); } catch { throw Error('Không đọc được bản sao ma trận. Hãy chọn bản sao do ứng dụng xuất. Nếu dùng Word, Excel, PDF hoặc ảnh, chọn Đọc ma trận từ tệp.'); } change('Nhập ma trận (chưa xác nhận)', e => { e.matrix = rows.map(r => ({ topic: r.topic.trim(), targets: r.targets, ...(r.type ? { type: r.type } : {}), ...(r.choiceGroup ? { choiceGroup: r.choiceGroup } : {}), ...(r.pointsQ4 != null ? { pointsQ4: r.pointsQ4 } : {}), ...(r.pointsByLevelQ4 ? { pointsByLevelQ4: r.pointsByLevelQ4 } : {}), ...(r.points != null ? { points: r.points } : {}), ...(r.pointsByLevel ? { pointsByLevel: r.pointsByLevel } : {}), ...(r.type === 'truefalse' && Array.isArray(r.subLevels || r.statementLevels) ? { subLevels: r.subLevels || r.statementLevels } : {}), ...(r.type === 'truefalse' && ['uniform', 'cv7991_graduated'].includes(r.scoringMode) ? { scoringMode: r.scoringMode } : {}) })); e.matrixConfirmed = false; }); showMatrix(); }); break;
    case 'replace': showReplace(); break;
    case 'sample-suggestion': if (!e.sample) { toast('Gợi ý dựng sẵn chỉ dùng cho đề mẫu. Hãy sửa tay hoặc dùng “Đổi thành: …”.'); return; } showReplace(true); break;
    case 'preview-replace': previewReplace($('#replacement').value); break;
    case 'apply-replace': {
      const p = pending;
      flushEditor();
      editingExplanationIds.clear(); editingStepsIds.clear();
      const q = qget(p?.id);
      if (p?.type !== 'replace' || p.examId !== e.id || !q || q.v !== p.version || q.stem.slice(p.start, p.end) !== p.text) {
        toast('Đề xuất đã cũ. Chọn lại câu để sửa.'); break;
      }
      const rich = q.richDoc ? reconcileEditorRich(q.richDoc, q.stem, p.next) : null;
      if (q.richDoc && !rich) throw Error('Chưa thể giữ định dạng của câu. Mở lại đề rồi chọn đoạn cần sửa.');
      change('Sửa vùng chọn của câu ' + (e.questions.indexOf(q) + 1), () => {
        q.stem = p.next;
        if (rich) q.richDoc = rich;
        q.runs = null;
        if (q.rule && !q.rule.startsWith('math-')) { q.dataLinked = true; q.rule = null; }
        touch(q); check(exam(), q);
      });
      selection = null; pending = null; dialog.close(); break;
    }
    case 'data': showData(); break;
    case 'apply-data': { const p = pending; flushEditor(); if (p?.type !== 'data' || p.examId !== e.id || p.revision !== e.revision) return toast('Dữ liệu đề đã đổi. Vui lòng xem lại ảnh hưởng.'); change('Cập nhật dữ kiện, bảng, biểu đồ & trạng thái câu', e => Object.assign(e, p.update)); pending = null; n.disabled = true; try { await saveChain; dialog.close(); } catch (error) { toast('Chưa đồng bộ dữ kiện. ' + error.message); } break; }
    case 'check-one': runCheck(n.dataset.id || selected); break;
    case 'check-all': change('Rà soát toàn đề', e => e.questions.forEach(q => check(e, q))); modal('Kết quả rà soát', `<p class="hint">Kiểm tra cấu trúc và phép tính của câu có liên kết bảng. Đây là rà soát tại máy; dùng nút giải lại bằng AI trong trợ lý để kiểm tra nội dung.</p>${e.questions.map((q, i) => `<div class="small-card"><b>Câu ${i + 1} · ${statusText(q)}</b><p>${esc(q.check.problems.join(' ') || q.check.evidence)}</p>${button('review', 'Xem căn cứ', '', `data-id="${q.id}"`)}</div>`).join('')}`); break;
    case 'review': showReview(n.dataset.id || selected); break;
    case 'repair-preview': showRepair(n.dataset.id); break;
    case 'apply-repair': { const p = pending, q = qget(p?.id); if (p?.type !== 'repair' || !q || q.v !== p.version) return toast('Đề xuất đã cũ. Kiểm tra lại bản hiện tại.'); change('Sửa đáp án & kiểm tra lại câu ' + (e.questions.indexOf(q) + 1), () => { q.answer = p.answer; q.answerKnown = true; q.options = p.options; q.explanation = p.explanation; touch(q); check(e, q); }); pending = null; showReview(q.id); break; }
    case 'approve-question': { const q = qget(n.dataset.id); if (!q || n.dataset.version && q.v !== Number(n.dataset.version)) throw Error('Câu đã đổi phiên bản; mở lại để duyệt.'); change('Giáo viên duyệt câu ' + (e.questions.indexOf(q) + 1), () => { approveQuestion(q); if (q.answerReview?.version === q.v) check(e, q); }); dialog.close(); break; }
    case 'undo': if (undo(e)) { selection = null; persist().catch(() => { }); render(); toast('Đã hoàn tác cả phần liên quan'); } break;
    case 'redo': if (redo(e)) { selection = null; persist().catch(() => { }); render(); toast('Đã làm lại thay đổi'); } break;
    case 'solution-view-mode': {
      flushEditor();
      const qid = n.dataset.id, mode = n.dataset.mode === 'steps' ? 'steps' : 'short';
      if (!qid) break;
      solutionModeById.set(qid, mode);
      const card = document.querySelector(`[data-q="${CSS.escape(qid)}"]`);
      const area = card?.querySelector('.answer-area');
      if (area) {
        area.dataset.solutionMode = mode;
        area.querySelectorAll('.solution-mode-btn').forEach(btn => {
          const active = btn.dataset.mode === mode;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', String(active));
        });
        const shortPane = area.querySelector('.solution-short-pane');
        const stepsPane = area.querySelector('.solution-steps-pane');
        if (shortPane) shortPane.hidden = mode === 'steps';
        if (stepsPane) stepsPane.hidden = mode !== 'steps';
        if (mode === 'steps' && editingStepsIds.has(qid)) openRichEditorField(qid, 'solutionSteps');
        else if (mode === 'short' && editingExplanationIds.has(qid)) openRichEditorField(qid, 'explanation');
      }
      break;
    }
    case 'source': await showSource(n.dataset.doc, n.dataset.id, Number(n.dataset.page) || 0, n.dataset.quote || ''); break;
    case 'source-jump-page': {
      if (!activeSourceViewer) break;
      const nextPage = Math.max(1, Number(n.dataset.page) || 1);
      await showSource(activeSourceViewer.docId, activeSourceViewer.qid, nextPage, activeSourceViewer.quote);
      break;
    }
    case 'source-reattach': {
      await showSource('', n.dataset.id || activeSourceViewer?.qid || '', 0, '', { forceAttach: true });
      break;
    }
    case 'import-doc': showImport(); break;
    case 'download-original': { const d = e.docs.find(d => d.id === n.dataset.doc), url = await db.get('file:' + d.fileId); const link = document.createElement('a'); link.href = url; link.download = d.name; link.click(); break; }
    case 'memory': showMemory(); break;
    case 'delete-pref': state.prefs = state.prefs.filter(p => p.id !== n.dataset.id); persist(); render(); showMemory(); break;
    case 'edit-pref': { const p = state.prefs.find(p => p.id === n.dataset.id); const st = p?.scopeType || 'all'; modal('Xem và xác nhận yêu cầu', `<form id="pref-edit-form" data-id="${p.id}"><label>Nội dung yêu cầu</label><textarea name="text" rows="4" required maxlength="500">${esc(p.text)}</textarea><div class="grid3"><div><label>Phạm vi</label><select name="scopeType"><option value="all" ${st === 'all' ? 'selected' : ''}>Mọi môn &amp; mọi lớp</option><option value="subject" ${st === 'subject' ? 'selected' : ''}>Theo môn</option><option value="subject_grade" ${st === 'subject_grade' ? 'selected' : ''}>Đúng môn &amp; lớp</option></select></div><div><label>Môn</label><input name="subject" value="${esc(p.subject || e.subject || '')}" maxlength="80"></div><div><label>Lớp</label><input name="grade" value="${esc(p.grade || e.grade || '')}" maxlength="40"></div></div><p class="hint">Áp dụng đúng phạm vi môn/lớp cho các đề tạo sau.</p>${foot('<button type="submit" class="primary">Xác nhận yêu cầu mới</button>')}</form>`); break; }
    case 'apply-prefs-current': change('Áp dụng yêu cầu đã xác nhận theo phạm vi', e => { e.appliedPrefs = clone(filterPrefsForExam(state.prefs, e.subject, e.grade)); e.questions.forEach(q => check(e, q)); }); showMemory(); break;
    case 'quotes': showQuotes(); break;
    case 'add-variant': showAddVariant(); break;
    case 'web-search': modal('Tìm các bản trên web', '<div class="alert">Chưa bật tìm nguồn trên web trên máy. Chưa có truy vấn nào được gửi hoặc kết quả nào được tìm.</div><p class="hint">Thầy cô có thể tự tra cứu và dán bản tìm được kèm địa chỉ nguồn để đối chiếu ngay tại máy. Khi nối dịch vụ tìm kiếm, kết quả cần có URL, vị trí và nội dung truy cập được; không tự dùng làm ngữ liệu trước khi thầy cô chọn.</p>' + foot(button('add-variant', 'Nhập bản đã tìm được', 'primary'))); break;
    case 'choose-variant': {
      const v = e.quote.versions.find(v => v.id === n.dataset.id);
      if (!v) return toast('Bản ngữ liệu đã đổi. Mở lại danh sách để chọn.');
      pending = { type: 'quote', examId: e.id, id: v.id, revision: e.revision };
      modal('Chọn bản ngữ liệu dùng trong đề', `<div class="diff"><del>${esc(e.quote.text)}</del><ins>${diffText(e.quote.text, v.text)}</ins></div><p class="hint">Cập nhật ngữ liệu và đánh dấu các câu đọc hiểu liên quan cần kiểm tra lại. Không đổi phương án hoặc tự kết luận dị bản nào sai.</p>${foot(button('apply-quote', 'Xác nhận bản dùng', 'primary'))}`);
      break;
    }
    case 'apply-quote': {
      const p = pending;
      if (p?.type !== 'quote' || p.examId !== e.id || p.revision !== e.revision) return toast('Đề đã thay đổi, chọn lại bản.');
      const v = e.quote.versions.find(v => v.id === p.id);
      if (!v) return toast('Bản ngữ liệu đã đổi. Mở lại danh sách để chọn.');
      const page = v.docId && Number.isInteger(v.page) && v.page > 0 ? v.page : null;
      change('Giáo viên chọn bản ngữ liệu', e => {
        e.quote.text = v.text;
        e.quote.chosen = v.id;
        e.questions.filter(q => q.quote).forEach(q => {
          const prevVersion = q.v;
          if (Array.isArray(q.evidence) && q.evidence.length) {
            q.evidence = q.evidence.map(ev => ({
              ...ev,
              stale: true,
              staleReason: 'quote_variant_changed',
              questionVersion: ev.questionVersion ?? prevVersion,
            }));
          }
          touch(q);
          q.source = { docId: v.docId || null, location: v.location || v.url || 'Bản nhập tay', ...(page ? { page } : {}) };
          check(e, q);
        });
      });
      pending = null;
      showQuotes();
      break;
    }
    case 'history':
      if (n?.classList?.contains('saved') && db.hasStateConflict()) { await handleAction('save-conflict', n); break; }
      showHistory();
      break;
    case 'rename-history': { const h = e.history.find(x => x.id === n.dataset.id); if (!h) break; modal('Đặt tên mốc lịch sử', `<form id="history-rename-form" data-id="${esc(h.id)}"><label>Tên mốc (Bản đề ${h.revision})</label><input name="label" value="${esc(h.label)}" required maxlength="140">${foot(button('history', 'Quay lại') + '<button type="submit" class="primary">Lưu tên mốc</button>')}</form>`); break; }
    case 'restore': { const h = e.history.find(h => h.id === n.dataset.id); pending = { type: 'restore', id: h.id }; modal('Xem bản đề ' + h.revision, `<h3>${esc(h.state.title)}</h3><p class="hint">${esc(h.label)} · ${date(h.at)}</p>${h.state.questions.map((q, i) => `<div class="small-card"><b>Câu ${i + 1} · v${q.v}</b><div class="read-formula">${richTextHTML(q.stem)}</div></div>`).join('')}${foot(button('apply-restore', 'Khôi phục bản này', 'primary'))}`); break; }
    case 'apply-restore': { const h = e.history.find(h => h.id === pending?.id); if (!h) return; change('Khôi phục bản đề ' + h.revision, target => { const next = clone(h.state); for (const k of Object.keys(target)) { if (k !== 'history' && k !== 'undo' && k !== 'redo' && !(k in next)) delete target[k]; } Object.assign(target, next); }); selection = null; pending = null; dialog.close(); break; }
    case 'export': showExport(); break;
    case 'export-html': { const t = n.dataset.teacher === 'true'; download(safeName(e.title) + (t ? ' — Giao-vien' : ' — Hoc-sinh') + '.html', exportHTML(e, t), 'text/html;charset=utf-8'); break; }
    case 'print': { const win = window.open('about:blank', '_blank'); if (!win) return toast('Cho phép mở cửa sổ để xem bản in.'); win.document.write(exportHTML(e, n.dataset.teacher === 'true')); win.document.close(); break; }
    case 'backup': await backup(); break;
    case 'backup-local': await backup(true); break;
    case 'save-local': await saveLocal({ type: 'exam', exam: e, teacher: n.dataset.teacher === 'true' }); break;
    case 'import-backup':
      chooseFile('.json', async file => {
        if (!file || file.size === 0) throw Error('Tệp bản sao đang rỗng (0 byte). Hãy chọn bản sao .json hợp lệ đã tải từ ứng dụng.');
        if (file.size > 150 * 1024 * 1024) throw Error('Bản sao quá lớn.');
        const content = await file.text();
        let backup;
        try { backup = JSON.parse(content); }
        catch { throw Error('Ứng dụng không đọc được tệp này. Hãy chọn bản sao đã tải từ ứng dụng.'); }
        await saveChain;
        const preview = await db.previewRestore(backup);
        pending = { type: 'backup', data: backup, revision: preview.revision };
        const isMergeBatch = preview.mode === 'merge_batch';
        const examCount = preview.examCount ?? preview.exams ?? 0;
        const fileCount = preview.fileCount ?? preview.files ?? 0;
        const duplicateNote = isMergeBatch && Array.isArray(preview.duplicateTitles) && preview.duplicateTitles.length ? `<p>Có ${preview.duplicateTitles.length} đề trùng tên sẽ được ghép thêm thành bản riêng trong kho hiện tại.</p>` : '';
        const modalTitle = isMergeBatch ? 'Ghép đề vào kho hiện tại' : 'Khôi phục bản sao dữ liệu';
        const summaryHTML = isMergeBatch
          ? `<p>Đã kiểm tệp lô: ${examCount} đề và ${fileCount} tệp đính kèm.</p>${duplicateNote}`
          : `<p>Đã kiểm bản sao: ${preview.exams ?? preview.examCount ?? 0} đề, ${preview.files ?? preview.fileCount ?? 0} tệp và ${preview.prefs ?? 0} yêu cầu đã xác nhận.</p>`;
        const alertHTML = isMergeBatch
          ? `<div class="alert">Ghép đề vào kho hiện tại và giữ nguyên các đề đang có. Khóa AI, tài khoản, liên kết chia sẻ và tác vụ AI cũ không bị thay đổi.</div>`
          : `<div class="alert">Thay các đề trong tài khoản hiện tại bằng bản sao này, gồm lịch sử và hoàn tác. Hãy tải bản sao hiện tại nếu cần giữ lại. Khóa AI, tài khoản, liên kết chia sẻ và tác vụ AI cũ không được khôi phục từ bản sao.</div>`;
        const confirmLabel = isMergeBatch ? 'Ghép đề vào kho hiện tại' : 'Khôi phục kho này';
        modal(modalTitle, `${summaryHTML}${preview.questionBank ? `<p>Có ${preview.questionBank} câu hỏi trong Ngân hàng câu hỏi.</p>` : ''}${preview.curriculumSources ? `<p>Có ${preview.curriculumSources} học liệu cá nhân. Học liệu mới trong kho đích cần được xác nhận lại quyền trước khi dùng cho AI.</p>` : ''}${preview.matrixTemplates ? `<p>Có ${preview.matrixTemplates} mẫu ma trận cá nhân.</p>` : ''}${alertHTML}${foot(button('backup', 'Tải bản sao hiện tại') + button('confirm-backup', confirmLabel, 'primary'))}`);
      });
      break;
    case 'confirm-backup': {
      const backup = pending;
      if (backup?.type !== 'backup' || n.disabled) return;
      n.disabled = true;
      try {
        await saveChain;
        if (pending !== backup || !n.isConnected || !dialog.open) return;
        const result = await db.restoreBackup(backup.data, backup.revision);
        pending = null;
        dialog.close();
        if (result.cacheWarning) toast(result.cacheWarning);
        location.reload();
      } finally { if (n.isConnected) n.disabled = false; }
      break;
    }
    case 'connections': showConnections(); break;
    case 'extract': await showExtract(); break;
    case 'gdpt-apply-workspace': {
      const built = buildExamMatrixFromPreset(n.dataset.presetId);
      if (!built) throw Error('Không tìm thấy mẫu ma trận GDPT 2018.');
      const target = blank(built.preset.subject, state.prefs, state.teacherProfile);
      Object.assign(target, {
        title: built.preset.title,
        grade: built.preset.grade,
        minutes: built.preset.minutes,
        matrix: built.matrix,
        matrixConfirmed: true,
        matrixMeta: built.matrixMeta,
        generationRequest: `Soạn đề theo mẫu ${built.preset.title}`,
      });
      state.exams.push(target); state.current = target.id; selected = null; selection = null;
      viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
      alignmentForcedOpen = true; alignmentCollapsed = false;
      await persist(); render();
      toast(`Đã mở mẫu “${built.preset.title}” trên Bàn soạn.`);
      break;
    }
    case 'gdpt-open-in-tools': {
      state.teachingMatrices = Array.isArray(state.teachingMatrices) ? state.teachingMatrices : [];
      let model = state.teachingMatrices.find(m => m.gdptPresetId === n.dataset.presetId);
      if (!model) {
        model = buildTeachingMatrixModelFromPreset(n.dataset.presetId, state.teacherProfile);
        if (!model) throw Error('Không tìm thấy mẫu ma trận GDPT 2018.');
        state.teachingMatrices.push(model);
        await persist();
      }
      viewMode = 'teaching-tools'; activeRailNav = 'design-teaching-tools'; syncHomeUrl('teaching-tools');
      await handleTeachingAction('tm-open', { dataset: { id: model.id } });
      break;
    }
    case 'gdpt-generate-active-multi': {
      const model = (state.teachingMatrices || []).find(m => m.id === n.dataset.tmId);
      if (!model) throw Error('Không tìm thấy ma trận 2 hướng đang mở.');
      const genRows = generationRows(model);
      validateMatrixRows(genRows);
      await generateExamFromTeachingModel({ ...clone(model), generationMatrix: genRows }, { startAuto: true });
      break;
    }
    case 'toggle-alignment-panel': {
      alignmentCollapsed = !alignmentCollapsed;
      alignmentForcedOpen = true;
      render();
      break;
    }
    case 'design-alignment': {
      mvpContext.openAlignmentPanel();
      break;
    }
    case 'open-gdpt-presets': {
      resetTeachingActiveMatrix();
      viewMode = 'teaching-tools'; activeRailNav = 'design-teaching-tools'; syncHomeUrl('teaching-tools'); render();
      setTimeout(() => document.getElementById('gdpt-2018-presets')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 20);
      break;
    }
    case 'matrix-fill-cell': {
      await openMatrixActionPreview('fill-cell', n);
      break;
    }
    case 'matrix-fix-cell-points': {
      await openMatrixActionPreview('fix-cell-points', n);
      break;
    }
    case 'matrix-sync-cell-yccd': {
      await openMatrixActionPreview('sync-cell-yccd', n);
      break;
    }
    case 'q-equivalent': {
      await openMatrixActionPreview('equivalent-question', n, { questionId: n.dataset.id || selected });
      break;
    }
    case 'q-inline-edit': {
      const qid = n.dataset.id || selected, q = qget(qid);
      if (!q) throw Error('Không tìm thấy câu hỏi cần sửa.');
      selectQ(qid);
      openInlineQuestionEditModal(q, e.questions.indexOf(q));
      break;
    }
    case 'q-recheck': {
      const qid = n.dataset.id || selected;
      if (!qget(qid)) throw Error('Không tìm thấy câu hỏi cần kiểm lại.');
      selectQ(qid);
      await handleAction('ai-check', n);
      break;
    }
    case 'q-regenerate': {
      const qid = n.dataset.id || selected;
      if (!qget(qid)) throw Error('Không tìm thấy câu hỏi cần sinh lại.');
      selectQ(qid);
      await openMatrixActionPreview('regenerate-question', n, { questionId: qid });
      break;
    }
    case 'toggle-solution-edit': {
      const qid = n.dataset.id || selected;
      if (!qget(qid)) break;
      solutionModeById.set(qid, 'short');
      editingExplanationIds.add(qid);
      selectQ(qid);
      render();
      openRichEditorField(qid, 'explanation');
      requestAnimationFrame(() => { if (!document.activeElement?.closest?.('.tiptap')) openRichEditorField(qid, 'explanation'); });
      break;
    }
    case 'close-solution-edit': {
      const qid = n.dataset.id || selected;
      if (!qid) break;
      editingExplanationIds.delete(qid);
      render();
      break;
    }
    case 'toggle-steps-edit': {
      const qid = n.dataset.id || selected;
      if (!qget(qid)) break;
      solutionModeById.set(qid, 'steps');
      editingStepsIds.add(qid);
      selectQ(qid);
      render();
      openRichEditorField(qid, 'solutionSteps');
      requestAnimationFrame(() => { if (!document.activeElement?.closest?.('.tiptap')) openRichEditorField(qid, 'solutionSteps'); });
      break;
    }
    case 'close-steps-edit': {
      const qid = n.dataset.id || selected;
      if (!qid) break;
      editingStepsIds.delete(qid);
      render();
      break;
    }
    case 'q-generate-solution': {
      await openMatrixActionPreview('generate-solution', n, { questionId: n.dataset.id || selected });
      break;
    }
    case 'q-change-level': {
      const qid = n.dataset.id || selected, q = qget(qid);
      if (!q) throw validationError('Chọn một câu hỏi để đổi mức nhận thức.');
      if (n.dataset.targetLevel != null && n.dataset.targetLevel !== '') {
        await openMatrixActionPreview('change-level', n, { questionId: qid, targetLevel: Number(n.dataset.targetLevel) });
        break;
      }
      const idx = e.questions.indexOf(q) + 1;
      modal(`Đổi mức nhận thức · Câu ${idx}`, `<p>Mức hiện tại: <b>${esc(LEVELS[q.level] || 'Nhận biết')}</b>. Chọn mức đích để AI tạo bản xem trước và giữ công thức toán:</p><div class="alignment-quick-presets">${LEVELS.map((lbl, lvl) => `<button type="button" class="alignment-preset-pill${lvl === q.level ? ' primary' : ''}" data-action="q-change-level-pick" data-id="${esc(q.id)}" data-cell-id="${esc(n.dataset.cellId || q.cellId || '')}" data-target-level="${lvl}">${esc(lbl)}${lvl === q.level ? ' (hiện tại)' : ''}</button>`).join('')}</div>${foot('<button type="button" data-action="close">Hủy</button>')}`);
      break;
    }
    case 'q-change-level-pick': {
      await openMatrixActionPreview('change-level', n, { questionId: n.dataset.id, targetLevel: Number(n.dataset.targetLevel) });
      break;
    }
    case 'confirm-matrix-ai-consent': {
      if (!pendingMatrixAiConsent) throw validationError('Yêu cầu xác nhận đã hết hiệu lực. Hãy chọn lại thao tác trên câu hỏi.');
      const chk = document.getElementById('matrix-action-consent-check');
      if (chk && !chk.checked) throw validationError('Đánh dấu cho phép trước khi gửi tới Trợ lý AI.');
      const saved = pendingMatrixAiConsent;
      pendingMatrixAiConsent = null;
      e.aiConsent = true;
      const aiChk = $('#ai-consent');
      if (aiChk) aiChk.checked = true;
      await persist();
      await openMatrixActionPreview(saved.action, null, saved.opts);
      break;
    }
    case 'cancel-matrix-action': {
      pendingMatrixDraft = null;
      dialog.close();
      toast('Đã hủy đề xuất. Các câu trong đề được giữ nguyên.');
      break;
    }
    case 'confirm-matrix-action': {
      if (!pendingMatrixDraft || (n.dataset.draftId && pendingMatrixDraft.draftId !== n.dataset.draftId)) {
        throw validationError('Bản xem trước đã hết hiệu lực. Hãy tạo lại đề xuất mới.');
      }
      n.disabled = true;
      try {
        await applyApprovedMatrixAction(mvpContext, pendingMatrixDraft);
        pendingMatrixDraft = null;
        dialog.close();
        render();
        toast('Đã duyệt và áp dụng thay đổi lên đề.');
      } finally { if (n.isConnected) n.disabled = false; }
      break;
    }
    case 'preflight-jump-question': {
      const qid = n.dataset.id || '', ordinal = Number(n.dataset.ordinal || 0), target = (n.dataset.target || '').toLowerCase();
      const targetQ = (qid && qget(qid)) || (ordinal >= 1 && e.questions[ordinal - 1]) || null;
      const resolvedId = targetQ?.id || qid;
      if (!resolvedId) throw validationError('Không tìm thấy câu hỏi cần sửa trong đề.');
      modalReturnFocus = null; layer2ReturnFocus = null;
      if (dialogLayer2?.open) dialogLayer2.close();
      if (dialog?.open) dialog.close();
      if (viewMode !== 'workspace') { viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); }
      if (['answer', 'explanation', 'rubric', 'source', 'independent'].includes(target)) teacher = true;
      if (target === 'explanation') editingExplanationIds.add(resolvedId);
      selected = resolvedId; selection = null;
      render();
      setTimeout(() => {
        selectQ(resolvedId, true);
        const card = document.querySelector(`.paper [data-q="${CSS.escape(resolvedId)}"]`);
        if (!card) return;
        card.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        let focusTarget = null;
        if (target === 'answer') {
          focusTarget = card.querySelector('[data-q-field="answer"], [data-q-field="answerText"], [data-q-field="truthValue"], .option-answer-btn');
        } else if (target === 'explanation' || target === 'independent') {
          focusTarget = card.querySelector('[data-q-field="explanation"], [data-action="toggle-solution-edit"], [data-action="q-apply-independent"]');
        } else if (target === 'rubric') {
          focusTarget = card.querySelector('[data-action="rubric"], [data-q-field="rubric"]');
        } else if (target === 'source') {
          focusTarget = card.querySelector('[data-action="open-source-citation"], [data-action="attach-source"], .q-citation-chip, textarea.stem');
        }
        if (!focusTarget) focusTarget = card.querySelector('textarea.stem, [contenteditable="true"], button, input, select');
        focusTarget?.focus?.({ preventScroll: true });
      }, 25);
      break;
    }
    case 'q-apply-independent': {
      const qid = n.dataset.id || selected, q = qget(qid);
      if (!q || !q.independentCheck) throw validationError('Chưa có kết quả đối chiếu độc lập để áp dụng.');
      const candidate = extractIndependentAnswerUpdate(q, q.independentCheck);
      if (!candidate) throw validationError('Lượt đối chiếu chưa có đáp án hợp lệ để áp dụng cho dạng câu này.');
      const idx = e.questions.indexOf(q) + 1;
      change(`Áp dụng đáp án từ lượt giải đối chiếu · Câu ${idx}`, targetExam => {
        const tq = targetExam.questions.find(item => item.id === q.id);
        if (!tq) return;
        if (candidate.type === 'mcq') {
          setQuestionMcqAnswer(targetExam, tq.id, candidate.value);
        } else if (candidate.type === 'truefalse') {
          tq.truthValues = [...candidate.value];
          tq.answer = null;
          tq.answerKnown = true;
          touch(tq);
        } else if (candidate.type === 'short') {
          tq.answerText = candidate.value;
          tq.answer = null;
          tq.answerKnown = true;
          touch(tq);
        }
        const prevIc = tq.independentCheck || {};
        tq.independentCheck = {
          ...prevIc,
          verdict: 'matched',
          matched: true,
          uncertain: false,
          reason: `Đã áp dụng đáp án từ lượt giải độc lập (${candidate.label}).`,
        };
        if (tq.answerReview && tq.answerReview.version === tq.v) tq.answerReview.status = 'reviewed';
        check(targetExam, tq);
      });
      toast(`Đã cập nhật đáp án Câu ${idx} thành ${candidate.label} · Ctrl+Z để hoàn tác.`);
      break;
    }
    case 'approve-ready-questions': {
      const readyIds = e.questions.filter(q => isQuestionReadyForBatchApproval(e, q)).map(q => q.id);
      if (!readyIds.length) {
        toast('Chưa có câu mới đạt chuẩn để duyệt nhanh (các câu còn cảnh báo hoặc lệch đối chiếu được giữ nguyên).');
        break;
      }
      if (a === 'stop-all-solutions') {
        bulkSolutionController?.abort(); n.disabled = true; n.textContent = 'Đang dừng…'; return;
      }
      if (viewMode === 'teaching-tools' && await handleTeachingAction(a, n)) return;
      if (commitBeforeAction.has(a) && !flushEditor()) { toast('Gõ xong chữ đang nhập rồi thử lại.'); return; }
      if (['design-home', 'design-workspace', 'design-teaching-tools', 'library', 'question-bank', 'exam-analytics'].includes(a)) { activeRailNav = a; setActiveWorkspaceNav(a); }
      if (a === 'design-command') { openCommandPalette(); return; }
      if (a === 'design-home') { viewMode = 'home'; activeRailNav = 'design-home'; syncHomeUrl('home'); render(); return; }
      if (a === 'design-teaching-tools') { viewMode = 'teaching-tools'; activeRailNav = 'design-teaching-tools'; syncHomeUrl('teaching-tools'); render(); return; }
      if (a === 'design-workspace') {
        flushEditor();
        editingExplanationIds.clear(); editingStepsIds.clear();
        if (viewMode === 'workspace') {
          const previous = exam();
          const fresh = blank(previous?.subject || 'Toán', state.prefs, state.teacherProfile, previous?.grade);
          fresh.instructions = '';
          state.exams.push(fresh); state.current = fresh.id; selected = null; selection = null; teacher = false; pending = null;
          tab = 'outline'; alignmentCollapsed = true; alignmentForcedOpen = false;
          viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
          assistantOpen = false; outlineCollapsed = false; sidebarOpen = false;
          persist().catch(() => { }); render(); $('.workspace')?.classList.remove('focus-mode', 'outline-collapsed', 'mobile-ai-view'); $('aside.assistant')?.classList.remove('open'); return;
        }
        viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
        assistantOpen = false; outlineCollapsed = false; sidebarOpen = false;
        render(); $('.workspace')?.classList.remove('focus-mode', 'outline-collapsed', 'mobile-ai-view'); $('aside.assistant')?.classList.remove('open'); return;
      }
      if (a === 'menu') { if (n.dataset.menu === 'insert') await handleStudioAction(a, n); else await handleMVPAction(a, n); return; }
      if (await handleHomeAction(a, n, mvpContext)) return;
      const stayHome = new Set(['close', 'close-top-modal', 'open-proactive-center', 'open-new-campaign', 'open-new-reminder', 'design-teaching-tools', 'open-gdpt-presets', 'teaching-matrix-new', 'teaching-matrix-open', 'library', 'library-tab', 'library-select-all', 'library-batch-duplicate', 'library-batch-export', 'library-batch-delete', 'library-batch-restore', 'library-batch-purge', 'delete-exam', 'confirm-delete-exam', 'restore-trashed-exam', 'purge-trashed-exam', 'duplicate-exam', 'clone-exam-target', 'question-bank', 'save-to-bank', 'save-all-to-bank', 'delete-bank-item', 'load-more-bank', 'reset-bank-filters', 'exam-analytics', 'design-command', 'design-execute', 'new', 'backup', 'backup-local', 'import-backup', 'confirm-backup', 'community-exams', 'community-clone', 'community-source', 'share', 'copy-share', 'revoke-share', 'connections', 'refresh-providers-health', 'test-single-provider', 'pick-ollama-model', 'export', 'export-file', 'export-extended', 'export-tnmaker', 'export-pack', 'preview-variant', 'export-omr-student', 'export-omr-teacher', 'export-omr-pdf']);
      if (viewMode === 'home' && !stayHome.has(a) && !a.startsWith('home-') && !a.startsWith('proactive-') && !a.startsWith('er-')) {
        viewMode = 'workspace';
        syncHomeUrl('workspace');
        if (activeRailNav === 'design-home') activeRailNav = 'design-workspace';
        if (a === 'toggle-ai' || a === 'toggle-chat') {
          assistantOpen = true;
          render();
          $('.workspace')?.classList.remove('chat-hidden', 'focus-mode');
          document.querySelector('[data-action="show-editor"]')?.classList.remove('active');
          document.querySelector('.ux-view-tabs [data-action="toggle-ai"]')?.classList.add('active');
          return;
        }
        render();
      }
      if (a === 'source' && n.closest?.('.notebook-source-row')) { if (mvpContext?.openSourceViewer) await mvpContext.openSourceViewer(n.dataset.doc, Number(n.dataset.page) || 1, null); else await showSource(n.dataset.doc); return; }
      if (handleCitationAction(a, n, mvpContext)) return; if (await handleStudioAction(a, n)) return; if (a !== 'menu' && !n?.closest?.('.floating-panel:not(.document-menu),.inline-math-panel,.composer-shell')) closeFloating(); if (await handleVipAction(a, n, mvpContext)) return; if (await handleWorkbenchAction(a, n)) return; if (await handleMVPAction(a, n)) return; const e = exam(); switch (a) {
        case 'close': if (allowAiSettingsClose(dialog)) dialog.close(); break;
        case 'close-top-modal': if (allowAiSettingsClose(dialogLayer2)) closeTopModal(); break;
        case 'new': showNew(); break;
        case 'create-sample': createExam(n.dataset.subject, true); break;
        case 'create-blank': { const s = $('#new-subject').value.trim(); if (!s) return toast('Nhập môn học.'); createExam(s, false, $('#new-grade').value || null); break; }
        case 'library': showLibrary(); break;
        case 'teaching-matrix-new': { const options = state.exams.map(target => `<div class="small-card library-meta"><div><b>${esc(target.title || 'Đề chưa đặt tên')}</b><p>${esc(target.subject || 'Môn học')} · Lớp ${esc(target.grade || '—')} · ${target.matrix?.length || 0} chủ đề</p></div>${button('teaching-matrix-open', 'Soạn ma trận', 'primary', `data-id="${esc(target.id)}"`)}</div>`).join(''); modal('Chọn đề để soạn ma trận', options || `<p class="hint">Chưa có đề để gắn ma trận. Tạo đề trước rồi quay lại đây.</p>${button('design-workspace', 'Bắt đầu soạn đề', 'primary')}`); break; }
        case 'teaching-matrix-open': { const target = state.exams.find(item => item.id === n.dataset.id); if (!target) { toast('Không tìm thấy đề này trong kho.'); break; } state.current = target.id; selected = null; selection = null; persist().catch(() => { }); dialog.close(); showMatrix(); break; }
        case 'library-open-preview':
        case 'open-exam': editingExplanationIds.clear(); editingStepsIds.clear(); state.current = n.dataset.id; selected = null; selection = null; alignmentCollapsed = true; alignmentForcedOpen = false; viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); dialog.close(); persist().catch(() => { }); render(); break;
        case 'save-conflict': {
          if (!db.hasStateConflict()) break;
          modal('Chọn bản đề để tiếp tục', `<p>Đề đã được lưu ở cửa sổ khác. Hãy chọn cách giữ trọn sửa đổi mà không mất chữ:</p><div class="wb-conflict-grid"><div class="wb-conflict-card"><b>1. Gộp tự động hai cửa sổ (Khuyên dùng)</b><p class="hint">Giữ cả câu thầy cô sửa ở cửa sổ này và câu đã sửa ở cửa sổ kia nếu khác câu nhau.</p></div><div class="wb-conflict-card"><b>2. Tách thành đề riêng trong kho</b><p class="hint">Lưu toàn bộ bản đang soạn ở cửa sổ này thành một đề độc lập bên cạnh bản kia.</p></div></div><div class="toolbar-row">${button('backup', 'Tải bản đang soạn (.json)')}</div>${foot(button('save-conflict-resolve', 'Mở bản đã lưu', '', 'data-mode="remote"') + button('save-conflict-resolve', 'Lưu đè bản đang soạn', '', 'data-mode="keep-exam"') + button('save-conflict-resolve', 'Lưu bản này thành đề riêng', '', 'data-mode="save-as-copy"') + button('save-conflict-resolve', 'Gộp sửa đổi cả 2 cửa sổ', 'primary', 'data-mode="merge-exam"'))}`);
          break;
        }
        case 'save-conflict-resolve': {
          if (!flushEditor()) break;
          const actionDialog = activeModalDialog();
          const buttons = [...(actionDialog?.querySelectorAll('[data-action="save-conflict-resolve"]') || [])];
          buttons.forEach(button => button.disabled = true);
          try {
            await saveChain.catch(() => { });
            state = normalizeLoadedState(await db.resolveStateConflict(n.dataset.mode, exam().id));
            editingExplanationIds.clear(); editingStepsIds.clear();
            selected = null; selection = null; pending = null;
            closeTopModal(); showSaveWarning(db.hasPendingWrites()); render();
            const msgs = { 'merge-exam': 'Đã gộp sửa đổi cả 2 cửa sổ an toàn.', 'save-as-copy': 'Đã lưu bản này thành đề riêng; bản kia được giữ nguyên.', 'keep-exam': 'Đã lưu đề đang soạn.', 'remote': 'Đã mở bản mới nhất.' };
            toast(msgs[n.dataset.mode] || 'Đã cập nhật bản đề.');
          } finally { buttons.forEach(button => button.disabled = false); }
          break;
        }
        case 'delete-exam': { const target = state.exams.find(x => x.id === n.dataset.id); modal('Chuyển đề vào thùng rác?', `<p>${esc(target.title)}</p><p class="hint">Đề sẽ nằm trong Thùng rác để khôi phục nếu cần. Thầy cô cũng có thể tải một bản sao trước.</p>${foot(button('backup', 'Tải bản sao') + button('confirm-delete-exam', 'Chuyển vào thùng rác', 'danger', `data-id="${target.id}"`))}`); break; }
        case 'confirm-delete-exam': { const victim = state.exams.find(x => x.id === n.dataset.id); if (victim) { state.trash = Array.isArray(state.trash) ? state.trash : []; state.trash.unshift({ ...clone(victim), deletedAt: Date.now() }); } state.exams = state.exams.filter(x => x.id !== n.dataset.id); if (!state.exams.length) state.exams.push(blank('Lịch sử', state.prefs, state.teacherProfile)); if (!state.exams.some(x => x.id === state.current)) state.current = state.exams[0].id; persist(); render(); await handleAction('library', n); break; }
        case 'tab': {
          tab = ['outline', 'templates'].includes(n.dataset.tab) ? n.dataset.tab : 'outline';
          document.querySelectorAll('.sidebar .tabs [data-action="tab"]').forEach(btnEl => {
            const active = btnEl.dataset.tab === tab;
            btnEl.classList.toggle('active', active);
            btnEl.setAttribute('aria-pressed', String(active));
          });
          const sideContent = $('.side-content');
          if (sideContent) {
            const html = sideHTML();
            sideContent.innerHTML = html;
            sideContent._markup = html;
          }
          refreshReferenceScope(mvpContext);
          refreshStudio();
          break;
        }
        case 'select': selectQ(n.dataset.id); if (n.classList.contains('q-quick-btn') && !assistantOpen) setAssistantVisibility(true); document.dispatchEvent(new CustomEvent('question-selected')); refreshInline(); break;
        case 'jump-first-review': { const target = qget(n.dataset.id) || e.questions.find(q => q.check?.version === q.v && q.check.status === 'review') || e.questions.find(q => !isApproved(q)) || e.questions[0]; if (!target) return toast('Chưa có câu hỏi trong đề.'); selectQ(target.id, true); document.dispatchEvent(new CustomEvent('question-selected')); refreshInline(); const focusEl = document.querySelector(`#q-${CSS.escape(target.id)} .tiptap`) || document.querySelector(`#q-${CSS.escape(target.id)} textarea.stem`); focusEl?.focus?.(); break; }
        case 'toggle-ai': case 'toggle-chat': setAssistantVisibility(!assistantOpen); break;
        case 'show-editor': setAssistantVisibility(false); closeSidebarDrawer(); break;
        case 'collapse-outline':
        case 'toggle-left': {
          const workspace = $('.workspace'), sidebar = $('.sidebar');
          if (innerWidth > 1270) {
            outlineCollapsed = a === 'collapse-outline' || !outlineCollapsed;
            sidebarOpen = false;
          } else {
            outlineCollapsed = false;
            sidebarOpen = a !== 'collapse-outline' && !sidebar.classList.contains('open');
            if (sidebarOpen && innerWidth <= 760 && assistantOpen) setAssistantVisibility(false, { skipFocus: true });
          }
          workspace.classList.toggle('outline-collapsed', outlineCollapsed);
          sidebar.classList.toggle('open', sidebarOpen);
          syncMobileWorkspaceTabs();
          if (outlineCollapsed || a === 'collapse-outline') $('.document-outline-toggle:not([hidden])')?.focus();
          break;
        }
        case 'view-student': if (teacher) { teacher = false; editingExplanationIds.clear(); editingStepsIds.clear(); render(); } break;
        case 'view-teacher': if (!teacher) { teacher = true; render(); } break;
        case 'toggle-web-admin-header': {
          change('Bật/tắt tiêu đề hành chính trên web', target => { target.layout = { ...(target.layout || {}), showAdminHeaderOnWeb: !target.layout?.showAdminHeaderOnWeb }; }, { renderPage: false });
          const nextShow = Boolean(exam().layout?.showAdminHeaderOnWeb);
          const headingEl = $('.paper .exam-heading');
          if (headingEl) {
            headingEl.classList.toggle('is-compact-heading', !nextShow);
            headingEl.querySelector('.school-column')?.remove();
            if (nextShow) {
              const curWf = normalizeWorkflowStatus(exam().workflowStatus);
              const deptLbl = String(exam().department || '').trim() || 'Đơn vị quản lý';
              const schLbl = String(exam().school || '').replace(/\s*[•·-]\s*BẢN\s*DEMO\b/iu, '').trim().replace(/^TRƯỜNG\s*HỌC$/iu, '') || 'Tên trường';
              const badgeLbl = exam().sample ? 'ĐỀ MINH HỌA' : curWf === 'printed' ? 'BẢN ĐÃ IN' : curWf === 'approved' ? 'ĐỀ CHÍNH THỨC' : 'ĐỀ KIỂM TRA';
              headingEl.insertAdjacentHTML('afterbegin', `<div class="school-column"><div>${esc(deptLbl)}</div><div>${esc(schLbl)}</div><span class="official-label">${badgeLbl}</span></div>`);
            }
            const toggleBtn = headingEl.querySelector('[data-action="toggle-web-admin-header"]');
            if (toggleBtn) {
              toggleBtn.title = nextShow ? 'Ẩn khối Sở/Phòng/Trường trên web' : 'Hiện khối Sở/Phòng/Trường trên tờ đề';
              toggleBtn.textContent = nextShow ? 'Ẩn tiêu đề hành chính' : '+ Tiêu đề hành chính';
            }
          }
          refreshInline();
          break;
        }
        case 'metadata': showMetadata(); break;
        case 'question-meta': showQuestionMeta(n.dataset.id || selected); break;
        case 'set-mcq-answer': { const qid = n.dataset.id, idx = Number(n.dataset.index), targetQ = qget(qid); if (!targetQ || targetQ.answer === idx && targetQ.answerKnown !== false) break; change('Đổi đáp án lưu Câu ' + (e.questions.indexOf(targetQ) + 1), target => { setQuestionMcqAnswer(target, qid, idx); check(target, targetQ); }, { renderPage: false }); refreshInline(); toast('Đã đổi đáp án lưu. Cần đối chiếu lại lời giải trước khi duyệt.'); break; }
        case 'exam-audio': showAudioModal({ scope: 'exam' }); break;
        case 'insert-audio': case 'quick-audio': showAudioModal({ scope: 'question', questionId: n.dataset.id || selected }); break;
        case 'remove-audio': { const scope = n.dataset.scope || 'question', qid = n.dataset.id || selected; change('Xóa Audio nghe', target => { if (scope === 'exam') { delete target.audio; if (Array.isArray(target.passages)) target.passages = target.passages.filter(p => p?.id !== 'exam-listening'); } else { const q = target.questions.find(x => x.id === qid); if (q) delete q.audio; } }); dialog.close(); toast('Đã xóa tệp Audio nghe.'); break; }
        case 'add-question': { const q = { id: uid(), v: 1, type: 'mcq', stem: '', options: ['', '', '', ''], answer: null, answerKnown: false, truthValues: [], explanation: '', topic: e.matrix[0]?.topic || 'Chủ đề mới', level: 0, source: null, check: null }; change('Thêm câu hỏi', e => { e.questions.push(q); check(e, q); }); selectQ(q.id); break; }
        case 'duplicate-question': { const qid = n.dataset.id || selected; let copy = null; change('Nhân bản câu hỏi', target => { copy = duplicateQuestionInExam(target, qid); if (copy) check(target, copy); }); if (copy) { selectQ(copy.id); refreshInline(); toast('Đã nhân bản câu hỏi.'); } break; }
        case 'toggle-approve-question': { const q = qget(n.dataset.id || selected); if (!q) return toast('Chọn câu cần duyệt.'); let approvedNow = false; change('Đổi trạng thái duyệt câu ' + (e.questions.indexOf(q) + 1), target => { approvedNow = toggleQuestionApprovalInExam(target, target.questions.find(x => x.id === q.id)); }, { renderPage: false }); refreshInline(); toast(approvedNow ? 'Đã đánh dấu duyệt câu.' : 'Đã đưa câu về chờ rà soát.'); break; }
        case 'delete-question': { const id = n.dataset.id; modal('Xóa câu hỏi?', `<p class="hint">Câu sẽ được bỏ khỏi trang đề và số đếm ma trận. Có thể hoàn tác.</p>${foot(button('confirm-delete-question', 'Xóa câu', 'danger', `data-id="${id}"`))}`); break; }
        case 'confirm-delete-question': change('Xóa câu hỏi', e => { e.questions = e.questions.filter(q => q.id !== n.dataset.id); }); dialog.close(); break;
        case 'move-up': case 'move-down': { const i = e.questions.findIndex(q => q.id === n.dataset.id), j = i + (a === 'move-up' ? -1 : 1); if (j < 0 || j >= e.questions.length) return; change('Đổi thứ tự câu', e => { [e.questions[i], e.questions[j]] = [e.questions[j], e.questions[i]]; }); showQuestionMeta(n.dataset.id); break; }
        case 'quick-move-up': case 'quick-move-down': { const qid = n.dataset.id || selected; let moved = false; change('Đổi thứ tự câu', target => { moved = moveQuestionInExam(target, qid, a === 'quick-move-up' ? -1 : 1); }); if (moved) selectQ(qid); break; }
        case 'matrix': showMatrix(); break;
        case 'open-matrix-file': {
          await openMatrixSynthesis(mvpContext, { manual: true });
          const filePanel = document.querySelector('.matrix-chat-session .matrix-file-import');
          if (filePanel) filePanel.open = true;
          else toast('Hãy hoàn tất hoặc đóng lượt soạn đang mở trước khi đọc ma trận mới.');
          break;
        }
        case 'reverse-matrix': {
          n.disabled = true;
          try {
            await persist();
            const res = await requestReverseMatrix(e);
            const host = $('#matrix-reverse-warnings-host'), tbody = $('#matrix-rows'), mForm = $('#matrix-form');
            if (!tbody || !mForm) break;
            if (host) host.innerHTML = reverseMatrixWarningBannerHTML(res);
            const { counts: revCounts } = computeMatrixRowActuals(res.matrix, e.questions);
            tbody.innerHTML = res.matrix.map((r, idx) => matrixRow(r.topic, r.targets, revCounts[idx] || [0, 0, 0, 0], idx, r, res)).join('');
            const confirmBox = $('#matrix-confirm');
            if (confirmBox) confirmBox.checked = false;
            updateMatrixSummary(mForm);
            toast(res.warnings?.length ? 'Đã lập ma trận từ đề · có cảnh báo cần rà lại ở bảng trên.' : 'Đã lập ma trận ngược từ ' + res.totalQuestions + ' câu của đề.');
            const dlgBody = mForm.closest('.modal-body');
            if (dlgBody) dlgBody.scrollTop = 0;
            if (host && host.innerHTML.trim()) host.scrollIntoView?.({ block: 'start', behavior: 'auto' });
          } finally { if (n.isConnected) n.disabled = false; }
          break;
        }
        case 'matrix-add': $('#matrix-rows').insertAdjacentHTML('beforeend', matrixRow('', [0, 0, 0, 0], [0, 0, 0, 0], $('#matrix-rows').children.length)); updateMatrixSummary($('#matrix-form')); break;
        case 'matrix-rebalance': {
          const form = $('#matrix-form'), tbody = $('#matrix-rows');
          if (!form || !tbody) break;
          const rawRows = [...form.querySelectorAll('[data-matrix-row]')].map(r => {
            const pt = r.querySelector('[name=matrix-points]')?.value;
            const parsedPt = parseMatrixPointInput(pt);
            const lvlInputs = [...r.querySelectorAll('[name=matrix-level-points]')];
            const lvlVals = lvlInputs.map(x => {
              const p = parseMatrixPointInput(x.value);
              return p.empty || !Number.isFinite(p.value) ? null : p.value;
            });
            const grp = r.dataset.choiceGroup?.trim();
            return {
              topic: (r.querySelector('.topic')?.value || '').trim() || 'Chủ đề',
              type: r.querySelector('[name=matrix-type]')?.value || 'mcq',
              ...(grp ? { choiceGroup: grp } : {}),
              ...(!lvlInputs.length && !parsedPt.empty && Number.isFinite(parsedPt.value) ? { points: parsedPt.value } : {}),
              ...(lvlInputs.length ? { pointsByLevel: lvlVals } : {}),
              targets: [...r.querySelectorAll('[data-matrix-target]')].map(x => Math.max(0, Number(x.value) || 0)),
            };
          });
          const balanced = rebalanceMatrixRowsToTen(rawRows);
          const { counts: balCounts } = computeMatrixRowActuals(balanced, e.questions);
          const revReport = getReverseMatrixReport(e.id, e.revision);
          tbody.innerHTML = balanced.map((r, idx) => matrixRow(r.topic, r.targets, balCounts[idx] || [0, 0, 0, 0], idx, r, revReport)).join('');
          updateMatrixSummary(form);
          toast('Đã phân bổ lại điểm ma trận về đúng 10,00đ.');
          break;
        }
        case 'matrix-remove': n.closest('tr').remove(); updateMatrixSummary($('#matrix-form')); break;
        case 'matrix-cycle-group': { const tr = n.closest('tr'); if (!tr) break; const order = ['', 'Tự chọn A', 'Tự chọn B']; const cur = tr.dataset.choiceGroup || ''; const next = order.includes(cur) ? order[(order.indexOf(cur) + 1) % order.length] : ''; if (next) tr.dataset.choiceGroup = next; else delete tr.dataset.choiceGroup; const meta = tr.querySelector('.matrix-topic-meta'); if (meta) meta.innerHTML = `${next ? `<span class="pill matrix-group-pill">${esc(next)}</span>` : ''}<button type="button" class="matrix-group-toggle tiny-btn" data-action="matrix-cycle-group" title="Gắn hoặc đổi nhánh tự chọn">${next ? 'Đổi nhánh' : '+ Nhánh'}</button>`; updateMatrixSummary($('#matrix-form')); break; }
        case 'matrix-export': download('Ma-tran.json', JSON.stringify(e.matrix, null, 2), 'application/json'); break;
        case 'matrix-import': chooseFile('.json', async f => { let rows; try { rows = JSON.parse(await f.text()); validateMatrixRows(rows); } catch { throw Error('Không đọc được bản sao ma trận. Hãy chọn bản sao do ứng dụng xuất. Nếu dùng Word, Excel, PDF hoặc ảnh, chọn Đọc ma trận từ tệp.'); } change('Nhập ma trận (chưa xác nhận)', e => { e.matrix = rows.map(r => ({ topic: r.topic.trim(), targets: r.targets, ...(r.type ? { type: r.type } : {}), ...(r.choiceGroup ? { choiceGroup: r.choiceGroup } : {}), ...(r.pointsQ4 != null ? { pointsQ4: r.pointsQ4 } : {}), ...(r.pointsByLevelQ4 ? { pointsByLevelQ4: r.pointsByLevelQ4 } : {}), ...(r.points != null ? { points: r.points } : {}), ...(r.pointsByLevel ? { pointsByLevel: r.pointsByLevel } : {}), ...(r.type === 'truefalse' && Array.isArray(r.subLevels || r.statementLevels) ? { subLevels: r.subLevels || r.statementLevels } : {}), ...(r.type === 'truefalse' && ['uniform', 'cv7991_graduated'].includes(r.scoringMode) ? { scoringMode: r.scoringMode } : {}) })); e.matrixConfirmed = false; }); showMatrix(); }); break;
        case 'replace': showReplace(); break;
        case 'sample-suggestion': if (!e.sample) { toast('Gợi ý dựng sẵn chỉ dùng cho đề mẫu. Hãy sửa tay hoặc dùng “Đổi thành: …”.'); return; } showReplace(true); break;
        case 'preview-replace': previewReplace($('#replacement').value); break;
        case 'apply-replace': {
          const p = pending;
          flushEditor();
          editingExplanationIds.clear(); editingStepsIds.clear();
          const q = qget(p?.id);
          if (p?.type !== 'replace' || p.examId !== e.id || !q || q.v !== p.version || q.stem.slice(p.start, p.end) !== p.text) {
            toast('Đề xuất đã cũ. Chọn lại câu để sửa.'); break;
          }
          const rich = q.richDoc ? reconcileEditorRich(q.richDoc, q.stem, p.next) : null;
          if (q.richDoc && !rich) throw Error('Chưa thể giữ định dạng của câu. Mở lại đề rồi chọn đoạn cần sửa.');
          change('Sửa vùng chọn của câu ' + (e.questions.indexOf(q) + 1), () => {
            q.stem = p.next;
            if (rich) q.richDoc = rich;
            q.runs = null;
            if (q.rule && !q.rule.startsWith('math-')) { q.dataLinked = true; q.rule = null; }
            touch(q); check(exam(), q);
          });
          selection = null; pending = null; dialog.close(); break;
        }
        case 'data': showData(); break;
        case 'apply-data': { const p = pending; flushEditor(); if (p?.type !== 'data' || p.examId !== e.id || p.revision !== e.revision) return toast('Dữ liệu đề đã đổi. Vui lòng xem lại ảnh hưởng.'); change('Cập nhật dữ kiện, bảng, biểu đồ & trạng thái câu', e => Object.assign(e, p.update)); pending = null; n.disabled = true; try { await saveChain; dialog.close(); } catch (error) { toast('Chưa đồng bộ dữ kiện. ' + error.message); } break; }
        case 'check-one': runCheck(n.dataset.id || selected); break;
        case 'check-all': change('Rà soát toàn đề', e => e.questions.forEach(q => check(e, q))); modal('Kết quả rà soát', `<p class="hint">Kiểm tra cấu trúc và phép tính của câu có liên kết bảng. Đây là rà soát tại máy; dùng nút giải lại bằng AI trong trợ lý để kiểm tra nội dung.</p>${e.questions.map((q, i) => `<div class="small-card"><b>Câu ${i + 1} · ${statusText(q)}</b><p>${esc(q.check.problems.join(' ') || q.check.evidence)}</p>${button('review', 'Xem căn cứ', '', `data-id="${q.id}"`)}</div>`).join('')}`); break;
        case 'review': showReview(n.dataset.id || selected); break;
        case 'repair-preview': showRepair(n.dataset.id); break;
        case 'apply-repair': { const p = pending, q = qget(p?.id); if (p?.type !== 'repair' || !q || q.v !== p.version) return toast('Đề xuất đã cũ. Kiểm tra lại bản hiện tại.'); change('Sửa đáp án & kiểm tra lại câu ' + (e.questions.indexOf(q) + 1), () => { q.answer = p.answer; q.answerKnown = true; q.options = p.options; q.explanation = p.explanation; touch(q); check(e, q); }); pending = null; showReview(q.id); break; }
        case 'approve-question': { const q = qget(n.dataset.id); if (!q || n.dataset.version && q.v !== Number(n.dataset.version)) throw Error('Câu đã đổi phiên bản; mở lại để duyệt.'); change('Giáo viên duyệt câu ' + (e.questions.indexOf(q) + 1), () => { approveQuestion(q); if (q.answerReview?.version === q.v) check(e, q); }); dialog.close(); break; }
        case 'undo': if (undo(e)) { selection = null; persist().catch(() => { }); render(); toast('Đã hoàn tác cả phần liên quan'); } break;
        case 'redo': if (redo(e)) { selection = null; persist().catch(() => { }); render(); toast('Đã làm lại thay đổi'); } break;
        case 'solution-view-mode': {
          flushEditor();
          const qid = n.dataset.id, mode = n.dataset.mode === 'steps' ? 'steps' : 'short';
          if (!qid) break;
          solutionModeById.set(qid, mode);
          const card = document.querySelector(`[data-q="${CSS.escape(qid)}"]`);
          const area = card?.querySelector('.answer-area');
          if (area) {
            area.dataset.solutionMode = mode;
            area.querySelectorAll('.solution-mode-btn').forEach(btn => {
              const active = btn.dataset.mode === mode;
              btn.classList.toggle('is-active', active);
              btn.setAttribute('aria-pressed', String(active));
            });
            const shortPane = area.querySelector('.solution-short-pane');
            const stepsPane = area.querySelector('.solution-steps-pane');
            if (shortPane) shortPane.hidden = mode === 'steps';
            if (stepsPane) stepsPane.hidden = mode !== 'steps';
            if (mode === 'steps' && editingStepsIds.has(qid)) openRichEditorField(qid, 'solutionSteps');
            else if (mode === 'short' && editingExplanationIds.has(qid)) openRichEditorField(qid, 'explanation');
          }
          break;
        }
        case 'source': if (n.classList?.contains('notebook-source-open') && mvpContext?.openSourceViewer) { await mvpContext.openSourceViewer(n.dataset.doc, Number(n.dataset.page) || 1, null); break; } await showSource(n.dataset.doc, n.dataset.id, Number(n.dataset.page) || 0, n.dataset.quote || ''); break;
        case 'source-jump-page': {
          if (!activeSourceViewer) break;
          const nextPage = Math.max(1, Number(n.dataset.page) || 1);
          await showSource(activeSourceViewer.docId, activeSourceViewer.qid, nextPage, activeSourceViewer.quote);
          break;
        }
        case 'source-reattach': {
          await showSource('', n.dataset.id || activeSourceViewer?.qid || '', 0, '', { forceAttach: true });
          break;
        }
        case 'import-notebook-source': showImport(); break;
        case 'import-doc': showImport(); break;
        case 'open-textbook-catalog': showTextbookCatalog(); break;
        case 'download-original': { const d = e.docs.find(d => d.id === n.dataset.doc), url = await db.get('file:' + d.fileId); const link = document.createElement('a'); link.href = url; link.download = d.name; link.click(); break; }
        case 'memory': showMemory(); break;
        case 'delete-pref': { state.prefs = state.prefs.filter(p => p.id !== n.dataset.id); persist(); const memBtn = document.querySelector('.design-side-actions [data-action="memory"]'); if (memBtn) memBtn.innerHTML = icon('memory') + `Cách ra đề (${state.prefs.length})`; showMemory(); break; }
        case 'edit-pref': { const p = state.prefs.find(p => p.id === n.dataset.id); const st = p?.scopeType || 'all'; modal('Xem và xác nhận yêu cầu', `<form id="pref-edit-form" data-id="${p.id}"><label>Nội dung yêu cầu</label><textarea name="text" rows="4" required maxlength="500">${esc(p.text)}</textarea><div class="grid3"><div><label>Phạm vi</label><select name="scopeType"><option value="all" ${st === 'all' ? 'selected' : ''}>Mọi môn &amp; mọi lớp</option><option value="subject" ${st === 'subject' ? 'selected' : ''}>Theo môn</option><option value="subject_grade" ${st === 'subject_grade' ? 'selected' : ''}>Đúng môn &amp; lớp</option></select></div><div><label>Môn</label><input name="subject" value="${esc(p.subject || e.subject || '')}" maxlength="80"></div><div><label>Lớp</label><input name="grade" value="${esc(p.grade || e.grade || '')}" maxlength="40"></div></div><p class="hint">Áp dụng đúng phạm vi môn/lớp cho các đề tạo sau.</p>${foot('<button type="submit" class="primary">Xác nhận yêu cầu mới</button>')}</form>`); break; }
        case 'apply-prefs-current': change('Áp dụng yêu cầu đã xác nhận theo phạm vi', e => { e.appliedPrefs = clone(filterPrefsForExam(state.prefs, e.subject, e.grade)); e.questions.forEach(q => check(e, q)); }); showMemory(); break;
        case 'quotes': showQuotes(); break;
        case 'add-variant': showAddVariant(); break;
        case 'web-search': modal('Tìm các bản trên web', '<div class="alert">Chưa bật tìm nguồn trên web trên máy. Chưa có truy vấn nào được gửi hoặc kết quả nào được tìm.</div><p class="hint">Thầy cô có thể tự tra cứu và dán bản tìm được kèm địa chỉ nguồn để đối chiếu ngay tại máy. Khi nối dịch vụ tìm kiếm, kết quả cần có URL, vị trí và nội dung truy cập được; không tự dùng làm ngữ liệu trước khi thầy cô chọn.</p>' + foot(button('add-variant', 'Nhập bản đã tìm được', 'primary'))); break;
        case 'choose-variant': {
          const v = e.quote.versions.find(v => v.id === n.dataset.id);
          if (!v) return toast('Bản ngữ liệu đã đổi. Mở lại danh sách để chọn.');
          pending = { type: 'quote', examId: e.id, id: v.id, revision: e.revision };
          modal('Chọn bản ngữ liệu dùng trong đề', `<div class="diff"><del>${esc(e.quote.text)}</del><ins>${diffText(e.quote.text, v.text)}</ins></div><p class="hint">Cập nhật ngữ liệu và đánh dấu các câu đọc hiểu liên quan cần kiểm tra lại. Không đổi phương án hoặc tự kết luận dị bản nào sai.</p>${foot(button('apply-quote', 'Xác nhận bản dùng', 'primary'))}`);
          break;
        }
        case 'apply-quote': {
          const p = pending;
          if (p?.type !== 'quote' || p.examId !== e.id || p.revision !== e.revision) return toast('Đề đã thay đổi, chọn lại bản.');
          const v = e.quote.versions.find(v => v.id === p.id);
          if (!v) return toast('Bản ngữ liệu đã đổi. Mở lại danh sách để chọn.');
          const page = v.docId && Number.isInteger(v.page) && v.page > 0 ? v.page : null;
          change('Giáo viên chọn bản ngữ liệu', e => {
            e.quote.text = v.text;
            e.quote.chosen = v.id;
            e.questions.filter(q => q.quote).forEach(q => {
              const prevVersion = q.v;
              if (Array.isArray(q.evidence) && q.evidence.length) {
                q.evidence = q.evidence.map(ev => ({
                  ...ev,
                  stale: true,
                  staleReason: 'quote_variant_changed',
                  questionVersion: ev.questionVersion ?? prevVersion,
                }));
              }
              touch(q);
              q.source = { docId: v.docId || null, location: v.location || v.url || 'Bản nhập tay', ...(page ? { page } : {}) };
              check(e, q);
            });
          });
          pending = null;
          showQuotes();
          break;
        }
        case 'history':
          if (n?.classList?.contains('saved') && db.hasStateConflict()) { await handleAction('save-conflict', n); break; }
          showHistory();
          break;
        case 'rename-history': { const h = e.history.find(x => x.id === n.dataset.id); if (!h) break; modal('Đặt tên mốc lịch sử', `<form id="history-rename-form" data-id="${esc(h.id)}"><label>Tên mốc (Bản đề ${h.revision})</label><input name="label" value="${esc(h.label)}" required maxlength="140">${foot(button('history', 'Quay lại') + '<button type="submit" class="primary">Lưu tên mốc</button>')}</form>`); break; }
        case 'restore': { const h = e.history.find(h => h.id === n.dataset.id); pending = { type: 'restore', id: h.id }; modal('Xem bản đề ' + h.revision, `<h3>${esc(h.state.title)}</h3><p class="hint">${esc(h.label)} · ${date(h.at)}</p>${h.state.questions.map((q, i) => `<div class="small-card"><b>Câu ${i + 1} · v${q.v}</b><div class="read-formula">${richTextHTML(q.stem)}</div></div>`).join('')}${foot(button('apply-restore', 'Khôi phục bản này', 'primary'))}`); break; }
        case 'apply-restore': { const h = e.history.find(h => h.id === pending?.id); if (!h) return; change('Khôi phục bản đề ' + h.revision, target => { const next = clone(h.state); for (const k of Object.keys(target)) { if (k !== 'history' && k !== 'undo' && k !== 'redo' && !(k in next)) delete target[k]; } Object.assign(target, next); }); selection = null; pending = null; dialog.close(); break; }
        case 'export': showExport(); break;
        case 'export-html': { const t = n.dataset.teacher === 'true'; download(safeName(e.title) + (t ? ' — Giao-vien' : ' — Hoc-sinh') + '.html', exportHTML(e, t), 'text/html;charset=utf-8'); break; }
        case 'print': { const win = window.open('about:blank', '_blank'); if (!win) return toast('Cho phép mở cửa sổ để xem bản in.'); win.document.write(exportHTML(e, n.dataset.teacher === 'true')); win.document.close(); break; }
        case 'backup': await backup(); break;
        case 'backup-local': await backup(true); break;
        case 'save-local': await saveLocal({ type: 'exam', exam: e, teacher: n.dataset.teacher === 'true' }); break;
        case 'import-backup':
          chooseFile('.json', async file => {
            if (!file || file.size === 0) throw Error('Tệp bản sao đang rỗng (0 byte). Hãy chọn bản sao .json hợp lệ đã tải từ ứng dụng.');
            if (file.size > 150 * 1024 * 1024) throw Error('Bản sao quá lớn.');
            const content = await file.text();
            let backup;
            try { backup = JSON.parse(content); }
            catch { throw Error('Ứng dụng không đọc được tệp này. Hãy chọn bản sao đã tải từ ứng dụng.'); }
            await saveChain;
            const preview = await db.previewRestore(backup);
            pending = { type: 'backup', data: backup, revision: preview.revision };
            const isMergeBatch = preview.mode === 'merge_batch';
            const examCount = preview.examCount ?? preview.exams ?? 0;
            const fileCount = preview.fileCount ?? preview.files ?? 0;
            const duplicateNote = isMergeBatch && Array.isArray(preview.duplicateTitles) && preview.duplicateTitles.length ? `<p>Có ${preview.duplicateTitles.length} đề trùng tên sẽ được ghép thêm thành bản riêng trong kho hiện tại.</p>` : '';
            const modalTitle = isMergeBatch ? 'Ghép đề vào kho hiện tại' : 'Khôi phục bản sao dữ liệu';
            const summaryHTML = isMergeBatch
              ? `<p>Đã kiểm tệp lô: ${examCount} đề và ${fileCount} tệp đính kèm.</p>${duplicateNote}`
              : `<p>Đã kiểm bản sao: ${preview.exams ?? preview.examCount ?? 0} đề, ${preview.files ?? preview.fileCount ?? 0} tệp và ${preview.prefs ?? 0} yêu cầu đã xác nhận.</p>`;
            const alertHTML = isMergeBatch
              ? `<div class="alert">Ghép đề vào kho hiện tại và giữ nguyên các đề đang có. Khóa AI, tài khoản, liên kết chia sẻ và tác vụ AI cũ không bị thay đổi.</div>`
              : `<div class="alert">Thay các đề trong tài khoản hiện tại bằng bản sao này, gồm lịch sử và hoàn tác. Hãy tải bản sao hiện tại nếu cần giữ lại. Khóa AI, tài khoản, liên kết chia sẻ và tác vụ AI cũ không được khôi phục từ bản sao.</div>`;
            const confirmLabel = isMergeBatch ? 'Ghép đề vào kho hiện tại' : 'Khôi phục kho này';
            modal(modalTitle, `${summaryHTML}${preview.questionBank ? `<p>Có ${preview.questionBank} câu hỏi trong Ngân hàng câu hỏi.</p>` : ''}${preview.curriculumSources ? `<p>Có ${preview.curriculumSources} học liệu cá nhân. Học liệu mới trong kho đích cần được xác nhận lại quyền trước khi dùng cho AI.</p>` : ''}${preview.matrixTemplates ? `<p>Có ${preview.matrixTemplates} mẫu ma trận cá nhân.</p>` : ''}${alertHTML}${foot(button('backup', 'Tải bản sao hiện tại') + button('confirm-backup', confirmLabel, 'primary'))}`);
          });
          break;
        case 'confirm-backup': {
          const backup = pending;
          if (backup?.type !== 'backup' || n.disabled) return;
          n.disabled = true;
          try {
            await saveChain;
            if (pending !== backup || !n.isConnected || !dialog.open) return;
            const result = await db.restoreBackup(backup.data, backup.revision);
            pending = null;
            dialog.close();
            if (result.cacheWarning) toast(result.cacheWarning);
            location.reload();
          } finally { if (n.isConnected) n.disabled = false; }
          break;
        }
        case 'connections': showConnections(); break;
        case 'extract': await showExtract(); break;
        case 'gdpt-apply-workspace': {
          const built = buildExamMatrixFromPreset(n.dataset.presetId);
          if (!built) throw Error('Không tìm thấy mẫu ma trận GDPT 2018.');
          const target = blank(built.preset.subject, state.prefs, state.teacherProfile);
          Object.assign(target, {
            title: built.preset.title,
            grade: built.preset.grade,
            minutes: built.preset.minutes,
            matrix: built.matrix,
            matrixConfirmed: true,
            matrixMeta: built.matrixMeta,
            generationRequest: `Soạn đề theo mẫu ${built.preset.title}`,
          });
          state.exams.push(target); state.current = target.id; selected = null; selection = null;
          viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace');
          alignmentForcedOpen = true; alignmentCollapsed = false;
          await persist(); render();
          toast(`Đã mở mẫu “${built.preset.title}” trên Bàn soạn.`);
          break;
        }
        case 'gdpt-open-in-tools': {
          state.teachingMatrices = Array.isArray(state.teachingMatrices) ? state.teachingMatrices : [];
          let model = state.teachingMatrices.find(m => m.gdptPresetId === n.dataset.presetId);
          if (!model) {
            model = buildTeachingMatrixModelFromPreset(n.dataset.presetId, state.teacherProfile);
            if (!model) throw Error('Không tìm thấy mẫu ma trận GDPT 2018.');
            state.teachingMatrices.push(model);
            await persist();
          }
          viewMode = 'teaching-tools'; activeRailNav = 'design-teaching-tools'; syncHomeUrl('teaching-tools');
          await handleTeachingAction('tm-open', { dataset: { id: model.id } });
          break;
        }
        case 'gdpt-generate-active-multi': {
          const model = (state.teachingMatrices || []).find(m => m.id === n.dataset.tmId);
          if (!model) throw Error('Không tìm thấy ma trận 2 hướng đang mở.');
          const genRows = generationRows(model);
          validateMatrixRows(genRows);
          await generateExamFromTeachingModel({ ...clone(model), generationMatrix: genRows }, { startAuto: true });
          break;
        }
        case 'toggle-alignment-panel': {
          alignmentCollapsed = !alignmentCollapsed;
          alignmentForcedOpen = true;
          render();
          break;
        }
        case 'design-alignment': {
          mvpContext.openAlignmentPanel();
          break;
        }
        case 'open-gdpt-presets': {
          resetTeachingActiveMatrix();
          viewMode = 'teaching-tools'; activeRailNav = 'design-teaching-tools'; syncHomeUrl('teaching-tools'); render();
          setTimeout(() => document.getElementById('gdpt-2018-presets')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 20);
          break;
        }
        case 'matrix-fill-cell': {
          await openMatrixActionPreview('fill-cell', n);
          break;
        }
        case 'matrix-fix-cell-points': {
          await openMatrixActionPreview('fix-cell-points', n);
          break;
        }
        case 'matrix-sync-cell-yccd': {
          await openMatrixActionPreview('sync-cell-yccd', n);
          break;
        }
        case 'q-equivalent': {
          await openMatrixActionPreview('equivalent-question', n, { questionId: n.dataset.id || selected });
          break;
        }
        case 'q-inline-edit': {
          const qid = n.dataset.id || selected, q = qget(qid);
          if (!q) throw Error('Không tìm thấy câu hỏi cần sửa.');
          selectQ(qid);
          openInlineQuestionEditModal(q, e.questions.indexOf(q));
          break;
        }
        case 'q-recheck': {
          const qid = n.dataset.id || selected;
          if (!qget(qid)) throw Error('Không tìm thấy câu hỏi cần kiểm lại.');
          selectQ(qid);
          await handleAction('ai-check', n);
          break;
        }
        case 'q-regenerate': {
          const qid = n.dataset.id || selected;
          if (!qget(qid)) throw Error('Không tìm thấy câu hỏi cần sinh lại.');
          selectQ(qid);
          await openMatrixActionPreview('regenerate-question', n, { questionId: qid });
          break;
        }
        case 'toggle-solution-edit': {
          const qid = n.dataset.id || selected;
          if (!qget(qid)) break;
          solutionModeById.set(qid, 'short');
          editingExplanationIds.add(qid);
          selectQ(qid);
          render();
          openRichEditorField(qid, 'explanation');
          requestAnimationFrame(() => { if (!document.activeElement?.closest?.('.tiptap')) openRichEditorField(qid, 'explanation'); });
          break;
        }
        case 'close-solution-edit': {
          const qid = n.dataset.id || selected;
          if (!qid) break;
          editingExplanationIds.delete(qid);
          render();
          break;
        }
        case 'toggle-steps-edit': {
          const qid = n.dataset.id || selected;
          if (!qget(qid)) break;
          solutionModeById.set(qid, 'steps');
          editingStepsIds.add(qid);
          selectQ(qid);
          render();
          openRichEditorField(qid, 'solutionSteps');
          requestAnimationFrame(() => { if (!document.activeElement?.closest?.('.tiptap')) openRichEditorField(qid, 'solutionSteps'); });
          break;
        }
        case 'close-steps-edit': {
          const qid = n.dataset.id || selected;
          if (!qid) break;
          editingStepsIds.delete(qid);
          render();
          break;
        }
        case 'q-generate-solution': {
          await openMatrixActionPreview('generate-solution', n, { questionId: n.dataset.id || selected });
          break;
        }
        case 'q-change-level': {
          const qid = n.dataset.id || selected, q = qget(qid);
          if (!q) throw validationError('Chọn một câu hỏi để đổi mức nhận thức.');
          if (n.dataset.targetLevel != null && n.dataset.targetLevel !== '') {
            await openMatrixActionPreview('change-level', n, { questionId: qid, targetLevel: Number(n.dataset.targetLevel) });
            break;
          }
          const idx = e.questions.indexOf(q) + 1;
          modal(`Đổi mức nhận thức · Câu ${idx}`, `<p>Mức hiện tại: <b>${esc(LEVELS[q.level] || 'Nhận biết')}</b>. Chọn mức đích để AI tạo bản xem trước và giữ công thức toán:</p><div class="alignment-quick-presets">${LEVELS.map((lbl, lvl) => `<button type="button" class="alignment-preset-pill${lvl === q.level ? ' primary' : ''}" data-action="q-change-level-pick" data-id="${esc(q.id)}" data-cell-id="${esc(n.dataset.cellId || q.cellId || '')}" data-target-level="${lvl}">${esc(lbl)}${lvl === q.level ? ' (hiện tại)' : ''}</button>`).join('')}</div>${foot('<button type="button" data-action="close">Hủy</button>')}`);
          break;
        }
        case 'q-change-level-pick': {
          await openMatrixActionPreview('change-level', n, { questionId: n.dataset.id, targetLevel: Number(n.dataset.targetLevel) });
          break;
        }
        case 'confirm-matrix-ai-consent': {
          if (!pendingMatrixAiConsent) throw validationError('Yêu cầu xác nhận đã hết hiệu lực. Hãy chọn lại thao tác trên câu hỏi.');
          const chk = document.getElementById('matrix-action-consent-check');
          if (chk && !chk.checked) throw validationError('Đánh dấu cho phép trước khi gửi tới Trợ lý AI.');
          const saved = pendingMatrixAiConsent;
          pendingMatrixAiConsent = null;
          e.aiConsent = true;
          const aiChk = $('#ai-consent');
          if (aiChk) aiChk.checked = true;
          await persist();
          await openMatrixActionPreview(saved.action, null, saved.opts);
          break;
        }
        case 'cancel-matrix-action': {
          if (pendingMatrixDraft && ['generate-solution', 'generate-all-solutions'].includes(pendingMatrixDraft.action)) publishSolutionProgress(pendingMatrixDraft.examId, { running: false, ready: false, stage: 'cancelled', message: 'Đã hủy bản đề xuất. Nội dung đề được giữ nguyên.' });
          pendingMatrixDraft = null;
          dialog.close();
          toast('Đã hủy đề xuất. Các câu trong đề được giữ nguyên.');
          break;
        }
        case 'confirm-matrix-action': {
          if (!pendingMatrixDraft || (n.dataset.draftId && pendingMatrixDraft.draftId !== n.dataset.draftId)) {
            throw validationError('Bản xem trước đã hết hiệu lực. Hãy tạo lại đề xuất mới.');
          }
          n.disabled = true;
          try {
            await applyApprovedMatrixAction(mvpContext, pendingMatrixDraft);
            if (['generate-solution', 'generate-all-solutions'].includes(pendingMatrixDraft.action)) publishSolutionProgress(pendingMatrixDraft.examId, { running: false, ready: false, stage: 'saved', message: 'Đã duyệt và lưu lời giải vào đề.' });
            pendingMatrixDraft = null;
            dialog.close();
            render();
            toast('Đã duyệt và áp dụng thay đổi lên đề.');
          } finally { if (n.isConnected) n.disabled = false; }
          break;
        }
        case 'preflight-jump-question': {
          const qid = n.dataset.id || '', ordinal = Number(n.dataset.ordinal || 0), target = (n.dataset.target || '').toLowerCase();
          const targetQ = (qid && qget(qid)) || (ordinal >= 1 && e.questions[ordinal - 1]) || null;
          const resolvedId = targetQ?.id || qid;
          if (!resolvedId) throw validationError('Không tìm thấy câu hỏi cần sửa trong đề.');
          modalReturnFocus = null; layer2ReturnFocus = null;
          if (dialogLayer2?.open) dialogLayer2.close();
          if (dialog?.open) dialog.close();
          if (viewMode !== 'workspace') { viewMode = 'workspace'; activeRailNav = 'design-workspace'; syncHomeUrl('workspace'); }
          if (['answer', 'explanation', 'rubric', 'source', 'independent'].includes(target)) teacher = true;
          if (target === 'explanation') editingExplanationIds.add(resolvedId);
          selected = resolvedId; selection = null;
          render();
          setTimeout(() => {
            selectQ(resolvedId, true);
            const card = document.querySelector(`.paper [data-q="${CSS.escape(resolvedId)}"]`);
            if (!card) return;
            card.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
            let focusTarget = null;
            if (target === 'answer') {
              focusTarget = card.querySelector('[data-q-field="answer"], [data-q-field="answerText"], [data-q-field="truthValue"], .option-answer-btn');
            } else if (target === 'explanation' || target === 'independent') {
              focusTarget = card.querySelector('[data-q-field="explanation"], [data-action="toggle-solution-edit"], [data-action="q-apply-independent"]');
            } else if (target === 'rubric') {
              focusTarget = card.querySelector('[data-action="rubric"], [data-q-field="rubric"]');
            } else if (target === 'source') {
              focusTarget = card.querySelector('[data-action="open-source-citation"], [data-action="attach-source"], .q-citation-chip, textarea.stem');
            }
            if (!focusTarget) focusTarget = card.querySelector('textarea.stem, [contenteditable="true"], button, input, select');
            focusTarget?.focus?.({ preventScroll: true });
          }, 25);
          break;
        }
        case 'q-apply-independent': {
          const qid = n.dataset.id || selected, q = qget(qid);
          if (!q || !q.independentCheck) throw validationError('Chưa có kết quả đối chiếu độc lập để áp dụng.');
          const candidate = extractIndependentAnswerUpdate(q, q.independentCheck);
          if (!candidate) throw validationError('Lượt đối chiếu chưa có đáp án hợp lệ để áp dụng cho dạng câu này.');
          const idx = e.questions.indexOf(q) + 1;
          change(`Áp dụng đáp án từ lượt giải đối chiếu · Câu ${idx}`, targetExam => {
            const tq = targetExam.questions.find(item => item.id === q.id);
            if (!tq) return;
            if (candidate.type === 'mcq') {
              setQuestionMcqAnswer(targetExam, tq.id, candidate.value);
            } else if (candidate.type === 'truefalse') {
              tq.truthValues = [...candidate.value];
              tq.answer = null;
              tq.answerKnown = true;
              touch(tq);
            } else if (candidate.type === 'short') {
              tq.answerText = candidate.value;
              tq.answer = null;
              tq.answerKnown = true;
              touch(tq);
            }
            const prevIc = tq.independentCheck || {};
            tq.independentCheck = {
              ...prevIc,
              verdict: 'matched',
              matched: true,
              uncertain: false,
              reason: `Đã áp dụng đáp án từ lượt giải độc lập (${candidate.label}).`,
            };
            if (tq.answerReview && tq.answerReview.version === tq.v) tq.answerReview.status = 'reviewed';
            check(targetExam, tq);
          });
          toast(`Đã cập nhật đáp án Câu ${idx} thành ${candidate.label} · Ctrl+Z để hoàn tác.`);
          break;
        }
        case 'approve-ready-questions': {
          const readyIds = e.questions.filter(q => isQuestionReadyForBatchApproval(e, q)).map(q => q.id);
          if (!readyIds.length) {
            toast('Chưa có câu mới đạt chuẩn để duyệt nhanh (các câu còn cảnh báo hoặc lệch đối chiếu được giữ nguyên).');
            break;
          }
          const idSet = new Set(readyIds);
          const now = Date.now();
          change(`Duyệt nhanh ${readyIds.length} câu đạt chuẩn`, targetExam => {
            for (const tq of targetExam.questions) {
              if (!tq || !idSet.has(tq.id)) continue;
              check(targetExam, tq);
              approveQuestion(tq, now);
            }
          });
          toast(`Đã duyệt nhanh ${readyIds.length} câu đạt chuẩn · Ctrl+Z để hoàn tác.`);
          break;
        }
        case 'q-cognitive-rubric': {
          const qid = n.dataset.id || selected, q = qget(qid);
          if (!q) throw Error('Chọn một câu hỏi để đối chiếu mức nhận thức.');
          const idx = e.questions.indexOf(q) + 1;
          modal(`Đối chiếu mức nhận thức · Câu ${idx}`, '<div class="busy"><span class="spinner"></span><p>Đang đối chiếu mức nhận thức theo Rubric môn học…</p></div>');
          await persist().catch(() => { });
          const res = await fetch(`/api/exams/${encodeURIComponent(e.id)}/questions/${encodeURIComponent(q.id)}/cognitive-check`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() },
            body: JSON.stringify({ subject: e.subject || '', declaredLevel: Number.isInteger(q.level) ? q.level : 0, scale: 4 }),
          });
          const payload = await res.json().catch(() => ({}));
          if (!res.ok) throw Error(extractApiErrorMessage(payload, 'Chưa đối chiếu được mức nhận thức cho câu này.'));
          const cog = payload?.cognitive || {};
          const rub = payload?.rubricCheck || {};
          const aligned = cog.aligned !== false;
          const declLabel = cog.declaredLevelName || LEVELS[cog.declaredLevel ?? q.level] || 'Nhận biết';
          const sugLabel = cog.suggestedLevelName || LEVELS[cog.suggestedLevel ?? q.level] || declLabel;
          const ops = Array.isArray(cog.observedOperations) ? cog.observedOperations : [];
          const warnList = Array.isArray(payload?.warnings) ? payload.warnings : [];
          const crit = cog.expectedCriteria || rub.expectedCriteria || {};
          const yccdNote = String(q.requirement || cog.rubricReference?.declared?.learningOutcome || cog.rubricReference?.suggested?.learningOutcome || crit.summary || crit.description || '').trim();
          modal(`Đối chiếu mức nhận thức · Câu ${idx}`, `<div class="cognitive-rubric-card">
   <div class="alert ${aligned ? 'success' : ''}">${aligned ? `✓ Mức khai báo (${esc(declLabel)}) phù hợp với thao tác suy luận của câu hỏi.` : esc(cog.reason || `Mức đang gắn (${declLabel}) có dấu hiệu lệch so với mức gợi ý (${sugLabel}).`)}</div>
   <div class="cognitive-rubric-meta">
    <span class="pill">Môn: <b>${esc(payload.subject || e.subject || 'Chung')}</b></span>
    <span class="pill">Khai báo: <b>${esc(declLabel)}</b></span>
    <span class="pill">Gợi ý: <b>${esc(sugLabel)}</b></span>
    ${cog.estimatedSteps != null ? `<span class="pill">Số bước suy luận: <b>${Number(cog.estimatedSteps) || 1}</b></span>` : ''}
    ${cog.sharedVerb ? `<span class="pill">Động từ nhận thức: <b>${esc(cog.sharedVerb)}</b></span>` : ''}
   </div>
   ${yccdNote ? `<p><b>Yêu cầu cần đạt (YCCĐ):</b> ${esc(yccdNote)}</p>` : ''}
   ${ops.length ? `<div><b>Thao tác nhận thức quan sát được:</b><ul class="cognitive-ops-list">${ops.map(op => `<li>${esc(typeof op === 'string' ? op : (op?.label || op?.operation || JSON.stringify(op)))}</li>`).join('')}</ul></div>` : ''}
   ${warnList.length ? `<div class="alert">${warnList.map(w => `<div>${esc(typeof w === 'string' ? w : (w?.message || ''))}</div>`).filter(Boolean).join('')}</div>` : ''}
  </div>${foot((!aligned && Number.isInteger(cog.suggestedLevel) ? button('q-change-level-pick', `Chuyển sang mức ${sugLabel}`, 'primary', `data-id="${esc(q.id)}" data-target-level="${cog.suggestedLevel}"`) : '') + button('close', 'Đóng'))}`);
          break;
        }
        case 'shortcuts-help': {
          modal('Phím tắt bàn soạn', '<p class="hint">Sử dụng các tổ hợp phím sau để soạn đề nhanh hơn (trên macOS dùng <b>Cmd</b> thay cho <b>Ctrl</b>).</p><div class="shortcuts-grid">' + [
            ['Lưu đề tại máy', 'Ctrl + S'],
            ['Mở bảng lệnh nhanh', 'Ctrl + K'],
            ['Tìm và thay thế trong đề', 'Ctrl + H'],
            ['Hoàn tác thao tác gần nhất', 'Ctrl + Z'],
            ['Làm lại thao tác vừa hoàn tác', 'Ctrl + Y · Ctrl + Shift + Z'],
            ['Đóng hộp thoại hoặc trình đơn', 'Esc'],
          ].map(([lbl, keys]) => `<div class="shortcut-row"><span>${esc(lbl)}</span><span class="shortcut-keys">${keys.split(' · ').map(combo => `<kbd>${esc(combo)}</kbd>`).join(' / ')}</span></div>`).join('') + '</div>' + foot(button('close', 'Đã hiểu', 'primary')));
          break;
        }
        default: break;
      }
    }
      document.addEventListener('click', async event => {
        const n = event.target.closest('[data-action]');
        if (!n) return;
        if (n.dataset.action === 'math-inline-edit') {
          const domSel = window.getSelection?.();
          if (domSel && !domSel.isCollapsed && domSel.toString().trim()) return;
          if (event.detail > 0) {
            const visual = n.querySelector('.katex-html') || n.querySelector('.katex');
            if (visual) {
              const hitInside = visual.contains(event.target);
              const rect = visual.getBoundingClientRect();
              const inRect = event.clientX >= rect.left - 1 && event.clientX <= rect.right + 1 && event.clientY >= rect.top - 1 && event.clientY <= rect.bottom + 1;
              if (!hitInside || !inRect) {
                event.preventDefault();
                placeEditorCursorAtPoint(n.dataset.editorKey, event.clientX, event.clientY);
                return;
              }
            }
          }
        }
        event.preventDefault();
        try { await handleAction(n.dataset.action, n); } catch (err) { if (!err?.isValidation) console.error(err); const cleanErr = formatTeacherError(err, friendlyClientMessage(err)); toast(cleanErr); if (dialog.open && dialog.querySelector('.busy')) modal('Chưa thực hiện được', `<div class="alert">${esc(cleanErr)}</div><p class="hint">Chưa áp dụng thay đổi. Có thể điều chỉnh kết nối hoặc thử lại.</p>`); }
      });
      document.addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && !event.isComposing) { const btnEl = event.target.closest?.('.saved[data-action], .solution-short-view[data-action], .solution-steps-view[data-action]'); if (btnEl) { event.preventDefault(); btnEl.click(); } } });
      function restoreEmptyExamTitle(n) { const prevTitle = exam().title; n.value = prevTitle; n.removeAttribute('aria-invalid'); document.querySelectorAll('[data-exam-field="title"]').forEach(other => { other.value = prevTitle; other.removeAttribute('aria-invalid'); }); updateSaveBadges(); toast('Tên đề thi không được để trống — đã giữ lại tên cũ.'); }
      document.addEventListener('input', event => { const n = event.target; if (n.matches('textarea.stem,textarea.instructions')) { autosize(); document.dispatchEvent(new Event('editor-content-changed')); } if (n.dataset.examField === 'title') { if (!n.value.trim()) { clearTimeout(inlineTimer); n.setAttribute('aria-invalid', 'true'); updateSaveBadges('Nhập tên đề thi…', 'pending'); return; } n.removeAttribute('aria-invalid'); } if (n.dataset.qField || n.dataset.examField) { updateSaveBadges('Đang soạn…', db.hasStateConflict() ? 'conflict' : 'pending'); clearTimeout(inlineTimer); inlineTimer = setTimeout(() => n.dispatchEvent(new Event('change', { bubbles: true })), 450); } });
      document.addEventListener('focusout', event => { const n = event.target; if (n?.dataset?.examField === 'title' && !n.value.trim()) restoreEmptyExamTitle(n); });
      document.addEventListener('change', async event => { const n = event.target; try { if (n.dataset.qField || n.dataset.examField) clearTimeout(inlineTimer); if (n.dataset.examField) { const f = n.dataset.examField; if (f === 'title') { const clean = n.value.trim(); if (!clean) { restoreEmptyExamTitle(n); return; } if (clean !== exam().title) change('Sửa tên đề', e => { e.title = clean; }, { renderPage: false }); } else if (n.value !== exam()[f]) change('Sửa hướng dẫn', e => { e[f] = n.value; }, { renderPage: false }); if ($('.breadcrumb b')) $('.breadcrumb b').textContent = exam().title; const hdrTitle = $('.header-title'); if (hdrTitle && !hdrTitle.matches('input,textarea')) hdrTitle.textContent = exam().title; } if (n.dataset.examField === 'title') document.querySelectorAll('[data-exam-field="title"]').forEach(other => { other.removeAttribute('aria-invalid'); if (other !== n) other.value = exam().title; }); if (n.dataset.qField === 'answer' && (!qget(n.dataset.id)?.type || qget(n.dataset.id)?.type === 'mcq') && n.value !== '') { const q = qget(n.dataset.id), idx = Number(n.value); if (q.answer !== idx || q.answerKnown === false) { change('Đổi đáp án lưu', e => { setQuestionMcqAnswer(e, q.id, idx); check(e, q); }, { renderPage: false }); } refreshInline(); return; } if (n.dataset.qField === 'solutionSteps') { const q = qget(n.dataset.id); if (!q) return; const steps = String(n.value || '').split(/\r?\n+/).map(s => s.trim()).filter(Boolean); const prev = Array.isArray(q.solutionSteps) ? q.solutionSteps : []; if (JSON.stringify(prev) === JSON.stringify(steps)) return; change('Sửa lời giải từng bước câu ' + (exam().questions.indexOf(q) + 1), () => { if (steps.length) q.solutionSteps = steps; else delete q.solutionSteps; touch(q); check(exam(), q); }, { renderPage: false }); setTimeout(() => { if (!dialog.open) refreshInline(); }, 500); return; } if (n.dataset.qField) { const q = qget(n.dataset.id), f = n.dataset.qField; const value = f === 'answer' ? (n.value === '' ? null : Number(n.value)) : f === 'truthValue' ? (n.value === '' ? null : n.value === 'true') : n.value; const curTf = q.answerKnown === false && q.truthValues?.every(x => typeof x === 'boolean') ? null : q.truthValues?.[Number(n.dataset.index)]; const equal = f === 'option' ? q.options[Number(n.dataset.index)] === value : f === 'truthValue' ? curTf === value : f === 'answer' ? q[f] === value && q.answerKnown === (value !== null) : f === 'answerText' ? (q.answerText || '') === value && q.answerKnown === Boolean(String(value).trim()) : q[f] === value; if (equal) return; change('Sửa ' + (f === 'stem' ? 'thân câu' : f === 'option' ? 'phương án' : f === 'answer' ? 'đáp án' : f === 'answerText' ? 'đáp án ngắn' : f === 'truthValue' ? 'đáp án đúng–sai' : 'giải thích') + ' câu ' + (exam().questions.indexOf(q) + 1), () => { if (f === 'option') q.options[Number(n.dataset.index)] = value; else if (f === 'truthValue') { if (!Array.isArray(q.truthValues) || q.truthValues.length !== 4 || (q.answerKnown === false && q.truthValues.every(x => typeof x === 'boolean'))) q.truthValues = [null, null, null, null]; q.truthValues[Number(n.dataset.index)] = value; q.answer = null; q.answerKnown = q.truthValues.every(x => typeof x === 'boolean'); } else q[f] = value; if (f === 'answer') q.answerKnown = value !== null; if (f === 'answerText') { q.answerKnown = !!String(value).trim(); if (q.type === 'short') q.answer = null; } if (f === 'stem' && q.rule && !q.rule.startsWith('math-')) { q.dataLinked = true; q.rule = null; } touch(q); check(exam(), q); }, { renderPage: false }); if (f === 'explanation') { const explPreview = document.querySelector(`[data-explanation-preview="${CSS.escape(q.id)}"]`); if (explPreview) { const rendered = renderMarkdownKatexHTML(q.explanation); explPreview.innerHTML = rendered; explPreview.hidden = !rendered; } } selection = null; setTimeout(() => { if (!dialog.open) refreshInline(); }, 500); } if (n.id === 'source-page-select' && activeSourceViewer) { await showSource(activeSourceViewer.docId, activeSourceViewer.qid, Math.max(1, Number(n.value) || 1), activeSourceViewer.quote); return; } if (n.id === 'workflow-status-select') { const nextStatus = normalizeWorkflowStatus(n.value); if (nextStatus === n.value && nextStatus !== normalizeWorkflowStatus(exam().workflowStatus)) { change('Đổi trạng thái đề sang ' + (WORKFLOW_STATUS_LABELS[nextStatus] || nextStatus), e => { e.workflowStatus = nextStatus; e.approvalStatus = nextStatus === 'approved' || nextStatus === 'printed' ? 'approved' : 'draft'; }); } return; } if (n.matches('[data-audio-target-select]')) { const form = n.closest('#audio-attach-form'); if (form) { const val = String(n.value || 'exam'); if (val.startsWith('question:')) syncAudioModalScope(form, 'question', val.slice('question:'.length)); else syncAudioModalScope(form, 'exam', ''); } return; } if (n.id === 'doc-file' && n.files[0]) await importFile(n.files[0]); if (n.id === 'scan-doc') await showExtract(n.value); } catch (err) { toast(formatTeacherError(err, friendlyClientMessage(err))); } });
      function captureSelection(event) { const n = event.target; if (!n.matches('textarea.stem')) return; const q = qget(n.dataset.id); if (!q) return; const start = n.selectionStart, end = n.selectionEnd; if (start === end) return; selected = q.id; selection = { id: q.id, version: q.v, field: 'stem', start, end, text: n.value.slice(start, end) }; $('.assistant-body').innerHTML = rightHTML(); refreshReferenceScope(mvpContext); refreshWorkbench(); document.querySelectorAll('.question').forEach(el => el.classList.toggle('selected', el.dataset.q === selected)); document.querySelectorAll('.outline-item').forEach(el => el.classList.toggle('active', el.dataset.id === selected)); }
      document.addEventListener('pointerdown', event => {
        if (event.button && event.button !== 0) return;
        const qEl = event.target.closest?.('.paper [data-q]');
        if (!qEl || event.target.closest?.('button,a,[data-action],summary,select,input,label')) return;
        const qid = qEl.dataset.q;
        if (qid && qid !== selected && qget(qid)) selectQ(qid, false);
      });
      document.addEventListener('mouseup', captureSelection); document.addEventListener('keyup', captureSelection);
      document.addEventListener('submit', async event => {
        event.preventDefault(); const f = event.target, e = exam(); try {
          if (await handleHomeSubmit(f, mvpContext)) return; if (handleStudioSubmit(f)) return; if (await handleWorkbenchSubmit(f)) return; if (await handleMVPSubmit(f)) return; if (f.id === 'chat-form') { const text = $('#chat-input').value.trim(); if (!text) return; addChat('user', text); if (/^đổi thành\s*:/i.test(text)) { const s = currentScope(); if (!s) { addChat('assistant', 'Chọn một câu trước khi thay nội dung.'); render(); return; } pending = { ...s, type: 'replace' }; previewReplace(text.replace(/^đổi thành\s*:\s*/i, '')); render(); } else if (/^kiểm tra/i.test(text) && selected) { runCheck(selected); } else { addChat('assistant', 'Chưa kết nối AI nên tôi chưa thể thực hiện yêu cầu tự do này. Thầy cô có thể chọn chữ và bấm “Sửa phần đã chọn”, hoặc nhập “Đổi thành: …” để xem trước thay đổi. Các nút kiểm tra, dữ kiện và đối chiếu đang hoạt động tại máy.'); render(); } return; }
          if (f.id === 'audio-attach-form') {
            const submitBtn = f.querySelector('button[type="submit"]');
            if (submitBtn?.disabled) return;
            if (submitBtn) submitBtn.disabled = true;
            let closed = false;
            try {
              const fd = new FormData(f);
              const rawTarget = String(fd.get('targetScope') || '').trim();
              const scope = rawTarget === 'exam' ? 'exam' : rawTarget.startsWith('question:') ? 'question' : (f.dataset.scope || 'question');
              const qid = rawTarget.startsWith('question:') ? rawTarget.slice('question:'.length) : rawTarget === 'exam' ? '' : (f.dataset.id || '');
              const file = f.elements.audioFile?.files?.[0];
              const title = String(fd.get('title') || '').trim();
              const maxPlays = Number(fd.get('maxPlays') || 2);
              const curTarget = scope === 'exam' ? e : qget(qid);
              if (scope === 'question' && !curTarget) throw validationError('Không tìm thấy câu hỏi cần gắn Audio.');
              let meta;
              if (file && file.size === 0) throw validationError('Tệp âm thanh đang trống (0 byte).');
              if (file && file.size > 0) {
                const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
                const typeHint = /\.(mp3|wav)$/i.test(file.name || '') ? file.name : (file.type || file.name || '');
                if (!hasValidAudioMagicBytes(head, typeHint) || (file.type && /^audio\//i.test(file.type) && !hasValidAudioMagicBytes(head, file.type))) {
                  throw validationError('Tệp âm thanh bị hỏng hoặc không đúng định dạng .mp3 / .wav hợp lệ.');
                }
                const fid = 'aud-' + uid();
                meta = buildAudioAttachmentMeta({ fileId: fid, filename: file.name, mimeType: file.type, sizeBytes: file.size, maxPlays, title });
                const dataUri = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || '')); r.onerror = () => rej(Error('Không đọc được tệp âm thanh.')); r.readAsDataURL(file); });
                await db.put('file:' + fid, dataUri);
              } else if (curTarget?.audio) {
                meta = buildAudioAttachmentMeta({ ...curTarget.audio, maxPlays, title });
              } else {
                throw validationError('Chọn một tệp âm thanh .mp3 hoặc .wav.');
              }
              change('Gắn Audio nghe', target => {
                if (scope === 'exam') {
                  target.audio = meta;
                  target.passages = Array.isArray(target.passages) ? target.passages.filter(p => p?.id !== 'exam-listening') : [];
                  target.passages.unshift({ id: 'exam-listening', title: meta.title || meta.filename || 'Bài nghe', audio: clone(meta) });
                } else {
                  const q = target.questions.find(x => x.id === qid);
                  if (q) { q.audio = meta; touch(q); }
                }
              });
              if (persistRunning) await saveChain;
              dialog.close();
              closed = true;
              const qIdx = scope === 'question' ? e.questions.findIndex(x => x.id === qid) : -1;
              toast(scope === 'exam' ? 'Đã lưu Audio nghe vào đề.' : `Đã lưu Audio nghe cho Câu ${qIdx + 1}.`);
            } finally {
              if (!closed && submitBtn?.isConnected) submitBtn.disabled = false;
            }
            return;
          }
          document.addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && !event.isComposing) { const btnEl = event.target.closest?.('.saved[data-action], .solution-short-view[data-action], .solution-steps-view[data-action]'); if (btnEl) { event.preventDefault(); btnEl.click(); } } });
          function restoreEmptyExamTitle(n) { const prevTitle = exam().title; n.value = prevTitle; n.removeAttribute('aria-invalid'); document.querySelectorAll('[data-exam-field="title"]').forEach(other => { other.value = prevTitle; other.removeAttribute('aria-invalid'); }); updateSaveBadges(); toast('Tên đề thi không được để trống — đã giữ lại tên cũ.'); }
          document.addEventListener('input', event => { const n = event.target; if (n.matches('textarea.stem,textarea.instructions')) { autosize(); document.dispatchEvent(new Event('editor-content-changed')); } if (n.dataset.examField === 'title') { if (!n.value.trim()) { clearTimeout(inlineTimer); n.setAttribute('aria-invalid', 'true'); updateSaveBadges('Nhập tên đề thi…', 'pending'); return; } n.removeAttribute('aria-invalid'); } if (n.dataset.qField || n.dataset.examField) { updateSaveBadges('Đang soạn…', db.hasStateConflict() ? 'conflict' : 'pending'); clearTimeout(inlineTimer); inlineTimer = setTimeout(() => n.dispatchEvent(new Event('change', { bubbles: true })), 450); } });
          document.addEventListener('focusout', event => { const n = event.target; if (n?.dataset?.examField === 'title' && !n.value.trim()) restoreEmptyExamTitle(n); });
          document.addEventListener('change', async event => { const n = event.target; try { if (n.dataset.qField || n.dataset.examField) clearTimeout(inlineTimer); if (n.dataset.examField) { const f = n.dataset.examField; if (f === 'title') { const clean = n.value.trim(); if (!clean) { restoreEmptyExamTitle(n); return; } if (clean !== exam().title) change('Sửa tên đề', e => { e.title = clean; }, { renderPage: false }); } else if (n.value !== exam()[f]) change('Sửa hướng dẫn', e => { e[f] = n.value; }, { renderPage: false }); if ($('.breadcrumb b')) $('.breadcrumb b').textContent = exam().title; const hdrTitle = $('.header-title'); if (hdrTitle && !hdrTitle.matches('input,textarea')) hdrTitle.textContent = exam().title; } if (n.dataset.examField === 'title') document.querySelectorAll('[data-exam-field="title"]').forEach(other => { other.removeAttribute('aria-invalid'); if (other !== n) other.value = exam().title; }); if (n.dataset.qField === 'answer' && (!qget(n.dataset.id)?.type || qget(n.dataset.id)?.type === 'mcq') && n.value !== '') { const q = qget(n.dataset.id), idx = Number(n.value); if (q.answer !== idx || q.answerKnown === false) { change('Đổi đáp án lưu', e => { setQuestionMcqAnswer(e, q.id, idx); check(e, q); }, { renderPage: false }); } refreshInline(); return; } if (n.dataset.qField === 'solutionSteps') { const q = qget(n.dataset.id); if (!q) return; const steps = String(n.value || '').split(/\r?\n+/).map(s => s.trim()).filter(Boolean); const prev = Array.isArray(q.solutionSteps) ? q.solutionSteps : []; if (JSON.stringify(prev) === JSON.stringify(steps)) return; change('Sửa lời giải từng bước câu ' + (exam().questions.indexOf(q) + 1), () => { if (steps.length) q.solutionSteps = steps; else delete q.solutionSteps; touch(q); check(exam(), q); }, { renderPage: false }); setTimeout(() => { if (!dialog.open) refreshInline(); }, 500); return; } if (n.dataset.qField) { const q = qget(n.dataset.id), f = n.dataset.qField; const value = f === 'answer' ? (n.value === '' ? null : Number(n.value)) : f === 'truthValue' ? (n.value === '' ? null : n.value === 'true') : n.value; const curTf = q.answerKnown === false && q.truthValues?.every(x => typeof x === 'boolean') ? null : q.truthValues?.[Number(n.dataset.index)]; const equal = f === 'option' ? q.options[Number(n.dataset.index)] === value : f === 'truthValue' ? curTf === value : f === 'answer' ? q[f] === value && q.answerKnown === (value !== null) : f === 'answerText' ? (q.answerText || '') === value && q.answerKnown === Boolean(String(value).trim()) : q[f] === value; if (equal) return; change('Sửa ' + (f === 'stem' ? 'thân câu' : f === 'option' ? 'phương án' : f === 'answer' ? 'đáp án' : f === 'answerText' ? 'đáp án ngắn' : f === 'truthValue' ? 'đáp án đúng–sai' : 'giải thích') + ' câu ' + (exam().questions.indexOf(q) + 1), () => { if (f === 'option') q.options[Number(n.dataset.index)] = value; else if (f === 'truthValue') { if (!Array.isArray(q.truthValues) || q.truthValues.length !== 4 || (q.answerKnown === false && q.truthValues.every(x => typeof x === 'boolean'))) q.truthValues = [null, null, null, null]; q.truthValues[Number(n.dataset.index)] = value; q.answer = null; q.answerKnown = q.truthValues.every(x => typeof x === 'boolean'); } else q[f] = value; if (f === 'answer') q.answerKnown = value !== null; if (f === 'answerText') { q.answerKnown = !!String(value).trim(); if (q.type === 'short') q.answer = null; } if (f === 'stem' && q.rule && !q.rule.startsWith('math-')) { q.dataLinked = true; q.rule = null; } touch(q); check(exam(), q); }, { renderPage: false }); if (f === 'explanation') { const explPreview = document.querySelector(`[data-explanation-preview="${CSS.escape(q.id)}"]`); if (explPreview) { const rendered = renderMarkdownKatexHTML(q.explanation); explPreview.innerHTML = rendered; explPreview.hidden = !rendered; } } selection = null; setTimeout(() => { if (!dialog.open) refreshInline(); }, 500); } if (n.id === 'source-page-select' && activeSourceViewer) { await showSource(activeSourceViewer.docId, activeSourceViewer.qid, Math.max(1, Number(n.value) || 1), activeSourceViewer.quote); return; } if (n.id === 'workflow-status-select') { const nextStatus = normalizeWorkflowStatus(n.value); if (nextStatus === n.value && nextStatus !== normalizeWorkflowStatus(exam().workflowStatus)) { change('Đổi trạng thái đề sang ' + (WORKFLOW_STATUS_LABELS[nextStatus] || nextStatus), e => { e.workflowStatus = nextStatus; e.approvalStatus = nextStatus === 'approved' || nextStatus === 'printed' ? 'approved' : 'draft'; }); } return; } if (n.matches('[data-audio-target-select]')) { const form = n.closest('#audio-attach-form'); if (form) { const val = String(n.value || 'exam'); if (val.startsWith('question:')) syncAudioModalScope(form, 'question', val.slice('question:'.length)); else syncAudioModalScope(form, 'exam', ''); } return; } if (n.id === 'doc-file' && n.files[0]) await importFile(n.files[0]); if (n.id === 'scan-doc') await showExtract(n.value); } catch (err) { toast(formatTeacherError(err, friendlyClientMessage(err))); } });
          function captureSelection(event) { const n = event.target; if (!n.matches('textarea.stem')) return; const q = qget(n.dataset.id); if (!q) return; const start = n.selectionStart, end = n.selectionEnd; if (start === end) return; selected = q.id; selection = { id: q.id, version: q.v, field: 'stem', start, end, text: n.value.slice(start, end) }; $('.assistant-body').innerHTML = rightHTML(); refreshReferenceScope(mvpContext); refreshWorkbench(); document.querySelectorAll('.question').forEach(el => el.classList.toggle('selected', el.dataset.q === selected)); document.querySelectorAll('.outline-item').forEach(el => el.classList.toggle('active', el.dataset.id === selected)); }
          document.addEventListener('pointerdown', event => {
            if (event.button && event.button !== 0) return;
            const qEl = event.target.closest?.('.paper [data-q]');
            if (!qEl || event.target.closest?.('button,a,[data-action],summary,select,input,label')) return;
            const qid = qEl.dataset.q;
            if (qid && qid !== selected && qget(qid)) selectQ(qid, false);
          });
          document.addEventListener('mouseup', captureSelection); document.addEventListener('keyup', captureSelection);
          document.addEventListener('submit', async event => {
            event.preventDefault(); const f = event.target, e = exam(); try {
              if (await handleHomeSubmit(f, mvpContext)) return; if (handleStudioSubmit(f)) return; if (await handleWorkbenchSubmit(f)) return; if (await handleMVPSubmit(f)) return; if (f.id === 'chat-form') { const text = $('#chat-input').value.trim(); if (!text) return; addChat('user', text); if (/^đổi thành\s*:/i.test(text)) { const s = currentScope(); if (!s) { addChat('assistant', 'Chọn một câu trước khi thay nội dung.'); render(); return; } pending = { ...s, type: 'replace' }; previewReplace(text.replace(/^đổi thành\s*:\s*/i, '')); render(); } else if (/^kiểm tra/i.test(text) && selected) { runCheck(selected); } else { addChat('assistant', 'Chưa kết nối AI nên tôi chưa thể thực hiện yêu cầu tự do này. Thầy cô có thể chọn chữ và bấm “Sửa phần đã chọn”, hoặc nhập “Đổi thành: …” để xem trước thay đổi. Các nút kiểm tra, dữ kiện và đối chiếu đang hoạt động tại máy.'); render(); } return; }
              if (f.id === 'audio-attach-form') {
                const submitBtn = f.querySelector('button[type="submit"]');
                if (submitBtn?.disabled) return;
                if (submitBtn) submitBtn.disabled = true;
                let closed = false;
                try {
                  const fd = new FormData(f);
                  const rawTarget = String(fd.get('targetScope') || '').trim();
                  const scope = rawTarget === 'exam' ? 'exam' : rawTarget.startsWith('question:') ? 'question' : (f.dataset.scope || 'question');
                  const qid = rawTarget.startsWith('question:') ? rawTarget.slice('question:'.length) : rawTarget === 'exam' ? '' : (f.dataset.id || '');
                  const file = f.elements.audioFile?.files?.[0];
                  const title = String(fd.get('title') || '').trim();
                  const maxPlays = Number(fd.get('maxPlays') || 2);
                  const curTarget = scope === 'exam' ? e : qget(qid);
                  if (scope === 'question' && !curTarget) throw validationError('Không tìm thấy câu hỏi cần gắn Audio.');
                  let meta;
                  if (file && file.size === 0) throw validationError('Tệp âm thanh đang trống (0 byte).');
                  if (file && file.size > 0) {
                    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
                    const typeHint = /\.(mp3|wav)$/i.test(file.name || '') ? file.name : (file.type || file.name || '');
                    if (!hasValidAudioMagicBytes(head, typeHint) || (file.type && /^audio\//i.test(file.type) && !hasValidAudioMagicBytes(head, file.type))) {
                      throw validationError('Tệp âm thanh bị hỏng hoặc không đúng định dạng .mp3 / .wav hợp lệ.');
                    }
                    const fid = 'aud-' + uid();
                    meta = buildAudioAttachmentMeta({ fileId: fid, filename: file.name, mimeType: file.type, sizeBytes: file.size, maxPlays, title });
                    const dataUri = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || '')); r.onerror = () => rej(Error('Không đọc được tệp âm thanh.')); r.readAsDataURL(file); });
                    await db.put('file:' + fid, dataUri);
                  } else if (curTarget?.audio) {
                    meta = buildAudioAttachmentMeta({ ...curTarget.audio, maxPlays, title });
                  } else {
                    throw validationError('Chọn một tệp âm thanh .mp3 hoặc .wav.');
                  }
                  change('Gắn Audio nghe', target => {
                    if (scope === 'exam') {
                      target.audio = meta;
                      target.passages = Array.isArray(target.passages) ? target.passages.filter(p => p?.id !== 'exam-listening') : [];
                      target.passages.unshift({ id: 'exam-listening', title: meta.title || meta.filename || 'Bài nghe', audio: clone(meta) });
                    } else {
                      const q = target.questions.find(x => x.id === qid);
                      if (q) { q.audio = meta; touch(q); }
                    }
                  });
                  if (persistRunning) await saveChain;
                  dialog.close();
                  closed = true;
                  const qIdx = scope === 'question' ? e.questions.findIndex(x => x.id === qid) : -1;
                  toast(scope === 'exam' ? 'Đã lưu Audio nghe vào đề.' : `Đã lưu Audio nghe cho Câu ${qIdx + 1}.`);
                } finally {
                  if (!closed && submitBtn?.isConnected) submitBtn.disabled = false;
                }
                return;
              }
              if (f.id === 'matrix-form') { const rows = readMatrixFormRows(f); const confirmed = Boolean($('#matrix-confirm')?.checked); const syncPoints = $('#matrix-sync-points') ? Boolean($('#matrix-sync-points').checked) : true; let updatedPointCount = 0; clearReverseMatrixReport(e.id); change('Cập nhật ma trận' + (confirmed ? ' đã xác nhận' : ' (nháp)'), targetExam => { targetExam.matrix = rows; targetExam.matrixConfirmed = confirmed; if (syncPoints) updatedPointCount = syncMatrixPointsToQuestions(targetExam, rows); }); dialog.close(); tab = 'outline'; render(); if (confirmed) { toast(updatedPointCount ? `Đã lưu & xác nhận ma trận · đã cập nhật điểm cho ${updatedPointCount} câu (Ctrl+Z để hoàn tác).` : 'Đã lưu & xác nhận ma trận đề.'); } else { toast(updatedPointCount ? `Đã lưu nháp ma trận (chưa xác nhận) · đã cập nhật điểm cho ${updatedPointCount} câu. Hãy tích “Tôi xác nhận cơ cấu này” để chốt cơ cấu đề.` : 'Đã lưu nháp ma trận (chưa xác nhận). Hãy tích “Tôi xác nhận cơ cấu này” để chốt cơ cấu đề.'); } return; }
              if (f.id === 'meta-form') { const v = Object.fromEntries(new FormData(f)); const cleanTitle = String(v.title || '').trim(); if (!cleanTitle) throw validationError('Tên đề thi không được để trống.'); v.title = cleanTitle; const saveDefault = Boolean(f.elements.saveProfileDefault?.checked); const showAdminHeaderOnWeb = Boolean(f.elements.showAdminHeaderOnWeb?.checked); delete v.saveProfileDefault; delete v.showAdminHeaderOnWeb; v.minutes = Number(v.minutes); if (saveDefault) { state.teacherProfile = { ...(state.teacherProfile || {}), school: String(v.school || '').trim(), department: String(v.department || '').trim(), layout: clone(e.layout || state.teacherProfile?.layout || null) }; } change('Sửa thông tin đề', e => { Object.assign(e, v); e.layout = { ...(e.layout || {}), showAdminHeaderOnWeb }; e.workflowStatus = normalizeWorkflowStatus(e.workflowStatus); e.approvalStatus = ['approved', 'printed'].includes(e.workflowStatus) ? 'approved' : 'draft'; }); dialog.close(); return; }
              if (f.id === 'inline-question-edit-form') {
                const q = qget(f.dataset.id); if (!q) throw validationError('Không tìm thấy câu hỏi cần lưu.');
                const fd = new FormData(f), nextStem = String(fd.get('stem') || '').trim();
                if (!nextStem) throw validationError('Nội dung câu hỏi không được để trống.');
                change('Sửa câu ' + (e.questions.indexOf(q) + 1), targetExam => {
                  const tq = targetExam.questions.find(item => item.id === q.id); if (!tq) return;
                  if (tq.stem !== nextStem) { tq.stem = nextStem; delete tq.richDoc; tq.runs = null; }
                  const qType = tq.type || 'mcq';
                  if ((qType === 'mcq' || qType === 'truefalse') && Array.isArray(tq.options)) {
                    const nextOpts = tq.options.map((oldVal, j) => fd.has('opt-' + j) ? String(fd.get('opt-' + j) || '') : oldVal);
                    if (nextOpts.some((v, j) => v !== tq.options[j])) { tq.options = nextOpts; delete tq.optionDocs; }
                  }
                  if (qType === 'mcq') {
                    const rawAns = String(fd.get('answer') ?? '');
                    tq.answer = rawAns === '' ? null : Number(rawAns);
                    tq.answerKnown = Number.isInteger(tq.answer);
                  } else if (qType === 'short') {
                    const ansText = String(fd.get('answerText') ?? '');
                    tq.answerText = ansText; tq.answer = null; tq.answerKnown = Boolean(ansText.trim());
                  } else if (qType === 'truefalse') {
                    const nextTf = [0, 1, 2, 3].map(j => { const v = String(fd.get('tf-' + j) ?? ''); return v === 'true' ? true : v === 'false' ? false : null; });
                    tq.truthValues = nextTf; tq.answer = null; tq.answerKnown = nextTf.every(x => typeof x === 'boolean');
                  }
                  const nextExpl = String(fd.get('explanation') ?? '');
                  if ((tq.explanation || '') !== nextExpl) { tq.explanation = nextExpl; delete tq.explanationDoc; }
                  const stepsLines = String(fd.get('solutionSteps') ?? '').split(/\r?\n+/).map(s => s.trim()).filter(Boolean);
                  if (stepsLines.length) tq.solutionSteps = stepsLines; else delete tq.solutionSteps;
                  delete tq.solutionStepsDoc;
                  touch(tq); check(targetExam, tq);
                });
                dialog.close(); refreshInline(); toast('Đã lưu thay đổi câu hỏi.');
                return;
              }
              if (f.id === 'q-meta-form') { const q = qget(f.dataset.id), v = Object.fromEntries(new FormData(f)); const prevType = q.type || 'mcq'; const lostChoices = ['mcq', 'truefalse'].includes(prevType) && ['short', 'essay'].includes(v.type) && ((Array.isArray(q.options) && q.options.some(o => String(o || '').trim() !== '')) || (q.answerKnown !== false && Number.isInteger(q.answer)) || (Array.isArray(q.truthValues) && q.truthValues.some(x => typeof x === 'boolean'))); change('Cập nhật thuộc tính câu ' + (e.questions.indexOf(q) + 1), () => { q.topic = v.topic.trim(); q.level = Number(v.level); q.points = Number(v.points); q.lockPosition = Boolean(f.elements.lockPosition?.checked); const nextChoiceGroup = String(v.choiceGroup || '').trim(); if (nextChoiceGroup) q.choiceGroup = nextChoiceGroup; else delete q.choiceGroup; applyQuestionPassageFields(e, q, v.passageGroup, v.passageTitle, v.passageText); const sameType = (q.type || 'mcq') === v.type, previousAnswer = q.answerKnown === false ? null : q.answer; normalizeQuestionTypeTransition(q, v); const srcPage = Math.max(1, Number(v.page) || 1); q.source = v.docId ? { ...(q.source?.docId === v.docId ? q.source : {}), docId: v.docId, page: srcPage, location: v.location } : null; q.explanation = v.explanation; touch(q); if (sameType && q.type === 'mcq' && q.answerKnown && q.answer !== previousAnswer) { if (!Object.hasOwn(q, 'answerOriginal')) q.answerOriginal = q.answerReview?.originalAnswer ?? q.answerReview?.previousAnswer ?? previousAnswer; q.answerReview = { version: q.v, originalAnswer: q.answerOriginal, previousAnswer, answer: q.answer, status: 'pending', at: Date.now() }; } check(e, q); }); dialog.close(); if (lostChoices) toast('Đã đổi loại câu và xóa phương án trắc nghiệm cũ (bấm Ctrl+Z để hoàn tác).'); return; }
              if (f.id === 'data-form') { flushEditor(); if (f.dataset.exam !== e.id || Number(f.dataset.revision) !== e.revision) throw validationError('Dữ liệu đề đã đổi. Mở lại Sửa dữ kiện.'); showDataPreview([...f.querySelectorAll('[data-data-index]')].map(input => input.valueAsNumber)); return; }
              if (f.id === 'quick-attach-source-form') { const q = qget(f.dataset.id), v = Object.fromEntries(new FormData(f)), doc = e.docs.find(d => d.id === v.docId); if (q && doc) { const srcPage = Math.max(1, Number(v.page) || 1); change('Gắn nguồn cho câu ' + (e.questions.indexOf(q) + 1), () => { q.source = { docId: doc.id, version: doc.version || 1, page: srcPage, location: String(v.location || '').trim() || `Trang ${srcPage} · ${doc.name}`, ...(String(v.quote || '').trim() ? { quote: String(v.quote).trim() } : {}) }; touch(q); check(e, q); }); } dialog.close(); return; }
              if (f.id === 'notebook-source-form') { const ensureTarget = () => { if (exam() !== e) throw Error('Đề đang mở đã đổi. Nguồn chưa được thêm vào đề; hãy nhập lại link trong đề cần dùng.'); }; ensureTarget(); const submit = f.querySelector('[type=submit]'), url = String(new FormData(f).get('url') || '').trim(); if (!f.elements.consent.checked) throw Error('Xác nhận quyền truy cập nguồn trước khi nhập.'); submit.disabled = true; submit.textContent = 'Đang đọc nguồn…'; try { const response = await fetch('/api/notebook/source', { method: 'POST', headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() }, body: JSON.stringify({ url, consent: true }) }); const payload = await response.json().catch(() => ({})); if (!response.ok) throw Error(payload.error || payload.detail || 'Không đọc được nguồn này.'); const pages = Array.isArray(payload.pages) ? payload.pages : [], text = pages.map(page => String(page.text || '').trim()).filter(Boolean).join('\n\n'); if (!text) throw Error('Nguồn chưa có nội dung chữ để dùng.'); const d = { id: uid(), name: String(payload.title || new URL(url).hostname).slice(0, 180), kind: 'text', text, pages, sourceUrl: String(payload.url || url), sourceType: String(payload.sourceType || 'web'), contentType: payload.contentType, resolvedUrl: payload.resolvedUrl, sourceOrigin: 'external_link', sourceFetchedAt: payload.fetchedAt || new Date().toISOString(), sample: false, version: 1 }; ensureTarget(); change('Thêm nguồn ' + d.name, e => e.docs.push(d)); tab = 'outline'; render(); await showSource(d.id); toast('Đã đọc nguồn · mở Trợ lý AI để chọn nguồn dùng cho đề.'); } finally { if (submit.isConnected) { submit.disabled = false; submit.textContent = 'Đọc và thêm nguồn'; } } return; }
              if (f.id === 'paste-doc-form') { const v = Object.fromEntries(new FormData(f)), d = { id: uid(), name: v.name.trim(), text: v.text, kind: 'text', sample: false }; change('Thêm tư liệu nhập tay', e => e.docs.push(d)); tab = 'outline'; render(); await showSource(d.id); return; }
              if (f.id === 'pref-form') { if (!$('#pref-confirm').checked) throw validationError('Xác nhận yêu cầu trước khi ghi nhớ.'); const text = $('#pref-text').value.trim(); if (!text) throw validationError('Nhập yêu cầu trước khi xác nhận.'); const fd = new FormData(f); state.prefs.push({ id: uid(), text, kind: $('#pref-kind').value, maxWords: 30, scopeType: String(fd.get('scopeType') || 'all'), subject: String(fd.get('subject') || '').trim(), grade: String(fd.get('grade') || '').trim(), confirmedAt: Date.now() }); persist(); render(); showMemory(); return; }
              if (f.id === 'pref-edit-form') { const p = state.prefs.find(p => p.id === f.dataset.id); if (!p) throw validationError('Không tìm thấy yêu cầu cần sửa.'); const fd = new FormData(f), text = String(fd.get('text') || '').trim(); if (!text) throw validationError('Nhập yêu cầu trước khi lưu.'); p.text = text; p.scopeType = String(fd.get('scopeType') || 'all'); p.subject = String(fd.get('subject') || '').trim(); p.grade = String(fd.get('grade') || '').trim(); p.confirmedAt = Date.now(); persist(); showMemory(); return; }
              if (f.id === 'history-rename-form') { const h = e.history.find(x => x.id === f.dataset.id), label = String(new FormData(f).get('label') || '').trim(); if (!h || !label) throw validationError('Nhập tên mốc lịch sử.'); h.label = label; persist(); showHistory(); toast('Đã cập nhật tên mốc lịch sử.'); return; }
              if (f.id === 'variant-form') { const v = Object.fromEntries(new FormData(f)); if (v.url && !/^https?:\/\//i.test(v.url)) throw validationError('Nguồn cần dùng địa chỉ http hoặc https.'); const variant = { ...v, id: uid(), external: true }; change('Thêm bản đối chiếu nhập tay', e => e.quote.versions.push(variant)); showQuotes(); return; }
              if (f.id === 'scan-form') { const text = new FormData(f).get('text'), doc = e.docs.find(d => d.id === f.dataset.doc); if (!doc) throw validationError('Thêm bản gốc trước khi lưu bản đối chiếu.'); change('Lưu văn bản nhập tay từ bản gốc', e => { doc.manualText = text; const existing = e.docs.find(d => d.originalId === doc.id); if (existing) existing.text = text; else e.docs.push({ id: uid(), name: 'Bản nhập tay — ' + doc.name, kind: 'text', text, originalId: doc.id, sample: false }); }); toast('Đã lưu bản nhập tay · chưa có nhận dạng tự động'); await showExtract(doc.id); }
            } catch (err) { if (!err?.isValidation) console.error(err); const cleanErr = formatTeacherError(err, friendlyClientMessage(err)); toast(cleanErr); const topDlg = activeModalDialog(); if (topDlg && topDlg.querySelector('.busy')) modal('Chưa thực hiện được', `<div class="alert">${esc(cleanErr)}</div><p class="hint">Chưa áp dụng thay đổi. Kiểm tra kết nối hoặc dữ liệu đầu vào.</p>`, '', { layer: topDlg === dialogLayer2 ? 2 : 1 }); }
          });
          function trapModalFocus(event, dlg) {
            if (!dlg?.open || event.key !== 'Tab') return;
            const focusables = [...dlg.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null || el.getClientRects().length);
            if (!focusables.length) return;
            const first = focusables[0], last = focusables.at(-1), active = document.activeElement, inFocusables = focusables.includes(active);
            if (event.shiftKey && (active === first || !inFocusables)) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && (active === last || !inFocusables)) { event.preventDefault(); first.focus(); }
          }
          for (const [dlg, getFocus, clearFocus] of [[dialog, () => modalReturnFocus, () => { modalReturnFocus = null; }], [dialogLayer2, () => layer2ReturnFocus, () => { layer2ReturnFocus = null; }]]) {
            if (!dlg) continue;
            dlg.addEventListener('click', event => { if (event.target === dlg) { if (isAiSettingsDialog(dlg) || dlg.querySelector('.busy')) return; const r = dlg.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dlg.close(); } });
            dlg.addEventListener('cancel', event => { if (!allowAiSettingsClose(dlg)) event.preventDefault(); });
            dlg.addEventListener('keydown', event => { if (event.key === 'Escape' && isAiSettingsDialog(dlg)) { event.preventDefault(); event.stopPropagation(); if (allowAiSettingsClose(dlg)) dlg.close(); return; } if (event.key === 'Escape' && dlg.open && event.target?.id === 'qbank-search') { event.preventDefault(); event.stopPropagation(); dlg.close(); } }, true);
            dlg.addEventListener('close', () => { dlg.querySelectorAll('[data-dialog-feedback]').forEach(el => el.remove()); if (dlg === dialogLayer2 && dialog) dialog.inert = false; if (dlg === dialog) { revokeActiveSourceBlob(); activeSourceViewer = null; } if (viewMode === 'home') { activeRailNav = 'design-home'; setActiveWorkspaceNav('design-home'); } const el = getFocus(); clearFocus(); if (el?.isConnected) el.focus(); else if (viewMode === 'home') document.querySelector('.design-rail button.rail-active, .design-rail button')?.focus(); });
            dlg.addEventListener('keydown', event => { if (viewMode === 'home' && dlg.open && event.key === 'Enter' && event.target?.id === 'command-query') { const first = dlg.querySelector('#command-results .command-result'); if (first) { event.preventDefault(); first.click(); return; } } trapModalFocus(event, dlg); });
          }
          const EDITABLE_SHORTCUT_SELECTOR = '.tiptap,input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]),textarea,[contenteditable="true"],[contenteditable=""],.stem-editor,.rich-field-editor,math-field,.composer-shell';
          window.addEventListener('keydown', event => { const topModal = activeModalDialog(); if (topModal && event.key === 'Tab' && !topModal.contains(event.target)) { trapModalFocus(event, topModal); return; } if (event.key === 'Escape' && dialogLayer2?.open) { event.preventDefault(); event.stopPropagation(); dialogLayer2.close(); return; } if (event.key === 'Escape' && dialog?.open && !dialog.querySelector('#sketch-board') && !$('.composer-shell,.floating-panel,.priority-more-popover,#mach-command-palette:not([hidden])')) { event.preventDefault(); event.stopPropagation(); if (allowAiSettingsClose(dialog)) dialog.close(); return; } if (event.key === 'Escape' && !$('.composer-shell,.floating-panel,.priority-more-popover,#mach-command-palette:not([hidden])') && closeSidebarDrawer()) { event.preventDefault(); document.querySelector('.ux-view-tabs [data-action="toggle-left"]')?.focus(); return; } if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.isComposing) { event.preventDefault(); if (!flushEditor()) return; document.activeElement?.blur(); persist().then(() => toast('Đã lưu đề trên máy')).catch(err => toast(friendlyClientMessage(err))); } if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && !event.target.closest?.(EDITABLE_SHORTCUT_SELECTOR) && !document.activeElement?.closest?.(EDITABLE_SHORTCUT_SELECTOR)) { const k = event.key.toLowerCase(); if (k === 'y' || (k === 'z' && event.shiftKey)) { event.preventDefault(); event.stopPropagation(); void handleAction('redo'); } else if (k === 'z') { event.preventDefault(); event.stopPropagation(); void handleAction('undo'); } } }, true);
          window.addEventListener('popstate', restoreNavigation);
          window.addEventListener('hashchange', () => { if (detectInitialViewMode() !== viewMode) restoreNavigation(); });
          async function reloadStateAfterWorkshopSeed() {
            try {
              await saveChain.catch(() => { });
              const localExams = Array.isArray(state?.exams) ? state.exams : [];
              const prevCurrent = state?.current;
              let fresh = await db.get('state').catch(() => null);
              if (!fresh || !Array.isArray(fresh.exams)) {
                const res = await fetch('/api/kv?key=state', { headers: db.workspaceHeaders() }).catch(() => null);
                const kvJson = res?.ok ? await res.json().catch(() => null) : null;
                if (kvJson?.value && Array.isArray(kvJson.value.exams)) fresh = kvJson.value;
              }
              if (fresh && Array.isArray(fresh.exams)) {
                const existingIds = new Set(fresh.exams.map(ex => ex?.id).filter(Boolean));
                const localOnly = localExams.filter(ex => ex?.id && !existingIds.has(ex.id));
                if (localOnly.length) {
                  fresh.exams = [...localOnly, ...fresh.exams];
                }
                state = normalizeLoadedState(fresh);
                if (prevCurrent && state.exams.some(ex => ex?.id === prevCurrent)) state.current = prevCurrent;
                else if (!state.exams.some(ex => ex?.id === state.current)) state.current = state.exams[0]?.id || null;
                updateSaveBadges();
                showSaveWarning(db.hasPendingWrites());
                render();
              }
            } catch (err) {
              console.warn('Không đồng bộ lại được state sau khi nạp Workshop:', err);
            }
            if (f.id === 'q-meta-form') { const q = qget(f.dataset.id), v = Object.fromEntries(new FormData(f)); const prevType = q.type || 'mcq'; const lostChoices = ['mcq', 'truefalse'].includes(prevType) && ['short', 'essay'].includes(v.type) && ((Array.isArray(q.options) && q.options.some(o => String(o || '').trim() !== '')) || (q.answerKnown !== false && Number.isInteger(q.answer)) || (Array.isArray(q.truthValues) && q.truthValues.some(x => typeof x === 'boolean'))); change('Cập nhật thuộc tính câu ' + (e.questions.indexOf(q) + 1), () => { q.topic = v.topic.trim(); q.level = Number(v.level); q.points = Number(v.points); q.lockPosition = Boolean(f.elements.lockPosition?.checked); const nextChoiceGroup = String(v.choiceGroup || '').trim(); if (nextChoiceGroup) q.choiceGroup = nextChoiceGroup; else delete q.choiceGroup; applyQuestionPassageFields(e, q, v.passageGroup, v.passageTitle, v.passageText); const sameType = (q.type || 'mcq') === v.type, previousAnswer = q.answerKnown === false ? null : q.answer; normalizeQuestionTypeTransition(q, v); const srcPage = Math.max(1, Number(v.page) || 1); q.source = v.docId ? { ...(q.source?.docId === v.docId ? q.source : {}), docId: v.docId, page: srcPage, location: v.location } : null; q.explanation = v.explanation; touch(q); if (sameType && q.type === 'mcq' && q.answerKnown && q.answer !== previousAnswer) { if (!Object.hasOwn(q, 'answerOriginal')) q.answerOriginal = q.answerReview?.originalAnswer ?? q.answerReview?.previousAnswer ?? previousAnswer; q.answerReview = { version: q.v, originalAnswer: q.answerOriginal, previousAnswer, answer: q.answer, status: 'pending', at: Date.now() }; } check(e, q); }); dialog.close(); if (lostChoices) toast('Đã đổi loại câu và xóa phương án trắc nghiệm cũ (bấm Ctrl+Z để hoàn tác).'); return; }
            if (f.id === 'data-form') { flushEditor(); if (f.dataset.exam !== e.id || Number(f.dataset.revision) !== e.revision) throw validationError('Dữ liệu đề đã đổi. Mở lại Sửa dữ kiện.'); showDataPreview([...f.querySelectorAll('[data-data-index]')].map(input => input.valueAsNumber)); return; }
            if (f.id === 'quick-attach-source-form') { const q = qget(f.dataset.id), v = Object.fromEntries(new FormData(f)), doc = e.docs.find(d => d.id === v.docId); if (q && doc) { const srcPage = Math.max(1, Number(v.page) || 1); change('Gắn nguồn cho câu ' + (e.questions.indexOf(q) + 1), () => { q.source = { docId: doc.id, version: doc.version || 1, page: srcPage, location: String(v.location || '').trim() || `Trang ${srcPage} · ${doc.name}`, ...(String(v.quote || '').trim() ? { quote: String(v.quote).trim() } : {}) }; touch(q); check(e, q); }); } dialog.close(); return; }
            if (f.id === 'paste-doc-form') { const v = Object.fromEntries(new FormData(f)), d = { id: uid(), name: v.name.trim(), text: v.text, kind: 'text', sample: false }; change('Thêm tư liệu nhập tay', e => e.docs.push(d)); tab = 'outline'; render(); await showSource(d.id); return; }
            if (f.id === 'pref-form') { if (!$('#pref-confirm').checked) throw validationError('Xác nhận yêu cầu trước khi ghi nhớ.'); const text = $('#pref-text').value.trim(); if (!text) throw validationError('Nhập yêu cầu trước khi xác nhận.'); const fd = new FormData(f); state.prefs.push({ id: uid(), text, kind: $('#pref-kind').value, maxWords: 30, scopeType: String(fd.get('scopeType') || 'all'), subject: String(fd.get('subject') || '').trim(), grade: String(fd.get('grade') || '').trim(), confirmedAt: Date.now() }); persist(); render(); showMemory(); return; }
            if (f.id === 'pref-edit-form') { const p = state.prefs.find(p => p.id === f.dataset.id); if (!p) throw validationError('Không tìm thấy yêu cầu cần sửa.'); const fd = new FormData(f), text = String(fd.get('text') || '').trim(); if (!text) throw validationError('Nhập yêu cầu trước khi lưu.'); p.text = text; p.scopeType = String(fd.get('scopeType') || 'all'); p.subject = String(fd.get('subject') || '').trim(); p.grade = String(fd.get('grade') || '').trim(); p.confirmedAt = Date.now(); persist(); showMemory(); return; }
            if (f.id === 'history-rename-form') { const h = e.history.find(x => x.id === f.dataset.id), label = String(new FormData(f).get('label') || '').trim(); if (!h || !label) throw validationError('Nhập tên mốc lịch sử.'); h.label = label; persist(); showHistory(); toast('Đã cập nhật tên mốc lịch sử.'); return; }
            if (f.id === 'variant-form') { const v = Object.fromEntries(new FormData(f)); if (v.url && !/^https?:\/\//i.test(v.url)) throw validationError('Nguồn cần dùng địa chỉ http hoặc https.'); const variant = { ...v, id: uid(), external: true }; change('Thêm bản đối chiếu nhập tay', e => e.quote.versions.push(variant)); showQuotes(); return; }
            if (f.id === 'scan-form') { const text = new FormData(f).get('text'), doc = e.docs.find(d => d.id === f.dataset.doc); if (!doc) throw validationError('Thêm bản gốc trước khi lưu bản đối chiếu.'); change('Lưu văn bản nhập tay từ bản gốc', e => { doc.manualText = text; const existing = e.docs.find(d => d.originalId === doc.id); if (existing) existing.text = text; else e.docs.push({ id: uid(), name: 'Bản nhập tay — ' + doc.name, kind: 'text', text, originalId: doc.id, sample: false }); }); toast('Đã lưu bản nhập tay · chưa có nhận dạng tự động'); await showExtract(doc.id); }
          }
          let shellGlobalEventsBound = false;
          function bindShellGlobalEvents() {
            history.replaceState({ ...history.state, examakerNavigation: { mode: viewMode, examId: state.current } }, '', location.href);
            if (shellGlobalEventsBound) return;
            shellGlobalEventsBound = true;
            document.addEventListener('click', event => {
              const themeBtn = event.target?.closest?.('[data-theme-toggle]');
              if (themeBtn) {
                event.preventDefault();
                toggleTheme();
              }
            });
          }
          for (const [dlg, getFocus, clearFocus] of [[dialog, () => modalReturnFocus, () => { modalReturnFocus = null; }], [dialogLayer2, () => layer2ReturnFocus, () => { layer2ReturnFocus = null; }]]) {
            if (!dlg) continue;
            if (!dlg.hasAttribute('tabindex')) dlg.tabIndex = -1;
            dlg.addEventListener('click', event => { if (event.target === dlg) { if (isAiSettingsDialog(dlg) || dlg.querySelector('.busy')) return; const r = dlg.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dlg.close(); } });
            dlg.addEventListener('cancel', event => { if (!allowAiSettingsClose(dlg)) event.preventDefault(); });
            dlg.addEventListener('keydown', event => { if (event.key === 'Escape' && isAiSettingsDialog(dlg)) { event.preventDefault(); event.stopPropagation(); if (allowAiSettingsClose(dlg)) dlg.close(); return; } if (event.key === 'Escape' && dlg.open && event.target?.id === 'qbank-search') { event.preventDefault(); event.stopPropagation(); dlg.close(); } }, true);
            dlg.addEventListener('close', () => {
              dlg.querySelectorAll('[data-dialog-feedback]').forEach(el => el.remove());
              if (dlg === dialogLayer2 && dialog) dialog.inert = false;
              if (dlg === dialog) { dialog.inert = false; revokeActiveSourceBlob(); activeSourceViewer = null; }
              if (viewMode === 'home') { activeRailNav = 'design-home'; setActiveWorkspaceNav('design-home'); }
              const el = getFocus(); clearFocus();
              const elReachable = Boolean(el?.isConnected && (!dialog || !dialog.contains(el) || dialog.open));
              if (elReachable) el.focus();
              else if (dlg === dialogLayer2 && dialog?.open && !dialog.contains(document.activeElement)) (dialog.querySelector('[autofocus]') || firstFocusableInModal(dialog) || dialog).focus();
              else if (viewMode === 'home' && !activeModalDialog()) document.querySelector('.design-rail button.rail-active, .design-rail button')?.focus();
            });
            dlg.addEventListener('keydown', event => { if (viewMode === 'home' && dlg.open && event.key === 'Enter' && event.target?.id === 'command-query') { const first = dlg.querySelector('#command-results .command-result'); if (first) { event.preventDefault(); first.click(); return; } } trapModalFocus(event, dlg); });
          }
          window.addEventListener('keydown', event => {
            if (event.key !== 'Tab' || event.defaultPrevented) return;
            const topDlg = activeModalDialog();
            if (!topDlg || topDlg.contains(event.target)) return;
            if ($('.composer-shell,.floating-panel,.priority-more-popover,#mach-command-palette:not([hidden])')) return;
            trapModalFocus(event, topDlg);
          });
        } catch { }
      });
  }
}
async function init() {
  try {
    const capabilities = await bootstrapWorkbench();
    if (capabilities?.examRooms !== false) {
      try { examRoomTools = await import('./exam-rooms.js'); }
      catch { console.warn('Chức năng Phòng thi không có trên máy chủ này.'); }
    }
    state = normalizeLoadedState(await db.get('state')); showSaveWarning(db.hasPendingWrites()); if (!state) { const e = sample(); e.questions.forEach(q => check(e, q)); state = normalizeLoadedState({ version: 1, current: e.id, exams: [e], prefs: [] }); await persist(); } const copyToken = new URLSearchParams(location.search).get('copy'); if (copyToken) { try { const shareRes = await fetch('/api/share/read/' + encodeURIComponent(copyToken), { headers: db.workspaceHeaders() }); if (shareRes.ok) { const shareData = await shareRes.json(); if (shareData?.allowCopy && shareData?.exam) { const { exam: cloned, files: remappedFiles } = prepareClonedSharedExam(shareData.exam, shareData.files || {}, { answersIncluded: shareData.answersIncluded }); for (const [fid, dataUri] of Object.entries(remappedFiles || {})) { if (typeof dataUri === 'string' && dataUri) await db.put('file:' + fid, dataUri); } (cloned.questions || []).forEach(q => check(cloned, q)); state.exams.push(cloned); state.current = cloned.id; await persist(); history.replaceState({ ...history.state, examakerNavigation: { mode: 'workspace', examId: cloned.id } }, '', location.pathname + '#workspace'); } } } catch { } } if (new URLSearchParams(location.search).get('demo') === 'toan') { let target = state.exams.find(e => e.subject === 'Toán' && e.sample); if (!target) { target = sample('Toán', state.prefs); target.questions.forEach(q => check(target, q)); state.exams.push(target); } state.current = target.id; await persist(); history.replaceState({}, '', location.pathname); } viewMode = detectInitialViewMode(); activeRailNav = viewMode === 'home' ? 'design-home' : viewMode === 'teaching-tools' ? 'design-teaching-tools' : 'design-workspace'; bindShellGlobalEvents(); initCommandPalette(mvpContext); render(); await initMVP(mvpContext); await initWorkbench(mvpContext);
  } catch (err) { app.innerHTML = `<div style="padding:40px"><h1>Chưa mở được dữ liệu tại máy</h1><p>${esc(friendlyClientMessage(err))}</p><p>Mở trang trong cửa sổ trình duyệt thông thường có hỗ trợ lưu trữ cục bộ.</p></div>`; }
}

init();

document.addEventListener("click", event => { document.querySelectorAll(".teaching-nav[open], .q-more-actions[open]").forEach(menu => { if (!menu.contains(event.target) || event.target.closest("[data-action]")) menu.open = false; }); });
document.addEventListener("keydown", event => { if (event.key !== "Escape") return; const active = document.activeElement; document.querySelectorAll(".teaching-nav[open], .q-more-actions[open]").forEach(menu => { const hadFocus = menu.contains(active); menu.open = false; if (hadFocus) menu.querySelector("summary")?.focus({ preventScroll: true }); }); });
