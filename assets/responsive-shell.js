/**
 * Multi-Device Desktop/Laptop Priority+ Resize Engine & WCAG AA Theme Controller.
 * Zero framework, pure ES module. Idempotent across repeated app render() calls.
 */

const THEME_STORAGE_KEY = 'mach_theme';
const THEME_COLOR_LIGHT = '#0F4C81';
const THEME_COLOR_DARK = '#0b1220';

const SUN_ICON_SVG =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>';
const MOON_ICON_SVG =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

let activeHeader = null;
let activeToolbar = null;
let activeEditingBar = null;
let resizeObs = null;
let headerMutObs = null;
let toolbarMutObs = null;
let relayoutRaf = 0;
let isRelayouting = false;
let globalListenersBound = false;
let openPopover = null;
let openPopoverTrigger = null;
let currentThemeMemory = null;

function readStoredTheme() {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore restricted storage contexts.
  }
  return currentThemeMemory === 'dark' ? 'dark' : 'light';
}

function writeStoredTheme(theme) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Ignore restricted storage contexts.
  }
}

function syncMetaThemeColor(theme) {
  if (typeof document === 'undefined') return;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT);
  }
}

function syncThemeToggleButtons(theme) {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  const label = isDark ? 'Sáng' : 'Tối';
  const title = isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
  const iconMarkup = isDark ? SUN_ICON_SVG : MOON_ICON_SVG;

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', title);
    btn.dataset.themeState = theme;
    btn.innerHTML = `${iconMarkup}<span class="theme-toggle-label">${label}</span>`;
  });
}

export function getTheme() {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement?.dataset?.theme;
    if (attr === 'dark' || attr === 'light') return attr;
  }
  return readStoredTheme();
}

export function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  currentThemeMemory = next;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = next;
  }
  writeStoredTheme(next);
  syncMetaThemeColor(next);
  syncThemeToggleButtons(next);
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('mach:theme-change', { detail: { theme: next } }));
  }
  return next;
}

export function toggleTheme() {
  return setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

/* ==================== PRIORITY+ POPOVER ==================== */

function closePriorityPopover({ restoreFocus = false } = {}) {
  const trigger = openPopoverTrigger;
  const popover = openPopover;
  openPopover = null;
  openPopoverTrigger = null;
  if (popover?.isConnected) {
    popover.remove();
  }
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'false');
  }
  if (restoreFocus && trigger?.isConnected) {
    trigger.focus();
  }
}

function describeElement(el) {
  if (!el) return 'Công cụ';
  const menuLabel = el.dataset?.menuLabel?.trim();
  if (menuLabel) return menuLabel;
  const aria = el.getAttribute('aria-label')?.trim();
  const title = el.getAttribute('title')?.trim();
  const text = el.textContent?.replace(/\s+/g, ' ').trim();
  if (!text || text.length <= 1 || !/[\p{L}\p{N}]/u.test(text)) {
    return aria || title || text || 'Công cụ';
  }
  return text || aria || title || 'Công cụ';
}

function buildPopoverItemForButton(origBtn) {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'priority-more-item';
  item.setAttribute('role', 'menuitem');
  if (origBtn.disabled) item.disabled = true;
  if (origBtn.classList.contains('rail-active') || origBtn.classList.contains('is-active') || origBtn.getAttribute('aria-pressed') === 'true') {
    item.classList.add('is-active');
  }
  const labelText = describeElement(origBtn);
  const svg = origBtn.querySelector('svg');
  if (svg) {
    const iconClone = svg.cloneNode(true);
    iconClone.setAttribute('aria-hidden', 'true');
    item.append(iconClone);
  } else {
    const shortGlyph = origBtn.textContent?.replace(/\s+/g, ' ').trim() || '';
    if (shortGlyph && shortGlyph.length <= 2 && shortGlyph !== labelText) {
      const glyphSpan = document.createElement('span');
      glyphSpan.className = 'priority-more-item-glyph';
      glyphSpan.setAttribute('aria-hidden', 'true');
      if (origBtn.dataset.command === 'bold' || origBtn.querySelector('b, strong')) {
        glyphSpan.dataset.glyphBold = 'true';
      }
      glyphSpan.textContent = shortGlyph;
      item.append(glyphSpan);
    }
  }
  const labelSpan = document.createElement('span');
  labelSpan.className = 'priority-more-item-label';
  labelSpan.textContent = labelText;
  item.append(labelSpan);

  item.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    closePriorityPopover();
    if (!origBtn.disabled && origBtn.isConnected) {
      origBtn.click();
    }
  });
  return item;
}

