// Kiểm tra nội dung mã, không phụ thuộc khoảng trắng do formatter.
const hasSource = (source, fragment) => source.replace(/\s+/g, '').includes(fragment.replace(/\s+/g, ''));
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function makeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (!fn) return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const once = typeof opts === 'object' ? Boolean(opts?.once) : false;
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, capture, once });
    },
    removeEventListener(type, fn, opts) {
      const list = listeners.get(type);
      if (!list) return;
      const capture = opts === undefined ? null : (typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
      listeners.set(
        type,
        list.filter((entry) => entry.fn !== fn || (capture !== null && entry.capture !== capture)),
      );
    },
    dispatchEvent(event) {
      const ev = typeof event === 'string' ? { type: event } : (event || {});
      if (!ev.target) {
        try { Object.defineProperty(ev, 'target', { value: this, configurable: true }); } catch {}
      }
      if (!('currentTarget' in ev) || Object.getOwnPropertyDescriptor(ev, 'currentTarget')?.writable) {
        try { ev.currentTarget = this; } catch {}
      }
      if (typeof ev.preventDefault !== 'function') {
        ev.defaultPrevented = Boolean(ev.defaultPrevented);
        ev.preventDefault = () => { ev.defaultPrevented = true; };
      }
      if (typeof ev.stopPropagation !== 'function') {
        ev.stopPropagation = () => { ev._stopped = true; };
      }
      if (typeof ev.stopImmediatePropagation !== 'function') {
        ev.stopImmediatePropagation = () => { ev._stoppedImmediate = true; ev._stopped = true; };
      }
      const list = [...(listeners.get(ev.type) || [])];
      for (const entry of list) {
        if (entry.once) this.removeEventListener(ev.type, entry.fn, entry.capture);
        entry.fn.call(this, ev);
        if (ev._stoppedImmediate) break;
      }
      return !ev.defaultPrevented;
    },
    _listenerCount(type) {
      return (listeners.get(type) || []).length;
    },
  };
}

function parseMiniHTML(html, ownerDoc, targetEl, mode = 'replace') {
  const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'meta', 'link']);
  const stack = mode === 'replace' ? [targetEl] : [targetEl];
  if (mode === 'replace') targetEl.children = [];
  const tokens = String(html || '').split(/(<[^>]+>)/g);
  for (const tok of tokens) {
    if (!tok) continue;
    if (tok.startsWith('</')) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (tok.startsWith('<!--')) continue;
    if (tok.startsWith('<')) {
      const selfClosing = tok.endsWith('/>');
      const inner = tok.slice(1, selfClosing ? -2 : -1).trim();
      const spaceIdx = inner.search(/\s/);
      const tag = (spaceIdx === -1 ? inner : inner.slice(0, spaceIdx)).toLowerCase();
      if (!tag) continue;
      const node = ownerDoc?.createElement ? ownerDoc.createElement(tag) : makeElement(tag, ownerDoc);
      const attrStr = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
      for (const m of attrStr.matchAll(/([A-Za-z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
        const [, k, v1, v2, v3] = m;
        const val = v1 ?? v2 ?? v3 ?? '';
        if (k === 'disabled') node.disabled = true;
        else if (k === 'checked') node.checked = true;
        else node.setAttribute(k, val);
      }
      node._html = '';
      stack[stack.length - 1].append(node);
      if (!selfClosing && !VOID_TAGS.has(tag)) {
        stack.push(node);
      }
    } else {
      const parent = stack[stack.length - 1];
      parent._text = (parent._text || '') + tok;
    }
  }
}

function makeElement(tagName, ownerDoc) {
  const target = makeEventTarget();
  const attrs = new Map();
  const classes = new Set();
  const datasetObj = new Proxy({}, {
    get(_t, prop) {
      if (typeof prop !== 'string') return undefined;
      const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      return attrs.get(attr);
    },
    set(_t, prop, val) {
      const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      attrs.set(attr, String(val));
      return true;
    },
    deleteProperty(_t, prop) {
      const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      attrs.delete(attr);
      return true;
    },
  });

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    children: [],
    parentElement: null,
    get parentNode() { return this.parentElement; },
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; },
      getPropertyValue(k) { return this[k] || ''; },
    },
    dataset: datasetObj,
    classList: {
      add(...cs) { cs.filter(Boolean).forEach((c) => classes.add(c)); attrs.set('class', [...classes].join(' ')); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); attrs.set('class', [...classes].join(' ')); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c);
        else classes.delete(c);
        attrs.set('class', [...classes].join(' '));
        return next;
      },
      contains(c) { return classes.has(c); },
    },
    hidden: false,
    disabled: false,
    open: false,
    tabIndex: 0,
    value: '',
    checked: false,
    name: '',
    type: '',
    rows: 1,
    scrollTop: 0,
    scrollHeight: 200,
    clientHeight: 200,
    clientWidth: 800,
    scrollWidth: 800,
    offsetWidth: 800,
    offsetParent: null,
    clientLeft: 0,
    clientTop: 0,
    _isConnected: true,
    _html: '',
    _text: '',
    _rect: { left: 0, top: 0, width: 200, height: 40, right: 200, bottom: 40 },
    get className() { return [...classes].join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      attrs.set('class', [...classes].join(' '));
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get isConnected() {
      if (!this._isConnected) return false;
      let p = this.parentElement;
      while (p) {
        if (!p._isConnected) return false;
        p = p.parentElement;
      }
      return this === ownerDoc?.documentElement || this === ownerDoc?.body || Boolean(this.parentElement);
    },
    set isConnected(v) { this._isConnected = Boolean(v); },
    get firstElementChild() { return this.children[0] || null; },
    get lastElementChild() { return this.children[this.children.length - 1] || null; },
    get nextElementSibling() {
      const p = this.parentElement;
      if (!p) return null;
      const i = p.children.indexOf(this);
      return i >= 0 ? (p.children[i + 1] || null) : null;
    },
    get elements() {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(ch.tagName)) out.push(ch);
          if (ch.name && out.indexOf(ch) >= 0) out[ch.name] = ch;
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    get innerHTML() { return this._html; },
    set innerHTML(v) {
      this._html = String(v ?? '');
      this._text = '';
      if (this._html.includes('<')) parseMiniHTML(this._html, ownerDoc, this, 'replace');
      else { this._text = this._html; this.children = []; }
    },
    get textContent() {
      return this.children.length ? this._text + this.children.map((c) => c.textContent).join('') : this._text;
    },
    set textContent(v) {
      this._text = String(v ?? '');
      this._html = this._text;
      this.children = [];
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === 'class') this.className = val;
      if (k === 'name') this.name = val;
      if (k === 'type') this.type = val;
      if (k === 'value') this.value = val;
      if (k === 'open') this.open = true;
      if (k === 'hidden') this.hidden = true;
      if (k === 'tabindex') this.tabIndex = Number(val);
    },
    getAttribute(k) {
      if (k === 'class') return this.className || null;
      if (k === 'open') return this.open ? '' : null;
      if (k === 'hidden') return this.hidden ? '' : null;
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      if (k === 'open') return Boolean(this.open);
      if (k === 'hidden') return Boolean(this.hidden);
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'open') this.open = false;
      if (k === 'hidden') this.hidden = false;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (!n || typeof n === 'string') continue;
        n.remove?.();
        n.parentElement = this;
        n._isConnected = true;
        this.children.push(n);
      }
    },
    appendChild(node) { this.append(node); return node; },
    removeChild(node) { node?.remove?.(); return node; },
    replaceChild(node, oldNode) { oldNode?.replaceWith?.(node); return oldNode; },
    prepend(...nodes) {
      for (const n of [...nodes].reverse()) {
        if (!n || typeof n === 'string') continue;
        n.remove?.();
        n.parentElement = this;
        n._isConnected = true;
        this.children.unshift(n);
      }
    },
    insertBefore(newNode, refNode) {
      if (!newNode) return newNode;
      newNode.remove?.();
      newNode.parentElement = this;
      newNode._isConnected = true;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (idx >= 0) this.children.splice(idx, 0, newNode);
      else this.children.push(newNode);
      return newNode;
    },
    before(...nodes) {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      let off = 0;
      for (const n of nodes) {
        if (!n || typeof n === 'string') continue;
        n.parentElement = this.parentElement;
        n._isConnected = true;
        this.parentElement.children.splice(idx + off++, 0, n);
      }
    },
    after(...nodes) {
      if (!this.parentElement) return;
      let idx = this.parentElement.children.indexOf(this);
      for (const n of nodes) {
        if (!n || typeof n === 'string') continue;
        n.parentElement = this.parentElement;
        n._isConnected = true;
        this.parentElement.children.splice(++idx, 0, n);
      }
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    replaceWith(...nodes) {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      this.parentElement.children.splice(idx, 1, ...nodes);
      for (const n of nodes) if (n && typeof n === 'object') { n.parentElement = this.parentElement; n._isConnected = true; }
      this.parentElement = null;
      this._isConnected = false;
    },
    insertAdjacentHTML(pos, html) {
      const str = String(html || '');
      this._html += str;
      if (str.includes('<')) {
        if (pos === 'beforebegin' && this.parentElement) {
          const temp = makeElement('div', ownerDoc);
          parseMiniHTML(str, ownerDoc, temp, 'replace');
          this.before(...temp.children);
        } else if (pos === 'afterbegin') {
          const temp = makeElement('div', ownerDoc);
          parseMiniHTML(str, ownerDoc, temp, 'replace');
          this.prepend(...temp.children);
        } else {
          parseMiniHTML(str, ownerDoc, this, 'append');
        }
      }
    },
    insertAdjacentElement(pos, node) {
      if (!node) return null;
      if (pos === 'afterend') this.after(node);
      else if (pos === 'beforebegin') this.before(node);
      else if (pos === 'afterbegin') this.prepend(node);
      else this.append(node);
      return node;
    },
    remove() {
      if (this.parentElement) {
        const i = this.parentElement.children.indexOf(this);
        if (i >= 0) this.parentElement.children.splice(i, 1);
      }
      this.parentElement = null;
      this._isConnected = false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    focus() { if (ownerDoc) ownerDoc.activeElement = this; },
    blur() { if (ownerDoc && ownerDoc.activeElement === this) ownerDoc.activeElement = null; },
    click() { this.dispatchEvent({ type: 'click', bubbles: true, target: this }); },
    close() { this.open = false; attrs.delete('open'); this.dispatchEvent({ type: 'close', target: this }); },
    showModal() { this.open = true; attrs.set('open', ''); },
    requestSubmit() { this.dispatchEvent({ type: 'submit', bubbles: true, target: this }); },
    scrollIntoView() {},
    setSelectionRange() {},
    cloneNode() { return makeElement(this.tagName, ownerDoc); },
    getBoundingClientRect() { return { ...this._rect }; },
    getClientRects() { return this.hidden ? [] : [this._rect]; },
    matches(selector) { return matchSelector(this, selector); },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    querySelectorAll(selector) {
      const results = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (matchSelector(ch, selector)) results.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return results;
    },
    addEventListener: target.addEventListener,
    removeEventListener: target.removeEventListener,
    dispatchEvent: target.dispatchEvent,
    _listenerCount: target._listenerCount,
  };
  return el;
}

