import {toggleWorkspaceAssistant} from './toggle-workspace-assistant.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

import {
  formatDateShort,
  formatLocalDateTimeInput,
  handleHomeSubmit,
  openNewReminderModal,
} from '../assets/ui/home.js';
import {chromePath} from '../runtime.mjs';

const ROOT = process.cwd();
const PYTHON_EXE = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('t10 · formatDateShort hiện đủ năm, nhắc lịch mặc định tương lai và chặn ngày quá khứ', async () => {
  const sampleTs = new Date(2026, 10, 29, 9, 30, 0).getTime();
  const formatted = formatDateShort(sampleTs);
  assert.match(formatted, /2026/);
  assert.match(formatted, /29/);
  assert.match(formatted, /11/);

  const localStr = formatLocalDateTimeInput(sampleTs);
  assert.equal(localStr, '2026-11-29T09:30');

  let modalBody = '';
  openNewReminderModal({
    exam: () => ({id: 'ex-1', title: 'Đề Toán 10'}),
    getState: () => ({exams: [{id: 'ex-1', title: 'Đề Toán 10'}]}),
    modal: (_title, body) => {
      modalBody = body;
    },
  });
  const minMatch = modalBody.match(/name="remindAtLocal"[^>]*min="([^"]+)"/);
  const valMatch = modalBody.match(/name="remindAtLocal"[^>]*value="([^"]+)"/);
  assert.ok(minMatch, 'Input remindAtLocal phải có thuộc tính min');
  assert.ok(valMatch, 'Input remindAtLocal phải có giá trị mặc định tương lai');
  assert.ok(new Date(valMatch[1]).getTime() > Date.now(), 'Giá trị mặc định nhắc lịch phải ở tương lai');
  assert.ok(valMatch[1] >= minMatch[1], 'Giá trị mặc định phải >= min');

  const origFormData = globalThis.FormData;
  globalThis.FormData = class {
    constructor(form) {
      this._data = form._fields;
    }
    get(k) {
      return this._data[k] ?? '';
    }
  };
  try {
    await assert.rejects(
      () =>
        handleHomeSubmit(
          {
            id: 'new-reminder-form',
            _fields: {
              title: 'Nhắc lịch quá khứ',
              kind: 'review',
              remindAtLocal: '2020-01-01T08:00',
              targetId: '',
            },
          },
          {},
        ),
      /quá khứ|tương lai/i,
    );
  } finally {
    globalThis.FormData = origFormData;
  }
});

test('t10 · CSS layout.css và paper.css giữ ngưỡng !important < 30 và đủ quy tắc sửa lỗi desktop', () => {
  const tokensCss = readText('assets/tokens.css');
  const layoutCss = readText('assets/layout.css');
  const paperCss = readText('assets/paper.css');

  const totalImportant = [tokensCss, layoutCss, paperCss]
    .map((css) => (css.match(/!\s*important\b/gi) || []).length)
    .reduce((a, b) => a + b, 0);
  assert.ok(totalImportant < 30, `Tổng !important=${totalImportant}, yêu cầu < 30`);

  assert.match(layoutCss, /\.saved\[data-save-state="conflict"\]::before\s*\{[^}]*content:\s*'⚠'/);
  assert.match(layoutCss, /\.proactive-bell-badge\s*\{[^}]*position:\s*absolute;[^}]*top:\s*-4px;[^}]*right:\s*-4px;/);
  assert.match(layoutCss, /#toast\s*\{[^}]*bottom:\s*calc\(var\(--footer-h\)\s*\+\s*12px\);[^}]*left:\s*16px;/);
  assert.match(layoutCss, /#toast\.show\s*\{[^}]*transform:\s*none;/);
  assert.match(layoutCss, /\.catalog-thumb\s*\{[^}]*min-width:\s*78px;[^}]*max-width:\s*140px;[^}]*padding:\s*4px 8px;/);

  assert.match(paperCss, /body\.view-teacher\s+\.option\.is-correct-option/);
  assert.match(paperCss, /body\.view-teacher\s+\.option-answer-btn\.is-correct/);
  assert.match(paperCss, /\.answer-select\s*\{[^}]*width:\s*auto;[^}]*min-width:\s*120px;[^}]*max-width:\s*175px;/);
});

