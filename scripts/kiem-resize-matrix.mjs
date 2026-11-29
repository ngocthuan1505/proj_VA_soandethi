import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

const ROOT = process.cwd();
const PYTHON_EXE = process.env.QA_PYTHON || path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

const VIEWPORTS = [
  {name: '1024x768', width: 1024, height: 768},
  {name: '1280x720', width: 1280, height: 720},
  {name: '1366x768', width: 1366, height: 768},
  {name: '1440x900', width: 1440, height: 900},
  {name: '1920x1080', width: 1920, height: 1080},
];

const THEMES = ['light', 'dark'];

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Không tìm thấy Chrome/Edge trong: ${CHROME_CANDIDATES.join(', ')}`);
}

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

async function startIsolatedServer(port, dataDir) {
  const childEnv = {
    ...process.env,
    MACH_DATA_DIR: dataDir,
    PYTHONPATH: [path.join(ROOT, 'backend', 'src'), process.env.PYTHONPATH]
      .filter(Boolean)
      .join(path.delimiter),
    NO_PROXY: '127.0.0.1,localhost',
    PYTHONIOENCODING: 'utf-8',
  };
  delete childEnv.MACH_DEMO_SEED;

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
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let logs = '';
  proc.stdout?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  proc.stderr?.on('data', (chunk) => {
    logs += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Uvicorn thoát sớm (${proc.exitCode}):\n${logs}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/status`);
      if (res.ok) {
        const status = await res.json();
        if (status?.matrixPython) return {proc, baseUrl, getLogs: () => logs};
      }
    } catch {
      // retry until healthy
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  try {
    proc.kill('SIGKILL');
  } catch {
    // ignore
  }
  throw new Error(`Timeout chờ /api/status trên ${baseUrl}:\n${logs}`);
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill();
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32' && proc.pid) {
          spawn('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
        } else {
          proc.kill('SIGKILL');
        }
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function closeAnyDialogs(page) {
  await page.evaluate(() => {
    for (const id of ['dialog-layer2', 'dialog']) {
      const dlg = document.getElementById(id);
      if (dlg && dlg.open) {
        try {
          dlg.close();
        } catch {
          dlg.removeAttribute('open');
        }
      }
    }
  });
  await page.waitForTimeout(80);
}

async function setThemeViaToggle(page, targetTheme) {
  const current = await page.evaluate(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  if (current === targetTheme) {
    return {
      ok: true,
      toggled: false,
      theme: current,
      datasetTheme: await page.evaluate(() => document.documentElement.dataset.theme ?? null),
    };
  }

  const toggleBtn = page.locator('[data-theme-toggle]:visible').first();
  if ((await toggleBtn.count()) === 0) {
    return {
      ok: false,
      toggled: false,
      error: 'Không tìm thấy nút [data-theme-toggle] đang hiển thị',
      theme: current,
      datasetTheme: await page.evaluate(() => document.documentElement.dataset.theme ?? null),
    };
  }

  await toggleBtn.click();
  await page.waitForTimeout(140);
  const after = await page.evaluate(() => ({
    datasetTheme: document.documentElement.dataset.theme ?? null,
    resolved: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  }));

  const ok =
    targetTheme === 'dark'
      ? after.datasetTheme === 'dark'
      : after.resolved === 'light' && after.datasetTheme !== 'dark';
  return {
    ok,
    toggled: true,
    theme: after.resolved,
    datasetTheme: after.datasetTheme,
    error: ok ? undefined : `Bấm [data-theme-toggle] không chuyển sang ${targetTheme} (dataset.theme=${after.datasetTheme})`,
  };
}

async function auditLayout(page, {checkPaperWhite = false, checkAnswerSelect = false} = {}) {
  return await page.evaluate(({paperWhite, answerSelect}) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scrollWidth = document.documentElement.scrollWidth;
    const overflowX = scrollWidth > vw + 1;

    const visibleRect = (el) => {
      if (!el) return null;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return null;
      if (el.hidden || el.closest('[hidden]')) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      return r;
    };

    const rectsOverlap = (a, b, tol = 2) => {
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return ox > tol && oy > tol;
    };

    const clippedHeaderControls = [];
    const headerSelectors = [
      'header.top button',
      'header.top a',
      'header.top .account-control',
      'header.top [data-account-menu]',
      '.home-top button',
      '.home-top a',
      '.home-top .account-control',
      '.home-top [data-account-menu]',
      '.account-control',
      '[data-account-menu]',
    ].join(', ');

    const seen = new Set();
    for (const el of document.querySelectorAll(headerSelectors)) {
      if (seen.has(el)) continue;
      seen.add(el);
      // Skip items explicitly hidden inside closed popovers/menus
      if (el.closest('.priority-more-popover:not(.is-open):not([data-open="true"])')) continue;
      const r = visibleRect(el);
      if (!r) continue;
      if (r.left < -0.5 || r.right > vw + 1) {
        clippedHeaderControls.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.className || '').trim().slice(0, 60),
          text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0, 50),
          left: Math.round(r.left * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          vw,
        });
      }
    }

    const avatarNodes = [...document.querySelectorAll('.account-control, [data-account-menu]')].filter(
      (el) => Boolean(visibleRect(el)),
    );
    const avatarStatus = avatarNodes.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        cls: String(el.className || '').trim(),
        left: Math.round(r.left * 10) / 10,
        right: Math.round(r.right * 10) / 10,
        withinViewport: r.left >= -0.5 && r.right <= vw + 1,
      };
    });

    // Check #toast and [data-save-warning] do not overlap header/toolbar/primary buttons
    const overlayCollisions = [];
    const floatingCandidates = [
      document.getElementById('toast'),
      ...document.querySelectorAll('[data-save-warning]'),
    ].filter(Boolean);
    const protectedControls = [
      ...document.querySelectorAll(
        'header.top, .home-top, .editor-toolbar, .editing-bar, button.primary, [data-theme-toggle], [data-command-palette-trigger], .account-control',
      ),
    ]
      .map((el) => ({el, rect: visibleRect(el)}))
      .filter((x) => x.rect);

    for (const fl of floatingCandidates) {
      const fr = visibleRect(fl);
      if (!fr) continue;
      const text = (fl.textContent || '').trim();
      if (!text) continue;
      for (const target of protectedControls) {
        if (fl.contains(target.el) || target.el.contains(fl)) continue;
        if (rectsOverlap(fr, target.rect, 2)) {
          overlayCollisions.push({
            floating: fl.id ? `#${fl.id}` : '[data-save-warning]',
            target: `${target.el.tagName.toLowerCase()}.${String(target.el.className || '').split(/\s+/).slice(0, 2).join('.')}`,
            floatingRect: {
              left: Math.round(fr.left),
              top: Math.round(fr.top),
              right: Math.round(fr.right),
              bottom: Math.round(fr.bottom),
            },
            targetRect: {
              left: Math.round(target.rect.left),
              top: Math.round(target.rect.top),
              right: Math.round(target.rect.right),
              bottom: Math.round(target.rect.bottom),
            },
          });
        }
      }
    }

    // Check .answer-select bounds if requested
    const clippedAnswerSelects = [];
    if (answerSelect) {
      for (const sel of document.querySelectorAll('.answer-select')) {
        const r = visibleRect(sel);
        if (!r) continue;
        if (r.left < -0.5 || r.right > vw + 1) {
          clippedAnswerSelects.push({
            label: sel.getAttribute('aria-label') || '',
            left: Math.round(r.left),
            right: Math.round(r.right),
            vw,
          });
        }
      }
    }

    // Check .paper (or .document-page when paginated) background color stays white in dark mode
    let paperBg = null;
    let paperWhiteOk = true;
    if (paperWhite) {
      const paper = document.querySelector('.paper');
      const docPage = document.querySelector('.paper.paginated-paper .document-page');
      const targetPaper = docPage && visibleRect(docPage) ? docPage : paper;
      if (targetPaper && visibleRect(targetPaper)) {
        paperBg = getComputedStyle(targetPaper).backgroundColor;
        paperWhiteOk = paperBg === 'rgb(255, 255, 255)';
      } else {
        paperWhiteOk = false;
        paperBg = 'missing';
      }
    }

    return {
      vw,
      vh,
      scrollWidth,
      overflowX,
      clippedHeaderControls,
      avatarFound: avatarStatus.length > 0,
      avatarWithinViewport: avatarStatus.every((a) => a.withinViewport),
      avatarStatus,
      overlayCollisions,
      clippedAnswerSelects,
      paperBg,
      paperWhiteOk,
    };
  }, {paperWhite: checkPaperWhite, answerSelect: checkAnswerSelect});
}

