/* Stage 2 manager modules: rota, pay period + clock import, cash-ups, reports (summary, movers, KPIs),
   auto orders, notice board, product CSV import, and the Start-here guide. */
(function () {
  const QS = window.QS;
  const S = () => QS.state;
  const V = QS.views.office;
  const staffAll = () => S().users.filter(u => u.active !== false);
  const staff = () => staffAll().filter(u => u.role !== 'manager');

  QS.officeExtra.push(
    { key: 'rota', title: 'Rota', desc: 'Build the week, with leave-clash checks' },
    { key: 'pay', title: 'Pay period and attendance', desc: 'Worked, leave, sick, absent per day; import clock file', badge: () => { const n = QS.openAbsences().length; return n ? n + ' absent' : ''; } },
    { key: 'cashups', title: 'Till cash-ups', desc: 'Cash against till sales, differences flagged', badge: () => { const n = S().cashups.filter(c => Math.abs(c.variance) > S().settings.cashupTolerance && QS.daysBetween(c.date, QS.dk()) < 7).length; return n ? n + ' off' : ''; } },
    { key: 'reports', title: 'Reports and KPIs', desc: 'Morning summary, fast and slow movers, KPIs' },
    { key: 'orders', title: 'Auto orders', desc: 'Draft supplier orders from low stock', badge: () => { const n = QS.draftOrders().reduce((s, g) => s + g.lines.length, 0); return n ? n + ' items' : ''; } },
    { key: 'notices', title: 'Notice board', desc: 'Announcements staff must confirm they read' },
  );

  // =============== ROTA ===============
  const monday = d => QS.addDays(d, -((QS.dow(d) + 6) % 7));
  V.rota = () => {
    const wk = QS.nav.params.wk || monday(QS.dk()), days = [...Array(7)].map((_, i) => QS.addDays(wk, i)), DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const onLeave = (uid, d) => S().leave.some(l => l.userId === uid && l.status === 'approved' && l.from <= d && l.to >= d);
    const cell = (u, d) => {
      const v = (S().roster[d] || {})[u.id] || '', eff = QS.shiftFor(u.id, d);
      return `<td><select data-roster="${u.id}|${d}" style="min-height:38px;padding:4px;font-size:.8rem;${onLeave(u.id, d) && eff !== 'off' ? 'border-color:var(--red);background:var(--red-bg)' : ''}"><option value="">auto: ${eff}</option>${['day', 'evening', 'night', 'off'].map(x => `<option ${v === x ? 'selected' : ''}>${x}</option>`).join('')}</select>${onLeave(u.id, d) ? '<div class="muted" style="color:var(--red)">on leave</div>' : ''}</td>`;
    };
    const cover = days.map(d => ['day', 'evening', 'night'].map(sh => staff().filter(u => u.role === 'cashier' && QS.shiftFor(u.id, d) === sh && !onLeave(u.id, d)).length));
    return {
      title: 'Rota', sub: `${QS.dfmt(wk)} to ${QS.dfmt(days[6])}`, back: true,
      html: `<div class="page"><div class="btns"><button class="btn sec" data-act="rotaWk" data-d="-7">&larr; Previous week</button><button class="btn sec" data-act="rotaWk" data-d="7">Next week &rarr;</button></div>
        <div class="banner grey">Pick a shift for each person. "auto" uses their normal shift (Monday to Saturday). Red means rostered while on approved leave.</div>
        <div class="card" style="overflow-x:auto"><table style="min-width:640px"><tr><th>Person</th>${days.map((d, i) => `<th>${DN[i]} ${d.slice(8)}</th>`).join('')}</tr>
        ${staffAll().map(u => `<tr><td><b>${QS.esc(u.name)}</b><div class="muted">${QS.roleLabel(u.role)}</div></td>${days.map(d => cell(u, d)).join('')}</tr>`).join('')}
        <tr><td><b>Cashiers on (day / eve / night)</b></td>${cover.map(c => `<td>${c.map((n, i) => `<span class="chip ${n ? 'green' : 'red'}">${n}</span>`).join(' ')}</td>`).join('')}</tr></table></div>
        <div class="muted">A red 0 means nobody is covering that shift.</div></div>`,
    };
  };
  QS.acts.rotaWk = el => { QS.nav.params.wk = QS.addDays(QS.nav.params.wk || monday(QS.dk()), +el.dataset.d); QS.render(); };
  document.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.roster; if (!k) return;
    const [uid, d] = k.split('|'); S().roster[d] = S().roster[d] || {};
    if (e.target.value) S().roster[d][uid] = e.target.value; else delete S().roster[d][uid];
    const onLeave = S().leave.some(l => l.userId === uid && l.status === 'approved' && l.from <= d && l.to >= d);
    QS.save();
    if (onLeave && e.target.value !== 'off') QS.toast(QS.userName(uid) + ' is on approved leave that day');
    QS.render();
  });

  // =============== PAY PERIOD / ATTENDANCE ===============
  const periodStart = d => QS.addDays(monday(d), -7 * (QS.weekNo(d) % 2));
  QS.dayStatus = (uid, d) => {
    if (S().clock.some(c => c.userId === uid && c.date === d)) return 'W';
    const lv = S().leave.find(l => l.userId === uid && l.status === 'approved' && l.from <= d && l.to >= d);
    if (lv) return lv.type === 'sick' ? 'S' : 'L';
    if (S().calls.some(c => c.userId === uid && c.date === d)) return 'C';
    const u = QS.byId(S().users, uid);
    if (!u || u.role === 'manager' || QS.shiftFor(uid, d) === 'off') return 'O'; // managers do not clock in, so they are not tracked for absence
    if (d >= QS.dk()) return '·';
    return 'A';
  };
  QS.openAbsences = () => { const out = [], today = QS.dk(); for (let i = 1; i <= 14; i++) { const d = QS.addDays(today, -i); staff().forEach(u => { if (QS.dayStatus(u.id, d) === 'A') out.push({ uid: u.id, date: d }); }); } return out; };
  const COL = { W: 'green', L: 'grey', S: 'orange', C: 'orange', A: 'red', O: 'grey', '·': 'grey' };
  V.pay = () => {
    const ps = QS.nav.params.ps || periodStart(QS.dk()), days = [...Array(14)].map((_, i) => QS.addDays(ps, i));
    const ab = QS.openAbsences();
    return {
      title: 'Pay period', sub: `${QS.dfmt(ps)} to ${QS.dfmt(days[13])}`, back: true,
      html: `<div class="page"><div class="btns"><button class="btn sec" data-act="payWk" data-d="-14">&larr; Previous</button><button class="btn sec" data-act="payWk" data-d="14">Next &rarr;</button></div>
        <div class="card" style="overflow-x:auto"><table style="min-width:620px;font-size:.75rem"><tr><th>Person</th>${days.map(d => `<th>${d.slice(8)}</th>`).join('')}<th>W</th><th>L</th><th>S</th><th>A</th></tr>
        ${staffAll().map(u => { const st = days.map(d => QS.dayStatus(u.id, d)); return `<tr><td><b>${QS.esc(u.name)}</b></td>${st.map((x, i) => `<td><span class="chip ${COL[x]}" data-act="dayInfo" data-u="${u.id}" data-d="${days[i]}" style="padding:2px 6px">${x}</span></td>`).join('')}${['W', 'L', 'S', 'A'].map(k => `<td><b>${st.filter(x => x === k).length}</b></td>`).join('')}</tr>`; }).join('')}</table></div>
        <div class="muted">W worked · L leave · S sick (note attached) · C called in · A absent · O off. Tap a letter for details. This answers "that day wasn't paid" in seconds.</div>
        <div class="card"><h2>Absences to follow up (${ab.length})</h2>${ab.map(a => { const at = (S().absence[a.date + '|' + a.uid] || { attempts: [] }).attempts; return `<div class="item" style="flex-wrap:wrap"><div class="grow"><b>${QS.esc(QS.userName(a.uid))}</b> · ${QS.dfmt(a.date)}<br>${at.map(t => `<span class="muted">${QS.dtfmt(t.ts)}: ${QS.esc(t.note)}</span><br>`).join('') || '<span class="muted">No contact attempts logged</span>'}</div><button class="btn sec sm" data-act="contactLog" data-u="${a.uid}" data-d="${a.date}">Log contact attempt</button></div>`; }).join('') || '<p class="muted">No unexplained absences.</p>'}
          <p class="muted">Keep every attempt to reach the person. Check this against SA labour law before any disciplinary step.</p></div>
        <div class="card"><h2>Import from the clocking machine</h2><p class="muted">Export the machine's file as CSV with columns <b>Name, Date, In, Out</b> (date as 2026-12-03 or 03/12/2026, times as 06:02). If your machine has an API, ask us to connect it. Which brand is it?</p>
          <input type="file" id="clockFile" accept=".csv,.txt"><div id="clockMsg" class="muted"></div></div></div>`,
    };
  };
  QS.acts.payWk = el => { QS.nav.params.ps = QS.addDays(QS.nav.params.ps || periodStart(QS.dk()), +el.dataset.d); QS.render(); };
  QS.acts.dayInfo = el => {
    const u = el.dataset.u, d = el.dataset.d, cl = S().clock.filter(c => c.userId === u && c.date === d), lv = S().leave.find(l => l.userId === u && l.status === 'approved' && l.from <= d && l.to >= d), call = S().calls.find(c => c.userId === u && c.date === d);
    QS.sheet(`${QS.userName(u)}, ${QS.dfmt(d)}`, `<div class="card">Status: <b>${QS.dayStatus(u, d)}</b><br>Rostered: ${QS.shiftFor(u, d)}</div>
      ${cl.length ? `<div class="card"><h2>Clock-ins</h2>${cl.map(c => `<div>${QS.hm(c.in)} to ${c.out ? QS.hm(c.out) : 'no clock-out'}${c.imported ? ' (imported)' : ''}</div>`).join('')}</div>` : ''}
      ${lv ? `<div class="card"><h2>Leave</h2>${lv.type}${lv.photo ? '<div>' + QS.thumb(lv.photo) + '</div>' : ''}</div>` : ''}${call ? `<div class="card"><h2>Called in</h2>${QS.esc(call.reason)} ${QS.esc(call.note)}</div>` : ''}`);
  };
  QS.acts.contactLog = el => QS.sheet('Contact attempt', `<form data-form="contact"><input type="hidden" name="k" value="${el.dataset.d}|${el.dataset.u}"><label>What did you try? (call, WhatsApp, SMS) and what happened?</label><textarea name="note" required></textarea><button class="btn" type="submit" style="margin-top:10px">Save</button></form>`);
  QS.forms.contact = (f, d) => { const a = S().absence[d.k] = S().absence[d.k] || { attempts: [] }; a.attempts.push({ ts: Date.now(), by: QS.user.id, note: d.note.trim() }); QS.save(); QS.closeSheet(); QS.render(); };
  const parseDate = s => { s = s.trim(); let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };
  document.addEventListener('change', async e => {
    if (e.target.id !== 'clockFile' || !e.target.files[0]) return;
    const rows = QS.parseCsv(await e.target.files[0].text()); let added = 0, skipped = [];
    rows.slice(rows[0] && /name|employee/i.test(rows[0][0]) ? 1 : 0).forEach((r, i) => {
      const u = staffAll().find(x => x.name.toLowerCase() === (r[0] || '').trim().toLowerCase()), date = parseDate(r[1] || ''), tin = (r[2] || '').trim().slice(0, 5), tout = (r[3] || '').trim().slice(0, 5);
      if (!u || !date || !/^\d{1,2}:\d{2}$/.test(tin)) return skipped.push(`row ${i + 1}: ${r[0] || '?'}`);
      if (S().clock.some(c => c.userId === u.id && c.date === date && c.imported)) return;
      S().clock.push({ id: QS.uid(), userId: u.id, date, in: QS.at(date, tin.padStart(5, '0')), out: /^\d{1,2}:\d{2}$/.test(tout) ? QS.at(date, tout.padStart(5, '0')) : null, imported: true }); added++;
    });
    QS.save(); QS.render(); QS.toast(`${added} clock-ins imported${skipped.length ? ', ' + skipped.length + ' skipped' : ''}`);
  });

  // =============== CASH-UPS ===============
  V.cashups = () => {
    const l = S().cashups.slice().sort((a, b) => b.ts - a.ts).slice(0, 40), tol = S().settings.cashupTolerance;
    return {
      title: 'Till cash-ups', sub: 'Manager only', back: true,
      html: `<div class="page"><button class="btn" data-act="cashNew">Record a cash-up</button><div class="banner grey">Cashiers never see this section. Differences over ${QS.money(tol)} are flagged.</div>
        <div class="card">${l.map(c => `<div class="item"><div class="grow"><b>${QS.esc(c.till)}</b> · ${QS.esc(QS.userName(c.cashier))}<br><span class="muted">${QS.dfmt(c.date)} · sales ${QS.money(c.sales)} · cash ${QS.money(c.cash)} · card ${QS.money(c.card)}${c.note ? ' · ' + QS.esc(c.note) : ''}</span></div>${QS.chip(Math.abs(c.variance) > tol ? 'red' : 'green', (c.variance > 0 ? 'over ' : c.variance < 0 ? 'short ' : '') + QS.money(Math.abs(c.variance)))}</div>`).join('') || '<p class="muted">No cash-ups yet.</p>'}</div></div>`,
    };
  };
  QS.acts.cashNew = () => QS.sheet('Record a cash-up', `<form data-form="cashup"><div class="row"><div class="grow"><label>Date</label><input type="date" name="date" value="${QS.dk()}" required></div><div class="grow"><label>Till</label><input name="till" value="Till 1" required></div></div>
    <label>Cashier</label><select name="cashier">${staffAll().map(u => `<option value="${u.id}">${QS.esc(u.name)}</option>`).join('')}</select>
    <label>Total sales on the till report R</label><input name="sales" type="number" step="0.01" required inputmode="decimal">
    <div class="row"><div class="grow"><label>Cash counted R</label><input name="cash" type="number" step="0.01" required inputmode="decimal"></div><div class="grow"><label>Card slips R</label><input name="card" type="number" step="0.01" value="0" inputmode="decimal"></div></div>
    <label>Note</label><input name="note"><button class="btn" type="submit" style="margin-top:12px">Save cash-up</button></form>`);
  QS.forms.cashup = (f, d) => { const sales = QS.num(d.sales), cash = QS.num(d.cash), card = QS.num(d.card); S().cashups.push({ id: QS.uid(), ts: Date.now(), date: d.date, till: d.till, cashier: d.cashier, sales, cash, card, variance: QS.q(cash + card - sales), note: d.note }); QS.save(); QS.closeSheet(); QS.render(); };

  // =============== REPORTS ===============
  QS.noShows = date => date >= QS.dk() ? [] : staff().filter(u => QS.dayStatus(u.id, date) === 'A');
  QS.dailySummary = date => {
    const W = S().waste.filter(w => w.date === date), T = S().temps.filter(r => r.date === date && !r.ok), tasks = QS.tasksFor(date).filter(t => t.kind !== 'hygiene' || true);
    const missed = tasks.filter(t => !t.done && (date < QS.dk() || QS.taskStatus(t) === 'red')).length, hy = S().hygiene.filter(h => h.date === date && h.flag).length;
    return [
      { c: W.length ? 'orange' : 'green', t: `Waste: ${QS.money(W.reduce((s, w) => s + w.value, 0))} (${W.length} entries)` },
      { c: T.length ? 'red' : 'green', t: `Temperatures out of limit: ${T.length}` },
      { c: missed ? 'orange' : 'green', t: `Tasks missed: ${missed}` },
      { c: QS.noShows(date).length ? 'red' : 'green', t: `No-shows: ${QS.noShows(date).map(u => u.name).join(', ') || 'none'}` },
      { c: hy ? 'orange' : 'green', t: `Hygiene checks flagged: ${hy}` },
    ];
  };
  const sold = (pid, days) => S().counts.filter(c => c.productId === pid && QS.daysBetween(c.date, QS.dk()) <= days && c.variance < 0).reduce((s, c) => s - c.variance, 0);
  QS.movers = () => S().products.filter(p => p.active !== false).map(p => ({ p, sold: sold(p.id, 30), rate: sold(p.id, 30) / 30, has: S().counts.some(c => c.productId === p.id) }));
  const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : 'n/a';
  QS.kpis = () => {
    const today = QS.dk(), wasteIn = (a, b) => S().waste.filter(w => { const n = QS.daysBetween(w.date, today); return n >= a && n < b; }).reduce((s, w) => s + w.value, 0);
    const C = S().counts.filter(c => QS.daysBetween(c.date, today) <= 30), acc = C.filter(c => c.variance === 0).length;
    let ontime = 0, total = 0; const byShift = { day: [0, 0], evening: [0, 0], night: [0, 0] };
    for (let i = 1; i <= 7; i++) { const d = QS.addDays(today, -i); QS.tasksFor(d).filter(t => ['temp', 'clean', 'hygiene'].includes(t.kind)).forEach(t => { total++; byShift[t.shift][1]++; if (t.done && t.done.at <= QS.at(d, t.time) + S().settings.overdueMin * 60000) { ontime++; byShift[t.shift][0]++; } }); }
    const gaps = C.filter(c => c.counted <= 0 && c.expected > 0).length;
    let w = 0, a = 0; for (let i = 1; i <= 14; i++) { const d = QS.addDays(today, -i); staff().forEach(u => { const s = QS.dayStatus(u.id, d); if (s === 'W') w++; if (s === 'A' || s === 'C') a++; }); }
    const shiftOfTs = ts => QS.shiftOf(QS.hm(ts)), ws = { day: 0, evening: 0, night: 0 }, cs = { day: [0, 0], evening: [0, 0], night: [0, 0] };
    S().waste.filter(x => QS.daysBetween(x.date, today) <= 30).forEach(x => { ws[shiftOfTs(x.ts)] += x.value; });
    C.forEach(c => { const sh = shiftOfTs(c.ts); cs[sh][1]++; if (c.variance === 0) cs[sh][0]++; });
    return { waste7: wasteIn(0, 7), wastePrev: wasteIn(7, 14), acc: pct(acc, C.length), comp: pct(ontime, total), gaps, att: pct(w, w + a), byShift, ws, cs };
  };
  V.reports = () => {
    const y = QS.addDays(QS.dk(), -1), K = QS.kpis(), M = QS.movers(), fast = M.filter(m => m.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 6), slow = M.filter(m => m.has && m.sold === 0 && QS.onHand(m.p.id) > 0).slice(0, 6);
    return {
      title: 'Reports and KPIs', back: true,
      html: `<div class="page"><div class="card"><h2>Morning summary: yesterday</h2>${QS.dailySummary(y).map(x => `<div class="banner ${x.c}">${QS.esc(x.t)}</div>`).join('')}</div>
        <div class="card"><h2>KPIs (shared by shift, applied fairly)</h2>
          <div class="tscroll"><table><tr><th>KPI</th><th>Now</th><th>What it measures</th></tr>
          <tr><td>Waste</td><td><b>${QS.money(K.waste7)}</b></td><td>Expired stock thrown away, last 7 days (before: ${QS.money(K.wastePrev)})</td></tr>
          <tr><td>Stock accuracy</td><td><b>${K.acc}</b></td><td>Counts that matched expected stock (30 days)</td></tr>
          <tr><td>Compliance</td><td><b>${K.comp}</b></td><td>Temperature, cleaning and hygiene checks done on time (7 days)</td></tr>
          <tr><td>Shelf gaps</td><td><b>${K.gaps}</b></td><td>Times an item had run out when counted (30 days)</td></tr>
          <tr><td>Attendance</td><td><b>${K.att}</b></td><td>Rostered days worked (14 days)</td></tr></table></div></div>
        <div class="card"><h2>By shift</h2><div class="tscroll"><table><tr><th>Shift</th><th>Checks on time</th><th>Waste (30d)</th><th>Count accuracy</th></tr>${['day', 'evening', 'night'].map(s => `<tr><td>${s}</td><td>${pct(K.byShift[s][0], K.byShift[s][1])}</td><td>${QS.money(K.ws[s])}</td><td>${pct(K.cs[s][0], K.cs[s][1])}</td></tr>`).join('')}</table></div>
          <p class="muted">Work is shared across shifts, so each KPI is shown per shift, not per person.</p></div>
        <div class="card"><h2>Fast movers</h2><p class="muted">Estimated from counts: what you expected to have, minus what you counted.</p>${fast.map(m => `<div class="item"><div class="grow">${QS.esc(m.p.name)}</div>${QS.chip('green', m.sold + ' in 30 days')}</div>`).join('') || '<p class="muted">Count a few times and movers appear here.</p>'}</div>
        <div class="card"><h2>Slow movers</h2>${slow.map(m => `<div class="item"><div class="grow">${QS.esc(m.p.name)}</div>${QS.chip('red', 'none moved · ' + QS.onHand(m.p.id) + ' on hand')}</div>`).join('') || '<p class="muted">Nothing flagged.</p>'}</div></div>`,
    };
  };

  // =============== AUTO ORDERS ===============
  const supplierOf = pid => { const inv = S().invoices.slice().reverse().find(i => i.lines.some(l => l.productId === pid)); return inv ? inv.supplier : 'Unassigned supplier'; };
  QS.draftOrders = () => {
    const cover = S().settings.orderCoverDays, g = {};
    S().products.filter(p => p.active !== false && p.min > 0 && QS.onHand(p.id) <= p.min).forEach(p => {
      const rate = sold(p.id, 30) / 30, qty = Math.max(1, Math.ceil(Math.max(p.min * 2, p.min + rate * cover) - QS.onHand(p.id)));
      const s = supplierOf(p.id); (g[s] = g[s] || []).push({ pid: p.id, qty });
    });
    return Object.entries(g).map(([supplier, lines]) => ({ supplier, lines }));
  };
  V.orders = () => {
    const drafts = QS.draftOrders(), past = S().orders.slice().sort((a, b) => b.ts - a.ts).slice(0, 10);
    return {
      title: 'Auto orders', sub: 'Drafts for you to approve', back: true,
      html: `<div class="page">${drafts.map((g, gi) => `<div class="card"><h2>${QS.esc(g.supplier)}</h2>${g.lines.map(l => { const p = QS.byId(S().products, l.pid); return `<div class="item"><div class="grow"><b>${QS.esc(p.name)}</b><br><span class="muted">${QS.onHand(p.id)} on hand · reorder at ${p.min}</span></div><input type="number" min="0" value="${l.qty}" data-ord="${gi}|${l.pid}" style="max-width:80px"></div>`; }).join('')}<button class="btn" data-act="orderApprove" data-gi="${gi}">Approve and show order</button></div>`).join('') || '<div class="banner green">Nothing is below its reorder level.</div>'}
        <div class="card"><h2>Past orders</h2>${past.map(o => `<div class="item"><div class="grow"><b>${QS.esc(o.supplier)}</b><br><span class="muted">${QS.dtfmt(o.ts)} · ${o.lines.length} items</span></div><button class="btn sec sm" data-act="orderShow" data-id="${o.id}">View</button></div>`).join('') || '<p class="muted">None yet.</p>'}</div></div>`,
    };
  };
  const orderText = o => `Order for ${S().settings.shopName}\n${QS.dfmt(QS.dk())}\n\n` + o.lines.map(l => `${l.qty} x ${(QS.byId(S().products, l.pid) || { name: '?' }).name}`).join('\n');
  QS.acts.orderApprove = el => {
    const g = QS.draftOrders()[+el.dataset.gi], lines = g.lines.map(l => { const i = document.querySelector(`[data-ord="${el.dataset.gi}|${l.pid}"]`); return { pid: l.pid, qty: QS.num(i && i.value) }; }).filter(l => l.qty > 0);
    const o = { id: QS.uid(), ts: Date.now(), supplier: g.supplier, lines, by: QS.user.id }; S().orders.push(o); QS.save(); QS.acts.orderShow({ dataset: { id: o.id } });
  };
  const waNum = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '27' + d.slice(1); return d; };
  QS.acts.orderShow = el => {
    const o = QS.byId(S().orders, el.dataset.id), t = orderText(o), ph = (S().settings.supplierPhones || {})[o.supplier] || '';
    QS.sheet('Order: ' + o.supplier, `<pre class="pre">${QS.esc(t)}</pre>
      <label>${QS.esc(o.supplier)} WhatsApp number (saved for next time)</label>
      <input id="wanum" type="tel" inputmode="tel" placeholder="e.g. 082 123 4567" value="${QS.esc(ph)}">
      <div class="btns"><button class="btn ok" data-act="orderWa" data-id="${o.id}">Send on WhatsApp</button><button class="btn sec" data-act="copyText" data-t="${QS.esc(t)}">Copy text</button></div>
      <p class="muted">It opens WhatsApp with the order typed in. You still tap Send inside WhatsApp.</p>`);
  };
  QS.acts.orderWa = el => {
    const o = QS.byId(S().orders, el.dataset.id), t = orderText(o), raw = (document.getElementById('wanum') || {}).value || '', n = waNum(raw);
    if (n.length < 10) { QS.toast('Type the supplier WhatsApp number first'); return; }
    S().settings.supplierPhones = S().settings.supplierPhones || {}; S().settings.supplierPhones[o.supplier] = raw.trim(); QS.save();
    const url = `https://wa.me/${n}?text=${encodeURIComponent(t)}`;
    const w = window.open(url, '_blank', 'noopener'); if (!w) location.href = url;
  };
  QS.acts.copyText = el => { navigator.clipboard && navigator.clipboard.writeText(el.dataset.t).then(() => QS.toast('Copied')); };

  // =============== NOTICE BOARD ===============
  V.notices = () => ({
    title: 'Notice board', back: true,
    html: `<div class="page"><button class="btn" data-act="noticeNew">Post a notice</button>${S().notices.slice().sort((a, b) => b.ts - a.ts).map(n => { const need = staffAll(), read = need.filter(u => S().noticeAck[`${n.id}|${u.id}`]), un = need.filter(u => !S().noticeAck[`${n.id}|${u.id}`]); return `<div class="card"><b>${QS.esc(n.title)}</b> <span class="muted">${QS.dfmt(QS.dk(new Date(n.ts)))}</span><p>${QS.esc(n.body)}</p>${n.requireAck ? `<div>${QS.chip(un.length ? 'orange' : 'green', read.length + ' of ' + need.length + ' have read it')}</div>${un.length ? `<div class="muted">Not yet: ${QS.esc(un.map(u => u.name).join(', '))}</div>` : ''}` : ''}<button class="btn sec sm" data-act="noticeDel" data-id="${n.id}" style="margin-top:6px">Remove</button></div>`; }).join('') || '<p class="muted">No notices.</p>'}</div>`,
  });
  QS.acts.noticeNew = () => QS.sheet('Post a notice', `<form data-form="notice"><label>Title</label><input name="title" required><label>Message</label><textarea name="body" required></textarea><label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-weight:400"><input type="checkbox" name="ack" checked style="width:24px;min-height:24px"> Staff must tap to confirm they read it</label><button class="btn" type="submit" style="margin-top:12px">Post</button></form>`);
  QS.forms.notice = (f, d) => { S().notices.push({ id: QS.uid(), title: d.title.trim(), body: d.body.trim(), ts: Date.now(), requireAck: d.ack === 'on' }); QS.save(); QS.closeSheet(); QS.render(); };
  QS.acts.noticeDel = el => { S().notices = S().notices.filter(n => n.id !== el.dataset.id); QS.save(); QS.render(); };

  // =============== PRODUCT CSV IMPORT (from Stockit) ===============
  QS.parseCsv = text => {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/)[0] || '', cnt = { '\t': 0, ';': 0, ',': 0 }; let q = false;
    for (const ch of first) { if (ch === '"') q = !q; else if (!q && ch in cnt) cnt[ch]++; }
    const delim = cnt['\t'] > 0 ? '\t' : (cnt[';'] > cnt[','] ? ';' : ',');
    const rows = []; let row = [], cell = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
      else if (ch === '"' && cell === '') inQ = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  };
  const money = v => { let s = String(v == null ? '' : v).trim().replace(/^R\s*/i, '').replace(/\s/g, ''); if (s === '') return null; if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, ''); else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); else s = s.replace(/,/g, ''); const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : NaN; };
  const ALIAS = { name: ['name', 'product', 'item', 'description'], barcode: ['barcode', 'ean', 'upc', 'sku', 'code'], section: ['section', 'category', 'area'], unit: ['unit'], cost: ['cost', 'cost price', 'buy price'], sell: ['sell', 'sell price', 'price', 'selling price'], min: ['reorder', 'reorder at', 'min', 'minimum'], shelf: ['shelf life', 'shelf life days', 'shelf days'], qty: ['qty', 'quantity', 'stock', 'on hand'], expiry: ['expiry', 'expiry date', 'best before'] };
  QS.planImport = text => {
    const t = QS.parseCsv(text), errors = [], rows = []; if (!t.length) return { rows, errors: ['The file is empty'] };
    const norm = x => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); let map = {};
    t[0].map(norm).forEach((h, i) => { for (const k in ALIAS) if (map[k] === undefined && ALIAS[k].includes(h)) map[k] = i; });
    let start = 1; if (map.name === undefined) { map = { name: 0, barcode: 1, section: 2, unit: 3, cost: 4, sell: 5, min: 6, shelf: 7, qty: 8, expiry: 9 }; start = 0; }
    t.slice(start, start + 3000).forEach((r, i) => {
      const g = k => (map[k] === undefined ? '' : (r[map[k]] || '')).trim(), line = i + start + 1, name = g('name');
      if (!name) return errors.push(`Row ${line}: no name`);
      let bc = g('barcode'); if (/e\+/i.test(bc)) return errors.push(`Row ${line}: barcode mangled by Excel (format that column as Text)`); bc = bc.replace(/\.0+$/, '') || null;
      const nums = {}; for (const k of ['cost', 'sell', 'min', 'qty']) { const n = money(g(k)); if (Number.isNaN(n)) return errors.push(`Row ${line}: "${g(k)}" is not a valid ${k}`); nums[k] = n; }
      const sec = S().sections.find(s => s.name.toLowerCase() === g('section').toLowerCase() || s.id === g('section').toLowerCase());
      rows.push({ name, barcode: bc, sectionId: sec ? sec.id : 'shelves', unit: g('unit') || 'pcs', shelf: parseInt(g('shelf')) || 0, expiry: g('expiry') && /^\d{4}-\d{2}-\d{2}$/.test(g('expiry')) ? g('expiry') : null, ...nums, line });
    });
    return { rows, errors };
  };
  QS.acts.importProducts = () => QS.sheet('Import products', `<p class="muted">One product per row. Columns in any order, first row = headings: <b>Name</b> (required), Barcode, Section, Unit, Cost, Sell, Reorder at, Shelf life days, Qty, Expiry (2026-12-31). Save as CSV or paste rows from Excel. Products already here (matched by barcode, then name) are updated, not doubled.</p>
    <input type="file" id="impFile" accept=".csv,.txt"><textarea id="impText" placeholder="...or paste rows here" style="margin-top:8px"></textarea><div class="btns"><button class="btn" data-act="impPreview">Preview</button></div><div id="impOut"></div>`);
  document.addEventListener('change', async e => { if (e.target.id === 'impFile' && e.target.files[0]) document.getElementById('impText').value = await e.target.files[0].text(); });
  QS.acts.impPreview = () => {
    const plan = QS.planImport(document.getElementById('impText').value); QS._imp = plan.rows;
    const exists = r => S().products.find(p => (r.barcode && p.barcode === r.barcode) || p.name.toLowerCase() === r.name.toLowerCase());
    const nu = plan.rows.filter(r => !exists(r)).length;
    document.getElementById('impOut').innerHTML = `<div class="banner grey"><b>${nu}</b> new · <b>${plan.rows.length - nu}</b> updated · <b>${plan.errors.length}</b> skipped</div>${plan.errors.length ? `<div class="banner red">${plan.errors.slice(0, 6).map(QS.esc).join('<br>')}</div>` : ''}${plan.rows.length ? '<button class="btn ok" data-act="impCommit">Import now</button>' : ''}`;
  };
  QS.acts.impCommit = () => {
    let n = 0, u = 0;
    (QS._imp || []).forEach(r => {
      let p = S().products.find(x => (r.barcode && x.barcode === r.barcode) || x.name.toLowerCase() === r.name.toLowerCase());
      if (p) { u++; if (r.barcode && !p.barcode) p.barcode = r.barcode; if (r.cost !== null) p.cost = r.cost; if (r.sell !== null) p.sell = r.sell; if (r.min !== null) p.min = r.min; }
      else { n++; p = { id: QS.uid(), active: true, name: r.name, barcode: r.barcode, sectionId: r.sectionId, unit: r.unit, cost: r.cost || 0, sell: r.sell || 0, min: r.min || 0, shelfDays: r.shelf }; S().products.push(p);
        if (r.qty > 0) S().batches.push({ id: QS.uid(), productId: p.id, qty: r.qty, received: QS.dk(), expiry: r.expiry || (r.shelf ? QS.addDays(QS.dk(), r.shelf) : null), opening: true }); }
    });
    QS.save(); QS.closeSheet(); QS.render(); QS.toast(`${n} products added, ${u} updated`);
  };

  // =============== START HERE (plain words, coffee analogy, worked example, glossary) ===============
  QS.views.me.guide = () => ({
    title: 'Start here', sub: 'How this app works', back: true,
    html: `<div class="page"><div class="card"><h2>What is it, in plain words?</h2><p>One app on the shop phone or tablet that replaces the paper stock sheets, cleaning lists and staff files. Everyone logs in with their own name and PIN and sees only what they need.</p>
      <p class="muted"><b>Coffee-shop picture:</b> think of the clipboard behind the coffee counter: milk dates, "beans: 2 bags left", and the cleaning tick-list. This app is that clipboard, but it remembers who ticked what, shouts when something is late, and works even when the power is off.</p></div>
      <div class="card"><h2>The five tabs</h2><div class="item"><b>Today</b>&nbsp;what you must do this shift</div><div class="item"><b>Shop</b>&nbsp;stock: counts, deliveries, expiry, waste</div><div class="item"><b>Checks</b>&nbsp;temperatures, thawing, cleaning, hygiene, coffee</div><div class="item"><b>Me</b>&nbsp;my shifts, leave, calling in</div><div class="item"><b>Office</b>&nbsp;manager only: staff, papers, reports</div></div>
      <div class="card"><h2>A worked example: the night shift</h2><ol><li>Clock in on <b>Today</b>. Read the handover note from the last shift.</li><li>Do the hygiene check (3 taps).</li><li>Open <b>Shop</b>, tap Dairy. It says "Stopped at Yoghurt by Sipho 14:10". Carry on from Yoghurt: type what you count, tap Save.</li><li>A red "expired" item? Tap <b>Removed</b> and put it in the marked bin.</li><li>Before leaving, tap <b>Clock out</b> and write what the next person must know.</li></ol></div>
      <div class="card"><h2>Words you will see</h2><div class="item"><div><b>FIFO</b>: first in, first out. The oldest batch goes at the front so it sells first. Like putting the oldest milk at the front of the fridge.</div></div><div class="item"><div><b>Batch</b>: one delivery of one product, with its own expiry date.</div></div><div class="item"><div><b>Variance</b>: the difference between what the app expected and what you counted.</div></div><div class="item"><div><b>Handover</b>: the bookmark that shows where the last person stopped.</div></div><div class="item"><div><b>R638</b>: the South African food-premises hygiene regulations the checks follow.</div></div></div>
      <div class="card"><h2>Try it</h2><ol><li>Shop &rarr; Dairy &rarr; Start count, type a number, Save.</li><li>Checks &rarr; Take reading on a fridge and type 9. Watch it ask what you did about it.</li><li>Me &rarr; Ask for leave. (The manager approves it in Office.)</li></ol></div>
      <div class="banner grey">Your data lives on this device and works without internet. The manager should download a backup every week (Office &rarr; Backup).</div></div>`,
  });
})();
