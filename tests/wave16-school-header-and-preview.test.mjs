import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromePath, dependency} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {
  EXAM_PAPER_PRESETS_UI,
  applyExamPresetDefaults,
  extractSchoolProfilePatch,
  normalizeExamPresetKey,
} from '../assets/ui/exam-paper-preset.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Wave 16 unit: exam-paper-preset.js và blank() kế thừa hồ sơ trường & tổ chuyên môn', () => {
  assert.equal(normalizeExamPresetKey('BGD_THPT_2025'), 'bgd_thpt_2025');
  assert.equal(normalizeExamPresetKey('unknown'), 'classic');
  assert.equal(EXAM_PAPER_PRESETS_UI.length, 4);

  const bgdLayout = applyExamPresetDefaults({}, 'bgd_thpt_2025');
  assert.equal(bgdLayout.fontSize, 12);
  assert.equal(bgdLayout.partGrouping, 'auto');
  assert.equal(bgdLayout.showAdminHeaderOnWeb, true);
  assert.equal(bgdLayout.showSignatureBlock, true);

  const profile = extractSchoolProfilePatch({
    department: 'SỞ GD&ĐT HÀ NỘI',
    school: 'TRƯỜNG THPT CHU VĂN AN',
    teacherTeam: 'TỔ VẬT LÍ',
    examPeriod: 'KIỂM TRA GIỮA HỌC KỲ I',
    academicYear: '2025 - 2026',
    layout: applyExamPresetDefaults({}, 'school_periodic'),
  });
  const created = blank('Vật lí', [], profile, '11');
  assert.equal(created.department, 'SỞ GD&ĐT HÀ NỘI');
  assert.equal(created.school, 'TRƯỜNG THPT CHU VĂN AN');
  assert.equal(created.teacherTeam, 'TỔ VẬT LÍ');
  assert.equal(created.examPeriod, 'KIỂM TRA GIỮA HỌC KỲ I');
  assert.equal(created.academicYear, '2025 - 2026');
  assert.equal(created.layout.examPreset, 'school_periodic');
  assert.equal(created.layout.showScoreBox, true);
});

