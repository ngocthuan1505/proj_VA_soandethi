let deps=null,bound=false;

const SLOT_SELECTOR='.paper .paper-editable-text[contenteditable="true"], .paper [data-exam-field="title"], .paper textarea.instructions:not(.is-empty-instructions), .paper .stem-editor, .paper .rich-field-editor, .paper textarea[data-q-field="explanation"], .paper input[data-q-field="answerText"], .paper textarea[data-q-field="solutionSteps"]';

function isVisible(el){
 if(!el?.isConnected)return false;
 const r=el.getBoundingClientRect();
 return r.width>0||r.height>0;
}

export function getPaperSlots(){
 return [...document.querySelectorAll(SLOT_SELECTOR)].filter(isVisible);
}

function slotEditor(slot){
 if(!slot)return null;
 if(slot.matches('.stem-editor,.rich-field-editor')){
  if(!slot.dataset.editorMounted)deps.createEditor(slot);
  return deps.editors.get(slot.dataset.editorKey)||null;
 }
 return null;
}

function isEmptyRichNode(node){
 if(!node)return false;
 if(node.type==='paragraph'){
  const kids=node.content||[];
  return !kids.length||kids.every(c=>c.type==='text'&&!String(c.text||'').trim());
 }
 return false;
}

function hasQuestionReferences(q){
 if(!q)return false;
 const hasSource=Boolean(q.source&&(typeof q.source==='object'?(q.source.docId||q.source.location||q.source.quote):q.source));
 const hasDataRefs=Boolean((Array.isArray(q.dataRefs)&&q.dataRefs.length)||q.dataLinked===true||['max','difference'].includes(q.rule)||q.quote);
 const hasEvidence=Boolean((Array.isArray(q.evidence)&&q.evidence.length)||(Array.isArray(q.citations)&&q.citations.length)||(Array.isArray(q.check?.evidence)&&q.check.evidence.length));
 return hasSource||hasDataRefs||hasEvidence;
}

function hasRichDocText(doc){
 if(!doc||typeof doc!=='object')return false;
 if(deps?.richPlain){
  try{if(String(deps.richPlain(doc)||'').trim())return true;}catch{}
 }
 const walk=node=>{
  if(!node||typeof node!=='object')return false;
  if(node.type==='text'&&String(node.text||'').trim())return true;
  if(node.type==='mathInline'||node.type==='mathBlock'||node.type==='image'||node.type==='table')return true;
  return Array.isArray(node.content)?node.content.some(walk):false;
 };
 return walk(doc);
}

function hasQuestionSolutionOrGradingData(q){
 if(!q)return false;
 const hasExplanation=Boolean(String(q.explanation||'').trim())||hasRichDocText(q.explanationDoc);
 const hasSteps=Array.isArray(q.solutionSteps)
  ?q.solutionSteps.some(s=>String(s||'').trim())
  :Boolean(String(q.solutionSteps||'').trim());
 const hasSolutionDoc=hasRichDocText(q.solutionDoc)||hasRichDocText(q.solutionStepsDoc);
 const hasRubric=Array.isArray(q.rubric)&&q.rubric.some(r=>r&&(String(r.text||r.criterion||r.content||r.step||'').trim()||Number(r.points)>0||Number(r.pointsQ4)>0||hasRichDocText(r.richDoc)));
 const hasAnswerText=Boolean(String(q.answerText||'').trim());
 const hasAnswer=(q.answer!==null&&q.answer!==undefined&&q.answer!=='')
  ||(Array.isArray(q.truthValues)&&q.truthValues.some(v=>typeof v==='boolean'));
 const hasPassage=Boolean(String(q.passageId||'').trim());
 const hasPoints=(Number(q.points)>0)||(Number(q.pointsQ4)>0);
 const hasIndependent=Boolean(q.independentCheck&&typeof q.independentCheck==='object'&&(q.independentCheck.solution||q.independentCheck.explanation||q.independentCheck.verdict||q.independentCheck.answer!==undefined));
 return hasExplanation||hasSteps||hasSolutionDoc||hasRubric||hasAnswerText||hasAnswer||hasPassage||hasPoints||hasIndependent;
}

