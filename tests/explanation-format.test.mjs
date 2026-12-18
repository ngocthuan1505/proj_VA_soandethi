import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalMathLatex} from '../assets/ui/math-notation.js';
import {explanationMathText} from '../assets/ui/math-content.js';
import {renderMarkdownKatexHTML, dualSolutionGridHTML, rubricHTML} from '../assets/ui/reference.js';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Điểm A(0,0) giữ tọa độ, không biến thành chỉnh hợp A_0^0', () => {
  for (const point of ['A(0,0)', 'A(1,2)', 'C(-1,2)', 'A(x,y)', 'A(0,0,0)']) {
    const tex = canonicalMathLatex(point);
    assert.ok(tex.includes('\\left('), tex);
    assert.ok(!tex.includes('\\mathrm'), tex);
    assert.equal(canonicalMathLatex(tex), tex);
  }
  const text = explanationMathText('Tại A(0,0) có r=0.');
  assert.ok(!text.includes('\\mathrm{A}'), text);
  const html = renderMarkdownKatexHTML('Hai điểm $A(0,0)$ và $B(1,1)$.');
  assert.ok(!html.includes('\\mathrm{A}_{0}^{0}'));
  assert.ok(!html.includes('katex-error'));
  assert.equal(canonicalMathLatex('C(7,3)=35'), '\\mathrm{C}_{7}^{3} = 35');
  assert.equal(canonicalMathLatex('A(7,3)=210'), '\\mathrm{A}_{7}^{3} = 210');
  assert.equal(canonicalMathLatex('35=C(7,3)'), '35 = \\mathrm{C}_{7}^{3}');
  assert.equal(canonicalMathLatex('35 = C (7,3)'), '35 = \\mathrm{C}_{7}^{3}');
  assert.ok(!canonicalMathLatex('P=A(0,0)').includes('\\mathrm'));
  for(const combination of ['C(n,2)','C(7,k)','A(m,r)','C(n,(n-k))']) assert.ok(canonicalMathLatex(combination).includes('\\mathrm'),combination);
});

test('Barem và hai cột đối chiếu dùng cùng cách ngắt đoạn lời giải',()=>{
  const explanation='Ta có $x=1$. Suy ra $A(0,0)$. Tại điểm này xét dấu đạo hàm.';
  const q={id:'explanation',type:'essay',explanation,rubric:[],independentCheck:{answer:'1',solution:explanation,matched:true}};
  const rubric=rubricHTML(q);
  assert.ok(rubric.includes('</p><p>Suy ra'));
  const dual=dualSolutionGridHTML(q);
  assert.equal((dual.match(/<p>Suy ra/g)||[]).length,2);
  assert.ok(!dual.includes('\\mathrm{A}_{0}^{0}'));
});

test('Giải thích tách ý ngoài công thức và giữ nguyên mã, số thập phân, chống XSS', () => {
  const text = 'Ta có $f_x=3x^2-3y=0$. Suy ra hai điểm $A(0,0)$ và $B(1,1)$. Tính các đạo hàm bậc hai. Tại $A(0,0)$, $\\Delta=-9$. Do đó đây là điểm yên ngựa.';
  const html = renderMarkdownKatexHTML(text, {explanationParagraphs: true});
  assert.equal((html.match(/<p>/g) || []).length, 5);
  assert.ok(!html.includes('katex-error'));
  assert.equal((renderMarkdownKatexHTML(text).match(/<p>/g) || []).length, 1);
  const safe = renderMarkdownKatexHTML('Giá trị 1.25. `x. Tại y` và $\\text{A. Tại B}$. Tại đây <img src=x onerror=alert(1)>.', {explanationParagraphs: true});
  assert.ok(safe.includes('1.25'));
  assert.ok(safe.includes('<code>x. Tại y</code>'));
  assert.ok(!safe.includes('<img'));
  assert.ok(safe.includes('&lt;img'));
});

test('Trình duyệt: lời giải cực trị chia ý, A(0,0) đúng tọa độ và không thay dữ liệu đã lưu',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'explanation-format-'));
  const {base,stop}=await startWorkspaceServer(dir);let browser;
  const explanation=String.raw`Ta có $f_x=3x^2-3y=0 \Rightarrow y=x^2$ và $f_y=3y^2-3x=0 \Rightarrow x=y^2$. Suy ra $x^4-x=0$, được hai điểm dừng $A(0,0)$ và $B(1,1)$. Tính các đạo hàm riêng cấp hai: $r=6x$, $s=-3$, $t=6y$. Tại $A(0,0)$ có $\Delta=rt-s^2=-9<0$ nên $A$ là điểm yên ngựa. Tại $B(1,1)$ có $r=6>0$ và $\Delta=27>0$ nên $B(1,1)$ là điểm cực tiểu địa phương với $f(1,1)=-1$.`;
  try{
    browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
    const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
    const snapshot=await(await page.request.get(base+'/api/kv?key=state')).json();
    const exam=snapshot.value.exams.find(e=>e.id===snapshot.value.current);
    const q={...exam.questions[0],type:'essay',points:3,topic:'Hàm nhiều biến – Cực trị',level:2,stem:'Tìm các điểm dừng và xét cực trị địa phương của hàm số $f(x,y)=x^3+y^3-3xy$.',explanation,solutionSteps:['Tìm các đạo hàm riêng.','Giải hệ điểm dừng.','Tính các đạo hàm riêng cấp hai.','Xét dấu tại $A(0,0)$.','Kết luận tại $B(1,1)$.'],rubric:[],options:[],answer:null,source:null};
    for(const key of ['richDoc','runs','explanationDoc','independentCheck','check','rule','data','algebra','answerReview'])delete q[key];
    exam.questions=[q];
    assert.ok((await page.request.put(base+'/api/kv',{headers:{Origin:base,'If-Match':String(snapshot.revision)},data:{key:'state',value:snapshot.value}})).ok());
    await page.reload();await page.locator('.paper').waitFor();
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('.solution-mode-btn[data-mode="short"]').click();
    const short=page.locator('.solution-short-view');await short.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await short.locator(':scope > p').count(),5);
    assert.equal(await short.locator('.katex-error').count(),0);
    const points=await short.locator('.katex').evaluateAll(nodes=>nodes.filter(n=>n.querySelector('annotation')?.textContent.startsWith('A\\left(')).map(n=>({tex:n.querySelector('annotation').textContent,scripts:!!n.querySelector('.msupsub')})));
    assert.equal(points.length,2);
    assert.ok(points.every(p=>!p.scripts&&p.tex.includes('0,\\,0')));
    const gaps=await short.locator(':scope > p').evaluateAll(nodes=>nodes.slice(1).map((p,i)=>p.getBoundingClientRect().top-nodes[i].getBoundingClientRect().bottom));
    assert.ok(gaps.every(gap=>gap>=6));
    if(process.env.EXPLANATION_CAPTURE_PATH)await page.locator('.question').first().screenshot({path:process.env.EXPLANATION_CAPTURE_PATH});
    await page.locator('.solution-mode-btn[data-mode="steps"]').click();
    assert.equal(await page.locator('.solution-steps-pane:not([hidden]) .step-badge').count(),5);
    const saved=await(await page.request.get(base+'/api/kv?key=state')).json();
    const savedQ=saved.value.exams.find(e=>e.id===exam.id).questions[0];
    assert.equal(savedQ.explanation,explanation);
    assert.deepEqual(savedQ.solutionSteps,q.solutionSteps);
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();await stop();}
});
