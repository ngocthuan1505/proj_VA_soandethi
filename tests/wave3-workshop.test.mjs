import test from 'node:test';
import assert from 'node:assert/strict';

import {renderRoleRoutingTableHTML} from '../connections.js';
import {
 buildGoogleClassroomShareUrl,
 buildGoogleClassroomCsvUTF8Bom,
 buildGoogleFormsAppsScript,
} from '../exam-rooms.js';

test('Wave 3: renderRoleRoutingTableHTML hien 4 vai tro va trang thai cooldown Circuit Breaker', () => {
 const html = renderRoleRoutingTableHTML(
  {
   fixedRouter: {agyModel: 'gemini-pro-orchestrator-neon', agyFastModel: 'gemini-3.8-flash-medium'},
   deepseek: {model: 'deepseek-chat', reasonerModel: 'deepseek-reasoner'},
   gemini: {model: 'gemini-2.5-flash'},
   ollama: {model: 'qwen3:4b'},
  },
  {
   circuitBreaker: {
    deepseek_chat: {open: true, cooldownRemainingSeconds: 45, reason: 'rate_limited'},
   },
  },
 );
 assert.match(html, /data-routing-role="gen-standard"/);
 assert.match(html, /data-routing-role="gen-hard-verify"/);
 assert.match(html, /data-routing-role="ocr-sources"/);
 assert.match(html, /data-routing-role="chat-patch"/);
 assert.match(html, /Tạm nghỉ 45s/);
});

test('Wave 3: Google Classroom Share URL, CSV diem va Apps Script tao Google Forms', () => {
 const shareUrl = buildGoogleClassroomShareUrl({
  url: 'https://exam.school.edu.vn/exam/ABC123',
  title: 'Kiểm tra Toán 10',
  body: 'Mã phòng: ABC123',
 });
 assert.ok(shareUrl.startsWith('https://classroom.google.com/share?'));
 assert.match(shareUrl, /exam\.school\.edu\.vn/);

 const badUrl = buildGoogleClassroomShareUrl({url: 'javascript:alert(1)', title: 'Test'});
 assert.doesNotMatch(badUrl, /javascript/i);

 const csv = buildGoogleClassroomCsvUTF8Bom(
  {roomCode: 'ABC123', classLabel: '10A1', totalPointsP100: 1000},
  [
   {
    studentName: 'Nguyễn Văn An',
    studentClass: '10A1',
    studentCode: 'HS01',
    status: 'submitted',
    totalScoreP100: 850,
    totalPointsP100: 1000,
    submittedAt: 1760000000000,
   },
  ],
 );
 assert.ok(csv.startsWith('\uFEFFStudent Name,Class,Student Code,Score,Max Points,Percent'));
 assert.match(csv, /Nguyễn Văn An,10A1,HS01,8\.50,10\.00,85\.0/);

 const script = buildGoogleFormsAppsScript(
  {
   title: 'Đề Toán 10',
   subject: 'Toán',
   grade: '10',
   minutes: 45,
   questions: [
    {type: 'mcq', stem: '2 + 2 = ?', options: ['3', '4', '5', '6'], answer: 1, points: 2.5},
    {type: 'short', stem: 'Nhập nghiệm của x - 5 = 0', answerText: '5', points: 2.5},
   ],
  },
  {roomCode: 'ABC123', title: 'Đề Toán 10'},
 );
 assert.match(script, /function createExamGoogleForm\(\)/);
 assert.match(script, /FormApp\.create/);
 assert.match(script, /setIsQuiz\(true\)/);
 assert.match(script, /2 \+ 2 = \?/);
});


test('BUG_REPORT_2: bảng phân vai dùng model hiện tại và đúng tầng dự phòng máy chủ',()=>{
 const html=renderRoleRoutingTableHTML();
 assert.doesNotMatch(html,/gemini-2\.5/);
 assert.match(html,/gemini-3\.6-flash/);
 assert.match(html,/Bản cục bộ ưu tiên theo tác vụ/);
 assert.match(html,/kiểm chéo ưu tiên họ khác/);
 for(const row of html.matchAll(/<tr data-routing-role="[^"]+"[^>]*>(.*?)<\/tr>/gs)){
  const cells=[...row[1].matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(m=>m[1]);
  assert.match(cells[1],/AGY/);
  assert.ok(cells[2].indexOf('DeepSeek')<cells[2].indexOf('Gemini'));
  assert.ok(cells[2].indexOf('Gemini')<cells[2].indexOf('Ollama'));
 }
});
