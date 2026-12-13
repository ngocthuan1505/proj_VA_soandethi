import {esc} from './core.js';
import {documentPages, sourcePageLabel} from './assistant-sources.js';

const graphemeSegmenter =
 typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('vi', {granularity: 'grapheme'})
  : null;

function* iterateGraphemeClusters(str) {
 if (graphemeSegmenter) {
  for (const part of graphemeSegmenter.segment(str)) {
   yield {seg: part.segment, start: part.index, end: part.index + part.segment.length};
  }
  return;
 }
 let i = 0;
 while (i < str.length) {
  const start = i;
  const cp = str.codePointAt(i);
  i += cp > 0xffff ? 2 : 1;
  while (i < str.length) {
   const nextCp = str.codePointAt(i);
   if (!/\p{M}/u.test(String.fromCodePoint(nextCp))) break;
   i += nextCp > 0xffff ? 2 : 1;
  }
  yield {seg: str.slice(start, i), start, end: i};
 }
}

function isClusterBoundary(str, pos) {
 if (pos <= 0 || pos >= str.length) return true;
 const code = str.charCodeAt(pos);
 if (code >= 0xdc00 && code <= 0xdfff) return false;
 const prevCode = str.charCodeAt(pos - 1);
 if (prevCode >= 0xd800 && prevCode <= 0xdbff) return false;
 const cp = str.codePointAt(pos);
 return !/\p{M}/u.test(String.fromCodePoint(cp));
}

function findClusterSafeIndex(haystack, needle, clusterIds) {
 if (!needle) return -1;
 let fromIndex = 0;
 while (fromIndex <= haystack.length - needle.length) {
  const idx = haystack.indexOf(needle, fromIndex);
  if (idx < 0) return -1;
  const end = idx + needle.length;
  const startOk = idx === 0 || !clusterIds || clusterIds[idx] !== clusterIds[idx - 1];
  const endOk = end === haystack.length || !clusterIds || clusterIds[end] !== clusterIds[end - 1];
  if (startOk && endOk) return idx;
  fromIndex = idx + 1;
 }
 return -1;
}

function findMathSpans(str) {
 const spans = [];
 const re = /\\.|(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$(?:\\.|[^$\r\n])+?\$)/g;
 let match;
 while ((match = re.exec(str)) !== null) {
  if (match[1]) spans.push({start: match.index, end: match.index + match[1].length});
 }
 return spans;
}

function adjustPrefixCutToCluster(str, cut) {
 let safeCut = Math.max(0, Math.min(str.length, cut));
 while (safeCut > 0 && !isClusterBoundary(str, safeCut)) {
  safeCut--;
 }
 return safeCut;
}

function buildSafePrefixCandidates(lowerNeedle, maxLen = 48) {
 const targetCut = Math.min(maxLen, lowerNeedle.length);
 const spans = findMathSpans(lowerNeedle);
 const straddling = spans.find(span => span.start < targetCut && targetCut < span.end);
 if (!straddling) {
  const safe = lowerNeedle.slice(0, adjustPrefixCutToCluster(lowerNeedle, targetCut)).trim();
  return safe ? [safe] : [];
 }
 const out = [];
 if (straddling.end <= 96) {
  const afterMath = lowerNeedle.slice(0, adjustPrefixCutToCluster(lowerNeedle, straddling.end)).trim();
  if (afterMath) out.push(afterMath);
 }
 if (straddling.start > 0) {
  const beforeMath = lowerNeedle.slice(0, adjustPrefixCutToCluster(lowerNeedle, straddling.start)).trim();
  if (beforeMath && !out.includes(beforeMath)) out.push(beforeMath);
 }
 return out;
}

function preventMathSplitInRawRange(raw, range) {
 if (!range) return null;
 const spans = findMathSpans(raw);
 let {start, end} = range;
 for (const span of spans) {
  if (span.start < end && end < span.end && span.start >= start) {
   end = span.start > start + 8 ? span.start : span.end;
   break;
  }
 }
 while (end > start && /\s/.test(raw[end - 1])) end--;
 return end > start ? {start, end} : range;
}

