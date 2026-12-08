import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'mach-teaching-'));
const port=44000+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
const server=spawn('uv',['run','--project','backend','--frozen','--no-dev','--python','3.12','python','-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(15000);await page.goto(base+'/#home');
 await page.locator('header.top [data-action="library"]').dispatchEvent('click');
 await page.locator('.wb-exam-preview').first().waitFor();
 assert.ok(await page.locator('.wb-exam-paper section').count()>0);
 assert.equal(await page.locator('#dialog [data-action="backup"]').isVisible(),false);
 await page.locator('#dialog .wb-library-backup summary').click();
 assert.equal(await page.locator('#dialog [data-action="backup"]').isVisible(),true);
 await page.locator('#dialog .wb-library-backup summary').click();
 await page.locator('[data-library-view="list"]').click();
 assert.equal(await page.locator('.wb-library').getAttribute('data-view'),'list');
 assert.equal(await page.locator('.wb-exam-preview').first().isVisible(),false);
 assert.equal(await page.locator('.wb-list-heading').count(),1);
 await page.locator('[data-library-view="grid"]').click();
 assert.equal(await page.locator('.wb-exam-preview').first().isVisible(),true);
 await page.screenshot({path:path.join(data,'exam-library.png')});
 const title=await page.locator('.wb-library-info>b').first().innerText();
 await page.locator('#library-filter').fill('khongcotendenaonhuvay');await page.locator('#library-filter').dispatchEvent('input');await page.waitForTimeout(500);assert.equal(await page.locator('.wb-library-card').count(),0);
 await page.locator('#library-filter').fill('');await page.locator('.wb-library-card').first().waitFor();
 await page.locator('.wb-exam-preview').first().click();await page.locator('.paper').waitFor();
 assert.deepEqual(errors,[]);console.log('PASS bản xem trước, lọc và mở đề; ảnh '+data);
}finally{await browser?.close();server.kill();}
