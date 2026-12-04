/* Background picker: 6 looks, saved per device. */
(function () {
  const LOOKS = [
    ['rblend', 'Reisiger + Blend', 'linear-gradient(#0f1d36 0 28%,#fbf9f4 28% 62%,#e9f0e3 62%)'],
    ['rgrad', 'Reisiger + Gradient', 'radial-gradient(70% 70% at 50% 0%,#e3cfa6 0,transparent 70%),linear-gradient(#fbf9f4,#e4dfd4)'],
    ['rlight', 'Reisiger white', 'radial-gradient(70% 90% at 50% 0%,#e3cfa6 0,#ffffff 72%)'],
    ['reisiger', 'Reisiger', 'radial-gradient(70% 90% at 50% 0%,#c9a66e 0,#141210 70%)'],
    ['white', 'White', '#ffffff'],
    ['ivory', 'Ivory lines', 'repeating-linear-gradient(170deg,#faf8f3 0 8px,#efe7d4 8px 9px)'],
    ['gradient', 'Gradient', 'linear-gradient(#faf8f3,#e6e2d9)'],
    ['band', 'Navy band', 'linear-gradient(#0f1d36 0 45%,#fff 45%)'],
    ['fairway', 'Fairway', 'repeating-linear-gradient(90deg,#f3f6f1 0 12px,#e2ebdd 12px 24px)'],
    ['dark', 'Dark', '#0a1322'],
    ['blend', 'Blend', 'linear-gradient(#0f1d36 0 30%,#faf8f3 30% 60%,#e1e9dc 60%)'],
    ['night', 'Night blend', 'linear-gradient(#0a1322 0 30%,#12302a 30% 65%,#c9a66e 65% 70%,#0a1322 70%)']
  ];
  const COLORS = { white: '#ffffff', ivory: '#faf8f3', gradient: '#faf8f3', band: '#0f1d36', fairway: '#f3f6f1', dark: '#0a1322', blend: '#0f1d36', reisiger: '#0d0c0a', rlight: '#ffffff', rblend: '#0f1d36', rgrad: '#fbf9f4', night: '#0a1322' };
  const cur = () => { try { return localStorage.getItem('qso-bg') || 'reisiger'; } catch (e) { return 'white'; } };
  QS.applyLook = k => {
    document.documentElement.setAttribute('data-bg', k);
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = COLORS[k] || '#ffffff';
  };
  QS.lookHtml = () => `<div class="card"><h2>Background</h2><p class="muted">Pick a look for this device. You can change it any time.</p><div class="looks">${LOOKS.map(l => `<button type="button" class="${cur() === l[0] ? 'on' : ''}" data-act="setLook" data-look="${l[0]}"><i style="background:${l[2]}"></i>${l[1]}</button>`).join('')}</div></div>`;
  QS.acts.setLook = el => { const k = el.dataset.look; try { localStorage.setItem('qso-bg', k); } catch (e) { } QS.applyLook(k); QS.render(); };
  QS.applyLook(cur());
})();
