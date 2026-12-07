import {AI_PROVIDERS,CLOUD_PROVIDERS,PROVIDER_INFO} from './ai-providers.js';
import {esc} from './core.js';

export const DEFAULT_AGY_ORCHESTRATOR_MODEL='gemini-4-hydrogen-medium';
export const DEFAULT_AGY_FAST_MODEL='gemini-4-hydrogen-medium';
export const AGY_RECOMMENDED_MODELS=[
 'gemini-4-hydrogen-medium',
 'gemini-4-hydrogen-low',
 'gemini-4-hydrogen-high',
 'gemini-4-neon-medium',
 'gemini-pro-orchestrator-neon',
];
const AGY_EFFORT_OPTIONS=[
 ['low','Thấp (phản hồi nhanh, tiết kiệm hạn mức)'],
 ['medium','Trung bình (cân bằng — mặc định)'],
 ['high','Cao (suy luận sâu & tự sửa)'],
 ['xhigh','Rất cao (đề chuyên sâu)'],
 ['max','Tối đa'],
];

function enabledProvidersFieldHTML(config){
 return Array.isArray(config?.enabledProviders)?`<input type="hidden" name="enabledProviders" value="${esc(JSON.stringify(config.enabledProviders))}">`:'';
}

export function connectionSettings(config){
 if(config.localPoC)return pocConnectionSettings(config);
 const providerCard=p=>{const x=config[p]||{},info=PROVIDER_INFO[p];return `<section class="settings-section provider-card" data-provider-card="${p}"><h3>${esc(info.label)}</h3><label>${p==='greennode'?'Địa chỉ máy chủ JupyterLab':'Địa chỉ API'}<input name="${p}-url" value="${esc(x.url||info.url)}" spellcheck="false"></label><label>Tên mô hình<input name="${p}-model" value="${esc(x.model||'')}" list="${p}-models" placeholder="Kiểm tra kết nối rồi chọn mã mô hình" spellcheck="false"><datalist id="${p}-models"></datalist></label>${p!=='ollama'?`<label>${p==='greennode'?'Mã truy cập (nếu máy chủ yêu cầu)':'Khóa API'}<input name="${p}-key" type="password" autocomplete="off" placeholder="${x.hasKey?'Đã có khóa trong phiên — để trống để giữ':p==='greennode'?'Để trống nếu máy chủ không yêu cầu':'Chưa nhập khóa'}"></label><label class="consent"><input type="checkbox" name="${p}-clear-key"> Xóa khóa khỏi phiên</label>`:''}${p==='gemini'?'<p class="hint">Gợi ý cho kiểm tra đề: <b>gemini-3.8-flash</b> (bản ổn định). Cần thử sinh nội dung thật với khóa đang dùng.</p>':''}${info.keyURL?`<a href="${info.keyURL}" target="_blank" rel="noopener noreferrer">Mở trang lấy khóa API</a>`:''}<button type="button" data-action="test-provider" data-provider="${p}">Kiểm tra &amp; xem mô hình</button><div id="${p}-result" class="hint" role="status"></div></section>`;};
 return `<p class="hint">Chế độ cấu hình riêng theo phiên làm việc. Khóa kết nối không bao giờ được lưu vào đề thi hay tệp bản sao lưu.</p><form id="connections-form">${enabledProvidersFieldHTML(config)}<h3>Dịch vụ AI đám mây</h3><div class="grid3 cloud-provider-grid">${CLOUD_PROVIDERS.map(providerCard).join('')}</div><details class="local-connection-settings" open><summary>AI chạy tại máy &amp; máy chủ riêng</summary><div class="grid2">${['ollama','api','greennode'].map(providerCard).join('')}</div></details><h3 class="section-heading">Phân công mô hình theo tác vụ</h3><div class="grid3">${[['generate','Sinh đề'],['patch','Sửa vùng chọn'],['check','Giải lại / kiểm tra']].map(([task,label])=>`<label>${label}<select name="route-${task}">${AI_PROVIDERS.map(p=>`<option value="${p}" ${config.routes?.[task]===p?'selected':''}>${esc(PROVIDER_INFO[p].label)}</option>`).join('')}</select></label>`).join('')}</div><h3 class="section-heading">Tìm nguồn tham khảo trên web</h3><label>Dịch vụ tìm kiếm<select name="search-provider">${[['none','Chưa bật'],['bing','Bing RSS — không cần khóa'],['brave','Brave Search'],['searxng','Máy chủ SearXNG']].map(([id,label])=>`<option value="${id}" ${config.search?.provider===id?'selected':''}>${label}</option>`).join('')}</select></label><div class="grid2"><label>Địa chỉ SearXNG<input name="search-url" value="${esc(config.search?.url||'')}"></label><label>Khóa Brave<input type="password" name="search-key" autocomplete="off" placeholder="${config.search?.hasKey?'Đã có khóa trong phiên':'Chưa nhập'}"></label></div><div class="modal-foot"><button class="primary" type="submit">Lưu cấu hình</button></div></form>`;
}

