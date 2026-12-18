import test from 'node:test';
import assert from 'node:assert/strict';
import {managedAiSettings,requireMatrixJob,serverAiSummary} from '../assets/ui/server-ai.js';

test('AGY tự phát hiện và Ollama dự phòng không đòi khóa từ người dùng',()=>{
 assert.equal(serverAiSummary({config:{fixedRouter:{enabled:true,agyAvailable:true,agyModel:'fixture-agy'}}}).configured,true);
 assert.equal(serverAiSummary({aiProvider:'ollama',config:{ollama:{model:'fixture-local'}}}).configured,true);
 const html=managedAiSettings({admin:false,config:{fixedRouter:{agyAvailable:true}}});
 assert(!html.includes('type="password"'));assert(html.includes('1. AGY'));assert(html.includes('4. Ollama'));
});

test('chế độ AI do hệ thống quản lý luôn để backend tự chọn kênh',()=>{
 const pending=serverAiSummary({managedAi:true,config:{}});
 assert.equal(pending.configured,true);
 assert.equal(pending.available,false);
 const ready=serverAiSummary({managedAi:true,config:{fixedRouter:{agyAvailable:true,agyModel:'agy-fast'}}});
 assert.equal(ready.configured,true);
 assert.equal(ready.available,true);
 const html=managedAiSettings({managedAi:true,admin:false,config:{}});
 assert(html.includes('Bạn chỉ cần bấm'));
 assert(html.includes('quản trị viên cần bật dịch vụ dùng chung'));
 assert(!html.includes('type="password"'));
});
import {formatProviderTestResultHTML} from '../assets/ui/connections.js';

test('thử kênh không báo thành công khi dịch vụ trả lỗi dù vẫn reachable',()=>{
 const result=formatProviderTestResultHTML('gemini',{ok:false,reachable:true,message:'HTTP 403: không có quyền'});
 assert.equal(result.ok,false);
 assert(result.text.startsWith('⚠'));
 assert.equal(formatProviderTestResultHTML('agy',{available:true}).ok,true);
});
import {matrixApi,matrixFailureMessage,matrixTraceEventLabel} from '../assets/ui/matrix-synthesis.js';

test('lỗi mất kết nối có hướng dẫn, giữ mã lỗi để thử lại; không lặp POST tự động',async()=>{
 let calls=0;
 await assert.rejects(()=>matrixApi('/api/test',{}, {},async()=>{calls++;throw TypeError('Failed to fetch');}),error=>error.code==='network_unavailable'&&error.message.includes('backend còn chạy'));
 assert.equal(calls,1);
 assert(!matrixFailureMessage(Error('Failed to fetch')).includes('Failed to fetch'));
 await assert.rejects(()=>matrixApi('/api/test',undefined,{},async()=>({ok:true,json:async()=>{throw SyntaxError('html');}})),error=>error.code==='invalid_server_response');
 await assert.rejects(()=>matrixApi('/api/test',undefined,{},async()=>({ok:false,status:409,json:async()=>({code:'config_changed',error:'Cấu hình AI đã đổi.'})})),error=>error.code==='config_changed'&&error.status===409);
});

test('nhật ký điều phối hiển thị thông báo dễ đọc thay mã sự kiện',()=>{
 assert(matrixTraceEventLabel({event:'router_fallback',reason:'provider_auth'}).includes('khóa hoặc quyền truy cập'));
 assert(!matrixTraceEventLabel({event:'batch_started'}).includes('batch_started'));
});

test('thành viên chỉ thấy trạng thái, không nhận form nhập khóa hoặc quyền quản trị',()=>{
 const html=managedAiSettings({admin:false,config:{deepseek:{hasKey:true,model:'deepseek-v4-pro',reasonerModel:'deepseek-v4-pro',key:'fake-do-not-render'}}});
 assert(html.includes('Không cần nhập khóa API'));
 assert(!html.includes('server-ai-form'));
 assert(!html.includes('fake-do-not-render'));
 assert(!html.includes('type="password"'));
});

test('màn hình quản trị không đánh đồng có khóa với gọi AI thành công',()=>{
 const html=managedAiSettings({admin:true,config:{deepseek:{hasKey:true,model:'deepseek-v4-pro'}}});
 assert(html.includes('Cấu hình dành cho quản trị viên'));
 assert(html.includes('Hãy kiểm tra kết nối'));
 assert(html.includes('Kiểm tra kết nối'));
 assert.equal(serverAiSummary({config:{}}).configured,false);
 assert.equal(serverAiSummary({config:{deepseek:{hasKey:true},fixedRouter:{enabled:false}}}).configured,false);
});

test('phản hồi tác vụ rỗng hoặc sai mã không gây lỗi đọc thuộc tính null',()=>{
 for(const value of [null,{},[],{jobId:null,status:'running'},{jobId:'',status:'running'},{jobId:'abc',status:'unknown'}]){
  assert.throws(()=>requireMatrixJob(value),/mã tác vụ soạn đề hợp lệ/);
 }
 const job={jobId:'job-1',status:'running'};
 assert.equal(requireMatrixJob(job,'job-1'),job);
 assert.throws(()=>requireMatrixJob(job,'other'),/mã tác vụ/);
});
