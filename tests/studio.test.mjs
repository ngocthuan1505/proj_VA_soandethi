import test from 'node:test';import assert from 'node:assert/strict';
import {packHeights} from '../assets/ui/pages.js';
import {commit,commitTyping,undo,clone} from '../assets/ui/core.js';
import {essaySample} from '../assets/ui/reference.js';
import {ensureBlocks,validateEdits} from '../assets/ui/blocks.js';
import {validateMath} from '../assets/ui/math-content.js';
import {assistantText,collectFindMatches,applySingleFindReplacement} from '../assets/ui/studio.js';
test('Trang A4: giữ thứ tự, không rơi hoặc lặp block khi chia trang',()=>{const heights=[250,120,600,400,100,1100,80];const pages=packHeights(heights,1000);assert.deepEqual(pages.flat(),[0,1,2,3,4,5,6]);for(const page of pages)assert.ok(page.length===1||page.reduce((n,i)=>n+heights[i],0)<=1000);});
test('Gộp các lần gõ cùng trường thành một undo, không gộp với giao dịch AI',()=>{const e=essaySample(),before=clone(e.questions[0]);commitTyping(e,'Gõ',()=>e.questions[0].stem='Lần 1','q:stem');commitTyping(e,'Gõ',()=>e.questions[0].stem='Lần 2','q:stem');assert.equal(e.undo.length,1);undo(e);assert.deepEqual(e.questions[0],before);commit(e,'AI',()=>e.questions[0].stem='Bản AI');commitTyping(e,'Gõ',()=>e.questions[0].stem='Sau AI','q:stem');undo(e);assert.equal(e.questions[0].stem,'Bản AI');});
test('Chọn lời giải không được đổi đề bài; giữ chữ ngoài đoạn lời giải',()=>{const e=ensureBlocks(essaySample()),q=e.questions[0],scope={id:q.id,version:q.v,field:'explanation',start:3,end:8,text:q.explanation.slice(3,8)};assert.throws(()=>validateEdits(e,{edits:[{op:'replace',blockId:q.blockIds.stem,content:'Đổi cả đề'}]},[scope],validateMath));assert.throws(()=>validateEdits(e,{edits:[{op:'replace',blockId:q.blockIds.explanation,content:'Đổi cả lời giải'}]},[scope],validateMath),/ngoài/);});
test('Chat hiển thị công thức KaTeX bên trong dòng in đậm',()=>{
 const html=assistantText('**Đáp án đúng: B. $\\sqrt{4}$**');
 assert.match(html,/<strong>Đáp án đúng: B\. <span class="katex"/);
 assert.ok(!html.includes('**'));
});
test('Chat render công thức/đậm nhưng không chạy HTML hoặc link LaTeX nguy hiểm',()=>{const html=assistantText('**Kết quả** $x=4$\n<img src=x onerror=alert(1)>');assert.match(html,/<strong>Kết quả<\/strong>/);assert.match(html,/class="katex"/);assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));});

