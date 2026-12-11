import { esc, clone, usesTable, linkedDataLabels, dataChartSVG, resolveIndependentVerdict, formatQuestionAnswerText } from './core.js';
import { richTextHTML, mathParts } from './math-content.js';
import { canonicalMathLatex } from './math-notation.js';
import { runsHTML, notationRichDocument } from './editor.js';
import { renderRichDocument, documentPlain } from './rich-document.js';
import { renderFigure } from './geometry.js';
import { tableCellHTML, renderMarkdownKatexHTML } from './reference.js';
import { normalizeExamPresetKey } from './exam-paper-preset.js';
import { redactExamForStudent } from './vip-tools.js';

const SAFE_PRINT_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function normalizePrintType(rawType) {
  const s = String(rawType || '').trim().toLowerCase();
  if (s === 'truefalse' || s === 'true_false' || s === 'tf') return 'truefalse';
  if (s === 'short' || s === 'short_answer' || s === 'shortanswer') return 'short';
  if (s === 'essay') return 'essay';
  return 'mcq';
}

function formatViPoints(points) {
  const num = Number(points);
  return Number.isFinite(num) && num > 0 ? num.toLocaleString('vi-VN') : '';
}

function renderInlineOrRich(text, doc = null, runs = null) {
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

function stripDocLeadingPrefix(doc, prefixRe) {
  if (!doc || typeof doc !== 'object') return doc;
  const copy = clone(doc);
  let state = 'seeking'; // 'seeking' | 'trimNextSpace' | 'done'
  const walk = node => {
    if (state === 'done' || !node || typeof node !== 'object') return;
    if (node.type === 'text' && typeof node.text === 'string') {
      if (state === 'seeking') {
        if (!node.text.trim()) return;
        const m = node.text.match(prefixRe);
        if (m) {
          const hadTrailingSpace = /\s$/.test(m[0]);
          node.text = node.text.slice(m[0].length);
          state = hadTrailingSpace || node.text.length > 0 ? 'done' : 'trimNextSpace';
        } else {
          state = 'done';
        }
        return;
      }
      if (state === 'trimNextSpace') {
        node.text = node.text.replace(/^[ \t]+/, '');
        state = 'done';
      }
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
        if (state === 'done') break;
      }
    }
  };
  walk(copy);
  return copy;
}

export function formatPrintOptionParts(rawOption, optionDoc, qType, index, layout = null) {
  const raw = String(rawOption ?? '');
  const trimmed = raw.trim();
  if (qType === 'truefalse') {
    const tfMatch = trimmed.match(/^([a-dA-D])\s*([.)/])\s*([\s\S]*)$/);
    if (tfMatch && (/\s/.test(trimmed.slice(tfMatch[1].length + 1, tfMatch[1].length + 3)) || !tfMatch[3])) {
      const prefix = `${tfMatch[1].toLowerCase()}${tfMatch[2]}`;
      const cleanText = raw.replace(/^\s*[a-dA-D]\s*[.)/]\s*/, '');
      const hasMatchingDoc = optionDoc && documentPlain(optionDoc) === raw;
      const cleanDoc = hasMatchingDoc ? stripDocLeadingPrefix(optionDoc, /^\s*[a-dA-D]\s*[.)/]\s*/) : null;
      return {
        prefix,
        bodyHTML: cleanDoc ? renderRichDocument(notationRichDocument(cleanDoc)) : renderInlineOrRich(cleanText),
        plainBody: cleanText.trim(),
      };
    }
    const letter = String.fromCharCode(97 + index);
    const defaultTfSep = layout?.optionLabelStyle === 'lower-slash' ? '/' : ')';
    return {
      prefix: `${letter}${defaultTfSep}`,
      bodyHTML: renderInlineOrRich(raw, optionDoc),
      plainBody: trimmed,
    };
  }
  const mcqMatch = trimmed.match(/^([A-Fa-f])\s*([.)/])(?:\s+([\s\S]*)|$)$/);
  const expectedUpper = String.fromCharCode(65 + index);
  const expectedLower = String.fromCharCode(97 + index);
  if (mcqMatch && mcqMatch[1].toUpperCase() === expectedUpper) {
    const rawLetter = mcqMatch[1];
    const rawSep = mcqMatch[2];
    const isLower = rawLetter === rawLetter.toLowerCase();
    const sep = rawSep === '/' ? '/' : (isLower && rawSep === ')' ? ')' : '.');
    const letter = (rawSep === '/' || (isLower && rawSep === ')')) && isLower ? expectedLower : expectedUpper;
    const prefix = `${letter}${sep}`;
    const cleanText = raw.replace(/^\s*[A-Fa-f]\s*[.)/]\s*/, '');
    const hasMatchingDoc = optionDoc && documentPlain(optionDoc) === raw;
    const cleanDoc = hasMatchingDoc ? stripDocLeadingPrefix(optionDoc, /^\s*[A-Fa-f]\s*[.)/]\s*/) : null;
    return {
      prefix,
      bodyHTML: cleanDoc ? renderRichDocument(notationRichDocument(cleanDoc)) : renderInlineOrRich(cleanText),
      plainBody: cleanText.trim(),
    };
  }
  const defaultPrefix = layout?.optionLabelStyle === 'lower-slash'
    ? `${expectedLower}/`
    : `${expectedUpper}.`;
  return {
    prefix: defaultPrefix,
    bodyHTML: renderInlineOrRich(raw, optionDoc),
    plainBody: trimmed,
  };
}

