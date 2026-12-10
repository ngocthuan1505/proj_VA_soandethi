// Kiểm lớp component dùng chung (đề xuất đồng nhất giao diện, docs/design/dong-nhat-giao-dien.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('index.html nạp components.css sau các CSS khác và nạp components.js', () => {
  const html = read('index.html');
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.at(-1), 'assets/components.css');
  assert.match(html, /<link[^>]+id="mach-components-css"/);
  assert.match(html, /<script type="module" src="assets\/components\.js"><\/script>/);
});

test('components.css chỉ dùng biến màu của tokens.css (trừ chữ trắng trên nút chính)', () => {
  const css = read('assets/components.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const hex = (css.match(/#[0-9a-f]{3,8}\b/gi) || []).map((h) => h.toLowerCase());
  assert.deepEqual([...new Set(hex)].filter((h) => h !== '#ffffff'), []);
  for (const size of ['--ctl-sm: 32px', '--ctl-md: 40px', '--ctl-lg: 48px', '--radius-ctl: 6px']) {
    assert.ok(css.includes(size), `thiếu ${size}`);
  }
});

test('trang Ma trận & đặc tả không còn dùng các sắc xanh ngoài bảng màu', () => {
  const js = read('matrix-chat.js');
  assert.equal((js.match(/#(1d4ed8|2563eb|3b82f6|eff6ff|bfdbfe|93c5fd|172554)\b/gi) || []).length, 0);
});

test('ô chọn tệp được bọc tại chỗ, giữ nguyên phần tử input và listener', async () => {
  const listeners = [];
  class FakeEl {
    constructor(tag) { this.tag = tag; this.children = []; this.parentNode = null; this.className = ''; this.textContent = ''; this.dataset = {}; this.classList = { toggle() {}, add() {}, remove() {} }; }
    insertBefore(node, ref) { node.parentNode = this; const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, node); }
    append(...nodes) { for (const node of nodes) { if (node.parentNode) node.parentNode.children = node.parentNode.children.filter((c) => c !== node); node.parentNode = this; this.children.push(node); } }
    closest() { return null; }
  }
  globalThis.HTMLInputElement = class extends FakeEl {};
  globalThis.getComputedStyle = () => ({ display: 'block' });
  globalThis.document = { createElement: (tag) => new FakeEl(tag), readyState: 'complete', head: null, getElementById: () => null };
  const input = new HTMLInputElement('input');
  input.type = 'file';
  input.multiple = false;
  input.files = [];
  input.addEventListener = (type) => listeners.push(type);
  const parent = new FakeEl('label');
  parent.append(input);
  const { enhanceFileInput } = await import('../assets/components.js?test');
  assert.equal(enhanceFileInput(input), true);
  const box = parent.children[0];
  assert.equal(box.className, 'mc-file');
  assert.equal(input.parentNode, box);
  assert.equal(box.children[0].textContent, 'Chọn tệp');
  assert.equal(box.children[1].textContent, 'Chưa chọn tệp · hoặc kéo thả vào đây');
  assert.ok(listeners.includes('change'));
  assert.equal(enhanceFileInput(input), false, 'không bọc hai lần');
  delete globalThis.document;
});

test('Bàn soạn 3 cột: trình đơn dưới tên đề, thanh công cụ khớp tờ đề, thước luôn hiện (không còn nút Thước)', () => {
  const css = readFileSync(new URL('../assets/components.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../assets/components.js', import.meta.url), 'utf8');
  assert.match(css, /html\.bo-cuc-ban-soan header\.top \.design-rail \{[^}]*position: fixed/);
  assert.match(css, /html\.bo-cuc-ban-soan header\.top\.document-header \.mvp-document > \.header-document-menu/);
  assert.match(css, /padding: 12px 0 6px var\(--paper-x, 0px\)/);
  assert.doesNotMatch(css, /\.ruler-toggle/);
  assert.match(js, /matchMedia\('\(min-width: 1101px\)'\)/);
  assert.match(js, /'--paper-w'/);
  assert.match(js, /classList\.add\('hien-thuoc'\)/);
});