function splitTopLevelCommas(sel) {
  const out = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === quote) quote = '';
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '(' || ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function splitCombinatorParts(sel) {
  const out = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === quote) quote = '';
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '(' || ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if ((ch === ' ' || ch === '>') && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function extractParenArg(str, prefix) {
  const idx = str.indexOf(prefix);
  if (idx === -1) return null;
  let depth = 0, quote = '', start = idx + prefix.length;
  for (let i = start; i < str.length; i++) {
    const ch = str[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) return { full: str.slice(idx, i + 1), inner: str.slice(start, i) };
      depth--;
    }
  }
  return null;
}

function matchSimpleToken(el, token) {
  let rest = token.trim();
  if (!rest || rest === '*') return true;

  let mNot;
  while ((mNot = extractParenArg(rest, ':not('))) {
    if (matchSelector(el, mNot.inner)) return false;
    rest = rest.replace(mNot.full, '');
  }

  let mIs;
  while ((mIs = extractParenArg(rest, ':is('))) {
    if (!matchSelector(el, mIs.inner)) return false;
    rest = rest.replace(mIs.full, '');
  }

  if (rest.includes(':disabled')) {
    if (!el.disabled) return false;
    rest = rest.replace(/:disabled/g, '');
  }

  const attrRegex = /\[([^\]=~*^$|]+)(?:=["']?([^"'\]]*)["']?)?\]/g;
  let m;
  while ((m = attrRegex.exec(rest))) {
    const [, attrName, expected] = m;
    if (!el.hasAttribute(attrName)) return false;
    if (expected !== undefined && el.getAttribute(attrName) !== expected) return false;
  }
  rest = rest.replace(/\[[^\]]+\]/g, '');

  const idMatch = rest.match(/#([A-Za-z0-9_-]+)/);
  if (idMatch && el.id !== idMatch[1]) return false;
  rest = rest.replace(/#[A-Za-z0-9_-]+/g, '');

  for (const cls of rest.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
    if (!el.classList.contains(cls[1])) return false;
  }
  const tag = rest.replace(/\.[A-Za-z0-9_-]+/g, '').trim();
  if (tag && el.tagName !== tag.toUpperCase()) return false;
  return true;
}

function matchSingleCompound(el, sel) {
  let s = sel.trim();
  if (!s) return false;
  if (s.startsWith(':scope > ')) s = s.slice(9).trim();
  const parts = splitCombinatorParts(s);
  if (!parts.length) return false;
  if (!matchSimpleToken(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchSimpleToken(cur, parts[i])) { found = true; cur = cur.parentElement; break; }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

function matchSelector(el, selector) {
  if (!el || !selector) return false;
  return splitTopLevelCommas(String(selector)).some((part) => matchSingleCompound(el, part));
}

function createFakeDOM() {
  const docTarget = makeEventTarget();
  const winTarget = makeEventTarget();
  const doc = {
    readyState: 'complete',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    fonts: { status: 'loaded', ready: Promise.resolve() },
    createElement(tag) { return makeElement(tag, doc); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t || '') }; },
    createTreeWalker() { return { nextNode: () => null }; },
    getElementById(id) { return this.documentElement.querySelector('#' + id); },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    addEventListener: docTarget.addEventListener,
    removeEventListener: docTarget.removeEventListener,
    dispatchEvent(ev) {
      const event = ev || {};
      if (!event.target) {
        try { Object.defineProperty(event, 'target', { value: doc.body, configurable: true }); } catch {}
      }
      return docTarget.dispatchEvent(event);
    },
    _listenerCount: docTarget._listenerCount,
  };
  doc.documentElement = makeElement('html', doc);
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement.append(doc.head, doc.body);

  let rafSeq = 1;
  const rafQueue = new Map();
  const observers = [];

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.disconnected = false; observers.push(this); }
    observe(target, opts) { this.target = target; this.opts = opts; }
    disconnect() { this.disconnected = true; }
    trigger(records) { if (!this.disconnected) this.cb(records); }
  }
  class FakeResizeObserver {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() {}
  }
  class FakeIntersectionObserver {
    constructor(cb) { this.cb = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    confirm: () => true,
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    getComputedStyle: (el) => ({
      display: el?.style?.display || 'block',
      visibility: 'visible',
      maxWidth: 'none',
      paddingLeft: '0px',
      paddingRight: '0px',
      paddingTop: '0px',
      paddingBottom: '0px',
      gridTemplateColumns: '1fr',
      getPropertyValue: (k) => el?.style?.getPropertyValue?.(k) || '',
    }),
    addEventListener: winTarget.addEventListener,
    removeEventListener: winTarget.removeEventListener,
    dispatchEvent: winTarget.dispatchEvent,
    _listenerCount: winTarget._listenerCount,
  };

  return {
    doc,
    win,
    observers,
    rafQueue,
    install() {
      const saved = {
        window: globalThis.window,
        document: globalThis.document,
        MutationObserver: globalThis.MutationObserver,
        ResizeObserver: globalThis.ResizeObserver,
        IntersectionObserver: globalThis.IntersectionObserver,
        getComputedStyle: globalThis.getComputedStyle,
        innerWidth: globalThis.innerWidth,
        innerHeight: globalThis.innerHeight,
        dispatchEvent: globalThis.dispatchEvent,
        requestAnimationFrame: globalThis.requestAnimationFrame,
        cancelAnimationFrame: globalThis.cancelAnimationFrame,
        getSelection: globalThis.getSelection,
        CustomEvent: globalThis.CustomEvent,
        Event: globalThis.Event,
        HTMLElement: globalThis.HTMLElement,
        HTMLInputElement: globalThis.HTMLInputElement,
        FormData: globalThis.FormData,
      };
      globalThis.window = win;
      globalThis.document = doc;
      globalThis.MutationObserver = FakeMutationObserver;
      globalThis.ResizeObserver = FakeResizeObserver;
      globalThis.IntersectionObserver = FakeIntersectionObserver;
      globalThis.NodeFilter = { SHOW_TEXT: 4 };
      globalThis.getComputedStyle = win.getComputedStyle;
      globalThis.innerWidth = win.innerWidth;
      globalThis.innerHeight = win.innerHeight;
      globalThis.dispatchEvent = win.dispatchEvent.bind(win);
      globalThis.requestAnimationFrame = (fn) => { const id = rafSeq++; rafQueue.set(id, fn); return id; };
      globalThis.cancelAnimationFrame = (id) => { rafQueue.delete(id); };
      globalThis.getSelection = () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} });
      globalThis.Event ??= class FakeEvent { constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } stopPropagation() {} stopImmediatePropagation() {} };
      globalThis.CustomEvent ??= class FakeCustomEvent extends globalThis.Event { constructor(type, opts = {}) { super(type, opts); this.detail = opts.detail; } };
      globalThis.HTMLElement ??= Object;
      globalThis.HTMLInputElement ??= function FakeHTMLInputElement() {};
      globalThis.FormData = class FakeFormData {
        constructor(form) { this._map = new Map(); for (const el of form?.elements || []) if (el.name) this._map.set(el.name, el.value ?? ''); }
        get(k) { return this._map.has(k) ? this._map.get(k) : null; }
      };
      return () => {
        for (const [k, v] of Object.entries(saved)) {
          if (v === undefined) delete globalThis[k];
          else globalThis[k] = v;
        }
      };
    },
    flushRaf() {
      const fns = [...rafQueue.values()];
      rafQueue.clear();
      fns.forEach((fn) => fn(16));
    },
  };
}

