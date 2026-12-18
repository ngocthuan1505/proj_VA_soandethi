import test from 'node:test';
import assert from 'node:assert/strict';
import {explanationMathText,richTextHTML,validateMath} from '../assets/ui/math-content.js';

test('Đa thức hệ số liền biến và lời giải từng ý có số mũ chuẩn',()=>{
 const text=explanationMathText('Cho hàm số f(x) = -2x^2 + 5x - 7.');
 assert.ok(text.includes('^{2}'));assert.ok(!text.includes('x^2'));validateMath(text);
 const explanation=explanationMathText('a) Đúng, f(x)=-2x^2+5x-7. b) Đúng, hệ số là 5. c) Sai, số tự do -7. d) Sai.');
 assert.ok(explanation.includes('\nb. '));assert.ok(explanation.includes('\nc. '));assert.ok(explanation.includes('\nd. '));
 assert.equal(explanationMathText(explanation),explanation);
});

test('Lời giải số học hiển thị phân số, phép nhân và phương trình',()=>{
 const result=explanationMathText('Độ cao 12 - 10 = 2 m. Sau t = 15 giây (1/4 vòng), 3*4=12.');
 assert.equal(result,'Độ cao $12 - 10 = 2$ (m). Sau $t = 15$ (giây) ($\\frac{1}{4}$ (vòng)), $3 \\cdot 4 = 12$.');
 validateMath(result);assert.ok(richTextHTML(result).includes('class="katex"'));
});
test('Giữ công thức LaTeX, ngày tháng, đường dẫn và văn bản thường',()=>{
 const input='Đọc https://example.test/a/b ngày 30/11/2026, 2026-11-30. $\\frac{1}{4}$ và $$x^2=4$$. `3*4`';
 assert.equal(explanationMathText(input),input.replace('x^2=4','x^{2} = 4'));
 assert.equal(explanationMathText('Cần giải thích rõ đáp án đúng.'),'Cần giải thích rõ đáp án đúng.');
});
test('Giữ thứ tự phép chia và không đổi ký tự trong từ',()=>{
 assert.equal(explanationMathText('Tỉ số 1/2/3. COVID-19.'),'Tỉ số $\\frac{\\frac{1}{2}}{3}$. COVID-19.');
 validateMath(explanationMathText('1,5/2 = 0,75 và 2^3*4 = 32'));
});
test('Tổ hợp, chỉnh hợp và lãi kép có chỉ số đúng',()=>{
 assert.equal(explanationMathText('C(7,3)=35; A(7,3)=210.'),'$\\mathrm{C}_{7}^{3} = 35$; $\\mathrm{A}_{7}^{3} = 210$.');
 const interest=explanationMathText('A = P(1 + r)^n');assert.equal(interest,'$A = P\\left(1 + r\\right)^{n}$');validateMath(interest);
 assert.equal(explanationMathText('$A = P$(1+r)^n'),interest);
 assert.equal(explanationMathText('$C_7^3$'),'$C_{7}^{3}$');
});
test('Giữ ngoặc, thứ tự ưu tiên, căn thức và đơn vị có số mũ',()=>{
 for(const input of ['x=(2+1)/3','x=2^(n+1)','3*sqrt(2)','C(n,k)=C(n,n-k)'])validateMath(explanationMathText(input));
 assert.equal(explanationMathText('Diện tích 20 m^2; tốc độ 12 m/s; t=15 giây.'),'Diện tích 20 (m²); tốc độ 12 (m/s); $t = 15$ (giây).');
 const units=explanationMathText('$v=12 m/s$');assert.ok(units.includes('\\left('));validateMath(units);
});
test('Chuẩn hóa lặp không làm công thức đổi thêm lần nữa',()=>{
 for(const input of ['A=P(1+r)^n','C(7,3)=35','12 - 10 = 2 m','3*4=12','20 m^2']){
  const normalized=explanationMathText(input);assert.equal(explanationMathText(normalized),normalized);validateMath(normalized);
 }
});
test('Căn tiếng Việt và dấu nhân trong đề bài/công thức cũ',()=>{
 for(const raw of ['a(căn 6)','a(căn6)','a căn 6','a√6'])assert.equal(explanationMathText(raw),'$a\\sqrt{6}$');
 for(const raw of ['3*a(căn 6)','2*sqrt(6)','a \\* sqrt(6)']){const value=explanationMathText(raw);assert.ok(value.includes('\\cdot'));assert.ok(!value.includes('*'));validateMath(value);}
 assert.equal(explanationMathText('Căn cứ vào tài liệu và căn nhà.'),'Căn cứ vào tài liệu và căn nhà.');
});