export function estimateOptionVisualLength(rawText) {
  const s = String(rawText ?? '').trim();
  if (!s) return 0;
  if (/[\r\n]|\$\$|\\\[|\\begin\{/.test(s)) return 999;
  const approx = mathParts(s)
    .map(p => {
      if (!p.latex) return p.text;
      if (p.display) return ' '.repeat(120);
      return p.latex
        .replace(/\\(?:frac|dfrac|tfrac)\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
        .replace(/\\sqrt(?:\[[^\]]*\])?\{([^{}]*)\}/g, '√$1')
        .replace(/\\(?:mathrm|mathbf|mathit|text|operatorname|mathbb|mathcal)\{([^{}]*)\}/g, '$1')
        .replace(/\\[A-Za-z]+/g, 'X')
        .replace(/[{}^_\\]/g, '');
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return approx.length;
}

function printOptions(question) {
  return Array.isArray(question?.options) && question.options.length
    ? question.options
    : (Array.isArray(question?.optionDocs) ? question.optionDocs.map(documentPlain) : []);
}

function docContainsBlockMedia(node) {
  if (!node || typeof node !== 'object') return false;
  if (['image', 'table', 'bulletList', 'orderedList', 'codeBlock'].includes(node.type)) return true;
  return Array.isArray(node.content) && node.content.some(docContainsBlockMedia);
}

export function choosePrintOptionColumns(question, layout = null) {
  const qType = normalizePrintType(question?.type);
  const options = printOptions(question);
  if (!options.length || qType === 'short' || qType === 'essay') return 1;
  if (qType === 'truefalse') return 1;
  if (layout?.mcqLayout === 'fixed' && [1, 2, 4].includes(Number(layout?.mcqColumns))) {
    return Number(layout.mcqColumns);
  }
  const docs = Array.isArray(question?.optionDocs) ? question.optionDocs : [];
  let maxLen = 0;
  for (let j = 0; j < options.length; j++) {
    const doc = docs[j];
    if (doc && (docContainsBlockMedia(doc) || (Array.isArray(doc.content) && doc.content.length > 1))) {
      return 1;
    }
    const { plainBody } = formatPrintOptionParts(options[j], doc, qType, j, layout);
    const len = estimateOptionVisualLength(plainBody);
    if (len > maxLen) maxLen = len;
  }
  if (options.length === 4 && maxLen <= 21) return 4;
  if (maxLen <= 46) return 2;
  return 1;
}

function resolveQuestionPassageForPrint(exam, q) {
  const pid = q?.passageId == null ? '' : String(q.passageId).trim();
  const group = pid && Array.isArray(exam?.passages) ? exam.passages.find(p => p && String(p.id).trim() === pid) : null;
  if (pid === 'exam-listening' && !String(q?.passageText || group?.text || '').trim()) return null;
  const title = String(q?.passageTitle || group?.title || '').trim();
  const text = String(q?.passageText || group?.text || group?.passageText || '').trim();
  if (!title && !text) return null;
  return { key: `${pid}::${title}::${text}`, title, text };
}

function mergeLabelIntoStemHTML(labelHTML, stemHTML) {
  if (!stemHTML.trim()) {
    return `<p class="print-q-stem">${labelHTML}</p>`;
  }
  const pMatch = stemHTML.match(/^(\s*<p(?:\s[^>]*)?>)([\s\S]*)$/i);
  if (pMatch) {
    const openTag = pMatch[1].includes('class=')
      ? pMatch[1].replace(/class="([^"]*)"/i, 'class="$1 print-q-stem"')
      : pMatch[1].replace(/^(\s*<p)/i, '$1 class="print-q-stem"');
    return `${openTag}${labelHTML} ${pMatch[2]}`;
  }
  return `<div class="print-q-stem">${labelHTML} ${stemHTML}</div>`;
}

function renderQuestionAssetsForPrint(q) {
  const parts = [];
  for (const f of q?.formulas || []) {
    if (!f?.latex) continue;
    const delim = f.display === false ? '$' : '$$';
    parts.push(`<div class="print-formula">${richTextHTML(`${delim}${canonicalMathLatex(f.latex)}${delim}`, { normalize: false })}</div>`);
  }
  for (const tbl of q?.tables || []) {
    const rows = Array.isArray(tbl?.rows) ? tbl.rows : [];
    const headers = Array.isArray(tbl?.headers) ? tbl.headers : [];
    const caption = String(tbl?.caption || tbl?.title || '').trim();
    if (!rows.length && !headers.length) continue;
    parts.push(
      `<table class="print-table">${caption ? `<caption>${renderInlineOrRich(caption)}</caption>` : ''}${headers.length ? `<thead><tr>${headers.map(h => `<th>${tableCellHTML(h)}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.map(r => `<tr>${(Array.isArray(r) ? r : []).map(c => `<td>${tableCellHTML(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
    );
  }
  for (const im of q?.images || []) {
    if (typeof im?.data === 'string' && SAFE_PRINT_IMAGE_RE.test(im.data.trim())) {
      const imgAlign = ['left', 'center', 'right'].includes(im.align) ? im.align : 'center';
      const w = Number(im.width);
      const wStyle = Number.isFinite(w) && w >= 80 ? ` style="width:${Math.min(680, Math.round(w))}px;max-width:100%;height:auto"` : '';
      parts.push(
        `<figure class="print-figure is-align-${imgAlign}"><img src="${esc(im.data.trim())}" alt="${esc(im.caption || 'Hình câu hỏi')}"${wStyle}>${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''}</figure>`,
      );
    }
  }
  const allPrintFigures = [
    ...(q?.figure && typeof q.figure === 'object' ? [q.figure] : []),
    ...(Array.isArray(q?.figures) ? q.figures.filter(fig => fig && typeof fig === 'object') : []),
  ];
  for (const fig of allPrintFigures) {
    try {
      const width = Math.min(640, Math.max(180, Number(fig.width) || 420));
      parts.push(
        `<figure class="print-figure" style="max-width:${width}px">${renderFigure(fig)}${fig.caption ? `<figcaption>${esc(fig.caption)}</figcaption>` : ''}</figure>`,
      );
    } catch { }
  }
  return parts.join('');
}

function renderTeacherAnswerForPrint(q, layout = null) {
  const qType = normalizePrintType(q?.type);
  let ansText = '';
  if (qType === 'mcq') {
    ansText = q?.answerKnown !== false && Number.isInteger(q?.answer) && q.answer >= 0
      ? `Đáp án: ${String.fromCharCode(65 + q.answer)}`
      : 'Đáp án: Chưa xác nhận';
  } else if (qType === 'truefalse') {
    const vals = Array.isArray(q?.truthValues) && q.truthValues.length ? q.truthValues : Array.isArray(q?.answer) ? q.answer : [];
    ansText = 'Đáp án: ' + [0, 1, 2, 3].map(j => `${String.fromCharCode(97 + j)}) ${vals[j] === true ? 'Đúng' : vals[j] === false ? 'Sai' : '?'}`).join(' · ');
  } else if (qType === 'short') {
    ansText = `Đáp án: ${String(q?.answerText ?? q?.answer ?? '').trim() || 'Chưa xác nhận'}`;
  } else {
    ansText = 'Hướng dẫn giải & thang điểm';
  }
  const rawSolMode = String(layout?.solutionMode || 'both').trim().toLowerCase();
  const solMode = ['short', 'steps', 'both'].includes(rawSolMode) ? rawSolMode : 'both';
  const explRaw = String(q?.explanation || '').trim() ? q.explanation : documentPlain(q?.explanationDoc);
  const steps = Array.isArray(q?.solutionSteps) ? q.solutionSteps.map(s => String(s || '').replace(/^Bước\s*\d+\s*[:.)-]\s*/i, '').trim()).filter(Boolean) : [];
  const showShort = solMode !== 'steps' || !steps.length;
  const showSteps = (solMode === 'both' || solMode === 'steps') && steps.length > 0;
  const rubric = Array.isArray(q?.rubric) ? q.rubric : [];
  const optNoteHTML = q?.variantOptionNote ? `<div class="print-teacher-note"><i>${esc(q.variantOptionNote)}</i></div>` : '';
  const cleanTeacher = Boolean(layout?.teacherCleanRubric);
  let indHTML = '';
  if (!cleanTeacher && q?.independentCheck && typeof q.independentCheck === 'object') {
    const ic = q.independentCheck;
    const verdict = resolveIndependentVerdict(ic);
    const vLabel = verdict === 'matched' ? 'Khớp đáp án' : verdict === 'inconclusive' ? 'Chưa đủ căn cứ' : 'Lệch đối chiếu';
    const rawIndAns = ic.answer ?? ic.answerIndex ?? ic.correctAnswer;
    const indAns = rawIndAns !== undefined && rawIndAns !== null ? formatQuestionAnswerText(rawIndAns, qType) : '';
    const indSol = String(ic.solution || ic.explanation || '').trim();
    indHTML = `<div class="print-independent-box"><b>Đối chiếu giải độc lập (${esc(vLabel)})${indAns ? ` — Đáp án: ${esc(indAns)}` : ''}</b>${indSol ? `<div class="print-teacher-expl">${renderMarkdownKatexHTML(indSol)}</div>` : ''}</div>`;
  }
  return `<div class="print-teacher-box">${optNoteHTML}<div class="print-teacher-ans"><b>${esc(ansText)}</b></div>${showShort && explRaw ? `<div class="print-teacher-expl">${renderMarkdownKatexHTML(explRaw)}</div>` : ''}${showSteps ? `<ol class="print-teacher-steps">${steps.map((s, idx) => `<li><b>Bước ${idx + 1}:</b> ${renderMarkdownKatexHTML(s)}</li>`).join('')}</ol>` : ''}${rubric.length ? `<table class="print-table print-rubric-table"><thead><tr><th>Nội dung chấm</th><th class="num">Điểm</th></tr></thead><tbody>${rubric.map(r => `<tr><td>${renderMarkdownKatexHTML(String(r?.text ?? r?.step ?? ''))}</td><td class="num">${esc(formatViPoints(r?.points ?? (r?.pointsQ4 != null ? Number(r.pointsQ4) / 4 : null)) || String(r?.points ?? ''))}</td></tr>`).join('')}</tbody></table>` : ''}${indHTML}</div>`;
}

function buildHeaderHTML(e, teacher) {
  const l = e?.layout || {};
  const presetKey = normalizeExamPresetKey(l.examPreset || e?.examPreset);
  const isSchoolPreset = presetKey !== 'classic';
  const explicitOfficial = typeof l.officialHeader === 'boolean'
    ? l.officialHeader
    : (typeof e?.officialHeader === 'boolean' ? e.officialHeader : null);
  const rawDept = String(e?.department || '').trim();
  const dept = rawDept && !/^đơn vị quản lý$/iu.test(rawDept) ? rawDept : '';
  const rawSchool = String(e?.school || '')
    .replace(/\s*[•·-]\s*BẢN\s*DEMO\b/iu, '')
    .trim();
  const school = rawSchool && !/^(?:trường\s*học|tên\s*trường)$/iu.test(rawSchool) ? rawSchool : '';
  const team = String(e?.teacherTeam || '').trim();
  const variantCode = String(e?.variantCode || e?.examCode || '').trim();
  const wf = String(e?.workflowStatus || '').trim().toLowerCase();
  const boxLabel = variantCode
    ? (/^mã\s*đề/iu.test(variantCode) ? variantCode : `Mã đề ${variantCode}`)
    : (l.officialLabel
      || (e?.sample ? 'Đề tham khảo' : (wf === 'approved' || wf === 'printed' || e?.approvalStatus === 'approved') ? 'Đề chính thức' : 'Đề tham khảo'));

  const period = String(e?.examPeriod || '').trim();
  const rawTitle = String(e?.title || 'ĐỀ KIỂM TRA').trim();
  const mainTitle = (period || rawTitle).toLocaleUpperCase('vi-VN');
  const rawYear = String(e?.academicYear || '').trim();
  const yearLine = rawYear
    ? (/^năm\s*học/iu.test(rawYear) ? rawYear : `Năm học ${rawYear}`).replace(/\s*-\s*/g, ' – ')
    : '';
  const subject = String(e?.subject || 'Môn học').trim();
  const grade = String(e?.grade || '').trim();
  const subjectLine = grade ? `Môn: ${subject} – Lớp ${grade}` : `Môn: ${subject}`;
  const minutes = Number(e?.minutes) || 45;
  const showAdminHeader = explicitOfficial === false
    ? false
    : (explicitOfficial === true || isSchoolPreset || Boolean(dept || variantCode || team || period || rawYear));

  if (!showAdminHeader) {
    return `<header class="print-exam-header is-compact">
  <div class="print-header-right">
    <h1 class="print-exam-title">${esc(mainTitle)}</h1>
    ${yearLine ? `<div class="print-year-line">${esc(yearLine)}</div>` : ''}
    <div class="print-subject-line">${esc(subjectLine)}</div>
    <div class="print-time-line">Thời gian làm bài: ${esc(String(minutes))} phút</div>
    ${variantCode ? `<div class="print-official-box">${esc(boxLabel)}</div>` : ''}
    ${teacher ? '<div class="print-role-badge">BẢN GIÁO VIÊN — ĐÁP ÁN &amp; HƯỚNG DẪN CHẤM</div>' : ''}
  </div>
</header>`;
  }

  return `<header class="print-exam-header">
  <div class="print-header-left">
    ${dept ? `<div class="print-org-line">${esc(dept.toLocaleUpperCase('vi-VN'))}</div>` : ''}
    <div class="print-school-line">${esc((school || 'TRƯỜNG THPT').toLocaleUpperCase('vi-VN'))}</div>
    ${team ? `<div class="print-team-line">${esc(team.toLocaleUpperCase('vi-VN'))}</div>` : ''}
    <div class="print-official-box">${esc(boxLabel)}</div>
  </div>
  <div class="print-header-right">
    <h1 class="print-exam-title">${esc(mainTitle)}</h1>
    ${yearLine ? `<div class="print-year-line">${esc(yearLine)}</div>` : ''}
    <div class="print-subject-line">${esc(subjectLine)}</div>
    <div class="print-time-line">Thời gian làm bài: ${esc(String(minutes))} phút</div>
    ${teacher ? '<div class="print-role-badge">BẢN GIÁO VIÊN — ĐÁP ÁN &amp; HƯỚNG DẪN CHẤM</div>' : ''}
  </div>
</header>`;
}

function readExportDialogPrintOverrides() {
  if (typeof document === 'undefined') return null;
  const dlg = document.querySelector('#dialog[open]');
  if (!dlg) return null;
  const presetSel = dlg.querySelector('#export-exam-preset');
  const officialEl = dlg.querySelector('#export-official-header');
  const solModeEl = dlg.querySelector('#export-solution-mode');
  if (!presetSel && !officialEl && !solModeEl) return null;

  const examPatch = {};
  const layoutPatch = {};
  if (presetSel?.value) layoutPatch.examPreset = normalizeExamPresetKey(presetSel.value);
  if (officialEl) layoutPatch.officialHeader = Boolean(officialEl.checked);
  if (solModeEl?.value) layoutPatch.solutionMode = solModeEl.value;

  const strInputs = [
    ['#export-header-department', 'department'],
    ['#export-header-school', 'school'],
    ['#export-header-team', 'teacherTeam'],
    ['#export-exam-period', 'examPeriod'],
    ['#export-academic-year', 'academicYear'],
    ['#export-class-label', 'classLabel'],
  ];
  for (const [sel, key] of strInputs) {
    const el = dlg.querySelector(sel);
    if (el) examPatch[key] = String(el.value || '').trim();
  }
  const codeEl = dlg.querySelector('#export-exam-code');
  if (codeEl) {
    const codeVal = String(codeEl.value || '').trim();
    examPatch.variantCode = codeVal;
    examPatch.examCode = codeVal;
  }
  const boolInputs = [
    ['#export-show-score-box', 'showScoreBox'],
    ['#export-write-on-paper', 'writeOnPaper'],
    ['#export-teacher-clean-rubric', 'teacherCleanRubric'],
    ['#export-show-signature', 'showSignatureBlock'],
    ['#export-show-page-numbers', 'showPageNumbers'],
  ];
  for (const [sel, key] of boolInputs) {
    const el = dlg.querySelector(sel);
    if (el) layoutPatch[key] = Boolean(el.checked);
  }
  const partGroupingEl = dlg.querySelector('#export-part-grouping');
  if (partGroupingEl) layoutPatch.partGrouping = partGroupingEl.checked ? 'auto' : 'none';
  return { examPatch, layoutPatch };
}

function applyPrintOptionsToExam(rawExam, options = {}) {
  const sourceExam = clone({ ...(rawExam || {}), undo: [], redo: [], history: [], chat: [], docs: [] });
  sourceExam.layout = { ...(sourceExam.layout && typeof sourceExam.layout === 'object' ? sourceExam.layout : {}) };

  const hc = options?.headerConfig && typeof options.headerConfig === 'object' ? options.headerConfig : null;
  if (hc) {
    for (const key of ['department', 'school', 'teacherTeam', 'examPeriod', 'academicYear', 'classLabel']) {
      if (key in hc) sourceExam[key] = String(hc[key] || '').trim();
    }
    if ('variantCode' in hc) {
      const vc = String(hc.variantCode || '').trim();
      if (vc || !sourceExam.variantCode) {
        sourceExam.variantCode = vc;
        sourceExam.examCode = vc;
      }
    }
    for (const lKey of ['examPreset', 'officialHeader', 'showScoreBox', 'writeOnPaper', 'partGrouping', 'partNumbering', 'teacherCleanRubric', 'showSignatureBlock', 'showPageNumbers', 'solutionMode']) {
      if (lKey in hc && hc[lKey] !== undefined) sourceExam.layout[lKey] = hc[lKey];
    }
  }
  if (options?.layout && typeof options.layout === 'object') {
    Object.assign(sourceExam.layout, clone(options.layout));
  }
  if (typeof options?.examPreset === 'string' && options.examPreset.trim()) {
    sourceExam.layout.examPreset = normalizeExamPresetKey(options.examPreset);
  }
  if (typeof options?.officialHeader === 'boolean') {
    sourceExam.layout.officialHeader = options.officialHeader;
  }
  if (typeof options?.solutionMode === 'string' && ['short', 'steps', 'both'].includes(options.solutionMode.trim().toLowerCase())) {
    sourceExam.layout.solutionMode = options.solutionMode.trim().toLowerCase();
  }
  if (typeof options?.classLabel === 'string') {
    sourceExam.classLabel = options.classLabel.trim();
  }
  return sourceExam;
}

function enforceStudentPrintRedaction(exam) {
  const redacted = redactExamForStudent(exam);
  for (const key of ['aiNotes', 'notes', 'comments', 'comment', 'teacherNote', 'reviewNotes', 'graderNote', 'draftWarnings', 'markingGuidance', 'independentCheck', 'answerKey']) {
    delete redacted[key];
  }
  if (Array.isArray(redacted.questions)) {
    for (const q of redacted.questions) {
      if (!q || typeof q !== 'object') continue;
      q.answer = null;
      q.answerKnown = false;
      for (const k of ['answerText', 'truthValues', 'explanation', 'explanationDoc', 'rubric', 'rubricDoc', 'solution', 'solutionDoc', 'solutionSteps', 'solutionStepsDoc', 'solutionBasis', 'independentCheck', 'variantOptionNote', 'aiNotes', 'aiDraft', 'aiSummary', 'solutionSummary', 'notes', 'comments', 'comment', 'teacherNote', 'reviewNotes', 'graderNote', 'gradingNotes', 'teacherComment', 'draftWarnings', 'markingGuidance', 'check', 'approval', 'verification', 'evidence', 'answerKey', 'answerOriginal', 'answerReview']) {
        delete q[k];
      }
    }
  }
  return redacted;
}

export function buildPrintableExamHTML(rawExam, { teacher = false, baseHref = '', katexCss = '', layout = null, headerConfig = null, officialHeader = null, solutionMode = null, examPreset = null, classLabel = null } = {}) {
  const sourceExam = applyPrintOptionsToExam(rawExam, { layout, headerConfig, officialHeader, solutionMode, examPreset, classLabel });
  const e = teacher ? sourceExam : enforceStudentPrintRedaction(sourceExam);
  const l = e.layout || {};
  const presetKey = normalizeExamPresetKey(l.examPreset || e.examPreset);
  const isSchoolPreset = presetKey !== 'classic';
  const pageSize = ['A4', 'A5', 'Letter', 'Legal'].includes(l.paperSize) ? l.paperSize : 'A4';
  const orient = l.orientation === 'landscape' ? ' landscape' : '';
  const sizeMm = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6] }[pageSize];
  const paperWidth = orient ? sizeMm[1] : sizeMm[0];
  const paperHeight = orient ? sizeMm[0] : sizeMm[1];
  const margins = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'].map((key, index) => {
    const value = l[key] === '' || l[key] == null ? NaN : Number(l[key]);
    return Number.isFinite(value) && value >= 0 && value <= 50 ? value : [15, 16, 16, 18][index];
  });
  const pageMargin = margins.map(value => `${value}mm`).join(' ');
  const fontFam = String(l.font || 'Times New Roman').replace(/["<>\\]/g, '').trim() || 'Times New Roman';
  const rawPt = Number(l.fontSize);
  const fontPt = Number.isFinite(rawPt) && rawPt >= 10 && rawPt <= 22 ? rawPt : 12.5;
  const lh = Number(l.lineHeight) >= 1.15 && Number(l.lineHeight) <= 2.2 ? Number(l.lineHeight) : 1.42;

  const resolvedBase = baseHref || (typeof location !== 'undefined' ? location.origin : '');
  const katexHref = resolvedBase ? `${resolvedBase.replace(/\/+$/, '')}/assets/katex/katex.min.css` : 'assets/katex/katex.min.css';

  const questions = Array.isArray(e.questions) ? e.questions : [];
  const distinctTypes = [...new Set(questions.map(q => normalizePrintType(q?.type)))];
  const hasSectionTitles = questions.some(q => resolveQuestionPassageForPrint(e, q)?.title);
  const autoPartHeaders = l.partGrouping !== 'none' && distinctTypes.length > 1 && !hasSectionTitles;
  const partTitles = {
    mcq: 'Câu trắc nghiệm nhiều phương án lựa chọn',
    truefalse: 'Câu trắc nghiệm đúng sai',
    short: 'Câu trắc nghiệm trả lời ngắn',
    essay: 'Tự luận',
  };
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const perPartNum = l.partNumbering === 'per_part' || (!l.partNumbering && isSchoolPreset && l.partGrouping !== 'none');
  let prevPartType = null;
  let partIdx = 0;
  let localInPart = 0;

  const questionBlocks = questions.map((q, i) => {
    const qType = normalizePrintType(q?.type);
    let partHeadingHTML = '';
    if (autoPartHeaders && qType !== prevPartType) {
      prevPartType = qType;
      localInPart = 0;
      const roman = romans[partIdx] || String(partIdx + 1);
      partIdx += 1;
      let blockPts = 0;
      for (let k = i; k < questions.length; k++) {
        if (normalizePrintType(questions[k]?.type) !== qType) break;
        const pVal = Number(questions[k]?.points);
        if (Number.isFinite(pVal) && pVal > 0) blockPts += pVal;
      }
      const ptsSuffix = blockPts > 0
        ? ` (${blockPts.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} điểm)`
        : '';
      partHeadingHTML = `<div class="print-part-heading"><b>PHẦN ${roman}. ${esc(partTitles[qType] || '')}${esc(ptsSuffix)}</b></div>`;
    }
    localInPart += 1;

    let passageHTML = '';
    const curPassage = resolveQuestionPassageForPrint(e, q);
    const prevPassage = i > 0 ? resolveQuestionPassageForPrint(e, questions[i - 1]) : null;
    if (curPassage && (!prevPassage || prevPassage.key !== curPassage.key)) {
      const pLines = curPassage.text ? curPassage.text.split(/\n+/).filter(line => line.trim()) : [];
      const isDirections = Boolean(
        curPassage.text
        && pLines.length <= 2
        && (curPassage.text.length <= 280 || /^(?:write|mark|choose|circle|listen|complete|fill|khoanh|chọn|viết|nghe|đánh\s+dấu)\b/iu.test(curPassage.text.trim())),
      );
      const pBody = pLines.map(line => `<p>${renderInlineOrRich(line)}</p>`).join('');
      passageHTML = `<div class="print-passage">${curPassage.title ? `<div class="print-passage-title">${renderInlineOrRich(curPassage.title)}</div>` : ''}${pBody ? `<div class="print-passage-body${isDirections ? ' is-directions' : ''}">${pBody}</div>` : ''}</div>`;
    }

    const qPrefix = qType === 'essay' ? 'Bài' : 'Câu';
    const displayNum = (autoPartHeaders && perPartNum) ? localInPart : (i + 1);
    const pts = formatViPoints(q?.points);
    const labelHTML = `<b class="print-q-num">${qPrefix} ${displayNum}${pts ? ` (${pts} điểm)` : ''}.</b>`;
    const plainStem = String(q?.stem || '').trim() || documentPlain(q?.richDoc).trim();
    const rawStemHTML = renderInlineOrRich(q?.stem || '', q?.richDoc || q?.stemDoc, q?.runs);
    const stemBlockHTML = mergeLabelIntoStemHTML(labelHTML, rawStemHTML);
    const assetsHTML = renderQuestionAssetsForPrint(q);

    let optionsHTML = '';
    const opts = printOptions(q);
    if (opts.length && (qType === 'mcq' || qType === 'truefalse')) {
      const cols = choosePrintOptionColumns(q, l);
      const docs = Array.isArray(q?.optionDocs) ? q.optionDocs : [];
      const items = opts
        .map((opt, j) => {
          const { prefix, bodyHTML } = formatPrintOptionParts(opt, docs[j], qType, j, l);
          return `<div class="print-opt"><b class="print-opt-prefix">${esc(prefix)}</b> <span class="print-opt-body">${bodyHTML}</span></div>`;
        })
        .join('');
      optionsHTML = `<div class="print-options print-cols-${cols}">${items}</div>`;
    }

    const writeLinesHTML = (!teacher && l.writeOnPaper && (qType === 'essay' || qType === 'short'))
      ? (qType === 'short'
        ? '<p class="print-short-line">Trả lời: ……………………………………………………………………</p>'
        : '<div class="print-essay-lines" aria-hidden="true"><span></span><span></span><span></span><span></span></div>')
      : '';

    const teacherHTML = teacher ? renderTeacherAnswerForPrint(q, l) : '';
    const longQuestion = (plainStem.length + printOptions(q).join(' ').length + (teacher ? String(q.explanation || '').length + (q.solutionSteps || []).join(' ').length : 0)) > 1600;
    const pageBreakAttr = ` class="print-q${longQuestion ? ' is-long' : ''}${q?.pageBreak && i > 0 ? ' is-page-break' : ''}"`;
    return `${partHeadingHTML}${passageHTML}<section${pageBreakAttr}>${stemBlockHTML}${assetsHTML}${optionsHTML}${writeLinesHTML}${teacherHTML}</section>`;
  }).join('');

  const instructionsRaw = String(e.instructions || '').trim();
  const instructionsHTML = instructionsRaw
    ? `<div class="print-instructions">${renderInlineOrRich(instructionsRaw)}</div>`
    : '';

  const quoteHTML = (e.subject === 'Ngữ văn' || e.quote?.chosen) && e.quote?.text
    ? `<div class="print-quote">${esc(e.quote.text).replace(/\n/g, '<br>')}</div>`
    : '';

  let linkedDataHTML = '';
  if (questions.some(usesTable) && Array.isArray(e.data) && e.data.length) {
    const labels = linkedDataLabels(e);
    let chart = '';
    try { chart = `<div class="print-chart">${dataChartSVG(e.data, labels.chart)}</div>`; } catch { }
    linkedDataHTML = `<div class="print-linked-data"><p><b>${esc(labels.title)}</b></p><table class="print-table"><thead><tr><th>${esc(labels.headers[0])}</th><th class="num">${esc(labels.headers[1])}</th></tr></thead><tbody>${e.data.map(d => `<tr><td>${esc(d.label)}</td><td class="num">${esc(d.value)}</td></tr>`).join('')}</tbody></table>${chart}</div>`;
  }

  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>${esc(e.title || 'Đề kiểm tra')}${teacher ? ' — Đáp án' : ''}</title>
${katexCss ? `<style data-print-katex>${katexCss.replace(/<\/style/gi, '<\\/style')}</style>` : `<link rel="stylesheet" href="${esc(katexHref)}">`}
<style>
/* Zero browser margins suppress its automatic date/title/URL chrome.
   Content padding is cloned at every printed fragment to retain the exam's own margins. */
@page { size: ${pageSize}${orient}; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #ffffff; color: #000000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: ${fontPt}pt/${lh} "${fontFam}", "Times New Roman", Times, serif; width: ${paperWidth}mm; min-height: ${paperHeight}mm; margin: 24px auto; padding: ${pageMargin}; overflow-wrap: break-word; }
@media screen { html { background: #e9ecf0; } body { box-shadow: 0 1px 8px #0000001a; } }
@media print { html { background: #fff; } body { width: auto; min-height: 0; max-width: none; padding: ${pageMargin}; margin: 0; box-shadow: none; box-decoration-break: clone; -webkit-box-decoration-break: clone; } }
p { orphans: 3; widows: 3; }
.print-exam-header { display: grid; grid-template-columns: minmax(0,42fr) minmax(0,58fr); column-gap: 10pt; align-items: start; text-align: center; margin-bottom: 10pt; line-height: 1.38; }
.print-exam-header.is-compact { grid-template-columns: 1fr; }
.print-org-line, .print-school-line, .print-team-line { font-weight: 700; font-size: 11pt; text-transform: uppercase; }
.print-official-box { display: inline-block; border: 1px solid #000000; padding: 1.5pt 10pt; margin-top: 4pt; font-weight: 700; font-size: 10.5pt; }
.print-exam-title { margin: 0 0 2pt; font-size: 12.5pt; font-weight: 700; text-transform: uppercase; line-height: 1.32; }
.print-year-line, .print-subject-line { font-weight: 700; font-size: 11.5pt; margin: 1pt 0; }
.print-time-line { font-style: italic; font-size: 11pt; margin-top: 1pt; }
.print-role-badge { margin-top: 3pt; font-size: 10pt; font-weight: 700; }
.print-instructions { font-style: italic; margin: 4pt 0 8pt; }
.print-instructions p { margin: 0 0 3pt; }
.print-part-heading { margin: 10pt 0 4pt; font-size: 1em; break-after: avoid; page-break-after: avoid; }
.print-passage { margin: 8pt 0 5pt; break-inside: auto; break-after: avoid; }
.print-passage-title { font-weight: 700; margin-bottom: 3pt; break-after: avoid; }
.print-passage-body p { margin: 0 0 4pt; }
.print-passage-body.is-directions p { font-style: italic; }
.print-quote { margin: 6pt 0 8pt; padding-left: 8pt; border-left: 1.5pt solid #333; }
.print-q { margin: 0 0 7pt; break-inside: avoid; page-break-inside: avoid; }
.print-q.is-long { break-inside: auto; page-break-inside: auto; }
.print-q.is-page-break { break-before: page; page-break-before: always; }
.print-q-stem { margin: 0 0 3pt; text-align: left; break-after: avoid; }
.print-q p { margin: 0 0 3pt; }
.print-options { display: grid; gap: 2.5pt 14pt; margin: 2pt 0 0; align-items: baseline; }
.print-options.print-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.print-options.print-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.print-options.print-cols-1 { grid-template-columns: 1fr; }
.print-opt { min-width: 0; overflow-wrap: break-word; }
.print-opt-prefix { font-weight: 700; }
.print-opt-body p { display: inline; margin: 0; }
.print-table, .print-q table { width: 100%; border-collapse: collapse; margin: 5pt 0; font-size: 0.96em; }
.print-table th, .print-table td, .print-q table th, .print-q table td { border: 1px solid #000000; padding: 3.5pt 6pt; vertical-align: top; }
.print-table th.num, .print-table td.num { text-align: right; width: 64pt; }
.print-table thead, .print-q table thead { display: table-header-group; }
.print-table tr, .print-q table tr { break-inside: avoid; }
.print-table caption { font-weight: 700; margin-bottom: 3pt; }
.print-figure, .rich-doc-figure { margin: 6pt auto; text-align: center; break-inside: avoid; }
.print-figure.is-align-left, .rich-doc-figure.is-align-left { text-align: left; }
.print-figure.is-align-right, .rich-doc-figure.is-align-right { text-align: right; }
.print-figure img, .print-figure svg, .rich-doc-figure img { max-width: 100%; height: auto; }
.print-figure figcaption, .rich-doc-figure figcaption { font-size: 0.92em; font-style: italic; margin-top: 2pt; }
.rich-doc-figure .rich-doc-stage { display: inline-flex; align-items: center; justify-content: center; max-width: 100%; }
.rich-doc-figure .rich-doc-frame { display: block; max-width: 100%; }
.rich-doc-figure .rich-doc-viewport { display: block; }
.rich-doc-figure .rich-doc-viewport.is-cropped { position: relative; overflow: hidden; }
.rich-doc-figure .rich-doc-viewport.is-cropped img { max-width: none; max-height: none; }
.print-formula { margin: 4pt 0; text-align: center; }
.print-teacher-box { margin: 4pt 0 6pt; padding: 4pt 8pt; border-left: 2pt solid #222222; font-size: 0.96em; }
.print-teacher-note { margin-bottom: 2pt; font-size: 0.92em; color: #333333; }
.print-independent-box { margin-top: 4pt; padding: 3pt 6pt; border: 1px solid #888888; font-size: 0.94em; }
.print-short-line { margin: 4pt 0 2pt; font-style: italic; }
.print-essay-lines { display: flex; flex-direction: column; gap: 14pt; margin: 8pt 0 4pt; }
.print-essay-lines span { display: block; border-bottom: 1px dotted #444444; height: 1px; }
.print-teacher-expl p { margin: 2pt 0; }
.print-teacher-steps { list-style: none; margin: 6pt 0; padding: 0; }
.print-teacher-steps li { margin: 1.5pt 0; }
.print-end { margin-top: 12pt; text-align: center; font-weight: 700; font-size: 11pt; }
.katex { font-size: 1.04em; }
.katex-display { margin: 6pt 0; max-width: 100%; }
.print-q img { max-width: 100%; height: auto; }
</style>
</head>
<body>
${buildHeaderHTML(e, teacher)}
${instructionsHTML}
${quoteHTML}
${linkedDataHTML}
${questionBlocks}
<div class="print-end">——— HẾT ———</div>
</body>
</html>`;
}

let printing = null;
let printKatexCss = null;

async function loadPrintKatexCss() {
  if (!printKatexCss) {
    printKatexCss = (async () => {
      const url = new URL('/assets/katex/katex.min.css', location.origin);
      const response = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
      const css = response.ok ? await response.text() : '';
      if (!css.includes('.katex .katex-mathml') || !css.includes('.katex .base') || !css.includes('@font-face')) {
        throw Error('Chưa tải đúng định dạng công thức cho bản in. Hãy tải lại trang rồi thử lại.');
      }
      return css.replace(/url\((['"]?)(fonts\/[^)'"\s]+)\1\)/g,
        (_match, _quote, file) => `url("${new URL(file, url).href}")`);
    })().catch(error => { printKatexCss = null; throw error; });
  }
  return printKatexCss;
}

export function verifyPrintMathStyles(doc) {
  const mathml = doc.querySelector('.katex .katex-mathml');
  if (!mathml) return;
  const style = doc.defaultView.getComputedStyle(mathml);
  const base = doc.querySelector('.katex .katex-html .base');
  if (style.position !== 'absolute' || parseFloat(style.width) > 2 || parseFloat(style.height) > 2
      || (base && doc.defaultView.getComputedStyle(base).display !== 'inline-block')) {
    throw Error('Công thức của bản in chưa hiển thị đúng. Chưa mở hộp thoại in để tránh công thức bị lặp.');
  }
}

export function fitPrintOptions(doc) {
  for (const grid of doc.querySelectorAll('.print-options')) {
    const fits = () => [...grid.querySelectorAll('.print-opt')].every(option => {
      const width = option.clientWidth;
      return option.scrollWidth <= width + 1 && [...option.querySelectorAll('.katex, img, table')]
        .every(node => node.getBoundingClientRect().width <= width + 1);
    });
    if (grid.classList.contains('print-cols-4') && !fits()) {
      grid.classList.replace('print-cols-4', 'print-cols-2');
    }
    if (grid.classList.contains('print-cols-2') && !fits()) {
      grid.classList.replace('print-cols-2', 'print-cols-1');
    }
  }
}

async function prepareAndPrint(exam, options = {}) {
  if (typeof document === 'undefined') return false;
  const teacher = Boolean(options?.teacher);
  const previousFocus = document.activeElement;
  const katexCss = await loadPrintKatexCss();
  const dialogOverrides = options?.useExportDialogOverrides !== false ? readExportDialogPrintOverrides() : null;
  let effectiveOptions = options;
  let effectiveExam = exam;
  if (dialogOverrides) {
    effectiveExam = clone(exam || {});
    Object.assign(effectiveExam, dialogOverrides.examPatch);
    effectiveExam.layout = {
      ...(effectiveExam.layout && typeof effectiveExam.layout === 'object' ? effectiveExam.layout : {}),
      ...dialogOverrides.layoutPatch,
      ...(options?.layout && typeof options.layout === 'object' ? options.layout : {}),
    };
  }
  const html = buildPrintableExamHTML(effectiveExam, {
    ...effectiveOptions,
    teacher,
    baseHref: location.origin,
    katexCss,
  });
  let frame = document.getElementById('exam-print-frame');
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = 'exam-print-frame';
    frame.title = 'Bản in đề thi';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:320mm;height:400mm;border:0;pointer-events:none;';
    document.body.append(frame);
  }
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { frame.onload = null; reject(Error('Chưa tải xong bản in. Hãy thử lại.')); }, 15000);
    frame.onload = async () => {
      try {
        const doc = frame.contentDocument;
        if (!doc) throw Error('Không mở được bản in.');
        if (!teacher) {
          doc.querySelectorAll('[data-dual-solution-grid], .dual-solution-grid, .q-matrix-bar, .answer-area, .essay-answer, .print-teacher-box, .print-independent-box, .print-rubric-table, .rubric-table, [data-ai-note], .ai-note, .teacher-note, .grader-note').forEach(el => el.remove());
        }
        await doc.fonts?.ready;
        await Promise.all([...doc.images].map(async image => {
          if (!image.complete) await new Promise((yes, no) => {
            image.addEventListener('load', yes, { once: true });
            image.addEventListener('error', () => no(Error('Không tải được hình trong đề.')), { once: true });
          });
          if (!image.naturalWidth) throw Error('Không tải được hình trong đề.');
          if (image.decode) await image.decode();
        }));
        if (![...doc.querySelectorAll('link[rel="stylesheet"]')].every(link => link.sheet)) throw Error('Không tải được phông công thức của bản in.');
        verifyPrintMathStyles(doc);
        fitPrintOptions(doc);
        clearTimeout(timer); frame.onload = null; resolve();
      } catch (error) { clearTimeout(timer); frame.onload = null; reject(error); }
    };
    frame.srcdoc = html;
  });
  const win = frame.contentWindow;
  if (!win) return false;
  win.addEventListener('afterprint', () => previousFocus?.isConnected && previousFocus.focus({ preventScroll: true }), { once: true });
  win.focus();
  win.print();
  return true;
}

export function printExamPaper(exam, options = {}) {
  if (printing) return printing;
  printing = prepareAndPrint(exam, options).finally(() => { printing = null; });
  return printing;
}
