import {esc} from './core.js';
import {markAiSettingsSaved} from './ai-settings-guard.js';
import {renderRoleRoutingTableHTML} from './connections.js';
import {workspaceHeaders} from './storage.js';

export function serverAiSummary(status={}){
 const config=status.config||{},router=config.fixedRouter||{};
 const remote=router.enabled!==false;
 const agyOnly=config.routes?.generate==='agy'&&(config.routes?.check||'agy')==='agy';
 const enabledList=Array.isArray(config.enabledProviders)?config.enabledProviders.map(p=>String(p||'').trim()).filter(Boolean):[];
 const enabled=enabledList.length?new Set(enabledList):null;
 const allow=id=>!enabled||enabled.has(id);
 const agyReady=allow('agy')&&Boolean(router.agyAvailable);
 const deepseekReady=allow('deepseek')&&Boolean(config.deepseek?.hasKey);
 const geminiReady=allow('gemini')&&Boolean(config.gemini?.hasKey)&&(status.managedAi===true||Boolean(config.gemini?.freeTierConfirmed));
 const ollamaReady=allow('ollama')&&status.aiProvider==='ollama'&&(status.managedAi===true||Boolean(config.ollama?.model));
 // In managed mode availability is a server-side concern. Do not gate the
 // teacher's one-click action on whether this browser can see a configured key.
 if(status.managedAi===true){
  const configured=Boolean(agyReady||deepseekReady||geminiReady||ollamaReady);
  return {
   configured:true,
   available:Boolean(configured||(!enabled&&status.ai)),
   provider:'Bộ điều phối AI của hệ thống',
   model:(agyReady&&router.agyModel)||(deepseekReady&&config.deepseek?.model)||(geminiReady&&config.gemini?.model)||(ollamaReady&&config.ollama?.model)||(allow('agy')&&router.agyModel)||(allow('deepseek')&&config.deepseek?.model)||(allow('gemini')&&config.gemini?.model)||(allow('ollama')&&config.ollama?.model)||'',
   reviewModel:agyOnly&&allow('agy')?(router.agyFastModel||router.agyModel||''):((deepseekReady&&config.deepseek?.reasonerModel)||(geminiReady&&config.gemini?.checkModel)||(ollamaReady&&config.ollama?.checkModel)||(agyReady&&router.agyFastModel)||(allow('deepseek')&&config.deepseek?.reasonerModel)||(allow('gemini')&&config.gemini?.checkModel)||(allow('ollama')&&config.ollama?.checkModel)||(allow('agy')&&router.agyFastModel)||''),
  };
 }
 if(remote&&agyReady)return {configured:true,available:true,provider:'AI do máy chủ điều phối',model:router.agyModel,reviewModel:!agyOnly&&deepseekReady?config.deepseek.reasonerModel:(router.agyFastModel||router.agyModel)};
 if(remote&&deepseekReady)return {configured:true,available:true,provider:'DeepSeek / API của hệ thống',model:config.deepseek.model,reviewModel:config.deepseek.reasonerModel};
 if((remote||config.routes?.generate==='gemini')&&geminiReady)return {configured:true,available:true,provider:'Gemini của hệ thống',model:config.gemini.model,reviewModel:config.gemini.checkModel};
 if(ollamaReady)return {configured:true,available:true,provider:'Ollama cục bộ · dự phòng cuối',model:config.ollama.model,reviewModel:config.ollama.checkModel||config.ollama.model};
 return {configured:false,available:false,provider:'Chưa cấu hình API của hệ thống',model:'',reviewModel:''};
}

