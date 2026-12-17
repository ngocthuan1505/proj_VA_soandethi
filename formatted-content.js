import { esc } from './core.js';
import { canonicalMathLatex } from './math-notation.js';
import katex from './assets/katex/katex.mjs';

export function renderMarkdownKatexHTML(raw, { explanationParagraphs = false, compactSummary = false } = {}) {
  const src = String(raw ?? '').replace(/\u0000/g, '');
  if (!src.trim()) return '';
  const codeBlocks = [], inlineCodes = [], mathTokens = [];
  const pushCodeBlock = (lang, body) => {
    const idx = codeBlocks.length;
    const safeLang = typeof lang === 'string' && /^[a-z0-9_+-]{1,32}$/i.test(lang) ? ` class="language-${esc(lang)}"` : '';
    const trimmed = String(body || '').replace(/^\r?\n|\r?\n$/g, '');
    codeBlocks.push(`<pre><code${safeLang}>${esc(trimmed)}</code></pre>`);
    return `\n\u0000KCBLOCK_${idx}\u0000\n`;
  };
  const pushInlineCode = body => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code>${esc(body)}</code>`);
    return `\u0000KICODE_${idx}\u0000`;
  };
  const pushMath = (tex, display) => {
    const idx = mathTokens.length;
    const normalized = canonicalMathLatex(String(tex || '').trim());
    let rendered = '';
    if (normalized) {
      try {
        rendered = katex.renderToString(normalized, { throwOnError: false, trust: false, displayMode: Boolean(display) });
      } catch {
        rendered = esc(normalized);
      }
    }
    mathTokens.push(display ? `<span class="md-katex-display">${rendered}</span>` : rendered);
    return `\u0000KMATH_${idx}\u0000`;
  };
  const withProtectedCode = src
    .replace(/```(?:([a-z0-9_+-]+)[ \t]*\r?\n)?([\s\S]*?)```/gi, (_, lang, body) => pushCodeBlock(lang, body))
    .replace(/(?<!`)`([^`\n]+?)`(?!`)/g, (_, body) => pushInlineCode(body));
  let withTokens = withProtectedCode
    .replace(/(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g, (_, tex) => pushMath(tex, true))
    .replace(/(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]/g, (_, tex) => pushMath(tex, true))
    .replace(/(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)/g, (_, tex) => pushMath(tex, false))
    .replace(/(?<!\\)\$(?!\s)((?:\\.|[^$\n])+?)(?<!\s|\\)\$/g, (_, tex) => pushMath(tex, false));
  if (explanationParagraphs) {
    // Chỉ ngắt ở câu văn ngoài công thức/mã; không cắt số thập phân hay LaTeX.
    withTokens = withTokens.replace(/([.!?])[ \t]+(?=(?:Suy ra|Tính|Tại|Vậy|Do đó|Kết luận|Như vậy|Ta có)(?:\s|$))/gu, '$1\n\n');
  }
  if (compactSummary) {
    // Chỉ đổi quan hệ suy ra giữa hai công thức đã bảo vệ, không sửa LaTeX/dữ liệu.
    withTokens = withTokens
      .replace(/(\u0000KMATH_\d+\u0000)[,;]?[ \t]+(?:suy ra|Suy ra|do đó|Do đó)[ \t]+(?=\u0000KMATH_\d+\u0000)/gu, '$1 ⇒ ')
      .replace(/([.!?])[ \t]+(?=(?:Với|Thay|Vì|So sánh|Trong|Áp dụng|Trên|Ở)(?:\s|$))/gu, '$1\n\n')
      .replace(/\n(?=[a-d][).][ \t])/gu, '\n\n')
      .replace(/;[ \t]+(?=(?:Với|Thay|Tại|Khi)(?:\s|$))/gu, ';\n\n');
  }
  const escaped = esc(withTokens);
  const renderInline = line => line
    .replace(/\*\*(?!\s)([^*\n][\s\S]*?\S|\S)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(?!\s)([^*\n]*?\S|\S)\*(?!\*)/g, '<em>$1</em>');
  const lines = escaped.split(/\r?\n/);
  const blocks = [];
  let listItems = [], paraLines = [];
  const flushPara = () => {
    if (!paraLines.length) return;
    blocks.push(`<p>${paraLines.map(renderInline).join('<br>')}</p>`);
    paraLines = [];
  };
  const flushList = () => {
    if (!listItems.length) return;
    blocks.push(`<ul class="md-list">${listItems.map(item => `<li>${renderInline(item)}</li>`).join('')}</ul>`);
    listItems = [];
  };
  for (const line of lines) {
    const codeBlockMatch = line.trim().match(/^\u0000KCBLOCK_(\d+)\u0000$/);
    if (codeBlockMatch) {
      flushList();
      flushPara();
      blocks.push(codeBlocks[Number(codeBlockMatch[1])] || '');
      continue;
    }
    const bullet = line.match(/^\s*(?:[-•]|\*(?!\*))\s+(.+)$/);
    if (bullet) {
      flushPara();
      listItems.push(bullet[1]);
    } else if (!line.trim()) {
      flushList();
      flushPara();
    } else {
      flushList();
      paraLines.push(line);
    }
  }
  flushList();
  flushPara();
  return blocks.join('')
    .replace(/\u0000KMATH_(\d+)\u0000/g, (_, idx) => mathTokens[Number(idx)] || '')
    .replace(/\u0000KICODE_(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)] || '')
    .replace(/\u0000KCBLOCK_(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || '');
}

export const renderExplanationHTML = raw => renderMarkdownKatexHTML(raw, { explanationParagraphs: true });
