const snapshots=new WeakMap();
const selector='#connections-form, #server-ai-form';
const snapshot=form=>JSON.stringify([...form.elements].filter(n=>n.name).map(n=>[n.name,n.type==='checkbox'||n.type==='radio'?n.checked:n.value]));
export function protectAiSettingsDialog(dialog){
 const form=dialog.querySelector(selector);if(form)snapshots.set(form,snapshot(form));
}
export function markAiSettingsSaved(form){if(form)snapshots.set(form,snapshot(form));}
export function isAiSettingsDialog(dialog){return Boolean(dialog?.querySelector(selector));}
export function allowAiSettingsClose(dialog){
 const form=dialog?.querySelector(selector);
 if(!form||snapshots.get(form)===snapshot(form))return true;
 return window.confirm('Bạn có thay đổi thiết lập AI chưa lưu. Đóng và bỏ các thay đổi này? Chọn Hủy để tiếp tục chỉnh sửa.');
}
if(typeof window!=='undefined')window.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const dialogs=[...document.querySelectorAll('dialog[open]')],dialog=dialogs.at(-1);
 if(!isAiSettingsDialog(dialog))return;
 event.preventDefault();event.stopImmediatePropagation();
 if(allowAiSettingsClose(dialog))dialog.close();
},true);
