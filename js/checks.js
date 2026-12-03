/* Checks tab: temperatures, thawing, cleaning, start-of-shift hygiene, coffee station. */
(function () {
  const QS = window.QS;
  const S = () => QS.state;
  const SEGS = [['temps', 'Temperatures'], ['thaw', 'Thawing'], ['clean', 'Cleaning'], ['hygiene', 'Hygiene'], ['coffee', 'Coffee']];
  const METHODS = [['own', "Fridge's own thermometer"], ['probe', 'Probe between two packs'], ['bottle', 'Probe in test bottle of water']];

  QS.isOut = (t, v) => t.dir === 'max' ? v > t.limit : v < t.limit;
  QS.limitText = t => `${t.dir === 'max' ? '≤' : '≥'} ${t.limit} °C`;
  const scoped = arr => QS.role() === 'baker' ? arr.filter(x => (x.sectionId || '') === 'bakery' || x.zone === 'bakery') : arr;

  QS.targetSlots = (t, date = QS.dk()) => {
    const done = S().temps.filter(r => r.targetId === t.id && r.date === date);
    return t.times.map(time => ({ time, rec: done.find(r => r.slot === time) || null }));
  };

  // Which clean items fall on a given date
  QS.cleanDue = (c, date = QS.dk()) => {
    if (c.level === 'shift') return true;
    if (c.level === 'weekly') return QS.dow(date) === c.day;
    if (c.level === 'monthly') return Number(date.slice(8, 10)) === (c.day || 1);
    return false;
  };
  QS.cleanRec = (c, date = QS.dk()) => S().cleanDone.find(r => r.itemId === c.id && r.date === date) || null;

  QS.views.checks = {};
  const V = QS.views.checks;

  V.home = () => {
    const seg = QS.nav.params.seg || 'temps';
    const bar = `<div class="seg">${SEGS.map(([k, l]) => `<button class="${k === seg ? 'on' : ''}" data-act="chkSeg" data-seg="${k}">${l}</button>`).join('')}</div>`;
    return { title: 'Checks', sub: 'Food safety records', html: `<div class="page">${bar}${SEG[seg]()}</div>` };
  };
  QS.acts.chkSeg = el => { QS.nav.params.seg = el.dataset.seg; QS.render(); };

  const SEG = {};

  // ----- temperatures -----
  SEG.temps = () => {
    const ts = scoped(S().targets);
    const out = S().temps.filter(r => r.date === QS.dk() && !r.ok);
    return (out.length ? `<div class="banner red"><b>${out.length} reading${out.length > 1 ? 's' : ''} out of limit today.</b> The corrective action is recorded.</div>` : '') +
      ts.map(t => {
        const slots = QS.targetSlots(t), last = S().temps.filter(r => r.targetId === t.id).slice(-1)[0];
        return `<div class="card"><div class="row sp"><div><b>${QS.esc(t.name)}</b><div class="muted">Limit ${QS.limitText(t)}${last ? ` · last ${last.value} °C ${QS.hm(last.ts)}` : ''}</div></div>
          <button class="btn sm" data-act="takeTemp" data-id="${t.id}">Take reading</button></div>
          <div style="margin-top:6px">${slots.map(s => s.rec ? QS.chip(s.rec.ok ? 'green' : 'red', `${s.time} ✓ ${s.rec.value}°`) : QS.chip('grey', s.time + ' due')).join(' ')}</div></div>`;
      }).join('') + `<div class="btns"><button class="btn sec" data-act="rules" data-id="dairy">Temperature rules</button></div>`;
  };
  QS.acts.takeTemp = el => {
    const t = QS.byId(S().targets, el.dataset.id);
    QS.sheet(t.name, `<div class="banner grey">Limit: <b>${QS.limitText(t)}</b>. ${t.type === 'warmer' ? 'Hot food must stay at 60 °C or hotter.' : 'Sanitise the probe before and after.'}</div>
      <form data-form="temp"><input type="hidden" name="tid" value="${t.id}">
      <label>Reading (°C)</label><input name="value" type="number" step="0.1" required inputmode="decimal" id="tempval">
      <label>How did you measure it?</label><select name="method">${METHODS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <div id="tempfix"></div>
      <button class="btn" type="submit" style="margin-top:12px">Save reading</button></form>`);
    document.getElementById('tempval').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      document.getElementById('tempfix').innerHTML = !isNaN(v) && QS.isOut(t, v)
        ? `<div class="banner red"><b>Out of limit.</b> Say what you did (moved stock, called the manager, adjusted the dial).</div><label>Corrective action *</label><textarea name="note" required></textarea>` : '';
    });
  };
  QS.forms.temp = (f, d) => {
    const t = QS.byId(S().targets, d.tid), v = QS.num(d.value), ok = !QS.isOut(t, v);
    if (!ok && !(d.note || '').trim()) return QS.toast('Write the corrective action');
    const slots = QS.targetSlots(t), free = slots.find(s => !s.rec);
    S().temps.push({ id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id, targetId: t.id, value: v, method: d.method, ok, note: d.note || '', slot: free ? free.time : null });
    QS.event({ type: 'temp', sectionId: t.sectionId, note: `${t.name} ${v}°${ok ? '' : ' OUT OF LIMIT'}` });
    QS.save(); QS.closeSheet(); QS.render(); QS.toast(ok ? 'Reading saved' : 'Saved. Manager will see this alert.');
  };

  // ----- thawing -----
  SEG.thaw = () => {
    const now = Date.now(), act = S().thaws.filter(t => t.status === 'thawing').sort((a, b) => a.due - b.due);
    return `<div class="banner grey">Thaw in the fridge, never on the counter. Never refreeze. ${S().settings.thawHours} hours to sell or bin.</div>
      <button class="btn" data-act="thawNew">Take item out to thaw</button>
      ${act.map(t => {
        const p = QS.byId(S().products, t.productId) || { name: '?' }, left = t.due - now, h = Math.floor(Math.abs(left) / 3600000), m = Math.floor(Math.abs(left) % 3600000 / 60000);
        const c = left < 0 ? 'red' : left < 4 * 3600000 ? 'orange' : 'green';
        return `<div class="card"><div class="row sp"><div><b>${QS.esc(p.name)}</b> × ${t.qty}<div class="muted">Out ${QS.dtfmt(t.out)} by ${QS.esc(QS.userName(t.userId))}</div></div>${QS.chip(c, left < 0 ? `OVERDUE ${h}h ${m}m` : `${h}h ${m}m left`)}</div>
          <div class="btns"><button class="btn ok sm" data-act="thawDone" data-id="${t.id}" data-s="sold">Sold / used</button><button class="btn danger sm" data-act="thawDone" data-id="${t.id}" data-s="binned">Thrown out</button></div></div>`;
      }).join('') || '<p class="muted">Nothing thawing.</p>'}`;
  };
  QS.acts.thawNew = () => QS.pickProduct('What is thawing?', pid => {
    const p = QS.byId(S().products, pid);
    QS.sheet('Thaw: ' + p.name, `<form data-form="thaw"><input type="hidden" name="pid" value="${pid}"><label>How many?</label><input name="qty" type="number" step="any" min="0" required>
      <p class="muted">Put them in the fridge now. Sell or bin within ${S().settings.thawHours} hours.</p><button class="btn" type="submit">Start thaw timer</button></form>`);
  }, ['freezers', 'bakery']);
  QS.forms.thaw = (f, d) => {
    const now = Date.now(), p = QS.byId(S().products, d.pid);
    S().thaws.push({ id: QS.uid(), productId: d.pid, qty: QS.num(d.qty), out: now, due: now + S().settings.thawHours * 3600000, userId: QS.user.id, status: 'thawing', date: QS.dk() });
    QS.event({ type: 'thaw', sectionId: p.sectionId, productId: p.id, qty: QS.num(d.qty), note: 'taken out to thaw' });
    QS.save(); QS.closeSheet(); QS.render();
  };
  QS.acts.thawDone = el => {
    const t = QS.byId(S().thaws, el.dataset.id); t.status = el.dataset.s; t.closed = Date.now(); t.closedBy = QS.user.id;
    if (t.status === 'binned') QS.logWaste({ productId: t.productId, qty: t.qty, reason: 'other', note: 'thawed item thrown out' });
    QS.save(); QS.render();
  };

  // ----- cleaning -----
  SEG.clean = () => {
    const date = QS.dk(), items = scoped(S().clean).filter(c => QS.cleanDue(c, date)).sort((a, b) => a.time.localeCompare(b.time));
    const lvl = { shift: 'Every shift', weekly: 'Weekly deep clean', monthly: 'Monthly pull-out' };
    return `<div class="banner grey">Three levels: end-of-shift wipe, weekly deep clean with degreaser, monthly pull-out clean (behind and under machines, filters, seals, vents). Deep cleans need before and after photos.</div>` +
      (items.map(c => {
        const rec = QS.cleanRec(c), who = QS.assigneeNames ? QS.assigneeNames(c.zone, date, c.shift) : '';
        return `<div class="card"><div class="row sp"><div class="grow"><b>${QS.esc(c.name)}</b><div class="muted">${c.time} · ${lvl[c.level]}${who ? ' · ' + QS.esc(who) : ''}</div></div>
          ${rec ? QS.chip('green', '✓ ' + QS.hm(rec.ts)) : `<button class="btn sm" data-act="cleanTick" data-id="${c.id}">Done</button>`}</div>
          ${rec && (rec.before || rec.after) ? `<div class="row" style="margin-top:6px">${QS.thumb(rec.before)}${QS.thumb(rec.after)}<span class="muted">${QS.esc(QS.userName(rec.userId))}</span></div>` : ''}</div>`;
      }).join('') || '<p class="muted">Nothing due today.</p>');
  };
  QS.acts.cleanTick = el => {
    const c = QS.byId(S().clean, el.dataset.id);
    if (!c.photo) return QS.forms.clean(null, { id: c.id });
    QS.sheet(c.name, `<form data-form="clean"><input type="hidden" name="id" value="${c.id}">${QS.photoField('before', 'Before photo', true)}${QS.photoField('after', 'After photo', true)}
      <label>Note (optional)</label><input name="note"><button class="btn" type="submit" style="margin-top:12px">Mark as cleaned</button></form>`);
  };
  QS.forms.clean = (f, d) => {
    const c = QS.byId(S().clean, d.id);
    S().cleanDone.push({ id: QS.uid(), itemId: c.id, date: QS.dk(), ts: Date.now(), userId: QS.user.id, before: d.before || null, after: d.after || null, note: d.note || '' });
    QS.event({ type: 'clean', sectionId: c.sectionId, note: c.name });
    QS.save(); QS.closeSheet(); QS.render();
  };

  // ----- hygiene (start of shift) -----
  QS.hygieneToday = uid => S().hygiene.find(h => h.date === QS.dk() && h.userId === uid && h.shift === QS.shiftNow());
  QS.shiftNow = () => QS.shiftOf(QS.hm(Date.now()));
  SEG.hygiene = () => {
    const mine = QS.hygieneToday(QS.user.id), todays = S().hygiene.filter(h => h.date === QS.dk());
    return `<div class="card"><h2>Start-of-shift check</h2>${mine ? `<div class="banner green">You did this at ${QS.hm(mine.ts)}. Thank you.</div>` : `<form data-form="hygiene">
      ${S().hygieneChecklist.map((l, i) => `<label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:1rem;font-weight:400"><input type="checkbox" name="h${i}" style="width:26px;min-height:26px"> ${QS.esc(l)}</label>`).join('')}
      <label>Anything to report? (unwell, cut, no gloves)</label><input name="note">
      <p class="muted">Use gloves for ready-to-eat food. If you are unwell, tell the manager before you handle food.</p>
      <button class="btn" type="submit">Submit check</button></form>`}</div>
      <div class="card"><h2>Today</h2>${todays.map(h => `<div class="item"><div class="grow"><b>${QS.esc(QS.userName(h.userId))}</b> <span class="muted">${QS.hm(h.ts)}</span></div>${h.flag ? QS.chip('red', 'flagged') : QS.chip('green', 'all clear')}</div>`).join('') || '<p class="muted">No checks yet today.</p>'}</div>`;
  };
  QS.forms.hygiene = (f, d) => {
    const items = S().hygieneChecklist.map((l, i) => ({ label: l, ok: d['h' + i] === 'on' }));
    const flag = items.some(i => !i.ok) || !!(d.note || '').trim();
    S().hygiene.push({ id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id, shift: QS.shiftNow(), items, flag, note: d.note || '' });
    QS.event({ type: 'hygiene', note: flag ? 'flagged' : 'all clear' });
    QS.save(); QS.render(); QS.toast(flag ? 'Saved. The manager will be told.' : 'Check saved');
  };

  // ----- coffee station -----
  SEG.coffee = () => {
    const now = Date.now(), lim = S().settings.milkDays * 86400000, open = S().milk.filter(m => m.status === 'open');
    const cc = S().coffeeClean.find(c => c.date === QS.dk());
    return `<div class="card"><div class="row sp"><h2>Milk cartons opened</h2><button class="btn sm" data-act="milkOpen">Opened one</button></div>
        <p class="muted">Date-mark every opened carton. Throw away after ${S().settings.milkDays} days. Keep milk at 5 °C or colder.</p>
        ${open.map(m => { const age = now - m.ts, c = age > lim ? 'red' : age > lim * .75 ? 'orange' : 'green'; return `<div class="item"><div class="grow"><b>${QS.esc(m.label || 'Milk')}</b><br><span class="muted">Opened ${QS.dtfmt(m.ts)} by ${QS.esc(QS.userName(m.userId))}</span></div>${QS.chip(c, age > lim ? 'TOO OLD' : Math.ceil((lim - age) / 86400000) + ' day(s) left')}<button class="btn sec sm" data-act="milkBin" data-id="${m.id}">${age > lim ? 'Binned' : 'Finished'}</button></div>`; }).join('') || '<p class="muted">No opened cartons.</p>'}</div>
      <div class="card"><h2>Daily machine clean</h2>${cc ? `<div class="banner green">Done at ${QS.hm(cc.ts)} by ${QS.esc(QS.userName(cc.userId))}.</div>` : `<form data-form="coffeeClean">
        ${S().coffeeChecklist.map((l, i) => `<label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:1rem;font-weight:400"><input type="checkbox" name="c${i}" required style="width:26px;min-height:26px"> ${QS.esc(l)}</label>`).join('')}
        <button class="btn" type="submit" style="margin-top:10px">Machine cleaned</button></form>`}</div>
      <div class="card"><h2>Cups, lids, beans, sugar, stirrers</h2><p class="muted">These are counted like any other stock.</p><button class="btn sec" data-act="openSection" data-id="coffee" data-go="shop">Count coffee station stock</button></div>`;
  };
  QS.acts.milkOpen = () => QS.sheet('Milk opened', `<form data-form="milk"><label>Which milk? (optional)</label><input name="label" placeholder="Full-cream 2L"><p class="muted">Write the date on the carton.</p><button class="btn" type="submit">Log opened carton</button></form>`);
  QS.forms.milk = (f, d) => { S().milk.push({ id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id, label: d.label, status: 'open' }); QS.save(); QS.closeSheet(); QS.render(); };
  QS.acts.milkBin = el => { const m = QS.byId(S().milk, el.dataset.id); m.status = 'closed'; m.closed = Date.now(); QS.save(); QS.render(); };
  QS.forms.coffeeClean = () => { S().coffeeClean.push({ id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id }); QS.event({ type: 'clean', sectionId: 'coffee', note: 'coffee machine daily clean' }); QS.save(); QS.render(); };
})();
