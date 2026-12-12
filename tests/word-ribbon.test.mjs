import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RIBBON_GROUPS, ribbonHTML } from '../assets/word-ribbon.js';

const handlers = ['app.js', 'mvp.js', 'studio.js'].map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');

test('mỗi nút ribbon gọi một data-action mà app đang xử lý', () => {
  const actions = RIBBON_GROUPS.flatMap(([, items]) => items.map(([action]) => action));
  assert.equal(new Set(actions).size, actions.length, 'không lặp nút');
  for (const action of actions) assert.ok(handlers.includes(`'${action}'`), `thiếu bộ xử lý cho ${action}`);
  for (const action of actions) assert.ok(ribbonHTML().includes(`data-ribbon="${action}"`));
});

test('index.html nạp giao diện và ribbon kiểu Word', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('assets/word-theme.css'));
  assert.ok(html.indexOf('assets/word-ribbon.js') < html.indexOf('src="bootstrap.js"'));
});
