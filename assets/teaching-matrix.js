import { randomUUID } from '../uuid.js';
import { esc, clone, LEVELS, validateMatrixRows } from '../core.js';
import { workspaceHeaders } from '../storage.js';
import { balanceParts, allocateLevels } from './matrix-allocation.js';

const normalizeType = raw => ({ mcq: 'mcq', multiple_choice: 'mcq', truefalse: 'truefalse', true_false: 'truefalse', short: 'short', short_answer: 'short', essay: 'essay' }[String(raw || 'mcq').trim().toLowerCase()] || 'mcq');
const normText = v => String(v || '').normalize('NFC').trim();
const normKey = v => normText(v).toLocaleLowerCase('vi-VN').replace(/\s+/g, ' ');
const types = [['mcq', 'Nhiều lựa chọn'], ['truefalse', 'Đúng / Sai (4 ý)'], ['short', 'Trả lời ngắn'], ['essay', 'Tự luận']];
const levels = ['Biết', 'Hiểu', 'Vận dụng'];
const visibleLevels = m => m.rows.some(r => num(r.targets[3]) > 0) ? [...levels, 'Vận dụng cao'] : levels;
const terms = ['Giữa học kì I', 'Cuối học kì I', 'Giữa học kì II', 'Cuối năm học', 'Kiểm tra khác'];
let ctx, activeId = null, tab = 'matrix';
const num = v => Number(v) || 0;
const fmt = v => Number(v.toFixed(2)).toLocaleString('vi-VN');
const field = (label, key, value, type = 'text', extra = '') => `<label>${label}<input type="${type}" data-tm-field="${key}" value="${esc(value ?? '')}" ${extra}></label>`;
const btn = (action, label, attrs = '') => `<button type="button" data-action="tm-${action}" ${attrs}>${label}</button>`;
const selected = m => ctx.state.teachingMatrices.find(x => x.id === m);
function catalog(state) {
    if (!Array.isArray(state.teachingMatrices)) state.teachingMatrices = [];
    for (const m of state.teachingMatrices) { let repaired = false; for (const r of m.rows || []) { const canonical = normalizeType(r.type); if (r.type !== canonical) { r.type = canonical; repaired = true; } if (!types.some(([t]) => t === r.type)) { r.type = 'mcq'; repaired = true; } r.targets = Array.from({ length: 4 }, (_, i) => num(r.targets?.[i])); } if (repaired) delete m.parts; }
    return state.teachingMatrices;
}
const glyph = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${({ folder: 'M3 7V5h6l2 2h10v3M3 7h18l-3 12H3z', download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5', chevron: 'm6 9 6 6 6-6', file: 'M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6', grid: 'M3 3h18v18H3zM3 9h18M9 3v18M15 3v18M3 15h18', specs: 'M8 4H5v17h14V4h-3M8 2h8v5H8zM8 11h8M8 15h8', print: 'M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z' })[name] || ''}"/></svg>`;
export function teachingHeader(state, logo) {
    const m = catalog(state).find(x => x.id === activeId); if (!m) return '';
    return `<header class="tm-document-header"><div class="tm-document-name">${logo}${btn('back', '‹ Ma trận &amp; đặc tả', 'class="tm-header-tag"')}<input data-tm-field="title" value="${esc(m.title)}" aria-label="Tên ma trận"><span class="tm-save-label" data-tm-save>Đã lưu</span></div><div class="tm-header-actions">${btn('back', glyph('folder'), 'class="tm-folder" aria-label="Ma trận của tôi" title="Quay về Ma trận của tôi"')}<div class="tm-download">${btn('export', glyph('download') + 'Tải Word', 'data-format="docx" data-section="all" class="tm-download-main"')}<details><summary aria-label="Các định dạng tải ma trận">${glyph('chevron')}</summary><div class="tm-download-menu"><small>Tải ma trận về máy</small>${[['all', 'Word', 'Khung ma trận và bản đặc tả, khổ ngang', 'file'], ['matrix', 'Chỉ khung ma trận', 'Một bảng ma trận, khổ ngang', 'grid'], ['specs', 'Chỉ bản đặc tả', 'Yêu cầu cần đạt theo mức và vị trí câu', 'specs']].map(([section, label, desc, ic]) => btn('export', glyph(ic) + `<span><b>${label}</b><small>${desc}</small></span><small>.docx</small>`, `data-format="docx" data-section="${section}"`)).join('')}<hr>${btn('export', glyph('file') + '<span><b>PDF</b><small>Khổ ngang · lưu PDF từ cửa sổ in</small></span><small>.pdf</small>', 'data-format="pdf" data-section="all"')}<hr>${btn('export', glyph('print') + '<span>In</span><small>Ctrl+P</small>', 'data-format="print" data-section="all"')}</div></details></div></div></header>`;
}
async function downloadMatrix(m, format, section) {
    const printWindow = format === 'docx' ? null : window.open('', '_blank');
    if (format !== 'docx' && !printWindow) throw Error('Cho phép mở cửa sổ mới để in hoặc lưu PDF.');
    try { const response = await fetch('/api/exports/teaching-matrix', { method: 'POST', headers: { 'Content-Type': 'application/json', ...workspaceHeaders() }, body: JSON.stringify({ matrix: m, format: format === 'docx' ? 'docx' : 'html', section }) }); if (!response.ok) { const err = await response.json().catch(() => ({})); throw Error(err.detail?.message || err.detail?.error || err.error || 'Chưa xuất được ma trận.'); } if (printWindow) { printWindow.document.write(await response.text()); printWindow.document.close(); await printWindow.document.fonts.ready; printWindow.focus(); printWindow.print(); } else { const url = URL.createObjectURL(await response.blob()), a = document.createElement('a'); a.href = url; a.download = (m.title || 'Ma_tran').replace(/[<>:"/\\|?*]/g, '_') + (section === 'all' ? '' : '_' + section) + '.docx'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500); } } catch (error) { printWindow?.close(); throw error; }
}
function fromExam(e) {
    const m = { id: randomUUID(), title: `Ma trận ${e.subject} ${e.grade} · ${e.title}`, subject: e.subject, grade: e.grade, term: terms[0], minutes: e.minutes || 45, school: e.school || '', department: e.department || '', ratio: [40, 30, 30], structure: 'custom', rows: clone(e.matrix || []), updated: Date.now() };
    m.rows = m.rows.flatMap(r => { r.chapter ||= 'Chủ đề'; r.requirements ||= ['', '', '']; const perLevel = r.pointsByLevel || r.pointsByLevelQ4?.map(p => p == null ? null : p / 4); if (!perLevel) return [r]; return r.targets.flatMap((n, i) => n ? [{ chapter: r.chapter, topic: r.topic, type: r.type, choiceGroup: r.choiceGroup, requirements: clone(r.requirements), points: num(perLevel[i]) || .25, targets: [0, 0, 0, 0].map((_, k) => k === i ? n : 0) }] : []); });
    return m;
}
const rowPoint = (r, i) => {
    if (Array.isArray(r?.pointsByLevelQ4) && r.pointsByLevelQ4[i] != null) return num(r.pointsByLevelQ4[i]) / 4;
    if (Array.isArray(r?.pointsByLevel) && r.pointsByLevel[i] != null) return num(r.pointsByLevel[i]);
    return num(r?.points ?? (r?.pointsQ4 != null ? r.pointsQ4 / 4 : (r?.points_q4 != null ? r.points_q4 / 4 : 0.25)));
};
const questionPoint = q => num(q?.points_real ?? q?.points ?? (q?.pointsQ4 != null ? q.pointsQ4 / 4 : (q?.points_q4 != null ? q.points_q4 / 4 : 0)));
export function generationRows(m) {
    return m.rows.filter(r => r.targets.some(num)).map(r => {
        const grp = rowGroup(r);
        const type = normalizeType(r.type);
        const perLvl = r.pointsByLevel || r.pointsByLevelQ4?.map(p => p == null ? null : p / 4);
        return {
            topic: normText(r.topic),
            type,
            ...(grp ? { choiceGroup: grp } : {}),
            ...(r.scoringMode ? { scoringMode: r.scoringMode } : {}),
            ...(Array.isArray(r.subLevels || r.statementLevels) ? { subLevels: clone(r.subLevels || r.statementLevels) } : {}),
            ...(Array.isArray(perLvl) ? { pointsByLevel: clone(perLvl) } : { points: point(r) }),
            ...(r.pointsQ4 != null && !Array.isArray(perLvl) ? { pointsQ4: Number(r.pointsQ4) } : {}),
            targets: [...r.targets.slice(0, 3), num(r.targets[3])],
        };
    });
}
const point = r => num(r?.points ?? (r?.pointsQ4 != null ? r.pointsQ4 / 4 : (r?.points_q4 != null ? r.points_q4 / 4 : 0.25)));
const rowGroup = r => normText(r?.choiceGroup || r?.track || '');
const branchLabel = grp => /^(?:nhánh|tự chọn)\b/iu.test(grp) ? grp : 'Nhánh ' + grp;
export function matrixSummary(m) {
    const commonPoints = [0, 0, 0], bankPoints = [0, 0, 0];
    const commonCounts = Object.fromEntries(types.map(([t]) => [t, 0]));
    const bankCounts = Object.fromEntries(types.map(([t]) => [t, 0]));
    const groups = new Map();
    let commonTotal = 0, commonCount = 0, bankTotal = 0, bankCount = 0;
    for (const r of m.rows) {
        const grp = rowGroup(r), grpKey = normKey(grp), rType = normalizeType(r.type);
        let bucket = null;
        if (grpKey) {
            if (!groups.has(grpKey)) groups.set(grpKey, { display: grp, total: 0, count: 0, levelPoints: [0, 0, 0], typeCounts: Object.fromEntries(types.map(([t]) => [t, 0])) });
            bucket = groups.get(grpKey);
        }
        r.targets.forEach((n, i) => {
            const qCount = num(n), p = qCount * rowPoint(r, i), lvl = Math.min(i, 2);
            bankPoints[lvl] += p; bankTotal += p; bankCount += qCount;
            bankCounts[rType] = (bankCounts[rType] || 0) + qCount;
            if (bucket) {
                bucket.levelPoints[lvl] += p; bucket.total += p; bucket.count += qCount;
                bucket.typeCounts[rType] = (bucket.typeCounts[rType] || 0) + qCount;
            } else {
                commonPoints[lvl] += p; commonTotal += p; commonCount += qCount;
                commonCounts[rType] = (commonCounts[rType] || 0) + qCount;
            }
        });
    }
    if (!groups.size) {
        return { total: commonTotal, points: commonPoints, counts: commonCounts, ratios: commonPoints.map(p => commonTotal ? p / commonTotal * 100 : 0) };
    }
    const trackKeys = [...groups.keys()];
    const trackNames = trackKeys.map(k => groups.get(k).display);
    const tracks = {}, tracksByKey = {};
    let refKey = trackKeys[0], maxTrackTotal = -1;
    for (const key of trackKeys) {
        const g = groups.get(key);
        const trackTotal = commonTotal + g.total;
        tracks[g.display] = trackTotal;
        tracksByKey[key] = trackTotal;
        if (g.total > maxTrackTotal) { maxTrackTotal = g.total; refKey = key; }
    }
    const ref = groups.get(refKey);
    const total = commonTotal + ref.total;
    const effectiveCount = commonCount + ref.count;
    const points = commonPoints.map((p, i) => p + ref.levelPoints[i]);
    const counts = Object.fromEntries(types.map(([t]) => [t, (commonCounts[t] || 0) + (ref.typeCounts[t] || 0)]));
    const trackValues = Object.values(tracks);
    const trackMismatch = trackValues.length > 1 && trackValues.some(v => Math.abs(v - trackValues[0]) > .001);
    return {
        total, points, counts, ratios: points.map(p => total ? p / total * 100 : 0),
        effectiveCount, bankTotal, bankCount, bankCounts, commonTotal, commonCount,
        tracks, tracksByKey, trackNames, refTrack: ref.display, refTrackKey: refKey, trackMismatch, hasBranches: true,
    };
}
export function compareMatrix(m, e) {
    const summary = matrixSummary(m), questions = e?.questions || [], issues = [];
    const inferGroupMap = new Map();
    if (summary.hasBranches) {
        const byCell = new Map();
        for (const r of m.rows || []) {
            const tKey = normKey(r.topic), rType = normalizeType(r.type), grp = rowGroup(r);
            if (!tKey) continue;
            (r.targets || []).forEach((n, i) => {
                if (num(n) <= 0) return;
                const ck = `${tKey}\0${rType}\0${i}`;
                if (!byCell.has(ck)) byCell.set(ck, new Map());
                byCell.get(ck).set(normKey(grp), grp);
            });
        }
        for (const [ck, candidates] of byCell.entries()) {
            if (candidates.size === 1) {
                const onlyVal = [...candidates.values()][0];
                if (onlyVal) inferGroupMap.set(ck, onlyVal);
            }
        }
    }
    const qBranches = questions.map(q => {
        const explicit = normText(q?.choiceGroup || q?.track || '');
        if (explicit) return explicit;
        if (!summary.hasBranches) return '';
        const lvl = typeof q?.level === 'number' ? q.level : LEVELS.indexOf(q?.level);
        const ck = `${normKey(q?.topic)}\0${normalizeType(q?.type)}\0${lvl}`;
        return inferGroupMap.get(ck) || '';
    });
    const presentBranchKeys = new Set(qBranches.map(normKey).filter(Boolean));
    let targetBranchKey = null, target = summary.total;
    if (summary.hasBranches) {
        if (presentBranchKeys.size === 1) {
            targetBranchKey = [...presentBranchKeys][0];
            target = summary.tracksByKey?.[targetBranchKey] ?? summary.total;
        } else if (presentBranchKeys.size > 1) {
            target = summary.bankTotal;
        } else {
            targetBranchKey = summary.refTrackKey || null;
            target = summary.total;
        }
    }
    const expected = new Map(), actual = new Map(), labels = new Map();
    const add = (map, k, n, meta) => { map.set(k, (map.get(k) || 0) + n); if (!labels.has(k)) labels.set(k, meta); };
    for (const r of generationRows(m)) {
        const grpKey = normKey(r.choiceGroup || '');
        if (summary.hasBranches && targetBranchKey && grpKey && grpKey !== targetBranchKey) continue;
        r.targets.forEach((n, i) => {
            const cnt = num(n);
            if (!cnt) return;
            const pts = rowPoint(r, i), ptsKey = Math.round(pts * 10000);
            const rType = normalizeType(r.type);
            const k = JSON.stringify([normKey(r.topic), rType, i, ptsKey, summary.hasBranches ? grpKey : '']);
            add(expected, k, cnt, [normText(r.topic), rType, i, pts, r.choiceGroup || '']);
        });
    }
    questions.forEach((q, idx) => {
        const qType = normalizeType(q?.type), lvl = typeof q?.level === 'number' ? q.level : LEVELS.indexOf(q?.level), pts = questionPoint(q), ptsKey = Math.round(pts * 10000);
        const grp = qBranches[idx] || '', grpKey = normKey(grp);
        const k = JSON.stringify([normKey(q?.topic), qType, lvl, ptsKey, summary.hasBranches ? grpKey : '']);
        add(actual, k, 1, [normText(q?.topic), qType, lvl, pts, grp]);
    });
    for (const key of new Set([...expected.keys(), ...actual.keys()])) {
        const want = expected.get(key) || 0, got = actual.get(key) || 0;
        if (want !== got) {
            const [topic, type, level, points, grp] = labels.get(key);
            issues.push(`${topic}${grp ? ` (${grp})` : ''} · ${types.find(t => t[0] === type)?.[1] || type} · ${LEVELS[level] || 'Chưa gán mức'} · ${fmt(points)} điểm: ${got}/${want}`);
        }
    }
    const actualPoints = questions.reduce((n, q) => n + questionPoint(q), 0);
    if (Math.abs(actualPoints - target) > .001) issues.push(`Tổng điểm ${fmt(actualPoints)}/${fmt(target)}`);
    return { ok: !issues.length, issues };
}
export function distribute(m) {
    if (m?.rows?.some(r => rowGroup(r))) {
        throw Error('Ma trận phân nhánh (Chung + A/B) đang giữ cấu trúc tự chọn theo từng nhánh; hãy sửa trực tiếp số câu hoặc điểm từng dòng thay vì Phân bổ lại.');
    }
    const validation = validateRatio(m.ratio); if (!validation.valid) throw Error(validation.message);
    const source = m.parts || { mcq: { count: 12, points: .25 }, truefalse: { count: 4, points: 1 }, short: { count: 6, points: .5 }, essay: { count: 0, points: 1 } };
    const topicMap = new Map(); for (const r of m.rows.filter(r => r.topic.trim())) { const key = r.chapter + '|' + r.topic, existing = topicMap.get(key); if (existing) existing.requirements = existing.requirements.map((v, i) => v || r.requirements?.[i] || ''); else topicMap.set(key, { chapter: r.chapter, topic: r.topic, requirements: clone(r.requirements || ['', '', '']) }); } const topics = [...topicMap.values()];
    if (!topics.length) throw Error('Thêm ít nhất một nội dung trong Phạm vi.');
    const balanced = balanceParts(source), allocation = allocateLevels(balanced.parts, m.ratio), rows = [];
    for (const [type] of types) { const p = balanced.parts[type]; if (!p?.count) continue; const group = topics.map(t => ({ ...clone(t), type, points: p.points, targets: [0, 0, 0, 0] })); for (const item of allocation.items.filter(q => q.type === type)) group[item.ordinal % group.length].targets[item.level]++; rows.push(...group); }
    m.parts = balanced.parts; m.rows = rows; if (balanced.adjusted) m.structure = 'custom';
    const notice = [balanced.adjusted ? 'Đã cân điểm từ ' + fmt(balanced.before) + ' về 10, giữ nguyên số câu từng dạng.' : '', !allocation.exact ? 'Tỉ lệ gần nhất là ' + allocation.ratios.map(fmt).join('/') + '; số câu và điểm/câu hiện tại không thể khớp chính xác ' + m.ratio.join('/') + '.' : ''].filter(Boolean).join(' ');
    return { adjusted: balanced.adjusted, exact: allocation.exact, notice };
}
function ensureParts(m) { if (!m.parts) m.parts = Object.fromEntries(types.map(([t]) => [t, { count: m.rows.filter(r => r.type === t).reduce((n, r) => n + r.targets.reduce((a, b) => a + num(b), 0), 0), points: point(m.rows.find(r => r.type === t) || { points: t === 'truefalse' ? 1 : t === 'short' ? .5 : .25 }) }])); }
function styles() {
    if (document.getElementById('tm-styles')) return; const s = document.createElement('style'); s.id = 'tm-styles'; s.textContent = `
.tm-page{flex:1;min-height:0;overflow:auto;background:var(--bg-canvas,#f3f7fb);color:var(--ink,#1a2b3c);font:14.5px/1.5 var(--font-ui,"Segoe UI",system-ui,Arial,sans-serif);padding:22px}.tm-head,.tm-controls,.tm-tabs,.tm-status,.tm-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.tm-head{justify-content:space-between;margin-bottom:18px}.tm-head input{font-size:20px;font-weight:600;min-width:220px;max-width:600px;border:1px solid transparent}:where(.tm-page) :where(button, input, select, textarea){font:inherit;border:1px solid var(--border-strong,#c2d4e8);border-radius:var(--radius-sm,8px);padding:8px 12px;background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c)}.tm-page button{cursor:pointer;transition:background .15s,border-color .15s}.tm-page button:hover{background:var(--bg-hover,#edf3fa);border-color:var(--brand-border,#b6d4f0)}.tm-page .tm-primary{background:var(--brand,#0f4c81);border-color:var(--brand,#0f4c81);color:#ffffff;font-weight:600}.tm-page .tm-primary:hover{background:var(--brand-hover,#0b3a63);border-color:var(--brand-hover,#0b3a63)}html[data-theme="dark"] .tm-page .tm-primary,html[data-theme="dark"] .tm-page .tm-library-create,html[data-theme="dark"] .tm-presets button[aria-pressed=true],html[data-theme="dark"] .tm-page .tm-requirement-actions .tm-requirement-save{background:#1d64c8;border-color:#2c78e4;color:#ffffff}html[data-theme="dark"] .tm-page .tm-primary:hover,html[data-theme="dark"] .tm-page .tm-library-create:hover{background:#165fa0;border-color:#4d9cff}.tm-page details{position:relative}.tm-page summary{list-style:none;padding:9px 13px;border:1px solid var(--border-strong,#c2d4e8);border-radius:var(--radius-md,10px);cursor:pointer;background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c)}.tm-page summary::after{content:'⌄';margin-left:12px}.tm-pop{position:absolute;top:100%;left:0;z-index:40;width:340px;max-width:85vw;max-height:70vh;overflow:auto;padding:16px;border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-lg,14px);background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);box-shadow:var(--shadow-md,0 10px 28px rgba(15,30,46,.14))}.tm-pop label{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}.tm-pop input,.tm-pop select{width:100%;box-sizing:border-box}.tm-pop .tm-ratios{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.tm-tabs{border-bottom:1px solid var(--border,#dbe6f2);margin:20px 0 12px}.tm-tabs button{border:0;border-radius:0;padding:12px;background:transparent;color:var(--ink-muted,#4b6075)}.tm-tabs button:hover{background:transparent;color:var(--brand,#0f4c81)}.tm-tabs [aria-selected=true]{border-bottom:2px solid var(--brand,#0f4c81);color:var(--brand,#0f4c81);font-weight:700}.tm-status{margin:14px 0}.tm-status>span{border:1px solid var(--border,#dbe6f2);border-radius:20px;padding:5px 12px}.tm-status .tm-ok{color:var(--ok,#15803d)}.tm-warning{color:var(--warn,#b45309)}.tm-scroll{overflow:auto;background:var(--bg-surface,#ffffff);border-radius:var(--radius-md,10px);border:1px solid var(--border,#dbe6f2)}.tm-table{border-collapse:collapse;width:100%;min-width:1080px;font-size:14px;background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c)}.tm-table th,.tm-table td{border:1px solid var(--border,#dbe6f2);padding:8px;vertical-align:top}.tm-table th{background:var(--bg-subtle,#edf3fa);color:var(--ink-strong,#0f1e2e)}.tm-table .tm-cell{padding:3px;width:65px;text-align:center}.tm-cell input{width:55px;min-width:0;padding:6px;text-align:center;border:0;background:transparent;color:inherit}.tm-level-0{background:var(--brand-soft,#e8f2fc)}.tm-level-1{background:var(--ok-bg,#f0fdf4)}.tm-level-2{background:var(--warn-bg,#fffbeb)}.tm-cell small{font-size:10px;color:var(--ink-muted,#4b6075);display:block}.tm-table textarea{width:100%;box-sizing:border-box;min-height:72px;resize:vertical}.tm-table input[data-tm-row-field]{width:160px}.tm-table .tm-number{width:65px}.tm-page .tm-muted{color:var(--ink-muted,#4b6075);font-size:13px}.tm-scope-row{border-bottom:1px solid var(--border,#dbe6f2);padding:8px 0}.tm-scope-row input,.tm-scope-row textarea{width:100%;box-sizing:border-box;margin:3px 0}.tm-scope-add{width:100%;margin-top:8px;border-style:dashed;color:var(--brand,#0f4c81)}.tm-exams{max-width:950px}.tm-exam{border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-md,12px);padding:16px;margin-bottom:12px;background:var(--bg-surface,#ffffff)}.tm-exam header{display:flex;justify-content:space-between;gap:12px}.tm-presets{display:flex;gap:6px;margin-bottom:12px}.tm-parts{display:grid;grid-template-columns:1fr 66px 66px;gap:8px;align-items:center;margin:10px 0}.tm-parts input{min-width:0;padding:5px}.tm-library{max-width:1450px;margin:auto}.tm-library h1{font:700 32px/1.2 var(--font-ui,"Segoe UI",system-ui,sans-serif)}.tm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:22px}.tm-card{text-align:left;padding:15px}.tm-card b,.tm-card small{display:block;margin-top:10px}.tm-mini{height:140px;overflow:hidden;font-size:10px;padding:15px;background:var(--bg-elevated,#fafcff);border:1px solid var(--border,#dbe6f2)}.tm-mini div{border-bottom:1px solid var(--border,#dbe6f2);padding:4px}.tm-empty{padding:30px;border:1px dashed var(--border-strong,#c2d4e8);border-radius:12px;background:var(--bg-surface,#ffffff);color:var(--ink-muted,#4b6075)}@media(max-width:700px){.tm-page{padding:12px}.tm-head input{width:100%}.tm-pop{position:fixed;top:22%;left:5%;width:90%;max-width:90%;box-sizing:border-box}.tm-library h1{font-size:26px}}`;
    s.textContent += `
.tm-library-page{padding:24px 28px 40px;color:var(--ink,#1a2b3c);background:var(--bg-canvas,#f3f7fb)}
.tm-library-page .tm-library{max-width:1500px;margin:0 auto}
.tm-library-page .tm-head{align-items:flex-end;gap:22px;margin-bottom:28px}
.tm-library-page h1{margin:0 0 10px;font:700 clamp(26px,3.2vw,36px)/1.18 var(--font-ui,"Segoe UI",system-ui,sans-serif);letter-spacing:-0.02em;color:var(--ink-strong,#0f1e2e)}
.tm-library-page .tm-head .tm-muted{margin:0;color:var(--ink-muted,#4b6075);font-size:15px;line-height:1.55}
.tm-page .tm-library-create{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:none;min-height:42px;padding:9px 18px;border:1px solid var(--brand,#0f4c81);border-radius:var(--radius-md,10px);background:var(--brand,#0f4c81);color:#ffffff;font-size:15px;font-weight:600;white-space:nowrap;box-shadow:var(--shadow-xs,0 1px 2px rgba(15,30,46,.08))}
.tm-page .tm-library-create:hover{background:var(--brand-hover,#0b3a63);border-color:var(--brand-hover,#0b3a63)}
.tm-library-page .tm-cards{grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),384px));gap:22px;align-items:start}
.tm-card-wrap{position:relative}
.tm-page .tm-card{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:0;min-width:0;width:100%;padding:0;overflow:hidden;border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-lg,14px);background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);box-shadow:var(--shadow-xs,0 1px 2px rgba(15,30,46,.05));text-align:left}
.tm-page .tm-card:hover{background:var(--bg-surface,#ffffff);border-color:var(--brand-border,#b6d4f0);box-shadow:var(--shadow-sm,0 4px 14px rgba(15,30,46,.09))}
.tm-card:focus-visible{outline:2px solid var(--brand,#0f4c81);outline-offset:3px}
.tm-card-preview{display:block;width:100%;aspect-ratio:760/530;overflow:hidden;background:#ffffff;border-bottom:1px solid var(--border,#dbe6f2)}
.tm-document-preview{display:block;width:100%;height:100%}
.tm-card-caption{display:block;min-width:0;padding:12px 15px 13px}
.tm-card-title{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:600 16px/1.4 var(--font-ui,"Segoe UI",sans-serif);color:var(--ink-strong,#0f1e2e)}
.tm-card-meta{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:400 13px/1.5 var(--font-ui,"Segoe UI",sans-serif);color:var(--ink-muted,#4b6075)}
.tm-page .tm-delete{position:absolute;top:10px;right:10px;width:32px;height:32px;padding:6px;display:grid;place-items:center;border-radius:8px;background:var(--bg-surface,#ffffff);border:1px solid var(--border,#dbe6f2);color:var(--ink-muted,#4b6075);opacity:.88}
.tm-page .tm-delete:hover{color:var(--danger,#b91c1c);border-color:var(--danger-border,#fecaca);background:var(--danger-bg,#fef2f2);opacity:1}
.tm-page .tm-delete svg{width:16px;height:16px}
@media(max-width:700px){.tm-library-page{padding:20px 16px 32px}.tm-library-page h1{font-size:26px}.tm-library-page .tm-head{align-items:flex-start;margin-bottom:24px}.tm-library-page .tm-head .tm-muted{font-size:14px}.tm-library-page .tm-cards{grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),384px))}.tm-page .tm-library-create{font-size:14px}}
`;
    s.textContent += `
.tm-document-header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 16px;border-bottom:1px solid var(--border,#dbe6f2);background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);min-height:58px;box-sizing:border-box;font:14.5px var(--font-ui,"Segoe UI",Arial,sans-serif)}
.tm-document-name,.tm-header-actions,.tm-download{display:flex;align-items:center;gap:12px;min-width:0}.tm-document-name{flex:1}.tm-header-tag{cursor:pointer;border:1px solid var(--brand-border,#b6d4f0);font:inherit;background:var(--brand-soft,#e8f2fc);color:var(--brand,#0f4c81);border-radius:var(--radius-sm,7px);padding:5px 10px;font-size:13px;font-weight:600;white-space:nowrap}.tm-header-tag:hover{background:var(--bg-tint,#e5eff9)}.tm-document-name input{flex:1;min-width:80px;max-width:650px;font:600 17px var(--font-ui,"Segoe UI",sans-serif);color:var(--ink-strong,#0f1e2e);border:1px solid transparent;border-radius:6px;padding:6px 8px;background:transparent;text-overflow:ellipsis}.tm-document-name input:hover{border-color:var(--border-strong,#c2d4e8)}.tm-save-label{font-size:12px;color:var(--ink-muted,#4b6075);white-space:nowrap}.tm-header-actions{flex:none}.tm-document-header button,.tm-document-header summary{font:14px var(--font-ui,"Segoe UI",sans-serif);cursor:pointer}.tm-document-header svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}.tm-folder{display:grid;place-items:center;padding:8px;background:transparent;border:1px solid transparent;border-radius:8px;color:var(--ink-muted,#4b6075)}.tm-folder:hover{background:var(--bg-hover,#edf3fa);color:var(--ink-strong,#0f1e2e)}.tm-download{gap:0;border-radius:999px;background:var(--brand-soft,#e8f2fc);color:var(--brand,#0f4c81);border:1px solid var(--brand-border,#b6d4f0)}.tm-download-main{display:flex;gap:8px;align-items:center;border:0;background:transparent;color:inherit;font-weight:600;border-radius:999px 0 0 999px;padding:8px 15px;white-space:nowrap}.tm-download details{position:relative}.tm-download summary{display:grid;place-items:center;padding:9px 11px;border-left:1px solid var(--brand-border,#b6d4f0);list-style:none}.tm-download summary::-webkit-details-marker{display:none}.tm-download-menu{position:absolute;right:0;top:100%;width:400px;max-width:90vw;z-index:60;border:1px solid var(--border,#dbe6f2);background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);border-radius:12px;box-shadow:var(--shadow-md,0 10px 30px rgba(15,30,46,.16));padding:8px}.tm-download-menu>small{display:block;padding:6px 12px;color:var(--ink-muted,#4b6075);font-weight:600}.tm-download-menu button{display:flex;align-items:center;gap:12px;width:100%;background:transparent;border:0;border-radius:8px;text-align:left;padding:10px 12px;color:var(--ink,#1a2b3c)}.tm-download-menu button:hover{background:var(--bg-hover,#edf3fa)}.tm-download-menu button>span{flex:1;min-width:0}.tm-download-menu b,.tm-download-menu small{display:block;font-weight:500}.tm-download-menu small{font-size:12.5px;color:var(--ink-muted,#4b6075);margin-top:2px}.tm-download-menu hr{border:0;border-top:1px solid var(--border,#dbe6f2);margin:5px}.tm-editor-page{padding:0 16px 24px}.tm-editor-page .tm-controls{align-items:center;justify-content:space-between;gap:10px;margin:0 -16px;padding:12px 16px;background:var(--bg-elevated,#fafcff);border-bottom:1px solid var(--border,#dbe6f2)}.tm-control-fields{display:flex;align-items:center;flex:1 1 750px;gap:10px;flex-wrap:wrap;min-width:0}.tm-control-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-left:auto;flex:none}.tm-control-actions button{white-space:nowrap}.tm-editor-page .tm-tabs{margin:0 -16px 12px;padding:0 16px;background:var(--bg-surface,#ffffff)}.tm-row-type{display:block;color:var(--ink-muted,#4b6075);font-size:12px}.tm-branch-pill{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;border:1px solid var(--brand-border,#b6d4f0);background:var(--brand-soft,#e8f2fc);color:var(--brand,#0f4c81);font-size:11.5px;font-weight:600;vertical-align:middle;white-space:nowrap}.tm-unused{background:repeating-linear-gradient(135deg,var(--bg-surface,#ffffff),var(--bg-surface,#ffffff) 6px,var(--bg-subtle,#edf3fa) 6px,var(--bg-subtle,#edf3fa) 7px)}.tm-table .tm-point-cell{min-width:90px;width:90px}.tm-table .tm-number{box-sizing:border-box;min-width:80px;width:80px;padding:7px 9px;text-align:center;font-size:14.5px}.tm-table .tm-cell input{box-sizing:border-box;min-width:48px;max-width:100%;font-size:15px}.tm-allocation-table{min-width:1100px}.tm-allocation-table th:first-child{min-width:170px}.tm-allocation-table tfoot td{text-align:center;color:var(--brand,#0f4c81);font-weight:700}.tm-allocation-table tfoot td:first-child{text-align:left;color:var(--ink-strong,#0f1e2e)}.tm-level-label-0{color:var(--brand,#0f4c81)}.tm-level-label-1{color:var(--ok,#15803d)}.tm-level-label-2{color:var(--warn,#b45309)}
@media(max-width:1000px){.tm-save-label{display:none}.tm-document-header{gap:8px;padding:8px}.tm-document-name{gap:8px}.tm-document-name input{font-size:15px}.tm-header-actions{gap:8px}.tm-download-main{padding:8px 12px}.tm-document-header .mach-logo{flex:none}}
`;
    s.textContent += `
.tm-controls details>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px;box-sizing:border-box;padding:7px 12px;font-size:14.5px;line-height:1.4;background:var(--bg-surface,#ffffff)}.tm-controls summary::after{display:none}.tm-controls summary::-webkit-details-marker{display:none}.tm-controls summary>svg,.tm-summary-content>svg{width:18px;height:18px;flex:none;stroke:currentColor;stroke-width:1.8;fill:none;stroke-linecap:round;stroke-linejoin:round}.tm-controls summary>svg{width:15px;height:15px;color:var(--ink-muted,#4b6075);transition:transform .15s}.tm-controls details[open]>summary>svg{transform:rotate(180deg)}.tm-summary-content{display:flex;align-items:center;gap:7px;min-width:0}.tm-summary-muted{color:var(--ink-muted,#4b6075)}.tm-controls [data-tm-menu=structure] .tm-summary-content{max-width:280px;white-space:nowrap;overflow:hidden}.tm-controls [data-structure-name]{overflow:hidden;text-overflow:ellipsis}.tm-controls .tm-pop{font-size:14.5px;line-height:1.45;padding:12px}.tm-controls details[open]>summary{border-color:var(--brand,#0f4c81);box-shadow:0 0 0 3px var(--brand-soft,#e8f2fc)}
[data-tm-menu=structure] .tm-pop{width:455px;padding:10px;box-sizing:border-box}.tm-structure-options button{display:flex;align-items:flex-start;gap:9px;width:100%;padding:10px 8px;text-align:left;border:1px solid transparent;border-radius:8px;background:var(--bg-surface,#ffffff)}.tm-structure-options button[aria-pressed=true]{background:var(--brand-soft,#e8f2fc);border-color:var(--brand-border,#b6d4f0)}.tm-structure-options button[aria-pressed=true] b{font-weight:700;color:var(--brand,#0f4c81)}.tm-option-check{width:18px;flex:none;color:var(--brand,#0f4c81);font-size:18px;line-height:1.3}.tm-structure-options b{display:block;font-size:15px;font-weight:500}.tm-structure-options small{display:block;color:var(--ink-muted,#4b6075);font-size:13px;line-height:1.5;margin-top:3px}.tm-pop hr{border:0;border-top:1px solid var(--border,#dbe6f2);margin:12px 0}.tm-menu-heading{font-size:13.5px;font-weight:600;color:var(--ink-muted,#4b6075);margin:10px 8px}.tm-structure-part{display:grid;grid-template-columns:minmax(0,1fr) 112px 14px 64px;gap:9px;align-items:center;margin:10px 8px;font-size:14.5px}.tm-structure-part>span:first-child{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tm-count-stepper{display:flex;align-items:center;border:1px solid var(--border-strong,#c2d4e8);border-radius:8px;height:36px;overflow:hidden;background:var(--bg-surface,#ffffff)}.tm-count-stepper button{border:0;background:transparent;padding:0;width:30px;height:34px;font-size:18px;color:var(--ink-muted,#4b6075)}.tm-count-stepper input{border:0;width:48px;min-width:0;text-align:center;font-weight:700;padding:4px;background:transparent}.tm-count-stepper input::-webkit-inner-spin-button,.tm-structure-part>input::-webkit-inner-spin-button{appearance:none}.tm-count-stepper input,.tm-structure-part>input{appearance:textfield;-moz-appearance:textfield}.tm-structure-part>input{width:64px;box-sizing:border-box;border-radius:6px;padding:5px 6px;text-align:center}.tm-times{text-align:center;color:var(--ink-muted,#4b6075)}.tm-structure-total{display:flex;justify-content:space-between;margin:12px 10px}.tm-structure-total strong{color:var(--brand,#0f4c81)}.tm-menu-note{font-size:13px;color:var(--ink-muted,#4b6075);margin:8px 6px;line-height:1.5}.tm-note-box{padding:10px;background:var(--bg-subtle,#edf3fa);border-radius:8px}
[data-tm-menu=ratio] .tm-pop{width:350px;padding:12px;box-sizing:border-box}.tm-ratio-summary{font-weight:700;font-size:16px}.tm-ratio-text-0{color:var(--brand,#0f4c81)}.tm-ratio-text-1{color:var(--ok,#15803d)}.tm-ratio-text-2{color:var(--warn,#b45309)}.tm-ratio-bar{display:flex;width:100%;height:11px;border-radius:5px;overflow:hidden;margin:0 0 12px;background:var(--bg-subtle,#edf3fa)}.tm-ratio-bar i{display:block;min-width:0;transition:flex .2s ease}.tm-ratio-bar .tm-ratio-color-0{background:var(--brand,#0f4c81)}.tm-ratio-bar .tm-ratio-color-1{background:var(--ok,#15803d)}.tm-ratio-bar .tm-ratio-color-2{background:var(--warn,#b45309)}.tm-ratio-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:13px}.tm-pop .tm-ratio-card{display:flex;flex-direction:column;gap:1px;margin:0;border-radius:10px;padding:9px 10px;min-width:0;font-weight:700;font-size:14.5px}.tm-ratio-card.tm-ratio-color-0{background:var(--brand-soft,#e8f2fc);color:var(--brand,#0f4c81)}.tm-ratio-card.tm-ratio-color-1{background:var(--ok-bg,#f0fdf4);color:var(--ok,#15803d)}.tm-ratio-card.tm-ratio-color-2{background:var(--warn-bg,#fffbeb);color:var(--warn,#b45309)}.tm-ratio-card input{width:100%;min-width:0;border:1px solid transparent;padding:0 2px;color:inherit;background:transparent;box-sizing:border-box;font-size:23px;line-height:1.3;font-weight:750;border-radius:6px;appearance:textfield;-moz-appearance:textfield}.tm-ratio-card input::-webkit-inner-spin-button{appearance:none}.tm-ratio-card input:focus{outline:2px solid var(--brand,#0f4c81);border-color:var(--brand-border,#b6d4f0)}.tm-presets{gap:8px}.tm-presets button{border-radius:20px;padding:5px 12px;font-size:14px;transition:background .15s,color .15s,box-shadow .15s}.tm-presets button[aria-pressed=true]{color:#ffffff;background:var(--brand,#0f4c81);border-color:var(--brand,#0f4c81);box-shadow:var(--shadow-xs,0 2px 5px rgba(15,30,46,.16));font-weight:700}.tm-ratio-error{color:var(--danger,#b91c1c);font-size:14px;margin:8px 2px}.tm-ratio-error[hidden]{display:none}.tm-allocation-table td:nth-child(n+3),.tm-allocation-table th:nth-child(n+3){text-align:center;vertical-align:middle}.tm-table .tm-cell{vertical-align:middle;text-align:center;padding:5px 4px}.tm-table .tm-cell input{display:block;width:100%;max-width:100%;height:28px;line-height:24px;padding:1px;text-align:center;font-size:16px;appearance:textfield;-moz-appearance:textfield}.tm-table .tm-cell input::-webkit-inner-spin-button{appearance:none}.tm-table .tm-cell small{display:block;min-height:16px;line-height:16px;font-size:12px;margin-top:3px;text-align:center;white-space:normal;color:var(--ink-muted,#4b6075)}.tm-point-cell input{text-align:center}.tm-editor-page .tm-table tbody tr td:last-child{text-align:center;vertical-align:middle}
@media(prefers-reduced-motion:reduce){.tm-ratio-bar i,.tm-presets button,.tm-controls summary>svg{transition:none}}@media(max-width:520px){[data-tm-menu=structure] .tm-pop{max-width:96vw;width:440px;left:2vw}.tm-structure-part{grid-template-columns:minmax(0,1fr) 100px 10px 58px;gap:5px}.tm-controls [data-tm-menu=structure] .tm-summary-content{max-width:220px}}
`;
    s.textContent += `
.tm-editor-page .tm-status{display:flex;align-items:center;gap:10px;margin:12px 0 16px;font-size:14px;line-height:1.3}
.tm-status>span{display:inline-flex;align-items:center;gap:8px;min-height:32px;box-sizing:border-box;padding:5px 12px;border:1px solid var(--border,#dbe6f2);border-radius:22px;background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);white-space:nowrap;font-weight:500}
.tm-status .tm-status-ratio{flex-wrap:wrap;gap:7px}
.tm-status-ratio>span{border:0;padding:0;border-radius:0}
.tm-status .tm-status-meter{display:inline-flex;align-items:center;width:100px;min-width:100px;height:8px;overflow:hidden;border-radius:4px}
.tm-status-meter .tm-ratio-bar{height:8px;margin:0;border-radius:4px}
.tm-status .tm-status-target{color:var(--ink-muted,#4b6075)}
.tm-status svg{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.tm-status .tm-ok{color:var(--ok,#15803d);border-color:var(--ok-border,#bbf7d0);background:var(--ok-bg,#f0fdf4)}.tm-status .tm-warning{color:var(--warn,#b45309);border-color:var(--warn-border,#f59e0b);background:var(--warn-bg,#fffbeb)}
@media(max-width:700px){.tm-editor-page .tm-status{font-size:13.5px;gap:7px}.tm-status>span{white-space:normal}.tm-status .tm-status-ratio{row-gap:4px}}
`;
    s.textContent += `
.tm-document-name{gap:9px}.tm-document-name input{flex:0 1 auto;box-sizing:border-box;width:var(--tm-title-width,240px);max-width:min(650px,55vw)}.tm-save-label{flex:none;margin-left:1px}@media(max-width:1000px){.tm-document-name input{max-width:min(320px,36vw)}}@media(max-width:640px){.tm-header-tag{display:none}}
`;
    s.textContent += `
.tm-editor-page .tm-table{font-size:15px;line-height:1.5}
.tm-allocation-table tbody td:first-child,.tm-specification-table .tm-topic-cell{font-weight:700;font-size:15.5px;text-align:left;vertical-align:top}
.tm-specification-table{table-layout:fixed;min-width:1250px}.tm-specification-table th{font-size:13.5px;font-weight:650;text-align:left;background:var(--bg-subtle,#edf3fa);color:var(--ink-strong,#0f1e2e);padding:11px 10px}
.tm-specification-table td{padding:10px;vertical-align:top}.tm-editor-page .tm-table.tm-specification-table .tm-specs-center{text-align:center;vertical-align:middle}.tm-editor-page .tm-table.tm-specification-table .tm-requirement-cell{text-align:left;vertical-align:top}.tm-specification-table .tm-specs-topic{vertical-align:top}
.tm-level-pill{display:inline-block;padding:2px 10px;border-radius:20px;font-size:13.5px;font-weight:650;line-height:1.35;white-space:nowrap}.tm-level-pill-0{background:var(--brand-soft,#e8f2fc);color:var(--brand,#0f4c81)}.tm-level-pill-1{background:var(--ok-bg,#f0fdf4);color:var(--ok,#15803d)}.tm-level-pill-2,.tm-level-pill-3{background:var(--warn-bg,#fffbeb);color:var(--warn,#b45309)}
.tm-specs-count>span{display:block}.tm-specs-count>small{display:block;margin-top:3px;font-size:12px;line-height:1.4;color:var(--ink-muted,#4b6075);overflow-wrap:anywhere}.tm-specs-total{font-size:15px}
.tm-page .tm-requirement-view{display:block;width:100%;min-height:30px;border:0;border-radius:4px;background:transparent;color:inherit;text-align:left;padding:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5;font-size:15px;font-weight:400}
.tm-page .tm-requirement-view:hover{background:var(--brand-soft,#e8f2fc)}.tm-requirement-view:focus-visible{outline:2px solid var(--brand,#0f4c81);outline-offset:3px}.tm-page .tm-requirement-empty{color:var(--ink-faint,#687c91);font-size:13.5px}
.tm-specification-table textarea[data-requirement-draft]{width:100%;min-height:125px;box-sizing:border-box;resize:vertical;border:1px solid var(--brand,#0f4c81);border-radius:6px;background:var(--bg-surface,#ffffff);color:var(--ink,#1a2b3c);font:15px/1.5 var(--font-ui,"Segoe UI",sans-serif);padding:7px}
.tm-requirement-actions{display:flex;align-items:center;gap:8px;margin-top:6px}.tm-page .tm-requirement-actions button{border-radius:6px;padding:4px 12px;font-size:13.5px;min-height:29px}.tm-page .tm-requirement-actions .tm-requirement-save{background:var(--brand,#0f4c81);color:#ffffff;border-color:var(--brand,#0f4c81)}.tm-requirement-actions button:disabled{opacity:.6}
`;
    document.head.append(s);
}
function matrixThumbnail(m) {
    const rows = m.rows.slice(0, 12), used = types.filter(([t]) => m.rows.some(r => r.type === t));
    const groups = used.length ? used : [types[0]], count = groups.length * 3, cell = 270 / count, left = 430, top = 115, rowHeight = 26;
    const text = (x, y, value, size = 9, attrs = '') => `<text x="${x}" y="${y}" font-size="${size}" ${attrs}>${esc(value)}</text>`;
    const line = (x, y, x2) => `<path d="M${x} ${y}H${x2}"/>`;
    const bottom = top + 48 + Math.max(rows.length, 8) * rowHeight;
    let grid = `<rect x="30" y="${top}" width="700" height="${bottom - top}" fill="none"/>`;
    for (const x of [65, 235, left, ...Array.from({ length: count }, (_, i) => left + (i + 1) * cell), 730]) grid += `<path d="M${x} ${top}V${bottom}"/>`;
    for (let y = top + 48; y <= bottom; y += rowHeight)grid += line(30, y, 730, y);
    grid += line(left, top + 25, 700, top + 25);
    const header = text(47, top + 28, 'TT', 8, 'text-anchor="middle"') + text(150, top + 28, 'Chương / chủ đề', 9, 'text-anchor="middle"') + text(332, top + 28, 'Nội dung / đơn vị kiến thức', 8, 'text-anchor="middle"') + text(716, top + 28, 'Điểm', 8, 'text-anchor="middle"') + groups.map(([, label], i) => text(left + (i + .5) * 3 * cell, top + 16, label, 7, 'text-anchor="middle"')).join('') + Array.from({ length: count }, (_, i) => text(left + (i + .5) * cell, top + 40, ['B', 'H', 'VD'][i % 3], 8, 'text-anchor="middle"')).join('');
    const body = rows.map((r, i) => { const y = top + 65 + i * rowHeight; return text(47, y, i + 1, 8, 'text-anchor="middle"') + text(70, y, String(r.chapter || 'Chủ đề').slice(0, 32), 8) + text(240, y, String(r.topic || '').slice(0, 37), 8) + groups.map(([t], g) => [0, 1, 2].map(l => text(left + (g * 3 + l + .5) * cell, y, t === r.type && num(r.targets[l]) ? r.targets[l] : '', 8, 'text-anchor="middle"')).join('')).join('') + text(716, y, fmt(r.targets.reduce((a, n) => a + num(n), 0) * point(r)), 8, 'text-anchor="middle"'); }).join('');
    return `<svg class="tm-document-preview" viewBox="0 0 760 530" aria-hidden="true" focusable="false"><rect width="760" height="530" fill="white"/><g fill="#252525" font-family="Times New Roman,serif">${text(170, 31, m.department || 'MA TRẬN ĐỀ KIỂM TRA', 9, 'text-anchor="middle"')}${text(170, 46, m.school || 'BẢN MA TRẬN ĐÃ LƯU', 9, 'text-anchor="middle" font-weight="bold"')}${text(555, 31, 'MA TRẬN VÀ BẢN ĐẶC TẢ ĐỀ KIỂM TRA', 10, 'text-anchor="middle" font-weight="bold"')}${text(555, 47, `${m.subject} · Lớp ${m.grade} · ${m.term || ''}`, 9, 'text-anchor="middle"')}${text(30, 93, 'I. MA TRẬN ĐỀ KIỂM TRA', 10, 'font-weight="bold"')}<g stroke="#757575" stroke-width=".55" fill="none">${grid}</g>${header}${body}${text(30, bottom + 19, `Tổng điểm: ${fmt(matrixSummary(m).total)} · Thời gian: ${m.minutes || 45} phút`, 9)}</g></svg>`;
}
function library(state) {
    const list = catalog(state);
    return `<section class="tm-page tm-library-page"><div class="tm-library"><header class="tm-head"><div><h1>Ma trận &amp; đặc tả</h1><p class="tm-muted">Lập ma trận và bản đặc tả đề kiểm tra theo môn học, phạm vi và cấu trúc tùy chỉnh.</p></div>${btn('new', '<span aria-hidden="true">＋</span> Tạo ma trận mới', 'class="tm-library-create"')}</header><div class="tm-cards">${list.map(m => { const date = m.updated ? new Date(m.updated).toLocaleDateString('vi-VN') : ''; const meta = `${m.subject} · Lớp ${m.grade}${m.term ? ' · ' + m.term : ''} · ${state.exams.filter(e => e.teachingMatrixId === m.id).length} đề đã soạn${date ? ' · ' + date : ''}`; return `<div class="tm-card-wrap"><button type="button" class="tm-card" data-action="tm-open" data-id="${esc(m.id)}" aria-label="Mở ${esc(m.title)}"><span class="tm-card-preview">${matrixThumbnail(m)}</span><span class="tm-card-caption"><span class="tm-card-title" title="${esc(m.title)}">${esc(m.title)}</span><span class="tm-card-meta" title="${esc(meta)}">${esc(meta)}</span></span></button>${btn('delete', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>', `title="Xóa ma trận" class="tm-delete" data-id="${esc(m.id)}" aria-label="Xóa ${esc(m.title)}"`)}</div>`; }).join('') || '<p class="tm-empty">Chưa có ma trận. Bấm Tạo ma trận mới để bắt đầu.</p>'}</div></div></section>`;
}
const pop = (label, html, key = '') => `<details data-tm-menu="${key}"><summary><span class="tm-summary-content">${label}</span>${glyph('chevron')}</summary><div class="tm-pop">${html}</div></details>`;
const bookIcon = () => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v16M12 5C8 2 4 3 2 4v15c3-1 6-1 10 2 4-3 7-3 10-2V4c-2-1-6-2-10 1Z"/></svg>';
const structureOptions = [
    ['mixed', 'Theo CV 7991: 3 - 2 - 2 - 3 điểm', 'Nhiều lựa chọn 3 điểm, Đúng - Sai 2 điểm, Trả lời ngắn 2 điểm, Tự luận 3 điểm; Biết 40% - Hiểu 30% - Vận dụng 30%. Số câu do thầy cô chọn.'],
    ['graduation', 'Kiểu đề tốt nghiệp THPT môn Toán', '12 câu nhiều lựa chọn × 0,25; 4 câu Đúng - Sai (chấm 0,1 / 0,25 / 0,5 / 1 theo số ý đúng); 6 câu trả lời ngắn × 0,5.'],
    ['no-short', 'Theo CV 7991, môn không có trả lời ngắn', 'Môn không dùng dạng trả lời ngắn thì chuyển 2 điểm phần này sang Đúng - Sai (chú thích của CV 7991).'],
];
const structureName = key => structureOptions.find(([id]) => id === key)?.[1] || 'Tùy chỉnh';
const presetParts = key => key === 'graduation' ? { mcq: { count: 12, points: .25 }, truefalse: { count: 4, points: 1 }, short: { count: 6, points: .5 }, essay: { count: 0, points: 1 } } : key === 'mixed' ? { mcq: { count: 12, points: .25 }, truefalse: { count: 2, points: 1 }, short: { count: 4, points: .5 }, essay: { count: 3, points: 1 } } : { mcq: { count: 12, points: .25 }, truefalse: { count: 4, points: 1 }, short: { count: 0, points: .5 }, essay: { count: 3, points: 1 } };
function scopeMenu(m) { return `${field('Môn học', 'subject', m.subject)}${field('Lớp', 'grade', m.grade, 'number', 'min="1" max="12"')}<p class="tm-muted">Nội dung và yêu cầu do thầy cô nhập.</p>${m.rows.map((r, i) => `<div class="tm-scope-row"><strong>${esc(types.find(([type]) => type === r.type)?.[1] || 'Nhiều lựa chọn')}</strong><input aria-label="Chương hoặc chủ đề" data-tm-row-field="chapter" data-row="${i}" value="${esc(r.chapter || '')}" placeholder="Chương / chủ đề"><input aria-label="Nội dung hoặc bài học" data-tm-row-field="topic" data-row="${i}" value="${esc(r.topic)}" placeholder="Nội dung / bài học">${btn('remove', 'Xóa dòng', `data-row="${i}"`)}</div>`).join('')}${btn('add', '+ Thêm dòng nội dung', 'class="tm-scope-add"')}`; }
const partTotal = m => Object.values(m.parts).reduce((n, p) => n + num(p.count) * num(p.points), 0);
function structureMenu(m) {
    return `<div class="tm-structure-options">${structureOptions.map(([id, title, desc]) => btn('structure', `<span class="tm-option-check" aria-hidden="true">${m.structure === id ? '✓' : ''}</span><span><b>${title}</b><small>${desc}</small></span>`, `data-structure="${id}" aria-pressed="${m.structure === id}"`)).join('')}</div><hr><p class="tm-menu-heading">Số câu, điểm mỗi câu</p><div class="tm-part-list">${types.filter(([t]) => m.parts[t].count > 0 || (m.structure !== 'graduation' && t !== 'short') || t !== 'essay').map(([t, label]) => `<div class="tm-structure-part"><span title="${label}">${t === 'mcq' ? 'Trắc nghiệm nhiều phương án' : t === 'truefalse' ? 'Trắc nghiệm đúng sai (4 ý)' : t === 'short' ? 'Trắc nghiệm trả lời ngắn' : 'Tự luận'}</span><div class="tm-count-stepper">${btn('part-step', '−', `data-part="${t}" data-delta="-1" aria-label="Giảm số câu ${label}"`)}<input type="number" min="0" max="100" step="1" data-part="${t}" data-kind="count" aria-label="Số câu ${label}" value="${m.parts[t].count}">${btn('part-step', '+', `data-part="${t}" data-delta="1" aria-label="Tăng số câu ${label}"`)}</div><span class="tm-times">×</span><input type="number" min="0.05" max="10" step="0.05" data-part="${t}" data-kind="${t === 'truefalse' ? 'statement-points' : 'points'}" aria-label="${t === 'truefalse' ? 'Điểm mỗi ý' : 'Điểm mỗi câu'} ${label}" value="${t === 'truefalse' ? m.parts[t].points / 4 : m.parts[t].points}"></div>`).join('')}</div><div class="tm-structure-total"><b>Tổng</b><strong data-structure-total>${fmt(partTotal(m))} điểm</strong></div><p class="tm-muted">Đúng/Sai: số câu × 4 ý × điểm mỗi ý = điểm tối đa của cả phần.</p><p class="tm-menu-note">Tham khảo: CV 7991 và cấu trúc đề tốt nghiệp THPT. Thầy cô điều chỉnh trực tiếp theo lớp dạy.</p><p class="tm-menu-note tm-note-box">Thời gian và phạm vi kiểm tra tùy theo môn, số tiết và yêu cầu cần đạt. Bấm Phân bổ lại để áp cơ cấu vào ma trận.</p>`;
}
export function validateRatio(values) { const valid = values.length === 3 && values.every(v => v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100); const total = values.reduce((a, v) => a + (Number.isFinite(Number(v)) ? Number(v) : 0), 0); return { valid: valid && Math.abs(total - 100) < 1e-6, total, message: !valid ? 'Mỗi mức cần là số từ 0 đến 100%.' : Math.abs(total - 100) > 1e-6 ? `Ba mức đang cộng ${fmt(total)}%, cần 100%.` : '' }; }
const ratioLabel = values => values.map((v, i) => `<span class="tm-ratio-text-${i}">${esc(v ?? '')}</span>`).join('/');
const ratioBar = values => { const safe = values.map(v => Math.max(0, num(v))), total = safe.reduce((a, v) => a + v, 0); return `<div class="tm-ratio-bar" aria-hidden="true">${safe.map((v, i) => `<i class="tm-ratio-color-${i}" style="flex:${total ? v : 1}"></i>`).join('')}</div>`; };
export function structureMatches(m) {
    const summary = matrixSummary(m);
    if (summary.hasBranches) {
        return Math.abs(summary.total - 10) < .001 && !summary.trackMismatch && Object.values(summary.tracks).every(v => Math.abs(v - 10) < .001);
    }
    return Math.abs(summary.total - 10) < .001 && summary.ratios.every((v, i) => Math.abs(v - Number(m.ratio[i])) < .005) && validateRatio(m.ratio).valid && types.every(([t]) => summary.counts[t] === num(m.parts?.[t]?.count)) && m.rows.every(r => !r.targets.some(num) || Math.abs(point(r) - num(m.parts?.[r.type]?.points)) < .001);
}
function statusChips(m) {
    const s = matrixSummary(m), matches = structureMatches(m);
    const label = s.hasBranches
        ? (matches ? 'Khớp cấu trúc' : Math.abs(s.total - 10) > .001 ? 'Cần chỉnh tổng điểm' : 'Lệch điểm giữa các nhánh')
        : (matches ? 'Khớp cấu trúc' : Math.abs(s.total - 10) > .001 ? 'Cần chỉnh tổng điểm' : s.ratios.some((v, i) => Math.abs(v - Number(m.ratio[i])) >= .005) ? 'Lệch tỉ lệ mục tiêu' : 'Chưa khớp cấu trúc');
    const ratioNote = s.hasBranches ? `(${s.trackNames.length} nhánh ${s.trackNames.join('/')})` : `(mục tiêu ${m.ratio.join('/')})`;
    const totalNote = s.hasBranches ? ` <small class="tm-muted">(kho ${fmt(s.bankTotal)}đ · ${s.trackNames.length} nhánh)</small>` : '';
    return `<div class="tm-status" aria-label="Tóm tắt ma trận"><span class="tm-status-ratio"><span class="tm-status-meter">${ratioBar(s.ratios)}</span><span>B ${fmt(s.ratios[0])}% · H ${fmt(s.ratios[1])}% · VD ${fmt(s.ratios[2])}%</span><span class="tm-status-target">${ratioNote}</span></span><span>Tổng ${fmt(s.total)}/10 điểm${totalNote}</span><span class="${matches ? 'tm-ok' : 'tm-warning'}" data-tm-structure-status><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${matches ? 'm4 10 4 4 8-9' : 'M10 2 1 18h18ZM10 7v5m0 2v1'}"/></svg>${label}</span></div>`;
}
function ratioMenu(m) { const validation = validateRatio(m.ratio); return `${ratioBar(m.ratio)}<div class="tm-ratio-cards">${levels.map((l, i) => `<label class="tm-ratio-card tm-ratio-color-${i}"><span>${l}</span><input type="number" min="0" max="100" step="any" data-tm-field="ratio-${i}" value="${esc(m.ratio[i] ?? '')}" aria-label="Tỉ lệ ${l}" aria-invalid="${!validation.valid}"></label>`).join('')}</div><div class="tm-presets">${[[40, 30, 30], [30, 40, 30], [40, 40, 20]].map(r => btn('ratio', r.join('/'), `data-ratio="${r.join(',')}" aria-pressed="${r.every((v, i) => v === Number(m.ratio[i]))}"`)).join('')}</div><p class="tm-ratio-error" role="status" data-ratio-error ${validation.valid ? 'hidden' : ''}>${esc(validation.message)}</p><p class="tm-menu-note">Tính theo điểm. Tham khảo tỉ lệ 40/30/30; phân bổ nguyên câu có thể tạo sai lệch nhỏ so với mục tiêu.</p>`; }
function table(m) {
    const used = types.filter(([t]) => m.rows.some(r => r.type === t));
    const lvls = visibleLevels(m), summary = matrixSummary(m), count = m.rows.reduce((sum, r) => sum + r.targets.reduce((a, n) => a + num(n), 0), 0);
    const counters = Object.fromEntries(types.map(([t]) => [t, 0])), positions = new Map();
    m.rows.forEach((r, i) => r.targets.forEach((n, l) => { const refs = []; for (let k = 0; k < num(n); k++)refs.push('C' + (++counters[r.type])); positions.set(i + '-' + l, refs.join(', ')); }));
    const rows = m.rows.map((r, i) => {
        const total = r.targets.reduce((a, n) => a + num(n), 0) * point(r), grp = rowGroup(r);
        return `<tr><td>${esc(r.chapter || 'Chủ đề')}</td><td>${esc(r.topic)}${grp ? `<span class="tm-branch-pill">${esc(branchLabel(grp))}</span>` : ''}<small class="tm-row-type">${esc(types.find(t => t[0] === r.type)?.[1] || 'Nhiều lựa chọn')}</small></td>${used.map(([t]) => lvls.map((_, l) => t === r.type ? `<td class="tm-cell tm-level-${l}"><input type="number" min="0" max="100" value="${num(r.targets[l])}" data-row="${i}" data-level="${l}" aria-label="${esc(r.topic)} ${lvls[l]}"><small>${positions.get(i + '-' + l) || ''}</small></td>` : '<td class="tm-unused"></td>').join('')).join('')}<td class="tm-point-cell"><input class="tm-number" type="number" inputmode="decimal" min="0.05" max="10" step="0.05" data-row="${i}" data-tm-row-field="points" value="${point(r)}" aria-label="Điểm mỗi câu ${esc(r.topic)}"></td><td>${fmt(total)}</td><td>${fmt(summary.total ? total / summary.total * 100 : 0)}</td></tr>`;
    }).join('');
    const totalLabel = summary.hasBranches ? `Tổng (lưu kho <span data-tm-total-count>${count}</span> câu)` : `Tổng số câu: <span data-tm-total-count>${count}</span>`;
    const summaryRow = summary.hasBranches
        ? `<tr><td colspan="2">Tổng mỗi hướng</td>${used.map(([t]) => `<td colspan="${lvls.length}">${summary.counts[t] || 0} câu/hướng · kho ${summary.bankCounts[t] || 0} câu · ${fmt(m.rows.filter(r => r.type === t && !rowGroup(r)).reduce((a, r) => a + r.targets.reduce((b, n) => b + num(n), 0) * point(r), 0) + (summary.trackNames[0] ? m.rows.filter(r => r.type === t && rowGroup(r) === summary.trackNames[0]).reduce((a, r) => a + r.targets.reduce((b, n) => b + num(n), 0) * point(r), 0) : 0))} điểm</td>`).join('')}<td colspan="3">${summary.effectiveCount} câu · ${fmt(summary.total)} điểm/hướng · lưu kho ${summary.bankCount} câu · ${fmt(summary.bankTotal)} điểm</td></tr>`
        : `<tr><td colspan="2">Số câu theo cấu trúc</td>${used.map(([t]) => `<td colspan="${lvls.length}">${summary.counts[t] || 0}/${m.parts?.[t]?.count ?? summary.counts[t] ?? 0} câu · ${fmt(m.rows.filter(r => r.type === t).reduce((a, r) => a + r.targets.reduce((b, n) => b + num(n), 0) * point(r), 0))} điểm</td>`).join('')}<td colspan="3">${count} câu · ${fmt(summary.total)} điểm</td></tr>`;
    return `<div class="tm-scroll"><table class="tm-table tm-allocation-table"><thead><tr><th rowspan="2">Chương / chủ đề</th><th rowspan="2">Nội dung / đơn vị kiến thức</th>${used.map(([, label]) => `<th colspan="${lvls.length}">${label}</th>`).join('')}<th rowspan="2">Điểm/câu</th><th rowspan="2">Điểm</th><th rowspan="2">%</th></tr><tr>${used.map(() => lvls.map((l, i) => `<th class="tm-level-label-${i}">${l}</th>`).join('')).join('')}</tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="2">${totalLabel}</th>${used.map(([t]) => lvls.map((_, l) => `<th>${m.rows.filter(r => r.type === t).reduce((a, r) => a + num(r.targets[l]), 0)}</th>`).join('')).join('')}<th></th><th>${fmt(summary.total)}</th><th>${summary.total ? 100 : 0}</th></tr>${summaryRow}</tfoot></table></div><p class="tm-muted">Sửa số trong ô để phân bổ câu. Đúng/Sai đếm theo câu 4 ý; mỗi câu được gán một mức nhận thức. Ô gạch chéo không dùng.</p>`;
}
function controls(m) {
    ensureParts(m); const topics = new Set(m.rows.map(requirementKey));
    return `<div class="tm-controls"><div class="tm-control-fields"><b>${esc(m.subject)} · Lớp ${esc(m.grade)}</b>${pop(bookIcon() + `<span data-tm-scope-count>Phạm vi: ${topics.size} nội dung</span>`, scopeMenu(m), 'scope')}${pop(`Kì: ${esc(m.term)}`, `<select data-tm-field="term">${terms.map(t => `<option ${t === m.term ? 'selected' : ''}>${t}</option>`).join('')}</select><p class="tm-muted">Đổi kì không tự thay đổi phạm vi kiến thức.</p>`, 'term')}${pop(`<span class="tm-summary-muted">Cấu trúc</span> <span data-structure-name>${esc(structureName(m.structure))}</span>`, structureMenu(m), 'structure')}${pop(`<span class="tm-summary-muted">Tỉ lệ</span> <span class="tm-ratio-summary" data-ratio-summary>${ratioLabel(m.ratio)}</span>`, ratioMenu(m), 'ratio')}${pop(`In trên Word <b>${m.minutes} phút</b>`, `${field('Thời gian (phút)', 'minutes', m.minutes, 'number', 'min="5" max="300"')}${field('Sở / Phòng GDĐT', 'department', m.department)}${field('Trường', 'school', m.school)}`, 'print')}</div><div class="tm-control-actions">${btn('distribute', '↻ Phân bổ lại')}${btn('generate', 'Soạn đề theo ma trận', 'class="tm-primary"')}</div></div>`;
}
const requirementKey = r => JSON.stringify([r.chapter || 'Chủ đề', r.topic]);
function requirementText(m, key, level) { return [...new Set(m.rows.filter(r => requirementKey(r) === key).map(r => r.requirements?.[level] || '').filter(Boolean))].join('\n'); }
const requirementView = (text, level) => btn('requirement-edit', esc(text || 'Bấm để nhập yêu cầu cần đạt'), `class="tm-requirement-view ${text ? '' : 'tm-requirement-empty'}" data-level="${level}" aria-label="Chỉnh yêu cầu cần đạt ${levels[level] || LEVELS[level]}"`);
export function specificationData(m) {
    const groups = new Map(), counters = Object.fromEntries(types.map(([t]) => [t, 0]));
    m.rows.forEach(r => { const key = requirementKey(r); if (!groups.has(key)) groups.set(key, { key, chapter: r.chapter || 'Chủ đề', topic: r.topic, counts: [0, 1, 2, 3].map(() => ({})), refs: [0, 1, 2, 3].map(() => ({})) }); const g = groups.get(key); r.targets.forEach((n, level) => { g.counts[level][r.type] = (g.counts[level][r.type] || 0) + num(n); const refs = g.refs[level][r.type] ||= []; for (let i = 0; i < num(n); i++)refs.push('C' + (++counters[r.type])); }); });
    const chapters = new Map(); for (const g of groups.values()) { g.levels = visibleLevels(m).map((_, i) => i).filter(i => Object.values(g.counts[i]).some(num) || requirementText(m, g.key, i)); if (!g.levels.length) g.levels = [0]; if (!chapters.has(g.chapter)) chapters.set(g.chapter, []); chapters.get(g.chapter).push(g); }
    return [...chapters.values()].flat();
}
function specs(m) {
    const groups = specificationData(m), used = types.filter(([t]) => m.rows.some(r => r.type === t)), chapterSpans = new Map();
    for (const g of groups) chapterSpans.set(g.chapter, (chapterSpans.get(g.chapter) || 0) + g.levels.length);
    const renderedChapters = new Set();
    const rows = groups.map(g => g.levels.map((level, index) => { const showChapter = !renderedChapters.has(g.chapter); renderedChapters.add(g.chapter); const text = requirementText(m, g.key, level), count = Object.values(g.counts[level]).reduce((a, n) => a + n, 0); return `<tr>${showChapter ? `<td rowspan="${chapterSpans.get(g.chapter)}" class="tm-topic-cell">${esc(g.chapter)}</td>` : ''}${index === 0 ? `<td rowspan="${g.levels.length}" class="tm-specs-topic">${esc(g.topic)}</td>` : ''}<td class="tm-requirement-cell" data-requirement-cell data-group="${esc(g.key)}" data-level="${level}">${requirementView(text, level)}</td><td class="tm-specs-center"><span class="tm-level-pill tm-level-pill-${level}">${levels[level] || LEVELS[level]}</span></td>${used.map(([t]) => `<td class="tm-specs-center tm-specs-count">${g.counts[level][t] ? `<span>${g.counts[level][t]}</span><small>${(g.refs[level][t] || []).join(', ')}</small>` : ''}</td>`).join('')}<td class="tm-specs-center tm-specs-total">${count || ''}</td></tr>`; }).join('')).join('');
    return `<div class="tm-scroll"><table class="tm-table tm-specification-table"><colgroup><col style="width:17%"><col style="width:16%"><col><col style="width:7%">${used.map(() => '<col style="width:9%">').join('')}<col style="width:5%"></colgroup><thead><tr><th>CHỦ ĐỀ</th><th>NỘI DUNG</th><th>YÊU CẦU CẦN ĐẠT</th><th class="tm-specs-center">MỨC</th>${used.map(([t, label]) => `<th class="tm-specs-center">${t === 'mcq' ? 'TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN' : t === 'truefalse' ? 'TRẮC NGHIỆM ĐÚNG SAI' : t === 'short' ? 'TRẮC NGHIỆM TRẢ LỜI NGẮN' : label.toLocaleUpperCase('vi-VN')}</th>`).join('')}<th class="tm-specs-center">SỐ CÂU</th></tr></thead><tbody>${rows}</tbody></table></div><p class="tm-muted">Bấm vào yêu cầu cần đạt để chỉnh sửa, sau đó chọn Lưu hoặc Hủy.</p>`;
}
function exams(m, state) { const list = state.exams.filter(e => e.teachingMatrixId === m.id); return `<div class="tm-exams">${list.map(e => { const result = compareMatrix(m, e); return `<article class="tm-exam"><header>${btn('exam', esc(e.title), `data-id="${esc(e.id)}"`)}<span>${new Date(e.created || e.updated || Date.now()).toLocaleDateString('vi-VN')}</span></header><p>${e.questions.length} câu · ${result.ok ? '✓ Khớp ma trận hiện tại' : '⚠ Chưa khớp ma trận hiện tại'}</p><label><input type="checkbox" ${result.ok ? 'checked' : ''} disabled> Kiểm tra cấu trúc tự động</label>${result.issues.length ? `<details><summary>Xem ${result.issues.length} chênh lệch</summary><ul>${result.issues.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}</article>`; }).join('') || '<p class="tm-empty">Chưa có đề dùng ma trận này. Bấm Soạn đề theo ma trận để bắt đầu.</p>'}<p class="tm-muted">Đối chiếu với ma trận hiện tại. Mỗi đề cũng giữ bản ma trận tại thời điểm tạo.</p></div>`; }
export function resetTeachingActiveMatrix() { activeId = null; tab = 'matrix'; }
export function teachingPage(state) { styles(); const m = catalog(state).find(x => x.id === activeId); if (!m) return library(state); return `<section class="tm-page tm-editor-page" data-tm-active-id="${esc(m.id)}">${controls(m)}<nav class="tm-tabs" role="tablist">${[['matrix', 'Ma trận'], ['specs', 'Bản đặc tả'], ['exams', `Đề đã soạn (${state.exams.filter(e => e.teachingMatrixId === m.id).length})`]].map(([id, label]) => btn('tab', label, `data-tab="${id}" role="tab" aria-selected="${tab === id}"`)).join('')}</nav>${statusChips(m)}${tab === 'matrix' ? table(m) : tab === 'specs' ? specs(m) : exams(m, state)}<p class="tm-muted" role="alert" data-tm-error></p></section>`; }
async function save(targetId = activeId) { const m = selected(targetId); if (m) m.updated = Date.now(); const label = document.querySelector('[data-tm-save]'); if (label) label.textContent = 'Đang lưu…'; try { await ctx.persist(); if (label?.isConnected) label.textContent = '✓ Đã lưu'; return true; } catch (e) { ctx.toast(e.message || 'Chưa lưu được ma trận.'); if (label?.isConnected) label.textContent = 'Chưa lưu được — thử lại'; return false; } }
function refreshMatrixAfterInput(root, m) {
    const scopeCount = root.querySelector('[data-tm-scope-count]');
    if (scopeCount) scopeCount.textContent = `Phạm vi: ${new Set(m.rows.map(requirementKey)).size} nội dung`;
    const status = root.querySelector('.tm-status');
    if (status) status.outerHTML = statusChips(m);
    if (tab === 'specs') {
        const specsArea = root.querySelector('.tm-specification-table')?.closest('.tm-scroll');
        if (specsArea) {
            const template = document.createElement('template');
            template.innerHTML = specs(m);
            specsArea.replaceWith(template.content.querySelector('.tm-scroll'));
        }
        return;
    }
    const allocation = root.querySelector('.tm-allocation-table');
    if (!allocation) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const focusInTable = Boolean(activeEl && allocation.contains(activeEl));
    const activeRow = focusInTable ? activeEl.dataset?.row : null;
    const activeLevel = focusInTable ? activeEl.dataset?.level : null;
    const activeField = focusInTable ? activeEl.dataset?.tmRowField : null;
    const selStart = focusInTable && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
    const selEnd = focusInTable && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;
    const template = document.createElement('template');
    template.innerHTML = table(m);
    const next = template.content.querySelector('.tm-allocation-table');
    if (!next) return;
    const curBodyRows = Array.from(allocation.tBodies[0]?.rows || []);
    const nextBodyRows = Array.from(next.tBodies[0]?.rows || []);
    const curHeadCols = Array.from(allocation.tHead?.rows || []).map(r => r.cells.length);
    const nextHeadCols = Array.from(next.tHead?.rows || []).map(r => r.cells.length);
    const layoutChanged = curBodyRows.length !== nextBodyRows.length
        || curHeadCols.length !== nextHeadCols.length
        || curHeadCols.some((c, idx) => c !== nextHeadCols[idx])
        || curBodyRows.some((r, idx) => r.cells.length !== nextBodyRows[idx]?.cells?.length);
    if (layoutChanged) {
        allocation.replaceWith(next);
        if (focusInTable && activeRow != null) {
            const sel = activeLevel != null
                ? `[data-row="${activeRow}"][data-level="${activeLevel}"]`
                : (activeField ? `[data-row="${activeRow}"][data-tm-row-field="${activeField}"]` : '');
            let target = sel ? next.querySelector(sel) : null;
            if (!target && activeLevel != null) {
                for (let fallbackLvl = Math.min(Number(activeLevel) - 1, 2); fallbackLvl >= 0 && !target; fallbackLvl--) {
                    target = next.querySelector(`[data-row="${activeRow}"][data-level="${fallbackLvl}"]`);
                }
            }
            if (!target) {
                target = next.querySelector(`[data-row="${activeRow}"] input`);
            }
            if (target) {
                target.focus({ preventScroll: true });
                try { if (selStart != null && selEnd != null && target.dataset?.level === String(activeLevel)) target.setSelectionRange(selStart, selEnd); } catch { }
            }
        }
        return;
    }
    allocation.tFoot.replaceWith(next.tFoot);
    // Giữ nguyên ô đang nhập để cập nhật mà không làm mất con trỏ.
    for (const [i, row] of curBodyRows.entries()) {
        const incomingRow = nextBodyRows[i];
        if (!incomingRow) continue;
        for (const [j, cell] of Array.from(row.cells).entries()) {
            const incoming = incomingRow.cells[j];
            if (!incoming) continue;
            if (!cell.querySelector('input')) cell.innerHTML = incoming.innerHTML;
            else if (cell.classList.contains('tm-cell')) {
                const smallEl = cell.querySelector('small'), nextSmall = incoming.querySelector('small');
                if (smallEl && nextSmall) smallEl.textContent = nextSmall.textContent;
            }
        }
    }
}
function refreshRatioUI(m) {
    const status = document.querySelector('.tm-status'); if (status) status.outerHTML = statusChips(m);
    const menu = document.querySelector('[data-tm-menu="ratio"]'); if (!menu) return;
    const result = validateRatio(m.ratio), error = menu.querySelector('[data-ratio-error]'); error.textContent = result.message; error.hidden = result.valid;
    menu.querySelectorAll('[data-tm-field^="ratio-"]').forEach(n => n.setAttribute('aria-invalid', String(!result.valid)));
    menu.querySelector('[data-ratio-summary]').innerHTML = ratioLabel(m.ratio);
    menu.querySelector('.tm-ratio-bar').outerHTML = ratioBar(m.ratio);
    menu.querySelectorAll('[data-ratio]').forEach(n => n.setAttribute('aria-pressed', String(n.dataset.ratio.split(',').every((v, i) => Number(v) === Number(m.ratio[i])))));
}
function refreshStructureUI(m) {
    const status = document.querySelector('.tm-status'); if (status) status.outerHTML = statusChips(m);
    const menu = document.querySelector('[data-tm-menu="structure"]'); if (!menu) return;
    menu.querySelector('[data-structure-total]').textContent = fmt(partTotal(m)) + ' điểm';
    menu.querySelector('[data-structure-name]').textContent = structureName(m.structure);
    menu.querySelectorAll('[data-structure]').forEach(n => { const active = n.dataset.structure === m.structure; n.setAttribute('aria-pressed', String(active)); n.querySelector('.tm-option-check').textContent = active ? '✓' : ''; });
}
let menuDismissBound = false;
export function mountTeachingPage(context) {
    ctx = context;
    const boundId = activeId;
    if (!menuDismissBound) { document.addEventListener('click', event => { document.querySelectorAll('.tm-controls details[open],.tm-download details[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; }); }, true); document.addEventListener('keydown', event => { if (event.key === 'Escape') document.querySelectorAll('.tm-controls details[open],.tm-download details[open]').forEach(menu => { menu.open = false; menu.querySelector('summary')?.focus(); }); }); menuDismissBound = true; }
    const title = document.querySelector('.tm-document-header [data-tm-field=title]');
    if (title) { const measure = document.createElement('canvas').getContext('2d'); const resize = () => { measure.font = getComputedStyle(title).font; title.style.setProperty('--tm-title-width', Math.ceil(measure.measureText(title.value || 'Tên ma trận').width) + 20 + 'px'); }; resize(); title.addEventListener('input', resize); }
    title?.addEventListener('change', async () => { const target = selected(boundId); if (!target) return; target.title = title.value; await save(boundId); });
    const root = document.querySelector('.tm-page');
    root?.addEventListener('keydown', event => { if (!event.target.matches('[data-requirement-draft]')) return; const action = event.key === 'Escape' ? 'tm-requirement-cancel' : event.key === 'Enter' && (event.ctrlKey || event.metaKey) ? 'tm-requirement-save' : null; if (action) { event.preventDefault(); event.stopPropagation(); void handleTeachingAction(action, event.target); } });
    root?.addEventListener('input', event => {
        const n = event.target, m = selected(boundId); if (!m) return;
        if (n.dataset.tmField?.startsWith('ratio-')) { m.ratio[Number(n.dataset.tmField.slice(-1))] = n.value === '' ? '' : Number(n.value); refreshRatioUI(m); }
        if (n.dataset.part && n.dataset.kind) { const kind = n.dataset.kind; m.parts[n.dataset.part][kind === 'count' ? 'count' : 'points'] = kind === 'statement-points' ? num(n.value) * 4 : num(n.value); m.structure = 'custom'; refreshStructureUI(m); }
        const row = m.rows[Number(n.dataset.row)];
        if (row && n.dataset.level != null) {
            row.targets[Number(n.dataset.level)] = Math.max(0, Math.min(100, Math.floor(num(n.value))));
            refreshMatrixAfterInput(root, m);
        } else if (row && ['topic', 'chapter'].includes(n.dataset.tmRowField)) {
            row[n.dataset.tmRowField] = n.value;
            refreshMatrixAfterInput(root, m);
        }
    });
    root?.addEventListener('change', async event => {
        const n = event.target, m = selected(boundId); if (!m || n.matches('[data-requirement-draft]')) return; try {
            if (n.dataset.tmField) { const key = n.dataset.tmField; if (key.startsWith('ratio-')) { m.ratio[Number(key.slice(-1))] = n.value === '' ? '' : Number(n.value); refreshRatioUI(m); } else m[key] = n.type === 'number' ? num(n.value) : n.value; }
            else if (n.dataset.part && n.dataset.kind) { const kind = n.dataset.kind, value = num(n.value); m.parts[n.dataset.part][kind === 'count' ? 'count' : 'points'] = kind === 'count' ? Math.max(0, Math.min(100, Math.floor(value))) : kind === 'statement-points' ? Math.max(.05, value) * 4 : Math.max(.05, value); n.value = kind === 'count' ? m.parts[n.dataset.part].count : kind === 'statement-points' ? m.parts[n.dataset.part].points / 4 : m.parts[n.dataset.part].points; m.structure = 'custom'; refreshStructureUI(m); }
            else if (n.dataset.row != null) { const r = m.rows[Number(n.dataset.row)]; if (!r) return; if (n.dataset.level != null) r.targets[Number(n.dataset.level)] = Math.max(0, Math.min(100, Math.floor(num(n.value)))); else if (n.dataset.requirement != null) { r.requirements ||= ['', '', '']; r.requirements[Number(n.dataset.requirement)] = n.value; } else if (n.dataset.tmRowField) r[n.dataset.tmRowField] = n.type === 'number' ? Math.max(.05, num(n.value)) : n.value; }
            if (await save(boundId)) { if (n.tagName === 'TEXTAREA' || n.closest('.tm-pop') || n.dataset.tmField === 'title') return; ctx.render(); }
        } catch (e) { ctx.toast(e.message); }
    });
}
export async function handleTeachingAction(action, n) {
    if (!action.startsWith('tm-') && !['teaching-matrix-new', 'teaching-matrix-open'].includes(action)) return false;
    try {
        const list = catalog(ctx.state); let m = selected(activeId);
        switch (action) {
            case 'tm-requirement-edit': { const cell = n.closest('[data-requirement-cell]'), level = Number(cell.dataset.level), text = requirementText(m, cell.dataset.group, level); cell.innerHTML = `<textarea data-requirement-draft aria-label="Sửa yêu cầu cần đạt" maxlength="20000" rows="5">${esc(text)}</textarea><div class="tm-requirement-actions">${btn('requirement-save', 'Lưu', 'class="tm-requirement-save"')}${btn('requirement-cancel', 'Hủy')}</div>`; cell.querySelector('textarea').focus({ preventScroll: true }); break; }
            case 'tm-requirement-save': { const cell = n.closest('[data-requirement-cell]'), input = cell.querySelector('[data-requirement-draft]'), level = Number(cell.dataset.level), value = input.value; const saveButton = cell.querySelector('[data-action=tm-requirement-save]'); if (saveButton.disabled) break; saveButton.disabled = true; for (const r of m.rows.filter(r => requirementKey(r) === cell.dataset.group)) { r.requirements ||= ['', '', '']; r.requirements[level] = value; } if (await save()) { cell.innerHTML = requirementView(value, level); cell.querySelector('button').focus({ preventScroll: true }); } else saveButton.disabled = false; break; }
            case 'tm-requirement-cancel': { const cell = n.closest('[data-requirement-cell]'), level = Number(cell.dataset.level); cell.innerHTML = requirementView(requirementText(m, cell.dataset.group, level), level); cell.querySelector('button').focus({ preventScroll: true }); break; }
            case 'teaching-matrix-new': case 'tm-new': m = { id: randomUUID(), title: 'Ma trận mới', subject: 'Toán', grade: '11', term: terms[0], minutes: 90, ratio: [40, 30, 30], structure: 'graduation', rows: [{ chapter: 'Chương I', topic: 'Nội dung mới', type: 'mcq', points: .25, targets: [1, 0, 0, 0], requirements: ['', '', ''] }] }; ensureParts(m); m.parts = { mcq: { count: 12, points: .25 }, truefalse: { count: 4, points: 1 }, short: { count: 6, points: .5 }, essay: { count: 0, points: 1 } }; distribute(m); list.push(m); activeId = m.id; tab = 'matrix'; ctx.render(); void save(); break;
            case 'teaching-matrix-open': case 'tm-import': { const source = ctx.state.exams.find(e => e.id === n.dataset.id); if (!source) throw Error('Không tìm thấy đề nguồn.'); m = fromExam(source); list.push(m); activeId = m.id; tab = 'matrix'; ctx.render(); void save(); break; }
            case 'tm-delete': { const target = selected(n.dataset.id); if (!target) break; if (!window.confirm('Xóa ma trận “' + target.title + '”? Các đề đã soạn vẫn được giữ lại.')) break; const index = list.indexOf(target); list.splice(index, 1); if (activeId === target.id) activeId = null; if (!await save()) { list.splice(index, 0, target); break; } ctx.render(); break; }
            case 'tm-open': activeId = n.dataset.id; tab = 'matrix'; ctx.render(); break;
            case 'tm-back': activeId = null; ctx.render(); break;
            case 'tm-tab': tab = n.dataset.tab; ctx.render(); break;
            case 'tm-add': m.rows.push({ chapter: 'Chủ đề mới', topic: 'Nội dung mới', type: 'mcq', points: .25, targets: [0, 0, 0, 0], requirements: ['', '', ''] }); ctx.render(); void save(); break;
            case 'tm-remove': m.rows.splice(Number(n.dataset.row), 1); ctx.render(); void save(); break;
            case 'tm-ratio': m.ratio = n.dataset.ratio.split(',').map(Number); document.querySelectorAll('[data-tm-field^=ratio-]').forEach(input => input.value = m.ratio[Number(input.dataset.tmField.slice(-1))]); refreshRatioUI(m); void save(); break;
            case 'tm-structure': m.structure = n.dataset.structure; m.parts = presetParts(m.structure); document.querySelector('[data-tm-menu=structure] .tm-pop').innerHTML = structureMenu(m); refreshStructureUI(m); void save(); break;
            case 'tm-part-step': { const part = m.parts[n.dataset.part]; part.count = Math.max(0, Math.min(100, part.count + Number(n.dataset.delta))); document.querySelector(`[data-part="${n.dataset.part}"][data-kind=count]`).value = part.count; m.structure = 'custom'; refreshStructureUI(m); void save(); break; }
            case 'tm-distribute': if (!validateRatio(m.ratio).valid) throw Error(validateRatio(m.ratio).message); { const allocation = distribute(m); ctx.render(); if (allocation.notice) ctx.toast(allocation.notice); void save(); } break;
            case 'tm-exam': ctx.openExam(n.dataset.id); break;
            case 'tm-export': await downloadMatrix(m, n.dataset.format || 'docx', n.dataset.section || 'all'); break;
            case 'tm-generate': { if (n.disabled) return true; n.disabled = true; try { if (!m.rows.length || !generationRows(m).length) throw Error('Ma trận chưa có câu nào.'); if (m.rows.some(r => !r.topic.trim())) throw Error('Nhập đủ nội dung cho các dòng ma trận.'); const summary = matrixSummary(m); if (Math.abs(summary.total - 10) > .001) throw Error('Cần phân bổ đủ 10 điểm trước khi soạn đề.'); if (summary.hasBranches && (summary.trackMismatch || Object.values(summary.tracks).some(v => Math.abs(v - 10) > .001))) throw Error('Mỗi nhánh tự chọn cần có tổng hiệu lực đúng 10 điểm.'); if (!validateRatio(m.ratio).valid) throw Error(validateRatio(m.ratio).message); validateMatrixRows(generationRows(m)); if (!await save()) return true; await ctx.generate({ ...clone(m), generationMatrix: generationRows(m) }); } finally { if (n.isConnected) n.disabled = false; } break; }
        }return true;
    } catch (e) { ctx.toast(e.message || 'Chưa thực hiện được thao tác.'); return true; }
}
