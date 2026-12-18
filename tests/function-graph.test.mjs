import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { dependency, chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';
import {
  compileMathExpr,
  detectGraphSuggestionsFromText,
  buildGraph2DSpec,
  buildGraph3DSpec,
  buildChartSpec,
  getSubjectQuickTemplates,
} from '../assets/ui/function-graph.js';
import { renderFigure, solveFigure, verifyGeometryStatement } from '../assets/ui/geometry.js';

const { chromium } = dependency('playwright-core');

test('function-graph: bộ tính toán học an toàn hỗ trợ 1 biến, 2 biến, biến t/V, LaTeX & chặn ký tự lạ', () => {
  const f3d = compileMathExpr('x^3 + y^3 - 3xy', ['x', 'y']);
  assert.equal(f3d({ x: 0, y: 0 }), 0);
  assert.equal(f3d({ x: 1, y: 1 }), -1);
  assert.equal(f3d({ x: 2, y: -1 }), 13);

  const frac = compileMathExpr('\\frac{2x - 1}{x + 3}', ['x']);
  assert.ok(Math.abs(frac({ x: 1 }) - 0.25) < 1e-9);

  const trig = compileMathExpr('\\sin^2(x) + \\cos^2(x)', ['x']);
  assert.ok(Math.abs(trig({ x: 1.23 }) - 1) < 1e-9);

  const phys = compileMathExpr('4\\cos(2\\pi t + \\frac{\\pi}{3})', ['t']);
  assert.ok(Math.abs(phys({ t: 0 }) - 2) < 1e-9);

  assert.throws(() => compileMathExpr('alert(1)', ['x']), /chưa hỗ trợ/i);
  assert.throws(() => compileMathExpr('window.location', ['x']), /chưa hỗ trợ/i);
});

test('function-graph: vá toàn bộ 5 ca biên Toán (PT vi phân không bắt nhầm, chấm phẩy f(x;y), đường hằng y=4, miền ln(x))', () => {
  // 1. PT vi phân y' + (2/x)y = x^2 và PT ẩn x + y = 2x + 1, 2y = x^2 KHÔNG được bắt nhầm y = x^2!
  const ode = "Giải phương trình vi phân tuyến tính cấp 1: $y' + \\frac{2}{x}y = x^2$ với điều kiện đầu $y(1) = 1 (x > 0)$.";
  assert.equal(detectGraphSuggestionsFromText(ode, { subject: 'Toán' }).length, 0);
  assert.equal(detectGraphSuggestionsFromText('Giải hệ $x + y = 2x + 1$ và $2y = x^2$.', { subject: 'Toán' }).length, 0);

  // 2. Ký hiệu chấm phẩy kiểu SGK VN: f(x; y)
  const semiStem = 'Tìm cực trị hàm số $f(x; y) = x^3 + y^3 - 3xy$.';
  const semiSugs = detectGraphSuggestionsFromText(semiStem, { subject: 'Toán' });
  assert.equal(semiSugs.length, 2);
  assert.equal(semiSugs[0].kind, 'graph3d');
  const svg3d = renderFigure(semiSugs[0].spec);
  assert.match(svg3d, /\(1; 1; -1\) cực tiểu/);
  assert.match(svg3d, /\(0; 0; 0\) yên ngựa/);
  assert.equal(verifyGeometryStatement(semiSugs[0].spec, semiStem).checked, true);

  // 3. Đường hằng y = 4 đi kèm y = x^2 để tô miền phẳng
  const capStem = 'Tính diện tích miền phẳng giới hạn bởi $y = x^2$ và $y = 4$.';
  const capSugs = detectGraphSuggestionsFromText(capStem, { subject: 'Toán' });
  assert.ok(capSugs.length >= 1);
  assert.deepEqual(capSugs[0].spec.expressions, ['x^2', '4']);
  assert.equal(capSugs[0].spec.shadeBetween, true);
  assert.match(renderFigure(capSugs[0].spec), /<polygon points=/);

  // 4. Miền xác định dương cho ln(x) / sqrt(x)
  const lnSugs = detectGraphSuggestionsFromText('Khảo sát đồ thị hàm số $y = \\ln(x)$.', { subject: 'Toán' });
  assert.equal(lnSugs.length, 1);
  assert.ok(lnSugs[0].spec.xMin >= -1 && lnSugs[0].spec.xMax >= 6, `Miền ln(x) phải dịch sang dương: [${lnSugs[0].spec.xMin}, ${lnSugs[0].spec.xMax}]`);
});

test('function-graph: hỗ trợ đa môn — Vật lí (tự tính chu kì T & biên độ A), Địa lí/Kinh tế (Cột/Đường/Tròn), Hóa/Sinh & chặn bắt nhầm Văn/Sử', () => {
  // Vật lí 1: Dao động điều hòa -> biến t, T = 1s -> [0, 2]
  const oscStem = 'Một vật dao động điều hòa với phương trình $x = 4\\cos(2\\pi t + \\frac{\\pi}{3})$ (cm).';
  const oscSugs = detectGraphSuggestionsFromText(oscStem, { subject: 'Vật lí' });
  assert.equal(oscSugs.length, 1);
  assert.equal(oscSugs[0].spec.variable, 't');
  assert.equal(oscSugs[0].spec.xMin, 0);
  assert.ok(Math.abs(oscSugs[0].spec.xMax - 2) < 0.05);
  assert.match(renderFigure(oscSugs[0].spec), /t \(s\)/);

  // Vật lí 2: Điện xoay chiều 100πt -> T = 0.02s -> [0, 0.04], biên độ > 311V không bị cắt ngọn!
  const acStem = 'Đặt điện áp xoay chiều $u = 220\\sqrt{2}\\cos(100\\pi t)$ (V) vào hai đầu mạch.';
  const acSugs = detectGraphSuggestionsFromText(acStem, { subject: 'Vật lí' });
  assert.equal(acSugs.length, 1);
  assert.ok(acSugs[0].spec.xMax > 0.03 && acSugs[0].spec.xMax < 0.05, `Chu kì 100πt phải vẽ ~0.04s, nhận ${acSugs[0].spec.xMax}`);
  assert.ok(acSugs[0].spec.yMax > 310, `Biên độ 220√2 ≈ 311V không được bị cắt: ${acSugs[0].spec.yMax}`);

  // Vật lí 3: Đẳng nhiệt p = 12/V
  const pvSugs = detectGraphSuggestionsFromText('Quá trình đẳng nhiệt có $p = \\frac{12}{V}$.', { subject: 'Vật lí' });
  assert.equal(pvSugs.length, 1);
  assert.equal(pvSugs[0].spec.variable, 'v');

  // Địa lí / Thống kê: tự gợi ý biểu đồ từ bảng số liệu / exam.data
  const geoSugs = detectGraphSuggestionsFromText('Theo bảng số liệu, nhận xét số người sử dụng thư viện.', {
    subject: 'Địa lí',
    data: [{ label: 'Khu vực A', value: 120 }, { label: 'Khu vực B', value: 240 }, { label: 'Khu vực C', value: 180 }],
    dataLinked: true,
  });
  assert.ok(geoSugs.some(s => s.kind === 'chart' && s.spec.chartType === 'bar'));
  assert.ok(geoSugs.some(s => s.kind === 'chart' && s.spec.chartType === 'pie'));
  assert.match(renderFigure(geoSugs[0].spec), /graph-chart-svg is-bar/);
  const pieSvg = renderFigure(geoSugs.find(s => s.spec.chartType === 'pie').spec);
  assert.match(pieSvg, /graph-chart-svg is-pie/);

  // Hóa học: KHÔNG bắt nhầm công thức C_xH_yO_z & có sẵn mẫu Chuẩn độ pH / Năng lượng hoạt hóa
  const chemFalse = detectGraphSuggestionsFromText('Hợp chất hữu cơ $C_xH_yO_z$ có $z = 2x - 1$ và số mol $y = 2x$.', { subject: 'Hóa học' });
  assert.equal(chemFalse.length, 0);
  for (const subj of ['Vật lí', 'Hóa học', 'Sinh học', 'Địa lí']) {
    const tpls = getSubjectQuickTemplates(subj);
    assert.ok(tpls.length >= 2, `Môn ${subj} phải có mẫu đồ thị/biểu đồ nhanh`);
    for (const t of tpls) assert.match(renderFigure(t.spec), /<svg /);
  }

  // Lịch sử / Ngữ văn / Tiếng Anh: KHÔNG bắt nhầm mốc năm 1945, 1975 thành đồ thị/biểu đồ
  assert.equal(detectGraphSuggestionsFromText('Cách mạng tháng Tám năm 1945 và đại thắng mùa Xuân năm 1975.', { subject: 'Lịch sử' }).length, 0);
  // Nhưng NẾU có bảng số liệu thật trong q.tables thì vẫn gợi ý biểu đồ!
  const histTableSugs = detectGraphSuggestionsFromText('Nhận xét sản lượng lương thực qua bảng sau:', {
    subject: 'Lịch sử',
    tables: [{ rows: [['Năm', 'Sản lượng'], ['2020', '42,5'], ['2022', '48,0'], ['2024', '53,2']] }],
  });
  assert.ok(histTableSugs.length >= 1 && histTableSugs[0].kind === 'chart' && histTableSugs[0].spec.chartType === 'line');

  // Biểu đồ tròn chặn giá trị <= 0
  assert.throws(() => solveFigure(buildChartSpec([{ label: 'A', value: -5 }, { label: 'B', value: 10 }], { chartType: 'pie' })), /lớn hơn 0/);
  assert.match(renderFigure(buildGraph2DSpec(['sin(x)', 'cos(x)'])), /graph-legend/);
  assert.match(renderFigure(buildGraph3DSpec('x^2 - y^2')), /graph-3d-mesh/);
});

test('E2E Browser: kiểm đủ luồng & mọi nút (Biểu đồ Địa lí, Đồ thị 3D Toán, Đặt lại, chặn lưu lỗi, Xóa hình, Chia mã đề & xuất DOCX)', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-func-graph-'));
  const { base, stop } = await startWorkspaceServer(dataDir);
  let browser;
  const pageErrors = [];
  try {
    browser = await chromium.launch({ headless: true, executablePath: chromePath() });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/#workspace`);
    await page.locator('.paper').waitFor({ timeout: 10000 });

    // 1. Đề mặc định là Địa lí 10 có bảng số liệu -> mở Chèn phải hiện đầy đủ dải nút (không bị rỗng trên màn hình rộng), bỏ Rút trích đề thi và không có mũi tên/submenu trên Hình minh họa SVG
    await page.locator('[data-menu="insert"]:visible').first().click();
    await page.locator('.studio-insert-menu').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await page.locator('.studio-insert-menu [data-action="extract"]').count(), 0);
    assert.equal(await page.locator('.studio-insert-menu [data-action="geometry"] .menu-chevron').count(), 0);
    await page.locator('.studio-insert-menu [data-action="geometry"]').hover();
    assert.equal(await page.locator('.insert-submenu.figure-menu-panel').count(), 0);
    await page.locator('.studio-insert-menu [data-action="geometry"]').click();
    const form = page.locator('#figure-form');
    await form.waitFor({ timeout: 5000 });
    // Menu Chèn thả xuống phải tự đóng sạch (không lơ lửng sau hộp thoại)
    assert.equal(await page.locator('.studio-insert-menu').count(), 0);
    await form.locator('.figure-suggestions-bar.has-detected').waitFor({ timeout: 3000 });
    assert.match(await form.locator('#figure-preview').innerHTML(), /graph-chart-svg is-bar/);
    // Đổi sang Biểu đồ tròn và lưu vào Câu 1
    await form.locator('select[data-graph-field="chartType"]').selectOption('pie');
    assert.match(await form.locator('#figure-preview').innerHTML(), /graph-chart-svg is-pie/);
    await form.locator('button[type="submit"]').click();
    await form.waitFor({ state: 'hidden', timeout: 5000 });
    // Trên tờ đề phải hiện Biểu đồ tròn + nút Sửa biểu đồ + nút Xóa
    await page.locator('.question').first().locator('figure svg.is-pie').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.question').first().locator('[data-action="delete-figure"]').count(), 1);

    // 2. Bấm Xóa trên tờ đề -> hình biến mất sạch!
    await page.locator('.question').first().locator('.geometry-figure svg').click();
    await page.locator('.question').first().locator('[data-action="delete-figure"]').click();
    assert.equal(await page.locator('.question').first().locator('figure.geometry-figure').count(), 0);

    // 3. Nhập hàm hai biến f(x, y) = x^3 + y^3 - 3xy vào Câu 1 -> mở lại phải tự gợi ý Mặt 3D
    const firstStem = page.locator('.question').first().locator('.stem-editor .ProseMirror');
    await firstStem.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Tìm các điểm dừng và xét cực trị địa phương của hàm số $f(x, y) = x^3 + y^3 - 3xy$.');
    await page.waitForTimeout(300);

    await page.locator('[data-menu="insert"]:visible').first().click();
    await page.locator('.studio-insert-menu [data-action="geometry"]').click();
    await form.waitFor({ state: 'visible', timeout: 5000 });

    assert.equal(await form.locator('.figure-preset-btn').count(), 4, 'Giữ nguyên đúng 4 mẫu hình học cổ điển');
    assert.match(await form.locator('#figure-preview').innerHTML(), /graph-3d-mesh/);
    assert.match(await form.locator('#figure-preview').innerText(), /\(1; 1; -1\) cực tiểu/);

    // Gõ biểu thức lỗi -> phải báo lỗi ở #figure-error và KHÔNG cho lưu dữ liệu cũ
    const exprInput = form.locator('input[data-graph-field="expression"]');
    await exprInput.fill('x^3 +');
    await page.waitForTimeout(100);
    assert.ok((await form.locator('#figure-error').innerText()).trim().length > 0);
    // Bấm Đặt lại -> phải khôi phục đúng mặt 3D (KHÔNG biến thành tam giác!)
    await form.locator('[data-action="studio-reset-figure"]').click();
    assert.match(await form.locator('#figure-preview').innerHTML(), /graph-3d-mesh/);
    assert.equal((await form.locator('#figure-error').innerText()).trim(), '');

    // Kéo chuột trực tiếp trên đồ thị 3D để xoay tự do (thay thế thanh trượt)
    const previewBox = await form.locator('#figure-preview.is-orbit-3d').boundingBox();
    assert.ok(previewBox && previewBox.width > 100, 'Khung xem trước 3D phải bật chế độ kéo xoay trực tiếp');
    assert.equal(await form.locator('input[type="range"][data-graph-field="yaw"]').count(), 0, 'Không còn dùng thanh trượt range cũ');
    const startCx = previewBox.x + previewBox.width * 0.5;
    const startCy = previewBox.y + previewBox.height * 0.45;
    await page.mouse.move(startCx, startCy);
    await page.mouse.down();
    await page.mouse.move(startCx + 64, startCy + 36, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    const draggedYaw = Number(await form.locator('input[data-graph-field="yaw"]').inputValue());
    const draggedPitch = Number(await form.locator('input[data-graph-field="pitch"]').inputValue());
    assert.ok(draggedYaw > 50, `Kéo chuột sang phải phải tăng góc xoay (yaw=${draggedYaw})`);
    assert.ok(draggedPitch > 32, `Kéo chuột xuống dưới phải tăng góc nghiêng (pitch=${draggedPitch})`);
    // Kéo mạnh lên trên: phải vượt qua 0° xuống góc âm (nhìn từ dưới lên, không bị chặn ở 5°)
    await page.mouse.move(startCx, startCy);
    await page.mouse.down();
    await page.mouse.move(startCx, startCy - 180, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    const underPitch = Number(await form.locator('input[data-graph-field="pitch"]').inputValue());
    assert.ok(underPitch < 0, `Kéo lên phải cho phép nhìn từ mặt dưới góc âm không bị chặn (pitch=${underPitch})`);
    // Nhấp đúp đặt lại góc mặc định 36° / 26°
    await page.mouse.dblclick(startCx, startCy);
    await page.waitForTimeout(60);
    assert.equal(await form.locator('[data-graph-readout="yaw"]').innerText(), '36°');
    assert.equal(await form.locator('[data-graph-readout="pitch"]').innerText(), '26°');
    // Chuyển góc nhanh "Từ trên"
    await form.locator('.graph-view-btn[data-graph-view-preset="top"]').click();
    assert.equal(await form.locator('[data-graph-readout="pitch"]').innerText(), '68°');

    // Đổi góc xoay ngang chính xác qua ô số -> lưu vào Câu 1
    await form.locator('input[data-graph-field="yaw"]').fill('60');
    await form.locator('input[data-graph-field="yaw"]').dispatchEvent('input');
    assert.equal(await form.locator('[data-graph-readout="yaw"]').innerText(), '60°');
    await form.locator('button[type="submit"]').click();
    await form.waitFor({ state: 'hidden', timeout: 5000 });
    await page.locator('.question').first().locator('figure svg .graph-3d-mesh').waitFor({ timeout: 5000 });

    // Mở lại Sửa đồ thị -> phải có nút Xóa hình trong chân hộp thoại
    await page.locator('.question').first().locator('.geometry-figure svg').click();
    await page.locator('.question').first().locator('[data-action="edit-figure"]').click();
    await form.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await form.locator('[data-action="studio-delete-figure"]').count(), 1);
    await form.locator('[data-action="studio-cancel-figure"]').click();
    await form.waitFor({ state: 'hidden', timeout: 5000 });

    // Kiểm tra thanh menu trên gọn (không lặp Chia mã đề / Phân tích) & Công cụ chỉ giữ đúng 6 nút gọn
    assert.equal(await page.locator('header.top .header-document-menu [data-action="open-variant-studio"]').count(), 0);
    assert.equal(await page.locator('header.top .header-document-menu [data-action="exam-analytics"]').count(), 0);
    await page.locator('.menubar [data-action="menu"][data-menu="tools"]').click();
    const variantItem = page.locator('.document-menu [data-action="open-variant-studio"]');
    assert.equal((await variantItem.innerText()).trim(), 'Chia mã đề');
    assert.equal(await variantItem.locator('svg').getAttribute('data-menu-icon'), 'grid');
    for (const removed of ['quotes', 'extract', 'memory', 'connections']) {
      assert.equal(await page.locator(`.document-menu [data-action="${removed}"]`).count(), 0);
    }
    await variantItem.click();
    const vsDialog = page.locator('#variant-studio-dialog[open]');
    await vsDialog.waitFor({ timeout: 5000 });
    assert.match(await vsDialog.locator('.vs-paper').innerHTML(), /graph-3d-mesh/);
    const [docxRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/save-export') && r.request().method() === 'POST'),
      vsDialog.locator('[data-vs-action="export-single"][data-format="docx"]').click(),
    ]);
    assert.equal(docxRes.status(), 200, 'Xuất Word (.docx) chứa đồ thị 3D phải thành công HTTP 200');
    await vsDialog.locator('[data-vs-action="close"]').click();

    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
  }
});


