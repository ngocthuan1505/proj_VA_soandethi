import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
// Integration QA with an explicit FastAPI local AI fixture only.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank, uid} from '../assets/ui/core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

const dir = await mkdtemp(path.join(os.tmpdir(), 'soande-workbench-ui-'));
const keepOutput = Boolean(process.env.QA_OUTPUT || process.env.QA_REPORT);
const output = process.env.QA_OUTPUT || dir;
await mkdir(output, {recursive: true});

const server = await startQaFixtureServer(dir, {mode: 'local'});
const {base, stop} = server;

const reports = [];
const errors = [];
let browser;

const pass = (t) => {
  reports.push(t);
  console.log('PASS', t);
};

async function qaCalls() {
  return (await fetch(`${base}/__qa/calls`)).json();
}

async function qaControl(payload) {
  return (
    await fetch(`${base}/__qa/control`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    })
  ).json();
}

const setChatOption = async (page, id, value) => {
  await page.locator('[data-ux-action=options]').click();
  await page.locator(id).setChecked(value);
  await page.keyboard.press('Escape');
};

try {
  const e = blank('Toán');
  const docId = uid();
  e.grade = '9';
  e.chat = [];
  e.docs = [{id: docId, name: 'Tư liệu Toán 9', kind: 'text', version: 1, text: 'Phương trình bậc nhất và tam giác nhọn đường cao AD.', pages: [{number: 1, text: 'Phương trình bậc nhất và tam giác nhọn đường cao AD.'}]}];
  e.assistantSources = [docId];
  e.matrix = [
    {topic: 'Phương trình bậc nhất', type: 'essay', points: 2, targets: [1, 1, 1, 0]},
    {topic: 'Hình học phẳng', type: 'essay', points: 2, targets: [0, 1, 1, 0]},
  ];
  e.matrixConfirmed = true;
  e.aiConsent = true;
  const curKv = await (await fetch(`${base}/api/kv?key=state`)).json().catch(() => ({revision: 0}));
  const seed = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'If-Match': String(curKv?.revision ?? 0), 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}}),
  });
  assert.ok(seed.ok, await seed.text());

  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  const context = await browser.newContext({viewport: {width: 1920, height: 1000}});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (err) => errors.push(err.message));

  const act = (a, scope = page) => scope.locator(`[data-action="${a}"]:visible`).first();
  const saved = async () => {
    await page.waitForTimeout(800);
    await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));
  };
  const state = async () => {
    const s = (await (await page.request.get(`${base}/api/kv?key=state`)).json()).value;
    return {s, e: s.exams.find((x) => x.id === s.current)};
  };
  const sendChat = async (text) => {
    await page.waitForFunction(() => !document.querySelector('#chat-form button[type=submit]').disabled);
    await page.locator('#chat-input').fill(text);
    await page.locator('#chat-form button[type=submit]').click();
  };

  await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  if (!(await page.locator('aside.assistant.open').count())) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor();
  }

  await sendChat('lập ma trận');
  await page.locator('#matrix-start').waitFor({state: 'visible'});
  await page.locator('#matrix-consent').check();
  await page.locator('#matrix-start').click();
  await page.locator('#matrix-confirm-save').waitFor({state: 'visible', timeout: 45000});
  await page.waitForFunction(() => !document.querySelector('#matrix-confirm-save')?.disabled, {timeout: 45000});
  await page.locator('#matrix-confirm-save').click();
  await saved();

  let current = (await state()).e;
  assert.equal(current.questions.length, 5);
  assert.equal(
    current.questions.reduce((n, q) => n + q.points, 0),
    10,
  );
  assert.ok(current.fullExam);
  for (const table of await page.locator('.full-rubric-table').all()) {
    assert.equal(await table.locator('th').count(), 3);
  }
  assert.equal(await page.locator('.tiptap').first().getAttribute('contenteditable'), 'true');
  pass('FastAPI Auto-Create sinh 5 bài đủ 10 điểm, bảng 3 cột và mở khóa editor');

  await act('undo').click();
  await saved();
  assert.equal((await state()).e.questions.length, 0);
  await act('redo').click();
  await saved();
  assert.equal((await state()).e.questions.length, 5);
  pass('Một Ctrl+Z/hoàn tác bỏ cả lần AI soạn; redo khôi phục đủ đề');

  await page.locator('.outline-item[data-action="select"]').nth(3).click();
  await page.locator('.menu-button[data-menu="insert"]').click();
  await page.locator('.document-menu [data-action="geometry"]').click();
  await page.locator('#figure-form button[type="submit"]').click();
  await saved();
  assert.equal(await page.locator('.geometry-figure svg').count(), 1);
  if (keepOutput) await page.screenshot({path: path.join(output, 'De_day_du_TipTap_hinh_barem.png')});
  pass('Chèn hình học câu 4 trực quan bằng vector SVG');

  await setChatOption(page, '#auto-update-answers', false);
  await page.locator('.tiptap').first().fill('Giải phương trình $2x+3=13$.');
  await saved();
  const before = (await state()).e.questions;
  await qaControl({forceBadBlockIdCount: 1});
  await setChatOption(page, '#ai-consent', true);
  await sendChat('check đáp án và barem của bài đang chọn theo số vừa sửa');
  await page.locator('.proposal-card').waitFor({timeout: 30000});
  const patchCalls = (await qaCalls()).calls.filter((c) => c.purpose.includes('patch')).length;
  assert.ok(patchCalls >= 2);
  await act('show-block-diff').click();
  assert.ok((await page.locator('#dialog del').count()) > 0);
  assert.ok((await page.locator('#dialog ins').count()) > 0);
  await page.locator('#dialog [data-action="apply-block-patch"]').click();
  await saved();
  current = (await state()).e;
  assert.equal(current.questions[0].stem, before[0].stem);
  assert.match(current.questions[0].explanation, /x=5/);
  assert.deepEqual(current.questions.slice(1), before.slice(1));
  pass('Đọc snapshot sau sửa tay; retry patch sai ID; diff; chỉ đổi lời giải/barem của bài chọn');

  await page.locator('.tiptap').first().click();
  await page.locator('.tiptap').first().press('ControlOrMeta+z');
  await saved();
  assert.equal((await state()).e.questions[0].explanation, before[0].explanation);
  pass('Ctrl+Z trong TipTap hoàn tác cùng cụm patch AI');

  await page.locator('[data-action="formula"]:visible').first().click();
  await page.waitForFunction(() => document.querySelector('.fp-tabs') && typeof document.querySelector('#visual-math-input')?.insert === 'function');
  await page.locator('#visual-math-input').evaluate((n, value) => {
    n.value = value;
    n.dispatchEvent(new Event('input', {bubbles: true}));
  }, '\\ce{2H2 + O2 -> 2H2O}');
  await page.locator('#composer-save').click();
  await page.locator('.composer-shell').waitFor({state: 'hidden'});
  await saved();
  assert.ok((await page.locator('.math-atom .katex').count()) > 0);
  assert.match((await state()).e.questions[0].stem, /\\ce/);
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.math-atom').first().waitFor();
  pass('Công thức/mhchem là node TipTap, render và lưu qua tải lại');

  await page.locator('.menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="share"]').click();
  await page.locator('#share-form button[type=submit]').click();
  const share = await page.locator('#share-url').inputValue();
  const shared = await (await fetch(share)).text();
  assert.ok(shared.includes('Bản chia sẻ · chỉ xem') || shared.includes('Bản chia sẻ chỉ xem'));
  assert.ok(!shared.includes('HƯỚNG DẪN CHẤM VÀ BIỂU ĐIỂM'));
  assert.ok(!shared.includes('Lời giải kiểm thử'));
  await act('share', page.locator('#dialog')).click();
  await act('revoke-share', page.locator('#dialog')).click();
  await page.locator('#dialog [data-action="revoke-share"]').waitFor({state: 'hidden'});
  assert.equal((await fetch(share)).status, 404);
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state: 'hidden'});
  pass('Liên kết chỉ xem không lộ đáp án, thu hồi có hiệu lực');

  await page.locator('.menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="library"]').click();
  await page.locator('#library-filter').fill('chuỗi không tồn tại');
  assert.equal(await page.locator('.wb-library-card:visible').count(), 0);
  await page.locator('#library-filter').fill('');
  await act('duplicate-exam', page.locator('#dialog')).click();
  await page.waitForFunction(() => document.querySelectorAll('.wb-library-card').length === 2);
  assert.equal((await state()).s.exams.length, 2);
  await act('close', page.locator('#dialog')).click();
  pass('Kho đề tìm kiếm và nhân bản thật');

  await context.setOffline(true);
  await page.locator('.tiptap').first().fill('Bản sửa khi mất mạng $x=7$.');
  await page.waitForTimeout(1100);
  await context.setOffline(false);
  await page.waitForTimeout(1200);
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.tiptap').first().waitFor();
  assert.match((await state()).e.questions[0].stem, /Bản sửa khi mất mạng/);
  pass('Mất mạng vẫn lưu bản cục bộ; kết nối lại đồng bộ và tải lại không mất chữ');

  await act('account').click();
  await page.locator('#dialog').getByText('Dữ liệu trên máy', {exact: false}).waitFor();
  await page.keyboard.press('Escape');
  pass('Kiểm thông tin lưu cục bộ trên máy PoC (tài khoản nhóm tách ở online-browser.mjs)');

  assert.deepEqual(errors, []);
  if (keepOutput) {
    const outFile = process.env.QA_REPORT || path.join(output, 'kiem_thu_workbench_UI.json');
    await writeFile(
      outFile,
      JSON.stringify({at: new Date().toISOString(), ai: 'explicit FastAPI fixture', reports, errors}, null, 2),
    );
  }
} catch (error) {
  if (keepOutput && browser) {
    const p = browser.contexts()[0]?.pages()[0];
    if (p) await p.screenshot({path: path.join(output, 'workbench-ui-failure.png')}).catch(() => {});
  }
  console.log('PAGE_ERRORS', errors);
  throw error;
} finally {
  await browser?.close();
  stop();
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
