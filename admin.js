const $ = selector => document.querySelector(selector);
const APP_BASE = window.APP_BASE_PATH ?? (window.location.pathname === '/lixi-tet' || window.location.pathname.startsWith('/lixi-tet/') ? '/lixi-tet' : '');
const appPath = path => `${APP_BASE}${path}`;

async function api(url, options) {
  const response = await fetch(/^https?:\/\//.test(url) ? url : appPath(url), { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...options });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw Error(response.status === 404
      ? 'Thiếu API quản trị. Hãy khởi động lại máy chủ rồi tải lại trang.'
      : 'Máy chủ trả về dữ liệu không hợp lệ (HTTP ' + response.status + ').');
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.message || 'Có lỗi xảy ra');
  return data;
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function toast(message) {
  const node = $('#toast');
  const owner = document.querySelector('dialog[open]') || document.body;
  if (node.parentElement !== owner) owner.append(node);
  node.textContent = message;
  node.classList.add('show');
  setTimeout(() => node.classList.remove('show'), 2200);
}

function dateTime(value) {
  if (!value) return '-';
  const date = new Date(`${value}Z`);
  return Number.isNaN(date.getTime()) ? escapeHTML(value) : date.toLocaleString('vi-VN');
}

let catalog = {};
let page = 0;
let canEdit = false;
const pageSize = 20;
const editFields = {
  rewards: [['title','Tên lộc'], ['amount','Mệnh giá (đồng)','number'], ['stock','Tồn kho','number'], ['message','Lời chúc','textarea']],
  fortunes: [['title','Tên quẻ'], ['category','Chủ đề'], ['icon','Biểu tượng'], ['text','Nội dung','textarea']]
};

const itemPages = { rewards: 0, fortunes: 0 };
const itemsPerPage = 5;

function renderItems(kind, requested = itemPages[kind]) {
  const items = catalog[kind];
  const total = Math.max(1, Math.ceil(items.length / itemsPerPage));
  const current = Math.max(0, Math.min(requested, total - 1));
  itemPages[kind] = current;
  const start = current * itemsPerPage;
  const selector = `#${kind}Table`;
  $(selector).innerHTML = itemRows(kind, items.slice(start, start + itemsPerPage));
  labelRows(selector);
  const pager = $(`#${kind}Pager`);
  const unit = kind === 'rewards' ? 'loại lì xì' : 'quẻ';
  pager.querySelector('span').textContent = `${items.length} ${unit} · Trang ${current + 1}/${total}`;
  pager.querySelectorAll('button').forEach(button => {
    const target = current + Number(button.dataset.step);
    button.disabled = target < 0 || target >= total;
    button.onclick = () => renderItems(kind, target);
  });
}

function itemRows(kind, items) {
  const reward = kind === 'rewards';
  return items.map(item => `<tr>
    <td>${reward ? Number(item.amount).toLocaleString('vi-VN') + ' ₫' : escapeHTML(item.category)}</td>
    <td><b>${reward ? '' : escapeHTML(item.icon) + ' '}${escapeHTML(item.title)}</b></td>
    <td class="description">${escapeHTML(reward ? item.message : item.text)}</td>
    ${reward ? '<td>' + escapeHTML(item.stock) + '</td>' : ''}
    <td><span class="state ${item.active ? 'on' : ''}">${item.active ? 'Đang bật' : 'Đã tắt'}</span></td>
    <td><button data-edit="${kind}" data-id="${item.id}" ${canEdit ? '' : 'disabled'}>Chỉnh sửa</button></td>
  </tr>`).join('') || `<tr><td colspan="${reward ? 6 : 5}">Chưa có dữ liệu.</td></tr>`;
}

function labelRows(selector) {
  const table = $(selector).closest('table');
  const headers = table.querySelectorAll('th');
  table.querySelectorAll('td:not(:last-child):not([colspan])').forEach(cell => {
    cell.dataset.label = headers[cell.cellIndex].textContent;
  });
}

