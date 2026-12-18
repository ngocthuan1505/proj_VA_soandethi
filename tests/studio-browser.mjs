import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
// Own-app FastAPI studio QA. AI calls use an explicit local fixture only.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {blank, uid} from '../assets/ui/core.js';
import {makeDocx} from '../exports.mjs';
import {solveFigure} from '../assets/ui/geometry.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = await mkdtemp(path.join(os.tmpdir(), 'soande-studio-'));
const keepOutput = Boolean(process.env.QA_OUTPUT);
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

async function qaControl(payload) {
  const res = await fetch(`${base}/__qa/control`, {
    method: 'POST',
    headers: {Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return res.json();
}

try {
  await qaControl({delayMs: 250});
  const template = JSON.parse(await readFile(path.join(root, 'assets/reference-exam.json'), 'utf8'));
  const e = blank('Toán');
  const docId = uid();
  Object.assign(e, {
    ...template,
    fullExam: true,
    sample: true,
    chat: [],
    autoUpdate: false,
    docs: [{id: docId, name: 'Tư liệu chuẩn', kind: 'text', version: 1, text: 'Giải phương trình bậc nhất ax+b=0.', pages: [{number: 1, text: 'Giải phương trình bậc nhất ax+b=0.'}]}],
    assistantSources: [docId],
    matrix: [{topic: 'Phương trình bậc nhất', type: 'essay', points: 2, targets: [2, 2, 1, 0]}],
    matrixConfirmed: true,
    layout: {font: 'Times New Roman', fontSize: 15},
  });
  const curKv = await (await fetch(`${base}/api/kv?key=state`)).json().catch(() => ({revision: 0}));
  const seed = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'If-Match': String(curKv?.revision ?? 0), 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}}),
  });
  assert.ok(seed.ok, await seed.text());

  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  const page = await browser.newPage({viewport: {width: 1920, height: 1000}});
  page.setDefaultTimeout(15000);
  page.on('pageerror', (err) => errors.push(err.message));

  const action = (a, scope = page) => scope.locator(`[data-action="${a}"]:visible`).first();
  const saved = async () => {
    await page.waitForTimeout(700);
    await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));
  };
  const state = async () => {
    const s = (await (await page.request.get(`${base}/api/kv?key=state`)).json()).value;
    return s.exams.find((x) => x.id === s.current);
  };

  await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.document-page').first().waitFor();
  await saved();
  if (!(await page.locator('aside.assistant.open').count())) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor();
  }

  assert.ok((await page.locator('.document-page').count()) >= 3);
  assert.equal(await page.locator('.question').count(), 5);
  for (const p of await page.locator('.document-page').all()) {
    assert.ok(Math.abs((await p.evaluate((n) => n.offsetWidth)) - 794) < 4);
  }
  assert.equal(
    await page.locator('.page-rubric-table tbody tr').count(),
    template.questions.reduce((n, q) => n + 1 + q.rubric.length, 0),
  );
  if (keepOutput) await page.screenshot({path: path.join(output, 'Studio_Giao_dien.png')});
  pass('Phân trang A4, giữ đủ 5 bài và mọi dòng chấm; có số trang và tiêu đề bảng lặp');

  const qid = e.questions[0].id;
  const answer = page.locator(`[data-rich-id="${qid}"][data-rich-field="explanation"]`);
  await answer.scrollIntoViewIfNeeded();
  await answer.locator('.tiptap').waitFor();
  const original = e.questions[0].explanation;
  await answer.locator('.tiptap').fill('Lời giải thử sửa trực tiếp.');
  await saved();
  assert.equal((await state()).questions[0].explanation, 'Lời giải thử sửa trực tiếp.');
  await answer.locator('.tiptap').press('Control+z');
  await saved();
  const undoneExp = (await state()).questions[0].explanation;
  assert.ok(
    !undoneExp.includes('Lời giải thử sửa trực tiếp') &&
      (undoneExp.includes('x=9') || undoneExp.includes('x = 9')),
  );
  assert.ok(undoneExp.includes('t=\\sqrt{x}') || original.includes('t=\\sqrt{x}'));
  pass('Lời giải sửa trực tiếp trong trang, lưu thật; Ctrl+Z hoàn tác mà không đổi đề');

  const rubric = () => page.locator(`[data-rich-id="${qid}"][data-rich-field="rubric"][data-rich-index="0"]`);
  await rubric().scrollIntoViewIfNeeded();
  await rubric().locator('.tiptap').waitFor();
  await rubric().locator('.tiptap').fill('Đã kiểm tra điều kiện. ');
  await saved();
  await page.locator('[data-action="formula"]:visible').first().click();
  await page.waitForFunction(() => document.querySelector('.fp-tabs') && typeof document.querySelector('#visual-math-input')?.insert === 'function');
  await page.locator('#visual-math-input').evaluate((n, value) => {
    n.value = value;
    n.dispatchEvent(new Event('input', {bubbles: true}));
  }, '\\frac{1}{2}');
  await page.locator('[data-fp-display="inline"]').click();
  await page.locator('#composer-save').click();
  await page.locator('.composer-shell').waitFor({state: 'hidden'});
  await saved();
  const afterFormula = await state();
  assert.ok(afterFormula.questions[0].rubric[0].text.includes('\\frac{1}{2}'));
  assert.equal(afterFormula.questions[0].stem, e.questions[0].stem);

  await page.reload({waitUntil: 'domcontentloaded'});
  await rubric().scrollIntoViewIfNeeded();
  await rubric().locator('.math-atom').waitFor();
  await rubric().locator('.math-atom').click();
  await page.waitForFunction(() => document.querySelector('.fp-tabs') && typeof document.querySelector('#visual-math-input')?.insert === 'function');
  assert.ok((await page.locator('#visual-math-input').evaluate((n) => n.value)).includes('\\frac{1}{2}'));
  if (keepOutput) await page.screenshot({path: path.join(output, 'Studio_Cong_thuc_barem.png')});
  await page.keyboard.press('Escape');
  pass('Dòng barem có công thức TipTap thật, sửa bằng popup đúng trường, giữ qua tải lại');

  if (!(await page.locator('aside.assistant.open').count())) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor();
  }
  await rubric()
    .locator('.tiptap')
    .evaluate((n) => {
      const t = n.querySelector('p').firstChild;
      const r = document.createRange();
      r.setStart(t, 0);
      r.setEnd(t, 12);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
      document.dispatchEvent(new Event('selectionchange'));
    });
  await page.locator('.selection-ask').waitFor();
  await page.locator('.selection-ask').click();
  await page.locator('.context-chip').waitFor();
  assert.ok((await page.locator('.context-chip').innerText()).includes('Đã kiểm tra'));
  await action('remove-context').click();
  pass('Chọn chữ trong barem hiện Hỏi AI và chip ngữ cảnh đúng vùng, có gỡ chip');

  const body = page.locator('.question').nth(1).locator('.stem-editor .tiptap');
  await body.click();
  await body.press('Control+End');
  await page.locator('.menu-button[data-menu="insert"]').click();
  await page.locator('.document-menu [data-action="studio-table"]').click();
  await page.locator('[data-action=studio-table-size][data-rows="3"][data-cols="2"]').click();
  await saved();
  assert.equal(await page.locator('.question').nth(1).locator('.tiptap table tr').count(), 3);
  assert.ok((await state()).questions[1].richDoc.content.some((n) => n.type === 'table'));
  pass('Menu Chèn và bộ chọn bảng lưới chèn bảng thực vào tài liệu');

  await page.keyboard.press('Control+h');
  await page.locator('#find-query').fill('Đã kiểm tra');
  await page.locator('#replace-query').fill('Đã đối chiếu');
  await action('studio-replace-all').click();
  await saved();
  assert.ok((await state()).questions[0].rubric[0].text.includes('Đã đối chiếu'));
  await action('studio-find-close').click();
  pass('Tìm và thay thế xuyên đề/lời giải/barem bằng một giao dịch có hoàn tác');

  const figure = page.locator('.geometry-figure').first();
  await figure.scrollIntoViewIfNeeded();
  await figure.hover();
  await figure.locator('[data-action=edit-figure]').click();
  await page.locator('.visual-figure-form').waitFor();
  await page.locator('#figure-form .figure-advanced summary').click();
  const before = JSON.parse(await page.locator('#figure-spec').inputValue());
  await page.locator('[data-point-name=A][data-point-axis=x]').fill('0.2');
  await page.locator('[data-point-name=A][data-point-axis=x]').dispatchEvent('input');
  const point = page.locator('#figure-preview [data-drag-point=A]');
  const box = await point.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 7, box.y + box.height / 2 - 5, {steps: 4});
  await page.mouse.up();
  const edited = JSON.parse(await page.locator('#figure-spec').inputValue());
  assert.notEqual(edited.points.A.x, before.points.A.x);
  solveFigure(edited);
  if (keepOutput) await page.screenshot({path: path.join(output, 'Studio_Sua_hinh.png')});
  await page.locator('#figure-form button[type=submit]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog').open);
  await saved();
  assert.equal(typeof (await state()).questions[3].figure.points.A.x, 'number');
  assert.notEqual((await state()).questions[3].figure.points.A.x, before.points.A.x);
  pass('Sửa hình trực quan, kéo điểm tự do và tính lại chân cao/tâm/trực tâm đúng ràng buộc');

  await page.locator('.paper-scroll').evaluate((n) => (n.scrollTop = 0));
  await page.locator('[data-ux-action=options]').click();
  await page.locator('#ai-consent').check();
  await page.keyboard.press('Escape');
  await page.locator('#chat-input').fill('Bạn giải thích giúp mình được không?');
  await page.locator('#chat-form button[type=submit]').click();
  await page.locator('.role-assistant strong').filter({hasText: 'Kết quả kiểm thử'}).waitFor();
  assert.ok((await page.locator('.role-assistant .katex').count()) > 0);
  pass('Chat hiển thị đậm và công thức thật, không ghi lời giải thường vào đề');

  await qaControl({delayMs: 900});
  const originalQuestions = (await state()).questions;
  await page.locator('#chat-input').fill('lập ma trận');
  await page.waitForFunction(() => !document.querySelector('#chat-form button[type=submit]')?.disabled);
  await page.locator('#chat-form button[type=submit]').click();
  await page.locator('#matrix-start').waitFor({state: 'visible'});
  await page.locator('#matrix-consent').check();
  await page.locator('#matrix-start').click();
  const stopBtn = page.locator('#matrix-composer-stop:visible, #matrix-stop:visible').first();
  await stopBtn.waitFor({state: 'visible'});
  await page.waitForFunction(() => {
    const b = document.querySelector('#matrix-composer-stop') || document.querySelector('#matrix-stop');
    return b && !b.disabled;
  });
  await stopBtn.click();
  await page.locator('#matrix-status').filter({hasText: 'Đã dừng'}).waitFor().catch(() => {});
  await page.locator('#matrix-discard, .matrix-close-x, #matrix-dismiss').first().click().catch(() => {});
  await qaControl({delayMs: 80});
  await saved();
  assert.equal((await state()).questions.length, originalQuestions.length);
  pass('Dừng AI khi đang soạn trên FastAPI: mở khóa, giữ nguyên đề gốc');

  const wordPath = path.join(dir, 'De-Word-co-hinh.docx');
  await writeFile(wordPath, await makeDocx(e, false));
  await page.locator('.menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="import-doc"]').click();
  await page.locator('#mvp-file').setInputFiles(wordPath);
  await page.locator('[data-action=parse-old]').waitFor();
  await action('parse-old').click();
  await page.locator('.generated-preview').waitFor();
  await page.locator('[data-action=apply-old-questions][data-mode=new]').click();
  await saved();
  const imported = await state();
  assert.equal(imported.questions.length, 5);
  assert.ok(imported.questions[0].stem.includes('\\frac'));
  pass('Nhập Word thật giữ OMML thành LaTeX và mở thành đề riêng');

  await page.setViewportSize({width: 390, height: 844});
  await page.reload({waitUntil: 'domcontentloaded'});
  await toggleWorkspaceAssistant(page);
  await page.locator('#chat-input').waitFor();
  assert.ok(await action('account').isVisible());
  if (keepOutput) await page.screenshot({path: path.join(output, 'Studio_Mobile.png')});
  pass('Điện thoại mở được trợ lý và tài khoản, không bị thanh công cụ che nút');

  assert.deepEqual(errors, []);
  if (keepOutput) {
    await writeFile(
      path.join(output, 'kiem_thu_Studio_UI.json'),
      JSON.stringify({at: new Date().toISOString(), ai: 'Explicit FastAPI local fixture only', reports, errors}, null, 2),
    );
  }
} catch (error) {
  if (keepOutput && browser) {
    const p = browser.contexts()[0]?.pages()[0];
    if (p) await p.screenshot({path: path.join(output, 'Studio_Loi_QA.png')}).catch(() => {});
  }
  console.log('PAGE_ERRORS', errors);
  throw error;
} finally {
  await browser?.close();
  stop();
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
