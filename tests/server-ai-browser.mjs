import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency,chromePath} from '../runtime.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const data=await mkdtemp(path.join(os.tmpdir(),'mach-server-ai-'));
const port=45000+Math.floor(Math.random()*900),base=`http://127.0.0.1:${port}`;
const server=spawn(path.join(root,'backend','.venv','Scripts','python.exe'),['-m','uvicorn','mach_backend.local_workspace:app','--app-dir','backend/src','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,MACH_DATA_DIR:data,MACH_SECRETS_FILE:path.join(data,'absent.env'),AI_GATEWAY_API_KEY:''},stdio:'ignore',windowsHide:true});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/status')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
 const page=await browser.newPage({viewport:{width:1280,height:1050}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
 let admin=true,hasKey=false,saved=null,tested=false;
 const config=()=>({localPoC:true,routes:{generate:'ollama',patch:'ollama',check:'ollama'},ollama:{model:'qwen2.5:3b',checkModel:'qwen2.5:3b'},gemini:{models:[]},fixedRouter:{enabled:true},deepseek:{url:'https://api.deepseek.com/v1',hasKey,model:'deepseek-v4-pro',reasonerModel:'deepseek-v4-pro'},persistence:{available:true},saveLocally:false});
 await page.route('**/api/status',route=>route.fulfill({json:{matrixPython:true,matrixAgent:true,localPoC:true,managedAi:true,admin,config:config(),model:'qwen2.5:3b'}}));
 await page.route('**/api/config',route=>{if(route.request().method()==='POST'){saved=route.request().postDataJSON();hasKey=true;}return route.fulfill({json:config()});});
 await page.route('**/api/providers/deepseek/test',route=>{tested=true;assert.equal(route.request().postDataJSON().testChat,true);return route.fulfill({json:{ok:true}});});
 await page.goto(base+'/#home');
 await page.locator('[data-action="design-workspace"]').first().click();
 const openSettings=async()=>{
  if(!await page.locator('[data-ux-action="options"]').isVisible())await page.locator('[data-action="toggle-ai"]').first().click();
  await page.locator('[data-ux-action="options"]').click();
  await page.locator('[data-action="connections"]').click();
  await page.locator('.server-ai-panel').waitFor();
 };
 try{await openSettings();}catch(error){console.log('UI ERRORS',errors);await page.screenshot({path:path.join(data,'failed.png'),fullPage:true});console.log('Ảnh lỗi: '+path.join(data,'failed.png'));throw error;}
 await page.getByText('Máy chủ chưa có kết nối API',{exact:true}).waitFor();
 await page.locator('#server-ai-form [name=key]').fill('sk-fake-browser-key');
 await page.locator('#server-ai-form [type=submit]').click();
 await page.getByText('Đã lưu. Bấm Kiểm tra kết nối để xác nhận dịch vụ phản hồi.',{exact:true}).waitFor();
 assert.equal(saved.deepseek.model,'deepseek-v4-pro');
 assert.equal(saved.deepseek.crossModel,'');
 assert.equal(await page.locator('#server-ai-form [name=key]').inputValue(),'');
 await page.locator('[data-server-ai-test]').click();
 await page.getByText('Kết nối thành công. Dịch vụ AI đã phản hồi yêu cầu thử.',{exact:true}).waitFor();
 assert(tested);
 await page.screenshot({path:path.join(data,'ai-admin.png'),fullPage:true});
 admin=false;
 await page.reload();
 await openSettings();
 assert.equal(await page.locator('#server-ai-form').count(),0);
 assert.equal(await page.locator('.server-ai-panel input[type=password]').count(),0);
 await page.getByText('Đã có cấu hình AI trên máy chủ',{exact:true}).waitFor();
 assert(!(await page.locator('.server-ai-panel').innerText()).includes('sk-fake-browser-key'));
 await page.screenshot({path:path.join(data,'ai-member.png'),fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS: form quản trị, lưu một lần, thử model và trạng thái chỉ đọc cho thành viên. API giả, không gọi AI thật. Ảnh: '+data);
}finally{await browser?.close();server.kill();}
