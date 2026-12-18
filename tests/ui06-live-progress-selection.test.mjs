import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  createProposalTelemetryState,
  mergePreviewQuestions,
  reduceProposalSseState,
  renderAutoCreateCardHTML,
  renderLiveTelemetryHTML,
  runAutoCreateExam,
  streamProposalEvents,
} from '../assets/ui/matrix-synthesis.js';
import {
  buildDynamicQuickChips,
  describeSelectedQuestionContext,
} from '../assets/ui/workbench.js';

function sseStreamResponse(chunks, {failAfterChunk = -1} = {}) {
  const enc = new TextEncoder();
  let idx = 0;
  return {
    ok: true,
    status: 200,
    headers: new Headers({'content-type': 'text/event-stream; charset=utf-8'}),
    body: {
      getReader() {
        return {
          async read() {
            if (failAfterChunk >= 0 && idx === failAfterChunk) {
              throw new Error('network drop simulated');
            }
            if (idx >= chunks.length) return {done: true, value: undefined};
            const value = enc.encode(chunks[idx++]);
            return {done: false, value};
          },
        };
      },
    },
  };
}

test('UI06 Unit: tiến trình sống hiện mục ma trận, câu 1 hiện dần trước câu 2 và không bịa % khi chưa biết tổng số câu', () => {
  let state = createProposalTelemetryState({providerFamily: 'gemini_flash'});
  state = reduceProposalSseState(state, {
    id: 1,
    type: 'progress',
    data: {
      type: 'batch_started',
      batchIndex: 1,
      totalBatches: 2,
      questionType: 'mcq',
      matrixSection: 'Phần I · Đại số · Thông hiểu',
      matrixTopic: 'Hàm số bậc hai',
      matrixLevelLabel: 'Thông hiểu',
    },
  });

  // Chưa có totalSlots -> KHÔNG được hiển thị % tiến độ giả
  const htmlUnknownTotal = renderLiveTelemetryHTML(state);
  assert.match(htmlUnknownTotal, /Mục đang xử lý: Phần I · Đại số · Thông hiểu/);
  assert.equal(htmlUnknownTotal.includes('%'), false, 'Không được bịa % tiến độ khi chưa có tổng số câu');
  assert.equal(htmlUnknownTotal.includes('role="progressbar"'), false);

  // Câu 1 xong trước trong lúc câu 2 đang sinh
  state = reduceProposalSseState(state, {
    id: 2,
    type: 'progress',
    data: {
      type: 'question_done',
      totalSlots: 3,
      question: {
        id: 'draft-q1',
        ordinal: 1,
        type: 'mcq',
        topic: 'Hàm số bậc hai',
        level: 1,
        stem: 'Tìm đỉnh parabol $y = x^2 - 4x + 3$.',
        options: ['$(2;-1)$', '$(-2;1)$', '$(2;1)$', '$(1;0)$'],
        answer: 0,
        explanation: 'Hoành độ đỉnh $x = 2$, tung độ $y = -1$.',
      },
    },
  });
  assert.equal(state.previewQuestions.length, 1);
  assert.equal(state.passedCount, 1);
  const htmlAfterQ1 = renderLiveTelemetryHTML(state);
  assert.match(htmlAfterQ1, /Bản nháp câu hỏi vừa sinh \(1\/3\)/);
  assert.match(htmlAfterQ1, /chưa ghi vào đề chính/);
  assert.match(htmlAfterQ1, /Tìm đỉnh parabol/);
  assert.match(htmlAfterQ1, /data-draft-question-ordinal="1"/);

  // Câu 2 đến tiếp, gộp không ghi đè mất Câu 1 và không trùng
  state = reduceProposalSseState(state, {
    id: 3,
    type: 'progress',
    data: {
      type: 'question_done',
      totalSlots: 3,
      question: {
        id: 'draft-q2',
        ordinal: 2,
        type: 'short',
        topic: 'Hàm số bậc hai',
        level: 2,
        stem: 'Tính giá trị nhỏ nhất của $y = x^2 - 4x + 5$.',
        answerText: '1',
      },
    },
  });
  assert.equal(state.previewQuestions.length, 2);
  assert.deepEqual(state.previewQuestions.map((q) => q.ordinal), [1, 2]);
});

