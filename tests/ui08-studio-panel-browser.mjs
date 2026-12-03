import assert from 'node:assert/strict';
import {mkdir, mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank} from '../core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'soande-ui08-'));
const artifacts = process.env.UI08_ARTIFACTS || process.env.QA_SCREENSHOT_DIR || dataDir;
await mkdir(artifacts, {recursive: true});

const server = await startWorkspaceServer(dataDir);
let browser;

function makeFixtureState() {
  const now = Date.now();
  const examA = Object.assign(blank('Toán'), {
    id: 'ui08-exam-a',
    revision: 1,
    title: 'ĐỀ A · STUDIO HỌC LIỆU UI08',
    school: 'Trường THPT Chu Văn An',
    subject: 'Toán',
    grade: '10',
    minutes: 45,
    mode: 'teacher',
    workflowStatus: 'draft',
    updatedAt: now,
    sourceSendConsent: false,
    strictTeacherOnly: false,
    allowCustomSources: false,
    assistantSources: ['ui08-doc-1', 'ui08-doc-2'],
    assistantSourcePages: {},
    docs: [
      {
        id: 'ui08-doc-1',
        name: 'Bài giảng Hệ thức lượng tam giác.docx',
        kind: 'docx',
        version: 2,
        sourceOrigin: 'teacher_upload',
        updatedAt: now,
        pages: [{number: 1, text: 'Định lí côsin: a² = b² + c² - 2bc cos A dùng để tính cạnh và góc tam giác.'}],
        text: 'Định lí côsin: a² = b² + c² - 2bc cos A dùng để tính cạnh và góc tam giác.',
      },
      {
        id: 'ui08-doc-2',
        name: 'Phiếu bài tập Hình học 10.pdf',
        kind: 'pdf',
        version: 1,
        sourceOrigin: 'teacher_upload',
        updatedAt: now,
        pages: [{number: 1, text: 'Công thức Heron tính diện tích tam giác S = sqrt(p(p-a)(p-b)(p-c)).'}],
        text: 'Công thức Heron tính diện tích tam giác S = sqrt(p(p-a)(p-b)(p-c)).',
      },
    ],
    sections: [
      {
        id: 'ui08-sec-1',
        type: 'mcq',
        title: 'PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN',
        instructions: 'Chọn đáp án đúng.',
        pointsPerQuestion: 5,
      },
    ],
    questions: [
      {
        id: 'ui08-q-original-1',
        sectionId: 'ui08-sec-1',
        type: 'mcq',
        level: 'Nhận biết',
        points: 5,
        topic: 'Hệ thức lượng',
        stem: 'Câu gốc Đề A: Trong tam giác ABC, công thức nào là định lí côsin?',
        options: ['a² = b² + c² - 2bc cos A', 'a² = b² + c²', 'a = b + c', 'S = abc'],
        answer: 'A',
        answerKnown: true,
        explanation: 'Theo định lí côsin.',
      },
    ],
    chat: [],
  });
  const examB = Object.assign(blank('Toán'), {
    id: 'ui08-exam-b',
    revision: 1,
    title: 'ĐỀ B · CÔ LẬP STUDIO',
    subject: 'Toán',
    grade: '10',
    minutes: 45,
    docs: [],
    assistantSources: [],
    sections: [
      {
        id: 'ui08-sec-b1',
        type: 'mcq',
        title: 'PHẦN I. TRẮC NGHIỆM',
        instructions: 'Chọn đáp án đúng.',
        pointsPerQuestion: 5,
      },
    ],
    questions: [
      {
        id: 'ui08-qb-original-1',
        sectionId: 'ui08-sec-b1',
        type: 'mcq',
        level: 'Nhận biết',
        points: 5,
        topic: 'Hình học',
        stem: 'Câu gốc Đề B: Tính diện tích hình vuông cạnh 4 cm.',
        options: ['16 cm²', '8 cm²', '12 cm²', '4 cm²'],
        answer: 'A',
        answerKnown: true,
        explanation: '4 × 4 = 16.',
      },
    ],
    chat: [],
  });
  return {
    version: 1,
    current: examA.id,
    exams: [examA, examB],
    prefs: [],
    trash: [],
  };
}