async function checkPriorityPlus(page) {
  const buttons = page.locator('.priority-more-btn:visible');
  const count = await buttons.count();
  if (count === 0) {
    return {present: false, ok: true};
  }
  const checks = [];
  for (let i = 0; i < count; i++) {
    const btn = buttons.nth(i);
    if (!(await btn.isVisible())) continue;

    const btnInfo = await btn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const parent = el.parentElement?.getBoundingClientRect();
      const cx = Math.min(vw - 1, Math.max(1, (r.left + r.right) / 2));
      const cy = Math.min(vh - 1, Math.max(1, (r.top + r.bottom) / 2));
      const hit = document.elementFromPoint(cx, cy);
      const obscuredBy =
        hit && hit !== el && !el.contains(hit) && !hit.contains(el)
          ? `${hit.tagName.toLowerCase()}${hit.id ? '#' + hit.id : ''}.${String(hit.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`
          : null;
      return {
        kind: el.dataset.priorityMore || el.className,
        rect: {
          left: Math.round(r.left * 10) / 10,
          top: Math.round(r.top * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          bottom: Math.round(r.bottom * 10) / 10,
        },
        parentRect: parent
          ? {
              left: Math.round(parent.left * 10) / 10,
              right: Math.round(parent.right * 10) / 10,
            }
          : null,
        vw,
        vh,
        withinViewport: r.left >= -0.5 && r.right <= vw + 1 && r.top >= -0.5 && r.bottom <= vh + 1,
        obscuredBy,
      };
    });

    let clickError = null;
    try {
      await btn.click({timeout: 3500});
    } catch (err) {
      clickError = err instanceof Error ? err.message.split('\n')[0] : String(err);
    }

    if (clickError) {
      checks.push({
        index: i,
        ...btnInfo,
        opened: false,
        withinViewport: btnInfo.withinViewport,
        closedByEscape: true,
        clickError,
        ok: false,
      });
      continue;
    }

    await page.waitForTimeout(120);

    const openState = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const popovers = [...document.querySelectorAll('.priority-more-popover')].filter((el) => {
        if (el.hidden) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
      });
      if (!popovers.length) return {opened: false, withinViewport: false};
      const r = popovers[0].getBoundingClientRect();
      return {
        opened: true,
        rect: {
          left: Math.round(r.left * 10) / 10,
          top: Math.round(r.top * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          bottom: Math.round(r.bottom * 10) / 10,
        },
        vw,
        vh,
        withinViewport: r.left >= -0.5 && r.right <= vw + 1 && r.top >= -0.5 && r.bottom <= vh + 1,
      };
    });

    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);

    const closedState = await page.evaluate(() => {
      const visiblePopovers = [...document.querySelectorAll('.priority-more-popover')].filter((el) => {
        if (el.hidden) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
      });
      return visiblePopovers.length === 0;
    });

    checks.push({
      index: i,
      kind: btnInfo.kind,
      btnRect: btnInfo.rect,
      obscuredBy: btnInfo.obscuredBy,
      opened: openState.opened,
      withinViewport: openState.withinViewport,
      rect: openState.rect || null,
      closedByEscape: closedState,
      ok: Boolean(btnInfo.withinViewport && !btnInfo.obscuredBy && openState.opened && openState.withinViewport && closedState),
    });
  }
  return {
    present: true,
    count: checks.length,
    checks,
    ok: checks.every((c) => c.ok),
  };
}

