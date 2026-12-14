/**
 * Giao diện Đăng nhập / Đăng ký, Hồ sơ cá nhân, Phân quyền RBAC (USER / DEV / ADMIN),
 * luồng DEV gửi yêu cầu truy cập chờ ADMIN duyệt và Nhật ký kiểm toán (Audit Log).
 */

import { esc } from './core.js';

const EMAIL_RE = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{1,50}$/;
const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,99}$/i;

const ACTION_LABELS = {
  USER_REGISTERED: 'Đăng ký tài khoản',
  FIRST_USER_ADMIN_BOOTSTRAPPED: 'Khởi tạo quản trị viên đầu tiên',
  ADMIN_SEEDED: 'Khởi tạo quản trị viên hệ thống',
  PASSWORD_AUTO_REHASHED: 'Nâng cấp bảo mật mật khẩu',
  PASSWORD_CHANGED: 'Đổi mật khẩu',
  DEV_REQUEST_ACCESS: 'DEV gửi yêu cầu xem',
  ADMIN_APPROVE_ACCESS: 'ADMIN duyệt yêu cầu DEV',
  ADMIN_REJECT_ACCESS: 'ADMIN từ chối yêu cầu DEV',
  ADMIN_REVOKE_ACCESS: 'ADMIN thu hồi quyền DEV',
  DEV_VIEW_USERS: 'DEV xem danh sách tài khoản',
  ADMIN_CHANGE_ROLE: 'ADMIN thay đổi vai trò',
};

const STATUS_LABELS = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đang có hiệu lực',
  REJECTED: 'Đã từ chối',
  REVOKED: 'Đã thu hồi',
  EXPIRED: 'Đã hết hạn',
};

export function readCsrfCookie() {
  if (typeof document === 'undefined') return '';
  const match = String(document.cookie || '').match(/(?:^|;\s*)soande_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

export function formatRoleLabel(role) {
  const upper = String(role || 'USER').toUpperCase();
  if (upper === 'ADMIN') return 'ADMIN';
  if (upper === 'DEV') return 'DEV';
  return 'USER';
}

function formatEpoch(ts) {
  if (!ts) return '—';
  try {
    return new Date(Number(ts) * 1000).toLocaleString('vi-VN', {
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

async function authApi(path, { method = 'GET', body = undefined, csrfToken = '' } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = csrfToken || readCsrfCookie();
  if (method !== 'GET' && method !== 'HEAD' && token) {
    headers['X-CSRF-Token'] = token;
  }
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.detail || 'Thao tác chưa thành công. Vui lòng thử lại.');
  }
  return data;
}

const EYE_ICON_HTML = `<svg class="eye-open" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-closed" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.3"/><path d="M6.6 6.6A17.7 17.7 0 0 0 2 12s3.6 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

function pwToggleButton(targetId, label = 'Hiện mật khẩu') {
  return `<button type="button" class="auth-pw-toggle" data-pw-toggle="${esc(targetId)}" aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="false">${EYE_ICON_HTML}</button>`;
}

function wirePasswordToggles(root) {
  root.querySelectorAll('[data-pw-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.pwToggle;
      const input = root.querySelector(`#${CSS.escape(targetId)}`);
      if (!input) return;
      const revealing = input.type === 'password';
      input.type = revealing ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(revealing));
      const label = revealing ? 'Ẩn mật khẩu' : 'Hiện mật khẩu';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      const openIcon = btn.querySelector('.eye-open');
      const closedIcon = btn.querySelector('.eye-closed');
      if (openIcon && closedIcon) {
        openIcon.hidden = revealing;
        closedIcon.hidden = !revealing;
      }
    });
  });
}

function setFeedback(el, message, kind = 'error') {
  if (!el) return;
  el.textContent = message || '';
  if (message) el.dataset.kind = kind;
  else delete el.dataset.kind;
}

export function openAuthModal(ctx, { accountInfo, initialMode = 'login', onAuthChange } = {}) {
  const user = accountInfo?.user || null;
  if (!user) {
    openGuestAuthModal(ctx, { initialMode, onAuthChange });
    return;
  }
  openAccountConsoleModal(ctx, { accountInfo, onAuthChange });
}

function evaluatePasswordStrength(pw) {
  const s = String(pw || '');
  if (!s) return { level: 0, label: '' };
  let score = 0;
  if (s.length >= 10) score += 1;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score += 1;
  if (/\d/.test(s) && /[^a-zA-Z0-9]/.test(s)) score += 1;
  if (s.length < 10) return { level: 1, label: 'Chưa đủ 10 ký tự' };
  if (score >= 3 || s.length >= 14) return { level: 3, label: 'Mạnh' };
  return { level: 2, label: 'Trung bình' };
}

