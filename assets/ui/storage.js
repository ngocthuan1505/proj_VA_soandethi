import {randomUUID} from './uuid.js';
import {extractApiErrorMessage} from './core.js';
const TAB_SESSION_KEY='mach-storage-tab';
let tabIdPromise;
function claimTabId(locks,id){
 return new Promise(resolve=>{
  let settled=false;
  const done=status=>{if(!settled){settled=true;resolve(status);}};
  try{
   Promise.resolve(locks.request(TAB_SESSION_KEY+':'+id,{ifAvailable:true},lock=>{
    done(lock?'acquired':'busy');
    if(lock)return new Promise(()=>{});
   })).catch(()=>done('unavailable'));
  }catch{done('unavailable');}
 });
}
function tabId(){
 return tabIdPromise??=(async()=>{
  let session,id;
  try{session=globalThis.sessionStorage;id=session?.getItem(TAB_SESSION_KEY);}catch{}
  const locks=globalThis.window?.navigator?.locks;
  // Một tab được nhân bản có thể nhận bản sao sessionStorage của tab nguồn; lỗi API Web Locks không đồng nghĩa khóa đang bận.
  if(id&&(!locks||await claimTabId(locks,id)!=='busy'))return id;
  id=randomUUID();
  if(locks)await claimTabId(locks,id);
  try{session?.setItem(TAB_SESSION_KEY,id);}catch{}
  return id;
 })();
}
async function pendingKey(key){return '__pending:'+await tabId()+':'+key;}
const contexts=new Map();
function contextFor(id){
 if(!contexts.has(id))contexts.set(id,{id,revision:0,stateConflict:false,baseState:null,pending:new Map(),inflight:new WeakMap(),disk:Promise.resolve(),remote:Promise.resolve()});
 return contexts.get(id);
}
let active=contextFor('local');
export const setIdentity=id=>{active=contextFor(id||'local');};
let cachedIdb=null,dbp=null;
async function requireDb(){
 if(typeof indexedDB==='undefined')throw Error('IndexedDB không khả dụng trong môi trường này.');
 if(!dbp||cachedIdb!==indexedDB){
  cachedIdb=indexedDB;
  dbp=new Promise((resolve,reject)=>{
   const request=indexedDB.open('tro-ly-soan-de-v1',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('kv');
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
 }
 return dbp;
}
async function localGet(ctx,key){
 const db=await requireDb();
 return new Promise((resolve,reject)=>{
  const request=db.transaction('kv').objectStore('kv').get(ctx.id+':'+key);
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
}
function writeCache(store,ctx,key,value,revision){
 const name=ctx.id+':'+key;
 if(key!=='state'){store.put(value,name);return;}
 const revisionKey=ctx.id+':__cacheRevision:state',request=store.get(revisionKey);
 request.onsuccess=()=>{
  if(revision<request.result)return;
  store.put(value,name);
  store.put(revision,revisionKey);
 };
}
async function localPut(ctx,key,value,revision){
 const db=await requireDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('kv','readwrite'),store=tx.objectStore('kv');
  if(revision===undefined)store.put(value,ctx.id+':'+key);
  else writeCache(store,ctx,key,value,revision);
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Không lưu được bản tạm.'));
 });
}
async function readPending(ctx,key){
 const name=ctx.id+':'+await pendingKey(key),legacyName=ctx.id+':__pending:'+key;
 const db=await requireDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('kv','readwrite'),store=tx.objectStore('kv'),request=store.get(name);
  let record;
  request.onsuccess=()=>{
   record=request.result;
   if(record)return;
   const legacy=store.get(legacyName);
   legacy.onsuccess=()=>{
    record=legacy.result;
    if(record?.value!==undefined){store.put(record,name);store.delete(legacyName);}
   };
  };
  tx.oncomplete=()=>resolve(record);
  tx.onerror=()=>reject(tx.error||Error('Không đọc được bản tạm.'));
  tx.onabort=()=>reject(tx.error||Error('Không đọc được bản tạm.'));
 });
}
async function updatePending(ctx,key,record,next){
 if(ctx.pending.get(key)?.id!==record.id)return;
 const name=ctx.id+':'+await pendingKey(key);
 if(ctx.pending.get(key)?.id!==record.id)return;
 const db=await requireDb();
 if(ctx.pending.get(key)?.id!==record.id)return;
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('kv','readwrite'),store=tx.objectStore('kv');
  if(next)store.put(next,name);
  else store.delete(name);
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
  tx.onabort=()=>reject(tx.error||Error('Không lưu được bản tạm.'));
 });
}
function disk(ctx,work){const operation=ctx.disk.then(work);ctx.disk=operation.catch(()=>{});return operation;}
function sameIdentity(ctx){if(ctx!==active)throw Error('Tài khoản đã đổi. Bản nháp được giữ riêng; đăng nhập lại đúng tài khoản để đồng bộ.');}
export function workspaceHeaders(ctx=active){return ctx.id.startsWith('team:')?{'X-Workspace-Context':ctx.id}:{};}
function slimBaseState(value){
 if(!value||typeof value!=='object')return structuredClone(value);
 const copy={...value};
 if(Array.isArray(value.exams)){
  copy.exams=value.exams.map(exam=>{
   if(!exam||typeof exam!=='object')return structuredClone(exam);
   const {history:_h,undo:_u,redo:_r,chat:_c,...rest}=exam;
   return structuredClone(rest);
  });
 }
 const {exams,...topRest}=copy;
 const clonedTop=structuredClone(topRest);
 if(exams!==undefined)clonedTop.exams=exams;
 return clonedTop;
}
function send(ctx,key,record,saved=Promise.resolve()){
 if(ctx.inflight.has(record))return ctx.inflight.get(record);
 const operation=ctx.remote.then(async()=>{
  try { await saved; } catch (error) { throw Object.assign(error, { localSaveFailed: true }); }
  sameIdentity(ctx);
  if(key==='state')record.base=ctx.revision;
  const response=await fetch('/api/kv',{method:'PUT',headers:{...workspaceHeaders(ctx),'Content-Type':'application/json',...(key==='state'?{'If-Match':String(record.base),'X-Workspace-Write':'state'}:{})},body:JSON.stringify({key,value:record.value})});
  let result;try{result=await response.json();}catch{throw Error('Máy chủ chưa trả kết quả lưu hợp lệ. Bản tạm vẫn được giữ.');}
  if(!response.ok){
   if(key==='state'&&response.status===409&&result.code==='stale_snapshot'){
    ctx.stateConflict=true;
    const latest=ctx.pending.get(key);
    if(latest){
     latest.conflict=true;
     await disk(ctx,()=>updatePending(ctx,key,latest,latest));
    }
   }
   throw Object.assign(Error(extractApiErrorMessage(result,'Không lưu được dữ liệu trên máy chủ. Bản tạm vẫn được giữ.')),{status:response.status});
  }
  if(key==='state'){ctx.revision=result.revision;ctx.stateConflict=false;ctx.baseState=slimBaseState(record.value);}
  await disk(ctx,async()=>{
   await localPut(ctx,key,record.value,result.revision);
   const latest=ctx.pending.get(key);
   if(latest===record){
    await updatePending(ctx,key,record,null);
    if(ctx.pending.get(key)===record)ctx.pending.delete(key);
   }
   else if(latest){
    // Lần lưu cũ chỉ được cập nhật base, không xóa nháp mới hơn đang chờ.
    if(key==='state')latest.base=result.revision;
    await updatePending(ctx,key,latest,latest);
   }
  });
 });
 ctx.inflight.set(record,operation);
 operation.then(()=>ctx.inflight.delete(record),()=>ctx.inflight.delete(record));
 ctx.remote=operation.catch(()=>{});return operation;
}
export function hasStateConflict(){return active.stateConflict;}
export function hasPendingWrites(){return active.pending.size>0;}
export function hasRemoteState(){return active.revision>0&&active.baseState!==null;}
export async function syncLatestRemoteStateIfClean({canApply=()=>true}={}){
 const ctx=active;
 if(ctx.pending.has('state')||ctx.stateConflict||!canApply())return {updated:false};
 try{
  const headers={...workspaceHeaders(ctx),...(ctx.revision>0?{'X-Known-Revision':String(ctx.revision)}:{})};
  const response=await fetch('/api/kv?key=state',{headers,cache:'no-store'});
  if(!response.ok)return {updated:false};
  const result=await response.json();
  if(result?.unchanged)return {updated:false};
  if(ctx!==active||ctx.pending.has('state')||ctx.stateConflict||!canApply())return {updated:false};
  if(!Number.isSafeInteger(result?.revision)||result.revision<=ctx.revision||!Array.isArray(result?.value?.exams))return {updated:false};
  await disk(ctx,()=>localPut(ctx,'state',result.value,result.revision));
  if(ctx!==active||ctx.pending.has('state')||ctx.stateConflict||!canApply())return {updated:false};
  ctx.revision=result.revision;
  ctx.baseState=slimBaseState(result.value);
  return {updated:true,value:result.value};
 }catch{
  return {updated:false};
 }
}
export async function retryPendingWrites(){
 const ctx=active;
 if(ctx.restoring)return;
 let firstError=null;
 for(const [key,record] of [...ctx.pending]){
  sameIdentity(ctx);
  if(ctx.pending.get(key)!==record)continue;
  try{await send(ctx,key,record);}catch(error){firstError??=error;}
 }
 if(firstError)throw firstError;
}
function questionContentKey(q){
 if(!q||typeof q!=='object')return '';
 return JSON.stringify({
  type:q.type||'mcq',
  stem:q.stem||'',
  richDoc:q.richDoc||null,
  optionDocs:q.optionDocs||null,
  explanationDoc:q.explanationDoc||null,
  options:q.options||[],
  answer:q.answer??null,
  answerKnown:q.answerKnown!==false,
  answerText:q.answerText||'',
  truthValues:q.truthValues||[],
  points:q.points??null,
  explanation:q.explanation||'',
  solutionSteps:q.solutionSteps||[],
  rubric:q.rubric||[],
  topic:q.topic||'',
  level:q.level??null,
  source:q.source||null,
  tables:q.tables||[],
  images:q.images||[],
  audio:q.audio||null,
  pageBreak:Boolean(q.pageBreak),
 });
}
function mergeQuestionFieldsAndLists(baseExam,savedExam,editedExam){
 const baseList=Array.isArray(baseExam?.questions)?baseExam.questions:[];
 const savedList=Array.isArray(savedExam?.questions)?savedExam.questions:[];
 const editedList=Array.isArray(editedExam?.questions)?editedExam.questions:[];
 const baseMap=new Map(baseList.filter(q=>q?.id).map(q=>[q.id,q]));
 const savedMap=new Map(savedList.filter(q=>q?.id).map(q=>[q.id,q]));
 const editedMap=new Map(editedList.filter(q=>q?.id).map(q=>[q.id,q]));
 const contentKeys=new WeakMap();
 const contentKey=q=>{
  if(!q||typeof q!=='object')return '';
  if(!contentKeys.has(q))contentKeys.set(q,questionContentKey(q));
  return contentKeys.get(q);
 };
 const conflicts=[];
 const mergedQuestions=[];
 const seenIds=new Set();
 for(let i=0;i<savedList.length;i++){
  const s=savedList[i];
  if(!s?.id){mergedQuestions.push(structuredClone(s));continue;}
  seenIds.add(s.id);
  const b=baseExam?baseMap.get(s.id):null;
  const ed=editedMap.get(s.id);
  if(!ed){
   const sChanged=b?contentKey(b)!==contentKey(s):true;
   if(baseExam&&!sChanged)continue;
   mergedQuestions.push(structuredClone(s));
   continue;
  }
  const sameContent=contentKey(s)===contentKey(ed);
  if(sameContent){
   mergedQuestions.push(structuredClone(Number(ed.v||0)>Number(s.v||0)?ed:s));
   continue;
  }
  if(baseExam){
   const sChanged=b?contentKey(b)!==contentKey(s):true;
   const edChanged=b?contentKey(b)!==contentKey(ed):true;
   if(sChanged&&edChanged){
    conflicts.push({ordinal:i+1,id:s.id});
   }else if(edChanged&&!sChanged){
    const chosen=structuredClone(ed);
    chosen.v=Math.max(Number(ed.v||1),Number(s.v||1))+1;
    mergedQuestions.push(chosen);
   }else{
    mergedQuestions.push(structuredClone(s));
   }
  }else{
   const sv=Number(s.v||1),ev=Number(ed.v||1);
   if(ev>sv){
    const chosen=structuredClone(ed);
    chosen.v=ev+1;
    mergedQuestions.push(chosen);
   }else if(sv>ev){
    mergedQuestions.push(structuredClone(s));
   }else{
    conflicts.push({ordinal:i+1,id:s.id});
   }
  }
 }
 for(const ed of editedList){
  if(!ed?.id||seenIds.has(ed.id))continue;
  const b=baseExam?baseMap.get(ed.id):null;
  if(!b){mergedQuestions.push(structuredClone(ed));continue;}
  if(contentKey(b)!==contentKey(ed)){
   conflicts.push({ordinal:editedList.indexOf(ed)+1,id:ed.id,deletedInOther:true});
  }
 }
 if(conflicts.length){
  const labels=conflicts.map(c=>c.deletedInOther?`Câu ${c.ordinal} (đã bị xóa ở cửa sổ khác trong khi đang sửa)`:`Câu ${c.ordinal}`).join(', ');
  const hasDeleted=conflicts.some(c=>c.deletedInOther);
  const err=Error(hasDeleted
   ?`Có câu xung đột giữa 2 cửa sổ (${labels}). Hãy bấm “Lưu bản này thành đề riêng” để giữ vẹn cả 2 bản.`
   :`Có câu bị sửa ở cả 2 cửa sổ (${labels}). Hãy bấm “Lưu bản này thành đề riêng” để giữ vẹn cả 2 bản.`);
  err.conflictQuestions=conflicts;
  throw err;
 }
 const pickField=(field,fallback)=>{
  if(baseExam){
   const bv=JSON.stringify(baseExam[field]??null),sv=JSON.stringify(savedExam[field]??null),ev=JSON.stringify(editedExam[field]??null);
   if(ev!==bv&&sv===bv)return structuredClone(editedExam[field]);
   return structuredClone(savedExam[field]??fallback);
  }
  return structuredClone(savedExam[field]??editedExam[field]??fallback);
 };
 const docMap=new Map();
 for(const d of [...(savedExam.docs||[]),...(editedExam.docs||[])]){
  if(d?.id&&!docMap.has(d.id))docMap.set(d.id,structuredClone(d));
  else if(d?.id&&Number(d.version||0)>Number(docMap.get(d.id).version||0))docMap.set(d.id,structuredClone(d));
 }
 return {
  ...structuredClone(savedExam),
  title:pickField('title',savedExam.title),
  subject:pickField('subject',savedExam.subject),
  grade:pickField('grade',savedExam.grade),
  minutes:pickField('minutes',savedExam.minutes),
  school:pickField('school',savedExam.school),
  department:pickField('department',savedExam.department),
  teacherTeam:pickField('teacherTeam',savedExam.teacherTeam),
  examPeriod:pickField('examPeriod',savedExam.examPeriod),
  academicYear:pickField('academicYear',savedExam.academicYear),
  variantCode:pickField('variantCode',savedExam.variantCode),
  examCode:pickField('examCode',savedExam.examCode),
  classLabel:pickField('classLabel',savedExam.classLabel),
  layout:pickField('layout',savedExam.layout),
  instructions:pickField('instructions',savedExam.instructions),
  matrix:pickField('matrix',savedExam.matrix||[]),
  matrixConfirmed:Boolean(savedExam.matrixConfirmed||editedExam.matrixConfirmed),
  docs:[...docMap.values()],
  questions:mergedQuestions,
  revision:Math.max(Number(editedExam.revision||0),Number(savedExam.revision||0))+1,
  updated:Date.now(),
 };
}
export {mergeQuestionFieldsAndLists,mergeQuestionFieldsAndLists as mergeExamChanges};
export async function resolveStateConflict(mode, examId) {
 const ctx=active;
 if(ctx.restoring)throw Error('Đang mở bản đã chọn.');
 ctx.restoring=true;
 try{
  await ctx.remote;await ctx.disk;sameIdentity(ctx);
  const draft=ctx.pending.get('state');
  if(!ctx.stateConflict||!draft)throw Error('Bản đang soạn đã đổi. Hãy thử lại.');
  const response=await fetch('/api/kv?key=state',{headers:workspaceHeaders(ctx),cache:'no-store'});
  if(!response.ok)throw Error('Chưa mở được bản đã lưu. Bản đang soạn vẫn còn trên máy.');
  const {value,revision}=await response.json();sameIdentity(ctx);
  if(!Array.isArray(value?.exams)||!Number.isSafeInteger(revision)||revision<ctx.revision)throw Error('Chưa đọc được bản đã lưu. Bản đang soạn vẫn còn trên máy.');
  if(mode==='keep-exam'||mode==='merge-exam'||mode==='save-as-copy'){
   const edited=draft.value.exams.find(exam=>exam.id===examId);
   const saved=value.exams.find(exam=>exam.id===examId);
   let next;
   if(mode==='save-as-copy'){
    if(!edited)throw Error('Không tìm thấy đề đang soạn để tách bản riêng.');
    const copyId=randomUUID();
    const baseTitle=String(edited.title||'Đề kiểm tra').trim();
    const sameTitle=saved&&String(saved.title||'').trim()===baseTitle;
    const copy={...structuredClone(edited),id:copyId,revision:1,updated:Date.now(),...(sameTitle?{title:`${baseTitle} (Bản từ cửa sổ này)`}:{})};
    const nextExams=[...value.exams.map(item=>structuredClone(item))];
    const savedIdx=nextExams.findIndex(item=>item.id===examId);
    if(savedIdx>=0)nextExams.splice(savedIdx+1,0,copy);
    else nextExams.unshift(copy);
    next={...value,current:copyId,exams:nextExams};
   }else if(mode==='merge-exam'){
    if(!edited||!saved)throw Error('Đề này đã được chuyển hoặc xóa ở cửa sổ khác. Hãy chọn “Lưu bản này thành đề riêng” để giữ nội dung.');
    const baseExam=draft.baseSnapshot?.exams?.find(exam=>exam.id===examId)||null;
    const merged=mergeQuestionFieldsAndLists(baseExam,saved,edited);
    next={...value,current:examId,exams:value.exams.map(item=>item.id===examId?merged:item)};
   }else{
    if(!edited||!saved)throw Error('Đề này đã được chuyển hoặc xóa ở cửa sổ khác. Hãy tải bản đang soạn để giữ nội dung.');
    const exam={...edited,revision:Math.max(edited.revision||0,saved.revision||0)+1};
    next={...value,current:examId,exams:value.exams.map(item=>item.id===examId?exam:item)};
   }
   const result=await fetch('/api/kv',{
    method:'PUT',
    headers:{...workspaceHeaders(ctx),'Content-Type':'application/json','If-Match':String(revision),'X-Workspace-Write':'state'},
    body:JSON.stringify({key:'state',value:next}),
   });
   if(!result.ok)throw Error('Bản đã lưu vừa thay đổi hoặc chưa lưu được. Bản đang soạn vẫn còn trên máy.');
   const receipt=await result.json();sameIdentity(ctx);
   if(!Number.isSafeInteger(receipt.revision))throw Error('Chưa xác nhận được lần lưu. Bản đang soạn vẫn còn trên máy.');
   await adopt(next,receipt.revision);
   return next;
  }
  await adopt(value,revision);
  return value;
  async function adopt(workspace, workspaceRevision){
   await disk(ctx,async()=>{
    await localPut(ctx,'state',workspace,workspaceRevision);
    await updatePending(ctx,'state',draft,null);
   });
   sameIdentity(ctx);
   ctx.pending.delete('state');
   ctx.revision=workspaceRevision;
   ctx.baseState=slimBaseState(workspace);
   ctx.stateConflict=false;
  }
 }finally{ctx.restoring=false;}
}
function toJsonComparable(value){
 if(value&&typeof value==='object'&&typeof value.toJSON==='function')value=value.toJSON();
 if(typeof value==='number'&&!Number.isFinite(value))return null;
 return value;
}
function isOmittedJsonProp(value){
 return value===undefined||typeof value==='function'||typeof value==='symbol';
}
function canonicalJsonEqual(left,right){
 const a=toJsonComparable(left),b=toJsonComparable(right);
 if(a===b)return true;
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)||Array.isArray(b)){
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++){
   const ai=isOmittedJsonProp(a[i])?null:a[i];
   const bi=isOmittedJsonProp(b[i])?null:b[i];
   if(!canonicalJsonEqual(ai,bi))return false;
  }
  return true;
 }
 const keysA=Object.keys(a).filter(k=>!isOmittedJsonProp(a[k]));
 const keysB=Object.keys(b).filter(k=>!isOmittedJsonProp(b[k]));
 if(keysA.length!==keysB.length)return false;
 for(const key of keysA){
  if(!Object.hasOwn(b,key)||isOmittedJsonProp(b[key]))return false;
  if(!canonicalJsonEqual(a[key],b[key]))return false;
 }
 return true;
}
export async function get(key,{requireRemote=false}={}){
 const ctx=active;await ctx.remote;await ctx.disk;
 const stored=ctx.pending.has(key)?null:await readPending(ctx,key);
 const queued=ctx.pending.get(key)||stored;
 if(queued?.value!==undefined){
  ctx.pending.set(key,queued);
  if(key==='state'){
   if(!ctx.revision)ctx.revision=queued.base||0;
   ctx.stateConflict=Boolean(queued.conflict);
  }
  if(requireRemote)throw Error('Còn thay đổi chờ đồng bộ. Kết nối lại và đồng bộ bản nháp trước khi tiếp tục.');
 }
 try{
  sameIdentity(ctx);
  const response=await fetch('/api/kv?key='+encodeURIComponent(key),{headers:workspaceHeaders(ctx)});
  if(response.status===401||response.status===403){const error=Error('Phiên đăng nhập đã hết hoặc không có quyền. Đăng nhập lại để mở dữ liệu.');error.auth=true;throw error;}
  if(response.status===409){const error=Error('Tài khoản đã đổi ở tab khác. Tải lại trang để mở đúng kho.');error.auth=true;throw error;}
  if(!response.ok)throw Error('Máy chủ chưa sẵn sàng.');
  const result=await response.json();sameIdentity(ctx);const latest=ctx.pending.get(key);
  if(latest){
   if(key==='state'){
    const conflict=result.revision!==(latest.base||0);
    if(conflict&&result.value!=null&&canonicalJsonEqual(result.value,latest.value)){
     await disk(ctx,async()=>{
      await localPut(ctx,'state',result.value,result.revision);
      await updatePending(ctx,'state',latest,null);
     });
     sameIdentity(ctx);
     ctx.pending.delete('state');
     ctx.revision=result.revision;
     ctx.baseState=slimBaseState(result.value);
     ctx.stateConflict=false;
     return result.value;
    }
    ctx.stateConflict=conflict;
    if(conflict&&!latest.conflict){
     latest.conflict=true;
     try{await disk(ctx,()=>updatePending(ctx,key,latest,latest));}catch{}
    }
   }
   if(result.revision===(latest.base||0))try{await send(ctx,key,latest);}catch{}
   return latest.value;
  }
  if(key==='state'&&result.revision<ctx.revision)return localGet(ctx,key);
  if(key==='state'){ctx.revision=result.revision;ctx.stateConflict=false;}
  if(result.value!==null){if(key==='state')ctx.baseState=slimBaseState(result.value);await disk(ctx,()=>localPut(ctx,key,result.value,result.revision));return result.value;}
  const legacy=await localGet(ctx,key);
  if(legacy!==undefined&&key.startsWith('file:')){sameIdentity(ctx);await put(key,legacy);}
  return legacy;
 }catch(error){
  if(requireRemote||error.auth||ctx!==active)throw error;
  if(key==='state')console.warn('Dùng bản lưu trong trình duyệt:',error.message);
 }
 const latest=ctx.pending.get(key);
 return latest?latest.value:localGet(ctx,key);
}
export function put(key,value){
 const ctx=active,prevPending=ctx.pending.get(key),record={id:randomUUID(),value:structuredClone(value),base:key==='state'?ctx.revision:0};
 if(key==='state'){
  // baseState is an immutable snapshot replaced after reads/writes, never edited in place.
  // Reuse it here; IndexedDB performs its own clone when persisting the record.
  const baseSnap=prevPending?.baseSnapshot||ctx.baseState||null;
  if(baseSnap)record.baseSnapshot=baseSnap;
 }
 if(ctx.restoring)return Promise.reject(Error('Đang khôi phục kho. Chờ hoàn tất trước khi sửa.'));
 if(key==='state'&&ctx.stateConflict)record.conflict=true;
 ctx.pending.set(key,record);
 const saved=disk(ctx,async()=>localPut(ctx,await pendingKey(key),record));
 return send(ctx,key,record,saved);
}
export async function allFiles(ids){const ctx=active,files=[];for(const id of ids){sameIdentity(ctx);const value=await get('file:'+id);sameIdentity(ctx);if(value)files.push([id,value]);}return Object.fromEntries(files);}

