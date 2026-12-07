import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromePath, dependency } from '../runtime.mjs';
import {
  buildAnalyticsTabHTML,
  buildGoogleFormsAppsScript,
  buildGradingTabHTML,
  buildRoomCsvUTF8Bom,
  buildShellHTML,
  csvEscapeCell,
} from '../exam-rooms.js';
import {
  appState,
  escapeSelectorAttr,
  getExamChoiceGroups,
  getQuestionChoiceGroup,
  isAnswerValueNonEmpty,
  normalizeQuestionType,
  renderExamScreenHTML,
  renderQuestionInputHTML,
  renderQuestionMediaHTML,
  renderResultReviewSectionHTML,
  renderRichContent,
  safeImageSrc,
} from '../assets/exam-room.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await dependency('playwright-core');

function mimeForPath(filePath) {
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

async function startStaticHarness(apiHandler) {
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname.startsWith('/api/')) {
      let rawBody = '';
      for await (const chunk of req) rawBody += chunk.toString('utf8');
      await apiHandler(req, reqUrl, rawBody, res);
      return;
    }
    if (reqUrl.pathname === '/test-harness/teacher.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><meta charset="utf-8"></head><body>
        <dialog id="dialog"><div id="dialog-title"></div><div id="dialog-body"></div><div id="dialog-desc"></div></dialog>
        <dialog id="dialog-layer2"></dialog>
      </body></html>`);
      return;
    }
    if (reqUrl.pathname === '/phong-thi' || reqUrl.pathname.startsWith('/phong-thi/')) {
      const html = fs.readFileSync(path.join(ROOT, 'assets', 'exam-room.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    const cleanRel = reqUrl.pathname.replace(/^\/+/, '');
    const target = path.resolve(ROOT, cleanRel);
    if (!target.startsWith(ROOT) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mimeForPath(target) });
    res.end(fs.readFileSync(target));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function launchTestBrowser() {
  const execPath = await chromePath();
  if (!execPath) return null;
  return chromium.launch({
    headless: true,
    executablePath: execPath,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
}

async function closeTestBrowser(browser) {
  if (!browser) return;
  const proc = typeof browser.process === 'function' ? browser.process() : null;
  await Promise.race([
    browser.close().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 2500).unref?.()),
  ]);
  try {
    proc?.kill?.('SIGKILL');
  } catch {
    // ignore
  }
}

test('W11 UX-01: renderRichContent ho tro mathInline, codeBlock, code mark, strike, link, table, blockquote, heading, hr', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Tiêu đề' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '$HOME', marks: [{ type: 'code' }, { type: 'bold' }] },
          { type: 'text', text: ' va ' },
          { type: 'mathInline', attrs: { latex: 'x^2 + 1', display: false } },
          { type: 'text', text: ' ' },
          { type: 'mathInline', attrs: { latex: '\\frac{a}{b}', display: true } },
          { type: 'text', text: ' sai', marks: [{ type: 'strike' }] },
          {
            type: 'text',
            text: ' xem link',
            marks: [{ type: 'link', attrs: { href: 'https://example.org/doc' } }],
          },
          {
            type: 'text',
            text: ' xss link',
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
          },
        ],
      },
      { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Trích dẫn' }] }] },
      { type: 'horizontalRule' },
      { type: 'codeBlock', content: [{ type: 'text', text: 'const x = "$y";' }] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [{ type: 'text', text: 'Cột' }] },
              { type: 'tableCell', content: [{ type: 'text', text: 'Giá trị' }] },
            ],
          },
        ],
      },
    ],
  };

  const html = renderRichContent('', doc);
  assert.ok(html.includes('<h3'));
  assert.ok(html.includes('<code class="sr-inline-code">$HOME</code>'));
  assert.ok(html.includes('$x^2 + 1$'));
  assert.ok(html.includes('$$\\frac{a}{b}$$'));
  assert.ok(html.includes('<s> sai</s>') || html.includes('<s>sai</s>'));
  assert.ok(html.includes('href="https://example.org/doc"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(!html.includes('javascript:alert(1)'));
  assert.ok(html.includes('<blockquote'));
  assert.ok(html.includes('<hr'));
  assert.ok(html.includes('<pre class="sr-code-block"><code>const x = &quot;$y&quot;;</code></pre>'));
  assert.ok(html.includes('<table class="sr-table">'));

  const plainWithCode = renderRichContent('Biến `$PATH` và\n```js\nconst z = "$a";\n```\nxong', null);
  assert.ok(plainWithCode.includes('<code class="sr-inline-code">$PATH</code>'));
  assert.ok(plainWithCode.includes('<pre class="sr-code-block"><code>const z = &quot;$a&quot;;</code></pre>'));
});

test('W11 UX-02: safeImageSrc & q.images chan data:image/svg+xml, javascript:, //, /\\ va ..', () => {
  assert.equal(safeImageSrc('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(safeImageSrc('/assets/pic.webp'), '/assets/pic.webp');
  assert.equal(safeImageSrc('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(safeImageSrc('data:image/svg+xml,<svg/>'), '');
  assert.equal(safeImageSrc('javascript:alert(1)'), '');
  assert.equal(safeImageSrc('//evil.example.com/a.png'), '');
  assert.equal(safeImageSrc('/\\evil/a.png'), '');
  assert.equal(safeImageSrc('/assets/../secret.png'), '');

  const mediaHtml = renderQuestionMediaHTML(
    {
      images: [
        { data: 'data:image/svg+xml;base64,PHN2Zz4=', caption: 'XSS SVG' },
        { src: 'https://external.invalid/x.png', caption: 'External' },
        { src: '/assets/ok.jpg', caption: 'Hợp lệ' },
      ],
    },
    new Map(),
  );
  assert.ok(!mediaHtml.includes('XSS SVG'));
  assert.ok(!mediaHtml.includes('external.invalid'));
  assert.ok(mediaHtml.includes('src="/assets/ok.jpg"'));
});

test('W11 UX-03: q.tables render o dang object { text, doc } va { data/src, caption } khong ra [object Object]', () => {
  const html = renderQuestionMediaHTML(
    {
      tables: [
        {
          rows: [
            ['Mục', 'Chi tiết'],
            [
              {
                text: 'Văn bản phụ',
                doc: {
                  type: 'doc',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nội dung Rich', marks: [{ type: 'bold' }] }] }],
                },
              },
              {
                src: 'data:image/jpeg;base64,/9j/4AAQ',
                caption: 'Ảnh bảng',
              },
            ],
          ],
        },
      ],
    },
    new Map(),
  );
  assert.ok(!html.includes('[object Object]'));
  assert.ok(html.includes('<strong>Nội dung Rich</strong>'));
  assert.ok(html.includes('src="data:image/jpeg;base64,/9j/4AAQ"'));
  assert.ok(html.includes('<figcaption class="sr-muted" style="margin-top:2px;">Ảnh bảng</figcaption>'));
});

test('W11 UX-04: q.passageRichDoc va q.passageAudio (object/array) render doan van va audio card', () => {
  appState.audioState = {
    'pa-1': {
      fileId: 'pa-1',
      filename: 'nghe.mp3',
      url: '/api/rooms/public/attempts/a1/audio/pa-1',
      playsUsed: 0,
      playsRemaining: 2,
      maxPlays: 2,
      loading: false,
      activePlayback: false,
      error: '',
    },
  };
  const html = renderQuestionMediaHTML(
    {
      passageTitle: 'Đoạn hội thoại',
      passageRichDoc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Đọc đoạn Rich' }] }],
      },
      passageAudio: [{ fileId: 'pa-1', filename: 'nghe.mp3', maxPlays: 2 }],
    },
    new Map(),
  );
  assert.ok(html.includes('Đoạn hội thoại'));
  assert.ok(html.includes('Đọc đoạn Rich'));
  assert.ok(html.includes('data-audio-box="pa-1"'));
  assert.ok(html.includes('nghe.mp3'));
});

test('W11 UX-05: normalizeQuestionType dong bo Wave 9 alias va getQuestionChoiceGroup chuan NFC + bo PHAN CHUNG', () => {
  assert.equal(normalizeQuestionType('Trắc nghiệm'), 'mcq');
  assert.equal(normalizeQuestionType('multiple-choice'), 'mcq');
  assert.equal(normalizeQuestionType('Đúng / Sai'), 'truefalse');
  assert.equal(normalizeQuestionType('ĐS'), 'truefalse');
  assert.equal(normalizeQuestionType('Trả lời ngắn'), 'short');
  assert.equal(normalizeQuestionType('TLN'), 'short');
  assert.equal(normalizeQuestionType('Tự luận'), 'essay');
  assert.equal(normalizeQuestionType('TL'), 'essay');

  assert.equal(getQuestionChoiceGroup({ choiceGroup: 'PHẦN CHUNG' }), '');
  assert.equal(getQuestionChoiceGroup({ choiceGroup: 'No\u0323\u0069 dung  chung' }), '');
  assert.equal(getQuestionChoiceGroup({ track: 'Bắt buộc' }), '');
  assert.equal(getQuestionChoiceGroup({ choiceGroup: 'Common' }), '');

  const nfdTrack = 'Nha\u0301nh   Khoa  ho\u0323c';
  assert.equal(getQuestionChoiceGroup({ choiceGroup: nfdTrack }), 'Nhánh Khoa học');
  const groups = getExamChoiceGroups([
    { id: '1', choiceGroup: 'PHẦN CHUNG' },
    { id: '2', choiceGroup: 'Nha\u0301nh  A' },
    { id: '3', choiceGroup: 'nhánh a' },
    { id: '4', choiceGroup: 'Nhánh B' },
  ]);
  assert.deepEqual(groups, ['Nhánh A', 'Nhánh B']);
});

test('W11 UX-06: isAnswerValueNonEmpty va renderQuestionInputHTML giu ans === 0 cho short, chan mcq am & NaN/Inf', () => {
  assert.equal(isAnswerValueNonEmpty(0, 'mcq'), true);
  assert.equal(isAnswerValueNonEmpty(-1, 'mcq'), false);
  assert.equal(isAnswerValueNonEmpty(NaN, 'mcq'), false);
  assert.equal(isAnswerValueNonEmpty(0, 'short'), true);
  assert.equal(isAnswerValueNonEmpty(-2.5, 'short'), true);
  assert.equal(isAnswerValueNonEmpty(NaN, 'short'), false);
  assert.equal(isAnswerValueNonEmpty(Infinity, 'short'), false);

  appState.answers = { 'q-s0': 0 };
  const inputHtml = renderQuestionInputHTML({ id: 'q-s0', type: 'TLN', stem: 'Nhập 0' });
  assert.ok(inputHtml.includes('value="0"'));
});

test('W11 UX-07: renderResultReviewSectionHTML trung tinh cho cau ngoai nhanh va renderExamScreenHTML giu dem unanswered', () => {
  const revHtml = renderResultReviewSectionHTML({
    resultsAvailable: true,
    resultPolicy: 'full_explanation',
    questions: [
      {
        order: 1,
        type: 'mcq',
        stem: 'Ngoài nhánh 1',
        choiceGroup: 'Nhánh B',
        maxPointsP100: 100,
        earnedPointsP100: 0,
        studentResponse: null,
        inChosenTrack: false,
      },
      {
        order: 2,
        type: 'essay',
        stem: 'Ngoài nhánh TL',
        choiceGroup: 'Nhánh B',
        maxPointsP100: 300,
        earnedPointsP100: null,
        studentResponse: '',
        inChosenTrack: false,
      },
    ],
  });
  assert.ok(revHtml.includes('Không thuộc nhánh tính điểm'));
  assert.ok(!revHtml.includes('is-wrong'));
  assert.ok(!revHtml.includes('Chờ chấm tay'));

  // Confirm submit vẫn đếm tổng câu chưa làm trên toàn đề (tương thích uv64:621)
  appState.exam = {
    title: 'Đề 2 nhánh',
    questions: [
      { id: 'c1', type: 'mcq', stem: 'Chung', options: ['A', 'B', 'C', 'D'], choiceGroup: '' },
      { id: 'a1', type: 'mcq', stem: 'Nhánh A', options: ['A', 'B', 'C', 'D'], choiceGroup: 'Nhánh A' },
      { id: 'b1', type: 'mcq', stem: 'Nhánh B', options: ['A', 'B', 'C', 'D'], choiceGroup: 'Nhánh B' },
      { id: 'b2', type: 'mcq', stem: 'Nhánh B2', options: ['A', 'B', 'C', 'D'], choiceGroup: 'Nhánh B' },
    ],
  };
  appState.answers = { a1: 0 };
  appState.flagged = new Set();
  appState.confirmSubmitOpen = true;
  appState.attempt = { variantCode: '101' };
  const examHtml = renderExamScreenHTML();
  assert.ok(examHtml.includes('Em còn 3 câu chưa làm'));
  appState.confirmSubmitOpen = false;
});

test('W11 UX-08: renderResultReviewSectionHTML hien thi optionDocs va explanationDoc', () => {
  const html = renderResultReviewSectionHTML({
    resultsAvailable: true,
    resultPolicy: 'full_explanation',
    questions: [
      {
        order: 1,
        type: 'mcq',
        stem: 'Câu 1',
        options: ['Sai', 'Đúng'],
        optionDocs: [
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Doc Sai' }] }] },
          { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Doc Đúng', marks: [{ type: 'bold' }] }] }] },
        ],
        studentResponse: 0,
        correctAnswer: 1,
        maxPointsP100: 100,
        earnedPointsP100: 0,
        explanation: 'Giải thích chữ',
        explanationDoc: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Giải thích Rich', marks: [{ type: 'italic' }] }] }],
        },
      },
    ],
  });
  assert.ok(html.includes('Doc Sai'));
  assert.ok(html.includes('<strong>Doc Đúng</strong>'));
  assert.ok(html.includes('<em>Giải thích Rich</em>'));
});

test('W11 UX-09: csvEscapeCell & buildRoomCsvUTF8Bom trung hoa CSV Formula Injection nhung giu so am/duong', () => {
  assert.equal(csvEscapeCell('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
  assert.equal(csvEscapeCell('+1+1'), "'+1+1");
  assert.equal(csvEscapeCell('-2+cmd'), "'-2+cmd");
  assert.equal(csvEscapeCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(csvEscapeCell('\t=1+1'), "'\t=1+1");
  assert.equal(csvEscapeCell('\r=1+1'), '"\'\r=1+1"');
  // Số thuần (âm / dương / thập phân dấu chấm hoặc phẩy) KHÔNG bị chèn dấu nháy đơn
  assert.equal(csvEscapeCell('-5'), '-5');
  assert.equal(csvEscapeCell('-0.25'), '-0.25');
  assert.equal(csvEscapeCell('-0,25'), '"-0,25"');
  assert.equal(csvEscapeCell('+3.5'), '+3.5');

  const csv = buildRoomCsvUTF8Bom(
    { totalPointsP100: 1000 },
    [{ studentName: '=1+1', studentCode: '@HS', studentClass: '-10A', status: 'submitted', totalScoreP100: 850, gradingStatus: 'auto_graded' }],
  );
  assert.ok(csv.includes('"=1+1"') || csv.includes("'=1+1"));
  assert.ok(csv.includes("'@HS"));
  assert.ok(csv.includes("'-10A"));
  assert.ok(csv.includes('"8,5"'));
});

test('W11 UX-10: buildGradingTabHTML uu tien step.points hop le truoc pointsQ4: null va doc step.step/content', () => {
  const html = buildGradingTabHTML(
    {
      pendingCount: 1,
      gradedCount: 0,
      items: [
        {
          attemptId: 'att-1',
          questionId: 'q-e1',
          studentName: 'HS A',
          order: 1,
          maxPointsP100: 200,
          response: 'Bài viết',
          rubric: [
            { text: 'Ý đầu', points: 0.75, pointsQ4: null },
            { step: 'Ý hai', pointsQ4: 2 },
            { content: 'Ý ba phẩy', points: '0,5', pointsQ4: null },
          ],
        },
      ],
    },
    { id: 'r1', status: 'open', roomCode: 'ABCD12' },
    true,
  );
  assert.ok(html.includes('data-step-pts="0.75"'));
  assert.ok(html.includes('+0,75 đ'));
  assert.ok(html.includes('Ý hai'));
  assert.ok(html.includes('data-step-pts="0.5"'));
  assert.ok(html.includes('Ý ba phẩy'));
});

test('W11 UX-11: buildAnalyticsTabHTML va buildShellHTML su dung renderRichField va resolveExamMinutes kep [1..600]', () => {
  const anHtml = buildAnalyticsTabHTML(
    { id: 'r1', totalPointsP100: 1000 },
    {
      submittedCount: 1,
      avgScoreP100: 800,
      passRate: 100,
      needsManualCount: 0,
      questionStats: [
        {
          order: 1,
          questionId: 'q1',
          type: 'mcq',
          stem: '',
          richDoc: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Câu hỏi Rich Analytics' }] }],
          },
          attemptCount: 1,
          correctCount: 1,
          correctRate: 100,
        },
      ],
    },
  );
  assert.ok(anHtml.includes('Câu hỏi Rich Analytics'));

  const shellTooLong = buildShellHTML({ exam: () => ({ title: 'Đề 1', subject: 'Toán', grade: '12', minutes: 9999, questions: [{}] }) });
  assert.ok(shellTooLong.includes('600 phút'));
  const shellTooShort = buildShellHTML({ exam: () => ({ title: 'Đề 2', subject: 'Toán', grade: '12', minutes: -5, questions: [{}] }) });
  assert.ok(shellTooShort.includes('1 phút'));
});

test('W11 UX-12 (Chrome): export-google-forms xuat dung de cua phong dang chon va er-regrade-form bo qua answerText rong', async (t) => {
  const browser = await launchTestBrowser();
  if (!browser) {
    t.skip('Khong co trinh duyet Chromium de chay test Chrome.');
    return;
  }

  let regradeBodies = [];
  const harness = await startStaticHarness(async (req, reqUrl, rawBody, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (reqUrl.pathname === '/api/exports/preflight') {
      res.end(JSON.stringify({ ready: true, blockingIssues: [] }));
      return;
    }
    if (reqUrl.pathname === '/api/rooms') {
      res.end(
        JSON.stringify({
          rooms: [
            {
              id: 'room-A',
              examId: 'exam-A',
              roomCode: 'AAA111',
              title: 'Phòng Đề A',
              status: 'open',
              durationMinutes: 45,
              totalPointsP100: 1000,
              attemptCount: 0,
              needsManualCount: 0,
              joinPath: '/phong-thi/AAA111',
            },
          ],
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/api/rooms/room-A/qr.svg') {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
      return;
    }
    if (reqUrl.pathname === '/api/rooms/room-A' && req.method === 'GET') {
      res.end(
        JSON.stringify({
          room: {
            id: 'room-A',
            examId: 'exam-A',
            roomCode: 'AAA111',
            title: 'Phòng Đề A',
            status: 'open',
            durationMinutes: 35,
            totalPointsP100: 1000,
          },
          attempts: [],
          answerKeys: [
            {
              order: 1,
              questionId: 'qa-short',
              type: 'short',
              stem: 'Câu hỏi RIÊNG CỦA ĐỀ A',
              points: 2.5,
              answerText: '',
            },
          ],
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/api/rooms/room-A/regrade' && req.method === 'POST') {
      regradeBodies.push(JSON.parse(rawBody));
      res.end(JSON.stringify({ ok: true, regradedCount: 0 }));
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'unknown' }));
  });

  try {
    const page = await browser.newPage();
    await page.goto(`${harness.baseUrl}/test-harness/teacher.html`, { waitUntil: 'domcontentloaded' });
    const out = await page.evaluate(async () => {
      const { openExamRooms } = await import('/exam-rooms.js');
      const capturedTexts = [];
      const origCreate = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        if (blob && blob.type && blob.type.includes('text/plain')) {
          blob.text().then((txt) => capturedTexts.push(txt));
        }
        return origCreate(blob);
      };
      const ctx = {
        exam: () => ({
          id: 'exam-B',
          title: 'Đề B hoàn toàn khác',
          questions: [{ id: 'qb-1', type: 'mcq', stem: 'Câu hỏi SAI TỪ ĐỀ B', options: ['1', '2', '3', '4'], answer: 0 }],
        }),
        modal(title, html, desc) {
          document.getElementById('dialog-title').textContent = title;
          document.getElementById('dialog-body').innerHTML = html;
          document.getElementById('dialog-desc').textContent = desc;
          const d = document.getElementById('dialog');
          if (!d.open && d.showModal) d.showModal();
        },
        toast() {},
        workspaceHeaders: () => ({ 'X-Test-Owner': 't1' }),
      };
      await openExamRooms(ctx, { preferredRoomId: 'room-A', tab: 'share' });
      const expBtn = document.querySelector('[data-er-action="export-google-forms"]');
      expBtn.click();
      await new Promise((r) => setTimeout(r, 150));

      // Chuyển sang tab keys và submit er-regrade-form với ô answerText rỗng
      document.querySelector('[data-er-action="switch-tab"][data-tab="keys"]').click();
      await new Promise((r) => setTimeout(r, 150));
      const form = document.getElementById('er-regrade-form');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 150));
      return capturedTexts;
    });

    assert.equal(out.length, 1);
    assert.ok(out[0].includes('Câu hỏi RIÊNG CỦA ĐỀ A'));
    assert.ok(!out[0].includes('Câu hỏi SAI TỪ ĐỀ B'));
    assert.equal(regradeBodies.length, 1);
    assert.equal('answerText' in regradeBodies[0].questions[0], false);
  } finally {
    await closeTestBrowser(browser);
    await harness.close();
  }
});

test('W11 UX-13 (Chrome): modalSessionEpoch & originExamId chan QR blob leak sau close va chan doi de khi tao phong', async (t) => {
  const browser = await launchTestBrowser();
  if (!browser) {
    t.skip('Khong co trinh duyet Chromium de chay test Chrome.');
    return;
  }

  let releaseQr;
  const qrHold = new Promise((r) => {
    releaseQr = r;
  });
  const createPayloads = [];
  const harness = await startStaticHarness(async (req, reqUrl, rawBody, res) => {
    if (reqUrl.pathname === '/api/rooms/r1/qr.svg') {
      await qrHold;
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (reqUrl.pathname === '/api/exports/preflight') {
      res.end(JSON.stringify({ ready: true, blockingIssues: [] }));
      return;
    }
    if (reqUrl.pathname === '/api/rooms' && req.method === 'GET') {
      res.end(
        JSON.stringify({
          rooms: [
            {
              id: 'r1',
              examId: 'exam-1',
              roomCode: 'QRLEAK',
              title: 'QR Room',
              status: 'open',
              joinPath: '/phong-thi/QRLEAK',
            },
          ],
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/api/rooms' && req.method === 'POST') {
      createPayloads.push(JSON.parse(rawBody));
      res.writeHead(201);
      res.end(JSON.stringify({ id: 'new', roomCode: 'NEW123' }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });

  try {
    const page = await browser.newPage();
    await page.goto(`${harness.baseUrl}/test-harness/teacher.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const { openExamRooms } = await import('/exam-rooms.js');
      window.__w11SvgBlobs = 0;
      const origCreate = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        if (blob && blob.type && blob.type.includes('svg')) window.__w11SvgBlobs += 1;
        return origCreate(blob);
      };
      window.__w11ActiveExam = { id: 'exam-1', title: 'Đề 1', minutes: 45, questions: [{ id: 'q1' }] };
      window.__w11Ctx = {
        exam: () => window.__w11ActiveExam,
        modal(title, html, desc) {
          document.getElementById('dialog-title').textContent = title;
          document.getElementById('dialog-body').innerHTML = html;
          document.getElementById('dialog-desc').textContent = desc;
          const d = document.getElementById('dialog');
          if (!d.open && d.showModal) d.showModal();
        },
        toast() {},
        workspaceHeaders: () => ({ 'X-Test-Owner': 't1' }),
      };
      window.__w11OpenPromise = openExamRooms(window.__w11Ctx, { preferredRoomId: 'r1', openCreate: true });
      await new Promise((r) => setTimeout(r, 80));
      // Đóng modal TRƯỚC khi request QR hoàn tất
      document.getElementById('dialog').close();
    });
    releaseQr();
    const res = await page.evaluate(async () => {
      await window.__w11OpenPromise;
      await new Promise((r) => setTimeout(r, 80));
      const qrBlobsAfterClose = window.__w11SvgBlobs;

      const { openExamRooms } = await import('/exam-rooms.js');
      await openExamRooms(window.__w11Ctx, { openCreate: true });
      // Đổi sang exam-2 trong khi modal ghim originExamId = 'exam-1'
      window.__w11ActiveExam = { id: 'exam-2', title: 'Đề 2', minutes: 45, questions: [{ id: 'q2' }] };
      const form = document.getElementById('er-create-form');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 120));
      const errText = document.getElementById('exam-rooms-shell')?.textContent || '';
      return { qrBlobsAfterClose, errText };
    });
    assert.equal(res.qrBlobsAfterClose, 0);
    assert.ok(res.errText.includes('đã thay đổi'));
    assert.equal(createPayloads.length, 0);
  } finally {
    await closeTestBrowser(browser);
    await harness.close();
  }
});

