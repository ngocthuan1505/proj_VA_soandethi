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
    await page.locator('header.top .design-rail [data-action="library"]').click();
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
      await page.locator('header.top [data-action="toggle-ai"]').click();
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
