function normalizeQuestionKind(type) {
  const raw = String(type || '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (raw === 'essay' || raw === 'tu_luan' || raw === 'tự_luận' || raw === 'tuluan') return 'essay';
  if (raw === 'short' || raw === 'short_answer' || raw === 'tra_loi_ngan' || raw === 'trả_lời_ngắn') return 'short';
  if (raw === 'truefalse' || raw === 'true_false' || raw === 'dung_sai' || raw === 'đúng_sai') return 'truefalse';
  return 'mcq';
}

// Chỉ dùng lời giải chi tiết đã có, không đổi nhãn cho bản tóm tắt.
export function hasSavedAnswer(question) {
  if (!question) return false;
  const kind = normalizeQuestionKind(question.type);
  if (kind === 'essay') return Boolean(String(question.explanation || '').trim() || detailedSolutionSteps(question).length);
  if (question.answerKnown === false) return false;
  if (kind === 'short') return Boolean(String(question.answerText ?? question.answer ?? '').trim());
  if (kind === 'truefalse') {
    const values = question.truthValues?.length ? question.truthValues : question.answer;
    return Array.isArray(values) && values.length === 4 && values.every((value) => typeof value === 'boolean');
  }
  const hasExplicit = Array.isArray(question.options) || Array.isArray(question.optionDocs);
  const optLen = hasExplicit
    ? Math.max(
        Array.isArray(question.options) ? question.options.length : 0,
        Array.isArray(question.optionDocs) ? question.optionDocs.length : 0,
      )
    : 4;
  return Number.isInteger(question.answer) && question.answer >= 0 && question.answer < optLen;
}
export function needsAnswerOrSolution(question) {
  return !hasSavedAnswer(question) || !detailedSolutionSteps(question).length;
}
export function detailedSolutionSteps(question) {
  const normalize = (text) =>
    String(text || '')
      .normalize('NFC')
      .replace(/(?:Bước\s*\d+\s*[:.)-]?|[$\s*#])/giu, '')
      .toLocaleLowerCase();
  const steps = Array.isArray(question?.solutionSteps)
    ? question.solutionSteps.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  if (!steps.length || new Set(steps.map(normalize)).size !== steps.length) return [];
  const summary = normalize(question?.explanation);
  if (summary && (steps.some((s) => normalize(s) === summary) || normalize(steps.join('')) === summary)) return [];
  return steps;
}