function buildPopoverItemsForNode(node) {
  const items = [];
  if (!node || !node.isConnected) return items;

  if (node.matches('button')) {
    items.push(buildPopoverItemForButton(node));
    return items;
  }

  // Wrapper nodes (e.g. .reference-toolbar-extra, .color-tools, .toolgroup) or direct controls (#doc-font, #doc-fontsize)
  const controls = node.matches('select, input[type="color"], input[type="number"]')
    ? [node]
    : [...node.querySelectorAll('button, select, input[type="color"], input[type="number"]')];
  for (const ctrl of controls) {
    if (ctrl.matches('button')) {
      items.push(buildPopoverItemForButton(ctrl));
    } else if (ctrl.matches('select')) {
      const row = document.createElement('label');
      row.className = 'priority-more-select-row';
      const title = document.createElement('span');
      title.textContent = ctrl.getAttribute('aria-label') || ctrl.getAttribute('title') || 'Tùy chọn';
      const mirror = document.createElement('select');
      mirror.setAttribute('aria-label', title.textContent);
      for (const opt of ctrl.options) {
        const cloneOpt = document.createElement('option');
        cloneOpt.value = opt.value;
        cloneOpt.textContent = opt.textContent;
        cloneOpt.selected = opt.selected;
        mirror.append(cloneOpt);
      }
      mirror.value = ctrl.value;
      mirror.addEventListener('change', () => {
        ctrl.value = mirror.value;
        closePriorityPopover();
        ctrl.dispatchEvent(new Event('change', { bubbles: true }));
      });
      row.append(title, mirror);
      items.push(row);
    } else if (ctrl.matches('input[type="color"]')) {
      const row = document.createElement('label');
      row.className = 'priority-more-select-row';
      const title = document.createElement('span');
      title.textContent = ctrl.getAttribute('aria-label') || ctrl.closest('label')?.getAttribute('title') || 'Màu sắc';
      const mirror = document.createElement('input');
      mirror.type = 'color';
      mirror.value = ctrl.value || '#111111';
      mirror.setAttribute('aria-label', title.textContent);
      mirror.addEventListener('input', () => {
        ctrl.value = mirror.value;
        ctrl.dispatchEvent(new Event('input', { bubbles: true }));
      });
      mirror.addEventListener('change', () => {
        ctrl.value = mirror.value;
        closePriorityPopover();
        ctrl.dispatchEvent(new Event('change', { bubbles: true }));
      });
      row.append(title, mirror);
      items.push(row);
    } else if (ctrl.matches('input[type="number"]')) {
      const row = document.createElement('label');
      row.className = 'priority-more-select-row';
      const title = document.createElement('span');
      title.textContent = ctrl.getAttribute('aria-label') || ctrl.getAttribute('title') || 'Giá trị';
      const mirror = document.createElement('input');
      mirror.type = 'number';
      if (ctrl.min) mirror.min = ctrl.min;
      if (ctrl.max) mirror.max = ctrl.max;
      if (ctrl.step) mirror.step = ctrl.step;
      mirror.value = ctrl.value;
      mirror.setAttribute('aria-label', title.textContent);
      mirror.addEventListener('input', () => {
        ctrl.value = mirror.value;
        ctrl.dispatchEvent(new Event('input', { bubbles: true }));
      });
      mirror.addEventListener('change', () => {
        ctrl.value = mirror.value;
        closePriorityPopover();
        ctrl.dispatchEvent(new Event('change', { bubbles: true }));
      });
      row.append(title, mirror);
      items.push(row);
    }
  }
  return items;
}