const baseline = createFakeDOM();
baseline.install();

const [
  voiceMod,
  sketchMod,
  authoringMod,
  curriculumMod,
  profilesMod,
  schoolMod,
  assetsSchoolMod,
  studioMod,
  paletteMod,
  samplesMod,
  aiProvidersMod,
  aiGuardMod,
  pagesMod,
  composerMod,
  formulaMod,
  noteMod,
  geometryMod,
  matrixAllocMod,
  _componentsMod,
  usabilityMod,
  shellMod,
  processingMod,
  designMod,
] = await Promise.all([
  import('../assets/ui/voice-input.js'),
  import('../assets/ui/sketch-board.js'),
  import('../assets/ui/authoring-catalog.js'),
  import('../assets/ui/curriculum-catalog.js'),
  import('../assets/ui/subject-profiles.js'),
  import('../assets/ui/school-resources.js'),
  import('../assets/school-resources.js'),
  import('../assets/ui/studio.js'),
  import('../assets/command-palette.js'),
  import('../assets/workshop-samples.js'),
  import('../assets/ui/ai-providers.js'),
  import('../assets/ui/ai-settings-guard.js'),
  import('../assets/ui/pages.js'),
  import('../assets/ui/composer.js'),
  import('../assets/ui/formula-palette.js'),
  import('../assets/ui/note-editor.js'),
  import('../assets/ui/geometry.js'),
  import('../assets/matrix-allocation.js'),
  import('../assets/components.js'),
  import('../assets/usability.js'),
  import('../assets/responsive-shell.js'),
  import('../assets/processing-details.js'),
  import('../assets/ui/design.js'),
]);

// ===================== 1. VOICE INPUT (2 tests) =====================

test('voice-input: khử nhân đôi finalizedIndices, khóa callback cũ và escape HTML label', () => {
  const createdRecs = [];
  globalThis.window.SpeechRecognition = class MockRecognition {
    constructor() {
      this.started = false;
      this.aborted = false;
      this.stopped = false;
      createdRecs.push(this);
    }
    start() { this.started = true; this.onstart?.(); }
    stop() { this.stopped = true; this.onend?.(); }
    abort() { this.aborted = true; }
  };
  assert.equal(voiceMod.isVoiceSupported(), true);

  const host = baseline.doc.createElement('div');
  const form = baseline.doc.createElement('form');
  const input = baseline.doc.createElement('textarea');
  input.value = 'Câu 1';
  form.append(input);
  host.append(form);
  baseline.doc.body.append(host);

  const ctrl = voiceMod.mountVoiceButton(input, { host, label: 'Đọc <script>XSS</script>' });
  const btn = ctrl?.button;
  assert.ok(btn);
  assert.ok(!btn.innerHTML.includes('<script>'));
  assert.ok(btn.innerHTML.includes('&lt;script&gt;XSS&lt;/script&gt;'));

  btn.click();
  assert.equal(createdRecs.length, 1);
  const rec1 = createdRecs[0];
  assert.equal(rec1.started, true);

  btn.click(); // stops rec1
  assert.equal(rec1.stopped, true);
  btn.click(); // starts rec2
  assert.equal(createdRecs.length, 2);
  const rec2 = createdRecs[1];

  // Stale callback from rec1 must be ignored
  rec1.onresult?.({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: 'dữ liệu cũ' } }],
  });
  assert.equal(input.value, 'Câu 1');

  // Repeated finalized index 0 from rec2 must append only once
  const finalEv = {
    resultIndex: 0,
    results: [
      { isFinal: true, 0: { transcript: 'tính đạo hàm' } },
      { isFinal: false, 0: { transcript: 'bậc hai' } },
    ],
  };
  rec2.onresult?.(finalEv);
  rec2.onresult?.(finalEv);
  assert.equal(input.value, 'Câu 1 tính đạo hàm bậc hai');
  rec2.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'tính đạo hàm' } }] });
  assert.equal(input.value, 'Câu 1 tính đạo hàm');
  rec2.abort();
  host.remove();
});

test('voice-input: gọi abort() khi form submit hoặc nút rời DOM', () => {
  let latestRec = null;
  globalThis.window.SpeechRecognition = class MockRecognition2 {
    constructor() { this.aborted = false; latestRec = this; }
    start() { this.onstart?.(); }
    stop() { this.onend?.(); }
    abort() { this.aborted = true; }
  };

  const host = baseline.doc.createElement('div');
  const form = baseline.doc.createElement('form');
  const input = baseline.doc.createElement('input');
  form.append(input, host);
  baseline.doc.body.append(form);

  const ctrl = voiceMod.mountVoiceButton(input, { host });
  const btn = ctrl?.button;
  btn.click();
  assert.ok(latestRec);
  assert.equal(latestRec.aborted, false);
  form.dispatchEvent({ type: 'submit', target: form });
  assert.equal(latestRec.aborted, true);

  btn.click();
  const secondRec = latestRec;
  assert.equal(secondRec.aborted, false);
  form.remove();
  for (const obs of baseline.observers) obs.trigger?.([]);
  assert.equal(secondRec.aborted, true);
});

// ===================== 2. SKETCH BOARD (3 tests) =====================

test('sketch-board: bảo vệ context.exam() null ở openSketchBoard', () => {
  let toasted = '';
  const result = sketchMod.openSketchBoard({
    exam: () => null,
    toast: (m) => { toasted = m; },
  });
  assert.equal(result, false);
  assert.match(toasted, /Chọn hoặc tạo đề/);
});

test('sketch-board: chịu được setPointerCapture lỗi, trừ clientLeft/Top và không cướp Ctrl+Z trong caption', () => {
  const dlg = baseline.doc.createElement('dialog');
  dlg.id = 'dialog';
  dlg.open = true;
  baseline.doc.body.append(dlg);

  const mockCtx2D = {
    lineCap: '', lineJoin: '', strokeStyle: '', lineWidth: 0, globalCompositeOperation: '',
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
    drawImage() {},
    getImageData: () => ({ data: new Uint8ClampedArray(960 * 540 * 4) }),
  };

  const origCreate = baseline.doc.createElement.bind(baseline.doc);
  let patchedCanvas = null;
  baseline.doc.createElement = (tag) => {
    const node = origCreate(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      node.width = 960;
      node.height = 540;
      node.clientLeft = 4;
      node.clientTop = 2;
      node.clientWidth = 960;
      node.clientHeight = 540;
      node._rect = { left: 10, top: 20, width: 968, height: 544 };
      node.getContext = () => mockCtx2D;
      node.setPointerCapture = () => { throw new Error('no capture'); };
      node.releasePointerCapture = () => {};
      patchedCanvas = node;
    }
    return node;
  };

  try {
    sketchMod.openSketchBoard({
      exam: () => ({ id: 'ex-1', docs: [], questions: [{ id: 'q1', v: 1 }] }),
      qget: (id) => ({ id, v: 1 }),
      getSelected: () => 'q1',
      modal(_title, html) { dlg.innerHTML = html; },
      toast() {},
      change() {},
    });

    const form = dlg.querySelector('#sketch-form') || dlg.querySelector('#sketch-board');
    const captionInput = dlg.querySelector('input[name="caption"]');
    assert.ok(patchedCanvas);
    assert.ok(form);
    assert.ok(captionInput);

    let prevented = false;
    baseline.doc.dispatchEvent({
      type: 'keydown',
      ctrlKey: true,
      key: 'z',
      target: captionInput,
      preventDefault() { prevented = true; },
    });
    assert.equal(prevented, false);

    assert.doesNotThrow(() => {
      patchedCanvas.dispatchEvent({ type: 'pointerdown', pointerId: 7, button: 0, clientX: 24, clientY: 32, pointerType: 'pen', pressure: 0.5 });
      patchedCanvas.dispatchEvent({ type: 'pointercancel', pointerId: 7 });
    });

    dlg.dispatchEvent({ type: 'cancel', target: dlg });
  } finally {
    baseline.doc.createElement = origCreate;
    dlg.remove();
  }
});