export function buildNfcCollapsedIndexMap(raw) {
 const source = String(raw ?? '');
 let text = '';
 const startMap = [];
 const endMap = [];
 const clusterIds = [];
 let lowerText = '';
 const lowerStartMap = [];
 const lowerEndMap = [];
 const lowerClusterIds = [];
 let wsStart = -1;
 let wsEnd = -1;
 let hasContent = false;
 let clusterId = 0;
 let lowerClusterId = 0;

 for (const {seg, start, end} of iterateGraphemeClusters(source)) {
  if (/^\s+$/u.test(seg)) {
   if (hasContent) {
    if (wsStart < 0) wsStart = start;
    wsEnd = end;
   }
   continue;
  }
  if (wsStart >= 0) {
   text += ' ';
   startMap.push(wsStart);
   endMap.push(wsEnd);
   clusterIds.push(clusterId++);
   lowerText += ' ';
   lowerStartMap.push(wsStart);
   lowerEndMap.push(wsEnd);
   lowerClusterIds.push(lowerClusterId++);
   wsStart = -1;
   wsEnd = -1;
  }
  hasContent = true;
  const nfcSeg = seg.normalize('NFC');
  const lowerSeg = nfcSeg.toLocaleLowerCase('vi-VN');
  text += nfcSeg;
  for (let k = 0; k < nfcSeg.length; k++) {
   startMap.push(start);
   endMap.push(end);
   clusterIds.push(clusterId);
  }
  clusterId++;
  lowerText += lowerSeg;
  for (let k = 0; k < lowerSeg.length; k++) {
   lowerStartMap.push(start);
   lowerEndMap.push(end);
   lowerClusterIds.push(lowerClusterId);
  }
  lowerClusterId++;
 }

 const mapRange = (matchIndex, matchLength, caseInsensitive = false) => {
  if (matchIndex < 0 || matchLength <= 0) return null;
  const sMap = caseInsensitive ? lowerStartMap : startMap;
  const eMap = caseInsensitive ? lowerEndMap : endMap;
  const cIds = caseInsensitive ? lowerClusterIds : clusterIds;
  const matchEnd = matchIndex + matchLength;
  if (matchEnd > sMap.length) return null;
  if (matchIndex > 0 && cIds[matchIndex] === cIds[matchIndex - 1]) return null;
  if (matchEnd < cIds.length && cIds[matchEnd] === cIds[matchEnd - 1]) return null;
  return {
   start: sMap[matchIndex],
   end: eMap[matchEnd - 1],
  };
 };

 return {
  raw: source,
  text,
  startMap,
  endMap,
  clusterIds,
  lowerText,
  lowerStartMap,
  lowerEndMap,
  lowerClusterIds,
  mapRange,
 };
}