async function checkCommandPalette(page) {
  // Ensure focus is not trapped inside a dialog before testing global Ctrl+K
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(120);

  const palette = page.locator('#mach-command-palette');
  const input = page.locator('#mach-command-palette-input');
  const opened = (await palette.count()) > 0 && (await palette.isVisible());
  if (!opened) {
    return {ok: false, opened: false, error: 'Ctrl+K không mở #mach-command-palette'};
  }

  const totalItems = await page.locator('#mach-command-palette [data-cmd-item]:visible').count();
  await input.fill('phong thi');
  await page.waitForTimeout(100);
  const filteredItems = await page.locator('#mach-command-palette [data-cmd-item]:visible').count();

  // Also test non-matching or another keyword if totalItems was small
  let filteredOk = totalItems > 0 && filteredItems > 0 && filteredItems <= totalItems;
  if (filteredItems === totalItems && totalItems > 1) {
    await input.fill('toi');
    await page.waitForTimeout(100);
    const secondFiltered = await page.locator('#mach-command-palette [data-cmd-item]:visible').count();
    filteredOk = secondFiltered > 0 && secondFiltered < totalItems;
  }

  const paletteBounds = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const el = document.querySelector('#mach-command-palette .cmd-palette-dialog, #mach-command-palette [role="dialog"], #mach-command-palette');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      left: Math.round(r.left),
      right: Math.round(r.right),
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      withinViewport: r.left >= -0.5 && r.right <= vw + 1 && r.top >= -0.5 && r.bottom <= vh + 1,
    };
  });

  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const closedByEscape = !(await palette.isVisible().catch(() => false));

  const ok = Boolean(opened && filteredOk && closedByEscape && (paletteBounds?.withinViewport ?? true));
  return {
    ok,
    opened,
    totalItems,
    filteredItems,
    filteredOk,
    paletteBounds,
    closedByEscape,
  };
}

