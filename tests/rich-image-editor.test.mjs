import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';

import { check } from '../core.js';
import { generateShuffledVariants } from '../exam-shuffle.js';
import { choosePrintOptionColumns } from '../print-paper.js';
import { documentPlain, renderRichDocument } from '../rich-document.js';
import { chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

test('rich-document & core: render ảnh kèm căn lề/kích thước/chú thích và bảo toàn kiểm tra câu hỏi', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Quan sát sơ đồ sau:' }] },
      {
        type: 'image',
        attrs: { id: 'img-1', src: TINY_PNG_DATA_URL, alt: 'Hình 1. Sơ đồ', width: 320, align: 'right' },
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Chọn nhận xét đúng.' }] },
    ],
  };

  assert.equal(documentPlain(doc), 'Quan sát sơ đồ sau:\n\nChọn nhận xét đúng.');
  const html = renderRichDocument(doc);
  assert.match(html, /class="rich-doc-figure is-align-right"/);
  assert.match(html, /width:320px/);
  assert.match(html, /<figcaption>Hình 1\. Sơ đồ<\/figcaption>/);

  // Câu hỏi có phương án chỉ chứa ảnh (không chữ) vẫn hợp lệ và tự hạ về 1 cột in
  const imgOptDocA = {
    type: 'doc',
    content: [{ type: 'image', attrs: { id: 'opt-a', src: TINY_PNG_DATA_URL, alt: 'Đồ thị A', width: 200, align: 'left' } }],
  };
  const imgOptDocB = {
    type: 'doc',
    content: [{ type: 'image', attrs: { id: 'opt-b', src: TINY_PNG_DATA_URL, alt: 'Đồ thị B', width: 200, align: 'left' } }],
  };
  const exam = {
    docs: [{ id: 'd1', name: 'SGK' }],
    data: [],
    appliedPrefs: [],
    questions: [
      {
        id: 'q-img-opt',
        v: 1,
        type: 'mcq',
        stem: 'Đồ thị nào đúng?',
        richDoc: doc,
        options: ['', '', 'Phương án C', 'Phương án D'],
        optionDocs: [imgOptDocA, imgOptDocB, null, null],
        answer: 0,
        answerKnown: true,
        source: { docId: 'd1' },
      },
    ],
  };
  const checked = check(exam, exam.questions[0]);
  assert.equal(checked.problems.length, 0, `Không được báo lỗi oan với phương án chứa ảnh: ${checked.problems.join('; ')}`);
  assert.equal(choosePrintOptionColumns(exam.questions[0]), 1);

  // Chia mã đề phải giữ ảnh trong optionDocs đi đúng theo phương án khi đảo A-D
  const shuffled = generateShuffledVariants(exam, {
    codes: ['101', '102', '103', '104'],
    shuffleQuestions: false,
    shuffleOptions: true,
    seed: 'rich-img-opt-seed',
  });
  for (const v of shuffled.variants) {
    const q = v.exam.questions[0];
    assert.equal(q.optionDocs[q.answer]?.content?.[0]?.attrs?.id, 'opt-a');
  }
});

