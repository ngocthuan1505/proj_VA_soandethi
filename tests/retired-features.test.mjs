import test from 'node:test';
import assert from 'node:assert/strict';
import {renderHomeViewHTML, renderProactiveCardsHTML, handleHomeAction, handleHomeSubmit} from '../assets/ui/home.js';

test('Trang chủ giữ soạn đề, không mở chiến dịch cũ', async () => {
  const html = renderHomeViewHTML({exams: []});
  assert.ok(html.includes('home-prompt-form'));
  assert.ok(!html.includes('open-new-campaign'));
  const legacy = renderProactiveCardsHTML({activeCampaigns: [{id: 'old', title: 'Chiến dịch cũ'}]});
  assert.ok(!legacy.includes('Chiến dịch cũ'));
  assert.equal(await handleHomeAction('open-new-campaign', {dataset: {}}, {}), false);
});

test('Yêu cầu nhiều đề vẫn chuyển sang soạn đề, không tạo chiến dịch nền', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let received;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return {ok: true, json: async () => ({})};
  };
  try {
    const result = await handleHomeSubmit({id: 'home-prompt-form', querySelector: () => ({value: 'Soạn 5 đề Toán lớp 12'})}, {
      createBlankExamForHome: () => ({id: 'new-exam'}),
      onAutoCreateExam: (detail) => {received = detail;},
    });
    assert.equal(result, true);
    assert.equal(received.examId, 'new-exam');
    assert.equal(received.subject, 'Toán');
    assert.ok(!calls.some(url => url.includes('/campaigns')));
  } finally {globalThis.fetch = originalFetch;}
});