test('UI06 Unit: ngắt kết nối rồi nối lại qua Last-Event-ID giữ nguyên câu đã xong và 0 nhân đôi', async () => {
  const seenLastEventIds = [];
  let callCount = 0;
  const mockFetch = async (_url, opts) => {
    callCount++;
    seenLastEventIds.push(opts?.headers?.['Last-Event-ID'] || '');
    if (callCount === 1) {
      return sseStreamResponse(
        [
          'id: 1\nevent: progress\ndata: {"type":"batch_started","batchIndex":1,"totalBatches":2,"totalSlots":2,"matrixTopic":"Đạo hàm","matrixLevelLabel":"Nhận biết"}\n\n',
          'id: 2\nevent: progress\ndata: {"type":"question_done","totalSlots":2,"question":{"id":"dq-1","ordinal":1,"type":"mcq","topic":"Đạo hàm","level":0,"stem":"Đạo hàm của $x^2$ là gì?","options":["$2x$","$x$","$x^2$","$2$"]}}\n\n',
        ],
        {failAfterChunk: 2},
      );
    }
    // Lượt nối lại: cố tình phát lại id: 2 (trùng) rồi mới phát id: 3 và patch complete
    return sseStreamResponse([
      'id: 2\nevent: progress\ndata: {"type":"question_done","totalSlots":2,"question":{"id":"dq-1","ordinal":1,"type":"mcq","topic":"Đạo hàm","level":0,"stem":"Đạo hàm của $x^2$ là gì?","options":["$2x$","$x$","$x^2$","$2$"]}}\n\n',
      'id: 3\nevent: progress\ndata: {"type":"question_done","totalSlots":2,"question":{"id":"dq-2","ordinal":2,"type":"essay","topic":"Hình học","level":2,"stem":"Chứng minh đường thẳng vuông góc mặt phẳng."}}\n\n',
      'id: 4\nevent: patch\ndata: {"status":"complete","passedCount":2,"totalSlots":2,"proposal":{"questions":[{"id":"dq-1","ordinal":1,"type":"mcq","topic":"Đạo hàm","level":0,"stem":"Đạo hàm của $x^2$ là gì?","options":["$2x$","$x$","$x^2$","$2$"]},{"id":"dq-2","ordinal":2,"type":"essay","topic":"Hình học","level":2,"stem":"Chứng minh đường thẳng vuông góc mặt phẳng."}]}}\n\n',
    ]);
  };

  let telemetry = createProposalTelemetryState({totalSlots: 2});
  let disconnects = 0;
  let reconnects = 0;
  const result = await streamProposalEvents('ex-ui06', 'job-ui06', {
    fetchImpl: mockFetch,
    maxReconnects: 2,
    reconnectDelayMs: 10,
    onDisconnect: () => {
      disconnects++;
      telemetry = reduceProposalSseState(telemetry, {type: 'progress', data: {type: 'connection_lost'}});
    },
    onReconnect: ({attempt}) => {
      reconnects++;
      telemetry = reduceProposalSseState(telemetry, {type: 'progress', data: {type: 'reconnecting', attempt}});
    },
    onFrame: (rec) => {
      telemetry = reduceProposalSseState(telemetry, rec);
    },
  });

  assert.equal(result.supported, true);
  assert.equal(result.completed, true);
  assert.equal(disconnects, 1);
  assert.equal(reconnects, 1);
  assert.deepEqual(seenLastEventIds, ['', '2'], 'Phải gửi Last-Event-ID: 2 khi nối lại');
  assert.equal(telemetry.previewQuestions.length, 2, 'Không được nhân đôi câu khi nối lại');
  assert.deepEqual(telemetry.previewQuestions.map((q) => q.id), ['dq-1', 'dq-2']);
  assert.equal(telemetry.status, 'complete');

  // Kiểm tra mergePreviewQuestions chống trùng trực tiếp
  const deduped = mergePreviewQuestions(telemetry.previewQuestions, [
    {id: 'dq-1', ordinal: 1, stem: 'Đạo hàm của $x^2$ là gì?'},
    {ordinal: 2, stem: 'Chứng minh đường thẳng vuông góc mặt phẳng.'},
  ]);
  assert.equal(deduped.length, 2);
});

