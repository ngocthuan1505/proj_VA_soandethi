import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {blank, exportHTML} from '../assets/ui/core.js';
import {chromePath, dependency} from '../runtime.mjs';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const exam = blank('Toán');
exam.dataTitle = 'Lưu lượng nước';
exam.dataHeaders = ['Trạm đo', 'Lưu lượng (m³/s)'];
exam.data = [{label:'Trạm A', value:120}];
const rows = [['M1', 'Ảnh mẫu', '83']];
exam.questions = [
  {id:'short', v:1, type:'short', points:4, dataLinked:true, stem:'Ghi số đo tại trạm.',
    answerText:'83', tables:[{id:'tbl', headers:['Mẫu','Quan sát','Giá trị'],rows}]},
  {id:'essay', v:1, type:'essay', points:6, stem:'Giải thích kết quả.', explanation:'TEST_LOI_GIAI'},
];
assert.ok(!exportHTML(exam, false).includes('TEST_LOI_GIAI'));
assert.ok(exportHTML(exam, true).includes('TEST_LOI_GIAI'));
const server = await startWorkspaceServer(await mkdtemp(path.join(os.tmpdir(),'be08-editor-')));
let browser;
try {
  browser = await dependency('playwright-core').chromium.launch({headless:true,executablePath:chromePath()});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const saved = await (await page.request.get(server.base + '/api/kv?key=state')).json();
  const value = saved.value || {version:1,exams:[],prefs:[]};
  value.exams.push(exam);
  value.current = exam.id;
  const write = await page.request.put(server.base + '/api/kv', {
    headers:{Origin:server.base,'If-Match':String(saved.revision ?? 0)}, data:{key:'state',value},
  });
  assert.ok(write.ok(), await write.text());
  await page.goto(server.base + '/?view=workspace');
  const paper = page.locator('.paper-scroll');
  await paper.getByText(exam.questions[1].stem,{exact:true}).first().waitFor();
  assert.ok((await paper.locator('.data-heading').first().innerText()).includes(exam.dataTitle));
  assert.deepEqual(await paper.locator('.data-card th').first().textContent(),exam.dataHeaders[0]);
  assert.deepEqual(await paper.locator('.inserted-table th').allTextContents(),exam.questions[0].tables[0].headers);
  assert.deepEqual(await paper.locator('.inserted-table td').allTextContents(),rows[0]);
  console.log('Đạt: mở đề có câu trả lời ngắn và tự luận thiếu options, giữ tiêu đề và các ô bảng.');
} finally {
  try { await browser?.close(); } finally { server.stop(); }
}