async function freePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function startBackend(port, dataDir) {
  const proc = spawn(
    PYTHON_EXE,
    [
      '-m',
      'uvicorn',
      'mach_backend.local_workspace:app',
      '--app-dir',
      path.join(ROOT, 'backend', 'src'),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        MACH_DATA_DIR: dataDir,
        PYTHONPATH: [path.join(ROOT, 'backend', 'src'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
        NO_PROXY: '127.0.0.1,localhost',
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let logs = '';
  proc.stdout?.on('data', (c) => (logs += c.toString()));
  proc.stderr?.on('data', (c) => (logs += c.toString()));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Uvicorn exited (${proc.exitCode}): ${logs}`);
    try {
      const r = await fetch(`${base}/api/status`);
      if (r.ok) return {proc, base};
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  proc.kill();
  throw new Error(`Uvicorn timeout: ${logs}`);
}

test('t10 · Chrome 1280×720 & 1440×900: chuông có badge giữ Avatar M & B/I/U, toast không che Tải bản nháp, xung đột ⚠, Chưa xác nhận & chặn 01/01/2020', async (t) => {
  if (!fs.existsSync(PYTHON_EXE)) {
    t.skip('Thiếu backend/.venv/Scripts/python.exe');
    return;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't10-e2e-'));
  const port = await freePort();
  const {proc, base} = await startBackend(port, dataDir);
  let browser;

  try {
    const examId = crypto.randomUUID();
    const q1Id = crypto.randomUUID();
    const q2Id = crypto.randomUUID();
    const now = Date.now();
    const initialState = {
      version: 1,
      current: examId,
      prefs: [],
      teachingMatrices: [{
        id: crypto.randomUUID(), title: 'Ma trận kiểm giao diện', subject: 'Toán', grade: '10',
        minutes: 45, ratio: [100, 0, 0], structure: 'custom',
        rows: [{chapter: 'Đại số', topic: 'Phép tính', type: 'mcq', points: 2.5, targets: [4, 0, 0, 0]}],
      }],
      exams: [
        {
          id: examId,
          title: 'Đề kiểm tra học kỳ I môn Toán lớp 10 năm học 2026-2027',
          subject: 'Toán',
          grade: '10',
          minutes: 90,
          school: 'TRƯỜNG THPT',
          department: 'SỞ GD&ĐT',
          workflowStatus: 'draft',
          instructions: 'Chọn đáp án đúng nhất.',
          sample: false,
          revision: 1,
          updated: now,
          docs: [],
          data: [],
          matrix: [{topic: 'Hàm số', targets: [2, 0, 0, 0]}],
          matrixConfirmed: true,
          quote: {text: '', chosen: null, versions: []},
          appliedPrefs: [],
          chat: [{
            role: 'assistant', text: 'Câu trả lời kiểm giao diện.',
            providerUsed: 'ollama', modelUsed: 'fixture-local-model', latencyMs: 1200,
          }],
          history: [],
          undo: [],
          redo: [],
          questions: [
            {
              id: q1Id,
              v: 1,
              type: 'mcq',
              stem: 'Câu 1 chưa xác nhận đáp án?',
              options: ['A1', 'B1', 'C1', 'D1'],
              answer: null,
              answerKnown: false,
              truthValues: [],
              explanation: '',
              topic: 'Hàm số',
              level: 0,
              points: 1,
              source: null,
              check: null,
            },
            {
              id: q2Id,
              v: 1,
              type: 'mcq',
              stem: 'Câu 2 đã có đáp án đúng?',
              options: ['1', '2', '3', '4'],
              answer: 1,
              answerKnown: true,
              truthValues: [],
              explanation: 'Chọn B',
              topic: 'Hàm số',
              level: 0,
              points: 1,
              source: null,
              check: null,
            },
          ],
        },
      ],
    };

    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: initialState}),
    });
    assert.equal(kvRes.status, 200);

    const remRes = await fetch(`${base}/api/reminders`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Rà soát đề Toán 10',
        kind: 'review',
        targetType: 'exam',
        targetId: examId,
        remindAt: now + 1800_000,
      }),
    });
    assert.equal(remRes.status, 201);

    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});

    await context.addInitScript(() => {
      window.SpeechRecognition = class {
        start() {
          this.onstart?.();
          setTimeout(() => {
            this.onerror?.({error: 'audio-capture'});
            this.onend?.();
          }, 0);
        }
      };
    });

    // Mock tài khoản tên "Minh Anh" để kiểm chữ Avatar "M" + nút credits-button
    await context.route('**/api/account', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {id: 'u-m', name: 'Minh Anh', email: 'minh@example.test'},
          localPoC: false,
          teamMode: false,
          credits: {balance: 1000, ledger: []},
        }),
      });
    });

    let conflictActive = false;
    let reminderPostCount = 0;
    await context.route('**/api/kv', async (route) => {
      if (conflictActive && route.request().method() === 'PUT') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({error: 'Đề đã đổi ở cửa sổ khác', code: 'stale_snapshot'}),
        });
        return;
      }
      await route.continue();
    });
    await context.route('**/api/reminders', async (route) => {
      if (route.request().method() === 'POST') reminderPostCount += 1;
      await route.continue();
    });

    for (const vp of [{width: 1280, height: 720}, {width: 1440, height: 900}]) {
      conflictActive = false;
      const page = await context.newPage();
      await page.setViewportSize(vp);
      const pageErrors = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // A. Kiểm tra Trang chủ (#home): badge chuông, Avatar M, năm đủ 4 chữ số, chặn lịch 01/01/2020
      await page.goto(`${base}/#home`, {waitUntil: 'networkidle'});
      await page.waitForSelector('.proactive-bell-badge', {state: 'visible', timeout: 10000});
      await page.waitForSelector('.auth-header-avatar', {state: 'visible', timeout: 10000});

      const homeMetrics = await page.evaluate(() => {
        const vw = window.innerWidth;
        const bell = document.querySelector('.proactive-bell-btn')?.getBoundingClientRect();
        const badge = document.querySelector('.proactive-bell-badge');
        const badgeRect = badge?.getBoundingClientRect();
        const badgePos = badge ? getComputedStyle(badge).position : '';
        const avatar = document.querySelector('.auth-header-avatar');
        const avatarRect = avatar?.getBoundingClientRect();
        const recentMeta = document.querySelector('.home-recent-meta')?.textContent || '';
        const deadlineMsg = document.querySelector('.proactive-card-msg')?.textContent || '';
        return {
          vw,
          scrollW: document.documentElement.scrollWidth,
          bellW: bell?.width || 0,
          badgeText: badge?.textContent?.trim(),
          badgePos,
          badgeVisible: Boolean(badgeRect && badgeRect.width >= 14 && badgeRect.right <= vw + 4),
          avatarText: avatar?.textContent?.trim(),
          avatarRect: avatarRect ? {left: avatarRect.left, right: avatarRect.right, width: avatarRect.width} : null,
          recentMeta,
          deadlineMsg,
        };
      });
      assert.equal(homeMetrics.scrollW <= homeMetrics.vw + 1, true, `Home ${vp.width} không tràn ngang`);
      assert.equal(homeMetrics.badgeText, '1');
      assert.equal(homeMetrics.badgePos, 'absolute');
      assert.equal(homeMetrics.badgeVisible, true);
      assert.ok(homeMetrics.bellW <= 36, `Nút chuông bị phình (${homeMetrics.bellW}px)`);
      assert.equal(homeMetrics.avatarText, 'M');
      assert.ok(
        homeMetrics.avatarRect && homeMetrics.avatarRect.left >= 0 && homeMetrics.avatarRect.right <= vp.width && homeMetrics.avatarRect.width >= 24,
        `Avatar M bị cắt/đẩy ở Home ${vp.width}: ${JSON.stringify(homeMetrics.avatarRect)}`,
      );
      assert.match(homeMetrics.recentMeta, /\b2026\b/, 'Trang chủ đề gần đây phải hiện đủ năm');
      assert.match(homeMetrics.deadlineMsg, /\b2026\b/, 'Trang chủ nhắc lịch phải hiện đủ năm');

      await page.locator('.proactive-bell-btn').click();
      await page.locator('#dialog[open] .proactive-center-head').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#dialog').waitFor({state: 'hidden'});

      if (vp.width === 1280) {
        await page.locator('[data-home-demo][data-demo-cycle="1"][data-demo-phase="complete"]')
          .waitFor({timeout: 21000});
        const demoText = await page.locator('.home-demo-paper').innerText();
        assert.equal(demoText, demoText.normalize('NFC'), 'Văn bản tiếng Việt trong mẫu soạn sẵn phải là NFC');
        assert.match(demoText, /ĐỀ KIỂM TRA/);
        assert.match(demoText, /màng bán thấm theo chiều nào/);
        assert.match(demoText, /Khuếch tán đơn giản/);
      }
      await page.locator('#home-prompt-voice-slot .voice-mic-btn').click();
      await page.getByText('Không tìm thấy micro đang hoạt động trên thiết bị.', {exact: true}).waitFor();

      // Mở + Nhắc lịch -> kiểm mặc định ngày tương lai, min và chặn 01/01/2020
      await page.locator('[data-action="open-new-reminder"]').first().click();
      await page.locator('#new-reminder-form').waitFor({state: 'visible'});
      const remInputMeta = await page.locator('#new-reminder-form input[name="remindAtLocal"]').evaluate((el) => ({
        min: el.getAttribute('min') || '',
        value: el.value || '',
      }));
      assert.ok(remInputMeta.min && remInputMeta.value && remInputMeta.value >= remInputMeta.min);
      assert.ok(new Date(remInputMeta.value).getTime() > Date.now());

      const postsBefore = reminderPostCount;
      await page.locator('#new-reminder-form input[name="title"]').fill('Kiểm tra lịch cũ');
      await page.locator('#new-reminder-form input[name="remindAtLocal"]').fill('2020-01-01T08:00');
      await page.locator('#new-reminder-form button[type="submit"]').click();
      await page.waitForTimeout(200);
      assert.equal(reminderPostCount, postsBefore, 'Không được gửi POST /api/reminders khi chọn ngày 01/01/2020');
      assert.equal(await page.locator('#dialog').evaluate((d) => d.open), true, 'Modal nhắc lịch phải giữ mở kèm cảnh báo');
      const pastWarn = await page.locator('#new-reminder-form [data-reminder-warning]').textContent();
      assert.match(pastWarn || '', /quá khứ|tương lai/i);
      await page.locator('#dialog [data-action="close"]').first().click();

      await page.goto(`${base}/#teaching-tools`, {waitUntil: 'networkidle'});
      await page.locator('.auth-header-avatar').waitFor();
      assert.equal(await page.evaluate(() => {
        const avatar = document.querySelector('.auth-header-avatar').getBoundingClientRect();
        return avatar.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth + 1;
      }), true, 'Công cụ giảng dạy phải hiện đủ nút tài khoản trong viewport');

      if (vp.width === 1280) {
        const matrixCard = page.locator('[data-action="tm-open"]').first();
        if (await matrixCard.count()) {
          await matrixCard.click();
        } else {
          await page.locator('[data-action="tm-new"]').click();
        }
        await page.locator('.tm-editor-page').waitFor();
        await page.locator('.tm-document-header .mach-logo').click();
        await page.locator('#home-prompt-submit').waitFor();
      }

      // B. Kiểm tra trực tiếp Bàn soạn (Workspace): badge chuông, Avatar M, B/I/U, CSS giáo viên/học sinh, Chưa xác nhận, Composer & xung đột/toast
      await page.goto(`${base}/`, {waitUntil: 'networkidle'});
      await page.waitForSelector('.editor-toolbar [data-command="bold"]', {state: 'visible', timeout: 10000});
      await page.waitForSelector('.proactive-bell-badge', {state: 'visible', timeout: 10000});
      await page.waitForSelector('.auth-header-avatar', {state: 'visible', timeout: 10000});

      const wsMetrics = await page.evaluate(() => {
        const vw = window.innerWidth;
        const avatar = document.querySelector('.auth-header-avatar')?.getBoundingClientRect();
        const badge = document.querySelector('.proactive-bell-badge');
        const bell = document.querySelector('.proactive-bell-btn')?.getBoundingClientRect();
        const tb = document.querySelector('.editor-toolbar')?.getBoundingClientRect();
        const bold = document.querySelector('.editor-toolbar [data-command="bold"]')?.getBoundingClientRect();
        const italic = document.querySelector('.editor-toolbar [data-command="italic"]')?.getBoundingClientRect();
        const underline = document.querySelector('.editor-toolbar [data-command="underline"]')?.getBoundingClientRect();
        const saved = document.querySelector('.saved')?.getBoundingClientRect();
        return {
          vw,
          scrollW: document.documentElement.scrollWidth,
          badgePos: badge ? getComputedStyle(badge).position : '',
          bellW: bell?.width || 0,
          avatar: avatar ? {left: avatar.left, right: avatar.right, width: avatar.width} : null,
          savedW: saved?.width || 0,
          tb: tb ? {left: tb.left, right: tb.right} : null,
          bold: bold ? {left: bold.left, right: bold.right, width: bold.width} : null,
          italic: italic ? {left: italic.left, right: italic.right, width: italic.width} : null,
          underline: underline ? {left: underline.left, right: underline.right, width: underline.width} : null,
        };
      });
      assert.equal(wsMetrics.scrollW <= wsMetrics.vw + 1, true, `Workspace ${vp.width} không tràn ngang`);
      assert.equal(wsMetrics.badgePos, 'absolute');
      assert.ok(wsMetrics.bellW <= 36);
      assert.ok(wsMetrics.savedW > 20, '.saved phải hiển thị trên desktop');
      assert.ok(
        wsMetrics.avatar && wsMetrics.avatar.left >= 0 && wsMetrics.avatar.right <= vp.width && wsMetrics.avatar.width >= 24,
        `Avatar M bị cắt/đẩy ở Workspace ${vp.width}: ${JSON.stringify(wsMetrics.avatar)}`,
      );
      for (const [k, r] of [['B', wsMetrics.bold], ['I', wsMetrics.italic], ['U', wsMetrics.underline]]) {
        assert.ok(
          r && wsMetrics.tb && r.left >= wsMetrics.tb.left - 1 && r.right <= wsMetrics.tb.right + 1 && r.right <= vp.width,
          `Nút ${k} bị cắt ở ${vp.width}: ${JSON.stringify(r)} vs toolbar ${JSON.stringify(wsMetrics.tb)}`,
        );
      }

      const assistant = page.locator('.assistant.open');
      if (!(await assistant.isVisible())) {
        await toggleWorkspaceAssistant(page);
      }
      await page.locator('.assistant.open').waitFor();
      await page.locator('.editor-toolbar .priority-more-btn:visible').waitFor();
      const fit = await page.evaluate(() => {
        const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
        const toolbar = box('.editor-toolbar');
        const font = box('#doc-font');
        const more = box('.editor-toolbar .priority-more-btn');
        const pageJump = box('#page-jump');
        const ruler = box('.docs-ruler');
        return {
          fontFits: font?.width >= 95 && font.left >= toolbar.left && font.right <= toolbar.right,
          moreFits: more?.width > 20 && more.right <= toolbar.right + 1,
          separated: pageJump?.top >= ruler?.bottom,
          exportLabel: (() => {
            const label = document.querySelector('.main-footer .workflow-status');
            const rect = label?.getBoundingClientRect();
            const footer = box('.main-footer');
            return label?.textContent.includes('Đã duyệt') && rect.width > 35 && rect.right <= footer.right;
          })(),
        };
      });
      assert.deepEqual(fit, {fontFits: true, moreFits: true, separated: true, exportLabel: true});
      await page.locator('.editor-toolbar .priority-more-btn:visible').click();
      await page.getByText('Liên kết', {exact: true}).first().waitFor({timeout: 5000});
      await page.keyboard.press('Escape');

      if (vp.width === 1280) {
        const details = page.locator('.assistant-body .chat-processing-details').first();
        await details.waitFor();
        assert.equal(await details.getByText('Chi tiết xử lý', {exact: true}).isVisible(), true);
        assert.equal(await details.locator('.chat-provider-meta').isVisible(), false);
        await details.locator('summary').click();
        assert.match(await details.locator('.chat-provider-meta').innerText(), /Ollama · fixture-local-model/);
        await details.locator('summary').click();

        await page.locator('.menubar [data-action="menu"][data-menu="view"]').click();
    await page.locator('.document-menu [data-action="matrix"]').click();
        const matrixDialog = page.locator('#dialog[open]');
        assert.doesNotMatch(await matrixDialog.innerText(), /JSON|Python/);
        assert.equal(await matrixDialog.getByRole('button', {name: 'Tải bản sao ma trận'}).isVisible(), false);
        await matrixDialog.getByRole('button', {name: 'Đọc ma trận từ tệp'}).click();
        const filePicker = page.locator('.matrix-chat-session .matrix-file-import[open] [data-matrix-file]');
        await filePicker.waitFor();
        assert.match(await filePicker.getAttribute('accept'), /\.xlsx/);
        await page.locator('.matrix-chat-session [data-close-plan]').click();
      }

      // Chuyển sang chế độ Đáp án (view-teacher) -> kiểm CSS tô xanh & đọc đủ "Chưa xác nhận"
      await page.locator('.view-tab[data-action="view-teacher"]').click();
      await page.waitForFunction(() => document.body.classList.contains('view-teacher'));
      const teacherUi = await page.evaluate((id1) => {
        const sel = document.querySelector(`#q-${id1} .answer-select`);
        const selRect = sel?.getBoundingClientRect();
        const selCss = sel ? getComputedStyle(sel) : null;
        const opt = document.querySelector('.option.is-correct-option');
        const btn = document.querySelector('.option-answer-btn.is-correct');
        const teacherOptBg = opt ? getComputedStyle(opt).backgroundColor : '';
        const teacherBtnBg = btn ? getComputedStyle(btn).backgroundColor : '';
        document.body.classList.remove('view-teacher');
        const noTeacherOptBg = opt ? getComputedStyle(opt).backgroundColor : '';
        document.body.classList.add('view-teacher');
        return {
          selectedText: sel?.selectedOptions?.[0]?.textContent?.trim() || '',
          selOffsetWidth: sel?.offsetWidth || 0,
          selClientWidth: sel?.clientWidth || 0,
          selScrollWidth: sel?.scrollWidth || 0,
          selMinWidth: selCss?.minWidth || '',
          selMaxWidth: selCss?.maxWidth || '',
          selRectWidth: selRect?.width || 0,
          teacherOptBg,
          teacherBtnBg,
          noTeacherOptBg,
        };
      }, q1Id);
      assert.equal(teacherUi.selectedText, 'Chưa xác nhận');
      assert.equal(teacherUi.selMinWidth, '120px');
      assert.equal(teacherUi.selMaxWidth, '175px');
      assert.ok(teacherUi.selOffsetWidth >= 120, `Ô chọn đáp án quá hẹp (${teacherUi.selOffsetWidth}px)`);
      assert.ok(
        teacherUi.selScrollWidth <= teacherUi.selClientWidth + 1,
        `Chữ trong .answer-select bị cắt: scrollWidth=${teacherUi.selScrollWidth} > clientWidth=${teacherUi.selClientWidth}`,
      );
      assert.notEqual(teacherUi.teacherOptBg, teacherUi.noTeacherOptBg, 'CSS tô xanh chỉ được áp dụng khi body.view-teacher');

      // Kiểm Composer .catalog-thumb rộng linh hoạt và không cắt công thức trên mọi mẫu hiển thị
      await page.locator('.menu-button[data-menu="insert"]').click();
      await page.locator('.studio-insert-menu [data-action="subject-library"]').click();
      await page.locator('.composer-shell .catalog-thumb').first().waitFor({state: 'visible', timeout: 10000});
      const thumbCheck = await page.evaluate(() => {
        const thumbs = [...document.querySelectorAll('.composer-shell .catalog-thumb')];
        const firstCs = getComputedStyle(thumbs[0]);
        const clipped = [];
        for (const thumb of thumbs) {
          const tRect = thumb.getBoundingClientRect();
          const k = thumb.querySelector('.katex');
          if (!k) continue;
          const kRect = k.getBoundingClientRect();
          if (kRect.left < tRect.left - 1.5 || kRect.right > tRect.right + 1.5) {
            clipped.push({
              text: thumb.closest('.catalog-item')?.querySelector('b')?.textContent || '',
              tLeft: Math.round(tRect.left),
              tRight: Math.round(tRect.right),
              kLeft: Math.round(kRect.left),
              kRight: Math.round(kRect.right),
            });
          }
        }
        return {
          count: thumbs.length,
          minWidth: firstCs.minWidth,
          maxWidth: firstCs.maxWidth,
          padding: `${firstCs.paddingTop} ${firstCs.paddingRight}`,
          clipped,
        };
      });
      assert.ok(thumbCheck.count >= 5);
      assert.equal(thumbCheck.minWidth, '78px');
      assert.equal(thumbCheck.maxWidth, '140px');
      assert.deepEqual(thumbCheck.clipped, []);
      await page.locator('.composer-shell .composer-close').click();

      // Kiểm xung đột 409 hiện ⚠ và #toast không che nút Tải bản nháp
      conflictActive = true;
      await page.locator('.header-title').fill(`Xung đột ${vp.width}`);
      await page.locator('.header-title').dispatchEvent('change');
      await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'conflict', {timeout: 10000});
      await page.locator('[data-save-warning] [data-action="backup"]').waitFor({state: 'visible', timeout: 5000});

      const conflictAndToast = await page.evaluate(() => {
        const saved = document.querySelector('.saved');
        const beforeContent = getComputedStyle(saved, '::before').content;
        const savedBg = getComputedStyle(saved).backgroundColor;
        const toastEl = document.getElementById('toast');
        toastEl.textContent = 'Thông báo kiểm chứng góc trên phải';
        toastEl.classList.add('show');
        const tRect = toastEl.getBoundingClientRect();
        const warnBtn = document.querySelector('[data-save-warning] [data-action="backup"]');
        const wRect = warnBtn.getBoundingClientRect();
        const cx = (wRect.left + wRect.right) / 2;
        const cy = (wRect.top + wRect.bottom) / 2;
        const hit = document.elementFromPoint(cx, cy);
        const overlaps =
          Math.min(tRect.right, wRect.right) > Math.max(tRect.left, wRect.left) &&
          Math.min(tRect.bottom, wRect.bottom) > Math.max(tRect.top, wRect.top);
        toastEl.classList.remove('show');
        return {
          beforeContent,
          savedBg,
          toastTop: tRect.top,
          toastRight: tRect.right,
          vw: window.innerWidth,
          overlaps,
          hitIsBackupBtn: hit === warnBtn || warnBtn.contains(hit),
        };
      });
      assert.ok(conflictAndToast.beforeContent.includes('⚠'), `::before phải là ⚠, nhận ${conflictAndToast.beforeContent}`);
      assert.ok(!conflictAndToast.beforeContent.includes('✓'));
      assert.equal(conflictAndToast.overlaps, false, 'Toast không được che nút Tải bản nháp');
      assert.equal(conflictAndToast.hitIsBackupBtn, true, 'Nút Tải bản nháp phải bấm được khi có toast');
      assert.ok(conflictAndToast.toastTop >= 56 && conflictAndToast.toastRight <= vp.width);

      assert.deepEqual(pageErrors, []);
      await page.close();
    }
    conflictActive = false;
    const quickPage = await context.newPage();
    const questions = Array.from({length: 4}, (_, index) => ({
      id: crypto.randomUUID(), v: 1, type: 'mcq', level: 0, topic: 'Đại số',
      stem: 'Tính ' + index + ' + 1.', points: 2.5,
      options: ['1', '2', '3', '4'], answer: index, answerKnown: true,
    }));
    const consentRequests = [];
    await quickPage.route('**/api/exams/*/agent/auto-create', route => {
      const {consentGiven} = route.request().postDataJSON();
      consentRequests.push(consentGiven);
      if (!consentGiven) {
        return route.fulfill({status: 400, json: {
          code: 'consent_required', error: 'Cần xác nhận trước khi gửi nội dung tới AI.',
        }});
      }
      return route.fulfill({json: {
        title: 'Đề Toán 10', subject: 'Toán', grade: '10', questions, totalPoints: 10,
      }});
    });
    await quickPage.goto(`${base}/#home`, {waitUntil: 'networkidle'});
    await quickPage.locator('#home-prompt-input').fill('Tạo đề Toán lớp 10 gồm 4 câu trắc nghiệm');
    await quickPage.locator('#home-prompt-submit').click();
    await quickPage.locator('[data-action="auto-create-consent-retry"]').waitFor();
    assert.deepEqual(consentRequests, [false]);
    assert.equal(await quickPage.locator('.paper .question').count(), 0);
    await quickPage.locator('[data-action="auto-create-consent-retry"]').click();
    await quickPage.locator('.paper-section').filter({hasText: /10(?:,0+)?\s+điểm/}).waitFor();
    assert.deepEqual(consentRequests, [false, true]);
    assert.equal(await quickPage.locator('.paper .question').count(), 4);
    const defaultPaperText = await quickPage.locator('.paper').innerText();
    assert.match(defaultPaperText, /Lớp 10/);
    assert.doesNotMatch(defaultPaperText, /PHÒNG GIÁO DỤC/i);
    const headerInitiallyVisible = await quickPage.locator('.paper .school-column').isVisible();
    await quickPage.locator('[data-action="toggle-web-admin-header"]').click();
    assert.equal(await quickPage.locator('.paper .school-column').isVisible(), !headerInitiallyVisible);
    if (headerInitiallyVisible) await quickPage.locator('[data-action="toggle-web-admin-header"]').click();
    assert.equal(await quickPage.locator('.paper .school-column').isVisible(), true);
    const toast = quickPage.locator('#toast');
    await toast.filter({hasText: 'Đã tự động soạn đề xong'}).waitFor();
    const unobstructed = await quickPage.evaluate(() => {
      const checkUnobstructed = (selector) => {
        const node = document.querySelector(selector);
        if (!node) return false;
        const rect = node.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return Boolean(hit && !hit.closest('#toast') && node.contains(hit));
      };
      return checkUnobstructed('.main-footer .workflow-strip') && checkUnobstructed('.ux-view-tabs [data-action="view-student"]');
    });
    assert.ok(unobstructed, 'Thông báo hoàn tất không che thanh quy trình đáy hay nút Đề (Học sinh)');
    await quickPage.goto(`${base}/#teaching-tools`, {waitUntil: 'networkidle'});
    await quickPage.getByRole('button', {name: 'Mở Ma trận kiểm giao diện'}).click();
    let releaseMatrix;
    const matrixHold = new Promise(resolve => { releaseMatrix = resolve; });
    await quickPage.route('**/api/exams/*/matrix/approve', async route => {
      await matrixHold;
      await route.fulfill({status: 503, json: {error: 'Kiểm hiển thị trạng thái chờ.'}});
    });
    try {
      await quickPage.locator('[data-action="tm-generate"]').click();
      const status = await quickPage.waitForFunction(() => {
        const node = document.querySelector('.matrix-writing-paper[data-phase="running"] .matrix-writing-message span');
        if (!node || !node.getClientRects().length) return false;
        return {text: node.textContent, font: getComputedStyle(node).fontFamily};
      }, {}, {timeout: 6000});
      const running = await status.jsonValue();
      assert.equal(running.text, 'Đang soạn đề theo ma trận…');
      assert.match(running.font, /Segoe UI/);
    } finally {
      releaseMatrix();
    }
    await quickPage.locator('.matrix-writing-paper[data-phase="error"]').waitFor();
    await quickPage.close();
  } finally {
    if (browser) await browser.close();
    proc.kill();
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
});
