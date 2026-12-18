import { format, currentParagraphLayout } from '../assets/ui/editor.js';
let bound = false, disposeDocumentControls = () => { };
const paths = { audio: 'M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14', left: 'M4 5h16M4 10h10M4 15h16M4 20h10', center: 'M4 5h16M7 10h10M4 15h16M7 20h10', right: 'M4 5h16M10 10h10M4 15h16M10 20h10', italic: 'M10 4h10M4 20h10M15 4L9 20', underline: 'M6 3v8a6 6 0 0 0 12 0V3M4 21h16', link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2', bullet: 'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1', number: 'M10 5h11M10 12h11M10 19h11M3 3h1v5M2 12q4-3 4 0l-4 4h4M2 19h4l-2 2', indent: 'M10 5h11M10 19h11M13 10h8M13 14h8M3 8l4 4-4 4', outdent: 'M10 5h11M10 19h11M13 10h8M13 14h8M7 8l-4 4 4 4', highlight: 'M5 14l9-10 6 6-9 10H5z', color: 'M5 18L12 3l7 15M8 12h8' };
const svg = name => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export function mountEditorTools(context) {
    const header = document.querySelector('header.top:not(.home-top)'), menu = document.querySelector('.menubar-row .menubar');
    if (header && menu) { header.classList.add('document-header'); menu.classList.add('header-document-menu'); header.append(menu); }
    const title = document.querySelector('.header-title');
    if (title) {
        const ctx = document.createElement('canvas').getContext('2d');
        const updateTitle = () => {
            title.title = title.value;
            ctx.font = getComputedStyle(title).font;
            const width = Math.ceil(ctx.measureText(title.value || 'Tên tài liệu').width + 20);
            title.style.setProperty('--title-text-width', width + 'px');
        };
        updateTitle();
        title.oninput = updateTitle;
    }
    const status = document.getElementById('workflow-status-select'); if (status) status.title = 'Dự thảo: đang biên soạn · Đã rà soát: đã kiểm tra · Bản duyệt: đã duyệt nội dung · Bản đã in: đánh dấu đã in. Sửa nội dung sẽ đưa bản đã duyệt về dự thảo.';
    document.querySelectorAll('[data-action="exam-rooms"] svg').forEach(node => { node.innerHTML = '<path d="M4 21h16M6 21V3h12v18M14 12h.01"/>'; });
    const toolbar = document.querySelector('.editor-toolbar'); if (!toolbar) return;
    toolbar.querySelectorAll('[data-action="insert-table"] svg').forEach(node => { node.innerHTML = '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 8h18M9 8v13M15 8v13"/>'; });
    for (const [selector, name] of [['[data-action="exam-audio"]', 'audio'], ['[data-action="align-left"]', 'left'], ['[data-action="align-center"]', 'center'], ['[data-action="align-right"]', 'right'], ['[data-command="italic"]', 'italic'], ['[data-command="underline"]', 'underline'], ['[data-action="bullet-list"]', 'bullet'], ['[data-action="number-list"]', 'number']]) { const n = toolbar.querySelector(selector); if (n) n.innerHTML = svg(name); }
    document.querySelectorAll('svg.ico path').forEach(n => { if (n.getAttribute('d') === 'M9 15l6-6 M8 17H6a4 4 0 0 1 0-8h4 M14 7h4a4 4 0 0 1 0 8h-4') n.setAttribute('d', paths.link); });
    if (!toolbar.querySelector('[data-action="studio-link"]')) { const link = document.createElement('button'); link.type = 'button'; link.className = 'tool'; link.dataset.action = 'studio-link'; link.title = link.ariaLabel = 'Chèn liên kết'; link.innerHTML = svg('link'); toolbar.querySelector('[data-action="insert-table"]')?.before(link); }
    if (!toolbar.querySelector('[data-editor-indent]')) for (const name of ['outdent', 'indent']) { const b = document.createElement('button'); b.type = 'button'; b.className = 'tool'; b.dataset.editorIndent = name; b.title = b.ariaLabel = name === 'indent' ? 'Tăng thụt lề' : 'Giảm thụt lề'; b.innerHTML = svg(name); toolbar.querySelector('[data-action="bullet-list"]')?.before(b); }
    for (const [id, name] of [['text-color', 'color'], ['highlight-color', 'highlight']]) { const input = document.getElementById(id), label = input?.parentElement; if (label && !label.querySelector('svg')) { for (const node of [...label.childNodes]) if (node.nodeType === 3) node.remove(); label.prepend(Object.assign(document.createElement('span'), { innerHTML: svg(name) })); } }
    mountDocumentControls(context);
    const table = toolbar.querySelector('[data-action="insert-table"]'); if (table) table.dataset.action = 'studio-table';
    const spacing = document.getElementById('doc-line-spacing'); if (spacing) { const button = document.createElement('button'); button.type = 'button'; button.className = 'tool'; button.dataset.editorSpacing = ''; button.ariaLabel = button.title = 'Giãn dòng và đoạn'; button.innerHTML = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 5h12M9 12h12M9 19h12M3 3v18M1 6l2-3 2 3M1 18l2 3 2-3"/></svg>'; spacing.replaceWith(button); }
    if (bound) return; bound = true;
    document.addEventListener('mousedown', e => { if (e.target.closest('[data-editor-indent]')) e.preventDefault(); });
    document.addEventListener('click', e => { const n = e.target.closest('[data-editor-indent]'); if (n) format(n.dataset.editorIndent); const spacing = e.target.closest('[data-editor-spacing]'); if (spacing) showSpacing(spacing, context); });
    document.addEventListener('input', e => { const n = e.target; if (n.id === 'text-color' || n.id === 'highlight-color') n.parentElement.style.setProperty('--selected-color', n.value); if (n.matches('.paper textarea')) { n.style.height = 'auto'; n.style.height = n.scrollHeight + 'px'; document.dispatchEvent(new Event('editor-content-changed')); } });
}

const $ = selector => document.querySelector(selector);
function mountDocumentControls(context) {
    disposeDocumentControls();
    const bar = $('.document-bar'), workspace = $('.workspace'); if (!bar || !workspace) return;
    document.querySelectorAll('.editor-toolbar [data-action="toggle-left"]').forEach(n => n.remove());
    if (!bar.querySelector('.document-outline-toggle')) { const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'document-outline-toggle'; toggle.dataset.action = 'toggle-left'; toggle.ariaLabel = toggle.title = 'Mở hoặc thu gọn Tài liệu'; toggle.innerHTML = svg('bullet') + `<span>${context.exam().questions.length}</span>`; bar.prepend(toggle); }
    const collapse = $('[data-action="collapse-outline"]'); if (collapse) collapse.innerHTML = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5m7-7-7 7 7 7"/></svg>';
    const ruler = $('.ruler'); if (!ruler) return;
    ruler.replaceChildren(); ruler.classList.add('docs-ruler');
    const paint = () => {
        const page = $('.document-page'), barRect = bar.getBoundingClientRect(); if (!page || !ruler.isConnected) return;
        const rect = page.getBoundingClientRect(); if (page.offsetWidth <= 0 || rect.width <= 0) return;
        needsHorizontalSync = Boolean(scroll && scroll.scrollWidth > scroll.clientWidth + 1);
        const scale = rect.width / page.offsetWidth, style = getComputedStyle(page), left = parseFloat(style.paddingLeft), right = parseFloat(style.paddingRight), content = page.offsetWidth - left - right;
        ruler.style.width = rect.width + 'px'; ruler.style.left = (rect.left - barRect.left - bar.clientLeft) + 'px'; ruler.style.marginLeft = '0px'; const isSidebarOpen = !workspace.classList.contains('outline-collapsed') && innerWidth > 1270; const toggle = bar.querySelector('.document-outline-toggle'); if (toggle) { toggle.hidden = isSidebarOpen; if (!isSidebarOpen) { const gutter = rect.left - barRect.left; toggle.style.left = (barRect.left + (gutter >= 72 ? 12 : 6)) + 'px'; toggle.style.top = (gutter >= 72 ? barRect.top : gutter >= 42 ? barRect.top + 1 : barRect.bottom + 6) + 'px'; } }
        ruler.querySelector('.ruler-ticks')?.remove(); const ticks = document.createElement('div'); ticks.className = 'ruler-ticks';
        const unit = page.offsetWidth / (context.exam().layout?.orientation === 'landscape' ? ({ A4: 297, A5: 210, Letter: 279.4, Legal: 355.6 }[context.exam().layout?.paperSize] || 297) : ({ A4: 210, A5: 148, Letter: 215.9, Legal: 215.9 }[context.exam().layout?.paperSize] || 210));
        const tickAt = (x, major, label) => { const tick = document.createElement('span'); tick.className = 'ruler-tick' + (major ? ' major' : ''); tick.style.left = x * scale + 'px'; if (label) { const number = document.createElement('span'); number.className = 'ruler-number'; number.textContent = String(label); tick.append(number); } ticks.append(tick); };
        // Hai vùng lề đếm ngược về mép chữ; vùng soạn đếm xuôi theo centimet.
        for (let mm = -Math.floor(left / unit / 2.5) * 2.5; mm <= content / unit; mm += 2.5)tickAt(left + mm * unit, mm % 10 === 0, mm % 10 === 0 && mm !== 0 ? Math.abs(mm / 10) : null);
        for (let mm = 2.5; mm <= right / unit; mm += 2.5)tickAt(page.offsetWidth - right + mm * unit, mm % 10 === 0, mm % 10 === 0 ? mm / 10 : null);
        ruler.prepend(ticks);
        const attrs = currentParagraphLayout(); for (const key of ['indentLeft', 'indentRight', 'firstLine']) {
            let handle = ruler.querySelector(`[data-ruler-handle="${key}"]`); if (!handle) { handle = document.createElement('button'); handle.type = 'button'; handle.dataset.rulerHandle = key; handle.className = 'ruler-marker ' + key; handle.setAttribute('role', 'slider'); handle.tabIndex = 0; ruler.append(handle); }
            if (handle.dataset.dragging === '1') continue;
            const value = Number(attrs[key]) || 0; handle.value = String(value); handle.setAttribute('aria-label', ({ indentLeft: 'Lề trái đoạn', indentRight: 'Lề phải đoạn', firstLine: 'Dòng đầu' })[key]); handle.setAttribute('aria-valuenow', String(value)); handle.setAttribute('aria-valuemin', key === 'firstLine' ? '-120' : '0'); handle.setAttribute('aria-valuemax', '240'); handle.title = handle.getAttribute('aria-label') + ' · ' + (value / unit / 10).toFixed(2) + ' cm'; handle.style.left = ((key === 'indentRight' ? page.offsetWidth - right - value : left + (key === 'firstLine' ? (Number(attrs.indentLeft) || 0) : 0) + value) * scale) + 'px';
            handle.onpointerdown = event => { event.preventDefault(); const start = event.clientX, initial = value; let current = initial; handle.dataset.dragging = '1'; try { handle.setPointerCapture(event.pointerId); } catch { } const move = e => { let next = initial + (e.clientX - start) / scale * (key === 'indentRight' ? -1 : 1); next = Math.round(Math.max(key === 'firstLine' ? -120 : 0, Math.min(240, content - 30, next)) / 2) * 2; current = next; handle.value = String(next); handle.style.transform = `translateX(${(next - initial) * scale * (key === 'indentRight' ? -1 : 1)}px)`; handle.setAttribute('aria-valuenow', String(next)); }; const cleanup = () => { delete handle.dataset.dragging; handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', cancel); handle.style.transform = ''; }; const end = () => { cleanup(); format('paragraphLayout', { [key]: current }); paint(); }; const cancel = () => { cleanup(); paint(); }; handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', end, { once: true }); handle.addEventListener('pointercancel', cancel, { once: true }); };
            handle.onkeydown = event => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? 240 : Math.max(key === 'firstLine' ? -120 : 0, Math.min(240, value + (event.key === 'ArrowRight' ? 4 : -4) * (key === 'indentRight' ? -1 : 1))); format('paragraphLayout', { [key]: next }); paint(); handle.focus({ preventScroll: true }); };
        }
        const open = !workspace.classList.contains('outline-collapsed') && (innerWidth > 1270 || $('.sidebar')?.classList.contains('open')); bar.querySelector('.document-outline-toggle')?.setAttribute('aria-expanded', String(open));
    };
    let frame = 0;
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); };
    const observer = new ResizeObserver(schedule); observer.observe(bar); if ($('.paper')) observer.observe($('.paper'));
    const mutations = new MutationObserver(schedule); if ($('.paper')) mutations.observe($('.paper'), { attributes: true, attributeFilter: ['style', 'class'] }); mutations.observe(workspace, { attributes: true, attributeFilter: ['class'] });
    const scroll = $('.paper-scroll'); let oldLeft = scroll?.scrollLeft, scrollFrame = 0, needsHorizontalSync = true;
    const onScroll = () => {
        if (!needsHorizontalSync || scrollFrame) return;
        scrollFrame = requestAnimationFrame(() => {
            scrollFrame = 0;
            const left = scroll.scrollLeft;
            if (left !== oldLeft) { oldLeft = left; schedule(); }
        });
    };
    scroll?.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('editor-format-state', schedule); window.addEventListener('resize', schedule, { passive: true });
    disposeDocumentControls = () => { cancelAnimationFrame(frame); cancelAnimationFrame(scrollFrame); observer.disconnect(); mutations.disconnect(); document.removeEventListener('editor-format-state', schedule); window.removeEventListener('resize', schedule); scroll?.removeEventListener('scroll', onScroll); };
    schedule();
}
function showSpacing(anchor, context) {
    document.querySelector('.editor-spacing-menu')?.remove(); const panel = document.createElement('div'); panel.className = 'floating-panel document-menu editor-spacing-menu'; panel.setAttribute('role', 'menu'); const attrs = currentParagraphLayout(), line = Number(attrs.lineHeight) || Number(context.exam().layout?.lineHeight) || 1.5;
    const add = (label, action, checked = false) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'menu-item'; b.setAttribute('role', 'menuitemcheckbox'); b.setAttribute('aria-checked', String(checked)); b.innerHTML = '<span class="spacing-check">' + (checked ? '✓' : '') + '</span>' + label; b.onmousedown = e => e.preventDefault(); b.onclick = () => { panel.remove(); action(); }; panel.append(b); };
    for (const [value, label] of [[1, 'Đơn'], [1.15, '1,15'], [1.5, '1,5'], [2, 'Kép']]) add(label, () => format('paragraphLayout', { lineHeight: value }), Math.abs(line - value) < .01);
    const hr = () => panel.append(document.createElement('hr')); hr();
    add((attrs.spaceBefore ? 'Xóa' : 'Thêm') + ' khoảng trống trước đoạn', () => format('paragraphLayout', { spaceBefore: attrs.spaceBefore ? 0 : 12 })); add((attrs.spaceAfter ? 'Xóa' : 'Thêm') + ' khoảng trống sau đoạn', () => format('paragraphLayout', { spaceAfter: attrs.spaceAfter ? 0 : 12 })); hr();
    add('Giãn cách tùy chỉnh', () => { context.modal('Giãn cách tùy chỉnh', `<form id="editor-spacing-form"><label>Giãn dòng<input name="lineHeight" type="number" min="1" max="3" step="0.05" value="${line}" required></label><label>Trước đoạn (pt)<input name="spaceBefore" type="number" min="0" max="72" value="${(Number(attrs.spaceBefore) || 0) * .75}" required></label><label>Sau đoạn (pt)<input name="spaceAfter" type="number" min="0" max="72" value="${(Number(attrs.spaceAfter) || 0) * .75}" required></label><div class="modal-foot"><button type="button" data-action="close">Hủy</button><button type="submit" class="primary">Áp dụng</button></div></form>`); $('#editor-spacing-form').onsubmit = e => { e.preventDefault(); e.stopImmediatePropagation(); const data = new FormData(e.target); format('paragraphLayout', { lineHeight: Number(data.get('lineHeight')), spaceBefore: Number(data.get('spaceBefore')) / 0.75, spaceAfter: Number(data.get('spaceAfter')) / 0.75 }); $('#dialog').close(); }; }); hr();
    for (const [key, label] of [['keepNext', 'Giữ với đoạn tiếp theo'], ['keepLines', 'Giữ các dòng với nhau'], ['widowControl', 'Tránh để dòng đơn'], ['breakBefore', 'Thêm ngắt trang trước']]) add(label, () => format('paragraphLayout', { [key]: !attrs[key] }), key === 'widowControl' ? attrs[key] !== false : !!attrs[key]);
    const visibleAnchor = anchor?.getClientRects?.().length ? anchor : anchor?.closest?.('.editor-toolbar')?.querySelector?.('[data-priority-more="toolbar"]') || anchor;
    document.body.append(panel); const rect = visibleAnchor.getBoundingClientRect(); panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8)) + 'px'; panel.style.top = Math.max(8, Math.min(rect.bottom + 5, innerHeight - panel.offsetHeight - 8)) + 'px'; panel.querySelector('button')?.focus(); let closed = false; const dismiss = e => { if (closed) return; if (e.type === 'keydown' && e.key !== 'Escape') return; if (e.type === 'pointerdown' && (panel.contains(e.target) || visibleAnchor.contains(e.target))) return; closed = true; panel.remove(); document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', dismiss); if (e.type === 'keydown' && e.key === 'Escape' && visibleAnchor?.isConnected && typeof visibleAnchor.focus === 'function') { visibleAnchor.focus({ preventScroll: true }); } }; document.addEventListener('keydown', dismiss); setTimeout(() => { if (!closed) document.addEventListener('pointerdown', dismiss); }, 0);
}
