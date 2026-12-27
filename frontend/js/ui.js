function icon(key, size = 19) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="/assets/lucide.svg#${key}"/></svg>`;
}
function getSidebarHTML(active) {
  const user = getCurrentUser();
  if (active === 'windows') active = 'server';
  const sections = [
    [
      'Giám sát',
      ['dashboard', 'Tổng quan', '/'],
      ['logs', 'Nhật ký an ninh', '/logs'],
      ['server', 'Windows Event Log', '/windows.html'],
      ['alerts', 'Cảnh báo', '/alerts.html'],
    ],
    [
      'Xác minh',
      ['verify', 'Toàn vẹn dữ liệu', '/verification.html'],
      ['blockchain', 'Blockchain', '/blockchain.html'],
    ],
    ['Quản trị', ['audit', 'Nhật ký kiểm toán', '/audit']],
  ];
  if (active === 'key') sessionStorage.setItem('depositMode', '1');
  if (hasRole('ADMIN') && (location.protocol === 'https:' || sessionStorage.getItem('depositMode') === '1' || location.port === '3120'))
    sections[0].push(['key', 'Đối soát nạp tiền', '/deposits.html']);
  if (hasRole('ADMIN')) sections[2].push(['users', 'Tài khoản', '/audit#users']);
  if (active === 'tamper') active = 'logs';
  const brand =
    '<a class="brand" href="/"><img src="/assets/logo.svg" width="32" height="34" alt=""><span>BlockLog Guard</span></a>';
  return `<div class="mobile-bar"><button class="btn btn-sm" aria-label="Menu" aria-expanded="false" onclick="toggleMenu()">${icon('menu')}</button>${brand}</div>
 <div class="scrim" onclick="toggleMenu()"></div>
 <aside class="sidebar">${brand}<nav class="sidebar-nav">
 ${sections
   .map(
     ([title, ...links]) =>
       `<div class="nav-section-title">${title}</div>` +
       links
         .map(
           ([key, label, url]) =>
             `<a class="nav-item ${active === key ? 'active' : ''}" data-page="${key}" href="${url}">${icon(key)}${label}${key === 'alerts' ? '<span class="badge badge-danger" id="alert-count" hidden></span>' : ''}</a>`,
         )
         .join(''),
   )
   .join('')}
 </nav><a class="network" href="/blockchain.html"><strong><span id="bc-status-dot"></span>Blockchain</strong>
 <div class="row mt-1"><span id="bc-status-text">Đang kiểm tra…</span><code id="bc-block-num"></code></div></a>
 <div class="user"><span class="avatar">${escapeHtml(
   (user.full_name || user.username)
     .trim()
     .split(/\s+/)
     .slice(-2)
     .map((x) => x[0])
     .join('')
     .toUpperCase(),
 )}</span><div><strong>${escapeHtml(user.full_name || user.username)}</strong>${getRoleLabel(user.role)}</div>
 <button class="btn btn-sm" onclick="logout()" title="Đăng xuất" aria-label="Đăng xuất">${icon('logout')}</button></div></aside>`;
}
function toggleMenu() {
  const open = document.body.classList.toggle('menu-open');
  const btn = document.querySelector('.mobile-bar button');
  btn.setAttribute('aria-expanded', open);
  if (open) document.querySelector('.sidebar .brand').focus();
  else btn.focus();
}
function setAlerts(stats) {
  const el = document.querySelector('#alert-count');
  if (!el) return;
  el.hidden = !stats.tampered;
  el.textContent = stats.tampered;
  el.title = 'Log bị sửa đổi';
}
function copyButton(value) {
  return `<button class="btn btn-sm" title="Sao chép" aria-label="Sao chép" data-copy="${escapeHtml(value)}">${icon('copy', 16)}</button>`;
}
document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-copy]');
  if (!btn) return;
  try {
    await navigator.clipboard.writeText(btn.dataset.copy);
    btn.innerHTML = icon('check', 16);
    setTimeout(() => (btn.innerHTML = icon('copy', 16)), 1400);
  } catch {
    showToast('Không thể sao chép. Hãy chọn văn bản để sao chép thủ công.', 'warning');
  }
});
document.addEventListener('keydown', (e) => {
  const dialog = document.querySelector('.modal-overlay.show');
  if (e.key === 'Escape') {
    if (dialog) dialog.querySelector('.modal-header button').click();
    else if (document.body.classList.contains('menu-open')) toggleMenu();
  }
  const scope = dialog || document.querySelector('.menu-open .sidebar');
  if (scope && e.key === 'Tab') {
    const nodes = [...scope.querySelectorAll('a,button,input,textarea,select')].filter(
      (n) => n.offsetWidth && !n.disabled,
    );
    const first = nodes[0],
      last = nodes.at(-1);
    if (document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }
});
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.form-group').forEach((group) => {
    const label = group.querySelector('label'),
      input = group.querySelector('input,textarea,select');
    if (label && input?.id) label.htmlFor = input.id;
  });
  document.querySelectorAll('.nav-item').forEach((a) =>
    a.addEventListener('click', () => {
      if (document.body.classList.contains('menu-open')) toggleMenu();
    }),
  );
  const header = document.querySelector('.page-header');
  if (header) {
    const active = document.querySelector('.nav-item.active');
    const crumbs = document.createElement('div');
    crumbs.className = 'breadcrumb';
    crumbs.innerHTML =
      '<a href="/">BlockLog Guard</a>' +
      icon('next', 14) +
      '<span>' +
      escapeHtml(active?.innerText.split('\n')[0] || header.querySelector('h1').textContent) +
      '</span>';
    header.before(crumbs);
  }
  document.getElementById('toast-container')?.setAttribute('role', 'status');
  if (document.querySelector('#alert-count') && !document.querySelector('#stat-total'))
    apiGet('/logs?tampered=tampered&limit=1')
      .then((r) => setAlerts({ tampered: r.data.pagination.total }))
      .catch(() => {});
  document.querySelectorAll('.modal-overlay').forEach((el) => {
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', el.querySelector('h3').textContent);
    const close = el.querySelector('.modal-header button');
    close.innerHTML = icon('close', 16);
    close.setAttribute('aria-label', 'Đóng');
    let previous;
    new MutationObserver(() => {
      if (el.classList.contains('show')) {
        previous = document.activeElement;
        close.focus();
      } else previous?.focus();
    }).observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  document.querySelectorAll('.search-icon').forEach((el) => (el.innerHTML = icon('search')));
  document.querySelectorAll('.page-header button').forEach((btn) => {
    const label = btn.textContent.trim();
    const key = /Làm mới/.test(label)
      ? 'refresh'
      : /Thêm|Tạo/.test(label)
        ? 'plus'
        : /Excel|PDF/.test(label)
          ? 'download'
          : null;
    if (key) btn.insertAdjacentHTML('afterbegin', icon(key, 16));
  });
  document.querySelectorAll('input[type=password]').forEach((input) => {
    const wrap = document.createElement('div');
    wrap.className = 'password';
    input.before(wrap);
    wrap.append(input);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = icon('eye');
    btn.setAttribute('aria-label', 'Hiện mật khẩu');
    btn.setAttribute('aria-pressed', 'false');
    btn.onclick = () => {
      input.type = input.type === 'text' ? 'password' : 'text';
      btn.setAttribute('aria-pressed', input.type === 'text');
    };
    wrap.append(btn);
  });
});

function networkSummary(s) {
  if (!s.connected) return '<p class="alert-text">Mất kết nối Blockchain</p>';
  return `<div class="network-grid">
 <div><small>Trạng thái</small><strong class="connected">${icon('activity', 16)} Đã kết nối</strong></div>
 <div><small>Chain ID</small><code>${escapeHtml(s.chainId)}</code></div>
 <div><small>Block hiện tại</small><code>#${escapeHtml(s.blockNumber)}</code></div>
 <div><small>Log on-chain</small><code>${escapeHtml(s.totalLogsOnChain)}</code></div>
 </div>
 <div class="contract"><small>Hợp đồng</small><code>${escapeHtml(s.contractAddress || '—')}</code>${s.contractAddress ? copyButton(s.contractAddress) : ''}</div>`;
}
function blockStrip(logs, compact = false) {
  const groups = new Map();
  logs.forEach((log) => {
    const n = log.blockchain_block_number;
    if (log.blockchain_tx_hash && Number.isInteger(n)) groups.set(n, (groups.get(n) || 0) + 1);
  });
  const numbers = [...groups.keys()].sort((a, b) => a - b);
  const visible = compact ? numbers.slice(-4) : numbers;
  return (
    visible
      .map((n, i) => {
        const gap = i > 0 && n > visible[i - 1] + 1;
        const tag = compact ? 'a' : 'button';
        const attrs = compact ? 'href="/blockchain.html"' : 'data-block="' + n + '" aria-pressed="false"';
        return `<${tag} class="block ${gap ? 'gap' : ''}" ${attrs}>${icon('block', 18)}<b>#${n}</b>${compact ? '' : '<small>' + groups.get(n) + ' giao dịch</small>'}</${tag}>`;
      })
      .join('') || 'Chưa có block được ghi nhận.'
  );
}
document
  .querySelectorAll('[data-symbol]')
  .forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.symbol, 19)));
