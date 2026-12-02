import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {documentPlain} from '../rich-document.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const PYTHON_EXE = path.join(root, 'backend', '.venv', 'Scripts', 'python.exe');

function stopProcess(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    proc.once('exit', done);
    if (process.platform === 'win32' && proc.pid) {
      try {
        execFileSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
      } catch {}
    } else {
      try { proc.kill('SIGKILL'); } catch {}
    }
    setTimeout(done, 1500);
  });
}

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-ui04-'));
const port = 44500 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const pythonBin = fs.existsSync(PYTHON_EXE) ? PYTHON_EXE : 'python';
const server = spawn(
  pythonBin,
  ['-m', 'uvicorn', 'mach_backend.local_workspace:app', '--app-dir', path.join(root, 'backend', 'src'), '--host', '127.0.0.1', '--port', String(port)],
  {
    cwd: root,
    env: {
      ...process.env,
      MACH_DATA_DIR: dataDir,
      PYTHONPATH: [path.join(root, 'backend', 'src'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
      NO_PROXY: '127.0.0.1,localhost',
      PYTHONIOENCODING: 'utf-8',
    },
    stdio: 'ignore',
    windowsHide: true,
  },
);

let browser;
try {
  let up = false;
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${base}/api/status`)).ok) { up = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(up, 'Backend không khởi động trong thời gian chờ');

  const examId = 'exam-ui04-flow';
  const ids = {
    essay1: 'aaaa1111-1111-4111-8111-111111111111',
    essay2: 'aaaa2222-2222-4222-8222-222222222222',
    emptyFree: 'aaaa3333-3333-4333-8333-333333333333',
    emptyRef: 'aaaa4444-4444-4444-8444-444444444444',
    shortKeep: 'aaaa5555-5555-4555-8555-555555555555',
    mcqCompact: 'aaaa6666-6666-4666-8666-666666666666',
  };

  const essay2RichDoc = {
    type: 'doc',
    content: [
      {type: 'paragraph', content: [{type: 'text', text: 'Bài tự luận 2 kèm bảng'}]},
      {
        type: 'table',
        content: [
          {type: 'tableRow', content: [{type: 'tableHeader', content: [{type: 'paragraph', content: [{type: 'text', text: 'Cột A'}]}]}, {type: 'tableHeader', content: [{type: 'paragraph', content: [{type: 'text', text: 'Cột B'}]}]}]},
          {type: 'tableRow', content: [{type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '1'}]}]}, {type: 'tableCell', content: [{type: 'paragraph', content: [{type: 'text', text: '2'}]}]}]},
        ],
      },
    ],
  };

  const docId = 'doc-ui04-1';
  const seedExam = {
    id: examId,
    revision: 1,
    title: 'Đề kiểm thử UI04 điều hướng và hoàn tác biên câu',
    subject: 'Toán',
    grade: '10',
    minutes: 45,
    school: 'TRƯỜNG THPT MẪU',
    department: 'SỞ GD&ĐT MẪU',
    workflowStatus: 'draft',
    instructions: 'Đọc kỹ yêu cầu.',
    sample: false,
    matrixConfirmed: true,
    matrix: [],
    docs: [{id: docId, name: 'Nguồn tham khảo UI04', kind: 'text', version: 1, text: 'Dữ kiện mẫu bảo vệ.', pages: [{number: 1, text: 'Dữ kiện mẫu bảo vệ.'}]}],
    questions: [
      {
        id: ids.essay1,
        v: 1,
        type: 'essay',
        stem: 'Bài tự luận 1 chứa $\\frac{a}{b}$',
        richDoc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {type: 'text', text: 'Bài tự luận 1 chứa '},
                {type: 'mathInline', attrs: {latex: '\\frac{a}{b}', display: false}},
              ],
            },
          ],
        },
        options: [],
        answer: null,
        answerKnown: false,
        explanation: 'Lời giải bài 1.',
        topic: 'Đại số',
        level: 0,
      },
      {
        id: ids.essay2,
        v: 1,
        type: 'essay',
        stem: documentPlain(essay2RichDoc),
        richDoc: essay2RichDoc,
        options: [],
        answer: null,
        answerKnown: false,
        explanation: 'Lời giải bài 2.',
        topic: 'Đại số',
        level: 0,
      },
      {
        id: ids.emptyFree,
        v: 1,
        type: 'essay',
        stem: '',
        options: [],
        answer: null,
        answerKnown: false,
        explanation: '',
        topic: 'Đại số',
        level: 0,
      },
      {
        id: ids.emptyRef,
        v: 1,
        type: 'essay',
        stem: '',
        options: [],
        answer: null,
        answerKnown: false,
        explanation: '',
        source: {docId, page: 1, location: 'Trang 1'},
        dataRefs: ['table:1'],
        evidence: [{sourceId: docId, quote: 'Dữ kiện mẫu bảo vệ.'}],
        topic: 'Đại số',
        level: 0,
      },
      {
        id: ids.shortKeep,
        v: 1,
        type: 'short',
        stem: '',
        options: [],
        answer: null,
        answerText: '$\\frac{1}{2}$',
        answerKnown: true,
        explanation: '',
        solutionSteps: ['Bước 1: Giữ đáp án $\\frac{1}{2}$'],
        topic: 'Đại số',
        level: 0,
      },
      {
        id: ids.mcqCompact,
        v: 1,
        type: 'mcq',
        stem: 'Câu trắc nghiệm cuối để thử Delete đối xứng.',
        options: ['A', 'B', 'C', 'D'],
        answer: 0,
        answerKnown: true,
        explanation: '',
        topic: 'Đại số',
        level: 0,
      },
    ],
    quote: {versions: []},
    data: [],
    chat: [],
    history: [],
    undo: [],
    redo: [],
    appliedPrefs: [],
  };

  const kvPut = await fetch(`${base}/api/kv`, {
    method: 'PUT',
    headers: {Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'state', value: {version: 1, current: examId, exams: [seedExam], prefs: []}}),
  });
  assert.ok(kvPut.ok);

  browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(base, {waitUntil: 'networkidle'});
  await page.locator('.paper-scroll .paper').waitFor();
  assert.equal(await page.locator('.paper .question').count(), 6);

  // 1. Câu trả lời ngắn có answerText + solutionSteps KHÔNG bị coi là câu rỗng (isQuestionEmpty = false) -> Backspace không xóa
  const shortStem = page.locator(`#q-${ids.shortKeep} .stem-editor .ProseMirror`);
  await shortStem.scrollIntoViewIfNeeded();
  await shortStem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.paper .question').count(), 6, 'Câu chỉ có answerText + solutionSteps không được bị xóa là câu trống');

  // 2. Bảo vệ câu trống có source/dataRefs/evidence: Backspace ở đầu câu KHÔNG tự xóa câu, hiện cảnh báo
  const refStem = page.locator(`#q-${ids.emptyRef} .stem-editor .ProseMirror`);
  await refStem.scrollIntoViewIfNeeded();
  await refStem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.paper .question').count(), 6, 'Câu có source/dataRefs/evidence phải được bảo vệ khỏi tự xóa');
  assert.match(await page.locator('#toast').innerText(), /nguồn|dữ kiện/i);

  // 3. Delete đối xứng: nhấn Delete ở cuối shortKeep trước mcqCompact thu gọn compactTop (không nuốt câu trắc nghiệm)
  await shortStem.scrollIntoViewIfNeeded();
  await shortStem.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(150);
  assert.ok(await page.locator(`#q-${ids.mcqCompact}`).evaluate((el) => el.classList.contains('is-compact-top')), 'Delete ở biên phải thu gọn khoảng cách giống Backspace');

  // 4. Delete câu trống không nguồn bằng Backspace ở đầu câu emptyFree -> xóa còn 5 câu
  const freeStem = page.locator(`#q-${ids.emptyFree} .stem-editor .ProseMirror`);
  await freeStem.scrollIntoViewIfNeeded();
  await freeStem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.paper .question').count(), 5);

  // 5. Ctrl+Z ngay trong Tiptap khi lịch sử Tiptap rỗng -> chuyển lên Undo toàn đề, khôi phục đúng UUID & thứ tự câu!
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 6);
  const restoredIds = await page.locator('.paper .question').evaluateAll((els) => els.map((el) => el.dataset.q));
  assert.deepEqual(restoredIds, Object.values(ids));

  // Ctrl+Y ngay trong Tiptap -> chuyển lên Redo toàn đề, rồi Ctrl+Z khôi phục lại để giữ 6 câu
  await page.keyboard.press('ControlOrMeta+y');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 5);
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 6);

  // 6. Gộp 2 câu essay có LaTeX + bảng bằng Backspace từ đầu essay2: giữ LaTeX & bảng, tăng v của essay1
  const e2Stem = page.locator(`#q-${ids.essay2} .stem-editor .ProseMirror`);
  await e2Stem.scrollIntoViewIfNeeded();
  await e2Stem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.paper .question').count(), 5);
  assert.ok((await page.locator(`#q-${ids.essay1} .stem-editor .math-atom`).count()) >= 1, 'Gộp câu phải giữ công thức LaTeX');
  assert.ok((await page.locator(`#q-${ids.essay1} .stem-editor table`).count()) >= 1, 'Gộp câu phải giữ bảng');

  // Kiểm tra v của essay1 đã tăng sau merge, và Undo hoàn tác lại 6 câu đúng UUID + thứ tự rồi reload
  let kvAfterMerge = null;
  for (let i = 0; i < 30; i++) {
    kvAfterMerge = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    if (kvAfterMerge.value.exams[0].questions.length === 5) break;
    await page.waitForTimeout(100);
  }
  assert.equal(kvAfterMerge.value.exams[0].questions.length, 5);
  let mergedTarget = kvAfterMerge.value.exams[0].questions.find((q) => q.id === ids.essay1);
  assert.ok(mergedTarget.v >= 2, `Phiên bản v phải tăng sau mergeQuestionDocs, hiện là ${mergedTarget.v}`);

  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 6);
  for (let i = 0; i < 30; i++) {
    const kvSnap = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    if (kvSnap.value.exams[0].questions.length === 6) break;
    await page.waitForTimeout(100);
  }

  // Kiểm tra reload giữ đúng UUID, thứ tự câu và mảng solutionSteps nguyên vẹn
  await page.reload({waitUntil: 'networkidle'});
  await page.locator('.paper-scroll .paper').waitFor();
  const afterReloadIds = await page.locator('.paper .question').evaluateAll((els) => els.map((el) => el.dataset.q));
  assert.deepEqual(afterReloadIds, Object.values(ids));

  const kvFinal = await (await page.request.get(`${base}/api/kv?key=state`)).json();
  const finalShort = kvFinal.value.exams[0].questions.find((q) => q.id === ids.shortKeep);
  assert.ok(Array.isArray(finalShort.solutionSteps) && finalShort.solutionSteps.length === 1, 'Mảng solutionSteps không được bị làm hỏng thành chuỗi');

  // Kiểm tra điều hướng giữa heading PHẦN và câu hỏi
  const firstHeading = page.locator('.paper .paper-editable-text[contenteditable="true"]').first();
  if (await firstHeading.count()) {
    await firstHeading.click();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(100);
    const activeQ = await page.evaluate(() => document.activeElement?.closest?.('[data-rich-id]')?.dataset?.richId || null);
    assert.equal(activeQ, ids.essay1);
  }

  assert.deepEqual(errors, [], `Có lỗi JS phát sinh: ${errors.join('; ')}`);
  console.log('PASS UI04: biên câu Delete/Backspace, bảo vệ nguồn, merge LaTeX+bảng tăng v, Ctrl+Z/Y Tiptap->đề, reload giữ UUID & solutionSteps.');
} finally {
  await browser?.close().catch(() => {});
  await stopProcess(server);
}
