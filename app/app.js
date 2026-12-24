const state = {
  data: null,
  user: null,
  backendMode: 'local_api', // 'local_api' (SQLite) | 'browser_demo' (localStorage di Vercel/static)
  bookmarks: new Set(),
  notes: [],
  creditLogs: [],
  selectedId: null,
  toastTimer: null,
};

const PLANS = {
  free: { code: 'free', name: 'Free', credits: 5, duration_days: 0 },
  weekly: { code: 'weekly', name: 'Isnad Weekly', credits: 100, duration_days: 7 },
  monthly: { code: 'monthly', name: 'Isnad Monthly', credits: 800, duration_days: 30 },
  annual: { code: 'annual', name: 'Isnad Annual', credits: 10000, duration_days: 365 },
};

const CREDIT_COSTS = {
  penjelasan_singkat: 1,
  terjemahan_ai: 1,
  analisis_mendalam: 3,
  ringkasan_riset: 3,
  dokumen_panjang: 10,
};

const LS_KEY = 'isnad_static_store_v1';

const els = {
  views: {
    landing: document.getElementById('view-landing'),
    how: document.getElementById('view-how'),
    pricing: document.getElementById('view-pricing'),
    about: document.getElementById('view-about'),
    login: document.getElementById('view-login'),
    register: document.getElementById('view-register'),
    browse: document.getElementById('view-browse'),
    detail: document.getElementById('view-detail'),
    workspace: document.getElementById('view-workspace'),
  },
  navLinks: document.querySelectorAll('.nav-center .nav-link'),
  navGuest: document.getElementById('nav-guest'),
  navUser: document.getElementById('nav-user'),
  navCredits: document.getElementById('nav-credits'),
  navWorkspaceBtn: document.getElementById('nav-workspace-btn'),
  logoutBtn: document.getElementById('logout-btn'),
  themeToggle: document.getElementById('theme-toggle'),
  heroCollections: document.getElementById('hero-collections'),
  statManifest: document.getElementById('stat-manifest'),
  statRecords: document.getElementById('stat-records'),
  statBooks: document.getElementById('stat-books'),
  statOcr: document.getElementById('stat-ocr'),
  searchInput: document.getElementById('search-input'),
  filterSource: document.getElementById('filter-source'),
  resultMeta: document.getElementById('result-meta'),
  recordsList: document.getElementById('records-list'),
  detailContent: document.getElementById('detail-content'),
  localModal: document.getElementById('local-modal'),
  openLocalInfo: document.getElementById('open-local-info'),
  closeLocalModal: document.getElementById('close-local-modal'),
  loginForm: document.getElementById('login-form'),
  loginNotice: document.getElementById('login-notice'),
  registerForm: document.getElementById('register-form'),
  registerNotice: document.getElementById('register-notice'),
  forgotLink: document.getElementById('forgot-link'),
  googleLoginBtn: document.getElementById('google-login-btn'),
  googleRegisterBtn: document.getElementById('google-register-btn'),
  wsGreeting: document.getElementById('ws-greeting'),
  wsMeta: document.getElementById('ws-meta'),
  noteForm: document.getElementById('note-form'),
  noteFormTitle: document.getElementById('note-form-title'),
  noteId: document.getElementById('note-id'),
  noteRecordId: document.getElementById('note-record-id'),
  noteTitle: document.getElementById('note-title'),
  noteContent: document.getElementById('note-content'),
  noteCancelBtn: document.getElementById('note-cancel-btn'),
  notesList: document.getElementById('notes-list'),
  bookmarksList: document.getElementById('bookmarks-list'),
  creditLogs: document.getElementById('credit-logs'),
  testCredit1: document.getElementById('test-credit-1'),
  exportMdBtn: document.getElementById('export-md-btn'),
  printPdfBtn: document.getElementById('print-pdf-btn'),
  toast: document.getElementById('toast'),
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function showToast(msg) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = msg;
  els.toast.hidden = false;
  state.toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3400);
}