async function checkSgkAndCatalogModals(page) {
  const result = {
    sgkModal: {checked: false, ok: true},
    catalogThumb: {checked: false, ok: true},
  };

  // 1) SGK Modal (open from Home button if present)
  const sgkTrigger = page.locator('[data-action="home-go-lessons"]:visible').first();
  if ((await sgkTrigger.count()) > 0) {
    await sgkTrigger.click();
    await page.waitForSelector('dialog[open] .sgk-modal, dialog[open] #lesson-picker', {timeout: 8000}).catch(() => {});
    await page.waitForTimeout(150);
    result.sgkModal = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const modal = document.querySelector('dialog[open] .sgk-modal') || document.querySelector('dialog[open]');
      if (!modal) return {checked: false, ok: false, error: 'Không mở được .sgk-modal'};
      const r = modal.getBoundingClientRect();
      const scrollW = document.documentElement.scrollWidth;
      const withinViewport = r.left >= -0.5 && r.right <= vw + 1 && r.top >= -0.5 && r.bottom <= vh + 1;
      const overflowX = scrollW > vw + 1;
      return {
        checked: true,
        rect: {
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
        },
        vw,
        vh,
        withinViewport,
        overflowX,
        ok: withinViewport && !overflowX,
      };
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    await closeAnyDialogs(page);
  }

  return result;
}

async function checkCatalogThumbInEditor(page) {
  const trigger = page.locator('[data-action="subject-library"]:visible').first();
  if ((await trigger.count()) === 0) {
    return {checked: false, ok: true};
  }
  await trigger.click();
  await page.waitForSelector('dialog[open] .catalog-thumb', {timeout: 6000}).catch(() => {});
  await page.waitForTimeout(150);
  const audit = await page.evaluate(() => {
    const vw = window.innerWidth;
    const thumbs = [...document.querySelectorAll('.catalog-thumb')];
    const overflowed = [];
    for (const el of thumbs) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.left < -0.5 || r.right > vw + 1) {
        overflowed.push({left: Math.round(r.left), right: Math.round(r.right), vw});
      }
    }
    return {
      checked: thumbs.length > 0,
      count: thumbs.length,
      overflowed,
      overflowX: document.documentElement.scrollWidth > vw + 1,
      ok: overflowed.length === 0 && document.documentElement.scrollWidth <= vw + 1,
    };
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  await closeAnyDialogs(page);
  return audit;
}

