export function documentPages(doc) {
  const rawPages = Array.isArray(doc?.pages) ? doc.pages : [];
  if (!rawPages.length) {
    return [{number: Number(doc?.page || doc?.pageNumber) || 1, text: doc?.text || ''}];
  }
  if (!doc?.fullBookIndexed) return rawPages;
  // Gộp các đoạn cùng số trang của sách đã lập chỉ mục toàn phần (khớp backend workspace_document_pages).
  const grouped = new Map();
  for (const chunk of rawPages) {
    if (!chunk || typeof chunk !== 'object') continue;
    const num = Number(chunk.number);
    if (!Number.isInteger(num) || num < 1) {
      grouped.set(Symbol(), chunk);
      continue;
    }
    if (!grouped.has(num)) {
      grouped.set(num, {
        ...chunk,
        number: num,
        ...(chunk.chunkId ? {chunkIds: [chunk.chunkId]} : {}),
      });
      continue;
    }
    const page = grouped.get(num);
    const parts = [page.text, chunk.text].filter(v => String(v || '').trim());
    page.text = parts.join('\n\n');
    if (chunk.chunkId) page.chunkIds = [...(page.chunkIds || []), chunk.chunkId];
    if (chunk.needsOCR) page.needsOCR = true;
    if (chunk.needsReview) page.needsReview = true;
    if (chunk.uncertain === true || page.uncertain === true) {
      page.uncertain = true;
    } else if (Array.isArray(chunk.uncertain) && chunk.uncertain.length) {
      page.uncertain = [...(Array.isArray(page.uncertain) ? page.uncertain : []), ...chunk.uncertain];
    }
  }
  return grouped.size ? [...grouped.values()] : rawPages;
}

export function selectedDocumentPages(exam, doc) {
  const selected = exam?.assistantSourcePages?.[doc?.id];
  const docSelected = Array.isArray(doc?.selectedPages) && doc.selectedPages.length ? doc.selectedPages : null;
  const chapterTitles = doc?.selectedChapters;
  const chapters = Array.isArray(chapterTitles) && chapterTitles.length
    ? (doc.chapters || []).filter(ch => chapterTitles.includes(ch.title)) : null;
  return documentPages(doc).filter(
    (page) =>
      (!Array.isArray(selected) || selected.includes(page.number)) &&
      (!chapters || chapters.some(ch => page.number >= ch.pageStart && page.number <= ch.pageEnd)) &&
      (!docSelected || docSelected.includes(page.number)),
  );
}

export function sourcePageLabel(doc, pageNumber) {
  if (doc?.personalLesson && pageNumber === 1 && doc?.sourceLocator) return doc.sourceLocator;
  if (pageNumber === null || pageNumber === undefined || pageNumber === '' || Number(pageNumber) < 1) return doc?.catalog ? 'Chỉ mục YCCĐ' : '';
  if (doc?.kind === 'slides') return 'Slide ' + pageNumber;
  return doc?.catalog ? 'Bài ' + pageNumber : 'Trang ' + pageNumber;
}
