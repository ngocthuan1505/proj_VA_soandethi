import test from 'node:test';
import assert from 'node:assert/strict';
import {managedAiSettings,requireMatrixJob,serverAiSummary} from '../server-ai.js';
import {matrixApi,matrixFailureMessage,matrixTraceEventLabel} from '../matrix-synthesis.js';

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
 assert(html.includes('Có cấu hình chưa đồng nghĩa'));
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
