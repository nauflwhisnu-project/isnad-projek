const PLANS = {
  free: { code: 'free', name: 'Free', label: 'SELAMANYA', price: 'Rp0', credits: 5, duration_days: 0, desc: '5 kredit AI per hari' },
  weekly: { code: 'weekly', name: 'Isnad Weekly', label: '7 HARI', price: 'Rp10.000', credits: 100, duration_days: 7, desc: '100 kredit AI selama 7 hari' },
  monthly: { code: 'monthly', name: 'Isnad Monthly', label: '30 HARI', price: 'Rp75.000', credits: 800, duration_days: 30, desc: '800 kredit AI selama 30 hari', featured: true },
  annual: { code: 'annual', name: 'Isnad Annual', label: '365 HARI', price: 'Rp715.000', credits: 10000, duration_days: 365, desc: '10.000 kredit AI selama 365 hari' },
};

const CREDIT_COSTS = {
  penjelasan_singkat: 1,
  terjemahan_ai: 1,
  analisis_mendalam: 3,
  ringkasan_riset: 3,
  dokumen_panjang: 10,
};

const LS_KEY = 'isnad_static_store_v1';
const LS_META_KEY = 'isnad_ui_meta_v1';
const LS_MANUAL_KEY = 'isnad_manual_hadiths_v1';
const LS_RIJAL_KEY = 'isnad_verified_rijal_v1';

