// Local request state never changes the saved answer before teacher approval.
export function solutionInputKey(q = {}) {
  const text = JSON.stringify([q.type || 'mcq', q.stem || '', q.stemDoc || null,
    q.options || [], q.optionDocs || [], q.answer ?? null, q.answerText ?? null,
    q.truthValues ?? null, q.answerKnown !== false]);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ text.charCodeAt(i);
  }
  return `v1:${text.length}:${a >>> 0}:${b >>> 0}`;
}
export function hasDetailedSolution(q) {
  return Array.isArray(q?.solutionSteps) && q.solutionSteps.some(s => {
    const txt = typeof s === 'string' ? s : (s?.text ?? s?.content ?? '');
    return Boolean(String(txt || '').trim());
  });
}
export function solutionButtonState(q, {running = false, pending = false, busy = false} = {}) {
  const stale = hasDetailedSolution(q) && Boolean(q.solutionBasis) && q.solutionBasis !== solutionInputKey(q);
  const label = running ? 'Đang tạo…' : pending ? 'Xem kết quả đang chờ' : stale ? 'Cập nhật lời giải'
    : hasDetailedSolution(q) ? 'Tạo lại lời giải' : 'Sinh lời giải chi tiết';
  return {label, stale, disabled: running || (busy && !pending),
    title: running ? 'AI đang xử lý câu này.' : busy && !pending ? 'Hãy chờ tác vụ đang chạy hoặc dừng trong chat AI.'
      : pending ? 'Mở lại bản xem trước, không gửi thêm yêu cầu tới AI.'
      : stale ? 'Đề bài, phương án hoặc đáp án đã thay đổi — bấm để cập nhật lời giải (bản cũ được giữ tới khi bạn duyệt).'
      : 'Giữ lời giải hiện tại đến khi bạn duyệt và áp dụng bản mới.'};
}
export function pendingSolutionMatches(draft, exam, q) {
  if (!draft || !exam || !q || q.id == null) return false;
  const before = draft?.changes?.find(item => item?.before?.id === q.id)?.before;
  return Boolean(before && draft.examId === exam.id && draft.baseRevision === exam.revision
    && Number(before.v || 1) === Number(q.v || 1) && solutionInputKey(before) === solutionInputKey(q));
}