function positionPopover(popover, trigger) {
  const vw = Math.min(window.innerWidth || 0, document.documentElement?.clientWidth || window.innerWidth || 0);
  const vh = window.innerHeight || document.documentElement?.clientHeight || 0;
  const tRect = trigger.getBoundingClientRect();
  const pRect = popover.getBoundingClientRect();
  const margin = 8;

  let left = tRect.right - pRect.width;
  if (left < margin) left = Math.max(margin, tRect.left);
  if (left + pRect.width > vw - margin) left = Math.max(margin, vw - pRect.width - margin);

  let top = tRect.bottom + 6;
  if (top + pRect.height > vh - margin && tRect.top - pRect.height - 6 >= margin) {
    top = tRect.top - pRect.height - 6;
  } else if (top + pRect.height > vh - margin) {
    top = Math.max(margin, vh - pRect.height - margin);
  }

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function openPriorityPopover(trigger, hiddenNodes, zone) {
  if (openPopoverTrigger === trigger && openPopover) {
    closePriorityPopover();
    return;
  }
  closePriorityPopover();

  const popover = document.createElement('div');
  popover.className = 'priority-more-popover';
  popover.dataset.priorityZone = zone;
  popover.setAttribute('role', 'menu');
  popover.setAttribute('aria-label', zone === 'header' ? 'Thêm công cụ thanh đầu trang' : 'Thêm công cụ định dạng');

  for (const node of hiddenNodes) {
    const built = buildPopoverItemsForNode(node);
    for (const item of built) popover.append(item);
  }

  if (!popover.children.length) return;

  popover.addEventListener('keydown', (event) => {
    const focusables = [...popover.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled)')];
    if (!focusables.length) return;
    const idx = focusables.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusables[(idx + 1) % focusables.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusables[(idx - 1 + focusables.length) % focusables.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusables[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      focusables[focusables.length - 1].focus();
    }
  });

  document.body.append(popover);
  positionPopover(popover, trigger);

  trigger.setAttribute('aria-expanded', 'true');
  openPopover = popover;
  openPopoverTrigger = trigger;

  const firstItem = popover.querySelector('button:not(:disabled), select:not(:disabled), input:not(:disabled)');
  firstItem?.focus({ preventScroll: true });
}

/* ==================== ZONE 1: HEADER.TOP PRIORITY+ ==================== */

function isHeaderProtected(el) {
  if (!el) return true;
  if (el.closest('.mvp-document')) return true;
  if (el.closest('.account-control')) return true;
  if (el.closest('.teaching-nav-menu')) return true;
  if (el.closest('.teaching-nav')) return true;
  if (el.matches('.account-control, .priority-more-btn, .teaching-nav, details.teaching-nav, [data-theme-toggle], .cmd-trigger-btn, [data-action="toggle-ai"]')) {
    return true;
  }
  return false;
}

function isVerticalRail(header) {
  const rail = header?.querySelector('.design-rail');
  return !!rail && window.getComputedStyle(rail).position === 'fixed';
}

function getHeaderCandidates(header) {
  const vertical = isVerticalRail(header);
  const rail = vertical ? null : header.querySelector('.design-rail');
  const actions = header.querySelector('.header-actions');
  const orderedSelectors = [
    '.header-actions > button.header-new-btn',
    '.header-actions > button[data-action="new"]',
    '.header-actions > button[data-action="share"]',
    '.design-rail > button[data-action="design-command"]',
    '.header-actions > button.proactive-bell-btn',
    '.design-rail > button[data-action="question-bank"]',
    '.design-rail > button[data-action="library"]',
    '.design-rail > button[data-action="design-workspace"]',
    '.design-rail > button[data-action="design-home"]',
    '.header-actions > button[data-action="export"]',
  ];

  const seen = new Set();
  const regular = [];
  const activeRail = [];

  const pushIfEligible = (el) => {
    if (!el || seen.has(el) || isHeaderProtected(el)) return;
    if (vertical && el.closest('.design-rail')) return;
    if (el.hidden) return;
    const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return;
    seen.add(el);
    if (el.classList.contains('rail-active')) {
      activeRail.push(el);
    } else {
      regular.push(el);
    }
  };

  for (const sel of orderedSelectors) {
    pushIfEligible(header.querySelector(sel));
  }
  if (rail) {
    for (const btn of [...rail.querySelectorAll(':scope > button')].reverse()) {
      pushIfEligible(btn);
    }
  }
  if (actions) {
    for (const child of [...actions.children].reverse()) {
      if (child.matches('button')) pushIfEligible(child);
    }
  }

  return [...regular, ...activeRail];
}

function ensureHeaderMoreButton(header) {
  const actions = header.querySelector('.header-actions');
  if (!actions) return null;
  let btn = actions.querySelector(':scope > .priority-more-btn[data-priority-more="header"]');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost sm priority-more-btn';
    btn.dataset.priorityMore = 'header';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Thêm công cụ');
    btn.setAttribute('title', 'Thêm công cụ thanh đầu trang');
    btn.innerHTML = '<span class="priority-more-dots" aria-hidden="true">⋯</span>';
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const hiddenNodes = [...header.querySelectorAll('[data-priority-hidden="header"]')];
      openPriorityPopover(btn, hiddenNodes, 'header');
    });
  }
  // Always keep Avatar (.account-control) cleanly at the far right edge.
  const account = actions.querySelector(':scope > .account-control');
  if (account) {
    if (btn.nextElementSibling !== account) {
      actions.insertBefore(btn, account);
    }
  } else if (btn.parentElement !== actions) {
    actions.append(btn);
  }
  return btn;
}

