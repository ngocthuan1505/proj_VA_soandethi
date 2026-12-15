/**
 * @fileoverview Pure exam shuffling engine (Fisher-Yates) for "Chia mã đề".
 * Zero DOM dependencies, zero mutation of source exam, full preservation of rich
 * content (TipTap richDoc, optionDocs, LaTeX, images, tables, figures, audio,
 * passages, explanations, solutionSteps, rubrics).
 */

import { clone, esc, usesTable, LEVELS } from './core.js';
import { documentPlain } from './rich-document.js';

export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const STATEMENT_LABELS = ['a', 'b', 'c', 'd', 'e', 'f'];
export const MAX_VARIANT_COUNT = 24;

export const PART_TYPE_TITLES = {
  mcq: 'TRẮC NGHIỆM NHIỀU LỰA CHỌN',
  multi: 'TRẮC NGHIỆM CHỌN NHIỀU ĐÁP ÁN',
  truefalse: 'TRẮC NGHIỆM ĐÚNG – SAI',
  short: 'TRẢ LỜI NGẮN',
  essay: 'TỰ LUẬN',
};

export const PART_LABELS = {
  mcq: 'PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN',
  multi: 'PHẦN I. TRẮC NGHIỆM CHỌN NHIỀU ĐÁP ÁN',
  truefalse: 'PHẦN II. TRẮC NGHIỆM ĐÚNG – SAI',
  short: 'PHẦN III. TRẢ LỜI NGẮN',
  essay: 'PHẦN IV. TỰ LUẬN',
};

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function toRoman(num) {
  const n = Math.floor(Number(num) || 0);
  if (n >= 1 && n <= ROMAN_NUMERALS.length) return ROMAN_NUMERALS[n - 1];
  return String(Math.max(1, n));
}

export function resolveExamPartNumbering(exam, overrideMode = null) {
  if (overrideMode === 'per_part' || overrideMode === 'continuous') return overrideMode;
  const layout = exam?.layout || {};
  if (layout.partNumbering === 'per_part' || layout.partNumbering === 'continuous') {
    return layout.partNumbering;
  }
  const preset = String(layout.examPreset || exam?.examPreset || 'classic').trim().toLowerCase();
  const grouping = layout.partGrouping || 'auto';
  if (grouping !== 'none' && preset && preset !== 'classic') return 'per_part';
  return 'continuous';
}

