import { automaticReadLabel } from './local-ocr.js';
import { commit as commitExam } from './core.js';
import { createNoteEditor, noteContentFromText } from './note-editor.js';
import { documentPages, selectedDocumentPages } from './assistant-sources.js';
import { classifySourceOrigin } from './citation-context.js';
import { citationItemFromEvidence } from './citation-popover.js';
import { mountStudioPanel, isStudioTabActive, setStudioTabActive, closeStudioViewer } from './studio-panel.js';
import { mountSourceSearch } from './notebook-search.js';
import { sourceTypeIcon } from './source-icons.js';
import { syncComposeSourceSummary } from './reference.js';

const SORT_STORAGE_KEY = 'examaker:source-sort';
const getSortStorage = () => (typeof window !== 'undefined' ? window.localStorage : null);
let sortMode = (() => {
  try {
    const saved = getSortStorage()?.getItem?.(SORT_STORAGE_KEY);
    return ['recent', 'title', 'type'].includes(saved) ? saved : 'recent';
  } catch { return 'recent'; }
})();
function compareDocsBySortMode(a, b, mode) {
  if (mode === 'title') return String(a.doc.name || '').localeCompare(String(b.doc.name || ''), 'vi');
  if (mode === 'type') return String(a.doc.kind || '').localeCompare(String(b.doc.kind || ''), 'vi') || String(a.doc.name || '').localeCompare(String(b.doc.name || ''), 'vi');
  return (Number(b.doc.updatedAt) || b.index) - (Number(a.doc.updatedAt) || a.index);
}
function sortDocsList(list, mode) {
  if (!Array.isArray(list) || list.length <= 1 || mode === 'recent') return list;
  return list.map((doc, index) => ({ doc, index })).sort((a, b) => compareDocsBySortMode(a, b, mode)).map(item => item.doc);
}
export function isSelectableSource(doc) {
  return Boolean(doc?.notebookNote || doc?.textbookId || doc?.fullBookIndexed) || isReadableSource(doc);
}

const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Mặc định vào bàn soạn vẫn mở Mục lục; chỉ sang tab Nguồn khi giáo viên bấm tab hoặc "Chọn nguồn".
let sourceTab = true, noteId = null, noteExam = null, noteEditor = null, noteSaveTimer = 0, pendingFocus = '', editingPagesDocId = null;
let menuController = null, stampController = null, chatObserver = null, flushActiveNote = null, syncActivePanel = null;

const SUPPLEMENTARY_ORIGINS = new Set(['community', 'teacher_exam', 'matrix_template', 'yccd_index', 'note_export', 'web', 'youtube']);

export function isReadableSource(doc) {
  if (!doc) return false;
  if (doc.notebookNote) return Boolean(String(doc.text || '').trim());
  return documentPages(doc).some(page => String(page?.text || '').trim());
}

/** Nguồn chính = tệp/SGK/học liệu giáo viên nạp; nguồn bổ sung = đề cộng đồng, đề tham khảo, ma trận, ghi chú, link web. */
export function sourceGroupOf(doc) {
  const supplementary = Boolean(
    doc?.notebookNote || doc?.communityToken || doc?.sourceExamId ||
    SUPPLEMENTARY_ORIGINS.has(doc?.sourceOrigin) || doc?.catalogKind === 'yccd' ||
    ['youtube', 'web', 'link'].includes(doc?.sourceType)
  );
  return supplementary ? 'supplementary' : 'primary';
}

/** Phân biệt trực quan nhãn Mục lục SGK vs Tài liệu đính kèm (trích theo trang). */
export function sourceRoleBadgeInfo(doc) {
  const origin = classifySourceOrigin(doc, null, '');
  if (doc?.catalog && !doc?.personalLesson) {
    return { roleKey: 'sgk_catalog', label: 'Mục lục SGK', channel: origin.channel };
  }
  if (!doc?.notebookNote && sourceGroupOf(doc) === 'primary') {
    return { roleKey: 'attached_pages', label: 'Tài liệu đính kèm (trích theo trang)', channel: origin.channel };
  }
  if (doc?.notebookNote) {
    return { roleKey: 'note', label: 'Ghi chú nguồn', channel: origin.channel };
  }
  return { roleKey: origin.channel || 'supplementary', label: origin.label, channel: origin.channel };
}

function pageUnitLabels(doc) {
  if (doc?.catalog && !doc?.personalLesson) return { lower: 'bài', title: 'Bài' };
  if (doc?.kind === 'slides') return { lower: 'slide', title: 'Slide' };
  return { lower: 'trang', title: 'Trang' };
}

export function formatPageRangeCompact(numbers) {
  const sorted = [...new Set((Array.isArray(numbers) ? numbers : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  if (!sorted.length) return '';
  const parts = [];
  let start = sorted[0], end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      parts.push(start === end ? String(start) : `${start}–${end}`);
      start = end = sorted[i];
    }
  }
  parts.push(start === end ? String(start) : `${start}–${end}`);
  return parts.join(', ');
}

export function formatSourcePageScopeLabel(exam, doc) {
  const allPages = documentPages(doc);
  if (allPages.length <= 1) return '';
  const unit = pageUnitLabels(doc);
  const rawSel = exam?.assistantSourcePages?.[doc.id];
  if (!Array.isArray(rawSel) || !rawSel.length) {
    return `Tất cả ${allPages.length} ${unit.lower}`;
  }
  const active = selectedDocumentPages(exam, doc).map(p => Number(p.number)).filter(n => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  if (!active.length || active.length >= allPages.length) {
    return `Tất cả ${allPages.length} ${unit.lower}`;
  }
  return `${unit.title} ${formatPageRangeCompact(active)} / ${allPages.length}`;
}

export function parseSourcePageRange(rawText, doc) {
  const allPages = documentPages(doc);
  const validNumbers = allPages.map(p => Number(p.number)).filter(n => Number.isInteger(n) && n > 0);
  const validSet = new Set(validNumbers);
  const total = validNumbers.length || 1;
  const raw = String(rawText ?? '').trim();
  if (!raw || /^(?:tất\s*cả|tat\s*ca|all)$/i.test(raw)) {
    return { ok: true, pages: null };
  }
  const picked = new Set();
  const segments = raw.split(/[,;]+/).map(s => s.trim()).filter(Boolean);
  if (!segments.length) return { ok: true, pages: null };
  for (const seg of segments) {
    const clean = seg.replace(/^(?:tr\.?|trang|bài|bai|slide)\s*/i, '').trim();
    const rangeMatch = clean.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]), b = Number(rangeMatch[2]);
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (lo < 1 || hi > Math.max(...validNumbers, total)) {
        return { ok: false, error: `Nhập số trang hợp lệ từ 1 đến ${total} (ví dụ: 2-4, 7).` };
      }
      let added = false;
      for (let p = lo; p <= hi; p++) {
        if (validSet.has(p)) { picked.add(p); added = true; }
      }
      if (!added) return { ok: false, error: `Không tìm thấy trang trong khoảng ${lo}–${hi}.` };
      continue;
    }
    if (/^\d+$/.test(clean)) {
      const p = Number(clean);
      if (!validSet.has(p)) {
        return { ok: false, error: `Nhập số trang hợp lệ từ 1 đến ${total} (ví dụ: 2-4, 7).` };
      }
      picked.add(p);
      continue;
    }
    return { ok: false, error: 'Định dạng chưa đúng. Ví dụ hợp lệ: 2-4, 7.' };
  }
  const sorted = [...picked].sort((a, b) => a - b);
  if (!sorted.length || sorted.length >= validNumbers.length) {
    return { ok: true, pages: null };
  }
  return { ok: true, pages: sorted };
}

