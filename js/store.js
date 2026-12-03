/* Centurion Golf Estate Convenience: core state, persistence, helpers, sheets, photos.
   Everything is offline-first: localStorage for data, IndexedDB for photos. */
(function () {
  const QS = window.QS = { acts: {}, forms: {}, views: {}, nav: { tab: 'today', page: 'home', params: {} }, user: null, stack: [] };
  QS.APP_NAME = 'Centurion Golf Estate Convenience';
  QS.APP_SHORT = 'Centurion Convenience';
  const KEY = 'qso-data-v1';
  const SESSION = 'qso-session-v1';

  // ---------- helpers ----------
  const pad = n => String(n).padStart(2, '0');
  QS.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  QS.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  QS.dk = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  QS.hm = ts => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  QS.dfmt = k => { if (!k) return ''; const [y, m, d] = String(k).slice(0, 10).split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
  QS.dtfmt = ts => `${QS.dfmt(QS.dk(new Date(ts)))} ${QS.hm(ts)}`;
  QS.at = (dateKey, hhmm) => { const [y, m, d] = dateKey.split('-').map(Number); const [h, mi] = hhmm.split(':').map(Number); return new Date(y, m - 1, d, h, mi, 0, 0).getTime(); };
  QS.addDays = (k, n) => { const [y, m, d] = k.split('-').map(Number); return QS.dk(new Date(y, m - 1, d + n)); };
  QS.daysBetween = (a, b) => Math.round((QS.at(b, '12:00') - QS.at(a, '12:00')) / 86400000);
  QS.weekNo = (k = QS.dk()) => { const [y, m, d] = k.split('-').map(Number); return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(1970, 0, 5)) / (7 * 86400000)); };
  QS.dow = (k = QS.dk()) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };
  QS.num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  QS.money = n => 'R' + (Math.round((n || 0) * 100) / 100).toFixed(2);
  QS.q = n => Math.round((n || 0) * 1000) / 1000;
  QS.hash = s => { let h = 5381; for (const c of String(s)) h = ((h << 5) + h + c.charCodeAt(0)) | 0; return Math.abs(h); };

  // ---------- state ----------
  QS.defaults = () => ({
    v: 1, setup: false,
    settings: {
      shopName: '', expiryWarnDays: 3, thawHours: 24, milkDays: 3, overdueMin: 60,
      expiredLocation: 'the red "EXPIRED GOODS" bin in the storeroom, next to the back door',
      shifts: { day: ['06:00', '14:00'], evening: ['14:00', '22:00'], night: ['22:00', '06:00'] },
      cashupTolerance: 10, orderCoverDays: 7,
    },
    users: [], sections: [], products: [], batches: [], counts: [], waste: [], events: [], invoices: [],
    targets: [], temps: [], thaws: [], milk: [], clean: [], cleanDone: [], hygiene: [], tasks: [], taskDone: {},
    leave: [], calls: [], clock: [], docs: [], maint: [], notices: [], noticeAck: {}, rules: {},
    roster: {}, cashups: [], swaps: [], orders: [], training: [], pest: [], notified: {},
    coffeeClean: [], coffeeChecklist: [], hygieneChecklist: [], absence: {},
  });
  QS.state = QS.defaults();
  QS.load = () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const d = QS.defaults(), j = JSON.parse(raw); QS.state = Object.assign(d, j); QS.state.settings = Object.assign({}, d.settings, j.settings || {}); }
    } catch (e) { console.error('load failed', e); }
  };
  let saveT = null;
  QS.save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(QS.saveNow, 150);
  };
  QS.saveNow = () => {
    try { localStorage.setItem(KEY, JSON.stringify(QS.state)); }
    catch (e) { QS.toast('Storage is full. Download a backup in Office > Backup.'); }
  };
  QS.reset = () => { localStorage.removeItem(KEY); localStorage.removeItem(SESSION); QS.state = QS.defaults(); };
  QS.session = {
    get: () => { try { return JSON.parse(sessionStorage.getItem(SESSION)); } catch { return null; } },
    set: v => v ? sessionStorage.setItem(SESSION, JSON.stringify(v)) : sessionStorage.removeItem(SESSION),
  };

  // ---------- lookups ----------
  QS.byId = (arr, id) => arr.find(x => x.id === id);
  QS.userName = id => (QS.byId(QS.state.users, id) || {}).name || 'Unknown';
  QS.sectionName = id => (QS.byId(QS.state.sections, id) || {}).name || '';
  QS.role = () => (QS.user && QS.user.role) || null;
  QS.isMgr = () => QS.role() === 'manager';
  QS.roleLabel = r => ({ manager: 'Manager', merch: 'Merchandiser', cashier: 'Cashier', baker: 'Baker' }[r] || r);
  QS.shiftOf = hhmm => {
    const t = hhmm, s = QS.state.settings.shifts;
    const within = ([a, b]) => a <= b ? (t >= a && t < b) : (t >= a || t < b);
    for (const k of ['day', 'evening', 'night']) if (within(s[k])) return k;
    return 'day';
  };
  QS.event = (e) => { QS.state.events.push(Object.assign({ id: QS.uid(), ts: Date.now(), userId: QS.user ? QS.user.id : null }, e)); };

  // ---------- UI helpers ----------
  QS.toast = msg => {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false; try { navigator.vibrate && navigator.vibrate(15); } catch { }
    clearTimeout(QS._tt); QS._tt = setTimeout(() => { t.hidden = true; }, 2800);
  };
  QS.sheet = (title, html) => {
    const w = document.getElementById('sheet');
    w.innerHTML = `<div class="sheet" role="dialog" aria-label="${QS.esc(title)}"><div class="head"><h2>${QS.esc(title)}</h2><button class="x" data-act="closeSheet" aria-label="Close">&times;</button></div>${html}</div>`;
    w.hidden = false;
    QS.hydratePhotos(w);
  };
  QS.closeSheet = () => { if (QS.onSheetClose) { const f = QS.onSheetClose; QS.onSheetClose = null; f(); } const w = document.getElementById('sheet'); w.hidden = true; w.innerHTML = ''; };
  QS.acts.closeSheet = () => QS.closeSheet();
  QS.chip = (cls, text) => `<span class="chip ${cls}">${QS.esc(text)}</span>`;

  // navigation
  QS.go = (tab, page = 'home', params = {}) => {
    QS.stack.push(Object.assign({}, QS.nav));
    QS.nav = { tab, page, params };
    QS.render();
    window.scrollTo(0, 0);
  };
  QS.tab = tab => { QS.stack = []; QS.nav = { tab, page: 'home', params: {} }; QS.render(); window.scrollTo(0, 0); };
  QS.back = () => { const p = QS.stack.pop(); if (p) { QS.nav = p; QS.render(); } else QS.tab(QS.nav.tab); };

  // ---------- photos (IndexedDB) ----------
  const idb = () => new Promise((res, rej) => {
    if (QS._idb) return res(QS._idb);
    const r = indexedDB.open('qso-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => { QS._idb = r.result; res(r.result); };
    r.onerror = () => rej(r.error);
  });
  QS.photo = {
    put: async (id, data) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('p', 'readwrite'); t.objectStore('p').put(data, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
    get: async id => { const db = await idb(); return new Promise((res, rej) => { const r = db.transaction('p').objectStore('p').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); }); },
    all: async () => { const db = await idb(); return new Promise((res, rej) => { const out = {}; const r = db.transaction('p').objectStore('p').openCursor(); r.onsuccess = () => { const c = r.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); }; r.onerror = () => rej(r.error); }); },
    clear: async () => { const db = await idb(); return new Promise(res => { const t = db.transaction('p', 'readwrite'); t.objectStore('p').clear(); t.oncomplete = res; }); },
  };
  function resize(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 900, k = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          res(c.toDataURL('image/jpeg', 0.7));
        };
        img.onerror = () => rej(new Error('bad image'));
        img.src = fr.result;
      };
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(file);
    });
  }
  // Opens the camera/gallery; resolves with a saved photo id (or null).
  QS.pickPhoto = () => new Promise(resolve => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = 'image/*'; i.setAttribute('capture', 'environment');
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return resolve(null);
      try { const id = QS.uid(); await QS.photo.put(id, await resize(f)); resolve(id); }
      catch { QS.toast('Could not read that photo'); resolve(null); }
    };
    i.click();
  });
  QS.hydratePhotos = (root = document) => {
    root.querySelectorAll('img[data-photo]').forEach(async img => {
      if (img.src && img.dataset.done) return;
      const d = await QS.photo.get(img.dataset.photo);
      if (d) { img.src = d; img.dataset.done = '1'; }
    });
  };
  QS.thumb = id => id ? `<img class="thumb" data-photo="${QS.esc(id)}" alt="photo">` : '';
  // A form field that holds a photo id in a hidden input.
  QS.photoField = (name, label, required) => `<label>${QS.esc(label)}${required ? ' *' : ''}</label>
    <input type="hidden" name="${name}" ${required ? 'data-required="1"' : ''}>
    <div class="row"><button type="button" class="btn sec sm" data-act="takePhoto" data-name="${name}">Take / add photo</button><span data-prev="${name}"></span></div>`;
  QS.acts.takePhoto = async el => {
    const form = el.closest('form'); const id = await QS.pickPhoto(); if (!id) return;
    form.elements[el.dataset.name].value = id;
    const prev = form.querySelector(`[data-prev="${el.dataset.name}"]`);
    prev.innerHTML = QS.thumb(id); QS.hydratePhotos(prev);
  };

  // ---------- delegation ----------
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const fn = QS.acts[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); } else console.warn('no act', el.dataset.act);
  });
  document.addEventListener('submit', e => {
    const f = e.target.closest('form[data-form]'); if (!f) return;
    e.preventDefault();
    for (const inp of f.querySelectorAll('[data-required]')) if (!inp.value) { QS.toast('A photo is needed for this'); return; }
    const fn = QS.forms[f.dataset.form];
    if (fn) fn(f, Object.fromEntries(new FormData(f).entries()));
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') QS.closeSheet(); });
})();