function questionPointsNumber(q) {
  if (q?.points != null && q.points !== '' && typeof q.points !== 'boolean') {
    const n = Number(q.points);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (q?.pointsQ4 != null && q.pointsQ4 !== '' && typeof q.pointsQ4 !== 'boolean') {
    const q4 = Number(q.pointsQ4);
    if (Number.isFinite(q4) && q4 > 0) return q4 / 4;
  }
  return 0;
}

export function formatSectionPointsVi(points) {
  const n = Number(points);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} điểm`;
}

/**
 * Build canonical sequential PHẦN I, II, III, IV... headings and question display
 * labels strictly in the order contiguous blocks appear in `exam.questions`.
 * Guarantees PHẦN IV never appears above PHẦN I, and matches the main workspace
 * (`studio.js` / `mvp.js`) and Python export (`exam_paper_format.py`).
 *
 * @param {any} exam
 * @param {{ partNumbering?: 'continuous'|'per_part'|null }} [opts]
 */
export function buildExamDisplayPlan(exam, opts = {}) {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const partNumbering = resolveExamPartNumbering(exam, opts?.partNumbering || null);
  const perPart = partNumbering === 'per_part';
  const parts = [];
  const items = new Array(questions.length);

  let idx = 0;
  while (idx < questions.length) {
    const q = questions[idx];
    const cat = resolveQuestionCategory(q);
    const type = normalizeQuestionType(q?.type);
    const choiceGroup = normalizeChoiceGroup(q?.choiceGroup || q?.track);
    const groupKey = `${choiceGroup.toLocaleLowerCase('vi-VN')}\0${cat}`;
    const indices = [idx];
    let j = idx + 1;
    while (j < questions.length) {
      const jq = questions[j];
      const jCat = resolveQuestionCategory(jq);
      const jGrp = normalizeChoiceGroup(jq?.choiceGroup || jq?.track);
      if (`${jGrp.toLocaleLowerCase('vi-VN')}\0${jCat}` !== groupKey) break;
      indices.push(j);
      j += 1;
    }

    const partIndex = parts.length + 1;
    const partRoman = toRoman(partIndex);
    const baseName = PART_TYPE_TITLES[cat] || PART_TYPE_TITLES[type] || 'CÂU HỎI';
    const totalPoints = indices.reduce((sum, k) => sum + questionPointsNumber(questions[k]), 0);
    const ptsText = formatSectionPointsVi(totalPoints);
    const prefixGrp = choiceGroup ? `${choiceGroup} · ` : '';
    const partTitle = `PHẦN ${partRoman}. ${prefixGrp}${baseName}${ptsText ? ` (${ptsText})` : ''}`;

    parts.push({
      partIndex,
      partRoman,
      category: cat,
      type,
      choiceGroup,
      totalPoints: Math.round(totalPoints * 100) / 100,
      title: partTitle,
      indices,
    });

    indices.forEach((qIdx, localPos) => {
      const itemQ = questions[qIdx];
      const itemType = normalizeQuestionType(itemQ?.type);
      const prefix = itemType === 'essay' ? 'Bài' : 'Câu';
      const displayNumber = perPart ? localPos + 1 : qIdx + 1;
      const shortLabel = `${prefix} ${displayNumber}`;
      const fullLabel = perPart && parts.length > 1 ? `Phần ${partRoman} · ${shortLabel}` : shortLabel;
      items[qIdx] = {
        index: qIdx,
        partIndex,
        partRoman,
        partTitle,
        isPartStart: localPos === 0,
        displayNumber,
        prefix,
        shortLabel,
        fullLabel,
        type: itemType,
        category: cat,
      };
    });

    idx = j;
  }

  // If perPart and total parts > 1, ensure Part I items also carry "Phần I · ..." in fullLabel for unambiguous cross-reference
  if (perPart && parts.length > 1) {
    for (const it of items) {
      if (it && it.partIndex === 1) {
        it.fullLabel = `Phần ${it.partRoman} · ${it.shortLabel}`;
      }
    }
  }

  return {
    partNumbering,
    parts,
    items,
  };
}

export const SHORT_TYPE_LABELS = {
  mcq: 'Trắc nghiệm',
  multi: 'Nhiều đáp án',
  truefalse: 'Đúng–Sai',
  short: 'Trả lời ngắn',
  essay: 'Tự luận',
};

/**
 * @typedef {'by-part' | 'by-level'} ShuffleGroupMode
 */

/**
 * @typedef {Object} ShuffleConfig
 * @property {string[]} [codes] Danh sách mã đề tùy chỉnh (VD: ['101', '102', '103', '104'])
 * @property {number} [count] Số lượng mã đề nếu không truyền codes
 * @property {'101'|'001'|'201'|'custom'} [codeStyle] Kiểu sinh mã đề tự động
 * @property {string} [codePrefix] Tiền tố mã đề (khi codeStyle = 'custom')
 * @property {number} [codeStart] Số bắt đầu (khi codeStyle = 'custom')
 * @property {number} [codePad] Độ rộng zero-pad (VD: 3 -> 001)
 * @property {boolean} [shuffleQuestions] Có đảo thứ tự câu hỏi không
 * @property {ShuffleGroupMode} [groupMode] 'by-part' | 'by-level'
 * @property {boolean} [shuffleOptions] Có đảo phương án A/B/C/D của câu MCQ không
 * @property {boolean} [shuffleTrueFalseStatements] Có đảo thứ tự mệnh đề a/b/c/d của câu Đúng–Sai không
 * @property {boolean} [autoLockPositionalOptions] Tự động khóa phương án phụ thuộc vị trí
 * @property {string[]} [lockedQuestionIds] Danh sách ID câu cố định vị trí
 * @property {string[]} [lockedOptionIds] Danh sách ID câu cố định thứ tự phương án/mệnh đề
 * @property {string|number} [seed] Hạt giống ngẫu nhiên cho bộ trộn Fisher-Yates
 */

/**
 * Normalize question type alias to canonical internal type.
 * @param {string|undefined|null} rawType
 * @returns {'mcq'|'truefalse'|'short'|'essay'}
 */
export function normalizeQuestionType(rawType) {
  const s = String(rawType || '').trim().toLowerCase();
  if (s === 'truefalse' || s === 'true_false' || s === 'tf') return 'truefalse';
  if (s === 'short' || s === 'short_answer' || s === 'shortanswer' || s === 'fill_blank') return 'short';
  if (s === 'essay' || s === 'tu_luan' || s === 'written') return 'essay';
  return 'mcq';
}

const MULTI_TYPE_ALIASES = new Set(['multi', 'multiple', 'multi_select', 'multiselect', 'mcq_multi', 'checkbox']);

/**
 * Detect whether a question is a multi-select MCQ (multiple correct options).
 * @param {any} question
 * @returns {boolean}
 */
export function isMultiSelectQuestion(question) {
  if (!question || typeof question !== 'object') return false;
  const rawType = String(question.type || '').trim().toLowerCase();
  if (MULTI_TYPE_ALIASES.has(rawType)) return true;
  if (normalizeQuestionType(rawType) !== 'mcq') return false;
  if (question.multiSelect === true || question.allowMultiple === true) return true;
  if (Array.isArray(question.answers) && question.answers.length > 0) return true;
  if (Array.isArray(question.correctAnswers) && question.correctAnswers.length > 0) return true;
  if (Array.isArray(question.answer) && question.answer.length > 0) return true;
  if (typeof question.answer === 'string' && /[,;/+&]|và/i.test(question.answer.trim())) return true;
  return false;
}

/**
 * Resolve display category key ('mcq' | 'multi' | 'truefalse' | 'short' | 'essay').
 * @param {any} question
 * @returns {'mcq'|'multi'|'truefalse'|'short'|'essay'}
 */
export function resolveQuestionCategory(question) {
  const base = normalizeQuestionType(question?.type);
  if (base === 'mcq' && isMultiSelectQuestion(question)) return 'multi';
  return base;
}

function parseOptionIndexToken(token, maxLen = OPTION_LABELS.length) {
  if (Number.isInteger(token)) {
    return token >= 0 && token < maxLen ? token : null;
  }
  const s = String(token ?? '').trim().toUpperCase();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isInteger(n) && n >= 0 && n < maxLen ? n : null;
  }
  if (s.length === 1) {
    const idx = OPTION_LABELS.indexOf(s);
    return idx >= 0 && idx < maxLen ? idx : null;
  }
  return null;
}

/**
 * Extract canonical sorted array of correct option indices for MCQ (single or multi-select).
 * @param {any} question
 * @returns {number[]}
 */
export function extractMcqCorrectIndices(question) {
  if (!question || typeof question !== 'object' || question.answerKnown === false) return [];
  if (normalizeQuestionType(question.type) !== 'mcq') return [];
  const maxLen = Array.isArray(question.options) && question.options.length
    ? Math.min(question.options.length, OPTION_LABELS.length)
    : OPTION_LABELS.length;

  const rawList = Array.isArray(question.answers) && question.answers.length
    ? question.answers
    : Array.isArray(question.correctAnswers) && question.correctAnswers.length
      ? question.correctAnswers
      : Array.isArray(question.answer)
        ? question.answer
        : null;

  if (rawList) {
    const out = new Set();
    for (const item of rawList) {
      const idx = parseOptionIndexToken(item, maxLen);
      if (idx !== null) out.add(idx);
    }
    return [...out].sort((a, b) => a - b);
  }

  if (typeof question.answer === 'string' && question.answer.trim()) {
    const tokens = question.answer
      .toUpperCase()
      .split(/[\s,;/+&]+|VÀ/u)
      .filter(Boolean);
    const out = new Set();
    for (const tok of tokens) {
      const idx = parseOptionIndexToken(tok, maxLen);
      if (idx !== null) out.add(idx);
    }
    if (out.size) return [...out].sort((a, b) => a - b);
  }

  const single = parseOptionIndexToken(question.answer, maxLen);
  return single !== null ? [single] : [];
}

/**
 * Extract truthValues array for a True/False question (supports fallback to `answer` array).
 * @param {any} question
 * @returns {Array<boolean|null>}
 */
export function extractTrueFalseValues(question) {
  if (!question || typeof question !== 'object' || question.answerKnown === false) return [];
  if (normalizeQuestionType(question.type) !== 'truefalse') return [];
  const raw = Array.isArray(question.truthValues) && question.truthValues.length
    ? question.truthValues
    : Array.isArray(question.answer)
      ? question.answer
      : [];
  if (!raw.length || !raw.some(v => typeof v === 'boolean')) return [];
  return raw.map(v => (typeof v === 'boolean' ? v : null));
}

/**
 * Extract canonical short-answer text (handles answerText string/number and safe fallback to answer).
 * @param {any} question
 * @returns {string}
 */
export function extractShortAnswerText(question) {
  if (!question || typeof question !== 'object' || question.answerKnown === false) return '';
  if (normalizeQuestionType(question.type) !== 'short') return '';
  const at = question.answerText;
  if (typeof at === 'string' && at.trim()) return at.trim();
  if (typeof at === 'number' && Number.isFinite(at)) return String(at);
  const ans = question.answer;
  if (typeof ans === 'string' && ans.trim()) return ans.trim();
  if (typeof ans === 'number' && Number.isFinite(ans)) {
    const isLegacyZero = ans === 0 && question.answerKnown !== true;
    if (!isLegacyZero) return String(ans);
  }
  return '';
}

/**
 * Compute essay points (from q.points or sum of rubric points / pointsQ4).
 * @param {any} question
 * @returns {number|null}
 */
export function extractEssayPoints(question) {
  if (!question || typeof question !== 'object') return null;
  const direct = Number(question.points);
  if (Number.isFinite(direct) && direct > 0) return direct;
  if (Array.isArray(question.rubric) && question.rubric.length) {
    let sum = 0;
    for (const step of question.rubric) {
      const p = step?.points != null
        ? Number(step.points)
        : (step?.pointsQ4 != null ? Number(step.pointsQ4) / 4 : 0);
      if (Number.isFinite(p) && p > 0) sum += p;
    }
    if (sum > 0) return Math.round(sum * 100) / 100;
  }
  return null;
}

/**
 * Hash a string/number seed into a 32-bit unsigned integer (cyrb128-derived).
 * @param {string|number} seed
 * @returns {number}
 */
function hashSeed(seed) {
  const str = String(seed ?? 'mach-shuffle-default');
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return ((h1 ^ h2 ^ h3 ^ h4) >>> 0);
}

/**
 * Seeded deterministic PRNG (Mulberry32) returning floats in [0, 1).
 * @param {string|number} seed
 * @returns {() => number}
 */
export function createSeededRng(seed) {
  let state = hashSeed(seed) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure Fisher-Yates shuffle returning a new array without mutating input.
 * @template T
 * @param {readonly T[]} items
 * @param {() => number} [rng=Math.random]
 * @returns {T[]}
 */
export function fisherYatesShuffle(items, rng = Math.random) {
  const arr = Array.from(items);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Generate a fresh random seed string suitable for Re-shuffle.
 * @returns {string}
 */
export function createFreshSeed() {
  const rand = typeof crypto !== 'undefined' && crypto.getRandomValues
    ? Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join('')
    : Math.random().toString(36).slice(2);
  return `${Date.now().toString(36)}-${rand}`;
}

/**
 * Generate editable exam variant codes according to preset or custom format.
 * @param {{ count?: number, style?: '101'|'001'|'201'|'custom', prefix?: string, startNumber?: number, padLength?: number }} [opts]
 * @returns {string[]}
 */
export function generateVariantCodes(opts = {}) {
  const count = Math.max(1, Math.min(MAX_VARIANT_COUNT, Math.floor(Number(opts.count) || 4)));
  const style = opts.style || '101';
  if (style === '001') {
    const pad = Math.max(3, String(count).length);
    return Array.from({ length: count }, (_, i) => String(i + 1).padStart(pad, '0'));
  }
  if (style === '201') {
    return Array.from({ length: count }, (_, i) => String(201 + i));
  }
  if (style === 'custom') {
    const prefix = String(opts.prefix ?? '').trim().slice(0, 12);
    const startNum = Number.isFinite(Number(opts.startNumber)) ? Math.max(0, Math.floor(Number(opts.startNumber))) : 1;
    const pad = Math.max(0, Math.min(6, Math.floor(Number(opts.padLength) || 0)));
    return Array.from({ length: count }, (_, i) => {
      const numStr = String(startNum + i);
      return `${prefix}${pad > 0 ? numStr.padStart(pad, '0') : numStr}`;
    });
  }
  return Array.from({ length: count }, (_, i) => String(101 + i));
}

/**
 * Validate an array of custom exam codes (non-empty, unique, safe length/chars).
 * @param {string[]} rawCodes
 * @returns {{ valid: boolean, codes: string[], errors: string[], duplicateIndices: number[], emptyIndices: number[] }}
 */
export function validateVariantCodes(rawCodes) {
  const list = Array.isArray(rawCodes) ? rawCodes : [];
  const codes = list.map(c => String(c ?? '').trim());
  const errors = [];
  const emptyIndices = [];
  const duplicateIndices = [];
  const seen = new Map();

  if (!codes.length) {
    errors.push('Cần ít nhất 1 mã đề.');
  } else if (codes.length > MAX_VARIANT_COUNT) {
    errors.push(`Hỗ trợ tối đa ${MAX_VARIANT_COUNT} mã đề mỗi lần chia.`);
  }

  codes.forEach((code, idx) => {
    if (!code) {
      emptyIndices.push(idx);
      return;
    }
    if (code.length > 20) {
      errors.push(`Mã đề thứ ${idx + 1} tối đa 20 ký tự.`);
    }
    if (/[<>:"/\\|?*\x00-\x1f]/.test(code)) {
      errors.push(`Mã đề "${code}" chứa ký tự không hợp lệ cho tên tệp.`);
    }
    const key = code.toLocaleLowerCase('vi-VN');
    if (seen.has(key)) {
      duplicateIndices.push(seen.get(key), idx);
    } else {
      seen.set(key, idx);
    }
  });

  if (emptyIndices.length) {
    errors.push(`Còn ${emptyIndices.length} ô mã đề đang để trống.`);
  }
  const uniqueDup = [...new Set(duplicateIndices)].sort((a, b) => a - b);
  if (uniqueDup.length) {
    errors.push('Các mã đề không được trùng nhau.');
  }

  return {
    valid: errors.length === 0,
    codes,
    errors,
    duplicateIndices: uniqueDup,
    emptyIndices,
  };
}

// Strip inline LaTeX ($...$ / $$...$$) before checking standalone option letters so math like "$A+B=C$" isn't misread.
function stripMathForOptionGuard(text) {
  return String(text || '')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$\n]+\$/g, ' ')
    .normalize('NFC');
}

const OPTION_COMPOSITE_PATTERNS = [
  {
    re: /(?:cả|cả\s+hai|cả\s+ba|cả\s+bốn|hai|ba|bốn|một\s+trong\s+(?:hai|ba))\s+(?:đáp\s+án|phương\s+án|lựa\s+chọn|ý|câu)/iu,
    label: 'Phương án gộp (VD: "Cả hai phương án…")',
  },
  {
    re: /(?:(?:cả|đáp\s+án|phương\s+án|ý|chọn)\s+\(?[A-Fa-f]\)?\s*(?:và|&|,|hay|hoặc)\s*\(?[A-Fa-f]\)?(?:\s*(?:và|&|,)\s*\(?[A-Fa-f]\)?)?|(?:^|\s)\(?[A-F]\)?\s*(?:và|&|,|hay|hoặc)\s*\(?[A-F]\)?(?:\s*(?:và|&|,)\s*\(?[A-F]\)?)?\s*(?:đều|cùng|là|đúng|sai|trên))/iu,
    label: 'Phương án tham chiếu chữ cái (VD: "Cả A và B…")',
  },
  {
    re: /(?:tất\s+cả|mọi)\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|lựa\s+chọn|ý|câu|nhận\s+định)?\s*(?:trên|sau|dưới|(?:đều|là)?\s*(?:đúng|sai))|(?:đáp\s+án|phương\s+án|ý\s+kiến)\s+khác\b/iu,
    label: 'Phương án "Tất cả đều đúng/sai" hoặc "Đáp án khác"',
  },
  {
    re: /(?:không\s+có|không\s+phải)\s+(?:đáp\s+án|phương\s+án|lựa\s+chọn|ý|câu)\s*(?:nào)?\s*(?:trên|dưới|đúng|phù\s+hợp)/iu,
    label: 'Phương án "Không có phương án nào đúng"',
  },
  {
    re: /(?:phương\s+án|đáp\s+án|ý)\s+(?:đầu|cuối|trên|dưới|thứ\s+(?:nhất|hai|ba|tư)|\(?[A-F]\b)/iu,
    label: 'Phương án phụ thuộc vị trí trên/dưới',
  },
  {
    re: /\b(?:all\s+of\s+the\s+above|none\s+of\s+the\s+above|both\s+[A-F]\s+and\s+[A-F]|both\s+above|all\s+above)\b/i,
    label: 'Phương án gộp tiếng Anh (All/None/Both)',
  },
];

const TF_STATEMENT_DEPENDENCY_PATTERNS = [
  {
    re: /(?:từ|theo|dựa\s+vào|kết\s+quả|từ\s+kết\s+quả|như|ở)\s+(?:ý|mệnh\s+đề|nhận\s+định|phát\s+biểu|câu)\s+\(?[a-f]\)?(?:\s|$|[.,;:])/iu,
    label: 'Mệnh đề phụ thuộc ý khác (VD: "từ ý a…")',
  },
  {
    re: /(?:cả|tất\s+cả|mọi)\s+(?:các\s+)?(?:ý|mệnh\s+đề|nhận\s+định|phát\s+biểu)\s*(?:trên|sau|dưới|đều\s+(?:đúng|sai)|[a-f]\s*(?:và|,)\s*[a-f])/iu,
    label: 'Mệnh đề gộp nhiều ý (VD: "Cả các ý trên…")',
  },
  {
    re: /(?:ý|mệnh\s+đề|nhận\s+định|phát\s+biểu)\s+(?:trên|dưới|đầu|cuối|liền\s+trước|vừa\s+nêu)/iu,
    label: 'Mệnh đề phụ thuộc vị trí trên/dưới',
  },
];

const STEM_OPTION_POSITION_RE = /(?:phương\s+án|đáp\s+án)\s+(?:đầu\s+tiên|cuối\s+cùng|trên|dưới)|(?:chọn|đáp\s+án)\s+\(?[A-F]\)?\s+(?:và|hoặc)\s+\(?[A-F]\)?/iu;

const QUESTION_REF_RE = /\b(?:câu|bài)\s*(?:số\s*)?(\d+)\b|\b(?:câu|bài)\s*(?:trước|sau|trên|dưới|kế\s*trước|vừa\s*rồi)\b/iu;

/**
 * Inspect an MCQ or True/False question and detect if its options/statements are
 * position-dependent (e.g., "Cả A và B đều đúng", "Tất cả đều đúng", "Từ ý a suy ra...").
 * @param {any} question
 * @returns {{ locked: boolean, reason: string, matchedOptionIndex: number | null }}
 */
export function detectPositionDependentOptions(question) {
  if (!question || typeof question !== 'object') {
    return { locked: false, reason: '', matchedOptionIndex: null };
  }
  const qType = normalizeQuestionType(question.type);
  if (qType !== 'mcq' && qType !== 'truefalse') {
    return { locked: false, reason: '', matchedOptionIndex: null };
  }
  const options = Array.isArray(question.options) ? question.options : [];
  const optionDocs = Array.isArray(question.optionDocs) ? question.optionDocs : [];
  const rules = qType === 'truefalse' ? TF_STATEMENT_DEPENDENCY_PATTERNS : OPTION_COMPOSITE_PATTERNS;

  for (let i = 0; i < options.length; i++) {
    const rawText = String(options[i] ?? '').trim() || documentPlain(optionDocs[i]);
    if (!rawText) continue;
    // Strip optional leading label like "A. " or "a) " before inspecting body
    const body = stripMathForOptionGuard(rawText.replace(/^\s*[A-Fa-f]\s*[.)/]\s+/, ''));
    for (const rule of rules) {
      if (rule.re.test(body)) {
        return {
          locked: true,
          reason: `${rule.label}: "${rawText.slice(0, 48)}${rawText.length > 48 ? '…' : ''}"`,
          matchedOptionIndex: i,
        };
      }
    }
  }

  if (qType === 'mcq') {
    const stemPlain = stripMathForOptionGuard(question.stem || documentPlain(question.richDoc));
    if (STEM_OPTION_POSITION_RE.test(stemPlain)) {
      return {
        locked: true,
        reason: 'Thân câu có tham chiếu vị trí phương án',
        matchedOptionIndex: null,
      };
    }
  }

  return { locked: false, reason: '', matchedOptionIndex: null };
}

/**
 * Detect whether a question references another question by number or relative position.
 * @param {any} question
 * @returns {{ hasRef: boolean, match: string }}
 */
export function detectQuestionPositionReference(question) {
  if (!question || typeof question !== 'object') return { hasRef: false, match: '' };
  const texts = [
    question.stem || '',
    documentPlain(question.richDoc),
    ...(Array.isArray(question.options) ? question.options : []),
  ];
  for (const t of texts) {
    const m = String(t || '').normalize('NFC').match(QUESTION_REF_RE);
    if (m) return { hasRef: true, match: m[0] };
  }
  return { hasRef: false, match: '' };
}

function normalizeChoiceGroup(raw) {
  const s = String(raw || '').normalize('NFC').trim();
  if (!s) return '';
  const folded = s.toLocaleLowerCase('vi-VN');
  if (folded === 'phần chung' || folded === 'phan chung' || folded === 'chung') return '';
  return s;
}

function blockIdentityKey(q) {
  const pid = q?.passageId == null ? '' : String(q.passageId).trim();
  const gid = q?.groupId == null ? '' : String(q.groupId).trim();
  if (!pid && !gid) return null;
  return `${pid}\0${gid}`;
}

function sectionDisplayTitle(q, partIdx) {
  const category = resolveQuestionCategory(q);
  const baseName = PART_TYPE_TITLES[category] || 'CÂU HỎI';
  const base = `PHẦN ${toRoman(partIdx + 1)}. ${baseName}`;
  const grp = normalizeChoiceGroup(q?.choiceGroup || q?.track);
  const extras = [];
  if (grp) extras.push(grp);
  if (usesTable(q)) extras.push('Nhóm câu theo bảng dữ kiện');
  return extras.length ? `${base} — ${extras.join(' · ')}` : base;
}

/**
 * Partition exam questions into ordered sections preserving Part I/II/III/IV,
 * multi-select separation, sectionId, choiceGroup, table-linked blocks,
 * passage blocks (never split even in by-level mode), and optionally cognitive level.
 * Never mixes questions across different sections.
 *
 * @param {any} exam
 * @param {ShuffleGroupMode} [groupMode='by-part']
 */
export function partitionExamSections(exam, groupMode = 'by-part') {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  if (!questions.length) return [];

  const buckets = [];
  let curKey = null;
  let curBucket = null;

  questions.forEach((q, idx) => {
    const type = normalizeQuestionType(q?.type);
    const category = resolveQuestionCategory(q);
    const hasTable = usesTable(q);
    const secId = q?.sectionId == null ? '' : String(q.sectionId).trim();
    const choiceGroup = normalizeChoiceGroup(q?.choiceGroup || q?.track);
    const levelVal = Number.isInteger(q?.level) && q.level >= 0 && q.level < LEVELS.length ? q.level : null;
    const bKey = blockIdentityKey(q);
    // In by-level mode, keep reading/shared-stimulus passage blocks indivisible (never split across levels)
    const levelBucketToken = groupMode === 'by-level'
      ? (bKey ? 'passage-block' : `level:${levelVal}`)
      : 'part';
    const key = JSON.stringify([category, hasTable, secId, choiceGroup.toLocaleLowerCase('vi-VN'), levelBucketToken]);

    if (key !== curKey) {
      curKey = key;
      curBucket = {
        key,
        title: sectionDisplayTitle(q, buckets.length),
        type,
        category,
        level: groupMode === 'by-level' && !bKey ? levelVal : null,
        levelLabel: groupMode === 'by-level' && !bKey && levelVal !== null ? LEVELS[levelVal] : '',
        choiceGroup,
        indices: [],
        units: [],
      };
      buckets.push(curBucket);
    }
    curBucket.indices.push(idx);
  });

  // Build atomic units within each bucket (contiguous passageId/groupId stay together)
  for (const bucket of buckets) {
    const units = [];
    let i = 0;
    while (i < bucket.indices.length) {
      const pos = bucket.indices[i];
      const bKey = blockIdentityKey(questions[pos]);
      if (!bKey) {
        units.push({ indices: [pos], blockKey: null });
        i += 1;
        continue;
      }
      const groupIndices = [pos];
      let j = i + 1;
      while (j < bucket.indices.length && blockIdentityKey(questions[bucket.indices[j]]) === bKey) {
        groupIndices.push(bucket.indices[j]);
        j += 1;
      }
      units.push({ indices: groupIndices, blockKey: bKey });
      i = j;
    }
    bucket.units = units;
  }

  return buckets;
}

// Update passage header ranges like "Câu 1–3" / "Questions 1-3" when a passage block moves.
function updateRangeInText(text, startNum, endNum) {
  if (typeof text !== 'string' || !text.trim()) return text;
  const normalized = text.normalize('NFC');
  const rangeRe = /\b(từ\s+|from\s+)?(questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+\d+(\s*(?:–|—|-|−|\.\.|đến|tới|to)\s*)((?:questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+)?\d+\b/giu;
  const updated = normalized.replace(rangeRe, (_m, prefix = '', word1, sep, word2 = '') => {
    if (startNum === endNum) {
      const singular = /^questions$/i.test(word1) ? word1.slice(0, -1) : word1;
      return `${singular} ${startNum}`;
    }
    return `${prefix}${word1} ${startNum}${sep}${word2}${endNum}`;
  });
  return updated === normalized ? text : updated;
}

function updateRangeInRichDoc(doc, startNum, endNum, depth = 0) {
  if (!doc || typeof doc !== 'object' || depth > 64) return doc;
  if (doc.type === 'codeBlock') return doc;
  if (doc.type === 'text' && typeof doc.text === 'string') {
    const hasCode = Array.isArray(doc.marks) && doc.marks.some(m => m?.type === 'code');
    if (!hasCode && doc.text.trim()) {
      const next = updateRangeInText(doc.text, startNum, endNum);
      if (next !== doc.text) return { ...doc, text: next };
    }
    return doc;
  }
  if (!Array.isArray(doc.content)) return doc;
  let changed = false;
  const nextContent = doc.content.map(child => {
    const nextChild = updateRangeInRichDoc(child, startNum, endNum, depth + 1);
    if (nextChild !== child) changed = true;
    return nextChild;
  });
  return changed ? { ...doc, content: nextContent } : doc;
}

function computePerPartDisplayNumbers(questions, layout) {
  const perPart = layout?.partNumbering === 'per_part';
  if (!perPart) return questions.map((_, idx) => idx + 1);
  const nums = [];
  let prevKey = null;
  let inPart = 0;
  for (const q of questions) {
    const cat = resolveQuestionCategory(q);
    const grp = String(q?.choiceGroup || '').trim().toLocaleLowerCase('vi-VN');
    const key = `${grp}\0${cat}`;
    if (key !== prevKey) {
      prevKey = key;
      inPart = 0;
    }
    inPart += 1;
    nums.push(inPart);
  }
  return nums;
}

function updateMovedPassageRanges(reordered, rawPassages, layout = null) {
  const displayNums = computePerPartDisplayNumbers(reordered, layout);
  const blockMap = new Map();
  reordered.forEach((q, idx) => {
    const key = blockIdentityKey(q);
    if (!key) return;
    if (!blockMap.has(key)) blockMap.set(key, []);
    blockMap.get(key).push(idx);
  });

  for (const indices of blockMap.values()) {
    if (!indices.length) continue;
    const startNum = displayNums[indices[0]];
    const endNum = displayNums[indices[indices.length - 1]];
    for (const qIdx of indices) {
      const q = reordered[qIdx];
      for (const field of ['passageTitle', 'passageText', 'passageLead', 'lead', 'groupLead', 'groupTitle']) {
        if (typeof q[field] === 'string' && q[field].trim()) {
          q[field] = updateRangeInText(q[field], startNum, endNum);
        }
      }
      if (q.passageRichDoc && typeof q.passageRichDoc === 'object') {
        q.passageRichDoc = updateRangeInRichDoc(q.passageRichDoc, startNum, endNum);
      }
    }
  }

  if (!rawPassages) return rawPassages;
  const passageSpan = pidCandidates => {
    const matched = [];
    reordered.forEach((q, idx) => {
      const pid = q?.passageId == null ? '' : String(q.passageId).trim();
      if (pid && pidCandidates.includes(pid)) matched.push(idx);
    });
    return matched.length ? [displayNums[matched[0]], displayNums[matched[matched.length - 1]]] : null;
  };
  const fields = ['title', 'text', 'lead', 'description', 'passageTitle', 'passageText', 'passageLead', 'groupTitle', 'groupLead'];

  if (Array.isArray(rawPassages)) {
    return rawPassages.map(p => {
      if (!p || typeof p !== 'object') return p;
      const copy = clone(p);
      const pid = String(copy.id ?? copy.passageId ?? '').trim();
      const span = pid ? passageSpan([pid]) : null;
      if (span) {
        for (const f of fields) {
          if (typeof copy[f] === 'string') copy[f] = updateRangeInText(copy[f], span[0], span[1]);
        }
        for (const rf of ['richDoc', 'passageRichDoc']) {
          if (copy[rf] && typeof copy[rf] === 'object') copy[rf] = updateRangeInRichDoc(copy[rf], span[0], span[1]);
        }
      }
      return copy;
    });
  }
  if (typeof rawPassages === 'object') {
    const out = {};
    for (const [k, p] of Object.entries(rawPassages)) {
      const keyStr = String(k).trim();
      if (p && typeof p === 'object') {
        const copy = clone(p);
        const pidVal = String(copy.id ?? copy.passageId ?? '').trim();
        const span = passageSpan([keyStr, pidVal].filter(Boolean));
        if (span) {
          for (const f of fields) {
            if (typeof copy[f] === 'string') copy[f] = updateRangeInText(copy[f], span[0], span[1]);
          }
          for (const rf of ['richDoc', 'passageRichDoc']) {
            if (copy[rf] && typeof copy[rf] === 'object') copy[rf] = updateRangeInRichDoc(copy[rf], span[0], span[1]);
          }
        }
        out[k] = copy;
      } else if (typeof p === 'string') {
        const span = keyStr ? passageSpan([keyStr]) : null;
        out[k] = span ? updateRangeInText(p, span[0], span[1]) : p;
      } else {
        out[k] = p;
      }
    }
    return out;
  }
  return rawPassages;
}

function formatViNumber(n) {
  const rounded = Math.round(Number(n) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

/**
 * Format a question's answer cleanly for Answer Key tables (all question types:
 * single MCQ, multi-select MCQ, True/False 4 statements, Short answer, Essay).
 * @param {any} q
 * @returns {string}
 */
export function formatQuestionAnswer(q) {
  if (!q || typeof q !== 'object') return '—';
  const type = normalizeQuestionType(q.type);
  if (type === 'mcq') {
    const indices = extractMcqCorrectIndices(q);
    if (!indices.length) return '—';
    return indices.map(i => OPTION_LABELS[i]).join(', ');
  }
  if (type === 'truefalse') {
    const tv = extractTrueFalseValues(q);
    if (!tv.length) return '—';
    return tv.map((v, i) => `${STATEMENT_LABELS[i] || String.fromCharCode(97 + i)})${v === true ? 'Đ' : v === false ? 'S' : '?'}`).join(' ');
  }
  if (type === 'short') {
    return extractShortAnswerText(q) || '—';
  }
  const pts = extractEssayPoints(q);
  return pts ? `Tự luận (${formatViNumber(pts)}đ)` : 'Tự luận';
}

/**
 * Describe the permutation/applicability column for Answer Key detail tables.
 * @param {any} mapping
 * @returns {string}
 */
export function describeMappingPermutation(mapping) {
  if (!mapping) return '—';
  const cat = mapping.category || mapping.type || 'mcq';
  if (cat === 'short') return 'Không áp dụng (Trả lời ngắn)';
  if (cat === 'essay') {
    if (mapping.rubricSummary) return mapping.rubricSummary;
    return 'Không áp dụng (Tự luận)';
  }
  if (mapping.optionsShuffled) {
    const pairs = Object.entries(mapping.optionMapping || {}).map(([o, n]) => `${o}→${n}`).join(', ');
    return cat === 'truefalse' ? `Đảo ý: ${pairs}` : pairs;
  }
  if (mapping.optionsLockReason) {
    return `Giữ nguyên (${mapping.optionsLockReason})`;
  }
  return cat === 'truefalse' ? 'Giữ nguyên a–d' : 'Giữ nguyên';
}

/**
 * Remap a single MCQ answer representation (0-based int, digit string, option letter,
 * multi-select array, or letter list string) according to `oldToNew`.
 *
 * @param {any} val
 * @param {number[]} oldToNew
 * @param {readonly string[]} labelSet
 */
function remapMcqCheckValue(val, oldToNew, labelSet) {
  const size = oldToNew.length;
  if (val === null || val === undefined) return val;
  if (Number.isInteger(val)) {
    return val >= 0 && val < size ? oldToNew[val] : val;
  }
  if (Array.isArray(val)) {
    const mapped = val.map(item => remapMcqCheckValue(item, oldToNew, labelSet));
    if (mapped.every(x => Number.isInteger(x))) return mapped.slice().sort((a, b) => a - b);
    if (mapped.every(x => typeof x === 'string' && /^[A-Fa-f]$/.test(x))) {
      return mapped.slice().sort((a, b) => a.toUpperCase().localeCompare(b.toUpperCase()));
    }
    return mapped;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return val;
    if (/^\d+$/.test(trimmed)) {
      const idx = Number(trimmed);
      return Number.isInteger(idx) && idx >= 0 && idx < size ? String(oldToNew[idx]) : val;
    }
    const singleMatch = trimmed.match(/^([A-Fa-f])([.)]?)$/);
    if (singleMatch) {
      const ch = singleMatch[1];
      const oldIdx = ch.toUpperCase().charCodeAt(0) - 65;
      if (oldIdx >= 0 && oldIdx < size) {
        const mappedLetter = labelSet[oldToNew[oldIdx]] || OPTION_LABELS[oldToNew[oldIdx]];
        const formatted = ch === ch.toLowerCase() ? mappedLetter.toLowerCase() : mappedLetter.toUpperCase();
        return `${formatted}${singleMatch[2]}`;
      }
      return val;
    }
    if (/[,;/+&]|(?<!\p{L})và(?!\p{L})/iu.test(trimmed)) {
      const tokens = trimmed.split(/[\s,;/+&]+|(?<!\p{L})và(?!\p{L})/iu).filter(Boolean);
      const allLetters = tokens.length > 1 && tokens.every(tok => {
        if (!/^[A-Fa-f]$/.test(tok)) return false;
        const oldIdx = tok.toUpperCase().charCodeAt(0) - 65;
        return oldIdx >= 0 && oldIdx < size;
      });
      if (allLetters) {
        return tokens
          .map(tok => labelSet[oldToNew[tok.toUpperCase().charCodeAt(0) - 65]])
          .sort()
          .join(', ');
      }
    }
  }
  return val;
}

/**
 * Remap `independentCheck` fields (`answer`, `answerIndex`, `correctAnswer`, `optionVerdicts`)
 * consistently with option/statement shuffle permutation `order` (`order[newIdx] = oldIdx`).
 *
 * @param {any} rawCheck
 * @param {number[]} order
 * @param {'mcq'|'truefalse'} qType
 * @param {readonly string[]} labelSet
 */
function remapIndependentCheck(rawCheck, order, qType, labelSet) {
  if (!rawCheck || typeof rawCheck !== 'object') return rawCheck;
  const size = order.length;
  const oldToNew = new Array(size);
  order.forEach((oldIdx, newIdx) => {
    oldToNew[oldIdx] = newIdx;
  });

  const nextCheck = clone(rawCheck);

  if (qType === 'truefalse') {
    for (const key of ['answer', 'correctAnswer']) {
      if (Array.isArray(nextCheck[key]) && nextCheck[key].length) {
        nextCheck[key] = order.map(oldIdx => (oldIdx < nextCheck[key].length ? nextCheck[key][oldIdx] : null));
      }
    }
  } else {
    for (const key of ['answer', 'answerIndex', 'correctAnswer']) {
      if (Object.hasOwn(nextCheck, key) && nextCheck[key] !== null && nextCheck[key] !== undefined) {
        nextCheck[key] = remapMcqCheckValue(nextCheck[key], oldToNew, labelSet);
      }
    }
  }

  const verdicts = nextCheck.optionVerdicts;
  if (Array.isArray(verdicts) && verdicts.length) {
    const moved = new Array(Math.max(size, verdicts.length)).fill(null);
    verdicts.forEach((entry, arrIdx) => {
      let oldIdx = arrIdx;
      let item = entry;
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        item = clone(item);
        for (const lblKey of ['option', 'label']) {
          const rawLbl = typeof item[lblKey] === 'string' ? item[lblKey].trim() : '';
          const m = rawLbl.match(/^([A-Fa-f])([.)]?)$/);
          if (m) {
            const parsedOld = m[1].toUpperCase().charCodeAt(0) - 65;
            if (parsedOld >= 0 && parsedOld < size) {
              oldIdx = parsedOld;
              break;
            }
          }
        }
        if (oldIdx >= 0 && oldIdx < size) {
          const newIdx = oldToNew[oldIdx];
          for (const lblKey of ['option', 'label']) {
            const rawLbl = typeof item[lblKey] === 'string' ? item[lblKey].trim() : '';
            const m = rawLbl.match(/^([A-Fa-f])([.)]?)$/);
            if (m) {
              const target = labelSet[newIdx] || OPTION_LABELS[newIdx];
              const isLower = m[1] === m[1].toLowerCase();
              item[lblKey] = `${isLower ? target.toLowerCase() : target.toUpperCase()}${m[2]}`;
            }
          }
          moved[newIdx] = item;
        } else {
          moved[arrIdx] = item;
        }
      } else if (oldIdx >= 0 && oldIdx < size) {
        moved[oldToNew[oldIdx]] = item;
      } else {
        moved[arrIdx] = item;
      }
    });
    nextCheck.optionVerdicts = verdicts.length <= size ? moved.slice(0, size) : moved;
  } else if (verdicts && typeof verdicts === 'object' && !Array.isArray(verdicts)) {
    const remappedObj = {};
    const extras = [];
    for (const [k, v] of Object.entries(verdicts)) {
      const trimmedKey = String(k).trim();
      const letterMatch = trimmedKey.match(/^([A-Fa-f])([.)]?)$/);
      if (letterMatch) {
        const ch = letterMatch[1];
        const oldIdx = ch.toUpperCase().charCodeAt(0) - 65;
        if (oldIdx >= 0 && oldIdx < size) {
          const newIdx = oldToNew[oldIdx];
          const target = labelSet[newIdx] || OPTION_LABELS[newIdx];
          const formatted = ch === ch.toLowerCase() ? target.toLowerCase() : target.toUpperCase();
          remappedObj[`${formatted}${letterMatch[2]}`] = clone(v);
          continue;
        }
      } else if (/^\d+$/.test(trimmedKey)) {
        const oldIdx = Number(trimmedKey);
        if (Number.isInteger(oldIdx) && oldIdx >= 0 && oldIdx < size) {
          remappedObj[String(oldToNew[oldIdx])] = clone(v);
          continue;
        }
      }
      extras.push([k, clone(v)]);
    }
    const orderedObj = {};
    const keyOrder = Object.keys(remappedObj).sort((a, b) => a.toUpperCase().localeCompare(b.toUpperCase()));
    for (const k of keyOrder) orderedObj[k] = remappedObj[k];
    for (const [k, v] of extras) orderedObj[k] = v;
    nextCheck.optionVerdicts = orderedObj;
  }

  return nextCheck;
}

/**
 * Shuffle options of an MCQ (single or multi-select) or statements a–d of a True/False
 * question using Fisher-Yates without mutating input. Updates answers, truthValues,
 * independentCheck, and optionDocs in lockstep and preserves all metadata.
 *
 * @param {any} question
 * @param {() => number} rng
 * @param {{ autoLockPositional?: boolean, manualLocked?: boolean, shuffleMcqOptions?: boolean, shuffleTrueFalseStatements?: boolean }} [opts]
 */
export function shuffleQuestionOptions(question, rng, opts = {}) {
  const qCopy = clone(question);
  const origAns = formatQuestionAnswer(question);
  const type = normalizeQuestionType(qCopy.type);
  const options = Array.isArray(qCopy.options) ? qCopy.options : [];
  const optionDocs = Array.isArray(qCopy.optionDocs) ? qCopy.optionDocs : null;
  const allowMcq = opts.shuffleMcqOptions !== false;
  const allowTf = opts.shuffleTrueFalseStatements !== false;

  if (type !== 'mcq' && type !== 'truefalse') {
    return {
      question: qCopy,
      optionsShuffled: false,
      optionMapping: {},
      originalAnswer: origAns,
      variantAnswer: origAns,
      optionsLockReason: '',
    };
  }

  if (type === 'mcq' && !allowMcq) {
    return {
      question: qCopy,
      optionsShuffled: false,
      optionMapping: {},
      originalAnswer: origAns,
      variantAnswer: origAns,
      optionsLockReason: opts.manualLocked || qCopy.lockOptions === true ? 'Cố định phương án theo lựa chọn giáo viên' : '',
    };
  }

  if (type === 'truefalse' && !allowTf) {
    return {
      question: qCopy,
      optionsShuffled: false,
      optionMapping: {},
      originalAnswer: origAns,
      variantAnswer: origAns,
      optionsLockReason: opts.manualLocked || qCopy.lockOptions === true ? 'Cố định thứ tự ý a–d theo lựa chọn giáo viên' : '',
    };
  }

  const labelSet = type === 'truefalse' ? STATEMENT_LABELS : OPTION_LABELS;
  if (options.length < 2 || options.length > labelSet.length) {
    return {
      question: qCopy,
      optionsShuffled: false,
      optionMapping: {},
      originalAnswer: origAns,
      variantAnswer: origAns,
      optionsLockReason: '',
    };
  }

  if (opts.manualLocked || qCopy.lockOptions === true) {
    return {
      question: qCopy,
      optionsShuffled: false,
      optionMapping: {},
      originalAnswer: origAns,
      variantAnswer: origAns,
      optionsLockReason: type === 'truefalse'
        ? 'Cố định thứ tự ý a–d theo lựa chọn giáo viên'
        : 'Cố định phương án theo lựa chọn giáo viên',
    };
  }

  if (opts.autoLockPositional !== false) {
    const guard = detectPositionDependentOptions(qCopy);
    if (guard.locked) {
      return {
        question: qCopy,
        optionsShuffled: false,
        optionMapping: {},
        originalAnswer: origAns,
        variantAnswer: origAns,
        optionsLockReason: guard.reason,
      };
    }
  }

  const size = options.length;
  const indices = Array.from({ length: size }, (_, i) => i);
  const order = fisherYatesShuffle(indices, rng);

  // Reorder options & optionDocs in lockstep
  qCopy.options = order.map(oldIdx => options[oldIdx]);
  if (optionDocs) {
    qCopy.optionDocs = order.map(oldIdx => (oldIdx < optionDocs.length ? optionDocs[oldIdx] : null));
  }

  if (type === 'truefalse') {
    const origTruth = Array.isArray(question.truthValues) && question.truthValues.length
      ? question.truthValues
      : null;
    if (origTruth) {
      qCopy.truthValues = order.map(oldIdx => (oldIdx < origTruth.length ? origTruth[oldIdx] : null));
    }
    if (Array.isArray(question.answer) && question.answer.length) {
      qCopy.answer = order.map(oldIdx => (oldIdx < question.answer.length ? question.answer[oldIdx] : null));
    } else if (typeof question.answer === 'string' && question.answer.trim() && Array.isArray(qCopy.truthValues)) {
      qCopy.answer = qCopy.truthValues.map(v => (v === true ? 'Đ' : v === false ? 'S' : '?')).join('');
    }
  } else {
    // MCQ: support both single-select and multi-select answer storage formats
    const origCorrect = extractMcqCorrectIndices(question);
    if (qCopy.answerKnown !== false && origCorrect.length) {
      const mapped = origCorrect.map(oldIdx => order.indexOf(oldIdx)).filter(i => i >= 0).sort((a, b) => a - b);
      const isMulti = isMultiSelectQuestion(question) || mapped.length > 1;
      if (isMulti) {
        if (Array.isArray(question.answers)) {
          const usesLetters = question.answers.some(x => typeof x === 'string' && /^[A-Fa-f]$/.test(x.trim()));
          qCopy.answers = usesLetters ? mapped.map(i => OPTION_LABELS[i]) : mapped.slice();
        }
        if (Array.isArray(question.correctAnswers)) {
          const usesLetters = question.correctAnswers.some(x => typeof x === 'string' && /^[A-Fa-f]$/.test(x.trim()));
          qCopy.correctAnswers = usesLetters ? mapped.map(i => OPTION_LABELS[i]) : mapped.slice();
        }
        if (Array.isArray(question.answer)) {
          const usesLetters = question.answer.some(x => typeof x === 'string' && /^[A-Fa-f]$/.test(x.trim()));
          qCopy.answer = usesLetters ? mapped.map(i => OPTION_LABELS[i]) : mapped.slice();
        } else if (typeof question.answer === 'string' && /[,;/+&]|và/i.test(question.answer)) {
          qCopy.answer = mapped.map(i => OPTION_LABELS[i]).join(', ');
        } else if (Number.isInteger(question.answer) || typeof question.answer === 'string') {
          qCopy.answer = mapped[0];
        }
      } else {
        qCopy.answer = mapped[0];
      }
    }
  }

  if (qCopy.independentCheck && typeof qCopy.independentCheck === 'object') {
    qCopy.independentCheck = remapIndependentCheck(qCopy.independentCheck, order, type, labelSet);
  }

  // Build old-letter -> new-letter map (A..F for MCQ, a..f for True/False)
  const optionMapping = {};
  order.forEach((oldIdx, newIdx) => {
    optionMapping[labelSet[oldIdx]] = labelSet[newIdx];
  });
  const optionsShuffled = order.some((oldIdx, newIdx) => oldIdx !== newIdx);
  if (optionsShuffled) {
    const pairs = order.map((oldIdx, newIdx) => `${labelSet[newIdx]} ← ${labelSet[oldIdx]} gốc`).join(', ');
    qCopy.variantOptionNote = `Thứ tự phương án trong mã đề này đã đảo so với đề gốc (${pairs}).`;
  } else {
    delete qCopy.variantOptionNote;
  }
  const variantAnswer = formatQuestionAnswer(qCopy);

  return {
    question: qCopy,
    optionsShuffled,
    optionMapping,
    originalAnswer: origAns,
    variantAnswer,
    optionsLockReason: '',
  };
}

/**
 * Reorder units inside one section while respecting locked questions and
 * passage block integrity (never splits a passage block, never moves a locked slot).
 *
 * @param {any[]} questions
 * @param {Array<{ indices: number[], blockKey: string|null }>} units
 * @param {Set<string>} lockedSet
 * @param {() => number} rng
 * @returns {number[]} Ordered question indices corresponding to all positions in this section
 */
function shuffleSectionUnits(questions, units, lockedSet, rng) {
  const unitLocked = units.map(u =>
    u.indices.some(idx => questions[idx]?.lockPosition === true || lockedSet.has(String(questions[idx]?.id || '')))
  );

  // If no unit is locked, freely shuffle all units with Fisher-Yates
  if (!unitLocked.some(Boolean)) {
    const shuffled = fisherYatesShuffle(units, rng);
    return shuffled.flatMap(u => u.indices);
  }

  // When all unlocked units have identical length (e.g., standalone questions),
  // shuffle across all unlocked slots while keeping every locked anchor at its exact index.
  const unlockedUnitPositions = units.map((u, i) => ({ u, i })).filter(item => !unitLocked[item.i]);
  const unlockedSizes = new Set(unlockedUnitPositions.map(item => item.u.indices.length));
  if (unlockedUnitPositions.length >= 2 && unlockedSizes.size === 1) {
    const shuffledUnlocked = fisherYatesShuffle(unlockedUnitPositions.map(item => item.u), rng);
    const placedUnits = units.slice();
    unlockedUnitPositions.forEach((item, k) => {
      placedUnits[item.i] = shuffledUnlocked[k];
    });
    return placedUnits.flatMap(u => u.indices);
  }

  // Mixed passage sizes around locked anchors: shuffle inside each contiguous unlocked run
  const resultIndices = [];
  let run = [];
  for (let i = 0; i < units.length; i++) {
    if (unitLocked[i]) {
      if (run.length) {
        const shuffledRun = fisherYatesShuffle(run, rng);
        resultIndices.push(...shuffledRun.flatMap(u => u.indices));
        run = [];
      }
      resultIndices.push(...units[i].indices);
    } else {
      run.push(units[i]);
    }
  }
  if (run.length) {
    const shuffledRun = fisherYatesShuffle(run, rng);
    resultIndices.push(...shuffledRun.flatMap(u => u.indices));
  }
  return resultIndices;
}

function formatEssayRubricSummary(q) {
  if (normalizeQuestionType(q?.type) !== 'essay') return '';
  const rubricCount = Array.isArray(q?.rubric) ? q.rubric.length : 0;
  const pts = extractEssayPoints(q);
  if (rubricCount && pts) return `Hướng dẫn chấm (${rubricCount} ý · ${formatViNumber(pts)}đ)`;
  if (rubricCount) return `Hướng dẫn chấm (${rubricCount} ý)`;
  if (pts) return `Tự luận (${formatViNumber(pts)}đ)`;
  return '';
}

function buildSingleVariant(sourceExam, code, rng, options) {
  const {
    sections,
    shuffleQuestions,
    shuffleOptions,
    shuffleTrueFalseStatements,
    autoLockPositionalOptions,
    lockedQuestionSet,
    lockedOptionSet,
  } = options;

  const srcQuestions = Array.isArray(sourceExam.questions) ? sourceExam.questions : [];
  const clonedExam = clone(sourceExam);
  const reorderedIndices = new Array(srcQuestions.length);

  for (const section of sections) {
    const orderedSrcIndices = shuffleQuestions
      ? shuffleSectionUnits(srcQuestions, section.units, lockedQuestionSet, rng)
      : section.indices.slice();

    section.indices.forEach((destPos, localIdx) => {
      reorderedIndices[destPos] = orderedSrcIndices[localIdx];
    });
  }

  // Safety fallback if any index wasn't filled
  for (let i = 0; i < srcQuestions.length; i++) {
    if (reorderedIndices[i] === undefined) reorderedIndices[i] = i;
  }

  const nextQuestions = [];
  const questionMappings = [];

  for (let newPos = 0; newPos < reorderedIndices.length; newPos++) {
    const origIdx = reorderedIndices[newPos];
    const origQ = srcQuestions[origIdx];
    const qId = String(origQ?.id || '');
    const qType = normalizeQuestionType(origQ?.type);
    const category = resolveQuestionCategory(origQ);
    const isPosLocked = origQ?.lockPosition === true || lockedQuestionSet.has(qId);
    const isOptManualLocked = origQ?.lockOptions === true || lockedOptionSet.has(qId);

    const optResult = shuffleQuestionOptions(origQ, rng, {
      autoLockPositional: autoLockPositionalOptions,
      manualLocked: isOptManualLocked,
      shuffleMcqOptions: shuffleOptions,
      shuffleTrueFalseStatements,
    });

    // Preserve pageBreak at the visual slot position
    optResult.question.pageBreak = Boolean(srcQuestions[newPos]?.pageBreak);
    nextQuestions.push(optResult.question);

    questionMappings.push({
      questionNumber: newPos + 1,
      originalNumber: origIdx + 1,
      questionId: qId,
      type: qType,
      category,
      lockedPosition: isPosLocked,
      optionsShuffled: optResult.optionsShuffled,
      optionsLockReason: optResult.optionsLockReason,
      optionMapping: optResult.optionMapping,
      originalAnswer: optResult.originalAnswer,
      variantAnswer: optResult.variantAnswer,
      rubricSummary: formatEssayRubricSummary(origQ),
    });
  }

  const updatedPassages = updateMovedPassageRanges(nextQuestions, clonedExam.passages, clonedExam.layout);
  clonedExam.questions = nextQuestions;
  if (updatedPassages !== undefined) clonedExam.passages = updatedPassages;
  clonedExam.variantCode = code;
  clonedExam.examCode = code;
  const baseTitle = String(sourceExam.title || 'Đề thi').replace(/\s*·\s*Mã đề\s+\S+$/i, '').trim();
  clonedExam.title = `${baseTitle} · Mã đề ${code}`;

  const signature = questionMappings
    .map(m => {
      const optSig = Object.entries(m.optionMapping || {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}${v}`)
        .join('');
      return `${m.originalNumber}:${optSig}`;
    })
    .join('|');

  return {
    code,
    exam: clonedExam,
    questionMappings,
    signature,
  };
}

