import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalMathLatex} from '../assets/ui/math-notation.js';
import {richTextHTML,explanationMathText} from '../assets/ui/math-content.js';

test('limit conditions render below the operator even in inline math',()=>{
 for(const command of ['lim','limsup','liminf']){
  const input=`\\${command}_{x\\to+\\infty} \\frac{2x-1}{x+3}=2`;
  const expected=`\\${command}\\limits_{x\\to+\\infty} \\frac{2x-1}{x+3}=2`;
  assert.equal(canonicalMathLatex(input),expected);
  assert.equal(canonicalMathLatex(expected),expected);
  assert.match(richTextHTML('$'+input+'$'),/op-limits/);
 }
});
test('limits preserve direction, grouping and formulas across repeated normalization',()=>{
 const text='$\\lim_{x\\to-\\infty} f(x)=2$ và $\\lim\\nolimits_{x\\to 0^+} g(x)=1$.';
 const normalized=explanationMathText(text);
 assert.match(normalized,/\\lim\\limits_\{x\\to-\\infty\}/);
 assert.match(normalized,/\\lim\\limits_\{x\\to 0\^\+\}/);
 assert.equal(explanationMathText(normalized),normalized);
 assert.equal(canonicalMathLatex('\\limitation+x'),'\\limitation+x');
});
