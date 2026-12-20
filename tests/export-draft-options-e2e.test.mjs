import {openExportWithPreflight} from './export-controls.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromePath,dependency} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const python=process.env.QA_PYTHON||path.join(root,process.platform==='win32'?'backend/.venv/Scripts/python.exe':'backend/.venv/bin/python');

function extractPdfText(pdfPath){
 const script=`
import json, sys
from pypdf import PdfReader
reader = PdfReader(sys.argv[1])
print(json.dumps({
 "pages": len(reader.pages),
 "text": "\\n".join((p.extract_text() or "") for p in reader.pages)
}, ensure_ascii=False))
`;
 const res=spawnSync(python,['-X','utf8','-c',script,pdfPath],{cwd:root,encoding:'utf8',windowsHide:true});
 assert.equal(res.status,0,`pypdf đọc PDF thất bại: ${res.stderr||res.stdout}`);
 return JSON.parse(res.stdout.trim());
}

async function readDocxXmlMap(docxPath){
 const JSZip=await dependency('jszip');
 const buf=await fs.readFile(docxPath);
 const zip=await JSZip.loadAsync(buf);
 const entries={};
 for(const name of Object.keys(zip.files)){
  if(name.endsWith('.xml')||name.endsWith('.rels')){
   entries[name]=await zip.files[name].async('string');
  }
 }
 entries.__allNames=Object.keys(zip.files);
 return entries;
}

async function captureDownloadedFile(page,downloadDir,triggerLocator,fileTag){
 const [download]=await Promise.all([
  page.waitForEvent('download',{timeout:30_000}),
  triggerLocator.click(),
 ]);
 const suggested=download.suggestedFilename()||`${fileTag}.bin`;
 const target=path.join(downloadDir,`${fileTag}-${suggested}`);
 await download.saveAs(target);
 const stat=await fs.stat(target);
 assert.ok(stat.size>100,`Tệp tải về ${target} phải có kích thước > 100B`);
 return {filePath:target,suggested,urlPath:suggested};
}

function buildSeedState(){
 const exam=blank('Toán');
 exam.id='exam-dot3-e2e';
 exam.title='Đề kiểm tra thử Đợt 3';
 exam.subject='Toán';
 exam.grade='12';
 exam.minutes=45;
 exam.workflowStatus='draft';
 exam.approvalStatus='draft';
 exam.department='SỞ GD&ĐT CŨ';
 exam.school='THPT MẪU CŨ';
 exam.questions=[
  {
   id:'q-d3-1',
   v:1,
   type:'mcq',
   topic:'Hình học không gian',
   choiceGroup:'Tự chọn A',
   level:1,
   points:5,
   stem:'Tam giác vuông có hai cạnh góc vuông bằng 3 và 4. Cạnh huyền bằng bao nhiêu?',
   options:['5','6','7','8'],
   answer:0,
   answerKnown:true,
   explanation:'Phương pháp: Dùng định lí Pytago để tính cạnh huyền.',
   explanationDoc:{
    type:'doc',
    content:[{
     type:'paragraph',
     content:[
      {type:'text',text:'Phương pháp:',marks:[{type:'bold'}]},
      {type:'text',text:' Dùng '},
      {type:'text',text:'định lí Pytago',marks:[{type:'italic'}]},
      {type:'text',text:' để tính cạnh huyền.'},
     ],
    }],
   },
   solutionSteps:[
    'Bước 1: Nêu **định lí Pytago** $c = \\sqrt{a^2 + b^2}$.',
    'Bước 2: Thay số được $\\sqrt{3^2 + 4^2} = 5$.',
   ],
   approvalStatus:'pending',
  },
  {
   id:'q-d3-2',
   v:1,
   type:'mcq',
   topic:'Đại số tổ hợp',
   choiceGroup:'Tự chọn B',
   level:0,
   points:5,
   stem:'Giá trị của $2^3 + 1$ là:',
   options:['9','7','8','6'],
   answer:null,
   answerKnown:false,
   explanation:'**Tính nhanh:** Dùng *lũy thừa* để tính: $2^3 + 1 = 8 + 1 = 9$.',
   solutionSteps:[
    'Bước 1: Tính $2^3 = 8$.',
    'Bước 2: Cộng thêm $1$ được $9$.',
   ],
   approvalStatus:'pending',
  },
 ];
 return {version:1,current:exam.id,exams:[exam],trash:[],prefs:[]};
}

