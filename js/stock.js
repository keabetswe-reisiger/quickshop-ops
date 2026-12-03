/* Shop tab: sections, batches (FIFO), expiry, counts, receiving, waste, handover history.
   Logic mirrors StockWatch (StockBatch / WasteLog / stock-take variance) in plain JS. */
(function () {
  const QS = window.QS;
  const S = () => QS.state;

  // ---------- stock logic ----------
  QS.batchesOf = pid => S().batches.filter(b => b.productId === pid && b.qty > 0)
    .sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999') || a.received.localeCompare(b.received));
  QS.onHand = pid => QS.q(S().batches.filter(b => b.productId === pid).reduce((s, b) => s + b.qty, 0));
  QS.expState = exp => {
    if (!exp) return 'none';
    const d = QS.daysBetween(QS.dk(), exp);
    if (d < 0) return 'expired';
    if (d <= S().settings.expiryWarnDays) return 'soon';
    return 'ok';
  };
  QS.expChip = exp => {
    const st = QS.expState(exp);
    if (st === 'none') return QS.chip('grey', 'no expiry');
    const d = QS.daysBetween(QS.dk(), exp);
    if (st === 'expired') return QS.chip('red', 'EXPIRED ' + QS.dfmt(exp));
    return QS.chip(st === 'soon' ? 'orange' : 'green', (d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days') + ' · ' + QS.dfmt(exp));
  };
  QS.isLow = p => p.min > 0 && QS.onHand(p.id) <= p.min;
  QS.visibleSections = () => QS.role() === 'baker' ? S().sections.filter(s => s.id === 'bakery') : S().sections;
  QS.sectionProducts = sid => S().products.filter(p => p.sectionId === sid && p.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  QS.countedToday = sid => {
    const k = QS.dk(), ids = new Set(S().counts.filter(c => c.date === k && c.sectionId === sid).map(c => c.productId));
    return ids;
  };
  QS.sectionStatus = sid => {
    const prods = QS.sectionProducts(sid), done = QS.countedToday(sid);
    let expired = 0, soon = 0, low = 0;
    prods.forEach(p => {
      const bs = QS.batchesOf(p.id);
      if (bs.some(b => QS.expState(b.expiry) === 'expired')) expired++;
      else if (bs.some(b => QS.expState(b.expiry) === 'soon')) soon++;
      if (QS.isLow(p)) low++;
    });
    const counted = prods.filter(p => done.has(p.id)).length;
    let color = 'grey', text = 'Not counted yet';
    if (expired || soon || low) { color = 'red'; text = [expired && expired + ' expired', soon && soon + ' expiring', low && low + ' low'].filter(Boolean).join(', '); }
    else if (prods.length && counted === prods.length) { color = 'green'; text = 'Counted and up to date'; }
    else if (counted > 0) { color = 'orange'; text = `Count ${counted} of ${prods.length} done`; }
    else if (prods.length) { color = 'orange'; text = 'Not counted yet'; }
    return { color, text, counted, total: prods.length, expired, soon, low };
  };

  // Remove qty oldest-expiring-first (FEFO), like StockWatch consumeStock. Returns the pieces taken.
  QS.takeFifo = (pid, qty, onlyBatchId) => {
    let left = qty; const taken = [];
    const list = onlyBatchId ? S().batches.filter(b => b.id === onlyBatchId) : QS.batchesOf(pid);
    for (const b of list) {
      if (left <= 0) break;
      const t = Math.min(b.qty, left); b.qty = QS.q(b.qty - t); left = QS.q(left - t);
      taken.push({ batchId: b.id, qty: t, expiry: b.expiry });
    }
    return taken;
  };
  QS.logWaste = ({ productId, batchId, qty, reason, note }) => {
    const p = QS.byId(S().products, productId);
    const taken = QS.takeFifo(productId, qty, batchId);
    const got = QS.q(taken.reduce((s, t) => s + t.qty, 0));
    if (got <= 0) return null;
    const w = { id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id, productId, sectionId: p.sectionId, qty: got, value: QS.q(got * (p.cost || 0)), reason, note: note || '', batches: taken };
    S().waste.push(w);
    QS.event({ type: reason === 'expired' ? 'remove' : 'waste', sectionId: p.sectionId, productId, qty: got, note: reason + (note ? ': ' + note : '') });
    QS.save();
    return w;
  };
  QS.countProduct = (pid, counted, expiry) => {
    const p = QS.byId(S().products, pid), expected = QS.onHand(pid), variance = QS.q(counted - expected);
    const front = QS.batchesOf(pid)[0];
    if (expiry && front && front.expiry !== expiry) front.expiry = expiry;
    if (variance < 0) QS.takeFifo(pid, -variance);
    if (variance > 0) S().batches.push({ id: QS.uid(), productId: pid, qty: variance, received: QS.dk(), expiry: expiry || (p.shelfDays ? QS.addDays(QS.dk(), p.shelfDays) : null), adjust: true });
    S().counts.push({ id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id, productId: pid, sectionId: p.sectionId, expected, counted: QS.q(counted), variance });
    QS.event({ type: 'count', sectionId: p.sectionId, productId: pid, qty: QS.q(counted), note: variance ? `variance ${variance > 0 ? '+' : ''}${variance}` : 'matched' });
    QS.save();
    return variance;
  };

  // ---------- helpers ----------
  const can = {
    receive: () => ['manager', 'merch'].includes(QS.role()),
    editProduct: () => QS.isMgr(),
  };
  const productLine = p => `${QS.esc(p.name)}`;

  // Product picker (search list), used by receive, waste, restock, thaw.
  QS.pickProduct = (title, cb, sectionIds) => {
    QS._pp = { cb, sectionIds };
    QS.sheet(title, `<input id="ppq" placeholder="Search product or barcode" autocomplete="off" data-act="ppsearch-none"><div id="ppr"></div>
      <button class="btn sec" data-act="ppscan" style="margin-top:8px">Scan barcode</button>`);
    ppRender('');
    const i = document.getElementById('ppq');
    i.addEventListener('input', () => ppRender(i.value));
    setTimeout(() => i.focus(), 40);
  };
  function ppRender(q) {
    const sids = QS._pp.sectionIds; q = q.trim().toLowerCase();
    let list = S().products.filter(p => p.active !== false && (!sids || sids.includes(p.sectionId)));
    if (q) list = list.filter(p => p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q));
    list = list.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40);
    document.getElementById('ppr').innerHTML = list.map(p => `<button class="btn sec" style="margin-top:6px;text-align:left" data-act="pppick" data-id="${p.id}">${QS.esc(p.name)} <span class="muted">· ${QS.sectionName(p.sectionId)} · ${QS.onHand(p.id)} on hand</span></button>`).join('') || '<p class="muted">No match.</p>';
  }
  QS.acts.pppick = el => { const cb = QS._pp.cb; QS.closeSheet(); cb(el.dataset.id); };
  QS.acts.ppscan = () => {
    const cb = QS._pp.cb, sids = QS._pp.sectionIds;
    QS.scan(code => {
      const p = S().products.find(x => x.barcode === code);
      if (p) cb(p.id); else { QS.toast('No product with barcode ' + code); }
    });
  };

  // Barcode scanning (vendored zxing from Stockit)
  QS.scan = async cb => {
    QS.sheet('Scan barcode', `<video id="qsv" playsinline muted autoplay style="width:100%;border-radius:12px;background:#000;min-height:200px"></video>
      <p class="muted">Fill the frame with the barcode, in good light.</p><button class="btn sec" id="qst" hidden data-act="torch">Flashlight on</button>`);
    let controls = null, torch = false;
    QS._torch = () => { if (controls && controls.switchTorch) { torch = !torch; controls.switchTorch(torch).catch(() => {}); document.getElementById('qst').textContent = torch ? 'Flashlight off' : 'Flashlight on'; } };
    QS.onSheetClose = () => { try { controls && controls.stop(); } catch { } };
    try {
      const reader = new ZXingBrowser.BrowserMultiFormatOneDReader();
      controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } }, document.getElementById('qsv'), (res) => {
        if (res) { const t = res.getText(); QS.closeSheet(); cb(t); }
      });
      if (controls.switchTorch) document.getElementById('qst').hidden = false;
    } catch (e) {
      const w = document.getElementById('sheet');
      if (!w.hidden) w.querySelector('.sheet').insertAdjacentHTML('beforeend', `<div class="banner red">Camera not available (${QS.esc(e.message || e.name)}). Type the product name instead.</div>`);
    }
  };
  QS.acts.torch = () => QS._torch && QS._torch();

  // ---------- views ----------
  QS.views.shop = {};
  const V = QS.views.shop;

  V.home = () => {
    const secs = QS.visibleSections();
    const exp = S().batches.filter(b => b.qty > 0 && QS.expState(b.expiry) === 'expired' && secs.some(s => s.id === (QS.byId(S().products, b.productId) || {}).sectionId));
    const tiles = secs.map((s, i) => {
      const st = QS.sectionStatus(s.id);
      return `<button class="tile ${st.color}" data-act="openSection" data-id="${s.id}"><span class="num">/${String(i + 1).padStart(2, '0')}</span><b>${QS.esc(s.name)}</b><span class="muted">${QS.esc(st.text)}</span></button>`;
    }).join('');
    return {
      title: 'Shop', sub: QS.esc(S().settings.shopName),
      html: `<div class="page">
        ${exp.length ? `<div class="banner red"><b>${exp.length} expired batch${exp.length > 1 ? 'es' : ''} on the shelf.</b> Open the red section and remove them to ${QS.esc(S().settings.expiredLocation)}.</div>` : ''}
        <div class="card"><h2>Shop health</h2><div class="bigv">${secs.filter(s => QS.sectionStatus(s.id).color === 'green').length} of ${secs.length} sections good</div>${QS.bar('Sections good', secs.filter(s => QS.sectionStatus(s.id).color === 'green').length + '/' + secs.length, secs.length ? secs.filter(s => QS.sectionStatus(s.id).color === 'green').length * 100 / secs.length : 0, 'green')}${QS.bar('Expired batches', exp.length, Math.min(100, exp.length * 20), 'red')}</div>
        <div class="tiles">${tiles}</div>
        <div class="btns" style="margin-top:14px">
          ${can.receive() ? '<button class="btn" data-act="goReceive">Receive delivery</button>' : ''}
          <button class="btn sec" data-act="scanFind">Scan to find item</button>
        </div>
        ${QS.isMgr() ? '<div class="btns"><button class="btn sec" data-act="importProducts">Import products from a spreadsheet</button></div>' : ''}
        <div class="btns">
          <button class="btn sec" data-act="goWaste">Waste log</button>
          <button class="btn sec" data-act="goHistory">Shift handover history</button>
        </div></div>`,
    };
  };
  QS.acts.openSection = el => QS.go('shop', 'section', { id: el.dataset.id });
  QS.acts.goReceive = () => { QS.recv = QS.recv || { supplier: '', invoiceNo: '', photo: null, lines: [] }; QS.go('shop', 'receive'); };
  QS.acts.goWaste = () => QS.go('shop', 'waste');
  QS.acts.goHistory = () => QS.go('shop', 'history');
  QS.acts.scanFind = () => QS.scan(code => {
    const p = S().products.find(x => x.barcode === code);
    if (p) QS.acts.productSheet({ dataset: { id: p.id } }); else QS.toast('No product with barcode ' + code);
  });

  V.section = () => {
    const sid = QS.nav.params.id, sec = QS.byId(S().sections, sid), st = QS.sectionStatus(sid);
    const prods = QS.sectionProducts(sid), done = QS.countedToday(sid);
    const lastC = S().counts.filter(c => c.date === QS.dk() && c.sectionId === sid).slice(-1)[0];
    const expired = [];
    prods.forEach(p => QS.batchesOf(p.id).forEach(b => { if (QS.expState(b.expiry) === 'expired') expired.push({ p, b }); }));
    const q = (QS.nav.params.q || '').toLowerCase();
    const shown = prods.filter(p => !q || p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q)).slice(0, 150);
    const rows = shown.map(p => {
      const bs = QS.batchesOf(p.id), front = bs[0], low = QS.isLow(p);
      return `<div class="item" data-act="productSheet" data-id="${p.id}" style="cursor:pointer">
        <div class="grow"><b>${QS.esc(p.name)}</b> ${done.has(p.id) ? QS.chip('green', 'counted') : ''}<br>
        <span class="muted">${QS.onHand(p.id)} ${QS.esc(p.unit)} on hand</span> ${low ? QS.chip('red', 'low, reorder at ' + p.min) : ''}
        <div>${front ? QS.expChip(front.expiry) : QS.chip('grey', 'no stock')}</div></div></div>`;
    }).join('');
    return {
      title: sec.name, sub: st.text, back: true,
      html: `<div class="page">
        <div class="card"><div class="row sp"><div><b>${st.counted} of ${st.total} counted today</b><div class="muted">${lastC ? `Stopped at ${QS.esc((QS.byId(S().products, lastC.productId) || {}).name)} by ${QS.esc(QS.userName(lastC.userId))} at ${QS.hm(lastC.ts)}` : 'Nobody has counted here yet today'}</div></div></div></div>
        <div class="btns"><button class="btn" data-act="startCount" data-id="${sid}">${st.counted ? 'Continue count' : 'Start count'}</button>
          <button class="btn sec" data-act="rules" data-id="${sid}">Rules for ${QS.esc(sec.name)}</button></div>
        <div class="btns"><button class="btn sec" data-act="restock" data-id="${sid}">Log restock</button>
          <button class="btn sec" data-act="wasteSheet" data-id="${sid}">Log waste</button>
          ${can.editProduct() ? `<button class="btn sec" data-act="editProduct" data-sec="${sid}">Add product</button>` : ''}</div>
        ${expired.length ? `<div class="card" style="border-color:var(--red)"><h2 style="color:var(--red)">Remove expired stock</h2>
          <p class="muted">Take these off the shelf now and put them in ${QS.esc(S().settings.expiredLocation)}.</p>
          ${expired.map(({ p, b }) => `<div class="item"><div class="grow"><b>${QS.esc(p.name)}</b><br><span class="muted">${b.qty} ${QS.esc(p.unit)} · expired ${QS.dfmt(b.expiry)}</span></div><button class="btn danger sm" data-act="removeExpired" data-id="${b.id}">Removed</button></div>`).join('')}</div>` : ''}
        <input placeholder="Search this section" value="${QS.esc(QS.nav.params.q || '')}" id="secq" data-keep="1">
        <div class="card">${rows || '<p class="muted">No products yet.' + (can.editProduct() ? ' Use Add product.' : ' Ask the manager to add them.') + '</p>'}</div></div>`,
    };
  };
  document.addEventListener('input', e => {
    if (e.target.id === 'secq' && QS.nav.tab === 'shop' && QS.nav.page === 'section') {
      QS.nav.params.q = e.target.value; QS.render(); const i = document.getElementById('secq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
    }
  });
  QS.acts.removeExpired = el => {
    const b = QS.byId(S().batches, el.dataset.id), p = QS.byId(S().products, b.productId);
    const w = QS.logWaste({ productId: p.id, batchId: b.id, qty: b.qty, reason: 'expired' });
    QS.toast(`Logged ${w.qty} ${p.unit} (${QS.money(w.value)}). Place in ${S().settings.expiredLocation}`);
    QS.render();
  };
  QS.acts.rules = el => {
    const id = el.dataset.id, r = S().rules[id] || {}, sec = QS.byId(S().sections, id);
    QS.sheet('Rules: ' + (sec ? sec.name : id), `<div class="card"><h2>How to pack</h2><p>${QS.esc(r.pack || '')}</p></div>
      <div class="card"><h2>Temperature limit</h2><p>${QS.esc(r.temp || '')}</p></div>
      <div class="card"><h2>How to record</h2><p>${QS.esc(r.record || '')}</p></div>
      <p class="muted">Based on R638 of 2018. Confirm with your local environmental health office. The manager can edit this in Office &gt; Settings.</p>`);
  };

  // product sheet
  QS.acts.productSheet = el => {
    const p = QS.byId(S().products, el.dataset.id), bs = QS.batchesOf(p.id);
    QS.sheet(p.name, `<div class="card"><div class="row sp"><div><span class="big">${QS.onHand(p.id)}</span> ${QS.esc(p.unit)} on hand</div><div class="muted">${QS.esc(QS.sectionName(p.sectionId))}</div></div>
      <div class="muted">${p.barcode ? 'Barcode ' + QS.esc(p.barcode) + ' · ' : ''}Reorder at ${p.min || 0}${QS.isMgr() ? ' · Cost ' + QS.money(p.cost) + (p.sell ? ' · Sell ' + QS.money(p.sell) : '') : ''}</div></div>
      <div class="card"><h2>Batches, oldest first</h2>${bs.length ? bs.map((b, i) => `<div class="item"><div class="grow"><b>${b.qty} ${QS.esc(p.unit)}</b> ${i === 0 ? QS.chip('orange', 'FRONT: sell first') : ''}<br><span class="muted">Received ${QS.dfmt(b.received)}</span></div><div>${QS.expChip(b.expiry)}</div></div>`).join('') + (bs.length > 1 ? '<p class="muted">Pack the newest batch behind the oldest one.</p>' : '') : '<p class="muted">No stock.</p>'}</div>
      <div class="btns"><button class="btn" data-act="wasteSheet" data-pid="${p.id}">Log waste</button>${can.editProduct() ? `<button class="btn sec" data-act="editProduct" data-id="${p.id}">Edit product</button>` : ''}</div>`);
  };

  // product add/edit (manager)
  QS.acts.editProduct = el => {
    const p = el.dataset.id ? QS.byId(S().products, el.dataset.id) : { sectionId: el.dataset.sec || 'shelves', unit: 'pcs' };
    QS.sheet(p.id ? 'Edit product' : 'Add product', `<form data-form="product"><input type="hidden" name="id" value="${p.id || ''}">
      <label>Name</label><input name="name" required value="${QS.esc(p.name || '')}">
      <label>Barcode (optional)</label><input name="barcode" value="${QS.esc(p.barcode || '')}">
      <label>Section</label><select name="sectionId">${S().sections.map(s => `<option value="${s.id}" ${s.id === p.sectionId ? 'selected' : ''}>${QS.esc(s.name)}</option>`).join('')}</select>
      <label>Unit</label><input name="unit" value="${QS.esc(p.unit || 'pcs')}">
      <div class="row"><div class="grow"><label>Cost R</label><input name="cost" type="number" step="any" min="0" value="${p.cost || ''}"></div><div class="grow"><label>Sell R</label><input name="sell" type="number" step="any" min="0" value="${p.sell || ''}"></div></div>
      <div class="row"><div class="grow"><label>Reorder at</label><input name="min" type="number" step="any" min="0" value="${p.min || ''}"></div><div class="grow"><label>Shelf life (days)</label><input name="shelfDays" type="number" min="0" value="${p.shelfDays || ''}"></div></div>
      <button class="btn" type="submit" style="margin-top:12px">Save</button></form>`);
  };
  QS.forms.product = (f, d) => {
    let p = d.id ? QS.byId(S().products, d.id) : null;
    if (!p) { p = { id: QS.uid(), active: true }; S().products.push(p); }
    Object.assign(p, { name: d.name.trim(), barcode: d.barcode.trim() || null, sectionId: d.sectionId, unit: d.unit.trim() || 'pcs', cost: QS.num(d.cost), sell: QS.num(d.sell), min: QS.num(d.min), shelfDays: parseInt(d.shelfDays) || 0 });
    QS.save(); QS.closeSheet(); QS.render(); QS.toast('Saved');
  };

  // ---------- count ----------
  QS.acts.startCount = el => QS.go('shop', 'count', { id: el.dataset.id });
  const countRow = (p, done) => {
    const c = done.get(p.id), front = QS.batchesOf(p.id)[0];
    return `<div class="item cnt" id="cr-${p.id}"><div class="grow"><b>${QS.esc(p.name)}</b><br><span class="muted">expected ${QS.onHand(p.id)} ${QS.esc(p.unit)}</span>${c ? '<br>' + QS.chip(c.variance ? 'orange' : 'green', c.variance ? `counted ${c.counted} (${c.variance > 0 ? '+' : ''}${c.variance})` : 'counted ✓') : ''}</div>
      <form data-form="countRow" class="row" style="gap:8px"><input type="hidden" name="pid" value="${p.id}">
        <input name="qty" type="number" step="any" min="0" inputmode="decimal" placeholder="Qty" required aria-label="Counted quantity for ${QS.esc(p.name)}">
        <input name="exp" type="date" value="${front && front.expiry || ''}" aria-label="Earliest expiry">
        <button class="btn sm ok" type="submit" style="min-width:56px">Save</button></form></div>`;
  };
  V.count = () => {
    const sid = QS.nav.params.id, sec = QS.byId(S().sections, sid), prods = QS.sectionProducts(sid);
    const done = new Map(); S().counts.filter(c => c.date === QS.dk() && c.sectionId === sid).forEach(c => done.set(c.productId, c));
    const todo = prods.filter(p => !done.has(p.id)), fin = prods.filter(p => done.has(p.id));
    return {
      title: 'Count: ' + sec.name, sub: `${done.size} of ${prods.length} counted`, back: true,
      html: `<div class="page"><div class="banner grey">Count what is on the shelf and the earliest expiry date you see. Your progress is saved, so the next shift only does what is left. <button class="btn sec sm" data-act="countScan" data-id="${sid}" style="margin-left:6px">Scan</button></div>
        <div class="card" id="cl">${todo.map(p => countRow(p, done)).join('') || '<p class="muted">Everything in this section has been counted today.</p>'}</div>
        ${fin.length ? `<div class="card"><h2>Counted today</h2>${fin.map(p => countRow(p, done)).join('')}</div>` : ''}</div>`,
    };
  };
  QS.forms.countRow = (f, d) => {
    const v = QS.countProduct(d.pid, QS.num(d.qty), d.exp || null);
    const p = QS.byId(S().products, d.pid);
    QS.toast(v === 0 ? `${p.name}: matches` : `${p.name}: ${v > 0 ? '+' : ''}${v} variance recorded`);
    QS.render();
    // jump to the next uncounted row
    const next = document.querySelector('#cl .cnt input[name=qty]'); if (next) next.focus();
  };
  QS.acts.countScan = el => QS.scan(code => {
    const p = S().products.find(x => x.barcode === code && x.sectionId === el.dataset.id);
    if (!p) return QS.toast('That barcode is not in this section');
    const row = document.getElementById('cr-' + p.id);
    if (row) { row.scrollIntoView({ block: 'center' }); const i = row.querySelector('input[name=qty]'); i.focus(); }
  });

  // ---------- restock / waste ----------
  QS.acts.restock = el => {
    const sid = el.dataset.id;
    QS.pickProduct('Which item did you restock?', pid => {
      const p = QS.byId(S().products, pid);
      QS.sheet('Restocked: ' + p.name, `<form data-form="restock"><input type="hidden" name="pid" value="${pid}"><label>How many put out on the shelf?</label>
        <input name="qty" type="number" step="any" min="0" required><label>Note (optional)</label><input name="note">
        <button class="btn" type="submit" style="margin-top:12px">Save restock</button></form>`);
    }, [sid]);
  };
  QS.forms.restock = (f, d) => {
    const p = QS.byId(S().products, d.pid);
    QS.event({ type: 'restock', sectionId: p.sectionId, productId: p.id, qty: QS.num(d.qty), note: d.note });
    QS.save(); QS.closeSheet(); QS.toast('Restock logged. Put the newest stock behind the old.'); QS.render();
  };
  QS.acts.wasteSheet = el => {
    const open = pid => {
      const p = QS.byId(S().products, pid), bs = QS.batchesOf(pid);
      QS.sheet('Log waste: ' + p.name, `<form data-form="waste"><input type="hidden" name="pid" value="${pid}">
        <label>Which batch</label><select name="batch"><option value="">Oldest first (FIFO)</option>${bs.map(b => `<option value="${b.id}">${b.qty} ${QS.esc(p.unit)} · exp ${b.expiry ? QS.dfmt(b.expiry) : 'none'}</option>`).join('')}</select>
        <label>Quantity removed</label><input name="qty" type="number" step="any" min="0" required>
        <label>Reason</label><select name="reason"><option value="expired">Expired</option><option value="damaged">Damaged</option><option value="other">Other</option></select>
        <label>Note (optional)</label><input name="note">
        <button class="btn danger" type="submit" style="margin-top:12px">Log waste</button></form>`);
    };
    if (el.dataset.pid) return open(el.dataset.pid);
    QS.pickProduct('Which item?', open, el.dataset.id ? [el.dataset.id] : null);
  };
  QS.forms.waste = (f, d) => {
    const w = QS.logWaste({ productId: d.pid, batchId: d.batch || null, qty: QS.num(d.qty), reason: d.reason, note: d.note });
    if (!w) return QS.toast('Nothing to remove: no stock of that item');
    QS.closeSheet(); QS.toast(`Logged ${w.qty} (${QS.money(w.value)}). Place in ${S().settings.expiredLocation}`); QS.render();
  };

  V.waste = () => {
    const list = S().waste.slice().sort((a, b) => b.ts - a.ts).slice(0, 80);
    const wk = S().waste.filter(w => QS.daysBetween(w.date, QS.dk()) < 7).reduce((s, w) => s + w.value, 0);
    return {
      title: 'Waste log', sub: 'Expired and damaged stock', back: true,
      html: `<div class="page"><div class="banner orange">Put removed stock in ${QS.esc(S().settings.expiredLocation)}. Waste in the last 7 days: <b>${QS.money(wk)}</b></div>
        <button class="btn" data-act="wasteSheet" data-id="">Log waste</button>
        <div class="card">${list.map(w => { const p = QS.byId(S().products, w.productId) || { name: '?', unit: '' }; return `<div class="item"><div class="grow"><b>${QS.esc(p.name)}</b> ${QS.chip(w.reason === 'expired' ? 'red' : 'orange', w.reason)}<br><span class="muted">${w.qty} ${QS.esc(p.unit)} · ${QS.money(w.value)} · ${QS.esc(QS.userName(w.userId))} · ${QS.dtfmt(w.ts)}${w.note ? ' · ' + QS.esc(w.note) : ''}</span></div></div>`; }).join('') || '<p class="muted">Nothing logged yet.</p>'}</div></div>`,
    };
  };

  // ---------- receiving ----------
  V.receive = () => {
    const r = QS.recv, linesHtml = r.lines.map((l, i) => { const p = QS.byId(S().products, l.productId); return `<div class="item"><div class="grow"><b>${QS.esc(p.name)}</b><br><span class="muted">ok ${l.ok}${l.damaged ? ' · damaged ' + l.damaged : ''}${l.short ? ' · short ' + l.short : ''} · exp ${l.expiry ? QS.dfmt(l.expiry) : 'none'}</span></div><button class="btn sec sm" data-act="recvDel" data-i="${i}">Remove</button></div>`; }).join('');
    return {
      title: 'Receive delivery', sub: 'Tick off each item at the door', back: true,
      html: `<div class="page"><div class="card"><label>Supplier</label><input id="rsup" value="${QS.esc(r.supplier)}" data-recv="supplier" list="suppliers">
        <datalist id="suppliers">${[...new Set(S().invoices.map(i => i.supplier))].map(s => `<option value="${QS.esc(s)}">`).join('')}</datalist>
        <label>Invoice / delivery note number</label><input data-recv="invoiceNo" value="${QS.esc(r.invoiceNo)}">
        <div class="row" style="margin-top:8px"><button class="btn sec sm" data-act="recvPhoto">${r.photo ? 'Change invoice photo' : 'Photo of invoice'}</button>${QS.thumb(r.photo)}</div></div>
        <div class="card"><h2>Items (${r.lines.length})</h2>${linesHtml || '<p class="muted">Scan or search each item as you unpack it.</p>'}
          <div class="btns"><button class="btn" data-act="recvAdd">Add item</button><button class="btn sec" data-act="recvScan">Scan item</button></div></div>
        <button class="btn ok" data-act="recvDone" ${r.lines.length ? '' : 'disabled'}>Finish: put stock in</button></div>`,
    };
  };
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.recv; if (k && QS.recv) QS.recv[k] = e.target.value; });
  QS.acts.recvPhoto = async () => { const id = await QS.pickPhoto(); if (id) { QS.recv.photo = id; QS.render(); } };
  QS.acts.recvDel = el => { QS.recv.lines.splice(+el.dataset.i, 1); QS.render(); };
  const recvLineSheet = pid => {
    const p = QS.byId(S().products, pid), def = p.shelfDays ? QS.addDays(QS.dk(), p.shelfDays) : '';
    QS.sheet('Received: ' + p.name, `<form data-form="recvLine"><input type="hidden" name="pid" value="${pid}">
      <div class="row"><div class="grow"><label>On the delivery note</label><input name="ordered" type="number" step="any" min="0" inputmode="decimal"></div>
      <div class="grow"><label>Received OK *</label><input name="ok" type="number" step="any" min="0" required inputmode="decimal"></div></div>
      <div class="row"><div class="grow"><label>Damaged</label><input name="damaged" type="number" step="any" min="0" inputmode="decimal"></div>
      <div class="grow"><label>Expiry date</label><input name="expiry" type="date" value="${def}"></div></div>
      <p class="muted">If the note quantity is more than OK + damaged, the app flags the item as short so you can tell the driver before he leaves.</p>
      <button class="btn" type="submit">Add to delivery</button></form>`);
  };
  QS.acts.recvAdd = () => QS.pickProduct('Which item?', recvLineSheet);
  QS.acts.recvScan = () => QS.scan(code => { const p = S().products.find(x => x.barcode === code); p ? recvLineSheet(p.id) : QS.toast('No product with barcode ' + code + '. Search by name or add it first.'); });
  QS.forms.recvLine = (f, d) => {
    const ok = QS.num(d.ok), damaged = QS.num(d.damaged), ordered = d.ordered === '' ? null : QS.num(d.ordered);
    const short = ordered != null ? Math.max(0, QS.q(ordered - ok - damaged)) : 0;
    QS.recv.lines.push({ productId: d.pid, ordered, ok, damaged, short, expiry: d.expiry || null });
    QS.closeSheet(); QS.render();
    if (short || damaged) QS.toast(`Flagged: ${short ? 'short ' + short : ''} ${damaged ? 'damaged ' + damaged : ''}. Tell the driver now.`);
  };
  QS.acts.recvDone = () => {
    const r = QS.recv; if (!r.lines.length) return;
    const inv = { id: QS.uid(), ts: Date.now(), date: QS.dk(), userId: QS.user.id, supplier: r.supplier.trim() || 'Unknown supplier', invoiceNo: r.invoiceNo.trim(), photo: r.photo, lines: r.lines, discrepancy: r.lines.some(l => l.short || l.damaged) };
    const fifo = [];
    r.lines.forEach(l => {
      const p = QS.byId(S().products, l.productId), older = QS.batchesOf(p.id);
      if (l.ok > 0) {
        S().batches.push({ id: QS.uid(), productId: p.id, qty: l.ok, received: QS.dk(), expiry: l.expiry, invoiceId: inv.id });
        if (older.length) fifo.push(`${p.name}: pack behind the stock expiring ${older[0].expiry ? QS.dfmt(older[0].expiry) : 'earlier'}`);
      }
      QS.event({ type: 'receive', sectionId: p.sectionId, productId: p.id, qty: l.ok, note: `${inv.supplier} ${inv.invoiceNo}${l.damaged ? ' damaged ' + l.damaged : ''}${l.short ? ' short ' + l.short : ''}` });
    });
    S().invoices.push(inv); QS.recv = null; QS.save();
    QS.sheet('Delivery received', `<div class="banner green">Stock added and the invoice is filed under ${QS.esc(inv.supplier)}, ${QS.dfmt(inv.date)}.</div>
      ${inv.discrepancy ? '<div class="banner orange">Some items were short or damaged. The manager can see this in Office &gt; Invoices.</div>' : ''}
      ${fifo.length ? `<div class="card"><h2>First in, first out</h2>${fifo.map(x => `<div class="item">${QS.esc(x)}</div>`).join('')}</div>` : ''}
      <button class="btn" data-act="closeSheet">Done</button>`);
    QS.back();
  };

  // ---------- handover history ----------
  V.history = () => {
    const secs = QS.visibleSections(), f = QS.nav.params.sec || '';
    const cards = secs.map(s => {
      const st = QS.sectionStatus(s.id), last = S().counts.filter(c => c.date === QS.dk() && c.sectionId === s.id).slice(-1)[0];
      const done = QS.countedToday(s.id), out = QS.sectionProducts(s.id).filter(p => !done.has(p.id));
      return `<div class="card"><div class="row sp"><b>${QS.esc(s.name)}</b>${QS.chip(st.color, st.counted + '/' + st.total + ' counted')}</div>
        <div class="muted">${last ? `Stopped at <b>${QS.esc((QS.byId(S().products, last.productId) || {}).name)}</b> by ${QS.esc(QS.userName(last.userId))} at ${QS.hm(last.ts)}` : 'No count yet today'}</div>
        ${out.length ? `<div class="muted">Still to do: ${QS.esc(out.slice(0, 6).map(p => p.name).join(', '))}${out.length > 6 ? ' and ' + (out.length - 6) + ' more' : ''}</div>` : ''}</div>`;
    }).join('');
    const ev = S().events.filter(e => (!f || e.sectionId === f) && (QS.role() !== 'baker' || e.sectionId === 'bakery') && ['count', 'restock', 'remove', 'waste', 'receive'].includes(e.type)).slice(-60).reverse();
    return {
      title: 'Shift handover', sub: 'Where the last person stopped', back: true,
      html: `<div class="page">${cards}
        <div class="seg"><button class="${f ? '' : 'on'}" data-act="histFilter" data-sec="">All</button>${secs.map(s => `<button class="${f === s.id ? 'on' : ''}" data-act="histFilter" data-sec="${s.id}">${QS.esc(s.name)}</button>`).join('')}</div>
        <div class="card">${ev.map(e => { const p = QS.byId(S().products, e.productId); return `<div class="item"><div class="grow"><b>${QS.esc(e.type)}</b> ${p ? QS.esc(p.name) : ''} ${e.qty != null ? '· ' + e.qty : ''}<br><span class="muted">${QS.esc(QS.userName(e.userId))} · ${QS.dtfmt(e.ts)}${e.note ? ' · ' + QS.esc(e.note) : ''}</span></div></div>`; }).join('') || '<p class="muted">No activity yet.</p>'}</div></div>`,
    };
  };
  QS.acts.histFilter = el => { QS.nav.params.sec = el.dataset.sec; QS.render(); };
})();
