/* Shared JS utilities for all pages */
const API_BASE = '/api';
const TOKEN_KEY = 'blocklog_token';
const USER_KEY = 'blocklog_user';

// ==================== AUTH & SESSION ====================
function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function getCurrentUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setAuthSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function requireLogin() {
  const token = getAuthToken();
  const user = getCurrentUser();
  if (!token || !user) {
    window.location.href = '/login';
    return null;
  }
  return user;
}

function hasRole(...roles) {
  const user = getCurrentUser();
  return !!(user && roles.includes(user.role));
}

function logout() {
  clearAuthSession();
  window.location.href = '/login';
}

function getRoleLabel(role) {
  const map = {
    ADMIN: { text: 'Admin', cls: 'badge-critical', icon: '🛡️' },
    ANALYST: { text: 'Analyst', cls: 'badge-info', icon: '🔎' },
    AUDITOR: { text: 'Auditor', cls: 'badge-success', icon: '📋' },
  };
  const info = map[role] || { text: role || 'Guest', cls: 'badge-info', icon: '👤' };
  return `<span class="badge ${info.cls}">${info.icon} ${info.text}</span>`;
}

// ==================== SECURITY / ESCAPING ====================
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==================== TOAST NOTIFICATIONS ====================
function showToast(message, type = 'info', duration = 4000) {
  const container = document.getElementById('toast-container') || createToastContainer();
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span>${icons[type] || 'ℹ️'}</span><span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

function createToastContainer() {
  const el = document.createElement('div');
  el.id = 'toast-container';
  document.body.appendChild(el);
  return el;
}

// ==================== API HELPERS ====================
async function apiRequest(method, endpoint, data = null) {
  const headers = {};
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (data !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(API_BASE + endpoint, {
    method,
    headers,
    body: data !== null ? JSON.stringify(data) : undefined,
  });

  if (res.status === 401 && !endpoint.startsWith('/auth/login')) {
    clearAuthSession();
    window.location.href = '/login';
    throw new Error('Phiên đăng nhập đã hết hạn');
  }

  const json = await res.json();
  return { ok: res.ok, status: res.status, json };
}

async function apiGet(endpoint) {
  const { ok, status, json } = await apiRequest('GET', endpoint);
  if (!ok || !json.success) {
    throw new Error(json?.error || `HTTP ${status}`);
  }
  return json;
}

async function apiPost(endpoint, data = {}) {
  const { json } = await apiRequest('POST', endpoint, data);
  return json;
}

async function apiPatch(endpoint, data = {}) {
  const { json } = await apiRequest('PATCH', endpoint, data);
  return json;
}

async function apiDelete(endpoint) {
  const { json } = await apiRequest('DELETE', endpoint);
  return json;
}

// ==================== FORMATTING ====================
function formatTimestamp(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  } catch { return ts; }
}

function shortHash(hash) {
  if (!hash) return '—';
  return hash.substring(0, 8) + '...' + hash.substring(hash.length - 8);
}

function getLevelBadge(level) {
  const map = {
    CRITICAL: 'badge-critical',
    ERROR: 'badge-error',
    WARNING: 'badge-warning',
    INFO: 'badge-info',
  };
  const icons = {
    CRITICAL: '🔴',
    ERROR: '🟠',
    WARNING: '🟡',
    INFO: '🔵',
  };
  const cls = map[level] || 'badge-info';
  return `<span class="badge ${cls}">${icons[level] || ''} ${escapeHtml(level)}</span>`;
}

function getStatusBadge(status) {
  const map = {
    BLOCKED: 'badge-danger',
    FAILED: 'badge-warning',
    SUCCESS: 'badge-success',
    ALLOWED: 'badge-info',
  };
  return `<span class="badge ${map[status] || 'badge-info'}">${escapeHtml(status || '—')}</span>`;
}

function getTamperedBadge(isTampered) {
  if (isTampered) return `<span class="badge badge-tampered">⚠️ GIẢ MẠO</span>`;
  return `<span class="badge badge-success">✓ Nguyên vẹn</span>`;
}

function getBlockchainBadge(txHash) {
  if (txHash) return `<span class="badge badge-info" title="${escapeHtml(txHash)}">⛓️ On-Chain</span>`;
  return `<span class="badge" style="background:rgba(107,114,128,0.2);color:#9ca3af;border:1px solid rgba(107,114,128,0.3);">Off-Chain</span>`;
}

// ==================== SIDEBAR ACTIVE STATE ====================
function setActiveSidebarItem(page) {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.remove('active');
  });
  const active = document.querySelector(`.nav-item[data-page="${page}"]`);
  if (active) active.classList.add('active');
}