const searchKey = value => String(value || '').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').toLowerCase();
let blessingPage = 0;
function renderBlessings() {
  const terms = searchKey($('#searchBlessings').value).trim().split(/\s+/).filter(Boolean);
  const rows = (catalog.draws || []).filter(d => {
    if (d.type !== 'lixi' || !d.blessing?.trim()) return false;
    const text = searchKey([d.name, d.email, d.provider, d.blessing].join(' '));
    return terms.every(term => text.includes(term));
  });
  const size = 6;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  blessingPage = Math.max(0, Math.min(blessingPage, pages - 1));
  $('#blessingList').innerHTML = rows.slice(blessingPage * size, (blessingPage + 1) * size).map(d => {
    const sender = d.name || d.email || d.provider || 'Người chơi';
    const account = [d.email, d.provider].filter(value => value && value !== sender).join(' · ');
    const initial = Array.from(sender.trim().split(/\s+/).pop())[0] || '✦';
    return `<li class="wish-card"><div class="wish-sender">
      <span aria-hidden="true">${escapeHTML(initial.toUpperCase())}</span>
      <div><strong>${escapeHTML(sender)}</strong>
      ${account ? `<small>${escapeHTML(account)}</small>` : ''}
      </div></div>
      <blockquote>${escapeHTML(d.blessing.trim())}</blockquote>
      <div class="wish-meta"><span>Lượt #${escapeHTML(String(d.id))}</span><span>${dateTime(d.created_at)}</span></div></li>`;
  }).join('') || `<li>${terms.length ? 'Không tìm thấy lời chúc phù hợp.' : 'Chưa có lời chúc nào.'}</li>`;
  $('#blessingCount').textContent = `${rows.length} lời chúc · Trang ${blessingPage + 1}/${pages}`;
  $('#prevBlessings').disabled = blessingPage === 0;
  $('#nextBlessings').disabled = blessingPage + 1 >= pages;
}
$('#searchBlessings').oninput = () => { blessingPage = 0; renderBlessings(); };
$('#prevBlessings').onclick = () => { blessingPage--; renderBlessings(); };
$('#nextBlessings').onclick = () => { blessingPage++; renderBlessings(); };

function renderDraws() {
  const words = searchKey($('#searchDraws').value).trim().split(/\s+/).filter(Boolean);
  const matches = catalog.draws.filter(d => {
    const text = searchKey([d.id,d.name,d.email,d.ip_address,d.item_title,d.item_value,d.provider,d.type === 'lixi' ? 'li xi' : 'que'].join(' '));
    return words.every(word => text.includes(word));
  });
  const total = Math.max(1, Math.ceil(matches.length / pageSize));

  page = Math.min(page, total - 1);
  $('#pageInfo').textContent = `${matches.length} lượt · Trang ${page + 1}/${total}`;
  $('#prevPage').disabled = page === 0;
  $('#nextPage').disabled = page + 1 >= total;
  $('#drawsTable').innerHTML = drawRows(matches.slice(page * pageSize, (page + 1) * pageSize));
  labelRows('#drawsTable');
  $('#deleteAllDraws').disabled = !canEdit || !catalog.draws.length || saving;
  if (!canEdit) document.querySelectorAll('.delete-draw').forEach(button => button.disabled = true);
}
function drawRows(draws) {
  if (!draws.length) return '<tr><td colspan="7">Chưa có lượt rút.</td></tr>';
  return draws.map(item => `<tr>
    <td><span class="type-badge ${item.type === 'lixi' ? 'lixi' : 'fortune'}">${item.type === 'lixi' ? 'Lì xì' : 'Quẻ'}</span></td>
    <td>${escapeHTML(item.item_title)}</td>
    <td>${item.type === 'lixi' ? Number(item.item_value).toLocaleString('vi-VN') + ' ₫' : escapeHTML(item.item_value)}</td>
    <td><span>${escapeHTML(item.name || item.provider || '-')}<br><small>${escapeHTML(item.email || '-')}</small></span></td>
    <td>${escapeHTML(item.ip_address || '-')}</td>
    <td>${dateTime(item.created_at)}</td>
    <td><div class="draw-row-actions">${item.type === 'lixi' ? `<button class="unlock-draw" data-id="${item.id}" ${item.unlocked ? 'disabled' : ''}>${item.unlocked ? 'Đã mở khóa' : 'Mở khóa'}</button>` : ''}<button class="delete-draw" data-id="${item.id}">Xóa</button></div></td>
  </tr>`).join('');
}

