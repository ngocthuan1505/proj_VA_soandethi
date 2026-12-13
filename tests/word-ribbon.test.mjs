import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RIBBON_GROUPS, ribbonHTML } from '../assets/word-ribbon.js';

const handlers = ['app.js', 'mvp.js', 'studio.js'].map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');

test('mỗi nút ribbon gọi một data-action mà app đang xử lý', () => {
  const actions = RIBBON_GROUPS.flatMap(([, items]) => items.map(([action]) => action));
  assert.equal(new Set(actions).size, actions.length, 'không lặp nút');
  for (const action of actions) assert.ok(handlers.includes(`'${action}'`), `thiếu bộ xử lý cho ${action}`);
  for (const action of actions) assert.ok(ribbonHTML().includes(`data-ribbon="${action}"`));
});

test('index.html nạp giao diện và ribbon kiểu Word', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('assets/word-theme.css'));
  assert.ok(html.indexOf('assets/word-ribbon.js') < html.indexOf('src="bootstrap.js"'));
});

test('thẻ công cụ, hướng dẫn trang chủ và nút Hướng dẫn gọi hành động có thật', () => {
  const home = readFileSync(new URL('../home.js', import.meta.url), 'utf8');
  const all = handlers + '\n' + home;
  const tools = home.slice(home.indexOf('export const HOME_TOOLS'), home.indexOf('export const HOME_GUIDES'));
    const actions = [...tools.matchAll(/\[\s*'([a-z-]+)'/g)].map(m => m[1]);
  assert.equal(actions.length, 6);
  assert.ok((home.match(/kind: '/g) || []).length >= 6, 'có đủ các mục hướng dẫn');
  for (const action of actions) assert.ok(all.includes(`'${action}'`), `thiếu bộ xử lý cho ${action}`);
  assert.ok(home.includes("action === 'open-guide'"));
  assert.ok(handlers.includes('data-action=\\"open-guide\\"') || handlers.includes('data-action="open-guide"'));
});

test('"Từ tài liệu" trên máy chủ Python mở form chọn nguồn, không chuyển sang Trợ lý AI', () => {
  const mvp = readFileSync(new URL('../mvp.js', import.meta.url), 'utf8');
  const workbench = readFileSync(new URL('../workbench.js', import.meta.url), 'utf8');
  const studio = readFileSync(new URL('../studio-panel.js', import.meta.url), 'utf8');
  assert.ok(mvp.includes("case 'generate': if (status?.localPoC) showGenerateLocal();"));
  assert.ok(mvp.includes("case 'generate-local-form': await generateLocalSubmit(f);"));
  assert.ok(workbench.includes("case 'generate':if(accountInfo?.localPoC)return false;"));
  assert.ok(studio.includes('export async function createDraftQuizFromSources'));
  assert.ok(!mvp.slice(mvp.indexOf('async function generateLocalSubmit'), mvp.indexOf('function showGenerate()')).includes('/api/ai/generate'), 'không gọi đường chỉ có ở máy chủ Node');
});

test('Nút bot ở màn Ma trận mở khung trò chuyện tại chỗ, gửi kèm ma trận đang mở', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../assets/matrix-assistant.js', import.meta.url), 'utf8');
  const branch = app.slice(app.indexOf("if ((a === 'toggle-ai' || a === 'toggle-chat') && viewMode === 'teaching-tools')"));
  assert.ok(branch.startsWith("if ((a === 'toggle-ai'"), 'có nhánh riêng cho màn Ma trận');
  assert.ok(branch.slice(0, 300).includes('openMatrixAssistant('), 'mở khung trò chuyện ma trận');
  assert.ok(!branch.slice(0, 300).includes("viewMode = 'workspace'"), 'không chuyển sang bàn soạn');
  assert.ok(panel.includes("streamAssistantChat(") && panel.includes("kind: 'exam-table'"), 'gửi qua đường chat chung kèm bảng ma trận');
  assert.ok(panel.includes('if (!consentGiven)'), 'chỉ gửi khi đã cho phép');
});
