// Bộ chạy tối giản cho các file .dc.html của bản thiết kế: dựng trang thật trong trình duyệt.
// Hỗ trợ {{đường.dẫn}}, <sc-for>, <sc-if>, <dc-import>, sự kiện onClick/onChange và link giữa các trang.
(() => {
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  const WHOLE = /^\{\{\s*([^}]+?)\s*\}\}$/;
  const files = new Map();
  const roots = new Map();
  let current = null;
  // Giữ trạng thái của thành phần con (ví dụ thanh điều hướng) giữa các lần vẽ lại
  const childInstances = new Map();
  let childCounter = new Map();
  let pending = false;

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch) { this.state = Object.assign({}, this.state, patch); schedule(); }
    forceUpdate() { schedule(); }
  }

  function schedule() {
    if (pending) return;
    pending = true;
    queueMicrotask(() => { pending = false; render(); });
  }

  function lookup(path, scope) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    let v = scope;
    for (const key of path.split('.')) { if (v == null) return undefined; v = v[key]; }
    return v;
  }
  const text = (v) => (v == null ? '' : String(v));
  const interp = (s, scope) => s.replace(HOLE, (_, p) => text(lookup(p, scope)));

  async function load(name) {
    if (files.has(name)) return files.get(name);
    const res = await fetch(name + '.dc.html');
    if (!res.ok) throw new Error('Không tải được ' + name);
    let src = await res.text();
    // <sc-for>/<sc-if> thành <template> để trình phân tích HTML giữ đúng chỗ (kể cả trong <select>, <table>)
    src = src.replace(/<sc-(for|if)\b/g, '<template data-sc="$1"').replace(/<\/sc-(for|if)>/g, '</template>');
    src = src.replace(/<dc-import\b([^>]*)><\/dc-import>/g, '<template data-sc="import"$1></template>');
    const doc = new DOMParser().parseFromString(src, 'text/html');
    const style = [...doc.querySelectorAll('helmet style')].map((s) => s.textContent).join('\n');
    doc.querySelectorAll('helmet').forEach((h) => h.remove());
    const tpl = doc.querySelector('x-dc');
    const script = doc.querySelector('script[data-dc-script]');
    const Comp = new Function('DCLogic', script.textContent + '\nreturn Component;')(DCLogic);
    const entry = { name, tpl, Comp, style, title: doc.title };
    files.set(name, entry);
    // tải trước các thành phần con
    for (const t of tpl.querySelectorAll('template')) await preload(t);
    return entry;
  }
  async function preload(t) {
    if (t.dataset.sc === 'import') await load(t.getAttribute('name'));
    for (const inner of t.content.querySelectorAll('template')) await preload(inner);
  }

  function useStyle(entry) {
    const id = 'dc-style-' + entry.name;
    if (document.getElementById(id)) return;
    const el = document.createElement('style');
    el.id = id;
    el.textContent = entry.style;
    document.head.appendChild(el);
  }

  function renderComponent(entry, props, instance) {
    useStyle(entry);
    const inst = instance || new entry.Comp(props);
    inst.props = props;
    const vals = inst.renderVals ? inst.renderVals() : {};
    return renderChildren(entry.tpl.childNodes, vals);
  }

  function renderChildren(nodes, scope) {
    const out = [];
    for (const n of nodes) out.push(...renderNode(n, scope));
    return out;
  }

  function renderNode(n, scope) {
    if (n.nodeType === 3) return [document.createTextNode(interp(n.textContent, scope))];
    if (n.nodeType !== 1) return [];
    if (n.tagName === 'TEMPLATE' && n.dataset.sc) {
      const kind = n.dataset.sc;
      if (kind === 'if') {
        const m = (n.getAttribute('value') || '').match(WHOLE);
        return m && lookup(m[1], scope) ? renderChildren(n.content.childNodes, scope) : [];
      }
      if (kind === 'for') {
        const m = (n.getAttribute('list') || '').match(WHOLE);
        const list = (m && lookup(m[1], scope)) || [];
        const as = n.getAttribute('as') || 'item';
        const out = [];
        list.forEach((item, i) => {
          const s = Object.create(scope);
          s[as] = item;
          s.$index = i;
          out.push(...renderChildren(n.content.childNodes, s));
        });
        return out;
      }
      if (kind === 'import') {
        const props = {};
        for (const a of n.attributes) {
          if (['data-sc', 'name'].includes(a.name) || a.name.startsWith('hint-')) continue;
          const key = a.name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          const m = a.value.match(WHOLE);
          props[key] = m ? lookup(m[1], scope) : interp(a.value, scope);
        }
        const cname = n.getAttribute('name');
        const idx = (childCounter.get(cname) || 0) + 1;
        childCounter.set(cname, idx);
        const key = current.name + '/' + cname + '#' + idx;
        const entry = files.get(cname);
        if (!childInstances.has(key)) childInstances.set(key, new entry.Comp(props));
        return renderComponent(entry, props, childInstances.get(key));
      }
    }
    const el = n.namespaceURI === 'http://www.w3.org/1999/xhtml'
      ? document.createElement(n.tagName.toLowerCase())
      : document.createElementNS(n.namespaceURI, n.tagName);
    for (const a of n.attributes) {
      const whole = a.value.match(WHOLE);
      if (a.name.startsWith('on') && whole) {
        const fn = lookup(whole[1], scope);
        if (typeof fn === 'function') el.addEventListener(a.name.slice(2), (e) => fn(e));
        continue;
      }
      if (whole && ['checked', 'selected', 'disabled', 'readonly'].includes(a.name)) {
        if (lookup(whole[1], scope)) el.setAttribute(a.name, '');
        if (a.name === 'checked') el.checked = !!lookup(whole[1], scope);
        continue;
      }
      el.setAttribute(a.name, whole ? text(lookup(whole[1], scope)) : interp(a.value, scope));
    }
    const kids = n.tagName === 'TEMPLATE' ? n.content.childNodes : n.childNodes;
    for (const c of renderChildren(kids, scope)) el.appendChild(c);
    // <select value="..."> chọn đúng mục sau khi đã có các <option>
    if (el.tagName === 'SELECT' && el.hasAttribute('value')) el.value = el.getAttribute('value');
    return [el];
  }

  function render() {
    if (!current) return;
    const app = document.getElementById('app');
    const y = window.scrollY;
    if (!roots.has(current.name)) roots.set(current.name, new current.Comp({}));
    // Giữ ô đang gõ và vị trí con trỏ qua mỗi lần vẽ lại
    const fields = () => [...app.querySelectorAll('input, textarea, select')];
    const active = document.activeElement;
    const idx = app.contains(active) ? fields().indexOf(active) : -1;
    const sel = idx >= 0 && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    childCounter = new Map();
    const nodes = renderComponent(current, {}, roots.get(current.name));
    app.replaceChildren(...nodes);
    window.scrollTo(0, y);
    if (idx >= 0) {
      const el = fields()[idx];
      if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* ô không hỗ trợ chọn */ } } }
    }
  }

  async function go() {
    const name = decodeURIComponent(location.hash.slice(1)) || 'TrangChu';
    try {
      current = await load(name);
      document.title = current.title;
      render();
      window.scrollTo(0, 0);
    } catch (err) {
      document.getElementById('app').textContent = err.message;
    }
  }

  // Link giữa các trang: X.dc.html -> #X
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href$=".dc.html"]');
    if (!a) return;
    e.preventDefault();
    location.hash = a.getAttribute('href').replace(/\.dc\.html$/, '');
  });
  window.addEventListener('hashchange', go);
  go();
})();
