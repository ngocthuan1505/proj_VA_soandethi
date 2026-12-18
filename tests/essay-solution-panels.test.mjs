import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank, uid} from '../assets/ui/core.js';
import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: tự luận tách giải thích và các bước, giữ thang điểm và không lưu giả bước cũ', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-essay-'));
  const {base, stop} = await startWorkspaceServer(dir);
  let browser;
  try {
    const e = blank('Toán');
    const q = {id: uid(), v: 1, type: 'essay', stem: 'Giải phương trình $2x+1=5$.', options: [], answer: null, points: 1, level: 0, explanation: 'Phương trình có nghiệm $x=2$.', solutionSteps: ['Chuyển vế:\n\n$$\\begin{aligned}2x&=5-1\\\\&=4\\end{aligned}$$\n\nTa đã đưa phương trình về dạng $2x=4$.', 'Chia hai vế cho $2$: $x=2$.', 'Thử lại: $2\\cdot2+1=5$.'], rubric: [{text: 'Biến đổi đúng và kết luận nghiệm', points: 1}]};
    const legacy = {...q, id: uid(), explanation: 'Chuyển vế: $2x=4$.\nChia hai vế cho $2$: $x=2$.\nKết luận: nghiệm là $2$.', solutionSteps: undefined};
    e.questions = [q, legacy];
    assert.equal((await fetch(base + '/api/kv', {method: 'PUT', headers: {Origin: base, 'Content-Type': 'application/json'}, body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}})})).status, 200);
    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/#workspace');
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    const first = page.locator(`.paper .question[data-q="${q.id}"]`);
    assert.match(await first.locator('.solution-mode-btn[data-mode="short"]').innerText(), /Giải thích đáp án/);
    assert.match(await first.locator('.solution-mode-btn[data-mode="steps"]').innerText(), /Đáp án chi tiết từng bước/);
    assert.equal(await first.locator('.solution-short-pane').isVisible(), true);
    assert.equal(await first.locator('.solution-short-pane [data-action="q-generate-solution"]').isVisible(), true);
    await first.locator('.solution-mode-btn[data-mode="steps"]').click();
    assert.deepEqual(await first.locator('.step-badge').allTextContents(), ['Bước 1', 'Bước 2', 'Bước 3']);
    assert.ok(await first.locator('.solution-steps-pane .katex').count() > 0);
    assert.equal(await first.locator('.solution-steps-pane .katex-error').count(), 0);
    const display = first.locator('.md-katex-display').first();
    assert.equal(await display.evaluate(el => getComputedStyle(el).display), 'block');
    assert.ok(await display.evaluate(el => parseFloat(getComputedStyle(el).marginTop)) >= 12);
    assert.ok(await first.locator('.step-body').first().locator('p').count() >= 2);
    assert.equal(await first.locator('.solution-steps-pane [data-action="q-generate-solution"]').isVisible(), true);
    assert.equal(await first.locator('.rubric-table').count(), 1);
    const second = page.locator(`.paper .question[data-q="${legacy.id}"]`);
    await second.locator('.solution-mode-btn[data-mode="steps"]').click();
    assert.equal(await second.locator('.step-badge').count(), 3);
    const saved = await (await fetch(base + '/api/kv?key=state')).json();
    assert.deepEqual(saved.value.exams[0].questions[0].solutionSteps, q.solutionSteps);
    assert.equal(saved.value.exams[0].questions[1].solutionSteps, undefined);
    await first.locator('.solution-mode-btn[data-mode="short"]').click();
    assert.equal(await first.locator('.solution-short-pane').isVisible(), true);
    assert.equal(await first.locator('.solution-steps-pane').isVisible(), false);
    await page.locator('.ux-view-tabs [data-action="view-student"]').click();
    assert.equal(await page.locator('.answer-area').count(), 0);
    assert.equal(await page.locator('.essay-answer').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close(); await stop(); await fs.rm(dir, {recursive: true, force: true});
  }
});