export async function allPersonalLessons(){
 const ctx=active;
 const response=await fetch('/api/lesson-catalog/sources',{headers:workspaceHeaders(ctx)}).catch(()=>null);
 sameIdentity(ctx);
 if(!response||response.status===404)return null;
 if(!response.ok)throw Error('Chưa đọc được kho học liệu cá nhân để sao lưu.');
 const {sources}=await response.json();
 sameIdentity(ctx);
 if(!Array.isArray(sources))throw Error('Kho học liệu cá nhân trả dữ liệu không hợp lệ.');
 return sources.map(({owner_id,...source})=>source);
}

export async function allQuestionBank(){
 const ctx=active,limit=500,items=[];
 let offset=0;
 while(true){
  const response=await fetch(`/api/question-bank?limit=${limit}&offset=${offset}`,{headers:workspaceHeaders(ctx)}).catch(()=>null);
  sameIdentity(ctx);
  if(offset===0&&(!response||response.status===404))return null;
  if(!response||!response.ok)throw Error('Chưa đọc được ngân hàng câu hỏi để sao lưu.');
  const data=await response.json();
  sameIdentity(ctx);
  if(!Array.isArray(data?.items))throw Error('Ngân hàng câu hỏi trả dữ liệu không hợp lệ.');
  const page=data.items.map(entry=>entry&&typeof entry==='object'?(()=>{const {owner_id,...rest}=entry;return rest;})():entry);
  items.push(...page);
  offset+=page.length;
  const rawTotal=data.total;
  const total=rawTotal!==null&&rawTotal!==undefined&&rawTotal!==''&&typeof rawTotal!=='boolean'&&Number.isFinite(Number(rawTotal))?Number(rawTotal):null;
  if(page.length===0)break;
  if(total!==null&&items.length>=total)break;
  if(total===null&&data.hasMore===false)break;
  if(total===null&&data.hasMore!==true&&page.length<limit)break;
 }
 return items;
}