async function loadDashboard(addedKind) {
  const [stats, rewards, fortunes, draws] = await Promise.all(['/api/admin/stats', '/api/admin/rewards', '/api/admin/fortunes', '/api/admin/draws'].map(url => api(url)));
  $('#stats').innerHTML = [
    ['rewards', 'Loại phong bao'],
    ['fortunes', 'Quẻ đầu năm'],
    ['draws', 'Lượt chơi đã ghi nhận'],
    ['remaining', 'Phong bao còn lại']
  ].map(([key, label],index) => `<div class="stat"><span class="stat-index">0${index+1}</span><b>${Number(stats[key] || 0).toLocaleString('vi-VN')}</b><span>${label}</span></div>`).join('');
  catalog = { rewards, fortunes, draws };
  for (const kind of Object.keys(itemPages)) {
    renderItems(kind, addedKind === kind ? Infinity : itemPages[kind]);
  }
  renderDraws();
  renderBlessings();
  await loadPayouts();
}

let payoutRows = [];
let payoutFilter = 'all';
function renderPayouts() {
    const query = searchKey($('#searchPayouts').value).trim();
    const rows = payoutRows.filter(row => (payoutFilter === 'all' || row.status === payoutFilter) && searchKey([row.name,row.email,row.holder,row.bank,row.account,row.id,row.item_value].join(' ')).includes(query));
    const pending = payoutRows.filter(row => row.status === 'pending');
    $('#pendingBadge').textContent = pending.length;
    $('#pendingBadge').hidden = pending.length === 0;
    $('#payoutSummary').textContent = `${rows.length} yêu cầu hiển thị · ${pending.length} chờ chuyển · ${pending.reduce((sum,row) => sum + Number(row.item_value),0).toLocaleString('vi-VN')} ₫ cần gửi`;
    document.querySelectorAll('[data-payout-filter]').forEach(node => node.setAttribute('aria-pressed',String(node.dataset.payoutFilter === payoutFilter)));
    $('#payoutsTable').innerHTML = rows.map(row => `<tr>
      <td><span class="recipient-name">${escapeHTML(row.name || row.email || 'Người chơi')}</span><small class="recipient-code">Lượt #${Number(row.id)}</small></td>
      <td><strong class="table-amount">${Number(row.item_value).toLocaleString('vi-VN')} ₫</strong></td>
      <td>${row.bank === 'QR_UPLOAD' ? `<button type="button" class="payout-qr qr-thumbnail" data-id="${Number(row.id)}"><img src="${appPath('/api/admin/payouts/' + Number(row.id) + '/uploaded-qr-image')}" loading="lazy" alt="QR đã gửi"><span>Xem ảnh QR</span></button>` : escapeHTML(row.bank)}</td><td>${escapeHTML(row.account || '—')}</td><td>${escapeHTML(row.holder)}</td>
      <td><span class="payment-state ${row.status === 'paid' ? 'is-paid' : 'is-pending'}">${row.status === 'paid' ? 'Đã chuyển' : 'Chờ chuyển'}</span><small class="recipient-code">${escapeHTML(row.reference || '')}</small></td>
      <td><div class="payout-row-actions">${row.status === 'paid' ? '<span class="completed-note">Đã hoàn tất</span>' : `<button class="payout-qr" data-id="${Number(row.id)}">${row.bank === 'QR_UPLOAD' ? 'Xem QR' : 'QR chuyển tiền'}</button><button class="mark-paid" data-id="${Number(row.id)}">Xác nhận đã chuyển</button>`}<button type="button" class="delete-payout" data-id="${Number(row.id)}">Xóa</button></div></td>
    </tr>`).join('') || '<tr><td colspan="7">Không có yêu cầu phù hợp.</td></tr>';
    labelRows('#payoutsTable');
}
async function loadPayouts() {
  const button = $('#refreshPayouts');
  button.disabled = true;
  button.classList.add('is-loading');
  try {
    payoutRows = await api('/api/admin/payouts');
    $('#payoutError').textContent = '';
    renderPayouts();
  } catch (error) { $('#payoutError').textContent = error.message; }
  finally { button.disabled = false; button.classList.remove('is-loading'); }
}
$('#refreshPayouts').onclick = loadPayouts;
$('#searchPayouts').oninput = renderPayouts;
document.querySelectorAll('[data-payout-filter]').forEach(button => {
  button.onclick = () => { payoutFilter = button.dataset.payoutFilter; renderPayouts(); };
});
document.querySelectorAll('.admin-nav a,.admin-brand').forEach(link => {
  const targetId = link.getAttribute('href').split('#')[1];
  // A root <base> makes bare #links resolve to the player page.
  const destination = window.location.pathname + window.location.search + '#' + targetId;
  link.setAttribute('href',destination);
  link.addEventListener('click', event => {
    if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(targetId);
    if (!target) return;
    event.preventDefault();
    history.replaceState(null,'',destination);
    document.querySelectorAll('.admin-nav a').forEach(node => {
      const active = node.getAttribute('href').endsWith('#' + targetId);
      node.classList.toggle('is-active',active);
      if (active) node.setAttribute('aria-current','location');
      else node.removeAttribute('aria-current');
    });
    target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'});
  });
});