/* ---------- Browser localStorage fallback (for Vercel / static hosting) ---------- */
function readStore() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { users: [], currentUserId: null, bookmarks: {}, notes: {}, creditLogs: {}, nextNoteId: 1 };
}

function writeStore(store) {
  localStorage.setItem(LS_KEY, JSON.stringify(store));
}

async function hashPw(password) {
  if (window.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('isnad:' + password));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return btoa(unescape(encodeURIComponent('isnad:' + password)));
}

function publicLocalUser(u) {
  const plan = PLANS[u.plan_code] || PLANS.free;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    plan_code: u.plan_code,
    plan_name: plan.name,
    credits_remaining: u.credits_remaining,
    credits_total: u.credits_total,
    plan_expires_at: u.plan_expires_at || null,
    created_at: u.created_at,
  };
}

async function localApi(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const store = readStore();
  const currentUser = store.users.find((u) => u.id === store.currentUserId) || null;

  if (url === '/api/auth/google') {
    throw new Error('Login Google memerlukan konfigurasi OAuth backend. Gunakan email & kata sandi.');
  }
  if (url === '/api/auth/me') {
    return currentUser ? { authenticated: true, user: publicLocalUser(currentUser) } : { authenticated: false, user: null };
  }
  if (url === '/api/auth/register' && method === 'POST') {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (name.length < 2) throw new Error('Nama minimal 2 karakter.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Format email tidak valid.');
    if (password.length < 8) throw new Error('Kata sandi minimal 8 karakter.');
    if (store.users.some((u) => u.email === email)) throw new Error('Email sudah terdaftar. Silakan masuk.');
    const user = {
      id: Date.now(),
      name,
      email,
      password_hash: await hashPw(password),
      plan_code: 'free',
      credits_remaining: 5,
      credits_total: 5,
      created_at: new Date().toISOString(),
    };
    store.users.push(user);
    store.currentUserId = user.id;
    store.creditLogs[user.id] = [{
      id: 1, action: 'signup_bonus', credits_delta: 5, balance_after: 5,
      note: 'Kredit awal paket Free (mode browser lokal)', created_at: user.created_at,
    }];
    writeStore(store);
    return { user: publicLocalUser(user) };
  }
  if (url === '/api/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const hash = await hashPw(String(body.password || ''));
    const user = store.users.find((u) => u.email === email && u.password_hash === hash);
    if (!user) throw new Error('Email atau kata sandi salah.');
    store.currentUserId = user.id;
    writeStore(store);
    return { user: publicLocalUser(user) };
  }
  if (url === '/api/auth/logout' && method === 'POST') {
    store.currentUserId = null;
    writeStore(store);
    return { ok: true };
  }
  if (url === '/api/auth/forgot' && method === 'POST') {
    return {
      ok: true,
      message: 'Versi statis (Vercel) menyimpan akun demo di browser (localStorage). Tidak ada email SMTP yang dikirim.',
    };
  }
  if (!currentUser) throw new Error('Silakan masuk terlebih dahulu.');

  const uid = currentUser.id;
  if (url === '/api/billing/select-plan' && method === 'POST') {
    const plan = PLANS[body.plan_code];
    if (!plan) throw new Error('Paket tidak dikenali.');
    currentUser.plan_code = plan.code;
    currentUser.credits_remaining = plan.credits;
    currentUser.credits_total = plan.credits;
    currentUser.plan_expires_at = plan.duration_days > 0
      ? new Date(Date.now() + plan.duration_days * 86400000).toISOString()
      : null;
    store.creditLogs[uid] = store.creditLogs[uid] || [];
    store.creditLogs[uid].unshift({
      id: Date.now(), action: `plan:${plan.code}`, credits_delta: plan.credits,
      balance_after: plan.credits, note: `Aktivasi demo browser paket ${plan.name}`, created_at: new Date().toISOString(),
    });
    writeStore(store);
    return { user: publicLocalUser(currentUser), message: `Paket ${plan.name} aktif (mode browser demo).` };
  }
  if (url === '/api/bookmarks' && method === 'GET') {
    const list = store.bookmarks[uid] || [];
    return { bookmarks: list.map((record_id) => ({ record_id })) };
  }
  if (url === '/api/bookmarks/toggle' && method === 'POST') {
    store.bookmarks[uid] = store.bookmarks[uid] || [];
    const idx = store.bookmarks[uid].indexOf(body.record_id);
    let saved = false;
    if (idx >= 0) { store.bookmarks[uid].splice(idx, 1); }
    else { store.bookmarks[uid].unshift(body.record_id); saved = true; }
    writeStore(store);
    return { saved, record_ids: store.bookmarks[uid] };
  }
  if (url === '/api/notes' && method === 'GET') {
    return { notes: store.notes[uid] || [] };
  }
  if (url === '/api/notes' && method === 'POST') {
    store.notes[uid] = store.notes[uid] || [];
    const now = new Date().toISOString();
    const note = {
      id: store.nextNoteId++,
      title: String(body.title || '').trim() || 'Catatan Tanpa Judul',
      content: String(body.content || '').trim(),
      record_id: body.record_id || null,
      created_at: now,
      updated_at: now,
    };
    store.notes[uid].unshift(note);
    writeStore(store);
    return { note };
  }
  const noteMatch = url.match(/^\/api\/notes\/(\d+)$/);
  if (noteMatch) {
    const nid = Number(noteMatch[1]);
    store.notes[uid] = store.notes[uid] || [];
    const idx = store.notes[uid].findIndex((n) => n.id === nid);
    if (method === 'PUT' && idx >= 0) {
      store.notes[uid][idx] = {
        ...store.notes[uid][idx],
        title: String(body.title || '').trim() || 'Catatan Tanpa Judul',
        content: String(body.content || '').trim(),
        updated_at: new Date().toISOString(),
      };
      writeStore(store);
      return { note: store.notes[uid][idx] };
    }
    if (method === 'DELETE' && idx >= 0) {
      store.notes[uid].splice(idx, 1);
      writeStore(store);
      return { ok: true };
    }
    throw new Error('Catatan tidak ditemukan.');
  }
  if (url === '/api/credits/logs' && method === 'GET') {
    return { logs: store.creditLogs[uid] || [] };
  }
  if (url === '/api/credits/consume' && method === 'POST') {
    const cost = CREDIT_COSTS[body.action];
    if (!cost) throw new Error('Jenis tindakan kredit tidak dikenal.');
    store.creditLogs[uid] = store.creditLogs[uid] || [];
    if (body.idempotency_key && store.creditLogs[uid].some((l) => l.idempotency_key === body.idempotency_key)) {
      return { user: publicLocalUser(currentUser), idempotent_replay: true };
    }
    if (currentUser.credits_remaining < cost) {
      throw new Error(`Kredit tidak cukup (butuh ${cost}, sisa ${currentUser.credits_remaining}).`);
    }
    currentUser.credits_remaining -= cost;
    store.creditLogs[uid].unshift({
      id: Date.now(), action: body.action, credits_delta: -cost,
      balance_after: currentUser.credits_remaining, idempotency_key: body.idempotency_key,
      note: 'Pemakaian kredit (mode browser demo)', created_at: new Date().toISOString(),
    });
    writeStore(store);
    return { user: publicLocalUser(currentUser), cost, idempotent_replay: false };
  }
  throw new Error('Endpoint tidak tersedia.');
}