async function openAssistantMatrixWide(page) {
  // Close any open modal first
  await closeAnyDialogs(page);
  const existingWide = await page.locator('.assistant.is-matrix-wide').count();
  if (existingWide > 0) {
    return {opened: true, alreadyOpen: true};
  }

  let openedMatrixModal = false;
  const matrixBtn = page
    .locator('[data-action="workflow-matrix"]:visible, [data-action="matrix"]:visible')
    .first();
  if ((await matrixBtn.count()) > 0) {
    await matrixBtn.click({timeout: 5000}).catch(() => {});
    openedMatrixModal = Boolean(
      await page
        .waitForSelector('#dialog[open] #open-matrix-synthesis', {timeout: 5000})
        .catch(() => null),
    );
  }

  // Fallback via Ctrl+K Command Palette -> "Ma trận đề" when sidebar/workflow button is collapsed
  if (!openedMatrixModal) {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#mach-command-palette-input', {timeout: 3000}).catch(() => {});
    const input = page.locator('#mach-command-palette-input');
    if (await input.isVisible().catch(() => false)) {
      await input.fill('ma tran');
      await page.waitForTimeout(100);
      const item = page.locator('#mach-command-palette [data-cmd-item]:visible').first();
      if ((await item.count()) > 0) {
        await item.click().catch(() => {});
        openedMatrixModal = Boolean(
          await page
            .waitForSelector('#dialog[open] #open-matrix-synthesis', {timeout: 5000})
            .catch(() => null),
        );
      }
    }
  }

  if (openedMatrixModal) {
    const synthBtn = page.locator('#dialog[open] #open-matrix-synthesis');
    if ((await synthBtn.count()) > 0) {
      await synthBtn.click();
      await page.waitForSelector('.assistant.is-matrix-wide', {timeout: 8000}).catch(() => {});
      await page.waitForTimeout(200);
      await closeAnyDialogs(page);
      const isWide = (await page.locator('.assistant.is-matrix-wide').count()) > 0;
      return {opened: isWide};
    }
  }
  return {opened: false, error: 'Không mở được .assistant.is-matrix-wide'};
}