export function normalizeCitationText(text) {
 return String(text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
}

function findQuoteRange(content, quote, map = null) {
 const text = String(content ?? '');
 const rawQuote = String(quote ?? '');
 const normalizedQuote = normalizeCitationText(rawQuote);
 if (!text || !normalizedQuote) return null;

 if (rawQuote) {
  let fromIndex = 0;
  while (fromIndex <= text.length - rawQuote.length) {
   const exactStart = text.indexOf(rawQuote, fromIndex);
   if (exactStart < 0) break;
   const exactEnd = exactStart + rawQuote.length;
   if (isClusterBoundary(text, exactStart) && isClusterBoundary(text, exactEnd)) {
    return {start: exactStart, end: exactEnd};
   }
   fromIndex = exactStart + 1;
  }
 }

 const trimmedQuote = rawQuote.trim();
 if (trimmedQuote) {
  let fromIndex = 0;
  while (fromIndex <= text.length - trimmedQuote.length) {
   const trimmedStart = text.indexOf(trimmedQuote, fromIndex);
   if (trimmedStart < 0) break;
   const trimmedEnd = trimmedStart + trimmedQuote.length;
   if (isClusterBoundary(text, trimmedStart) && isClusterBoundary(text, trimmedEnd)) {
    return {start: trimmedStart, end: trimmedEnd};
   }
   fromIndex = trimmedStart + 1;
  }
 }

 const indexMap = map || buildNfcCollapsedIndexMap(text);
 const matchIndex = findClusterSafeIndex(indexMap.text, normalizedQuote, indexMap.clusterIds);
 return indexMap.mapRange(matchIndex, normalizedQuote.length, false);
}

function highlightContextHTML(content, range) {
 const text = String(content ?? '');
 if (!range) return esc(text);
 return `${esc(text.slice(0, range.start))}<mark>${esc(text.slice(range.start, range.end))}</mark>${esc(text.slice(range.end))}`;
}

export function findCitationQuoteRange(content, quote) {
 const text = String(content ?? '');
 const needle = normalizeCitationText(quote);
 if (!text || !needle) return null;
 const indexMap = buildNfcCollapsedIndexMap(text);
 const exactOrNorm = findQuoteRange(text, quote, indexMap);
 if (exactOrNorm) return exactOrNorm;
 const lowerNeedle = needle.toLocaleLowerCase('vi-VN');
 const ciIdx = findClusterSafeIndex(indexMap.lowerText, lowerNeedle, indexMap.lowerClusterIds);
 if (ciIdx >= 0) {
  const mapped = indexMap.mapRange(ciIdx, lowerNeedle.length, true);
  if (mapped) return mapped;
 }
 if (lowerNeedle.length > 24) {
  for (const prefix of buildSafePrefixCandidates(lowerNeedle, 48)) {
   const prefIdx = findClusterSafeIndex(indexMap.lowerText, prefix, indexMap.lowerClusterIds);
   if (prefIdx >= 0) {
    const mapped = indexMap.mapRange(prefIdx, prefix.length, true);
    if (mapped) return preventMathSplitInRawRange(text, mapped);
   }
  }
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
 const normalizedQuoteInput = String(quote ?? '').normalize('NFC');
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
  const evQuote = normalizeCitationText(normalizedQuoteInput);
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

function firstDocPageNumber(doc) {
 if (!doc) return 1;
 const firstNum = Number(documentPages(doc)[0]?.number);
 return Number.isFinite(firstNum) && firstNum >= 1 ? firstNum : 1;
}

function hasExplicitLocatorValue(val) {
 return val !== undefined && val !== null && String(val).trim() !== '';
}

export function resolveCitationContext(evidence, docs = [], options = {}) {
 const docList = Array.isArray(docs) ? docs.filter(Boolean) : [];
 const sourceId = String(evidence?.sourceId ?? evidence?.docId ?? '');
 const doc = resolveDoc(docList, sourceId);
 const explicitSourceVersion =
  parseCitationVersion(evidence?.sourceVersion) ?? parseCitationVersion(evidence?.version);
 const fallbackCurrentSourceVersion = parseCitationVersion(options?.currentSource?.version);
 const sourceVersion = explicitSourceVersion ?? fallbackCurrentSourceVersion ?? 1;
 const rawLocator = evidence?.locator && typeof evidence.locator === 'object' ? evidence.locator : {};
 const kind = rawLocator.kind || 'page';
 const defaultPage = kind === 'region' || kind === 'passage' ? 1 : firstDocPageNumber(doc);
 const index = hasExplicitLocatorValue(rawLocator.index)
  ? rawLocator.index
  : hasExplicitLocatorValue(rawLocator.page)
   ? rawLocator.page
   : hasExplicitLocatorValue(evidence?.page)
    ? evidence.page
    : defaultPage;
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

 const isExplicitCatalogOnly = Boolean(
  (evidence?.catalog || options?.currentSource?.catalog || doc?.catalogKind === 'yccd' || doc?.sourceOrigin === 'lesson_catalog') &&
  !hasExplicitLocatorValue(rawLocator.page) &&
  !(hasExplicitLocatorValue(evidence?.page) && Number(evidence?.page) >= 1) &&
  !(hasExplicitLocatorValue(options?.currentSource?.page) && Number(options?.currentSource?.page) >= 1) &&
  !(kind === 'page' && hasExplicitLocatorValue(rawLocator.index) && !evidence?.catalog && !options?.currentSource?.catalog)
 );
 const unit = kind === 'region' ? 'Vùng ' : 'Trang ';
 const docName = doc ? (String(doc.name ?? '').trim() || 'Tài liệu nguồn') : '';
 const catalogSection = String(
  evidence?.section ||
  options?.currentSource?.section ||
  evidence?.location ||
  options?.currentSource?.location ||
  [evidence?.chapter || options?.currentSource?.chapter, evidence?.lesson || options?.currentSource?.lesson].filter(Boolean).join(' · ')
 ).trim();
 const locationLabel = isExplicitCatalogOnly
  ? (catalogSection || 'Mục lục / YCCĐ')
  : doc ? (kind === 'page' ? sourcePageLabel(doc, index) : `Vùng ${index}`) : `${unit}${index}`;
 const label = doc
  ? (locationLabel.startsWith(docName) ? locationLabel : `${docName} · ${locationLabel}`)
  : isExplicitCatalogOnly ? locationLabel : `Nguồn của lượt sinh · ${unit}${index}`;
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

 if (isExplicitCatalogOnly) {
  return {
   status: 'matched',
   canOpen: false,
   hasSourceDoc: true,
   sourceId,
   sourceVersion,
   currentVersion,
   locator: {kind: 'catalog', index: 0},
   quote,
   label,
   contextHtml: '',
   notice: '',
   sourceOriginStatus: classifySourceOrigin(doc, options?.currentSource || evidence, 'matched'),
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

 const pageIndex = Number(hasExplicitLocatorValue(rawLocator.page) ? rawLocator.page : index) || defaultPage;
 const sameNumberRaw = Array.isArray(doc?.pages) ? doc.pages.filter(item => item && Number(item.number) === pageIndex) : [];
 const page = documentPages(doc).find(item => item && Number(item.number) === pageIndex) || null;
 let matchedContent = typeof page?.text === 'string' ? page.text : '';
 let range = page ? findQuoteRange(matchedContent, quote) : null;
 if (!range && sameNumberRaw.length > 1) {
  const joinedRaw = sameNumberRaw.map(item => String(item.text || '').trim()).filter(Boolean).join('\n\n');
  const joinedRange = findQuoteRange(joinedRaw, quote);
  if (joinedRange) {
   matchedContent = joinedRaw;
   range = joinedRange;
  } else {
   for (const chunk of sameNumberRaw) {
    const chunkText = String(chunk?.text || '');
    const chunkRange = findQuoteRange(chunkText, quote);
    if (chunkRange) {
     matchedContent = chunkText;
     range = chunkRange;
     break;
    }
   }
  }
 }
 const content = matchedContent;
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
