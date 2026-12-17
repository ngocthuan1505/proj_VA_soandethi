import {documentPages,selectedDocumentPages} from './assistant-sources.js';
const key = text => String(text || '').normalize('NFC').replace(/\$/g,'').replace(/\s+/g,'').toLocaleLowerCase('vi');
function matchedQuote(text, needle) {
 const raw=String(text).normalize('NFC'), positions=[];let normalized='',offset=0;
 for (const char of raw) {
  if (!/\s|\$/.test(char)) { const lower=char.toLocaleLowerCase('vi'); normalized+=lower; for(let i=0;i<lower.length;i++) positions.push([offset,offset+char.length]); }
  offset+=char.length;
 }
 const index=normalized.indexOf(needle);
 return index<0?'':raw.slice(positions[index][0],positions[index+needle.length-1][1]);
}
// Không suy đoán nguồn: chỉ giữ citation có thật hoặc tìm nguyên văn thân câu trong trang đã chọn.
export function generatedSourceFields(question, exam) {
 const docs = Array.isArray(exam?.docs) ? exam.docs : [];
 const evidence = [];
 const candidates = Array.isArray(question.evidence) ? question.evidence : [];
 const direct = question.source;
 const refs = [...candidates, ...(direct?.docId ? [{sourceId:direct.docId,sourceVersion:direct.version,locator:{index:direct.page},quote:direct.quote}] : [])];
 for (const ref of refs) {
  const doc = docs.find(d=>d.id===(ref.sourceId || ref.docId));
  if (!doc || (ref.sourceVersion && Number(ref.sourceVersion)!==Number(doc.version || 1))) continue;
  const pageNumber = Number(ref.locator?.index || ref.page || 1);
  const page = documentPages(doc).find(p=>Number(p.number)===pageNumber);
  const quote = String(ref.quote || '').trim();
  if (!page || !quote || !key(page.text).includes(key(quote))) continue;
  if (evidence.some(e=>e.sourceId===doc.id&&e.locator.index===pageNumber&&e.quote===quote)) continue;
  evidence.push({sourceId:doc.id,sourceVersion:doc.version || 1,locator:{kind:'page',index:pageNumber},quote});
 }
 if (!evidence.length) {
  const selected = new Set(exam?.assistantSources || []), stem = String(question.stem || '').trim(), needle = key(stem);
  if (needle.length >= 24) for (const doc of docs.filter(d=>selected.has(d.id))) {
   for (const page of selectedDocumentPages(exam,doc)) {
    const text=String(page.text || '');
    if (!key(text).includes(needle)) continue;
    // Dùng đoạn nguồn thật chứa câu hỏi; không bịa quote từ bản AI.
    const paragraph=matchedQuote(text,needle);
    evidence.push({sourceId:doc.id,sourceVersion:doc.version || 1,locator:{kind:'page',index:Number(page.number)||1},quote:paragraph});
    break;
   }
  }
 }
 if (evidence.length) {
  const first=evidence[0];
  return {evidence,source:{docId:first.sourceId,version:first.sourceVersion,page:first.locator.index,location:'Trang '+first.locator.index,quote:first.quote}};
 }
 // Giữ liên kết hợp lệ đã có; tuyệt đối không thay bằng file đầu tiên được tick.
 return {evidence:[],source:direct?.docId&&docs.some(d=>d.id===direct.docId)?{...direct}:null};
}
