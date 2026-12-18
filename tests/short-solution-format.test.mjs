import test from 'node:test';
import assert from 'node:assert/strict';
import {renderMarkdownKatexHTML} from '../assets/ui/formatted-content.js';
test('Bản ngắn tách đoạn, dùng suy ra giữa công thức, giữ số và LaTeX',()=>{
 const raw='a) Ta có $x=2$, suy ra $y=3$. Với $x=2.5$ thì $y=4$.\nb) So sánh kết quả.';
 const html=renderMarkdownKatexHTML(raw,{explanationParagraphs:true,compactSummary:true});
 assert.ok(html.includes('⇒')); assert.ok((html.match(/<p>/g)||[]).length>=3);
 assert.ok(html.includes('2.5')); assert.ok(html.includes('katex'));
 assert.equal(renderMarkdownKatexHTML('Dữ kiện suy ra kết luận.',{compactSummary:true}).includes('⇒'),false);
});
test('Không thay chữ trong công thức, mã hoặc bản diễn giải thông thường',()=>{
 const raw='`suy ra` và $\\text{suy ra}$. $x=2$, suy ra $y=3$.';
 const html=renderMarkdownKatexHTML(raw,{compactSummary:true});
 assert.ok(html.includes('<code>suy ra</code>'));
 assert.ok(html.includes('suy ra'));
 assert.equal(renderMarkdownKatexHTML('$x=2$, suy ra $y=3$.').includes('⇒'),false);
});
