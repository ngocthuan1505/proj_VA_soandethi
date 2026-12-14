import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dependency, chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

const PW = 'MatKhauAnToan#2026';

test('auth-ui CSS dùng 0 !important và giữ nguyên hệ token Blue Whale Pro', async () => {
  const css = await fs.readFile(new URL('../assets/auth-ui.css', import.meta.url), 'utf8');
  assert.equal(/!important/i.test(css), false, 'assets/auth-ui.css không được dùng !important');
  assert.match(css, /var\(--brand\)/);
  assert.match(css, /var\(--bg-surface\)/);
});

test('E2E Browser: Đăng ký/Đăng nhập modal Header, ẩn/hiện mật khẩu, RBAC DEV xin quyền -> ADMIN duyệt -> Read-only -> Audit Log -> Thu hồi', async () => {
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

    // 1. Vào app cổng 4182 ở chế độ dùng thử vẫn mở bàn soạn bình thường, thấy nút Đăng nhập trên Header
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    const accountBtn = page.locator('.account-control [data-action="account"]').first();
    await accountBtn.waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await accountBtn.innerText(), /Đăng nhập/);

    // 2. Mở modal Đăng nhập / Tạo tài khoản, kiểm nút Hiện/Ẩn mật khẩu, đăng ký tài khoản đầu tiên -> ADMIN
    await accountBtn.click();
    await page.locator('#auth-guest-root').waitFor({ state: 'visible' });
    await page.locator('[data-auth-mode="register"]').click();

    const pwInput = page.locator('#auth-password');
    assert.equal(await pwInput.getAttribute('type'), 'password');
    await page.locator('[data-pw-toggle="auth-password"]').click();
    assert.equal(await pwInput.getAttribute('type'), 'text');
    await page.locator('[data-pw-toggle="auth-password"]').click();
    assert.equal(await pwInput.getAttribute('type'), 'password');

    await page.locator('#auth-name').fill('Quản trị viên Chính');
    await page.locator('#auth-email').fill('admin@examaker.test');
    await pwInput.fill(PW);
    await page.locator('#auth-password-confirm').fill(PW);
    await page.locator('#auth-submit-btn').click();

    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('ADMIN')
    );
    assert.match(await page.locator('.account-control').innerText(), /Quản trị viên Chính/);
    assert.equal(await page.locator('.account-control .auth-header-logout').count(), 1);

    // 3. Đăng xuất từ Header rồi tạo tài khoản thứ 2 qua trang /login đồng bộ (mặc định là USER)
    await page.locator('.account-control .auth-header-logout').click();
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('Đăng nhập')
    );

    await page.goto(base + '/login', { waitUntil: 'networkidle' });
    await page.waitForFunction(() =>
      document.querySelector('#register-tab-btn')?.textContent?.includes('Tạo tài khoản')
    );
    await page.locator('[data-mode="register"]').click();
    await page.locator('#team-login [name="name"]').fill('Kỹ sư Dev');
    await page.locator('#team-login [name="email"]').fill('dev@examaker.test');
    await page.locator('#login-password').fill(PW);
    await page.locator('#team-login [type="submit"]').click();
    await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('USER')
    );

    // 4. Đăng xuất khỏi Dev, đăng nhập lại ADMIN và nâng cấp Kỹ sư Dev lên vai trò DEV
    await page.locator('.account-control .auth-header-logout').click();
    await page.waitForFunction(() =>
      document.querySelector('.account-control')?.textContent?.includes('Đăng nhập')
    );
    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('#auth-email').fill('admin@examaker.test');
    await page.locator('#auth-password').fill(PW);
    await page.locator('#auth-submit-btn').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });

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

    // 5. Đăng xuất ADMIN -> đăng nhập DEV -> gửi yêu cầu xem dữ liệu tài khoản
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('#auth-email').fill('dev@examaker.test');
    await page.locator('#auth-password').fill(PW);
    await page.locator('#auth-submit-btn').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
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
    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('#auth-email').fill('admin@examaker.test');
    await page.locator('#auth-password').fill(PW);
    await page.locator('#auth-submit-btn').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });

    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('[data-console-tab="admin-requests"]').click();
    const approveBtn = page.locator('[data-req-action="approve"]').first();
    await approveBtn.waitFor({ state: 'visible' });
    await approveBtn.click();
    await page.waitForFunction(() =>
      document.querySelector('#auth-console-panel')?.textContent?.includes('Đang có hiệu lực')
    );

    // 7. Đăng nhập lại DEV -> bấm xem danh sách tài khoản Read-only (ẩn mọi hash/mật khẩu)
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('#auth-email').fill('dev@examaker.test');
    await page.locator('#auth-password').fill(PW);
    await page.locator('#auth-submit-btn').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });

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

    // 8. Đăng nhập lại ADMIN kiểm tra Audit Log có đủ sự kiện DEV xem tài khoản & thu hồi quyền
    await page.locator('#auth-console-logout').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });
    await page.locator('.account-control [data-action="account"]').first().click();
    await page.locator('#auth-email').fill('admin@examaker.test');
    await page.locator('#auth-password').fill(PW);
    await page.locator('#auth-submit-btn').click();
    await page.locator('#dialog').waitFor({ state: 'hidden', timeout: 10000 });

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
