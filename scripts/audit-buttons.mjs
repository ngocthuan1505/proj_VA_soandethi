// Chạy kiểm thử nút trong kho tạm, không sử dụng khóa hay dữ liệu thật.
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const output=path.resolve('outputs/button-audit');await mkdir(output,{recursive:true});
const suites=['docs-controls','editor-tools','media-menu','ruler-toolbar','responsive-workspace','home-animation','teaching-matrix','server-ai',...(process.env.AUDIT_LEGACY?['selection','mvp','studio','curriculum','usability']:[])];
const results=[];let next=0;
async function worker(){while(next<suites.length){const suite=suites[next++],started=Date.now();let log='';const code=await new Promise(resolve=>{const child=spawn(process.execPath,[`tests/${suite}-browser.mjs`],{windowsHide:true,env:{...process.env,QA_OUTPUT:output},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);child.on('error',e=>{log+=e.message;resolve(-1);});child.on('close',resolve);});await writeFile(path.join(output,suite+'.log'),log);const result={suite,code,seconds:Math.round((Date.now()-started)/1000),checks:log.split('\n').filter(line=>line.startsWith('PASS'))};results.push(result);await writeFile(path.join(output,'results.json'),JSON.stringify(results,null,2));console.log(code===0?'PASS':'FAIL',suite,result.seconds+'s',result.checks.length+' checks');}}
await Promise.all([worker(),worker(),worker()]);
console.log('REPORT',path.join(output,'results.json'));process.exitCode=results.some(r=>r.code!==0)?1:0;
