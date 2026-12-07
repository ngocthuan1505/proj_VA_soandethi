import {processingDetailsHTML,processingLogHTML} from './assets/processing-details.js';
import {esc} from './core.js';

const tasks=new Map();
let taskSequence=0;
let clockInterval=null;

function ensureClockTicker(){
 if(typeof document==='undefined'||clockInterval)return;
 const anyRunning=[...tasks.values()].some(t=>t?.running);
 if(!anyRunning)return;
 clockInterval=setInterval(()=>{
  const running=[...tasks.values()].some(t=>t?.running);
  if(!running){clearInterval(clockInterval);clockInterval=null;return;}
  document.querySelectorAll('.solution-chat-task [data-solution-timer]').forEach(el=>{
   const started=Number(el.dataset.startedAt)||0;
   if(!started)return;
   el.textContent=formatElapsed(Date.now()-started);
  });
 },1000);
}

function formatElapsed(ms){
 const sec=Math.max(0,Math.floor((Number(ms)||0)/1000));
 if(sec<60)return `${sec}s`;
 const m=Math.floor(sec/60),s=sec%60;
 return `${m}m ${String(s).padStart(2,'0')}s`;
}

export function setSolutionTask(examId,update={}){
 update=update&&typeof update==='object'?update:{};
 const isReset=Array.isArray(update.events);
 const previous=isReset?{events:[],running:true}:(tasks.get(examId)||{events:[],running:true});
 const events=[...(isReset?update.events:previous.events)];
 if(update.message&&events.at(-1)?.message!==update.message){
  events.push({stage:update.stage||'progress',message:update.message,at:Date.now()});
 }
 const progressKey=isReset||!previous.progressKey?`solution-${examId}-${++taskSequence}`:previous.progressKey;
 const startedAt=isReset?Date.now():(previous.startedAt||Date.now());
 const finishedAt=update.running===false?(previous.finishedAt||Date.now()):null;
 const task={...previous,...update,progressKey,startedAt,finishedAt,events:events.slice(-80)};
 tasks.set(examId,task);
 ensureClockTicker();
 return task;
}

export function getSolutionTask(examId){return tasks.get(examId)||null;}

export function solutionTaskRunning(examId){return tasks.get(examId)?.running===true;}

function inferSteps(task){
 const stage=String(task.stage||'').toLowerCase();
 const isBulk=Number.isFinite(task.total)&&task.total>1;
 const qLabel=task.questionNumber?`Câu ${task.questionNumber}`:'câu hỏi';
 const baseSteps=isBulk
  ?[
   {id:'prepare',title:`Kiểm tra ${task.total} câu cần giải và tài liệu nguồn`},
   {id:'solve',title:`Đang giải chi tiết (${task.completed||0}/${task.total} câu)`},
   {id:'validate',title:'Đối chiếu công thức LaTeX & chuẩn hóa từng bước'},
   {id:'ready',title:'Tổng hợp bản xem trước để duyệt lên đề'},
  ]
  :[
   {id:'prepare',title:`Đọc đề bài ${qLabel} và tài liệu nguồn đã chọn`},
   {id:'solve',title:`Suy luận và lập lời giải chi tiết cho ${qLabel}`},
   {id:'validate',title:'Kiểm tra công thức toán (LaTeX) & độ khớp đáp án'},
   {id:'ready',title:'Chuẩn bị bản xem trước để áp dụng lên đề'},
  ];

 let activeIdx=0;
 const evText=task.events.map(e=>`${e.stage||''} ${e.message||''}`.toLowerCase()).join(' ');
 if(task.applied||stage==='applied'||stage==='ready'||task.ready){
  activeIdx=4;
 }else if(stage==='error'||stage==='stopped'){
  if(/kiểm tra|công thức|validat|latex/.test(evText))activeIdx=2;
  else if(/giải|model|gửi|stream|generat|progress|cache/.test(evText))activeIdx=1;
  else activeIdx=0;
 }else if(/validat|kiểm tra|công thức|check|verify|chuẩn hóa/.test(stage+' '+(task.message||''))){
  activeIdx=2;
 }else if(/generat|model|gửi|giải|stream|cache|progress|solving/.test(stage+' '+(task.message||''))||isBulk&&(task.completed||0)>0){
  activeIdx=1;
 }else{
  activeIdx=0;
 }

 return baseSteps.map((step,idx)=>{
  let status='pending';
  if(activeIdx>=4)status='done';
  else if(idx<activeIdx)status='done';
  else if(idx===activeIdx)status=stage==='error'?'error':stage==='stopped'?'stopped':task.running?'in_progress':'done';
  return {...step,status};
 });
}

function stepIconHTML(status){
 if(status==='in_progress'){
  return '<span class="ag-step-icon is-running chat-processing-spinner" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
 }
 if(status==='done'){
  return '<span class="ag-step-icon is-done" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-6.5"/></svg></span>';
 }
 if(status==='error'||status==='stopped'){
  return '<span class="ag-step-icon is-error" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M5 5l6 6M11 5l-6 6"/></svg></span>';
 }
 return '<span class="ag-step-icon is-pending" aria-hidden="true"></span>';
}