for(const action of ['edit','switch','pending-edit','double']){
  test('Soạn nhanh bảo vệ bản đích khi '+action,async()=>{
    let active={id:'a',revision:1,questions:[{stem:'Đề gốc'}],chat:[]},writes=0;
    const ctx={exam:()=>active,change:(_label,fn)=>{writes++;fn(active);active.revision++;}};
    const result=await runAutoCreateExam(ctx,'Soạn đề Toán',{
      consentGiven:true,requireApproval:action!=='pending-edit',
      fetchImpl:async()=>{
        if(action==='pending-edit'){active.questions=[{stem:'Vừa sửa'}];active.revision++;}
        return sseStreamResponse(['event: complete\ndata: {"questions":[{"stem":"Đề AI"}]}\n\n']);
      }
    });
    if(action==='double'){
      await Promise.all([result.apply(),result.apply()]);
      assert.equal(writes,1);
      assert.equal(active.chat.length,1);
    }else{
      if(action==='edit'){active.questions=[{stem:'Vừa sửa'}];active.revision++;}
      if(action==='switch')active={id:'b',revision:1,questions:[{stem:'Đề B'}],chat:[]};
      const before=structuredClone(active);
      if(action==='pending-edit')assert.equal(result.code,'stale_snapshot');
      else await assert.rejects(result.apply(),{code:'stale_snapshot'});
      assert.equal(writes,0);
      assert.deepEqual(active,before);
    }
  });
}

test('UI06 Unit: hủy giữa chừng và requireApproval giữ nguyên đề chính trước khi duyệt', async () => {
  const originalQuestions = [{id: 'orig-1', stem: 'Câu gốc giữ nguyên 100%'}];
  const exam = {
    id: 'ex-keep',
    revision: 3,
    subject: 'Toán',
    grade: '10',
    minutes: 45,
    questions: structuredClone(originalQuestions),
    docs: [],
    chat: [],
  };
  let changeCalls = 0;
  const assistantVisibility = [];
  const ctx = {
    setAssistantOpen: open => assistantVisibility.push(open),
    exam: () => exam,
    change: (_label, fn) => {
      changeCalls++;
      fn(exam);
    },
    persist: async () => {},
    render: () => {},
    toast: () => {},
  };

  // 1. requireApproval: hoàn tất bản nháp nhưng KHÔNG ghi đè exam.questions cho tới khi bấm apply
  const res = await runAutoCreateExam(ctx, 'Soạn 2 câu Toán 10', {
    consentGiven: true,
    requireApproval: true,
    fetchImpl: async () =>
      sseStreamResponse([
        'event: question_done\ndata: {"totalSlots":2,"matrixTopic":"Hàm số","matrixLevelLabel":"Nhận biết","question":{"id":"n1","ordinal":1,"type":"mcq","topic":"Hàm số","level":0,"stem":"Câu nháp 1"}}\n\n',
        'event: complete\ndata: {"title":"Đề mới","totalPoints":10,"questions":[{"id":"n1","ordinal":1,"type":"mcq","stem":"Câu nháp 1"},{"id":"n2","ordinal":2,"type":"mcq","stem":"Câu nháp 2"}]}\n\n',
      ]),
  });

  assert.equal(res.ok, true);
  assert.equal(assistantVisibility[0], true, 'Tạo đề phải cập nhật trạng thái mở chat, không chỉ sửa CSS');
  assert.equal(res.awaitingApproval, true);
  assert.equal(changeCalls, 0, 'Chưa bấm duyệt thì tuyệt đối không được gọi ctx.change');
  assert.deepEqual(exam.questions, originalQuestions);

  // Chỉ sau khi giáo viên bấm duyệt (apply) mới ghi vào đề chính
  await res.apply();
  assert.equal(changeCalls, 1);
  assert.equal(exam.questions.length, 2);

  // 2. Hủy giữa chừng bằng AbortController: giữ nguyên đề chính
  const beforeCancel = structuredClone(exam.questions);
  const ac = new AbortController();
  ac.abort();
  const cancelRes = await runAutoCreateExam(ctx, 'Soạn đề bị hủy', {
    consentGiven: true,
    signal: ac.signal,
    fetchImpl: async (_url, opts) => {
      if (opts?.signal?.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      return sseStreamResponse([]);
    },
  });
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.code, 'cancelled');
  assert.deepEqual(exam.questions, beforeCancel);

  const partial=[{id:'r7',ordinal:7,stem:'Câu AI sinh được',type:'mcq'}];
  for(const requireApproval of [false,true]){
    const stopped=await runAutoCreateExam(ctx,'Soạn 8 câu Toán',{
      consentGiven:true,requireApproval,
      fetchImpl:async()=>sseStreamResponse([
        'event: early_stopped\ndata: '+JSON.stringify({
          stoppedReason:'invalid_response',totalSlots:8,partialQuestions:partial
        })+'\n\n'
      ]),
    });
    assert.equal(stopped.code,'early_stopped');
    assert.equal(stopped.reason,'invalid_response');
    assert.deepEqual(stopped.partialQuestions,partial);
    assert.match(stopped.error,/1\/8 câu/);
    assert.match(stopped.error,/chưa hợp lệ/);
    assert.equal(changeCalls,1);
    assert.deepEqual(exam.questions,beforeCancel);
  }

  // Kiểm thẻ renderAutoCreateCardHTML hiện bản nháp & nút áp dụng khi awaitingApproval
  const cardHtml = renderAutoCreateCardHTML({
    status: 'review',
    running: false,
    awaitingApproval: true,
    applied: false,
    currentSection: 'Phần I · Hàm số',
    totalSlots: 2,
    draftQuestions: [{ordinal: 1, type: 'mcq', topic: 'Hàm số', level: 0, stem: 'Câu nháp 1'}],
    complete: {questions: [{}, {}], totalPoints: 10},
  });
  assert.match(cardHtml, /data-auto-create-draft-preview/);
  assert.match(cardHtml, /Bản nháp — chưa ghi đè đề chính/);
  assert.match(cardHtml, /data-action="auto-create-apply"/);
  assert.match(cardHtml, /Mục ma trận đang xử lý/);
});

