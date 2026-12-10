import {openWorkspaceFileMenu} from './open-workspace-file-menu.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {connectionFormData} from '../connections.js';
import {serverAiSummary} from '../server-ai.js';
import {openPdfSource} from '../source-pdf-preview.js';
import {
  confirmSuggestedActionModalHTML,
  friendlyClientMessage,
  handleWorkbenchSubmit,
  initWorkbench,
  streamAssistantChat,
} from '../workbench.js';
import {runAutoCreateExam, streamAutoCreateExam, streamProposalEvents} from '../matrix-synthesis.js';
import {applyStudioArtifactToExam, resetStudioStateForTest} from '../studio-panel.js';
import {blank} from '../core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

function makeSseResponse(chunks, {onCancel, errorAfterFirstRead} = {}) {
  let index = 0;
  let cancelCalls = 0;
  const encoder = new TextEncoder();
  const reader = {
    async read() {
      if (index > 0 && errorAfterFirstRead) {
        throw errorAfterFirstRead;
      }
      if (index >= chunks.length) {
        return {value: undefined, done: true};
      }
      const next = encoder.encode(chunks[index++]);
      return {value: next, done: false};
    },
    async cancel(reason) {
      cancelCalls += 1;
      onCancel?.(reason);
    },
  };
  return {
    ok: true,
    status: 200,
    headers: new Headers({'content-type': 'text/event-stream; charset=utf-8'}),
    body: {getReader: () => reader},
    getCancelCount: () => cancelCalls,
  };
}

test('Tạo đề gửi chế độ thời gian trong yêu cầu, không phụ thuộc lần lưu cấu hình nền', async () => {
  for (const preset of ['fast', 'standard', 'deep', 'extended']) {
    const exam = {id: 'time-preset-exam', aiTimePreset: preset, docs: [], assistantSources: []};
    let sent;
    const result = await runAutoCreateExam({exam: () => exam}, 'Soạn đề Toán', {
      requireApproval: true,
      fetchImpl: async (_url, options) => {
        sent = JSON.parse(options.body);
        return makeSseResponse(['event: complete\ndata: {"questions":[]}\n\n']);
      },
    });
    assert.equal(sent.timePreset, preset);
    assert.equal(result.awaitingApproval, true);
    assert.equal(exam.questions, undefined);
  }
});

