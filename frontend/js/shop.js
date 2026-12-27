const el = (id) => document.getElementById(id);
const money = (n) => n.toLocaleString('vi-VN') + ' đ';
const statusName = {
  pending: 'Chờ thanh toán',
  received: 'Đã nhận tiền · Chờ cộng ví',
  completed: 'Đã xử lý',
};
const ticket = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
let token = sessionStorage.getItem('shopSession');
let previous = '',
  busy = false,
  staff = false;
async function api(path = '', body) {
  const response = await fetch('/api/shop' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  if (response.status === 401)
    throw Error('Phiên không hợp lệ hoặc đã hết hạn. Mở lại từ trang Đối soát nạp tiền.');
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Không thể xử lý.');
  return result;
}
function card(o) {
  const row = (key, value) => '<div><dt>' + key + '</dt><dd>' + value + '</dd></div>';
  const done = o.status === 'completed';
  const edit = staff && o.status === 'received';
  return `<article><div class="row"><strong>#${o.code}</strong>
    <em class="${done ? 'done' : ''}">${statusName[o.status]}</em></div>
    <dl>${row('Ví khách', o.customer)}${row('Số tiền yêu cầu', money(o.gross))}
    ${row('Cổng đã nhận', o.tx ? money(o.gross) : '—')}${row('Đã vào ví khách', money(o.wallet === o.customer ? o.credited : 0))}
    ${staff ? row('Ví nhận', o.recipient) + row('Số tiền duyệt', money(o.amount)) : ''}</dl>
    ${o.tx ? '<small>Giao dịch ' + o.tx + '</small>' : ''}
    ${done && o.wallet !== o.customer ? '<p>Đơn đã xử lý nhưng ví khách chưa nhận được tiền.</p>' : ''}
    ${done && o.wallet === o.customer && o.credited !== o.gross ? '<p>Số tiền cộng ví khác số tiền đã chuyển.</p>' : ''}
    <form class="row" data-code="${o.code}" data-version="${o.version}">
    ${!staff && o.status === 'pending' ? '<button class="primary" value="pay">Chuyển ' + money(o.gross) + ' qua cổng thử</button>' : ''}
    ${
      edit
        ? `<label>Ví nhận<select name="recipient">${['KH001', 'KH002'].map((w) => '<option ' + (w === o.recipient ? 'selected' : '') + '>' + w + '</option>').join('')}</select></label>
    <label>Số tiền cộng (đ)<input type="number" name="amount" required min="1000" max="100000000" value="${o.amount}"></label>
    <button value="edit">Lưu chỉnh sửa</button><button value="approve" class="primary">Duyệt cộng ví</button>`
        : ''
    }
    </form></article>`;
}
async function refresh(force = false) {
  if (busy) return;
  const data = await api();
  if (busy) return;
  const signature = JSON.stringify(data);
  if (!force && signature === previous) return;
  previous = signature;
  staff = data.actor === 'ctv01';
  el('actor').textContent = data.actor;
  el('role').textContent = staff ? 'CỘNG TÁC VIÊN' : 'KHÁCH HÀNG';
  el('title').textContent = staff ? 'Xử lý đơn nạp' : 'Nạp tiền vào ví';
  el('deposit').hidden = staff;
  el('heading').textContent = staff ? 'Danh sách đơn nạp' : 'Lịch sử nạp tiền';
  el('balances').innerHTML = data.wallets
    .map((w) => `<div><small>Số dư · ${w.id}</small><b>${money(w.balance)}</b></div>`)
    .join('');
  el('orders').innerHTML = data.orders.map(card).join('') || '<section>Chưa có đơn nạp.</section>';
}
function error(e) {
  el('msg').textContent = e.message;
}
document.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const form = event.target;
  const action = form.id === 'create' ? 'create' : event.submitter?.value;
  if (
    action === 'approve' &&
    [...form.elements].some((x) =>
      x.tagName === 'INPUT'
        ? x.value !== x.defaultValue
        : x.tagName === 'SELECT' && !x.selectedOptions[0].defaultSelected,
    )
  ) {
    el('msg').textContent = 'Hãy lưu chỉnh sửa trước khi duyệt.';
    return;
  }
  busy = true;
  el('msg').textContent = 'Đang xử lý…';
  try {
    const values = Object.fromEntries(new FormData(form));
    await api('', {
      action,
      code: form.dataset.code,
      version: Number(form.dataset.version),
      amount: Number(values.amount),
      recipient: values.recipient,
    });
    el('msg').textContent = {
      create: 'Đã tạo đơn. Chọn chuyển tiền ở đơn bên dưới.',
      pay: 'Cổng thử đã nhận tiền. Chờ cộng tác viên xử lý.',
      edit: 'Đã lưu chỉnh sửa.',
      approve: 'Đã cộng ví.',
    }[action];
  } catch (e) {
    error(e);
  } finally {
    busy = false;
    await refresh().catch(error);
  }
});
el('reload').onclick = () => refresh(true).catch(error);
(async () => {
  if (ticket) {
    sessionStorage.removeItem('shopSession');
    token = (await api('/session', { ticket })).token;
    sessionStorage.setItem('shopSession', token);
  }
  await refresh();
  setInterval(() => {
    if (!document.hidden) refresh().catch(error);
  }, 3000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh().catch(error);
  });
})().catch((e) => {
  el('title').textContent = 'Cần mở phiên giao dịch';
  error(e);
});
