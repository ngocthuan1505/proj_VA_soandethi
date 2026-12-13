import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { chromium } from 'playwright-core';

import { check } from '../core.js';
import { generateShuffledVariants } from '../exam-shuffle.js';
import { choosePrintOptionColumns } from '../print-paper.js';
import {
  computeImageGeometry,
  documentPlain,
  normalizeImageCrop,
  normalizeImageRotate,
  renderRichDocument,
} from '../rich-document.js';
import { chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

function makeSolidPngBuffer(width, height, rgb = [15, 76, 129]) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = buf => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = rgb[0];
    row[2 + x * 3] = rgb[1];
    row[3 + x * 3] = rgb[2];
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SAMPLE_PNG_BUF = makeSolidPngBuffer(240, 120);
const TINY_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_PNG_BUF.toString('base64')}`;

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

  // Kiểm chứng toán học cắt (che hình) và xoay ảnh
  const normCrop = normalizeImageCrop({ cropTop: 50, cropBottom: 60, cropLeft: 70, cropRight: 30 });
  assert.ok(normCrop.cropTop + normCrop.cropBottom <= 85);
  assert.ok(normCrop.cropLeft + normCrop.cropRight <= 85);
  assert.equal(normalizeImageRotate(-90), 270);
  const geom = computeImageGeometry({ width: 300, natW: 240, natH: 120, rotate: 90 });
  assert.equal(geom.frameW, 300);
  assert.equal(geom.frameH, 150);
  assert.equal(geom.boxW, 150);
  assert.equal(geom.boxH, 300);
  const transformedHtml = renderRichDocument({
    type: 'doc',
    content: [
      {
        type: 'image',
        attrs: {
          id: 'img-xf',
          src: TINY_PNG_DATA_URL,
          alt: 'Hình đã cắt và xoay',
          width: 240,
          align: 'center',
          cropLeft: 20,
          cropRight: 10,
          cropTop: 10,
          cropBottom: 15,
          rotate: 90,
          natW: 240,
          natH: 120,
        },
      },
    ],
  });
  assert.match(transformedHtml, /rich-doc-stage/);
  assert.match(transformedHtml, /rich-doc-viewport is-cropped/);
  assert.match(transformedHtml, /transform:rotate\(90deg\)/);
});

test('E2E Browser: 8 hướng (4 góc thu phóng, 4 cạnh che hình), ăng-ten xoay kiểu Word, đồng bộ căn lề thanh công cụ & trộn đề', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-richimg-'));
  const imgPath = path.join(dataDir, 'sample-diagram.png');
  fs.writeFileSync(imgPath, SAMPLE_PNG_BUF);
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

    // Mở Đa phương tiện -> Hình ảnh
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

    // Ảnh nằm trực tiếp trong .stem-editor, tự được chọn với đủ 4 góc, 4 cạnh che hình và ăng-ten xoay kiểu Word
    const imgNode = page.locator('.question').first().locator('.stem-editor .rich-image-node').first();
    await imgNode.waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.question').first().locator('.question-assets figure').count(), 0);
    assert.equal(await imgNode.locator('.rich-image-corner').count(), 4);
    assert.equal(await imgNode.locator('.rich-image-crop-edge').count(), 4);
    assert.equal(await imgNode.locator('.rich-image-rotate-handle').count(), 1);

    // 1. ĐỒNG BỘ 2 CHIỀU với nút Căn trái / Giữa / Phải trên thanh công cụ chính (kể cả khi thu gọn Priority+)!
    await imgNode.locator('.rich-image-frame').click();
    const topLeft = page.locator('.editor-toolbar [data-action="align-left"]');
    const topCenter = page.locator('.editor-toolbar [data-action="align-center"]');
    const topRight = page.locator('.editor-toolbar [data-action="align-right"]');
    assert.equal(await topCenter.getAttribute('aria-pressed'), 'true', 'Ảnh mới căn giữa phải sáng nút Căn giữa trên thanh công cụ');

    const clickToolbarAlign = async (dir, label) => {
      const btn = page.locator(`.editor-toolbar [data-action="align-${dir}"]`);
      if (await btn.isVisible()) {
        await btn.click();
      } else {
        await page.locator('.editor-toolbar [data-priority-more="toolbar"]').click();
        await page.locator('.priority-more-popover .priority-more-item', { hasText: label }).first().click();
      }
    };

    await clickToolbarAlign('left', 'Căn trái');
    assert.equal(await imgNode.getAttribute('data-align'), 'left', 'Bấm Căn trái trên thanh công cụ phải căn trái hình đang chọn');
    assert.equal(await topLeft.getAttribute('aria-pressed'), 'true');
    assert.equal(await imgNode.locator('[data-ri-act="align"][data-val="left"]').getAttribute('aria-pressed'), 'true');

    await clickToolbarAlign('right', 'Căn phải');
    assert.equal(await imgNode.getAttribute('data-align'), 'right', 'Bấm Căn phải trên thanh công cụ phải căn phải hình đang chọn');
    assert.equal(await topRight.getAttribute('aria-pressed'), 'true');

    // Chiều ngược lại: bấm Trái trên thanh nổi của ảnh -> thanh công cụ chính phải đồng bộ ngay!
    await imgNode.locator('[data-ri-act="align"][data-val="left"]').click();
    assert.equal(await imgNode.getAttribute('data-align'), 'left');
    assert.equal(await topLeft.getAttribute('aria-pressed'), 'true');
    assert.equal(await topRight.getAttribute('aria-pressed'), 'false');

    // 2. KÉO 4 GÓC CHÉO (se) -> Thu nhỏ / phóng to tỷ lệ, KHÔNG che hình (crop giữ nguyên 0)!
    const frameBeforeScale = await imgNode.locator('.rich-image-frame').boundingBox();
    const seBox = await imgNode.locator('[data-ri-scale="se"]').boundingBox();
    assert.ok(frameBeforeScale && seBox);
    await page.mouse.move(seBox.x + seBox.width / 2, seBox.y + seBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(seBox.x + seBox.width / 2 + 80, seBox.y + seBox.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    const scaledWidth = Number(await imgNode.getAttribute('data-width'));
    assert.ok(scaledWidth > Math.round(frameBeforeScale.width) + 30, `Kéo góc chéo phải phóng to ảnh (${scaledWidth} vs ${frameBeforeScale.width})`);
    assert.equal(await imgNode.getAttribute('data-crop-right'), '0', 'Kéo góc chéo tuyệt đối không được che/cắt hình');
    assert.equal(await imgNode.getAttribute('data-crop-bottom'), '0');

    // 3. KÉO 4 CẠNH TRÙNG HƯỚNG (e và s) -> Điều khiển che/cắt hình!
    // Thanh định dạng có thể cao 2 hàng: cuộn tay nắm vào màn hình trước khi kéo.
    await imgNode.locator('[data-ri-crop="e"]').scrollIntoViewIfNeeded();
    const edgeEBox = await imgNode.locator('[data-ri-crop="e"]').boundingBox();
    assert.ok(edgeEBox);
    await page.mouse.move(edgeEBox.x + edgeEBox.width / 2, edgeEBox.y + edgeEBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(edgeEBox.x + edgeEBox.width / 2 - 60, edgeEBox.y + edgeEBox.height / 2, { steps: 6 });
    await page.mouse.up();
    const cropRight = Number(await imgNode.getAttribute('data-crop-right'));
    assert.ok(cropRight > 5, `Kéo cạnh phải vào trong phải che phần phải ảnh (cropRight=${cropRight})`);

    await imgNode.locator('[data-ri-crop="s"]').scrollIntoViewIfNeeded();
    const edgeSBox = await imgNode.locator('[data-ri-crop="s"]').boundingBox();
    assert.ok(edgeSBox);
    await page.mouse.move(edgeSBox.x + edgeSBox.width / 2, edgeSBox.y + edgeSBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(edgeSBox.x + edgeSBox.width / 2, edgeSBox.y + edgeSBox.height / 2 - 30, { steps: 6 });
    await page.mouse.up();
    const cropBottom = Number(await imgNode.getAttribute('data-crop-bottom'));
    assert.ok(cropBottom > 5, `Kéo cạnh dưới lên trên phải che phần dưới ảnh (cropBottom=${cropBottom})`);

    // 4. KÉO ĂNG-TEN XOAY KIỂU WORD trên đầu khung ảnh -> Xoay góc mượt!
    await imgNode.locator('.rich-image-frame').evaluate(el => el.scrollIntoView({block: 'center'}));
    const frameBox = await imgNode.locator('.rich-image-frame').boundingBox();
    const rotBox = await imgNode.locator('[data-ri-rotate="1"]').boundingBox();
    assert.ok(frameBox && rotBox);
    const cx = frameBox.x + frameBox.width / 2;
    const cy = frameBox.y + frameBox.height / 2;
    await page.mouse.move(rotBox.x + rotBox.width / 2, rotBox.y + rotBox.height / 2);
    await page.mouse.down();
    // Kéo sang phải 90 độ quanh tâm khung hình
    await page.mouse.move(cx + 120, cy, { steps: 8 });
    await page.mouse.up();
    const rotatedDeg = Number(await imgNode.getAttribute('data-rotate'));
    assert.ok(rotatedDeg >= 75 && rotatedDeg <= 105, `Kéo ăng-ten sang phải phải xoay ảnh gần 90° (got ${rotatedDeg}°)`);

    // 5. Di chuyển ảnh Lên trên đoạn văn bản bằng nút Lên
    const upBtn = imgNode.locator('[data-ri-act="move-up"]');
    assert.equal(await upBtn.isDisabled(), false);
    await upBtn.click();
    const firstChildTag = await page.locator('.question').first().locator('.stem-editor .ProseMirror').evaluate(el => {
      return el.children[1]?.getAttribute('data-rich-image') || el.children[0]?.getAttribute('data-rich-image') || '';
    });
    assert.equal(firstChildTag, 'true', 'Ảnh phải di chuyển được lên giữa các đoạn văn');

    // 6. Mở hộp thoại Sửa / Chuyển: đặt chú thích, góc xoay 90°, kích thước 240px, căn giữa và chuyển sang Câu 2 — Phương án A
    await imgNode.locator('[data-ri-act="edit"]').click();
    const modalForm = page.locator('#rich-image-form');
    await modalForm.waitFor({ timeout: 5000 });
    await modalForm.locator('input[name="alt"]').fill('Hình 1. Sơ đồ mẫu');
    await modalForm.locator('input[name="width"]').fill('240');
    await modalForm.locator('input[name="rotate"]').fill('90');
    await modalForm.locator('select[name="align"]').selectOption('center');

    const optTargetVal = await modalForm.locator('select[name="moveTarget"] option').evaluateAll(opts => {
      const found = opts.find(o => o.textContent.includes('Câu 2 — Phương án A'));
      return found ? found.value : '';
    });
    assert.ok(optTargetVal, 'Phải có lựa chọn chuyển hình sang Câu 2 — Phương án A');
    await modalForm.locator('select[name="moveTarget"]').selectOption(optTargetVal);
    await modalForm.locator('button[type="submit"]').click();
    await page.waitForTimeout(300);

    // Xác nhận ảnh đã rời khỏi Câu 1 và nằm gọn trong Phương án A của Câu 2 (giữ nguyên crop + rotate 90°!)
    assert.equal(await page.locator('.question').first().locator('.stem-editor .rich-image-node').count(), 0);
    const q2OptA = page.locator('.question').nth(1).locator('.option').first();
    const movedHtml = await q2OptA.innerHTML();
    assert.match(movedHtml, /Hình 1\. Sơ đồ mẫu/);
    assert.match(movedHtml, /rotate\(90deg\)/);

    // Mở Chia mã đề để xác nhận xem trước giữ góc xoay và xuất Word ZIP.
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="open-variant-studio"]').click();
    const studioDialog = page.locator('#variant-studio-dialog[open]');
    await studioDialog.waitFor({ timeout: 5000 });
    assert.ok((await studioDialog.locator('.vs-paper .rich-doc-figure img').count()) >= 1, 'Xem trước Chia mã đề phải hiển thị ảnh trong phương án');
    assert.match(await studioDialog.locator('.vs-paper').innerHTML(), /rotate\(90deg\)/);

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
