import assert from 'node:assert/strict';
import {mkdir, mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank} from '../assets/ui/core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const data = await mkdtemp(path.join(os.tmpdir(), 'soande-ui05-'));
const artifacts = process.env.QA_SCREENSHOT_DIR || data;
await mkdir(artifacts, {recursive: true});
const server = await startWorkspaceServer(data);
let browser;

function buildSeedState() {
  const fillerTop = Array.from({length: 12}, (_, i) => `Dòng dẫn nhập ${i + 1}: Ôn tập hệ thức lượng trong tam giác.`).join('\n');
  const fillerBottom = Array.from({length: 10}, (_, i) => `Ghi chú cuối trang ${i + 1}: Kiểm tra đơn vị và điều kiện góc.`).join('\n');
  const teacherDoc = {
    id: 'ui05-doc-teacher',
    name: 'Tài liệu ôn tập Hình học 10.docx',
    kind: 'text',
    version: 1,
    pages: [
      {number: 1, text: 'Trang 1: Mục lục phiếu bài tập Hình học 10.'},
      {
        number: 2,
        text: `${fillerTop}\nBài tập mẫu 2: Cho tam giác ABC có AB = 5, AC = 7 và góc A = 60 độ. Hãy tính độ dài cạnh BC.\n${fillerBottom}`,
      },
      {
        number: 3,
        text: `${fillerTop}\nĐoạn kiến thức: Định lí côsin khẳng định rằng bình phương một cạnh bằng tổng bình phương hai cạnh kia trừ hai lần tích của chúng với côsin góc xen giữa.\n${fillerBottom}`,
      },
    ],
    text: 'Tài liệu ôn tập Hình học 10 nhiều trang.',
  };
  const sgkDoc = {
    id: 'ui05-doc-sgk',
    name: 'Toán 10 · Tập 1 (KNTT)',
    kind: 'text',
    catalog: true,
    catalogKind: 'sgk',
    series: 'Kết nối tri thức với cuộc sống',
    version: 1,
    pages: [
      {number: 1, title: 'Bài 1. Mệnh đề', text: 'Bài 1. Mệnh đề là câu khẳng định có tính đúng hoặc sai.'},
      {number: 2, title: 'Bài 2. Tập hợp', text: 'Bài 2. Tập hợp và các phép toán giao, hợp, hiệu trên tập hợp.'},
    ],
    text: 'SGK Toán 10 Tập 1.',
  };
  const commDoc = {
    id: 'ui05-doc-comm',
    name: 'Đề cộng đồng · Giữa kì I Toán 10',
    kind: 'text',
    communityToken: 'tok-ui05-comm',
    sourceOrigin: 'community',
    version: 1,
    pages: [{number: 1, text: 'Câu 1 cộng đồng: Xác định mệnh đề phủ định của mệnh đề P.'}],
    text: 'Câu 1 cộng đồng: Xác định mệnh đề phủ định của mệnh đề P.',
  };
  const yccdDoc = {
    id: 'ui05-doc-yccd',
    name: 'Chỉ mục YCCĐ GDPT 2018 · Toán 10',
    kind: 'text',
    catalog: true,
    catalogKind: 'yccd',
    contentType: 'summary_outline',
    version: 1,
    pages: [{number: 1, text: 'YCCĐ: Vận dụng được định lí côsin và định lí sin để tính cạnh và góc tam giác.'}],
    text: 'YCCĐ: Vận dụng được định lí côsin và định lí sin để tính cạnh và góc tam giác.',
  };

  const examA = Object.assign(blank('Toán'), {
    id: 'ui05-exam-a',
    revision: 1,
    title: 'Đề A · Kiểm tra trích nguồn UI05',
    school: 'TRƯỜNG THPT THỬ NGHIỆM',
    subject: 'Toán',
    grade: '10',
    minutes: 45,
    instructions: 'Thí sinh làm đủ các câu sau.',
    layout: {font: 'Times New Roman', fontSize: 15},
    docs: [teacherDoc, sgkDoc, commDoc, yccdDoc],
    assistantSources: [teacherDoc.id, sgkDoc.id],
    assistantSourcePages: {[teacherDoc.id]: [2, 3], [sgkDoc.id]: [2]},
    strictTeacherOnly: true,
    curriculumMode: 'custom_source',
    sourceSendConsent: false,
    matrix: [{topic: 'Hệ thức lượng', targets: [2, 2, 1, 0]}],
    matrixConfirmed: true,
    questions: [
      {
        id: 'ui05-q-ex',
        v: 1,
        type: 'mcq',
        stem: 'Cho tam giác ABC có AB = 5, AC = 7 và góc A = 60 độ. Độ dài cạnh BC là:',
        options: ['BC = 6', 'BC = √39', 'BC = 8', 'BC = √109'],
        answer: 1,
        answerKnown: true,
        points: 2,
        explanation: 'Áp dụng định lí côsin từ Bài tập mẫu 2.',
        topic: 'Hệ thức lượng',
        level: 1,
        source: {docId: teacherDoc.id, version: 1, page: 2, location: 'Bài tập mẫu 2 · Trang 2'},
        evidence: [{
          sourceId: teacherDoc.id,
          sourceVersion: 1,
          locator: {kind: 'page', index: 2},
          location: 'Bài tập mẫu 2',
          quote: 'Cho tam giác ABC có AB = 5, AC = 7 và góc A = 60 độ.',
        }],
        check: null,
      },
      {
        id: 'ui05-q-know',
        v: 1,
        type: 'mcq',
        stem: 'Phát biểu nào sau đây đúng với định lí côsin trong tam giác ABC?',
        options: ['a² = b² + c² - 2bc cosA', 'a² = b² + c² + 2bc cosA', 'a² = b² - c² - 2bc cosA', 'a = b + c'],
        answer: 0,
        answerKnown: true,
        points: 2,
        explanation: 'Dựa vào đoạn kiến thức trang 3.',
        topic: 'Hệ thức lượng',
        level: 0,
        source: {docId: teacherDoc.id, version: 1, page: 3, location: 'Đoạn kiến thức · Định lí côsin'},
        evidence: [{
          sourceId: teacherDoc.id,
          sourceVersion: 1,
          locator: {kind: 'page', index: 3},
          location: 'Đoạn kiến thức',
          quote: 'Định lí côsin khẳng định rằng bình phương một cạnh bằng tổng bình phương hai cạnh kia',
        }],
        check: null,
      },
      {
        id: 'ui05-q-sgk',
        v: 1,
        type: 'mcq',
        stem: 'Phép giao của hai tập hợp A và B gồm các phần tử thuộc cả A và B.',
        options: ['Đúng', 'Sai', 'Chỉ đúng khi A = B', 'Không xác định'],
        answer: 0,
        answerKnown: true,
        points: 2,
        explanation: 'Theo SGK Toán 10 Bài 2.',
        topic: 'Tập hợp',
        level: 0,
        source: {docId: sgkDoc.id, version: 1, page: 2, location: 'Bài 2 · Tập hợp', quote: 'các phép toán giao, hợp, hiệu'},
        check: null,
      },
      {
        id: 'ui05-q-comm',
        v: 1,
        type: 'mcq',
        stem: 'Xác định mệnh đề phủ định của mệnh đề P.',
        options: ['Không P', 'P', 'P hoặc Q', 'P và Q'],
        answer: 0,
        answerKnown: true,
        points: 2,
        explanation: 'Theo đề cộng đồng.',
        topic: 'Mệnh đề',
        level: 0,
        source: {docId: commDoc.id, version: 1, page: 1, location: 'Câu 1', quote: 'mệnh đề phủ định của mệnh đề P'},
        check: null,
      },
      {
        id: 'ui05-q-yccd',
        v: 1,
        type: 'mcq',
        stem: 'Vận dụng định lí côsin để đo khoảng cách gián tiếp giữa hai điểm.',
        options: ['Có thể dùng định lí côsin', 'Không dùng được', 'Chỉ dùng cho tam giác đều', 'Chỉ dùng khi biết 3 góc'],
        answer: 0,
        answerKnown: true,
        points: 1,
        explanation: 'Bám YCCĐ GDPT 2018.',
        topic: 'Hệ thức lượng',
        level: 2,
        source: {docId: yccdDoc.id, version: 1, page: 1, location: 'Mục YCCĐ', quote: 'Vận dụng được định lí côsin'},
        check: null,
      },
      {
        id: 'ui05-q-missing',
        v: 1,
        type: 'mcq',
        stem: 'Câu hỏi từng gắn tài liệu đã bị gỡ khỏi đề.',
        options: ['A', 'B', 'C', 'D'],
        answer: 0,
        answerKnown: true,
        points: 0.5,
        explanation: 'Cần đối chiếu lại nguồn.',
        topic: 'Hệ thức lượng',
        level: 0,
        source: {docId: 'ui05-doc-removed', version: 1, page: 1, location: 'Trang 1'},
        evidence: [{
          sourceId: 'ui05-doc-removed',
          sourceVersion: 1,
          locator: {kind: 'page', index: 1},
          quote: 'Đoạn trích lưu vết từ tài liệu đã gỡ.',
        }],
        check: null,
      },
      {
        id: 'ui05-q-empty',
        v: 1,
        type: 'mcq',
        stem: 'Câu hỏi chưa gắn tài liệu nguồn.',
        options: ['1', '2', '3', '4'],
        answer: 0,
        answerKnown: true,
        points: 0.5,
        explanation: 'Tự soạn.',
        topic: 'Hệ thức lượng',
        level: 0,
        source: null,
        check: null,
      },
    ],
  });

  const examB = Object.assign(blank('Vật lí'), {
    id: 'ui05-exam-b',
    revision: 1,
    title: 'Đề B · Cô lập hoàn toàn quyền nguồn',
    school: 'TRƯỜNG THPT THỬ NGHIỆM',
    subject: 'Vật lí',
    grade: '10',
    minutes: 45,
    instructions: 'Đề B hoàn toàn mới, chưa gắn nguồn.',
    layout: {font: 'Times New Roman', fontSize: 15},
    docs: [],
    assistantSources: [],
    assistantSourcePages: {},
    strictTeacherOnly: false,
    curriculumMode: 'gdpt2018',
    sourceSendConsent: false,
    matrix: [{topic: 'Động học', targets: [1, 0, 0, 0]}],
    matrixConfirmed: false,
    questions: [
      {
        id: 'ui05-qb-1',
        v: 1,
        type: 'mcq',
        stem: 'Đơn vị của vận tốc trong hệ SI là gì?',
        options: ['m/s', 'km/h', 'm/s²', 'N'],
        answer: 0,
        answerKnown: true,
        points: 10,
        explanation: 'Đơn vị chuẩn SI là m/s.',
        topic: 'Động học',
        level: 0,
        source: null,
        check: null,
      },
    ],
  });

  return {current: examA.id, exams: [examA, examB], prefs: [], trash: []};
}

