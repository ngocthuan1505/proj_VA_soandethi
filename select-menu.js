// Giữ select/form gốc và sự kiện change, chỉ thay bề mặt menu hệ điều hành.
let popup=null,anchor=null;
function close(focus=false){popup?.remove();popup=null;if(focus&&anchor?.isConnected)anchor.focus();anchor=null;}
function open(select){
 close();anchor=select;select.focus();
 const panel=document.createElement('div');popup=panel;panel.className='app-select-menu';panel.setAttribute('role','listbox');panel.setAttribute('aria-label',select.getAttribute('aria-label')||'Chọn giá trị');
 for(const option of select.options){
  if(option.hidden)continue;
  const button=document.createElement('button');button.type='button';button.setAttribute('role','option');button.setAttribute('aria-selected',String(option.selected));button.disabled=option.disabled||option.parentElement?.disabled;button.textContent=option.textContent;button.dataset.value=option.value;
  button.onclick=()=>{const changed=select.value!==option.value;select.value=option.value;close(true);if(changed){select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));}};panel.append(button);
 }
 (select.closest('dialog[open]')||document.body).append(panel);
 const rect=select.getBoundingClientRect();panel.style.minWidth=Math.min(Math.max(rect.width,150),innerWidth-16)+'px';panel.style.maxWidth=Math.min(420,innerWidth-16)+'px';panel.style.left=Math.max(8,Math.min(rect.left,innerWidth-panel.offsetWidth-8))+'px';
 panel.style.top=Math.max(8,Math.min(rect.bottom+7,innerHeight-panel.offsetHeight-8))+'px';
 const selected=panel.querySelector('[aria-selected="true"]');selected?.scrollIntoView({block:'nearest'});(selected&&!selected.disabled?selected:panel.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
 panel.onkeydown=event=>{const options=[...panel.querySelectorAll('button:not(:disabled)')],index=options.indexOf(document.activeElement);if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?options.length-1:(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;options[next]?.focus();}else if(event.key==='Tab')close();else if(event.key.length===1){options.find(b=>b.textContent.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()))?.focus();}};
}
document.addEventListener('pointerdown',event=>{const select=event.target.closest('select');if(select&&!select.disabled&&!select.multiple&&select.size<=1){event.preventDefault();if(anchor===select)close(true);else open(select);}else if(popup&&!popup.contains(event.target))close();},true);
document.addEventListener('keydown',event=>{if(event.target.matches('select')&&['Enter',' ','ArrowDown','ArrowUp'].includes(event.key)&&!event.target.multiple&&!event.target.disabled){event.preventDefault();open(event.target);}},true);
window.addEventListener('resize',()=>close());
document.addEventListener('scroll',event=>{if(popup&&!popup.contains(event.target))close();},true);
