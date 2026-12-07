import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {dependency, chromePath} from '../runtime.mjs';

// Chạy độc lập trên FastAPI dữ liệu tạm trong %TEMP% (hoặc EXAMAKER_TEST_URL nếu truyền sẵn).
const externalUrl = process.env.EXAMAKER_TEST_URL || '';
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-editor-polish-'));
const server = externalUrl ? null : await startWorkspaceServer(dataDir);
const base = externalUrl || server.base;
const browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});

try {
  const page = await browser.newPage({viewport: {width: 1440, height: 900}});
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(`${base}/#workspace`, {waitUntil: 'networkidle'});
  await page.locator('.paper').waitFor();
  await page.waitForFunction(() => document.querySelector('header.document-header'));
  await page.evaluate(() => document.fonts.ready);

  // Mở tab Nguồn để kiểm cỡ chữ Unslop, thanh tìm nguồn NotebookLM & nút Tạo ghi chú.
  await page.locator('.sidebar .tabs [data-notebook-tab]').click();
  await page.locator('.notebook-sources').waitFor({state: 'visible'});
  assert.equal(
    await page.locator('.notebook-actions button').first().evaluate((n) => getComputedStyle(n).fontSize),
    '14px',
  );
  assert.equal(await page.locator('.notebook-search #source-search-query').count(), 1);
  const paperFont = await page.locator('.paper').evaluate((n) => getComputedStyle(n).fontFamily);
  assert.match(paperFont, /Times New Roman/);

  // Icon SVG ở nút Mẫu lệnh (bỏ emoji 📚) + hover giữ scale none.
  const assistantOpen = await page.locator('.assistant.open').count();
  if (!assistantOpen) {
    await page.locator('header [data-action="toggle-ai"]').click();
    await page.locator('.assistant.open').waitFor();
  }
  assert.equal(await page.locator('.prompt-library-trigger svg').count(), 1);
  assert.ok(!(await page.locator('.prompt-library-trigger').innerText()).includes('📚'));
  const promptBtn = page.locator('.prompt-library-trigger');
  await promptBtn.hover();
  assert.equal(await promptBtn.evaluate((n) => getComputedStyle(n).scale), 'none');

  // Đóng trợ lý tạm để thao tác ghi chú thoáng trên 1440px, rồi kiểm 1 hàng công cụ ghi chú & Dark Mode WCAG AA.
  await page.locator('header [data-action="toggle-ai"]').click();
  await page.getByRole('button', {name: '＋ Tạo ghi chú', exact: true}).click();
  const note = page.locator('.notebook-note');
  const editor = note.locator('.tiptap');
  await editor.fill('Ghi chú kiểm tra giao diện');
  await editor.press('Control+a');
  await note.locator('[data-note-command="bold"]').click();
  assert.equal(await editor.locator('strong').count(), 1);
  await note.locator('[data-note-command="undo"]').click();
  await note.locator('[data-note-command="redo"]').click();
  assert.equal(await editor.locator('strong').count(), 1);

  const toolbar = note.locator('.notebook-note-toolbar');
  const rows = await toolbar
    .locator('[data-note-command]')
    .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().top)));
  assert.equal(new Set(rows).size, 1, 'Công cụ ghi chú phải nằm cùng một hàng');

  await note.locator('[data-note-command="rule"]').scrollIntoViewIfNeeded();
  await note.locator('[data-note-command="rule"]').click();
  assert.equal(await editor.locator('hr').count(), 1);

  await page.locator('[data-theme-toggle]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.waitForTimeout(200);
  const contrast = await note.evaluate((n) => {
    const rgb = (value) => (value.match(/[0-9.]+/g) || []).slice(0, 3).map(Number);
    const luminance = (value) =>
      rgb(value)
        .map((v) => {
          v /= 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        })
        .reduce((acc, ch, i) => acc + ch * [0.2126, 0.7152, 0.0722][i], 0);
    const fg = luminance(getComputedStyle(n.querySelector('[data-note-command=bold]')).color);
    const bg = luminance(getComputedStyle(n).backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  assert.ok(contrast >= 4.5, `Chữ công cụ ghi chú phải đủ tương phản (${contrast.toFixed(2)}:1)`);

  await editor.fill('Các câu hỏi cần bám sát nguồn, có đáp án và lời giải rõ ràng.');
  await note.locator('[data-note-command="codeBlock"]').scrollIntoViewIfNeeded();
  await note.locator('[data-note-command="codeBlock"]').click();
  assert.equal(await editor.locator('pre').count(), 1);
  await note.locator('[data-note-command="undo"]').click();
  assert.equal(await editor.locator('pre').count(), 0);
  await toolbar.evaluate((n) => {
    n.scrollLeft = 0;
  });
  await page.locator('[data-note-saving]').filter({hasText: 'Đã lưu ✓'}).waitFor();
  await note.locator('[data-note-close]').click();

  // Kiểm responsive 1050 / 760 / 390 không tràn ngang và điều hướng giữ được khả năng bấm.
  for (const width of [1050, 760, 390]) {
    await page.setViewportSize({width, height: 850});
    await page.waitForTimeout(160);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      `${width}: tràn ngang`,
    );
    assert.ok(
      await page.locator('.paper-scroll').evaluate((n) => n.getBoundingClientRect().height > 300),
      `${width}: giấy bị che`,
    );
    if (width <= 760) {
      const hdrRect = await page.locator('header.top').evaluate((n) => n.getBoundingClientRect());
      const paperRect = await page.locator('.paper-scroll').evaluate((n) => n.getBoundingClientRect());
      assert.ok(hdrRect.height <= 240, `${width}: header quá cao (${hdrRect.height})`);
      assert.ok(hdrRect.bottom <= paperRect.top + 1, `${width}: header đè .paper-scroll`);
      assert.ok(await page.locator('header .design-rail [data-action="design-home"]').isVisible());
    }
  }

  // Kiểm Lỗi 18 ở 768x720: nút Đề cộng đồng nằm trọn trong .assistant
  await page.setViewportSize({width: 768, height: 720});
  await page.waitForTimeout(160);
  if (!(await page.locator('.assistant.open').count())) {
    await page.locator('header [data-action="toggle-ai"]').click();
    await page.locator('.assistant.open').waitFor();
  }
  const sourceDisclosure = page.locator('details.assistant-source-disclosure');
  if (await sourceDisclosure.count() && !(await sourceDisclosure.evaluate(el => el.open))) {
    await sourceDisclosure.locator('summary').click();
  }
  const commFits = await page.evaluate(() => {
    const a = document.querySelector('.assistant')?.getBoundingClientRect();
    const comm = document.querySelector('[data-action="community-exams"]')?.getBoundingClientRect();
    return Boolean(a && comm && comm.right <= a.right + 1 && comm.left >= a.left - 1);
  });
  assert.equal(commFits, true, '768x720: nút Đề cộng đồng phải nằm gọn trong .assistant');

  // Kiểm Lỗi 20b: Chèn -> Hình minh họa SVG hiện đủ 4 nút mẫu hình học và đổi sang Đường tròn & tiếp tuyến
  await page.locator('header [data-action="toggle-ai"]').click();
  await page.setViewportSize({width: 1440, height: 900});
  await page.waitForTimeout(200);
  await page.locator('[data-menu="insert"]').locator('visible=true').first().click();
  await page.locator('.studio-insert-menu [data-action="geometry"]').click();
  await page.locator('#figure-form.visual-figure-form').waitFor({state: 'visible'});
  assert.equal(await page.locator('#figure-form .figure-preset-btn').count(), 4);
  await page.locator('#figure-form .figure-preset-btn[data-figure-preset="circle_tangent"]').click();
  assert.match(await page.locator('#figure-caption').inputValue(), /Đường tròn \(O\)/);
  await page.locator('#dialog [data-action="close"]').click();

  await page.setViewportSize({width: 1440, height: 900});
  await page.waitForTimeout(160);
  assert.equal(
    await page.locator('header .design-rail').evaluate((n) => getComputedStyle(n).display),
    'flex',
  );
  assert.equal(await page.locator('header .design-rail [data-priority-hidden]').count(), 0);

  await page.emulateMedia({reducedMotion: 'reduce'});
  assert.equal(await promptBtn.evaluate((n) => getComputedStyle(n).transitionDuration), '0s');
  assert.deepEqual(errors, []);
  console.log('PASS editor-polish-browser');
} finally {
  await browser.close();
  server?.stop();
  await rm(dataDir, {recursive: true, force: true}).catch(() => {});
}
