import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank, uid} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: Kho đề mở trước đồng bộ, chỉ dựng thumbnail nhìn thấy và giữ bộ lọc khi có bản mới', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-library-'));
  const {base, stop} = await startWorkspaceServer(dir);
  let browser, release;
  try {
    const exams = Array.from({length: 40}, (_, i) => {
      const e = blank('Toán'); e.title = `Kho kiểm thử ${i + 1}`;
      e.questions = Array.from({length: 20}, (_, j) => ({id: uid(), v: 1, type: 'mcq', stem: `Câu ${j + 1}: $\\frac{x^2+1}{2}$`, options: ['$1$','$2$','$3$','$4$'], answer: 0, answerKnown: true, points: 1, level: 0, explanation: ''}));
      return e;
    });
    const state = {version: 1, current: exams[0].id, exams, prefs: []};
    const put = value => fetch(base + '/api/kv', {method: 'PUT', headers: {Origin: base, 'Content-Type': 'application/json'}, body: JSON.stringify({key: 'state', value})});
    assert.equal((await put(state)).status, 200);
    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/#workspace');
    await page.locator('.paper .question').first().waitFor();
    const gate = new Promise(resolve => { release = resolve; });
    let finished = false;
    await page.route('**/api/kv?key=state', async route => { await gate; await route.continue(); finished = true; });
    await page.evaluate(() => { window.libraryPanels = [document.querySelector('header.top'), document.querySelector('.paper')]; });
    await page.locator('.library-nav summary').click();
    await page.locator('.library-nav [data-action="library"]').click();
    await page.locator('.library-page .wb-library-card').first().waitFor();
    assert.equal(finished, false, 'Kho phải hiện khi yêu cầu đồng bộ vẫn đang bị giữ');
    assert.equal(await page.locator('.wb-library-card').count(), 40);
    assert.ok(await page.locator('.wb-exam-paper').count() < 40, 'Không dựng toàn bộ bản xem trước khi mở kho');
    assert.equal(await page.locator('.library-page').isVisible(), true);
    assert.equal(await page.locator('.paper:visible').count(), 0, 'Kho là trang riêng, không chồng lên bàn soạn');
    assert.equal(await page.locator('.library-page .wb-library-backup').count(), 0);
    await page.locator('[data-library-view="list"]').click();
    assert.equal(await page.locator('.wb-exam-paper').count(), 0, 'Chế độ danh sách không cần render LaTeX thumbnail');
    await page.locator('#library-filter').fill('Kho kiểm thử 40');
    await page.waitForFunction(() => document.querySelectorAll('.wb-library-card').length === 1);
    const extra = blank('Toán'); extra.title = 'Đề từ cửa sổ khác';
    assert.equal((await put({...state, exams: [...exams, extra]})).status, 200);
    release();
    await page.waitForFunction(() => document.getElementById('library-tab-active-count')?.textContent === '41');
    assert.equal(await page.locator('#library-filter').inputValue(), 'Kho kiểm thử 40');
    assert.equal(await page.locator('.wb-library-card').count(), 1);
    await page.locator('#library-filter').fill('');
    await page.waitForFunction(() => document.querySelectorAll('.wb-library-card').length === 41);
    await page.locator('[data-library-view="grid"]').click();
    await page.locator('.wb-exam-paper section').first().waitFor();
    await page.locator('.wb-exam-preview').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    assert.deepEqual(errors, []);
  } finally {
    release?.(); await browser?.close(); await stop(); await fs.rm(dir, {recursive: true, force: true});
  }
});