async function detectBackend() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      if (d && d.ok) {
        state.backendMode = 'local_api';
        return;
      }
    }
  } catch {}
  state.backendMode = 'browser_demo';
}

async function api(url, options = {}) {
  if (state.backendMode === 'browser_demo') {
    return localApi(url, options);
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showView(name) {
  if (name === 'workspace' && !state.user) {
    showToast('Silakan masuk untuk membuka Research Workspace.');
    name = 'login';
  }
  if (!els.views[name]) return;
  Object.entries(els.views).forEach(([key, el]) => {
    el.classList.toggle('active', key === name);
  });
  els.navLinks.forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === name);
  });
  if (name === 'workspace' && state.user) refreshWorkspace();
  if (name === 'pricing') renderPricingState();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAuthNav() {
  if (state.user) {
    els.navGuest.hidden = true;
    els.navUser.hidden = false;
    els.navCredits.textContent = `${state.user.credits_remaining} kredit`;
    els.navWorkspaceBtn.textContent = state.user.name.split(' ')[0];
  } else {
    els.navGuest.hidden = false;
    els.navUser.hidden = true;
  }
  renderPricingState();
}

function renderPricingState() {
  document.querySelectorAll('[data-plan-card]').forEach((card) => {
    const code = card.dataset.planCard;
    const btn = card.querySelector('[data-plan]');
    if (!btn) return;
    if (state.user && state.user.plan_code === code) {
      btn.textContent = 'Paket Aktif';
      btn.disabled = true;
    } else if (!state.user && code === 'free') {
      btn.textContent = 'Default';
      btn.disabled = false;
    } else {
      btn.textContent = 'Pilih paket';
      btn.disabled = false;
    }
  });
}