const PAPER_TYPE_ALIASES={
 mcq:'mcq',choice:'mcq',multichoice:'mcq','multiple choice':'mcq','trac nghiem':'mcq',tracnghiem:'mcq',
 truefalse:'truefalse','true false':'truefalse',tf:'truefalse','dung sai':'truefalse',dungsai:'truefalse',
 short:'short','short answer':'short',shortanswer:'short','tra loi ngan':'short',traloingan:'short',
 essay:'essay','tu luan':'essay',tuluan:'essay',
};
function normalizePaperQuestionType(rawType){
 const raw=String(rawType??'').normalize('NFC').trim().toLowerCase();
 if(!raw)return 'mcq';
 const folded=raw.replace(/[-_\s]+/g,' ').trim();
 return PAPER_TYPE_ALIASES[raw]||PAPER_TYPE_ALIASES[folded]||'mcq';
}

export function isQuestionEmpty(q){
 if(!q)return false;
 return !String(q.stem||'').trim()
  &&!hasRichDocText(q.richDoc)
  &&!(q.options||[]).some(o=>String(o||'').trim())
  &&!(q.optionDocs||[]).some(hasRichDocText)
  &&!String(q.passageText||'').trim()
  &&!hasRichDocText(q.passageRichDoc)
  &&!(q.images?.length)
  &&!(q.tables?.length)
  &&!(q.formulas?.length)
  &&!q.figure
  &&!q.audio
  &&!hasQuestionSolutionOrGradingData(q);
}

export function canMergeQuestions(prevQ,curQ){
 if(!prevQ||!curQ||prevQ.id===curQ.id)return false;
 if(hasQuestionReferences(prevQ)||hasQuestionReferences(curQ))return false;
 if(hasQuestionSolutionOrGradingData(prevQ)||hasQuestionSolutionOrGradingData(curQ))return false;
 const pType=normalizePaperQuestionType(prevQ.type),cType=normalizePaperQuestionType(curQ.type);
 if(['mcq','truefalse'].includes(pType)||['mcq','truefalse'].includes(cType))return false;
 if((prevQ.options||[]).some(o=>String(o||'').trim())||(curQ.options||[]).some(o=>String(o||'').trim()))return false;
 if((prevQ.optionDocs||[]).some(hasRichDocText)||(curQ.optionDocs||[]).some(hasRichDocText))return false;
 if(prevQ.audio||curQ.audio||prevQ.figure||curQ.figure)return false;
 if((prevQ.tables?.length)||(curQ.tables?.length)||(prevQ.images?.length)||(curQ.images?.length))return false;
 return pType===cType;
}

function isAtDocStart(editor){
 const {$from,empty}=editor.state.selection;
 if(!empty||$from.parentOffset!==0)return false;
 for(let d=$from.depth;d>0;d--)if($from.index(d-1)!==0)return false;
 return true;
}

function isAtDocEnd(editor){
 const {$to,empty}=editor.state.selection;
 if(!empty||$to.parentOffset!==$to.parent.content.size)return false;
 for(let d=$to.depth;d>0;d--)if($to.index(d-1)!==$to.node(d-1).childCount-1)return false;
 return true;
}

function isAtFirstVisualLine(editor){
 const {$from,empty}=editor.state.selection;
 if(!empty||$from.index(0)!==0)return false;
 if(editor.view.endOfTextblock('up'))return true;
 try{
  const cur=editor.view.coordsAtPos($from.pos);
  const start=editor.view.coordsAtPos(1);
  return Math.abs(cur.top-start.top)<=8;
 }catch{return false;}
}

function isAtLastVisualLine(editor){
 const {$to,empty}=editor.state.selection;
 if(!empty||$to.index(0)!==editor.state.doc.childCount-1)return false;
 if(editor.view.endOfTextblock('down'))return true;
 try{
  const cur=editor.view.coordsAtPos($to.pos);
  const end=editor.view.coordsAtPos(Math.max(1,editor.state.doc.content.size-1));
  return Math.abs(cur.bottom-end.bottom)<=8;
 }catch{return false;}
}

