import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank, uid} from '../assets/ui/core.js';
import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: popover Chèn bảng 5x10 (1 × 1, Tùy chọn khác) và hộp thoại Chèn bảng (Số hàng, Số cột, Hàng đầu là tiêu đề)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-table-picker-'));
  const {base, stop} = await startWorkspaceServer(dir);
  let browser;
  try {
    const e = blank('Toán');
    const q1 = {id: uid(), v: 1, type: 'essay', stem: 'Bài 1.', options: [], answer: null, points: 2, level: 0, explanation: '', rubric: []};
    const q2 = {id: uid(), v: 1, type: 'essay', stem: 'Bài 2.', options: [], answer: null, points: 2, level: 0, explanation: '', rubric: []};
    e.questions = [q1, q2];
    const putRes = await fetch(base + '/api/kv', {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}}),
    });
    assert.equal(putRes.status, 200);

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.goto(base + '/#workspace');
    const q1Editor = page.locator(`#q-${q1.id} .stem-editor .tiptap`);
    await q1Editor.waitFor({state: 'visible'});
    await q1Editor.click();

    await page.locator('.editor-toolbar [data-action="studio-table"]').click();
    const picker = page.locator('.floating-panel.table-picker-panel');
    await picker.waitFor({state: 'visible'});
    await page.locator('.paper-scroll').evaluate(async el=>{
      el.scrollTop=el.scrollTop ? 0 : 1;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    assert.equal(await picker.isVisible(),true,'Cuộn bản giấy không được đóng popover neo vào thanh công cụ cố định');

    assert.equal(await picker.locator('.table-grid button[data-action="studio-table-size"]').count(), 50);
    assert.equal(await picker.locator('.table-grid .hover-cell').count(), 1);
    assert.equal((await picker.locator('#table-size-label').innerText()).trim(), '1 × 1');
    assert.match(await picker.locator('[data-action="studio-table-custom"]').innerText(), /Tùy chọn khác/);

    await picker.locator('.table-grid [data-rows="3"][data-cols="4"]').hover();
    assert.equal(await picker.locator('.table-grid .hover-cell').count(), 12);
    assert.equal((await picker.locator('#table-size-label').innerText()).trim(), '3 × 4');

    await picker.locator('[data-action="studio-table-custom"]').click();
    assert.equal(await picker.count(), 0);
    const form = page.locator('#dialog[open] #studio-table-form');
    await form.waitFor({state: 'visible'});

    assert.match(await page.locator('#dialog .modal-head h2').innerText(), /Chèn bảng/);
    assert.equal((await page.locator('#dialog .modal-head p').innerText()).trim(), 'Thiết lập định dạng cho nội dung đang chọn.');
    assert.equal(await form.locator('[name="rows"]').inputValue(), '3');
    assert.equal(await form.locator('[name="cols"]').inputValue(), '3');
    assert.equal(await form.locator('[name="withHeaderRow"]').isChecked(), true);

    await form.locator('[name="rows"]').fill('4');
    await form.locator('[name="cols"]').fill('5');
    await form.locator('button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    assert.equal(await page.locator(`#q-${q1.id} .tiptap table tr`).count(), 4);
    assert.equal(await page.locator(`#q-${q1.id} .tiptap table th`).count(), 5);
    assert.equal(await page.locator(`#q-${q1.id} .tiptap table td`).count(), 15);

    const q2Editor = page.locator(`#q-${q2.id} .stem-editor .tiptap`);
    await q2Editor.click();
    await page.locator('.editor-toolbar [data-action="studio-table"]').click();
    await page.locator('.table-picker-panel [data-action="studio-table-custom"]').click();
    await form.waitFor({state: 'visible'});
    await form.locator('[name="rows"]').fill('2');
    await form.locator('[name="cols"]').fill('3');
    await form.locator('[name="withHeaderRow"]').uncheck();
    await form.locator('button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    assert.equal(await page.locator(`#q-${q2.id} .tiptap table tr`).count(), 2);
    assert.equal(await page.locator(`#q-${q2.id} .tiptap table th`).count(), 0);
    assert.equal(await page.locator(`#q-${q2.id} .tiptap table td`).count(), 6);

    // Hover submenus must retain the parent and the local custom table controls.
    await page.locator('[data-action="menu"][data-menu="insert"]').first().click();
    const insertMenu = page.locator('.studio-insert-menu');
    await insertMenu.locator('[data-action="studio-table"]').hover();
    const submenu = page.locator('.insert-submenu.table-picker-panel');
    await submenu.waitFor({state: 'visible'});
    assert.equal(await submenu.locator('.table-grid button').count(), 50);
    assert.equal(await insertMenu.isVisible(), true);
    await insertMenu.locator('[data-action="studio-media"]').hover();
    await page.locator('.insert-submenu.media-menu-panel').waitFor({state: 'visible'});
    assert.equal(await page.locator('.insert-submenu').count(), 1);
    await insertMenu.locator('[data-action="studio-question"]').hover();
    await page.locator('.insert-submenu.studio-question-menu').waitFor({state: 'visible'});
    await insertMenu.locator('[data-action="geometry"]').click();
    await page.locator('#figure-form').waitFor({state: 'visible'});
    assert.equal(await page.locator('.insert-submenu').count(), 0);
    await page.locator('#dialog [data-action="close"]').click();
    await page.locator('[data-action="menu"][data-menu="insert"]').first().click();
    await insertMenu.locator('[data-action="studio-table"]').hover();
    await submenu.locator('[data-action="studio-table-custom"]').click();
    await form.waitFor({state: 'visible'});
    assert.equal(await page.locator('.insert-submenu').count(), 0);
    assert.equal(await insertMenu.count(), 0);

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await stop();
    await fs.rm(dir, {recursive: true, force: true});
  }
});
