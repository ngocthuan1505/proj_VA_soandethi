// Own-app integration QA on FastAPI local workspace. No AI or external source links are called.
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {CATALOG, SUBJECTS} from '../assets/ui/authoring-catalog.js';
import {makeDocx} from '../exports.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const dir = await mkdtemp(path.join(os.tmpdir(), 'mach-curriculum-'));
const output = process.env.QA_OUTPUT || dir;
const reports = [];
const errors = [];
const external = [];
const failed = [];
await mkdir(output, {recursive: true});
const {base, stop} = await startWorkspaceServer(dir);
let browser;
let page;
const pass = (s) => {
  reports.push(s);
  console.log('PASS', s);
};
try {
  const e = blank('Toán');
  e.chat = [];
  e.autoUpdate = false;
  await fetch(base + '/api/kv', {
    method: 'PUT',
    headers: {Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: e.id, exams: [e], prefs: []}}),
  });
  browser = await dependency('playwright-core').chromium.launch({
    headless: true,
    executablePath: chromePath(),
  });
  page = await browser.newPage({viewport: {width: 1440, height: 1024}});
  page.setDefaultTimeout(15000);
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) external.push(r.url());
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().includes('/api/assistant/job?')) failed.push(r.url() + ':' + r.status());
  });
  const action = (a) => page.locator('[data-action="' + a + '"]').first();
  const items = () => page.locator('#catalog-items [data-template]');
  const template = (id) => page.locator('[data-template="' + id + '"]');
  const search = () => page.locator('#catalog-search');
  const state = async () => {
    const s = (await (await page.request.get(base + '/api/kv?key=state')).json()).value;
    return s.exams.find((item) => item.id === s.current);
  };
  const saved = async () => {
    await page.waitForTimeout(700);
    await page.waitForFunction(
      () =>
        document.querySelector('[data-save-status]')?.closest('[data-save-state]')?.dataset.saveState === 'saved' ||
        /^Đã lưu/.test(document.querySelector('[data-save-status]')?.textContent || ''),
    );
  };
  const open = async () => {
    const direct = page.locator('[data-action=subject-library]:visible').first();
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
    await page.waitForFunction(
      () =>
        typeof document.querySelector('#visual-math-input')?.insert === 'function' &&
        typeof document.querySelector('#visual-math-input')?.value === 'string',
    );
  };
  const save = async () => {
    await page.locator('#composer-save').click();
    await page.waitForFunction(() => !document.querySelector('.composer-shell'));
    await saved();
  };
  const subject = async (id) => page.locator('#catalog-subject').selectOption(id);
  const grade = async (n) => page.locator('#catalog-grade').selectOption(String(n));
  const type = async (n) => page.locator('#catalog-type').selectOption(n);
  const topic = async (n) => page.locator('#catalog-topic').selectOption(n);
  const close = async () => page.locator('.composer-close').click();
  await page.goto(base, {waitUntil: 'domcontentloaded'});
  await page.locator('.design-rail').waitFor({state: 'visible'});
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  await open();
  assert.equal(await items().count(), 30);
  await action('composer-more').click();
  assert.equal(await items().count(), 60);
  await search().fill('ma tran');
  assert.equal(await items().count(), 2);
  await search().fill('');
  assert.equal(await items().count(), 30);
  pass('Phân trang 30 mẫu, hiện thêm và đặt lại khi tìm kiếm');
  await template('fraction').click();
  await page.locator('[data-builder-field=numerator]').fill('x+987');
  await grade(1);
  await type('formula');
  assert.ok(await template('f-add').count());
  assert.equal(await template('f-newton-leibniz').count(), 0);
  assert.equal(await page.locator('[data-builder-field=numerator]').inputValue(), 'x+987');
  await close();
  assert.equal((await state()).questions.length, 0);
  pass('Lọc lớp 1 chỉ công thức phù hợp; đổi bộ lọc giữ bản nháp, Hủy không đổi đề');
  await open();
  for (let n = 1; n <= 12; n++) {
    await grade(n);
    await type('formula');
    assert.ok((await items().count()) > 0, 'Lớp ' + n);
    const ids = await items().evaluateAll((ns) => ns.map((n) => n.dataset.template));
    assert.ok(ids.every((id) => CATALOG.find((t) => t.id === id).grades.includes(n)));
  }
  await grade(12);
  await topic('Nguyên hàm và tích phân');
  assert.ok((await items().count()) >= 6);
  await template('f-newton-leibniz').click();
  assert.ok(await page.locator('#composer-template-note').textContent());
  await page.locator('.catalog-sources').evaluate((d) => {
    d.open = true;
  });
  assert.ok(await page.locator('.catalog-sources a').count());
  await page.screenshot({path: path.join(output, 'Mach_Thu_vien_1_12.png')});
  await save();
  assert.ok((await state()).questions[0].stem.includes('F(b)-F(a)'));
  pass('Cả 12 lớp có công thức, lớp 12 lọc đúng chủ đề tích phân; ghi chú, nguồn và lưu thật');
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  assert.ok(await page.locator('.math-atom[data-latex*="F(b)"]').count());
  await open();
  await subject('physics');
  await grade(12);
  await type('formula');
  await topic('Khí lí tưởng');
  await template('f-p-gasstate').click();
  assert.ok((await page.locator('#composer-template-note').textContent()).includes('8,314'));
  await page.screenshot({path: path.join(output, 'Mach_Vat_li_12.png')});
  await save();
  assert.ok((await state()).questions[0].stem.includes('pV=nRT'));
  pass('Vật lí 12 khí lí tưởng: điều kiện và đơn vị SI hiển thị, chèn giữ qua lưu');
  await open();
  await subject('physics');
  await grade(12);
  await type('formula');
  await search().fill('phuong trinh chuyen dong thang deu');
  assert.equal(await items().count(), 0);
  await page.locator('#catalog-earlier').check();
  assert.ok(await template('f-p-uniform').count());
  await close();
  pass('Tùy chọn gồm kiến thức lớp trước mở đúng công thức lớp 10');
  await open();
  await subject('science');
  await grade(9);
  await type('formula');
  new Set((await items().evaluateAll((ns) => ns.map((n) => n.dataset.template))).map((id) => CATALOG.find((t) => t.id === id).subject));
  await search().fill('');
  for (const term of ['điện', 'mol', 'ADN']) {
    await search().fill(term);
    assert.ok((await items().count()) > 0, term);
  }
  await close();
  pass('Khoa học tự nhiên tích hợp công thức Lý–Hóa–Sinh theo lớp');
  await open();
  await page.locator('#catalog-global').check();
  await search().fill('nang suat cay');
  await template('f-g-agri-productivity').click();
  assert.ok((await page.locator('#composer-template-meta').textContent()).includes('Địa lí'));
  await search().fill('khong co mau qzx');
  assert.equal(await items().count(), 0);
  assert.ok(await page.locator('.catalog-empty').isVisible());
  await close();
  pass('Tìm toàn môn không dấu, kết quả ghi rõ môn và trạng thái không có mẫu');
  await open();
  await subject('chemistry');
  await grade(8);
  await search().fill('25');
  await template('f-c-gas25').click();
  assert.ok((await page.locator('#composer-template-note').textContent()).includes('100 kPa'));
  await search().fill('0 °C');
  await template('f-c-gas0').click();
  assert.ok((await page.locator('#composer-template-note').textContent()).includes('101,325'));
  await close();
  pass('Hóa phân biệt thể tích mol ở 25 °C / 1 bar và 0 °C / 1 atm');
  await open();
  await search().fill('ma tran');
  await template('tool-matrix2').click();
  for (const [key, value] of Object.entries({a: '7', b: '8', c: '9', d: '10'})) {
    await page.locator('[data-builder-field="' + key + '"]').fill(value);
  }
  assert.ok(await page.locator('#composer-save').isEnabled());
  await save();
  assert.ok((await state()).questions[0].stem.includes(String.raw`\begin{pmatrix}7&8\\9&10\end{pmatrix}`));
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  assert.ok(await page.locator('.math-atom[data-latex*=pmatrix]').count());
  pass('Ma trận điền 4 ô, chèn biểu thức thật và mở lại đúng nội dung');
  await open();
  await subject('history');
  await type('content');
  const first = await items().first().getAttribute('data-template');
  await template(first).click();
  const input = page.locator('[data-text-field]').first();
  await input.fill('Ngữ liệu lịch sử do giáo viên cung cấp');
  await save();
  assert.ok((await state()).questions[0].stem.includes('Ngữ liệu lịch sử do giáo viên cung cấp'));
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  assert.ok((await state()).questions[0].stem.includes('Ngữ liệu lịch sử do giáo viên cung cấp'));
  pass('Lịch sử và môn không dùng công thức: mẫu có nhãn, nhập nội dung và lưu thành văn bản');
  await open();
  await type('');
  for (const s of SUBJECTS) {
    await subject(s.id);
    assert.ok((await items().count()) > 0, s.name);
  }
  await close();
  pass('Cả 19 nhóm môn truy cập được bằng bộ chọn, không phụ thuộc 6 nút nhanh');
  const exam = await state();
  const zip = await dependency('jszip').loadAsync(await makeDocx(exam, false));
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('Ngữ liệu lịch sử do giáo viên cung cấp'));
  assert.ok([...xml.matchAll(/<m:t(?: [^>]*)?>([\s\S]*?)<\/m:t>/g)].map((m) => m[1]).join('').includes('F(b)'));
  assert.ok(!xml.includes('undefined'));
  assert.ok(xml.includes('<m:m>') || xml.includes('<m:m '));
  await writeFile(path.join(output, 'Mach_Thu_vien_Mau.docx'), await makeDocx(exam, false));
  pass('Xuất Word giữ nội dung mới và ma trận OMML, không có thẻ undefined');
  await page.setViewportSize({width: 390, height: 844});
  await page.reload();
  await page.locator('.paper-scroll .paper').waitFor({state: 'visible'});
  await open();
  await subject('chemistry');
  await grade(12);
  await type('formula');
  await search().fill('ester no');
  await template('f-c-ester').click();
  const bounds = await page.locator('.composer-shell').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391 && bounds.y >= 0 && bounds.y + bounds.height <= 845);
  const overflows = await page.locator('.catalog-filters select').evaluateAll((ns) => ns.filter((n) => n.getBoundingClientRect().right > innerWidth).length);
  assert.equal(overflows, 0);
  await page.screenshot({path: path.join(output, 'Mach_Thu_vien_1_12_mobile.png')});
  await save();
  pass('Mobile: bộ lọc 19 môn/lớp/chủ đề vừa màn hình, chọn và chèn được');
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(failed, []);
  await writeFile(
    path.join(output, 'kiem_thu_Thu_vien_6.0.json'),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        version: '6.0.0',
        catalogItems: CATALOG.length,
        subjects: SUBJECTS.length,
        checks: reports.length,
        reports,
        errors,
        failedRequests: failed,
        externalRequests: external,
        ai: 'No AI calls',
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.log('QA errors', errors, failed);
  await page?.screenshot({path: path.join(output, 'Mach_Thu_vien_Loi.png')}).catch(() => {});
  console.log((await page?.locator('.composer-shell').innerText().catch(() => ''))?.slice(-2200));
  throw e;
} finally {
  try {
    await browser?.close();
  } finally {
    stop();
  }
}
