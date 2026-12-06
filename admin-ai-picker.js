import {esc} from './core.js';
import {workspaceHeaders} from './storage.js';
import {markAiSettingsSaved} from './ai-settings-guard.js';
const services=[['agy','AGY trên máy chủ','Dùng phiên đăng nhập trên máy chủ, không cần API key.'],['deepseek','DeepSeek / Cổng API','Dùng khóa của DeepSeek hoặc cổng tương thích OpenAI.'],['gemini','Gemini API','Chỉ cần một khóa chính. Khóa dự phòng là tùy chọn.'],['ollama','Ollama trên máy chủ','Dùng model đã cài trên máy chủ, không cần API key.']];
const input=(name,label,value='',extra='')=>`<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
export function adminAiPicker(config={}){
 const g=config.gemini||{},d=config.deepseek||{},a=config.fixedRouter||{},o=config.ollama||{};
 const enabled=config.enabledProviders||services.filter(([id])=>id==='agy'?a.agyAvailable:id==='deepseek'?d.hasKey:id==='gemini'?g.hasKey:false).map(([id])=>id);
 if(!enabled.length)enabled.push('gemini');
 const select=(name,label,value,choices)=>`<label>${label}<select name="${name}">${[...new Set([value,...(choices||[])])].filter(Boolean).map(v=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
 const fields={
  agy:select('agy-model','Model AGY',a.agyModel||'gemini-4-hydrogen-medium',a.agyRecommendedModels)+input('agy-path','Đường dẫn CLI (để trống để tự tìm)',a.agyCustomPath||''),
  deepseek:input('ds-url','Địa chỉ API',d.customGatewayConfigured?'':d.url||'https://api.deepseek.com/v1','type="url" placeholder="Để trống để giữ cổng đã lưu"')+input('ds-model','Model soạn đề',d.model||'deepseek-flash','required')+input('ds-check','Model kiểm tra (có thể giống model soạn)',d.reasonerModel||d.model||'deepseek-v4-pro','required')+input('ds-key','Khóa API','',`type="password" autocomplete="off" placeholder="${d.hasKey?'Đã lưu khóa — để trống để giữ':'Nhập khóa của dịch vụ này'}" ${d.hasKey?'':'required'}`),
  gemini:select('g-model','Model soạn đề',g.model||'gemini-4-hydrogen',g.models)+select('g-check','Model kiểm tra (có thể giống model soạn)',g.checkModel||g.model||'gemini-4-hydrogen',g.models)+input('g-key','Khóa Gemini chính','',`type="password" autocomplete="off" placeholder="${g.hasKey?'Đã lưu khóa — để trống để giữ':'Nhập một khóa Gemini'}" ${g.hasKey?'':'required'}`)+input('g-backup','Khóa dự phòng (không bắt buộc)','','type="password" autocomplete="off"')+`<label class="consent"><input type="checkbox" name="g-consent" ${g.freeTierConfirmed?'checked':''} required> Tôi xác nhận các khóa Gemini đang dùng ở mức miễn phí hợp lệ.</label>`,
  ollama:input('o-model','Model Ollama đã cài',o.model||'qwen3:8b','required')
 };
 return `<form id="server-ai-form" data-provider-picker="1"><h3>Cấu hình dành cho quản trị viên</h3><p>Chọn ít nhất một dịch vụ. Chỉ các mục được bật mới được sử dụng; không cần nhập khóa cho dịch vụ khác.</p>${services.map(([id,label,hint])=>`<section class="settings-section"><label class="consent"><input type="checkbox" name="enabled" value="${id}" ${enabled.includes(id)?'checked':''}><b>${label}</b></label><p class="hint">${hint}</p><fieldset data-provider-fields="${id}" ${enabled.includes(id)?'':'disabled hidden'} style="border:0;padding:0;margin:0">${fields[id]}</fieldset></section>`).join('')}<p class="hint">Khi chỉ có một dịch vụ, hệ thống giải lại bằng một lượt riêng; đây không phải kiểm chéo giữa hai họ model. Nhiều dịch vụ giúp có thêm lựa chọn dự phòng.</p><label class="consent"><input type="checkbox" name="remember" ${config.saveLocally?'checked':''} ${config.persistence?.available?'':'disabled'}> Ghi nhớ cấu hình mã hóa trên máy chủ</label><p class="hint">Kiểm tra kết nối từng dịch vụ trong Tùy chọn nâng cao nếu cần.</p><div class="server-ai-actions"><button class="primary" type="submit">Lưu các dịch vụ đã chọn</button><button type="button" data-server-ai-advanced>Tùy chọn nâng cao</button></div><p role="status" class="server-ai-result" aria-live="polite"></p></form>`;
}
export function adminAiPayload(data){
 const enabled=data.getAll('enabled');if(!enabled.length)throw Error('Hãy chọn ít nhất một dịch vụ AI.');
 const value=name=>String(data.get(name)||'').trim();
 const body={enabledProviders:enabled,saveLocally:data.has('remember'),fixedRouter:{enabled:true},routes:{generate:enabled[0],check:enabled[1]||enabled[0]}};
 if(enabled.includes('agy'))Object.assign(body.fixedRouter,{agyModel:value('agy-model'),agyFastModel:value('agy-model'),agyCustomPath:value('agy-path')});
 if(enabled.includes('deepseek'))body.deepseek={...(value('ds-url')?{url:value('ds-url')}:{}),model:value('ds-model'),reasonerModel:value('ds-check'),key:value('ds-key')};
 if(enabled.includes('gemini'))body.gemini={model:value('g-model'),checkModel:value('g-check'),key:value('g-key'),backupKey:value('g-backup'),freeTierConfirmed:data.has('g-consent')};
 if(enabled.includes('ollama'))body.ollama={model:value('o-model'),checkModel:value('o-model')};
 return body;
}
export function mountAdminAiPicker(form,{onAdvanced,onSaved}){
 const status=form.querySelector('[role=status]');
 form.addEventListener('change',()=>form.querySelectorAll('[data-provider-fields]').forEach(group=>{
  const checked=[...form.querySelectorAll('[name=enabled]:checked')].some(n=>n.value===group.dataset.providerFields);
  group.hidden=group.disabled=!checked;
 }));
 form.querySelector('[data-server-ai-advanced]').onclick=onAdvanced;
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();const button=form.querySelector('[type=submit]');button.disabled=true;
  try{
   const payload=adminAiPayload(new FormData(form));
   const response=await fetch('/api/config',{method:'POST',headers:{...workspaceHeaders(),'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const result=await response.json();if(!response.ok)throw Error(result.error||result.detail?.message||'Chưa lưu được cấu hình.');
   form.querySelectorAll('input[type=password]').forEach(n=>{if(n.value){n.value='';n.required=false;n.placeholder='Đã lưu khóa — để trống để giữ';}});
   markAiSettingsSaved(form);await onSaved?.();status.textContent='Đã lưu các dịch vụ đã chọn. Chỉ những dịch vụ này được dùng để xử lý AI.';status.dataset.error='false';
  }catch(error){status.textContent=error.message;status.dataset.error='true';}finally{button.disabled=false;}
 };
}