function renderHeroCollections() {
  const d = state.data;
  if (!d) return;
  els.heroCollections.innerHTML = d.books.map((b) => {
    const imported = d.records.filter((r) => r.book_id === b.book_id).length;
    const verified = d.records.filter(
      (r) => r.book_id === b.book_id && r.verification_status !== 'unverified' && r.verification_status !== 'sample_fixture'
    ).length;
    const vol = b.edition_information_visible_in_pdf?.title_page_volume_label_ar;
    return `
      <div class="collection-card" data-filter-book="${esc(b.book_id)}">
        <div class="collection-ar">${esc(b.canonical_title_ar)}</div>
        <div class="collection-en">${esc(b.title_latin)}</div>
        <div class="collection-meta">
          ${imported} sampel diimpor · ${verified} terverifikasi${vol ? ' · الجزء الأول' : ''}
        </div>
      </div>
    `;
  }).join('');

  els.heroCollections.querySelectorAll('.collection-card').forEach((card) => {
    card.addEventListener('click', () => {
      els.filterSource.value = 'all';
      els.searchInput.value = card.dataset.filterBook.replace(/_/g, ' ');
      renderBrowse();
      showView('browse');
    });
  });
}

function renderStats() {
  const d = state.data;
  if (!d) return;
  els.statManifest.textContent = Number(d.total_pdf_manifest_pages || 0).toLocaleString('id-ID');
  els.statRecords.textContent = d.records.length;
  els.statBooks.textContent = d.books.length;
  els.statOcr.textContent = d.full_ocr_completed ? 'Selesai' : 'Belum';
}

function statusBadge(r) {
  if (r.verification_status === 'verified_by_team') {
    return `<span class="badge badge-verified">✓ Verified (Data Isnad)</span>`;
  }
  if (r.verification_status === 'unverified') {
    const conf = r.ocr_confidence != null ? ` · conf ${r.ocr_confidence}` : '';
    return `<span class="badge badge-warn">UNVERIFIED OCR${esc(conf)}</span>`;
  }
  if (r.verification_status === 'needs_shamela_verification') {
    return `<span class="badge badge-accent">Perlu Cek Syamilah</span>`;
  }
  return `<span class="badge badge-neutral">${esc(r.verification_status)}</span>`;
}

