import {adminAiPicker,mountAdminAiPicker} from './admin-ai-picker.js';
import {esc} from './core.js';
import {markAiSettingsSaved} from './ai-settings-guard.js';
import {renderRoleRoutingTableHTML} from './connections.js';
import {workspaceHeaders} from './storage.js';

export function serverAiSummary(status={}){
 const config=status.config||{},router=config.fixedRouter||{};
 if(Array.isArray(config.enabledProviders)&&config.enabledProviders.length){
  const names={agy:'AGY',deepseek:'DeepSeek / Cổng API',gemini:'Gemini',ollama:'Ollama'};
  const selected=config.enabledProviders,first=selected[0],check=selected[1]||first;
  const models={agy:[router.agyModel,router.agyFastModel],deepseek:[config.deepseek?.model,config.deepseek?.reasonerModel],gemini:[config.gemini?.model,config.gemini?.checkModel],ollama:[config.ollama?.model,config.ollama?.checkModel]};
  return {configured:true,available:false,provider:selected.map(id=>names[id]).join(' + '),model:models[first]?.[0],reviewModel:models[check]?.[1]||models[check]?.[0]};
 }
 const remote=router.enabled!==false;
 const agyOnly=config.routes?.generate==='agy'&&(config.routes?.check||'agy')==='agy';
 // In managed mode availability is a server-side concern. Do not gate the
 // teacher's one-click action on whether this browser can see a configured key.
 if(status.managedAi===true)return {configured:true,available:Boolean(router.agyAvailable||config.deepseek?.hasKey||config.gemini?.hasKey||status.aiProvider==='ollama'),provider:'Bộ điều phối AI của hệ thống',model:router.agyModel||config.deepseek?.model||config.gemini?.model||config.ollama?.model||'',reviewModel:agyOnly?(router.agyFastModel||router.agyModel||''):(config.deepseek?.reasonerModel||config.gemini?.checkModel||config.ollama?.checkModel||router.agyFastModel||'')};
 if(remote&&router.agyAvailable)return {configured:true,provider:'AI do máy chủ điều phối',model:router.agyModel,reviewModel:!agyOnly&&config.deepseek?.hasKey?config.deepseek.reasonerModel:(router.agyFastModel||router.agyModel)};
 if(remote&&config.deepseek?.hasKey)return {configured:true,provider:'DeepSeek / API của hệ thống',model:config.deepseek.model,reviewModel:config.deepseek.reasonerModel};
 if((remote||config.routes?.generate==='gemini')&&config.gemini?.hasKey&&config.gemini?.freeTierConfirmed)return {configured:true,provider:'Gemini của hệ thống',model:config.gemini.model,reviewModel:config.gemini.checkModel};
 if(status.aiProvider==='ollama'&&config.ollama?.model)return {configured:true,provider:'Ollama cục bộ · dự phòng cuối',model:config.ollama.model,reviewModel:config.ollama.checkModel||config.ollama.model};
 return {configured:false,provider:'Chưa cấu hình API của hệ thống',model:'',reviewModel:''};
}

