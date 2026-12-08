import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../core.js';
import {buildStudioPrintHTML, renderStudioViewerHTML} from '../studio-panel.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const XSS = '<script>alert(1)</script>';
const FORMULA = '$y = \\frac{x+1}{2}$';

function assertSafeLatexHtml(html, contextLabel) {
  assert.match(html, /<span class="katex">/, `${contextLabel}: phải render KaTeX`);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, `${contextLabel}: phải escape XSS`);
  assert.doesNotMatch(html, /<script>alert/, `${contextLabel}: không được còn thẻ script thô`);
}

test('Round 18 Unit: renderStudioViewerHTML render KaTeX và escape XSS cho cả 3 loại Studio', () => {
  const flashcards = {
    id: 'fc-r18',
    kind: 'flashcards',
    title: 'Thẻ công thức',
    items: [
      {
        id: 'c1',
        front: `Tìm hệ số góc của ${FORMULA}\nGhi chú: ${XSS}`,
        back: `Dùng công thức \\(S = \\pi r^2\\)\nCảnh báo: ${XSS}`,
      },
    ],
  };

  const frontHtml = renderStudioViewerHTML(flashcards, {cardIndex: 0, flipped: false});
  const frontText = frontHtml.match(/<span class="studio-flashcard-text">([\s\S]*?)<\/span>\s*<span class="studio-flashcard-hint"/)?.[1] || '';
  assertSafeLatexHtml(frontText, 'flashcards mặt trước');
  assert.match(frontText, /<br>/, 'flashcards mặt trước phải giữ ngắt dòng');

  const backHtml = renderStudioViewerHTML(flashcards, {cardIndex: 0, flipped: true});
  const backText = backHtml.match(/<span class="studio-flashcard-text">([\s\S]*?)<\/span>\s*<span class="studio-flashcard-hint"/)?.[1] || '';
  assertSafeLatexHtml(backText, 'flashcards mặt sau');
  assert.match(backText, /<br>/, 'flashcards mặt sau phải giữ ngắt dòng');

  const draftQuiz = {
    id: 'dq-r18',
    kind: 'draft_quiz',
    title: 'Trắc nghiệm nháp KaTeX',
    questions: [
      {
        id: 'q1',
        stem: `Xét đường thẳng ${FORMULA} và ${XSS}`,
        options: [`Hệ số ${FORMULA}`, `Đáp án B ${XSS}`, '\\(x = -1\\)', 'Cả A và C'],
        answer: 0,
        explanation: `Vì ${FORMULA} có tử là x + 1\nKiểm tra ${XSS}`,
      },
      {
        id: 'q2',
        prompt: `Dạng prompt fallback: $$\\int_0^1 x\\,dx = \\frac{1}{2}$$`,
        options: ['Đúng', 'Sai'],
        answer: 0,
      },
    ],
  };

  const quizHtml = renderStudioViewerHTML(draftQuiz, {showAnswers: true});
  const stemMatch = quizHtml.match(/<p class="studio-draft-stem">([\s\S]*?)<\/p>/)?.[1] || '';
  const optsMatch = quizHtml.match(/<ol class="studio-draft-options">([\s\S]*?)<\/ol>/)?.[1] || '';
  const ansMatch = quizHtml.match(/<div class="studio-draft-answer"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '';
  assertSafeLatexHtml(stemMatch, 'draft_quiz stem');
  assertSafeLatexHtml(optsMatch, 'draft_quiz options');
  assertSafeLatexHtml(ansMatch, 'draft_quiz explanation');
  assert.match(ansMatch, /<br>/, 'draft_quiz explanation phải giữ ngắt dòng');
  assert.match(quizHtml, /katex-display/, 'draft_quiz prompt display math phải render KaTeX');

  const guideSectionsHtml = renderStudioViewerHTML({
    id: 'sg-r18-1',
    kind: 'study_guide',
    title: 'Đề cương phần mục',
    sections: [
      {
        heading: `Chủ đề ${FORMULA} ${XSS}`,
        summary: `Tóm tắt ${FORMULA}\nÝ chính ${XSS}`,
        bullets: [`Hệ thức \\[a^2 + b^2 = c^2\\] và ${XSS}`],
      },
    ],
  });
  assertSafeLatexHtml(guideSectionsHtml, 'study_guide sections');
  assert.match(guideSectionsHtml, /<br>/, 'study_guide summary phải giữ ngắt dòng');

  const guideContentHtml = renderStudioViewerHTML({
    id: 'sg-r18-2',
    kind: 'study_guide',
    title: 'Đề cương content thuần',
    content: `Nội dung chính: ${FORMULA}\nDòng hai ${XSS}`,
  });
  assertSafeLatexHtml(guideContentHtml, 'study_guide content');
  assert.match(guideContentHtml, /<br>/, 'study_guide content phải giữ ngắt dòng');
});

test('Round 18 Unit: buildStudioPrintHTML render KaTeX, escape XSS và chèn stylesheet KaTeX khi chạy trên HTTP(S)', () => {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  try {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: {origin: 'http://127.0.0.1:4199'},
    });

    const guidePrint = buildStudioPrintHTML({
      kind: 'study_guide',
      title: `Phiếu ôn ${XSS}`,
      sections: [{heading: 'Mục 1', summary: `${FORMULA}\n${XSS}`, bullets: [`Ý ${FORMULA}`]}],
    });
    assertSafeLatexHtml(guidePrint, 'print study_guide sections');
    assert.match(guidePrint, /<link rel="stylesheet" href="http:\/\/127\.0\.0\.1:4199\/assets\/katex\/katex\.min\.css">/);

    const contentPrint = buildStudioPrintHTML({
      kind: 'study_guide',
      title: 'Phiếu content',
      content: `Tóm tắt ${FORMULA}\n${XSS}`,
    });
    assertSafeLatexHtml(contentPrint, 'print study_guide content');

    const cardPrint = buildStudioPrintHTML({
      kind: 'flashcards',
      title: 'Phiếu thẻ',
      items: [{front: `${FORMULA} ${XSS}`, back: `Đáp án ${FORMULA} ${XSS}`}],
    });
    assertSafeLatexHtml(cardPrint, 'print flashcards');

    const quizPrint = buildStudioPrintHTML({
      kind: 'draft_quiz',
      title: 'Phiếu trắc nghiệm',
      questions: [{stem: `Câu 1: ${FORMULA} ${XSS}`, options: [`${FORMULA}`, `B ${XSS}`]}],
    });
    assertSafeLatexHtml(quizPrint, 'print draft_quiz');

    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: {origin: 'javascript:alert(1)'},
    });
    const noBadLink = buildStudioPrintHTML({kind: 'study_guide', title: 'Test', content: FORMULA});
    assert.doesNotMatch(noBadLink, /javascript:alert/);
  } finally {
    if (prevDescriptor) Object.defineProperty(globalThis, 'location', prevDescriptor);
    else delete globalThis.location;
  }
});

