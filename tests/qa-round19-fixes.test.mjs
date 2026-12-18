import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {collectFindMatches} from '../assets/ui/studio.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeTinyWavBuffer() {
  const buf = Buffer.alloc(44 + 32, 0);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + 32, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(8000, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(32, 40);
  return buf;
}

test('Round 19 Unit: collectFindMatches tách snippet theo ranh giới khoảng trắng với dấu … khi pos > 20', () => {
  const exam = blank('Toán');
  exam.questions = [
    {
      id: 'q-find-1',
      type: 'mcq',
      stem: 'Câu dẫn có R19_OLD ngay từ đầu.',
      options: ['PA A', 'PA B', 'PA C', 'PA D'],
      answer: 0,
      answerKnown: true,
    },
    {
      id: 'q-find-2',
      type: 'essay',
      stem: 'Hoàn thành bảng dữ liệu sau đây trước khi tính: x | R19_OLD_CELL | 1 | 2 và trình bày đầy đủ các bước giải chi tiết ở bên dưới.',
      options: [],
    },
  ];

  const hits = collectFindMatches(exam, 'R19_OLD', true);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].snippet.startsWith('…'), false, 'Kết quả ở pos <= 20 không có tiền tố …');
  assert.equal(hits[1].snippet.startsWith('…'), true, 'Kết quả ở pos > 20 phải có tiền tố …');
  assert.equal(hits[1].snippet.endsWith('…'), true, 'Kết quả còn dài phía sau phải có hậu tố …');
  assert.match(hits[1].snippet, /^…[a-zA-ZÀ-ỹ0-9_|: ]+/, 'Không được cắt dở từ đầu đoạn trích');
  assert.doesNotMatch(hits[1].snippet, /^…c khi/, 'Phải căn về ranh giới khoảng trắng gần nhất, không cắt cụt "trước" thành "c"');
});

test('Round 19 Source: menu Chèn chứa insert-audio/exam-audio và #find-query gọn cho 390px', () => {
  const studioSrc = fs.readFileSync(path.join(ROOT, 'assets/ui/studio.js'), 'utf8');
  assert.match(studioSrc, /menuItem\('studio-media',\s*'Đa phương tiện'/);
  assert.match(studioSrc, /menuItem\('insert-audio',\s*'Gắn Audio nghe cho câu'\)/);
  assert.match(studioSrc, /menuItem\('exam-audio',\s*'Gắn Audio nghe cho đề'\)/);
  assert.match(studioSrc, /placeholder="Tìm chữ, bảng, công thức…"/);

  const layoutSrc = fs.readFileSync(path.join(ROOT, 'assets', 'layout.css'), 'utf8');
  assert.match(layoutSrc, /@media \(max-width: 760px\)[\s\S]*\.studio-find\s*\{[^}]*top:\s*8px;[^}]*padding:\s*10px;[^}]*\}/);
  assert.match(layoutSrc, /@media \(max-width: 760px\)[\s\S]*\.find-top,\s*\.find-replace-row\s*\{\s*gap:\s*4px;\s*\}/);
});

