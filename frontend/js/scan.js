const scanBox = document.getElementById('scan-box');
let pollTimer;
async function updateScan() {
  clearTimeout(pollTimer);
  try {
    const {
      data: { job, interval },
    } = await apiGet('/scan');
    const btn = document.getElementById('verify-all-btn');
    if (btn) btn.disabled = !!job?.running;
    const caption = document.getElementById('scan-caption');
    if (caption) {
      caption.textContent = job?.running
        ? 'Đang chạy · ' + job.done + '/' + job.total
        : job?.finished
          ? 'Lần cuối · ' + formatTimestamp(job.finished)
          : 'Chưa có kết quả';
      if (job?.running || job?.error || scanBox.dataset.last === 'running')
        caption.closest('details').open = true;
    }
    const cadence = interval ? 'Tự động mỗi ' + interval + ' phút' : 'Đã tắt lịch tự động';
    let html =
      '<div class="scan-title"><h2>' +
      icon('scan') +
      ' Đối soát toàn hệ thống</h2><small>' +
      cadence +
      '</small></div>';
    if (!job) html += 'Chưa có kết quả. Chọn “Kiểm tra tất cả” để bắt đầu.';
    else if (job.error) html += escapeHtml(job.error);
    else {
      html += `<div class="row"><small>${job.running ? 'Đang kiểm tra' : 'Hoàn thành · ' + formatTimestamp(job.finished)}</small><b>${job.done}/${job.total} log</b></div>
      <progress aria-label="Tiến độ đối soát" max="${job.total || 1}" value="${job.done}"></progress>
      <div class="outcomes">
       <div><b>${job.verified}</b>Nguyên vẹn</div>
       <div><b>${job.tampered}</b>Bị sửa đổi</div>
       <div><b>${job.unavailable}</b>Không thể xác minh</div>
       <div><b>${job.errors}</b>Lỗi</div>
      </div>`;
      if (job.lostAnchors)
        html +=
          '<div class="alert-text">' +
          job.lostAnchors +
          ' log có mã giao dịch cũ nhưng thiếu ID trên hợp đồng hiện tại. Kiểm tra mạng và địa chỉ hợp đồng.</div>';
      if (job.dbMismatch)
        html += '<div class="alert-text">' + job.dbMismatch + ' log có hash nội bộ sai lệch</div>';
      if (job.running) html += '<small>Đang đối chiếu dữ liệu…</small>';
      else if (!job.missing)
        html +=
          '<div class="alert-text">Không đối soát được ID trên blockchain. Chưa thể kết luận về log bị xóa.</div>';
      else if (job.missing.length)
        html +=
          '<details class="alert-text" open><summary>' +
          job.missing.length +
          ' ID có trên blockchain nhưng thiếu trong DB</summary>' +
          job.missing.map((id) => escapeHtml(id)).join('<br>') +
          '</details>';
      else html += '<small>Không phát hiện ID bị thiếu trong database.</small>';
    }
    if (scanBox.dataset.rendered !== html) {
      scanBox.innerHTML = html;
      scanBox.dataset.rendered = html;
    }
    if (!job?.running && scanBox.dataset.last !== job?.finished && scanBox.dataset.last) {
      if (typeof loadLogs === 'function') loadLogs();
      else if (typeof refreshDashboard === 'function') refreshDashboard();
      else if (typeof loadHistory === 'function') loadHistory();
    }
    scanBox.dataset.last = job?.running ? 'running' : job?.finished || 'none';
    pollTimer = setTimeout(updateScan, job?.running ? 900 : 15000);
  } catch (error) {
    delete scanBox.dataset.rendered;
    scanBox.textContent = error.message;
    pollTimer = setTimeout(updateScan, 10000);
  }
}

async function verifyAll() {
  const btn = document.getElementById('verify-all-btn');
  btn.disabled = true;
  try {
    const result = await apiPost('/scan');
    if (!result.success) throw new Error(result.error);
    scanBox.dataset.last = 'running';
    await updateScan();
  } catch (error) {
    showToast(error.message, 'error');
    btn.disabled = false;
  }
}

async function importFile(input) {
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  const msg = document.getElementById('import-message');
  try {
    if (file.size > 1048576) throw new Error('Tệp quá 1 MiB');
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    msg.textContent = 'Đang nhập và ghi blockchain. Vui lòng chờ…';
    const result = await apiPost('/logs/import', { name: file.name, content });
    if (!result.success) throw new Error(result.error);
    const { count, onChain, failed } = result.data;
    msg.textContent =
      'Đã nhập ' +
      count +
      ' log · ' +
      onChain +
      ' đã ghi blockchain · ' +
      (count - onChain) +
      ' chờ đồng bộ' +
      (failed.length ? ' · Lỗi ở bản ghi ' + failed.join(', ') : '');
    currentPage = 1;
    loadLogs();
  } catch (e) {
    msg.textContent = 'Lỗi nhập tệp: ' + e.message;
  } finally {
    input.disabled = false;
    input.value = '';
  }
}

async function exportReport(excel) {
  try {
    if (excel) {
      const res = await fetch('/api/report?format=xlsx', {
        headers: { Authorization: 'Bearer ' + getAuthToken() },
      });
      if (!res.ok) throw new Error('Không thể tạo báo cáo Excel');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = 'BlockLog.xlsx';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      return;
    }
    const {
      data: { rows, created, job },
    } = await apiGet('/report');
    const report = document.createElement('section');
    report.id = 'print-report';
    report.innerHTML =
      '<h1>BlockLog Guard · Báo cáo toàn vẹn</h1><p>' +
      formatTimestamp(created) +
      ' · ' +
      rows.length +
      ' bản ghi · ' +
      rows.filter((r) => r.integrity === 'verified').length +
      ' nguyên vẹn · ' +
      rows.filter((r) => r.integrity === 'tampered').length +
      ' bị sửa · ' +
      rows.filter((r) => r.integrity === 'unavailable').length +
      ' không thể xác minh · ' +
      rows.filter((r) => r.integrity === 'pending').length +
      ' chưa kiểm tra</p><p>' +
      (job?.lostAnchors ? job.lostAnchors + ' log thiếu ID trên hợp đồng hiện tại. ' : '') +
      (job?.missing
        ? 'ID thiếu trong DB lúc ' +
          formatTimestamp(job.finished) +
          ' (' +
          job.missing.length +
          ') ' +
          job.missing.map((id) => escapeHtml(id)).join(', ')
        : 'Chưa đối soát được ID') +
      '</p><table><thead><tr><th>ID</th><th>Sự kiện</th><th>Kết quả</th><th>Kiểm tra lúc</th></tr></thead><tbody>' +
      rows
        .map(
          (r) =>
            '<tr><td>' +
            escapeHtml(r.id) +
            '</td><td>' +
            escapeHtml(r.event_type) +
            '</td><td>' +
            integrityBadge(r.integrity) +
            '</td><td>' +
            (r.checked_at ? formatTimestamp(r.checked_at) : '—') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>';
    document.body.append(report);
    try {
      window.print();
    } finally {
      report.remove();
    }
  } catch (e) {
    showToast(e.message, 'error');
  }
}
updateScan();
