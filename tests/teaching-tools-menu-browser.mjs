import assert from 'node:assert/strict';
import {startWorkspaceServer} from './qa-workspace-server.mjs';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
const data=await mkdtemp(path.join(os.tmpdir(),'mach-teaching-'));
const {base, stop} = await startWorkspaceServer(data);
let browser;
try {
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(15000);
 await page.goto(base+'/#home');await page.locator('.teaching-nav summary').click();
 const menuActions=()=>page.locator('.teaching-nav-menu button:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.action).sort());
 const homeActions=await menuActions();
 assert.ok(homeActions.includes('design-teaching-tools'));
 await page.screenshot({path:path.join(data,'teaching-menu.png')});
 await page.locator('.teaching-nav-menu [data-action="design-teaching-tools"]').click();
 assert.equal(await page.locator('.teaching-nav > summary').evaluate(n=>n.classList.contains('rail-active')),true,'UI03: Mở rộng phải giữ trạng thái rail-active ở màn Ma trận');
 await page.locator('.teaching-nav summary').click();
 assert.ok((await menuActions()).includes('design-teaching-tools'));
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
 assert.deepEqual(errors,[]);console.log('PASS menu công cụ theo ngữ cảnh, mở ma trận, hủy/xác nhận xóa, tải lại; ảnh '+data);
 await page.goto(base+'/?view=workspace');
 await page.locator('.paper-scroll .paper').waitFor();
 assert.equal(await page.locator('.teaching-nav > summary').evaluate(n=>n.classList.contains('rail-active')),false,'UI03: Bàn soạn không gắn rail-active vào Mở rộng');
 assert.equal(await page.locator('.design-rail button[data-action="design-workspace"]').evaluate(n=>n.classList.contains('rail-active')),true);
 await page.locator('.teaching-nav summary').click();
 const workspaceActions=await menuActions();
 assert.deepEqual({home:homeActions,workspace:workspaceActions},{
  home:['design-teaching-tools'],
  workspace:['design-teaching-tools','exam-analytics'],
 },'UI03: Trang chủ có 1 mục (Ma trận & đặc tả) và Bàn soạn có 2 mục (Ma trận & đặc tả, Phân tích); không còn Phòng thi');
} finally {
  try { await browser?.close(); } finally { stop(); }
}
