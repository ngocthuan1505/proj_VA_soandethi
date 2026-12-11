import test from 'node:test';
import assert from 'node:assert/strict';
import {
 classifySourceOrigin,
 findCitationQuoteRange,
 highlightCitationPassageHTML,
 resolveCitationContext,
} from '../citation-context.js';
import {
 classifyQuestionSource,
 compactRefTag,
 detectCitationBasis,
 questionCitationHTML,
 questionCitationItems,
} from '../citation-popover.js';
import {
 captureAssistantSourceDraft,
 getExamSourcePermissionState,
 referenceCompose,
 resetReferenceExamTransientState,
 sourceChannelStatusLabel,
} from '../reference.js';

const SGK_DOC = {
 id: 'doc-sgk-1',
 name: 'Toán 10 · Tập 1 (KNTT)',
 catalog: true,
 catalogKind: 'sgk',
 series: 'Kết nối tri thức với cuộc sống',
 version: 1,
 pages: [
  {number: 1, text: 'Bài 1. Mệnh đề và tập hợp.'},
  {number: 2, text: 'Bài 2. Tập hợp và các phép toán trên tập hợp. Ví dụ 2: Cho A = {1; 2; 3}.'},
 ],
};

const TEACHER_DOC = {
 id: 'doc-teacher-1',
 name: 'Phiếu ôn tập hình học 10.docx',
 kind: 'text',
 version: 2,
 pages: [
  {number: 1, text: 'Trang 1: Hướng dẫn chung cho buổi ôn tập.'},
  {number: 2, text: 'Trang 2:\nBài tập mẫu 2: Cho tam giác ABC có AB = 5, AC = 7, góc A = 60 độ. Tính độ dài cạnh BC.'},
  {number: 3, text: 'Trang 3:\nĐoạn kiến thức: Định lí côsin phát biểu rằng bình phương một cạnh bằng tổng bình phương hai cạnh kia trừ hai lần tích của chúng với côsin góc xen giữa.'},
 ],
};

const COMMUNITY_DOC = {
 id: 'doc-comm-1',
 name: 'Đề cộng đồng · Giữa kì I Toán 10',
 communityToken: 'tok-comm-01',
 sourceOrigin: 'community',
 version: 1,
 pages: [{number: 1, text: 'Câu 1: Trong các câu sau, câu nào là mệnh đề đúng?'}],
};

const YCCD_DOC = {
 id: 'doc-yccd-1',
 name: 'Chỉ mục YCCĐ GDPT 2018 · Toán 10',
 catalog: true,
 catalogKind: 'yccd',
 contentType: 'summary_outline',
 version: 1,
 pages: [{number: 1, text: 'YCCĐ: Vận dụng được định lí côsin và định lí sin để giải quyết bài toán thực tiễn.'}],
};

test('UI05: phân loại đủ 6 trạng thái nguồn (SGK, cộng đồng, giáo viên, YCCĐ, đã gỡ, chưa gắn)', () => {
 assert.deepEqual(classifySourceOrigin(SGK_DOC), {channel: 'sgk', label: 'Bài SGK'});
 assert.deepEqual(classifySourceOrigin(COMMUNITY_DOC), {channel: 'community', label: 'Đề cộng đồng'});
 assert.deepEqual(classifySourceOrigin(TEACHER_DOC), {channel: 'teacher', label: 'Nguồn giáo viên'});
 assert.deepEqual(classifySourceOrigin(YCCD_DOC), {channel: 'yccd', label: 'Chỉ mục YCCĐ'});
 assert.deepEqual(classifySourceOrigin(null, {docId: 'gone'}, 'source_missing'), {channel: 'missing', label: 'Nguồn đã gỡ'});
 assert.deepEqual(classifySourceOrigin(null, null, ''), {channel: 'unattached', label: 'Chưa gắn nguồn'});
 assert.equal(sourceChannelStatusLabel(SGK_DOC), 'Bài SGK');
 assert.equal(sourceChannelStatusLabel(COMMUNITY_DOC), 'Đề cộng đồng');
 assert.equal(sourceChannelStatusLabel(TEACHER_DOC), 'Nguồn giáo viên');
 assert.equal(sourceChannelStatusLabel(YCCD_DOC), 'Chỉ mục YCCĐ');
 assert.equal(classifyQuestionSource({id: 'p1', personalLesson: true, name: 'Ghi chú riêng'}).label, 'Nguồn giáo viên');
});

