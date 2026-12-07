/* Setup, login by name + password (salted SHA-256, throttled), auto-lock. */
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
  // ---- phone numbers: format as 082 123 4567, validate SA mobile, no duplicates ----
  QS.fmtPhone = v => {
    let d = String(v || '').replace(/\D/g, '');
    if (d.startsWith('27') && d.length > 10) d = '0' + d.slice(2);
    d = d.slice(0, 10);
    return d.length <= 3 ? d : d.length <= 6 ? d.slice(0, 3) + ' ' + d.slice(3) : d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  };
  // returns { ok, digits, msg }; blank is fine unless required
  QS.checkPhone = (raw, opts) => {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return opts && opts.required ? { ok: false, msg: 'Type a WhatsApp number' } : { ok: true, digits: '' };
    if (digits.length !== 10) return { ok: false, msg: 'The number must be exactly 10 digits' };
    if (!/^0[6-8]/.test(digits)) return { ok: false, msg: 'Please enter a valid South African mobile number' };
    const dup = QS.state.users.find(u => u.phone && u.phone.replace(/\D/g, '') === digits && u.id !== (opts && opts.exceptId));
    if (dup) return { ok: false, msg: 'This number is already registered to ' + dup.name };
    return { ok: true, digits };
  };
  document.addEventListener('input', e => {
    const t = e.target; if (t && t.matches && t.matches('input[data-phone]')) t.value = QS.fmtPhone(t.value);
  });

  // ---- names: clean, 2-50 chars, letters/spaces/hyphens/apostrophes, tidy capitals, no duplicates ----
  QS.checkName = (raw, opts) => {
    const name = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!name) return { ok: false, msg: 'Name is required' };
    if (name.length < 2) return { ok: false, msg: 'Name must be at least 2 characters' };
    if (name.length > 50) return { ok: false, msg: 'Name must be at most 50 characters' };
    if (!/^[\p{L}\s\-'’]+$/u.test(name)) return { ok: false, msg: 'Name can only contain letters, spaces, hyphens, and apostrophes' };
    // capitalise the first letter of each part; leave the rest (so McDonald stays McDonald)
    const tidy = name.replace(/(^|[\s\-'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    const dup = QS.state.users.find(u => u.name.toLowerCase() === tidy.toLowerCase() && u.id !== (opts && opts.exceptId));
    if (dup) return { ok: false, msg: 'Someone with this name already exists' };
    return { ok: true, name: tidy };
  };

  // ---- Password rule: 8-64 characters, at least one letter and one number, not a common one ----
  QS.checkPin = pw => {
    pw = String(pw || '');
    if (pw.length < 8) return 'The password must be at least 8 characters';
    if (pw.length > 64) return 'The password must be at most 64 characters';
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'The password needs at least one letter and one number';
    if (/^(.)\1+$/.test(pw)) return 'That password is too easy to guess. Pick another.';
    if (['password1', 'password123', 'qwerty123', 'abc12345', 'letmein1', 'welcome1', 'admin123', 'iloveyou1'].includes(pw.toLowerCase())) return 'That password is too common. Pick another.';
    return null;
  };

  // ---- Password generator: 12 random characters (no look-alikes), shown as xxxx-xxxx-xxxx ----
  QS.genPassword = () => {
    const L = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', D = '23456789', ALL = L + D;
    const rnd = n => { const a = new Uint32Array(1); let x; do { crypto.getRandomValues(a); x = a[0]; } while (x >= 4294967296 - (4294967296 % n)); return x % n; };
    let c; do { c = Array.from({ length: 12 }, () => ALL[rnd(ALL.length)]); } while (!c.some(x => D.includes(x)) || !c.some(x => L.includes(x)));
    return c.slice(0, 4).join('') + '-' + c.slice(4, 8).join('') + '-' + c.slice(8).join('');
  };
  QS.genBtnHtml = () => '<button type="button" class="btn sec" data-act="genPw" style="margin-top:10px">Generate a strong password</button><div class="genout"></div>';
  QS.acts.genPw = el => {
    const f = el.closest('form'); if (!f) return;
    const pw = QS.genPassword();
    ['pin', 'pin2'].forEach(n => { const i = f.querySelector('input[name=' + n + ']'); if (i) { i.value = pw; i.type = 'text'; } });
    const o = f.querySelector('.genout');
    if (o) o.innerHTML = `<p class="muted">Your new password: <b style="color:var(--ink);font-family:var(--mono,monospace)">${pw}</b> <button type="button" class="link" data-act="copyText" data-t="${pw}">Copy</button><br>Write it down or copy it before you save. It cannot be shown again.</p>`;
  };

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
            <label>Manager WhatsApp number (password reset codes are sent here)</label><input name="phone" type="tel" inputmode="tel" data-phone placeholder="e.g. 082 123 4567" required>
            <label>Manager password (8+ characters, with a letter and a number)</label><input name="pin" type="password" autocomplete="new-password" minlength="8" required>
            <label>Repeat password</label><input name="pin2" type="password" autocomplete="new-password" minlength="8" required>
            <p class="muted">Add your staff and products afterwards in Office. Staff get their own password.</p>
            ${QS.genBtnHtml()}
            <button class="btn" type="submit">Create my shop</button>
          </form></div>
        ${QS.phoneQrHtml()}</div>`;
    }
    const users = S.users.filter(u => u.active !== false);
    const left = Math.ceil((lockedUntil - Date.now()) / 1000);
    const shop = QS.esc((S.settings && S.settings.shopName) || QS.APP_NAME);
    const head = `<span class="eyebrow">/ Sign in</span><h1>${shop}</h1>`;
    if (!picked || !QS.byId(S.users, picked)) {
      return `<div class="login signin">${head}
        <p class="muted">Who is working? Tap your name.</p>
        <div class="who">${users.map(u => `<button data-act="pickUser" data-id="${u.id}"><span class="av">${QS.esc(u.name.trim().charAt(0).toUpperCase())}</span><span><b>${QS.esc(u.name)}</b><br><span class="muted">${QS.roleLabel(u.role)}</span></span></button>`).join('')}</div>
        ${QS.installHtml ? QS.installHtml() : ''}<button type="button" class="link" data-act="resetDevice" style="display:block;margin:18px auto 0;color:var(--muted,#999)">Reset this device</button>${QS.phoneQrHtml()}</div>`;
    }
    const u = QS.byId(S.users, picked);
    const keys = ['1','2','3','4','5','6','7','8','9','C','0','⌫'].map(k => `<button type="button" class="key" data-act="key" data-k="${k}" ${left > 0 ? 'disabled' : ''} aria-label="${k === 'C' ? 'Clear' : k === '⌫' ? 'Delete' : k}">${k}</button>`).join('');
    return `<div class="login signin">${head}
      <button type="button" class="link back" data-act="notMe">← Back to names</button>
      <div class="who1"><span class="av">${QS.esc(u.name.trim().charAt(0).toUpperCase())}</span><span><b>${QS.esc(u.name)}</b><br><span class="muted">${QS.roleLabel(u.role)}</span></span>
        </div>
      <form data-form="login"><label>Password</label>
        <div class="pwrow"><input name="pin" id="pw" type="password" autocomplete="current-password" ${left > 0 ? 'disabled' : ''} required autofocus>
          <button type="button" class="link" data-act="showPw">Show</button></div>
        ${left > 0 ? `<div class="banner red">Too many tries. Wait ${left} seconds.</div>` : ''}
        <button class="btn" type="submit" ${left > 0 ? 'disabled' : ''}>Sign in</button>
        <button type="button" class="link" data-act="forgot" style="display:block;margin:4px auto">Forgot your password?</button></form>
      ${QS.installHtml ? QS.installHtml() : ''}</div>`;
  };

  QS.acts.showPw = el => { const i = document.getElementById('pw'); if (!i) return; const show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.textContent = show ? 'Hide' : 'Show'; };
  // ---- PIN reset by WhatsApp code (no server: the code goes out through the WhatsApp on this device) ----
  let reset = null; // { uid, hash, exp, tries }
  const RESET_MIN = 15;
  const waNum = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '27' + d.slice(1); return d; };
  const maskNum = n => n.length > 6 ? n.slice(0, 4) + ' ••• ' + n.slice(-3) : n;
  function resetTarget(u) {
    if (u.phone) return u.phone;
    const m = QS.state.users.find(x => x.role === 'manager' && x.active !== false && x.phone);
    return m ? m.phone : '';
  }
  QS.acts.forgot = () => {
    const u = QS.byId(QS.state.users, picked); if (!u) return;
    const ph = waNum(resetTarget(u));
    if (ph.length < 10) return QS.sheet('Reset your password', `<p>No WhatsApp number is saved for ${QS.esc(u.name)} or for a manager yet.</p><p class="muted">Ask a manager to add it in Office, then Staff, then Edit. They can also set a new password for you there.</p>`);
    const who = u.phone ? 'your WhatsApp' : 'the manager\'s WhatsApp (' + QS.esc(QS.state.users.find(x => x.role === 'manager' && x.phone).name) + ')';
    QS.sheet('Reset your password', `<p>We will send a 6-digit code to ${who}: <b>${maskNum(ph)}</b>.</p>
      <button class="btn ok" data-act="sendCode">Send code on WhatsApp</button>
      <p class="muted">WhatsApp opens with the message typed in. Tap Send inside WhatsApp, then type the code here. The code works for 10 minutes.</p>`);
  };
  const codeSheet = url => QS.sheet('Enter the code', `<form data-form="resetPin">
      <p class="muted">WhatsApp should have opened with the message ready. <b>Tap Send in WhatsApp</b>, then type the code here. It works for ${RESET_MIN} minutes. <a href="${url}" target="_blank" rel="noopener" style="color:var(--gold)">Open WhatsApp again</a></p>
      <label>6-digit code from WhatsApp</label>
      <input name="code" class="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required>
      <label>New password (8+ characters, with a letter and a number)</label><input name="pin" type="password" autocomplete="new-password" minlength="8" required>
      <label>Repeat new password</label><input name="pin2" type="password" autocomplete="new-password" minlength="8" required>
      ${QS.genBtnHtml()}
      <button class="btn" type="submit" style="margin-top:12px">Set new password and sign in</button>
      <button type="button" class="link" data-act="sendCode" style="display:block;margin:8px auto">Send a new code</button></form>`);
  QS.acts.sendCode = () => {
    const u = QS.byId(QS.state.users, picked); if (!u) return;
    const n = waNum(resetTarget(u)); if (n.length < 10) return;
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    const text = `${(QS.state.settings && QS.state.settings.shopName) || QS.APP_NAME}: your password reset code for ${u.name} is ${code}. It works for ${RESET_MIN} minutes. Never share it with anyone.`;
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    // phone: wa.me opens the WhatsApp app; PC: go straight to WhatsApp Web (skips the two landing pages)
    const url = (mobile ? 'https://wa.me/' + n + '?' : 'https://web.whatsapp.com/send?phone=' + n + '&') + 'text=' + encodeURIComponent(text);
    // open WhatsApp straight away, inside the tap (browsers block it after any waiting); never navigate away from the app
    window.open(url, '_blank', 'noopener');
    codeSheet(url);
    sha('reset' + code).then(h => { reset = { uid: u.id, hash: h, exp: Date.now() + RESET_MIN * 60 * 1000, tries: 0 }; });
  };
  QS.forms.resetPin = async (f, d) => {
    const u = reset && QS.byId(QS.state.users, reset.uid);
    if (!u || Date.now() > reset.exp) { reset = null; return QS.toast('That code has expired. Ask for a new one.'); }
    if (d.pin !== d.pin2) return QS.toast('The two passwords do not match');
    const pe = QS.checkPin(d.pin); if (pe) return QS.toast(pe);
    if ((await sha('reset' + d.code.trim())) !== reset.hash) {
      if (++reset.tries >= 3) { reset = null; QS.closeSheet(); return QS.toast('Too many wrong codes. Ask for a new one.'); }
      return QS.toast('Wrong code');
    }
    await QS.setPin(u, d.pin); reset = null; QS.saveNow(); QS.closeSheet();
    QS.session.set({ id: u.id }); QS.user = u; picked = null; failed = 0; lockedUntil = 0;
    QS.afterLogin(); QS.toast('Password changed');
  };
  QS.acts.resetDevice = () => QS.sheet('Reset this device', `<p>This <b>erases everything saved on this device</b>: staff, passwords, stock, checks and photos. Other devices are not affected. It cannot be undone.</p>
    <form data-form="resetDevice"><label>Type RESET to confirm</label><input name="word" autocomplete="off" required>
    <button class="btn red" type="submit" style="margin-top:12px">Erase and start fresh</button></form>`);
  QS.forms.resetDevice = (f, d) => {
    if ((d.word || '').trim().toUpperCase() !== 'RESET') return QS.toast('Type RESET to confirm');
    QS.reset(); try { indexedDB.deleteDatabase('qso-photos'); } catch { }
    QS.closeSheet(); picked = null; reset = null; QS.render(); QS.toast('Device reset');
  };
  QS.acts.notMe = () => { picked = null; QS.render(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('form[data-form=login]') && document.getElementById('sheet').hidden) QS.acts.notMe(); });


  QS.acts.pickUser = el => { picked = el.dataset.id; QS.render(); setTimeout(() => { const i = document.querySelector('input[name=pin]'); if (i) i.focus(); }, 30); };
  QS.acts.demo = async () => { await QS.seedDemo(); picked = null; QS.render(); QS.toast('Demo shop loaded'); };

  QS.forms.setup = async (f, d) => {
    if (d.pin !== d.pin2) return QS.toast('The two passwords do not match');
    const nc = QS.checkName(d.name); if (!nc.ok) return QS.toast(nc.msg);
    const pe = QS.checkPin(d.pin); if (pe) return QS.toast(pe);
    const pc = QS.checkPhone(d.phone, { required: true }); if (!pc.ok) return QS.toast(pc.msg);
    const S = QS.state;
    QS.seedDefaults(S);
    S.settings.shopName = d.shop.trim();
    S.users.push(Object.assign(await QS.makeUser(nc.name, 'manager', 'day', d.pin), { phone: pc.digits }));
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
      QS.toast('Wrong password');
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
