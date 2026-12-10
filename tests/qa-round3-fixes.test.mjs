import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {commit, undo, redo} from '../core.js';
import {buildStudioCreatePayload} from '../studio-panel.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function countImportant(relPath) {
  const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  return (src.match(/!important/g) || []).length;
}

test('Round 3 unit: buildStudioCreatePayload xử lý sourceSendConsent đúng cho chế độ cục bộ và AI', () => {
  const doc = {
    id: 'doc-1',
    name: 'Tai_lieu.txt',
    version: 1,
    kind: 'text',
    text: 'Nội dung kiến thức chuẩn.',
    pages: [{number: 1, text: 'Nội dung kiến thức chuẩn.'}],
  };
  const examNoConsent = {
    id: '33333333-3333-4333-8333-333333333333',
    subject: 'Toán',
    grade: '10',
    sourceSendConsent: false,
    strictTeacherOnly: true,
    assistantSources: ['doc-1'],
    docs: [doc],
  };

  const localPayload = buildStudioCreatePayload(examNoConsent, 'draft_quiz', {useAi: false});
  assert.equal(Object.hasOwn(localPayload, 'sourceSendConsent'), false);
  assert.equal(localPayload.useAi, false);

  const localWithConsent = buildStudioCreatePayload({...examNoConsent, sourceSendConsent: true}, 'draft_quiz', {useAi: false});
  assert.equal(localWithConsent.sourceSendConsent, true);

  const aiNoConsent = buildStudioCreatePayload(examNoConsent, 'draft_quiz', {useAi: true});
  assert.equal(aiNoConsent.useAi, true);
  assert.equal(aiNoConsent.sourceSendConsent, false);
});

test('Round 3 unit: core commit/undo/redo bảo toàn revision số nguyên khi snapshot thiếu revision', () => {
  const exam = {
    id: 'exam-rev-guard',
    revision: 3,
    questions: [{id: 'q1', type: 'essay', stem: 'Câu 1'}],
    undo: [{label: 'cũ thiếu revision', questions: [{id: 'q1', type: 'essay', stem: 'Câu 0'}]}],
    redo: [{label: 'redo thiếu revision', questions: [{id: 'q1', type: 'essay', stem: 'Câu 2'}]}],
    history: [{at: 1, label: 'legacy'}],
  };

  commit(exam, 'Sửa thân câu', e => {
    e.questions[0].stem = 'Câu 1 mới';
  });
  assert.equal(Number.isInteger(exam.revision) && exam.revision >= 4, true);

  undo(exam);
  assert.equal(Number.isInteger(exam.revision) && !Number.isNaN(exam.revision), true);

  redo(exam);
  assert.equal(Number.isInteger(exam.revision) && !Number.isNaN(exam.revision), true);
});

test('Round 3 unit: giữ ngân sách !important theo đúng ràng buộc repo', () => {
  const tokens = countImportant('assets/tokens.css');
  const layout = countImportant('assets/layout.css');
  const paper = countImportant('assets/paper.css');
  const notebook = countImportant('assets/notebook.css');
  const darkSurfaces = countImportant('assets/dark-surfaces.css');
  const home = countImportant('home.js');

  assert.ok(tokens + layout + paper < 30, `Tổng !important phải < 30 (hiện ${tokens + layout + paper})`);
  assert.equal(notebook, 0);
  assert.equal(darkSurfaces, 0);
  assert.equal(home, 0);
});

