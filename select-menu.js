// Giữ select/form gốc và sự kiện change, chỉ thay bề mặt menu hệ điều hành.
let popup = null, anchor = null, openedByHover = false;
const closingTimers = new WeakMap();
const prefersReducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

function cancelClosing(el) {
  if (!el) return;
  const tid = closingTimers.get(el);
  if (tid) { clearTimeout(tid); closingTimers.delete(el); }
  el.classList?.remove('is-closing');
}

function dismissAnimated(el, onDone) {
  if (!el?.isConnected) return;
  cancelClosing(el);
  if (prefersReducedMotion()) { onDone(); return; }
  el.classList.add('is-closing');
  const tid = setTimeout(() => {
    closingTimers.delete(el);
    el.classList.remove('is-closing');
    onDone();
  }, 145);
  closingTimers.set(el, tid);
}

function close(focus = false, { animate = false } = {}) {
  const prevPopup = popup, prevAnchor = anchor;
  popup = null; openedByHover = false; anchor = null;
  if (prevAnchor?.isConnected) {
    prevAnchor.classList.remove('is-menu-open');
    prevAnchor.setAttribute('aria-expanded', 'false');
    if (focus) prevAnchor.focus();
  }
  if (prevPopup?.isConnected) {
    if (animate) dismissAnimated(prevPopup, () => prevPopup.remove());
    else prevPopup.remove();
  }
}

function open(select, { hover = false } = {}) {
  close(); anchor = select; openedByHover = hover;
  select.classList.add('is-menu-open');
  select.setAttribute('aria-expanded', 'true');
  if (!hover) select.focus();
  const panel = document.createElement('div'); popup = panel;
  panel.className = 'app-select-menu';
  panel.setAttribute('role', 'listbox');
  panel.setAttribute('aria-label', select.getAttribute('aria-label') || 'Chọn giá trị');
  for (const option of select.options) {
    if (option.hidden) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(option.selected));
    button.disabled = option.disabled || option.parentElement?.disabled;
    button.textContent = option.textContent;
    button.dataset.value = option.value;
    button.onclick = () => {
      const changed = select.value !== option.value;
      select.value = option.value;
      close(true);
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    panel.append(button);
  }
  (select.closest('dialog[open]') || document.body).append(panel);
  const rect = select.getBoundingClientRect();
  panel.style.minWidth = Math.min(Math.max(rect.width, 150), innerWidth - 16) + 'px';
  panel.style.maxWidth = Math.min(420, innerWidth - 16) + 'px';
  panel.style.left = Math.round(Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8))) + 'px';
  const spaceBelow = innerHeight - rect.bottom - 8;
  const spaceAbove = rect.top - 8;
  let top, placement = 'bottom';
  if (panel.offsetHeight > spaceBelow && spaceAbove >= Math.min(panel.offsetHeight, spaceBelow)) {
    top = Math.max(8, rect.top - panel.offsetHeight - 6);
    placement = 'top';
  } else {
    top = Math.max(8, Math.min(rect.bottom + 6, innerHeight - panel.offsetHeight - 8));
  }
  panel.style.top = Math.round(top) + 'px';
  panel.dataset.placement = placement;
  const selected = panel.querySelector('[aria-selected="true"]');
  selected?.scrollIntoView({ block: 'nearest' });
  if (!hover) (selected && !selected.disabled ? selected : panel.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  panel.onkeydown = event => {
    const options = [...panel.querySelectorAll('button:not(:disabled)')], index = options.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      options[next]?.focus();
    } else if (event.key === 'Tab') close();
    else if (event.key.length === 1) {
      options.find(b => b.textContent.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()))?.focus();
    }
  };
}

document.addEventListener('pointerdown', event => {
  const select = event.target.closest('select');
  if (select && !select.disabled && !select.multiple && select.size <= 1) {
    event.preventDefault();
    if (anchor === select && !openedByHover) close(true, { animate: true });
    else open(select);
  } else if (popup && !popup.contains(event.target)) {
    close(false, { animate: true });
  }
}, true);
document.addEventListener('keydown', event => {
  if (event.target.matches('select') && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key) && !event.target.multiple && !event.target.disabled) {
    event.preventDefault();
    open(event.target);
  }
}, true);
window.addEventListener('resize', () => close());
document.addEventListener('scroll', event => { if (popup && !popup.contains(event.target)) close(); }, true);

// Mở khi chuột dừng trên các mục có mũi tên/menu, giữ nguyên focus của editor và có hiệu ứng mượt.
let hoverTimer, leaveTimer, hoverTarget = null, hoverPanel = null;
// Chỉ mở theo hover khi chuột thật sự di chuyển: hộp thoại/thanh lệnh hiện ra dưới con trỏ đứng yên
// cũng phát pointerover, không được tự bung danh sách đè lên nút khác.
let lastMoveTarget = null;
document.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') lastMoveTarget = event.target; }, { passive: true, capture: true });
const menuTriggers = 'select,button[aria-haspopup="menu"],[data-action="menu"],[data-action="studio-media"],[data-action="studio-table"],[data-action="studio-question"],[data-action="effort-menu"],summary';