export function managedAiSettings(status={}){
 const summary=serverAiSummary(status),admin=status.admin===true,isShared=status.managedAi===true||status.teamMode===true;
 const ds=status.config?.deepseek||{};
 const defaultDsModel=ds.hasKey&&ds.customGatewayConfigured&&!ds.model?'deepseek-v4.1-flash':(ds.hasKey?(ds.model||'deepseek-v4.1-flash'):'deepseek-v4-pro');
 const defaultDsReview=ds.hasKey&&ds.customGatewayConfigured&&!ds.reasonerModel?'deepseek-v4.1-flash':(ds.hasKey?(ds.reasonerModel||defaultDsModel):'deepseek-v4-pro');
 const scopeNote=isShared
  ?'Chế độ máy dùng chung (nhà trường / nhóm): kết nối AI do quản trị viên thiết lập sẵn.'
  :'Chế độ điều phối dùng chung: khác với máy cá nhân tự nhập khóa, kết nối được quản lý tập trung tại hệ thống.';
 return `<section class="server-ai-panel"><div class="server-ai-banner ${summary.configured?'is-configured':''}"><span class="server-ai-dot" aria-hidden="true"></span><div><strong>${summary.available?'Bộ điều phối AI đã sẵn sàng':'Đang chờ dịch vụ AI của hệ thống'}</strong><p>${admin?'Quản trị viên quản lý kết nối dùng chung cho giáo viên. Thầy cô không cần tự nhập khóa hay cài thêm phần mềm.':'Bạn chỉ cần bấm “Soạn đề theo ma trận”. Không cần nhập khóa API hay cài đặt kỹ thuật.'}</p><small>${admin?'Hãy kiểm tra kết nối trước khi đưa cho giáo viên sử dụng.':'Nếu hệ thống báo chưa sẵn sàng, quản trị viên cần bật dịch vụ dùng chung.'}</small><small style="display:block;margin-top:4px">${esc(scopeNote)}</small></div></div>
 <p class="hint">Bạn chỉ cần bấm “Soạn đề theo ma trận”. Không cần nhập khóa API. Hệ thống tự động chuyển kênh dự phòng khi bận hoặc quá tải, và kiểm tra đối chiếu bằng kênh độc lập.</p>
 <dl class="server-ai-facts"><div><dt>Kênh đang dùng</dt><dd>${esc(summary.provider)}</dd></div><div><dt>Kênh soạn chính</dt><dd>${esc(summary.available?'Hệ thống tự chọn phù hợp':'Chờ thiết lập')}</dd></div><div><dt>Kênh kiểm tra</dt><dd>${esc(summary.available?'Đối chiếu độc lập tự động':'Chờ thiết lập')}</dd></div><div><dt>Phạm vi</dt><dd>${isShared?'Máy dùng chung (quản trị viên quản lý)':'Điều phối dùng chung'}</dd></div></dl>
 <details class="poc-advanced"><summary>Cấu hình định tuyến &amp; thông số nâng cao</summary>
  <div class="server-ai-flow" aria-label="Thứ tự ưu tiên AI" style="margin-top:8px"><span>1. AGY tự tìm trên máy hệ thống</span><b>→</b><span>2. DeepSeek</span><b>→</b><span>3. Gemini + dự phòng</span><b>→</b><span>4. Ollama</span></div>
  ${admin?`<p class="hint">Tình trạng AGY: ${status.config?.fixedRouter?.agyAvailable?'Đã phát hiện trên máy này':'Chưa phát hiện trên máy này'}. Hệ thống tự tìm trên máy đang chạy ứng dụng (nếu dùng máy chủ từ xa thì không quét sang máy cá nhân của giáo viên).</p>`:''}
  <dl class="server-ai-facts" style="margin:8px 0"><div><dt>Model soạn đề</dt><dd>${esc(summary.model||'Tự chọn tại hệ thống')}</dd></div><div><dt>Model kiểm tra</dt><dd>${esc(summary.reviewModel||'Tự chọn tại hệ thống')}</dd></div></dl>
  <div id="role-routing-host">${renderRoleRoutingTableHTML(status.config||{})}</div>
 </details>
 <p class="hint">AI soạn và tự kiểm theo ma trận. Thầy cô xem lại bản đề trước khi xác nhận lưu.</p>
 ${admin?`<form id="server-ai-form"><h3>Cấu hình dành cho quản trị viên</h3><p class="hint">Chỉ thiết lập một lần cho hệ thống. Giáo viên dùng chung kết nối và không nhìn thấy khóa.</p>
 <label>Dịch vụ<select name="service"><option value="deepseek" ${!ds.customGatewayConfigured?'selected':''}>DeepSeek chính thức</option><option value="gateway" ${ds.customGatewayConfigured?'selected':''}>Cổng API tương thích mở rộng</option></select></label>
 <label>Địa chỉ dịch vụ<input name="url" type="url" required value="${esc(ds.customGatewayConfigured?'':ds.url||'https://api.deepseek.com/v1')}" placeholder="https://api.example.com/v1" spellcheck="false"><small data-api-url-help>${ds.customGatewayConfigured?'Địa chỉ cổng riêng đang được ẩn. Nhập lại để thay cấu hình.':'Dùng địa chỉ chính thức do nhà cung cấp công bố.'}</small></label>
 <details class="poc-advanced" style="margin:8px 0"><summary>Tên mô hình nâng cao (không bắt buộc chỉnh)</summary>
  <div class="grid2"><label>Model soạn đề<input name="model" required value="${esc(defaultDsModel)}" spellcheck="false"></label><label>Model kiểm tra<input name="reviewModel" required value="${esc(defaultDsReview)}" spellcheck="false"></label></div>
 </details>
 <label>Khóa API<input name="key" type="password" autocomplete="off" placeholder="${ds.hasKey?'Đã có khóa ở hệ thống — để trống để giữ':'Dán khóa API của hệ thống'}" ${ds.hasKey?'':'required'}></label>
 <label class="consent"><input name="remember" type="checkbox" ${status.config?.saveLocally?'checked':''} ${status.config?.persistence?.available?'':'disabled'}> Ghi nhớ mã hóa trên máy chủ Windows này</label>
 <p class="hint">Khóa luôn được giữ bảo mật phía máy chủ và không gửi về trình duyệt của giáo viên.</p>
 <div class="server-ai-actions"><button type="submit" class="primary">Lưu kết nối hệ thống</button><button type="button" data-server-ai-test ${ds.hasKey?'':'disabled'}>Kiểm tra kết nối</button><button type="button" data-server-ai-advanced>Thiết lập nâng cao</button></div>
 <p class="server-ai-result" role="status" aria-live="polite"></p></form>`:'<p class="server-ai-member-note">Kết nối này do quản trị viên quản lý. Nếu chưa soạn được bằng AI, thầy cô hãy báo quản trị viên kiểm tra giúp.</p>'}</section>`;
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
  else{form.elements.url.value='';form.elements.model.value='deepseek-v4.1-flash';form.elements.reviewModel.value='deepseek-v4.1-flash';form.elements.url.focus();}
 };
 const saveCurrent=async()=>{await request('/api/config',serverAiPayload(form));form.elements.key.value='';form.elements.key.required=false;hasSavedKey=true;savedSnapshot=snapshot();markAiSettingsSaved(form);await onSaved?.();};
 form.onsubmit=async event=>{event.preventDefault();event.stopPropagation();if(busy)return;setBusy(true);show('Đang lưu cấu hình hệ thống…');try{
  await saveCurrent();show('Đã lưu. Bấm Kiểm tra kết nối để xác nhận dịch vụ phản hồi.');
 }catch(error){show(error.message,true);}finally{setBusy(false);}};
 test.onclick=async()=>{if(busy)return;if(snapshot()!==savedSnapshot&&!form.reportValidity()){show('Kiểm tra các ô cấu hình trước khi thử kết nối.',true);return;}setBusy(true);show('Hệ thống đang kiểm tra kết nối tới dịch vụ AI…');try{
  if(snapshot()!==savedSnapshot)await saveCurrent();
  const response=await request('/api/providers/deepseek/test',{testChat:true});
  show(response.ok?'Kết nối thành công. Dịch vụ AI đã phản hồi yêu cầu thử.':response.message||response.error||'Dịch vụ chưa phản hồi hợp lệ.',!response.ok);
 }catch(error){show(/Failed to fetch|NetworkError|Load failed/i.test(error.message||'')?'Mất kết nối với máy chủ. Kiểm tra ứng dụng còn chạy rồi thử lại.':error.message,true);}finally{setBusy(false);}};
 form.querySelector('[data-server-ai-advanced]').onclick=onAdvanced;
}

export function requireMatrixJob(value,expectedId){
 if(!value||typeof value!=='object'||typeof value.jobId!=='string'||!value.jobId.trim()||!['running','complete','failed','cancelled','early_stopped'].includes(value.status)||expectedId&&value.jobId!==expectedId){
  throw Error('Máy chủ chưa trả về mã tác vụ soạn đề hợp lệ. Tải lại trạng thái; không cần nhập khóa API.');
 }
 return value;
}