test('UI05: phân biệt câu từ bài tập mẫu và câu từ đoạn kiến thức, giữ đúng trang/đoạn/phiên bản và chống XSS', () => {
 const exam = {docs: [SGK_DOC, TEACHER_DOC, COMMUNITY_DOC, YCCD_DOC]};

 const qExercise = {
  id: 'q-ex',
  v: 1,
  source: {docId: TEACHER_DOC.id, version: 2, page: 2, location: 'Bài tập mẫu 2 · Trang 2'},
  evidence: [{
   sourceId: TEACHER_DOC.id,
   sourceVersion: 2,
   locator: {kind: 'page', index: 2},
   location: 'Bài tập mẫu 2',
   quote: 'Cho tam giác ABC có AB = 5, AC = 7, góc A = 60 độ.',
  }],
 };
 const exItems = questionCitationItems(exam, qExercise);
 assert.equal(exItems.length, 1);
 assert.equal(exItems[0].channel, 'teacher');
 assert.equal(exItems[0].statusLabel, 'Nguồn giáo viên');
 assert.equal(exItems[0].basisKind, 'exercise');
 assert.equal(exItems[0].basisLabel, 'Bài tập mẫu');
 assert.equal(exItems[0].page, 2);
 assert.equal(exItems[0].sourceVersion, 2);
 assert.equal(exItems[0].resolutionStatus, 'matched');
 assert.ok(exItems[0].bodyHtml.includes('<mark>Cho tam giác ABC có AB = 5, AC = 7, góc A = 60 độ.</mark>'));

 const exHtml = questionCitationHTML(exam, qExercise);
 assert.match(exHtml, /data-source-channel="teacher"/);
 assert.match(exHtml, /data-basis="exercise"/);
 assert.match(exHtml, /Nguồn giáo viên/);
 assert.match(exHtml, /Tr\. 2 · Bài tập mẫu 2/);

 const qKnowledge = {
  id: 'q-know',
  v: 1,
  source: {docId: TEACHER_DOC.id, version: 2, page: 3, location: 'Đoạn kiến thức · Định lí côsin'},
  evidence: [{
   sourceId: TEACHER_DOC.id,
   sourceVersion: 2,
   locator: {kind: 'page', index: 3},
   location: 'Đoạn kiến thức',
   quote: 'Định lí côsin phát biểu rằng bình phương một cạnh bằng tổng bình phương hai cạnh kia',
  }],
 };
 const knowItems = questionCitationItems(exam, qKnowledge);
 assert.equal(knowItems[0].basisKind, 'knowledge');
 assert.equal(knowItems[0].basisLabel, 'Đoạn kiến thức');
 assert.equal(knowItems[0].page, 3);
 assert.ok(knowItems[0].bodyHtml.includes('<mark>Định lí côsin'));

 const qSgk = {
  id: 'q-sgk',
  v: 1,
  source: {docId: SGK_DOC.id, version: 1, page: 2, location: 'Ví dụ 2'},
 };
 const sgkHtml = questionCitationHTML(exam, qSgk);
 assert.match(sgkHtml, /Bài SGK/);
 assert.match(sgkHtml, /Bài 2 · Ví dụ 2/);

 const qEmpty = {id: 'q-empty', v: 1, source: null};
 const emptyHtml = questionCitationHTML(exam, qEmpty);
 assert.match(emptyHtml, /data-source-status="unattached"/);
 assert.match(emptyHtml, /Chưa gắn nguồn/);

 assert.equal(compactRefTag('Bài tập mẫu 3 · Mục 1'), 'Bài tập mẫu 3');
 assert.equal(compactRefTag('Đoạn kiến thức · Trang 5'), 'Đoạn kiến thức');
 assert.equal(detectCitationBasis('Bài tập mẫu 1').kind, 'exercise');
 assert.equal(detectCitationBasis('Đoạn kiến thức về hàm số').kind, 'knowledge');

 // Highlight helper chống XSS và khớp linh hoạt khoảng trắng/hoa thường
 const xssDoc = 'Mở đầu <script>alert(1)</script> nội dung   đoạn   trích <img src=x onerror=alert(2)> kết thúc.';
 const range = findCitationQuoteRange(xssDoc, 'nội dung đoạn trích');
 assert.ok(range);
 const highlighted = highlightCitationPassageHTML(xssDoc, 'nội dung đoạn trích');
 assert.equal(highlighted.matched, true);
 assert.ok(highlighted.html.includes('<mark class="citation-jump-mark" id="citation-jump-target">nội dung   đoạn   trích</mark>'));
 assert.ok(!highlighted.html.includes('<script>'));
 assert.ok(!highlighted.html.includes('<img '));

 // Hỗ trợ locator.kind = 'exercise' / 'paragraph' trên doc có trang
 const exResolved = resolveCitationContext({
  sourceId: TEACHER_DOC.id,
  sourceVersion: 2,
  locator: {kind: 'exercise', index: 2, page: 2},
  quote: 'Bài tập mẫu 2',
 }, [TEACHER_DOC]);
 assert.equal(exResolved.status, 'matched');
 assert.equal(exResolved.canOpen, true);
});

