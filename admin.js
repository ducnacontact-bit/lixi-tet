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
let canClearDraws = false;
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
  table.querySelectorAll('td:not(:last-child)').forEach(cell => {
    cell.dataset.label = headers[cell.cellIndex].textContent;
  });
}

function renderDraws() {
  $('#deleteAllDraws').disabled = !canClearDraws || !catalog.draws.length;
  const query = $('#searchDraws').value.trim().toLowerCase();
  const matches = catalog.draws.filter(d => [d.name,d.email,d.ip_address,d.item_title,d.item_value,d.provider].join(' ').toLowerCase().includes(query));
  const total = Math.max(1, Math.ceil(matches.length / pageSize));

  page = Math.min(page, total - 1);
  $('#pageInfo').textContent = `${matches.length} lượt · Trang ${page + 1}/${total}`;
  $('#prevPage').disabled = page === 0;
  $('#nextPage').disabled = page + 1 >= total;
  $('#drawsTable').innerHTML = drawRows(matches.slice(page * pageSize, (page + 1) * pageSize));
  labelRows('#drawsTable');
  if (!canEdit) document.querySelectorAll('.delete-draw').forEach(button => button.disabled = true);
}
function drawRows(draws) {
  if (!draws.length) return '<tr><td colspan="7">Chưa có lượt rút.</td></tr>';
  return draws.map(item => `<tr>
    <td><span class="type-badge ${item.type === 'lixi' ? 'lixi' : 'fortune'}">${item.type === 'lixi' ? 'Lì xì' : 'Quẻ'}</span></td>
    <td>${escapeHTML(item.item_title)}</td>
    <td>${escapeHTML(item.item_value)}</td>
    <td><span>${escapeHTML(item.name || item.provider || '-')}<br><small>${escapeHTML(item.email || '-')}</small></span></td>
    <td>${escapeHTML(item.ip_address || '-')}</td>
    <td>${dateTime(item.created_at)}</td>
    <td>${item.type === 'lixi' ? `<button class="unlock-draw" data-id="${item.id}" ${item.unlocked ? 'disabled' : ''}>${item.unlocked ? 'Đã mở khóa' : 'Mở khóa'}</button>` : `<button class="delete-draw" data-id="${item.id}">Xóa lượt</button>`}</td>
  </tr>`).join('');
}

async function loadDashboard(addedKind) {
  const [stats, rewards, fortunes, draws] = await Promise.all(['/api/admin/stats', '/api/admin/rewards', '/api/admin/fortunes', '/api/admin/draws'].map(url => api(url)));
  $('#stats').innerHTML = [
    ['rewards', 'Mặt hàng lì xì', '🎁'],
    ['fortunes', 'Quẻ đang quản lý', '☯'],
    ['draws', 'Tổng lượt rút', '✦'],
    ['remaining', 'Phong bao còn lại', '🧧']
  ].map(([key, label, icon]) => `<div class="stat"><b>${escapeHTML(stats[key])}</b><span>${icon} ${label}</span></div>`).join('');
  catalog = { rewards, fortunes, draws };
  for (const kind of Object.keys(itemPages)) {
    renderItems(kind, addedKind === kind ? Infinity : itemPages[kind]);
  }
  renderDraws();
}

async function boot() {
  const me = await api('/api/admin/me');
  if (!me.authenticated) return;
  $('#loginView').hidden = true;
  canEdit = me.adminApiVersion >= 2;
  canClearDraws = me.adminApiVersion >= 3;
  if (!canClearDraws) $('#deleteAllDraws').title = 'Khởi động lại máy chủ để bật mở lượt lì xì lại';
  if (canEdit && !canClearDraws) {
    $('#serverNotice').textContent = 'Để bật mở lượt lì xì lại, khởi động lại máy chủ bằng npm run dev rồi tải lại trang.';
  }
  $('#serverNotice').hidden = canClearDraws;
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
$('#deleteAllDraws').onclick = async event => {
  const button = event.currentTarget;
  if (saving || !canClearDraws || !catalog.draws.length) return;
  const count = catalog.draws.filter(draw => draw.type === 'lixi').length;
  if (!count) { toast('Hiện không có lượt lì xì nào cần mở lại'); return; }
  const latestId = catalog.draws[0].id;
  const answer = prompt(`Mở lại ${count} lượt nhận lì xì để người chơi có thể rút thêm một lần?\nLịch sử Dấu ấn và lượt gieo quẻ vẫn được giữ nguyên. Lượng quà đã phát không hoàn lại vào kho.\nNhập MỞ LƯỢT để xác nhận.`);
  if (answer?.trim().normalize().toUpperCase() !== 'MỞ LƯỢT') return;
  saving = button.disabled = true;
  let cleared = false;
  try {
    await api('/api/admin/draws', {
      method: 'DELETE', body: JSON.stringify({ count: catalog.draws.length, latestId, confirmation: 'MỞ LƯỢT' })
    });
    cleared = true;
    catalog.draws = catalog.draws.filter(draw => draw.type !== 'lixi');
    page = 0;
    $('#searchDraws').value = '';
    renderDraws();
    await loadDashboard();
    toast(`Đã mở lại ${count} lượt lì xì`);
  } catch (error) {
    toast(cleared ? 'Đã xóa nhật ký. Tải lại trang để cập nhật thống kê.' : error.message);
  } finally {
    saving = false;
    button.disabled = !catalog.draws.length;
  }
};
$('#prevPage').onclick = () => { page--; renderDraws(); };
$('#nextPage').onclick = () => { page++; renderDraws(); };
$('#dashboardView').onclick = async event => {
  const button = event.target.closest('button');
  if (!button || saving) return;
  const {edit, id} = button.dataset;
  if (edit) return editItem(edit, id);
  if (button.matches('.unlock-draw')) {
    button.disabled = saving = true;
    try { await api('/api/admin/draws/' + id + '/unlock', {method:'POST'}); toast('Người chơi đã được mở thêm một lượt'); await loadDashboard(); }
    catch (error) { toast(error.message); }
    finally { saving = button.disabled = false; }
    return;
  }
  if (!button.matches('.delete-draw')) return;
  const draw = catalog.draws.find(row => row.id === Number(id));
  const note = draw.type === 'lixi' ? 'Không hoàn kho. Người chơi có thể được rút lại.' : '';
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