function sameRowVertically(a, b) {
  return Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
}

function getVisibleRect(el) {
  if (!el || el.hidden || el.dataset?.priorityHidden) return null;
  const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return null;
  const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  return rect;
}

function setHeaderMoreCount(moreBtn, count) {
  moreBtn.setAttribute('aria-label', `Thêm công cụ (${count})`);
  moreBtn.setAttribute('title', `Thêm ${count} công cụ ẩn`);
  moreBtn.innerHTML = `<span class="priority-more-dots" aria-hidden="true">⋯</span><span class="priority-more-count">${count}</span>`;
}

function isHeaderOverflowing(header) {
  const vw = Math.min(window.innerWidth || 0, document.documentElement?.clientWidth || window.innerWidth || 0);
  if (!vw) return false;
  if (header.scrollWidth > header.clientWidth + 1) return true;
  const hRect = header.getBoundingClientRect();
  if (hRect.right > vw + 1) return true;

  const mvpDoc = header.querySelector('.mvp-document');
  const mvpRect = getVisibleRect(mvpDoc);
  if (mvpDoc && mvpRect) {
    if (mvpDoc.scrollWidth > mvpDoc.clientWidth + 1) return true;
    if (mvpRect.right > vw - 1 || mvpRect.left < -0.5) return true;
    const saved = mvpDoc.querySelector('.saved');
    const savedRect = getVisibleRect(saved);
    if (saved && savedRect) {
      if (saved.scrollWidth > saved.clientWidth + 1) return true;
      if (savedRect.right > mvpRect.right + 1 || savedRect.right > vw - 1) return true;
    }
  }

  const title = header.querySelector('.header-title');
  if (title && title.offsetParent !== null) {
    const tRect = title.getBoundingClientRect();
    if (tRect.width < 52) return true;
  }

  // Bố cục 3 cột: thanh điều hướng đứng dọc (position: fixed) nên không chiếm chỗ trên hàng header.
  const rail = isVerticalRail(header) ? null : header.querySelector('.design-rail');
  const railRect = rail ? getVisibleRect(rail) : null;
  if (rail && railRect) {
    if (rail.scrollWidth > rail.clientWidth + 1) return true;
    if (railRect.right > vw - 1 || railRect.left < -0.5) return true;
    for (const child of rail.children) {
      const cr = getVisibleRect(child);
      if (cr && (cr.right > railRect.right + 1 || cr.left < railRect.left - 1 || cr.right > vw - 1)) {
        return true;
      }
    }
  }

  const actions = header.querySelector('.header-actions');
  const actionsRect = getVisibleRect(actions);
  if (actions && actionsRect) {
    if (actionsRect.right > vw - 1 || actions.scrollWidth > actions.clientWidth + 1) return true;
    for (const child of actions.children) {
      const r = getVisibleRect(child);
      if (r && (r.right > vw - 1 || r.left < 0)) return true;
    }
  }

  if (mvpRect && railRect && sameRowVertically(mvpRect, railRect) && mvpRect.right > railRect.left - 4) {
    return true;
  }
  if (railRect && actionsRect && sameRowVertically(railRect, actionsRect) && railRect.right > actionsRect.left - 4) {
    return true;
  }
  if (mvpRect && actionsRect && sameRowVertically(mvpRect, actionsRect) && mvpRect.right > actionsRect.left - 4) {
    return true;
  }

  return false;
}