test('UI05: đổi q.source sang tài liệu mới không bị kẹt hiển thị q.evidence của tài liệu cũ', () => {
 const exam = {docs: [SGK_DOC, TEACHER_DOC]};
 const q = {
  id: 'q-switch',
  v: 2,
  source: {docId: SGK_DOC.id, version: 1, page: 2, location: 'Bài 2 · Ví dụ 2', quote: 'Cho A = {1; 2; 3}.'},
  evidence: [{
   sourceId: TEACHER_DOC.id,
   sourceVersion: 2,
   locator: {kind: 'page', index: 2},
   quote: 'Bài tập mẫu 2',
  }],
 };
 const items = questionCitationItems(exam, q);
 assert.equal(items.length, 1);
 assert.equal(items[0].docId, SGK_DOC.id);
 assert.equal(items[0].statusLabel, 'Bài SGK');
 assert.equal(items[0].page, 2);
});

test('UI05: cô lập quyền nguồn đề A -> đề B, hỏi quyền trước khi gửi và đường tiếp tục khi thiếu nguồn', () => {
 const examA = {
  id: 'exam-A',
  title: 'Đề A có nguồn riêng',
  docs: [TEACHER_DOC],
  assistantSources: [TEACHER_DOC.id],
  strictTeacherOnly: true,
  curriculumMode: 'custom_source',
  sourceSendConsent: true,
  questions: [],
 };
 const examB = {
  id: 'exam-B',
  title: 'Đề B mới',
  docs: [],
  assistantSources: [],
  strictTeacherOnly: false,
  curriculumMode: 'gdpt2018',
  sourceSendConsent: false,
  questions: [],
 };

 const permA = getExamSourcePermissionState(examA);
 assert.equal(permA.examId, 'exam-A');
 assert.equal(permA.attachedCount, 1);
 assert.equal(permA.sourceSendConsent, true);
 assert.equal(permA.strictTeacherOnly, true);
 assert.equal(permA.needsConsentBeforeSend, false);

 const permB = getExamSourcePermissionState(examB);
 assert.equal(permB.examId, 'exam-B');
 assert.equal(permB.attachedCount, 0);
 assert.equal(permB.sourceSendConsent, false);
 assert.equal(permB.strictTeacherOnly, false);
 assert.equal(permB.curriculumMode, 'gdpt2018');

 // Đề A có nguồn nhưng chưa cấp quyền -> hiện bar hỏi quyền gắn đúng examId
 const composeAPending = referenceCompose({...examA, sourceSendConsent: false}, null);
 assert.match(composeAPending, /data-source-permission-bar/);
 assert.match(composeAPending, /data-exam-id="exam-A"/);
 assert.match(composeAPending, /data-consent="0"/);
 assert.match(composeAPending, /data-action="ask-source-consent"/);

 // Đề A đã cấp quyền -> hiện bar đã cấp quyền riêng đề này + nút Thu hồi
 const composeAGranted = referenceCompose(examA, null);
 assert.match(composeAGranted, /data-consent="1"/);
 assert.match(composeAGranted, /riêng đề này/);
 assert.match(composeAGranted, /data-action="revoke-source-consent"/);

 // Chuyển sang đề B: xóa draft tạm của đề A, compose của đề B tuyệt đối không mang quyền đề A
 const fakeFormA = {
  querySelectorAll: () => [],
  querySelector: sel => (sel === '[name=sourceSendConsent]' || sel === '[name=strictTeacherOnly]') ? {checked: true} : null,
 };
 const draftA = captureAssistantSourceDraft(fakeFormA, 'exam-A');
 assert.equal(draftA.sourceSendConsent, true);
 resetReferenceExamTransientState('exam-A');
 resetReferenceExamTransientState('exam-B');

 const composeB = referenceCompose(examB, null);
 assert.match(composeB, /data-exam-id="exam-B"/);
 assert.ok(!composeB.includes('data-consent="1"'));
 assert.ok(!composeB.includes(TEACHER_DOC.name));

 // Khi thiếu nguồn nhưng bật khóa nguồn -> có đủ 3 đường tiếp tục rõ ràng
 const composeBMissingLock = referenceCompose({...examB, strictTeacherOnly: true}, null);
 assert.match(composeBMissingLock, /data-missing-source-guide/);
 assert.match(composeBMissingLock, /data-action="lesson-sources"/);
 assert.match(composeBMissingLock, /data-action="import-doc"/);
 assert.match(composeBMissingLock, /data-action="continue-without-source-lock"/);
});