let payoutBanks;
let qrRequest = 0;
const bankKey = value => String(value || '').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').replace(/[^a-zA-Z0-9]/g,'').toLowerCase();
const qrImageFiles = new WeakMap();
function prepareQrImage(image,id,amount,kind = 'moi') {
  const source = image.src;
  const button = $('#downloadPayoutQr');
  button.disabled = true;
  let actions = $('#qrSaveActions');
  if (!actions) {
    actions = document.createElement('div');
    actions.id = 'qrSaveActions';
    actions.innerHTML = '<button type="button" data-save-qr disabled hidden>Lưu vào Ảnh / Chia sẻ</button><button type="button" data-open-qr disabled>Mở ảnh PNG để lưu</button>';
    button.after(actions);
  }
  const share = actions.querySelector('[data-save-qr]');
  const open = actions.querySelector('[data-open-qr]');
  share.disabled = open.disabled = true;
  const canvas = document.createElement('canvas');
  const scale = Math.min(2,1500 / Math.max(image.naturalWidth,image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale),height = Math.round(image.naturalHeight * scale);
  canvas.width = width + 64; canvas.height = height + 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,32,32,width,height);
  canvas.toBlob(blob => {
    if (!blob || image.src !== source || !image.isConnected) return;
    const file = new File([blob],`qr-li-xi-${kind}-LOC${id}-${amount}.png`,{type:'image/png'});
    qrImageFiles.set(image,file);
    button.disabled = open.disabled = false;
    share.hidden = !(navigator.share && navigator.canShare?.({files:[file]}));
    share.disabled = false;
    share.onclick = async () => {
      $('#qrStatus').textContent = 'Chọn “Lưu hình ảnh” nếu điện thoại có mục này, hoặc chia sẻ ảnh QR sang ứng dụng ngân hàng.';
      try {
        // The PNG is ready before the tap, preserving native-share activation.
        await navigator.share({files:[file]});
      } catch (error) {
        $('#qrStatus').textContent = error.name === 'AbortError'
          ? 'Bạn đã đóng menu. Có thể bấm “Mở ảnh PNG để lưu”, rồi chạm giữ ảnh và chọn lưu.'
          : 'Điện thoại chưa hỗ trợ lưu qua menu này. Bấm “Mở ảnh PNG để lưu”, rồi chạm giữ ảnh để lưu.';
      }
    };
    open.onclick = () => {
      const url = URL.createObjectURL(file),link = document.createElement('a');
      link.href = url; link.target = '_blank'; link.rel = 'noopener';
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url),120000);
      $('#qrStatus').textContent = 'Trong tab ảnh vừa mở, chạm giữ ảnh QR → chọn Lưu vào Ảnh / Lưu hình ảnh.';
    };
  },'image/png');
}
function downloadReceivingQr(image,id,amount,kind = 'moi') {
  if (image.hidden || !image.complete || !image.naturalWidth) {
    $('#qrStatus').textContent = 'Chờ mã QR hiện đầy đủ rồi bấm tải nhé.';
    return;
  }
  const file = qrImageFiles.get(image);
  if (!file) { $('#qrStatus').textContent = 'Ảnh PNG đang được chuẩn bị. Bạn chờ một chút nhé.'; return; }
    const url = URL.createObjectURL(file),link = document.createElement('a');
    link.href = url; link.download = file.name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url),60000);
    toast('Đã tải ảnh QR');
    $('#qrStatus').textContent = 'Ảnh PNG được tải vào mục Tệp / Tải xuống. Muốn lưu vào thư viện ảnh, chọn “Lưu vào Ảnh / Chia sẻ” hoặc “Mở ảnh PNG để lưu”.';
}
async function showPayoutQr(id) {
  const request = ++qrRequest;
  const dialog = $('#payoutQr');
  const content = $('#payoutQrContent');
  dialog.classList.add('is-loading');
  content.setAttribute('aria-busy','true');
  content.innerHTML = `<div class="admin-qr-loading" role="status"><span class="admin-qr-spinner" aria-hidden="true"></span><strong>Đang chuẩn bị mã chuyển lộc</strong><p>Số tiền và lời chúc sẽ được điền sẵn.</p><div class="admin-qr-skeleton" aria-hidden="true"><i></i><i></i><i></i></div></div>`;
  if (!dialog.open) dialog.showModal();
  try {
    const item = await api('/api/admin/payouts/' + id + '/qr');
    if (request !== qrRequest || !dialog.open) return;
    if (item.uploaded && !item.bankBin) {
      content.innerHTML = `<div class="qr-recipient"><span class="qr-caption">QR DO NGƯỜI CHƠI GỬI</span><b>${Number(item.amount).toLocaleString('vi-VN')} ₫</b><strong>${escapeHTML(item.holder)}</strong></div><div class="qr-image-wrap"><img id="qrImage" alt="QR nhận tiền do người chơi gửi" hidden><span id="qrPlaceholder" class="qr-placeholder">Đang tải ảnh QR…</span></div><p id="qrStatus">Quét QR rồi kiểm tra người nhận, nhập đúng số tiền trên và lời chúc bên dưới.</p><div class="qr-settings"><label>Nội dung chuyển khoản<input id="uploadedQrMemo" readonly value="${escapeHTML(item.description)}"></label><button type="button" class="button ghost" id="copyQrMemo">Copy lời chúc</button></div><button type="button" id="downloadPayoutQr" class="button export" disabled>Tải QR về máy <span class="qr-filetype">PNG</span></button>`;
      $('#copyQrMemo').onclick = async () => {
        try { await navigator.clipboard.writeText(item.description); toast('Đã copy nội dung chuyển khoản'); } catch { toast('Hãy chọn và copy nội dung trong ô phía trên.'); }
      };
      const image = $('#qrImage');
      $('#qrStatus').textContent = 'Đang kiểm tra mã VietQR…';
      image.onload = () => { if (request === qrRequest && dialog.open) { image.hidden = false; $('#qrPlaceholder').hidden = true; prepareQrImage(image,id,item.amount,'goc'); } };
      image.onerror = () => { if (request === qrRequest && dialog.open) $('#qrPlaceholder').textContent = 'Không mở được ảnh QR.'; };
      image.src = appPath('/api/admin/payouts/' + id + '/uploaded-qr-image');
      $('#downloadPayoutQr').onclick = () => downloadReceivingQr(image,id,item.amount,'goc');
      api('/api/admin/payouts/' + id + '/qr-verification').then(uploaded => {
        if (request !== qrRequest || !dialog.open) return;
        $('#qrStatus').textContent = uploaded.verified
          ? `Đúng cấu trúc VietQR · BIN ${uploaded.bin} · TK ${uploaded.account}${uploaded.amount !== null ? ' · QR ghi sẵn ' + Number(uploaded.amount).toLocaleString('vi-VN') + ' ₫' : ''}. Kiểm tra tên và số tiền trong app ngân hàng trước khi chuyển.`
          : 'Chưa xác thực được QR này: ' + uploaded.warning + ' Hãy đối chiếu người nhận trước khi chuyển.';
      }).catch(() => {
        if (request === qrRequest && dialog.open) $('#qrStatus').textContent = 'Chưa kiểm tra được QR. Hãy đối chiếu người nhận và số tiền trong ứng dụng ngân hàng.';
      });
      return;
    }
    let banks = payoutBanks;
    if (!banks) {
      try { banks = payoutBanks = await api('/api/admin/payout-banks'); }
      catch (error) {
        if (!item.bankBin) throw error;
        banks = [{bin:item.bankBin,shortName:'Ngân hàng BIN ' + item.bankBin}];
      }
    }
    if (item.bankBin && !banks.some(bank => String(bank.bin) === String(item.bankBin))) banks = [...banks,{bin:item.bankBin,shortName:'Ngân hàng BIN ' + item.bankBin}];
    if (request !== qrRequest || !dialog.open) return;
    const matches = banks.filter(bank => [bank.bin,bank.code,bank.shortName,bank.name].some(value => bankKey(value) === bankKey(item.bank)));
    const selected = matches.length === 1 ? matches[0].bin : '';
    content.innerHTML = `<div class="qr-recipient"><span class="qr-caption">LÌ XÌ GỬI TẶNG</span><b>${Number(item.amount).toLocaleString('vi-VN')} ₫</b><strong>${escapeHTML(item.holder)}</strong><span>${escapeHTML(item.account)} · ${escapeHTML(item.bank)}</span></div>
      <div class="qr-image-wrap"><img id="qrImage" alt="Mã QR chuyển lì xì" referrerpolicy="no-referrer" hidden><span class="qr-placeholder" id="qrPlaceholder">QR chuyển khoản</span></div><p id="qrStatus" role="status"></p>
      <button type="button" id="downloadPayoutQr" class="button export" disabled>Tải QR mới để chuyển khoản <span class="qr-filetype">PNG</span></button>
      <p class="qr-download-tip">Lưu ảnh rồi chọn ảnh này trong mục quét QR của ứng dụng ngân hàng.</p>
      <div class="qr-settings">
      <label>Ngân hàng nhận<select id="qrBank" ${item.uploaded ? 'disabled' : ''}><option value="">Chọn đúng ngân hàng để tạo QR</option>${banks.map(bank => `<option value="${escapeHTML(bank.bin)}" ${String(bank.bin) === String(selected) ? 'selected' : ''}>${escapeHTML(bank.shortName || bank.name)}</option>`).join('')}</select></label>
      <label>Nội dung chuyển khoản<input id="qrDescription" maxlength="50" value="${escapeHTML(item.description)}"></label></div>
      ${item.uploaded ? `<p class="qr-generated-note">QR mới có sẵn đúng tiền lì xì và lời chúc. Tài khoản nhận được đọc từ QR người chơi gửi; hãy đối chiếu tên trong app ngân hàng.</p><details class="qr-original"><summary>Đối chiếu ảnh QR gốc</summary><img src="${appPath('/api/admin/payouts/' + id + '/uploaded-qr-image')}" alt="Ảnh QR gốc người chơi đã gửi" loading="lazy"></details>` : ''}`;
    function updateQr() {
      const bank = $('#qrBank').value;
      const image = $('#qrImage');
      const description = $('#qrDescription').value.normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').replace(/[^a-zA-Z0-9 ]/g,' ').slice(0,50).trim();
      $('#qrDescription').value = description;
      image.hidden = true;
      qrImageFiles.delete(image);
      $('#qrSaveActions')?.querySelectorAll('button').forEach(button => { button.disabled = true; });
      $('#downloadPayoutQr').disabled = true;
      $('#qrPlaceholder').hidden = false;
      image.removeAttribute('src');
      if (!bank) { $('#qrStatus').textContent = 'Chọn ngân hàng nhận để hiển thị QR.'; return; }
      $('#qrStatus').textContent = 'Đang tạo mã QR…';
      image.onload = () => { if (request !== qrRequest || !dialog.open) return; image.hidden = false; $('#qrPlaceholder').hidden = true; prepareQrImage(image,id,item.amount); $('#qrStatus').textContent = item.uploaded ? 'QR mới đã có số tiền và lời chúc · Quét để chuyển lì xì' : 'Mở ứng dụng ngân hàng và quét mã'; };
      image.onerror = () => { image.hidden = true; $('#qrStatus').textContent = 'Chưa tải được QR. Chọn lại ngân hàng để thử lại hoặc chuyển khoản bằng thông tin bên trên.'; };
      const query = new URLSearchParams({bank,description});
      image.src = appPath(`/api/admin/payouts/${id}/qr-image?${query}`);
    }
    $('#qrBank').onchange = updateQr;
    $('#qrDescription').onchange = updateQr;
    $('#downloadPayoutQr').onclick = () => downloadReceivingQr($('#qrImage'),id,item.amount);
    updateQr();
  } catch (error) {
    if (request === qrRequest && dialog.open) {
      content.innerHTML = `<div class="admin-qr-error" role="alert"><strong>Chưa chuẩn bị được QR</strong><p>${escapeHTML(error.message)}</p><button type="button" class="button ghost" id="retryPayoutQr">Thử lại</button></div>`;
      $('#retryPayoutQr').onclick = () => showPayoutQr(id);
    }
  } finally {
    if (request === qrRequest) { dialog.classList.remove('is-loading'); content.setAttribute('aria-busy','false'); }
  }
}

