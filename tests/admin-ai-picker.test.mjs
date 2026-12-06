import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAiPayload,adminAiPicker} from '../admin-ai-picker.js';
test('Chỉ AGY không cần bất kỳ khóa API nào',()=>{
 const data=new URLSearchParams([['enabled','agy'],['agy-model','fixture']]);
 const p=adminAiPayload(data);assert.deepEqual(p.enabledProviders,['agy']);
 assert.equal(p.gemini,undefined);assert.equal(p.deepseek,undefined);
 assert.equal(p.routes.check,'agy');
});
test('Chọn nhiều dịch vụ và giữ dịch vụ không chọn ngoài payload',()=>{
 const data=new URLSearchParams([['enabled','gemini'],['enabled','deepseek'],['g-model','fixture'],['g-check','fixture'],['g-key','fake-test-key']]);
 const p=adminAiPayload(data);assert.deepEqual(p.enabledProviders,['gemini','deepseek']);
 assert.equal(p.fixedRouter.agyModel,undefined);assert.equal(p.ollama,undefined);
 assert.throws(()=>adminAiPayload(new URLSearchParams()),/ít nhất một/);
 const html=adminAiPicker({enabledProviders:['agy'],gemini:{hasKey:true}});
 assert.ok(html.includes('data-provider-fields="gemini" disabled hidden'));
 assert.ok(!html.includes('fake-test-key'));
});