export function managedAiSettings(status={}){
 const summary=serverAiSummary(status),admin=status.admin===true;
 const ds=status.config?.deepseek||{};
 return `<section class="server-ai-panel"><div class="server-ai-banner ${summary.configured?'is-configured':''}"><span class="server-ai-dot" aria-hidden="true"></span><div><strong>${status.config?.enabledProviders?.length?'Các dịch vụ AI đang được chọn':summary.available?'Bộ điều phối AI đã sẵn sàng':'Đang chờ dịch vụ AI của hệ thống'}</strong><p>${admin?'Quản trị viên quản lý kết nối tại backend. Giáo viên không cần nhập API hoặc cài AGY.':'Bạn chỉ cần bấm “Soạn đề theo ma trận”. Không cần biết API hay AGY.'}</p><small>${admin?'Hãy kiểm tra kết nối trước khi đưa cho giáo viên sử dụng.':'Nếu hệ thống báo chưa sẵn sàng, quản trị viên cần bật dịch vụ dùng chung.'}</small></div></div>
 <div class="server-ai-flow" aria-label="Các dịch vụ AI đã chọn">${(status.config?.enabledProviders||['agy','deepseek','gemini','ollama']).map((id,i)=>`<span>${i+1}. ${esc({agy:'AGY',deepseek:'DeepSeek / Cổng API',gemini:'Gemini',ollama:'Ollama'}[id])}</span>`).join('')}</div>
 <p class="hint">Bạn chỉ cần bấm “Soạn đề theo ma trận”. Không cần nhập khóa API. Hệ thống tự chọn kênh và chuyển dự phòng khi lỗi. Khi có đủ dịch vụ khác họ model, hệ thống ưu tiên kiểm chéo; nếu chỉ có một dịch vụ thì giải lại trong lượt riêng.</p>
 ${admin?`<p class="hint">AGY: ${status.config?.fixedRouter?.agyAvailable?'Đã tìm thấy tệp chạy':'Chưa tìm thấy tệp chạy'}. Backend dò PATH, thư mục cài đặt và Registry trên Windows; không dò được máy giáo viên qua trình duyệt khi backend chạy ở máy chủ khác. Tìm thấy tệp chưa có nghĩa đã đăng nhập hoặc còn quota.</p>`:''}
 <details class="server-ai-details"><summary>Chi tiết trạng thái và phân công model</summary><dl class="server-ai-facts"><div><dt>Dịch vụ</dt><dd>${esc(summary.provider)}</dd></div><div><dt>Model soạn đề</dt><dd>${esc(summary.model||'Tự chọn ở backend')}</dd></div><div><dt>Model kiểm tra</dt><dd>${esc(summary.reviewModel||'Tự chọn ở backend')}</dd></div><div><dt>Kết nối</dt><dd>${summary.available?'Backend tự điều phối':'Do quản trị viên thiết lập'}</dd></div></dl>
 <div id="role-routing-host">${renderRoleRoutingTableHTML(status.config||{})}</div></details>
 <p class="hint">AI soạn và tự kiểm theo ma trận. Bạn xem lại bản đề trước khi chấp nhận lưu.</p>
 ${admin?adminAiPicker(status.config||{}):'<p class="server-ai-member-note">Kết nối này do quản trị viên quản lý. Nếu không soạn được đề, hãy báo quản trị viên kiểm tra dịch vụ AI.</p>'}</section>`;
}

export function serverAiPayload(form){
 const data=new FormData(form),official=data.get('service')==='deepseek';
 const url=String(data.get('url')||'').trim();
 if(official&&new URL(url).hostname!=='api.deepseek.com')throw Error('DeepSeek chính thức dùng địa chỉ https://api.deepseek.com/v1. Với nhà cung cấp khác, chọn Cổng API tương thích OpenAI.');
 return {saveLocally:data.has('remember'),deepseek:{url,model:String(data.get('model')||'').trim(),reasonerModel:String(data.get('reviewModel')||'').trim(),key:String(data.get('key')||'').trim(),crossModel:'',backupModels:[]},fixedRouter:{enabled:true}};
}