function focusSlot(slot,edge='start',targetX=null){
 if(!slot?.isConnected)return false;
 if(slot.matches('textarea,input')){
  slot.focus({preventScroll:false});
  const len=slot.value.length;
  const pos=edge==='start'||edge==='top'?0:len;
  try{slot.setSelectionRange(pos,pos);}catch{}
  return true;
 }
 if(slot.matches('.paper-editable-text[contenteditable="true"]')){
  slot.focus({preventScroll:false});
  const sel=window.getSelection();
  if(sel){
   const r=document.createRange();
   r.selectNodeContents(slot);
   r.collapse(edge==='start'||edge==='top');
   sel.removeAllRanges();
   sel.addRange(r);
  }
  return true;
 }
 const ed=slotEditor(slot);
 if(!ed||ed.isDestroyed)return false;
 const docSize=ed.state.doc.content.size;
 if(targetX!=null&&(edge==='top'||edge==='bottom')){
  const pm=slot.querySelector('.ProseMirror')||slot;
  const rect=pm.getBoundingClientRect();
  const y=edge==='top'?rect.top+8:Math.max(rect.top+4,rect.bottom-8);
  const hit=ed.view.posAtCoords({left:targetX,top:y});
  if(hit&&Number.isInteger(hit.pos)){
   const pos=Math.max(1,Math.min(Math.max(1,docSize-1),hit.pos));
   ed.commands.focus(pos,{scrollIntoView:true});
   return true;
  }
 }
 const edgeTarget=edge==='start'||edge==='top'?'start':'end';
 ed.commands.focus(edgeTarget,{scrollIntoView:true});
 return true;
}

function focusQuestionStem(qId,pos=null){
 const el=document.querySelector(`.paper .stem-editor[data-rich-id="${qId}"]`);
 if(!el)return false;
 const ed=slotEditor(el);
 if(!ed||ed.isDestroyed)return false;
 if(pos==null){
  ed.commands.focus('end',{scrollIntoView:true});
  return true;
 }
 const max=Math.max(1,ed.state.doc.content.size-1);
 const target=Math.max(1,Math.min(max,pos));
 ed.commands.focus(target,{scrollIntoView:true});
 if(!el.contains(document.activeElement))ed.commands.focus('end',{scrollIntoView:true});
 return true;
}

function trimLastEmptyParagraph(editor){
 const doc=editor.state.doc;
 if(doc.childCount<=1)return false;
 const last=doc.lastChild;
 if(!last||!isEmptyRichNode(last.toJSON()))return false;
 const from=doc.content.size-last.nodeSize;
 const tr=editor.state.tr.delete(from,doc.content.size);
 editor.view.dispatch(tr);
 deps.flush(editor);
 deps.schedulePagesImmediate?.();
 return true;
}

function trimFirstEmptyParagraph(editor){
 const doc=editor.state.doc;
 if(doc.childCount<=1)return false;
 const first=doc.firstChild;
 if(!first||!isEmptyRichNode(first.toJSON()))return false;
 const tr=editor.state.tr.delete(0,first.nodeSize);
 editor.view.dispatch(tr);
 deps.flush(editor);
 deps.schedulePagesImmediate?.();
 return true;
}

function mergeQuestionDocs(prevQ,curQ){
 const prevDoc=prevQ.richDoc&&deps.richPlain(prevQ.richDoc)===prevQ.stem?structuredClone(prevQ.richDoc):deps.textToRich(prevQ.stem||'');
 const curDoc=curQ.richDoc&&deps.richPlain(curQ.richDoc)===curQ.stem?structuredClone(curQ.richDoc):deps.textToRich(curQ.stem||'');
 const prevContent=Array.isArray(prevDoc.content)?prevDoc.content:[];
 const curContent=Array.isArray(curDoc.content)?curDoc.content:[];
 const lastPrev=prevContent.at(-1);
 const firstCur=curContent[0];
 let merged;
 if(lastPrev?.type==='paragraph'&&firstCur?.type==='paragraph'){
  const joined={...lastPrev,content:[...(lastPrev.content||[]),...(firstCur.content||[])]};
  merged={type:'doc',content:[...prevContent.slice(0,-1),joined,...curContent.slice(1)]};
 }else{
  merged={type:'doc',content:[...prevContent,...curContent]};
 }
 const clean=deps.assignIds(merged);
 return {richDoc:clean,stem:deps.richPlain(clean)};
}

