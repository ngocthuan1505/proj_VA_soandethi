import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dependency, chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

const PW = 'MatKhauAnToan#2026';

async function loginViaPage(page, base, email, password = PW) {
  await page.locator('.account-control [data-action="account"]').first().click();
  await page.waitForURL(url => url.pathname === '/login', { timeout: 15000 });
  await page.locator('#team-login [name="email"]').fill(email);
  await page.locator('#login-password').fill(password);
  await page.locator('#team-login [type="submit"]').click();
  await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
}

test('auth-ui CSS dùng 0 !important và giữ nguyên hệ token Blue Whale Pro', async () => {
  const css = await fs.readFile(new URL('../assets/auth-ui.css', import.meta.url), 'utf8');
  assert.equal(/!important/i.test(css), false, 'assets/auth-ui.css không được dùng !important');
  assert.match(css, /var\(--brand\)/);
  assert.match(css, /var\(--bg-surface\)/);
});

test('E2E Browser: Nút Đăng ký/Đăng nhập trên Header chuyển thẳng sang /login (không còn popup cũ), RBAC DEV xin quyền -> ADMIN duyệt -> Read-only -> Lịch sử -> Thu hồi', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'examaker-auth-rbac-'));
  const { base, stop } = await startWorkspaceServer(dir);
  let browser;
  try {
    browser = await dependency('playwright-core').chromium.launch({
      headless: true,
      executablePath: chromePath(),
    });
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    // 1. Vào app cổng 4182 ở chế độ dùng thử vẫn mở bàn soạn bình thường, thấy nút Đăng nhập & Đăng ký trên Header
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    const loginBtn = page.locator('.account-control [data-action="account"]').first();
    const registerBtn = page.locator('.account-control [data-action="account-register"]').first();
    await loginBtn.waitFor({ state: 'visible', timeout: 15000 });
    await registerBtn.waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await loginBtn.innerText(), /Đăng nhập/);
    assert.match(await registerBtn.innerText(), /Đăng ký/);

    // 2. Bấm Đăng ký trên Header -> chuyển thẳng sang /login?mode=register (không mở popup cũ)
    await registerBtn.click();
    await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('mode') === 'register', { timeout: 15000 });
    await page.waitForFunction(() =>
      document.querySelector('#register-tab-btn')?.getAttribute('aria-pressed') === 'true' &&
      document.querySelector('#register-tab-btn')?.textContent?.includes('Tạo tài khoản')
    );

    // Kiểm tra nút con mắt ẩn/hiện mật khẩu
    const pwInput = page.locator('#login-password');
    assert.equal(await pwInput.getAttribute('type'), 'password');
    await page.locator('[data-pw-toggle="login-password"]').click();
    assert.equal(await pwInput.getAttribute('type'), 'text');
    await page.locator('[data-pw-toggle="login-password"]').click();
    assert.equal(await pwInput.getAttribute('type'), 'password');

    // Tạo tài khoản đầu tiên -> tự thành ADMIN ở dev mode
    await page.locator('#team-login [name="name"]').fill('Quản trị viên Chính');
    await page.locator('#team-login [name="email"]').fill('admin@examaker.test');
    await pwInput.fill(PW);
    await page.locator('#team-login [type="submit"]').click();
    await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('ADMIN')
    );
    assert.match(await page.locator('.account-control').innerText(), /Quản trị viên Chính/);
    assert.equal(await page.locator('.account-control .auth-header-logout').count(), 1);

    // 3. Đăng xuất từ Header -> bấm Đăng ký để tạo tài khoản thứ 2 (mặc định là USER)
    await page.locator('.account-control .auth-header-logout').click();
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('Đăng nhập')
    );
    await page.locator('.account-control [data-action="account-register"]').first().click();
    await page.waitForURL(url => url.pathname === '/login', { timeout: 15000 });
    await page.waitForFunction(() =>
      document.querySelector('#register-tab-btn')?.textContent?.includes('Tạo tài khoản')
    );
    await page.locator('#team-login [name="name"]').fill('Kỹ sư Dev');
    await page.locator('#team-login [name="email"]').fill('dev@examaker.test');
    await page.locator('#login-password').fill(PW);
    await page.locator('#team-login [type="submit"]').click();
    await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('USER')
    );

    // 4. Đăng xuất khỏi Dev -> bấm Đăng nhập trên Header -> đăng nhập ADMIN & nâng Kỹ sư Dev lên DEV
    await page.locator('.account-control .auth-header-logout').click();
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('Đăng nhập')
    );
    await loginViaPage(page, base, 'admin@examaker.test');
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('ADMIN')
    );

    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('[data-console-tab="admin-users"]').click();
    const devRow = page.locator('tr', { hasText: 'dev@examaker.test' });
    await devRow.waitFor({ state: 'visible' });
    await devRow.locator('select').selectOption('DEV');
    await devRow.locator('button', { hasText: 'Lưu' }).click();
    await page.waitForFunction(() => {
      const row = [...document.querySelectorAll('tr')].find(tr => tr.textContent.includes('dev@examaker.test'));
      return row?.textContent?.includes('DEV');
    });

    // 5. Đăng xuất ADMIN -> đăng nhập DEV qua /login -> gửi yêu cầu xem dữ liệu tài khoản
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await loginViaPage(page, base, 'dev@examaker.test');
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('DEV')
    );

    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('[data-console-tab="dev-access"]').click();
    await page.locator('#dev-reason').fill('Kiểm tra đối chiếu lỗi đồng bộ danh sách tài khoản trên môi trường test.');
    await page.locator('#dev-request-form button[type="submit"]').click();
    await page.waitForFunction(() =>
      document.querySelector('#auth-console-panel')?.textContent?.includes('Chờ duyệt')
    );

    // 6. Đăng nhập ADMIN duyệt yêu cầu DEV (24 giờ)
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await loginViaPage(page, base, 'admin@examaker.test');

    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('[data-console-tab="admin-requests"]').click();
    const approveBtn = page.locator('[data-req-action="approve"]').first();
    await approveBtn.waitFor({ state: 'visible' });
    await approveBtn.click();
    await page.waitForFunction(() =>
      document.querySelector('#auth-console-panel')?.textContent?.includes('Đang có hiệu lực')
    );

    // 7. Đăng nhập lại DEV -> xem danh sách tài khoản Read-only (không lộ hash)
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await loginViaPage(page, base, 'dev@examaker.test');

    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('[data-console-tab="dev-access"]').click();
    const loadDirBtn = page.locator('#dev-load-directory');
    await loadDirBtn.waitFor({ state: 'visible' });
    await loadDirBtn.click();
    await page.waitForFunction(() =>
      document.querySelector('#dev-directory-container')?.textContent?.includes('admin@examaker.test')
    );
    const dirText = await page.locator('#dev-directory-container').innerText();
    assert.equal(dirText.includes('$argon2'), false, 'Không bao giờ lộ password_hash cho DEV');

    // 8. Đăng nhập lại ADMIN kiểm tra Lịch sử hoạt động & thu hồi quyền
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await loginViaPage(page, base, 'admin@examaker.test');

    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('[data-console-tab="admin-audit"]').click();
    await page.waitForFunction(() =>
      document.querySelector('#auth-console-panel')?.textContent?.includes('DEV xem danh sách tài khoản')
    );
    await page.locator('[data-console-tab="admin-requests"]').click();
    await page.locator('[data-req-action="revoke"]').first().click();
    await page.waitForFunction(() =>
      document.querySelector('#auth-console-panel')?.textContent?.includes('Đã thu hồi')
    );

    assert.deepEqual(errors, [], `Không được phát sinh lỗi JS: ${errors.join('; ')}`);
  } finally {
    await browser?.close();
    await stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