test('Round 3 E2E (Chrome + FastAPI): Studio nền, Ctrl+Y bền vững, responsive 390/768/961/1280 và Esc/focus', async () => {
  const dataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mach-round3-'));
  const server = await startWorkspaceServer(dataDir);
  const {base, stop} = server;
  let browser;
  try {
    const examId = '33333333-3333-4333-8333-333333333333';
    const exam2Id = '33333333-3333-4333-8333-333333333334';
    const qOrig1 = '44444444-4444-4444-8444-444444444441';
    const qOrig2 = '44444444-4444-4444-8444-444444444442';

    const richText = [
      'Định lí Pythagore phát biểu rằng trong một tam giác vuông, bình phương cạnh huyền bằng tổng bình phương hai cạnh góc vuông.',
      'Tổng ba góc trong một tam giác phẳng luôn bằng 180 độ.',
      'Đường trung bình của tam giác song song với cạnh thứ ba và bằng nửa cạnh ấy.',
      'Trọng tâm của tam giác là giao điểm của ba đường trung tuyến và cách mỗi đỉnh một khoảng bằng 2/3 độ dài đường trung tuyến đi qua đỉnh ấy.',
      'Đường tròn ngoại tiếp tam giác vuông có tâm là trung điểm cạnh huyền.',
    ].join('\n');

    const seedExam = {
      id: examId,
      revision: 1,
      title: 'Đề kiểm thử Round 3 Studio và Responsive',
      subject: 'Toán',
      grade: '10',
      minutes: 45,
      school: 'TRƯỜNG THPT MẪU',
      department: 'SỞ GD&ĐT MẪU',
      workflowStatus: 'draft',
      instructions: 'Đọc kỹ đề.',
      sample: false,
      sourceSendConsent: false,
      strictTeacherOnly: true,
      matrixConfirmed: true,
      matrix: [],
      assistantSources: ['doc-r3-1'],
      docs: [
        {
          id: 'doc-r3-1',
          name: 'Hinh_hoc_10_on_tap.txt',
          kind: 'text',
          version: 1,
          text: richText,
          pages: [{number: 1, text: richText}],
        },
      ],
      questions: [
        {
          id: qOrig1,
          v: 1,
          type: 'essay',
          stem: 'Câu gốc 1: Nêu định nghĩa đường trung bình của tam giác.',
          options: [],
          answer: null,
          answerKnown: false,
          explanation: '',
          topic: 'Hình học',
          level: 0,
        },
        {
          id: qOrig2,
          v: 1,
          type: 'mcq',
          stem: 'Câu gốc 2: Tổng ba góc của một tam giác phẳng bằng bao nhiêu độ?',
          options: ['180 độ', '90 độ', '360 độ', '270 độ'],
          answer: 0,
          answerKnown: true,
          explanation: 'Tổng ba góc bằng 180 độ.',
          topic: 'Hình học',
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

    const extraExams = Array.from({length: 6}, (_, idx) => ({
      ...seedExam,
      id: `33333333-3333-4333-8333-33333333333${idx + 4}`,
      title: `Đề mẫu thư viện số ${idx + 2}`,
      questions: [{...seedExam.questions[0], id: `44444444-4444-4444-8444-44444444444${idx + 3}`}],
    }));

    const kvRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: examId, exams: [seedExam, ...extraExams], prefs: []}}),
    });
    assert.ok(kvRes.ok, 'Seed kv state thất bại');

    browser = await dependency('playwright-core').chromium.launch({headless: true, executablePath: chromePath()});
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('dialog', dialog => dialog.accept());

    const studioStatuses = [];
    page.on('response', res => {
      if (res.url().includes('/studio') && res.request().method() === 'POST') {
        studioStatuses.push(res.status());
      }
    });

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'networkidle'});
    await page.locator('.paper .question').first().waitFor();
    assert.equal(await page.locator('.paper .question').count(), 2);

    // Đảm bảo mở panel Trợ lý bên phải (316px) ở 1280x720
    if (await page.locator('.workspace.chat-hidden').count()) {
      await page.locator('header.top [data-action="toggle-ai"]').click();
      await page.waitForFunction(() => !document.querySelector('.workspace.chat-hidden'));
    }

    // 1. Các nút nguồn cũ đã bỏ; hàng thao tác hiện tại không được tràn panel.
    const sgkPillCheck = await page.evaluate(() => {
      const aside = document.querySelector('aside.assistant');
      const pills = [...document.querySelectorAll('.compose-bottom button, .compose-bottom select:not([hidden])')].filter(el => el.getBoundingClientRect().width > 0);
      const asideRect = aside?.getBoundingClientRect();
      return {
        hasAside: Boolean(asideRect && asideRect.width > 0),
        pillCount: pills.length,
        overflows: pills
          .filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > Math.min(window.innerWidth, asideRect.right) + 1 || el.scrollWidth > el.clientWidth + 2);
          })
          .map(el => el.textContent?.trim()),
      };
    });
    assert.ok(sgkPillCheck.hasAside && sgkPillCheck.pillCount >= 1);
    assert.equal(await page.locator('.assistant-source-toggles .source-toggle-pill').count(),0);
    assert.deepEqual(sgkPillCheck.overflows, [], 'Pill nguồn tài liệu ở 1280x720 không được tràn mép phải');

    // 2. Studio: tạo học liệu khi sourceSendConsent=false và chuyển tab khi request đang chạy -> KHÔNG tự mở viewer, cập nhật badge & toast
    let delayedOnce = false;
    await page.route('**/api/exams/*/studio?*', async route => {
      if (!delayedOnce && route.request().method() === 'POST') {
        delayedOnce = true;
        await delay(400);
      }
      await route.continue();
    });

    await page.locator('.sidebar .tabs [data-studio-tab]').click();
    await page.locator('[data-studio-create="draft_quiz"]').waitFor();
    await page.locator('[data-studio-create="draft_quiz"]').click();
    await page.locator('.sidebar .tabs [data-tab="outline"]').click();

    await page.waitForFunction(
      () => document.querySelector('.sidebar .tabs [data-studio-tab-count]')?.textContent?.trim() === '1',
      {timeout: 10000},
    );
    assert.deepEqual(studioStatuses, [201], 'Tạo Studio cục bộ khi chưa bật sourceSendConsent phải trả 201 (không 403)');
    assert.equal(await page.locator('.studio-viewer').count(), 0, 'Đang ở tab Mục lục thì KHÔNG được tự bật .studio-viewer');

    // 3. apply-quiz -> Ctrl+Z (kể cả khi focus đang trên checkbox) -> Ctrl+Y -> Đã lưu -> reload()
    await page.locator('.sidebar .tabs [data-studio-tab]').click();
    await page.locator('[data-studio-open]').first().click();
    await page.locator('[data-studio-apply-quiz]').waitFor();
    await page.locator('[data-studio-apply-quiz]').click();

    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length > 2, {timeout: 10000});
    const appliedCount = await page.locator('.paper .question').count();
    if (await page.locator('.studio-viewer [data-studio-viewer-close]').count()) {
      await page.locator('.studio-viewer [data-studio-viewer-close]').click();
    }
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    // Focus vào checkbox nguồn hiện tại rồi bấm Ctrl+Z và Ctrl+Y.
    await page.locator('.sidebar [data-notebook-tab]').click();
    await page.locator('.notebook-source-list input[type="checkbox"]:not(:disabled)').first().focus();
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('.paper .question').length === 2, {timeout: 10000});

    await page.keyboard.press('Control+y');
    await page.waitForFunction(
      expected => document.querySelectorAll('.paper .question').length === expected,
      appliedCount,
      {timeout: 10000},
    );
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});

    // Chờ nhẹ đảm bảo PUT cuối cùng khớp state xong trước reload
    await page.waitForTimeout(250);
    await page.locator('header.top .saved[data-save-state="saved"]').waitFor({timeout: 10000});
    await page.reload({waitUntil: 'networkidle'});
    await page.locator('.paper .question').first().waitFor();
    assert.equal(await page.locator('.paper .question').count(), appliedCount, 'Sau Ctrl+Y -> Đã lưu -> reload phải giữ đúng số câu');
    assert.equal(await page.locator(`#q-${qOrig1}`).count(), 1, 'Phải bảo toàn UUID câu gốc 1 sau reload');
    assert.equal(await page.locator(`#q-${qOrig2}`).count(), 1, 'Phải bảo toàn UUID câu gốc 2 sau reload');

    // 4. Bàn phím & Esc: .saved focus ring (Sáng/Tối), Tệp Esc, Mở rộng Esc, Ngân hàng câu hỏi Esc lần 1
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
      await page.locator('header.top .header-title').focus();
      let focusedSaved = false;
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press('Tab');
        focusedSaved = await page.evaluate(() => document.activeElement?.matches?.('header.top .saved[data-action="history"]') || false);
        if (focusedSaved) break;
      }
      assert.equal(focusedSaved, true, `Phải Tab được vào .saved ở chế độ ${theme}`);
      const outlineInfo = await page.evaluate(() => {
        const el = document.querySelector('header.top .saved[data-action="history"]');
        const cs = getComputedStyle(el);
        return {style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) || 0};
      });
      assert.ok(outlineInfo.style !== 'none' && outlineInfo.width >= 2, `.saved:focus-visible ở ${theme} phải có viền focus >= 2px`);
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

    await page.locator('[data-menu="file"]').click();
    await page.locator('.floating-panel.document-menu').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.floating-panel.document-menu').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.menu), 'file', 'Esc khỏi menu Tệp phải trả focus về nút Tệp');

    await page.locator('details.teaching-nav > summary').click();
    await page.locator('details.teaching-nav[open]').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('details.teaching-nav[open]').count(), 0);
    assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest?.('details.teaching-nav > summary'))), true, 'Esc khỏi Mở rộng phải trả focus về summary');

    if (await page.locator('.editor-toolbar [data-editor-spacing]:visible').count()) {
      await page.locator('.editor-toolbar [data-editor-spacing]:visible').click();
      await page.locator('.editor-spacing-menu').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.editor-spacing-menu').count(), 0);
      assert.equal(await page.evaluate(() => Boolean(document.activeElement?.hasAttribute?.('data-editor-spacing'))), true, 'Esc khỏi menu giãn dòng phải trả focus về nút mở');
    }

    await page.locator('header.top .design-rail [data-action="question-bank"]').click();
    await page.locator('#qbank-search').waitFor();
    await page.locator('#qbank-search').fill('hình');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#dialog[open]'), {timeout: 5000});
    assert.equal(await page.locator('#dialog[open]').count(), 0, 'Nhấn Esc lần đầu trong #qbank-search phải đóng #dialog ngay');
    assert.equal(await page.locator('#qbank-search').isVisible(), false, 'Ngân hàng câu hỏi phải ẩn sau 1 lần Esc');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.action), 'question-bank', 'Đóng Ngân hàng câu hỏi bằng Esc phải trả focus về nút mở');

    // 5. 768x720 (Sáng & Tối) và 961x720 (Sáng, kèm mở AI để ép Priority+): media-tool không cắt/đè color-tools, ⋮ không bị ruler-toggle che
    for (const [w, h, theme, withAi] of [[768, 720, 'light', false], [768, 720, 'dark', false], [961, 720, 'light', true]]) {
      await page.setViewportSize({width: w, height: h});
      await page.evaluate(t => {
        document.documentElement.setAttribute('data-theme', t);
        window.dispatchEvent(new Event('resize'));
      }, theme);
      if (withAi && (await page.locator('.workspace.chat-hidden').count())) {
        await page.locator('header.top [data-action="toggle-ai"]').click();
      }
      await page.waitForTimeout(200);

      const tbCheck = await page.evaluate(() => {
        const media = document.querySelector('.editor-toolbar button.media-tool');
        const color = document.querySelector('.editor-toolbar .color-tools');
        const more = document.querySelector('.editor-toolbar .priority-more-toolbar-btn');
        const mediaRect = media?.getBoundingClientRect();
        const colorRect = color?.getBoundingClientRect();
        const moreRect = more?.getBoundingClientRect();
        const mediaHidden = !media || media.dataset.priorityHidden || getComputedStyle(media).display === 'none';
        let moreObscuredByRuler = false;
        let moreVisible = false;
        if (more && !more.hidden && moreRect && moreRect.width > 0) {
          moreVisible = true;
          const hit = document.elementFromPoint(moreRect.left + moreRect.width / 2, moreRect.top + moreRect.height / 2);
          moreObscuredByRuler = Boolean(hit?.closest?.('button.ruler-toggle'));
        }
        return {
          mediaHidden: Boolean(mediaHidden),
          mediaClipped: !mediaHidden && media.scrollWidth > media.clientWidth + 1,
          mediaOverlapsColor: !mediaHidden && Boolean(colorRect && mediaRect.right > colorRect.left + 1),
          moreVisible,
          moreObscuredByRuler,
        };
      });
      assert.equal(tbCheck.mediaClipped, false, `media-tool không được cắt chữ ở ${w}x${h} (${theme})`);
      assert.equal(tbCheck.mediaOverlapsColor, false, `media-tool không được đè lên color-tools ở ${w}x${h} (${theme})`);
      if (withAi) assert.equal(tbCheck.moreVisible, true, `Nút ⋮ phải xuất hiện khi thanh công cụ hẹp ở ${w}x${h}`);
      assert.equal(tbCheck.moreObscuredByRuler, false, `Nút ⋮ không được bị button.ruler-toggle che ở ${w}x${h} (${theme})`);
    }

    // 6. Resize desktop (AI mở ở 961x720) -> mobile 390x844 -> 768x720 không giữ cột AI rỗng ép toolbar
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(180);
    const syncedMobile = await page.evaluate(() => ({
      hasOpen: Boolean(document.querySelector('aside.assistant.open')),
      hasChatHidden: Boolean(document.querySelector('.workspace.chat-hidden')),
    }));
    assert.equal(syncedMobile.hasOpen, false);
    assert.equal(syncedMobile.hasChatHidden, true, 'Thu từ desktop xuống 390px phải gắn .chat-hidden lên .workspace');

    await page.setViewportSize({width: 768, height: 720});
    await page.waitForTimeout(200);
    const backDesktop = await page.evaluate(() => ({
      hasOpen: Boolean(document.querySelector('aside.assistant.open')),
      hasChatHidden: Boolean(document.querySelector('.workspace.chat-hidden')),
      toolbarWidth: document.querySelector('.editor-toolbar')?.getBoundingClientRect().width || 0,
    }));
    assert.equal(backDesktop.hasOpen, false);
    assert.equal(backDesktop.hasChatHidden, true, 'Phóng từ 390px lên 768px phải giữ .workspace.chat-hidden đồng bộ');
    assert.ok(backDesktop.toolbarWidth >= 550, `Thanh công cụ 768px sau khi về từ mobile không bị ép (${backDesktop.toolbarWidth}px)`);

    // Bấm Hỏi AI 1 lần phải mở lại ngay (assistantOpen đồng bộ về false)
    await page.locator('header.top [data-action="toggle-ai"]').click();
    assert.equal(await page.locator('aside.assistant.open').count(), 1, 'Nút Hỏi AI phải mở lại ngay ở lần bấm đầu tiên');

    // 7. 390x844 (Sáng & Tối): ẩn document-bar/ruler, design-rail không cắt Mở rộng, Kho đề 7 thẻ không bị bẹp 13px
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({width: 390, height: 844});
      await page.evaluate(t => {
        document.documentElement.setAttribute('data-theme', t);
        window.dispatchEvent(new Event('resize'));
      }, theme);
      await page.waitForTimeout(180);

      const mobileWs = await page.evaluate(() => {
        const docBar = document.querySelector('.workspace .document-bar');
        const ruler = document.querySelector('.workspace .document-bar .ruler');
        const directMoRong = document.querySelector('details.teaching-nav > summary');
        const moreHeader = document.querySelector('header.top [data-priority-more="header"]');
        const moRong = directMoRong?.getBoundingClientRect().width ? directMoRong : moreHeader;
        const moRongRect = moRong?.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          docBarHeight: docBar ? docBar.getBoundingClientRect().height : 0,
          rulerDisplay: ruler ? getComputedStyle(ruler).display : 'none',
          moRongWidth: moRongRect?.width || 0,
          moRongHeight: moRongRect?.height || 0,
          moRongRect: moRongRect?.toJSON(),
          moRongClipped: !moRongRect || moRongRect.left < -1 || moRongRect.right > window.innerWidth + 1,
        };
      });
      assert.equal(mobileWs.overflowX, false, `Mobile 390x844 (${theme}) không được tràn ngang`);
      assert.equal(mobileWs.docBarHeight, 0, `Mobile 390x844 (${theme}) phải ẩn .document-bar`);
      assert.equal(mobileWs.rulerDisplay, 'none', `Mobile 390x844 (${theme}) phải ẩn .ruler`);
      assert.ok(mobileWs.moRongWidth > 20 && mobileWs.moRongHeight >= 40, `Nút Mở rộng trên mobile (${theme}) phải đạt kích thước chạm >= 40px`);
      assert.equal(mobileWs.moRongClipped, false, `Nút Mở rộng trên mobile (${theme}) không được bị cắt khỏi 390px: ${JSON.stringify(mobileWs)}`);
    }

    // Mở Kho đề với đủ 7 đề tại 390x844: không thẻ nào bị bẹp, cuộn mượt và checkbox không đè chữ TRƯỜNG THPT
    const directLib = page.locator('header.top .design-rail [data-action="library"]');
    if (await directLib.isVisible()) {
      await directLib.click();
    } else {
      await page.locator('header.top [data-priority-more="header"]').click();
      await page.locator('.priority-more-popover .priority-more-item').filter({hasText: /kho đề/i}).first().click();
    }
    await page.locator('.wb-library-card .wb-exam-preview').first().waitFor();
    const libCheck = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.wb-library-card')];
      const first = cards[0];
      const last = cards[cards.length - 1];
      const modalBody = document.querySelector('dialog#dialog .modal-body');
      const chk = first?.querySelector('.wb-library-check')?.getBoundingClientRect();
      const preview = first?.querySelector('.wb-exam-preview');
      const padTop = preview ? parseFloat(getComputedStyle(preview).paddingTop) || 0 : 0;
      const previewRect = preview?.getBoundingClientRect();
      const firstInfo = first?.querySelector('.wb-library-info')?.getBoundingClientRect();
      const firstBtn = first?.querySelector('.buttons button')?.getBoundingClientRect();
      const lastBtn = last?.querySelector('.buttons button')?.getBoundingClientRect();
      return {
        cardCount: cards.length,
        firstCardHeight: first?.getBoundingClientRect().height || 0,
        lastCardHeight: last?.getBoundingClientRect().height || 0,
        firstInfoHeight: firstInfo?.height || 0,
        firstBtnHeight: firstBtn?.height || 0,
        lastBtnHeight: lastBtn?.height || 0,
        bodyScrollable: modalBody ? modalBody.scrollHeight > modalBody.clientHeight : false,
        padTop,
        checkBottomRel: chk && previewRect ? chk.bottom - previewRect.top : 999,
      };
    });
    assert.equal(libCheck.cardCount, 7, 'Kho đề phải hiển thị đủ 7 đề đã tạo');
    assert.ok(libCheck.firstCardHeight >= 260, `Thẻ đầu Kho đề 390x844 không được bị bẹp (${libCheck.firstCardHeight}px)`);
    assert.ok(libCheck.lastCardHeight >= 260, `Thẻ cuối Kho đề 390x844 không được bị bẹp (${libCheck.lastCardHeight}px)`);
    assert.ok(libCheck.firstInfoHeight >= 20, `Tiêu đề thẻ Kho đề phải hiển thị rõ (${libCheck.firstInfoHeight}px)`);
    assert.ok(libCheck.firstBtnHeight >= 30 && libCheck.lastBtnHeight >= 30, 'Nút Mở trong thẻ Kho đề phải đủ cao để bấm');
    assert.equal(libCheck.bodyScrollable, true, 'Kho đề 7 thẻ ở 390x844 phải cuộn được trong .modal-body');
    assert.ok(libCheck.padTop >= libCheck.checkBottomRel + 4, `Padding trên .wb-exam-preview (${libCheck.padTop}px) phải chừa chỗ rõ ràng dưới checkbox (${libCheck.checkBottomRel}px)`);

    assert.deepEqual(pageErrors, [], `Không được phát sinh lỗi JS runtime: ${pageErrors.join('; ')}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      await fs.promises.rm(dataDir, {recursive: true, force: true});
    }
  }
});