test('graph legend stacks rational numerator and denominator without foreignObject',()=>{
 const svg=renderFigure(buildGraph2DSpec(['((2x - 1)/(x + 3))']));
 assert.match(svg,/graph-math-fraction/);
 assert.doesNotMatch(svg,/foreignObject/);
 assert.doesNotMatch(svg.slice(svg.indexOf('class="graph-legend"')),/y = \(\(2x/);
});

test('function-graph Đợt 1-2: (-8)^(2/3), \\sin^{2}(x), |x^2 - 2|x| - 3|, chặn biên 1e16 và cực 3D không NaN', () => {
  const fRat = compileMathExpr('x^(2/3)', ['x']);
  assert.ok(Math.abs(fRat({ x: -8 }) - 4) < 1e-6, `(-8)^(2/3) phải bằng +4, nhận ${fRat({ x: -8 })}`);
  const fCube = compileMathExpr('x^(1/3)', ['x']);
  assert.ok(Math.abs(fCube({ x: -8 }) - (-2)) < 1e-6, `(-8)^(1/3) phải bằng -2`);
  const fTrig2 = compileMathExpr('\\sin^{2}(x) + \\cos^{2}(x)', ['x']);
  assert.ok(Math.abs(fTrig2({ x: 1.23 }) - 1) < 1e-6, '\\sin^{2}(x) + \\cos^{2}(x) phải bằng 1');
  const fNestedAbs = compileMathExpr('|x^2 - 2|x| - 3|', ['x']);
  for (const xv of [-3, -1, 0, 1, 2.5]) {
    const expected = Math.abs(xv * xv - 2 * Math.abs(xv) - 3);
    assert.ok(Math.abs(fNestedAbs({ x: xv }) - expected) < 1e-6, `|x^2-2|x|-3| tại x=${xv}`);
  }
  assert.throws(
    () => renderFigure(buildGraph2DSpec(['x^2'], { xMin: 1e16, xMax: 1e16 + 10 })),
    /Miền tọa độ/,
  );
  const pole3d = renderFigure(buildGraph3DSpec('1/(x^2 + y^2 - 1)', { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -5, zMax: 5 }));
  assert.doesNotMatch(pole3d, /NaN/);
});

test('geometry Đợt 4: chuẩn hóa sai số góc vuông/song song theo tỉ lệ tọa độ và chặn đoạn suy biến', () => {
  const bigRight = {
    points: { A: { x: 0, y: 500 }, B: { x: 0, y: 0 }, C: { x: 500, y: 0 }, D: { x: 500, y: 500 } },
    constraints: [],
    objects: ['segment(A,B)', 'segment(B,C)', 'segment(C,D)', 'segment(D,A)'],
    conditions: [],
    labels: {},
  };
  assert.equal(verifyGeometryStatement(bigRight, 'AB ⊥ BC và AB song song CD.').checked, true);

  const degenerate = {
    points: { A: { x: 2, y: 2 }, B: { x: 2, y: 2 }, C: { x: 5, y: 2 } },
    constraints: [],
    objects: ['segment(A,C)'],
    conditions: [],
    labels: {},
  };
  assert.throws(
    () => verifyGeometryStatement(degenerate, 'AB ⊥ AC'),
    /chưa vuông góc/,
  );
});
