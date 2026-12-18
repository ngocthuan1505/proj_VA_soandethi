import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTurnSelectedSources,
  normalizeTurnSourceRefs,
  sanitizeLibraryThumbnailSchool,
  streamAssistantChat,
} from '../assets/ui/workbench.js';
import {resolveChatCitationEntry} from '../assets/ui/notebook-panel.js';
import {sample} from '../assets/ui/core.js';

function makeSseResponse(chunks) {
  const enc = new TextEncoder();
  let index = 0;
  return {
    ok: true,
    status: 200,
    headers: {get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : '')},
    body: {
      getReader() {
        return {
          async read() {
            if (index >= chunks.length) return {done: true, value: undefined};
            return {done: false, value: enc.encode(chunks[index++])};
          },
        };
      },
    },
  };
}

test('Lỗi 8: sanitizeLibraryThumbnailSchool lọc sạch nhãn BẢN DEMO và placeholder TRƯỜNG HỌC', () => {
  assert.equal(sanitizeLibraryThumbnailSchool('TRƯỜNG THPT • BẢN DEMO'), 'TRƯỜNG THPT');
  assert.equal(sanitizeLibraryThumbnailSchool('TRƯỜNG THCS • BẢN DEMO'), 'TRƯỜNG THCS');
  assert.equal(sanitizeLibraryThumbnailSchool('• BẢN DEMO'), 'ĐỀ KIỂM TRA');
  assert.equal(sanitizeLibraryThumbnailSchool('TRƯỜNG HỌC'), 'ĐỀ KIỂM TRA');
  assert.equal(sanitizeLibraryThumbnailSchool('TRƯỜNG THPT CHU VĂN AN'), 'TRƯỜNG THPT CHU VĂN AN');
  assert.equal(sample('Toán').school.includes('BẢN DEMO'), false);
  assert.equal(sample('Địa lí').school.includes('BẢN DEMO'), false);
});

test('Lỗi 14: buildTurnSelectedSources xây đúng selectedSources cho BE13 theo trang đang chọn và strictTeacherOnly', () => {
  const exam = {
    id: 'exam-be13-1',
    strictTeacherOnly: true,
    assistantSources: ['doc-gv', 'doc-sample'],
    assistantSourcePages: {'doc-gv': [2, 3]},
    docs: [
      {
        id: 'doc-gv',
        name: 'Tài liệu ôn tập Vật lí 10.pdf',
        kind: 'pdf',
        version: 2,
        pages: [
          {number: 1, title: 'Mở đầu', text: 'Trang 1 tổng quan.'},
          {number: 2, title: 'Mục 2.1', text: 'Trang 2 động lượng.'},
          {number: 3, title: 'Mục 2.3', text: 'Trang 3 định luật bảo toàn cơ năng.'},
        ],
      },
      {
        id: 'doc-sample',
        name: 'Bài mẫu hệ thống',
        kind: 'text',
        sample: true,
        version: 1,
        pages: [{number: 1, text: 'Nội dung mẫu không được gửi khi strictTeacherOnly=true.'}],
      },
    ],
  };

  const selected = buildTurnSelectedSources(exam);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, 'doc-gv');
  assert.equal(selected[0].sourceId, 'doc-gv');
  assert.equal(selected[0].version, 2);
  assert.deepEqual(
    selected[0].pages.map((p) => p.number),
    [2, 3],
  );
  assert.equal(selected[0].pages[1].title, 'Mục 2.3');
  assert.match(selected[0].content, /định luật bảo toàn cơ năng/i);

  const refs = normalizeTurnSourceRefs([
    {sourceId: 'doc-gv', sourceName: 'Tài liệu ôn tập Vật lí 10.pdf', sourceVersion: 2, kind: 'pdf'},
  ]);
  assert.deepEqual(refs, [
    {
      id: 'doc-gv',
      sourceId: 'doc-gv',
      name: 'Tài liệu ôn tập Vật lí 10.pdf',
      sourceName: 'Tài liệu ôn tập Vật lí 10.pdf',
      version: 2,
      sourceVersion: 2,
      kind: 'pdf',
    },
  ]);
});

