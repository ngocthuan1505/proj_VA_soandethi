// Kiểm tra nội dung mã, không phụ thuộc khoảng trắng do formatter.
const hasSource = (source, fragment) => source.replace(/\s+/g, '').includes(fragment.replace(/\s+/g, ''));
import test from 'node:test';
import {revealExportControl} from './export-controls.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {hasValidAudioMagicBytes} from '../assets/ui/reference.js';
import {mergeExamChanges} from '../assets/ui/storage.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createTinyWavBuffer() {
  const buf = Buffer.alloc(52);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(44, 4);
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
  buf.writeUInt32LE(8, 40);
  buf.fill(0x80, 44, 52);
  return buf;
}

test('Round 5 unit: hasValidAudioMagicBytes kiểm chuẩn RIFF/WAVE và ID3/MPEG, chặn tệp giả mạo', () => {
  const wav = createTinyWavBuffer();
  const mp3Id3 = Uint8Array.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const mp3Sync = Uint8Array.from([0xff, 0xfb, 0x90, 0x64]);
  const mp3BadLayer = Uint8Array.from([0xff, 0xe0, 0x00, 0x00]);
  const fakeExe = Buffer.from('MZ\x90\x00This program cannot be run in DOS mode');
  const fakeAscii = Buffer.from('Day la van ban gia lam mp3');

  assert.equal(hasValidAudioMagicBytes(wav, 'listening.wav'), true);
  assert.equal(hasValidAudioMagicBytes(wav, 'audio/wav'), true);
  assert.equal(hasValidAudioMagicBytes(wav, 'audio/x-wav'), true);
  assert.equal(hasValidAudioMagicBytes(mp3Id3, 'listening.mp3'), true);
  assert.equal(hasValidAudioMagicBytes(mp3Sync, 'audio/mpeg'), true);

  assert.equal(hasValidAudioMagicBytes(fakeAscii, 'fake.mp3'), false);
  assert.equal(hasValidAudioMagicBytes(fakeExe, 'fake.wav'), false);
  assert.equal(hasValidAudioMagicBytes(wav.subarray(0, 8), 'short.wav'), false);
  assert.equal(hasValidAudioMagicBytes(mp3BadLayer, 'bad.mp3'), false);
  assert.equal(hasValidAudioMagicBytes(mp3Id3, 'wrong_ext.wav'), false);
  assert.equal(hasValidAudioMagicBytes(wav, 'wrong_ext.mp3'), false);
  assert.equal(hasValidAudioMagicBytes(wav, 'audio.ogg'), false);
});

test('Round 5 unit: mergeExamChanges báo xung đột khi cửa sổ khác xóa câu đang sửa (HTTP 409) và giữ sửa độc lập', () => {
  const q1 = {id: 'q1', v: 1, type: 'mcq', stem: 'Câu 1 gốc', options: ['1', '2', '3', '4'], answer: 0, answerKnown: true};
  const q2 = {id: 'q2', v: 1, type: 'mcq', stem: 'Câu 2 gốc', options: ['A', 'B', 'C', 'D'], answer: 1, answerKnown: true};
  const q3 = {id: 'q3', v: 1, type: 'mcq', stem: 'Câu 3 gốc', options: ['X', 'Y', 'Z', 'W'], answer: 2, answerKnown: true};
  const baseExam = {id: 'ex1', title: 'Đề chuẩn', revision: 1, questions: [q1, q2, q3], docs: []};

  // Tab A xóa q2, Tab B đang sửa q2 -> phải báo xung đột thay vì âm thầm mất nội dung Tab B
  const savedDeletedQ2 = {id: 'ex1', title: 'Đề chuẩn', revision: 2, questions: [q1, q3], docs: []};
  const editedModifiedQ2 = {
    id: 'ex1',
    title: 'Đề chuẩn',
    revision: 1,
    questions: [q1, {...q2, v: 2, stem: 'Câu 2 đã sửa ở Tab B'}, q3],
    docs: [],
  };
  assert.throws(
    () => mergeExamChanges(baseExam, savedDeletedQ2, editedModifiedQ2),
    err =>
      Array.isArray(err.conflictQuestions) &&
      err.conflictQuestions.length === 1 &&
      err.conflictQuestions[0].id === 'q2' &&
      err.conflictQuestions[0].deletedInOther === true &&
      err.message.includes('đã bị xóa ở cửa sổ khác') &&
      err.message.includes('Lưu bản này thành đề riêng'),
  );

  // Tab A xóa q2, Tab B không đụng q2 mà sửa q3 -> giữ xóa q2 và giữ sửa q3
  const editedUntouchedQ2 = {
    id: 'ex1',
    title: 'Đề chuẩn',
    revision: 1,
    questions: [q1, q2, {...q3, v: 2, stem: 'Câu 3 Tab B'}],
    docs: [],
  };
  const merged = mergeExamChanges(baseExam, savedDeletedQ2, editedUntouchedQ2);
  assert.deepEqual(
    merged.questions.map(q => q.id),
    ['q1', 'q3'],
  );
  assert.equal(merged.questions[1].stem, 'Câu 3 Tab B');
});