function toggleQuestionCompactTop(q,compact){
 const exam=deps.ctx.exam();
 const prevIdx=exam.questions.findIndex(x=>x.id===q.id)-1;
 deps.ctx.change(compact?'Thu gọn khoảng trống giữa câu':'Tách khoảng cách câu',()=>{
  q.compactTop=compact;
 },{renderPage:false});
 const card=document.getElementById('q-'+q.id);
 card?.classList.toggle('is-compact-top',compact);
 if(prevIdx>=0){
  const prevCard=document.getElementById('q-'+exam.questions[prevIdx].id);
  prevCard?.classList.toggle('has-compact-next',compact);
 }
 deps.schedulePagesImmediate?.();
}

export function handlePaperFlowKeyDown(view,event,editor){
 if(!deps||event.isComposing||view.composing)return false;
 const el=editor.options.element;
 if(!el?.closest?.('.paper'))return false;
 const slots=getPaperSlots();
 const slotIdx=slots.indexOf(el);
 if(slotIdx<0)return false;

 if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&['Home','End'].includes(event.key)){
  const position=event.key==='Home'?1:Math.max(1,editor.state.doc.content.size-1);
  if(editor.commands.setTextSelection(position)){
   event.preventDefault();
   return true;
  }
 }

 if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
  if(event.key==='ArrowDown'&&isAtLastVisualLine(editor)){
   const next=slots[slotIdx+1];
   if(next){
    event.preventDefault();
    const coords=view.coordsAtPos(editor.state.selection.to);
    return focusSlot(next,'top',coords.left);
   }
  }
  if(event.key==='ArrowUp'&&isAtFirstVisualLine(editor)){
   const prev=slots[slotIdx-1];
   if(prev){
    event.preventDefault();
    const coords=view.coordsAtPos(editor.state.selection.from);
    return focusSlot(prev,'bottom',coords.left);
   }
  }
  if(event.key==='ArrowRight'&&isAtDocEnd(editor)){
   const next=slots[slotIdx+1];
   if(next){
    event.preventDefault();
    return focusSlot(next,'start');
   }
  }
  if(event.key==='ArrowLeft'&&isAtDocStart(editor)){
   const prev=slots[slotIdx-1];
   if(prev){
    event.preventDefault();
    return focusSlot(prev,'end');
   }
  }

  if(event.key==='Enter'&&el.matches('.stem-editor')&&isAtDocStart(editor)){
   const curQ=deps.ctx.qget(el.dataset.richId);
   if(curQ?.compactTop){
    event.preventDefault();
    toggleQuestionCompactTop(curQ,false);
    return true;
   }
  }

  if(event.key==='Backspace'&&isAtDocStart(editor)){
   const prev=slots[slotIdx-1];
   if(!prev)return false;
   deps.flush(editor);
   if(prev.matches('textarea.instructions')){
    if(prev.value.endsWith('\n')){
     event.preventDefault();
     const nextVal=prev.value.slice(0,-1);
     prev.value=nextVal;
     deps.ctx.change('Xóa dòng trống hướng dẫn',e=>{e.instructions=nextVal;},{renderPage:false});
     prev.style.height='auto';
     prev.style.height=prev.value.trim()?prev.scrollHeight+'px':'0px';
     prev.classList.toggle('is-empty-instructions',!prev.value.trim());
     deps.schedulePagesImmediate?.();
     return true;
    }
    event.preventDefault();
    return focusSlot(prev,'end');
   }
   const prevEd=slotEditor(prev);
   if(!prevEd){
    event.preventDefault();
    return focusSlot(prev,'end');
   }

   const curQ=deps.ctx.qget(el.dataset.richId);
   const prevQ=deps.ctx.qget(prev.dataset.richId);
   const exam=deps.ctx.exam();
   if(el.matches('.stem-editor')&&curQ&&prevQ&&curQ.id!==prevQ.id&&isQuestionEmpty(curQ)&&exam.questions.length>1){
    event.preventDefault();
    if(hasQuestionReferences(curQ)){
     deps.ctx.toast?.('Câu đang gắn nguồn/dữ kiện; không tự xóa bằng Backspace.');
     return focusSlot(prev,'end');
    }
    const prevId=prevQ.id;
    deps.clearTimers?.();
    deps.dirty?.delete?.(editor);
    deps.ctx.change('Xóa câu trống',e=>{e.questions=e.questions.filter(x=>x.id!==curQ.id);});
    focusQuestionStem(prevId);
    return true;
   }
   if(trimLastEmptyParagraph(prevEd))return event.preventDefault(),true;
   if(el.matches('.stem-editor')&&curQ&&prevQ&&curQ.id!==prevQ.id){
    if(canMergeQuestions(prevQ,curQ)){
     event.preventDefault();
     const prevLen=Math.max(1,(deps.editors.get(prevQ.id)?.state.doc.content.size||1)-1);
     const merged=mergeQuestionDocs(prevQ,curQ);
     deps.clearTimers?.();
     deps.dirty?.delete?.(editor);
     deps.dirty?.delete?.(prevEd);
     deps.ctx.change('Gộp nội dung câu',e=>{
      const target=e.questions.find(x=>x.id===prevQ.id);
      if(target){target.richDoc=merged.richDoc;target.stem=merged.stem;target.runs=null;deps.touch?.(target);deps.check?.(e,target);}
      e.questions=e.questions.filter(x=>x.id!==curQ.id);
     });
     focusQuestionStem(prevQ.id,prevLen);
     return true;
    }
    const pType=normalizePaperQuestionType(prevQ.type),cType=normalizePaperQuestionType(curQ.type);
    if(pType===cType&&['short','essay'].includes(cType)&&(hasQuestionReferences(prevQ)||hasQuestionReferences(curQ))&&curQ.compactTop){
     event.preventDefault();
     deps.ctx.toast?.('Câu đang gắn nguồn/dữ kiện; giữ nguyên ranh giới câu.');
     return focusSlot(prev,'end');
    }
    if(pType===cType&&['short','essay'].includes(cType)&&(hasQuestionSolutionOrGradingData(prevQ)||hasQuestionSolutionOrGradingData(curQ))&&curQ.compactTop){
     event.preventDefault();
     deps.ctx.toast?.('Câu đang có lời giải, barem, đáp án, điểm hoặc ngữ liệu; giữ nguyên ranh giới để tránh mất dữ liệu.');
     return focusSlot(prev,'end');
    }
    if(!curQ.compactTop){
     event.preventDefault();
     toggleQuestionCompactTop(curQ,true);
     return true;
    }
   }
   event.preventDefault();
   return focusSlot(prev,'end');
  }

  if(event.key==='Delete'&&isAtDocEnd(editor)){
   const next=slots[slotIdx+1];
   if(!next)return false;
   deps.flush(editor);
   if(next.matches('textarea.instructions')){
    if(next.value.startsWith('\n')){
     event.preventDefault();
     const nextVal=next.value.slice(1);
     next.value=nextVal;
     deps.ctx.change('Xóa dòng trống hướng dẫn',e=>{e.instructions=nextVal;},{renderPage:false});
     next.style.height='auto';
     next.style.height=next.value.trim()?next.scrollHeight+'px':'0px';
     next.classList.toggle('is-empty-instructions',!next.value.trim());
     deps.schedulePagesImmediate?.();
     return true;
    }
    event.preventDefault();
    return focusSlot(next,'start');
   }
   const nextEd=slotEditor(next);
   if(!nextEd){
    event.preventDefault();
    return focusSlot(next,'start');
   }

   const curQ=deps.ctx.qget(el.dataset.richId);
   const nextQ=deps.ctx.qget(next.dataset.richId);
   const exam=deps.ctx.exam();
   if(next.matches('.stem-editor')&&curQ&&nextQ&&curQ.id!==nextQ.id&&isQuestionEmpty(nextQ)&&exam.questions.length>1){
    event.preventDefault();
    if(hasQuestionReferences(nextQ)){
     deps.ctx.toast?.('Câu kế tiếp đang gắn nguồn/dữ kiện; không tự xóa bằng Delete.');
     return focusSlot(next,'start');
    }
    const stayKey=el.dataset.editorKey;
    deps.clearTimers?.();
    deps.dirty?.delete?.(nextEd);
    deps.ctx.change('Xóa câu trống',e=>{e.questions=e.questions.filter(x=>x.id!==nextQ.id);});
    const restored=document.querySelector(`.paper [data-editor-key="${stayKey}"]`);
    if(restored)focusSlot(restored,'end');
    return true;
   }
   if(trimFirstEmptyParagraph(nextEd))return event.preventDefault(),true;
   if(next.matches('.stem-editor')&&curQ&&nextQ&&curQ.id!==nextQ.id){
    if(canMergeQuestions(curQ,nextQ)){
     event.preventDefault();
     const curLen=Math.max(1,editor.state.doc.content.size-1);
     const merged=mergeQuestionDocs(curQ,nextQ);
     deps.clearTimers?.();
     deps.dirty?.delete?.(editor);
     deps.dirty?.delete?.(nextEd);
     deps.ctx.change('Gộp nội dung câu',e=>{
      const target=e.questions.find(x=>x.id===curQ.id);
      if(target){target.richDoc=merged.richDoc;target.stem=merged.stem;target.runs=null;deps.touch?.(target);deps.check?.(e,target);}
      e.questions=e.questions.filter(x=>x.id!==nextQ.id);
     });
     focusQuestionStem(curQ.id,curLen);
     return true;
    }
    const cType=normalizePaperQuestionType(curQ.type),nType=normalizePaperQuestionType(nextQ.type);
    if(cType===nType&&['short','essay'].includes(cType)&&(hasQuestionReferences(curQ)||hasQuestionReferences(nextQ))&&nextQ.compactTop){
     event.preventDefault();
     deps.ctx.toast?.('Câu đang gắn nguồn/dữ kiện; giữ nguyên ranh giới câu.');
     return focusSlot(next,'start');
    }
    if(cType===nType&&['short','essay'].includes(cType)&&(hasQuestionSolutionOrGradingData(curQ)||hasQuestionSolutionOrGradingData(nextQ))&&nextQ.compactTop){
     event.preventDefault();
     deps.ctx.toast?.('Câu đang có lời giải, barem, đáp án, điểm hoặc ngữ liệu; giữ nguyên ranh giới để tránh mất dữ liệu.');
     return focusSlot(next,'start');
    }
    if(!nextQ.compactTop){
     event.preventDefault();
     toggleQuestionCompactTop(nextQ,true);
     return true;
    }
   }
   event.preventDefault();
   return focusSlot(next,'start');
  }
 }
 return false;
}