export async function allMatrixTemplates(){
 const ctx=active;
 const response=await fetch('/api/matrix-templates',{headers:workspaceHeaders(ctx)}).catch(()=>null);
 sameIdentity(ctx);
 if(!response||response.status===404)return null;
 if(!response.ok)throw Error('Chưa đọc được mẫu ma trận cá nhân để sao lưu.');
 const {templates}=await response.json();
 sameIdentity(ctx);
 if(!Array.isArray(templates))throw Error('Mẫu ma trận cá nhân trả dữ liệu không hợp lệ.');
 return templates.map(({owner_id,...tpl})=>tpl);
}

export async function allWorkspaceExtras(){
 const ctx=active;
 const response=await fetch('/api/workspace/backup/extras',{headers:workspaceHeaders(ctx)}).catch(()=>null);
 sameIdentity(ctx);
 if(!response||response.status===404)return null;
 let data=null,parsedOk=false;
 try{data=await response.json();parsedOk=true;}catch{}
 sameIdentity(ctx);
 if(!response.ok){
  if(response.status===503&&data?.code==='not_migrated')return null;
  throw Error(extractApiErrorMessage(data,'Chưa đọc được dữ liệu sao lưu mở rộng (Studio, hội thoại, chiến dịch, nhắc lịch).'));
 }
 if(!parsedOk||!data||typeof data!=='object'||Array.isArray(data))throw Error('Dữ liệu sao lưu mở rộng trả về không hợp lệ.');
 const stripOwner=(items,label)=>{
  if(items===undefined||items===null)return [];
  if(!Array.isArray(items))throw Error(`${label} trong dữ liệu sao lưu mở rộng không hợp lệ.`);
  return items.map(entry=>entry&&typeof entry==='object'?(()=>{const {owner_id,...rest}=entry;return rest;})():entry);
 };
 return {
  studioArtifacts:stripOwner(data.studioArtifacts,'Học liệu Studio'),
  notebookChatTurns:stripOwner(data.notebookChatTurns,'Hội thoại theo nguồn'),
  examCampaigns:stripOwner(data.examCampaigns,'Chiến dịch soạn đề'),
  teacherReminders:stripOwner(data.teacherReminders,'Nhắc lịch giáo viên'),
 };
}

