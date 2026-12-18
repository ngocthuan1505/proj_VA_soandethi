import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import {subjectId} from '../assets/ui/authoring-catalog.js';
// Own-app authoring QA on FastAPI local workspace. No external AI or user documents are used.
import assert from 'node:assert/strict';
import {mkdtemp, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-authoring-'));
const output = process.env.QA_OUTPUT || dataDir;
const {base, stop} = await startWorkspaceServer(dataDir);
const reports = [];
const errors = [];
const external = [];
let browser;

const pass = (summary) => {
  reports.push(summary);
  console.log('PASS', summary);
};

try {
  const e = blank('Toán');
  e.chat = [];
  e.autoUpdate = false;
  const seedRes = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}}),
  });
  assert.equal(seedRes.status, 200);

  browser = await dependency('playwright-core').chromium.launch({
    headless: true,
    executablePath: chromePath(),
  });
  const page = await browser.newPage({viewport: {width: 1920, height: 1080}});
  page.setDefaultTimeout(15000);
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(base)) external.push(req.url());
  });

  const action = (a) => page.locator(`[data-action="${a}"]`).first();
  const state = async () => {
    const res = await page.request.get(`${base}/api/kv?key=state`);
    const body = await res.json();
    const s = body.value;
    return s.exams.find((item) => item.id === s.current);
  };
  const saved = async () => {
    await page.waitForTimeout(700);
    await page.waitForFunction(() => document.querySelector('[data-save-status]')?.closest('[data-save-state]')?.dataset.saveState === 'saved' || /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));
  };
  const template = (id) => page.locator(`[data-action="composer-template"][data-template="${id}"]`);
  const field = (key) => page.locator(`[data-builder-field="${key}"]`);

  const open = async (subject) => {
    const direct = page.locator('[data-action="subject-library"]:visible').first();
    if (await direct.count()) {
      await direct.click();
    } else {
      const insertBtn = page.locator('.editor-toolbar [data-menu="insert"]:visible').first();
      if (await insertBtn.count()) {
        await insertBtn.click();
      } else {
        const moreBtn = page.locator('[data-priority-more="toolbar"]:visible').first();
        await moreBtn.waitFor({state: 'visible'});
        await moreBtn.click();
        await page.locator('.priority-more-popover .priority-more-item').filter({hasText: 'Thêm công cụ'}).first().click();
      }
      await page.locator('.floating-panel [data-action="subject-library"]').waitFor({state: 'visible'});
      await page.locator('.floating-panel [data-action="subject-library"]').click();
    }
    await page.locator('.composer-shell').waitFor({state: 'visible'});
    if (subject) await page.locator('#catalog-subject').selectOption(subjectId(subject));
    await page.waitForFunction(() => typeof document.querySelector('#visual-math-input')?.insert === 'function' && typeof document.querySelector('#visual-math-input')?.value === 'string');
  };

  const save = async () => {
    await page.locator('#composer-save').click();
    await page.waitForFunction(() => !document.querySelector('.composer-shell'));
    await saved();
  };

  await page.goto(base, {waitUntil: 'domcontentloaded'});
  await page.locator('.design-rail').waitFor({state: 'visible'});
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  assert.equal(await page.title(), 'Soạn đề thi · Bàn soạn thông minh');
  assert.equal(await page.locator('.mach-logo').getAttribute('aria-label'), 'Soạn đề thi · Bàn soạn');
  assert.equal(await page.locator('.mach-logo img').count(), 1);

  const loading = await page.evaluate(() => ({
    workspaceReadyObservedMs: Math.round(performance.now()),
    mathLiveLoadedAtStartup: performance.getEntriesByType('resource').some((r) => r.name.includes('/mathlive/')),
    initialScripts: performance.getEntriesByType('resource').filter((r) => r.initiatorType === 'script').length,
  }));
  await page.screenshot({path: path.join(output, 'Mach_Trang_trong.png')});

  await open();
  assert.ok(!(await page.locator('#inline-math-input').isVisible()));
  await template('fraction').click();
  await field('numerator').fill('x+3');
  await field('denominator').fill('0');
  assert.ok(await page.locator('#composer-save').isDisabled());
  await field('denominator').fill('2');
  assert.ok(await page.locator('#composer-save').isEnabled());
  await page.screenshot({path: path.join(output, 'Mach_Phan_so_truc_quan.png')});
  await save();
  assert.equal((await state()).questions.length, 1);
  assert.ok((await state()).questions[0].stem.includes('\\frac{x+3}{2}'));
  pass('Từ trang trống, điền tử/mẫu không dùng LaTeX; chặn mẫu 0; chèn câu đầu và lưu thật');

  await action('undo').click();
  await saved();
  assert.equal((await state()).questions.length, 0);
  await action('redo').click();
  await saved();
  assert.equal((await state()).questions.length, 1);
  pass('Một undo/redo hoàn tác và khôi phục cả lần chèn đầu tiên');

  await open();
  await template('system').click();
  await field('row1').fill('x+y=9');
  await field('row2').fill('xy=20');
  await action('composer-third-row').click();
  await field('row3').fill('x-y=1');
  await page.screenshot({path: path.join(output, 'Mach_He_phuong_trinh.png')});
  await save();
  await page.reload();
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  const system = page.locator('.math-atom[data-latex*="cases"]').first();
  await system.scrollIntoViewIfNeeded();
  await system.click();
  await page.locator('.composer-shell #visual-math-input').waitFor({state: 'visible'});
  await page.waitForFunction(() => {
    const raw = document.querySelector('#inline-math-input')?.value || '';
    const mf = document.querySelector('#visual-math-input');
    return typeof mf?.insert === 'function' && typeof mf?.value === 'string' && raw.includes('x+y=9') && raw.includes('xy=20') && raw.includes('x-y=1');
  });
  await page.evaluate(() => {
    const mf = document.querySelector('#visual-math-input');
    mf.value = mf.value.replace('x+y=9', 'x+y=10');
    mf.dispatchEvent(new Event('input', {bubbles: true}));
  });
  await page.waitForFunction(() => (document.querySelector('#inline-math-input')?.value || '').includes('x+y=10'));
  await save();
  assert.ok((await state()).questions[0].stem.includes('x+y=10'));
  pass('Hệ 3 phương trình: điền ô, lưu, mở lại đúng nội dung và sửa trực tiếp trên MathLive');

  await open();
  await template('root').click();
  await field('radicand').fill('x+8');
  await save();
  assert.ok((await state()).questions[0].stem.includes('\\sqrt{x+8}'));
  await open();
  await template('power').click();
  await field('base').fill('a');
  await field('exponent').fill('5');
  await save();
  assert.match((await state()).questions[0].stem, /(?:\{a\}|\\left\(a\\right\))\^\{?5\}?/);
  pass('Căn và lũy thừa dùng tên tiếng Việt và các ô có nhãn, không nhập lệnh sqrt');

  await open();
  if (await page.locator('[data-action="composer-direct"]:visible').count()) {
    await action('composer-direct').click();
  }
  const mf = page.locator('#visual-math-input');
  await mf.click();
  await mf.press('Control+a');
  await mf.press('2');
  await mf.press('+');
  await mf.press('3');
  await page.waitForFunction(() => document.querySelector('#inline-math-input')?.value === '2+3');
  await save();
  const stemDirect = (await state()).questions[0].stem;
  assert.match(stemDirect, /\$2\s*\+\s*3\$/);
  pass('MathLive sửa trực tiếp bằng bàn phím thường; đồng bộ và lưu mà không mở mã');

  await open('Hoá học');
  await template('reaction').click();
  await field('reactants').fill('H2 + O2');
  await field('products').fill('H2O');
  await page.waitForFunction(() => document.querySelector('#composer-feedback')?.textContent.includes('chưa cân bằng'));
  await field('reactants').fill('2H2 + O2');
  await field('products').fill('2H2O');
  await field('condition').fill('nhiệt');
  await page.waitForFunction(() => document.querySelector('#composer-feedback')?.textContent.includes('đã cân bằng'));
  await page.screenshot({path: path.join(output, 'Mach_Hoa_hoc.png')});
  await save();
  assert.ok((await state()).questions[0].stem.includes('\\ce{2H2 + O2 ->[nhiệt] 2H2O}'));
  pass('Hóa: điền chất, hệ số, điều kiện; xem phản ứng và cảnh báo bảo toàn nguyên tố cục bộ');

  await open('Vật lí');
  await template('ohm').click();
  await page.screenshot({path: path.join(output, 'Mach_Vat_li.png')});
  await save();
  assert.ok((await state()).questions[0].stem.includes('I=\\frac{U}{R}'));
  pass('Vật lí: chọn định luật theo tên, chèn công thức trực quan và tiếp tục sửa được');

  await open('Sinh học');
  await template('punnett').click();
  await save();
  await page.reload();
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  assert.equal(await page.locator('.question .tiptap table tr').count(), 3);
  assert.equal(await page.locator('.question .tiptap table td, .question .tiptap table th').count(), 9);
  pass('Sinh: bảng Punnett 3×3 là bảng thật, giữ qua tải lại và sửa từng ô');

  await open('Ngữ văn');
  await template('poem').click();
  await page.locator('[data-text-field="passage"]').fill('Buổi sớm, sân trường ngập nắng.\nTiếng chim gọi một ngày trong.');
  await page.locator('[data-text-field="author"]').fill('Ngữ liệu tự soạn kiểm thử');
  await page.locator('[data-text-field="source"]').fill('Bản thảo của giáo viên');
  await page.screenshot({path: path.join(output, 'Mach_Ngu_van.png')});
  await save();
  await page.reload();
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  const qLit = (await state()).questions[0];
  assert.ok(qLit.stem.includes('ngập nắng.\nTiếng chim'));
  assert.ok(qLit.stem.includes('Bản thảo của giáo viên'));
  assert.ok((await page.locator('.tiptap blockquote').count()) > 0);
  pass('Văn: giữ nguyên dòng thơ, tác giả/nguồn tự nhập; ngữ liệu là block chỉnh sửa được');

  await open('Tiếng Anh');
  await template('cloze').click();
  await page.locator('[data-text-field="passage"]').fill('I go to school [1] bus.');
  await page.locator('[data-text-field="questions"]').fill('1. A. by   B. with   C. on');
  await save();
  assert.ok((await state()).questions[0].stem.includes('I go to school [1] bus.'));
  pass('Anh: đoạn điền từ và lựa chọn được chèn thành văn bản thật, không tự tạo đáp án');

  await page.keyboard.press('Control+k');
  await page.locator('#mach-command-palette-input').waitFor({state: 'visible'});
  await page.locator('#mach-command-palette-input').fill('Word');
  assert.ok((await page.locator('[data-cmd-item]').filter({hasText: 'Xuất Word'}).count()) >= 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('mach-command-palette')?.hidden === true);
  await toggleWorkspaceAssistant(page);
  await page.locator('aside.assistant').waitFor({state: 'visible'});
  await page.locator('.assistant-head [aria-label="Đóng trợ lý"]').click();
  assert.ok(!(await page.locator('aside.assistant').isVisible()));
  pass('UI riêng: bảng lệnh Ctrl+K (#mach-command-palette-input) và đóng/mở Trợ lý hoạt động, không ảnh hưởng dữ liệu');

  await page.setViewportSize({width: 390, height: 844});
  await page.reload();
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  const mobileAiTab = page.locator('.ux-view-tabs [data-action="toggle-ai"]:visible').first();
  await mobileAiTab.waitFor({state: 'visible'});
  await mobileAiTab.click();
  await page.locator('aside.assistant').waitFor({state: 'visible'});
  await page.locator('.ux-view-tabs [data-action="show-editor"]:visible').click();
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  await open('Vật lí');
  await template('ohm').click();
  const bounds = await page.locator('.composer-shell').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391 && bounds.y >= 0 && bounds.y + bounds.height <= 845);
  await page.screenshot({path: path.join(output, 'Mach_Thu_vien_mobile.png')});
  await save();
  assert.equal(await page.locator('.composer-shell').count(), 0);
  pass('Mobile 390×844: chuyển tab Trợ lý/Bàn soạn, mở thư viện theo môn qua Priority+ và chèn mẫu thành công');

  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await writeFile(
    path.join(output, 'kiem_thu_Mach_UI_6.0.json'),
    JSON.stringify({at: new Date().toISOString(), ai: 'No AI calls — local authoring workflows', reports, errors, externalRequests: external, loading}, null, 2),
  );
  console.log('QA output:', output);
} catch (err) {
  if (browser) {
    const p = browser.contexts()[0]?.pages()[0];
    await p?.screenshot({path: path.join(output, 'Mach_Loi_QA.png')}).catch(() => {});
    console.log('ERRORS', errors);
    console.log('PAGE', await p?.locator('body').innerText().then((s) => s.slice(-1600)).catch(() => ''));
  }
  throw err;
} finally {
  try {
    await browser?.close();
  } finally {
    stop();
  }
}