test('UI06 Unit: chuyển chọn Câu 1 -> Câu 3 cập nhật ngữ cảnh và chip gợi ý theo đúng dạng/mức/chủ đề', () => {
  const exam = {
    questions: [
      {id: 'q-1', type: 'mcq', topic: 'Đại số', level: 0, points: 0.25, stem: 'Giải $2x = 6$.'},
      {id: 'q-2', type: 'truefalse', topic: 'Hàm số', level: 1, points: 1, stem: 'Xét tính đúng sai.'},
      {id: 'q-3', type: 'essay', topic: 'Hình học không gian', level: 2, points: 2, stem: 'Chứng minh $SA \\perp (ABC)$.'},
    ],
  };

  const ctx1 = describeSelectedQuestionContext(exam, 'q-1');
  assert.equal(ctx1.ordinal, 1);
  assert.equal(ctx1.badgeText, 'Câu 1 · Đại số · Nhiều lựa chọn · Nhận biết');
  const chips1 = buildDynamicQuickChips(exam, 'q-1');
  assert.deepEqual(
    chips1.map((c) => c.label),
    ['Viết lại câu 1', 'Giải độc lập kiểm tra câu 1', 'Tăng độ khó câu 1', 'Sửa đáp án câu 1'],
  );
  assert.match(chips1[0].prompt, /Đại số · Nhiều lựa chọn · Nhận biết/);
  assert.match(chips1[2].prompt, /Thông hiểu/);

  const ctx3 = describeSelectedQuestionContext(exam, 'q-3');
  assert.equal(ctx3.ordinal, 3);
  assert.equal(ctx3.badgeText, 'Câu 3 · Hình học không gian · Tự luận · Vận dụng');
  const chips3 = buildDynamicQuickChips(exam, 'q-3');
  assert.deepEqual(
    chips3.map((c) => c.label),
    ['Viết lại câu 3', 'Giải độc lập kiểm tra câu 3', 'Tăng độ khó câu 3', 'Sửa đáp án câu 3'],
  );
  assert.equal(chips3[0].questionId, 'q-3');
  assert.equal(chips3[0].ordinal, 3);
  assert.match(chips3[0].prompt, /Hình học không gian · Tự luận · Vận dụng/);
  assert.match(chips3[2].prompt, /Vận dụng cao/);
  assert.match(chips3[3].prompt, /thang điểm/, 'Câu tự luận phải gợi ý cập nhật lời giải và thang điểm');
});