export function friendlySourceImportError(error) {
  const raw = String(error?.message || error || '').trim();
  if (!raw) return 'Không nhập được tài liệu vào đề lúc này. Vui lòng thử lại.';
  if (/(?:TypeError|ReferenceError|SyntaxError|DOMException|QuotaExceeded|Error:|at\s+\S+|HTTP\s+\d+|Failed to fetch)/i.test(raw)) {
    return 'Không nhập được tài liệu vào đề lúc này. Vui lòng kiểm tra lại tệp rồi thử lại.';
  }
  if (/Định dạng chưa hỗ trợ/i.test(raw)) {
    return 'Định dạng tệp chưa hỗ trợ. Vui lòng chọn tệp TXT, MD, PDF, PPTX hoặc ảnh.';
  }
  if (/(?:Tệp Excel|lớn hơn 15 MB|Không đọc được tệp)/i.test(raw)) {
    return raw;
  }
  return 'Không nhập được tài liệu vào đề lúc này. Vui lòng kiểm tra lại tệp rồi thử lại.';
}

export function selectedSourceSnapshot(exam) {
  const ids = new Set(Array.isArray(exam?.assistantSources) ? exam.assistantSources : []);
  return (Array.isArray(exam?.docs) ? exam.docs : []).filter(doc => ids.has(doc.id) && isReadableSource(doc)).map(doc => ({
    id: doc.id,
    name: String(doc.name || 'Nguồn'),
    version: Number(doc.version) || 1,
    kind: doc.notebookNote ? 'note' : String(doc.kind || 'text'),
    group: sourceGroupOf(doc),
    channel: classifySourceOrigin(doc, null, '').channel,
  }));
}

export function countSelectedSources(exam) { return selectedSourceSnapshot(exam).length; }

/** Phân giải mốc [1], [2] trong lượt trả lời chat về đúng tài liệu/trang/đoạn/phiên bản (ưu tiên m.citations rồi snapshot nguồn của lượt hỏi trước đó). */
export function resolveChatCitationEntry(exam, message, markerNumber, chatIndex = -1) {
  const n = Number(markerNumber);
  if (!exam || !Number.isInteger(n) || n < 1) return null;
  const docs = Array.isArray(exam.docs) ? exam.docs : [];
  const citations = Array.isArray(message?.citations) ? message.citations : [];
  const direct = citations.find(item => Number(item?.index) === n) || citations[n - 1] || null;
  if (direct) {
    const sourceId = String(direct.sourceId ?? direct.docId ?? direct.id ?? '');
    const doc = docs.find(d => d.id === sourceId) || null;
    const page = Number(direct.page ?? direct.locator?.index) || 1;
    const sourceVersion = Number(direct.sourceVersion ?? direct.version ?? doc?.version) || 1;
    const location = String(direct.section || direct.location || '').trim();
    const quote = String(direct.excerpt || direct.quote || '').trim() || String(documentPages(doc || { text: '' }).find(p => p.number === page)?.text || '').trim().slice(0, 220);
    const item = citationItemFromEvidence(exam, { sourceId, sourceVersion, locator: { kind: 'page', index: page }, location, quote }, { index: n - 1 });
    return { marker: n, item, sourceId, sourceVersion, page, location, quote };
  }
  // Nếu chưa có mảng citations có cấu trúc, lấy snapshot nguồn gắn với lượt hỏi trước đó hoặc nguồn đang chọn
  const chatList = Array.isArray(exam.chat) ? exam.chat : [];
  let turnSources = Array.isArray(message?.sources) && message.sources.length ? message.sources : null;
  if (!turnSources && chatIndex > 0) {
    for (let i = chatIndex - 1; i >= 0; i--) {
      if (chatList[i]?.role === 'user' && Array.isArray(chatList[i].sources) && chatList[i].sources.length) {
        turnSources = chatList[i].sources;
        break;
      }
    }
  }
  const pool = turnSources || selectedSourceSnapshot(exam);
  const ref = pool[n - 1] || null;
  const doc = ref ? docs.find(d => d.id === ref.id) || null : docs[n - 1] || null;
  if (!ref && !doc) return null;
  const sourceId = String(ref?.id || doc?.id || '');
  const sourceVersion = Number(ref?.version || doc?.version) || 1;
  const page = 1;
  const quote = doc ? String(documentPages(doc).find(p => p.number === page)?.text || doc.text || '').trim().slice(0, 220) : '';
  const item = citationItemFromEvidence(exam, { sourceId, sourceVersion, locator: { kind: 'page', index: page }, location: doc?.name || ref?.name || '', quote }, { index: n - 1 });
  return { marker: n, item, sourceId, sourceVersion, page, location: doc?.name || ref?.name || '', quote };
}

function buildMarkerButtonHTML(resolved, chatIndex) {
  const { marker, item, sourceId, sourceVersion, page, location, quote } = resolved;
  return `<button type="button" class="chat-citation-marker" data-action="chat-citation-jump" data-chat-index="${chatIndex}" data-marker="${marker}" data-doc="${escape(sourceId)}" data-page="${page}" data-version="${sourceVersion}" data-location="${escape(location)}" data-quote="${escape(String(quote || '').slice(0, 320))}" aria-haspopup="dialog" aria-expanded="false" aria-label="Mở trích dẫn [${marker}]: ${escape(item.title)}" title="${escape(item.statusLabel + ' · ' + item.title + ' · Bản v' + sourceVersion)}">[${marker}]</button>`;
}