function ownerSlot(node){
 const el=node?.nodeType===1?node:node?.parentElement;
 return el?.closest?.('.paper .stem-editor, .paper .rich-field-editor')||null;
}

function getCrossEditorSelection(){
 const sel=window.getSelection();
 if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
 const a=ownerSlot(sel.anchorNode),z=ownerSlot(sel.focusNode);
 if(!a||!z||a===z)return null;
 const slots=getPaperSlots().filter(s=>s.matches('.stem-editor,.rich-field-editor'));
 const ia=slots.indexOf(a),iz=slots.indexOf(z);
 if(ia<0||iz<0)return null;
 const forward=ia<iz;
 const firstSlot=forward?a:z,lastSlot=forward?z:a;
 const firstNode=forward?sel.anchorNode:sel.focusNode,firstOff=forward?sel.anchorOffset:sel.focusOffset;
 const lastNode=forward?sel.focusNode:sel.anchorNode,lastOff=forward?sel.focusOffset:sel.anchorOffset;
 const startIdx=Math.min(ia,iz),endIdx=Math.max(ia,iz);
 return {
  text:sel.toString(),
  slots:slots.slice(startIdx,endIdx+1),
  firstSlot,lastSlot,firstNode,firstOff,lastNode,lastOff,
 };
}

function resolveDomPos(editor,node,offset){
 try{
  const pos=editor.view.posAtDOM(node,offset);
  return Math.max(1,Math.min(Math.max(1,editor.state.doc.content.size-1),pos));
 }catch{return null;}
}

