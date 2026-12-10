import {esc} from './core.js';
import katex from './assets/katex/katex.mjs';
import './assets/katex/contrib/mhchem.mjs';
import {canonicalMathLatex} from './math-notation.js';
const groups={
 'Cơ bản':[['\\frac{a}{b}','\\frac{#0}{#?}'],['\\sqrt{x}','\\sqrt{#0}'],['\\sqrt[n]{x}','\\sqrt[#?]{#0}'],['x^n','{#0}^{#?}'],['x_n','{#0}_{#?}'],['x^2','{#0}^2'],['|x|','\\left|#0\\right|'],['(\u2009)','\\left(#0\\right)'],['\\begin{cases}a\\\\b\\end{cases}','\\begin{cases}#0\\\\#?\\end{cases}'],['+','+'],['-','-'],['\\cdot','\\cdot'],['\\times','\\times'],['\\div','\\div'],['\\pm','\\pm'],['\\pi','\\pi'],['\\infty','\\infty'],['\\%','\\%']],
 'So sánh':['\\ne','\\le','\\ge','\\approx','\\equiv','\\Rightarrow','\\Leftrightarrow','\\to','\\in','\\notin','\\subset','\\cup','\\cap','\\varnothing','\\forall','\\exists'],
 'Hàm & giải tích':[['\\sin','\\sin(#0)'],['\\cos','\\cos(#0)'],['\\tan','\\tan(#0)'],['\\log_a','\\log_{#?}(#0)'],['\\ln','\\ln(#0)'],['\\lim','\\lim_{#?}#0'],['\\sum','\\sum_{#?}^{#?}#0'],['\\prod','\\prod_{#?}^{#?}#0'],['\\int','\\int_{#?}^{#?}#0'],['\\frac{d}{dx}','\\frac{d}{dx}(#0)'],["f'","#0'"],['C_n^k','C_{#?}^{#?}'],['A_n^k','A_{#?}^{#?}'],['n!','#0!'],['\\binom{n}{k}','\\binom{#?}{#?}']],
 'Chữ Hy Lạp':['\\alpha','\\beta','\\gamma','\\delta','\\varepsilon','\\theta','\\lambda','\\mu','\\pi','\\rho','\\sigma','\\varphi','\\omega','\\Delta','\\Sigma','\\Omega'],
 'Hình học':[['\\widehat{A}','\\widehat{#0}'],['\\angle','\\angle'],['\\vec{v}','\\vec{#0}'],['\\overline{AB}','\\overline{#0}'],['{}^\\circ','{}^\\circ'],'\\perp','\\parallel','\\triangle','\\cong','\\sim'],
};
export function mountFormulaPalette(panel){
 if(!panel||panel.isConnected===false)return;
 if(panel.dataset?.fpMounted==='true'||panel.querySelector('.fp-palette'))return;
 const form=panel.querySelector('form'),field=panel.querySelector('#visual-math-input'),display=panel.querySelector('#formula-display'),mathArea=panel.querySelector('#composer-math-area');
 if(!form||!field||!display||!mathArea)return;
 if(panel.dataset)panel.dataset.fpMounted='true';
 form.insertAdjacentHTML('afterbegin','<div class="fp-top"><div class="fp-segment"><button type="button" data-fp-mode="math" class="active">Toán</button><button type="button" data-fp-mode="chemistry">Hóa học</button></div><div class="fp-segment"><button type="button" data-fp-display="inline">Trong dòng</button><button type="button" data-fp-display="block">Riêng dòng</button></div></div>');
 const chemistry=document.createElement('section');chemistry.className='fp-chemistry-editor';chemistry.hidden=true;chemistry.innerHTML='<input class="fp-chemistry-input" type="text" autocomplete="off" spellcheck="false" aria-label="Công thức hóa học" placeholder="2Na + 2H2O -> 2NaOH + H2"><div class="fp-chemistry-symbols" role="group" aria-label="Ký hiệu hóa học">'+[['→',' -> '],['⇌',' <=> '],['↑',' ↑'],['↓',' ↓'],['(s)',' (s)'],['(l)',' (l)'],['(g)',' (g)'],['(aq)',' (aq)'],['n⁺','^+'],['t°',' t°']].map(([label,value])=>`<button type="button" data-chem-insert="${esc(value)}">${label}</button>`).join('')+'</div><p class="fp-chemistry-help">Gõ như viết tay: H2SO4 tự thành chỉ số dưới, -> ra mũi tên, SO4^2- ra ion.</p>';
 form.querySelector('.fp-top')?.after(chemistry);
 chemistry.querySelectorAll('[data-chem-insert]').forEach(button=>{const label=button.textContent;const latex={'→':'\\rightarrow','⇌':'\\rightleftharpoons','↑':'\\uparrow','↓':'\\downarrow','n⁺':'n^{+}','t°':'t^{\\circ}'}[label]||'\\mathrm{'+label+'}';button.setAttribute('aria-label',label);button.innerHTML=katex.renderToString(latex,{throwOnError:false,trust:false});});
 const palette=document.createElement('section');palette.className='fp-palette';palette.innerHTML='<p class="fp-help"><kbd>/</kbd> phân số　<kbd>^</kbd> số mũ　<kbd>_</kbd> chỉ số　<kbd>Tab</kbd> nhảy sang ô trống tiếp theo　<kbd>Enter</kbd> thoát khỏi số mũ, căn, phân số<br><kbd>Shift+Enter</kbd> thêm phương trình vào hệ</p><div class="fp-pad"><nav class="fp-tabs" role="tablist"></nav><div class="fp-keys"><div class="fp-symbols"></div><div class="fp-controls"><button type="button" data-fp-command="moveToPreviousChar" aria-label="Di chuyển trái">‹</button><button type="button" data-fp-command="moveToNextChar" aria-label="Di chuyển phải">›</button><button type="button" data-fp-command="deleteBackward" aria-label="Xóa ký tự"><svg viewBox="0 0 24 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 3h12v14H9L2 10Z"/><path d="m12 7 6 6m0-6-6 6"/></svg></button><button type="button" data-fp-command="deleteAll">AC</button></div></div></div>';
 mathArea.after(palette);
 const draw=name=>{const activeGroup=groups[name]?name:'Cơ bản';const tabs=palette.querySelector('.fp-tabs'),syms=palette.querySelector('.fp-symbols');if(tabs)tabs.innerHTML=Object.keys(groups).map(n=>`<button type="button" role="tab" aria-selected="${n===activeGroup}" data-fp-group="${esc(n)}">${esc(n)}</button>`).join('');if(syms)syms.innerHTML=groups[activeGroup].map(item=>{const [label,value]=Array.isArray(item)?item:[item,item];return `<button type="button" data-fp-insert="${esc(value)}" aria-label="${esc(label)}">${katex.renderToString(canonicalMathLatex(label),{throwOnError:false,trust:false})}</button>`;}).join('');};
 const sync=()=>panel.querySelectorAll('[data-fp-display]').forEach(n=>n.classList.toggle('active',n.dataset.fpDisplay===display.value));sync();draw('Cơ bản');
 const chemInput=chemistry.querySelector('.fp-chemistry-input'),rawInput=panel.querySelector('#inline-math-input');
 const chemMatch=String(rawInput?.value||field.value||'').match(/^\\ce\{([\s\S]*)\}$/);
 if(chemMatch)chemInput.value=chemMatch[1];
 if(chemMatch||panel.querySelector('#catalog-subject')?.value==='chemistry')setMode('chemistry',false);
 function setMode(mode,write=true){const chem=mode==='chemistry';if(panel.dataset)panel.dataset.formulaMode=chem?'chemistry':'math';panel.classList.toggle('fp-chemistry-active',chem);panel.querySelectorAll('[data-fp-mode]').forEach(b=>b.classList.toggle('active',b.dataset.fpMode===(chem?'chemistry':'math')));chemistry.hidden=!chem;mathArea.hidden=chem;palette.hidden=chem;if(chem&&write&&chemInput.value.trim())syncChemistry();if(!chem&&write&&chemInput.value.trim()){field.value=`\\ce{${chemInput.value.trim()}}`;changed();}}
 function syncChemistry(){const before=chemInput.value;const pos=chemInput.selectionStart??before.length;const symbols=text=>text.replace(/<=>/g,'⇌').replace(/->/g,'→');const shown=symbols(before);if(shown!==before){chemInput.value=shown;const next=symbols(before.slice(0,pos)).length;chemInput.setSelectionRange(next,next);}const value=shown.trim().replace(/⇌/g,'<=>').replace(/→/g,'->');const latex=value?`\\ce{${value}}`:'';if(rawInput)rawInput.value=latex;field.value=latex;rawInput?.dispatchEvent(new Event('input',{bubbles:true}));if(!value){const preview=panel.querySelector('#inline-math-preview'),feedback=panel.querySelector('#composer-feedback'),saveButton=panel.querySelector('#composer-save');if(preview)preview.textContent='Xem trước công thức';if(feedback)feedback.textContent='';if(saveButton)saveButton.disabled=true;}}
 chemInput.addEventListener('input',syncChemistry);
 const save=panel.querySelector('.composer-save-label');if(save)save.textContent='✓ Lưu';
 const foot=panel.querySelector('.math-editor-foot');
 if(foot&&!panel.querySelector('[data-action="inline-math-delete"]')){const clear=document.createElement('button');clear.type='button';clear.className='danger';clear.textContent='Xóa';clear.dataset.fpCommand='deleteAll';foot.prepend(clear);}
 panel.addEventListener('pointerdown',e=>{if(panel.isConnected===false)return;if(e.target?.closest?.('[data-fp-insert],[data-fp-command],[data-fp-group],[data-fp-mode],[data-fp-display],[data-chem-insert]'))e.preventDefault();});
 const changed=()=>field.dispatchEvent(new Event('input',{bubbles:true}));
 field.addEventListener('input',()=>{if(panel.isConnected===false||panel.dataset?.formulaMode==='chemistry'||!String(field.value||'').includes('*'))return;const position=field.position;field.value=field.value.replace(/\\?\*/g,'\\cdot ');if(Number.isInteger(position))field.position=position;},true);
 panel.addEventListener('click',e=>{if(panel.isConnected===false)return;const n=e.target?.closest?.('[data-fp-insert],[data-fp-command],[data-fp-group],[data-fp-mode],[data-fp-display],[data-chem-insert]');if(!n)return;e.preventDefault();
  if(n.dataset.fpGroup)draw(n.dataset.fpGroup);
  else if(n.dataset.fpDisplay){display.value=n.dataset.fpDisplay;display.dispatchEvent(new Event('change',{bubbles:true}));sync();}
  else if(n.dataset.fpMode){setMode(n.dataset.fpMode);if(n.dataset.fpMode==='chemistry')chemInput.focus();}
  else if(n.dataset.chemInsert){const start=chemInput.selectionStart??chemInput.value.length,end=chemInput.selectionEnd??start;chemInput.setRangeText(n.dataset.chemInsert,start,end,'end');chemInput.focus();syncChemistry();}
  else if(n.dataset.fpCommand==='deleteAll'&&panel.dataset?.formulaMode==='chemistry'){chemInput.value='';syncChemistry();chemInput.focus();}
  else{field.focus?.();if(n.dataset.fpInsert)field.insert?.(n.dataset.fpInsert,{selectionMode:'placeholder'});else field.executeCommand?.(n.dataset.fpCommand);changed();}
 });
 field.addEventListener('keydown',e=>{if(panel.isConnected===false||!['Enter','Tab'].includes(e.key))return;e.preventDefault();e.stopPropagation();if(e.key==='Tab')field.executeCommand?.(e.shiftKey?'moveToPreviousPlaceholder':'moveToNextPlaceholder');else if(e.shiftKey)field.executeCommand?.('addRowAfter');else field.executeCommand?.('moveAfterParent');changed();},true);
 if(panel.dataset?.formulaMode==='chemistry')chemInput.focus?.();else field.focus?.();
}