function relayoutHeader(header) {
  if (!header?.isConnected) return;

  // Reset previously hidden items before measuring.
  header.querySelectorAll('[data-priority-hidden="header"]').forEach((el) => {
    delete el.dataset.priorityHidden;
  });
  header.classList.remove('is-priority-compact');

  const moreBtn = ensureHeaderMoreButton(header);
  if (!moreBtn) return;

  // Header dùng các hàng cố định; Priority+ cũng giữ thanh điều hướng mobile vừa màn hình.
  moreBtn.hidden = true;

  // Stage 0: nút ít dùng (đánh dấu data-header-overflow) luôn nằm trong menu ⋯
  // để thanh đầu trang chỉ còn điều hướng chính, Xuất đề, Hỏi AI và tài khoản.
  let hiddenCount = 0;
  for (const el of header.querySelectorAll('[data-header-overflow]')) {
    if (el.hidden || window.getComputedStyle(el).display === 'none') continue;
    el.dataset.priorityHidden = 'header';
    hiddenCount += 1;
  }
  if (hiddenCount) {
    moreBtn.hidden = false;
    setHeaderMoreCount(moreBtn, hiddenCount);
  }
  if (!isHeaderOverflowing(header)) {
    return;
  }

  // Stage 1: compact header trigger/button spacing before hiding controls.
  header.classList.add('is-priority-compact');
  if (!isHeaderOverflowing(header)) {
    return;
  }

  // Stage 2: Priority+ overflow into ⋯ popover.
  const candidates = getHeaderCandidates(header);
  if (!candidates.length) {
    return;
  }

  moreBtn.hidden = false;
  setHeaderMoreCount(moreBtn, Math.max(1, hiddenCount));

  for (const el of candidates) {
    if (!isHeaderOverflowing(header)) break;
    if (el.dataset.priorityHidden) continue;
    el.dataset.priorityHidden = 'header';
    hiddenCount += 1;
    setHeaderMoreCount(moreBtn, hiddenCount);
  }

  if (hiddenCount === 0) {
    moreBtn.hidden = true;
  } else {
    moreBtn.hidden = false;
    setHeaderMoreCount(moreBtn, hiddenCount);
  }
}

/* ==================== ZONE 2: .EDITING-BAR > .EDITOR-TOOLBAR PRIORITY+ ==================== */

function ensureToolbarMoreButton(toolbar) {
  let btn = toolbar.querySelector(':scope > .priority-more-btn[data-priority-more="toolbar"]');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool priority-more-btn priority-more-toolbar-btn';
    btn.dataset.priorityMore = 'toolbar';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Thêm công cụ định dạng');
    btn.setAttribute('title', 'Thêm công cụ định dạng');
    btn.innerHTML = '<span class="priority-more-dots" aria-hidden="true">⋮</span>';
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const hiddenNodes = [...toolbar.querySelectorAll(':scope > [data-priority-hidden="toolbar"]')].filter(
        (el) => !el.classList.contains('toolbar-divider'),
      );
      openPriorityPopover(btn, hiddenNodes, 'toolbar');
    });
  }
  const table = toolbar.querySelector(':scope > [data-action="studio-table"], :scope > [data-action="insert-table"]');
  if (table) { if (toolbar.lastElementChild !== btn) toolbar.append(btn); }
  else if (btn.parentElement !== toolbar) toolbar.append(btn);
  return btn;
}

function getToolbarCandidates(toolbar) {
  const candidates = [];
  const midToHide = [];
  const lastToHide = [];
  const overflowFallback = [];
  const colorFallback = [];
  const formulaFallback = [];
  const textStyleFallback = [];
  const isMobile = (window.innerWidth || 0) <= 760;
  const protectedSel = isMobile
    ? '.priority-more-btn, .toolbar-divider, .toolbar-spacer, .toolgroup, .mobile-nav'
    : '.priority-more-btn, .toolbar-divider, .toolbar-spacer, .toolgroup, #doc-font, #doc-fontsize, .font-size-control, .mobile-nav';
  const children = [...toolbar.children].reverse();
  for (const el of children) {
    if (el.matches(protectedSel)) {
      continue;
    }
    if (el.hidden) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (!isMobile && el.matches('[data-command="bold"], [data-command="italic"], [data-command="underline"]')) {
      textStyleFallback.push(el);
    } else if (el.matches('.color-tools')) {
      colorFallback.push(el);
    } else if (el.matches('[data-action="formula"], .formula-tool')) {
      formulaFallback.push(el);
    } else if (el.matches('[data-action="studio-table"], [data-action="insert-table"]')) {
      overflowFallback.push(el);
    } else if (el.matches('[data-editor-indent], [data-editor-spacing], .font-size-control')) {
      midToHide.push(el);
    } else if (el.matches('[data-action="subject-library"], .design-library-open, [data-command="bold"], [data-command="italic"], [data-command="underline"], [data-action="bullet-list"], [data-action="number-list"], #doc-font, #doc-fontsize')) {
      lastToHide.push(el);
    } else {
      candidates.push(el);
    }
  }
  return [...candidates, ...midToHide, ...lastToHide, ...overflowFallback, ...colorFallback, ...formulaFallback, ...textStyleFallback];
}