test('UI05: fullBookIndexed 2 đoạn cùng Trang 7 chọn đúng đoạn thứ hai và YCCĐ mục 12 thiếu số trang không bịa Trang 12 hay Trang 1', () => {
 const fullBookDoc = {
  id: 'doc-fullbook-p7',
  name: 'SGK Toán 11 · Toàn tập',
  version: 2,
  fullBookIndexed: true,
  pages: [
   {number: 7, chunkIndex: 0, text: 'Đoạn mở đầu trang 7 nói về khái niệm góc lượng giác cơ bản.'},
   {number: 7, chunkIndex: 1, text: 'Đoạn thứ hai trang 7: Công thức cộng cos(a - b) = cos a cos b + sin a sin b.'},
  ],
 };
 const qPage7Chunk2 = {
  id: 'q-p7-c2',
  v: 1,
  source: {
   docId: fullBookDoc.id,
   version: 2,
   page: 7,
   location: 'Trang 7 · Đoạn 2',
   quote: 'Công thức cộng cos(a - b) = cos a cos b + sin a sin b.',
  },
 };
 const itemsP7 = questionCitationItems({docs: [fullBookDoc]}, qPage7Chunk2);
 assert.equal(itemsP7.length, 1);
 assert.equal(itemsP7[0].page, 7);
 assert.equal(itemsP7[0].resolutionStatus, 'matched');
 assert.match(itemsP7[0].bodyHtml, /<mark>Công thức cộng cos\(a - b\) = cos a cos b \+ sin a sin b\.<\/mark>/);

 const qYccd12NoPage = {
  id: 'q-yccd-12',
  v: 1,
  source: {
   docId: YCCD_DOC.id,
   version: 1,
   page: null,
   catalog: true,
   catalogKind: 'yccd',
   chapter: 'Chương 2 · Tam giác',
   lesson: 'Mục 12 · YCCĐ Định lí côsin',
   location: 'YCCĐ 12',
  },
 };
 const itemsYccd = questionCitationItems({docs: [YCCD_DOC]}, qYccd12NoPage);
 assert.equal(itemsYccd.length, 1);
 assert.equal(itemsYccd[0].locatorKind, 'catalog');
 assert.ok(!/Trang\s*(1|12)\b|Tr\.\s*(1|12)\b|Bài\s*1\b/i.test(itemsYccd[0].locatorLabel), `Không được bịa số trang giả: ${itemsYccd[0].locatorLabel}`);
 assert.ok(!/Trang\s*(1|12)\b|Tr\.\s*(1|12)\b|Bài\s*1\b/i.test(itemsYccd[0].pageTag), `Không được bịa số trang giả trong pageTag: ${itemsYccd[0].pageTag}`);
 assert.match(itemsYccd[0].pageTag, /Chương 2|Mục 12|YCCĐ 12/);

 // YCCĐ có quote hoặc evidence.locator.kind = 'catalog' vẫn phải matched, không báo quote_mismatch giả
 const qYccdWithQuote = {
  id: 'q-yccd-12-quote',
  v: 1,
  source: {
   docId: YCCD_DOC.id,
   version: 1,
   page: null,
   catalog: true,
   catalogKind: 'yccd',
   chapter: 'Chương 2 · Tam giác',
   lesson: 'Mục 12 · YCCĐ Định lí côsin',
   location: 'YCCĐ 12',
   quote: 'Vận dụng định lí côsin và định lí sin.',
  },
  evidence: [{
   sourceId: YCCD_DOC.id,
   sourceVersion: 1,
   catalog: true,
   locator: {kind: 'catalog', index: 0},
   location: 'YCCĐ 12',
   quote: 'Vận dụng định lí côsin và định lí sin.',
  }],
 };
 const itemsYccdQuoted = questionCitationItems({docs: [YCCD_DOC]}, qYccdWithQuote);
 assert.equal(itemsYccdQuoted.length, 1);
 assert.equal(itemsYccdQuoted[0].resolutionStatus, 'matched');
 assert.equal(itemsYccdQuoted[0].locatorKind, 'catalog');
 assert.equal(itemsYccdQuoted[0].notice, '');
 assert.equal(itemsYccdQuoted[0].page, 0);
});
