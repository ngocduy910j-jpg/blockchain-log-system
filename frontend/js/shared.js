/* Shared JS utilities for all pages */
const API_BASE = '/api';
const TOKEN_KEY = 'blocklog_token';
const USER_KEY = 'blocklog_user';

// Auth & Session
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
    const next = { '/windows.html': 'windows', '/deposits.html': 'deposits' }[location.pathname];
    window.location.href = next ? '/login?source=' + next : '/login';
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
    ADMIN: { text: 'Admin', cls: 'badge-critical' },
    ANALYST: { text: 'Analyst', cls: 'badge-info' },
    AUDITOR: { text: 'Auditor', cls: 'badge-success' },
  };
  const info = map[role] || { text: role || 'Guest', cls: 'badge-info' };
  return `<span class="badge ${info.cls}">${info.text}</span>`;
}

// Security / Escaping
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Toast notifications
function showToast(message, type = 'info', duration = 4000) {
  const container = document.getElementById('toast-container') || createToastContainer();
  const icons = { success: 'check', error: 'alerts', warning: 'alerts', info: 'unknown' };

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span style="font-weight:700;">${icon(icons[type] || 'unknown', 18)}</span><span>${escapeHtml(message)}</span>`;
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

// API helpers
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

// Formatting
function formatTimestamp(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return ts;
  }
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
  const cls = map[level] || 'badge-info';
  return `<span class="badge ${cls}">${escapeHtml(level)}</span>`;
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

function integrityBadge(state) {
  const badges = {
    verified: ['success', 'Nguyên vẹn'],
    tampered: ['tampered', 'Bị sửa đổi'],
    pending: ['warning', 'Chưa kiểm tra'],
    unavailable: ['neutral', 'Không thể xác minh'],
    legacy: ['info', 'Lịch sử cũ · chưa rõ nguồn'],
  };
  const [color, label] = badges[state] || badges.pending;
  return (
    '<span class="badge badge-' +
    color +
    '">' +
    icon({ verified: 'verify', tampered: 'alerts', pending: 'clock' }[state] || 'unknown') +
    label +
    '</span>'
  );
}

function getBlockchainBadge(txHash) {
  if (txHash) return `<span class="badge badge-info" title="${escapeHtml(txHash)}">Có mã TX</span>`;
  return `<span class="badge badge-neutral">Chờ ghi</span>`;
}

// Sidebar active state
function setActiveSidebarItem(page) {
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.remove('active');
  });
  const active = document.querySelector(`.nav-item[data-page="${page}"]`);
  if (active) active.classList.add('active');
}

// Blockchain status
async function loadBlockchainStatus() {
  try {
    const res = await apiGet('/blockchain/status');
    const status = res.data;
    const dotEl = document.getElementById('bc-status-dot');
    const textEl = document.getElementById('bc-status-text');
    const blockEl = document.getElementById('bc-block-num');

    if (status.connected) {
      if (dotEl) {
        dotEl.className = 'bc-status-dot';
      }
      if (textEl) textEl.textContent = 'Đã kết nối';
      if (blockEl) blockEl.textContent = `Block #${status.blockNumber}`;
    } else {
      if (dotEl) {
        dotEl.className = 'bc-status-dot offline';
      }
      if (textEl) textEl.textContent = 'Mất kết nối';
      if (blockEl) blockEl.textContent = '—';
    }
    return status;
  } catch {
    const dotEl = document.getElementById('bc-status-dot');
    const textEl = document.getElementById('bc-status-text');
    if (dotEl) dotEl.className = 'bc-status-dot offline';
    if (textEl) textEl.textContent = 'Mất kết nối';
    const block = document.getElementById('bc-block-num');
    if (block) block.textContent = '—';
    return { connected: false };
  }
}