/**
 * Build Answer Key comparison matrix across all generated variants.
 * @param {any} originalExam
 * @param {Array<{ code: string, exam: any, questionMappings: any[] }>} variants
 */
export function buildAnswerKeyMatrix(originalExam, variants) {
  const srcQuestions = Array.isArray(originalExam?.questions) ? originalExam.questions : [];
  const codes = variants.map(v => v.code);
  const rows = [];
  const origPlan = buildExamDisplayPlan(originalExam);
  const variantPlans = variants.map(v => buildExamDisplayPlan(v.exam));

  for (let i = 0; i < srcQuestions.length; i++) {
    const sharedPlanItem = origPlan.items[i] || variantPlans[0]?.items?.[i];
    const rowLabel = sharedPlanItem?.fullLabel || `${normalizeQuestionType(srcQuestions[i]?.type) === 'essay' ? 'Bài' : 'Câu'} ${i + 1}`;
    const cells = variants.map((v, vIdx) => {
      const mapping = v.questionMappings[i];
      const origIdx = Math.max(0, (mapping?.originalNumber ?? (i + 1)) - 1);
      const origItem = origPlan.items[origIdx];
      const varItem = variantPlans[vIdx]?.items?.[i];
      return {
        code: v.code,
        answer: mapping?.variantAnswer ?? '—',
        originalNumber: mapping?.originalNumber ?? (i + 1),
        originalLabel: origItem?.shortLabel || `Câu ${mapping?.originalNumber ?? (i + 1)}`,
        displayLabel: varItem?.shortLabel || rowLabel,
        originalAnswer: mapping?.originalAnswer ?? '—',
        type: mapping?.type ?? 'mcq',
        category: mapping?.category ?? mapping?.type ?? 'mcq',
        optionsShuffled: Boolean(mapping?.optionsShuffled),
        optionMapping: mapping?.optionMapping || {},
        lockedPosition: Boolean(mapping?.lockedPosition),
        customized: Boolean(mapping?.customized),
      };
    });
    rows.push({
      questionNumber: i + 1,
      rowLabel,
      type: cells[0]?.type || normalizeQuestionType(srcQuestions[i]?.type),
      category: cells[0]?.category || resolveQuestionCategory(srcQuestions[i]),
      cells,
    });
  }

  return {
    codes,
    questionCount: srcQuestions.length,
    rows,
  };
}

