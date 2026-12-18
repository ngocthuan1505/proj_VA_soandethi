import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import {openWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {blank, uid} from '../assets/ui/core.js';

test('Chrome: chọn câu, chuyển tab và chọn nguồn không dựng lại các panel', {timeout: 180000}, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-response-'));
  const {base, stop} = await startWorkspaceServer(dir);
  let browser;
  try {
    const exam = blank('Toán');
    exam.questions = Array.from({length: 60}, (_, i) => ({id: uid(), v: 1, type: 'mcq', stem: `Câu kiểm thử ${i + 1}: $x^2+1$`, options: ['1','2','3','4'], answer: 1, answerKnown: true, points: 1, level: 0, topic: 'Số học', explanation: ''}));
    exam.chat = Array.from({length: 30}, (_, i) => ({role: i % 2 ? 'assistant' : 'user', text: `Lượt ${i + 1}: $x^2+1=2$ và $\\frac{1}{2}$. `.repeat(8)}));
    exam.docs = [{id: uid(), name: 'Nguồn kiểm thử', version: 1, text: 'Nội dung nguồn kiểm thử.'}];
    exam.assistantSources = [];
    const saved = await fetch(base + '/api/kv', {method: 'PUT', headers: {Origin: base, 'Content-Type': 'application/json'}, body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: []}})});
    assert.equal(saved.status, 200);
    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1600, height: 1000}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/#workspace');
    await page.locator('.paper .question').first().waitFor({timeout: 60000}).catch(async error => {
      console.log('Chẩn đoán mở đề', {errors, state: await page.evaluate(() => ({url:location.href, questions:document.querySelectorAll('.question').length, body:document.body.innerText.slice(0,2500)}))});
      throw error;
    });
    await openWorkspaceAssistant(page);
    await page.locator('#chat-input').fill('Bản nháp phải được giữ nguyên');
    await page.evaluate(() => {
      window.responsePanels = ['header.top', '.paper', '.editor-toolbar', 'aside.assistant', '#chat-input'].map(s => document.querySelector(s));
      window.selectedEventCount = 0;
      document.addEventListener('question-selected', () => window.selectedEventCount++);
    });
    const mounted = await page.locator('.stem-editor[data-editor-mounted]').count();
    assert.ok(mounted < 60, 'Không khởi tạo editor cho tất cả câu ngoài màn hình');
    const samples = await page.evaluate(async ids => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const values = [];
      for (const id of ids) {
        const start = performance.now();
        const done = new Promise(resolve => document.addEventListener('question-selected', resolve, {once: true}));
        const button = document.createElement('button'); button.dataset.action = 'select'; button.dataset.id = id;
        document.body.append(button); button.click(); await done; const handled = performance.now() - start; button.remove();
        await frame(); await frame(); values.push({handled: Math.round(handled), painted: Math.round(performance.now() - start)});
      }
      return values;
    }, exam.questions.slice(1, 9).map(q => q.id));
    assert.equal(await page.evaluate(() => window.selectedEventCount), 8, 'Mỗi lần chọn chỉ phát một sự kiện');
    for (const tab of ['templates', 'outline']) {
      await openWorkspaceNotebook(page);
      await page.locator(`.sidebar [data-action="tab"][data-tab="${tab}"]`).click();
      assert.ok(await page.evaluate(() => window.responsePanels.every(n => n?.isConnected)), 'Đổi tab không được dựng lại panel khác');
    }
    await openWorkspaceNotebook(page);
    let sourceWrites = 0;
    page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith('/api/kv')) sourceWrites++; });
    await page.locator('[data-note-source]').first().check();
    await page.evaluate(() => { const box = document.querySelector('[data-note-source]'); for (let i = 0; i < 10; i++) box.click(); });
    await page.waitForFunction(() => document.querySelector('.compose-sources-summary')?.textContent === '1 nguồn đã chọn');
    assert.ok(await page.evaluate(() => window.responsePanels.every(n => n?.isConnected)));
    assert.equal(await page.locator('#chat-input').inputValue(), 'Bản nháp phải được giữ nguyên');
    await page.waitForFunction(() => document.querySelector('header.top .saved')?.dataset.saveState === 'saved');
    assert.ok(sourceWrites <= 2, `Bấm nguồn liên tiếp chỉ nên lưu theo lô: ${sourceWrites}`);
    await page.reload();
    await page.locator('.paper .question').first().waitFor();
    await openWorkspaceNotebook(page);
    assert.equal(await page.locator('[data-note-source]').first().isChecked(), true);
    console.log('Chọn câu → 2 khung hình (ms), đề 60 câu / 30 tin nhắn:', samples);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close(); await stop(); await fs.rm(dir, {recursive: true, force: true});
  }
});