test('Round 5 unit: giữ ngân sách !important và quy tắc CSS cho toast 409 & nút mobile', () => {
  const countImp = rel => (fs.readFileSync(path.join(ROOT, rel), 'utf8').match(/!important/g) || []).length;
  const total = countImp('assets/tokens.css') + countImp('assets/layout.css') + countImp('assets/paper.css');
  assert.ok(total < 30, `Tổng !important phải < 30 (hiện ${total})`);
  assert.equal(countImp('assets/notebook.css'), 0);
  assert.equal(countImp('assets/dark-surfaces.css'), 0);
  assert.equal(countImp('assets/ui/home.js'), 0);
  assert.equal((fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/usability\.css/g) || []).length, 0);

  const layoutCss = fs.readFileSync(path.join(ROOT, 'assets/layout.css'), 'utf8');
  assert.ok(hasSource(layoutCss, '[data-save-warning]:not([hidden])) #toast'));
  assert.ok(hasSource(layoutCss, '.export-formats > button'));
  assert.ok(hasSource(layoutCss, 'min-height: 38px'));
});

test('Round 5 E2E (Chrome + FastAPI): nhóm passageId, OMR kèm variant, chặn fake audio & dọn backup, dblclick Bộ Word, #toast không đè 409 & nút mobile >= 38px', async () => {
  const dataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mach-round5-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const examId = '77777777-7777-4777-8777-777777777701';
    const q1Id = '88888888-8888-4888-8888-888888888801';
    const q2Id = '88888888-8888-4888-8888-888888888802';
    const q3Id = '88888888-8888-4888-8888-888888888803';
    const q4Id = '88888888-8888-4888-8888-888888888804';
    const makeQ = (id, stem, ans) => ({
      id,
      v: 1,
      type: 'mcq',
      stem,
      options: ['Đáp án đúng', 'Nhiễu B', 'Nhiễu C', 'Nhiễu D'],
      answer: ans,
      answerKnown: true,
      explanation: 'Lời giải chuẩn.',
      topic: 'Đọc hiểu & Ngữ pháp',
      level: 0,
      points: 2.5,
      approval: {status: 'approved', version: 1, at: Date.now()},
    });
    const seedExam = {
      id: examId,
      revision: 1,
      title: 'Đề kiểm thử Vòng 5',
      subject: 'Tiếng Anh',
      grade: '12',
      minutes: 45,
      school: 'TRƯỜNG THPT MẪU',
      department: 'SỞ GD&ĐT MẪU',
      workflowStatus: 'draft',
      instructions: 'Chọn đáp án đúng nhất.',
      sample: false,
      matrixConfirmed: true,
      matrix: [{topic: 'Đọc hiểu & Ngữ pháp', targets: [4, 0, 0, 0], points: 2.5}],
      docs: [],
      passages: [],
      questions: [
        makeQ(q1Id, 'Question 1: What is the main idea?', 0),
        makeQ(q2Id, 'Question 2: Which detail is true?', 1),
        makeQ(q3Id, 'Question 3: Stand-alone item A?', 2),
        makeQ(q4Id, 'Question 4: Stand-alone item B?', 3),
      ],
      quote: {versions: []},
      data: [],
      chat: [],
      history: [],
      undo: [],
      redo: [],
      appliedPrefs: [],
    };
    const putRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: examId, exams: [seedExam], prefs: []}}),
    });
    assert.ok(putRes.ok);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({viewport: {width: 1280, height: 720}, acceptDownloads: true});
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.locator('.paper-scroll .paper .question').first().waitFor();
    await page.locator('.view-tab[data-action="view-teacher"]').click();
    await page.waitForFunction(() => document.body.classList.contains('view-teacher'));

    // 1. Nhóm câu theo đoạn ngữ liệu qua #q-meta-form: tạo ở Q1, gắn Q2 vào cùng nhóm, sửa đồng bộ & thử gỡ Q3
    await page.locator(`[data-q="${q1Id}"] [data-action="question-meta"]`).click();
    await page.locator('#dialog[open] #q-meta-form .q-passage-details summary').click();
    await page.locator('#q-meta-form input[name="passageTitle"]').fill('Đoạn đọc hiểu 1');
    await page.locator('#q-meta-form textarea[name="passageText"]').fill('Nội dung bài đọc số 1.');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();

    const stateAfterP1 = await (await fetch(`${base}/api/kv?key=state`)).json();
    const pid = stateAfterP1.value.exams[0].questions[0].passageId;
    assert.ok(pid && pid.startsWith('p-'), `Phải sinh passageId ổn định, nhận: ${pid}`);

    await page.locator(`[data-q="${q2Id}"] [data-action="question-meta"]`).click();
    await page.locator('#dialog[open] #q-meta-form .q-passage-details summary').click();
    await page.locator('#q-meta-form select[name="passageGroup"]').selectOption(pid);
    assert.equal(await page.locator('#q-meta-form input[name="passageTitle"]').inputValue(), 'Đoạn đọc hiểu 1');
    assert.equal(await page.locator('#q-meta-form textarea[name="passageText"]').inputValue(), 'Nội dung bài đọc số 1.');
    await page.locator('#q-meta-form textarea[name="passageText"]').fill('Nội dung bài đọc đã đồng bộ.');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();

    // Gắn Q3 rồi xóa trắng để kiểm gỡ nhóm chỉ gỡ Q3, giữ Q1+Q2
    await page.locator(`[data-q="${q3Id}"] [data-action="question-meta"]`).click();
    await page.locator('#dialog[open] #q-meta-form .q-passage-details summary').click();
    await page.locator('#q-meta-form select[name="passageGroup"]').selectOption(pid);
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator(`[data-q="${q3Id}"] [data-action="question-meta"]`).click();
    await page.locator('#q-meta-form input[name="passageTitle"]').fill('');
    await page.locator('#q-meta-form textarea[name="passageText"]').fill('');
    await page.locator('#q-meta-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();

    const stateAfterP3 = await (await fetch(`${base}/api/kv?key=state`)).json();
    const qsP = stateAfterP3.value.exams[0].questions;
    assert.equal(qsP[0].passageId, pid);
    assert.equal(qsP[1].passageId, pid);
    assert.equal(qsP[0].passageText, 'Nội dung bài đọc đã đồng bộ.');
    assert.equal(qsP[1].passageText, 'Nội dung bài đọc đã đồng bộ.');
    assert.equal(qsP[2].passageId, undefined, 'Xóa trắng phải gỡ passageId khỏi Q3');

    // 2. Chặn Audio giả (.exe đổi tên .wav), chấp nhận .wav hợp lệ & backup() làm sạch rác lịch sử
    await page.locator(`[data-q="${q1Id}"] .stem-editor`).click();
    await page.locator('[data-action="menu"][data-menu="insert"]').first().click();
    await page.locator('.document-menu [data-action="insert-audio"]').click();
    await page.locator('#dialog[open] #audio-attach-form input[name="audioFile"]').setInputFiles({
      name: 'fake_exe.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('MZ\x90\x00NotARealWaveFileAtAll'),
    });
    await page.locator('#audio-attach-form button[type="submit"]').click();
    await page.locator('#dialog [data-dialog-feedback]').waitFor({state: 'visible'});
    assert.match(await page.locator('#dialog [data-dialog-feedback]').textContent(), /hỏng|không đúng định dạng/i);
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('dialog')?.open)), true);

    await page.locator('#audio-attach-form input[name="audioFile"]').setInputFiles({
      name: 'listening_part1.wav',
      mimeType: 'audio/wav',
      buffer: createTinyWavBuffer(),
    });
    await page.locator('#audio-attach-form input[name="title"]').fill('Audio Part 1');
    await page.locator('#audio-attach-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator(`[data-q="${q1Id}"] .question-audio-card`).waitFor({state: 'visible'});
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();

    // Bơm rác lịch sử có fileId giả dạng data:audio/wav (kiểm cổng PUT /api/kv khi ghép BE trả 400, và giả lập dữ liệu legacy trước nâng cấp qua GET mock)
    const curStateRes = await (await fetch(`${base}/api/kv?key=state`)).json();
    const curStateVal = curStateRes.value;
    const validAudioId = curStateVal.exams[0].questions[0].audio.fileId;
    const beHasKvAudioGuard = fs
      .readFileSync(path.join(ROOT, 'backend/src/mach_backend/local_workspace.py'), 'utf8')
      .includes('_has_valid_audio_magic');
    const filePut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'file:aud-probe-reject', value: 'data:audio/wav;base64,RkFLRUFVRElP'}),
    });
    assert.equal(filePut.status, beHasKvAudioGuard ? 400 : 200);

    const legacyCorruptRoute = async route => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'GET' && url.searchParams.get('key') === 'file:aud-corrupt-old') {
        await route.fulfill({
          status: 200,
          json: {value: 'data:audio/wav;base64,RkFLRUFVRElP', revision: 1},
        });
        return;
      }
      await route.continue();
    };
    await page.route('**/api/kv**', legacyCorruptRoute);

    const stForHist = await (await fetch(`${base}/api/kv?key=state`)).json();
    stForHist.value.exams[0].history.push({
      id: 'hist-poison',
      label: 'Mốc cũ có audio rác',
      at: Date.now() - 5000,
      revision: 1,
      state: {
        questions: [
          {
            id: q1Id,
            stem: 'Old stem',
            audio: {fileId: 'aud-corrupt-old', filename: 'fake.wav', mimeType: 'audio/wav', maxPlays: 2},
          },
        ],
        data: [],
        quote: {versions: []},
      },
    });
    const histPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json', 'If-Match': String(stForHist.revision)},
      body: JSON.stringify({key: 'state', value: stForHist.value}),
    });
    assert.ok(histPut.ok);
    await page.reload({waitUntil: 'networkidle'});
    await page.locator('.paper-scroll .paper .question').first().waitFor();

    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await revealExportControl(page, '#dialog [data-action="backup-local"]');
    await page.locator('#dialog[open] [data-action="backup-local"]').waitFor();
    const [backupDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#dialog [data-action="backup-local"]').click(),
    ]);
    await page.unroute('**/api/kv**', legacyCorruptRoute);
    const backupJson = JSON.parse(fs.readFileSync(await backupDownload.path(), 'utf8'));
    assert.equal(backupJson.files['aud-corrupt-old'], undefined, 'backup() phải loại bỏ blob audio lịch sử bị hỏng');
    assert.ok(backupJson.files[validAudioId], 'backup() phải giữ nguyên tệp .wav hợp lệ');
    assert.equal(backupJson.state.exams[0].history.at(-1).state.questions[0].audio, undefined, 'Phải gỡ tham chiếu audio hỏng khỏi history');
    const previewBackupRes = await fetch(`${base}/api/workspace/restore/preview`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify(backupJson),
    });
    assert.equal(previewBackupRes.status, 200, 'Bản sao sau làm sạch phải qua previewRestore 200 trên FastAPI thật');

    // 3. OMR sheet gửi đúng cấu hình trộn `variant` (Mã đề 102, offset=1) cho cả GV & HS
    const omrCalls = [];
    await page.route('**/api/exports/omr-sheet', async route => {
      const body = route.request().postDataJSON();
      omrCalls.push(body);
      await route.fulfill({
        status: 200,
        json: {
          name: `Phieu_OMR_${body.variantCode}.html`,
          downloadUrl: `/api/exports/Phieu_OMR_${body.variantCode}.html`,
          html: `<!doctype html><html><body><div>Mã đề ${body.variantCode}</div></body></html>`,
        },
      });
    });
    let packDelayCalls = 0;
    await page.route('**/api/save-export', async route => {
      packDelayCalls += 1;
      await new Promise(r => setTimeout(r, 350));
      await route.fulfill({
        status: 200,
        json: {
          filename: 'BoMa_r5_test.zip',
          bytes: 4096,
          url: '/api/exports/BoMa_r5_test.zip',
        },
      });
    });

    await page.locator('#export-variants summary').click();
    await page.locator('#export-variants [data-action="variant-select-all"]').click();
    await page.locator('#export-shuffle-options').check();
    await page.locator('#export-variant-code').selectOption('1');
    await page.evaluate(() => {
      window.open = () => ({document: {open() {}, write() {}, close() {}}});
    });
    if (await page.locator('#dialog #export-omr-disclosure:not([open]) > summary').count()) {
      await page.locator('#dialog #export-omr-disclosure > summary').click();
    }
    await page.locator('[data-action="export-omr-teacher"]').click();
    await page.waitForFunction(() => true);
    await page.locator('[data-action="export-omr-student"]').click();
    await page.waitForTimeout(100);
    assert.equal(omrCalls.length, 2);
    assert.equal(omrCalls[0].teacher, true);
    assert.equal(omrCalls[0].variantCode, '102');
    assert.equal(omrCalls[0].variant?.offset, 1);
    assert.equal(omrCalls[0].variant?.shuffleOptions, true);
    assert.equal(omrCalls[0].variant?.questionIds?.length, 4);
    assert.equal(omrCalls[1].teacher, false);
    assert.equal(omrCalls[1].variantCode, '102');
    assert.equal(omrCalls[1].variant?.offset, 1);
    assert.equal(omrCalls[1].exam.questions[0].passageId, pid, 'redactExamForStudent phải giữ passageId');
    assert.equal(omrCalls[1].exam.questions[0].answer, null);

    // 4. Bấm đúp Bộ Word (`export-pack`) giữ modal không đóng qua backdrop khi đang `.busy`
    const packWordBtn = page.locator('[data-action="export-pack"][data-format="docx"]');
    await packWordBtn.dblclick();
    await page.locator('#dialog .busy').waitFor({state: 'visible'});
    await page.evaluate(() => {
      const dlg = document.getElementById('dialog');
      dlg?.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: 5, clientY: 5}));
    });
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('dialog')?.open)), true, 'Click backdrop khi .busy không được đóng mất hộp thoại xuất');
    await page.locator('#dialog .saved-export-link').waitFor({state: 'visible', timeout: 5000});
    assert.equal(packDelayCalls, 1, 'Bấm đúp Bộ Word chỉ được gửi 1 request tạo gói');

    // 5. Mobile 390x844: nút trong Xuất đề & Gắn Audio >= 38px và modal Xuất đề không tràn ngang
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('.menubar [data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="export"]').click();
    await page.locator('#dialog[open] #export-variants summary').click();
    const exportMobileCheck = await page.evaluate(() => {
      const body = document.querySelector('#dialog .modal-body');
      const btns = [...document.querySelectorAll('#dialog .export-formats button, #dialog #export-variants button')].filter(b => b.offsetParent !== null);
      return {
        bodyScrollWidth: body?.scrollWidth || 0,
        bodyClientWidth: body?.clientWidth || 0,
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        smallBtns: btns
          .map(b => ({action: b.dataset.action || '', text: b.textContent.trim(), h: b.getBoundingClientRect().height}))
          .filter(b => b.h < 38),
      };
    });
    assert.equal(exportMobileCheck.smallBtns.length, 0, `Mọi nút trong modal Xuất đề 390px phải >= 38px: ${JSON.stringify(exportMobileCheck.smallBtns)}`);
    assert.ok(
      exportMobileCheck.bodyScrollWidth <= exportMobileCheck.bodyClientWidth + 1,
      `Modal Xuất đề 390px không được tràn ngang: ${JSON.stringify(exportMobileCheck)}`,
    );
    assert.ok(
      exportMobileCheck.docScrollWidth <= exportMobileCheck.innerWidth + 1,
      `Tài liệu 390px không được tràn ngang: ${JSON.stringify(exportMobileCheck)}`,
    );
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    const audioBtn = page.locator(`[data-q="${q1Id}"] [data-action="insert-audio"]`);
    await audioBtn.scrollIntoViewIfNeeded();
    await audioBtn.click();
    await page.locator('#dialog[open] #audio-attach-form .modal-foot button').first().waitFor();
    const minAudioBtnHeight = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('#dialog #audio-attach-form .modal-foot button')];
      return btns.reduce((min, b) => Math.min(min, b.getBoundingClientRect().height), 999);
    });
    assert.ok(minAudioBtnHeight >= 38, `Nút trong Gắn Audio 390px phải >= 38px (min=${minAudioBtnHeight}px)`);
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.setViewportSize({width: 1280, height: 720});

    // 6. #toast không đè lên banner cảnh báo 409 [data-save-warning]
    await page.route('**/api/kv', async route => {
      if (route.request().method() === 'PUT') {
        await route.fulfill({
          status: 409,
          json: {error: 'Có bản mới ở cửa sổ khác.', code: 'stale_snapshot'},
        });
        return;
      }
      await route.continue();
    });
    await page.locator('.view-tab[data-action="view-teacher"]').click();
    await page.waitForFunction(() => document.body.classList.contains('view-teacher'));
    await page.locator(`[data-q="${q4Id}"] .q-approve-btn`).click();
    await page.locator('.main-footer > [data-save-warning]:not([hidden])').waitFor({state: 'visible'});
    await page.keyboard.press('Control+s');
    await page.locator('#toast.show').waitFor({state: 'visible'});
    const overlapCheck = await page.evaluate(() => {
      const toast = document.getElementById('toast').getBoundingClientRect();
      const warn = document.querySelector('.main-footer > [data-save-warning]').getBoundingClientRect();
      return {toastBottom: toast.bottom, warnTop: warn.top};
    });
    assert.ok(
      overlapCheck.toastBottom <= overlapCheck.warnTop + 1,
      `#toast không được đè lên [data-save-warning]: toastBottom=${overlapCheck.toastBottom}, warnTop=${overlapCheck.warnTop}`,
    );

    assert.deepEqual(pageErrors, [], `Không được có lỗi JS runtime: ${pageErrors.join('; ')}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      await fs.promises.rm(dataDir, {recursive: true, force: true});
    }
  }
});
