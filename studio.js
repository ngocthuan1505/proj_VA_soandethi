import { menuIcon } from './menu-icons.js';
import { mountUsability, refreshUsability } from './assets/usability.js';
import { mountDesign, handleDesignAction, refreshDesign } from './design.js';
import { esc, uid, touch, check, clone, separateMarking, examPointsTotalP100, rebalanceExamPointsToTen } from './core.js';
import { mountEditor, format, flushEditor, currentEditorKey, captureEditorCursor, selectedTypography, reconcileEditorRich } from './editor.js';
import { mountPages, schedulePages, jumpPage, updatePageStatus } from './pages.js';
import { mountPaperText } from './assets/paper-text.js';
import { showDropdown, closeFloating } from './reference.js';
import { richTextHTML, mathParts } from './math-content.js';
import { renderFigure, solveFigure, triangleFigure, FIGURE_PRESET_ITEMS, buildFigurePresetSpec, detectGraphSuggestionsFromText, getSubjectQuickTemplates } from './geometry.js';
import { openSketchBoard } from './sketch-board.js';
import { documentPlain } from './rich-document.js';
import { resolveQuestionCategory } from './exam-shuffle.js';
let c, initialized = false, outlineObserver = null, figureState = null, activeFigurePreset = '', activeFigureSuggestions = [], activeSubjectTemplates = [], initialFigureSnapshot = null, pendingTableTarget = null; const $ = s => document.querySelector(s);
const b = (action, text, attrs = '') => `<button type="button" data-action="${action}" ${attrs}>${text}</button>`;
const field = (q, name, index, label, text) => `<textarea class="rich-field" data-id="${q.id}" data-rich-field="${name}" data-rich-index="${index}" aria-label="${esc(label)}">${esc(text)}</textarea>`;
const STUDIO_TYPE_ALIASES = {
  mcq: 'mcq', choice: 'mcq', multichoice: 'mcq', 'multiple choice': 'mcq', 'trac nghiem': 'mcq', tracnghiem: 'mcq',
  truefalse: 'truefalse', 'true false': 'truefalse', tf: 'truefalse', 'dung sai': 'truefalse', dungsai: 'truefalse',
  short: 'short', 'short answer': 'short', shortanswer: 'short', 'tra loi ngan': 'short', traloingan: 'short',
  essay: 'essay', 'tu luan': 'essay', tuluan: 'essay',
};
function normalizeStudioType(rawType) {
  const folded = String(rawType ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[-–—_\s]+/g, ' ').trim();
  if (!folded) return 'mcq';
  return STUDIO_TYPE_ALIASES[folded] || 'mcq';
}
function questionPoints(q) {
  if (q?.points != null && q.points !== '' && typeof q.points !== 'boolean') {
    const n = Number(q.points);
    if (Number.isFinite(n)) return n;
  }
  if (q?.pointsQ4 != null && q.pointsQ4 !== '' && typeof q.pointsQ4 !== 'boolean') {
    const q4 = Number(q.pointsQ4);
    if (Number.isFinite(q4)) return q4 / 4;
  }
  return 0;
}
function rubricStepPoints(r) {
  if (!r || typeof r !== 'object') return 0;
  if (r.points != null && r.points !== '' && typeof r.points !== 'boolean') {
    const n = Number(r.points);
    if (Number.isFinite(n)) return n;
  }
  if (r.pointsQ4 != null && r.pointsQ4 !== '' && typeof r.pointsQ4 !== 'boolean') {
    const q4 = Number(r.pointsQ4);
    if (Number.isFinite(q4)) return q4 / 4;
  }
  return 0;
}
const rubricStepText = r => String(r?.text ?? r?.step ?? r?.content ?? '');
const questionStemText = q => { const s = String(q?.stem ?? ''); return s.trim() ? s : documentPlain(q?.richDoc); };
const normTopicKey = s => String(s ?? '').normalize('NFC').replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*đ(?:\s*·\s*#\d+)?\s*\)\s*$/iu, '').trim().toLocaleLowerCase('vi-VN');
function resolveStudioChoiceGroups(exam) {
  const qs = Array.isArray(exam?.questions) ? exam.questions : [];
  const rows = Array.isArray(exam?.matrix) ? exam.matrix : [];
  const pairBuckets = new Map(), topicBuckets = new Map(), pairQuota = new Map(), topicQuota = new Map();
  const addQuota = (store, key, gKey, n) => { let m = store.get(key); if (!m) { m = new Map(); store.set(key, m); } m.set(gKey, (m.get(gKey) || 0) + n); };
  const decQuota = (topic, qType, gKey) => {
    const pq = pairQuota.get(`${topic}\0${qType}`); if (pq && (pq.get(gKey) || 0) > 0) pq.set(gKey, pq.get(gKey) - 1);
    const tq = topicQuota.get(topic); if (tq && (tq.get(gKey) || 0) > 0) tq.set(gKey, tq.get(gKey) - 1);
  };
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const topic = normTopicKey(r.topic);
    if (!topic) continue;
    const qType = normalizeStudioType(r.type);
    const grp = String(r.choiceGroup || r.track || '').normalize('NFC').trim();
    const gKey = grp.toLocaleLowerCase('vi-VN');
    const targets = Array.isArray(r.targets) ? r.targets : [];
    const cnt = targets.reduce((a, b) => a + (Number.isInteger(b) && b > 0 ? b : 0), 0);
    const pKey = `${topic}\0${qType}`;
    if (!pairBuckets.has(pKey)) pairBuckets.set(pKey, new Map());
    pairBuckets.get(pKey).set(gKey, grp);
    if (!topicBuckets.has(topic)) topicBuckets.set(topic, new Map());
    topicBuckets.get(topic).set(gKey, grp);
    if (cnt > 0) { addQuota(pairQuota, pKey, gKey, cnt); addQuota(topicQuota, topic, gKey, cnt); }
  }
  const out = Array(qs.length).fill('');
  const unresolved = [];
  qs.forEach((q, idx) => {
    const direct = String(q?.choiceGroup || q?.track || '').normalize('NFC').trim();
    const topic = normTopicKey(q?.topic || q?.chapter);
    const qType = normalizeStudioType(q?.type);
    if (direct) { out[idx] = direct; if (topic) decQuota(topic, qType, direct.toLocaleLowerCase('vi-VN')); }
    else if (topic) { unresolved.push({ idx, topic, qType }); }
  });
  const pick = (bucket, quota) => {
    if (!bucket || !bucket.size) return '';
    if (bucket.size === 1) return bucket.values().next().value || '';
    if (quota) {
      for (const [k, rem] of quota.entries()) if (rem > 0) return bucket.get(k) || '';
    }
    return '';
  };
  for (const { idx, topic, qType } of unresolved) {
    const pKey = `${topic}\0${qType}`;
    const grp = pick(pairBuckets.get(pKey), pairQuota.get(pKey)) || pick(topicBuckets.get(topic), topicQuota.get(topic));
    if (grp) { out[idx] = grp; decQuota(topic, qType, grp.toLocaleLowerCase('vi-VN')); }
  }
  return out;
}
function effectiveStudioTotals(exam) {
  const qs = Array.isArray(exam?.questions) ? exam.questions : [];
  const groups = resolveStudioChoiceGroups(exam);
  let commonCount = 0, commonPts100 = 0;
  const tracks = new Map();
  qs.forEach((q, idx) => {
    const grp = groups[idx];
    const pt100 = Math.round(questionPoints(q) * 100);
    if (!grp) { commonCount++; commonPts100 += pt100; }
    else {
      const k = grp.toLocaleLowerCase('vi-VN');
      const cur = tracks.get(k) || { count: 0, pts100: 0 };
      cur.count++; cur.pts100 += pt100; tracks.set(k, cur);
    }
  });
  const hasTracks = tracks.size > 0;
  const maxCount = hasTracks ? Math.max(...[...tracks.values()].map(v => v.count)) : 0;
  const maxPts100 = hasTracks ? Math.max(...[...tracks.values()].map(v => v.pts100)) : 0;
  return {
    hasTracks,
    groups,
    effectiveCount: commonCount + maxCount,
    effectivePoints: (commonPts100 + maxPts100) / 100,
    rawCount: qs.length,
    rawPoints: (commonPts100 + [...tracks.values()].reduce((s, v) => s + v.pts100, 0)) / 100,
  };
}
function renderAssistantInline(line) {
  const clean = String(line || '').replace(/\0/g, '');
  const codes = [], formulas = [];
  const withoutCode = clean.replace(/(`+)([^`\n]+?)\1/g, (_, __, code) => {
    codes.push(`<code>${esc(code)}</code>`);
    return `\0C${codes.length - 1}\0`;
  });
  const combined = mathParts(withoutCode).map(part => {
    if (!part.latex) return part.text;
    formulas.push(richTextHTML(part.display ? `$$${part.latex}$$` : `$${part.latex}$`));
    return `\0M${formulas.length - 1}\0`;
  }).join('');
  return esc(combined)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\0([MC])(\d+)\0/g, (_, kind, index) => kind === 'M' ? formulas[Number(index)] : codes[Number(index)]);
}
export function assistantText(text) {
  const fencedBlocks = [];
  const source = String(text || '').replace(/\0/g, '').replace(/```([a-zA-Z0-9_+-]*)[ \t]*\r?\n?([\s\S]*?)```/g, (_, lang, code) => {
    const cleanCode = String(code || '').replace(/\r?\n$/, '');
    const langAttr = lang && /^[a-z0-9_+-]{1,32}$/i.test(lang) ? ` class="language-${esc(lang)}"` : '';
    fencedBlocks.push(`<pre><code${langAttr}>${esc(cleanCode)}</code></pre>`);
    return `\n\0B${fencedBlocks.length - 1}\0\n`;
  });
  const blocks = source.split('\n').map(rawLine => {
    const line = String(rawLine || '');
    const fenceMatch = line.trim().match(/^\0B(\d+)\0$/);
    if (fenceMatch) return { block: true, html: fencedBlocks[Number(fenceMatch[1])] };
    const headMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headMatch) return { block: true, html: `<h4>${renderAssistantInline(headMatch[1])}</h4>` };
    const bulletMatch = line.match(/^[-•]\s+(.+)$/);
    if (bulletMatch) return { block: true, html: `<div class="chat-list-item">${renderAssistantInline(bulletMatch[1])}</div>` };
    const ordMatch = line.match(/^(\d+[.)])\s+(.+)$/);
    if (ordMatch) return { block: true, html: `<div class="chat-list-item chat-list-ordered"><span class="chat-list-num">${esc(ordMatch[1])}</span> <span>${renderAssistantInline(ordMatch[2])}</span></div>` };
    if (!line.trim()) return { block: false, empty: true, html: '<br>' };
    return { block: false, empty: false, html: renderAssistantInline(line) };
  });
  let out = '';
  for (let i = 0; i < blocks.length; i++) {
    const cur = blocks[i], next = blocks[i + 1];
    out += cur.html;
    if (!cur.block && !cur.empty && next && !next.block && !next.empty) out += '<br>';
  }
  return out;
}
function inlineAnswers() { const e = c.exam(); if (separateMarking(e)) { const body = $('#marking-guide .full-rubric-table tbody'); if (body) { let i = 0; for (const q of e.questions) { const row = body.children[i++]; if (!row) break; const qExpl = String(q.explanation ?? '').trim() ? q.explanation : documentPlain(q.explanationDoc); row.children[1].innerHTML = field(q, 'explanation', 0, 'Lời giải bài ' + (e.questions.indexOf(q) + 1), qExpl) + `<div class="rubric-guide-actions" contenteditable="false">${b('rubric', 'Điều chỉnh barem', `class="tiny-btn essay-guide-rubric-btn" data-id="${q.id}"`)}</div>`; const hasFineRubric = (q.rubric || []).some(item => { const p = rubricStepPoints(item); return p > 0 && Math.abs(p * 20 - Math.round(p * 20)) > 0.001; }); const stepAttrs = hasFineRubric ? 'min="0.01" max="10" step="0.01"' : 'min="0.05" max="10" step="0.05"'; for (const [j, r] of (q.rubric || []).entries()) { const line = body.children[i++]; if (!line) break; line.firstElementChild.innerHTML = field(q, 'rubric', j, 'Bước chấm ' + (j + 1) + ' bài ' + (e.questions.indexOf(q) + 1), rubricStepText(r)); line.lastElementChild.innerHTML = `<input class="rubric-point-input" type="number" ${stepAttrs} data-rubric-point="${q.id}" data-index="${j}" value="${rubricStepPoints(r)}" aria-label="Điểm bước ${j + 1} bài ${e.questions.indexOf(q) + 1}">`; } } } } for (const q of e.questions) { const root = document.getElementById('q-' + q.id); if (!root) continue; root.querySelectorAll('.option input').forEach((input, i) => { const area = document.createElement('textarea'); area.className = 'rich-field'; Object.assign(area.dataset, { id: q.id, richField: 'option', richIndex: String(i) }); area.setAttribute('aria-label', input.getAttribute('aria-label')); area.value = q.options?.[i] ?? ''; input.replaceWith(area); }); } document.querySelectorAll('.paper textarea[data-q-field="explanation"]').forEach(area => { area.className = 'rich-field'; area.dataset.richField = 'explanation'; delete area.dataset.qField; }); mountEditor(c); }
function compactCompose() { const compose = $('.chat-compose'); if (!compose) return; const labels = [...compose.querySelectorAll(':scope > .compose-consent')]; if (labels.length) { const target = $('#chat-options') || compose; let row = $('.studio-ai-options'); if (!row) { row = document.createElement('div'); row.className = 'studio-ai-options'; target.append(row); } for (const label of labels) { if (label.querySelector('#ai-consent')) label.lastChild.textContent = ' Dùng AI đã kết nối'; else label.lastChild.textContent = ' Tự cập nhật đáp án'; row.append(label); } } const input = $('#chat-input'); if (input) { input.rows = 2; input.setAttribute('placeholder', 'Nhập yêu cầu tạo, sửa đề hoặc kéo thả tệp nguồn vào đây…'); input.setAttribute('aria-label', 'Nhắn với trợ lý'); } }
export function latexToReadableUnicode(latex) {
  let s = String(latex || '').trim();
  for (let i = 0; i < 4; i++) {
    const prev = s;
    s = s
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num, den) => {
        const n = /^[a-zA-Z0-9]+$/.test(num.trim()) ? num.trim() : `(${num.trim()})`;
        const d = /^[a-zA-Z0-9]+$/.test(den.trim()) ? den.trim() : `(${den.trim()})`;
        return `${n}/${d}`;
      })
      .replace(/\\sqrt\[([^\]]+)\]\{([^{}]+)\}/g, '$1√($2)')
      .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
    if (s === prev) break;
  }
  return s
    .replace(/\\mathbb\{([A-Za-z])\}/g, (_, ch) => ({ R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' }[ch] || ch))
    .replace(/\\triangle\s*/g, '△')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\iint\b/g, '∬')
    .replace(/\\int\b/g, '∫')
    .replace(/\\(?:geq|ge)\b/g, '≥')
    .replace(/\\(?:leq|le)\b/g, '≤')
    .replace(/\\(?:neq|ne)\b/g, '≠')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\(?:times|cdot)\b/g, '·')
    .replace(/\\pm\b/g, '±')
    .replace(/\\perp\b/g, '⊥')
    .replace(/\\angle\b/g, '∠')
    .replace(/\\in\b/g, '∈')
    .replace(/\^\\circ|\\circ\b/g, '°')
    .replace(/\^\{?([0-9n+-]{1,3})\}?/g, (_, e) => [...e].map(ch => ({0:'⁰',1:'¹',2:'²',3:'³',4:'⁴',5:'⁵',6:'⁶',7:'⁷',8:'⁸',9:'⁹',n:'ⁿ','+':'⁺','-':'⁻'})[ch]).join(''))
    .replace(/\\cap\b/g, ' ∩ ')
    .replace(/\\cup\b/g, ' ∪ ')
    .replace(/\\mid\b/g, '|')
    .replace(/[{}$\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
export function formatOutlineTitleUnicode(title) {
  return mathParts(String(title || '')).map(p => {
    if (!p.latex) return p.text;
    const readable = latexToReadableUnicode(p.latex);
    return readable.length > 28 ? readable.slice(0, 27) + '…' : readable;
  }).join('');
}
function decorateOutline() { document.querySelectorAll('.outline-item .outline-title').forEach(n => { if (n.dataset.mathRendered) return; n.dataset.mathRendered = 'true'; const target = n.querySelector('.outline-stem') || n; const title = target.textContent.split('\n')[0]; target.textContent = formatOutlineTitleUnicode(title); }); const root = $('.paper-scroll'); if (root && !root.dataset.outlineScroll) { root.dataset.outlineScroll = 'true'; let queued = false; root.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paintOutline(); }); } }, { passive: true }); } paintOutline(); }
function paintOutline() { const root = $('.paper-scroll'); if (!root) return; const limit = root.getBoundingClientRect().top + 90, nodes = [...document.querySelectorAll('.paper .paper-section[data-section-part],.paper .question,.paper #marking-guide,.paper #marking-general,.paper #marking-table')]; let current = null; for (const node of nodes) if (node.getClientRects().length && node.getBoundingClientRect().top <= limit) current = node; document.querySelectorAll('.outline-item,.outline-section').forEach(n => { const match = current ? (current.dataset.q ? n.dataset.id === current.dataset.q : current.dataset.sectionPart != null ? (n.dataset.action === 'scroll-heading' && n.dataset.sectionPart === current.dataset.sectionPart) : n.dataset.action === 'scroll-marking' && (n.dataset.target || 'marking-guide') === current.id) : (n.dataset.action === 'scroll-heading' && (!n.dataset.sectionPart || n.dataset.sectionPart === '0')); n.classList.toggle('in-view', match); if (match) n.setAttribute('aria-current', 'location'); else n.removeAttribute('aria-current'); }); }

