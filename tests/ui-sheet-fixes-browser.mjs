import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {dependency, chromePath} from '../runtime.mjs';

const shotDir = process.env.UI_FIXES_SHOT_DIR || '';
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-ui-sheet-fixes-'));
const server = await startWorkspaceServer(dataDir);
const {base} = server;
let browser;

try {
  const examId = '11111111-1111-4111-8111-111111111158';
  const docId = 'doc-be13-physics';
  const seedExam = {
    id: examId,
    revision: 1,
    title: 'Đề kiểm tra giữa kì — Vật lí 10',
    subject: 'Vật lí',
    grade: '10',
    minutes: 45,
    school: 'TRƯỜNG THPT • BẢN DEMO',
    department: 'SỞ GD&ĐT MẪU',
    workflowStatus: 'draft',
    instructions: 'Đọc kỹ đề và làm bài.',
    sample: false,
    aiConsent: true,
    sourceSendConsent: true,
    matrixConfirmed: true,
    matrix: [],
    docs: [
      {
        id: docId,
        name: 'Tài liệu ôn tập Vật lí 10.pdf',
        kind: 'pdf',
        version: 2,
        text: 'Trang 1 mở đầu.\n\nTrang 2 động lượng.\n\nTrang 3 định luật bảo toàn cơ năng.',
        pages: [
          {number: 1, title: 'Mục 1.1', text: 'Trang 1 mở đầu cơ học.'},
          {number: 2, title: 'Mục 2.1', text: 'Trang 2 động lượng và xung lượng.'},
          {number: 3, title: 'Mục 2.3', text: 'Định luật bảo toàn cơ năng: Khi vật chuyển động trong trọng trường chỉ chịu tác dụng của trọng lực thì cơ năng của vật là một đại lượng bảo toàn.'},
        ],
      },
    ],
    assistantSources: [docId],
    questions: [
      {
        id: '22222222-2222-4222-8222-222222222201',
        v: 1,
        type: 'mcq',
        stem: 'Khi một vật rơi tự do không ma sát, đại lượng nào sau đây được bảo toàn?',
        options: ['Động năng', 'Thế năng', 'Cơ năng', 'Vận tốc'],
        answer: 2,
        answerKnown: true,
        explanation: 'Khi chỉ có trọng lực tác dụng, cơ năng được bảo toàn.',
        points: 1,
        topic: 'Bảo toàn cơ năng',
        level: 0,
      },
    ],
    quote: {versions: []},
    data: [],
    chat: [],
    history: [],
    undo: [],
    redo: [],
    appliedPrefs: [],
  };

  const kvPut = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: examId, exams: [seedExam], prefs: []}}),
  });
  assert.ok(kvPut.ok);

  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  const page = await browser.newPage({viewport: {width: 1280, height: 720}});
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // =========================================================================
  // LỖI 5 (UI03): #workspace ở 1280x720 — dropdown Mở rộng (.teaching-nav-menu)
  // luôn hiển thị đủ 2 nút (design-teaching-tools, exam-analytics) dù header có ⋯
  // =========================================================================
  await page.goto(`${base}/#workspace`, {waitUntil: 'networkidle'});
  await page.locator('.paper-scroll .paper').waitFor();
  await page.waitForTimeout(300);

  const summary = page.locator('details.teaching-nav > summary');
  await summary.waitFor({state: 'visible'});
  await summary.click();
  await page.waitForTimeout(200);

  const menuCheck = await page.evaluate(() => {
    const nav = document.querySelector('details.teaching-nav');
    const menu = nav?.querySelector('.teaching-nav-menu');
    const buttons = [...(menu?.querySelectorAll('button') || [])].map((btn) => {
      const r = btn.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      return {
        action: btn.dataset.action,
        text: btn.textContent.trim(),
        priorityHidden: btn.dataset.priorityHidden || null,
        display: cs.display,
        visibility: cs.visibility,
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    });
    const moreBtn = document.querySelector('.header-more-btn');
    return {
      open: Boolean(nav?.open),
      hasMoreOverflow: Boolean(moreBtn && getComputedStyle(moreBtn).display !== 'none'),
      buttons,
    };
  });

  assert.equal(menuCheck.open, true, 'Lỗi 5: details.teaching-nav phải mở khi bấm Mở rộng');
  assert.equal(menuCheck.buttons.length, 2, `Lỗi 5: .teaching-nav-menu phải có đúng 2 nút, thấy ${menuCheck.buttons.length}`);
  for (const btn of menuCheck.buttons) {
    assert.equal(btn.priorityHidden, null, `Lỗi 5: nút ${btn.action} không được bị gắn data-priority-hidden`);
    assert.ok(btn.width > 60 && btn.height >= 28, `Lỗi 5: nút ${btn.action} phải hiển thị rõ ràng (${btn.width}x${btn.height})`);
  }
  assert.deepEqual(
    menuCheck.buttons.map((b) => b.action),
    ['design-teaching-tools', 'exam-analytics'],
  );
  if (shotDir) {
    await page.screenshot({path: path.join(shotDir, 'loi5-workspace-1280x720.png')});
  }
  // Đóng dropdown Mở rộng
  await summary.click();
  await page.waitForTimeout(120);

  // =========================================================================
  // LỖI 8 (UI02/UI03): Dark Mode Kho đề — tương phản WCAG AA >= 4.5:1 và
  // không lọt nhãn "BẢN DEMO" trong thumbnail đề
  // =========================================================================
  const themeBtn = page.locator('[data-action="toggle-theme"]').first();
  if ((await themeBtn.count()) && (await themeBtn.isVisible())) {
    await themeBtn.click();
  } else {
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
  }
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

  await page.evaluate(() => {
    document.querySelector('[data-action="library"]')?.click();
  });
  await page.locator('#dialog .wb-library-card').first().waitFor({state: 'visible'});
  await page.waitForTimeout(200);

  const libraryDarkAudit = await page.evaluate(() => {
    const parseRgb = (str) => {
      const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [255, 255, 255];
    };
    const relLum = ([r, g, b]) => {
      const c = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const contrast = (fg, bg) => {
      const l1 = relLum(parseRgb(fg));
      const l2 = relLum(parseRgb(bg));
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const card = document.querySelector('#dialog .wb-library-card');
    const title = card?.querySelector('.wb-library-info b');
    const meta = card?.querySelector('.wb-library-info small');
    const paper = card?.querySelector('.wb-exam-paper');
    const cardBg = getComputedStyle(card).backgroundColor;
    const titleFg = getComputedStyle(title).color;
    const metaFg = getComputedStyle(meta).color;
    const paperBg = getComputedStyle(paper).backgroundColor;
    const paperText = paper?.innerText || '';
    return {
      cardBg,
      titleFg,
      metaFg,
      paperBg,
      titleContrast: Number(contrast(titleFg, cardBg).toFixed(2)),
      metaContrast: Number(contrast(metaFg, cardBg).toFixed(2)),
      hasDemoLeak: /BẢN\s+DEMO/i.test(paperText),
      paperHeader: paper?.querySelector('header b')?.textContent?.trim() || '',
    };
  });

  assert.notEqual(libraryDarkAudit.cardBg, 'rgb(255, 255, 255)', 'Lỗi 8: thẻ Kho đề trong Dark Mode không được có nền trắng #fff');
  assert.ok(libraryDarkAudit.titleContrast >= 4.5, `Lỗi 8: độ tương phản tiêu đề Dark Mode phải >= 4.5:1, hiện là ${libraryDarkAudit.titleContrast}`);
  assert.ok(libraryDarkAudit.metaContrast >= 4.5, `Lỗi 8: độ tương phản dòng phụ Dark Mode phải >= 4.5:1, hiện là ${libraryDarkAudit.metaContrast}`);
  assert.equal(libraryDarkAudit.hasDemoLeak, false, `Lỗi 8: thumbnail Kho đề không được còn chữ BẢN DEMO (header="${libraryDarkAudit.paperHeader}")`);
  assert.equal(libraryDarkAudit.paperHeader, 'TRƯỜNG THPT');

  if (shotDir) {
    await page.screenshot({path: path.join(shotDir, 'loi8-library-dark-1280x720.png')});
  }

  // Đóng Kho đề và chuyển lại Light Mode cho kiểm thử Lỗi 14
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });

  // =========================================================================
  // LỖI 14 (UI07 <-> BE13): Chat gửi selectedSources, sourceSendConsent, turnId;
  // lưu citations/missingEvidence/turnId; bấm [1] mở đúng Trang 3 + Mục 2.3!
  // =========================================================================
  const capturedRequests = [];
  await page.route('**/api/assistant/chat/stream', async (route) => {
    const reqBody = JSON.parse(route.request().postData() || '{}');
    capturedRequests.push(reqBody);
    const isMissingTurn = /ngoài nguồn/i.test(String(reqBody.text || ''));
    const doneData = isMissingTurn
      ? {
          message: 'Chưa thấy nội dung tương ứng trong tài liệu đang chọn.',
          turnId: reqBody.turnId,
          missingEvidence: true,
          citations: [],
          selectedSources: [
            {sourceId: docId, sourceName: 'Tài liệu ôn tập Vật lí 10.pdf', sourceVersion: 2, kind: 'pdf'},
          ],
        }
      : {
          message: 'Theo tài liệu ôn tập, cơ năng của vật rơi tự do chỉ chịu trọng lực luôn được bảo toàn [1].',
          turnId: reqBody.turnId,
          missingEvidence: false,
          selectedSources: [
            {sourceId: docId, sourceName: 'Tài liệu ôn tập Vật lí 10.pdf', sourceVersion: 2, kind: 'pdf'},
          ],
          citations: [
            {
              index: 1,
              sourceId: docId,
              sourceName: 'Tài liệu ôn tập Vật lí 10.pdf',
              sourceVersion: 2,
              page: 3,
              section: 'Mục 2.3',
              excerpt: 'Định luật bảo toàn cơ năng: Khi vật chuyển động trong trọng trường chỉ chịu tác dụng của trọng lực thì cơ năng của vật là một đại lượng bảo toàn.',
            },
          ],
        };
    const sse =
      `event: meta\ndata: ${JSON.stringify({provider: 'gemini', model: 'gemini-2.5-flash', turnId: reqBody.turnId})}\n\n` +
      `event: delta\ndata: ${JSON.stringify({text: doneData.message})}\n\n` +
      `event: done\ndata: ${JSON.stringify(doneData)}\n\n`;
    await route.fulfill({
      status: 200,
      headers: {'Content-Type': 'text/event-stream; charset=utf-8'},
      body: sse,
    });
  });

  // Mở khung chat nếu đang ẩn
  const chatInput = page.locator('#chat-input');
  if (!(await chatInput.isVisible())) {
    await page.evaluate(() => document.querySelector('[data-action="toggle-chat"], [data-action="toggle-ai"]')?.click());
    await chatInput.waitFor({state: 'visible'});
  }

  // Lượt 1: có trích dẫn [1] ở Trang 3, Mục 2.3
  await chatInput.fill('Giải thích định luật bảo toàn cơ năng theo tài liệu đã chọn?');
  await page.locator('#chat-form button[type="submit"]').click();

  const markerBtn = page.locator('.assistant-body .chat-citation-marker[data-marker="1"]').first();
  await markerBtn.waitFor({state: 'visible', timeout: 8000});

  assert.equal(capturedRequests.length, 1, 'Lỗi 14: phải gọi /api/assistant/chat/stream');
  assert.ok(Array.isArray(capturedRequests[0].selectedSources) && capturedRequests[0].selectedSources.length === 1, 'Lỗi 14: payload chat phải gửi selectedSources');
  assert.equal(capturedRequests[0].selectedSources[0].id, docId);
  assert.equal(capturedRequests[0].selectedSources[0].version, 2);
  assert.equal(capturedRequests[0].sourceSendConsent, true, 'Lỗi 14: payload chat phải gửi sourceSendConsent');
  assert.ok(typeof capturedRequests[0].turnId === 'string' && capturedRequests[0].turnId.length > 0, 'Lỗi 14: payload chat phải gửi turnId');

  // Kiểm tra nút [1] gắn đúng Trang 3 + Mục 2.3 (KHÔNG rơi về Trang 1)
  assert.equal(await markerBtn.getAttribute('data-page'), '3', 'Lỗi 14: nút [1] phải trỏ đúng Trang 3 từ server citations');
  assert.equal(await markerBtn.getAttribute('data-location'), 'Mục 2.3');

  // Bấm [1] -> popover trích dẫn mở đúng Trang 3 & Mục 2.3
  await markerBtn.click();
  const popover = page.locator('.citation-popover');
  await popover.waitFor({state: 'visible'});
  const popText = await popover.innerText();
  assert.match(popText, /Trang\s*3|Mục\s*2\.3/i, `Lỗi 14: popover trích dẫn phải hiển thị Trang 3 / Mục 2.3, nhận: ${popText}`);
  assert.match(popText, /Định luật bảo toàn cơ năng/i);

  if (shotDir) {
    await page.screenshot({path: path.join(shotDir, 'loi14-chat-citation-1280x720.png')});
  }
  await page.keyboard.press('Escape');

  // Lượt 2: missingEvidence = true -> hiện thông báo thiếu bằng chứng rõ ràng
  await chatInput.fill('Hỏi thông tin ngoài nguồn đang chọn?');
  await page.locator('#chat-form button[type="submit"]').click();
  const missingBanner = page.locator('.assistant-body [data-missing-evidence="1"]').first();
  await missingBanner.waitFor({state: 'visible', timeout: 8000});
  assert.match(await missingBanner.innerText(), /Chưa tìm thấy bằng chứng trực tiếp/i);

  // Kiểm tra state đã lưu citations, turnId và missingEvidence vào KV
  await page.waitForTimeout(300);
  const kvAfter = await (await page.request.get(`${base}/api/kv?key=state`)).json();
  const savedChat = kvAfter.value.exams[0].chat;
  const astTurns = savedChat.filter((m) => m.role === 'assistant');
  assert.ok(astTurns.length >= 2);
  assert.equal(astTurns[0].citations?.[0]?.page, 3);
  assert.equal(astTurns[0].turnId, capturedRequests[0].turnId);
  assert.equal(astTurns[1].missingEvidence, true);
  assert.equal(astTurns[1].turnId, capturedRequests[1].turnId);

  assert.deepEqual(errors, [], `Có lỗi JS phát sinh: ${errors.join('; ')}`);
  console.log('PASS Lỗi 5 + Lỗi 8 + Lỗi 14 (Chrome 1280x720): Mở rộng đủ 2 nút, Kho đề Dark Mode AA >= 4.5:1 & 0 BẢN DEMO, Chat BE13 selectedSources/sourceSendConsent/turnId + citation Trang 3 + missingEvidence.');
} finally {
  await browser?.close().catch(() => {});
  await server.stop();
}
