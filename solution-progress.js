import {processingDetailsHTML,processingLogHTML} from './assets/processing-details.js';
import {esc} from './core.js';

const tasks=new Map();
let taskSequence=0;
export function setSolutionTask(examId,update={}){
 update=update&&typeof update==='object'?update:{};
 const previous=Array.isArray(update.events)?{events:[],running:true}:(tasks.get(examId)||{events:[],running:true});
 const events=[...(Array.isArray(update.events)?update.events:previous.events)];
 if(update.message&&events.at(-1)?.message!==update.message)events.push({stage:update.stage||'progress',message:update.message});
 const progressKey=Array.isArray(update.events)||!previous.progressKey?`solution-${examId}-${++taskSequence}`:previous.progressKey;
 const task={...previous,...update,progressKey,events:events.slice(-80)};
 tasks.set(examId,task);return task;
}
export function solutionTaskRunning(examId){return tasks.get(examId)?.running===true;}
export function solutionTaskHTML(examId){
 const task=tasks.get(examId);if(!task)return '';
 const current='current' in task?task.current:task.questionNumber;
 const label=task.running?(current?`Đang xử lý câu ${current}`:task.message||'Đang xử lý…'):(task.message||'Kết quả xử lý');
 const meta=Number.isFinite(task.total)?`Đã xử lý ${task.completed||0}/${task.total} câu · Có kết quả: ${task.generated||0} · Lỗi: ${task.failed||0} · Bỏ qua: ${task.skipped||0}`:'';
 const details=processingDetailsHTML({key:task.progressKey,label,running:task.running,meta,content:processingLogHTML(task.events.map(event=>event.message))});
 return `<section class="solution-chat-task" aria-label="Tiến độ tạo lời giải"><h3>${esc(task.title||'Tạo lời giải chi tiết')}</h3>${details}${task.running?'<button type="button" data-action="stop-all-solutions">Dừng tạo lời giải</button>':''}${task.ready?'<button type="button" class="primary" data-action="preview-solution-task">Xem lời giải chờ duyệt</button>':''}</section>`;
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
