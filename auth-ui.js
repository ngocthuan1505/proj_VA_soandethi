/**
 * Giao diện Đăng nhập / Đăng ký, Hồ sơ cá nhân, Phân quyền RBAC (USER / DEV / ADMIN),
 * luồng DEV gửi yêu cầu truy cập chờ ADMIN duyệt và Nhật ký kiểm toán (Audit Log).
 */

import { esc } from './core.js';

const ACTION_LABELS = {
  USER_REGISTERED: 'Đăng ký tài khoản',
  FIRST_USER_ADMIN_BOOTSTRAPPED: 'Khởi tạo quản trị viên đầu tiên',
  ADMIN_SEEDED: 'Khởi tạo quản trị viên hệ thống',
  PASSWORD_AUTO_REHASHED: 'Nâng cấp bảo mật mật khẩu',
  PASSWORD_CHANGED: 'Đổi mật khẩu',
  LOGIN_FAILED_ALERT: 'Cảnh báo nhập sai mật khẩu nhiều lần',
  DEV_REQUEST_ACCESS: 'DEV gửi yêu cầu xem',
  ADMIN_APPROVE_ACCESS: 'ADMIN duyệt yêu cầu DEV',
  ADMIN_REJECT_ACCESS: 'ADMIN từ chối yêu cầu DEV',
  ADMIN_REVOKE_ACCESS: 'ADMIN thu hồi quyền DEV',
  DEV_VIEW_USERS: 'DEV xem danh sách tài khoản',
  DEV_VIEW_USERS_DENIED: 'DEV bị chặn xem (chưa có quyền hiệu lực)',
  ADMIN_CHANGE_ROLE: 'ADMIN thay đổi vai trò',
  ADMIN_DISABLE_USER: 'ADMIN khóa tài khoản',
  ADMIN_ENABLE_USER: 'ADMIN mở khóa tài khoản',
  ADMIN_REVOKE_SESSIONS: 'ADMIN thu hồi mọi phiên đăng nhập',
  ADMIN_RESET_PASSWORD: 'ADMIN cấp mật khẩu tạm',
};

function formatAuditMetadata(log) {
  const meta = log?.metadata && typeof log.metadata === 'object' ? log.metadata : {};
  const parts = [];
  if (meta.targetEmail) parts.push(`Tài khoản: ${meta.targetEmail}`);
  if (meta.oldRole && meta.newRole) parts.push(`Vai trò: ${meta.oldRole} → ${meta.newRole}`);
  else if (meta.fromRole && meta.toRole) parts.push(`Vai trò: ${meta.fromRole} → ${meta.toRole}`);
  else if (meta.role) parts.push(`Vai trò: ${meta.role}`);
  if (typeof meta.failedCount === 'number') parts.push(`Sai liên tiếp: ${meta.failedCount} lần`);
  if (typeof meta.revokedSessions === 'number' && meta.revokedSessions > 0) {
    parts.push(`Thu hồi ${meta.revokedSessions} phiên`);
  }
  if (meta.durationHours) parts.push(`Thời hạn: ${meta.durationHours} giờ`);
  if (meta.expiresAt) parts.push(`Hết hạn: ${formatEpoch(meta.expiresAt)}`);
  if (typeof meta.resultCount === 'number') parts.push(`Đã xem ${meta.resultCount} tài khoản`);
  if (meta.note) parts.push(`Ghi chú: ${meta.note}`);
  if (meta.reason && meta.reason !== 'no_active_grant') parts.push(`Lý do: ${meta.reason}`);
  else if (meta.reason === 'no_active_grant') parts.push('Chưa có quyền xem đang hiệu lực');
  if (meta.email) parts.push(`Email: ${meta.email}`);
  return parts.length ? parts.join(' · ') : '—';
}