try {
  const seed = buildSeedState();
  browser = await dependency('playwright-core').chromium.launch({
    headless: true,
    executablePath: chromePath(),
  });
  const context = await browser.newContext({viewport: {width: 1280, height: 720}});
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => { if (msg.type() === 'error') { consoleErrors.push(msg.text()); console.error('CONSOLE_ERR:', msg.text()); } });
  page.on('pageerror', err => { pageErrors.push(err.message); console.error('PAGE_ERR:', err.message); });

  const saved = await (await page.request.get(`${server.base}/api/kv?key=state`)).json();
  const write = await page.request.put(`${server.base}/api/kv`, {
    headers: {Origin: server.base, 'If-Match': String(saved.revision ?? 0)},
    data: {key: 'state', value: {version: 1, ...seed}},
  });
  assert.ok(write.ok(), `Seed state qua /api/kv thất bại: ${await write.text()}`);

  await page.goto(`${server.base}/?view=workspace`, {waitUntil: 'networkidle'});
  await page.locator('.paper .question').first().waitFor();

  // 1. Kiểm tra hiển thị đủ trạng thái nguồn trên từng câu
  const statusSummary = await page.evaluate(() => {
    const get = qid => {
      const box = document.querySelector(`[data-q-citations="${qid}"]`);
      const chip = box?.querySelector('.citation-chip');
      const empty = box?.querySelector('.source-link-empty');
      return {
        text: (chip || empty)?.textContent?.trim() || '',
        channel: chip?.dataset.sourceChannel || empty?.dataset.sourceStatus || '',
        basis: chip?.dataset.basis || '',
        page: chip?.dataset.page || '',
      };
    };
    return {
      ex: get('ui05-q-ex'),
      know: get('ui05-q-know'),
      sgk: get('ui05-q-sgk'),
      comm: get('ui05-q-comm'),
      yccd: get('ui05-q-yccd'),
      missing: get('ui05-q-missing'),
      empty: get('ui05-q-empty'),
    };
  });
  assert.equal(statusSummary.ex.channel, 'teacher');
  assert.equal(statusSummary.ex.basis, 'exercise');
  assert.match(statusSummary.ex.text, /Nguồn giáo viên.*Tr\. 2.*Bài tập mẫu 2/);
  assert.equal(statusSummary.know.channel, 'teacher');
  assert.equal(statusSummary.know.basis, 'knowledge');
  assert.match(statusSummary.know.text, /Nguồn giáo viên.*Tr\. 3.*Đoạn kiến thức/);
  assert.equal(statusSummary.sgk.channel, 'sgk');
  assert.match(statusSummary.sgk.text, /Bài SGK.*Bài 2/);
  assert.equal(statusSummary.comm.channel, 'community');
  assert.match(statusSummary.comm.text, /Đề cộng đồng/);
  assert.equal(statusSummary.yccd.channel, 'yccd');
  assert.match(statusSummary.yccd.text, /Chỉ mục YCCĐ/);
  assert.equal(statusSummary.missing.channel, 'missing');
  assert.match(statusSummary.missing.text, /Nguồn đã gỡ/);
  assert.equal(statusSummary.empty.channel, 'unattached');
  assert.match(statusSummary.empty.text, /Chưa gắn nguồn/);

  // 2. Bấm 1 lần vào câu từ Bài tập mẫu -> popover ghim có <mark>, Escape đóng & trả focus
  const exChip = page.locator('[data-q-citations="ui05-q-ex"] .citation-chip').first();
  await exChip.scrollIntoViewIfNeeded();
  await exChip.click();
  const pop = page.locator('.citation-popover');
  await pop.waitFor({state: 'visible', timeout: 3000});
  const exPopInfo = await pop.evaluate(el => ({
    status: el.querySelector('.citation-popover-status')?.textContent?.trim(),
    basis: el.querySelector('.citation-popover-basis')?.textContent?.trim(),
    ver: el.querySelector('.citation-popover-ver')?.textContent?.trim(),
    mark: el.querySelector('.citation-popover-body mark')?.textContent?.trim(),
    openText: el.querySelector('[data-action="citation-open-source"]')?.textContent?.trim(),
    hasChange: Boolean(el.querySelector('[data-action="citation-change-source"]')),
    hasDetach: Boolean(el.querySelector('[data-action="citation-detach-source"]')),
  }));
  assert.equal(exPopInfo.status, 'Nguồn giáo viên');
  assert.equal(exPopInfo.basis, 'Bài tập mẫu');
  assert.equal(exPopInfo.ver, 'Bản v1');
  assert.ok(exPopInfo.mark?.includes('AB = 5, AC = 7'), JSON.stringify(exPopInfo));
  assert.equal(exPopInfo.openText, 'Xem nguồn');
  assert.equal(exPopInfo.hasChange, true);
  assert.equal(exPopInfo.hasDetach, true);

  await page.keyboard.press('Escape');
  await pop.waitFor({state: 'hidden', timeout: 2000});
  const focusReturned = await page.evaluate(() => document.activeElement?.closest?.('[data-q-citations="ui05-q-ex"]') !== null);
  assert.equal(focusReturned, true, 'Escape phải trả focus về chip trích dẫn');

  // Mở thẳng sang tài liệu nguồn ở Trang 2 & tô sáng đúng đoạn Bài tập mẫu
  await exChip.click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  await pop.locator('[data-action="citation-open-source"]').click();
  await page.locator('#dialog[open] #citation-jump-target').waitFor({timeout: 5000});
  const exViewerInfo = await page.evaluate(() => {
    const dlg = document.querySelector('#dialog[open]');
    return {
      activePage: dlg?.querySelector('.source-jump-bar')?.dataset?.sourceActivePage,
      markText: dlg?.querySelector('#citation-jump-target')?.textContent?.trim(),
      metaText: dlg?.querySelector('.citation-viewer-meta')?.textContent?.trim(),
      hasChangeBtn: Boolean(dlg?.querySelector('[data-action="citation-change-source"]')),
      hasDetachBtn: Boolean(dlg?.querySelector('[data-action="citation-detach-source"]')),
    };
  });
  assert.equal(exViewerInfo.activePage, '2', 'Phải mở đúng Trang 2');
  assert.ok(exViewerInfo.markText?.includes('AB = 5, AC = 7'), JSON.stringify(exViewerInfo));
  assert.ok(exViewerInfo.metaText?.includes('Bài tập mẫu'), JSON.stringify(exViewerInfo));
  assert.equal(exViewerInfo.hasChangeBtn, true);
  assert.equal(exViewerInfo.hasDetachBtn, true);
  const shotExLight = path.join(artifacts, 'ui05-exercise-jump-light-1280.png');
  await page.screenshot({path: shotExLight});
  await page.evaluate(() => document.querySelector('#dialog')?.close());

  // 3. Chế độ Tối: bấm 1 lần câu từ Đoạn kiến thức -> chụp popover + nhảy đúng Trang 3
  await page.evaluate(() => {
    localStorage.setItem('mach-theme', 'dark');
    document.documentElement.dataset.theme = 'dark';
  });
  const knowChip = page.locator('[data-q-citations="ui05-q-know"] .citation-chip').first();
  await knowChip.scrollIntoViewIfNeeded();
  await knowChip.click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  const knowPopText = await pop.textContent();
  assert.ok(knowPopText?.includes('Đoạn kiến thức'), knowPopText);
  assert.ok(knowPopText?.includes('Định lí côsin'), knowPopText);
  const shotKnowPopDark = path.join(artifacts, 'ui05-knowledge-popover-dark-1280.png');
  await page.screenshot({path: shotKnowPopDark});

  await pop.locator('[data-action="citation-open-source"]').click();
  await page.locator('#dialog[open] #citation-jump-target').waitFor({timeout: 5000});
  const knowViewerInfo = await page.evaluate(() => {
    const dlg = document.querySelector('#dialog[open]');
    return {
      activePage: dlg?.querySelector('.source-jump-bar')?.dataset?.sourceActivePage,
      markText: dlg?.querySelector('#citation-jump-target')?.textContent?.trim(),
      metaText: dlg?.querySelector('.citation-viewer-meta')?.textContent?.trim(),
    };
  });
  assert.equal(knowViewerInfo.activePage, '3', 'Phải nhảy đúng Trang 3');
  assert.ok(knowViewerInfo.markText?.includes('Định lí côsin'), JSON.stringify(knowViewerInfo));
  assert.ok(knowViewerInfo.metaText?.includes('Đoạn kiến thức'), JSON.stringify(knowViewerInfo));
  const shotKnowJumpDark = path.join(artifacts, 'ui05-knowledge-jump-dark-1280.png');
  await page.screenshot({path: shotKnowJumpDark});
  await page.evaluate(() => document.querySelector('#dialog')?.close());

  // 4. Câu có nguồn đã gỡ (missing): mở ra có đường tiếp tục rõ ràng, không crash
  const missingChip = page.locator('[data-q-citations="ui05-q-missing"] .citation-chip').first();
  await missingChip.scrollIntoViewIfNeeded();
  await missingChip.click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  await pop.locator('[data-action="citation-open-source"]').click();
  await page.locator('#dialog[open] [data-citation-status="source_missing"]').waitFor({timeout: 3000});
  const recoveryBtns = await page.evaluate(() => ({
    change: Boolean(document.querySelector('#dialog[open] [data-action="citation-change-source"]')),
    sgk: Boolean(document.querySelector('#dialog[open] [data-action="lesson-sources"]')),
    imp: Boolean(document.querySelector('#dialog[open] [data-action="import-doc"]')),
    detach: Boolean(document.querySelector('#dialog[open] [data-action="citation-detach-source"]')),
  }));
  assert.deepEqual(recoveryBtns, {change: true, sgk: true, imp: true, detach: true});
  await page.evaluate(() => document.querySelector('#dialog')?.close());

  // 5. Đổi nguồn và Bỏ nguồn của câu (ui05-q-comm)
  const commChip = page.locator('[data-q-citations="ui05-q-comm"] .citation-chip').first();
  await commChip.scrollIntoViewIfNeeded();
  await commChip.click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  await pop.locator('[data-action="citation-change-source"]').click();
  const changeForm = page.locator('#dialog[open] #quick-attach-source-form');
  await changeForm.waitFor({timeout: 3000});
  await changeForm.locator('select[name="docId"]').selectOption('ui05-doc-sgk');
  await changeForm.locator('input[name="page"]').fill('2');
  await changeForm.locator('input[name="location"]').fill('Bài 2 · Tập hợp');
  await changeForm.locator('textarea[name="quote"]').fill('các phép toán giao, hợp, hiệu');
  await changeForm.locator('button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('[data-q-citations="ui05-q-comm"] .citation-chip')?.dataset.sourceChannel === 'sgk');

  await page.locator('[data-q-citations="ui05-q-comm"] .citation-chip').first().click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  await pop.locator('[data-action="citation-detach-source"]').click();
  await page.locator('[data-q-citations="ui05-q-comm"] .source-link-empty').waitFor({timeout: 3000});

  // 6. Hỏi quyền trước khi gửi nguồn trên Đề A -> chuyển sang Đề B kiểm tra cô lập tuyệt đối
  await page.evaluate(() => {
    localStorage.setItem('mach-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });
  const aiOpen = await page.locator('aside.assistant.open').count();
  if (!aiOpen) await page.locator('[data-action="toggle-ai"]').first().click();
  const permBarA = page.locator('[data-source-permission-bar][data-exam-id="ui05-exam-a"]');
  await permBarA.waitFor({timeout: 3000});
  assert.equal(await permBarA.getAttribute('data-consent'), '0', 'Đề A ban đầu chưa cấp quyền gửi nguồn');

  await permBarA.locator('[data-action="ask-source-consent"]').click();
  await page.locator('#dialog[open] [data-source-consent-dialog][data-exam-id="ui05-exam-a"]').waitFor({timeout: 3000});
  await page.locator('#dialog[open] [data-action="confirm-source-consent"]').click();
  await page.waitForFunction(() => document.querySelector('[data-source-permission-bar][data-exam-id="ui05-exam-a"]')?.dataset.consent === '1');

  // Mở popover trên đề A rồi chuyển sang đề B -> popover phải tự đóng và đề B KHÔNG mang quyền/nguồn đề A
  await exChip.scrollIntoViewIfNeeded();
  await exChip.click();
  await pop.waitFor({state: 'visible', timeout: 3000});
  await page.locator('header.top [data-action="library"]').dispatchEvent('click');
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui05-exam-b"]').waitFor({timeout: 4000});
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui05-exam-b"]').click();
  await page.locator('[data-q-citations="ui05-qb-1"]').waitFor({timeout: 4000});

  assert.equal(await pop.isHidden(), true, 'Chuyển sang đề B phải đóng popover trích dẫn của đề A');
  const isolationB = await page.evaluate(() => ({
    chips: document.querySelectorAll('.assistant-sources .source-chip').length,
    strictChecked: Boolean(document.querySelector('#toggle-strict-teacher-only')?.checked),
    customChecked: Boolean(document.querySelector('#toggle-custom-source')?.checked),
    hasGrantedConsent: Boolean(document.querySelector('[data-source-permission-bar][data-consent="1"]')),
    hintExamId: document.querySelector('[data-missing-source-hint]')?.dataset?.examId || '',
  }));
  assert.deepEqual(isolationB, {
    chips: 0,
    strictChecked: false,
    customChecked: false,
    hasGrantedConsent: false,
    hintExamId: 'ui05-exam-b',
  }, 'Đề B tuyệt đối không được mang quyền hay nguồn của Đề A');

  // Mở modal 4 kênh trên đề B xác nhận #source-send-consent cũng chưa tick
  await page.locator('[data-ux-action="attach"]').first().click();
  await page.locator('.ux-attach-menu [data-action="assistant-sources"]').click();
  await page.locator('#dialog[open] #assistant-source-form[data-exam-id="ui05-exam-b"]').waitFor({timeout: 3000});
  const modalConsentB = await page.evaluate(() => ({
    sendConsent: Boolean(document.querySelector('#assistant-source-form #source-send-consent')?.checked),
    strict: Boolean(document.querySelector('#assistant-source-form [name="strictTeacherOnly"]')?.checked),
  }));
  assert.deepEqual(modalConsentB, {sendConsent: false, strict: false});
  await page.evaluate(() => document.querySelector('#dialog')?.close());

  // 7. Trên Đề B (thiếu nguồn): bật Khóa nguồn -> hiện ngay hướng dẫn tiếp tục -> bấm Tiếp tục không khóa nguồn
  const disclosureB = page.locator('details.assistant-source-disclosure');
  if (await disclosureB.count() && !(await disclosureB.evaluate(el => el.open))) {
    await disclosureB.locator('summary').click();
  }
  await page.locator('#toggle-strict-teacher-only').check();
  const missingGuide = page.locator('[data-missing-source-guide][data-exam-id="ui05-exam-b"]');
  await missingGuide.waitFor({state: 'visible', timeout: 3000});
  await missingGuide.locator('[data-action="continue-without-source-lock"]').click();
  await page.waitForFunction(() => !document.querySelector('#toggle-strict-teacher-only')?.checked);

  // 8. Kiểm tra responsive popover 1440 / 768 / 390 (quay lại đề A)
  await page.locator('header.top [data-action="library"]').dispatchEvent('click');
  await page.locator('#dialog[open] [data-action="open-exam"][data-id="ui05-exam-a"]').click();
  await page.locator('[data-q-citations="ui05-q-ex"] .citation-chip').first().waitFor({timeout: 4000});
  for (const [w, h] of [[1440, 900], [768, 720], [390, 844]]) {
    await page.setViewportSize({width: w, height: h});
    const chip = page.locator('[data-q-citations="ui05-q-ex"] .citation-chip').first();
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await pop.waitFor({state: 'visible', timeout: 3000});
    const box = await pop.evaluate(el => {
      const r = el.getBoundingClientRect();
      return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight};
    });
    assert.ok(box.left >= 0 && box.right <= box.vw + 1, `Popover tràn ngang ở ${w}x${h}: ${JSON.stringify(box)}`);
    assert.ok(box.top >= 0 && box.bottom <= box.vh + 1, `Popover tràn dọc ở ${w}x${h}: ${JSON.stringify(box)}`);
    await page.keyboard.press('Escape');
    await pop.waitFor({state: 'hidden', timeout: 2000});
  }

  assert.deepEqual(consoleErrors, [], `Không được có consoleError: ${consoleErrors.join('; ')}`);
  assert.deepEqual(pageErrors, [], `Không được có pageError: ${pageErrors.join('; ')}`);

  console.log('UI05 PASS:', JSON.stringify({
    statuses: Object.keys(statusSummary).length,
    exViewerInfo,
    knowViewerInfo,
    isolationB,
    screenshots: [shotExLight, shotKnowPopDark, shotKnowJumpDark],
  }));
} finally {
  await browser?.close();
  server.stop();
}
