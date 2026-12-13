import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {
  connectionFormData,
  connectionSettings,
  renderProvidersHealthHTML,
} from '../connections.js';
import {managedAiSettings} from '../server-ai.js';
import {buildWorkshopExam} from '../assets/workshop-samples.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Round 4 unit: cổng 1-model deepseek-v4.1-flash và URL ẩn không tự bơm model lạ hay làm hỏng URL', () => {
  const html = connectionSettings({
    localPoC: true,
    routes: {generate: 'deepseek', check: 'deepseek'},
    fixedRouter: {enabled: true, vaultOpen: true},
    gemini: {models: []},
    ollama: {model: 'qwen3:4b'},
    deepseek: {
      url: '[cổng riêng đã cấu hình]',
      customGatewayConfigured: true,
      hasKey: true,
      model: 'deepseek-v4.1-flash',
      reasonerModel: '',
      crossModel: '',
    },
  });

  assert.equal(html.includes('value="[cổng riêng đã cấu hình]"'), false, 'Không được điền chuỗi che vào <input type="url">');
  assert.ok(html.includes('name="deepseek-url-masked" value="1"'), 'Phải gắn cờ ẩn khi đang dùng cổng riêng che URL');
  assert.ok(html.includes('name="deepseek-cross-model" value=""'), 'Ô đối chiếu chéo phải để trống khi server trả crossModel=""');
  assert.equal(html.includes('value="qwen3.8-max"'), false, 'Không được tự bơm qwen3.8-max cho khóa 1-model');
  assert.ok(html.includes('name="deepseek-model" value="deepseek-v4.1-flash"'));
  assert.ok(html.includes('name="deepseek-reasoner-model" value="deepseek-v4.1-flash"'));
  assert.equal(html.includes('name="deepseek-reasoner-model" value="deepseek-v4-pro"'), false);

  const parsed = connectionFormData({
    'poc-connection': '1',
    'route-generate': 'deepseek',
    'route-check': 'deepseek',
    'gemini-url': 'https://generativelanguage.googleapis.com/v1beta',
    'ollama-url': 'http://127.0.0.1:11434',
    'deepseek-url': '',
    'deepseek-url-masked': '1',
    'deepseek-model': 'deepseek-v4.1-flash',
    'deepseek-reasoner-model': 'deepseek-v4.1-flash',
    'deepseek-cross-model': '',
    'deepseek-key': '',
    'max-model-calls': '24',
    'run-timeout': '900',
  });
  assert.equal(Object.hasOwn(parsed.deepseek, 'url'), false, 'Để trống URL đang che phải giữ nguyên cổng riêng phía server');
  assert.equal(parsed.deepseek.crossModel, '', 'Phải gửi crossModel rỗng khi người dùng để trống ô đối chiếu chéo');
  assert.equal(parsed.deepseek.model, 'deepseek-v4.1-flash');
  assert.equal(parsed.deepseek.reasonerModel, 'deepseek-v4.1-flash');
});

test('Round 4 unit: health HTTP 401 không hiện pill Hoạt động giả và server-ai 1-model mặc định flash', () => {
  const healthHtml = renderProvidersHealthHTML({
    agy: {available: false},
    gemini: {configured: true, ok: false, activeKeys: 0, message: 'Khóa Gemini hết hạn'},
    deepseek: {
      configured: true,
      ok: false,
      reachable: false,
      status: 'auth_error',
      message: 'HTTP 401 Invalid token',
      model: 'deepseek-v4.1-flash',
    },
    ollama: {reachable: false},
  });

  const dsCard = healthHtml.slice(healthHtml.indexOf('data-health-card="deepseek"'));
  assert.ok(dsCard.includes('pill warn'), 'Kênh DeepSeek lỗi 401 phải hiện badge cảnh báo');
  assert.ok(dsCard.includes('Lỗi khóa / kênh'), 'Kênh DeepSeek lỗi 401 phải ghi Lỗi khóa / kênh');
  assert.equal(dsCard.includes('Hoạt động'), false, 'Không được hiện pill Hoạt động giả khi ok=false');
  assert.ok(dsCard.includes('Cần kiểm tra khóa API (HTTP 401)'));

  const srvHtml = managedAiSettings({
    admin: true,
    managedAi: true,
    config: {
      deepseek: {
        hasKey: true,
        customGatewayConfigured: true,
        model: '',
        reasonerModel: '',
      },
    },
  });
  assert.ok(srvHtml.includes('name="model" required value="deepseek-v4.1-flash"'));
  assert.ok(srvHtml.includes('name="reviewModel" required value="deepseek-v4.1-flash"'));
});