/**
 * Summarize counts of all question categories present in an exam.
 * @param {any} exam
 */
export function summarizeExamQuestionTypes(exam) {
  const counts = { mcq: 0, multi: 0, truefalse: 0, short: 0, essay: 0 };
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  for (const q of questions) {
    const cat = resolveQuestionCategory(q);
    counts[cat] = (counts[cat] || 0) + 1;
  }
  return counts;
}

/**
 * Main pure entry point: generate multiple shuffled exam variants + answer key matrix
 * without mutating `exam`.
 *
 * @param {any} exam
 * @param {ShuffleConfig} [rawConfig]
 */
export function generateShuffledVariants(exam, rawConfig = {}) {
  if (!exam || typeof exam !== 'object' || !Array.isArray(exam.questions)) {
    throw Error('Đề thi chưa có danh sách câu hỏi hợp lệ để chia mã đề.');
  }
  if (!exam.questions.length) {
    throw Error('Đề thi hiện chưa có câu hỏi nào. Hãy thêm ít nhất 1 câu trước khi chia mã đề.');
  }

  const codesInput = Array.isArray(rawConfig.codes) && rawConfig.codes.length
    ? rawConfig.codes
    : generateVariantCodes({
        count: rawConfig.count ?? 4,
        style: rawConfig.codeStyle || '101',
        prefix: rawConfig.codePrefix || '',
        startNumber: rawConfig.codeStart ?? 1,
        padLength: rawConfig.codePad ?? 0,
      });

  const validation = validateVariantCodes(codesInput);
  if (!validation.valid) {
    throw Error(validation.errors[0]);
  }

  const shuffleQuestions = rawConfig.shuffleQuestions !== false;
  const groupMode = rawConfig.groupMode === 'by-level' ? 'by-level' : 'by-part';
  const shuffleOptions = rawConfig.shuffleOptions !== false;
  const shuffleTrueFalseStatements = rawConfig.shuffleTrueFalseStatements !== undefined
    ? Boolean(rawConfig.shuffleTrueFalseStatements)
    : shuffleOptions;
  const autoLockPositionalOptions = rawConfig.autoLockPositionalOptions !== false;
  const lockedQuestionSet = new Set((Array.isArray(rawConfig.lockedQuestionIds) ? rawConfig.lockedQuestionIds : []).map(String));
  const lockedOptionSet = new Set((Array.isArray(rawConfig.lockedOptionIds) ? rawConfig.lockedOptionIds : []).map(String));
  const seed = rawConfig.seed !== undefined && rawConfig.seed !== null && String(rawConfig.seed).trim() !== ''
    ? String(rawConfig.seed)
    : createFreshSeed();

  const sections = partitionExamSections(exam, groupMode);
  const originalSnapshot = clone(exam);
  const seenSignatures = new Set();
  const variants = [];

  for (let idx = 0; idx < validation.codes.length; idx++) {
    const code = validation.codes[idx];
    let chosen = null;
    // Try up to 16 deterministic attempts to avoid duplicate permutations across codes when possible
    for (let attempt = 0; attempt < 16; attempt++) {
      const rng = createSeededRng(`${seed}::${idx}::${code}::${attempt}`);
      const candidate = buildSingleVariant(originalSnapshot, code, rng, {
        sections,
        shuffleQuestions,
        shuffleOptions,
        shuffleTrueFalseStatements,
        autoLockPositionalOptions,
        lockedQuestionSet,
        lockedOptionSet,
      });
      chosen = candidate;
      if (!seenSignatures.has(candidate.signature)) {
        seenSignatures.add(candidate.signature);
        break;
      }
    }
    variants.push({
      index: idx,
      code: chosen.code,
      exam: chosen.exam,
      questionMappings: chosen.questionMappings,
    });
  }

  const answerKeyMatrix = buildAnswerKeyMatrix(originalSnapshot, variants);
  const autoLockedOptionIds = originalSnapshot.questions
    .filter(q => detectPositionDependentOptions(q).locked)
    .map(q => q.id);
  const typeCounts = summarizeExamQuestionTypes(originalSnapshot);
  const unconfirmedAnswerCount = originalSnapshot.questions.filter(q => {
    const t = normalizeQuestionType(q?.type);
    return t !== 'essay' && formatQuestionAnswer(q) === '—';
  }).length;
  const uniqueVariantCount = seenSignatures.size;
  const duplicateVariantCount = Math.max(0, variants.length - uniqueVariantCount);

  return {
    seed,
    config: {
      codes: validation.codes,
      shuffleQuestions,
      groupMode,
      shuffleOptions,
      shuffleTrueFalseStatements,
      autoLockPositionalOptions,
      lockedQuestionIds: [...lockedQuestionSet],
      lockedOptionIds: [...lockedOptionSet],
    },
    originalExam: originalSnapshot,
    sections: sections.map(s => ({
      title: s.title,
      type: s.type,
      category: s.category,
      level: s.level,
      levelLabel: s.levelLabel,
      choiceGroup: s.choiceGroup,
      count: s.indices.length,
      unitCount: s.units.length,
    })),
    variants,
    answerKeyMatrix,
    stats: {
      variantCount: variants.length,
      uniqueVariantCount,
      duplicateVariantCount,
      questionCount: originalSnapshot.questions.length,
      sectionCount: sections.length,
      lockedQuestionCount: originalSnapshot.questions.filter(
        q => q.lockPosition === true || lockedQuestionSet.has(String(q.id || ''))
      ).length,
      autoLockedOptionCount: autoLockedOptionIds.length,
      unconfirmedAnswerCount,
      typeCounts,
    },
  };
}