function cleanupToolbarDividers(toolbar) {
  const visible = [...toolbar.children].filter(
    (el) => !el.hidden && !el.dataset.priorityHidden && window.getComputedStyle(el).display !== 'none',
  );
  for (let i = 0; i < visible.length; i += 1) {
    const el = visible[i];
    if (!el.classList.contains('toolbar-divider')) continue;
    const prev = visible[i - 1];
    const next = visible[i + 1];
    if (
      !prev ||
      !next ||
      prev.classList.contains('toolbar-divider') ||
      next.classList.contains('toolbar-divider') ||
      next.classList.contains('priority-more-btn')
    ) {
      el.dataset.priorityHidden = 'toolbar';
    }
  }
}

function setToolbarMoreCount(moreBtn, count) {
  moreBtn.setAttribute('aria-label', `Thêm công cụ (${count})`);
  moreBtn.setAttribute('title', `Thêm ${count} công cụ định dạng`);
  moreBtn.innerHTML = '<span class="priority-more-dots" aria-hidden="true">⋮</span>';
}

function isToolbarOverflowing(toolbar) {
  if (!toolbar?.isConnected) return false;
  if (toolbar.clientWidth <= 0) return false;
  return toolbar.scrollWidth > toolbar.clientWidth + 1;
}

function relayoutToolbar(toolbar) {
  if (!toolbar?.isConnected) return;

  toolbar.querySelectorAll('[data-priority-hidden="toolbar"]').forEach((el) => {
    delete el.dataset.priorityHidden;
  });

  const moreBtn = ensureToolbarMoreButton(toolbar);
  moreBtn.hidden = true;
  toolbar.classList.add('is-priority-active');

  if (!isToolbarOverflowing(toolbar)) {
    return;
  }

  const candidates = getToolbarCandidates(toolbar);
  if (!candidates.length) {
    return;
  }

  moreBtn.hidden = false;
  setToolbarMoreCount(moreBtn, 1);
  let hiddenCount = 0;

  for (const el of candidates) {
    if (!isToolbarOverflowing(toolbar)) break;
    el.dataset.priorityHidden = 'toolbar';
    if (el.classList.contains('font-size-control')) {
      el.querySelectorAll('#doc-fontsize').forEach((sub) => { sub.dataset.priorityHidden = 'toolbar'; });
    }
    hiddenCount += 1;
    setToolbarMoreCount(moreBtn, hiddenCount);
  }

  cleanupToolbarDividers(toolbar);

  if (hiddenCount === 0) {
    moreBtn.hidden = true;
  } else {
    moreBtn.hidden = false;
    setToolbarMoreCount(moreBtn, hiddenCount);
  }
}

/* ==================== LIFECYCLE & MOUNT (IDEMPOTENT) ==================== */

function relayoutNow() {
  if (isRelayouting || typeof document === 'undefined') return;
  isRelayouting = true;
  try {
    const header = document.querySelector('header.top');
    const toolbar = document.querySelector('.editing-bar > .editor-toolbar');
    if (header) { relayoutHeader(header); header.querySelector('.library-nav')?.positionLibraryMenu?.(); }
    if (toolbar) relayoutToolbar(toolbar);
    if (openPopover && openPopoverTrigger?.isConnected && !openPopoverTrigger.hidden) {
      positionPopover(openPopover, openPopoverTrigger);
    } else if (openPopover) {
      closePriorityPopover();
    }
  } finally {
    isRelayouting = false;
  }
}

