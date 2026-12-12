import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startQaFixtureServer} from './qa-workspace-server.mjs';

for(const theme of ['light','dark']) test(`Bot AI và panel chia cửa sổ: ${theme}`,async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'workspace-panels-'));
 const {base,stop}=await startQaFixtureServer(dir,{extraEnv:{MACH_TEAM_DATA_DIR:path.join(dir,'unused-team')}});let browser;
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
  await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;localStorage.setItem('mach_theme',theme);},theme);
  const bot=page.locator('header.top .ai-button');await bot.waitFor();
  assert.equal(await bot.locator('.ai-bot').count(),1);
  for(const width of [1600,1280,1270,1200,1100,960,768,760,640,390]){
   await page.setViewportSize({width,height:1000});
   await page.waitForFunction(()=>innerWidth>1270||!document.querySelector('.sidebar.open'));
   await bot.click();await page.waitForFunction(()=>document.querySelector('aside.assistant')?.classList.contains('open'));
   assert.equal(await bot.getAttribute('aria-expanded'),'true');
   await page.locator('aside.assistant [data-action="toggle-ai"],aside.assistant [data-action="toggle-chat"]').first().click();
   await page.waitForFunction(()=>document.querySelector('.workspace')?.classList.contains('chat-hidden'));
   if(width===1600&&process.env.PANEL_CAPTURE){await mkdir(process.env.PANEL_CAPTURE,{recursive:true});await page.screenshot({path:path.join(process.env.PANEL_CAPTURE,`bot-${theme}-1600.png`)});}
   if(width<=1270){
    await page.locator('[data-action="toggle-left"]:visible').first().click();
    await page.locator('.sidebar.open').waitFor();
    const geometry=await page.evaluate(()=>{
     const side=document.querySelector('.sidebar'),main=document.querySelector('.main');
     const s=side.getBoundingClientRect(),m=main.getBoundingClientRect();
     return {classes:document.documentElement.className,left:s.left,right:s.right,mainLeft:m.left,mainWidth:m.width,paperVisible:getComputedStyle(document.querySelector('.paper-scroll')).visibility,position:getComputedStyle(side).position,top:s.top,barBottom:document.querySelector('.editing-bar').getBoundingClientRect().bottom};
    });
    assert.ok(geometry.right<=width+1&&geometry.left>=-1,JSON.stringify({width,geometry}));
    if(width>760){assert.equal(geometry.position,'relative',JSON.stringify({width,geometry}));assert.ok(geometry.right<=geometry.mainLeft+1,JSON.stringify({width,geometry}));assert.ok(geometry.mainWidth>=300);}
    else{assert.equal(geometry.paperVisible,'hidden');assert.ok(geometry.top>=geometry.barBottom-1,JSON.stringify({width,geometry}));}
    if(process.env.PANEL_CAPTURE){await mkdir(process.env.PANEL_CAPTURE,{recursive:true});await page.screenshot({path:path.join(process.env.PANEL_CAPTURE,`panels-${theme}-${width}.png`)});}
    await page.locator('.sidebar [data-action="collapse-outline"]').click();
    await page.waitForFunction(()=>!document.querySelector('.sidebar.open'));
   }
  }
  await page.setViewportSize({width:960,height:1000});
  await page.locator('[data-action="toggle-left"]:visible').first().click();await page.locator('.sidebar.open').waitFor();
  await page.setViewportSize({width:1440,height:1000});await bot.click();
  assert.equal(await page.locator('.sidebar.open').count(),1);
  await page.setViewportSize({width:960,height:1000});
  await page.waitForFunction(()=>!document.querySelector('.sidebar.open'));
  assert.equal(await page.locator('aside.assistant.open').count(),1);
  await page.locator('aside.assistant [data-action="toggle-ai"],aside.assistant [data-action="toggle-chat"]').first().click();
  await page.locator('[data-action="toggle-left"]:visible').first().click();await page.locator('.sidebar.open').waitFor();
  await page.setViewportSize({width:640,height:1000});
  await page.waitForFunction(()=>!document.querySelector('.sidebar.open'));
  assert.equal(await page.locator('.paper-scroll').isVisible(),true);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();}
});