function makeFakeElement(initialValue = '') {
  const el = {
    id: '',
    value: initialValue,
    checked: false,
    innerHTML: '',
    textContent: '',
    hidden: false,
    disabled: false,
    dataset: {},
    style: {setProperty() {}},
    classList: {
      toggle() {},
      add() {},
      remove() {},
      contains() { return false; },
    },
    setAttribute() {},
    getAttribute() { return ''; },
    append() {},
    replaceChildren() {},
    remove() {},
    insertAdjacentHTML() {},
    focus() {},
    scrollIntoView() {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return el;
}

test('Wave 8 Unit (connections.js): chỉ đính kèm search khi search-provider khác null và bảo toàn enabledProviders', () => {
  // Map không có search-provider
  const withoutSearch = connectionFormData(new Map([['poc-connection', '1'], ['route-generate', 'gemini']]));
  assert.equal('search' in withoutSearch, false);
  assert.equal('enabledProviders' in withoutSearch, false);

  // Map có search-provider = null
  const nullSearch = connectionFormData(new Map([['search-provider', null], ['search-url', 'https://api.example.com']]));
  assert.equal('search' in nullSearch, false);

  // Map có search-provider hợp lệ + enabledProviders mảng
  const withSearchMap = connectionFormData(new Map([
    ['search-provider', 'tavily'],
    ['search-url', 'https://api.tavily.com/search'],
    ['search-key', 'tv-key'],
    ['enabledProviders', ['gemini', 'deepseek']],
  ]));
  assert.deepEqual(withSearchMap.search, {
    provider: 'tavily',
    url: 'https://api.tavily.com/search',
    key: 'tv-key',
  });
  assert.deepEqual(withSearchMap.enabledProviders, ['gemini', 'deepseek']);

  // FormData thật không có search-provider nhưng có multi-value enabledProviders
  const fdNoSearch = new FormData();
  fdNoSearch.set('poc-connection', '1');
  fdNoSearch.append('enabledProviders', 'agy');
  fdNoSearch.append('enabledProviders', 'gemini');
  const parsedNoSearch = connectionFormData(fdNoSearch);
  assert.equal('search' in parsedNoSearch, false);
  assert.deepEqual(parsedNoSearch.enabledProviders, ['agy', 'gemini']);

  // FormData thật có search-provider rỗng + enabledProviders JSON []
  const fdWithSearch = new FormData();
  fdWithSearch.set('search-provider', '');
  fdWithSearch.set('search-url', '');
  fdWithSearch.set('search-key', '');
  fdWithSearch.set('enabledProviders', '[]');
  const parsedWithSearch = connectionFormData(fdWithSearch);
  assert.deepEqual(parsedWithSearch.search, {provider: '', url: '', key: ''});
  assert.deepEqual(parsedWithSearch.enabledProviders, []);

  // Object thường có enabledProviders
  const objPayload = connectionFormData({enabledProviders: ['ollama'], 'route-generate': 'ollama'});
  assert.equal('search' in objPayload, false);
  assert.deepEqual(objPayload.enabledProviders, ['ollama']);
});

test('Wave 8 Unit (server-ai.js): lọc readiness theo enabledProviders và tính available đúng chuẩn', () => {
  const emptyManaged = serverAiSummary({managedAi: true, config: {}});
  assert.equal(emptyManaged.configured, true);
  assert.equal(emptyManaged.available, false);

  const serverReadyManaged = serverAiSummary({managedAi: true, ai: true, config: {}});
  assert.equal(serverReadyManaged.configured, true);
  assert.equal(serverReadyManaged.available, true);

  const filteredOutManaged = serverAiSummary({
    managedAi: true,
    ai: true,
    config: {
      enabledProviders: ['deepseek'],
      fixedRouter: {agyAvailable: true, agyModel: 'gemini-4-hydrogen-medium'},
      deepseek: {hasKey: false, model: 'deepseek-v4.1-flash'},
    },
  });
  assert.equal(filteredOutManaged.configured, true);
  assert.equal(filteredOutManaged.available, false);
  assert.notEqual(filteredOutManaged.model, 'gemini-4-hydrogen-medium');

  const allowedManaged = serverAiSummary({
    managedAi: true,
    config: {
      enabledProviders: ['deepseek'],
      fixedRouter: {agyAvailable: true, agyModel: 'gemini-4-hydrogen-medium'},
      deepseek: {hasKey: true, model: 'deepseek-v4.1-flash', reasonerModel: 'deepseek-v4-pro'},
    },
  });
  assert.equal(allowedManaged.available, true);
  assert.equal(allowedManaged.model, 'deepseek-v4.1-flash');
  assert.equal(allowedManaged.reviewModel, 'deepseek-v4-pro');

  const directFiltered = serverAiSummary({
    config: {
      enabledProviders: ['gemini'],
      fixedRouter: {agyAvailable: true, agyModel: 'agy-m'},
      deepseek: {hasKey: true, model: 'ds-m', reasonerModel: 'ds-r'},
      gemini: {hasKey: true, freeTierConfirmed: true, model: 'gemini-3-flash', checkModel: 'gemini-3-pro'},
    },
  });
  assert.equal(directFiltered.configured, true);
  assert.equal(directFiltered.available, true);
  assert.equal(directFiltered.model, 'gemini-3-flash');

  const directNoneReady = serverAiSummary({
    aiProvider: 'deepseek',
    config: {
      enabledProviders: ['ollama'],
      fixedRouter: {agyAvailable: true, agyModel: 'agy-m'},
    },
  });
  assert.equal(directNoneReady.configured, false);
  assert.equal(directNoneReady.available, false);
});

test('Wave 8 Unit (workbench.js & matrix-synthesis.js): friendlyClientMessage, KaTeX options và reader.cancel()', async () => {
  // friendlyClientMessage không nuốt lỗi tiếng Việt chứa "timeout" hoặc "JSON"
  const viTimeout = 'Máy chủ AI vượt timeout 300s khi đối chiếu, thầy cô hãy chọn thời gian dài hơn.';
  const viJson = 'Phản hồi JSON từ dịch vụ thiếu trường câu hỏi bắt buộc.';
  assert.equal(friendlyClientMessage(new Error(viTimeout)), viTimeout);
  assert.equal(friendlyClientMessage(new Error(viJson)), viJson);

  // friendlyClientMessage vẫn thu gọn lỗi kỹ thuật JS / mạng thực sự
  for (const err of [
    new TypeError("Cannot read properties of undefined (reading 'id')"),
    new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON"),
    new Error('Unexpected end of JSON input'),
    new Error('Failed to fetch'),
    new Error('connect ECONNREFUSED 127.0.0.1:4182'),
    new Error('invalid_payload'),
  ]) {
    assert.match(friendlyClientMessage(err), /Kết nối hoặc dữ liệu vừa nhận chưa hợp lệ/);
  }

  // confirmSuggestedActionModalHTML render KaTeX cho options & thoát HTML nguy hiểm
  const modalHtml = confirmSuggestedActionModalHTML({
    kind: 'propose_questions',
    questions: [{
      type: 'mcq',
      stem: 'Giải phương trình $x^2 - 1 = 0$',
      options: ['$x = \\pm 1$', '<img src=x onerror=alert(1)>'],
    }],
  }, {});
  assert.match(modalHtml, /<small>[\s\S]*class="katex"[\s\S]*<\/small>/);
  assert.doesNotMatch(modalHtml, /<img\s/i);
  assert.match(modalHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);

  // streamAssistantChat: gắn err.code & gọi reader.cancel() trong finally
  const errSse = makeSseResponse([
    'event: error\ndata: {"error":"Vượt hạn mức","code":"provider_rate_limited"}\n\n',
  ]);
  await assert.rejects(
    () => streamAssistantChat({examId: 'e1', text: 'Hi'}, {fetchImpl: async () => errSse}),
    err => err.message === 'Vượt hạn mức' && err.code === 'provider_rate_limited',
  );
  assert.equal(errSse.getCancelCount(), 1);

  const dropSse = makeSseResponse(
    ['event: delta\ndata: {"text":"Xin "}\n\n'],
    {errorAfterFirstRead: new Error('stream drop')},
  );
  await assert.rejects(
    () => streamAssistantChat({examId: 'e1', text: 'Hi'}, {fetchImpl: async () => dropSse}),
    /stream drop/,
  );
  assert.equal(dropSse.getCancelCount(), 1);

  // streamProposalEvents & streamAutoCreateExam gọi reader.cancel() trong finally
  const propSse = makeSseResponse(
    ['id: 1\nevent: progress\ndata: {"stage":"start"}\n\n'],
    {errorAfterFirstRead: new Error('network break')},
  );
  const propRes = await streamProposalEvents('exam-p1', 'job-p1', {
    fetchImpl: async () => propSse,
    maxReconnects: 0,
  });
  assert.equal(propRes.disconnected, true);
  assert.equal(propSse.getCancelCount(), 1);

  const autoErrSse = makeSseResponse([
    'event: error\ndata: {"error":"Không đạt ma trận","code":"matrix_mismatch","status":422}\n\n',
  ]);
  await assert.rejects(
    () => streamAutoCreateExam(
      'exam-ac-1',
      {prompt: 'Tạo đề', consentGiven: true},
      {fetchImpl: async () => autoErrSse},
    ),
    err => err.message === 'Không đạt ma trận' && err.code === 'matrix_mismatch',
  );
  assert.equal(autoErrSse.getCancelCount(), 1);
});

test('Wave 8 Unit (workbench.js): cô lập chat & retryPrompt theo examId khi đổi đề lúc đang gọi AI', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevLocalStorage = globalThis.localStorage;
  const prevLocation = globalThis.location;
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  globalThis.location = {
    pathname: '/',
    search: '',
    origin: 'http://127.0.0.1:4182',
    href: 'http://127.0.0.1:4182/',
  };

  const chatInput = makeFakeElement('Giải thích câu hàm số cho Đề A');
  const chatMode = makeFakeElement('ask');
  const aiConsent = Object.assign(makeFakeElement('on'), {checked: true});
  const bySelector = {
    '#chat-input': chatInput,
    '#chat-mode': chatMode,
    '#ai-consent': aiConsent,
  };
  globalThis.document = {
    body: makeFakeElement(),
    activeElement: null,
    querySelector: sel => bySelector[sel] || null,
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => makeFakeElement(),
  };

  try {
    const examA = blank('Toán');
    examA.id = 'exam-iso-a';
    examA.aiConsent = true;
    examA.chat = [];

    const examB = blank('Vật lý');
    examB.id = 'exam-iso-b';
    examB.aiConsent = true;
    examB.chat = [];

    const state = {current: examA.id, exams: [examA, examB], trash: [], prefs: []};
    const ctx = {
      exam: () => state.exams.find(x => x.id === state.current),
      getState: () => state,
      qget: () => null,
      persist: async () => {},
      render: () => {},
      toast: () => {},
      modal: () => {},
      change: () => {},
      currentScope: () => null,
      setSelected: () => {},
      icon: () => '',
      refreshInline: () => {},
    };
    initWorkbench(ctx);

    let releaseFetch;
    let mode = 'complete';
    globalThis.fetch = (url) => {
      if (String(url).includes('/api/account')) {
        return Promise.resolve({ok: true, json: async () => ({credits: {balance: 100}, localPoC: false})});
      }
      if (String(url).includes('/api/assistant/chat')) {
        return new Promise((resolve, reject) => {
          releaseFetch = () => {
            if (mode === 'complete') {
              resolve({
                ok: true,
                headers: new Headers({'content-type': 'application/json'}),
                json: async () => ({
                  message: 'Phản hồi hoàn tất cho Đề A',
                  turnId: 'turn-iso-a',
                  credits: {balance: 99},
                }),
              });
            } else {
              reject(new Error('Lỗi xử lý riêng Đề A'));
            }
          };
        });
      }
      return Promise.resolve({ok: true, json: async () => ({})});
    };

    // 1. Gửi ở Đề A -> đổi sang Đề B giữa chừng -> nhánh hoàn tất phải lưu về Đề A
    const form = {id: 'chat-form'};
    const p1 = handleWorkbenchSubmit(form);
    await new Promise(r => setTimeout(r, 20));
    state.current = examB.id;
    releaseFetch();
    await p1;

    assert.equal(examB.chat.length, 0, 'Chat Đề B không được bẩn khi đổi đề giữa chừng (nhánh hoàn tất)');
    assert.equal(examA.chat.length, 2);
    assert.equal(examA.chat[1].role, 'assistant');
    assert.equal(examA.chat[1].text, 'Phản hồi hoàn tất cho Đề A');
    assert.equal(examA.chat[1].retryPrompt, 'Giải thích câu hàm số cho Đề A');

    // 2. Nhánh catch khi đổi đề giữa chừng phải lưu lỗi + retryPrompt về đúng Đề A
    state.current = examA.id;
    mode = 'error';
    chatInput.value = 'Yêu cầu sẽ báo lỗi của Đề A';
    const p2 = handleWorkbenchSubmit(form);
    await new Promise(r => setTimeout(r, 20));
    state.current = examB.id;
    releaseFetch();
    await p2;

    assert.equal(examB.chat.length, 0, 'Chat Đề B không được dính lỗi hay retryPrompt từ Đề A');
    assert.equal(examA.chat.at(-1).isError, true);
    assert.equal(examA.chat.at(-1).text, 'Lỗi xử lý riêng Đề A');
    assert.equal(examA.chat.at(-1).retryPrompt, 'Yêu cầu sẽ báo lỗi của Đề A');
  } finally {
    globalThis.document = prevDoc;
    globalThis.fetch = prevFetch;
    globalThis.localStorage = prevLocalStorage;
    globalThis.location = prevLocation;
  }
});

test('Wave 8 Unit (source-pdf-preview.js & studio-panel.js): backLabel tùy chỉnh và khóa originExamId', async () => {
  let modalBody = '';
  const backBtn = makeFakeElement();
  const prevDoc = globalThis.document;
  globalThis.document = {querySelector: sel => (sel === '[data-pdf-back]' ? backBtn : null)};
  try {
    const okCustom = openPdfSource(
      {modal: (_title, html) => { modalBody = html; }},
      {name: 'SGK Toán 9', sourceUrl: 'https://example.com/toan9.pdf'},
      () => {},
      {backLabel: '← Quay lại nguồn'},
    );
    assert.equal(okCustom, true);
    assert.match(modalBody, /← Quay lại nguồn/);

    const okDefault = openPdfSource(
      {modal: (_title, html) => { modalBody = html; }},
      {name: 'SGK Toán 9', sourceUrl: 'https://example.com/toan9.pdf'},
      () => {},
    );
    assert.equal(okDefault, true);
    assert.match(modalBody, /← Kết quả tìm kiếm/);
  } finally {
    globalThis.document = prevDoc;
  }

  // studio-panel.js: khóa originExamId trong applyStudioArtifactToExam
  resetStudioStateForTest();
  const examA = blank('Toán');
  examA.id = 'studio-origin-a';
  const examB = blank('Văn');
  examB.id = 'studio-target-b';
  const state = {current: examA.id, exams: [examA, examB]};
  const changedIds = [];
  const ctx = {
    exam: () => state.exams.find(x => x.id === state.current),
    getState: () => state,
    change: (_label, mut) => {
      const target = ctx.exam();
      changedIds.push(target.id);
      mut(target);
    },
    persist: async () => {},
    render: () => {},
    toast: () => {},
    flushEditor: () => {},
  };

  const artifact = {
    id: 'art-quiz-1',
    kind: 'draft_quiz',
    payload: {
      items: [{
        type: 'mcq',
        stem: 'Câu hỏi từ Studio Đề A',
        options: ['A', 'B', 'C', 'D'],
        answer: 0,
      }],
    },
  };

  const result = await applyStudioArtifactToExam(ctx, artifact, [0], {
    skipPersist: true,
    syncKv: false,
    fetchImpl: async () => {
      // Đổi sang Đề B khi request Studio Đề A đang chờ server
      state.current = examB.id;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          addedQuestions: [{
            id: 'q-studio-from-a',
            v: 1,
            type: 'mcq',
            stem: 'Câu hỏi từ Studio Đề A',
            options: ['A', 'B', 'C', 'D'],
            answer: 0,
            points: 1,
          }],
        }),
      };
    },
  });

  assert.equal(result.ok, true);
  assert.equal(examB.questions.length, 0, 'Đề B không được nhận câu hỏi từ Studio của Đề A');
  assert.equal(examA.questions.length, 1);
  assert.equal(examA.questions[0].stem, 'Câu hỏi từ Studio Đề A');
  assert.deepEqual(changedIds, []);
});

