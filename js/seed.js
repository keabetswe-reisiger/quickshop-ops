/* Default sections, rules, temperature targets and cleaning items (from the build plan),
   plus an optional demo shop for pitching. */
(function () {
  const QS = window.QS;

  const SECTIONS = [
    ['colds', 'Colds', 'Cool drinks, chilled ready-to-eat', 'merchB'],
    ['dairy', 'Dairy', 'Milk, yoghurt, cheese', 'merchB'],
    ['shelves', 'Shelves', 'Dry goods, snacks, gum', 'merchA'],
    ['freezers', 'Freezers', 'Pies, frozen goods', 'merchB'],
    ['bakery', 'Bakery', 'Ovens, warmers, baked goods', 'bakery'],
    ['coffee', 'Coffee station', 'Cups, lids, beans, sugar, stirrers', 'merchA'],
    ['storeroom', 'Storeroom', 'Back stock, chemicals apart from food', 'merchA'],
  ];

  // Based on R638 of 2018 as summarised in the plan. The manager can edit these in Office > Settings.
  const RULES = {
    dairy: { pack: 'Off the floor, covered and date-marked; oldest batch in front (FIFO); do not overfill or block the fridge air vents.', temp: '4 °C or colder for milk; 5 °C or colder for other chilled dairy.', record: 'Daily reading in Checks: fridge thermometer, or probe between two packs, or in a test bottle of water. Sanitise the probe.' },
    colds: { pack: 'Raw food stored below ready-to-eat food; FIFO; keep doors closed.', temp: '5 °C or colder.', record: 'Daily reading per fridge; red alert above the limit.' },
    freezers: { pack: 'Packed below the load line; sealed packaging; FIFO.', temp: '-12 °C or colder (aim for -18 °C).', record: 'Daily reading per freezer; log any item taken out to thaw.' },
    bakery: { pack: 'Covered; hot food kept hot; separate raw and cooked.', temp: 'Hot holding 60 °C or hotter.', record: 'Warmer reading per shift; cleaning schedule ticks.' },
    shelves: { pack: 'Off the floor; heavy items low; FIFO; damaged packs removed.', temp: 'Room temperature, away from direct sun.', record: 'Stock count and expiry checks in Shop.' },
    coffee: { pack: 'Opened milk in the fridge, date-marked when opened.', temp: 'Milk 5 °C or colder.', record: 'Milk-opened log; daily machine cleaning ticks.' },
    storeroom: { pack: 'On shelves or pallets, never on the floor; chemicals stored apart from food.', temp: 'Room temperature.', record: 'Weekly storeroom check in Checks.' },
    thawing: { pack: 'Thaw in the fridge, never on the counter or floor; never refreeze.', temp: 'Fridge temperature, 5 °C or colder.', record: 'Thawing tracker: time out of the freezer and a sell-by countdown.' },
    waste: { pack: 'Covered bins in one marked spot, apart from food; never left loose on the floor.', temp: 'n/a', record: 'Waste log in Shop: item, quantity, value, who, when.' },
  };

  const TARGETS = [
    // id, name, section, type, limit, dir, times, zone
    ['t_dairy', 'Dairy fridge', 'dairy', 'fridge', 4, 'max', ['07:00', '19:00'], 'merchB'],
    ['t_colds1', 'Cold drinks fridge 1', 'colds', 'fridge', 5, 'max', ['07:30', '19:30'], 'merchB'],
    ['t_colds2', 'Ready-to-eat fridge', 'colds', 'fridge', 5, 'max', ['07:30', '19:30'], 'merchB'],
    ['t_freezer', 'Pie freezer', 'freezers', 'freezer', -12, 'max', ['08:00', '20:00'], 'merchB'],
    ['t_warmer', 'Bakery food warmer', 'bakery', 'warmer', 60, 'min', ['07:00', '12:00'], 'bakery'],
    ['t_milk', 'Coffee milk fridge', 'coffee', 'fridge', 5, 'max', ['06:30', '22:00'], 'cashier'],
  ];

  const CLEAN = [
    // id, name, zone, level, dow(0-6)/dom, time, sectionId
    ['c_oven_s', 'Ovens: end-of-shift wipe', 'bakery', 'shift', null, '13:30', 'bakery'],
    ['c_oven_w', 'Ovens: weekly deep clean with degreaser', 'bakery', 'weekly', 5, '13:00', 'bakery'],
    ['c_oven_m', 'Ovens: monthly pull-out clean (behind, under, filters, vents)', 'bakery', 'monthly', 1, '12:00', 'bakery'],
    ['c_warm_s', 'Food warmer: end-of-shift wipe', 'bakery', 'shift', null, '13:45', 'bakery'],
    ['c_warm_w', 'Food warmer: weekly deep clean', 'bakery', 'weekly', 5, '13:15', 'bakery'],
    ['c_fridge_w', 'Fridges and freezers: weekly deep clean, seals and vents', 'merchB', 'weekly', 3, '11:00', 'colds'],
    ['c_fridge_m', 'Fridges and freezers: monthly pull-out clean', 'merchB', 'monthly', 1, '11:00', 'colds'],
    ['c_store_w', 'Storeroom: weekly check and sweep', 'merchA', 'weekly', 2, '11:30', 'storeroom'],
    ['c_coffee_d', 'Coffee machine: steam wand, group heads, backflush, drip tray, grounds bin', 'cashier', 'shift', null, '21:30', 'coffee', 'evening'],
    ['c_coffee_n', 'Coffee machine: night deep clean', 'cashier', 'weekly', 1, '02:00', 'coffee', 'night'],
    ['c_floor_e', 'Floors: mop', 'cashier', 'shift', null, '20:00', null, 'evening'],
    ['c_floor_n', 'Floors: mop (quiet hour)', 'cashier', 'shift', null, '03:00', null, 'night'],
    ['c_toilet_d', 'Toilets: clean and restock', 'cashier', 'shift', null, '10:00', null, 'day'],
    ['c_toilet_e', 'Toilets: clean and restock', 'cashier', 'shift', null, '18:00', null, 'evening'],
    ['c_till_d', 'Till area and counters: wipe down', 'cashier', 'shift', null, '12:00', null, 'day'],
  ];

  QS.seedDefaults = function (S) {
    S.sections = SECTIONS.map(([id, name, desc, zone]) => ({ id, name, desc, zone }));
    S.rules = JSON.parse(JSON.stringify(RULES));
    S.targets = TARGETS.map(([id, name, sectionId, type, limit, dir, times, zone]) => ({ id, name, sectionId, type, limit, dir, times, zone }));
    S.clean = CLEAN.map(([id, name, zone, level, day, time, sectionId, shift]) => ({ id, name, zone, level, day, time, sectionId, shift: shift || (QS.shiftOf(time)), photo: level !== 'shift' }));
    S.coffeeChecklist = ['Steam wand wiped and purged', 'Group heads and backflush', 'Drip tray emptied and washed', 'Grounds bin emptied', 'Counters and cup area wiped'];
    S.hygieneChecklist = ['Hands washed', 'Clean uniform', 'Hair tied back or covered', 'I am not unwell (no vomiting, diarrhoea or infected cuts)'];
    S.setup = true;
  };

  // ---------- demo shop ----------
  const P = [
    // name, barcode, section, unit, cost, sell, min, shelfDays
    ['Full-cream milk 1L', '6001000000011', 'dairy', 'pcs', 15, 21, 12, 7],
    ['Low-fat milk 1L', '6001000000012', 'dairy', 'pcs', 15, 21, 8, 7],
    ['Fresh cream 250ml', '6001000000013', 'dairy', 'pcs', 17, 25, 4, 10],
    ['Plain yoghurt 500g', '6001000000014', 'dairy', 'pcs', 19, 28, 6, 14],
    ['Cheddar 400g', '6001000000015', 'dairy', 'pcs', 55, 75, 4, 30],
    ['Coke 500ml', '6001000000021', 'colds', 'pcs', 9.5, 15, 24, 120],
    ['Fanta Orange 500ml', '6001000000022', 'colds', 'pcs', 9.5, 15, 12, 120],
    ['Still water 500ml', '6001000000023', 'colds', 'pcs', 5, 10, 24, 365],
    ['Energy drink 440ml', '6001000000024', 'colds', 'pcs', 14, 22, 12, 180],
    ['Chicken mayo sandwich', '6001000000025', 'colds', 'pcs', 22, 35, 6, 2],
    ['Ham and cheese sandwich', '6001000000026', 'colds', 'pcs', 21, 34, 6, 2],
    ['Simba chips 120g', '6001000000031', 'shelves', 'pcs', 12, 20, 12, 90],
    ['Peanut butter 400g', '6001000000032', 'shelves', 'pcs', 30, 44, 4, 365],
    ['Chewing gum', '6001000000033', 'shelves', 'pcs', 6, 11, 30, 365],
    ['Chocolate slab 80g', '6001000000034', 'shelves', 'pcs', 13, 22, 20, 180],
    ['Two-minute noodles', '6001000000035', 'shelves', 'pcs', 4, 8, 20, 365],
    ['Biscuits assorted', '6001000000036', 'shelves', 'pcs', 14, 22, 10, 150],
    ['Chicken pie', '6001000000041', 'freezers', 'pcs', 12, 24, 20, 90],
    ['Steak and kidney pie', '6001000000042', 'freezers', 'pcs', 13, 25, 15, 90],
    ['Ice cream tub 2L', '6001000000043', 'freezers', 'pcs', 38, 55, 4, 180],
    ['Ice lollies 6-pack', '6001000000044', 'freezers', 'pcs', 24, 36, 5, 180],
    ['White bread loaf', '6001000000051', 'bakery', 'pcs', 13, 19, 10, 3],
    ['Brown bread loaf', '6001000000052', 'bakery', 'pcs', 14, 20, 10, 3],
    ['Vetkoek', '6001000000053', 'bakery', 'pcs', 4, 10, 15, 1],
    ['Muffin', '6001000000054', 'bakery', 'pcs', 7, 15, 12, 2],
    ['Coffee beans 1kg', '6001000000061', 'coffee', 'bags', 400, 0, 2, 120],
    ['Takeaway cups 340ml (sleeve)', '6001000000062', 'coffee', 'sleeves', 38, 0, 3, 730],
    ['Cup lids (sleeve)', '6001000000063', 'coffee', 'sleeves', 24, 0, 3, 730],
    ['Sugar sachets (box)', '6001000000064', 'coffee', 'boxes', 45, 0, 2, 365],
    ['Stirrers (pack)', '6001000000065', 'coffee', 'packs', 20, 0, 2, 730],
    ['Cooking oil 750ml', '6001000000071', 'storeroom', 'pcs', 32, 0, 3, 300],
    ['Toilet paper (pack of 9)', '6001000000072', 'storeroom', 'packs', 60, 0, 3, 3650],
    ['Cleaning degreaser 5L', '6001000000073', 'storeroom', 'pcs', 110, 0, 1, 700],
    ['Carry bags (roll)', '6001000000074', 'storeroom', 'rolls', 28, 0, 3, 3650],
  ];

  QS.seedDemo = async function () {
    const S = QS.defaults();
    QS.seedDefaults(S);
    S.settings.shopName = QS.APP_NAME;
    const U = [
      ['Thandi', 'manager', 'day', '1234'], ['Sipho', 'merch', 'day', '1111'], ['Lerato', 'merch', 'day', '1111'],
      ['Nomsa', 'baker', 'day', '1111'], ['Thabo', 'cashier', 'day', '1111'], ['Zanele', 'cashier', 'day', '1111'],
      ['Peter', 'cashier', 'evening', '1111'], ['Ayesha', 'cashier', 'evening', '1111'],
      ['Lwazi', 'cashier', 'night', '1111'], ['Mpho', 'cashier', 'night', '1111'],
    ];
    for (const [name, role, shift, pin] of U) S.users.push(await QS.makeUser(name, role, shift, pin));
    const today = QS.dk();
    const offs = [12, 20, 30, 45, 60, 90, 120];
    P.forEach((p, i) => {
      const [name, barcode, sectionId, unit, cost, sell, min, shelf] = p;
      const prod = { id: 'p' + (i + 1), name, barcode, sectionId, unit, cost, sell, min, shelfDays: shelf };
      S.products.push(prod);
      // older batch + newer batch, so FIFO order is visible
      const short = Math.min(shelf, 14);
      const exp1 = QS.addDays(today, Math.min(shelf, offs[i % offs.length]));
      const exp2 = QS.addDays(today, Math.min(shelf, offs[i % offs.length] + short));
      const q1 = Math.max(1, Math.round(min * 0.6)), q2 = Math.max(1, Math.round(min * 1.1));
      S.batches.push({ id: 'b' + i + 'a', productId: prod.id, qty: q1, received: QS.addDays(today, -7), expiry: exp1 });
      S.batches.push({ id: 'b' + i + 'b', productId: prod.id, qty: q2, received: QS.addDays(today, -2), expiry: exp2 });
    });
    S.batches.find(b => b.id === 'b0a').expiry = QS.addDays(today, 2);   // milk close to date
    S.batches.find(b => b.id === 'b17a').expiry = QS.addDays(today, 1);   // a pie batch expiring tomorrow
    // one already-expired batch and one low-stock item so the demo has something to act on
    S.batches.push({ id: 'b_exp', productId: 'p10', qty: 3, received: QS.addDays(today, -5), expiry: QS.addDays(today, -1) });
    S.batches.filter(b => b.productId === 'p5').forEach(b => { b.qty = 1; });
    S.docs.push({ id: QS.uid(), type: 'Certificate of Acceptability', name: 'Certificate of Acceptability', expiry: QS.addDays(today, 20), photo: null, userId: null });
    S.docs.push({ id: QS.uid(), type: 'Fire safety certificate', name: 'Fire safety certificate', expiry: QS.addDays(today, 200), photo: null, userId: null });
    S.docs.push({ id: QS.uid(), type: 'Pest control record', name: 'Pest control service (quarterly)', expiry: QS.addDays(today, 40), photo: null, userId: null });
    S.docs.push({ id: QS.uid(), type: 'Training', name: 'Food handler training', expiry: QS.addDays(today, 12), photo: null, userId: S.users.find(u => u.name === 'Nomsa').id });
    S.notices.push({ id: QS.uid(), title: 'Welcome to ' + QS.APP_NAME, body: 'Tick your tasks on the Today tab. Count stock from the Shop tab. Temperatures and cleaning are in Checks.', ts: Date.now(), requireAck: true });
    // ---- a fortnight of history so reports, KPIs, movers and the pay period have something to show
    const uid = n => S.users.find(u => u.name === n).id;
    const dayTs = (k, hhmm) => QS.at(k, hhmm);
    for (let i = 1; i <= 14; i++) {
      const k = QS.addDays(today, -i);
      S.users.filter(u => u.role !== 'manager').forEach(u => {
        if (QS.dow(k) === 0) return;                    // Sundays are off by default
        if (u.name === 'Peter' && i === 3) return;       // one unexplained absence to follow up
        const st = S.settings.shifts[u.shift][0];
        S.clock.push({ id: QS.uid(), userId: u.id, date: k, in: dayTs(k, st) + 120000, out: dayTs(k, st) + 8 * 3600000 });
        S.hygiene.push({ id: QS.uid(), ts: dayTs(k, st) + 300000, date: k, userId: u.id, shift: u.shift, items: [], flag: false, note: '' });
      });
      if (i <= 7) {
        S.targets.forEach(t => t.times.forEach(tm => {
          const bad = i === 2 && t.id === 't_dairy' && tm === '19:00', v = t.dir === 'max' ? (t.limit - 1.5 + (bad ? 6 : 0)) : t.limit + 5;
          S.temps.push({ id: QS.uid(), ts: dayTs(k, tm) + 600000, date: k, userId: uid('Sipho'), targetId: t.id, value: v, method: 'own', ok: !bad, note: bad ? 'Door left open, moved milk to colds fridge' : '', slot: tm });
        }));
        S.clean.filter(c => c.level === 'shift' && c.zone !== 'cashier').forEach(c => S.cleanDone.push({ id: QS.uid(), itemId: c.id, date: k, ts: dayTs(k, c.time) + 900000, userId: uid('Nomsa'), before: null, after: null, note: '' }));
      }
      if (i % 3 === 0) { const p = S.products[(i * 2) % S.products.length]; S.waste.push({ id: QS.uid(), ts: dayTs(k, '09:30'), date: k, userId: uid('Sipho'), productId: p.id, sectionId: p.sectionId, qty: 2, value: 2 * p.cost, reason: 'expired', note: '', batches: [] }); }
    }
    // counts with a few negative variances (= things that sold)
    [['p6', -10], ['p8', -8], ['p12', -5], ['p18', -6], ['p1', -4], ['p3', 0], ['p13', 0]].forEach(([pid, v], j) => {
      const p = S.products.find(x => x.id === pid), k = QS.addDays(today, -(2 + j));
      S.counts.push({ id: QS.uid(), ts: dayTs(k, '10:00'), date: k, userId: uid('Sipho'), productId: pid, sectionId: p.sectionId, expected: 30, counted: 30 + v, variance: v });
    });
    S.invoices.push({ id: QS.uid(), ts: Date.now() - 5 * 86400000, date: QS.addDays(today, -5), userId: uid('Sipho'), supplier: 'Dairy Co', invoiceNo: 'INV-0841', photo: null, discrepancy: false, lines: [{ productId: 'p1', ordered: 24, ok: 24, damaged: 0, short: 0, expiry: QS.addDays(today, 6) }, { productId: 'p2', ordered: 12, ok: 12, damaged: 0, short: 0, expiry: QS.addDays(today, 6) }, { productId: 'p5', ordered: 6, ok: 6, damaged: 0, short: 0, expiry: QS.addDays(today, 25) }] });
    S.invoices.push({ id: QS.uid(), ts: Date.now() - 3 * 86400000, date: QS.addDays(today, -3), userId: uid('Sipho'), supplier: 'Cool Drinks Wholesale', invoiceNo: 'CD-5530', photo: null, discrepancy: true, lines: [{ productId: 'p6', ordered: 48, ok: 44, damaged: 2, short: 2, expiry: QS.addDays(today, 100) }] });
    QS.state = S;
    QS.saveNow();
  };
})();