try {
  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  const context = await browser.newContext({viewport: {width: 1280, height: 720}});
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', err => pageErrors.push(err.message));

  const saved = await (await page.request.get(`${server.base}/api/kv?key=state`)).json();
  const saveRes = await page.request.put(`${server.base}/api/kv`, {
    headers: {Origin: server.base, 'If-Match': String(saved.revision ?? 0)},
    data: {key: 'state', value: makeFixtureState()},
  });
  assert.ok(saveRes.ok(), `Không nạp được fixture UI08: ${await saveRes.text()}`);

  // Giả lập chuẩn hợp đồng BE14 /api/exams/{exam_id}/studio (lưu bền theo examId qua reload)
  const studioStore = new Map();
  let failStudyGuideOnce = true;
  let seq = 1;
  const recordedPosts = [];

  await page.route('**/api/exams/*/studio**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const match = url.pathname.match(/^\/api\/exams\/([^/]+)\/studio(?:\/([^/]+))?$/);
    if (!match) return route.fallback();
    const examId = decodeURIComponent(match[1]);
    const artId = match[2] ? decodeURIComponent(match[2]) : '';
    const list = studioStore.get(examId) || [];

    if (req.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({examId, artifacts: list}),
      });
    }

    if (req.method() === 'DELETE') {
      const next = list.filter(a => a.id !== artId);
      studioStore.set(examId, next);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ok: true, deletedId: artId}),
      });
    }

    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}');
      recordedPosts.push({examId, body});
      await new Promise(r => setTimeout(r, 120));

      if (body.kind === 'study_guide' && failStudyGuideOnce) {
        failStudyGuideOnce = false;
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({detail: {code: 'studio_generation_failed', message: 'Lỗi tạm thời khi tạo đề cương. Vui lòng thử lại.'}}),
        });
      }
      if (body.useAi && body.sourceSendConsent !== true) {
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({detail: {code: 'source_consent_required', message: 'Cần cấp quyền gửi tài liệu nguồn trước khi dùng AI tạo học liệu.'}}),
        });
      }

      const sources = (body.selectedSources || []).map(s => ({
        sourceId: s.sourceId || s.id,
        name: s.name || 'Nguồn',
        version: s.version || 1,
      }));
      const id = `studio-${examId}-${seq++}`;
      const nowIso = new Date().toISOString();
      let artifact;
      if (body.kind === 'study_guide') {
        artifact = {
          id, examId, kind: 'study_guide',
          title: body.title || 'Đề cương ôn tập · Hệ thức lượng',
          createdAt: nowIso, updatedAt: nowIso, sources,
          sections: [
            {heading: 'Định lí côsin', summary: 'Tính cạnh và góc trong tam giác bất kỳ.', bullets: ['a² = b² + c² - 2bc cos A'], page: 1},
            {heading: 'Công thức Heron', summary: 'Tính diện tích theo nửa chu vi p.', bullets: ['S = sqrt(p(p-a)(p-b)(p-c))'], page: 1},
          ],
        };
      } else if (body.kind === 'flashcards') {
        artifact = {
          id, examId, kind: 'flashcards',
          title: body.title || 'Thẻ hỏi–đáp · Công thức Tam giác',
          createdAt: nowIso, updatedAt: nowIso, sources,
          items: [
            {id: `${id}-c1`, front: 'Công thức định lí côsin cho cạnh a?', back: 'a² = b² + c² - 2bc cos A', page: 1},
            {id: `${id}-c2`, front: 'Công thức Heron tính diện tích tam giác?', back: 'S = sqrt(p(p-a)(p-b)(p-c))', page: 1},
          ],
        };
      } else {
        artifact = {
          id, examId, kind: 'draft_quiz',
          title: body.title || 'Bài trắc nghiệm nháp · Ôn tập 2 câu',
          createdAt: nowIso, updatedAt: nowIso, sources,
          questions: [
            {
              id: `${id}-q1`, type: 'mcq', level: 0, points: 1, topic: 'Hệ thức lượng',
              stem: 'Câu nháp Studio 1: Cho tam giác ABC có b = 3, c = 4, góc A = 60°. Độ dài cạnh a là?',
              options: ['√13', '5', '√37', '7'],
              answer: 0, answerKnown: true, explanation: 'a² = 9 + 16 - 2·3·4·(1/2) = 13.', page: 1,
            },
            {
              id: `${id}-q2`, type: 'mcq', level: 1, points: 1, topic: 'Diện tích',
              stem: 'Câu nháp Studio 2: Công thức Heron dùng đại lượng p là gì?',
              options: ['Chu vi tam giác', 'Đường cao', 'Nửa chu vi tam giác', 'Bán kính ngoại tiếp'],
              answer: 2, answerKnown: true, explanation: 'p = (a + b + c) / 2.', page: 1,
            },
          ],
        };
      }
      studioStore.set(examId, [artifact, ...list]);
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(artifact),
      });
    }
    return route.fallback();
  });

  await page.goto(`${server.base}/?view=workspace`, {waitUntil: 'networkidle'});
  await page.locator('.paper .question').first().waitFor({timeout: 10000});

  // 1. Mặc định vào bàn soạn vẫn mở Mục lục, tab Studio & Nguồn đều ẩn
  const initialState = await page.evaluate(() => ({
    outlineVisible: !document.querySelector('.sidebar .side-content')?.hidden,
    studioHidden: Boolean(document.querySelector('.sidebar .studio-panel')?.hidden),
    notebookHidden: Boolean(document.querySelector('.sidebar .notebook-sources')?.hidden),
    studioTabPressed: document.querySelector('[data-studio-tab]')?.getAttribute('aria-pressed'),
  }));
  assert.deepEqual(initialState, {outlineVisible: true, studioHidden: true, notebookHidden: true, studioTabPressed: 'false'});

  // 2. Mở tab Studio -> thấy trạng thái trống & số nguồn đang bám từ UI07 (2 nguồn)
  await page.locator('[data-studio-tab]').click();
  await page.locator('.studio-panel:not([hidden])').waitFor({timeout: 3000});
  assert.equal(await page.locator('[data-studio-source-bar]').getAttribute('data-selected-count'), '2');
  await page.locator('[data-studio-empty]').waitFor({timeout: 3000});

  // 3. Lỗi tạm thời khi tạo Đề cương -> hiện thông báo + nút Thử lại, KHÔNG lưu mục rỗng -> bấm Thử lại tạo thành công
  await page.locator('[data-studio-create="study_guide"]').click();
  await page.locator('[data-studio-error]').waitFor({state: 'visible', timeout: 4000});
  assert.equal(await page.locator('.studio-item').count(), 0, 'Tạo lỗi không được lưu mục rỗng');
  await page.locator('[data-studio-empty]').waitFor({state: 'visible', timeout: 2000});

  await page.locator('[data-studio-retry]').click();
  await page.locator('.studio-viewer[data-artifact-kind="study_guide"]').waitFor({state: 'visible', timeout: 5000});
  assert.equal(await page.locator('.studio-item').count(), 1);
  assert.ok((await page.locator('.studio-item').first().textContent()).includes('2 nguồn'));
  assert.ok((await page.locator('.studio-viewer').textContent()).includes('Công thức Heron'));
  const shotLight = path.join(artifacts, 'ui08-studio-guide-light-1280.png');
  await page.screenshot({path: shotLight});
  await page.locator('[data-studio-viewer-close]').click();
  await page.locator('.studio-viewer').waitFor({state: 'hidden', timeout: 3000});

  // 4. Tạo Thẻ hỏi–đáp -> lật 2 mặt trực tiếp & chuyển thẻ
  await page.locator('[data-studio-create="flashcards"]').click();
  await page.locator('.studio-viewer[data-artifact-kind="flashcards"]').waitFor({state: 'visible', timeout: 5000});
  assert.equal(await page.locator('[data-studio-flashcard]').getAttribute('data-flipped'), 'false');
  assert.ok((await page.locator('.studio-flashcard-text').textContent()).includes('định lí côsin'));
  await page.locator('[data-studio-flip]').click();
  assert.equal(await page.locator('[data-studio-flashcard]').getAttribute('data-flipped'), 'true');
  assert.ok((await page.locator('.studio-flashcard-text').textContent()).includes('2bc cos A'));
  await page.locator('[data-studio-next]').click();
  assert.equal(await page.locator('[data-studio-flashcard]').getAttribute('data-flipped'), 'false');
  assert.ok((await page.locator('.studio-flashcard-text').textContent()).includes('Heron'));
  await page.keyboard.press('Escape');
  await page.locator('.studio-viewer').waitFor({state: 'hidden', timeout: 3000});

  // 5. Tạo Bài trắc nghiệm nháp -> chỉ xem trước, KHÔNG ghi đè câu hỏi trong đề đang soạn
  const questionsBefore = await page.evaluate(() => [...document.querySelectorAll('.paper .question')].map(el => el.dataset.q));
  await page.locator('[data-studio-create="draft_quiz"]').click();
  await page.locator('.studio-viewer[data-artifact-kind="draft_quiz"]').waitFor({state: 'visible', timeout: 5000});
  assert.ok((await page.locator('[data-studio-draft-notice]').textContent()).includes('không ghi đè'));
  assert.equal(await page.locator('[data-studio-draft-answer]').count(), 0);
  await page.locator('[data-studio-toggle-answers]').click();
  assert.equal(await page.locator('[data-studio-draft-answer]').count(), 2);
  const draftViewerText = await page.locator('.studio-viewer').textContent();
  assert.ok(draftViewerText.includes('Nhận biết · Hệ thức lượng'), `Phải ánh xạ level 0 -> Nhận biết: ${draftViewerText}`);
  assert.ok(draftViewerText.includes('Thông hiểu · Diện tích'), `Phải ánh xạ level 1 -> Thông hiểu: ${draftViewerText}`);
  assert.ok(draftViewerText.includes('Đáp án gợi ý: A'), `Phải ánh xạ answer 0 -> A: ${draftViewerText}`);
  assert.ok(draftViewerText.includes('Đáp án gợi ý: C'), `Phải ánh xạ answer 2 -> C: ${draftViewerText}`);
  assert.ok(!draftViewerText.includes('Chưa xác định'), `Không được hiện Chưa xác định khi answer=0: ${draftViewerText}`);
  const questionsAfter = await page.evaluate(() => [...document.querySelectorAll('.paper .question')].map(el => el.dataset.q));
  assert.deepEqual(questionsAfter, questionsBefore, 'draft_quiz không được ghi đè đề đang soạn');
  assert.equal(questionsAfter.length, 1);
  assert.equal(questionsAfter[0], 'ui08-q-original-1');
  await page.locator('[data-studio-viewer-close]').click();

  // 6. Bật useAi khi chưa cấp quyền -> nhận 403 source_consent_required -> bấm "Cấp quyền gửi nguồn & thử lại"
  await page.locator('[data-studio-use-ai]').check();
  await page.locator('[data-studio-create="study_guide"]').click();
  await page.locator('[data-studio-error][data-error-code="source_consent_required"]').waitFor({state: 'visible', timeout: 4000});
  assert.equal(await page.locator('.studio-item').count(), 3, '403 consent không được thêm mục rỗng');
  await page.locator('[data-studio-grant-retry]').click();
  await page.locator('.studio-viewer[data-artifact-kind="study_guide"]').waitFor({state: 'visible', timeout: 5000});
  assert.equal(await page.locator('.studio-item').count(), 4);
  const lastPost = recordedPosts.at(-1);
  assert.equal(lastPost.body.sourceSendConsent, true, 'Sau khi cấp quyền phải gửi sourceSendConsent=true');
  assert.equal(lastPost.body.useAi, true);
  await page.locator('[data-studio-viewer-close]').click();

  // 7. Tải lại trang -> giữ nguyên 4 học liệu đã lưu của Đề A; thử Xóa 1 học liệu còn 3
  await page.reload({waitUntil: 'networkidle'});
  await page.locator('.paper .question').first().waitFor({timeout: 10000});
  await page.locator('[data-studio-tab]').click();
  await page.locator('.studio-item').first().waitFor({timeout: 4000});
  assert.equal(await page.locator('.studio-item').count(), 4);
  await page.locator('.studio-item [data-studio-delete]').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.studio-item').length === 3, {timeout: 4000});

  // 8. Cô lập Đề A (3 học liệu) <-> Đề B (0 học liệu)
  await page.locator('[data-action="library"]').first().click();
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui08-exam-b"]').waitFor({timeout: 4000});
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui08-exam-b"]').click();
  await page.locator('[data-q="ui08-qb-original-1"]').waitFor({timeout: 4000});
  assert.equal(await page.locator('.studio-panel').getAttribute('data-exam-id'), 'ui08-exam-b');
  await page.locator('[data-studio-empty]').waitFor({state: 'visible', timeout: 4000});
  assert.equal(await page.locator('.studio-item').count(), 0, 'Học liệu Đề A không được rò sang Đề B');

  await page.locator('[data-action="library"]').first().click();
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui08-exam-a"]').waitFor({timeout: 4000});
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui08-exam-a"]').click();
  await page.locator('[data-q="ui08-q-original-1"]').waitFor({timeout: 4000});
  await page.waitForFunction(() => document.querySelectorAll('.studio-item').length === 3, {timeout: 4000});

  // 9. Dark Mode WCAG AA (>= 4.5:1) + nổi viewer trên .assistant + chụp ảnh minh chứng Dark Mode
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(250);
  await page.locator('.studio-item[data-studio-kind="flashcards"] [data-studio-open]').first().click();
  await page.locator('.studio-viewer[data-artifact-kind="flashcards"]').waitFor({state: 'visible', timeout: 3000});
  await page.waitForTimeout(200);

  const darkChecks = await page.evaluate(() => {
    const measure = sel => {
      const node = document.querySelector(sel);
      if (!node) return null;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d', {willReadFrequently: true});
      const paint = color => { ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); };
      const lum = () => {
        const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
        const lin = Array.from(rgb, n => { const v = n / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
        return lin[0] * 0.2126 + lin[1] * 0.7152 + lin[2] * 0.0722;
      };
      const parents = [];
      for (let el = node; el; el = el.parentElement) parents.unshift(el);
      paint('#0b1220');
      for (const p of parents) paint(getComputedStyle(p).backgroundColor);
      const bg = lum();
      paint(getComputedStyle(node).color);
      const fg = lum();
      return Number(((Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)).toFixed(2));
    };
    const hit = sel => {
      const node = document.querySelector(sel);
      if (!node) return false;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    };
    return {
      contrasts: {
        sourceBar: measure('.studio-source-bar'),
        createTitle: measure('.studio-create-btn b'),
        createDesc: measure('.studio-create-btn small'),
        itemTitle: measure('.studio-item-title'),
        kindBadge: measure('.studio-kind-badge'),
        deleteBtn: measure('.studio-item-delete'),
        viewerTitle: measure('.studio-viewer-title'),
        cardText: measure('.studio-flashcard-text'),
      },
      viewerReach: {
        close: hit('.studio-viewer [data-studio-viewer-close]'),
        card: hit('.studio-viewer [data-studio-flashcard]'),
        flip: hit('.studio-viewer [data-studio-flip]'),
      },
      overflowX: document.querySelector('.studio-panel').scrollWidth > document.querySelector('.studio-panel').clientWidth + 1,
    };
  });

  for (const [k, ratio] of Object.entries(darkChecks.contrasts)) {
    assert.ok(ratio !== null && ratio >= 4.5, `Dark Mode Studio tương phản < 4.5 ở ${k}: ${ratio} (${JSON.stringify(darkChecks.contrasts)})`);
  }
  assert.deepEqual(darkChecks.viewerReach, {close: true, card: true, flip: true}, `Viewer Studio bị che: ${JSON.stringify(darkChecks.viewerReach)}`);
  assert.equal(darkChecks.overflowX, false, 'Studio panel bị tràn ngang');

  const shotDark = path.join(artifacts, 'ui08-studio-flashcards-dark-1280.png');
  await page.screenshot({path: shotDark});

  // Kiểm tra lỗi console / pageerror
  const unexpectedConsoleErrors = consoleErrors.filter(msg => !/status of 500|status of 403/.test(msg));
  assert.deepEqual(unexpectedConsoleErrors, [], `Có consoleError ngoài ý muốn: ${unexpectedConsoleErrors.join('; ')}`);
  assert.deepEqual(pageErrors, [], `Có pageError: ${pageErrors.join('; ')}`);

  console.log('UI08 PASS:', JSON.stringify({
    initialState,
    darkContrasts: darkChecks.contrasts,
    postsCount: recordedPosts.length,
    screenshots: [shotLight, shotDark],
  }));
} finally {
  await browser?.close();
  server.stop();
}
