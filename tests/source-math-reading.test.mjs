import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceTextHTML} from '../assets/ui/math-content.js';

test('Nguồn OCR không đoán số năm, số mũ hoặc sửa số liệu thành công thức',()=>{
 const html=sourceTextHTML('Năm học 2023 – 2024. Số đo 1350, 2400, 4056. f(x; y) = x 4.');
 assert.ok(!html.includes('class="katex"'));assert.ok(html.includes('1350, 2400, 4056'));assert.ok(html.includes('2023 – 2024'));
});
test('Nguồn render LaTeX tường minh, giữ số mũ/chỉ số HTML và Unicode tiếng Việt',()=>{
 const html=sourceTextHTML('Gia\u0309i\n\n$x^2 + y^2 = 1$\n\n$$45^\\circ + m360^\\circ$$\nH_{2}O, x^{2}');
 assert.ok(html.includes('Giải'));assert.equal((html.match(/class="katex"/g)||[]).length,2);assert.ok(html.includes('katex-display'));assert.ok(html.includes('H<sub>2</sub>O'));assert.ok(html.includes('x<sup>2</sup>'));
});
test('Nguồn không chạy HTML từ OCR và thu khoảng trắng dư mà không sửa chữ',()=>{
 const html=sourceTextHTML('<img src=x onerror=alert(1)>\n\n\n\nđinh bơi');
 assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<br><br><br>'));assert.ok(html.includes('đinh bơi'));
});

test('Trang nguồn giữ phân cấp tiêu đề, phương trình, bảng và bỏ khối OCR đã lỗi thời',async()=>{
 const {sourcePageHTML}=await import('../assets/ui/math-content.js');
 const blocks=[{type:'SectionHeader',text:'Đơn vị đo góc'},{type:'Equation',text:'45^\\circ + m360^\\circ'},{type:'Table',text:'A\tB\n1\t2'}];const page={blocks,text:blocks.map(b=>b.text).join('\n\n')};
 const html=sourcePageHTML(page);assert.ok(html.includes('<h3>'));assert.ok(html.includes('katex-display'));assert.ok(html.includes('<table>'));assert.equal((html.match(/<td>/g)||[]).length,4);
 const changed=sourcePageHTML({...page,text:'Bản giáo viên đã sửa'});assert.ok(!changed.includes('<table>'));assert.equal(changed,'Bản giáo viên đã sửa');
});


test('Hiển thị rõ sửa lỗi bản gốc, escape nội dung và bỏ ghi chú khi bố cục đã cũ',async()=>{
 const {sourcePageHTML}=await import('../assets/ui/math-content.js');
 const page={text:'Nội dung đã đối chiếu',blocks:[{type:'Text',text:'Nội dung đã đối chiếu'}],sourceCorrections:[{location:'Bài 5.15',original:'x+1',corrected:'y+1',reason:'<img src=x onerror=alert(1)>'}]};
 const html=sourcePageHTML(page);assert.ok(html.includes('Đã sửa lỗi trong bản gốc'));assert.ok(html.includes('x+1 → y+1'));assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));
 assert.ok(!sourcePageHTML({...page,text:'Giáo viên đã sửa nội dung khác'}).includes('Đã sửa lỗi trong bản gốc'));
});