function handleCrossSelectionDelete(){
 const cross=getCrossEditorSelection();
 if(!cross)return false;
 const {slots,firstSlot,lastSlot,firstNode,firstOff,lastNode,lastOff}=cross;
 const firstEd=slotEditor(firstSlot),lastEd=slotEditor(lastSlot);
 if(!firstEd||!lastEd)return false;
 const startPos=resolveDomPos(firstEd,firstNode,firstOff)??1;
 const endPos=resolveDomPos(lastEd,lastNode,lastOff)??Math.max(1,lastEd.state.doc.content.size-1);

 const affectedIds=new Set();
 const updates=[];
 for(let i=0;i<slots.length;i++){
  const slot=slots[i];
  const ed=slotEditor(slot);
  if(!ed||ed.isDestroyed)continue;
  const maxPos=Math.max(1,ed.state.doc.content.size-1);
  const from=i===0?startPos:1;
  const to=i===slots.length-1?endPos:maxPos;
  if(to>from){
   ed.chain().deleteRange({from,to}).run();
   const qId=slot.dataset.richId;
   if(qId)affectedIds.add(qId);
   updates.push({slot,ed});
  }
 }
 if(!updates.length)return false;
 const keepQId=firstSlot.dataset.richId;
 deps.clearTimers?.();
 for(const {ed} of updates)deps.dirty?.delete?.(ed);
 deps.ctx.change('Xóa vùng chọn trên trang đề',e=>{
  const touchedIds=new Set();
  for(const {slot,ed} of updates){
   const q=e.questions.find(x=>x.id===slot.dataset.richId);
   if(!q)continue;
   const doc=ed.getJSON(),text=deps.richPlain(doc);
   const field=slot.dataset.richField||'stem',index=Number(slot.dataset.richIndex)||0;
   if(field==='option'){q.options[index]=text;(q.optionDocs??=[])[index]=doc;}
   else if(field==='rubric'&&q.rubric?.[index]){q.rubric[index].text=text;q.rubric[index].richDoc=doc;}
   else if(field==='solutionSteps'){
    const steps=String(text||'').split(/\r?\n+/).map(s=>s.trim()).filter(Boolean);
    if(steps.length)q.solutionSteps=steps;else delete q.solutionSteps;
    q.solutionStepsDoc=doc;
   }else{
    q[field]=text;q[field==='stem'?'richDoc':field+'Doc']=doc;if(field==='stem')q.runs=null;
   }
   touchedIds.add(q.id);
  }
  for(const q of e.questions){
   if(touchedIds.has(q.id)){deps.touch?.(q);deps.check?.(e,q);}
  }
  if(e.questions.length>1){
   e.questions=e.questions.filter(q=>q.id===keepQId||!affectedIds.has(q.id)||hasQuestionReferences(q)||!isQuestionEmpty(q));
  }
 });
 focusSlot(document.querySelector(`.paper [data-editor-key="${firstSlot.dataset.editorKey}"]`)||getPaperSlots()[0],'end');
 return true;
}