test('Round 19 Chrome + FastAPI: validation Audio không console.error, đóng modal đã saved, menu Chèn mở Audio & mobile Ctrl+H không cắt chữ', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r19-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Tiếng Anh');
    seedExam.id = 'exam-r19-1';
    seedExam.title = 'Đề kiểm thử Audio & Ctrl+H Vòng 19';
    seedExam.grade = '9';
    seedExam.minutes = 45;
    seedExam.questions = [
      {
        id: 'q-r19-1',
        v: 1,
        type: 'mcq',
        stem: 'Nghe đoạn hội thoại R19_OLD đầu câu.',
        options: ['A', 'B', 'C', 'D'],
        answer: 0,
        answerKnown: true,
        points: 2.5,
      },
      {
        id: 'q-r19-2',
        v: 1,
        type: 'essay',
        stem: 'Hoàn thành bảng thông tin dưới đây sau khi nghe kỹ: x | R19_OLD_CELL | 1 | 2 và đối chiếu đáp án chi tiết.',
        options: [],
        points: 7.5,
      },
    ];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: seedExam.id,
          exams: [seedExam],
          trash: [],
          prefs: [],
        },
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});

    // 1. Khi chưa chọn câu nào, mở menu Chèn thấy đủ insert-audio & exam-audio, bấm insert-audio mở modal không crash
    await page.locator('.menubar .menu-button[data-menu="insert"]').click();
    const insertMenuLoc = page.locator('.studio-insert-menu');
    await insertMenuLoc.waitFor({state: 'visible'});
    await insertMenuLoc.locator('[data-action="insert-audio"]').waitFor({state: 'visible'});
    await insertMenuLoc.locator('[data-action="exam-audio"]').waitFor({state: 'visible'});
    assert.equal(await insertMenuLoc.locator('[data-action="insert-audio"] [data-menu-icon="audio"]').count(), 1);
    assert.equal(await insertMenuLoc.locator('[data-action="exam-audio"] [data-menu-icon="audio"]').count(), 1);

    await insertMenuLoc.locator('[data-action="insert-audio"]').click();
    await page.locator('#audio-attach-form').waitFor({state: 'visible'});
    assert.equal(await page.locator('#audio-attach-form').getAttribute('data-scope'), 'question');

    // 2. Nạp file .mp3 giả -> báo lỗi rõ trên modal, nút Gửi mở lại và 0 console.error
    await page.locator('#audio-attach-form input[name="audioFile"]').setInputFiles({
      name: 'fake_audio.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('not-a-real-mp3-header-123456'),
    });
    await page.locator('#audio-attach-form button[type="submit"]').click();
    await page.locator('#dialog [data-dialog-feedback]').waitFor({state: 'visible', timeout: 3000});
    const badFeedback = (await page.locator('#dialog [data-dialog-feedback]').textContent()) || '';
    assert.match(badFeedback, /\.mp3\s*\/\s*\.wav/);
    assert.equal(await page.locator('#audio-attach-form button[type="submit"]').isDisabled(), false);
    assert.deepEqual(consoleErrors, [], 'Lỗi định dạng audio giả không được ghi console.error');

    // 3. Nạp file .wav thật -> ngay lúc đóng modal, data-save-state phải là saved (không kẹt saving)
    await page.locator('#audio-attach-form input[name="audioFile"]').setInputFiles({
      name: 'listening_part1.wav',
      mimeType: 'audio/wav',
      buffer: makeTinyWavBuffer(),
    });
    await page.locator('#audio-attach-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open, {timeout: 10000});

    const saveAfterClose = await page.evaluate(() => ({
      state: document.querySelector('header.top .saved')?.dataset.saveState || '',
      label: document.querySelector('header.top [data-save-status]')?.textContent || '',
    }));
    assert.equal(saveAfterClose.state, 'saved', `Ngay khi đóng modal phải đã saved, nhận: ${JSON.stringify(saveAfterClose)}`);

    // Tải lại xác nhận Audio lưu bền, không 409/mất dữ liệu
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('audio[data-audio-file-id]').first().waitFor({state: 'visible', timeout: 10000});

    // 4. Mobile 390x844 Ctrl+H: không tràn ngang, placeholder gọn và vừa khung #find-query
    await page.setViewportSize({width: 390, height: 844});
    await page.keyboard.press('Control+h');
    await page.locator('.studio-find').waitFor({state: 'visible'});
    await page.locator('#find-query').fill('R19_OLD');
    await page.locator('#find-results .find-hit').first().waitFor({state: 'visible'});

    const mobileAudit = await page.evaluate(() => {
      const input = document.getElementById('find-query');
      const cs = getComputedStyle(input);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const placeholderWidth = ctx.measureText(input.placeholder).width;
      const innerWidth = input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const snippets = [...document.querySelectorAll('#find-results .find-hit span')].map(el => el.textContent || '');
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        placeholder: input.placeholder,
        placeholderWidth,
        inputInnerWidth: innerWidth,
        snippets,
      };
    });

    assert.equal(mobileAudit.overflowX, false, `Mobile 390px không được tràn ngang: ${JSON.stringify(mobileAudit)}`);
    assert.equal(mobileAudit.placeholder, 'Tìm chữ, bảng, công thức…');
    assert.ok(
      mobileAudit.placeholderWidth <= mobileAudit.inputInnerWidth + 1,
      `Placeholder bị cắt trên 390px: text=${mobileAudit.placeholderWidth.toFixed(1)}px > input=${mobileAudit.inputInnerWidth.toFixed(1)}px`,
    );
    assert.equal(mobileAudit.snippets.length, 2);
    assert.equal(mobileAudit.snippets[1].startsWith('…'), true, `Snippet thứ 2 phải có …: ${JSON.stringify(mobileAudit.snippets)}`);

    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
