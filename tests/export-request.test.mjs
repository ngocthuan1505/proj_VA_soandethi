import test from 'node:test';
import assert from 'node:assert/strict';
import { runExportRequest } from '../assets/ui/export-request.js';
import { saveFailureMessage } from '../assets/ui/save-status.js';

test('Phân biệt nguyên nhân lỗi lưu, không báo đã lưu bản tạm khi ghi máy lỗi', () => {
  assert.match(saveFailureMessage({localSaveFailed:true}), /Không lưu được bản tạm/);
  assert.match(saveFailureMessage({status:401}), /Đăng nhập lại/);
  assert.match(saveFailureMessage({status:413}), /giới hạn/);
  assert.match(saveFailureMessage({status:503}), /Máy chủ đang gặp lỗi/);
  assert.match(saveFailureMessage(null,true), /không tự ghi đè/);
});

test('Xuất gửi mã duy nhất, giữ nguyên payload và dừng polling khi xong', async () => {
  const payload={exam:{id:'fixture',revision:3},teacher:false};
  let calls=0;
  const result=await runExportRequest(payload,{headers:{},send:async (body,headers)=>{
    assert.equal(body,payload);
    assert.match(headers['X-Export-Request-ID'], /^[a-f0-9-]{36}$/);
    return {filename:'fixture.pdf'};
  },fetcher:async()=>{calls++;return {ok:false};}});
  assert.equal(result.filename,'fixture.pdf');
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(calls,0);
});

test('Hủy đợi backend nhận lượt xuất, không tải kết quả đã hủy', async () => {
  const button=new EventTarget(); const label={textContent:''};
  const host={querySelector:selector=>selector==='[role="status"]'?label:button};
  let finish; const posted=new Promise(resolve=>{finish=resolve;});
  let deleted;const deletion=new Promise(resolve=>{deleted=resolve;});
  const task=runExportRequest({},{host,headers:{},interval:1,send:()=>posted,fetcher:async(url,options)=>{
    assert.equal(options.method,'DELETE'); deleted();return {ok:true,json:async()=>({state:'cancelled',phase:'Đã hủy'})};
  }});
  const rejected=assert.rejects(task,{code:'export_cancelled'});
  button.dispatchEvent(new Event('click'));
  await deletion;
  assert.equal(button.disabled,true);
  finish({filename:'discard.pdf'});
  await rejected;
});