function handleWhitespaceClick(event){
 if(event.button!==0)return;
 const paper=event.target.closest?.('.paper');
 if(!paper||document.querySelector('#dialog')?.open)return;
 if(event.target.closest('button,input,textarea,select,a,label,.ProseMirror,.stem-editor,.rich-field-editor,.math-atom,.question-assets,.data-card,.quote-box,.paper-add-actions,.paper-editable-text,.citation-popover,.empty-paper-canvas'))return;
 const slots=getPaperSlots().filter(s=>s.matches('.stem-editor,.rich-field-editor'));
 if(!slots.length)return;
 let best=null,bestScore=Infinity;
 for(const slot of slots){
  const r=slot.getBoundingClientRect();
  if(!r.width&&!r.height)continue;
  const dy=event.clientY<r.top?r.top-event.clientY:event.clientY>r.bottom?event.clientY-r.bottom:0;
  const dx=event.clientX<r.left?r.left-event.clientX:event.clientX>r.right?event.clientX-r.right:0;
  const score=dy*1000+dx;
  if(score<bestScore){bestScore=score;best=slot;}
 }
 if(!best)return;
 const ed=slotEditor(best);
 if(!ed||ed.isDestroyed||!ed.isEditable)return;
 const r=best.getBoundingClientRect();
 const clampedY=Math.max(r.top+6,Math.min(r.bottom-6,event.clientY));
 const clampedX=Math.max(r.left+4,Math.min(r.right-4,event.clientX));
 const hit=ed.view.posAtCoords({left:clampedX,top:clampedY});
 event.preventDefault();
 const maxPos=Math.max(1,ed.state.doc.content.size-1);
 const pos=hit&&Number.isInteger(hit.pos)?hit.pos:(event.clientY>=r.bottom?maxPos:1);
 ed.commands.focus(Math.max(1,Math.min(maxPos,pos)),{scrollIntoView:false});
}

