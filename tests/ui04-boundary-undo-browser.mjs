import assert from 'node:assert/strict';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {documentPlain} from '../assets/ui/rich-document.js';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mach-ui04-'));
const server = await startWorkspaceServer(dataDir);
const {base} = server;
let browser;
try {
  const examId = 'exam-ui04-flow';
  const ids = {
    essay1: 'aaaa1111-1111-4111-8111-111111111111',
    essay2: 'aaaa2222-2222-4222-8222-222222222222',
    emptyFree: 'aaaa3333-3333-4333-8333-333333333333',
    emptyRef: 'aaaa4444-4444-4444-8444-444444444444',
    shortKeep: 'aaaa5555-5555-4555-8555-555555555555',
    mcqCompact: 'aaaa6666-6666-4666-8666-666666666666',
    bai3Essay: 'aaaa7777-7777-4777-8777-777777777777',
    bai4Essay: 'aaaa8888-8888-4888-8888-888888888888',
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
        explanation: '',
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
        explanation: '',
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
      {
        id: ids.bai3Essay,
        v: 1,
        type: 'essay',
        stem: 'Bài 3. Giải hệ phương trình và biện luận theo tham số $m$.',
        options: [],
        answer: null,
        answerText: 'x = 2, y = 1',
        answerKnown: true,
        explanation: 'Lời giải chi tiết bài 3 (2.5 điểm) cần bảo toàn.',
        solutionSteps: ['Bước 1: Rút $y$ theo $x$', 'Bước 2: Thế và kết luận nghiệm'],
        rubric: [
          {text: 'Lập luận đúng bước rút thế', points: 1.0},
          {text: 'Tìm và kết luận đúng nghiệm', points: 1.5},
        ],
        points: 2.5,
        topic: 'Đại số',
        level: 1,
      },
      {
        id: ids.bai4Essay,
        v: 1,
        type: 'essay',
        stem: 'Bài 4. Chứng minh bất đẳng thức và nêu dấu bằng.',
        options: [],
        answer: null,
        answerKnown: false,
        explanation: 'Lời giải chi tiết bài 4 cần được bảo toàn tuyệt đối.',
        solutionSteps: ['Bước 1: Biến đổi tương đương', 'Bước 2: Kết luận dấu bằng'],
        solutionDoc: {
          type: 'doc',
          content: [{type: 'paragraph', content: [{type: 'text', text: 'Lời giải richDoc bài 4.'}]}],
        },
        rubric: [
          {text: 'Biến đổi đúng bước 1', points: 1.0},
          {text: 'Chứng minh và kết luận dấu bằng', points: 1.5},
        ],
        points: 2.5,
        passageId: 'passage-bai4',
        topic: 'Hình học',
        level: 2,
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
  assert.equal(await page.locator('.paper .question').count(), 8);

  // 1. Câu trả lời ngắn có answerText + solutionSteps KHÔNG bị coi là câu rỗng (isQuestionEmpty = false) -> Backspace không xóa
  const shortStem = page.locator(`#q-${ids.shortKeep} .stem-editor .ProseMirror`);
  await shortStem.scrollIntoViewIfNeeded();
  await shortStem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.paper .question').count(), 8, 'Câu chỉ có answerText + solutionSteps không được bị xóa là câu trống');

  // 2. Bảo vệ câu trống có source/dataRefs/evidence: Backspace ở đầu câu KHÔNG tự xóa câu, hiện cảnh báo
  const refStem = page.locator(`#q-${ids.emptyRef} .stem-editor .ProseMirror`);
  await refStem.scrollIntoViewIfNeeded();
  await refStem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.paper .question').count(), 8, 'Câu có source/dataRefs/evidence phải được bảo vệ khỏi tự xóa');
  assert.match(await page.locator('#toast').innerText(), /nguồn|dữ kiện/i);

  // 3. Delete đối xứng: nhấn Delete ở cuối shortKeep trước mcqCompact thu gọn compactTop (không nuốt câu trắc nghiệm)
  await shortStem.scrollIntoViewIfNeeded();
  await shortStem.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(150);
  assert.ok(await page.locator(`#q-${ids.mcqCompact}`).evaluate((el) => el.classList.contains('is-compact-top')), 'Delete ở biên phải thu gọn khoảng cách giống Backspace');

  // 4. Delete câu trống không nguồn bằng Backspace ở đầu câu emptyFree -> xóa còn 7 câu
  const freeStem = page.locator(`#q-${ids.emptyFree} .stem-editor .ProseMirror`);
  await freeStem.scrollIntoViewIfNeeded();
  await freeStem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.paper .question').count(), 7);

  // 5. Ctrl+Z ngay trong Tiptap khi lịch sử Tiptap rỗng -> chuyển lên Undo toàn đề, khôi phục đúng UUID & thứ tự câu!
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 8);
  const restoredIds = await page.locator('.paper .question').evaluateAll((els) => els.map((el) => el.dataset.q));
  assert.deepEqual(restoredIds, Object.values(ids));

  // Ctrl+Y ngay trong Tiptap -> chuyển lên Redo toàn đề, rồi Ctrl+Z khôi phục lại để giữ 8 câu
  await page.keyboard.press('ControlOrMeta+y');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 7);
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 8);

  // 6. Gộp 2 câu essay bản nháp (chưa có lời giải/barem/điểm) có LaTeX + bảng bằng Backspace từ đầu essay2: giữ LaTeX & bảng, tăng v của essay1
  const e2Stem = page.locator(`#q-${ids.essay2} .stem-editor .ProseMirror`);
  await e2Stem.scrollIntoViewIfNeeded();
  await e2Stem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.paper .question').count(), 7);
  assert.ok((await page.locator(`#q-${ids.essay1} .stem-editor .math-atom`).count()) >= 1, 'Gộp câu phải giữ công thức LaTeX');
  assert.ok((await page.locator(`#q-${ids.essay1} .stem-editor table`).count()) >= 1, 'Gộp câu phải giữ bảng');

  // Kiểm tra v của essay1 đã tăng sau merge, và Undo hoàn tác lại 8 câu đúng UUID + thứ tự rồi reload
  let kvAfterMerge = null;
  for (let i = 0; i < 30; i++) {
    kvAfterMerge = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    if (kvAfterMerge.value.exams[0].questions.length === 7) break;
    await page.waitForTimeout(100);
  }
  assert.equal(kvAfterMerge.value.exams[0].questions.length, 7);
  let mergedTarget = kvAfterMerge.value.exams[0].questions.find((q) => q.id === ids.essay1);
  assert.ok(mergedTarget.v >= 2, `Phiên bản v phải tăng sau mergeQuestionDocs, hiện là ${mergedTarget.v}`);

  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 8);
  for (let i = 0; i < 30; i++) {
    const kvSnap = await (await page.request.get(`${base}/api/kv?key=state`)).json();
    if (kvSnap.value.exams[0].questions.length === 8) break;
    await page.waitForTimeout(100);
  }

  // 7. Lỗi 6: Bảo vệ tuyệt đối Bài 3 (essay, 2.5đ + rubric) & Bài 4 (essay, 2.5đ, lời giải, solutionDoc, rubric, passageId)
  // Nhấn Backspace 2 lần ở đầu Bài 4 và Delete 2 lần ở cuối Bài 3 -> KHÔNG gộp ngầm, KHÔNG mất lời giải/barem/điểm, hiện cảnh báo rõ
  const bai4Stem = page.locator(`#q-${ids.bai4Essay} .stem-editor .ProseMirror`);
  await bai4Stem.scrollIntoViewIfNeeded();
  await bai4Stem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  await bai4Stem.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.paper .question').count(), 8, 'Lỗi 6: Backspace ở đầu Bài 4 có lời giải/barem/điểm tuyệt đối không được gộp ngầm');
  assert.match(await page.locator('#toast').innerText(), /lời giải|barem|đáp án|điểm|ranh giới/i);

  const bai3Stem = page.locator(`#q-${ids.bai3Essay} .stem-editor .ProseMirror`);
  await bai3Stem.scrollIntoViewIfNeeded();
  await bai3Stem.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.paper .question').count(), 8, 'Lỗi 6: Delete ở cuối Bài 3 trước Bài 4 có lời giải/barem/điểm tuyệt đối không được gộp ngầm');
  assert.match(await page.locator('#toast').innerText(), /lời giải|barem|đáp án|điểm|ranh giới/i);

  // Undo & Redo trên compactTop của Bài 4 vẫn giữ 100% dữ liệu chấm điểm
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(150);
  await page.keyboard.press('ControlOrMeta+y');
  await page.waitForTimeout(150);
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(250);

  // Kiểm tra reload giữ đúng UUID, thứ tự câu, mảng solutionSteps và toàn bộ lời giải/barem/điểm của Bài 3 & Bài 4
  await page.reload({waitUntil: 'networkidle'});
  await page.locator('.paper-scroll .paper').waitFor();
  const afterReloadIds = await page.locator('.paper .question').evaluateAll((els) => els.map((el) => el.dataset.q));
  assert.deepEqual(afterReloadIds, Object.values(ids));

  const kvFinal = await (await page.request.get(`${base}/api/kv?key=state`)).json();
  const finalShort = kvFinal.value.exams[0].questions.find((q) => q.id === ids.shortKeep);
  assert.ok(Array.isArray(finalShort.solutionSteps) && finalShort.solutionSteps.length === 1, 'Mảng solutionSteps không được bị làm hỏng thành chuỗi');
  const finalBai3 = kvFinal.value.exams[0].questions.find((q) => q.id === ids.bai3Essay);
  const finalBai4 = kvFinal.value.exams[0].questions.find((q) => q.id === ids.bai4Essay);
  assert.equal(finalBai3.answerText, 'x = 2, y = 1');
  assert.equal(finalBai3.points, 2.5);
  assert.equal(finalBai3.rubric.length, 2);
  assert.equal(finalBai3.solutionSteps.length, 2);
  assert.equal(finalBai4.points, 2.5);
  assert.equal(finalBai4.rubric.length, 2);
  assert.equal(finalBai4.rubric.reduce((s, r) => s + r.points, 0), 2.5);
  assert.match(finalBai4.explanation, /bảo toàn tuyệt đối/);
  assert.equal(finalBai4.solutionSteps.length, 2);
  assert.ok(finalBai4.solutionDoc?.content?.length === 1);
  assert.equal(finalBai4.passageId, 'passage-bai4');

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
  console.log('PASS UI04 + Lỗi 6: biên câu Delete/Backspace, bảo vệ nguồn & lời giải/barem/điểm Bài 3-4, merge LaTeX+bảng tăng v, Ctrl+Z/Y Tiptap->đề, reload giữ 100% UUID/rubric/solutionSteps.');
} finally {
  await browser?.close().catch(() => {});
  await server.stop();
}
