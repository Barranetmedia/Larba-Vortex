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
    const loc = [row.kecamatan, row.kota, row.provinsi].filter(Boolean).join(',