function readFormData(form){
 if(form&&typeof form.get==='function'&&typeof form.has==='function')return form;
 try{return new FormData(form);}catch{
  const lookup=name=>{
   if(!form)return undefined;
   if(typeof form.elements?.namedItem==='function'){
    const el=form.elements.namedItem(name);
    if(!el)return undefined;
    if(el.type==='checkbox')return el.checked?el.value||'on':undefined;
    return el.value;
   }
   return form[name];
  };
  return {
   get:name=>{const v=lookup(name);return v===undefined||v===false?null:String(v);},
   has:name=>{const v=lookup(name);return v!==undefined&&v!==null&&v!==false;},
  };
 }
}

function parseEnabledProvidersValue(raw){
 if(Array.isArray(raw))return raw.flatMap(parseEnabledProvidersValue);
 if(raw===undefined||raw===null||raw===false)return [];
 const text=String(raw).trim();
 if(!text)return [];
 if(text.startsWith('[')){
  try{
   const parsed=JSON.parse(text);
   if(Array.isArray(parsed))return parsed.map(x=>String(x||'').trim()).filter(Boolean);
  }catch{}
 }
 return text.split(',').map(x=>x.trim()).filter(Boolean);
}

function readEnabledProviders(form,fd){
 if(Array.isArray(form?.enabledProviders))return [...new Set(form.enabledProviders.map(s=>String(s||'').trim()).filter(Boolean))];
 for(const key of ['enabledProviders','enabled-providers','enabled-provider']){
  const hasKey=(typeof fd.has==='function'&&fd.has(key))||(form&&typeof form==='object'&&!(form instanceof Map)&&Array.isArray(form[key]));
  const hasControl=typeof form?.elements?.namedItem==='function'&&Boolean(form.elements.namedItem(key));
  if(!hasKey&&!hasControl)continue;
  if(typeof fd.getAll==='function'){
   const all=fd.getAll(key).flatMap(parseEnabledProvidersValue);
   return [...new Set(all)];
  }
  const raw=typeof fd.get==='function'?fd.get(key):form?.[key];
  return [...new Set(parseEnabledProvidersValue(raw))];
 }
 const ds=form?.dataset?.enabledProviders;
 if(typeof ds==='string')return [...new Set(parseEnabledProvidersValue(ds))];
 return undefined;
}