/**
 * Neutralize spreadsheet formula injection characters before CSV/TSV export.
 */
function safeSpreadsheetCell(raw) {
  const s = String(raw ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/**
 * Convert answer key matrix to tab-separated text (ready to paste into Excel/Google Sheets).
 * @param {ReturnType<typeof buildAnswerKeyMatrix>} matrix
 * @returns {string}
 */
export function answerKeyMatrixToTSV(matrix) {
  const header = ['Câu', ...matrix.codes.map(c => `Mã ${c}`)].join('\t');
  const lines = matrix.rows.map(row =>
    [String(row.questionNumber), ...row.cells.map(cell => safeSpreadsheetCell(cell.answer))].join('\t')
  );
  return [header, ...lines].join('\n');
}

/**
 * Convert answer key matrix to UTF-8 CSV (with BOM for Vietnamese Excel compatibility).
 * @param {ReturnType<typeof buildAnswerKeyMatrix>} matrix
 * @returns {string}
 */
export function answerKeyMatrixToCSV(matrix) {
  const csvCell = val => `"${safeSpreadsheetCell(val).replace(/"/g, '""')}"`;
  const header = ['Câu', ...matrix.codes.map(c => `Mã ${c}`)].map(csvCell).join(',');
  const lines = matrix.rows.map(row =>
    [String(row.questionNumber), ...row.cells.map(cell => cell.answer)].map(csvCell).join(',')
  );
  return '\ufeff' + [header, ...lines].join('\r\n');
}

/**
 * Build clean A4 printable HTML for the Answer Key (comparison matrix + per-code detail).
 * @param {any} originalExam
 * @param {Array<{ code: string, exam: any, questionMappings: any[] }>} variants
 * @param {{ mode?: 'all'|'single', selectedCode?: string }} [opts]
 * @returns {string}
 */
export function buildAnswerKeyPrintHTML(originalExam, variants, opts = {}) {
  const matrix = buildAnswerKeyMatrix(originalExam, variants);
  const title = esc(originalExam?.title || 'Đề thi');
  const subject = esc(originalExam?.subject || '');
  const grade = esc(originalExam?.grade || '');
  const mode = opts.mode === 'single' ? 'single' : 'all';
  const targetVariant = mode === 'single'
    ? variants.find(v => v.code === opts.selectedCode) || variants[0]
    : null;

  const isLandscape = mode === 'all' && matrix.codes.length >= 6;
  const origPlan = buildExamDisplayPlan(originalExam);
  let bodyHTML = '';
  if (mode === 'single' && targetVariant) {
    const varPlan = buildExamDisplayPlan(targetVariant.exam);
    const rowsHtml = targetVariant.questionMappings.map((m, idx) => {
      const pairs = describeMappingPermutation(m);
      const varLbl = varPlan.items[idx]?.fullLabel || `${m.type === 'essay' ? 'Bài' : 'Câu'} ${m.questionNumber}`;
      const origLbl = origPlan.items[Math.max(0, (m.originalNumber || 1) - 1)]?.fullLabel || `Câu ${m.originalNumber}`;
      const note = m.customized ? `${pairs} · Đã chỉnh riêng mã này` : pairs;
      return `<tr><td><b>${esc(varLbl)}</b></td><td><b>${esc(m.variantAnswer)}</b></td><td>${esc(origLbl)} (${esc(m.originalAnswer)})</td><td>${esc(SHORT_TYPE_LABELS[m.category || m.type] || m.type)}</td><td style="text-align:left">${esc(note)}</td></tr>`;
    }).join('');
    bodyHTML = `<h2>Đáp án chi tiết — Mã đề ${esc(targetVariant.code)}</h2>
      <table><thead><tr><th>Câu</th><th>Đáp án đúng</th><th>Đối chiếu đề gốc</th><th>Dạng câu</th><th style="text-align:left">Hoán vị / Ghi chú</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>`;
  } else {
    const headCols = matrix.codes.map(c => `<th>Mã ${esc(c)}</th>`).join('');
    const rowsHtml = matrix.rows.map(row => {
      const cols = row.cells.map(cell => `<td><b>${esc(cell.answer)}</b> <small>(Gốc ${esc(cell.originalLabel || `#${cell.originalNumber}`)}${cell.customized ? ' · Sửa riêng' : ''})</small></td>`).join('');
      return `<tr><th>${esc(row.rowLabel || `Câu ${row.questionNumber}`)}</th>${cols}</tr>`;
    }).join('');
    bodyHTML = `<h2>Bảng tổng hợp đáp án tất cả mã đề (${matrix.codes.map(c => `Mã ${esc(c)}`).join(', ')})</h2>
      <table><thead><tr><th>Câu</th>${headCols}</tr></thead><tbody>${rowsHtml}</tbody></table>`;
  }

  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Bảng đáp án · ${title}</title>
<style>
@page{size:${isLandscape ? 'A4 landscape' : 'A4'};margin:${isLandscape ? '12mm' : '16mm'}}
body{font-family:"Times New Roman",Times,serif;color:#111;font-size:${isLandscape ? '11.5pt' : '13pt'};line-height:1.4;margin:0;padding:12px}
h1{font-size:16pt;margin:0 0 4px;text-align:center;text-transform:uppercase}
.sub{text-align:center;margin:0 0 14px;color:#333;font-size:12pt}
h2{font-size:13.5pt;margin:14px 0 8px}
table{width:100%;border-collapse:collapse;font-size:${isLandscape ? '10pt' : '11.5pt'}}
th,td{border:1px solid #444;padding:${isLandscape ? '4px 6px' : '6px 8px'};text-align:center;vertical-align:middle}
th{background:#edf3fa;font-weight:700}
small{color:#555;font-size:9pt}
</style></head><body>
<h1>BẢNG ĐÁP ÁN MÃ ĐỀ</h1>
<p class="sub">${title}${subject ? ` · Môn ${subject}` : ''}${grade ? ` · Lớp ${grade}` : ''}</p>
${bodyHTML}
</body></html>`;
}

/**
 * Extract editable numeric tokens (integers and decimals) from plain text or LaTeX math,
 * capturing surrounding context so teachers can tweak numbers/parameters per exam code.
 *
 * @param {string} rawText
 * @returns {Array<{ index: number, value: string, start: number, end: number, before: string, after: string, inMath: boolean, isExponent: boolean, isSubscript: boolean }>}
 */
export function extractEditableNumbers(rawText) {
  const text = String(rawText ?? '');
  if (!text) return [];
  const mathRanges = [];
  const mathRe = /\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g;
  let m;
  while ((m = mathRe.exec(text)) !== null) {
    mathRanges.push([m.index, m.index + m[0].length]);
  }
  const isInsideMath = pos => mathRanges.some(([s, e]) => pos >= s && pos < e);

  const tokens = [];
  const numRe = /\d+(?:[.,]\d+)?/g;
  while ((m = numRe.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const prev = start > 0 ? text[start - 1] : '';
    const next = end < text.length ? text[end] : '';
    // Skip digits embedded inside alphanumeric identifiers like "x1" in LaTeX commands or words like "CO2" only when preceded by a backslash command
    if (prev === '\\') continue;
    // Skip URL/hex-like tokens
    if (/[A-Za-zÀ-ỹ]/.test(prev) && /[A-Za-zÀ-ỹ]/.test(next) && !isInsideMath(start)) continue;
    const beforeRaw = text.slice(Math.max(0, start - 18), start);
    const afterRaw = text.slice(end, Math.min(text.length, end + 18));
    const trimmedBefore = beforeRaw.trimEnd();
    const isExponent = /\^(?:\{)?$/.test(trimmedBefore);
    const isSubscript = /_(?:\{)?$/.test(trimmedBefore);
    tokens.push({
      index: tokens.length,
      value: m[0],
      start,
      end,
      before: beforeRaw.replace(/\s+/g, ' '),
      after: afterRaw.replace(/\s+/g, ' '),
      inMath: isInsideMath(start),
      isExponent,
      isSubscript,
    });
  }
  return tokens;
}

/**
 * Apply numeric token replacements (keyed by token index) safely from right to left.
 * @param {string} rawText
 * @param {Record<number, string> | Map<number, string>} edits
 * @returns {string}
 */
export function applyNumericEditsToText(rawText, edits) {
  const text = String(rawText ?? '');
  const tokens = extractEditableNumbers(text);
  if (!tokens.length || !edits) return text;
  const getEdit = idx => (edits instanceof Map ? edits.get(idx) : edits[idx]);
  let out = text;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const replacement = getEdit(i);
    if (replacement === undefined || replacement === null) continue;
    const clean = String(replacement).trim();
    if (!clean || clean === tokens[i].value) continue;
    out = out.slice(0, tokens[i].start) + clean + out.slice(tokens[i].end);
  }
  return out;
}

/**
 * Apply numeric token edits directly inside a TipTap richDoc (preserving images,
 * tables, marks, and block IDs) whenever `documentPlain(doc) === originalText`.
 *
 * @param {any} doc
 * @param {string} originalText
 * @param {Record<number, string> | Map<number, string>} edits
 * @returns {any|null}
 */
export function applyNumericEditsToRichDoc(doc, originalText, edits) {
  if (!doc || typeof doc !== 'object') return null;
  const plainDoc = documentPlain(doc);
  const srcText = String(originalText || '');
  let baseShift = 0;
  if (plainDoc !== srcText) {
    const trimmedSrc = srcText.trim();
    if (!trimmedSrc || plainDoc.trim() !== trimmedSrc) return null;
    const idxInDoc = plainDoc.indexOf(trimmedSrc);
    const idxInSrc = srcText.indexOf(trimmedSrc);
    if (idxInDoc < 0 || idxInSrc < 0) return null;
    baseShift = idxInDoc - idxInSrc;
  }
  const tokens = extractEditableNumbers(srcText);
  if (!tokens.length || !edits) return clone(doc);
  const getEdit = idx => (edits instanceof Map ? edits.get(idx) : edits[idx]);
  const activeEdits = tokens
    .map(tok => ({
      ...tok,
      start: tok.start + baseShift,
      end: tok.end + baseShift,
      nextVal: getEdit(tok.index),
    }))
    .filter(tok => tok.nextVal !== undefined && tok.nextVal !== null && String(tok.nextVal).trim() !== '' && String(tok.nextVal).trim() !== tok.value)
    .map(tok => ({ ...tok, nextVal: String(tok.nextVal).trim() }));
  if (!activeEdits.length) return clone(doc);

  const nextDoc = clone(doc);
  let cursor = 0;

  const applySpansInString = (str, baseOffset) => {
    const endOffset = baseOffset + str.length;
    const overlapping = activeEdits.filter(e => e.start >= baseOffset && e.end <= endOffset);
    if (!overlapping.length) return str;
    let out = str;
    for (let i = overlapping.length - 1; i >= 0; i--) {
      const e = overlapping[i];
      const relStart = e.start - baseOffset;
      const relEnd = e.end - baseOffset;
      out = out.slice(0, relStart) + e.nextVal + out.slice(relEnd);
    }
    return out;
  };

  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text') {
      const s = String(node.text || '');
      node.text = applySpansInString(s, cursor);
      cursor += s.length;
      return;
    }
    if (node.type === 'mathInline') {
      const latex = node.attrs?.latex == null ? '' : String(node.attrs.latex);
      if (!latex.trim()) return;
      const delim = node.attrs?.display ? '$$' : '$';
      const innerStart = cursor + delim.length;
      node.attrs = { ...node.attrs, latex: applySpansInString(latex, innerStart) };
      cursor += delim.length * 2 + latex.length;
      return;
    }
    if (node.type === 'hardBreak') {
      cursor += 1;
      return;
    }
    if (node.type === 'image' || node.type === 'horizontalRule') return;
    const children = Array.isArray(node.content) ? node.content : [];
    const sep = node.type === 'tableRow'
      ? ' | '
      : ['doc', 'blockquote', 'listItem', 'bulletList', 'orderedList', 'table', 'tableCell', 'tableHeader'].includes(node.type)
        ? '\n'
        : '';
    children.forEach((child, i) => {
      if (i > 0 && sep) cursor += sep.length;
      walk(child);
    });
  };

  walk(nextDoc);
  return nextDoc;
}

/**
 * Deterministically propose clean numeric parameter tweaks for a variant code
 * (skips subscripts and preserves positive exponents so formulas stay structurally valid).
 *
 * @param {ReturnType<typeof extractEditableNumbers>} tokens
 * @param {string} seedStr
 * @returns {Record<number, string>}
 */
export function suggestNumericVariantEdits(tokens, seedStr = '101') {
  const rng = createSeededRng(`num-suggest::${seedStr}`);
  const out = {};
  for (const tok of tokens || []) {
    if (tok.isSubscript || tok.isExponent) continue;
    const hasComma = tok.value.includes(',');
    const norm = tok.value.replace(',', '.');
    const num = Number(norm);
    if (!Number.isFinite(num)) continue;
    if (Number.isInteger(num)) {
      const deltas = num <= 1 ? [1, 2, 3] : num <= 5 ? [1, 2, -1, 3] : [1, 2, -1, -2, 3];
      const delta = deltas[Math.floor(rng() * deltas.length)] || 1;
      const nextNum = Math.max(1, num + delta);
      if (nextNum !== num) out[tok.index] = String(nextNum);
    } else {
      const decPlaces = (norm.split('.')[1] || '').length;
      const step = Math.pow(10, -Math.min(2, decPlaces)) * (rng() < 0.5 ? 5 : 2);
      const nextNum = Math.max(step, Number((num + step).toFixed(decPlaces)));
      const formatted = nextNum.toFixed(decPlaces);
      out[tok.index] = hasComma ? formatted.replace('.', ',') : formatted;
    }
  }
  return out;
}

/**
 * Convert a question object cleanly to a target display category
 * ('mcq' | 'multi' | 'truefalse' | 'short' | 'essay') without losing stem/images/explanation.
 *
 * @param {any} rawQuestion
 * @param {'mcq'|'multi'|'truefalse'|'short'|'essay'} targetCategory
 */
export function convertQuestionToCategory(rawQuestion, targetCategory) {
  const q = clone(rawQuestion || {});
  const cat = ['mcq', 'multi', 'truefalse', 'short', 'essay'].includes(targetCategory) ? targetCategory : 'mcq';
  const prevCat = resolveQuestionCategory(q);
  if (cat === prevCat) return q;

  delete q.multiSelect;
  delete q.allowMultiple;
  delete q.answers;
  delete q.correctAnswers;

  if (cat === 'mcq') {
    q.type = 'mcq';
    if (!Array.isArray(q.options) || q.options.length < 2) {
      q.options = ['Phương án A', 'Phương án B', 'Phương án C', 'Phương án D'];
      q.optionDocs = [null, null, null, null];
    }
    const curAns = extractMcqCorrectIndices(q);
    q.answer = curAns.length ? curAns[0] : 0;
    q.answerKnown = true;
    delete q.truthValues;
  } else if (cat === 'multi') {
    q.type = 'mcq';
    q.multiSelect = true;
    if (!Array.isArray(q.options) || q.options.length < 2) {
      q.options = ['Phương án A', 'Phương án B', 'Phương án C', 'Phương án D'];
      q.optionDocs = [null, null, null, null];
    }
    const curAns = extractMcqCorrectIndices(q);
    q.answers = curAns.length ? curAns : [0];
    q.answer = q.answers[0];
    q.answerKnown = true;
    delete q.truthValues;
  } else if (cat === 'truefalse') {
    q.type = 'truefalse';
    if (!Array.isArray(q.options) || q.options.length < 2) {
      q.options = ['Nhận định a', 'Nhận định b', 'Nhận định c', 'Nhận định d'];
      q.optionDocs = [null, null, null, null];
    }
    q.truthValues = q.options.map((_, i) => (Array.isArray(q.truthValues) && typeof q.truthValues[i] === 'boolean' ? q.truthValues[i] : i % 2 === 0));
    q.answer = q.truthValues.map(v => (v ? 'Đ' : 'S')).join('');
    q.answerKnown = true;
  } else if (cat === 'short') {
    q.type = 'short';
    q.options = [];
    q.optionDocs = [];
    delete q.truthValues;
    q.answerText = extractShortAnswerText(q) || '';
    q.answer = q.answerText;
    q.answerKnown = Boolean(q.answerText);
  } else if (cat === 'essay') {
    q.type = 'essay';
    q.options = [];
    q.optionDocs = [];
    delete q.truthValues;
    q.answer = null;
    q.answerKnown = false;
    if (!Array.isArray(q.rubric)) q.rubric = [];
  }
  return q;
}

/**
 * Apply per-code question overrides onto a shuffle result (non-mutating on `originalExam`),
 * refreshing questionMappings and answerKeyMatrix so preview, answer key, and ZIP export match 100%.
 *
 * @param {ReturnType<typeof generateShuffledVariants>} baseResult
 * @param {Record<string, Record<string, any>>} overridesByCode
 * @param {{ partNumbering?: 'continuous'|'per_part'|null }} [opts]
 */
export function applyVariantOverridesToResult(baseResult, overridesByCode = {}, opts = {}) {
  if (!baseResult || !Array.isArray(baseResult.variants)) return baseResult;
  const partNumbering = opts?.partNumbering || null;
  const origExam = clone(baseResult.originalExam);
  if (partNumbering) {
    origExam.layout = { ...(origExam.layout || {}), partNumbering };
  }
  const origById = new Map();
  (origExam.questions || []).forEach((q, idx) => {
    if (q?.id != null) origById.set(String(q.id), { idx, q });
  });

  const variants = baseResult.variants.map(v => {
    const codeOverrides = overridesByCode?.[v.code] || null;
    const vExam = clone(v.exam);
    if (partNumbering) {
      vExam.layout = { ...(vExam.layout || {}), partNumbering };
    }
    const vMappings = (v.questionMappings || []).map((m, qIdx) => {
      const nextM = { ...m, customized: false };
      const q = vExam.questions?.[qIdx];
      if (!q) return nextM;
      const qid = String(q.id || '');
      const patch = codeOverrides && qid ? codeOverrides[qid] : null;
      if (patch && typeof patch === 'object') {
        const merged = { ...q, ...clone(patch), id: q.id };
        vExam.questions[qIdx] = merged;
        const nextType = normalizeQuestionType(merged.type);
        const nextCat = resolveQuestionCategory(merged);
        const origEntry = origById.get(qid);
        const origQ = origEntry?.q || q;
        nextM.type = nextType;
        nextM.category = nextCat;
        nextM.variantAnswer = formatQuestionAnswer(merged);
        nextM.rubricSummary = formatEssayRubricSummary(merged);
        nextM.originalAnswer = formatQuestionAnswer(origQ);
        nextM.customized = true;
      }
      return nextM;
    });
    return {
      ...v,
      exam: vExam,
      questionMappings: vMappings,
    };
  });

  const answerKeyMatrix = buildAnswerKeyMatrix(origExam, variants);
  return {
    ...baseResult,
    originalExam: origExam,
    variants,
    answerKeyMatrix,
  };
}
