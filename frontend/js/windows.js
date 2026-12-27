function initWindows() {
  const source = byId('source-status');
  const filter = byId('event-filter');
  const labels = {
    4624: 'Đăng nhập thành công',
    4625: 'Đăng nhập thất bại',
    7001: 'Thông báo đăng nhập',
    7002: 'Thông báo đăng xuất',
  };
  let timer;
  let previous = '';
  function channelBadge(status) {
    const state = {
      ok: ['success', 'Đang đọc'],
      unavailable: ['warning', 'Không có quyền đọc hoặc kênh không khả dụng'],
      error: ['danger', 'Lỗi đọc'],
      waiting: ['neutral', 'Đang kiểm tra'],
    };
    const [color, label] = state[status] || state.error;
    return `<span class="badge badge-${color}">${label}</span>`;
  }
  async function refresh() {
    clearTimeout(timer);
    const current = ++request;
    try {
      const response = await fetch('/api/windows-events?page=' + page + '&event=' + filter.value, {
        headers: { Authorization: 'Bearer ' + getAuthToken() },
        cache: 'no-store',
      });
      if (current !== request) return;
      if (response.status === 401) {
        logout();
        return;
      }
      if (response.status === 404) {
        source.innerHTML =
          '<h2>Chưa bật bộ thu thập Windows</h2><p class="mt-2">Trên máy Windows, chạy <code>npm run windows</code> tại thư mục dự án rồi mở <a class="row-link" href="http://127.0.0.1:3110/windows.html">bản chạy cục bộ</a>.</p>';
        return;
      }
      if (!response.ok) throw new Error();
      const { data } = await response.json();
      if (current !== request) return;
      const { channels, count, logs, checked, interval } = data;
      source.innerHTML = `<div class="network-grid">
     <div><small>Security · 4624 / 4625</small>${channelBadge(channels.Security)}</div>
     <div><small>System · 7001 / 7002</small>${channelBadge(channels.System)}</div>
     <div><small>Lần đọc gần nhất</small><strong>${formatTimestamp(checked)}</strong></div>
     <div><small>Chu kỳ</small><strong>${interval} giây</strong></div></div>
     ${data.error ? '<p class="alert-text">' + escapeHtml(data.error) + '</p>' : ''}
     <p class="page-subtitle">System ghi thông báo đăng nhập và đăng xuất. Chỉ kênh Security cung cấp sự kiện đăng nhập thất bại 4625. Dữ liệu phiên này nằm trong RAM.</p>`;
      byId('windows-table').hidden = false;
      byId('count').textContent = '(' + count + ')';
      const pages = Math.ceil(count / 15);
      byId('pager').hidden = pages <= 1;
      byId('prev').disabled = page <= 1;
      byId('next').disabled = page >= pages;
      byId('position').textContent = 'Trang ' + page + '/' + pages;
      const signature = JSON.stringify([filter.value, logs]);
      if (signature !== previous) {
        previous = signature;
        table(
          ['Thời gian', 'Kênh', 'Sự kiện', 'Record ID', 'Blockchain', 'Toàn vẹn'],
          logs.map((log) => {
            const e = log.event;
            return [
              formatTimestamp(log.timestamp),
              escapeHtml(e.channel),
              linkToLog(log.id, e.eventId + ' · ' + labels[e.eventId]),
              '<code>' + escapeHtml(e.recordId) + '</code>',
              getBlockchainBadge(log.blockchain_tx_hash),
              integrityBadge(log.integrity),
            ];
          }),
          'Chưa thu được sự kiện phù hợp.',
        );
      }
    } catch {
      if (current === request) source.textContent = 'Mất kết nối với bộ thu thập. Hệ thống sẽ thử lại.';
    }
    if (current === request) timer = setTimeout(refresh, 10000);
  }
  filter.onchange = () => {
    page = 1;
    refresh();
  };
  byId('prev').onclick = () => {
    page--;
    refresh();
  };
  byId('next').onclick = () => {
    page++;
    refresh();
  };
  refresh();
}
