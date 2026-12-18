import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {blank, approveQuestion, touch, exportHTML} from '../assets/ui/core.js';
import {canonicalMathLatex, proseMathNotation, parenthesizeMathUnits} from '../assets/ui/math-notation.js';
import {richTextHTML} from '../assets/ui/math-content.js';
import {setSolutionTask, readSolutionResponse} from '../assets/ui/solution-progress.js';
import {pdfSourceUrl, openPdfSource} from '../assets/ui/source-pdf-preview.js';
import {sourceTypeInfo, sourceTypeIcon} from '../assets/ui/source-icons.js';
import {statementIndexLabel} from '../assets/ui/statement-index.js';
import {mountSourceImport} from '../assets/ui/source-import.js';
import {mountChatFeedback} from '../assets/chat-feedback.js';

test('Wave 14 Cụm A UI: exportHTML & touch đồng bộ duyệt bản hiện tại và mcqLayout auto', () => {
  const exam = blank('Toán', 'toan-12-wf');
  exam.workflowStatus = 'approved';
  exam.questions = [
    {
      id: 'q-approved-wf',
      v: 1,
      type: 'mcq',
      stem: 'Tìm giá trị của $2+3$.',
      options: ['1', '3', '5', '7'],
      answer: 2,
      answerKnown: true,
      explanation: 'Vì $2+3=5$.',
    },
    {
      id: 'q-rejected',
      v: 1,
      type: 'short',
      stem: 'Tính $6+4$.',
      options: [],
      answer: 0,
      answerText: '10',
      answerKnown: true,
      approvalStatus: 'rejected',
      check: {version: 1, status: 'review', problems: ['Cần xem lại đơn vị.'], evidence: ''},
    },
  ];

  const teacherHtml = exportHTML(exam, true);
  assert.match(teacherHtml, /Giáo viên đã duyệt/);
  assert.match(teacherHtml, /Cần xem lại đơn vị\./);
  assert.doesNotMatch(teacherHtml, /Chưa kiểm tra bản hiện tại/);

  const qTouch = {
    id: 'q-touch',
    v: 1,
    type: 'mcq',
    stem: 'Câu hỏi',
    options: ['A', 'B'],
    answer: 0,
    approvalStatus: 'approved',
  };
  approveQuestion(qTouch, 123456);
  touch(qTouch);
  assert.equal(qTouch.v, 2);
  assert.equal(qTouch.approvalStatus, 'draft');

  const appSrc = fs.readFileSync(new URL('../assets/ui/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /id\s*===\s*'workflow-status-select'[\s\S]*applyExamWorkflowApproval\(e, nextStatus\)/);
  assert.match(appSrc, /function applyExamWorkflowApproval[\s\S]*approveQuestion\(q, approvedAt\)/);

  const mvpSrc = fs.readFileSync(new URL('../assets/ui/mvp.js', import.meta.url), 'utf8');
  assert.match(mvpSrc, /mcqLayout:exam\.layout\?\.mcqLayout\|\|\(Number\(exam\.layout\?\.mcqColumns\)>=1\?'fixed':'auto'\)/);
});

test('Wave 14 Cụm D (math-notation): escape % KaTeX, giữ số 0, {a}_{n}^{2} và chữ NFD', () => {
  const latexPct = canonicalMathLatex('50%');
  assert.equal(latexPct, String.raw`50\,\left(\mathrm{\%}\right)`);
  assert.equal(canonicalMathLatex(latexPct), latexPct);
  const rendered = richTextHTML('$' + latexPct + '$');
  assert.ok(!rendered.includes('katex-error'), `KaTeX báo lỗi trên ${latexPct}`);

  assert.equal(canonicalMathLatex(0), '0');
  assert.equal(canonicalMathLatex('{a}_{n}^{2}'), '{a}_{n}^{2}');
  assert.equal(proseMathNotation(null), '');
  assert.equal(proseMathNotation('a căn 6'.normalize('NFD')), '$a\\sqrt{6}$');
  assert.equal(parenthesizeMathUnits(null), '');
  assert.equal(parenthesizeMathUnits('10 Áo'.normalize('NFD')), '10 Áo');
});

test('Wave 14 Cụm D (solution-progress): cắt đôi CRLF qua 2 chunk SSE và báo lỗi HTTP JSON', async () => {
  const task = setSolutionTask('w14-null-update', null);
  assert.equal(task.running, true);

  const part1 = 'event: progress\r\ndata: {"stage":"generating","message":"Bước 1"}\r\n\r';
  const part2 = '\nevent: result\r\ndata: {"status":"complete","jobId":"ok-crlf"}\r\n\r\n';
  const sseResp = new Response(
    new ReadableStream({
      start(ctrl) {
        ctrl.enqueue(new TextEncoder().encode(part1));
        ctrl.enqueue(new TextEncoder().encode(part2));
        ctrl.close();
      },
    }),
    {headers: {'Content-Type': 'text/event-stream'}},
  );
  const res = await readSolutionResponse(sseResp);
  assert.equal(res.jobId, 'ok-crlf');

  await assert.rejects(
    readSolutionResponse(
      new Response(JSON.stringify({code: 'rate_limit', error: 'Quá tải tạm thời'}), {
        status: 429,
        headers: {'Content-Type': 'application/json'},
      }),
    ),
    (err) => err.code === 'rate_limit' && err.status === 429 && err.message.includes('Quá tải'),
  );
  await assert.rejects(
    readSolutionResponse(new Response('Bad Gateway', {status: 502})),
    (err) => err.status === 502,
  );
  await assert.rejects(
    readSolutionResponse({headers: new Headers({'Content-Type': 'text/event-stream'}), body: null}),
    /gián đoạn/,
  );
});

test('Wave 14 Cụm D (source-pdf-preview, source-icons, statement-index): an toàn null/traversal/MIME/index', () => {
  assert.equal(pdfSourceUrl(null), '');
  assert.equal(pdfSourceUrl(undefined), '');
  assert.equal(
    pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/textbooks/%5c..%5csecret.pdf'}),
    '',
  );
  assert.equal(
    pdfSourceUrl({sourceType: 'textbook', sourceUrl: '/assets/textbooks/%252e%252e%2fsecret.pdf'}),
    '',
  );
  assert.equal(
    pdfSourceUrl({url: 'https://example.test/doc', contentType: 'APPLICATION/PDF; charset=binary'}),
    'https://example.test/doc',
  );
  assert.equal(
    pdfSourceUrl({url: 'https://example.test/go', resolvedUrl: 'https://cdn.example.test/book.pdf'}),
    'https://cdn.example.test/book.pdf',
  );

  const prevDoc = globalThis.document;
  try {
    globalThis.document = {querySelector: () => null};
    const ok = openPdfSource(
      {modal() {}},
      {kind: 'pdf', fileId: 'f1', title: 'Sách'},
      () => {},
    );
    assert.equal(ok, true);
  } finally {
    globalThis.document = prevDoc;
  }

  assert.equal(sourceTypeInfo(null).type, 'file');
  assert.match(sourceTypeIcon(null), /data-source-type="file"/);
  assert.equal(sourceTypeInfo({sourceFormat: 'PDF'}).type, 'pdf');

  assert.equal(statementIndexLabel('Khẳng định', -57), '');
  assert.equal(statementIndexLabel('Khẳng định', 26), '');
  assert.equal(statementIndexLabel('Khẳng định', Number.NaN), '');
  assert.equal(statementIndexLabel('a. Mệnh đề 1', 0), '');
  assert.equal(statementIndexLabel('(a) Mệnh đề 1', 0), '');
});

test('Wave 14 Cụm D (source-import & chat-feedback): WeakSet chống lặp listener, dragleave con, Text node', async () => {
  let resolveUpload;
  let fileClickCount = 0;
  let errorCount = 0;
  const listeners = {};
  const dropListeners = {};
  const inputListeners = {};
  const dropClasses = new Set();
  const rootAttrs = {};

  const inputEl = {
    value: '',
    files: [],
    click() {
      fileClickCount += 1;
    },
    addEventListener(type, fn) {
      (inputListeners[type] ??= []).push(fn);
    },
  };
  const dropEl = {
    disabled: false,
    classList: {
      add(c) {
        dropClasses.add(c);
      },
      remove(c) {
        dropClasses.delete(c);
      },
    },
    contains(target) {
      return Boolean(target && target.__insideDrop);
    },
    addEventListener(type, fn) {
      (dropListeners[type] ??= []).push(fn);
    },
  };
  const warningEl = {textContent: '', hidden: true};
  const linkEl = {hidden: true, querySelector: () => ({textContent: '', focus() {}})};
  const pasteEl = {hidden: true, querySelector: () => ({focus() {}})};
  const rootEl = {
    setAttribute(k, v) {
      rootAttrs[k] = v;
    },
    querySelector(sel) {
      if (sel === '#doc-file') return inputEl;
      if (sel === '#source-picker-link') return linkEl;
      if (sel === '#source-picker-paste') return pasteEl;
      if (sel === '.source-picker-error') return warningEl;
      if (sel === '.source-picker-drop') return dropEl;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      (listeners[type] ??= []).push(fn);
    },
  };
  const dialog = {querySelector: (s) => (s === '.source-import-picker' ? rootEl : null)};

  mountSourceImport(null);
  mountSourceImport(dialog, {
    onFiles: () =>
      new Promise((resolve) => {
        resolveUpload = resolve;
      }),
    onError: () => {
      errorCount += 1;
    },
  });
  // Mount lần 2 trên cùng root phải bị WeakSet bỏ qua
  mountSourceImport(dialog, {onFiles: async () => {}});
  assert.equal(listeners.click.length, 1);

  dropListeners.dragover[0]({preventDefault() {}});
  assert.equal(dropClasses.has('is-dragging'), true);
  dropListeners.dragleave[0]({relatedTarget: {__insideDrop: true}});
  assert.equal(dropClasses.has('is-dragging'), true);
  dropListeners.dragleave[0]({relatedTarget: {__insideDrop: false}});
  assert.equal(dropClasses.has('is-dragging'), false);

  inputEl.files = [{name: 'a.pdf'}];
  const pendingUpload = inputListeners.change[0]({stopPropagation() {}});
  assert.equal(rootAttrs['aria-busy'], 'true');
  listeners.click[0]({target: {closest: () => ({dataset: {sourcePicker: 'upload'}})}});
  assert.equal(fileClickCount, 0);
  resolveUpload();
  await pendingUpload;
  assert.equal(rootAttrs['aria-busy'], 'false');

  // Text node không có .closest trong mountChatFeedback
  const fakeAssistant = {
    classList: {toggle() {}, add() {}},
    querySelector: () => null,
    contains: () => false,
    addEventListener(type, fn) {
      (listeners['chat_' + type] ??= []).push(fn);
    },
  };
  mountChatFeedback(fakeAssistant, null);
  listeners.chat_pointerdown[0]({target: {nodeType: 3}});
  assert.equal(errorCount, 0);
});