export function solutionTaskHTML(examId){
 const task=tasks.get(examId);if(!task)return '';
 const current='current' in task?task.current:task.questionNumber;
 const latestMsg=task.message||task.events.at(-1)?.message||(current?`Đang xử lý câu ${current}…`:'Đang xử lý…');
 const elapsed=formatElapsed((task.running?Date.now():(task.finishedAt||Date.now()))-(task.startedAt||Date.now()));
 const steps=inferSteps(task);
 const checklistHTML=`<ul class="ag-step-list" role="list">${steps.map(s=>`<li class="ag-step-item is-${s.status}">${stepIconHTML(s.status)}<span class="ag-step-title">${esc(s.title)}</span></li>`).join('')}</ul>`;
 const pct=Number.isFinite(task.total)&&task.total>0?Math.min(100,Math.round(((task.completed||0)/task.total)*100)):null;
 const barHTML=pct!==null?`<div class="ag-step-progress-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>`:'';
 const summaryLabel=task.running?(current?`Đang xử lý câu ${current}…`:latestMsg):(task.applied?'Đã áp dụng lời giải lên đề':latestMsg);
 const countsMeta=Number.isFinite(task.generated)?` · Có kết quả: ${task.generated} · Lỗi: ${task.failed||0} · Bỏ qua: ${task.skipped||0}`:'';
 const meta=Number.isFinite(task.total)?`Đã xử lý ${task.completed||0}/${task.total} câu${countsMeta} · ${elapsed}`:elapsed;
 const timerAttr=task.running?` data-solution-timer data-started-at="${task.startedAt||Date.now()}"`:'';
 const details=processingDetailsHTML({
  key:task.progressKey,
  label:summaryLabel,
  running:task.running,
  meta,
  timerAttr,
  hideSummarySpinner:true,
  content:processingLogHTML(task.events.map(event=>event.message)),
 });
 const retryIconSVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
 const canRetry=!task.running&&Boolean(task.retryMeta);
 const retryHeadBtn=canRetry?`<button type="button" class="ag-task-retry-icon" data-action="retry-solution-task" title="Chạy lại tác vụ vừa rồi" aria-label="Chạy lại tác vụ vừa rồi">${retryIconSVG}</button>`:'';
 const showRetryAction=canRetry&&(task.stage==='error'||task.stage==='stopped'||!task.ready);
 const actionsHTML=`${task.running?'<button type="button" class="ag-task-stop" data-action="stop-all-solutions">Dừng tạo lời giải</button>':''}${task.ready?'<button type="button" class="primary ag-task-preview" data-action="preview-solution-task">Xem lời giải chờ duyệt</button>':''}${showRetryAction?`<button type="button" class="ag-task-retry" data-action="retry-solution-task" title="Chạy lại tác vụ vừa rồi">${retryIconSVG}<span>Chạy lại tác vụ vừa rồi</span></button>`:''}`;
 return `<section class="solution-chat-task${task.running?' is-running':task.applied?' is-applied':''}" aria-label="Tiến độ tạo lời giải"><div class="ag-task-head"><h3>${esc(task.title||'Tạo lời giải chi tiết')}</h3><div class="ag-task-head-right">${retryHeadBtn}<span class="ag-task-timer"${timerAttr}>${esc(elapsed)}</span></div></div><div class="ag-step-card">${checklistHTML}${barHTML}</div>${details}${actionsHTML?`<div class="ag-task-actions">${actionsHTML}</div>`:''}</section>`;
}

export async function readSolutionResponse(response,onProgress){
 if(!response.headers?.get('content-type')?.includes('text/event-stream')){
  const payload=await response.json().catch(()=>null);
  if(!response.ok){const error=Error(payload?.error||payload?.detail||`AI chưa tạo được lời giải (${response.status}).`);error.code=payload?.code||'server_error';error.status=response.status;throw error;}
  if(!payload||typeof payload!=='object')throw Error('Phản hồi máy chủ không đúng định dạng JSON.');
  return payload;
 }
 if(!response.body)throw Error('Kết nối bị gián đoạn trước khi AI trả kết quả. Đề hiện tại được giữ nguyên.');
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',result;
 const consume=()=>{
  const frames=buffer.split(/\n\n/);buffer=frames.pop();
  for(const frame of frames){
   const type=frame.match(/^event:\s*(.+)$/m)?.[1]?.trim();
   const raw=frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
   if(!raw)continue;
   const data=JSON.parse(raw);
   if(type==='progress')onProgress?.(data);
   if(type==='result')result=data;
   if(type==='error'){const error=Error(data.error||'AI chưa tạo được lời giải.');error.code=data.code||'server_error';error.status=409;throw error;}
  }
 };
 try{
  for(;;){const chunk=await reader.read();if(chunk.done)break;buffer=(buffer+decoder.decode(chunk.value,{stream:true})).replace(/\r\n/g,'\n').replace(/\r(?!$)/g,'\n');consume();}
  buffer=(buffer+decoder.decode()).replace(/\r\n?/g,'\n');if(buffer.trim()){buffer+='\n\n';consume();}
  if(!result)throw Error('Kết nối bị gián đoạn trước khi AI trả kết quả. Đề hiện tại được giữ nguyên.');
  return result;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
