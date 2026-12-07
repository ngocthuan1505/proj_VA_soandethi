// Giữ select/form gốc và sự kiện change, chỉ thay bề mặt menu hệ điều hành.
let popup = null, anchor = null, openedByHover = false;
function close(focus = false) { popup?.remove(); popup = null; openedByHover = false; if (focus && anchor?.isConnected) anchor.focus(); anchor = null; }
function open(select, { hover = false } = {}) {
    close(); anchor = select; openedByHover = hover; if (!hover) select.focus();
    const panel = document.createElement('div'); popup = panel; panel.className = 'app-select-menu'; panel.setAttribute('role', 'listbox'); panel.setAttribute('aria-label', select.getAttribute('aria-label') || 'Chọn giá trị');
    for (const option of select.options) {
        if (option.hidden) continue;
        const button = document.createElement('button'); button.type = 'button'; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(option.selected)); button.disabled = option.disabled || option.parentElement?.disabled; button.textContent = option.textContent; button.dataset.value = option.value;
        button.onclick = () => { const changed = select.value !== option.value; select.value = option.value; close(true); if (changed) { select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); } }; panel.append(button);
    }
    (select.closest('dialog[open]') || document.body).append(panel);
    const rect = select.getBoundingClientRect(); panel.style.minWidth = Math.min(Math.max(rect.width, 150), innerWidth - 16) + 'px'; panel.style.maxWidth = Math.min(420, innerWidth - 16) + 'px'; panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(8, Math.min(rect.bottom + 7, innerHeight - panel.offsetHeight - 8)) + 'px';
    const selected = panel.querySelector('[aria-selected="true"]'); selected?.scrollIntoView({ block: 'nearest' }); if (!hover) (selected && !selected.disabled ? selected : panel.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
    panel.onkeydown = event => { const options = [...panel.querySelectorAll('button:not(:disabled)')], index = options.indexOf(document.activeElement); if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) { event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length; options[next]?.focus(); } else if (event.key === 'Tab') close(); else if (event.key.length === 1) { options.find(b => b.textContent.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()))?.focus(); } };
}
document.addEventListener('pointerdown', event => { const select = event.target.closest('select'); if (select && !select.disabled && !select.multiple && select.size <= 1) { event.preventDefault(); if (anchor === select && !openedByHover) close(true); else open(select); } else if (popup && !popup.contains(event.target)) close(); }, true);
document.addEventListener('keydown', event => { if (event.target.matches('select') && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key) && !event.target.multiple && !event.target.disabled) { event.preventDefault(); open(event.target); } }, true);
window.addEventListener('resize', () => close());
document.addEventListener('scroll', event => { if (popup && !popup.contains(event.target)) close(); }, true);

// Mở khi chuột dừng trên nút, giữ nguyên focus/vùng chọn của editor.
let hoverTimer, leaveTimer, hoverTarget = null, hoverPanel = null, lastPointerMove = 0;
document.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') lastPointerMove = Date.now(); }, { passive: true });
const menuTriggers = 'select,button[aria-haspopup="menu"],[data-action="menu"],[data-action="studio-media"],[data-action="studio-table"],[data-action="studio-question"],[data-priority-more],summary';
function hoverTrigger(target) {
    const node = target.closest?.(menuTriggers);
    if (!node || node.disabled || node.hidden) return null;
    if (node.matches('select')) return !node.multiple && node.size <= 1 ? node : null;
    if (node.matches('summary')) return /menu|dropdown|popover|sort/.test(node.parentElement.className) ? node : null;
    return node;
}
function closeHover() {
    clearTimeout(hoverTimer); clearTimeout(leaveTimer);
    if (hoverPanel?.isConnected) {
        if (hoverPanel === popup && openedByHover) close();
        else if (hoverTarget?.matches('summary')) hoverPanel.open = false;
        else if (hoverTarget?.hasAttribute('data-priority-more')) { if (hoverTarget.getAttribute('aria-expanded') === 'true') hoverTarget.click(); }
        else { hoverPanel.remove(); hoverTarget?.setAttribute('aria-expanded', 'false'); }
    }
    hoverTarget = null; hoverPanel = null;
}
document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    const node = hoverTrigger(event.target);
    if (hoverPanel?.contains(event.target)) { clearTimeout(leaveTimer); if (!node || node === hoverTarget) return; }
    if (!node) return;
    if (Date.now() - lastPointerMove > 300) return;
    if (node === hoverTarget) { clearTimeout(leaveTimer); return; }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
        if (!node.isConnected || !node.matches(':hover')) return;
        if (hoverPanel?.contains(node)) { clearTimeout(leaveTimer); hoverTarget = null; hoverPanel = null; } else closeHover();
        hoverTarget = node;
        if (node.matches('select')) { open(node, { hover: true }); hoverPanel = popup; }
        else if (node.matches('summary')) { hoverPanel = node.parentElement; hoverPanel.open = true; }
        else if (node.getAttribute('aria-expanded') !== 'true') {
            node.click();
            setTimeout(() => { if (hoverTarget === node) hoverPanel = document.querySelector('.priority-more-popover,.floating-panel'); }, 0);
        }
    }, 140);
});
document.addEventListener('pointerout', event => {
    if (event.pointerType !== 'mouse') return;
    const source = hoverTrigger(event.target);
    if (source && event.relatedTarget && source.contains(event.relatedTarget)) return;
    clearTimeout(hoverTimer);
    if (!hoverTarget) return;
    const next = event.relatedTarget;
    if (next && (hoverTarget.contains(next) || hoverPanel?.contains(next))) return;
    clearTimeout(leaveTimer); leaveTimer = setTimeout(closeHover, 300);
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeHover(); });

// Một lần bấm thật sau khi hover mở menu giữ menu mở thay vì đóng ngay.
document.addEventListener('click', event => {
    if (!event.isTrusted || event.detail === 0) return;
    clearTimeout(hoverTimer);
    if (!hoverPanel?.isConnected || !hoverTarget) return;
    if (event.target === hoverTarget || hoverTarget.contains(event.target)) {
        if (!hoverTarget.matches('select')) {
            event.preventDefault(); event.stopImmediatePropagation();
            // Ghim menu ở lần bấm đầu; lần bấm kế tiếp dùng thao tác đóng bình thường.
            clearTimeout(leaveTimer); hoverTarget = null; hoverPanel = null;
        }
    }
}, true);
document.addEventListener('pointerdown', event => {
    document.querySelectorAll('.notebook-source-menu[open],.notebook-sort[open]').forEach(menu => {
        if (!menu.contains(event.target)) menu.open = false;
    });
}, true);