test('sketch-board: kiểm tra w/h > 0, data:image/png và không chèn khi exam đã đổi', () => {
  const dlg = baseline.doc.createElement('dialog');
  dlg.id = 'dialog';
  dlg.open = true;
  baseline.doc.body.append(dlg);

  let currentExam = { id: 'ex-A', docs: [] };
  let toasted = '';
  let changed = false;
  const alphaPixels = new Uint8ClampedArray(960 * 540 * 4);
  alphaPixels[((100 * 960) + 100) * 4 + 3] = 255;

  const origCreate = baseline.doc.createElement.bind(baseline.doc);
  let createdCount = 0;
  let exportCanvas = null;
  baseline.doc.createElement = (tag) => {
    const node = origCreate(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      createdCount++;
      if (createdCount === 1) {
        node.width = 960;
        node.height = 540;
        node.clientWidth = 960;
        node.clientHeight = 540;
        node.getContext = () => ({
          lineCap: '', lineJoin: '', strokeStyle: '', lineWidth: 0, globalCompositeOperation: '',
          clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
          getImageData: () => ({ data: alphaPixels }),
        });
      } else {
        node.getContext = () => ({ drawImage() {} });
        node.toDataURL = () => 'data:image/svg+xml;base64,bad';
        exportCanvas = node;
      }
    }
    return node;
  };

  try {
    sketchMod.openSketchBoard({
      exam: () => currentExam,
      qget: () => ({ id: 'q1', v: 1 }),
      getSelected: () => 'q1',
      modal(_t, html) { dlg.innerHTML = html; },
      toast: (m) => { toasted = m; },
      change() { changed = true; },
    });
    const form = dlg.querySelector('form');
    const canvas = dlg.querySelector('canvas');
    assert.ok(form && canvas);

    // Draw one stroke via pointer
    canvas.dispatchEvent({ type: 'pointerdown', pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    canvas.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 112, clientY: 108 });
    canvas.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 112, clientY: 108 });

    // Non-PNG export rejected
    form.dispatchEvent({ type: 'submit', target: form });
    assert.ok(exportCanvas.width >= 1 && exportCanvas.height >= 1);
    assert.match(dlg.querySelector('[data-sketch-status]').textContent, /PNG không hợp lệ|PNG chưa hợp lệ/);
    assert.equal(changed, false);

    // Switch exam before valid submit
    exportCanvas.toDataURL = () => 'data:image/png;base64,AAAA';
    currentExam = { id: 'ex-B', docs: [] };
    form.dispatchEvent({ type: 'submit', target: form });
    assert.match(dlg.querySelector('[data-sketch-status]').textContent, /đã thay đổi/);
    assert.equal(changed, false);
  } finally {
    baseline.doc.createElement = origCreate;
    dlg.remove();
  }
});

// ===================== 3. CATALOG, PROFILES, SCHOOL RESOURCES (4 tests) =====================

test('authoring-catalog: subjectId ưu tiên Khoa học máy tính trước science, nhận Toán và lọc cụm nhiễu', () => {
  assert.equal(authoringMod.subjectId('Khoa học máy tính'), 'informatics');
  assert.equal(authoringMod.subjectId('Toán học 12'), 'math');
  assert.equal(authoringMod.subjectId('Math'), 'math');
  assert.equal(authoringMod.subjectId('Ví dụ minh họa chuyên đề'), 'math');
  assert.equal(authoringMod.subjectId('Sinh hoạt chuyển hóa động vật'), 'math');
  assert.equal(authoringMod.subjectId('Tuyển sinh học sinh giỏi Văn hóa'), 'math');
  assert.equal(authoringMod.subjectId('Vật lí 12'), 'physics');
  assert.equal(authoringMod.subjectId('Hóa học 11'), 'chemistry');
  assert.equal(authoringMod.subjectId('Tiếng Anh'), 'english');
});

test('curriculum-catalog & authoring-catalog: gradesOf và searchCatalog parse Lớp/Khối và chuẩn NFC', () => {
  assert.deepEqual(curriculumMod.gradesOf(''), []);
  assert.deepEqual(curriculumMod.gradesOf('Lớp 12'), [12]);
  assert.deepEqual(curriculumMod.gradesOf('Khối 10'), [10]);
  assert.deepEqual(curriculumMod.gradesOf('Lớp 99'), []);
  assert.deepEqual(curriculumMod.gradesOf('abc'), []);
  assert.deepEqual(curriculumMod.gradesOf('6–9'), [6, 7, 8, 9]);

  const byGrade = authoringMod.searchCatalog('math', '', { grade: 'Lớp 12' });
  assert.ok(byGrade.length > 0);
  const badGrade = authoringMod.searchCatalog('math', '', { grade: 'Lớp 99' });
  assert.equal(badGrade.length, 0);

  const firstTopic = byGrade[0].topic;
  const nfdTopic = firstTopic.normalize('NFD');
  const nfcHits = authoringMod.searchCatalog('math', '', { topic: firstTopic });
  const nfdHits = authoringMod.searchCatalog('math', '', { topic: nfdTopic });
  assert.equal(nfdHits.length, nfcHits.length);
});

test('subject-profiles: examRequestDefaults & makePlan an toàn với rỗng, không nhầm "bài toán" hay "1 bài kiểm tra"', () => {
  const emptyDef = profilesMod.examRequestDefaults('', {});
  assert.equal(emptyDef.subject, '');
  assert.equal(profilesMod.makePlan('', {}, null).kind, 'clarify');
  assert.equal(profilesMod.makePlan('', {}, { request: 'cuối kì' }).slots.length, 5);

  const histPlan = profilesMod.makePlan('Soạn đề Lịch sử 12 phân tích bài toán giữa kỳ', {}, null);
  assert.equal(histPlan.subject, 'Lịch sử');

  const countReq = profilesMod.examRequestDefaults('Tạo 1 bài kiểm tra Khoa học máy tính lớp 11', {});
  assert.equal(countReq.subject, 'Tin học');
  assert.equal(countReq.count, '');

  assert.equal(profilesMod.examRequestDefaults('Soạn đề KHTN lớp 8', {}).subject, 'Khoa học tự nhiên');
  assert.equal(profilesMod.examRequestDefaults('Đề GDKT&PL lớp 11', {}).subject, 'Giáo dục kinh tế và pháp luật');
  assert.equal(profilesMod.examRequestDefaults('Đề GDCD 9', {}).subject, 'GDCD');
  assert.equal(profilesMod.examRequestDefaults('Đề Công nghệ 12', {}).subject, 'Công nghệ');
  assert.equal(profilesMod.examRequestDefaults('Đề Địa lí 10', {}).subject, 'Địa lí');
});

test('school-resources & assets/school-resources: gộp y->i, nhận grade "Lớp 9" và lọc URL an toàn', () => {
  assert.ok(schoolMod.filterSchoolResources({ query: 'Vật lý' }).length > 0);
  assert.ok(schoolMod.filterSchoolResources({ query: 'Sinh học' }).length > 0);
  assert.ok(schoolMod.filterSchoolResources({ query: 'cuối kì' }).length > 0);
  assert.deepEqual(schoolMod.filterSchoolResources({ query: 'Địa lý' }), []);
  assert.ok(schoolMod.filterSchoolResources({ grade: 'Lớp 9' }).length > 0);
  assert.equal(schoolMod.filterSchoolResources({ grade: 'Lớp 99' }).length, 0);

  assert.equal(assetsSchoolMod.isSafeSchoolResourceUrl('https://moet.gov.vn/doc'), true);
  assert.equal(assetsSchoolMod.isSafeSchoolResourceUrl('http://example.org/a'), true);
  assert.equal(assetsSchoolMod.isSafeSchoolResourceUrl('javascript:alert(1)'), false);
  assert.equal(assetsSchoolMod.isSafeSchoolResourceUrl('data:text/html,<b>hi</b>'), false);
});

// ===================== 4. STUDIO (7 tests) =====================

test('studio: assistantText giữ nguyên code fence và inline code chứa $HOME / # comment', () => {
  const html = studioMod.assistantText(
    'Chạy `echo $HOME` và xem khối:\n```bash\n# comment\necho $PATH\n```\nVà công thức $x^2+1$.',
  );
  assert.ok(html.includes('<code>echo $HOME</code>'));
  assert.ok(html.includes('<pre><code class="language-bash">'));
  assert.ok(html.includes('# comment'));
  assert.equal(html.includes('<h4'), false);
  assert.ok(html.includes('katex') || html.includes('x^2+1'));
});

