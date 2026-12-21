import {generatedSourceFields} from './generated-source.js';
import {sourceCitationPageHTML} from './source-citation-view.js';
import { mountNotebookPanel } from './notebook-panel.js';
import { openLocalOcr, readSourceAutomatically, applyAutomaticRead, paintAutomaticRead } from './local-ocr.js';
import { runExportRequest } from './export-request.js';
import { menuIcon } from './menu-icons.js';
import { mountTextbookChapters } from './textbook-chapters.js';
import { openQuestionCheck } from './question-check.js';
import { richTextHTML as katexFragment, mathParts, sourceTextHTML, sourcePageHTML } from './math-content.js';
import { documentPlain } from './rich-document.js';
import { mountReference, handleReferenceAction, handleReferenceSubmit, handleRubricSubmit, showDropdown, closeFloating, effortInstruction, questionTablesHTML, validateDroppedSourceFile } from './reference.js';
import { AI_PROVIDERS, PROVIDER_INFO, aiRequestError } from './ai-providers.js';
import { managedAiSettings, mountManagedAiSettings, serverAiSummary } from './server-ai.js';
import { markAiSettingsSaved } from './ai-settings-guard.js';
import { connectionSettings, connectionFormData, refreshPocConnections, renderProvidersHealthHTML, renderRoleRoutingTableHTML, formatProviderTestResultHTML } from './connections.js';
import { openPdfSource, pdfSourceUrl } from './source-pdf-preview.js';
import { textbookCatalogHTML, mountTextbookCatalog, textbookAssetUrl } from './textbook-catalog.js';
import { redactExamForStudent, auditExportOutputByRole } from './vip-tools.js';
export { redactExamForStudent, auditExportOutputByRole };
import { esc, uid, clone, touch, check, LEVELS, usesTable, commit, blank, isApproved,isApprovedForExam, isConfirmedPreference, extractApiErrorMessage, evaluateQuestionCheckComparison, buildIndependentCheckPayload, translateKatexError, formatTeacherError, examPointsTotalP100, rebalanceExamPointsToTen } from './core.js';
import { EXAM_PAPER_PRESETS_UI, EXAM_PERIOD_SUGGESTIONS, normalizeExamPresetKey, getExamPresetMeta, applyExamPresetDefaults } from './exam-paper-preset.js';
import { mountEditor, initEditor, flushEditor, hasPendingEditorChanges, format, equationHTML, newFormula, textToRich, captureEditorCursor, currentEditorKey, readImageFileAsDataUrl, insertRichImage, getRichImageInfo, updateRichImage, moveRichImageAcrossFields } from './editor.js';
import katex from '../katex/katex.mjs';
import * as db from './storage.js';
import { selectedExamBackup } from './sharing.js';
let c, status = null, prepared = null, config = null, zoom = 100, activeSourcePage = 1, activeSourceDoc = null, ocrAbortController = null, lastExportClassLabel = '', latestExportPreflight = null, latestExportPreflightPromise = null;
const SAFE_LAYOUT_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
const $ = s => document.querySelector(s), btn = (a, t, cls = '', attrs = '') => `<button data-action="${a}" class="${cls}" ${attrs}>${t}</button>`;
const foot = s => `<div class="modal-foot">${s}</div>`;
const field = (label, html) => `<label>${label}${html}</label>`;
const note = s => `<p class="hint">${s}</p>`;
const consent = id => `<label class="consent"><input type="checkbox" id="${id}"> Cho phép gửi nội dung đã chọn đến dịch vụ ngoài nếu tác vụ dùng API hoặc máy chủ ngoài máy.</label>`;
export function formatFriendlyFileSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n.toLocaleString('vi-VN')} B`;
  if (n < 1024 * 1024) {
    const kb = n / 1024;
    return `${kb < 10 ? kb.toFixed(1).replace('.', ',') : Math.round(kb).toLocaleString('vi-VN')} KB`;
  }
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}
function inferPreflightActionTarget(item) {
  const explicit = String(item?.actionTarget || item?.target || '').trim();
  if (explicit) return explicit;
  const code = String(item?.code || item?.type || '').toLowerCase();
  if (code.includes('independent')) return 'independent';
  if (code.includes('rubric')) return 'rubric';
  if (code.includes('ocr') || code.includes('source')) return 'source';
  if (code.includes('explanation') || code.includes('solution')) return 'explanation';
  if (code.includes('answer')) return 'answer';
  return '';
}
export function resolvePreflightIssueJump(item, examSnapshot) {
  if (!item || typeof item !== 'object') return null;
  const qs = Array.isArray(examSnapshot?.questions) ? examSnapshot.questions : [];
  let qid = String(item.questionId || item.qId || '').trim();
  let ordinal = Number(item.ordinal || item.questionNumber || 0);
  if ((!Number.isInteger(ordinal) || ordinal < 1) && Number.isInteger(item.questionIndex) && item.questionIndex >= 0) {
    ordinal = item.questionIndex + 1;
  }
  if (!qid && ordinal >= 1 && qs[ordinal - 1]?.id) qid = qs[ordinal - 1].id;
  if (qid && (!Number.isInteger(ordinal) || ordinal < 1)) {
    const idx = qs.findIndex(q => q && q.id === qid);
    if (idx >= 0) ordinal = idx + 1;
  }
  if (!qid || !Number.isInteger(ordinal) || ordinal < 1) return null;
  return {
    qid,
    ordinal,
    target: inferPreflightActionTarget(item),
    suggestion: String(item.suggestion || '').trim(),
  };
}
function renderPreflightIssueItemHTML(item, examSnapshot, fallbackMsg = 'Cần rà soát trước khi xuất.') {
  const isObj = item && typeof item === 'object';
  const msg = typeof item === 'string' ? item : (item?.message || fallbackMsg);
  const jump = isObj ? resolvePreflightIssueJump(item, examSnapshot) : null;
  const suggestion = jump?.suggestion || '';
  const copyHtml = `<span class="preflight-issue-copy"><span>${esc(msg)}</span>${suggestion ? ` <small class="hint">${esc(suggestion)}</small>` : ''}</span>`;
  const sourceBtn = isObj && item.docId ? btn('source', 'Mở nguồn', 'tiny-btn', `type="button" data-doc="${esc(item.docId)}" data-page="${esc(item.page || 1)}"`) : '';
  const jumpBtn = jump ? btn('preflight-jump-question', `Sửa Câu ${jump.ordinal} →`, 'tiny-btn', `type="button" data-id="${esc(jump.qid)}" data-ordinal="${jump.ordinal}" data-target="${esc(jump.target)}"`) : '';
  const actionsList = [sourceBtn, jumpBtn].filter(Boolean).join('');
  const actionsHtml = actionsList ? `<span class="preflight-issue-actions">${actionsList}</span>` : '';
  return `<li>${copyHtml}${actionsHtml}</li>`;
}
async function api(path, data, signal, extraHeaders = {}) {
  const response = await fetch(path, { signal, headers: { ...db.workspaceHeaders(), ...extraHeaders, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }) });
  let result = {};
  try { result = await response.json(); } catch { }
  if (!response.ok) {
    const error = await aiRequestError(path, extractApiErrorMessage(result, 'Tác vụ chưa thực hiện được.'), () => api('/api/status'));
    error.status = response.status;
    error.code = result.code || result.detail?.code;
    error.data = result;
    throw error;
  }
  return result;
}
async function computeFileSha256(file) {
  try {
    if (!globalThis.crypto?.subtle || typeof file?.arrayBuffer !== 'function') return null;
    const buf = await file.arrayBuffer();
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
export const WORKFLOW_STATUS_LABELS = { draft: 'Dự thảo', reviewed: 'Đã rà soát', approved: 'Bản duyệt', printed: 'Bản đã in' };
export function normalizeWorkflowStatus(wf) {
  return Object.prototype.hasOwnProperty.call(WORKFLOW_STATUS_LABELS, wf) ? wf : 'draft';
}
export function shouldConfirmStudentExport({ batch = false, teacher = false, confirmed = false, classLabel = '', workflowStatus = 'draft', unapprovedCount = 0, preflightFailed = false } = {}) {
  if (batch || teacher || confirmed) return false;
  const officialContext = Boolean(String(classLabel || '').trim()) || ['approved', 'printed'].includes(normalizeWorkflowStatus(workflowStatus));
  return officialContext && (unapprovedCount > 0 || preflightFailed);
}
export function shouldRequireDraftConfirmation({ batch = false, teacher = false, confirmed = false, classLabel = '', workflowStatus = 'draft', unapprovedCount = 0, preflightFailed = false } = {}) {
  if (confirmed) return false;
  if (preflightFailed) return true;
  return shouldConfirmStudentExport({ batch, teacher, confirmed, classLabel, workflowStatus, unapprovedCount, preflightFailed });
}
const current = () => c.exam();
function pagesOf(d) { if (!d) return []; return d.pages?.length ? d.pages : d.text ? [{ number: 1, text: d.text, method: 'text' }] : []; }
function sourcePageNeedsReview(d, p) { return p.needsReview ?? Boolean(d.needsReview || p.uncertain === true || p.uncertain?.length); }
function sourcesFor(e, onlyDoc = null) { return e.docs.filter(d => !onlyDoc || d.id === onlyDoc).flatMap(d => pagesOf(d).filter(p => p.text?.trim()).map(p => ({ docId: d.id, version: d.version || 1, page: p.number, text: p.text, location: d.kind === 'slides' ? 'Slide ' + p.number : d.kind === 'pdf' ? 'Trang ' + p.number : 'Văn bản • ' + d.name }))); }
async function refreshStatus() { status = await api('/api/status'); config = status.config; document.querySelectorAll('.mode-notice').forEach(n => n.innerHTML = `<span class="connection-dot"></span>${status.managedAi ? (serverAiSummary(status).configured ? 'AI do máy chủ quản lý · Không cần nhập khóa API' : 'Máy chủ chưa cấu hình API · Liên hệ quản trị viên') : status.localPoC ? (status.aiProvider === 'gemini' ? 'Gemini API đã chọn: ' : 'Mô hình trên máy đã chọn: ') + esc(status.model) : AI_PROVIDERS.some(p => config[p]?.model) ? 'Đã cấu hình đường xử lý · kiểm tra kết nối trong cài đặt' : 'Chọn kết nối AI để sinh & sửa đề'}<br><small>${status.managedAi ? 'Nội dung yêu cầu được gửi tới dịch vụ AI của hệ thống.' : 'Tài liệu được đọc và lưu tại máy.'}</small>`); return status; }
export const EXPORT_HISTORY_SCOPE_NOTICE = 'Lịch sử bản in đã phát gắn kho nguồn nên không di chuyển sang kho mới khi khôi phục từ bản sao.';
export function sourceOriginalLinkHTML(doc, pageNumber = 1, statusInfo = status) {
  if (!doc?.fileId || !statusInfo?.localPoC) return '';
  if (doc.kind === 'pdf') return `<a href="/api/source-file/${esc(doc.fileId)}#page=${esc(pageNumber)}" target="_blank" rel="noopener noreferrer">Mở PDF gốc</a>`;
  if (doc.kind === 'slides' || /\.pptx$/i.test(String(doc.name || ''))) return `<a href="/api/source-file/${esc(doc.fileId)}" target="_blank" rel="noopener noreferrer">Mở tệp gốc</a>`;
  return '';
}
export function countIndependentVariantUnits(questions = []) {
  if (!Array.isArray(questions) || !questions.length) return 0;
  return new Set(questions.filter(Boolean).map(q => q.passageId || q.groupId || q.id).filter(Boolean)).size;
}
function truncatePreservingMath(text, maxChars = 90) {
  const raw = String(text || '');
  if (raw.length <= maxChars) return raw;
  const parts = mathParts(raw);
  let out = '', budget = maxChars, truncated = false;
  for (const part of parts) {
    if (part.latex) {
      const token = `$${part.latex}$`;
      if (out && budget <= 0) { truncated = true; break; }
      out += token;
      budget -= Math.min(token.length, Math.max(8, part.latex.length));
    } else {
      const txt = part.text || '';
      if (budget <= 0) { if (txt.trim()) truncated = true; break; }
      if (txt.length <= budget) { out += txt; budget -= txt.length; }
      else { out += txt.slice(0, budget).trimEnd(); truncated = true; break; }
    }
  }
  return truncated ? `${out}…` : out;
}
export function variantStemPreviewHTML(stem, maxChars = 90) {
  return katexFragment(truncatePreservingMath(stem, maxChars));
}
function variantSectionSignature(q) {
  const type = q?.type || 'mcq';
  const hasTable = usesTable(q);
  const secId = q?.sectionId == null ? null : String(q.sectionId);
  const choiceGroup = String(q?.choiceGroup || '').trim().toLocaleLowerCase('vi-VN');
  return JSON.stringify([type, hasTable, secId, choiceGroup]);
}
function variantUnitKey(q) {
  const pid = q?.passageId == null ? '' : String(q.passageId).trim();
  const gid = q?.groupId == null ? '' : String(q.groupId).trim();
  if (pid || gid) return `${pid}\0${gid}`;
  return `id:${q?.id || ''}`;
}
export function buildVariantPlan(exam, selectedIds = [], shuffleOptions = false) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const selectedSet = new Set((Array.isArray(selectedIds) ? selectedIds : []).filter(Boolean));
  const runs = [];
  let curSig = null, curQuestions = [];
  for (const q of questions) {
    if (!q?.id) continue;
    const sig = variantSectionSignature(q);
    if (sig !== curSig) {
      if (curQuestions.length) runs.push(curQuestions);
      curSig = sig;
      curQuestions = [q];
    } else {
      curQuestions.push(q);
    }
  }
  if (curQuestions.length) runs.push(curQuestions);
  const activeSections = [], fixedSections = [], orderedSelectedIds = [];
  for (const run of runs) {
    const chosen = run.filter(q => selectedSet.has(q.id));
    if (!chosen.length) continue;
    for (const q of chosen) orderedSelectedIds.push(q.id);
    const type = chosen[0]?.type || 'mcq';
    const unitCount = new Set(chosen.map(variantUnitKey)).size;
    if (unitCount >= 2 && chosen.length >= 2) {
      activeSections.push({ type, unitCount, questionIds: chosen.map(q => q.id), shuffleOptions: type === 'mcq' && Boolean(shuffleOptions) });
    } else {
      fixedSections.push({ type, unitCount, questionIds: chosen.map(q => q.id) });
    }
  }
  const maxUnits = activeSections.length ? Math.max(...activeSections.map(s => s.unitCount)) : 0;
  const variantCount = Math.min(6, maxUnits);
  return {
    valid: activeSections.length > 0 && variantCount >= 2,
    selectedIds: orderedSelectedIds,
    sections: activeSections.map(({ questionIds, shuffleOptions: shuf }) => ({ questionIds, shuffleOptions: shuf })),
    fixedSections,
    maxUnits,
    variantCount,
    hasMcqSection: activeSections.some(s => s.type === 'mcq'),
  };
}
export function renderExportHistoryHTML(rows) {
  const noteHtml = `<p class="hint export-history-scope-note">${esc(EXPORT_HISTORY_SCOPE_NOTICE)}</p>`;
  if (!Array.isArray(rows) || !rows.length) return '<p class="hint">Chưa có bản xuất nào được lưu cho đề này.</p>' + noteHtml;
  return rows.slice(0, 15).map(item => {
    const ver = item.revision != null ? `v${item.revision}` : '';
    const roleLabel = (item.audience === 'teacher' || item.teacher === true) ? 'Giáo viên' : 'Học sinh';
    const fmt = String(item.format || '').toUpperCase();
    const when = item.createdAt || item.at ? new Date(item.createdAt || item.at).toLocaleString('vi-VN') : '';
    const label = item.classLabel ? ` · <b>${esc(item.classLabel)}</b>` : '';
    const draftBadge = item.isDraft ? ' <span class="pill warn">Nháp</span>' : '';
    const href = item.url || item.downloadUrl || '';
    return `<div class="export-history-row"><span>${esc(ver)}${label}${draftBadge} · ${roleLabel} · ${esc(fmt)} · <small>${esc(when)}</small></span>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">Tải lại</a>` : ''}</div>`;
  }).join('') + noteHtml;
}
export function exportConfirmationNote(format) {
  return String(format || '').toLowerCase() === 'docx'
    ? 'Word giữ công thức sửa được, bảng và định dạng. Hình học trong Word được nhúng thành ảnh; giữ bản sao từ ứng dụng nếu cần sửa tọa độ.'
    : '';
}
function nextTableImageToken(cellTokens, caption = '') {
  let idx = (cellTokens?.size || 0) + 1;
  const cleanCap = String(caption || '').trim();
  let tok = `[Ảnh #${idx}${cleanCap ? ': ' + cleanCap : ''}]`;
  while (cellTokens?.has(tok)) {
    idx += 1;
    tok = `[Ảnh #${idx}${cleanCap ? ': ' + cleanCap : ''}]`;
  }
  return tok;
}
export function serializeTableCell(cell, cellTokens) {
  if (cell && typeof cell === 'object') {
    const tok = cell.data ? nextTableImageToken(cellTokens, cell.caption) : cell.type === 'doc' ? documentPlain(cell) : String(cell.text ?? '');
    if (cell.data || cell.type === 'doc') cellTokens.set(tok, clone(cell));
    return tok;
  }
  return String(cell ?? '');
}
function renderVisualTableCellInnerHTML(ri, ci, val = '', cellTokens = null) {
  const key = `${ri}:${ci}`;
  const cellObj = cellTokens?.get(val);
  const hasImg = Boolean(cellObj && typeof cellObj === 'object' && cellObj.data);
  const imgData = hasImg && SAFE_LAYOUT_IMAGE_RE.test(cellObj.data) ? cellObj.data : '';
  const cap = hasImg ? String(cellObj.caption || '') : '';
  const rowHtml = `<div class="visual-table-cell-row"><input type="text" data-tcell="${key}" value="${esc(val)}" aria-label="Hàng ${ri + 1} cột ${ci + 1}">${btn('table-cell-image', hasImg ? 'Đổi ảnh' : 'Ảnh', 'tiny-btn visual-table-cell-img-btn', `type="button" data-cell="${key}" title="${hasImg ? 'Đổi ảnh ô này' : 'Chèn ảnh vào ô hàng ' + (ri + 1) + ' cột ' + (ci + 1)}" aria-label="${hasImg ? 'Đổi ảnh' : 'Chèn ảnh'} hàng ${ri + 1} cột ${ci + 1}"`)}</div>`;
  const mediaHtml = hasImg ? `<div class="visual-table-cell-media">${imgData ? `<img class="visual-table-cell-thumb" src="${esc(imgData)}" alt="${esc(cap || 'Ảnh trong ô bảng')}">` : ''}<div class="visual-table-cell-media-meta"><input type="text" class="visual-table-cell-caption" data-tcell-caption="${key}" value="${esc(cap)}" placeholder="Chú thích ảnh…" aria-label="Chú thích ảnh hàng ${ri + 1} cột ${ci + 1}">${btn('table-cell-image-remove', 'Gỡ ảnh', 'tiny-btn danger', `type="button" data-cell="${key}" aria-label="Gỡ ảnh hàng ${ri + 1} cột ${ci + 1}"`)}</div></div>` : '';
  return `${rowHtml}${mediaHtml}`;
}
function renderVisualTableCellTD(ri, ci, val = '', cellTokens = null) {
  const hasImg = Boolean(cellTokens?.get(val)?.data);
  return `<td class="visual-table-cell${hasImg ? ' has-image' : ''}" data-tcell-wrap="${ri}:${ci}">${renderVisualTableCellInnerHTML(ri, ci, val, cellTokens)}</td>`;
}
export function buildVisualTableEditorHTML(rows, cellTokens) {
  const normalized = (Array.isArray(rows) && rows.length ? rows : [['Đại lượng', 'Giá trị'], ['a', '3'], ['b', '4']]).map(r => Array.isArray(r) ? r : [String(r ?? '')]);
  const cols = Math.max(1, ...normalized.map(r => r.length));
  const gridRows = normalized.map(r => Array.from({ length: cols }, (_, ci) => serializeTableCell(r[ci] ?? '', cellTokens)));
  const textValue = gridRows.map(r => r.join(' | ')).join('\n');
  return `<div class="visual-table-bar buttons" style="margin-bottom:8px">${btn('table-row-add', '+ Hàng', 'tiny-btn', 'type="button"')}${btn('table-row-del', '− Hàng cuối', 'tiny-btn', 'type="button"')}${btn('table-col-add', '+ Cột', 'tiny-btn', 'type="button"')}${btn('table-col-del', '− Cột cuối', 'tiny-btn', 'type="button"')}${btn('table-cell-image', '+ Ảnh vào ô', 'tiny-btn', 'type="button" title="Chèn ảnh PNG/JPG/WebP vào ô đang chọn"')}</div><table id="visual-table-grid" class="visual-table-editor" aria-label="Bảng dữ liệu câu hỏi"><tbody>${gridRows.map((row, ri) => `<tr>${row.map((val, ci) => renderVisualTableCellTD(ri, ci, val, cellTokens)).join('')}</tr>`).join('')}</tbody></table><details><summary>Sửa nhanh dạng văn bản (|)</summary><textarea name="text" rows="4" spellcheck="false">${esc(textValue)}</textarea></details>`;
}
export function readVisualTableRows(form, cellTokens) {
  const grid = form?.querySelector?.('#visual-table-grid');
  const textEl = form?.elements?.namedItem?.('text');
  if (grid && form.dataset.tableMode !== 'text') {
    const trs = [...grid.querySelectorAll('tbody tr')];
    if (trs.length) {
      return trs.map(tr => [...tr.querySelectorAll('input[data-tcell]')].map(inp => {
        const val = String(inp.value ?? '').trim();
        if (!cellTokens?.has(val)) return val;
        const cell = clone(cellTokens.get(val));
        const capEl = inp.closest?.('td')?.querySelector?.('[data-tcell-caption]');
        if (capEl && cell && typeof cell === 'object' && cell.data) {
          cell.caption = String(capEl.value ?? '').trim();
        }
        return cell;
      }));
    }
  }
  const text = String(textEl?.value || '');
  return text.split('\n').map(l => l.split('|').map(x => { const t = x.trim(); return cellTokens?.has(t) ? clone(cellTokens.get(t)) : t; }));
}
function syncVisualTableTextArea(form) {
  const grid = form?.querySelector('#visual-table-grid'), ta = form?.elements?.namedItem?.('text');
  if (!grid || !ta) return;
  const lines = [...grid.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('input[data-tcell]')].map(inp => inp.value.trim()).join(' | '));
  ta.value = lines.join('\n');
  form.dataset.tableMode = 'grid';
}
function updateOllamaModelsUI(models) {
  const list = $('#ollama-models-list');
  const chips = $('#ollama-discovered-models');
  const items = (Array.isArray(models) ? models : []).map(m => typeof m === 'string' ? m : m?.name).filter(Boolean);
  if (list) list.innerHTML = items.map(id => `<option value="${esc(id)}"></option>`).join('');
  if (chips) chips.innerHTML = items.slice(0, 8).map(id => `<button type="button" class="tiny-btn" data-action="pick-ollama-model" data-model="${esc(id)}">${esc(id)}</button>`).join('');
}
const channelTestStates = new Map();
function paintChannelTests() {
  for (const [provider, state] of channelTestStates) {
    const output = $('#provider-test-status-' + provider);
    if (output) { output.textContent = state.text; output.dataset.ok = state.running ? 'pending' : state.ok ? '1' : '0'; output.style.cssText = 'display:block;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0'; output.setAttribute('role', 'status'); output.setAttribute('aria-live', 'polite'); }
    document.querySelectorAll('[data-action="test-single-provider"]').forEach(button => { if (button.dataset.provider === provider) { button.disabled = state.running; button.setAttribute('aria-busy', String(state.running)); } });
  }
}
function setChannelTest(provider, state) { channelTestStates.set(provider, state); paintChannelTests(); }
async function loadProvidersHealth() {
  paintChannelTests();
  const strip = $('#providers-health-strip');
  if (!strip) return;
  try {
    const health = await api('/api/providers/health');
    if (!strip.isConnected) return;
    strip.innerHTML = renderProvidersHealthHTML(health, config || {});
    const roleHost = $('#role-routing-host');
    if (roleHost) roleHost.innerHTML = renderRoleRoutingTableHTML(config || {}, health);
    paintChannelTests();
    const ollamaModels = health?.providers?.ollama?.models || health?.ollama?.models || [];
    updateOllamaModelsUI(ollamaModels);
  } catch { }
}
let workflowBound = false;
function workflowStripHTML(e) {
  const attached = (e.assistantSources || []).filter(id => e.docs.some(d => d.id === id)).length;
  const srcCount = attached || e.docs.length;
  const qCount = e.questions.length, approved = e.questions.filter(isApproved).length;
  return `<div class="workflow-strip workflow-status" role="status" aria-label="Tiến độ đề">${qCount ? `<span class="wf-step wf-step-edit">Đã duyệt <small>${approved}/${qCount}</small></span>` : '<span class="wf-step wf-step-edit">Đề trống</span>'}<span class="wf-step${attached ? ' is-done' : ''}">Nguồn <small>${attached || srcCount}</small></span><span class="wf-step${e.matrixConfirmed ? ' is-done' : ''}">Ma trận <small>${e.matrixConfirmed ? '✓' : 'chưa chốt'}</small></span></div>`;
}
function formatViPoints(points) {
  const num = Number(points);
  return Number.isFinite(num) ? num.toLocaleString('vi-VN') : String(points ?? '');
}
function renderQuestionAssets() {
  document.querySelectorAll('.question').forEach(el => { const q = c.qget(el.dataset.q); el.classList.toggle('page-break', !!q.pageBreak); el.querySelector('.q-label').textContent = `${q.type === 'essay' ? 'Bài' : 'Câu'} ${current().questions.indexOf(q) + 1}${q.points ? ' (' + formatViPoints(q.points) + ' điểm)' : ''}.`; el.querySelector('.question-assets')?.remove(); const assets = document.createElement('div'); assets.className = 'question-assets'; assets.innerHTML = equationHTML(q, katex) + questionTablesHTML(q, btn) + (q.images || []).map(im => { const al = ['left', 'center', 'right'].includes(im.align) ? im.align : 'center'; const w = Number(im.width); const wStyle = Number.isFinite(w) && w >= 80 ? ` style="width:${Math.min(680, Math.round(w))}px;max-width:100%;height:auto"` : ''; return `<figure class="is-align-${al}"><img src="${esc(im.data)}" alt="${esc(im.caption || 'Hình câu hỏi')}"${wStyle}><figcaption>${esc(im.caption || '')} ${btn('edit-image', 'Sửa hình', 'tiny-btn', `data-id="${q.id}" data-image="${im.id}"`)}</figcaption></figure>`; }).join(''); const anchor = el.querySelector('.question-audio-card,.options,.essay-answer,.answer-area'); if (anchor) anchor.before(assets); else el.append(assets); });
}
export function refreshPaperAssets(context) {
  if (context) c = context;
  const e = current();
  const paper = $('.paper');
  if (paper && e) {
    paper.style.setProperty('--doc-font', e.layout?.font || 'Times New Roman');
    paper.style.setProperty('--doc-size', (e.layout?.fontSize || 15) + 'pt');
    paper.style.setProperty('--doc-line-height', String(Number(e.layout?.lineHeight) || 1.5));
    paper.classList.toggle('mcq-two-col', Number(e.layout?.mcqColumns) === 2);
    paper.style.zoom = zoom / 100;
    $('.paper-watermark-img')?.remove();
    if (typeof e.layout?.watermarkImage === 'string' && SAFE_LAYOUT_IMAGE_RE.test(e.layout.watermarkImage)) {
      const wm = document.createElement('img'); wm.className = 'paper-watermark-img'; wm.src = e.layout.watermarkImage; wm.alt = ''; wm.setAttribute('aria-hidden', 'true'); paper.prepend(wm);
    }
  }
  renderQuestionAssets();
  mountEditor(c);
}
function syncWorkflowSourceCount() {
  if (!c) return;
  const e = current(), ids = new Set(e.docs.map(d => d.id));
  const count = (e.assistantSources || []).filter(id => ids.has(id)).length;
  document.querySelectorAll('.workflow-strip .wf-step:nth-child(2)').forEach(step => {
    step.classList.toggle('is-done',Boolean(count));
    const label = step.querySelector('small'); if (label) label.textContent = String(count || e.docs.length);
  });
}
function syncWorkflowStrip() { if (!c) return; const strip = $('.main-footer .workflow-strip') || $('.workflow-strip'); if (!strip) return; strip.outerHTML = workflowStripHTML(current()); }
function checkedLibraryExamIds(dialog) {
  const filters = [...dialog.querySelectorAll('#library-filter,#library-grade-filter,#library-subject-filter,#library-status-filter')].filter(input => input.value);
  const saved = filters.map(input => input.value);
  // Kho đề giữ cả lựa chọn bị bộ lọc ẩn. Đọc danh sách đầy đủ rồi trả bộ lọc trước khi tải tệp.
  const refresh = () => dialog.querySelector('#library-filter').dispatchEvent(new Event('input', { bubbles: true }));
  try {
    for (const input of filters) input.value = '';
    if (filters.length) refresh();
    return new Set([...dialog.querySelectorAll('.wb-library-select:checked')].map(input => input.dataset.id));
  } finally {
    filters.forEach((input, index) => { input.value = saved[index]; });
    if (filters.length) refresh();
  }
}
async function downloadLibraryBatch(event) {
  const button = event.target.closest('[data-action="library-batch-export"]');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  try {
    const ids = checkedLibraryExamIds(event.currentTarget);
    const exams = c.getState().exams.filter(exam => ids.has(exam.id));
    if (!exams.length) return;
    const backup = await selectedExamBackup(exams);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    if (blob.size > 150 * 1024 * 1024) throw Error('Bản sao vượt 150 MB. Hãy chọn ít đề hơn.');
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: 'Bo-de-da-chon.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    c.toast(`Đã tải bản sao của ${exams.length} đề.`);
  } catch (error) { c.toast(formatTeacherError(error)); }
}
export async function initMVP(context) { c = context; c.openSourceViewer = (docId, page = 1, qid = null) => showSource(docId, page, qid); c.applyExportDialogOverrides = targetExam => applyExportDialogToExam(targetExam); initEditor(c); $('#dialog').addEventListener('click', downloadLibraryBatch); try { await refreshStatus(); document.documentElement.toggleAttribute('data-member-account', status?.teamMode === true && status?.admin !== true); if (!db.hasRemoteState?.() || db.hasPendingWrites?.()) await c.persist(); } catch (error) { c.toast(formatTeacherError(error)); } }
export function mountMVP(context) {
  queueMicrotask(() => {
    for (const owner of context.getState?.()?.exams || []) for (const doc of owner.docs || []) {
      if (doc.fileId && !doc.textbookId && ['pdf','image'].includes(doc.kind) && (['queued','processing','paused'].includes(doc.autoRead?.status) || (!doc.autoRead && (!doc.pages?.length || doc.pages.some(p => p.needsOCR || !String(p.text || '').trim()))))) {
        doc.autoRead ??= {status:'queued',percentRead:0};
        readSourceAutomatically({docId:doc.id,getOwner:()=>context.getState().exams.find(e=>e.id===owner.id),request:sourceReadRequest,persist:()=>context.persist()});
      }
    }
  });
  c = context; c.importDroppedFile = (file, opts) => importFile(file, opts); const e = current(); const wf = normalizeWorkflowStatus(e.workflowStatus); const header = $('header.top'); const unified = header?.dataset.unifiedHeader === '1'; if (!unified && header) { header.innerHTML = `<div class="mvp-document"><button class="doc-emblem" data-action="new" title="Đề mới">${c.icon('file')}</button><div><div class="document-title-line"><button class="header-title" data-action="metadata">${esc(e.title)}</button><span class="saved" data-action="history" role="button" tabindex="0" title="Đã lưu tự động · Bấm để xem lịch sử khôi phục"><span data-save-status>Đã lưu trên máy</span></span><select id="workflow-status-select" class="workflow-status-select" data-wf="${esc(wf)}" aria-label="Trạng thái quy trình đề">${Object.entries(WORKFLOW_STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${wf === k ? 'selected' : ''}>${lbl}</option>`).join('')}</select></div><div class="menubar">${[['file', 'Tệp'], ['edit', 'Chỉnh sửa'], ['view', 'Xem'], ['insert', 'Chèn'], ['format', 'Định dạng'], ['tools', 'Công cụ']].map(([id, name]) => btn('menu', name, 'menu-button', `data-menu="${id}"`)).join('')}</div></div></div><div class="header-actions">${btn('share', c.icon('globe') + 'Chia sẻ', 'quiet')}${btn('library', c.icon('folder') + 'Xem kho đề của tôi', 'quiet')}${btn('toggle-ai', c.icon('chat') + 'Hỏi AI', 'ai-button')}<span class="avatar" title="Tài khoản giáo viên">GV</span></div>`; }
  const mainFooter = $('.main-footer');
  if (mainFooter && !mainFooter.querySelector('.workflow-strip')) {
    const legacySpan = mainFooter.querySelector(':scope > span:first-child');
    if (legacySpan) legacySpan.classList.add('footer-legacy-meta');
    const saveWarn = mainFooter.querySelector('[data-save-warning]');
    if (saveWarn) saveWarn.insertAdjacentHTML('afterend', workflowStripHTML(e));
    else mainFooter.insertAdjacentHTML('beforeend', workflowStripHTML(e));
  }
  const documentMenu = document.querySelector('header.top .menubar, .menubar-row .menubar');
  if (documentMenu) {
    documentMenu.querySelector('[data-action="exam-analytics"]')?.remove();
    documentMenu.querySelector('[data-action="open-variant-studio"]')?.remove();
  }
  if (!unified) {
    $('.main .workflow-strip')?.remove();
    if ($('.document-bar') && !$('.document-bar .ruler')) $('.document-bar').innerHTML = `<div class="ruler"><i></i>${Array.from({ length: 17 }, (_, i) => `<span>${i + 1}</span>`).join('')}<i></i></div>`;
    if ($('.editing-bar')) $('.editing-bar').innerHTML = `<div class="editor-toolbar">${btn('toggle-left', c.icon('list'), 'tool mobile-nav', 'aria-label="Mở mục lục"')}<div class="toolgroup">${btn('undo', c.icon('undo'), 'tool', `title="Hoàn tác" aria-label="Hoàn tác" ${e.undo.length ? '' : 'disabled'}`)}${btn('redo', c.icon('redo'), 'tool', `title="Làm lại" aria-label="Làm lại" ${e.redo.length ? '' : 'disabled'}`)}${btn('export', c.icon('print'), 'tool', 'title="In / Xuất Word, PDF"')}<select id="zoom" aria-label="Độ thu phóng"><option value="75" ${zoom === 75 ? 'selected' : ''}>75%</option><option value="85" ${zoom === 85 ? 'selected' : ''}>85%</option><option value="90" ${zoom === 90 ? 'selected' : ''}>90%</option><option value="100" ${zoom === 100 ? 'selected' : ''}>100%</option><option value="110" ${zoom === 110 ? 'selected' : ''}>110%</option></select></div><span class="toolbar-divider"></span><select id="doc-font" aria-label="Phông chữ"><option ${e.layout?.font !== 'Arial' ? 'selected' : ''}>Times New Roman</option><option ${e.layout?.font === 'Arial' ? 'selected' : ''}>Arial</option></select><input id="doc-fontsize" aria-label="Cỡ chữ" type="number" min="10" max="22" value="${e.layout?.fontSize || 15}"><span class="toolbar-divider"></span>${btn('format', '<b>B</b>', 'tool', 'data-command="bold" title="In đậm" aria-label="In đậm"')}${btn('format', '<i>I</i>', 'tool', 'data-command="italic" title="In nghiêng" aria-label="In nghiêng"')}${btn('format', '<u>U</u>', 'tool', 'data-command="underline" title="Gạch chân" aria-label="Gạch chân"')}<span class="toolbar-divider"></span>${btn('formula', '∑', 'tool formula-tool', 'title="Chèn công thức" aria-label="Chèn công thức"')}${btn('chemistry', c.icon('chemistry'), 'tool', 'title="Công thức hóa học" aria-label="Công thức hóa học"')}${btn('subject-library', '<span class="formula-tool-symbol">ƒ</span>', 'tool design-library-open', 'aria-label="Chèn nội dung theo môn" title="Thư viện công thức & mẫu theo môn"')}${btn('menu', '⋮', 'tool', 'data-menu="insert" title="Thêm công cụ"')}<span class="toolbar-spacer"></span>${btn('view-student', 'Đề', !c.isTeacher() ? 'view-tab active' : 'view-tab')}${btn('view-teacher', 'Đáp án', c.isTeacher() ? 'view-tab active' : 'view-tab')}</div>`;
  }
  const zoomSel = $('#zoom'); if (zoomSel) zoomSel.value = String(zoom); const spacingSel = $('#doc-line-spacing'); if (spacingSel) spacingSel.value = String(Number(e.layout?.lineHeight) || 1.5);
  const wfSel = $('#workflow-status-select'); if (wfSel) { wfSel.value = wf; wfSel.dataset.wf = wf; }
  if (!workflowBound) { workflowBound = true; document.addEventListener('studio-refreshed', syncWorkflowStrip); document.addEventListener('source-selection-changed',syncWorkflowSourceCount); }
  const paper = $('.paper');
  if (paper) {
    paper.style.setProperty('--doc-font', e.layout?.font || 'Times New Roman'); paper.style.setProperty('--doc-size', (e.layout?.fontSize || 15) + 'pt'); paper.style.setProperty('--doc-line-height', String(Number(e.layout?.lineHeight) || 1.5)); paper.classList.toggle('mcq-two-col', Number(e.layout?.mcqColumns) === 2); paper.style.zoom = zoom / 100;
    $('.paper-watermark-img')?.remove();
    if (typeof e.layout?.watermarkImage === 'string' && SAFE_LAYOUT_IMAGE_RE.test(e.layout.watermarkImage)) { const wm = document.createElement('img'); wm.className = 'paper-watermark-img'; wm.src = e.layout.watermarkImage; wm.alt = ''; wm.setAttribute('aria-hidden', 'true'); paper.prepend(wm); }
    const title = $('.paper .title-input'), school = $('.paper-school'), subtitle = $('.paper-subtitle');
    if (title && school && subtitle && !$('.exam-heading')) { const deptLabel = String(e.department || '').trim() || 'Đơn vị quản lý'; const schoolLabel = String(e.school || '').replace(/\s*[•·-]\s*BẢN\s*DEMO\b/iu, '').trim().replace(/^TRƯỜNG\s*HỌC$/iu, '') || 'Tên trường'; const block = document.createElement('div'); block.className = 'exam-heading'; block.innerHTML = `<div class="school-column"><div>${esc(deptLabel)}</div><div>${esc(schoolLabel)}</div><span class="official-label">${e.sample ? 'ĐỀ MINH HỌA' : e.workflowStatus === 'printed' ? 'BẢN ĐÃ IN' : (e.workflowStatus === 'approved' || e.approvalStatus === 'approved') ? 'ĐỀ CHÍNH THỨC' : 'ĐỀ KIỂM TRA'}</span></div><div class="exam-heading-main"></div>`; paper.insertBefore(block, school); block.querySelector('.exam-heading-main').append(title, subtitle); school.remove(); $('.paper .rule')?.remove(); }
  }
  if ($('.sidebar-top .eyebrow')) $('.sidebar-top .eyebrow').textContent = 'Tài liệu & cấu trúc';
  if ($('.sidebar-top h2')) $('.sidebar-top h2').textContent = e.subject + ' · Lớp ' + e.grade;
  if (!unified && $('.assistant-head .assistant-title')) $('.assistant-head .assistant-title').innerHTML = `<div>Trợ lý AI soạn đề<small>Chỉnh đúng câu · có nguồn để đối chiếu</small></div>`;
  document.querySelectorAll('[data-action="connections"]').forEach(button => { button.hidden = status?.teamMode === true && status?.admin !== true; button.title = 'Quản trị AI của hệ thống'; });
  const chatInp = $('.chat-compose textarea'); if (chatInp) chatInp.placeholder = 'Nhập yêu cầu tạo, sửa hoặc kiểm tra đề…';
  $('.workspace')?.classList.toggle('chat-hidden', !$('aside.assistant')?.classList.contains('open'));
  renderQuestionAssets();
  mountEditor(c); mountReference(c);
  if (status) refreshMode();
}
function refreshMode() { const model = config?.[config?.routes?.generate]?.model; const notice = $('.mode-notice'); if (notice) notice.innerHTML = `<span class="connection-dot ${model ? 'configured' : ''}"></span>${model ? 'Đường tạo đề: ' + esc(config.routes.generate === 'api' && /127\.0\.0\.1|localhost/.test(config.api.url) ? 'Cục bộ' : PROVIDER_INFO[config.routes.generate]?.label || config.routes.generate) + ' · ' + esc(model) : 'Chưa chọn mô hình AI'}<br><small>${config?.localPoC && config.routes.generate === 'gemini' ? 'Khi sinh đề, ngữ liệu đã chọn được gửi tới Google.' : 'Tài liệu được đọc và lưu tại máy.'}</small>`; }
function menu(id) { const items = { file: [['studio-layout', 'Thiết lập trang'], ['new', 'Tạo đề mới'], ['import-doc', 'Thêm tài liệu'], ['print-exam', 'In đề (Ctrl+P)'], ['export', 'Xuất Word / PDF'], ['share', 'Chia sẻ & kho cộng đồng'], ['backup-local', 'Tải bản sao toàn bộ'], ['import-backup', 'Khôi phục từ bản sao']], edit: [['undo', 'Hoàn tác'], ['redo', 'Làm lại'], ['studio-replace', 'Tìm và thay thế (Ctrl+H)'], ['replace', 'Thay đoạn đã chọn'], ['question-meta', 'Thuộc tính câu'], ['toggle-approve-question', 'Duyệt / bỏ duyệt câu'], ['duplicate-question', 'Nhân bản câu'], ['quick-move-up', 'Đưa câu lên'], ['quick-move-down', 'Đưa câu xuống'], ['save-to-bank', 'Lưu vào Ngân hàng câu hỏi'], ['history', 'Lịch sử phiên bản'], ['shortcuts-help', '⌨ Phím tắt bàn soạn']], view: [['scroll-marking', 'Đến hướng dẫn chấm'], ['view-student', 'Xem đề học sinh'], ['view-teacher', 'Xem đáp án'], ['matrix', 'Ma trận'], ['toggle-ai', 'Ẩn / hiện trợ lý']], insert: [['add-question', 'Thêm câu trắc nghiệm'], ['add-essay', 'Thêm bài tự luận'],  ['formula', 'Chèn công thức'], ['subject-library', 'Công thức và mẫu theo môn'], ['insert-image', 'Chèn ảnh'], ['geometry', 'Chèn hình hình học'], ['insert-table', 'Chèn bảng'], ['page-break', 'Ngắt trang trước câu']], format: [['align-left', 'Căn trái'], ['align-center', 'Căn giữa'], ['align-right', 'Căn phải'], ['align-justify', 'Căn đều'], ['bullet-list', 'Danh sách dấu đầu dòng'], ['number-list', 'Danh sách đánh số'], ['metadata', 'Thông tin & đầu đề'], ['layout', 'Định dạng trang']], tools: [['open-variant-studio', 'Chia mã đề'], ['question-bank', 'Ngân hàng câu hỏi'], ['exam-analytics', 'Phân tích chất lượng đề'], ['export-omr-student', 'Xuất phiếu tô OMR (Bộ GD&ĐT 2025)'], ['check-all', 'Kiểm tra bằng phép tính'], ['ai-check', 'Giải lại câu bằng AI']] }; const anchor = document.querySelector(`[data-action="menu"][data-menu="${id}"]`); showDropdown(anchor, `<div class="menu-list" role="menu">${items[id].map(([a, t]) => btn(a, `<span class="menu-item-icon" aria-hidden="true">${menuIcon(a)}</span>${t}`, 'menu-item', 'role="menuitem"')).join('')}</div>`, 'document-menu'); }
function showConfig() { if (status?.localPoC && config?.gemini) { const advanced = () => { c.modal('Quản trị AI · Thiết lập nâng cao', connectionSettings(config || {})); void loadProvidersHealth(); }; c.modal('AI của hệ thống', managedAiSettings(status)); mountManagedAiSettings({ status, onAdvanced: advanced, onSaved: async () => { await refreshStatus(); const latest = document.querySelector('.server-ai-banner'); if (latest) { const box = document.createElement('div'); box.innerHTML = managedAiSettings(status); latest.replaceWith(box.querySelector('.server-ai-banner')); const facts = document.querySelector('.server-ai-facts'); facts?.replaceWith(box.querySelector('.server-ai-facts')); } } }); return; } if (status?.localPoC) { c.modal('AI của hệ thống', '<p>Máy chủ chưa bật cấu hình dịch vụ AI. Vui lòng liên hệ quản trị viên.</p>'); return; } c.modal('Kết nối AI & tìm nguồn', connectionSettings(config || {})); void loadProvidersHealth(); }
async function saveConfig() { const f = $('#connections-form'), input = connectionFormData(f), changed = AI_PROVIDERS.filter(p => input[p].url !== config[p]?.url || input[p].model !== config[p]?.model || input[p].key || input[p].clearKey); config = await api('/api/config', input); for (const p of changed) { const result = $('#' + p + '-result'); if (result) result.textContent = 'Cấu hình đã đổi. Kiểm tra lại kết nối.'; const list = $('#' + p + '-models'); if (list) list.innerHTML = ''; } for (const p of AI_PROVIDERS) { const input = f.elements.namedItem(p + '-key'); if (input) { input.value = ''; input.placeholder = config[p]?.hasKey ? (config.localPoC && config.persistence?.saved ? 'Đã lưu mã hóa trên máy — để trống để giữ' : 'Đã có khóa trong phiên — để trống để giữ') : p === 'greennode' ? 'Để trống nếu Jupyter không yêu cầu token' : 'Chưa nhập khóa'; } const clear = f.elements.namedItem(p + '-clear-key'); if (clear) clear.checked = false; } if (config.localPoC) { const backup = f.elements.namedItem('gemini-backup-key'); if (backup) { backup.value = ''; backup.placeholder = config.gemini?.hasBackupKey ? 'Đã có key dự phòng — để trống để giữ' : 'Nhập key của project thứ hai'; } const clearBackup = f.elements.namedItem('gemini-clear-backup-key'); if (clearBackup) clearBackup.checked = false; const extra = f.elements.namedItem('gemini-extra-keys'); if (extra) { extra.value = ''; if (config.gemini?.extraKeysCount) extra.placeholder = `Đã có ${config.gemini.extraKeysCount} khóa bổ sung — để trống để giữ`; } const clearExtra = f.elements.namedItem('gemini-clear-extra-keys'); if (clearExtra) clearExtra.checked = false; const dsKey = f.elements.namedItem('deepseek-key'); if (dsKey) { dsKey.value = ''; dsKey.placeholder = config.deepseek?.hasKey ? 'Đã có khóa DeepSeek — để trống để giữ' : 'Nhập khóa DeepSeek API…'; } const clearDs = f.elements.namedItem('deepseek-clear-key'); if (clearDs) clearDs.checked = false; if (config.fixedRouter?.timePreset && c?.exam()) { c.exam().aiTimePreset = config.fixedRouter.timePreset; c.refreshInline?.(); } } const searchKey = f.elements.namedItem('search-key'); if (searchKey) searchKey.value = ''; refreshMode(); return config; }
function showGenerate() { const e = current(), sources = sourcesFor(e); c.modal('Tạo đề từ tài liệu', `<form id="generate-form">${note('Chọn nội dung căn cứ và xác nhận ma trận trước khi tạo. Câu sinh ra được xem trước, chưa tự thay đề hiện tại.')}<div class="generation-summary"><span>${esc(e.subject)} · Lớp ${esc(e.grade)}</span><span>${e.matrix.flatMap(r => r.targets).reduce((s, n) => s + n, 0)} câu theo ma trận</span>${btn('matrix', 'Xem / xác nhận ma trận', 'tiny-btn')}</div>${!e.matrixConfirmed ? '<div class="alert">Ma trận chưa xác nhận. Mở ma trận, xem cơ cấu và đánh dấu xác nhận trước khi tạo.</div>' : ''}<h3>Trang / đoạn được dùng làm nguồn</h3><div class="source-picker">${sources.length ? sources.map((s, i) => `<label class="source-choice"><input name="source" type="checkbox" value="${i}" ${!e.assistantSources?.length || e.assistantSources.includes(s.docId) ? 'checked' : ''}><span><b>${esc(e.docs.find(d => d.id === s.docId)?.name)}</b><small>${esc(s.location)} · ${s.text.length.toLocaleString('vi-VN')} ký tự</small><p>${esc(s.text.slice(0, 160))}…</p></span></label>`).join('') : note('Chưa có văn bản đọc được. Thêm tài liệu hoặc chạy rút trích trước.')}</div>${btn('import-doc', 'Thêm tài liệu', 'ghost', 'type="button"')}${field('Dạng câu hỏi', `<select name="questionType"><option value="mcq">Trắc nghiệm nhiều lựa chọn</option><option value="essay" ${e.questions.some(q => q.type === 'essay') ? 'selected' : ''}>Tự luận · lời giải và thang điểm</option></select>`)}${field('Yêu cầu cho đề', `<textarea name="request" rows="3" placeholder="Ví dụ: câu hỏi rõ ràng, bám nội dung đã chọn"></textarea>`)}${note('Yêu cầu đã nhớ: ' + (e.appliedPrefs.filter(isConfirmedPreference).map(p => esc(p.text)).join(' · ') || 'Chưa có'))}${field('Cách đưa vào đề', `<select name="mode"><option value="append">Thêm câu vào đề hiện tại</option><option value="replace">Thay danh sách câu hiện tại (có hoàn tác)</option></select>`)}<label class="consent"><input type="checkbox" id="auto-check" checked> Tự giải lại câu vừa tạo bằng đường kiểm tra đã cấu hình. Nếu chưa nối, chỉ rà soát tại máy.</label>${consent('generate-consent')}${foot(btn('connections', 'Kết nối AI', '', 'type="button"') + '<button type="submit" class="primary">Tạo & xem đề xuất</button>')}</form>`); prepared = { type: 'generation-form', sources, examId: e.id, revision: e.revision }; }
function sourceBundleForQuestion(q) { return sourcesFor(current(), q.source?.docId).map(s => ({ ...s, text: s.text.slice(0, 14000) })); }
async function retrieveFullBookChunksForGeneration(e, selectedSources, requestText) {
  const fullDocs = (e.docs || []).filter(d => d?.fullBookIndexed && d.textbookId && (!selectedSources.length || selectedSources.some(s => s.docId === d.id)));
  if (!fullDocs.length) return selectedSources;
  const matrixQuery = (e.matrix || []).map(r => [r.topic, ...(Array.isArray(r.requirements) ? r.requirements : [])].filter(Boolean).join(' ')).join(' ');
  const query = [requestText, matrixQuery, e.subject].filter(Boolean).join(' ').slice(0, 480);
  const retrieved = [];
  for (const doc of fullDocs) {
    try {
      const res = await api('/api/notebook/textbook/search', { bookId: doc.textbookId, query, limit: 16, excludeFrontMatter: true });
      for (const ch of res?.chunks || []) {
        retrieved.push({ docId: doc.id, version: doc.version || 1, page: ch.page, chunkId: ch.chunkId, text: ch.text, location: `${doc.name} · ${ch.location}` });
      }
    } catch { }
  }
  if (!retrieved.length) return selectedSources;
  const fullIds = new Set(fullDocs.map(d => d.id));
  const others = selectedSources.filter(s => !fullIds.has(s.docId));
  return [...retrieved, ...others];
}
async function generateSubmit(f) { const e = current(); if (!e.matrixConfirmed) throw Error('Cần xác nhận ma trận trước.'); const fd = new FormData(f), rawSources = fd.getAll('source').map(i => prepared.sources[Number(i)]), sources = await retrieveFullBookChunksForGeneration(e, rawSources, fd.get('request')); const input = { subject: e.subject, grade: e.grade, sources, matrix: clone(e.matrix), prefs: e.appliedPrefs.filter(isConfirmedPreference).map(p => p.text), questionType: fd.get('questionType'), instructions: fd.get('request') + '\n' + effortInstruction(e), consent: $('#generate-consent').checked }; const origin = { examId: e.id, revision: e.revision, mode: fd.get('mode'), autoCheck: $('#auto-check').checked, consent: input.consent }; c.modal('Đang tạo đề', `<div class="busy"><span class="spinner"></span><p>Đang gửi các đoạn đã chọn tới đường xử lý ${esc(config.routes.generate)}…</p><small>Chỉ thêm vào đề sau khi thầy cô xem và xác nhận.</small></div>`); const result = await api('/api/ai/generate', input); c.addChat('assistant', 'Đã tạo ' + result.questions.length + ' câu bằng ' + result.model + '. Thầy cô xem đề xuất và xác nhận để đưa vào trang.'); c.refreshInline(); prepared = { type: 'generated', ...origin, ...result }; c.modal('Xem câu hỏi vừa tạo', `${note('Kết quả trực tiếp từ ' + esc(result.provider) + ' · ' + esc(result.model) + '. Đoạn trích nguồn đã đối chiếu khớp chữ với tài liệu chọn; chưa bảo đảm nội dung câu đúng.')}<div class="generated-preview">${result.questions.map((q, i) => `<div class="small-card"><b>${q.type === 'essay' ? 'Bài' : 'Câu'} ${i + 1}${q.points ? ' (' + q.points + ' điểm)' : ''}. ${q.stem.includes('$') ? katexFragment(q.stem) : esc(q.stem)}</b>${(q.images || []).map(im => `<img class="import-image-preview" src="${esc(im.data)}" alt="${esc(im.caption)}">`).join('')}<p>${q.options.map((o, j) => `${String.fromCharCode(65 + j)}. ${esc(o)}`).join('<br>')}</p><p>Đáp án đề xuất: ${q.type === 'essay' ? 'Tự luận' : String.fromCharCode(65 + q.answer)} · ${esc(q.explanation)}</p>${q.type === 'essay' ? `<table class="rubric-table"><tr><th>Nội dung</th><th>Điểm</th></tr>${q.rubric.map(r => `<tr><td>${esc(r.text)}</td><td>${r.points}</td></tr>`).join('')}</table>` : ''}<blockquote>${esc(q.source.quote)}</blockquote><small>${esc(q.source.location)} · ${esc(q.topic)} · ${LEVELS[q.level]}</small></div>`).join('')}</div>${foot(btn('apply-generated', 'Xác nhận đưa vào đề', 'primary'))}`); }
async function handleChat(f) { const text = $('#chat-input').value.trim(); if (!text) return; flushEditor(); if (/^đổi thành\s*:/i.test(text) || /^kiểm tra/i.test(text)) return false; c.addChat('user', text); c.refreshInline(); $('#assistant-body').scrollTop = $('#assistant-body').scrollHeight; $('#chat-input').value = ''; if (/^tạo|^soạn/iu.test(text) || !current().questions.length) { showGenerate(); const area = $('#generate-form textarea'); if (area) area.value = text; const type = $('#generate-form select[name="questionType"]'); if (type && /tự luận/iu.test(text)) type.value = 'essay'; c.refreshInline(); return true; } const scope = c.currentScope(); if (!scope) throw Error('Chọn một câu hoặc đoạn trước khi nhờ sửa.'); prepared = { type: 'patch-request', scope, request: text, examId: current().id }; c.modal('Sửa phần đang chọn', `<div class="scope"><small>CÂU v${scope.version}</small><p>${esc(scope.text)}</p></div><p>${esc(text)}</p>${note('AI sẽ đề xuất chữ thay thế và những phần phụ thuộc trong cùng câu. Các câu khác và ngữ liệu đã duyệt được giữ nguyên.')}${consent('patch-consent')}${foot(btn('request-patch', 'Gửi yêu cầu sửa', 'primary'))}`); return true; }
async function requestPatch() { const p = prepared, q = c.qget(p.scope.id), consentValue = $('#patch-consent').checked; if (q.v !== p.scope.version) throw Error('Câu đã đổi, hãy chọn lại.'); c.modal('Đang đề xuất sửa', '<div class="busy"><span class="spinner"></span>Đang xử lý phần được chọn…</div>'); const result = await api('/api/ai/patch', { question: { type: q.type, stem: q.stem, options: q.options, answer: q.answer, explanation: q.explanation }, selectedText: p.scope.text, request: p.request + '\n' + effortInstruction(current()), sources: sourceBundleForQuestion(q), consent: consentValue }); c.addChat('assistant', 'Đã có đề xuất sửa: ' + (result.reason || 'Cập nhật vùng được chọn và lời giải phụ thuộc.') + ' Thầy cô xem bản so sánh trước khi áp dụng.'); c.refreshInline(); const stem = q.stem.slice(0, p.scope.start) + result.replacement + q.stem.slice(p.scope.end); prepared = { type: 'ai-patch', ...p, result, stem, consent: consentValue }; prepared.type = 'ai-patch'; c.modal('Xem đề xuất sửa', `<div class="diff"><del>${katexFragment(q.stem)}\nĐáp án: ${String.fromCharCode(65 + q.answer)}\n${katexFragment(q.explanation)}</del><ins>${katexFragment(stem)}\nĐáp án: ${String.fromCharCode(65 + result.answer)}\n${katexFragment(result.explanation)}</ins></div><h3>Phương án sau sửa</h3>${result.options.map((o, i) => `<p>${String.fromCharCode(65 + i)}. ${katexFragment(o)}</p>`).join('')}<div class="alert">${esc(result.reason || 'Cập nhật thân câu và phần phụ thuộc của câu được chọn.')}<br>Chỉ áp dụng cho câu này; cần kiểm tra lại bản mới.</div>${foot(btn('apply-ai-patch', 'Xác nhận thay đổi', 'primary'))}`); }
function showAICheck() { const q = c.qget(c.getSelected()); if (!q) throw Error('Chọn một câu trước.'); prepared = { type: 'ai-check-request', examId: current().id, id: q.id, version: q.v }; c.modal('Giải lại câu bằng AI', `<div class="scope"><small>CÂU v${q.v}</small><p>${esc(q.stem)}</p></div>${note('Bộ giải chỉ nhận thân câu, phương án và căn cứ. Đáp án/giải thích đang lưu được giữ lại để so sánh sau khi có lời giải mới.')}${consent('check-consent')}${foot(btn('request-ai-check', 'Giải lại & đối chiếu', 'primary'))}`); }
function evaluateLegacyCheckOutcome(q, result, methodPrefix) {
  const problems = [...(result?.issues || [])];
  const cmp = evaluateQuestionCheckComparison(q, result?.answer, { uncertain: Boolean(result?.uncertain) });
  if (q.type === 'essay') problems.push('Lời giải tự luận cần giáo viên đối chiếu; chưa so sánh tương đương với lời giải đang lưu.');
  else if (cmp.verdict === 'mismatch' && cmp.mismatchMessage) problems.push(cmp.mismatchMessage);
  else if (cmp.verdict === 'inconclusive' && !result?.uncertain) problems.push('Chưa đủ căn cứ để đối chiếu tự động đáp án đang lưu; giáo viên cần xem lại.');
  if (result?.uncertain) problems.push('Mô hình báo chưa đủ chắc chắn.');
  if (!result?.sourceVerified) problems.push('Chưa có đoạn trích căn cứ khớp với nguồn.');
  const independentCheck = buildIndependentCheckPayload(q, result, { provider: result?.provider, model: result?.model, modelFamily: result?.modelFamily });
  const checkRecord = { version: q.v, status: problems.length ? 'review' : 'consistent', problems, evidence: result?.explanation || '', at: Date.now(), method: `${methodPrefix} · ${result?.provider || ''} · ${result?.model || ''}`, solver: result };
  return { problems, checkRecord, independentCheck };
}
function applyCheckedAnswerToQuestion(q, result) {
  const qType = q?.type || 'mcq';
  if (qType === 'short') {
    q.answerText = String(result?.answer ?? '');
    q.answer = null;
    q.answerKnown = Boolean(q.answerText.trim());
  } else if (qType === 'truefalse') {
    q.truthValues = Array.isArray(result?.answer) ? clone(result.answer) : [null, null, null, null];
    q.answer = null;
    q.answerKnown = q.truthValues.every(v => typeof v === 'boolean');
  } else if (qType === 'essay') {
    q.answer = null;
    q.answerKnown = false;
  } else {
    q.answer = Number.isInteger(result?.answer) ? result.answer : null;
    q.answerKnown = Number.isInteger(q.answer);
  }
  q.explanation = result?.explanation || q.explanation || '';
}
async function requestCheck() {
  const p = prepared, q = c.qget(p.id); if (q.v !== p.version) throw Error('Câu đã đổi phiên bản.');
  const consentValue = $('#check-consent').checked;
  c.modal('Đang giải lại', '<div class="busy"><span class="spinner"></span>Đang giải mà không đưa đáp án đã lưu cho mô hình…</div>');
  const result = await api('/api/ai/check', { question: { type: q.type, stem: q.stem, options: q.options }, sources: sourceBundleForQuestion(q), consent: consentValue });
  if (current().id !== p.examId || c.qget(p.id)?.v !== p.version) throw Error('Câu đã đổi khi đang giải; chưa lưu kết quả cũ.');
  const { problems, checkRecord, independentCheck } = evaluateLegacyCheckOutcome(q, result, 'AI giải lại không nhận đáp án cũ');
  c.change('Giải lại bằng AI cho câu ' + (current().questions.indexOf(q) + 1), () => { q.check = checkRecord; q.independentCheck = independentCheck; });
  c.addChat('assistant', result.explanation + '\n' + (problems.length ? problems.join(' ') : 'Giáo viên cần đối chiếu lời giải trước khi duyệt.'));
  c.refreshInline();
  prepared = { type: 'ai-check-result', ...p, result }; prepared.type = 'ai-check-result';
  c.modal('Kết quả giải lại', `<div class="alert ${problems.length ? '' : 'success'}">${problems.length ? problems.map(esc).join('<br>') : 'Chưa thấy bất đồng trong lần giải lại này; giáo viên cần rà soát.'}</div><div>${katexFragment(result.explanation)}</div>${(result.evidence || []).map(s => `<blockquote>${esc(s.quote)}<br><small>${s.matched ? 'Khớp chữ với nguồn đã chọn' : 'Chưa khớp nguồn'}</small></blockquote>`).join('')}${foot(btn('apply-ai-answer', 'Dùng đáp án & lời giải này') + btn('approve-question', 'Tôi đã rà soát · duyệt câu', 'primary', `data-id="${q.id}"`))}`);
}
function showFormula(id, formulaId) { const q = c.qget(id || c.getSelected()); if (!q) throw Error('Chọn câu cần chèn công thức.'); const f = q.formulas?.find(f => f.id === formulaId); prepared = { type: 'formula', id: q.id, formulaId }; c.modal(f ? 'Sửa công thức' : 'Chèn công thức', `<form id="formula-form">${field('Công thức LaTeX', `<textarea id="formula-input" rows="3" required>${esc(f?.latex || 'x^2 - 4x + 3 = 0')}</textarea>`)}<div class="formula-presets">${['\\frac{a}{b}', '\\sqrt{x}', 'x^{2}', '\\Delta = b^{2}-4ac'].map(l => btn('formula-preset', esc(l), 'tiny-btn', `type="button" data-latex="${esc(l)}"`)).join('')}</div><label>Xem trước</label><div id="formula-preview" class="formula-preview"></div>${note('Chỉ nhập công thức; không chạy lệnh hoặc tải tài nguyên ngoài. Công thức được lưu cùng câu và đưa vào Word/PDF.')}${foot((f ? btn('formula-delete', 'Xóa công thức', 'danger', 'type="button"') : '') + '<button type="submit" class="primary">Lưu công thức</button>')}</form>`); previewFormula(); }
function previewFormula() { try { $('#formula-preview').innerHTML = katex.renderToString($('#formula-input').value, { throwOnError: true, trust: false, displayMode: true }); $('#formula-input').setCustomValidity(''); } catch (error) { $('#formula-preview').textContent = 'Công thức chưa hợp lệ: ' + translateKatexError(error.message); $('#formula-input').setCustomValidity('Kiểm tra cú pháp công thức.'); } }
function showImport() { c.modal('Thêm tài liệu vào đề', `${note(status?.localPoC ? 'Đọc TXT/MD, DOCX, PPTX và PDF có chữ tại máy. PDF scan và ảnh có thể lưu bản gốc để nhập chữ hoặc đọc bằng Gemini khi thầy cô cho phép.' : 'Đọc PDF có chữ, PPTX, DOCX, TXT/MD tại máy. Với trang scan hoặc ảnh, chạy rút trích tiếng Việt/Anh rồi đối chiếu bản gốc.')}<div class="upload-zone"><label for="mvp-file">Chọn hoặc kéo–thả tài liệu</label><input id="mvp-file" type="file" accept=".pdf,.pptx,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"><p class="hint">Tối đa 15 MB · hỗ trợ .docx, .pdf, .pptx, .txt, .md, ảnh. Không tự gửi tài liệu sang AI khi tải tệp.</p></div><div class="toolbar-row" style="margin:10px 0">${btn('open-textbook-catalog', 'Chọn trang từ PDF Sách giáo khoa', '', 'type="button"')}</div><form id="mvp-paste"><h3>Hoặc dán văn bản</h3>${field('Tên tài liệu', '<input name="name" required maxlength="180">')}${field('Nội dung', '<textarea name="text" rows="7" required></textarea>')}${foot('<button type="submit" class="primary">Lưu tài liệu</button>')}</form>`); }
export function showTextbookCatalog() {
  const targetExamId = current().id;
  const bookIcon = '<svg class="textbook-title-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 4h6c2 0 3 1 3 2 0-1 1-2 3-2h6v15h-6c-2 0-3 1-3 2 0-1-1-2-3-2H3zM12 6v15M6 8h3M15 8h3"/></svg>';
  c.modal(`<button type="button" class="textbook-back" data-textbook-back aria-label="Quay lại thêm nguồn">${menuIcon('arrow')}</button>${bookIcon}<span>Chọn sách giáo khoa</span>`, textbookCatalogHTML());
  mountTextbookCatalog($('#dialog'), {
    onBack: showImport,
    onError: error => c.toast?.(error.message),
    onAdd: async books => {
      const owner=c.getState().exams.find(e=>e.id===targetExamId);
      if(!owner)throw Error('Đề đã bị xóa. Hãy mở lại đề để chọn sách.');
      $('#dialog')?.close();
      if(c.getViewMode?.()!=='workspace')c.setViewMode?.('workspace');
      c.toast?.('Đang đọc sách đã chọn. Bạn có thể tiếp tục soạn đề.');
      await new Promise(resolve=>setTimeout(resolve,0));
      const addBookDoc=async(label,doc)=>{
        if(!c.getState().exams.includes(owner))return;
        const apply=e=>{const pending=e.docs.find(d=>d.textbookId===doc.textbookId&&['queued','processing','failed'].includes(d.autoRead?.status));let saved=doc;if(pending){const id=pending.id;Object.assign(pending,doc,{id});saved=pending;paintAutomaticRead(pending);}else e.docs.push(doc);if(saved.text?.trim())e.assistantSources=[...new Set([...(e.assistantSources||[]),saved.id])];};
        if(current().id===targetExamId)c.change(label,apply);
        else{apply(owner);owner.updated=Date.now();await c.persist();}
        if(current().id===targetExamId)mountNotebookPanel(c);
      };
      for (const book of books) {
        if (!c.getState().exams.includes(owner)) return;
        const fileUrl = textbookAssetUrl(book.fileUrl);
        if (!fileUrl) throw Error('Đường dẫn sách chưa hợp lệ.');
        if (/\.pdf$/i.test(fileUrl)) {
          const wantFull = Boolean(book.fullBook) || String(book.pages || '').trim().toLowerCase() === 'all';
          const existing = owner.docs.find(item => item.textbookId === book.id && (['queued','processing'].includes(item.autoRead?.status) || (wantFull ? Boolean(item.fullBookIndexed) : String(item.name || '').endsWith(`· Trang ${book.pages}`))));
          if (existing) {
            if(current().id===targetExamId)mountNotebookPanel(c);
            c.toast?.(`Sách "${book.title}" đã có trong nguồn của đề. Không cần đọc lại.`);
            continue;
          }
          const pendingDoc={id:uid(),name:book.title,kind:'pdf',sourceType:'textbook',textbookId:book.id,sourceUrl:fileUrl,contentType:'application/pdf',pages:[],text:'',sample:false,version:1,autoRead:{status:'processing',percentRead:0}};
          await addBookDoc('Đang đọc sách '+book.title,pendingDoc);
          try{
          if (wantFull) {
            const response = await fetch('/api/notebook/textbook/index', { method: 'POST', headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() }, body: JSON.stringify({ bookId: book.id, consent: true }) });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw Error(extractApiErrorMessage(payload, 'Chưa lập chỉ mục được toàn bộ sách giáo khoa.'));
            if (!c.getState().exams.includes(owner)) return;
            const chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
            const pages = chunks.map(ch => ({ number: ch.page, text: ch.text || '', location: ch.location || `Trang ${ch.page}`, chunkId: ch.chunkId || '', chapter: ch.chapter || '', lesson: ch.lesson || '', formulaCount: Number(ch.formulaCount) || 0 }));
            const doc = { id: uid(), name: `${payload.title} · Toàn bộ (${payload.totalPages} trang)`, kind: 'pdf', sourceType: 'textbook', sharedLibrary: !!payload.sharedLibrary, libraryReady: !!payload.libraryReady, autoRead: {status: payload.libraryReady ? 'done' : 'library-pending',percentRead: payload.libraryReady ? 100 : 0}, textbookId: book.id, fullBookIndexed: true, totalPages: Number(payload.totalPages) || 0, textPages: Number(payload.textPages) || 0, chunkCount: Number(payload.chunkCount) || 0, formulaChunkCount: Number(payload.formulaChunkCount) || 0, chapters: Array.isArray(payload.chapters) ? payload.chapters : [], ocrPageNumbers: Array.isArray(payload.ocrPageNumbers) ? payload.ocrPageNumbers : [], sourceUrl: payload.fileUrl, contentType: 'application/pdf', pages, text: pages.map(p => p.text).filter(Boolean).join('\n\n'), sample: false, version: 1 };
            await addBookDoc('Thêm toàn bộ sách ' + payload.title,doc);
            continue;
          }
          if (!String(book.pages || '').trim()) throw Error('Nhập khoảng trang muốn lấy (ví dụ: 1-20).');
          const response = await fetch('/api/notebook/textbook', { method: 'POST', headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() }, body: JSON.stringify({ bookId: book.id, pages: book.pages, consent: true }) });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw Error(extractApiErrorMessage(payload, 'Chưa đọc được các trang sách đã chọn.'));
          if (!c.getState().exams.includes(owner)) return;
          const pages = Array.isArray(payload.pages) ? payload.pages : [];
          const doc = { id: uid(), name: `${payload.title} · Trang ${book.pages}`, kind: 'pdf', sourceType: 'textbook', textbookId: book.id, sourceUrl: payload.fileUrl, contentType: 'application/pdf', pages, selectedPages: Array.isArray(payload.selectedPages) ? payload.selectedPages : undefined, text: pages.map(page => page.text || '').join('\n\n'), sample: false, version: 1 };
          await addBookDoc('Thêm trang sách ' + payload.title,doc);
          continue;
          }catch(error){
            const live=owner.docs.find(d=>d.id===pendingDoc.id);
            if(live){live.autoRead={status:'failed',error:error.message};paintAutomaticRead(live);await c.persist();}
            throw error;
          }
        }
        const response = await fetch(fileUrl);
        if (!response.ok) throw Error(`Chưa tải được sách “${book.title}”. Hãy kiểm tra tệp sách.`);
        const blob = await response.blob();
        if (!c.getState().exams.includes(owner)) return;
        const name = decodeURIComponent(fileUrl.split('/').pop());
        if(current().id!==targetExamId)throw Error('Hãy mở lại đề đã chọn sách để nhập tệp này.');
        await importFile(new File([blob], name, { type: blob.type }),{background:true});
      }
    },
  });
}
async function finishSourceImport(origin, result) {
  if (current().id !== origin.examId) throw Error('Đã chuyển đề trong lúc đọc. Chưa thêm tài liệu; mở lại ở đúng đề.');
  if (origin.data) {
    await db.put('file:' + origin.fileId, origin.data);
    if (current().id !== origin.examId) throw Error('Đã chuyển đề trong lúc lưu tệp; mở lại ở đúng đề.');
  }
  const d = { id: uid(), fileId: origin.fileId, name: origin.name, sha256: origin.sha256 || null, version: 1, kind: origin.kind || (origin.ext === 'pdf' ? 'pdf' : origin.ext === 'pptx' ? 'slides' : ['docx', 'txt', 'md'].includes(origin.ext) ? 'text' : 'image'), sample: false, pages: result.pages, totalPages: result.totalPages || result.pages.length, selectedPages: result.selectedPages, text: result.pages.map(p => p.text).join('\n\n'), method: result.method, needsReview: !!result.needsReview, notes: result.notes || '', warnings: result.warnings || [], uploaded: Date.now() };
  c.change('Nhập tài liệu ' + d.name, e => {
    e.docs.push(d);
    if (origin.attachToAssistant) {
      e.assistantSources = [...new Set([...(e.assistantSources || []), d.id])];
      const readableNums = (d.pages || []).filter(p => p.text?.trim()).map(p => p.number);
      if (readableNums.length) {
        e.assistantSourcePages = { ...(e.assistantSourcePages || {}), [d.id]: readableNums };
      }
    }
  });
  await showSource(d.id, 1);
  if (origin.attachToAssistant && d.text.trim()) c.toast('Đã nạp và gắn nguồn cho Trợ lý: ' + d.name);
}
async function openLocalSource(origin, targetDoc = null) {
  const examId = current().id;
  if (origin.data) {
    await db.put('file:' + origin.fileId, origin.data);
    delete origin.data;
    if (current().id !== examId) throw Error('Đề đã đổi. Mở lại tệp trong đúng đề.');
  }
  const request = async (path, data, method = data === undefined ? 'GET' : 'POST') => {
    const response = await fetch(path, { method, headers: { ...db.workspaceHeaders(), ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    let result = {}; try { result = await response.json(); } catch { }
    if (!response.ok) throw Object.assign(Error(extractApiErrorMessage(result, 'Chưa đọc được tài liệu trên máy. Thử lại.')), { status: response.status });
    return result;
  };
  const originalData = origin.fileId ? await db.get('file:' + origin.fileId) : null;
  const originalImage = typeof originalData === 'string' && originalData.startsWith('data:image/');
  await openLocalOcr({ origin, request, modal: c.modal, originalImage, apiBase: origin.bookId && status?.admin ? '/api/textbook-library/ocr' : '/api/local-ocr',
    originalUrl: originalImage ? originalData : targetDoc?.fileUrl || targetDoc?.sourceUrl || (origin.fileId ? `/api/source-file/${encodeURIComponent(origin.fileId)}` : ''),
    onConfirm: async result => {
      if (current().id !== examId) throw Error('Đề đã đổi. Mở lại tài liệu trong đúng đề để thêm nguồn.');
      if (!targetDoc) { await finishSourceImport(origin, result); return; }
      if (origin.bookId && status?.admin) {
        const cached = await request('/api/notebook/textbook/index', { bookId: origin.bookId, consent: true });
        result = { ...result, ...cached, pages: result.pages, selectedPages: result.selectedPages };
      }
      const live = current().docs.find(d => d.id === targetDoc.id);
      if (!live || live.version !== targetDoc.version) throw Error('Nguồn đã đổi. Mở lại để đối chiếu trước khi cập nhật.');
      c.change('Xác nhận nội dung đọc trên máy', e => {
        const d = e.docs.find(item => item.id === targetDoc.id);
        Object.assign(d, result, { text: result.pages.map(p => p.text).join('\n\n'), version: (d.version || 1) + 1 });
        e.questions.filter(q => q.source?.docId === d.id).forEach(q => { touch(q); check(e, q); });
      });
      await showSource(targetDoc.id, 1);
    }
  });
}
function showSourceConsent(origin) {
  prepared = { type: 'source-ocr', ...origin };
  const pending = prepared;
  $('#dialog').addEventListener('close', () => { if (prepared === pending) prepared = null; }, { once: true });
  if (origin.localOnly) {
    c.modal('Đọc PDF trên máy', `<p>Tài liệu cần đọc theo từng trang. Bộ đọc trên máy hỗ trợ tới 2.000 trang; kết quả phải được đối chiếu trước khi thêm nguồn.</p><p class="hint">Không gửi PDF tới dịch vụ OCR bên ngoài.</p>${foot(btn('close', 'Đóng') + btn('local-ocr-import', 'Đọc trên máy', 'primary'))}`);
    return;
  }
  const ocrAiReady = Boolean(status?.ocr || (status?.config?.gemini?.hasKey && status?.config?.gemini?.freeTierConfirmed !== false));
  const offlineScan = Boolean(origin.originalScan && !ocrAiReady);
  const keepOriginal = origin.originalScan ? btn('save-source-original', 'Lưu bản gốc và nhập chữ', offlineScan ? 'primary' : '', 'type="button"') : '';
  const offlineHint = offlineScan ? '<p class="hint" data-ocr-offline-hint>Máy chưa kết nối khóa AI đọc chữ tự động — bấm <b>Lưu bản gốc và nhập chữ</b> để mở trang gốc và gõ đối chiếu ngay tại máy.</p>' : '';
  c.modal(origin.originalScan ? 'Tệp cần đọc chữ' : 'Đọc PDF / ảnh bằng Gemini', `<form id="source-ocr-form"><p><b>${esc(origin.name)}</b></p>${origin.originalScan ? '<p>Lưu bản gốc để tự nhập nội dung từng trang, hoặc nhờ Gemini đọc chữ rồi đối chiếu.</p>' : ''}${offlineHint}<label><input type="checkbox" id="source-ocr-consent" required> Cho phép gửi tệp này tới Gemini để đọc chữ.</label>${foot(`<button type="button" data-action="close">Hủy</button>${keepOriginal}${btn('local-ocr-import', 'Đọc trên máy', '', 'type="button"')}<button type="submit"${offlineScan ? '' : ' class="primary"'}>Đọc bằng Gemini</button>`)}</form>`);
}
async function sourceReadRequest(path, data, method = data === undefined ? 'GET' : 'POST') {
  const response = await fetch(path, {method,signal:AbortSignal.timeout(30000),headers:{...db.workspaceHeaders(),...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  const result = await response.json();
  if (!response.ok) throw Object.assign(Error(extractApiErrorMessage(result,'Chưa đọc được tài liệu')),{status:response.status});
  return result;
}
async function importFile(file, options = {}) {
  if (file && /\.xlsx?$/i.test(file.name || '')) {
    const err = Error('Tệp Excel (.xlsx) dùng để nhập Ma trận đề. Hãy mở mục Ma trận và chọn Đọc ma trận từ tệp.');
    if ($('#dialog .upload-zone')) { c.toast?.(err.message); sourceImportError('.upload-zone', err); return; }
    throw err;
  }
  const checkFile = validateDroppedSourceFile(file);
  if (!checkFile.ok) {
    const err = Error(checkFile.error);
    if ($('#dialog .upload-zone')) { c.toast?.(err.message); sourceImportError('.upload-zone', err); return; }
    throw err;
  }
  const examId = current().id, ext = checkFile.ext;
  const sha256 = await computeFileSha256(file);
  if (current().id !== examId) throw Error('Đã chuyển đề; chọn lại tệp ở đúng đề.');
  const dupDoc = sha256 ? current().docs.find(d => d.sha256 && d.sha256 === sha256) : null;
  if (dupDoc) {
    if (options.attachToAssistant && !(current().assistantSources || []).includes(dupDoc.id)) {
      c.change('Gắn lại tài liệu trùng vào trợ lý', e => { e.assistantSources = [...(e.assistantSources || []), dupDoc.id]; }, { renderPage: false });
    }
    c.toast(`Tệp "${dupDoc.name}" đã có trong đề. Đang mở lại bản đã nhập.`);
    await showSource(dupDoc.id, 1);
    return;
  }
  const fileId = uid(), data = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
  if (current().id !== examId) throw Error('Đã chuyển đề; chọn lại tệp ở đúng đề.');
  await db.put('file:' + fileId, data);
  if (current().id !== examId) throw Error('Đã chuyển đề; chọn lại tệp ở đúng đề.');
  const doc = {id:uid(),fileId,name:file.name,sha256,kind:checkFile.kind,version:1,pages:[{number:1,text:'',needsOCR:true,needsReview:true}],text:'',needsReview:true,sample:false,uploaded:Date.now(),autoRead:{status:'queued'}};
  c.change('Nhập tài liệu ' + doc.name, e => { e.docs.push(doc); }, {renderPage:'none'});
  mountNotebookPanel(c);
  $('#dialog')?.close();
  const getOwner = () => c.getState().exams.find(e => e.id === examId);
  if (ext === 'pdf' || checkFile.kind === 'image') {
    await readSourceAutomatically({docId:doc.id,getOwner,request:sourceReadRequest,persist:()=>c.persist()});
    return;
  }
  try {
    const result = await api('/api/extract',{name:file.name,...(status?.localPoC ? {data,keepScan:true} : {fileId})});
    const live = getOwner()?.docs.find(d => d.id === doc.id);
    if (!live) return;
    if (result.method === 'original_only') throw Error('Tài liệu chưa có văn bản đọc được. Mở nguồn để đối chiếu bản gốc.');
    applyAutomaticRead(live,{...result,totalPages:result.totalPages || result.pages.length});
    live.autoRead = {status:'done',percentRead:100}; paintAutomaticRead(live); await c.persist();
    if (current().id === examId && !options.background) await showSource(live.id,1);
  } catch(error) {
    const live = getOwner()?.docs.find(d => d.id === doc.id);
    if (live) { live.autoRead={status:'failed',error:error.message}; paintAutomaticRead(live); await c.persist(); }
    c.toast?.(error.message);
  }
}
function sourceImportError(selector, error) {
  const host = $('#dialog ' + selector);
  host?.querySelectorAll(':scope > .alert[role="alert"]').forEach(n => n.remove());
  host?.insertAdjacentHTML('afterbegin', `<p class="alert" role="alert">${esc(error.message)}</p>`);
  host?.querySelector(':scope > .alert[role="alert"]')?.scrollIntoView?.({ block: 'nearest' });
}
function highlightQuoteInPageText(text, quote) {
  const body = String(text || '');
  const needle = String(quote || '').trim();
  if (!body || !needle) return esc(body);
  const lb = body.toLocaleLowerCase('vi-VN'), ln = needle.toLocaleLowerCase('vi-VN');
  let idx = lb.indexOf(ln), len = needle.length;
  if (idx < 0 && needle.length > 24) { const pref = ln.slice(0, Math.min(48, needle.length)).trim(); idx = lb.indexOf(pref); len = pref.length; }
  if (idx < 0) return esc(body);
  return `${esc(body.slice(0, idx))}<mark class="citation-jump-mark" id="citation-jump-target">${esc(body.slice(idx, idx + len))}</mark>${esc(body.slice(idx + len))}`;
}
let mvpSourceBlobUrl = null;
let mvpSourceBlobCache = { key: '', blob: null };
function revokeMvpSourceBlob() {
  if (mvpSourceBlobUrl) {
    try { URL.revokeObjectURL(mvpSourceBlobUrl); } catch { }
    mvpSourceBlobUrl = null;
  }
}
function mvpDataUriToBlobUrl(dataUri, cacheKey = '') {
  if (!dataUri || typeof dataUri !== 'string' || !dataUri.startsWith('data:')) return dataUri || '';
  try {
    let blob = cacheKey && mvpSourceBlobCache.key === cacheKey ? mvpSourceBlobCache.blob : null;
    if (!blob) {
      const comma = dataUri.indexOf(','); if (comma < 0) return dataUri;
      const meta = dataUri.slice(5, comma), mime = (meta.split(';')[0] || 'application/pdf').trim();
      const bin = atob(dataUri.slice(comma + 1).replace(/\s+/g, ''));
      const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++)bytes[i] = bin.charCodeAt(i);
      blob = new Blob([bytes], { type: mime });
      mvpSourceBlobCache = { key: cacheKey, blob };
    }
    revokeMvpSourceBlob();
    mvpSourceBlobUrl = URL.createObjectURL(blob);
    return mvpSourceBlobUrl;
  } catch { return dataUri; }
}
function pdfFrameUrlForPage(baseUrl, pageNumber) {
  const clean = String(baseUrl || '').split('#')[0];
  const n = Math.max(1, Number(pageNumber) || 1);
  if (!clean) return '';
  if (clean.startsWith('blob:') || clean.startsWith('data:')) return `${clean}#page=${n}`;
  const sep = clean.includes('?') ? '&' : '?';
  return `${clean}${sep}_p=${n}#page=${n}`;
}
function parseTextbookPageRange(spec, maxPage = 1000, maxCount = 15) {
  const raw = String(spec || '').trim();
  if (!raw) return [];
  const pages = new Set();
  for (const part of raw.split(',')) {
    const piece = part.trim();
    if (!piece) continue;
    const range = piece.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const a = Number(range[1]), b = Number(range[2]);
      if (a < 1 || b < a || b > maxPage) throw Error(`Khoảng trang “${piece}” không hợp lệ (1–${maxPage}).`);
      for (let n = a; n <= b; n++) {
        pages.add(n);
        if (pages.size > maxCount) throw Error(`Mỗi lượt OCR tối đa ${maxCount} trang để đảm bảo độ chính xác.`);
      }
    } else if (/^\d+$/.test(piece)) {
      const n = Number(piece);
      if (n < 1 || n > maxPage) throw Error(`Trang ${n} nằm ngoài phạm vi sách (1–${maxPage}).`);
      pages.add(n);
      if (pages.size > maxCount) throw Error(`Mỗi lượt OCR tối đa ${maxCount} trang để đảm bảo độ chính xác.`);
    } else {
      throw Error(`Định dạng trang không hợp lệ: “${piece}”. Ví dụ đúng: 5-10 hoặc 5, 7, 9.`);
    }
  }
  return [...pages].sort((a, b) => a - b);
}
function formatDefaultOcrSpec(ocrPages, maxBatch = 5) {
  const list = (Array.isArray(ocrPages) ? ocrPages : []).map(Number).filter(n => n >= 1).sort((a, b) => a - b);
  if (!list.length) return '';
  const slice = list.slice(0, maxBatch);
  const contiguous = slice.every((n, i) => i === 0 || n === slice[i - 1] + 1);
  return contiguous && slice.length > 1 ? `${slice[0]}-${slice[slice.length - 1]}` : slice.join(', ');
}
async function runTextbookOcr(docId, pageNumbers) {
  const d = current().docs.find(item => item.id === docId);
  if (!d?.textbookId) throw Error('Tài liệu này không phải sách giáo khoa trong thư viện.');
  const pagesToRead = Array.isArray(pageNumbers) && pageNumbers.length ? pageNumbers : parseTextbookPageRange(formatDefaultOcrSpec(d.ocrPageNumbers, 5) || String(activeSourcePage || 1), d.totalPages || 1000, 15);
  if (!pagesToRead.length) throw Error('Chưa có số trang hợp lệ để chạy OCR.');
  const labelRange = pagesToRead.length > 1 ? `trang ${pagesToRead[0]}–${pagesToRead[pagesToRead.length - 1]} (${pagesToRead.length} trang)` : `trang ${pagesToRead[0]}`;
  c.modal('Đang đọc trang sách bằng AI (OCR)', `<div class="busy"><span class="spinner"></span>Đang gửi ${esc(labelRange)} của “${esc(d.name)}” tới AI để nhận dạng văn bản &amp; công thức LaTeX…<p>Kết quả sẽ tự động tách đoạn trích (chunk) và lưu vào chỉ mục FTS5 của sách.</p></div>`);
  try {
    const result = await api('/api/notebook/textbook/ocr-pages', { bookId: d.textbookId, pageNumbers: pagesToRead, consent: true });
    const chunks = Array.isArray(result.chunks) ? result.chunks : [];
    const mappedPages = chunks.map(ch => ({ number: ch.page, text: ch.text || '', location: ch.location || `Trang ${ch.page}`, chunkId: ch.chunkId || '', chapter: ch.chapter || '', lesson: ch.lesson || '', formulaCount: Number(ch.formulaCount) || 0, method: 'gemini_document_ocr' }));
    c.change('OCR sách giáo khoa ' + d.name, e => {
      const target = e.docs.find(item => item.id === docId);
      if (!target) return;
      target.fullBookIndexed = true;
      target.totalPages = Number(result.totalPages) || target.totalPages || 0;
      target.textPages = Number(result.textPages) || 0;
      target.chunkCount = Number(result.chunkCount) || 0;
      target.formulaChunkCount = Number(result.formulaChunkCount) || 0;
      target.ocrPageNumbers = Array.isArray(result.ocrPageNumbers) ? result.ocrPageNumbers : [];
      target.chapters = Array.isArray(result.chapters) ? result.chapters : (target.chapters || []);
      if (mappedPages.length) {
        target.pages = mappedPages;
        target.text = mappedPages.map(p => p.text).filter(Boolean).join('\n\n');
      }
      target.version = (target.version || 1) + 1;
    });
    const doneCount = Array.isArray(result.ocrUpdatedPages) ? result.ocrUpdatedPages.length : pagesToRead.length;
    c.toast?.(`Đã OCR xong ${doneCount} trang · Hiện có ${result.chunkCount || 0} đoạn trích (${result.formulaChunkCount || 0} đoạn có công thức).`);
    await showSource(docId, pagesToRead[0]);
  } catch (error) {
    c.modal('Chưa OCR được trang sách', `<div class="alert" role="alert">${esc(error?.message || 'Không thể chạy OCR AI cho các trang đã chọn.')}</div><p class="hint">Kiểm tra kết nối AI (Gemini) trong Cài đặt rồi thử lại với 3–5 trang mỗi lượt.</p>${foot(btn('open-source', 'Quay lại tài liệu', '', `data-doc="${esc(docId)}"`))}`);
    c.toast?.(error?.message || 'Chưa OCR được trang sách.');
  }
}
function renderTextbookChunkProofCards(chunks) {
  if (!Array.isArray(chunks) || !chunks.length) {
    return '<p class="hint" style="margin:6px 0 0">Chưa có đoạn trích văn bản nào trong chỉ mục. Nếu sách là bản PDF scan ảnh, hãy bấm <b>OCR bằng AI</b> ở trên để đọc nội dung &amp; công thức.</p>';
  }
  return chunks.map(ch => {
    const rawText = String(ch.text || ch.quote || '').trim();
    const preview = rawText.length > 360 ? rawText.slice(0, 360) + '…' : rawText;
    const bodyHtml = preview.includes('$') ? katexFragment(preview) : esc(preview);
    return `<div class="small-card" style="margin:6px 0;padding:8px 10px"><div class="row space" style="gap:6px;flex-wrap:wrap;margin-bottom:4px"><b>${esc(ch.location || ('Trang ' + ch.page))}</b><span class="pill" style="font-size:11px">${esc(ch.chunkId || '')}${ch.formulaCount ? ' · ' + ch.formulaCount + ' công thức' : ''}</span></div><div style="font-size:13px;line-height:1.5;white-space:pre-wrap">${bodyHtml}</div></div>`;
  }).join('');
}
let sourceComparisonObserver = null;
function alignSourceComparison() {
  const source = current()?.docs?.find(item => item.id === activeSourceDoc);
  if (source) mountTextbookChapters({ ...c, loadChapters: (bookId, chapters) => api('/api/notebook/textbook/chapters', { bookId, chapters }), showSource: (docId, qid, page) => {
    if (pdfSourceUrl(source)) {
      const backPage = activeSourcePage;
      return openPdfSource(c, source, () => showSource(docId, backPage, ''), { page, backLabel: '← Quay lại chương đã chọn' });
    }
    return c.showSource(docId, qid, page);
  } }, source, $('#dialog #textbook-index-panel'));
  sourceComparisonObserver?.disconnect();
  sourceComparisonObserver = null;
  const frame = $('#dialog .scan-layout iframe.source-frame');
  const input = $('#dialog .scan-layout #source-text-form textarea');
  if (!frame || !input) return;
  const align = () => {
    if (!frame.isConnected || !input.isConnected) return;
    frame.style.minHeight = '0';
    frame.style.height = `${input.getBoundingClientRect().height}px`;
  };
  align();
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(align);
  observer.observe(input);
  sourceComparisonObserver = observer;
  $('#dialog')?.addEventListener('close', () => {
    observer.disconnect();
    if (sourceComparisonObserver === observer) sourceComparisonObserver = null;
  }, { once: true });
}

