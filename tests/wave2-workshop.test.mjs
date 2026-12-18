import test from 'node:test';
import assert from 'node:assert/strict';

import {exportHTML} from '../assets/ui/core.js';
import {questionCitationHTML} from '../assets/ui/citation-popover.js';
import {
 createProposalTelemetryState,
 reduceProposalSseState,
 renderLiveTelemetryHTML,
} from '../assets/ui/matrix-synthesis.js';

test('Wave 2: SSE batch_done cap nhat previewQuestions tang dan va render live feed', () => {
 let state = createProposalTelemetryState({totalSlots: 8, totalBatches: 2});
 state = reduceProposalSseState(state, {
  type: 'progress',
  data: {
   type: 'batch_done',
   batchIndex: 1,
   totalBatches: 2,
   passedCount: 2,
   totalSlots: 8,
   previewQuestions: [
    {ordinal: 1, type: 'mcq', stem: 'Câu 1 thử nghiệm?', options: ['A1', 'B1', 'C1', 'D1'], topic: 'Hàm số', level: 0},
    {ordinal: 2, type: 'mcq', stem: 'Câu 2 thử nghiệm?', options: ['A2', 'B2', 'C2', 'D2'], topic: 'Hàm số', level: 1},
   ],
  },
 });
 assert.equal(state.previewQuestions.length, 2);
 const html = renderLiveTelemetryHTML(state);
 assert.match(html, /data-live-questions-preview/);
 assert.match(html, /Câu 1 thử nghiệm\?/);
 assert.match(html, /Câu 2 thử nghiệm\?/);
});

test('Wave 2: citation chip hien thi so trang va muc tham chieu cu the', () => {
 const exam = {
  docs: [{id: 'doc-1', name: 'SGK Toán 10.pdf', version: 1, pages: [{number: 1, text: 'Trang 1'}, {number: 3, text: 'Định lí cosin trang 3.'}]}],
 };
 const q = {
  id: 'q-cit-1',
  v: 1,
  source: {docId: 'doc-1', version: 1, page: 3, location: 'Câu 12 · Mục 2', quote: 'Định lí cosin'},
 };
 const html = questionCitationHTML(exam, q);
 assert.match(html, /citation-chip/);
 assert.match(html, /data-page="3"/);
 assert.match(html, /Tr\. 3 · Câu 12/);
});

test('Wave 2: exportHTML giu bi mat loi giai ban hoc sinh va in du 2 che do ban giao vien', () => {
 const exam = {
  title: 'Đề kiểm tra Wave 2',
  school: 'TRƯỜNG THPT MẪU',
  subject: 'Toán',
  grade: '10',
  minutes: 45,
  instructions: '',
  appliedPrefs: [],
  quote: {text: '', versions: []},
  data: [],
  docs: [{id: 'd1', name: 'Tai-lieu.pdf'}],
  questions: [
   {
    id: 'q1',
    v: 1,
    type: 'mcq',
    stem: 'Tính 2 + 2.',
    options: ['3', '4', '5', '6'],
    answer: 1,
    explanation: 'Tổng hai số là 4.',
    solutionSteps: ['Bước 1: Cộng 2 với 2.', 'Bước 2: Kết quả là 4.'],
    source: {docId: 'd1', page: 5, location: 'Câu 4'},
   },
  ],
 };
 const studentHtml = exportHTML(exam, false);
 assert.doesNotMatch(studentHtml, /Tổng hai số là 4/);
 assert.doesNotMatch(studentHtml, /Bước 1: Cộng 2 với 2/);

 const teacherHtml = exportHTML(exam, true);
 assert.match(teacherHtml, /Tổng hai số là 4/);
 assert.match(teacherHtml, /Giải từng bước:/);
 assert.match(teacherHtml, /Bước 1: Cộng 2 với 2/);
 assert.match(teacherHtml, /Trang 5/);
});