function openGuestAuthModal(ctx, { initialMode = 'login', onAuthChange } = {}) {
  const mode = initialMode === 'register' ? 'register' : 'login';
  ctx.modal(
    'ExaMaker',
    `<div class="auth-modal-body" id="auth-guest-root">
      <div class="auth-modal-head">
        <h3 class="auth-modal-heading" id="auth-modal-heading">${mode === 'register' ? 'Tạo tài khoản mới' : 'Chào mừng trở lại'}</h3>
        <p class="auth-modal-lead" id="auth-modal-lead">${mode === 'register' ? 'Lưu giữ kho đề và đồng bộ hồ sơ cá nhân của bạn' : 'Đăng nhập để mở kho đề và tiếp tục công việc của bạn'}</p>
      </div>
      <div class="auth-tabs auth-tabs--segmented" role="tablist" aria-label="Chọn chế độ tài khoản">
        <button type="button" class="auth-tab-btn" role="tab" data-auth-mode="login" aria-selected="${mode === 'login'}">Đăng nhập</button>
        <button type="button" class="auth-tab-btn" role="tab" data-auth-mode="register" aria-selected="${mode === 'register'}">Tạo tài khoản</button>
      </div>
      <form id="auth-modal-form" class="auth-form" novalidate>
        <div class="auth-field" data-register-only ${mode === 'register' ? '' : 'hidden'}>
          <label for="auth-name">Họ và tên</label>
          <input id="auth-name" name="name" type="text" autocomplete="name" maxlength="100" placeholder="Nguyễn Minh Anh" ${mode === 'register' ? 'required' : 'disabled'}>
        </div>
        <div class="auth-field">
          <label for="auth-email" id="auth-email-label">${mode === 'register' ? 'Email' : 'Tên đăng nhập hoặc Email'}</label>
          <input id="auth-email" name="email" type="${mode === 'register' ? 'email' : 'text'}" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="${mode === 'register' ? 'ten@truonghoc.edu.vn' : 'nguyenvana hoặc ten@truonghoc.edu.vn'}" required>
        </div>
        <div class="auth-field">
          <label for="auth-password">Mật khẩu</label>
          <div class="auth-pw-wrap">
            <input id="auth-password" name="password" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" minlength="10" maxlength="200" placeholder="Ít nhất 10 ký tự" required>
            ${pwToggleButton('auth-password')}
          </div>
          <div class="auth-pw-meter" id="auth-pw-meter" data-register-only data-level="0" ${mode === 'register' ? '' : 'hidden'}>
            <span class="auth-pw-bar"></span>
            <span class="auth-pw-bar"></span>
            <span class="auth-pw-bar"></span>
            <span class="auth-pw-meter-label" id="auth-pw-meter-label">Tối thiểu 10 ký tự</span>
          </div>
        </div>
        <div class="auth-field" data-register-only ${mode === 'register' ? '' : 'hidden'}>
          <label for="auth-password-confirm">Xác nhận mật khẩu</label>
          <div class="auth-pw-wrap">
            <input id="auth-password-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="10" maxlength="200" placeholder="Nhập lại mật khẩu" ${mode === 'register' ? 'required' : 'disabled'}>
            ${pwToggleButton('auth-password-confirm', 'Hiện mật khẩu xác nhận')}
          </div>
        </div>
        <p id="auth-modal-feedback" class="auth-feedback" role="alert" aria-live="polite"></p>
        <div class="auth-foot-row">
          <a class="auth-link" href="/login">Mở toàn màn hình</a>
          <button type="submit" id="auth-submit-btn" class="auth-btn auth-btn--primary">${mode === 'register' ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
        </div>
      </form>
    </div>`
  );

  const root = document.getElementById('auth-guest-root');
  if (!root) return;
  const form = root.querySelector('#auth-modal-form');
  const feedback = root.querySelector('#auth-modal-feedback');
  const submitBtn = root.querySelector('#auth-submit-btn');
  const headingEl = root.querySelector('#auth-modal-heading');
  const leadEl = root.querySelector('#auth-modal-lead');
  const emailLabel = root.querySelector('#auth-email-label');
  const emailInput = root.querySelector('#auth-email');
  const pwInput = root.querySelector('#auth-password');
  const meterEl = root.querySelector('#auth-pw-meter');
  const meterLabelEl = root.querySelector('#auth-pw-meter-label');
  let activeMode = mode;

  wirePasswordToggles(root);

  pwInput.addEventListener('input', () => {
    if (!meterEl || !meterLabelEl) return;
    const { level, label } = evaluatePasswordStrength(pwInput.value);
    meterEl.dataset.level = String(level);
    meterLabelEl.textContent = label || 'Tối thiểu 10 ký tự';
  });

  const switchMode = nextMode => {
    activeMode = nextMode === 'register' ? 'register' : 'login';
    setFeedback(feedback, '');
    root.querySelectorAll('[data-auth-mode]').forEach(btn => {
      btn.setAttribute('aria-selected', String(btn.dataset.authMode === activeMode));
    });
    root.querySelectorAll('[data-register-only]').forEach(el => {
      const show = activeMode === 'register';
      el.hidden = !show;
      el.querySelectorAll('input').forEach(inp => {
        inp.disabled = !show;
        inp.required = show;
      });
    });
    if (headingEl) headingEl.textContent = activeMode === 'register' ? 'Tạo tài khoản mới' : 'Chào mừng trở lại';
    if (leadEl) {
      leadEl.textContent =
        activeMode === 'register'
          ? 'Lưu giữ kho đề và đồng bộ hồ sơ cá nhân của bạn'
          : 'Đăng nhập để mở kho đề và tiếp tục công việc của bạn';
    }
    emailLabel.textContent = activeMode === 'register' ? 'Email' : 'Tên đăng nhập hoặc Email';
    emailInput.type = activeMode === 'register' ? 'email' : 'text';
    emailInput.placeholder =
      activeMode === 'register' ? 'ten@truonghoc.edu.vn' : 'nguyenvana hoặc ten@truonghoc.edu.vn';
    pwInput.autocomplete = activeMode === 'register' ? 'new-password' : 'current-password';
    submitBtn.textContent = activeMode === 'register' ? 'Tạo tài khoản' : 'Đăng nhập';
  };

  root.querySelectorAll('[data-auth-mode]').forEach(btn => {
    btn.addEventListener('click', () => switchMode(btn.dataset.authMode));
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    setFeedback(feedback, '');
    const email = String(emailInput.value || '').trim().toLowerCase();
    const password = String(pwInput.value || '');
    const isReg = activeMode === 'register';

    if (isReg) {
      const name = String(root.querySelector('#auth-name')?.value || '').trim();
      const confirmPw = String(root.querySelector('#auth-password-confirm')?.value || '');
      if (!name) {
        setFeedback(feedback, 'Vui lòng nhập họ và tên.');
        root.querySelector('#auth-name')?.focus();
        return;
      }
      if (!EMAIL_RE.test(email)) {
        setFeedback(feedback, 'Nhập email hợp lệ.');
        emailInput.focus();
        return;
      }
      if (password.length < 10) {
        setFeedback(feedback, 'Mật khẩu cần từ 10 đến 200 ký tự.');
        pwInput.focus();
        return;
      }
      if (password !== confirmPw) {
        setFeedback(feedback, 'Mật khẩu xác nhận chưa khớp.');
        root.querySelector('#auth-password-confirm')?.focus();
        return;
      }
    } else {
      const validId = email.includes('@') ? EMAIL_RE.test(email) : USERNAME_RE.test(email);
      if (!email || !validId) {
        setFeedback(feedback, 'Nhập email hoặc tên tài khoản hợp lệ.');
        emailInput.focus();
        return;
      }
      if (password.length < 10) {
        setFeedback(feedback, 'Email hoặc mật khẩu chưa đúng.');
        pwInput.focus();
        return;
      }
    }

    submitBtn.disabled = true;
    const prevText = submitBtn.textContent;
    submitBtn.textContent = 'Đang xử lý…';
    try {
      const payload = isReg
        ? {
            name: String(root.querySelector('#auth-name')?.value || '').trim(),
            email,
            password,
          }
        : { email, password };
      const res = await authApi(isReg ? '/api/account/register' : '/api/account/login', {
        method: 'POST',
        body: payload,
      });
      if (typeof onAuthChange === 'function') await onAuthChange(res);
      document.getElementById('dialog')?.close();
      ctx.toast(
        isReg
          ? `Đã tạo tài khoản ${res.user?.name || ''} (${formatRoleLabel(res.user?.rbacRole || res.user?.role)}).`
          : `Chào mừng ${res.user?.name || ''}!`
      );
    } catch (error) {
      setFeedback(feedback, error.message || 'Không thể đăng nhập. Hãy kiểm tra lại thông tin.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = prevText;
    }
  });
}

function openAccountConsoleModal(ctx, { accountInfo, onAuthChange } = {}) {
  let currentUser = { ...(accountInfo?.user || {}) };
  let csrfToken = accountInfo?.csrfToken || readCsrfCookie();
  const rbacRole = formatRoleLabel(currentUser.rbacRole || accountInfo?.rbacRole || currentUser.role);

  const tabs = [{ id: 'profile', label: 'Hồ sơ cá nhân' }];
  if (rbacRole === 'DEV') {
    tabs.push({ id: 'dev-access', label: 'Quyền xem tài khoản' });
  }
  if (rbacRole === 'ADMIN') {
    tabs.push({ id: 'admin-users', label: 'Quản trị tài khoản' });
    tabs.push({ id: 'admin-requests', label: 'Duyệt yêu cầu DEV' });
    tabs.push({ id: 'admin-audit', label: 'Lịch sử hoạt động' });
  }

  ctx.modal(
    'Tài khoản & Phân quyền',
    `<div class="auth-modal-body auth-modal-body--console" id="auth-console-root">
      <div class="auth-user-banner">
        <div class="auth-user-meta">
          <span class="auth-user-avatar" id="auth-console-avatar">${esc((currentUser.name || 'U')[0].toUpperCase())}</span>
          <div>
            <div class="auth-user-name">
              <span id="auth-console-name">${esc(currentUser.name || 'Người dùng')}</span>
              <span class="auth-role-badge" data-role="${esc(rbacRole)}">${esc(rbacRole)}</span>
            </div>
            <div class="auth-user-email">${esc(currentUser.email || '')}</div>
          </div>
        </div>
        <button type="button" class="auth-btn auth-btn--danger" id="auth-console-logout">Đăng xuất</button>
      </div>
      <div class="auth-tabs" role="tablist" aria-label="Quản lý tài khoản">
        ${tabs
          .map(
            (t, idx) =>
              `<button type="button" class="auth-tab-btn" role="tab" data-console-tab="${t.id}" aria-selected="${idx === 0}">${esc(t.label)}</button>`
          )
          .join('')}
      </div>
      <div id="auth-console-panel"></div>
    </div>`
  );

  const root = document.getElementById('auth-console-root');
  if (!root) return;
  const panel = root.querySelector('#auth-console-panel');
  let activeTab = 'profile';

  root.querySelector('#auth-console-logout')?.addEventListener('click', async btnEv => {
    const btn = btnEv.currentTarget;
    btn.disabled = true;
    try {
      await authApi('/api/account/logout', { method: 'POST', csrfToken });
      if (accountInfo?.teamMode) {
        location.replace('/login');
        return;
      }
      if (typeof onAuthChange === 'function') await onAuthChange(null);
      document.getElementById('dialog')?.close();
      ctx.toast('Đã đăng xuất an toàn.');
    } catch (err) {
      ctx.toast(err.message || 'Chưa đăng xuất được.');
      btn.disabled = false;
    }
  });

  const renderProfileTab = async () => {
    panel.innerHTML = '<p class="auth-modal-lead">Đang tải hồ sơ cá nhân…</p>';
    try {
      const res = await authApi('/api/account/profile');
      if (res.user) currentUser = res.user;
    } catch {}
    panel.innerHTML = `
      <div class="auth-card">
        <h4 class="auth-card-title">Thông tin cá nhân</h4>
        <form id="auth-profile-form" class="auth-form">
          <div class="auth-grid-2">
            <div class="auth-field">
              <label for="prof-name">Họ và tên</label>
              <input id="prof-name" name="name" maxlength="100" required value="${esc(currentUser.name || '')}">
            </div>
            <div class="auth-field">
              <label for="prof-school">Đơn vị / Trường</label>
              <input id="prof-school" name="school" maxlength="120" value="${esc(currentUser.school || '')}" placeholder="Ví dụ: THPT Chuyên Lê Hồng Phong">
            </div>
          </div>
          <div class="auth-grid-2">
            <div class="auth-field">
              <label for="prof-subject">Bộ môn phụ trách</label>
              <input id="prof-subject" name="subject" maxlength="80" value="${esc(currentUser.subject || '')}" placeholder="Ví dụ: Toán học">
            </div>
            <div class="auth-field">
              <label for="prof-bio">Ghi chú ngắn</label>
              <input id="prof-bio" name="bio" maxlength="300" value="${esc(currentUser.bio || '')}" placeholder="Tổ trưởng chuyên môn…">
            </div>
          </div>
          <p id="prof-feedback" class="auth-feedback" role="status" aria-live="polite"></p>
          <div class="auth-actions-row">
            <button type="submit" class="auth-btn auth-btn--primary">Lưu hồ sơ</button>
          </div>
        </form>
      </div>
      <div class="auth-card">
        <h4 class="auth-card-title">Đổi mật khẩu</h4>
        <form id="auth-pw-form" class="auth-form">
          <div class="auth-field">
            <label for="pw-cur">Mật khẩu hiện tại</label>
            <div class="auth-pw-wrap">
              <input id="pw-cur" name="currentPassword" type="password" autocomplete="current-password" minlength="10" maxlength="200" required>
              ${pwToggleButton('pw-cur')}
            </div>
          </div>
          <div class="auth-grid-2">
            <div class="auth-field">
              <label for="pw-new">Mật khẩu mới</label>
              <div class="auth-pw-wrap">
                <input id="pw-new" name="newPassword" type="password" autocomplete="new-password" minlength="10" maxlength="200" required>
                ${pwToggleButton('pw-new')}
              </div>
            </div>
            <div class="auth-field">
              <label for="pw-confirm">Nhập lại mật khẩu mới</label>
              <div class="auth-pw-wrap">
                <input id="pw-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="10" maxlength="200" required>
                ${pwToggleButton('pw-confirm', 'Hiện mật khẩu xác nhận')}
              </div>
            </div>
          </div>
          <p id="pw-feedback" class="auth-feedback" role="alert" aria-live="polite"></p>
          <div class="auth-actions-row">
            <button type="submit" class="auth-btn">Cập nhật mật khẩu</button>
          </div>
        </form>
      </div>`;
    wirePasswordToggles(panel);

    panel.querySelector('#auth-profile-form')?.addEventListener('submit', async ev => {
      ev.preventDefault();
      const fb = panel.querySelector('#prof-feedback');
      const btn = ev.target.querySelector('button[type="submit"]');
      setFeedback(fb, '');
      btn.disabled = true;
      try {
        const fd = new FormData(ev.target);
        const res = await authApi('/api/account/profile', {
          method: 'PATCH',
          csrfToken,
          body: {
            name: String(fd.get('name') || '').trim(),
            school: String(fd.get('school') || '').trim(),
            subject: String(fd.get('subject') || '').trim(),
            bio: String(fd.get('bio') || '').trim(),
          },
        });
        currentUser = res.user;
        const nameEl = root.querySelector('#auth-console-name');
        const avEl = root.querySelector('#auth-console-avatar');
        if (nameEl) nameEl.textContent = currentUser.name;
        if (avEl) avEl.textContent = (currentUser.name || 'U')[0].toUpperCase();
        setFeedback(fb, 'Đã cập nhật hồ sơ cá nhân.', 'ok');
        if (typeof onAuthChange === 'function') await onAuthChange(res);
      } catch (err) {
        setFeedback(fb, err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    panel.querySelector('#auth-pw-form')?.addEventListener('submit', async ev => {
      ev.preventDefault();
      const fb = panel.querySelector('#pw-feedback');
      const btn = ev.target.querySelector('button[type="submit"]');
      setFeedback(fb, '');
      const fd = new FormData(ev.target);
      const cur = String(fd.get('currentPassword') || '');
      const next = String(fd.get('newPassword') || '');
      const conf = String(fd.get('confirmPassword') || '');
      if (next.length < 10) {
        setFeedback(fb, 'Mật khẩu mới cần ít nhất 10 ký tự.');
        return;
      }
      if (next !== conf) {
        setFeedback(fb, 'Mật khẩu xác nhận chưa khớp.');
        return;
      }
      btn.disabled = true;
      try {
        await authApi('/api/account/password', {
          method: 'POST',
          csrfToken,
          body: { currentPassword: cur, newPassword: next },
        });
        ev.target.reset();
        setFeedback(fb, 'Đã đổi mật khẩu thành công. Các phiên đăng nhập ở thiết bị khác đã được thu hồi.', 'ok');
      } catch (err) {
        setFeedback(fb, err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  };

  const renderDevAccessTab = async () => {
    panel.innerHTML = '<p class="auth-modal-lead">Đang kiểm tra trạng thái quyền truy cập DEV…</p>';
    try {
      const data = await authApi('/api/access-requests/mine');
      const grant = data.activeGrant;
      const requests = data.requests || [];
      panel.innerHTML = `
        <div class="auth-card">
          <div class="auth-card-head">
            <h4 class="auth-card-title">Trạng thái xem dữ liệu tài khoản (Chỉ đọc)</h4>
            <span class="auth-status-pill" data-status="${grant ? 'APPROVED' : 'REVOKED'}">${grant ? 'Đã được ADMIN duyệt' : 'Chưa có quyền xem'}</span>
          </div>
          ${
            grant
              ? `<p class="auth-modal-lead">Quyền xem chỉ đọc đang có hiệu lực${grant.expiresAt ? ` đến <b>${esc(formatEpoch(grant.expiresAt))}</b>` : ''}. Lịch sử truy cập được hệ thống ghi nhận tự động.</p>
                 <div class="auth-actions-row">
                   <button type="button" class="auth-btn auth-btn--primary" id="dev-load-directory">Tải danh sách tài khoản (Chỉ đọc)</button>
                 </div>
                 <div id="dev-directory-container"></div>`
              : `<p class="auth-modal-lead">Mặc định tài khoản <b>DEV</b> không có quyền xem danh sách tài khoản người dùng. Hãy gửi yêu cầu kèm lý do cụ thể để <b>ADMIN</b> xem xét phê duyệt.</p>
                 <form id="dev-request-form" class="auth-form">
                   <div class="auth-field">
                     <label for="dev-reason">Lý do cần xem dữ liệu tài khoản</label>
                     <textarea id="dev-reason" name="reason" rows="3" minlength="10" maxlength="500" required placeholder="Ví dụ: Kiểm tra lỗi đồng bộ vai trò giáo viên cho bản phát hành tuần này (tối thiểu 10 ký tự)…"></textarea>
                   </div>
                   <p id="dev-req-feedback" class="auth-feedback" role="alert" aria-live="polite"></p>
                   <div class="auth-actions-row">
                     <button type="submit" class="auth-btn auth-btn--primary">Gửi yêu cầu tới ADMIN</button>
                   </div>
                 </form>`
          }
        </div>
        <div class="auth-card">
          <h4 class="auth-card-title">Lịch sử yêu cầu của bạn (${requests.length})</h4>
          ${
            requests.length
              ? `<div class="auth-table-wrap"><table class="auth-table">
                  <thead><tr><th>Thời điểm gửi</th><th>Lý do</th><th>Trạng thái</th><th>Hiệu lực đến</th><th>Ghi chú ADMIN</th></tr></thead>
                  <tbody>${requests
                    .map(
                      r => `<tr>
                        <td>${esc(formatEpoch(r.requestedAt))}</td>
                        <td>${esc(r.reason)}</td>
                        <td><span class="auth-status-pill" data-status="${esc(r.status)}">${esc(STATUS_LABELS[r.status] || r.status)}</span></td>
                        <td>${esc(formatEpoch(r.expiresAt))}</td>
                        <td>${esc(r.reviewNote || '—')}</td>
                      </tr>`
                    )
                    .join('')}</tbody>
                </table></div>`
              : '<p class="auth-modal-lead">Chưa có yêu cầu nào.</p>'
          }
        </div>`;

      panel.querySelector('#dev-request-form')?.addEventListener('submit', async ev => {
        ev.preventDefault();
        const fb = panel.querySelector('#dev-req-feedback');
        const btn = ev.target.querySelector('button[type="submit"]');
        const reason = String(panel.querySelector('#dev-reason')?.value || '').trim();
        if (reason.length < 10) {
          setFeedback(fb, 'Vui lòng nêu rõ lý do tối thiểu 10 ký tự.');
          return;
        }
        btn.disabled = true;
        try {
          await authApi('/api/access-requests', { method: 'POST', csrfToken, body: { reason } });
          ctx.toast('Đã gửi yêu cầu truy cập tới ADMIN.');
          await renderDevAccessTab();
        } catch (err) {
          setFeedback(fb, err.message, 'error');
          btn.disabled = false;
        }
      });

      panel.querySelector('#dev-load-directory')?.addEventListener('click', async ev => {
        const btn = ev.currentTarget;
        const box = panel.querySelector('#dev-directory-container');
        btn.disabled = true;
        btn.textContent = 'Đang tải…';
        try {
          const dir = await authApi('/api/directory/users');
          const rows = dir.users || [];
          box.innerHTML = `<p class="auth-hint">Chế độ chỉ đọc — chỉ hiển thị thông tin hồ sơ cơ bản. Lượt truy cập đã được hệ thống ghi nhận.</p>
            <div class="auth-table-wrap"><table class="auth-table">
              <thead><tr><th>Họ tên</th><th>Email</th><th>Vai trò</th><th>Đơn vị</th><th>Bộ môn</th></tr></thead>
              <tbody>${rows
                .map(
                  u => `<tr>
                    <td>${esc(u.name)}</td>
                    <td>${esc(u.email)}</td>
                    <td><span class="auth-role-badge" data-role="${esc(formatRoleLabel(u.rbacRole || u.role))}">${esc(formatRoleLabel(u.rbacRole || u.role))}</span></td>
                    <td>${esc(u.school || '—')}</td>
                    <td>${esc(u.subject || '—')}</td>
                  </tr>`
                )
                .join('')}</tbody>
            </table></div>`;
        } catch (err) {
          box.innerHTML = `<p class="auth-feedback" data-kind="error">${esc(err.message)}</p>`;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Tải lại danh sách tài khoản (Chỉ đọc)';
        }
      });
    } catch (err) {
      panel.innerHTML = `<p class="auth-feedback" data-kind="error">${esc(err.message)}</p>`;
    }
  };

  const renderAdminUsersTab = async () => {
    panel.innerHTML = '<p class="auth-modal-lead">Đang tải danh sách tài khoản…</p>';
    try {
      const data = await authApi('/api/admin/users');
      const users = data.users || [];
      panel.innerHTML = `
        <div class="auth-card">
          <div class="auth-card-head">
            <h4 class="auth-card-title">Danh sách tài khoản (${users.length})</h4>
            <p class="auth-hint">Chỉ ADMIN mới được nâng/hạ vai trò giữa USER, DEV và ADMIN.</p>
          </div>
          <p id="admin-users-feedback" class="auth-feedback" role="status" aria-live="polite"></p>
          <div class="auth-table-wrap"><table class="auth-table">
            <thead><tr><th>Họ tên</th><th>Email</th><th>Vai trò hiện tại</th><th>Phân quyền</th></tr></thead>
            <tbody>${users
              .map(u => {
                const role = formatRoleLabel(u.rbacRole || u.role);
                return `<tr data-user-row="${esc(u.id)}">
                  <td><b>${esc(u.name)}</b>${u.school ? `<div class="auth-user-email">${esc(u.school)}</div>` : ''}</td>
                  <td>${esc(u.email)}</td>
                  <td><span class="auth-role-badge" data-role="${esc(role)}">${esc(role)}</span></td>
                  <td>
                    <div class="auth-actions-row">
                      <select class="auth-inline-select" data-role-select="${esc(u.id)}" aria-label="Chọn vai trò cho ${esc(u.email)}">
                        <option value="USER" ${role === 'USER' ? 'selected' : ''}>USER</option>
                        <option value="DEV" ${role === 'DEV' ? 'selected' : ''}>DEV</option>
                        <option value="ADMIN" ${role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
                      </select>
                      <button type="button" class="auth-btn" data-save-role="${esc(u.id)}">Lưu</button>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}</tbody>
          </table></div>
        </div>`;

      const fb = panel.querySelector('#admin-users-feedback');
      panel.querySelectorAll('[data-save-role]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const uid = btn.dataset.saveRole;
          const sel = panel.querySelector(`[data-role-select="${CSS.escape(uid)}"]`);
          const nextRole = sel?.value || 'USER';
          btn.disabled = true;
          setFeedback(fb, '');
          try {
            await authApi(`/api/admin/users/${encodeURIComponent(uid)}/role`, {
              method: 'PATCH',
              csrfToken,
              body: { role: nextRole },
            });
            setFeedback(fb, `Đã cập nhật vai trò thành ${nextRole}.`, 'ok');
            await renderAdminUsersTab();
          } catch (err) {
            setFeedback(fb, err.message, 'error');
            btn.disabled = false;
          }
        });
      });
    } catch (err) {
      panel.innerHTML = `<p class="auth-feedback" data-kind="error">${esc(err.message)}</p>`;
    }
  };

  const renderAdminRequestsTab = async () => {
    panel.innerHTML = '<p class="auth-modal-lead">Đang tải yêu cầu truy cập từ DEV…</p>';
    try {
      const data = await authApi('/api/admin/access-requests');
      const requests = data.requests || [];
      panel.innerHTML = `
        <div class="auth-card">
          <div class="auth-card-head">
            <h4 class="auth-card-title">Yêu cầu quyền xem dữ liệu của DEV (${requests.length})</h4>
            <p class="auth-hint">Mọi quyết định Chấp thuận, Từ chối hoặc Thu hồi đều được lưu vào lịch sử hoạt động.</p>
          </div>
          <p id="admin-req-feedback" class="auth-feedback" role="status" aria-live="polite"></p>
          ${
            requests.length
              ? `<div class="auth-table-wrap"><table class="auth-table">
                  <thead><tr><th>Tài khoản DEV</th><th>Lý do</th><th>Trạng thái</th><th>Hiệu lực</th><th>Thao tác</th></tr></thead>
                  <tbody>${requests
                    .map(r => {
                      const controls =
                        r.status === 'PENDING'
                          ? `<div class="auth-actions-row">
                              <select class="auth-inline-select" data-req-hours="${esc(r.id)}" aria-label="Thời hạn cấp quyền">
                                <option value="1">1 giờ</option>
                                <option value="4">4 giờ</option>
                                <option value="24" selected>24 giờ</option>
                                <option value="72">3 ngày</option>
                                <option value="168">7 ngày</option>
                              </select>
                              <button type="button" class="auth-btn auth-btn--primary" data-req-action="approve" data-req-id="${esc(r.id)}">Duyệt</button>
                              <button type="button" class="auth-btn auth-btn--danger" data-req-action="reject" data-req-id="${esc(r.id)}">Từ chối</button>
                            </div>`
                          : r.status === 'APPROVED'
                            ? `<button type="button" class="auth-btn auth-btn--danger" data-req-action="revoke" data-req-id="${esc(r.id)}">Thu hồi</button>`
                            : '<span class="auth-hint">Đã đóng</span>';
                      return `<tr>
                        <td><b>${esc(r.devName)}</b><div class="auth-user-email">${esc(r.devEmail)}</div></td>
                        <td>${esc(r.reason)}</td>
                        <td><span class="auth-status-pill" data-status="${esc(r.status)}">${esc(STATUS_LABELS[r.status] || r.status)}</span></td>
                        <td>${esc(formatEpoch(r.expiresAt))}</td>
                        <td>${controls}</td>
                      </tr>`;
                    })
                    .join('')}</tbody>
                </table></div>`
              : '<p class="auth-modal-lead">Chưa có yêu cầu truy cập nào từ DEV.</p>'
          }
        </div>`;

      const fb = panel.querySelector('#admin-req-feedback');
      panel.querySelectorAll('[data-req-action]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const action = btn.dataset.reqAction;
          const reqId = btn.dataset.reqId;
          const hoursEl = panel.querySelector(`[data-req-hours="${CSS.escape(reqId)}"]`);
          const durationHours = hoursEl ? Number(hoursEl.value) : 24;
          btn.disabled = true;
          setFeedback(fb, '');
          try {
            await authApi(`/api/admin/access-requests/${encodeURIComponent(reqId)}/${action}`, {
              method: 'POST',
              csrfToken,
              body: action === 'approve' ? { durationHours, note: '' } : { note: '' },
            });
            await renderAdminRequestsTab();
          } catch (err) {
            setFeedback(fb, err.message, 'error');
            btn.disabled = false;
          }
        });
      });
    } catch (err) {
      panel.innerHTML = `<p class="auth-feedback" data-kind="error">${esc(err.message)}</p>`;
    }
  };

  const renderAdminAuditTab = async (filterAction = '') => {
    panel.innerHTML = '<p class="auth-modal-lead">Đang tải lịch sử hoạt động…</p>';
    try {
      const qs = filterAction ? `?action=${encodeURIComponent(filterAction)}` : '';
      const data = await authApi(`/api/admin/audit-logs${qs}`);
      const logs = data.logs || [];
      panel.innerHTML = `
        <div class="auth-card">
          <div class="auth-card-head">
            <h4 class="auth-card-title">Lịch sử hoạt động (${logs.length})</h4>
            <select id="audit-action-filter" class="auth-inline-select" aria-label="Lọc theo hành động">
              <option value="">Tất cả hành động</option>
              ${Object.entries(ACTION_LABELS)
                .map(
                  ([key, label]) =>
                    `<option value="${esc(key)}" ${filterAction === key ? 'selected' : ''}>${esc(label)}</option>`
                )
                .join('')}
            </select>
          </div>
          ${
            logs.length
              ? `<div class="auth-table-wrap"><table class="auth-table">
                  <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Vai trò</th><th>Hành động</th><th>Chi tiết</th></tr></thead>
                  <tbody>${logs
                    .map(
                      log => `<tr>
                        <td>${esc(formatEpoch(log.createdAt))}</td>
                        <td>${esc(log.actorEmail || log.actorId || 'Hệ thống')}</td>
                        <td><span class="auth-role-badge" data-role="${esc(log.actorRole)}">${esc(log.actorRole)}</span></td>
                        <td><b>${esc(ACTION_LABELS[log.action] || log.action)}</b></td>
                        <td><small>${esc(JSON.stringify(log.metadata || {}))}</small></td>
                      </tr>`
                    )
                    .join('')}</tbody>
                </table></div>`
              : '<p class="auth-modal-lead">Chưa có bản ghi kiểm toán khớp bộ lọc.</p>'
          }
        </div>`;

      panel.querySelector('#audit-action-filter')?.addEventListener('change', ev => {
        renderAdminAuditTab(ev.target.value);
      });
    } catch (err) {
      panel.innerHTML = `<p class="auth-feedback" data-kind="error">${esc(err.message)}</p>`;
    }
  };

  const renderTab = tabId => {
    activeTab = tabId;
    root.querySelectorAll('[data-console-tab]').forEach(btn => {
      btn.setAttribute('aria-selected', String(btn.dataset.consoleTab === activeTab));
    });
    if (activeTab === 'profile') void renderProfileTab();
    else if (activeTab === 'dev-access') void renderDevAccessTab();
    else if (activeTab === 'admin-users') void renderAdminUsersTab();
    else if (activeTab === 'admin-requests') void renderAdminRequestsTab();
    else if (activeTab === 'admin-audit') void renderAdminAuditTab();
  };

  root.querySelectorAll('[data-console-tab]').forEach(btn => {
    btn.addEventListener('click', () => renderTab(btn.dataset.consoleTab));
  });

  renderTab('profile');
}
