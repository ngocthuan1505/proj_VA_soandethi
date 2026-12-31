import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {chromePath,dependency} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const python=process.env.QA_PYTHON||path.join(root,process.platform==='win32'?'backend/.venv/Scripts/python.exe':'backend/.venv/bin/python');

async function findFreePort(){
 const srv=net.createServer();
 await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
 const {port}=srv.address();
 await new Promise(resolve=>srv.close(resolve));
 return port;
}

function stopProc(proc){
 if(!proc?.pid||proc.exitCode!==null||proc.signalCode!==null)return;
 if(process.platform==='win32'){
  spawnSync('taskkill',['/pid',String(proc.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});
 }else{
  proc.kill('SIGKILL');
 }
}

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

const SERVER_SCRIPT=`
import argparse
import asyncio
import json
from pathlib import Path
import uvicorn
from fastapi.responses import JSONResponse
from mach_backend.ai_contract import AIError
from mach_backend.local_workspace import create_app


def build_app(data_dir: Path, control_path: Path, calls_path: Path):
    def read_control():
        if control_path.exists():
            return json.loads(control_path.read_text(encoding="utf-8"))
        return {"mode": "normal"}

    async def agent_call(purpose, payload):
        ctrl = read_control()
        mode = ctrl.get("mode", "normal")
        user_msg = {}
        try:
            user_msg = json.loads(payload["messages"][1]["content"])
        except Exception:
            pass
        record = {
            "purpose": purpose,
            "mode": mode,
            "teacherGuidance": user_msg.get("teacherGuidance", ""),
            "stepOrder": user_msg.get("stepOrder", []),
        }
        with calls_path.open("a", encoding="utf-8") as fp:
            fp.write(json.dumps(record, ensure_ascii=False) + "\\n")

        if mode == "slow":
            await asyncio.sleep(float(ctrl.get("delay", 10.0)))
        if mode == "timeout":
            raise AIError("provider_timeout", "AI hết thời gian chờ xử lý.")
        if mode == "server_error":
            raise AIError("server_error", "Dịch vụ AI tạm thời gián đoạn.")

        guidance = str(user_msg.get("teacherGuidance") or "").strip()
        steps = list(user_msg.get("stepOrder") or [])
        if len(steps) < 2:
            steps = [
                f"Buoc 1 ({guidance or 'mac dinh'}): Chuyen ve thu duoc $2x = 6$.",
                "Buoc 2: Chia hai ve cho $2$ suy ra $x = 3$.",
            ]
        else:
            steps = [
                f"{s} — ap dung dinh huong: {guidance or 'chuan'}" for s in steps[:12]
            ]
        explanation = (
            f"Theo dinh huong ({guidance or 'chuan'}), giai thu duoc nghiem $x = 3$."
        )
        return {
            "providerFamily": "guided_fixture",
            "content": json.dumps(
                {"explanation": explanation, "solutionSteps": steps},
                ensure_ascii=False,
            ),
        }

    app = create_app(data_dir, agent_call=agent_call)

    @app.middleware("http")
    async def maybe_fail_500(request, call_next):
        if (
            request.method == "POST"
            and request.url.path == "/api/assistant/solution"
            and read_control().get("mode") == "http500"
        ):
            return JSONResponse(
                {"code": "server_error", "error": "May chu AI dang bao tri (500)."},
                status_code=500,
            )
        return await call_next(request)

    return app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True)
    parser.add_argument("--control", required=True)
    parser.add_argument("--calls", required=True)
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    app = build_app(Path(args.data_dir), Path(args.control), Path(args.calls))
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
`;

async function startGuidedServer(tempDir,controlPath,callsPath){
 const scriptPath=path.join(tempDir,'guided_test_server.py');
 await fs.writeFile(scriptPath,SERVER_SCRIPT,'utf8');
 const port=await findFreePort();
 const proc=spawn(python,[scriptPath,'--data-dir',tempDir,'--control',controlPath,'--calls',callsPath,'--port',String(port)],{
  cwd:root,
  windowsHide:true,
  stdio:['ignore','pipe','pipe'],
  env:{
   ...process.env,
   PYTHONPATH:path.join(root,'backend','src'),
   MACH_DATA_DIR:tempDir,
   MACH_SECRETS_FILE:path.join(tempDir,'absent.env'),
   AI_GATEWAY_API_KEY:'',
   PYTHONIOENCODING:'utf-8',
   PYTHONDONTWRITEBYTECODE:'1',
   NO_PROXY:'127.0.0.1,localhost',
  },
 });
 let logs='';
 const collect=chunk=>{logs=(logs+chunk.toString()).slice(-8192);};
 proc.stdout.on('data',collect);
 proc.stderr.on('data',collect);
 const base=`http://127.0.0.1:${port}`;
 try{
  const deadline=Date.now()+40_000;
  while(Date.now()<deadline&&proc.exitCode===null){
   try{
    const res=await fetch(`${base}/api/status`,{signal:AbortSignal.timeout(2000)});
    if(res.ok){
     const st=await res.json();
     if(st.matrixPython&&st.aiReadiness)return {base,logs:()=>logs,stop:()=>stopProc(proc)};
    }
   }catch{}
   await delay(100);
  }
  throw new Error(`Không khởi động được guided_test_server: ${logs}`);
 }catch(err){
  stopProc(proc);
  throw err;
 }
}

async function readCalls(callsPath){
 const txt=await fs.readFile(callsPath,'utf8').catch(()=>'');
 return txt.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
}

function buildSeedState(){
 const exam=blank('Toán');
 exam.revision=1;
 exam.title='Đề Toán Đợt 4 Dẫn hướng lời giải';
 exam.subject='Toán';
 exam.grade='9';
 exam.minutes=45;
 exam.aiConsent=false;
 exam.workflowStatus='draft';
 exam.questions=[
  {
   id:'q-g1',
   v:1,
   type:'mcq',
   topic:'Phương trình bậc nhất',
   level:1,
   points:5,
   stem:'Giải phương trình $2x - 6 = 0$.',
   options:['$x = 3$','$x = 2$','$x = -3$','$x = 6$'],
   answer:0,
   answerKnown:true,
   explanation:'Lời giải gốc trên đề chưa đổi.',
   approvalStatus:'pending',
  },
  {
   id:'q-g2',
   v:1,
   type:'mcq',
   topic:'Giá trị biểu thức',
   level:0,
   points:5,
   stem:'Tính giá trị $1 + 1$.',
   options:['2','3','4','1'],
   answer:0,
   answerKnown:true,
   explanation:'$1 + 1 = 2$.',
   approvalStatus:'pending',
  },
 ];
 return {version:1,current:exam.id,exams:[exam],trash:[],prefs:[]};
}

test('Đợt 4 E2E Chrome + FastAPI: Dẫn hướng lời giải, giữ nháp khi AI chậm/lỗi, hủy, 409 stale, double-click duyệt +1 revision & xuất PDF',async()=>{
 const tempDir=await fs.mkdtemp(path.join(os.tmpdir(),'mach-dot4-e2e-'));
 const downloadDir=path.join(tempDir,'downloads');
 const controlPath=path.join(tempDir,'control.json');
 const callsPath=path.join(tempDir,'calls.jsonl');
 await fs.mkdir(downloadDir,{recursive:true});
 await fs.writeFile(controlPath,JSON.stringify({mode:'normal'}),'utf8');

 const server=await startGuidedServer(tempDir,controlPath,callsPath);
 const {base,stop}=server;
 let browser;
 try{
  const seed=buildSeedState();
  const putInit=await fetch(`${base}/api/kv`,{
   method:'PUT',
   headers:{Origin:base,'Content-Type':'application/json'},
   body:JSON.stringify({key:'state',value:seed}),
  });
  assert.equal(putInit.status,200);

  const {chromium}=await dependency('playwright-core');
  browser=await chromium.launch({headless:true,executablePath:chromePath()});
  const context=await browser.newContext({viewport:{width:1366,height:860},acceptDownloads:true});
  const page=await context.newPage();

  const consoleErrors=[];
  const pageErrors=[];
  let confirmRequestCount=0;
  page.on('console',msg=>{
   if(msg.type()==='error')consoleErrors.push(msg.text());
  });
  page.on('pageerror',err=>pageErrors.push(err.message));
  page.on('request',req=>{
   if(req.method()==='POST'&&/\/api\/exams\/[^/]+\/edits\/[^/]+\/confirm$/.test(req.url())){
    confirmRequestCount++;
   }
  });

  await page.goto(`${base}/?view=workspace`,{waitUntil:'domcontentloaded'});
  await page.locator('.paper .question').first().waitFor({state:'visible',timeout:15_000});

  // 1. Bật chế độ Giáo viên, kiểm .q-more-actions-menu giữ đủ bốn thao tác và mở Dẫn hướng qua consent
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  const moreActions=await page.locator('#q-q-g1 .q-more-actions-menu [data-action]').evaluateAll(
   els=>els.map(el=>el.dataset.action),
  );
  assert.deepEqual(moreActions,['q-equivalent','q-change-level','q-generate-solution','q-guided-solution']);

  await page.locator('#q-q-g1 [data-action="q-guided-solution"]:visible').first().click();
  await page.locator('#matrix-action-consent-check').waitFor({state:'visible',timeout:10_000});
  await page.locator('[data-action="confirm-matrix-ai-consent"]').click();

  await page.locator('#guided-solution-root').waitFor({state:'visible',timeout:10_000});

  // 2. Nhập hướng dẫn và thứ tự bước
  const guidanceText='Bước 1 nêu phương pháp, Bước 2 mới tính';
  const stepOrderText='Bước 1: Nêu phương pháp\nBước 2: Tính toán và kết luận';
  await page.locator('#guided-teacher-guidance').fill(guidanceText);
  await page.locator('#guided-step-order').fill(stepOrderText);

  // 3. Test AI chậm -> hiện Dừng chờ -> bấm Dừng chờ -> chữ đang nhập vẫn nguyên
  await fs.writeFile(controlPath,JSON.stringify({mode:'slow',delay:12}),'utf8');
  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-solution-busy] [data-guided-action="stop"]').waitFor({state:'visible',timeout:10_000});
  await page.locator('[data-guided-action="stop"]').click();
  await page.locator('[data-guided-solution-busy]').waitFor({state:'detached',timeout:10_000});
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);

  // 4. Test AI trả lỗi 500 -> hiện cảnh báo lỗi -> không mất chữ đang nhập
  await fs.writeFile(controlPath,JSON.stringify({mode:'http500'}),'utf8');
  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-solution-error]').waitFor({state:'visible',timeout:10_000});
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);
  consoleErrors.length=0; // Xóa log HTTP 500 cố ý từ bước kiểm thử lỗi 500

  // Test lỗi SSE provider_timeout -> không mất chữ đang nhập, 0 console.error
  await fs.writeFile(controlPath,JSON.stringify({mode:'timeout'}),'utf8');
  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-solution-error]').waitFor({state:'visible',timeout:10_000});
  assert.match(await page.locator('[data-guided-solution-error]').textContent(),/thời gian chờ|timeout/i);
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);
  assert.deepEqual(consoleErrors,[]);

  // 5. Test sinh đề xuất bình thường, so sánh với hướng dẫn, Tạo lại đề xuất không xóa nháp, Hủy giữ nguyên câu
  await fs.writeFile(controlPath,JSON.stringify({mode:'normal'}),'utf8');
  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-solution-proposal]').waitFor({state:'visible',timeout:10_000});

  const comparisonText=await page.locator('[data-guided-comparison]').innerText();
  assert.ok(comparisonText.includes(guidanceText),'Khối so sánh phải hiện hướng dẫn giáo viên đã nhập');
  assert.ok(comparisonText.includes('Nêu phương pháp'),'Khối so sánh phải hiện đề xuất AI theo thứ tự bước');

  const callsBeforeRegen=await readCalls(callsPath);
  const lastCall=callsBeforeRegen.at(-1);
  assert.equal(lastCall.teacherGuidance,guidanceText);
  assert.deepEqual(lastCall.stepOrder,['Bước 1: Nêu phương pháp','Bước 2: Tính toán và kết luận']);

  // Bấm Tạo lại đề xuất -> vẫn giữ hướng dẫn + stepOrder
  const regenRespPromise=page.waitForResponse(
   res=>res.url().includes('/api/assistant/solution')&&res.request().method()==='POST',
   {timeout:15_000},
  );
  await page.locator('[data-guided-action="generate"]').click();
  await regenRespPromise;
  await page.locator('[data-guided-solution-proposal]').waitFor({state:'visible',timeout:10_000});
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);
  assert.equal((await readCalls(callsPath)).length,callsBeforeRegen.length+1);

  // Bấm "✕ Hủy, giữ nguyên câu" -> kiểm câu trên đề + /api/kv?key=state giữ nguyên
  const kvBeforeDiscard=await fetch(`${base}/api/kv?key=state`).then(r=>r.json());
  await page.locator('[data-guided-action="discard"]').click();
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open);
  const kvAfterDiscard=await fetch(`${base}/api/kv?key=state`).then(r=>r.json());
  assert.equal(kvAfterDiscard.revision,kvBeforeDiscard.revision,'Hủy không được tăng kv revision');
  assert.equal(kvAfterDiscard.value.exams[0].revision,kvBeforeDiscard.value.exams[0].revision);
  assert.equal(kvAfterDiscard.value.exams[0].questions[0].explanation,'Lời giải gốc trên đề chưa đổi.');

  // 6. Mở lại modal (draftMap vẫn giữ guidance), tạo đề xuất, giả lập tab khác sửa PUT /api/kv -> 409 conflict
  await page.locator('#q-q-g1 [data-action="q-guided-solution"]:visible').first().click();
  await page.locator('#guided-solution-root').waitFor({state:'visible',timeout:10_000});
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);

  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-solution-proposal]').waitFor({state:'visible',timeout:10_000});

  const editedBeforeConflict='Nội dung giải thích đang sửa khi có xung đột';
  const editedStepsBeforeConflict='Bước 1 giữ nguyên khi xung đột\nBước 2 giữ nguyên khi xung đột';
  await page.locator('#guided-edit-explanation').fill(editedBeforeConflict);
  await page.locator('#guided-edit-steps').fill(editedStepsBeforeConflict);

  // Tab khác sửa đề (tăng exam.revision và kv.revision)
  const kvBeforeOtherTab=await fetch(`${base}/api/kv?key=state`).then(r=>r.json());
  const bumpedState=structuredClone(kvBeforeOtherTab.value);
  bumpedState.exams[0].revision=(bumpedState.exams[0].revision||1)+1;
  // Phạm vi lời giải chỉ khóa câu và học liệu liên quan. Đổi tiêu đề riêng vẫn hợp lệ.
  const concurrentQuestion=bumpedState.exams[0].questions.find(q=>q.id==='q-g1');
  concurrentQuestion.v=(concurrentQuestion.v||1)+1;
  concurrentQuestion.explanation='Lời giải đã sửa ở thẻ khác';
  bumpedState.exams[0].title='Đề Toán Đợt 4 (tab khác vừa cập nhật)';
  const putBump=await fetch(`${base}/api/kv`,{
   method:'PUT',
   headers:{
    Origin:base,
    'Content-Type':'application/json',
    'If-Match':String(kvBeforeOtherTab.revision),
   },
   body:JSON.stringify({key:'state',value:bumpedState}),
  });
  assert.equal(putBump.status,200);

  // Bấm Duyệt & áp dụng -> 409 cảnh báo xung đột, vẫn giữ nguyên nội dung đang gõ/sửa
  const confirmConflictPromise=page.waitForResponse(
   res=>/\/api\/exams\/[^/]+\/edits\/[^/]+\/confirm$/.test(res.url())&&res.request().method()==='POST',
   {timeout:10_000},
  );
  await page.locator('[data-guided-action="approve"]').click();
  const conflictRes=await confirmConflictPromise;
  const conflictStatus=conflictRes.status();
  const conflictBody=await conflictRes.text().catch(()=>'');
  assert.equal(conflictStatus,409,`Expected 409 conflict on stale confirm, got ${conflictStatus}: ${conflictBody}`);
  await page.locator('[data-guided-solution-conflict]').waitFor({state:'visible',timeout:10_000});
  consoleErrors.length=0; // Xóa log HTTP 409 cố ý của bước kiểm thử xung đột
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);
  assert.equal(await page.locator('#guided-edit-explanation').inputValue(),editedBeforeConflict);
  assert.equal(await page.locator('#guided-edit-steps').inputValue(),editedStepsBeforeConflict);

  // Bấm Tải lại đề mới nhất -> tải revision mới, vẫn giữ guidance & stepOrder
  await page.locator('[data-action="guided-solution-reload"]').click();
  await page.locator('[data-guided-solution-conflict]').waitFor({state:'detached',timeout:10_000});
  assert.equal(await page.locator('#guided-teacher-guidance').inputValue(),guidanceText);
  assert.equal(await page.locator('#guided-step-order').inputValue(),stepOrderText);
  assert.match(await page.locator('#guided-version-meta').innerText(),new RegExp(`Đề bản ${bumpedState.exams[0].revision}`));

  // 7. Tạo lại đề xuất trên revision mới -> chỉnh sửa -> bấm Duyệt & áp dụng 2 lần liên tiếp -> chỉ tăng +1 revision
  await page.locator('[data-guided-action="generate"]').click();
  await page.locator('[data-guided-solution-proposal]').waitFor({state:'visible',timeout:10_000});

  const finalExplanation='Lời giải đã duyệt cuối cùng: $x = 3$.';
  const finalStep1='Bước 1 (đã duyệt): Chuyển $-6$ sang vế phải được $2x = 6$.';
  const finalStep2='Bước 2 (đã duyệt): Chia hai vế cho $2$ thu được $x = 3$.';
  await page.locator('#guided-edit-explanation').fill(finalExplanation);
  await page.locator('#guided-edit-steps').fill(`${finalStep1}\n${finalStep2}`);

  const kvBeforeApprove=await fetch(`${base}/api/kv?key=state`).then(r=>r.json());
  const examRevBeforeApprove=kvBeforeApprove.value.exams[0].revision;
  confirmRequestCount=0;

  // Bấm 2 lần liên tiếp trong cùng một tick DOM -> lock & appliedConfirmationIds chỉ gửi đúng 1 request
  await page.locator('[data-guided-action="approve"]').evaluate(btn=>{
   btn.click();
   btn.click();
  });
  await page.waitForFunction(()=>!document.getElementById('dialog')?.open,null,{timeout:10_000});

  assert.equal(confirmRequestCount,1,'Bấm duyệt 2 lần liên tiếp chỉ được gửi đúng 1 HTTP confirm');
  const kvAfterApprove=await fetch(`${base}/api/kv?key=state`).then(r=>r.json());
  const approvedExam=kvAfterApprove.value.exams[0];
  assert.equal(approvedExam.revision,examRevBeforeApprove+1,'Duyệt lời giải chỉ được tăng revision đúng +1');
  assert.equal(approvedExam.questions[0].explanation,finalExplanation);
  assert.deepEqual(approvedExam.questions[0].solutionSteps,[finalStep1,finalStep2]);

  // 8. Reload lại trang -> xác nhận các bước vừa duyệt vẫn còn nguyên trên giao diện
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.paper .question').first().waitFor({state:'visible',timeout:15_000});
  await page.locator('.ux-view-tabs [data-action="view-teacher"]').click();
  await page.locator('#q-q-g1 [data-action="solution-view-mode"][data-mode="steps"]').click();
  const stepsPaneText=(await page.locator('#q-q-g1 .solution-steps-pane').innerText()).replace(/\s+/g,' ');
  assert.ok(stepsPaneText.includes('Bước 1 (đã duyệt): Chuyển')&&stepsPaneText.includes('sang vế phải'));
  assert.ok(stepsPaneText.includes('Bước 2 (đã duyệt): Chia hai vế cho')&&stepsPaneText.includes('thu được'));

  // 9. Xuất PDF Giáo viên thật & kiểm tra pypdf thấy đủ các bước lời giải vừa duyệt
  await page.locator('header.top [data-menu="file"]').click();
  await page.locator('.document-menu [data-action="export"]').click();
  await page.locator('#export-print-disclosure summary').click();
  await page.locator('#export-solution-mode').selectOption('both');
  await page.locator('#dialog [data-action="export-file"][data-teacher="true"][data-format="pdf"]').click();
  const pdfLink=page.locator('#dialog .saved-export-link');
  const consent=page.locator('#dialog [data-action="export-file"][data-confirmed="true"]');
  await pdfLink.or(consent).first().waitFor({state:'visible',timeout:60_000});
  if(await consent.isVisible()) await consent.click();
  await pdfLink.waitFor({state:'visible',timeout:60_000});
  const [download]=await Promise.all([
   page.waitForEvent('download',{timeout:30_000}),
   pdfLink.click(),
  ]);
  const pdfPath=path.join(downloadDir,download.suggestedFilename()||'teacher-guided.pdf');
  await download.saveAs(pdfPath);
  const parsedPdf=extractPdfText(pdfPath);
  assert.ok(parsedPdf.pages>=1);
  assert.match(parsedPdf.text,/Lời giải đã duyệt cuối cùng/);
  assert.match(parsedPdf.text,/Chuyển .* sang vế phải/);
  assert.match(parsedPdf.text,/Chia hai vế cho/);

  assert.deepEqual(consoleErrors,[]);
  assert.deepEqual(pageErrors,[]);
 }finally{
  await browser?.close().catch(()=>{});
  stop();
  await fs.rm(tempDir,{recursive:true,force:true}).catch(()=>{});
 }
});