/** Biến các mốc [1], [2] trong câu trả lời trợ lý thành nút bấm mở thẳng UI05 citation-popover.js. */
export function enhanceAssistantChatCitations(exam, root = typeof document !== 'undefined' ? document.querySelector('.assistant-body') : null) {
  if (!exam || !root || typeof document === 'undefined') return 0;
  const chatList = Array.isArray(exam.chat) ? exam.chat : [];
  const visibleChat = chatList.map((m, idx) => ({ m, idx })).filter(({ m, idx }) => !(idx === 0 && m.role === 'assistant' && /^(Đây là ví dụ Toán|Thầy cô đang mở ví dụ|Đề mới đã áp dụng|Đề mẫu Workshop)/.test(String(m.text || ''))));
  const nodes = [...root.querySelectorAll('.assistant-message:not(.is-consent):not(.streaming-reply)')];
  let decorated = 0;
  nodes.forEach((msgEl, domIdx) => {
    if (msgEl.dataset.ui07Decorated === '1') return;
    const entry = visibleChat[domIdx];
    const m = entry?.m;
    const chatIdx = entry?.idx ?? domIdx;
    msgEl.dataset.ui07Decorated = '1';
    if (!m) return;
    if (m.role === 'user') {
      if (Array.isArray(m.sources) && m.sources.length && !msgEl.querySelector('.chat-turn-sources')) {
        const names = m.sources.map(s => `${s.name} (v${s.version || 1})`).join(', ');
        const wrap = msgEl.querySelector(':scope > div') || msgEl;
        wrap.insertAdjacentHTML('beforeend', `<div class="chat-turn-sources" data-turn-sources-count="${m.sources.length}">Nguồn lượt này (${m.sources.length}): ${escape(names)}</div>`);
      }
      return;
    }
    const contentHost = msgEl.querySelector(':scope > div') || msgEl;
    const walker = document.createTreeWalker(contentHost, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (!/\[\d{1,2}\]/.test(node.nodeValue || '')) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest('button,a,code,pre,.katex,.chat-msg-tools')) continue;
      textNodes.push(node);
    }
    const placedMarkers = new Set();
    for (const textNode of textNodes) {
      const raw = textNode.nodeValue || '';
      const frag = document.createDocumentFragment();
      let last = 0, matchedAny = false;
      for (const match of raw.matchAll(/\[(\d{1,2})\]/g)) {
        const num = Number(match[1]);
        const resolved = resolveChatCitationEntry(exam, m, num, chatIdx);
        if (!resolved) continue;
        matchedAny = true;
        placedMarkers.add(num);
        if (match.index > last) frag.append(document.createTextNode(raw.slice(last, match.index)));
        const span = document.createElement('span');
        span.innerHTML = buildMarkerButtonHTML(resolved, chatIdx);
        if (span.firstElementChild) frag.append(span.firstElementChild);
        last = match.index + match[0].length;
        decorated++;
      }
      if (matchedAny) {
        if (last < raw.length) frag.append(document.createTextNode(raw.slice(last)));
        textNode.replaceWith(frag);
      }
    }
    if (Array.isArray(m.citations) && m.citations.length) {
      const extra = m.citations.map((cit, i) => Number(cit?.index) || i + 1).filter(n => !placedMarkers.has(n)).map(n => resolveChatCitationEntry(exam, m, n, chatIdx)).filter(Boolean);
      if (extra.length) {
        const bar = document.createElement('div');
        bar.className = 'chat-turn-sources';
        bar.innerHTML = `Nguồn trích dẫn: ${extra.map(r => buildMarkerButtonHTML(r, chatIdx)).join(' ')}`;
        contentHost.append(bar);
        decorated += extra.length;
      }
    }
  });
  return decorated;
}

function observeAssistantChatCitations(c) {
  chatObserver?.disconnect?.();
  chatObserver = null;
  const body = document.querySelector('.assistant-body');
  if (!body) return;
  enhanceAssistantChatCitations(c.exam(), body);
  if (typeof MutationObserver === 'function') {
    chatObserver = new MutationObserver(() => {
      const cur = c.exam?.();
      if (cur && body.isConnected) enhanceAssistantChatCitations(cur, body);
    });
    chatObserver.observe(body, { childList: true, subtree: false });
  }
}

export function chatSourceCounterHTML(exam, actionButton) {
  const snapshot = selectedSourceSnapshot(exam);
  const count = snapshot.length;
  const fullNames = snapshot.map(item => `${item.name} (v${item.version})`).join(', ');
  const label = count
    ? `Đang dùng <b data-notebook-chat-number>${count}</b> nguồn cho lượt hỏi`
    : 'Chưa chọn nguồn nào cho lượt hỏi';
  return `<div class="notebook-chat-count" role="status" aria-live="polite" data-notebook-chat-count data-count="${count}" data-exam-id="${escape(exam?.id || '')}" title="${escape(fullNames || label)}"><span class="notebook-chat-label">${label}</span>${actionButton('notebook-choose-source', count ? 'Đổi nguồn' : 'Chọn nguồn', 'class="tiny-btn notebook-choose-btn"')}</div>`;
}

function noteToolbarIcon(id, label, c) {
  if (id === 'undo' || id === 'redo') return c.icon(id);
  if (id === 'bold') return '<b>B</b>';
  if (id === 'italic') return '<i>I</i>';
  const paths = {
    bulletList: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
    orderedList: 'M10 6h11M10 12h11M10 18h11M3 3h1v5M3 8h3M3 12c0-2 3-2 3 0 0 1-3 2-3 4h3M3 19h2l-1 1c3 0 2 3-1 2',
    codeBlock: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 8l-4 4 4 4M15 8l4 4-4 4',
  };
  return paths[id] ? `<svg class="note-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id]}"/></svg>` : label;
}

