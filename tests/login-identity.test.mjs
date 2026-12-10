import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {dependency,chromePath} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

test('Chrome: form nhận dạng username/email, gửi định danh chuẩn và thông báo đúng loại',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'examaker-login-identity-'));
 const {base,stop}=await startWorkspaceServer(dir);let browser;
 try{
  browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page=await browser.newPage({viewport:{width:480,height:900}}),errors=[],submitted=[];
  page.on('pageerror',e=>errors.push(e.message));
  const root=new URL('../',import.meta.url);
  await page.route('**/login-ui',async route=>route.fulfill({contentType:'text/html',body:await fs.readFile(new URL('assets/team-login.html',root),'utf8')}));
  await page.route('**/assets/team-login.js',async route=>route.fulfill({contentType:'text/javascript',body:await fs.readFile(new URL('assets/team-login.js',root),'utf8')}));
  await page.route('**/api/account/login',async route=>{
   const value=route.request().postDataJSON().email;submitted.push(value);
   await route.fulfill({status:401,json:{error:(value.includes('@')?'Email':'Tên tài khoản')+' hoặc mật khẩu chưa đúng.'}});
  });
  await page.goto(base+'/login-ui');
  const input=page.locator('[name="email"]'),submit=page.locator('#team-login [type="submit"]');
  await page.locator('[name="password"]').fill('mat-khau-chi-dung-test');
  await input.fill(' Dev_ ');
  assert.equal(await page.locator('[data-login-identity-label]').innerText(),'Tên tài khoản');
  await submit.click();
  await page.waitForFunction(()=>document.querySelector('#login-feedback').textContent.includes('Tên tài khoản hoặc mật khẩu'));
  assert.deepEqual(submitted,['dev_']);
  await input.fill(' User@Example.Test ');
  assert.equal(await page.locator('#login-feedback').innerText(),'');
  assert.equal(await page.locator('[data-login-identity-label]').innerText(),'Email');
  await submit.click();
  await page.waitForFunction(()=>document.querySelector('#login-feedback').textContent.includes('Email hoặc mật khẩu'));
  assert.deepEqual(submitted,['dev_','user@example.test']);
  await input.fill('name@domain');await submit.click();
  assert.equal(await page.locator('#login-feedback').innerText(),'Nhập email hợp lệ.');
  assert.equal(submitted.length,2);
  await input.fill('bad name');await submit.click();
  assert.match(await page.locator('#login-feedback').innerText(),/Tên tài khoản cần từ 3 đến 100 ký tự/);
  assert.equal(submitted.length,2);
  await input.fill('');
  assert.equal(await page.locator('[data-login-identity-label]').innerText(),'Tài khoản hoặc email');
  await page.locator('[data-mode="register"]').click();
  assert.equal(await input.getAttribute('type'),'email');
  assert.equal(await page.locator('[data-login-identity-label]').innerText(),'Email');
  assert.match(await page.locator('#login-identity-hint').innerText(),/khớp với lời mời/);
  await page.locator('[data-mode="login"]').click();
  assert.equal(await input.getAttribute('type'),'text');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await stop();await fs.rm(dir,{recursive:true,force:true});}
});
