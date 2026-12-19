// =========================================================================
// KONFIGURASI SUPABASE (Larba Vortex)
// Gunakan PUBLISHABLE KEY (aman di browser karena dilindungi RLS).
// JANGAN pernah taruh sb_secret_ key di frontend!
// =========================================================================
const SUPABASE_URL = 'https://twyopgyttnkaerddpask.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_N2ZV48BD8v85zyA8V2cAMQ_3g-GUi-b';

const PAGE_SIZE = 50;
const DEFAULT_ATTENTION_DATE = '2026-11-20';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

// State
const state = {
  tab: 'attention',
  search: '',
  sumber: 'all',
  cs: 'all',
  dateFrom: DEFAULT_ATTENTION_DATE,
  offset: 0,
  rows: [],
  hasMore: false
};

// Elements
const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const loginError = document.getElementById('login-error');
const userEmailEl = document.getElementById('user-email');
const ordersList = document.getElementById('orders-list');
const resultInfo = document.getElementById('result-info');
const modeHint = document.getElementById('mode-hint');
const loadMoreWrap = document.getElementById('load-more-wrap');
const filterCsEl = document.getElementById('filter-cs');
const filterSumberEl = document.getElementById('filter-sumber');
const filterDateEl = document.getElementById('filter-date-from');
const searchInput = document.getElementById('search-input');
const modal = document.getElementById('detail-modal');

// =========================================================================
// AUTH FLOW
// =========================================================================
async function initAuth() {
  const { data: { session }, error } = await sb.auth.getSession();
  if (error) showLoginError(error.message);
  handleSession(session);

  sb.auth.onAuthStateChange((_event, nextSession) => {
    handleSession(nextSession);
  });
}

function handleSession(session) {
  if (!session) {
    loginView.classList.remove('hidden');
    appView.classList.add('hidden');
    return;
  }

  loginView.classList.add('hidden');
  appView.classList.remove('hidden');
  userEmailEl.textContent = session.user.email || '';

  loadCsOptions();
  fetchOrders(true);
}

function showLoginError(msg) {
  loginError.textContent = msg;
  loginError.classList.remove('hidden');
}

document.getElementById('btn-google-login').addEventListener('click', async () => {
  loginError.classList.add('hidden');
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin + window.location.pathname
    }
  });
  if (error) showLoginError(error.message);
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  await sb.auth.signOut();
});

// =========================================================================
// QUERY SUPABASE
// =========================================================================
const SELECT_COLS = [
  'resi', 'no_pesanan', 'sumber', 'create_order', 'closing_date',
  'actual_pickup', 'returning_start_time', 'delivered_time',
  'nama', 'no_hp', 'provinsi', 'kota', 'kecamatan', 'alamat_detail',
  'nama_barang', 'cs', 'status', 'status_mentah',
  'first_undelivered_note', 'first_undelivered_date',
  'second_undelivered_note', 'second_undelivered_date',
  'third_undelivered_note', 'third_undelivered_date',
  'last_undelivered_note', 'last_undelivered_date',
  'undelivered_photo_url'
].join(',');

async function loadCsOptions() {
  const { data } = await sb
    .from('tracking_orders')
    .select('cs')
    .not('cs', 'is', null)
    .limit(2000);

  if (!data) return;
  const unique = [...new Set(data.map(r => (r.cs || '').trim()).filter(Boolean))].sort();
  const current = filterCsEl.value;
  filterCsEl.innerHTML = '<option value="all">Semua CS</option>';
  unique.forEach(cs => {
    const opt = document.createElement('option');
    opt.value = cs;
    opt.textContent = cs;
    filterCsEl.appendChild(opt);
  });
  if (unique.includes(current)) filterCsEl.value = current;
}

