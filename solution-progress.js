import {esc} from './core.js';

const tasks=new Map();
export function setSolutionTask(examId,update){
 const previous=tasks.get(examId)||{events:[],running:true};
 const events=[...(Array.isArray(update.events)?update.events:previous.events)];
 if(update.message&&events.at(-1)?.message!==update.message)events.push({stage:update.stage||'progress',message:update.message});
 const task={...previous,...update,events:events.slice(-80)};
 tasks.set(examId,task);return task;
}
export function solutionTaskHTML(examId){
 const task=tasks.get(examId);if(!task)return '';
 return `<section class="solution-chat-task" aria-label="Tiến độ tạo lời giải"><h3>${esc(task.title||'Tạo lời giải chi tiết')}</h3><ol role="log" aria-live="polite">${task.events.map(event=>`<li data-solution-stage="${esc(event.stage)}">${esc(event.message)}</li>`).join('')}</ol>${task.running?'<p role="status">Đang xử lý…</p><button type="button" data-action="stop-all-solutions">Dừng tạo lời giải</button>':''}${task.ready?'<button type="button" class="primary" data-action="preview-solution-task">Xem lời giải chờ duyệt</button>':''}</section>`;
}

export async function readSolutionResponse(response,onProgress){
 if(!response.headers?.get('content-type')?.includes('text/event-stream'))return response.json();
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
  for(;;){const chunk=await reader.read();if(chunk.done)break;buffer+=decoder.decode(chunk.value,{stream:true}).replace(/\r\n/g,'\n');consume();}
  buffer+=decoder.decode();if(buffer.trim()){buffer+='\n\n';consume();}
  if(!result)throw Error('Kết nối bị gián đoạn trước khi AI trả kết quả. Đề hiện tại được giữ nguyên.');
  return result;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
