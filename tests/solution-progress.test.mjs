import test from 'node:test';
import assert from 'node:assert/strict';
import {readSolutionResponse,setSolutionTask,solutionTaskHTML} from '../solution-progress.js';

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
