import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank} from '../assets/ui/core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Bàn soạn sau merge: ghi chú đối xứng, menu riêng hàng, chọn nguồn không reset header và chat không cắt nút', {timeout: 90000}, async t => {
  const chrome = chromePath();
  if (!chrome) return t.skip('Cần Chrome để kiểm tra bố cục');
  const data = await mkdtemp(path.join(os.tmpdir(), 'examaker-polish-'));
  const server = await startWorkspaceServer(data);
  let browser;
  try {
    const exam = blank('Toán');
    exam.docs = [{id: 'ui-note', name: 'Ghi chú kiểm thử', notebookNote: true, kind: 'text', text: 'Một ghi chú để kiểm tra thao tác nguồn.', version: 1}];
    const response = await fetch(server.base + '/api/kv', {method: 'PUT', headers: {Origin: server.base, 'Content-Type': 'application/json'}, body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: [], trash: []}})});
    assert.equal(response.status, 200);
    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chrome});
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.base + '/#workspace');
    await openWorkspaceNotebook(page);
    await page.locator('[data-note-source="ui-note"]').waitFor();
    assert.equal(await page.title(), 'ExaMaker');
    await page.evaluate(() => { window.headerBeforeToggle = document.querySelector('header.top'); });
    const beforeSelection = await page.evaluate(async () => { const db = await import('/assets/ui/storage.js'); const state = await db.get('state'); return state.exams[0].history.length; });
    await page.locator('[data-note-source="ui-note"]').check();
    await page.waitForFunction(() => document.querySelector('[data-save-status]')?.textContent !== 'Đang lưu…');
    const afterSelection = await page.evaluate(async () => { const db = await import('/assets/ui/storage.js'); const state = await db.get('state'); return state.exams[0].history.length; });
    assert.equal(afterSelection, beforeSelection);
    const checkbox = page.locator('[data-note-source="ui-note"]');
    assert.match(await checkbox.evaluate(node => getComputedStyle(node).backgroundImage), /svg/);
    await checkbox.hover();
    assert.notEqual(await checkbox.evaluate(node => getComputedStyle(node.parentElement).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await page.evaluate(() => window.headerBeforeToggle === document.querySelector('header.top')), true);
    const sourceMenu = page.locator('[data-source-row="ui-note"] .notebook-source-menu');
    await sourceMenu.locator('summary').click();
    const menuSize = await sourceMenu.locator('div').evaluate(node => ({width: node.getBoundingClientRect().width, icons: [...node.querySelectorAll('svg')].map(icon => icon.getBoundingClientRect().width)}));
    assert.ok(menuSize.width < 260);
    assert.ok(menuSize.icons.every(width => width === 18));
    await sourceMenu.locator('summary').click();
    await page.locator('[data-note-open][data-doc="ui-note"]').click();
    await page.locator('.notebook-note .tiptap').waitFor();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const metrics = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
        return {header: rect('header.top'), left: rect('.sidebar'), note: rect('.notebook-note'), menuInHeader: Boolean(document.querySelector('header.top > .header-document-menu')), overflow: document.documentElement.scrollWidth > innerWidth};
      });
      assert.equal(metrics.menuInHeader, true);
      assert.equal(metrics.overflow, false);
      assert.ok(Math.abs(metrics.left.width - metrics.note.width) < 1, JSON.stringify(metrics));
      assert.ok(Math.abs(metrics.left.height - metrics.note.height) < 1);
      assert.ok(metrics.note.y >= metrics.header.bottom + 7);
      assert.ok(metrics.note.bottom <= 893);
    }
    await page.locator('.notebook-note .tiptap').fill('Nội dung đã sửa và cần giữ sau khi đóng.');
    await page.locator('[data-note-close]').click();
    await page.locator('[data-note-open][data-doc="ui-note"]').click();
    assert.match(await page.locator('.notebook-note .tiptap').innerText(), /Nội dung đã sửa/);
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForFunction(() => Number.parseFloat(document.documentElement.style.getPropertyValue('--workspace-top')) >= document.querySelector('header.top').getBoundingClientRect().bottom);
    const mobileNote = await page.evaluate(() => ({note: document.querySelector('.notebook-note').getBoundingClientRect().toJSON(), header: document.querySelector('header.top').getBoundingClientRect().toJSON()}));
    assert.ok(mobileNote.note.y >= mobileNote.header.bottom + 7, JSON.stringify(mobileNote));
    assert.ok(mobileNote.note.right <= 383);
    assert.ok(mobileNote.note.bottom <= 837);
    await page.setViewportSize({width: 1440, height: 900});
    await page.locator('[data-note-close]').click();
    await page.locator('.notebook-actions [data-action="import-notebook-source"]').click();
    await page.locator('.source-import-picker').waitFor();
    const picker = await page.locator('.source-import-picker').evaluate(node => ({width: node.getBoundingClientRect().width, drop: node.querySelector('.source-picker-drop').getBoundingClientRect().width, icons: [...node.querySelectorAll('svg')].map(svg => svg.getBoundingClientRect().width), buttons: [...node.querySelectorAll('.source-picker-choices button')].map(button => ({width: button.getBoundingClientRect().width, overflow: button.scrollWidth > button.clientWidth}))}));
    assert.ok(picker.icons.every(width => width <= 28));
    assert.ok(picker.drop >= picker.width - 2);
    assert.ok(picker.buttons.every(button => !button.overflow));
    for (const theme of ['light','dark']) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      assert.equal(await page.locator('.source-picker-choices button').first().evaluate(node => getComputedStyle(node).borderRadius), '999px');
      assert.doesNotMatch(await page.locator('#dialog').evaluate(node => getComputedStyle(node).backgroundColor), /rgba/);
    }
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('#dialog').evaluate(node => node.scrollWidth > node.clientWidth), false);
    await page.setViewportSize({width:1440,height:900});
    await page.waitForTimeout(250);
    await page.screenshot({path: 'C:/Users/admin/AppData/Local/Temp/examaker-source-picker.png'});
    await page.locator('[data-source-picker="paste"]').click();
    await page.locator('#source-picker-paste').waitFor({state:'visible'});
    await page.keyboard.press('Escape');
    await toggleWorkspaceAssistant(page);
    await page.locator('#chat-time-preset').waitFor({state: 'visible'});
    const composer = await page.locator('.compose-bottom').evaluate(node => {
      const send = node.querySelector('#chat-send').getBoundingClientRect();
      const time = node.querySelector('#chat-time-preset').getBoundingClientRect();
      const buttons = [...node.querySelectorAll('button')].map(b => b.getBoundingClientRect()).filter(r => r.width > 0);
      return {send, time, box: node.getBoundingClientRect(), buttons};
    });
    assert.ok(composer.time.width >= 112);
    assert.ok(Math.abs(composer.send.y - composer.time.y) < 2);
    assert.ok(composer.buttons.every(r => r.left >= composer.box.left && r.right <= composer.box.right + 1 && r.bottom <= composer.box.bottom + 1),'Các nút có thể xuống hàng nhưng phải nằm gọn trong ô soạn');
    assert.equal(await page.locator('.ruler-toggle').count(), 0);
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('#chat-input').focus();
    assert.equal(await page.locator('.assistant-welcome').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    server.stop();
  }
});