import {readFile} from 'node:fs/promises';import {makeDocx} from '../exports.mjs';import {extractFile,parseQuestions} from '../importers.mjs';import {solveFigure,distance} from '../assets/ui/geometry.js';
test('Nhập Word giữ phân số/hệ OMML và ảnh; tách đúng hình theo bài',async()=>{const e=essaySample();e.questions[0].stem='Giải $\\frac{x+1}{2}=3$ và hệ $\\begin{cases}x+y=2\\\\x-y=0\\end{cases}$.';e.questions[0].figure=(await import('../assets/ui/geometry.js')).triangleFigure();const extracted=await extractFile('de.docx',await makeDocx(e,false));assert.match(extracted.pages[0].text,/\\frac\{/);assert.match(extracted.pages[0].text,/\\begin\{cases\}/);assert.equal(extracted.pages[0].images.length,1);const questions=parseQuestions(extracted.pages[0].text,extracted.pages[0].images);assert.equal(questions.length,5);assert.equal(questions[0].type,'essay');assert.equal(questions[0].points,2);assert.equal(questions[0].images.length,1);assert.ok(!questions[0].stem.includes('[[HINH:'));});
test('Mẫu tuyển sinh: đủ 10 điểm, hình có đường kính AK và trung điểm HK đúng',async()=>{const e=JSON.parse(await readFile(new URL('../assets/reference-exam.json',import.meta.url),'utf8'));assert.equal(e.questions.reduce((n,q)=>n+q.points,0),10);for(const q of e.questions){validateMath(q.stem);validateMath(q.explanation);assert.equal(q.rubric.reduce((n,r)=>n+r.points,0),q.points);}const {points:p}=solveFigure(e.questions[3].figure);assert.ok(Math.abs(distance(p.A,p.H)-2*distance(p.O,p.M))<1e-8);assert.ok(Math.abs(distance(p.H,p.M)-distance(p.M,p.K))<1e-8);});

test('Tiêu đề có “kèm hướng dẫn chấm” không được cắt mất toàn bộ câu hỏi khi nhập',async()=>{const e=essaySample();e.fullExam=true;e.title='Đề tuyển sinh kèm hướng dẫn chấm';const result=await extractFile('de.docx',await makeDocx(e,false));assert.equal(parseQuestions(result.pages[0].text,result.pages[0].images).length,5);});

import {dependency} from '../runtime.mjs';import {exportHTML} from '../assets/ui/core.js';
test('Word giữ ký hiệu, căn bậc ba và dấu góc; OOXML không có thẻ undefined',async()=>{const e=essaySample();e.questions[0].stem='Xét $x\\geq0$, $x\\ne1$, $\\triangle ABD\\sim\\triangle AKC$, $AD\\perp BC$, $\\sqrt[3]{8}=2$, $\\widehat{ABC}=60^\\circ$, $x\\in\\mathbb{R}$.';const buffer=await makeDocx(e,false),zip=await dependency('jszip').loadAsync(buffer),xml=await zip.file('word/document.xml').async('string');assert.ok(!xml.includes('<undefined'));for(const symbol of ['≥','≠','△','∼','⊥','ℝ','°'])assert.ok(xml.includes(symbol),symbol);assert.match(xml,/<m:deg>/);assert.match(xml,/<m:acc>/);const result=await extractFile('de.docx',buffer);assert.match(result.pages[0].text,/\\sqrt\[3\]/);assert.match(result.pages[0].text,/\\widehat/);assert.ok(!result.pages[0].text.includes('triangle'));});
test('Bản giáo viên giữ định dạng barem/lời giải khi xuất; bản học sinh không có lời giải',async()=>{const e=essaySample();e.fullExam=true;const q=e.questions[0];q.explanation='Bí mật lời giải';q.explanationDoc={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:q.explanation,marks:[{type:'bold'},{type:'textStyle',attrs:{color:'#ff0000',fontFamily:'Arial'}}]}]}]};q.rubric[0].text='Bước chấm định dạng';q.rubric[0].richDoc={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:q.rubric[0].text,marks:[{type:'italic'}]}]}]};const html=exportHTML(e,true);assert.match(html,/<strong>Bí mật lời giải<\/strong>/);assert.match(html,/<em>Bước chấm định dạng<\/em>/);assert.ok(!exportHTML(e,false).includes('Bí mật lời giải'));const zip=await dependency('jszip').loadAsync(await makeDocx(e,true)),xml=await zip.file('word/document.xml').async('string');assert.match(xml,/w:color w:val="ff0000"/i);assert.ok(xml.includes('Bước chấm định dạng'));q.explanation='Đã sửa lại';assert.ok(!exportHTML(e,true).includes('Bí mật lời giải'),'Không xuất richDoc cũ khi nội dung đã đổi');});

import {formattedHTML} from '../exports.mjs';
test('Bản xuất độc lập nhúng đủ phông KaTeX, không cần server để render ký hiệu phủ định',async()=>{const e=essaySample();e.questions[0].stem='Xét $x\\ne1$ và $\\begin{cases}x+y=5\\\\xy=6\\end{cases}$.';const html=await formattedHTML(e,false);assert.ok(html.includes('data:font/woff2;base64,'));assert.ok(!html.includes('src:url(fonts/'));const browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:(await import('../runtime.mjs')).chromePath()});try{const page=await browser.newPage();await page.setContent(html,{waitUntil:'networkidle'});await page.evaluate(()=>document.fonts.ready);assert.deepEqual(await page.evaluate(()=>Array.from(document.fonts).filter(f=>f.status==='error').map(f=>f.family)),[]);assert.ok(await page.evaluate(()=>Array.from(document.fonts).some(f=>f.family==='KaTeX_Main'&&f.status==='loaded')));}finally{await browser.close();}});

test('Lát B3: collectFindMatches tìm đếm từng vị trí kể cả LaTeX và thay 1 kết quả chính xác',()=>{
 const e=essaySample();
 e.questions[0].stem='Giải $\\frac{x}{2} = 1$ và $\\frac{x}{2} = 3$.';
 e.questions[0].formulas=[{id:'f1',latex:'\\frac{x}{2}'}];
 const hits=collectFindMatches(e,'\\frac{x}{2}',true);
 assert.equal(hits.length,3);
 assert.deepEqual(hits.map(h=>h.field),['stem','stem','formula']);
 assert.equal(applySingleFindReplacement(e,hits[1],'\\frac{x}{4}'),true);
 assert.equal(e.questions[0].stem,'Giải $\\frac{x}{2} = 1$ và $\\frac{x}{4} = 3$.');
 assert.equal(applySingleFindReplacement(e,hits[2],'blocked'),false);
});

test('UV60: collectFindMatches và applySingleFindReplacement hỗ trợ nội dung bảng q.tables',()=>{
 const e=essaySample();
 e.questions[0].tables=[{id:'t1',rows:[['Đại lượng','40 km/h'],[{text:'Vận tốc ban đầu'},'x']]}];
 const hits=collectFindMatches(e,'40 km/h',true);
 assert.equal(hits.length,1);
 assert.equal(hits[0].field,'table');
 assert.equal(applySingleFindReplacement(e,hits[0],'50 km/h'),true);
 assert.equal(e.questions[0].tables[0].rows[0][1],'50 km/h');

 const objHits=collectFindMatches(e,'Vận tốc',false);
 assert.equal(objHits.length,1);
 assert.equal(applySingleFindReplacement(e,objHits[0],'Quãng đường'),true);
 assert.equal(e.questions[0].tables[0].rows[1][0].text,'Quãng đường ban đầu');
});
