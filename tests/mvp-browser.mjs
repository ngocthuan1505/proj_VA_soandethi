import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
// End-to-end FastAPI QA. The AI service below is an explicit local fixture, not a live model.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromePath, dependency} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = await mkdtemp(path.join(os.tmpdir(), 'mach-mvp-'));
const keepOutput = Boolean(process.env.QA_OUTPUT);
const output = process.env.QA_OUTPUT || dir;
await mkdir(output, {recursive: true});

const python =
  process.env.QA_PYTHON ||
  path.join(root, process.platform === 'win32' ? 'backend/.venv/Scripts/python.exe' : 'backend/.venv/bin/python');

// Tạo 1 tệp PPTX 2 slide và 1 ảnh PNG hợp lệ cục bộ trong tempDir.
const fixtures = await (async () => {
  const pptxPath = path.join(dir, 'nguon.pptx');
  const pngPath = path.join(dir, 'scan.png');
  const genScript = `
import base64, sys, zipfile
from pathlib import Path
out_pptx, out_png = Path(sys.argv[1]), Path(sys.argv[2])
with zipfile.ZipFile(out_pptx, 'w') as zf:
    zf.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>')
    zf.writestr('ppt/slides/slide1.xml', '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Do thi hoa slide 1</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>')
    zf.writestr('ppt/slides/slide2.xml', '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Giao thông công cộng giúp giảm ùn tắc.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>')
out_png.write_bytes(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAE0lEQVR4nGP8z4APMOGVHbHSAwC0PgP5hY1SdgAAAABJRU5ErkJggg=='))
`;
  const res = spawnSync(python, ['-c', genScript, pptxPath, pngPath], {windowsHide: true});
  assert.equal(res.status, 0, res.stderr?.toString() || 'fixture creation failed');
  return {pptxPath, pngPath};
})();

const server = await startQaFixtureServer(dir, {mode: 'local'});
const {base, stop} = server;

const reports = [];
const errors = [];
let browser;
let page;

const stripBlockIds = (qs) => qs.map(({blockIds, ...rest}) => rest);

const qaCalls = async () => (await fetch(`${base}/__qa/calls`)).json();
const qaControl = async (payload) =>
  (
    await fetch(`${base}/__qa/control`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    })
  ).json();

const act = (a, scope = page) => scope.locator(`[data-action="${a}"]:visible`).first();
const close = () => act('close', page.locator('#dialog')).click();
const saved = async () => {
  await page.waitForTimeout(550);
  await page.waitForFunction(() => /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''));
};
const state = async () => {
  const s = (await (await page.request.get(`${base}/api/kv?key=state`)).json()).value;
  return {s, e: s.exams.find((x) => x.id === s.current)};
};
const log = (t) => {
  reports.push(t);
  console.log('PASS', t);
};

