import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
 chatSourceCounterHTML,
 countSelectedSources,
 formatPageRangeCompact,
 formatSourcePageScopeLabel,
 friendlySourceImportError,
 isReadableSource,
 parseSourcePageRange,
 renderSourceRowHTML,
 resolveChatCitationEntry,
 selectedSourceSnapshot,
 sourceGroupOf,
 sourceRoleBadgeInfo,
} from '../notebook-panel.js';
import {noteContentFromText} from '../note-editor.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PRIMARY_DOC = {
 id: 'doc-main-1',
 name: 'Bài giảng Hình học 10.docx',
 kind: 'text',
 version: 2,
 pages: [
  {number: 1, text: 'Trang 1: Giới thiệu tam giác.'},
  {number: 2, text: 'Trang 2: Định lí côsin giúp tính cạnh khi biết hai cạnh và góc xen giữa.'},
 ],
};

const COMM_DOC = {
 id: 'doc-supp-1',
 name: 'Đề cộng đồng · Toán 10',
 kind: 'text',
 communityToken: 'tok-ui07',
 sourceOrigin: 'community',
 version: 1,
 pages: [{number: 1, text: 'Câu 1 cộng đồng: Tính diện tích tam giác theo công thức Heron.'}],
};

const EMPTY_NOTE = {
 id: 'note-empty',
 name: 'Ghi chú trống',
 kind: 'text',
 notebookNote: true,
 text: '   ',
 pages: [{number: 1, text: '   '}],
 version: 1,
};

const FILLED_NOTE = {
 id: 'note-filled',
 name: 'Ghi chú ôn tập',
 kind: 'text',
 notebookNote: true,
 text: 'Công thức Heron áp dụng khi biết độ dài ba cạnh tam giác.',
 pages: [{number: 1, text: 'Công thức Heron áp dụng khi biết độ dài ba cạnh tam giác.'}],
 version: 3,
};

test('UI07: phân nhóm Nguồn chính / Nguồn bổ sung và lọc nguồn có chữ hợp lệ', () => {
 assert.equal(sourceGroupOf(PRIMARY_DOC), 'primary');
 assert.equal(sourceGroupOf({id: 'sgk-1', catalog: true, catalogKind: 'sgk', name: 'SGK Toán 10'}), 'primary');
 assert.equal(sourceGroupOf(COMM_DOC), 'supplementary');
 assert.equal(sourceGroupOf(FILLED_NOTE), 'supplementary');
 assert.equal(sourceGroupOf({id: 'yccd-1', catalogKind: 'yccd', name: 'YCCĐ'}), 'supplementary');
 assert.equal(sourceGroupOf({id: 'ex-1', sourceExamId: 'old-ex', name: 'Đề cũ'}), 'supplementary');

 assert.equal(isReadableSource(PRIMARY_DOC), true);
 assert.equal(isReadableSource(COMM_DOC), true);
 assert.equal(isReadableSource(FILLED_NOTE), true);
 assert.equal(isReadableSource(EMPTY_NOTE), false);
 const emptyNoteCheckbox = renderSourceRowHTML(EMPTY_NOTE, new Set(['note-empty']))
  .match(/<input type="checkbox" data-note-source="note-empty"[^>]*>/)?.[0];
 assert.ok(emptyNoteCheckbox?.includes('checked'));
 assert.ok(!emptyNoteCheckbox?.includes('disabled'));
 assert.equal(isReadableSource({id: 'scan', kind: 'pdf', pages: [{number: 1, text: ''}]}), false);
});