function readVerifiedRijal() {
  try {
    const raw = localStorage.getItem(LS_RIJAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function writeVerifiedRijal(map) {
  localStorage.setItem(LS_RIJAL_KEY, JSON.stringify(map));
}

function readManualHadiths() {
  try {
    const raw = localStorage.getItem(LS_MANUAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function writeManualHadiths(list) {
  localStorage.setItem(LS_MANUAL_KEY, JSON.stringify(list));
}

const state = {
  data: null,
  user: null,
  backendMode: 'local_api',
  bookmarks: new Set(),
  notes: [],
  creditLogs: [],
  narrators: [],
  hadithChains: {},
  selectedChainIdx: 0,
  sanadViewMode: 'graph',
  sanadZoom: 1,
  sanadPan: { x: 0, y: 0 },
  selectedId: null,
  selectedNarrator: null,
  toastTimer: null,
};

function $(id) { return document.getElementById(id); }

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function normalizeArabic(text) {
  return String(text || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

function showToast(msg) {
  clearTimeout(state.toastTimer);
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  state.toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

/* ---------- UI metadata (search history, collections, institution) ---------- */
function readMeta() {
  try {
    const raw = localStorage.getItem(LS_META_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { searchHistory: [], collections: [], institution: '', payments: [] };
}

function writeMeta(meta) {
  localStorage.setItem(LS_META_KEY, JSON.stringify(meta));
}

/* ---------- Browser localStorage fallback for static hosting ---------- */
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

  if (url === '/api/auth/google') throw new Error('Login Google memerlukan OAuth backend. Gunakan email & kata sandi.');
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
      id: Date.now(), name, email, password_hash: await hashPw(password),
      plan_code: 'free', credits_remaining: 5, credits_total: 5, created_at: new Date().toISOString(),
    };
    store.users.push(user);
    store.currentUserId = user.id;
    store.creditLogs[user.id] = [{
      id: 1, action: 'signup_bonus', credits_delta: 5, balance_after: 5,
      note: 'Kredit awal paket Free', created_at: user.created_at,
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
    return { ok: true, message: 'Mode statis menyimpan akun di browser (localStorage). Tidak ada email SMTP yang dikirim.' };
  }
  if (!currentUser) throw new Error('Silakan masuk terlebih dahulu.');

  const uid = currentUser.id;
  if (url === '/api/billing/select-plan' && method === 'POST') {
    const plan = PLANS[body.plan_code];
    if (!plan) throw new Error('Paket tidak dikenali.');
    currentUser.plan_code = plan.code;
    currentUser.credits_remaining = plan.credits;
    currentUser.credits_total = plan.credits;
    currentUser.plan_expires_at = plan.duration_days > 0 ? new Date(Date.now() + plan.duration_days * 86400000).toISOString() : null;
    store.creditLogs[uid] = store.creditLogs[uid] || [];
    store.creditLogs[uid].unshift({
      id: Date.now(), action: `plan:${plan.code}`, credits_delta: plan.credits, balance_after: plan.credits,
      note: `Aktivasi simulasi paket ${plan.name}`, created_at: new Date().toISOString(),
    });
    writeStore(store);
    return { user: publicLocalUser(currentUser), message: `Paket ${plan.name} aktif (simulasi lokal).` };
  }
  if (url === '/api/bookmarks' && method === 'GET') {
    return { bookmarks: (store.bookmarks[uid] || []).map((record_id) => ({ record_id })) };
  }
  if (url === '/api/bookmarks/toggle' && method === 'POST') {
    store.bookmarks[uid] = store.bookmarks[uid] || [];
    const idx = store.bookmarks[uid].indexOf(body.record_id);
    const saved = idx < 0;
    if (saved) store.bookmarks[uid].unshift(body.record_id);
    else store.bookmarks[uid].splice(idx, 1);
    writeStore(store);
    return { saved, record_ids: store.bookmarks[uid] };
  }
  if (url === '/api/notes' && method === 'GET') return { notes: store.notes[uid] || [] };
  if (url === '/api/notes' && method === 'POST') {
    store.notes[uid] = store.notes[uid] || [];
    const now = new Date().toISOString();
    const note = {
      id: store.nextNoteId++, title: String(body.title || '').trim() || 'Proyek Tanpa Judul',
      content: String(body.content || '').trim(), record_id: body.record_id || null, created_at: now, updated_at: now,
    };
    store.notes[uid].unshift(note);
    writeStore(store);
    return { note };
  }
  const m = url.match(/^\/api\/notes\/(\d+)$/);
  if (m) {
    const nid = Number(m[1]);
    store.notes[uid] = store.notes[uid] || [];
    const idx = store.notes[uid].findIndex((n) => n.id === nid);
    if (method === 'PUT' && idx >= 0) {
      store.notes[uid][idx] = {
        ...store.notes[uid][idx], title: String(body.title || '').trim() || 'Proyek Tanpa Judul',
        content: String(body.content || '').trim(), updated_at: new Date().toISOString(),
      };
      writeStore(store);
      return { note: store.notes[uid][idx] };
    }
    if (method === 'DELETE' && idx >= 0) {
      store.notes[uid].splice(idx, 1);
      writeStore(store);
      return { ok: true };
    }
    throw new Error('Dokumen tidak ditemukan.');
  }
  if (url === '/api/credits/logs' && method === 'GET') return { logs: store.creditLogs[uid] || [] };
  if (url === '/api/credits/consume' && method === 'POST') {
    const cost = CREDIT_COSTS[body.action];
    if (!cost) throw new Error('Jenis tindakan kredit tidak dikenal.');
    store.creditLogs[uid] = store.creditLogs[uid] || [];
    if (body.idempotency_key && store.creditLogs[uid].some((l) => l.idempotency_key === body.idempotency_key)) {
      return { user: publicLocalUser(currentUser), idempotent_replay: true };
    }
    if (currentUser.credits_remaining < cost) throw new Error(`Kredit tidak cukup (butuh ${cost}, sisa ${currentUser.credits_remaining}).`);
    currentUser.credits_remaining -= cost;
    store.creditLogs[uid].unshift({
      id: Date.now(), action: body.action, credits_delta: -cost, balance_after: currentUser.credits_remaining,
      idempotency_key: body.idempotency_key, note: 'Pemakaian kredit (idempoten)', created_at: new Date().toISOString(),
    });
    writeStore(store);
    return { user: publicLocalUser(currentUser), cost, idempotent_replay: false };
  }
  throw new Error('Endpoint tidak tersedia.');
}

async function detectBackend() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (res.ok && (await res.json())?.ok) {
      state.backendMode = 'local_api';
      return;
    }
  } catch {}
  state.backendMode = 'browser_demo';
}

async function api(url, options = {}) {
  if (state.backendMode === 'browser_demo') return localApi(url, options);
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

/* ---------- Shell Switching ---------- */
function showPublicView(name) {
  $('public-header').hidden = false;
  $('public-shell').hidden = false;
  $('site-footer').hidden = false;
  $('dash-shell').hidden = true;
  document.querySelectorAll('#public-shell .view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.nav-center .nav-link').forEach((l) => l.classList.toggle('active', l.dataset.nav === name));
  if (name === 'pricing') renderPricingGrids();
  const dashMain = document.querySelector('.dash-main');
  if (dashMain) dashMain.scrollTo({ top: 0, behavior: 'smooth' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showDashView(name) {
  $('public-header').hidden = true;
  $('public-shell').hidden = true;
  $('site-footer').hidden = true;
  $('dash-shell').hidden = false;
  $('dash-sidebar').classList.remove('open');

  document.querySelectorAll('.dash-view').forEach((v) => v.classList.toggle('active', v.id === `dash-${name}`));
  document.querySelectorAll('.sb-item').forEach((b) => b.classList.toggle('active', b.dataset.dash === name));

  if (name === 'dashboard') renderDashboardHome();
  if (name === 'search') renderSearchResults();
  if (name === 'sanad') renderSanadExplorer();
  if (name === 'rijal') renderRijalExplorer();
  if (name === 'workspace') renderWorkspaceProjects();
  if (name === 'saved') renderSavedPage();
  if (name === 'collections') renderCollectionsPage();
  if (name === 'documents') renderDocumentsPage();
  if (name === 'subscription') renderSubscriptionPage();
  if (name === 'settings') renderSettingsPage();
  if (name === 'install') renderInstallPage();
  const dashMain = document.querySelector('.dash-main');
  if (dashMain) dashMain.scrollTo({ top: 0, behavior: 'smooth' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- Render Helpers ---------- */
function statusBadge(r) {
  if (r.verification_status === 'verified_by_team') return `<span class="badge badge-verified">✓ Verified (Data Isnad)</span>`;
  if (r.verification_status === 'unverified') return `<span class="badge badge-warn">UNVERIFIED OCR${r.ocr_confidence != null ? ` · conf ${r.ocr_confidence}` : ''}</span>`;
  return `<span class="badge badge-neutral">${esc(r.verification_status)}</span>`;
}

function renderPricingCardsHtml() {
  return Object.values(PLANS).map((p) => {
    const active = state.user ? state.user.plan_code === p.code : p.code === 'free';
    const btnCls = p.featured ? 'btn-primary btn-block' : 'btn-outline btn-block';
    return `
      <article class="price-card ${p.featured ? 'price-card-featured' : ''}">
        <span class="price-duration">${p.label}</span>
        <h3>${p.name}</h3>
        <div class="price-amount">${p.price}</div>
        <ul class="price-features">
          <li>${p.desc}</li>
          <li>Pencarian &amp; baca hadis tanpa batas kredit</li>
          <li>Workspace riset &amp; ekspor</li>
        </ul>
        <button class="${btnCls}" data-plan="${p.code}" ${active ? 'disabled' : ''}>
          ${active ? 'Paket aktif' : 'Pilih paket'}
        </button>
      </article>
    `;
  }).join('');
}

function renderPricingGrids() {
  ['public-pricing-grid', 'dash-pricing-grid'].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.innerHTML = renderPricingCardsHtml();
    el.querySelectorAll('[data-plan]').forEach((btn) => {
      btn.addEventListener('click', () => handleSelectPlan(btn.dataset.plan));
    });
  });
}

async function handleSelectPlan(code) {
  if (!state.user) {
    showToast('Silakan masuk atau daftar terlebih dahulu untuk memilih paket.');
    return showPublicView('register');
  }
  try {
    const res = await api('/api/billing/select-plan', { method: 'POST', body: JSON.stringify({ plan_code: code }) });
    state.user = res.user;
    const meta = readMeta();
    const p = PLANS[code];
    meta.payments.unshift({
      ref: `ISNAD-${Date.now().toString(36).toUpperCase()}`,
      plan: p.code, price: p.price, status: 'active (simulasi)', at: new Date().toLocaleString('id-ID'),
    });
    writeMeta(meta);
    renderAuthUI();
    renderPricingGrids();
    renderSubscriptionPage();
    showToast(res.message);
  } catch (err) {
    showToast(err.message);
  }
}

function renderAuthUI() {
  if (state.user) {
    $('nav-guest').hidden = true;
    $('nav-user').hidden = false;
    $('nav-credits').textContent = `${state.user.credits_remaining} kredit`;
    $('sb-user-name').textContent = state.user.name;
    $('sb-user-email').textContent = state.user.email;
    $('sb-auth-action').textContent = '↪ Keluar';
  } else {
    $('nav-guest').hidden = false;
    $('nav-user').hidden = true;
    $('sb-user-name').textContent = 'Tamu Riset';
    $('sb-user-email').textContent = 'Belum masuk (mode baca)';
    $('sb-auth-action').textContent = '→ Masuk / Daftar';
  }
  renderPricingGrids();
}

function renderHeroCollections() {
  const d = state.data;
  if (!d) return;
  $('hero-collections').innerHTML = d.books.map((b) => {
    const total = d.records.filter((r) => r.book_id === b.book_id && r.source_type === 'verified_corpus').length;
    return `
      <div class="collection-card" data-jump-book="${esc(b.book_id)}">
        <div class="collection-ar">${esc(b.canonical_title_ar)}</div>
        <div class="collection-en">${esc(b.title_latin)}</div>
        <div class="collection-meta">${total} riwayat · ${total} terverifikasi</div>
      </div>
    `;
  }).join('');
  $('hero-collections').querySelectorAll('[data-jump-book]').forEach((card) => {
    card.addEventListener('click', () => {
      $('filter-book').value = card.dataset.jumpBook;
      $('filter-source').value = 'verified_corpus';
      showDashView('search');
    });
  });
}

/* ---------- Extract Full Sanad Chains (Nabi ﷺ → Sahabat → ... → Imam) ---------- */
function extractSanadNames(textAr) {
  const src = String(textAr || '');
  // Potong tepat di penyebutan Nabi ﷺ pertama supaya matan tidak ikut terbaca sebagai perawi
  const cutRe = /(?:رَسُولَ|رَسُولُ|رَسُولِ|النَّبِيَّ|النَّبِيُّ|النَّبِيِّ|رسول|النبي)/;
  const cutMatch = src.match(cutRe);
  const head = cutMatch ? src.slice(0, cutMatch.index) : src.slice(0, 700);

  // Split pada lafaz periwayatan dengan & tanpa harakat (aman terhadap perbedaan urutan Unicode)
  const words = head.split(/\s+/);
  const isTrigger = (w) => {
    const nw = normalizeArabic(w).replace(/[،,.:؛«»"()]/g, '');
    return ['حدثنا', 'حدثني', 'اخبرنا', 'اخبرني', 'انبانا', 'سمعت', 'سمع', 'عن'].includes(nw);
  };
  const isStop = (w) => {
    const nw = normalizeArabic(w).replace(/[،,.:؛«»"()]/g, '');
    return ['قال', 'قالت', 'يقول', 'يحدث', 'انه', 'انها', 'ان', 'رضي', 'في', 'علي', 'الي', 'قد', 'وكان', 'كان', 'ح', 'وهو', 'فانطلق'].includes(nw);
  };

  const names = [];
  for (let i = 0; i < words.length; i++) {
    if (!isTrigger(words[i])) continue;
    const collected = [];
    for (let j = i + 1; j < words.length && collected.length < 6; j++) {
      const raw = words[j];
      const hasPunctBreak = /^[،,.:؛«»"()]|[،,.:؛«»"()]$/.test(raw);
      const cleaned = raw.replace(/[،,.:؛«»"()]/g, '').trim();
      if (!cleaned) break;
      if (isTrigger(cleaned) || isStop(cleaned)) break;
      collected.push(cleaned);
      if (hasPunctBreak) break;
    }
    let name = collected.join(' ').replace(/[\u0640\-–—ـ]+$/g, '').trim();
    const n = normalizeArabic(name);
    if (!name || n.length < 3) continue;
    if (/(?:صلي الله|عليه وسلم|خطين|يمين|يسار|ام المؤمنين|المنبر|القران|الحديث|رسول|النبي)/.test(n)) continue;

    // Resolusi kata ganti "أَبِيهِ" (abīhi = ayahnya) merujuk pada perawi tepat sebelumnya
    let noteRole = null;
    if (n === 'ابيه' && names.length > 0) {
      const prev = names[names.length - 1];
      const prevNorm = normalizeArabic(prev.name_ar);
      if (/هشام/.test(prevNorm)) {
        name = 'عُرْوَةُ بْنُ الزُّبَيْرِ (أَبِيهِ)';
        noteRole = "Ayah dari Hisyam bin 'Urwah";
      } else {
        const afterBin = prev.name_ar.split(/\s+(?:بْنِ|بْنُ|بْنَ|بن)\s+(.+)/);
        if (afterBin[1]) {
          const fatherName = afterBin[1].trim();
          name = `${fatherName} (أَبِيهِ)`;
          noteRole = `Ayah dari ${prev.name_ar}`;
        } else {
          name = `أَبِيهِ (Ayah dari ${prev.name_ar})`;
          noteRole = `Merujuk ayah dari ${prev.name_ar}`;
        }
      }
    }

    const finalKey = normalizeArabic(name.replace(/\(أَبِيهِ\)/g, '').trim());
    if (names.every((x) => x.key !== finalKey)) {
      names.push({ key: finalKey, name_ar: name, noteRole });
    }
  }
  return names;
}

function buildNarratorIndex() {
  const map = new Map();
  const chains = {};
  const verified = (state.data?.records || []).filter((r) => r.source_type === 'verified_corpus');

  for (const r of verified) {
    const rawNames = extractSanadNames(r.text_ar);

    // Urutan kronologis dari paling awal: Nabi ﷺ -> Sahabat -> Tabi'in -> ... -> Imam (penyusun kitab)
    const compilerLabel = r.book_id === 'sahih_al_bukhari' ? 'الإمام البخاري (مصنف)' : 'الإمام ابن ماجه (مصنف)';
    const compilerKey = r.book_id === 'sahih_al_bukhari' ? '__compiler_bukhari__' : '__compiler_ibnmajah__';
    const fullChain = [
      { key: '__prophet__', name_ar: 'النبي ﷺ (رسول الله)', role: 'Sumber Riwayat (Nabi ﷺ)', isProphet: true },
      ...[...rawNames].reverse().map((x, idx, arr) => ({
        key: x.key,
        name_ar: x.name_ar,
        role: x.noteRole || (idx === 0 ? 'Sahabat / Tingkat Awal' : (idx === arr.length - 1 ? 'Guru Penyusun' : 'Perawi')),
      })),
      { key: compilerKey, name_ar: compilerLabel, role: 'Mukharrij (Penyusun Kitab)', isCompiler: true },
    ];
    chains[r.id] = fullChain;

    for (const node of fullChain) {
      if (node.isProphet || node.isCompiler) continue;
      if (!map.has(node.key)) {
        map.set(node.key, { key: node.key, name_ar: node.name_ar, count: 0, records: [] });
      }
      const entry = map.get(node.key);
      if (!entry.records.some((x) => x.id === r.id)) {
        entry.records.push({ id: r.id, title: r.book_title_latin, book_id: r.book_id, locator: r.locator });
        entry.count += 1;
      }
    }
  }
  state.narrators = [...map.values()].sort((a, b) => b.count - a.count || a.name_ar.localeCompare(b.name_ar));
  state.hadithChains = chains;
}

/* ---------- Dashboard Views ---------- */
function renderDashboardHome() {
  const records = state.data?.records || [];
  const bkCount = records.filter((r) => r.book_id === 'sahih_al_bukhari' && r.source_type === 'verified_corpus').length;
  const imCount = records.filter((r) => r.book_id === 'sunan_ibn_majah' && r.source_type === 'verified_corpus').length;
  $('kpi-bukhari').textContent = `${bkCount} riwayat · ${bkCount} terverifikasi`;
  $('kpi-ibnmajah').textContent = `${imCount} riwayat · ${imCount} terverifikasi`;

  const firstName = state.user ? state.user.name.split(' ')[0] : 'Peneliti';
  $('dash-greeting').textContent = `Selamat datang, ${firstName}`;

  const rem = state.user ? state.user.credits_remaining : 5;
  const tot = state.user ? state.user.credits_total : 5;
  $('kpi-credits-num').textContent = rem;
  $('kpi-credits-total').textContent = tot;
  $('kpi-credits-bar').style.width = `${Math.max(0, Math.min(100, (rem / Math.max(1, tot)) * 100))}%`;
  $('kpi-plan-desc').textContent = state.user
    ? `${state.user.plan_name} · ${state.backendMode === 'local_api' ? 'SQLite Lokal' : 'Browser Demo'}`
    : 'Free · Masuk untuk menyimpan progres';

  const projects = state.notes || [];
  $('dash-recent-projects').innerHTML = projects.length
    ? projects.slice(0, 4).map((n) => `
        <div class="dash-list-row">
          <span>📄 <strong>${esc(n.title)}</strong></span>
          <span class="meta-line" style="margin:0">${new Date(n.updated_at).toLocaleDateString('id-ID')}</span>
        </div>`).join('')
    : '<p class="meta-line">Belum ada proyek riset. Buat di Research Workspace.</p>';

  const hist = readMeta().searchHistory || [];
  $('dash-search-history').innerHTML = hist.length
    ? hist.slice(0, 5).map((h) => `
        <button class="dash-list-row" style="cursor:pointer;width:100%;text-align:left" data-rerun-q="${esc(h.q)}">
          <span>${esc(h.q || '(filter)')}</span>
          <span class="meta-line" style="margin:0">${h.count} hasil</span>
        </button>`).join('')
    : '<p class="meta-line">Belum ada riwayat pencarian.</p>';

  $('dash-search-history').querySelectorAll('[data-rerun-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('search-input').value = btn.dataset.rerunQ;
      showDashView('search');
    });
  });
}

function getFilteredRecords() {
  const records = state.data?.records || [];
  const qRaw = $('search-input').value.trim();
  const qNorm = normalizeArabic(qRaw);
  const book = $('filter-book').value;
  const src = $('filter-source').value;
  const narrator = normalizeArabic($('filter-narrator').value.trim());
  const numFilter = $('filter-number').value.trim();
  const sort = $('filter-sort').value;

  let items = records.filter((r) => {
    if (book !== 'all' && r.book_id !== book) return false;
    if (src !== 'all' && r.source_type !== src) return false;
    if (numFilter && String(r.raw_record?.hadith_number ?? '') !== numFilter && !r.book_title_latin.endsWith(`#${numFilter}`)) return false;
    if (narrator && !normalizeArabic(`${r.text_ar} ${r.text_id || ''}`).includes(narrator)) return false;
    if (!qNorm) return true;
    const hay = normalizeArabic(`${r.book_title_latin} ${r.book_title_ar} ${r.locator} ${r.text_ar} ${r.text_id || ''} ${r.sha256}`);
    return hay.includes(qNorm);
  });

  items = [...items].sort((a, b) => {
    const na = Number(a.raw_record?.hadith_number ?? 99999);
    const nb = Number(b.raw_record?.hadith_number ?? 99999);
    return sort === 'num_desc' ? nb - na : na - nb;
  });
  return items;
}

function highlightText(raw, query) {
  const safe = esc(raw);
  const q = String(query || '').trim();
  if (!q || q.length < 2) return safe;
  try {
    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${escapedQ})`, 'gi'), '<mark style="background:#fef08a;color:#111827;padding:0 2px;border-radius:3px">$1</mark>');
  } catch {
    return safe;
  }
}

function renderSearchResults(saveHistory = false) {
  const items = getFilteredRecords();
  const q = $('search-input').value.trim();
  if (saveHistory) {
    const meta = readMeta();
    meta.searchHistory.unshift({ q, count: items.length, at: new Date().toISOString() });
    meta.searchHistory = meta.searchHistory.slice(0, 12);
    writeMeta(meta);
  }
  $('result-meta').textContent = `Menampilkan ${items.length} dari ${(state.data?.records || []).length} rekaman lokal.`;
  if (!items.length) {
    $('records-list').innerHTML = '<div class="empty-state"><strong>Tidak ditemukan di korpus lokal</strong><p>Lihat hasil <strong>Syamilah Live</strong> di atas untuk pencarian seluruh kitab di Maktabah Syamilah.</p></div>';
    return;
  }
  $('records-list').innerHTML = items.map((r) => `
    <div class="record-card" data-id="${esc(r.id)}">
      <div class="badge-row">
        ${statusBadge(r)}
        <span class="badge badge-neutral">${esc(r.source_type)}</span>
        ${state.bookmarks.has(r.id) ? '<span class="badge badge-accent">★ Tersimpan</span>' : ''}
        ${r.volume_warning ? `<span class="badge badge-warn">${esc(r.volume_warning)}</span>` : ''}
      </div>
      <strong>${highlightText(r.book_title_latin, q)}</strong>
      <div class="meta-line">${esc(r.locator)}</div>
      <div class="arabic-preview">${highlightText(r.text_ar, q)}</div>
      ${r.text_id ? `<p class="meta-line" style="margin-top:8px;color:var(--ink-secondary);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${highlightText(r.text_id, q)}</p>` : ''}
    </div>
  `).join('');
  $('records-list').querySelectorAll('.record-card').forEach((card) => {
    card.addEventListener('click', () => openDetail(card.dataset.id));
  });
}

let currentShamelaMode = 'all';
let lastShamelaQuery = '';

async function searchShamelaLive(query, targetEl, mode = currentShamelaMode) {
  const q = String(query || '').trim();
  if (!q) {
    showToast('Ketik kata kunci (Indonesia atau Arab) untuk mencari di Maktabah Syamilah.');
    return;
  }
  currentShamelaMode = mode;
  lastShamelaQuery = q;
  const webUrl = `https://shamela.ws/search?q=${encodeURIComponent(q)}`;
  const modes = [
    ['all', 'Semua'],
    ['takhrij', 'Takhrij & Hadis'],
    ['syarah', 'Syarah'],
    ['rijal', 'Sanad & Rijal'],
    ['fiqh', 'Fiqh & Hukum'],
  ];
  const tabsHtml = `
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
      ${modes.map(([k, label]) => `
        <button type="button" class="badge ${mode === k ? 'badge-verified' : 'badge-neutral'}" style="cursor:pointer;padding:5px 11px;font-size:0.75rem" data-shamela-mode="${k}">${label}</button>
      `).join('')}
    </div>
  `;

  targetEl.hidden = false;
  targetEl.innerHTML = `${tabsHtml}<p class="meta-line" style="margin:0">⏳ Menghubungi <strong>mcp.shamela.ws</strong> untuk <code>${esc(q)}</code>...</p>`;

  if (state.backendMode !== 'local_api') {
    targetEl.innerHTML = `
      ${tabsHtml}
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <div>
          <p class="eyebrow" style="margin-bottom:4px">MAKTABAH SYAMILAH</p>
          <p class="meta-line" style="margin:0">Mode statis (GitHub Pages) tidak bisa memanggil proxy MCP langsung. Buka pencarian di situs resmi:</p>
        </div>
        <a class="btn-primary" href="${esc(webUrl)}" target="_blank" rel="noopener">Cari di shamela.ws ↗</a>
      </div>`;
    return;
  }

  try {
    const res = await api('/api/shamela/search', {
      method: 'POST',
      body: JSON.stringify({ query: q, mode }),
    });
    const rows = res.results || [];
    const mappingBadge = res.mapped_from_id
      ? `<span class="badge badge-accent" style="margin-left:6px">ID → AR: ${esc(res.arabic_query)}</span>`
      : '';

    const headerHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px">
          <span class="badge badge-verified">● Live · mcp.shamela.ws</span>
          ${mappingBadge}
          <strong style="font-size:0.88rem">${rows.length} sumber · ${esc(res.mode_label || mode)}</strong>
        </div>
        <button type="button" class="text-link" id="close-shamela-panel">Tutup ✕</button>
      </div>
      ${tabsHtml}
    `;

    if (!rows.length) {
      targetEl.innerHTML = `
        ${headerHtml}
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
          <p class="meta-line" style="margin:0">Tidak ada hasil untuk kategori ini dengan kata kunci <strong>${esc(res.arabic_query || q)}</strong>. Coba tab lain atau kata kunci Arab.</p>
          <a class="btn-outline" href="${esc(webUrl)}" target="_blank" rel="noopener">Coba di shamela.ws ↗</a>
        </div>`;
    } else {
      targetEl.innerHTML = `
        ${headerHtml}
        <div class="dash-list">
          ${rows.slice(0, 10).map((item) => `
            <div class="dash-card" style="padding:14px">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
                <div>
                  <strong>${esc(item.citation || item.title)}</strong>
                  ${item.author ? `<div class="meta-line">${esc(item.author)}</div>` : ''}
                </div>
                <button type="button" class="btn-primary" style="padding:6px 12px;font-size:0.76rem" data-open-shamela-book="${esc(item.book_id)}" data-open-shamela-page="${esc(item.page_id)}">Baca di ISNAD</button>
              </div>
              ${item.text ? `<div class="arabic-preview" style="margin-top:8px;max-height:4.6em">${esc(item.text)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      `;
    }

    targetEl.querySelector('#close-shamela-panel')?.addEventListener('click', () => { targetEl.hidden = true; });
    targetEl.querySelectorAll('[data-shamela-mode]').forEach((btn) => {
      btn.addEventListener('click', () => searchShamelaLive(lastShamelaQuery, targetEl, btn.dataset.shamelaMode));
    });
    targetEl.querySelectorAll('[data-open-shamela-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openShamelaReader(Number(btn.dataset.openShamelaBook), Number(btn.dataset.openShamelaPage));
      });
    });
  } catch (err) {
    targetEl.innerHTML = `
      ${tabsHtml}
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <p class="callout" style="margin:0;flex:1">${esc(err.message)}</p>
        <a class="btn-outline" href="${esc(webUrl)}" target="_blank" rel="noopener">Buka shamela.ws ↗</a>
      </div>`;
  }
}

let currentShamelaPage = null;

async function openShamelaReader(bookId, pageId) {
  const modal = $('shamela-reader-modal');
  modal.hidden = false;
  $('sr-title').textContent = 'Memuat halaman dari Maktabah Syamilah...';
  $('sr-body').textContent = '⏳ Mengambil teks lengkap...';
  $('sr-prev').disabled = true;
  $('sr-next').disabled = true;
  try {
    const res = await api('/api/shamela/open', {
      method: 'POST',
      body: JSON.stringify({ book_id: bookId, page_id: pageId }),
    });
    currentShamelaPage = res;
    $('sr-title').textContent = res.citation || `Kitab #${bookId}`;
    $('sr-body').textContent = res.text || '(Halaman kosong)';
    $('sr-source-link').href = res.url || `https://shamela.ws/book/${bookId}/${pageId}`;
    $('sr-prev').disabled = !res.previous_page_id;
    $('sr-next').disabled = !res.next_page_id;
  } catch (err) {
    $('sr-title').textContent = 'Gagal memuat halaman';
    $('sr-body').textContent = err.message;
  }
}

function openDetail(id) {
  const r = (state.data?.records || []).find((x) => x.id === id);
  if (!r) return;
  state.selectedId = id;
  const saved = state.bookmarks.has(id);
  $('detail-content').innerHTML = `
    <div class="badge-row">
      ${statusBadge(r)}
      <span class="badge badge-neutral">${esc(r.source_type)}</span>
      <span class="badge badge-neutral">${esc(r.segmentation_status)}</span>
      ${r.volume_warning ? `<span class="badge badge-warn">Label judul: ${esc(r.volume_warning)}</span>` : ''}
    </div>
    <h2 style="margin:6px 0 4px">${esc(r.book_title_latin)}</h2>
    <div class="collection-ar" style="margin-bottom:12px">${esc(r.book_title_ar)}</div>
    <div class="detail-actions">
      <button class="btn-outline" id="detail-bookmark-btn">${saved ? '★ Hapus Simpanan' : '☆ Simpan Hadis'}</button>
      <button class="btn-primary" id="detail-note-btn">Catat di Workspace</button>
      <button class="btn-outline" id="detail-shamela-btn">Cek di Maktabah Syamilah ↗</button>
      ${String(r.id).startsWith('manual:') ? `<button class="btn-outline" id="detail-del-manual-btn">Hapus Hadis Manual</button>` : ''}
    </div>
    <div id="detail-shamela-panel" class="dash-card" hidden style="margin-bottom:14px"></div>
    <p class="callout">${esc(r.notes)}</p>
    <div class="arabic-full">${esc(r.text_ar)}</div>
    ${r.text_id ? `<div style="background:var(--surface-soft);border:1px solid var(--border);border-radius:10px;padding:16px 18px;margin:0 0 16px"><div class="eyebrow" style="margin-bottom:6px">TERJEMAHAN INDONESIA</div><p style="margin:0;color:var(--ink-secondary);line-height:1.7">${esc(r.text_id)}</p></div>` : ''}
    ${Array.isArray(r.grades) && r.grades.length ? `<div style="margin:0 0 16px"><div class="eyebrow" style="margin-bottom:8px">PENILAIAN ULAMA</div><div class="badge-row">${r.grades.map((g) => `<span class="badge badge-accent">${esc(g.name)}: ${esc(g.grade)}</span>`).join('')}</div></div>` : ''}
    <table class="kv-table">
      <tr><th>Locator</th><td>${esc(r.locator)}</td></tr>
      <tr><th>Sumber</th><td class="mono">${esc(r.source_file)}</td></tr>
      <tr><th>SHA-256</th><td class="mono">${esc(r.sha256)}</td></tr>
      <tr><th>Status Verifikasi</th><td>${esc(r.verification_status)}</td></tr>
      <tr><th>Segmentasi Sanad</th><td>${esc(r.segmentation_status)}</td></tr>
    </table>
    <details style="margin-top:14px"><summary style="cursor:pointer;font-weight:600;font-size:0.88rem">Lihat Payload JSON Asli</summary><pre class="raw-json">${esc(JSON.stringify(r.raw_record, null, 2))}</pre></details>
  `;
  $('detail-bookmark-btn').addEventListener('click', () => toggleBookmark(id));
  $('detail-shamela-btn').addEventListener('click', () => {
    const cleanWords = normalizeArabic(r.text_ar || '').split(/\s+/).slice(-10).join(' ');
    const snippet = cleanWords || r.book_title_ar || '';
    searchShamelaLive(snippet, $('detail-shamela-panel'));
  });
  const delManualBtn = $('detail-del-manual-btn');
  if (delManualBtn) {
    delManualBtn.addEventListener('click', () => {
      if (!confirm('Hapus hadis manual ini?')) return;
      const next = readManualHadiths().filter((x) => x.id !== id);
      writeManualHadiths(next);
      state.data.records = state.data.records.filter((x) => x.id !== id);
      state.bookmarks.delete(id);
      buildNarratorIndex();
      renderHeroCollections();
      renderDashboardHome();
      showToast('Hadis manual dihapus.');
      showDashView('search');
    });
  }
  $('detail-note-btn').addEventListener('click', () => {
    if (!state.user) { showToast('Silakan masuk untuk mencatat di Research Workspace.'); return showPublicView('login'); }
    resetProjectForm();
    $('project-title').value = `Catatan: ${r.book_title_latin}`;
    $('project-topic').value = r.locator;
    $('project-content').value = `Sumber: ${r.source_file}\nLocator: ${r.locator}\nSHA-256: ${r.sha256}\nStatus: ${r.verification_status}\n\nTerjemahan:\n${r.text_id || '-'}\n\nCatatan penelitian:\n- `;
    showDashView('workspace');
  });
  showDashView('detail');
}

function renderSanadGraph(narrator) {
  const panel = $('sanad-graph-panel');
  const recs = narrator.records || [];
  if (state.selectedChainIdx >= recs.length) state.selectedChainIdx = 0;
  const activeRec = recs[state.selectedChainIdx];
  const chain = activeRec ? (state.hadithChains[activeRec.id] || []) : [];

  const chainTabs = recs.length > 1 ? `
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
      ${recs.map((rec, i) => `
        <button class="badge ${i === state.selectedChainIdx ? 'badge-verified' : 'badge-neutral'}" style="cursor:pointer" data-chain-idx="${i}">
          ${esc(rec.title)}
        </button>`).join('')}
    </div>
  ` : (activeRec ? `<div style="margin-bottom:10px"><span class="badge badge-verified">${esc(activeRec.title)}</span></div>` : '');

  const header = `
    <p style="margin:0 0 8px;font-size:0.86rem;color:var(--ink-secondary)"><strong>${narrator.count}</strong> riwayat melibatkan perawi ini. Menampilkan jalur lengkap dari <strong>النبي ﷺ</strong> hingga penyusun kitab.</p>
    ${chainTabs}
    <div class="sanad-toolbar">
      <div class="sanad-legend">
        <span><i class="leg-line"></i>Urutan sanad tercatat</span>
        <span><i class="leg-line green"></i>Sumber (Nabi ﷺ) &amp; Penyusun</span>
      </div>
      <div class="sanad-tools">
        <button id="sg-mode-graph" class="${state.sanadViewMode === 'graph' ? 'active' : ''}">Graf</button>
        <button id="sg-mode-list" class="${state.sanadViewMode === 'list' ? 'active' : ''}">Daftar</button>
        <button id="sg-zoom-in" title="Perbesar">+</button>
        <button id="sg-zoom-out" title="Perkecil">−</button>
        <button id="sg-reset" title="Reset tampilan">⤢</button>
      </div>
    </div>
  `;

  if (state.sanadViewMode === 'list') {
    panel.innerHTML = header + `
      <div class="dash-list">
        ${chain.map((node, i) => `
          <div class="dash-list-row" style="${node.key === narrator.key ? 'border-color:var(--accent);background:var(--accent-soft)' : ''}">
            <div>
              <strong>${i + 1}. ${esc(node.role)}</strong>
              <div class="meta-line">${node.key === narrator.key ? '← Perawi dipilih' : ''}</div>
            </div>
            <span class="collection-ar" style="font-size:1.25rem">${esc(node.name_ar)}</span>
          </div>`).join('')}
        ${activeRec ? `<button class="btn-outline" data-open-rec="${esc(activeRec.id)}">Buka detail hadis ${esc(activeRec.title)} →</button>` : ''}
      </div>
    `;
  } else {
    const W = 720;
    const nw = 320, nh = 56, gapY = 30;
    const H = Math.max(420, chain.length * (nh + gapY) + 40);
    const cx = W / 2;

    const nodes = chain.map((node, i) => ({
      ...node,
      x: cx,
      y: 48 + i * (nh + gapY),
    }));

    const edgesSvg = nodes.slice(0, -1).map((n, i) => {
      const next = nodes[i + 1];
      return `<line x1="${n.x}" y1="${n.y + nh / 2}" x2="${next.x}" y2="${next.y - nh / 2}" stroke="${n.isProphet ? '#15803d' : '#9f8155'}" stroke-width="2" marker-end="url(#arrow-gold)" />`;
    }).join('');

    const nodesSvg = nodes.map((n) => {
      const isSelected = n.key === narrator.key;
      const fill = n.isProphet ? '#e8f5ee' : (n.isCompiler ? '#eef2ff' : (isSelected ? '#f2ece2' : '#faf7f2'));
      const stroke = n.isProphet ? '#15803d' : (n.isCompiler ? '#3730a3' : (isSelected ? '#9f8155' : '#d6cec0'));
      const sw = (isSelected || n.isProphet) ? 2.2 : 1.3;
      const clickable = !n.isProphet && !n.isCompiler;
      return `
        <g class="${clickable ? 'graph-node' : ''}" ${clickable ? `data-pivot-key="${esc(n.key)}"` : ''} transform="translate(${n.x - nw / 2}, ${n.y - nh / 2})">
          <rect width="${nw}" height="${nh}" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />
          <foreignObject x="0" y="0" width="${nw}" height="${nh}">
            <div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:4px 14px;box-sizing:border-box;text-align:center;">
              <div style="font-family:Traditional Arabic,Geeza Pro,Amiri,serif;font-size:19px;line-height:1.25;color:#111827;direction:rtl;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(n.name_ar)}</div>
              <div style="font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;font-size:10.5px;line-height:1.2;color:#4b5563;margin-top:2px;">${esc(n.role)}${isSelected ? ' · DIPILIH' : ''}</div>
            </div>
          </foreignObject>
        </g>
      `;
    }).join('');

    panel.innerHTML = header + `
      <div class="sanad-graph-box" id="sanad-graph-box" style="height:480px">
        <svg viewBox="0 0 ${W} ${H}" id="sanad-svg">
          <defs>
            <marker id="arrow-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#9f8155" />
            </marker>
          </defs>
          <g id="sanad-viewport" transform="translate(${state.sanadPan.x}, ${state.sanadPan.y}) scale(${state.sanadZoom})">
            ${edgesSvg}
            ${nodesSvg}
          </g>
        </svg>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px">
        <p class="graph-hint" style="margin:0">Urutan atas ke bawah: <strong>النبي ﷺ → Sahabat → Tabi'in → Perawi → Penyusun</strong>. Seret untuk geser · gulir untuk zoom · klik node perawi.</p>
        ${activeRec ? `<button class="btn-outline" style="padding:5px 10px;font-size:0.78rem" data-open-rec="${esc(activeRec.id)}">Buka detail hadis →</button>` : ''}
      </div>
    `;

    const vp = $('sanad-viewport');
    const applyTx = () => vp?.setAttribute('transform', `translate(${state.sanadPan.x}, ${state.sanadPan.y}) scale(${state.sanadZoom})`);
    const box = $('sanad-graph-box');
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.graph-node')) return;
      drag = { x: e.clientX - state.sanadPan.x, y: e.clientY - state.sanadPan.y };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      state.sanadPan.x = e.clientX - drag.x;
      state.sanadPan.y = e.clientY - drag.y;
      applyTx();
    });
    box.addEventListener('pointerup', () => { drag = null; });
    box.addEventListener('wheel', (e) => {
      e.preventDefault();
      state.sanadZoom = Math.max(0.5, Math.min(1.9, state.sanadZoom + (e.deltaY < 0 ? 0.1 : -0.1)));
      applyTx();
    }, { passive: false });

    panel.querySelectorAll('[data-pivot-key]').forEach((g) => {
      g.addEventListener('click', () => {
        state.selectedNarrator = g.dataset.pivotKey;
        state.selectedChainIdx = 0;
        state.sanadPan = { x: 0, y: 0 };
        state.sanadZoom = 1;
        renderSanadExplorer();
      });
    });
  }

  panel.querySelectorAll('[data-chain-idx]').forEach((b) => {
    b.addEventListener('click', () => {
      state.selectedChainIdx = Number(b.dataset.chainIdx);
      state.sanadPan = { x: 0, y: 0 };
      state.sanadZoom = 1;
      renderSanadGraph(narrator);
    });
  });

  $('sg-mode-graph').addEventListener('click', () => { state.sanadViewMode = 'graph'; renderSanadGraph(narrator); });
  $('sg-mode-list').addEventListener('click', () => { state.sanadViewMode = 'list'; renderSanadGraph(narrator); });
  $('sg-zoom-in').addEventListener('click', () => { state.sanadZoom = Math.min(1.9, state.sanadZoom + 0.15); renderSanadGraph(narrator); });
  $('sg-zoom-out').addEventListener('click', () => { state.sanadZoom = Math.max(0.5, state.sanadZoom - 0.15); renderSanadGraph(narrator); });
  $('sg-reset').addEventListener('click', () => { state.sanadZoom = 1; state.sanadPan = { x: 0, y: 0 }; renderSanadGraph(narrator); });
  panel.querySelectorAll('[data-open-rec]').forEach((b) => b.addEventListener('click', () => openDetail(b.dataset.openRec)));
}

function renderSanadExplorer() {
  const q = normalizeArabic($('sanad-filter').value.trim());
  const list = state.narrators.filter((n) => !q || n.key.includes(q));
  if (!state.selectedNarrator && list.length) {
    state.selectedNarrator = list[0].key;
  }
  $('sanad-narrator-list').innerHTML = list.map((n) => `
    <button class="narrator-item ${state.selectedNarrator === n.key ? 'active' : ''}" data-nkey="${esc(n.key)}">
      <span class="ar">${esc(n.name_ar)}</span>
      <span class="sub">${n.count} riwayat · ekstrak sanad</span>
    </button>
  `).join('') || '<p class="meta-line">Tidak ada perawi cocok.</p>';

  $('sanad-narrator-list').querySelectorAll('[data-nkey]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedNarrator = btn.dataset.nkey;
      state.selectedChainIdx = 0;
      state.sanadPan = { x: 0, y: 0 };
      state.sanadZoom = 1;
      renderSanadExplorer();
    });
  });

  const active = state.narrators.find((x) => x.key === state.selectedNarrator);
  if (active) renderSanadGraph(active);
}

function renderRijalExplorer() {
  const q = normalizeArabic($('rijal-filter').value.trim());
  const list = state.narrators.filter((n) => !q || n.key.includes(q));
  const verifiedMap = readVerifiedRijal();
  $('rijal-grid').innerHTML = list.map((n) => {
    const v = verifiedMap[n.key];
    return `
    <div class="dash-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:10px">
      <div style="cursor:pointer" data-rijal-key="${esc(n.key)}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
          ${v ? `<span class="badge badge-verified">✓ Terverifikasi</span>` : `<span class="badge badge-warn">Belum Diverifikasi</span>`}
          <span class="meta-line" style="margin:0">${n.count} hadis</span>
        </div>
        <div class="collection-ar" style="font-size:1.35rem">${esc(n.name_ar)}</div>
        <p class="meta-line" style="margin-top:8px">Tercatat dalam teks sanad (${n.records.map((x) => x.title).slice(0, 2).join(', ')})</p>
        ${v ? `<p class="meta-line" style="margin-top:6px;color:var(--ink)"><strong>${esc(v.status || 'Terverifikasi')}</strong>${v.source ? ` · ${esc(v.source)}` : ''}${v.verifier ? ` · oleh ${esc(v.verifier)}` : ''}</p>` : ''}
      </div>
      <div style="display:flex;gap:8px;padding-top:8px;border-top:1px solid var(--border-subtle)">
        <button type="button" class="${v ? 'btn-outline' : 'btn-primary'}" style="padding:5px 10px;font-size:0.74rem;flex:1" data-verify-rijal="${esc(n.key)}">
          ${v ? 'Ubah / Batal' : '✓ Verifikasi'}
        </button>
      </div>
    </div>
  `;
  }).join('') || '<p class="meta-line">Tidak ada perawi cocok.</p>';

  $('rijal-grid').querySelectorAll('[data-rijal-key]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedNarrator = el.dataset.rijalKey;
      state.selectedChainIdx = 0;
      showDashView('sanad');
    });
  });

  $('rijal-grid').querySelectorAll('[data-verify-rijal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.verifyRijal;
      const n = state.narrators.find((x) => x.key === key);
      const map = readVerifiedRijal();
      if (map[key]) {
        if (confirm(`Batalkan status terverifikasi untuk ${n ? n.name_ar : key}?`)) {
          delete map[key];
          writeVerifiedRijal(map);
          renderRijalExplorer();
          showToast('Status verifikasi perawi dibatalkan.');
        }
        return;
      }
      const status = prompt('Masukkan penilaian / status ulama (contoh: Tsiqah / Sahabi):', 'Tsiqah (cek Taqrib al-Tahdzib)');
      if (status === null) return;
      const source = prompt('Rujukan kitab / link shamela.ws:', 'Taqrib al-Tahdzib / Maktabah Syamilah') || '';
      const verifier = prompt('Diverifikasi oleh (Nama / NIM):', state.user ? state.user.name : '') || '';
      map[key] = {
        status: status.trim() || 'Terverifikasi',
        source: source.trim(),
        verifier: verifier.trim(),
        verified_at: new Date().toISOString(),
      };
      writeVerifiedRijal(map);
      renderRijalExplorer();
      showToast(`Perawi ditandai terverifikasi.`);
    });
  });
}

function resetProjectForm() {
  $('project-id').value = '';
  $('project-title').value = '';
  $('project-topic').value = '';
  $('project-content').value = '';
  $('project-guideline').value = '';
  $('project-form-label').textContent = 'PROYEK BARU';
  $('project-submit-btn').textContent = 'Buat proyek';
  $('project-cancel-btn').hidden = true;
}

function exportWordDoc(filename, title, htmlBody) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="font-family:Georgia,serif;line-height:1.6">${htmlBody}</body></html>`;
  const blob = new Blob([html], { type: 'application/msword;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`Diekspor ke ${filename}`);
}

function renderWorkspaceProjects() {
  const el = $('workspace-projects-list');
  if (!state.notes.length) {
    el.innerHTML = '<div class="empty-state"><strong>Belum ada proyek riset</strong><p>Buat proyek baru menggunakan formulir di sebelah kiri.</p></div>';
    return;
  }
  el.innerHTML = state.notes.map((n) => `
    <div class="dash-card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div>
          <h3 style="margin:0">${esc(n.title)}</h3>
          <div class="meta-line">${new Date(n.updated_at).toLocaleString('id-ID')}</div>
        </div>
        <div style="display:flex;gap:10px">
          <button class="text-link" data-edit-proj="${n.id}">Edit</button>
          <button class="text-link" data-del-proj="${n.id}">Hapus</button>
        </div>
      </div>
      <p class="note-content">${esc(n.content)}</p>
    </div>
  `).join('');

  el.querySelectorAll('[data-edit-proj]').forEach((b) => {
    b.addEventListener('click', () => {
      const n = state.notes.find((x) => x.id === Number(b.dataset.editProj));
      if (!n) return;
      $('project-id').value = n.id;
      $('project-title').value = n.title;
      $('project-content').value = n.content;
      $('project-form-label').textContent = 'EDIT PROYEK';
      $('project-submit-btn').textContent = 'Simpan perubahan';
      $('project-cancel-btn').hidden = false;
    });
  });
  el.querySelectorAll('[data-del-proj]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Hapus dokumen proyek ini?')) return;
      await api(`/api/notes/${b.dataset.delProj}`, { method: 'DELETE' });
      showToast('Proyek dihapus.');
      await refreshUserData();
      renderWorkspaceProjects();
    });
  });
}

function renderSavedPage() {
  const el = $('saved-list');
  if (!state.bookmarks.size) {
    el.innerHTML = '<div class="empty-state"><div class="empty-icon">📦</div><strong>Belum ada hadis tersimpan</strong><p>Gunakan tombol Simpan Hadis di halaman detail hadis.</p></div>';
    return;
  }
  el.innerHTML = [...state.bookmarks].map((id) => {
    const r = (state.data?.records || []).find((x) => x.id === id);
    if (!r) return '';
    return `
      <div class="record-card" data-open-saved="${esc(r.id)}">
        <div class="badge-row">${statusBadge(r)}<span class="badge badge-accent">★ Tersimpan</span></div>
        <strong>${esc(r.book_title_latin)}</strong>
        <div class="meta-line">${esc(r.locator)}</div>
        <div class="arabic-preview">${esc(r.text_ar)}</div>
      </div>
    `;
  }).join('');
  el.querySelectorAll('[data-open-saved]').forEach((c) => c.addEventListener('click', () => openDetail(c.dataset.openSaved)));
}

function renderCollectionsPage() {
  const meta = readMeta();
  const el = $('collections-list');
  if (!meta.collections.length) {
    el.innerHTML = '<div class="empty-state"><div class="empty-icon">📦</div><strong>Belum ada koleksi</strong><p>Buat koleksi bertema menggunakan formulir di kiri.</p></div>';
    return;
  }
  el.innerHTML = meta.collections.map((c, idx) => `
    <div class="dash-card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div>
          <h3 style="margin:0">📁 ${esc(c.title)}</h3>
          <div class="meta-line">${esc(c.theme || 'Umum')} · ${new Date(c.created_at).toLocaleDateString('id-ID')}</div>
        </div>
        <button class="text-link" data-del-col="${idx}">Hapus</button>
      </div>
      ${c.desc ? `<p class="meta-line" style="margin-top:8px">${esc(c.desc)}</p>` : ''}
    </div>
  `).join('');
  el.querySelectorAll('[data-del-col]').forEach((b) => {
    b.addEventListener('click', () => {
      const m = readMeta();
      m.collections.splice(Number(b.dataset.delCol), 1);
      writeMeta(m);
      renderCollectionsPage();
      showToast('Koleksi dihapus.');
    });
  });
}

function renderDocumentsPage() {
  const el = $('documents-list');
  if (!state.notes.length) {
    el.innerHTML = '<div class="empty-state"><strong>Belum ada dokumen</strong><p>Klik "Proyek baru" untuk membuat dokumen riset.</p></div>';
    return;
  }
  el.innerHTML = state.notes.map((n) => `
    <div class="dash-list-row">
      <div>
        <strong>${esc(n.title)}</strong>
        <div class="meta-line">${new Date(n.updated_at).toLocaleString('id-ID')}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn-outline" style="padding:6px 10px;font-size:0.78rem" data-doc-export="${n.id}">↓ DOCX</button>
        <button class="btn-outline" style="padding:6px 10px;font-size:0.78rem" onclick="window.print()">PDF</button>
        <button class="btn-outline" style="padding:6px 10px;font-size:0.78rem" data-doc-del="${n.id}">Hapus</button>
      </div>
    </div>
  `).join('');
  el.querySelectorAll('[data-doc-export]').forEach((b) => {
    b.addEventListener('click', () => {
      const n = state.notes.find((x) => x.id === Number(b.dataset.docExport));
      if (!n) return;
      exportWordDoc(`${n.title.replace(/[^\w-]+/g, '_')}.doc`, n.title, `<h1>${esc(n.title)}</h1><p>${esc(n.content).replace(/\n/g, '<br>')}</p>`);
    });
  });
  el.querySelectorAll('[data-doc-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      await api(`/api/notes/${b.dataset.docDel}`, { method: 'DELETE' });
      await refreshUserData();
      renderDocumentsPage();
      showToast('Dokumen dihapus.');
    });
  });
}

function renderSubscriptionPage() {
  const rem = state.user ? state.user.credits_remaining : 5;
  const tot = state.user ? state.user.credits_total : 5;
  $('sub-plan-name').textContent = state.user ? state.user.plan_name : 'Free';
  $('sub-credits-rem').textContent = rem;
  $('sub-credits-tot').textContent = tot;
  $('sub-credits-bar').style.width = `${Math.max(0, Math.min(100, (rem / Math.max(1, tot)) * 100))}%`;
  renderPricingGrids();

  $('credit-logs').innerHTML = state.creditLogs.length
    ? state.creditLogs.slice(0, 8).map((l) => `
        <div class="dash-list-row">
          <div><strong>${esc(l.action)}</strong><div class="meta-line">${esc(l.note || '')}</div></div>
          <strong style="color:${l.credits_delta < 0 ? 'var(--warn-text)' : 'var(--accent)'}">${l.credits_delta > 0 ? '+' : ''}${l.credits_delta}</strong>
        </div>`).join('')
    : '<p class="meta-line">Belum ada riwayat penggunaan kredit.</p>';

  const payments = readMeta().payments || [];
  $('payment-status-list').innerHTML = payments.length
    ? payments.slice(0, 8).map((p) => `
        <div class="dash-list-row">
          <div><strong class="mono">${esc(p.ref)}</strong><div class="meta-line">${esc(p.plan)} · ${esc(p.price)}</div></div>
          <span class="badge badge-verified">${esc(p.status)}</span>
        </div>`).join('')
    : '<p class="meta-line">Belum ada riwayat pembayaran.</p>';
}

function renderSettingsPage() {
  $('set-email').value = state.user ? state.user.email : '-';
  $('set-name').value = state.user ? state.user.name : '';
  $('set-institution').value = readMeta().institution || '';
  $('set-auth-method').textContent = state.backendMode === 'local_api' ? 'Email (SQLite Lokal)' : 'Browser Demo (localStorage)';
  $('set-theme-label').textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Mode gelap' : 'Mode terang';
}

function renderInstallPage() {
  const ua = navigator.userAgent;
  let dev = 'Desktop';
  if (/iPhone|iPad|iPod/i.test(ua)) dev = 'iPhone / iPad';
  else if (/Android/i.test(ua)) dev = 'Android';
  else if (/Mac/i.test(ua)) dev = 'Mac';
  else if (/Win/i.test(ua)) dev = 'Windows';
  else if (/Linux/i.test(ua)) dev = 'Linux';
  $('detected-device').textContent = `Perangkat terdeteksi: ${dev}`;
}

async function toggleBookmark(recordId) {
  if (!state.user) { showToast('Silakan masuk untuk menyimpan hadis.'); return showPublicView('login'); }
  try {
    const res = await api('/api/bookmarks/toggle', { method: 'POST', body: JSON.stringify({ record_id: recordId }) });
    state.bookmarks = new Set(res.record_ids);
    showToast(res.saved ? 'Hadis disimpan ke Tersimpan.' : 'Dihapus dari Tersimpan.');
    if (state.selectedId === recordId) openDetail(recordId);
    renderSearchResults();
  } catch (err) {
    showToast(err.message);
  }
}

async function refreshUserData() {
  try {
    const me = await api('/api/auth/me');
    state.user = me.authenticated ? me.user : null;
    if (state.user) {
      const [bm, notes, logs] = await Promise.all([
        api('/api/bookmarks'),
        api('/api/notes'),
        api('/api/credits/logs'),
      ]);
      state.bookmarks = new Set((bm.bookmarks || []).map((b) => b.record_id));
      state.notes = notes.notes || [];
      state.creditLogs = logs.logs || [];
    } else {
      state.bookmarks = new Set();
      state.notes = [];
      state.creditLogs = [];
    }
    renderAuthUI();
  } catch {
    state.user = null;
    renderAuthUI();
  }
}

async function loadWebData() {
  for (const url of ['./data/web_data.json', '/data/output/web_data.json']) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {}
  }
  throw new Error('web_data.json tidak ditemukan');
}

function toggleTheme() {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  html.classList.toggle('dark', next === 'dark');
  localStorage.setItem('isnad-theme', next);
  renderSettingsPage();
}

function wireEvents() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => { e.preventDefault(); showPublicView(el.dataset.nav); });
  });
  document.querySelectorAll('[data-dash]').forEach((el) => {
    el.addEventListener('click', (e) => { e.preventDefault(); showDashView(el.dataset.dash); });
  });
  document.querySelectorAll('[data-scroll]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      showPublicView('landing');
      requestAnimationFrame(() => document.getElementById(el.dataset.scroll)?.scrollIntoView({ behavior: 'smooth' }));
    });
  });
  document.querySelectorAll('[data-filter-kitab]').forEach((el) => {
    el.addEventListener('click', () => {
      $('filter-book').value = el.dataset.filterKitab;
      $('filter-source').value = 'verified_corpus';
      showDashView('search');
    });
  });

  $('theme-toggle').addEventListener('click', toggleTheme);
  $('dash-theme-toggle').addEventListener('click', toggleTheme);
  $('set-theme-btn').addEventListener('click', toggleTheme);
  $('sidebar-open').addEventListener('click', () => $('dash-sidebar').classList.add('open'));
  $('sidebar-close').addEventListener('click', () => $('dash-sidebar').classList.remove('open'));

  $('dash-quick-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('dash-top-search').value.trim();
    $('search-input').value = q;
    showDashView('search');
    renderSearchResults(true);
    if (q && state.backendMode === 'local_api') {
      searchShamelaLive(q, $('shamela-live-panel'));
    }
  });

  $('toggle-manual-hadith').addEventListener('click', () => {
    const f = $('manual-hadith-form');
    f.hidden = !f.hidden;
  });
  $('cancel-manual-hadith').addEventListener('click', () => {
    $('manual-hadith-form').reset();
    $('manual-hadith-form').hidden = true;
  });
  $('manual-hadith-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const bookId = $('mh-book').value;
    const isBukhari = bookId === 'sahih_al_bukhari';
    const num = $('mh-num').value.trim();
    const section = $('mh-section').value.trim() || '-';
    const gradeText = $('mh-grade').value.trim();
    const textAr = $('mh-ar').value.trim();
    const textId = $('mh-id').value.trim();
    const verifier = $('mh-verifier').value.trim() || (state.user ? state.user.name : 'Input Manual');
    const rec = {
      id: `manual:${bookId}:${num}:${Date.now()}`,
      source_type: 'verified_corpus',
      book_id: bookId,
      book_title_ar: isBukhari ? 'صحيح البخاري' : 'سنن ابن ماجه',
      book_title_latin: `${isBukhari ? 'Sahih al-Bukhari' : 'Sunan Ibn Majah'} #${num}`,
      volume_warning: null,
      locator: `Bab: ${section} · No. ${num} (Manual)`,
      source_file: `Input manual oleh ${verifier}`,
      sha256: 'manual-entry',
      text_ar: textAr,
      text_id: textId,
      grades: gradeText ? [{ name: verifier, grade: gradeText }] : [],
      ocr_confidence: null,
      word_count: textAr.split(/\s+/).filter(Boolean).length,
      verification_status: 'verified_by_team',
      segmentation_status: 'not_segmented',
      notes: `Ditambahkan secara manual oleh ${verifier}.`,
      raw_record: { hadith_number: Number(num) || num, verifier, section, gradeText, created_at: new Date().toISOString() },
    };
    const list = readManualHadiths();
    list.unshift(rec);
    writeManualHadiths(list);
    state.data.records.unshift(rec);
    buildNarratorIndex();
    renderHeroCollections();
    renderDashboardHome();
    renderSearchResults(false);
    e.target.reset();
    e.target.hidden = true;
    showToast(`Hadis ${rec.book_title_latin} berhasil ditambahkan!`);
  });

  $('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    renderSearchResults(true);
    const q = $('search-input').value.trim();
    if (q && state.backendMode === 'local_api') {
      searchShamelaLive(q, $('shamela-live-panel'));
    }
  });
  $('search-shamela-btn').addEventListener('click', () => {
    const q = $('search-input').value.trim() || 'إنما الأعمال بالنيات';
    searchShamelaLive(q, $('shamela-live-panel'));
  });

  // Shamela In-App Reader Modal controls
  $('sr-close').addEventListener('click', () => { $('shamela-reader-modal').hidden = true; });
  $('shamela-reader-modal').addEventListener('click', (e) => {
    if (e.target === $('shamela-reader-modal')) $('shamela-reader-modal').hidden = true;
  });
  $('sr-prev').addEventListener('click', () => {
    if (currentShamelaPage?.previous_page_id) {
      openShamelaReader(currentShamelaPage.book_id, currentShamelaPage.previous_page_id);
    }
  });
  $('sr-next').addEventListener('click', () => {
    if (currentShamelaPage?.next_page_id) {
      openShamelaReader(currentShamelaPage.book_id, currentShamelaPage.next_page_id);
    }
  });
  $('sr-save-note').addEventListener('click', () => {
    if (!currentShamelaPage) return;
    $('shamela-reader-modal').hidden = true;
    if (!state.user) {
      showToast('Silakan masuk untuk menyimpan catatan ke Workspace.');
      return showPublicView('login');
    }
    resetProjectForm();
    $('project-title').value = `Takhrij: ${currentShamelaPage.citation}`;
    $('project-topic').value = 'Rujukan Maktabah Syamilah';
    $('project-content').value = `Sumber: ${currentShamelaPage.citation}\nTautan: ${currentShamelaPage.url}\n\nTeks Arab:\n${currentShamelaPage.text}\n\nCatatan:\n- `;
    showDashView('workspace');
  });
  ['search-input', 'filter-book', 'filter-source', 'filter-sort', 'filter-narrator', 'filter-number'].forEach((id) => {
    $(id).addEventListener('input', () => renderSearchResults(false));
    $(id).addEventListener('change', () => renderSearchResults(false));
  });

  $('sanad-filter').addEventListener('input', renderSanadExplorer);
  $('rijal-filter').addEventListener('input', renderRijalExplorer);

  // Auth
  $('sb-auth-action').addEventListener('click', async () => {
    if (!state.user) return showPublicView('login');
    await api('/api/auth/logout', { method: 'POST' });
    await refreshUserData();
    showToast('Anda telah keluar.');
    showPublicView('landing');
  });

  $('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('register-notice').hidden = true;
    const fd = new FormData(e.target);
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name: fd.get('name'), email: fd.get('email'), password: fd.get('password') }),
      });
      e.target.reset();
      await refreshUserData();
      showToast(`Selamat datang, ${state.user.name}!`);
      showDashView('dashboard');
    } catch (err) {
      $('register-notice').textContent = err.message;
      $('register-notice').hidden = false;
    }
  });

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-notice').hidden = true;
    const fd = new FormData(e.target);
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: fd.get('email'), password: fd.get('password') }),
      });
      e.target.reset();
      await refreshUserData();
      showToast(`Berhasil masuk sebagai ${state.user.name}.`);
      showDashView('dashboard');
    } catch (err) {
      $('login-notice').textContent = err.message;
      $('login-notice').hidden = false;
    }
  });

  $('forgot-link').addEventListener('click', async () => {
    const res = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email: $('login-form').email.value.trim() }) });
    $('login-notice').textContent = res.message;
    $('login-notice').hidden = false;
  });

  const handleGoogle = async () => {
    try { await api('/api/auth/google'); } catch (err) { showToast(err.message); }
  };
  $('google-login-btn').addEventListener('click', handleGoogle);
  $('google-register-btn').addEventListener('click', handleGoogle);

  // Research Workspace project form
  $('project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) { showToast('Silakan masuk terlebih dahulu untuk menyimpan proyek riset.'); return showPublicView('login'); }
    const id = $('project-id').value;
    const content = [
      $('project-topic').value.trim() ? `Topik: ${$('project-topic').value.trim()}` : '',
      `Jenis: ${$('project-type').value} · Sitasi: ${$('project-citation').value}`,
      `Gaya: ${$('project-style').value} · Bahasa: ${$('project-lang').value}`,
      $('project-guideline').value.trim() ? `Pedoman: ${$('project-guideline').value.trim()}` : '',
      '',
      $('project-content').value.trim(),
    ].filter((v) => v !== null).join('\n');
    const payload = { title: $('project-title').value.trim(), content };
    if (id) await api(`/api/notes/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    else await api('/api/notes', { method: 'POST', body: JSON.stringify(payload) });
    resetProjectForm();
    await refreshUserData();
    renderWorkspaceProjects();
    showToast(id ? 'Proyek diperbarui.' : 'Proyek riset dibuat.');
  });
  $('project-cancel-btn').addEventListener('click', resetProjectForm);

  // Collections
  $('collection-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const meta = readMeta();
    meta.collections.unshift({
      title: $('col-title').value.trim(),
      theme: $('col-theme').value.trim(),
      desc: $('col-desc').value.trim(),
      created_at: new Date().toISOString(),
    });
    writeMeta(meta);
    e.target.reset();
    renderCollectionsPage();
    showToast('Koleksi studi dibuat.');
  });

  // Export bibliography Word doc
  $('export-bib-doc').addEventListener('click', () => {
    if (!state.bookmarks.size) return showToast('Belum ada hadis tersimpan.');
    const style = $('bib-style').value;
    const rows = [...state.bookmarks].map((id) => {
      const r = (state.data?.records || []).find((x) => x.id === id);
      if (!r) return '';
      return `<li>${esc(r.book_title_latin)} — ${esc(r.locator)}. Sumber: ${esc(r.source_file)} (SHA-256: ${esc(r.sha256)}).</li>`;
    }).join('');
    exportWordDoc(`ISNAD_Bibliografi_${style}.doc`, `Bibliografi (${style})`, `<h1>Daftar Pustaka ISNAD (${esc(style)})</h1><ol>${rows}</ol>`);
  });

  // Test credit deduction
  $('test-credit-1').addEventListener('click', async () => {
    if (!state.user) { showToast('Silakan masuk terlebih dahulu.'); return showPublicView('login'); }
    try {
      const res = await api('/api/credits/consume', { method: 'POST', body: JSON.stringify({ action: 'penjelasan_singkat', idempotency_key: `ui-${Date.now()}` }) });
      state.user = res.user;
      await refreshUserData();
      renderSubscriptionPage();
      showToast(`Kredit terpakai: -${res.cost}. Sisa ${state.user.credits_remaining}.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Settings profile save
  $('profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const meta = readMeta();
    meta.institution = $('set-institution').value.trim();
    writeMeta(meta);
    showToast('Profil lokal disimpan.');
  });

  const savedTheme = localStorage.getItem('isnad-theme');
  if (savedTheme === 'dark' || savedTheme === 'light') {
    document.documentElement.setAttribute('data-theme', savedTheme);
    document.documentElement.classList.toggle('dark', savedTheme === 'dark');
  }
}

async function init() {
  wireEvents();
  await detectBackend();
  try {
    state.data = await loadWebData();
    const manual = readManualHadiths();
    if (manual.length) {
      state.data.records = [...manual, ...(state.data.records || [])];
    }
    buildNarratorIndex();
    renderHeroCollections();
  } catch (err) {
    showToast(`Gagal memuat web_data.json: ${err.message}`);
  }
  await refreshUserData();
  renderPricingGrids();
  if (state.user) {
    showDashView('dashboard');
  }
}

init();
