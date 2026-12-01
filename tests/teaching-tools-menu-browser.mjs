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
 page.setDefaultTimeout(15000);
 await page.goto(base+'/#home');await page.locator('.teaching-nav summary').click();
 assert.equal(await page.locator('.teaching-nav-menu button').count(),2);
 await page.screenshot({path:path.join(data,'teaching-menu.png')});
 await page.locator('.teaching-nav-menu [data-action="design-teaching-tools"]').click();
 await page.locator('.teaching-nav summary').click();
 assert.equal(await page.locator('.teaching-nav-menu button').count(),2);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.teaching-nav').evaluate(n=>n.open),false);
 assert.equal(await page.locator('.tm-library-page [data-action="exam-rooms"]').count(),0);
 await page.locator('[data-action="tm-new"]').click();await page.locator('.tm-table').waitFor();
 await page.locator('.tm-header-tag[data-action="tm-back"]').click();
 assert.equal(await page.locator('[data-action="tm-delete"]').count(),1);
 const cardBounds=await page.locator('.tm-card-wrap').boundingBox(),deleteBounds=await page.locator('.tm-delete').boundingBox();
 assert.ok(deleteBounds.y<cardBounds.y+15&&deleteBounds.x>cardBounds.x+cardBounds.width-55);
 assert.equal(await page.locator('.tm-delete svg').count(),1);
 await page.screenshot({path:path.join(data,'matrix-trash.png')});
 page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-action="tm-delete"]').click();assert.equal(await page.locator('.tm-card').count(),1);
 page.once('dialog',dialog=>dialog.accept());await page.locator('[data-action="tm-delete"]').click();await page.locator('.tm-empty').waitFor();
 await page.reload();await page.locator('.tm-empty').waitFor();assert.equal(await page.locator('.tm-card').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS menu 2 mục, mở ma trận, hủy/xác nhận xóa, tải lại; ảnh '+data);
}finally{await browser?.close();server.kill();}