export async function previewRestore(backup){
 const ctx=active;await ctx.remote;await ctx.disk;sameIdentity(ctx);
 if(ctx.pending.size)throw Error('Còn bản nháp chưa đồng bộ. Tải bản sao hiện tại và xử lý đồng bộ trước khi khôi phục.');
 const body=JSON.stringify(backup);
 let response,result;
 try{
  response=await fetch('/api/workspace/restore/preview',{method:'POST',headers:{...workspaceHeaders(ctx),'Content-Type':'application/json'},body});
  result=await response.json();
 }catch{
  sameIdentity(ctx);
  throw Error('Chưa nhận được phản hồi hợp lệ khi kiểm bản sao. Kiểm tra kết nối rồi thử lại. Bản nháp vẫn được giữ.');
 }
 sameIdentity(ctx);
 if(!response.ok)throw Error(extractApiErrorMessage(result,'Chưa kiểm được bản sao.'));
 if(result.revision!==ctx.revision)throw Error('Kho đã đổi ở cửa sổ khác. Tải lại trước khi khôi phục.');
 return result;
}

export async function restoreBackup(backup,revision){
 const ctx=active;if(ctx.restoring)throw Error('Đang khôi phục kho.');ctx.restoring=true;
 try{
  await ctx.remote;await ctx.disk;sameIdentity(ctx);
  if(ctx.pending.size||ctx.revision!==revision)throw Error('Bản nháp/kho đã đổi sau khi xem trước. Đồng bộ và mở lại bản sao.');
  let response,result;
  try{
   response=await fetch('/api/workspace/restore',{method:'POST',headers:{...workspaceHeaders(ctx),'Content-Type':'application/json','If-Match':String(revision)},body:JSON.stringify(backup)});
   result=await response.json();
  }catch{
   sameIdentity(ctx);
   throw Error('Chưa xác định được kết quả khôi phục. Khi có mạng, tải lại trang và kiểm tra kho trước khi thử lại.');
  }
  sameIdentity(ctx);
  if(!response.ok)throw Error(extractApiErrorMessage(result,'Chưa khôi phục được dữ liệu.'));
  ctx.revision=result.revision;ctx.stateConflict=false;
  const fileRemap=result.fileRemap||{};
  const normalizedFileTypes=result.normalizedFileTypes||{};
  let restoredState=backup.format==='tro-ly-soan-de-batch'?result.state:backup.state;
  let restoredRevision=result.revision;
  if(!restoredState){
   try{
    const stateResponse=await fetch('/api/kv?key=state',{headers:workspaceHeaders(ctx)});
    if(stateResponse.ok){
     const statePayload=await stateResponse.json();
     if(statePayload?.value&&typeof statePayload.value==='object'&&statePayload.revision>=restoredRevision){
      restoredState=statePayload.value;
      restoredRevision=statePayload.revision;
     }
    }
   }catch{}
   sameIdentity(ctx);
  }
  try{
   await disk(ctx,async()=>{
    const database=await requireDb(),prefix=ctx.id+':'+await pendingKey('');
    await new Promise((resolve,reject)=>{
     const tx=database.transaction('kv','readwrite'),store=tx.objectStore('kv');
     if(restoredState)writeCache(store,ctx,'state',restoredState,restoredRevision);
     store.delete(prefix+'state');
     for(const [id,value] of Object.entries(backup.files||{})){
      if(value===undefined)continue;
      const key='file:'+(Object.hasOwn(fileRemap,id)?fileRemap[id]:id);
      const mime=Object.hasOwn(normalizedFileTypes,id)?normalizedFileTypes[id]:null;
      const cachedFile=mime?`data:${mime};base64,${value.slice(value.indexOf(',')+1).replace(/\s/g,'')}`:value;
      writeCache(store,ctx,key,cachedFile,result.revision);
      store.delete(prefix+key);
     }
     tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Chưa lưu được cache.'));
    });
   });
   if(!restoredState)result.cacheWarning='Kho đã khôi phục trên máy chủ; tải lại khi còn kết nối để cập nhật bộ nhớ trình duyệt.';
  }catch{result.cacheWarning='Kho đã khôi phục trên máy chủ; tải lại khi còn kết nối để cập nhật bộ nhớ trình duyệt.';}
  return result;
 }finally{ctx.restoring=false;}
}