test('Round 18 Source: modal xung đột 2 tab dùng nút phụ có viền đồng nhất, không dùng ghost', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const conflictBlock = appSrc.match(/case 'save-conflict':\s*\{([\s\S]*?)break;\s*\}/)?.[1] || '';
  assert.ok(conflictBlock, 'Phải tìm thấy nhánh save-conflict trong app.js');
  const compactBlock = conflictBlock.replace(/,\s+/g, ',');
  assert.match(compactBlock, /button\('save-conflict-resolve','Mở bản đã lưu','','data-mode="remote"'\)/);
  assert.match(compactBlock, /button\('save-conflict-resolve','Lưu đè bản đang soạn','','data-mode="keep-exam"'\)/);
  assert.match(compactBlock, /button\('save-conflict-resolve','Lưu bản này thành đề riêng','','data-mode="save-as-copy"'\)/);
  assert.match(compactBlock, /button\('save-conflict-resolve','Gộp sửa đổi cả 2 cửa sổ','primary','data-mode="merge-exam"'\)/);
  assert.doesNotMatch(conflictBlock, /'ghost'/);
});

test('Round 18 Chrome + FastAPI: Studio KaTeX viewer + phiếu in A4 và style nút modal xung đột 2 tab', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r18-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-r18-1';
    seedExam.title = 'Đề kiểm thử Vòng 18';
    seedExam.grade = '10';
    seedExam.minutes = 45;
    seedExam.assistantSources = ['doc-r18'];
    seedExam.docs = [
      {
        id: 'doc-r18',
        name: 'Tai_lieu_Toan_10.txt',
        version: 1,
        kind: 'text',
        text: `Phương trình đường thẳng ${FORMULA}`,
        pages: [{number: 1, text: `Phương trình đường thẳng ${FORMULA}`}],
      },
    ];

    const stateRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: seedExam.id,
          exams: [seedExam],
          trash: [],
          prefs: [],
        },
      }),
    });
    assert.equal(stateRes.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.route('**/api/exams/*/studio*', async route => {
      const req = route.request();
      if (req.method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            examId: seedExam.id,
            artifacts: [
              {
                id: 'art-r18-quiz',
                examId: seedExam.id,
                kind: 'draft_quiz',
                title: 'Trắc nghiệm KaTeX R18',
                sources: [{sourceId: 'doc-r18', name: 'Tai_lieu_Toan_10.txt', version: 1}],
                questions: [
                  {
                    id: 'dq-1',
                    type: 'mcq',
                    level: 0,
                    topic: 'Hàm số',
                    stem: `Cho đường thẳng ${FORMULA}. Giá trị y tại x = 1 là?`,
                    options: [`${FORMULA}`, '$y = 2$', '$y = 0$', '$y = -1$'],
                    answer: 0,
                    explanation: `Thay x = 1 vào ${FORMULA} được y = 1.`,
                  },
                ],
              },
              {
                id: 'art-r18-cards',
                examId: seedExam.id,
                kind: 'flashcards',
                title: 'Thẻ KaTeX R18',
                sources: [{sourceId: 'doc-r18', name: 'Tai_lieu_Toan_10.txt', version: 1}],
                items: [
                  {
                    id: 'c1',
                    front: `Công thức mặt trước: ${FORMULA}`,
                    back: `Công thức mặt sau: \\(S = \\pi r^2\\)`,
                  },
                ],
              },
            ],
          }),
        });
      }
      return route.fallback();
    });

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('[data-studio-tab]').waitFor({state: 'visible', timeout: 10000});
    await page.locator('[data-studio-tab]').click();
    await page.locator('[data-studio-open="art-r18-quiz"]').waitFor({state: 'visible', timeout: 5000});
    await page.locator('[data-studio-open="art-r18-quiz"]').click();
    await page.locator('.studio-viewer[data-artifact-kind="draft_quiz"]').waitFor({state: 'visible', timeout: 5000});
    await page.locator('[data-studio-toggle-answers]').click();
    await page.locator('[data-studio-draft-answer] .katex').waitFor({state: 'visible', timeout: 3000});

    const viewerStats = await page.evaluate(() => {
      const stemClone = document.querySelector('.studio-draft-stem')?.cloneNode(true);
      stemClone?.querySelectorAll('.katex').forEach(k => k.remove());
      return {
        stemKatex: document.querySelectorAll('.studio-draft-stem .katex').length,
        optionKatex: document.querySelectorAll('.studio-draft-options .katex').length,
        answerKatex: document.querySelectorAll('.studio-draft-answer .katex').length,
        plainOutsideKatex: stemClone?.textContent || '',
      };
    });
    assert.ok(viewerStats.stemKatex >= 1, 'Stem trong viewer phải có .katex');
    assert.ok(viewerStats.optionKatex >= 4, 'Các phương án trong viewer phải có .katex');
    assert.ok(viewerStats.answerKatex >= 1, 'Giải thích đáp án trong viewer phải có .katex');
    assert.ok(!viewerStats.plainOutsideKatex.includes('\\frac') && !viewerStats.plainOutsideKatex.includes('$'), 'Không được lộ mã LaTeX \\frac thô ngoài .katex');

    await page.locator('[data-studio-open="art-r18-cards"]').click();
    await page.locator('.studio-viewer[data-artifact-kind="flashcards"]').waitFor({state: 'visible', timeout: 5000});
    assert.ok(await page.locator('.studio-flashcard-text .katex').count() >= 1, 'Flashcard mặt trước phải có .katex');
    await page.locator('[data-studio-flip]').click();
    await page.locator('.studio-flashcard-stage.is-flipped .studio-flashcard-text .katex').waitFor({state: 'visible', timeout: 3000});

    const [printPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('[data-studio-print]').click(),
    ]);
    await printPopup.waitForLoadState('domcontentloaded');
    const printStats = await printPopup.evaluate(() => ({
      hasKatexLink: Boolean(document.querySelector('link[href*="/assets/katex/katex.min.css"]')),
      katexCount: document.querySelectorAll('.katex').length,
    }));
    assert.equal(printStats.hasKatexLink, true, 'Phiếu in A4 phải nạp katex.min.css');
    assert.ok(printStats.katexCount >= 2, 'Phiếu in A4 phải render các công thức KaTeX');
    await printPopup.close();

    // Đóng Studio viewer, tạo xung đột 409 thật từ cửa sổ khác rồi mở modal Chọn bản đề để tiếp tục
    await page.locator('[data-studio-viewer-close]').click();
    const remoteRes = await page.request.get(`${base}/api/kv?key=state`);
    assert.equal(remoteRes.status(), 200);
    const remote = await remoteRes.json();
    remote.value.exams.find(e => e.id === remote.value.current).title = 'Bản lưu từ cửa sổ khác';
    const write = await page.request.put(`${base}/api/kv`, {
      headers: {Origin: base, 'If-Match': String(remote.revision)},
      data: {key: 'state', value: remote.value},
    });
    assert.ok(write.ok(), await write.text());

    await page.locator('.header-title').fill('Bản đang soạn ở cửa sổ hiện tại');
    await page.locator('.header-title').press('Tab');
    await page.getByRole('button', {name: 'Chọn bản để tiếp tục'}).click();
    await page.locator('#dialog [data-action="save-conflict-resolve"][data-mode="remote"]').waitFor({state: 'visible'});

    const btnStyles = await page.evaluate(() => {
      const modes = ['remote', 'keep-exam', 'save-as-copy', 'merge-exam'];
      return Object.fromEntries(modes.map(mode => {
        const el = document.querySelector(`#dialog [data-action="save-conflict-resolve"][data-mode="${mode}"]`);
        const cs = el ? getComputedStyle(el) : null;
        return [mode, el ? {
          className: el.className,
          borderStyle: cs.borderTopStyle,
          borderWidth: parseFloat(cs.borderTopWidth),
          borderColor: cs.borderTopColor,
          backgroundColor: cs.backgroundColor,
        } : null];
      }));
    });

    for (const mode of ['remote', 'keep-exam', 'save-as-copy']) {
      assert.ok(btnStyles[mode], `Thiếu nút ${mode}`);
      assert.equal(btnStyles[mode].className.includes('ghost'), false, `Nút ${mode} không được mang class ghost`);
      assert.notEqual(btnStyles[mode].borderStyle, 'none', `Nút ${mode} phải có viền`);
      assert.ok(btnStyles[mode].borderWidth >= 1, `Nút ${mode} phải có độ dày viền >= 1px`);
      assert.notEqual(btnStyles[mode].borderColor, 'rgba(0, 0, 0, 0)', `Nút ${mode} phải có màu viền hiển thị`);
      assert.equal(btnStyles[mode].borderColor, btnStyles['save-as-copy'].borderColor, `Viền nút ${mode} phải đồng bộ với save-as-copy`);
      assert.equal(btnStyles[mode].backgroundColor, btnStyles['save-as-copy'].backgroundColor, `Nền nút ${mode} phải đồng bộ với save-as-copy`);
    }
    assert.equal(btnStyles['merge-exam'].className.includes('primary'), true, 'Nút gộp 2 cửa sổ vẫn giữ primary');
    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
