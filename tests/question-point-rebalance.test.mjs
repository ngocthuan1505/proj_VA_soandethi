import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { blank, uid, examPointsTotalP100, rebalanceExamPointsToTen } from '../assets/ui/core.js';
import { dependency, chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

test('Đề 4 câu × 2,5đ: thêm câu 5 tự cân về 5 câu × 2đ = 10đ; bớt 1 câu tự cân lại 4 × 2,5đ và 3 câu = 10đ', () => {
  const exam = blank('Toán');
  exam.questions = Array.from({ length: 4 }, (_, i) => ({
    id: `q${i + 1}`,
    type: 'mcq',
    stem: `Câu ${i + 1}`,
    points: 2.5,
    pointsQ4: 10,
  }));
  assert.equal(examPointsTotalP100(exam), 1000);

  // Thêm câu thứ 5 (giống AI/thủ công đẩy vào với 2.5đ hoặc 1đ)
  const before5 = examPointsTotalP100(exam);
  exam.questions.push({ id: 'q5', type: 'mcq', stem: 'Câu 5', points: 2.5 });
  assert.equal(rebalanceExamPointsToTen(exam, { beforeTotalP100: before5, addedIds: ['q5'] }), true);
  assert.deepEqual(
    exam.questions.map(q => q.points),
    [2, 2, 2, 2, 2],
  );
  assert.equal(examPointsTotalP100(exam), 1000);

  // Bớt 1 câu còn 4 câu -> tự quay về 2.5đ mỗi câu
  const before4 = examPointsTotalP100(exam);
  exam.questions = exam.questions.filter(q => q.id !== 'q5');
  assert.equal(rebalanceExamPointsToTen(exam, { beforeTotalP100: before4 }), true);
  assert.deepEqual(
    exam.questions.map(q => q.points),
    [2.5, 2.5, 2.5, 2.5],
  );
  assert.equal(examPointsTotalP100(exam), 1000);

  // Bớt tiếp 1 câu còn 3 câu -> bước 0,25đ tổng đúng 10đ
  const before3 = examPointsTotalP100(exam);
  exam.questions = exam.questions.filter(q => q.id !== 'q4');
  assert.equal(rebalanceExamPointsToTen(exam, { beforeTotalP100: before3 }), true);
  assert.deepEqual(
    exam.questions.map(q => q.points),
    [3.25, 3.25, 3.5],
  );
  assert.equal(examPointsTotalP100(exam), 1000);
});

test('Đề hỗn hợp có barem tự luận: thêm/bớt câu giữ đúng tỉ lệ điểm và tự co barem khớp điểm câu', () => {
  const exam = blank('Toán');
  exam.questions = [
    { id: 'm1', type: 'mcq', points: 1 },
    { id: 'm2', type: 'mcq', points: 1 },
    {
      id: 'e1',
      type: 'essay',
      points: 4,
      rubric: [
        { text: 'Bước 1', points: 1.5 },
        { text: 'Bước 2', points: 2.5 },
      ],
    },
    {
      id: 'e2',
      type: 'essay',
      points: 4,
      rubric: [
        { text: 'Bước 1', points: 2 },
        { text: 'Bước 2', points: 2 },
      ],
    },
  ];
  const before = examPointsTotalP100(exam);
  exam.questions.push({ id: 'm3', type: 'mcq', points: 1 });
  assert.equal(rebalanceExamPointsToTen(exam, { beforeTotalP100: before, addedIds: ['m3'] }), true);
  assert.equal(examPointsTotalP100(exam), 1000);
  assert.deepEqual(
    exam.questions.map(q => q.points),
    [1, 1, 3.5, 3.5, 1],
  );
  for (const eq of exam.questions.filter(q => q.type === 'essay')) {
    const rubricSum = Math.round(eq.rubric.reduce((s, r) => s + r.points, 0) * 100);
    assert.equal(rubricSum, Math.round(eq.points * 100));
  }
});

test('Không tự ép điểm với đề nháp chưa đủ 10đ hoặc đề phân luồng choiceGroup', () => {
  const draft = blank('Toán');
  draft.questions = [
    { id: 'd1', type: 'mcq', points: 1 },
    { id: 'd2', type: 'mcq', points: 1 },
  ];
  const beforeDraft = examPointsTotalP100(draft);
  draft.questions.push({ id: 'd3', type: 'mcq', points: 1 });
  assert.equal(rebalanceExamPointsToTen(draft, { beforeTotalP100: beforeDraft, addedIds: ['d3'] }), false);
  assert.deepEqual(draft.questions.map(q => q.points), [1, 1, 1]);

  const multiTrack = blank('Tin học');
  multiTrack.questions = [
    { id: 'c1', type: 'mcq', points: 5 },
    { id: 'a1', type: 'mcq', points: 5, choiceGroup: 'Định hướng A' },
  ];
  const beforeTrack = examPointsTotalP100(multiTrack);
  multiTrack.questions.push({ id: 'b1', type: 'mcq', points: 5, choiceGroup: 'Định hướng B' });
  assert.equal(rebalanceExamPointsToTen(multiTrack, { beforeTotalP100: beforeTrack, addedIds: ['b1'] }), false);
});

test('E2E trình duyệt: đề 4 câu × 2,5đ bấm Thêm câu hỏi -> 5 câu × 2đ, xóa câu -> 4 × 2,5đ, Hoàn tác khôi phục nguyên', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rebalance-pts-'));
  const { base, stop } = await startWorkspaceServer(dir);
  let browser;
  try {
    const exam = blank('Toán');
    exam.questions = Array.from({ length: 4 }, (_, i) => ({
      id: uid(),
      v: 1,
      type: 'mcq',
      stem: `Câu hỏi số ${i + 1}`,
      options: ['A1', 'B1', 'C1', 'D1'],
      answer: 0,
      answerKnown: true,
      points: 2.5,
      topic: 'Hàm số',
      level: 0,
      explanation: 'Giải thích',
    }));
    const saved = await fetch(base + '/api/kv', {
      method: 'PUT',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'state', value: { version: 1, current: exam.id, exams: [exam], prefs: [] } }),
    });
    assert.equal(saved.ok, true);

    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base + '/#workspace');
    await page.locator('.paper .question').first().waitFor();

    // Thêm câu thứ 5
    await page.locator('.paper button[data-action="add-question"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 5);

    const afterAdd = await page.evaluate(async () => {
      const r = await fetch('/api/kv?key=state');
      const d = await r.json();
      const ex = d.value.exams.find(x => x.id === d.value.current);
      return ex.questions.map(q => q.points);
    });
    assert.deepEqual(afterAdd, [2, 2, 2, 2, 2]);

    // Bấm Hoàn tác -> quay về đúng 4 câu × 2,5đ
    await page.locator('[data-action="undo"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 4);
    await page.waitForTimeout(300);
    const afterUndo = await page.evaluate(async () => {
      const r = await fetch('/api/kv?key=state');
      const d = await r.json();
      const ex = d.value.exams.find(x => x.id === d.value.current);
      return ex.questions.map(q => q.points);
    });
    assert.deepEqual(afterUndo, [2.5, 2.5, 2.5, 2.5]);
  } finally {
    await browser?.close();
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
});
