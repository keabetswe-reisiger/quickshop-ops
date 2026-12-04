/* Me tab: my shifts, leave, sick notes (manager-only to view), call-in, clock-ins, report broken equipment. */
(function () {
  const QS = window.QS;
  const S = () => QS.state;
  const LEAVE_TYPES = [['annual', 'Annual leave'], ['sick', 'Sick leave'], ['family', 'Family responsibility'], ['unpaid', 'Unpaid leave']];
  const lt = k => (LEAVE_TYPES.find(x => x[0] === k) || [0, k])[1];

  QS.shiftFor = (uid, date) => {
    const r = S().roster[date] && S().roster[date][uid];
    if (r) return r;
    const u = QS.byId(S().users, uid);
    if (!u || QS.dow(date) === 0) return 'off'; // default week is Monday to Saturday; the rota overrides this
    return u.role === 'manager' ? 'day' : (u.shift || 'day');
  };
  const shiftText = sh => sh === 'off' ? 'Off' : `${sh[0].toUpperCase() + sh.slice(1)} ${S().settings.shifts[sh].join(' to ')}`;

  QS.views.me = {};
  QS.views.me.home = () => {
    const me = QS.user, mgr = QS.isMgr();
    const days = [...Array(7)].map((_, i) => QS.addDays(QS.dk(), i));
    const mine = S().leave.filter(l => l.userId === me.id).sort((a, b) => b.ts - a.ts).slice(0, 6);
    let html = `<div class="page">${QS.installHtml()}${QS.lookHtml ? QS.lookHtml() : ''}<div class="card"><h2>My shifts this week</h2>${days.map(d => `<div class="item"><div class="grow">${QS.dfmt(d)}${d === QS.dk() ? ' (today)' : ''}</div><b>${shiftText(QS.shiftFor(me.id, d))}</b></div>`).join('')}</div>
      <div class="btns"><button class="btn" data-act="leaveNew">Ask for leave</button><button class="btn warn" data-act="callIn">I can't make my shift</button></div>
      <div class="btns"><button class="btn sec" data-act="swapNew">Ask to swap a shift</button><button class="btn sec" data-act="maintNew">Report broken equipment</button></div>
      <div class="btns"><button class="btn sec" data-act="goGuide">Start here: how this app works</button></div>
      <div class="card"><h2>My leave requests</h2>${mine.map(l => `<div class="item"><div class="grow"><b>${lt(l.type)}</b><br><span class="muted">${QS.dfmt(l.from)} to ${QS.dfmt(l.to)}</span></div>${QS.chip(l.status === 'approved' ? 'green' : l.status === 'declined' ? 'red' : 'orange', l.status)}</div>`).join('') || '<p class="muted">No requests.</p>'}</div>
      <div class="card"><h2>My clock-ins</h2>${QS.clockList(me.id, 10)}</div>`;
    if (mgr) {
      const staff = S().users.filter(u => u.active !== false);
      html += `<h2 style="margin:16px 0 4px">Everyone</h2><div class="card"><h2>Today's shifts</h2>${staff.map(u => `<div class="item"><div class="grow">${QS.esc(u.name)} <span class="muted">${QS.roleLabel(u.role)}</span></div><b>${shiftText(QS.shiftFor(u.id, QS.dk()))}</b></div>`).join('')}</div>
        <div class="card"><h2>Leave and sick notes</h2>${S().leave.slice().sort((a, b) => b.ts - a.ts).slice(0, 12).map(l => `<div class="item"><div class="grow"><b>${QS.esc(QS.userName(l.userId))}</b> · ${lt(l.type)}<br><span class="muted">${QS.dfmt(l.from)} to ${QS.dfmt(l.to)}</span>${l.photo ? '<div>' + QS.thumb(l.photo) + '</div>' : ''}</div>${QS.chip(l.status === 'approved' ? 'green' : l.status === 'declined' ? 'red' : 'orange', l.status)}</div>`).join('') || '<p class="muted">None.</p>'}</div>
        <div class="card"><h2>Everyone's clock-ins</h2>${QS.clockList(null, 25)}</div>`;
    }
    return { title: 'Me', sub: `${QS.esc(me.name)} · ${QS.roleLabel(me.role)}`, html: html + `<div class="btns"><button class="btn sec" data-act="logout">Log out</button></div></div>` };
  };
  QS.clockList = (uid, n) => {
    const l = S().clock.filter(c => !uid || c.userId === uid).sort((a, b) => b.in - a.in).slice(0, n);
    return l.map(c => `<div class="item"><div class="grow">${uid ? '' : '<b>' + QS.esc(QS.userName(c.userId)) + '</b> · '}${QS.dfmt(c.date)}</div><span class="muted">${QS.hm(c.in)} to ${c.out ? QS.hm(c.out) : 'still on shift'}</span></div>`).join('') || '<p class="muted">No clock-ins yet.</p>';
  };

  // leave
  QS.acts.leaveNew = () => QS.sheet('Ask for leave', `<form data-form="leave"><label>Type</label><select name="type" id="ltype">${LEAVE_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
    <div class="row"><div class="grow"><label>From</label><input name="from" type="date" required value="${QS.dk()}"></div><div class="grow"><label>To</label><input name="to" type="date" required value="${QS.dk()}"></div></div>
    <label>Note (optional)</label><input name="note">
    ${QS.photoField('photo', 'Sick note photo (only the manager can see it)', false)}
    <button class="btn" type="submit" style="margin-top:12px">Send request</button></form>`);
  QS.forms.leave = (f, d) => {
    if (d.to < d.from) return QS.toast('The end date is before the start date');
    const clash = S().leave.filter(l => l.status === 'approved' && l.userId !== QS.user.id && QS.byId(S().users, l.userId) && QS.byId(S().users, l.userId).role === QS.user.role && !(l.to < d.from || l.from > d.to));
    S().leave.push({ id: QS.uid(), userId: QS.user.id, type: d.type, from: d.from, to: d.to, note: d.note || '', photo: d.photo || null, status: 'pending', ts: Date.now(), clash: clash.map(c => c.userId) });
    QS.save(); QS.closeSheet(); QS.render(); QS.toast('Request sent to the manager');
  };

  // call in
  QS.acts.callIn = () => QS.sheet("I can't make my shift", `<div class="banner orange">This tells the manager now. Please also phone them if you can.</div>
    <form data-form="callIn"><label>Reason</label><select name="reason"><option>Sick</option><option>Family emergency</option><option>Transport problem</option><option>Other</option></select>
    <label>Note (optional)</label><input name="note"><button class="btn warn" type="submit" style="margin-top:12px">Tell the manager</button></form>`);
  QS.forms.callIn = (f, d) => {
    S().calls.push({ id: QS.uid(), userId: QS.user.id, ts: Date.now(), date: QS.dk(), shift: QS.user.shift, reason: d.reason, note: d.note || '', seen: false });
    QS.save(); QS.closeSheet(); QS.render(); QS.toast('The manager has been told');
  };

  // shift swaps (colleague named, manager approves)
  QS.acts.swapNew = () => QS.sheet('Swap a shift', `<form data-form="swap"><label>Which day?</label><input type="date" name="date" required value="${QS.addDays(QS.dk(), 1)}">
    <label>Swap with</label><select name="with">${S().users.filter(u => u.active !== false && u.id !== QS.user.id && u.role !== 'manager').map(u => `<option value="${u.id}">${QS.esc(u.name)}</option>`).join('')}</select>
    <p class="muted">Agree it with your colleague first. The manager approves it.</p><button class="btn" type="submit">Send swap request</button></form>`);
  QS.forms.swap = (f, d) => { S().swaps.push({ id: QS.uid(), from: QS.user.id, to: d.with, date: d.date, status: 'pending', ts: Date.now() }); QS.save(); QS.closeSheet(); QS.toast('Swap request sent to the manager'); QS.render(); };
  QS.acts.goGuide = () => QS.go('me', 'guide');

  // maintenance
  QS.acts.maintNew = () => QS.sheet('Report broken equipment', `<form data-form="maint"><label>What is broken?</label><input name="item" required placeholder="e.g. Pie freezer door"><label>What is wrong?</label><textarea name="desc"></textarea>${QS.photoField('photo', 'Photo', false)}<button class="btn" type="submit" style="margin-top:12px">Send report</button></form>`);
  QS.forms.maint = (f, d) => { S().maint.push({ id: QS.uid(), ts: Date.now(), userId: QS.user.id, item: d.item.trim(), desc: d.desc, photo: d.photo || null, status: 'open' }); QS.save(); QS.closeSheet(); QS.toast('Report sent'); QS.render(); };
})();