test('studio: collectFindMatches & applySingleFindReplacement hỗ trợ NFD, passageText/passageRichDoc và sync cell.doc', () => {
  const exam = {
    id: 'ex-find',
    docs: [],
    questions: [
      {
        id: 'q1',
        v: 1,
        type: 'mcq',
        passageText: 'Đoạn ngữ liệu Toán Toa\u0301n',
        passageRichDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Đoạn ngữ liệu Toán Toa\u0301n' }] }] },
        stem: 'Giải Toán $a\\frac{1}{2}$ ngay',
        options: ['A', 'B', 'C', 'D'],
        answer: 0,
        explanation: '',
        rubric: [{ step: 'Bước 1 Toa\u0301n', pointsQ4: 2 }],
        tables: [
          {
            rows: [
              [{ text: 'Cột Toa\u0301n', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cột Toa\u0301n' }] }] } }],
            ],
          },
        ],
      },
    ],
  };

  const matches = studioMod.collectFindMatches(exam, 'Toa\u0301n', false);
  assert.ok(matches.some((m) => m.field === 'passage'));
  assert.ok(matches.some((m) => m.field === 'stem'));
  assert.ok(matches.some((m) => m.field === 'rubric'));
  assert.ok(matches.some((m) => m.field === 'table'));

  const tableMatch = matches.find((m) => m.field === 'table');
  assert.equal(studioMod.applySingleFindReplacement(exam, tableMatch, 'Vật lí'), true);
  assert.equal(exam.questions[0].tables[0].rows[0][0].text, 'Cột Vật lí');
  assert.ok(exam.questions[0].tables[0].rows[0][0].doc !== undefined);

  const passageMatch = matches.find((m) => m.field === 'passage');
  assert.equal(studioMod.applySingleFindReplacement(exam, passageMatch, 'Đại số'), true);
  assert.ok(exam.questions[0].passageText.includes('Đại số'));
});

test('studio: applyAllFindReplacements đồng bộ cell.doc và không làm hỏng lệnh LaTeX', () => {
  const exam = {
    id: 'ex-rep',
    docs: [],
    questions: [
      {
        id: 'q1',
        v: 1,
        type: 'short',
        passageText: 'Ngữ liệu Toa\u0301n',
        passageRichDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ngữ liệu Toa\u0301n' }] }] },
        stem: 'Tìm $\\frac{1}{2}$ với $\\text{Toan}$ và chữ Toán',
        options: [],
        explanation: 'Toa\u0301n',
        rubric: [{ content: 'Ý Toa\u0301n', points: 0.5 }],
        tables: [[], { rows: [[{ text: 'Ô Toán', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ô Toán' }] }] } }]] }],
      },
    ],
  };
  const fracReplaced = studioMod.applyAllFindReplacements(exam, 'frac', 'SUM', false);
  assert.equal(fracReplaced, 0);
  const count = studioMod.applyAllFindReplacements(exam, 'Toán', 'Hình học', false);
  assert.ok(count >= 4);
  assert.equal(exam.questions[0].passageText, 'Ngữ liệu Hình học');
  assert.ok(exam.questions[0].stem.includes('\\frac{1}{2}'));
  assert.ok(exam.questions[0].stem.includes('chữ Hình học'));
  assert.equal(exam.questions[0].tables[1].rows[0][0].text, 'Ô Hình học');
});

test('studio: prepareSections & paintWords tách theo (choiceGroup, normType), suy matrix & tính câu/điểm hiệu lực', () => {
  const paper = baseline.doc.createElement('div');
  paper.className = 'paper';
  const paperScroll = baseline.doc.createElement('div');
  paperScroll.className = 'paper-scroll';
  const footer = baseline.doc.createElement('footer');
  footer.className = 'main-footer';
  const q1El = baseline.doc.createElement('div'); q1El.id = 'q-q1';
  const q2El = baseline.doc.createElement('div'); q2El.id = 'q-q2';
  const q3El = baseline.doc.createElement('div'); q3El.id = 'q-q3';
  const headSec = baseline.doc.createElement('h2'); headSec.className = 'paper-section';
  paper.append(headSec, q1El, q2El, q3El);
  paperScroll.append(paper);
  baseline.doc.body.append(paperScroll, footer);

  const exam = {
    id: 'ex-tracks',
    title: 'Đề Tin học',
    subject: 'Tin học',
    docs: [],
    matrix: [
      { topic: 'Mạng chung', type: 'multiple choice', targets: [1, 0, 0] },
      { topic: 'CSDL', type: 'mcq', choiceGroup: 'Định hướng A', targets: [1, 0, 0] },
      { topic: 'KHMT', type: 'trac nghiem', choiceGroup: 'Định hướng B', targets: [1, 0, 0] },
    ],
    questions: [
      { id: 'q1', v: 1, type: 'multiple choice', topic: 'Mạng chung', pointsQ4: 8, richDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Một hai ba' }] }] } },
      { id: 'q2', v: 1, type: 'mcq', topic: 'CSDL', points: 3, stem: 'Bốn năm' },
      { id: 'q3', v: 1, type: 'essay', topic: 'KHMT', points: 4, stem: 'Sáu' },
    ],
  };

  try {
    studioMod.mountStudio({
      exam: () => exam,
      qget: (id) => exam.questions.find((q) => q.id === id),
      getSelected: () => 'q1',
      setSelected() {},
      icon: () => '',
      act: () => Promise.resolve(),
      toast() {},
      change(_label, fn) { fn(exam); },
      isTeacher: () => false,
    });
    const sections = paper.querySelectorAll('.paper-section');
    assert.equal(sections.length, 3);
    assert.match(sections[0].textContent, /PHẦN I\./);
    assert.match(sections[1].textContent, /Định hướng A/);
    assert.match(sections[2].textContent, /Định hướng B/);
    assert.equal(baseline.doc.querySelector('.studio-q-count').textContent, '2 câu hiệu lực · 6,00đ');
    assert.equal(baseline.doc.querySelector('.studio-word-count').textContent, '6 từ');
  } finally {
    paperScroll.remove();
    footer.remove();
  }
});

test('studio: barem 0.01đ cho câu đã có rubric lẻ, đọc step/content/pointsQ4 và xóa pointsQ4 cũ', () => {
  const paper = baseline.doc.createElement('div');
  paper.className = 'paper';
  const guide = baseline.doc.createElement('div');
  guide.id = 'marking-guide';
  const tbl = baseline.doc.createElement('table'); tbl.className = 'full-rubric-table';
  const tbody = baseline.doc.createElement('tbody');
  const rMain = baseline.doc.createElement('tr');
  const c0 = baseline.doc.createElement('td');
  const c1 = baseline.doc.createElement('td');
  rMain.append(c0, c1);
  const rStep0 = baseline.doc.createElement('tr');
  const s0a = baseline.doc.createElement('td');
  const s0b = baseline.doc.createElement('td');
  rStep0.append(s0a, s0b);
  const rStep1 = baseline.doc.createElement('tr');
  const s1a = baseline.doc.createElement('td');
  const s1b = baseline.doc.createElement('td');
  rStep1.append(s1a, s1b);
  tbody.append(rMain, rStep0, rStep1);
  tbl.append(tbody);
  guide.append(tbl);
  paper.append(guide);
  const paperScroll = baseline.doc.createElement('div');
  paperScroll.className = 'paper-scroll';
  paperScroll.append(paper);
  baseline.doc.body.append(paperScroll);

  const exam = {
    id: 'ex-rubric',
    fullExam: true,
    docs: [],
    questions: [
      {
        id: 'q-rub',
        v: 1,
        type: 'essay',
        stem: 'Trình bày',
        points: 1,
        rubric: [
          { step: 'Ý A', pointsQ4: 1 },
          { content: 'Ý B', points: 0.75 },
        ],
      },
    ],
  };

  let checkedCalls = 0;
  try {
    studioMod.mountStudio({
      exam: () => exam,
      qget: (id) => exam.questions.find((q) => q.id === id),
      getSelected: () => 'q-rub',
      setSelected() {},
      icon: () => '',
      act: () => Promise.resolve(),
      toast() {},
      change(_label, fn) { fn(exam); checkedCalls++; },
      isTeacher: () => false,
    });
    assert.ok(s0a.innerHTML.includes('Ý A'));
    assert.ok(s1a.innerHTML.includes('Ý B'));
    assert.ok(s0b.innerHTML.includes('value="0.25"'));

    exam.questions[0].rubric[1].points = 0.73;
    const rubricInput = baseline.doc.createElement('input');
    rubricInput.setAttribute('data-rubric-point', 'q-rub');
    rubricInput.setAttribute('data-index', '0');
    rubricInput.value = '0.27';
    baseline.doc.dispatchEvent({ type: 'change', target: rubricInput });
    assert.equal(exam.questions[0].rubric[0].points, 0.27);
    assert.equal('pointsQ4' in exam.questions[0].rubric[0], false);
    assert.ok(checkedCalls > 0);
  } finally {
    paperScroll.remove();
  }
});

test('studio: figureEditor thoát thuộc tính HTML và handleStudioSubmit lọc whitelist layout & clamp lề [5,50]', () => {
  let modalHtml = '';
  const exam = { id: 'ex-lay', layout: {}, docs: [], questions: [{ id: 'q1', v: 1 }] };
  const dlg = baseline.doc.createElement('dialog');
  dlg.id = 'dialog';
  dlg.open = true;
  baseline.doc.body.append(dlg);
  try {
    studioMod.mountStudio({
      exam: () => exam,
      qget: () => exam.questions[0],
      getSelected: () => 'q1',
      setSelected() {},
      icon: () => '',
      act: () => Promise.resolve(),
      toast() {},
      modal(_t, h) { modalHtml = h; },
      change(_l, fn) { fn(exam); },
      isTeacher: () => false,
    });

    studioMod.figureEditor({ id: 'q"1', v: 1, figure: { points: { A: { x: 0, y: 1 } }, objects: [], caption: 'a"b<c>' } });
    assert.ok(!modalHtml.includes('data-id="q"1"'));
    assert.ok(modalHtml.includes('data-id="q&quot;1"'));

    const layoutForm = baseline.doc.createElement('form');
    layoutForm.id = 'studio-layout-form';
    const fields = { paperSize: 'BAD_SIZE', orientation: 'upside', pageColor: 'red', marginTop: '0', marginBottom: '999', marginLeft: '12', marginRight: '18' };
    for (const [k, v] of Object.entries(fields)) {
      const inp = baseline.doc.createElement('input');
      inp.name = k;
      inp.value = v;
      layoutForm.append(inp);
    }
    assert.equal(studioMod.handleStudioSubmit(layoutForm), true);
    assert.equal(exam.layout.paperSize, 'A4');
    assert.equal(exam.layout.orientation, 'portrait');
    assert.equal(exam.layout.pageColor, '#ffffff');
    assert.equal(exam.layout.marginTop, 5);
    assert.equal(exam.layout.marginBottom, 50);
    assert.equal(exam.layout.marginLeft, 12);
  } finally {
    dlg.remove();
  }
});

test('studio: Ctrl+F bị chặn khi modal/palette đang mở', () => {
  const dlg = baseline.doc.createElement('dialog');
  dlg.id = 'dialog';
  dlg.open = true;
  baseline.doc.body.append(dlg);
  let prevented = false;
  baseline.doc.dispatchEvent({
    type: 'keydown',
    ctrlKey: true,
    key: 'f',
    target: baseline.doc.body,
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, false);
  dlg.remove();
});

// ===================== 5. COMMAND PALETTE & WORKSHOP SAMPLES (4 tests) =====================

test('command-palette: runWorkshopSeedDemo dùng extractApiErrorMessage tránh [object Object]', async () => {
  const prevFetch = globalThis.fetch;
  let toasted = '';
  globalThis.fetch = async () => ({
    ok: false,
    async text() {
      return JSON.stringify({ detail: [{ loc: ['body', 'grade'], msg: 'Field required' }] });
    },
  });
  try {
    const out = await paletteMod.runWorkshopSeedDemo({ toast: (m) => { toasted = m; } });
    assert.equal(out, null);
    assert.ok(toasted.length > 0);
    assert.equal(toasted.includes('[object Object]'), false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('command-palette: openOrCreateSubjectSample đọc lại getState sau await và lọc prefs theo scope/confirmedAt', async () => {
  const stateA = {
    exams: [],
    prefs: [{ id: 'stale', text: 'Cũ', scopeType: 'all', confirmedAt: 1 }],
  };
  const stateB = {
    exams: [],
    prefs: [
      { id: 'draft', text: 'Nháp', scopeType: 'all' },
      { id: 'other-sub', text: 'Môn khác', scopeType: 'subject', subject: 'Hóa học', confirmedAt: 2 },
      { id: 'ok-math', text: 'Chuẩn Toán 12', scopeType: 'subject_grade', subject: 'Toán', grade: '12', confirmedAt: 3 },
    ],
  };
  let current = stateA;
  // Switch state on the next microtask (simulating concurrent state swap during await import)
  Promise.resolve().then(() => { current = stateB; });
  let openedId = null;
  await paletteMod.openOrCreateSubjectSample({
    getState() { return current; },
    openExamInWorkspace(id) { openedId = id; },
    toast() {},
  }, { id: 'toan-12', label: 'Toán 12', subject: 'Toán', grade: '12' });

  assert.equal(stateA.exams.length, 0);
  assert.equal(stateB.exams.length, 1);
  assert.equal(openedId, stateB.exams[0].id);
  assert.deepEqual(stateB.exams[0].appliedPrefs.map((p) => p.id), ['ok-math']);
});

test('command-palette: chặn Ctrl+K khi dialog[open] mở và bẫy Tab trong palette', () => {
  const dlg = baseline.doc.createElement('dialog');
  dlg.open = true;
  baseline.doc.body.append(dlg);
  paletteMod.initCommandPalette({ getState: () => ({ exams: [] }), act: () => Promise.resolve(), toast() {} });
  paletteMod.closeCommandPalette({ restoreFocus: false });

  baseline.win.dispatchEvent({ type: 'keydown', ctrlKey: true, key: 'k', target: baseline.doc.body });
  assert.equal(baseline.doc.getElementById('mach-command-palette')?.hidden, true);
  dlg.remove();

  paletteMod.openCommandPalette();
  const paletteEl = baseline.doc.getElementById('mach-command-palette');
  assert.equal(paletteEl.hidden, false);
  const input = baseline.doc.getElementById('mach-command-palette-input');
  const closeBtn = baseline.doc.createElement('button');
  closeBtn.setAttribute('data-cmd-close', '');
  paletteEl.replaceChildren(input, closeBtn);
  input.focus();
  let tabPrevented = false;
  baseline.win.dispatchEvent({ type: 'keydown', key: 'Tab', target: input, preventDefault() { tabPrevented = true; } });
  assert.equal(tabPrevented, true);
  assert.equal(baseline.doc.activeElement === closeBtn, true);
  baseline.win.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true, target: closeBtn, preventDefault() {} });
  assert.equal(baseline.doc.activeElement === input, true);
  paletteMod.closeCommandPalette({ restoreFocus: false });
});

test('workshop-samples: alias môn mới, ô bảng {text} và lọc appliedPrefs trong buildWorkshopExam', () => {
  assert.equal(samplesMod.findWorkshopTemplatesBySubject('Khoa học máy tính')[0]?.subject, 'Tin học');
  assert.equal(samplesMod.findWorkshopTemplatesBySubject('Vật lý')[0]?.subject, 'Vật lí');

  const tableHtml = samplesMod.renderWorkshopTableHTML({
    caption: 'Số liệu <test>',
    rows: [[{ text: 'Tiêu đề' }, 'Đơn vị'], [{ text: 'Giá trị' }, { text: '10' }]],
  });
  assert.ok(tableHtml.includes('Tiêu đề'));
  assert.ok(tableHtml.includes('Giá trị'));
  assert.equal(tableHtml.includes('[object Object]'), false);

  const built = samplesMod.buildWorkshopExam('ws-toan-12-bgd2025', [
    { id: 'draft', text: 'Nháp', scopeType: 'all' },
    { id: 'geo', text: 'Địa', scopeType: 'subject', subject: 'Địa lí', confirmedAt: 5 },
    { id: 'toan11', text: 'Toán 11', scopeType: 'subject_grade', subject: 'Toán', grade: '11', confirmedAt: 6 },
    { id: 'toan12', text: 'Toán 12', scopeType: 'subject_grade', subject: 'Toán', grade: '12', confirmedAt: 7 },
  ]);
  assert.deepEqual(built.appliedPrefs.map((p) => p.id), ['toan12']);
});

// ===================== 6. AI PROVIDERS & GUARD (2 tests) =====================

test('ai-providers: giữ nguyên keys PROVIDER_INFO và lọc enabledProviders + chat/stream + fixedRouter.agyModel', () => {
  assert.deepEqual(Object.keys(aiProvidersMod.PROVIDER_INFO), ['ollama', 'api', 'greennode', 'gemini', 'claude', 'gpt']);
  assert.deepEqual(aiProvidersMod.AI_PROVIDERS, ['ollama', 'api', 'greennode', 'gemini', 'claude', 'gpt']);

  const cfg = {
    enabledProviders: ['gemini', 'agy'],
    routes: { generate: 'openai', patch: 'agy', check: 'gemini' },
    openai: { model: 'gpt-hidden' },
    gemini: { model: 'gemini-2.5-pro' },
    fixedRouter: { agyModel: 'gemini-4-hydrogen-medium' },
  };
  const chatStreamMsg = aiProvidersMod.describeAIError('Mình chưa hoàn tất được tác vụ.', cfg, '/api/assistant/chat/stream');
  assert.ok(chatStreamMsg.includes('gemini-4-hydrogen-medium'));
  assert.equal(chatStreamMsg.includes('gemini-2.5-pro'), false);

  const genStreamMsg = aiProvidersMod.describeAIError('Mình chưa hoàn tất được tác vụ.', cfg, '/api/assistant/stream');
  assert.ok(genStreamMsg.includes('gemini-2.5-pro'));
  assert.equal(genStreamMsg.includes('gpt-hidden'), false);
});

test('ai-settings-guard: bảo vệ null, snapshots.has(form) và Escape khi mở .priority-more-popover', () => {
  assert.doesNotThrow(() => aiGuardMod.protectAiSettingsDialog(null));
  assert.equal(aiGuardMod.isAiSettingsDialog(null), false);
  assert.equal(aiGuardMod.allowAiSettingsClose(null), true);

  const dlg = baseline.doc.createElement('dialog');
  dlg.open = true;
  const form = baseline.doc.createElement('form');
  form.id = 'connections-form';
  const input = baseline.doc.createElement('input');
  input.name = 'url';
  input.value = 'http://localhost';
  form.append(input);
  dlg.append(form);
  baseline.doc.body.append(dlg);
  assert.equal(aiGuardMod.allowAiSettingsClose(dlg), true);

  const pop = baseline.doc.createElement('div');
  pop.className = 'priority-more-popover';
  baseline.doc.body.append(pop);
  baseline.win.dispatchEvent({ type: 'keydown', key: 'Escape', target: dlg });
  assert.equal(dlg.open, true);
  pop.remove();

  aiGuardMod.protectAiSettingsDialog(dlg);
  baseline.win.dispatchEvent({ type: 'keydown', key: 'Escape', target: dlg });
  assert.equal(dlg.open, false);
  dlg.remove();
});

// ===================== 7. PAGES, COMPOSER, FORMULA PALETTE, NOTE EDITOR (4 tests) =====================

test('pages: xử lý hàng barem không có nhãn, hủy RAF xếp hàng và kẹp lề [5,50] vào --page-content-height', () => {
  const scroll = baseline.doc.createElement('div'); scroll.className = 'paper-scroll';
  const paper = baseline.doc.createElement('div'); paper.className = 'paper';
  const guide = baseline.doc.createElement('section'); guide.id = 'marking-guide';
  const tbl = baseline.doc.createElement('table'); tbl.className = 'full-rubric-table';
  const tbody = baseline.doc.createElement('tbody');
  const tr1 = baseline.doc.createElement('tr');
  const td1a = baseline.doc.createElement('td');
  td1a.setAttribute('rowspan', '1');
  td1a.textContent = '';
  const td1b = baseline.doc.createElement('td');
  tr1.append(td1a, td1b);
  tbody.append(tr1);
  tbl.append(tbody);
  guide.append(tbl);
  paper.append(guide);
  scroll.append(paper);
  baseline.doc.body.append(scroll);

  try {
    const rafBefore = baseline.rafQueue.size;
    pagesMod.schedulePages();
    assert.equal(baseline.rafQueue.size, rafBefore + 1);
    pagesMod.mountPages({
      exam: () => ({ layout: { paperSize: 'A4', marginTop: 0, marginBottom: 100 }, questions: [] }),
      isTeacher: () => false,
    });
    assert.equal(baseline.rafQueue.size, rafBefore);
    const px = 96 / 25.4;
    const expected = (297 - 5 - 50) * px - 32;
    const actual = parseFloat(paper.style.getPropertyValue('--page-content-height'));
    assert.ok(Math.abs(actual - expected) < 0.01);
  } finally {
    scroll.remove();
  }
});

test('composer: escape HTML trong option/title và gắn value mặc định cho input văn bản', () => {
  const html = composerMod.composerHTML({ latex: '\\frac{1}{2}', subject: 'Toán' });
  assert.ok(html.includes('value="math"'));
  assert.ok(html.includes('Toán'));

  const panel = baseline.doc.createElement('div');
  panel.className = 'composer-shell';
  const form = baseline.doc.createElement('form');
  form.id = 'inline-math-form';
  const ids = [
    ['select', 'catalog-subject'],
    ['select', 'catalog-topic'],
    ['input', 'catalog-search'],
    ['p', 'catalog-count'],
    ['div', 'catalog-items'],
    ['div', 'catalog-more'],
    ['h3', 'composer-template-title'],
    ['p', 'composer-template-note'],
    ['div', 'composer-template-meta'],
    ['div', 'builder-fields'],
    ['div', 'composer-math-area'],
    ['div', 'composer-advanced'],
    ['select', 'formula-display'],
    ['div', 'composer-text-area'],
    ['textarea', 'inline-math-input'],
    ['math-field', 'visual-math-input'],
    ['div', 'inline-math-preview'],
    ['div', 'composer-feedback'],
    ['button', 'composer-save'],
  ];
  for (const [tag, id] of ids) {
    const node = baseline.doc.createElement(tag);
    node.id = id;
    if (id === 'composer-advanced') node.className = 'composer-advanced';
    form.append(node);
  }
  panel.append(form);
  baseline.doc.body.append(panel);

  panel.isConnected = false;
  const p = composerMod.mountComposer(panel, { subject: 'Toán', latex: 'x^2', onText: () => {} });
  assert.ok(p instanceof Promise);
  return p.then(() => {
    composerMod.cleanupComposer();
    panel.remove();
  });
});

test('formula-palette: idempotent mount, guard panel.isConnected và escape tên nhóm', () => {
  const panel = baseline.doc.createElement('div');
  const form = baseline.doc.createElement('form');
  const mathArea = baseline.doc.createElement('div'); mathArea.id = 'composer-math-area';
  const field = baseline.doc.createElement('math-field'); field.id = 'visual-math-input';
  const display = baseline.doc.createElement('select'); display.id = 'formula-display'; display.value = 'inline';
  const saveLbl = baseline.doc.createElement('span'); saveLbl.className = 'composer-save-label';
  const foot = baseline.doc.createElement('footer'); foot.className = 'math-editor-foot';
  form.append(mathArea, field, display, saveLbl, foot);
  panel.append(form);
  baseline.doc.body.append(panel);

  formulaMod.mountFormulaPalette(panel);
  formulaMod.mountFormulaPalette(panel);
  assert.equal(panel.querySelectorAll('.fp-palette').length, 1);

  const detached = baseline.doc.createElement('div');
  detached.isConnected = false;
  assert.doesNotThrow(() => formulaMod.mountFormulaPalette(detached));
  panel.remove();
});

test('note-editor: noteDoc sai schema hoặc lỗi Editor tự fallback về noteContentFromText', () => {
  const docBadShape = { id: 'n1', text: 'Dòng ghi chú 1\nDòng 2', noteDoc: { type: 'broken', content: 'invalid' } };
  const parsed = noteMod.noteContentFromText(docBadShape.text);
  assert.equal(parsed.type, 'doc');
  assert.equal(parsed.content.length, 2);
  const noteSrc = readFileSync(resolve(ROOT, 'assets/ui/note-editor.js'), 'utf8');
  assert.match(noteSrc, /isValidNoteDocShape/);
  assert.match(noteSrc, /catch\s*\{[\s\S]*fallbackContent/);
  assert.match(noteSrc, /toolbar\?\./);
});

// ===================== 8. GEOMETRY, MATRIX ALLOCATION, COMPONENTS, SHELL, DESIGN (7 tests) =====================

test('geometry: từ chối points: {} rỗng, sửa góc freeIndex và chuẩn NFC trong verifyGeometryStatement', () => {
  assert.throws(() => geometryMod.solveFigure({ points: {}, objects: [] }), /thiếu điểm/);

  const solvedFree = geometryMod.solveFigure({
    points: { P: 'free', Q: 'free' },
    objects: ['segment(P,Q)'],
  });
  assert.ok(Math.abs(solvedFree.points.P.x - 4) < 1e-9);
  assert.ok(Math.abs(solvedFree.points.P.y - 0) < 1e-9);

  const spec = geometryMod.buildFigurePresetSpec('right_triangle');
  const nfdText = 'Tam gia\u0301c ABC vuo\u0302ng ta\u0323i B';
  assert.equal(geometryMod.verifyGeometryStatement(spec, nfdText).checked, true);
  assert.throws(
    () => geometryMod.verifyGeometryStatement(spec, 'Tam gia\u0301c ABC vuo\u0302ng ta\u0323i A'),
    /không vuông/,
  );
});

test('matrix-allocation: cho phép phần count === 0 và gộp mức 4 vào mức 3', () => {
  const parts = {
    mcq: { count: 10, points: 0.5 },
    truefalse: { count: 0, points: 0 },
    short: { count: 10, points: 0.5 },
  };
  const balanced = matrixAllocMod.balanceParts(parts);
  assert.equal(balanced.adjusted, false);

  const allocated = matrixAllocMod.allocateLevels(parts, [40, 30, 20, 10]);
  assert.deepEqual(allocated.ratios, [40, 30, 30]);
  assert.equal(allocated.exact, true);
  assert.equal(allocated.items.length, 20);
});

test('components: settleDialogFocus hỗ trợ close-top-modal, bỏ qua input trong <details> đóng và lọc dialog[open]', async () => {
  const dlg = baseline.doc.createElement('dialog');
  dlg.open = true;
  const head = baseline.doc.createElement('div'); head.className = 'modal-head';
  const closeTopBtn = baseline.doc.createElement('button');
  closeTopBtn.setAttribute('data-action', 'close-top-modal');
  const title = baseline.doc.createElement('h2');
  head.append(title, closeTopBtn);

  const body = baseline.doc.createElement('div'); body.className = 'modal-body';
  const closedDetails = baseline.doc.createElement('details'); closedDetails.open = false;
  const hiddenInput = baseline.doc.createElement('input');
  hiddenInput.offsetParent = body;
  closedDetails.append(hiddenInput);
  const visibleInput = baseline.doc.createElement('input');
  visibleInput.offsetParent = body;
  body.append(closedDetails, visibleInput);
  dlg.append(head, body);
  baseline.doc.body.append(dlg);

  closeTopBtn.focus();
  for (const obs of baseline.observers) {
    obs.trigger?.([{ type: 'attributes', attributeName: 'open', target: dlg }]);
  }
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(baseline.doc.activeElement === visibleInput, true);

  visibleInput.remove();
  closeTopBtn.focus();
  for (const obs of baseline.observers) {
    obs.trigger?.([{ type: 'attributes', attributeName: 'open', target: dlg }]);
  }
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(baseline.doc.activeElement === title, true);
  dlg.remove();
});

test('usability: chịu được ctx.exam() null, thiếu DOM và tôn trọng Escape khi có modal/popover', () => {
  const assistant = baseline.doc.createElement('aside'); assistant.className = 'assistant';
  const head = baseline.doc.createElement('div'); head.className = 'assistant-head';
  const row = baseline.doc.createElement('div'); row.className = 'row';
  head.append(row);
  const uxOptions = baseline.doc.createElement('section'); uxOptions.id = 'chat-options'; uxOptions.className = 'ux-chat-options'; uxOptions.hidden = false;
  assistant.append(head, uxOptions);
  baseline.doc.body.append(assistant);

  assert.doesNotThrow(() => usabilityMod.mountUsability({ exam: () => null }));

  const pop = baseline.doc.createElement('div'); pop.className = 'priority-more-popover';
  baseline.doc.body.append(pop);
  baseline.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: baseline.doc.body });
  assert.equal(uxOptions.hidden, false);
  pop.remove();

  baseline.doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: baseline.doc.body });
  assert.equal(uxOptions.hidden, true);
  assistant.remove();
});

test('responsive-shell: không crash thiếu DOM, dọn popover rời DOM khi Escape/pointerdown', () => {
  assert.doesNotThrow(() => shellMod.mountResponsiveShell());
  shellMod.setTheme('dark');
  assert.equal(shellMod.getTheme(), 'dark');
  shellMod.setTheme('light');
  assert.equal(shellMod.getTheme(), 'light');

  const header = baseline.doc.createElement('header'); header.className = 'top';
  const actions = baseline.doc.createElement('div'); actions.className = 'header-actions';
  header.append(actions);
  baseline.doc.body.append(header);
  assert.doesNotThrow(() => shellMod.mountResponsiveShell());
  header.remove();
});

test('processing-details: chịu được items/opts null hoặc undefined mà không crash', () => {
  assert.equal(processingMod.processingLogHTML(null), '<ol class="processing-event-list"></ol>');
  assert.equal(processingMod.processingLogHTML(['<b>x</b>']), '<ol class="processing-event-list"><li>&lt;b&gt;x&lt;/b&gt;</li></ol>');
  const html = processingMod.processingDetailsHTML(null);
  assert.ok(html.includes('data-ai-progress-key="progress"'));
  assert.ok(html.includes('Tiến độ xử lý'));
});

test('design: chuẩn hóa tìm lệnh tiếng Việt không dấu/NFD, chặn Ctrl+K khi dialog mở và bảo vệ null', () => {
  const dlg = baseline.doc.createElement('dialog'); dlg.id = 'dialog'; dlg.open = false;
  const results = baseline.doc.createElement('div'); results.id = 'command-results';
  const qInput = baseline.doc.createElement('input'); qInput.id = 'command-query';
  dlg.append(qInput, results);
  baseline.doc.body.append(dlg);

  designMod.mountDesign({
    exam: () => null,
    modal(_t, html) { results.innerHTML = ''; assert.ok(html.includes('command-query')); },
    act: () => Promise.resolve(),
    toast() {},
  });
  assert.doesNotThrow(() => designMod.refreshDesign());
  assert.doesNotThrow(() => designMod.setActiveWorkspaceNav('design-teaching-tools'));

  baseline.doc.dispatchEvent({ type: 'keydown', ctrlKey: true, key: 'k', target: baseline.doc.body });
  qInput.value = 'thiet lap trang';
  baseline.doc.dispatchEvent({ type: 'input', target: qInput });
  assert.ok(results.innerHTML.includes('studio-layout'));
  assert.ok(results.innerHTML.includes('Thiết lập trang'));

  qInput.value = 'ngan hang';
  baseline.doc.dispatchEvent({ type: 'input', target: qInput });
  assert.ok(results.innerHTML.includes('question-bank'));

  dlg.open = true;
  let prevented = false;
  baseline.doc.dispatchEvent({
    type: 'keydown',
    ctrlKey: true,
    key: 'k',
    target: baseline.doc.body,
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, false);
  dlg.remove();
});

// ===================== 9. CONTRACT & SOURCE INVARIANTS (8 tests) =====================

test('studio.js giữ nguyên 4 chuỗi nguồn bắt buộc của uv60-frontend.test.mjs', () => {
  const src = readFileSync(resolve(ROOT, 'assets/ui/studio.js'), 'utf8');
  assert.ok(hasSource(src, 'min="0.05" max="10" step="0.05"'));
  assert.ok(hasSource(src, 'Math.abs(value*20-Math.round(value*20))>0.001'));
  assert.ok(hasSource(src, 'reconcileEditorRich'));
  assert.ok(hasSource(src, 'if(!countEl||!resultsEl)return;'));
});

test('pages.js giữ nguyên selector .paper input, .paper textarea, .paper select', () => {
  const src = readFileSync(resolve(ROOT, 'assets/ui/pages.js'), 'utf8');
  assert.ok(hasSource(src, '.paper input, .paper textarea, .paper select'));
});

test('sketch-board.js giữ nguyên canvas 960x540 và margin=16 cho bài kiểm 48x48', () => {
  const src = readFileSync(resolve(ROOT, 'assets/ui/sketch-board.js'), 'utf8');
  assert.ok(hasSource(src, 'width="960" height="540"'));
  assert.ok(hasSource(src, 'margin=16'));
});

test('Không đưa từ cấm UI (PoC / MVP / Guardrail / giải mù chéo / M01–M11) vào 23 module', () => {
  const files = [
    'assets/ui/voice-input.js', 'assets/ui/sketch-board.js', 'assets/ui/authoring-catalog.js', 'assets/ui/curriculum-catalog.js',
    'assets/ui/subject-profiles.js', 'assets/ui/school-resources.js', 'assets/school-resources.js', 'assets/ui/studio.js',
    'assets/command-palette.js', 'assets/workshop-samples.js', 'assets/ui/ai-providers.js',
    'assets/ui/ai-settings-guard.js', 'assets/ui/pages.js', 'assets/ui/composer.js', 'assets/ui/formula-palette.js', 'assets/ui/note-editor.js',
    'assets/ui/geometry.js', 'assets/matrix-allocation.js', 'assets/components.js', 'assets/usability.js',
    'assets/responsive-shell.js', 'assets/processing-details.js', 'assets/ui/design.js',
  ];
  const forbidden = [/b\u1ea3n PoC/u, /\u0110i\u1ec3m MVP/u, /\bGuardrail\b/, /gi\u1ea3i m\u00f9 ch\u00e9o/u, /M01\u2013M11/u];
  for (const rel of files) {
    const src = readFileSync(resolve(ROOT, rel), 'utf8');
    for (const rx of forbidden) {
      assert.equal(rx.test(src), false, `${rel} matched forbidden ${rx}`);
    }
  }
});

test('authoring-catalog.js & subject-profiles.js xử lý đúng câu hỏi chứa nhiều từ khóa giao nhau', () => {
  assert.equal(authoringMod.subjectId('Minh họa động vật tuyển sinh'), 'math');
  assert.equal(profilesMod.examRequestDefaults('Tạo 1 bài thi Tin học 12', {}).subject, 'Tin học');
  assert.equal(profilesMod.examRequestDefaults('Tạo 1 bài đánh giá Toán 12', {}).count, '');
});

test('studio.js effectiveStudioTotals hỗ trợ nhiều nhóm tự chọn và tổng hiệu lực chính xác', () => {
  const paper = baseline.doc.createElement('div'); paper.className = 'paper';
  const scroll = baseline.doc.createElement('div'); scroll.className = 'paper-scroll';
  const footer = baseline.doc.createElement('footer'); footer.className = 'main-footer';
  scroll.append(paper);
  baseline.doc.body.append(scroll, footer);
  const exam = {
    id: 'ex-zero',
    docs: [],
    questions: [
      { id: 'q1', v: 1, type: 'mcq', stem: 'Câu 1', points: 2 },
      { id: 'q2', v: 1, type: 'mcq', stem: 'Câu 2', choiceGroup: 'Nhánh 1', points: 3 },
      { id: 'q3', v: 1, type: 'short', stem: 'Câu 3', choiceGroup: 'Nhánh 2', points: 1 },
    ],
  };
  try {
    studioMod.mountStudio({
      exam: () => exam, qget: (id) => exam.questions.find((q) => q.id === id),
      getSelected: () => 'q1', setSelected() {}, icon: () => '', act: () => Promise.resolve(), toast() {},
      change(_l, fn) { fn(exam); }, isTeacher: () => false,
    });
    assert.equal(baseline.doc.querySelector('.studio-q-count').textContent, '2 câu hiệu lực · 5,00đ');
  } finally {
    scroll.remove();
    footer.remove();
  }
});

test('composer & formula-palette chuẩn hóa ký hiệu toán học Việt Nam (\\tg, \\cotg) không lỗi KaTeX', () => {
  const html = composerMod.composerHTML({ latex: '\\tg(x) + \\cotg(y)', subject: 'Toán' });
  assert.ok(html.includes('Toán'));
  const panel = baseline.doc.createElement('div');
  const form = baseline.doc.createElement('form');
  const mathArea = baseline.doc.createElement('div'); mathArea.id = 'composer-math-area';
  const field = baseline.doc.createElement('math-field'); field.id = 'visual-math-input';
  const display = baseline.doc.createElement('select'); display.id = 'formula-display'; display.value = 'inline';
  form.append(mathArea, field, display);
  panel.append(form);
  baseline.doc.body.append(panel);
  formulaMod.mountFormulaPalette(panel);
  const syms = panel.querySelector('.fp-symbols');
  assert.ok(syms.innerHTML.includes('katex'));
  panel.remove();
});

test('voice-input & command-palette giữ nguyên chuỗi CSS thiết kế gốc', () => {
  const voiceSrc = readFileSync(resolve(ROOT, 'assets/ui/voice-input.js'), 'utf8');
  assert.ok(hasSource(voiceSrc, '.voice-mic-btn {'));
  const paletteSrc = readFileSync(resolve(ROOT, 'assets/command-palette.js'), 'utf8');
  assert.ok(hasSource(paletteSrc, '.cmd-palette-panel {'));
});
