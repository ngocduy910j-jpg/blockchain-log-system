const byId = (id) => document.getElementById(id);
const view = document.body.dataset.view;
const results = byId('results');
let page = 1,
  request = 0;
function table(headers, rows, empty) {
  results.innerHTML = rows.length
    ? `<div class="table-container"><table><thead><tr>${headers.map((h) => '<th>' + h + '</th>').join('')}</tr></thead>
 <tbody>${rows.map((cells) => '<tr>' + cells.map((cell, i) => '<td data-label="' + headers[i] + '"><div>' + cell + '</div></td>').join('') + '</tr>').join('')}</tbody></table></div>`
    : `<p class="empty-state">${empty}</p>`;
}
function linkToLog(id, label) {
  return `<a href="/detail/${encodeURIComponent(id)}">${escapeHtml(label || id)}</a>`;
}
function showTransactions(logs) {
  const transactions = logs.filter((log) => log.blockchain_tx_hash);
  const strip = byId('blocks');
  strip.innerHTML = blockStrip(logs);
  const numbers = [...strip.children].map((btn) => Number(btn.dataset.block));
  function select(number) {
    byId('clear-block').hidden = number === undefined;
    [...strip.children].forEach((btn, i) => btn.setAttribute('aria-pressed', numbers[i] === number));
    table(
      ['Block', 'Mã giao dịch', 'Log ID', 'Ghi nhận'],
      transactions
        .filter((t) => number === undefined || number === t.blockchain_block_number)
        .map((t) => [
          escapeHtml(t.blockchain_block_number ?? '—'),
          `<div class="contract"><code>${escapeHtml(t.blockchain_tx_hash)}</code>${copyButton(t.blockchain_tx_hash)}</div>`,
          linkToLog(t.id),
          formatTimestamp(t.blockchain_timestamp),
        ]),
      'Chưa có giao dịch trong trang nhật ký này.',
    );
  }
  [...strip.children].forEach((btn, i) => (btn.onclick = () => select(numbers[i])));
  byId('clear-block').onclick = () => select();
  select();
}
async function loadHistory() {
  results.textContent = 'Đang tải lịch sử…';
  try {
    const { data } = await apiGet('/verify/recent');
    table(
      ['Thời gian', 'Kết quả', 'Nhật ký', 'Người kiểm tra'],
      data.map((h) => [
        formatTimestamp(h.verified_at),
        integrityBadge(h.integrity),
        linkToLog(h.log_id, h.event_type),
        escapeHtml(h.verified_by),
      ]),
      'Chưa có lần xác minh nào.',
    );
  } catch (e) {
    results.textContent = e.message;
  }
}
async function loadPage() {
  const token = ++request;
  const filter = ['missing', 'unavailable'].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : 'tampered';
  const alerts = view === 'alerts';
  byId('pager').hidden = true;
  results.textContent = 'Đang tải…';
  if (alerts) {
    document
      .querySelectorAll('.tabs a')
      .forEach((a) => a.setAttribute('aria-current', a.hash === '#' + filter ? 'page' : 'false'));
    byId('reason').className = 'reason ' + filter;
    byId('reason').innerHTML =
      icon(filter === 'tampered' ? 'alerts' : 'unknown') +
      {
        tampered: 'Nội dung khác với Blockchain',
        unavailable: 'Chưa thể kết luận về tính toàn vẹn',
        missing: 'ID trên Blockchain không tìm thấy trong database',
      }[filter];
  } else {
    byId('blocks').replaceChildren();
    byId('clear-block').hidden = true;
  }
  try {
    if (alerts && filter === 'missing') {
      const {
        data: { job },
      } = await apiGet('/scan');
      if (token !== request) return;
      if (!job || job.running || job.error || !Array.isArray(job.missing)) {
        results.innerHTML =
          '<p>Chưa có kết quả đối soát khả dụng. <a class="row-link" href="/verification.html">Xem tiến trình kiểm tra</a></p>';
      } else {
        table(
          ['ID bị thiếu', 'Thời điểm đối soát'],
          job.missing.map((id) => ['<code>' + escapeHtml(id) + '</code>', formatTimestamp(job.finished)]),
          'Không phát hiện ID bị thiếu trong lần đối soát gần nhất.',
        );
      }
      return;
    }
    const {
      data: { logs, pagination },
    } = await apiGet('/logs?page=' + page + '&limit=20' + (alerts ? '&tampered=' + filter : ''));
    if (token !== request) return;
    if (alerts) {
      table(
        ['Thời điểm log', 'Sự kiện', 'Mức độ', 'IP nguồn', 'Trạng thái', 'Kiểm tra lần cuối'],
        logs.map((log) => [
          formatTimestamp(log.timestamp),
          linkToLog(log.id, log.event_type),
          getLevelBadge(log.level),
          '<code>' + escapeHtml(log.source_ip || '—') + '</code>',
          integrityBadge(log.integrity),
          formatTimestamp(log.checked_at),
        ]),
        'Không có bản ghi thuộc nhóm này.',
      );
    } else showTransactions(logs);
    byId('pager').hidden = !pagination.total;
    byId('position').textContent =
      (alerts ? 'Trang ' : 'Trang nhật ký ') + page + '/' + pagination.totalPages;
    byId('prev').disabled = page === 1;
    byId('next').disabled = page >= pagination.totalPages;
  } catch (e) {
    if (token === request) results.textContent = e.message;
  }
}
if (requireLogin()) {
  byId('sidebar-mount').innerHTML = getSidebarHTML(view === 'verification' ? 'verify' : view);
  const network = loadBlockchainStatus();
  if (view === 'windows') initWindows();
  else if (view === 'verification') loadHistory();
  else {
    if (view === 'blockchain') {
      network
        .then((data) => (byId('network-info').innerHTML = networkSummary(data)))
        .catch((e) => (byId('network-info').textContent = e.message));
    }
    byId('prev').onclick = () => {
      page--;
      loadPage();
    };
    byId('next').onclick = () => {
      page++;
      loadPage();
    };
    window.addEventListener('hashchange', () => {
      page = 1;
      loadPage();
    });
    loadPage();
  }
}
