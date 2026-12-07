/* Office tab (manager only): staff, approvals, documents and invoices, inspection report, settings, backup. */
(function () {
  const QS = window.QS;
  const S = () => QS.state;
  QS.views.office = {};
  const V = QS.views.office;
  const LT = { annual: 'Annual leave', sick: 'Sick leave', family: 'Family responsibility', unpaid: 'Unpaid leave' };
  const DOC_TYPES = ['Certificate of Acceptability', 'Business licence', 'Fire safety certificate', 'Pest control record', 'Training', 'Other'];
  QS.officeExtra = QS.officeExtra || []; // Stage 2 modules register menu entries here

  const pendingCount = () => S().leave.filter(l => l.status === 'pending').length + S().calls.filter(c => !c.seen).length + S().maint.filter(m => m.status === 'open').length + S().swaps.filter(w => w.status === 'pending').length;
  const docSoon = () => S().docs.filter(d => d.expiry && QS.daysBetween(QS.dk(), d.expiry) <= 30).length;

  V.home = () => {
    const items = [
      ['staff', 'Staff', 'Add people, change roles and passwords', ''],
      ['approvals', 'Approvals', 'Leave, call-ins, broken equipment', pendingCount() ? pendingCount() + ' waiting' : ''],
      ['docs', 'Documents and invoices', 'Certificates, training, pest control, invoices', docSoon() ? docSoon() + ' expiring' : ''],
      ...QS.officeExtra.map(e => [e.key, e.title, e.desc, e.badge ? e.badge() : '']),
      ['inspection', 'Inspection Report', 'One tap for every record an inspector asks for', ''],
      ['settings', 'Settings and rules', 'Limits, shifts, section rules, equipment', ''],
      ['backup', 'Backup and restore', 'Keep a copy of everything', ''],
    ];
    return { title: 'Office', sub: 'Manager only', html: `<div class="page menugrid">${items.map(([k, t, d, b], i) => `<button class="tile" style="min-height:72px" data-act="officeGo" data-page="${k}"><div class="row sp"><div><span class="num">/${String(i + 1).padStart(2, '0')}</span><b>${QS.esc(t)}</b><span class="muted">${QS.esc(d)}</span></div>${b ? QS.chip('orange', b) : ''}</div></button>`).join('')}</div>` };
  };
  QS.acts.officeGo = el => QS.go('office', el.dataset.page);

  // ---------- staff ----------
  V.staff = () => ({
    title: 'Staff', back: true,
    html: `<div class="page"><button class="btn" data-act="staffEdit">Add a person</button><div class="card">${S().users.map(u => `<div class="item"><div class="grow"><b>${QS.esc(u.name)}</b> ${u.active === false ? QS.chip('grey', 'inactive') : ''}<br><span class="muted">${QS.roleLabel(u.role)} · ${u.shift} shift</span></div><button class="btn sec sm" data-act="staffEdit" data-id="${u.id}">Edit</button></div>`).join('')}</div>
      <div class="banner grey">Roles decide what each person sees. Employees never see other people's records, sick notes or cash-ups.</div></div>`,
  });
  QS.acts.staffEdit = el => {
    const u = el.dataset.id ? QS.byId(S().users, el.dataset.id) : { role: 'cashier', shift: 'day', active: true };
    QS.sheet(u.id ? 'Edit ' + u.name : 'Add a person', `<form data-form="staff"><input type="hidden" name="id" value="${u.id || ''}">
      <label>Name</label><input name="name" required value="${QS.esc(u.name || '')}">
      <div class="row"><div class="grow"><label>Role</label><select name="role">${['manager', 'merch', 'cashier', 'baker'].map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${QS.roleLabel(r)}</option>`).join('')}</select></div>
      <div class="grow"><label>Shift</label><select name="shift">${['day', 'evening', 'night'].map(r => `<option ${u.shift === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div></div>
      <label>WhatsApp number (for password reset codes)</label><input name="phone" type="tel" inputmode="tel" data-phone placeholder="e.g. 082 123 4567" value="${QS.esc(QS.fmtPhone(u.phone || ''))}">
      <label>${u.id ? 'New password (leave blank to keep)' : 'Password (8+ characters, with a letter and a number)'}</label><input name="pin" type="password" autocomplete="new-password" minlength="8" ${u.id ? '' : 'required'}>
      <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-weight:400"><input type="checkbox" name="active" ${u.active !== false ? 'checked' : ''} style="width:24px;min-height:24px"> Works here</label>
      ${QS.genBtnHtml()}
      <button class="btn" type="submit" style="margin-top:12px">Save</button></form>`);
  };
  QS.forms.staff = async (f, d) => {
    let u = d.id ? QS.byId(S().users, d.id) : null;
    const active = d.active === 'on';
    const nc = QS.checkName(d.name, { exceptId: d.id }); if (!nc.ok) return QS.toast(nc.msg);
    if (d.pin) { const pe = QS.checkPin(d.pin); if (pe) return QS.toast(pe); }
    const pc = QS.checkPhone(d.phone, { exceptId: d.id }); if (!pc.ok) return QS.toast(pc.msg);
    if (u && u.role === 'manager' && (d.role !== 'manager' || !active) && S().users.filter(x => x.role === 'manager' && x.active !== false).length < 2) return QS.toast('There must be at least one manager');
    if (!u) { u = await QS.makeUser(nc.name, d.role, d.shift, d.pin); S().users.push(u); }
    Object.assign(u, { name: nc.name, role: d.role, shift: d.shift, active, phone: pc.digits });
    if (d.pin) await QS.setPin(u, d.pin);
    QS.save(); QS.closeSheet(); QS.render();
  };

  // ---------- approvals ----------
  V.approvals = () => {
    const pend = S().leave.filter(l => l.status === 'pending'), calls = S().calls.slice().sort((a, b) => b.ts - a.ts).slice(0, 15), maint = S().maint.filter(m => m.status === 'open');
    return {
      title: 'Approvals', back: true,
      html: `<div class="page"><div class="card"><h2>Leave requests</h2>${pend.map(l => `<div class="item" style="flex-wrap:wrap"><div class="grow"><b>${QS.esc(QS.userName(l.userId))}</b> · ${LT[l.type]}<br><span class="muted">${QS.dfmt(l.from)} to ${QS.dfmt(l.to)}${l.note ? ' · ' + QS.esc(l.note) : ''}</span>
        ${l.clash && l.clash.length ? `<div class="banner orange">Clash: ${l.clash.map(QS.userName).map(QS.esc).join(', ')} (same role) already has approved leave then.</div>` : ''}${l.photo ? '<div>' + QS.thumb(l.photo) + '</div>' : ''}</div>
        <button class="btn ok sm" data-act="leaveDecide" data-id="${l.id}" data-s="approved">Approve</button><button class="btn danger sm" data-act="leaveDecide" data-id="${l.id}" data-s="declined">Decline</button></div>`).join('') || '<p class="muted">Nothing waiting.</p>'}</div>
      <div class="card"><h2>"I can't make my shift"</h2>${calls.map(c => `<div class="item"><div class="grow"><b>${QS.esc(QS.userName(c.userId))}</b> · ${QS.esc(c.reason)}<br><span class="muted">${QS.dtfmt(c.ts)} · ${c.shift} shift${c.note ? ' · ' + QS.esc(c.note) : ''}</span></div>${c.seen ? QS.chip('grey', 'seen') : `<button class="btn sm" data-act="callSeen" data-id="${c.id}">Seen</button>`}</div>`).join('') || '<p class="muted">None.</p>'}</div>
      <div class="card"><h2>Shift swaps</h2>${S().swaps.filter(w => w.status === 'pending').map(w => `<div class="item"><div class="grow"><b>${QS.esc(QS.userName(w.from))}</b> swaps with <b>${QS.esc(QS.userName(w.to))}</b><br><span class="muted">${QS.dfmt(w.date)}</span></div><button class="btn ok sm" data-act="swapDecide" data-id="${w.id}" data-s="approved">Approve</button><button class="btn danger sm" data-act="swapDecide" data-id="${w.id}" data-s="declined">Decline</button></div>`).join('') || '<p class="muted">None waiting.</p>'}</div>
      <div class="card"><h2>Broken equipment</h2>${maint.map(m => `<div class="item"><div class="grow"><b>${QS.esc(m.item)}</b><br><span class="muted">${QS.esc(QS.userName(m.userId))} · ${QS.dtfmt(m.ts)} ${QS.esc(m.desc || '')}</span>${m.photo ? '<div>' + QS.thumb(m.photo) + '</div>' : ''}</div><button class="btn sm ok" data-act="maintFixed" data-id="${m.id}">Fixed</button></div>`).join('') || '<p class="muted">Nothing reported.</p>'}</div></div>`,
    };
  };
  QS.acts.leaveDecide = el => { const l = QS.byId(S().leave, el.dataset.id); l.status = el.dataset.s; l.decidedBy = QS.user.id; QS.save(); QS.render(); };
  QS.acts.swapDecide = el => {
    const w = QS.byId(S().swaps, el.dataset.id); w.status = el.dataset.s;
    if (w.status === 'approved') { const r = S().roster[w.date] = S().roster[w.date] || {}, a = QS.shiftFor(w.from, w.date), b = QS.shiftFor(w.to, w.date); r[w.from] = b; r[w.to] = a; }
    QS.save(); QS.render();
  };
  QS.acts.callSeen = el => { QS.byId(S().calls, el.dataset.id).seen = true; QS.save(); QS.render(); };
  QS.acts.maintFixed = el => { QS.byId(S().maint, el.dataset.id).status = 'fixed'; QS.save(); QS.render(); };

  // ---------- documents + invoices ----------
  V.docs = () => {
    const docs = S().docs.slice().sort((a, b) => (a.expiry || '9').localeCompare(b.expiry || '9'));
    const inv = S().invoices.slice().sort((a, b) => b.ts - a.ts).slice(0, 40);
    const chip = d => { if (!d.expiry) return QS.chip('grey', 'no expiry'); const n = QS.daysBetween(QS.dk(), d.expiry); return QS.chip(n < 0 ? 'red' : n <= 30 ? 'orange' : 'green', n < 0 ? 'EXPIRED ' + QS.dfmt(d.expiry) : (n <= 30 ? n + ' days · ' : '') + QS.dfmt(d.expiry)); };
    return {
      title: 'Documents', sub: 'Certificates, training, invoices', back: true,
      html: `<div class="page"><button class="btn" data-act="docNew">Add a document</button>
        <div class="card"><h2>Certificates and records</h2>${docs.map(d => `<div class="item"><div class="grow"><b>${QS.esc(d.name)}</b><br><span class="muted">${QS.esc(d.type)}${d.userId ? ' · ' + QS.esc(QS.userName(d.userId)) : ''}</span>${d.photo ? '<div>' + QS.thumb(d.photo) + '</div>' : ''}</div>${chip(d)}</div>`).join('') || '<p class="muted">None yet.</p>'}</div>
        <div class="card"><h2>Invoices (filed by supplier and date)</h2><p class="muted">Keep for at least 5 years (SARS record-keeping, please confirm with your accountant).</p>${inv.map(i => `<div class="item"><div class="grow"><b>${QS.esc(i.supplier)}</b> ${i.invoiceNo ? '#' + QS.esc(i.invoiceNo) : ''}<br><span class="muted">${QS.dfmt(i.date)} · ${i.lines.length} item(s) · ${QS.esc(QS.userName(i.userId))}</span>${i.lines.filter(l => l.short || l.damaged).map(l => `<div class="muted" style="color:var(--orange)">${QS.esc((QS.byId(S().products, l.productId) || {}).name)}: ${l.short ? 'short ' + l.short : ''} ${l.damaged ? 'damaged ' + l.damaged : ''}</div>`).join('')}${i.photo ? '<div>' + QS.thumb(i.photo) + '</div>' : ''}</div>${i.discrepancy ? QS.chip('orange', 'check') : ''}</div>`).join('') || '<p class="muted">No deliveries received yet.</p>'}</div></div>`,
    };
  };
  QS.acts.docNew = () => QS.sheet('Add a document', `<form data-form="doc"><label>Type</label><select name="type">${DOC_TYPES.map(t => `<option>${t}</option>`).join('')}</select>
    <label>Name</label><input name="name" required placeholder="e.g. Certificate of Acceptability"><label>Expiry date (reminders start 30 days before)</label><input name="expiry" type="date">
    <label>Belongs to (training only)</label><select name="user"><option value="">Nobody</option>${S().users.map(u => `<option value="${u.id}">${QS.esc(u.name)}</option>`).join('')}</select>
    ${QS.photoField('photo', 'Photo of the paper', false)}<button class="btn" type="submit" style="margin-top:12px">Save</button></form>`);
  QS.forms.doc = (f, d) => { S().docs.push({ id: QS.uid(), type: d.type, name: d.name.trim(), expiry: d.expiry || null, photo: d.photo || null, userId: d.user || null }); QS.save(); QS.closeSheet(); QS.render(); };

  // ---------- inspection report ----------
  QS.inspectionHtml = (from, to) => {
    const inR = d => d >= from && d <= to, tn = id => (QS.byId(S().targets, id) || {}).name || '?', pn = id => (QS.byId(S().products, id) || {}).name || '?';
    const T = S().temps.filter(r => inR(r.date)).sort((a, b) => a.ts - b.ts);
    const W = S().waste.filter(w => inR(w.date)), th = S().thaws.filter(t => inR(t.date)), H = S().hygiene.filter(h => inR(h.date));
    const C = S().cleanDone.filter(c => inR(c.date)), MC = S().coffeeClean.filter(c => inR(c.date)), ML = S().milk.filter(m => inR(m.date));
    const trn = S().docs.filter(d => ['Training', 'Pest control record', 'Certificate of Acceptability', 'Fire safety certificate', 'Business licence'].includes(d.type));
    const R = S().invoices.filter(i => inR(i.date) && i.discrepancy);
    const tbl = (head, rows) => `<div class="tscroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('') || `<tr><td colspan="${head.length}">No records in this period.</td></tr>`}</table></div>`;
    return `<div class="card"><h2>${QS.esc(S().settings.shopName)}: Inspection Report</h2><p>Period: <b>${QS.dfmt(from)}</b> to <b>${QS.dfmt(to)}</b>. Printed ${QS.dtfmt(Date.now())} by ${QS.esc(QS.user.name)}.</p>
      <p class="muted">Based on R638 of 2018 (food premises hygiene). Temperature limits: fridges 5 °C or colder (milk 4 °C), freezers -12 °C or colder, hot holding 60 °C or hotter.</p></div>
      <div class="card"><h2>Temperature log (${T.length} readings, ${T.filter(r => !r.ok).length} out of limit)</h2>${tbl(['Date', 'Time', 'Unit', 'Reading', 'Method', 'By', 'Result / action'], T.map(r => `<tr class="${r.ok ? '' : 'rowbad'}"><td>${QS.dfmt(r.date)}</td><td>${QS.hm(r.ts)}</td><td>${QS.esc(tn(r.targetId))}</td><td>${r.value}°C</td><td>${QS.esc(r.method)}</td><td>${QS.esc(QS.userName(r.userId))}</td><td>${r.ok ? 'OK' : 'OUT: ' + QS.esc(r.note)}</td></tr>`))}</div>
      <div class="card"><h2>Thawing (${th.length})</h2>${tbl(['Date', 'Item', 'Qty', 'Out', 'Outcome', 'By'], th.map(t => `<tr><td>${QS.dfmt(t.date)}</td><td>${QS.esc(pn(t.productId))}</td><td>${t.qty}</td><td>${QS.hm(t.out)}</td><td>${t.status}</td><td>${QS.esc(QS.userName(t.userId))}</td></tr>`))}</div>
      <div class="card"><h2>Cleaning (${C.length + MC.length} records)</h2>${tbl(['Date', 'Time', 'Task', 'By', 'Photos'], C.map(c => { const it = QS.byId(S().clean, c.itemId) || { name: '?' }; return `<tr><td>${QS.dfmt(c.date)}</td><td>${QS.hm(c.ts)}</td><td>${QS.esc(it.name)}</td><td>${QS.esc(QS.userName(c.userId))}</td><td>${c.before ? QS.thumb(c.before) : ''}${c.after ? QS.thumb(c.after) : ''}</td></tr>`; }).concat(MC.map(c => `<tr><td>${QS.dfmt(c.date)}</td><td>${QS.hm(c.ts)}</td><td>Coffee machine daily clean</td><td>${QS.esc(QS.userName(c.userId))}</td><td></td></tr>`)))}</div>
      <div class="card"><h2>Coffee station milk log (${ML.length})</h2>${tbl(['Opened', 'Milk', 'By', 'Status'], ML.map(m => `<tr><td>${QS.dtfmt(m.ts)}</td><td>${QS.esc(m.label || 'Milk')}</td><td>${QS.esc(QS.userName(m.userId))}</td><td>${m.status}</td></tr>`))}</div>
      <div class="card"><h2>Staff hygiene checks (${H.length}, ${H.filter(h => h.flag).length} flagged)</h2>${tbl(['Date', 'Time', 'Name', 'Result'], H.map(h => `<tr><td>${QS.dfmt(h.date)}</td><td>${QS.hm(h.ts)}</td><td>${QS.esc(QS.userName(h.userId))}</td><td>${h.flag ? 'FLAGGED ' + QS.esc(h.note) : 'All clear'}</td></tr>`))}</div>
      <div class="card"><h2>Waste (${QS.money(W.reduce((s, w) => s + w.value, 0))})</h2>${tbl(['Date', 'Item', 'Qty', 'Value', 'Reason', 'By'], W.map(w => `<tr><td>${QS.dfmt(w.date)}</td><td>${QS.esc(pn(w.productId))}</td><td>${w.qty}</td><td>${QS.money(w.value)}</td><td>${w.reason}</td><td>${QS.esc(QS.userName(w.userId))}</td></tr>`))}</div>
      <div class="card"><h2>Deliveries with short or damaged items (${R.length})</h2>${tbl(['Date', 'Supplier', 'Invoice', 'Problem'], R.map(i => `<tr><td>${QS.dfmt(i.date)}</td><td>${QS.esc(i.supplier)}</td><td>${QS.esc(i.invoiceNo)}</td><td>${i.lines.filter(l => l.short || l.damaged).map(l => QS.esc(pn(l.productId)) + (l.short ? ' short ' + l.short : '') + (l.damaged ? ' damaged ' + l.damaged : '')).join('; ')}</td></tr>`))}</div>
      <div class="card"><h2>Certificates, training and pest control</h2>${tbl(['Type', 'Name', 'Person', 'Expiry'], trn.map(d => `<tr><td>${QS.esc(d.type)}</td><td>${QS.esc(d.name)}</td><td>${d.userId ? QS.esc(QS.userName(d.userId)) : ''}</td><td>${d.expiry ? QS.dfmt(d.expiry) + (QS.daysBetween(QS.dk(), d.expiry) < 0 ? ' (EXPIRED)' : '') : ''}</td></tr>`))}</div>`;
  };
  V.inspection = () => {
    const p = QS.nav.params, to = p.to || QS.dk(), from = p.from || QS.addDays(to, -29);
    return {
      title: 'Inspection Report', back: true,
      html: `<div class="page"><div class="card noprint"><div class="row"><div class="grow"><label>From</label><input type="date" id="insfrom" value="${from}"></div><div class="grow"><label>To</label><input type="date" id="insto" value="${to}"></div></div>
        <div class="btns"><button class="btn" data-act="insRun">Show report</button><button class="btn sec" data-act="insPrint">Print / save as PDF</button></div></div>${QS.inspectionHtml(from, to)}</div>`,
    };
  };
  QS.acts.insRun = () => { QS.nav.params.from = document.getElementById('insfrom').value; QS.nav.params.to = document.getElementById('insto').value; QS.render(); };
  QS.acts.insPrint = () => { QS.hydratePhotos(); setTimeout(() => window.print(), 150); };

  // ---------- settings + rules ----------
  V.settings = () => {
    const s = S().settings;
    return {
      title: 'Settings and rules', back: true,
      html: `<div class="page"><form class="card" data-form="settings"><h2>Shop</h2><label>Shop name</label><input name="shopName" value="${QS.esc(s.shopName)}">
        <div class="row"><div class="grow"><label>Warn before expiry (days)</label><input name="expiryWarnDays" type="number" min="0" value="${s.expiryWarnDays}"></div><div class="grow"><label>Thaw: sell or bin (hours)</label><input name="thawHours" type="number" min="1" value="${s.thawHours}"></div></div>
        <div class="row"><div class="grow"><label>Opened milk: bin after (days)</label><input name="milkDays" type="number" min="1" value="${s.milkDays}"></div><div class="grow"><label>Task overdue after (minutes)</label><input name="overdueMin" type="number" min="10" value="${s.overdueMin}"></div></div>
        <label>Where expired goods go</label><input name="expiredLocation" value="${QS.esc(s.expiredLocation)}">
        ${['day', 'evening', 'night'].map(k => `<div class="row"><div class="grow"><label>${k} shift starts</label><input type="time" name="${k}0" value="${s.shifts[k][0]}"></div><div class="grow"><label>ends</label><input type="time" name="${k}1" value="${s.shifts[k][1]}"></div></div>`).join('')}
        <button class="btn" type="submit" style="margin-top:12px">Save settings</button></form>
        <div class="card"><h2>Section rules</h2><p class="muted">Shown in the Rules panel next to the work. Confirm with your local environmental health office.</p>${Object.keys(S().rules).map(k => `<div class="item"><div class="grow"><b>${QS.esc(k === 'thawing' ? 'Thawing' : k === 'waste' ? 'Expired and waste area' : QS.sectionName(k) || k)}</b></div><button class="btn sec sm" data-act="ruleEdit" data-id="${k}">Edit</button></div>`).join('')}</div>
        <div class="card"><h2>Temperature equipment</h2>${S().targets.map(t => `<div class="item"><div class="grow"><b>${QS.esc(t.name)}</b><br><span class="muted">${QS.limitText(t)} · readings at ${t.times.join(', ')}</span></div><button class="btn sec sm" data-act="targetEdit" data-id="${t.id}">Edit</button></div>`).join('')}<button class="btn sec" data-act="targetEdit" style="margin-top:8px">Add a fridge, freezer or warmer</button></div></div>`,
    };
  };
  QS.forms.settings = (f, d) => {
    const s = S().settings;
    Object.assign(s, { shopName: d.shopName.trim(), expiryWarnDays: parseInt(d.expiryWarnDays) || 0, thawHours: parseInt(d.thawHours) || 24, milkDays: parseInt(d.milkDays) || 3, overdueMin: parseInt(d.overdueMin) || 60, expiredLocation: d.expiredLocation.trim() });
    ['day', 'evening', 'night'].forEach(k => { s.shifts[k] = [d[k + '0'], d[k + '1']]; });
    QS.save(); QS.toast('Saved'); QS.render();
  };
  QS.acts.ruleEdit = el => {
    const k = el.dataset.id, r = S().rules[k] || {};
    QS.sheet('Edit rules', `<form data-form="rule"><input type="hidden" name="k" value="${k}"><label>How to pack</label><textarea name="pack">${QS.esc(r.pack || '')}</textarea><label>Temperature limit</label><input name="temp" value="${QS.esc(r.temp || '')}"><label>How to record</label><textarea name="record">${QS.esc(r.record || '')}</textarea><button class="btn" type="submit" style="margin-top:12px">Save</button></form>`);
  };
  QS.forms.rule = (f, d) => { S().rules[d.k] = { pack: d.pack, temp: d.temp, record: d.record }; QS.save(); QS.closeSheet(); QS.toast('Saved'); };
  QS.acts.targetEdit = el => {
    const t = el.dataset.id ? QS.byId(S().targets, el.dataset.id) : { type: 'fridge', dir: 'max', limit: 5, times: ['08:00', '20:00'], sectionId: 'colds', zone: 'merchB' };
    QS.sheet(t.id ? 'Edit ' + t.name : 'Add equipment', `<form data-form="target"><input type="hidden" name="id" value="${t.id || ''}"><label>Name</label><input name="name" required value="${QS.esc(t.name || '')}">
      <div class="row"><div class="grow"><label>Type</label><select name="type">${['fridge', 'freezer', 'warmer'].map(x => `<option ${t.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="grow"><label>Section</label><select name="sectionId">${S().sections.map(s => `<option value="${s.id}" ${t.sectionId === s.id ? 'selected' : ''}>${QS.esc(s.name)}</option>`).join('')}</select></div></div>
      <div class="row"><div class="grow"><label>Limit °C</label><input name="limit" type="number" step="0.1" value="${t.limit}"></div><div class="grow"><label>Must be</label><select name="dir"><option value="max" ${t.dir === 'max' ? 'selected' : ''}>at or below</option><option value="min" ${t.dir === 'min' ? 'selected' : ''}>at or above</option></select></div></div>
      <label>Reading times (comma separated, 24h)</label><input name="times" value="${t.times.join(', ')}">
      <button class="btn" type="submit" style="margin-top:12px">Save</button></form>`);
  };
  QS.forms.target = (f, d) => {
    let t = d.id ? QS.byId(S().targets, d.id) : null;
    if (!t) { t = { id: QS.uid(), zone: d.sectionId === 'bakery' ? 'bakery' : d.sectionId === 'coffee' ? 'cashier' : 'merchB' }; S().targets.push(t); }
    const times = d.times.split(',').map(x => x.trim()).filter(x => /^\d{1,2}:\d{2}$/.test(x)).map(x => x.padStart(5, '0'));
    Object.assign(t, { name: d.name.trim(), type: d.type, sectionId: d.sectionId, limit: QS.num(d.limit), dir: d.dir, times: times.length ? times : ['08:00'] });
    QS.save(); QS.closeSheet(); QS.render();
  };

  // ---------- backup ----------
  V.backup = () => ({
    title: 'Backup and restore', back: true,
    html: `<div class="page"><div class="card"><h2>Download a backup</h2><p class="muted">All data and photos in one file. Do this weekly and keep the file somewhere safe (email it to yourself). The data lives on this device only.</p><button class="btn" data-act="backupDl">Download backup</button></div>
      <div class="card"><h2>Restore from a backup</h2><p class="muted">This replaces everything on this device.</p><input type="file" id="restoreFile" accept="application/json"></div>
      <div class="card"><h2>Start again</h2><p class="muted">Erases everything on this device (download a backup first).</p><button class="btn danger" data-act="resetAll">Erase everything</button></div></div>`,
  });
  QS.acts.backupDl = async () => {
    const photos = await QS.photo.all();
    const blob = new Blob([JSON.stringify({ app: 'quickshop-ops', v: 1, at: new Date().toISOString(), state: S(), photos })], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `centurion-backup-${QS.dk()}.json`; document.body.appendChild(a); a.click(); a.remove();
    QS.toast('Backup downloaded');
  };
  document.addEventListener('change', async e => {
    if (e.target.id !== 'restoreFile' || !e.target.files[0]) return;
    try {
      const j = JSON.parse(await e.target.files[0].text());
      if (j.app !== 'quickshop-ops' || !j.state) throw new Error('bad');
      if (!confirm('Replace everything on this device with this backup?')) return;
      QS.state = Object.assign(QS.defaults(), j.state); QS.saveNow();
      await QS.photo.clear(); for (const [k, v] of Object.entries(j.photos || {})) await QS.photo.put(k, v);
      QS.logout(); QS.toast('Backup restored. Log in again.');
    } catch { QS.toast('That is not a backup file from this app'); }
  });
  QS.acts.resetAll = async () => { if (confirm('Erase ALL data on this device?') && confirm('Really erase everything? This cannot be undone.')) { QS.reset(); await QS.photo.clear(); QS.user = null; QS.render(); } };
})();
