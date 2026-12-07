/* Setup, login by name + PIN (salted SHA-256, throttled), auto-lock. */
(function () {
  const QS = window.QS;
  const IDLE_MS = 10 * 60 * 1000;
  let picked = null, failed = 0, lockedUntil = 0, idleT = null;

  async function sha(text) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
    }
    return 'h' + QS.hash(text); // fallback for non-secure contexts
  }
  QS.makeUser = async (name, role, shift, pin) => {
    const salt = QS.uid();
    return { id: QS.uid(), name, role, shift: shift || 'day', salt, pin: await sha(salt + pin), active: true };
  };
  QS.setPin = async (user, pin) => { user.salt = QS.uid(); user.pin = await sha(user.salt + pin); };

  QS.phoneQrHtml = () => `<div class="phoneqr"><div class="qrbox"><img src="icons/qr.svg" alt="QR code to open the app on a phone" width="150" height="150"></div><div><h2>Put this on your phone</h2><p class="muted">Scan with your phone camera, then choose Add to Home Screen (iPhone: use Safari) or Install app (Android).</p><p class="muted" style="word-break:break-all">keabetswe-reisiger.github.io/quickshop-ops</p></div></div>`;

  QS.authHtml = function () {
    const S = QS.state;
    if (!S.setup) {
      return `<div class="login"><span class="eyebrow">/ Stock · Food safety · Staff</span><h1>${QS.esc(QS.APP_NAME)}</h1>
        <p class="muted">Stock, food safety, staff and paperwork for the shop. Works without internet.</p>
        <div class="card"><h2>Set up your shop</h2>
          <form data-form="setup">
            <label>Shop name</label><input name="shop" required autocomplete="off" value="${QS.esc(QS.APP_NAME)}">
            <label>Manager name</label><input name="name" required autocomplete="off">
            <label>Manager PIN (4 to 8 digits)</label><input name="pin" class="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required>
            <label>Repeat PIN</label><input name="pin2" class="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required>
            <p class="muted">Add your staff and products afterwards in Office. Staff get their own PIN.</p>
            <button class="btn" type="submit">Create my shop</button>
          </form></div>
        <div class="card"><h2>Just looking?</h2><p class="muted">Load a demo shop with staff, products, batches and checks so you can click around. Manager PIN 1234, staff PIN 1111.</p>
          <button class="btn sec" data-act="demo">Try the demo shop</button></div>${QS.phoneQrHtml()}</div>`;
    }
    const users = S.users.filter(u => u.active !== false);
    const left = Math.ceil((lockedUntil - Date.now()) / 1000);
    const shop = QS.esc((S.settings && S.settings.shopName) || QS.APP_NAME);
    const head = `<span class="eyebrow">/ Sign in</span><h1>${shop}</h1>`;
    if (!picked || !QS.byId(S.users, picked)) {
      return `<div class="login signin">${head}
        <p class="muted">Who is working? Tap your name.</p>
        <div class="who">${users.map(u => `<button data-act="pickUser" data-id="${u.id}"><span class="av">${QS.esc(u.name.trim().charAt(0).toUpperCase())}</span><span><b>${QS.esc(u.name)}</b><br><span class="muted">${QS.roleLabel(u.role)}</span></span></button>`).join('')}</div>
        ${QS.installHtml ? QS.installHtml() : ''}${QS.phoneQrHtml()}</div>`;
    }
    const u = QS.byId(S.users, picked);
    const keys = ['1','2','3','4','5','6','7','8','9','C','0','⌫'].map(k => `<button type="button" class="key" data-act="key" data-k="${k}" ${left > 0 ? 'disabled' : ''} aria-label="${k === 'C' ? 'Clear' : k === '⌫' ? 'Delete' : k}">${k}</button>`).join('');
    return `<div class="login signin">${head}
      <div class="who1"><span class="av">${QS.esc(u.name.trim().charAt(0).toUpperCase())}</span><span><b>${QS.esc(u.name)}</b><br><span class="muted">${QS.roleLabel(u.role)}</span></span>
        <button type="button" class="link" data-act="notMe">Not you?</button></div>
      <form data-form="login"><label>Enter your PIN</label>
        <input name="pin" type="hidden" value="">
        <div class="dots" id="pindots" aria-live="polite"><i></i><i></i><i></i><i></i></div>
        <div class="keypad">${keys}</div>
        ${left > 0 ? `<div class="banner red">Too many tries. Wait ${left} seconds.</div>` : ''}
        <button class="btn" type="submit" ${left > 0 ? 'disabled' : ''}>Sign in</button>
        <p class="muted" style="text-align:center">Forgot your PIN? Ask the manager to reset it in Office.</p></form>
      ${QS.installHtml ? QS.installHtml() : ''}</div>`;
  };

  function pinSet(v) {
    const i = document.querySelector('form[data-form=login] input[name=pin]'); if (!i) return;
    i.value = v.slice(0, 8);
    const d = document.getElementById('pindots'); if (!d) return;
    const n = Math.max(4, i.value.length);
    d.innerHTML = Array.from({ length: n }, (_, k) => `<i class="${k < i.value.length ? 'on' : ''}"></i>`).join('');
  }
  QS.acts.key = el => {
    const i = document.querySelector('form[data-form=login] input[name=pin]'); if (!i) return;
    const k = el.dataset.k;
    pinSet(k === 'C' ? '' : k === '⌫' ? i.value.slice(0, -1) : i.value + k);
  };
  QS.acts.notMe = () => { picked = null; QS.render(); };
  document.addEventListener('keydown', e => {
    const i = document.querySelector('form[data-form=login] input[name=pin]'); if (!i || e.ctrlKey || e.metaKey) return;
    if (/^[0-9]$/.test(e.key)) pinSet(i.value + e.key);
    else if (e.key === 'Backspace') pinSet(i.value.slice(0, -1));
    else if (e.key === 'Escape') QS.acts.notMe();
    else if (e.key === 'Enter') { e.preventDefault(); i.form.requestSubmit(); }
  });

  QS.acts.pickUser = el => { picked = el.dataset.id; QS.render(); setTimeout(() => { const i = document.querySelector('input[name=pin]'); if (i) i.focus(); }, 30); };
  QS.acts.demo = async () => { await QS.seedDemo(); picked = null; QS.render(); QS.toast('Demo shop loaded'); };

  QS.forms.setup = async (f, d) => {
    if (d.pin !== d.pin2) return QS.toast('The two PINs do not match');
    const S = QS.state;
    QS.seedDefaults(S);
    S.settings.shopName = d.shop.trim();
    S.users.push(await QS.makeUser(d.name.trim(), 'manager', 'day', d.pin));
    QS.saveNow();
    QS.session.set({ id: S.users[0].id });
    QS.user = S.users[0];
    QS.afterLogin();
  };

  QS.forms.login = async (f, d) => {
    if (Date.now() < lockedUntil) return QS.render();
    const u = QS.byId(QS.state.users, picked);
    if (u && (await sha(u.salt + d.pin)) === u.pin) {
      failed = 0;
      QS.session.set({ id: u.id });
      QS.user = u; picked = null;
      QS.afterLogin();
    } else {
      failed++;
      if (failed >= 5) { lockedUntil = Date.now() + 60000; failed = 0; setTimeout(() => { if (!QS.user) QS.render(); }, 61000); }
      QS.toast('Wrong PIN');
      QS.render();
    }
  };

  QS.afterLogin = () => { QS.stack = []; QS.nav = { tab: 'today', page: 'home', params: {} }; resetIdle(); QS.render(); };
  QS.logout = () => { QS.session.set(null); QS.user = null; picked = null; clearTimeout(idleT); QS.closeSheet(); QS.render(); };
  QS.acts.logout = () => QS.logout();

  function resetIdle() { clearTimeout(idleT); if (QS.user) idleT = setTimeout(QS.logout, IDLE_MS); }
  ['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, resetIdle, { passive: true }));

  QS.restoreSession = () => {
    const s = QS.session.get();
    QS.user = s ? QS.byId(QS.state.users, s.id) || null : null;
    if (QS.user && QS.user.active === false) QS.user = null;
  };
})();
