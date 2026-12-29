/* Goukaku Pedia ID v2.0.0 — app.js (frontend GitHub Pages). Sumber modul ada di folder sumber/. */
/* ============================================================================
 * GOUKAKU PEDIA ID — Frontend SPA (metode PRO: GitHub Pages + REST API Apps Script)
 *  • Semua data lewat fetch POST text/plain ke URL /exec (tanpa preflight CORS)
 *  • URL server cukup diisi di js/config.js → window.GP_CONFIG.GAS_URL
 * Prinsip instant UX: navigasi 0 ms (render dari state), cache localStorage
 * stale-while-revalidate, optimistic UI + outbox batch, prefetch saat idle.
 * ========================================================================== */
'use strict';
const CFG = {
  GAS_URL: (window.GP_CONFIG && window.GP_CONFIG.GAS_URL) || '__GAS_URL__',   // isi di js/config.js
  VERSI: '2.0.0',
  WIB_OFFSET: 7, JST_OFFSET: 9
};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ESC_MAP[c]);
const ic = (n, cls = '') => `<span class="ms ${cls}" aria-hidden="true">${n}</span>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const num = (v, d = 0) => { const n = Number(v); return isNaN(n) ? d : n; };
const ya = v => v === true || /^(ya|yes|true|1|aktif)$/i.test(String(v || '').trim());
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const idle = fn => (window.requestIdleCallback || (f => setTimeout(f, 300)))(fn);

/* ---------- Penyimpanan lokal aman (iframe bisa memblokir localStorage) ---------- */
const MEM = {};
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? (k in MEM ? MEM[k] : d) : JSON.parse(v); } catch (e) { return k in MEM ? MEM[k] : d; } },
  set(k, v) { MEM[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* kuota penuh: bersihkan cache soal lama */ try { Object.keys(localStorage).filter(x => x.startsWith('gp_soal_')).forEach(x => localStorage.removeItem(x)); localStorage.setItem(k, JSON.stringify(v)); } catch (e2) { } } },
  del(k) { delete MEM[k]; try { localStorage.removeItem(k); } catch (e) { } }
};

/* ---------- Format ---------- */
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
function toDate(v) {
  if (!v) return null; if (v instanceof Date) return v;
  let s = String(v).trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += 'T00:00:00+09:00';
  const d = new Date(s); return isNaN(d) ? null : d;
}
/* Tampilkan waktu di zona tertentu (offset jam) tanpa bergantung zona HP */
function inTZ(d, off) { const t = d.getTime() + d.getTimezoneOffset() * 60000 + off * 3600000; return new Date(t); }
function fTgl(v, off) { if (typeof off !== 'number') off = CFG.JST_OFFSET; const d0 = toDate(v); if (!d0) return '-'; const d = inTZ(d0, off); return `${d.getDate()} ${BLN[d.getMonth()]} ${d.getFullYear()}`; }
function fJam(v, off) { if (typeof off !== 'number') off = CFG.JST_OFFSET; const d0 = toDate(v); if (!d0) return '-'; const d = inTZ(d0, off); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function fWaktu(v) { const d0 = toDate(v); if (!d0) return '-'; const d = inTZ(d0, CFG.JST_OFFSET); return `${HARI[d.getDay()]}, ${d.getDate()} ${BLN[d.getMonth()]} ${d.getFullYear()} · ${fJam(v, CFG.WIB_OFFSET)} WIB / ${fJam(v, CFG.JST_OFFSET)} JST`; }
function fRel(v) {
  const d = toDate(v); if (!d) return '-'; const s = (Date.now() - d) / 1000;
  if (s < 60) return 'baru saja'; if (s < 3600) return Math.floor(s / 60) + ' mnt lalu'; if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  if (s < 86400 * 7) return Math.floor(s / 86400) + ' hari lalu'; return fTgl(v);
}
const rp = n => 'Rp' + Math.round(num(n)).toLocaleString('id-ID');
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
function hariJST(d = new Date()) { const j = inTZ(d, 9); return Date.UTC(j.getFullYear(), j.getMonth(), j.getDate()); }
function sisaHari(v) { const d = toDate(v); if (!d) return null; return Math.round((hariJST(d) - hariJST()) / 86400000); }
function toLocalInput(v) { const d = toDate(v); if (!d) return ''; const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); }

/* Furigana: ｜漢字《かんじ》 atau 漢字《かんじ》 → <ruby> */
function furi(s) {
  let t = esc(s);
  t = t.replace(/｜([^｜《》]+?)《([^》]+?)》/g, '<ruby>$1<rt>$2</rt></ruby>');
  t = t.replace(/([㐀-鿿々〆ヵヶ]+)《([^》]+?)》/g, '<ruby>$1<rt>$2</rt></ruby>');
  return t.replace(/\n/g, '<br>');
}
const plainJP = s => String(s || '').replace(/｜([^｜《》]+?)《[^》]+?》/g, '$1').replace(/《[^》]+?》/g, '');
/* Teks kaya sederhana: **tebal**, baris baru, furigana */
function md(s) { return furi(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|<br>)• /g, '$1• '); }

/* Ring progres SVG */
function ring(p, size = 56, stroke = 5, inner = '', color = 'var(--c-primary-2)', track = 'var(--c-pale)') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(100, p)) / 100);
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg><div class="ring-t">${inner}</div></div>`;
}
const stamp = (cls = '') => `<div class="stamp ${cls}" aria-label="合格"><b>合格</b><small>GOUKAKU</small></div>`;
function logoMark(size = 40) {
  const s = S.pub && S.pub.brand && S.pub.brand.logo;
  if (s) return `<img class="mark" src="${esc(s)}" alt="Logo" width="${size}" height="${size}" style="width:${size}px;height:${size}px">`;
  return `<img class="mark" src="./logo.png" alt="Logo Goukaku Pedia ID" width="${size}" height="${size}" style="width:${size}px;height:${size}px">`;
}
const logo = (sub = true) => `<div class="logo">${logoMark()}<div>GOUKAKU${sub ? '<small>Teman Belajar Kamu</small>' : ''}</div></div>`;
const WA_SVG = '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.7c-2.1 0-4.1-.6-5.9-1.6l-.4-.3-3.9 1 1-3.8-.3-.4A10.7 10.7 0 1 1 16 26.7zm5.9-8c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.8 8.8 0 0 1-4.4-3.8c-.3-.6.3-.5 1-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.1 1.1-1.1 2.7 1.2 3.1 1.3 3.3c.2.2 2.3 3.5 5.5 4.9 2 .9 2.8.9 3.8.8.6-.1 1.9-.8 2.2-1.5s.3-1.3.2-1.5c-.1-.1-.3-.2-.6-.4z"/></svg>';

/* ---------- Toast, loadbar, modal, sheet, konfirmasi ---------- */
function toast(msg, type = 'ok', ms = 3200) {
  const icon = { ok: 'check_circle', err: 'error', warn: 'warning', info: 'info' }[type] || 'info';
  const el = document.createElement('div'); el.className = 'toast ' + type; el.setAttribute('role', 'status');
  el.innerHTML = ic(icon) + `<div class="f1">${esc(msg)}</div>`;
  $('#toasts').appendChild(el); setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, ms);
}
let _loads = 0;
function loading(on) {
  _loads = Math.max(0, _loads + (on ? 1 : -1)); const b = $('#loadbar'); if (!b) return;
  if (_loads > 0) { b.classList.add('on'); b.style.width = '70%'; } else { b.style.width = '100%'; setTimeout(() => { if (!_loads) { b.classList.remove('on'); b.style.width = '0'; } }, 250); }
}
function modal(html, opt = {}) {
  closeModal();
  const w = document.createElement('div'); w.className = 'ovl'; w.id = 'ovl';
  w.innerHTML = `<div class="modal ${opt.wide ? 'wide' : ''}" role="dialog" aria-modal="true"><div class="grab"></div>${opt.title ? `<div class="modal-h"><h3>${opt.title}</h3><button class="btn-ico sm" data-act="closeModal" aria-label="Tutup">${ic('close')}</button></div>` : ''}<div class="modal-b">${html}</div></div>`;
  w.addEventListener('click', e => { if (e.target === w && !opt.lock) closeModal(); });
  $('#layer').appendChild(w);
  setTimeout(() => { const f = $('#ovl input:not([type=hidden]):not([type=checkbox]),#ovl textarea'); if (f && opt.focus !== false && matchMedia('(min-width:700px)').matches) f.focus(); }, 50);
  return w;
}
function closeModal() { const o = $('#ovl'); if (o) o.remove(); }
function confirmBox(teks, okLabel = 'Ya, lanjutkan', bahaya = false) {
  return new Promise(res => {
    modal(`<p style="font-size:15px">${teks}</p><div class="row mt5" style="justify-content:flex-end"><button class="btn btn-light" id="cfN">Batal</button><button class="btn ${bahaya ? 'btn-red' : 'btn-primary'}" id="cfY">${esc(okLabel)}</button></div>`, { title: 'Konfirmasi' });
    $('#cfN').onclick = () => { closeModal(); res(false); }; $('#cfY').onclick = () => { closeModal(); res(true); };
  });
}

/* ---------- Identitas perangkat ---------- */
function deviceId() { let d = LS.get('gp_dev'); if (!d) { d = 'D' + uid() + uid(); LS.set('gp_dev', d); } return d; }
function deviceName() {
  const u = navigator.userAgent;
  const os = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'Perangkat';
  const br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : /Firefox\//.test(u) ? 'Firefox' : 'Browser';
  return os + ' · ' + br;
}

/* ==========================================================================
 * API — satu pintu untuk kedua mode transport
 * ========================================================================== */
/* Aksi baca: request kembar yang sedang berjalan menumpang satu promise (hemat eksekusi server).
 * Setiap aksi tulis menaikkan _epoch sehingga baca sesudahnya selalu mengambil data baru. */
/* Coba ulang otomatis: permintaan yang aman diulang (baca + login) dicoba lagi bila percobaan pertama menggantung
 * lebih dari API.T1 ms (mis. jaringan yang tersendat). Percobaan kedua biasanya lewat jalur koneksi baru. */
const ULANG = /^(p\.(login|admin\.login)|m\.(kosa\.detail|soal\.acak))$/;
const BACA = /^(p\.(konten|legal|kartu\.gratis)|m\.(bootstrap|soal\.(ambil|ids)|hasil\.detail|perangkat)|a\.(bootstrap|list|stats|member\.(list|detail)|bayar\.list|crm\.(kontak|detail|hariini|segmen\.hitung)|setting\.get|log))$/;
const _inflight = {}; let _epoch = 0;
const API = {
  T1: 20000,
  call(action, payload = {}, opt = {}) {
    if (!BACA.test(action) || opt.fresh) { _epoch++; return API._call(action, payload, opt); }
    const k = _epoch + '|' + action + '|' + ((S.auth && S.auth.token) || '') + '|' + JSON.stringify(payload);
    if (_inflight[k]) return _inflight[k];
    const pr = API._call(action, payload, opt);
    _inflight[k] = pr;
    const lepas = () => { delete _inflight[k]; };
    pr.then(lepas, lepas);
    return pr;
  },
  async _call(action, payload = {}, opt = {}) {
    const req = { action, payload, token: (S.auth && S.auth.token) || '' };
    if (!opt.silent) loading(true);
    try {
      let res;
      const ulang = !opt.timeout && (BACA.test(action) || ULANG.test(action));
      for (let i = 0; i < 2; i++) {
        try { res = await API._fetch(req, i === 0 && ulang ? API.T1 : (opt.timeout || 45000)); break; }
        catch (e) { if (i === 1 || !navigator.onLine || (e.name === 'AbortError' && !ulang)) throw e; await sleep(e.name === 'AbortError' ? 0 : 700); }
      }
      if (!res || typeof res !== 'object') throw new Error('Respons server tidak valid.');
      if (!res.ok) {
        const e = new Error(res.msg || 'Gagal'); e.code = res.code;
        if (res.code === 'AUTH' && S.auth && !opt.noAuthRedirect) { sesiHabis(res.msg); }
        throw e;
      }
      return res.data;
    } catch (e) {
      // Jangan menimpa e.message: DOMException (AbortError) di Edge hanya punya getter dan melempar error baru.
const abort = e.name === 'AbortError';
const offline = !abort && (e instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(e.message));
if (!abort && !offline) throw e;
const baru = new Error(abort ? 'Koneksi lambat. Coba lagi.' : 'Tidak ada koneksi internet.');
baru.name = e.name; baru.offline = offline;
throw baru;
    } finally { if (!opt.silent) loading(false); }
  },
  async _fetch(req, timeout) {
    if (!CFG.GAS_URL || CFG.GAS_URL.indexOf('__') === 0 || /GANTI_DENGAN/.test(CFG.GAS_URL)) throw new Error('Alamat server belum diisi. Isi GAS_URL di file js/config.js.');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(CFG.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req), signal: ctl.signal, redirect: 'follow' });
      return await r.json();
    } finally { clearTimeout(t); }
  }
};

/* ---------- Outbox: aksi optimistik dikirim batch di latar belakang ---------- */
const OB = {
  q: LS.get('gp_ob', []), busy: false, gagal: 0, t: null,
  push(op) { op.w = Date.now(); this.q.push(op); LS.set('gp_ob', this.q); this.schedule(1500); syncDot(); },
  schedule(ms) { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), ms); },
  async flush() {
    if (this.busy || !S.auth || S.auth.role !== 'member') return;
    let pend = LS.get('gp_ujian_pending'); if (pend && !Array.isArray(pend)) pend = [pend];
    if (pend && pend.length && navigator.onLine) {
      const sisa = []; let kirim = 0;
      for (const p of pend) {
        try { const r = await API.call('m.ujian.selesai', p, { silent: true, timeout: 60000 }); kirim++; if (S.route === 'm/hasil' && S.hasil && S.hasil.pending) { S.hasil = Object.assign(r, { label: S.hasil.label, soal: r.pembahasan || null }); render(); } }
        catch (e) { sisa.push(p); }
      }
      if (sisa.length) LS.set('gp_ujian_pending', sisa); else LS.del('gp_ujian_pending');
      if (kirim) { toast('Hasil latihan/ujian tersimpan di server ✓'); if (S.boot) muatBoot(true); }
    }
    if (!this.q.length || !navigator.onLine) { syncDot(); return; }
    this.busy = true; syncDot();
    const batch = this.q.slice(0, 100);
    try {
      await API.call('m.sync', { ops: batch }, { silent: true });
      this.q = this.q.slice(batch.length); LS.set('gp_ob', this.q); this.gagal = 0;
      if (this.q.length) this.schedule(300);
    } catch (e) { this.gagal++; this.schedule(Math.min(60000, 3000 * this.gagal)); }
    finally { this.busy = false; syncDot(); }
  }
};
function syncDot() {
  const d = $('#syncDot'); if (!d) return;
  const pd = LS.get('gp_ujian_pending'), n = OB.q.length + (pd ? (Array.isArray(pd) ? pd.length : 1) : 0);
  d.className = 'sync-dot ' + (!navigator.onLine ? 'off' : n ? 'pend' : '');
  d.title = !navigator.onLine ? 'Offline — perubahan disimpan di HP' : n ? n + ' perubahan menunggu sinkron' : 'Tersinkron';
}
window.addEventListener('online', () => { OB.flush(); syncDot(); toast('Kembali online', 'ok', 1800); });
window.addEventListener('offline', () => { syncDot(); toast('Offline — kamu tetap bisa belajar, data disimpan di HP', 'warn'); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') OB.flush(); else if (S.auth && S.auth.role === 'member' && Date.now() - (S.bootAt || 0) > 120000) muatBoot(true); });

/* ==========================================================================
 * STATE & ROUTER (0 ms: semua tampilan dirender dari state di memori)
 * ========================================================================== */
const S = {
  route: '', params: {}, hist: [], pub: LS.get('gp_pub'), auth: LS.get('gp_auth'), boot: null, bootAt: 0,
  adm: null, ad: {}, quiz: null, hasil: null, ui: {}, read: LS.get('gp_read', {}), act: LS.get('gp_act', {})
};
/* Keluar otomatis Admin: 3 jam tanpa aktivitas (klik, ketik, sentuh, gulir) di semua tab.
 * Server juga menolak sesi admin yang menganggur 3 jam dan sesi member yang tidak dipakai 30 hari (BatasSesi.gs). */
const ADMIN_IDLE = 3 * 3600e3, PESAN_IDLE = 'Anda keluar otomatis setelah 3 jam tanpa aktivitas. Silakan masuk kembali.';
const adminAktif = () => S.auth && S.auth.role && S.auth.role !== 'member';
if (adminAktif() && Date.now() - num(LS.get('gp_akt'), Date.now()) > ADMIN_IDLE) { S.auth = null; LS.del('gp_auth'); setTimeout(() => toast(PESAN_IDLE, 'warn', 6000), 900); }
else if (adminAktif() && !LS.get('gp_akt')) LS.set('gp_akt', Date.now());
let _aktT = 0;
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => addEventListener(ev, () => { const n = Date.now(); if (adminAktif() && n - _aktT > 30000) { _aktT = n; LS.set('gp_akt', n); } }, { passive: true, capture: true }));
function cekIdleAdmin() {
  if (!adminAktif() || Date.now() - num(LS.get('gp_akt'), Date.now()) <= ADMIN_IDLE) return;
  API.call('p.logout', {}, { silent: true }).catch(() => { });
  S.adm = null; S.ad = {}; LS.del('gp_boot_pratinjau'); sesiHabis(PESAN_IDLE);
}
setInterval(cekIdleAdmin, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cekIdleAdmin(); });
const R = {};      // route → fungsi render (mengembalikan HTML konten)
const AFTER = {};  // route → fungsi setelah render (pasang chart, observer, dll.)
const ACT = {};    // data-act → handler
const FORM = {};   // data-form → handler submit

function go(route, params = {}, opt = {}) {
  if (S.route && !opt.replace && !opt.noHist && (S.route !== route || JSON.stringify(S.params) !== JSON.stringify(params))) {
    S.hist.push({ route: S.route, params: S.params }); if (S.hist.length > 40) S.hist.shift();
  }
  if (S.quiz && S.quiz.mode === 'ujian' && !S.quiz.selesai && ((S.route === 'm/kuis' && route !== 'm/kuis') || (S.quiz.coba && S.route === 'coba' && route !== 'coba')) && !opt.force) {
    confirmBox('Ujian sedang berjalan. Jawabanmu tersimpan di HP dan timer tetap berjalan. Keluar dari layar ujian?', 'Keluar').then(y => { if (y) go(route, params, Object.assign({}, opt, { force: true })); });
    return;
  }
  const dr = $('#drw'); if (dr) dr.remove();
  S.route = route; S.params = params || {};
  if (!opt.noHash) { const h = '#' + route + (params && params.id ? '/' + encodeURIComponent(params.id) : ''); if (location.hash !== h) history.pushState(null, '', h); }
  render(true);
}
function back() { const p = S.hist.pop(); if (p) go(p.route, p.params, { noHist: true }); else go(S.auth ? (S.auth.role === 'member' ? 'm/beranda' : 'a/ringkasan') : 'home', {}, { noHist: true }); }
window.addEventListener('popstate', () => { const r = parseHash(); if (r.route !== S.route || r.params.id !== S.params.id) { S.route = r.route; S.params = r.params; render(true); } });
function parseHash() {
  const h = decodeURIComponent((location.hash || '').slice(1)); if (!h) return { route: '', params: {} };
  const parts = h.split('/'); let route = parts[0], id = '';
  if ((parts[0] === 'm' || parts[0] === 'a') && parts[1]) { route = parts[0] + '/' + parts[1]; id = parts.slice(2).join('/'); } else id = parts.slice(1).join('/');
  return { route, params: id ? { id } : {} };
}

/* Render: pilih layout menurut awalan rute, lalu isi konten */
function render(top = false) {
  const route = S.route || 'home', y = window.scrollY;
  const area = route.startsWith('m/') ? 'member' : route.startsWith('a/') ? 'admin' : 'pub';
  if (area === 'member' && (!S.auth || S.auth.role === undefined)) return go('masuk', {}, { replace: true });
  if (area === 'admin' && (!S.auth || (S.auth.role !== 'admin' && S.auth.role !== 'superadmin'))) return go('admin', {}, { replace: true });
  const fn = R[route] || R.notfound;
  let body;
  try { body = fn(S.params); } catch (e) { console.error(e); body = `<div class="card empty">${ic('error')}<p>Terjadi kesalahan tampilan: ${esc(e.message)}</p></div>`; }
  const app = $('#app');
  if (area === 'member') app.innerHTML = shellMember(route, body);
  else if (area === 'admin') app.innerHTML = shellAdmin(route, body);
  else app.innerHTML = shellPub(route, body);
  document.title = (S.ui.title ? S.ui.title + ' · ' : '') + 'Goukaku Pedia ID';
  if (top) window.scrollTo(0, 0); else window.scrollTo(0, y);
  if (AFTER[route]) try { AFTER[route](S.params); } catch (e) { console.error(e); }
  syncDot(); tick();
}
/* Render ulang hanya bila rute masih sama (dipakai setelah revalidate latar) */
function rerender(route) { if (!route || S.route === route || (Array.isArray(route) && route.indexOf(S.route) > -1)) render(false); }

/* ---------- Delegasi event global ---------- */
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); const p = {}; if (g.dataset.id) p.id = g.dataset.id; if (g.dataset.tab) p.tab = g.dataset.tab; go(g.dataset.go, p); return; }
  const a = e.target.closest('[data-act]');
  if (a && ACT[a.dataset.act]) { e.preventDefault(); ACT[a.dataset.act](a, e); }
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const data = {}; new FormData(f).forEach((v, k) => { if (k in data) data[k] = [].concat(data[k], v); else data[k] = v; });
  $$('input[type=checkbox][name]', f).forEach(c => { if (!c.closest('[data-multi]')) data[c.name] = c.checked; });
  $$('[data-multi]', f).forEach(w => { data[w.dataset.multi] = $$('input:checked', w).map(x => x.value).join(','); });
  if (FORM[f.dataset.form]) FORM[f.dataset.form](f, data);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#ovl')) closeModal(); else if ($('.viewer')) ACT.tutupViewer(); else if ($('.drawer')) ACT.tutupDrawer(); } });
ACT.closeModal = () => closeModal();
ACT.back = () => back();
ACT.tema = () => {
  const d = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', d); LS.set('gp_tema', d); try { localStorage.setItem('gp_tema', d); } catch (e) { }
  render(false);
};
/* Tombol kirim form: kunci saat proses agar tidak terkirim ganda */
async function kunciTombol(form, fn) {
  const b = form.querySelector('button[type=submit]'); if (b && b.classList.contains('loading')) return;
  if (b) { b.classList.add('loading'); b.disabled = true; }
  try { return await fn(); } finally { if (b && document.body.contains(b)) { b.classList.remove('loading'); b.disabled = false; } }
}
/* Rapikan nomor WA (Indonesia / Jepang): angka lebar penuh, tanda hubung, kurung, +81 0… ; '' = tidak valid */
function rapikanWa(v) {
  const s = String(v || '').normalize('NFKC').replace(/[\s().\-\u2010-\u2015\u2212\u30fc\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const jp = s.match(/^\+?810?([5-9]0\d{8})$/);                 // +81 90…, 81 090…
  if (jp) return '+81' + jp[1];
  if (/^0[5-9]0\d{8}$/.test(s)) return '+81' + s.slice(1);      // selalu kirim +81 (server menambah 62 pada 070/080/090)
  const id = s.match(/^\+?620?(8\d{7,12})$/);
  if (id) return '+62' + id[1];
  return /^08\d{7,12}$/.test(s) ? s : '';
}
function errField(form, name, msg) {
  $$('.ferr', form).forEach(x => x.remove()); $$('.inp.err', form).forEach(x => x.classList.remove('err'));
  if (!name) return;
  const el = form.querySelector(`[name="${name}"]`);
  if (el) { el.classList.add('err'); el.insertAdjacentHTML('afterend', `<div class="ferr">${esc(msg)}</div>`); el.focus(); }
}

/* ---------- Countdown & ticker global (1 interval untuk semua) ---------- */
function tick() {
  $$('[data-cd]').forEach(el => {
    const t = toDate(el.dataset.cd); if (!t) return; let s = Math.max(0, Math.floor((t - Date.now()) / 1000));
    const d = Math.floor(s / 86400); s %= 86400; const h = Math.floor(s / 3600); s %= 3600; const m = Math.floor(s / 60); s %= 60;
    const set = (k, v) => { const x = el.querySelector('[data-u=' + k + ']'); if (x) x.textContent = String(v).padStart(k === 'd' ? 1 : 2, '0'); };
    set('d', d); set('h', h); set('m', m); set('s', s);
    if (el.dataset.cdHide && t <= Date.now()) el.closest(el.dataset.cdHide) && el.closest(el.dataset.cdHide).remove();
  });
}
setInterval(tick, 1000);
const cdBox = (iso, dark = false, hide = '') => `<div class="cdown ${dark ? 'dark' : ''}" data-cd="${esc(iso)}" ${hide ? `data-cd-hide="${hide}"` : ''}><div><b data-u="d">0</b><small>hari</small></div><div><b data-u="h">00</b><small>jam</small></div><div><b data-u="m">00</b><small>menit</small></div><div><b data-u="s">00</b><small>detik</small></div></div>`;

/* Aktivitas belajar harian (untuk streak & grafik 7 hari) */
function catatAktivitas(n = 1) {
  const k = new Date(hariJST()).toISOString().slice(0, 10); S.act[k] = (S.act[k] || 0) + n;
  const ks = Object.keys(S.act).sort(); while (ks.length > 60) delete S.act[ks.shift()];
  LS.set('gp_act', S.act);
}
function streak() {
  let n = 0, d = hariJST();
  if (!S.act[new Date(d).toISOString().slice(0, 10)]) d -= 86400000;
  while (S.act[new Date(d).toISOString().slice(0, 10)]) { n++; d -= 86400000; }
  return n;
}

/* Muat pustaka CDN hanya saat dibutuhkan (Chart.js, PDF.js) */
const _lib = {};
function muatLib(url, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (_lib[url]) return _lib[url];
  _lib[url] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = url; s.onload = () => ok(window[globalName]); s.onerror = () => { delete _lib[url]; no(new Error('Gagal memuat pustaka. Periksa koneksi.')); }; document.head.appendChild(s); });
  return _lib[url];
}
const CHART_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/* Unduh CSV (UTF-8 BOM agar terbaca rapi di Excel) */
function unduhCSV(nama, rows) {
  if (!rows.length) return toast('Tidak ada data untuk diexport', 'warn');
  const cols = Object.keys(rows.reduce((a, r) => Object.assign(a, r), {}));
  const q = v => { const s = String(v === null || v === undefined ? '' : v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = '﻿' + [cols.join(',')].concat(rows.map(r => cols.map(c => q(r[c])).join(','))).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = nama + '.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
/* CSV → array objek (untuk import massal) */
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',' || c === '\t') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const h = (rows.shift() || []).map(x => x.replace(/^﻿/, '').trim());
  return rows.filter(r => r.join('').trim()).map(r => { const o = {}; h.forEach((k, i) => o[k] = r[i] === undefined ? '' : r[i]); return o; });
}
/* Kompres gambar di HP sebelum unggah (maks. sisi 1600 px, ≤ 2 MB) */
function kompresGambar(file, maks = 1600) {
  return new Promise((ok, no) => {
    if (!/^image\//.test(file.type)) return no(new Error('File harus gambar JPG/PNG/WebP.'));
    if (file.type === 'image/svg+xml') { const r = new FileReader(); r.onload = () => ok({ b64: r.result.split(',')[1], mime: file.type }); r.readAsDataURL(file); return; }
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      let { width: w, height: h } = img; const k = Math.min(1, maks / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
      let q = .85, data = cv.toDataURL('image/webp', q); if (data.indexOf('image/webp') < 0) data = cv.toDataURL('image/jpeg', q);
      while (data.length * .75 > 2 * 1024 * 1024 && q > .4) { q -= .1; data = cv.toDataURL(data.indexOf('webp') > -1 ? 'image/webp' : 'image/jpeg', q); }
      URL.revokeObjectURL(url); ok({ b64: data.split(',')[1], mime: data.slice(5, data.indexOf(';')) });
    };
    img.onerror = () => no(new Error('Gambar tidak bisa dibaca.')); img.src = url;
  });
}
const fileB64 = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(file); });
function b64ToBytes(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function waLink(no, teks = '') { const n = String(no || '').replace(/\D/g, '').replace(/^0/, '62'); return `https://wa.me/${n}${teks ? '?text=' + encodeURIComponent(teks) : ''}`; }

/* Sesi habis / logout */
function sesiHabis(msg) {
  const role = S.auth && S.auth.role;
  S.auth = null; S.boot = null; LS.del('gp_auth');
  toast(msg || 'Sesi berakhir. Silakan masuk kembali.', 'warn', msg && msg.length > 40 ? 6000 : 3200);
  go(role === 'member' ? 'masuk' : 'admin', {}, { replace: true, force: true });
}
ACT.keluar = async () => {
  if (!await confirmBox('Keluar dari akun ini?', 'Keluar')) return;
  await OB.flush();
  const role = S.auth && S.auth.role;
  API.call('p.logout', {}, { silent: true }).catch(() => { });
  if (S.auth && S.auth.email) LS.del('gp_boot_' + S.auth.email);
  LS.del('gp_boot_pratinjau');
  S.auth = null; S.boot = null; S.adm = null; S.ad = {}; LS.del('gp_auth');
  go(role === 'member' ? 'home' : 'admin', {}, { force: true });
};
/* ============================================================================
 * HALAMAN PUBLIK: beranda (etalase), Coba Gratis, Daftar, Masuk, Lupa sandi,
 * halaman legal, login admin.
 * ========================================================================== */
function shellPub(route, body) {
  const b = (S.pub && S.pub.brand) || {};
  const nav = `<header class="pnav"><div class="pnav-in">
    <a href="javascript:void(0)" data-go="home" aria-label="Beranda">${logo()}</a>
    <nav class="pnav-menu" aria-label="Menu">
      <a href="javascript:void(0)" data-go="kartu">Flash Card Gratis</a>
      ${S.pub && S.pub.promo && S.pub.promo.length ? '<a href="javascript:void(0)" data-act="ke" data-to="promo">PAKET PROMO</a>' : ''}
      <a href="javascript:void(0)" data-act="ke" data-to="paket">Paket</a><a href="javascript:void(0)" data-act="ke" data-to="lulus">Bukti Lulus</a>
      <a href="javascript:void(0)" data-act="ke" data-to="kurikulum">Kurikulum</a><a href="javascript:void(0)" data-act="ke" data-to="faq">FAQ</a></nav>
    <div class="row">
      <button class="btn-ico sm only-d" data-act="tema" aria-label="Ganti tema">${ic(document.documentElement.dataset.theme === 'dark' ? 'light_mode' : 'dark_mode')}</button>
      ${S.auth && S.auth.role === 'member' ? `<button class="btn btn-primary btn-sm" data-go="m/beranda">${ic('school')} Belajar</button>` :
      `<button class="btn btn-sm btn-akun" data-go="akun">${ic('how_to_reg')}<span>Daftar sebagai Member</span></button><button class="btn btn-red btn-sm only-d" data-go="coba">Tes Gratis</button>`}
    </div></div></header>`;
  const foot = ['home', 'legal'].indexOf(route) > -1 ? footer(b) : '';
  const fab = b.wa ? `<a class="fab-wa" href="${waLink(b.wa, 'Halo Admin Goukaku Pedia ID, saya ingin bertanya tentang kelas persiapan 介護福祉士.')}" target="_blank" rel="noopener" aria-label="Chat WhatsApp admin">${WA_SVG}</a>` : '';
  return nav + `<main id="pub" class="fadein">${body}</main>` + foot + fab;
}
function footer(b) {
  const legal = (S.pub && S.pub.legal) || [];
  return `<footer class="foot"><div class="wrapx foot-g">
    <div><div class="logo" style="color:#fff">${logoMark(44)}<div>${esc(b.nama || 'Goukaku Pedia ID')}<small style="color:#aab3ff">${esc(b.tagline || 'Teman Belajar Kamu')}</small></div></div>
      <p class="mt3 small" style="color:#cfd5ff">Web belajar persiapan Ujian Nasional 介護福祉士 untuk murid Indonesia — furigana, terjemahan Indonesia sederhana, dan TRIK JITU.</p></div>
    <div><h4>Hubungi kami</h4><div class="col gap2 small">
      ${b.wa ? `<a href="${waLink(b.wa)}" target="_blank" rel="noopener">WhatsApp: +${esc(b.wa)}</a>` : ''}
      ${b.email ? `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : ''}
      <a href="https://www.tiktok.com/@${esc(b.tiktok || 'goukakupedia.id')}" target="_blank" rel="noopener">TikTok @${esc(b.tiktok || 'goukakupedia.id')}</a>
      <a href="https://www.instagram.com/${esc(b.instagram || 'goukakupedia.id')}" target="_blank" rel="noopener">Instagram @${esc(b.instagram || 'goukakupedia.id')}</a></div></div>
    <div><h4>Informasi</h4><div class="col gap2 small">
      ${legal.map(l => `<a href="javascript:void(0)" data-go="legal" data-id="${esc(l.id)}">${esc(l.judul)}</a>`).join('')}
      <a href="javascript:void(0)" data-go="admin">Masuk Admin</a>
      ${S.installEvt ? `<a href="javascript:void(0)" data-act="pasangApp">\uD83D\uDCF2 Pasang aplikasi di HP</a>` : ''}</div></div>
  </div><div class="wrapx small mt5" style="color:#8f99e6">© ${new Date().getFullYear()} ${esc(b.nama || 'Goukaku Pedia ID')} · Semua hak dilindungi.</div></footer>`;
}
ACT.ke = el => { if (S.route !== 'home') { go('home'); setTimeout(() => ACT.ke(el), 60); return; } const t = document.getElementById(el.dataset.to); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' }); };
ACT.kunjunganWA = () => { API.call('p.kunjungan', { sumber: 'tombol_wa' }, { silent: true }).catch(() => { }); };
/* Tombol WA melayang: catat kunjungan TANPA mencegah tautan wa.me dibuka */
document.addEventListener('click', e => { if (e.target.closest('.fab-wa')) ACT.kunjunganWA(); });

/* Muat konten publik: tampil dari cache dulu, perbarui di latar */
async function muatPublik() {
  try {
    const d = await API.call('p.konten', {}, { silent: !!S.pub });
    const lama = JSON.stringify(S.pub); S.pub = d; LS.set('gp_pub', d);
    if (lama !== JSON.stringify(d)) rerender(['home', 'daftar', 'coba', 'legal', 'masuk']);
  } catch (e) { if (!S.pub) { toast(e.message, 'err'); rerender('home'); } }
}

/* ---------- Beranda publik ---------- */
/* Hitung mundur 2 ujian berdampingan (mis. 第39回 dan 第40回) */
/* ==========================================================================
 * HALAMAN DEPAN v3 (Pembaruan 3, Des 2026): kartu hitung mundur 第39/40回,
 * tombol hero besar, "Daftar sebagai Member" + Area Member, baris alumni otomatis.
 * ========================================================================== */
const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function tglPanjang(v) { const d0 = toDate(v); if (!d0) return '-'; const d = inTZ(d0, CFG.JST_OFFSET); return `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`; }
/* Angkatan untuk halaman depan: JadwalUjian dengan tampil_di_depan dicentang (cadangan: 2 ujian terdekat) */
function jadwalDepan(P) {
  const semua = ((P && P.jadwal) || []).filter(j => j.tanggal && sisaHari(j.tanggal) !== null && sisaHari(j.tanggal) >= 0).sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
  const dep = semua.filter(j => j.depan);
  return (dep.length ? dep : semua).slice(0, 2);
}
function cdFase(h) {
  if (h <= 0) return 'Hari ini ujianmu. Ganbatte! 合格 menunggumu!';
  if (h <= 7) return 'Minggu terakhir! Kerjakan <span class="nw">模擬試験</span> dan istirahat yang cukup.';
  if (h <= 30) return 'Sebulan terakhir! Perbanyak <span class="nw">過去問</span> dan ulangi soal yang salah.';
  if (h <= 90) return 'Waktu terus berjalan. Kuasai satu <span class="nw">科目</span> setiap minggu!';
  return 'Masih panjang, tapi yang konsisten pasti menang. Sedikit demi sedikit tiap hari!';
}
function cdIsi(j) {
  const h = Math.max(0, sisaHari(j.tanggal) || 0), kilat = h <= 120, iso = String(j.tanggal).length <= 10 ? j.tanggal + 'T10:00:00+09:00' : j.tanggal;
  const C = 326.7, off = C * Math.min(h, 730) / 730;
  return `<div class="cd-mid"><div class="cd-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="cdEmas" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD27A"/><stop offset="1" stop-color="#F5A623"/></linearGradient></defs><circle class="trk" cx="60" cy="60" r="52" fill="none" stroke-width="10"/><circle class="val" cx="60" cy="60" r="52" fill="none" stroke-width="10" stroke-dasharray="${C}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
      <div class="isi"><b>${h}</b><span>hari lagi</span></div></div>
    <div class="cd-info"><div class="nama jp">${esc(j.nama)}</div><span class="tgl">${ic('today')} ${tglPanjang(j.tanggal)}</span><div class="fase">${cdFase(h)}</div></div></div>
    <div class="cd-jam" data-cd="${esc(iso)}"><div><b data-u="d">${h}</b><span>HARI</span></div><div><b data-u="h">00</b><span>JAM</span></div><div><b data-u="m">00</b><span>MENIT</span></div><div><b data-u="s">00</b><span>DETIK</span></div></div>
    <div class="cd-cta"><p>${kilat ? 'Waktu tinggal sedikit. Fokus ke soal yang paling sering keluar.' : 'Masih ada waktu. Belajar dari dasar dengan tenang.'}</p><a href="javascript:void(0)" data-act="ke" data-to="paket">${kilat ? 'Lihat Paket Kilat ' + esc(String(j.nama).match(/第\d+回/) ? String(j.nama).match(/第\d+回/)[0] : '') : 'Mulai dari Dasar'} ${ic('arrow_forward')}</a></div>`;
}
function cdKartu(P) {
  const L = jadwalDepan(P); if (!L.length) return '';
  const i = Math.min(L.length - 1, num(S.ui.cdPilih)), j = L[i];
  const ke = x => { const m = String(x.nama || '').match(/第\d+回/); return m ? m[0] : esc(x.nama); };
  const thn = x => { const d = toDate(x.tanggal); return d ? 'Ujian ' + inTZ(d, 9).getFullYear() : ''; };
  return `<aside class="cd-kartu" aria-label="Hitung mundur ujian"><div class="cd-stamp"><b>合格</b><small>GOUKAKU</small></div>
    <div class="cd-top"><span class="cd-label">HITUNG MUNDUR UJIAN</span><span class="cd-live">Langsung</span></div>
    ${L.length > 1 ? `<div class="cd-saklar ${i ? 'k2' : ''}" role="tablist" aria-label="Pilih angkatan ujian"><span class="geser"></span>${L.map((x, k) => `<button type="button" class="${k === i ? 'on' : ''}" role="tab" aria-selected="${k === i}" data-act="cdPilih" data-i="${k}">${ke(x)}<small>${thn(x)}</small></button>`).join('')}</div>` : ''}
    <div id="cdIsi">${cdIsi(j)}</div></aside>`;
}
ACT.cdPilih = el => {
  const i = num(el.dataset.i); S.ui.cdPilih = i; const L = jadwalDepan(S.pub), box = el.closest('.cd-kartu'); if (!box || !L[i]) return;
  box.querySelector('.cd-saklar').classList.toggle('k2', i > 0);
  $$('.cd-saklar button', box).forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i); });
  $('#cdIsi', box).innerHTML = cdIsi(L[i]); tick();
};
/* Hitung mundur kecil di bagian penutup */
function hitungMundurDepan(P) {
  const L = jadwalDepan(P); if (!L.length) return '';
  return `<div class="cd-mini-g">${L.map(j => `<div class="cd-mini"><div class="t jp">${esc(j.nama)}</div>${cdBox(String(j.tanggal).length <= 10 ? j.tanggal + 'T10:00:00+09:00' : j.tanggal, true)}</div>`).join('')}</div>`;
}
/* Baris alumni: muncul otomatis bila Bukti Lulus berisi minimal 3 data */
function alumniStrip(P) {
  const b = (P.bukti || []); if (b.length < 3) return '';
  const it = b.map(x => `<div class="al-orang">${x.foto_url ? `<img src="${esc(x.foto_url)}" alt="" loading="lazy">` : `<i>${esc(String(x.nama_member || '?')[0])}</i>`}<div><b>${esc(x.nama_member)}</b><small>第${esc(x.ujian_ke)}回 合格</small></div></div>`).join('');
  return `<section class="psec tight"><div class="wrapx"><div class="al-strip"><div class="al-judul">Mereka sudah 合格<span>bersama Goukaku Pedia ID</span></div><div class="al-pita"><div class="al-pita-in">${it}${it}</div></div><a href="javascript:void(0)" class="al-link" data-act="ke" data-to="lulus">Lihat semua →</a></div></div></section>`;
}
/* Area Member: satu halaman untuk Daftar baru dan Masuk (admin tetap bisa masuk) */
R.akun = p => {
  S.ui.title = 'Area Member';
  const pernah = !!LS.get('gp_last_email', ''), tab = S.ui.akunTab || (pernah ? 'masuk' : 'daftar');
  const isi = tab === 'masuk' ? R.masuk() : R.daftar(p || {});
  const bar = `<div class="akun-head"><div class="center"><h2>Area Member</h2><p class="small muted">Goukaku Pedia ID · Teman Belajar Kamu</p></div>
    <div class="akun-tab" role="tablist"><button class="${tab === 'daftar' ? 'on' : ''}" role="tab" aria-selected="${tab === 'daftar'}" data-act="akunTab" data-v="daftar">Daftar baru</button><button class="${tab === 'masuk' ? 'on' : ''}" role="tab" aria-selected="${tab === 'masuk'}" data-act="akunTab" data-v="masuk">Sudah member? Masuk</button></div>
    ${tab === 'masuk' && pernah ? '<div class="akun-info">Selamat datang kembali! Emailmu sudah kami isikan, tinggal masukkan sandi.</div>' : ''}</div>`;
  return isi.replace('<div class="auth">', `<div class="auth akun">${bar}`);
};
AFTER.akun = () => AFTER.masuk();   // tombol Google juga dipasang di tab Masuk pada #akun
ACT.akunTab = el => { S.ui.akunTab = el.dataset.v; render(false); };
function keunggulanHTML(P) {
  const nSoal = num(P && P.stat && P.stat.soal), soalTxt = nSoal >= 100 ? (Math.floor(nSoal / 100) * 100).toLocaleString('id-ID') + '+' : '1.600+';
  const poin = a => `<ul class="kg-poin">${a.map(x => `<li>${ic('check_circle', 'fill')}<span>${x}</span></li>`).join('')}</ul>`;
  const op = [['1', '｜五感《ごかん》を｜活用《かつよう》した｜観察《かんさつ》を｜通《とお》して｜情報《じょうほう》を｜集《あつ》める。', 'Pakai semua indra (melihat, mendengar, menyentuh) supaya informasinya lengkap.', 1],
    ['2', '｜一《ひと》つの｜場面《ばめん》に｜限定《げんてい》して｜得《え》られる｜情報《じょうほう》を｜集《あつ》める。', 'Satu situasi saja tidak cukup, karena kondisi lansia bisa berubah-ubah.', 0],
    ['3', '｜初対面《しょたいめん》のときから｜踏《ふ》み｜込《こ》んで｜情報《じょうほう》を｜集《あつ》める。', 'Saat pertama bertemu, bangun rasa percaya dulu. Jangan langsung menanyakan hal pribadi.', 0]];
  const demo1 = `<div class="kg-mock kg-soal" id="kgSoal">
      <div class="kg-mbar"><span class="kg-pill">過去問 第33回 問107</span><button class="kg-tog" data-act="kgTerj">${ic('translate')} <span>Terjemahan ON</span></button></div>
      <div class="kg-q jp">${furi('｜介護福祉職《かいごふくししょく》の｜情報収集《じょうほうしゅうしゅう》に｜関《かん》する｜次《つぎ》の｜記述《きじゅつ》のうち、｜最《もっと》も｜適切《てきせつ》なものを１つ｜選《えら》びなさい。')}</div>
      <div class="kg-id">Mana yang paling tepat tentang cara perawat mengumpulkan informasi?</div>
      ${op.map(o => `<div class="kg-op ${o[3] ? 'ok' : 'ng'}"><span class="kg-mk">${o[3] ? '○' : '×'}</span><div><div class="jp">${o[0]}. ${furi(o[1])}</div><div class="kg-id">${o[2]}</div></div></div>`).join('')}
    </div>`;
  const tk = [['key', 'KATA KUNCI', 'k', '｜残存能力《ざんぞんのうりょく》 = kemampuan yang masih dimiliki lansia.'], ['bolt', 'RUMUS CEPAT', 'r', 'Pilihan "semua dibantu" (すべて｜介助《かいじょ》する) → langsung coret.'],
    ['psychology', 'JEMBATAN INGATAN', 'j', '"Yang masih bisa, biarkan dia lakukan sendiri."'], ['warning', 'AWAS JEBAKAN', 'a', 'Kata すべて / ｜必《かなら》ず hampir selalu SALAH.']];
  const demo2 = `<div class="kg-mock kg-trik"><div class="kg-tkh">💡 TRIK JITU <span>${furi('｜自立支援《じりつしえん》')}</span></div>
      ${tk.map((t, i) => `<div class="kg-tk kg-tk-${t[2]}"><div class="kg-tkt">${ic(t[0], 'fill')} ${i + 1}. ${t[1]}</div><div class="kg-tkb">${furi(t[3])}</div></div>`).join('')}</div>`;
  const demo3 = `<div class="kg-mock kg-fc"><div class="kg-fc-top"><span class="kg-pill">${ic('style', 'fill')} 単元1 · ★ Kata prioritas</span><span class="kg-pill lembut">12 / 47</span></div>
      <button class="kg-kartu" data-act="kgFlip" aria-label="Balik kartu"><div class="kg-kartu-in">
        <div class="kg-sisi depan"><div class="kg-kata jp">${furi('｜残存能力《ざんぞんのうりょく》')}</div><div class="kg-ketuk">${ic('touch_app')} Ketuk untuk membalik</div></div>
        <div class="kg-sisi belakang"><div class="kg-arti">Kemampuan yang masih dimiliki</div><div class="kg-contoh jp">${furi('｜残存能力《ざんぞんのうりょく》を｜活《い》かして｜支援《しえん》する。')}</div><div class="kg-contoh-id">Membantu dengan memanfaatkan kemampuan yang masih ada.</div></div>
      </div></button>
      <div class="kg-fc-btn"><span class="kg-b ng">${ic('replay')} Belum hafal</span><span class="kg-b ok">${ic('check')} Sudah hafal</span></div></div>`;
  const rows = [
    ['01', 'Bedah soal', 'Setiap pilihan dibedah, dengan bahasa Indonesia yang gampang dimengerti', 'Bukan cuma kunci jawaban. Kamu tahu <b>kenapa</b> jawaban itu benar dan kenapa pilihan lain salah.',
      ['Analisa ○× untuk setiap pilihan jawaban', 'Terjemahan Indonesia sederhana, tanpa istilah sulit', 'Furigana & terjemahan bisa dinyalakan/dimatikan'], soalTxt + ' soal dibahas', demo1],
    ['02', 'TRIK JITU', 'Trik menjawab soal: 4 bagian di setiap soal', 'Cara berpikir yang bisa dipakai lagi untuk soal yang mirip, sampai hari ujian.',
      ['<b>Kata kunci</b>: istilah penting & artinya', '<b>Rumus cepat</b>: coret pilihan yang pasti salah', '<b>Jembatan ingatan</b>: kalimat pengingat yang mudah', '<b>Awas jebakan</b>: pola soal yang sering menipu'], '4 bagian di setiap soal', demo2],
    ['03', 'Flash card', 'Hafal kosakata dengan flash card & contoh kalimat', 'Kosakata per 単元 (Unit) dan per 科目, lengkap dengan furigana, arti, dan contoh kalimat dari soal ujian.',
      ['Contoh kalimat + artinya di setiap kata', '★ Kata prioritas yang paling sering keluar', 'Kata yang belum hafal muncul lebih sering'], '3.000+ kosakata', demo3]];
  return `<div class="psec-h kg-h" style="margin-top:44px"><span class="kg-eyebrow">${ic('verified', 'fill')} KEUNGGULAN GOUKAKU PEDIA ID</span><h2>Belajar sampai <span style="color:var(--c-red)">paham</span>, bukan cuma hafal</h2><p>Tiga hal yang membuat belajarmu lebih cepat dan lebih yakin di hari ujian.</p></div>
    <div class="kg-list">${rows.map((r, i) => `<div class="kg-row ${i % 2 ? 'balik' : ''}">
      <div class="kg-teks"><div class="kg-no"><b>${r[0]}</b><span>${r[1]}</span></div><h3>${r[2]}</h3><p>${r[3]}</p>${poin(r[4])}<span class="kg-angka">${ic('analytics', 'fill')} ${r[5]}</span></div>
      <div class="kg-vis">${r[6]}</div></div>`).join('')}</div>
    <div class="kg-cta"><button class="btn btn-red" data-go="coba">${ic('bolt', 'fill')} Coba langsung di Tes Gratis</button><span class="small muted">Tanpa daftar · langsung lihat skormu</span></div>`;
}
ACT.kgTerj = el => { const b = document.getElementById('kgSoal'); if (!b) return; const off = b.classList.toggle('kg-off'); el.querySelector('span').textContent = off ? 'Terjemahan OFF' : 'Terjemahan ON'; };
ACT.kgFlip = el => el.classList.toggle('flip');
R.home = () => {
  S.ui.title = '';
  const P = S.pub;
  if (!P) return `<div class="wrapx mt5"><div class="sk" style="height:320px"></div><div class="grid g3 mt4"><div class="sk" style="height:120px"></div><div class="sk" style="height:120px"></div><div class="sk" style="height:120px"></div></div></div>`;
  const u = P.ujian_utama, hero = P.hero.length ? P.hero : [{ judul: 'Lulus 介護福祉士 dengan TRIK JITU', subjudul: 'Belajar terarah dengan furigana & terjemahan Indonesia.', cta_teks: 'Coba Gratis', cta_link: '#coba' }];
  const slides = hero.map((h, i) => `<div class="slide ${i === 0 ? 'on' : ''}" data-i="${i}">
      <span class="chip" style="background:rgba(255,255,255,.15);color:#BEE9FF">${ic('verified')} Program Persiapan Kaigo Fukushishi</span>
      <h1 class="mt3">${furi(h.judul)}</h1><p class="sub">${furi(h.subjudul || '')}</p>
      <div class="hero-cta mt4">${/paket|coba/i.test(h.cta_link || '#coba') ? `<button class="btn btn-hero putih" data-act="ke" data-to="paket">Lihat Paket ${ic('arrow_forward')}</button>` : `<button class="btn btn-hero putih" data-act="cta" data-link="${esc(h.cta_link)}">${esc(h.cta_teks || 'Lihat')} ${ic('arrow_forward')}</button>`}
        <button class="btn btn-hero merah" data-go="coba">${ic('bolt')}<span class="dua">Tes Gratis<small>langsung lihat skormu</small></span></button></div>
      ${h.gambar_url ? `<img class="slide-img mt4" src="${esc(h.gambar_url)}" alt="${esc(h.judul)}" loading="${i ? 'lazy' : 'eager'}">` : ''}</div>`).join('');
  const kotak = P.brand && P.brand.gambar_kotak;
  const art = `<div class="hero-art" aria-hidden="true"><div class="book" ${kotak ? 'style="padding:0;overflow:hidden"' : ''}>${kotak ? `<img src="${esc(kotak)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block">` : ''}<div style="${kotak ? 'display:none' : 'display:flex;flex-direction:column;gap:10px;padding:20px;height:100%'}">
      <div class="row-b"><span class="chip" style="background:rgba(255,255,255,.18);color:#fff">科目: 介護の基本</span><span class="tiny" style="opacity:.8">Soal #05</span></div>
      <div class="jp" style="font-size:17px;line-height:2.1">${furi('｜尊厳《そんげん》の｜保持《ほじ》と｜自立支援《じりつしえん》について、より｜適切《てきせつ》なものを１つ｜選《えら》びなさい。')}</div>
      <div style="background:rgba(22,163,74,.25);border-radius:10px;padding:8px 10px;font-size:13px">✓ 2. ${furi('｜残存能力《ざんぞんのうりょく》を｜活《い》かし…')}</div>
      <div style="background:rgba(255,255,255,.12);border-radius:10px;padding:8px 10px;font-size:12.5px">\uD83D\uDCA1 <b>TRIK JITU:</b> kata すべて / 必ず hampir selalu SALAH</div>
    </div></div>${stamp('lg')}</div>`;
  const cd = cdKartu(P), side = cd ? `<div class="hero-side">${cd}${kotak ? `<div class="hero-art" aria-hidden="true"><div class="book" style="padding:0;overflow:hidden"><img src="${esc(kotak)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block"></div></div>` : ''}</div>` : art;
  const promo = P.promo.map(p => `<div class="promo-band" id="promo-${esc(p.id)}">
      ${p.gambar ? `<img class="promo-img" src="${esc(p.gambar)}" alt="Gambar promo ${esc(p.judul)}" loading="lazy">` : ''}
      <div class="f1" style="min-width:220px"><span class="chip" style="background:#fff;color:var(--c-red)">${ic('local_fire_department')} PROMO</span>
      <h3 class="mt2" style="color:#fff">${esc(p.judul)}</h3><p class="small" style="opacity:.92">${esc(p.teks)}</p>
      <div class="mt2"><span class="price" style="color:#fff">${rp(p.harga)}</span></div></div>
      <div class="col gap2"><span class="tiny" style="opacity:.9">Promo berakhir dalam</span>${cdBox(p.berakhir, false, '.promo-band')}
      <a class="btn btn-white mt2" href="javascript:void(0)" data-go="daftar" data-id="${esc(p.paket_id)}">Ambil Promo ${ic('arrow_forward')}</a></div></div>`).join('');
  const t = P.pengajar[0];
  const trik = [['KATA KUNCI', 'Kenali kata kunci tiap soal & artinya dalam bahasa Indonesia yang mudah.', 'key'], ['RUMUS CEPAT', 'Cara mencoret pilihan yang pasti salah dalam hitungan detik.', 'bolt'],
  ['JEMBATAN INGATAN', 'Kalimat pengingat yang lucu & mudah diingat sampai hari ujian.', 'psychology'], ['AWAS JEBAKAN', 'Pola soal jebakan yang sering membuat peserta Indonesia keliru.', 'warning']];
  const fitur = [['route', 'Alur Belajar', 'Langkah demi langkah + target mingguan otomatis menuju hari ujian.'], ['picture_as_pdf', 'Materi PDF per 科目', 'Dibaca online dengan furigana — aman & rapi di HP.'],
  ['image', 'Belajar pakai gambar', 'Infografis berfurigana dengan penjelasan sederhana.'], ['style', 'Kosakata + kartu hafalan', 'Kata yang belum hafal muncul lebih sering.'],
  ['quiz', '13 Paket Soal', '過去問 第33〜38回, 練習, dan 模擬試験 bertimer.'], ['videocam', 'Kelas Zoom & rekaman', 'Bedah soal langsung bersama pengajar setiap minggu.']];
  return `
  <section class="hero"><div class="glow" style="width:260px;height:260px;right:-60px;top:-60px;background:rgba(191,230,246,.2)"></div>
    <div class="hero-in"><div><div class="slides" id="slides">${slides}</div>
      ${hero.length > 1 ? `<div class="row mt3"><button class="btn-ico sm" style="color:#fff" data-act="slide" data-d="-1" aria-label="Sebelumnya">${ic('chevron_left')}</button><div class="dots">${hero.map((h, i) => `<button class="${i === 0 ? 'on' : ''}" data-act="slideKe" data-i="${i}" aria-label="Slide ${i + 1}"></button>`).join('')}</div><button class="btn-ico sm" style="color:#fff" data-act="slide" data-d="1" aria-label="Berikutnya">${ic('chevron_right')}</button></div>` : ''}
    </div>${side}</div></section>
  <svg class="wave" viewBox="0 0 1200 40" preserveAspectRatio="none"><path d="M0 20 Q 150 0 300 20 T 600 20 T 900 20 T 1200 20" stroke="currentColor" stroke-width="3" fill="none"/></svg>
  ${alumniStrip(P)}
  ${promo ? `<section class="psec tight" id="promo"><div class="wrapx col gap3">${promo}</div></section>` : ''}
  <section class="psec tight"><div class="wrapx">
    ${P.stat.tampil_halaman === false ? '' : `    <div class="stat-strip"><div class="card"><b>${num(P.stat.murid).toLocaleString('id-ID')}+</b><span class="small muted">Murid</span></div><div class="card"><b>${num(P.stat.lulus).toLocaleString('id-ID')}+</b><span class="small muted">Lulus 合格</span></div><div class="card"><b>${num(P.stat.soal).toLocaleString('id-ID')}+</b><span class="small muted">Soal dibahas</span></div></div>`}
    ${keunggulanHTML(P)}
  </div></section>
  ${t ? `<section class="psec"><div class="wrapx"><div class="psec-h"><h2>Kenali Pengajarmu</h2></div><div class="teacher">
      <div class="teacher-photo">${t.foto_url ? `<img src="${esc(t.foto_url)}" alt="${esc(t.nama)}" loading="lazy">` : esc(String(t.nama || 'G').split(' ').map(x => x[0]).join('').slice(0, 2))}<div style="position:absolute;right:14px;bottom:14px">${stamp()}</div></div>
      <div><span class="chip pale">${esc(t.peran)}</span><h2 class="mt2">${esc(t.nama)}</h2><p class="mt3">${esc(t.pengalaman)}</p>
        <p class="mt2 small"><b>Keahlian:</b> ${furi(t.keahlian)}</p>
        ${P.stat.tampil_pengajar === false ? '' : `<div class="grid g2 mt4" style="max-width:420px"><div class="card center"><b style="font-family:var(--f-head);font-size:26px;color:var(--c-primary-2)">${num(t.jumlah_murid)}+</b><div class="small muted">Murid diajar</div></div><div class="card center"><b style="font-family:var(--f-head);font-size:26px;color:var(--c-red)">${num(t.jumlah_lulus)}+</b><div class="small muted">Murid lulus</div></div></div>`}
        ${t.pesan_singkat ? `<blockquote class="card mt4" style="border-left:4px solid var(--c-primary-2);margin:16px 0 0">“${furi(t.pesan_singkat)}”</blockquote>` : ''}
        <div class="row mt4 wrap"><a class="btn btn-light btn-sm" href="https://www.tiktok.com/@${esc(t.tiktok || 'goukakupedia.id')}" target="_blank" rel="noopener">TikTok @${esc(t.tiktok || 'goukakupedia.id')}</a><a class="btn btn-light btn-sm" href="https://www.instagram.com/${esc(t.instagram || 'goukakupedia.id')}" target="_blank" rel="noopener">Instagram @${esc(t.instagram || 'goukakupedia.id')}</a></div>
      </div></div></div></section>` : ''}
  <section class="psec tight"><div class="wrapx"><div class="band-coba"><div><h2>Coba simulasi ujian gratis</h2><p class="muted mt1">125 soal dalam 2 sesi bertimer (午前 105 menit, 午後 115 menit). Tanpa daftar akun, dan PDF simulasi bisa diunduh gratis.</p></div><button class="btn btn-red" data-go="coba">${ic('play_circle', 'fill')} Mulai Simulasi Gratis</button></div></div></section>
  <section class="psec tight"><div class="wrapx"><div class="band-coba band-kartu"><div><h2>Flash card gratis</h2><p class="muted mt1">Hafalkan kata prioritas dan tokoh yang sering keluar di ujian, lengkap dengan furigana dan arti. Tanpa daftar akun, langsung mulai.</p></div><button class="btn btn-primary" data-go="kartu">${ic('style')} Buka Flash Card</button></div></div></section>
  <section class="psec"><div class="wrapx"><div class="psec-h"><h2>Isi Kelas</h2><p>Semua yang kamu butuhkan dari hari pertama sampai hari ujian.</p></div>
    <div class="grid g3">${fitur.map(f => `<div class="card feat"><div class="ic">${ic(f[0])}</div><div><h3>${furi(f[1])}</h3><p class="small muted mt1">${furi(f[2])}</p></div></div>`).join('')}</div></div></section>
  <section class="psec" id="paket"><div class="wrapx"><div class="psec-h"><h2>Paket & Harga</h2><p>Masa aktif sampai hari ujian angkatanmu. Bayar aman lewat transfer bank, konfirmasi via WhatsApp.</p></div>
    <div class="pkc-grid">${P.paket.map(p => paketCard(p, P)).join('')}</div>
    <div class="pkc-percaya"><span>${ic('payments', 'fill')} Transfer bank</span><span>${ic('chat', 'fill')} Konfirmasi lewat WhatsApp</span><span>${ic('verified', 'fill')} Akun aktif ≤ 1×24 jam</span></div></div></section>
  <section class="psec" id="lulus" style="background:var(--c-surface)"><div class="wrapx"><div class="psec-h"><h2>Bukti Lulus 合格</h2><p>Mereka sudah membuktikannya. Giliranmu berikutnya!</p></div>
    <div class="hscroll">${P.bukti.map(x => `<div class="card" style="background:var(--c-bg)">${x.foto_url ? `<img src="${esc(x.foto_url)}" alt="Bukti lulus ${esc(x.nama_member)}" loading="lazy" style="border-radius:12px;aspect-ratio:4/3;object-fit:cover;width:100%">` : `<div style="aspect-ratio:4/3;border-radius:12px;background:var(--grad-hero);display:flex;align-items:center;justify-content:center">${stamp('lg')}</div>`}
      <div class="row-b mt3"><b>${esc(x.nama_member)}</b><span class="chip red">第${esc(x.ujian_ke)}回 合格</span></div><p class="small muted mt1">${esc(x.cerita_singkat)}</p></div>`).join('')}</div>
    <h3 class="mt5 mb3">Kata Mereka</h3>
    <div class="grid g3">${P.testimoni.map(x => `<div class="card"><div style="color:var(--c-amber)">${'★'.repeat(Math.max(1, Math.min(5, num(x.rating, 5))))}<span style="color:var(--c-line)">${'★'.repeat(5 - Math.max(1, Math.min(5, num(x.rating, 5))))}</span></div><p class="mt2">“${esc(x.isi)}”</p><div class="row mt3"><div class="av">${esc(String(x.nama || '?')[0])}</div><div><b class="small">${esc(x.nama)}</b><div class="tiny muted">${esc(x.asal)}</div></div></div></div>`).join('')}</div></div></section>
  <section class="psec" id="kurikulum"><div class="wrapx"><div class="psec-h"><h2>Kurikulum per 科目</h2><p>13 科目ujian 介護福祉士, dibahas tuntas.</p></div>
    <div class="grid ${P.brand.video ? 'g2' : ''}" style="align-items:start"><div class="acc">${P.kurikulum.map((k, i) => `<details ${i === 0 ? 'open' : ''}><summary><span><span class="chip" style="margin-right:8px">${i + 1}</span><span class="jp">${esc(k.kamoku)}</span></span>${ic('expand_more')}</summary><div class="acc-b">${esc(k.ringkasan)}</div></details>`).join('')}</div>
    ${P.brand.video ? `<div><div class="video-box" id="vbox" data-vid="${esc(P.brand.video)}"><button class="btn btn-white btn-sm vbtn" data-act="suara">${ic('volume_off')} Nyalakan suara</button></div><p class="small muted mt2">Video profil Goukaku Pedia ID</p></div>` : ''}</div></div></section>
  <section class="psec" id="faq"><div class="wrapx" style="max-width:820px"><div class="psec-h"><h2>Pertanyaan Umum</h2></div>
    <div class="acc">${P.faq.map(f => `<details><summary>${esc(f.pertanyaan)}${ic('expand_more')}</summary><div class="acc-b">${md(f.jawaban)}</div></details>`).join('')}</div></div></section>
  <section class="psec"><div class="wrapx"><div class="hero" style="border-radius:24px;padding:32px 20px;text-align:center"><h2 style="color:#fff">Siap meraih 合格?</h2>
    <div class="mt3">${hitungMundurDepan(P)}</div>
    <div class="hero-cta mt5" style="justify-content:center"><button class="btn btn-hero putih" data-act="ke" data-to="paket">Lihat Paket ${ic('arrow_forward')}</button><button class="btn btn-hero merah" data-go="coba">${ic('bolt')}<span class="dua">Tes Gratis<small>langsung lihat skormu</small></span></button></div></div></div></section>`;
};
function paketCard(p, P) {
  const harga = p.promo ? p.promo.harga : p.harga, coret = p.promo ? p.harga : p.harga_coret;
  const hemat = coret > harga && harga > 0 ? Math.round((1 - harga / coret) * 100) : 0;
  const lbl = String(p.label || '').trim(), feat = /terlaris|populer|rekomendasi|favorit|unggulan|best/i.test(lbl);
  const jd = ((P && P.jadwal) || []).find(j => String(j.ujian_ke) === String(p.ujian_ke)), d = jd && toDate(jd.tanggal);
  const target = p.ujian_ke ? `Target ujian 第${esc(p.ujian_ke)}回${d ? ' · ' + BLN[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear() : ''}` : '';
  const isi = (p.isi || []).map(x => { const no = /^\s*(x|✕|×|-)\s+/i.test(x); return `<li class="${no ? 'no' : ''}">${ic(no ? 'close' : 'check', 'fill')}<span>${furi(no ? x.replace(/^\s*(x|✕|×|-)\s+/i, '') : x)}</span></li>`; }).join('');
  return `<article class="pkc ${feat ? 'pkc-feat' : ''}">
    ${feat ? `<div class="pkc-pita">${ic('workspace_premium', 'fill')} ${esc(lbl)}</div>` : ''}
    <div class="pkc-isi">
      <div class="pkc-tags">${target ? `<span class="pkc-tag">${ic('event', 'fill')} ${target}</span>` : ''}${lbl && !feat ? `<span class="pkc-tag lain">${furi(lbl)}</span>` : ''}${p.promo ? `<span class="pkc-tag promo">${ic('local_fire_department', 'fill')} PROMO</span>` : ''}</div>
      <h3 class="pkc-nama">${furi(p.nama)}</h3>
      ${p.deskripsi ? `<p class="pkc-desk">${furi(p.deskripsi)}</p>` : ''}
      <div class="pkc-harga">
        ${hemat ? `<div class="pkc-coret"><s>${rp(coret)}</s><span class="pkc-hemat">Hemat ${hemat}%</span></div>` : ''}
        <div class="pkc-price">${rp(harga)}</div>
        <div class="pkc-sub">Sekali bayar · akses sampai hari ujian</div>
        ${p.promo && p.promo.berakhir ? `<div class="pkc-akhir">${ic('timer', 'fill')} Promo berakhir ${fTgl(p.promo.berakhir)}</div>` : ''}
      </div>
      <button class="btn ${feat ? 'btn-primary' : 'pkc-btn'} btn-block" data-go="daftar" data-id="${esc(p.id)}">Pilih paket ini ${ic('arrow_forward')}</button>
      ${isi ? `<div class="pkc-garis">Yang kamu dapat</div><ul class="pkc-list">${isi}</ul>` : ''}
    </div></article>`;
}
ACT.cta = el => { const l = el.dataset.link || ''; if (l === '#coba') go('coba'); else if (l.charAt(0) === '#') ACT.ke({ dataset: { to: l.slice(1) } }); else if (/^https?:/.test(l)) { const a = document.createElement('a'); a.href = l; a.target = '_blank'; a.rel = 'noopener'; a.click(); } };
/* Slideshow hero: auto 5 detik + geser jari */
let _slideT = null;
function slideKe(i) {
  const sl = $$('#slides .slide'); if (!sl.length) return; i = (i + sl.length) % sl.length;
  sl.forEach((s, k) => s.classList.toggle('on', k === i)); $$('.dots button').forEach((d, k) => d.classList.toggle('on', k === i)); S.ui.slide = i;
}
ACT.slide = el => { slideKe((S.ui.slide || 0) + num(el.dataset.d)); mulaiSlide(); };
ACT.slideKe = el => { slideKe(num(el.dataset.i)); mulaiSlide(); };
function mulaiSlide() { clearInterval(_slideT); if ($$('#slides .slide').length > 1) _slideT = setInterval(() => { if (S.route === 'home' && document.visibilityState === 'visible') slideKe((S.ui.slide || 0) + 1); }, 5000); }
AFTER.home = () => {
  S.ui.slide = 0; mulaiSlide();
  const s = $('#slides'); if (s) { let x0 = null; s.addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true }); s.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) { slideKe((S.ui.slide || 0) + (dx < 0 ? 1 : -1)); mulaiSlide(); } x0 = null; }); }
  // Video profil: autoplay mute saat terlihat
  const vb = $('#vbox');
  if (vb && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(en => { if (en[0].isIntersecting && !vb.querySelector('iframe')) { vb.insertAdjacentHTML('afterbegin', `<iframe id="vprof" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(vb.dataset.vid)}?autoplay=1&mute=1&playsinline=1&rel=0&enablejsapi=1" title="Video profil" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`); io.disconnect(); } }, { threshold: .4 });
    io.observe(vb);
  }
};
ACT.suara = el => {
  const f = $('#vprof'); if (!f) return;
  const on = el.dataset.on !== '1'; el.dataset.on = on ? '1' : '0';
  f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: on ? 'unMute' : 'mute', args: [] }), '*');
  el.innerHTML = ic(on ? 'volume_up' : 'volume_off') + (on ? ' Matikan suara' : ' Nyalakan suara');
};

/* ---------- Coba Gratis ---------- */
R.coba = () => {
  S.ui.title = 'Coba Simulasi Ujian Gratis';
  // Pulihkan setelah refresh: data calon murid + soal yang sedang dikerjakan
  if (!S.coba) {
    const t = LS.get('gp_coba', null);
    S.coba = t && t.lead_id && t.paket ? Object.assign(t, { step: 'pilih' }) : { step: 'form' };
    const q = LS.get('gp_coba_quiz', null);
    if (S.coba.lead_id && q && q.coba && !q.selesai && q.lead_id === S.coba.lead_id) { S.quiz = q; S.coba.step = 'kerja'; }
  }
  const c = S.coba;
  if (c.step === 'form') {
    const j = (S.pub && S.pub.jadwal) || [];
    return `<div class="auth"><div class="card" style="max-width:520px"><span class="chip red">${ic('bolt')} GRATIS</span><h2 class="mt2">Coba Soal Ujian Gratis</h2><p class="muted small mt1">125 soal ujian (午前 dan 午後), sama seperti Bank Soal member: pilih <b>Latihan</b> dengan pembahasan & TRIK JITU langsung, atau <b>Bertimer</b> seperti hari ujian. Isi data singkat untuk memulai.</p>
      ${S.pub && S.pub.brand && S.pub.brand.pdf_coba ? `<a class="btn btn-light btn-block mt3" href="${esc(S.pub.brand.pdf_coba)}" target="_blank" rel="noopener">${ic('download')} Unduh PDF simulasi (gratis)</a>` : ''}
      <form data-form="coba" class="mt4" novalidate>
        <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
        <div class="fld"><label for="cNama">Nama</label><input id="cNama" class="inp" name="nama" required autocomplete="name" placeholder="Nama lengkap"></div>
        <div class="fld"><label for="cWa">Nomor WhatsApp</label><input id="cWa" class="inp" name="no_wa" required inputmode="tel" autocomplete="tel" placeholder="08xx (Indonesia) / 090xx (Jepang)"></div>
        <div class="fld"><label for="cEm">Email <span class="muted">(opsional)</span></label><input id="cEm" class="inp" name="email" type="email" autocomplete="email" placeholder="nama@email.com"></div>
        <div class="grid g2" style="gap:12px"><div class="fld"><label for="cSt">Tinggal di</label><select id="cSt" class="inp" name="status_tinggal"><option>di Indonesia</option><option>di Jepang</option></select></div>
        <div class="fld"><label for="cTg">Target ujian</label><select id="cTg" class="inp" name="target_ujian">${j.map(x => `<option value="${esc(x.ujian_ke)}">${esc(x.nama)}</option>`).join('')}<option value="">Belum tahu</option></select></div></div>
        <label class="chk mb3"><input type="checkbox" name="setuju_wa"><span>Saya bersedia menerima info & promo lewat WhatsApp</span></label>
        <p class="tiny muted mb3">Data kamu dipakai sesuai <a href="javascript:void(0)" data-go="legal" data-id="privasi">Kebijakan Privasi</a>.</p>
        <button class="btn btn-red btn-block" type="submit">Mulai ${ic('arrow_forward')}</button></form></div></div>`;
  }
  if (c.step === 'kerja' && S.quiz && S.quiz.coba) return `<div class="wrapx pub-kuis" style="max-width:1100px;padding-top:12px">${kuisHTML(S.quiz)}</div>`;
  if (c.step === 'hasil') return cobaHasilHTML(c);
  // Pilih cara mengerjakan (seperti kartu paket di Bank Soal)
  const p = c.paket || {}, jml = c.jumlah || {}, nilai = c.nilai || {};
  const sesiList = ['午前', '午後'].filter(s => jml[s]);
  const baris = s => `<div class="sesi-row col gap1" style="border-top:1px solid var(--c-line);padding-top:12px">
      <div class="row-b wrap gap2"><b class="jp">Sesi ${s} · ${s === '午前' ? 'Aパート' : 'Bパート & Cパート'}</b><span class="tiny muted">${jml[s]} soal${nilai[s] ? ` · nilai terakhir <b>${nilai[s].skor}/${nilai[s].total}</b>` : ''}</span></div>
      <div class="row wrap gap2"><button class="btn btn-light btn-sm" data-act="cobaMulai" data-sesi="${s}" data-mode="latihan">${ic('edit_note')} Latihan</button>
        <button class="btn btn-red btn-sm" data-act="cobaMulai" data-sesi="${s}" data-mode="ujian">${ic('timer')} Bertimer ${(c.menit && c.menit[s]) || SESI_MENIT[s]} menit</button></div></div>`;
  return `<div class="wrapx" style="max-width:820px;padding:20px 16px 60px">
    <div class="res-hero" style="text-align:left"><span class="chip" style="background:rgba(255,255,255,.18);color:#fff">${ic('bolt')} GRATIS</span><h2 class="mt2" style="color:#fff">Halo, ${esc(c.nama || 'Kak')}! Pilih cara mengerjakan</h2><p class="mt1" style="opacity:.9">Sama seperti Bank Soal member: latihan santai atau ujian bertimer.</p></div>
    <div class="card col gap2 mt4"><div class="row-b"><span class="chip jp">${esc(p.jenis || '過去問')}</span><span class="chip ok">${sesiList.reduce((t, s) => t + num(jml[s]), 0)} soal</span></div>
      <h3 class="jp">${furi(p.nama || 'Paket simulasi')}</h3>
      ${sesiList.map(baris).join('') || '<p class="small muted">Soal simulasi belum tersedia.</p>'}
      <div class="grid g2 mt2" style="gap:10px"><div class="card" style="background:var(--c-pale);box-shadow:none"><b class="row gap1">${ic('edit_note')} Latihan</b><p class="small muted mt1">Tanpa timer. Setelah menjawab langsung terlihat benar/salah, terjemahan, analisa, dan TRIK JITU.</p></div>
        <div class="card" style="background:var(--c-pale);box-shadow:none"><b class="row gap1">${ic('timer')} Bertimer</b><p class="small muted mt1">Seperti hari ujian: timer berjalan, bisa tandai ragu-ragu. Nilai & pembahasan muncul setelah selesai.</p></div></div></div>
    ${c.pdf ? `<a class="btn btn-light btn-block mt3" href="${esc(c.pdf)}" target="_blank" rel="noopener">${ic('download')} Unduh PDF simulasi (gratis)</a>` : ''}
    <div class="band-coba mt4"><div><h3>Mau semua 13 paket soal + TRIK JITU lengkap?</h3><p class="small muted">Simpan nilaimu dan belajar terarah sampai hari ujian.</p></div><button class="btn btn-primary" data-act="ke" data-to="paket">Lihat Paket</button></div>
    <p class="center mt4"><a href="javascript:void(0)" class="small" data-act="cobaUlang">Bukan ${esc(c.nama || 'kamu')}? Mulai dengan data lain</a></p></div>`;
};
/* Simpan ringkasan Coba Gratis (tanpa soal) supaya bisa dipulihkan setelah refresh */
function simpanCoba() { const c = S.coba; if (c && c.lead_id) LS.set('gp_coba', { lead_id: c.lead_id, nama: c.nama, paket: c.paket, jumlah: c.jumlah, menit: c.menit, pdf: c.pdf, nilai: c.nilai || {} }); }
FORM.coba = (f, d) => kunciTombol(f, async () => {
  if (!d.nama || d.nama.trim().length < 2) return errField(f, 'nama', 'Nama wajib diisi');
  const wa = rapikanWa(d.no_wa); if (!wa) return errField(f, 'no_wa', 'Nomor WA tidak valid. Contoh: 08123456789 (Indonesia) atau 09012345678 (Jepang)');
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return errField(f, 'email', 'Format email tidak valid');
  d.no_wa = wa;
  errField(f);
  try {
    const r = await API.call('p.coba.mulai', Object.assign({}, d, { ringkas: true }));
    if (!r.jumlah) return toast('Server belum diperbarui. Silakan coba lagi nanti.', 'warn');
    S.coba = { step: 'pilih', lead_id: r.lead_id, nama: d.nama.trim().split(' ')[0], paket: r.paket, jumlah: r.jumlah, menit: r.menit, pdf: r.pdf, nilai: {} };
    simpanCoba(); render(true);
  } catch (e) { toast(e.message, 'err'); }
});
const COBA_SOAL = {};
ACT.cobaMulai = async el => {
  const c = S.coba, sesi = el.dataset.sesi, mode = el.dataset.mode === 'ujian' ? 'ujian' : 'latihan';
  const menit = (c.menit && c.menit[sesi]) || SESI_MENIT[sesi] || 105, label = plainJP((c.paket && c.paket.nama) || 'Coba Gratis') + ' · Sesi ' + sesi;
  if (mode === 'ujian' && !await confirmBox(`<b>${esc(label)}</b><br>${menit} menit.<br><br>Timer berjalan seperti ujian asli. Jawaban tersimpan otomatis di HP dan dinilai saat selesai / waktu habis.`, 'Mulai Ujian')) return;
  el.classList.add('loading');
  try {
    const key = sesi + '_' + mode;
    if (!COBA_SOAL[key]) COBA_SOAL[key] = (await API.call('p.coba.sesi', { lead_id: c.lead_id, sesi, mode }, { timeout: 60000 })).soal || [];
    const soal = COBA_SOAL[key];
    if (!soal.length) { el.classList.remove('loading'); return toast('Sesi ini belum berisi soal.', 'warn'); }
    const now = Date.now();
    S.quiz = { coba: true, lead_id: c.lead_id, paket_id: '', sesi, label, jenis: (c.paket && c.paket.jenis) || 'Coba Gratis', mode, soal, idx: 0, jawab: {}, ragu: {}, cek: {},
      mulai: new Date(now).toISOString(), deadline: mode === 'ujian' ? now + menit * 60000 : 0 };
    c.step = 'kerja'; simpanKuis(); render(true);
  } catch (e) { el.classList.remove('loading'); toast(e.message, 'err'); }
};
/* Selesai mengerjakan: latihan dinilai langsung di HP, bertimer dinilai server */
async function cobaSelesai(Q) {
  const c = S.coba; LS.del('gp_coba_quiz');
  const lokal = Q.mode === 'latihan' ? hitungLokal(Q) : null;
  c.kirim = { lead_id: c.lead_id, sesi: Q.sesi, mode: Q.mode, jawaban: Q.jawab };
  c.akhir = lokal ? Object.assign(lokal, { sesi: Q.sesi, mode: Q.mode, label: Q.label, soal: Q.soal }) : { tunggu: true, sesi: Q.sesi, mode: Q.mode, label: Q.label };
  if (lokal) { c.nilai = c.nilai || {}; c.nilai[Q.sesi] = { skor: lokal.skor, total: lokal.total, per: lokal.per_kamoku }; }
  c.step = 'hasil'; S.quiz = null; simpanCoba(); render(true);
  await cobaKirim();
}
async function cobaKirim() {
  const c = S.coba; if (!c || !c.kirim) return;
  try {
    const r = await API.call('p.coba.hasil', c.kirim, { timeout: 60000, silent: true });
    const lama = c.akhir || {};
    c.akhir = Object.assign({ label: lama.label }, r, { sesi: c.kirim.sesi, mode: c.kirim.mode, soal: (r.pembahasan && r.pembahasan.length ? r.pembahasan : lama.soal) || [] });
    c.nilai = c.nilai || {}; c.nilai[c.kirim.sesi] = { skor: r.skor, total: r.total, per: r.per_kamoku || {} };
    c.kirim = null; simpanCoba();
  } catch (e) {
    if (c.akhir && c.akhir.tunggu) { c.akhir.gagal = true; toast(e.message, 'err'); }
  }
  if (S.route === 'coba') render(false);
}
ACT.cobaKirimUlang = () => { const c = S.coba; if (c.akhir) c.akhir.gagal = false; render(false); cobaKirim(); };
function cobaHasilHTML(c) {
  const H = c.akhir || {};
  if (H.tunggu && H.skor === undefined) {
    if (H.gagal) return `<div class="auth"><div class="card center"><h3>Nilai belum terkirim</h3><p class="small muted mt2">Koneksi bermasalah. Jawabanmu masih tersimpan di halaman ini.</p><button class="btn btn-primary btn-block mt4" data-act="cobaKirimUlang">Kirim ulang</button></div></div>`;
    return `<div class="wrapx mt5"><div class="sk" style="height:260px"></div><p class="small muted center mt3">Menghitung nilai…</p></div>`;
  }
  const g = garisNilai(), nilai = c.nilai || {}, lain = H.sesi === '午前' ? '午後' : '午前', m = nilai[lain];
  const salah = Object.keys(H.jawaban || {}).filter(k => String(H.jawaban[k][0]) !== String(H.jawaban[k][1])).length;
  const band = `<div class="band-coba"><div><h3>Mau semua 13 paket soal + 模擬試験 + kelas Zoom?</h3><p class="small muted">Simpan nilaimu dan belajar terarah sampai hari ujian.</p></div><button class="btn btn-primary" data-act="ke" data-to="paket">Lihat Paket</button></div>`;
  return `<div class="wrapx" style="max-width:900px;padding:20px 16px 60px">${hasilSesiHTML({ label: H.label, sesi: H.sesi, per: H.per_kamoku || {}, skor: H.skor, total: H.total, L: g.L, T: g.T, nAwal: num(c.jumlah && c.jumlah['午前']) || 60,
    mitra: m && m.per ? { per: m.per, skor: m.skor, total: m.total } : null,
    catatan: (c.pdf ? `<a class="btn btn-light btn-block" href="${esc(c.pdf)}" target="_blank" rel="noopener">${ic('download')} Unduh PDF simulasi</a>` : '') + band,
    aksi: {
      lanjut: !(m && m.per) && c.jumlah && c.jumlah[lain] ? `<button class="btn btn-red" data-act="cobaMulai" data-sesi="${lain}" data-mode="${H.mode === 'ujian' ? 'ujian' : 'latihan'}">${H.sesi === '午前' ? `Lanjut ke 午後 (mulai No. ${(num(c.jumlah['午前']) || H.total) + 1})` : `Kerjakan 午前 (No. 1–${num(c.jumlah['午前']) || 60})`} ${ic('arrow_forward')}</button>` : '',
      bahas: H.soal && H.soal.length ? `<button class="btn btn-light" data-act="cobaBahas">${ic('menu_book')} Lihat pembahasan ${H.sesi}${salah ? ` (${salah} salah)` : ''}</button>` : '',
      kembali: `<button class="btn btn-ghost" data-act="cobaPilih">Kembali ke pilihan sesi</button>` } })}</div>`;
}
ACT.cobaBahas = () => {
  const c = S.coba, H = c.akhir || {}, jaw = {};
  Object.keys(H.jawaban || {}).forEach(k => { if (H.jawaban[k][0] !== '') jaw[k] = H.jawaban[k][0]; });
  S.quiz = { coba: true, mode: 'review', label: H.label || 'Pembahasan', jenis: 'Pembahasan', soal: H.soal, idx: 0, jawab: jaw, ragu: {}, cek: {} };
  c.step = 'kerja'; render(true);
};
ACT.cobaKeHasil = () => { S.quiz = null; S.coba.step = 'hasil'; render(true); };
ACT.cobaPilih = () => { S.quiz = null; S.coba.step = 'pilih'; render(true); };
ACT.cobaUlang = () => { LS.del('gp_coba'); LS.del('gp_coba_quiz'); Object.keys(COBA_SOAL).forEach(k => delete COBA_SOAL[k]); S.quiz = null; S.coba = { step: 'form' }; render(true); };
AFTER.coba = () => { if (S.coba && S.coba.step === 'kerja') kuisTimer('coba'); };

/* ---------- Daftar ---------- */
/* ---------- FLASH CARD GRATIS (publik, tanpa login) — Des 2026 ----------
 * Dek gratis: ★ Kata prioritas + 👤 Tokoh penting (人物), dari p.kartu.gratis (cache server).
 * Data disimpan di HP (gp_kg) dan diperbarui di latar paling cepat tiap 6 jam.
 * Progres hafalan hanya di HP (gp_kg_stt). Tandai kata sulit = fitur member. */
const KG = { d: LS.get('gp_kg', null), sesi: null, err: '', p: null };
const KG_DEK = {
  pen: { ic: '⭐', w: 'y', lbl: '★ Kata prioritas', jdl: '｜大事《だいじ》な｜言葉《ことば》', sub: 'Kata yang paling sering keluar di ujian' },
  tko: { ic: '👤', w: 'p', lbl: '👤 Tokoh penting', jdl: '｜人物《じんぶつ》', sub: 'Tokoh yang sering keluar di ujian' }
};
const kgStt = () => LS.get('gp_kg_stt', {}) || {};
const kgKata = r => ({ id: r[0], jp: r[1], arti: r[2], cjp: r[3], cid: r[4], img: r[5] });
const kgList = j => ((KG.d && KG.d[j]) || []).map(kgKata);
function kgMuat(paksa) {
  const d = KG.d;
  if (d && !paksa && Date.now() - (d.t || 0) < 6 * 3600e3) return Promise.resolve(d);
  if (KG.p) return KG.p;
  KG.p = API.call('p.kartu.gratis', {}, { silent: !!d }).then(r => {
    if (r && r.aktif === false) KG.d = { aktif: false, t: Date.now() };
    else if (r && Array.isArray(r.pen)) KG.d = Object.assign({ aktif: true }, r, { t: Date.now() });
    LS.set('gp_kg', KG.d); KG.err = ''; return KG.d;
  }).catch(e => { KG.err = (e && e.message) || 'Gagal memuat flash card'; if (!d) throw e; return d; })
    .finally(() => { KG.p = null; });
  return KG.p;
}
function kgPromo(judul) {
  return `<div class="card kg-promo mt4"><span class="chip pale">${ic('workspace_premium')} KHUSUS MEMBER</span>
    <h3 class="mt2">${judul || 'Mau belajar lebih lengkap?'}</h3>
    <ul class="kg-list">
      <li>${ic('style')}<span>Semua kosakata per 単元 (Unit) buku, bukan hanya kata prioritas</span></li>
      <li>${ic('bookmark')}<span>Tandai kata dan soal yang sulit, progres tersimpan di akun</span></li>
      <li>${ic('quiz')}<span>Bank soal 過去問 dengan pembahasan TRIK JITU</span></li>
      <li>${ic('picture_as_pdf')}<span>Materi terjemahan bahasa Indonesia yang mudah dimengerti</span></li></ul>
    <div class="row wrap gap2 mt3"><button class="btn btn-primary" data-go="akun">${ic('how_to_reg')} Daftar member</button><button class="btn btn-light" data-act="ke" data-to="paket">Lihat paket</button><button class="btn btn-light" data-go="coba">${ic('bolt')} Tes Gratis</button></div></div>`;
}
R.kartu = () => {
  S.ui.title = 'Flash Card Gratis';
  const d = KG.d;
  if (!d) {
    if (!KG.err) kgMuat().then(() => rerender('kartu'), () => rerender('kartu'));
    return `<div class="wrapx kg-wrap">${KG.err ? `<div class="card empty">${ic('error')}<p>${esc(KG.err)}</p><button class="btn btn-primary mt3" data-act="kgUlang">Coba lagi</button></div>`
      : '<div class="sk" style="height:130px"></div><div class="grid g2 mt4"><div class="sk" style="height:150px"></div><div class="sk" style="height:150px"></div></div>'}</div>`;
  }
  kgMuat().then(x => { if (x !== d && S.route === 'kartu' && !KG.sesi) render(false); }).catch(() => { });
  if (d.aktif === false) return `<div class="wrapx kg-wrap"><div class="card empty">${ic('info')}<p>Flash card gratis sedang tidak tersedia.</p></div>${kgPromo()}</div>`;
  if (KG.sesi) return kgKartuHTML();
  const stt = kgStt();
  const dek = j => {
    const L = kgList(j); if (!L.length) return '';
    const o = KG_DEK[j], h = L.filter(k => stt[k.id] === 'hafal').length, b = L.filter(k => stt[k.id] === 'belum').length, p = pct(h, L.length);
    const st = p >= 100 ? '<span class="dek-st ok">✓ Selesai</span>' : h || b ? `<span class="dek-st">${h} hafal · ${b} belum</span>` : '<span class="dek-st">Belum dimulai</span>';
    return `<div class="card dek dek-${o.w} hov tap" data-act="kgMulai" data-j="${j}" role="button" tabindex="0" aria-label="${esc(o.lbl)} · ${L.length} ${j === 'tko' ? 'tokoh' : 'kata'}">
      <div class="dek-ic" aria-hidden="true"><span>${o.ic}</span></div>
      <div class="dek-isi"><span class="dek-lbl">${o.lbl}</span><b class="dek-jdl jp">${furi(o.jdl)}</b><span class="dek-sub">${esc(o.sub)}</span>
        <div class="dek-meta"><span class="dek-jml">${L.length} ${j === 'tko' ? 'tokoh' : 'kata'}</span>${st}</div></div>
      <div class="dek-ring" style="--p:${p}"><b>${p}%</b></div></div>`;
  };
  const isi = dek('pen') + dek('tko');
  return `<div class="wrapx kg-wrap">
    <div class="kg-head"><span class="chip red">${ic('bolt')} GRATIS · tanpa daftar</span><h1 class="mt2">Flash Card Gratis</h1>
      <p class="muted mt1">Hafalkan kata dan tokoh yang paling sering keluar di ujian, lengkap dengan furigana, arti, dan contoh kalimat. Satu putaran = 20 kartu.</p></div>
    ${isi ? `<div class="grid g2 dek-grid mt4">${isi}</div><p class="tiny muted mt2">${ic('info')} Progres hafalanmu disimpan di HP ini.</p>` : `<div class="card empty mt4">${ic('info')}<p>Belum ada kartu gratis.</p></div>`}
    ${kgPromo()}</div>`;
};
function kgKartuHTML() {
  const F = KG.sesi, o = KG_DEK[F.j];
  if (F.selesai) {
    const stt = kgStt(), ids = [...new Set(F.deck.map(k => k.id))], h = ids.filter(id => stt[id] === 'hafal').length;
    return `<div class="wrapx kg-wrap"><div class="card center kg-done"><div class="kg-emoji" aria-hidden="true">🎉</div><h2>Satu putaran selesai!</h2>
      <p class="muted mt1">${h} hafal · ${ids.length - h} perlu diulang</p>
      <div class="row wrap gap2 mt4" style="justify-content:center"><button class="btn btn-primary" data-act="kgMulai" data-j="${F.j}">${ic('replay')} Lanjut 20 kartu lagi</button><button class="btn btn-light" data-act="kgKeluar">${ic('arrow_back')} Pilih dek</button></div></div>
      ${kgPromo('Mau semua kosakata per 単元 (Unit) dan bank soal lengkap?')}</div>`;
  }
  const k = F.deck[F.i], s = kgStt()[k.id];
  return `<div class="wrapx kg-wrap"><div style="max-width:620px;margin:0 auto;width:100%" class="col gap3 ${tgCls('kosa')}">
    <div class="row-b"><button class="link" data-act="kgKeluar">${ic('arrow_back')} Pilih dek</button><span class="chip pale">${esc(o.lbl)}</span></div>
    ${togBar('kosa')}
    <div class="row-b"><span class="small muted">${F.i + 1} dari ${F.deck.length} kartu</span><span class="tiny bold" style="color:var(--c-red)">GRATIS</span></div>
    <div class="bar"><i style="width:${pct(F.i + 1, F.deck.length)}%"></i></div>
    <div class="fc-wrap"><div class="fc ${F.flip ? 'flip' : ''}" id="fc" data-act="kgBalik" role="button" aria-label="Balik kartu" tabindex="0">
      <div class="face front"><div class="row"><span class="chip ghost">${s === 'hafal' ? 'Hafal ✓' : s === 'belum' ? 'Belum ↺' : 'Baru'}</span></div>
        <div class="kanji">${furi(k.jp)}</div>
        ${k.cjp ? `<div style="background:var(--c-s1);border-radius:12px;padding:10px 12px"><div class="tiny bold" style="color:var(--c-primary-2)">${ic('menu_book')} CONTOH KALIMAT</div><div class="jp mt1" style="font-size:15px;line-height:2.1">${furi(k.cjp)}</div></div>` : ''}
        <div class="center tiny muted mt3">${ic('touch_app')} Sentuh kartu untuk lihat arti</div></div>
      <div class="face back"><div class="terj"><div class="tiny bold" style="color:var(--c-primary-2);text-transform:uppercase">Arti bahasa Indonesia</div>
        <div style="font-family:var(--f-head);font-size:22px;font-weight:700;color:var(--c-head)" class="mt1">${esc(k.arti)}</div></div>
        <div class="jp mt3" style="font-size:20px;line-height:2.1">${furi(k.jp)}</div>
        ${k.cid ? `<div class="mt3 terj" style="background:var(--c-pale);border-radius:12px;padding:10px 12px"><div class="jp small" style="line-height:2">${furi(k.cjp)}</div><div class="small mt1">${esc(k.cid)}</div></div>` : ''}
        ${k.img ? `<img src="${esc(k.img)}" alt="" class="mt3" style="max-height:120px;object-fit:contain" loading="lazy">` : ''}
        <div class="center tiny muted" style="margin-top:auto">${ic('touch_app')} Sentuh untuk kembali</div></div>
    </div></div>
    <button class="btn btn-light btn-block kd-btn kg-kunci" data-act="kgKunci">${ic('lock')} <span>Tandai kata sulit · khusus member</span></button>
    <div class="row gap2"><button class="btn btn-bad f1" style="min-height:56px" data-act="kgHafal" data-v="belum">${ic('thumb_down')} Belum Hafal</button><button class="btn btn-ok f1" style="min-height:56px" data-act="kgHafal" data-v="hafal">${ic('check_circle')} Sudah Hafal</button></div>
  </div></div>`;
}
ACT.kgMulai = el => {
  const j = el.dataset.j, L = kgList(j), stt = kgStt();
  if (!L.length) return toast('Dek ini belum ada isinya', 'warn');
  const grup = s => acakList(L.filter(k => (stt[k.id] || '') === s));
  KG.sesi = { j, deck: grup('belum').concat(grup(''), grup('hafal')).slice(0, 20), i: 0, flip: false, selesai: false };
  render(true);
};
ACT.kgBalik = () => { const F = KG.sesi; if (!F) return; F.flip = !F.flip; const fc = $('#fc'); if (fc) fc.classList.toggle('flip', F.flip); };
ACT.kgHafal = el => {
  const F = KG.sesi; if (!F || F.selesai) return;
  const k = F.deck[F.i], v = el.dataset.v, st = kgStt();
  st[k.id] = v; LS.set('gp_kg_stt', st);
  if (v === 'belum' && F.deck.length - F.i > 3 && F.deck.length < 30) F.deck.splice(F.i + 3, 0, k); // muncul lagi sebentar lagi
  const fc = $('#fc'); if (fc) fc.classList.add(v === 'hafal' ? 'swipe-r' : 'swipe-l');
  setTimeout(() => { if (F.i < F.deck.length - 1) { F.i++; F.flip = false; } else F.selesai = true; render(F.selesai); }, 180);
};
ACT.kgKeluar = () => { KG.sesi = null; render(true); };
ACT.kgKunci = () => modal(kgPromo('Tandai kata sulit hanya untuk member'), { title: 'Fitur member' });
ACT.kgUlang = () => { KG.err = ''; render(false); };

R.daftar = p => {
  S.ui.title = 'Daftar';
  if (!S.pub) return '<div class="auth"><div class="sk" style="height:400px;width:100%;max-width:520px"></div></div>';
  if (S.daftarOk) { const d = S.daftarOk; return `<div class="auth"><div class="card center" style="max-width:520px">${stamp('lg')}<h2 class="mt4">Pendaftaran tersimpan!</h2>
      <p class="mt2">Pendaftaran paket <b>${esc(d.paket)}</b> sudah kami terima.</p>
      <div class="card mt4" style="background:var(--c-pale);box-shadow:none;text-align:left"><b>Langkah terakhir:</b> klik tombol di bawah untuk chat admin lewat WhatsApp. Admin akan mengirim nomor rekening. Setelah transfer, kirim bukti transfer dan sebutkan email <span class="bold" style="color:var(--c-primary-2)">${esc(d.email)}</span>. Akunmu diaktifkan admin paling lambat <b>1×24 jam</b>, lalu kamu bisa langsung masuk.</div>
      <a class="btn btn-red btn-block mt4" href="${esc(d.link_bayar)}" target="_blank" rel="noopener">${ic('chat')} Bayar lewat WhatsApp</a>
      <button class="btn btn-light btn-block mt2" data-go="masuk">Sudah bayar? Masuk</button></div></div>`; }
  const pk = S.pub.paket, sel = p.id || (pk[1] || pk[0] || {}).id;
  return `<div class="auth"><div class="card" style="max-width:560px"><h2>Daftar Kelas</h2><p class="muted small mt1">Isi data diri, lalu lanjutkan pembayaran lewat transfer bank.</p>
    <form data-form="daftar" class="mt4" novalidate><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="lbl mb2">Pilih paket</div><div class="col gap2 mb4">${pk.map(x => `<label class="card tap row" style="box-shadow:inset 0 0 0 2px ${x.id === sel ? 'var(--c-primary-2)' : 'var(--c-line)'};padding:12px"><input type="radio" name="paket_id" value="${esc(x.id)}" ${x.id === sel ? 'checked' : ''} data-act="pilihPaket" style="accent-color:var(--c-primary);width:20px;height:20px"><div class="f1"><b>${esc(x.nama)}</b><div class="tiny muted">${esc(x.deskripsi)}</div></div><b class="nowrap">${rp(x.promo ? x.promo.harga : x.harga)}</b></label>`).join('')}</div>
      <div class="fld"><label for="dNama">Nama lengkap</label><input id="dNama" class="inp" name="nama" required autocomplete="name"></div>
      <div class="fld"><label for="dEm">Email</label><input id="dEm" class="inp" name="email" type="email" required autocomplete="email"><span class="hint">Pakai email ini juga saat mengonfirmasi pembayaran ke admin.</span></div>
      <div class="fld"><label for="dWa">Nomor WhatsApp</label><input id="dWa" class="inp" name="no_wa" required inputmode="tel" autocomplete="tel" placeholder="08xx (Indonesia) / 090xx (Jepang)"></div>
      <div class="fld"><label for="dPw">Buat sandi</label><input id="dPw" class="inp" name="sandi" type="password" required minlength="8" autocomplete="new-password" placeholder="Minimal 8 karakter"></div>
      <div class="fld"><label for="dSt">Tinggal di</label><select id="dSt" class="inp" name="status_tinggal"><option>di Indonesia</option><option>di Jepang</option></select></div>
      <label class="chk mb2"><input type="checkbox" name="setuju" required><span>Saya setuju dengan <a href="javascript:void(0)" data-go="legal" data-id="syarat">Syarat & Ketentuan</a> dan <a href="javascript:void(0)" data-go="legal" data-id="privasi">Kebijakan Privasi</a></span></label>
      <label class="chk mb4"><input type="checkbox" name="setuju_wa"><span>Saya bersedia menerima info & promo lewat WhatsApp</span></label>
      <button class="btn btn-primary btn-block" type="submit">Daftar & Lanjut Bayar</button>
      <p class="small center mt3">Sudah punya akun? <a href="javascript:void(0)" data-go="masuk">Masuk</a></p></form></div></div>`;
};
ACT.pilihPaket = el => { $$('label.card', el.closest('form')).forEach(l => l.style.boxShadow = 'inset 0 0 0 2px ' + (l.contains(el) ? 'var(--c-primary-2)' : 'var(--c-line)')); };
FORM.daftar = (f, d) => kunciTombol(f, async () => {
  if (!d.paket_id) return toast('Pilih paket dulu', 'warn');
  if (!d.nama || d.nama.trim().length < 2) return errField(f, 'nama', 'Nama wajib diisi');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email || '')) return errField(f, 'email', 'Format email tidak valid');
  const wa = rapikanWa(d.no_wa); if (!wa) return errField(f, 'no_wa', 'Nomor WA tidak valid. Contoh: 08123456789 (Indonesia) atau 09012345678 (Jepang)');
  if (String(d.sandi || '').length < 8) return errField(f, 'sandi', 'Sandi minimal 8 karakter');
  if (!d.setuju) return toast('Centang persetujuan Syarat & Ketentuan dulu ya', 'warn');
  d.no_wa = wa;
  errField(f);
  try { const r = await API.call('p.daftar', d); S.daftarOk = r; LS.set('gp_daftar', r); render(true); }
  catch (e) { if (e.code === 'EMAIL_ADA') { toast(e.message, 'warn'); go('masuk'); } else toast(e.message, 'err'); }
});

/* ---------- Masuk member ---------- */
R.masuk = () => {
  S.ui.title = 'Masuk';
  return `<div class="auth"><div class="card"><div class="center"><div style="display:flex;justify-content:center">${logoMark(56)}</div><h2 class="mt3">Masuk Member</h2><p class="small muted">Lanjutkan belajarmu menuju 合格</p></div>
    <form data-form="masuk" class="mt4" novalidate>
      <div class="fld"><label for="mEm">Email</label><input id="mEm" class="inp" name="email" type="email" required autocomplete="email" value="${esc(LS.get('gp_last_email', ''))}"></div>
      <div class="fld"><label for="mPw">Sandi</label><div style="position:relative"><input id="mPw" class="inp" name="sandi" type="password" required autocomplete="current-password" style="padding-right:48px"><button type="button" class="btn-ico sm" style="position:absolute;right:4px;top:5px" data-act="lihatSandi" aria-label="Lihat sandi">${ic('visibility')}</button></div></div>
      <button class="btn btn-primary btn-block" type="submit">Masuk</button>
      <div class="row-b mt3 small"><a href="javascript:void(0)" data-go="lupa">Lupa sandi?</a><a href="javascript:void(0)" data-go="daftar">Daftar baru</a></div></form>
    <div id="gWrap" class="center mt4" style="display:none"><div class="tiny muted mb2">atau masuk dengan</div><div id="gBtn" style="display:flex;justify-content:center"></div></div>
    <p class="tiny muted center mt4">Satu akun bisa dipakai di maksimal 2 perangkat.</p>
    <div class="center mt3"><a href="javascript:void(0)" class="btn btn-ghost btn-sm" data-go="admin">${ic('admin_panel_settings')} Masuk sebagai Admin</a></div></div></div>`;
};
ACT.lihatSandi = el => { const i = el.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; el.innerHTML = ic(i.type === 'password' ? 'visibility' : 'visibility_off'); };
FORM.masuk = (f, d) => kunciTombol(f, async () => {
  if (!d.email || !d.sandi) return toast('Isi email dan sandi', 'warn');
  try {
    const r = await API.call('p.login', { email: d.email, sandi: d.sandi, device_id: deviceId(), nama_perangkat: deviceName(), dengan_boot: 1 });
    S.auth = { token: r.token, role: 'member', email: r.member.email, nama: r.member.nama }; LS.set('gp_auth', S.auth); LS.set('gp_last_email', r.member.email);
    if (r.boot) { S.boot = null; terapkanBoot(r.boot); }           // server baru: data Beranda ikut dalam login (1 panggilan)
    else {
      S.boot = LS.get('gp_boot_' + r.member.email);
      if (S.boot) { recalcLocal(); muatBoot(true); }               // data lama di HP: tampil dulu, segarkan di latar
      else await muatBoot(false);
    }
    if (!S.auth) return;
    go('m/beranda', {}, { replace: true });
  } catch (e) {
    if (e.code === 'MAKS_PERANGKAT') { const wa = S.pub && S.pub.brand.wa; modal(`<p>${esc(e.message)}</p>${wa ? `<a class="btn btn-ok btn-block mt4" target="_blank" rel="noopener" href="${waLink(wa, 'Halo admin, mohon reset perangkat akun saya: ' + d.email)}">${WA_SVG.replace('<svg', '<svg width="20" height="20"')} Hubungi Admin</a>` : ''}`, { title: 'Batas 2 perangkat' }); }
    else toast(e.message, 'err', 4500);
  }
});

/* ---------- Masuk dengan Google (Google Identity Services) ---------- */
let _gsiLoad = null, _gcid;
function muatGSI() {
  if (_gsiLoad) return _gsiLoad;
  _gsiLoad = new Promise((res, rej) => {
    if (window.google && google.accounts && google.accounts.id) return res();
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.defer = true;
    sc.onload = () => res(); sc.onerror = () => rej(new Error('Gagal memuat Google'));
    document.head.appendChild(sc);
  });
  return _gsiLoad;
}
AFTER.masuk = async () => {
  const wrap = $('#gWrap'), box = $('#gBtn');
  if (!wrap || !box) return;
  try {
    if (_gcid === undefined) { const c = await API.call('p.google.config', {}, { silent: true }); _gcid = c.client_id || ''; }
    if (!_gcid) return;
    await muatGSI();
    google.accounts.id.initialize({ client_id: _gcid, callback: masukGoogle, ux_mode: 'popup' });
    google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: 280 });
    wrap.style.display = '';
  } catch (e) { console.warn('Google Sign-In tidak tersedia:', e); }
};
async function masukGoogle(resp) {
  if (!resp || !resp.credential) return;
  try {
    const r = await API.call('p.google.login', { credential: resp.credential, device_id: deviceId(), nama_perangkat: deviceName(), dengan_boot: 1 });
    S.auth = { token: r.token, role: 'member', email: r.member.email, nama: r.member.nama };
    LS.set('gp_auth', S.auth); LS.set('gp_last_email', r.member.email);
    if (r.boot) { S.boot = null; terapkanBoot(r.boot); }
    else {
      S.boot = LS.get('gp_boot_' + r.member.email);
      if (S.boot) { recalcLocal(); muatBoot(true); }
      else await muatBoot(false);
    }
    if (!S.auth) return;
    go('m/beranda', {}, { replace: true });
  } catch (e) {
    if (e.code === 'MAKS_PERANGKAT') { const wa = S.pub && S.pub.brand.wa; modal(`<p>${esc(e.message)}</p>${wa ? `<a class="btn btn-ok btn-block mt4" target="_blank" rel="noopener" href="${waLink(wa, 'Halo admin, mohon reset perangkat akun saya.')}">${WA_SVG.replace('<svg', '<svg width="20" height="20"')} Hubungi Admin</a>` : ''}`, { title: 'Batas 2 perangkat' }); }
    else toast(e.message, 'err', 5000);
  }
}

/* ---------- Lupa sandi ---------- */
R.lupa = () => {
  S.ui.title = 'Lupa Sandi';
  const st = S.ui.lupa || {};
  return `<div class="auth"><div class="card"><h2>Lupa Sandi</h2><p class="small muted mt1">${st.email ? 'Masukkan kode 6 digit dari WhatsApp dan sandi baru.' : 'Kami kirim kode 6 digit ke WhatsApp yang terdaftar.'}</p>
    ${st.email ? `<form data-form="lupaReset" class="mt4"><input type="hidden" name="email" value="${esc(st.email)}">
      <div class="fld"><label for="lK">Kode 6 digit</label><input id="lK" class="inp" name="kode" inputmode="numeric" maxlength="6" required autocomplete="one-time-code" style="letter-spacing:.4em;font-size:22px;text-align:center"></div>
      <div class="fld"><label for="lP">Sandi baru</label><input id="lP" class="inp" name="sandi" type="password" minlength="8" required autocomplete="new-password"></div>
      <button class="btn btn-primary btn-block" type="submit">Simpan Sandi Baru</button><button type="button" class="btn btn-ghost btn-block mt2" data-act="lupaUlang">Kirim ulang kode</button></form>`
      : `<form data-form="lupaKirim" class="mt4"><div class="fld"><label for="lE">Email akun</label><input id="lE" class="inp" name="email" type="email" required autocomplete="email"></div><button class="btn btn-primary btn-block" type="submit">Kirim Kode</button></form>`}
    <p class="small center mt3"><a href="javascript:void(0)" data-go="masuk">Kembali ke Masuk</a></p></div></div>`;
};
FORM.lupaKirim = (f, d) => kunciTombol(f, async () => { try { const r = await API.call('p.lupa.kirim', d); S.ui.lupa = { email: d.email }; toast(r.pesan, 'ok', 5000); render(); } catch (e) { toast(e.message, 'err'); } });
FORM.lupaReset = (f, d) => kunciTombol(f, async () => { try { const r = await API.call('p.lupa.reset', d); S.ui.lupa = null; toast(r.pesan); go('masuk', {}, { replace: true }); } catch (e) { toast(e.message, 'err'); } });
ACT.lupaUlang = () => { S.ui.lupa = null; render(); };

/* ---------- Halaman legal ---------- */
R.legal = p => {
  const id = p.id || 'syarat', d = (S.ui.legal || {})[id] || LS.get('gp_legal_' + id);
  S.ui.title = d ? d.judul : 'Legal';
  if (!d) { API.call('p.legal', { id }).then(x => { S.ui.legal = Object.assign(S.ui.legal || {}, { [id]: x }); LS.set('gp_legal_' + id, x); rerender('legal'); }).catch(e => toast(e.message, 'err')); return '<div class="wrapx mt5"><div class="sk" style="height:400px"></div></div>'; }
  if (!(S.ui.legal || {})[id]) API.call('p.legal', { id }, { silent: true }).then(x => { S.ui.legal = Object.assign(S.ui.legal || {}, { [id]: x }); LS.set('gp_legal_' + id, x); if (JSON.stringify(x) !== JSON.stringify(d)) rerender('legal'); }).catch(() => { });
  return `<div class="wrapx" style="max-width:820px;padding-top:24px;padding-bottom:24px"><button class="link mb3" data-act="back">${ic('arrow_back')} Kembali</button>
    <div class="card card-lg"><h1 style="font-size:28px">${esc(d.judul)}</h1><p class="tiny muted mt1">Versi ${esc(d.versi)} · diperbarui ${fTgl(d.diperbarui)}</p><div class="mt4" style="line-height:1.75">${md(d.isi)}</div></div></div>`;
};

/* ---------- Login admin ---------- */
R.admin = () => {
  S.ui.title = 'Admin';
  return `<div class="auth"><div class="card"><div class="row">${logoMark(44)}<div><h2 style="font-size:20px">Dashboard Admin</h2><p class="tiny muted">Khusus pengelola Goukaku Pedia ID</p></div></div>
    <form data-form="adminLogin" class="mt4"><div class="fld"><label for="aE">Email admin</label><input id="aE" class="inp" name="email" type="text" inputmode="email" autocapitalize="off" spellcheck="false" required autocomplete="username"></div>
    <div class="fld"><label for="aP">Sandi</label><input id="aP" class="inp" name="sandi" type="password" required autocomplete="current-password"></div>
    <button class="btn btn-primary btn-block" type="submit">Masuk Dashboard</button></form>
    <div class="center mt3"><a href="javascript:void(0)" class="small" data-go="masuk">Bukan admin? Masuk sebagai member</a></div></div></div>`;
};
FORM.adminLogin = (f, d) => kunciTombol(f, async () => {
  try {
    const r = await API.call('p.admin.login', Object.assign(d, { device_id: deviceId() }));
    S.auth = { token: r.token, role: r.role, email: r.email, nama: r.nama }; LS.set('gp_auth', S.auth); LS.set('gp_akt', Date.now());
    await muatAdmin(); go('a/ringkasan', {}, { replace: true });
  } catch (e) { toast(e.message, 'err'); }
});

R.notfound = () => `<div class="auth"><div class="card center empty">${ic('travel_explore')}<h3>Halaman tidak ditemukan</h3><button class="btn btn-primary mt4" data-go="home">Ke Beranda</button></div></div>`;

/* ---------- PWA: tombol pasang aplikasi ---------- */
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; });
ACT.pasangApp = async () => {
  if (S.installEvt) { S.installEvt.prompt(); const r = await S.installEvt.userChoice; if (r.outcome === 'accepted') toast('Aplikasi dipasang \uD83C\uDF89'); S.installEvt = null; render(); return; }
  modal(`<p>Untuk memasang di <b>iPhone</b>: buka di Safari → tombol <b>Bagikan</b> ${ic('ios_share')} → <b>Tambah ke Layar Utama</b>.</p><p class="mt2">Untuk <b>Android</b>: buka di Chrome → menu ⋮ → <b>Instal aplikasi</b>.</p>`, { title: 'Pasang di HP' });
};
/* ============================================================================
 * AREA MEMBER: shell (sidebar desktop + bottom-nav HP), bootstrap komposit,
 * Beranda (countdown + target minggu ini), Belajar (Alur, Materi PDF, Gambar,
 * Kosakata + Flashcard), Zoom, Profil, pengumuman, sambutan, laporkan.
 * ========================================================================== */
const MNAV = [['m/beranda', 'home', 'Beranda'], ['m/belajar', 'auto_stories', 'Belajar'], ['m/soal', 'assignment', 'Bank Soal'], ['m/zoom', 'videocam', 'Zoom'], ['m/riwayat', 'analytics', 'Riwayat'], ['m/profil', 'person', 'Profil']];
const MNAV_ROOT = { 'm/kartu': 'm/belajar', 'm/kuiskata': 'm/belajar', 'm/kuis': 'm/soal', 'm/hasil': 'm/soal' };

/* Sudah dibuka sebagai aplikasi terpasang (PWA)? Bila ya, tombol "Pasang aplikasi" disembunyikan */
const appTerpasang = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };
/* Sidebar laptop: isi halaman Belajar dipecah jadi menu sendiri (HP tetap memakai menu bawah) */
const tglHariIni = () => { try { return new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Tokyo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; } };
function zoomSedangLive(B) { const now = Date.now(); return !!(B && B.zoom.find(z => { const t = toDate(z.mulai); return z.status !== 'selesai' && t && t.getTime() <= now && t.getTime() + num(z.durasi, 60) * 60000 > now; })); }
const cariBox = () => `<div class="gcari" id="gcari"><label class="gcari-in">${ic('search')}<input id="gq" type="search" autocomplete="off" spellcheck="false" placeholder="Cari materi, kosakata, atau soal..." aria-label="Cari materi, kosakata, atau soal"><kbd class="only-d">/</kbd><button type="button" class="btn-ico sm only-m" data-act="cariTutup" aria-label="Tutup pencarian">${ic('close')}</button></label><div class="gcari-hasil" id="gcariHasil" role="listbox" aria-label="Hasil pencarian" hidden></div></div><button class="btn-ico only-m" data-act="cariBuka" aria-label="Cari">${ic('search')}</button>`;
function shellMember(route, body) {
  const B = S.boot, nama = (S.auth && S.auth.nama) || '';
  const aktif = MNAV_ROOT[route] || route, unread = B ? B.pengumuman.filter(p => !S.read[p.id]).length : 0;
  const jad = B && B.jadwal, judul = MNAV.find(x => x[0] === aktif);
  const fokus = route === 'm/kuis', live = zoomSedangLive(B);
  const tabBl = route === 'm/kartu' || route === 'm/kuiskata' ? 'kosakata' : route === 'm/belajar' ? (S.ui.tabBelajar || 'alur') : '';
  let blS = []; try { if (B) blS = blSemuaLangkah(blStruktur()); } catch (e) { console.error(e); }
  const adaGambar = !!B && (B.materi || []).some(m => m.kelompok === 'ilustrasi');
  const mi = (r, ico, label, on, ekstra = '', attr = '') => `<button class="${on ? 'on' : ''}" data-go="${r}" ${attr} ${on ? 'aria-current="page"' : ''}>${ic(ico)}<span>${label}</span>${ekstra}</button>`;
  const mr = r => { const n = MNAV.find(x => x[0] === r); return mi(r, n[1], n[2], aktif === r, r === 'm/zoom' && live ? '<span class="cnt">Live</span>' : ''); };
  const mb = (t, ico, label, ekstra = '') => mi('m/belajar', ico, label, tabBl === t, ekstra, `data-tab="${t}"`);
  const grp = t => `<div class="grp">${t}</div>`;
  const nav = mr('m/beranda')
    + grp('BELAJAR') + mb('alur', 'route', 'Alur Belajar', blS.length ? `<span class="hit">${blS.filter(l => l.done).length}/${blS.length}</span>` : '') + mb('materi', 'menu_book', 'Materi Terjemahan') + (adaGambar ? mb('gambar', 'photo_library', 'Belajar Bergambar') : '')
    + grp('LATIHAN') + mb('kosakata', 'style', 'Flash Card') + mr('m/soal')
    + grp('KELAS') + mr('m/zoom')
    + grp('AKUN') + mr('m/riwayat') + mr('m/profil');
  return `${B && B.profil.pratinjau ? `<div class="preview-bar">Mode pratinjau admin — data tidak disimpan. <a href="javascript:void(0)" data-go="a/ringkasan" style="color:#3d2c06;text-decoration:underline">Kembali ke dashboard</a></div>` : ''}
  <div class="app app-m">
  <aside class="side" aria-label="Navigasi utama"><div><div class="logo">${logoMark(46)}<div>GOUKAKU PEDIA ID<small>Teman Belajar Kamu</small></div></div>
    <nav>${nav}${appTerpasang() ? '' : `<button data-act="pasangApp">${ic('download')}<span>Pasang aplikasi di HP</span></button>`}</nav></div>
    <div class="col gap2"><div class="ucard"><div class="row"><div class="av">${avIsi(fotoSaya(), nama)}</div><div class="f1" style="min-width:0"><b class="trunc" style="display:block">${esc(nama || 'Member')}</b><small>Member${jad ? ' · Target 第' + esc(jad.ujian_ke) + '回' : ''}</small></div></div>
      </div>
    <button class="sbtn keluar" data-act="keluar">${ic('logout')}<span>Keluar</span></button></div></aside>
  <header class="topbar"><div class="topbar-in">
    ${route === 'm/beranda' ? `<div class="only-m">${logoMark(38)}</div><div class="f1 tb-tgl"><span class="only-d">${esc(tglHariIni())}</span><b class="only-d">Selamat belajar</b></div>`
      : `${['m/kuis', 'm/hasil', 'm/kartu', 'm/kuiskata'].indexOf(route) > -1 || !judul ? `<button class="btn-ico" data-act="back" aria-label="Kembali">${ic('arrow_back')}</button>` : ''}<h1 class="tt f1 trunc">${esc(S.ui.title || (judul ? judul[2] : ''))}</h1>`}
    ${fokus || !B ? '' : cariBox()}
    <span id="syncDot" class="sync-dot" title="Tersinkron"></span>
    <button class="btn-ico" data-act="tema" aria-label="Ganti tema">${ic(document.documentElement.dataset.theme === 'dark' ? 'light_mode' : 'dark_mode')}</button>
    <button class="btn-ico" style="position:relative" data-act="bukaNotif" aria-label="Pengumuman">${ic('notifications')}${unread ? `<span class="bell-dot">${unread}</span>` : ''}</button>
    <button class="btn-ico only-d" data-go="m/profil" aria-label="Profil"><div class="av" style="width:32px;height:32px">${avIsi(fotoSaya(), nama)}</div></button>
  </div></header>
  <main class="main"><div class="main-in fadein">${B ? body : skeletonMember()}</div></main>
  ${fokus ? '' : `<nav class="bnav" aria-label="Navigasi bawah">${MNAV.filter(n => n[0] !== 'm/riwayat').map(n => `<button class="${aktif === n[0] ? 'on' : ''}" data-go="${n[0]}">${ic(n[1], aktif === n[0] ? 'fill' : '')}<span>${n[2]}</span></button>`).join('')}</nav>`}
  </div>`;
}

/* ---------- PENCARIAN GLOBAL (materi, kosakata, paket, soal) ----------
 * Ringan: tidak ada panggilan ke server. Data diambil dari S.boot yang sudah
 * dimuat saat login, dan soal dari cache paket yang pernah dibuka di HP ini. */
let _CARI = null, _cariSel = -1;
const kanaJP = s => String(s || '').replace(/｜([^｜《》]+?)《([^》]+?)》/g, '$2').replace(/([㐀-鿿々〆ヵヶ]+)《([^》]+?)》/g, '$2');
/* Kana → romaji sederhana, supaya siswa bisa mencari dengan huruf latin (kaigo, gyakutai) */
const ROMA = (() => {
  const b = 'あa い i う u え e お o か ka き ki く ku け ke こ ko さ sa し shi す su せ se そ so た ta ち chi つ tsu て te と to な na に ni ぬ nu ね ne の no は ha ひ hi ふ fu へ he ほ ho ま ma み mi む mu め me も mo や ya ゆ yu よ yo ら ra り ri る ru れ re ろ ro わ wa を o ん n が ga ぎ gi ぐ gu げ ge ご go ざ za じ ji ず zu ぜ ze ぞ zo だ da ぢ ji づ zu で de ど do ば ba び bi ぶ bu べ be ぼ bo ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ぁ a ぃ i ぅ u ぇ e ぉ o ゔ vu'.replace('あa', 'あ a').split(' ');
  const m = {}; for (let i = 0; i < b.length; i += 2) m[b[i]] = b[i + 1];
  const y = { 'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o' };
  return s => {
    s = String(s || '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
    let o = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i], n = s[i + 1];
      if (c === 'っ') { const r = m[n] || ''; o += r ? (r[0] === 'c' ? 't' : r[0]) : ''; continue; }
      if (c === 'ー') { o += o.slice(-1); continue; }
      if (y[n] && m[c] && m[c].length >= 2 && m[c].slice(-1) === 'i') { const r = m[c]; o += (/^(shi|chi|ji)$/.test(r) ? r.slice(0, -1) : r.slice(0, -1) + 'y') + y[n]; i++; continue; }
      o += m[c] !== undefined ? m[c] : c;
    }
    return o + ' ' + o.replace(/ou/g, 'o').replace(/uu/g, 'u');
  };
})();
function cariIndex() {
  const B = S.boot; if (!B) return null;
  const n = s => String(s || '').toLowerCase();
  const mat = B.materi.map(m => ({ j: 'materi', id: m.id, t: plainJP(m.judul), s: (kamokuMateri(m)[0] || m.kamoku || '') + (m.tipe ? ' · ' + m.tipe.toUpperCase() : ''), h: n(plainJP(m.judul) + ' ' + kanaJP(m.judul) + ' ' + ROMA(kanaJP(m.judul)) + ' ' + (m.kamoku || '')) }));
  const kos = B.kosakata.filter(k => k.jp).map(k => ({ j: 'kosakata', id: k.id, t: plainJP(k.jp), r: kanaJP(k.jp), s: k.arti || '', h: n(plainJP(k.jp) + ' ' + kanaJP(k.jp) + ' ' + ROMA(kanaJP(k.jp)) + ' ' + (k.arti || '') + ' ' + plainJP(k.cjp) + ' ' + (k.cid || '')) }));
  const pk = B.paket_soal.map(p => ({ j: 'paket', id: p.id, t: plainJP(p.nama), s: p.jenis + ' · ' + p.jumlah + ' soal', h: n(plainJP(p.nama) + ' ' + p.jenis) }));
  const soal = [], lihat = {}, pids = {};
  const tambah = (pid, d) => {
    if (!d || !d.soal) return; const p = B.paket_soal.find(x => x.id === pid); if (!p) return; pids[pid] = 1;
    d.soal.forEach(q => { const key = pid + '|' + q.id; if (lihat[key]) return; lihat[key] = 1; const tx = plainJP(q.soal_jp);
      soal.push({ j: 'soal', id: q.id, pid, t: plainJP(p.nama) + ' · No. ' + (q.nomor || ''), s: tx, h: n(tx + ' ' + kanaJP(q.soal_jp) + ' ' + ROMA(kanaJP(q.soal_jp)) + ' ' + (q.soal_id || '') + ' ' + (q.kamoku || '')) }); });
  };
  const pola = /^gp_soal_(.+?)_latihan(?:_.*)?$/;
  Object.keys(SOAL_MEM).forEach(k => { const m = k.match(pola); if (m) tambah(m[1], SOAL_MEM[k]); });
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), m = k && k.match(pola); if (m && !SOAL_MEM[k]) { const c = LS.get(k); if (c && c.d) tambah(m[1], c.d); } } } catch (e) { }
  return { boot: B, grup: [['materi', 'MATERI', 'picture_as_pdf', mat], ['kosakata', 'KOSAKATA', 'style', kos], ['paket', 'PAKET SOAL', 'assignment', pk], ['soal', 'SOAL', 'quiz', soal]], nPaketSoal: Object.keys(pids).length };
}
function cariTandai(teks, q) {
  const t = String(teks || ''), i = q ? t.toLowerCase().indexOf(q) : -1;
  if (i < 0) return esc(t);
  return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length));
}
function cariPotong(teks, q, pjg = 70) {
  const t = String(teks || ''), i = t.toLowerCase().indexOf(q);
  if (t.length <= pjg) return t; if (i < 0) return t.slice(0, pjg) + '…';
  const a = Math.max(0, i - 20); return (a ? '…' : '') + t.slice(a, a + pjg) + (a + pjg < t.length ? '…' : '');
}
function cariJalankan(raw) {
  const box = $('#gcariHasil'); if (!box) return;
  const q = String(raw || '').trim().toLowerCase();
  if (!q) { box.hidden = true; box.innerHTML = ''; return; }
  if (!_CARI || _CARI.boot !== S.boot) _CARI = cariIndex(); if (!_CARI) return;
  const kata = q.split(/\s+/).filter(Boolean), cocok = it => kata.every(k => it.h.indexOf(k) > -1);
  const WARNA = { materi: 'k1', kosakata: 'k3', paket: 'k2', soal: 'k4' };
  let html = '', ada = 0;
  _CARI.grup.forEach(g => {
    const hasil = g[3].filter(cocok).slice(0, g[0] === 'soal' ? 5 : 4); if (!hasil.length) return;
    html += `<div class="gc-grp">${g[1]}</div>`;
    hasil.forEach(it => {
      ada++;
      const sub = g[0] === 'soal' ? cariPotong(it.s, kata[0]) : it.s;
      html += `<button type="button" class="gc-it" role="option" data-act="cariPilih" data-j="${g[0]}" data-id="${esc(it.id)}" ${it.pid ? `data-pid="${esc(it.pid)}"` : ''} data-q="${esc(it.t)}"><span class="gc-ic ${WARNA[g[0]]}">${ic(g[2])}</span><span class="f1" style="min-width:0"><b class="jp">${cariTandai(it.t, kata[0])}${it.r && it.r !== it.t ? ` <small>${cariTandai(it.r, kata[0])}</small>` : ''}</b><small class="trunc">${cariTandai(sub, kata[0])}</small></span></button>`;
    });
  });
  if (!ada) html = `<div class="gc-kosong">Tidak ada hasil untuk "<b>${esc(String(raw).trim())}</b>"</div>`;
  const nP = S.boot.paket_soal.length;
  html += `<div class="gc-cat">${ic('info')}<span>Soal dicari dari ${_CARI.nPaketSoal} dari ${nP} paket yang sudah pernah kamu buka di HP ini.</span></div>`;
  box.innerHTML = html; box.hidden = false; _cariSel = -1;
}
const cariDb = debounce(v => cariJalankan(v), 120);
function cariTutupPanel() { const b = $('#gcariHasil'); if (b) b.hidden = true; }
ACT.cariBuka = () => { document.body.classList.add('cari-on'); const q = $('#gq'); if (q) setTimeout(() => q.focus(), 30); };
ACT.cariTutup = () => { document.body.classList.remove('cari-on'); cariTutupPanel(); const q = $('#gq'); if (q) { q.value = ''; q.blur(); } };
ACT.cariPilih = el => {
  const j = el.dataset.j, id = el.dataset.id, pid = el.dataset.pid, B = S.boot;
  ACT.cariTutup();
  if (j === 'materi') return ACT.bukaMateri({ dataset: { id } });
  if (j === 'kosakata') { S.ui.qKosa = el.dataset.q || ''; S.ui.kamoku = ''; return go('m/belajar', { tab: 'kosakata' }); }
  if (j === 'paket') return go('m/soal');
  if (j === 'soal') {
    const p = B.paket_soal.find(x => x.id === pid);
    if (!p || !p.terbuka) return toast('Paket soal ini belum terbuka untukmu.', 'warn');
    mulaiPaket(pid, 'latihan').then(() => {
      const Q = S.quiz; if (!Q || Q.paket_id !== pid) return;
      const i = Q.soal.findIndex(q => String(q.id) === String(id)); if (i > -1) { Q.idx = i; simpanKuis(); render(true); }
    });
  }
};
document.addEventListener('input', e => { if (e.target && e.target.id === 'gq') cariDb(e.target.value); });
document.addEventListener('focusin', e => { if (e.target && e.target.id === 'gq') { _CARI = cariIndex(); if (e.target.value) cariJalankan(e.target.value); } });
document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('#gcariHasil')) e.preventDefault(); });
document.addEventListener('click', e => { if (!e.target.closest('#gcari') && !e.target.closest('[data-act="cariBuka"]')) cariTutupPanel(); });
document.addEventListener('keydown', e => {
  const ae = document.activeElement, ketik = ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable);
  if (e.key === '/' && !ketik && $('#gq') && window.innerWidth >= 1024 && !$('#ovl')) { e.preventDefault(); $('#gq').focus(); return; }
  if (!e.target || e.target.id !== 'gq') return;
  const it = $$('#gcariHasil .gc-it');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!it.length) return; e.preventDefault();
    _cariSel = (_cariSel + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length;
    it.forEach((b, i) => b.classList.toggle('sel', i === _cariSel)); it[_cariSel].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') { if (it.length) { e.preventDefault(); ACT.cariPilih(it[Math.max(_cariSel, 0)]); } }
  else if (e.key === 'Escape') { e.stopPropagation(); ACT.cariTutup(); }
}, true);
const skeletonMember = () => `<div class="sk" style="height:220px"></div><div class="grid g4"><div class="sk" style="height:110px"></div><div class="sk" style="height:110px"></div><div class="sk" style="height:110px"></div><div class="sk" style="height:110px"></div></div><div class="sk" style="height:180px"></div>`;

/* ---------- Bootstrap: 1 panggilan = seluruh data member ---------- */
async function muatBoot(silent = false) {
  try {
    terapkanBoot(await API.call('m.bootstrap', {}, { silent }));
  } catch (e) { bootGagal(e, silent); }
}
/* Pasang data member (dari m.bootstrap atau dari login 1 panggilan) */
function terapkanBoot(d) {
  {
    const lama = S.boot ? JSON.stringify(S.boot) : '';
    tdGabung(d, S.boot);
    S.boot = d; S.bootAt = Date.now(); recalcLocal();
    if (S.auth) { S.auth.nama = d.profil.nama; LS.set('gp_auth', S.auth); if (!d.profil.pratinjau) LS.set('gp_boot_' + S.auth.email, d); else LS.set('gp_boot_pratinjau', d); }
    if (lama !== JSON.stringify(S.boot) && S.route.startsWith('m/') && S.route !== 'm/kuis') render(false);
    cekSambutan();
    idle(prefetchSoal);
  }
}
function bootGagal(e, silent) {
  {
    if (e.code === 'BERAKHIR' || e.code === 'BELUM_AKTIF') {
      const em = S.auth && S.auth.email; S.auth = null; LS.del('gp_auth'); if (em) LS.del('gp_boot_' + em);
      go('masuk', {}, { replace: true, force: true });
      modal(`<p>${esc(e.message)}</p><button class="btn btn-primary btn-block mt4" data-go="home" onclick="closeModal()">Lihat Paket</button>`, { title: 'Akses belum tersedia' });
    } else if (e.code !== 'AUTH' && (!silent || !S.boot)) toast(e.message, 'err');
  }
}
/* Hitung ulang status alur & target di HP (instan, tanpa menunggu server) */
/* ---------- Kosakata ringan (Des 2026) ----------
 * Saat login server hanya mengirim indeks kecil: id, 科目, 単元, ★ (B.kosakata = {v, g}).
 * Isi kata (bacaan, arti, contoh) diambil per dek saat dibutuhkan lalu disimpan di HP (gp_kosa_d).
 * Server lama (B.kosakata = array lengkap) tetap didukung. */
let KD = LS.get('gp_kosa_d') || { v: '', w: {} };
const _kosaCoba = {};
let _kosaJalan = null;
const KOSA_P = {
  get jp() { const w = KD.w[this.id]; return w ? w[0] || '' : ''; },
  get arti() { const w = KD.w[this.id]; return w ? w[1] || '' : ''; },
  get cjp() { const w = KD.w[this.id]; return w ? w[2] || '' : ''; },
  get cid() { const w = KD.w[this.id]; return w ? w[3] || '' : ''; },
  get img() { const w = KD.w[this.id]; return w ? w[4] || '' : ''; },
  get ada() { return !!KD.w[this.id]; }
};
const kAda = k => ('ada' in k) ? k.ada : true;
function kosaSiap(B) {
  const c = B.kosakata && B.kosakata.g ? B.kosakata : B.kosa_c;
  if (!c || !c.g) { if (!Array.isArray(B.kosakata)) B.kosakata = []; return; }
  if (B.kosa_c === c && Array.isArray(B.kosakata)) return;
  if (KD.v !== c.v) { KD = { v: c.v, w: {} }; LS.set('gp_kosa_d', KD); }
  const arr = [];
  c.g.forEach(g => String(g[3]).split(',').forEach((suf, i) => {
    const k = Object.create(KOSA_P); k.id = g[2] + suf; k.kamoku = g[0]; k.tangen = g[1]; k.penting = String(g[4]).charAt(i) === '1'; arr.push(k);
  }));
  B.kosa_c = c;
  Object.defineProperty(B, 'kosakata', { value: arr, enumerable: false, writable: true, configurable: true });
}
async function kosaMuat(ids) {
  if (!S.boot || !S.boot.kosa_c) return;
  const perlu = [...new Set(ids)].filter(id => !KD.w[id] && !_kosaCoba[id]);
  for (let i = 0; i < perlu.length; i += 800) {
    const part = perlu.slice(i, i + 800);
    const r = await API.call('m.kosa.detail', { ids: part }, { silent: true });
    part.forEach(id => { _kosaCoba[id] = 1; });
    if (r.v && r.v !== KD.v) { KD = { v: r.v, w: {} }; idle(() => muatBoot(true)); }
    Object.assign(KD.w, r.w || {});
  }
  if (perlu.length) LS.set('gp_kosa_d', KD);
}
function kosaPastikan(ids, lalu) {
  if (_kosaJalan) return;
  _kosaJalan = kosaMuat(ids).catch(e => toast((e && e.message) || 'Gagal memuat kosakata', 'err')).finally(() => { _kosaJalan = null; (lalu || (() => render(false)))(); });
}
function recalcLocal() {
  const B = S.boot; if (!B) return;
  kosaSiap(B);
  const mat = {}, pk = {}, zm = {}; B.materi.forEach(m => { if (m.selesai) mat[m.id] = 1; }); B.hasil.forEach(h => pk[h.paket_soal_id] = 1); B.zoom.forEach(z => { if (z.ditonton || z.hadir) zm[z.id] = 1; });
  let tot = 0, dn = 0;
  B.alur.forEach(a => {
    let d = a.selesai;
    if (!d) {
      if (a.tipe_item === 'materi' || a.tipe_item === 'gambar') d = !!mat[a.item_id];
      else if (a.tipe_item === 'paket_soal') d = String(a.item_id).split(',').some(x => pk[x.trim()]);
      else if (a.tipe_item === 'zoom') d = !!zm[a.item_id];
      else if (a.tipe_item === 'kosakata') { const ks = B.kosakata.filter(k => !a.item_id || a.item_id === 'semua' || k.kamoku === a.item_id); d = ks.length > 0 && ks.filter(k => B.kosakata_status[k.id] === 'hafal').length / ks.length >= .8; }
    }
    a.selesai = d; tot += a.bobot; if (d) dn += a.bobot;
  });
  const t = B.target; if (t && t.ada) {
    const peta = {}; B.alur.forEach(a => peta[a.id] = a);
    (t.target || []).forEach(x => { if (peta[x.id]) x.selesai = peta[x.id].selesai; });
    t.progres = tot ? Math.round(dn / tot * 100) : 0; t.langkah_selesai = B.alur.filter(a => a.selesai).length;
  }
}
function langkahBerikut() { const B = S.boot; return B ? B.alur.find(a => !a.selesai) : null; }
/* Buka item yang ditautkan sebuah langkah/target */
function bukaItem(tipe, id) {
  if (tipe === 'materi' || tipe === 'gambar') return ACT.bukaMateri({ dataset: { id } });
  if (tipe === 'kosakata') { S.ui.kamoku = id && id !== 'semua' ? id : ''; return go('m/belajar', { tab: 'kosakata' }); }
  if (tipe === 'paket_soal') { const p = S.boot.paket_soal.find(x => x.id === String(id).split(',')[0].trim()); return p ? mulaiPaket(p.id, p.jenis === '模擬試験' ? 'ujian' : 'latihan') : go('m/soal'); }
  if (tipe === 'zoom') return go('m/zoom');
  if (tipe === 'mogi') { const p = S.boot.paket_soal.find(x => x.jenis === '模擬試験' && x.terbuka); return p ? mulaiPaket(p.id, 'ujian') : go('m/soal'); }
  if (tipe === 'ulang_salah') return ACT.ulangSalah();
  go('m/belajar', { tab: 'alur' });
}
ACT.bukaItem = el => bukaItem(el.dataset.tipe, el.dataset.id);
ACT.lanjut = () => { const l = langkahBerikut(); if (l) bukaItem(l.tipe_item, l.item_id); else go('m/soal'); };

/* ---------- BERANDA ---------- */
R['m/beranda'] = () => {
  S.ui.title = 'Beranda';
  const B = S.boot; if (!B) return '';
  const T = B.target, nxt = langkahBerikut(), ps = B.paket_soal;
  const mogi = B.hasil.filter(h => h.jenis === '模擬試験').slice(-1)[0];
  const dik = ps.filter(p => p.dikerjakan).length, st = streak();
  const tDone = T.ada ? (T.target || []).filter(x => x.selesai).length : 0, tTot = T.ada ? (T.target || []).length : 0;
  const stOk = T.status && (T.status.kode === 'sesuai' || T.status.kode === 'cepat' || T.status.kode === 'akhir');
  const pin = B.pengumuman.filter(p => p.sematkan);
  const zNext = B.zoom.find(z => z.status !== 'selesai' && toDate(z.mulai) && toDate(z.mulai).getTime() + z.durasi * 60000 > Date.now());
  // kartu countdown + target minggu ini (US-17a)
  const cd = `<section class="cd-card" style="order:1" aria-label="Hitung mundur ujian"><div class="glow"></div><div style="position:relative">
    <div class="row-b"><div><div class="tiny" style="color:var(--c-pale);font-weight:800;letter-spacing:.08em;text-transform:uppercase">Target Ujian Nasional</div><div style="font-family:var(--f-head);font-weight:700">${B.jadwal ? esc(B.jadwal.nama) : '介護福祉士'}</div></div>
      ${T.ada && T.status ? `<span class="st-pill ${stOk ? 'ok' : 'warn'}">${esc({ sesuai: 'Sesuai jadwal \uD83D\uDC4D', cepat: 'Lebih cepat \uD83D\uDE80', tertinggal: 'Tertinggal ' + (T.status.kurang || '') + ' langkah', akhir: 'Minggu terakhir \uD83D\uDD25', selesai: 'Selesai' }[T.status.kode] || T.status.teks)}</span>` : ''}</div>
    ${T.ada ? `<p class="small mt2" style="opacity:.9">${esc(T.pesan)}</p>
      <div class="cd-in"><div class="row-b mb2"><b class="row small">${ic('task_alt')} Target Minggu Ini</b><div class="row">${ring(pct(tDone, tTot), 34, 4, `<span style="font-size:10px;color:#75D2FB">${tDone}/${tTot}</span>`, '#75D2FB', 'rgba(255,255,255,.2)')}<span class="tiny" style="color:var(--c-pale)">${pct(tDone, tTot)}% beres</span></div></div>
        <div class="col gap1">${(T.target || []).map(x => `<button class="tgt ${x.selesai ? 'done' : ''}" data-act="bukaItem" data-tipe="${esc(x.tipe_item)}" data-id="${esc(x.item_id)}">${ic(x.selesai ? 'check_circle' : 'radio_button_unchecked', x.selesai ? 'fill' : '')}<span class="t f1 small">${furi(x.judul)}</span>${ic('chevron_right')}</button>`).join('') || `<div class="small" style="opacity:.85">\uD83C\uDF89 Semua langkah selesai! Lanjutkan 模擬試験 dan ulangi soal yang salah.</div>`}</div>
        ${T.status && T.status.kode === 'tertinggal' ? `<div class="tiny mt2" style="color:#FDE68A;font-weight:700">${esc(T.status.teks)}</div>` : ''}<div class="row-b mt3 tiny" style="color:var(--c-pale)"><span>Progres Alur Belajar</span><b>${T.progres}%</b></div><div class="bar mt1" style="background:rgba(255,255,255,.2)"><i style="width:${T.progres}%;background:#75D2FB"></i></div></div>`
      : `<p class="mt3">${esc(T.pesan || 'Tanggal ujian akan diumumkan.')}</p>`}</div></section>`;
  const namaD = esc(((S.auth && S.auth.nama) || B.profil.nama || 'Kamu').split(' ')[0]);
  const sisa = T.ada ? num(T.sisa_hari) : null;
  const hero = `<section class="mhero" aria-label="Sapaan"><div class="mhero-l">
      <span class="mhero-eb">Member aktif${B.jadwal ? ' · 第' + esc(B.jadwal.ujian_ke) + '回' : ''}</span>
      <div class="mhero-sapa"><h1>Halo, ${namaD}!</h1><div class="semangat"><b>Selalu semangat yaaa!!!</b>Aku akan setia menemanimu sampai lulus...</div></div>
      <div class="row wrap gap2 mt4"><button class="btn btn-red" data-act="lanjut">${ic('play_arrow', 'fill')} Lanjut belajar</button><button class="btn mhero-kaca" data-go="m/belajar" data-tab="materi">Lihat materi</button></div></div>
    ${sisa !== null ? `<div class="mhero-cd" aria-label="Hitung mundur ujian">${ring(Math.max(3, Math.min(100, sisa / 730 * 100)), 136, 10, `<b>${sisa}</b><small>hari lagi</small>`, '#F5A623', 'rgba(255,255,255,.16)')}<span class="mhero-tgl">Ujian ${fTgl(T.tanggal)}</span></div>` : ''}
  </section>`;
  const langk = B.alur.filter(a => a.selesai).length, mg = mogi ? pct(mogi.skor, mogi.total) : null;
  const h7 = []; for (let i = 6; i >= 0; i--) { const d = new Date(hariJST() - i * 86400000); h7.push({ k: d.toISOString().slice(0, 10), l: i ? HARI[d.getUTCDay()] : 'Ini' }); }
  B.hasil.forEach(h => { const d = toDate(h.selesai); if (d) { const k = new Date(hariJST(d)).toISOString().slice(0, 10); const x = h7.find(z => z.k === k); if (x) x.on = 1; } });
  const kartuSt = (ico, kls, lbl, val, sub) => `<div class="card mst"><div class="mst-top"><span class="mst-lbl">${lbl}</span><span class="mst-ic ${kls}">${ic(ico)}</span></div><div class="mst-val">${val}</div>${sub}</div>`;
  const stats = `<section style="order:3"><div class="row-b mb2"><h3>Capaian Belajar</h3><span class="tiny muted">Diperbarui otomatis</span></div><div class="mstat2">
    ${kartuSt('route', 'k1', 'Langkah alur', `${langk}<small> / ${B.alur.length}</small>`, `<div class="mst-sub">${T.ada ? T.progres : pct(langk, B.alur.length)}% selesai</div>`)}
    ${kartuSt('assignment', 'k2', 'Paket soal', `${dik}<small> / ${ps.length}</small>`, '<div class="mst-sub">sudah dikerjakan</div>')}
    ${kartuSt('workspace_premium', 'k3', '模擬試験', mg !== null ? mg + '<small>%</small>' : '–', `<div class="mst-sub">${mg === null ? 'Belum dicoba' : mg >= B.garis_aman ? 'Di atas garis aman' : 'Garis aman ' + B.garis_aman + '%'}</div>`)}
    ${kartuSt('local_fire_department', 'k4', 'Daily streak', `${st}<small> hari</small>`, `<div class="week7" aria-label="Aktivitas 7 hari">${h7.map((x, i) => `<span class="${S.act[x.k] || x.on ? 'on' : ''} ${i === 6 ? 'today' : ''}"><i></i>${x.l}</span>`).join('')}</div>`)}
  </div></section>`;
  const peng = pin.length ? `<section style="order:4" class="col gap2">${pin.map(p => `<div class="card row" style="border-left:4px solid var(--c-red);cursor:pointer" data-act="bukaPeng" data-id="${esc(p.id)}">${ic('campaign', 'fill')}<div class="f1"><b class="small">${esc(p.judul)}</b><div class="tiny muted trunc">${esc(p.isi)}</div></div>${ic('chevron_right')}</div>`).join('')}</section>` : '';
  const materiBelajar = B.materi.filter(m => m.kelompok !== 'ringkasan_trik' && m.kelompok !== 'semua_soal');
  const kel = {}; materiBelajar.forEach(m => { const k0 = kamokuMateri(m)[0] || m.kamoku; (kel[k0] = kel[k0] || []).push(m); });
  const materi = `<section style="order:5"><div class="row-b mb2"><h3 class="sec-title">Materi Saya</h3><button class="link small" data-go="m/belajar" data-tab="materi">Semua (${materiBelajar.length})</button></div>
    <div class="grid g3">${Object.keys(kel).slice(0, 3).map((k, i) => { const l = kel[k], d = l.filter(m => m.selesai).length, p = pct(d, l.length); return `<div class="card hov col gap2"><div class="row-b"><span class="chip pale">科目 ${String(B.kamoku.indexOf(k) + 1).padStart(2, '0')}</span><span class="tiny muted">${l.length} materi</span></div>
      <b class="jp" style="font-size:17px">${furi(KANA[k] ? '｜' + k + '《' + KANA[k] + '》' : k)}</b><p class="tiny muted trunc">${esc(l[0].judul)}</p>
      <div class="row-b tiny"><span class="muted">Progres</span><b style="color:var(--c-primary-2)">${p}%</b></div><div class="bar"><i style="width:${p}%"></i></div>
      <div class="row-b mt1"><span class="row tiny muted"><span class="av" style="width:24px;height:24px;font-size:10px;background:var(--c-s2);color:var(--c-primary)">ZS</span>Zainal Sensei</span><button class="play" data-act="bukaMateri" data-id="${esc((l.find(m => !m.selesai) || l[0]).id)}" aria-label="Buka materi">${ic('play_arrow', 'fill')}</button></div></div>`; }).join('') || '<div class="card empty">Belum ada materi.</div>'}</div></section>`;
  const rek = rekomPaket();
  const paket = `<section style="order:6"><div class="row-b mb2"><h3 class="sec-title">${ps.length} Paket Soal</h3><button class="link small" data-go="m/soal">Lihat semua ${ic('arrow_forward')}</button></div>
    <div class="col gap2">${rek.map(p => paketRow(p)).join('')}</div></section>`;
  const zoom = `<section style="order:7" class="card col gap3"><div class="row-b"><span class="row tiny" style="color:var(--c-red);font-weight:800;letter-spacing:.06em">● LIVE BEDAH SOAL</span>${zNext ? `<span class="chip pale">${fTgl(zNext.mulai)}</span>` : ''}</div>
    ${zNext ? `<div class="row"><div class="kbox" style="border-radius:50%">${ic('video_camera_front')}</div><div class="f1"><b>${furi(zNext.judul)}</b><div class="tiny muted">${fWaktu(zNext.mulai)} · ${esc(zNext.pengajar)}</div></div></div>
      ${zoomTombol(zNext)}` : `<p class="small muted">Belum ada jadwal kelas berikutnya. Tonton rekaman kelas sebelumnya.</p><button class="btn btn-light btn-sm" data-go="m/zoom" data-tab="rekaman">${ic('smart_display')} Rekaman</button>`}</section>`;
  // aktivitas 7 hari
  const hari = []; for (let i = 6; i >= 0; i--) { const d = new Date(hariJST() - i * 86400000); hari.push({ k: d.toISOString().slice(0, 10), l: HARI[d.getUTCDay()] }); }
  B.hasil.forEach(h => { const d = toDate(h.selesai); if (d) { const k = new Date(hariJST(d)).toISOString().slice(0, 10); const x = hari.find(z => z.k === k); if (x) x.h = (x.h || 0) + 1; } });
  const val = hari.map(x => (S.act[x.k] || 0) + (x.h || 0) * 3), mx = Math.max(1, ...val), tot = val.reduce((a, b) => a + b, 0);
  const akt = `<section style="order:8" class="card"><div class="row-b"><h3 class="row">${ic('bar_chart')} Aktivitas 7 Hari</h3><span class="chip pale">${tot} aktivitas</span></div>
    <div class="chart-bars">${hari.map((x, i) => `<div class="b"><i class="${val[i] === mx && mx > 0 ? 'hi' : ''}" style="height:${Math.max(6, val[i] / mx * 100)}%">${val[i] === mx && val[i] ? `<span>${val[i]}</span>` : ''}</i><small>${x.l}</small></div>`).join('')}</div>
    <div class="row small mt3" style="background:var(--c-s1);border-radius:10px;padding:8px 10px">${ic('verified', '')}<span>${st ? `Streak <b>${st} hari</b> berturut-turut! Pertahankan \uD83D\uDCAA` : 'Mulai belajar hari ini untuk memulai streak \uD83D\uDD25'}</span></div></section>`;
  return `${hero}<div class="dash"><div class="col gap4 colL">${stats}${materi}${paket}</div><div class="col gap4 colR">${cd}${peng}${zoom}${akt}</div></div>`;
};
/* Susunan beranda HP: urutan kartu mengikuti PRD (countdown paling atas) */
(() => { const s = document.createElement('style'); s.textContent = '@media(max-width:1023px){.dash{display:flex;flex-direction:column}.dash .colL,.dash .colR{display:contents}}'; document.head.appendChild(s); })();
const KANA = { '介護の基本': 'かいごのきほん', '認知症の理解': 'にんちしょうのりかい', '障害の理解': 'しょうがいのりかい', '生活支援技術': 'せいかつしえんぎじゅつ', '人間の尊厳と自立': 'にんげんのそんげんとじりつ', 'こころとからだのしくみ': '', '社会の理解': 'しゃかいのりかい', '医療的ケア': 'いりょうてきケア', '介護過程': 'かいごかてい', '発達と老化の理解': 'はったつとろうかのりかい', 'コミュニケーション技術': 'コミュニケーションぎじゅつ', '人間関係とコミュニケーション': 'にんげんかんけいとコミュニケーション', '総合問題': 'そうごうもんだい' };
function rekomPaket() {
  const B = S.boot, ps = B.paket_soal, out = [];
  const tgt = (B.target.target || []).find(x => x.tipe_item === 'paket_soal' && !x.selesai); if (tgt) { const p = ps.find(x => x.id === tgt.item_id); if (p) out.push(p); }
  ['過去問', '練習', '模擬試験'].forEach(j => { if (out.length < 3) { const p = ps.find(x => x.jenis === j && out.indexOf(x) < 0 && !x.dikerjakan) || ps.find(x => x.jenis === j && out.indexOf(x) < 0); if (p) out.push(p); } });
  return out.slice(0, 3);
}
function paketRow(p) {
  const k = p.jenis === '過去問' ? '過去' : p.jenis === '模擬試験' ? '模擬' : '練習';
  return `<div class="card list-card"><div class="kbox ${p.jenis === '模擬試験' ? 'red' : ''}">${k}</div><div class="f1"><b class="trunc" style="display:block">${furi(p.nama)}</b>
    <div class="tiny ${p.terbaik !== null ? '' : 'muted'}" style="${p.terbaik !== null ? 'color:var(--c-ok);font-weight:700' : ''}">${p.terbaik !== null ? 'Nilai terbaik: ' + p.terbaik + '%' : p.jumlah + ' soal' + (p.jenis === '模擬試験' ? ' · ' + p.durasi + ' menit' : '')}</div></div>
    <button class="btn ${p.dikerjakan ? 'btn-light' : p.jenis === '模擬試験' ? 'btn-red' : 'btn-primary'} btn-sm" data-act="mulai" data-id="${esc(p.id)}" data-mode="${p.jenis === '模擬試験' ? 'ujian' : 'latihan'}" ${p.terbuka ? '' : 'disabled'}>${p.dikerjakan ? 'Ulangi' : p.jenis === '模擬試験' ? 'Uji Coba' : 'Mulai'}</button></div>`;
}

/* ---------- Pengumuman (lonceng) ---------- */
ACT.bukaNotif = () => {
  const B = S.boot; if (!B) return;
  const d = document.createElement('div'); d.className = 'ovl'; d.id = 'drw'; d.style.alignItems = 'stretch';
  d.innerHTML = `<div class="drawer"><div class="row-b" style="padding:16px;padding-top:calc(16px + env(safe-area-inset-top))"><h3>Pengumuman</h3><button class="btn-ico" data-act="tutupDrawer" aria-label="Tutup">${ic('close')}</button></div>
    <div style="overflow:auto;padding:0 16px 24px" class="col gap2">${B.pengumuman.map(p => `<div class="card" ${S.read[p.id] ? '' : 'style="box-shadow:inset 4px 0 0 var(--c-primary-2),var(--sh)"'}><div class="row-b"><b>${esc(p.judul)}</b>${p.sematkan ? `<span class="chip red">${ic('push_pin')}</span>` : ''}</div>${p.gambar ? `<img src="${esc(p.gambar)}" alt="" class="mt2" style="border-radius:10px" loading="lazy">` : ''}<p class="small mt2">${md(p.isi)}</p><div class="tiny muted mt2">${fRel(p.waktu)}</div></div>`).join('') || '<div class="empty">Belum ada pengumuman.</div>'}</div></div>`;
  d.addEventListener('click', e => { if (e.target === d) ACT.tutupDrawer(); });
  $('#layer').appendChild(d);
  B.pengumuman.forEach(p => S.read[p.id] = 1); LS.set('gp_read', S.read);
  const dot = $('.bell-dot'); if (dot) dot.remove();
};
ACT.tutupDrawer = () => { const d = $('#drw'); if (d) d.remove(); };
ACT.bukaPeng = el => { const p = S.boot.pengumuman.find(x => x.id === el.dataset.id); if (!p) return; S.read[p.id] = 1; LS.set('gp_read', S.read); modal(`${p.gambar ? `<img src="${esc(p.gambar)}" alt="" style="border-radius:12px" class="mb3">` : ''}<div style="line-height:1.7">${md(p.isi)}</div>`, { title: esc(p.judul) }); };

/* ---------- BELAJAR ---------- */
const MAT_KAMOKU = ['人間の尊厳と自立', '介護の基本', '社会の理解', '人間関係とコミュニケーション', 'コミュニケーション技術', '生活支援技術', '介護過程', 'こころとからだのしくみ', '発達と老化の理解', '認知症の理解', '障害の理解', '医療的ケア'];
const KELOMPOK_MATERI = { terjemahan: 'MATERI TERJEMAHAN DENGAN BAHASA BAYI', ilustrasi: 'BELAJAR DENGAN ILUSTRASI BERGAMBAR', ringkasan_trik: 'RINGKASAN TRIK JITU', semua_soal: 'SEMUA SOAL' };
/* Urutan 科目: 12 科目 utama dulu, lalu 科目 lain (mis. 総合問題) di belakang */
/* 単元 buku (1–63): [領域, 節, nama 単元, arti Indonesia, nomor 科目 terkait (urutan KAMOKU_RESMI)] — dari 科目別の単元対応表 */
const KAMOKU_RESMI = ['人間の尊厳と自立', '介護の基本', '社会の理解', '人間関係とコミュニケーション', 'コミュニケーション技術', '生活支援技術', 'こころとからだのしくみ', '発達と老化の理解', '認知症の理解', '障害の理解', '医療的ケア', '介護過程'];
const PART_KAMOKU = { A: KAMOKU_RESMI.slice(0, 6), B: KAMOKU_RESMI.slice(6, 11), C: ['介護過程', '総合問題'] };
/* Tampilan dek flash card (Des 2026): gambar emoji per dek, warna per 領域, judul berfurigana. Tanpa unduhan gambar. */
const TANGEN_KANA = [null, "｜個人《こじん》・｜家族《かぞく》", "｜地域社会《ちいきしゃかい》・｜行政組織《ぎょうせいそしき》", "｜人間《にんげん》の｜尊厳《そんげん》と｜人権《じんけん》", "｜権利擁護《けんりようご》", "｜虐待《ぎゃくたい》", "｜社会保障制度《しゃかいほしょうせいど》の｜概要《がいよう》", "｜医療保険《いりょうほけん》", "｜年金保険《ねんきんほけん》", "｜労働関連《ろうどうかんれん》", "｜介護保険《かいごほけん》", "｜社会福祉法関連《しゃかいふくしほうかんれん》", "｜生活保護《せいかつほご》・｜社会手当《しゃかいてあて》", "｜高齢者福祉《こうれいしゃふくし》", "｜障害者福祉《しょうがいしゃふくし》", "｜障害者総合支援法《しょうがいしゃそうごうしえんほう》", "こころの｜発達《はったつ》・｜人格《じんかく》", "｜記憶《きおく》・｜知能《ちのう》・｜学習《がくしゅう》", "｜障害受容《しょうがいじゅよう》・｜適応機制《てきおうきせい》", "｜欲求《よっきゅう》・｜動機《どうき》", "｜人体《じんたい》の｜構造《こうぞう》と｜機能《きのう》", "｜身体《しんたい》の｜成長《せいちょう》と｜発達《はったつ》", "｜加齢《かれい》による｜身体機能《しんたいきのう》の｜変化《へんか》", "｜脳血管疾患《のうけっかんしっかん》", "｜認知症《にんちしょう》", "｜神経疾患《しんけいしっかん》", "｜運動器疾患《うんどうきしっかん》", "｜循環器疾患《じゅんかんきしっかん》", "｜呼吸器疾患《こきゅうきしっかん》", "｜消化器疾患《しょうかきしっかん》", "｜腎《じん》・｜泌尿器疾患《ひにょうきしっかん》", "｜内分泌《ないぶんぴつ》・｜代謝疾患《たいしゃしっかん》", "｜感覚器疾患《かんかくきしっかん》", "｜先天性疾患《せんてんせいしっかん》", "｜感染症《かんせんしょう》", "｜精神疾患《せいしんしっかん》", "｜発達障害《はったつしょうがい》", "リハビリテーション", "｜廃用症候群《はいようしょうこうぐん》・｜褥瘡《じょくそう》", "｜喀痰吸引《かくたんきゅういん》", "｜経管栄養《けいかんえいよう》", "｜在宅医療《ざいたくいりょう》・｜緊急時《きんきゅうじ》の｜対応《たいおう》", "｜社会福祉士及《しゃかいふくししおよ》び｜介護福祉士法《かいごふくししほう》", "｜介護《かいご》の｜基本的視点《きほんてきしてん》", "｜国際生活機能分類《こくさいせいかつきのうぶんるい》（ICF）", "｜食事《しょくじ》の｜介護《かいご》", "｜口腔《こうくう》ケア", "｜入浴《にゅうよく》・｜清潔保持《せいけつほじ》の｜介護《かいご》", "｜排泄《はいせつ》の｜介護《かいご》", "｜着脱《ちゃくだつ》の｜介護《かいご》", "｜移動《いどう》の｜介護《かいご》", "｜福祉用具《ふくしようぐ》", "｜睡眠《すいみん》の｜介護《かいご》", "｜視覚《しかく》・｜聴覚障害者《ちょうかくしょうがいしゃ》の｜介護《かいご》", "｜終末期《しゅうまつき》の｜介護《かいご》", "｜家庭生活《かていせいかつ》の｜経営《けいえい》", "｜食生活《しょくせいかつ》", "｜被服《ひふく》・｜洗濯《せんたく》", "｜住生活《じゅうせいかつ》", "コミュニケーション", "チームマネジメント", "ケアマネジメントと｜介護過程《かいごかてい》", "チームアプローチと｜専門職《せんもんしょく》", "｜記録《きろく》"];
const DEK_EMOJI = [null, "👨‍👩‍👧", "🏘️", "🕊️", "🛡️", "🚫", "🏛️", "🏥", "💴", "💼", "🧓", "⚖️", "🤲", "👵", "♿", "📜", "🌱", "📖", "💭", "🔺", "🔬", "📏", "⏳", "🧠", "🧩", "⚡", "🦴", "❤️", "🌬️", "🥣", "💧", "🍬", "👂", "🧬", "🦠", "🌧️", "🧒", "🏃", "🛏️", "💨", "🍼", "🚑", "🎓", "👐", "🔗", "🍚", "🦷", "🛁", "🚻", "👕", "🚶", "🛠️", "😴", "👓", "🕯️", "🏠", "🥗", "🧺", "🏡", "💬", "👥", "🗺️", "🤝", "📝"];
const DEK_KAMOKU = {"人間の尊厳と自立": ["🕊️", "Martabat manusia dan kemandirian", "b"], "人間関係とコミュニケーション": ["💬", "Hubungan antarmanusia dan komunikasi", "b"], "社会の理解": ["🏛️", "Memahami masyarakat", "b"], "こころとからだのしくみ": ["🧠", "Mekanisme jiwa dan tubuh", "g"], "発達と老化の理解": ["🌱", "Perkembangan dan penuaan", "g"], "認知症の理解": ["🧩", "Memahami demensia", "g"], "障害の理解": ["♿", "Memahami disabilitas", "g"], "医療的ケア": ["💉", "Perawatan medis", "r"], "介護の基本": ["👐", "Dasar-dasar perawatan", "o"], "コミュニケーション技術": ["🗣️", "Teknik komunikasi", "o"], "生活支援技術": ["🛁", "Teknik bantuan kehidupan sehari-hari", "o"], "介護過程": ["🔄", "Proses perawatan", "o"], "総合問題": ["📚", "Soal gabungan (kasus)", "n"], "人物": ["👤", "Tokoh yang sering keluar di ujian", "p"]};
const DEK_WARNA = { '人間と社会': 'b', 'こころとからだのしくみ': 'g', '医療的ケア': 'r', '介護': 'o' };
const RYOIKI_ID = { '人間と社会': 'Manusia dan masyarakat', 'こころとからだのしくみ': 'Mekanisme jiwa dan tubuh', '医療的ケア': 'Perawatan medis', '介護': 'Perawatan' };
const TANGEN = [null,
  ['人間と社会', '社会のしくみ', '個人・家族', 'Individu dan keluarga', [3,4,8]],
  ['人間と社会', '社会のしくみ', '地域社会・行政組織', 'Masyarakat lokal dan organisasi pemerintahan', [2,3,10]],
  ['人間と社会', '人権と権利擁護', '人間の尊厳と人権', 'Martabat manusia dan hak asasi', [1,2,3,6,10]],
  ['人間と社会', '人権と権利擁護', '権利擁護', 'Perlindungan hak', [1,2,3,9,10]],
  ['人間と社会', '人権と権利擁護', '虐待', 'Kekerasan', [1,2,3,10]],
  ['人間と社会', '社会保障制度', '社会保障制度の概要', 'Gambaran sistem jaminan sosial', [2,3]],
  ['人間と社会', '社会保障制度', '医療保険', 'Asuransi kesehatan', [3,7,8,10]],
  ['人間と社会', '社会保障制度', '年金保険', 'Asuransi pensiun', [2,3]],
  ['人間と社会', '社会保障制度', '労働関連', 'Ketenagakerjaan', [2,3]],
  ['人間と社会', '社会保障制度', '介護保険', 'Asuransi perawatan', [2,3,8,9]],
  ['人間と社会', '社会保障制度', '社会福祉法関連', 'Undang-undang kesejahteraan sosial', [3]],
  ['人間と社会', '社会保障制度', '生活保護・社会手当', 'Bantuan hidup dan tunjangan sosial', [3]],
  ['人間と社会', '社会保障制度', '高齢者福祉', 'Kesejahteraan lansia', [2,3]],
  ['人間と社会', '社会保障制度', '障害者福祉', 'Kesejahteraan penyandang disabilitas', [1,2,3,6,10]],
  ['人間と社会', '社会保障制度', '障害者総合支援法', 'UU Dukungan Menyeluruh Penyandang Disabilitas', [2,3,10]],
  ['こころとからだのしくみ', 'こころのしくみ', 'こころの発達・人格', 'Perkembangan jiwa dan kepribadian', [7,8,10]],
  ['こころとからだのしくみ', 'こころのしくみ', '記憶・知能・学習', 'Ingatan, kecerdasan, dan belajar', [7,8,9]],
  ['こころとからだのしくみ', 'こころのしくみ', '障害受容・適応機制', 'Penerimaan disabilitas dan mekanisme penyesuaian', [7,8,9,10]],
  ['こころとからだのしくみ', 'こころのしくみ', '欲求・動機', 'Kebutuhan dan motivasi', [7,8]],
  ['こころとからだのしくみ', 'からだのしくみ', '人体の構造と機能', 'Struktur dan fungsi tubuh', [7,9,11]],
  ['こころとからだのしくみ', 'からだのしくみ', '身体の成長と発達', 'Pertumbuhan dan perkembangan tubuh', [7,8]],
  ['こころとからだのしくみ', 'からだのしくみ', '加齢による身体機能の変化', 'Perubahan fungsi tubuh karena usia', [7,8]],
  ['こころとからだのしくみ', '疾病や障害', '脳血管疾患', 'Penyakit pembuluh darah otak', [5,6,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '認知症', 'Demensia', [2,5,6,7,9]],
  ['こころとからだのしくみ', '疾病や障害', '神経疾患', 'Penyakit saraf', [2,6,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '運動器疾患', 'Penyakit tulang, sendi, dan otot', [6,7,8]],
  ['こころとからだのしくみ', '疾病や障害', '循環器疾患', 'Penyakit jantung dan pembuluh darah', [6,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '呼吸器疾患', 'Penyakit pernapasan', [2,6,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '消化器疾患', 'Penyakit pencernaan', [2,6,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '腎・泌尿器疾患', 'Penyakit ginjal dan saluran kemih', [6,7,8]],
  ['こころとからだのしくみ', '疾病や障害', '内分泌・代謝疾患', 'Penyakit hormon dan metabolisme', [6,7,8]],
  ['こころとからだのしくみ', '疾病や障害', '感覚器疾患', 'Penyakit pancaindra', [2,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '先天性疾患', 'Penyakit bawaan lahir', [10]],
  ['こころとからだのしくみ', '疾病や障害', '感染症', 'Penyakit infeksi', [2,6,10]],
  ['こころとからだのしくみ', '疾病や障害', '精神疾患', 'Gangguan jiwa', [3,5,7,8,9,10]],
  ['こころとからだのしくみ', '疾病や障害', '発達障害', 'Gangguan perkembangan', [7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', 'リハビリテーション', 'Rehabilitasi', [2,7,8,10]],
  ['こころとからだのしくみ', '疾病や障害', '廃用症候群・褥瘡', 'Sindrom kurang gerak dan luka tekan', [6,7,8,10]],
  ['医療的ケア', '医療的ケア', '喀痰吸引', 'Penyedotan dahak', [8,11]],
  ['医療的ケア', '医療的ケア', '経管栄養', 'Pemberian makan lewat selang', [8,11]],
  ['医療的ケア', '医療的ケア', '在宅医療・緊急時の対応', 'Perawatan medis di rumah dan penanganan darurat', [2,6,7,8,11]],
  ['介護', '介護の基本', '社会福祉士及び介護福祉士法', 'UU Pekerja Sosial dan 介護福祉士', [1,2,11]],
  ['介護', '介護の基本', '介護の基本的視点', 'Sudut pandang dasar perawatan', [1,2,3,4,5,6]],
  ['介護', '介護の基本', '国際生活機能分類（ICF）', 'Klasifikasi Fungsi Internasional (ICF)', [2,6,7,10,12]],
  ['介護', '身体介護', '食事の介護', 'Bantuan makan', [2,6,7]],
  ['介護', '身体介護', '口腔ケア', 'Perawatan mulut', [2,6,7]],
  ['介護', '身体介護', '入浴・清潔保持の介護', 'Bantuan mandi dan menjaga kebersihan', [2,6,7]],
  ['介護', '身体介護', '排泄の介護', 'Bantuan buang air', [2,6,7]],
  ['介護', '身体介護', '着脱の介護', 'Bantuan berpakaian', [6,7]],
  ['介護', '身体介護', '移動の介護', 'Bantuan berpindah dan berjalan', [6,7]],
  ['介護', '身体介護', '福祉用具', 'Alat bantu kesejahteraan', [2,3,6,10]],
  ['介護', '身体介護', '睡眠の介護', 'Bantuan tidur', [6,7,8]],
  ['介護', '身体介護', '視覚・聴覚障害者の介護', 'Perawatan orang dengan gangguan penglihatan dan pendengaran', [3,5,6,10]],
  ['介護', '身体介護', '終末期の介護', 'Perawatan menjelang akhir hayat', [2,6,7]],
  ['介護', '生活援助', '家庭生活の経営', 'Pengelolaan kehidupan rumah tangga', [2,3,6]],
  ['介護', '生活援助', '食生活', 'Pola makan', [6,7]],
  ['介護', '生活援助', '被服・洗濯', 'Pakaian dan mencuci', [6]],
  ['介護', '生活援助', '住生活', 'Tempat tinggal', [2,6]],
  ['介護', '相談援助', 'コミュニケーション', 'Komunikasi', [4,5,6]],
  ['介護', '相談援助', 'チームマネジメント', 'Manajemen tim', [2,4]],
  ['介護', '相談援助', 'ケアマネジメントと介護過程', 'Manajemen perawatan dan proses perawatan', [2,3,12]],
  ['介護', '相談援助', 'チームアプローチと専門職', 'Pendekatan tim dan tenaga profesional', [2,3,4,6,8,10,12]],
  ['介護', '相談援助', '記録', 'Pencatatan', [2,5,12]]
];
const noTangen = m => { const x = String((m && m.judul) || '').replace(/《[^》]*》/g, '').match(/^\s*単元\s*(\d{1,2})/); const n = x ? +x[1] : 0; return TANGEN[n] ? n : 0; };
function kamokuMateri(m) { const a = String(m.kamoku || '').split(/[,、，]/).map(s => s.trim()).filter(Boolean), n = noTangen(m); if (n) TANGEN[n][4].forEach(i => a.push(KAMOKU_RESMI[i - 1])); return a.filter((k, i) => a.indexOf(k) === i).sort((x, y) => (KAMOKU_RESMI.indexOf(x) + 99) % 99 - (KAMOKU_RESMI.indexOf(y) + 99) % 99); }
function urutKamoku(data) { const ex = [...new Set(data.map(x => x.kamoku))].filter(k => k && MAT_KAMOKU.indexOf(k) < 0); return MAT_KAMOKU.concat(ex); }
const kanaHead = k => furi(KANA[k] ? '｜' + k + '《' + KANA[k] + '》' : k);
const kanaHeadRaw = k => KANA[k] ? '｜' + k + '《' + KANA[k] + '》' : k;
/* Pengaturan tampilan per layar: terjemahan & furigana (tersimpan di perangkat) */
function tgGet(k) { const d = k === 'soal' ? { terj: false, furi: true } : { terj: true, furi: true }; return Object.assign(d, LS.get('gp_tg_' + k) || {}); }
function tgCls(k) { const t = tgGet(k); return (t.furi ? '' : 'nofuri ') + (t.terj ? '' : 'noterj'); }
function togBar(k, mini) {
  const t = tgGet(k);
  return `<div class="tg-bar${mini ? ' mini' : ''}" role="group" aria-label="Pengaturan tampilan">
    <button class="tg ${t.terj ? 'on' : ''}" aria-pressed="${t.terj}" data-act="togTg" data-k="${k}" data-f="terj">${ic('translate')} Terjemahan ${t.terj ? 'ON' : 'OFF'}</button>
    <button class="tg ${t.furi ? 'on' : ''}" aria-pressed="${t.furi}" data-act="togTg" data-k="${k}" data-f="furi">${ic('text_fields')} Furigana ${t.furi ? 'ON' : 'OFF'}</button></div>`;
}
ACT.togTg = el => { const k = el.dataset.k, t = tgGet(k); t[el.dataset.f] = !t[el.dataset.f]; LS.set('gp_tg_' + k, t); render(false); };

/* ==========================================================================
 * HALAMAN BELAJAR v2 (Pembaruan 2, Des 2026)
 * Alur belajar disusun OTOMATIS dari 単元 yang tersedia (materi terjemahan,
 * flash card, latihan 20 soal) + titik ulang per tahap + persiapan akhir 過去問.
 * Jalur kilat otomatis bila ujian ≤ 120 hari lagi (saat ini 第39回).
 * Langkah dari admin (AlurBelajar) tetap tampil sebagai "Langkah dari Sensei".
 * ========================================================================== */
const BL_TAHAP = [['人間と社会', 'Manusia dan masyarakat'], ['こころとからだのしくみ', 'Jiwa dan tubuh'], ['医療的ケア', 'Perawatan medis'], ['介護', 'Perawatan']];
const blKey = () => 'gp_alur_ok_' + ((S.auth && S.auth.email) || '');
function alurOk() { return LS.get(blKey(), {}) || {}; }
function tandaiAlur(key) {
  if (!key) return; const o = alurOk(); if (o[key]) return;
  o[key] = Date.now(); LS.set(blKey(), o); catatAktivitas();
  if (S.auth && S.auth.role === 'member' && !(S.boot && S.boot.profil && S.boot.profil.pratinjau)) OB.push({ t: 'progres', tipe: 'alur_auto', item_id: key });
}
const blMatUnit = n => (S.boot.materi || []).find(m => m.kelompok === 'terjemahan' && noTangen(m) === n);
const blKosaUnit = n => (S.boot.kosakata || []).filter(k => tgKosa(k) === n);
function blKamUtama(n, m) { const a = String((m && m.kamoku) || '').split(/[,、，]/).map(s => s.trim()).filter(Boolean); return a[0] || KAMOKU_RESMI[(TANGEN[n][4][0] || 3) - 1]; }
function blHafal(list) { const st = S.boot.kosakata_status || {}; return list.length ? list.filter(k => st[k.id] === 'hafal').length / list.length : 0; }
/* Langkah satu 単元: baca → flash card → latihan 20 soal */
function blLangkahUnit(n) {
  const m = blMatUnit(n); if (!m) return [];
  const ok = alurOk(), ks = blKosaUnit(n), kam = blKamUtama(n, m), out = [];
  out.push({ key: 'tg' + n + '-baca', n, tipe: 'baca', judul: `Baca materi 単元${n} (Unit ${n})`, sub: TANGEN[n][3], done: !!m.selesai, act: `data-act="bukaMateri" data-id="${esc(m.id)}"`, ico: 'menu_book', lbl: 'Materi' });
  if (ks.length) { const h = blHafal(ks); out.push({ key: 'tg' + n + '-kosa', n, tipe: 'kosa', judul: `Flash card 単元${n} (Unit ${n}) · ${ks.length} kata`, sub: 'Selesai bila 80% kata sudah hafal', done: h >= .8, info: h ? Math.round(h * 100) + '% hafal' : '', act: `data-act="modeHafalan" data-tg="${n}"`, ico: 'style', lbl: 'Flash card' }); }
  out.push({ key: 'tg' + n + '-soal', n, tipe: 'soal', judul: `Latihan 20 soal ${kam}`, sub: 'Soal acak 科目 terkait, pembahasan langsung', done: !!ok['tg' + n + '-soal'], act: `data-act="alurLatih" data-k="${esc(kam)}" data-key="tg${n}-soal"`, ico: 'quiz', lbl: 'Soal' });
  return out;
}
function blKakomon() {
  const B = S.boot, nomor = p => { const x = String(p.nama || '').match(/第\s*(\d+)\s*回/); return x ? +x[1] : 0; };
  return (B.paket_soal || []).filter(p => p.jenis === '過去問').sort((a, b) => nomor(b) - nomor(a));
}
function blSesiDone(pid, sesi) { return (S.boot.hasil || []).some(h => h.paket_soal_id === pid && sesiDariPer(h.per_kamoku) === sesi); }
/* Seluruh struktur alur (tahap 1–4 dari 単元, tahap 5 persiapan akhir) */
function blStruktur() {
  const ok = alurOk(), tahap = BL_TAHAP.map((t, i) => {
    const semua = []; for (let n = 1; n < TANGEN.length; n++) if (TANGEN[n] && TANGEN[n][0] === t[0]) semua.push(n);
    const ada = semua.filter(n => blMatUnit(n)), units = ada.map(n => ({ n, langkah: blLangkahUnit(n) }));
    const langkah = [].concat(...units.map(u => u.langkah));
    const cek = units.length ? { key: 'cek' + (i + 1), tipe: 'cek', judul: `Titik ulang Tahap ${i + 1}`, sub: 'Ulangi soal yang salah dari latihanmu', done: !!ok['cek' + (i + 1)], buka: langkah.every(l => l.done), act: `data-act="alurCek" data-key="cek${i + 1}"`, ico: 'replay', lbl: 'Checkpoint' } : null;
    return { no: i + 1, ryo: t[0], id: t[1], dari: semua[0], sampai: semua[semua.length - 1], semua, units, langkah: cek ? langkah.concat([cek]) : langkah, kurang: semua.length - ada.length };
  });
  const akhir = [];
  blKakomon().forEach(p => ['午前', '午後'].forEach(s => akhir.push({ key: 'kk-' + p.id + s, tipe: 'paket', judul: `${plainJP(p.nama)} · Sesi ${s}`, sub: s === '午前' ? 'Aパート · bertimer 105 menit' : 'Bパート + Cパート · bertimer 115 menit', done: blSesiDone(p.id, s), act: `data-act="lanjutSesi" data-id="${esc(p.id)}" data-sesi="${s}" data-mode="ujian"`, ico: 'timer', lbl: '過去問' })));
  (S.boot.paket_soal || []).filter(p => p.jenis === '模擬試験').forEach(p => akhir.push({ key: 'mg-' + p.id, tipe: 'paket', judul: plainJP(p.nama), sub: 'Simulasi ujian bertimer', done: (S.boot.hasil || []).some(h => h.paket_soal_id === p.id), act: `data-act="mulai" data-id="${esc(p.id)}" data-mode="ujian"`, ico: 'workspace_premium', lbl: '模擬試験' }));
  return { tahap, akhir };
}
function blSemuaLangkah(st) { return [].concat(...st.tahap.map(t => t.langkah), st.akhir); }
function blUjian() { const j = (S.boot && S.boot.jadwal) || null; const d = j ? sisaHari(j.tanggal) : null; return { j, hari: d }; }
function blJalur() {
  const pilih = S.ui.jalur || LS.get('gp_jalur', ''); if (pilih) return pilih;
  const u = blUjian(); return u.hari !== null && u.hari >= 0 && u.hari <= 120 ? 'kilat' : 'reguler';
}
ACT.jalur = el => { S.ui.jalur = el.dataset.v; LS.set('gp_jalur', el.dataset.v); render(false); };
ACT.alurLatih = async el => {
  const kam = el.dataset.k;
  try { const soal = await lengkapiKasus(await API.call('m.soal.acak', { kamoku: kam, n: 20 }) || []); if (!soal.length) return toast('Belum ada soal untuk 科目 ini', 'warn'); S.alurNext = el.dataset.key; mulaiLatihanBebas(soal, 'Latihan ' + kam, 'acak'); } catch (e) { toast(e.message, 'err'); }
};
ACT.alurCek = el => { const ids = (S.boot.salah || []); if (!ids.length) { tandaiAlur(el.dataset.key); toast('Belum ada soal yang salah. Titik ulang selesai 👍'); return render(false); } S.alurNext = el.dataset.key; ACT.ulangSalah(); };
/* Hari Senin minggu ini (JST) dan format rentang tanggal */
function blSenin(t = hariJST()) { const d = new Date(t), w = (d.getUTCDay() + 6) % 7; return t - w * 86400000; }
function blRentang(a, b) { const x = new Date(a), y = new Date(b); return x.getUTCMonth() === y.getUTCMonth() ? `${x.getUTCDate()}–${y.getUTCDate()} ${BLN[y.getUTCMonth()]}` : `${x.getUTCDate()} ${BLN[x.getUTCMonth()]}–${y.getUTCDate()} ${BLN[y.getUTCMonth()]}`; }
function blStep(l, i, nowKey, target) {
  const cls = l.done ? 'done' : l.key === nowKey ? 'now' : '', kunci = l.tipe === 'cek' && !l.buka && !l.done;
  return `<div class="bl-st ${cls} ${l.tipe === 'cek' ? 'cek' : ''}"><div class="bul">${l.done ? ic('check') : l.tipe === 'cek' ? ic('replay') : i}</div><div class="isi"><div class="tx"><b class="jp">${furi(l.judul)}</b>${l.sub ? `<span class="small muted">${esc(l.sub)}</span>` : ''}
    <div class="meta"><span class="chip ${l.tipe === 'cek' ? 'red' : 'pale'}">${ic(l.ico)} ${l.lbl}</span>${l.done ? `<span class="chip ok">${l.info || 'Selesai'}</span>` : l.info ? `<span class="chip ghost">${l.info}</span>` : ''}${!l.done && target && target[l.key] ? '<span class="chip amber">Target minggu ini</span>' : ''}</div></div>
    ${kunci ? `<button class="btn btn-light btn-sm" disabled>${ic('lock_clock')} Terbuka nanti</button>` : `<button class="btn ${l.done ? 'btn-light' : l.key === nowKey ? 'btn-red' : 'btn-light'} btn-sm" ${l.act}>${l.done ? 'Ulangi' : l.key === nowKey ? ic('play_arrow') + ' Lanjut' : 'Mulai'}</button>`}</div></div>`;
}
/* Gambar tiga langkah belajar */
const BL_ART = {
  baca: '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 110" preserveAspectRatio="xMidYMid slice"><rect width="200" height="110" fill="#e8f0ff"/><circle cx="166" cy="24" r="11" fill="#ffd27a"/><path d="M48 30Q74 20 100 34Q126 20 152 30V92Q126 82 100 96Q74 82 48 92Z" fill="#001A9C"/><path d="M54 28Q78 20 98 34V88Q78 76 54 84Z" fill="#fff"/><path d="M146 28Q122 20 102 34V88Q122 76 146 84Z" fill="#fff"/><rect x="62" y="40" width="26" height="4" rx="2" fill="#F5A623"/><rect x="62" y="50" width="28" height="4" rx="2" fill="#b9c7ee"/><rect x="62" y="60" width="28" height="4" rx="2" fill="#b9c7ee"/><rect x="62" y="70" width="20" height="4" rx="2" fill="#b9c7ee"/><rect x="110" y="40" width="26" height="4" rx="2" fill="#C2090A"/><rect x="110" y="50" width="28" height="4" rx="2" fill="#b9c7ee"/><rect x="110" y="60" width="28" height="4" rx="2" fill="#b9c7ee"/><rect x="110" y="70" width="20" height="4" rx="2" fill="#b9c7ee"/></svg>',
  kosa: '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 110" preserveAspectRatio="xMidYMid slice"><rect width="200" height="110" fill="#e8f0ff"/><rect x="44" y="24" width="62" height="74" rx="9" fill="#F5A623" transform="rotate(-12 75 61)"/><rect x="100" y="24" width="62" height="74" rx="9" fill="#0550E6" transform="rotate(12 131 61)"/><rect x="69" y="14" width="64" height="82" rx="10" fill="#fff" stroke="#001A9C" stroke-width="3"/><text x="101" y="62" text-anchor="middle" font-size="32" font-weight="700" fill="#001A9C" font-family="sans-serif">語</text><rect x="84" y="74" width="34" height="4" rx="2" fill="#b9c7ee"/><circle cx="166" cy="24" r="10" fill="#E8556D"/></svg>',
  soal: '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 110" preserveAspectRatio="xMidYMid slice"><rect width="200" height="110" fill="#e8f0ff"/><rect x="56" y="14" width="78" height="88" rx="9" fill="#001A9C"/><rect x="62" y="22" width="66" height="74" rx="5" fill="#fff"/><rect x="80" y="8" width="30" height="14" rx="5" fill="#F5A623"/><circle cx="74" cy="40" r="6" fill="#16A34A"/><path d="M71 40l2 2 4-4" stroke="#fff" stroke-width="2" fill="none"/><rect x="86" y="38" width="34" height="4" rx="2" fill="#b9c7ee"/><circle cx="74" cy="58" r="6" fill="#16A34A"/><path d="M71 58l2 2 4-4" stroke="#fff" stroke-width="2" fill="none"/><rect x="86" y="56" width="34" height="4" rx="2" fill="#b9c7ee"/><circle cx="74" cy="76" r="6" fill="#DCE3F5"/><path d="M71 76l2 2 4-4" stroke="#fff" stroke-width="2" fill="none"/><rect x="86" y="74" width="34" height="4" rx="2" fill="#b9c7ee"/><g transform="rotate(35 152 60)"><rect x="146" y="26" width="13" height="56" rx="3" fill="#F5A623"/><path d="M146 82h13l-6.500 14z" fill="#f6c9a0"/><rect x="146" y="26" width="13" height="10" rx="3" fill="#E8556D"/></g></svg>'
};
/* Kartu satu 単元: unit yang sedang dipelajari terbuka, unit lain diringkas satu baris */
function blUnitKartu(u, nxt, target) {
  const n = u.n, selesai = u.langkah.filter(l => l.done).length, semua = selesai === u.langkah.length;
  const kini = !!nxt && nxt.n === n, pilih = S.ui['blU' + n], buka = pilih === undefined ? kini : pilih;
  const art = UNIT_ART[n] || '', tgt = u.langkah.some(l => !l.done && target[l.key]);
  const status = semua ? 'selesai' : selesai ? `${selesai} dari ${u.langkah.length} langkah` : 'belum mulai';
  const kepala = `<span class="bl-u-art">${art}</span><span class="tx"><b class="jp">単元${n} ${furi(TANGEN_KANA[n] || TANGEN[n][2])}${bintangUnit(n)}</b><span class="small muted">Unit ${n} · ${esc(TANGEN[n][3])}${buka ? '' : ' · ' + status}</span></span>`;
  const atribut = `data-act="blUnit" data-n="${n}" data-o="${buka ? 1 : 0}" aria-expanded="${buka}"`;
  if (!buka) return `<button class="bl-u ${semua ? 'done' : ''}" ${atribut}>${kepala}${tgt ? '<span class="chip amber bl-u-tgt">Target minggu ini</span>' : ''}<span class="bl-u-dots" aria-hidden="true">${u.langkah.map(l => `<i class="${l.done ? 'ok' : ''}"></i>`).join('')}</span><span class="bl-u-chev">${ic('chevron_right')}</span></button>`;
  const isi = u.langkah.map((l, i) => {
    const now = !!nxt && l.key === nxt.key;
    const nama = l.tipe === 'baca' ? 'Baca materi' : l.tipe === 'kosa' ? 'Flash card' : 'Latihan soal';
    const ket = l.tipe === 'baca' ? 'Pahami isinya dulu' : l.tipe === 'kosa' ? `${blKosaUnit(n).length} kata · hafal 80%` : `20 soal ${blKamUtama(n, blMatUnit(n))}`;
    const ketHTML = l.tipe === 'soal' ? `20 soal ${kanaHead(blKamUtama(n, blMatUnit(n)))}` : esc(ket);
    return `<div class="bl-u-st ${l.done ? 'done' : now ? 'now' : ''}"><span class="pic">${BL_ART[l.tipe] || ''}<span class="num">${l.done ? ic('check') : i + 1}</span></span><b>${nama}</b><span class="ket small muted jp">${ketHTML}${!l.done && l.info ? ' · ' + esc(l.info) : ''}</span><button class="btn ${now && !l.done ? 'btn-red' : 'btn-light'} btn-sm" ${l.act}>${l.done ? 'Ulangi' : now ? ic('play_arrow') + ' Lanjut' : 'Mulai'}</button></div>`;
  }).join('');
  return `<div class="bl-u buka ${semua ? 'done' : ''}"><button class="bl-u-kepala" ${atribut}>${kepala}${tgt ? '<span class="chip amber bl-u-tgt">Target minggu ini</span>' : semua ? '<span class="chip ok bl-u-tgt">Selesai</span>' : ''}</button><div class="bl-u-steps">${isi}</div></div>`;
}
ACT.blUnit = el => { S.ui['blU' + el.dataset.n] = el.dataset.o !== '1'; render(false); };
/* Pita target minggu ini (jalur reguler): sisa langkah dibagi sisa minggu */
function blTarget(semua) {
  const u = blUjian(), sisa = semua.filter(l => !l.done), wk = blSenin(), akhirMg = wk + 6 * 86400000;
  let t = LS.get('gp_alur_wk', null);
  if (!t || t.wk !== wk || t.email !== (S.auth && S.auth.email)) {
    const mg = u.hari !== null && u.hari > 0 ? Math.max(1, Math.ceil(u.hari / 7)) : 8;
    t = { wk, email: S.auth && S.auth.email, n: Math.max(1, Math.ceil(sisa.length / mg)), keys: sisa.slice(0, Math.max(1, Math.ceil(sisa.length / mg))).map(l => l.key) };
    LS.set('gp_alur_wk', t);
  }
  const map = {}; t.keys.forEach(k => map[k] = 1);
  const dn = semua.filter(l => map[l.key] && l.done).length, hariSisa = Math.max(0, Math.round((akhirMg - hariJST()) / 86400000));
  return { map, n: t.keys.length, dn, hariSisa, rentang: blRentang(wk, akhirMg) };
}
function blLencana(st) {
  const unitSelesai = [].concat(...st.tahap.map(t => t.units)).filter(u => u.langkah.length && u.langkah.every(l => l.done)), sk = streak();
  const tahapOk = i => st.tahap[i].units.length && st.tahap[i].langkah.every(l => l.done);
  const kk = st.akhir.filter(l => l.lbl === '過去問'), siap = kk.length && kk.every(l => l.done);
  const L = [[unitSelesai.length ? '単' + unitSelesai[0].n : '単', unitSelesai.length ? `単元${unitSelesai[0].n} (Unit ${unitSelesai[0].n}) selesai` : '単元 (Unit) pertama selesai', unitSelesai.length > 0],
    [ic('local_fire_department'), 'Streak 7 hari', sk >= 7], ['人社', 'Tahap 1 selesai', tahapOk(0)], ['心体', 'Tahap 2 selesai', tahapOk(1)], ['合格', 'Siap ujian', siap]];
  return `<div class="card"><h3 class="mb3">Lencana</h3><div class="bl-lencana">${L.map(x => `<div class="lc ${x[2] ? 'dapat' : ''}"><span class="lc-ic">${x[0]}</span><b>${x[1]}</b></div>`).join('')}</div></div>`;
}
function blReguler(st) {
  const semua = blSemuaLangkah(st), nxt = semua.find(l => !l.done && !(l.tipe === 'cek' && !l.buka)), tg = blTarget(semua);
  const aktif = st.tahap.findIndex(t => t.units.length && t.langkah.some(l => !l.done));
  const tahapHTML = st.tahap.map((t, i) => {
    const dn = t.langkah.filter(l => l.done).length, buka = i === aktif || S.ui['blTh' + i];
    const status = !t.units.length ? '<span class="chip ghost">Segera hadir</span>' : dn === t.langkah.length ? '<span class="chip ok">Selesai</span>' : i === aktif ? '<span class="chip navy">Sedang berjalan</span>' : '<span class="chip ghost">Berikutnya</span>';
    let isi = '';
    if (buka && t.units.length) {
      isi = '<div class="bl-tl">';
      t.units.forEach(u => { isi += blUnitKartu(u, nxt, tg.map); });
      if (t.kurang) isi += `<div class="bl-lagi">＋ ${t.kurang} 単元 (Unit) lagi di tahap ini segera hadir (materi sedang disiapkan)</div>`;
      const c = t.langkah[t.langkah.length - 1]; if (c && c.tipe === 'cek') isi += blStep(c, 0, nxt && nxt.key, tg.map);
      isi += '</div>';
    }
    return `<div class="bl-tahap ${buka && t.units.length ? 'buka' : ''}"><div class="th-kepala" ${t.units.length ? `data-act="blTahap" data-i="${i}" role="button" tabindex="0"` : ''}><span class="th-no">${t.no}</span><div class="tx"><b>Tahap ${t.no} · <span class="jp">${furi(RYOIKI_KANA[t.ryo] || t.ryo)}</span></b><span class="small muted">${esc(t.id)} · 単元${t.dari}–${t.sampai} (Unit ${t.dari}–${t.sampai})</span></div>${status}
      <div class="th-prog"><div class="bar"><i style="width:${pct(dn, t.langkah.length)}%"></i></div><span class="tiny muted">${t.langkah.length ? `${dn} / ${t.langkah.length} langkah` : `${t.semua.length} 単元 (Unit) · belum tersedia`}</span></div></div>${isi}</div>`;
  }).join('');
  const ak = st.akhir, akDn = ak.filter(l => l.done).length, bukaAk = S.ui.blTh4 || aktif < 0;
  const akhirHTML = `<div class="bl-tahap akhir ${bukaAk ? 'buka' : ''}"><div class="th-kepala" data-act="blTahap" data-i="4" role="button" tabindex="0"><span class="th-no">5</span><div class="tx"><b>Tahap 5 · Persiapan akhir</b><span class="small muted">過去問 per sesi, 模擬試験, ulangi yang salah</span></div><span class="chip amber">3 bulan terakhir</span>
    <div class="th-prog"><div class="bar"><i style="width:${pct(akDn, ak.length)}%"></i></div><span class="tiny muted">${akDn} / ${ak.length} sesi</span></div></div>
    ${bukaAk ? `<div class="bl-tl">${ak.map((l, i) => blStep(l, i + 1, '', null)).join('')}</div>` : ''}</div>`;
  return `<div class="bl-pita"><div class="pita-l"><span class="tiny" style="opacity:.85">Target minggu ini · ${tg.rentang}</span><b>${tg.n} langkah · ${tg.dn} selesai · sisa ${tg.hariSisa} hari</b><div class="bar terang"><i style="width:${pct(tg.dn, tg.n)}%"></i></div></div>
    ${nxt ? `<button class="btn btn-white" ${nxt.act}>${ic('play_arrow')} Langkah berikutnya</button>` : ''}</div>${tahapHTML}${akhirHTML}${blLencana(st)}`;
}
function blMingguKilat() {
  const u = blUjian(), hari = Math.max(0, u.hari || 0), wk0 = blSenin(), ujianT = u.j ? hariJST(toDate(u.j.tanggal)) : wk0 + 49 * 86400000;
  const nMg = Math.max(1, Math.ceil((ujianT - wk0 + 86400000) / (7 * 86400000)));
  const kk = blKakomon(), mogi = (S.boot.paket_soal || []).filter(p => p.jenis === '模擬試験'), kerja = Math.max(1, nMg - 1);
  const mg = Array.from({ length: nMg }, (_, i) => ({ i, dari: wk0 + i * 7 * 86400000, item: [] }));
  kk.forEach((p, j) => { const w = Math.min(kerja - 1, Math.floor(j * kerja / Math.max(1, kk.length))); ['午前', '午後'].forEach(s => mg[w].item.push({ t: `${plainJP(p.nama)} · Sesi ${s}`, done: blSesiDone(p.id, s), act: `data-act="lanjutSesi" data-id="${esc(p.id)}" data-sesi="${s}" data-mode="ujian"` })); });
  mogi.forEach((p, j) => { const w = Math.max(0, kerja - mogi.length + j); mg[w].item.push({ t: `${plainJP(p.nama)} (bertimer)`, done: (S.boot.hasil || []).some(h => h.paket_soal_id === p.id), act: `data-act="mulai" data-id="${esc(p.id)}" data-mode="ujian"` }); });
  const pen = (S.boot.kosakata || []).filter(k => k.penting), penOk = blHafal(pen) >= .8;
  mg.forEach((m, i) => {
    if (i < kerja) { m.item.push({ t: 'Ulangi soal yang salah', done: false, act: 'data-act="ulangSalah"', bebas: true }); if (i % 2 === 0 && pen.length) m.item.push({ t: `Flash card ★ kata prioritas (${pen.length})`, done: penOk, act: 'data-act="modeHafalan" data-pen="1" data-kam=""' }); }
    else m.item.push({ t: 'Ulangi semua yang salah', done: false, act: 'data-act="ulangSalah"', bebas: true }, { t: 'Kata prioritas ★ sekali lagi', done: penOk, act: 'data-act="modeHafalan" data-pen="1" data-kam=""' }, { t: 'Istirahat cukup. Ganbatte!', done: false, bebas: true });
  });
  return { u, hari, wk0, ujianT, nMg, mg };
}
function blKilat(st) {
  const { u, hari, ujianT, nMg, mg } = blMingguKilat();
  const now = mg[0], nx = now.item.find(x => !x.done && x.act);
  // 科目 terlemah dari riwayat nilai
  const per = gabungPer(...(S.boot.hasil || []).map(h => h.per_kamoku)), lemah = Object.keys(per).filter(k => per[k].t >= 5 && KAMOKU_RESMI.includes(k)).sort((a, b) => per[a].b / per[a].t - per[b].b / per[b].t)[0];
  let infoLemah = '';
  if (lemah) {
    const ki = KAMOKU_RESMI.indexOf(lemah) + 1, un = []; for (let n = 1; n < TANGEN.length && un.length < 3; n++) if (TANGEN[n][4].includes(ki) && blMatUnit(n)) un.push(n);
    infoLemah = `<div class="bl-info">${ic('target')}<div><b>科目 terlemah kamu: <span class="jp">${esc(lemah)}</span> (${pct(per[lemah].b, per[lemah].t)}%).</b> ${un.length ? `Baca dulu materinya: ${un.map(n => `<a href="javascript:void(0)" data-act="bukaMateri" data-id="${esc(blMatUnit(n).id)}">単元${n} (Unit ${n})</a>`).join(', ')}, lalu ` : ''}<a href="javascript:void(0)" data-act="latihKam" data-k="${esc(lemah)}">latihan 20 soal ${esc(lemah)}</a>.</div></div>`;
  }
  return `<div class="bl-kilat"><div><span class="chip" style="background:rgba(255,255,255,.18);color:#fff">Jalur kilat${u.j ? ' · ' + esc(u.j.nama) : ''}</span><h2>${hari} hari menuju ujian</h2><p>Fokus ke soal ujian asli dan TRIK JITU. Materi 単元 (Unit) dibaca untuk 科目 yang masih lemah.</p></div><div class="kilat-n"><b>${nMg}</b><span>minggu</span></div></div>
    <div class="bl-pita"><div class="pita-l"><span class="tiny" style="opacity:.85">Minggu 1 · ${blRentang(now.dari, now.dari + 6 * 86400000)}</span><b>${now.item.filter(x => !x.bebas).length} tugas · ${now.item.filter(x => x.done).length} selesai</b><div class="bar terang"><i style="width:${pct(now.item.filter(x => x.done).length, now.item.filter(x => !x.bebas).length)}%"></i></div></div>
      ${nx ? `<button class="btn btn-white" ${nx.act}>${ic('play_arrow')} Langkah berikutnya</button>` : ''}</div>
    ${infoLemah}
    <div class="bl-minggu">${mg.map(m => `<div class="mg ${m.i === 0 ? 'now' : ''} ${m.i === nMg - 1 ? 'akhir' : ''}"><div class="mg-top"><b>Minggu ${m.i + 1}</b><span class="tiny muted">${blRentang(m.dari, Math.min(m.dari + 6 * 86400000, ujianT))}</span></div>
      <ul>${m.item.map(x => `<li class="${x.done ? 'ok' : ''} ${x.bebas ? 'bebas' : ''}">${x.act ? `<a href="javascript:void(0)" class="jp" ${x.act}>${esc(x.t)}</a>` : esc(x.t)}</li>`).join('')}</ul></div>`).join('')}</div>`;
}
function blKosong() {
  return `<div class="card"><div class="bl-kosong"><div class="ill">${ic('route')}</div><h3>Alur belajar sedang disiapkan Sensei</h3><p class="small muted">Sambil menunggu, mulai dari tiga langkah ini. Urutan ini sudah cukup untuk belajar setiap hari.</p></div>
    <div class="bl-mulai3"><div class="m3"><span class="nomor">LANGKAH 1</span><b>Kerjakan 過去問 satu sesi</b><span class="small muted">Rasakan soal ujian asli, lalu baca TRIK JITU-nya.</span><button class="btn btn-red" data-go="m/soal" style="margin-top:auto">${ic('quiz')} Buka Bank Soal</button></div>
      <div class="m3"><span class="nomor">LANGKAH 2</span><b>Hafal kosakata</b><span class="small muted">Mulai dari ★ kata prioritas.</span><button class="btn btn-primary" data-go="m/belajar" data-tab="kosakata" style="margin-top:auto">${ic('style')} Buka flash card</button></div>
      <div class="m3"><span class="nomor">LANGKAH 3</span><b>Latihan cepat 20 soal</b><span class="small muted">Soal acak, pembahasan langsung setelah menjawab.</span><button class="btn btn-light" data-go="m/soal" style="margin-top:auto">${ic('shuffle')} Mulai latihan</button></div></div></div>`;
}
ACT.blTahap = el => { const k = 'blTh' + el.dataset.i; S.ui[k] = !S.ui[k]; render(false); };
function blSensei() {
  const B = S.boot; if (!B.alur || !B.alur.length) return '';
  const nxt = langkahBerikut();
  return `<div class="card"><h3>Langkah dari Sensei</h3><p class="small muted">Disusun pengajar di menu Alur Belajar.</p><div class="steps mt4">${B.alur.map(a => `<div class="step ${a.selesai ? 'done' : nxt && nxt.id === a.id ? 'now' : ''}" style="margin-bottom:20px"><div class="dot">${a.selesai ? ic('check') : a.langkah_ke}</div>
    <div class="f1"><b>${furi(a.judul)}</b><p class="small muted mt1">${furi(a.deskripsi || '')}</p></div>
    <button class="btn ${a.selesai ? 'btn-light' : 'btn-primary'} btn-sm" data-act="bukaItem" data-tipe="${esc(a.tipe_item)}" data-id="${esc(a.item_id)}">${a.selesai ? 'Buka lagi' : 'Mulai'}</button></div>`).join('')}</div></div>`;
}
/* Bagian atas: Belajar hari ini + langkah berikutnya + 3 angka + kartu menu */
function blProgres() { try { const a = blSemuaLangkah(blStruktur()); return pct(a.filter(l => l.done).length, a.length); } catch (e) { return 0; } }
function blAtas(tab, st) {
  const B = S.boot, semua = blSemuaLangkah(st), dn = semua.filter(l => l.done).length;
  const unitOk = [].concat(...st.tahap.map(t => t.units)).filter(u => u.langkah.every(l => l.done)).length;
  const kh = (B.kosakata || []).filter(k => (B.kosakata_status || {})[k.id] === 'hafal').length;
  let nxt = semua.find(l => !l.done && !(l.tipe === 'cek' && !l.buka));
  if (blJalur() === 'kilat') { const x = blMingguKilat().mg[0].item.find(i => !i.done && i.act); nxt = x ? { judul: x.t, act: x.act, ico: 'bolt' } : nxt; }
  const terj = (B.materi || []).filter(m => m.kelompok === 'terjemahan').length, ilu = (B.materi || []).filter(m => m.kelompok === 'ilustrasi').length;
  const tabs = [['alur', 'route', 'Alur Belajar', 'Langkah demi langkah', `${dn}/${semua.length}`, 'k1'], ['materi', 'menu_book', 'Materi Terjemahan', 'Bahasa bayi, mudah dimengerti', terj, 'k2'], ['gambar', 'photo_library', 'Belajar Bergambar', 'Ilustrasi dan diagram', ilu, 'k3'], ['kosakata', 'style', 'Flash Card', 'Kosakata per 単元 (Unit)', (B.kosakata || []).length, 'k4']].filter(t => t[0] !== 'gambar' || ilu > 0); // Belajar Bergambar hanya tampil bila sudah ada isinya (sama seperti menu laptop)
  return `<section class="bl-hero${tab !== 'alur' ? ' bukan-alur' : ''}"><div style="position:relative;z-index:1"><h1>Belajar hari ini</h1><p>Sedikit demi sedikit, tapi setiap hari. Kamu pasti bisa!</p>
      ${nxt ? `<div class="bl-lanjut"><div class="no">${nxt.n ? `<small>単元<br>Unit</small>${nxt.n}` : ic(nxt.ico)}</div><div class="tx"><span class="tiny" style="opacity:.85">Langkah berikutnya</span><b class="jp">${furi(nxt.judul)}</b></div><button class="btn btn-white" ${nxt.act}>${ic('play_arrow')} Lanjut</button></div>` : ''}</div>
    <div class="bl-stat3"><div class="s3"><b>${dn}<small>/${semua.length}</small></b><span>Langkah alur</span></div><div class="s3"><b>${unitOk}<small>/63</small></b><span>単元 (Unit) selesai</span></div><div class="s3"><b>${kh}<small>/${(B.kosakata || []).length}</small></b><span>Kata hafal</span></div></div></section>
    <nav class="bl-tabs" role="tablist" style="grid-template-columns:repeat(${tabs.length},1fr)">${tabs.map(t => `<button class="bl-tab ${tab === t[0] ? 'on' : ''}" role="tab" aria-selected="${tab === t[0]}" data-go="m/belajar" data-tab="${t[0]}"><span class="ic ${t[5]}">${ic(t[1])}</span><span><b>${t[2]}</b><span class="sub">${t[3]}</span></span><span class="n">${t[4]}</span></button>`).join('')}</nav>`;
}
function blAlurHTML(st) {
  const adaUnit = st.tahap.some(t => t.units.length), jalur = blJalur(), u = blUjian();
  const sw = `<div class="row wrap gap2" style="align-items:center"><span class="tiny muted">Jalur belajar${u.j ? ` · target ${esc(u.j.nama)}` : ''}:</span><div class="seg"><button class="${jalur === 'reguler' ? 'on' : ''}" data-act="jalur" data-v="reguler">Reguler</button><button class="${jalur === 'kilat' ? 'on' : ''}" data-act="jalur" data-v="kilat">Kilat</button></div></div>`;
  const isi = jalur === 'kilat' ? blKilat(st) : adaUnit ? blReguler(st) : blKosong();
  return `<div class="col gap4">${sw}${isi}${blSensei()}</div>`;
}
R['m/belajar'] = p => {
  const B = S.boot, tab = p.tab || S.ui.tabBelajar || 'alur'; S.ui.tabBelajar = tab;
  S.ui.title = matchMedia('(min-width:1024px)').matches ? ({ materi: 'Materi Terjemahan', gambar: 'Belajar Bergambar', kosakata: 'Flash Card' }[tab] || 'Alur Belajar') : 'Belajar';
  const st = blStruktur(), head = blAtas(tab, st);
  if (tab === 'alur') return head + blAlurHTML(st);
  if (tab === 'materi' || tab === 'gambar') {
    const kel = tab === 'gambar' ? 'ilustrasi' : 'terjemahan';
    return head + matGrupHTML(kel, kel === 'ilustrasi' ? 'Belum ada materi bergambar.' : 'Belum ada materi terjemahan.');
  }
  // FLASH CARD KOSAKATA
  const kam = S.ui.kamoku || '', q = (S.ui.qKosa || '').toLowerCase(), stt = B.kosakata_status;
  const semua = B.kosakata.filter(k => !kam || k.kamoku === kam);
  const hafal = semua.filter(k => stt[k.id] === 'hafal').length, belum = semua.filter(k => stt[k.id] === 'belum').length, pent = semua.filter(k => k.penting).length;
  const kams = urutKamoku(B.kosakata);
  return head + `<div class="${tgCls('kosa')}">${togBar('kosa')}<div class="card mt3"><div class="row-b"><div><h3>Status Penguasaan</h3><p class="small muted">Kata "belum hafal" akan muncul lebih sering di kartu hafalan.</p></div>${ring(pct(hafal, semua.length), 56, 5, `<span style="font-size:12px">${pct(hafal, semua.length)}%</span>`)}</div>
    <div class="grid g3 mt3" style="grid-template-columns:repeat(3,1fr);gap:8px"><div class="center" style="background:var(--c-s1);border-radius:10px;padding:8px"><div class="tiny" style="color:var(--c-red);font-weight:700">★ Penting</div><b>${pent}</b></div><div class="center" style="background:var(--c-s1);border-radius:10px;padding:8px"><div class="tiny" style="color:var(--c-bad);font-weight:700">↺ Belum</div><b>${belum}</b></div><div class="center" style="background:var(--c-s1);border-radius:10px;padding:8px"><div class="tiny" style="color:var(--c-ok);font-weight:700">✓ Hafal</div><b>${hafal}</b></div></div>
    <button class="btn btn-primary btn-block mt3" data-act="modeHafalan">${ic('style')} Mulai Flash Card${kam ? ' · ' + esc(kam) : ' · semua kata'}</button></div>
    ${dekKosaHTML(kam)}
    <div class="row gap2 wrap mt3"><div class="search f1" style="min-width:220px">${ic('search')}<input class="inp" id="qKosa" placeholder="Cari kanji, bacaan, atau arti…" value="${esc(S.ui.qKosa || '')}" aria-label="Cari kosakata"></div>
      <select class="inp" style="max-width:260px;border-radius:999px" data-act="" id="kamKosa" aria-label="Filter 科目"><option value="">Semua 科目</option>${kams.map(k => `<option value="${esc(k)}" ${k === kam ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
    <div class="col gap2 mt3" id="listKosa">${kosaDaftarHTML(kam, S.ui.qKosa || '')}</div></div>`;
};
const TIPE_IC = { materi: 'picture_as_pdf', gambar: 'image', kosakata: 'style', paket_soal: 'quiz', zoom: 'videocam' };
const TIPE_LBL = { materi: 'Materi', gambar: 'Gambar', kosakata: 'Kosakata', paket_soal: 'Paket soal', zoom: 'Kelas Zoom' };
/* Kartu materi, dikelompokkan per 科目 (12 科目 selalu tampil) */
function matKartu(m) {
  return `<div class="card hov tap list-card" data-act="bukaMateri" data-id="${esc(m.id)}" role="button" tabindex="0">
      <div class="kbox ${m.selesai ? '' : 'navy'}">${ic(m.tipe === 'gambar' ? 'photo_library' : m.tipe === 'teks' ? 'article' : 'picture_as_pdf')}</div>
      <div class="f1"><b style="display:block">${furi(m.judul)}</b><span class="tiny muted">${m.tipe === 'gambar' ? m.jumlah_gambar + ' gambar' : m.tipe === 'teks' ? 'Teks' : 'PDF · baca online'}</span></div>
      ${m.selesai ? `<span class="chip ok">${ic('check')} Selesai</span>` : ic('chevron_right')}</div>`;
}
/* Gambar kartu 単元 (yang belum punya gambar memakai sampul biru) dan penjelasan judul untuk member */
const UNIT_ART = [null,
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><circle cx=\"160\" cy=\"32\" r=\"16\" fill=\"#ffd27a\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(52 88) scale(1.0)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0a1c9c\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(105 91) scale(0.95)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(153 92) scale(0.93)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(80 120) scale(0.62)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M171 120 Q184 118 184 130 V158\" fill=\"none\" stroke=\"#8a5a2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><circle cx=\"36\" cy=\"30\" r=\"15\" fill=\"#ffd27a\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><rect x=\"70\" y=\"62\" width=\"66\" height=\"90\" rx=\"4\" fill=\"#0a1c9c\"/><path d=\"M64 64 L103 36 L142 64 Z\" fill=\"#0450e6\"/><circle cx=\"103\" cy=\"53\" r=\"6\" fill=\"#ffd27a\"/><rect x=\"79\" y=\"72\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"79\" y=\"91\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"79\" y=\"110\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"97\" y=\"72\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"97\" y=\"91\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"97\" y=\"110\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"115\" y=\"72\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"115\" y=\"91\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"115\" y=\"110\" width=\"11\" height=\"12\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"95\" y=\"129\" width=\"16\" height=\"23\" rx=\"2\" fill=\"#f5a623\"/><rect x=\"14\" y=\"118\" width=\"42\" height=\"34\" rx=\"3\" fill=\"#fff\"/><path d=\"M8 120 L35 96 L62 120 Z\" fill=\"#f5a623\"/><rect x=\"29\" y=\"132\" width=\"13\" height=\"20\" rx=\"2\" fill=\"#0a1c9c\"/><rect x=\"146\" y=\"118\" width=\"42\" height=\"34\" rx=\"3\" fill=\"#fff\"/><path d=\"M140 120 L167 96 L194 120 Z\" fill=\"#e8546a\"/><rect x=\"161\" y=\"132\" width=\"13\" height=\"20\" rx=\"2\" fill=\"#0a1c9c\"/><path d=\"M103 36 V18\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M104 19 H122 L116 25 L122 31 H104 Z\" fill=\"#e8546a\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><circle cx=\"100\" cy=\"70\" r=\"54\" fill=\"#fff2d0\"/><g transform=\"translate(100 62) scale(0.9)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M22 112 Q24 148 62 158 L94 164 Q104 160 98 150 L70 140 L52 112 Q44 104 40 114 L48 132 L34 104 Q24 98 22 112 Z\" fill=\"#f6c8a0\" stroke=\"#d99a6c\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M178 112 Q176 148 138 158 L106 164 Q96 160 102 150 L130 140 L148 112 Q156 104 160 114 L152 132 L166 104 Q176 98 178 112 Z\" fill=\"#f6c8a0\" stroke=\"#d99a6c\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M160 34 C154 24 138 30 146 42 L160 52 L174 42 C182 30 166 24 160 34 Z\" fill=\"#e8546a\"/><path d=\"M40 46 l5 11 12 1 -9 8 3 12 -11 -6 -11 6 3 -12 -9 -8 12 -1 Z\" fill=\"#f5a623\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><path d=\"M100 16 L164 40 V88 Q160 138 100 166 Q40 138 36 88 V40 Z\" fill=\"#0a1c9c\"/><path d=\"M100 28 L153 48 V88 Q149 128 100 153 Q51 128 47 88 V48 Z\" fill=\"#0450e6\"/><path d=\"M100 56 V122 M82 124 H118 M66 68 H134\" fill=\"none\" stroke=\"#ffd27a\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"100\" cy=\"54\" r=\"7\" fill=\"#ffd27a\"/><path d=\"M66 68 L53 96 M66 68 L79 96 M134 68 L121 96 M134 68 L147 96\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M51 96 H81 Q78 110 66 110 Q54 110 51 96 Z\" fill=\"#f5a623\"/><path d=\"M119 96 H149 Q146 110 134 110 Q122 110 119 96 Z\" fill=\"#f5a623\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(62 92) scale(0.85)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(100 116) scale(0.62)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M128 30 L176 48 V86 Q172 126 128 148 Q84 126 80 86\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"0\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M148 38 Q140 38 140 48 V88 L132 78 Q124 70 119 79 L140 116 Q146 128 160 128 H166 Q182 126 182 108 V60 Q182 52 176 52 Q171 52 171 60 V82 H169 V46 Q169 39 163 39 Q158 39 158 46 V80 H155 V38 Q155 31 150 31 Q145 31 145 39 Z\" fill=\"#e8546a\"/><circle cx=\"160\" cy=\"104\" r=\"12\" fill=\"#fff\"/><rect x=\"152\" y=\"101\" width=\"16\" height=\"6\" rx=\"2\" fill=\"#e8546a\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><path d=\"M100 22 C50 22 24 56 22 84 Q35 72 48 84 Q61 72 74 84 Q87 72 100 84 Q113 72 126 84 Q139 72 152 84 Q165 72 178 84 C176 56 150 22 100 22 Z\" fill=\"#0450e6\"/><path d=\"M100 22 V14\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M100 82 V146 Q100 156 90 154\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g transform=\"translate(58 118) scale(0.55)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0a1c9c\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(135 118) scale(0.55)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(162 128) scale(0.4)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><rect x=\"24\" y=\"40\" width=\"126\" height=\"86\" rx=\"12\" fill=\"#fff\"/><rect x=\"24\" y=\"40\" width=\"126\" height=\"24\" rx=\"12\" fill=\"#0450e6\"/><rect x=\"24\" y=\"54\" width=\"126\" height=\"10\" rx=\"0\" fill=\"#0450e6\"/><rect x=\"47.8\" y=\"81.4\" width=\"8.399999999999999\" height=\"25.2\" rx=\"1\" fill=\"#e8546a\"/><rect x=\"39.4\" y=\"89.8\" width=\"25.2\" height=\"8.399999999999999\" rx=\"1\" fill=\"#e8546a\"/><rect x=\"76\" y=\"82\" width=\"56\" height=\"7\" rx=\"3\" fill=\"#9ec0ff\"/><rect x=\"76\" y=\"96\" width=\"44\" height=\"7\" rx=\"3\" fill=\"#9ec0ff\"/><rect x=\"76\" y=\"110\" width=\"50\" height=\"7\" rx=\"3\" fill=\"#9ec0ff\"/><path d=\"M160 50 V86 Q160 108 142 108 Q126 108 126 130 Q126 152 152 152 Q176 152 176 130\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"176\" cy=\"124\" r=\"11\" fill=\"#f5a623\"/><circle cx=\"176\" cy=\"124\" r=\"5\" fill=\"#fff\"/><circle cx=\"160\" cy=\"48\" r=\"6\" fill=\"#0a1c9c\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><circle cx=\"166\" cy=\"34\" r=\"16\" fill=\"#ffd27a\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(62 92) scale(1.0)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><ellipse cx=\"132\" cy=\"148\" rx=\"19\" ry=\"7\" fill=\"#f5a623\"/><ellipse cx=\"132\" cy=\"145\" rx=\"19\" ry=\"7\" fill=\"#ffd27a\"/><ellipse cx=\"132\" cy=\"137\" rx=\"19\" ry=\"7\" fill=\"#f5a623\"/><ellipse cx=\"132\" cy=\"134\" rx=\"19\" ry=\"7\" fill=\"#ffd27a\"/><ellipse cx=\"132\" cy=\"126\" rx=\"19\" ry=\"7\" fill=\"#f5a623\"/><ellipse cx=\"132\" cy=\"123\" rx=\"19\" ry=\"7\" fill=\"#ffd27a\"/><ellipse cx=\"132\" cy=\"115\" rx=\"19\" ry=\"7\" fill=\"#f5a623\"/><ellipse cx=\"132\" cy=\"112\" rx=\"19\" ry=\"7\" fill=\"#ffd27a\"/><ellipse cx=\"172\" cy=\"148\" rx=\"19\" ry=\"7\" fill=\"#f5a623\"/><ellipse cx=\"172\" cy=\"145\" rx=\"19\" ry=\"7\" fill=\"#ffd27a\"/><ellipse cx=\"172\" cy=\"137\" rx=\"19\" ry=\"7\" fill=\"#f5a623\"/><ellipse cx=\"172\" cy=\"134\" rx=\"19\" ry=\"7\" fill=\"#ffd27a\"/><circle cx=\"132\" cy=\"68\" r=\"22\" fill=\"#f5a623\"/><circle cx=\"132\" cy=\"68\" r=\"15\" fill=\"#ffd27a\"/><path d=\"M125 60 L132 69 L139 60 M132 69 V79 M126 70 H138 M126 74 H138\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(64 90) scale(1.05)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M40 70 Q40 46 64 46 Q88 46 88 70 Z\" fill=\"#f5a623\"/><rect x=\"34\" y=\"68\" width=\"60\" height=\"7\" rx=\"3\" fill=\"#f5a623\"/><rect x=\"61\" y=\"46\" width=\"6\" height=\"18\" rx=\"2\" fill=\"#ffd27a\"/><rect x=\"112\" y=\"96\" width=\"70\" height=\"52\" rx=\"8\" fill=\"#0a1c9c\"/><path d=\"M132 96 V86 Q132 80 138 80 H156 Q162 80 162 86 V96\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><rect x=\"112\" y=\"116\" width=\"70\" height=\"6\" rx=\"0\" fill=\"#f5a623\"/><rect x=\"140\" y=\"111\" width=\"14\" height=\"16\" rx=\"3\" fill=\"#ffd27a\"/><circle cx=\"150\" cy=\"40\" r=\"18\" fill=\"#fff\"/><path d=\"M150 30 V40 L158 45\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"3.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(124 84) scale(1.0)\"><rect x=\"-26\" y=\"-20\" width=\"8\" height=\"52\" rx=\"4\" fill=\"#0a1c9c\"/><circle cx=\"-2\" cy=\"-34\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-30\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -23 Q0 -18 6 -23\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-20 24 V-2 Q-18 -14 0 -14 Q18 -14 18 -2 V24 Z\" fill=\"#0450e6\"/><path d=\"M-14 24 H28 L36 52\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"10\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M36 52 H48\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"-6\" cy=\"40\" r=\"26\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"7\"/><circle cx=\"-6\" cy=\"40\" r=\"5\" fill=\"#0a1c9c\"/><circle cx=\"38\" cy=\"62\" r=\"7\" fill=\"#0a1c9c\"/></g><g transform=\"translate(48 88) scale(1.05)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#1fa37a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M62 90 Q82 96 98 84\" fill=\"none\" stroke=\"#f6c8a0\" stroke-width=\"9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(92 34) scale(1.0)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><path d=\"M28 56 Q64 42 100 58 Q136 42 172 56 V140 Q136 126 100 142 Q64 126 28 140 Z\" fill=\"#0a1c9c\"/><path d=\"M36 52 Q68 40 100 56 V134 Q68 120 36 132 Z\" fill=\"#fff\"/><path d=\"M164 52 Q132 40 100 56 V134 Q132 120 164 132 Z\" fill=\"#fff\"/><rect x=\"46\" y=\"70\" width=\"42\" height=\"5\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"46\" y=\"84\" width=\"42\" height=\"5\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"46\" y=\"98\" width=\"42\" height=\"5\" rx=\"2\" fill=\"#9ec0ff\"/><rect x=\"46\" y=\"112\" width=\"42\" height=\"5\" rx=\"2\" fill=\"#9ec0ff\"/><path transform=\"translate(132 82) scale(1.3)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><rect x=\"116\" y=\"108\" width=\"34\" height=\"5\" rx=\"2\" fill=\"#9ec0ff\"/><path d=\"M118 20 h22 v28 l-11 -8 -11 8 Z\" fill=\"#f5a623\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><rect x=\"112\" y=\"112\" width=\"42\" height=\"34\" rx=\"3\" fill=\"#fff\"/><path d=\"M106 114 L133 90 L160 114 Z\" fill=\"#0450e6\"/><rect x=\"127\" y=\"126\" width=\"13\" height=\"20\" rx=\"2\" fill=\"#0a1c9c\"/><path d=\"M108 106 h50\" fill=\"none\" stroke=\"#fff\" stroke-width=\"0\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M14 66 Q40 52 66 66 L100 74 Q110 78 102 86 L70 84\" fill=\"none\" stroke=\"#d99a6c\" stroke-width=\"16\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M14 66 Q40 52 66 66 L100 74 Q110 78 102 86 L70 84\" fill=\"none\" stroke=\"#f6c8a0\" stroke-width=\"12\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><rect x=\"4\" y=\"54\" width=\"26\" height=\"28\" rx=\"6\" fill=\"#0a1c9c\"/><circle cx=\"96\" cy=\"42\" r=\"20\" fill=\"#f5a623\"/><circle cx=\"96\" cy=\"42\" r=\"13\" fill=\"#ffd27a\"/><path d=\"M90 35 L96 43 L102 35 M96 43 V51 M91 44 H101\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(152 54) scale(1.1)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><circle cx=\"34\" cy=\"34\" r=\"15\" fill=\"#ffd27a\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(70 90) scale(1.02)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(128 94) scale(0.95)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M38 118 Q26 116 28 130 V158\" fill=\"none\" stroke=\"#8a5a2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(102 32) scale(1.2)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><circle cx=\"63\" cy=\"82\" r=\"6\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"1.8\"/><circle cx=\"76\" cy=\"82\" r=\"6\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"1.8\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><circle cx=\"164\" cy=\"34\" r=\"15\" fill=\"#ffd27a\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(92 84) scale(1.08)\"><rect x=\"-26\" y=\"-20\" width=\"8\" height=\"52\" rx=\"4\" fill=\"#0a1c9c\"/><circle cx=\"-2\" cy=\"-34\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-30\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -23 Q0 -18 6 -23\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-20 24 V-2 Q-18 -14 0 -14 Q18 -14 18 -2 V24 Z\" fill=\"#0450e6\"/><path d=\"M-14 24 H28 L36 52\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"10\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M36 52 H48\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"-6\" cy=\"40\" r=\"26\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"7\"/><circle cx=\"-6\" cy=\"40\" r=\"5\" fill=\"#0a1c9c\"/><circle cx=\"38\" cy=\"62\" r=\"7\" fill=\"#0a1c9c\"/></g><path transform=\"translate(154 88) scale(1.3)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><path d=\"M36 46 l5 11 12 1 -9 8 3 12 -11 -6 -11 6 3 -12 -9 -8 12 -1 Z\" fill=\"#f5a623\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(76 88) scale(0.95)\"><rect x=\"-26\" y=\"-20\" width=\"8\" height=\"52\" rx=\"4\" fill=\"#0a1c9c\"/><circle cx=\"-2\" cy=\"-34\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-30\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -23 Q0 -18 6 -23\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-20 24 V-2 Q-18 -14 0 -14 Q18 -14 18 -2 V24 Z\" fill=\"#f5a623\"/><path d=\"M-14 24 H28 L36 52\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"10\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M36 52 H48\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"-6\" cy=\"40\" r=\"26\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"7\"/><circle cx=\"-6\" cy=\"40\" r=\"5\" fill=\"#0a1c9c\"/><circle cx=\"38\" cy=\"62\" r=\"7\" fill=\"#0a1c9c\"/></g><rect x=\"122\" y=\"30\" width=\"58\" height=\"76\" rx=\"8\" fill=\"#fff\"/><rect x=\"132\" y=\"42\" width=\"38\" height=\"7\" rx=\"3\" fill=\"#0a1c9c\"/><circle cx=\"135\" cy=\"62\" r=\"4\" fill=\"#1fa37a\"/><rect x=\"144\" y=\"59\" width=\"26\" height=\"6\" rx=\"3\" fill=\"#9ec0ff\"/><circle cx=\"135\" cy=\"76\" r=\"4\" fill=\"#1fa37a\"/><rect x=\"144\" y=\"73\" width=\"26\" height=\"6\" rx=\"3\" fill=\"#9ec0ff\"/><circle cx=\"135\" cy=\"90\" r=\"4\" fill=\"#1fa37a\"/><rect x=\"144\" y=\"87\" width=\"26\" height=\"6\" rx=\"3\" fill=\"#9ec0ff\"/><g transform=\"translate(158 122) scale(0.55)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M110 62 Q96 40 74 36\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"0\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(108 30) scale(0.9)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"32\" cy=\"30\" r=\"15\" fill=\"#ffd27a\"/><rect x=\"20\" y=\"132\" width=\"52\" height=\"18\" rx=\"4\" fill=\"#9ec0ff\"/><rect x=\"74\" y=\"114\" width=\"52\" height=\"36\" rx=\"4\" fill=\"#9ec0ff\"/><rect x=\"128\" y=\"96\" width=\"52\" height=\"54\" rx=\"4\" fill=\"#9ec0ff\"/><g transform=\"translate(46 101) scale(0.45)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(100 68) scale(0.66)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(154 38) scale(0.82)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M100 13 L103.44 21.27 L112.36 21.98 L105.56 27.81 L107.64 36.52 L100 31.85 L92.36 36.52 L94.44 27.81 L87.64 21.98 L96.56 21.27 Z\" fill=\"#f5a623\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><g transform=\"translate(58 92) scale(1.02)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(100 40) scale(1)\"><circle cx=\"0\" cy=\"0\" r=\"17\" fill=\"#ffd27a\"/><rect x=\"-8\" y=\"13\" width=\"16\" height=\"13\" rx=\"4\" fill=\"#f5a623\"/><path d=\"M-6 19 H6\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-27 -8 L-22 -6 M0 -28 V-23 M27 -8 L22 -6\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M108 122 Q129 112 150 124 Q171 112 192 122 V154 Q171 146 150 158 Q129 146 108 154 Z\" fill=\"#0a1c9c\"/><path d=\"M113 118 Q132 110 150 122 V150 Q132 142 113 148 Z\" fill=\"#fff\"/><path d=\"M187 118 Q168 110 150 122 V150 Q168 142 187 148 Z\" fill=\"#fff\"/><g transform=\"translate(154 66) scale(0.72)\"><path d=\"M0 -34 C-12 -46 -34 -40 -34 -22 C-48 -18 -48 6 -36 12 C-38 30 -16 40 0 30 C16 40 38 30 36 12 C48 6 48 -18 34 -22 C34 -40 12 -46 0 -34 Z\" fill=\"#e8546a\"/><path d=\"M0 -32 V28 M-28 -16 Q-16 -20 -14 -8 M-34 8 Q-22 2 -18 14 M28 -16 Q16 -20 14 -8 M34 8 Q22 2 18 14\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"166\" cy=\"34\" r=\"15\" fill=\"#ffd27a\"/><g transform=\"translate(78 84) scale(1)\"><rect x=\"-26\" y=\"-20\" width=\"8\" height=\"52\" rx=\"4\" fill=\"#0a1c9c\"/><circle cx=\"-2\" cy=\"-34\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-30\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-31\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -23 Q0 -18 6 -23\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M-20 24 V-2 Q-18 -14 0 -14 Q18 -14 18 -2 V24 Z\" fill=\"#0450e6\"/><path d=\"M-14 24 H28 L36 52\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"10\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M36 52 H48\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"-6\" cy=\"40\" r=\"26\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"7\"/><circle cx=\"-6\" cy=\"40\" r=\"5\" fill=\"#0a1c9c\"/><circle cx=\"38\" cy=\"62\" r=\"7\" fill=\"#0a1c9c\"/></g><path transform=\"translate(42 30) scale(0.9)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><path d=\"M176 150 V106\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M176 122 Q154 120 152 100 Q174 100 176 122 Z\" fill=\"#1fa37a\"/><path d=\"M176 112 Q196 110 198 90 Q178 90 176 112 Z\" fill=\"#1fa37a\"/><path d=\"M160 150 H192\" fill=\"none\" stroke=\"#8a5a2b\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M118 26 L134 54 H102 Z\" fill=\"#f5a623\"/><path d=\"M99 59 H137 L153 87 H83 Z\" fill=\"#e8546a\"/><path d=\"M80 92 H156 L172 120 H64 Z\" fill=\"#0450e6\"/><path d=\"M61 125 H175 L190 153 H46 Z\" fill=\"#0a1c9c\"/><path d=\"M166 20 L169.7 28.9 L179.31 29.67 L171.99 35.95 L174.23 45.33 L166 40.3 L157.77 45.33 L160.01 35.95 L152.69 29.67 L162.3 28.9 Z\" fill=\"#f5a623\"/><g transform=\"translate(36 110) scale(0.62)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#1fa37a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M46 108 L70 84\" fill=\"none\" stroke=\"#f6c8a0\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"34\" cy=\"30\" r=\"15\" fill=\"#ffd27a\"/><circle cx=\"100\" cy=\"42\" r=\"22\" fill=\"#f6c8a0\"/><path d=\"M78 40 Q80 16 100 16 Q122 16 122 40 Q110 28 78 40 Z\" fill=\"#2a2f55\"/><circle cx=\"92\" cy=\"44\" r=\"2.4\" fill=\"#2a2f55\"/><circle cx=\"108\" cy=\"44\" r=\"2.4\" fill=\"#2a2f55\"/><path d=\"M93 53 Q100 58 107 53\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M58 172 V98 Q60 68 100 68 Q140 68 142 98 V172 Z\" fill=\"#9ec0ff\"/><path d=\"M94 82 Q68 84 68 118 Q70 132 92 124 Q96 110 94 82 Z\" fill=\"#0450e6\"/><path d=\"M106 82 Q132 84 132 118 Q130 132 108 124 Q104 110 106 82 Z\" fill=\"#0450e6\"/><path d=\"M100 70 V100\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(108 112) scale(0.8)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><path d=\"M76 142 H118 Q128 142 126 151 Q124 160 108 158 Q88 154 82 164\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><rect x=\"22\" y=\"22\" width=\"18\" height=\"128\" rx=\"4\" fill=\"#ffd27a\"/><path d=\"M28 36 H40 M32 50 H40 M28 64 H40 M32 78 H40 M28 92 H40 M32 106 H40 M28 120 H40 M32 134 H40\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g transform=\"translate(68 122) scale(0.5)\"><path d=\"M-24 56 V32 Q-24 8 0 8 Q24 8 24 32 V56 Z\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(108 106) scale(0.68)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(160 80) scale(1)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M62 90 Q90 40 132 34\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M118 28 L134 34 L122 46\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"34\" cy=\"32\" r=\"15\" fill=\"#ffd27a\"/><g transform=\"translate(86 86) scale(1.08)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(86 86) scale(1.08)\"><path d=\"M-7 -9 m-6 0 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 M1 -9 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 M-1 -9 H1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M119 112 Q132 110 132 122 V150\" fill=\"none\" stroke=\"#8a5a2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"164\" cy=\"52\" r=\"24\" fill=\"#fff\"/><path d=\"M164 38 V52 L176 60\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M150 96 Q168 86 180 102\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M172 104 L181 104 L182 94\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><g transform=\"translate(92 82) scale(1.45)\"><path d=\"M0 -34 C-12 -46 -34 -40 -34 -22 C-48 -18 -48 6 -36 12 C-38 30 -16 40 0 30 C16 40 38 30 36 12 C48 6 48 -18 34 -22 C34 -40 12 -46 0 -34 Z\" fill=\"#0450e6\"/><path d=\"M0 -32 V28 M-28 -16 Q-16 -20 -14 -8 M-34 8 Q-22 2 -18 14 M28 -16 Q16 -20 14 -8 M34 8 Q22 2 18 14\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M92 150 V126 Q92 108 112 100 L130 82\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"130\" cy=\"76\" r=\"17\" fill=\"#fff\" stroke=\"#e8546a\" stroke-width=\"5\"/><path d=\"M134 62 L124 78 H131 L126 92 L140 72 H132 Z\" fill=\"#f5a623\"/><path transform=\"translate(172 126) scale(0.8)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><g transform=\"translate(62 92) scale(1.02)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><circle cx=\"122\" cy=\"70\" r=\"4\" fill=\"#9ec0ff\"/><circle cx=\"132\" cy=\"60\" r=\"6\" fill=\"#9ec0ff\"/><path d=\"M126 40 Q122 20 144 22 Q154 8 170 18 Q192 16 188 38 Q196 58 172 58 Q162 70 148 60 Q124 62 126 40 Z\" fill=\"#fff\"/><g transform=\"translate(149 39) scale(0.55)\"><rect x=\"-18\" y=\"-18\" width=\"36\" height=\"36\" rx=\"5\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-20\" r=\"8\" fill=\"#0450e6\"/><circle cx=\"20\" cy=\"0\" r=\"8\" fill=\"#0450e6\"/></g><text x=\"174\" y=\"48\" font-size=\"30\" font-weight=\"700\" fill=\"#0a1c9c\" text-anchor=\"middle\" font-family=\"sans-serif\">?</text><g transform=\"translate(146 116) scale(0.75)\"><rect x=\"-18\" y=\"-18\" width=\"36\" height=\"36\" rx=\"5\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-20\" r=\"8\" fill=\"#e8546a\"/><circle cx=\"20\" cy=\"0\" r=\"8\" fill=\"#e8546a\"/></g><g transform=\"translate(179 136) scale(0.5)\"><rect x=\"-18\" y=\"-18\" width=\"36\" height=\"36\" rx=\"5\" fill=\"#1fa37a\"/><circle cx=\"0\" cy=\"-20\" r=\"8\" fill=\"#1fa37a\"/><circle cx=\"20\" cy=\"0\" r=\"8\" fill=\"#1fa37a\"/></g></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M62 76 L32 46 M62 76 L24 88 M62 76 L42 122 M62 76 L76 32 M32 46 L20 30 M42 122 L22 134\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M66 80 Q110 96 150 118\" fill=\"none\" stroke=\"#0450e6\" stroke-width=\"9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M150 118 L180 100 M150 118 L184 130 M150 118 L166 146\" fill=\"none\" stroke=\"#0450e6\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"62\" cy=\"76\" r=\"24\" fill=\"#0450e6\"/><circle cx=\"62\" cy=\"76\" r=\"10\" fill=\"#ffd27a\"/><circle cx=\"180\" cy=\"100\" r=\"7\" fill=\"#f5a623\"/><circle cx=\"184\" cy=\"130\" r=\"7\" fill=\"#f5a623\"/><circle cx=\"166\" cy=\"146\" r=\"7\" fill=\"#f5a623\"/><path d=\"M112 40 L96 72 H110 L102 98 L130 62 H114 L124 40 Z\" fill=\"#f5a623\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"166\" cy=\"32\" r=\"15\" fill=\"#ffd27a\"/><circle cx=\"100\" cy=\"88\" r=\"54\" fill=\"#fff2d0\"/><g transform=\"translate(100 88) scale(1)\"><g transform=\"rotate(-18)\"><rect x=\"-11\" y=\"-70\" width=\"22\" height=\"56\" rx=\"8\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"5\"/><circle cx=\"-11\" cy=\"-14\" r=\"13\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"5\"/><circle cx=\"11\" cy=\"-14\" r=\"13\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"5\"/></g><g transform=\"rotate(14)\"><rect x=\"-11\" y=\"16\" width=\"22\" height=\"54\" rx=\"8\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"5\"/><circle cx=\"0\" cy=\"18\" r=\"15\" fill=\"#fff\" stroke=\"#0a1c9c\" stroke-width=\"5\"/></g></g><circle cx=\"103\" cy=\"89\" r=\"10\" fill=\"#e8546a\"/><path d=\"M132 78 L150 72 M134 92 L154 94 M128 104 L144 116\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M33 100 Q46 98 46 110 V138\" fill=\"none\" stroke=\"#8a5a2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"34\" cy=\"32\" r=\"15\" fill=\"#ffd27a\"/><path transform=\"translate(100 80) scale(3.5)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><path d=\"M22 82 H66 L78 58 L94 110 L108 70 L118 82 H178\" fill=\"none\" stroke=\"#fff\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M82 30 Q78 14 92 10 M112 30 Q116 12 138 16\" fill=\"none\" stroke=\"#0450e6\" stroke-width=\"9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M100 24 V78 M100 66 L78 86 M100 66 L122 86\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M84 58 Q38 58 36 122 Q36 156 60 152 Q92 146 92 120 V70 Q92 58 84 58 Z\" fill=\"#0450e6\"/><path d=\"M116 58 Q162 58 164 122 Q164 156 140 152 Q108 146 108 120 V70 Q108 58 116 58 Z\" fill=\"#0450e6\"/><path d=\"M76 92 L60 104 M70 116 L54 132 M124 92 L140 104 M130 116 L146 132\" fill=\"none\" stroke=\"#9ec0ff\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M146 36 q10 -8 20 0 t20 0 M150 50 q10 -8 20 0 t18 0\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M96 14 V54\" fill=\"none\" stroke=\"#d99a6c\" stroke-width=\"13\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M90 44 Q92 56 112 50 Q152 46 152 78 Q150 112 104 112 Q82 112 72 100 Q86 94 94 86 Q104 72 90 44 Z\" fill=\"#f5a623\"/><path d=\"M72 104 Q52 112 70 122 H132 Q152 126 134 136 H70 Q54 142 72 148 H124\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"11\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"114\" cy=\"76\" r=\"3\" fill=\"#2a2f55\"/><circle cx=\"132\" cy=\"76\" r=\"3\" fill=\"#2a2f55\"/><path d=\"M116 88 Q123 93 130 88\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(176 40) scale(0.8)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M62 30 Q30 34 32 70 Q34 108 64 106 Q86 104 82 86 Q68 80 68 68 Q68 56 82 50 Q84 30 62 30 Z\" fill=\"#e8546a\"/><path d=\"M138 30 Q170 34 168 70 Q166 108 136 106 Q114 104 118 86 Q132 80 132 68 Q132 56 118 50 Q116 30 138 30 Z\" fill=\"#e8546a\"/><path d=\"M78 72 Q96 80 90 126 M122 72 Q104 80 110 126\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M72 134 Q74 120 100 122 Q126 120 128 134 Q126 162 100 162 Q74 162 72 134 Z\" fill=\"#ffd27a\"/><path d=\"M168 116 Q184 136 180 144 Q176 156 164 152 Q152 144 168 116 Z\" fill=\"#0450e6\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><rect x=\"36\" y=\"34\" width=\"86\" height=\"116\" rx=\"16\" fill=\"#0a1c9c\"/><rect x=\"46\" y=\"48\" width=\"66\" height=\"48\" rx=\"8\" fill=\"#fff\"/><text x=\"79\" y=\"80\" font-size=\"26\" font-weight=\"700\" fill=\"#0a1c9c\" text-anchor=\"middle\" font-family=\"sans-serif\">126</text><circle cx=\"62\" cy=\"122\" r=\"9\" fill=\"#f5a623\"/><circle cx=\"96\" cy=\"122\" r=\"9\" fill=\"#9ec0ff\"/><path d=\"M158 36 Q186 74 180 90 Q174 108 156 104 Q138 98 140 80 Q142 66 158 36 Z\" fill=\"#e8546a\"/><rect x=\"138\" y=\"122\" width=\"44\" height=\"26\" rx=\"7\" fill=\"#fff\"/><path d=\"M160 128 V142 M153 135 H167\" fill=\"none\" stroke=\"#0450e6\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M20 78 Q70 24 126 78 Q70 132 20 78 Z\" fill=\"#fff\"/><path d=\"M20 78 Q70 24 126 78 Q70 132 20 78 Z\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"73\" cy=\"78\" r=\"26\" fill=\"#0450e6\"/><circle cx=\"73\" cy=\"78\" r=\"12\" fill=\"#2a2f55\"/><circle cx=\"82\" cy=\"69\" r=\"5\" fill=\"#fff\"/><path d=\"M150 46 Q184 46 182 82 Q180 100 168 108 Q166 132 146 130 Q136 128 138 118 Q152 116 152 100 Q154 90 164 84 Q170 68 156 64 Q144 64 142 78 H132 Q132 48 150 46 Z\" fill=\"#f6c8a0\"/><path d=\"M150 46 Q184 46 182 82 Q180 100 168 108 Q166 132 146 130 Q136 128 138 118\" fill=\"none\" stroke=\"#d99a6c\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M188 58 Q198 76 188 96\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M34 18 L37.17 25.63 L45.41 26.29 L39.14 31.67 L41.05 39.71 L34 35.4 L26.95 39.71 L28.86 31.67 L22.59 26.29 L30.83 25.63 Z\" fill=\"#f5a623\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M42 20 C92 44 -4 66 46 92 C92 114 -2 130 42 152\" fill=\"none\" stroke=\"#0450e6\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M88 20 C38 44 134 66 84 92 C38 114 132 130 88 152\" fill=\"none\" stroke=\"#f5a623\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M54 30 H76 M52 58 H74 M56 92 H74 M54 120 H76 M52 146 H78\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"146\" cy=\"92\" r=\"48\" fill=\"#fff2d0\"/><path d=\"M124 110 Q146 96 168 110 L176 140 Q146 160 116 140 Z\" fill=\"#1fa37a\"/><circle cx=\"146\" cy=\"82\" r=\"27\" fill=\"#f6c8a0\"/><path d=\"M146 56 Q152 46 144 42\" fill=\"none\" stroke=\"#5a3418\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"137\" cy=\"82\" r=\"2.6\" fill=\"#2a2f55\"/><circle cx=\"155\" cy=\"82\" r=\"2.6\" fill=\"#2a2f55\"/><path d=\"M138 93 Q146 99 154 93\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(178 34) scale(0.8)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><path d=\"M46 56 L79 56\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"79\" cy=\"56\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L69.33 79.33\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"69.33\" cy=\"79.33\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L46 89\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"46\" cy=\"89\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L22.67 79.33\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"22.67\" cy=\"79.33\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L13 56\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"13\" cy=\"56\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L22.67 32.67\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"22.67\" cy=\"32.67\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L46 23\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"46\" cy=\"23\" r=\"4.5\" fill=\"#e8546a\"/><path d=\"M46 56 L69.33 32.67\" fill=\"none\" stroke=\"#e8546a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"69.33\" cy=\"32.67\" r=\"4.5\" fill=\"#e8546a\"/><circle cx=\"46\" cy=\"56\" r=\"22\" fill=\"#e8546a\"/><circle cx=\"39.4\" cy=\"51.6\" r=\"3.52\" fill=\"#fff\"/><circle cx=\"52.6\" cy=\"61.5\" r=\"4.4\" fill=\"#fff\"/><path d=\"M172 40 L194 40\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"194\" cy=\"40\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L187.56 55.56\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"187.56\" cy=\"55.56\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L172 62\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"172\" cy=\"62\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L156.44 55.56\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"156.44\" cy=\"55.56\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L150 40\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"150\" cy=\"40\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L156.44 24.44\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"156.44\" cy=\"24.44\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L172 18\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"172\" cy=\"18\" r=\"4.5\" fill=\"#1fa37a\"/><path d=\"M172 40 L187.56 24.44\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"187.56\" cy=\"24.44\" r=\"4.5\" fill=\"#1fa37a\"/><circle cx=\"172\" cy=\"40\" r=\"11\" fill=\"#1fa37a\"/><circle cx=\"168.7\" cy=\"37.8\" r=\"1.76\" fill=\"#fff\"/><circle cx=\"175.3\" cy=\"42.75\" r=\"2.2\" fill=\"#fff\"/><g transform=\"translate(128 90) scale(1.04)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(128 90) scale(1.04)\"><path d=\"M-13 -5 H13 V5 Q0 13 -13 5 Z\" fill=\"#fff\"/><path d=\"M-13 -4 L-17 -10 M13 -4 L17 -10\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M50 104 L78 114 V132 Q74 150 50 160 Q26 150 22 132 V114 Z\" fill=\"#0a1c9c\"/><path d=\"M38 132 L47 141 L63 123\" fill=\"none\" stroke=\"#fff\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><g transform=\"translate(68 90) scale(1.05)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M112 44 Q106 24 130 24 Q138 8 160 16 Q184 14 182 34 Q198 46 182 60 H122 Q104 58 112 44 Z\" fill=\"#c9ced9\"/><path d=\"M128 72 L122 84 M148 72 L142 84 M168 72 L162 84\" fill=\"none\" stroke=\"#9ec0ff\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M128 40 Q138 30 146 40 T164 40\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path transform=\"translate(158 118) scale(1.3)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/><circle cx=\"28\" cy=\"30\" r=\"13\" fill=\"#ffd27a\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><g transform=\"translate(46 104) scale(0.72)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#f5a623\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#5a3418\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(158 104) scale(0.72)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#1fa37a\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#2a2f55\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(82 44) scale(1)\"><rect x=\"-18\" y=\"-18\" width=\"36\" height=\"36\" rx=\"5\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-20\" r=\"8\" fill=\"#0450e6\"/><circle cx=\"20\" cy=\"0\" r=\"8\" fill=\"#0450e6\"/></g><g transform=\"translate(124 44) scale(1)\"><rect x=\"-18\" y=\"-18\" width=\"36\" height=\"36\" rx=\"5\" fill=\"#e8546a\"/><circle cx=\"0\" cy=\"-20\" r=\"8\" fill=\"#e8546a\"/><circle cx=\"20\" cy=\"0\" r=\"8\" fill=\"#e8546a\"/></g><g transform=\"translate(103 84) scale(1)\"><rect x=\"-18\" y=\"-18\" width=\"36\" height=\"36\" rx=\"5\" fill=\"#ffd27a\"/><circle cx=\"0\" cy=\"-20\" r=\"8\" fill=\"#ffd27a\"/><circle cx=\"20\" cy=\"0\" r=\"8\" fill=\"#ffd27a\"/></g><path d=\"M166 17 L169.44 25.27 L178.36 25.98 L171.56 31.81 L173.64 40.52 L166 35.85 L158.36 40.52 L160.44 31.81 L153.64 25.98 L162.56 25.27 Z\" fill=\"#f5a623\"/><path transform=\"translate(32 42) scale(0.7)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"166\" cy=\"30\" r=\"15\" fill=\"#ffd27a\"/><path d=\"M40 112 V158 M168 112 V158\" fill=\"none\" stroke=\"#c9ced9\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g transform=\"translate(98 68) scale(1.02)\"><path d=\"M-24 70 V32 Q-24 8 0 8 Q24 8 24 32 V70 Z\" fill=\"#0450e6\"/><circle cx=\"0\" cy=\"-12\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-8\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-9\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 -1 Q0 4 6 -1\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M80 90 L62 110 M116 90 L140 110\" fill=\"none\" stroke=\"#f6c8a0\" stroke-width=\"9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M28 112 H180\" fill=\"none\" stroke=\"#0a1c9c\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M22 60 L22 36 M13 46 L22 35 L31 46\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></svg>",
  "<svg aria-hidden=\"true\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 180\"><rect width=\"200\" height=\"180\" fill=\"#e8f0ff\"/><rect x=\"0\" y=\"150\" width=\"200\" height=\"30\" rx=\"0\" fill=\"#cfe0ff\"/><g transform=\"translate(14 22.4) scale(.86)\"><circle cx=\"34\" cy=\"32\" r=\"15\" fill=\"#ffd27a\"/><rect x=\"20\" y=\"90\" width=\"10\" height=\"66\" rx=\"4\" fill=\"#0a1c9c\"/><rect x=\"20\" y=\"124\" width=\"162\" height=\"14\" rx=\"4\" fill=\"#0a1c9c\"/><rect x=\"172\" y=\"108\" width=\"10\" height=\"48\" rx=\"4\" fill=\"#0a1c9c\"/><rect x=\"30\" y=\"110\" width=\"142\" height=\"16\" rx=\"6\" fill=\"#fff\"/><rect x=\"34\" y=\"100\" width=\"36\" height=\"14\" rx=\"7\" fill=\"#9ec0ff\"/><path d=\"M70 112 Q76 86 108 90 L160 100 Q172 104 172 112 Z\" fill=\"#0450e6\"/><g transform=\"translate(58 92) scale(0.9)\"><circle cx=\"0\" cy=\"-6\" r=\"19\" fill=\"#c9ced9\"/><circle cx=\"0\" cy=\"-2\" r=\"16\" fill=\"#f6c8a0\"/><circle cx=\"-6\" cy=\"-3\" r=\"2.2\" fill=\"#2a2f55\"/><circle cx=\"6\" cy=\"-3\" r=\"2.2\" fill=\"#2a2f55\"/><path d=\"M-6 5 Q0 10 6 5\" fill=\"none\" stroke=\"#2a2f55\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><path d=\"M92 58 Q112 34 134 56\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M122 58 L136 58 L137 43\" fill=\"none\" stroke=\"#1fa37a\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"150\" cy=\"112\" r=\"6\" fill=\"#e8546a\"/><path transform=\"translate(172 42) scale(0.8)\" d=\"M0 16 C-22 2 -18 -16 -6 -14 C-2 -13 0 -9 0 -7 C0 -9 2 -13 6 -14 C18 -16 22 2 0 16 Z\" fill=\"#e8546a\"/></g></svg>"
];
/* 重要度 per 単元 (1–3 bintang, dari buku). 0 = belum ada data, bintang tidak ditampilkan. */
const UNIT_BINTANG = { 1: 1, 2: 2, 3: 3, 4: 3, 5: 1, 6: 2, 7: 1, 8: 1, 9: 1, 10: 3, 11: 1, 12: 1, 13: 2, 14: 3, 15: 3, 16: 2, 17: 1, 18: 2, 19: 1, 20: 3, 21: 2, 22: 3, 23: 2, 24: 3, 25: 3, 26: 2, 27: 1, 28: 1, 29: 1, 30: 1, 31: 1, 32: 1, 33: 1, 34: 1, 35: 2, 36: 2, 37: 1, 38: 1 };
const bintangUnit = n => { const b = UNIT_BINTANG[n]; return b ? `<span class="u-bintang" role="img" aria-label="Tingkat penting ${b} dari 3" title="Tingkat penting ${b} dari 3">${'★'.repeat(b)}<i>${'☆'.repeat(3 - b)}</i></span>` : ''; };
const RYOIKI_KANA = { '人間と社会': '｜人間《にんげん》と｜社会《しゃかい》', 'こころとからだのしくみ': 'こころとからだのしくみ', '医療的ケア': '｜医療的《いりょうてき》ケア', '介護': '｜介護《かいご》' };
const SETSU = {
  '社会のしくみ': ['｜社会《しゃかい》のしくみ', 'Sistem masyarakat'], '人権と権利擁護': ['｜人権《じんけん》と｜権利擁護《けんりようご》', 'Hak asasi dan perlindungan hak'],
  '社会保障制度': ['｜社会保障制度《しゃかいほしょうせいど》', 'Sistem jaminan sosial'], 'こころのしくみ': ['こころのしくみ', 'Mekanisme jiwa'], 'からだのしくみ': ['からだのしくみ', 'Mekanisme tubuh'],
  '疾病や障害': ['｜疾病《しっぺい》や｜障害《しょうがい》', 'Penyakit dan disabilitas'], '医療的ケア': ['｜医療的《いりょうてき》ケア', 'Perawatan medis'], '介護の基本': ['｜介護《かいご》の｜基本《きほん》', 'Dasar-dasar perawatan'],
  '身体介護': ['｜身体介護《しんたいかいご》', 'Perawatan tubuh'], '生活援助': ['｜生活援助《せいかつえんじょ》', 'Bantuan kehidupan sehari-hari'], '相談援助': ['｜相談援助《そうだんえんじょ》', 'Konsultasi dan pendampingan']
};
const tipsMateri = () => LS.get('gp_tips_materi') ? '' : `<div class="mat-tips mb3"><b>💡 Cara membaca</b><span><b class="jp">単元</b> = Unit (bab yang dipelajari)</span><span><b class="jp">科目</b> = Mata pelajaran ujian</span><button type="button" data-act="tipsTutup">Sudah paham ✕</button></div>`;
ACT.tipsTutup = el => { LS.set('gp_tips_materi', 1); el.closest('.mat-tips').remove(); };
ACT.kamBuka = el => { const buka = el.classList.toggle('buka'); el.firstElementChild.setAttribute('aria-expanded', buka); };
function bagianHTML(r) {
  const urut = [...new Set(TANGEN.slice(1).map(t => t[0]))], nomor = TANGEN.map((t, i) => t && t[0] === r ? i : 0).filter(Boolean);
  return `<div class="mat-bagian mb3"><div><small>BAGIAN ${urut.indexOf(r) + 1}</small><h3 class="jp">${furi(RYOIKI_KANA[r] || r)}</h3><p>${esc(RYOIKI_ID[r] || '')}</p></div><span class="jp">単元 ${nomor[0]}–${nomor[nomor.length - 1]} (Unit ${nomor[0]}–${nomor[nomor.length - 1]})</span></div>`;
}
function matKartuTangen(m, kamPilih) {
  const n = noTangen(m), t = TANGEN[n], ks = kamokuMateri(m);
  const art = UNIT_ART[n];
  return `<div class="bl-buku ${art ? 'art' : ''} ${m.selesai ? 'done' : ''}" data-act="bukaMateri" data-id="${esc(m.id)}" role="button" tabindex="0">
      ${art ? `<div class="cov">${art}<b>単元${n} (Unit ${n})</b></div>` : `<div class="cov"><small>単元<br>Unit</small><b>${n}</b></div>`}
      <div class="tx"><b class="jp">${furi(m.judul)}${bintangUnit(n)}</b><span class="id">${esc(t[3])} · ${m.tipe === 'gambar' ? m.jumlah_gambar + ' gambar' : m.tipe === 'teks' ? 'Teks' : 'PDF'}</span>
      <div class="prog">${m.selesai ? `<span class="chip ok">${ic('check')} Selesai</span>` : `<span class="chip red">Baca sekarang</span>`}</div>
      ${ks.length ? `<div class="kam" data-act="kamBuka"><button type="button" aria-expanded="false">📝 Dipakai di ${ks.length} 科目 ujian</button><ul>${ks.map(k => `<li class="${k === kamPilih ? 'on' : ''}"><b class="jp">${esc(k)}</b><span>${esc((DEK_KAMOKU[k] || [])[1] || '')}</span></li>`).join('')}</ul></div>` : ''}</div></div>`;
}
function matKartuKunci(n) {
  const t = TANGEN[n];
  return `<div class="bl-buku lock"><div class="cov"><small>単元<br>Unit</small><b>${n}</b></div><div class="tx"><b class="jp">${esc(t[2])}${bintangUnit(n)}</b><span class="id">${esc(t[3])}</span><div class="prog">${ic('lock_clock')} Segera hadir</div></div></div>`;
}
function matKartuGaleri(m, kamPilih) {
  const n = noTangen(m), t = TANGEN[n], ks = kamokuMateri(m);
  return `<div class="card hov tap col gap2" data-act="bukaMateri" data-id="${esc(m.id)}" role="button" tabindex="0" style="padding:12px">
      <div style="position:relative;aspect-ratio:16/10;border-radius:12px;background:${m.selesai ? '#DCFCE7' : 'var(--c-pale)'};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:${m.selesai ? '#15803D' : 'var(--c-primary)'}">
        <span style="font-family:var(--f-head);font-size:13px;font-weight:700;opacity:.8">単元 (Unit)</span><span style="font-family:var(--f-head);font-size:40px;font-weight:800;line-height:1">${n}</span>${ic(m.selesai ? 'check_circle' : 'photo_library')}
        <span class="chip ${m.selesai ? 'ok' : 'navy'}" style="position:absolute;top:8px;right:8px">${m.selesai ? 'Selesai' : (m.jumlah_gambar || 0) + ' gambar'}</span></div>
      <b class="jp" style="line-height:2">${furi(m.judul)}</b><span class="tiny muted" style="margin-top:-6px">${esc(t[3])}</span>
      <div class="row wrap" style="gap:4px">${ks.map(k => `<span class="chip ${k === kamPilih ? 'navy' : 'pale'} jp">${esc(k)}</span>`).join('')}</div></div>`;
}
function matGrupHTML(kel, kosongLbl) {
  const semua = S.boot.materi.filter(m => m.kelompok === kel);
  if (!semua.length) return `<div class="card empty">${ic('folder_open')}<p>${kosongLbl}</p></div>`;
  const part = S.ui.matPart || '', kam = S.ui.matKam || '';
  const cocok = m => { const ks = kamokuMateri(m); return (!kam || ks.includes(kam)) && (!part || ks.some(k => PART_KAMOKU[part].includes(k))); };
  const list = semua.filter(cocok), unit = list.filter(noTangen).sort((a, b) => noTangen(a) - noTangen(b) || num(a.urutan) - num(b.urutan)), lain = list.filter(m => !noTangen(m));
  const kamAda = KAMOKU_RESMI.filter(k => semua.some(m => kamokuMateri(m).includes(k)));
  const bar = `<div class="card col gap2 mb3"><div class="row wrap gap2" style="align-items:center"><div class="seg">${[['', 'Semua'], ['A', 'Aパート'], ['B', 'Bパート'], ['C', 'Cパート']].map(t => `<button class="${part === t[0] ? 'on' : ''}" data-act="matPart" data-v="${t[0]}">${t[1]}</button>`).join('')}</div>
    <select class="inp jp" id="matKam" style="max-width:260px;border-radius:999px;margin-left:auto" aria-label="Filter 科目"><option value="">Semua 科目</option>${kamAda.map(k => `<option value="${esc(k)}" ${k === kam ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
    <span class="tiny muted">${list.length} dari ${semua.length} materi${part ? ' · ' + part + 'パート' : ''}${kam ? ' · terkait ' + esc(kam) : ''}. ${kel === 'terjemahan' ? 'Tekan 📝 di kartu untuk melihat 科目 ujiannya.' : 'Label 科目 menunjukkan 科目 ujian yang memakai materi ini.'}</span></div>`;
  if (kel === 'terjemahan' && !part && !kam) {
    const adaN = {}, setsu = {}; unit.forEach(m => { adaN[noTangen(m)] = 1; setsu[TANGEN[noTangen(m)][1]] = 1; });
    for (let n = 1; n < TANGEN.length; n++) if (!adaN[n] && setsu[TANGEN[n][1]]) unit.push({ lock: true, n });
    unit.sort((a, b) => (a.lock ? a.n : noTangen(a)) - (b.lock ? b.n : noTangen(b)));
  }
  let html = '', r0 = '', s0 = '';
  unit.forEach(m => { const t = TANGEN[m.lock ? m.n : noTangen(m)];
    if (t[0] !== r0) { if (s0) html += '</div>'; if (r0) html += '</div>'; html += `<div class="mat-grup mb4">` + (kel === 'terjemahan' ? bagianHTML(t[0]) : `<h3 class="jp mb1">${esc(t[0])}</h3><p class="tiny muted mb2">${esc(RYOIKI_ID[t[0]] || '')}</p>`); r0 = t[0]; s0 = ''; }
    if (t[1] !== s0) { if (s0) html += '</div>'; const st = SETSU[t[1]] || [t[1], '']; html += `<div class="sec-title small jp mt2 mb2">${kel === 'terjemahan' ? `<span>${furi(st[0])}</span><span class="mat-arti">${esc(st[1])}</span>` : esc(t[1])}</div><div class="grid ${kel === 'ilustrasi' ? 'g3' : 'g2'} mb2">`; s0 = t[1]; }
    html += m.lock ? matKartuKunci(m.n) : kel === 'ilustrasi' ? matKartuGaleri(m, kam) : matKartuTangen(m, kam); });
  if (unit.length) html += '</div></div>';
  if (lain.length) html += `<div class="mat-grup mb4"><h3 class="mb2">Materi lainnya</h3>` + KAMOKU_RESMI.concat(['総合問題']).map(k => { const it = lain.filter(m => kamokuMateri(m)[0] === k); return it.length ? `<h4 class="jp mb2 mt2">${kanaHead(k)}</h4><div class="grid g3">${it.map(matKartu).join('')}</div>` : ''; }).join('') + `${lain.filter(m => !kamokuMateri(m).length).length ? `<div class="grid g3 mt2">${lain.filter(m => !kamokuMateri(m).length).map(matKartu).join('')}</div>` : ''}</div>`;
  return (kel === 'terjemahan' ? tipsMateri() : '') + bar + (html || '<div class="card empty">Tidak ada materi untuk pilihan ini.</div>');
}
ACT.matPart = el => { S.ui.matPart = el.dataset.v || ''; render(false); };
const tgKosa = k => { const n = num(k.tangen); return TANGEN[n] ? n : 0; };
const cocokKosa = f => k => (!f.td || tdAda('kosa', k.id)) && (!f.ks || (!tgKosa(k) && k.kamoku === f.ks)) && (!f.tg || tgKosa(k) === +f.tg) && (!f.pen || k.penting) && (!f.kam || k.kamoku === f.kam || (tgKosa(k) && TANGEN[tgKosa(k)][4].some(i => KAMOKU_RESMI[i - 1] === f.kam)));
function dekKosaHTML(kam) {
  const B = S.boot, stt = B.kosakata_status, kartu = [];
  const dek = (o, list, data) => { const h = list.filter(k => stt[k.id] === 'hafal').length, b = list.filter(k => stt[k.id] === 'belum').length, p = pct(h, list.length);
    const st = p >= 100 ? '<span class="dek-st ok">✓ Selesai</span>' : h || b ? `<span class="dek-st">${h} hafal · ${b} belum</span>` : '<span class="dek-st">Belum dimulai</span>';
    return `<div class="card dek dek-${o.w} hov tap" data-act="modeHafalan" ${data} role="button" tabindex="0" aria-label="${esc(plainJP(o.jdl))} · ${list.length} kata">
      <div class="dek-ic" aria-hidden="true"><span>${o.ic}</span></div>
      <div class="dek-isi"><span class="dek-lbl">${o.lbl}</span><b class="dek-jdl jp">${furi(o.jdl)}</b><span class="dek-sub">${esc(o.sub)}</span>
        <div class="dek-meta"><span class="dek-jml">${list.length} kata</span>${st}</div></div>
      <div class="dek-ring" style="--p:${p}"><b>${p}%</b></div></div>`; };
  const sulit = B.kosakata.filter(k => tdAda('kosa', k.id) && (!kam || cocokKosa({ kam })(k)));
  kartu.push(sulit.length ? dek({ ic: '🔖', w: 'p', lbl: '🔖 Kata sulit', jdl: '｜難《むずか》しい｜言葉《ことば》', sub: 'Kata yang kamu tandai sendiri' }, sulit, `data-td="1" data-kam="${esc(kam)}"`)
    : `<div class="card dek dek-p dek-kosong"><div class="dek-ic" aria-hidden="true"><span>🔖</span></div><div class="dek-isi"><span class="dek-lbl">🔖 Kata sulit</span><b class="dek-jdl jp">${furi('｜難《むずか》しい｜言葉《ことば》')}</b><span class="dek-sub">Masih kosong. Saat belajar flash card, tekan <b>Tandai kata sulit</b> pada kata yang susah diingat.</span></div></div>`);
  const pen = B.kosakata.filter(k => k.penting && (!kam || cocokKosa({ kam })(k)));
  if (pen.length) kartu.push(dek({ ic: '⭐', w: 'y', lbl: '★ Kata prioritas', jdl: kam ? kanaHeadRaw(kam) : '｜大事《だいじ》な｜言葉《ことば》', sub: kam ? 'Kata paling penting di 科目 ini' : 'Kata paling penting dari semua 単元 (Unit)' }, pen, `data-pen="1" data-kam="${esc(kam)}"`));
  const per = {}; B.kosakata.forEach(k => { const n = tgKosa(k); if (n && (!kam || cocokKosa({ kam })(k))) (per[n] = per[n] || []).push(k); });
  let unit = '', r0 = '', s0 = '';
  Object.keys(per).sort((a, b) => a - b).forEach(n => { const t = TANGEN[n];
    if (t[0] !== r0) { if (r0) unit += '</div></div>'; unit += '<div class="mat-grup mb4">' + bagianHTML(t[0]); r0 = t[0]; s0 = ''; }
    if (t[1] !== s0) { if (s0) unit += '</div>'; const st = SETSU[t[1]] || [t[1], '']; unit += `<div class="sec-title small jp mt2 mb2"><span>${furi(st[0])}</span><span class="mat-arti">${esc(st[1])}</span></div><div class="grid g2 mb2">`; s0 = t[1]; }
    unit += dekUnit(+n, per[n]); });
  if (unit) unit += '</div></div>';
  const perK = {}; B.kosakata.forEach(k => { if (!tgKosa(k) && k.kamoku && (!kam || k.kamoku === kam)) (perK[k.kamoku] = perK[k.kamoku] || []).push(k); });
  const soal = urutKamoku(Object.keys(perK).map(x => ({ kamoku: x }))).filter(x => perK[x]).map(x => { const d = DEK_KAMOKU[x] || ['📘', 'Dari soal ujian', 'n'];
    return dek({ ic: d[0], w: d[2], lbl: x === '人物' ? '👤 Tokoh penting' : 'Kosakata soal', jdl: x === '人物' ? '｜人物《じんぶつ》' : kanaHeadRaw(x), sub: d[1] }, perK[x], `data-ks="${esc(x)}"`); });
  if (!kartu.length && !soal.length && !unit) return '';
  return tipsMateri() + (kartu.length ? `<div class="row-b mt3 mb2"><h3 class="sec-title">Pilih dek flash card</h3><span class="tiny muted">Per 単元 (Unit) buku</span></div><div class="grid g2 dek-grid mb4">${kartu.join('')}</div>` : '')
    + unit
    + (soal.length ? `<div class="row-b mt3 mb2"><h3 class="sec-title">Kosakata dari soal ujian</h3><span class="tiny muted">Per 科目</span></div><div class="grid g3 dek-grid">${soal.join('')}</div>` : '');
}
function dekUnit(n, list) {
  const stt = S.boot.kosakata_status, t = TANGEN[n], art = UNIT_ART[n];
  const h = list.filter(k => stt[k.id] === 'hafal').length, b = list.filter(k => stt[k.id] === 'belum').length, p = pct(h, list.length);
  const st = p >= 100 ? `<span class="chip ok">${ic('check')} Selesai</span>` : h || b ? `<span class="chip pale">${h} hafal · ${b} belum</span>` : '<span class="chip red">Mulai hafalkan</span>';
  return `<div class="bl-buku dk ${art ? 'art' : ''} ${p >= 100 ? 'done' : ''}" data-act="modeHafalan" data-tg="${n}" role="button" tabindex="0" aria-label="単元${n} (Unit ${n}) · ${list.length} kata">
      ${art ? `<div class="cov">${art}<b>単元${n} (Unit ${n})</b></div>` : `<div class="cov"><small>単元<br>Unit</small><b>${n}</b></div>`}
      <div class="tx"><b class="jp">${furi(TANGEN_KANA[n] || t[2])}${bintangUnit(n)}</b><span class="id">${esc(t[3])} · ${list.length} kata</span><div class="prog">${st}</div></div>
      <div class="dek-ring" style="--p:${p}"><b>${p}%</b></div></div>`;
}
function kosaList(daftar) {
  const stt = S.boot.kosakata_status;
  return daftar.map(k => { const s = stt[k.id]; return `<div class="card list-card"><div class="kbox" style="border-radius:50%;${s === 'hafal' ? 'background:#DCFCE7;color:#15803D' : s === 'belum' ? 'background:#FFDAD6;color:var(--c-bad)' : ''}">${ic(s === 'hafal' ? 'done' : s === 'belum' ? 'replay' : 'fiber_new')}</div>
    <div class="f1"><div class="row wrap"><span class="jp" style="font-size:19px;font-weight:700;line-height:2">${furi(k.jp)}</span>${k.penting ? '<span class="chip red">★ Prioritas</span>' : ''}${tgKosa(k) ? `<span class="chip pale">単元${tgKosa(k)} (Unit ${tgKosa(k)})</span>` : ''}</div><div class="small muted terj">${esc(k.arti)}</div>${k.cjp ? `<div class="tiny mt1 jp" style="line-height:2">${furi(k.cjp)}</div>` : ''}${k.cid ? `<div class="tiny muted terj">${esc(k.cid)}</div>` : ''}</div>
    <div class="col gap1" style="align-items:flex-end">${kosaTdIco(k.id)}<button class="btn-ico sm" data-act="lapor" data-tipe="kosakata" data-id="${esc(k.id)}" aria-label="Laporkan">${ic('flag')}</button></div></div>`; }).join('') || '<div class="card empty">Tidak ada kata yang cocok.</div>';
}
/* Daftar kata: tampil setelah memilih 科目 atau mengetik kata; isi kata dimuat bila belum ada di HP */
function kosaDaftarHTML(kam, q) {
  const B = S.boot;
  if (!kam && !q) return '<div class="card empty small">Pilih 科目 di atas, atau ketik kata yang dicari, untuk melihat daftar kata.</div>';
  const calon = B.kosakata.filter(k => !kam || k.kamoku === kam);
  const kurang = calon.filter(k => !kAda(k) && !_kosaCoba[k.id]);
  if (kurang.length) {
    kosaPastikan(kurang.map(k => k.id), () => { const el = $('#listKosa'); if (el) el.innerHTML = kosaDaftarHTML(S.ui.kamoku || '', S.ui.qKosa || ''); });
    return '<div class="card empty small">Memuat daftar kata…</div>';
  }
  const s = String(q || '').toLowerCase();
  const daftar = calon.filter(k => kAda(k) && (!s || (plainJP(k.jp) + k.jp + k.arti + plainJP(k.cjp)).toLowerCase().indexOf(s) > -1));
  const n = S.ui.kosaN || 60;
  const tampil = daftar.slice(0, n);
  const isi = kam ? kosaList(tampil) : urutKamoku(tampil).filter(x => tampil.some(k => k.kamoku === x)).map(x => `<div class="mat-grup mb3"><h3 class="jp mb2">${kanaHead(x)}</h3><div class="col gap2">${kosaList(tampil.filter(k => k.kamoku === x))}</div></div>`).join('') || '<div class="card empty">Tidak ada kata yang cocok.</div>';
  return isi + (daftar.length > n ? `<button class="btn btn-light btn-block mt2" data-act="kosaLagi">Tampilkan lebih banyak (${daftar.length - n} kata lagi)</button>` : '');
}
ACT.kosaLagi = () => { S.ui.kosaN = (S.ui.kosaN || 60) + 60; const el = $('#listKosa'); if (el) el.innerHTML = kosaDaftarHTML(S.ui.kamoku || '', S.ui.qKosa || ''); };
/* Daftar kosakata: satu 科目 jika difilter, selain itu dikelompokkan 12 科目 */
function kosaGrup(daftar, kam) {
  if (kam) return kosaList(daftar);
  return urutKamoku(daftar).map(k => { const items = daftar.filter(x => x.kamoku === k); return `<div class="mat-grup mb3"><h3 class="jp mb2">${kanaHead(k)}</h3>${items.length ? `<div class="col gap2">${kosaList(items)}</div>` : '<p class="tiny muted">Belum ada kosakata untuk 科目 ini.</p>'}</div>`; }).join('');
}
AFTER['m/belajar'] = () => {
  const q = $('#qKosa'); if (q) q.addEventListener('input', debounce(() => { S.ui.qKosa = q.value; S.ui.kosaN = 60; $('#listKosa').innerHTML = kosaDaftarHTML(S.ui.kamoku || '', q.value); }, 200));
  const k = $('#kamKosa'); if (k) k.addEventListener('change', () => { S.ui.kamoku = k.value; S.ui.kosaN = 60; render(false); });
  const mk = $('#matKam'); if (mk) mk.addEventListener('change', () => { S.ui.matKam = mk.value; render(false); });
};

/* ---------- Flashcard (kartu hafalan) ---------- */
ACT.modeHafalan = async el => {
  const d = (el && el.dataset) || {}, B = S.boot, stt = B.kosakata_status, deck = [];
  const f = { tg: d.tg || '', pen: d.pen || '', ks: d.ks || '', td: d.td || '', kam: d.tg || d.ks ? '' : (d.kam !== undefined ? d.kam : S.ui.kamoku || '') };
  const label = f.td ? '🔖 Kata sulit' + (f.kam ? ' · ' + f.kam : '') : f.tg ? `単元${f.tg} (Unit ${f.tg}) ${TANGEN[f.tg][2]}` : f.ks ? (f.ks === '人物' ? '👤 Tokoh Penting · 人物' : 'Kosakata Soal · ' + f.ks) : f.pen ? '★ Kata prioritas' + (f.kam ? ' · ' + f.kam : '') : (f.kam || 'Semua 科目');
  B.kosakata.filter(cocokKosa(f)).forEach(k => { const s = stt[k.id]; const n = s === 'belum' ? 3 : s === 'hafal' ? 1 : 2; for (let i = 0; i < n; i++) deck.push(k.id); if (k.penting && s !== 'hafal') deck.push(k.id); });
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const uniq = []; deck.forEach(id => { if (uniq[uniq.length - 1] !== id) uniq.push(id); });
  if (!uniq.length) return toast('Belum ada kosakata', 'warn');
  if (B.kosa_c && uniq.some(id => !KD.w[id] && !_kosaCoba[id])) {
    toast('Memuat kartu…', 'info');
    try { await kosaMuat(uniq); } catch (e) { return toast((e && e.message) || 'Gagal memuat kosakata', 'err'); }
  }
  const siap = uniq.filter(id => !B.kosa_c || KD.w[id]);
  if (!siap.length) return toast('Kosakata belum bisa dimuat. Coba lagi.', 'warn');
  S.kartu = { deck: siap, i: 0, flip: false, f, label }; go('m/kartu');
};
R['m/kartu'] = () => {
  const B = S.boot, F = S.kartu; S.ui.title = 'Kartu Hafalan';
  if (!F) { setTimeout(() => go('m/belajar', { tab: 'kosakata' }, { replace: true }), 0); return ''; }
  const k = B.kosakata.find(x => x.id === F.deck[F.i]) || B.kosakata[0], s = B.kosakata_status[k.id];
  const semua = B.kosakata.filter(cocokKosa(F.f || { kam: F.kam })), hafal = semua.filter(x => B.kosakata_status[x.id] === 'hafal').length;
  return `<div class="fc-hal col gap3 ${tgCls('kosa')}"><div class="fc-layar">${togBar('kosa')}
    <div class="row-b"><span class="chip pale jp">${esc(F.label || F.kam || 'Semua 科目')}</span><span class="small muted">${F.i + 1} dari ${F.deck.length} kartu · ${hafal}/${semua.length} hafal</span></div>
    <div class="bar"><i style="width:${pct(F.i + 1, F.deck.length)}%"></i></div>
    <div class="fc-wrap"><div class="fc ${F.flip ? 'flip' : ''}" id="fc" data-act="balik" role="button" aria-label="Balik kartu" tabindex="0">
      <div class="face front"><div class="row-b"><div class="row">${k.penting ? '<span class="chip red">★ Sering keluar ujian</span>' : ''}<span class="chip ghost">${s === 'hafal' ? 'Hafal ✓' : s === 'belum' ? 'Belum ↺' : 'Baru'}</span></div></div>
        <div class="kanji">${furi(k.jp)}</div>
        ${k.cjp ? `<div style="background:var(--c-s1);border-radius:12px;padding:10px 12px"><div class="tiny bold" style="color:var(--c-primary-2)">${ic('menu_book')} CONTOH KALIMAT</div><div class="jp mt1" style="font-size:15px;line-height:2.1">${furi(k.cjp)}</div></div>` : ''}
        <div class="center tiny muted mt3">${ic('touch_app')} Sentuh kartu untuk lihat arti</div></div>
      <div class="face back"><div class="terj"><div class="tiny bold" style="color:var(--c-primary-2);text-transform:uppercase">Arti bahasa Indonesia</div>
        <div style="font-family:var(--f-head);font-size:24px;font-weight:700;color:var(--c-head)" class="mt1">${esc(k.arti)}</div></div>
        <div class="jp mt3" style="font-size:20px;line-height:2.1">${furi(k.jp)}</div>
        ${k.cid ? `<div class="mt3 terj" style="background:var(--c-pale);border-radius:12px;padding:10px 12px"><div class="jp small" style="line-height:2">${furi(k.cjp)}</div><div class="small mt1">${esc(k.cid)}</div></div>` : ''}
        ${k.img ? `<img src="${esc(k.img)}" alt="" class="mt3" style="max-height:120px;object-fit:contain" loading="lazy">` : ''}
        <div class="center tiny muted" style="margin-top:auto">${ic('touch_app')} Sentuh untuk kembali</div></div>
    </div><div class="fc-aksi">${kosaTdIco(k.id)}<button class="btn-ico sm" data-act="lapor" data-tipe="kosakata" data-id="${esc(k.id)}" aria-label="Laporkan">${ic('flag')}</button></div></div>
    <div class="fc-tombol"><button class="fc-nav" data-act="kartuNav" data-d="-1" aria-label="Sebelumnya">${ic('chevron_left')}</button><button class="btn btn-bad f1" data-act="hafal" data-v="belum">${ic('thumb_down')} Belum Hafal</button><button class="btn btn-ok f1" data-act="hafal" data-v="hafal">${ic('check_circle')} Sudah Hafal</button><button class="fc-nav" data-act="kartuNav" data-d="1" aria-label="Berikutnya">${ic('chevron_right')}</button></div>
    <button class="btn btn-light btn-block kq-mulai" data-act="kuisKata">${ic('quiz')} Kuis 10 kata</button></div>
    <div class="row card" style="background:linear-gradient(90deg,var(--c-pale),var(--c-s2));box-shadow:none">${stamp('sm')}<p class="small f1">Target hari ini: <b>15 kata hafal</b>. Kamu pasti bisa lulus Kaigo Fukushishi!</p></div></div>`;
};
/* Flash card satu layar: tinggi area kartu + tombol mengikuti tinggi layar (HP & laptop) */
function fcPas() {
  const el = $('.fc-layar'); if (!el) return;
  let atas = 0; for (let n = el; n; n = n.offsetParent) atas += n.offsetTop;
  const nav = $('.bnav'), r = nav && nav.offsetParent !== undefined && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect() : null;
  const bawah = r ? window.innerHeight - r.top + 8 : 14;
  el.style.height = Math.max(380, window.innerHeight - atas - bawah) + 'px';
}
AFTER['m/kartu'] = fcPas;
window.addEventListener('resize', () => fcPas());
/* ---------- Kuis kosakata 10 kata (27 Des 2026) ----------
 * Memakai kosakata yang sama dengan flash card, diperiksa di HP (tanpa tabel baru).
 * Kata yang salah masuk dek Kata sulit lewat antrean sinkron yang sudah ada. */
const kqArti = k => String(k.arti || '').trim().toLowerCase();
async function kqMulai(f, label, ulang) {
  const B = S.boot; if (!B) return;
  const pool = B.kosakata.filter(cocokKosa(f));
  const tingkat = k => { const s = B.kosakata_status[k.id]; return s === 'belum' ? 0 : s === 'hafal' ? 3 : k.penting ? 1 : 2; };
  let ids = ulang || acakList(pool).sort((a, b) => tingkat(a) - tingkat(b)).slice(0, 10).map(k => k.id);
  if (!ids.length) return toast('Belum ada kosakata', 'warn');
  // calon pilihan pengecoh: dari dek yang sama, ditambah dek lain bila kurang
  let calon = acakList(pool).slice(0, 40).map(k => k.id);
  if (calon.length < 12) calon = calon.concat(acakList(B.kosakata).slice(0, 30).map(k => k.id));
  const semua = [...new Set(ids.concat(calon))];
  if (B.kosa_c && semua.some(id => !KD.w[id] && !_kosaCoba[id])) {
    toast('Memuat kuis…', 'info');
    try { await kosaMuat(semua); } catch (e) { return toast((e && e.message) || 'Gagal memuat kosakata', 'err'); }
  }
  const peta = new Map(B.kosakata.map(k => [k.id, k]));
  const isi = id => { const k = peta.get(id); return k && k.jp && k.arti ? k : null; };
  const bahan = semua.map(isi).filter(Boolean), soal = [];
  acakList(ids).forEach(id => {
    const k = isi(id); if (!k) return;
    const pakai = new Set([kqArti(k)]), opsi = [k.arti];
    for (const x of acakList(bahan)) { if (opsi.length >= 4) break; if (!pakai.has(kqArti(x))) { pakai.add(kqArti(x)); opsi.push(x.arti); } }
    const acak = acakList(opsi);
    soal.push({ id, opsi: acak, kunci: acak.indexOf(k.arti) });
  });
  if (!soal.length || soal[0].opsi.length < 2) return toast('Kosakata belum cukup untuk kuis', 'warn');
  S.kuisKata = { f, label, soal, i: 0, pilih: -1, benar: 0, salah: [] };
  if (S.route === 'm/kuiskata') { render(false); window.scrollTo(0, 0); } else go('m/kuiskata');
}
ACT.kuisKata = () => { const F = S.kartu; if (F) return kqMulai(F.f, F.label); };
ACT.kqLagi = () => { const Q = S.kuisKata; return kqMulai(Q.f, Q.label); };
ACT.kqUlang = () => { const Q = S.kuisKata; return kqMulai(Q.f, Q.label, Q.salah.slice()); };
ACT.kqPilih = el => {
  const Q = S.kuisKata; if (!Q || Q.pilih > -1) return;
  const q = Q.soal[Q.i]; Q.pilih = num(el.dataset.n);
  if (Q.pilih === q.kunci) Q.benar++;
  else { Q.salah.push(q.id); if (!tdAda('kosa', q.id)) tdSet('kosa', q.id, true); }
  catatAktivitas(); render(false);
};
ACT.kqLanjut = () => { const Q = S.kuisKata; if (!Q || Q.pilih < 0) return; Q.i++; Q.pilih = -1; render(false); window.scrollTo(0, 0); };
R['m/kuiskata'] = () => {
  const B = S.boot, Q = S.kuisKata; S.ui.title = 'Kuis Kosakata';
  if (!Q) { setTimeout(() => go('m/belajar', { tab: 'kosakata' }, { replace: true }), 0); return ''; }
  const kata = id => B.kosakata.find(x => x.id === id) || { jp: '', arti: '' };
  const kepala = `<div><span class="chip pale jp">${esc(Q.label || 'Semua 科目')}</span></div>`;
  if (Q.i >= Q.soal.length) {
    const n = Q.soal.length, v = Q.benar / n;
    const pesan = v === 1 ? 'Sempurna! Semua benar 🎉' : v >= .8 ? 'Bagus, tinggal sedikit lagi!' : v >= .5 ? 'Lumayan, ulangi yang salah ya!' : 'Tidak apa-apa, coba lagi pelan-pelan.';
    return `<div class="fc-hal col gap3 ${tgCls('kosa')}">${kepala}
      <div class="card center"><div class="small muted">Selesai! Nilai kamu</div><div class="kq-nilai ${v >= .8 ? 'ok' : ''}">${Q.benar}/${n}</div><b>${pesan}</b></div>
      ${Q.salah.length ? `<b class="small">${Q.salah.length} kata perlu diulang · masuk 🔖 Kata sulit</b>
      ${Q.salah.map(id => { const k = kata(id); return `<div class="card kq-salah"><span class="jp">${furi(k.jp)}</span><span class="small">${esc(k.arti)}</span></div>`; }).join('')}
      <button class="btn btn-primary btn-block" data-act="kqUlang">Ulangi yang salah</button>` : ''}
      <button class="btn btn-light btn-block" data-act="kqLagi">Kuis 10 kata lagi</button>
      <button class="btn btn-light btn-block" data-act="back">Kembali ke Flash Card</button></div>`;
  }
  const q = Q.soal[Q.i], k = kata(q.id), sudah = Q.pilih > -1, tepat = Q.pilih === q.kunci;
  return `<div class="fc-hal col gap3 ${tgCls('kosa')}"><div class="kq-layar">${kepala}
    <div class="row-b small"><span>Soal ${Q.i + 1} dari ${Q.soal.length}</span><span>Benar: ${Q.benar}</span></div>
    <div class="bar"><i style="width:${pct(Q.i + 1, Q.soal.length)}%"></i></div>
    <div class="card kq-tanya"><div class="small muted">Apa arti kata ini?</div><div class="jp kq-kata">${furi(k.jp)}</div></div>
    ${q.opsi.map((o, n) => { const c = !sudah ? '' : n === q.kunci ? 'benar' : n === Q.pilih ? 'salah' : 'redup';
      return `<button class="kq-opsi ${c}" data-act="kqPilih" data-n="${n}" ${sudah ? 'aria-disabled="true"' : ''}><i>${c === 'benar' ? '✓' : c === 'salah' ? '✕' : 'ABCD'[n]}</i><span>${esc(o)}</span></button>`; }).join('')}
    ${sudah ? `<div class="kq-info ${tepat ? 'ok' : 'no'}" role="status"><b>${tepat ? 'Benar!' : 'Belum tepat.'}</b>${k.cid ? ' Contoh: ' + esc(k.cid) : ''}</div>
    <button class="btn btn-primary btn-block kq-lanjut" data-act="kqLanjut">${Q.i + 1 < Q.soal.length ? 'Lanjut →' : 'Lihat nilai →'}</button>` : ''}</div></div>`;
};
/* Tombol Lanjut selalu terlihat di atas menu bawah HP */
AFTER['m/kuiskata'] = () => {
  const b = $('.kq-lanjut'); if (!b) return;
  const nav = $('.bnav'), r = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect() : null;
  const bawah = r ? window.innerHeight - r.top + 8 : 12;
  b.style.bottom = bawah + 'px';
  // geser seperlunya agar penjelasan tidak tertutup tombol Lanjut
  const lebih = $('.kq-layar').getBoundingClientRect().bottom - (window.innerHeight - bawah);
  if (lebih > 0) window.scrollBy(0, lebih);
};
function kartuTdBtn(id) {
  const on = tdAda('kosa', id);
  return `<button class="btn btn-light btn-block kd-btn ${on ? 'td-on' : ''}" data-act="tandaiKata" data-id="${esc(id)}" aria-pressed="${on}">${ic('bookmark', on ? 'fill' : '')} <span>${on ? 'Tersimpan di Kata sulit · ketuk untuk hapus' : 'Tandai kata sulit'}</span></button>`;
}
function kosaTdIco(id) {
  const on = tdAda('kosa', id);
  return `<button class="btn-ico sm kd-ico ${on ? 'td-on' : ''}" data-act="tandaiKata" data-id="${esc(id)}" data-kecil="1" aria-pressed="${on}" aria-label="${on ? 'Hapus dari Kata sulit' : 'Tandai kata sulit'}">${ic('bookmark', on ? 'fill' : '')}</button>`;
}
ACT.tandaiKata = el => {
  const id = el.dataset.id; if (!id || !S.boot) return;
  const on = !tdAda('kosa', id); tdSet('kosa', id, on);
  const baru = document.createElement('div'); baru.innerHTML = el.dataset.kecil ? kosaTdIco(id) : kartuTdBtn(id);
  el.replaceWith(baru.firstElementChild);
  toast(on ? 'Disimpan ke dek Kata sulit' : 'Dihapus dari Kata sulit', on ? 'ok' : 'info', 1800);
};
ACT.balik = (el, e) => { if (e && e.target.closest('[data-act="lapor"]')) return; S.kartu.flip = !S.kartu.flip; $('#fc').classList.toggle('flip', S.kartu.flip); };
ACT.kartuNav = el => { const F = S.kartu; F.i = (F.i + num(el.dataset.d) + F.deck.length) % F.deck.length; F.flip = false; render(false); };
ACT.hafal = el => {
  const F = S.kartu, id = F.deck[F.i], v = el.dataset.v;
  S.boot.kosakata_status[id] = v; OB.push({ t: 'kosa', id, status: v }); catatAktivitas();
  if (v === 'belum' && F.deck.length - F.i > 3) F.deck.splice(F.i + 3, 0, id); // muncul lagi sebentar lagi
  recalcLocal();
  const fc = $('#fc'); if (fc) fc.classList.add(v === 'hafal' ? 'swipe-r' : 'swipe-l');
  setTimeout(() => { if (F.i < F.deck.length - 1) { F.i++; F.flip = false; render(false); } else { toast('Satu putaran selesai! \uD83C\uDF89'); S.kartu = null; go('m/belajar', { tab: 'kosakata' }, { replace: true }); } }, 180);
};

/* ---------- Viewer materi PDF / galeri gambar (privat, watermark, tanpa unduh) ---------- */
const FILES = {}; // cache memori base64 (tidak disimpan ke disk)
function wm() { return ''; } // watermark nama/email siswa dimatikan atas permintaan pemilik (4 Des 2026)
ACT.bukaMateri = async el => {
  const m = S.boot.materi.find(x => x.id === el.dataset.id); if (!m) return toast('Materi tidak ditemukan', 'warn');
  catatAktivitas();
  if (m.tipe === 'teks') { modal(`<div style="line-height:1.8">${md(m.isi_teks || '')}</div><button class="btn btn-ok btn-block mt4" data-act="tandaiMateri" data-id="${esc(m.id)}">${ic('check')} Tandai selesai</button>`, { title: furi(m.judul), wide: true }); return; }
  const v = document.createElement('div'); v.className = 'viewer'; v.id = 'viewer';
  v.innerHTML = `<div class="viewer-top"><button class="btn-ico" data-act="tutupViewer" aria-label="Tutup">${ic('arrow_back')}</button><div class="f1 trunc"><b>${furi(m.judul)}</b><div class="tiny" style="opacity:.7" id="vInfo">Memuat…</div></div>
    <button class="btn-ico" data-act="lapor" data-tipe="materi" data-id="${esc(m.id)}" aria-label="Laporkan">${ic('flag')}</button>
    <button class="btn btn-sm ${m.selesai ? 'btn-light' : 'btn-ok'}" data-act="tandaiMateri" data-id="${esc(m.id)}">${ic('check')} ${m.selesai ? 'Selesai' : 'Tandai selesai'}</button></div>
    <div class="viewer-body" id="vBody"><div class="empty" style="color:#cfd5ff"><div class="sk" style="width:min(680px,90%);height:70vh;margin:20px auto;opacity:.15"></div></div></div>`;
  v.addEventListener('contextmenu', e => e.preventDefault());
  v.addEventListener('dragstart', e => e.preventDefault());
  $('#layer').appendChild(v);
  try { if (m.tipe === 'gambar') await galeri(m); else await pdfView(m); }
  catch (e) { const b = $('#vBody'); if (b) b.innerHTML = `<div class="empty" style="color:#fff">${ic('error')}<p>${esc(e.message)}</p><button class="btn btn-white mt3" data-act="tutupViewer">Tutup</button></div>`; }
};
ACT.tutupViewer = () => { const v = $('#viewer'); if (v) v.remove(); };
let pdfKini_ = null;
const HL_WARNA = [['#fde047', 'Kuning'], ['#86efac', 'Hijau'], ['#f9a8d4', 'Merah muda'], ['#93c5fd', 'Biru']];
function hlSiapkan_() {
  if (document.getElementById('hlCss')) return;
  const st = document.createElement('style'); st.id = 'hlCss';
  st.textContent = '.pg{position:relative}' + '.textLayer{position:absolute;left:0;top:0;right:0;bottom:0;overflow:hidden;opacity:.3;line-height:1}' +
    '.textLayer>span{color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0% 0%}' +
    '.textLayer ::selection{background:rgba(59,130,246,.35)}' +
    '.hl-r{position:absolute;mix-blend-mode:multiply;border-radius:2px;cursor:pointer}' +
    '#hlBar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:10001;display:none;gap:8px;align-items:center;background:#fff;border-radius:999px;padding:8px 12px;box-shadow:0 6px 24px rgba(0,0,0,.25)}' +
    '#hlBar button{width:30px;height:30px;border-radius:50%;border:2px solid #0002;cursor:pointer}' +
    '#hlBar .x{width:auto;height:auto;border:0;font-size:13px;padding:6px 8px;background:none;border-radius:8px}';
  document.head.appendChild(st);
  const bar = document.createElement('div'); bar.id = 'hlBar';
  bar.innerHTML = HL_WARNA.map(([c, n]) => `<button type="button" data-c="${c}" aria-label="Stabilo ${n}" style="background:${c}"></button>`).join('') + '<button type="button" class="x" data-x="1">Batal</button>';
  bar.addEventListener('pointerdown', e => e.preventDefault());
  bar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.c) hlTerapkan_(b.dataset.c); else hlSembunyi_(); });
  document.body.appendChild(bar);
  document.addEventListener('selectionchange', hlCek_);
}
function hlSembunyi_() { const b = document.getElementById('hlBar'); if (b) b.style.display = 'none'; }
function hlCek_() {
  const b = document.getElementById('hlBar'), vb = document.getElementById('vBody'), s = window.getSelection();
  if (!b) return;
  if (!s || s.isCollapsed || !vb || !s.anchorNode || !vb.contains(s.anchorNode)) return hlSembunyi_();
  b.style.display = 'flex';
}
function hlGambar_(pg, list) {
  pg.querySelectorAll('.hl-r').forEach(e => e.remove());
  (list || []).forEach(h => {
    const d = document.createElement('div'); d.className = 'hl-r'; d.dataset.id = h.id;
    d.style.cssText = `left:${h.x * 100}%;top:${h.y * 100}%;width:${h.w * 100}%;height:${h.h * 100}%;background:${h.c}`;
    pg.appendChild(d);
  });
}
function hlTerapkan_(warna) {
  const s = window.getSelection(), vb = $('#vBody');
  if (!s || s.isCollapsed || !vb || !pdfKini_) return hlSembunyi_();
  const key = 'gp_hl_' + pdfKini_, store = LS.get(key, {}) || {}, pages = [...vb.querySelectorAll('.pg')];
  [...s.getRangeAt(0).getClientRects()].filter(r => r.width > 1 && r.height > 1).forEach(r => {
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const pg = pages.find(p => { const b = p.getBoundingClientRect(); return cy >= b.top && cy <= b.bottom && cx >= b.left && cx <= b.right; });
    if (!pg) return;
    const b = pg.getBoundingClientRect(), pn = pg.dataset.p;
    store[pn] = store[pn] || [];
    store[pn].push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), x: (r.left - b.left) / b.width, y: (r.top - b.top) / b.height, w: r.width / b.width, h: r.height / b.height, c: warna });
  });
  LS.set(key, store);
  pages.forEach(pg => hlGambar_(pg, store[pg.dataset.p]));
  s.removeAllRanges(); hlSembunyi_();
}
function hlHapus_(el) {
  const pg = el.closest('.pg'), key = 'gp_hl_' + pdfKini_, store = LS.get(key, {}) || {};
  store[pg.dataset.p] = (store[pg.dataset.p] || []).filter(h => h.id !== el.dataset.id);
  LS.set(key, store); el.remove();
}
async function pdfView(m) {
  hlSiapkan_(); pdfKini_ = m.id;
  const [lib, data] = await Promise.all([muatLib(PDFJS_URL, 'pdfjsLib'), FILES[m.id] ? Promise.resolve(FILES[m.id]) : API.call('m.materi.buka', { id: m.id }, { timeout: 120000, silent: true })]);
  FILES[m.id] = data;
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const pdf = await lib.getDocument({ data: b64ToBytes(data.b64) }).promise;
  const body = $('#vBody'); if (!body) return;
  body.onclick = e => { const el = e.target.closest('.hl-r'); if (el) hlHapus_(el); };
  $('#vInfo').textContent = pdf.numPages + ' halaman · blok teks untuk stabilo';
  // Zoom tajam: halaman digambar ulang pada resolusi zoom (bukan diperbesar dari gambar kecil, jadi tidak buram)
  const ZOOM = [1, 1.5, 2, 2.5, 3];
  let zi = Math.max(0, ZOOM.indexOf(num(LS.get('gp_pdf_zoom', 1)))), aspek = .707;
  const top = $('#viewer .viewer-top');
  if (top && !$('#vZoom')) top.querySelector('.f1').insertAdjacentHTML('afterend', `<div id="vZoom" style="display:flex;align-items:center;gap:2px;background:rgba(255,255,255,.12);border-radius:999px;padding:2px">
    <button class="btn-ico" data-z="-1" aria-label="Perkecil" style="color:#fff;font-size:22px;font-weight:800;width:36px;height:36px">−</button>
    <b id="vZoomL" style="min-width:44px;text-align:center;font-size:13px">100%</b>
    <button class="btn-ico" data-z="1" aria-label="Perbesar" style="color:#fff;font-size:22px;font-weight:800;width:36px;height:36px">+</button></div>`);
  const wrap = () => body.querySelector('.viewer-pages');
  try { const v1 = (await pdf.getPage(1)).getViewport({ scale: 1 }); aspek = v1.width / v1.height; } catch (e) { }
  body.innerHTML = `<div class="viewer-pages">${Array.from({ length: pdf.numPages }, (_, i) => `<div class="pg" data-p="${i + 1}"></div>`).join('')}</div>`;
  const tampil = new Map(); // halaman yang sedang digambar (dibatasi agar memori HP aman)
  let w = 0, gen = 0;
  const kosongkan = pg => { pg.innerHTML = ''; pg.dataset.done = ''; pg.style.width = w + 'px'; pg.style.height = Math.round(w / aspek) + 'px'; tampil.delete(pg); };
  const io = new IntersectionObserver(async ents => {
    for (const en of ents) {
      const pg = en.target;
      if (!en.isIntersecting || pg.dataset.done) continue;
      pg.dataset.done = 1; const g = gen;
      const page = await pdf.getPage(num(pg.dataset.p)), vp0 = page.getViewport({ scale: 1 });
      aspek = vp0.width / vp0.height;
      const sc = w / vp0.width, dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1)), px = Math.min(sc * dpr, 3600 / vp0.width), vp = page.getViewport({ scale: px }); // minimal 2x: tetap tajam di layar laptop biasa
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
      cv.style.width = w + 'px'; cv.style.height = Math.round(w * vp0.height / vp0.width) + 'px'; cv.style.maxWidth = 'none';
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      if (g !== gen || !pg.isConnected) continue;
      const tl = document.createElement('div'); tl.className = 'textLayer'; tl.style.setProperty('--scale-factor', sc);
      pg.innerHTML = ''; pg.style.width = cv.style.width; pg.style.height = cv.style.height; pg.style.margin = '0 auto';
      pg.appendChild(cv); pg.appendChild(tl);
      lib.renderTextLayer({ textContent: await page.getTextContent(), container: tl, viewport: page.getViewport({ scale: sc }), textDivs: [] }).promise.catch(() => { });
      pg.insertAdjacentHTML('beforeend', wm());
      hlGambar_(pg, (LS.get('gp_hl_' + m.id, {}) || {})[pg.dataset.p]);
      tampil.set(pg, num(pg.dataset.p));
      const jauh = ZOOM[zi] > 1 ? 4 : 10, kini = num(pg.dataset.p); // lepas halaman yang jauh agar memori HP aman
      [...tampil.entries()].filter(([, n]) => Math.abs(n - kini) > jauh).forEach(([p]) => { kosongkan(p); io.observe(p); });
    }
  }, { root: body, rootMargin: '600px 300px' });
  const gambarUlang = () => {
    const rasio = body.scrollHeight ? body.scrollTop / body.scrollHeight : 0, rasioX = body.scrollWidth ? body.scrollLeft / body.scrollWidth : 0;
    gen++; const z = ZOOM[zi]; w = Math.round(Math.min(body.clientWidth - 16, 900) * z);
    const L = $('#vZoomL'); if (L) L.textContent = Math.round(z * 100) + '%';
    const vp = wrap(); if (vp) vp.style.alignItems = z > 1 ? 'flex-start' : 'center';
    $$('.pg', body).forEach(pg => { io.unobserve(pg); kosongkan(pg); });
    body.scrollTop = rasio * body.scrollHeight; body.scrollLeft = rasioX * body.scrollWidth;
    $$('.pg', body).forEach(p => io.observe(p));
  };
  const zb = $('#vZoom');
  if (zb) zb.onclick = e => { const b = e.target.closest('[data-z]'); if (!b) return; const n = Math.min(ZOOM.length - 1, Math.max(0, zi + num(b.dataset.z))); if (n === zi) return; zi = n; LS.set('gp_pdf_zoom', ZOOM[zi]); gambarUlang(); };
  let lebar = body.clientWidth, tmr = 0;
  const onRs = () => { clearTimeout(tmr); tmr = setTimeout(() => { if (!document.body.contains(body)) return window.removeEventListener('resize', onRs); if (Math.abs(body.clientWidth - lebar) > 40) { lebar = body.clientWidth; gambarUlang(); } }, 300); };
  window.addEventListener('resize', onRs);
  gambarUlang();
}
async function galeri(m) {
  const n = m.jumlah_gambar, body = $('#vBody'); if (!n) throw new Error('Galeri masih kosong.');
  $('#vInfo').textContent = n + ' gambar · geser untuk melihat';
  body.innerHTML = `<div class="gal" id="gal">${Array.from({ length: n }, (_, i) => `<div class="gi" data-i="${i}"><div class="sk" style="width:min(680px,90%);height:50vh;opacity:.15"></div></div>`).join('')}</div>`;
  const muat = async i => {
    const key = m.id + '#' + i; const d = FILES[key] || await API.call('m.materi.buka', { id: m.id, idx: i }, { silent: true, timeout: 60000 }); FILES[key] = d;
    const el = $(`#gal .gi[data-i="${i}"]`); if (!el) return;
    el.innerHTML = `<div style="position:relative;display:inline-block"><img src="data:${d.mime};base64,${d.b64}" alt="${esc(d.keterangan || m.judul)}" data-act="zoomImg">${wm()}</div><div class="gcap">${md(d.keterangan || '')}<div class="tiny mt1" style="opacity:.6">${i + 1} / ${n}</div></div>`;
  };
  for (let i = 0; i < n; i++) { await muat(i); if (!$('#gal')) return; }
}
ACT.zoomImg = el => { const z = el.style.transform === 'scale(2)'; el.style.transform = z ? '' : 'scale(2)'; el.style.transition = 'transform .25s'; el.style.cursor = z ? 'zoom-in' : 'zoom-out'; };
ACT.tandaiMateri = el => {
  const m = S.boot.materi.find(x => x.id === el.dataset.id); if (!m) return;
  if (!m.selesai) { m.selesai = true; OB.push({ t: 'progres', tipe: m.tipe === 'gambar' ? 'gambar' : 'materi', item_id: m.id }); catatAktivitas(2); recalcLocal(); toast('Materi ditandai selesai ✓'); }
  el.className = 'btn btn-sm btn-light'; el.innerHTML = ic('check') + ' Selesai'; closeModal();
  render(false);
};

/* ---------- ZOOM ---------- */
function zoomTombol(z) {
  const mulai = toDate(z.mulai), buka = mulai ? mulai.getTime() - 30 * 60000 : 0, akhir = mulai ? mulai.getTime() + (z.durasi + 30) * 60000 : 0, now = Date.now();
  if (now >= buka && now <= akhir) return `<button class="btn btn-primary btn-block" data-act="gabungZoom" data-id="${esc(z.id)}">${ic('videocam')} Gabung Zoom</button>${z.meeting_id ? `<div class="tiny muted center">Meeting ID ${esc(z.meeting_id)} · Passcode ${esc(z.passcode)}</div>` : ''}`;
  if (now < buka) return `<div class="row gap2"><button class="btn btn-light f1" disabled>${ic('lock_clock')} Gabung aktif 30 menit sebelum mulai</button></div><div class="tiny muted center row" style="justify-content:center">Mulai dalam ${cdBox(z.mulai, true)}</div>`;
  return z.rekaman ? `<button class="btn btn-light btn-block" data-act="putarRekaman" data-id="${esc(z.id)}">${ic('smart_display')} Tonton Rekaman</button>` : '<span class="small muted">Kelas selesai. Rekaman segera tersedia.</span>';
}
R['m/zoom'] = p => {
  const B = S.boot, tab = p.tab || S.ui.tabZoom || 'jadwal'; S.ui.tabZoom = tab; S.ui.title = 'Kelas Zoom';
  const head = `<div class="tabs"><button class="tab ${tab === 'jadwal' ? 'on' : ''}" data-go="m/zoom" data-tab="jadwal">${ic('event')} Jadwal & Link</button><button class="tab ${tab === 'rekaman' ? 'on' : ''}" data-go="m/zoom" data-tab="rekaman">${ic('smart_display')} Rekaman</button></div>`;
  if (tab === 'jadwal') {
    const up = B.zoom.filter(z => z.status !== 'selesai' && toDate(z.mulai) && toDate(z.mulai).getTime() + (z.durasi + 30) * 60000 > Date.now());
    return head + `<div class="grid g2">${up.map(z => `<div class="card card-lg col gap3"><div class="row-b"><span class="chip pale">${esc(z.kamoku)}</span><span class="chip red">${ic('videocam')} LIVE</span></div>
      <h3>${furi(z.judul)}</h3><div class="small col gap1"><span class="row">${ic('event')} ${fWaktu(z.mulai)}</span><span class="row">${ic('person')} ${esc(z.pengajar)} · ${z.durasi} menit</span></div>${zoomTombol(z)}</div>`).join('') || `<div class="card empty">${ic('event_busy')}<p>Belum ada jadwal kelas. Pantau pengumuman ya!</p></div>`}</div>`;
  }
  const rek = B.zoom.filter(z => z.rekaman), kel = {}; rek.forEach(z => (kel[z.kamoku || 'Umum'] = kel[z.kamoku || 'Umum'] || []).push(z));
  return head + (Object.keys(kel).map(k => `<div><h3 class="jp mb2">${esc(k)}</h3><div class="grid g3">${kel[k].map(z => `<div class="card hov tap" data-act="putarRekaman" data-id="${esc(z.id)}" role="button">
      <div style="aspect-ratio:16/9;border-radius:10px;background:var(--grad-hero);display:flex;align-items:center;justify-content:center;color:#fff;position:relative">${ic('play_circle', 'fill')}${z.ditonton ? '<span class="chip ok" style="position:absolute;top:8px;right:8px">✓ Ditonton</span>' : ''}</div>
      <b class="mt2" style="display:block">${furi(z.judul)}</b><span class="tiny muted">${fTgl(z.mulai)} · ${esc(z.pengajar)}</span></div>`).join('')}</div></div>`).join('') || `<div class="card empty">${ic('video_library')}<p>Belum ada rekaman.</p></div>`);
};
ACT.gabungZoom = async el => {
  el.classList.add('loading');
  try {
    const r = await API.call('m.zoom.gabung', { id: el.dataset.id });
    const z = S.boot.zoom.find(x => x.id === el.dataset.id); if (z) { z.hadir = true; recalcLocal(); } catatAktivitas(2);
    modal(`<p>Kehadiranmu sudah dicatat ✓</p>${r.meeting_id ? `<div class="card mt3" style="background:var(--c-s1);box-shadow:none"><div class="small">Meeting ID: <b>${esc(r.meeting_id)}</b></div><div class="small">Passcode: <b>${esc(r.passcode)}</b></div></div>` : ''}<a class="btn btn-primary btn-block mt4" href="${esc(r.link)}" target="_blank" rel="noopener">${ic('videocam')} Buka Zoom</a>`, { title: 'Gabung Kelas' });
  } catch (e) { toast(e.message, 'err'); } finally { el.classList.remove('loading'); }
};
ACT.putarRekaman = el => {
  const z = S.boot.zoom.find(x => x.id === el.dataset.id); if (!z || !z.rekaman) return;
  const mat = z.materi_terkait_id && S.boot.materi.find(m => m.id === z.materi_terkait_id);
  modal(`<div class="video-box"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(z.rekaman)}?rel=0&modestbranding=1&playsinline=1" title="${esc(z.judul)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>
    <p class="small muted mt2">${fWaktu(z.mulai)} · ${esc(z.pengajar)}</p>${mat ? `<button class="btn btn-light btn-block mt3" data-act="bukaMateri" data-id="${esc(mat.id)}">${ic('picture_as_pdf')} Materi terkait: ${furi(mat.judul)}</button>` : ''}`, { title: furi(z.judul), wide: true });
  if (!z.ditonton) { z.ditonton = true; OB.push({ t: 'progres', tipe: 'zoom', item_id: z.id }); catatAktivitas(2); recalcLocal(); }
};

/* ---------- FOTO PROFIL ----------
 * Foto dikecilkan di HP (persegi 256 px, WebP ±20 KB; JPEG bila WebP tidak didukung) lalu dikirim lewat rute m.foto.
 * Server menyimpan file di Supabase Storage; data member hanya membawa alamatnya (profil.foto). */
const fotoSaya = () => (S.boot && S.boot.profil && S.boot.profil.foto) || '';
function avIsi(foto, nama) {
  const h = esc((String(nama || '?').trim()[0] || '?').toUpperCase());
  return foto ? `<span>${h}</span><img src="${esc(foto)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : h;
}
async function fotoKecil(file) {
  if (!file) throw new Error('Tidak ada foto yang dipilih.');
  if (file.type && !/^image\//.test(file.type)) throw new Error('Pilih file gambar (JPG/PNG) ya.');
  if (file.size > 30 * 1024 * 1024) throw new Error('Foto terlalu besar (maks. 30 MB).');
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Foto tidak bisa dibaca. Coba foto lain (JPG/PNG).')); i.src = url; });
    const w = im.naturalWidth, h = im.naturalHeight, sisi = Math.min(w, h);
    if (!sisi) throw new Error('Foto tidak bisa dibaca.');
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.imageSmoothingQuality = 'high';
    g.drawImage(im, (w - sisi) / 2, (h - sisi) / 2, sisi, sisi, 0, 0, 256, 256);
    let d = cv.toDataURL('image/webp', 0.82);
    if (d.indexOf('data:image/webp') !== 0) d = cv.toDataURL('image/jpeg', 0.85);
    return d;
  } finally { URL.revokeObjectURL(url); }
}
function fotoTerapkan(foto) {
  const B = S.boot; if (!B) return;
  B.profil.foto = foto; if (S.auth) LS.set('gp_boot_' + S.auth.email, B);
  render(false);
}
let _fotoJalan = false;
ACT.fotoPilih = () => { const i = $('#fotoIn'); if (i && !_fotoJalan) { i.value = ''; i.click(); } };
async function fotoUnggah(file) {
  if (_fotoJalan) return; _fotoJalan = true;
  const B = S.boot, lama = fotoSaya(), el = $('#avProfil');
  try {
    const d = await fotoKecil(file);
    if (el) { el.innerHTML = avIsi(d, B.profil.nama); el.classList.add('loading'); }
    const r = await API.call('m.foto', { data: d });
    fotoTerapkan(r.foto || ''); toast(r.pesan || 'Foto profil disimpan.', 'ok');
  } catch (e) {
    if (el) { el.innerHTML = avIsi(lama, B.profil.nama); el.classList.remove('loading'); }
    toast((e && e.message) || 'Gagal menyimpan foto.', 'err');
  } finally { _fotoJalan = false; }
}
ACT.fotoHapus = () => modal(`<p>Hapus foto profil? Lingkaran profil akan kembali menampilkan huruf awal namamu.</p><div class="row mt3" style="justify-content:flex-end;gap:8px"><button class="btn btn-ghost" data-act="closeModal">Batal</button><button class="btn btn-primary" style="background:var(--c-bad)" data-act="fotoHapusYa">Hapus</button></div>`, { title: 'Hapus foto' });
ACT.fotoHapusYa = async el => {
  if (_fotoJalan) return; _fotoJalan = true; if (el) { el.classList.add('loading'); el.disabled = true; }
  try { const r = await API.call('m.foto', { hapus: 1 }); closeModal(); fotoTerapkan(''); toast(r.pesan || 'Foto profil dihapus.', 'ok'); }
  catch (e) { toast((e && e.message) || 'Gagal menghapus foto.', 'err'); if (el) { el.classList.remove('loading'); el.disabled = false; } }
  finally { _fotoJalan = false; }
};

/* ---------- PROFIL ---------- */
R['m/profil'] = () => {
  const B = S.boot, p = B.profil; S.ui.title = 'Profil';
  const legal = (S.pub && S.pub.legal) || [{ id: 'syarat', judul: 'Syarat & Ketentuan' }, { id: 'privasi', judul: 'Kebijakan Privasi' }, { id: 'refund', judul: 'Kebijakan Refund' }];
  return `<div class="grid g2" style="align-items:start"><div class="col gap3"><div class="card card-lg row gap3"><div class="av-wrap"><div class="av lg" id="avProfil">${avIsi(p.foto, p.nama)}</div>${p.pratinjau ? '' : `<button class="av-btn" data-act="fotoPilih" aria-label="Ganti foto profil">${ic('add_photo_alternate')}</button>`}</div><div class="f1" style="min-width:0"><h3>${esc(p.nama)}</h3><div class="small muted">${esc(p.email)}</div><div class="small muted">+${esc(p.no_wa || '')}</div>
      ${p.pratinjau ? '<div class="tiny muted mt1">Foto profil tidak bisa diubah di mode pratinjau.</div>' : `<div class="row wrap mt2" style="gap:6px"><button class="btn btn-ghost btn-sm" data-act="fotoPilih">${ic('add_photo_alternate')} ${p.foto ? 'Ganti foto' : 'Pasang foto'}</button>${p.foto ? `<button class="btn btn-ghost btn-sm" style="color:var(--c-bad)" data-act="fotoHapus">${ic('delete')} Hapus</button>` : ''}</div><input id="fotoIn" type="file" accept="image/*" hidden>`}</div></div>
    <div class="card col gap2"><div class="row-b small"><span class="muted">Paket</span><b>${esc(B.paket)}</b></div><div class="row-b small"><span class="muted">Angkatan</span><b>${B.jadwal ? esc(B.jadwal.nama) : '-'}</b></div>
      <div class="row-b small"><span class="muted">Aktif sampai</span><b>${p.tgl_berakhir ? fTgl(p.tgl_berakhir) : (B.jadwal ? fTgl(B.jadwal.tanggal) : '-')}</b></div></div>
    <div class="card"><div class="row-b"><h3>Perangkat aktif</h3><span class="chip pale">maks. 2</span></div><div id="devList" class="col gap2 mt3"><div class="sk" style="height:44px"></div></div><p class="tiny muted mt2">Untuk mengganti perangkat, hubungi admin agar daftar perangkat direset.</p></div></div>
    <div class="col gap3"><div class="card"><h3>Ganti Sandi</h3><form data-form="gantiSandi" class="mt3"><div class="fld"><label for="gL">Sandi lama</label><input id="gL" class="inp" type="password" name="lama" required autocomplete="current-password"></div><div class="fld"><label for="gB">Sandi baru</label><input id="gB" class="inp" type="password" name="baru" minlength="8" required autocomplete="new-password"></div><button class="btn btn-primary" type="submit">Simpan</button></form></div>
    <div class="card col gap1"><button class="btn btn-ghost" style="justify-content:flex-start" data-act="ulangSambutan">${ic('waving_hand')} Panduan (Sambutan)</button>
      <button class="btn btn-ghost" style="justify-content:flex-start" data-act="pasangApp">${ic('download')} Pasang aplikasi di HP</button>
      <button class="btn btn-ghost" style="justify-content:flex-start" data-act="tema">${ic('dark_mode')} Mode gelap / terang</button>
      ${legal.map(l => `<button class="btn btn-ghost" style="justify-content:flex-start" data-go="legal" data-id="${esc(l.id)}">${ic('gavel')} ${esc(l.judul)}</button>`).join('')}
      ${B.wa_admin ? `<a class="btn btn-ghost" style="justify-content:flex-start" href="${waLink(B.wa_admin, 'Halo admin, saya member ' + p.email)}" target="_blank" rel="noopener">${ic('support_agent')} Hubungi admin</a>` : ''}
      <button class="btn btn-ghost" style="justify-content:flex-start;color:var(--c-bad)" data-act="keluar">${ic('logout')} Keluar</button></div></div></div>`;
};
AFTER['m/profil'] = async () => {
  const fi = $('#fotoIn'); if (fi) fi.onchange = () => { if (fi.files && fi.files[0]) fotoUnggah(fi.files[0]); };
  try { const d = await API.call('m.perangkat', {}, { silent: true }); const el = $('#devList'); if (el) el.innerHTML = d.map(x => `<div class="row" style="background:var(--c-s1);border-radius:10px;padding:10px">${ic(/Android|iPhone/.test(x.nama) ? 'smartphone' : 'computer')}<div class="f1"><b class="small">${esc(x.nama)}${x.ini ? ' <span class="chip ok">ini</span>' : ''}</b><div class="tiny muted">Aktif ${fRel(x.terakhir)}</div></div></div>`).join('') || '<span class="small muted">Mode pratinjau.</span>'; } catch (e) { }
};
FORM.gantiSandi = (f, d) => kunciTombol(f, async () => { try { const r = await API.call('m.sandi', d); toast(r.pesan); f.reset(); } catch (e) { toast(e.message, 'err'); } });

/* ---------- Sambutan member baru (3 layar) & persetujuan ulang S&K ---------- */
function cekSambutan() {
  const B = S.boot; if (!B || B.profil.pratinjau) return;
  if (B.perlu_setuju && !$('#ovl')) return setujuUlang();
  if (!B.profil.sudah_onboarding && !LS.get('gp_onb_' + B.profil.id) && !$('.onb')) sambutan();
}
function sambutan() {
  const sl = [['route', 'Ikuti Alur Belajar', 'Belajar langkah demi langkah. Target minggu ini dihitung otomatis sampai hari ujianmu.'],
  ['lightbulb', 'Kerjakan soal & baca TRIK JITU', 'Setiap soal punya furigana, terjemahan, analisa ○×, dan TRIK JITU 4 bagian.'],
  ['videocam', 'Kelas Zoom & pengumuman', 'Ikuti kelas live tiap minggu. Pengumuman penting muncul di ikon lonceng.']];
  const d = document.createElement('div'); d.className = 'onb';
  d.innerHTML = `<div class="row-b" style="padding:16px;padding-top:calc(16px + env(safe-area-inset-top))">${logo()}<button class="btn btn-ghost btn-sm" style="color:#fff" data-act="selesaiSambutan">Lewati</button></div>
    <div class="onb-track" id="onbT">${sl.map((s, i) => `<div class="onb-s"><div class="ill">${ic(s[0], 'fill')}</div>${i === 0 ? '<h2>Selamat datang di Goukaku Pedia ID \uD83C\uDF89</h2>' : ''}<h3 style="color:#BEE9FF">${i + 1}. ${s[1]}</h3><p style="max-width:420px;opacity:.9">${s[2]}</p></div>`).join('')}</div>
    <div class="onb-f"><div class="dots" id="onbD">${sl.map((s, i) => `<button class="${i === 0 ? 'on' : ''}" aria-label="Layar ${i + 1}"></button>`).join('')}</div><button class="btn btn-white" data-act="onbNext" id="onbB">Lanjut ${ic('arrow_forward')}</button></div>`;
  document.body.appendChild(d);
  const t = $('#onbT'); t.addEventListener('scroll', debounce(() => { const i = Math.round(t.scrollLeft / t.clientWidth); $$('#onbD button').forEach((b, k) => b.classList.toggle('on', k === i)); $('#onbB').innerHTML = i === 2 ? 'Mulai Langkah 1 ' + ic('play_arrow', 'fill') : 'Lanjut ' + ic('arrow_forward'); }, 60));
}
ACT.onbNext = () => { const t = $('#onbT'), i = Math.round(t.scrollLeft / t.clientWidth); if (i >= 2) { ACT.selesaiSambutan(); const a = S.boot.alur[0]; if (a) bukaItem(a.tipe_item, a.item_id); } else t.scrollTo({ left: (i + 1) * t.clientWidth, behavior: 'smooth' }); };
ACT.selesaiSambutan = () => { const o = $('.onb'); if (o) o.remove(); const B = S.boot; if (!B.profil.pratinjau) { LS.set('gp_onb_' + B.profil.id, 1); if (!B.profil.sudah_onboarding) { B.profil.sudah_onboarding = true; OB.push({ t: 'onboard' }); } } };
ACT.ulangSambutan = () => sambutan();
function setujuUlang() {
  modal(`<p>Syarat & Ketentuan diperbarui (versi ${esc(S.boot.versi_syarat)}). Mohon baca dan setujui untuk melanjutkan.</p><button class="link mt2" data-go="legal" data-id="syarat" onclick="closeModal()">Baca Syarat & Ketentuan</button>
    <label class="chk mt3"><input type="checkbox" id="stj"><span>Saya setuju dengan Syarat & Ketentuan terbaru</span></label><button class="btn btn-primary btn-block mt4" data-act="setuju">Setuju & Lanjut</button>`, { title: 'Persetujuan ulang', lock: true });
}
ACT.setuju = async el => { if (!$('#stj').checked) return toast('Centang persetujuan dulu', 'warn'); el.classList.add('loading'); try { await API.call('m.setuju', {}); S.boot.perlu_setuju = false; closeModal(); cekSambutan(); } catch (e) { toast(e.message, 'err'); el.classList.remove('loading'); } };

/* ---------- Laporkan (bottom sheet) ---------- */
ACT.lapor = (el, e) => {
  if (e) e.stopPropagation();
  modal(`<form data-form="lapor"><input type="hidden" name="tipe_item" value="${esc(el.dataset.tipe || 'soal')}"><input type="hidden" name="item_id" value="${esc(el.dataset.id || '')}">
    <div class="lbl mb2">Apa yang keliru?</div><div class="row wrap gap2 mb3">${['terjemahan', 'kunci jawaban', 'furigana', 'gambar', 'lainnya'].map((j, i) => `<label class="chip ghost" style="padding:8px 12px;cursor:pointer"><input type="radio" name="jenis" value="${j}" ${i === 0 ? 'checked' : ''} style="accent-color:var(--c-primary)"> ${j}</label>`).join('')}</div>
    <div class="fld"><label for="lpK">Keterangan</label><textarea id="lpK" class="inp" name="keterangan" maxlength="1000" placeholder="Contoh: terjemahan pilihan 3 kurang tepat…"></textarea></div>
    <button class="btn btn-primary btn-block" type="submit">${ic('send')} Kirim Laporan</button></form>`, { title: `${ic('flag')} Laporkan ${esc(el.dataset.tipe || 'soal')}` });
};
FORM.lapor = (f, d) => { OB.push({ t: 'lapor', tipe_item: d.tipe_item, item_id: d.item_id, jenis: d.jenis, keterangan: d.keterangan }); closeModal(); toast('Terima kasih! Laporanmu akan diperiksa tim \uD83D\uDE4F'); };

/* Prefetch soal paket target saat idle → tombol "Mulai" terasa instan */
function prefetchSoal() {
  const B = S.boot; if (!B || B.profil.pratinjau) return;
  const t = (B.target.target || []).find(x => x.tipe_item === 'paket_soal' && !x.selesai);
  if (t) { const p = B.paket_soal.find(x => x.id === t.item_id); if (p && p.jenis !== '模擬試験') ambilSoal(p.id, 'latihan', true).catch(() => { }); }
}
/* ============================================================================
 * SOAL: 13 paket (過去問 / 練習 / 模擬試験), mesin kuis latihan & ujian bertimer,
 * hasil + pembahasan, ulangi yang salah, riwayat & grafik nilai.
 * ========================================================================== */

/* ---------- Komponen bersama ---------- */
function parseAnalisa(s) {
  return String(s || '').split('\n').map(l => l.split('|')).filter(p => p.length >= 3 && /^\d$/.test(p[0].trim()))
    .map(p => ({ n: p[0].trim(), ok: /○|o|benar/i.test(p[1]), jp: p[2] || '', id: p[3] || '' }));
}
function parseKosa(s) {
  return String(s || '').split(/;|\n/).map(x => x.trim()).filter(Boolean).map(x => {
    const [w, arti] = x.split('='); const m = String(w).match(/^(.+?)（(.+?)）$/) || String(w).match(/^(.+?)\((.+?)\)$/);
    return { jp: m ? '｜' + m[1] + '《' + m[2] + '》' : w, arti: arti || '' };
  });
}
/* Asal soal (paket + nomor asli), dipakai di latihan campuran/acak */
function asalSoal(q) {
  const pid = String(q.paket_soal_id || ''), daftar = (S.boot && S.boot.paket_soal) || (S.adm && S.adm.paket_soal) || [];
  const p = daftar.find(x => x.id === pid); let nama = p ? plainJP(p.nama) : '';
  if (!nama) { const m = pid.match(/^PS-([KMR])(\d+)$/); if (m) nama = m[1] === 'K' ? `第${+m[2]}回 過去問` : (m[1] === 'M' ? '模擬試験' : '練習問題') + ` 第${+m[2]}回`; }
  return nama ? nama + (q.nomor ? ` · 問${q.nomor}` : '') : '';
}
function kunciBenar(pilih, kunci) { if (pilih === undefined || pilih === null || pilih === '') return false; return String(kunci || '').split(',').map(s => s.trim()).includes(String(pilih).trim()); } function soalHTML(q, o = {}) {
  const kunci = String(q.kunci || ''), tampil = !!o.tampilKunci, pilih = o.pilih === undefined ? '' : String(o.pilih);
  const an = tampil ? parseAnalisa(q.analisa) : [];
  return `<article class="q-card col gap3" aria-label="Soal ${o.nomor || q.nomor || ''}">
    <div class="row-b wrap"><div class="row wrap"><span class="flex" style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--c-primary);color:#fff;font-weight:800;font-family:var(--f-head)">${o.nomor || q.nomor || ''}</span><span class="chip pale jp">${ic('medical_services')} ${esc(q.kamoku || '')}</span>${skChip(String(q.sering || ''))}${o.asal && asalSoal(q) ? `<span class="chip ghost jp" style="font-weight:700">${ic('quiz')} ${esc(asalSoal(q))}</span>` : ''}${q.sesi ? `<span class="chip ghost jp">${esc(q.sesi)}${q.bagian ? ' · ' + esc(q.bagian) + 'パート' : ''}</span>` : ''}</div>
      ${o.noLapor ? '' : `<button class="btn-ico sm" data-act="lapor" data-tipe="${tampil ? 'pembahasan' : 'soal'}" data-id="${esc(q.id)}" aria-label="Laporkan soal">${ic('flag')}</button>`}</div>
    <div class="q-text">${furi(q.soal_jp)}</div>
    ${q.gambar ? `<img src="${esc(q.gambar)}" alt="Gambar soal" loading="lazy" style="border-radius:12px;max-height:340px;object-fit:contain;background:#fff">` : ''}
    ${o.terjemah ? `<div class="trans"><div class="tiny bold" style="color:var(--c-primary-2);text-transform:uppercase;letter-spacing:.05em">Arti bahasa Indonesia</div>${esc(q.soal_id)}</div>` : ''}
    <div class="tiny bold muted" style="letter-spacing:.06em">PILIHAN JAWABAN (${q.pilihan.length} OPSI)</div>
    <div class="opts" role="radiogroup">${q.pilihan.map((p, i) => {
      const n = String(i + 1), ok = tampil && kunciBenar(n, kunci), bad = tampil && pilih === n && !kunciBenar(n, kunci), sel = !tampil && pilih === n;
      return `<button class="opt ${ok ? 'ok' : bad ? 'bad' : sel ? 'sel' : ''}" role="radio" aria-checked="${pilih === n}" data-act="jawab" data-v="${n}" ${tampil ? 'disabled' : ''}>
        <span class="n">${ok ? '✓' : bad ? '✕' : n}</span><span class="f1">${ok || bad ? `<span class="tiny bold" style="color:${ok ? 'var(--c-ok)' : 'var(--c-bad)'}">${ok ? 'KUNCI JAWABAN BENAR (正解)' : 'JAWABAN KAMU (KURANG TEPAT)'}</span>` : ''}
        <span class="jp">${furi(p.jp)}</span>${o.terjemah && p.id ? `<span class="id">${esc(p.id)}</span>` : ''}</span></button>`;
    }).join('')}</div>
    ${o.navBantu && tampil && (an.length || adaTrik(q)) ? `<div class="row gap2 wrap">${an.length ? `<button class="btn btn-light btn-sm" data-act="lihatBagian" data-t="#bagian-analisa">${ic('arrow_downward')} Lihat analisa</button>` : ''}${adaTrik(q) ? `<button class="btn btn-light btn-sm" data-act="lihatBagian" data-t="#bagian-trik">${ic('arrow_downward')} Lihat TRIK JITU</button>` : ''}</div>` : ''}
    ${tampil && an.length ? `<div class="col gap2 bagian" id="bagian-analisa"><div class="row-b"><div class="tiny bold muted" style="letter-spacing:.06em">ANALISA SETIAP PILIHAN (○×)</div><button class="btn-ico sm" data-act="lipatBagian" data-b="an" aria-label="Lipat atau buka analisa">${ic(S.ui.lipat && S.ui.lipat.an ? 'expand_more' : 'expand_less')}</button></div><div class="bagian-isi" ${S.ui.lipat && S.ui.lipat.an ? 'hidden' : ''}>${an.map(a => `<div class="an"><span class="mk ${a.ok ? 'o' : 'x'}">${a.ok ? '○' : '×'}</span><div><b>${a.n}.</b> <span class="jp">${furi(a.jp)}</span><div class="muted small terj">${esc(a.id)}</div></div></div>`).join('')}</div></div>` : ''}
  </article>`;
}
function adaTrik(q) { const t = q.trik || {}; return !!(t.kata_kunci || t.rumus_cepat || t.jembatan || t.jebakan); }
ACT.lihatBagian = el => { const t = document.querySelector(el.dataset.t); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
ACT.lipatBagian = el => { S.ui.lipat = S.ui.lipat || {}; const b = el.dataset.b; S.ui.lipat[b] = !S.ui.lipat[b]; render(false); };
function trikHTML(q) {
  const t = q.trik || {}, ks = parseKosa(q.kosakata);
  const tko = Array.isArray(t.tokoh) ? t.tokoh : [];
  if (!t.kata_kunci && !t.rumus_cepat && !t.jembatan && !t.jebakan && !tko.length) return '';
  const part = (cls, chip, sub, txt, id) => txt ? `<div class="tk-part">
      <div class="tk-row"><span class="tk-chip tk-${cls}">${chip}</span><span class="tk-sub">${furi(sub)}</span></div>
      <div class="tk-jp">${md(txt)}</div>${id ? `<div class="tk-id trik-id terj">${md(id)}</div>` : ''}</div>` : '';
  /* Bagian ke-5: TOKOH KUNCI (hanya di soal yang menyebut tokoh). ★ = tokoh jawaban benar */
  const tokoh = tko.length ? `<div class="tk-part"><div class="tk-row"><span class="tk-chip tk-t">👤 TOKOH KUNCI</span><span class="tk-sub">${furi('｜人物《じんぶつ》をおさえる')}</span></div>
    ${tko.map(x => `<div class="tko${x.b ? ' on' : ''}"><div class="tko-h">${x.b ? '<span class="tko-star" title="Jawaban benar">★</span>' : ''}<b class="jp">${furi(x.n)}</b>${x.a ? `<span class="tiny muted">${esc(x.a)}</span>` : ''}<span class="tko-neg">${esc(x.nj)}<span class="terj"> · ${esc(x.ni)}</span></span></div>
      <div class="tko-k jp">${furi(x.kj)}</div>${x.ki ? `<div class="tko-i terj">${esc(x.ki)}</div>` : ''}${x.g ? `<div class="tko-g terj">💡 ${furi(x.g)}</div>` : ''}</div>`).join('')}
    ${tko.some(x => x.b) ? '<div class="tiny mt1" style="color:#15803D;font-weight:700">★ = tokoh yang menjadi jawaban benar</div>' : ''}</div>` : '';
  const kosa = ks.length ? `<div class="tk-kosa mt3"><div class="tiny bold" style="letter-spacing:.06em">KOSAKATA PENTING</div>${ks.map(k => `<span class="vchip"><b>${furi(k.jp)}</b>${k.arti ? ' <span class="terj">' + esc(k.arti) + '</span>' : ''}</span>`).join('')}</div>` : '';
  const tutup = !!(S.ui.lipat && S.ui.lipat.trik);
  return `<section class="trik tk-box ${tgCls('soal')}" id="bagian-trik" aria-label="TRIK JITU">
    <div class="tk-head"><span class="tk-bolt">⚡</span><b>TRIK JITU</b><span class="tk-brand">GOUKAKU PEDIA ID</span><span class="tk-bar">｜</span><span class="tk-jphead">${furi('｜合格《ごうかく》への｜近道《ちかみち》')}</span><button class="btn-ico sm tk-lipat" data-act="lipatBagian" data-b="trik" aria-label="Lipat atau buka TRIK JITU" style="margin-left:auto;color:#fff">${ic(tutup ? 'expand_more' : 'expand_less')}</button></div>
    <div class="tk-body" ${tutup ? 'hidden' : ''}>${part('k', '★ KATA KUNCI', '｜キーワード', t.kata_kunci, t.kata_kunci_id)}${part('r', '❶ RUMUS CEPAT', '｜答《こた》えを｜出《だ》す｜近道《ちかみち》', t.rumus_cepat, t.rumus_cepat_id)}${part('j', '◆ JEMBATAN INGATAN', '｜覚《おぼ》え｜方《かた》', t.jembatan, t.jembatan_id)}${part('a', '! AWAS JEBAKAN', '｜注意《ちゅうい》', t.jebakan, t.jebakan_id)}${tokoh}${kosa}</div>
    <div class="tk-foot" ${tutup ? 'hidden' : ''}><span>#GoukakuPediaID</span>｜Teman Belajar Kamu｜<span class="tk-red">${furi('｜合格《ごうかく》まで｜一緒《いっしょ》に！')}</span></div>
  </section>`;
}
ACT.terjemah = () => {
  const t = tgGet('soal'); t.terj = !t.terj; LS.set('gp_tg_soal', t); render(false);
};

/* ---------- TANDAI soal & kata sulit (Des 2026) ----------
 * Tersimpan di akun lewat antrean sinkron yang sudah ada (tabel Progres, tipe tandai_soal / tandai_kosa).
 * Server mengirim B.tandai = { soal: {id: waktu}, kosa: {id: waktu} }.
 * Server lama (tanpa B.tandai): tanda tetap disimpan di HP dari data sebelumnya. */
function tdGabung(d, lama) {
  if (!d || typeof d !== 'object') return;
  if (!d.tandai && lama && lama.tandai) d.tandai = lama.tandai;
  if (!d.tandai || typeof d.tandai !== 'object') d.tandai = { soal: {}, kosa: {} };
  ['soal', 'kosa'].forEach(j => { if (!d.tandai[j] || typeof d.tandai[j] !== 'object' || Array.isArray(d.tandai[j])) d.tandai[j] = {}; });
  (OB.q || []).forEach(o => { // perubahan yang belum sampai ke server tetap berlaku
    if (o.t !== 'progres' || !/^tandai_(soal|kosa)$/.test(o.tipe || '')) return;
    const t = d.tandai[o.tipe.slice(7)];
    if (o.selesai === false) delete t[o.item_id]; else t[o.item_id] = t[o.item_id] || new Date(o.w || Date.now()).toISOString();
  });
}
function tdObj() { const B = S.boot; if (!B.tandai) tdGabung(B, null); return B.tandai; }
const tdAda = (jenis, id) => !!(S.boot && S.boot.tandai && S.boot.tandai[jenis] && S.boot.tandai[jenis][id]);
const tdList = jenis => Object.keys((S.boot && S.boot.tandai && S.boot.tandai[jenis]) || {});
function tdSet(jenis, id, on) {
  const B = S.boot; if (!B || !id) return;
  const t = tdObj()[jenis];
  if (on) t[id] = new Date().toISOString(); else delete t[id];
  if (B.profil && B.profil.pratinjau) return;
  OB.push({ t: 'progres', tipe: 'tandai_' + jenis, item_id: String(id), selesai: !!on });
  if (S.auth) LS.set('gp_boot_' + S.auth.email, B);
}
function acakList(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- Pilih jumlah soal latihan cepat (Des 2026) ----------
 * Pilihan terakhir diingat di HP (gp_jml_soal). Bila server mengirim B.jumlah_kamoku,
 * pilihan yang melebihi jumlah soal 科目 disembunyikan dan diganti tombol "Semua (N)". */
const JML_OPSI = [5, 10, 20, 30, 40, 50, 100];
function jmlInfo(kam) {
  const j = S.boot && S.boot.jumlah_kamoku; let N = 0;
  if (j && typeof j === 'object' && !LS.get('gp_sering')) N = kam ? num(j[kam]) : Object.keys(j).reduce((a, k) => a + num(j[k]), 0);
  const ops = JML_OPSI.filter(n => !N || n < N), semua = N > 0 && N <= 100;
  const p = num(LS.get('gp_jml_soal')) || 20;
  if (semua && p >= N) return { N, ops, semua, pilih: N, isSemua: true };
  return { N, ops, semua, pilih: ops.filter(n => n <= p).pop() || ops[0] || N || 20, isSemua: false };
}
function jmlBoxHTML(kam) {
  const x = jmlInfo(kam);
  const chip = (v, t, on) => `<button type="button" class="${on ? 'on' : ''}" data-act="jmlSoal" data-v="${v}" aria-pressed="${on}">${t}</button>`;
  const sk = !!LS.get('gp_sering'), chipS = (v, t, on) => `<button type="button" class="${on ? 'on' : ''}" data-act="seringSoal" data-v="${v}" aria-pressed="${on}">${t}</button>`;
  return `<div class="jml-box"><span class="jml-lbl">Jenis soal</span>
    <div class="jml-chips" role="group" aria-label="Pilih jenis soal">${chipS(0, 'Semua soal', !sk)}${chipS(1, '★ Sering keluar ujian', sk)}</div>
    ${sk ? '<span class="tiny muted">Hanya soal bertanda ★★★ / ★★: topiknya keluar di 3 ujian resmi atau lebih (第33〜38回).</span>' : ''}</div>
    <div class="jml-box"><span class="jml-lbl">Jumlah soal</span>
    <div class="jml-chips" role="group" aria-label="Pilih jumlah soal">${x.ops.map(n => chip(n, n, !x.isSemua && n === x.pilih)).join('')}${x.semua ? chip(x.N, `Semua (${x.N})`, x.isSemua) : ''}</div>
    ${x.semua && kam ? `<span class="tiny muted">${esc(kam)} punya ${x.N} soal.</span>` : ''}</div>
    <button class="btn btn-primary jml-mulai" data-act="acak">${ic('shuffle')} ${x.isSemua ? `Mulai semua (${x.N} soal)` : `Mulai ${x.pilih} soal`}</button>`;
}
const kamLatihan = () => ($('#selKam') ? $('#selKam').value : (S.ui.soalKam || ''));
function segarkanJml() { const b = $('#jmlBox'); if (b) b.innerHTML = jmlBoxHTML(kamLatihan()); }
ACT.jmlSoal = el => { LS.set('gp_jml_soal', num(el.dataset.v) || 20); segarkanJml(); };
ACT.seringSoal = el => { LS.set('gp_sering', el.dataset.v === '1' ? 1 : 0); segarkanJml(); };
/* Tanda bintang soal yang sering keluar (kolom sering_keluar: '3' = ★★★, '2' = ★★) */
const skBt = s => `<span style="font-size:16px;line-height:1;letter-spacing:-1px;margin-right:2px;text-shadow:0 0 1px currentColor">${s}</span>`;
const skChip = v => (v === '3' ? `<span class="chip red" title="Topiknya keluar di 4 ujian resmi atau lebih">${skBt('★★★')} Sangat sering keluar</span>` : v === '2' ? `<span class="chip amber" title="Topiknya keluar di 3 ujian resmi">${skBt('★★')} Sering keluar</span>` : '');
AFTER['m/soal'] = () => { const s = $('#selKam'); if (s) s.addEventListener('change', () => { S.ui.soalKam = s.value; segarkanJml(); }); };

/* ---------- BANK SOAL DAN TRIK JITU (halaman Soal) ---------- */
const SESI_MENIT = { '午前': 105, '午後': 115 };
R['m/soal'] = () => {
  const B = S.boot; S.ui.title = innerWidth < 1024 ? 'Bank Soal' : 'Bank Soal dan Trik Jitu';
  const grp = [['過去問', '過去問 · Ujian Resmi', 'history_edu', '第33〜38回 + pembahasan lengkap'], ['練習', '練習 · Latihan', 'psychology', 'Latihan buatan Goukaku Pedia ID'], ['模擬試験', '模擬試験 · Simulasi', 'timer', 'Bertimer seperti hari ujian']];
  const kams = urutKamoku(B.kamoku).concat(['総合問題']).filter((k, i, a) => a.indexOf(k) === i), aktif = LS.get('gp_quiz');
  const nTd = tdList('soal').length;
  const ulang = (act, ikon, angka, judul, ket, kls, mati) => `<button class="card bs-ulang ${kls}" data-act="${act}" ${mati ? 'disabled' : ''}>${ic(ikon)}<b>${angka}</b><span>${judul}</span><small>${ket}</small></button>`;
  return `<div class="bs ${tgCls('soal')}"><div class="bs-atas"><div class="tabs"><button class="tab on">${ic('quiz')} Latihan</button><button class="tab" data-go="m/riwayat">${ic('analytics')} Riwayat Nilai</button></div>
      ${togBar('soal').replace(/ (ON|OFF)</g, '<')}</div>
    ${aktif && !aktif.selesai ? `<div class="card row" style="border-left:4px solid var(--c-amber)">${ic('pending_actions')}<div class="f1"><b class="small">Lanjutkan: ${furi(aktif.label)}</b><div class="tiny muted">${Object.keys(aktif.jawab).length}/${aktif.soal.length} dijawab${aktif.mode === 'ujian' ? ' · timer tetap berjalan' : ''}</div></div><button class="btn btn-primary btn-sm" data-act="lanjutKuis">Lanjut</button></div>` : ''}
    <div class="bs-grid"><div class="card col gap3 bs-cepat"><div class="row-b wrap"><b>Latihan cepat</b><span class="tiny muted">Pembahasan langsung setelah menjawab</span></div>
      <select class="inp" id="selKam" aria-label="Pilih 科目"><option value="">Acak dari semua 科目</option>${kams.map(k => `<option value="${esc(k)}" ${S.ui.soalKam === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
      <div class="col gap3" id="jmlBox">${jmlBoxHTML(kams.indexOf(S.ui.soalKam) > -1 ? S.ui.soalKam : '')}</div></div>
      <div class="bs-samping">${ulang('ulangSalah', 'replay', B.salah.length, 'Ulangi yang salah', 'Soal yang belum benar', 'salah', !B.salah.length)}
      ${ulang('ulangTandai', 'bookmark', nTd, 'Ulangi yang ditandai', 'Soal yang kamu simpan', 'tandai', !nTd)}
      ${nTd ? '' : `<span class="tiny muted bs-tip">${ic('bookmark')} Tekan <b>Tandai</b> saat mengerjakan soal yang sulit, lalu ulangi di sini.</span>`}</div></div>
    ${grp.map(g => { const l = B.paket_soal.filter(p => p.jenis === g[0]); return l.length ? `<section><div class="row-b mb2"><h3 class="row jp">${ic(g[2])} ${g[1]}</h3><span class="tiny muted">${l.length} paket · ${g[3]}</span></div>
      <div class="grid g3">${l.map(p => paketKartu(p, aktif)).join('')}</div></section>` : ''; }).join('')}
    ${trikSiapUnduh()}</div>`;
};
/* Satu paket: tiap sesi (午前 / 午後) punya tombol Latihan dan Bertimer dengan menit yang bisa diatur */
function paketKartu(p, aktif) {
  const sedang = aktif && !aktif.selesai && aktif.paket_id === p.id, st = sedang ? ['sedang', 'amber'] : p.dikerjakan ? ['selesai', 'ok'] : ['belum', 'ghost'];
  const mogi = p.jenis === '模擬試験', dis = p.terbuka ? '' : 'disabled', js = p.jumlah_sesi || {};
  const sesi = ['午前', '午後'].filter(s => js[s]).concat(Object.keys(js).filter(s => s !== '午前' && s !== '午後' && s !== 'semua' && js[s]));
  const baris = sesi.length ? sesi.map(s => sesiBaris(p, s, js[s], dis)).join('') : sesiBaris(p, '', p.jumlah, dis);
  return `<div class="card hov col gap2"><div class="row-b"><span class="chip ${mogi ? 'red' : p.jenis === '過去問' ? '' : 'pale'} jp">${esc(p.jenis)}</span><span class="chip ${st[1]}">${st[0]}</span></div>
    <h3 class="jp">${furi(p.nama)}</h3><p class="small muted">${esc(p.deskripsi || '')}</p>
    <div class="row wrap tiny muted gap3"><span class="row gap1">${ic('quiz')} ${p.jumlah} soal</span>${p.terbaik !== null ? `<span class="row gap1" style="color:var(--c-ok);font-weight:700">${ic('emoji_events')} ${p.terbaik}%</span>` : ''}</div>
    ${!p.terbuka ? `<div class="tiny" style="color:var(--c-red);font-weight:700">${toDate(p.buka) && toDate(p.buka) > Date.now() ? 'Dibuka ' + fTgl(p.buka) : 'Sudah ditutup'}</div>` : mogi && p.tutup ? `<div class="tiny muted">Ditutup ${fTgl(p.tutup)} · pembahasan ${p.pembahasan === 'setelah_tutup' ? 'setelah ditutup' : 'setelah selesai'}</div>` : ''}
    <div class="col gap2 mt1" style="margin-top:auto">${baris}</div></div>`;
}
function sesiBaris(p, s, n, dis) {
  const menit = LS.get('gp_menit_' + (s || 'semua')) || SESI_MENIT[s] || p.durasi || 90;
  return `<div class="sesi-row col gap1" style="border-top:1px solid var(--c-line);padding-top:8px">
    <div class="row-b wrap gap2"><b class="jp">${s ? 'Sesi ' + s : 'Semua soal'}</b><span class="tiny muted">${n} soal</span></div>
    <div class="row wrap gap2"><button class="btn btn-light btn-sm" data-act="mulai" data-id="${esc(p.id)}" data-mode="latihan" data-sesi="${esc(s)}" ${dis}>${ic('edit_note')} Latihan</button>
      <span class="row gap1 tiny muted"><input class="inp" type="number" min="5" max="300" value="${menit}" aria-label="Timer dalam menit" style="width:78px;padding:6px 8px">menit</span>
      <button class="btn btn-red btn-sm" data-act="mulai" data-id="${esc(p.id)}" data-mode="ujian" data-sesi="${esc(s)}" data-timer="1" ${dis}>${ic('timer')} Bertimer</button></div></div>`;
}
/* TRIK JITU SIAP DOWNLOAD: file yang diunggah admin, bisa diunduh member */
function trikSiapUnduh() {
  const B = S.boot, bagian = [['ringkasan_trik', 'RINGKASAN TRIK JITU', 'lightbulb'], ['semua_soal', 'SEMUA SOAL', 'library_books']];
  return `<section class="col gap2 mt4"><div class="row-b"><h3 class="row">${ic('download')} TRIK JITU SIAP DOWNLOAD</h3></div>
    <div class="grid g2">${bagian.map(([k, lbl, ico]) => { const l = B.materi.filter(m => m.kelompok === k); return `<div class="card col gap2"><div class="row gap2">${ic(ico, 'fill')}<b>${lbl}</b><span class="tiny muted" style="margin-left:auto">${l.length} file</span></div>
      ${l.map(m => `<div class="card hov tap list-card" role="button" tabindex="0" data-act="unduhMateri" data-id="${esc(m.id)}"><div class="kbox navy">${ic('picture_as_pdf')}</div><div class="f1"><b style="display:block">${furi(m.judul)}</b><span class="tiny muted">PDF · unduh</span></div>${ic('download')}</div>`).join('') || '<p class="tiny muted">Belum ada file. Admin akan mengunggahnya di sini.</p>'}</div>`; }).join('')}</div></section>`;
}
ACT.unduhMateri = async el => {
  const m = S.boot.materi.find(x => x.id === el.dataset.id); if (!m) return toast('File tidak ditemukan', 'warn');
  try {
    toast('Menyiapkan file…');
    const d = await API.call('m.materi.buka', { id: m.id }, { timeout: 120000, silent: true });
    if (d.tipe !== 'pdf') return toast('File ini tidak bisa diunduh.', 'warn');
    const url = URL.createObjectURL(new Blob([b64ToBytes(d.b64)], { type: 'application/pdf' }));
    const a = document.createElement('a'); a.href = url; a.download = (plainJP(m.judul) || 'materi').replace(/[\\/:*?"<>|]+/g, '-') + '.pdf';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) { toast(e.message, 'err'); }
};

/* ---------- Ambil soal (cache memori + localStorage untuk mode latihan) ---------- */
const SOAL_MEM = {};
const SOAL_V = 3; /* naikkan angka ini bila isi soal dari server berubah: cache soal lama di HP siswa diabaikan */
/* Server mengirim SELURUH paket (午前 + 午後) dalam 1 kali; disimpan 1 kali per paket lalu disaring per sesi di HP.
 * Permintaan yang sama selagi berjalan (prefetch + klik) menumpang satu panggilan. */
const _soalJalan = {};
async function ambilSoal(paketId, mode, silent) {
  const key = 'gp_soal_' + paketId + '_' + mode;
  if (SOAL_MEM[key]) return SOAL_MEM[key];
  const c = LS.get(key);
  if (c && c.v === SOAL_V && Date.now() - c.t < 6 * 3600000) { SOAL_MEM[key] = c.d; return c.d; }
  if (_soalJalan[key]) return _soalJalan[key];
  _soalJalan[key] = API.call('m.soal.ambil', { paket_id: paketId, mode }, { silent }).then(d => {
    SOAL_MEM[key] = d; if (mode === 'latihan') LS.set(key, { t: Date.now(), v: SOAL_V, d });
    return d;
  }).finally(() => { delete _soalJalan[key]; });
  return _soalJalan[key];
}
/* Hapus sekali salinan lama yang dulu disimpan per sesi (isinya paket yang sama, memakan ruang HP) */
idle(() => { try { Object.keys(localStorage).filter(k => /^gp_soal_.+_(latihan|ujian)_.+$/.test(k)).forEach(k => LS.del(k)); } catch (e) { /* abaikan */ } });
/* Ambil lebih dulu: soal mulai diunduh sebelum tombol paket latihan diklik.
 * Sentuh/tekan/fokus keyboard = langsung; kursor laptop = harus diam ±0,4 dtk di tombol (lewat sekilas tidak dihitung).
 * Paling banyak 1 paket diunduh lebih dulu pada satu waktu (1 paket ±800 KB). */
const _niatSoal = {};
let _niatJalan = false, _niatT = null;
function niatSoal(b) {
  const id = b && b.dataset.id;
  if (!id || b.dataset.mode !== 'latihan' || !S.boot || S.boot.profil.pratinjau || _niatSoal[id] || _niatJalan) return;
  if (SOAL_MEM['gp_soal_' + id + '_latihan']) return;
  _niatSoal[id] = 1; _niatJalan = true;
  ambilSoal(id, 'latihan', true).catch(() => { _niatSoal[id] = 0; }).finally(() => { _niatJalan = false; });
}
const tombolPaket = e => e.target && e.target.closest && e.target.closest('[data-act="mulai"][data-id]');
['pointerdown', 'focusin'].forEach(ev => document.addEventListener(ev, e => niatSoal(tombolPaket(e)), { passive: true }));
document.addEventListener('mouseover', e => {
  const b = tombolPaket(e); clearTimeout(_niatT);
  if (b) _niatT = setTimeout(() => niatSoal(b), 400);
}, { passive: true });
ACT.mulai = el => {
  const row = el.closest('.sesi-row'), inp = row && row.querySelector('input');
  let menit = 0;
  if (el.dataset.timer && inp) { menit = Math.max(5, Math.min(300, num(inp.value) || 90)); LS.set('gp_menit_' + (el.dataset.sesi || 'semua'), menit); }
  mulaiPaket(el.dataset.id, el.dataset.mode, el.dataset.sesi || '', menit);
};
async function mulaiPaket(id, mode, sesi = '', menit = 0) {
  const B = S.boot, p = B.paket_soal.find(x => x.id === id); if (!p) return;
  const aktif = LS.get('gp_quiz'), label = p.nama + (sesi ? ' · Sesi ' + sesi : '');
  if (aktif && !aktif.selesai && aktif.paket_id === id && (aktif.sesi || '') === sesi && aktif.mode === mode) { S.quiz = aktif; return go('m/kuis'); }
  if (aktif && !aktif.selesai && aktif.mode === 'ujian' && !await confirmBox(`Ada ujian lain yang belum selesai (${esc(plainJP(aktif.label))}). Tinggalkan dan mulai paket ini?`, 'Mulai baru', true)) return;
  if (mode === 'ujian' && !await confirmBox(`<b>${furi(label)}</b><br>${menit || p.durasi} menit.<br><br>Timer berjalan seperti ujian asli. Jawaban tersimpan otomatis di HP dan terkirim saat selesai / waktu habis.`, 'Mulai Ujian')) return;
  try {
    const d = await ambilSoal(id, mode, false);
    const soal = sesi ? d.soal.filter(q => q.sesi === sesi) : d.soal;
    if (!soal.length) return toast('Sesi ini belum berisi soal.', 'warn');
    const now = Date.now(), draft = d.draft;
    S.quiz = { paket_id: id, sesi, label, jenis: p.jenis, mode, soal, idx: 0, jawab: draft ? draft.jawaban || {} : {}, ragu: draft ? draft.ragu || {} : {}, cek: {},
      mulai: new Date(now).toISOString(),
      deadline: mode === 'ujian' ? now + (draft && draft.sisa ? draft.sisa * 1000 : (menit || d.paket.durasi || 120) * 60000) : 0 };
    simpanKuis(); catatAktivitas(); go('m/kuis');
  } catch (e) { toast(e.message, 'err'); }
}
/* Soal lanjutan kasus (※事例は問題N) dalam latihan acak: tampilkan cerita kasusnya langsung */
const polosF = s => String(s || '').replace(/｜([^《]+)《[^》]*》/g, '$1').replace(/《[^》]*》/g, '');
async function lengkapiKasus(soal) {
  const ref = q => { const m = polosF(q.soal_jp).match(/※事例は問題\s*(\d+)/); return m ? String(q.id).replace(/\d+$/, m[1].padStart(3, '0')) : ''; };
  const ada = {}; soal.forEach(q => { ada[q.id] = q; });
  const perlu = [...new Set(soal.map(ref).filter(id => id && !ada[id]))];
  if (perlu.length) { try { (await API.call('m.soal.ids', { ids: perlu }) || []).forEach(q => { ada[q.id] = q; }); } catch (e) { /* tetap pakai rujukan */ } }
  const potong = (arr, a, z) => { const x = arr.slice(a, z); while (x.length && !x[x.length - 1].trim()) x.pop(); return x.join('\n'); };
  return soal.map(q => {
    const r = ada[ref(q)]; if (!r) return q;
    const jl = String(r.soal_jp || '').split('\n'), il = String(r.soal_id || '').split('\n');
    const a = jl.findIndex(l => polosF(l).includes('【事例】'));
    let z = -1; jl.forEach((l, i) => { if (polosF(l).trim().endsWith('選びなさい。')) z = i; });
    if (a < 0 || z <= a) return q;
    const b = il.findIndex(l => /Kasus\]|【事例】/.test(l));
    let zi = il.length - 1; while (zi > 0 && !il[zi].trim()) zi--;
    const kj = potong(jl, a, z), ki = b >= 0 && zi > b ? potong(il, b, zi) : '';
    const sj = String(q.soal_jp).split('\n').map(l => /※事例は問題/.test(polosF(l)) ? kj : l).join('\n');
    const si = ki ? String(q.soal_id || '').split('\n').map(l => /Lihat kasus/.test(l) ? ki : l).join('\n') : q.soal_id;
    return Object.assign({}, q, { soal_jp: sj, soal_id: si });
  });
}
ACT.lanjutKuis = () => { S.quiz = LS.get('gp_quiz'); go('m/kuis'); };
ACT.acak = async () => {
  const kam = kamLatihan(), x = jmlInfo(kam), n = Math.max(5, Math.min(100, x.pilih || 20)), sk = !!LS.get('gp_sering');
  try {
    const soal = await lengkapiKasus(await API.call('m.soal.acak', sk ? { kamoku: kam, n, sering: 1 } : { kamoku: kam, n }) || []);
    if (!soal.length) return toast('Belum ada soal untuk pilihan ini', 'warn');
    if (sk && !soal.some(q => q.sering)) toast('Tanda ★ belum aktif di server. Soal ditampilkan acak biasa.', 'warn', 4000);
    else if (soal.length < n) toast(`Soal yang tersedia ${soal.length}, semuanya ditampilkan.`, 'info', 3500);
    mulaiLatihanBebas(soal, (sk ? '★ Sering keluar · ' : '') + (kam ? 'Latihan ' + kam : `Acak ${soal.length} soal`), sk ? 'acak_sering' : 'acak');
  } catch (e) { toast(e.message, 'err'); }
};
ACT.ulangTandai = async () => {
  const ids = acakList(tdList('soal')).slice(0, 100);
  if (!ids.length) return toast('Belum ada soal yang ditandai. Tekan Tandai saat mengerjakan soal yang sulit.', 'info');
  try {
    const soal = await lengkapiKasus(await API.call('m.soal.ids', { ids }) || []);
    if (!soal.length) return toast('Soal yang ditandai belum bisa dibuka.', 'warn');
    mulaiLatihanBebas(acakList(soal), 'Ulangi yang ditandai', 'ulang_tandai');
  } catch (e) { toast(e.message, 'err'); }
};
ACT.ulangSalah = async () => {
  const ids = (S.boot.salah || []).slice(0, 60); if (!ids.length) return toast('Belum ada soal yang salah \uD83D\uDC4D');
  try { const soal = await lengkapiKasus(await API.call('m.soal.ids', { ids }) || []); if (!soal.length) return toast('Pembahasan soal ini belum dibuka.', 'warn'); mulaiLatihanBebas(soal, 'Ulangi soal yang salah', 'ulang_salah'); } catch (e) { toast(e.message, 'err'); }
};
function mulaiLatihanBebas(soal, label, tag) {
  S.quiz = { paket_id: '', tag, label, jenis: 'latihan', mode: 'latihan', soal, idx: 0, jawab: {}, ragu: {}, cek: {}, terjemah: !!LS.get('gp_terjemah'), mulai: new Date().toISOString(), deadline: 0, alurKey: S.alurNext || '' };
  S.alurNext = null;
  simpanKuis(); go('m/kuis');
}
function simpanKuis() { if (S.quiz && !(S.quiz.coba && S.quiz.mode === 'review')) LS.set(S.quiz.coba ? 'gp_coba_quiz' : 'gp_quiz', S.quiz); }

/* Nomor asli soal (kolom nomor) dipakai bila semua soal dari satu paket; latihan campuran tetap 1,2,3 */
function pakaiNomor(list) { return !!(list && list.length && list.every(s => s.nomor && s.paket_soal_id === list[0].paket_soal_id)); }
function noSoal(list, i, pn) { return pn ? list[i].nomor : i + 1; }
function rentangNo(list, pn) { if (!pn) return '1–' + list.length; const a = list.map(s => +s.nomor); return Math.min(...a) + '–' + Math.max(...a); }

/* ---------- Layar kuis ---------- */
let _qTimer = null, _qSave = null;
R['m/kuis'] = () => {
  const Q = S.quiz; if (!Q || Q.coba) { setTimeout(() => go('m/soal', {}, { replace: true }), 0); return ''; }
  S.ui.title = plainJP(Q.label);
  return kuisHTML(Q);
};
/* Layar mengerjakan soal: dipakai Bank Soal member dan Coba Gratis (Q.coba) */
function kuisHTML(Q) {
  const q = Q.soal[Q.idx], n = Q.soal.length, ujian = Q.mode === 'ujian', review = Q.mode === 'review';
  const sudah = review || (!ujian && Q.cek[q.id]);
  const terj = tgGet('soal').terj;
  const dijawab = Object.keys(Q.jawab).length;
  const pn = pakaiNomor(Q.soal);
  const nav = `<div class="qnav">${Q.soal.map((s, i) => { const j = Q.jawab[s.id]; let c = ''; if (review || (!ujian && Q.cek[s.id])) c = j === undefined ? '' : kunciBenar(j, s.kunci) ? 'ok' : 'bad'; else if (j !== undefined) c = 'ans'; return `<button class="${c} ${i === Q.idx ? 'cur' : ''} ${Q.ragu[s.id] ? 'ragu' : ''} ${!Q.coba && tdAda('soal', s.id) ? 'td' : ''}" data-act="keSoal" data-i="${i}" aria-label="Soal ${noSoal(Q.soal, i, pn)}">${noSoal(Q.soal, i, pn)}</button>`; }).join('')}</div>`;
  const top = `<div class="q-top"><div class="card row-b wrap" style="padding:10px 14px"><div class="row wrap gap2"><span class="chip jp">${esc(Q.jenis)}</span><b class="small">Soal ${noSoal(Q.soal, Q.idx, pn)}${pn ? ` <span class="tiny muted">(${Q.idx + 1} dari ${n})</span>` : ` dari ${n}`}</b>${ujian ? `<span class="tiny muted">${dijawab} dijawab</span>` : ''}${togBar('soal', 1)}</div>
    <div class="row gap2 wrap">${tdBtnSoal(Q, q, sudah)}${ujian ? `<button class="btn btn-light btn-sm" data-act="ragu">${ic('flag', Q.ragu[q.id] ? 'fill' : '')} <span style="color:${Q.ragu[q.id] ? 'var(--c-amber)' : 'inherit'}">Ragu-ragu</span></button><span class="timer" id="qTimer" aria-live="off">${ic('timer')}<span>--:--</span></span>` : review ? '<span class="chip pale">Mode pembahasan</span>' : `<span class="chip ok">${ic('bolt')} Pembahasan langsung</span>`}</div></div></div>`;
  const side = `<div class="col gap3">${sudah ? trikHTML(q) || '<div class="card small muted">TRIK JITU untuk soal ini belum tersedia.</div>' : ''}
    <div class="card col gap3 ${sudah ? 'only-d' : ''}"><div class="row-b"><b class="small">Navigasi Cepat (${rentangNo(Q.soal, pn)})</b>${ujian ? '' : `<span class="tiny muted">${Object.keys(Q.cek).length}/${n} dibahas</span>`}</div>${nav}
      ${review ? '' : `<button class="btn ${ujian ? 'btn-red' : 'btn-primary'} btn-block" data-act="selesaiKuis">${ic('flag')} ${ujian ? 'Selesai & Kumpulkan' : 'Selesai Latihan'}</button>`}</div></div>`;
  return `<div class="${tgCls('soal')}">${top}<div class="qwrap"><div class="col gap3">${soalHTML(q, { pilih: Q.jawab[q.id], tampilKunci: sudah, terjemah: terj, nomor: noSoal(Q.soal, Q.idx, pn), asal: !pn, navBantu: true, noLapor: !!Q.coba })}</div>${side}</div>
    <div class="qbar"><button class="btn btn-light" data-act="qNav" data-d="-1" ${Q.idx === 0 ? 'disabled' : ''}>${ic('arrow_back')}<span class="only-d">Sebelumnya</span></button>
      <button class="btn btn-light only-m" data-act="daftarSoal">${ic('grid_view')} Daftar Soal</button>
      ${Q.idx < n - 1 ? `<button class="btn btn-primary" data-act="qNav" data-d="1"><span>Berikutnya</span>${ic('arrow_forward')}</button>` : review ? `<button class="btn btn-primary" data-act="${Q.coba ? 'cobaKeHasil' : 'back'}">Selesai ${ic('check')}</button>` : `<button class="btn ${ujian ? 'btn-red' : 'btn-primary'}" data-act="selesaiKuis">Selesai ${ic('flag')}</button>`}</div></div>`;
}
AFTER['m/kuis'] = () => kuisTimer('m/kuis');
function kuisTimer(rute) {
  const Q = S.quiz; clearInterval(_qTimer); clearTimeout(_qSave);
  if (!Q || Q.mode !== 'ujian') return;
  const upd = () => {
    if (S.route !== rute || !S.quiz || S.quiz.selesai) { clearInterval(_qTimer); return; }
    const s = Math.max(0, Math.floor((Q.deadline - Date.now()) / 1000)), el = $('#qTimer');
    if (el) { el.querySelector('span:last-child').textContent = `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; el.classList.toggle('low', s < 300); }
    if (s <= 0) { clearInterval(_qTimer); toast('Waktu habis! Jawaban dikumpulkan otomatis.', 'warn', 5000); selesaiKuis(true); }
  };
  upd(); _qTimer = setInterval(upd, 1000);
  // simpan sementara ke server tiap ±3 menit (jeda acak agar tidak serentak)
  if (Q.coba) return; // Coba Gratis: jawaban hanya disimpan di HP sampai selesai
  const auto = () => { _qSave = setTimeout(() => { if (S.quiz && S.quiz.mode === 'ujian' && !S.quiz.selesai) { API.call('m.ujian.simpan', { paket_id: Q.paket_id, sesi: Q.sesi || '', jawaban: Q.jawab, ragu: Q.ragu, sisa: Math.floor((Q.deadline - Date.now()) / 1000) }, { silent: true }).catch(() => { }); auto(); } }, 180000 + Math.random() * 30000); };
  auto();
}
ACT.jawab = el => {
  const Q = S.quiz;
  if (!Q || Q.mode === 'review') return;
  const q = Q.soal[Q.idx];
  if (Q.mode === 'latihan' && Q.cek[q.id]) return;
  Q.jawab[q.id] = el.dataset.v;
  if (Q.mode === 'latihan') { Q.cek[q.id] = 1; if (!Q.coba) catatAktivitas(); }
  simpanKuis(); render(false);
};
ACT.qNav = el => { const Q = S.quiz; Q.idx = Math.max(0, Math.min(Q.soal.length - 1, Q.idx + num(el.dataset.d))); simpanKuis(); render(true); };
ACT.keSoal = el => { closeModal(); S.quiz.idx = num(el.dataset.i); simpanKuis(); render(true); };
function tdBtnSoal(Q, q, sudah) {
  if (Q.coba || !S.boot || !q) return '';
  const on = tdAda('soal', q.id);
  if (on && sudah && Q.tag === 'ulang_tandai') return `<button class="btn btn-ok btn-sm" data-act="tandaiSoal">${ic('task_alt')} Sudah paham, hapus tanda</button>`;
  return `<button class="btn btn-light btn-sm ${on ? 'td-on' : ''}" data-act="tandaiSoal" aria-pressed="${on}" title="${on ? 'Hapus tanda' : 'Tandai soal sulit untuk diulang nanti'}">${ic('bookmark', on ? 'fill' : '')} ${on ? 'Ditandai' : 'Tandai'}</button>`;
}
ACT.tandaiSoal = () => {
  const Q = S.quiz; if (!Q || Q.coba) return;
  const q = Q.soal[Q.idx], on = !tdAda('soal', q.id);
  tdSet('soal', q.id, on);
  toast(on ? 'Soal ditandai. Ulangi nanti dari Bank Soal.' : (Q.tag === 'ulang_tandai' ? 'Bagus! Tanda dihapus.' : 'Tanda dihapus'), on ? 'ok' : 'info', 2200);
  render(false);
};
ACT.ragu = () => { const Q = S.quiz, id = Q.soal[Q.idx].id; if (Q.ragu[id]) delete Q.ragu[id]; else Q.ragu[id] = 1; simpanKuis(); render(false); };
ACT.daftarSoal = () => { const Q = S.quiz; modal(`<div class="row wrap gap3 tiny muted mb3"><span class="row gap1"><i style="width:12px;height:12px;border-radius:4px;background:var(--c-primary-2);display:inline-block"></i>Dijawab</span><span class="row gap1"><i style="width:12px;height:12px;border-radius:50%;background:var(--c-amber);display:inline-block"></i>Ragu-ragu</span></div>${$('.qnav') ? $('.qnav').outerHTML : ''}${Q.mode !== 'review' ? `<button class="btn ${Q.mode === 'ujian' ? 'btn-red' : 'btn-primary'} btn-block mt4" data-act="selesaiKuis">${ic('flag')} Selesai & Kumpulkan</button>` : ''}`, { title: 'Daftar Soal' }); };
ACT.selesaiKuis = () => { closeModal(); selesaiKuis(false); };

async function selesaiKuis(paksa) {
  const Q = S.quiz; if (!Q || Q.selesai) return;
  const belum = Q.soal.filter(s => Q.jawab[s.id] === undefined).length, ragu = Object.keys(Q.ragu).length;
  if (!paksa && !await confirmBox(`${belum ? `Masih ada <b>${belum}</b> soal belum dijawab. ` : 'Semua soal sudah dijawab. '}${ragu ? `Ada <b>${ragu}</b> soal ditandai ragu-ragu. ` : ''}Kumpulkan sekarang?`, 'Kumpulkan')) return;
  Q.selesai = true; clearInterval(_qTimer); clearTimeout(_qSave);
  if (Q.coba) return cobaSelesai(Q);
  const payload = { paket_id: Q.paket_id, sesi: Q.sesi || '', jawaban: Q.jawab, mulai: Q.mulai, mode: Q.mode, jenis: Q.jenis === '模擬試験' ? '模擬試験' : 'latihan', label: Q.tag || '', ids: (Q.paket_id && !Q.sesi) ? [] : Q.soal.map(s => s.id) };
  LS.del('gp_quiz');
  // hasil lokal (instan) — server menghitung ulang dari kunci asli
  const lokal = hitungLokal(Q);
  if (Q.mode === 'latihan') {
    S.hasil = Object.assign(lokal, { label: Q.label, soal: Q.soal, garis_aman: S.boot.garis_aman, sesi: Q.sesi || '', paket_id: Q.paket_id, mode: Q.mode });
    if (Q.alurKey) tandaiAlur(Q.alurKey);
    tambahHasilLokal(Q, lokal); go('m/hasil', {}, { replace: true });
    API.call('m.ujian.selesai', payload, { silent: true }).then(() => muatBoot(true)).catch(() => antrekanHasil(payload));
    return;
  }
  loading(true);
  try {
    const r = await API.call('m.ujian.selesai', payload, { silent: true, timeout: 60000 });
    S.hasil = Object.assign(r, { label: Q.label, soal: r.pembahasan || null, sesi: Q.sesi || '', paket_id: Q.paket_id, mode: Q.mode });
    tambahHasilLokal(Q, r); go('m/hasil', {}, { replace: true, force: true }); muatBoot(true);
  } catch (e) {
    antrekanHasil(payload);
    S.hasil = { pending: true, label: Q.label, skor: null, total: Q.soal.length }; go('m/hasil', {}, { replace: true, force: true });
  } finally { loading(false); }
}
function antrekanHasil(p) { let a = LS.get('gp_ujian_pending') || []; if (!Array.isArray(a)) a = [a]; a.push(p); LS.set('gp_ujian_pending', a); syncDot(); OB.schedule(5000); }
function hitungLokal(Q) {
  const per = {}, jaw = {}; let skor = 0;
  Q.soal.forEach(s => { const k = s.kamoku || '総合', j = Q.jawab[s.id] === undefined ? '' : String(Q.jawab[s.id]); per[k] = per[k] || { b: 0, t: 0 }; per[k].t++; if (s.kunci !== undefined) { const b = j !== '' && j === String(s.kunci); if (b) { per[k].b++; skor++; } jaw[s.id] = [j, String(s.kunci)]; } });
  return { skor, total: Q.soal.length, per_kamoku: per, jawaban: jaw, pembahasan_boleh: true };
}
function tambahHasilLokal(Q, r) {
  const B = S.boot; if (!B) return;
  /* Mode pratinjau admin: hasil hanya diingat di halaman ini (untuk nilai akhir 午前 + 午後), tidak disimpan */
  if (B.profil.pratinjau) { (S.hasilPratinjau = S.hasilPratinjau || []).push({ paket_soal_id: Q.paket_id || Q.tag, skor: r.skor, total: r.total, per_kamoku: r.per_kamoku }); return; }
  B.hasil.push({ id: 'L' + Date.now(), jenis: Q.jenis === '模擬試験' ? '模擬試験' : 'latihan', paket_soal_id: Q.paket_id || Q.tag, selesai: new Date().toISOString(), skor: r.skor, total: r.total, per_kamoku: r.per_kamoku });
  const p = B.paket_soal.find(x => x.id === Q.paket_id); if (p) { const v = pct(r.skor, r.total); p.dikerjakan = true; p.terbaik = Math.max(p.terbaik || 0, v); }
  const jaw = r.jawaban || {}; const sal = new Set(B.salah); Object.keys(jaw).forEach(k => { if (String(jaw[k][0]) === String(jaw[k][1])) sal.delete(k); else sal.add(k); }); B.salah = [...sal];
  catatAktivitas(3); recalcLocal(); if (S.auth) LS.set('gp_boot_' + S.auth.email, B);
}

/* ---------- Hasil ---------- */
/* ==========================================================================
 * HASIL PER SESI 午前 / 午後 + NILAI AKHIR (Pembaruan 1, Des 2026)
 * Dipakai Bank Soal member (m/hasil) dan Coba Gratis.
 * Sesi hasil lama dikenali dari 科目-nya: 午前 = Aパート, 午後 = Bパート + Cパート.
 * ========================================================================== */
const PART_KAM = {
  A: ['人間の尊厳と自立', '介護の基本', '社会の理解', '人間関係とコミュニケーション', 'コミュニケーション技術', '生活支援技術'],
  B: ['こころとからだのしくみ', '発達と老化の理解', '認知症の理解', '障害の理解', '医療的ケア'],
  C: ['介護過程', '総合問題']
};
const GRUP11 = [['①', '人間の尊厳と自立・介護の基本', ['人間の尊厳と自立', '介護の基本']], ['②', '社会の理解', ['社会の理解']], ['③', '人間関係・コミュニケーション技術', ['人間関係とコミュニケーション', 'コミュニケーション技術']],
  ['④', '生活支援技術', ['生活支援技術']], ['⑤', 'こころとからだのしくみ', ['こころとからだのしくみ']], ['⑥', '発達と老化の理解', ['発達と老化の理解']], ['⑦', '認知症の理解', ['認知症の理解']],
  ['⑧', '障害の理解', ['障害の理解']], ['⑨', '医療的ケア', ['医療的ケア']], ['⑩', '介護過程', ['介護過程']], ['⑪', '総合問題', ['総合問題']]];
function sesiDariPer(per) {
  const ks = Object.keys(per || {}).filter(k => per[k] && num(per[k].t));
  if (!ks.length) return '';
  if (ks.every(k => PART_KAM.A.includes(k))) return '午前';
  if (ks.every(k => PART_KAM.B.includes(k) || PART_KAM.C.includes(k))) return '午後';
  return '';
}
function gabungPer(...list) { const o = {}; list.forEach(per => Object.keys(per || {}).forEach(k => { o[k] = o[k] || { b: 0, t: 0 }; o[k].b += num(per[k].b); o[k].t += num(per[k].t); })); return o; }
function hsJml(per, ks) { let b = 0, t = 0; (ks || Object.keys(per)).forEach(k => { if (per[k]) { b += num(per[k].b); t += num(per[k].t); } }); return [b, t]; }
function hsBar(p, L, T, terang) {
  return `<div class="hs-barbox"><div class="hs-track ${terang ? 'terang' : ''}"><i style="width:${Math.max(p, 1)}%"></i></div><span class="hs-g g1" style="left:${L}%"></span><span class="hs-g g2" style="left:${T}%"></span></div>`;
}
function hsLegend(L, T, terang) { return `<div class="hs-legend ${terang ? 'terang' : ''}"><span><i class="g1"></i>Lulus resmi ${L}%</span><span><i class="g2"></i>Target aman ${T}%</span></div>`; }
function hsLangkah(arr) { return `<div class="hs-alur">${arr.map((x, i) => `${i ? ic('arrow_forward') : ''}<span class="hs-step ${x[1]}">${x[1] === 'done' ? ic('check') : ''}${x[0]}</span>`).join('')}</div>`; }
function hsKam(per, sesiLabel, L, T) {
  const ix = k => { const i = MAT_KAMOKU.indexOf(k); return i < 0 ? 99 : i; }, urut = Object.keys(per).sort((a, b) => ix(a) - ix(b));
  return urut.map(k => { const x = per[k], p = pct(x.b, x.t), nol = !x.b;
    return `<div class="hs-kam ${nol ? 'nol' : ''}"><div class="nama jp">${esc(k)}${sesiLabel ? `<small>${sesiLabel(k)}</small>` : ''}</div>${hsBar(p, L, T)}<div class="nilai">${nol ? 'Belum' : p + '%'}<small>${x.b} / ${x.t}</small></div></div>`; }).join('');
}
function hsPart(nama, sesi, per, L, T) {
  const [b, t] = hsJml(per, PART_KAM[nama]); if (!t) return '';
  const nol = GRUP11.some(g => PART_KAM[nama].includes(g[2][0]) && hsJml(per, g[2])[1] && !hsJml(per, g[2])[0]);
  const p = pct(b, t), ok = p >= L && !nol;
  return `<div class="hs-part"><div class="row-b"><span class="chip pale">${nama}パート · ${sesi}</span><span class="chip ${ok ? 'ok">Lulus bagian' : 'red">Belum lulus bagian'}</span></div><b class="n">${b} <small>/ ${t} · ${p}%</small></b>${hsBar(p, L, T)}</div>`;
}
function hsGrup(per) {
  return `<div class="hs-grup">${GRUP11.map(g => { const [b, t] = hsJml(per, g[2]), nol = !b;
    return `<div class="g ${nol ? 'nol' : ''}">${nol ? '<span class="no">!</span>' : `<span class="ok">${ic('check')}</span>`}<div class="jp">${g[0]} ${g[1]}<small>${b} / ${t}${nol ? ' · nilai 0' : ''}</small></div></div>`; }).join('')}</div>`;
}
function hsKonfeti() { const w = ['#C2090A', '#F5A623', '#0351E2', '#16A34A', '#74D1FA']; let h = '<div class="hs-konfeti" aria-hidden="true">'; for (let i = 0; i < 18; i++) h += `<i style="left:${4 + i * 5.3}%;background:${w[i % 5]};animation-delay:${(i % 6) * 0.45}s"></i>`; return h + '</div>'; }
/* o = { label, sesi, per, skor, total, mitra:{per,skor,total}|null, L, T, nAwal (jumlah 午前), aksi:{lanjut, bahas, ulang, kembali}, fokusBtn(k), catatan } */
function hasilSesiHTML(o) {
  const L = o.L || 60, T = o.T || 80, A = o.aksi || {};
  o.label = String(o.label || '').replace(/\s*·\s*Sesi\s.*$/, '');
  const kamNama = s => PART_KAM.A.includes(s) ? '午前' : '午後';
  // ---- nilai akhir (午前 + 午後) ----
  if (o.mitra) {
    const pagi = o.sesi === '午前' ? o : o.mitra, sore = o.sesi === '午前' ? o.mitra : o;
    const per = gabungPer(pagi.per, sore.per), b = num(pagi.skor) + num(sore.skor), t = num(pagi.total) + num(sore.total), p = pct(b, t);
    const adaNol = GRUP11.some(g => hsJml(per, g[2])[1] && !hsJml(per, g[2])[0]);
    const lulus = p >= L && !adaNol, aman = Math.ceil(t * T / 100), resmi = Math.ceil(t * L / 100);
    const lemah = Object.keys(per).filter(k => per[k].t).sort((x, y) => per[x].b / per[x].t - per[y].b / per[y].t).slice(0, 3);
    return `<div class="hs col gap4">${hsLangkah([['午前 ' + pagi.skor + ' / ' + pagi.total, 'done'], ['午後 ' + sore.skor + ' / ' + sore.total, 'done'], ['Nilai akhir', 'now']])}
      ${lulus ? `<div class="hs-ucapan hs-lulus">${hsKonfeti()}<div class="hs-stamp"><b>合格</b><small>GOUKAKU</small></div><div style="position:relative"><h2>Selamat, kamu lulus! 合格おめでとう!</h2><p>Kerja kerasmu terbayar. Kamu sudah melewati garis lulus resmi dan semua kelompok 科目 punya nilai. Pertahankan ritme ini sampai hari ujian, dan terus naikkan nilaimu menuju target aman ${T}%.</p><p class="ttd">Selalu semangat yaaa!!! Aku akan setia menemanimu sampai lulus... · Goukaku Pedia ID</p></div></div>`
        : `<div class="hs-ucapan hs-semangat"><div class="hs-ikon">${ic('sentiment_satisfied')}</div><div><h2>Belum lulus kali ini, tapi kamu sudah dekat!</h2><p>Nilai latihan bukan nilai ujianmu. Justru dari latihan inilah kita tahu bagian mana yang perlu dikuatkan. Baca pembahasannya, ulangi soal yang salah, lalu coba lagi. Banyak siswa yang lulus setelah nilai latihannya naik sedikit demi sedikit.</p><p class="ttd">Jangan menyerah ya. Aku akan setia menemanimu sampai lulus... · Goukaku Pedia ID</p></div></div>`}
      <div class="hs-hero akhir"><span class="eb jp">${furi(o.label || '')} · Hasil akhir (午前 + 午後)</span>
        <h1>${lulus ? 'Lulus garis resmi' + (p >= T ? ' dan target aman!' : '') : resmi > b ? 'Belum lulus · kurang ' + (resmi - b) + ' soal' : 'Belum lulus · ada kelompok 科目 bernilai 0'}</h1>
        <div class="hs-isi"><div class="hs-skor"><b>${b}</b><span>/ ${t}</span><span class="pct">${p}%</span></div><div class="ket">
          <div class="baris"><span class="dot" style="background:${p >= L ? '#4ADE80' : '#FF8A8A'}"></span>Garis lulus resmi: ±${resmi} / ${t}${p >= L ? ' (terlewati)' : ` (kurang ${resmi - b} soal)`}</div>
          <div class="baris"><span class="dot" style="background:${adaNol ? '#FF8A8A' : '#4ADE80'}"></span>${adaNol ? 'Ada kelompok 科目 bernilai 0' : 'Semua 11 kelompok 科目 punya nilai'}</div>
          <div class="baris"><span class="dot" style="background:var(--c-amber)"></span>Target aman: ${aman} / ${t}${b >= aman ? ' (tercapai)' : ` (kurang ${aman - b} soal)`}</div></div></div>
        ${hsBar(p, L, T, true)}${hsLegend(L, T, true)}</div>
      <div class="card"><h3 class="row gap2 mb3">${ic('workspace_premium')} Hasil per パート</h3><div class="hs-parts">${hsPart('A', '午前', per, L, T)}${hsPart('B', '午後', per, L, T)}${hsPart('C', '午後', per, L, T)}</div>
        ${lulus ? '' : '<p class="small muted mt3">Di ujian asli, bagian yang sudah lulus bisa dibebaskan di ujian berikutnya. Jadi bagian yang sudah aman tetap berarti!</p>'}</div>
      <div class="card"><h3 class="mb1">Cek 11 kelompok 科目</h3><p class="small muted mb3">Di ujian asli, satu kelompok saja bernilai 0 berarti tidak lulus, walau totalnya tinggi.</p>${hsGrup(per)}</div>
      ${!lulus && lemah.length ? `<div class="card"><h3 class="row gap2 mb3">${ic('target')} Fokus berikutnya: 3 科目 terlemah</h3><div class="hs-fokus">${lemah.map(k => `<div class="fk"><span class="chip red" style="align-self:flex-start">${pct(per[k].b, per[k].t)}% · ${per[k].b} / ${per[k].t}</span><b class="jp">${esc(k)}</b>${o.fokusBtn ? o.fokusBtn(k) : ''}</div>`).join('')}</div></div>` : ''}
      <div class="card"><h3 class="mb2">Nilai per 科目 · 午前 dan 午後</h3>${hsKam(per, kamNama, L, T)}${hsLegend(L, T)}</div>
      ${o.catatan || ''}
      <div class="hs-aksi">${A.bahas || ''}${A.ulang || ''}${A.kembali || ''}</div></div>`;
  }
  // ---- hasil sementara satu sesi ----
  const per = o.per || {}, b = num(o.skor), t = num(o.total), p = pct(b, t), resmi = Math.ceil(t * L / 100), aman = Math.ceil(t * T / 100);
  const pagi = o.sesi === '午前';
  const nol = Object.keys(per).filter(k => per[k].t && !per[k].b);
  const infoNol = nol.length ? `<div class="hs-info kuning">${ic('info')}<div><b>Belum ada jawaban benar di <span class="jp">${nol.map(esc).join('、')}</span>.</b>Tenang, ujiannya baru setengah. Di ujian asli nilai 0 dihitung per kelompok 科目. Baca TRIK JITU-nya${pagi ? ' sebelum lanjut ke 午後' : ''}.</div></div>` : '';
  return `<div class="hs col gap4">${pagi ? hsLangkah([['午前 selesai', 'done'], ['午後 (No. ' + ((o.nAwal || t) + 1) + '–)', 'now'], ['Nilai akhir', '']]) : hsLangkah([['午前 belum', ''], ['午後 ' + b + ' / ' + t, 'done'], ['Nilai akhir', '']])}
    <div class="hs-hero"><span class="eb jp">${furi(o.label || '')} · ${pagi ? 'Hasil sementara 午前 (Aパート)' : 'Hasil 午後 (Bパート + Cパート)'}</span>
      <h1>${pagi ? 'Setengah jalan! Ini hasil 午前 kamu.' : '午後 selesai! Tinggal satu langkah lagi.'}</h1><p>${pagi ? 'Nilai akhir keluar setelah 午後 selesai.' : 'Kerjakan 午前 supaya nilai akhirmu bisa dihitung.'}</p>
      <div class="hs-isi"><div class="hs-skor"><b>${b}</b><span>/ ${t}</span><span class="pct">${p}%</span></div><div class="ket">
        <div class="baris"><span class="dot" style="background:${b >= resmi ? '#4ADE80' : '#FF8A8A'}"></span>${b >= resmi ? 'Di atas' : 'Di bawah'} garis lulus resmi (${resmi} / ${t})</div>
        <div class="baris"><span class="dot" style="background:var(--c-amber)"></span>${b >= aman ? 'Target aman tercapai' : 'Kurang ' + (aman - b) + ' soal lagi menuju target aman'} (${aman} / ${t})</div></div></div>
      ${hsBar(p, L, T, true)}${hsLegend(L, T, true)}</div>
    ${pagi ? infoNol : `<div class="hs-info kuning">${ic('info')}<div><b>Nilai akhir belum bisa dihitung.</b>Hasil 午後 sudah tersimpan. Setelah kamu mengerjakan 午前, nilai akhir, hasil per パート, dan cek 11 kelompok 科目 muncul otomatis.</div></div>`}
    ${pagi ? '' : `<div class="card"><h3 class="row gap2 mb3">${ic('workspace_premium')} Hasil per パート (sementara)</h3><div class="hs-parts dua">${hsPart('B', '午後', per, L, T)}${hsPart('C', '午後', per, L, T)}</div></div>`}
    <div class="card"><h3 class="mb2">Nilai per 科目 · ${o.sesi}</h3>${hsKam(per, null, L, T)}${hsLegend(L, T)}</div>
    ${o.catatan || ''}
    <div class="hs-aksi">${A.lanjut || ''}${A.bahas || ''}</div>
    ${pagi ? '<p class="small muted center">Boleh istirahat dulu. Hasil 午前 tersimpan dan akan digabung otomatis saat 午後 selesai.</p>' : ''}
    ${A.kembali ? `<div class="hs-aksi">${A.ulang || ''}${A.kembali}</div>` : ''}</div>`;
}
/* Garis: lulus resmi (GARIS_AMAN) dan target aman Goukaku (TARGET_AMAN, bawaan 80) */
function garisNilai() {
  const B = S.boot || {}, br = (S.pub && S.pub.brand) || {};
  return { L: num(B.garis_aman || br.garis_aman) || 60, T: num(B.target_aman || br.target_aman) || 80 };
}
ACT.lanjutSesi = el => { const s = el.dataset.sesi, m = el.dataset.mode === 'ujian' ? 'ujian' : 'latihan'; mulaiPaket(el.dataset.id, m, s, m === 'ujian' ? (LS.get('gp_menit_' + s) || SESI_MENIT[s] || 0) : 0); };
ACT.latihKam = async el => {
  const kam = el.dataset.k;
  try { const soal = await lengkapiKasus(await API.call('m.soal.acak', { kamoku: kam, n: 20 }) || []); if (!soal.length) return toast('Belum ada soal untuk 科目 ini', 'warn'); mulaiLatihanBebas(soal, 'Latihan ' + kam, 'acak'); } catch (e) { toast(e.message, 'err'); }
};
R['m/hasil'] = () => {
  const H = S.hasil; S.ui.title = 'Hasil';
  if (!H) { setTimeout(() => go('m/soal', {}, { replace: true }), 0); return ''; }
  if (H.pending) return `<div class="res-hero"><div class="score" style="font-size:40px">${ic('cloud_upload')}</div><h2 style="color:#fff" class="mt3">Jawaban tersimpan di HP</h2><p class="mt2" style="opacity:.9">Koneksi terputus. Jawabanmu akan dikirim otomatis begitu online — tidak ada yang hilang.</p><button class="btn btn-white mt4" data-act="kirimUlangHasil">Coba kirim sekarang</button></div>`;
  if ((H.sesi === '午前' || H.sesi === '午後') && H.paket_id && S.boot) return hasilSesiMember(H);
  const p = pct(H.skor, H.total), aman = H.garis_aman || (S.boot && S.boot.garis_aman) || 60, lulus = p >= aman;
  const per = H.per_kamoku || {}, nol = Object.keys(per).filter(k => per[k].t && !per[k].b);
  const salahIds = Object.keys(H.jawaban || {}).filter(k => String(H.jawaban[k][0]) !== String(H.jawaban[k][1]));
  return `<div class="res-hero"><div class="tiny" style="letter-spacing:.1em;text-transform:uppercase;opacity:.85">${furi(H.label || 'Hasil')}</div>
    <div class="row mt3" style="justify-content:center;gap:20px"><div><div class="score">${p}<span style="font-size:28px">%</span></div><div class="small" style="opacity:.85">${H.skor} benar dari ${H.total} soal</div></div>${lulus ? stamp('lg') : ''}</div>
    <p class="mt3">${lulus ? `Di atas garis aman ${aman}% — pertahankan! \uD83C\uDF89` : `Garis aman ${aman}%. Ulangi soal yang salah dan baca TRIK JITU-nya ya \uD83D\uDCAA`}</p></div>
    ${nol.length ? `<div class="card row" style="border-left:4px solid var(--c-bad)">${ic('warning', 'fill')}<div class="small"><b>Peringatan nilai 0:</b> <span class="jp">${nol.map(esc).join('、')}</span>. Di ujian asli, nilai 0 di satu 科目 = tidak lulus!</div></div>` : ''}
    <div class="card"><h3 class="mb3">Nilai per 科目</h3>${hbars(per, aman)}</div>
    ${H.pembahasan_boleh === false ? `<div class="card small muted row">${ic('lock_clock')} Pembahasan akan dibuka setelah 模擬試験 ditutup.</div>` : ''}
    <div class="grid g3" style="gap:8px">${H.soal && H.soal.length ? `<button class="btn btn-primary" data-act="lihatBahas">${ic('menu_book')} Lihat pembahasan</button>` : ''}
      ${salahIds.length && H.pembahasan_boleh !== false ? `<button class="btn btn-light" data-act="ulangHasil">${ic('replay')} Ulangi yang salah (${salahIds.length})</button>` : ''}
      <button class="btn btn-ghost" data-go="m/soal">Kembali ke Soal</button></div>`;
};
function hasilSesiMember(H) {
  const B = S.boot, lain = H.sesi === '午前' ? '午後' : '午前', g = garisNilai();
  const mitraH = (B.hasil || []).concat(B.profil.pratinjau ? S.hasilPratinjau || [] : []).filter(h => h.paket_soal_id === H.paket_id && sesiDariPer(h.per_kamoku) === lain).pop();
  const p = (B.paket_soal || []).find(x => x.id === H.paket_id) || {}, js = p.jumlah_sesi || {};
  const salahIds = Object.keys(H.jawaban || {}).filter(k => String(H.jawaban[k][0]) !== String(H.jawaban[k][1]));
  const boleh = H.pembahasan_boleh !== false;
  return hasilSesiHTML({ label: H.label, sesi: H.sesi, per: H.per_kamoku || {}, skor: H.skor, total: H.total, L: g.L, T: g.T, nAwal: num(js['午前']) || 60,
    mitra: mitraH ? { per: mitraH.per_kamoku || {}, skor: mitraH.skor, total: mitraH.total } : null,
    catatan: boleh ? '' : `<div class="card small muted row">${ic('lock_clock')} Pembahasan akan dibuka setelah 模擬試験 ditutup.</div>`,
    fokusBtn: k => `<button class="btn btn-light btn-sm" data-go="m/belajar" data-tab="materi">${ic('menu_book')} Baca materi</button><button class="btn btn-primary btn-sm" data-act="latihKam" data-k="${esc(k)}">Latihan 20 soal 科目 ini</button>`,
    aksi: {
      lanjut: js[lain] || !Object.keys(js).length ? `<button class="btn btn-red" data-act="lanjutSesi" data-id="${esc(H.paket_id)}" data-sesi="${lain}" data-mode="${H.mode === 'ujian' ? 'ujian' : 'latihan'}">${H.sesi === '午前' ? `Lanjut ke 午後 (mulai No. ${(num(js['午前']) || H.total) + 1})` : `Kerjakan 午前 (No. 1–${num(js['午前']) || 60})`} ${ic('arrow_forward')}</button>` : '',
      bahas: boleh && H.soal && H.soal.length ? `<button class="btn btn-light" data-act="lihatBahas">${ic('menu_book')} Lihat pembahasan ${H.sesi}</button>` : '',
      ulang: boleh && salahIds.length ? `<button class="btn btn-light" data-act="ulangHasil">${ic('replay')} Ulangi yang salah (${salahIds.length})</button>` : '',
      kembali: `<button class="btn btn-ghost" data-go="m/soal">Kembali ke Soal</button>` } });
}
function hbars(per, aman) {
  const ks = Object.keys(per); if (!ks.length) return '<div class="small muted">Belum ada data.</div>';
  return `<div class="hbars">${ks.map(k => { const v = pct(per[k].b, per[k].t); return `<div class="r"><span class="jp trunc" title="${esc(k)}">${esc(k)}</span><div class="bar"><i style="width:${v}%;background:${v >= aman ? 'var(--c-ok)' : v === 0 ? 'var(--c-bad)' : 'var(--c-amber)'}"></i><span class="safe" style="left:${aman}%"></span></div><b class="small" style="text-align:right">${v}%</b></div>`; }).join('')}<div class="tiny muted row gap1"><span style="width:2px;height:12px;background:var(--c-red);display:inline-block"></span> garis aman ${aman}%</div></div>`;
}
ACT.lihatBahas = () => { const H = S.hasil; const jaw = {}; Object.keys(H.jawaban || {}).forEach(k => { if (H.jawaban[k][0] !== '') jaw[k] = H.jawaban[k][0]; }); S.quiz = { mode: 'review', label: H.label, jenis: 'Pembahasan', soal: H.soal, idx: 0, jawab: jaw, ragu: {}, cek: {}, terjemah: true }; go('m/kuis'); };
ACT.ulangHasil = async () => {
  const H = S.hasil, ids = Object.keys(H.jawaban || {}).filter(k => String(H.jawaban[k][0]) !== String(H.jawaban[k][1]));
  let soal = (H.soal || []).filter(s => ids.indexOf(s.id) > -1 && s.kunci !== undefined);
  if (soal.length < ids.length) { try { soal = await API.call('m.soal.ids', { ids }); } catch (e) { return toast(e.message, 'err'); } }
  mulaiLatihanBebas(soal, 'Ulangi yang salah', 'ulang_salah');
};
ACT.kirimUlangHasil = () => OB.flush();

/* ---------- Riwayat & analisa nilai ---------- */
R['m/riwayat'] = () => {
  const B = S.boot; S.ui.title = 'Riwayat Nilai';
  const per = {}; B.hasil.forEach(h => Object.keys(h.per_kamoku || {}).forEach(k => { per[k] = per[k] || { b: 0, t: 0 }; per[k].b += num(h.per_kamoku[k].b); per[k].t += num(h.per_kamoku[k].t); }));
  const mogi = B.hasil.filter(h => h.jenis === '模擬試験'), nama = {}; B.paket_soal.forEach(p => nama[p.id] = p.nama);
  return `<div class="tabs"><button class="tab" data-go="m/soal">${ic('quiz')} 13 Paket Soal</button><button class="tab on">${ic('analytics')} Riwayat Nilai</button></div>
    <div class="grid g2" style="align-items:start"><div class="card"><h3 class="mb3">Nilai per 科目 (semua latihan)</h3>${hbars(per, B.garis_aman)}</div>
    <div class="card"><h3>Perkembangan 模擬試験</h3>${lineChart(mogi.map(h => ({ l: fTgl(h.selesai).slice(0, 6), v: pct(h.skor, h.total) })), B.garis_aman)}</div></div>
    <div class="card row-b wrap"><div><h3>Soal yang sering salah</h3><p class="small muted">${B.salah.length} soal masih salah di percobaan terakhir.</p></div><button class="btn btn-primary" data-act="ulangSalah" ${B.salah.length ? '' : 'disabled'}>${ic('replay')} Ulangi soal yang salah</button></div>
    <div class="card"><h3 class="mb3">Riwayat pengerjaan</h3><div class="col gap2">${B.hasil.slice().reverse().map(h => { const v = pct(h.skor, h.total); return `<div class="list-card" style="padding:8px 0;border-bottom:1px solid var(--c-line)"><div class="kbox ${h.jenis === '模擬試験' ? 'red' : ''}" style="font-size:12px">${h.jenis === '模擬試験' ? '模擬' : '練習'}</div><div class="f1"><b class="small jp">${furi(nama[h.paket_soal_id] || (h.paket_soal_id === 'ulang_salah' ? 'Ulangi yang salah' : h.paket_soal_id === 'ulang_tandai' ? 'Ulangi yang ditandai' : h.paket_soal_id === 'acak_sering' ? '★ Latihan soal sering keluar' : 'Latihan acak'))}</b><div class="tiny muted">${fRel(h.selesai)} · ${h.skor}/${h.total}</div></div><b style="color:${v >= B.garis_aman ? 'var(--c-ok)' : 'var(--c-amber)'}">${v}%</b>${String(h.id).charAt(0) !== 'L' ? `<button class="btn-ico sm" data-act="detailHasil" data-id="${esc(h.id)}" aria-label="Detail">${ic('chevron_right')}</button>` : ''}</div>`; }).join('') || '<div class="empty">Belum ada riwayat. Yuk mulai latihan!</div>'}</div></div>`;
};
function lineChart(pts, aman) {
  if (!pts.length) return '<div class="empty small">Belum ada 模擬試験. Kerjakan simulasi pertamamu!</div>';
  const W = 320, H = 150, px = i => 20 + (pts.length === 1 ? (W - 40) / 2 : i * (W - 40) / (pts.length - 1)), py = v => 12 + (100 - v) / 100 * (H - 36);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ',' + py(p.v).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Grafik nilai 模擬試験"><line x1="16" x2="${W - 10}" y1="${py(aman)}" y2="${py(aman)}" stroke="var(--c-red)" stroke-dasharray="4 4" stroke-width="1.5"/><text x="${W - 10}" y="${py(aman) - 4}" text-anchor="end" font-size="9" fill="var(--c-red)">aman ${aman}%</text>
    <path d="${d}" fill="none" stroke="var(--c-primary-2)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${px(i)}" cy="${py(p.v)}" r="4.5" fill="${p.v >= aman ? '#16A34A' : '#F59E0B'}" stroke="#fff" stroke-width="2"/><text x="${px(i)}" y="${py(p.v) - 9}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--c-head)">${p.v}%</text><text x="${px(i)}" y="${H - 4}" text-anchor="middle" font-size="9" fill="var(--c-muted)">${esc(p.l)}</text>`).join('')}</svg>`;
}
ACT.detailHasil = async el => {
  try { const d = await API.call('m.hasil.detail', { id: el.dataset.id }); const p = S.boot.paket_soal.find(x => x.id === (S.boot.hasil.find(h => h.id === el.dataset.id) || {}).paket_soal_id); S.hasil = Object.assign(d, { label: p ? p.nama : 'Hasil latihan', garis_aman: S.boot.garis_aman }); go('m/hasil'); } catch (e) { toast(e.message, 'err'); }
};
/* ============================================================================
 * DASHBOARD ADMIN: ringkasan & grafik, CRUD generik berbasis skema, member,
 * pembayaran, laporan soal, CRM (Hari ini, Kontak, Segmen, Kampanye, Follow-up),
 * export, pengaturan, legal, admin, log, antrean, migrasi.
 * ========================================================================== */
const STATUS = [['aktif', 'Aktif'], ['nonaktif', 'Nonaktif']];
const YN = 'yn';
const F = (k, l, t = 'text', x = {}) => Object.assign({ k, l, t }, x);
const KELOMPOK_OPT = [['terjemahan', 'Materi terjemahan (bahasa bayi)'], ['ilustrasi', 'Belajar dengan ilustrasi bergambar'], ['ringkasan_trik', 'Ringkasan trik jitu (siap unduh)'], ['semua_soal', 'Semua soal (siap unduh)']];
const MODS = {
  hero: { sheet: 'Hero', judul: 'Hero / Gambar Promosi', ico: 'view_carousel', urut: true, cols: [['judul', 'Judul'], ['cta_teks', 'Tombol'], ['urutan', '#'], ['status', 'Status']],
    f: [F('judul', 'Judul', 'furi', { req: 1 }), F('subjudul', 'Subjudul', 'textarea'), F('gambar_url', 'Gambar promosi', 'img', { folder: 'publik' }), F('cta_teks', 'Teks tombol'), F('cta_link', 'Link tombol', 'text', { help: '#coba, #paket, atau https://…' }), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  promo: { sheet: 'Promo', judul: 'Promo Harga', ico: 'local_offer', cols: [['judul', 'Judul'], ['harga_promo', 'Harga', rp], ['berakhir', 'Berakhir', fTgl], ['status', 'Status']],
    f: [F('judul', 'Judul', 'text', { req: 1 }), F('teks', 'Teks', 'textarea'), F('gambar_banner', 'Gambar banner', 'img', { folder: 'publik' }), F('paket_id', 'Paket', 'paket', { req: 1 }), F('harga_promo', 'Harga promo (Rp)', 'num', { req: 1 }), F('link_lynk_promo', 'Link pembayaran promo (WhatsApp)', 'text', { req: 1, help: 'Boleh sama dengan link pembayaran paket' }), F('mulai', 'Mulai', 'dt'), F('berakhir', 'Berakhir', 'dt', { req: 1 }), F('status', 'Status', 'sel', { opt: STATUS })] },
  paket: { sheet: 'Paket', judul: 'Paket & Harga', ico: 'sell', urut: true, cols: [['nama', 'Nama'], ['ujian_ke', 'Ujian'], ['harga', 'Harga', rp], ['label', 'Label'], ['status', 'Status']],
    f: [F('nama', 'Nama paket', 'text', { req: 1 }), F('ujian_ke', 'Angkatan (ujian ke-)', 'angkatan', { req: 1 }), F('deskripsi', 'Deskripsi', 'textarea'), F('isi_paket', 'Isi paket (1 baris = 1 poin)', 'textarea'), F('harga', 'Harga (Rp)', 'num', { req: 1 }), F('harga_coret', 'Harga coret (Rp)', 'num'), F('link_lynk', 'Link pembayaran (WhatsApp)', 'text', { req: 1, help: 'Tombol "Bayar lewat WhatsApp" setelah daftar. Contoh: https://wa.me/62xxxxxxxxxx?text=Halo%20admin' }), F('akses', 'Akses', 'text', { help: 'materi,soal,zoom' }), F('label', 'Label', 'text', { help: 'mis. Terlaris' }), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  pengajar: { sheet: 'ProfilPengajar', judul: 'Profil Pengajar', ico: 'school', urut: true, cols: [['nama', 'Nama'], ['peran', 'Peran'], ['jumlah_murid', 'Murid'], ['jumlah_lulus', 'Lulus'], ['status', 'Status']],
    f: [F('nama', 'Nama', 'text', { req: 1 }), F('foto_url', 'Foto', 'img', { folder: 'publik' }), F('peran', 'Peran'), F('pengalaman', 'Pengalaman', 'textarea'), F('keahlian', 'Keahlian', 'textarea'), F('jumlah_murid', 'Jumlah murid', 'num'), F('jumlah_lulus', 'Jumlah lulus', 'num'), F('pesan_singkat', 'Pesan singkat', 'textarea'), F('tiktok', 'TikTok'), F('instagram', 'Instagram'), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  bukti: { sheet: 'BuktiLulus', judul: 'Bukti Lulus 合格', ico: 'workspace_premium', cols: [['nama_member', 'Nama'], ['ujian_ke', 'Ujian'], ['tanggal', 'Tanggal', fTgl], ['status', 'Status']],
    f: [F('nama_member', 'Nama member', 'text', { req: 1 }), F('ujian_ke', 'Ujian ke-', 'num'), F('foto_url', 'Foto / sertifikat', 'img', { folder: 'publik' }), F('cerita_singkat', 'Cerita singkat', 'textarea'), F('tanggal', 'Tanggal', 'date'), F('status', 'Status', 'sel', { opt: STATUS })] },
  testimoni: { sheet: 'Testimoni', judul: 'Testimoni', ico: 'reviews', cols: [['nama', 'Nama'], ['asal', 'Asal'], ['rating', '★'], ['status', 'Status']],
    f: [F('nama', 'Nama', 'text', { req: 1 }), F('asal', 'Asal / tempat kerja'), F('isi', 'Isi testimoni', 'textarea', { req: 1 }), F('avatar_url', 'Foto', 'img', { folder: 'publik' }), F('rating', 'Rating (1–5)', 'sel', { opt: [5, 4, 3, 2, 1].map(x => [x, '★'.repeat(x)]) }), F('status', 'Status', 'sel', { opt: STATUS })] },
  kurikulum: { sheet: 'Kurikulum', judul: 'Kurikulum', ico: 'menu_book', urut: true, cols: [['kamoku', '科目'], ['judul', 'Judul'], ['urutan', '#']],
    f: [F('kamoku', '科目', 'kamoku', { req: 1 }), F('judul', 'Judul'), F('ringkasan', 'Ringkasan', 'textarea'), F('urutan', 'Urutan', 'num')] },
  faq: { sheet: 'FAQ', judul: 'FAQ', ico: 'help', urut: true, imp: 1, cols: [['pertanyaan', 'Pertanyaan'], ['urutan', '#'], ['status', 'Status']],
    f: [F('pertanyaan', 'Pertanyaan', 'text', { req: 1 }), F('jawaban', 'Jawaban', 'textarea', { req: 1 }), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  alur: { sheet: 'AlurBelajar', judul: 'Alur Belajar', ico: 'route', urut: true, cols: [['langkah_ke', '#'], ['judul', 'Judul'], ['tipe_item', 'Tipe'], ['bobot', 'Bobot'], ['wajib', 'Wajib']], tools: [['alurPratinjau', 'insights', 'Pratinjau target']],
    f: [F('langkah_ke', 'Langkah ke-', 'num', { req: 1 }), F('judul', 'Judul', 'furi', { req: 1 }), F('deskripsi', 'Deskripsi', 'textarea'), F('tipe_item', 'Tipe item', 'sel', { opt: [['materi', 'Materi PDF'], ['gambar', 'Materi gambar'], ['kosakata', 'Kosakata'], ['paket_soal', 'Paket soal'], ['zoom', 'Kelas Zoom']], ubah: 1 }), F('item_id', 'Item yang ditautkan', 'itemAlur', { req: 1 }), F('bobot', 'Bobot (perkiraan lama belajar)', 'num', { help: 'default 1' }), F('wajib', 'Wajib', YN), F('urutan', 'Urutan', 'num')] },
  materi: { sheet: 'Materi', judul: 'Materi & Gambar', ico: 'picture_as_pdf', urut: true, filter: 'kamoku', cols: [['kelompok', 'Tampil di', v => (KELOMPOK_OPT.find(x => x[0] === v) || [0, v || '—'])[1]], ['kamoku', '科目'], ['judul', 'Judul'], ['tipe', 'Tipe'], ['gratis', 'Gratis'], ['status', 'Status']],
    f: [F('kelompok', 'Tampil di (menu)', 'sel', { opt: KELOMPOK_OPT, req: 1, help: 'Pilih bagian member tempat file ini muncul' }), F('kamoku', '科目', 'kamoku', { help: 'Wajib untuk materi terjemahan & ilustrasi. Kosongkan untuk ringkasan trik / semua soal.' }), F('judul', 'Judul', 'furi', { req: 1 }), F('tipe', 'Tipe', 'sel', { opt: [['pdf', 'PDF'], ['gambar', 'Galeri gambar'], ['teks', 'Teks']], ubah: 1 }),
      F('file_id', 'File PDF (privat)', 'pdf', { show: r => (r.tipe || 'pdf') === 'pdf' }), F('daftar_gambar', 'Gambar galeri (privat)', 'imgs', { show: r => r.tipe === 'gambar' }), F('keterangan_gambar', 'Keterangan (1 baris per gambar)', 'textarea', { show: r => r.tipe === 'gambar' }),
      F('isi_teks', 'Isi teks', 'textarea', { show: r => r.tipe === 'teks' }), F('paket_akses', 'Akses paket', 'akses'), F('gratis', 'Gratis (tanpa paket)', YN), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  kosakata: { sheet: 'Kosakata', judul: 'Kosakata', ico: 'style', urut: true, imp: 1, filter: 'kamoku', cols: [['kata_jp', 'Kata', v => furi(v)], ['arti_id', 'Arti'], ['kamoku', '科目'], ['tangen', '単元'], ['penting', '★']],
    f: [F('kamoku', '科目', 'kamoku', { req: 1 }), F('tangen', '単元 (nomor 1–63, untuk dek flash card)', 'num'), F('kata_jp', 'Kata JP (format ｜漢字《かんじ》)', 'furi', { req: 1 }), F('arti_id', 'Arti Indonesia', 'text', { req: 1 }), F('contoh_jp', 'Contoh kalimat JP', 'furi'), F('contoh_id', 'Arti contoh'), F('gambar_url', 'Gambar (opsional)', 'img', { folder: 'publik' }), F('penting', '★ Penting', YN), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  tokoh: { sheet: 'Tokoh', judul: 'Tokoh (人物)', ico: 'person', urut: true, imp: 1, cols: [['nama_jp', 'Tokoh', v => furi(v)], ['id', 'ID (untuk Bank Soal)'], ['negara_id', 'Negara'], ['kunci_id', 'Dikenal dengan'], ['utama', '★'], ['status', 'Status']],
    f: [F('nama_jp', 'Nama JP (｜漢字《かんじ》 bila kanji)', 'furi', { req: 1 }), F('nama_asli', 'Nama asli (huruf latin)'), F('negara_jp', 'Negara (JP)'), F('negara_id', 'Negara (ID)'),
      F('kunci_jp', 'Dikenal dengan (JP)', 'furi', { req: 1 }), F('kunci_id', 'Dikenal dengan (ID)', 'textarea', { rows: 2 }), F('ingat_id', 'Cara ingat (ID)', 'textarea', { rows: 2 }), F('kalimat_jp', 'Kalimat contoh JP (flash card)', 'furi'), F('kalimat_id', 'Arti kalimat contoh'),
      F('utama', '★ Tokoh utama', YN), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  paketsoal: { sheet: 'PaketSoal', judul: 'Paket Soal (13)', ico: 'quiz', urut: true, cols: [['nama', 'Nama', v => furi(v)], ['jenis', 'Jenis'], ['mode', 'Mode'], ['durasi_menit', 'Menit'], ['status', 'Status']],
    f: [F('nama', 'Nama', 'furi', { req: 1 }), F('jenis', 'Jenis', 'sel', { opt: [['過去問', '過去問'], ['練習', '練習'], ['模擬試験', '模擬試験']] }), F('ujian_ke', 'Ujian ke- (過去問)', 'num'), F('deskripsi', 'Deskripsi', 'textarea'), F('jumlah_soal', 'Jumlah soal', 'num'),
      F('mode', 'Mode', 'sel', { opt: [['latihan', 'Latihan'], ['ujian_bertimer', 'Ujian bertimer']] }), F('durasi_menit', 'Durasi (menit)', 'num'), F('paket_akses', 'Akses paket', 'akses'), F('buka', 'Buka (opsional)', 'dt'), F('tutup', 'Tutup (opsional)', 'dt'),
      F('tampilkan_pembahasan', 'Tampilkan pembahasan', 'sel', { opt: [['langsung', 'Langsung'], ['setelah_selesai', 'Setelah selesai'], ['setelah_tutup', 'Setelah ditutup']] }), F('urutan', 'Urutan', 'num'), F('status', 'Status', 'sel', { opt: STATUS })] },
  banksoal: { sheet: 'BankSoal', judul: 'Bank Soal', ico: 'library_books', imp: 1, filter: 'paket_soal_id', tools: [['tplBank', 'description', 'Template CSV']], cols: [['nomor', 'No'], ['sesi', 'Sesi'], ['kamoku', '科目'], ['soal_jp', 'Soal', v => esc(plainJP(v).slice(0, 60)) + '…'], ['kunci', 'Kunci'], ['gratis', 'Gratis']],
    f: [F('paket_soal_id', 'Paket soal', 'paketSoal', { req: 1 }), F('sesi', 'Sesi', 'sel', { opt: [['午前', '午前'], ['午後', '午後']] }), F('bagian', 'Bagian', 'sel', { opt: [['A', 'A'], ['B', 'B'], ['C', 'C']] }), F('nomor', 'Nomor', 'num', { req: 1 }), F('kamoku', '科目', 'kamoku', { req: 1 }),
      F('soal_jp', 'Soal JP (｜漢字《かんじ》)', 'furi', { req: 1, full: 1 }), F('soal_id', 'Terjemahan soal', 'textarea'), F('gambar_url', 'Gambar soal', 'img', { folder: 'soal' }),
      ...[1, 2, 3, 4, 5].map(i => [F('pilihan_' + i, 'Pilihan ' + i + ' (JP)', 'furi', { rows: 2 }), F('pilihan_' + i + '_id', 'Pilihan ' + i + ' (ID)')]).flat(),
      F('kunci', 'Kunci jawaban', 'sel', { opt: [1, 2, 3, 4, 5].map(x => [x, x]), req: 1 }), F('analisa', 'Analisa ○× (1 baris per pilihan: no|○/×|teks JP|teks ID)', 'textarea', { rows: 6 }),
      F('trik_kata_kunci', 'TRIK 1 · KATA KUNCI (JP)', 'textarea', { rows: 2 }), F('trik_kata_kunci_id', 'TRIK 1 · KATA KUNCI (ID)', 'textarea', { rows: 2 }), F('trik_rumus_cepat', 'TRIK 2 · RUMUS CEPAT (JP)', 'textarea', { rows: 2 }), F('trik_rumus_cepat_id', 'TRIK 2 · RUMUS CEPAT (ID)', 'textarea', { rows: 2 }), F('trik_jembatan_ingatan', 'TRIK 3 · JEMBATAN INGATAN (JP)', 'textarea', { rows: 2 }), F('trik_jembatan_ingatan_id', 'TRIK 3 · JEMBATAN INGATAN (ID)', 'textarea', { rows: 2 }), F('trik_awas_jebakan', 'TRIK 4 · AWAS JEBAKAN (JP)', 'textarea', { rows: 2 }), F('trik_awas_jebakan_id', 'TRIK 4 · AWAS JEBAKAN (ID)', 'textarea', { rows: 2 }),
      F('tokoh', '👤 TOKOH KUNCI (id tokoh dipisah koma; * = jawaban benar, mis. nirje*,bank-mikkelsen)', 'text'), F('kosakata', 'Kosakata penting (漢字（かな）=arti; …)', 'textarea', { rows: 2 }), F('gratis', 'Soal gratis (Coba Gratis)', YN), F('status', 'Status', 'sel', { opt: STATUS })] },
  zoom: { sheet: 'KelasZoom', judul: 'Kelas Zoom', ico: 'videocam', cols: [['judul', 'Judul'], ['mulai', 'Mulai', fWaktu], ['rekaman_youtube_id', 'Rekaman', v => v ? '✓' : '–'], ['status', 'Status']],
    f: [F('judul', 'Judul', 'text', { req: 1 }), F('kamoku', '科目', 'kamoku'), F('pengajar', 'Pengajar'), F('mulai', 'Mulai', 'dt', { req: 1 }), F('durasi_menit', 'Durasi (menit)', 'num'), F('link_zoom', 'Link Zoom', 'text', { req: 1 }), F('meeting_id', 'Meeting ID'), F('passcode', 'Passcode'), F('paket_akses', 'Akses paket', 'akses'),
      F('rekaman_youtube_id', 'ID rekaman YouTube (unlisted)', 'text', { help: 'Bagian setelah watch?v=' }), F('materi_terkait_id', 'Materi terkait', 'materiSel'), F('status', 'Status', 'sel', { opt: [['akan_datang', 'Akan datang'], ['selesai', 'Selesai']] })] },
  pengumuman: { sheet: 'Pengumuman', judul: 'Pengumuman & Blast', ico: 'campaign', cols: [['judul', 'Judul'], ['target', 'Target'], ['sematkan', 'Pin'], ['kirim_wa', 'WA'], ['status', 'Status']], rowAct: [['blastPeng', 'send', 'Blast WA']],
    f: [F('judul', 'Judul', 'text', { req: 1 }), F('isi', 'Isi', 'textarea', { req: 1 }), F('gambar_url', 'Gambar', 'img', { folder: 'publik' }), F('target', 'Target', 'target'), F('sematkan', 'Sematkan di beranda', YN), F('kirim_wa', 'Kirim juga ke WhatsApp', YN), F('tampil_mulai', 'Tampil mulai', 'dt'), F('tampil_sampai', 'Tampil sampai', 'dt'), F('status', 'Status', 'sel', { opt: STATUS })] },
  leads: { sheet: 'Leads', judul: 'Leads', ico: 'person_search', filter: 'sumber', noAdd: 1, cols: [['waktu', 'Waktu', fRel], ['nama', 'Nama'], ['no_wa', 'WA'], ['sumber', 'Sumber'], ['skor_coba_gratis', 'Skor'], ['status_followup', 'Follow-up']], rowAct: [['chatWA', 'chat', 'Chat WA']],
    f: [F('nama', 'Nama'), F('no_wa', 'No WA'), F('email', 'Email'), F('status_followup', 'Status follow-up', 'sel', { opt: [['baru', 'Baru'], ['dihubungi', 'Dihubungi'], ['tertarik', 'Tertarik'], ['daftar', 'Daftar'], ['menunggu_bayar', 'Menunggu bayar'], ['tidak_tertarik', 'Tidak tertarik']] }), F('catatan', 'Catatan', 'textarea')] },
  followup: { sheet: 'FollowUpOtomatis', judul: 'Follow-up Otomatis', ico: 'autorenew', cols: [['nama', 'Nama'], ['pemicu', 'Pemicu'], ['jeda_hari', 'Jeda (hari)'], ['aktif', 'Aktif']],
    f: [F('nama', 'Nama aturan', 'text', { req: 1 }), F('pemicu', 'Pemicu', 'sel', { opt: [['coba_gratis_belum_daftar', 'Coba gratis, belum daftar'], ['daftar_belum_bayar', 'Daftar, belum bayar'], ['member_tidak_aktif_7_hari', 'Member tidak aktif'], ['masa_aktif_berakhir', 'Masa aktif berakhir / survei']] }), F('jeda_hari', 'Jeda (hari)', 'num', { req: 1 }),
      F('template', 'Template pesan', 'textarea', { help: 'Variabel: {nama} {skor} {paket} {link_promo} {sisa_hari}' }), F('berhenti_bila', 'Berhenti bila', 'text', { help: 'bayar,opt_out,dibalas' }), F('aktif', 'Aktif', YN)] },
  kampanye: { sheet: 'Kampanye', judul: 'Kampanye Blast WA', ico: 'forward_to_inbox', cols: [['nama', 'Nama'], ['status', 'Status'], ['jumlah_target', 'Target'], ['terkirim', 'Terkirim'], ['dilewati_opt_out', 'Dilewati'], ['dibalas', 'Dibalas']], rowAct: [['pratinjauKamp', 'visibility', 'Pratinjau'], ['kirimKamp', 'send', 'Kirim']],
    f: [F('nama', 'Nama kampanye', 'text', { req: 1 }), F('segmen_id', 'Segmen', 'segmen', { req: 1 }), F('template', 'Template pesan', 'textarea', { req: 1, rows: 6, help: 'Variabel: {nama} {skor} {paket} {link_promo} {sisa_hari}. Kalimat "Balas STOP…" ditambahkan otomatis.' }), F('jadwal_kirim', 'Jadwal kirim (kosong = kirim manual)', 'dt')] },
  legal: { sheet: 'HalamanLegal', judul: 'Halaman Legal', ico: 'gavel', su: 1, cols: [['id', 'ID'], ['judul', 'Judul'], ['versi', 'Versi'], ['diperbarui', 'Diperbarui', fTgl]],
    f: [F('id', 'ID', 'sel', { opt: [['syarat', 'syarat'], ['privasi', 'privasi'], ['refund', 'refund']] }), F('judul', 'Judul', 'text', { req: 1 }), F('isi', 'Isi (**tebal**, baris baru)', 'textarea', { rows: 14 }), F('versi', 'Versi', 'text', { help: 'Naikkan versi S&K agar member menyetujui ulang' })] },
  jadwal: { sheet: 'JadwalUjian', judul: 'Jadwal Ujian / Angkatan', ico: 'event', su: 1, cols: [['ujian_ke', 'Ujian'], ['nama_angkatan', 'Nama'], ['tanggal_ujian', 'Tanggal', fTgl], ['status', 'Status']],
    f: [F('ujian_ke', 'Ujian ke-', 'num', { req: 1 }), F('nama_angkatan', 'Nama angkatan', 'text', { req: 1 }), F('tanggal_ujian', 'Tanggal ujian', 'date'), F('tampil_di_depan', 'Tampil di halaman depan', YN), F('status', 'Status', 'sel', { opt: [['buka', 'Buka'], ['berjalan', 'Berjalan'], ['selesai', 'Selesai']] })] },
  pengguna: { sheet: 'Pengguna', judul: 'Akun Admin', ico: 'admin_panel_settings', su: 1, key: 'email', cols: [['email', 'Email'], ['nama', 'Nama'], ['role', 'Peran'], ['status', 'Status']],
    f: [F('email', 'Email', 'text', { req: 1 }), F('nama', 'Nama', 'text', { req: 1 }), F('role', 'Peran', 'sel', { opt: [['admin', 'Admin'], ['superadmin', 'Superadmin']] }), F('status', 'Status', 'sel', { opt: STATUS }), F('_sandi', 'Sandi (isi untuk akun baru / reset)', 'pass')] }
};
const ANAV = [
  ['Utama', [['ringkasan', 'dashboard', 'Ringkasan'], ['hariini', 'today', 'Hari ini', 'hari_ini']]],
  ['CRM', [['kontak', 'contacts', 'Kontak'], ['segmen', 'filter_alt', 'Segmen'], ['kampanye', 'forward_to_inbox', 'Kampanye'], ['followup', 'autorenew', 'Follow-up otomatis'], ['leads', 'person_search', 'Leads']]],
  ['Halaman Depan', [['hero', 'view_carousel', 'Hero'], ['promo', 'local_offer', 'Promo'], ['paket', 'sell', 'Paket'], ['pengajar', 'school', 'Profil Pengajar'], ['bukti', 'workspace_premium', 'Bukti Lulus'], ['testimoni', 'reviews', 'Testimoni'], ['kurikulum', 'menu_book', 'Kurikulum'], ['faq', 'help', 'FAQ']]],
  ['Belajar', [['alur', 'route', 'Alur Belajar'], ['materi', 'picture_as_pdf', 'Materi & Gambar'], ['kosakata', 'style', 'Kosakata'], ['tokoh', 'person', 'Tokoh (人物)'], ['paketsoal', 'quiz', 'Paket Soal'], ['banksoal', 'library_books', 'Bank Soal'], ['zoom', 'videocam', 'Kelas Zoom']]],
  ['Operasional', [['pengumuman', 'campaign', 'Pengumuman'], ['laporan', 'flag', 'Laporan Soal', 'laporan'], ['member', 'group', 'Member'], ['pembayaran', 'payments', 'Pembayaran', 'bayar'], ['export', 'download', 'Export'], ['antrean', 'outbox', 'Antrean Notif']]],
  ['Superadmin', [['pengaturan', 'settings', 'Pengaturan'], ['legal', 'gavel', 'Halaman Legal'], ['jadwal', 'event', 'Jadwal Ujian'], ['pengguna', 'admin_panel_settings', 'Akun Admin'], ['log', 'history', 'Log Aktivitas'], ['migrasi', 'move_up', 'Migrasi Data']], 'su']
];
const isSU = () => S.auth && S.auth.role === 'superadmin';

function shellAdmin(route, body) {
  const key = route.slice(2), A = S.adm, badge = (A && A.badge) || {};
  const nav = ANAV.filter(g => !g[2] || isSU()).map(g => `<div class="grp">${g[0]}</div>${g[1].map(n => `<button class="${key === n[0] ? 'on' : ''}" data-go="a/${n[0]}" data-act="tutupDrawer">${ic(n[1])}<span>${n[2]}</span>${n[3] && badge[n[3]] ? `<span class="cnt">${badge[n[3]]}</span>` : ''}</button>`).join('')}`).join('');
  const item = ANAV.map(g => g[1]).flat().find(n => n[0] === key);
  return `<div class="app"><aside class="side"><div>${logo()}<nav>${nav}</nav></div><div class="col gap2 mt4">
    <button class="sbtn" data-act="pratinjauMember">${ic('preview')}<span>Pratinjau area member</span></button><button class="sbtn" style="color:var(--c-bad)" data-act="keluar">${ic('logout')}<span>Keluar</span></button></div></aside>
  <header class="topbar"><div class="topbar-in"><button class="btn-ico only-m" data-act="menuAdmin" aria-label="Menu">${ic('menu')}</button>
    <h1 class="tt f1 trunc">${esc(item ? item[2] : 'Dashboard')}</h1><span class="chip pale only-d">${esc(S.auth.role)}</span>
    <button class="btn-ico" data-act="segarkan" aria-label="Muat ulang data">${ic('refresh')}</button><button class="btn-ico" data-act="tema" aria-label="Tema">${ic(document.documentElement.dataset.theme === 'dark' ? 'light_mode' : 'dark_mode')}</button>
    <div class="av" title="${esc(S.auth.email)}">${esc((S.auth.nama || 'A')[0])}</div></div></header>
  <main class="main" style="padding-bottom:40px"><div class="main-in fadein">${body}</div></main></div>`;
}
ACT.menuAdmin = () => {
  const d = document.createElement('div'); d.className = 'ovl'; d.id = 'drw'; d.style.alignItems = 'stretch';
  d.innerHTML = `<div class="drawer side" style="display:flex;position:fixed;left:0;right:auto;top:0;bottom:0;border-radius:0;width:280px;overflow:auto;padding:16px">${$('.side').innerHTML}</div>`;
  d.addEventListener('click', e => { if (e.target === d) d.remove(); }); $('#layer').appendChild(d);
  $$('#drw nav button').forEach(b => { b.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;border:0;background:none;width:100%;text-align:left;min-height:44px;border-radius:10px;color:var(--c-muted);font-weight:600'; if (b.classList.contains('on')) { b.style.background = 'var(--c-primary)'; b.style.color = '#fff'; } });
  $$('#drw .grp').forEach(g => g.style.cssText = 'font-size:10.5px;font-weight:800;color:var(--c-outline);text-transform:uppercase;letter-spacing:.08em;margin:12px 12px 2px');
};
/* Pratinjau area member: tampil seketika dari data pratinjau terakhir di HP, lalu diperbarui di latar */
ACT.pratinjauMember = async () => {
  const c = LS.get('gp_boot_pratinjau'); S.boot = null;
  if (c && c.profil) { terapkanBoot(c); go('m/beranda'); muatBoot(true); return; }
  toast('Membuka area member (pratinjau)…', 'info'); await muatBoot(); go('m/beranda');
};
/* Ambil lebih dulu saat kursor/jari menyentuh tombol pratinjau */
['pointerdown', 'mouseover'].forEach(ev => document.addEventListener(ev, e => {
  const b = e.target && e.target.closest && e.target.closest('[data-act="pratinjauMember"]');
  if (!b || !S.auth || S.auth.role === 'member' || ACT._pratinjauNiat) return;
  ACT._pratinjauNiat = 1;
  API.call('m.bootstrap', {}, { silent: true }).then(d => { if (d && d.profil && d.profil.pratinjau) LS.set('gp_boot_pratinjau', d); }).catch(() => { }).finally(() => { setTimeout(() => { ACT._pratinjauNiat = 0; }, 60000); });
}, { passive: true }));
ACT.segarkan = () => { const k = S.route.slice(2), m = MODS[k]; if (m) delete S.ad[m.sheet]; S.ad['__' + k] = undefined; muatAdmin(); render(false); };

async function muatAdmin() {
  try { const d = await API.call('a.bootstrap', {}, { silent: !!S.adm }); S.adm = d; LS.set('gp_adm', d); if (S.route.startsWith('a/')) render(false); }
  catch (e) { if (!S.adm) toast(e.message, 'err'); }
}
/* Muat data sheet admin (SWR: tampil dari cache, perbarui di latar) */
function adData(sheet, action = 'a.list', payload = null, key = sheet) {
  if (S.ad[key] === undefined) {
    const c = LS.get('gp_ad_' + key); if (c) S.ad[key] = c;
    const route = S.route;
    if (!S.ad['_l_' + key]) {
      S.ad['_l_' + key] = 1;
      API.call(action, payload || { sheet }, { silent: !!c }).then(rows => { S.ad[key] = rows; try { LS.set('gp_ad_' + key, rows); } catch (e) { } if (S.route === route) render(false); })
        .catch(e => { toast(e.message, 'err'); if (!S.ad[key]) S.ad[key] = []; render(false); }).finally(() => { delete S.ad['_l_' + key]; });
    }
  }
  return S.ad[key];
}
const skelTbl = () => `<div class="sk" style="height:44px"></div><div class="sk" style="height:320px"></div>`;
function simpanAd(key) { try { LS.set('gp_ad_' + key, S.ad[key]); } catch (e) { } }

/* ---------- CRUD generik ---------- */
Object.keys(MODS).forEach(k => { R['a/' + k] = () => crudView(k); });
function crudView(key) {
  const M = MODS[key], rows = adData(M.sheet); S.ui.title = M.judul;
  if (M.su && !isSU()) return '<div class="card empty">Khusus Superadmin.</div>';
  if (!rows) return skelTbl();
  const q = (S.ui['q_' + key] || '').toLowerCase(), fv = S.ui['f_' + key] || '', lim = S.ui['lim_' + key] || 100, kunci = M.key || 'id';
  let list = rows.filter(r => (!q || JSON.stringify(r).toLowerCase().indexOf(q) > -1) && (!fv || String(r[M.filter]) === fv));
  if (M.urut) list = list.slice().sort((a, b) => num(a.urutan || a.langkah_ke) - num(b.urutan || b.langkah_ke));
  if (M.sheet === 'Leads' || M.sheet === 'Kampanye') list = list.slice().reverse();
  const fopts = M.filter ? [...new Set([...(M.filter === 'paket_soal_id' && S.adm ? S.adm.paket_soal.map(p => p.id) : []), ...rows.map(r => r[M.filter]).filter(Boolean)])] : [];
  const fLabel = v => M.filter === 'paket_soal_id' ? ((S.adm && S.adm.paket_soal.find(p => p.id === v)) || { nama: v }).nama : v;
  return `<div class="row-b wrap gap2"><div class="row wrap gap2 f1"><div class="search" style="min-width:220px;flex:1;max-width:360px">${ic('search')}<input class="inp" id="qAd" data-k="${key}" placeholder="Cari…" value="${esc(S.ui['q_' + key] || '')}"></div>
      ${M.filter ? `<select class="inp" style="max-width:260px;border-radius:999px" id="fAd" data-k="${key}"><option value="">Semua ${esc(M.filter === 'paket_soal_id' ? 'paket' : M.filter)}</option>${fopts.map(v => `<option value="${esc(v)}" ${v === fv ? 'selected' : ''}>${furi(fLabel(v))}</option>`).join('')}</select>` : ''}</div>
    <div class="row wrap gap2">${(M.tools || []).map(t => `<button class="btn btn-light btn-sm" data-act="${t[0]}">${ic(t[1])} ${t[2]}</button>`).join('')}
      ${M.imp ? `<label class="btn btn-light btn-sm">${ic('upload_file')} Import CSV<input type="file" accept=".csv,text/csv,.tsv" hidden data-imp="${key}"></label>` : ''}
      <button class="btn btn-light btn-sm" data-act="csvAd" data-k="${key}">${ic('download')} CSV</button>
      ${M.noAdd ? '' : `<button class="btn btn-primary btn-sm" data-act="editAd" data-k="${key}">${ic('add')} Tambah</button>`}</div></div>
  <div class="tiny muted">${list.length} data${list.length > lim ? ' · menampilkan ' + lim : ''}</div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr>${M.cols.map(c => `<th>${esc(c[1])}</th>`).join('')}<th></th></tr></thead><tbody>
    ${list.slice(0, lim).map(r => `<tr>${M.cols.map(c => `<td>${c[2] ? c[2](r[c[0]], r) : c[0] === 'status' || c[0] === 'aktif' ? stChip(r[c[0]]) : esc(r[c[0]])}</td>`).join('')}
      <td class="act">${(M.rowAct || []).map(a => `<button class="btn-ico sm" data-act="${a[0]}" data-k="${key}" data-id="${esc(r[kunci])}" title="${a[2]}" aria-label="${a[2]}">${ic(a[1])}</button>`).join('')}
      ${M.urut ? `<button class="btn-ico sm" data-act="geserAd" data-k="${key}" data-id="${esc(r[kunci])}" data-d="-1" aria-label="Naik">${ic('arrow_upward')}</button><button class="btn-ico sm" data-act="geserAd" data-k="${key}" data-id="${esc(r[kunci])}" data-d="1" aria-label="Turun">${ic('arrow_downward')}</button>` : ''}
      <button class="btn-ico sm" data-act="editAd" data-k="${key}" data-id="${esc(r[kunci])}" aria-label="Ubah">${ic('edit')}</button><button class="btn-ico sm" style="color:var(--c-bad)" data-act="hapusAd" data-k="${key}" data-id="${esc(r[kunci])}" aria-label="Hapus">${ic('delete')}</button></td></tr>`).join('') || `<tr><td colspan="${M.cols.length + 1}" class="empty">Belum ada data.</td></tr>`}
  </tbody></table></div>${list.length > lim ? `<button class="btn btn-light" data-act="lebihAd" data-k="${key}">Tampilkan lebih banyak</button>` : ''}`;
}
const stChip = v => { const s = String(v || ''); const c = /^(aktif|ya|berhasil|selesai|diperbaiki|terkirim|buka|member_aktif)/.test(s) ? 'ok' : /^(nonaktif|tidak|gagal|ditolak|dibatalkan|berakhir)/.test(s) ? 'red' : /^(baru|perlu|menunggu|antri|draf|terjadwal|berjalan|akan)/.test(s) ? 'amber' : 'ghost'; return s ? `<span class="chip ${c}">${esc(s)}</span>` : '<span class="muted">–</span>'; };
document.addEventListener('input', debounce(e => {
  if (e.target.id === 'qAd') { S.ui['q_' + e.target.dataset.k] = e.target.value; const p = e.target.selectionStart; render(false); const n = $('#qAd'); if (n) { n.focus(); n.setSelectionRange(p, p); } }
}, 250));
document.addEventListener('change', e => {
  if (e.target.id === 'fAd') { S.ui['f_' + e.target.dataset.k] = e.target.value; render(false); }
  if (e.target.dataset && e.target.dataset.imp) importCSV(e.target);
});
ACT.lebihAd = el => { S.ui['lim_' + el.dataset.k] = (S.ui['lim_' + el.dataset.k] || 100) + 200; render(false); };
ACT.csvAd = el => { const M = MODS[el.dataset.k]; unduhCSV(M.sheet + '-' + new Date().toISOString().slice(0, 10), S.ad[M.sheet] || []); };

/* Form edit generik */
function fieldHTML(f, r) {
  const v = r[f.k] === undefined || r[f.k] === null ? '' : r[f.k], id = 'f_' + f.k, A = S.adm || {};
  if (f.show && !f.show(r)) return `<div data-fw="${f.k}" class="hide"></div>`;
  const lab = `<label for="${id}">${esc(f.l)}${f.req ? ' <span style="color:var(--c-bad)">*</span>' : ''}</label>`, help = f.help ? `<span class="hint">${esc(f.help)}</span>` : '';
  const sel = (opts, extra = '') => `<select id="${id}" class="inp" name="${f.k}" ${f.req ? 'required' : ''} ${f.ubah ? 'data-ubah="1"' : ''} ${extra}><option value="">— pilih —</option>${opts.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
  let inp;
  switch (f.t) {
    case 'textarea': inp = `<textarea id="${id}" class="inp" name="${f.k}" rows="${f.rows || 4}" ${f.req ? 'required' : ''}>${esc(v)}</textarea>`; break;
    case 'furi': inp = `<textarea id="${id}" class="inp jp" name="${f.k}" rows="${f.rows || 2}" ${f.req ? 'required' : ''} data-furi="1">${esc(v)}</textarea><div class="jp small" data-prev="${f.k}" style="line-height:2.2;background:var(--c-s1);border-radius:8px;padding:4px 10px;min-height:20px">${furi(v)}</div>`; break;
    case 'num': inp = `<input id="${id}" class="inp" type="number" step="any" name="${f.k}" value="${esc(v)}" ${f.req ? 'required' : ''}>`; break;
    case 'date': inp = `<input id="${id}" class="inp" type="date" name="${f.k}" value="${esc(String(v).slice(0, 10))}">`; break;
    case 'dt': inp = `<input id="${id}" class="inp" type="datetime-local" name="${f.k}" value="${esc(toLocalInput(v))}" data-dt="1">`; break;
    case 'pass': inp = `<input id="${id}" class="inp" type="password" name="${f.k}" autocomplete="new-password" minlength="8">`; break;
    case 'sel': inp = sel(f.opt); break;
    case YN: inp = `<label class="chk"><input type="checkbox" name="${f.k}" ${ya(v) ? 'checked' : ''}><span>Ya</span></label>`; break;
    case 'kamoku': inp = sel((A.kamoku || []).map(k => [k, k])); break;
    case 'paket': inp = sel((A.paket || []).map(p => [p.id, p.nama])); break;
    case 'paketSoal': inp = sel((A.paket_soal || []).map(p => [p.id, plainJP(p.nama)])); break;
    case 'materiSel': inp = sel((A.materi || []).map(p => [p.id, plainJP(p.judul)])); break;
    case 'segmen': inp = sel((A.segmen || []).map(p => [p.id, p.nama])); break;
    case 'angkatan': inp = sel((A.jadwal || []).map(j => [j.ujian_ke, j.nama_angkatan])); break;
    case 'target': inp = sel([['semua', 'Semua member aktif']].concat((A.jadwal || []).map(j => ['angkatan:' + j.ujian_ke, 'Angkatan ' + j.nama_angkatan])).concat((A.paket || []).map(p => ['paket:' + p.id, 'Paket ' + p.nama]))); break;
    case 'itemAlur': {
      const t = r.tipe_item, o = t === 'materi' || t === 'gambar' ? (A.materi || []).filter(m => t === 'gambar' ? m.tipe === 'gambar' : m.tipe !== 'gambar').map(m => [m.id, plainJP(m.judul)]) : t === 'paket_soal' ? (A.paket_soal || []).map(p => [p.id, plainJP(p.nama)]) : t === 'zoom' ? (A.zoom || []).map(z => [z.id, z.judul]) : t === 'kosakata' ? [['semua', 'Semua kosakata']].concat((A.kamoku || []).map(k => [k, k])) : [];
      inp = sel(o); break;
    }
    case 'akses': {
      const cur = String(v || 'semua').split(',').map(x => x.trim());
      inp = `<div class="row wrap gap2" data-multi="${f.k}"><label class="chk"><input type="checkbox" value="semua" ${cur.indexOf('semua') > -1 || !v ? 'checked' : ''}><span>Semua paket</span></label>${(A.paket || []).map(p => `<label class="chk"><input type="checkbox" value="${esc(p.id)}" ${cur.indexOf(p.id) > -1 ? 'checked' : ''}><span>${esc(p.nama)}</span></label>`).join('')}</div>`; break;
    }
    case 'img': inp = `<div class="row gap2"><input id="${id}" class="inp f1" name="${f.k}" value="${esc(v)}" placeholder="URL gambar atau unggah"><label class="btn btn-light btn-sm">${ic('upload')} Unggah<input type="file" accept="image/*" hidden data-up="${f.k}" data-folder="${f.folder || 'publik'}"></label></div>${v ? `<img src="${esc(v)}" alt="" style="max-height:90px;border-radius:8px;margin-top:6px" data-pv="${f.k}">` : `<img alt="" style="max-height:90px;border-radius:8px;margin-top:6px" class="hide" data-pv="${f.k}">`}`; break;
    case 'pdf': inp = `<div class="row gap2"><input id="${id}" class="inp f1" name="${f.k}" value="${esc(v)}" placeholder="File ID Drive (otomatis setelah unggah)"><label class="btn btn-light btn-sm">${ic('upload')} Unggah PDF<input type="file" accept="application/pdf" hidden data-up="${f.k}" data-folder="materi"></label></div>`; break;
    case 'imgs': inp = `<textarea id="${id}" class="inp" name="${f.k}" rows="2" placeholder="File ID dipisah koma">${esc(v)}</textarea><label class="btn btn-light btn-sm mt1" style="align-self:flex-start">${ic('add_photo_alternate')} Tambah gambar<input type="file" accept="image/*" multiple hidden data-up="${f.k}" data-folder="gambar" data-multi-up="1"></label>`; break;
    default: inp = `<input id="${id}" class="inp" name="${f.k}" value="${esc(v)}" ${f.req ? 'required' : ''}>`;
  }
  return `<div class="fld ${f.full ? 'full' : ''}" data-fw="${f.k}">${lab}${inp}${help}</div>`;
}
ACT.editAd = el => {
  const key = el.dataset.k, M = MODS[key], kunci = M.key || 'id', rows = S.ad[M.sheet] || [];
  const r = el.dataset.id ? Object.assign({}, rows.find(x => String(x[kunci]) === String(el.dataset.id)) || {}) : {};
  if (!el.dataset.id && M.urut) r.urutan = rows.length + 1;
  if (!el.dataset.id && M.sheet === 'AlurBelajar') r.langkah_ke = rows.length + 1;
  S.ui.editRow = r; S.ui.editKey = key;
  modal(`<form data-form="simpanAd" class="grid g2" style="gap:0 14px" novalidate>${M.f.map(f => fieldHTML(f, r)).join('')}
    <div class="row mt3" style="grid-column:1/-1;justify-content:flex-end"><button type="button" class="btn btn-light" data-act="closeModal">Batal</button><button class="btn btn-primary" type="submit">${ic('save')} Simpan</button></div></form>`, { title: (el.dataset.id ? 'Ubah ' : 'Tambah ') + M.judul, wide: M.f.length > 8 });
  $$('#ovl .fld.full').forEach(x => x.style.gridColumn = '1/-1'); $$('#ovl textarea').forEach(x => { if (x.rows > 3) x.closest('.fld').style.gridColumn = '1/-1'; });
};
/* Live preview furigana + ubah tipe → render ulang field dependen */
document.addEventListener('input', e => { const t = e.target; if (t.dataset && t.dataset.furi) { const p = $(`[data-prev="${t.name}"]`); if (p) p.innerHTML = furi(t.value); } });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset && t.dataset.ubah && S.ui.editKey) {
    const M = MODS[S.ui.editKey], f = $('#ovl form'); if (!f) return;
    const r = Object.assign({}, S.ui.editRow); new FormData(f).forEach((v, k) => r[k] = v); S.ui.editRow = r;
    M.f.forEach(fd => { if (fd.show || fd.t === 'itemAlur') { const w = $(`[data-fw="${fd.k}"]`, f); if (w) { w.outerHTML = fieldHTML(fd, r); } } });
  }
  if (t.dataset && t.dataset.up) {
    const files = Array.from(t.files || []); if (!files.length) return;
    const lbl = t.closest('label'); lbl.classList.add('loading');
    try {
      for (const file of files) {
        let up;
        if (file.type === 'application/pdf') { if (file.size > 20 * 1024 * 1024) throw new Error('PDF maksimal 20 MB. Pecah per bab.'); up = { b64: await fileB64(file), mime: file.type }; }
        else up = await kompresGambar(file);
        const r = await API.call('a.upload', { nama: file.name, mime: up.mime, b64: up.b64, folder: t.dataset.folder }, { timeout: 120000 });
        const ruang = $('#ovl') || document; // di dalam modal, atau di halaman Pengaturan
        const inp = $(`[name="${t.dataset.up}"]`, ruang);
        if (t.dataset.multiUp) inp.value = (inp.value ? inp.value.replace(/,\s*$/, '') + ',' : '') + r.id;
        else inp.value = r.url || r.id;
        const pv = $(`[data-pv="${t.dataset.up}"]`, ruang); if (pv && r.url) { pv.src = 'data:' + up.mime + ';base64,' + up.b64; pv.classList.remove('hide'); }
      }
      toast('Unggahan berhasil ✓');
    } catch (err) { toast(err.message, 'err'); } finally { lbl.classList.remove('loading'); t.value = ''; }
  }
});
FORM.simpanAd = (f, d) => {
  const key = S.ui.editKey, M = MODS[key], kunci = M.key || 'id', lama = S.ui.editRow || {};
  for (const fd of M.f) { if (fd.req && (!fd.show || fd.show(Object.assign({}, lama, d))) && (d[fd.k] === undefined || String(d[fd.k]).trim() === '')) return errField(f, fd.k, fd.l + ' wajib diisi'); }
  const row = Object.assign({}, lama);
  M.f.forEach(fd => {
    if (fd.t === 'pass') return;
    let v = d[fd.k];
    if (fd.t === YN) v = v ? 'ya' : '';
    if (fd.t === 'dt' && v) v = new Date(v).toISOString();
    if (fd.t === 'akses') v = !v || String(v).split(',').indexOf('semua') > -1 ? 'semua' : v;
    if (v !== undefined) row[fd.k] = v;
  });
  const sandi = d._sandi;
  const rows = S.ad[M.sheet] || (S.ad[M.sheet] = []), idx = lama[kunci] ? rows.findIndex(x => String(x[kunci]) === String(lama[kunci])) : -1, backup = rows.slice();
  const tmp = Object.assign({}, row); if (!tmp[kunci]) tmp[kunci] = 'baru-' + uid();
  if (idx > -1) rows[idx] = tmp; else rows.push(tmp);
  closeModal(); render(false);
  API.call('a.save', { sheet: M.sheet, row: lama[kunci] ? row : Object.assign(row, { [kunci]: M.key ? row[kunci] : '' }), sandi }, { silent: true })
    .then(r => { const i = rows.indexOf(tmp); if (i > -1) rows[i] = r; simpanAd(M.sheet); toast('Tersimpan ✓'); render(false); if (['Paket', 'PaketSoal', 'Materi', 'KelasZoom', 'Segmen', 'JadwalUjian'].indexOf(M.sheet) > -1) muatAdmin(); })
    .catch(e => { S.ad[M.sheet] = backup; render(false); toast('Gagal menyimpan: ' + e.message, 'err', 5000); });
};
ACT.hapusAd = async el => {
  const M = MODS[el.dataset.k], kunci = M.key || 'id';
  if (!await confirmBox('Hapus data ini? Tindakan tidak bisa dibatalkan.', 'Hapus', true)) return;
  const rows = S.ad[M.sheet], backup = rows.slice(); S.ad[M.sheet] = rows.filter(r => String(r[kunci]) !== String(el.dataset.id)); render(false);
  API.call('a.del', { sheet: M.sheet, id: el.dataset.id }, { silent: true }).then(() => { simpanAd(M.sheet); toast('Dihapus'); }).catch(e => { S.ad[M.sheet] = backup; render(false); toast(e.message, 'err'); });
};
ACT.geserAd = el => {
  const M = MODS[el.dataset.k], rows = S.ad[M.sheet].slice().sort((a, b) => num(a.urutan || a.langkah_ke) - num(b.urutan || b.langkah_ke));
  const i = rows.findIndex(r => String(r.id) === String(el.dataset.id)), j = i + num(el.dataset.d); if (j < 0 || j >= rows.length) return;
  [rows[i], rows[j]] = [rows[j], rows[i]]; rows.forEach((r, k) => r.urutan = k + 1); S.ad[M.sheet] = rows; render(false);
  API.call('a.urut', { sheet: M.sheet, ids: rows.map(r => r.id) }, { silent: true }).then(() => simpanAd(M.sheet)).catch(e => toast(e.message, 'err'));
};
function pilihPaketSoal(daftar, kosong, total, awal) {
  return new Promise(res => {
    modal(`<p class="small">${kosong} dari ${total} soal di CSV belum punya <b>paket soal</b>. Masukkan ke paket:</p>
      <select class="inp mt3" id="pkImp">${daftar.map(p => `<option value="${esc(p.id)}" ${p.id === awal ? 'selected' : ''}>${esc(plainJP(p.nama))}${p.jenis ? ' · ' + esc(p.jenis) : ''}</option>`).join('')}</select>
      <div class="row mt5" style="justify-content:flex-end"><button class="btn btn-light" id="pkN">Batal</button><button class="btn btn-primary" id="pkY">Lanjut</button></div>`, { title: 'Pilih paket soal' });
    $('#pkN').onclick = () => { closeModal(); res(null); };
    $('#pkY').onclick = () => { const v = $('#pkImp').value; closeModal(); res(v); };
  });
}
/* Template CSV Bank Soal: kolom lengkap + 1 contoh (furigana, analisa ○×, TRIK JITU, kosakata) */
ACT.tplBank = () => {
  const contoh = {
    paket_soal_id: '', sesi: '午前', bagian: 'A', nomor: '1', kamoku: '介護の基本',
    soal_jp: '｜介護福祉士《かいごふくしし》の｜役割《やくわり》として、｜最《もっと》も｜適切《てきせつ》なものを１つ｜選《えら》びなさい。',
    soal_id: 'Pilih 1 yang paling tepat sebagai peran pekerja perawatan bersertifikat.', gambar_url: '',
    pilihan_1: '｜利用者《りようしゃ》の｜意向《いこう》を｜確認《かくにん》せずに｜介護《かいご》する。', pilihan_2: '｜利用者《りようしゃ》の｜自立《じりつ》を｜支援《しえん》する。',
    pilihan_3: 'すべて｜家族《かぞく》に｜任《まか》せる。', pilihan_4: '｜医療《いりょう》｜行為《こうい》を｜自由《じゆう》に｜行《おこな》う。', pilihan_5: '',
    pilihan_1_id: 'Merawat tanpa menanyakan keinginan pengguna.', pilihan_2_id: 'Mendukung kemandirian pengguna.',
    pilihan_3_id: 'Menyerahkan semuanya kepada keluarga.', pilihan_4_id: 'Melakukan tindakan medis dengan bebas.', pilihan_5_id: '',
    kunci: '2',
    analisa: ['1|×|意向を確認しないのは不適切。|Salah: keinginan pengguna harus ditanyakan.', '2|○|自立支援は介護の基本。|Benar: mendukung kemandirian adalah dasar perawatan.',
      '3|×|家族任せは不適切。|Salah: tidak boleh diserahkan semua ke keluarga.', '4|×|医療行為には制限がある。|Salah: tindakan medis dibatasi.'].join('\n'),
    trik_kata_kunci: '自立支援 = jawaban aman', trik_rumus_cepat: 'Pilihan yang menghormati keinginan & kemandirian pengguna hampir selalu BENAR.',
    trik_jembatan_ingatan: 'JIRITSU = mandiri, biarkan pengguna melakukan sendiri yang ia bisa.', trik_awas_jebakan: 'Kata すべて / 必ず biasanya SALAH.',
    trik_kata_kunci_id: 'Dukungan kemandirian = jawaban aman', trik_rumus_cepat_id: 'Pilihan yang menghormati keinginan & kemandirian pengguna hampir selalu BENAR.',
    trik_jembatan_ingatan_id: 'JIRITSU = mandiri, biarkan pengguna melakukan sendiri yang ia bisa.', trik_awas_jebakan_id: 'Kata すべて / 必ず biasanya SALAH.',
    kosakata: '自立支援（じりつしえん）=dukungan kemandirian; 意向（いこう）=keinginan', gratis: 'tidak', status: 'aktif'
  };
  const kolom = (S.adm && S.adm.schema && S.adm.schema.BankSoal || Object.keys(contoh)).filter(k => k !== 'id');
  const baris = {}; kolom.forEach(k => { baris[k] = contoh[k] === undefined ? '' : contoh[k]; });
  unduhCSV('template-bank-soal', [baris]);
  toast('Template diunduh. Buka di Excel / Google Sheets, ganti contoh dengan soal Anda.', 'ok', 5000);
};
async function importCSV(inp) {
  const M = MODS[inp.dataset.imp], file = inp.files[0]; if (!file) return;
  const rows = parseCSV(await file.text()); inp.value = '';
  if (!rows.length) return toast('CSV kosong', 'warn');
  if (M.sheet === 'BankSoal') {
    const daftar = (S.adm && S.adm.paket_soal) || [];
    if (!daftar.length) return toast('Buat dulu Paket Soal di menu Paket Soal, lalu import lagi.', 'warn');
    const kosong = rows.filter(r => !String(r.paket_soal_id || '').trim()).length;
    if (kosong) {
      const pilih = await pilihPaketSoal(daftar, kosong, rows.length, S.ui.f_banksoal);
      if (!pilih) return;
      rows.forEach(r => { if (!String(r.paket_soal_id || '').trim()) r.paket_soal_id = pilih; });
    }
    const salah = [...new Set(rows.map(r => r.paket_soal_id).filter(id => !daftar.some(p => p.id === id)))];
    if (salah.length) return toast('paket_soal_id tidak dikenal: ' + salah.slice(0, 3).join(', ') + '. Kosongkan kolom itu agar bisa memilih paket.', 'err', 6000);
  }
  if (!await confirmBox(`Import <b>${rows.length}</b> baris ke ${M.judul}? Baris dengan id sama akan diperbarui.<br><span class="tiny muted">Kolom dikenali: ${Object.keys(rows[0]).map(esc).join(', ')}</span>`, 'Import')) return;
  try { const r = await API.call('a.import', { sheet: M.sheet, rows }, { timeout: 120000 }); toast(`Import selesai: ${r.ins} baru, ${r.upd} diperbarui`); delete S.ad[M.sheet]; render(false); } catch (e) { toast(e.message, 'err'); }
}
ACT.alurPratinjau = async () => { try { const r = await API.call('a.alur.pratinjau', {}); modal(`<p>${esc(r.pesan)}</p>`, { title: 'Pratinjau target mingguan' }); } catch (e) { toast(e.message, 'err'); } };
ACT.blastPeng = async el => { if (!await confirmBox('Kirim pengumuman ini ke WhatsApp member sesuai target? Dikirim bertahap lewat antrean.', 'Kirim')) return; try { const r = await API.call('a.pengumuman.blast', { id: el.dataset.id }); toast(r.antre + ' pesan masuk antrean'); } catch (e) { toast(e.message, 'err'); } };
ACT.chatWA = el => { const r = (S.ad.Leads || []).find(x => x.id === el.dataset.id) || {}; const a = document.createElement('a'); a.href = waLink(r.no_wa, `Halo ${r.nama || ''}, saya admin Goukaku Pedia ID \uD83D\uDE4F`); a.target = '_blank'; a.rel = 'noopener'; a.click(); };

/* ---------- Grafik ringan (SVG/CSS, tanpa pustaka luar) ---------- */
function barsV(labels, values, opt = {}) {
  const mx = Math.max(1, ...values), garis = opt.garis;
  return `<div style="position:relative"><div class="chart-bars" style="height:${opt.h || 160}px">${values.map((v, i) => `<div class="b" title="${esc(labels[i])}: ${v}"><i class="${opt.hi === i || (opt.color && v >= (garis || 0)) ? 'hi' : ''}" style="height:${Math.max(2, v / (opt.max || mx) * 100)}%;${opt.color ? `background:${v >= (garis || 0) ? 'var(--c-ok)' : 'var(--c-amber)'}` : ''}"><span style="opacity:1">${v}${opt.suf || ''}</span></i><small class="trunc" style="max-width:100%">${esc(labels[i])}</small></div>`).join('')}</div>
    ${garis ? `<div style="position:absolute;left:0;right:0;bottom:calc(${garis}% * ${(opt.h || 160) - 18} / ${opt.h || 160} + 18px);border-top:2px dashed var(--c-red)"><span class="tiny" style="color:var(--c-red);background:var(--c-surface);padding:0 4px">garis aman ${garis}%</span></div>` : ''}</div>`;
}
function lineSmall(labels, values) {
  const W = 600, H = 170, mx = Math.max(1, ...values), n = values.length, px = i => 10 + i * (W - 20) / Math.max(1, n - 1), py = v => 10 + (1 - v / mx) * (H - 34);
  const d = values.map((v, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ',' + py(v).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto"><defs><linearGradient id="lgA" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0351E2" stop-opacity=".28"/><stop offset="1" stop-color="#0351E2" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${px(n - 1)},${H - 24} L${px(0)},${H - 24} Z" fill="url(#lgA)"/><path d="${d}" fill="none" stroke="#0351E2" stroke-width="3" stroke-linejoin="round"/>${values.map((v, i) => v ? `<circle cx="${px(i)}" cy="${py(v)}" r="3.5" fill="#041CA2"/>` : '').join('')}
    ${labels.map((l, i) => i % Math.ceil(n / 8) === 0 ? `<text x="${px(i)}" y="${H - 6}" font-size="11" text-anchor="middle" fill="var(--c-muted)">${esc(l.slice(5))}</text>` : '').join('')}</svg>`;
}

/* ---------- Ringkasan & statistik ---------- */
R['a/ringkasan'] = () => {
  S.ui.title = 'Ringkasan';
  const f = S.ui.stF || { dari: new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), sampai: new Date().toISOString().slice(0, 10), angkatan: '' };
  S.ui.stF = f;
  const key = '__stats', d = adData('', 'a.stats', f, key);
  const A = S.adm || {};
  const filt = `<div class="card row wrap gap2"><div class="fld" style="margin:0"><label>Dari</label><input class="inp" type="date" id="stDari" value="${f.dari}"></div><div class="fld" style="margin:0"><label>Sampai</label><input class="inp" type="date" id="stSampai" value="${f.sampai}"></div>
    <div class="fld" style="margin:0"><label>Angkatan</label><select class="inp" id="stAng"><option value="">Semua</option>${(A.jadwal || []).map(j => `<option value="${esc(j.ujian_ke)}" ${String(j.ujian_ke) === String(f.angkatan) ? 'selected' : ''}>${esc(j.nama_angkatan)}</option>`).join('')}</select></div>
    <button class="btn btn-primary" data-act="terapStat" style="align-self:flex-end">${ic('filter_alt')} Terapkan</button></div>`;
  if (!d || !d.ringkas) return filt + skelTbl();
  const k = d.ringkas, kpi = [['Kunjungan', k.kunjungan, 'visibility'], ['Leads', k.leads, 'person_search'], ['Pendaftar', k.pendaftar, 'how_to_reg'], ['Member aktif', k.member_aktif, 'group'], ['Penjualan', k.penjualan + ' · ' + rp(k.rupiah), 'payments'], ['Dari promo', k.dari_promo, 'local_offer'], ['Laporan baru', k.laporan_baru, 'flag'], ['Opt-out WA', k.opt_out, 'block']];
  const pp = Object.keys(d.per_paket);
  return filt + `<div class="grid g4 kpi">${kpi.map(x => `<div class="card"><span class="row tiny muted">${ic(x[2])} ${x[0]}</span><b>${esc(x[1])}</b></div>`).join('')}</div>
    <div class="grid g2"><div class="card"><h3>Leads per hari</h3>${lineSmall(d.hari, d.leads_hari)}</div>
      <div class="card"><h3>Corong konversi</h3><div class="hbars mt3">${d.corong.map((c, i) => `<div class="r"><span>${c.label}</span><div class="bar"><i style="width:${pct(c.n, Math.max(1, ...d.corong.map(z => z.n)))}%;background:${['#74D1FA', '#0351E2', '#041CA2', '#16A34A'][i]}"></i></div><b class="small">${c.n}</b></div>`).join('')}</div></div>
      <div class="card"><h3>Penjualan per paket</h3>${pp.length ? barsV(pp, pp.map(x => d.per_paket[x].jumlah)) + `<div class="tiny muted mt2">${pp.map(x => esc(x) + ': ' + rp(d.per_paket[x].rp)).join(' · ')}</div>` : '<div class="empty small">Belum ada penjualan di rentang ini.</div>'}</div>
      <div class="card"><h3>Rata-rata 模擬試験 per 科目</h3>${d.mogi.length ? barsV(d.mogi.map(x => x.kamoku), d.mogi.map(x => x.pct), { suf: '%', max: 100, garis: d.garis_aman, color: 1 }) : '<div class="empty small">Belum ada 模擬試験.</div>'}</div>
      <div class="card"><h3>Progres Alur Belajar member</h3>${barsV(Object.keys(d.alur), Object.values(d.alur))}</div>
      <div class="card"><h3>Kehadiran kelas Zoom</h3>${d.zoom.length ? barsV(d.zoom.map(z => z.judul), d.zoom.map(z => z.hadir)) : '<div class="empty small">Belum ada kelas.</div>'}</div>
      <div class="card"><h3>CRM: kontak per tahap</h3>${barsV(Object.keys(d.tahap), Object.values(d.tahap))}</div>
      <div class="card"><h3>Hasil kampanye</h3>${d.kampanye.length ? `<div class="tbl-wrap" style="box-shadow:none"><table class="tbl" style="min-width:0"><tr><th>Kampanye</th><th>Target</th><th>Terkirim</th><th>Dilewati</th><th>Dibalas</th></tr>${d.kampanye.map(x => `<tr><td>${esc(x.nama)}</td><td>${x.target}</td><td>${x.terkirim}</td><td>${x.dilewati}</td><td>${x.dibalas}</td></tr>`).join('')}</table></div>` : '<div class="empty small">Belum ada kampanye.</div>'}</div></div>
    <div class="card"><h3 class="mb3">10 soal paling sering salah</h3><div class="tbl-wrap" style="box-shadow:none"><table class="tbl"><tr><th>#</th><th>Soal</th><th>科目</th><th>Salah</th><th>Dicoba</th></tr>${d.top_salah.map((x, i) => `<tr><td>${i + 1}</td><td class="jp">${esc(plainJP(x.soal))}…</td><td>${esc(x.kamoku)}</td><td><b style="color:var(--c-bad)">${x.salah}</b></td><td>${x.dicoba}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada data.</td></tr>'}</table></div></div>`;
};
ACT.terapStat = () => { S.ui.stF = { dari: $('#stDari').value, sampai: $('#stSampai').value, angkatan: $('#stAng').value }; S.ad.__stats = undefined; LS.del('gp_ad___stats'); render(false); };

/* ---------- CRM: Hari ini ---------- */
R['a/hariini'] = () => {
  S.ui.title = 'Hari ini'; const d = adData('', 'a.crm.hariini', {}, '__hariini');
  if (!d || !d.followup) return skelTbl();
  const box = (t, ico, items, f) => `<div class="card"><div class="row-b mb3"><h3 class="row">${ic(ico)} ${t}</h3><span class="chip ${items.length ? 'amber' : 'ok'}">${items.length}</span></div><div class="col gap2">${items.map(f).join('') || '<div class="small muted">Tidak ada. \uD83D\uDC4D</div>'}</div></div>`;
  return `<div class="grid g3" style="align-items:start">${box('Perlu dihubungi', 'call', d.followup, x => `<div class="list-card"><div class="f1"><b class="small">${esc(x.nama)}</b><div class="tiny muted">${esc(x.tahap)} · jadwal ${esc(x.tanggal)}</div></div><button class="btn btn-light btn-sm" data-act="detailKontak" data-id="${esc(x.id)}">Buka</button></div>`)}
    ${box('Balasan WA belum ditanggapi', 'mark_chat_unread', d.balasan, x => `<div class="list-card"><div class="f1"><b class="small">${esc(x.nama || x.no_wa)}</b><div class="tiny muted trunc">“${esc(x.pesan)}” · ${fRel(x.waktu)}</div></div><button class="btn btn-light btn-sm" data-act="detailKontak" data-id="${esc(x.id)}">Buka</button></div>`)}
    ${box('Pembayaran perlu dicek', 'payments', d.bayar, x => `<div class="list-card"><div class="f1"><b class="small">${rp(x.nominal)}</b><div class="tiny muted">${esc(x.email_pembeli || '-')} · ${esc(x.ref_id_lynk)}</div></div><button class="btn btn-light btn-sm" data-go="a/pembayaran">Proses</button></div>`)}</div>`;
};

/* ---------- CRM: Kontak terpadu ---------- */
const TAHAP = [['lead', 'Lead'], ['menunggu_bayar', 'Menunggu bayar'], ['member_aktif', 'Member aktif'], ['alumni', 'Alumni'], ['lulus_合格', 'Lulus 合格']];
R['a/kontak'] = () => {
  S.ui.title = 'Kontak'; const rows = adData('', 'a.crm.kontak', {}, '__kontak'); if (!rows) return skelTbl();
  const q = (S.ui.q_kontak || '').toLowerCase(), th = S.ui.th_kontak || '';
  const list = rows.filter(r => (!th || r.tahap === th) && (!q || (r.nama + r.no_wa + r.email + r.tag).toLowerCase().indexOf(q) > -1));
  return `<div class="row wrap gap2"><div class="search f1" style="min-width:220px;max-width:380px">${ic('search')}<input class="inp" id="qKontak" placeholder="Cari nama, WA, email, tag…" value="${esc(S.ui.q_kontak || '')}"></div>
    <div class="seg">${[['', 'Semua']].concat(TAHAP).map(t => `<button class="${th === t[0] ? 'on' : ''}" data-act="thKontak" data-v="${t[0]}">${t[1]} ${t[0] ? `(${rows.filter(r => r.tahap === t[0]).length})` : ''}</button>`).join('')}</div>
    <button class="btn btn-light btn-sm" data-act="csvKontak">${ic('download')} CSV</button></div>
  <div class="tbl-wrap"><table class="tbl"><tr><th>Nama</th><th>WA</th><th>Tahap</th><th>Tag</th><th>Skor</th><th>Terakhir dihubungi</th><th>Follow-up</th><th>Promo</th><th></th></tr>
    ${list.slice(0, 300).map(r => `<tr><td><b>${esc(r.nama)}</b>${r.perlu_balas ? ' <span class="chip amber">balas</span>' : ''}<div class="tiny muted">${esc(r.email)}</div></td><td>${esc(r.no_wa)}</td><td>${stChip(r.tahap)}</td><td class="small">${esc(r.tag)}</td><td>${esc(r.skor)}</td><td class="small">${r.terakhir_dihubungi ? fRel(r.terakhir_dihubungi) : '–'}</td><td class="small">${esc(String(r.follow_up_berikutnya || '').slice(0, 10))}</td>
      <td>${ya(String(r.opt_out).split(' ')[0]) ? '<span class="chip red">opt-out</span>' : r.setuju_info_wa ? '<span class="chip ok">setuju</span>' : '<span class="chip ghost">–</span>'}</td>
      <td class="act"><a class="btn-ico sm" href="${waLink(r.no_wa)}" target="_blank" rel="noopener" data-act="waKontak" data-id="${esc(r.id)}" aria-label="Chat WA">${ic('chat')}</a><button class="btn-ico sm" data-act="detailKontak" data-id="${esc(r.id)}" aria-label="Detail">${ic('open_in_new')}</button></td></tr>`).join('') || '<tr><td colspan="9" class="empty">Tidak ada kontak.</td></tr>'}</table></div>`;
};
AFTER['a/kontak'] = () => { const q = $('#qKontak'); if (q) q.addEventListener('input', debounce(() => { S.ui.q_kontak = q.value; const p = q.selectionStart; render(false); const n = $('#qKontak'); n.focus(); n.setSelectionRange(p, p); }, 250)); };
ACT.thKontak = el => { S.ui.th_kontak = el.dataset.v; render(false); };
ACT.csvKontak = () => unduhCSV('kontak', S.ad.__kontak || []);
ACT.waKontak = el => { API.call('a.crm.catatan', { id: el.dataset.id, dihubungi: true }, { silent: true }).catch(() => { }); const a = document.createElement('a'); a.href = el.getAttribute('href'); a.target = '_blank'; a.rel = 'noopener'; a.click(); };
ACT.detailKontak = async el => {
  try { const d = await API.call('a.crm.detail', { id: el.dataset.id }); kontakModal(d); } catch (e) { toast(e.message, 'err'); }
};
function kontakModal(d) {
  const k = d.kontak, opt = ya(String(k.opt_out).split(' ')[0]);
  const ikon = { coba_gratis: 'quiz', daftar: 'how_to_reg', bayar: 'payments', wa_keluar: 'call_made', wa_masuk: 'call_received', catatan: 'edit_note', ubah_tahap: 'swap_horiz', opt_out: 'block' };
  modal(`<div class="grid g2" style="align-items:start"><div class="col gap3">
      <div class="row"><div class="av lg">${esc((k.nama || '?')[0])}</div><div><h3>${esc(k.nama)}</h3><div class="small muted">+${esc(k.no_wa)} · ${esc(k.email)}</div><div class="tiny muted">${esc(k.status_tinggal)} · target ${esc(k.target_ujian)} · sumber ${esc(k.sumber_pertama)}</div></div></div>
      <a class="btn btn-ok" href="${waLink(k.no_wa, 'Halo ' + (k.nama || '') + ' \uD83D\uDE4F')}" target="_blank" rel="noopener" data-act="waKontak" data-id="${esc(k.id)}">${ic('chat')} Chat WA</a>
      <form data-form="ubahKontak" class="col gap2"><input type="hidden" name="id" value="${esc(k.id)}">
        <div class="fld" style="margin:0"><label>Tahap</label><select class="inp" name="tahap">${TAHAP.map(t => `<option value="${t[0]}" ${k.tahap === t[0] ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></div>
        <div class="fld" style="margin:0"><label>Tag (pisahkan koma)</label><input class="inp" name="tag" value="${esc(k.tag)}"></div>
        <div class="fld" style="margin:0"><label>PIC admin</label><input class="inp" name="pic_admin" value="${esc(k.pic_admin)}"></div>
        <label class="chk"><input type="checkbox" name="opt_out" ${opt ? 'checked' : ''}><span>Opt-out (berhenti terima promo)</span></label>
        <label class="chk"><input type="checkbox" name="setuju_info_wa" ${k.setuju_info_wa ? 'checked' : ''}><span>Setuju menerima info WA</span></label>
        <button class="btn btn-light btn-sm" type="submit">${ic('save')} Simpan perubahan</button></form>
      <form data-form="catatKontak" class="card col gap2" style="background:var(--c-s1);box-shadow:none"><input type="hidden" name="id" value="${esc(k.id)}"><b class="small">Tambah catatan / jadwal follow-up</b>
        <textarea class="inp" name="catatan" rows="2" placeholder="mis. sudah ditelepon, mau bayar tgl 25"></textarea><div class="row gap2"><input class="inp" type="date" name="follow_up" value="${esc(String(k.follow_up_berikutnya || '').slice(0, 10))}"><button class="btn btn-primary btn-sm" type="submit">Simpan</button></div></form>
    </div><div><h3 class="mb3">Riwayat interaksi</h3><div class="tl">${d.timeline.map(i => `<div class="tl-i ${i.jenis === 'wa_masuk' ? 'in' : i.jenis === 'catatan' ? 'note' : ''}"><div class="row small"><b>${ic(ikon[i.jenis] || 'circle')} ${esc(i.jenis.replace(/_/g, ' '))}</b><span class="tiny muted">${fRel(i.waktu)} · ${esc(i.oleh)}</span></div><div class="small mt1">${esc(i.ringkasan)}</div></div>`).join('') || '<div class="small muted">Belum ada interaksi.</div>'}</div>
      ${d.member.length ? `<h3 class="mt4 mb2">Akun member</h3>${d.member.map(m => `<div class="small">${esc(m.email)} · ${stChip(m.status)} · ${esc(m.ujian_ke)}</div>`).join('')}` : ''}</div></div>`, { title: 'Detail kontak', wide: true });
}
FORM.ubahKontak = (f, d) => kunciTombol(f, async () => { try { const r = await API.call('a.crm.ubah', { id: d.id, patch: { tahap: d.tahap, tag: d.tag, pic_admin: d.pic_admin, opt_out: d.opt_out ? 'ya' : 'tidak', setuju_info_wa: d.setuju_info_wa ? 'ya' : '' } }); toast('Kontak diperbarui'); S.ad.__kontak = undefined; kontakModal(r); } catch (e) { toast(e.message, 'err'); } });
FORM.catatKontak = (f, d) => kunciTombol(f, async () => { try { const r = await API.call('a.crm.catatan', d); toast('Catatan tersimpan'); S.ad.__kontak = undefined; S.ad.__hariini = undefined; kontakModal(r); } catch (e) { toast(e.message, 'err'); } });

/* ---------- CRM: Segmen (builder aturan + hitung langsung) ---------- */
R['a/segmen'] = () => {
  S.ui.title = 'Segmen'; const rows = adData('Segmen'); if (!rows) return skelTbl();
  return `<div class="row-b"><p class="small muted">Segmen = filter kontak tersimpan untuk kampanye blast WA.</p><button class="btn btn-primary btn-sm" data-act="editSegmen">${ic('add')} Segmen baru</button></div>
    <div class="grid g3">${rows.map(s => { const a = (() => { try { return JSON.parse(s.aturan || '{}'); } catch (e) { return {}; } })(); return `<div class="card col gap2"><b>${esc(s.nama)}</b><div class="row wrap gap1">${Object.keys(a).filter(k => a[k] !== '' && a[k] !== undefined).map(k => `<span class="chip ghost">${esc(k)}: ${esc(a[k])}</span>`).join('')}</div>
      <div class="row gap2 mt2"><button class="btn btn-light btn-sm" data-act="hitungSeg" data-id="${esc(s.id)}">${ic('group')} Hitung</button><button class="btn btn-light btn-sm" data-act="editSegmen" data-id="${esc(s.id)}">${ic('edit')}</button><button class="btn-ico sm" style="color:var(--c-bad)" data-act="hapusAd" data-k="segmenX" data-id="${esc(s.id)}">${ic('delete')}</button></div><div class="tiny muted" data-hit="${esc(s.id)}"></div></div>`; }).join('') || '<div class="card empty">Belum ada segmen.</div>'}</div>`;
};
MODS.segmenX = { sheet: 'Segmen', judul: 'Segmen', f: [] };
ACT.hitungSeg = async el => { const t = $(`[data-hit="${el.dataset.id}"]`); t.textContent = 'menghitung…'; try { const r = await API.call('a.crm.segmen.hitung', { segmen_id: el.dataset.id }, { silent: true }); t.innerHTML = `<b>${r.total}</b> kontak · <b style="color:var(--c-ok)">${r.bisa_dikirim}</b> bisa dikirim promo · ${r.dilewati} dilewati (belum setuju / opt-out)`; } catch (e) { t.textContent = e.message; } };
ACT.editSegmen = el => {
  const s = el.dataset.id ? (S.ad.Segmen || []).find(x => x.id === el.dataset.id) || {} : {}, a = (() => { try { return JSON.parse(s.aturan || '{}'); } catch (e) { return {}; } })(), A = S.adm || {};
  const tah = String(a.tahap || '').split(',');
  modal(`<form data-form="simpanSegmen" id="fSeg"><input type="hidden" name="id" value="${esc(s.id || '')}"><div class="fld"><label>Nama segmen</label><input class="inp" name="nama" required value="${esc(s.nama || '')}"></div>
    <div class="lbl mb2">Tahap</div><div class="row wrap gap2 mb3" data-multi="tahap">${TAHAP.map(t => `<label class="chk"><input type="checkbox" value="${t[0]}" ${tah.indexOf(t[0]) > -1 ? 'checked' : ''}><span>${t[1]}</span></label>`).join('')}</div>
    <div class="grid g2" style="gap:0 12px"><div class="fld"><label>Tag mengandung</label><input class="inp" name="tag" value="${esc(a.tag || '')}"></div>
      <div class="fld"><label>Sumber</label><select class="inp" name="sumber"><option value="">Semua</option>${['coba_gratis', 'daftar', 'tombol_wa', 'promo'].map(x => `<option ${a.sumber === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="fld"><label>Angkatan</label><select class="inp" name="angkatan"><option value="">Semua</option>${(A.jadwal || []).map(j => `<option value="${esc(j.ujian_ke)}" ${String(a.angkatan) === String(j.ujian_ke) ? 'selected' : ''}>${esc(j.nama_angkatan)}</option>`).join('')}</select></div>
      <div class="fld"><label>Status tinggal</label><select class="inp" name="status_tinggal"><option value="">Semua</option>${['di Indonesia', 'di Jepang'].map(x => `<option ${a.status_tinggal === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="fld"><label>Skor coba gratis ≥</label><input class="inp" type="number" name="skor_min" value="${esc(a.skor_min === undefined ? '' : a.skor_min)}"></div>
      <div class="fld"><label>Skor coba gratis ≤</label><input class="inp" type="number" name="skor_max" value="${esc(a.skor_max === undefined ? '' : a.skor_max)}"></div>
      <div class="fld"><label>Daftar belum bayar ≥ (hari)</label><input class="inp" type="number" name="belum_bayar_hari" value="${esc(a.belum_bayar_hari || '')}"></div>
      <div class="fld"><label>Tidak dihubungi ≥ (hari)</label><input class="inp" type="number" name="tidak_dihubungi_hari" value="${esc(a.tidak_dihubungi_hari || '')}"></div></div>
    <div class="card small" style="background:var(--c-s1);box-shadow:none" id="segHit">Ubah filter untuk melihat jumlah kontak…</div>
    <div class="row mt3" style="justify-content:flex-end"><button type="button" class="btn btn-light" data-act="closeModal">Batal</button><button class="btn btn-primary" type="submit">Simpan</button></div></form>`, { title: 'Segmen', wide: true });
  const f = $('#fSeg'), hitung = debounce(async () => { const d = segData(f); try { const r = await API.call('a.crm.segmen.hitung', { aturan: d.aturan }, { silent: true }); const h = $('#segHit'); if (h) h.innerHTML = `<b>${r.total}</b> kontak cocok · <b style="color:var(--c-ok)">${r.bisa_dikirim}</b> bisa menerima promo · ${r.dilewati} otomatis dilewati.<div class="tiny muted mt1">${r.contoh.map(c => esc(c.nama)).join(', ')}</div>`; } catch (e) { } }, 500);
  f.addEventListener('input', hitung); f.addEventListener('change', hitung); hitung();
};
function segData(f) {
  const fd = {}; new FormData(f).forEach((v, k) => fd[k] = v);
  const tahap = $$('[data-multi="tahap"] input:checked', f).map(x => x.value).join(',');
  const aturan = {}; ['tag', 'sumber', 'angkatan', 'status_tinggal', 'skor_min', 'skor_max', 'belum_bayar_hari', 'tidak_dihubungi_hari'].forEach(k => { if (fd[k] !== '' && fd[k] !== undefined) aturan[k] = fd[k]; });
  if (tahap) aturan.tahap = tahap;
  return { id: fd.id, nama: fd.nama, aturan: JSON.stringify(aturan) };
}
FORM.simpanSegmen = f => kunciTombol(f, async () => { const d = segData(f); if (!d.nama) return toast('Isi nama segmen', 'warn'); try { await API.call('a.save', { sheet: 'Segmen', row: { id: d.id, nama: d.nama, aturan: d.aturan, dibuat_oleh: S.auth.email } }); closeModal(); toast('Segmen tersimpan'); delete S.ad.Segmen; muatAdmin(); render(false); } catch (e) { toast(e.message, 'err'); } });
ACT.pratinjauKamp = async el => { try { const r = await API.call('a.crm.kampanye.pratinjau', { id: el.dataset.id }); modal(`<div class="small muted mb2">Contoh untuk: <b>${esc(r.kepada)}</b> · ${r.jumlah} kontak akan menerima</div><div class="card" style="background:#DCF8C6;color:#111;white-space:pre-wrap;box-shadow:none">${esc(r.pesan)}</div>`, { title: 'Pratinjau pesan' }); } catch (e) { toast(e.message, 'err'); } };
ACT.kirimKamp = async el => {
  const k = (S.ad.Kampanye || []).find(x => x.id === el.dataset.id) || {}, j = toDate(k.jadwal_kirim), nanti = j && j > Date.now();
  if (!await confirmBox(nanti ? `Jadwalkan kampanye <b>${esc(k.nama)}</b> pada ${fWaktu(k.jadwal_kirim)}?` : `Kirim kampanye <b>${esc(k.nama)}</b> sekarang? Pesan dikirim bertahap (jeda acak) hanya ke kontak yang setuju & tidak opt-out.`, nanti ? 'Jadwalkan' : 'Kirim')) return;
  try { const r = await API.call('a.crm.kampanye.kirim', { id: k.id }); toast(r.status === 'terjadwal' ? 'Kampanye dijadwalkan' : `${r.antre} pesan masuk antrean · ${r.dilewati} dilewati`); delete S.ad.Kampanye; render(false); } catch (e) { toast(e.message, 'err'); }
};

/* ---------- Member ---------- */
R['a/member'] = () => {
  S.ui.title = 'Member'; const rows = adData('', 'a.member.list', {}, '__member'); if (!rows) return skelTbl();
  const q = (S.ui.q_member || '').toLowerCase(), st = S.ui.st_member || '', ang = S.ui.ang_member || '', A = S.adm || {};
  const list = rows.filter(r => (!st || r.status === st) && (!ang || String(r.ujian_ke) === ang) && (!q || (r.nama + r.email + r.no_wa).toLowerCase().indexOf(q) > -1));
  const pk = {}; (A.paket || []).forEach(p => pk[p.id] = p.nama);
  return `<div class="row wrap gap2"><div class="search f1" style="min-width:220px;max-width:360px">${ic('search')}<input class="inp" id="qMem" placeholder="Cari nama, email, WA…" value="${esc(S.ui.q_member || '')}"></div>
    <select class="inp" style="max-width:200px;border-radius:999px" id="stMem"><option value="">Semua status</option>${['aktif', 'menunggu_bayar', 'berakhir', 'nonaktif'].map(x => `<option ${x === st ? 'selected' : ''}>${x}</option>`).join('')}</select>
    <select class="inp" style="max-width:220px;border-radius:999px" id="angMem"><option value="">Semua angkatan</option>${(A.jadwal || []).map(j => `<option value="${esc(j.ujian_ke)}" ${String(j.ujian_ke) === ang ? 'selected' : ''}>${esc(j.nama_angkatan)}</option>`).join('')}</select>
    <button class="btn btn-light btn-sm" data-act="csvMem">${ic('download')} CSV</button></div>
  <div class="tiny muted">${list.length} member</div>
  <div class="tbl-wrap"><table class="tbl"><tr><th>Nama</th><th>Paket</th><th>Status</th><th>Berakhir</th><th>Alur</th><th>模擬</th><th>Perangkat</th><th></th></tr>
  ${list.map(r => `<tr><td><b>${esc(r.nama)}</b><div class="tiny muted">${esc(r.email)} · +${esc(r.no_wa)}</div></td><td class="small">${esc(pk[r.paket_id] || r.paket_id)}<div class="tiny muted">第${esc(r.ujian_ke)}回</div></td><td>${stChip(r.status)}</td><td class="small">${r.tgl_berakhir ? fTgl(r.tgl_berakhir) : '–'}</td>
    <td style="min-width:90px"><div class="bar"><i style="width:${r.alur_pct}%"></i></div><span class="tiny">${r.alur_pct}%</span></td><td>${r.mogi_terakhir === null || r.mogi_terakhir === undefined ? '–' : r.mogi_terakhir + '%'}</td><td>${r.perangkat}/2</td>
    <td class="act"><button class="btn btn-light btn-sm" data-act="aksiMember" data-id="${esc(r.id)}">Kelola</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">Tidak ada member.</td></tr>'}</table></div>`;
};
AFTER['a/member'] = () => {
  const q = $('#qMem'); if (q) q.addEventListener('input', debounce(() => { S.ui.q_member = q.value; const p = q.selectionStart; render(false); const n = $('#qMem'); n.focus(); n.setSelectionRange(p, p); }, 250));
  ['stMem', 'angMem'].forEach(id => { const s = $('#' + id); if (s) s.addEventListener('change', () => { S.ui[id === 'stMem' ? 'st_member' : 'ang_member'] = s.value; render(false); }); });
};
ACT.csvMem = () => unduhCSV('member', S.ad.__member || []);
ACT.aksiMember = async el => {
  const m = (S.ad.__member || []).find(x => x.id === el.dataset.id); if (!m) return;
  const A = S.adm || {};
  modal(`<div class="row mb3"><div class="av lg">${esc(m.nama[0])}</div><div><h3>${esc(m.nama)}</h3><div class="small muted">${esc(m.email)} · +${esc(m.no_wa)}</div>${stChip(m.status)}</div></div>
    <div id="memDet"><div class="sk" style="height:60px"></div></div>
    <form data-form="aktifkanMember" class="card col gap2 mt3" style="background:var(--c-s1);box-shadow:none"><input type="hidden" name="id" value="${esc(m.id)}"><b class="small">${ic('bolt')} Aktivasi manual (1 klik)</b>
      <div class="row wrap gap2"><input class="inp f1" name="ref" placeholder="Catatan / no. referensi transfer (opsional)"><input class="inp" style="max-width:150px" name="nominal" type="number" placeholder="Nominal"></div>
      <select class="inp" name="paket_id">${(A.paket || []).map(p => `<option value="${esc(p.id)}" ${p.id === m.paket_id ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}</select><button class="btn btn-ok" type="submit">Aktifkan</button></form>
    <form data-form="ubahPaket" class="card col gap2 mt3" style="background:var(--c-s1);box-shadow:none"><input type="hidden" name="id" value="${esc(m.id)}"><b class="small">${ic('swap_horiz')} Ubah paket (tanpa kirim WA)</b><span class="tiny muted">Hitung mundur ujian dan tanggal berakhir ikut paket yang dipilih.</span>
      <select class="inp" name="paket_id">${(A.paket || []).map(p => `<option value="${esc(p.id)}" ${p.id === m.paket_id ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}</select><button class="btn btn-primary" type="submit">Simpan paket</button></form>
    <div class="row wrap gap2 mt3"><button class="btn btn-light btn-sm" data-act="memAksi" data-a="reset_perangkat" data-id="${esc(m.id)}">${ic('devices')} Reset perangkat (${m.perangkat})</button>
      <button class="btn btn-light btn-sm" data-act="memBerakhir" data-id="${esc(m.id)}">${ic('event')} Ubah tgl berakhir</button>
      <a class="btn btn-light btn-sm" href="${waLink(m.no_wa, 'Halo ' + m.nama + ', saya admin Goukaku Pedia ID \uD83D\uDE4F')}" target="_blank" rel="noopener">${ic('chat')} WA</a>
      <button class="btn btn-bad btn-sm" data-act="memAksi" data-a="nonaktif" data-id="${esc(m.id)}">${ic('block')} Nonaktifkan</button></div>`, { title: 'Kelola member', wide: true });
  try {
    const d = await API.call('a.member.detail', { id: m.id }, { silent: true }); const el2 = $('#memDet'); if (!el2) return;
    el2.innerHTML = `<div class="grid g2"><div><b class="small">Alur Belajar</b><div class="col gap1 mt2">${d.alur.map(a => `<div class="row small">${ic(a.selesai ? 'check_circle' : 'radio_button_unchecked', a.selesai ? 'fill' : '')}<span class="jp">${furi(a.judul)}</span></div>`).join('')}</div></div>
      <div><b class="small">Nilai terakhir</b><div class="col gap1 mt2">${d.hasil.slice(-6).reverse().map(h => `<div class="row-b small"><span>${esc(h.jenis)} · ${fTgl(h.selesai)}</span><b>${pct(h.skor, h.total)}%</b></div>`).join('') || '<span class="small muted">Belum ada.</span>'}</div>
      <b class="small mt3" style="display:block">Perangkat</b>${d.perangkat.map(p => `<div class="small">${esc(p.nama)} · ${fRel(p.terakhir)}</div>`).join('') || '<span class="small muted">–</span>'}</div></div>`;
  } catch (e) { }
};
FORM.aktifkanMember = (f, d) => kunciTombol(f, async () => { try { await API.call('a.member.aksi', Object.assign(d, { aksi: 'aktifkan' })); toast('Member diaktifkan · WA akun aktif masuk antrean'); closeModal(); S.ad.__member = undefined; render(false); } catch (e) { toast(e.message, 'err'); } });
FORM.ubahPaket = (f, d) => kunciTombol(f, async () => { try { await API.call('a.member.aksi', Object.assign(d, { aksi: 'ubah_paket' })); toast('Paket diubah'); closeModal(); S.ad.__member = undefined; render(false); } catch (e) { toast(e.message, 'err'); } });
ACT.memAksi = async el => {
  const lbl = { reset_perangkat: 'Reset daftar perangkat member ini?', nonaktif: 'Nonaktifkan member ini? Sesi di semua perangkat akan keluar.' }[el.dataset.a];
  if (!await confirmBox(lbl, 'Ya', el.dataset.a === 'nonaktif')) return;
  try { await API.call('a.member.aksi', { id: el.dataset.id, aksi: el.dataset.a }); toast('Berhasil'); closeModal(); S.ad.__member = undefined; render(false); } catch (e) { toast(e.message, 'err'); }
};
ACT.memBerakhir = el => { modal(`<form data-form="memBerakhir"><input type="hidden" name="id" value="${esc(el.dataset.id)}"><div class="fld"><label>Tanggal berakhir baru</label><input class="inp" type="date" name="tgl" required></div><button class="btn btn-primary btn-block" type="submit">Simpan</button></form>`, { title: 'Ubah tanggal berakhir (kasus khusus)' }); };
FORM.memBerakhir = (f, d) => kunciTombol(f, async () => { try { await API.call('a.member.aksi', { id: d.id, aksi: 'ubah_berakhir', tgl_berakhir: d.tgl }); toast('Tanggal diubah'); closeModal(); S.ad.__member = undefined; render(false); } catch (e) { toast(e.message, 'err'); } });

/* ---------- Pembayaran ---------- */
R['a/pembayaran'] = () => {
  S.ui.title = 'Pembayaran'; const rows = adData('', 'a.bayar.list', {}, '__bayar'); if (!rows) return skelTbl();
  const st = S.ui.st_bayar || '', list = rows.filter(r => !st || r.status === st);
  return `<div class="seg">${[['', 'Semua'], ['perlu_dicek', 'Perlu dicek'], ['berhasil', 'Berhasil'], ['dibatalkan', 'Dibatalkan']].map(t => `<button class="${st === t[0] ? 'on' : ''}" data-act="stBayar" data-v="${t[0]}">${t[1]} (${t[0] ? rows.filter(r => r.status === t[0]).length : rows.length})</button>`).join('')}</div>
  <div class="tbl-wrap"><table class="tbl"><tr><th>Waktu</th><th>Ref</th><th>Nominal</th><th>Email pembeli</th><th>Status</th><th>Sumber</th><th></th></tr>
  ${list.map(r => `<tr><td class="small">${fRel(r.waktu)}</td><td class="small">${esc(r.ref_id_lynk)}</td><td><b>${rp(r.nominal)}</b></td><td class="small">${esc(r.email_pembeli)}</td><td>${stChip(r.status)}</td><td class="small">${esc(r.sumber)}</td>
    <td class="act">${r.status === 'perlu_dicek' ? `<button class="btn btn-primary btn-sm" data-act="prosesBayar" data-id="${esc(r.id)}">Proses</button><button class="btn-ico sm" data-act="batalBayar" data-id="${esc(r.id)}" aria-label="Batalkan">${ic('close')}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Belum ada pembayaran.</td></tr>'}</table></div>`;
};
ACT.stBayar = el => { S.ui.st_bayar = el.dataset.v; render(false); };
ACT.prosesBayar = async el => {
  const b = S.ad.__bayar.find(x => x.id === el.dataset.id), mem = S.ad.__member || await API.call('a.member.list', {}).then(r => (S.ad.__member = r));
  const cocok = mem.filter(m => m.status !== 'aktif').concat(mem.filter(m => m.status === 'aktif')), A = S.adm || {};
  modal(`<p class="small">Pembayaran <b>${rp(b.nominal)}</b> · ${esc(b.email_pembeli || 'tanpa email')} · ref ${esc(b.ref_id_lynk)}</p>
    <form data-form="prosesBayar" class="mt3"><input type="hidden" name="id" value="${esc(b.id)}"><div class="fld"><label>Aktifkan untuk member</label><select class="inp" name="member_id" required><option value="">— pilih member —</option>${cocok.map(m => `<option value="${esc(m.id)}">${esc(m.nama)} · ${esc(m.email)} (${esc(m.status)})</option>`).join('')}</select></div>
    <div class="fld"><label>Paket</label><select class="inp" name="paket_id">${(A.paket || []).map(p => `<option value="${esc(p.id)}" ${p.id === b.paket_id ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}</select></div><button class="btn btn-ok btn-block" type="submit">Aktifkan member</button></form>`, { title: 'Proses pembayaran' });
};
FORM.prosesBayar = (f, d) => kunciTombol(f, async () => { try { await API.call('a.bayar.proses', d); toast('Pembayaran diproses & member aktif'); closeModal(); S.ad.__bayar = undefined; S.ad.__member = undefined; muatAdmin(); render(false); } catch (e) { toast(e.message, 'err'); } });
ACT.batalBayar = async el => { if (!await confirmBox('Batalkan pembayaran ini?', 'Batalkan', true)) return; try { await API.call('a.bayar.proses', { id: el.dataset.id, aksi: 'batal' }); S.ad.__bayar = undefined; render(false); } catch (e) { toast(e.message, 'err'); } };

/* ---------- Laporan soal ---------- */
R['a/laporan'] = () => {
  S.ui.title = 'Laporan Soal'; const rows = adData('LaporanSoal'); if (!rows) return skelTbl();
  const st = S.ui.st_lap === undefined ? 'baru' : S.ui.st_lap, list = rows.filter(r => !st || r.status === st).slice().reverse();
  return `<div class="seg">${[['baru', 'Baru'], ['diperbaiki', 'Diperbaiki'], ['ditolak', 'Ditolak'], ['', 'Semua']].map(t => `<button class="${st === t[0] ? 'on' : ''}" data-act="stLap" data-v="${t[0]}">${t[1]} (${t[0] ? rows.filter(r => r.status === t[0]).length : rows.length})</button>`).join('')}</div>
  <div class="col gap2">${list.map(r => `<div class="card row wrap gap3"><div class="f1" style="min-width:240px"><div class="row wrap gap2"><span class="chip">${esc(r.tipe_item)}</span><span class="chip amber">${esc(r.jenis)}</span>${stChip(r.status)}<span class="tiny muted">${fRel(r.waktu)}</span></div>
    <p class="mt2">${esc(r.keterangan || '(tanpa keterangan)')}</p><div class="tiny muted mt1">Item: ${esc(r.item_id)} · member ${esc(r.member_id)}${r.catatan_admin ? ' · catatan: ' + esc(r.catatan_admin) : ''}</div></div>
    <div class="row gap2">${r.tipe_item === 'soal' || r.tipe_item === 'pembahasan' ? `<button class="btn btn-light btn-sm" data-act="bukaItemLap" data-id="${esc(r.item_id)}">${ic('edit')} Buka soal</button>` : r.tipe_item === 'kosakata' ? `<button class="btn btn-light btn-sm" data-act="bukaKosaLap" data-id="${esc(r.item_id)}">${ic('edit')} Buka kata</button>` : ''}
    ${r.status === 'baru' ? `<button class="btn btn-ok btn-sm" data-act="tanganiLap" data-id="${esc(r.id)}" data-s="diperbaiki">Diperbaiki</button><button class="btn btn-bad btn-sm" data-act="tanganiLap" data-id="${esc(r.id)}" data-s="ditolak">Tolak</button>` : ''}</div></div>`).join('') || '<div class="card empty">Tidak ada laporan.</div>'}</div>`;
};
ACT.stLap = el => { S.ui.st_lap = el.dataset.v; render(false); };
ACT.bukaItemLap = async el => { if (!S.ad.BankSoal) S.ad.BankSoal = await API.call('a.list', { sheet: 'BankSoal' }); ACT.editAd({ dataset: { k: 'banksoal', id: el.dataset.id } }); };
ACT.bukaKosaLap = async el => { if (!S.ad.Kosakata) S.ad.Kosakata = await API.call('a.list', { sheet: 'Kosakata' }); ACT.editAd({ dataset: { k: 'kosakata', id: el.dataset.id } }); };
ACT.tanganiLap = el => { modal(`<form data-form="tanganiLap"><input type="hidden" name="id" value="${esc(el.dataset.id)}"><input type="hidden" name="status" value="${esc(el.dataset.s)}"><div class="fld"><label>Catatan admin</label><textarea class="inp" name="catatan" rows="3"></textarea></div>${el.dataset.s === 'diperbaiki' ? '<label class="chk mb3"><input type="checkbox" name="kirim_wa"><span>Kirim WA "Terima kasih, soal sudah diperbaiki" ke pelapor</span></label>' : ''}<button class="btn btn-primary btn-block" type="submit">Simpan</button></form>`, { title: el.dataset.s === 'diperbaiki' ? 'Tandai diperbaiki' : 'Tolak laporan' }); };
FORM.tanganiLap = (f, d) => kunciTombol(f, async () => { try { await API.call('a.lapor.update', Object.assign(d, { kirim_wa: d.kirim_wa ? 'ya' : '' })); const r = S.ad.LaporanSoal.find(x => x.id === d.id); if (r) { r.status = d.status; r.catatan_admin = d.catatan; } closeModal(); toast('Laporan diperbarui'); muatAdmin(); render(false); } catch (e) { toast(e.message, 'err'); } });

/* ---------- Export ---------- */
R['a/export'] = () => {
  S.ui.title = 'Export'; const A = S.adm || {};
  return `<div class="card" style="max-width:640px"><h3>Export data ke Excel (CSV)</h3><p class="small muted mt1">File CSV UTF-8 bisa langsung dibuka di Excel / Google Sheets.</p>
    <form data-form="export" class="mt4"><div class="fld"><label>Data</label><select class="inp" name="sheet">${[['Leads', 'Leads'], ['Member', 'Member'], ['Pembayaran', 'Pembayaran'], ['HasilKuis', 'Hasil kuis / 模擬試験'], ['Progres', 'Progres belajar'], ['ProgresKosakata', 'Progres kosakata'], ['Kontak', 'Kontak CRM'], ['Interaksi', 'Interaksi CRM'], ['LaporanSoal', 'Laporan soal'], ['Kampanye', 'Kampanye']].map(x => `<option value="${x[0]}">${x[1]}</option>`).join('')}</select></div>
    <div class="grid g2" style="gap:0 12px"><div class="fld"><label>Dari</label><input class="inp" type="date" name="dari"></div><div class="fld"><label>Sampai</label><input class="inp" type="date" name="sampai"></div></div>
    <div class="fld"><label>Angkatan (khusus Member)</label><select class="inp" name="angkatan"><option value="">Semua</option>${(A.jadwal || []).map(j => `<option value="${esc(j.ujian_ke)}">${esc(j.nama_angkatan)}</option>`).join('')}</select></div>
    <button class="btn btn-primary" type="submit">${ic('download')} Unduh CSV</button></form></div>`;
};
FORM.export = (f, d) => kunciTombol(f, async () => { try { const r = await API.call('a.export', d, { timeout: 90000 }); unduhCSV(r.sheet + '-' + new Date().toISOString().slice(0, 10), r.rows); toast(r.rows.length + ' baris diexport'); } catch (e) { toast(e.message, 'err'); } });

/* ---------- Antrean notifikasi ---------- */
R['a/antrean'] = () => {
  S.ui.title = 'Antrean Notifikasi'; const d = adData('', 'a.antrean', {}, '__antrean'); if (!d || !d.ringkas) return skelTbl();
  return `<div class="grid g4 kpi">${Object.keys(d.ringkas).map(k => `<div class="card"><span class="tiny muted">${k}</span><b>${d.ringkas[k]}</b></div>`).join('')}</div>
    <div class="row-b"><p class="small muted">Dikirim otomatis tiap 5 menit dengan jeda acak (anti-blokir). Gagal dicoba ulang maksimal 3×.</p><button class="btn btn-primary btn-sm" data-act="prosesAntrean">${ic('send')} Proses sekarang</button></div>
    <div class="tbl-wrap"><table class="tbl"><tr><th>Waktu</th><th>Kanal</th><th>Tujuan</th><th>Event</th><th>Status</th><th>Respon</th><th>Pesan</th></tr>${d.terbaru.map(r => `<tr><td class="small">${fRel(r.waktu)}</td><td>${esc(r.kanal)}</td><td class="small">${esc(r.tujuan)}</td><td class="small">${esc(r.event)}</td><td>${stChip(r.status)}</td><td class="tiny">${esc(r.respon)}</td><td class="tiny" style="max-width:280px">${esc(String(r.pesan).slice(0, 120))}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Antrean kosong.</td></tr>'}</table></div>`;
};
ACT.prosesAntrean = async () => { try { S.ad.__antrean = await API.call('a.antrean', { proses: true }, { timeout: 60000 }); toast('Antrean diproses'); render(false); } catch (e) { toast(e.message, 'err'); } };

/* ---------- Log ---------- */
R['a/log'] = () => {
  S.ui.title = 'Log Aktivitas'; if (!isSU()) return '<div class="card empty">Khusus Superadmin.</div>';
  const rows = adData('', 'a.log', {}, '__log'); if (!rows) return skelTbl();
  return `<div class="tbl-wrap"><table class="tbl"><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Target</th></tr>${rows.map(r => `<tr><td class="small nowrap">${fRel(r.waktu)}</td><td class="small">${esc(r.pengguna)}</td><td>${esc(r.aksi)}</td><td class="small">${esc(r.target)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Belum ada log.</td></tr>'}</table></div>`;
};

/* ---------- Pengaturan (Superadmin) ---------- */
R['a/pengaturan'] = () => {
  S.ui.title = 'Pengaturan'; if (!isSU()) return '<div class="card empty">Khusus Superadmin.</div>';
  const d = adData('', 'a.setting.get', {}, '__setting'); if (!d || !d.setting) return skelTbl();
  const s = d.setting, pkt = (S.adm && S.adm.paket_soal) || [], inp = (k, l, t = 'text', h = '') => `<div class="fld"><label>${l}</label>${t === 'textarea' ? `<textarea class="inp" name="${k}" rows="2">${esc(s[k])}</textarea>` : `<input class="inp" type="${t}" name="${k}" value="${esc(s[k])}">`}${h ? `<span class="hint">${h}</span>` : ''}</div>`;
  const yn = (k, l) => `<label class="chk mb2"><input type="checkbox" name="${k}" ${ya(s[k]) ? 'checked' : ''}><span>${l}</span></label>`;
  return `<form data-form="simpanSetting" class="col gap4">
    <div class="grid g2" style="align-items:start"><div class="card"><h3 class="mb3">${ic('palette')} Identitas & Alamat</h3>${inp('NAMA_BRAND', 'Nama brand')}${inp('TAGLINE', 'Tagline')}${inp('LOGO_URL', 'URL logo (PNG transparan)', 'text', 'Kosongkan untuk memakai logo bawaan')}${inp('ALAMAT_WEB', 'Alamat web', 'text', 'mis. https://goukakupedia.github.io — dipakai di template WA')}${inp('VIDEO_PROFIL_YT', 'ID video profil YouTube')}${inp('TIKTOK', 'TikTok')}${inp('INSTAGRAM', 'Instagram')}${inp('STAT_SOAL_DIBAHAS', 'Angka "soal dibahas" di halaman depan', 'number')}</div>
      <div class="card"><h3 class="mb3">${ic('event')} Ujian & Belajar</h3><div class="fld"><label>Angkatan utama (countdown halaman depan)</label><select class="inp" name="ANGKATAN_UTAMA">${d.jadwal.map(j => `<option value="${esc(j.ujian_ke)}" ${String(j.ujian_ke) === String(s.ANGKATAN_UTAMA) ? 'selected' : ''}>${esc(j.nama_angkatan)}</option>`).join('')}</select><span class="hint">Kelola daftar angkatan di menu Jadwal Ujian</span></div>
        ${inp('GARIS_AMAN', 'Garis lulus resmi (%)', 'number')}${inp('TARGET_AMAN', 'Target aman Goukaku (%)', 'number')}${inp('LIMIT_COBA_HARIAN', 'Batas Coba Gratis per nomor per hari', 'number')}${inp('LIMIT_LAPOR_HARIAN', 'Batas laporan soal per member per hari', 'number')}
        <h3 class="mb3 mt4">${ic('support_agent')} Kontak admin</h3>${inp('WA_ADMIN', 'No WA admin', 'text', 'Format 62…')}${inp('EMAIL_ADMIN', 'Email admin', 'email')}</div></div>
    <div class="card"><h3 class="mb3">${ic('sentiment_satisfied')} Pesan semangat per fase</h3><div class="grid g2" style="gap:0 14px">${inp('FASE_90', '> 90 hari', 'textarea')}${inp('FASE_30', '30–90 hari', 'textarea')}${inp('FASE_7', '7–30 hari', 'textarea')}${inp('FASE_1', '< 7 hari', 'textarea')}${inp('FASE_H', 'Hari H', 'textarea')}</div></div>
    <div class="card"><h3 class="mb3">${ic('home')} Halaman depan & Simulasi Gratis</h3>
      <div class="fld"><label>Gambar kotak 科目 (hero)</label><div class="row gap2"><input class="inp f1" name="GAMBAR_KOTAK_HERO" value="${esc(s.GAMBAR_KOTAK_HERO || '')}" placeholder="Unggah gambar"><label class="btn btn-light btn-sm">${ic('upload')} Unggah<input type="file" accept="image/*" hidden data-up="GAMBAR_KOTAK_HERO" data-folder="publik"></label></div><span class="hint">Disarankan 1200 × 850 px, JPG/PNG, maks. 2 MB</span></div>
      <div class="fld"><label>Paket soal Simulasi Gratis</label>${pkt.length ? `<select class="inp" name="PAKET_COBA_ID"><option value="">— pilih paket —</option>${pkt.map(p => `<option value="${esc(p.id)}" ${String(p.id) === String(s.PAKET_COBA_ID) ? 'selected' : ''}>${esc(plainJP(p.nama))}</option>`).join('')}</select>` : `<input class="inp" name="PAKET_COBA_ID" value="${esc(s.PAKET_COBA_ID || '')}">`}<span class="hint">Paket khusus "Coba" berisi 125 soal (sesi 午前 dan 午後)</span></div>
      <div class="fld"><label>File PDF simulasi (bisa diunduh gratis)</label><div class="row gap2"><input class="inp f1" name="PDF_COBA_URL" value="${esc(s.PDF_COBA_URL || '')}" placeholder="Unggah PDF"><label class="btn btn-light btn-sm">${ic('upload')} Unggah PDF<input type="file" accept="application/pdf" hidden data-up="PDF_COBA_URL" data-folder="publik"></label></div></div>
    </div>
    <div class="card"><h3 class="mb3">${ic('visibility')} Tampilan angka</h3><label class="chk mb2"><input type="checkbox" name="TAMPIL_STAT_HALAMAN" ${s.TAMPIL_STAT_HALAMAN === 'tidak' ? '' : 'checked'}><span>Tampilkan angka di halaman depan (Murid, Lulus, Soal dibahas)</span></label><label class="chk mb2"><input type="checkbox" name="TAMPIL_STAT_PENGAJAR" ${s.TAMPIL_STAT_PENGAJAR === 'tidak' ? '' : 'checked'}><span>Tampilkan Murid diajar &amp; Murid lulus di Kenali Pengajarmu</span></label></div>
    <div class="card"><h3 class="mb3">${ic('notifications_active')} Notifikasi</h3><div class="row wrap gap4">${yn('NOTIF_WA', 'WhatsApp (Fonnte) aktif')}${yn('NOTIF_EMAIL', 'Email cadangan aktif')}${yn('NOTIF_SENIN', 'WA ringkasan target tiap Senin')}</div>
      <div class="grid g3" style="gap:0 14px">${inp('BLAST_JEDA_MIN', 'Jeda blast min (detik)', 'number')}${inp('BLAST_JEDA_MAKS', 'Jeda blast maks (detik)', 'number')}${inp('BLAST_BATAS_HARIAN', 'Batas kampanye per hari', 'number')}</div>
      <div class="tiny muted mb3">Kuota email tersisa hari ini: ${d.email_kuota === null ? '-' : d.email_kuota}. Variabel template: {nama} {paket} {angkatan} {tanggal_ujian} {link_login} {judul_kelas} {jam_kelas} {sisa_hari} {target_minggu_ini} {status_jadwal} {kode}</div>
      <div class="acc">${Object.keys(d.event).map(k => { const e = d.event[k]; return `<details><summary><span class="row"><input type="checkbox" name="NOTIF_EV_${k}" ${e.aktif ? 'checked' : ''} data-ev="1" style="width:18px;height:18px;accent-color:var(--c-primary)"> ${esc(e.label)}</span>${ic('expand_more')}</summary><div class="acc-b"><textarea class="inp" name="TPL_${k}" rows="4">${esc(e.template)}</textarea></div></details>`; }).join('')}</div></div>
    <div class="grid g2" style="align-items:start"><div class="card"><h3 class="mb3">${ic('key')} Rahasia (Script Properties)</h3>
        <div class="fld"><label>Token Fonnte</label><input class="inp" name="R_FONNTE_TOKEN" value="${esc(d.rahasia.FONNTE_TOKEN)}" autocomplete="off"></div>
        <div class="fld"><label>Kunci bersama webhook Lynk (Cloudflare Worker)</label><input class="inp" name="R_SHARED_KEY" value="${esc(d.rahasia.SHARED_KEY)}" autocomplete="off"></div>
        <div class="fld"><label>Token webhook Fonnte</label><input class="inp" name="R_FONNTE_HOOK_TOKEN" value="${esc(d.rahasia.FONNTE_HOOK_TOKEN)}" autocomplete="off"></div>
        <button type="button" class="btn btn-light btn-sm" data-act="cekFonnte">${ic('wifi_tethering')} Cek koneksi Fonnte</button>
        <div class="tiny muted mt3">URL Web App: <code>${esc(d.url_exec || '(deploy dulu)')}</code><br>Webhook Fonnte: <code style="word-break:break-all">${esc(d.hook_fonnte)}</code>${d.catatan_rahasia ? `<br>${esc(d.catatan_rahasia)}` : ''}</div></div>
      <div class="card"><h3 class="mb3">${ic('backup')} Backup & Sistem</h3><div class="small">Backup terakhir: <b>${s.BACKUP_TERAKHIR ? fWaktu(s.BACKUP_TERAKHIR) : 'belum pernah'}</b> · ${stChip(String(s.BACKUP_STATUS || '-').split(':')[0])}</div>
        ${inp('BACKUP_SIMPAN_HARI', 'Simpan backup (hari)', 'number')}
        <div class="row wrap gap2"><button type="button" class="btn btn-light btn-sm" data-act="backupNow">${ic('backup')} Backup sekarang</button><button type="button" class="btn btn-light btn-sm" data-act="pasangTrigger">${ic('schedule')} Pasang ulang trigger</button></div>
        <div class="tiny muted mt2">Trigger aktif: ${d.triggers.map(esc).join(', ') || '-'}</div>
        <details class="mt3"><summary class="small bold">Cara memulihkan dari backup</summary><ol class="small muted"><li>Buka folder Drive “Goukaku Pedia ID/Backup”.</li><li>Salin ID spreadsheet backup yang dipilih.</li><li>Di editor Apps Script → Project Settings → Script Properties → ubah <code>SS_ID</code> ke ID backup.</li><li>Muat ulang aplikasi.</li></ol></details>
        <div class="divider"></div><b class="small">Data dummy</b><div class="row wrap gap2 mt2"><button type="button" class="btn btn-light btn-sm" data-act="dummy" data-a="isi">Isi data dummy</button><button type="button" class="btn btn-bad btn-sm" data-act="dummy" data-a="hapus">Hapus semua data dummy</button></div></div></div>
    <div class="row" style="position:sticky;bottom:12px;justify-content:flex-end"><button class="btn btn-primary" type="submit" style="box-shadow:0 8px 24px rgba(4,28,162,.35)">${ic('save')} Simpan Pengaturan</button></div></form>`;
};
FORM.simpanSetting = (f, d) => kunciTombol(f, async () => {
  const setting = {}, rahasia = {};
  Object.keys(d).forEach(k => { if (k.indexOf('R_') === 0) rahasia[k.slice(2)] = d[k]; else if (/^(NOTIF_WA|NOTIF_EMAIL|NOTIF_SENIN|TAMPIL_STAT_HALAMAN|TAMPIL_STAT_PENGAJAR)$/.test(k)) setting[k] = d[k] ? 'ya' : 'tidak'; else if (k.indexOf('NOTIF_EV_') === 0) setting[k] = d[k] ? 'ya' : 'tidak'; else setting[k] = d[k]; });
  try { S.ad.__setting = await API.call('a.setting.save', { setting, rahasia }); toast('Pengaturan tersimpan ✓'); render(false); } catch (e) { toast(e.message, 'err'); }
});
ACT.cekFonnte = async () => { try { const r = await API.call('a.fonnte.cek', {}); modal(`<pre style="white-space:pre-wrap;font-size:12px">${esc(JSON.stringify(r, null, 2))}</pre>`, { title: 'Status Fonnte' }); } catch (e) { toast(e.message, 'err'); } };
ACT.backupNow = async el => { el.classList.add('loading'); try { const r = await API.call('a.backup.now', {}, { timeout: 120000 }); toast(r.status === 'berhasil' ? 'Backup berhasil: ' + r.nama : 'Backup gagal: ' + r.error, r.status === 'berhasil' ? 'ok' : 'err'); S.ad.__setting = undefined; render(false); } catch (e) { toast(e.message, 'err'); } finally { el.classList.remove('loading'); } };
ACT.pasangTrigger = async () => { try { await API.call('a.trigger.pasang', {}); toast('Trigger terpasang'); S.ad.__setting = undefined; render(false); } catch (e) { toast(e.message, 'err'); } };
ACT.dummy = async el => { const h = el.dataset.a === 'hapus'; if (!await confirmBox(h ? 'Hapus SEMUA data dummy (id berawalan DMY-)? Lakukan sebelum go-live.' : 'Isi data dummy contoh?', h ? 'Hapus' : 'Isi', h)) return; try { await API.call('a.dummy', { aksi: el.dataset.a }, { timeout: 180000 }); toast('Selesai'); S.ad = {}; Object.keys(localStorage).filter(k => k.startsWith('gp_ad_')).forEach(k => LS.del(k)); muatAdmin(); } catch (e) { toast(e.message, 'err'); } };

/* ---------- Migrasi dari aplikasi lama ---------- */
R['a/migrasi'] = () => {
  S.ui.title = 'Migrasi Data'; if (!isSU()) return '<div class="card empty">Khusus Superadmin.</div>';
  const M = S.ui.mig || {};
  return `<div class="card"><h3>Migrasi dari spreadsheet aplikasi lama</h3><p class="small muted mt1">Spreadsheet lama hanya <b>dibaca</b>. Kolom dicocokkan berdasarkan nama header. Aman diulang (upsert). Jalankan <b>Pindai</b> dulu, lalu <b>Jalankan</b>. Ulangi sesaat sebelum go-live untuk menangkap data terbaru (delta-sync).</p>
    <form data-form="migSumber" class="row wrap gap2 mt3"><input class="inp f1" name="sumber" placeholder="ID atau URL spreadsheet lama" value="${esc(M.sumber || '')}" required><button class="btn btn-primary" type="submit">Baca sheet</button></form></div>
  ${M.info ? `<div class="card"><h3 class="mb3">Peta sheet: ${esc(M.info.judul)}</h3><div class="col gap2" id="migPeta">${M.info.sheets.map((s, i) => `<div class="row wrap gap2" style="border-bottom:1px solid var(--c-line);padding-bottom:8px"><label class="chk" style="min-width:220px"><input type="checkbox" data-mig="${i}" ${M.pilih && M.pilih[i] ? 'checked' : ''}><span><b>${esc(s.nama)}</b> <span class="tiny muted">${s.baris} baris</span><br><span class="tiny muted">${s.header.slice(0, 8).map(esc).join(', ')}…</span></span></label>
      <span>${ic('arrow_forward')}</span><select class="inp" style="max-width:220px" data-ke="${i}"><option value="">— target —</option>${['Member', 'Leads', 'Kontak', 'Interaksi', 'HasilKuis', 'Pembayaran', 'Kosakata', 'BankSoal', 'Materi', 'Testimoni', 'BuktiLulus', 'FAQ'].map(t => `<option ${guessTarget(s.nama) === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <input class="inp" style="max-width:150px" placeholder="kunci (auto)" data-kunci="${i}"></div>`).join('')}</div>
    <div class="row gap2 mt3"><button class="btn btn-light" data-act="migJalan" data-dry="1">${ic('search')} Pindai (dry-run)</button><button class="btn btn-red" data-act="migJalan" data-dry="0">${ic('play_arrow')} Jalankan migrasi</button></div></div>` : ''}
  ${M.hasil ? `<div class="card"><h3 class="mb3">${M.hasil.dry ? 'Hasil pindai (belum ditulis)' : 'Hasil migrasi'}</h3><div class="tbl-wrap" style="box-shadow:none"><table class="tbl"><tr><th>Dari</th><th>Ke</th><th>Kunci</th><th>Tambah</th><th>Ubah</th><th>Lewati</th><th>Kolom cocok</th></tr>${M.hasil.laporan.map(l => `<tr><td>${esc(l.dari)}</td><td>${esc(l.ke)}</td><td>${esc(l.kunci || '')}</td><td>${l.error ? `<span style="color:var(--c-bad)">${esc(l.error)}</span>` : l.tambah}</td><td>${l.ubah || 0}</td><td>${l.lewati || 0}</td><td class="tiny">${(l.kolom_cocok || []).map(esc).join(', ')}</td></tr>`).join('')}</table></div></div>` : ''}`;
};
function guessTarget(n) { n = String(n).toLowerCase(); return /member|siswa|murid|user/.test(n) ? 'Member' : /lead|calon|daftar/.test(n) ? 'Leads' : /kontak|crm/.test(n) ? 'Kontak' : /hasil|nilai|skor/.test(n) ? 'HasilKuis' : /bayar|transaksi/.test(n) ? 'Pembayaran' : /kosa|vocab/.test(n) ? 'Kosakata' : /soal/.test(n) ? 'BankSoal' : ''; }
FORM.migSumber = (f, d) => kunciTombol(f, async () => { try { const info = await API.call('a.migrasi.sheets', { sumber: d.sumber }); S.ui.mig = { sumber: d.sumber, info, pilih: {} }; render(false); } catch (e) { toast(e.message, 'err'); } });
ACT.migJalan = async el => {
  const M = S.ui.mig, dry = el.dataset.dry === '1', peta = [];
  $$('[data-mig]').forEach(c => { const i = c.dataset.mig; M.pilih[i] = c.checked; const ke = $(`[data-ke="${i}"]`).value; if (c.checked && ke) peta.push({ dari: M.info.sheets[i].nama, ke, kunci: $(`[data-kunci="${i}"]`).value || '' }); });
  if (!peta.length) return toast('Centang sheet dan pilih target', 'warn');
  if (!dry && !await confirmBox('Tulis data ke spreadsheet aplikasi baru sekarang?', 'Jalankan', true)) return;
  el.classList.add('loading');
  try { M.hasil = await API.call('a.migrasi.jalankan', { sumber: M.sumber, peta, dry }, { timeout: 330000 }); render(false); toast(dry ? 'Pindai selesai' : 'Migrasi selesai'); } catch (e) { toast(e.message, 'err'); } finally { el.classList.remove('loading'); }
};
/* ============================================================================
 * BOOT: render instan dari cache → muat data di latar belakang
 * ========================================================================== */
(function boot() {
  const h = parseHash();
  if (S.auth && S.auth.role === 'member') S.boot = LS.get('gp_boot_' + S.auth.email);
  if (S.auth && (S.auth.role === 'admin' || S.auth.role === 'superadmin')) S.adm = LS.get('gp_adm');
  if (S.boot) recalcLocal();
  const awal = S.auth ? (S.auth.role === 'member' ? 'm/beranda' : 'a/ringkasan') : 'home';
  S.route = h.route || awal; S.params = h.params || {};
  if (S.route === 'm/kuis') S.quiz = LS.get('gp_quiz');
  if (S.route === 'daftar' && LS.get('gp_daftar') && h.params.id === 'ok') S.daftarOk = LS.get('gp_daftar');
  render(true);
  // Alamat khusus admin: …/?admin atau …/#admin langsung ke form login admin
  if (!S.auth && /[?&]admin(=|&|$)/.test(location.search) && S.route !== 'admin') go('admin', {}, { replace: true });
  // Latar belakang (tidak menahan tampilan)
  muatPublik();
  if (S.auth && S.auth.role === 'member') { muatBoot(!!S.boot); OB.flush(); }
  if (S.auth && S.auth.role !== 'member' && S.auth.role) muatAdmin();
  try {
    if (!sessionStorage.getItem('gp_kj')) {
      sessionStorage.setItem('gp_kj', '1');
      const q = new URLSearchParams(location.search), ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
      const sumber = q.get('src') || q.get('utm_source') || (/tiktok/.test(ref) ? 'tiktok' : /instagram/.test(ref) ? 'instagram' : /whatsapp|wa\.me/.test(ref) ? 'whatsapp' : ref && ref.indexOf('google') < 0 ? ref : 'langsung');
      idle(() => API.call('p.kunjungan', { sumber }, { silent: true }).catch(() => { }));
    }
  } catch (e) { }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => { });
  syncDot();
  window.GP_READY = true;
})();
/* PENANDA AKHIR FILE — jangan dihapus */
window.GP_JS_END = true;
