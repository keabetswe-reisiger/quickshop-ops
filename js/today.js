/* Today tab: tasks for this shift (generated from checks, counts and cleaning), clock in/out, handover. */
(function () {
  const QS = window.QS;
  const S = () => QS.state;
  const COUNT_TIME = { bakery: '06:30', dairy: '07:00', colds: '08:00', freezers: '09:00', shelves: '10:00', storeroom: '11:00', coffee: '12:00' };

  // ---------- who owns what ----------
  const active = () => S().users.filter(u => u.active !== false);
  QS.assignees = (zone, date, shift, key) => {
    const U = active(), wk = QS.weekNo(date), mgr = U.filter(u => u.role === 'manager');
    if (zone === 'bakery') { const b = U.filter(u => u.role === 'baker'); return b.length ? b : mgr; }
    if (zone === 'merchA' || zone === 'merchB') {
      const m = U.filter(u => u.role === 'merch').sort((a, b) => a.name.localeCompare(b.name));
      if (!m.length) return mgr;
      return [m[(zone === 'merchA' ? wk : wk + 1) % m.length]]; // halves swap every week
    }
    if (zone === 'cashier') {
      let c = U.filter(u => u.role === 'cashier' && u.shift === shift);
      if (!c.length) c = U.filter(u => u.role === 'cashier');
      if (!c.length) return mgr;
      return [c[(wk + QS.hash(key || '')) % c.length]]; // rotates weekly
    }
    return mgr;
  };
  QS.assigneeNames = (zone, date, shift) => QS.assignees(zone, date, shift, '').map(u => u.name).join(', ');

  // ---------- task generation ----------
  QS.tasksFor = (date = QS.dk()) => {
    const out = [];
    const add = t => { t.date = date; t.shift = QS.shiftOf(t.time); out.push(t); };
    S().targets.forEach(t => QS.targetSlots(t, date).forEach(sl => add({
      key: `t:${t.id}:${sl.time}`, kind: 'temp', title: `Temperature: ${t.name}`, time: sl.time, ref: t.id,
      who: QS.assignees(t.zone, date, QS.shiftOf(sl.time), t.id).map(u => u.id), done: sl.rec ? { by: sl.rec.userId, at: sl.rec.ts, bad: !sl.rec.ok } : null,
    })));
    S().sections.forEach(s => {
      const prods = S().products.filter(p => p.sectionId === s.id && p.active !== false);
      if (!prods.length) return;
      const ids = new Set(S().counts.filter(c => c.date === date && c.sectionId === s.id).map(c => c.productId));
      const full = prods.every(p => ids.has(p.id)), last = S().counts.filter(c => c.date === date && c.sectionId === s.id).slice(-1)[0];
      const time = s.countTime || COUNT_TIME[s.id] || '10:00';
      add({ key: `n:${s.id}`, kind: 'count', title: `Stock count: ${s.name}`, sub: ids.size && !full ? `${ids.size} of ${prods.length} counted` : '', time, ref: s.id,
        who: QS.assignees(s.zone, date, QS.shiftOf(time), s.id).map(u => u.id), done: full && last ? { by: last.userId, at: last.ts } : null });
    });
    S().clean.filter(c => QS.cleanDue(c, date)).forEach(c => {
      const rec = QS.cleanRec(c, date), cc = c.id === 'c_coffee_d' ? S().coffeeClean.find(x => x.date === date) : null;
      const d = rec || cc;
      add({ key: `c:${c.id}`, kind: 'clean', title: c.name, time: c.time, ref: c.id, photo: c.photo, who: QS.assignees(c.zone, date, c.shift || QS.shiftOf(c.time), c.id).map(u => u.id), done: d ? { by: d.userId, at: d.ts } : null });
    });
    active().filter(u => u.role !== 'manager').forEach(u => {
      const sh = u.shift || 'day', time = S().settings.shifts[sh][0], rec = S().hygiene.find(h => h.date === date && h.userId === u.id);
      add({ key: `h:${u.id}`, kind: 'hygiene', title: 'Start-of-shift hygiene check', time, ref: u.id, who: [u.id], done: rec ? { by: u.id, at: rec.ts, bad: rec.flag } : null });
    });
    S().tasks.filter(t => t.freq === 'daily' || t.date === date).forEach(t => {
      const d = S().taskDone[`${date}|x:${t.id}`];
      add({ key: `x:${t.id}`, kind: 'custom', title: t.title, time: t.time, ref: t.id, photo: t.photo, who: t.assignee ? [t.assignee] : [], done: d || null });
    });
    return out.sort((a, b) => a.time.localeCompare(b.time));
  };
  // status: done / due / overdue / upcoming
  QS.taskStatus = t => {
    if (t.done) return t.done.bad ? 'orange' : 'green';
    const due = QS.at(t.date, t.time), now = Date.now(), over = S().settings.overdueMin * 60000;
    if (now > due + over) return 'red';
    if (now >= due - 30 * 60000) return 'orange';
    return 'grey';
  };
  const statusText = (t, st) => t.done ? (t.done.bad ? 'Done: flagged' : 'Done ' + QS.hm(t.done.at)) : st === 'red' ? 'OVERDUE' : st === 'orange' ? 'Due now' : 'Later';

  QS.myTasks = (date = QS.dk()) => QS.tasksFor(date).filter(t => t.who.includes(QS.user.id) && (QS.user.role === 'manager' || t.shift === (QS.user.shift || 'day') || (!t.done && QS.taskStatus(t) === 'red')));

  const taskRow = (t, showWho) => {
    const st = QS.taskStatus(t);
    return `<div class="card task ${st}"><div class="row sp"><div class="grow"><b>${QS.esc(t.title)}</b><div class="muted">${t.time}${t.sub ? ' · ' + QS.esc(t.sub) : ''}${showWho ? ' · ' + QS.esc(t.who.map(QS.userName).join(', ') || 'unassigned') : ''}${t.done ? ' · ' + QS.esc(QS.userName(t.done.by)) : ''}</div></div>
      ${t.done ? QS.chip(st, statusText(t, st)) : `<button class="btn sm ${st === 'red' ? 'danger' : ''}" data-act="doTask" data-key="${QS.esc(t.key)}">${st === 'red' ? 'Do now' : 'Do it'}</button>`}</div></div>`;
  };

  QS.acts.doTask = el => {
    const t = QS.tasksFor().find(x => x.key === el.dataset.key); if (!t) return;
    if (t.kind === 'temp') return QS.acts.takeTemp({ dataset: { id: t.ref } });
    if (t.kind === 'count') return QS.go('shop', 'count', { id: t.ref });
    if (t.kind === 'clean') return QS.acts.cleanTick({ dataset: { id: t.ref } });
    if (t.kind === 'hygiene') return QS.go('checks', 'home', { seg: 'hygiene' });
    if (t.kind === 'custom') {
      if (t.photo) return QS.sheet(t.title, `<form data-form="customDone"><input type="hidden" name="key" value="${QS.esc(t.key)}">${QS.photoField('photo', 'Photo', true)}<button class="btn" type="submit" style="margin-top:12px">Done</button></form>`);
      return QS.forms.customDone(null, { key: t.key });
    }
  };
  QS.forms.customDone = (f, d) => { S().taskDone[`${QS.dk()}|${d.key}`] = { by: QS.user.id, at: Date.now(), photo: d.photo || null }; QS.save(); QS.closeSheet(); QS.render(); };

  // ---------- clock ----------
  const openClock = uid => S().clock.find(c => c.userId === uid && !c.out);
  QS.acts.clockIn = () => { S().clock.push({ id: QS.uid(), userId: QS.user.id, in: Date.now(), out: null, date: QS.dk() }); QS.save(); QS.render(); QS.toast('Clocked in. Check the handover below.'); };
  QS.acts.clockOut = () => {
    const open = QS.tasksFor().filter(t => t.who.includes(QS.user.id) && !t.done && QS.taskStatus(t) !== 'grey');
    QS.sheet('Clock out', `${open.length ? `<div class="banner orange"><b>${open.length} task${open.length > 1 ? 's' : ''} not done.</b> The next shift will see them.</div>` : '<div class="banner green">All your tasks are done.</div>'}
      <form data-form="clockOut"><label>Handover note for the next shift</label><textarea name="note" placeholder="e.g. Dairy counted. Freezer door sticks. 2 pies thawing."></textarea><button class="btn" type="submit" style="margin-top:10px">Clock out</button></form>`);
  };
  QS.forms.clockOut = (f, d) => {
    const c = openClock(QS.user.id); if (c) c.out = Date.now();
    if ((d.note || '').trim()) QS.event({ type: 'handover', note: d.note.trim() });
    QS.save(); QS.closeSheet(); QS.render(); QS.toast('Clocked out');
  };
  QS.acts.ackNotice = el => { S().noticeAck[`${el.dataset.id}|${QS.user.id}`] = Date.now(); QS.save(); QS.render(); };

  // ---------- outstanding / alerts ----------
  QS.alerts = () => {
    const a = [], now = Date.now();
    const exp = S().batches.filter(b => b.qty > 0 && QS.expState(b.expiry) === 'expired').length;
    if (exp) a.push({ c: 'red', t: `${exp} expired batch${exp > 1 ? 'es' : ''} still in stock. Remove them in Shop.` });
    const th = S().thaws.filter(t => t.status === 'thawing' && t.due < now).length;
    if (th) a.push({ c: 'red', t: `${th} thawed item${th > 1 ? 's are' : ' is'} past the sell-by time.` });
    const milk = S().milk.filter(m => m.status === 'open' && now - m.ts > S().settings.milkDays * 86400000).length;
    if (milk) a.push({ c: 'red', t: `${milk} opened milk carton${milk > 1 ? 's are' : ' is'} too old. Bin ${milk > 1 ? 'them' : 'it'}.` });
    const out = S().temps.filter(r => r.date === QS.dk() && !r.ok).length;
    if (out) a.push({ c: 'red', t: `${out} temperature reading${out > 1 ? 's' : ''} out of limit today.` });
    return a;
  };

  QS.views.today = {};
  QS.views.today.home = () => {
    const me = QS.user, mgr = QS.isMgr(), clock = openClock(me.id);
    const notices = S().notices.filter(n => n.requireAck && !S().noticeAck[`${n.id}|${me.id}`]);
    const handover = S().events.filter(e => e.type === 'handover').slice(-3).reverse();
    const al = QS.alerts();
    let body = '';
    { const all = mgr ? QS.tasksFor() : QS.myTasks(), d = all.filter(t => t.done).length; body += `<div class="card"><h2>Tasks today</h2><div class="bigv">${d} of ${all.length} done</div>${QS.bar('Done', d + '/' + all.length, all.length ? d * 100 / all.length : 0, 'green')}${QS.bar('Overdue', all.filter(t => !t.done && QS.taskStatus(t) === 'red').length, all.length ? all.filter(t => !t.done && QS.taskStatus(t) === 'red').length * 100 / all.length : 0, 'red')}</div>`; }
    if (window.Notification && Notification.permission === 'default') body += `<div class="banner grey">Want reminders when a task is due? <button class="btn sm sec" data-act="enableNotify">Turn on</button></div>`;
    body += notices.map(n => `<div class="card" style="border-color:var(--orange)"><b>${QS.esc(n.title)}</b><p>${QS.esc(n.body)}</p><button class="btn sm" data-act="ackNotice" data-id="${n.id}">I have read this</button></div>`).join('');
    if (!mgr) {
      const tasks = QS.myTasks(), todo = tasks.filter(t => !t.done), dn = tasks.filter(t => t.done);
      body += `<div class="card"><div class="row sp"><div><b>${clock ? 'On shift since ' + QS.hm(clock.in) : 'Not clocked in'}</b><div class="muted">${QS.esc(me.name)} · ${QS.roleLabel(me.role)} · ${me.shift} shift</div></div>
        <button class="btn sm ${clock ? 'sec' : ''}" data-act="${clock ? 'clockOut' : 'clockIn'}">${clock ? 'Clock out' : 'Clock in'}</button></div></div>`;
      body += `<div class="card"><h2>Handover from the last shift</h2>${handover.map(h => `<div class="item"><div><b>${QS.esc(QS.userName(h.userId))}</b> <span class="muted">${QS.dtfmt(h.ts)}</span><br>${QS.esc(h.note)}</div></div>`).join('') || '<p class="muted">No handover note yet.</p>'}
        ${al.map(x => `<div class="banner ${x.c}">${QS.esc(x.t)}</div>`).join('')}<button class="btn sec sm" data-act="goHistoryFromToday">See where the last person stopped</button></div>`;
      S().docs.filter(d => d.userId === me.id && d.expiry && QS.daysBetween(QS.dk(), d.expiry) <= 30).forEach(d => { const n = QS.daysBetween(QS.dk(), d.expiry); body += `<div class="banner ${n < 0 ? 'red' : 'orange'}">${QS.esc(d.name)} ${n < 0 ? 'has lapsed' : 'runs out in ' + n + ' days'}. Tell the manager so it can be renewed.</div>`; });
      body += `<h2 style="margin:14px 0 4px">My tasks</h2>${todo.map(t => taskRow(t)).join('') || '<div class="banner green">Nothing left to do right now.</div>'}`;
      if (dn.length) body += `<h2 style="margin:14px 0 4px">Done</h2>${dn.map(t => taskRow(t)).join('')}`;
    } else {
      const tasks = QS.tasksFor(), over = tasks.filter(t => !t.done && QS.taskStatus(t) === 'red'), now = tasks.filter(t => !t.done && QS.taskStatus(t) === 'orange');
      const pend = S().leave.filter(l => l.status === 'pending').length + S().calls.filter(c => !c.seen).length;
      const docs = S().docs.filter(d => d.expiry && QS.daysBetween(QS.dk(), d.expiry) <= 30).length;
      body += `<div class="tiles"><div class="tile ${over.length ? 'red' : 'green'}"><b class="big">${over.length}</b>overdue tasks</div>
        <div class="tile ${now.length ? 'orange' : 'green'}"><b class="big">${now.length}</b>due now</div>
        <div class="tile ${pend ? 'orange' : 'green'}" data-act="goApprovals" style="cursor:pointer"><b class="big">${pend}</b>to approve</div>
        <div class="tile ${docs ? 'orange' : 'green'}" data-act="goDocs" style="cursor:pointer"><b class="big">${docs}</b>documents expiring</div></div>`;
      body += al.map(x => `<div class="banner ${x.c}">${QS.esc(x.t)}</div>`).join('');
      const ns = QS.noShows ? QS.noShows(QS.addDays(QS.dk(), -1)) : [];
      if (ns.length) body += `<div class="banner red"><b>No-show yesterday:</b> ${QS.esc(ns.map(u => u.name).join(', '))}. Log your contact attempts in Office &gt; Pay period.</div>`;
      if (QS.dailySummary) body += `<div class="card"><h2>Yesterday at a glance</h2>${QS.dailySummary(QS.addDays(QS.dk(), -1)).map(x => `<div class="banner ${x.c}" style="margin:4px 0">${QS.esc(x.t)}</div>`).join('')}</div>`;
      const who = new Map();
      tasks.forEach(t => t.who.forEach(id => { if (!who.has(id)) who.set(id, []); who.get(id).push(t); }));
      body += `<div class="btns"><button class="btn sec" data-act="addTask">Add a task</button></div>`;
      for (const [id, ts] of [...who.entries()].sort((a, b) => QS.userName(a[0]).localeCompare(QS.userName(b[0])))) {
        const u = QS.byId(S().users, id), od = ts.filter(t => !t.done && QS.taskStatus(t) === 'red').length, dn = ts.filter(t => t.done).length, cl = openClock(id);
        body += `<div class="card"><div class="row sp"><div><b>${QS.esc(QS.userName(id))}</b> <span class="muted">${QS.roleLabel(u.role)}</span></div><div>${cl ? QS.chip('green', 'on shift') : ''} ${od ? QS.chip('red', od + ' overdue') : QS.chip('grey', dn + '/' + ts.length + ' done')}</div></div>
          ${ts.filter(t => !t.done && QS.taskStatus(t) !== 'grey').slice(0, 4).map(t => `<div class="muted">• ${t.time} ${QS.esc(t.title)}</div>`).join('')}</div>`;
      }
    }
    return { title: 'Today', sub: `${QS.dfmt(QS.dk())} · ${QS.esc(me.name)}`, html: `<div class="page">${body}</div>` };
  };
  QS.acts.goHistoryFromToday = () => QS.go('shop', 'history');
  QS.acts.goApprovals = () => QS.go('office', 'approvals');
  QS.acts.goDocs = () => QS.go('office', 'docs');
  QS.acts.enableNotify = () => window.Notification && Notification.requestPermission().then(() => QS.render());

  QS.acts.addTask = () => QS.sheet('Add a task', `<form data-form="addTask"><label>What needs doing?</label><input name="title" required>
    <div class="row"><div class="grow"><label>Time</label><input name="time" type="time" value="10:00" required></div><div class="grow"><label>How often</label><select name="freq"><option value="once">Today only</option><option value="daily">Every day</option></select></div></div>
    <label>Who</label><select name="who">${active().map(u => `<option value="${u.id}">${QS.esc(u.name)} (${QS.roleLabel(u.role)})</option>`).join('')}</select>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-weight:400"><input type="checkbox" name="photo" style="width:24px;min-height:24px"> Needs a photo when done</label>
    <button class="btn" type="submit" style="margin-top:12px">Add task</button></form>`);
  QS.forms.addTask = (f, d) => { S().tasks.push({ id: QS.uid(), title: d.title.trim(), time: d.time, freq: d.freq, date: QS.dk(), assignee: d.who, photo: d.photo === 'on' }); QS.save(); QS.closeSheet(); QS.render(); };

  // ---------- reminders (run while the app is open) ----------
  QS.remindTick = () => {
    if (!QS.user) return;
    const now = Date.now(), over = S().settings.overdueMin * 60000, N = S().notified;
    const mine = QS.isMgr() ? [] : QS.myTasks().filter(t => !t.done);
    const ping = (id, title, body) => {
      if (N[id]) return; N[id] = now;
      QS.toast(title + ': ' + body);
      if (window.Notification && Notification.permission === 'granted') { try { new Notification(title, { body }); } catch { } }
      QS.save();
    };
    mine.forEach(t => {
      const due = QS.at(t.date, t.time);
      if (now >= due + over) ping(`${t.date}|${t.key}|2`, 'Reminder again', t.title);
      else if (now >= due) ping(`${t.date}|${t.key}|1`, 'Task due', t.title);
    });
    if (QS.isMgr()) QS.tasksFor().filter(t => !t.done && now >= QS.at(t.date, t.time) + over * 2).forEach(t => ping(`${t.date}|${t.key}|m`, 'Overdue for ' + (t.who.map(QS.userName).join(', ') || 'nobody'), t.title));
  };
})();