try {
  const {chromium} = dependency('playwright-core');
  browser = await chromium.launch({headless: true, executablePath: chromePath()});
  const context = await browser.newContext({viewport: {width: 1700, height: 1050}});
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${base}/?demo=toan#workspace`, {waitUntil: 'domcontentloaded'});
  await page.locator('.stem-editor').first().waitFor();
  await saved();
  if (!(await page.locator('aside.assistant.open').count())) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor();
  }
  const initial = (await state()).e;
  assert.equal(await page.locator('.stem-editor').count(), 5);
  assert.ok(await page.getByLabel('Phông chữ', {exact: true}).isVisible());
  if (keepOutput) await page.screenshot({path: path.join(output, '01-mvp-desktop.png')});
  log('Giao diện trang đề, toolbar, thước, mục lục và trợ lý chạy cùng dữ liệu');

  const first = page.locator('.question').first().locator('.stem-editor .tiptap');
  await first.click();
  await first.fill('Trên ℝ, tập nghiệm của phương trình x² = −9 là?');
  await saved();
  let e = (await state()).e;
  assert.ok(e.questions[0].check.evidence.includes('vô nghiệm'));
  assert.deepEqual(stripBlockIds(e.questions.slice(1)), stripBlockIds(initial.questions.slice(1)));
  await act('undo').click();
  await saved();
  assert.equal((await state()).e.questions[0].stem, initial.questions[0].stem);
  log('Sửa trực tiếp giữ câu khác; phép kiểm và hoàn tác theo phiên bản');

  await first.click();
  await first.press('ControlOrMeta+A');
  await page.locator('[data-command="bold"]:visible').first().click();
  await saved();
  e = (await state()).e;
  assert.ok(JSON.stringify(e.questions[0].richDoc || {}).includes('"bold"'));
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.stem-editor').first().waitFor();
  assert.ok(JSON.stringify((await state()).e.questions[0].richDoc || {}).includes('"bold"'));
  log('Định dạng đậm và nội dung có cấu trúc được lưu qua tải lại');

    await first.click();
    await first.press('End');
    await page.locator('[data-action="formula"]:visible').first().click();
    await page.waitForFunction(() => document.querySelector('.fp-tabs') && typeof document.querySelector('#visual-math-input')?.insert === 'function');
    await page.locator('#visual-math-input').evaluate((n, value) => {
      n.value = value;
      n.dispatchEvent(new Event('input', {bubbles: true}));
    }, '\\frac{x^2}{3}+\\sqrt{9}=4');
    await page.locator('[data-fp-display="inline"]').click();
    await page.locator('#composer-save').click();
    await page.locator('.composer-shell').waitFor({state: 'hidden'});
    await saved();
  assert.ok((await page.locator('.math-atom .katex').count()) > 0);
  assert.match((await state()).e.questions[0].stem, /\\frac\{x\^2\}\{3\}/);

  await page.locator('.menu-button[data-menu="insert"]').click();
  await page.locator('.document-menu [data-action="studio-table"]').click();
  await page.locator('[data-action="studio-table-size"][data-rows="3"][data-cols="2"]').click();
  await saved();
  assert.equal(await page.locator('.question').first().locator('.tiptap table tr').count(), 3);
  log('Chèn công thức hiển thị thật và bảng; lưu cùng câu');

  const exportAndConfirm = async (format) => {
    await page.locator(`#dialog [data-action="export-file"][data-format="${format}"][data-teacher="false"]`).click();
    const confirmOrLink = page.locator('.saved-export-link, #dialog [data-action="export-file"][data-confirmed="true"]').first();
    await confirmOrLink.waitFor({timeout: 45000});
    if (await page.locator('#dialog [data-action="export-file"][data-confirmed="true"]').count()) {
      await page.locator('#dialog [data-action="export-file"][data-confirmed="true"]').click();
      await page.locator('.saved-export-link').waitFor({timeout: 45000});
    }
  };
  await page.locator('.menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
  await exportAndConfirm('docx');
  let url = await page.locator('.saved-export-link').getAttribute('href');
  const word = await (await page.request.get(`${base}${url}`)).body();
  const zip = await dependency('jszip').loadAsync(word);
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('oMath'));
  assert.ok(!xml.includes('Đáp án lưu'));

  await act('export', page.locator('#dialog')).click();
  await exportAndConfirm('pdf');
  url = await page.locator('.saved-export-link').getAttribute('href');
  const pdf = await (await page.request.get(`${base}${url}`)).body();
  assert.ok(pdf.subarray(0, 5).toString().startsWith('%PDF'));
  const pdfPath = path.join(dir, 'hoc-sinh.pdf');
  await writeFile(pdfPath, pdf);
  await close();
  log('Xuất Word có công thức và PDF thật ngay qua UI');

  const openImportModal = async () => {
    await page.locator('.menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="import-doc"]').click();
    await page.locator('#mvp-file').waitFor();
  };

  await openImportModal();
  await page.locator('#mvp-file').setInputFiles(fixtures.pptxPath);
  await page.locator('#source-page').waitFor();
  await page.locator('#source-page').selectOption('2');
  await page.getByLabel('Nội dung nguồn trang 2', {exact: true}).waitFor();
  assert.ok((await page.getByLabel('Nội dung nguồn trang 2', {exact: true}).inputValue()).includes('Giao thông'));
  await close();
  log('Nhập PPTX, chọn đúng slide và xem văn bản thật');

  await openImportModal();
  await page.locator('#mvp-file').setInputFiles(pdfPath);
  await page.locator('#source-text-form').waitFor();
  assert.ok((await page.locator('#source-text-form textarea').inputValue()).toLowerCase().includes('phương trình'));
  await close();
  log('Nhập PDF có chữ, đọc theo trang và xem bản gốc');

  await openImportModal();
  await page.locator('#mvp-file').setInputFiles(fixtures.pngPath);
  await page.locator('#source-ocr-form').waitFor();
  await page.locator('#source-ocr-consent').check();
  await page.locator('#source-ocr-form button[type="submit"]').click();
  await page.locator('#source-text-form').waitFor();
  await page.waitForFunction(() => /2\s*\+\s*3/.test(document.querySelector('#source-text-form textarea')?.value || ''));
  assert.ok(/2\s*\+\s*3/.test(await page.locator('#source-text-form textarea').inputValue()));
  await act('parse-old', page.locator('#dialog')).click();
  await page.locator('[data-action="apply-old-questions"]').first().click();
  await saved();
  e = (await state()).e;
  assert.equal(e.questions.length, 6);
  assert.equal(e.questions[5].answerKnown, false);
  await close().catch(() => {});
  log('OCR qua consent chạy thật trên fixture, tách câu và không tự bịa đáp án');

  if (!(await page.locator('aside.assistant.open').count())) {
    await toggleWorkspaceAssistant(page);
    await page.locator('aside.assistant.open').waitFor();
  }
  await qaControl({aiEnabled: false});
  await page.locator('.sidebar [data-tab="outline"]').click();
  await page.locator('.side-content .outline-item[data-action="select"]').first().click();
  await page.locator('.menu-button[data-menu="tools"]').click();
  await page.locator('.document-menu [data-action="ai-check"]').click();
  await page.locator('#question-check-form').waitFor();
  await page.locator('#question-check-consent').check();
  await page.locator('#question-check-form button[type="submit"]').click();
  await page.locator('#dialog [data-check-error], #dialog [role="alert"]').filter({hasText: 'Chưa chọn mô hình AI'}).waitFor();
  await close().catch(() => {});
  await qaControl({aiEnabled: true});
  await page.locator('.menu-button[data-menu="tools"]').click();
  await page.locator('.document-menu [data-action="ai-check"]').click();
  await page.locator('#question-check-form').waitFor();
  await page.locator('#question-check-consent').check();
  await page.locator('#question-check-form button[type="submit"]').click();
  await page.locator('#dialog').getByText('Kết quả giải lại', {exact: false}).waitFor();
  await close();
  assert.ok((await qaCalls()).calls.some((c) => c.purpose === 'question_check'));
  log('Không có mô hình: báo lỗi đúng; khi bật kết nối giải lại độc lập thành công');

  await page.locator('.menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="library"]').click();
  await page.locator('.wb-library-card').first().waitFor();
  await page.locator('#dialog [data-action="new"]').click();
  await page.locator('#new-subject').fill('Toán');
  await page.locator('#new-grade').selectOption('10');
  await page.locator('#dialog [data-action="create-blank"]').click();
  await saved();
  // Đảm bảo đề mới luôn có 1 nguồn đọc được để sinh theo ma trận.
  await page.locator('.menu-button[data-menu="file"]').click();
  await page.locator('.document-menu [data-action="import-doc"]').click();
  await page.locator('#mvp-paste [name="name"]').fill('Tư liệu kiểm thử nguồn');
  await page.locator('#mvp-paste [name="text"]').fill('Phương trình bậc nhất một ẩn có dạng ax + b = 0 với a khác 0.');
  await page.locator('#mvp-paste button[type="submit"]').click();
  await close().catch(() => {});
  await act('assistant-sources').click();
  await page.locator('#assistant-source-form').waitFor();
  for (const cb of await page.locator('#assistant-source-form input[name=source]').all()) await cb.check();
  await page.locator('#assistant-source-form button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog').open);

  await page.locator('.menu-button[data-menu="view"]').click();
  await page.locator('.document-menu [data-action="matrix"]').click();
  const mRows = page.locator('#matrix-rows tr');
  for (let i = (await mRows.count()) - 1; i > 0; i--) await mRows.nth(i).locator('[data-action="matrix-remove"]').click();
  await mRows.first().locator('.topic').fill('Kiểm thử');
  await mRows.first().locator('[name="matrix-points"]').fill('');
  const mTargets = mRows.first().locator('[data-matrix-target]');
  await mTargets.nth(0).fill('1');
  await mTargets.nth(1).fill('0');
  await mTargets.nth(2).fill('0');
  await mTargets.nth(3).fill('0');
  await page.locator('#matrix-confirm').check();
  await page.locator('#matrix-form button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog').open);

  await act('local-matrix').click();
  await page.locator('#matrix-start').waitFor();
  await page.locator('#matrix-consent').check();
  await page.locator('#matrix-start').click();
  await page.locator('#matrix-confirm-save').waitFor({timeout: 30000});
  await page.locator('#matrix-confirm-save').click();
  await saved();
  e = (await state()).e;
  assert.ok(e.questions.some((q) => q.stem.includes('Câu sinh bởi dịch vụ giả lập') || q.stem.includes('x +')));
  log('Contract UI AI FastAPI: gắn nguồn, xác nhận ma trận, sinh đề và tự giải lại');

  await qaControl({reset: true});
  await page.locator('[data-ux-action="options"]').click();
  await page.locator('#ai-consent').check();
  await page.keyboard.press('Escape');
  await page.locator('.sidebar [data-tab="outline"]').click();
  await page.locator('.side-content .outline-item[data-action="select"]').first().click();
  await page.locator('#chat-input').fill('Viết lại câu đang chọn cho rõ hơn');
  await page.locator('#chat-form button[type="submit"]').click();
  await page.locator('.proposal-card').waitFor({timeout: 20000});
  await act('show-block-diff').click();
  await page.locator('#dialog [data-action="apply-block-patch"]').click();
  await saved();
  e = (await state()).e;
  assert.equal(e.questions[0].stem, 'Câu được sửa bởi dịch vụ giả lập kiểm thử?');
  const blindCalls = (await qaCalls()).calls.filter((c) => c.purpose === 'scoped_patch_blind');
  assert.ok(blindCalls.length >= 1);
  log('Contract UI sửa qua chat FastAPI: diff, cập nhật câu chọn và tách bộ giải mù');

  await page.setViewportSize({width: 390, height: 844});
  await page.waitForTimeout(150);
  if (!(await page.locator('aside.assistant').isVisible())) {
    await act('toggle-ai').click();
  }
  assert.ok(await page.locator('aside.assistant').isVisible());
  await page.locator('aside.assistant [data-action="toggle-ai"]').click();
  assert.ok(!(await page.locator('aside.assistant').isVisible()));
  await act('toggle-left').click();
  assert.ok(await page.locator('.sidebar').isVisible());
  await page.locator('.sidebar.open [data-action="collapse-outline"], .sidebar.open [data-action="toggle-left"]').first().click();
  assert.ok(!(await page.locator('.sidebar').isVisible()));
  log('Điện thoại: mở/đóng trợ lý và mục lục được');

  assert.deepEqual(errors, []);
  if (keepOutput) {
    await writeFile(
      path.join(output, 'browser-results.json'),
      JSON.stringify({passed: reports, errors, ai: 'Explicit FastAPI local fixture, not live model'}, null, 2),
    );
  }
} catch (error) {
  if (keepOutput) await page?.screenshot({path: path.join(output, 'browser-failure.png'), fullPage: true}).catch(() => {});
  console.error(error);
  console.error('PAGE ERRORS', errors);
  process.exitCode = 1;
} finally {
  await browser?.close();
  stop();
  if (!keepOutput) await rm(dir, {recursive: true, force: true}).catch(() => {});
}
