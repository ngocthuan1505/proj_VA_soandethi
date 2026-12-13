import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceCitationPageHTML} from '../source-citation-view.js';
import {findCitationQuoteRange} from '../citation-context.js';

test('Tô đúng câu nguồn, giữ công thức và không tô phần còn lại của trang',()=>{
 const html=sourceCitationPageHTML({text:'Đoạn trước. Hàm số $y=x^2$ liên tục. Đoạn sau.'},'Hàm số $y=x^2$ liên tục.');
 const marked=html.match(/<mark[^>]*>([\s\S]*?)<\/mark>/)[1];
 assert.match(marked,/Hàm số/);assert.match(marked,/katex/);
 assert.doesNotMatch(marked,/Đoạn trước|Đoạn sau/);
});

test('Không tô tiền tố khi phần cuối câu khác; khớp Unicode và xuống dòng',()=>{
 const prefix='Đây là đoạn chung đủ dài để từng bị khớp nhầm theo tiền tố của đoạn văn.';
 assert.equal(findCitationQuoteRange(prefix+' Nội dung A.',prefix+' Nội dung B.'),null);
 const html=sourceCitationPageHTML({text:'Trước. Nội dung   nguồn\nđúng. Sau.'},'Nội dung nguồn đúng.');
 assert.match(html,/<mark/);assert.doesNotMatch(html,/<mark[^>]*>Trước/);
 assert.doesNotMatch(sourceCitationPageHTML({text:prefix+' A.'},prefix+' B.'),/<mark/);
});

test('Đoạn trích không thực thi HTML và không làm vỡ công thức',()=>{
 const html=sourceCitationPageHTML({text:'<img src=x onerror=alert(1)> $x^2+1$ kết thúc.'},'x^2');
 assert.doesNotMatch(html,/<img/);assert.match(html,/<mark[^>]*><span class="katex"/);
});
