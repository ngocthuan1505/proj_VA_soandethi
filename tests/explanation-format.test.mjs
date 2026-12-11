import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalMathLatex} from '../math-notation.js';
import {explanationMathText} from '../math-content.js';
import {renderMarkdownKatexHTML} from '../reference.js';

test('Điểm A(0,0) giữ tọa độ, không biến thành chỉnh hợp A_0^0', () => {
  for (const point of ['A(0,0)', 'A(1,2)', 'C(-1,2)']) {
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