test('Wave 16 Chrome E2E: đầu đề 2 cột WYSIWYG, hồ sơ trường mặc định & xem trước A4 trong hộp thoại xuất', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-w16-'));
  const captureDir = process.env.WAVE16_CAPTURE_DIR || '';
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-w16-1';
    seedExam.title = 'Kiểm tra giữa học kỳ I';
    seedExam.grade = '12';
    seedExam.layout = applyExamPresetDefaults(seedExam.layout, 'classic');
    seedExam.minutes = 45;
    seedExam.department = 'SỞ GD&ĐT TP. HỒ CHÍ MINH';
    seedExam.school = 'TRƯỜNG THPT NGUYỄN THƯỢNG HIỀN';
    seedExam.questions = [
      {
        id: 'w16-q1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 0.25,
        stem: 'Hàm số $y = x^3 - 3x$ đồng biến trên khoảng nào?',
        options: ['$(-1; 1)$', '$(1; +\\infty)$', '$(-\\infty; 1)$', '$(0; 2)$'],
        answer: 1,
        answerKnown: true,
        explanation: 'BI_MAT_LOI_GIAI_W16: $y\' = 3x^2 - 3 > 0 \\Leftrightarrow |x| > 1$.',
        approval: {version: 1, status: 'approved', at: Date.now()},
      },
      {
        id: 'w16-q2',
        v: 1,
        type: 'essay',
        topic: 'Ứng dụng đạo hàm',
        level: 2,
        points: 1.5,
        stem: 'Tìm giá trị lớn nhất của $f(x) = -x^2 + 4x$ trên $[0; 3]$.',
        explanation: 'BI_MAT_LOI_GIAI_TU_LUAN_W16',
        rubric: [{text: 'Tìm đúng đỉnh $x=2$', points: 1.5}],
        approval: {version: 1, status: 'approved', at: Date.now()},
      },
    ];
    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: seedExam.id, exams: [seedExam], prefs: []}}),
    });
    assert.equal(kvRes.status, 200);

    const {chromium} = dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1366, height: 768}});
    const page = await context.newPage();

    await page.goto(`${base}/#workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .title-input').waitFor({state: 'visible'});

    // 1. Fixture classic: giữ 0 .school-column trên tờ đề trước khi đổi preset
    assert.equal(await page.locator('.paper .school-column').count(), 0);

    // 2. Chọn preset Chuẩn THPT 2025 ngay trên thanh tờ đề -> hiện 2 cột hành chính + Mã đề + 12pt
    await page.locator('.paper-preset-chip[data-preset="bgd_thpt_2025"]').click();
    await page.locator('.paper .school-column').waitFor({state: 'visible'});
    assert.equal(await page.locator('.paper .school-column').count(), 1);

    // Ẩn tiêu đề phải về Mặc định, giữ nguyên các panel ngoài tờ giấy.
    await page.evaluate(() => {
      window.__presetPanels = [document.querySelector('header.top'), document.querySelector('.sidebar'), document.querySelector('aside.assistant'), document.querySelector('.editor-toolbar')];
    });
    await page.locator('.paper [data-action="toggle-web-admin-header"]').click();
    assert.equal(await page.locator('.paper .school-column').count(), 0);
    assert.equal(await page.locator('.paper-preset-chip.is-active').getAttribute('data-preset'), 'classic');
    assert.ok(await page.evaluate(() => window.__presetPanels.every(node => node?.isConnected)));
    await page.locator('.paper-preset-chip[data-preset="bgd_thpt_2025"]').click();
    assert.ok(await page.evaluate(() => window.__presetPanels.every(node => node?.isConnected)));

    // Nhập trực tiếp Tổ chuyên môn, Kỳ thi, Năm học, Mã đề trên tờ đề
    await page.locator('.paper [data-exam-field="teacherTeam"]').fill('TỔ TOÁN - TIN');
    await page.locator('.paper [data-exam-field="teacherTeam"]').dispatchEvent('change');
    await page.locator('.paper [data-exam-field="examPeriod"]').fill('KỲ THI THỬ TỐT NGHIỆP THPT');
    await page.locator('.paper [data-exam-field="examPeriod"]').dispatchEvent('change');
    await page.locator('.paper [data-exam-field="academicYear"]').fill('2025 - 2026');
    await page.locator('.paper [data-exam-field="academicYear"]').dispatchEvent('change');
    await page.locator('.paper [data-exam-field="variantCode"]').fill('102');
    await page.locator('.paper [data-exam-field="variantCode"]').dispatchEvent('change');

    // Chuyển sang Định kỳ THCS/THPT để xem trước Khung Điểm & Lời phê trên giấy
    await page.locator('.paper-preset-chip[data-preset="school_periodic"]').click();
    await page.locator('.paper .paper-score-box-preview').waitFor({state: 'visible'});
    assert.match(await page.locator('.paper .paper-score-box-preview').innerText(), /LỜI PHÊ CỦA THẦY, CÔ GIÁO/);

    // Lưu mặc định trường cho đề mới & kiểm tra giữ nguyên sau reload
    await page.locator('.paper [data-action="save-school-profile"]').click();
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    if (captureDir) {
      fs.mkdirSync(captureDir, {recursive: true});
      await page.screenshot({path: path.join(captureDir, 'w16-paper-light.png')});
    }

    await page.reload({waitUntil: 'networkidle'});
    await page.locator('.paper .school-column').waitFor({state: 'visible'});
    assert.equal(await page.locator('.paper [data-exam-field="teacherTeam"]').inputValue(), 'TỔ TOÁN - TIN');
    assert.equal(await page.locator('.paper [data-exam-field="variantCode"]').inputValue(), '102');

    // 3. Mở modal Xuất đề: các ô Preset + Sở/Phòng + Trường + Tổ + Năm học hiển thị ngay không cần mở details
    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await page.locator('#export-school-preset-panel').waitFor({state: 'visible'});
    assert.equal(await page.locator('#export-preflight-panel').isVisible(), false);
    assert.equal(await page.locator('#export-header-disclosure').getAttribute('open'), null);
    assert.equal(await page.locator('#export-header-team').isVisible(), false);
    assert.equal(await page.locator('.export-choice-card > .export-formats [data-action="export-file"]:visible').count(), 4);
    assert.equal(await page.locator('.export-choice-card > .export-formats [data-action="preview-export-a4"]:visible').count(), 2);
    assert.equal(await page.locator('.export-choice-card .export-extra-formats [data-action="export-latex"]:visible').count(), 0);
    const exportDesktopViewport = page.viewportSize();
    assert.ok(await page.locator('#dialog').evaluate(n => !getComputedStyle(n).backgroundColor.includes('rgba')));
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.locator('#dialog .modal-body').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    if (captureDir) await page.screenshot({path:path.join(captureDir,'export-compact-mobile.png')});
    await page.setViewportSize(exportDesktopViewport);
    if (captureDir) {
      await page.screenshot({path:path.join(captureDir,'export-compact-initial.png')});
      await page.evaluate(()=>document.documentElement.dataset.theme='dark');
      await page.waitForTimeout(200);
      await page.screenshot({path:path.join(captureDir,'export-compact-dark.png')});
      await page.evaluate(()=>document.documentElement.dataset.theme='light');
    }

    assert.equal(await page.locator('#export-exam-preset').inputValue(), 'school_periodic');
    assert.equal(await page.locator('#export-header-department').inputValue(), 'SỞ GD&ĐT TP. HỒ CHÍ MINH');
    assert.equal(await page.locator('#export-header-team').inputValue(), 'TỔ TOÁN - TIN');
    assert.equal(await page.locator('#export-exam-code').inputValue(), '102');

    // Bấm Xem trước A4 Học sinh trong hộp thoại -> dựng iframe A4 và 0% rò đáp án
    await page.locator('#dialog [data-action="preview-export-a4"][data-teacher="false"]').click();
    await page.waitForFunction(()=>document.querySelector('#export-a4-preview-box iframe')||document.querySelector('#export-a4-preview-box [role="alert"]'));
    assert.equal(await page.locator('#export-a4-preview-box [role="alert"]').count(),0, 'Xem trước A4: '+await page.locator('#export-a4-preview-box').textContent());
    await page.locator('#export-a4-preview-box iframe.export-a4-preview-frame').waitFor({state: 'visible'});
    const studentPreviewSrc = await page.locator('#export-a4-preview-box iframe.export-a4-preview-frame').getAttribute('srcdoc');
    assert.ok(studentPreviewSrc && studentPreviewSrc.includes('TRƯỜNG THPT NGUYỄN THƯỢNG HIỀN'));
    assert.ok(studentPreviewSrc.includes('TỔ TOÁN - TIN'));
    assert.ok(studentPreviewSrc.includes('PHẦN I.'));
    assert.ok(!studentPreviewSrc.includes('BI_MAT_LOI_GIAI_W16'));

    if (captureDir) {
      await page.screenshot({path: path.join(captureDir, 'w16-export-preview-light.png')});
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
      });
      await page.waitForTimeout(120);
      await page.screenshot({path: path.join(captureDir, 'w16-export-preview-dark.png')});
      await page.locator('#dialog [data-action="close"]').click();
      await page.waitForFunction(() => !document.getElementById('dialog')?.open);
      await page.screenshot({path: path.join(captureDir, 'w16-paper-dark.png')});
    }
  } finally {
    await browser?.close();
    await stop();
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
});
