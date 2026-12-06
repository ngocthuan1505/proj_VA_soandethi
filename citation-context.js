import {esc} from './core.js';
import {documentPages, sourcePageLabel} from './assistant-sources.js';

export function normalizeCitationText(text) {
 return String(text ?? '').trim().replace(/\s+/g, ' ');
}

function findQuoteRange(content, quote) {
 const text = String(content ?? '');
 const rawQuote = String(quote ?? '');
 const normalizedQuote = normalizeCitationText(rawQuote);
 if (!text || !normalizedQuote) return null;

 const exactStart = rawQuote ? text.indexOf(rawQuote) : -1;
 if (exactStart >= 0) return {start: exactStart, end: exactStart + rawQuote.length};

 const trimmedQuote = rawQuote.trim();
 const trimmedStart = trimmedQuote ? text.indexOf(trimmedQuote) : -1;
 if (trimmedStart >= 0) return {start: trimmedStart, end: trimmedStart + trimmedQuote.length};

 let normalized = '';
 const startMap = [];
 const endMap = [];
 let i = 0;
 while (i < text.length && /\s/.test(text[i])) i++;
 while (i < text.length) {
  if (/\s/.test(text[i])) {
   const wsStart = i;
   while (i < text.length && /\s/.test(text[i])) i++;
   if (i < text.length) {
    normalized += ' ';
    startMap.push(wsStart);
    endMap.push(i);
   }
  } else {
   normalized += text[i];
   startMap.push(i);
   endMap.push(i + 1);
   i++;
  }
 }

 const matchIndex = normalized.indexOf(normalizedQuote);
 if (matchIndex < 0) return null;
 return {
  start: startMap[matchIndex],
  end: endMap[matchIndex + normalizedQuote.length - 1],
 };
}

function highlightContextHTML(content, range) {
 const text = String(content ?? '');
 if (!range) return esc(text);
 return `${esc(text.slice(0, range.start))}<mark>${esc(text.slice(range.start, range.end))}</mark>${esc(text.slice(range.end))}`;
}

export function findCitationQuoteRange(content, quote) {
 const exactOrNorm = findQuoteRange(content, quote);
 if (exactOrNorm) return exactOrNorm;
 const text = String(content ?? '');
 const needle = normalizeCitationText(quote);
 if (!text || !needle) return null;
 const lowerText = text.toLocaleLowerCase('vi-VN');
 const lowerNeedle = needle.toLocaleLowerCase('vi-VN');
 const ciIdx = lowerText.indexOf(lowerNeedle);
 if (ciIdx >= 0) return {start: ciIdx, end: ciIdx + needle.length};
 if (lowerNeedle.length > 24) {
  const prefix = lowerNeedle.slice(0, Math.min(48, lowerNeedle.length)).trim();
  const prefIdx = prefix ? lowerText.indexOf(prefix) : -1;
  if (prefIdx >= 0) return {start: prefIdx, end: prefIdx + prefix.length};
 }
 return null;
}

export function highlightCitationPassageHTML(content, quote, {markId = 'citation-jump-target', markClass = 'citation-jump-mark'} = {}) {
 const text = String(content ?? '');
 const range = findCitationQuoteRange(text, quote);
 if (!range) return {html: esc(text), matched: false, range: null};
 const idAttr = markId ? ` id="${esc(markId)}"` : '';
 const clsAttr = markClass ? ` class="${esc(markClass)}"` : '';
 return {
  html: `${esc(text.slice(0, range.start))}<mark${clsAttr}${idAttr}>${esc(text.slice(range.start, range.end))}</mark>${esc(text.slice(range.end))}`,
  matched: true,
  range,
 };
}