export function refreshStudioPaper(context) {
  if (context) c = context;
  prepareHeading(); prepareSections(); inlineAnswers();
  mountPaperText(c); mountPages(c); decorateOutline(); paintWords(); refreshUsability();
  if (document.querySelector('.paper.ai-writing')) document.querySelectorAll('.paper input,.paper textarea').forEach(n => n.disabled = true);
}
export function mountStudio(context) {
  const toolbar=document.querySelector('.editor-toolbar');
  if(toolbar&&!toolbar.querySelector('[data-adaptive-insert]')){
    const anchor=toolbar.querySelector('[data-action="menu"][data-menu="insert"]');
    for(const [action,label] of [['studio-sketch','Vẽ phác'],['geometry','Hình minh họa SVG'],['metadata','Đầu đề'],['studio-layout','Thiết lập trang'],['studio-link','Liên kết'],['page-break','Ngắt trang'],['studio-rule','Đường kẻ ngang']]){
      const button=document.createElement('button');button.type='button';button.className='tool';button.dataset.action=action;button.dataset.adaptiveInsert='';button.title=label;button.setAttribute('aria-label',label);button.innerHTML=menuIcon(action);if(anchor)anchor.before(button);else toolbar.append(button);
    }
  }

  // Priority+ owns overflow; the legacy insert trigger can otherwise open an empty menu.
  toolbar?.querySelector('[data-action="menu"][data-menu="insert"]')?.remove();

  c = context; document.body.classList.add('studio'); prepareHeading(); prepareSections(); inlineAnswers(); compactCompose(); const footer = $('.main-footer'); if (footer && !$('.studio-page-controls')) footer.insertAdjacentHTML('beforeend', `<div class="studio-page-controls"><span class="studio-page-status" hidden>Trang 1</span><div class="page-navigation"><label for="page-jump">Trang</label><input id="page-jump" type="number" min="1" value="1" aria-label="Đến trang"><span id="page-total"></span></div><span class="footer-sep" aria-hidden="true">·</span><span class="studio-q-count"></span><span class="footer-sep" aria-hidden="true">·</span><span class="studio-word-count"></span></div>`); mountPaperText(c); mountPages(c); mountDesign(c); mountUsability(c); decorateOutline(); paintWords(); if (document.querySelector('.paper.ai-writing')) document.querySelectorAll('.paper input,.paper textarea').forEach(n => n.disabled = true);
  if (!initialized) { initialized = true; document.addEventListener('editor-content-changed', () => { paintWords(); decorateOutline(); }); document.addEventListener('change', handleChange); document.addEventListener('change', ev => { if (ev.target.id === 'doc-font' && selectedTypography('fontFamily', ev.target.value) || ev.target.id === 'doc-fontsize' && selectedTypography('fontSize', Number(ev.target.value))) ev.stopImmediatePropagation(); }, true); document.addEventListener('input', handleInput); document.addEventListener('pointerdown', dragPoint); document.addEventListener('pointerdown', drag3DOrbit); document.addEventListener('dblclick', ev => { if (ev.target.closest?.('#figure-preview.is-orbit-3d') && !ev.target.closest?.('.figure-orbit-hud')) setGraph3DView(36, 26); }); document.addEventListener('click', ev => {
  const viewPresetBtn = ev.target.closest?.('[data-graph-view-preset]');
  if (viewPresetBtn && figureState?.kind === 'graph3d') {
    const preset = viewPresetBtn.dataset.graphViewPreset;
    if (preset === 'top') setGraph3DView(38, 68);
    else if (preset === 'front') setGraph3DView(0, 16);
    else setGraph3DView(36, 26);
    return;
  }
  const suggestBtn = ev.target.closest?.('.figure-suggestion-btn[data-figure-suggestion]');
  if (suggestBtn) {
    const form = suggestBtn.closest('#figure-form.visual-figure-form');
    if (!form) return;
    const widthInput = form.querySelector('input[name="width"]');
    const idx = Number(suggestBtn.dataset.figureSuggestion);
    const item = activeFigureSuggestions[idx];
    if (!item?.spec) return;
    const nextSpec = clone(item.spec);
    if (widthInput && Number(widthInput.value)) nextSpec.width = Math.min(700, Math.max(180, Number(widthInput.value)));
    figureEditor({ id: form.dataset.id, v: Number(form.dataset.version) || 1, figure: nextSpec }, item.id, { explicitSpec: true });
    return;
  }
  const tplBtn = ev.target.closest?.('.figure-template-btn[data-figure-template]');
  if (tplBtn) {
    const form = tplBtn.closest('#figure-form.visual-figure-form');
    if (!form) return;
    const widthInput = form.querySelector('input[name="width"]');
    const idx = Number(tplBtn.dataset.figureTemplate);
    const item = activeSubjectTemplates[idx];
    if (!item?.spec) return;
    const nextSpec = clone(item.spec);
    if (widthInput && Number(widthInput.value)) nextSpec.width = Math.min(700, Math.max(180, Number(widthInput.value)));
    figureEditor({ id: form.dataset.id, v: Number(form.dataset.version) || 1, figure: nextSpec }, item.id, { explicitSpec: true });
    return;
  }
  const graphQuickBtn = ev.target.closest?.('.figure-graph-btn[data-figure-graph]');
  if (graphQuickBtn) {
    const form = graphQuickBtn.closest('#figure-form.visual-figure-form');
    if (!form) return;
    const widthInput = form.querySelector('input[name="width"]');
    const presetId = graphQuickBtn.dataset.figureGraph;
    const nextSpec = buildFigurePresetSpec(presetId, widthInput ? widthInput.value : 480);
    figureEditor({ id: form.dataset.id, v: Number(form.dataset.version) || 1, figure: nextSpec }, presetId, { explicitSpec: true });
    return;
  }
  const presetBtn = ev.target.closest?.('.figure-preset-btn[data-figure-preset]');
  if (!presetBtn) return;
  const form = presetBtn.closest('#figure-form.visual-figure-form');
  if (!form) return;
  const widthInput = form.querySelector('input[name="width"]');
  const nextSpec = buildFigurePresetSpec(presetBtn.dataset.figurePreset, widthInput ? widthInput.value : 480);
  figureEditor({ id: form.dataset.id, v: Number(form.dataset.version) || 1, figure: nextSpec }, presetBtn.dataset.figurePreset, { explicitSpec: true });
}); document.addEventListener('keydown', ev => { const modalBusy = Boolean($('#dialog')?.open || $('#dialog-layer2')?.open || $('#mach-command-palette:not([hidden])') || $('.composer-shell')); if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter' && ev.target.id === 'chat-input') { ev.preventDefault(); $('#chat-form')?.requestSubmit(); } if (!ev.defaultPrevented && !modalBusy && (ev.ctrlKey || ev.metaKey) && ['f', 'h'].includes(ev.key.toLowerCase())) { ev.preventDefault(); showFind(ev.key.toLowerCase() === 'h'); } if (!ev.defaultPrevented && !modalBusy && ev.key === 'Escape' && $('.studio-find')) { ev.preventDefault(); closeFind(true); } }); }
}
function paintWords() { const e = c.exam(), totals = effectiveStudioTotals(e), qEl = $('.studio-q-count'); if (qEl) { if (totals.hasTracks) { const pts = totals.effectivePoints.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); qEl.textContent = `${totals.effectiveCount} câu hiệu lực · ${pts}đ`; } else { qEl.textContent = e.questions.length + ' câu'; } } const n = $('.studio-word-count'); if (n) n.textContent = e.questions.reduce((s, q) => s + questionStemText(q).trim().split(/\s+/).filter(Boolean).length, 0).toLocaleString('vi-VN') + ' từ'; }
function parseChartItemsTextarea(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const sep = line.includes('|') ? '|' : (line.includes(':') ? ':' : '\t');
      const idx = line.lastIndexOf(sep);
      if (idx <= 0) return null;
      const label = line.slice(0, idx).trim();
      const val = Number(line.slice(idx + 1).trim().replace(',', '.'));
      return label && Number.isFinite(val) ? { label, value: val } : null;
    })
    .filter(Boolean)
    .slice(0, 12);
}
function normalizeAngle360(deg, fallback = 0) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return fallback;
  let w = ((Math.round(n) + 180) % 360 + 360) % 360 - 180;
  if (w === -180 && n > 0) w = 180;
  return w;
}
function normalizeYaw(deg) {
  return normalizeAngle360(deg, 36);
}
function normalizePitch(deg) {
  return normalizeAngle360(deg, 26);
}
function isInteractive3D(spec) {
  return Boolean(spec && spec.kind === 'graph3d' && spec.style !== 'contour');
}
function syncGraph3DControls() {
  const previewEl = $('#figure-preview');
  const active3D = isInteractive3D(figureState);
  if (previewEl) previewEl.classList.toggle('is-orbit-3d', active3D);
  const hud = $('.figure-orbit-hud');
  if (hud) hud.hidden = !active3D;
  if (!figureState || figureState.kind !== 'graph3d') return;
  const yaw = normalizeYaw(figureState.yaw ?? 36);
  const pitch = normalizePitch(figureState.pitch ?? 26);
  const yawReadout = document.querySelector('[data-graph-readout="yaw"]');
  const pitchReadout = document.querySelector('[data-graph-readout="pitch"]');
  if (yawReadout) yawReadout.textContent = `${yaw}°`;
  if (pitchReadout) pitchReadout.textContent = `${pitch}°`;
  const yawInput = document.querySelector('input[data-graph-field="yaw"]');
  const pitchInput = document.querySelector('input[data-graph-field="pitch"]');
  if (yawInput && yawInput !== document.activeElement) yawInput.value = String(yaw);
  if (pitchInput && pitchInput !== document.activeElement) pitchInput.value = String(pitch);
  const hudAngles = document.querySelector('[data-graph-hud-angles]');
  if (hudAngles) hudAngles.textContent = `${yaw}° / ${pitch}°`;
  const hintEl = $('#figure-preview-hint');
  if (hintEl) {
    hintEl.textContent = active3D
      ? 'Kéo tự do 360° mọi hướng trên đồ thị · Nhấp đúp để đặt lại góc'
      : 'Đường đồng mức f(x, y) = c kèm đánh dấu điểm dừng';
  }
  const presets = { default: [36, 26], top: [38, 68], front: [0, 16] };
  document.querySelectorAll('.graph-view-btn[data-graph-view-preset]').forEach(btn => {
    const target = presets[btn.dataset.graphViewPreset];
    const match = Boolean(target && Math.abs(yaw - target[0]) <= 2 && Math.abs(pitch - target[1]) <= 2);
    btn.classList.toggle('is-active', match);
    btn.setAttribute('aria-pressed', match ? 'true' : 'false');
  });
}
function setGraph3DView(yaw, pitch) {
  if (!figureState || figureState.kind !== 'graph3d') return;
  const next = clone(figureState);
  next.yaw = normalizeYaw(yaw);
  next.pitch = normalizePitch(pitch);
  previewFigure(next);
}
function applyGraphControlChange(target) {
  if (!figureState || !['graph2d', 'graph3d', 'chart'].includes(figureState.kind)) return false;
  const field = target?.dataset?.graphField;
  if (!field) return false;
  const next = clone(figureState);
  if (field === 'expressions' && next.kind === 'graph2d') {
    next.expressions = String(target.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 4);
  } else if (field === 'expression' && next.kind === 'graph3d') {
    next.expression = String(target.value || '').trim();
  } else if ((field === 'xLabel' || field === 'yLabel') && next.kind === 'graph2d') {
    next[field] = String(target.value || '').trim();
  } else if (field === 'chartType' && next.kind === 'chart') {
    next.chartType = ['bar', 'line', 'pie'].includes(target.value) ? target.value : 'bar';
  } else if (field === 'chartItems' && next.kind === 'chart') {
    next.items = parseChartItemsTextarea(target.value);
  } else if (field === 'unit' && next.kind === 'chart') {
    next.unit = String(target.value || '').trim();
  } else if (['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax', 'yaw', 'pitch'].includes(field)) {
    const val = Number(target.value);
    if (Number.isFinite(val)) {
      if (field === 'yaw') next.yaw = normalizeYaw(val);
      else if (field === 'pitch') next.pitch = normalizePitch(val);
      else next[field] = val;
    }
  } else if (field === 'style' && next.kind === 'graph3d') {
    next.style = target.value === 'contour' ? 'contour' : 'surface';
    const angleWrap = document.querySelector('[data-graph-angles]');
    if (angleWrap) angleWrap.hidden = next.style === 'contour';
  } else if (['grid', 'shadeBetween', 'showCritical'].includes(field)) {
    next[field] = Boolean(target.checked);
  } else {
    return false;
  }
  previewFigure(next);
  return true;
}
function handleInput(ev) { if (ev.target.matches('.paper .title-input')) { ev.target.style.height = 'auto'; ev.target.style.height = ev.target.scrollHeight + 'px'; } if (ev.target.id === 'chat-input') { ev.target.style.height = 'auto'; ev.target.style.height = Math.min(150, Math.max(52, ev.target.scrollHeight)) + 'px'; } if (ev.target.closest('.studio-find')) findMatches(); if (ev.target.matches('[data-graph-field]')) { applyGraphControlChange(ev.target); return; } if (ev.target.matches('#figure-form input[name="width"]') && figureState) { const w = Number(ev.target.value); if (Number.isFinite(w) && w >= 180 && w <= 700) { figureState.width = Math.round(w); $('#figure-spec').value = JSON.stringify(figureState, null, 2); } return; } if (ev.target.matches('[data-point-axis]') && figureState?.points) { const { pointAxis: axis, pointName: name } = ev.target.dataset; const next = clone(figureState); next.points[name][axis] = Number(ev.target.value); previewFigure(next); } if (ev.target.id === 'figure-spec') { const errEl = $('#figure-error'); let next; try { next = JSON.parse(ev.target.value); } catch { if (errEl) errEl.textContent = 'Thông số tọa độ hình chưa đúng cú pháp JSON. Kiểm tra dấu ngoặc hoặc bấm Đặt lại.'; return; } try { solveFigure(next); figureState = next; const previewEl = $('#figure-preview'); if (previewEl) previewEl.innerHTML = renderFigure(figureState); decoratePoints(); if (figureState.points) { for (const n of document.querySelectorAll('[data-point-axis]')) if (n !== document.activeElement && figureState.points[n.dataset.pointName]) n.value = Number(figureState.points[n.dataset.pointName][n.dataset.pointAxis].toFixed(2)); } if (errEl) errEl.textContent = ''; } catch (err) { const msg = String(err?.message || '').trim(); if (errEl) errEl.textContent = !msg || /fetch|network|ECONN|Unexpected|Expected|JSON|TypeError|SyntaxError|ReferenceError|invalid_|timeout/i.test(msg) ? 'Thông số tọa độ hình chưa hợp lệ. Thầy cô hãy kiểm tra lại cấu trúc hình hoặc bấm Đặt lại.' : msg; } } if (ev.target.id === 'figure-caption' && figureState) { figureState.caption = ev.target.value; syncFigure(); } }
function handleChange(ev) { if (ev.target.id === 'page-jump') jumpPage(ev.target.value); if (ev.target.matches('[data-graph-field]')) { applyGraphControlChange(ev.target); return; } if (ev.target.matches('[data-rubric-point]')) { const q = c.qget(ev.target.dataset.rubricPoint), index = Number(ev.target.dataset.index); if (!q || !Array.isArray(q.rubric) || !q.rubric[index]) return; const value = Number(String(ev.target.value ?? '').trim().replace(',', '.')), old = rubricStepPoints(q.rubric[index]), qPoints = questionPoints(q), other = q.rubric.reduce((n, r, i) => n + (i === index ? 0 : rubricStepPoints(r)), 0); const allowCent = q.rubric.some(r => { const p = rubricStepPoints(r); return p > 0 && Math.abs(p * 20 - Math.round(p * 20)) > 0.001; }) || Math.abs(qPoints * 20 - Math.round(qPoints * 20)) > 0.001; const badStep = allowCent ? Math.abs(value * 100 - Math.round(value * 100)) > 0.001 : Math.abs(value * 20 - Math.round(value * 20)) > 0.001; if (!Number.isFinite(value) || value <= 0 || badStep || Math.abs(other + value - qPoints) > .001) { ev.target.value = old; c.toast('Tổng các bước phải bằng ' + Number(qPoints ?? 0).toLocaleString('vi-VN') + ' điểm. Dùng “Điều chỉnh barem” để phân bổ lại.'); return; } c.change('Sửa điểm một bước chấm', () => { q.rubric[index].points = Math.round(value * 100) / 100; delete q.rubric[index].pointsQ4; touch(q); check(c.exam(), q); }, { renderPage: false }); } if (ev.target.matches('[data-figure-object]') && figureState?.objects) { const value = ev.target.dataset.figureObject; if (ev.target.checked && !figureState.objects.some(o => JSON.stringify(o) === value)) figureState.objects.push(JSON.parse(value)); if (!ev.target.checked) figureState.objects = figureState.objects.filter(o => JSON.stringify(o) !== value); syncFigure(); } }
function menuItem(action, label, icon = '', extra = '') { return b(action, `<span class="studio-menu-icon">${menuIcon(action)}</span><span>${label}</span>${extra}`, `class="menu-item" role="menuitem"`); }
function insertMenu(anchor) { const panel = showDropdown(anchor, `<div class="menu-list studio-insert-menu" role="menu">${menuItem('studio-question', 'Câu hỏi theo dạng', '+')}${menuItem('studio-table', 'Bảng', '▦')}${menuItem('studio-media', 'Đa phương tiện', '▧')}${menuItem('insert-audio', 'Gắn Audio nghe cho câu')}${menuItem('exam-audio', 'Gắn Audio nghe cho đề')}${menuItem('studio-sketch', 'Vẽ phác', '✎')}${menuItem('geometry', 'Hình minh họa SVG', '◇')}<hr>${menuItem('metadata', 'Đầu đề', '▤')}${menuItem('studio-layout', 'Thiết lập trang (bố cục)', '▥')}<hr>${menuItem('subject-library', 'Công thức và mẫu theo môn')}${menuItem('quotes', 'Đối chiếu đoạn trích')}${menuItem('studio-link', 'Liên kết', '🔗')}${menuItem('page-break', 'Ngắt trang', '▯', '<kbd>Ctrl+↵</kbd>')}${menuItem('studio-rule', 'Đường kẻ ngang', '—')}</div>`, 'document-menu');
  panel.addEventListener('pointerover', ev => {
    const item = ev.target.closest('[data-action="studio-table"],[data-action="studio-media"],[data-action="studio-question"]');
    if (!item) return;
    if (document.querySelector(`.insert-submenu[data-parent-action="${item.dataset.action}"]`)) return;
    if (item.dataset.action === 'studio-table') tablePicker(item);
    else if (item.dataset.action === 'studio-media') mediaMenu(item);
    else if (item.dataset.action === 'studio-question') showQuestion(item);
  });
  return panel;
}
function adjacentInsertPanel(anchor, html, cls = '') { const panel = anchor.closest('.document-menu'); if (!panel) return showDropdown(anchor, html, cls); document.querySelector('.insert-submenu')?.remove(); const flyout = document.createElement('div'); flyout.className = `floating-panel insert-submenu ${cls}`; flyout.dataset.parentAction = anchor.dataset.action; flyout.innerHTML = html; document.body.append(flyout); const r = anchor.getBoundingClientRect(), w = flyout.offsetWidth; const horizontal = getComputedStyle(anchor.parentElement).flexDirection === 'row'; let left = horizontal ? r.left : r.right - 1; if (left + w > innerWidth - 8) left = Math.max(8, horizontal ? innerWidth - w - 8 : r.left - w + 1); const top = horizontal ? panel.getBoundingClientRect().bottom + 4 : r.top; flyout.style.left = `${left}px`; flyout.style.top = `${Math.max(8, Math.min(top, innerHeight - flyout.offsetHeight - 8))}px`; return flyout; }
function mediaMenu(anchor) { const q = c.qget(c.getSelected()); adjacentInsertPanel(anchor, `<div class="menu-list media-menu" role="menu" aria-label="Chèn hình ảnh">${b('insert-image', '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 16 5-5 4 4 3-3 6 6M8 7h.01"/></svg><span>Hình ảnh</span>', `class="menu-item" role="menuitem" ${q ? '' : 'disabled'} title="Chèn hình ảnh từ máy vào vị trí con trỏ"`)}</div>`, 'media-menu-panel'); }
function captureTableInsertTarget() {
  const editorKey = currentEditorKey() || c?.getSelected?.() || c?.exam?.()?.questions?.[0]?.id || null;
  pendingTableTarget = { editorKey, cursor: captureEditorCursor(editorKey) };
  return pendingTableTarget;
}
function tablePicker(anchor) {
  captureTableInsertTarget();
  const cells = Array.from({ length: 50 }, (_, i) => {
    const r = Math.floor(i / 10) + 1, col = (i % 10) + 1;
    return b('studio-table-size', '', `${r === 1 && col === 1 ? 'class="hover-cell" ' : ''}data-rows="${r}" data-cols="${col}" aria-label="Bảng ${r} hàng ${col} cột"`);
  }).join('');
  const picker = adjacentInsertPanel(anchor, `<div class="table-picker"><div class="table-picker-body"><div class="table-grid">${cells}</div><div id="table-size-label" class="table-size-label" aria-live="polite">1 × 1</div></div><button type="button" class="table-picker-more" data-action="studio-table-custom"><svg class="table-picker-sliders-ico" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 6.5h2.2M9.2 6.5H17M3 13.5h8.2M15.2 13.5H17"/><circle cx="7.2" cy="6.5" r="2"/><circle cx="13.2" cy="13.5" r="2"/></svg><span>Tùy chọn khác</span></button></div>`, 'table-picker-panel');
  const grid = picker.querySelector('.table-grid');
  const syncCell = ev => {
    const cell = ev.target.closest('button[data-rows]');
    if (!cell) return;
    const rows = Number(cell.dataset.rows), cols = Number(cell.dataset.cols);
    const lbl = picker.querySelector('#table-size-label');
    if (lbl) lbl.textContent = `${rows} × ${cols}`;
    grid.querySelectorAll('button[data-rows]').forEach(n => n.classList.toggle('hover-cell', Number(n.dataset.rows) <= rows && Number(n.dataset.cols) <= cols));
  };
  grid?.addEventListener('pointerover', syncCell);
  grid?.addEventListener('focusin', syncCell);
}
function showCustomTableModal() {
  if (!pendingTableTarget) captureTableInsertTarget();
  const savedTarget = pendingTableTarget;
  closeFloating();
  pendingTableTarget = savedTarget;
  c.modal(
    '<span class="studio-table-modal-heading"><svg class="studio-table-head-ico" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2.5" y="3" width="15" height="14" rx="2"/><path d="M2.5 7.7h15M2.5 12.3h15M10 3v14"/></svg><span>Chèn bảng</span></span>',
    `<form id="studio-table-form" class="studio-table-form"><div class="studio-table-fields"><label class="studio-table-field"><span>Số hàng</span><input id="studio-table-rows" name="rows" type="number" min="1" max="50" step="1" value="3" required></label><label class="studio-table-field"><span>Số cột</span><input id="studio-table-cols" name="cols" type="number" min="1" max="20" step="1" value="3" required></label></div><label class="studio-table-header-row"><svg class="studio-table-t-ico" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 4.5h11M4.5 4.5v2.2M15.5 4.5v2.2M10 4.5v11M7.6 15.5h4.8"/></svg><input type="checkbox" name="withHeaderRow" checked><span>Hàng đầu là tiêu đề</span></label><div class="modal-foot studio-table-foot"><button type="button" class="ghost studio-table-cancel" data-action="close">Hủy</button><button type="submit" class="primary studio-table-submit">Áp dụng</button></div></form>`,
    'Thiết lập định dạng cho nội dung đang chọn.',
  );
}
function figureMenu(anchor) { const q = c.qget(anchor.dataset.id || c.getSelected()); adjacentInsertPanel(anchor, `<div class="menu-list" role="menu" aria-label="Hình minh họa SVG">${b('geometry', `<span>Chèn hoặc chỉnh hình minh họa<small>${q ? 'Mở công cụ vẽ cho câu đang chọn' : 'Chọn một câu để bắt đầu vẽ'}</small></span>`, `class="menu-item" role="menuitem"`)}</div>`, 'figure-menu-panel'); }
let findIndex = 0, lastFindMatches = [], findReturnFocus = null;
export function protectedMathCommandRanges(text) {
  const s = String(text || '');
  if (!s.includes('\\')) return [];
  const ranges = [];
  const mathRe = /\$\$([\s\S]+?)\$\$|(?<!\\)\$([^$\n]+?)(?<!\\)\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g;
  let m;
  while ((m = mathRe.exec(s))) {
    const inner = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
    const openLen = m[1] !== undefined || m[3] !== undefined || m[4] !== undefined ? 2 : 1;
    const base = m.index + openLen;
    const cmdRe = /(?:\\{2})+|\\(?:begin|end)\{[A-Za-z*]+\}|\\[A-Za-z]+/g;
    let cmd;
    while ((cmd = cmdRe.exec(inner))) {
      if (cmd[0].startsWith('\\\\')) continue;
      ranges.push({ start: base + cmd.index, end: base + cmd.index + cmd[0].length });
    }
  }
  return ranges;
}
function overlapsProtectedRange(ranges, start, end) {
  return ranges.some(r => start < r.end && end > r.start);
}
function formatFindSnippet(text, pos, len) {
  const rawStart = Math.max(0, pos - 20);
  let start = rawStart;
  if (rawStart > 0 && !/\s/.test(text[rawStart - 1])) {
    const ws = text.slice(rawStart, pos).search(/\s+/);
    if (ws !== -1) {
      let next = rawStart + ws;
      while (next < pos && /\s/.test(text[next])) next++;
      if (next < pos) start = next;
    }
  }
  const rawEnd = pos + len + 35, end = Math.min(text.length, rawEnd);
  return `${rawStart > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}
function findTextHits(text, query, sensitive = false, protectMath = true, protectedRangesOverride = null) {
  const raw = String(text ?? ''), qNfc = String(query ?? '').normalize('NFC');
  if (!raw || !qNfc) return [];
  const protectedRanges = protectMath ? (protectedRangesOverride || protectedMathCommandRanges(raw)) : [];
  const qCmp = sensitive ? qNfc : qNfc.toLocaleLowerCase('vi-VN');
  if (!qCmp) return [];
  const chunks = [];
  let nfcText = '';
  for (const m of raw.matchAll(/\P{M}\p{M}*|./gus)) {
    const slice = m[0], norm = slice.normalize('NFC'), nfcStart = nfcText.length;
    nfcText += norm;
    chunks.push({ rawStart: m.index, rawEnd: m.index + slice.length, nfcStart, nfcEnd: nfcText.length });
  }
  const hay = sensitive ? nfcText : nfcText.toLocaleLowerCase('vi-VN');
  const sameLen = hay.length === nfcText.length;
  const hits = [];
  let pos = 0;
  while ((pos = hay.indexOf(qCmp, pos)) !== -1) {
    const end = pos + qCmp.length;
    let rawStart = pos, rawEnd = end;
    if (sameLen) {
      const startChunk = chunks.find(ch => pos >= ch.nfcStart && pos < ch.nfcEnd);
      const endChunk = chunks.find(ch => end > ch.nfcStart && end <= ch.nfcEnd);
      if (!startChunk || !endChunk) { pos += 1; continue; }
      rawStart = startChunk.rawStart + (pos - startChunk.nfcStart);
      rawEnd = endChunk.rawStart + (end - endChunk.nfcStart);
    } else {
      rawStart = Math.min(pos, raw.length);
      rawEnd = Math.min(end, raw.length);
    }
    if (protectMath && overlapsProtectedRange(protectedRanges, rawStart, rawEnd)) { pos += 1; continue; }
    hits.push({ start: rawStart, end: rawEnd });
    pos += Math.max(1, qCmp.length);
  }
  return hits;
}
export function collectFindMatches(exam, query, sensitive = false) {
  if (!query || !exam?.questions?.length) return [];
  const protectMath = !String(query).startsWith('\\'), matches = [];
  const scan = (q, qIndex, field, subIndex, text, editable = true) => {
    if (!text) return;
    const formulaProtected = protectMath && field === 'formula' ? protectedMathCommandRanges('$' + text + '$').map(r => ({ start: r.start - 1, end: r.end - 1 })) : null;
    for (const hit of findTextHits(text, query, sensitive, protectMath, formulaProtected)) {
      matches.push({ qId: q.id, qIndex, field, subIndex, start: hit.start, end: hit.end, editable, snippet: formatFindSnippet(text, hit.start, hit.end - hit.start) });
    }
  };
  for (const [i, q] of exam.questions.entries()) {
    const passageText = String(q.passageText ?? '').trim() ? String(q.passageText) : (q.passageRichDoc ? documentPlain(q.passageRichDoc) : '');
    if (passageText) scan(q, i, 'passage', null, passageText, true);
    const stemText = questionStemText(q);
    if (stemText) scan(q, i, 'stem', null, stemText, true);
    (q.options || []).forEach((o, j) => scan(q, i, 'option', j, o, true));
    const explText = String(q.explanation ?? '').trim() ? String(q.explanation) : (q.explanationDoc ? documentPlain(q.explanationDoc) : '');
    if (explText) scan(q, i, 'explanation', null, explText, true);
    (q.rubric || []).forEach((r, k) => scan(q, i, 'rubric', k, rubricStepText(r), true));
    (q.tables || []).forEach((t, ti) => (t?.rows || []).forEach((row, ri) => (row || []).forEach((cell, ci) => {
      const text = typeof cell === 'string' ? cell : (cell && typeof cell === 'object' ? (cell.text != null ? String(cell.text) : (cell.doc ? documentPlain(cell.doc) : null)) : null);
      if (text) scan(q, i, 'table', `${ti}:${ri}:${ci}`, text, true);
    })));
    (q.formulas || []).forEach((f, k) => scan(q, i, 'formula', k, f.latex, false));
  }
  return matches;
}
function preserveRich(doc, before, after) {
  if (!doc) return null;
  try { return reconcileEditorRich(doc, before, after); } catch { return null; }
}
function replaceStringPreservingRich(text, doc, query, replacement, sensitive = false, protectMath = true) {
  const raw = String(text ?? '');
  const hits = findTextHits(raw, query, sensitive, protectMath);
  if (!hits.length) return { text: raw, doc, count: 0, changed: false };
  let cur = raw, curDoc = doc;
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i], next = cur.slice(0, hit.start) + replacement + cur.slice(hit.end);
    curDoc = preserveRich(curDoc, cur, next);
    cur = next;
  }
  return { text: cur, doc: curDoc, count: hits.length, changed: cur !== raw || hits.length > 0 };
}
export function applySingleFindReplacement(exam, match, replacement) {
  if (!match?.editable) return false;
  const q = exam.questions.find(x => x.id === match.qId);
  if (!q) return false;
  const splice = s => s.slice(0, match.start) + replacement + s.slice(match.end);
  if (match.field === 'passage') { const old = String(q.passageText ?? '').trim() ? String(q.passageText) : documentPlain(q.passageRichDoc); const next = splice(old); q.passageText = next; q.passageRichDoc = preserveRich(q.passageRichDoc, old, next); }
  else if (match.field === 'stem') { const old = questionStemText(q), next = splice(old); q.stem = next; q.richDoc = preserveRich(q.richDoc, old, next); q.runs = null; }
  else if (match.field === 'explanation') { const old = String(q.explanation ?? '').trim() ? String(q.explanation) : documentPlain(q.explanationDoc); const next = splice(old); q.explanation = next; q.explanationDoc = preserveRich(q.explanationDoc, old, next); }
  else if (match.field === 'option') { const old = String(q.options?.[match.subIndex] ?? ''), next = splice(old); q.options[match.subIndex] = next; if (Array.isArray(q.optionDocs)) q.optionDocs[match.subIndex] = preserveRich(q.optionDocs[match.subIndex], old, next); }
  else if (match.field === 'rubric') { const r = q.rubric?.[match.subIndex]; if (!r) return false; const old = rubricStepText(r), next = splice(old); r.text = next; r.richDoc = preserveRich(r.richDoc, old, next); }
  else if (match.field === 'table' && typeof match.subIndex === 'string') {
    const [ti, ri, ci] = match.subIndex.split(':').map(Number);
    const row = q.tables?.[ti]?.rows?.[ri];
    if (!row || ci < 0 || ci >= row.length) return false;
    const cell = row[ci];
    if (typeof cell === 'string') row[ci] = splice(cell);
    else if (cell && typeof cell === 'object' && (cell.text != null || cell.doc)) {
      const old = cell.text != null ? String(cell.text) : documentPlain(cell.doc), next = splice(old);
      cell.text = next; cell.doc = preserveRich(cell.doc, old, next);
    }
    else return false;
  }
  else return false;
  touch(q); check(exam, q);
  return true;
}
function closeFind(restoreFocus = true) {
  const panel = $('.studio-find');
  if (!panel) return;
  panel.remove();
  if (restoreFocus && findReturnFocus?.isConnected) findReturnFocus.focus?.();
  findReturnFocus = null;
}
function showFind(replace = false) { try { closeFloating?.(); } catch { } document.querySelectorAll('.menubar .open, .menubar-menu.open, .menu-pop.open, .menu-pop, .open').forEach(el => { el.classList?.remove('open'); if (el.classList?.contains('menu-pop')) el.remove?.(); }); if (!$('.studio-find')) findReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null; const prevQuery = $('#find-query')?.value || ''; $('.studio-find')?.remove(); findIndex = 0; lastFindMatches = []; const node = document.createElement('div'); node.className = 'studio-find'; node.innerHTML = `<div class="find-top"><input id="find-query" placeholder="Tìm chữ, bảng, công thức…" aria-label="Tìm trong tài liệu" value="${esc(prevQuery)}"><span id="find-count">0 / 0</span>${b('studio-find-prev', '↑', 'title="Kết quả trước (Shift+Enter)" aria-label="Kết quả trước" disabled')}${b('studio-find-next', '↓', 'title="Kết quả sau (Enter)" aria-label="Kết quả sau" disabled')}${b('studio-find-close', '×', 'aria-label="Đóng tìm kiếm"')}</div><div class="find-replace-row"><input id="replace-query" placeholder="Thay thế bằng…" aria-label="Nội dung thay thế">${b('studio-replace-one', 'Thay', 'disabled')}${b('studio-replace-all', 'Thay tất cả', 'disabled')}</div><label><input id="find-case" type="checkbox"> Phân biệt hoa thường</label><div id="find-results"></div>`; $('.main').append(node); if (!replace) node.querySelector('.find-replace-row').hidden = true; const qInput = $('#find-query'); qInput.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); stepFind(ev.shiftKey ? -1 : 1); } if (ev.key === 'Escape') { ev.preventDefault(); closeFind(true); } }); node.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); closeFind(true); } }); findMatches(); qInput.focus(); }
function stepFind(delta = 1) { if (!lastFindMatches.length) return; findIndex = (findIndex + delta + lastFindMatches.length) % lastFindMatches.length; renderFindMatches(); }
function renderFindMatches() { const countEl = $('#find-count'), resultsEl = $('#find-results'); if (!countEl || !resultsEl) return; const total = lastFindMatches.length, qVal = $('#find-query')?.value || ''; countEl.textContent = total ? `${findIndex + 1} / ${total}` : (qVal ? 'Không tìm thấy (0 / 0)' : '0 / 0'); document.querySelectorAll('[data-action="studio-replace-one"],[data-action="studio-replace-all"],[data-action="studio-find-prev"],[data-action="studio-find-next"]').forEach(btn => { btn.disabled = !total; }); resultsEl.innerHTML = lastFindMatches.map((m, idx) => { const q = c.exam().questions[m.qIndex]; return b('studio-find-result', `<b>${normalizeStudioType(q?.type) === 'essay' ? 'Bài' : 'Câu'} ${m.qIndex + 1}</b> <span>${esc(m.snippet)}</span> <small>${m.field === 'formula' ? 'LaTeX' : m.field === 'table' ? 'Bảng' : m.field === 'passage' ? 'Ngữ liệu' : idx + 1}</small>`, `class="${idx === findIndex ? 'find-hit active' : 'find-hit'}" data-id="${esc(m.qId)}" data-match-idx="${idx}"`); }).join(''); const cur = lastFindMatches[findIndex]; if (cur) { c.setSelected(cur.qId); document.getElementById('q-' + cur.qId)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
function captureFindState() { const panel = $('.studio-find'), rRow = panel?.querySelector('.find-replace-row'); return { query: $('#find-query')?.value || '', replacement: $('#replace-query')?.value || '', sensitive: Boolean($('#find-case')?.checked), showReplace: Boolean(rRow && !rRow.hidden), returnFocus: findReturnFocus }; }
function restoreFindAfterChange(state, nextIndex = 0) { if (!$('.studio-find')) { showFind(state.showReplace); findReturnFocus = state.returnFocus; } const qEl = $('#find-query'), rEl = $('#replace-query'), cEl = $('#find-case'); if (qEl) qEl.value = state.query; if (rEl) rEl.value = state.replacement; if (cEl) cEl.checked = state.sensitive; findIndex = nextIndex; findMatches(); }
function findMatches() { const query = $('#find-query')?.value || '', sensitive = $('#find-case')?.checked; lastFindMatches = collectFindMatches(c.exam(), query, sensitive); if (findIndex >= lastFindMatches.length) findIndex = 0; renderFindMatches(); return { query, sensitive, count: lastFindMatches.length }; }
function replaceOne() { flushEditor(); if (!lastFindMatches.length) return; const idx = findIndex, match = lastFindMatches[idx]; if (!match.editable) { c.toast('Công thức tách riêng cần sửa trực tiếp trong khung công thức.'); return; } const state = captureFindState(); c.change('Thay 1 vị trí trong tài liệu', e => { applySingleFindReplacement(e, match, state.replacement); }); restoreFindAfterChange(state, idx); c.toast('Đã thay 1 vị trí. Có thể hoàn tác.'); }
export function applyAllFindReplacements(e, query, replacement, sensitive = false) { if (!query || !e?.questions?.length) return 0; const protectMath = !String(query).startsWith('\\'); let replaced = 0; for (const q of e.questions) { let changed = false; const oldPassage = String(q.passageText ?? '').trim() ? String(q.passageText) : (q.passageRichDoc ? documentPlain(q.passageRichDoc) : ''); if (oldPassage) { const pRes = replaceStringPreservingRich(oldPassage, q.passageRichDoc, query, replacement, sensitive, protectMath); if (pRes.count && pRes.text !== oldPassage) { q.passageText = pRes.text; q.passageRichDoc = pRes.doc; changed = true; replaced += pRes.count; } } for (const field of ['stem', 'explanation']) { const docKey = field === 'stem' ? 'richDoc' : field + 'Doc'; const oldVal = field === 'stem' ? questionStemText(q) : (String(q[field] ?? '').trim() ? String(q[field]) : (q[docKey] ? documentPlain(q[docKey]) : '')); if (!oldVal) continue; const res = replaceStringPreservingRich(oldVal, q[docKey], query, replacement, sensitive, protectMath); if (res.count && res.text !== oldVal) { q[field] = res.text; q[docKey] = res.doc; if (field === 'stem') q.runs = null; changed = true; replaced += res.count; } } q.options = (q.options || []).map((t, oi) => { const oldOpt = String(t || ''); if (!oldOpt) return t; const res = replaceStringPreservingRich(oldOpt, Array.isArray(q.optionDocs) ? q.optionDocs[oi] : null, query, replacement, sensitive, protectMath); if (res.count && res.text !== oldOpt) { changed = true; replaced += res.count; if (Array.isArray(q.optionDocs)) q.optionDocs[oi] = res.doc; } return res.text; }); for (const r of q.rubric || []) { const oldR = rubricStepText(r); if (!oldR) continue; const res = replaceStringPreservingRich(oldR, r.richDoc, query, replacement, sensitive, protectMath); if (res.count && res.text !== oldR) { r.text = res.text; r.richDoc = res.doc; changed = true; replaced += res.count; } } for (const t of q.tables || []) { for (const row of t?.rows || []) { for (let ci = 0; ci < (row?.length || 0); ci++) { const cell = row[ci]; if (typeof cell === 'string') { const res = replaceStringPreservingRich(cell, null, query, replacement, sensitive, protectMath); if (res.count && res.text !== cell) { row[ci] = res.text; changed = true; replaced += res.count; } } else if (cell && typeof cell === 'object' && (cell.text != null || cell.doc)) { const oldT = cell.text != null ? String(cell.text) : documentPlain(cell.doc); if (!oldT) continue; const res = replaceStringPreservingRich(oldT, cell.doc, query, replacement, sensitive, protectMath); if (res.count && res.text !== oldT) { cell.text = res.text; cell.doc = res.doc; changed = true; replaced += res.count; } } } } } if (changed) { touch(q); check(e, q); } } return replaced; }
function replaceAll() { flushEditor(); const state = captureFindState(), { query, sensitive, count } = findMatches(), replacement = state.replacement; if (!query || !count) return; let replaced = 0; c.change('Thay ' + count + ' vị trí trong tài liệu', e => { replaced = applyAllFindReplacements(e, query, replacement, sensitive); }); restoreFindAfterChange(state, 0); c.toast('Đã thay ' + replaced + ' vị trí. Có thể hoàn tác cả lần thay.'); }
function showLayout() { closeFloating(); const l = c.exam().layout || {}; c.modal('Thiết lập trang', `<form id="studio-layout-form"><div class="grid2"><label>Khổ giấy<select name="paperSize">${['A4', 'A5', 'Letter', 'Legal'].map(x => `<option ${x === (l.paperSize || 'A4') ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label>Hướng giấy<select name="orientation"><option value="portrait">Dọc</option><option value="landscape" ${l.orientation === 'landscape' ? 'selected' : ''}>Ngang</option></select></label>${['Top', 'Bottom', 'Left', 'Right'].map((key, i) => `<label>Lề ${['trên', 'dưới', 'trái', 'phải'][i]} (mm)<input name="margin${key}" type="number" min="5" max="50" step="0.5" value="${l['margin' + key] || 18}" required></label>`).join('')}<label>Màu giấy<input type="color" name="pageColor" value="${l.pageColor || '#ffffff'}"></label></div><p class="hint">Áp dụng cho tài liệu và bản xuất Word/PDF.</p><div class="modal-foot"><button type="button" data-action="close">Hủy</button><button type="button" data-action="layout">Định dạng trang &amp; 2 cột…</button><button class="primary" type="submit">Áp dụng</button></div></form>`); }
function showQuestion(anchor) { const html = `<div class="menu-list" role="menu" aria-label="Loại câu hỏi">${[['mcq', 'Trắc nghiệm · 4 lựa chọn'], ['truefalse', 'Đúng–sai · 4 nhận định'], ['short', 'Trả lời ngắn'], ['essay', 'Tự luận · đáp án và barem']].map(([type, label]) => b('studio-add-question', label, `class="menu-item" data-type="${type}"`)).join('')}</div>`; adjacentInsertPanel(anchor, html, 'studio-question-menu'); }
function addQuestion(type) { const isChoice = ['mcq', 'truefalse'].includes(type); let rebalanced = false; c.change('Thêm câu hỏi ' + type, e => { const beforeTotalP100 = examPointsTotalP100(e); const q = { id: uid(), v: 1, type, stem: '', options: isChoice ? ['', '', '', ''] : [], answer: null, answerKnown: false, answerText: '', truthValues: type === 'truefalse' ? [null, null, null, null] : [], explanation: '', rubric: [], points: 1, topic: 'Nội dung mới', level: 1, source: null, check: null }; e.questions.push(q); rebalanced = rebalanceExamPointsToTen(e, { beforeTotalP100, addedIds: [q.id] }); }); const q = c.exam().questions.at(-1); c.setSelected(q.id); document.getElementById('q-' + q.id)?.scrollIntoView({ block: 'center' }); document.querySelector('[data-rich-id="' + q.id + '"] .tiptap')?.focus(); if (rebalanced) c.toast?.('Đã tự động cân lại điểm các câu về tổng 10 điểm.'); }
export function figureEditor(q, activePreset = '', opts = {}) {
  const realQ = c?.qget?.(q?.id) || q;
  const exam = c?.exam?.() || {};
  const stemText = questionStemText(realQ);
  activeFigureSuggestions = detectGraphSuggestionsFromText(stemText, {
    subject: exam.subject,
    tables: realQ?.tables,
    data: exam.data,
    dataLinked: Boolean(realQ?.dataLinked || realQ?.rule || realQ?.dataRefs?.length),
    dataChartTitle: exam.dataChartTitle || '',
  });
  activeSubjectTemplates = getSubjectQuickTemplates(exam.subject);
  const autoPicked = !opts.explicitSpec && !q.figure && activeFigureSuggestions.length > 0 ? activeFigureSuggestions[0] : null;
  activeFigurePreset = String(activePreset || (autoPicked ? autoPicked.id : ''));
  figureState = clone(q.figure || (autoPicked ? autoPicked.spec : triangleFigure()));
  if (!opts.explicitSpec) initialFigureSnapshot = clone(figureState);
  const isGraph2D = figureState.kind === 'graph2d';
  const isGraph3D = figureState.kind === 'graph3d';
  const isChart = figureState.kind === 'chart';
  const isGraph = isGraph2D || isGraph3D || isChart;
  const solved = solveFigure(figureState);
  if (!isGraph && figureState.points) {
    for (const name of Object.keys(figureState.points)) figureState.points[name] = solved.points[name];
  }

  const suggestionChips = activeFigureSuggestions.map((item, idx) =>
    `<button type="button" class="tiny-btn figure-suggestion-btn ${activeFigurePreset === item.id ? 'is-active' : ''}" data-figure-suggestion="${idx}" aria-pressed="${activeFigurePreset === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`
  ).join('');
  const subjectTplChips = activeSubjectTemplates.map((item, idx) =>
    `<button type="button" class="tiny-btn figure-template-btn figure-graph-btn ${activeFigurePreset === item.id ? 'is-active' : ''}" data-figure-template="${idx}" aria-pressed="${activeFigurePreset === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`
  ).join('');
  const suggestionsBarHTML = `<div class="figure-suggestions-bar ${activeFigureSuggestions.length ? 'has-detected' : ''}" role="group" aria-label="Gợi ý đồ thị và biểu đồ">
    <span class="figure-suggestions-label">${activeFigureSuggestions.length ? 'Gợi ý tự động từ đề bài:' : 'Đồ thị & biểu đồ:'}</span>
    ${suggestionChips}
    ${subjectTplChips}
    <button type="button" class="tiny-btn figure-graph-btn ${activeFigurePreset === 'function_2d' ? 'is-active' : ''}" data-figure-graph="function_2d" aria-pressed="${activeFigurePreset === 'function_2d' ? 'true' : 'false'}">Đồ thị hàm 2D</button>
    <button type="button" class="tiny-btn figure-graph-btn ${activeFigurePreset === 'function_3d' ? 'is-active' : ''}" data-figure-graph="function_3d" aria-pressed="${activeFigurePreset === 'function_3d' ? 'true' : 'false'}">Đồ thị mặt 3D</button>
    <button type="button" class="tiny-btn figure-graph-btn ${activeFigurePreset === 'chart_bar' ? 'is-active' : ''}" data-figure-graph="chart_bar" aria-pressed="${activeFigurePreset === 'chart_bar' ? 'true' : 'false'}">Biểu đồ số liệu</button>
  </div>`;

  const presetButtons = FIGURE_PRESET_ITEMS.map(item => `<button type="button" class="tiny-btn figure-preset-btn ${activeFigurePreset === item.id ? 'is-active' : ''}" data-figure-preset="${esc(item.id)}" aria-pressed="${activeFigurePreset === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`).join('');

  let asideControlsHTML = '';
  let pointsHTML = '';
  let previewHint = 'Kéo các điểm màu xanh để điều chỉnh';
  let footerHint = 'Các điểm phụ thuộc được tính lại theo ràng buộc.';

  if (isGraph2D) {
    const varName = figureState.variable || 'x';
    previewHint = `Xem trước đồ thị hàm theo biến ${varName} (cập nhật trực tiếp khi sửa)`;
    footerHint = 'Hỗ trợ nhiều đường, biến x/t/V, LaTeX (\\frac, \\sqrt, sin, cos, ln, e^x…) và xuất sạch sang Word/PDF.';
    const exprLines = (figureState.expressions || []).join('\n');
    asideControlsHTML = `<h3>Biểu thức hàm số (biến ${esc(varName)})</h3>
      <label>Biểu thức (mỗi dòng 1 hàm)
        <textarea rows="3" spellcheck="false" data-graph-field="expressions" placeholder="Ví dụ:&#10;x^2&#10;x">${esc(exprLines)}</textarea>
      </label>
      <div class="graph-bounds-grid">
        <label>Nhãn trục hoành <input type="text" value="${esc(figureState.xLabel || varName)}" data-graph-field="xLabel"></label>
        <label>Nhãn trục tung <input type="text" value="${esc(figureState.yLabel || 'y')}" data-graph-field="yLabel"></label>
        <label>${esc(varName)} từ <input type="number" step="any" value="${esc(figureState.xMin)}" data-graph-field="xMin"></label>
        <label>đến <input type="number" step="any" value="${esc(figureState.xMax)}" data-graph-field="xMax"></label>
        <label>tung từ <input type="number" step="any" value="${esc(figureState.yMin)}" data-graph-field="yMin"></label>
        <label>đến <input type="number" step="any" value="${esc(figureState.yMax)}" data-graph-field="yMax"></label>
      </div>
      <label class="source-choice"><input type="checkbox" data-graph-field="grid" ${figureState.grid !== false ? 'checked' : ''}> Hiện lưới tọa độ</label>
      <label class="source-choice"><input type="checkbox" data-graph-field="shadeBetween" ${figureState.shadeBetween ? 'checked' : ''}> Tô miền giữa 2 đồ thị</label>`;
  } else if (isGraph3D) {
    const isContour = figureState.style === 'contour';
    const curYaw = normalizeYaw(figureState.yaw ?? 36);
    const curPitch = normalizePitch(figureState.pitch ?? 26);
    previewHint = isContour ? 'Đường đồng mức f(x, y) = c kèm đánh dấu điểm dừng' : 'Kéo tự do 360° mọi hướng trên đồ thị · Nhấp đúp để đặt lại góc';
    footerHint = 'Tự phát hiện điểm dừng/cực trị số học và dựng SVG sắc nét khi in hoặc xuất Word/PDF.';
    asideControlsHTML = `<h3>Hàm hai biến f(x, y)</h3>
      <label>Biểu thức f(x, y)
        <input type="text" spellcheck="false" value="${esc(figureState.expression || '')}" data-graph-field="expression" placeholder="VD: x^3 + y^3 - 3xy">
      </label>
      <label>Kiểu hiển thị
        <select data-graph-field="style">
          <option value="surface" ${!isContour ? 'selected' : ''}>Mặt 3D (z = f(x, y))</option>
          <option value="contour" ${isContour ? 'selected' : ''}>Đường đồng mức (f(x, y) = c)</option>
        </select>
      </label>
      <div class="graph-bounds-grid">
        <label>x từ <input type="number" step="0.5" value="${esc(figureState.xMin)}" data-graph-field="xMin"></label>
        <label>đến <input type="number" step="0.5" value="${esc(figureState.xMax)}" data-graph-field="xMax"></label>
        <label>y từ <input type="number" step="0.5" value="${esc(figureState.yMin)}" data-graph-field="yMin"></label>
        <label>đến <input type="number" step="0.5" value="${esc(figureState.yMax)}" data-graph-field="yMax"></label>
        <label>z từ <input type="number" step="0.5" value="${esc(figureState.zMin)}" data-graph-field="zMin"></label>
        <label>đến <input type="number" step="0.5" value="${esc(figureState.zMax)}" data-graph-field="zMax"></label>
      </div>
      <div class="graph-orbit-panel" data-graph-angles ${isContour ? 'hidden' : ''}>
        <div class="graph-orbit-head">
          <span class="graph-orbit-title">Góc nhìn 3D</span>
          <span class="graph-orbit-hint">Xoay tự do 360°</span>
        </div>
        <div class="graph-angle-presets" role="group" aria-label="Góc nhìn 3D nhanh">
          <button type="button" class="tiny-btn graph-view-btn" data-graph-view-preset="default">Mặc định</button>
          <button type="button" class="tiny-btn graph-view-btn" data-graph-view-preset="top">Từ trên</button>
          <button type="button" class="tiny-btn graph-view-btn" data-graph-view-preset="front">Ngang</button>
        </div>
        <div class="graph-angle-compact">
          <label><span>Xoay <b data-graph-readout="yaw">${curYaw}°</b></span><input type="number" min="-180" max="180" step="1" value="${esc(curYaw)}" data-graph-field="yaw" aria-label="Góc xoay ngang"></label>
          <label><span>Nghiêng <b data-graph-readout="pitch">${curPitch}°</b></span><input type="number" min="-180" max="180" step="1" value="${esc(curPitch)}" data-graph-field="pitch" aria-label="Góc nghiêng"></label>
        </div>
      </div>
      <label class="source-choice"><input type="checkbox" data-graph-field="showCritical" ${figureState.showCritical !== false ? 'checked' : ''}> Đánh dấu điểm dừng / cực trị</label>`;
  } else if (isChart) {
    previewHint = 'Biểu đồ số liệu SVG (đổi giữa Cột / Đường / Tròn hoặc sửa trực tiếp số liệu bên phải)';
    footerHint = 'Mỗi dòng nhập “Nhãn | Giá trị” (VD: 2022 | 54,5). Xuất sắc nét sang Word và PDF.';
    const dataLines = (figureState.items || []).map(it => `${it.label} | ${it.value}`).join('\n');
    asideControlsHTML = `<h3>Biểu đồ số liệu</h3>
      <label>Loại biểu đồ
        <select data-graph-field="chartType">
          <option value="bar" ${figureState.chartType === 'bar' ? 'selected' : ''}>Biểu đồ cột</option>
          <option value="line" ${figureState.chartType === 'line' ? 'selected' : ''}>Biểu đồ đường</option>
          <option value="pie" ${figureState.chartType === 'pie' ? 'selected' : ''}>Biểu đồ tròn</option>
        </select>
      </label>
      <label>Dữ liệu (Nhãn | Giá trị)
        <textarea rows="5" spellcheck="false" data-graph-field="chartItems" placeholder="Khu vực A | 120&#10;Khu vực B | 240">${esc(dataLines)}</textarea>
      </label>
      <label>Đơn vị (tùy chọn)
        <input type="text" value="${esc(figureState.unit || '')}" data-graph-field="unit" placeholder="VD: %, triệu người, nghìn tấn">
      </label>`;
  } else {
    const optionalObjects = [];
    if (solved.points.O && solved.points.A) optionalObjects.push({ item: 'circle(O,A)', label: 'Đường tròn ngoại tiếp' });
    if (solved.points.A && solved.points.D) optionalObjects.push({ item: { type: 'segment', points: ['A', 'D'], dashed: true }, label: 'Đường cao AD' });
    asideControlsHTML = optionalObjects.length ? `<h3>Hiển thị</h3>${optionalObjects.map(({ item: o, label }) => `<label class="source-choice"><input type="checkbox" data-figure-object="${esc(JSON.stringify(o))}" ${figureState.objects.some(v => JSON.stringify(v) === JSON.stringify(o)) ? 'checked' : ''}> ${esc(label)}</label>`).join('')}` : '';
    pointsHTML = `<h3>Điểm tự do</h3>${Object.entries(figureState.points).map(([name, p]) => `<div class="point-controls"><b>${esc(name)}</b><label>x <input type="number" step="any" value="${esc(p.x)}" data-point-name="${esc(name)}" data-point-axis="x" aria-label="${esc('Tọa độ x điểm ' + name)}"></label><label>y <input type="number" step="any" value="${esc(p.y)}" data-point-name="${esc(name)}" data-point-axis="y" aria-label="${esc('Tọa độ y điểm ' + name)}"></label></div>`).join('')}`;
  }

  const deleteBtnHTML = realQ?.figure ? `<button type="button" class="danger" data-action="studio-delete-figure" data-id="${esc(q.id)}">Xóa hình</button>` : '';
  const modalTitle = isChart ? 'Chèn & chỉnh biểu đồ số liệu' : (isGraph ? 'Chèn & chỉnh đồ thị hàm số' : 'Sửa hình minh họa');
  const active3D = isInteractive3D(figureState);
  const orbitHudHTML = isGraph3D ? `<div class="figure-orbit-hud" ${active3D ? '' : 'hidden'}><span class="figure-orbit-hud-tip">Kéo tự do 360°</span><span class="figure-orbit-hud-sep" aria-hidden="true">·</span><span class="figure-orbit-hud-angles" data-graph-hud-angles>${normalizeYaw(figureState.yaw ?? 36)}° / ${normalizePitch(figureState.pitch ?? 26)}°</span><button type="button" class="figure-orbit-hud-reset" data-graph-view-preset="default" title="Đặt lại góc nhìn mặc định (hoặc nhấp đúp)">Đặt lại</button></div>` : '';
  c.modal(modalTitle, `<form id="figure-form" class="visual-figure-form" data-id="${esc(q.id)}" data-version="${esc(q.v)}">${suggestionsBarHTML}<div class="figure-presets-bar" role="group" aria-label="Mẫu hình học nhanh">${presetButtons}</div><div class="visual-figure-layout"><div><div class="figure-preview-toolbar"><span id="figure-preview-hint">${esc(previewHint)}</span>${b('studio-reset-figure', 'Đặt lại')}</div><div class="figure-preview-stage"><div id="figure-preview" class="${active3D ? 'is-orbit-3d' : ''}">${renderFigure(figureState)}</div>${orbitHudHTML}</div><p id="figure-error" role="alert"></p></div><aside>${asideControlsHTML}<label>Chú thích</label><input id="figure-caption" value="${esc(figureState.caption || '')}"><label>Độ rộng hình (px)</label><input name="width" type="number" min="180" max="700" value="${esc(figureState.width || 480)}"></aside></div><details class="figure-advanced"><summary>Chỉnh thông số tọa độ nâng cao</summary>${pointsHTML}<textarea id="figure-spec" name="spec" rows="9" spellcheck="false">${esc(JSON.stringify(figureState, null, 2))}</textarea></details><div class="modal-foot"><span>${esc(footerHint)}</span>${deleteBtnHTML}<button type="button" data-action="studio-cancel-figure">Hủy</button><button class="primary" type="submit">Lưu hình</button></div></form>`);
  decoratePoints();
  syncGraph3DControls();
}
function previewFigure(next) { try { solveFigure(next); figureState = next; syncFigure(); const err = $('#figure-error'); if (err) err.textContent = ''; } catch (e) { const err = $('#figure-error'); if (err) err.textContent = e.message; } }
function syncFigure() { if (!figureState) return; $('#figure-spec').value = JSON.stringify(figureState, null, 2); $('#figure-preview').innerHTML = renderFigure(figureState); decoratePoints(); syncGraph3DControls(); if (figureState.points) { for (const n of document.querySelectorAll('[data-point-axis]')) if (n !== document.activeElement && figureState.points[n.dataset.pointName]) n.value = Number(figureState.points[n.dataset.pointName][n.dataset.pointAxis].toFixed(2)); } const err = $('#figure-error'); if (err) err.textContent = ''; }
function decoratePoints() { const svg = $('#figure-preview svg'); if (!svg || !figureState || !figureState.points) return; const names = Object.keys(solveFigure(figureState).points), circles = [...svg.querySelectorAll('circle')].filter(n => Number(n.getAttribute('r')) < 3); circles.forEach((n, i) => { const name = names[i]; if (name in figureState.points) { n.dataset.dragPoint = name; n.setAttribute('r', '5'); n.setAttribute('fill', '#4b86c4'); n.style.cursor = 'grab'; } }); }
function drag3DOrbit(ev) {
  if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;
  if (ev.target.closest?.('.figure-orbit-hud-reset')) return;
  const preview = ev.target.closest?.('#figure-preview.is-orbit-3d');
  if (!preview || !isInteractive3D(figureState)) return;
  ev.preventDefault();
  preview.classList.add('is-dragging');
  try { preview.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
  let lastX = ev.clientX;
  let lastY = ev.clientY;
  let curYaw = normalizeYaw(figureState.yaw ?? 36);
  let curPitch = normalizePitch(figureState.pitch ?? 26);
  let rafId = 0;
  let moved = false;
  let totalDist = 0;

  const paintFrame = () => {
    rafId = 0;
    if (!preview.isConnected || !isInteractive3D(figureState)) return;
    figureState.yaw = normalizeYaw(curYaw);
    figureState.pitch = normalizePitch(curPitch);
    try {
      preview.innerHTML = renderFigure(figureState, { interactive: true });
      syncGraph3DControls();
    } catch { /* ignore transient error */ }
  };

  const move = e => {
    if (!preview.isConnected) { end(); return; }
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    totalDist += Math.hypot(dx, dy);
    if (!moved && totalDist < 2) return;
    moved = true;
    const yawSign = Math.cos((curPitch * Math.PI) / 180) >= 0 ? 1 : -1;
    curYaw += dx * 0.65 * yawSign;
    curPitch += dy * 0.62;
    if (!rafId) rafId = requestAnimationFrame(paintFrame);
  };

  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('blur', end);
    try { preview.releasePointerCapture?.(ev.pointerId); } catch { /* ignore */ }
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    preview.classList.remove('is-dragging');
    if (moved && preview.isConnected && isInteractive3D(figureState)) {
      figureState.yaw = normalizeYaw(curYaw);
      figureState.pitch = normalizePitch(curPitch);
      syncFigure();
    }
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end, { once: true });
  window.addEventListener('pointercancel', end, { once: true });
  window.addEventListener('blur', end, { once: true });
}
function dragPoint(ev) { const point = ev.target.closest?.('[data-drag-point]'); if (!point || !figureState) return; ev.preventDefault(); const svg = point.ownerSVGElement; if (!svg) return; const name = point.dataset.dragPoint, p = figureState.points?.[name], rect = svg.getBoundingClientRect(), view = svg.viewBox?.baseVal; if (!p || !rect?.width || !view?.width) return; const start = { x: ev.clientX, y: ev.clientY }, points = solveFigure(figureState).points; const coords = [...svg.querySelectorAll('circle')].filter(n => Number(n.getAttribute('r')) < 6); const names = Object.keys(points); const p2 = names.find(n => n !== name && Math.abs(points[n].x - p.x) > .1); let scale = 40; if (p2) { const a = coords[names.indexOf(name)], b = coords[names.indexOf(p2)]; if (a && b) { const computedScale = Math.abs((Number(a.getAttribute('cx')) - Number(b.getAttribute('cx'))) / (p.x - points[p2].x)); if (Number.isFinite(computedScale) && computedScale > 0) scale = computedScale; } } const startSpec = clone(figureState), worldPerPixel = view.width / (rect.width * scale); const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', end); }; const move = e => { if (svg.isConnected === false) { end(); return; } const next = clone(startSpec); next.points[name] = { x: p.x + (e.clientX - start.x) * worldPerPixel, y: p.y - (e.clientY - start.y) * worldPerPixel }; previewFigure(next); }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', end, { once: true }); window.addEventListener('pointercancel', end, { once: true }); window.addEventListener('blur', end, { once: true }); }
export async function handleStudioAction(action, node) { if (handleDesignAction(action, node)) return true; if ($('.paper.ai-writing') && (['geometry', 'edit-figure', 'quick-figure'].includes(action) || action.startsWith('studio-') && !['studio-find', 'studio-find-close', 'studio-find-result'].includes(action))) { c.toast('Chờ AI viết xong hoặc bấm Dừng trước khi sửa.'); return true; } switch (action) { case 'insert-image': case 'quick-image': c.act('image-from-device', node); return true; case 'studio-media': mediaMenu(node); return true; case 'menu': if (node.dataset.menu === 'insert') { insertMenu(node); return true; } return false; case 'studio-table': tablePicker(node); return true; case 'studio-table-custom': showCustomTableModal(); return true; case 'studio-table-size': { const target = pendingTableTarget; pendingTableTarget = null; format('insertTable', { rows: Number(node.dataset.rows), cols: Number(node.dataset.cols), withHeaderRow: true, editorKey: target?.editorKey, cursor: target?.cursor }); closeFloating(); schedulePages(); return true; } case 'studio-paragraph': format('paragraph'); closeFloating(); return true; case 'studio-rule': format('horizontalRule'); closeFloating(); schedulePages(); return true; case 'studio-link': c.modal('Chèn liên kết', `<form id="studio-link-form"><label>Địa chỉ liên kết</label><input name="url" type="url" placeholder="https://…" required><div class="modal-foot"><button type="submit" class="primary">Chèn liên kết</button></div></form>`); return true; case 'studio-question': showQuestion(node); return true; case 'studio-add-question': closeFloating(); addQuestion(node.dataset.type); return true; case 'studio-find': showFind(); return true; case 'studio-replace': showFind(true); return true; case 'studio-find-prev': stepFind(-1); return true; case 'studio-find-next': stepFind(1); return true; case 'studio-find-close': closeFind(true); return true; case 'studio-find-result': if (node.dataset.matchIdx != null) { findIndex = Number(node.dataset.matchIdx); renderFindMatches(); } else { c.setSelected(node.dataset.id); document.getElementById('q-' + node.dataset.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return true; case 'studio-replace-one': replaceOne(); return true; case 'studio-replace-all': replaceAll(); return true; case 'studio-layout': showLayout(); return true; case 'studio-prompt': { const input = $('#chat-input'); input.value = node.dataset.prompt; input.dispatchEvent(new Event('input', { bubbles: true })); $('#chat-form').requestSubmit(); return true; } case 'geometry': case 'edit-figure': case 'quick-figure': { closeFloating(); flushEditor(); const q = c.qget(node.dataset.id || c.getSelected()) || (c.exam?.()?.questions?.[0] || null); if (q) { if (c.getSelected() !== q.id) c.setSelected(q.id); figureEditor(q); } else c.toast('Thêm một câu hỏi trước khi chèn hình.'); return true; } case 'delete-figure': case 'studio-delete-figure': { closeFloating(); flushEditor(); const q = c.qget(node.dataset.id || $('#figure-form')?.dataset?.id || c.getSelected()); if (!q || !q.figure) { $('#dialog')?.close?.(); return true; } c.change('Xóa hình minh họa / đồ thị', () => { q.figure = null; touch(q); check(c.exam(), q); }); $('#dialog')?.close?.(); c.toast('Đã xóa hình minh họa / đồ thị (có thể bấm Ctrl+Z để hoàn tác).'); return true; } case 'studio-sketch': { closeFloating(); if (flushEditor()) openSketchBoard(c); return true; } case 'studio-reset-figure': { const form = $('#figure-form'); const widthEl = $('#figure-form input[name="width"]'); const w = widthEl ? Math.min(700, Math.max(180, Number(widthEl.value) || 480)) : 480; const matchedSuggestion = activeFigureSuggestions.find(s => s.id === activeFigurePreset); const matchedTemplate = activeSubjectTemplates.find(t => t.id === activeFigurePreset); if (matchedSuggestion?.spec) { const nextSpec = clone(matchedSuggestion.spec); nextSpec.width = w; figureEditor({ id: form?.dataset?.id || '', v: Number(form?.dataset?.version) || 1, figure: nextSpec }, matchedSuggestion.id, { explicitSpec: true }); return true; } if (matchedTemplate?.spec) { const nextSpec = clone(matchedTemplate.spec); nextSpec.width = w; figureEditor({ id: form?.dataset?.id || '', v: Number(form?.dataset?.version) || 1, figure: nextSpec }, matchedTemplate.id, { explicitSpec: true }); return true; } figureState = activeFigurePreset ? buildFigurePresetSpec(activeFigurePreset, w) : (initialFigureSnapshot ? clone(initialFigureSnapshot) : triangleFigure()); if (['graph2d', 'graph3d', 'chart'].includes(figureState.kind)) { figureState.width = w; figureEditor({ id: form?.dataset?.id || '', v: Number(form?.dataset?.version) || 1, figure: figureState }, activeFigurePreset, { explicitSpec: true }); return true; } const solved = solveFigure(figureState); for (const name of Object.keys(figureState.points)) figureState.points[name] = solved.points[name]; if ($('#figure-caption')) $('#figure-caption').value = figureState.caption || ''; if (widthEl) widthEl.value = figureState.width || 480; for (const cb of document.querySelectorAll('#figure-form [data-figure-object]')) { const raw = cb.dataset.figureObject; cb.checked = figureState.objects.some(v => JSON.stringify(v) === raw); } syncFigure(); return true; } case 'studio-cancel-figure': $('#dialog')?.close?.(); return true; default: return false; } }
export function handleStudioSubmit(form) { if (form.id === 'studio-table-form') { const fd = new FormData(form); const rawRows = Number(fd.get('rows')), rawCols = Number(fd.get('cols')); if (!Number.isFinite(rawRows) || rawRows < 1 || rawRows > 50 || !Number.isFinite(rawCols) || rawCols < 1 || rawCols > 20) throw Object.assign(Error('Số hàng (1–50) và số cột (1–20) phải là số nguyên dương hợp lệ.'), { isValidation: true }); const rows = Math.trunc(rawRows), cols = Math.trunc(rawCols), withHeaderRow = fd.get('withHeaderRow') !== null; const target = pendingTableTarget; pendingTableTarget = null; $('#dialog')?.close?.(); format('insertTable', { rows, cols, withHeaderRow, editorKey: target?.editorKey, cursor: target?.cursor }); schedulePages(); return true; } if (form.id === 'studio-layout-form') { const fd = new FormData(form); const rawPaper = String(fd.get('paperSize') || ''), rawOrient = String(fd.get('orientation') || ''), rawColor = String(fd.get('pageColor') || ''); c.change('Thiết lập trang', e => { const cur = e.layout || {}; e.layout = { ...cur, paperSize: ['A4', 'A5', 'Letter', 'Legal'].includes(rawPaper) ? rawPaper : (cur.paperSize || 'A4'), orientation: ['portrait', 'landscape'].includes(rawOrient) ? rawOrient : (cur.orientation || 'portrait'), pageColor: /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : (cur.pageColor || '#ffffff') }; for (const key of ['Top', 'Bottom', 'Left', 'Right']) { const raw = fd.get('margin' + key), num = Number(raw); e.layout['margin' + key] = Math.max(5, Math.min(50, raw !== null && String(raw).trim() !== '' && Number.isFinite(num) ? num : 18)); } }); $('#dialog')?.close?.(); return true; } if (form.id === 'studio-link-form') { const url = String(new FormData(form).get('url') || ''); if (!/^https?:\/\//i.test(url)) throw Object.assign(Error('Dùng địa chỉ bắt đầu bằng https:// hoặc http://.'), { isValidation: true }); format('link', url); $('#dialog')?.close?.(); return true; } return false; }

export function refreshStudio() { if (!c) return; decorateOutline(); paintWords(); updatePageStatus(); refreshDesign(); refreshUsability(); document.dispatchEvent(new CustomEvent('studio-refreshed')); }

function prepareHeading() { const old = document.querySelector('.paper .title-input'); if (old?.tagName === 'INPUT') { const title = document.createElement('textarea'); title.className = old.className; title.dataset.examField = 'title'; title.setAttribute('aria-label', 'Tên đề'); title.rows = 2; title.value = old.value; old.replaceWith(title); title.style.height = 'auto'; title.style.height = title.scrollHeight + 'px'; } }
function prepareSections() { if (document.querySelector('.paper-section[data-section-part]')) return; const exam = c.exam(), questions = exam?.questions || [], groups = resolveStudioChoiceGroups(exam); if (!questions.length) return; const types = [...new Set(questions.map(q => resolveQuestionCategory(q)))], hasTracks = groups.some(Boolean), head = document.querySelector('.paper-section'); if (!hasTracks && types.length === 1 && types[0] === 'essay') { head?.remove(); return; } const names = { mcq: 'TRẮC NGHIỆM NHIỀU LỰA CHỌN', multi: 'TRẮC NGHIỆM CHỌN NHIỀU ĐÁP ÁN', truefalse: 'TRẮC NGHIỆM ĐÚNG – SAI', short: 'TRẢ LỜI NGẮN', essay: 'TỰ LUẬN' }, roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']; let previousKey = null, part = 0; questions.forEach((q, index) => { const type = resolveQuestionCategory(q), choiceGroup = groups[index] || '', key = `${choiceGroup.toLocaleLowerCase('vi-VN')}\0${type}`; if (key === previousKey) return; previousKey = key; const group = []; for (let j = index; j < questions.length; j++) { const jType = resolveQuestionCategory(questions[j]), jGroup = groups[j] || ''; if (`${jGroup.toLocaleLowerCase('vi-VN')}\0${jType}` !== key) break; group.push(questions[j]); } const points = group.reduce((n, item) => n + questionPoints(item), 0), labelPrefix = choiceGroup ? `${choiceGroup} · ` : '', title = 'PHẦN ' + (roman[part] || part + 1) + '. ' + labelPrefix + (names[type] || names.mcq) + (points ? ' (' + points.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' điểm)' : ''); if (part === 0 && head) { head.textContent = title; head.dataset.sectionPart = String(part); } else { const section = document.createElement('h2'); section.className = 'paper-section'; section.dataset.sectionPart = String(part); section.textContent = title; document.getElementById('q-' + q.id)?.before(section); } part++; }); }
