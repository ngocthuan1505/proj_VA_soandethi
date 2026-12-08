import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const keepOutput = Boolean(process.env.QA_OUTPUT || process.env.MATH_RESULTS);
const dir = await mkdtemp(path.join(os.tmpdir(), 'mach-math-'));
const output = process.env.QA_OUTPUT || dir;
const server = await startWorkspaceServer(dir);
const {base, stop} = server;

let browser;
const errors = [];

const act = (page, name, scope = page) => scope.locator(`[data-action="${name}"]:visible`).first();
const clickMenu = async (page, menuName, actionName) => {
  await page.locator(`.menu-button[data-menu="${menuName}"]`).click();
  await page.locator(`.document-menu [data-action="${actionName}"]`).click();
};
const state = async (page) => {
  const res = await page.request.get(`${base}/api/kv?key=state`);
  assert.ok(res.ok());
  const payload = await res.json();
  return payload.value.exams.find((e) => e.id === payload.value.current);
};
const save = (page) =>
  page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));
const closeDialog = (page) => act(page, 'close', page.locator('#dialog')).click();
const stripBlockIds = (qs) => qs.map(({blockIds, ...rest}) => rest);

try {
  const {chromium} = dependency('playwright-core');
  browser = await chromium.launch({headless: true, executablePath: chromePath()});
  const context = await browser.newContext({viewport: {width: 1500, height: 1000}});
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  await save(page);

  const geo = await state(page);
  await page.goto(`${base}/?demo=toan#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  await save(page);

  let e = await state(page);
  assert.equal(e.subject, 'Toán');
  assert.equal(e.questions.length, 5);
  assert.equal(await page.locator('.data-card').count(), 0);
  assert.equal(e.questions[0].check.status, 'review');

  const original = structuredClone(e);
  const firstStem = page.locator('.question').first().locator('.stem-editor .tiptap');
  await firstStem.click();
  await firstStem.fill('Trên ℝ, tập nghiệm của phương trình x² = −9 là?');
  await page.waitForTimeout(750);
  await save(page);

  e = await state(page);
  assert.equal(e.questions[0].check.status, 'review');
  assert.ok(e.questions[0].check.evidence.includes('vô nghiệm'));
  assert.deepEqual(stripBlockIds(e.questions.slice(1)), stripBlockIds(original.questions.slice(1)));

  await clickMenu(page, 'tools', 'check-all');
  await page.locator('#dialog [data-action="review"]').first().click();
  assert.equal(await page.locator('#dialog .data-card').count(), 0);
  await page.locator('#dialog [data-action="repair-preview"]').click();
  await page.locator('#dialog [data-action="apply-repair"]').click();
  await save(page);

  e = await state(page);
  assert.equal(e.questions[0].answer, 3);
  assert.equal(e.questions[0].check.status, 'consistent');
  await closeDialog(page);

  await act(page, 'undo').click();
  await save(page);
  assert.equal((await state(page)).questions[0].answer, 1);

  await act(page, 'undo').click();
  await save(page);
  if ((await state(page)).questions[0].stem !== original.questions[0].stem) {
    await act(page, 'undo').click();
    await save(page);
  }
  assert.deepEqual(
    (await state(page)).questions.map((q) => ({stem: q.stem, answer: q.answer})),
    original.questions.map((q) => ({stem: q.stem, answer: q.answer})),
  );

  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  assert.equal((await state(page)).subject, 'Toán');

  await clickMenu(page, 'file', 'export');
  await page.locator('#dialog [data-action="export-file"][data-format="html"][data-teacher="false"]').click();
  await page.locator('.saved-export-link').waitFor();
  const url = await page.locator('.saved-export-link').getAttribute('href');
  const response = await page.request.get(`${base}${url}`);
  assert.ok(response.ok());
  const html = await response.text();
  assert.ok(html.includes('x² = 9'));
  assert.ok(!html.includes('Đáp án lưu'));
  assert.ok(!html.includes('Số người sử dụng thư viện'));
  await closeDialog(page);

  await clickMenu(page, 'file', 'library');
  await page.locator(`[data-action="open-exam"][data-id="${geo.id}"]`).first().click();
  await save(page);
  assert.equal((await state(page)).subject, 'Địa lí');

  await clickMenu(page, 'file', 'library');
  await page.locator(`[data-action="open-exam"][data-id="${original.id}"]`).first().click();
  await page.locator('.paper').waitFor();
  assert.equal((await state(page)).id, original.id);

  await clickMenu(page, 'file', 'new');
  await page.locator('#dialog .new-examples summary').click();
  await page.locator('[data-action="create-sample"][data-subject="Ngữ văn"]').click();
  await save(page);
  assert.equal((await state(page)).subject, 'Ngữ văn');

  await clickMenu(page, 'file', 'library');
  await page.locator(`[data-action="open-exam"][data-id="${original.id}"]`).first().click();
  await page.locator('.paper').waitFor();

  const q2 = page.locator('.question').nth(1).locator('.stem-editor .tiptap');
  await q2.click();
  await q2.fill('Một yêu cầu Toán ngoài các dạng được hỗ trợ.');
  await page.waitForTimeout(750);
  await save(page);
  assert.equal((await state(page)).questions[1].check.status, 'unverified');

  await act(page, 'undo').click();
  await save(page);

  if (process.env.MATH_SCREENSHOT) {
    await page.screenshot({path: process.env.MATH_SCREENSHOT});
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS Toán: tạo 5 câu; kiểm tra; đổi 9→−9; sửa đáp án; hoàn tác; giữ câu khác; lưu/mở lại; xuất HTML thật; mở lại Địa lí/Ngữ văn; dạng chưa hỗ trợ không báo đã giải.',
  );
  if (keepOutput) {
    await writeFile(
      process.env.MATH_RESULTS || path.join(output, 'math-results.json'),
      JSON.stringify(
        {
          passed: true,
          errors,
          subject: 'Toán 9',
          questions: 5,
          flows: [
            'create',
            'check',
            'edit-square',
            'repair',
            'undo',
            'persistence',
            'export',
            'preserve-other-subjects',
            'unsupported-status',
          ],
        },
        null,
        2,
      ),
    );
  }
} finally {
  await browser?.close();
  stop();
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
