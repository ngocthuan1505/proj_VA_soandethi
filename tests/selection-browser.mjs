import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
// Selection/AI editing QA uses an explicit FastAPI local fixture and disposable documents.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureBlocks} from '../assets/ui/blocks.js';
import {blank, uid} from '../assets/ui/core.js';
import {documentPlain} from '../assets/ui/rich-document.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

const dir = await mkdtemp(path.join(os.tmpdir(), 'mach-selection-'));
const keepOutput = Boolean(process.env.QA_OUTPUT);
const output = process.env.QA_OUTPUT || dir;
await mkdir(output, {recursive: true});

const server = await startQaFixtureServer(dir, {mode: 'local'});
const {base, stop} = server;

const reports = [];
const errors = [];
let browser;
let page;

const p = (...content) => ({type: 'paragraph', attrs: {id: uid()}, content});
const t = (text, bold = false) => ({type: 'text', text, ...(bold ? {marks: [{type: 'bold'}]} : {})});
const math = () => ({type: 'mathInline', attrs: {id: uid(), latex: 'x+1', display: false}});
const make = (doc) => ({
  id: uid(),
  v: 1,
  type: 'essay',
  points: 2,
  richDoc: doc,
  stem: documentPlain(doc),
  explanation: 'Lời giải giữ nguyên.',
  explanationDoc: {type: 'doc', content: [p(t('Lời giải ', true), t('giữ nguyên.'))]},
  options: [],
  rubric: [
    {text: 'Nhận biết hình ảnh.', points: 1},
    {text: 'Phân tích tác dụng.', points: 1},
  ],
  check: null,
});

const pass = (text) => {
  reports.push(text);
  console.log('PASS', text);
};

async function qaCalls() {
  const res = await fetch(`${base}/__qa/calls`);
  return res.json();
}