function syncSourcePagination(body, docId, pageNumber, questionId = '') {
  const select = body.querySelector('#source-page');
  if (!select) return;
  const pages = [...select.options].map(option => Number(option.value));
  const index = pages.indexOf(Number(pageNumber));
  let pager = body.querySelector('.source-reader-pagination');
  if (!pager) { pager = document.createElement('nav'); pager.className = 'source-reader-pagination'; pager.setAttribute('aria-label', 'Chuyển trang văn bản OCR'); body.append(pager); }
  const makeButton = (number, label) => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'tiny-btn';
    button.dataset.action = 'source'; button.dataset.doc = docId; button.dataset.id = questionId;
    button.dataset.page = String(number || pageNumber); button.disabled = !number; button.textContent = label;
    return button;
  };
  body.querySelectorAll('.source-reader-navigation [data-action="source"]').forEach(node => node.remove());
  select.value = String(pageNumber);
  pager.replaceChildren(makeButton(pages[index-1], '← Trang trước'), select, makeButton(pages[index+1], 'Trang sau →'));
}

function mountSourceReader(doc, page, originalUrl, imageUrl, quote) {
  const dialog = $('#dialog'), body = dialog?.querySelector('.modal-body');
  if (!body) return;
  body.dataset.sourceDoc=doc.id;
  body.dataset.sourcePage=String(page.number);
  const controls = body.querySelector('.source-controls');
  const navigation = document.createElement('div'); navigation.className = 'source-reader-navigation';
  if (controls) {
    for (const node of [...controls.children]) {
      if (node.matches('.pill,#source-page,[data-action="source"]')) navigation.append(node);
    }
  }
  const text = String(page.text || '').trim();
  if (originalUrl) {
    const tabUrl = originalUrl.split('#')[0] + '#page=' + (Number(page.number) || 1);
    dialog.querySelector('.modal-head .source-reader-open-tab')?.remove();
    dialog.querySelector('.modal-head [data-action="close"]')?.insertAdjacentHTML('beforebegin', `<a class="tiny-btn source-reader-open-tab" href="${esc(tabUrl)}" target="_blank" rel="noopener noreferrer">Mở PDF ở tab mới ↗</a>`);
  }
  const content = document.createElement('section'); content.className = 'source-reader';
  content.setAttribute('aria-label', 'Nội dung tài liệu');
  const pageImages = (Array.isArray(page.images) ? page.images : []).filter(im => /^data:image\/(png|jpeg|webp|gif);base64,/i.test(String(im.data || '')));
  content.innerHTML = `<header><span>Trang ${Number(page.number) || 1}</span><span>${text ? 'Văn bản đọc từ nguồn · cần đối chiếu bản gốc' : 'Bản gốc · giữ nguyên công thức và hình ảnh'}</span></header>${text ? `<article class="source-reader-content">${sourceCitationPageHTML(page,quote)}</article>${pageImages.map(im=>`<figure><img src="${esc(im.data)}" alt="${esc(im.caption || 'Hình trong tài liệu')}" loading="lazy"></figure>`).join('')}` : ''}`;
  const unreviewed = !doc.sample && !page.teacherReviewed && page.reviewed !== true && page.needsReview !== false;
  if (imageUrl || originalUrl) {
    const frameSrc = originalUrl ? pdfFrameUrlForPage(originalUrl, page.number) : '';
    const frame = imageUrl ? `<img class="source-reader-original" src="${esc(imageUrl)}" alt="Trang gốc ${Number(page.number) || 1}">` : `<iframe class="source-reader-original" title="Tài liệu gốc · Trang ${Number(page.number) || 1}" src="${esc(frameSrc)}"></iframe>`;
    const extracted=document.createElement('details');extracted.className='source-reader-transcript';extracted.open=true;
    extracted.innerHTML='<summary>Nội dung OCR / văn bản đọc được · cần đối chiếu bản gốc</summary>';
    content.querySelectorAll('.source-reader-content,figure').forEach(el=>extracted.append(el));
    if(!text)extracted.insertAdjacentHTML('beforeend','<article class="source-reader-content"><p class="hint">Trang này chưa có nội dung OCR / văn bản đọc được. Chọn trang khác hoặc đối chiếu và nhập nội dung bên dưới.</p></article>');
    content.insertAdjacentHTML('beforeend',frame);content.append(extracted);
  } else if (!text) content.insertAdjacentHTML('beforeend','<p class="hint">Chưa có bản gốc hoặc văn bản để hiển thị. Tiến độ đọc tài liệu sẽ được cập nhật tự động.</p>');
  if (!text && !doc.personalLesson) {
    const curExamId = current()?.id || '';
    content.insertAdjacentHTML('beforeend', `<details class="source-reader-manual-edit"><summary>Nhập / đối chiếu văn bản thủ công cho trang ${Number(page.number) || 1}</summary><form id="source-text-form" data-exam="${esc(curExamId)}" data-doc="${esc(doc.id)}" data-page="${Number(page.number) || 1}" data-version="${doc.version || 1}"><textarea name="text" rows="8" aria-label="Nội dung nguồn trang ${Number(page.number) || 1}" placeholder="Gõ hoặc dán nội dung trang này để dùng làm nguồn cho AI và tách câu…"></textarea><div class="toolbar-row"><button type="submit" class="primary tiny-btn">Lưu bản đối chiếu</button></div></form></details>`);
  }
  const generateFoot = body.querySelector('.modal-foot:has([data-action="generate-from-source"])');
  body.querySelectorAll('iframe').forEach(frame => { try { frame.src = 'about:blank'; } catch { } frame.remove(); });
  body.replaceChildren();
  const progress = document.createElement('p'); progress.dataset.readerProgress = doc.id; progress.setAttribute('role','status'); progress.className = 'hint'; progress.hidden = doc.autoRead?.status === 'done' || Number(doc.autoRead?.percentRead) >= 100; progress.textContent = doc.autoRead?.status === 'done' ? 'Đã đọc toàn bộ tài liệu' : doc.autoRead?.error || (doc.autoRead ? 'Đang đọc tài liệu · ' + (doc.autoRead.percentRead || 0) + '%' : '');
  if (text && !doc.personalLesson) {
    navigation.insertAdjacentHTML('beforeend', btn('parse-old', 'Tách câu từ trang này', 'tiny-btn', `data-doc="${esc(doc.id)}"`));
  }
  body.append(navigation, progress, content);
  syncSourcePagination(body, doc.id, page.number);

  if (generateFoot) body.append(generateFoot);
  if (doc.autoRead && ['queued','processing','paused'].includes(doc.autoRead.status)) {
    const update = () => {
      if (!body.isConnected) { document.removeEventListener('source-read-finished', update); return; }
      if (doc.autoRead.status === 'done') {
        document.removeEventListener('source-read-finished', update);
        if (dialog.open && content.isConnected) {
          const updated = (doc.pages || []).find(p => Number(p.number) === Number(body.dataset.sourcePage || page.number));
          if (updated?.text && !content.querySelector('.source-reader-content')) {
            const article = document.createElement('article'); article.className = 'source-reader-content';
                        article.innerHTML = sourcePageHTML(updated);
            if (unreviewed && (imageUrl || originalUrl)) {
              const extracted = document.createElement('details'); extracted.className = 'source-reader-transcript';
              extracted.innerHTML = '<summary>Văn bản OCR · chưa đối chiếu, có thể sai chữ và công thức</summary>';
              extracted.append(article); content.append(extracted);
            } else content.querySelector('header')?.after(article);
          }
        }
      }
    };
    document.addEventListener('source-read-finished', update);
    dialog.addEventListener('close', () => document.removeEventListener('source-read-finished', update), {once:true});
  }

}
let sourceOpenSequence=0,sourceOpenCloseListener=null;
async function showSource(docId, page = 1, qid = null, citationQuote = null) {
  const openSequence=++sourceOpenSequence;
  const sourceDialog=$('#dialog');
  if(sourceOpenCloseListener)sourceDialog?.removeEventListener?.('close',sourceOpenCloseListener);
  sourceOpenCloseListener=()=>{sourceOpenSequence++;sourceOpenCloseListener=null;};
  sourceDialog?.addEventListener?.('close',sourceOpenCloseListener,{once:true});
  const e = current(), q = (qid === '' ? null : c.qget(qid || c.getSelected())), d = e.docs.find(d => d.id === (docId || q?.source?.docId)); if (!d) { c.showSource(docId, q?.id); return; } activeSourceDoc = d.id; activeSourcePage = Number(page);
  if (d.textbookId) {
    const ownerId = e.id;
    try {
      const cached = await api('/api/notebook/textbook/' + encodeURIComponent(d.textbookId) + '/pages/' + activeSourcePage);
      if (openSequence!==sourceOpenSequence || current().id !== ownerId || activeSourceDoc !== d.id || activeSourcePage !== Number(page) || !current().docs.some(doc=>doc.id===d.id)) return;
      const found = cached.pages?.find(item=>item.number===activeSourcePage);
      const previousPage=d.pages?.find(item=>Number(item.number)===activeSourcePage);
      d.libraryReady = !!cached.libraryReady; d.totalPages = cached.totalPages || d.totalPages;
      d.autoRead = {status: cached.readComplete ? 'done' : 'library-pending',percentRead: d.totalPages ? Math.round(100 * (cached.readPages || 0) / d.totalPages) : 0};
      if (found && (String(found.text||'').trim() || !String(previousPage?.text||'').trim())) {
        const map = new Map((d.pages || []).map(item=>[item.number,item])); map.set(found.number,found);
        d.pages = d.fullBookIndexed ? Array.from({length:d.totalPages},(_,i)=>map.get(i+1)||{number:i+1,text:''}) : [...map.values()].sort((a,b)=>a.number-b.number);
      }
      paintAutomaticRead(d);
    } catch(error) { if(openSequence===sourceOpenSequence)c.toast(error.message || 'Chưa lấy được nội dung SGK từ backend.'); }
  }
  if(openSequence!==sourceOpenSequence||current()!==e||!e.docs.includes(d))return;
  let pages = pagesOf(d);
  const total = Number(d.totalPages);
  if (citationQuote === null && (d.kind === 'pdf' || d.textbookId) && Number.isInteger(total) && total > pages.length && total <= 2000 && pages.every(p => p.number >= 1 && p.number <= total)) {
    const available = new Map(pages.map(p => [p.number, p]));
    pages = Array.from({length: total}, (_, i) => available.get(i + 1) || {number: i + 1, text: '', needsOCR: true});
  }
  const matchedPage = pages.find(p => p.number === activeSourcePage);
  if (!matchedPage && (pages.length || activeSourcePage !== 1)) {
    c.modal(esc(d.name), `<p class="alert" role="alert">Trang ${esc(activeSourcePage)} không còn trong tài liệu. Hãy đối chiếu tệp nguồn và xác định lại trang của câu.</p>${pages.length ? foot(btn('open-source', 'Mở tài liệu từ đầu', '', 'data-doc="' + esc(d.id) + '"')) : ''}`);
    return;
  }
  const p = matchedPage || pages[0] || { number: 1, text: '' }; activeSourcePage = p.number;
  if(citationQuote!==null&&String(p.text||'').trim()){
    c.modal(esc(d.name),`<div class="source-controls"><select id="source-page" aria-label="Trang / slide">${pages.map(item=>`<option value="${item.number}" ${item.number===p.number?'selected':''}>Trang ${item.number}</option>`).join('')}</select></div>`);
    mountSourceReader(d,p,'',null,String(citationQuote));
    const body=$('#dialog .modal-body');body.dataset.sourceDoc=d.id;
    if(d.fileId||pdfSourceUrl(d)){
      const originalButton=document.createElement('button');originalButton.type='button';originalButton.className='tiny-btn';originalButton.textContent='Xem bản gốc';
      originalButton.onclick=()=>openPdfSource(c,d,()=>showSource(d.id,p.number,qid,citationQuote),{page:p.number});
      body.querySelector('.source-reader-navigation')?.append(originalButton);
    }
    body.querySelector('#citation-jump-target')?.scrollIntoView?.({block:'center'});
    return;
  }
  // Chuyển trang OCR tại chỗ: giữ nguyên iframe/PDF và canvas chọn hình.
  const existingBody = $('#dialog[open] .modal-body');
  const existingReader = existingBody?.querySelector('.source-reader');
  if (citationQuote === null && existingReader && existingBody.dataset.sourceDoc === d.id) {
    const quote = q?.source?.docId === d.id && Number(q.source.page || 1) === p.number ? String(q.source.quote || '') : '';
    existingBody.dataset.sourcePage = String(p.number);
    existingReader.querySelector(':scope > header > span:first-child').textContent = `Trang ${p.number}`;
    let transcript = existingReader.querySelector('.source-reader-transcript');
    let article = existingReader.querySelector('.source-reader-content');
    if (!article) {
      article = document.createElement('article'); article.className = 'source-reader-content';
      if (existingReader.querySelector('.source-reader-original')) {
        if (!transcript) { transcript = document.createElement('details'); transcript.className = 'source-reader-transcript'; transcript.innerHTML = '<summary>Văn bản OCR · cần đối chiếu bản gốc</summary>'; existingReader.append(transcript); }
        transcript.append(article);
      } else existingReader.querySelector('header').after(article);
    }
    article.innerHTML = String(p.text || '').trim() ? sourceCitationPageHTML(p, quote) : '<p class="hint">Trang này chưa có văn bản OCR. Tiến độ đọc sẽ được cập nhật tự động.</p>';
    existingReader.querySelectorAll('figure').forEach(node => node.remove());
    const manual = existingReader.querySelector('.source-reader-manual-edit');
    if (manual) { manual.hidden = Boolean(String(p.text || '').trim()); const form = manual.querySelector('form'); if (form) { form.dataset.page = String(p.number); form.dataset.version = String(d.version || 1); form.querySelector('textarea').value = ''; } const summary = manual.querySelector('summary'); if (summary) summary.textContent = `Nhập / đối chiếu văn bản thủ công cho trang ${p.number}`; }
    for (const im of (Array.isArray(p.images) ? p.images : []).filter(im => /^data:image\/(png|jpeg|webp|gif);base64,/i.test(String(im.data || '')))) {
      article.insertAdjacentHTML('beforeend', `<figure><img src="${esc(im.data)}" alt="${esc(im.caption || 'Hình trong tài liệu')}" loading="lazy"></figure>`);
    }
    if (transcript) transcript.open = true;
    const nav = existingBody.querySelector('.source-reader-navigation'), select = existingBody.querySelector('#source-page');
    if (select) select.value = String(p.number);
    const headerState = existingReader.querySelector(':scope > header > span:last-child');
    if (headerState) headerState.textContent = String(p.text || '').trim() ? 'Văn bản đọc từ nguồn · cần đối chiếu bản gốc' : 'Trang chưa có văn bản OCR';
    syncSourcePagination(existingBody, d.id, p.number, q?.id || '');
    const link = $('#dialog .modal-head .source-reader-open-tab');
    if (link) link.href = link.href.split('#')[0] + '#page=' + p.number;
    article.scrollIntoView({block:'nearest'});
    return;
  }
  const original = d.fileId ? await db.get('file:' + d.fileId) : null;
  if (openSequence !== sourceOpenSequence || current() !== e) return;
  const pdfEmbedUrl = d.kind === 'pdf' && original && status?.localPoC ? `${mvpDataUriToBlobUrl(original, String(d.fileId || d.id))}#page=${p.number}` : '';
  const image = d.kind === 'pdf' && d.fileId && !status?.localPoC ? `/api/page-image?file=${d.fileId}&page=${p.number}` : d.kind === 'image' ? original : null;
  const remotePdfUrl = !pdfEmbedUrl ? pdfSourceUrl(d) : '';
  const isIndexedTextbook = Boolean(d.textbookId && (d.fullBookIndexed || d.sourceType === 'textbook'));
  const ocrNeedCount = Array.isArray(d.ocrPageNumbers) ? d.ocrPageNumbers.length : 0;
  const pageUnreadable = Boolean(p.needsOCR || !String(p.text || '').trim());
  const pageMethod = p.method || d.method;
  const pageStatusPill = d.sample ? 'Tài liệu mẫu tự soạn' : (isIndexedTextbook && pageUnreadable && ocrNeedCount > 0) ? `PDF scan · ${ocrNeedCount} trang cần OCR AI` : (isIndexedTextbook && Number(d.chunkCount) > 0) ? `Đã lập chỉ mục (${d.chunkCount} đoạn trích)` : pageUnreadable ? 'Chưa đọc được' : pageMethod === 'gemini_document_ocr' ? 'AI đã đọc' : pageMethod === 'manual' ? 'Văn bản đã đối chiếu' : p.method === 'tesseract-local' ? 'Đã rút trích tại máy' : 'Nội dung đọc từ tệp';
  const matchedQuote = citationQuote !== null ? String(citationQuote) : q?.source?.docId === d.id && Number(q.source.page || 1) === p.number ? String(q.source.quote || '') : '';
  const pageIdx = pages.findIndex(x => x.number === p.number);
  const prevPage = pageIdx > 0 ? pages[pageIdx - 1].number : null;
  const nextPage = pageIdx >= 0 && pageIdx + 1 < pages.length ? pages[pageIdx + 1].number : null;
  c.modal(esc(d.name), `<div class="source-controls source-jump-bar" data-source-active-page="${p.number}" data-version="${Number(d.version) || 1}"><span class="pill">${pageStatusPill}</span>${pages.length > 1 ? `${prevPage ? btn('source', '← Trang trước', 'tiny-btn', `data-doc="${esc(d.id)}" data-page="${prevPage}" data-id="${esc(q?.id || '')}"`) : ''}<select id="source-page" aria-label="Trang / slide">${pages.map(x => `<option value="${x.number}" ${x.number === p.number ? 'selected' : ''}>${d.kind === 'slides' ? 'Slide' : 'Trang'} ${x.number}${pages.length > 1 ? ' / ' + pages.length : ''}</option>`).join('')}</select>${nextPage ? btn('source', 'Trang sau →', 'tiny-btn', `data-doc="${esc(d.id)}" data-page="${nextPage}" data-id="${esc(q?.id || '')}"`) : ''}` : ''}</div>`);
  mountSourceReader(d, p, pdfEmbedUrl || remotePdfUrl, image, matchedQuote);
  if (matchedQuote && p.text) setTimeout(() => { if (typeof document !== 'undefined') document.getElementById('citation-jump-target')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, 40);
}
async function runOCR(docId) { const d = current().docs.find(d => d.id === docId); if (d?.textbookId && !d?.fileId) { const rangeEl = typeof document !== 'undefined' ? document.querySelector('#dialog #textbook-ocr-range') : null; const spec = rangeEl?.value || formatDefaultOcrSpec(d.ocrPageNumbers, 5) || String(activeSourcePage || 1); const nums = parseTextbookPageRange(spec, d.totalPages || 1000, 15); await runTextbookOcr(docId, nums); return; } if (status?.localPoC) { if (!d?.fileId) throw Error('Chưa có tệp gốc.'); const pages = pagesOf(d); const needOcrPages = d.kind === 'pdf' ? pages.filter(p => p.needsOCR || !String(p.text || '').trim()).map(p => p.number) : []; const pageNumbers = d.kind === 'pdf' ? (needOcrPages.length ? needOcrPages : [activeSourcePage]) : null; showSourceConsent({ examId: current().id, fileId: d.fileId, name: d.name, ext: d.name.split('.').pop().toLowerCase(), docId: d.id, page: activeSourcePage, onlyNeedsOcr: needOcrPages.length > 0, pageNumbers }); return; } if (!d?.fileId) throw Error('Tài liệu này không có ảnh/PDF gốc.'); if (!['image', 'pdf'].includes(d.kind)) throw Error('Tệp này đã đọc văn bản trực tiếp; không cần nhận dạng ảnh.'); await db.get('file:' + d.fileId); const page = activeSourcePage; ocrAbortController?.abort(); ocrAbortController = new AbortController(); const signal = ocrAbortController.signal; c.modal('Rút trích đề thi', `<div class="busy"><span class="spinner"></span>Đang nhận dạng tiếng Việt và tiếng Anh tại máy…<p>Đối chiếu công thức, ký hiệu và các từ bị đánh dấu sau khi xong.</p></div>${foot(btn('cancel-ocr', 'Hủy nhận dạng', 'danger'))}`); try { const result = await api('/api/ocr', { fileId: d.fileId, name: d.name, page }, signal); const hasText = Boolean(String(result?.text || '').trim()); c.change('Rút trích trang ' + page + ' của ' + d.name, e => { d.pages ??= [{ number: 1, text: '' }]; const p = d.pages.find(p => p.number === page); Object.assign(p, { ...result, needsOCR: !hasText }); d.text = d.pages.map(p => p.text).join('\n\n'); e.questions.filter(q => q.source?.docId === d.id).forEach(q => { touch(q); check(e, q); }); }); await showSource(d.id, page); } catch (error) { if (error?.name === 'AbortError') { c.toast('Đã hủy quá trình nhận dạng OCR.'); return; } c.modal('Chưa rút trích được tài liệu', `<div class="alert" role="alert">${esc(error?.message || 'Không thể nhận dạng trang này lúc này.')}</div><p class="hint">Thầy cô có thể quay lại tài liệu để nhập tay phần nội dung đã đối chiếu hoặc thử nhận dạng lại.</p>${foot(btn('open-source', 'Quay lại tài liệu', '', `data-doc="${esc(d.id)}"`) + btn('source-extract', 'Thử lại', 'primary', `data-doc="${esc(d.id)}"`))}`); c.toast?.(error?.message || 'Chưa rút trích được tài liệu.'); } finally { ocrAbortController = null; } }
function showExtract() { const docs = current().docs.filter(d => ['image', 'pdf'].includes(d.kind)); c.modal('Rút trích đề thi', `${note('Nhận dạng tại máy bằng dữ liệu tiếng Việt/Anh. Văn bản và vị trí chưa chắc được giữ để thầy cô đối chiếu; ký hiệu Toán cần kiểm tra lại.')}<div class="small-card">${docs.length ? docs.map(d => `<div class="row space"><span>${esc(d.name)}</span>${btn('open-source', 'Mở & rút trích', '', `data-doc="${d.id}"`)}</div>`).join('') : note('Chưa có ảnh hoặc PDF trong đề này.')}</div>${foot(btn('import-doc', 'Thêm ảnh / PDF gốc', 'primary'))}`); }
function oldQuestionCardHTML(q, i) {
  const doc = textToRich(q.stem || '');
  const nodes = doc.content || [];
  const leadIdx = nodes.findIndex(n => n.type !== 'table');
  const leadText = leadIdx >= 0 ? documentPlain(nodes[leadIdx]) : '';
  const leadHtml = leadText ? (leadText.includes('$') ? katexFragment(leadText) : esc(leadText)) : '';
  const restHtml = nodes.map((node, idx) => {
    if (idx === leadIdx) return '';
    if (node.type === 'table') {
      const rows = (node.content || []).map((tr, ri) => `<tr>${(tr.content || []).map(cell => {
        const tag = cell.type === 'tableHeader' || ri === 0 ? 'th' : 'td';
        const cellText = documentPlain(cell);
        return `<${tag}>${cellText.includes('$') ? katexFragment(cellText) : esc(cellText)}</${tag}>`;
      }).join('')}</tr>`).join('');
      return `<table class="import-preview-table"><tbody>${rows}</tbody></table>`;
    }
    const plain = documentPlain(node);
    return plain ? `<div>${plain.includes('$') ? katexFragment(plain) : esc(plain)}</div>` : '';
  }).filter(Boolean).join('');
  const badges = [
    q.type === 'truefalse' ? '<span class="pill">Đúng–Sai</span>' : '',
    q.type === 'essay' ? '<span class="pill">Tự luận</span>' : '',
    q.answerKnown && Number.isInteger(q.answer) && (!q.type || q.type === 'mcq') && q.answer >= 0 && q.answer < 26 ? `<span class="pill">Đáp án ${String.fromCharCode(65 + q.answer)}</span>` : '',
    q.sourcePage ? `<span class="pill">Trang ${q.sourcePage}</span>` : '',
    q.incomplete ? '<span class="pill warn">Cần bổ sung phương án</span>' : '',
    q.needsReview && !q.incomplete ? '<span class="pill warn">Cần rà lại (OCR/công thức)</span>' : '',
  ].filter(Boolean).join(' ');
  const isTrueFalse = q.type === 'truefalse';
  const opts = Array.isArray(q.options) ? q.options : [];
  const optsHtml = opts.length ? `<p>${opts.map((o, j) => {
    const label = isTrueFalse ? `${String.fromCharCode(97 + j)}) ` : `${String.fromCharCode(65 + j)}. `;
    const optText = o || '[chưa đọc được]';
    return label + (optText.includes('$') ? katexFragment(optText) : esc(optText));
  }).join('<br>')}</p>` : '';
  const imgsHtml = (q.images || []).map(im => `<img class="import-image-preview" src="${esc(im.data)}" alt="${esc(im.caption)}">`).join('');
  return `<div class="small-card"><b>${q.type === 'essay' ? 'Bài' : 'Câu'} ${i + 1}${q.points ? ' (' + q.points + ' điểm)' : ''}.${leadHtml ? ' ' + leadHtml : ''}</b>${badges ? ' ' + badges : ''}${restHtml}${imgsHtml}${optsHtml}</div>`;
}
async function parseOld(id, allPages = false, range = null) {
  const e = current(), d = e.docs.find(d => d.id === id);
  if (!d) throw Error('Tài liệu không còn trong đề này.');
  const pages = pagesOf(d), currentPage = pages.find(p => p.number === activeSourcePage);
  const selectedPages = range ? pages.filter(p => p.number >= range[0] && p.number <= range[1]) : pages;
  if (range && !selectedPages.length) throw Error('Khoảng trang này không có trong tài liệu.');
  const pageEntry = p => ({ number: p.number, text: p.text || '', images: p.images || [], ...(Array.isArray(p.optionMarks) && p.optionMarks.length ? { optionMarks: p.optionMarks } : {}) });
  const singleMarks = Array.isArray(currentPage?.optionMarks) && currentPage.optionMarks.length ? { optionMarks: currentPage.optionMarks } : {};
  const payload = (allPages || range) ? { text: '', pages: selectedPages.map(pageEntry) } : { text: currentPage?.text || d.text || '', images: currentPage?.images || [], page: activeSourcePage, ...singleMarks };
  let result;
  try {
    result = await api('/api/parse-questions', payload);
  } catch (err) {
    const hasMarks = Boolean(payload.optionMarks || payload.pages?.some(item => item.optionMarks));
    if (err?.status === 422 && hasMarks && JSON.stringify(err.data || '').includes('optionMarks')) {
      const fallbackPayload = payload.pages ? { ...payload, pages: payload.pages.map(({ optionMarks, ...rest }) => rest) } : Object.fromEntries(Object.entries(payload).filter(([k]) => k !== 'optionMarks'));
      result = await api('/api/parse-questions', fallbackPayload);
    } else throw err;
  }
  if (current().id !== e.id) throw Error('Đã chuyển sang đề khác. Tách lại từ đúng đề.'); if (!result.questions?.length) { const msg = result.issues?.[0]?.message || 'Chưa tìm thấy câu đánh số “Câu 1.” hoặc “Bài 1.”. Có thể sửa bản nhập rồi thử lại.'; if ($('#dialog .source-reader-navigation, #dialog .source-controls')) { $('#dialog [data-parse-alert]')?.remove(); $('#dialog .source-reader-navigation, #dialog .source-controls').insertAdjacentHTML('afterend', `<p class="alert" role="alert" data-parse-alert>${esc(msg)}</p>`); $('#dialog [data-parse-alert]')?.scrollIntoView?.({ block: 'nearest' }); return; } throw Error(msg); } prepared = { type: 'old-questions', docId: id, page: activeSourcePage, allPages, questions: result.questions, examId: current().id, revision: current().revision }; const summary = result.summary, issuesHtml = result.issues?.length ? `<div class="alert" id="parse-issues"><b>Cần rà ${result.issues.length} mục theo trang/câu:</b><ul>${result.issues.map(issue => `<li>${esc(issue.message)}</li>`).join('')}</ul></div>` : ''; const detectedCount = result.questions.filter(q => q?.answerKnown).length; const parseNote = detectedCount ? `Đây là tách cấu trúc bằng quy tắc (${detectedCount}/${result.questions.length} câu đã nhận diện đáp án đánh dấu từ tài liệu gốc). Thầy cô rà soát lại đáp án và ký hiệu trước khi duyệt.` : 'Đây là tách cấu trúc bằng quy tắc, chưa suy luận đáp án. Thầy cô cần điền đáp án và rà soát ký hiệu trước khi duyệt.'; c.modal('Xem câu tách từ đề cũ', `${note(parseNote)}${pages.length > 1 ? `<div class="toolbar-row">${range ? `<span>Trang ${range[0]}–${range[1]}</span>` : btn(allPages ? 'parse-old' : 'parse-old-all', allPages ? 'Chỉ tách trang ' + activeSourcePage : 'Tách toàn bộ tài liệu (' + pages.length + ' trang)', 'tiny-btn', `data-doc="${esc(id)}"`)}${btn('parse-old-range', 'Chọn khoảng trang', 'tiny-btn', `data-doc="${esc(id)}"`)}${summary ? `<span class="pill">${summary.totalQuestions} câu · ${summary.pagesScanned} trang</span>` : ''}</div>` : summary ? `<p class="hint">Đã đọc ${summary.totalQuestions} câu · ${summary.completeCount} đủ phương án · ${summary.needsReviewCount} cần rà.</p>` : ''}${issuesHtml}<div class="generated-preview">${result.questions.map(oldQuestionCardHTML).join('')}</div>${foot(btn('apply-old-questions', 'Thêm vào đề hiện tại') + btn('apply-old-questions', 'Mở thành đề mới', 'primary', 'data-mode="new"'))}`);
}
let exportVariantSelection;
function collectEditorPages() {
  const sheets = [...document.querySelectorAll('.document-page')];
  if (!sheets.length) return null;
  return sheets.map((sheet, index) => ({
    page: Number(sheet.dataset.page) || index + 1,
    questionIds: [...sheet.querySelectorAll('.question[data-q]')].map(node => node.dataset.q).filter(Boolean),
    oversize: sheet.classList.contains('oversize-page'),
  }));
}
async function loadExportPreflight(examSnapshot) {
  const panel = $('#export-preflight-panel');
  if (!panel) return;
  try {
    const report = await api('/api/exports/preflight', { exam: examSnapshot, editorPages: collectEditorPages() });
    if (!panel.isConnected || !$('#dialog').open || current().id !== examSnapshot.id || current().revision !== examSnapshot.revision) return;
    latestExportPreflight = { examId: examSnapshot.id, revision: examSnapshot.revision, report };
    if (panel.hidden) {
      panel.dataset.preflightLoaded = 'true';
      panel.dataset.preflightReady = String(Boolean(report.ready));
      return;
    }
    const align = report.pageBreakAlignment || {}, ocr = report.ocrReviewItems || [], blocking = report.blockingIssues || [], warnings = report.warnings || [];
    const rawMismatches = Array.isArray(align.pageMismatches) ? align.pageMismatches : [];
    const explicitBreaks = Array.isArray(align.explicitPageBreakOrdinals) ? align.explicitPageBreakOrdinals : [];
    const oversizePages = Array.isArray(align.oversizePages) ? align.oversizePages : [];
    const isTeacherView = Boolean(c?.isTeacher?.());
    const mismatchMessages = rawMismatches.map(m => m.message || `Câu ${m.ordinal}: bàn soạn trang ${m.editorPage} / dự kiến ${align.paperLabel || 'A4 dọc'} trang ${m.estimatedA4Page}`);
    const icIssues = [...blocking, ...warnings].filter(issue => ['independent_check_mismatch', 'independent_check_inconclusive'].includes(String(issue?.code || issue?.type || '')));
    const icMismatchCount = icIssues.filter(issue => String(issue?.code || issue?.type || '') === 'independent_check_mismatch').length;
    const icInconclusiveCount = icIssues.filter(issue => String(issue?.code || issue?.type || '') === 'independent_check_inconclusive').length;
    const hasRealPageIssue = Boolean((explicitBreaks.length && rawMismatches.length) || oversizePages.length || blocking.some(issue => /page|break|ocr|source|overflow/i.test(String(issue?.code || issue?.type || ''))));
    const hasOcrIssue = Boolean(ocr.length || warnings.some(issue => /ocr|source|oversize|overflow/i.test(String(issue?.code || issue?.type || ''))));
    const hasPageOrOcr = hasRealPageIssue || hasOcrIssue;
    const isPageMismatchWarning = issue => String(issue?.code || issue?.type || '') === 'page_break_mismatch';
    const effectiveWarnings = hasRealPageIssue ? warnings : warnings.filter(issue => !isPageMismatchWarning(issue));
    const showAttention = Boolean(report.ready && (effectiveWarnings.length || ocr.length || (report.needsAttention && !rawMismatches.length)));
    const statusClass = !report.ready ? 'preflight-status-block' : showAttention ? 'preflight-status-warn' : 'preflight-status-ok';
    let statusLabel = 'Bản in đạt kiểm tra cơ bản';
    if (!report.ready) {
      statusLabel = `Có ${blocking.length} lỗi cần sửa trước khi in`;
    } else if (showAttention) {
      if (hasPageOrOcr && icIssues.length) statusLabel = 'Cần rà soát ngắt trang/OCR và đối chiếu đáp án độc lập';
      else if (icMismatchCount && icInconclusiveCount) statusLabel = `Có ${icMismatchCount} câu lệch đối chiếu & ${icInconclusiveCount} câu chưa đủ căn cứ`;
      else if (icMismatchCount) statusLabel = `Có ${icMismatchCount} câu lệch đối chiếu độc lập`;
      else if (icInconclusiveCount) statusLabel = `Có ${icInconclusiveCount} câu chưa đủ căn cứ đối chiếu`;
      else if (hasPageOrOcr) statusLabel = 'Cần rà soát ngắt trang / OCR trước khi in';
      else statusLabel = `Có ${effectiveWarnings.length || 1} cảnh báo cần rà soát trước khi in`;
    }
    const editorText = align.editorPageCount != null ? `Bàn soạn: ${align.editorPageCount} trang${isTeacherView ? ' (đang mở Đáp án · GV)' : ''} · ` : '';
    const paperLabel = align.paperLabel || 'A4 dọc';
    const pageLine = `${editorText}Dự kiến ${paperLabel}: ${align.estimatedPageCount ?? align.estimatedA4PageCount ?? 0} trang${explicitBreaks.length ? ` · Ngắt trang tay trước câu ${explicitBreaks.join(', ')}` : ''}${oversizePages.length ? ` · Trang vượt khổ ${paperLabel}: ${oversizePages.join(', ')}` : ''}`;
    const seenIssues = new Set(hasRealPageIssue ? mismatchMessages : []);
    const mismatchHtml = hasRealPageIssue && rawMismatches.length
      ? `<ul class="preflight-list">${rawMismatches.slice(0, 5).map((m, idx) => renderPreflightIssueItemHTML({ ...m, message: mismatchMessages[idx] }, examSnapshot)).join('')}</ul>`
      : (!hasRealPageIssue && rawMismatches.length ? `<p class="hint">Thông tin tham khảo: Số trang trên bàn soạn${isTeacherView ? ' (đang hiện đáp án & lời giải GV)' : ''} chỉ mang tính xem trước; bản in ${paperLabel} tự ngắt gọn ${align.estimatedPageCount ?? align.estimatedA4PageCount ?? 0} trang.</p>` : '');
    const ocrHtml = ocr.length ? `<div class="preflight-ocr"><b>Thành phần OCR / nguồn cần giáo viên duyệt (${ocr.length}):</b><ul class="preflight-list">${ocr.slice(0, 6).map(item => renderPreflightIssueItemHTML({ ...item, actionTarget: item?.actionTarget || 'source' }, examSnapshot)).join('')}</ul></div>` : '';
    const icCheckHtml = icIssues.length ? `<div class="preflight-check-warnings"><b>Đối chiếu giải độc lập (${icIssues.length}):</b><ul class="preflight-list">${icIssues.slice(0, 6).map(item => { if (item?.message) seenIssues.add(item.message); return renderPreflightIssueItemHTML({ ...item, actionTarget: item?.actionTarget || 'independent' }, examSnapshot, 'Cần rà soát kết quả giải độc lập.'); }).join('')}</ul></div>` : '';
    const uniqueIssues = [...blocking, ...effectiveWarnings].filter(issue => issue?.message && !seenIssues.has(issue.message) && (seenIssues.add(issue.message), true));
    const issuesHtml = uniqueIssues.length ? `<ul class="preflight-list">${uniqueIssues.slice(0, 6).map(issue => renderPreflightIssueItemHTML(issue, examSnapshot)).join('')}</ul>` : '';
    panel.dataset.preflightLoaded = 'true';
    panel.dataset.preflightReady = String(Boolean(report.ready));
    const isCleanGreen = Boolean(report.ready && !showAttention && !hasRealPageIssue && !ocr.length && !icIssues.length && !uniqueIssues.length);
    if (isCleanGreen) {
      panel.innerHTML = `<div class="preflight-head"><b>Kiểm tra trước khi xuất</b><span class="pill ${statusClass}">${esc(statusLabel)}</span><span class="hint" style="margin:0 0 0 auto">${esc(pageLine)}</span></div>`;
    } else {
      panel.innerHTML = `<div class="preflight-head"><b>Kiểm tra trước khi xuất</b><span class="pill ${statusClass}">${esc(statusLabel)}</span></div><p class="hint">${esc(pageLine)}</p>${mismatchHtml}${ocrHtml}${icCheckHtml}${issuesHtml}`;
    }
  } catch (error) {
    if (!panel.isConnected) return;
    panel.dataset.preflightLoaded = 'error';
    panel.innerHTML = `<p class="hint" role="status">Chưa tải được đối chiếu bản in: ${esc(formatTeacherError(error, 'Không thể kết nối kiểm tra bản in.'))} ${btn('export', 'Thử lại', 'tiny-btn', 'type="button"')}</p>`;
  }
}
async function loadExportHistory(examId) {
  const box = $('#export-history-list');
  if (!box) return;
  try {
    const res = await fetch('/api/exams/' + encodeURIComponent(examId) + '/exports', { headers: db.workspaceHeaders() });
    if (!box.isConnected || !$('#dialog').open || current().id !== examId) return;
    if (res.status === 404 || !res.ok) {
      box.innerHTML = '<p class="hint">Chưa có lịch sử bản đã xuất cho đề này.</p>';
      return;
    }
    const data = await res.json();
    const rows = Array.isArray(data?.exports) ? data.exports : (Array.isArray(data?.items) ? data.items : []);
    box.innerHTML = renderExportHistoryHTML(rows);
  } catch {
    if (box.isConnected) box.innerHTML = '<p class="hint">Chưa tải được lịch sử bản đã xuất.</p>';
  }
}

