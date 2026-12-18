import test from 'node:test';import assert from 'node:assert/strict';
import {CATALOG,SUBJECTS,CATALOG_SOURCES,searchCatalog,subjectId,gradeLabel,buildLatex} from '../assets/ui/authoring-catalog.js';
import {textContentForComposer} from '../assets/ui/composer.js';import {validateMath} from '../assets/ui/math-content.js';import {documentPlain,renderRichDocument} from '../assets/ui/rich-document.js';
import {makeDocx} from '../exports.mjs';import {dependency} from '../runtime.mjs';import {blank,uid} from '../assets/ui/core.js';
test('Thư viện lớp 1–12: metadata, ID duy nhất, 19 nhóm môn và nguồn tham khảo',()=>{assert.equal(SUBJECTS.length,19);assert.ok(CATALOG.length>=480);assert.equal(new Set(CATALOG.map(t=>t.id)).size,CATALOG.length);for(const t of CATALOG){assert.ok(SUBJECTS.some(s=>s.id===t.subject),t.id);assert.ok(t.title&&t.topic,t.id);assert.ok(t.grades.length&&t.grades.every(g=>Number.isInteger(g)&&g>=1&&g<=12),t.id);assert.ok(['formula','structure','content'].includes(t.type),t.id);assert.ok(t.sourceIds.every(id=>CATALOG_SOURCES.some(s=>s.id===id)),t.id);}for(let grade=1;grade<=12;grade++)assert.ok(searchCatalog('math','',{grade,type:'formula'}).length>=3,'Lớp '+grade);for(const s of SUBJECTS)assert.ok(CATALOG.some(t=>t.subject===s.id),s.id);});
test('Mọi biểu thức và giá trị mặc định của công cụ đều render được',()=>{for(const t of CATALOG){if(t.latex)assert.doesNotThrow(()=>validateMath('$'+t.latex+'$'),t.id);if(t.builder){const values=Object.fromEntries(t.fields.map(([key,,value])=>[key,value]));assert.doesNotThrow(()=>validateMath('$'+buildLatex(t.builder,values,t.pattern)+'$'),t.id);}}});
test('Bộ lọc lớp, chủ đề, loại mẫu, kiến thức lớp trước giao nhau chính xác',()=>{const grade1=searchCatalog('math','',{grade:1,type:'formula'});assert.ok(grade1.some(t=>t.id==='f-add'));assert.ok(!grade1.some(t=>t.id==='f-newton-leibniz'));const calculus=searchCatalog('math','',{grade:12,topic:'Nguyên hàm và tích phân',type:'formula'});assert.ok(calculus.length>=6);assert.ok(calculus.every(t=>t.grades.includes(12)&&t.topic==='Nguyên hàm và tích phân'));assert.ok(!searchCatalog('physics','',{grade:12}).some(t=>t.id==='f-p-uniform'));assert.ok(searchCatalog('physics','',{grade:12,includeEarlier:true}).some(t=>t.id==='f-p-uniform'));assert.ok(searchCatalog('math','',{type:'structure'}).every(t=>t.type==='structure'));});
test('KHTN tích hợp Lý–Hóa–Sinh, tìm toàn môn không dấu, nhận diện môn đúng',()=>{const science=searchCatalog('science','',{grade:9});for(const s of ['physics','chemistry','biology'])assert.ok(science.some(t=>t.subject===s),s);assert.ok(science.every(t=>['science','physics','chemistry','biology'].includes(t.subject)));assert.ok(searchCatalog(null,'nang suat cay').some(t=>t.subject==='geography'));assert.ok(searchCatalog(null,'phuong trinh trang thai').some(t=>t.id==='f-p-gasstate'));for(const [name,id] of [['Khoa học','science'],['Khoa học tự nhiên','science'],['Tiếng Việt','literature'],['Hóa học','chemistry'],['Địa lý','geography'],['Tin học','informatics'],['Giáo dục thể chất','pe'],['Tiếng Nhật','languages']])assert.equal(subjectId(name),id,name);});
test('Ghi rõ các giả thiết dễ nhầm: khí, pH, ADN, căn, di truyền',()=>{const get=id=>CATALOG.find(t=>t.id===id);assert.ok(get('f-c-gas25').latex.includes('24.79'));assert.ok(get('f-c-gas25').note.includes('100 kPa'));assert.ok(get('f-c-gas0').note.includes('101,325'));assert.ok(get('f-c-ph-poh').note.includes('25 °C'));assert.ok(get('f-roots').latex.includes('lvert'));assert.ok(get('f-b-hardy').note.includes('ngẫu nhiên'));assert.ok(get('f-b-amino').note.includes('kết thúc'));assert.ok(get('f-derivative-quotient').note.includes('v≠0'));});
test('Ma trận và đồng vị: điền từng ô thành đúng ký hiệu',()=>{const matrix=CATALOG.find(t=>t.id==='tool-matrix2');assert.equal(buildLatex('pattern',{a:'2',b:'3',c:'4',d:'5'},matrix.pattern),String.raw`\begin{pmatrix}2&3\\4&5\end{pmatrix}`);const isotope=CATALOG.find(t=>t.id==='tool-nuclide');assert.equal(buildLatex('pattern',{Z:'8',A:'18',symbol:'O'},isotope.pattern),String.raw`{}_{8}^{18}\mathrm{O}`);assert.ok(gradeLabel(matrix).includes('Công cụ'));});
test('Mọi mẫu nội dung mới tạo văn bản thật, giữ nhãn và không chạy HTML',()=>{for(const template of CATALOG.filter(t=>t.kind==='guided')){const values=Object.fromEntries(template.formFields.map(([key,,value])=>[key,value||'Nội dung của giáo viên']));const content=textContentForComposer('guided',values,template);assert.ok(content.length,template.id);assert.ok(documentPlain({type:'doc',content}).includes(template.formFields[0][1]),template.id);}const template=CATALOG.find(t=>t.id==='g-language-vocab'),values={[template.formFields[0][0]]:'<script>alert(1)</script>'};const html=renderRichDocument({type:'doc',content:textContentForComposer('guided',values,template)});assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.deepEqual(textContentForComposer('guided',{},template),[]);});
test('Xuất toàn bộ công thức thành Word: OMML thật, không lộ lệnh LaTeX hay mất mục',async()=>{const entries=CATALOG.filter(t=>t.latex),e=blank('Toán');e.questions=entries.map(t=>({id:uid(),type:'essay',points:1,stem:t.id+': $'+t.latex+'$',options:[],rubric:[],formulas:[],explanation:''}));const zip=await dependency('jszip').loadAsync(await makeDocx(e,false)),xml=await zip.file('word/document.xml').async('string'),plain=[...xml.matchAll(/<(?:m|w):t(?: [^>]*)?>([\s\S]*?)<\/(?:m|w):t>/g)].map(m=>m[1]).join('');assert.equal((xml.match(/<m:oMath>/g)||[]).length,entries.length);assert.ok(!/\\[A-Za-z]+/.test(plain),'Không in mã nguồn thay cho ký hiệu');assert.ok(xml.includes('<m:m>'));assert.ok(xml.includes('noBar'));assert.ok(plain.includes('C')&&plain.includes('H'));assert.ok(!xml.includes('undefined'));});