test('E2E Browser: tải ảnh từ Đa phương tiện, di chuyển, chỉnh cỡ, căn lề, chuyển sang phương án & trộn đề + xuất file', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-richimg-'));
  const imgPath = path.join(dataDir, 'sample-diagram.png');
  fs.writeFileSync(imgPath, Buffer.from(TINY_PNG_BASE64, 'base64'));
  const { base, stop } = await startWorkspaceServer(dataDir);
  let browser;
  const pageErrors = [];
  try {
    browser = await chromium.launch({ headless: true, executablePath: chromePath() });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`);
    await page.locator('.paper').waitFor({ timeout: 10000 });

    // Chọn Câu 1 và gõ thêm đoạn 2 để thử di chuyển ảnh Lên/Xuống giữa các đoạn
    const firstStem = page.locator('.question').first().locator('.stem-editor .ProseMirror');
    await firstStem.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Đoạn hướng dẫn bên dưới hình.');

    // Mở Đa phương tiện -> Hình ảnh (trực tiếp trên thanh công cụ hoặc qua trình đơn Chèn)
    const toolbarMediaBtn = page.locator('.editor-toolbar [data-action="studio-media"]');
    if (await toolbarMediaBtn.isVisible()) {
      await toolbarMediaBtn.click();
    } else {
      await page.locator('[data-action="menu"][data-menu="insert"]:visible').first().click();
      await page.locator('.floating-panel [data-action="studio-media"]').first().click();
    }
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.media-menu [data-action="insert-image"]').click(),
    ]);
    await fileChooser.setFiles(imgPath);

    // Ảnh phải nằm trực tiếp TRONG trình soạn thảo (.stem-editor .rich-image-node), KHÔNG bị nhốt cố định trong .question-assets
    const imgNode = page.locator('.question').first().locator('.stem-editor .rich-image-node').first();
    await imgNode.waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.question').first().locator('.question-assets figure').count(), 0);

    // Thử căn lề Trái trực tiếp trên thanh công cụ nổi của ảnh
    await imgNode.hover();
    await imgNode.locator('[data-ri-act="align"][data-val="left"]').click();
    assert.equal(await imgNode.getAttribute('data-align'), 'left');

    // Thử di chuyển ảnh Lên trên đoạn văn bản bằng nút Lên
    await imgNode.hover();
    const upBtn = imgNode.locator('[data-ri-act="move-up"]');
    assert.equal(await upBtn.isDisabled(), false);
    await upBtn.click();
    const firstChildTag = await page.locator('.question').first().locator('.stem-editor .ProseMirror').evaluate(el => {
      return el.children[1]?.getAttribute('data-rich-image') || el.children[0]?.getAttribute('data-rich-image') || '';
    });
    assert.equal(firstChildTag, 'true', 'Ảnh phải di chuyển được lên giữa các đoạn văn');

    // Mở hộp thoại Sửa / Chuyển: đặt chú thích, kích thước 280px, căn phải và chuyển sang Câu 2 — Phương án A
    await imgNode.hover();
    await imgNode.locator('[data-ri-act="edit"]').click();
    const modalForm = page.locator('#rich-image-form');
    await modalForm.waitFor({ timeout: 5000 });
    await modalForm.locator('input[name="alt"]').fill('Hình 1. Sơ đồ mẫu');
    await modalForm.locator('input[name="width"]').fill('280');
    await modalForm.locator('select[name="align"]').selectOption('right');

    const optTargetVal = await modalForm.locator('select[name="moveTarget"] option').evaluateAll(opts => {
      const found = opts.find(o => o.textContent.includes('Câu 2 — Phương án A'));
      return found ? found.value : '';
    });
    assert.ok(optTargetVal, 'Phải có lựa chọn chuyển hình sang Câu 2 — Phương án A');
    await modalForm.locator('select[name="moveTarget"]').selectOption(optTargetVal);
    await modalForm.locator('button[type="submit"]').click();
    await page.waitForTimeout(300);

    // Xác nhận ảnh đã rời khỏi Câu 1 và nằm gọn trong Phương án A của Câu 2 (kèm chú thích & width 280px)
    assert.equal(await page.locator('.question').first().locator('.stem-editor .rich-image-node').count(), 0);
    const q2OptA = page.locator('.question').nth(1).locator('.option').first();
    const movedHtml = await q2OptA.innerHTML();
    assert.match(movedHtml, /Hình 1\. Sơ đồ mẫu/);
    assert.match(movedHtml, /280/);

    // Mở Chia mã đề để xác nhận câu hỏi vẫn giữ đủ 100% tính năng trộn đề & xem trước kèm ảnh!
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="open-variant-studio"]').click();
    const studioDialog = page.locator('#variant-studio-dialog[open]');
    await studioDialog.waitFor({ timeout: 5000 });
    assert.ok((await studioDialog.locator('.vs-paper .rich-doc-figure img').count()) >= 1, 'Xem trước Chia mã đề phải hiển thị ảnh trong phương án');
    assert.match(await studioDialog.locator('.vs-paper').innerText(), /Hình 1\. Sơ đồ mẫu/);

    // Xuất gói Word (.zip) từ Chia mã đề phải trả 200 OK không lỗi stale_document hay invalid_image!
    const [packRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/variants/export-pack') && r.request().method() === 'POST'),
      studioDialog.locator('[data-vs-action="export-zip"]').click(),
    ]);
    assert.equal(packRes.status(), 200);
    await studioDialog.locator('[data-vs-action="close"]').click();

    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
  }
});