function readExportDialogConfig(exam, fallbackDataset = {}) {
  const presetSel = $('#export-exam-preset');
  const examPreset = normalizeExamPresetKey(presetSel?.value || fallbackDataset.examPreset || exam?.layout?.examPreset || exam?.examPreset);
  const baseLayout = examPreset !== normalizeExamPresetKey(exam?.layout?.examPreset || exam?.examPreset) ? applyExamPresetDefaults(exam?.layout, examPreset) : (exam?.layout || {});
  const officialHeaderEl = $('#export-official-header');
  const solModeEl = $('#export-solution-mode');
  const officialHeader = officialHeaderEl ? officialHeaderEl.checked : (fallbackDataset.officialHeader !== undefined ? fallbackDataset.officialHeader !== 'false' : examPreset !== 'classic' || exam?.layout?.officialHeader !== false);
  const solutionMode = solModeEl?.value || fallbackDataset.solutionMode || exam?.layout?.solutionMode || 'both';
  const department = ($('#export-header-department')?.value ?? fallbackDataset.department ?? exam?.department ?? '').trim();
  const school = ($('#export-header-school')?.value ?? fallbackDataset.school ?? exam?.school ?? '').trim();
  const teacherTeam = ($('#export-header-team')?.value ?? fallbackDataset.teacherTeam ?? exam?.teacherTeam ?? '').trim();
  const examPeriod = ($('#export-exam-period')?.value ?? fallbackDataset.examPeriod ?? exam?.examPeriod ?? '').trim();
  const academicYear = ($('#export-academic-year')?.value ?? fallbackDataset.academicYear ?? exam?.academicYear ?? '').trim();
  const classLabel = ($('#export-class-label')?.value ?? fallbackDataset.classLabel ?? exam?.classLabel ?? '').trim();
  const variantCode = ($('#export-exam-code')?.value ?? fallbackDataset.examCode ?? exam?.variantCode ?? exam?.examCode ?? '').trim();
  const readBool = (id, fallbackKey, defaultVal) => { const el = $(id); if (el) return Boolean(el.checked); if (fallbackDataset[fallbackKey] !== undefined) return fallbackDataset[fallbackKey] === 'true'; return Boolean(defaultVal); };
  const showScoreBox = readBool('#export-show-score-box', 'showScoreBox', baseLayout.showScoreBox);
  const writeOnPaper = readBool('#export-write-on-paper', 'writeOnPaper', baseLayout.writeOnPaper);
  const pgEl = $('#export-part-grouping');
  const partGrouping = pgEl
    ? (pgEl.checked ? 'auto' : 'none')
    : (fallbackDataset.partGrouping !== undefined
      ? (['auto', 'true'].includes(String(fallbackDataset.partGrouping)) ? 'auto' : 'none')
      : (baseLayout.partGrouping || 'none'));
  const partNumbering = baseLayout.partNumbering || (partGrouping === 'auto' && examPreset !== 'classic' ? 'per_part' : 'continuous');
  const teacherCleanRubric = readBool('#export-teacher-clean-rubric', 'teacherCleanRubric', baseLayout.teacherCleanRubric);
  const showSignatureBlock = readBool('#export-show-signature', 'showSignatureBlock', baseLayout.showSignatureBlock);
  return {
    examPreset,
    officialHeader,
    solutionMode,
    showPageNumbers: readBool('#export-show-page-numbers','showPageNumbers',baseLayout.showPageNumbers !== false),
    department,
    school,
    teacherTeam,
    examPeriod,
    academicYear,
    classLabel,
    variantCode,
    showScoreBox,
    writeOnPaper,
    partGrouping,
    partNumbering,
    teacherCleanRubric,
    showSignatureBlock,
  };
}
function applyExportDialogToExam(exam, fallbackDataset = {}) {
  const cfg = readExportDialogConfig(exam, fallbackDataset);
  exam.department = cfg.department;
  exam.school = cfg.school;
  exam.teacherTeam = cfg.teacherTeam;
  exam.examPeriod = cfg.examPeriod;
  exam.academicYear = cfg.academicYear;
  exam.classLabel = cfg.classLabel;
  exam.variantCode = cfg.variantCode;
  exam.examCode = cfg.variantCode;
  const baseLayout = cfg.examPreset !== normalizeExamPresetKey(exam.layout?.examPreset || exam.examPreset) ? applyExamPresetDefaults(exam.layout, cfg.examPreset) : (exam.layout || {});
  exam.layout = {
    ...baseLayout,
    examPreset: cfg.examPreset,
    officialHeader: cfg.officialHeader,
    mcqLayout:exam.layout?.mcqLayout||(Number(exam.layout?.mcqColumns)>=1?'fixed':'auto'),
    showPageNumbers: cfg.showPageNumbers,
    solutionMode: cfg.solutionMode,
    showScoreBox: cfg.showScoreBox,
    writeOnPaper: cfg.writeOnPaper,
    partGrouping: cfg.partGrouping,
    partNumbering: cfg.partNumbering,
    teacherCleanRubric: cfg.teacherCleanRubric,
    showSignatureBlock: cfg.showSignatureBlock,
  };
  const headerConfig = {
    examPreset: cfg.examPreset,
    officialHeader: cfg.officialHeader,
    department: cfg.department,
    school: cfg.school,
    teacherTeam: cfg.teacherTeam,
    examPeriod: cfg.examPeriod,
    academicYear: cfg.academicYear,
    classLabel: cfg.classLabel,
    variantCode: cfg.variantCode,
    showScoreBox: cfg.showScoreBox,
    writeOnPaper: cfg.writeOnPaper,
    partGrouping: cfg.partGrouping,
    partNumbering: cfg.partNumbering,
    teacherCleanRubric: cfg.teacherCleanRubric,
    showSignatureBlock: cfg.showSignatureBlock,
  };
  return { cfg, headerConfig };
}
async function readWatermark(file) {
  if (file.size > 2e6) throw Error('Hình mờ ảnh tối đa 2 MB.');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('Chọn ảnh PNG, JPG hoặc WebP.');
  const bitmap = await createImageBitmap(file).catch(() => { throw Error('Không đọc được hình mờ.'); });
  try {
    if (bitmap.width * bitmap.height > 16000000) throw Error('Hình mờ quá lớn.');
    if (file.type !== 'image/webp') {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    const png = canvas.toDataURL('image/png');
    if (png.length > 4 * Math.ceil(2e6 / 3) + 22) throw Error('Hình mờ PNG sau chuyển đổi vượt 2 MB.');
    return png;
  } finally {
    bitmap.close();
  }
}

function showExport(restore=false) {
  const priorOptions = restore && lastDialogExam === current().id ? lastDialogOptions : null;
  latestExportPreflight = null; latestExportPreflightPromise = null;
  const e = current(), snapshot = clone(e);
  const curPreset = normalizeExamPresetKey(e.layout?.examPreset || e.examPreset);
  const curMeta = getExamPresetMeta(curPreset);
  const hasOfficialHeader = e.layout?.officialHeader !== undefined ? Boolean(e.layout.officialHeader) : true;
  const variantCodeVal = String(e.variantCode || e.examCode || '').trim();
  const showScoreChecked = e.layout?.showScoreBox !== undefined ? Boolean(e.layout.showScoreBox) : (curPreset === 'school_periodic' || curPreset === 'primary_tt27');
  const writePaperChecked = e.layout?.writeOnPaper !== undefined ? Boolean(e.layout.writeOnPaper) : (curPreset === 'school_periodic' || curPreset === 'primary_tt27');
  const partGroupChecked = (e.layout?.partGrouping || (curPreset !== 'classic' ? 'auto' : 'none')) === 'auto';
  const cleanRubricChecked = Boolean(e.layout?.teacherCleanRubric);
  const showSignatureChecked = e.layout?.showSignatureBlock !== undefined ? Boolean(e.layout.showSignatureBlock) : curPreset === 'bgd_thpt_2025';
  c.modal('Xuất đề', `${note('Chọn bản học sinh hoặc giáo viên, rồi tải Word, PDF hoặc in đề.')} <section id="export-preflight-panel" hidden aria-hidden="true" data-preflight-loaded="false"></section> <h3 class="export-section-title">Chọn bản xuất</h3><div class="grid2 export-cards-grid">${[false, true].map(t => `<div class="choice-card export-choice-card ${t ? 'is-teacher' : 'is-student'}"><h3>${t ? 'Bản giáo viên' : 'Bản học sinh'}</h3><p>${t ? 'Kèm đáp án, lời giải và thang điểm.' : 'Chỉ có câu hỏi và ngữ liệu.'}</p><div class="export-formats">${['docx', 'pdf'].map(format => btn('export-file', format === 'docx' ? 'Word (.docx)' : format === 'pdf' ? 'PDF' : 'HTML', format === 'docx' ? 'primary' : '', `data-teacher="${t}" data-format="${format}"`)).join('')}${btn('preview-export-a4', 'Xem trước A4', '', `type="button" data-teacher="${t}"`)}${btn('print-exam', 'In đề', '', 'type="button" data-teacher="' + t + '"')}</div><details class="export-extra-formats"><summary>Định dạng khác</summary><div class="export-formats">${btn('export-file', 'HTML', '', `data-teacher="${t}" data-format="html"`)}${btn('export-latex', 'LaTeX (.tex)', '', 'data-teacher="' + t + '"')}</div></details></div>`).join('')}</div><div id="export-a4-preview-box" class="export-a4-preview-box" hidden aria-live="polite"></div><section id="export-school-preset-panel" class="small-card export-school-preset-panel"><div class="export-school-head"><h3 class="export-section-title" style="margin:0">Thể thức đề</h3></div><label class="export-preset-select-label">Mẫu đề<select id="export-exam-preset">${EXAM_PAPER_PRESETS_UI.map(p => `<option value="${p.id}" ${curPreset === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label><p class="hint" id="export-preset-desc">${esc(curMeta.description)}</p><details id="export-header-disclosure" class="export-disclosure"><summary>Thông tin đầu đề &amp; tùy chọn trình bày</summary><div class="export-class-row"><label for="export-class-label">Lớp / đợt thi (tùy chọn)</label><input id="export-class-label" maxlength="80" placeholder="Ví dụ: Lớp 9A · Giữa kỳ I" value="${esc(lastExportClassLabel)}"></div><div class="export-header-fields"><label>Sở / Phòng GD&amp;ĐT (bản xuất)<input id="export-header-department" maxlength="180" value="${esc(e.department ?? '')}" placeholder="Ví dụ: SỞ GD&amp;ĐT / PHÒNG GD&amp;ĐT"></label><label>Trường / Đơn vị (bản xuất)<input id="export-header-school" maxlength="180" value="${esc(e.school ?? '')}" placeholder="Ví dụ: TRƯỜNG THPT ..."></label><label>Tổ chuyên môn<input id="export-header-team" maxlength="120" value="${esc(e.teacherTeam ?? '')}" placeholder="Ví dụ: TỔ TOÁN - TIN"></label><label>Tên kỳ kiểm tra<input id="export-exam-period" list="export-exam-periods-list" maxlength="160" value="${esc(e.examPeriod ?? '')}" placeholder="Ví dụ: KIỂM TRA GIỮA HỌC KỲ I"></label><label>Năm học<input id="export-academic-year" maxlength="60" value="${esc(e.academicYear ?? '')}" placeholder="Ví dụ: 2025 - 2026"></label><label>Mã đề / Mã phách<input id="export-exam-code" maxlength="20" value="${esc(variantCodeVal)}" placeholder="Ví dụ: 101"></label></div><datalist id="export-exam-periods-list">${EXAM_PERIOD_SUGGESTIONS.map(s => `<option value="${esc(s)}"></option>`).join('')}</datalist><div class="export-toggle-grid"><label class="consent"><input type="checkbox" id="export-show-score-box" ${showScoreChecked ? 'checked' : ''}> Hiện Khung Điểm &amp; Lời phê</label><label class="consent"><input type="checkbox" id="export-write-on-paper" ${writePaperChecked ? 'checked' : ''}> Sinh dòng chấm / ô làm bài trên đề</label><label class="consent"><input type="checkbox" id="export-part-grouping" ${partGroupChecked ? 'checked' : ''}> Tự động gom PHẦN I–IV (BGD 2025)</label><label class="consent"><input type="checkbox" id="export-teacher-clean-rubric" ${cleanRubricChecked ? 'checked' : ''}> Bản GV sạch nộp tổ (ẩn nhật ký AI)</label><label class="consent"><input type="checkbox" id="export-show-signature" ${showSignatureChecked ? 'checked' : ''}> Khung ký duyệt cuối đề</label></div>${btn('save-export-school-profile', 'Lưu mặc định trường tôi', 'tiny-btn', 'type="button"')}</details></section>${status?.matrixPython && e.questions.length >= 2 ? `<details id="export-variants"><summary>Tạo nhiều mã đề (trộn câu &amp; phương án)</summary><fieldset><legend>Câu được đổi thứ tự</legend><p>Chọn câu theo từng phần để trộn thứ tự. Thứ tự phương án và đáp án từng câu được giữ.</p>${e.questions.map((q, i) => `<label class="consent"><input type="checkbox" value="${esc(q.id)}" data-kind="${esc(q.type || 'mcq')}" data-unit="${esc(variantUnitKey(q))}" data-choice-group="${esc(q.choiceGroup || '')}"><span>${q.choiceGroup ? esc(q.choiceGroup) + ' · ' : ''}Câu ${i + 1} · ${variantStemPreviewHTML(q.stem)}</span></label>`).join('')}</fieldset><label for="export-variant-code">Bản xuất</label><select id="export-variant-code"></select><p data-variant-status role="status"></p></details>` : ''}<details id="export-print-disclosure" class="poc-advanced"><summary>Đầu trang &amp; lời giải bản giáo viên</summary><div class="export-print-options"><label class="consent"><input type="checkbox" id="export-official-header" ${hasOfficialHeader ? 'checked' : ''}> <b>Chuẩn in Bộ GD&amp;ĐT (NĐ 30/2020)</b> — tiêu đề 2 cột, lề chuẩn A4, căn cột A/B/C/D tự động &amp; số Trang X/Y</label><label class="export-sol-label">Lời giải bản GV:<select id="export-solution-mode"><option value="both" selected>Cả 2 (Ngắn gọn + Từng bước)</option><option value="short">Chỉ giải ngắn gọn</option><option value="steps">Chỉ giải từng bước</option></select></label><label class="consent"><input id="export-show-page-numbers" type="checkbox" ${e.layout?.showPageNumbers !== false ? 'checked' : ''}> Hiện số trang</label></div></details><details id="export-extended-a4"><summary>Đáp án, ma trận &amp; gói QR</summary><label class="consent"><input type="checkbox" id="export-matrix-landscape"> Khổ A4 ngang (landscape) cho Ma trận &amp; Đặc tả</label><div class="export-formats">${btn('export-extended', 'Đáp án &amp; Barem (HTML A4)', '', 'data-kind="answer-key-rubric" data-format="html"')}${btn('export-extended', 'Đáp án &amp; Barem (Word)', '', 'data-kind="answer-key-rubric" data-format="docx"')}${btn('export-extended', 'Ma trận &amp; Đặc tả (HTML A4)', '', 'data-kind="matrix-specification" data-format="html"')}${btn('export-extended', 'Ma trận &amp; Đặc tả (Word)', '', 'data-kind="matrix-specification" data-format="docx"')}${btn('export-tnmaker', 'Gói khóa đáp án &amp; QR (.zip)', '', 'type="button"')}</div><p class="hint">Gói khóa đáp án &amp; QR xuất bảng <code>DapAn.xlsx</code> và ảnh <code>QR_DapAn.png</code> theo định dạng chuẩn chung (chưa xác minh tương thích trực tiếp phần mềm TNMaker bên thứ ba).</p></details><details id="export-omr-disclosure" class="poc-advanced"><summary>Phiếu trả lời trắc nghiệm OMR</summary><section id="export-omr-panel" class="small-card export-omr-panel"><div class="export-omr-head"><b>Phiếu trả lời trắc nghiệm OMR</b><span class="pill export-badge-student">CHUẨN A4 2025</span></div><p class="hint">Xuất phiếu tô đáp án chuẩn Bộ GD&amp;ĐT 2025 (Phần I Trắc nghiệm, Phần II Đúng–Sai, Phần III Trả lời ngắn) sẵn sàng in A4 hoặc PDF.</p><div class="export-formats">${btn('export-omr-student', 'Phiếu OMR Học sinh (A4)', 'primary', 'type="button"')}${btn('export-omr-pdf', 'Phiếu OMR Học sinh (PDF)', '', 'type="button"')}${btn('export-omr-teacher', 'Phiếu OMR Đáp án GV', '', 'type="button"')}</div></section></details><details id="export-history-disclosure" class="poc-advanced"><summary>Lịch sử xuất &amp; sao lưu</summary><section id="export-history-panel" class="small-card export-history-panel" aria-live="polite"><div class="export-history-head"><b>Các bản đã xuất</b></div><div id="export-history-list"><p class="hint">Đang tải lịch sử bản đã xuất…</p><p class="hint export-history-scope-note">${esc(EXPORT_HISTORY_SCOPE_NOTICE)}</p></div><div class="export-backup-action">${btn('backup-local', 'Tải bản sao tất cả đề', 'tiny-btn')}</div></section></details><div class="hint export-approval-note">${(() => { const count = e.questions.filter(q => !isApprovedForExam(q, e)).length; return e.questions.length && count === 0 ? `Tất cả ${e.questions.length} câu hỏi trong đề đã được giáo viên duyệt.` : `${count} câu chưa được giáo viên duyệt.`; })()}</div> `);
  const presetSelect = $('#export-exam-preset');
  presetSelect?.addEventListener('change', () => {
    const nextKey = normalizeExamPresetKey(presetSelect.value);
    const nextMeta = getExamPresetMeta(nextKey);
    const descEl = $('#export-preset-desc');
    if (descEl) descEl.textContent = nextMeta.description;
    const defaults = applyExamPresetDefaults(current().layout, nextKey);
    const officialEl = $('#export-official-header'); if (officialEl && nextKey !== 'classic') officialEl.checked = true;
    const sbEl = $('#export-show-score-box'); if (sbEl) sbEl.checked = Boolean(defaults.showScoreBox);
    const wpEl = $('#export-write-on-paper'); if (wpEl) wpEl.checked = Boolean(defaults.writeOnPaper);
    const pgEl = $('#export-part-grouping'); if (pgEl) pgEl.checked = defaults.partGrouping === 'auto';
    const sigEl = $('#export-show-signature'); if (sigEl) sigEl.checked = Boolean(defaults.showSignatureBlock);
    const previewBox = $('#export-a4-preview-box');
    if (previewBox && !previewBox.hidden && !previewBox.dataset.loading) previewBox.replaceChildren(), previewBox.hidden = true;
  });
  if (status?.moodleXml) {
    $('#dialog .is-teacher .export-extra-formats .export-formats')?.insertAdjacentHTML('beforeend',
      btn('export-moodle', 'Đề gốc Moodle XML (.xml)', '', 'type="button"'));
  }
  if (priorOptions) {
    const fields = {
      examPreset:'exam-preset', department:'header-department', school:'header-school',
      teacherTeam:'header-team', examPeriod:'exam-period', academicYear:'academic-year',
      classLabel:'class-label', variantCode:'exam-code', officialHeader:'official-header',
      solutionMode:'solution-mode', showPageNumbers:'show-page-numbers', showScoreBox:'show-score-box',
      showSignatureBlock:'show-signature', writeOnPaper:'write-on-paper', teacherCleanRubric:'teacher-clean-rubric'
    };
    for (const [key, suffix] of Object.entries(fields)) {
      const el = $('#export-' + suffix);
      if (!el || priorOptions[key] == null) continue;
      if (el.type === 'checkbox') el.checked = priorOptions[key];
      else el.value = priorOptions[key];
    }
    const group = $('#export-part-grouping');
    if (group) group.checked = priorOptions.partGrouping === 'auto';
    $('#export-header-disclosure').open = true;
  }
  const preflightTask = loadExportPreflight(snapshot).finally(() => {
    if (latestExportPreflightPromise === preflightTask) latestExportPreflightPromise = null;
  });
  latestExportPreflightPromise = preflightTask;
  void loadExportHistory(snapshot.id);
  const variants = $('#export-variants');
  if (!variants) return;
  const guide = variants.querySelector('fieldset p');
  guide.textContent = 'Chọn câu theo từng phần (trắc nghiệm, đúng–sai, trả lời ngắn…). Phần có từ hai đơn vị độc lập trở lên sẽ được trộn; phần chỉ có một đơn vị giữ nguyên thứ tự.';
  guide.insertAdjacentHTML('afterend', `<div class="buttons" style = "margin:6px 0" > ${btn('open-variant-studio', 'Mở phòng Chia mã đề đầy đủ', 'tiny-btn primary', 'type="button"')}${btn('variant-select-all', 'Chọn tất cả', 'tiny-btn', 'type="button"')}${btn('variant-clear-all', 'Bỏ chọn', 'tiny-btn ghost', 'type="button"')}</div> `);
  variants.insertAdjacentHTML('beforeend', `<label class="consent" ><input type="checkbox" id="export-shuffle-options"> Trộn phương án trắc nghiệm phù hợp và đổi đáp án theo</label>
 <p class="hint">Phương án phụ thuộc vị trí, ví dụ “Cả hai phương án trên”, được giữ theo thứ tự gốc.</p>
 <button type="button" data-action="preview-variant">Xem trước mã đã chọn</button>`);
  variants.insertAdjacentHTML('beforeend', `<div data-variant-pack hidden >
  <p>Mỗi mã có một bản học sinh sạch đáp án. Bảng đối chiếu đáp án nằm trong thư mục giáo viên.</p>
  <div class="export-formats">${['docx', 'pdf', 'html'].map(format => btn('export-pack', 'Bộ ' + ({ docx: 'Word', pdf: 'PDF', html: 'HTML' }[format]), '', `data-format="${format}"`)).join('')}${btn('export-tnmaker', 'Gói khóa đáp án &amp; QR (.zip)', '', 'type="button"')}</div>
 </div> <div data-variant-preview aria-live="polite"></div>`);
  const code = $('#export-variant-code'), previous = exportVariantSelection?.examId === e.id ? exportVariantSelection : null;
  const shuffle = $('#export-shuffle-options');
  const previousChecked = previous?.checkedIds || previous?.questionIds || [];
  for (const input of variants.querySelectorAll('input[data-kind]')) input.checked = previousChecked.includes(input.value) === true;
  shuffle.checked = previous?.shuffleOptions === true;
  variants.open = Boolean(previousChecked.length);
  function update(preferred) {
    const selectedIds = [...variants.querySelectorAll('input[data-kind]:checked')].map(input => input.value);
    const prePlan = buildVariantPlan(e, selectedIds, false);
    shuffle.disabled = !prePlan.valid || !prePlan.hasMcqSection;
    const plan = buildVariantPlan(e, selectedIds, shuffle.checked && !shuffle.disabled);
    const valid = plan.valid;
    code.replaceChildren(new Option('Đề gốc', ''));
    if (valid) for (let i = 0; i < plan.variantCount; i++)code.add(new Option('Mã đề ' + (101 + i), String(i)));
    code.value = [...code.options].some(option => option.value === preferred) ? preferred : '';
    variants.querySelector('[data-action="preview-variant"]').disabled = !code.value;
    variants.querySelector('[data-variant-pack]').hidden = !valid;
    const fixedNote = plan.fixedSections.length ? ' Phần chỉ có một đơn vị giữ nguyên thứ tự gốc.' : '';
    variants.querySelector('[data-variant-status]').textContent = valid
      ? `Chọn mã để xem trước hoặc tải(${plan.sections.length} phần trộn · tối đa ${plan.variantCount} mã).${fixedNote} `
      : 'Chọn ít nhất hai câu hoặc nhóm câu độc lập trong cùng một phần/dạng để tạo mã.';
  }

  update(previous?.code);
  variants.addEventListener('change', () => {
    update(code.value);
    variants.querySelector('[data-variant-preview]').replaceChildren();
  });
  variants.addEventListener('click', ev => {
    const trigger = ev.target?.closest?.('[data-action="variant-select-all"], [data-action="variant-clear-all"]');
    if (!trigger) return;
    ev.preventDefault();
    ev.stopPropagation();
    const checked = trigger.dataset.action === 'variant-select-all';
    for (const input of variants.querySelectorAll('input[data-kind]')) input.checked = checked;
    update(code.value);
    variants.querySelector('[data-variant-preview]').replaceChildren();
  });
}

export function exportVariantSettings(){
 const exam=current();
 const selectedIds=[...document.querySelectorAll('#export-variants input[data-kind]:checked')].map(input=>input.value);
 const shuffle=$('#export-shuffle-options');
 const shuffleOptions=Boolean(shuffle?.checked&&!shuffle.disabled);
 const plan=buildVariantPlan(exam,selectedIds,shuffleOptions);
 return {
  questionIds:plan.sections.flatMap(s=>s.questionIds),
  shuffleOptions,
  ...(plan.sections.length?{sections:plan.sections}:{}),
 };
}
export async function verifySavedExportRole(result, exam, { role = 'student', kind = 'exam' } = {}) {
  let htmlText = '';
  if (result?.url) {
    try {
      const res = await fetch(result.url, { headers: db.workspaceHeaders() });
      if (res?.ok) {
        const ct = String(res.headers?.get?.('content-type') || '');
        const bodyText = await res.text();
        if (bodyText && (ct.includes('html') || /^\s*</.test(bodyText))) {
          htmlText = bodyText;
        }
      }
    } catch { }
  } else if (typeof result?.html === 'string') {
    htmlText = result.html;
  }
  if (!htmlText.trim()) return { checked: false, ok: false, role, kind, violations: [] };
  const audit = auditExportOutputByRole(htmlText, exam, { role, kind });
  return { checked: true, html: htmlText, ...audit };
}

async function previewExportA4(node) {
  if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.');
  const box = $('#export-a4-preview-box');
  if (!box) return;
  const teacher = node?.dataset?.teacher === 'true';
  const exam = clone(current());
  const { cfg, headerConfig } = applyExportDialogToExam(exam, node?.dataset);
  const { settings, code } = resolveExportDraftSettings(exam);
  const variant = code ? { ...settings, offset: Number(code) } : null;
  box.hidden = false;
  box.dataset.loading = '1';
  box.innerHTML = '<div class="busy"><span class="spinner"></span><span role="status">Đang dựng bản xem trước A4 chuẩn…</span></div>';
  try {
    const result = await api('/api/save-export', { type: 'exam', exam, format: 'html', teacher, headerConfig, ...(variant ? { variant } : {}), ...(cfg.classLabel ? { classLabel: cfg.classLabel } : {}), allowDraft: true });
    const role = teacher ? 'teacher' : 'student';
    const roleAudit = await verifySavedExportRole(result, exam, { role, kind: 'exam' });
    if (!roleAudit.checked || !roleAudit.ok) {
      throw Error(roleAudit.violations?.join(' ') || 'Không kiểm tra được nội dung bản xem trước A4.');
    }
    if (!box.isConnected || !$('#dialog')?.open) return;
    box.innerHTML = `<div class="export-a4-preview-head" ><span>${teacher ? 'Bản Giáo viên (kèm đáp án & barem)' : 'Bản Học sinh (sạch 100% đáp án)'} · ${esc(cfg.examPreset === 'classic' ? 'Mặc định' : getExamPresetMeta(cfg.examPreset).shortLabel)}</span><a class="tiny-btn" href="${esc(result.url)}" target="_blank" rel="noopener">Mở tab riêng ↗</a></div> <iframe class="export-a4-preview-frame" sandbox="allow-same-origin" title="Xem trước bản in A4"></iframe>`;
    const frame = box.querySelector('iframe.export-a4-preview-frame');
    if (frame) frame.srcdoc = roleAudit.html;
    box.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (box.isConnected) box.innerHTML = `<p class="alert" role = "alert" > ${esc(formatTeacherError(error, 'Chưa tải được bản xem trước A4.'))}</p> `;
  } finally {
    if (box.isConnected) delete box.dataset.loading;
  }
}

async function previewVariant(node) {
  if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.');
  const exam = clone(current()), view = node.parentElement.querySelector('[data-variant-preview]');
  const code = $('#export-variant-code').value;
  if (!code) return;
  const pending = document.createElement('p');
  pending.textContent = 'Đang chuẩn bị thứ tự câu…';
  view.replaceChildren(pending);
  try {
    const result = await api('/api/preview-variant', { exam, variant: { ...exportVariantSettings(), offset: Number(code) } });
    if (!pending.isConnected || !$('#dialog').open || current().id !== exam.id || current().revision !== exam.revision) return;
    let prevPassageKey = '';
    view.innerHTML = `<section class="small-card variant-preview" ><h3>${esc(result.title)}</h3><p>Đối chiếu đề gốc theo số ghi cạnh mỗi câu.</p><ol tabindex="0" aria-label="Thứ tự câu hỏi và phương án">${result.questions.map((q, i) => { const pInfo = result.questionPassages?.[i] || q; const pKey = (pInfo?.passageTitle || pInfo?.passageText) ? `${pInfo.passageId || pInfo.groupId || ''}::${pInfo.passageTitle || ''}::${pInfo.passageText || ''}` : ''; const showPassage = Boolean(pKey && pKey !== prevPassageKey); prevPassageKey = pKey; return `<li>${showPassage ? `<div class="passage-box" style="margin-bottom:6px;background:var(--bg-subtle,#edf3fa);padding:6px 10px;border-left:3px solid var(--brand,#0f4c81);border-radius:4px;"><b>${esc(pInfo.passageTitle || '')}</b><p style="margin:2px 0 0;">${esc(pInfo.passageText || '')}</p></div>` : ''}<p>${katexFragment(String(q.stem || ''))} <small>· Câu gốc ${q.originalNumber}</small></p>${Array.isArray(q.options) && q.options.length ? `<ol type="A">${q.options.map(o => `<li>${katexFragment(String(o))}</li>`).join('')}</ol>` : ''}</li>`; }).join('')}</ol></section> `;
    view.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (pending.isConnected) {
      const alertEl = document.createElement('div');
      alertEl.className = 'alert';
      alertEl.setAttribute('role', 'alert');
      alertEl.textContent = error?.message || 'Chưa xem trước được mã đề này.';
      pending.replaceWith(alertEl);
      alertEl.scrollIntoView({ block: 'nearest' });
    }
  }
}
async function exportExtended(node) {
  if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.');
  const kind = node.dataset.kind, format = node.dataset.format;
  if (kind === 'answer-key-rubric' && (node.dataset.teacher === 'false' || node.dataset.audience === 'student')) {
    throw Error('Bản Đáp án & Barem chỉ dành cho vai trò Giáo viên.');
  }
  const orientation = $('#export-matrix-landscape')?.checked ? 'landscape' : 'portrait';
  const examSnapshot = clone(current());
  const role = kind === 'answer-key-rubric' ? 'teacher' : 'student';
  let response;
  try {
    response = await fetch('/api/exports/' + encodeURIComponent(kind), {
      method: 'POST',
      headers: { ...db.workspaceHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(kind === 'answer-key-rubric' ? { exam: examSnapshot, audience: 'teacher', teacher: true, format } : { exam: examSnapshot, format, orientation }),
    });
  } catch {
    throw Error('Không thể kết nối máy chủ để xuất bản tổng hợp. Thầy cô vui lòng thử lại.');
  }
  if (!response.ok) {
    let message = 'Chưa xuất được bản tổng hợp.';
    try { const err = await response.json(); message = extractApiErrorMessage(err, message); } catch { }
    throw Error(message);
  }
  let blob;
  if (format === 'html') {
    const htmlText = await response.text();
    const audit = auditExportOutputByRole(htmlText, examSnapshot, { role, kind });
    if (!audit.ok) {
      throw Error(audit.violations.join(' ') || 'Đầu ra HTML chưa đạt kiểm tra theo vai trò nhận đề.');
    }
    blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
  } else {
    blob = await response.blob();
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${kind === 'answer-key-rubric' ? 'Dap_an_barem' : 'Ma_tran_dac_ta'}.${format}`;
  document.body.append(link); link.click(); link.remove();
  c.toast?.(`Đã tải ${kind === 'answer-key-rubric' ? 'Đáp án & Barem' : 'Ma trận & Đặc tả'} (${format.toUpperCase()}).`);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

let exportRequestBusy = false;
async function exportFile(node, batch = false) {
  if (exportRequestBusy) { c.toast('Một lượt xuất đang chạy. Chờ hoàn tất hoặc hủy lượt đó.'); return; }
  if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.');
  if (node?.dataset?.exportBusy === '1') return;
  exportRequestBusy = true;
  if (node?.dataset) node.dataset.exportBusy = '1';
  try {
    const exam = clone(current()), format = node.dataset.format;
    const isBatch = Boolean(batch || node.dataset.batch === 'true');
    const confirmed = node.dataset.confirmed === 'true';
    const teacher = node.dataset.teacher === 'true';
    const fallbackCfg = confirmed && latestDraftExportOverrides ? { ...node.dataset, ...Object.fromEntries(Object.entries(latestDraftExportOverrides).map(([k, v]) => [k === 'variantCode' ? 'examCode' : k, String(v)])) } : node.dataset;
    const { cfg, headerConfig } = applyExportDialogToExam(exam, fallbackCfg);
    if (confirmed) latestDraftExportOverrides = null;
    lastDialogOptions=cfg;
    lastDialogExam=exam.id;
    const classLabel = cfg.classLabel;
    if (classLabel) lastExportClassLabel = classLabel;
    const officialHeader = cfg.officialHeader;
    const solutionMode = cfg.solutionMode;
    const { settings, code } = resolveExportDraftSettings(exam);
    const { questionIds } = settings;
    let cachedPreflight = latestExportPreflight && latestExportPreflight.examId === exam.id && latestExportPreflight.revision === exam.revision ? latestExportPreflight.report : null;
    if (!confirmed && !cachedPreflight && latestExportPreflightPromise) {
      await Promise.race([latestExportPreflightPromise.catch(() => { }), new Promise(resolve => setTimeout(resolve, 2000))]);
      if (!node.isConnected || !$('#dialog')?.open || current().id !== exam.id || current().revision !== exam.revision) return;
      cachedPreflight = latestExportPreflight && latestExportPreflight.examId === exam.id && latestExportPreflight.revision === exam.revision ? latestExportPreflight.report : null;
    }
    const preflightPanel = $('#export-preflight-panel');
    const preflightFailed = cachedPreflight ? cachedPreflight.ready === false : (preflightPanel?.dataset.preflightLoaded === 'true' && preflightPanel?.dataset.preflightReady === 'false');
    const blockingIssues = Array.isArray(cachedPreflight?.blockingIssues) ? cachedPreflight.blockingIssues : [];
    const unapprovedCount = exam.questions.filter(q => !isApprovedForExam(q,exam)).length;
    if (shouldRequireDraftConfirmation({ batch: isBatch, teacher, confirmed, classLabel, workflowStatus: normalizeWorkflowStatus(exam.workflowStatus), unapprovedCount, preflightFailed })) {
      showDraftExportConfirmationModal({ format, isBatch, teacher, classLabel, unapprovedCount, preflightFailed, blockingIssues, officialHeader, solutionMode, cfg });
      return;
    }
    const variant = code ? { ...settings, offset: Number(code) } : null;
    c.modal('Đang xuất tệp', `<div class="busy" ><span class="spinner"></span><span role="status">Đang gửi yêu cầu xuất ${format.toUpperCase()}…</span><button type="button" data-cancel-export>Hủy xuất</button></div> `);
    const pendingExport = document.querySelector('#dialog .busy');
    try {
      const allowDraft = confirmed ? { allowDraft: true } : {};
      const role = teacher ? 'teacher' : 'student';
      const result = await runExportRequest(isBatch
        ? { type: 'variant-pack', exam, format, headerConfig, ...settings, ...(classLabel ? { classLabel } : {}), ...allowDraft }
        : { type: 'exam', exam, format, teacher, headerConfig, ...(variant ? { variant } : {}), ...(classLabel ? { classLabel } : {}), ...allowDraft }, { send: (payload, headers) => api('/api/save-export', payload, undefined, headers), headers: db.workspaceHeaders(), host: pendingExport });
      let roleAudit = null;
      if (!isBatch && format === 'html') {
        roleAudit = await verifySavedExportRole(result, exam, { role, kind: 'exam' });
        if (!roleAudit.checked) {
          throw Error('Chưa thể kiểm tra nội dung tệp HTML theo vai trò người nhận. Vui lòng thử xuất lại.');
        }
        if (!roleAudit.ok) {
          throw Error('Phát hiện nội dung lệch vai trò người nhận: ' + roleAudit.violations.join(' '));
        }
      }
      if (!pendingExport.isConnected || !$('#dialog').open) { c.toast('Đã tạo tệp ' + result.filename); return; }
      if (isBatch) {
        const plan = buildVariantPlan(exam, questionIds, settings.shuffleOptions);
        const unitCount = plan.variantCount || Math.min(6, countIndependentVariantUnits((exam.questions || []).filter(q => questionIds.includes(q.id))) || questionIds.length);
        c.modal('Bộ mã đề đã sẵn sàng', `<p > ${unitCount} mã đề · ${format.toUpperCase()} · ${formatFriendlyFileSize(result.bytes)}</p><p class="hint">Đã tách thư mục <code>HOC_SINH/</code> (0 đáp án, 0 lời giải) và <code>GIAO_VIEN/</code> (có đáp án đối chiếu).</p><a class="saved-export-link" href="${esc(result.url)}" download>Tải bộ mã đề (.zip)</a>${foot(btn('export', 'Quay lại phần xuất'))} `);
        return;
      }
      const extraNote = exportConfirmationNote(format);
      const formatReadyLabel = format === 'docx' ? 'Tệp Word (.docx) sẵn sàng in' : format === 'pdf' ? 'Tệp PDF sẵn sàng in' : format === 'html' ? 'Tệp HTML sẵn sàng in' : `Tệp ${format.toUpperCase()} sẵn sàng in `;
      const roleAuditNote = roleAudit?.checked
        ? `<p class="hint" data-role-audit="passed" data-role="${role}" > ${teacher ? 'Đã kiểm tra đầu ra Bản giáo viên: có đủ đáp án và hướng dẫn chấm.' : 'Đã kiểm tra đầu ra Bản học sinh: 0 đáp án, 0 lời giải và 0 barem.'}</p> `
        : '';
      c.modal('Tệp đã lưu tại máy', `<div class="alert success" > ${esc(result.filename)} <br>${formatFriendlyFileSize(result.bytes)} · ${esc(formatReadyLabel)}</div>${roleAuditNote} <a class="saved-export-link" href="${esc(result.url)}" target="_blank" rel="noopener" ${format === 'docx' ? 'download' : ''}>Mở / tải tệp vừa xuất</a>${note('Bản xuất: ' + esc(exam.title) + (variant ? ' · Mã đề ' + (101 + variant.offset) : '') + ' · bản ' + exam.revision)}${extraNote ? note(extraNote) : ''}${foot(btn('export', 'Xuất bản khác'))} `);
    } catch (error) {
      if (error?.code === 'export_cancelled') {
        if (pendingExport?.isConnected && $('#dialog')?.open) c.modal('Đã hủy xuất tệp', `<p>Nội dung đề được giữ nguyên.</p>${foot(btn('export', 'Quay lại phần xuất'))}`);
        else c.toast('Đã hủy xuất tệp.');
        return;
      }
      if (error?.status === 409 && (error?.data?.requiresDraftConfirmation === true || Array.isArray(error?.data?.blockingIssues) || Array.isArray(error?.data?.preflight?.blockingIssues))) {
        const serverReport = error.data.preflight || null;
        if (serverReport) latestExportPreflight = { examId: exam.id, revision: exam.revision, report: serverReport };
        const serverIssues = Array.isArray(error.data.blockingIssues) ? error.data.blockingIssues : (Array.isArray(serverReport?.blockingIssues) ? serverReport.blockingIssues : blockingIssues);
        if ($('#dialog').open) {
          showDraftExportConfirmationModal({ format, isBatch, teacher, classLabel, unapprovedCount, preflightFailed: true, blockingIssues: serverIssues, extraMessage: error.message, officialHeader, solutionMode, cfg });
          return;
        }
      }
      const cleanErr = formatTeacherError(error, 'Chưa xuất được tệp.');
      if (!pendingExport.isConnected || !$('#dialog').open) { c.toast(cleanErr); return; }
      c.modal('Chưa xuất được tệp', `<p class="alert" role = "alert" > ${esc(cleanErr)}</p> ${note('Nội dung đề được giữ nguyên. Sửa nội dung được báo lỗi hoặc chọn định dạng khác rồi thử lại.')}${foot(btn('export', 'Quay lại phần xuất', 'primary'))} `);
    }
  } finally {
    exportRequestBusy = false;
    if (node?.isConnected && node?.dataset) delete node.dataset.exportBusy;
  }
}
function resolveExportDraftSettings(exam) {
  const hasDomVariants = Boolean($('#export-variants'));
  const codeEl = $('#export-variant-code');
  if (hasDomVariants || codeEl) {
    const checkedIds = [...document.querySelectorAll('#export-variants input[data-kind]:checked')].map(input => input.value);
    const settings = exportVariantSettings();
    const code = codeEl?.value;
    exportVariantSelection = { examId: exam.id, ...settings, checkedIds, code };
    return { settings, code };
  }
  if (exportVariantSelection?.examId === exam.id) {
    return {
      settings: {
        questionIds: Array.isArray(exportVariantSelection.questionIds) ? [...exportVariantSelection.questionIds] : [],
        shuffleOptions: Boolean(exportVariantSelection.shuffleOptions),
        ...(Array.isArray(exportVariantSelection.sections) && exportVariantSelection.sections.length ? { sections: clone(exportVariantSelection.sections) } : {}),
      },
      code: exportVariantSelection.code,
    };
  }
  return { settings: exportVariantSettings(), code: undefined };
}
export function getSelectedExportVariant(examSnapshot = c?.exam?.()) {
  if (!examSnapshot) return null;
  const { settings, code } = resolveExportDraftSettings(examSnapshot);
  if (code === undefined || code === null || code === '') return null;
  const offset = Number(code);
  if (!Number.isInteger(offset) || offset < 0) return null;
  const hasSections = Array.isArray(settings.sections) && settings.sections.length > 0;
  const selectedSet = new Set(Array.isArray(settings.questionIds) ? settings.questionIds : []);
  const selectedQs = (examSnapshot.questions || []).filter(q => selectedSet.has(q.id));
  if (!hasSections && countIndependentVariantUnits(selectedQs) < 2) return null;
  return { ...settings, offset };
}
let latestDraftExportOverrides=null;
let lastDialogOptions=null, lastDialogExam=null;
function showDraftExportConfirmationModal({format,isBatch,teacher,classLabel,unapprovedCount,preflightFailed,blockingIssues=[],extraMessage='',officialHeader=true,solutionMode='both',cfg=null}){
 latestDraftExportOverrides=cfg||null;
 const title=isBatch?'Xác nhận xuất Bộ mã đề':teacher?'Xác nhận xuất Bản giáo viên':'Xác nhận xuất Bản học sinh';
 const heading=isBatch?'Cần lưu ý trước khi xuất Bộ mã đề':teacher?'Cần lưu ý trước khi xuất Bản giáo viên':'Cần lưu ý trước khi phát đề cho học sinh';
 const examSnapshot=current();
 const reportBlocking=Array.isArray(latestExportPreflight?.report?.blockingIssues)?latestExportPreflight.report.blockingIssues:[];
 const items=Array.isArray(blockingIssues)?blockingIssues.map(item=>{
  if(item&&typeof item==='object')return item;
  const msg=String(item||'').trim();
  if(!msg)return null;
  return reportBlocking.find(x=>x?.message===msg)||msg;
 }).filter(Boolean):[];
 const issuesHTML=items.length?`<ul class="preflight-list">${items.slice(0,10).map(item=>renderPreflightIssueItemHTML(item,examSnapshot)).join('')}</ul>`:'';
 c.modal(title,`<div class="alert" role="alert"><b>${heading}</b><p>${unapprovedCount?`Còn ${unapprovedCount} câu chưa được giáo viên duyệt. `:''}${preflightFailed?'Kiểm tra bản in vẫn còn lỗi chặn cần rà soát. ':''}${classLabel?`Đợt/lớp: <b>${esc(classLabel)}</b>.`:''}</p>${extraMessage?`<p>${esc(extraMessage)}</p>`:''}${issuesHTML}</div>${foot(btn('review-first-unapproved','Quay lại duyệt câu')+btn('export-file','Vẫn tải bản nháp','primary',`data-teacher="${teacher}" data-batch="${isBatch}" data-format="${esc(format)}" data-confirmed="true" data-class-label="${esc(classLabel)}" data-official-header="${officialHeader}" data-solution-mode="${esc(solutionMode)}" data-show-page-numbers="${cfg?.showPageNumbers !== false}" data-department="${esc(cfg?.department||'')}" data-school="${esc(cfg?.school||'')}" data-teacher-team="${esc(cfg?.teacherTeam||'')}" data-exam-period="${esc(cfg?.examPeriod||'')}" data-academic-year="${esc(cfg?.academicYear||'')}" data-exam-code="${esc(cfg?.variantCode||'')}"`)+btn('export','Quay lại phần xuất'))}`);
}
function downloadExportBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  c.toast('Đã tải tệp ' + filename);
}
async function exportMoodle(node) {
  if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.');
  if (node.disabled) return;
  node.disabled = true;
  try {
    const classLabel = $('#export-class-label')?.value.trim() || '';
    const result = await api('/api/export/moodle', {
      exam: clone(current()), teacher: true, audience: 'teacher', format: 'json', classLabel,
    });
    if (!result.xml || !result.filename) throw Error('Máy chủ chưa trả về tệp Moodle XML.');
    downloadExportBlob(new Blob([result.xml], { type: 'application/xml;charset=utf-8' }), result.filename);
  } finally {
    node.disabled = false;
  }
}
async function exportLatex(node) {
  if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.');
  if (node?.dataset?.exportBusy === '1') return;
  if (node?.dataset) node.dataset.exportBusy = '1';
  try {
    const exam = clone(current());
    const teacher = node?.dataset?.teacher === 'true';
    const officialHeaderEl = $('#export-official-header');
    const officialHeader = officialHeaderEl ? officialHeaderEl.checked : (node?.dataset?.officialHeader !== 'false');
    const department = ($('#export-header-department')?.value ?? exam.department ?? '').trim();
    const school = ($('#export-header-school')?.value ?? exam.school ?? '').trim();
    const solutionMode = $('#export-solution-mode')?.value || exam.layout?.solutionMode || 'both';
    const headerConfig = { officialHeader, department, school };
    exam.department = department;
    exam.school = school;
    exam.layout = { ...(exam.layout || {}), officialHeader, solutionMode };
    const response = await fetch('/api/export/latex', {
      method: 'POST',
      headers: { ...db.workspaceHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ exam, teacher, officialHeader, headerConfig }),
    });
    if (!response.ok) {
      let err = {};
      try { err = await response.json(); } catch { }
      throw Error(extractApiErrorMessage(err, 'Chưa xuất được mã nguồn LaTeX (.tex).'));
    }
    const ct = String(response.headers?.get?.('content-type') || '');
    const disp = String(response.headers?.get?.('content-disposition') || '');
    const dispMatch = disp.match(/filename="?([^";]+)"?/i);
    let filename = dispMatch?.[1] || (`de - thi - ${teacher ? 'giao-vien' : 'hoc-sinh'}.tex`);
    let blob;
    if (ct.includes('application/json')) {
      const payload = await response.json();
      if (payload?.filename) filename = String(payload.filename);
      blob = new Blob([String(payload?.latex || '')], { type: 'text/x-tex;charset=utf-8' });
    } else {
      const text = await response.text();
      blob = new Blob([text], { type: 'text/x-tex;charset=utf-8' });
    }
    downloadExportBlob(blob, filename);
  } finally {
    if (node?.isConnected && node?.dataset) delete node.dataset.exportBusy;
  }
}

function showSearch() { c.modal('Tìm các bản trên web', `<form id = "web-form" > ${field('Đoạn trích hoặc cụm từ cần tìm', `<textarea name="query" rows="4" required maxlength="2000">${esc(current().quote.text.slice(0, 600))}</textarea>`)}${note('Tìm kiếm trực tiếp qua dịch vụ đã chọn. Kết quả tìm kiếm chỉ là gợi ý nguồn; cần mở bản nguồn và chọn đoạn trước khi đưa vào đề.')} <p class="hint">Dịch vụ hiện tại: ${esc(config?.search?.provider || 'chưa bật')}</p>${consent('web-consent')}${foot(btn('connections', 'Cấu hình tìm kiếm', '', 'type="button"') + '<button type="submit" class="primary">Tìm nguồn</button>')}</form> `); }
async function searchSubmit(f) { const query = new FormData(f).get('query'), consentValue = $('#web-consent').checked; c.modal('Đang tìm nguồn', '<div class="busy"><span class="spinner"></span>Đang truy vấn dịch vụ tìm kiếm…</div>'); const result = await api('/api/search', { query, consent: consentValue }); prepared = { type: 'search', result }; c.modal('Nguồn tìm được trên web', `${note('Kết quả trực tiếp từ ' + esc(result.provider) + ' · ' + new Date(result.at).toLocaleString('vi-VN') + '. Chưa xác minh nội dung hoặc chọn bản dùng.')} <div class="search-results">${result.results.length ? result.results.map((r, i) => `<article class="small-card"><b><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a></b><small>${esc(new URL(r.url).hostname)}</small><p>${esc(r.snippet)}</p>${btn('read-web-result', 'Đọc nội dung & chọn đoạn', '', `data-index="${i}"`)}</article>`).join('') : note('Không tìm thấy bản phù hợp trong lượt tìm này. Có thể đổi cụm từ hoặc nhập nguồn đã có.')}</div>${foot(btn('web-search', 'Tìm lại') + btn('add-variant', 'Nhập bản khác'))} `); }
async function readResult(index) { const item = prepared.result.results[index]; c.modal('Đang mở bản nguồn', '<div class="busy"><span class="spinner"></span>Đang lấy văn bản có thể truy cập…</div>'); const result = await api('/api/read-web', { url: item.url, consent: true }); prepared = { type: 'web-source', result }; c.modal('Chọn đoạn từ bản nguồn', `<form id = "web-source-form" ><h3>${esc(result.title)}</h3><a href="${esc(result.url)}" target="_blank" rel="noopener">Mở trang gốc</a>${note('Nội dung truy cập trực tiếp; có thể chứa phần điều hướng hoặc thiếu nội dung tải bằng JavaScript. Chỉ giữ đoạn thầy cô muốn đối chiếu, không coi trang web là bản chuẩn.')}<label>Văn bản lấy được — sửa ô này để giữ đúng đoạn cần đối chiếu</label><textarea name="text" rows="14" required maxlength="6000">${esc(result.text.slice(0, 6000))}</textarea>${foot('<button type="submit" class="primary">Thêm bản để đối chiếu</button>')}</form> `); }
async function autoCheckQuestions(ids, examId, consentValue) { if (!config?.[config?.routes?.check]?.model) { c.toast('Đã rà soát tại máy. Chưa chọn mô hình để tự giải lại bằng AI.'); return; } let done = 0, failed = 0; for (const id of ids) { const e = c.getState().exams.find(e => e.id === examId), q = e?.questions.find(q => q.id === id); if (!q) continue; const version = q.v; try { const result = await api('/api/ai/check', { question: { type: q.type, stem: q.stem, options: q.options }, sources: sourcesFor(e, q.source?.docId).map(s => ({ ...s, text: s.text.slice(0, 14000) })), consent: consentValue }); if (q.v !== version) continue; const { checkRecord, independentCheck } = evaluateLegacyCheckOutcome(q, result, 'AI tự giải lại không nhận đáp án cũ'); checkRecord.version = version; commit(e, 'Tự giải lại câu ' + (e.questions.indexOf(q) + 1), () => { q.check = checkRecord; q.independentCheck = independentCheck; }); await c.persist(); if (current().id === examId) c.refreshInline(); done++; } catch (error) { failed++; e.chat.push({ role: 'assistant', text: 'Chưa giải lại được câu ' + (e.questions.indexOf(q) + 1) + ': ' + error.message }); await c.persist(); } } c.toast('Đã giải lại ' + done + ' câu bằng AI' + (failed ? '; ' + failed + ' câu chưa xử lý được.' : '.')); }

export async function handleMVPAction(action, node) {
  if (action === 'menu') { menu(node.dataset.menu); return true; } if (hasPendingEditorChanges()) flushEditor(); if (await handleReferenceAction(action, node)) return true; closeFloating(); switch (action) {
    case 'workflow-sources': await c.act('assistant-sources'); return true;
    case 'workflow-matrix': await c.act('matrix'); return true;
    case 'workflow-export': await c.act('open-variant-studio'); return true;
    case 'workflow-toggle-view': await c.act(c.isTeacher() ? 'view-student' : 'view-teacher'); return true;
    case 'workflow-edit': {
      const e = current();
      if (!e.questions.length) { await c.act('add-question'); return true; }
      const id = c.getSelected() || e.questions[0].id;
      c.setSelected(id);
      const el = document.getElementById('q-' + id);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.querySelector('.stem-editor .tiptap, textarea.stem')?.focus();
      return true;
    }
    case 'toggle-chat': case 'toggle-ai': {
      const workspace = $('.workspace');
      const open = Boolean(workspace?.classList.contains('focus-mode'))||!$('aside.assistant')?.classList.contains('open');
      c.setAssistantOpen?.(open);
      workspace?.classList.toggle('chat-hidden', !open);
      workspace?.classList.remove('mobile-ai-view', 'focus-mode');
      $('aside.assistant')?.classList.toggle('open', open);
      if (typeof globalThis.window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('mach:mobile-chat-state', { detail: { open } }));
      return true;
    }
    case 'format': format(node.dataset.command); return true;
    case 'align-left': case 'align-center': case 'align-right': case 'align-justify': format(action.slice(6)); return true;
    case 'bullet-list': format('bulletList'); return true;
    case 'number-list': format('orderedList'); return true;
    case 'connections': await refreshStatus(); if (status?.teamMode && status?.admin !== true) return true; showConfig(); return true;
    case 'refresh-providers-health': await loadProvidersHealth(); c.toast('Đã làm mới trạng thái các kênh AI.'); return true;
    case 'test-single-provider': {
      const provider = node.dataset.provider || '';
      if (channelTestStates.get(provider)?.running) return true;
      setChannelTest(provider, { text: 'Đang lưu cấu hình và thử kết nối…', running: true, ok: false });
      try {
        if ($('#connections-form')) { try { await saveConfig(); } catch (error) { throw Error('Chưa lưu được cấu hình nên chưa thử kết nối. ' + (error.message || 'Kiểm tra các ô cấu hình.')); } }
        const result = await api('/api/providers/' + encodeURIComponent(provider) + '/test', provider === 'deepseek' ? { testChat: true } : {});
        const formatted = formatProviderTestResultHTML(provider, result);
        setChannelTest(provider, { text: formatted.text, running: false, ok: formatted.ok });
        if (provider === 'ollama' && formatted.models.length) updateOllamaModelsUI(formatted.models);
        void loadProvidersHealth();
      } catch (error) {
        setChannelTest(provider, { text: '⚠ ' + (/Failed to fetch|NetworkError|Load failed/i.test(error.message || '') ? 'Mất kết nối với backend. Kiểm tra máy chủ còn chạy rồi thử lại.' : error.message || 'Chưa kết nối được.'), running: false, ok: false });
      }
      return true;
    }
    case 'pick-ollama-model': {
      const form = $('#connections-form');
      const model = node.dataset.model || '';
      const modelInput = form?.elements?.namedItem?.('ollama-model');
      if (modelInput && model) {
        modelInput.value = model;
        c.toast('Đã chọn mô hình ' + model);
      }
      return true;
    }
    case 'test-provider': { const provider = node.dataset.provider, output = $('#' + provider + '-result'); if (node.disabled) return true; node.disabled = true; if (output) output.textContent = 'Đang lưu cấu hình và kiểm tra…'; try { await saveConfig(); const result = await api('/api/test-provider', { provider }); if (output) output.textContent = result.connected ? (provider === 'greennode' ? 'AI GreenNode đã sẵn sàng: ' + result.models.join(', ') : 'Đã kết nối danh sách mô hình. Chọn ID trong ô tên mô hình rồi lưu. ' + result.models.length + ' mô hình được trả về.') : 'Chưa kết nối: ' + (result.error || 'Dịch vụ chưa phản hồi hợp lệ.'); const list = $('#' + provider + '-models'); if (list) list.innerHTML = (result.models || []).map(id => '<option value=\"' + esc(id) + '\"></option>').join(''); } catch (error) { if (output) output.textContent = '⚠ ' + (error.message || 'Chưa kết nối được. Kiểm tra cấu hình rồi thử lại.'); } finally { node.disabled = false; } return true; }
    case 'generate': if (status?.localPoC) await c.act('matrix'); else showGenerate(); return true;
    case 'matrix-from-source': { const d = current().docs.find(d => d.id === node.dataset.doc); prepared = { type: 'matrix-source', docId: d.id, page: activeSourcePage }; c.modal('Đọc ma trận từ tài liệu', `<form id = "matrix-source-form" > ${field('Văn bản chứa ma trận', `<textarea name="text" rows="12" required>${esc(pagesOf(d).find(p => p.number === activeSourcePage)?.text || d.text || '')}</textarea>`)}${note('Cơ cấu AI đề xuất cần được xem và xác nhận; không tự coi mọi ô là đúng.')}${consent('matrix-source-consent')}${foot('<button type="submit" class="primary">Đọc & xem cơ cấu</button>')}</form> `); return true; }
    case 'apply-read-matrix': { const p = prepared; if (p.type !== 'read-matrix' || current().id !== p.examId || current().revision !== p.revision) throw Error('Đề đã đổi. Đọc lại ma trận.'); c.change('Nhập cơ cấu đọc từ tài liệu — chưa xác nhận', e => { e.matrix = p.result.matrix; e.matrixConfirmed = false; }); c.showMatrix(); return true; }
    case 'apply-generated': { const p = prepared; if (p?.type !== 'generated' || p.examId !== current().id || p.revision !== current().revision) throw Error('Đề đã thay đổi; cần tạo hoặc xem lại đề xuất.'); let generatedIds = [], rebalanced = false; c.change('Đưa câu AI vào đề', e => { const beforeTotalP100 = examPointsTotalP100(e); const qs = p.questions.map(q => { const nextSource = q.source?.docId ? { ...q.source, version: q.source.version || (e.docs.find(d => d.id === q.source.docId)?.version || 1) } : q.source; return { ...q, id: uid(), v: 1, ...generatedSourceFields({...q,source:nextSource},e), check: null, generated: { provider: p.provider, model: p.model, at: Date.now() } }; }); if (p.mode === 'replace') e.questions = qs; else { e.questions.push(...qs); rebalanced = rebalanceExamPointsToTen(e, { beforeTotalP100, addedIds: qs.map(q => q.id) }); } generatedIds = qs.map(q => q.id); qs.forEach(q => check(e, q)); }); $('#dialog').close(); if (rebalanced) c.toast('Đã đưa câu hỏi vào đề và cân lại điểm về tổng 10 điểm.'); if (p.autoCheck) void autoCheckQuestions(generatedIds, current().id, p.consent).catch(error => c.toast(error.message)); return true; }
    case 'request-patch': await requestPatch(); return true;
    case 'apply-ai-patch': { const p = prepared, q = c.qget(p?.scope?.id); if (p?.type !== 'ai-patch' || p.examId !== current().id || q?.v !== p.scope.version) throw Error('Đề xuất đã cũ. Chọn lại câu để sửa.'); c.change('Sửa vùng chọn và phần phụ thuộc qua AI', () => { q.stem = p.stem; q.runs = null; q.options = p.result.options; q.answer = p.result.answer; q.explanation = p.result.explanation; if (q.type === 'essay') q.rubric = []; if (q.rule && !q.rule.startsWith('math-')) { q.dataLinked = true; q.rule = null; } touch(q); check(current(), q); }); $('#dialog').close(); void autoCheckQuestions([q.id], current().id, p.consent).catch(error => c.toast(error.message)); return true; }
    case 'ai-check': if (status?.localPoC) await openQuestionCheck(c, db.workspaceHeaders()); else showAICheck(); return true;
    case 'request-ai-check': await requestCheck(); return true;
    case 'apply-ai-answer': { const p = prepared, q = c.qget(p?.id); if (p?.type !== 'ai-check-result' || current().id !== p.examId || q?.v !== p.version) throw Error('Lời giải thuộc phiên bản cũ.'); c.change('Dùng lời giải AI sau khi đối chiếu', () => { applyCheckedAnswerToQuestion(q, p.result); if (q.type === 'essay') q.rubric = []; if (q.independentCheck && typeof q.independentCheck === 'object') { q.independentCheck = { ...q.independentCheck, verdict: 'matched', matched: true, uncertain: false, reason: null }; } touch(q); check(current(), q); }); $('#dialog').close(); return true; }
    case 'formula': case 'formula-edit': showFormula(node.dataset.id, node.dataset.formula); return true;
    case 'formula-preset': $('#formula-input').value = node.dataset.latex; previewFormula(); return true;
    case 'formula-delete': { const q = c.qget(prepared.id); c.change('Xóa công thức', () => { q.formulas = q.formulas.filter(f => f.id !== prepared.formulaId); touch(q); check(current(), q); }); $('#dialog').close(); return true; }
    case 'page-break': { const e = current(), q = c.qget(c.getSelected()); if (!q) throw Object.assign(Error('Chọn câu cần ngắt trang.'), { isValidation: true }); const idx = e.questions.indexOf(q); if (idx === 0 && !q.pageBreak) throw Object.assign(Error('Câu 1 đã ở trang đầu tiên. Chọn từ Câu 2 trở đi để chèn ngắt trang trước câu.'), { isValidation: true }); c.change('Đổi ngắt trang trước câu ' + (idx + 1), () => q.pageBreak = !q.pageBreak); c.toast(q.pageBreak ? `Đã chèn ngắt trang trước Câu ${idx + 1} · Ctrl + Z để hoàn tác.` : `Đã bỏ ngắt trang trước Câu ${idx + 1}.`); return true; }
    case 'layout': { const l = current().layout || {}; const curLH = Number(l.lineHeight) || 1.5; c.modal('Định dạng trang', `<form id = "layout-form" > ${field('Phông chữ', `<select name="font"><option ${l.font !== 'Arial' ? 'selected' : ''}>Times New Roman</option><option ${l.font === 'Arial' ? 'selected' : ''}>Arial</option></select>`)}${field('Cỡ chữ (pt)', `<input name="fontSize" required type="number" min="10" max="22" value="${l.fontSize || 15}">`)}${field('Giãn dòng', `<select name="lineHeight">${[1.15, 1.35, 1.5, 1.75, 2].map(v => `<option value="${v}" ${Math.abs(curLH - v) < 0.05 ? 'selected' : ''}>${v}</option>`).join('')}</select>`)}${field('Đầu trang (Header)', `<input name="headerText" maxlength="140" placeholder="Ví dụ: Đề kiểm tra giữa kỳ" value="${esc(l.headerText || '')}">`)}${field('Chân trang (Footer)', `<input name="footerText" maxlength="140" placeholder="Ví dụ: Tổ Toán - Tin" value="${esc(l.footerText || '')}">`)}${field('Hình mờ (Watermark chữ)', `<input name="watermarkText" maxlength="60" placeholder="Ví dụ: BẢN NHÁP" value="${esc(l.watermarkText || '')}">`)}${field('Hình mờ ảnh (PNG/JPG/WebP)', `<input name="watermarkImageFile" type="file" accept=".png,.jpg,.jpeg,.webp">${l.watermarkImage ? `<label class="consent"><input type="checkbox" name="clearWatermarkImage"> Xóa hình mờ ảnh hiện tại</label>` : ''}`)}<label class="consent"><input name="mcqColumns" type="checkbox" ${Number(l.mcqColumns) === 2 ? 'checked' : ''}> Chia 2 cột câu trắc nghiệm (tiết kiệm giấy A4)</label><label class="consent"><input name="showPageNumbers" type="checkbox" ${l.showPageNumbers !== false ? 'checked' : ''}> Hiện số trang (Trang X / Y) khi xuất Word</label><label class="consent"><input name="showAdminHeaderOnWeb" type="checkbox" ${l.showAdminHeaderOnWeb ? 'checked' : ''}> Hiện khối tiêu đề hành chính (Sở/Phòng/Trường) trên tờ đề web</label>${note('Bản in khổ A4, lề 18 mm. Cỡ chữ mặc định 15pt. Áp dụng cho trang soạn và bản xuất.')}${foot('<button class="primary" type="submit">Áp dụng</button>')}</form> `); return true; }
    case 'image-from-device': case 'insert-image': case 'quick-image': {
      const explicitId = node.dataset.id || null;
      const q = c.qget(explicitId || c.getSelected());
      if (!q) throw Error('Chọn câu cần chèn hình.');
      if (explicitId && c.getSelected() !== q.id) c.setSelected(q.id);
      const activeKey = !explicitId ? currentEditorKey() : null;
      const targetKey = (activeKey && (activeKey === q.id || activeKey.startsWith(q.id + ':'))) ? activeKey : q.id;
      const savedCursor = captureEditorCursor(targetKey);
      c.chooseFile('.png,.jpg,.jpeg,.webp', async file => {
        const data = await readImageFileAsDataUrl(file);
        insertRichImage(q.id, { src: data, alt: '', align: 'center', width: null }, targetKey, savedCursor);
        c.toast('Đã chèn hình ảnh — có thể kéo-thả, chỉnh cỡ hoặc căn lề trực tiếp.');
      });
      return true;
    }
    case 'edit-table': case 'insert-table': case 'quick-table': {
      const q = c.qget(node.dataset.id || c.getSelected());
      if (!q) throw Error('Chọn câu để chèn bảng.');
      if (node.dataset.id && c.getSelected() !== q.id) c.setSelected(q.id);
      let tableIndex = -1;
      if (node.dataset.table && Array.isArray(q.tables)) {
        tableIndex = q.tables.findIndex(t => t.id === node.dataset.table);
      } else if (action === 'quick-table' && Array.isArray(q.tables) && q.tables.length) {
        tableIndex = 0;
      }
      const table = tableIndex >= 0 ? q.tables[tableIndex] : null;
      const cellTokens = new Map();
      const initialRows = table ? table.rows : [['Đại lượng', 'Giá trị'], ['a', '3'], ['b', '4']];
      prepared = { type: 'table', id: q.id, tableId: table?.id, tableIndex, cellTokens };
      c.modal(table ? 'Sửa bảng của câu' : 'Chèn bảng vào câu', `<form id = "table-form" data-table-mode="grid" data-active-cell="0:0" > ${buildVisualTableEditorHTML(initialRows, cellTokens)}${note('Sửa trực tiếp từng ô hoặc bấm “Ảnh” trong ô để chèn ảnh (.png/.jpg/.webp ≤ 3 MB). Giữ nguyên thẻ <code>[Ảnh …]</code> để bảo toàn ảnh trong ô bảng.')}${foot((table ? btn('delete-table', 'Xóa bảng', 'danger', 'type="button"') : '') + '<button type="submit" class="primary">Lưu bảng</button>')}</form> `);
      return true;
    }
    case 'table-cell-image': {
      const form = $('#table-form');
      if (!form || prepared?.type !== 'table') return true;
      const cellKey = node.dataset.cell || form.dataset.activeCell || '0:0';
      const td = form.querySelector(`td[data-tcell-wrap= "${CSS.escape(cellKey)}"]`) || form.querySelector('td[data-tcell-wrap]');
      const inp = td?.querySelector('input[data-tcell]');
      if (!td || !inp) return true;
      const resolvedKey = inp.dataset.tcell;
      const [riStr, ciStr] = resolvedKey.split(':');
      const ri = Number(riStr), ci = Number(ciStr);
      const curTokens = prepared.cellTokens;
      c.chooseFile('.png,.jpg,.jpeg,.webp', async file => {
        if (file.size > 3e6) throw Error('Hình tối đa 3 MB.');
        const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = () => reject(Error('Không đọc được tệp ảnh.')); reader.readAsDataURL(file); });
        if (!SAFE_LAYOUT_IMAGE_RE.test(data)) throw Error('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP hợp lệ.');
        if (!form.isConnected || prepared?.type !== 'table') return;
        const prevVal = String(inp.value ?? '').trim();
        if (prevVal && curTokens?.get(prevVal)?.data) curTokens.delete(prevVal);
        const caption = String(file.name || '').replace(/\.[^.]+$/, '') || 'Hình minh họa';
        const tok = nextTableImageToken(curTokens, caption);
        curTokens.set(tok, { id: uid(), data, caption });
        td.classList.add('has-image');
        td.innerHTML = renderVisualTableCellInnerHTML(ri, ci, tok, curTokens);
        form.dataset.activeCell = resolvedKey;
        syncVisualTableTextArea(form);
        td.querySelector('[data-tcell-caption]')?.focus();
      });
      return true;
    }
    case 'table-cell-image-remove': {
      const form = $('#table-form');
      if (!form || prepared?.type !== 'table') return true;
      const cellKey = node.dataset.cell || form.dataset.activeCell || '';
      const td = cellKey ? form.querySelector(`td[data-tcell-wrap= "${CSS.escape(cellKey)}"]`) : null;
      const inp = td?.querySelector('input[data-tcell]');
      if (!td || !inp) return true;
      const [riStr, ciStr] = inp.dataset.tcell.split(':');
      const prevVal = String(inp.value ?? '').trim();
      if (prevVal && prepared.cellTokens?.get(prevVal)?.data) prepared.cellTokens.delete(prevVal);
      td.classList.remove('has-image');
      td.innerHTML = renderVisualTableCellInnerHTML(Number(riStr), Number(ciStr), '', prepared.cellTokens);
      syncVisualTableTextArea(form);
      td.querySelector('input[data-tcell]')?.focus();
      return true;
    }
    case 'table-row-add': case 'table-row-del': case 'table-col-add': case 'table-col-del': {
      const form = $('#table-form'), tbody = form?.querySelector('#visual-table-grid tbody');
      if (!tbody) return true;
      const rows = [...tbody.querySelectorAll('tr')];
      const cols = rows[0]?.querySelectorAll('input[data-tcell]').length || 2;
      if (action === 'table-row-add') {
        if (rows.length >= 20) { c.toast('Bảng tối đa 20 hàng.'); return true; }
        const ri = rows.length;
        const tr = document.createElement('tr');
        tr.innerHTML = Array.from({ length: cols }, (_, ci) => renderVisualTableCellTD(ri, ci, '', prepared?.cellTokens)).join('');
        tbody.append(tr);
      } else if (action === 'table-row-del') {
        if (rows.length > 1) rows.at(-1)?.remove();
      } else if (action === 'table-col-add') {
        if (cols >= 8) { c.toast('Bảng tối đa 8 cột.'); return true; }
        rows.forEach((tr, ri) => { tr.insertAdjacentHTML('beforeend', renderVisualTableCellTD(ri, cols, '', prepared?.cellTokens)); });
      } else if (action === 'table-col-del') {
        if (cols > 1) rows.forEach(tr => tr.lastElementChild?.remove());
      }
      syncVisualTableTextArea(form);
      return true;
    }
    case 'rich-image-edit': {
      const info = getRichImageInfo(node.dataset.editorKey, node.dataset.pos);
      if (!info) throw Error('Không tìm thấy hình ảnh này. Hãy bấm lại vào hình.');
      prepared = { type: 'rich-image', ...info, nextSrc: null };
      const curVal = `${info.qid}|${info.field}|${info.index}`;
      const qs = current()?.questions || [];
      const moveOptions = qs.map((item, qi) => {
        const lbl = `${item.type === 'essay' ? 'Bài' : 'Câu'} ${qi + 1}`;
        const list = [`<option value="${esc(item.id)}|stem|0" ${curVal === `${item.id}|stem|0` ? 'selected' : ''}>${lbl} — Đề bài</option>`];
        if (['mcq', 'truefalse'].includes(item.type || 'mcq') && Array.isArray(item.options)) {
          item.options.forEach((_, oi) => {
            const optLbl = item.type === 'truefalse' ? `${String.fromCharCode(97 + oi)})` : String.fromCharCode(65 + oi);
            const val = `${item.id}|option|${oi}`;
            list.push(`<option value="${esc(val)}" ${curVal === val ? 'selected' : ''}>${lbl} — Phương án ${optLbl}</option>`);
          });
        }
        const expVal = `${item.id}|explanation|0`;
        list.push(`<option value="${esc(expVal)}" ${curVal === expVal ? 'selected' : ''}>${lbl} — Lời giải</option>`);
        return list.join('');
      }).join('');
      const wVal = info.attrs.width || '';
      const al = info.attrs.align || 'center';
      const rotVal = ((Math.round(Number(info.attrs.rotate) || 0) % 360) + 360) % 360;
      const cT = Number(info.attrs.cropTop) || 0, cR = Number(info.attrs.cropRight) || 0, cB = Number(info.attrs.cropBottom) || 0, cL = Number(info.attrs.cropLeft) || 0;
      const isCropped = Boolean(cT || cR || cB || cL);
      const cropNote = isCropped ? `Đang che hình (trên ${cT}% · phải ${cR}% · dưới ${cB}% · trái ${cL}%)` : '';
      c.modal('Sửa & di chuyển hình ảnh', `<form id="rich-image-form">
        <div style="text-align:center;margin-bottom:10px;padding:8px 0"><img id="ri-modal-preview" class="source-frame" src="${esc(info.attrs.src)}" alt="Xem trước hình ảnh" style="max-height:200px;width:auto;transform:rotate(${rotVal}deg);transition:transform .15s ease"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <span id="ri-crop-status" class="hint" style="margin:0">${esc(cropNote || 'Mẹo: kéo 4 góc để phóng to/thu nhỏ, kéo 4 cạnh để che hình, kéo ăng-ten trên đầu để xoay.')}</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${(isCropped || rotVal) ? btn('rich-image-reset-transform', 'Đặt lại cắt/xoay', 'tiny-btn', 'type="button"') : ''}
            ${btn('rich-image-replace', 'Thay ảnh khác từ máy', 'tiny-btn', 'type="button"')}
          </div>
        </div>
        ${field('Chú thích ảnh (tùy chọn)', `<input name="alt" value="${esc(info.attrs.alt || '')}" placeholder="VD: Hình 1. Sơ đồ minh họa">`)}
        <div class="grid2">
          ${field('Chiều rộng (px · để trống = tự động)', `<input name="width" id="ri-width-num" type="number" min="48" max="680" value="${esc(wVal)}" placeholder="Tự động">`)}
          ${field('Căn lề (đồng bộ thanh công cụ)', `<select name="align"><option value="left" ${al === 'left' ? 'selected' : ''}>Căn trái</option><option value="center" ${al === 'center' ? 'selected' : ''}>Căn giữa</option><option value="right" ${al === 'right' ? 'selected' : ''}>Căn phải</option></select>`)}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin:-4px 0 10px">
          ${btn('rich-image-width-preset', 'Nhỏ (220px)', 'tiny-btn', 'type="button" data-width="220"')}
          ${btn('rich-image-width-preset', 'Vừa (380px)', 'tiny-btn', 'type="button" data-width="380"')}
          ${btn('rich-image-width-preset', 'Rộng (560px)', 'tiny-btn', 'type="button" data-width="560"')}
          ${btn('rich-image-width-preset', 'Tự động', 'tiny-btn', 'type="button" data-width=""')}
        </div>
        <div class="grid2">
          ${field('Góc xoay (độ · 0–359)', `<input name="rotate" id="ri-rotate-num" type="number" min="0" max="359" value="${rotVal}">`)}
          <div>
            <span class="field-label" style="display:block;font-size:12px;font-weight:600;margin-bottom:5px;color:var(--ink-muted)">Xoay nhanh</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${btn('rich-image-rotate-step', '-90°', 'tiny-btn', 'type="button" data-delta="-90"')}
              ${btn('rich-image-rotate-step', '0°', 'tiny-btn', 'type="button" data-angle="0"')}
              ${btn('rich-image-rotate-step', '+90°', 'tiny-btn', 'type="button" data-delta="90"')}
              ${btn('rich-image-rotate-step', '180°', 'tiny-btn', 'type="button" data-angle="180"')}
            </div>
          </div>
        </div>
        ${field('Vị trí trong đề (chuyển sang câu hoặc phương án khác)', `<select name="moveTarget">${moveOptions}</select>`)}
        ${foot(btn('rich-image-delete', 'Xóa hình', 'danger', 'type="button"') + '<button class="primary" type="submit">Lưu thay đổi</button>')}
      </form>`);
      return true;
    }
    case 'rich-image-width-preset': {
      const inp = $('#ri-width-num');
      if (inp) inp.value = node.dataset.width ?? '';
      return true;
    }
    case 'rich-image-rotate-step': {
      const inp = $('#ri-rotate-num');
      const prev = $('#ri-modal-preview');
      if (inp) {
        const cur = Number(inp.value) || 0;
        const next = node.dataset.angle !== undefined
          ? Number(node.dataset.angle) || 0
          : (((cur + (Number(node.dataset.delta) || 0)) % 360) + 360) % 360;
        inp.value = String(next);
        if (prev) prev.style.transform = `rotate(${next}deg)`;
      }
      return true;
    }
    case 'rich-image-reset-transform': {
      if (prepared?.type !== 'rich-image') return true;
      prepared.resetCrop = true;
      const inp = $('#ri-rotate-num');
      if (inp) inp.value = '0';
      const prev = $('#ri-modal-preview');
      if (prev) prev.style.transform = 'rotate(0deg)';
      const st = $('#ri-crop-status');
      if (st) st.textContent = 'Sẽ khôi phục nguyên hình chưa che và góc 0° khi bấm Lưu thay đổi.';
      return true;
    }
    case 'rich-image-replace': {
      if (prepared?.type !== 'rich-image') return true;
      c.chooseFile('.png,.jpg,.jpeg,.webp', async file => {
        const data = await readImageFileAsDataUrl(file);
        prepared.nextSrc = data;
        const prev = $('#ri-modal-preview');
        if (prev) prev.src = data;
        c.toast('Đã chọn ảnh mới — bấm Lưu thay đổi để áp dụng.');
      });
      return true;
    }
    case 'rich-image-delete': {
      if (prepared?.type !== 'rich-image') return true;
      updateRichImage(prepared.editorKey, prepared.pos, {}, true);
      $('#dialog').close();
      c.toast('Đã xóa hình ảnh (bấm Ctrl+Z để hoàn tác).');
      return true;
    }
    case 'edit-image': {
      const q = c.qget(node.dataset.id), im = q.images.find(im => im.id === node.dataset.image);
      prepared = { type: 'image', id: q.id, imageId: im.id, nextData: null };
      const al = ['left', 'center', 'right'].includes(im.align) ? im.align : 'center';
      const wVal = Number.isFinite(Number(im.width)) && Number(im.width) >= 80 ? Math.round(Number(im.width)) : '';
      c.modal('Hình của câu hỏi', `<form id="image-form">
        <div style="text-align:center;margin-bottom:8px"><img id="legacy-img-preview" class="source-frame" src="${esc(im.data)}" alt="Hình câu hỏi" style="max-height:220px;width:auto"></div>
        <p class="hint">Hình đính kèm dạng cũ đang nằm cố định dưới đề bài. Bạn có thể chuyển vào nội dung để kéo-thả, chỉnh cỡ và di chuyển tự do.</p>
        ${field('Chú thích', `<input name="caption" value="${esc(im.caption || '')}">`)}
        <div class="grid2">
          ${field('Chiều rộng (px)', `<input name="width" type="number" min="80" max="680" value="${esc(wVal)}" placeholder="Tự động">`)}
          ${field('Căn lề', `<select name="align"><option value="left" ${al === 'left' ? 'selected' : ''}>Căn trái</option><option value="center" ${al === 'center' ? 'selected' : ''}>Căn giữa</option><option value="right" ${al === 'right' ? 'selected' : ''}>Căn phải</option></select>`)}
        </div>
        ${foot(btn('delete-image', 'Xóa hình', 'danger', 'type="button"') + btn('migrate-legacy-image', 'Chuyển vào nội dung (di chuyển tự do)', '', 'type="button"') + '<button class="primary" type="submit">Lưu hình</button>')}
      </form>`);
      return true;
    }
    case 'migrate-legacy-image': {
      const q = c.qget(prepared?.id);
      const im = q?.images?.find(item => item.id === prepared?.imageId);
      if (!q || !im) throw Error('Không tìm thấy hình cần chuyển.');
      c.change('Chuyển hình vào nội dung soạn thảo', () => {
        q.images = q.images.filter(item => item.id !== im.id);
        const base = q.richDoc && documentPlain(q.richDoc) === (q.stem || '') ? structuredClone(q.richDoc) : textToRich(q.stem || '');
        const w = Number(im.width);
        base.content = [
          ...(base.content || []),
          {
            type: 'image',
            attrs: {
              id: uid(),
              src: im.data,
              alt: String(im.caption || '').trim(),
              width: Number.isFinite(w) && w >= 80 ? Math.min(680, Math.round(w)) : null,
              align: ['left', 'center', 'right'].includes(im.align) ? im.align : 'center',
            },
          },
          { type: 'paragraph', attrs: { id: uid() } },
        ];
        q.richDoc = base;
        q.stem = documentPlain(base);
        touch(q);
        check(current(), q);
      });
      $('#dialog').close();
      c.toast('Đã chuyển hình vào nội dung — bạn có thể kéo-thả, chỉnh cỡ và căn lề tự do.');
      return true;
    }
    case 'delete-image': { const q = c.qget(prepared.id); c.change('Xóa hình của câu', () => { q.images = q.images.filter(im => im.id !== prepared.imageId); touch(q); check(current(), q); }); $('#dialog').close(); return true; }
    case 'delete-table': { const q = c.qget(prepared.id); c.change('Xóa bảng của câu', () => { q.tables = (q.tables || []).filter((t, idx) => prepared.tableId ? t.id !== prepared.tableId : idx !== prepared.tableIndex); touch(q); check(current(), q); }); $('#dialog').close(); return true; }
    case 'remove-doc': { const docId = node.dataset.doc; prepared = { type: 'remove-doc', docId }; c.modal('Gỡ tài liệu khỏi đề?', `<p class="hint" > Các câu gắn với tài liệu này sẽ cần rà soát nguồn.Có thể hoàn tác việc gỡ.</p> ${foot(btn('confirm-remove-doc', 'Gỡ tài liệu', 'danger'))} `); return true; }
    case 'confirm-remove-doc': { const id = prepared.docId; c.change('Gỡ tài liệu khỏi đề', e => { e.docs = e.docs.filter(d => d.id !== id); e.questions.filter(q => q.source?.docId === id).forEach(q => { touch(q); check(e, q); }); }); $('#dialog').close(); return true; }
    case 'import-doc': showImport(); return true;
    case 'open-textbook-catalog': showTextbookCatalog(); return true;
    case 'source': { const explicitId = node.dataset.id; const q = explicitId === '' ? null : c.qget(explicitId || c.getSelected()); const targetDocId = node.dataset.doc || q?.source?.docId; const targetDoc = (current()?.docs || []).find(d => d.id === targetDocId); const sameDocQuestion = Boolean(q && (!node.dataset.doc || q?.source?.docId === targetDocId)); const firstPage = targetDoc?.fullBookIndexed ? 1 : pagesOf(targetDoc)[0]?.number || 1; const page = Number(node.dataset.page) || (sameDocQuestion ? q?.source?.page : 0) || firstPage; await showSource(targetDocId, page, sameDocQuestion ? q?.id : '', node.dataset.quote ?? null); return true; }
    case 'open-source': { const targetDoc = (current()?.docs || []).find(d => d.id === node.dataset.doc); await showSource(node.dataset.doc, targetDoc?.fullBookIndexed ? 1 : pagesOf(targetDoc)[0]?.number || 1, ''); return true; }
    case 'generate-from-source': {
      const doc = current().docs.find(item => item.id === node.dataset.doc);
      if (!doc || !pagesOf(doc).some(p => p.text?.trim())) throw Error('Tài liệu chưa có văn bản để soạn đề.');
      const selected = current().assistantSources || [];
      if (selected.length !== 1 || selected[0] !== doc.id) {
        c.change('Chọn tài liệu nguồn để soạn đề', e => { e.assistantSources = [doc.id]; delete e.assistantSourcePages; }, { renderPage: false });
      }
      await c.act('generate');
      return true;
    }
    case 'local-ocr-import': {
      const origin = prepared;
      if (origin?.type !== 'source-ocr' || current().id !== origin.examId) throw Error('Mở lại tệp trong đúng đề trước khi đọc.');
      await openLocalSource({ ...origin }); return true;
    }
    case 'local-ocr-source': {
      const doc = current().docs.find(d => d.id === node.dataset.doc);
      if (!doc || (!doc.fileId && !doc.textbookId)) throw Error('Nguồn chưa có tệp gốc để đọc.');
      await openLocalSource({ name: doc.name, fileId: doc.fileId, bookId: doc.textbookId, examId: current().id }, { ...doc }); return true;
    }
    case 'save-source-original': {
      const origin = prepared;
      if (!origin?.originalScan || origin.examId !== current().id) throw Error('Mở lại tệp cần lưu trong đúng đề.');
      node.disabled = true;
      const submit = $('#source-ocr-form button[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        await finishSourceImport(origin, origin.originalScan);
        await c.persist?.();
        if (prepared === origin) prepared = null;
      } finally {
        node.disabled = false;
        if (submit) submit.disabled = false;
      }
      return true;
    }
    case 'source-extract': await runOCR(node.dataset.doc); return true;
    case 'cancel-ocr': ocrAbortController?.abort(Error('Đã hủy nhận dạng OCR.')); $('#dialog').close(); return true;
    case 'review-first-unapproved': { const q = current().questions.find(item => !isApproved(item)) || current().questions[0]; $('#dialog').close(); if (q) { c.setSelected(q.id); document.getElementById('q-' + q.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.act('review', Object.assign(document.createElement('button'), { dataset: { id: q.id } })); } return true; }
    case 'extract': showExtract(); return true;
    case 'parse-old': await parseOld(node.dataset.doc); return true;
    case 'parse-first-doc': { const e = current(), preferred = (e.assistantSources || []).map(id => e.docs.find(d => d.id === id)).find(d => d && pagesOf(d).some(p => p.text?.trim())) || e.docs.find(d => pagesOf(d).some(p => p.text?.trim())); if (!preferred) throw Error('Chưa có tài liệu có chữ để tách câu.'); activeSourceDoc = preferred.id; activeSourcePage = pagesOf(preferred).find(p => p.text?.trim())?.number || 1; await parseOld(preferred.id); return true; }
    case 'parse-old-all': await parseOld(node.dataset.doc, true); return true;
    case 'parse-old-range': {
      const exam = current(), doc = exam.docs.find(d => d.id === node.dataset.doc);
      if (!doc) throw Error('Tài liệu không còn trong đề này.');
      const pages = pagesOf(doc).map(p => p.number);
      if (pages.length < 2) throw Error('Tài liệu này chỉ có một trang để tách.');
      const options = pages.map(n => `<option value = "${n}" ${n === activeSourcePage ? 'selected' : ''}> ${n}</option> `).join('');
      c.modal('Tách câu từ một khoảng trang', `<form id = "source-question-range" data-doc="${esc(doc.id)}" data-exam="${esc(exam.id)}" >
   <p>Chọn các trang của cùng một đề để tránh ghép câu từ các môn hoặc mã đề khác.</p>
   <div class="toolbar-row">
    <label>Từ trang<select name="first">${options}</select></label>
    <label>Đến trang<select name="last">${options}</select></label>
   </div>
   ${foot(btn('open-source', 'Quay lại tài liệu', '', `data-doc="${esc(doc.id)}"`) + '<button type="submit" class="primary">Xem câu đã tách</button>')}
  </form> `);
      return true;
    }
    case 'apply-old-questions': { const p = prepared; if (p?.type !== 'old-questions' || p.examId !== current().id || p.revision !== current().revision) throw Error('Đề đã thay đổi. Tách lại để xem bản mới.'); if (node.dataset.mode === 'new') { const old = current(), e = blank(old.subject, c.getState().prefs); Object.assign(e, { title: old.docs.find(d => d.id === p.docId)?.name.replace(/\.[^.]+$/, '') || 'Đề nhập từ tài liệu', grade: old.grade, school: old.school, minutes: old.minutes, docs: clone(old.docs.filter(d => d.id === p.docId)), fullExam: true, chat: [], layout: { font: 'Times New Roman', fontSize: 15 } }); c.getState().exams.push(e); c.getState().current = e.id; c.setTab('outline'); } c.change('Thêm câu tách từ đề cũ', e => { const srcDoc = e.docs.find(item => item.id === p.docId); const srcVersion = srcDoc?.version || 1; const locPrefix = srcDoc?.kind === 'slides' ? 'Slide ' : 'Trang '; for (const item of p.questions) { const qPage = item.sourcePage || p.page; const parsedDoc = textToRich(item.stem || ''); const hasTable = (parsedDoc?.content || []).some(n => n?.type === 'table'); const answerKnown = Boolean(item.answerKnown); const q = { ...item, id: uid(), v: 1, topic: e.matrix[0]?.topic || 'Đề cũ', level: 0, answerKnown, explanation: String(item.explanation || '').trim() || (answerKnown ? 'Đã nhận diện đáp án đánh dấu từ tài liệu gốc. Giáo viên cần rà soát lại trước khi duyệt.' : 'Chưa nhập hoặc suy luận đáp án. Giáo viên cần rà soát.'), source: { docId: p.docId, version: srcVersion, page: qPage, location: locPrefix + qPage }, check: null, ...(hasTable ? { richDoc: parsedDoc, stem: documentPlain(parsedDoc) } : {}) }; e.questions.push(q); check(e, q); } }); $('#dialog').close(); return true; }
    case 'export': showExport(Boolean(node?.closest?.('#dialog'))); return true;
    case 'variant-select-all': case 'variant-clear-all': {
      const variants = $('#export-variants'), code = $('#export-variant-code');
      if (!variants) return true;
      const checked = action === 'variant-select-all';
      for (const input of variants.querySelectorAll('input[data-kind]')) input.checked = checked;
      variants.dispatchEvent(new Event('change', { bubbles: true }));
      if (!checked && code) code.value = '';
      return true;
    }
    case 'export-file': await exportFile(node); return true;
    case 'export-latex': await exportLatex(node); return true;
    case 'export-moodle': await exportMoodle(node); return true;
    case 'export-extended': await exportExtended(node); return true;
 case 'export-tnmaker':{if(!flushEditor())throw Error('Gõ xong chữ đang nhập rồi thử lại.');const exam=clone(current());applyExportDialogToExam(exam,node?.dataset);const {settings}=resolveExportDraftSettings(exam),hasSections=Array.isArray(settings.sections)&&settings.sections.length>0,selectedQs=(exam.questions||[]).filter(q=>(settings.questionIds||[]).includes(q.id)),unitCount=countIndependentVariantUnits(selectedQs),variantPayload=hasSections?{sections:settings.sections,questionIds:settings.questionIds,shuffleOptions:settings.shuffleOptions}:(unitCount>=2?{questionIds:settings.questionIds,shuffleOptions:settings.shuffleOptions}:{}),res=await api('/api/exports/tnmaker-pack',{exam,...variantPayload}),qrNames=(Array.isArray(res.qrFiles)&&res.qrFiles.length?res.qrFiles.map(f=>f.filename):['QR_DapAn.png']).map(name=>`<code>${esc(name)}</code>`).join(', '),warnHtml=Array.isArray(res.warnings)&&res.warnings.length?`<div class="alert">${res.warnings.map(w=>esc(w)).join('<br>')}</div>`:'',exportScopeQs=selectedQs.length?selectedQs:(exam.questions||[]),nonMcqCount=exportScopeQs.filter(q=>(q?.type||'mcq')!=='mcq').length,nonMcqHtml=nonMcqCount?`<div class="alert" data-tnmaker-non-mcq-notice>Gói khóa đáp án <b>DapAn.xlsx</b> và <b>QR_DapAn.png</b> chỉ gồm câu trắc nghiệm nhiều lựa chọn (MCQ). ${nonMcqCount} câu Đúng–Sai, Trả lời ngắn và Tự luận được bỏ qua trong gói này (dùng mục Đáp án &amp; Barem để xem đầy đủ).</div>`:'';c.modal('Gói khóa đáp án & QR chuẩn chung sẵn sàng',`<div class="alert success">${esc(res.filename)} · ${formatFriendlyFileSize(res.bytes)}</div>${warnHtml}${nonMcqHtml}<p class="hint">Gói gồm bảng <b>DapAn.xlsx</b> (1 sheet <code>DapAn</code>, cột <code>MaDe / Cau / DapAn</code>) và ảnh QR ${qrNames} cho mã ${(res.codes||['101']).join(', ')}. Đây là gói xuất chuẩn chung; tương thích nhập trực tiếp với phần mềm TNMaker bên thứ ba chưa được xác minh độc lập.</p><a class="saved-export-link" href="${esc(res.url)}" download>Tải gói khóa đáp án &amp; QR (.zip)</a>${foot(btn('export','Quay lại xuất đề'))}`);return true;}
    case 'export-pack': await exportFile(node, true); return true;
    case 'preview-variant': await previewVariant(node); return true;
 case 'preview-export-a4':await previewExportA4(node);return true;
 case 'save-export-school-profile':{
  const edited=clone(current());
  applyExportDialogToExam(edited,node?.dataset);
  c.change('Áp dụng hồ sơ trường & thể thức đề',target=>{
   Object.assign(target,{department:edited.department,school:edited.school,teacherTeam:edited.teacherTeam,examPeriod:edited.examPeriod,academicYear:edited.academicYear,variantCode:edited.variantCode,examCode:edited.examCode,layout:edited.layout});
  });
  c.saveSchoolProfile?.(edited);
  return true;
 }
    case 'web-search': showSearch(); return true;
    case 'read-web-result': await readResult(Number(node.dataset.index)); return true;
    default: return false;
  }
}
export async function handleMVPSubmit(f) {
  if (handleReferenceSubmit(f) || handleRubricSubmit(f)) return true; switch (f.id) {
    case 'rich-image-form': {
      if (prepared?.type !== 'rich-image') throw Error('Hình đã đổi. Hãy bấm lại vào hình để sửa.');
      const fd = new FormData(f);
      const alt = String(fd.get('alt') || '').trim();
      const rawW = String(fd.get('width') || '').trim();
      const width = rawW === '' ? null : Number(rawW);
      const align = String(fd.get('align') || 'center');
      const rotate = Number(fd.get('rotate'));
      const nextAttrs = {
        alt,
        width,
        align,
        rotate: Number.isFinite(rotate) ? rotate : 0,
        ...(prepared.resetCrop ? { cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 } : {}),
        ...(prepared.nextSrc ? { src: prepared.nextSrc } : {}),
      };
      updateRichImage(prepared.editorKey, prepared.pos, nextAttrs, false);
      const targetStr = String(fd.get('moveTarget') || '');
      const [targetQid, targetField, targetIdxStr] = targetStr.split('|');
      const targetIdx = Number(targetIdxStr) || 0;
      const moved = Boolean(
        targetQid && targetField &&
        (targetQid !== prepared.qid || targetField !== prepared.field || targetIdx !== prepared.index)
      );
      if (moved) {
        moveRichImageAcrossFields(prepared.editorKey, prepared.pos, targetQid, targetField, targetIdx);
        c.toast('Đã lưu và chuyển hình ảnh sang vị trí mới.');
      } else {
        c.toast('Đã cập nhật hình ảnh.');
      }
      $('#dialog').close();
      return true;
    }
    case 'image-form': {
      const q = c.qget(prepared.id), im = q?.images?.find(im => im.id === prepared.imageId);
      if (!im) throw Error('Hình đã đổi. Mở lại hình để sửa chú thích.');
      const fd = new FormData(f);
      const caption = String(fd.get('caption') || '');
      const rawW = String(fd.get('width') || '').trim();
      const wNum = rawW === '' ? null : Math.max(80, Math.min(680, Math.round(Number(rawW) || 0)));
      const align = ['left', 'center', 'right'].includes(String(fd.get('align') || '')) ? String(fd.get('align')) : 'center';
      if (caption !== (im.caption || '') || wNum !== (im.width ?? null) || align !== (im.align || 'center')) {
        c.change('Sửa hình của câu', () => {
          im.caption = caption;
          if (wNum) im.width = wNum; else delete im.width;
          im.align = align;
          touch(q);
          check(current(), q);
        });
      }
      $('#dialog').close();
      return true;
    }
    case 'connections-form': await saveConfig(); markAiSettingsSaved($('#connections-form')); void loadProvidersHealth(); c.toast(config.localPoC ? 'Đã lưu kết nối. Thầy cô có thể bấm Thử kênh để kiểm tra kết nối thật.' : 'Đã lưu đường xử lý. Bấm kiểm tra để xác nhận dịch vụ đang chạy.'); return true;
    case 'generate-form': await generateSubmit(f); return true;
    case 'source-ocr-form': {
      const origin = prepared; if (origin?.type !== 'source-ocr' || current().id !== origin.examId) throw Error('Đề đã đổi; mở lại tài liệu cần đọc.');
      if (!$('#source-ocr-consent').checked) throw Error('Cần cho phép gửi tệp này tới Gemini.');
      ocrAbortController?.abort(); ocrAbortController = new AbortController(); const signal = ocrAbortController.signal;
      c.modal('Đang nhận dạng nguồn', `<p role = "status" > Đang đọc tài liệu bằng Gemini… Đề đang lưu được giữ nguyên.</p> ${foot(btn('cancel-ocr', 'Hủy nhận dạng', 'danger'))} `);
      const waiting = $('#dialog [role=status]');
      try {
        const result = await api('/api/extract', { ...(origin.data ? { data: origin.data } : { fileId: origin.fileId }), name: origin.name, consent: true, forceAI: !!origin.docId, ...(origin.onlyNeedsOcr ? { onlyNeedsOcr: true } : {}), ...(Array.isArray(origin.pageNumbers) && origin.pageNumbers.length ? { pageNumbers: origin.pageNumbers } : {}) }, signal);
        if (!waiting.isConnected || !$('#dialog').open) return true;
        if (current().id !== origin.examId) throw Error('Đã chuyển đề. Chưa áp dụng kết quả đọc.');
        if (origin.docId) { c.change('Đọc lại tài liệu bằng AI', e => { const d = e.docs.find(d => d.id === origin.docId); if (!d) throw Error('Tài liệu đã gỡ.'); const prevMethod = d.method || 'pypdf_local_text'; const existing = (d.pages?.length ? d.pages : pagesOf(d)).map(item => ({ ...item, method: item.method || prevMethod })); const allowedSet = Array.isArray(origin.pageNumbers) && origin.pageNumbers.length ? new Set(origin.pageNumbers) : (origin.onlyNeedsOcr ? new Set(existing.filter(item => item.needsOCR || !String(item.text || '').trim()).map(item => item.number)) : null); const byNum = new Map(existing.map(item => [item.number, item])); for (const rp of (result.pages || [])) { if (allowedSet && !allowedSet.has(rp.number)) continue; const hasText = Boolean(String(rp.text || '').trim()); byNum.set(rp.number, { ...rp, text: hasText ? rp.text : '', needsOCR: !hasText, needsReview: true, method: rp.method || result.method || 'gemini_document_ocr' }); } const mergedPages = [...byNum.values()].sort((a, b) => a.number - b.number); Object.assign(d, { pages: mergedPages, text: mergedPages.map(p => p.text).join('\n\n'), method: result.method || d.method, notes: result.notes || '', needsReview: true, version: (d.version || 1) + 1 }); e.questions.filter(q => q.source?.docId === d.id).forEach(q => { touch(q); check(e, q); }); }); await showSource(origin.docId, origin.page); }
        else await finishSourceImport(origin, result);
      } catch (error) {
        if (error?.name === 'AbortError') { c.toast('Đã hủy nhận dạng OCR.'); return true; }
        if (waiting.isConnected && $('#dialog').open) { showSourceConsent(origin); sourceImportError('#source-ocr-form', error); }
      } finally { ocrAbortController = null; }
      return true;
    }

    case 'matrix-source-form': { const text = new FormData(f).get('text'), consentValue = $('#matrix-source-consent').checked, origin = { examId: current().id, revision: current().revision }; c.modal('Đang đọc ma trận', '<div class="busy"><span class="spinner"></span>Đang đọc cơ cấu từ văn bản…</div>'); const result = await api('/api/ai/matrix', { text, consent: consentValue }); prepared = { type: 'read-matrix', ...origin, result }; c.modal('Cơ cấu đọc được', `<table > <tr><th>Chủ đề</th><th>Nhận biết</th><th>Thông hiểu</th><th>Vận dụng</th></tr>${result.matrix.map(r => `<tr><td>${esc(r.topic)}</td>${r.targets.map(n => `<td>${n}</td>`).join('')}</tr>`).join('')}</table> <div class="alert">${esc(result.notes || 'Giáo viên cần rà soát và xác nhận trước khi dùng.')}</div>${foot(btn('apply-read-matrix', 'Đưa vào ma trận để rà soát', 'primary'))} `); return true; }
    case 'chat-form': return handleChat(f);
    case 'formula-form': { const p = prepared, q = c.qget(p.id), latex = $('#formula-input').value; katex.renderToString(latex, { throwOnError: true, trust: false }); c.change('Lưu công thức của câu', () => { q.formulas ??= []; const old = q.formulas.find(f => f.id === p.formulaId); if (old) old.latex = latex; else q.formulas.push(newFormula(latex)); touch(q); check(current(), q); }); $('#dialog').close(); return true; }
    case 'mvp-paste': { const values = Object.fromEntries(new FormData(f)), doc = { id: uid(), name: values.name, version: 1, text: values.text, kind: 'text', sample: false, pages: [{ number: 1, text: values.text, method: 'manual' }] }; c.change('Thêm văn bản nguồn', e => e.docs.push(doc)); await showSource(doc.id); return true; }
    case 'source-question-range': {
      if (f.dataset.exam !== current().id) throw Error('Đã chuyển sang đề khác.');
      const values = new FormData(f), first = Number(values.get('first')), last = Number(values.get('last'));
      if (!Number.isInteger(first) || !Number.isInteger(last) || first > last) throw Error('Trang bắt đầu phải nhỏ hơn hoặc bằng trang kết thúc.');
      await parseOld(f.dataset.doc, false, [first, last]);
      return true;
    }
    case 'source-text-form': {
      const e = current(), d = e.docs.find(item => item.id === f.dataset.doc), number = Number(f.dataset.page);
      if (!d || e.id !== f.dataset.exam || (Number(d.version) || 1) !== Number(f.dataset.version)) throw Error('Nguồn đã đổi. Mở lại trang trước khi lưu.');
      if (d.personalLesson) throw Error('Sửa học liệu trong kho cá nhân.');
      const pages = pagesOf(d), old = pages.find(item => Number(item.number) === number);
      if (!old && (pages.length || number !== 1)) throw Error('Trang nguồn không còn. Mở lại tài liệu.');
      const rawText = new FormData(f).get('text');
      const text = rawText == null ? '' : String(rawText);
      if (!text.trim() && old && (old.needsOCR || sourcePageNeedsReview(d, old))) throw Error('Nhập phần văn bản đã đối chiếu trước khi lưu.');
      if (!old || String(old.text ?? '') !== text || old.needsOCR || sourcePageNeedsReview(d, old)) {
        c.change('Lưu bản đối chiếu trang ' + number, targetExam => {
          const targetDoc = targetExam.docs.find(item => item.id === f.dataset.doc) || d;
          const basePages = targetDoc.pages?.length ? targetDoc.pages : pagesOf(targetDoc);
          targetDoc.pages = basePages.length ? basePages.map(item => ({ ...item })) : [{ number, text: '' }];
          let p = targetDoc.pages.find(item => Number(item.number) === number);
          if (!p) { p = { number, text: '' }; targetDoc.pages.push(p); }
          const changed = String(p.text ?? '') !== text;
          Object.assign(p, { text, method: 'manual', needsOCR: false, needsReview: false, teacherReviewed: true });
          delete p.uncertain;
          targetDoc.needsReview = targetDoc.pages.some(item => sourcePageNeedsReview(targetDoc, item));
          if (text.trim() && targetDoc.autoRead?.status === 'failed') {
            targetDoc.autoRead = { status: 'done', percentRead: 100 };
          }
          if (changed) {
            delete p.optionMarks;
            targetDoc.version = (Number(targetDoc.version) || 1) + 1;
            targetDoc.text = targetDoc.pages.map(item => item.text).join('\n\n');
            targetExam.questions.filter(q => q.source?.docId === targetDoc.id).forEach(q => { touch(q); check(targetExam, q); });
          }
        });
        mountNotebookPanel(c);
        await c.persist?.();
      }
      await showSource(f.dataset.doc, number);
      c.toast?.(`Đã lưu bản đối chiếu trang ${number}.`);
      return true;
    }
    case 'web-form': await searchSubmit(f); return true;
    case 'web-source-form': { const text = new FormData(f).get('text'), source = prepared.result; c.change('Thêm bản truy cập từ web để đối chiếu', e => e.quote.versions.push({ id: uid(), label: source.title, text, url: source.url, location: 'Trang web truy cập ' + new Date(source.fetchedAt).toLocaleString('vi-VN'), external: true, fetchedAt: source.fetchedAt, webRetrieved: true })); c.showQuotes(); return true; }
    case 'table-form': { const q = c.qget(prepared.id), tokens = prepared.cellTokens, rows = readVisualTableRows(f, tokens); if (!rows.length || rows.length > 20 || rows.some(r => r.length > 8)) throw Error('Bảng tối đa 20 hàng, 8 cột.'); c.change(prepared.tableId || prepared.tableIndex >= 0 ? 'Cập nhật bảng của câu' : 'Chèn bảng vào câu', () => { q.tables ??= []; const table = (prepared.tableId ? q.tables.find(t => t.id === prepared.tableId) : null) || (prepared.tableIndex >= 0 ? q.tables[prepared.tableIndex] : null); if (table) { table.id ||= uid(); table.rows = rows; } else q.tables.push({ id: uid(), rows }); touch(q); check(current(), q); }); $('#dialog').close(); return true; }
    case 'layout-form': {
      const values = Object.fromEntries(new FormData(f));
      const size = Number(values.fontSize);
      if (!Number.isInteger(size) || size < 10 || size > 22) throw Error('Cỡ chữ từ 10 đến 22.');
      const wmFile = f.elements.watermarkImageFile?.files?.[0];
      let nextWatermarkImg = f.elements.clearWatermarkImage?.checked ? '' : (current().layout?.watermarkImage || '');
      if (wmFile) {
        try {
          nextWatermarkImg = await readWatermark(wmFile);
        } catch (error) {
          c.toast(error.message || 'Không đọc được hình mờ.');
          return true;
        }
      }
      c.change('Đổi định dạng trang', e => e.layout = { ...e.layout, font: values.font, fontSize: Number(values.fontSize), lineHeight: Number(values.lineHeight) || 1.5, mcqColumns: f.elements.mcqColumns?.checked ? 2 : 1, headerText: String(values.headerText || '').trim(), footerText: String(values.footerText || '').trim(), watermarkText: String(values.watermarkText || '').trim(), watermarkImage: nextWatermarkImg, showPageNumbers: Boolean(f.elements.showPageNumbers?.checked), showAdminHeaderOnWeb: Boolean(f.elements.showAdminHeaderOnWeb?.checked) }); $('#dialog').close(); return true; }
    default: return false;
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('mach:dialog-closed', () => { revokeMvpSourceBlob(); });
  document.addEventListener('focusin', event => { const tForm = event.target.closest?.('#table-form'); const wrap = event.target.closest?.('td[data-tcell-wrap]'); if (tForm && wrap) { tForm.dataset.activeCell = wrap.dataset.tcellWrap || '0:0'; tForm.querySelectorAll('td[data-tcell-wrap]').forEach(td => td.classList.toggle('is-active', td === wrap)); } });
  document.addEventListener('input', event => { if (event.target.id === 'formula-input') previewFormula(); if (event.target.id === 'ri-rotate-num') { const prev = $('#ri-modal-preview'); if (prev) prev.style.transform = `rotate(${((Math.round(Number(event.target.value) || 0) % 360) + 360) % 360}deg)`; } const tForm = event.target.closest?.('#table-form'); if (tForm) { if (event.target.matches?.('[data-tcell]')) syncVisualTableTextArea(tForm); else if (event.target.matches?.('[data-tcell-caption]') && prepared?.type === 'table') { const wrap = event.target.closest('td[data-tcell-wrap]'); const inp = wrap?.querySelector('input[data-tcell]'); const obj = inp ? prepared.cellTokens?.get(String(inp.value ?? '').trim()) : null; if (obj && obj.data) { obj.caption = String(event.target.value ?? '').trim(); const thumb = wrap.querySelector('.visual-table-cell-thumb'); if (thumb) thumb.alt = obj.caption || 'Ảnh trong ô bảng'; } } else if (event.target.name === 'text') tForm.dataset.tableMode = 'text'; } });
  document.addEventListener('change', event => { const n = event.target, form = n.closest?.('#connections-form'); if (form && n.name === 'fixed-time-preset') { const secs = { fast: 120, standard: 300, deep: 1200, extended: 3600 }[n.value] || 300; const tInput = form.elements.namedItem('fixed-timeout-seconds'); if (tInput) tInput.value = String(secs); form.querySelectorAll('.time-preset-card').forEach(card => card.classList.toggle('is-active', card.contains(n))); } refreshPocConnections(form); Promise.resolve().then(async () => { if (n.id === 'mvp-file' && n.files[0]) { const pickedFile = n.files[0]; n.value = ''; await importFile(pickedFile); } if (n.id === 'source-page') await showSource(activeSourceDoc, Number(n.value)); if (n.id === 'paragraph-style') { format(/^h[1-6]$/.test(n.value) ? 'heading' : 'normal', Number(n.value.slice(1)) || 2); } if (n.id === 'text-color' || n.id === 'highlight-color') { n.parentElement?.style.setProperty('--selected-color', n.value); format(n.id === 'text-color' ? 'foreColor' : 'hiliteColor', n.value); } if (n.id === 'doc-line-spacing') { const lineHeight = Number(n.value); c.change('Đổi giãn dòng', e => e.layout = { ...e.layout, lineHeight }); } if (n.id === 'zoom') { zoom = Number(n.value); $('.paper').style.zoom = zoom / 100; } if (['doc-font', 'doc-fontsize'].includes(n.id)) { const font = $('#doc-font').value, fontSize = Number($('#doc-fontsize').value); if (!Number.isInteger(fontSize) || fontSize < 10 || fontSize > 22) { $('#doc-fontsize').value = current().layout?.fontSize || 15; throw Error('Cỡ chữ từ 10 đến 22.'); } c.change('Đổi phông chữ trang đề', e => e.layout = { ...e.layout, font, fontSize }); } }).catch(error => c?.toast(formatTeacherError(error))); });
}