test('Đợt 3 & Đợt 5 E2E Chrome + FastAPI: Tuỳ chọn xuất, giữ qua bản nháp, showPageNumbers Word, WebP & fontSize validation',async()=>{
 const tempDir=await fs.mkdtemp(path.join(os.tmpdir(),'mach-dot3-e2e-'));
 const downloadDir=path.join(tempDir,'downloads');
 await fs.mkdir(downloadDir,{recursive:true});

 const server=await startWorkspaceServer(tempDir,{ignoreSeedOverride:true});
 const {base,stop}=server;
 let browser;
 try{
  const seed=buildSeedState();
  const putRes=await fetch(`${base}/api/kv`,{
   method:'PUT',
   headers:{Origin:base,'Content-Type':'application/json'},
   body:JSON.stringify({key:'state',value:seed}),
  });
  assert.equal(putRes.status,200);

  const {chromium}=await dependency('playwright-core');
  browser=await chromium.launch({headless:true,executablePath:chromePath()});
  const context=await browser.newContext({viewport:{width:1366,height:860},acceptDownloads:true});
  const page=await context.newPage();

  const consoleErrors=[];
  const pageErrors=[];
  page.on('console',msg=>{
   if(msg.type()==='error')consoleErrors.push(msg.text());
  });
  page.on('pageerror',err=>pageErrors.push(err.message));

  await page.goto(`${base}/?view=workspace`,{waitUntil:'domcontentloaded'});
  await page.locator('.paper .question').first().waitFor({state:'visible',timeout:15_000});

  // 1. Tạo tệp WebP hợp lệ và tệp WebP hỏng trên ổ đĩa tạm
  const validWebpBytes=await page.evaluate(()=>new Promise((resolve,reject)=>{
   const canvas=document.createElement('canvas');
   canvas.width=32;
   canvas.height=32;
   const ctx=canvas.getContext('2d');
   ctx.fillStyle='#1d4ed8';
   ctx.fillRect(0,0,32,32);
   canvas.toBlob(async blob=>{
    if(!blob)return reject(new Error('Không tạo được WebP trong Chrome'));
    resolve(Array.from(new Uint8Array(await blob.arrayBuffer())));
   },'image/webp');
  }));
  const validWebpPath=path.join(tempDir,'watermark-valid.webp');
  const corruptWebpPath=path.join(tempDir,'watermark-corrupt.webp');
  await fs.writeFile(validWebpPath,Buffer.from(validWebpBytes));
  await fs.writeFile(corruptWebpPath,Buffer.from('RIFF\x14\x00\x00\x00WEBPVP8 \x08\x00\x00\x00broken!!'));

  // 2. Mở modal Xuất, kiểm tra Preflight Đợt 5 & data-choice-group
  // Giao diện ẩn bảng kiểm, kiểm dữ liệu ước tính trực tiếp từ FastAPI.
  const report = await openExportWithPreflight(page);
  const estimate = report.pageBreakAlignment;
  assert.ok(estimate.paperLabel);
  const pages = estimate.estimatedPageCount ?? estimate.estimatedA4PageCount;
  assert.ok(Number.isInteger(pages) && pages > 0, JSON.stringify(estimate));
  assert.equal(await page.locator('#export-preflight-panel').getAttribute('aria-hidden'), 'true');

  const choiceGroups=await page.locator('#export-variants input[data-choice-group]').evaluateAll(
   els=>els.map(el=>el.dataset.choiceGroup),
  );
  assert.deepEqual(choiceGroups,['Tự chọn A','Tự chọn B']);

  // 3. Điền đầy đủ tuỳ chọn Xuất & thử đi qua hộp "Vẫn tải bản nháp" -> "Quay lại phần xuất"
  await page.locator('#export-exam-preset').selectOption('school_periodic');
  await page.locator('#export-header-disclosure:not([open]) summary').click();
  await page.locator('#export-class-label').fill('Lớp 12A1 · Thi thử');
  await page.locator('#export-header-department').fill('SỞ GD&ĐT HẢI PHÒNG');
  await page.locator('#export-header-school').fill('THPT CHUYÊN TRẦN PHÚ');
  await page.locator('#export-header-team').fill('TỔ TOÁN TIN');
  await page.locator('#export-exam-period').fill('KIỂM TRA CUỐI KỲ I');
  await page.locator('#export-academic-year').fill('2025 - 2026');
  await page.locator('#export-exam-code').fill('204');
  await page.locator('#export-show-score-box').check();
  await page.locator('#export-show-signature').check();
  await page.locator('#export-print-disclosure summary').click();
  await page.locator('#export-official-header').check();
  await page.locator('#export-show-page-numbers').uncheck();
  await page.locator('#export-solution-mode').selectOption('short');

  // Bấm xuất PDF GV -> hộp xác nhận bản nháp
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="pdf"]').click();
  const draftConfirmBtn=page.locator('#dialog [data-action="export-file"][data-confirmed="true"]');
  await draftConfirmBtn.waitFor({state:'visible',timeout:10_000});
  assert.match(await draftConfirmBtn.textContent(),/Vẫn tải bản nháp/);
  assert.equal(await draftConfirmBtn.getAttribute('data-department'),'SỞ GD&ĐT HẢI PHÒNG');
  assert.equal(await draftConfirmBtn.getAttribute('data-school'),'THPT CHUYÊN TRẦN PHÚ');
  assert.equal(await draftConfirmBtn.getAttribute('data-teacher-team'),'TỔ TOÁN TIN');
  assert.equal(await draftConfirmBtn.getAttribute('data-exam-period'),'KIỂM TRA CUỐI KỲ I');
  assert.equal(await draftConfirmBtn.getAttribute('data-academic-year'),'2025 - 2026');
  assert.equal(await draftConfirmBtn.getAttribute('data-exam-code'),'204');
  assert.equal(await draftConfirmBtn.getAttribute('data-class-label'),'Lớp 12A1 · Thi thử');
  assert.equal(await draftConfirmBtn.getAttribute('data-official-header'),'true');
  assert.equal(await draftConfirmBtn.getAttribute('data-solution-mode'),'short');
  assert.equal(await draftConfirmBtn.getAttribute('data-show-page-numbers'),'false');

  // Quay lại phần xuất -> xác nhận mọi ô & checkbox/select vẫn giữ nguyên
  await page.locator('#dialog [data-action="export"]').click();
  await page.locator('#export-header-school').waitFor({state:'visible',timeout:10_000});
  assert.equal(await page.locator('#export-class-label').inputValue(),'Lớp 12A1 · Thi thử');
  assert.equal(await page.locator('#export-header-department').inputValue(),'SỞ GD&ĐT HẢI PHÒNG');
  assert.equal(await page.locator('#export-header-school').inputValue(),'THPT CHUYÊN TRẦN PHÚ');
  assert.equal(await page.locator('#export-header-team').inputValue(),'TỔ TOÁN TIN');
  assert.equal(await page.locator('#export-exam-period').inputValue(),'KIỂM TRA CUỐI KỲ I');
  assert.equal(await page.locator('#export-academic-year').inputValue(),'2025 - 2026');
  assert.equal(await page.locator('#export-exam-code').inputValue(),'204');
  assert.equal(await page.locator('#export-official-header').isChecked(),true);
  assert.equal(await page.locator('#export-show-page-numbers').isChecked(),false);
  assert.equal(await page.locator('#export-solution-mode').inputValue(),'short');

  // 4. Xuất PDF Giáo viên qua "Vẫn tải bản nháp" -> kiểm PDF thật qua pypdf
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="pdf"]').click();
  await draftConfirmBtn.waitFor({state:'visible',timeout:10_000});
  await draftConfirmBtn.click();
  const pdfLink=page.locator('#dialog .saved-export-link');
  await pdfLink.waitFor({state:'visible',timeout:60_000});
  const teacherPdf=await captureDownloadedFile(page,downloadDir,pdfLink,'teacher-official-on');
  const parsedPdf=extractPdfText(teacherPdf.filePath);
  assert.ok(parsedPdf.pages>=1,'PDF giáo viên phải có >= 1 trang');
  assert.match(parsedPdf.text,/THPT CHUYÊN TRẦN PHÚ/);
  assert.match(parsedPdf.text,/SỞ GD&ĐT HẢI PHÒNG/);
  assert.match(parsedPdf.text,/TỔ TOÁN TIN/);
  assert.match(parsedPdf.text,/KIỂM TRA CUỐI KỲ I/);
  assert.match(parsedPdf.text,/NĂM HỌC 2025 - 2026/);
  assert.match(parsedPdf.text,/Mã đề 204/);
  assert.match(teacherPdf.suggested,/Lop_12A1/);
  assert.match(parsedPdf.text,/Phương pháp:/);
  assert.match(parsedPdf.text,/định lí Pytago/);
  assert.ok(!parsedPdf.text.includes('**Phương pháp:**'),'PDF GV không được lộ Markdown ** thô');
  assert.ok(!parsedPdf.text.includes('*định lí Pytago*'),'PDF GV không được lộ Markdown * thô');

  // 5. Kiểm tra HTML GV (có <strong>/<em> & tên trường) và HTML HS (sạch 100%, tắt officialHeader)
  await page.locator('#dialog [data-action="export"]').click();
  await page.locator('#export-header-school').waitFor({state:'visible',timeout:10_000});
  await page.locator('#dialog .is-teacher .export-extra-formats summary').click();
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="html"]').click();
  await draftConfirmBtn.waitFor({state:'visible',timeout:10_000});
  await draftConfirmBtn.click();
  const teacherHtmlHref=await page.locator('#dialog .saved-export-link').getAttribute('href');
  const teacherHtml=await page.evaluate(async href=>fetch(href).then(r=>r.text()),teacherHtmlHref);
  assert.ok(teacherHtml.includes('THPT CHUYÊN TRẦN PHÚ'),'HTML GV giữ tên trường mới nhập');
  assert.match(teacherHtml,/<strong>Phương pháp:<\/strong>/);
  assert.match(teacherHtml,/<em>định lí Pytago<\/em>/);
  assert.ok(!teacherHtml.includes('**Phương pháp:**'),'HTML GV không được lộ ** thô');

  // Tắt officialHeader + xóa rỗng classLabel + xuất HTML Học sinh qua "Vẫn tải bản nháp"
  await page.locator('#dialog [data-action="export"]').click();
  await page.locator('#export-class-label').waitFor({state:'visible',timeout:10_000});
  await page.locator('#export-class-label').fill('');
  if(!(await page.locator('#export-print-disclosure').evaluate(el=>el.open))){
   await page.locator('#export-print-disclosure summary').click();
  }
  await page.locator('#export-official-header').uncheck();
  await page.locator('#dialog .is-student .export-extra-formats summary').click();
  await page.locator('#dialog [data-action="export-file"][data-teacher="false"][data-format="html"]').click();
  await draftConfirmBtn.waitFor({state:'visible',timeout:10_000});
  assert.equal(await draftConfirmBtn.getAttribute('data-official-header'),'false');
  assert.equal(await draftConfirmBtn.getAttribute('data-class-label'),'');
  await draftConfirmBtn.click();
  const studentHtmlHref=await page.locator('#dialog .saved-export-link').getAttribute('href');
  const studentHtml=await page.evaluate(async href=>fetch(href).then(r=>r.text()),studentHtmlHref);
  assert.ok(!studentHtml.includes('SỞ GD&ĐT HẢI PHÒNG'),'Tắt officialHeader phải ẩn Sở GD ở bản xuất');
  assert.ok(!studentHtml.includes('THPT CHUYÊN TRẦN PHÚ'),'Tắt officialHeader phải ẩn Trường ở bản xuất');
  assert.ok(!studentHtml.includes('định lí Pytago'),'Bản học sinh tuyệt đối không lộ lời giải');
  assert.ok(!studentHtml.includes('Phương pháp'),'Bản học sinh tuyệt đối không lộ hướng dẫn giải');

  // Kiểm lại classLabel đã rỗng (không dính lại giá trị cũ)
  await page.locator('#dialog [data-action="export"]').click();
  await page.locator('#export-class-label').waitFor({state:'visible',timeout:10_000});
  assert.equal(await page.locator('#export-class-label').inputValue(),'');

  // 6. Kiểm tra showPageNumbers tắt -> DOCX footer KHÔNG có PAGE/NUMPAGES (qua bản nháp)
  if(!(await page.locator('#export-print-disclosure').evaluate(el=>el.open))){
   await page.locator('#export-print-disclosure summary').click();
  }
  await page.locator('#export-show-page-numbers').uncheck();
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="docx"]').click();
  await draftConfirmBtn.waitFor({state:'visible',timeout:10_000});
  assert.equal(await draftConfirmBtn.getAttribute('data-show-page-numbers'),'false');
  await draftConfirmBtn.click();
  const docxLinkNoNum=page.locator('#dialog .saved-export-link');
  await docxLinkNoNum.waitFor({state:'visible',timeout:60_000});
  const docxNoNum=await captureDownloadedFile(page,downloadDir,docxLinkNoNum,'docx-no-page-num');
  const xmlNoNum=await readDocxXmlMap(docxNoNum.filePath);
  const footersNoNum=Object.entries(xmlNoNum).filter(([k])=>/^word\/footer\d*\.xml$/.test(k)).map(([,v])=>v).join('\n');
  assert.ok(!/\bPAGE\b/.test(footersNoNum)&&!/\bNUMPAGES\b/.test(footersNoNum),'Tắt showPageNumbers thì footer Word không được chứa PAGE/NUMPAGES');

  // Bật lại showPageNumbers -> DOCX footer CÓ Trang + PAGE + NUMPAGES
  await page.locator('#dialog [data-action="export"]').click();
  await page.locator('#export-print-disclosure').waitFor({state:'visible',timeout:10_000});
  if(!(await page.locator('#export-print-disclosure').evaluate(el=>el.open))){
   await page.locator('#export-print-disclosure summary').click();
  }
  await page.locator('#export-show-page-numbers').check();
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="docx"]').click();
  await draftConfirmBtn.waitFor({state:'visible',timeout:10_000});
  assert.equal(await draftConfirmBtn.getAttribute('data-show-page-numbers'),'true');
  await draftConfirmBtn.click();
  const docxLinkWithNum=page.locator('#dialog .saved-export-link');
  await docxLinkWithNum.waitFor({state:'visible',timeout:60_000});
  const docxWithNum=await captureDownloadedFile(page,downloadDir,docxLinkWithNum,'docx-with-page-num');
  const xmlWithNum=await readDocxXmlMap(docxWithNum.filePath);
  const footersWithNum=Object.entries(xmlWithNum).filter(([k])=>/^word\/footer\d*\.xml$/.test(k)).map(([,v])=>v).join('\n');
  assert.ok(footersWithNum.includes('Trang')&&/\bPAGE\b/.test(footersWithNum)&&/\bNUMPAGES\b/.test(footersWithNum),'Bật showPageNumbers thì footer Word phải chứa Trang, PAGE và NUMPAGES');

  await page.locator('#dialog [data-action="close"]').first().click();
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open);

  // Xuất thẳng (không qua hộp nháp): chọn đáp án câu 2 để preflight ready=true, kiểm render Markdown **/* ở UI GV và xuất thẳng PDF GV
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  const q2SolHtml=await page.locator('#q-q-d3-2 .solution-short-view').innerHTML();
  assert.match(q2SolHtml,/<strong>[\s\S]*Tính nhanh:[\s\S]*<\/strong>/);
  assert.match(q2SolHtml,/<em>[\s\S]*lũy thừa[\s\S]*<\/em>/);
  assert.ok(!q2SolHtml.includes('**Tính nhanh:**'),'UI GV không được lộ ** thô');
  await page.locator('#q-q-d3-2 select[data-q-field="answer"]').selectOption('0');
  await page.locator('header.top [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
  await page.waitForFunction(
   ()=>document.getElementById('export-preflight-panel')?.dataset?.preflightLoaded==='true',
   null,
   {timeout:15_000},
  );
  await page.locator('#export-header-disclosure:not([open]) summary').click();
  await page.locator('#export-header-department').fill('SỞ GD&ĐT ĐÀ NẴNG');
  await page.locator('#export-header-school').fill('THPT LÊ QUÝ ĐÔN');
  if(!(await page.locator('#export-print-disclosure').evaluate(el=>el.open))){
   await page.locator('#export-print-disclosure summary').click();
  }
  await page.locator('#export-official-header').check();
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="pdf"]').click();
  const directPdfLink=page.locator('#dialog .saved-export-link');
  await directPdfLink.waitFor({state:'visible',timeout:60_000});
  const directPdf=await captureDownloadedFile(page,downloadDir,directPdfLink,'teacher-direct-pdf');
  const parsedDirectPdf=extractPdfText(directPdf.filePath);
  assert.match(parsedDirectPdf.text,/SỞ GD&ĐT ĐÀ NẴNG/);
  assert.match(parsedDirectPdf.text,/THPT LÊ QUÝ ĐÔN/);

  await page.locator('#dialog [data-action="close"]').first().click();
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open);

  // 7. Kiểm tra #layout-form (từ menu format) và #doc-fontsize: mặc định showPageNumbers bật, chặn fontSize sai (abc, 5, 99), chặn WebP hỏng, chuyển WebP hợp lệ sang PNG & xuất Word/PDF
  const originalSize = await page.locator('#doc-fontsize').inputValue();
  assert.ok(Number(originalSize) >= 10 && Number(originalSize) <= 22);
  await page.locator('#doc-fontsize').evaluate(el=>{
   el.value='99';
   el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#doc-fontsize').inputValue(),originalSize,'Toolbar #doc-fontsize sai phải tự hoàn về giá trị cũ');
  assert.deepEqual(consoleErrors,[],'#doc-fontsize không hợp lệ không được gây console.error');

  await page.locator('.menubar [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="studio-layout"]').click();
  await page.locator('#studio-layout-form [data-action="layout"]').click();
  await page.locator('#layout-form').waitFor({state:'visible',timeout:10_000});
  assert.equal(await page.locator('#layout-form input[name="showPageNumbers"]').isChecked(),true);

  for(const badSize of ['abc','5','99']){
   const sizeInput = page.locator('#layout-form input[name="fontSize"]');
   await sizeInput.clear();
   await sizeInput.pressSequentially(badSize);
   assert.equal(await sizeInput.evaluate(input => input.validity.valid), false);
   await page.locator('#layout-form button[type="submit"]').click();
   await page.waitForTimeout(150);
   assert.equal(await page.evaluate(()=>document.getElementById('dialog')?.open),true,`Cỡ chữ "${badSize}" phải bị giữ lại trong dialog`);
   assert.deepEqual(consoleErrors,[],`Cỡ chữ không hợp lệ "${badSize}" không được gây console.error`);
  }

  // Đặt lại cỡ chữ hợp lệ, nạp WebP hỏng -> phải chặn validation không console.error
  await page.locator('#layout-form input[name="fontSize"]').fill('14');
  await page.locator('#layout-form input[name="watermarkImageFile"]').setInputFiles(corruptWebpPath);
  await page.locator('#layout-form button[type="submit"]').click();
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>document.getElementById('dialog')?.open),true,'Ảnh WebP hỏng phải bị chặn khi lưu');
  assert.deepEqual(consoleErrors,[],'Ảnh WebP hỏng không được gây console.error');

  // Nạp WebP hợp lệ -> chuyển sang PNG thành công, đóng modal và đồng bộ PUT /api/kv
  await page.locator('#layout-form input[name="watermarkImageFile"]').setInputFiles(validWebpPath);
  const [layoutKvRes]=await Promise.all([
   page.waitForResponse(res=>res.url().includes('/api/kv')&&res.request().method()==='PUT',{timeout:10_000}),
   page.locator('#layout-form button[type="submit"]').click(),
  ]);
  assert.equal(layoutKvRes.status(),200);
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open,null,{timeout:10_000});

  // Kiểm state đã lưu PNG Data URL + fontSize=14
  const kvAfterLayout=await fetch(`${base}/api/kv?key=state`).then(r=>r.json());
  const savedExam=kvAfterLayout.value.exams[0];
  assert.equal(savedExam?.layout?.fontSize,14);
  assert.match(savedExam.layout.watermarkImage||'',/^data:image\/png;base64,/);

  // Xuất Word & PDF thành công với watermark đã chuyển từ WebP
  await page.locator('header.top [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="docx"]').click();
  const wmDocxLink=page.locator('#dialog .saved-export-link');
  await wmDocxLink.waitFor({state:'visible',timeout:60_000});
  const wmDocx=await captureDownloadedFile(page,downloadDir,wmDocxLink,'docx-webp-watermark');
  const wmXml=await readDocxXmlMap(wmDocx.filePath);
  assert.ok(wmXml.__allNames.some(n=>n.startsWith('word/media/')),'DOCX sau khi chuyển WebP -> PNG phải nhúng media trong word/media/');

  await page.locator('#dialog [data-action="export"]').click();
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="pdf"]').click();
  const wmPdfLink=page.locator('#dialog .saved-export-link');
  await wmPdfLink.waitFor({state:'visible',timeout:60_000});
  const wmPdf=await captureDownloadedFile(page,downloadDir,wmPdfLink,'pdf-webp-watermark');
  assert.ok(extractPdfText(wmPdf.filePath).pages>=1);

  assert.deepEqual(consoleErrors,[]);
  assert.deepEqual(pageErrors,[]);
 }finally{
  await browser?.close().catch(()=>{});
  stop();
  await fs.rm(tempDir,{recursive:true,force:true}).catch(()=>{});
 }
});
