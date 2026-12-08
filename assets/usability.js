import {mountEditorTools} from './editor-tools.js';
// Trạng thái trình bày giữ tách biệt khỏi dữ liệu đề, lịch sử hoàn tác và phạm vi trợ lý.
let ctx,body,observedBody,observer,layoutObserver,initialized=false,expanded=false,fitZoom=true,workspaceObserver;
const positions=new Map(),$=s=>document.querySelector(s);
const messageCount=()=>body?body.querySelectorAll('.assistant-message:not(.streaming-reply),.msg').length:0;
const state=()=>{const id=ctx?.exam?.()?.id;if(!id)return {top:0,lastTop:0,follow:true,unread:false,msgs:0};if(!positions.has(id))positions.set(id,{top:0,lastTop:0,follow:true,unread:false,msgs:messageCount()});return positions.get(id);};
function resizeInput(){const input=$('#chat-input');if(!input)return;const limit=innerHeight<600?64:120;input.style.height='auto';input.style.height=Math.min(limit,Math.max(42,input.scrollHeight))+'px';input.style.overflowY=input.scrollHeight>limit?'auto':'hidden';}
function paintJump(){const button=$('[data-ux-action=latest]');if(!button||!body)return;const s=state(),count=messageCount(),hasConsent=Boolean(body.querySelector('.chat-consent-card, .chat-consent-request')),overflow=body.scrollHeight-body.clientHeight;if(!hasConsent&&!s.follow&&count>(s.msgs||0)){s.unread=true;}s.msgs=count;button.hidden=isShowingWelcome()||s.follow||overflow<30;button.textContent=s.unread?'↓ Có tin mới':'↓ Cuối hội thoại';}
function scrollConsentIntoView(){if(!body)return false;const card=body.querySelector('.chat-consent-card, .chat-consent-request');if(!card)return false;body.scrollTop=body.scrollHeight;const target=card.querySelector('[data-action="chat-consent-send"]')||card;if(typeof target.scrollIntoView==='function')target.scrollIntoView({block:'end',inline:'nearest',behavior:'auto'});body.scrollTop=Math.max(body.scrollTop,body.scrollHeight-body.clientHeight);return true;}
function isShowingWelcome(){return Boolean(body?.querySelector('.assistant-welcome'))&&!body?.querySelector('.assistant-message,.msg,.chat-consent-card,.chat-consent-request,.plan-card,.proposal-card,.recovery-card');}
function goLatest(){if(!body)return;if(isShowingWelcome()){body.scrollTop=0;state().lastTop=0;paintJump();return;}const s=state();s.follow=true;s.unread=false;if(!scrollConsentIntoView())body.scrollTo({top:body.scrollHeight,behavior:"instant"});s.top=s.lastTop=body.scrollTop;paintJump();}
function closeOptions(focus=false){const panel=$('.ux-chat-options');if(!panel||panel.hidden)return;panel.hidden=true;const button=$('[data-ux-action=options]');button?.setAttribute('aria-expanded','false');if(focus)button?.focus();}
function closeAttachments(focus=false){const panel=$('.ux-attach-menu');if(!panel||panel.hidden)return;panel.hidden=true;const button=$('[data-ux-action=attach]');button?.setAttribute('aria-expanded','false');if(focus)button?.focus();}
function setExpanded(value){expanded=value;$('.assistant')?.classList.toggle('ux-expanded',value);const button=$('[data-ux-action=expand]');if(button){button.setAttribute('aria-pressed',String(value));button.setAttribute('aria-label',value?'Thu gọn trò chuyện':'Mở rộng trò chuyện');button.title=button.getAttribute('aria-label');button.textContent=value?'⤡':'⤢';}}
function fitPaper(){
 const paper=$('.paper'),scroll=$('.paper-scroll'),select=$('#zoom');
 if(!paper||!scroll||!select)return;
 if(fitZoom){
  const style=getComputedStyle(scroll),available=scroll.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-4,width=paper.querySelector('.document-page')?.offsetWidth||paper.offsetWidth||920,scale=Math.max(.2,Math.min(1,available/width));
  if(Math.abs((Number(paper.style.zoom)||1)-scale)>.001)paper.style.zoom=String(scale);
  const fitOpt=select.querySelector('[value=fit]');if(fitOpt)fitOpt.textContent=Math.round(scale*100)+'%';
 }
 const visibleWidth=paper.getBoundingClientRect().width;
 if(visibleWidth>0)scroll.style.setProperty('--paper-visible-width',visibleWidth+'px');
}
function updateViewport(){const viewport=window.visualViewport;if(!viewport||viewport.scale===1)document.documentElement.style.setProperty('--chat-viewport-height',(viewport?.height||innerHeight)+'px');const ws=$('.workspace'),barBottom=$('.editing-bar')?.getBoundingClientRect().bottom;if(ws&&innerWidth<=760&&barBottom>0)ws.style.setProperty('--mobile-ai-top',Math.ceil(barBottom)+'px');else ws?.style.removeProperty('--mobile-ai-top');resizeInput();fitPaper();}
function syncTimePresetSelect(){
 const compose=$('.chat-compose');
 if(!compose)return;
 const bottom=compose.querySelector('.compose-bottom');
 const bar=compose.querySelector('.time-preset-bar');
 const existing=compose.querySelector('.chat-time-select');
 if(existing&&!existing.hasAttribute('data-ux-time-select')){
  bar?.classList.add('ux-time-bar-hidden');
  return;
 }
 if(!bar||!bottom)return;
 let select=existing;
 if(!select){
  select=document.createElement('select');
  select.className='chat-time-select';
  select.setAttribute('data-ux-time-select','');
  select.setAttribute('aria-label','Thời gian chạy AI');
  select.title='Thời gian chạy AI';
  select.innerHTML='<option value="fast">Nhanh · 2 phút</option><option value="standard">Chuẩn · 5 phút</option><option value="deep">Kỹ · 20 phút</option><option value="extended">Sâu · 60 phút</option>';
  const send=bottom.querySelector('button[type=submit]');
  if(send)send.before(select);else bottom.append(select);
 }
 bar.classList.add('ux-time-bar-hidden');
 const activePreset=bar.querySelector('.time-preset-pill.is-active,.time-preset-pill.active')?.dataset.preset||ctx?.exam()?.aiTimePreset||'standard';
 if(select.value!==activePreset)select.value=activePreset;
}
export function mountUsability(context){
 mountEditorTools(context);
 ctx=context;
 const assistant=$('.assistant'),head=$('.assistant-head .row');
 if(!assistant||!head)return;
 const chatInput=$('#chat-input');if(chatInput)chatInput.rows=1;
 const zoom=$('#zoom');
 if(zoom&&!zoom.querySelector('[value=fit]')){zoom.insertAdjacentHTML('afterbegin','<option value="fit">Vừa chiều ngang</option>');if(fitZoom)zoom.value='fit';}
 if(!$('#chat-options')){
  const panel=document.createElement('section');panel.id='chat-options';panel.className='ux-chat-options';panel.hidden=true;panel.setAttribute('aria-label','Cài đặt trò chuyện');
  panel.innerHTML='<strong>Cài đặt trò chuyện</strong><p>Áp dụng cho đề đang mở</p><div class="ux-mode-slot"></div>';
  const options=$('.studio-ai-options');if(options)panel.append(options);
  const actions=document.createElement('div');actions.className='ux-option-actions';
  for(const action of ['connections','reset-chat']){const button=head.querySelector('[data-action='+action+']');if(button){button.textContent=action==='connections'?'Trạng thái AI của hệ thống':'Xóa hội thoại…';actions.append(button);}}
  panel.append(actions);assistant.append(panel);
 }
 if(!head.querySelector('[data-ux-action="expand"]')){
  head.insertAdjacentHTML('afterbegin','<button type="button" data-ux-action="expand" aria-label="Mở rộng trò chuyện" aria-pressed="false" title="Mở rộng trò chuyện">⤢</button><button type="button" data-ux-action="options" aria-label="Cài đặt trò chuyện" aria-expanded="false" aria-controls="chat-options" title="Cài đặt trò chuyện">⋯</button>');
 }
 const toolbar=$('.editor-toolbar');
 if(toolbar&&!$('.ux-view-tabs')){
  toolbar.querySelector('[data-action=export]')?.setAttribute('aria-label','In hoặc xuất đề');
  toolbar.querySelector('[data-action=menu]')?.setAttribute('aria-label','Thêm công cụ định dạng');
  toolbar.setAttribute('role','toolbar');
  toolbar.setAttribute('aria-label','Công cụ định dạng, cuộn ngang để xem thêm');
  const views=document.createElement('div');views.className='ux-view-tabs';
  for(const tab of toolbar.querySelectorAll('.view-tab'))views.append(tab);
  toolbar.parentElement?.append(views);
 }
 const attachments=$('.compose-attachments');
 if(attachments&&!$('#chat-attachments')){
  const menu=document.createElement('section');menu.className='ux-attach-menu';menu.id='chat-attachments';menu.hidden=true;menu.setAttribute('aria-label','Thêm vào cuộc trò chuyện');
  for(const button of [...attachments.querySelectorAll('button')].filter(Boolean)){
   button.textContent=button.dataset.action==='import-doc'?'Thêm tài liệu':button.dataset.action==='assistant-sources'?'Chọn nguồn từ kho':'Công thức và mẫu theo môn';
   menu.append(button);
  }
  if(!menu.querySelector('[data-action=subject-library]')){
   const libBtn=document.createElement('button');libBtn.type='button';libBtn.dataset.action='subject-library';libBtn.textContent='Công thức và mẫu theo môn';menu.append(libBtn);
  }
  attachments.innerHTML='<button type="button" data-ux-action="attach" aria-label="Thêm tài liệu, nguồn hoặc công thức" aria-expanded="false" aria-controls="chat-attachments">＋</button>';
  assistant.append(menu);
 }
 const ex=ctx?.exam?.(),sources=$('.assistant-sources');if(sources){sources.classList.add('ux-source-summary');sources.hidden=!(ex?.assistantSources||[]).some(id=>(ex?.docs||[]).some(d=>d.id===id));}
 const footer=$('.chat-foot');if(footer&&$('#chat-input'))$('#chat-input').title='Enter gửi · Shift+Enter xuống dòng';
 if(!$('.ux-jump-latest')){
  $('.chat-compose')?.insertAdjacentHTML('beforebegin','<button type="button" class="ux-jump-latest" data-ux-action="latest" hidden>↓ Cuối hội thoại</button>');
  $('.ux-jump-latest')?.addEventListener('mousedown',event=>event.preventDefault());
  $('.ux-jump-latest')?.addEventListener('click',event=>{
   event.preventDefault();
   event.stopPropagation();
   goLatest();
  });
 }
 body=$('.assistant-body');
 if(body&&body!==observedBody){
  observedBody=body;
  body.setAttribute('role','log');body.setAttribute('aria-label','Lịch sử trò chuyện');body.setAttribute('aria-live','polite');body.setAttribute('aria-relevant','additions');body.tabIndex=0;
  observer?.disconnect();layoutObserver?.disconnect();workspaceObserver?.disconnect();
  const mountedBody=body,mountedState=state();
  if(!mountedState.follow && messageCount()>mountedState.msgs) mountedState.unread=true;
  body.addEventListener('scroll',()=>{if(mountedBody!==body||!mountedBody.isConnected||mountedBody.clientHeight<=0)return;const s=state();s.top=mountedBody.scrollTop;s.lastTop=mountedBody.scrollTop;s.follow=mountedBody.scrollHeight-mountedBody.clientHeight-mountedBody.scrollTop<50;if(s.follow)s.unread=false;paintJump();},{passive:true});
  observer=new MutationObserver(()=>{const s=state();const hasConsent=!!body?.querySelector('.chat-consent-card, .chat-consent-request');const overflow=mountedBody.scrollHeight-mountedBody.clientHeight;const scrolledUp=mountedBody.clientHeight>0&&overflow>=30&&mountedBody.scrollTop<(s.lastTop||0)-20;if(!hasConsent&&scrolledUp){s.follow=false;s.top=mountedBody.scrollTop;}if(hasConsent){s.follow=true;s.unread=false;}else if(!s.follow){s.unread=true;paintJump();}requestAnimationFrame(()=>{if(mountedBody!==body)return;const cur=state(),curOverflow=mountedBody.scrollHeight-mountedBody.clientHeight;if(!hasConsent&&mountedBody.clientHeight>0&&curOverflow>=30&&mountedBody.scrollTop<(cur.lastTop||0)-20){cur.follow=false;cur.top=mountedBody.scrollTop;}resizeInput();if(cur.follow||hasConsent){goLatest();if(hasConsent)requestAnimationFrame(()=>{if(mountedBody===body)scrollConsentIntoView();});}else paintJump();});});
  observer.observe(body,{childList:true,subtree:true});
  layoutObserver=new ResizeObserver(()=>{fitPaper();const form=$('.chat-compose');assistant.style.setProperty('--chat-form-height',(form?.getBoundingClientRect().height||160)+'px');const s=state(),hasConsent=!!body.querySelector('.chat-consent-card, .chat-consent-request');if(s.follow||hasConsent)goLatest();else paintJump();});
  for(const targetEl of [$('.chat-compose'),body,$('.paper-scroll')])if(targetEl)layoutObserver.observe(targetEl);
  const ws=$('.workspace');
  if(ws){
   workspaceObserver=new MutationObserver(()=>{const focus=ws.classList.contains('focus-mode'),button=$('[data-action=design-focus]');if(button){button.setAttribute('aria-pressed',String(focus));const span=button.querySelector('span');if(span)span.textContent=focus?'Thoát tập trung':'Tập trung';}if(!focus&&!ws.classList.contains('chat-hidden')&&state().follow){goLatest();requestAnimationFrame(goLatest);}});
   workspaceObserver.observe(ws,{attributes:true,attributeFilter:['class']});
  }
  requestAnimationFrame(()=>{if(mountedBody!==body)return;if(mountedState.follow)goLatest();else{mountedBody.scrollTop=mountedState.top;paintJump();}});
 }
 setExpanded(expanded);updateViewport();refreshUsability();
 if(!initialized){initialized=true;
  document.addEventListener('change',event=>{if(event.target.matches('[data-ux-time-select]')){const preset=event.target.value;const pill=document.querySelector(`.time-preset-bar [data-action="set-time-preset"][data-preset="${preset}"]`);if(pill)pill.click();else if(ctx?.exam()){ctx.exam().aiTimePreset=preset;ctx.persist?.();}return;}if(event.target.id==='zoom'){fitZoom=event.target.value==='fit';if(fitZoom){event.stopImmediatePropagation();fitPaper();}}if(['ai-consent','auto-update-answers'].includes(event.target.id))refreshUsability();},true);
  document.addEventListener('input',event=>{if(event.target.id==='chat-input')resizeInput();});
  document.addEventListener('submit',event=>{if(event.target.id==='chat-form'){const s=state();s.follow=true;s.unread=false;if(body)body.scrollTop=body.scrollHeight;}},true);
  document.addEventListener('click',event=>{if(event.target.closest?.('.ux-attach-menu [data-action]'))closeAttachments();const button=event.target.closest?.('[data-ux-action]');if(!button)return;const action=button.dataset.uxAction;if(action==='expand')setExpanded(!expanded);if(action==='mobile-show-editor'){$('.workspace')?.classList.remove('mobile-ai-view');$('aside.assistant')?.classList.remove('open');document.querySelector('[data-ux-action="mobile-show-editor"]')?.classList.add('active');document.querySelector('.ux-view-tabs [data-action="toggle-ai"]')?.classList.remove('active');updateViewport();}if(action==='attach'){closeOptions();const menu=$('.ux-attach-menu');if(menu){menu.hidden=!menu.hidden;button.setAttribute('aria-expanded',String(!menu.hidden));if(!menu.hidden)menu.querySelector('button')?.focus();}}if(action==='options'){closeAttachments();const panel=$('.ux-chat-options');if(panel){panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)panel.querySelector('input,button,select')?.focus();}}});
  document.addEventListener('pointerdown',event=>{if(!event.target.closest?.('.ux-chat-options,[data-ux-action=options]'))closeOptions();if(!event.target.closest?.('.ux-attach-menu,[data-ux-action=attach]'))closeAttachments();});
  document.addEventListener('keydown',event=>{if(!event||event.defaultPrevented)return;const modalOpen=Boolean($('#dialog')?.open||$('#dialog-layer2')?.open||$('#mach-command-palette:not([hidden])')||$('.composer-shell')||$('.priority-more-popover:not([hidden])'));if(event.key==='Escape'&&!modalOpen){const attachMenu=$('.ux-attach-menu');if(attachMenu&&!attachMenu.hidden){event.preventDefault();event.stopPropagation();closeAttachments(true);return;}const chatOpts=$('.ux-chat-options');if(chatOpts&&!chatOpts.hidden){event.preventDefault();event.stopPropagation();closeOptions(true);return;}if(expanded){event.preventDefault();event.stopPropagation();setExpanded(false);$('[data-ux-action=expand]')?.focus();return;}}
   if(event.target?.id==='chat-input'&&event.key==='Enter'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.isComposing&&event.keyCode!==229){event.preventDefault();$('#chat-form')?.requestSubmit();}});
  window.addEventListener('resize',updateViewport,{passive:true});window.visualViewport?.addEventListener('resize',updateViewport,{passive:true});
 }
}
export function refreshUsability(){if(!ctx||!$('.ux-chat-options'))return;fitPaper();resizeInput();syncTimePresetSelect();const mode=$('.chat-context-mode');if(mode&&!$('.ux-mode-slot').contains(mode))$('.ux-mode-slot').replaceChildren(mode);const effort=$('.effort-toggle');if(effort)effort.textContent=effort.textContent.replace(/^Mức:\s*/,'');const on=$('#ai-consent')?.checked,automatic=$('#auto-update-answers')?.checked,button=$('[data-ux-action=options]');if(button){button.title='Cài đặt trò chuyện · AI '+(on?'bật':'tắt')+' · Tự cập nhật '+(automatic?'bật':'tắt');button.classList.toggle('ux-auto-on',!!automatic);}paintJump();}