async function boot() {
  const me = await api('/api/admin/me');
  if (!me.authenticated) return;
  $('#loginView').hidden = true;
  canEdit = me.adminApiVersion >= 2;
  $('#serverNotice').hidden = true;
  document.querySelectorAll('[data-edit], .delete-draw').forEach(button => button.disabled = !canEdit);

  $('#dashboardView').hidden = false;
  await loadDashboard();

}

$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ username: $('#username').value, password: $('#password').value }) });
    await boot();
  } catch (error) {
    toast(error.message);
  }
});

const dialog = $('#editor');
const form = $('#itemForm');
let saving = false;

function editItem(kind, id) {
  const item = id ? catalog[kind].find(row => row.id === Number(id)) : {active: true, icon: '✦'};
  form.dataset.kind = kind;
  form.dataset.id = id || '';
  $('#editError').textContent = '';
  $('#editTitle').textContent = (id ? 'Chỉnh sửa ' : 'Thêm ') + (kind === 'rewards' ? 'lì xì' : 'quẻ Tết');
  $('#fields').innerHTML = editFields[kind].map(([key,label,type = 'text']) => {
    const value = escapeHTML(item[key]);
    const field = type === 'textarea'
      ? `<textarea required name="${key}" rows="4">${value}</textarea>`
      : `<input required name="${key}" type="${type}" ${type === 'number' ? 'min="0" step="1"' : ''} value="${value}">`;
    return `<label>${label}${field}</label>`;
  }).join('') + `<label class="toggle"><input name="active" type="checkbox" ${item.active ? 'checked' : ''}> Cho phép người chơi nhận</label>`;
  dialog.showModal();
}