export function mountManagedAiSettings({status,onAdvanced,onSaved}){
 if(!document.getElementById('server-ai-style')){
  const style=document.createElement('style');style.id='server-ai-style';style.textContent=`.server-ai-panel{max-width:700px;margin:auto;font:15px/1.6 system-ui,sans-serif}.server-ai-banner{display:flex;gap:12px;background:#fff7e8;border:1px solid #eddbb9;border-radius:14px;padding:18px}.server-ai-banner.is-configured{background:#edf8f3;border-color:#c6e5d7}.server-ai-banner p{margin:4px 0}.server-ai-banner small{color:#657587}.server-ai-dot{width:11px;height:11px;flex:none;background:#c8851b;border-radius:50%;margin-top:8px}.is-configured .server-ai-dot{background:#228361}.server-ai-flow{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin:20px 0;color:#526b83;font-size:13px}.server-ai-flow span{padding:5px 10px;background:#f1f5fa;border-radius:8px}.server-ai-facts{display:grid;grid-template-columns:1fr 1fr;gap:12px}.server-ai-facts>div{padding:12px;border:1px solid #dce5ef;border-radius:10px}.server-ai-facts dt{font-size:12px;color:#697c8c}.server-ai-facts dd{margin:4px 0 0;font-weight:600;overflow-wrap:anywhere}#server-ai-form{border-top:1px solid #dde6f0;margin-top:20px;padding-top:6px}#server-ai-form label{display:flex;flex-direction:column;gap:5px;margin:12px 0;font-weight:600}#server-ai-form label.consent{flex-direction:row;align-items:center;font-weight:400}#server-ai-form label small{font-weight:400;color:#647788}#server-ai-form input,#server-ai-form select{box-sizing:border-box;width:100%;padding:10px 12px;min-width:0;font:inherit;border:1px solid #cbd9e7;border-radius:9px}#server-ai-form input[type=checkbox]{width:auto}.server-ai-actions{display:flex;gap:8px;flex-wrap:wrap}.server-ai-result[data-error=true]{color:#b24228}.server-ai-result[data-error=false]{color:#137759}@media(max-width:500px){.server-ai-facts{grid-template-columns:1fr}}`;
  document.head.append(style);
 }
 const form=document.getElementById('server-ai-form');if(!form)return;
 if(form.dataset.providerPicker)return mountAdminAiPicker(form,{onAdvanced,onSaved});
 const result=form.querySelector('[role=status]'),test=form.querySelector('[data-server-ai-test]');
 const snapshot=()=>JSON.stringify([...new FormData(form)]);
 let savedSnapshot=snapshot(),busy=false,hasSavedKey=Boolean(status.config?.deepseek?.hasKey);
 const setBusy=value=>{busy=value;test.disabled=value||!hasSavedKey;form.querySelector('[type=submit]').disabled=value;};
 const show=(message,error=false)=>{result.textContent=message;result.dataset.error=String(error);};
 const request=async(url,body)=>{
  const response=await fetch(url,{method:'POST',headers:{...workspaceHeaders(),'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();if(!response.ok)throw Error(data?.error||data?.detail?.message||'Máy chủ chưa xử lý được yêu cầu.');return data;
 };
 form.elements.service.onchange=()=>{
  if(form.elements.service.value==='deepseek'){form.elements.url.value='https://api.deepseek.com/v1';form.elements.model.value='deepseek-v4-pro';form.elements.reviewModel.value='deepseek-v4-pro';}
  else{form.elements.url.value='';form.elements.url.focus();}
 };
 const saveCurrent=async()=>{await request('/api/config',serverAiPayload(form));form.elements.key.value='';form.elements.key.required=false;hasSavedKey=true;savedSnapshot=snapshot();markAiSettingsSaved(form);await onSaved?.();};
 form.onsubmit=async event=>{event.preventDefault();event.stopPropagation();if(busy)return;setBusy(true);show('Đang lưu cấu hình ở backend…');try{
  await saveCurrent();show('Đã lưu. Bấm Kiểm tra kết nối để xác nhận dịch vụ phản hồi.');
 }catch(error){show(error.message,true);}finally{setBusy(false);}};
 test.onclick=async()=>{if(busy)return;if(snapshot()!==savedSnapshot&&!form.reportValidity()){show('Kiểm tra các ô cấu hình trước khi thử kết nối.',true);return;}setBusy(true);show('Backend đang gửi yêu cầu thử tới dịch vụ AI…');try{
  if(snapshot()!==savedSnapshot)await saveCurrent();
  const response=await request('/api/providers/deepseek/test',{testChat:true});
  show(response.ok?'Kết nối thành công. Dịch vụ AI đã phản hồi yêu cầu thử.':response.message||response.error||'Dịch vụ chưa phản hồi hợp lệ.',!response.ok);
 }catch(error){show(/Failed to fetch|NetworkError|Load failed/i.test(error.message||'')?'Mất kết nối với backend. Kiểm tra máy chủ còn chạy rồi thử lại.':error.message,true);}finally{setBusy(false);}};
 form.querySelector('[data-server-ai-advanced]').onclick=onAdvanced;
}

export function requireMatrixJob(value,expectedId){
 if(!value||typeof value!=='object'||typeof value.jobId!=='string'||!value.jobId.trim()||!['running','complete','failed','cancelled','early_stopped'].includes(value.status)||expectedId&&value.jobId!==expectedId){
  throw Error('Máy chủ chưa trả về mã tác vụ soạn đề hợp lệ. Tải lại trạng thái; không cần nhập khóa API.');
 }
 return value;
}