function newId(prefix) { return globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`; }

export function renderSourceRowHTML(doc,selected,exam=null,editingId=null){
 const readable=isReadableSource(doc);
 const selectable=isSelectableSource(doc);
 const role=sourceRoleBadgeInfo(doc);
 const typeIcon=sourceTypeIcon(doc);
 const open=doc.notebookNote
  ?`<button type="button" class="notebook-source-open" data-note-open data-doc="${escape(doc.id)}" title="${escape(doc.name)}">${typeIcon} <span class="notebook-source-name">${escape(doc.name)}</span></button>`
  :`<button type="button" class="notebook-source-open" data-action="source" data-doc="${escape(doc.id)}" title="Mở xem nguồn: ${escape(doc.name)}">${typeIcon} <span class="notebook-source-name">${escape(doc.name)}</span></button>`;
 const hint=readable?'':(doc.notebookNote?' (ghi chú trống nên chưa dùng làm nguồn được)':(doc.textbookId||doc.fullBookIndexed)?' (đang chờ đọc tài liệu tự động)':' (chưa có chữ để dùng làm nguồn)');
 const allPages=documentPages(doc);
 const pageScopeLabel=formatSourcePageScopeLabel(exam,doc);
 const rawSel=Array.isArray(exam?.assistantSourcePages?.[doc.id])?exam.assistantSourcePages[doc.id]:null;
 const isFiltered=Boolean(rawSel&&rawSel.length&&rawSel.length<allPages.length);
 const isEditing=Boolean(editingId&&editingId===doc.id&&allPages.length>1);
 const prefill=isFiltered?formatPageRangeCompact(rawSel).replace(/–/g,'-'):'';
 const pagesChipHTML='';
 const pagesMenuHTML=allPages.length>1
  ?`<button type="button" data-source-page-toggle="${escape(doc.id)}" aria-expanded="${isEditing}" title="Chọn phạm vi trang"><span>${escape(pageScopeLabel)}</span></button>`:'';
 const pageEditorHTML=isEditing
  ?`<form class="notebook-page-editor" data-source-page-form="${escape(doc.id)}">
   <input type="text" class="notebook-page-input" data-source-page-input="${escape(doc.id)}" value="${escape(prefill)}" placeholder="Ví dụ: 2-4, 7" aria-label="Phạm vi trang cho ${escape(doc.name)}">
   <div class="notebook-page-editor-actions">
    <button type="submit" class="tiny-btn primary" data-source-page-apply="${escape(doc.id)}">Áp dụng</button>
    <button type="button" class="tiny-btn" data-source-page-reset="${escape(doc.id)}">Tất cả trang</button>
    <button type="button" class="tiny-btn" data-source-page-cancel="${escape(doc.id)}">Hủy</button>
   </div>
   <p class="notebook-page-error" data-source-page-error role="alert" hidden></p>
  </form>`
  :'';
 return `<div class="notebook-source-row${['queued','processing','paused'].includes(doc.autoRead?.status)?' is-reading-source':''}" aria-busy="${['queued','processing','paused'].includes(doc.autoRead?.status)}" data-source-row="${escape(doc.id)}" data-source-version="${Number(doc.version)||1}" title="${escape(automaticReadLabel(doc.autoRead))}" data-source-role="${escape(role.roleKey)}">
  <div class="notebook-source-top">
   <label class="notebook-checkbox-hitbox"><input type="checkbox" data-note-source="${escape(doc.id)}" aria-label="Dùng làm nguồn cho trợ lý: ${escape(doc.name)}${escape(hint)}" ${selected.has(doc.id)?'checked':''} ${selectable?'':'disabled'}></label>
   ${open}
  </div>
  <div class="notebook-source-meta">
   <span class="notebook-source-badge" data-channel="${escape(role.channel)}" data-source-role="${escape(role.roleKey)}">${escape(role.label)}</span>
   <details class="notebook-source-menu"><summary aria-label="Thao tác ${escape(doc.name)}">⋮</summary><div>
    <button type="button" data-source-delete="${escape(doc.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg><span>Xóa ${doc.notebookNote?'ghi chú':'nguồn'}</span></button>
    <button type="button" data-source-rename="${escape(doc.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 16 16 4l4 4L8 20H4zM13 7l4 4"/></svg><span>Đổi tên ${doc.notebookNote?'ghi chú':'nguồn'}</span></button>
    ${pagesMenuHTML}
    ${doc.notebookNote?`<button type="button" data-note-export="${escape(doc.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6v20h14V8zM14 2v6h6M9 13h8M9 17h8"/></svg><span>Xuất sang tài liệu</span></button>`:''}
   </div></details>
  </div>
  ${doc.autoRead?`<p class="notebook-source-read-state" data-source-read-state role="status">${escape(automaticReadLabel(doc.autoRead))}</p>`:''}
  ${pagesChipHTML}
  ${pageEditorHTML}
 </div>`;
}

function groupHTML(kind, title, docs, selected, exam, editingId) {
  if (!docs.length) return '';
  const picked = docs.filter(doc => selected.has(doc.id) && isSelectableSource(doc)).length;
  return `<section class="notebook-group" data-source-group-kind="${kind}" aria-label="${title}">${docs.map(doc => renderSourceRowHTML(doc, selected, exam, editingId)).join('')}</section>`;
}

function closeNote({ flush = true } = {}) {
  if (flush) {
    const pending = flushActiveNote;
    flushActiveNote = null;
    pending?.();
  } else {
    flushActiveNote = null;
  }
  clearTimeout(noteSaveTimer);
  noteSaveTimer = 0;
  noteEditor?.destroy?.();
  noteEditor = null;
  document.querySelector('.notebook-note')?.remove();
}

// Đóng editor và lưu phần đang gõ, giữ nguyên danh sách nguồn khi mở hộp sao lưu.
export function closeActiveNotebookNote() {
  closeNote();
  noteId = null;
}

export function refreshNotebookSelection() {
  syncActivePanel?.();
}

export function unmountNotebookPanel() {
  closeNote();
  menuController?.abort(); menuController = null;
  stampController?.abort(); stampController = null;
  chatObserver?.disconnect(); chatObserver = null;
  document.querySelector('.sidebar .notebook-sources')?.remove();
  document.querySelector('.sidebar .tabs [data-notebook-tab]')?.remove();
  noteId = null; noteExam = null; editingPagesDocId = null; syncActivePanel = null;
}

/** Mở tab Nguồn ở cột trái (hiện lại cột trái nếu đang thu gọn). */
export function openNotebookSourceTab(c) {
  sourceTab = true;
  setStudioTabActive(false);
  closeStudioViewer();
  const workspace = document.querySelector('.workspace'), sidebar = document.querySelector('.sidebar');
  const collapsed = workspace?.classList.contains('outline-collapsed') || (typeof innerWidth === 'number' && innerWidth <= 1270 && !sidebar?.classList.contains('open'));
  if (collapsed) c.act?.('toggle-left');
  const tabs = sidebar?.querySelector('.tabs'), panel = sidebar?.querySelector('.notebook-sources'), content = sidebar?.querySelector('.side-content'), studioPanel = sidebar?.querySelector('.studio-panel');
  if (panel && content) {
    panel.hidden = false; content.hidden = true;
    if (studioPanel) studioPanel.hidden = true;
    const toggle = tabs?.querySelector('[data-notebook-tab]');
    toggle?.classList.add('active'); toggle?.setAttribute('aria-pressed', 'true');
    const studioToggle = tabs?.querySelector('[data-studio-tab]');
    if (studioToggle) { studioToggle.classList.remove('active'); studioToggle.setAttribute('aria-pressed', 'false'); }
    tabs?.querySelectorAll('[data-action="tab"]').forEach(n => n.classList.remove('active'));
    (panel.querySelector('[data-note-source]:not(:disabled)') || panel.querySelector('button'))?.focus?.({ preventScroll: true });
  }
}

/** Ghi ID + phiên bản các nguồn đang chọn vào từng lượt hỏi của giáo viên để lượt cũ giữ nguyên tham chiếu gốc. */
function watchChatTurns(c) {
  stampController?.abort();
  stampController = new AbortController();
  document.addEventListener('submit', event => {
    if (event.target?.id !== 'chat-form') return;
    const exam = c.exam?.();
    const text = document.querySelector('#chat-input')?.value?.trim();
    if (!exam || !text) return;
    const examId = exam.id, snapshot = selectedSourceSnapshot(exam);
    let tries = 0;
    const attempt = () => {
      const current = c.exam?.();
      if (!current || current.id !== examId) return;
      for (let i = (current.chat || []).length - 1; i >= 0; i--) {
        const message = current.chat[i];
        if (message.role !== 'user' || message.text !== text) continue;
        if (!Array.isArray(message.sources)) { message.sources = snapshot; c.persist?.(); }
        return;
      }
      if (++tries < 8) setTimeout(attempt, tries < 3 ? 30 : 250);
    };
    setTimeout(attempt, 0);
  }, { capture: true, signal: stampController.signal });
}

function confirmDeleteSource(c, doc) {
  const examId = c.exam().id;
  c.modal(`Xóa ${escape(doc.name || 'nguồn này')}?`, `<div class="source-delete-confirm"><p>Nguồn này sẽ bị xóa khỏi danh sách nguồn của đề. Các câu hỏi và nội dung bạn đã tạo từ nguồn này vẫn được giữ lại.</p><div class="source-delete-actions modal-foot"><button type="button" data-source-delete-cancel>Hủy</button><button type="button" class="danger" data-source-delete-confirm>Xóa</button></div></div>`);
  document.querySelector('[data-source-delete-cancel]').onclick = () => c.act('close');
  document.querySelector('[data-source-delete-confirm]').onclick = event => {
    event.currentTarget.disabled = true;
    if (c.exam().id !== examId) { c.act('close'); c.toast('Đề đang mở đã đổi. Chưa xóa nguồn.'); return; }
    if (noteId === doc.id) { closeNote(); noteId = null; }
    const nextDocId = c.exam().docs.find((d, idx, arr) => arr[idx - 1]?.id === doc.id)?.id || c.exam().docs.find(d => d.id !== doc.id)?.id || '';
    const focusSel = nextDocId
      ? `[data-source-row="${CSS.escape(nextDocId)}"] .notebook-source-menu > summary`
      : '.notebook-empty-actions [data-action="lesson-sources"], .notebook-empty-actions [data-action="import-doc"], [data-action="import-notebook-source"]';
    pendingFocus = focusSel;
    document.getElementById('dialog')?.addEventListener('close', () => {
      const el = document.querySelector(`.sidebar ${focusSel}`) || document.querySelector('.sidebar [data-action="import-notebook-source"]');
      el?.focus?.({ preventScroll: true });
    }, { once: true });
    c.act('close');
    const sourceScroll = document.querySelector('.notebook-sources')?.scrollTop || 0;
    c.change(doc.notebookNote ? 'Xóa ghi chú' : 'Xóa nguồn học liệu', ex => {
      ex.docs = ex.docs.filter(d => d.id !== doc.id);
      ex.assistantSources = (ex.assistantSources || []).filter(id => id !== doc.id);
      if (!ex.assistantSources.length) ex.sourceSendConsent = false;
      if (ex.assistantSourcePages) delete ex.assistantSourcePages[doc.id];
    }, {renderPage:'none'});
    c.refreshInline?.();
    mountNotebookPanel(c);
    const sourcePanel = document.querySelector('.notebook-sources');
    if (sourcePanel) sourcePanel.scrollTop = sourceScroll;
  };
  document.querySelector('[data-source-delete-cancel]').focus({preventScroll:true});
}

export function mountNotebookPanel(c) {
  const side = document.querySelector('.sidebar'), tabs = side?.querySelector('.tabs'), content = side?.querySelector('.side-content');
  if (!tabs || !content) return;
  side.querySelector('.notebook-sources')?.remove();
  tabs.querySelector('[data-notebook-tab]')?.remove();
  menuController?.abort();
  menuController = new AbortController();
  watchChatTurns(c);
  observeAssistantChatCitations(c);
  const e = c.exam();
  if (noteExam !== e.id) { closeNote(); noteId = null; editingPagesDocId = null; noteExam = e.id; }
  const selected = new Set(Array.isArray(e.assistantSources) ? e.assistantSources : []);
  const docs = Array.isArray(e.docs) ? e.docs : [];
  const eligible = docs.filter(isSelectableSource);
  const usedCount = eligible.filter(doc => selected.has(doc.id)).length;
  const primary = sortDocsList(docs.filter(doc => !doc.notebookNote), sortMode);
  const supplementary = sortDocsList(docs.filter(doc => doc.notebookNote), sortMode);

  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.dataset.notebookTab = '';
  toggle.innerHTML = `Nguồn <span class="notebook-tab-count" data-notebook-tab-count>${usedCount}</span>`;
  toggle.setAttribute('aria-label', `Nguồn học liệu, đang dùng ${usedCount} nguồn`);
  tabs.append(toggle);

  const panel = document.createElement('section');
  panel.className = 'notebook-sources';
  panel.setAttribute('aria-label', 'Nguồn học liệu');
  panel.dataset.examId = e.id;
  content.before(panel);
  panel.innerHTML = `<div class="notebook-summary" role="status" aria-live="polite" data-notebook-count data-used="${usedCount}" data-total="${eligible.length}"><span>${usedCount ? `Đang dùng <b>${usedCount}</b>/${eligible.length} nguồn` : 'Chưa chọn nguồn nào'}</span>${`<button type="button" class="tiny-btn notebook-choose-btn" data-action="assistant-sources"${docs.length ? '' : ' hidden'} aria-label="Quản lý nguồn cho trợ lý">Quản lý nguồn</button>`}</div>
 <div class="notebook-actions"><button type="button" data-action="import-notebook-source">＋ Thêm nguồn</button><button type="button" data-note-new>＋ Tạo ghi chú</button></div>
 <div class="notebook-drop"${docs.length ? ' hidden' : ''} tabindex="0" role="button" aria-label="Thêm hoặc thả tài liệu">Kéo và thả tài liệu vào đây<small>PDF, Word, PowerPoint, TXT, ảnh</small></div>
 <div class="notebook-source-tools" ${docs.length?'':'hidden'}><details class="notebook-sort"><summary aria-label="Phân loại nguồn" title="Phân loại nguồn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h5"/></svg></summary><div class="notebook-sort-menu" role="group" aria-label="Thứ tự nguồn">${[['recent','Gần đây'],['title','Tiêu đề'],['type','Loại']].map(([id,label])=>`<button type="button" data-note-sort="${id}" aria-pressed="${sortMode===id}"><span>${label}</span><span aria-hidden="true">${sortMode===id?'✓':''}</span></button>`).join('')}</div></details><label class="notebook-select-all">Chọn tất cả <span class="notebook-checkbox-hitbox"><input type="checkbox" data-note-all ${eligible.length&&usedCount===eligible.length?'checked':''} ${eligible.length?'':'disabled'}></span></label><button type="button" data-note-select-all hidden>Chọn tất cả</button><button type="button" data-note-clear-all hidden>Bỏ chọn</button></div>
 <div class="notebook-source-list">${docs.length ? `${supplementary.length ? `<details class="notebook-notes-group" open><summary><span>Ghi chú</span><input type="checkbox" data-note-group aria-label="Chọn tất cả ghi chú" ${supplementary.filter(isSelectableSource).length && supplementary.filter(isSelectableSource).every(doc=>selected.has(doc.id)) ? 'checked' : ''}></summary>${groupHTML('supplementary', 'Ghi chú', supplementary, selected, e, editingPagesDocId)}</details>` : ''}${groupHTML('primary', 'Tài liệu', primary, selected, e, editingPagesDocId)}` : '<div class="notebook-empty" data-notebook-empty><p>Đề này chưa có nguồn nào.</p><div class="notebook-empty-actions"><button type="button" data-action="lesson-sources">Chọn bài SGK</button><button type="button" data-action="import-doc">Tải tài liệu</button></div></div>'}</div>`;
  mountSourceSearch(panel, c);

  const sync = () => {
    panel.hidden = !sourceTab;
    content.hidden = sourceTab || isStudioTabActive();
    toggle.classList.toggle('active', sourceTab);
    toggle.setAttribute('aria-pressed', String(sourceTab));
    if (sourceTab) tabs.querySelectorAll('[data-action="tab"]').forEach(n => n.classList.remove('active'));
  };
  const studioMount = mountStudioPanel(c, {
    onActivateStudio: () => { sourceTab = false; sync(); },
    onChooseSources: () => openNotebookSourceTab(c),
  });
  toggle.onclick = () => { sourceTab = true; setStudioTabActive(false); closeStudioViewer(); studioMount?.sync(); sync(); };
  tabs.addEventListener('click', event => { if (event.target.closest('[data-action="tab"]')) { sourceTab = false; setStudioTabActive(false); closeStudioViewer(); studioMount?.sync(); sync(); } }, { signal: menuController.signal });

  const commit = (label, mutator, focusId = '') => {
    const scroll = panel.scrollTop;
    pendingFocus = focusId;
    c.change(label, mutator, {renderPage:'none'});
    c.refreshInline?.();
    mountNotebookPanel(c);
    const nextPanel = document.querySelector('.notebook-sources');
    if (nextPanel) nextPanel.scrollTop = scroll;
  };
  const syncSelection = () => {
    const current = c.exam();
    const currentDocs = Array.isArray(current?.docs) ? current.docs : [];
    const docsById = new Map(currentDocs.map(doc => [doc.id, doc]));
    const ids = new Set(Array.isArray(current?.assistantSources) ? current.assistantSources : []);
    const currentEligible = currentDocs.filter(isSelectableSource);
    const picked = currentEligible.filter(doc => ids.has(doc.id)).length;
    panel.querySelectorAll('[data-note-source]').forEach(input => {
      const doc = docsById.get(input.dataset.noteSource);
      const readable = isReadableSource(doc);
      const checked = isSelectableSource(doc) && ids.has(input.dataset.noteSource);
      if (input.checked !== checked) input.checked = checked;
      const disabled = !isSelectableSource(doc);
      if (input.disabled !== disabled) input.disabled = disabled;
      const rowEl = panel.querySelector(`[data-source-row="${CSS.escape(input.dataset.noteSource)}"]`);
      if (doc && rowEl) {
        rowEl.dataset.sourceVersion = String(Number(doc.version) || 1);
        const openBtn = rowEl.querySelector('.notebook-source-open[data-note-open]');
        if (openBtn) {
          openBtn.title = doc.name || '';
          const nameEl = openBtn.querySelector('.notebook-source-name');
          if (nameEl) nameEl.textContent = doc.name || '';
        }
        const hintText = readable ? '' : (doc.notebookNote ? ' (ghi chú trống nên chưa dùng làm nguồn được)' : ' (chưa có chữ để dùng làm nguồn)');
        input.setAttribute('aria-label', `Dùng làm nguồn cho trợ lý: ${doc.name || ''}${hintText}`);
      }
    });
    const notesAll = panel.querySelector('[data-note-group]');
    if (notesAll) {
      const notes = currentEligible.filter(doc=>doc.notebookNote), count = notes.filter(doc=>ids.has(doc.id)).length;
      notesAll.checked = notes.length > 0 && count === notes.length; notesAll.indeterminate = count > 0 && count < notes.length; notesAll.disabled = !notes.length;
    }
    const all = panel.querySelector('[data-note-all]');
    if (all) { all.checked = currentEligible.length > 0 && picked === currentEligible.length; all.indeterminate = picked > 0 && picked < currentEligible.length; all.disabled = !currentEligible.length; }
    const selectAllBtn = panel.querySelector('[data-note-select-all]');
    if (selectAllBtn) selectAllBtn.disabled = !(currentEligible.length && picked < currentEligible.length);
    const clearAllBtn = panel.querySelector('[data-note-clear-all]');
    if (clearAllBtn) clearAllBtn.disabled = !picked;
    for (const kind of ['primary', 'supplementary']) {
      const groupEl = panel.querySelector(`.notebook-group[data-source-group-kind="${kind}"]`);
      if (!groupEl) continue;
      const groupDocs = currentDocs.filter(doc => sourceGroupOf(doc) === kind);
      const groupPicked = groupDocs.filter(doc => ids.has(doc.id) && isReadableSource(doc)).length;
      const countEl = groupEl.querySelector('.notebook-group-count');
      if (countEl) countEl.textContent = `${groupPicked}/${groupDocs.length}`;
    }
    const summary = panel.querySelector('[data-notebook-count]');
    if (summary) {
      summary.dataset.used = String(picked);
      summary.dataset.total = String(currentEligible.length);
      const span = summary.querySelector('span');
      if (span) span.innerHTML = picked ? `Đang dùng <b>${picked}</b>/${currentEligible.length} nguồn` : 'Chưa chọn nguồn nào';
      const choose = summary.querySelector('[data-action="lesson-sources"]');
      if (choose) choose.hidden = Boolean(picked) || !currentDocs.length;
    }
    const tabCount = toggle.querySelector('[data-notebook-tab-count]');
    if (tabCount) tabCount.textContent = String(picked);
    toggle.setAttribute('aria-label', `Nguồn học liệu, đang dùng ${picked} nguồn`);
    const snapshot = selectedSourceSnapshot(current);
    syncComposeSourceSummary(current);
    document.querySelectorAll('[data-notebook-chat-count], .notebook-chat-count, .notebook-chat-counter').forEach(counter => {
      if (counter.dataset.examId && counter.dataset.examId !== current.id) return;
      counter.dataset.count = String(snapshot.length);
      counter.title = snapshot.map(item => `${item.name} (v${item.version})`).join(', ') || 'Chưa chọn nguồn nào cho lượt hỏi';
      const label = counter.querySelector('.notebook-chat-label');
      if (label) label.innerHTML = snapshot.length ? `Đang dùng <b data-notebook-chat-number>${snapshot.length}</b> nguồn cho lượt hỏi` : 'Chưa chọn nguồn nào cho lượt hỏi';
      const chooseBtn = counter.querySelector('[data-action="notebook-choose-source"]');
      if (chooseBtn) chooseBtn.textContent = snapshot.length ? 'Đổi nguồn' : 'Chọn nguồn';
    });

  };
  syncActivePanel = syncSelection;
  document.addEventListener('source-read-finished',syncSelection,{signal:menuController.signal});
  let selectionFrame = 0, selectionTimer = 0;
  const selectionController = menuController;
  const scheduleSelection = () => {
    if (selectionFrame || selectionTimer) return;
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = 0;
      selectionTimer = setTimeout(() => {
        selectionTimer = 0;
        if (selectionController.signal.aborted || c.exam()?.id !== e.id) return;
        syncSelection();
        document.dispatchEvent(new CustomEvent('source-selection-changed'));
      }, 0);
    });
  };
  selectionController.signal.addEventListener('abort', () => {
    cancelAnimationFrame(selectionFrame); clearTimeout(selectionTimer);
  }, {once:true});
  const commitSelection = (label, mutator) => {
    c.change(label, mutator, {renderPage:'none',sourceSelectionOnly:true});
    scheduleSelection();
  };
  panel.querySelectorAll('[data-note-source]').forEach(input => {
    input.onchange = () => commitSelection('Đổi nguồn học liệu', ex => {
      const set = new Set(ex.assistantSources || []);
      const id = input.dataset.noteSource;
      if (input.checked) set.add(id); else { set.delete(id); if (ex.assistantSourcePages) delete ex.assistantSourcePages[id]; }
      ex.assistantSources = [...set];
      if (!ex.assistantSources.length) ex.sourceSendConsent = false;
    });
  });
  panel.querySelector('[data-note-select-all]').onclick = () => {
    const wasFocused = document.activeElement === panel.querySelector('[data-note-select-all]');
    commitSelection('Chọn tất cả nguồn học liệu', ex => {
      ex.assistantSources = ex.docs.filter(isSelectableSource).map(doc => doc.id);
    });
    if (wasFocused) panel.querySelector('[data-note-clear-all]')?.focus?.({ preventScroll: true });
  };
  panel.querySelector('[data-note-clear-all]').onclick = () => {
    const wasFocused = document.activeElement === panel.querySelector('[data-note-clear-all]');
    commitSelection('Bỏ chọn nguồn học liệu', ex => {
      ex.assistantSources = []; ex.assistantSourcePages = {}; ex.sourceSendConsent = false;
    });
    if (wasFocused) panel.querySelector('[data-note-select-all]')?.focus?.({ preventScroll: true });
  };
  panel.querySelectorAll('[data-source-rename]').forEach(button => button.onclick = () => {
    const doc = c.exam().docs.find(d => d.id === button.dataset.sourceRename);
    if (!doc) return;
    const name = prompt('Tên mới của nguồn', doc.name);
    if (!name?.trim()) return;
    commit('Đổi tên nguồn', ex => { const d = ex.docs.find(x => x.id === doc.id); if (!d) return; d.name = name.trim().slice(0, 300); d.updatedAt = Date.now(); d.version = (d.version || 1) + 1; });
  });
 panel.querySelectorAll('[data-source-delete]').forEach(button=>button.onclick=()=>{const doc=c.exam().docs.find(d=>d.id===button.dataset.sourceDelete);if(doc)confirmDeleteSource(c,doc);});
 panel.querySelectorAll('[data-note-export]').forEach(button=>button.onclick=()=>{const doc=c.exam().docs.find(d=>d.id===button.dataset.noteExport);if(!doc)return;c.change('Xuất ghi chú sang tài liệu',ex=>{const text=String(doc.text||'');ex.docs.push({...structuredClone(doc),id:newId('note-export'),name:doc.name+' — Tài liệu',notebookNote:false,kind:'text',sourceOrigin:'note_export',text,pages:[{number:1,text}],version:1});});});
 panel.querySelectorAll('[data-note-sort]').forEach(button=>button.onclick=()=>{
  sortMode=button.dataset.noteSort;
  try { getSortStorage()?.setItem?.(SORT_STORAGE_KEY, sortMode); } catch {}
  const list=panel.querySelector('.notebook-source-list');
  const docsById=new Map((c.exam().docs||[]).map((doc,index)=>[doc.id,{doc,index}]));
  list.querySelectorAll('.notebook-group').forEach(group=>{
   const rows=[...group.querySelectorAll(':scope > [data-source-row]')];
   rows.sort((ra,rb)=>{
    const a=docsById.get(ra.dataset.sourceRow), b=docsById.get(rb.dataset.sourceRow);
    if(!a||!b)return 0;
    return compareDocsBySortMode(a,b,sortMode);
   });
   for(const row of rows)group.append(row);
  });
  panel.querySelectorAll('[data-note-sort]').forEach(option=>{
   const active=option.dataset.noteSort===sortMode;
   option.setAttribute('aria-pressed',String(active));
   option.lastElementChild.textContent=active?'✓':'';
  });
  const sortMenu=button.closest('details.notebook-sort');
  if(sortMenu)sortMenu.open=false;
 });
 const all=panel.querySelector('[data-note-all]');if(all){all.indeterminate=usedCount>0&&usedCount<eligible.length;all.onchange=()=>commitSelection('Đổi lựa chọn toàn bộ nguồn',ex=>{ex.assistantSources=all.checked?ex.docs.filter(isSelectableSource).map(d=>d.id):[];if(!all.checked){ex.assistantSourcePages={};ex.sourceSendConsent=false;}});}

  const notesAll = panel.querySelector('[data-note-group]');
  if (notesAll) {
    notesAll.onclick = event => event.stopPropagation();
    notesAll.onchange = () => commitSelection('Đổi lựa chọn ghi chú', ex => {
      const ids = new Set(ex.assistantSources || []);
      ex.docs.filter(doc=>doc.notebookNote && isSelectableSource(doc)).forEach(doc=>notesAll.checked ? ids.add(doc.id) : ids.delete(doc.id));
      ex.assistantSources = [...ids]; if (!ids.size) ex.sourceSendConsent = false;
    });
  }
  panel.querySelectorAll('[data-source-page-toggle]').forEach(button => button.onclick = () => {
    const id = button.dataset.sourcePageToggle;
    editingPagesDocId = editingPagesDocId === id ? null : id;
    pendingFocus = editingPagesDocId ? `[data-source-page-input="${CSS.escape(id)}"]` : `[data-source-page-toggle="${CSS.escape(id)}"]`;
    mountNotebookPanel(c);
  });
  panel.querySelectorAll('[data-source-page-form]').forEach(form => {
    const id = form.dataset.sourcePageForm;
    const input = form.querySelector('[data-source-page-input]');
    const errEl = form.querySelector('[data-source-page-error]');
    form.onsubmit = event => {
      event.preventDefault();
      const doc = c.exam().docs.find(d => d.id === id);
      if (!doc) return;
      const parsed = parseSourcePageRange(input?.value || '', doc);
      if (!parsed.ok) {
        if (errEl) { errEl.textContent = parsed.error; errEl.hidden = false; }
        input?.focus();
        return;
      }
      editingPagesDocId = null;
      commit('Chọn phạm vi trang nguồn', ex => {
        if (parsed.pages === null) {
          if (ex.assistantSourcePages) delete ex.assistantSourcePages[id];
        } else {
          ex.assistantSourcePages ??= {};
          ex.assistantSourcePages[id] = parsed.pages;
          if (isReadableSource(doc) && !(ex.assistantSources || []).includes(id)) {
            ex.assistantSources = [...(ex.assistantSources || []), id];
          }
        }
      }, `[data-source-page-toggle="${CSS.escape(id)}"]`);
    };
    input?.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        editingPagesDocId = null;
        pendingFocus = `[data-source-page-toggle="${CSS.escape(id)}"]`;
        mountNotebookPanel(c);
      }
    });
  });
  panel.querySelectorAll('[data-source-page-reset]').forEach(button => button.onclick = () => {
    const id = button.dataset.sourcePageReset;
    editingPagesDocId = null;
    commit('Đặt lại phạm vi toàn bộ trang nguồn', ex => {
      if (ex.assistantSourcePages) delete ex.assistantSourcePages[id];
    }, `[data-source-page-toggle="${CSS.escape(id)}"]`);
  });
  panel.querySelectorAll('[data-source-page-cancel]').forEach(button => button.onclick = () => {
    const id = button.dataset.sourcePageCancel;
    editingPagesDocId = null;
    pendingFocus = `[data-source-page-toggle="${CSS.escape(id)}"]`;
    mountNotebookPanel(c);
  });
  const drop = panel.querySelector('.notebook-drop');
  drop.onclick = () => c.act('import-doc');
  drop.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); c.act('import-doc'); } };
  panel.ondragover = event => { event.preventDefault(); drop.classList.add('drag-over'); };
  panel.ondragleave = event => { if (!panel.contains(event.relatedTarget)) drop.classList.remove('drag-over'); };
  panel.ondrop = async event => {
    event.preventDefault(); drop.classList.remove('drag-over');
    for (const file of [...event.dataTransfer.files]) {
      try { await c.importDroppedFile(file); } catch (error) { c.toast(friendlySourceImportError(error)); }
    }
  };
  panel.querySelector('[data-note-new]').onclick = () => {
    const id = newId('note');
    noteId = id;
    commit('Tạo ghi chú', ex => { ex.docs.push({ id, name: 'Ghi chú mới', kind: 'text', text: '', pages: [{ number: 1, text: '' }], notebookNote: true, version: 1, updatedAt: Date.now() }); });
  };
  panel.querySelectorAll('[data-note-open]').forEach(button => button.onclick = () => { noteId = button.dataset.doc; openNote(c); });

  sync();
  if (noteId) openNote(c);
  if (pendingFocus) {
    const ok = el => !el.disabled && !el.hidden && !el.closest('[hidden]');
    const target = [...panel.querySelectorAll(pendingFocus)].find(ok) || [...panel.querySelectorAll('button')].find(ok);
    pendingFocus = '';
    if (target) target.focus({ preventScroll: true });
  }
}

function openNote(c) {
  closeNote();
  const e = c.exam?.(), doc = e?.docs?.find(d => d.id === noteId);
  if (!doc) { noteId = null; return; }
  const targetExamId = e.id, targetDocId = doc.id;
  const shell = document.createElement('aside');
  shell.className = 'notebook-note';
  shell.setAttribute('aria-label', 'Soạn ghi chú');
  shell.innerHTML = `<header><b>Ghi chú</b><button type="button" data-note-close aria-label="Đóng ghi chú">×</button></header><div class="notebook-note-title-row"><input class="notebook-note-title" aria-label="Tên ghi chú" maxlength="300" value="${escape(doc.name)}"><span data-note-saving role="status" aria-live="polite"></span><button type="button" class="notebook-note-delete" data-note-delete aria-label="Xóa ghi chú" title="Xóa ghi chú"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button></div><div class="notebook-note-toolbar" role="toolbar" aria-label="Định dạng ghi chú">${[['undo', '↶', 'Hoàn tác'], ['redo', '↷', 'Làm lại']].map(([id, label, title]) => `<button type="button" data-note-command="${id}" title="${title}" aria-label="${title}">${noteToolbarIcon(id, label, c)}</button>`).join('')}<select data-note-style aria-label="Kiểu ghi chú"><option value="paragraph">Bình thường</option>${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}">Tiêu đề ${n}</option>`).join('')}</select>${[['bold', 'B', 'In đậm'], ['italic', '<i>I</i>', 'In nghiêng'], ['code', '&lt;&gt;', 'Code trong dòng'], ['codeBlock', '▣', 'Khối code'], ['bulletList', '• ≡', 'Danh sách đầu dòng'], ['orderedList', '1. ≡', 'Danh sách đánh số'], ['blockquote', '❞', 'Trích dẫn'], ['rule', '—', 'Đường phân chia']].map(([id, label, title]) => `<button type="button" data-note-command="${id}" title="${title}" aria-label="${title}">${noteToolbarIcon(id, label, c)}</button>`).join('')}</div><div class="notebook-note-body"></div><footer><span data-note-saved>Ghi chú có nội dung có thể được chọn làm nguồn.</span></footer>`;
  document.querySelector('.workspace').append(shell);
  const title = shell.querySelector('.notebook-note-title'), body = shell.querySelector('.notebook-note-body'), status = shell.querySelector('[data-note-saving]');
  let saveVersion = 0, dirty = false;
  const commitCurrent = (updateStatus = false) => {
    const token = saveVersion;
    if (!noteEditor) return false;
    const nextName = title.value.trim() || 'Ghi chú mới';
    const nextText = noteEditor.getText();
    const nextDoc = noteEditor.getJSON();
    const cur = c.exam?.();
    const targetExam = cur?.id === targetExamId ? cur : c.getState?.()?.exams?.find(x => x?.id === targetExamId);
    const targetDoc = targetExam?.docs?.find(x => x?.id === targetDocId);
    if (!targetExam || !targetDoc) { dirty = false; return false; }
    const prevName = String(targetDoc.name ?? '');
    const prevText = String(targetDoc.text ?? '');
    const changed = prevName !== nextName || prevText !== nextText;
    if (!dirty && !changed) return false;
    dirty = false;
    if (!changed) {
      if (updateStatus && token === saveVersion && shell.isConnected) status.textContent = 'Đã lưu ✓';
      return false;
    }
    const mutate = ex => {
      const d = ex.docs?.find(x => x?.id === targetDocId);
      if (!d) return;
      d.name = nextName;
      d.text = nextText;
      d.noteDoc = nextDoc;
      d.pages = [{ number: 1, text: nextText }];
      d.updatedAt = Date.now();
      d.version = (d.version || 1) + 1;
    };
    if (cur?.id === targetExamId) {
      c.change('Sửa ghi chú', mutate, { renderPage: false, coalesceKey: 'notebook-note', coalesceHistoryState: true });
      syncActivePanel?.();
    } else {
      commitExam(targetExam, 'Sửa ghi chú', mutate);
      c.persist?.()?.catch?.(() => { });
    }
    if (updateStatus) {
      if (cur?.id === targetExamId) {
        if (token === saveVersion && shell.isConnected) status.textContent = 'Đã lưu ✓';
      } else {
        Promise.resolve(c.persist?.()).then(() => { if (token === saveVersion && shell.isConnected) status.textContent = 'Đã lưu ✓'; }).catch(() => { if (token === saveVersion && shell.isConnected) status.textContent = 'Lưu chưa thành công'; });
      }
    }
    return true;
  };
  flushActiveNote = () => {
    if (!dirty) return false;
    return commitCurrent(false);
  };
  const save = () => {
    const token = ++saveVersion;
    dirty = true;
    status.textContent = 'Đang lưu…';
    clearTimeout(noteSaveTimer);
    noteSaveTimer = setTimeout(() => {
      if (!noteEditor || token !== saveVersion) return;
      commitCurrent(true);
    }, 350);
  };
  noteEditor = createNoteEditor(body, doc, save, shell.querySelector('.notebook-note-toolbar'));
  title.oninput = save;
  const close = () => {
    closeNote(); noteId = null; pendingFocus = '[data-note-new]'; mountNotebookPanel(c);
  };
  shell.querySelector('[data-note-close]').onclick = close;
  shell.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } });
  shell.querySelector('[data-note-delete]').onclick = () => confirmDeleteSource(c, doc);
  title.focus({ preventScroll: true });
}
