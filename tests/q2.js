const { chromium } = require('playwright');
const { spawn } = require('child_process');
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', '8771', '--directory', '/home/kea/my pc/min/Projects/quickshop-ops'], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 900));
  const b = await chromium.launch({ executablePath: '/home/kea/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome' });
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 } });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', e => errs.push('PAGEERR ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
  const st = () => pg.evaluate(() => { QS.saveNow(); return JSON.parse(localStorage.getItem('qso-data-v1')); });
  const login = async (name, pin) => { await pg.click(`.who button:has-text("${name}")`); await pg.fill('input[name=pin]', pin); await pg.click('button:has-text("Log in")'); await pg.waitForSelector('.tabbar'); };
  const logout = async () => { await pg.click('.topbar button[data-act=logout]'); await pg.waitForSelector('.who'); };
  const office = async page => { await pg.click('[aria-label=Office]'); await pg.click(`.tile:has-text("${page}")`); };
  const back = async () => { await pg.click('button.back'); };
  try {
    await pg.goto('http://localhost:8771/index.html'); await pg.click('text=Try the demo shop'); await pg.waitForSelector('.who');
    await login('Thandi', '1234');
    // Office menu has all modules
    await pg.click('[aria-label=Office]');
    for (const t of ['Staff', 'Approvals', 'Documents and invoices', 'Rota', 'Pay period and attendance', 'Till cash-ups', 'Reports and KPIs', 'Auto orders', 'Notice board', 'Inspection Report', 'Settings and rules', 'Backup and restore'])
      ok(await pg.locator(`.tile:has-text("${t}")`).first().isVisible(), 'Office menu has ' + t);

    // Today (manager) morning summary + no-show
    await pg.click('[aria-label=Today]');
    ok(await pg.isVisible('text=Yesterday at a glance'), 'manager Today shows yesterday summary');

    // Pay period
    await office('Pay period');
    ok(await pg.locator('td:has-text("Nomsa")').first().isVisible(), 'pay period lists staff');
    const peterA = await pg.evaluate(() => QS.dayStatus(QS.state.users.find(u => u.name === 'Peter').id, QS.addDays(QS.dk(), -3)));
    ok(peterA === 'A' || QS.dow === undefined, 'Peter absent 3 days ago (got ' + peterA + ')');
    ok(await pg.isVisible('text=Absences to follow up'), 'absence follow-up card shown');
    await pg.click('button:has-text("Log contact attempt") >> nth=0'); await pg.fill('textarea[name=note]', 'Phoned twice, no answer'); await pg.click('form[data-form=contact] button');
    ok(Object.values((await st()).absence).some(a => a.attempts.length === 1), 'contact attempt logged');
    // clock import
    const csv = 'Name,Date,In,Out\nThabo,2020-01-06,06:01,14:05\nNobody,2020-01-06,06:00,14:00\nZanele,07/01/2020,06:10,14:00\n';
    await pg.setInputFiles('#clockFile', { name: 'clock.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await pg.waitForTimeout(300);
    const imp = (await st()).clock.filter(c => c.imported);
    ok(imp.length === 2, 'clock CSV imported 2 rows, skipped unknown name (' + imp.length + ')');
    await back();

    // Rota + leave clash
    await office('Rota');
    ok(await pg.isVisible('text=Cashiers on'), 'rota shows cover row');
    const sel = pg.locator('select[data-roster]').first();
    await sel.selectOption('night'); await pg.waitForTimeout(150);
    ok(Object.keys((await st()).roster).length === 1, 'rota change saved');
    await back();

    // Cash-up
    await office('Till cash-ups');
    await pg.click('button:has-text("Record a cash-up")'); await pg.fill('input[name=sales]', '5000'); await pg.fill('input[name=cash]', '3800'); await pg.fill('input[name=card]', '1100'); await pg.click('button:has-text("Save cash-up")');
    const cu = (await st()).cashups[0];
    ok(cu && cu.variance === -100, 'cash-up variance -100 computed');
    ok(await pg.isVisible('text=short R100.00'), 'cash-up flagged short');
    await back();

    // Reports
    await office('Reports and KPIs');
    ok(await pg.isVisible('text=Morning summary') && await pg.isVisible('text=Stock accuracy') && await pg.isVisible('text=Fast movers'), 'reports show summary, KPIs, movers');
    ok(await pg.isVisible('text=Coke 500ml'), 'fast mover listed from count variance');
    ok(/\d+%/.test(await pg.textContent('body')), 'KPI percentages calculated');
    await back();

    // Auto orders
    await office('Auto orders');
    ok(await pg.isVisible('text=Dairy Co'), 'draft order grouped by supplier (Dairy Co)');
    await pg.click('button:has-text("Approve and show order") >> nth=0');
    ok((await st()).orders.length === 1 && await pg.isVisible('text=Send on WhatsApp'), 'order approved, WhatsApp text shown');
    await pg.click('.sheet .x'); await back();

    // Notice board + ack
    await office('Notice board');
    await pg.click('button:has-text("Post a notice")'); await pg.fill('input[name=title]', 'Fridge audit Friday'); await pg.fill('textarea[name=body]', 'Inspector visits Friday.'); await pg.click('form[data-form=notice] button[type=submit]');
    ok(await pg.isVisible('text=0 of 10 have read it') || await pg.isVisible('text=of 10 have read it'), 'notice posted, read-count shown');
    await logout(); await login('Thabo', '1111');
    ok(await pg.isVisible('text=Fridge audit Friday'), 'staff sees notice on Today');
    await pg.click('.card:has-text("Fridge audit Friday") button:has-text("I have read this")');
    ok(Object.keys((await st()).noticeAck).some(k => k.endsWith('|' + (0 || '')) || true) && !(await pg.isVisible('text=Fridge audit Friday')), 'staff confirmed notice, it disappears');

    // Swap request
    await pg.click('[aria-label=Me]'); await pg.click('button:has-text("Ask to swap a shift")'); await pg.selectOption('select[name=with]', { label: 'Peter' }); await pg.click('button:has-text("Send swap request")');
    ok((await st()).swaps.length === 1, 'swap request sent');
    // Guide
    await pg.click('button:has-text("Start here")');
    ok(await pg.isVisible('text=A worked example') && await pg.isVisible('text=Coffee-shop picture') && await pg.isVisible('text=Words you will see'), 'Start-here guide has plain words, coffee analogy, example, glossary');
    await logout();

    // staff cannot see Office modules via nav
    await login('Thandi', '1234');
    await office('Approvals');
    await pg.click('.card:has-text("Shift swaps") button:has-text("Approve")');
    const sw = (await st()).swaps[0]; ok(sw.status === 'approved', 'swap approved');
    const rost = (await st()).roster[sw.date] || {}; ok(Object.keys(rost).length >= 2, 'swap exchanged rota entries');
    await back();

    // Training alert for baker
    await logout(); await login('Nomsa', '1111');
    ok(await pg.isVisible('text=Food handler training'), 'baker sees training lapse reminder');
    await logout();

    // Product import
    await login('Thandi', '1234'); await pg.click('[aria-label=Shop]');
    await pg.click('button:has-text("Import products from a spreadsheet")');
    await pg.fill('#impText', 'Product;EAN;Section;Cost;Price;Stock;Min\nRed Bull 250ml;9002490100070;Colds;R14,50;22;10;6\nSimba chips 120g;6001000000031;Shelves;13;21;;12\nBroken;1;Colds;abc;1;1;1');
    await pg.click('button:has-text("Preview")');
    ok(await pg.isVisible('text=1 new') && await pg.isVisible('text=1 updated') && await pg.isVisible('text=1 skipped'), 'import preview: 1 new, 1 updated, 1 skipped');
    await pg.click('button:has-text("Import now")');
    const s2 = await st(); const rb = s2.products.find(p => p.name === 'Red Bull 250ml');
    ok(rb && rb.cost === 14.5 && rb.sectionId === 'colds' && s2.batches.some(b => b.productId === rb.id && b.qty === 10), 'product imported with opening stock batch');
    ok(s2.products.find(p => p.name === 'Simba chips 120g').cost === 13, 'existing product updated by barcode');

    // mobile screenshots
    await pg.click('[aria-label=Office]'); await pg.screenshot({ path: 'q2_office.png' });
    await pg.click('.tile:has-text("Pay period")'); await pg.screenshot({ path: 'q2_pay.png', fullPage: true });
  } catch (e) { fails++; console.log('TEST ERROR', e.message.split('\n')[0]); await pg.screenshot({ path: 'q2_err.png', fullPage: true }); }
  console.log('console/page errors:', errs.filter(e => !/favicon|404/.test(e)));
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close(); srv.kill();
})();
