import {findCitationQuoteRange} from './citation-context.js';
import {sourcePageHTML,sourceTextHTML} from './math-content.js';

export function sourceCitationPageHTML(page,quote){
 const text=String(page?.text||'');
 const range=findCitationQuoteRange(text,quote);
 if(!range)return sourcePageHTML(page);
 // Keep a formula whole if a quotation begins or ends inside its delimiters.
 const math=/\$\$[\s\S]*?\$\$|(?<!\\)\$[^$\n]+?(?<!\\)\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g;
 let {start,end}=range;
 for(const match of text.matchAll(math)){
  const a=match.index,b=a+match[0].length;
  if(start<b&&end>a){start=Math.min(start,a);end=Math.max(end,b);}
 }
 return sourceTextHTML(text.slice(0,start))+'<mark class="citation-jump-mark" id="citation-jump-target">'+sourceTextHTML(text.slice(start,end))+'</mark>'+sourceTextHTML(text.slice(end));
}