test('Kho nguồn công khai lọc khối và từ khóa không dấu, có ma trận Bạc Liêu đủ 10 điểm', async () => {
  const {SCHOOL_RESOURCES, BAC_LIEU_MATH_MATRIX} = await import('../assets/school-resources.js');
  const {filterSchoolResources} = await import('../assets/ui/school-resources.js');
  assert.equal(new Set(SCHOOL_RESOURCES.map(item => item.id)).size, SCHOOL_RESOURCES.length);
  assert.ok(SCHOOL_RESOURCES.length >= 25);
  for (const item of SCHOOL_RESOURCES) {
    assert.equal(new URL(item.url).protocol, 'https:');
    assert.ok(item.publisher && item.grades.length);
  }
  const sources = filterSchoolResources({grade: '9', query: 'bac lieu tuyen sinh'});
  assert.deepEqual(sources.map(item => item.id), ['ts10-bac-lieu-matrix', 'ts10-bac-lieu-exam']);
  assert.deepEqual(filterSchoolResources({grade: '5', query: 'bac lieu'}), []);
  const levelTotals = [0, 0, 0, 0];
  let pointsQ4 = 0;
  for (const row of BAC_LIEU_MATH_MATRIX) {
    assert.equal(row.type, 'essay');
    row.targets.forEach((count, level) => {
      levelTotals[level] += count;
      pointsQ4 += count * (row.pointsByLevelQ4[level] ?? 0);
    });
  }
  assert.deepEqual(levelTotals, [4, 5, 2, 2]);
  assert.equal(pointsQ4, 40);
});