export function classifySourceOrigin(doc, source = null, resolutionStatus = '') {
 if (resolutionStatus === 'source_missing') return {channel: 'missing', label: 'Nguồn đã gỡ'};
 if (!doc && !source) return {channel: 'unattached', label: 'Chưa gắn nguồn'};
 const combinedHint = `${doc?.name ?? ''} ${doc?.sourceOrigin ?? ''} ${source?.location ?? ''}`;
 if (
  doc?.catalogKind === 'yccd' ||
  doc?.contentType === 'summary_outline' ||
  doc?.sourceOrigin === 'yccd_index' ||
  source?.kind === 'yccd' ||
  /(?:yccđ|chỉ mục|yêu cầu cần đạt)/i.test(combinedHint)
 ) {
  return {channel: 'yccd', label: 'Chỉ mục YCCĐ'};
 }
 if (doc?.communityToken || doc?.sourceOrigin === 'community') {
  return {channel: 'community', label: 'Đề cộng đồng'};
 }
 if (
  doc?.catalogKind === 'sgk' ||
  Boolean(doc?.series) ||
  (doc?.catalog && !doc?.personalLesson)
 ) {
  return {channel: 'sgk', label: 'Bài SGK'};
 }
 if (
  doc?.personalLesson ||
  doc?.sourceExamId ||
  doc?.sourceOrigin === 'teacher_exam' ||
  doc?.sourceOrigin === 'personal_lesson' ||
  (doc && !doc.sample && !doc.catalog)
 ) {
  return {channel: 'teacher', label: 'Nguồn giáo viên'};
 }
 if (doc?.sourceOrigin === 'lesson_catalog' || doc?.sample) {
  return {channel: 'sample', label: 'Học liệu mẫu'};
 }
 return {channel: 'teacher', label: 'Nguồn giáo viên'};
}

function detectStaleNotice(evidence, options, quote, sourceId, kind, index) {
 if (evidence?.stale === true) {
  if (evidence?.staleReason === 'quote_variant_changed') {
   return 'Câu hỏi đã chuyển sang bản ngữ liệu hoặc nguồn mới; trích dẫn của lượt sinh trước được giữ lại để đối chiếu lịch sử.';
  }
  return 'Trích dẫn này đã lỗi thời so với nội dung hoặc nguồn hiện tại của câu hỏi.';
 }
 if (options && 'currentSource' in options) {
  const cur = options.currentSource;
  if (cur === null) {
   return 'Câu hỏi không còn gắn với tài liệu nguồn của trích dẫn này.';
  }
  if (cur && typeof cur === 'object') {
   if (('docId' in cur && cur.docId === null && sourceId) || (cur.docId !== undefined && cur.docId !== sourceId)) {
    return 'Nguồn gắn với câu hỏi hiện tại đã đổi sang tài liệu khác với trích dẫn đã lưu.';
   }
   if (kind === 'page' && cur.page != null && cur.page !== '' && Number(cur.page) !== Number(index)) {
    return 'Trang nguồn gắn với câu hỏi đã thay đổi so với trích dẫn đã lưu.';
   }
  }
 }
 if (evidence?.questionVersion != null && options?.questionVersion != null && Number(evidence.questionVersion) !== Number(options.questionVersion)) {
  return 'Câu hỏi đã được chỉnh sửa sang phiên bản mới; trích dẫn cũ chỉ giữ lại để đối chiếu.';
 }
 if (typeof options?.currentQuoteText === 'string') {
  const curQuote = normalizeCitationText(options.currentQuoteText);
  const evQuote = normalizeCitationText(quote);
  if (!curQuote || (evQuote && !curQuote.includes(evQuote))) {
   return 'Ngữ liệu hiện tại của câu hỏi không còn chứa đoạn trích dẫn đã lưu.';
  }
 }
 return '';
}

function parseCitationVersion(raw) {
 if (raw === null || raw === undefined || raw === '') return null;
 const num = Number(raw);
 return Number.isFinite(num) && num >= 1 ? num : null;
}

function resolveDoc(docList, sourceId) {
 if (!sourceId) return null;
 return docList.find(item => String(item?.id ?? item?.sourceId ?? '') === sourceId) || null;
}