function applyTabFilter(query) {
  switch (state.tab) {
    case 'attention':
      return query
        .or('status.ilike.%attention%,status.ilike.%gagal%,status.ilike.%undelivered%,status.ilike.%on hold%,status.ilike.%problem%,status_mentah.ilike.%undelivered%,status_mentah.ilike.%on hold%,last_undelivered_note.not.is.null')
        .not('status', 'ilike', '%delivered%')
        .not('status', 'ilike', '%retur%');
    case 'ongoing':
      return query.or('status.ilike.%on%going%,status.ilike.%transit%,status.ilike.%dikirim%,status.ilike.%process%,status.ilike.%pickup%,status.ilike.%delivering%');
    case 'retur':
      return query.or('status.ilike.%retur%,status.ilike.%rts%,status_mentah.ilike.%return%,status_mentah.ilike.%rts%');
    case 'delivered':
      return query.ilike('status', '%delivered%').not('status', 'ilike', '%undelivered%');
    case 'hilang':
      return query.or('status.ilike.%hilang%,status.ilike.%lost%,status_mentah.ilike.%lost%');
    default:
      return query;
  }
}

async function fetchOrders(reset = true) {
  if (reset) {
    state.offset = 0;
    state.rows = [];
    ordersList.innerHTML = '<div class="empty-state">Memuat data...</div>';
  }

  let q = sb
    .from('tracking_orders')
    .select(SELECT_COLS, { count: 'exact' })
    .order('closing_date', { ascending: false, nullsFirst: false })
    .order('create_order', { ascending: false, nullsFirst: false });

  const trimmedSearch = state.search.trim();

  if (trimmedSearch) {
    // Pencarian global: tanpa batas tanggal agar resi lama sejak Maret 2026 tetap ketemu
    const s = trimmedSearch.replace(/[%_,]/g, '');
    q = q.or(`resi.ilike.%${s}%,nama.ilike.%${s}%,no_hp.ilike.%${s}%,no_pesanan.ilike.%${s}%`);
    modeHint.textContent = 'Pencarian global (sejak Maret 2026)';
  } else {
    q = applyTabFilter(q);
    if (state.dateFrom) {
      q = q.gte('closing_date', state.dateFrom);
    }
    modeHint.textContent = 'Terbaru di atas';
  }

  if (state.sumber !== 'all') q = q.eq('sumber', state.sumber);
  if (state.cs !== 'all') q = q.eq('cs', state.cs);

  q = q.range(state.offset, state.offset + PAGE_SIZE - 1);

  const { data, error, count } = await q;

  if (error) {
    ordersList.innerHTML = `<div class="empty-state">Gagal memuat data: ${escapeHtml(error.message)}</div>`;
    resultInfo.textContent = 'Error';
    return;
  }

  const fetched = data || [];
  state.rows = reset ? fetched : state.rows.concat(fetched);
  state.offset += fetched.length;
  state.hasMore = typeof count === 'number' ? state.offset < count : fetched.length === PAGE_SIZE;

  const totalText = typeof count === 'number' ? count.toLocaleString('id-ID') : state.rows.length;
  resultInfo.textContent = `Menampilkan ${state.rows.length.toLocaleString('id-ID')} dari ${totalText} paket`;

  renderOrders();
  loadMoreWrap.classList.toggle('hidden', !state.hasMore);
}

// =========================================================================
// RENDER & HELPERS
// =========================================================================
function buildTrackingLink(sumber, resi) {
  if (!resi) return '#';
  const r = encodeURIComponent(resi.trim());
  if ((sumber || '').toLowerCase() === 'mengantar') {
    return `https://app.mengantar.com/tracking/${r}`;
  }
  return `https://spx.co.id/detail/${r}`;
}