function userHealthBadgeHTML(u) {
  if (u?.isActive === false) {
    const tip = u.disabledReason ? ` title="Lý do khóa: ${esc(u.disabledReason)}"` : '';
    return `<span class="auth-status-pill" data-status="DISABLED"${tip}>Đã khóa</span>`;
  }
  if (u?.riskLevel === 'warning' || Number(u?.failedLoginCount || 0) >= 3) {
    const fails = Number(u?.failedLoginCount || 0);
    const label = fails >= 3 ? `Cảnh báo · ${fails} lần sai MK` : `Cảnh báo · ${u.activeSessions} phiên`;
    return `<span class="auth-status-pill" data-status="WARNING">${esc(label)}</span>`;
  }
  return '<span class="auth-status-pill" data-status="ACTIVE">Hoạt động</span>';
}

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
  const token = readCsrfCookie() || csrfToken;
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
    location.assign(initialMode === 'register' ? '/login?mode=register' : '/login');
    return;
  }
  openAccountConsoleModal(ctx, { accountInfo, onAuthChange });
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
      if (res.csrfToken) csrfToken = res.csrfToken;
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
              : `<p class="auth-modal-lead">Tài khoản <b>DEV</b> hỗ trợ xử lý sự cố kỹ thuật nhưng mặc định <b>không được xem</b> dữ liệu tài khoản người dùng (nguyên tắc quyền tối thiểu). Hãy gửi yêu cầu kèm lý do cụ thể để <b>ADMIN</b> cấp quyền chỉ đọc có thời hạn.</p>
                 <form id="dev-request-form" class="auth-form">
                   <div class="auth-field">
                     <label for="dev-reason">Lý do cần xem dữ liệu tài khoản</label>
                     <textarea id="dev-reason" name="reason" rows="3" minlength="10" maxlength="500" required placeholder="Ví dụ: Đối chiếu lỗi giáo viên bị khóa tài khoản hoặc đồng bộ hồ sơ trường học (tối thiểu 10 ký tự)…"></textarea>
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
          const allRows = dir.users || [];
          const renderDevRows = filterText => {
            const q = String(filterText || '').trim().toLowerCase();
            const rows = q
              ? allRows.filter(u => `${u.name} ${u.email} ${u.school || ''} ${u.subject || ''}`.toLowerCase().includes(q))
              : allRows;
            const tbody = box.querySelector('#dev-dir-tbody');
            if (!tbody) return;
            tbody.innerHTML = rows.length
              ? rows
                  .map(
                    u => `<tr>
                      <td><b>${esc(u.name)}</b><div class="auth-user-email">${esc(u.email)}</div></td>
                      <td><span class="auth-role-badge" data-role="${esc(formatRoleLabel(u.rbacRole || u.role))}">${esc(formatRoleLabel(u.rbacRole || u.role))}</span></td>
                      <td>${userHealthBadgeHTML(u)}<div class="auth-user-email">${u.activeSessions || 0} phiên · ${u.failedLoginCount || 0} sai MK</div></td>
                      <td>${esc(u.school || '—')}${u.subject ? `<div class="auth-user-email">${esc(u.subject)}</div>` : ''}</td>
                      <td>${esc(formatEpoch(u.lastLoginAt))}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="5"><span class="auth-hint">Không có tài khoản nào khớp từ khóa.</span></td></tr>';
          };
          box.innerHTML = `<div class="auth-toolbar">
              <p class="auth-hint">Chế độ <b>Chỉ đọc</b> để chẩn đoán lỗi (ẩn mật khẩu/token, không có quyền sửa/khóa). Lượt truy cập đã ghi Audit Log.</p>
              <input type="search" id="dev-dir-search" class="auth-search-input" placeholder="Lọc nhanh theo tên, email, trường…" aria-label="Lọc danh sách tài khoản">
            </div>
            <div class="auth-table-wrap"><table class="auth-table">
              <thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Tình trạng kỹ thuật</th><th>Đơn vị / Bộ môn</th><th>Đăng nhập gần nhất</th></tr></thead>
              <tbody id="dev-dir-tbody"></tbody>
            </table></div>`;
          renderDevRows('');
          box.querySelector('#dev-dir-search')?.addEventListener('input', e => renderDevRows(e.target.value));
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

  const adminState = {
    q: '',
    role: '',
    status: '',
    page: 1,
    pageSize: 10,
    selectedUserId: '',
    tempPasswordNotice: null,
  };

  const renderUserDetailPanel = async (host, targetUserId, fb) => {
    if (!host) return;
    if (!targetUserId) {
      host.innerHTML = '';
      return;
    }
    host.innerHTML = '<div class="auth-detail-panel"><p class="auth-modal-lead">Đang tải chi tiết tài khoản…</p></div>';
    try {
      const detail = await authApi(`/api/admin/users/${encodeURIComponent(targetUserId)}`);
      const u = detail.user;
      const logs = detail.recentLogs || [];
      const isSelf = u.id === currentUser.id;
      const role = formatRoleLabel(u.rbacRole || u.role);
      const tempNotice =
        adminState.tempPasswordNotice && adminState.tempPasswordNotice.userId === u.id
          ? `<div class="auth-temp-pw-box" role="status">
              <div>
                <b>Mật khẩu tạm cấp 1 lần cho ${esc(u.email)}:</b>
                <code id="admin-temp-pw-code">${esc(adminState.tempPasswordNotice.password)}</code>
                <div class="auth-hint">Gửi cho giáo viên đăng nhập và yêu cầu đổi mật khẩu ngay. Toàn bộ phiên cũ (${adminState.tempPasswordNotice.revokedSessions}) đã bị thu hồi.</div>
              </div>
              <button type="button" class="auth-btn" id="admin-copy-temp-pw">Sao chép</button>
            </div>`
          : '';

      host.innerHTML = `
        <div class="auth-detail-panel" data-detail-user="${esc(u.id)}">
          <div class="auth-card-head">
            <div>
              <h4 class="auth-card-title">Hồ sơ giám sát: ${esc(u.name)} ${isSelf ? '<span class="auth-self-tag">Tài khoản của bạn</span>' : ''}</h4>
              <div class="auth-user-email">${esc(u.email)} · ${esc(role)} · ${u.isActive ? 'Đang hoạt động' : 'Đang bị khóa'}</div>
            </div>
            <button type="button" class="auth-btn" id="admin-close-detail">Đóng chi tiết</button>
          </div>
          ${tempNotice}
          <div class="auth-detail-grid">
            <div class="auth-detail-item"><span>Đơn vị / Trường</span><b>${esc(u.school || 'Chưa cập nhật')}</b></div>
            <div class="auth-detail-item"><span>Bộ môn</span><b>${esc(u.subject || 'Chưa cập nhật')}</b></div>
            <div class="auth-detail-item"><span>Đăng nhập gần nhất</span><b>${esc(formatEpoch(u.lastLoginAt))}${u.lastLoginIp ? ` (${esc(u.lastLoginIp)})` : ''}</b></div>
            <div class="auth-detail-item"><span>Phiên đang mở</span><b>${Number(u.activeSessions || 0)} thiết bị</b></div>
            <div class="auth-detail-item"><span>Nhập sai mật khẩu liên tiếp</span><b>${Number(u.failedLoginCount || 0)} lần${u.lastFailedLoginAt ? ` · ${esc(formatEpoch(u.lastFailedLoginAt))}` : ''}</b></div>
            <div class="auth-detail-item"><span>Ngày tạo tài khoản</span><b>${esc(formatEpoch(u.createdAt))}</b></div>
          </div>
          ${
            !u.isActive
              ? `<p class="auth-feedback" data-kind="error"><b>Tài khoản đang bị khóa</b> (${esc(formatEpoch(u.disabledAt))}) — Lý do: ${esc(u.disabledReason || 'Không ghi rõ')}</p>`
              : Number(u.failedLoginCount || 0) >= 3
                ? `<p class="auth-feedback" data-kind="info">Phát hiện <b>${Number(u.failedLoginCount)} lần nhập sai mật khẩu liên tiếp</b>. Bạn có thể kiểm tra nhật ký bên dưới để quyết định cấp mật khẩu tạm hoặc tạm khóa tài khoản.</p>`
                : ''
          }
          ${
            isSelf
              ? '<p class="auth-hint">Để chống mất quyền quản trị, hệ thống khóa các thao tác tự đổi vai trò, tự khóa hoặc đặt lại mật khẩu trên chính tài khoản của bạn. Hãy dùng tab <b>Hồ sơ cá nhân</b> để đổi mật khẩu.</p>'
              : `<div class="auth-governance-actions">
                  ${
                    u.isActive
                      ? `<div class="auth-lock-row">
                          <input type="text" id="admin-lock-reason" class="auth-search-input" maxlength="300" placeholder="Nhập lý do khóa (VD: Giáo viên báo nghi lộ mật khẩu / chuyển công tác)…">
                          <button type="button" class="auth-btn auth-btn--danger" id="admin-lock-btn">Khóa tài khoản</button>
                        </div>`
                      : `<div class="auth-actions-row">
                          <button type="button" class="auth-btn auth-btn--primary" id="admin-unlock-btn">Mở khóa tài khoản</button>
                        </div>`
                  }
                  <div class="auth-actions-row">
                    <button type="button" class="auth-btn" id="admin-revoke-sessions-btn">Buộc đăng xuất mọi thiết bị (${Number(u.activeSessions || 0)})</button>
                    <button type="button" class="auth-btn" id="admin-reset-pw-btn">Cấp mật khẩu tạm 1 lần</button>
                  </div>
                </div>`
          }
          <div>
            <h5 class="auth-subhead">Hoạt động kiểm toán gần nhất của tài khoản này (${logs.length})</h5>
            ${
              logs.length
                ? `<div class="auth-table-wrap"><table class="auth-table">
                    <thead><tr><th>Thời gian</th><th>Hành động</th><th>Thực hiện bởi</th><th>Chi tiết</th></tr></thead>
                    <tbody>${logs
                      .map(
                        lg => `<tr>
                          <td>${esc(formatEpoch(lg.createdAt))}</td>
                          <td><b>${esc(ACTION_LABELS[lg.action] || lg.action)}</b></td>
                          <td>${esc(lg.actorEmail || lg.actorRole || 'Hệ thống')}</td>
                          <td><small>${esc(formatAuditMetadata(lg))}</small></td>
                        </tr>`
                      )
                      .join('')}</tbody>
                  </table></div>`
                : '<p class="auth-hint">Chưa có sự kiện bất thường hoặc thao tác quản trị nào trên tài khoản này.</p>'
            }
          </div>
        </div>`;

      host.querySelector('#admin-close-detail')?.addEventListener('click', () => {
        adminState.selectedUserId = '';
        adminState.tempPasswordNotice = null;
        host.innerHTML = '';
      });
      host.querySelector('#admin-copy-temp-pw')?.addEventListener('click', async () => {
        const txt = host.querySelector('#admin-temp-pw-code')?.textContent || '';
        try {
          await navigator.clipboard?.writeText?.(txt);
          ctx.toast('Đã sao chép mật khẩu tạm.');
        } catch {
          ctx.toast('Hãy bôi đen và sao chép mật khẩu tạm.');
        }
      });
      host.querySelector('#admin-lock-btn')?.addEventListener('click', async ev => {
        const reason = String(host.querySelector('#admin-lock-reason')?.value || '').trim();
        if (reason.length < 5) {
          setFeedback(fb, 'Vui lòng nhập lý do khóa tối thiểu 5 ký tự để lưu vết kiểm toán.', 'error');
          host.querySelector('#admin-lock-reason')?.focus();
          return;
        }
        ev.currentTarget.disabled = true;
        setFeedback(fb, '');
        try {
          await authApi(`/api/admin/users/${encodeURIComponent(u.id)}/status`, {
            method: 'PATCH',
            csrfToken,
            body: { isActive: false, reason },
          });
          setFeedback(fb, `Đã khóa tài khoản ${u.email} và thu hồi mọi phiên đang mở.`, 'ok');
          await renderAdminUsersTab();
        } catch (err) {
          setFeedback(fb, err.message, 'error');
          ev.currentTarget.disabled = false;
        }
      });
      host.querySelector('#admin-unlock-btn')?.addEventListener('click', async ev => {
        ev.currentTarget.disabled = true;
        setFeedback(fb, '');
        try {
          await authApi(`/api/admin/users/${encodeURIComponent(u.id)}/status`, {
            method: 'PATCH',
            csrfToken,
            body: { isActive: true, reason: 'Quản trị viên mở khóa lại tài khoản' },
          });
          setFeedback(fb, `Đã mở khóa tài khoản ${u.email}.`, 'ok');
          await renderAdminUsersTab();
        } catch (err) {
          setFeedback(fb, err.message, 'error');
          ev.currentTarget.disabled = false;
        }
      });
      host.querySelector('#admin-revoke-sessions-btn')?.addEventListener('click', async ev => {
        ev.currentTarget.disabled = true;
        setFeedback(fb, '');
        try {
          const res = await authApi(`/api/admin/users/${encodeURIComponent(u.id)}/revoke-sessions`, {
            method: 'POST',
            csrfToken,
          });
          setFeedback(fb, `Đã buộc đăng xuất ${res.revokedSessions || 0} phiên của ${u.email}.`, 'ok');
          await renderAdminUsersTab();
        } catch (err) {
          setFeedback(fb, err.message, 'error');
          ev.currentTarget.disabled = false;
        }
      });
      host.querySelector('#admin-reset-pw-btn')?.addEventListener('click', async ev => {
        ev.currentTarget.disabled = true;
        setFeedback(fb, '');
        try {
          const res = await authApi(`/api/admin/users/${encodeURIComponent(u.id)}/reset-password`, {
            method: 'POST',
            csrfToken,
          });
          adminState.tempPasswordNotice = {
            userId: u.id,
            password: res.temporaryPassword,
            revokedSessions: res.revokedSessions || 0,
          };
          setFeedback(fb, `Đã cấp mật khẩu tạm mới cho ${u.email}.`, 'ok');
          await renderAdminUsersTab();
        } catch (err) {
          setFeedback(fb, err.message, 'error');
          ev.currentTarget.disabled = false;
        }
      });
    } catch (err) {
      host.innerHTML = `<p class="auth-feedback" data-kind="error">${esc(err.message)}</p>`;
    }
  };

  const renderAdminUsersTab = async () => {
    panel.innerHTML = '<p class="auth-modal-lead">Đang tải danh sách tài khoản…</p>';
    try {
      const qs = new URLSearchParams({
        q: adminState.q,
        role: adminState.role,
        status: adminState.status,
        page: String(adminState.page),
        pageSize: String(adminState.pageSize),
      });
      const data = await authApi(`/api/admin/users?${qs.toString()}`);
      const users = data.users || [];
      const pg = data.pagination || { page: 1, pageSize: 10, total: users.length, totalPages: 1 };
      const sum = data.summary || {
        total: users.length,
        active: users.length,
        disabled: 0,
        admins: 0,
        devs: 0,
        users: 0,
        atRisk: 0,
        activeSessions: 0,
        pendingDevRequests: 0,
      };
      adminState.page = pg.page;

      const startIdx = pg.total === 0 ? 0 : (pg.page - 1) * pg.pageSize + 1;
      const endIdx = Math.min(pg.total, pg.page * pg.pageSize);

      panel.innerHTML = `
        <div class="auth-kpi-grid" aria-label="Tổng quan tài khoản hệ thống">
          <button type="button" class="auth-kpi-card ${!adminState.status && !adminState.role ? 'is-active' : ''}" data-kpi-filter="all">
            <span>Tổng tài khoản</span>
            <strong>${sum.total}</strong>
            <small>${sum.admins} ADMIN · ${sum.devs} DEV · ${sum.users} USER</small>
          </button>
          <button type="button" class="auth-kpi-card ${adminState.status === 'active' ? 'is-active' : ''}" data-kpi-filter="active">
            <span>Đang hoạt động</span>
            <strong>${sum.active}</strong>
            <small>${sum.activeSessions} phiên đang mở</small>
          </button>
          <button type="button" class="auth-kpi-card ${sum.atRisk > 0 ? 'is-warn' : ''} ${adminState.status === 'warning' ? 'is-active' : ''}" data-kpi-filter="warning">
            <span>Cảnh báo đăng nhập</span>
            <strong>${sum.atRisk}</strong>
            <small>Sai MK ≥ 3 lần hoặc ≥ 4 phiên</small>
          </button>
          <button type="button" class="auth-kpi-card ${sum.disabled > 0 ? 'is-danger' : ''} ${adminState.status === 'disabled' ? 'is-active' : ''}" data-kpi-filter="disabled">
            <span>Đã tạm khóa</span>
            <strong>${sum.disabled}</strong>
            <small>Giữ nguyên dữ liệu đề thi</small>
          </button>
        </div>
        <div class="auth-card">
          <div class="auth-card-head">
            <div>
              <h4 class="auth-card-title">Quản trị tài khoản (${pg.total} khớp lọc)</h4>
              <p class="auth-hint">Theo dõi số lần sai mật khẩu, phiên đang mở và lý do khóa để quyết định cấp mật khẩu tạm, thu hồi phiên hoặc khóa/mở khóa. Hệ thống khóa thao tác tự đổi quyền/tự khóa chính bạn.</p>
            </div>
          </div>
          <form id="admin-users-filter-form" class="auth-toolbar">
            <input type="search" id="admin-user-search" class="auth-search-input" value="${esc(adminState.q)}" placeholder="Tìm theo tên, email, trường, bộ môn…" aria-label="Tìm kiếm tài khoản">
            <select id="admin-user-role-filter" class="auth-inline-select" aria-label="Lọc theo vai trò">
              <option value="">Tất cả vai trò</option>
              <option value="ADMIN" ${adminState.role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
              <option value="DEV" ${adminState.role === 'DEV' ? 'selected' : ''}>DEV</option>
              <option value="USER" ${adminState.role === 'USER' ? 'selected' : ''}>USER</option>
            </select>
            <select id="admin-user-status-filter" class="auth-inline-select" aria-label="Lọc theo trạng thái">
              <option value="">Tất cả trạng thái</option>
              <option value="active" ${adminState.status === 'active' ? 'selected' : ''}>Đang hoạt động</option>
              <option value="warning" ${adminState.status === 'warning' ? 'selected' : ''}>Cảnh báo đăng nhập</option>
              <option value="disabled" ${adminState.status === 'disabled' ? 'selected' : ''}>Đã tạm khóa</option>
            </select>
            <button type="submit" class="auth-btn auth-btn--primary">Lọc</button>
          </form>
          <p id="admin-users-feedback" class="auth-feedback" role="status" aria-live="polite"></p>
          <div class="auth-table-wrap"><table class="auth-table">
            <thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Tình trạng &amp; Hoạt động</th><th>Phân quyền &amp; Tác vụ</th></tr></thead>
            <tbody>${
              users.length
                ? users
                    .map(u => {
                      const role = formatRoleLabel(u.rbacRole || u.role);
                      const isSelf = u.id === currentUser.id;
                      const loginMeta = u.lastLoginAt
                        ? `ĐN: ${formatEpoch(u.lastLoginAt)}`
                        : 'Chưa đăng nhập lại';
                      const subMeta = u.isActive === false && u.disabledReason
                        ? `Lý do: ${u.disabledReason}`
                        : `${loginMeta} · ${Number(u.activeSessions || 0)} phiên`;
                      const controls = isSelf
                        ? `<div class="auth-actions-row">
                            <span class="auth-self-tag" title="Không thể tự đổi vai trò hoặc tự khóa chính mình">Tài khoản của bạn</span>
                            <button type="button" class="auth-btn" data-inspect-user="${esc(u.id)}">Chi tiết</button>
                          </div>`
                        : `<div class="auth-actions-row">
                            <select class="auth-inline-select" data-role-select="${esc(u.id)}" aria-label="Chọn vai trò cho ${esc(u.email)}">
                              <option value="USER" ${role === 'USER' ? 'selected' : ''}>USER</option>
                              <option value="DEV" ${role === 'DEV' ? 'selected' : ''}>DEV</option>
                              <option value="ADMIN" ${role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
                            </select>
                            <button type="button" class="auth-btn" data-save-role="${esc(u.id)}">Lưu</button>
                            <button type="button" class="auth-btn" data-inspect-user="${esc(u.id)}">Chi tiết</button>
                          </div>`;
                      return `<tr data-user-row="${esc(u.id)}" class="${adminState.selectedUserId === u.id ? 'is-selected' : ''}">
                        <td>
                          <b>${esc(u.name)}</b> ${isSelf ? '<span class="auth-self-tag">Bạn</span>' : ''}
                          <div class="auth-user-email">${esc(u.email)}${u.school ? ` · ${esc(u.school)}` : ''}</div>
                        </td>
                        <td><span class="auth-role-badge" data-role="${esc(role)}">${esc(role)}</span></td>
                        <td>
                          ${userHealthBadgeHTML(u)}
                          <div class="auth-user-email">${esc(subMeta)}</div>
                        </td>
                        <td>${controls}</td>
                      </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="4"><span class="auth-hint">Không tìm thấy tài khoản nào khớp điều kiện lọc.</span></td></tr>'
            }</tbody>
          </table></div>
          <div class="auth-pagination">
            <span class="auth-hint">Hiển thị ${startIdx}–${endIdx} / ${pg.total} tài khoản · Trang ${pg.page} / ${pg.totalPages}</span>
            <div class="auth-actions-row">
              <button type="button" class="auth-btn" id="admin-page-prev" ${pg.page <= 1 ? 'disabled' : ''}>Trang trước</button>
              <button type="button" class="auth-btn" id="admin-page-next" ${pg.page >= pg.totalPages ? 'disabled' : ''}>Trang sau</button>
            </div>
          </div>
        </div>
        <div id="admin-user-detail-box"></div>`;

      const fb = panel.querySelector('#admin-users-feedback');
      const detailBox = panel.querySelector('#admin-user-detail-box');

      panel.querySelectorAll('[data-kpi-filter]').forEach(card => {
        card.addEventListener('click', () => {
          const kind = card.dataset.kpiFilter;
          adminState.status = kind === 'all' ? '' : kind;
          if (kind === 'all') adminState.role = '';
          adminState.page = 1;
          void renderAdminUsersTab();
        });
      });

      panel.querySelector('#admin-users-filter-form')?.addEventListener('submit', ev => {
        ev.preventDefault();
        adminState.q = String(panel.querySelector('#admin-user-search')?.value || '').trim();
        adminState.role = String(panel.querySelector('#admin-user-role-filter')?.value || '');
        adminState.status = String(panel.querySelector('#admin-user-status-filter')?.value || '');
        adminState.page = 1;
        void renderAdminUsersTab();
      });

      panel.querySelector('#admin-user-role-filter')?.addEventListener('change', ev => {
        adminState.role = ev.target.value;
        adminState.page = 1;
        void renderAdminUsersTab();
      });

      panel.querySelector('#admin-user-status-filter')?.addEventListener('change', ev => {
        adminState.status = ev.target.value;
        adminState.page = 1;
        void renderAdminUsersTab();
      });

      panel.querySelector('#admin-page-prev')?.addEventListener('click', () => {
        if (adminState.page > 1) {
          adminState.page -= 1;
          void renderAdminUsersTab();
        }
      });

      panel.querySelector('#admin-page-next')?.addEventListener('click', () => {
        if (adminState.page < pg.totalPages) {
          adminState.page += 1;
          void renderAdminUsersTab();
        }
      });

      panel.querySelectorAll('[data-inspect-user]').forEach(btn => {
        btn.addEventListener('click', () => {
          const uid = btn.dataset.inspectUser;
          adminState.selectedUserId = uid;
          panel.querySelectorAll('tr[data-user-row]').forEach(tr => {
            tr.classList.toggle('is-selected', tr.dataset.userRow === uid);
          });
          void renderUserDetailPanel(detailBox, uid, fb);
        });
      });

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

      if (adminState.selectedUserId) {
        await renderUserDetailPanel(detailBox, adminState.selectedUserId, fb);
      }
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
                        <td><small>${esc(formatAuditMetadata(log))}</small></td>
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
