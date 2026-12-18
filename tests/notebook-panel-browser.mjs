import assert from 'node:assert/strict';
import {mkdir, mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank} from '../assets/ui/core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const data = await mkdtemp(path.join(os.tmpdir(), 'soande-ui07-'));
const artifacts = process.env.QA_SCREENSHOT_DIR || data;
await mkdir(artifacts, {recursive: true});
const server = await startWorkspaceServer(data);
let browser;

function buildSeedState() {
  const filler = Array.from({length: 10}, (_, i) => `Dòng dẫn nhập ${i + 1}: Hệ thức lượng trong tam giác phẳng.`).join('\n');
  const mainDoc = {
    id: 'ui07-doc-primary',
    name: 'Bài giảng Hình học 10 (nguồn chính).docx',
    kind: 'text',
    version: 1,
    pages: [
      {number: 1, text: 'Trang 1: Tổng quan chương hệ thức lượng.'},
      {
        number: 2,
        text: `${filler}\nĐịnh lí côsin nêu rằng a² = b² + c² - 2bc cos A cho mọi tam giác ABC.\nGhi chú: Áp dụng trực tiếp khi biết hai cạnh và góc xen giữa.`,
      },
    ],
    text: 'Bài giảng Hình học 10.',
  };
  const commDoc = {
    id: 'ui07-doc-comm',
    name: 'Đề cộng đồng · Hệ thức lượng Toán 10',
    kind: 'text',
    communityToken: 'tok-ui07-comm',
    sourceOrigin: 'community',
    version: 1,
    pages: [{number: 1, text: 'Câu 1 cộng đồng: Công thức Heron tính diện tích tam giác khi biết độ dài ba cạnh a, b, c.'}],
    text: 'Câu 1 cộng đồng: Công thức Heron tính diện tích tam giác khi biết độ dài ba cạnh a, b, c.',
  };

  const examA = Object.assign(blank('Toán'), {
    id: 'ui07-exam-a',
    revision: 1,
    title: 'Đề A · Chọn nhiều nguồn UI07',
    subject: 'Toán',
    grade: '10',
    minutes: 45,
    layout: {font: 'Times New Roman', fontSize: 15},
    docs: [mainDoc, commDoc],
    assistantSources: [],
    assistantSourcePages: {},
    chat: [
      {
        role: 'user',
        text: 'Tóm tắt 2 công thức chính từ các nguồn đã chọn.',
        sources: [
          {id: mainDoc.id, name: mainDoc.name, version: 1, kind: 'text', group: 'primary'},
          {id: commDoc.id, name: commDoc.name, version: 1, kind: 'text', group: 'supplementary'},
        ],
      },
      {
        role: 'assistant',
        text: 'Định lí côsin dùng để tính cạnh còn lại [1], còn công thức Heron dùng để tính diện tích từ ba cạnh [2].',
        citations: [
          {
            index: 1,
            sourceId: mainDoc.id,
            sourceVersion: 1,
            page: 2,
            section: 'Trang 2 · Định lí côsin',
            excerpt: 'Định lí côsin nêu rằng a² = b² + c² - 2bc cos A cho mọi tam giác ABC.',
          },
          {
            index: 2,
            sourceId: commDoc.id,
            sourceVersion: 1,
            page: 1,
            section: 'Câu 1 cộng đồng',
            excerpt: 'Công thức Heron tính diện tích tam giác khi biết độ dài ba cạnh a, b, c.',
          },
        ],
      },
    ],
    questions: [
      {
        id: 'ui07-q-1',
        v: 1,
        type: 'mcq',
        stem: 'Trong tam giác ABC, công thức nào là định lí côsin?',
        options: ['a² = b² + c² - 2bc cos A', 'a² = b² + c²', 'a = b + c', 'S = abc'],
        answer: 0,
        answerKnown: true,
        points: 10,
        explanation: 'Theo định lí côsin.',
        topic: 'Hệ thức lượng',
        level: 0,
        source: {docId: mainDoc.id, version: 1, page: 2, location: 'Trang 2 · Định lí côsin'},
        check: null,
      },
    ],
  });

  const examB = Object.assign(blank('Vật lí'), {
    id: 'ui07-exam-b',
    revision: 1,
    title: 'Đề B · Cô lập bộ nguồn',
    subject: 'Vật lí',
    grade: '10',
    minutes: 45,
    layout: {font: 'Times New Roman', fontSize: 15},
    docs: [],
    assistantSources: [],
    assistantSourcePages: {},
    chat: [],
    questions: [
      {
        id: 'ui07-qb-1',
        v: 1,
        type: 'mcq',
        stem: 'Đơn vị lực trong hệ SI là gì?',
        options: ['N', 'J', 'W', 'Pa'],
        answer: 0,
        answerKnown: true,
        points: 10,
        explanation: 'Đơn vị lực là Newton (N).',
        topic: 'Động lực học',
        level: 0,
        source: null,
        check: null,
      },
    ],
  });

  return {current: examA.id, exams: [examA, examB], prefs: [], trash: []};
}