$('#cancelEdit').onclick = () => dialog.close();
dialog.oncancel = e => { if (saving) e.preventDefault(); };
form.onsubmit = async event => {
  event.preventDefault();
  if (saving) return;
  const {kind, id} = form.dataset;
  const body = {active: form.elements.active.checked};
  for (const [key,,type] of editFields[kind]) {
    const field = form.elements[key];
    body[key] = type === 'number' ? field.valueAsNumber : field.value.trim();
  }
  saving = $('#saveItem').disabled = $('#cancelEdit').disabled = true;
  try {
    await api('/api/admin/' + kind + (id ? '/' + id : ''), {method: id ? 'PATCH' : 'POST', body: JSON.stringify(body)});
    dialog.close();
    toast(id ? 'Đã lưu thay đổi' : 'Đã thêm mới');
    await loadDashboard(id ? undefined : kind);
  } catch (error) {
    if (dialog.open) $('#editError').textContent = error.message;
    else toast('Đã lưu. Hãy tải lại để cập nhật danh sách.');
  } finally {
    saving = $('#saveItem').disabled = $('#cancelEdit').disabled = false;
  }
};

$('#searchDraws').oninput = () => { page = 0; renderDraws(); };
$('#prevPage').onclick = () => { page--; renderDraws(); };
$('#nextPage').onclick = () => { page++; renderDraws(); };
$('#deleteAllDraws').onclick = async () => {
  if (saving || !catalog.draws.length) return;
  const count = catalog.draws.length;
  const latestId = Math.max(...catalog.draws.map(row => Number(row.id)));
  if (!confirm(`Xóa TOÀN BỘ ${count} lượt chơi, kể cả ngoài kết quả tìm kiếm, và các yêu cầu nhận tiền liên quan?\nKhông hoàn kho. Không thể hoàn tác.\nNếu chỉ muốn cho rút thêm, hãy dùng Mở khóa.`)) return;
  const confirmation = 'XÓA TẤT CẢ';
  saving = true;
  $('#deleteAllDraws').disabled = true;
  try {
    await api('/api/admin/draws', {method:'DELETE',body:JSON.stringify({confirmation,count,latestId})});
    toast('Đã xóa tất cả lượt chơi và yêu cầu nhận tiền liên quan');
    await loadDashboard();
  } catch (error) { toast(error.message); }
  finally { saving = false; renderDraws(); }
};
$('#dashboardView').onclick = async event => {
  const button = event.target.closest('button');
  if (!button || saving) return;
  const {edit, id} = button.dataset;
  if (edit) return editItem(edit, id);
  if (button.matches('.delete-payout')) {
    const item = payoutRows.find(row => Number(row.id) === Number(id));
    if (!item || !confirm(`Xóa yêu cầu nhận tiền #${id} của ${item.name || item.holder || 'người chơi'} khỏi danh sách admin?\nLịch sử và trạng thái thanh toán vẫn được giữ; thao tác này không mở thêm lượt nhận.`)) return;
    saving = button.disabled = true;
    try {
      await api('/api/admin/payouts/' + id,{method:'DELETE'});
      await loadPayouts();
      toast('Đã xóa yêu cầu khỏi danh sách quản trị');
    } catch (error) { toast(error.message); }
    finally { saving = button.disabled = false; }
    return;
  }
  if (button.matches('.payout-qr')) return showPayoutQr(id);
  if (button.matches('.mark-paid')) {
    const reference = prompt('Chỉ xác nhận sau khi đã chuyển khoản thành công. Nhập mã giao dịch ngân hàng:');
    if (!reference) return;
    saving = button.disabled = true;
    try {
      await api('/api/admin/payouts/' + id + '/paid', {method:'POST', body:JSON.stringify({reference})});
      await loadPayouts();
      toast('Đã ghi nhận chuyển khoản');
    } catch (error) { toast(error.message); }
    finally { saving = button.disabled = false; }
    return;
  }
  if (button.matches('.unlock-draw')) {
    button.disabled = saving = true;
    try { await api('/api/admin/draws/' + id + '/unlock', {method:'POST'}); toast('Người chơi đã được mở thêm một lượt'); await loadDashboard(); }
    catch (error) { toast(error.message); }
    finally { saving = button.disabled = false; }
    return;
  }
  if (!button.matches('.delete-draw')) return;
  const draw = catalog.draws.find(row => row.id === Number(id));
  const note = draw.type === 'lixi' ? 'Xóa cả yêu cầu nhận tiền liên quan. Không hoàn kho. Nếu chỉ muốn cho rút thêm, hãy dùng Mở khóa.' : '';
  if (!confirm(`Xóa lượt #${id} · ${draw.item_title} của ${draw.email || draw.name || 'khách'}?\n${note}\nKhông thể hoàn tác.`)) return;
  button.disabled = saving = true;
  try {
    await api('/api/admin/draws/' + id, {method:'DELETE'});
    toast('Đã xóa lượt chơi');
    await loadDashboard();
  } catch (error) { toast(error.message); }
  finally { saving = button.disabled = false; }
};
$('#logout').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' });
  location.reload();
});

boot().catch(error => toast(error.message));