function normalizePhone(phone) {
  if (!phone) return '';
  let p = String(phone).replace(/[^\d]/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  else if (p.startsWith('8')) p = '62' + p;
  return p;
}

function buildWaUrl(row, type) {
  const phone = normalizePhone(row.no_hp);
  if (!phone) return null;

  const namaPaket = row.nama_barang || 'Paket';
  const resi = row.resi || '-';
  const kurir = (row.sumber || '').toLowerCase() === 'mengantar'
    ? 'Mengantar'
    : 'SPX/Shopee';

  let msg = '';
  if (type === 'retur') {
    msg = `Halo kak ${row.nama || ''}, paket *${namaPaket}* dengan resi *${resi}* terdeteksi retur/kembali. Boleh info kenapa paketnya tidak diterima kak? Terima kasih 🙏`;
  } else {
    msg = `${namaPaket} dengan resi ${resi} belum sukses diterima 🥹\n\n*Apakah kakak sudah bertemu atau dihubungi kurir ${kurir} kak?*`;
  }

  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

function formatDateShort(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getStatusClass(row) {
  const s = ((row.status || '') + ' ' + (row.status_mentah || '')).toLowerCase();
  if (s.includes('delivered') && !s.includes('undelivered')) return 'delivered';
  if (s.includes('attention') || s.includes('gagal') || s.includes('undelivered') || s.includes('retur') || s.includes('rts') || s.includes('hilang')) {
    return 'attention';
  }
  return '';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parsePhotoUrls(raw) {
  if (!raw) return [];
  return String(raw)
    .replace(/;%20/gi, ';')
    .split(/;|\s+(?=https?:\/\/)/i)
    .map(u => u.trim())
    .filter(u => /^https?:\/\//i.test(u));
}

function openFullImage(url) {
  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position:fixed; inset:0; z-index:100;
    background:rgba(0,0,0,0.88);
    display:flex; align-items:center; justify-content:center;
    padding:16px; cursor:zoom-out;
  `;
  const img = document.createElement('img');
  img.src = url;
  img.style.cssText = 'max-width:100%; max-height:92dvh; object-fit:contain; border-radius:6px;';
  overlay.appendChild(img);
  overlay.addEventListener('click', () => overlay.remove());
  document.body.appendChild(overlay);
}

function renderOrders() {
  if (state.rows.length === 0) {
    ordersList.innerHTML = '<div class="empty-state">Tidak ada paket yang cocok dengan filter ini.</div>';
    return;
  }

  ordersList.innerHTML = state.rows.map((row, idx) => {
    const statusLabel = row.status || row.status_mentah || '-';
    const statusCls = getStatusClass(row);
    const trackingUrl = buildTrackingLink(row.sumber, row.resi);
    const waAtRisk = buildWaUrl(row, 'attention');
    const waRetur = buildWaUrl(row, 'retur');
    const loc = [row.kecamatan, row.kota, row.provinsi].filter(Boolean).join(', ');
    const isRetur = ((row.status || '') + (row.status_mentah || '')).toLowerCase().match(/retur|rts|return/);

    return `
      <article class="order-row">
        <div class="order-top">
          <div>
            <h3 class="order-name">${escapeHtml(row.nama || '(Tanpa Nama)')}</h3>
            <p class="order-resi-line">
              <strong>${escapeHtml(row.resi)}</strong>
              <span>· ${escapeHtml(row.sumber || '-')}</span>
              <span>· Closing ${escapeHtml(formatDateShort(row.closing_date))}</span>
              ${row.cs ? `<span>· CS ${escapeHtml(row.cs)}</span>` : ''}
            </p>
          </div>
          <span class="status-tag ${statusCls}">${escapeHtml(statusLabel)}</span>
        </div>

        <div class="order-meta">
          <span>${escapeHtml(row.nama_barang || '-')}</span>
          ${loc ? `<span>· ${escapeHtml(loc)}</span>` : ''}
          ${row.no_hp ? `<span>· ${escapeHtml(row.no_hp)}</span>` : ''}
        </div>

        ${row.last_undelivered_note ? `
          <div class="order-note">
            <strong>Gagal terakhir${row.last_undelivered_date ? ` (${escapeHtml(row.last_undelivered_date)})` : ''}:</strong>
            ${escapeHtml(row.last_undelivered_note)}
          </div>
        ` : ''}

        <div class="order-actions">
          <a class="action-link" href="${trackingUrl}" target="_blank" rel="noopener">Cek Resi</a>
          ${waAtRisk && !isRetur ? `<a class="action-link wa" href="${waAtRisk}" target="_blank" rel="noopener">WA Gagal Kirim</a>` : ''}
          ${waRetur && isRetur ? `<a class="action-link wa-retur" href="${waRetur}" target="_blank" rel="noopener">WA Retur</a>` : ''}
          <button class="action-link" data-detail-idx="${idx}">Detail</button>
        </div>
      </article>
    `;
  }).join('');

  ordersList.querySelectorAll('[data-detail-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const row = state.rows[Number(btn.dataset.detailIdx)];
      if (row) openModal(row);
    });
  });
}

function openModal(row) {
  document.getElementById('modal-sumber').textContent = `${row.sumber || '-'} · ${row.status || row.status_mentah || '-'}`;
  document.getElementById('modal-resi').textContent = row.resi || '-';

  const undeliveredItems = [
    ['1st Undelivered', row.first_undelivered_date, row.first_undelivered_note],
    ['2nd Undelivered', row.second_undelivered_date, row.second_undelivered_note],
    ['3rd Undelivered', row.third_undelivered_date, row.third_undelivered_note],
    ['Last Undelivered', row.last_undelivered_date, row.last_undelivered_note]
  ].filter(([, d, n]) => d || n);

  const alamatLengkap = [row.alamat_detail, row.kecamatan, row.kota, row.provinsi].filter(Boolean).join(', ');
  const photos = parsePhotoUrls(row.undelivered_photo_url);

  document.getElementById('modal-body').innerHTML = `
    <div class="detail-section">
      <p class="detail-label">Penerima</p>
      <div><strong>${escapeHtml(row.nama || '-')}</strong> ${row.no_hp ? `· ${escapeHtml(row.no_hp)}` : ''}</div>
      <div>${escapeHtml(alamatLengkap || '-')}</div>
    </div>
    <div class="detail-section">
      <p class="detail-label">Produk & CS</p>
      <div>${escapeHtml(row.nama_barang || '-')}</div>
      <div>CS: ${escapeHtml(row.cs || '-')} ${row.no_pesanan ? `· No. Pesanan: ${escapeHtml(row.no_pesanan)}` : ''}</div>
    </div>
    <div class="detail-section">
      <p class="detail-label">Timeline</p>
      <div>Create Order: ${escapeHtml(formatDateShort(row.create_order))}</div>
      <div>Closing Date: ${escapeHtml(formatDateShort(row.closing_date))}</div>
      <div>Actual Pickup: ${escapeHtml(formatDateShort(row.actual_pickup))}</div>
      <div>Returning Start: ${escapeHtml(formatDateShort(row.returning_start_time))}</div>
      <div>Delivered Time: ${escapeHtml(formatDateShort(row.delivered_time))}</div>
    </div>
    <div class="detail-section">
      <p class="detail-label">Status Mentah Ekspedisi</p>
      <div>${escapeHtml(row.status_mentah || '-')}</div>
    </div>
    ${undeliveredItems.length ? `
      <div class="detail-section">
        <p class="detail-label">Riwayat Gagal Kirim</p>
        ${undeliveredItems.map(([label, dt, note]) => `
          <div style="margin-bottom:6px;">
            <strong>${label}${dt ? ` (${escapeHtml(dt)})` : ''}:</strong> ${escapeHtml(note || '-')}
          </div>
        `).join('')}
      </div>
    ` : ''}
    ${photos.length ? `
      <div class="detail-section">
        <p class="detail-label">Foto Bukti Undelivered (${photos.length})</p>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(140px, 1fr)); gap:8px; margin-top:8px;">
          ${photos.map((url, i) => `
            <div>
              <img
                class="detail-photo"
                style="margin-top:0; height:140px; object-fit:cover; cursor:zoom-in;"
                src="${escapeHtml(url)}"
                alt="Bukti ${i + 1}"
                loading="lazy"
                onclick="openFullImage('${escapeHtml(url)}')"
              />
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;

  modal.classList.remove('hidden');
}

function closeModal() {
  modal.classList.add('hidden');
}

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-backdrop').addEventListener('click', closeModal);

// =========================================================================
// EVENTS
// =========================================================================
document.getElementById('status-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  state.tab = btn.dataset.tab;
  fetchOrders(true);
});

filterSumberEl.addEventListener('change', () => {
  state.sumber = filterSumberEl.value;
  fetchOrders(true);
});

filterCsEl.addEventListener('change', () => {
  state.cs = filterCsEl.value;
  fetchOrders(true);
});

filterDateEl.addEventListener('change', () => {
  state.dateFrom = filterDateEl.value;
  fetchOrders(true);
});

let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.search = searchInput.value;
    fetchOrders(true);
  }, 350);
});

document.getElementById('btn-refresh').addEventListener('click', () => fetchOrders(true));
document.getElementById('btn-load-more').addEventListener('click', () => fetchOrders(false));

// Start
initAuth();
