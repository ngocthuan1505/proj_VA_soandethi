import assert from 'node:assert/strict';
import test from 'node:test';

import {documentPages, selectedDocumentPages, sourcePageLabel} from '../assets/ui/assistant-sources.js';

test('documentPages xử lý an toàn doc null/undefined hoặc chỉ có text', () => {
  assert.deepEqual(documentPages(null), [{number: 1, text: ''}]);
  assert.deepEqual(documentPages(undefined), [{number: 1, text: ''}]);
  assert.deepEqual(documentPages({text: 'Nội dung đơn'}), [{number: 1, text: 'Nội dung đơn'}]);
  assert.deepEqual(documentPages({pages: [{number: 2, text: 'Trang 2'}]}), [
    {number: 2, text: 'Trang 2'},
  ]);
});

test('selectedDocumentPages lọc chặt assistantSourcePages giao với doc.selectedPages và an toàn khi exam null', () => {
  const doc = {
    id: 'sgk-1',
    selectedPages: [2, 3, 4],
    pages: [
      {number: 1, text: 'Bìa'},
      {number: 2, text: 'Bài 2'},
      {number: 3, text: 'Bài 3'},
      {number: 4, text: 'Bài 4'},
    ],
  };
  assert.deepEqual(
    selectedDocumentPages(null, doc).map((p) => p.number),
    [2, 3, 4],
  );
  assert.deepEqual(
    selectedDocumentPages({assistantSourcePages: {'sgk-1': [1, 3, 4]}}, doc).map((p) => p.number),
    [3, 4],
  );
  assert.deepEqual(selectedDocumentPages({assistantSourcePages: {'sgk-1': []}}, doc), []);
  assert.deepEqual(selectedDocumentPages(undefined, null), [{number: 1, text: ''}]);
});

test('sourcePageLabel an toàn khi doc null và phân biệt slides/catalog/personalLesson', () => {
  assert.equal(sourcePageLabel(null, 5), 'Trang 5');
  assert.equal(sourcePageLabel({kind: 'slides'}, 3), 'Slide 3');
  assert.equal(sourcePageLabel({catalog: true}, 2), 'Bài 2');
  assert.equal(
    sourcePageLabel({personalLesson: true, sourceLocator: 'SGK Toán 12 · Trang 15'}, 1),
    'SGK Toán 12 · Trang 15',
  );
});