export function resolveCitationContext(evidence, docs = [], options = {}) {
 const docList = Array.isArray(docs) ? docs.filter(Boolean) : [];
 const sourceId = String(evidence?.sourceId ?? evidence?.docId ?? '');
 const explicitSourceVersion =
  parseCitationVersion(evidence?.sourceVersion) ?? parseCitationVersion(evidence?.version);
 const fallbackCurrentSourceVersion = parseCitationVersion(options?.currentSource?.version);
 const sourceVersion = explicitSourceVersion ?? fallbackCurrentSourceVersion ?? 1;
 const rawLocator = evidence?.locator && typeof evidence.locator === 'object' ? evidence.locator : {};
 const kind = rawLocator.kind || 'page';
 const index = rawLocator.index ?? 1;
 const locator = {
  kind,
  index,
  ...(rawLocator.regionId !== undefined ? {regionId: rawLocator.regionId} : {}),
 };
 const quote = String(evidence?.quote ?? '');
 const staleNotice = detectStaleNotice(evidence, options, quote, sourceId, kind, index);

 if (kind === 'passage') {
  const pastedRefs = Array.isArray(options?.pastedRefs) ? options.pastedRefs.filter(Boolean) : [];
  const sameIdRefs = pastedRefs.filter(ref => ref.sourceId === sourceId && ref.locator?.kind === 'passage');
  const sameVersionRefs = sameIdRefs.filter(
   ref => (parseCitationVersion(ref.sourceVersion) ?? 1) === sourceVersion,
  );
  const refForLabel = sameVersionRefs[0] || sameIdRefs[0];
  const pastedName = String(refForLabel?.name ?? options?.pastedName ?? '').trim() || 'Ngữ liệu đã dán';
  const label = refForLabel ? `${pastedName} · Đoạn ${index}` : `Nguồn của lượt sinh · Đoạn ${index}`;

  if (staleNotice) {
   return {
    status: 'stale',
    canOpen: false,
    hasSourceDoc: false,
    sourceId,
    sourceVersion,
    currentVersion: refForLabel ? (parseCitationVersion(refForLabel.sourceVersion) ?? 1) : null,
    locator,
    quote,
    label,
    contextHtml: '',
    notice: staleNotice,
   };
  }

  if (!sameIdRefs.length) {
   return {
    status: 'source_missing',
    canOpen: false,
    hasSourceDoc: false,
    sourceId,
    sourceVersion,
    currentVersion: null,
    locator,
    quote,
    label,
    contextHtml: '',
    notice: `Nguồn gốc không còn trong đề hoặc phiên soạn (đã bị gỡ hoặc thay thế); trích dẫn đã lưu ở bản v${sourceVersion} vẫn được giữ để truy vết.`,
   };
  }

  if (!sameVersionRefs.length) {
   const currentVersion = parseCitationVersion(refForLabel.sourceVersion) ?? 1;
   return {
    status: 'version_changed',
    canOpen: false,
    hasSourceDoc: false,
    sourceId,
    sourceVersion,
    currentVersion,
    locator,
    quote,
    label,
    contextHtml: '',
    notice: `Nguồn đã cập nhật từ bản v${sourceVersion} sang bản v${currentVersion}; không tự mở sai phiên bản. Trích dẫn đã lưu vẫn được giữ để đối chiếu.`,
   };
  }

  const matchedRef = sameVersionRefs.find(ref => ref.locator?.index === index) || null;
  const content = matchedRef
   ? (typeof matchedRef.text === 'string' ? matchedRef.text : String(options?.pastedText ?? ''))
   : '';
  const range = matchedRef ? findQuoteRange(content, quote) : null;
  if (!range) {
   return {
    status: 'quote_mismatch',
    canOpen: false,
    hasSourceDoc: false,
    sourceId,
    sourceVersion,
    currentVersion: sourceVersion,
    locator,
    quote,
    label,
    contextHtml: '',
    notice: matchedRef
     ? `Không khớp nguyên văn đoạn trích trong ${label} ở bản v${sourceVersion}.`
     : `Vị trí Đoạn ${index} không còn hoặc không khớp nguyên văn đoạn trích ở bản v${sourceVersion}.`,
   };
  }

  return {
   status: 'matched',
   canOpen: true,
   hasSourceDoc: false,
   sourceId,
   sourceVersion,
   currentVersion: sourceVersion,
   locator,
   quote,
   label,
   contextHtml: highlightContextHTML(content, range),
   notice: '',
  };
 }

 const doc = resolveDoc(docList, sourceId);
 const unit = kind === 'region' ? 'Vùng ' : 'Trang ';
 const docName = doc ? (String(doc.name ?? '').trim() || 'Tài liệu nguồn') : '';
 const locationLabel = doc ? (kind === 'page' ? sourcePageLabel(doc, index) : `Vùng ${index}`) : `${unit}${index}`;
 const label = doc ? `${docName} · ${locationLabel}` : `Nguồn của lượt sinh · ${unit}${index}`;
 const currentVersion = doc ? (parseCitationVersion(doc.version) ?? 1) : null;
 const missingEvVersionOnUpdatedDoc =
  doc !== null && explicitSourceVersion === null && currentVersion !== null && currentVersion > 1;
 const versionChanged =
  doc !== null &&
  currentVersion !== null &&
  (currentVersion !== sourceVersion || currentVersion > sourceVersion || missingEvVersionOnUpdatedDoc);
 const hardSourceStale =
  evidence?.stale === true ||
  (options && 'currentSource' in options && (
   options.currentSource === null ||
   (options.currentSource && typeof options.currentSource === 'object' && (
    ('docId' in options.currentSource && options.currentSource.docId === null && sourceId) ||
    (options.currentSource.docId !== undefined && options.currentSource.docId !== sourceId) ||
    (kind === 'page' && options.currentSource.page != null && options.currentSource.page !== '' && Number(options.currentSource.page) !== Number(index))
   ))
  ));

 if (staleNotice && (!versionChanged || hardSourceStale)) {
  return {
   status: 'stale',
   canOpen: false,
   hasSourceDoc: Boolean(doc),
   sourceId,
   sourceVersion,
   currentVersion,
   locator,
   quote,
   label,
   contextHtml: '',
   notice: staleNotice,
  };
 }

 if (!doc) {
  return {
   status: 'source_missing',
   canOpen: false,
   hasSourceDoc: false,
   sourceId,
   sourceVersion,
   currentVersion: null,
   locator,
   quote,
   label,
   contextHtml: '',
   notice: `Nguồn gốc không còn trong đề (đã bị gỡ hoặc thay thế); trích dẫn đã lưu ở bản v${sourceVersion} vẫn được giữ để truy vết.`,
  };
 }

 if (versionChanged) {
  return {
   status: 'version_changed',
   canOpen: false,
   hasSourceDoc: true,
   sourceId,
   sourceVersion,
   currentVersion,
   locator,
   quote,
   label,
   contextHtml: '',
   notice: `Nguồn đã cập nhật từ bản v${sourceVersion} sang bản v${currentVersion}; không tự mở sai phiên bản. Trích dẫn đã lưu vẫn được giữ để đối chiếu.`,
  };
 }

 const isPageLikeKind = kind === 'page' || kind === 'section' || kind === 'exercise' || kind === 'paragraph';
 if (!isPageLikeKind) {
  return {
   status: 'quote_mismatch',
   canOpen: false,
   hasSourceDoc: true,
   sourceId,
   sourceVersion,
   currentVersion,
   locator,
   quote,
   label,
   contextHtml: '',
   notice: `Không khớp nguyên văn đoạn trích tại ${locationLabel} ở bản v${sourceVersion}.`,
   sourceOriginStatus: classifySourceOrigin(doc, options?.currentSource || evidence, 'quote_mismatch'),
  };
 }

 const pageIndex = Number(rawLocator.page ?? index) || 1;
 const page = documentPages(doc).find(item => item && item.number === pageIndex) || null;
 const content = typeof page?.text === 'string' ? page.text : '';
 const range = page ? findQuoteRange(content, quote) : null;
 if (!range) {
  return {
   status: 'quote_mismatch',
   canOpen: false,
   hasSourceDoc: true,
   sourceId,
   sourceVersion,
   currentVersion,
   locator,
   quote,
   label,
   contextHtml: '',
   notice: page
    ? `Không khớp nguyên văn đoạn trích trong ${locationLabel} ở bản v${sourceVersion}.`
    : `Không tìm thấy ${locationLabel} hoặc trang đã thay đổi nên không khớp nguyên văn đoạn trích ở bản v${sourceVersion}.`,
   sourceOriginStatus: classifySourceOrigin(doc, options?.currentSource || evidence, 'quote_mismatch'),
  };
 }

 return {
  status: 'matched',
  canOpen: true,
  hasSourceDoc: true,
  sourceId,
  sourceVersion,
  currentVersion,
  locator,
  quote,
  label,
  contextHtml: highlightContextHTML(content, range),
  notice: '',
  sourceOriginStatus: classifySourceOrigin(doc, options?.currentSource || evidence, 'matched'),
 };
}

export function citationContextHTML(evidence, docs = [], options = {}) {
 const resolved = resolveCitationContext(evidence, docs, options);
 const quoteBlock = `<blockquote>“${esc(resolved.quote)}”<br><small title="${esc(resolved.sourceId)}">${esc(resolved.label)} · Bản ${esc(resolved.sourceVersion)}</small></blockquote>`;
 if (resolved.status === 'matched') {
  return `${quoteBlock}<details class="matrix-evidence-source"><summary>Mở ngữ cảnh · ${esc(resolved.label)}</summary><blockquote>${resolved.contextHtml}</blockquote></details>`;
 }
 return `${quoteBlock}<p class="hint" data-citation-status="${esc(resolved.status)}">${esc(resolved.notice)}</p>`;
}