test('UI07: đếm 0/1/2 nguồn, hiển thị nút Chọn nguồn khi 0 và cô lập Đề A ↔ Đề B', () => {
 const btn = (action, label, attrs = '') => `<button data-action="${action}" ${attrs}>${label}</button>`;
 const examA = {
  id: 'exam-a',
  docs: [PRIMARY_DOC, COMM_DOC, EMPTY_NOTE],
  assistantSources: [],
 };

 // 0 nguồn -> hiện nút Chọn nguồn
 assert.equal(countSelectedSources(examA), 0);
 const html0 = chatSourceCounterHTML(examA, btn);
 assert.match(html0, /data-count="0"/);
 assert.match(html0, /Chưa chọn nguồn nào/);
 assert.match(html0, /data-action="notebook-choose-source"/);
 assert.match(html0, />Chọn nguồn</);

 // 1 nguồn -> giữ đúng ID & version
 examA.assistantSources = [PRIMARY_DOC.id];
 assert.equal(countSelectedSources(examA), 1);
 const snap1 = selectedSourceSnapshot(examA);
 assert.equal(snap1.length, 1);
 assert.equal(snap1[0].id, PRIMARY_DOC.id);
 assert.equal(snap1[0].version, 2);
 assert.equal(snap1[0].group, 'primary');

 // 2 nguồn (bỏ qua ghi chú trống)
 examA.assistantSources = [PRIMARY_DOC.id, COMM_DOC.id, EMPTY_NOTE.id];
 assert.equal(countSelectedSources(examA), 2);
 const html2 = chatSourceCounterHTML(examA, btn);
 assert.match(html2, /data-count="2"/);
 assert.match(html2, />2<\/b>/);
 assert.match(html2, />Đổi nguồn</);

 // Cô lập đề B
 const examB = {id: 'exam-b', docs: [], assistantSources: []};
 assert.equal(countSelectedSources(examB), 0);
 const htmlB = chatSourceCounterHTML(examB, btn);
 assert.match(htmlB, /data-exam-id="exam-b"/);
 assert.match(htmlB, /data-count="0"/);
});

test('UI07: mốc [1], [2] trong chat phân giải đúng đoạn/trang/phiên bản kể cả khi lượt sau bỏ bớt nguồn', () => {
 const exam = {
  id: 'exam-cit',
  docs: [PRIMARY_DOC, COMM_DOC],
  assistantSources: [], // Lượt sau đã bỏ hết nguồn
  chat: [
   {
    role: 'user',
    text: 'Tóm tắt công thức côsin và Heron.',
    sources: [
     {id: PRIMARY_DOC.id, name: PRIMARY_DOC.name, version: 2},
     {id: COMM_DOC.id, name: COMM_DOC.name, version: 1},
    ],
   },
   {
    role: 'assistant',
    text: 'Định lí côsin tính cạnh theo góc xen giữa [1], còn công thức Heron tính diện tích [2].',
    citations: [
     {
      index: 1,
      sourceId: PRIMARY_DOC.id,
      sourceVersion: 2,
      page: 2,
      section: 'Mục Định lí côsin',
      excerpt: 'Định lí côsin giúp tính cạnh khi biết hai cạnh và góc xen giữa.',
     },
     {
      index: 2,
      sourceId: COMM_DOC.id,
      sourceVersion: 1,
      page: 1,
      section: 'Câu 1 cộng đồng',
      excerpt: 'Tính diện tích tam giác theo công thức Heron.',
     },
    ],
   },
  ],
 };

 const c1 = resolveChatCitationEntry(exam, exam.chat[1], 1, 1);
 assert.ok(c1);
 assert.equal(c1.sourceId, PRIMARY_DOC.id);
 assert.equal(c1.page, 2);
 assert.equal(c1.sourceVersion, 2);
 assert.equal(c1.item.resolutionStatus, 'matched');
 assert.ok(c1.item.bodyHtml.includes('<mark>Định lí côsin'));

 const c2 = resolveChatCitationEntry(exam, exam.chat[1], 2, 1);
 assert.ok(c2);
 assert.equal(c2.sourceId, COMM_DOC.id);
 assert.equal(c2.page, 1);
 assert.equal(c2.item.channel, 'community');
 assert.equal(c2.item.statusLabel, 'Đề cộng đồng');

 // Fallback dùng snapshot sources của lượt hỏi trước khi m.citations vắng
 const fallbackMsg = {role: 'assistant', text: 'Tham khảo nguồn [2].'};
 const cFallback = resolveChatCitationEntry(exam, fallbackMsg, 2, 1);
 assert.ok(cFallback);
 assert.equal(cFallback.sourceId, COMM_DOC.id);
 assert.equal(cFallback.sourceVersion, 1);

 // TipTap note doc helper
 const docJson = noteContentFromText('Dòng 1\nDòng 2');
 assert.equal(docJson.type, 'doc');
 assert.equal(docJson.content.length, 2);
 assert.equal(docJson.content[1].content[0].text, 'Dòng 2');
});