export function connectionFormData(form){
 const fd=readFormData(form);
 const providers=Object.fromEntries(AI_PROVIDERS.map(p=>[p,{url:fd.get(p+'-url'),model:fd.get(p+'-model'),...(p!=='ollama'?{key:fd.get(p+'-key'),clearKey:fd.has(p+'-clear-key')}:{})}]));
 const poc=fd.has('poc-connection');
 if(poc){
  providers.gemini.freeTierConfirmed=fd.has('gemini-free-tier');
  providers.gemini.autoFallback=fd.has('gemini-auto-fallback');
  providers.gemini.checkModel=fd.get('gemini-check-model');
  providers.gemini.backupKey=fd.get('gemini-backup-key');
  providers.gemini.clearBackupKey=fd.has('gemini-clear-backup-key');
  providers.gemini.extraKeys=String(fd.get('gemini-extra-keys')||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  providers.gemini.clearExtraKeys=fd.has('gemini-clear-extra-keys');
  providers.ollama.checkModel=fd.get('ollama-check-model');
 }
 const rawDeepseekUrl=String(fd.get('deepseek-url')||'').trim();
 const deepseekUrlMasked=fd.has('deepseek-url-masked')&&!rawDeepseekUrl;
 const deepseekUrl=rawDeepseekUrl||'https://api.deepseek.com/v1';
 const deepseekModel=String(fd.get('deepseek-model')||'').trim();
 const deepseekReasonerModel=String(fd.get('deepseek-reasoner-model')||'').trim();
 const deepseekCrossModel=String(fd.get('deepseek-cross-model')||'').trim();
 const agyModel=String(fd.get('agy-model')||'').trim();
 const agyFastModel=String(fd.get('agy-fast-model')||'').trim();
 const agyEffort=String(fd.get('agy-effort')||'').trim();
 const hasAutoPilot=fd.has('auto-pilot-field')||fd.has('auto-pilot');
 const hasWorkspaceConsent=fd.has('workspace-ai-consent-field')||fd.has('workspace-ai-consent');
 const hasSearch=Boolean(fd.has('search-provider')&&fd.get('search-provider')!==null);
 const enabledProviders=readEnabledProviders(form,fd);
 return {
  ...providers,
  routes:Object.fromEntries(['generate','patch','check'].map(t=>[t,fd.get('route-'+t)])),
  ...(enabledProviders!==undefined?{enabledProviders}:{}),
  ...(poc?{
   saveLocally:fd.has('poc-save-local'),
   runBudget:{maxModelCalls:Number(fd.get('max-model-calls')),timeoutSeconds:Number(fd.get('run-timeout'))},
   deepseek:{
    ...(deepseekUrlMasked?{}:{url:deepseekUrl}),
    ...(deepseekModel?{model:deepseekModel}:{}),
    ...(deepseekReasonerModel?{reasonerModel:deepseekReasonerModel}:{}),
    ...(fd.has('deepseek-cross-model')?{crossModel:deepseekCrossModel}:{}),
    key:fd.get('deepseek-key')||'',
    clearKey:fd.has('deepseek-clear-key'),
    sessionLimitUsd:Number(fd.get('deepseek-session-limit')||0.5),
    totalLimitUsd:Number(fd.get('deepseek-total-limit')||5.0),
   },
   fixedRouter:{
    enabled:true,
    timePreset:fd.get('fixed-time-preset')||'standard',
    timeoutSeconds:Number(fd.get('fixed-timeout-seconds')||300),
    agyCustomPath:fd.get('agy-custom-path')||'',
    ...(agyModel?{agyModel}:{}),
    ...(agyFastModel?{agyFastModel}:{}),
    ...(agyEffort?{agyEffort}:{}),
    ...(hasAutoPilot?{autoPilot:fd.has('auto-pilot')}:{}),
    ...(hasWorkspaceConsent?{workspaceAiConsent:fd.has('workspace-ai-consent')}:{}),
   },
  }:{}),
  ...(hasSearch?{search:{provider:fd.get('search-provider'),url:fd.get('search-url'),key:fd.get('search-key')}}:{}),
 };
}

export function translateProviderErrorMessage(provider,raw){
 const msg=String(raw||'').trim();
 if(!msg)return '';
 if(provider==='ollama'&&/All connection attempts failed|Connection refused|ECONNREFUSED|WinError 10061/i.test(msg)){
  return 'Chưa bật dịch vụ Ollama tại máy (127.0.0.1:11434)';
 }
 if(/All connection attempts failed|ECONNREFUSED/i.test(msg)){
  return 'Chưa kết nối được tới dịch vụ tại máy (127.0.0.1:11434)';
 }
 return msg;
}

export function renderRoleRoutingTableHTML(config={},health=null){
 const fr=config?.fixedRouter||{},d=config?.deepseek||{},g=config?.gemini||{},oll=config?.ollama||{};
 const cb=health?.circuitBreaker||{};
 const agyModel=fr.agyModel||DEFAULT_AGY_ORCHESTRATOR_MODEL;
 const agyFast=fr.agyFastModel||DEFAULT_AGY_FAST_MODEL;
 const dsMain=d.model||'deepseek-chat';
 const dsReason=d.reasonerModel||'deepseek-reasoner';
 const gemMain=g.model||'gemini-2.5-flash';
 const ollMain=oll.model||'qwen3:4b';
 const cooldownBadge=families=>{
  for(const f of families){
   const st=cb[f];
   if(st?.requiresConfigChange)return {cls:'warn',text:'Lỗi xác thực · cần cập nhật kết nối'};
   if(st?.open)return {cls:'warn',text:`Tạm nghỉ ${st.cooldownRemainingSeconds||60}s · đã chuyển kênh dự phòng`};
  }
  return {cls:'ok',text:'Tự động chuyển kênh dự phòng'};
 };
 const rows=[
  {
   id:'gen-standard',
   role:'Soạn câu chuẩn (Nhận biết / Thông hiểu)',
   primary:`${agyFast} (AGY nhanh) / ${dsMain}`,
   fallbacks:[`DeepSeek (${dsMain})`, `Gemini (${gemMain})`, `Ollama (${ollMain})`],
   families:['agy_fast','deepseek_chat','gemini_flash'],
  },
  {
   id:'gen-hard-verify',
   role:'Câu vận dụng & Kiểm tra đối chiếu độc lập',
   primary:`${agyModel} (AGY) ↔ ${dsReason} (khác họ mô hình)`,
   fallbacks:[`DeepSeek (${dsMain})`, `Gemini (${gemMain})`, `Ollama (${ollMain})`],
   families:['agy_orchestrator','deepseek_reasoner','gemini_pro'],
  },
  {
   id:'ocr-sources',
   role:'Đọc ảnh / PDF & Trích nguồn tài liệu',
   primary:`${agyModel} (AGY) / Gemini (${gemMain})`,
   fallbacks:[`DeepSeek (${dsMain})`, `Gemini (${gemMain})`, `Ollama (${ollMain})`],
   families:['agy_orchestrator','gemini_flash'],
  },
  {
   id:'chat-patch',
   role:'Chat trợ lý & Sửa từng phần đề',
   primary:`${agyFast} (AGY nhanh) / ${dsMain}`,
   fallbacks:[`DeepSeek (${dsMain})`, `Gemini (${gemMain})`, `Ollama (${ollMain})`],
   families:['agy_fast','deepseek_chat','gemini_flash'],
  },
 ];
 return `<section class="role-routing-panel" id="role-routing-table" data-role-routing="1" aria-label="Bảng phân công kênh AI và tự động chuyển kênh dự phòng" style="margin-top:12px;border:1px solid var(--brand-border,#b6d4f0);border-radius:10px;padding:10px 12px;background:var(--bg-surface,#ffffff)">
  <div class="row space" style="margin-bottom:6px"><strong style="font-size:13px;color:var(--brand,#0f4c81)">Phân công kênh AI theo tác vụ &amp; Tự động chuyển kênh dự phòng</strong><span class="pill ok" style="font-size:11px">4 vai trò · Bản cục bộ ưu tiên theo tác vụ · kiểm chéo ưu tiên họ khác</span></div>
  <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
   <thead><tr style="text-align:left;border-bottom:1px solid var(--line,#dbe6f2);color:var(--ink-muted,#4b6075)"><th style="padding:5px 6px">Vai trò tác vụ</th><th style="padding:5px 6px">Kênh ưu tiên</th><th style="padding:5px 6px">Kênh dự phòng khi quá tải</th><th style="padding:5px 6px">Trạng thái</th></tr></thead>
   <tbody>${rows.map(r=>{
    const badge=cooldownBadge(r.families);
    return `<tr data-routing-role="${esc(r.id)}" style="border-bottom:1px solid var(--line-soft,#ecf2f8)"><td style="padding:6px"><b>${esc(r.role)}</b></td><td style="padding:6px"><code>${esc(r.primary)}</code></td><td style="padding:6px">${r.fallbacks.map(esc).join(' → ')}</td><td style="padding:6px"><span class="pill ${badge.cls}" style="font-size:11px">${esc(badge.text)}</span></td></tr>`;
   }).join('')}</tbody>
  </table></div>
 </section>`;
}

export function renderProvidersHealthHTML(health,fallback={config:{}}){
 if(!health||typeof health!=='object'){
  return '<p class="hint">Đang kiểm tra trạng thái các kênh AI trực tiếp…</p>';
 }
 const agy=health.agy||{},gem=health.gemini||{},ds=health.deepseek||{},oll=health.ollama||{};
 const cards=[
  {
   id:'agy',
   title:'AGY CLI (Antigravity)',
   ok:Boolean(agy.available||agy.detected),
   status:agy.available?`Sẵn sàng${agy.version?' · '+agy.version:''}`:(translateProviderErrorMessage('agy',agy.error)||'Chưa phát hiện trên máy'),
   detail:agy.available?'Tự động ưu tiên khi đã đăng nhập AGY':'Tự nhận diện AGY CLI trên máy',
  },
  {
   id:'gemini',
   title:'Gemini (Google)',
   ok:typeof gem.ok==='boolean'?gem.ok:Boolean(gem.configured&&(gem.activeKeys>0||gem.validKeys>0||gem.freeTierConfirmed)),
   failLabel:gem.configured?'Lỗi khóa / kênh':'Chờ bật',
   status:gem.configured?(gem.ok===false?(translateProviderErrorMessage('gemini',gem.message||gem.error)||'Cần kiểm tra khóa API Gemini'):`${gem.activeKeys??gem.validKeys??0} khóa hoạt động${gem.cooldownCount?` · ${gem.cooldownCount} tạm nghỉ`:''}`):'Chưa nạp khóa',
   detail:gem.model?`Đang chọn: ${gem.model}`:'Hỗ trợ xoay vòng nhiều khóa miễn phí',
  },
  {
   id:'deepseek',
   title:'DeepSeek / Cổng API riêng',
   ok:typeof ds.ok==='boolean'?ds.ok:Boolean(ds.configured&&ds.reachable!==false),
   failLabel:ds.configured?'Lỗi khóa / kênh':'Chờ bật',
   status:ds.ok?'Kết nối ổn định':ds.configured?(ds.status==='auth_error'?'Cần kiểm tra khóa API (HTTP 401)':(translateProviderErrorMessage('deepseek',ds.message||ds.error)||(ds.ok===false||ds.reachable===false?'Cần kiểm tra khóa / cổng API':'Đã nạp khóa · sẵn sàng'))):'Chưa nạp khóa',
   detail:ds.model?`${ds.model}${Number.isFinite(Number(ds.spentSessionUsd))?` · Đã dùng $${Number(ds.spentSessionUsd).toFixed(2)}`:''}`:'Kênh API riêng bảo mật trên máy',
  },
  {
   id:'ollama',
   title:'Ollama trên máy (ngoại tuyến)',
   ok:Boolean(oll.reachable),
   failLabel:'Chờ bật',
   status:oll.reachable?`Đang chạy (${(oll.models||[]).length} mô hình)`:(translateProviderErrorMessage('ollama',oll.error)||'Chưa bật dịch vụ Ollama tại máy (127.0.0.1:11434)'),
   detail:(oll.chatModels||[]).length?`Gợi ý: ${oll.chatModels.slice(0,3).join(', ')}`:`Dự phòng tại máy (${fallback?.config?.ollama?.model||'qwen3:4b'})`,
  },
 ];
 return cards.map(item=>`<div class="router-tier-badge" data-health-card="${esc(item.id)}"><div class="router-tier-head"><b>${esc(item.title)}</b><span class="pill ${item.ok?'ok':'warn'}">${item.ok?'Hoạt động':esc(item.failLabel||'Chờ bật')}</span></div><span>${esc(item.status)}</span><small class="hint" style="margin:0">${esc(item.detail)}</small><div class="buttons" style="margin-top:4px"><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="${esc(item.id)}">Thử kênh</button><span id="provider-test-status-${esc(item.id)}" class="hint" role="status" style="margin:0"></span></div></div>`).join('');
}

export function formatProviderTestResultHTML(provider,result){
 const ok=typeof result?.ok==='boolean'?result.ok:Boolean(result?.available||result?.reachable);
 const rawMsg=String(result?.message||result?.error||(ok?'Kết nối thành công':'Chưa kết nối được'));
 const msg=ok?rawMsg:(translateProviderErrorMessage(provider,rawMsg)||rawMsg);
 const models=Array.isArray(result?.models)?result.models.map(m=>typeof m==='string'?m:m?.name).filter(Boolean):(Array.isArray(result?.chatModels)?result.chatModels:[]);
 const modelNote=models.length?` · Tìm thấy ${models.length} mô hình`:'';
 return {ok,text:`${ok?'✓':'⚠'} ${msg}${modelNote}`,models};
}

function pocConnectionSettings(config){
 const selected=config.routes?.generate||'ollama',g=config.gemini||{},d=config.deepseek||{},fr=config.fixedRouter||{},check=config.routes?.check||selected;
 const timePreset=fr.timePreset||'standard',timeoutSeconds=Number(fr.timeoutSeconds||300);
 const agyModel=fr.agyModel||DEFAULT_AGY_ORCHESTRATOR_MODEL;
 const agyFastModel=fr.agyFastModel||DEFAULT_AGY_FAST_MODEL;
 const agyEffort=fr.agyEffort||'medium';
 const rawDsUrl=String(d.url||'').trim();
 const dsUrlMasked=rawDsUrl==='[cổng riêng đã cấu hình]'||(Boolean(d.customGatewayConfigured)&&!rawDsUrl);
 const dsModel=d.model||'deepseek-v4.1-flash';
 const dsReasoner=d.reasonerModel||((d.customGatewayConfigured||!d.model||d.model==='deepseek-v4.1-flash')?'deepseek-v4.1-flash':'deepseek-v4-pro');
 const dsCross=d.crossModel||'';
 const autoPilot=fr.autoPilot!==false;
 const workspaceAiConsent=fr.workspaceAiConsent===true;
 const agyList=Array.isArray(fr.agyRecommendedModels)&&fr.agyRecommendedModels.length?fr.agyRecommendedModels:AGY_RECOMMENDED_MODELS;
 const extraCount=Array.isArray(g.extraKeys)?g.extraKeys.length:Number(g.extraKeysCount||0);
 const totalGeminiKeys=g.totalKeysCount||((g.hasKey?1:0)+(g.hasBackupKey?1:0)+extraCount);
 const providerNames={agy:'AGY CLI (Antigravity)',ollama:'Ollama trên máy',gemini:'Gemini · Google',deepseek:'DeepSeek / Cổng API riêng'};
 const providers=value=>Object.keys(providerNames).map(p=>`<option value="${p}" ${value===p?'selected':''}>${providerNames[p]}</option>`).join('');
 const models=value=>(g.models||['gemini-3.6-flash']).map(m=>`<option value="${esc(m)}" ${value===m?'selected':''}>${esc(m)}</option>`).join('');
 const presets=[
  ['fast','Nhanh · 2 phút (120s · 12 lượt)','Hỏi đáp nhanh, sửa 1 câu, tạo 1–5 câu'],
  ['standard','Tiêu chuẩn · 5 phút (300s · 30 lượt)','Đề 6–15 câu, đối chiếu chéo hai mô hình độc lập'],
  ['deep','Kỹ sâu · 20 phút (1200s · 80 lượt)','Đề 15–30 câu Toán/KHTN, kiểm tra điều kiện chi tiết'],
  ['extended','Chuyên sâu · 60 phút (3600s · 200 lượt)','Đề lớn 30–60 câu, nhiều chương, lưu tiến độ từng phần'],
 ];
 return `<form id="connections-form" class="poc-connections"><input type="hidden" name="poc-connection" value="1">${enabledProvidersFieldHTML(config)}
 <section class="settings-section poc-time-router-section">
  <div class="row space"><h3>Tầng 1 · Thời gian xử lý &amp; Trạng thái các kênh AI (Máy cá nhân)</h3><button type="button" class="tiny-btn" data-action="refresh-providers-health">Kiểm tra nhanh</button></div>
  <p class="poc-intro hint">Chế độ dành cho máy cá nhân (khác với máy dùng chung tại trường): hệ thống tự động chọn đường xử lý phù hợp cho từng yêu cầu và kiểm tra chéo để tăng độ tin cậy. Thầy cô chỉ cần chọn thời lượng xử lý.</p>
  <div class="auto-pilot-banner">
   <input type="hidden" name="auto-pilot-field" value="1">
   <label class="consent"><input type="checkbox" name="auto-pilot" ${autoPilot?'checked':''}> <b>Tự động hoàn toàn (Lập ma trận → Soạn đề → Kiểm định)</b> — Tự lập ma trận, soạn theo từng nhóm câu và kiểm định lên trang A4</label>
   <input type="hidden" name="workspace-ai-consent-field" value="1">
   <label class="consent"><input type="checkbox" name="workspace-ai-consent" ${workspaceAiConsent?'checked':''}> Cho phép gửi nội dung tới AI cho toàn không gian làm việc (không hỏi lặp từng đề)</label>
  </div>
  <div class="time-preset-grid" role="radiogroup" aria-label="Chế độ thời gian và độ kỹ">${presets.map(([id,title,desc])=>`<label class="time-preset-card ${timePreset===id?'is-active':''}"><input type="radio" name="fixed-time-preset" value="${id}" ${timePreset===id?'checked':''}><div><b>${esc(title)}</b><small>${esc(desc)}</small></div></label>`).join('')}</div>
  <label>Thời gian tối đa (giây)<input type="number" name="fixed-timeout-seconds" min="30" max="7200" value="${timeoutSeconds}"></label>
  <div id="providers-health-strip" class="fixed-router-status-strip" role="status" aria-label="Trạng thái 4 kênh AI">
   <div class="router-tier-badge" data-agy-neon-card="1"><b>AGY CLI (Antigravity)</b><span>${fr.agyAvailable?'Sẵn sàng (Ưu tiên việc khó & chat sâu)':'Tự động bật khi có AGY CLI'}</span><small class="hint" style="margin:0">Không cần nhập khóa API trên máy đã đăng nhập AGY</small><div class="buttons"><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="agy">Thử kênh</button><span id="provider-test-status-agy" class="hint"></span></div></div>
   <div class="router-tier-badge"><b>Gemini xoay vòng</b><span>${totalGeminiKeys} khóa xoay vòng</span><div class="buttons"><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="gemini">Thử kênh</button><span id="provider-test-status-gemini" class="hint"></span></div></div>
   <div class="router-tier-badge"><b>DeepSeek / Cổng API riêng</b><span>${d.hasKey?'Đã nạp khóa':'Chưa nạp khóa'} · Trần $${d.sessionLimitUsd??0.50}/phiên · $${d.totalLimitUsd??5.00}/tổng</span><div class="buttons"><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="deepseek">Thử kênh</button><span id="provider-test-status-deepseek" class="hint"></span></div></div>
   <div class="router-tier-badge"><b>Ollama trên máy</b><span>Dự phòng ngoại tuyến (${esc(config.ollama?.model||'qwen3:4b')})</span><div class="buttons"><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="ollama">Khám phá &amp; thử</button><span id="provider-test-status-ollama" class="hint"></span></div></div>
  </div>
  <details class="poc-advanced" style="margin-top:10px"><summary>Cấu hình định tuyến &amp; thông số nâng cao</summary><p class="hint">Tự động chuyển kênh dự phòng &amp; phân công kênh theo từng tác vụ.</p><label class="fixed-timeout-label">Thời gian chờ tối đa (giây · tối đa 7200s)<input type="number" name="fixed-timeout-seconds" min="30" max="7200" value="${timeoutSeconds}"></label><div id="role-routing-host">${renderRoleRoutingTableHTML(config)}</div></details>
 </section>
 <details class="poc-key-vault" ${fr.vaultOpen?'open':''}><summary>Tầng 2 · Quản lý khóa xoay vòng, Cổng riêng, AGY CLI &amp; Ollama</summary>
  <p class="hint">Cài một lần, mã hóa an toàn trên Windows. Thầy cô có thể chọn kênh ưu tiên và thử từng kết nối riêng biệt.</p>
  <div class="grid2 poc-routes"><label>Kênh soạn và sửa đề<select name="route-generate">${providers(selected)}</select></label><label>Kênh kiểm tra lại<select name="route-check">${providers(check)}</select></label></div>
  <section class="settings-section" data-poc-provider="ollama" ${selected!=='ollama'&&check!=='ollama'?'hidden':''}><div class="row space"><h3>Ollama trên máy (tự khám phá mô hình)</h3><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="ollama">Tự khám phá mô hình</button></div><p class="hint">Dùng mô hình chạy ngoại tuyến tại máy. Dữ liệu không rời khỏi máy tính.</p><input type="hidden" name="ollama-url" value="http://127.0.0.1:11434"><div class="grid2"><label>Mô hình soạn đề<input name="ollama-model" list="ollama-models-list" value="${esc(config.ollama?.model||'')}" spellcheck="false" autocomplete="off"></label><label>Mô hình kiểm đề<input name="ollama-check-model" list="ollama-models-list" value="${esc(config.ollama?.checkModel||config.ollama?.model||'')}" spellcheck="false" autocomplete="off"></label></div><datalist id="ollama-models-list"></datalist><div id="ollama-discovered-models" class="buttons" style="margin-top:6px"></div></section>
  <section class="settings-section" data-poc-provider="gemini" ${selected!=='gemini'&&check!=='gemini'?'hidden':''}><div class="row space"><h3>Gemini Developer API</h3><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="gemini">Thử kênh Gemini</button></div><p class="hint">Ngữ liệu sẽ được gửi đến Google. Chọn nguồn tự soạn hoặc tài liệu được phép chia sẻ.</p><input type="hidden" name="gemini-url" value="https://generativelanguage.googleapis.com/v1beta">
  <div class="grid2"><label>Mô hình soạn đề<select name="gemini-model">${models(g.model)}</select></label><label>Mô hình kiểm đề<select name="gemini-check-model">${models(g.checkModel||g.model)}</select></label></div>
  <label>Khóa Google AI Studio chính<input name="gemini-key" type="password" autocomplete="off" placeholder="${g.hasKey?(config.persistence?.saved?'Đã lưu mã hóa trên máy — để trống để giữ':'Đã có khóa trong phiên — để trống để giữ'):'Nhập khóa Google AI Studio…'}"></label>
  <details class="poc-backup" ${g.hasBackupKey||extraCount?'open':''}><summary>${g.hasBackupKey?'Khóa dự phòng đã kết nối':'Thêm khóa API dự phòng'} <span>Không bắt buộc</span></summary><label>Khóa API dự phòng<input name="gemini-backup-key" type="password" autocomplete="off" placeholder="${g.hasBackupKey?'Đã có key dự phòng — để trống để giữ':'Nhập khóa của dự án thứ hai…'}"></label><label>Khóa Google AI Studio bổ sung (mỗi dòng một khóa)<textarea name="gemini-extra-keys" rows="3" spellcheck="false" autocomplete="off" placeholder="${extraCount?`Đã có ${extraCount} khóa bổ sung — để trống để giữ`:'Dán các khóa Google AI Studio theo thứ tự muốn thử'}"></textarea></label><label class="consent"><input type="checkbox" name="gemini-clear-extra-keys"> Xóa các khóa Gemini bổ sung</label><p class="hint">App thử khóa chính, dự phòng rồi các khóa bổ sung ở cùng mô hình. Nhiều khóa chung một project dùng chung hạn mức Google.</p></details>
  <label class="consent"><input type="checkbox" name="gemini-auto-fallback" ${g.autoFallback!==false?'checked':''}> Tự hạ mô hình khi các khóa ở mô hình hiện tại đều gặp lỗi kết nối hoặc hạn mức</label><label class="consent"><input type="checkbox" name="gemini-free-tier" ${g.freeTierConfirmed?'checked':''}> Tôi xác nhận các khóa đang dùng ở mức miễn phí hợp lệ.</label>
  <a class="poc-key-link" href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener noreferrer">Lấy khóa tại Google AI Studio</a></section>
  <section class="settings-section poc-deepseek-agy-section">
   <div class="row space"><h3>DeepSeek / Cổng API riêng &amp; AGY CLI</h3><div class="buttons"><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="deepseek">Thử Cổng riêng</button><button type="button" class="tiny-btn" data-action="test-single-provider" data-provider="agy">Thử AGY CLI</button></div></div>
   <div class="grid2">
    <label>Khóa API Cổng / DeepSeek<input type="password" name="deepseek-key" autocomplete="off" placeholder="${d.hasKey?'Đã có khóa DeepSeek — để trống để giữ':'Nhập khóa cổng API / DeepSeek…'}"></label>
    <label class="consent" style="align-self:end;margin-bottom:8px"><input type="checkbox" name="deepseek-clear-key"> Xóa khóa DeepSeek / Cổng riêng</label>
   </div>
   <details class="poc-advanced"><summary>Cấu hình nâng cao (mã mô hình nội bộ, đường dẫn AGY &amp; hạn mức)</summary>
    <div class="grid2">
     <label>Mô hình AGY điều phối chính<input name="agy-model" list="agy-models-list" value="${esc(agyModel)}" spellcheck="false" autocomplete="off" placeholder="${DEFAULT_AGY_ORCHESTRATOR_MODEL}"></label>
     <label>Mô hình AGY tầng nhanh (phản hồi nhanh, tiết kiệm hạn mức)<input name="agy-fast-model" list="agy-models-list" value="${esc(agyFastModel)}" spellcheck="false" autocomplete="off" placeholder="${DEFAULT_AGY_FAST_MODEL}"></label>
    </div>
    <datalist id="agy-models-list">${agyList.map(m=>`<option value="${esc(m)}"></option>`).join('')}</datalist>
    <div class="grid2">
     <label>Mức độ suy luận AGY<select name="agy-effort">${AGY_EFFORT_OPTIONS.map(([val,lbl])=>`<option value="${val}" ${agyEffort===val?'selected':''}>${esc(lbl)}</option>`).join('')}</select></label>
     <label>Đường dẫn AGY CLI (tùy chọn)<input name="agy-custom-path" value="${esc(fr.agyCustomPath||'')}" spellcheck="false" autocomplete="off" placeholder="Tự động tìm agy trên máy"></label>
    </div>
    <div class="grid2">
     <label>Địa chỉ cổng API (HTTPS · chuẩn OpenAI)${dsUrlMasked?'<input type="hidden" name="deepseek-url-masked" value="1">':''}<input type="url" name="deepseek-url" value="${esc(dsUrlMasked?'':(rawDsUrl||'https://api.deepseek.com/v1'))}" spellcheck="false" autocomplete="off" placeholder="${dsUrlMasked?'Đang dùng cổng riêng đã cấu hình (để trống để giữ nguyên)':'https://api.deepseek.com/v1'}"></label>
     <label>Mô hình đối chiếu chéo<input name="deepseek-cross-model" value="${esc(dsCross)}" spellcheck="false" autocomplete="off" placeholder="Để trống nếu khóa chỉ có 1 mô hình"></label>
    </div>
    <div class="grid2">
     <label>Mô hình chính (soạn / nhanh)<input name="deepseek-model" value="${esc(dsModel)}" spellcheck="false" autocomplete="off" placeholder="deepseek-v4.1-flash"></label>
     <label>Mô hình suy luận<input name="deepseek-reasoner-model" value="${esc(dsReasoner)}" spellcheck="false" autocomplete="off" placeholder="deepseek-v4.1-flash"></label>
    </div>
    <p class="hint">Với địa chỉ DeepSeek chính thức, nếu đã lưu deepseek-chat hoặc deepseek-reasoner, yêu cầu dùng model tương ứng đang được hỗ trợ là deepseek-flash hoặc deepseek-v4-pro. Nếu khóa cổng API chỉ cấp 1 mô hình <code>deepseek-v4.1-flash</code>, giữ nguyên <code>deepseek-v4.1-flash</code> ở 2 ô trên và để trống ô đối chiếu chéo.</p>
    <div class="grid2">
     <label>Giới hạn chi phí mỗi phiên ($ USD)<input type="number" step="0.05" min="0.05" max="30" name="deepseek-session-limit" value="${d.sessionLimitUsd??0.5}"></label>
     <label>Giới hạn chi phí tổng ($ USD)<input type="number" step="0.1" min="0.1" max="30" name="deepseek-total-limit" value="${d.totalLimitUsd??5.0}"></label>
    </div>
   </details>
  </section>
  <details class="poc-advanced"><summary>Giới hạn lượt gọi &amp; Xóa khóa nhanh</summary><div class="grid2"><label>Số lượt gọi tối đa<input type="number" name="max-model-calls" min="4" max="64" required value="${config.runBudget?.maxModelCalls||24}"></label><label>Thời gian tối đa (giây)<input type="number" name="run-timeout" min="30" max="900" required value="${config.runBudget?.timeoutSeconds||900}"></label></div><div data-poc-provider="gemini" ${selected!=='gemini'&&check!=='gemini'?'hidden':''}><label class="consent"><input type="checkbox" name="gemini-clear-backup-key"> Xóa khóa dự phòng</label><label class="consent"><input type="checkbox" name="gemini-clear-key"> Xóa khóa chính</label></div></details>
 </details>
 <label class="consent poc-remember"><input type="checkbox" name="poc-save-local" ${config.saveLocally?'checked':''} ${config.persistence?.available?'':'disabled'}> Ghi nhớ cấu hình mã hóa trên máy này</label><p class="hint">${config.persistence?.available?'Windows mã hóa an toàn cho tài khoản hiện tại. Khóa không nằm trong đề thi hoặc tệp sao lưu.':'Máy chưa bật kho mã hóa; khóa chỉ giữ trong phiên làm việc hiện tại.'}</p>${config.persistence?.warning?`<p role="alert">${esc(config.persistence.warning)}</p>`:''}
 <div class="modal-foot"><span class="poc-save-note">Lưu xong có thể bấm Thử kênh để kiểm tra kết nối thật.</span><button class="primary" type="submit">Lưu kết nối</button></div></form>`;
}

export function refreshPocConnections(form){
 if(!form?.elements.namedItem('poc-connection'))return;
 const used=['route-generate','route-check'].map(name=>form.elements.namedItem(name).value);
 form.querySelectorAll('[data-poc-provider]').forEach(section=>section.hidden=!used.includes(section.dataset.pocProvider));
}
