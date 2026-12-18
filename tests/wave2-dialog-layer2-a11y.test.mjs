import {openWorkspaceNotebook} from './open-workspace-notebook.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dependency, chromePath} from '../runtime.mjs';
import {blank} from '../assets/ui/core.js';
import {startWorkspaceServer} from './qa-workspace-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Wave 2 Unit: index.html gắn aria-modal="true" cho cả #dialog và #dialog-layer2', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<dialog\b[^>]*id="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /<dialog\b[^>]*id="dialog-layer2"[^>]*aria-modal="true"/);
});

test('Wave 2 Chrome + FastAPI: #dialog và #dialog-layer2 hỗ trợ aria-modal, inert, focus-trap, khôi phục focus & đổi nội dung tại chỗ', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mach-w2-layer2-a11y-'));
  const {base, stop} = await startWorkspaceServer(dataDir);
  let browser;
  try {
    const seedExam = blank('Toán');
    seedExam.id = 'exam-w2-a11y';
    seedExam.title = 'Đề kiểm thử A11y 2 tầng dialog';
    seedExam.grade = '10';
    seedExam.minutes = 45;
    seedExam.assistantSources = ['doc-w2-1'];
    seedExam.docs = [
      {
        id: 'doc-w2-1',
        name: 'Tài liệu mẫu A11y.txt',
        kind: 'text',
        version: 1,
        text: 'Nội dung mẫu cho kiểm thử modal 2 tầng.',
        pages: [{number: 1, text: 'Nội dung mẫu cho kiểm thử modal 2 tầng.'}],
      },
    ];
    seedExam.questions = [
      {
        id: 'q-w2-a11y-1',
        v: 1,
        type: 'mcq',
        topic: 'Hàm số',
        level: 0,
        points: 10,
        stem: 'Cho $f(x) = x + 1$. Tính $f(2)$.',
        options: ['3', '2', '1', '0'],
        answer: 0,
        answerKnown: true,
        explanation: '',
      },
    ];

    const putInit = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {
          version: 1,
          current: seedExam.id,
          exams: [seedExam],
          trash: [],
          prefs: [],
        },
      }),
    });
    assert.equal(putInit.status, 200);

    const {chromium} = await dependency('playwright-core');
    browser = await chromium.launch({headless: true, executablePath: chromePath()});
    const context = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(`${base}/?view=workspace`, {waitUntil: 'domcontentloaded'});
    await page.locator('.paper .question').first().waitFor({state: 'visible', timeout: 10000});

    await openWorkspaceNotebook(page);
    const openSourcesBtn = page.locator('.notebook-summary [data-action="assistant-sources"]').first();
    await openSourcesBtn.waitFor({state: 'visible', timeout: 10000});
    await openSourcesBtn.focus();
    await openSourcesBtn.click();
    await page.locator('#dialog #assistant-source-form').waitFor({state: 'visible'});
    await page.waitForTimeout(50);

    const layer1OpenState = await page.evaluate(() => {
      const d1 = document.getElementById('dialog');
      const d2 = document.getElementById('dialog-layer2');
      return {
        d1Open: Boolean(d1?.open),
        d1AriaModal: d1?.getAttribute('aria-modal'),
        d1Inert: Boolean(d1?.inert),
        d2AriaModal: d2?.getAttribute('aria-modal'),
        activeInsideD1: Boolean(d1?.contains(document.activeElement)),
      };
    });
    assert.equal(layer1OpenState.d1Open, true);
    assert.equal(layer1OpenState.d1AriaModal, 'true');
    assert.equal(layer1OpenState.d1Inert, false);
    assert.equal(layer1OpenState.d2AriaModal, 'true');
    assert.equal(layer1OpenState.activeInsideD1, true);

    // Kiểm tra Shift+Tab trên #dialog khi settleDialogFocus đặt focus vào #dialog-title cũng xoay vòng trong #dialog
    await page.keyboard.press('Shift+Tab');
    const layer1ShiftFromTitle = await page.evaluate(() => {
      const d1 = document.getElementById('dialog');
      return Boolean(d1?.contains(document.activeElement) && document.activeElement !== d1);
    });
    assert.equal(layer1ShiftFromTitle, true, 'Shift+Tab khi focus ở #dialog-title phải giữ focus bên trong #dialog');

    // 1) Mở #dialog-layer2 từ #assistant-source-form -> kiểm tra aria-modal, #dialog2-title và #dialog.inert === true
    const pickerTrigger = page.locator('#assistant-source-form [data-open-lesson-picker], #assistant-source-form [data-action="lesson-sources"]').first();
    await pickerTrigger.focus();
    await pickerTrigger.click();
    await page.locator('#dialog-layer2[open] #lesson-picker').waitFor({state: 'visible', timeout: 10000});

    const layer2State = await page.evaluate(() => {
      const d1 = document.getElementById('dialog');
      const d2 = document.getElementById('dialog-layer2');
      const title2 = document.getElementById('dialog2-title');
      return {
        d2Open: Boolean(d2?.open),
        d2AriaModal: d2?.getAttribute('aria-modal'),
        d2LabelledBy: d2?.getAttribute('aria-labelledby'),
        hasTitle2: Boolean(title2 && d2?.contains(title2) && title2.textContent.trim().length > 0),
        d1Open: Boolean(d1?.open),
        d1Inert: Boolean(d1?.inert),
        activeInsideD2: Boolean(d2?.contains(document.activeElement)),
      };
    });
    assert.equal(layer2State.d2Open, true);
    assert.equal(layer2State.d2AriaModal, 'true');
    assert.equal(layer2State.d2LabelledBy, 'dialog2-title');
    assert.equal(layer2State.hasTitle2, true, 'Phải có #dialog2-title trong #dialog-layer2');
    assert.equal(layer2State.d1Open, true);
    assert.equal(layer2State.d1Inert, true, '#dialog phải đặt inert=true khi #dialog-layer2 đang mở');
    assert.equal(layer2State.activeInsideD2, true, 'Focus ban đầu phải nằm trong #dialog-layer2');

    // 2) Focus trap trong #dialog-layer2: Tab (last -> first), Shift+Tab (first -> last), và Shift+Tab khi focus đang ở chính #dialog-layer2
    const edgeInfo = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      const sel = 'a[href]:not([tabindex="-1"]),button:not([disabled]):not([tabindex="-1"]),input:not([disabled]):not([tabindex="-1"]),select:not([disabled]):not([tabindex="-1"]),textarea:not([disabled]):not([tabindex="-1"]),summary:not([tabindex="-1"]),[tabindex]:not([tabindex="-1"])';
      const isHiddenDetails = el => {
        let cur = el.parentElement;
        while (cur && cur.tagName !== 'DIALOG') {
          if (cur.tagName === 'DETAILS' && !cur.hasAttribute('open')) {
            if (el.tagName !== 'SUMMARY' || el.parentElement !== cur) return true;
          }
          cur = cur.parentElement;
        }
        return false;
      };
      const focusables = [...d2.querySelectorAll(sel)].filter(el => {
        if (el.disabled || el.hasAttribute('hidden') || el.closest('[hidden],[inert]') || el.getAttribute('tabindex') === '-1' || isHiddenDetails(el)) return false;
        if (getComputedStyle(el).visibility === 'hidden') return false;
        return el.offsetParent !== null || el.getClientRects().length > 0;
      });
      const first = focusables[0];
      const last = focusables.at(-1);
      last.focus();
      return {
        count: focusables.length,
        firstAction: first?.getAttribute('data-action') || first?.tagName,
        lastTag: last?.tagName,
        lastText: last?.textContent?.trim() || '',
        isLastFocused: document.activeElement === last,
      };
    });
    assert.ok(edgeInfo.count >= 2, `Cần >= 2 phần tử focus được trong #dialog-layer2, nhận ${edgeInfo.count}`);
    assert.equal(edgeInfo.firstAction, 'close-top-modal');
    assert.equal(edgeInfo.isLastFocused, true);

    await page.keyboard.press('Tab');
    const afterForwardWrap = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      return {
        insideD2: Boolean(d2?.contains(document.activeElement)),
        notD2Self: document.activeElement !== d2,
        action: document.activeElement?.getAttribute('data-action') || '',
      };
    });
    assert.equal(afterForwardWrap.insideD2, true);
    assert.equal(afterForwardWrap.notD2Self, true);
    assert.equal(afterForwardWrap.action, 'close-top-modal', 'Tab tại phần tử cuối phải quay về phần tử đầu trong #dialog-layer2');

    await page.keyboard.press('Shift+Tab');
    const afterBackwardWrap = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      return {
        insideD2: Boolean(d2?.contains(document.activeElement)),
        notD2Self: document.activeElement !== d2,
        tag: document.activeElement?.tagName,
        text: document.activeElement?.textContent?.trim() || '',
      };
    });
    assert.equal(afterBackwardWrap.insideD2, true);
    assert.equal(afterBackwardWrap.notD2Self, true);
    assert.equal(afterBackwardWrap.text, edgeInfo.lastText, 'Shift+Tab tại phần tử đầu phải quay về phần tử cuối trong #dialog-layer2');

    const focusedSelf = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      d2.focus();
      return document.activeElement === d2;
    });
    assert.equal(focusedSelf, true, '#dialog-layer2 phải focus được theo chương trình (tabindex="-1")');

    await page.keyboard.press('Shift+Tab');
    const afterSelfShiftTab = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      return {
        insideD2: Boolean(d2?.contains(document.activeElement)),
        notD2Self: document.activeElement !== d2,
        text: document.activeElement?.textContent?.trim() || '',
      };
    });
    assert.equal(afterSelfShiftTab.insideD2, true, 'Shift+Tab khi focus đang ở #dialog-layer2 phải giữ focus trong #dialog-layer2');
    assert.equal(afterSelfShiftTab.notD2Self, true);
    assert.equal(afterSelfShiftTab.text, edgeInfo.lastText);

    await page.evaluate(() => document.getElementById('dialog-layer2').focus());
    await page.keyboard.press('Tab');
    const afterSelfTab = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      return {
        insideD2: Boolean(d2?.contains(document.activeElement)),
        action: document.activeElement?.getAttribute('data-action') || '',
      };
    });
    assert.equal(afterSelfTab.insideD2, true, 'Tab khi focus đang ở #dialog-layer2 phải đưa focus vào phần tử đầu');
    assert.equal(afterSelfTab.action, 'close-top-modal');

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Tab');
    const afterBodyBlurTab = await page.evaluate(() => {
      const d2 = document.getElementById('dialog-layer2');
      return {
        insideD2: Boolean(d2?.contains(document.activeElement)),
        notBody: document.activeElement !== document.body,
        action: document.activeElement?.getAttribute('data-action') || '',
      };
    });
    assert.equal(afterBodyBlurTab.insideD2, true);
    assert.equal(afterBodyBlurTab.notBody, true);
    assert.equal(afterBodyBlurTab.action, 'close-top-modal');

    // 3) Escape lần 1 chỉ đóng #dialog-layer2, giữ #dialog mở, gỡ #dialog.inert và khôi phục focus về nút mở trong #dialog; Escape lần 2 mới đóng #dialog
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog-layer2')?.open && !document.getElementById('dialog')?.inert, null, {timeout: 5000});

    const afterFirstEsc = await page.evaluate(() => {
      const d1 = document.getElementById('dialog');
      const d2 = document.getElementById('dialog-layer2');
      const trigger = d1?.querySelector('#assistant-source-form [data-open-lesson-picker], #assistant-source-form [data-action="lesson-sources"]');
      return {
        d2Open: Boolean(d2?.open),
        d1Open: Boolean(d1?.open),
        d1Inert: Boolean(d1?.inert),
        restoredToTrigger: document.activeElement === trigger,
        activeAction: document.activeElement?.getAttribute?.('data-action') || '',
      };
    });
    assert.equal(afterFirstEsc.d2Open, false);
    assert.equal(afterFirstEsc.d1Open, true);
    assert.equal(afterFirstEsc.d1Inert, false);
    assert.equal(afterFirstEsc.restoredToTrigger, true, `Escape lần 1 phải trả focus về nút mở trong #dialog: ${JSON.stringify(afterFirstEsc)}`);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open, null, {timeout: 5000});
    const afterSecondEsc = await page.evaluate(() => {
      const d1 = document.getElementById('dialog');
      const btn = document.querySelector('.notebook-summary [data-action="assistant-sources"]');
      return {
        d1Open: Boolean(d1?.open),
        d1Inert: Boolean(d1?.inert),
        restoredToPageTrigger: document.activeElement === btn,
      };
    });
    assert.equal(afterSecondEsc.d1Open, false);
    assert.equal(afterSecondEsc.d1Inert, false);
    assert.equal(afterSecondEsc.restoredToPageTrigger, true, 'Escape lần 2 phải đóng #dialog và trả focus về nút mở ban đầu');

    // 4) Đổi nội dung tại chỗ khi #dialog đang mở (modal() gọi đè trên #dialog) giữ focus nằm gọn trong #dialog
    await openSourcesBtn.click();
    await page.locator('#dialog #assistant-source-form').waitFor({state: 'visible'});
    await page.locator('#assistant-source-form [data-action="import-doc"]').click();
    await page.locator('#dialog #mvp-paste').waitFor({state: 'visible'});

    const afterInPlaceReplace = await page.evaluate(() => {
      const d1 = document.getElementById('dialog');
      return {
        d1Open: Boolean(d1?.open),
        d1Inert: Boolean(d1?.inert),
        activeTag: document.activeElement?.tagName || '',
        notBody: document.activeElement !== document.body,
        insideD1: Boolean(d1?.contains(document.activeElement)),
        title: document.getElementById('dialog-title')?.textContent?.trim() || '',
      };
    });
    assert.equal(afterInPlaceReplace.d1Open, true);
    assert.equal(afterInPlaceReplace.d1Inert, false);
    assert.equal(afterInPlaceReplace.notBody, true, 'Đổi nội dung tại chỗ không được rơi focus về document.body');
    assert.equal(afterInPlaceReplace.insideD1, true, `Focus sau modal() gọi đè phải nằm trong #dialog: ${JSON.stringify(afterInPlaceReplace)}`);
    assert.match(afterInPlaceReplace.title, /Thêm tài liệu vào đề/);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('dialog')?.open, null, {timeout: 5000});
    const afterInPlaceEsc = await page.evaluate(() => {
      const btn = document.querySelector('.notebook-summary [data-action="assistant-sources"]');
      return document.activeElement === btn;
    });
    assert.equal(afterInPlaceEsc, true, 'Escape sau khi đổi nội dung tại chỗ vẫn khôi phục focus về nút mở #dialog ban đầu');

    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      stop();
      fs.rmSync(dataDir, {recursive: true, force: true});
    }
  }
});
