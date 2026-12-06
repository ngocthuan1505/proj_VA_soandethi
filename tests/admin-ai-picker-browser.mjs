import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-history-'));
const port=47000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));

 await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();await page.waitForLoadState('networkidle');
 await page.evaluate(()=>{const b=document.createElement('button');b.dataset.action='connections';document.body.append(b);b.click();b.remove();});
 const form=page.locator('#server-ai-form');await form.waitFor();
 for(const id of ['agy','deepseek','gemini','ollama'])await form.locator(`[name=enabled][value="${id}"]`).uncheck();
 await form.locator('[name=enabled][value="agy"]').check();
 assert.equal(await form.locator('[data-provider-fields="gemini"]').isVisible(),false);
 assert.equal(await form.locator('[data-provider-fields="deepseek"]').isVisible(),false);
 await form.locator('[type=submit]').click();
 await form.locator('[role=status]').filter({hasText:'Đã lưu'}).waitFor();
 const config=await page.evaluate(async()=>(await(await fetch('/api/config')).json()));
 assert.deepEqual(config.enabledProviders,['agy']);
 await form.locator('[name=enabled][value="gemini"]').check();
 assert.equal(await form.locator('[data-provider-fields="gemini"]').isVisible(),true);
 assert.equal(await form.locator('[name=g-model] option').count()>0,true);
 await page.screenshot({path:path.join(data,'admin-ai-picker.png')});
 assert.deepEqual(errors,[]);console.log('PASS: lưu riêng AGY không nhập API; bật thêm Gemini mở form và chọn model. Ảnh '+data);
}finally{await browser?.close();server.kill();}
