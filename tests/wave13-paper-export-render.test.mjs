import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {mountPaperText} from '../assets/paper-text.js';
import {renderExportAssets} from '../assets/export-render.mjs';

test('Wave 13: paper-text.js chuẩn hóa NFC trước khi kiểm tra thay đổi ở blur/Escape', () => {
  const listeners = {};
  const span = {
    className: '',
    dataset: {},
    contentEditable: '',
    style: {},
    textContent: 'Sở GD&ĐT',
    setAttribute() {},
    addEventListener(type, fn) {
      listeners[type] = fn;
    },
    blur() {},
  };
  const nfdText = 'Toán học'.normalize('NFD');
  const textNode = {
    textContent: nfdText,
    parentElement: {
      closest(sel) {
        if (sel === '[data-q],#marking-guide,.exam-heading,.student-line,.paper-section,.paper-footer,.quote-box,.data-card,.document-summary') {
          return {dataset: {q: 'q1'}, id: '', className: 'q'};
        }
        return null;
      },
    },
    replaceWith() {},
  };
  let nextReturned = false;
  const origDoc = globalThis.document;
  const origNodeFilter = globalThis.NodeFilter;
  globalThis.NodeFilter = {SHOW_TEXT: 4};
  globalThis.document = {
    querySelector(sel) {
      if (sel === '.paper') {
        return {
          querySelectorAll() {
            return [];
          },
          querySelector() {
            return null;
          },
        };
      }
      return null;
    },
    createTreeWalker() {
      return {
        nextNode() {
          if (nextReturned) return null;
          nextReturned = true;
          return textNode;
        },
      };
    },
    createElement() {
      return {...span};
    },
    dispatchEvent() {},
  };
  try {
    let changes = 0;
    const context = {
      exam: () => ({paperTextOverrides: {}}),
      change() {
        changes += 1;
      },
    };
    const origCreate = globalThis.document.createElement;
    globalThis.document.createElement = () => span;
    mountPaperText(context);
    globalThis.document.createElement = origCreate;
    span.textContent = 'Toán học'.normalize('NFC');
    listeners.blur();
    assert.equal(changes, 0);
    listeners.keydown({key: 'Escape'});
    assert.equal(span.textContent, 'Toán học'.normalize('NFC'));
  } finally {
    globalThis.document = origDoc;
    globalThis.NodeFilter = origNodeFilter;
  }
});

test('Wave 13: export-render.mjs phòng thủ null querySelector(math) và viewBox âm/rỗng/ctx null', async () => {
  const src = readFileSync(new URL('../assets/export-render.mjs', import.meta.url), 'utf8');
  assert.match(src, /const mathEl=template\.content\.querySelector\('math'\)/);
  assert.match(src, /!box\|\|Number\(box\[3\]\)<=0\|\|Number\(box\[4\]\)<=0/);
  assert.match(src, /!ctx\)throw Error/);
  assert.equal(typeof renderExportAssets, 'function');
});