async function main() {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiem-resize-matrix-data-'));
  const port = await freePort();
  const chromePath = findChrome();
  const server = await startIsolatedServer(port, tmpDataDir);
  const {baseUrl} = server;

  const consoleErrors = [];
  const pageErrors = [];
  const results = [];
  let seedReport = null;
  let browser;

  try {
    // 1. Seed rich workshop data via POST /api/workshop/seed-demo
    const seedRes = await fetch(`${baseUrl}/api/workshop/seed-demo`, {
      method: 'POST',
      headers: {
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
    });
    if (!seedRes.ok) {
      const txt = await seedRes.text().catch(() => '');
      throw new Error(`POST /api/workshop/seed-demo thất bại (${seedRes.status}): ${txt}`);
    }
    seedReport = await seedRes.json();

    browser = await chromium.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({
      viewport: {width: 1440, height: 900},
      acceptDownloads: false,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // Initial load on Home
    await page.goto(`${baseUrl}/?view=home`, {waitUntil: 'networkidle'});
    await page.waitForSelector('#home-view, .home-top, header.top', {timeout: 15000});
    await page.waitForTimeout(250);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({width: vp.width, height: vp.height});
      await page.waitForTimeout(180);

      for (const theme of THEMES) {
        const entry = {
          viewport: vp.name,
          width: vp.width,
          height: vp.height,
          theme,
          ok: true,
          issues: [],
          checks: {},
        };

        const addIssue = (msg) => {
          entry.ok = false;
          entry.issues.push(msg);
        };

        // --- VIEW 1: HOME ---
        await closeAnyDialogs(page);
        await page.goto(`${baseUrl}/?view=home`, {waitUntil: 'networkidle'});
        await page.waitForSelector('#home-view', {timeout: 10000});
        await page.waitForTimeout(180);

        const themeSwitch = await setThemeViaToggle(page, theme);
        entry.checks.themeToggle = themeSwitch;
        if (!themeSwitch.ok) {
          addIssue(themeSwitch.error || `Không chuyển được sang theme ${theme}`);
        }

        const homeAudit = await auditLayout(page);
        entry.checks.home = homeAudit;
        if (homeAudit.overflowX) {
          addIssue(`Home tràn ngang (${homeAudit.scrollWidth} > ${homeAudit.vw})`);
        }
        if (homeAudit.clippedHeaderControls.length > 0) {
          addIssue(`Home header bị cắt mép: ${JSON.stringify(homeAudit.clippedHeaderControls)}`);
        }
        if (!homeAudit.avatarWithinViewport) {
          addIssue(`Home Avatar bị cắt mép: ${JSON.stringify(homeAudit.avatarStatus)}`);
        }
        if (homeAudit.overlayCollisions.length > 0) {
          addIssue(`Home toast/warning đè control: ${JSON.stringify(homeAudit.overlayCollisions)}`);
        }

        const homePriority = await checkPriorityPlus(page);
        entry.checks.homePriorityPlus = homePriority;
        if (!homePriority.ok) {
          addIssue(`Home Priority+ popover lỗi: ${JSON.stringify(homePriority)}`);
        }

        const cmdCheck = await checkCommandPalette(page);
        entry.checks.commandPalette = cmdCheck;
        if (!cmdCheck.ok) {
          addIssue(`Command Palette Ctrl+K lỗi: ${JSON.stringify(cmdCheck)}`);
        }

        const sgkCheck = await checkSgkAndCatalogModals(page);
        entry.checks.sgkModal = sgkCheck.sgkModal;
        if (!sgkCheck.sgkModal.ok) {
          addIssue(`SGK modal tràn/lỗi: ${JSON.stringify(sgkCheck.sgkModal)}`);
        }

        // --- VIEW 2: EDITOR / BÀN SOẠN ---
        await page.goto(`${baseUrl}/?view=workspace`, {waitUntil: 'networkidle'});
        await page.waitForSelector('.paper, .editor-toolbar, header.top', {timeout: 12000});
        await page.waitForTimeout(220);

        // Verify theme persisted after navigation
        const editorTheme = await page.evaluate(() =>
          document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        );
        if (editorTheme !== theme) {
          addIssue(`Theme không giữ nguyên khi sang Bàn soạn (kỳ vọng ${theme}, nhận ${editorTheme})`);
        }

        const editorAudit = await auditLayout(page, {
          checkPaperWhite: theme === 'dark',
          checkAnswerSelect: true,
        });
        entry.checks.editor = editorAudit;
        if (editorAudit.overflowX) {
          addIssue(`Bàn soạn tràn ngang (${editorAudit.scrollWidth} > ${editorAudit.vw})`);
        }
        if (editorAudit.clippedHeaderControls.length > 0) {
          addIssue(`Bàn soạn header bị cắt mép: ${JSON.stringify(editorAudit.clippedHeaderControls)}`);
        }
        if (!editorAudit.avatarWithinViewport) {
          addIssue(`Bàn soạn Avatar bị cắt mép: ${JSON.stringify(editorAudit.avatarStatus)}`);
        }
        if (editorAudit.overlayCollisions.length > 0) {
          addIssue(`Bàn soạn toast/warning đè control: ${JSON.stringify(editorAudit.overlayCollisions)}`);
        }
        if (editorAudit.clippedAnswerSelects.length > 0) {
          addIssue(`Bàn soạn .answer-select tràn mép: ${JSON.stringify(editorAudit.clippedAnswerSelects)}`);
        }
        if (theme === 'dark' && !editorAudit.paperWhiteOk) {
          addIssue(`Dark Mode nhưng .paper không còn nền trắng rgb(255, 255, 255): nhận ${editorAudit.paperBg}`);
        }

        const editorPriority = await checkPriorityPlus(page);
        entry.checks.editorPriorityPlus = editorPriority;
        if (!editorPriority.ok) {
          addIssue(`Bàn soạn Priority+ popover lỗi: ${JSON.stringify(editorPriority)}`);
        }

        const catalogAudit = await checkCatalogThumbInEditor(page);
        entry.checks.catalogThumb = catalogAudit;
        if (!catalogAudit.ok) {
          addIssue(`.catalog-thumb tràn mép: ${JSON.stringify(catalogAudit)}`);
        }

        // --- VIEW 3: ASSISTANT / MATRIX WIDE (.assistant.is-matrix-wide) ---
        const matrixWideOpen = await openAssistantMatrixWide(page);
        const matrixAudit = await auditLayout(page, {checkPaperWhite: theme === 'dark'});
        entry.checks.assistantMatrixWide = {
          opened: matrixWideOpen.opened,
          ...matrixAudit,
        };
        if (!matrixWideOpen.opened) {
          addIssue(matrixWideOpen.error || 'Không mở được .assistant.is-matrix-wide');
        }
        if (matrixAudit.overflowX) {
          addIssue(`Assistant Matrix Wide tràn ngang (${matrixAudit.scrollWidth} > ${matrixAudit.vw})`);
        }
        if (matrixAudit.clippedHeaderControls.length > 0) {
          addIssue(`Assistant Matrix Wide header bị cắt mép: ${JSON.stringify(matrixAudit.clippedHeaderControls)}`);
        }
        if (!matrixAudit.avatarWithinViewport) {
          addIssue(`Assistant Matrix Wide Avatar bị cắt mép: ${JSON.stringify(matrixAudit.avatarStatus)}`);
        }
        // Close matrix wide plan so it doesn't linger
        const closePlanBtn = page.locator('[data-close-plan]:visible').first();
        if ((await closePlanBtn.count()) > 0) {
          await closePlanBtn.click().catch(() => {});
          await page.waitForTimeout(100);
        }

        // --- VIEW 4: PHÒNG THI ---
        await closeAnyDialogs(page);
        const roomsTrigger = page.locator('[data-action="exam-rooms"]:visible').first();
        let roomsOpened = false;
        if ((await roomsTrigger.count()) > 0) {
          await roomsTrigger.click();
          await page.waitForSelector('dialog[open]', {timeout: 8000}).catch(() => {});
          await page.waitForTimeout(250);
          roomsOpened = (await page.locator('dialog[open]').count()) > 0;
        }
        const roomsAudit = await auditLayout(page);
        const roomsDialogBounds = await page.evaluate(() => {
          const vw = window.innerWidth;
          const dlg = document.querySelector('dialog[open]');
          if (!dlg) return {open: false, withinViewport: false};
          const r = dlg.getBoundingClientRect();
          return {
            open: true,
            left: Math.round(r.left),
            right: Math.round(r.right),
            vw,
            withinViewport: r.left >= -0.5 && r.right <= vw + 1,
          };
        });
        entry.checks.examRooms = {
          opened: roomsOpened,
          dialogBounds: roomsDialogBounds,
          ...roomsAudit,
        };
        if (!roomsOpened) {
          addIssue('Không mở được giao diện Phòng thi');
        }
        if (roomsAudit.overflowX) {
          addIssue(`Phòng thi tràn ngang (${roomsAudit.scrollWidth} > ${roomsAudit.vw})`);
        }
        if (!roomsDialogBounds.withinViewport) {
          addIssue(`Modal Phòng thi tràn mép ngang: ${JSON.stringify(roomsDialogBounds)}`);
        }
        if (roomsAudit.clippedHeaderControls.length > 0) {
          addIssue(`Phòng thi header bị cắt mép: ${JSON.stringify(roomsAudit.clippedHeaderControls)}`);
        }
        await closeAnyDialogs(page);

        results.push(entry);
      }
    }

    await context.close();
  } finally {
    if (browser) await browser.close();
    await stopServer(server.proc);
    fs.rmSync(tmpDataDir, {recursive: true, force: true});
  }

  const ok =
    results.length === VIEWPORTS.length * THEMES.length &&
    results.every((r) => r.ok) &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0;

  console.log(
    JSON.stringify(
      {
        ok,
        seeded: seedReport?.seeded ?? null,
        totalRuns: results.length,
        passedRuns: results.filter((r) => r.ok).length,
        consoleErrors,
        pageErrors,
        results,
      },
      null,
      2,
    ),
  );
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(
    JSON.stringify(
      {
        ok: false,
        fatalError: err instanceof Error ? err.stack || err.message : String(err),
        results: [],
      },
      null,
      2,
    ),
  );
  process.exit(1);
});