function filteredRecords() {
  if (!state.data) return [];
  const q = els.searchInput.value.trim().toLowerCase();
  const src = els.filterSource.value;
  return state.data.records.filter((r) => {
    if (src !== 'all' && r.source_type !== src) return false;
    if (!q) return true;
    const hay = [
      r.book_id,
      r.book_id?.replace(/_/g, ' '),
      r.book_title_latin,
      r.book_title_ar,
      r.locator,
      r.source_file,
      r.sha256,
      r.text_ar,
      r.text_id,
      r.verification_status,
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

function renderBrowse() {
  if (!state.data) return;
  const items = filteredRecords();
  els.resultMeta.textContent = `Menampilkan ${items.length} dari ${state.data.records.length} rekaman.`;
  if (!items.length) {
    els.recordsList.innerHTML = '<div class="detail-card">Tidak ada rekaman yang cocok dengan pencarian.</div>';
    return;
  }
  els.recordsList.innerHTML = items.map((r) => `
    <div class="record-card" data-id="${esc(r.id)}">
      <div class="badge-row">
        ${statusBadge(r)}
        <span class="badge badge-accent">${esc(r.source_type)}</span>
        <span class="badge badge-neutral">${esc(r.segmentation_status)}</span>
        ${state.bookmarks.has(r.id) ? '<span class="badge badge-accent">★ Tersimpan</span>' : ''}
        ${r.volume_warning ? `<span class="badge badge-warn">${esc(r.volume_warning)}</span>` : ''}
      </div>
      <strong>${esc(r.book_title_latin)}</strong>
      <div class="meta-line">${esc(r.locator)} · <code>${esc(r.source_file)}</code></div>
      <div class="arabic-preview">${esc(r.text_ar)}</div>
    </div>
  `).join('');

  els.recordsList.querySelectorAll('.record-card').forEach((card) => {
    card.addEventListener('click', () => openDetail(card.dataset.id));
  });
}

function openDetail(id) {
  const r = state.data.records.find((x) => x.id === id);
  if (!r) return;
  state.selectedId = id;
  const isSaved = state.bookmarks.has(id);
  els.detailContent.innerHTML = `
    <div class="badge-row">
      ${statusBadge(r)}
      <span class="badge badge-accent">${esc(r.source_type)}</span>
      <span class="badge badge-neutral">${esc(r.segmentation_status)}</span>
      ${r.volume_warning ? `<span class="badge badge-warn">Label judul: ${esc(r.volume_warning)}</span>` : ''}
    </div>
    <h2 style="margin:6px 0 4px">${esc(r.book_title_latin)}</h2>
    <div class="collection-ar" style="margin-bottom:12px">${esc(r.book_title_ar)}</div>
    <div class="detail-actions">
      <button class="btn-outline" id="detail-bookmark-btn">${isSaved ? '★ Hapus Bookmark' : '☆ Simpan Bookmark'}</button>
      <button class="btn-primary" id="detail-note-btn">Catat di Workspace</button>
    </div>
    <p class="callout">${esc(r.notes)}</p>
    <div class="arabic-full">${esc(r.text_ar)}</div>
    ${r.text_id ? `<div style="background:var(--surface-soft);border:1px solid var(--border);border-radius:10px;padding:16px 18px;margin:0 0 16px"><div class="eyebrow" style="margin-bottom:6px">TERJEMAHAN INDONESIA (SUMBER DATASET)</div><p style="margin:0;color:var(--ink-secondary);line-height:1.7">${esc(r.text_id)}</p></div>` : ''}
    ${Array.isArray(r.grades) && r.grades.length ? `<div style="margin:0 0 16px"><div class="eyebrow" style="margin-bottom:8px">PENILAIAN ULAMA (DARI DATASET)</div><div class="badge-row">${r.grades.map((g) => `<span class="badge badge-accent">${esc(g.name)}: ${esc(g.grade)}</span>`).join('')}</div></div>` : ''}
    <table class="kv-table">
      <tr><th>Locator</th><td>${esc(r.locator)}</td></tr>
      <tr><th>File Sumber</th><td class="mono">${esc(r.source_file)}</td></tr>
      <tr><th>SHA-256</th><td class="mono">${esc(r.sha256)}</td></tr>
      <tr><th>Jumlah Kata</th><td>${esc(r.word_count ?? '-')}</td></tr>
      <tr><th>Status Verifikasi</th><td>${esc(r.verification_status)}</td></tr>
      <tr><th>Status Segmentasi</th><td>${esc(r.segmentation_status)}</td></tr>
    </table>
    <details style="margin-top:16px">
      <summary style="cursor:pointer;font-weight:600;font-size:0.9rem">Lihat Payload JSON Asli</summary>
      <pre class="raw-json">${esc(JSON.stringify(r.raw_record, null, 2))}</pre>
    </details>
  `;

  document.getElementById('detail-bookmark-btn').addEventListener('click', () => toggleBookmark(id));
  document.getElementById('detail-note-btn').addEventListener('click', () => {
    if (!state.user) {
      showToast('Silakan masuk terlebih dahulu untuk menyimpan catatan.');
      return showView('login');
    }
    resetNoteForm();
    els.noteRecordId.value = id;
    els.noteTitle.value = `Catatan: ${r.book_title_latin} (${r.locator})`;
    els.noteContent.value = `Sumber: ${r.source_file}\nLocator: ${r.locator}\nSHA-256: ${r.sha256}\nStatus: ${r.verification_status}\n\nCatatan verifikasi:\n- `;
    showView('workspace');
  });

  showView('detail');
}

async function toggleBookmark(recordId) {
  if (!state.user) {
    showToast('Silakan masuk terlebih dahulu untuk menyimpan bookmark.');
    return showView('login');
  }
  try {
    const res = await api('/api/bookmarks/toggle', {
      method: 'POST',
      body: JSON.stringify({ record_id: recordId }),
    });
    state.bookmarks = new Set(res.record_ids);
    showToast(res.saved ? 'Disimpan ke Bookmark.' : 'Dihapus dari Bookmark.');
    if (state.selectedId === recordId) openDetail(recordId);
    renderBrowse();
    if (els.views.workspace.classList.contains('active')) renderBookmarks();
  } catch (err) {
    showToast(err.message);
  }
}

function resetNoteForm() {
  els.noteId.value = '';
  els.noteRecordId.value = '';
  els.noteTitle.value = '';
  els.noteContent.value = '';
  els.noteFormTitle.textContent = 'Tulis Catatan / Draf Riset';
  els.noteCancelBtn.hidden = true;
}

function renderNotes() {
  if (!state.notes.length) {
    els.notesList.innerHTML = '<p class="meta-line">Belum ada catatan. Mulai tulis catatan riset di atas.</p>';
    return;
  }
  els.notesList.innerHTML = state.notes.map((n) => `
    <div class="note-item">
      <div class="note-item-head">
        <div>
          <strong>${esc(n.title)}</strong>
          <div class="meta-line">${new Date(n.updated_at).toLocaleString('id-ID')}</div>
        </div>
        <div class="note-item-actions">
          <button class="text-link" data-edit-note="${n.id}">Edit</button>
          <button class="text-link" data-del-note="${n.id}">Hapus</button>
        </div>
      </div>
      <div class="note-content">${esc(n.content)}</div>
    </div>
  `).join('');

  els.notesList.querySelectorAll('[data-edit-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const note = state.notes.find((x) => x.id === Number(btn.dataset.editNote));
      if (!note) return;
      els.noteId.value = note.id;
      els.noteRecordId.value = note.record_id || '';
      els.noteTitle.value = note.title;
      els.noteContent.value = note.content;
      els.noteFormTitle.textContent = 'Edit Catatan';
      els.noteCancelBtn.hidden = false;
      els.noteTitle.focus();
    });
  });

  els.notesList.querySelectorAll('[data-del-note]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Hapus catatan ini?')) return;
      try {
        await api(`/api/notes/${btn.dataset.delNote}`, { method: 'DELETE' });
        showToast('Catatan dihapus.');
        refreshWorkspace();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderBookmarks() {
  if (!state.bookmarks.size) {
    els.bookmarksList.innerHTML = '<p class="meta-line">Belum ada bookmark.</p>';
    return;
  }
  els.bookmarksList.innerHTML = [...state.bookmarks].map((id) => {
    const r = state.data?.records.find((x) => x.id === id);
    return `
      <div class="mini-item">
        <button class="text-link" style="color:var(--ink);font-weight:600" data-open-bm="${esc(id)}">
          ${esc(r ? r.book_title_latin : id)}
        </button>
        <div class="meta-line">${esc(r ? r.locator : '')}</div>
      </div>
    `;
  }).join('');
  els.bookmarksList.querySelectorAll('[data-open-bm]').forEach((btn) => {
    btn.addEventListener('click', () => openDetail(btn.dataset.openBm));
  });
}

function renderCreditLogs() {
  if (!state.creditLogs.length) {
    els.creditLogs.innerHTML = '<p class="meta-line">Belum ada riwayat kredit.</p>';
    return;
  }
  els.creditLogs.innerHTML = state.creditLogs.slice(0, 8).map((l) => `
    <div class="mini-item">
      <div style="display:flex;justify-content:space-between;gap:8px">
        <strong>${esc(l.action)}</strong>
        <span style="color:${l.credits_delta < 0 ? 'var(--warn-text)' : 'var(--accent)'};font-weight:600">
          ${l.credits_delta > 0 ? '+' : ''}${l.credits_delta}
        </span>
      </div>
      <div class="meta-line">Saldo: ${l.balance_after} · ${esc(l.note || '')}</div>
    </div>
  `).join('');
}

async function refreshWorkspace() {
  if (!state.user) return;
  try {
    const [me, bm, notes, logs] = await Promise.all([
      api('/api/auth/me'),
      api('/api/bookmarks'),
      api('/api/notes'),
      api('/api/credits/logs'),
    ]);
    state.user = me.user;
    state.bookmarks = new Set((bm.bookmarks || []).map((b) => b.record_id));
    state.notes = notes.notes || [];
    state.creditLogs = logs.logs || [];
    renderAuthNav();
    const modeLabel = state.backendMode === 'local_api' ? 'SQLite Lokal' : 'Browser Demo (localStorage)';
    els.wsGreeting.textContent = `Halo, ${state.user.name}`;
    els.wsMeta.textContent = `${state.user.email} · Paket ${state.user.plan_name} · Sisa ${state.user.credits_remaining} kredit · ${modeLabel}`;
    renderNotes();
    renderBookmarks();
    renderCreditLogs();
    renderBrowse();
  } catch (err) {
    showToast(err.message);
  }
}

async function loadSession() {
  try {
    const me = await api('/api/auth/me');
    state.user = me.authenticated ? me.user : null;
    if (state.user) {
      const bm = await api('/api/bookmarks');
      state.bookmarks = new Set((bm.bookmarks || []).map((b) => b.record_id));
    } else {
      state.bookmarks = new Set();
    }
    renderAuthNav();
  } catch {
    state.user = null;
    renderAuthNav();
  }
}

async function loadWebData() {
  const candidates = ['./data/web_data.json', '/data/output/web_data.json'];
  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {}
  }
  throw new Error('web_data.json tidak ditemukan');
}

function wireEvents() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const target = el.dataset.nav;
      if (target === 'browse') renderBrowse();
      showView(target);
    });
  });

  document.querySelectorAll('[data-scroll]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const sectionId = el.dataset.scroll;
      if (!els.views.landing.classList.contains('active')) {
        Object.entries(els.views).forEach(([k, v]) => v.classList.toggle('active', k === 'landing'));
        els.navLinks.forEach((link) => link.classList.remove('active'));
      }
      requestAnimationFrame(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      });
    });
  });

  els.registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.registerNotice.hidden = true;
    const fd = new FormData(els.registerForm);
    try {
      const res = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: fd.get('name'),
          email: fd.get('email'),
          password: fd.get('password'),
        }),
      });
      state.user = res.user;
      els.registerForm.reset();
      renderAuthNav();
      showToast(`Akun dibuat! Selamat datang, ${state.user.name}.`);
      showView('workspace');
    } catch (err) {
      els.registerNotice.textContent = err.message;
      els.registerNotice.hidden = false;
    }
  });

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginNotice.hidden = true;
    const fd = new FormData(els.loginForm);
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: fd.get('email'),
          password: fd.get('password'),
        }),
      });
      state.user = res.user;
      els.loginForm.reset();
      renderAuthNav();
      showToast(`Berhasil masuk sebagai ${state.user.name}.`);
      showView('workspace');
    } catch (err) {
      els.loginNotice.textContent = err.message;
      els.loginNotice.hidden = false;
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.bookmarks = new Set();
    state.notes = [];
    state.creditLogs = [];
    renderAuthNav();
    showToast('Anda telah keluar.');
    showView('landing');
  });

  els.forgotLink.addEventListener('click', async () => {
    const email = els.loginForm.email.value.trim();
    try {
      const res = await api('/api/auth/forgot', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      els.loginNotice.textContent = res.message;
      els.loginNotice.hidden = false;
    } catch (err) {
      showToast(err.message);
    }
  });

  const handleGoogle = async () => {
    try {
      await api('/api/auth/google');
    } catch (err) {
      showToast(err.message);
    }
  };
  els.googleLoginBtn.addEventListener('click', handleGoogle);
  els.googleRegisterBtn.addEventListener('click', handleGoogle);

  document.querySelectorAll('[data-plan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state.user) {
        showToast('Silakan masuk atau daftar terlebih dahulu untuk memilih paket.');
        return showView('register');
      }
      try {
        const res = await api('/api/billing/select-plan', {
          method: 'POST',
          body: JSON.stringify({ plan_code: btn.dataset.plan }),
        });
        state.user = res.user;
        renderAuthNav();
        showToast(res.message);
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  els.noteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = els.noteId.value;
    const payload = {
      title: els.noteTitle.value.trim(),
      content: els.noteContent.value.trim(),
      record_id: els.noteRecordId.value || null,
    };
    try {
      if (id) {
        await api(`/api/notes/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('Catatan diperbarui.');
      } else {
        await api('/api/notes', { method: 'POST', body: JSON.stringify(payload) });
        showToast('Catatan disimpan.');
      }
      resetNoteForm();
      refreshWorkspace();
    } catch (err) {
      showToast(err.message);
    }
  });
  els.noteCancelBtn.addEventListener('click', resetNoteForm);

  els.testCredit1.addEventListener('click', async () => {
    try {
      const res = await api('/api/credits/consume', {
        method: 'POST',
        body: JSON.stringify({ action: 'penjelasan_singkat', idempotency_key: `ui-${Date.now()}` }),
      });
      state.user = res.user;
      renderAuthNav();
      showToast(`Kredit terpakai: -${res.cost}. Sisa ${state.user.credits_remaining} kredit.`);
      refreshWorkspace();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.exportMdBtn.addEventListener('click', () => {
    const md = [
      `# Catatan Riset ISNAD — ${state.user?.name || ''}`,
      `Diekspor: ${new Date().toISOString()}`,
      '',
      ...state.notes.map((n) => `## ${n.title}\n\n${n.content}\n\n---\n`),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'isnad-catatan-riset.md';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Catatan diekspor ke isnad-catatan-riset.md');
  });

  els.printPdfBtn.addEventListener('click', () => window.print());

  els.themeToggle.addEventListener('click', () => {
    const html = document.documentElement;
    const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    localStorage.setItem('isnad-theme', next);
  });
  const savedTheme = localStorage.getItem('isnad-theme');
  if (savedTheme === 'dark' || savedTheme === 'light') {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }

  els.openLocalInfo.addEventListener('click', () => { els.localModal.hidden = false; });
  els.closeLocalModal.addEventListener('click', () => { els.localModal.hidden = true; });
  els.localModal.addEventListener('click', (e) => {
    if (e.target === els.localModal) els.localModal.hidden = true;
  });

  els.searchInput.addEventListener('input', renderBrowse);
  els.filterSource.addEventListener('change', renderBrowse);
}

async function init() {
  wireEvents();
  await detectBackend();
  try {
    state.data = await loadWebData();
    renderHeroCollections();
    renderStats();
    renderBrowse();
  } catch (err) {
    els.resultMeta.textContent = `Gagal memuat web_data.json (${err.message}). Jalankan "python3 run.py build-public".`;
  }
  await loadSession();
}

init();
