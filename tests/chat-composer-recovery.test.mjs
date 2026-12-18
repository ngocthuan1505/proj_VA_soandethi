import { openWorkspaceAssistant } from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency, chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {blank,uid} from '../assets/ui/core.js';

test('Chrome: ô chat mở mẫu lệnh, chọn SGK và giữ hàng nút gọn', async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-composer-'));
  const {base, stop} = await startWorkspaceServer(data);
  let browser;
  try {
    const exam=blank('Toán');
    exam.questions=[{id:uid(),v:1,type:'mcq',stem:'Giá trị của $1+1$ bằng bao nhiêu?',options:['1','2','3','4'],answer:1,answerKnown:true,points:1,level:0,topic:'Số học',explanation:''}];
    exam.docs=[{id:uid(),name:'Nguồn kiểm thử',version:1,text:'Tài liệu kiểm thử để xác minh đồng bộ nguồn trong giao diện.',pages:[{number:1,text:'Tài liệu kiểm thử để xác minh đồng bộ nguồn trong giao diện.'}]}];
    exam.assistantSources=[];
    const saved=await fetch(base+'/api/kv',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({key:'state',value:{version:1,current:exam.id,exams:[exam],prefs:[]}})});
    assert.equal(saved.status,200);
    browser = await dependency('playwright-core').chromium.launch({headless:true, executablePath:chromePath()});
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    const errors=[];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base+'/#workspace');
    await openWorkspaceAssistant(page);
    const prompt=page.locator('.compose-bottom .prompt-library-trigger');
    await prompt.waitFor({state:'visible'});
    await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
    await page.locator('.bulk-solution-toolbar').waitFor();
    const alignment=await page.locator('.bulk-solution-toolbar').evaluate(bar=>{
      const a=bar.getBoundingClientRect(),p=document.querySelector('.paper').getBoundingClientRect();
      return {left:a.left,paperLeft:p.left,width:a.width,paperWidth:p.width};
    });
    assert.ok(Math.abs(alignment.left-alignment.paperLeft)<=2&&Math.abs(alignment.width-alignment.paperWidth)<=2,JSON.stringify(alignment));
    assert.equal(await page.locator('.q-quick-btn:is([data-action="select"],[data-action="quick-formula"],[data-action="duplicate-question"])').count(),0);
    assert.equal(await page.locator('.q-quick-btn[data-action="quick-table"] svg').innerHTML(),await page.locator('.editor-toolbar [data-action="studio-table"] svg').innerHTML());
    assert.equal(await page.locator('.q-quick-btn[data-action="quick-figure"] svg').count(),1);
    await page.locator('.document-outline-toggle').click();
    const source=page.locator('[data-note-source]').first();
    await page.locator('#chat-input').fill('Giữ yêu cầu đang nhập');
    await source.check();
    await page.waitForFunction(()=>document.querySelector('.compose-sources-summary')?.textContent==='1 nguồn đã chọn');
    assert.equal(await page.locator('[data-missing-source-hint]').count(),0);
    assert.equal(await page.locator('#chat-input').inputValue(),'Giữ yêu cầu đang nhập');
    assert.equal(await page.locator('.chat-compose .assistant-source-toggles').count(),0);
    await page.locator('.chat-compose [data-action="ask-source-consent"]').click();
    await page.locator('#dialog [data-action="confirm-source-consent"]').click();
    const granted=page.locator('.chat-compose details.source-permission-bar.is-granted');
    await granted.waitFor({state:'visible'});
    assert.equal(await granted.getAttribute('open'),null,'Sau khi cấp quyền phải tự thu gọn');
    assert.ok((await granted.boundingBox()).height<=36,'Trạng thái đã cấp quyền chỉ chiếm một dòng');
    assert.equal(await granted.locator('[data-action="revoke-source-consent"]').isVisible(),false);
    await granted.locator('summary').click();
    await granted.locator('[data-action="revoke-source-consent"]').click();
    await page.locator('.chat-compose .source-permission-bar.is-pending').waitFor();
    assert.equal(await page.locator('#chat-input').inputValue(),'Giữ yêu cầu đang nhập');
    if(process.env.EXAMAKER_CAPTURE_UI){
      for(const theme of ['dark','light']){
        await page.evaluate(async value=>(await import('/assets/responsive-shell.js')).setTheme(value),theme);
        if(theme==='dark') await page.screenshot({path:path.join(os.tmpdir(),`examaker-unslop-${theme}.png`)});
      }
    }
    await source.uncheck();
    await page.waitForFunction(()=>document.querySelector('.compose-sources-summary')?.textContent==='0 nguồn đã chọn');
    assert.equal(await page.locator('#workbench-quick-chips').isVisible(),false);
    assert.equal(await page.locator('#workbench-quick-chips button').count(),0);
    assert.equal(await prompt.locator('span').isVisible(),true);
    assert.equal(await page.locator('.compose-box .assistant-source-toggles').count(),0);
    await prompt.click();
    await page.locator('#prompt-library-drawer').waitFor({state:'visible'});
    assert.equal(await prompt.getAttribute('aria-expanded'),'true');
    await page.locator('#prompt-library-drawer [data-action="toggle-prompt-library"]').click();
    await page.locator('.compose-lesson-picker').click();
    await page.locator('#dialog[open]').waitFor();
    assert.match(await page.locator('#dialog').innerText(),/SGK/);
    await page.locator('#dialog [data-action="close"]').first().click();
    for(const width of [1440,1280,390]){
      await page.setViewportSize({width,height:900});
      if(!await prompt.isVisible()) await page.locator('.ux-view-tabs [data-action="toggle-ai"]').click();
      await prompt.waitFor({state:'visible'});
      const bounds=await page.locator('.compose-bottom').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,layout:getComputedStyle(el).display}));
      assert.ok(bounds.scroll<=bounds.width+1,JSON.stringify(bounds));
      const tops=await page.locator('.compose-bottom').evaluate(el=>[...el.children].filter(n=>n.getBoundingClientRect().width>0).map(n=>{const r=n.getBoundingClientRect();return Math.round(r.top+r.height/2);}));
      if(bounds.layout!=='grid') assert.ok(Math.max(...tops)-Math.min(...tops)<=3,JSON.stringify(tops));
      const promptFit=await prompt.evaluate(el=>{
        const span=el.querySelector('span'),r=span.getBoundingClientRect(),b=el.getBoundingClientRect();
        return r.left>=b.left && r.right<=b.right && r.top>=b.top && r.bottom<=b.bottom && span.scrollWidth<=span.clientWidth;
      });
      assert.ok(promptFit,'Nhãn Mẫu lệnh phải nằm trọn trong nút');
      const textFit=await page.locator('#chat-time-preset').evaluate(el=>{
        const style=getComputedStyle(el),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
        ctx.font=style.font;
        if(style.appearance!=='none') throw Error('Native arrow still reserves text space');
        return [...el.options].map(o=>({label:o.text,width:ctx.measureText(o.text).width,available:el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)}));
      });
      assert.ok(textFit.every(item=>item.width<=item.available),JSON.stringify(textFit));
    }
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    await stop();
    await fs.rm(data,{recursive:true,force:true});
  }
});
