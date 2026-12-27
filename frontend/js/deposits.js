const lab = document.getElementById('local-lab');
const scenarioButtons = [...document.querySelectorAll('#scenarios button')];
const notice = document.getElementById('notice');
const track = document.getElementById('track');
const orders = document.getElementById('orders');
const shopPanel = document.getElementById('shop');
for (const button of shopPanel.querySelectorAll('button')) {
  button.onclick = async () => {
    const tab = window.open('about:blank', '_blank');
    if (!tab) return showToast('Hãy cho phép mở tab mới.', 'error');
    tab.opener = null;
    try {
      const result = await apiPost('/shop/launch', {actor:button.dataset.actor});
      if (!result.ticket) throw Error('Không mở được phiên giao dịch.');
      tab.location.replace('/napthe.html#' + result.ticket);
    } catch (err) { tab.close(); showToast(err.message,'error'); }
  };
}
const actions = { create:'Tạo đơn', pay:'Chuyển tiền qua cổng thử', edit:'Sửa đơn', approve:'Duyệt cộng ví' };
function historyView(rows) {
  const state = r => escapeHtml(r.recipient) + ' · ' + money(String(r.amount)) + ' · ' + escapeHtml(r.status);
  return '<h3 class="mt-2">Lịch sử thao tác</h3>' + rows.map(r =>
    `<p class="mt-2"><strong>${escapeHtml(r.actor)} · ${actions[r.action]}</strong> · ${formatTimestamp(r.at)}
    ${r.proof ? '<a href="/detail/'+encodeURIComponent(r.proof)+'">Xem bằng chứng</a>' : ''}
    <br>${r.previous ? state(r.previous)+' → ' : ''}${state(r.current)}</p>`).join('');
}
const fields = {
  order: 'Mã đơn',
  owner: 'Ví dự kiến (ẩn danh)',
  net: 'Tiền cộng ví',
  fees: 'Phí',
  gross: 'Cần thanh toán',
  status: 'Trạng thái đơn',
  gateway: 'Cổng thanh toán',
  tx: 'Mã giao dịch (ẩn danh)',
  payments: 'Số tiền ghi tại cổng',
  credits: 'Ví thực nhận và số tiền đã cộng',
};
function money(v) {
  const [integer, fraction] = v.split('.');
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction ? ',' + fraction : '') + ' đ';
}
function cell(key, data) {
  const value = data[key];
  if (value == null) return '—';
  if (key === 'credits')
    return value.map((c) => escapeHtml(c.wallet) + ' · ' + money(c.amount)).join('<br>') || 'Chưa ghi nhận';
  if (key === 'payments') return value.map(money).join('<br>') || 'Chưa đối chiếu';
  return ['net', 'fees', 'gross'].includes(key) ? money(value) : escapeHtml(value);
}
function showOrder(entry) {
  const { code, first, current, issues, firstId, lastId, error, anchored, checked } = entry;
  const status =
    error ||
    (issues.length ? 'Cần kiểm tra' : !anchored ? 'Chờ xác minh mốc Blockchain' :
      current.status === 'received' ? 'Cổng đã nhận tiền · Chưa cộng ví' : 'Chưa ghi nhận sai lệch');
  const ok = !error && anchored && !issues.length;
  const paymentNote = !shopPanel.hidden ? 'Giao dịch thử · Ví gốc KH001 của khach01. Đối chiếu theo dữ liệu trong phiên.' : !lab.hidden
    ? 'Nguồn thử PHP và SQLite · Chỉ lưu trong phiên này.'
    : current.missing
      ? ''
      : !current.tx
        ? 'Đơn chưa có mã giao dịch cổng. Chưa xác nhận tiền vào từ ngân hàng.'
        : 'Đối chiếu theo dữ liệu website. Không xác thực trực tiếp với ngân hàng.';
  const name = escapeHtml(code);
  return `<section class="card mb-2">
  <div class="card-header"><h2>Đơn ${name}</h2><span class="badge badge-${issues.length ? 'danger' : ok ? 'success' : 'warning'}">${icon(ok ? 'verify' : 'alerts')}${escapeHtml(status)}</span></div>
  <p class="page-subtitle">Lần đọc thành công · ${formatTimestamp(checked)} · ${anchored ? 'Mốc đã đối chiếu Blockchain' : 'Chưa xác thực mốc'}</p>
  <p class="page-subtitle">${paymentNote}</p>
  ${issues.map((msg) => '<p class="alert-text">' + escapeHtml(msg) + '</p>').join('')}
  <div class="table-container mt-2"><table><thead><tr><th>Trường</th><th>Lần ghi nhận đầu</th><th>Lần đọc gần nhất</th></tr></thead>
  <tbody>${Object.entries(fields)
    .map(
      ([key, label]) => `<tr>
   <td><strong>${label}</strong></td><td data-label="Lần đầu">${cell(key, first)}</td>
   <td data-label="Gần nhất">${cell(key, current)}</td></tr>`,
    )
    .join('')}</tbody></table></div>
  <div class="flex gap-1 mt-2">
   <a class="btn btn-sm" href="/detail/${encodeURIComponent(firstId)}">Xem bằng chứng gốc</a>
   ${firstId !== lastId ? `<a class="btn btn-sm" href="/detail/${encodeURIComponent(lastId)}">Xem log thay đổi</a>` : ''}
  </div>
  ${entry.history ? historyView(entry.history) : ''}
  ${
    ok && lab.hidden && shopPanel.hidden
      ? `<details class="mt-2"><summary>Mô phỏng trên bản sao cục bộ</summary>
    <form class="flex gap-2 mt-2 items-center" data-order="${name}">
    <label>Số tiền thử (đ) <input class="form-input" inputmode="numeric" name="amount" required pattern="[0-9]{1,19}" value="${escapeHtml(first.net)}"></label>
    <label><input type="checkbox" name="changeWallet"> Đổi ví nhận</label>
    <button class="btn">So sánh thử</button></form><p role="status" class="mt-2"></p>
    <small>Chỉ so sánh trong RAM. Không tạo giao dịch hoặc thay đổi số dư, nhật ký hay bằng chứng gốc.</small>
  </details>`
      : ''
  }
 </section>`;
}
let latest = 0;
async function refresh() {
  const token = ++latest;
  try {
    const { data, local, shop } = await apiGet('/deposits');
    if (shop) {
      track.hidden = true;
      shopPanel.hidden = false;
      document.querySelector('.page-header .page-subtitle').textContent = 'Theo dõi tự động · Đối chiếu với mốc tạo đơn trên Blockchain';
      data.reverse();
    }
    if (token !== latest) return;
    if (local) {
      lab.hidden = false;
      track.hidden = true;
      document.querySelector('.page-header .page-subtitle').textContent =
        'Dữ liệu mô phỏng · Không kết nối ngân hàng hoặc website thật.';
      for (const button of scenarioButtons) {
        button.classList.toggle('btn-primary', button.dataset.value === local);
        button.setAttribute('aria-pressed', button.dataset.value === local);
      }
      const item = data.find((i) => i.code === 'D001');
      const box = document.getElementById('local-result');
      box.className = item?.issues.length || item?.error ? 'alert-text' : 'mt-2';
      box.textContent =
        item?.error ||
        item?.issues.join(' · ') ||
        (!item?.anchored
          ? 'Đang ghi mốc Blockchain…'
          : local === 'pending'
            ? 'Đã ghi mốc gốc. Đơn đang chờ thanh toán.'
            : 'Khớp số tiền và ví nhận.');
    }
    if (notice.dataset.offline) {
      notice.textContent = '';
      delete notice.dataset.offline;
    }
    if (!orders.querySelector('details[open]')) {
      orders.innerHTML = data.map(showOrder).join('') || '<p class="empty-state">Chưa theo dõi đơn nào.</p>';
    } else {
      for (const entry of data) {
        const section = orders
          .querySelector('form[data-order="' + CSS.escape(entry.code) + '"]')
          ?.closest('section');
        if (!section) continue;
        if (entry.error || entry.issues.length || !entry.anchored) {
          section.outerHTML = showOrder(entry);
        } else {
          const existing = section.querySelector('details');
          const updated = document.createElement('template');
          updated.innerHTML = showOrder(entry);
          const next = updated.content.querySelector('section');
          for (const element of [...section.children]) if (element !== existing) element.remove();
          for (const element of [...next.children])
            if (element.tagName !== 'DETAILS') section.insertBefore(element, existing);
        }
      }
    }
  } catch {
    notice.dataset.offline = '1';
    notice.textContent = 'Không tải được dữ liệu. Kiểm tra phiên Admin và chạy npm run napthe.';
  }
}
if (requireLogin()) {
  document.getElementById('sidebar-mount').innerHTML = getSidebarHTML('key');
  loadBlockchainStatus();
  if (!hasRole('ADMIN')) {
    track.hidden = true;
    notice.textContent = 'Chỉ quản trị viên được phép đối soát.';
  } else {
    refresh();
    setInterval(() => {
      if (!document.hidden) refresh();
    }, 4000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }
}
track.onsubmit = async (e) => {
  e.preventDefault();
  const button = track.querySelector('button');
  button.disabled = true;
  notice.textContent = 'Đang đối chiếu…';
  try {
    const r = await apiPost('/deposits', { order: document.getElementById('order').value.trim() });
    if (!r.success) throw new Error(r.error);
    orders.querySelectorAll('details').forEach((d) => (d.open = false));
    notice.textContent = '';
    await refresh();
  } catch (err) {
    notice.textContent = err.message;
  } finally {
    button.disabled = false;
  }
};
orders.onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    const result = await apiPost('/deposits/preview', {
      order: form.dataset.order,
      amount: form.elements.amount.value,
      changeWallet: form.elements.changeWallet.checked,
    });
    if (!result.success) throw new Error(result.error);
    const box = form.nextElementSibling;
    box.className = result.data.length ? 'alert-text' : 'mt-2';
    box.textContent = 'Mô phỏng · ' + (result.data.join(' · ') || 'Không có sai lệch');
  } catch (err) {
    form.nextElementSibling.textContent = err.message;
  }
};

for (const button of scenarioButtons)
  button.onclick = async () => {
    for (const b of scenarioButtons) b.disabled = true;
    notice.textContent = 'Đang đối soát…';
    try {
      const result = await apiPost('/deposits/local', { scenario: button.dataset.value });
      if (!result.success) throw new Error(result.error);
      notice.textContent = '';
      await refresh();
    } catch (e) {
      notice.textContent = e.message;
    } finally {
      for (const b of scenarioButtons) b.disabled = false;
    }
  };
