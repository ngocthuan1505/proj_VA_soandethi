import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {validateMatrixRows} from '../assets/ui/core.js';
import {
  GDPT_2018_PRESETS,
  buildExamMatrixFromPreset,
  buildTeachingMatrixModelFromPreset,
} from '../assets/ui/matrix-chat.js';
import {
  distribute,
  generationRows,
  matrixSummary,
  structureMatches,
} from '../assets/teaching-matrix.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Round 14 Unit: matrixSummary, structureMatches, generationRows, 4 mẫu GDPT 2018 & distribute bảo vệ Tin học 12 (Chung + A/B)', () => {
  assert.equal(GDPT_2018_PRESETS.length, 4);
  for (const preset of GDPT_2018_PRESETS) {
    const built = buildExamMatrixFromPreset(preset.id);
    assert.ok(built, `Phải dựng được preset ${preset.id}`);
    assert.doesNotThrow(() => validateMatrixRows(built.matrix), `validateMatrixRows lỗi ở ${preset.id}`);
    assert.equal(
      built.matrix.every((row) => !(row.points != null && row.pointsQ4 != null)),
      true,
      `Không được gắn đồng thời points và pointsQ4 ở ${preset.id}`,
    );
    const tmModel = buildTeachingMatrixModelFromPreset(preset.id);
    assert.doesNotThrow(() => validateMatrixRows(generationRows(tmModel)), `generationRows lỗi ở ${preset.id}`);
  }

  const m = buildTeachingMatrixModelFromPreset('thpt-2025-tin-hoc-chung-ab');
  const s = matrixSummary(m);
  assert.equal(s.hasBranches, true);
  assert.equal(s.total, 10);
  assert.equal(s.bankTotal, 12);
  assert.deepEqual(s.tracks, {A: 10, B: 10});
  assert.equal(s.trackMismatch, false);
  assert.equal(s.effectiveCount, 28);
  assert.equal(s.bankCount, 30);
  assert.equal(structureMatches(m), true);

  const genRows = generationRows(m);
  const aRow = genRows.find((r) => r.choiceGroup === 'A');
  assert.ok(aRow);
  assert.equal(aRow.scoringMode, 'cv7991_graduated');

  const snapshot = structuredClone(m.rows);
  assert.throws(() => distribute(m), /phân nhánh/i);
  assert.deepEqual(m.rows, snapshot);

  m.rows.find((r) => r.choiceGroup === 'B').targets = [0, 0, 0, 0];
  const mismatched = matrixSummary(m);
  assert.equal(mismatched.trackMismatch, true);
  assert.equal(structureMatches(m), false);
});

