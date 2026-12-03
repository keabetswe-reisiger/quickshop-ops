/* App shell: router, role-based tabs, boot. Tabs follow the build plan: Today, Shop, Checks, Me, Office. */
(function () {
  const QS = window.QS;
  const TABS = {
    today: ['Today', '<path d="M5 12l4 4 10-10"/><circle cx="12" cy="12" r="9"/>'],
    shop: ['Shop', '<path d="M4 9l1.5-5h13L20 9"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>'],
    checks: ['Checks', '<path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 8v7"/>'],
    me: ['Me', '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>'],
    office: ['Office', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2"/><path d="M3 13h18"/>'],
  };
  QS.tabsFor = role => role === 'manager' ? ['today', 'shop', 'checks', 'me', 'office'] : ['today', 'shop', 'checks', 'me'];

  QS.render = function () {
    const root = document.getElementById('app');
    if (!QS.state.setup || !QS.user) { root.innerHTML = QS.authHtml(); return; }
    const allowed = QS.tabsFor(QS.role());
    if (!allowed.includes(QS.nav.tab)) { QS.nav = { tab: 'today', page: 'home', params: {} }; }
    const group = QS.views[QS.nav.tab], fn = group && (group[QS.nav.page] || group.home);
    let v;
    try { v = fn(); } catch (e) { console.error(e); v = { title: 'Oops', html: `<div class="page"><div class="banner red">Something went wrong showing this screen: ${QS.esc(e.message)}</div><button class="btn" data-act="goHome">Back to Today</button></div>` }; }
    const dots = {
      today: !QS.isMgr() ? QS.myTasks().some(t => !t.done && QS.taskStatus(t) === 'red') : QS.tasksFor().some(t => !t.done && QS.taskStatus(t) === 'red'),
      shop: QS.state.batches.some(b => b.qty > 0 && QS.expState(b.expiry) === 'expired'),
      checks: QS.state.temps.some(r => r.date === QS.dk() && !r.ok),
    };
    const side = allowed.map((k, i) => `<a href="#" data-act="tab" data-tab="${k}" ${QS.nav.tab === k ? 'aria-current="page"' : ''}>${k === 'today' ? '' : `<i>${i}</i>`}${TABS[k][0]}${dots[k] ? '<span class="sdot"></span>' : ''}</a>`).join('');
    let closed = false; try { closed = localStorage.getItem('qso-sidebar') === 'closed'; } catch (e) { }
    root.innerHTML = `<header class="brandbar"><span class="bname">Centurion <b>Golf Estate Convenience</b></span><span class="muted who">${QS.esc(QS.user.name)} · ${QS.roleLabel(QS.role())}</span><button data-act="logout">Log out</button></header>
      <div class="topbar">${v.back ? '<button class="back" data-act="back" aria-label="Back">&#8592;</button>' : ''}<h1>${QS.esc(v.title)}<small>${v.sub || ''}</small></h1><button data-act="logout">Log out</button></div>
      <div class="lab${closed ? ' closed' : ''}">
        <nav class="side" aria-label="Sections"><h2>Centurion</h2>${side}</nav>
        <div class="stage-c"><div class="stk"><button type="button" id="sbt" data-act="sbt" aria-label="Show or hide the menu"><i></i><i></i><i></i></button>${v.back ? '<button class="backd" data-act="back">&#8592; Back</button>' : ''}</div>
          <section class="hero"><h1>${QS.esc(v.title)}</h1><p class="lede">${v.sub || ''}</p></section>
          ${v.html}</div></div>
      <nav class="tabbar"><div class="inner">${allowed.map(k => `<button class="${QS.nav.tab === k ? 'on' : ''}" data-act="tab" data-tab="${k}" aria-label="${TABS[k][0]}"><svg viewBox="0 0 24 24">${TABS[k][1]}</svg>${dots[k] ? '<span class="dot"></span>' : ''}</button>`).join('')}</div></nav>`;
    QS.hydratePhotos(root);
  };
  // Install prompt (Android/Chrome) and an Add-to-Home-Screen hint (iPhone)
  let deferred = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; if (!QS.user || QS.nav.tab === 'me') QS.render(); });
  window.addEventListener('appinstalled', () => { deferred = null; QS.render(); });
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  QS.installHtml = () => {
    if (standalone()) return '';
    if (deferred) return '<div class="card install"><b>Install this app</b><p class="muted">Puts Centurion Convenience on your home screen and opens full screen, even without internet.</p><button class="btn ok" data-act="installApp">Install</button></div>';
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return '<div class="card install"><b>Put it on your home screen</b><p class="muted">Tap the Share button in Safari, then <b>Add to Home Screen</b>. It will open like a normal app and work without internet.</p></div>';
    return '';
  };
  QS.acts.installApp = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; QS.render(); };
  QS.bar = (label, value, pct, color) => `<div class="bar3"><div class="bl">${label} <b>${value}</b></div><div class="btrack"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:var(--${color || 'gold'})"></i></div></div>`;
  QS.acts.sbt = () => { const l = document.querySelector('.lab'); const c = l.classList.toggle('closed'); try { localStorage.setItem('qso-sidebar', c ? 'closed' : 'open'); } catch (e) { } };
  document.addEventListener('change', e => { if (e.target.id === 'pick') QS.tab(e.target.value); });
  QS.acts.tab = el => QS.tab(el.dataset.tab);
  QS.acts.back = () => QS.back();
  QS.acts.goHome = () => QS.tab('today');

  QS.load();
  QS.restoreSession();
  QS.render();

  setInterval(() => {
    if (!QS.user) return;
    QS.remindTick();
    const a = document.activeElement;
    if (document.getElementById('sheet').hidden && !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) QS.render();
  }, 30000);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
  }
  window.addEventListener('error', e => console.error('app error', e.message));
})();