function hoverTrigger(target) {
  const node = target?.closest?.(menuTriggers);
  if (!node || node.disabled || node.hidden || node.hasAttribute('data-priority-more')) return null;
  if (node.matches('select')) return !node.multiple && node.size <= 1 ? node : null;
  if (node.matches('summary')) {
    const parent = node.parentElement;
    if (!parent) return null;
    return /menu|dropdown|popover|sort|teaching-nav|q-more-actions/.test(parent.className) ? node : null;
  }
  return node;
}

function closeHover({ animate = true } = {}) {
  clearTimeout(hoverTimer); clearTimeout(leaveTimer);
  const panel = hoverPanel, target = hoverTarget;
  hoverTarget = null; hoverPanel = null;
  if (!panel?.isConnected) return;
  if (panel === popup && openedByHover) {
    close(false, { animate });
  } else if (target?.matches('summary')) {
    if (animate) dismissAnimated(panel, () => { panel.open = false; });
    else { cancelClosing(panel); panel.open = false; }
  } else if (target?.hasAttribute('data-priority-more')) {
    if (target.getAttribute('aria-expanded') === 'true') {
      if (animate) dismissAnimated(panel, () => { if (target.getAttribute('aria-expanded') === 'true') target.click(); });
      else target.click();
    }
  } else {
    target?.setAttribute('aria-expanded', 'false');
    if (animate) dismissAnimated(panel, () => panel.remove());
    else panel.remove();
  }
}

document.addEventListener('pointerover', event => {
  if (event.pointerType !== 'mouse') return;
  const node = hoverTrigger(event.target);
  if (hoverPanel?.contains(event.target)) {
    cancelClosing(hoverPanel);
    clearTimeout(leaveTimer);
    if (!node || node === hoverTarget) return;
  }
  if (!node) return;
  if (node === hoverTarget) {
    cancelClosing(hoverPanel);
    clearTimeout(leaveTimer);
    return;
  }
  if (node.matches('summary') && node.parentElement?.classList?.contains('is-closing')) {
    cancelClosing(node.parentElement);
    clearTimeout(leaveTimer);
    hoverTarget = node;
    hoverPanel = node.parentElement;
    return;
  }
  clearTimeout(hoverTimer);
  const delay = hoverPanel?.isConnected ? 45 : 90;
  hoverTimer = setTimeout(() => {
    if (!node.isConnected || !node.matches(':hover') || !(lastMoveTarget && node.contains(lastMoveTarget))) return;
    if (hoverPanel?.contains(node)) {
      clearTimeout(leaveTimer);
      hoverTarget = null; hoverPanel = null;
    } else {
      closeHover({ animate: false });
    }
    hoverTarget = node;
    if (node.matches('select')) {
      open(node, { hover: true });
      hoverPanel = popup;
    } else if (node.matches('summary')) {
      cancelClosing(node.parentElement);
      hoverPanel = node.parentElement;
      hoverPanel.open = true;
    } else if (node.getAttribute('aria-expanded') !== 'true') {
      node.click();
      setTimeout(() => {
        if (hoverTarget === node) {
          hoverPanel = document.querySelector('.priority-more-popover,.floating-panel');
        }
      }, 0);
    }
  }, delay);
});

document.addEventListener('pointerout', event => {
  if (event.pointerType !== 'mouse') return;
  const source = hoverTrigger(event.target);
  if (source && event.relatedTarget && source.contains(event.relatedTarget)) return;
  clearTimeout(hoverTimer);
  if (!hoverTarget) return;
  const next = event.relatedTarget;
  if (next && (hoverTarget.contains(next) || hoverPanel?.contains(next))) return;
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => closeHover({ animate: true }), 240);
});

document.addEventListener('keydown', event => { if (event.key === 'Escape') closeHover({ animate: false }); });

// Một lần bấm thật sau khi hover mở menu giữ menu mở thay vì đóng ngay.
document.addEventListener('click', event => {
  if (!event.isTrusted || event.detail === 0) return;
  clearTimeout(hoverTimer);
  if (!hoverPanel?.isConnected || !hoverTarget) return;
  if (event.target === hoverTarget || hoverTarget.contains(event.target)) {
    if (!hoverTarget.matches('select')) {
      event.preventDefault(); event.stopImmediatePropagation();
      // Ghim menu ở lần bấm đầu; lần bấm kế tiếp dùng thao tác đóng bình thường.
      cancelClosing(hoverPanel);
      clearTimeout(leaveTimer); hoverTarget = null; hoverPanel = null;
    }
  }
}, true);

document.addEventListener('pointerdown', event => {
  document.querySelectorAll('.notebook-source-menu[open],.notebook-sort[open]').forEach(menu => {
    if (!menu.contains(event.target)) menu.open = false;
  });
}, true);