export function initPaperFlow(dependencies){
 deps=dependencies;
 if(bound)return;
 bound=true;
 document.addEventListener('pointerdown',handleWhitespaceClick);
 document.addEventListener('keydown',event=>{
  const target=event.target;
  if(!target?.closest?.('.paper')||document.querySelector('#dialog')?.open)return;
  if(target.matches?.('.paper-editable-text[contenteditable="true"]')&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
   const slots=getPaperSlots();
   const idx=slots.indexOf(target);
   if(idx>=0){
    const sel=window.getSelection();
    const len=(target.textContent||'').length;
    const atStart=!sel||!sel.rangeCount||(sel.isCollapsed&&sel.anchorOffset===0&&sel.anchorNode===(target.firstChild||target));
    const atEnd=!sel||!sel.rangeCount||(sel.isCollapsed&&(sel.anchorNode===target?sel.anchorOffset>=target.childNodes.length:sel.anchorOffset>=len));
    if(event.key==='ArrowDown'&&slots[idx+1]){event.preventDefault();focusSlot(slots[idx+1],'top');return;}
    if(event.key==='ArrowUp'&&slots[idx-1]){event.preventDefault();focusSlot(slots[idx-1],'bottom');return;}
    if(event.key==='ArrowRight'&&atEnd&&slots[idx+1]){event.preventDefault();focusSlot(slots[idx+1],'start');return;}
    if(event.key==='ArrowLeft'&&atStart&&slots[idx-1]){event.preventDefault();focusSlot(slots[idx-1],'end');return;}
    if(event.key==='Backspace'&&atStart&&slots[idx-1]){event.preventDefault();focusSlot(slots[idx-1],'end');return;}
    if(event.key==='Delete'&&atEnd&&slots[idx+1]){
     const nextSlot=slots[idx+1];
     const nextEd=nextSlot.matches?.('.stem-editor,.rich-field-editor')?slotEditor(nextSlot):null;
     if(nextEd&&trimFirstEmptyParagraph(nextEd)){event.preventDefault();return;}
     event.preventDefault();focusSlot(nextSlot,'start');return;
    }
   }
  }
  if(target.matches?.('textarea.instructions,[data-exam-field="title"],textarea[data-q-field="explanation"],input[data-q-field="answerText"],textarea[data-q-field="solutionSteps"]')&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
   const slots=getPaperSlots();
   const idx=slots.indexOf(target);
   if(idx>=0){
    const val=target.value||'',s=target.selectionStart??0,e=target.selectionEnd??0;
    if(event.key==='ArrowDown'&&s===e&&!val.slice(e).includes('\n')&&slots[idx+1]){
     event.preventDefault();focusSlot(slots[idx+1],'top');return;
    }
    if(event.key==='ArrowUp'&&s===e&&!val.slice(0,s).includes('\n')&&slots[idx-1]){
     event.preventDefault();focusSlot(slots[idx-1],'bottom');return;
    }
    if(event.key==='ArrowLeft'&&s===0&&e===0&&slots[idx-1]){
     event.preventDefault();focusSlot(slots[idx-1],'end');return;
    }
    if(event.key==='ArrowRight'&&s===val.length&&e===val.length&&slots[idx+1]){
     event.preventDefault();focusSlot(slots[idx+1],'start');return;
    }
    if(event.key==='Backspace'&&s===0&&e===0&&slots[idx-1]){
     event.preventDefault();focusSlot(slots[idx-1],'end');return;
    }
    if(event.key==='Delete'&&s===val.length&&e===val.length&&slots[idx+1]){
     const nextEd=slots[idx+1].matches?.('.stem-editor,.rich-field-editor')?slotEditor(slots[idx+1]):null;
     if(nextEd&&trimFirstEmptyParagraph(nextEd)){event.preventDefault();return;}
     event.preventDefault();focusSlot(slots[idx+1],'start');return;
    }
   }
  }
  if((event.key==='Backspace'||event.key==='Delete')&&!event.isComposing){
   const cross=getCrossEditorSelection();
   if(cross){
    event.preventDefault();
    event.stopImmediatePropagation();
    handleCrossSelectionDelete();
   }
  }
 },true);
 document.addEventListener('copy',event=>{
  const cross=getCrossEditorSelection();
  if(!cross||!event.clipboardData)return;
  event.preventDefault();
  event.clipboardData.setData('text/plain',cross.text);
 });
}
