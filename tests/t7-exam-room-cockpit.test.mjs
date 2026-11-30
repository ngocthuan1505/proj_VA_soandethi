import assert from 'node:assert/strict';
import test from 'node:test';
import { buildScoreDistributionSvg } from '../exam-rooms.js';

// FastAPI trả bảy khoảng, trong đó khoảng 5 – <6,5 đi qua mốc 6 của SVG năm cột.
const analyticsWithoutAttempts = {
  roomId: 'ws-demo-room-bgd2025',
  gradedCount: 6,
  submittedCount: 7,
  totalPointsP100: 1000,
  histogram: [
    { label: '0 – <2', count: 1 },
    { label: '2 – <4', count: 1 },
    { label: '4 – <5', count: 1 },
    { label: '5 – <6,5', count: 1 },
    { label: '6,5 – <8', count: 0 },
    { label: '8 – <9', count: 1 },
    { label: '9 – 10', count: 1 },
  ],
};

test('t7 SVG giữ từng khoảng của API khi thiếu chi tiết hoặc danh sách bài đã cũ', () => {
  const room = { id: analyticsWithoutAttempts.roomId };
  const partial = [{ status: 'submitted', gradingStatus: 'graded', totalScoreP100: 600 }];
  for (const details of [undefined, partial]) {
    const svg = buildScoreDistributionSvg(analyticsWithoutAttempts, room, details);
    const columns = Array.from(
      svg.matchAll(/<g data-bucket="([^"]*)" data-count="(\d+)">/g),
      ([, label, count]) => ({ label: label.replaceAll('&lt;', '<'), count: Number(count) }),
    );
    assert.deepEqual(columns, analyticsWithoutAttempts.histogram);
  }
});
