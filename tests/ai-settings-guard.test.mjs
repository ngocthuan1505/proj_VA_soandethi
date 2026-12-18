import test from 'node:test';
import assert from 'node:assert/strict';
import {protectAiSettingsDialog,allowAiSettingsClose,markAiSettingsSaved} from '../assets/ui/ai-settings-guard.js';

test('Thiết lập chưa lưu được giữ khi hủy đóng; lưu xong đóng không hỏi lại',()=>{
 const field={name:'key',type:'password',value:'',checked:false};
 const form={elements:[field]},dialog={querySelector:()=>form};
 let prompts=0;
 globalThis.window={confirm:()=>{prompts++;return false;}};
 try{
  protectAiSettingsDialog(dialog);
  assert.equal(allowAiSettingsClose(dialog),true);
  field.value='fixture-not-a-real-key';
  assert.equal(allowAiSettingsClose(dialog),false);
  assert.equal(field.value,'fixture-not-a-real-key');
  field.value='';markAiSettingsSaved(form);
  assert.equal(allowAiSettingsClose(dialog),true);
  assert.equal(prompts,1);
 }finally{delete globalThis.window;}
});