test('Wave 8 Chrome + FastAPI E2E: ghi chú tự lưu/flush, SGK cắt trang & backLabel, connections FormData, chat isolation, KaTeX options, Hủy tìm nguồn & Studio', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-wave8-ui-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const examA = blank('Toán');
    examA.title = 'Đề Wave 8 A';
    examA.grade = '9';
    examA.aiConsent = true;
    examA.docs = [
      {
        id: 'doc-a-ref',
        name: 'Đề tham khảo A',
        kind: 'text',
        version: 1,
        pages: [
          {number: 1, text: 'Trang 1 tài liệu A'},
          {number: 4, text: 'Đoạn trích căn cứ ở trang 4'},
        ],
        text: 'Trang 1 tài liệu A\n\nĐoạn trích căn cứ ở trang 4',
      },
      {
        id: 'doc-sgk-slice',
        name: 'SGK Toán 9 (cắt trang 15-16)',
        kind: 'pdf',
        sourceType: 'textbook',
        sourceUrl: '/assets/textbooks/toan-9-tap-2.pdf',
        version: 1,
        pages: [
          {number: 15, text: 'Nội dung trang 15 SGK Toán 9'},
          {number: 16, text: 'Nội dung trang 16 SGK Toán 9'},
        ],
        text: 'Nội dung trang 15 SGK Toán 9\n\nNội dung trang 16 SGK Toán 9',
      },
    ];
    examA.questions = [{
      id: 'q-w8-1',
      v: 1,
      type: 'mcq',
      topic: 'Hàm số',
      level: 0,
      points: 5,
      stem: 'Câu 1 gắn nguồn trang 4 của tài liệu A.',
      options: ['1', '2', '3', '4'],
      answer: 0,
      answerKnown: true,
      explanation: 'Giải thích câu 1.',
      source: {docId: 'doc-a-ref', page: 4, quote: 'Đoạn trích căn cứ ở trang 4', version: 1},
      check: {version: 1, status: 'consistent', problems: [], evidence: 'OK'},
    }];
    examA.assistantSources = [];

    const examB = blank('Vật lý');
    examB.title = 'Đề Wave 8 B';
    examB.grade = '10';
    examB.aiConsent = true;
    examB.docs = [];
    examB.questions = [];
    examB.chat = [];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {version: 1, current: examA.id, exams: [examA, examB], trash: [], prefs: []},
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const failedHttp = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('response', res => {
      if (res.status() >= 400) failedHttp.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    });
    await page.route('**/assets/textbooks/toan-9-tap-2.pdf', route => route.fulfill({
      status: 200,
      contentType: 'application/pdf',
      body: '%PDF-1.4\n%%EOF',
    }));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('#q-q-w8-1 .stem-editor .tiptap').waitFor({state: 'visible', timeout: 10000});

    // 1. Mở nguồn SGK cắt trang khi câu đang chọn trỏ trang 4 tài liệu khác + mở preview PDF có nút "← Quay lại nguồn"
    await page.locator('[data-notebook-tab]').click();
    await page.locator('[data-action="source"][data-doc="doc-sgk-slice"]').waitFor({state: 'visible'});
    await page.locator('#q-q-w8-1').click();
    await page.locator('[data-action="source"][data-doc="doc-sgk-slice"]').click();
    await page.locator('.source-jump-bar[data-source-active-page="15"]').waitFor({state: 'visible'});
    const sgkActivePage = await page.locator('.source-jump-bar').getAttribute('data-source-active-page');
    assert.equal(sgkActivePage, '15', 'SGK cắt trang phải mở đúng trang đầu thực tế 15');

    await page.locator('#dialog [data-open-pdf-preview="doc-sgk-slice"]').click();
    await page.locator('#dialog [data-pdf-back]').waitFor({state: 'visible'});
    assert.equal((await page.locator('#dialog [data-pdf-back]').textContent()).trim(), '← Quay lại nguồn');
    await page.locator('#dialog [data-pdf-back]').click();
    await page.locator('.source-jump-bar[data-source-active-page="15"]').waitFor({state: 'visible'});
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state: 'hidden'});

    // Bấm nút source với data-doc="doc-a-ref" và data-id="" dù q1 đang chọn có page=4 -> mở trang 1
    await page.evaluate(() => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'test-open-doc-a-empty-id';
      btn.dataset.action = 'source';
      btn.dataset.doc = 'doc-a-ref';
      btn.dataset.id = '';
      document.body.append(btn);
      btn.click();
    });
    await page.locator('.source-jump-bar[data-source-active-page="1"]').waitFor({state: 'visible'});
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state: 'hidden'});

    // 2. Tạo ghi chú mới: autosave cập nhật tên dòng nguồn & mở khóa checkbox [data-note-source] tức thì
    await page.locator('[data-note-new]').click();
    await page.locator('.notebook-note').waitFor({state: 'visible'});
    const noteDocId = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.notebook-source-open[data-note-open]')].at(-1);
      return btn?.dataset.doc || '';
    });
    assert.ok(noteDocId);
    assert.equal(await page.locator(`[data-note-source="${noteDocId}"]`).isDisabled(), false);

    await page.locator('.notebook-note-title').fill('Ghi chú Wave 8');
    const noteEditorBody = page.locator('.notebook-note-body .ProseMirror, .notebook-note-body [contenteditable="true"]').first();
    await noteEditorBody.click();
    await page.keyboard.type('Định lý Vi-ét.');
    await page.waitForFunction(
      id => {
        const badge = document.querySelector('[data-note-saving]');
        const cb = document.querySelector(`[data-note-source="${id}"]`);
        const name = document.querySelector(`.notebook-source-open[data-note-open][data-doc="${id}"] .notebook-source-name`);
        return badge?.textContent?.includes('Đã lưu') && cb && !cb.disabled && name?.textContent === 'Ghi chú Wave 8';
      },
      noteDocId,
    );

    // 3. Gõ nội dung mới chưa hết 350ms -> chuyển sang Home (unmountNotebookPanel) phải flush kịp vào Đề A
    await noteEditorBody.click();
    await page.keyboard.type(' Lưu kịp khi về Trang chủ.');
    await page.locator('button[data-action="design-home"]').click();
    await page.locator('.notebook-note').waitFor({state: 'hidden'});
    await page.locator(`[data-action="home-open-exam"][data-id="${examB.id}"]`).waitFor({state: 'visible'});
    await page.locator(`[data-action="home-open-exam"][data-id="${examB.id}"]`).click();
    await page.locator('[data-notebook-tab]').waitFor({state: 'visible'});
    assert.equal(await page.locator(`[data-note-source="${noteDocId}"]`).count(), 0);

    await page.locator('button[data-action="design-home"]').click();
    await page.locator(`[data-action="home-open-exam"][data-id="${examA.id}"]`).click();
    await page.locator(`[data-note-open][data-doc="${noteDocId}"]`).click();
    await page.locator('.notebook-note').waitFor({state: 'visible'});
    const flushedText = await noteEditorBody.textContent();
    assert.match(flushedText, /Lưu kịp khi về Trang chủ\./);

    // Chuyển sang Công cụ giảng dạy (unmountNotebookPanel) cũng phải flush ghi chú bẩn kịp thời
    await noteEditorBody.click();
    await page.keyboard.type(' Lưu kịp khi mở Công cụ.');
    await page.locator('.teaching-nav summary').click();
    await page.locator('button[data-action="design-teaching-tools"]').click();
    await page.locator('.notebook-note').waitFor({state: 'hidden'});
    await page.locator('button[data-action="design-home"]').click();
    await page.locator(`[data-action="home-open-exam"][data-id="${examA.id}"]`).click();
    await page.locator(`[data-note-open][data-doc="${noteDocId}"]`).click();
    await page.locator('.notebook-note').waitFor({state: 'visible'});
    assert.match(await noteEditorBody.textContent(), /Lưu kịp khi mở Công cụ\./);

    // 4. Gõ nội dung mới chưa hết 350ms -> mở backup() phải gọi unmountNotebookPanel() và đẩy vào file JSON tải xuống
    await noteEditorBody.click();
    await page.keyboard.type(' Lưu kịp trước khi backup.');
    await page.locator('button[data-action="library"]').first().click();
    
    await openWorkspaceFileMenu(page);
    const downloadPromise = page.waitForEvent('download');
    await page.locator('.floating-panel [data-action="backup-local"]').click();
    const download = await downloadPromise;
    const dlPath = await download.path();
    const backupJson = JSON.parse(fs.readFileSync(dlPath, 'utf8'));
    const backedExamA = backupJson.state.exams.find(ex => ex.id === examA.id);
    const backedNote = backedExamA.docs.find(d => d.id === noteDocId);
    assert.match(backedNote.text, /Lưu kịp trước khi backup\./);
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state: 'hidden'});

    // 5. Nút Hủy tìm nguồn trong notebook-search.js hủy fetch ngay
    let discoverAborted = false;
    await page.route('**/api/notebook/discover', async route => {
      route.request().failure();
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 10000);
        page.once('requestfailed', req => {
          if (req.url().includes('/api/notebook/discover')) {
            discoverAborted = true;
            clearTimeout(timer);
            resolve();
          }
        });
      });
      await route.abort('aborted').catch(() => {});
    });
    await page.locator('[data-notebook-tab]').click();
    await page.locator('#source-search-query').fill('Hàm số bậc hai');
    await page.locator('[data-source-search] button[type="submit"]').click();
    await page.locator('[data-cancel-search]').waitFor({state: 'visible'});
    assert.equal((await page.locator('[data-cancel-search]').textContent()).trim(), 'Hủy');
    const abortedReqPromise = page.waitForEvent('requestfailed', req => req.url().includes('/api/notebook/discover'));
    await page.locator('[data-cancel-search]').click();
    await abortedReqPromise;
    await page.waitForFunction(() => !document.querySelector('[data-source-search] button[type="submit"]')?.disabled);
    assert.equal(discoverAborted, true);
    await page.unroute('**/api/notebook/discover');

    // 6. Chat isolation khi đổi đề giữa chừng + KaTeX trong confirmSuggestedActionModalHTML
    let releaseChatStream;
    let chatRouteHits = 0;
    const chatGate = new Promise(resolve => { releaseChatStream = resolve; });
    await page.route('**/api/assistant/chat**', async route => {
      chatRouteHits += 1;
      await chatGate;
      await chatGate;
      const ssePayload = [
        'event: meta\ndata: {"provider":"gemini","model":"gemini-3-flash"}\n\n',
        'event: done\ndata: ' + JSON.stringify({
          message: 'Đã có đáp án riêng cho Đề A.',
          turnId: 'turn-w8-e2e-a',
          suggestedActions: [{
            kind: 'propose_questions',
            title: 'Đề xuất câu hỏi Toán',
            questions: [{
              type: 'mcq',
              stem: 'Tìm nghiệm của $x^2 - 9 = 0$',
              options: ['$x = \\pm 3$', '$x = 9$'],
              answer: 0,
            }],
          }],
        }) + '\n\n',
      ].join('');
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        body: ssePayload,
      });
    });

    if (await page.locator('.workspace.chat-hidden').count()) {
      await page.locator('header [data-action="toggle-ai"]:visible').first().click();
    }
    await page.locator('#chat-input').waitFor({state: 'visible'});
    await page.locator('#chat-input').fill('Giải thích giúp tôi nghiệm phương trình $x^2 - 9 = 0$?');
    await page.locator('#chat-form button[type="submit"]').click();
    // Chờ request tới /api/assistant/chat mở rồi chuyển sang Đề B
    await page.waitForFunction(() => Boolean(document.querySelector('.assistant .assistant-message.user')));
    await new Promise(r => setTimeout(r, 80));
    await page.locator('button[data-action="design-home"]').click();
    await page.locator(`[data-action="home-open-exam"][data-id="${examB.id}"]`).click();
    if (await page.locator('.workspace.chat-hidden').count()) {
      await page.locator('header [data-action="toggle-ai"]:visible').first().click();
    }
    await page.locator('#chat-input').waitFor({state: 'visible'});

    releaseChatStream();
    await new Promise(r => setTimeout(r, 250));
    assert.equal(await page.locator('.assistant .assistant-message').count(), 0, 'Đề B không được nhận tin nhắn chat từ Đề A');

    // Quay lại Đề A: đáp án đã lưu trong Đề A & mở preview KaTeX ở phương án
    await page.locator('button[data-action="design-home"]').click();
    await page.locator(`[data-action="home-open-exam"][data-id="${examA.id}"]`).click();
    if (await page.locator('.workspace.chat-hidden').count()) {
      await page.locator('header [data-action="toggle-ai"]:visible').first().click();
    }
    await page.locator('.assistant .assistant-message.role-assistant').waitFor({state: 'visible', timeout: 5000}).catch(async err => {
      const diag = await page.evaluate(() => ({
        wsClass: document.querySelector('.workspace')?.className,
        chatHtml: document.querySelector('.assistant-body')?.innerHTML?.slice(0, 600),
      }));
      throw new Error(`${err.message} | chatRouteHits=${chatRouteHits} | diag=${JSON.stringify(diag)}`);
    });
    assert.match(await page.locator('.assistant').textContent(), /Đã có đáp án riêng cho Đề A\./);

    await page.locator('.assistant [data-action="apply-chat-questions"]').first().click();
    await page.locator('#dialog .chat-confirm-preview small .katex').first().waitFor({state: 'visible'});
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state: 'hidden'});
    await page.unroute('**/api/assistant/chat**');

    // 7. Real DOM <form> connections.js & studio-panel per-exam fetchSeq/createSeq trong trình duyệt thật
    const domChecks = await page.evaluate(async () => {
      const conn = await import('/connections.js');
      const host = document.createElement('div');
      host.innerHTML = conn.connectionSettings({
        routes: {generate: 'gemini', check: 'deepseek', patch: 'gemini'},
        enabledProviders: ['gemini', 'deepseek'],
        gemini: {},
        deepseek: {},
        ollama: {},
        fixedRouter: {},
        search: {},
      });
      const fullPayload = conn.connectionFormData(host.querySelector('form'));
      host.innerHTML = conn.connectionSettings({
        localPoC: true,
        routes: {generate: 'gemini', check: 'deepseek'},
        enabledProviders: ['gemini'],
        fixedRouter: {enabled: true},
        gemini: {},
        deepseek: {},
        ollama: {},
      });
      const pocPayload = conn.connectionFormData(host.querySelector('form'));
      return {
        fullHasSearch: 'search' in fullPayload,
        fullEnabled: fullPayload.enabledProviders,
        pocHasSearch: 'search' in pocPayload,
        pocEnabled: pocPayload.enabledProviders,
      };
    });
    assert.equal(domChecks.fullHasSearch, true);
    assert.deepEqual(domChecks.fullEnabled, ['gemini', 'deepseek']);
    assert.equal(domChecks.pocHasSearch, false);
    assert.deepEqual(domChecks.pocEnabled, ['gemini']);

    // Studio per-exam fetchSeq / createSeq: tạo học liệu Đề A khi Đề B gọi fetch đồng thời không làm rơi Đề A
    let releaseStudioCreateA;
    let resolveFetchB;
    await page.route('**/api/exams/*/studio', async route => {
      const url = route.request().url();
      const method = route.request().method();
      if (method === 'POST' && url.includes(examA.id)) {
        await new Promise(r => { releaseStudioCreateA = r; });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'art-w8-a',
            examId: examA.id,
            kind: 'flashcards',
            title: 'Thẻ ghi nhớ Đề A',
            items: [{front: 'Mặt trước', back: 'Mặt sau'}],
            sourcesCount: 1,
          }),
        });
        return;
      }
      if (method === 'GET' && url.includes(examB.id)) {
        await new Promise(r => { resolveFetchB = r; });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({artifacts: []}),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({artifacts: []}),
      });
    });

    await page.locator('[data-studio-tab]').click();
    await page.locator('[data-studio-create="flashcards"]').click();
    await page.waitForFunction(() => Boolean(document.querySelector('[data-studio-create="flashcards"]')?.disabled));
    // Mở Đề B song song kích hoạt fetchStudioArtifacts ở Đề B
    await page.locator('button[data-action="design-home"]').click();
    await page.locator(`[data-action="home-open-exam"][data-id="${examB.id}"]`).click();
    await page.locator('[data-studio-tab]').click();
    await page.waitForFunction(() => true);
    resolveFetchB?.();
    await new Promise(r => setTimeout(r, 80));
    // Quay lại Đề A rồi cho request create của Đề A hoàn tất -> vẫn phải mở được viewer art-w8-a!
    await page.locator('button[data-action="design-home"]').click();
    await page.locator(`[data-action="home-open-exam"][data-id="${examA.id}"]`).click();
    await page.locator('[data-studio-tab]').click();
    releaseStudioCreateA?.();
    await page.locator('.studio-viewer [data-studio-flashcard]').waitFor({state: 'visible'});
    await page.locator('[data-studio-viewer-close]').click();
    await page.unroute('**/api/exams/*/studio');

    assert.deepEqual(pageErrors, [], `Không được có pageerror: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Không được có console.error: ${consoleErrors.join('; ')} | HTTP>=400: ${failedHttp.join('; ')}`);
  } finally {
    await browser?.close();
    await stop();
  }
});