test('Round 4 unit: giữ ngân sách !important theo đúng ràng buộc repo', () => {
  const countImp = rel => (fs.readFileSync(path.join(ROOT, rel), 'utf8').match(/!important/g) || []).length;
  const total = countImp('assets/tokens.css') + countImp('assets/layout.css') + countImp('assets/paper.css');
  assert.ok(total < 30, `Tổng !important phải < 30 (hiện ${total})`);
  assert.equal(countImp('assets/notebook.css'), 0);
  assert.equal(countImp('assets/dark-surfaces.css'), 0);
  assert.equal(countImp('home.js'), 0);
});

test('Round 4 E2E (Chrome + FastAPI): Kho đề 390x844 nút >= 36px, Kết nối AI 1-model giữ URL ẩn, báo 401 và testChat=true', async () => {
  const dataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mach-round4-'));
  const server = await startWorkspaceServer(dataDir);
  const {base, stop} = server;
  let browser;
  try {
    const examId = '55555555-5555-4555-8555-555555555551';
    const seedExam = {
      id: examId,
      revision: 1,
      title: 'Đề mẫu kiểm thử Round 4',
      subject: 'Toán',
      grade: '10',
      minutes: 45,
      school: 'TRƯỜNG THPT MẪU',
      department: 'SỞ GD&ĐT MẪU',
      workflowStatus: 'draft',
      instructions: 'Đọc kỹ yêu cầu.',
      sample: false,
      matrixConfirmed: true,
      matrix: [],
      docs: [],
      questions: [
        {
          id: '66666666-6666-4666-8666-666666666661',
          v: 1,
          type: 'mcq',
          stem: 'Câu 1: Giá trị $\\sin 30^\\circ$ bằng bao nhiêu?',
          options: ['1/2', '1', '0', '\\sqrt{3}/2'],
          answer: 0,
          answerKnown: true,
          explanation: 'Theo bảng giá trị lượng giác.',
          topic: 'Lượng giác',
          level: 0,
        },
      ],
      quote: {versions: []},
      data: [],
      chat: [],
      history: [],
      undo: [],
      redo: [],
      appliedPrefs: [],
    };
    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: examId, exams: [seedExam], prefs: []}}),
    });
    assert.ok(kvPut.ok);

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    const mockConfig = {
      localPoC: true,
      persistence: {available: true, saved: true},
      routes: {generate: 'deepseek', patch: 'deepseek', check: 'deepseek'},
      ollama: {model: 'qwen3:4b', checkModel: 'qwen3:4b'},
      gemini: {models: []},
      fixedRouter: {enabled: true, vaultOpen: true},
      deepseek: {
        url: '[cổng riêng đã cấu hình]',
        customGatewayConfigured: true,
        hasKey: true,
        model: 'deepseek-v4.1-flash',
        reasonerModel: '',
        crossModel: '',
      },
    };
    let savedPayload = null;
    let testPayload = null;

    await page.route('**/api/status', route =>
      route.fulfill({
        json: {
          matrixPython: true,
          matrixAgent: true,
          localPoC: true,
          managedAi: true,
          admin: true,
          config: mockConfig,
          model: 'qwen3:4b',
        },
      }),
    );
    await page.route('**/api/config', async route => {
      if (route.request().method() === 'POST') {
        savedPayload = route.request().postDataJSON();
      }
      await route.fulfill({json: mockConfig});
    });
    await page.route('**/api/providers/health', route =>
      route.fulfill({
        json: {
          agy: {available: false},
          gemini: {configured: false},
          ollama: {reachable: false},
          deepseek: {
            configured: true,
            ok: false,
            reachable: false,
            status: 'auth_error',
            message: 'HTTP 401 Invalid token',
            model: 'deepseek-v4.1-flash',
          },
        },
      }),
    );
    await page.route('**/api/providers/deepseek/test', route => {
      testPayload = route.request().postDataJSON();
      return route.fulfill({
        json: {
          ok: false,
          reachable: false,
          status: 'auth_error',
          message: 'HTTP 401 Invalid token',
        },
      });
    });

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.locator('.paper .question').first().waitFor();

    // 1. Mobile 390x844 Kho đề: nút Mở/Nhân bản/Xóa đạt chiều cao >= 36px và không tràn dialog
    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(150);
    const directLib = page.locator('header.top .design-rail [data-action="library"]');
    if (await directLib.isVisible()) {
      await directLib.click();
    } else {
      await page.locator('header.top [data-priority-more="header"]').click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: /kho đề/i}).first().click();
    }
    await page.locator('.wb-library-card > .buttons button').first().waitFor();
    const libBtnBox = await page.evaluate(() => {
      const btn = document.querySelector('.wb-library-card > .buttons button');
      const dlg = document.querySelector('dialog#dialog .modal-body');
      return {
        btnHeight: btn?.getBoundingClientRect().height || 0,
        bodyOverflowX: dlg ? dlg.scrollWidth > dlg.clientWidth + 2 : false,
      };
    });
    assert.ok(libBtnBox.btnHeight >= 36, `Nút trong .wb-library-card mobile phải >= 36px (hiện ${libBtnBox.btnHeight}px)`);
    assert.equal(libBtnBox.bodyOverflowX, false, 'Kho đề mobile không được tràn ngang');
    await page.locator('#dialog [data-action="close"]').click();

    // 2. Desktop 1280x900: mở Kết nối AI (server-ai + nâng cao), kiểm 1-model, URL che, pill 401 và testChat=true
    await page.setViewportSize({width: 1280, height: 900});
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    if (!(await page.locator('[data-ux-action="options"]').isVisible())) {
      await toggleWorkspaceAssistant(page);
    }
    await page.locator('[data-ux-action="options"]').click();
    await page.locator('[data-action="connections"]:visible').click();
    await page.locator('#server-ai-form').waitFor();

    // Đổi service sang 'deepseek' rồi về 'gateway' kiểm auto-fill model
    await page.locator('#server-ai-form [name="service"]').selectOption('deepseek');
    assert.equal(await page.locator('#server-ai-form [name="model"]').inputValue(), 'deepseek-v4-pro');
    await page.locator('#server-ai-form [name="service"]').selectOption('gateway');
    assert.equal(await page.locator('#server-ai-form [name="model"]').inputValue(), 'deepseek-v4.1-flash');
    assert.equal(await page.locator('#server-ai-form [name="reviewModel"]').inputValue(), 'deepseek-v4.1-flash');

    // Mở Thiết lập nâng cao (#connections-form)
    await page.locator('[data-server-ai-advanced]').click();
    await page.locator('#connections-form').waitFor();
    await page.locator('[data-health-card="deepseek"] .pill').waitFor();

    const healthCard = await page.evaluate(() => {
      const card = document.querySelector('[data-health-card="deepseek"]');
      return {
        pillClass: card?.querySelector('.pill')?.className || '',
        pillText: card?.querySelector('.pill')?.textContent?.trim() || '',
        cardText: card?.textContent || '',
      };
    });
    assert.ok(healthCard.pillClass.includes('warn'), 'Badge sức khỏe khi 401 phải là warn');
    assert.equal(healthCard.pillText, 'Lỗi khóa / kênh');
    assert.ok(healthCard.cardText.includes('Cần kiểm tra khóa API (HTTP 401)'));

    const urlValid = await page.evaluate(() => {
      const urlInput = document.querySelector('#connections-form input[name="deepseek-url"]');
      return {
        value: urlInput?.value,
        valid: urlInput?.checkValidity(),
        cross: document.querySelector('#connections-form input[name="deepseek-cross-model"]')?.value,
        model: document.querySelector('#connections-form input[name="deepseek-model"]')?.value,
        reasoner: document.querySelector('#connections-form input[name="deepseek-reasoner-model"]')?.value,
      };
    });
    assert.equal(urlValid.value, '');
    assert.equal(urlValid.valid, true, 'Ô URL che không được báo lỗi HTML5 URL validation');
    assert.equal(urlValid.cross, '');
    assert.equal(urlValid.model, 'deepseek-v4.1-flash');
    assert.equal(urlValid.reasoner, 'deepseek-v4.1-flash');

    await page.locator('#connections-form button[type="submit"]').click();
    await page.waitForFunction(() => Boolean(document.querySelector('#dialog [data-dialog-feedback], #toast')?.textContent?.includes('Đã lưu')));
    assert.ok(savedPayload, 'Lưu kết nối phải gửi POST /api/config');
    assert.equal(Object.hasOwn(savedPayload.deepseek, 'url'), false, 'Lưu khi URL đang che không được ghi đè cổng riêng');
    assert.equal(savedPayload.deepseek.crossModel, '');
    assert.equal(savedPayload.deepseek.model, 'deepseek-v4.1-flash');
    assert.equal(savedPayload.deepseek.reasonerModel, 'deepseek-v4.1-flash');

    await page.locator('[data-health-card="deepseek"] [data-action="test-single-provider"]').click();
    await page.locator('#provider-test-status-deepseek').filter({hasText: 'HTTP 401'}).waitFor();
    assert.deepEqual(testPayload, {testChat: true}, 'Nút Thử kênh DeepSeek phải gửi {testChat: true}');

    assert.deepEqual(pageErrors, [], `Không được có lỗi JS runtime: ${pageErrors.join('; ')}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      await fs.promises.rm(dataDir, {recursive: true, force: true});
    }
  }
});

test('Round 4.2 E2E (Chrome + FastAPI): Ctrl+Z 1 bước, Trang 1 Đáp án GV không trống, chống đúp ma trận, lỗi nhập tệp tại chỗ & Thùng rác gọn', async () => {
  const dataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mach-round4b-'));
  const server = await startWorkspaceServer(dataDir);
  const {base, stop} = server;
  let browser;
  try {
    const exam = buildWorkshopExam('ws-toan-12-bgd2025');
    exam.id = '77777777-7777-4777-8777-777777777771';
    exam.revision = 1;
    exam.questions[0].approval = null;
    exam.questions[1].approval = null;
    exam.questions[0].explanation = 'Lời giải gốc câu 1:\n- Bước 1: Xác định tập xác định.\n- Bước 2: Lập bảng biến thiên.\n- Bước 3: Kết luận đáp án đúng.\n'.repeat(2);
    exam.questions[0].independentCheck = {
      version: exam.questions[0].v,
      verdict: 'mismatch',
      matched: false,
      candidateSolution: 'Lời giải đối chiếu câu 1:\n- Bước 1: Tính đạo hàm.\n- Bước 2: Tìm cực trị và đối chiếu.\n- Bước 3: Chọn phương án.\n'.repeat(2),
      reason: 'Khác cách biến đổi mẫu kiểm thử',
    };
    exam.docs = [
      {
        id: 'doc-prose-1',
        name: 'Thong_bao_hop.txt',
        kind: 'text',
        version: 1,
        text: 'Thông báo họp tổ chuyên môn tuần này vào thứ Năm lúc 14 giờ tại phòng A2.',
        pages: [{number: 1, text: 'Thông báo họp tổ chuyên môn tuần này vào thứ Năm lúc 14 giờ tại phòng A2.'}],
      },
    ];
    const trashedExam = {
      ...exam,
      id: '77777777-7777-4777-8777-777777777779',
      title: 'Đề kiểm thử nằm trong Thùng rác',
      deletedAt: Date.now(),
      questions: [{...exam.questions[0], id: '88888888-8888-4888-8888-888888888889'}],
    };

    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], trash: [trashedExam], prefs: []}}),
    });
    assert.ok(kvPut.ok);

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.locator('.paper .question').first().waitFor();

    // 1. Đáp án · GV: Trang 1 giữ trọn Câu 1 (không tách .question-continuation làm gãy #q-<id>), lấp đầy >= 45% và đủ 1 dual-solution-grid
    await page.locator('.view-tab[data-action="view-teacher"]').click();
    await page.waitForFunction(() => document.body.classList.contains('view-teacher'));
    const p1Metrics = await page.evaluate(q1Id => {
      const cap = parseFloat(getComputedStyle(document.querySelector('.paper')).getPropertyValue('--page-content-height')) || 954;
      const p1 = document.querySelector('.document-page[data-page="1"] .page-content');
      const used = p1?.lastElementChild ? p1.lastElementChild.getBoundingClientRect().bottom - p1.getBoundingClientRect().top : 0;
      const q1Nodes = document.querySelectorAll(`.paper [data-q="${q1Id}"]`);
      const q1Root = document.getElementById(`q-${q1Id}`);
      return {
        q1OnPage1: Boolean(p1?.contains(q1Root)),
        q1NodeCount: q1Nodes.length,
        answerInsideQ1: Boolean(q1Root?.querySelector('.answer-area')),
        dualInsideQ1: q1Root?.querySelectorAll('[data-dual-solution-grid]').length || 0,
        dualCount: document.querySelectorAll(`.paper [data-q="${q1Id}"] [data-dual-solution-grid]`).length,
        fillRatio: used / cap,
      };
    }, exam.questions[0].id);
    assert.equal(p1Metrics.q1OnPage1, true, 'Câu 1 chế độ Đáp án GV phải nằm trên Trang 1');
    assert.equal(p1Metrics.q1NodeCount, 1, 'Câu 1 không được tách thành 2 phần tử trùng [data-q]');
    assert.equal(p1Metrics.answerInsideQ1, true, '.answer-area phải nằm nguyên trong #q-<id>');
    assert.equal(p1Metrics.dualInsideQ1, 1, '[data-dual-solution-grid] phải nằm nguyên trong #q-<id> trên Trang 1');
    assert.equal(p1Metrics.dualCount, 1, 'Không được nhân bản [data-dual-solution-grid]');
    assert.ok(p1Metrics.fillRatio >= 0.45, `Trang 1 Đáp án GV phải được lấp đầy >= 45% (hiện ${(p1Metrics.fillRatio * 100).toFixed(1)}%)`);

    // 2. Ctrl+Z 1 lần ngoài ô nhập chỉ hoàn tác đúng 1 bước (không tụt 2 bước); Ctrl+Y 1 lần khôi phục và reload giữ nguyên
    const q1Approve = page.locator(`[data-q="${exam.questions[0].id}"] .q-approve-btn`).first();
    const q2Approve = page.locator(`[data-q="${exam.questions[1].id}"] .q-approve-btn`).first();
    await q1Approve.click();
    await page.waitForFunction(id => document.querySelector(`[data-q="${id}"] .q-approve-btn`)?.classList.contains('is-approved'), exam.questions[0].id);
    await q2Approve.click();
    await page.waitForFunction(id => document.querySelector(`[data-q="${id}"] .q-approve-btn`)?.classList.contains('is-approved'), exam.questions[1].id);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();

    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('Control+z');
    await page.waitForFunction(id => !document.querySelector(`[data-q="${id}"] .q-approve-btn`)?.classList.contains('is-approved'), exam.questions[1].id);
    assert.equal(await q1Approve.evaluate(el => el.classList.contains('is-approved')), true, 'Bấm Ctrl+Z 1 lần không được tụt lùi mất cả bước duyệt Câu 1');

    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
    const stateAfterUndo = await (await fetch(`${base}/api/kv?key=state`)).json();
    const exAfterUndo = stateAfterUndo.value.exams.find(x => x.id === exam.id);
    assert.equal(exAfterUndo.undo.length, 1, 'undo.length sau 1 lần Ctrl+Z từ 2 bước phải còn đúng 1');
    assert.equal(exAfterUndo.redo.length, 1, 'redo.length sau 1 lần Ctrl+Z phải là 1');

    await page.keyboard.press('Control+y');
    await page.waitForFunction(id => document.querySelector(`[data-q="${id}"] .q-approve-btn`)?.classList.contains('is-approved'), exam.questions[1].id);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor();
    await page.waitForTimeout(200);
    await page.reload({waitUntil: 'networkidle'});
    await page.locator('.view-tab[data-action="view-teacher"]').click();
    assert.equal(await page.locator(`[data-q="${exam.questions[0].id}"] .q-approve-btn`).first().evaluate(el => el.classList.contains('is-approved')), true);
    assert.equal(await page.locator(`[data-q="${exam.questions[1].id}"] .q-approve-btn`).first().evaluate(el => el.classList.contains('is-approved')), true);

    // 3. Chống bấm đúp [data-read-matrix-file] trong 20ms kể cả khi server trả 400 ngay lập tức (< 20ms), và cho phép đọc ngay khi đổi tệp
    let matrixCalls = 0;
    await page.route('**/api/ai/matrix', async route => {
      matrixCalls += 1;
      const body = route.request().postDataJSON();
      if (body?.name === 'khong-co-bang.txt') {
        await route.fulfill({
          status: 400,
          json: {error: 'Tệp chưa có bảng ma trận hợp lệ.', detail: {code: 'invalid_matrix'}},
        });
        return;
      }
      await route.fulfill({
        status: 200,
        json: {
          matrix: [{topic: 'Hàm số', targets: [1, 0, 0], points: 10}],
          count: 1,
          sentToAI: false,
          metadata: null,
          notes: '',
        },
      });
    });
    await page.locator('header.top [data-action="menu"][data-menu="view"]').click();
    await page.locator('.document-menu [data-action="matrix"]').click();
    await page.locator('#dialog[open]').waitFor();
    await page.getByRole('button', {name: 'Đọc ma trận từ tệp'}).click();
    await page.locator('.matrix-chat-session .matrix-file-import[open] [data-matrix-file]').waitFor();
    await page.locator('.matrix-chat-session [data-matrix-file]').setInputFiles({
      name: 'khong-co-bang.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Văn bản thường không có bảng ma trận.', 'utf8'),
    });
    await page.evaluate(() => {
      const btn = document.querySelector('[data-read-matrix-file]');
      btn.click();
      setTimeout(() => btn.click(), 20);
    });
    await page.locator('.matrix-chat-session [data-matrix-file-status]').filter({hasText: 'chưa có bảng ma trận hợp lệ'}).waitFor({timeout: 5000});
    await page.waitForTimeout(80);
    assert.equal(matrixCalls, 1, 'Bấm đúp nhanh Đọc file ma trận khi server trả HTTP 400 tức thì vẫn chỉ được gửi 1 request');
    await page.locator('.matrix-chat-session [data-matrix-file]').setInputFiles({
      name: 'ma-tran-mau.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Chủ đề | NB | TH | VD\nHàm số | 1 | 0 | 0', 'utf8'),
    });
    await page.locator('[data-read-matrix-file]').click();
    await page.locator('.matrix-chat-session [data-matrix-file-status]').filter({hasText: 'Đã đọc 1 câu/ý'}).waitFor({timeout: 5000});
    assert.equal(matrixCalls, 2, 'Sau khi đổi tệp ma trận mới phải đọc lại được ngay');
    await page.locator('.matrix-chat-session [data-close-plan]').click();

    // 4a. Tệp 0-byte hiển thị cảnh báo ngay trong .upload-zone trên nếp gấp đồng thời vẫn giữ [data-dialog-feedback] chuẩn ARIA
    await page.locator('[data-action="menu"][data-menu="file"]').click();
    await page.locator('.document-menu [data-action="import-doc"]').click();
    await page.locator('#dialog[open] .upload-zone #mvp-file').waitFor();
    await page.locator('#mvp-file').setInputFiles({
      name: 'empty-0byte.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.alloc(0),
    });
    const alertLoc = page.locator('#dialog .upload-zone > .alert[role="alert"]');
    await alertLoc.waitFor({timeout: 5000});
    const uploadAlert = await alertLoc.evaluate(el => {
      const r = el.getBoundingClientRect();
      return {text: el.textContent || '', top: r.top, bottom: r.bottom, vh: innerHeight};
    });
    assert.match(uploadAlert.text, /0 byte/i, `Lỗi tệp 0 byte trong .upload-zone phải ghi rõ 0 byte: ${uploadAlert.text}`);
    assert.ok(uploadAlert.top >= 0 && uploadAlert.bottom <= uploadAlert.vh, `Cảnh báo 0 byte phải nằm gọn trong viewport: ${JSON.stringify(uploadAlert)}`);
    assert.match(await page.locator('#dialog [data-dialog-feedback]').textContent(), /0 byte/i, 'Phải cập nhật [data-dialog-feedback] chuẩn ARIA để giữ tương thích');

    // 4b. Nạp tệp văn bản thường không có câu đánh số -> mở trình xem nguồn -> bấm Tách câu trang này hiện cảnh báo ngay dưới .source-controls
    await page.locator('#mvp-file').setInputFiles({
      name: 'thong-bao-hop-moi.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Thông báo họp tổ chuyên môn tuần này vào thứ Năm lúc 14 giờ tại phòng A2.', 'utf8'),
    });
    await page.locator('#dialog .source-reader-navigation [data-action="parse-old"]').waitFor({timeout: 20000});
    await page.locator('#dialog .source-reader-navigation [data-action="parse-old"]').click();
    await page.locator('#dialog [data-parse-alert][role="alert"]').waitFor({timeout: 5000});
    await page.locator('#dialog [data-action="close"]').click();
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // 5. Tab Thùng rác có preview thu gọn (<= 145px), checkbox không đè lên header .wb-exam-paper và nút Khôi phục nằm gọn trong 1280x720
    const directLib = page.locator('header.top .design-rail [data-action="library"]');
    if (await directLib.isVisible()) {
      await directLib.click();
    } else {
      await page.locator('header.top [data-priority-more="header"]').click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: /kho đề/i}).first().click();
    }
    await page.locator('#dialog[open] [data-action="library-tab"][data-tab="trash"]').click();
    await page.locator('.wb-library.is-trash .wb-exam-preview').first().waitFor();
    const trashCheck = await page.evaluate(() => {
      const preview = document.querySelector('.wb-library.is-trash .wb-exam-preview');
      const paper = document.querySelector('.wb-library.is-trash .wb-exam-paper');
      const check = document.querySelector('.wb-library.is-trash .wb-library-check');
      const restore = document.querySelector('.wb-library.is-trash [data-action="restore-trashed-exam"]');
      const pRect = preview?.getBoundingClientRect();
      const paperRect = paper?.getBoundingClientRect();
      const checkRect = check?.getBoundingClientRect();
      const rRect = restore?.getBoundingClientRect();
      return {
        previewHeight: pRect?.height || 999,
        checkBottom: checkRect?.bottom || 999,
        paperTop: paperRect?.top || 0,
        restoreBottom: rRect?.bottom || 999,
      };
    });
    assert.ok(trashCheck.previewHeight <= 145, `Preview Thùng rác phải thu gọn <= 145px (hiện ${trashCheck.previewHeight}px)`);
    assert.ok(trashCheck.checkBottom <= trashCheck.paperTop + 1, `Checkbox Thùng rác không được đè lên chữ đầu thẻ xem trước (checkBottom=${trashCheck.checkBottom} > paperTop=${trashCheck.paperTop})`);
    assert.ok(trashCheck.restoreBottom <= 720, `Nút Khôi phục trong Thùng rác phải thấy ngay ở 1280x720 (bottom=${trashCheck.restoreBottom}px)`);

    assert.deepEqual(pageErrors, [], `Không được có lỗi JS runtime: ${pageErrors.join('; ')}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      await fs.promises.rm(dataDir, {recursive: true, force: true});
    }
  }
});
