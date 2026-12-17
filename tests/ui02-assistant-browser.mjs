import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const filename = 'Tài liệu giáo viên – Bảng đặc tả kiểm tra cuối học kì và hướng dẫn chấm môn Ngữ văn lớp mười hai.txt';
const sizes = [[1280,720], [1366,768], [1440,900], [768,720]];
const data = await mkdtemp(path.join(os.tmpdir(), 'soande-ui02-'));
const artifacts = process.env.QA_SCREENSHOT_DIR || data;
await mkdir(artifacts, {recursive:true});
const server = await startWorkspaceServer(data);
let browser;

async function dropSource(page) {
  await page.locator('#chat-input').evaluate((input, name) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['Ngữ liệu kiểm thử do nhóm tự viết.'], name, {type:'text/plain'}));
    input.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:transfer}));
  }, filename);
  await page.getByRole('button', {name:'Gỡ nguồn ' + filename, exact:true}).waitFor();
}

// Đo màu chữ trên các lớp nền CSS, kể cả nền bán trong suốt.
async function textContrast(locator) {
  return locator.evaluate(node => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    const paint = color => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const luminance = () => {
      const rgb = context.getImageData(0, 0, 1, 1).data.slice(0, 3);
      const linear = Array.from(rgb, n => {
        const value = n / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    };
    const parents = [];
    for (let el = node; el; el = el.parentElement) parents.unshift(el);
    paint('white');
    for (const parent of parents) paint(getComputedStyle(parent).backgroundColor);
    const background = luminance();
    paint(getComputedStyle(node).color);
    const text = luminance();
    return (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05);
  });
}

async function inspect(page, width, height, theme, history) {
  await page.setViewportSize({width, height});
  await page.evaluate(() => { window.dispatchEvent(new Event('resize')); });
  await page.waitForTimeout(180);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const geometry = await page.evaluate(() => {
    const box = node => node.getBoundingClientRect();
    const visibleInside = (node, parent) => {
      const a=box(node), b=box(parent);
      return a.width > 0 && a.height > 0 && a.left >= b.left-1 && a.top >= b.top-1 && a.right <= b.right+1 && a.bottom <= b.bottom+1;
    };
    const reachable = node => {
      const r=box(node);
      return node.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
    };
    const assistant=document.querySelector('.assistant'), body=assistant.querySelector('.assistant-body');
    const form=document.querySelector('#chat-form'), prompt=form.querySelector('#chat-input'), send=form.querySelector('[type=submit]');
    const composeBox=form.querySelector('.compose-box'), sourcesBox=form.querySelector('.assistant-sources');
    const permBar=form.querySelector('[data-source-permission-bar]');
    const memBtn=assistant.querySelector('.assistant-memory-btn');
    const toolbar=document.querySelector('.editing-bar .editor-toolbar');
    const chip=form.querySelector('.source-chip'), remove=form.querySelector('.source-detach');
    const font=document.querySelector('#doc-font'), styles=getComputedStyle(font);
    const canvas=document.createElement('canvas').getContext('2d');
    canvas.font=styles.font;
    const cRect=box(composeBox), sRect=sourcesBox?box(sourcesBox):null, pRect=permBar?box(permBar):null;
    const quickChips=[...form.querySelectorAll('.quick-chip-btn')];
    const quickChipsFit=quickChips.every(n=>{const r=box(n); return r.width>0 && r.left>=cRect.left-1 && r.right<=cRect.right+1;});
    const tbRect=toolbar?box(toolbar):null;
    const toolbarClippedList=toolbar?[...toolbar.children].filter(el=>{
      if(el.hidden||el.dataset.priorityHidden||getComputedStyle(el).display==='none')return false;
      const r=box(el);
      return r.width>0&&r.right>tbRect.right+1;
    }).map(el=>`${el.tagName}.${el.className}#${el.id}(r=${Math.round(box(el).right)}>${Math.round(tbRect.right)})`):[];
    const toolbarClipped=toolbarClippedList.length;
    const memStyle=memBtn?getComputedStyle(memBtn):null;
    const memRect=memBtn?box(memBtn):null;
    return {
      bodyHeight: Math.round(box(body).height),
      bodyHasRoom: box(body).height>=200 && box(body).bottom<=box(form).top+1,
      noStickyOverlapSources: !sRect || sRect.bottom<=cRect.top+1,
      noStickyOverlapPerm: !pRect || pRect.bottom<=cRect.top+1,
      composeNotSticky: getComputedStyle(composeBox).position!=='sticky',
      memorySingleLine: !memBtn || (memStyle.whiteSpace==='nowrap' && memRect.height<=28),
      quickChipsFit,
      toolbarNoClip: toolbarClipped===0,
      toolbarClippedList,
      canType:visibleInside(prompt,assistant)&&reachable(prompt),
      canRemove:visibleInside(remove,assistant)&&reachable(remove),
      canSend:visibleInside(send,assistant)&&reachable(send),
      canPickSuggestion:reachable(form.querySelector('.quick-chip-btn')),
      chipWithin:visibleInside(chip,assistant),
      fullName:chip.title,
      fontLabel:font.selectedOptions[0].textContent,
      fontFits:font.clientWidth-parseFloat(styles.paddingLeft)-parseFloat(styles.paddingRight)>=canvas.measureText(font.selectedOptions[0].textContent).width,
    };
  });
  const label=theme+' '+width+'×'+height+' '+history;
  for(const k of ['bodyHasRoom','noStickyOverlapSources','noStickyOverlapPerm','composeNotSticky','memorySingleLine','quickChipsFit','toolbarNoClip','canType','canSend','canRemove','canPickSuggestion','chipWithin']) assert.ok(geometry[k],label+' '+k+': '+JSON.stringify(geometry));
  assert.ok(geometry.fullName.includes(filename),label+' tên nguồn chưa đủ');
  if(width===1440){assert.equal(geometry.fontLabel,'Times New Roman'); assert.ok(geometry.fontFits,label+' phông chữ bị cắt');}
  const ratios = {};
  const labels = {nguồn:page.locator('.assistant-source-label')};
  if (history === 'dài') {
    labels['trợ lý'] = page.getByText(/Lượt 47 rà lại đề/).last();
    labels['giáo viên'] = page.getByText(/Lượt 46 rà lại đề/).last();
  }
  for (const [name, element] of Object.entries(labels)) {
    ratios[name] = (await textContrast(element)).toFixed(2);
    assert.ok(Number(ratios[name]) >= 4.5, label+' độ tương phản '+name+' = '+ratios[name]);
  }
  if(history==='dài') await page.screenshot({path:path.join(artifacts,'ui02-'+theme+'-'+width+'.png')});
  console.log('Đạt '+label, ratios);
}

try {
  browser = await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(12000);
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto(server.base+'/?view=workspace');
  await page.locator('.paper-scroll .paper').waitFor();
  await page.locator('header [data-action="new"]').click();
  await page.locator('#dialog [data-action="create-blank"]').click();
  const toast=page.locator('#toast.show');
  await toast.waitFor();
  assert.match(await toast.innerText(),/Đã tạo đề/);
  assert.ok(await toast.evaluate(node=>{
    const a=node.getBoundingClientRect();
    return [...document.querySelectorAll('header.top button,.editor-toolbar button,.editor-toolbar select')].every(el=>{
      const b=el.getBoundingClientRect();
      return !b.width||!b.height||a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom;
    });
  }),'Thông báo tạo đề che thanh công cụ');
  async function openAssistant() {
    if(!await page.locator('#chat-input').isVisible()) await toggleWorkspaceAssistant(page);
    await page.locator('#chat-input').waitFor();
  }
  await openAssistant();
  await dropSource(page);
  await page.locator('#dialog-title').getByText(filename,{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#dialog[open]').waitFor({state:'hidden'});
  for(const history of ['trống','dài']) {
    if(history==='dài'){
      // Lịch sử đã lưu, không tiêu quota của nhà cung cấp AI.
      const saved=await (await page.request.get(server.base+'/api/kv?key=state')).json();
      const exam=saved.value.exams.find(e=>e.id===saved.value.current);
      assert.ok(exam.assistantSources?.length);
      exam.chat=Array.from({length:48},(_,i)=>({role:i%2?'assistant':'user',text:('Lượt '+i+' rà lại đề và tài liệu đang chọn. ').repeat(9),at:Date.now()+i}));
      const update=await page.request.put(server.base+'/api/kv',{headers:{Origin:server.base,'If-Match':String(saved.revision)},data:{key:'state',value:saved.value}});
      assert.ok(update.ok(),await update.text());
      await page.reload();
      await openAssistant();
      await page.getByText(/Lượt 47 rà lại đề/).first().waitFor({state:'attached'});
    }
    for(const theme of ['light','dark']){
      await page.setViewportSize({width:1440,height:900});
      if(await page.evaluate(()=>document.documentElement.dataset.theme!== 'dark'?'light':'dark')!==theme) await page.locator('[data-theme-toggle]:visible').first().click();
      await page.waitForFunction(t=>(document.documentElement.dataset.theme==='dark'?'dark':'light')===t,theme);
      for(const [width,height] of sizes) await inspect(page,width,height,theme,history);
    }
  }
  const source = page.locator('.source-chip').filter({hasText:filename});
  await source.click();
  await page.locator('#dialog-title').getByText(filename, {exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#dialog[open]').waitFor({state:'hidden'});
  const remove=page.getByRole('button',{name:'Gỡ nguồn '+filename,exact:true});
  await remove.click(); await remove.waitFor({state:'detached'});
  assert.deepEqual(pageErrors,[]);
  console.log('Đạt: mở đề, xem đủ tên nguồn, gỡ nguồn. Ảnh: '+artifacts);
} finally {
  try { await browser?.close(); } finally { server.stop(); }
}