test('Round 14 Chrome + FastAPI: Tin học 12 hiện nút 2 hướng & 10/10đ, không lặp lỗi tải tệp, Nhắc lịch từ Trợ lý Chủ động quay lại danh sách', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-r14-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const page = await browser.newPage({viewport: {width: 1280, height: 800}});
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Mở Mở rộng -> Ma trận & đặc tả -> Tin học 12 (2 định hướng)
    await page.goto(`${base}/#teaching-tools`, {waitUntil: 'domcontentloaded'});
    const tinPresetBtn = page.locator('[data-action="gdpt-open-in-tools"][data-preset-id="thpt-2025-tin-hoc-chung-ab"]');
    await tinPresetBtn.waitFor({state: 'visible'});
    await tinPresetBtn.click();

    await page.locator('.tm-editor-page').waitFor({state: 'visible'});
    await page.locator('[data-action="gdpt-generate-active-multi"]').waitFor({state: 'visible'});

    const matrixAudit = await page.evaluate(() => {
      const statusText = document.querySelector('.tm-status')?.textContent || '';
      const badgeOk = document.querySelector('.tm-status [data-tm-structure-status]')?.classList.contains('tm-ok') || false;
      const tfootText = document.querySelector('.tm-allocation-table tfoot')?.textContent || '';
      const branchBadges = [...document.querySelectorAll('.tm-allocation-table .tm-branch-pill')].map((el) => el.textContent.trim());
      return {statusText, badgeOk, tfootText, branchBadges};
    });

    assert.match(matrixAudit.statusText, /Tổng\s+10\/10\s+điểm/);
    assert.match(matrixAudit.statusText, /kho\s+12đ\s+·\s+2\s+nhánh/i);
    assert.equal(matrixAudit.statusText.includes('12/10'), false);
    assert.equal(matrixAudit.statusText.includes('Cần chỉnh tổng điểm'), false);
    assert.equal(matrixAudit.badgeOk, true);
    assert.ok(matrixAudit.branchBadges.includes('Nhánh A') && matrixAudit.branchBadges.includes('Nhánh B'));
    assert.match(matrixAudit.tfootText, /28\s+câu\s+·\s+10\s+điểm\/hướng\s+·\s+lưu\s+kho\s+30\s+câu\s+·\s+12\s+điểm/);

    // Bấm Phân bổ lại bảo vệ cấu trúc phân nhánh thay vì báo lỗi 0,05
    await page.locator('[data-action="tm-distribute"]').click();
    await page.locator('#toast.show').waitFor({state: 'visible'});
    assert.match(await page.locator('#toast').textContent(), /phân nhánh/i);

    // 1b. Bấm TRỰC TIẾP Soạn đề 2 hướng (gdpt-generate-active-multi) ngay từ Tin học 12 -> POST /matrix/approve phải HTTP 200 (không 409)
    const [approveMultiRes] = await Promise.all([
      page.waitForResponse((res) => /\/api\/exams\/[^/]+\/matrix\/approve$/.test(res.url()) && res.request().method() === 'POST'),
      page.locator('[data-action="gdpt-generate-active-multi"]').click(),
    ]);
    assert.equal(approveMultiRes.status(), 200, `gdpt-generate-active-multi /matrix/approve trả ${approveMultiRes.status()}`);
    await page.locator('#workbench-alignment-panel .alignment-table tbody tr').first().waitFor({state: 'visible'});
    assert.equal(await page.locator('#workbench-alignment-panel .alignment-table tbody tr').count(), 10);
    const multiStatusText = (await page.locator('#matrix-status').textContent().catch(() => '')) || '';
    assert.equal(/Chỉ chọn một cách ghi điểm/i.test(multiStatusText), false, `Không được báo lỗi điểm kép: ${multiStatusText}`);

    // Quay lại Ma trận & đặc tả -> mở lại ma trận Tin học 12 -> bấm Soạn đề theo ma trận (tm-generate) -> POST /matrix/approve HTTP 200
    await page.locator('header.top .teaching-nav summary').click();
    await page.locator('header.top [data-action="design-teaching-tools"]').click();
    if (await page.locator('.tm-library .tm-card').count()) {
      await page.locator('.tm-library .tm-card').first().click();
    }
    await page.locator('[data-action="tm-generate"]').waitFor({state: 'visible'});
    const [approveTmRes] = await Promise.all([
      page.waitForResponse((res) => /\/api\/exams\/[^/]+\/matrix\/approve$/.test(res.url()) && res.request().method() === 'POST'),
      page.locator('[data-action="tm-generate"]').click(),
    ]);
    assert.equal(approveTmRes.status(), 200, `tm-generate /matrix/approve trả ${approveTmRes.status()}`);
    await page.locator('#workbench-alignment-panel .alignment-table tbody tr').first().waitFor({state: 'visible'});
    assert.equal(await page.locator('#workbench-alignment-panel .alignment-table tbody tr').count(), 10);

    // Kiểm tra nút Mở trên Bàn soạn (gdpt-apply-workspace) từ danh sách Ma trận & đặc tả chạy sạch không lỗi
    await page.locator('.design-rail [data-action="design-teaching-tools"]').click();
    await page.locator('#gdpt-2018-presets [data-action="gdpt-apply-workspace"][data-preset-id="thpt-2025-tin-hoc-chung-ab"]').click();
    await page.waitForFunction(() => /Đã mở mẫu/i.test(document.getElementById('toast')?.textContent || ''));
    await page.locator('#workbench-alignment-panel .alignment-table tbody tr').first().waitFor({state: 'visible'});
    assert.equal(await page.locator('#workbench-alignment-panel .alignment-table tbody tr').count(), 10);

    // 2. Thêm tài liệu vào đề: lỗi 0 byte và .zip chỉ hiện 1 hộp .alert trên màn hình, giữ ARIA text trong [data-dialog-feedback]
    await page.locator('.menubar .menu-button[data-menu="file"]').click();
    await page.locator('.document-menu [data-action="import-doc"]').click();
    await page.locator('#dialog[open] .upload-zone #mvp-file').waitFor({state: 'visible'});

    for (const badFile of [
      {name: 'empty-r14.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.alloc(0), expectRe: /0 byte/i},
      {name: 'archive-r14.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'binary'), expectRe: /hỗ trợ/i},
    ]) {
      await page.locator('#mvp-file').setInputFiles(badFile);
      await page.locator('#dialog .upload-zone > .alert[role="alert"]').waitFor({state: 'visible'});
      const errAudit = await page.evaluate(() => {
        const alertEl = document.querySelector('#dialog .upload-zone > .alert[role="alert"]');
        const fbEl = document.querySelector('#dialog [data-dialog-feedback]');
        const fbRect = fbEl?.getBoundingClientRect();
        return {
          alertText: alertEl?.textContent || '',
          fbText: fbEl?.textContent || '',
          fbPosition: fbEl ? getComputedStyle(fbEl).position : '',
          fbWidth: fbRect?.width ?? 0,
          fbHeight: fbRect?.height ?? 0,
        };
      });
      assert.match(errAudit.alertText, badFile.expectRe);
      assert.match(errAudit.fbText, badFile.expectRe);
      assert.equal(errAudit.fbPosition, 'absolute');
      assert.ok(errAudit.fbWidth <= 1 && errAudit.fbHeight <= 1, `Trùng lặp hiển thị [data-dialog-feedback]: ${JSON.stringify(errAudit)}`);
    }

    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // 3. Từ Trợ lý Chủ động mở + Nhắc lịch và lưu -> quay lại danh sách Trợ lý Chủ động ngay trong modal
    await page.goto(`${base}/#home`, {waitUntil: 'domcontentloaded'});
    await page.locator('[data-action="open-proactive-center"]').first().waitFor({state: 'visible'});
    await page.locator('[data-action="open-proactive-center"]').first().click();
    await page.locator('#dialog[open] .proactive-center-head [data-action="open-new-reminder"]').click();
    await page.locator('#new-reminder-form').waitFor({state: 'visible'});
    await page.locator('#new-reminder-form input[name="title"]').fill('Rà đề Tin học 12 R14');
    await page.locator('#new-reminder-form button[type="submit"]').click();
    await page.locator('#dialog[open] .proactive-center-head').waitFor({state: 'visible'});
    // Tiêu đề hiện từ bộ nhớ đệm trước khi danh sách mới tải xong.
    await page.locator('#dialog[open] .proactive-card').filter({hasText:'Rà đề Tin học 12 R14'}).first().waitFor({state:'visible'});
    assert.match(await page.locator('#dialog .modal-body').textContent(), /Rà đề Tin học 12 R14/);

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