// ==================== BLOCKCHAIN STATUS ====================
async function loadBlockchainStatus() {
  try {
    const res = await apiGet('/blockchain/status');
    const status = res.data;
    const dotEl = document.getElementById('bc-status-dot');
    const textEl = document.getElementById('bc-status-text');
    const blockEl = document.getElementById('bc-block-num');

    if (status.connected) {
      if (dotEl) { dotEl.className = 'bc-status-dot'; }
      if (textEl) textEl.textContent = 'Đang kết nối';
      if (blockEl) blockEl.textContent = `Block #${status.blockNumber}`;
    } else {
      if (dotEl) { dotEl.className = 'bc-status-dot offline'; }
      if (textEl) textEl.textContent = 'Mất kết nối';
      if (blockEl) blockEl.textContent = '—';
    }
  } catch {
    const dotEl = document.getElementById('bc-status-dot');
    const textEl = document.getElementById('bc-status-text');
    if (dotEl) dotEl.className = 'bc-status-dot offline';
    if (textEl) textEl.textContent = 'Offline';
  }
}

// ==================== SIDEBAR HTML ====================
function getSidebarHTML(activePage) {
  const user = getCurrentUser();
  const isAdmin = user && user.role === 'ADMIN';

  const navItems = [
    { page: 'dashboard', icon: '📊', label: 'Dashboard', href: '/' },
    { page: 'logs', icon: '📋', label: 'Danh Sách Log', href: '/logs' },
    { page: 'verify', icon: '🔍', label: 'Kiểm Tra Toàn Vẹn', href: '/logs?mode=verify' },
  ];

  if (isAdmin) {
    navItems.push({ page: 'tamper', icon: '🎭', label: 'Mô Phỏng Giả Mạo', href: '/logs?mode=tamper' });
  }

  navItems.push({
    page: 'audit',
    icon: '📜',
    label: isAdmin ? 'Audit & Tài Khoản' : 'Audit Trail',
    href: '/audit',
  });

  const userBox = user
    ? `
      <div style="padding:0.75rem;margin:0 0.75rem 0.75rem;background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius-md);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:4px;">
          <span style="font-size:0.78rem;font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(user.full_name)}</span>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
          <code style="font-size:0.7rem;color:var(--text-muted);">@${escapeHtml(user.username)}</code>
          ${getRoleLabel(user.role)}
        </div>
        <button onclick="logout()" class="btn btn-ghost btn-sm" style="width:100%;justify-content:center;margin-top:0.6rem;">
          🚪 Đăng Xuất
        </button>
      </div>
    `
    : '';

  return `
    <aside class="sidebar">
      <div class="sidebar-logo">
        <div class="logo-icon">🔐</div>
        <div>
          <div class="logo-text">BlockLog Guard</div>
          <div class="logo-sub">BLOCKCHAIN SECURITY</div>
        </div>
      </div>
      
      <nav class="sidebar-nav">
        <div class="nav-section-title">Navigation</div>
        ${navItems.map(item => `
          <a href="${item.href}" class="nav-item${activePage === item.page ? ' active' : ''}" data-page="${item.page}">
            <span class="nav-icon">${item.icon}</span>
            <span>${item.label}</span>
          </a>
        `).join('')}

        <div class="nav-section-title" style="margin-top:1rem;">Thông Tin</div>
        <div class="blockchain-status">
          <div class="flex items-center gap-1" style="margin-bottom:6px;">
            <span class="bc-status-dot" id="bc-status-dot"></span>
            <span style="font-size:0.75rem;font-weight:600;color:var(--text-secondary)" id="bc-status-text">Đang kết nối...</span>
          </div>
          <div style="font-size:0.65rem;color:var(--text-muted);">Blockchain RPC Node</div>
          <div style="font-size:0.65rem;color:var(--primary-light);margin-top:3px;" id="bc-block-num">—</div>
        </div>
      </nav>
      
      ${userBox}

      <div style="padding:0.75rem;border-top:1px solid var(--border);">
        <div style="font-size:0.65rem;color:var(--text-muted);text-align:center;">
          Đồ Án Chuyên Ngành<br>
          <span style="color:var(--primary-light)">Blockchain Log Integrity</span>
        </div>
      </div>
    </aside>
  `;
}