async function qaControl(payload) {
  const res = await fetch(`${base}/__qa/control`, {
    method: 'POST',
    headers: {Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return res.json();
}

try {
  const e = blank('Ngữ văn');
  e.chat = [];
  e.fullExam = true;
  e.aiConsent = true;
  e.autoUpdate = false;
  e.questions = [
    make({
      type: 'doc',
      content: [
        p(t('Mở đầu. ', true), t('Lặp lại '), math(), t(' rồi '), math(), t('. Lặp lại cuối.')),
        p(t('Đoạn thứ hai giữ nguyên.')),
      ],
    }),
    make({type: 'doc', content: [p(t('Đọc đoạn văn. '), t('Hãy phân tích hình ảnh.', true))]}),
    make({
      type: 'doc',
      content: [
        p(t('Giữ đầu. ', true), t('Phần một cần sửa.')),
        p(t('Phần hai cần sửa. '), t('Giữ cuối.', true)),
        p(t('Đoạn ngoài giữ nguyên.', true)),
      ],
    }),
  ];
  ensureBlocks(e);

  const curKv = await (await fetch(`${base}/api/kv?key=state`)).json().catch(() => ({revision: 0}));
  const seedRes = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'If-Match': String(curKv?.revision ?? 0), 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}}),
  });
  assert.ok(seedRes.ok, await seedRes.text());

  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  page = await browser.newPage({viewport: {width: 1740, height: 1100}});
  page.setDefaultTimeout(15000);
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  if (!(await page.locator('aside.assistant.open').count())) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor();
  }

  const action = (a) => page.locator(`[data-action="${a}"]:visible`).first();
  const state = async () => {
    const s = (await (await page.request.get(`${base}/api/kv?key=state`)).json()).value;
    return s.exams.find((item) => item.id === s.current);
  };
  const saved = async () => {
    await page.waitForTimeout(650);
    await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));
  };
  const setOptionMode = async (modeValue) => {
    await page.locator('[data-ux-action="options"]').click();
    await page.locator('#chat-mode').selectOption(modeValue);
    await page.locator('#ai-consent').check();
    await page.keyboard.press('Escape');
  };
  const send = async (text) => {
    await page.waitForFunction(() => !document.querySelector('#chat-form button[type=submit]').disabled);
    const replies = await page.locator('.assistant-message.role-assistant').count();
    await page.locator('#chat-input').fill(text);
    await page.locator('#chat-form button[type=submit]').click();
    await page.waitForFunction(
      (prevReplies) =>
        !document.querySelector('#chat-form button[type=submit]').disabled &&
        (document.querySelectorAll('.assistant-message.role-assistant').length > prevReplies ||
          Boolean(document.querySelector('.proposal-card'))),
      replies,
    );
  };
  const editor = (i, field = 'stem', index = 0) =>
    page.locator(
      `[data-rich-id="${e.questions[i].id}"][data-rich-field="${field}"]${field === 'rubric' ? `[data-rich-index="${index}"]` : ''}`,
    );
  const select = async (locator, needle, last = false) => {
    await locator.scrollIntoViewIfNeeded();
    await locator.locator('.tiptap').waitFor();
    await locator.locator('.tiptap').evaluate(
      (n, {needle: targetNeedle, last: pickLast}) => {
        n.focus();
        const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
        const matches = [];
        let node;
        while ((node = walker.nextNode())) {
          if (node.parentElement.closest('.math-atom')) continue;
          const at = pickLast ? node.textContent.lastIndexOf(targetNeedle) : node.textContent.indexOf(targetNeedle);
          if (at >= 0) matches.push({text: node, at});
        }
        const m = pickLast ? matches.at(-1) : matches[0];
        if (!m) throw Error('Selection text missing');
        const r = document.createRange();
        r.setStart(m.text, m.at);
        r.setEnd(m.text, m.at + targetNeedle.length);
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(r);
        document.dispatchEvent(new Event('selectionchange'));
      },
      {needle, last},
    );
    await page.locator('.selection-ask').waitFor();
    await page.locator('.selection-ask').click();
  };
  const apply = async () => {
    await action('show-block-diff').click();
    await page.locator('#dialog [data-action="apply-block-patch"]').click();
    await saved();
  };

  await setOptionMode('auto');

  await select(editor(0), 'Lặp lại', true);
  assert.ok((await page.locator('.context-chip').innerText()).includes('Đề bài'));
  const original = await state();
  await send('Sửa đoạn này thành RÚT GỌN');
  await page.locator('.proposal-card').waitFor();
  assert.equal((await state()).questions[0].stem, original.questions[0].stem);
  const callsAfterPatch = (await qaCalls()).calls.filter((c) => c.purpose.includes('patch'));
  assert.ok(callsAfterPatch.length >= 1);
  await apply();
  const replaced = (await state()).questions[0];
  const expectedStart = original.questions[0].stem.lastIndexOf('Lặp lại');
  assert.equal(
    replaced.stem,
    `${original.questions[0].stem.slice(0, expectedStart)}RÚT GỌN${original.questions[0].stem.slice(expectedStart + 'Lặp lại'.length)}`,
  );
  assert.deepEqual(replaced.richDoc.content[1], original.questions[0].richDoc.content[1]);
  assert.deepEqual(replaced.richDoc.content[0].content[0].marks, [{type: 'bold'}]);
  assert.equal(replaced.richDoc.content[0].content.filter((n) => n.type === 'mathInline').length, 2);
  pass('Bôi đen lần xuất hiện thứ hai sau công thức: đúng offset, xem trước rồi mới sửa, giữ chữ và định dạng ngoài vùng');

  await action('undo').click();
  await saved();
  assert.deepEqual((await state()).questions[0].richDoc, original.questions[0].richDoc);
  const countBefore = (await qaCalls()).count;
  await send('Rút gọn đoạn đã chọn thêm nữa');
  assert.equal((await qaCalls()).count, countBefore);
  assert.ok((await page.locator('.assistant-body').innerText()).includes('Bôi đen lại'));
  assert.equal(await page.locator('#chat-input').inputValue(), 'Rút gọn đoạn đã chọn thêm nữa');
  pass('Hoàn tác khôi phục cả định dạng; vùng cũ không ngầm mở rộng và yêu cầu lỗi được giữ để sửa lại');

  await action('remove-context').click();
  assert.equal(await page.locator('.context-chip').count(), 0);
  await setOptionMode('edit');
  await send('Rút gọn giúp tui');
  assert.equal((await qaCalls()).count, countBefore);
  assert.ok((await page.locator('.assistant-body').innerText()).includes('Bôi đen một đoạn'));
  await setOptionMode('auto');
  pass('Gỡ ngữ cảnh không gửi ngầm câu đang chọn, không gọi AI khi phạm vi còn thiếu');

  await send('Viết lại đề bài 2 cho rõ hơn');
  await page.locator('.proposal-card').waitFor();
  assert.equal((await state()).questions[1].stem, original.questions[1].stem);
  assert.equal(await page.locator('.plan-card').count(), 0);
  await apply();
  assert.equal((await state()).questions[1].stem, 'Đọc đoạn văn và nêu nội dung chính.');
  assert.equal((await state()).questions[0].stem, original.questions[0].stem);
  pass('Chat gọi đúng Bài 2, xem đề xuất ngay trong đề rồi mới chấp nhận; không tạo đề mới hoặc đổi bài khác');

  await select(editor(0, 'rubric', 1), 'Phân');
  await send('Sửa bước đang chọn cho rõ hơn');
  await page.locator('.proposal-card').waitFor();
  await apply();
  const current = await state();
  assert.equal(current.questions[0].rubric[0].text, 'Nhận biết hình ảnh.');
  assert.equal(current.questions[0].rubric[1].text, 'Nêu  tích tác dụng.');
  assert.equal(current.questions[0].rubric[1].points, 1);
  assert.equal(current.questions[0].stem, original.questions[0].stem);
  pass('Bôi đen bước barem thứ hai chỉ sửa đúng chữ trong bước đó, giữ bước khác, điểm và đề bài');

  await select(editor(0, 'explanation'), 'Lời giải');
  await setOptionMode('ask');
  const beforeAsk = await state();
  await send('Sửa câu này giúp tui, nhưng chỉ hỏi để biết cách làm');
  assert.equal((await qaCalls()).calls.at(-1).purpose, 'chat');
  assert.deepEqual((await state()).questions, beforeAsk.questions);
  pass('Chế độ Chỉ hỏi luôn chỉ trả lời, có đề hiện tại và lịch sử liên quan; không ghi lời giải chat vào đề');

  await setOptionMode('auto');
  await editor(0).scrollIntoViewIfNeeded();
  await editor(0).locator('.math-atom').nth(1).click();
  await page.locator('[data-action=ask-formula-ai]').click();
  assert.equal(await page.locator('.composer-shell').count(), 0);
  assert.ok(!(await page.locator('body').evaluate((n) => n.classList.contains('composer-open'))));
  await send('Giải thích công thức này');
  const formulaCall = (await qaCalls()).calls.at(-1);
  assert.equal(formulaCall.purpose, 'chat');
  assert.ok(formulaCall.preview.includes('x+1') || formulaCall.preview.includes('x + 1'));
  pass('Hai công thức giống nhau: Hỏi AI lấy đúng công thức thứ hai và đóng sạch hộp công thức');

  await editor(2).scrollIntoViewIfNeeded();
  await editor(2)
    .locator('.tiptap')
    .evaluate((n) => {
      n.focus();
      const a = n.querySelectorAll('p')[0].childNodes[1];
      const z = n.querySelectorAll('p')[1].firstChild;
      const r = document.createRange();
      r.setStart(a, 0);
      r.setEnd(z, 16);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
      document.dispatchEvent(new Event('selectionchange'));
    });
  await page.locator('.selection-ask').waitFor();
  await page.locator('.selection-ask').click();
  const beforeMulti = (await state()).questions[2];
  await send('Sửa phần này thành HAI ĐOẠN');
  await page.locator('.proposal-card').waitFor();
  await apply();
  const multi = (await state()).questions[2];
  assert.ok(multi.stem.includes('Ý mới.\nMột ý khác.'));
  assert.deepEqual(multi.richDoc.content.at(-1), beforeMulti.richDoc.content.at(-1));
  assert.ok(multi.richDoc.content[0].content[0].marks.some((m) => m.type === 'bold'));
  pass('Sửa qua hai đoạn giữ xuống dòng và định dạng đoạn ngoài vùng, không làm phẳng toàn tài liệu');

  await select(editor(2), 'Một ý khác.');
  const beforeGuard = await state();
  let intercepted = 0;
  await page.route('**/api/assistant/patch', async (route) => {
    intercepted++;
    if (intercepted === 1) {
      const q = beforeGuard.questions[2];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Đề xuất sai phạm vi giả lập',
          edits: [
            {op: 'replace', blockId: q.blockIds.stem, content: 'Đổi cả bài ngoài vùng chọn.'},
            {op: 'replace', blockId: q.blockIds.explanation, content: q.explanation},
            {op: 'replace', blockId: q.blockIds.rubric, content: q.rubric},
          ],
        }),
      });
    } else {
      await route.continue();
    }
  });
  await send('Sửa đoạn này thành RÚT GỌN');
  assert.equal(intercepted, 2);
  assert.deepEqual((await state()).questions, beforeGuard.questions);
  await page.unroute('**/api/assistant/patch');
  await apply();
  assert.ok((await state()).questions[2].stem.startsWith('Giữ đầu. Ý mới.\nRÚT GỌN'));
  pass('Frontend chặn cả phản hồi server sửa quá vùng, yêu cầu làm lại trước khi xem/áp dụng; đề gốc không bị chạm');

  await select(editor(0, 'explanation'), 'Lời giải');
  const beforeStop = await state();
  const stopText = 'Sửa lời giải này cho rõ hơn';
  await qaControl({delayMs: 1200});
  const reqPromise = page.waitForRequest((req) => req.url().endsWith('/api/assistant/patch'));
  const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/assistant/patch'));
  await page.locator('#chat-input').fill(stopText);
  await page.locator('#chat-form button[type=submit]').click();
  await reqPromise;
  const stopBtn = page.getByRole('button', {name: 'Dừng chờ đề xuất', exact: true});
  await stopBtn.waitFor();
  await stopBtn.click();
  assert.match((await failed).failure().errorText, /ABORTED|FAILED/);
  await page.locator('.assistant-message').last().filter({hasText: 'Đã dừng chờ đề xuất sửa. Bạn có thể gửi lại yêu cầu.'}).waitFor();
  assert.equal(await page.locator('#chat-input').inputValue(), stopText);
  assert.equal(await page.locator('.proposal-card').count(), 0);
  await qaControl({delayMs: 80});
  assert.deepEqual((await state()).questions, beforeStop.questions);
  await send(stopText);
  await page.locator('.proposal-card').waitFor();
  assert.deepEqual((await state()).questions, beforeStop.questions);
  pass('Dừng yêu cầu sửa đang chờ, giữ đề và yêu cầu nhập lại; gửi lại vẫn xem được đề xuất mới');

  assert.deepEqual(errors, []);
  if (keepOutput) {
    await page.screenshot({path: path.join(output, 'Mach_Sua_vung_chat.png')});
    await writeFile(
      path.join(output, 'kiem_thu_chon_sua_chat.json'),
      JSON.stringify({at: new Date().toISOString(), ai: 'Explicit FastAPI local fixture', checks: reports.length, reports, errors}, null, 2),
    );
  }
} catch (error) {
  if (keepOutput) await page?.screenshot({path: path.join(output, 'Mach_Sua_vung_Loi.png')}).catch(() => {});
  console.log('ERRORS', errors);
  console.log('UI', (await page?.locator('.assistant-body').innerText().catch(() => ''))?.slice(-1800));
  throw error;
} finally {
  await browser?.close();
  stop();
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
