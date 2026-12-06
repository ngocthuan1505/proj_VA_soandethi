import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'examaker-hover-menu-'));
const port=48000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend/.venv/Scripts/python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<150;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.setDefaultTimeout(10000);await page.goto(base+'/#workspace');await page.locator('.paper').waitFor();
 await page.setViewportSize({width:1920,height:1000});
 await page.locator('.stem-editor .tiptap').first().click();
 const font=page.locator('#doc-font');
 const active=await page.evaluate(()=>document.activeElement.className);
 await font.hover();
 await page.locator('.app-select-menu').waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>document.activeElement.className),active,'Hover không lấy focus khỏi editor');
 await page.locator('.app-select-menu [role="option"]').filter({hasText:'Arial'}).first().hover();
 await page.waitForTimeout(400);
 assert.equal(await page.locator('.app-select-menu').isVisible(),true,'Giữ menu khi chuột đi vào danh sách');
 await page.mouse.move(960,500);await page.waitForTimeout(450);
 assert.equal(await page.locator('.app-select-menu').count(),0);
 await font.hover();await page.locator('.app-select-menu').waitFor();
 await page.locator('.app-select-menu [role="option"]').filter({hasText:'Arial'}).first().click();
 assert.equal(await font.inputValue(),'Arial');
 await page.locator('[data-menu="insert"]').first().hover();
 await page.locator('.document-menu').waitFor();
 await page.locator('.document-menu [data-action="studio-table"]').hover();
 await page.locator('.table-picker').waitFor();
 await page.locator('.table-grid button').first().hover();
 assert.equal(await page.locator('.table-picker').isVisible(),true);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.floating-panel').count(),0);
 await font.focus();await page.keyboard.press('ArrowDown');
 await page.locator('.app-select-menu').waitFor();
 await page.keyboard.press('Escape');assert.equal(await page.locator('.app-select-menu').count(),0);
 await page.mouse.move(960,500);await page.waitForTimeout(400);
 await font.dispatchEvent('pointerover',{pointerType:'touch'});await page.waitForTimeout(250);
 assert.equal(await page.locator('.app-select-menu').count(),0,'Chạm không tự mở bằng hover');
 console.log('PASS hover phông chữ/menu Chèn/menu Bảng, đi vào danh sách, đóng khi rời/Escape, giữ focus, chọn giá trị, bàn phím và bỏ hover touch. '+data);
}finally{await browser?.close();server.kill();}