test('Lỗi 14: streamAssistantChat bảo toàn citations, missingEvidence, turnId, selectedSources từ BE13 và resolveChatCitationEntry nhảy đúng trang', async () => {
  let capturedBody = null;
  const fetchImpl = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return makeSseResponse([
      'event: meta\ndata: {"provider":"gemini","model":"gemini-2.5-flash","turnId":"turn-be13-99"}\n\n',
      'event: delta\ndata: {"text":"Theo tài liệu đã chọn, cơ năng được bảo toàn khi chỉ có trọng lực tác dụng [1]."}\n\n',
      'event: done\ndata: ' +
        JSON.stringify({
          message: 'Theo tài liệu đã chọn, cơ năng được bảo toàn khi chỉ có trọng lực tác dụng [1].',
          turnId: 'turn-be13-99',
          missingEvidence: false,
          selectedSources: [
            {sourceId: 'doc-gv', sourceName: 'Tài liệu ôn tập Vật lí 10.pdf', sourceVersion: 2, kind: 'pdf'},
          ],
          citations: [
            {
              index: 1,
              sourceId: 'doc-gv',
              sourceName: 'Tài liệu ôn tập Vật lí 10.pdf',
              sourceVersion: 2,
              page: 3,
              section: 'Mục 2.3',
              excerpt: 'Trang 3 định luật bảo toàn cơ năng.',
            },
          ],
        }) +
        '\n\n',
    ]);
  };

  const payload = {
    examId: 'exam-be13-1',
    text: 'Nêu định luật bảo toàn cơ năng theo nguồn đã chọn',
    turnId: 'turn-be13-99',
    selectedSources: [{id: 'doc-gv', name: 'Tài liệu ôn tập Vật lí 10.pdf', version: 2}],
    sourceSendConsent: true,
    consent: true,
  };
  const result = await streamAssistantChat(payload, {fetchImpl});
  assert.equal(capturedBody.turnId, 'turn-be13-99');
  assert.equal(capturedBody.sourceSendConsent, true);
  assert.equal(capturedBody.selectedSources.length, 1);

  assert.equal(result.turnId, 'turn-be13-99');
  assert.equal(result.missingEvidence, false);
  assert.equal(result.citations.length, 1);
  assert.equal(result.citations[0].page, 3);
  assert.equal(result.citations[0].section, 'Mục 2.3');

  const exam = {
    id: 'exam-be13-1',
    docs: [
      {
        id: 'doc-gv',
        name: 'Tài liệu ôn tập Vật lí 10.pdf',
        kind: 'pdf',
        version: 2,
        pages: [
          {number: 1, text: 'Trang 1 mở đầu.'},
          {number: 2, text: 'Trang 2 động lượng.'},
          {number: 3, text: 'Trang 3 định luật bảo toàn cơ năng.'},
        ],
      },
    ],
    chat: [
      {role: 'user', text: payload.text, turnId: result.turnId, sources: normalizeTurnSourceRefs(result.selectedSources)},
      {
        role: 'assistant',
        text: result.message,
        turnId: result.turnId,
        citations: result.citations,
        missingEvidence: result.missingEvidence,
        sources: normalizeTurnSourceRefs(result.selectedSources),
      },
    ],
  };

  const resolved = resolveChatCitationEntry(exam, exam.chat[1], 1, 1);
  assert.ok(resolved);
  assert.equal(resolved.sourceId, 'doc-gv');
  assert.equal(resolved.sourceVersion, 2);
  assert.equal(resolved.page, 3, 'Phải nhảy đúng Trang 3 từ server citations thay vì rơi về Trang 1');
  assert.equal(resolved.location, 'Mục 2.3');
  assert.match(resolved.quote, /định luật bảo toàn cơ năng/i);
});

test('Lỗi 14: streamAssistantChat giữ cờ missingEvidence=true khi BE13 báo thiếu bằng chứng', async () => {
  const fetchImpl = async () =>
    makeSseResponse([
      'event: done\ndata: ' +
        JSON.stringify({
          message: 'Không tìm thấy thông tin trong nguồn đang chọn.',
          turnId: 'turn-missing-1',
          missingEvidence: true,
          citations: [],
          selectedSources: [],
        }) +
        '\n\n',
    ]);
  const res = await streamAssistantChat({text: 'Hỏi ngoài nguồn', turnId: 'turn-missing-1'}, {fetchImpl});
  assert.equal(res.missingEvidence, true);
  assert.equal(res.turnId, 'turn-missing-1');
  assert.deepEqual(res.citations, []);
});