test('UI07 Final 150%: nhãn Mục lục SGK vs Tài liệu đính kèm (trích theo trang), chọn phạm vi trang và 0 !important CSS', () => {
 const sgkDoc = {
  id: 'sgk-10',
  name: 'SGK Toán 10 KNTT',
  catalog: true,
  catalogKind: 'sgk',
  kind: 'text',
  version: 1,
  pages: Array.from({length: 5}, (_, i) => ({number: i + 1, text: `Bài ${i + 1}`})),
 };
 const pdfDoc = {
  id: 'pdf-12',
  name: 'Tài liệu ôn thi 12 trang.pdf',
  kind: 'pdf',
  version: 1,
  pages: Array.from({length: 12}, (_, i) => ({number: i + 1, text: `Trang ${i + 1}`})),
 };

 assert.deepEqual(sourceRoleBadgeInfo(sgkDoc), {
  roleKey: 'sgk_catalog',
  label: 'Mục lục SGK',
  channel: 'sgk',
 });
 assert.deepEqual(sourceRoleBadgeInfo(pdfDoc), {
  roleKey: 'attached_pages',
  label: 'Tài liệu đính kèm (trích theo trang)',
  channel: 'teacher',
 });

 const exam = {id: 'ex-pages', docs: [sgkDoc, pdfDoc], assistantSources: ['pdf-12'], assistantSourcePages: {}};
 assert.equal(formatSourcePageScopeLabel(exam, pdfDoc), 'Tất cả 12 trang');
 assert.equal(formatSourcePageScopeLabel(exam, sgkDoc), 'Tất cả 5 bài');
 assert.equal(formatPageRangeCompact([2, 3, 4, 7]), '2–4, 7');

 const parsed = parseSourcePageRange('2-4, 7', pdfDoc);
 assert.deepEqual(parsed, {ok: true, pages: [2, 3, 4, 7]});
 assert.deepEqual(parseSourcePageRange('tr. 2–4', pdfDoc), {ok: true, pages: [2, 3, 4]});
 assert.deepEqual(parseSourcePageRange('tất cả', pdfDoc), {ok: true, pages: null});
 assert.equal(parseSourcePageRange('99', pdfDoc).ok, false);
 assert.equal(parseSourcePageRange('abc', pdfDoc).ok, false);

 exam.assistantSourcePages['pdf-12'] = [2, 3, 4];
 assert.equal(formatSourcePageScopeLabel(exam, pdfDoc), 'Trang 2–4 / 12');

 const selectedSet = new Set(['pdf-12']);
 const rowSgk = renderSourceRowHTML(sgkDoc, selectedSet, exam);
 assert.match(rowSgk, /data-source-role="sgk_catalog"/);
 assert.match(rowSgk, />Mục lục SGK</);
 assert.match(rowSgk, />Tất cả 5 bài</);

 const rowPdfEditing = renderSourceRowHTML(pdfDoc, selectedSet, exam, 'pdf-12');
 assert.match(rowPdfEditing, /data-source-role="attached_pages"/);
 assert.match(rowPdfEditing, />Tài liệu đính kèm \(trích theo trang\)</);
 assert.match(rowPdfEditing, />Trang 2–4 \/ 12</);
 assert.match(rowPdfEditing, /placeholder="Ví dụ: 2-4, 7"/);
 assert.match(rowPdfEditing, /data-source-page-reset="pdf-12"/);

 assert.match(friendlySourceImportError(new TypeError('Cannot read properties of undefined')), /Không nhập được tài liệu/);
 assert.equal(friendlySourceImportError(new Error('Tệp lớn hơn 15 MB. Chọn tệp nhỏ hơn.')), 'Tệp lớn hơn 15 MB. Chọn tệp nhỏ hơn.');

 const notebookCss = fs.readFileSync(path.join(ROOT, 'assets', 'notebook.css'), 'utf8');
 assert.equal((notebookCss.match(/!\s*important\b/gi) || []).length, 0, 'assets/notebook.css phải giữ đúng 0 !important');
});
