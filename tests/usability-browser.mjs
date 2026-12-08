// Disposable FastAPI usability UI checks. AI responses use an explicit local fixture only.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {blank, uid} from '../core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = await mkdtemp(path.join(os.tmpdir(), 'mach-usability-'));
const keepOutput = Boolean(process.env.QA_OUTPUT);
const output = process.env.QA_OUTPUT || dir;
await mkdir(output, {recursive: true});

const server = await startQaFixtureServer(dir, {mode: 'local'});
const {base, stop} = server;

const reports = [];
const errors = [];
let browser;
let page;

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

try {
  await qaControl({delayMs: 450});

  const template = JSON.parse(await readFile(path.join(root, 'assets/reference-exam.json'), 'utf8'));
  const exam = Object.assign(blank('Toán'), template, {
    fullExam: true,
    aiConsent: true,
    autoUpdate: false,
    chat: [],
  });
  for (let i = 1; i <= 12; i++) {
    exam.chat.push(
      {role: 'user', text: `Giải thích bước ${i} giúp mình.`},
      {
        role: 'assistant',
        text: `Bước ${i}: Trừ 3 ở hai vế, rồi chia cho 2. Ta có $2x+3=15$, suy ra $x=6$.\n**Kiểm tra:** $2\\times6+3=15$. Nội dung minh họa để kiểm tra khung chat.`,
      },
    );
  }
  exam.docs = [1, 2, 3].map((n) => ({
    id: uid(),
    kind: 'text',
    name: `Tài liệu minh họa ${n} với tên dài để kiểm tra hiển thị gọn`,
    text: 'Tài liệu kiểm thử cục bộ, không gửi ra ngoài.',
  }));

  const curKv = await (await fetch(`${base}/api/kv?key=state`)).json().catch(() => ({revision: 0}));
  const putRes = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'If-Match': String(curKv?.revision ?? 0), 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: []}}),
  });
  assert.ok(putRes.ok, await putRes.text());

  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  page = await browser.newPage({viewport: {width: 1366, height: 768}});
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));

  const action = (a) => page.locator(`[data-action="${a}"]:visible`).first();
  const ux = (a) => page.locator(`[data-ux-action="${a}"]`);
  const bottom = () =>
    page.waitForFunction(() => {
      const n = document.querySelector('.assistant-body');
      return n && n.scrollHeight - n.clientHeight - n.scrollTop < 24;
    });
  const state = async () => {
    const value = (await (await page.request.get(`${base}/api/kv?key=state`)).json()).value;
    return value.exams.find((e) => e.id === value.current);
  };
  const geometry = () =>
    page.evaluate(() => {
      const rect = (s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return {x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom};
      };
      return {
        width: innerWidth,
        height: innerHeight,
        panel: rect('.assistant'),
        body: rect('.assistant-body'),
        compose: rect('.chat-compose'),
        input: rect('#chat-input'),
        send: rect('#chat-form button[type=submit]'),
        documentWidth: document.documentElement.scrollWidth,
      };
    });

  const stripBlockIds = (qs) => qs.map(({blockIds, ...rest}) => rest);
  await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.paper').waitFor();
  if (!(await page.locator('aside.assistant.open').count())) {
    await page.locator('header [data-action="toggle-ai"]').click();
    await page.locator('aside.assistant.open').waitFor();
  }
  await bottom();
  const initialQuestions = stripBlockIds((await state()).questions);
  let g = await geometry();
  assert.ok(g.body.height >= 280);
  assert.ok(g.compose.height < 320);
  assert.ok(g.body.bottom <= g.compose.y + 2);
  assert.ok(g.send.bottom <= g.panel.bottom && g.send.bottom <= g.height);
  assert.ok(g.input.height <= 60);
  assert.equal(g.documentWidth, g.width);
  if (keepOutput) await page.screenshot({path: path.join(output, 'Mach_Chat_thoang.png')});
  pass('Laptop 1366×768: hội thoại hơn 330 px, ô nhập gọn, nút gửi trong khung, mở ở tin mới nhất');

  const fits = await page.evaluate(() => {
    const r = document.querySelector('.document-page').getBoundingClientRect();
    const s = document.querySelector('.paper-scroll').getBoundingClientRect();
    return r.right <= s.right + 1;
  });
  assert.ok(fits);
  assert.equal(await page.locator('#zoom').inputValue(), 'fit');
  await page.locator('#zoom').selectOption('100');
  await page.waitForFunction(() => document.querySelector('.paper').style.zoom === '1');
  await page.locator('#zoom').selectOption('fit');
  const toolRect = await page.locator('.editor-toolbar').boundingBox();
  const viewRect = await page.locator('.ux-view-tabs').boundingBox();
  assert.ok(toolRect.x + toolRect.width <= viewRect.x + 2);
  pass('Trang đề vừa chiều ngang, chuyển được 100%; nút Đề/Đáp án luôn thấy và không đè thanh công cụ');

  const input = page.locator('#chat-input');
  const beforeFillHeight = (await geometry()).input.height;
  await input.fill(Array(35).fill('Một dòng yêu cầu dài để kiểm tra.').join('\n'));
  g = await geometry();
  assert.ok(g.input.height > beforeFillHeight && g.input.height <= 125 && g.input.height >= 64);
  assert.ok(g.body.height >= 240);
  assert.ok(g.send.bottom <= g.height);
  await input.fill('');
  assert.ok((await geometry()).input.height <= 60);
  pass('Yêu cầu dài cuộn trong ô nhập có giới hạn, xóa chữ thu gọn lại và không che hội thoại/nút gửi');

  await input.fill('Dòng đầu');
  await input.press('Shift+Enter');
  assert.ok((await input.inputValue()).includes('\n'));
  assert.equal((await qaCalls()).count, 0);
  await input.evaluate((n) =>
    n.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, isComposing: true})),
  );
  assert.equal((await qaCalls()).count, 0);
  await input.fill('Giải thích phép tính này');
  await input.press('Enter');
  await page.locator('.assistant-message').last().filter({hasText: 'trả lời giả lập'}).waitFor();
  assert.equal((await qaCalls()).count, 1);
  await bottom();
  pass('Enter gửi, Shift+Enter xuống dòng; Enter khi gõ IME không gửi nhầm, câu mới hiện ở cuối');

  await page.waitForFunction(
    () =>
      !document.querySelector('.ai-stage, .streaming-reply') &&
      !document.querySelector('#chat-form button[type=submit]')?.hidden &&
      !document.querySelector('#chat-form button[type=submit]')?.disabled,
  );
  const chatRoute = '**/api/assistant/chat{,/stream}';
  const replies = page.locator('.assistant-message.role-assistant');
  const beforeReply = await replies.count();
  let releaseReply;
  const gate = new Promise(resolve => { releaseReply = resolve; });
  await page.route(chatRoute, async route => { await gate; await route.continue(); }, {times: 1});
  const pending = page.waitForRequest(request => request.url().includes('/api/assistant/chat'));
  await input.fill('Giải thích thêm giúp mình');
  await input.press('Enter');
  try {
    await pending;
    await page.locator('.assistant-body').evaluate(n => { n.scrollTop = 0; });
    await ux('latest').waitFor({state: 'visible'});
  } finally {
    releaseReply();
  }
  await replies.nth(beforeReply).filter({hasText: 'trả lời giả lập'}).waitFor();
  await ux('latest').filter({hasText: 'tin mới'}).waitFor();
  assert.ok(await page.locator('.assistant-body').evaluate((n) => n.scrollTop < 20));
  await ux('latest').click();
  await bottom();
  pass('Đọc tin cũ không bị kéo xuống khi AI trả lời; có báo tin mới và nút về cuối hội thoại');

  await ux('options').click();
  const putAutoOn = page.waitForResponse((r) => r.url().includes('/api/kv') && r.request().method() === 'PUT');
  await page.locator('#auto-update-answers').check();
  await putAutoOn;
  assert.equal((await state()).autoUpdate, true);
  const putAutoOff = page.waitForResponse((r) => r.url().includes('/api/kv') && r.request().method() === 'PUT');
  await page.locator('#auto-update-answers').uncheck();
  await putAutoOff;
  await page.keyboard.press('Escape');
  assert.equal(await ux('options').getAttribute('aria-expanded'), 'false');
  assert.ok(await ux('options').evaluate((n) => n === document.activeElement));
  assert.deepEqual(stripBlockIds((await state()).questions), initialQuestions);
  pass('Cài đặt AI/đồng bộ nằm trong bảng riêng, thay đổi lưu thật; Esc đóng và trả focus, không đổi đề');

  const beforeWidth = (await geometry()).panel.width;
  await ux('expand').click();
  assert.ok((await geometry()).panel.width >= beforeWidth + 200);
  await page.keyboard.press('Escape');
  assert.ok(Math.abs((await geometry()).panel.width - beforeWidth) < 2);
  pass('Mở rộng chat để đọc công thức dài; Esc thu gọn về bàn soạn');

  await ux('attach').click();
  await page.locator('.ux-attach-menu [data-action="assistant-sources"]').click();
  await page.locator('#assistant-source-form').waitFor();
  for (const checkbox of await page.locator('#assistant-source-form input[name=source]').all()) {
    await checkbox.check();
  }
  await page.locator('#assistant-source-form button[type=submit]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog').open);
  await page.waitForTimeout(650);
  assert.equal((await state()).assistantSources?.length, 3);
  assert.ok((await page.locator('.ux-source-summary').boundingBox()).height <= 37);
  pass('Ba học liệu tên dài vẫn gói trong một hàng cuộn, không đẩy ô chat cao lên');

  await page.setViewportSize({width: 1920, height: 1080});
  await action('design-focus').click();
  assert.ok(!(await page.locator('.assistant').isVisible()));
  await page.locator('.header-actions [data-action=toggle-ai]').click();
  assert.ok(await page.locator('.assistant').isVisible());
  assert.equal(await action('design-focus').getAttribute('aria-pressed'), 'false');
  pass('Mở trợ lý từ chế độ Tập trung thoát đúng chế độ và cập nhật nhãn nút');

  await page.setViewportSize({width: 900, height: 768});
  await page.locator('.header-actions [data-action=toggle-ai]').click();
  assert.ok(!(await page.locator('.assistant').isVisible()));
  await page.locator('.header-actions [data-action=toggle-ai]').click();
  assert.ok(await page.locator('.assistant').isVisible());
  pass('Nút ẩn/hiện chat hoạt động đúng ở màn hình trung gian 900 px');

  await page.setViewportSize({width: 390, height: 844});
  await page.waitForTimeout(150);
  if (!(await page.locator('.assistant').isVisible())) {
    await page.locator('.header-actions [data-action=toggle-ai]').click();
  }
  await page.locator('.assistant').waitFor({state: 'visible'});
  await bottom();
  g = await geometry();
  assert.equal(g.panel.x, 0);
  assert.ok(g.panel.y >= 0 && g.panel.bottom <= 845);
  assert.ok(g.panel.width >= 389 && g.body.height >= 260);
  assert.ok(g.send.bottom <= 844);
  if (keepOutput) await page.screenshot({path: path.join(output, 'Mach_Chat_dien_thoai.png')});
  await page.locator('.assistant [data-action=toggle-ai]').click();
  assert.ok(!(await page.locator('.assistant').isVisible()));
  pass('Điện thoại: chat toàn màn hình, vùng đọc rộng, nút đóng trả về đề');

  await page.setViewportSize({width: 844, height: 390});
  if (!(await page.locator('.assistant').isVisible())) {
    await page.locator('.header-actions [data-action=toggle-ai]').click();
  }
  await page.waitForTimeout(100);
  g = await geometry();
  assert.ok(g.panel.y >= 0 && g.panel.bottom <= 391);
  assert.ok(g.body.height >= 160);
  assert.ok(g.send.bottom <= 390);
  pass('Cửa sổ thấp 844×390: chat và nút gửi nằm trong màn hình, không trôi xuống dưới');

  await ux('options').click();
  await page.locator('.ux-chat-options [data-action=connections]').click();
  await page.locator('.server-ai-panel, #connections-form').first().waitFor();
  const modal = await page.locator('#dialog').boundingBox();
  assert.ok(modal.y >= 0 && modal.y + modal.height <= 391);
  await page.locator('#dialog .modal-body').evaluate((n) => {
    n.scrollTop = n.scrollHeight;
  });
  await page.keyboard.press('Escape');
  pass('Hộp kết nối dài trên cửa sổ thấp: tiêu đề và phần giữa cuộn truy cập được');

  assert.deepEqual(errors, []);
  if (keepOutput) {
    await writeFile(
      path.join(output, 'kiem_thu_UX_chat.json'),
      JSON.stringify({at: new Date().toISOString(), ai: 'Explicit FastAPI local fixture only', checks: reports.length, reports, errors}, null, 2),
    );
  }
} catch (error) {
  if (keepOutput) await page?.screenshot({path: path.join(output, 'Mach_UX_loi.png')}).catch(() => {});
  console.log('CHAT_SCROLL', await page?.locator('.assistant-body').evaluate(n=>({top:n.scrollTop,height:n.clientHeight,total:n.scrollHeight,button:document.querySelector('.ux-jump-latest')?.textContent,hidden:document.querySelector('.ux-jump-latest')?.hidden})).catch(()=>null));
  console.log('PAGE_ERRORS', errors);
  throw error;
} finally {
  await browser?.close();
  stop();
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