test('W11 UX-14 (Chrome): student portal input goi syncExamProgressUI va escapeSelectorAttr ho tro ky tu dac biet trong qid', async (t) => {
  const browser = await launchTestBrowser();
  if (!browser) {
    t.skip('Khong co trinh duyet Chromium de chay test Chrome.');
    return;
  }

  const specialQid = 'q:id/1[a].b"';
  const harness = await startStaticHarness(async (req, reqUrl, rawBody, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (reqUrl.pathname === '/api/rooms/public/SP1234') {
      res.end(
        JSON.stringify({
          id: 'r-sp',
          roomCode: 'SP1234',
          title: 'Phòng ký tự đặc biệt',
          status: 'open',
          mode: 'exam',
          durationMinutes: 30,
          questionCount: 2,
          totalPointsP100: 1000,
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/api/rooms/public/SP1234/join' && req.method === 'POST') {
      res.writeHead(201);
      res.end(
        JSON.stringify({
          attemptId: 'att-sp-1',
          attemptToken: 'tok-sp-1',
          attemptNo: 1,
          variantCode: '101',
          status: 'in_progress',
          startedAt: Date.now(),
          expiresAt: Date.now() + 1800_000,
          room: { id: 'r-sp', roomCode: 'SP1234', title: 'Phòng ký tự đặc biệt', status: 'open' },
          exam: {
            title: 'Đề Special ID',
            questions: [
              { id: specialQid, type: 'short', stem: 'Câu ngắn 1', points: 5 },
              { id: 'q-ess:2', type: 'essay', stem: 'Câu tự luận 2', points: 5 },
            ],
          },
        }),
      );
      return;
    }
    res.end(JSON.stringify({ ok: true, serverNow: Date.now() }));
  });

  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(`${harness.baseUrl}/phong-thi/SP1234`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#sr-join-form');
    await page.fill('input[name="studentName"]', 'Học Sinh Test');
    await page.click('#sr-join-form button[type="submit"]');
    await page.waitForSelector('.sr-short-input');

    // Chuyển chế độ all để test escapeSelectorAttr trên [data-q-card="..."] và [data-word-count="..."]
    await page.click('[data-sr-action="view-mode"][data-mode="all"]');
    await page.fill('.sr-short-input', '42');
    const progAfterShort = await page.textContent('.sr-header-sub');
    assert.ok(progAfterShort.includes('Đã làm 1/2 câu'));
    assert.equal(await page.locator('.sr-qnum-btn[data-idx="0"]').evaluate((el) => el.classList.contains('is-answered')), true);

    await page.fill('.sr-essay-input', 'Một hai ba bốn');
    const progAfterEssay = await page.textContent('.sr-header-sub');
    assert.ok(progAfterEssay.includes('Đã làm 2/2 câu'));
    const wcText = await page.textContent('[data-word-count="q-ess:2"]');
    assert.equal(wcText.trim(), '4 từ');

    // Nhấn nút bản đồ câu hỏi cho specialQid để kiểm tra scroll/escapeSelectorAttr không ném SyntaxError
    await page.click('.sr-qnum-btn[data-idx="0"]');
    assert.deepEqual(errors, []);
  } finally {
    await closeTestBrowser(browser);
    await harness.close();
  }
});

test('W11 UX-15 (Chrome): resumeAttemptByToken goi ngay flushAnswers khi khoi phuc draft.answers offline', async (t) => {
  const browser = await launchTestBrowser();
  if (!browser) {
    t.skip('Khong co trinh duyet Chromium de chay test Chrome.');
    return;
  }

  const savedPutPayloads = [];
  const harness = await startStaticHarness(async (req, reqUrl, rawBody, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (reqUrl.pathname === '/api/rooms/public/DR1234') {
      res.end(
        JSON.stringify({
          id: 'r-dr',
          roomCode: 'DR1234',
          title: 'Draft Sync Room',
          status: 'open',
          mode: 'exam',
          durationMinutes: 30,
          questionCount: 1,
          totalPointsP100: 1000,
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/api/rooms/public/attempts/att-draft-1' && req.method === 'GET') {
      res.end(
        JSON.stringify({
          attemptId: 'att-draft-1',
          attemptNo: 1,
          variantCode: '101',
          status: 'in_progress',
          startedAt: Date.now() - 10000,
          expiresAt: Date.now() + 1800_000,
          room: { id: 'r-dr', roomCode: 'DR1234', title: 'Draft Sync Room', status: 'open' },
          exam: {
            title: 'Đề Offline',
            questions: [{ id: 'q1', type: 'short', stem: 'Câu 1', points: 10 }],
          },
          answers: {},
        }),
      );
      return;
    }
    if (reqUrl.pathname === '/api/rooms/public/attempts/att-draft-1/answers' && req.method === 'PUT') {
      savedPutPayloads.push(JSON.parse(rawBody));
      res.end(JSON.stringify({ ok: true, savedCount: 1, serverNow: Date.now() }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });

  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      localStorage.setItem(
        'mach_room_session_DR1234',
        JSON.stringify({ attemptId: 'att-draft-1', attemptToken: 'tok-draft-1', savedAt: Date.now() }),
      );
      localStorage.setItem(
        'mach_room_draft_att-draft-1',
        JSON.stringify({ answers: { q1: '99' }, flagged: [] }),
      );
    });
    await page.goto(`${harness.baseUrl}/phong-thi/DR1234`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sr-short-input');
    // Chờ ngắn (300ms << 25000ms periodicBackupTimer) -> flushAnswers() phải bắn PUT ngay khi resume
    await new Promise((r) => setTimeout(r, 350));
    assert.equal(savedPutPayloads.length >= 1, true);
    assert.equal(savedPutPayloads[0].answers.q1, '99');
  } finally {
    await closeTestBrowser(browser);
    await harness.close();
  }
});

test('W11 UX-16 (Chrome): window.renderMathInElement nhan ignoredTags tren ca exam-rooms.js va assets/exam-room.js', async (t) => {
  const browser = await launchTestBrowser();
  if (!browser) {
    t.skip('Khong co trinh duyet Chromium de chay test Chrome.');
    return;
  }

  const harness = await startStaticHarness(async (_req, reqUrl, _rawBody, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (reqUrl.pathname === '/api/exports/preflight') {
      res.end(JSON.stringify({ ready: true, blockingIssues: [] }));
      return;
    }
    if (reqUrl.pathname === '/api/rooms') {
      res.end(JSON.stringify({ rooms: [] }));
      return;
    }
    res.end(JSON.stringify({}));
  });

  try {
    const page = await browser.newPage();
    await page.goto(`${harness.baseUrl}/test-harness/teacher.html`, { waitUntil: 'domcontentloaded' });
    const katexOpts = await page.evaluate(async () => {
      const captured = [];
      window.renderMathInElement = (_el, opts) => {
        captured.push(opts);
      };
      const { openExamRooms } = await import('/exam-rooms.js');
      await openExamRooms({
        exam: () => ({ id: 'e1', title: 'K', minutes: 45, questions: [] }),
        modal(t, html, d) {
          document.getElementById('dialog-title').textContent = t;
          document.getElementById('dialog-body').innerHTML = html;
          document.getElementById('dialog-desc').textContent = d;
          document.getElementById('dialog').showModal?.();
        },
        toast() {},
        workspaceHeaders: () => ({}),
      });
      return captured[0] || null;
    });
    assert.ok(katexOpts);
    assert.ok(Array.isArray(katexOpts.ignoredTags));
    assert.ok(katexOpts.ignoredTags.includes('code'));
    assert.ok(katexOpts.ignoredTags.includes('pre'));
    assert.ok(Array.isArray(katexOpts.ignoredClasses));
    assert.ok(katexOpts.ignoredClasses.includes('katex'));
  } finally {
    await closeTestBrowser(browser);
    await harness.close();
  }
});

test('W11 UX-17: buildGoogleFormsAppsScript dung title phong va trich plain stem tu richDoc + pointsQ4', () => {
  const gs = buildGoogleFormsAppsScript(
    {
      id: 'ex-gf',
      title: 'Đề gốc',
      minutes: 45,
      questions: [
        {
          type: 'mcq',
          stem: '',
          richDoc: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'Tính ' },
                  { type: 'mathInline', attrs: { latex: '2+2' } },
                ],
              },
            ],
          },
          options: ['3', '4', '5', '6'],
          answer: 1,
          points: null,
          pointsQ4: 6,
        },
      ],
    },
    { roomCode: 'GF9999', title: 'Phòng Google Forms', durationMinutes: 30 },
  );
  assert.ok(gs.includes('Phòng Google Forms'));
  assert.ok(gs.includes('30 phút'));
  assert.ok(gs.includes('Tính $2+2$'));
  assert.ok(gs.includes('"points": 6'));
});

test('W11 UX-18: escapeSelectorAttr an toan khi CSS.escape khong ton tai va giu dung gia tri khop selector', () => {
  assert.equal(escapeSelectorAttr('q"1\\2'), 'q\\"1\\\\2');
  assert.equal(escapeSelectorAttr('q:normal_1'), 'q:normal_1');
});
