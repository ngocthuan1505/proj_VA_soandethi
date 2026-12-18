import test from 'node:test';
import assert from 'node:assert/strict';
import {readSolutionResponse,setSolutionTask,solutionTaskHTML,solutionTaskRunning} from '../assets/ui/solution-progress.js';

test('progress and result survive fragmented UTF-8 streaming',async()=>{
 const data='event: progress\ndata: '+JSON.stringify({stage:'generating',message:'Đang chờ AI.'})+'\n\nevent: progress\ndata: '+JSON.stringify({stage:'validating',message:'Đang kiểm tra công thức.'})+'\n\nevent: result\ndata: '+JSON.stringify({status:'complete',jobId:'test-job'})+'\n\n';
 const bytes=new TextEncoder().encode(data),events=[];
 const response=new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=7)c.enqueue(bytes.slice(i,i+7));c.close();}}),{headers:{'Content-Type':'text/event-stream'}});
 assert.equal((await readSolutionResponse(response,e=>events.push(e))).jobId,'test-job');
 assert.deepEqual(events.map(e=>e.stage),['generating','validating']);
 assert.equal(events[0].message,'Đang chờ AI.');
});
test('error or interrupted stream cannot become a successful preview',async()=>{
 await assert.rejects(readSolutionResponse(new Response('event: error\ndata: {"code":"provider_timeout","error":"AI hết thời gian chờ."}\n\n',{headers:{'Content-Type':'text/event-stream'}})),e=>e.code==='provider_timeout');
 await assert.rejects(readSolutionResponse(new Response(': waiting\n\n',{headers:{'Content-Type':'text/event-stream'}})),/gián đoạn/);
});
test('task timeline is escaped, isolated by exam and offers preview only when ready',()=>{
 setSolutionTask('exam-progress',{title:'Giải câu 1',message:'<script>unsafe</script>',running:true});
 assert.match(solutionTaskHTML('exam-progress'),/Dừng tạo lời giải/);
 assert.ok(!solutionTaskHTML('exam-progress').includes('<script>'));
 assert.equal(solutionTaskHTML('other-exam'),'');
 setSolutionTask('exam-progress',{message:'Sẵn sàng duyệt.',running:false,ready:true});
 assert.match(solutionTaskHTML('exam-progress'),/Xem lời giải chờ duyệt/);
 assert.ok(!solutionTaskHTML('exam-progress').includes('data-action="stop-all-solutions"'));
});


test('Chỉ hiện vòng xoay trong lúc tạo lời giải đang chạy',()=>{
 setSolutionTask('loading-check',{running:true});
 assert.match(solutionTaskHTML('loading-check'),/chat-processing-spinner/);
 setSolutionTask('loading-check',{running:false,ready:true});
 assert.doesNotMatch(solutionTaskHTML('loading-check'),/chat-processing-spinner/);
});


test('Tiến độ lời giải thu gọn có đúng câu đang chạy và số liệu thực',()=>{
 setSolutionTask('bulk-details',{events:[],running:true,total:7,completed:2,generated:1,failed:1,skipped:3,current:6,message:'Đang giải câu 6'});
 const html=solutionTaskHTML('bulk-details');
 assert.match(html,/<details class="ai-progress-details"/);
 assert.match(html,/Đang xử lý câu 6/);
 assert.match(html,/Đã xử lý 2\/7 câu/);
 assert.match(html,/Có kết quả: 1 · Lỗi: 1 · Bỏ qua: 3/);
 assert.doesNotMatch(html,/<details[^>]* open/);
 setSolutionTask('bulk-details',{current:null,completed:3,message:'Đã xử lý 3/7 câu'});
 assert.doesNotMatch(solutionTaskHTML('bulk-details'),/ai-progress-label">Đang xử lý câu 6/);
});


test('Tác vụ mới không kế thừa số câu của lần giải trước',()=>{
 setSolutionTask('reset-progress',{events:[],total:10,current:8,completed:7,message:'Lượt cũ'});
 setSolutionTask('reset-progress',{events:[],questionNumber:2,running:true,message:'Đang giải câu 2'});
 const html=solutionTaskHTML('reset-progress');
 assert.match(html,/Đang xử lý câu 2/);
 assert.doesNotMatch(html,/7\/10|Lượt cũ|câu 8/);
});


test('Trạng thái lời giải riêng được tắt khi xong, lỗi hoặc dừng và cách ly theo đề',()=>{
 assert.equal(solutionTaskRunning('missing-progress'),false);
 for(const stage of ['ready','error','stopped']){
  setSolutionTask('feedback-running',{events:[],running:true});
  assert.equal(solutionTaskRunning('feedback-running'),true);
  assert.equal(solutionTaskRunning('other-feedback-exam'),false);
  setSolutionTask('feedback-running',{running:false,stage});
  assert.equal(solutionTaskRunning('feedback-running'),false);
 }
});