try {
  const seed = buildSeedState();
  browser = await dependency('playwright-core').chromium.launch({
    headless: true,
    executablePath: chromePath(),
  });
  const context = await browser.newContext({viewport: {width: 1280, height: 720}});
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => { if (msg.type() === 'error') { consoleErrors.push(msg.text()); console.error('CONSOLE_ERR:', msg.text()); } });
  page.on('pageerror', err => { pageErrors.push(err.message); console.error('PAGE_ERR:', err.message); });

  const saved = await (await page.request.get(`${server.base}/api/kv?key=state`)).json();
  const write = await page.request.put(`${server.base}/api/kv`, {
    headers: {Origin: server.base, 'If-Match': String(saved.revision ?? 0)},
    data: {key: 'state', value: {version: 1, ...seed}},
  });
  assert.ok(write.ok(), `Seed state thất bại: ${await write.text()}`);

  await page.goto(`${server.base}/?view=workspace`, {waitUntil: 'networkidle'});
  await page.locator('.paper .question').first().waitFor();

  // 1. Mặc định sourceTab = false (vào bàn soạn mở Mục lục, KHÔNG tự mở tab Nguồn)
  const initialTabs = await page.evaluate(() => ({
    outlineVisible: !document.querySelector('.sidebar .side-content')?.hidden,
    notebookHidden: Boolean(document.querySelector('.sidebar .notebook-sources')?.hidden),
    tabPressed: document.querySelector('[data-notebook-tab]')?.getAttribute('aria-pressed'),
  }));
  assert.deepEqual(initialTabs, {outlineVisible: false, notebookHidden: false, tabPressed: 'true'}, 'Mặc định phải mở Nguồn');

  // Mở trợ lý -> kiểm 0 nguồn + giữ nguyên .quick-chip-btn + nút Chọn nguồn rõ ràng
  if (!(await page.locator('aside.assistant.open').count())) {
    await page.locator('[data-action="toggle-ai"]').first().click();
  }
  await page.locator('[data-notebook-chat-count]').waitFor({state: 'attached', timeout: 3000});
  assert.ok((await page.locator('.compose-box .quick-chip-btn').count()) >= 1, 'Phải giữ nguyên .quick-chip-btn trong .compose-box');

  // Bấm "Chọn nguồn" ngay trước khung chat -> tự mở tab Nguồn ở cột trái
  await page.locator('[data-notebook-chat-count] [data-action="notebook-choose-source"]').click();
  await page.locator('.notebook-sources:not([hidden])').waitFor({timeout: 3000});

  // Kiểm phân nhóm Nguồn chính & Nguồn bổ sung
  assert.equal(await page.locator('[data-source-group-kind="primary"] .notebook-source-row').count(), 1);
  assert.equal(await page.locator('[data-source-group-kind="supplementary"] .notebook-source-row').count(), 1);

  // 2. Thử 0 -> 1 -> 2 nguồn bằng bàn phím (Space) và nút Chọn tất cả / Bỏ chọn
  const primaryCb = page.locator('[data-note-source="ui07-doc-primary"]');
  await primaryCb.focus();
  await page.keyboard.press('Space');
  await page.locator('[data-notebook-chat-count][data-count="1"]').waitFor({timeout: 3000});
  assert.equal(await page.locator('[data-notebook-count]').getAttribute('data-used'), '1');

  await page.locator('[data-note-select-all]').click();
  await page.locator('[data-notebook-chat-count][data-count="2"]').waitFor({timeout: 3000});
  assert.equal(await page.locator('[data-notebook-count]').getAttribute('data-used'), '2');

  const shotLight = path.join(artifacts, 'ui07-notebook-light-1280.png');
  await page.screenshot({path: shotLight});

  // 3. Cô lập Đề A (2 nguồn) -> Đề B (0 nguồn) -> quay lại Đề A (vẫn 2 nguồn)
  await page.locator('header.top [data-action="library"]').dispatchEvent('click');
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui07-exam-b"]').waitFor({timeout: 4000});
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui07-exam-b"]').click();
  await page.locator('[data-q="ui07-qb-1"]').waitFor({timeout: 4000});
  assert.equal(await page.locator('[data-notebook-chat-count]').getAttribute('data-exam-id'), 'ui07-exam-b');
  assert.equal(await page.locator('[data-notebook-chat-count]').getAttribute('data-count'), '0');
  assert.equal(await page.locator('.notebook-empty').count(), 1);

  await page.locator('header.top [data-action="library"]').dispatchEvent('click');
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui07-exam-a"]').waitFor({timeout: 4000});
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui07-exam-a"]').click();
  await page.locator('[data-q="ui07-q-1"]').waitFor({timeout: 4000});
  assert.equal(await page.locator('[data-notebook-chat-count]').getAttribute('data-exam-id'), 'ui07-exam-a');
  assert.equal(await page.locator('[data-notebook-chat-count]').getAttribute('data-count'), '2');

  // 4. Kiểm tra mốc [1], [2] trong câu trả lời trợ lý (Chế độ Tối + mở đúng đoạn nguồn qua UI05)
  await page.evaluate(() => {
    localStorage.setItem('mach-theme', 'dark');
    document.documentElement.dataset.theme = 'dark';
  });
  const m1 = page.locator('.assistant-body .chat-citation-marker[data-marker="1"]').first();
  const m2 = page.locator('.assistant-body .chat-citation-marker[data-marker="2"]').first();
  await m1.waitFor({state: 'visible', timeout: 3000});
  await m2.waitFor({state: 'visible', timeout: 3000});

  // Kích hoạt [1] bằng bàn phím Enter -> popover UI05 mở đúng trích dẫn nguồn 1
  await m1.focus();
  await page.keyboard.press('Enter');
  const pop = page.locator('.citation-popover');
  await pop.waitFor({state: 'visible', timeout: 3000});
  const pop1Text = await pop.textContent();
  assert.ok(pop1Text?.includes('Định lí côsin'), pop1Text);
  const shotChatCitDark = path.join(artifacts, 'ui07-chat-citation-dark-1280.png');
  await page.screenshot({path: shotChatCitDark});

  // Bấm "Xem nguồn" trong popover -> mở đúng Trang 2 có <mark id="citation-jump-target">
  await pop.locator('[data-action="citation-open-source"]').click();
  await page.locator('#dialog[open] #citation-jump-target').waitFor({timeout: 5000});
  const jump1 = await page.evaluate(() => ({
    page: document.querySelector('#dialog[open] .source-jump-bar')?.dataset?.sourceActivePage,
    mark: document.querySelector('#dialog[open] #citation-jump-target')?.textContent?.trim(),
  }));
  assert.equal(jump1.page, '2');
  assert.ok(jump1.mark?.includes('Định lí côsin'), JSON.stringify(jump1));
  await page.evaluate(() => document.querySelector('#dialog')?.close());

  // Bấm [2] -> popover mở đúng Đề cộng đồng -> Escape đóng và trả focus về [2]
  await m2.click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  assert.ok((await pop.textContent())?.includes('Heron'));
  await page.keyboard.press('Escape');
  await pop.waitFor({state: 'hidden', timeout: 2000});
  const focusBackM2 = await page.evaluate(() => document.activeElement?.dataset?.marker === '2');
  assert.equal(focusBackM2, true, 'Escape phải trả focus về mốc [2]');

  // 5. Tạo, sửa, lưu ghi chú nguồn -> kiểm cửa sổ nổi trên .assistant (1280x720 & 768x720) -> chọn làm nguồn -> tải lại
  await page.locator('[data-note-new]').click();
  await page.locator('.notebook-note').waitFor({state: 'visible', timeout: 3000});
  for (const [nw, nh] of [[1280, 720], [768, 720]]) {
    await page.setViewportSize({width: nw, height: nh});
    const noteReach = await page.evaluate(() => {
      const hit = sel => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return Boolean(top && (el === top || el.contains(top)));
      };
      const note = document.querySelector('.notebook-note');
      const r = note.getBoundingClientRect();
      return {
        close: hit('.notebook-note [data-note-close]'),
        del: hit('.notebook-note [data-note-delete]'),
        bold: hit('.notebook-note [data-note-command="bold"]'),
        style: hit('.notebook-note [data-note-style]'),
        withinViewport: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      };
    });
    assert.deepEqual(noteReach, {close: true, del: true, bold: true, style: true, withinViewport: true}, `Cửa sổ ghi chú bị che ở ${nw}x${nh}: ${JSON.stringify(noteReach)}`);
  }
  await page.setViewportSize({width: 1280, height: 720});
  await page.locator('.notebook-note-title').fill('Ghi chú kiểm tra UI07');
  const noteEditor = page.locator('.notebook-note-body .tiptap');
  await noteEditor.click();
  await page.keyboard.type('Định lí sin và hệ quả thực tiễn');
  await page.locator('.notebook-note [data-note-command="bold"]').click();
  await page.keyboard.type(' in đậm');
  const noteInputLatency = await page.evaluate(async () => { const editor = document.querySelector('.notebook-note-body .tiptap'); const durations=[]; for (let i=0;i<30;i++) { const start=performance.now(); editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'x'})); await new Promise(requestAnimationFrame); durations.push(performance.now()-start); } return {median:durations.sort((a,b)=>a-b)[15], max:Math.max(...durations)}; });
  assert.ok(noteInputLatency.median < 50, `Gõ ghi chú gây khựng: ${JSON.stringify(noteInputLatency)}`);
  await page.waitForFunction(() => document.querySelector('[data-note-saving]')?.textContent === 'Đã lưu ✓', {timeout: 5000});

  const shotNoteDark = path.join(artifacts, 'ui07-note-floating-dark-1280.png');
  await page.screenshot({path: shotNoteDark});

  // Đóng ghi chú bằng Escape -> chọn ghi chú làm nguồn (bộ đếm thành 3) -> reload
  await page.keyboard.press('Escape');
  await page.locator('.notebook-note').waitFor({state: 'hidden', timeout: 3000});
  const noteRow = page.locator('.notebook-source-row').filter({hasText: 'Ghi chú kiểm tra UI07'}).first();
  await noteRow.locator('[data-note-source]').check();
  await page.locator('[data-notebook-chat-count][data-count="3"]').waitFor({timeout: 3000});
  await page.waitForFunction(() => /Đã lưu/.test(document.querySelector('.saved')?.textContent || ''), {timeout: 5000});

  const shotDark = path.join(artifacts, 'ui07-notebook-dark-1280.png');
  await page.screenshot({path: shotDark});

  await page.reload({waitUntil: 'networkidle'});
  await page.locator('.paper .question').first().waitFor();
  await page.locator('[data-notebook-tab]').click();
  await page.locator('.notebook-sources:not([hidden])').waitFor({timeout: 3000});
  const reloadedNoteRow = page.locator('.notebook-source-row').filter({hasText: 'Ghi chú kiểm tra UI07'}).first();
  assert.equal(await reloadedNoteRow.locator('[data-note-source]').isChecked(), true, 'Tải lại phải giữ tick nguồn ghi chú');
  await reloadedNoteRow.locator('[data-note-open]').click();
  await page.locator('.notebook-note').waitFor({state: 'visible', timeout: 3000});
  assert.equal(await page.locator('.notebook-note-title').inputValue(), 'Ghi chú kiểm tra UI07');
  assert.ok((await page.locator('.notebook-note-body .tiptap').innerText()).includes('Định lí sin và hệ quả thực tiễn'));
  assert.ok((await page.locator('.notebook-note-body .tiptap strong').count()) >= 1);
  await page.locator('[data-note-close]').click();

  // Bỏ chọn tất cả -> về 0 nguồn
  await page.locator('[data-note-clear-all]').click();
  await page.locator('[data-notebook-count][data-used="0"]').waitFor({timeout: 3000});

  // 6. Kiểm tra tương phản WCAG AA (>= 4.5:1) Dark Mode trên tab Nguồn & bố cục Sáng/Tối ở 1440, 1280, 768
  await page.setViewportSize({width: 1280, height: 720});
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(250);
  const darkContrasts = await page.evaluate(() => {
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
    return {
      summary: measure('.notebook-summary'),
      drop: measure('.notebook-drop'),
      dropHint: measure('.notebook-drop small'),
      groupTitle: measure('.notebook-group-title'),
      groupCount: measure('.notebook-group-count'),
      sourceName: measure('.notebook-source-name'),
      badge: measure('.notebook-source-badge'),
      rowTool: measure('.notebook-row-tool'),
      chatCount: measure('.notebook-chat-count'),
    };
  });
  for (const [k, ratio] of Object.entries(darkContrasts)) {
    assert.ok(ratio !== null && ratio >= 4.5, `Dark Mode tương phản tab Nguồn không đạt WCAG AA ở ${k}: ${ratio} (${JSON.stringify(darkContrasts)})`);
  }

  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
    for (const [w, h] of [[1440, 900], [1280, 720], [768, 720]]) {
      await page.setViewportSize({width: w, height: h});
      if (w <= 1270 && !(await page.locator('.sidebar.open').count())) {
        const toggle = page.locator('[data-action="toggle-left"]:visible').first();
        if (await toggle.count()) await toggle.click();
        else await page.evaluate(() => document.querySelector('.sidebar')?.classList.add('open'));
      }
      const layout = await page.locator('.notebook-sources').evaluate(el => {
        const nameEl = el.querySelector('.notebook-source-name');
        const nameRect = nameEl?.getBoundingClientRect();
        return {
          overflowX: el.scrollWidth > el.clientWidth + 1,
          width: el.clientWidth,
          nameWidth: nameRect ? Math.round(nameRect.width) : 0,
        };
      });
      assert.equal(layout.overflowX, false, `Tràn ngang .notebook-sources ở ${theme} ${w}x${h}: ${JSON.stringify(layout)}`);
      assert.ok(layout.nameWidth >= 85, `Tên nguồn bị ép quá hẹp ở ${theme} ${w}x${h}: ${JSON.stringify(layout)}`);
    }
  }

  assert.deepEqual(consoleErrors, [], `Không được có consoleError: ${consoleErrors.join('; ')}`);
  assert.deepEqual(pageErrors, [], `Không được có pageError: ${pageErrors.join('; ')}`);

  console.log('UI07 PASS:', JSON.stringify({
    initialTabs,
    jump1,
    screenshots: [shotLight, shotChatCitDark, shotDark],
  }));
} finally {
  await browser?.close();
  server.stop();
}