function scheduleRelayout() {
  if (typeof window === 'undefined' || isRelayouting) return;
  if (relayoutRaf) cancelAnimationFrame(relayoutRaf);
  relayoutRaf = requestAnimationFrame(() => {
    relayoutRaf = 0;
    relayoutNow();
  });
}

function bindGlobalListenersOnce() {
  if (globalListenersBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  globalListenersBound = true;

  window.addEventListener('resize', () => {
    closePriorityPopover();
    scheduleRelayout();
  }, { passive: true });

  document.addEventListener('keydown', (event) => {
    if (!event || event.defaultPrevented) return;
    if (event.key === 'Escape' && openPopover && openPopover.isConnected !== false) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      closePriorityPopover({ restoreFocus: true });
    }
  });

  document.addEventListener('pointerdown', (event) => {
    if (!openPopover) return;
    if (openPopover.isConnected === false) {
      closePriorityPopover();
      return;
    }
    if (openPopover.contains(event.target)) return;
    if (openPopoverTrigger?.contains(event.target)) return;
    closePriorityPopover();
  });
}

function detachObservers() {
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  if (headerMutObs) {
    headerMutObs.disconnect();
    headerMutObs = null;
  }
  if (toolbarMutObs) {
    toolbarMutObs.disconnect();
    toolbarMutObs = null;
  }
}

function mountLibraryNavigation(header) {
  const nav = header?.querySelector('.library-nav');
  const menu = nav?.querySelector('.teaching-nav-menu');
  if (!menu || nav.dataset.popupMounted || typeof menu.showPopover !== 'function') return;
  nav.dataset.popupMounted = '1';
  menu.setAttribute('popover', 'manual');
  const position = () => {
    if (!nav.open || !menu.matches(':popover-open')) return;
    const rect = nav.querySelector('summary').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.min(rect.bottom + 8, Math.max(8, innerHeight - menu.offsetHeight - 8)) + 'px';
  };
  nav.addEventListener('toggle', () => {
    if (nav.open) { menu.showPopover(); position(); }
    else if (menu.matches(':popover-open')) menu.hidePopover();
  });
  nav.positionLibraryMenu = position;
}

export function mountResponsiveShell() {
  if (typeof document === 'undefined') return;

  // Sync theme & toggle controls on every mount/render.
  const currentTheme = getTheme();
  if (document.documentElement) {
    document.documentElement.dataset.theme = currentTheme;
  }
  syncMetaThemeColor(currentTheme);
  syncThemeToggleButtons(currentTheme);

  bindGlobalListenersOnce();

  const header = document.querySelector('header.top');
  mountLibraryNavigation(header);
  const editingBar = document.querySelector('.editing-bar');
  const toolbar = document.querySelector('.editing-bar > .editor-toolbar');

  const domChanged = header !== activeHeader || toolbar !== activeToolbar || editingBar !== activeEditingBar;
  if (domChanged) {
    closePriorityPopover();
    detachObservers();
    activeHeader = header;
    activeEditingBar = editingBar;
    activeToolbar = toolbar;

    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(() => {
        if (!isRelayouting) scheduleRelayout();
      });
      if (document.documentElement) resizeObs.observe(document.documentElement);
      if (header) resizeObs.observe(header);
      if (editingBar) resizeObs.observe(editingBar);
      if (toolbar) resizeObs.observe(toolbar);
    }

    if (typeof MutationObserver === 'function') {
      const actions = header?.querySelector('.header-actions');
      const saveStatus = header?.querySelector('[data-save-status]');
      if (actions || saveStatus) {
        headerMutObs = new MutationObserver(() => {
          if (!isRelayouting) scheduleRelayout();
        });
        if (actions) headerMutObs.observe(actions, { childList: true });
        if (saveStatus) headerMutObs.observe(saveStatus, { childList: true, characterData: true, subtree: true });
      }
      if (toolbar) {
        toolbarMutObs = new MutationObserver(() => {
          if (!isRelayouting) scheduleRelayout();
        });
        toolbarMutObs.observe(toolbar, { childList: true });
      }
    }
  }

  relayoutNow();
  scheduleRelayout();
}

// Apply persisted theme immediately on module load (no inline script required under strict CSP).
if (typeof document !== 'undefined' && document.documentElement) {
  const initialTheme = readStoredTheme();
  document.documentElement.dataset.theme = initialTheme;
  syncMetaThemeColor(initialTheme);
}
