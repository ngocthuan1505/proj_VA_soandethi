import assert from 'node:assert/strict';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';

const data=await mkdtemp(path.join(os.tmpdir(),'mach-responsive-'));
const {base, stop} = await startWorkspaceServer(data);
let browser;
try {
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1260,height:850}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message)); page.on('console',message=>{if(message.type()==='error')console.log('CONSOLE',message.text());}); page.on('requestfailed',request=>console.log('REQUEST',request.url(),request.failure()));
 await page.goto(base);
 await page.locator('.paper-scroll .paper').waitFor();
 const rulerToggle=page.locator('.ruler-toggle').first();
 await rulerToggle.waitFor({state:'visible'});
 if(!(await page.evaluate(()=>document.documentElement.classList.contains('hien-thuoc'))))await rulerToggle.click();
 await page.waitForFunction(()=>document.documentElement.classList.contains('hien-thuoc'));
 await page.locator('[data-ruler-handle="indentLeft"]').waitFor({state:'visible'});
 const ai=page.locator('header [data-action="toggle-ai"]');
 const close=page.locator('.assistant-head [aria-label="Đóng trợ lý"]');
 const geometry=()=>page.evaluate(()=>{
  const rect=s=>{const node=document.querySelector(s),r=node.getBoundingClientRect();return {x:r.x,right:r.right,width:r.width,height:r.height};};
  return {viewport:innerWidth,document:document.documentElement.scrollWidth,main:rect('.main'),paper:rect('.paper-scroll'),assistant:rect('.assistant'),header:rect('header.top'),nav:rect('.design-rail')};
 });

 const check=async(label)=>{
  await page.waitForTimeout(180);
  const g=await page.evaluate(()=>{const sheet=document.querySelector('.document-page'),ruler=document.querySelector('.docs-ruler'),p=sheet.getBoundingClientRect(),r=ruler.getBoundingClientRect();const labels=[...ruler.querySelectorAll('.ruler-number')].filter(n=>{const x=n.getBoundingClientRect();return x.left>=r.left&&x.right<=r.right;});return {left:p.left-r.left,right:p.right-r.right,labels:labels.length,clipped:labels.some(n=>{const x=n.getBoundingClientRect();return x.top<r.top||x.bottom>r.bottom;}),overlap:labels.some(n=>n.getBoundingClientRect().bottom>n.parentElement.getBoundingClientRect().top),icons:[...document.querySelectorAll('.editor-toolbar .color-tools:not([data-priority-hidden]) label')].map(n=>{const a=n.getBoundingClientRect(),b=n.querySelector('svg').getBoundingClientRect();return {dx:(a.left+a.width/2)-(b.left+b.width/2),dy:(a.top+a.height/2)-(b.top+b.height/2),w:b.width,h:b.height};})};});
  assert.ok(Math.abs(g.left)<1.5&&Math.abs(g.right)<1.5,label+': ruler alignment '+JSON.stringify(g));assert.ok(g.labels>4);assert.equal(g.clipped,false,label+': clipped numbers');assert.equal(g.overlap,false,label+': numbers on tick lines');for(const icon of g.icons){assert.ok(Math.abs(icon.dx)<1);assert.ok(Math.abs(icon.dy)<=2.5);assert.equal(icon.w,18);assert.equal(icon.h,18);}
  console.log('PASS',label);
 };
 for(const width of [1440,1260,900,390]){
  if (process.env.QA_DESKTOP_ONLY === '1' && width === 390) continue;
  await page.setViewportSize({width,height:900});await check(width+'px fit');
  await ai.click();await check(width+'px AI open');await close.click();
  await page.locator('#zoom').selectOption('100');await check(width+'px 100%');
  await page.locator('.paper-scroll').evaluate(n=>n.scrollLeft=120);await check(width+'px horizontal scroll');
  await page.locator('#zoom').selectOption('fit');await page.locator('.paper-scroll').evaluate(n=>n.scrollLeft=0);await check(width+'px fit restored');
 }
 if (process.env.QA_DESKTOP_ONLY !== '1') {
  await page.setViewportSize({width:390,height:900});
  await page.waitForTimeout(180);
  const mobileCheck=async(label)=>{
   const state=await page.evaluate(()=>{
    const ruler=document.querySelector('.docs-ruler');
    return {
     rulerHidden:!ruler||getComputedStyle(ruler).display==='none',
     scrollWidth:document.documentElement.scrollWidth,
     viewport:innerWidth,
    };
   });
   assert.equal(state.rulerHidden,true,label+': docs-ruler phải ẩn trên mobile 390px');
   assert.ok(state.scrollWidth<=state.viewport+1,label+': tràn ngang '+JSON.stringify(state));
   console.log('PASS',label);
  };
  await mobileCheck('390px ruler hidden + no overflow');
  await page.locator('.ux-view-tabs [data-action="toggle-ai"]:visible').first().click();
  await page.locator('.assistant').waitFor({state:'visible'});
  await mobileCheck('390px AI open ruler hidden + no overflow');
  await page.locator('.ux-view-tabs [data-action="show-editor"]:visible').first().click();
  await page.locator('.assistant').waitFor({state:'hidden'});
 }
 await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(200);
 const markers=page.locator('[data-ruler-handle]');
 const upper=await page.locator('[data-ruler-handle="firstLine"]').boundingBox(),lower=await page.locator('[data-ruler-handle="indentLeft"]').boundingBox();
 assert.ok(lower.y-(upper.y+upper.height)>=1&&lower.y-(upper.y+upper.height)<=3,'ruler marker gap');
 for(const marker of await markers.all()){
  await marker.hover();await page.waitForTimeout(220);
  const style=await marker.evaluate(n=>({color:getComputedStyle(n).backgroundColor,opacity:getComputedStyle(n).opacity}));
  assert.equal(style.opacity,'1');assert.equal(style.color,'rgb(32, 111, 206)');
 }
 await page.mouse.move(10,10);
 console.log('PASS tay kéo cách nhau 2px, cả ba tay kéo giữ màu khi hover');
 await page.screenshot({path:path.join(data,'ruler-toolbar.png')});console.log('SCREENSHOT',path.join(data,'ruler-toolbar.png'));
 assert.deepEqual(errors,[]);
} finally {
  try { await browser?.close(); } finally { stop(); }
}
