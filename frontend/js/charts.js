let chartLevel, chartPie;
function renderCharts(stats, rows) {
  setAlerts(stats);
  chartLevel?.destroy();
  chartPie?.destroy();
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue('--' + name).trim();
  Chart.defaults.font.family = '"Be Vietnam Pro", sans-serif';
  Chart.defaults.color = color('text-secondary');
  const base = { responsive: true, maintainAspectRatio: false, animation: false };
  document.getElementById('count-ok').textContent = stats.verified;
  document.getElementById('count-bad').textContent = stats.tampered;
  document.getElementById('percent').textContent = stats.total
    ? (stats.verified / stats.total).toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 })
    : '—';
  chartPie = new Chart(document.getElementById('chart-pie'), {
    type: 'doughnut',
    data: {
      labels: ['Nguyên vẹn', 'Bị sửa đổi', 'Chưa kiểm tra', 'Không thể xác minh'],
      datasets: [
        {
          data: [stats.verified, stats.tampered, stats.pending, stats.unavailable],
          backgroundColor: [color('success'), color('danger'), color('warning'), '#94a3b8'],
          borderWidth: 2,
          hoverOffset: 2,
        },
      ],
    },
    options: { ...base, cutout: '77%', plugins: { legend: { display: false } } },
  });
  const now = Date.now();
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(now - (6 - i) * 86400000).toISOString().slice(0, 10),
  );
  const totals = new Map(rows.map((r) => [r.date + r.level, r.count]));
  const datasets = ['INFO', 'WARNING', 'ERROR', 'CRITICAL'].map((label, i) => ({
    label,
    data: dates.map((d) => totals.get(d + label) || 0),
    backgroundColor: [color('primary'), '#f3ac38', '#f97316', color('danger')][i],
    borderRadius: 4,
    maxBarThickness: 38,
    barPercentage: 0.75,
  }));
  chartLevel = new Chart(document.getElementById('chart-level'), {
    type: 'bar',
    data: { labels: dates.map((d) => d.slice(5).split('-').reverse().join('/')), datasets },
    options: {
      ...base,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            usePointStyle: true,
            pointStyle: 'rectRounded',
            boxWidth: 8,
            boxHeight: 8,
            font: { size: 10 },
            padding: 16,
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 11 } },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          border: { display: false },
          ticks: { precision: 0, maxTicksLimit: 6 },
          grid: { color: color('border') },
        },
      },
    },
  });
}
