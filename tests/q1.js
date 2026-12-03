const { chromium } = require('playwright');
const { spawn } = require('child_process');
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', '8770', '--directory', '/home/kea/my pc/min/Projects/quickshop-ops'], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 900));
  const b = await chromium.launch({ executablePath: '/home/kea/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome' });
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', e => errs.push('PAGEERR ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  let fails = 0;
  const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
  const st = () => pg.evaluate(() => { QS.saveNow(); return JSON.parse(localStorage.getItem('qso-data-v1')); });
  const login = async (name, pin) => {
    await pg.click(`.who button:has-text("${name}")`);
    await pg.fill('input[name=pin]', pin); await pg.click('button:has-text("Log in")');
    await pg.waitForSelector('.tabbar');
  };
  const tabs = async () => (await pg.$$eval('.tabbar button', b => b.map(x => x.getAttribute('aria-label'))));
  const logout = async () => { await pg.click('.topbar button[data-act=logout]'); await pg.waitForSelector('.who'); };
  try {
    await pg.goto('http://localhost:8770/index.html');
    ok(await pg.isVisible('text=Set up your shop'), 'first run shows setup');
    await pg.click('text=Try the demo shop');
    await pg.waitForSelector('.who');
    ok((await pg.$$('.who button')).length === 10, 'demo has 10 staff');

    // wrong pin throttle
    await pg.click('.who button:has-text("Thabo")');
    for (let i = 0; i < 5; i++) { await pg.fill('input[name=pin]', '0000'); await pg.click('button:has-text("Log in")'); await pg.waitForTimeout(80); }
    ok(await pg.isVisible('text=Too many tries'), 'PIN throttle after 5 wrong tries');
    await pg.reload(); await pg.waitForSelector('.who');

    // ---- roles
    await login('Thandi', '1234');
    ok(JSON.stringify(await tabs()) === '["Today","Shop","Checks","Me","Office"]', 'manager has 5 tabs');
    await logout();
    await login('Sipho', '1111'); ok((await tabs()).length === 4 && !(await tabs()).includes('Office'), 'merchandiser: 4 tabs, no Office'); await logout();
    await login('Thabo', '1111'); ok((await tabs()).length === 4, 'cashier: 4 tabs'); await logout();
    await login('Nomsa', '1111');
    await pg.click('[aria-label=Shop]');
    ok((await pg.$$('.tile')).length === 1 && await pg.isVisible('.tile:has-text("Bakery")'), 'baker sees only Bakery');
    ok(!(await pg.isVisible('text=Receive delivery')), 'baker cannot receive');
    await pg.click('[aria-label=Checks]');
    const bakerTemps = await pg.$$eval('.card b', e => e.map(x => x.textContent));
    ok(bakerTemps.some(t => /warmer/i.test(t)) && !bakerTemps.some(t => /Dairy fridge/.test(t)), 'baker checks scoped to bakery: ' + bakerTemps.slice(0, 3));
    await logout();

    // ---- manager flows
    await login('Thandi', '1234');
    await pg.click('[aria-label=Shop]');
    ok((await pg.$$('.tile')).length === 7, 'manager sees 7 section tiles');
    ok(await pg.isVisible('text=expired batch'), 'expired stock banner on Shop home');

    // remove expired in Colds
    await pg.click('.tile:has-text("Colds")');
    ok(await pg.isVisible('text=Remove expired stock'), 'colds shows remove-expired card');
    await pg.click('button:has-text("Removed")');
    let s = await st();
    const lw = s.waste.slice(-1)[0]; ok(lw.reason === 'expired' && lw.productId === 'p10' && Math.abs(lw.value - 66) < 0.01, 'expired removed -> waste value R66: ' + lw.value);
    ok(s.batches.find(x => x.id === 'b_exp').qty === 0, 'expired batch zeroed');

    // receiving with FIFO + short/damaged
    await pg.click('[aria-label=Shop]'); await pg.click('button:has-text("Receive delivery")');
    await pg.fill('[data-recv=supplier]', 'Dairy Co'); await pg.fill('[data-recv=invoiceNo]', 'INV-100');
    await pg.click('button:has-text("Add item")'); await pg.fill('#ppq', 'Full-cream'); await pg.click('#ppr button:has-text("Full-cream")');
    await pg.fill('input[name=ordered]', '20'); await pg.fill('input[name=ok]', '15'); await pg.fill('input[name=damaged]', '2');
    await pg.click('button:has-text("Add to delivery")');
    ok(await pg.isVisible('text=short 3'), 'short 3 flagged');
    const before = (await st()).batches.filter(x => x.productId === 'p1').reduce((a, x) => a + x.qty, 0);
    await pg.click('button:has-text("Finish: put stock in")');
    s = await st();
    const after = s.batches.filter(x => x.productId === 'p1').reduce((a, x) => a + x.qty, 0);
    ok(after - before === 15, `receiving adds 15 (damaged not added): ${before} -> ${after}`);
    const lastInv = s.invoices.slice(-1)[0]; ok(s.invoices.length === 3 && lastInv.discrepancy && lastInv.supplier === 'Dairy Co' && lastInv.invoiceNo === 'INV-100', 'invoice filed with discrepancy');
    await pg.click('button:has-text("Done")');

    // FIFO ordering & count with variance
    await pg.click('[aria-label=Shop]'); await pg.click('.tile:has-text("Dairy")');
    await pg.click('.item:has-text("Full-cream milk")');
    ok(await pg.isVisible('text=FRONT: sell first'), 'FIFO FRONT label on oldest batch');
    await pg.click('.sheet .x');
    await pg.click('button:has-text("Start count")');
    const row = pg.locator('.cnt', { hasText: 'Low-fat milk' });
    const exp0 = await pg.evaluate(() => QS.onHand('p2'));
    await row.locator('input[name=qty]').fill(String(exp0 - 2)); await row.locator('button:has-text("Save")').click();
    s = await st();
    const c = s.counts.slice(-1)[0];
    ok(c.productId === 'p2' && c.variance === -2, 'count variance -2 recorded');
    ok(s.batches.filter(x => x.productId === 'p2').reduce((a, x) => a + x.qty, 0) === exp0 - 2, 'variance deducted FIFO');
    // handover bookmark
    await pg.click('button.back'); await pg.click('button.back');
    await pg.click('[aria-label=Shop]'); await pg.click('button:has-text("Shift handover history")');
    ok(await pg.isVisible('text=Stopped at'), 'handover shows where count stopped');

    // ---- checks
    await pg.click('[aria-label=Checks]'); const t0 = (await st()).temps.length, c0 = (await st()).cleanDone.length, k0 = (await st()).clock.length;
    await pg.click('.card:has-text("Dairy fridge") button:has-text("Take reading")');
    await pg.fill('#tempval', '9');
    ok(await pg.isVisible('text=Out of limit'), 'out-of-limit warning appears');
    await pg.click('button:has-text("Save reading")');
    ok((await st()).temps.length === t0, 'out-of-limit blocked without corrective note');
    await pg.fill('textarea[name=note]', 'Moved milk to colds fridge, called engineer'); await pg.click('button:has-text("Save reading")');
    s = await st(); ok(s.temps.length === t0 + 1 && !s.temps[t0].ok, 'out-of-limit temp saved with note');
    ok(await pg.isVisible('text=out of limit today'), 'red banner for out-of-limit');
    await pg.click('.card:has-text("Pie freezer") button:has-text("Take reading")'); await pg.fill('#tempval', '-18'); await pg.click('button:has-text("Save reading")');
    ok((await st()).temps.length === t0 + 2 && (await st()).temps[t0 + 1].ok, 'in-limit freezer reading ok');

    await pg.click('button:has-text("Thawing")'); await pg.click('button:has-text("Take item out to thaw")');
    await pg.fill('#ppq', 'Chicken pie'); await pg.click('#ppr button:has-text("Chicken pie")'); await pg.fill('input[name=qty]', '6'); await pg.click('button:has-text("Start thaw timer")');
    ok(await pg.isVisible('text=left'), 'thaw countdown visible');
    s = await st(); ok(s.thaws.length === 1, 'thaw logged');

    await pg.click('button:has-text("Cleaning")');
    const weekly = pg.locator('.card:has-text("Ovens: weekly")');
    // pick a clean item that is due today and needs photo, if any; otherwise tick a shift one
    const shiftTick = pg.locator('.card:has-text("Till area") button:has-text("Done")');
    await shiftTick.click();
    ok((await st()).cleanDone.length === c0 + 1, 'cleaning shift task ticked');
    // photo-required clean: force through the form
    await pg.evaluate(() => QS.acts.cleanTick({ dataset: { id: 'c_oven_m' } }));
    await pg.click('button:has-text("Mark as cleaned")');
    ok(await pg.isVisible('text=A photo is needed'), 'deep clean blocked without before/after photos');
    await pg.evaluate(() => { const f = document.querySelector('form[data-form=clean]'); f.elements.before.value = 'x'; f.elements.after.value = 'y'; });
    await pg.click('button:has-text("Mark as cleaned")');
    ok((await st()).cleanDone.length === c0 + 2, 'deep clean saved once photos present');

    await pg.click('button:has-text("Hygiene")');
    ok(await pg.isVisible('text=Start-of-shift check'), 'hygiene form shown');
    await pg.click('button:has-text("Coffee")'); await pg.click('button:has-text("Opened one")'); await pg.fill('input[name=label]', 'Full-cream 2L'); await pg.click('button:has-text("Log opened carton")');
    ok((await st()).milk.length === 1, 'milk opened logged');

    // ---- Today (manager)
    await pg.click('[aria-label=Today]');
    ok(await pg.isVisible('text=overdue tasks'), 'manager Today shows overdue tile');
    ok((await pg.$$('.card:has(.chip)')).length > 3, 'manager sees per-person task cards');

    // ---- Me / leave / call-in as cashier
    await logout(); await login('Thabo', '1111');
    ok(await pg.isVisible('text=Handover from the last shift'), 'cashier Today shows handover section');
    const tasks = await pg.$$('.card.task'); ok(tasks.length > 0, 'cashier has tasks today: ' + tasks.length);
    await pg.click('button:has-text("Clock in")'); ok((await st()).clock.length === k0 + 1, 'clock in recorded');
    await pg.click('[aria-label=Me]'); await pg.click('button:has-text("Ask for leave")');
    await pg.selectOption('select[name=type]', 'sick'); await pg.click('button:has-text("Send request")');
    ok((await st()).leave.length === 1, 'leave request saved');
    await pg.click('button:has-text("I can\'t make my shift")'); await pg.click('button:has-text("Tell the manager")');
    ok((await st()).calls.length === 1, 'call-in saved');
    await pg.click('[aria-label=Today]'); await pg.click('button:has-text("Clock out")'); await pg.fill('textarea[name=note]', 'Dairy counted, freezer door sticks'); await pg.click('form[data-form=clockOut] button');
    s = await st(); ok(s.clock.slice(-1)[0].out && s.events.some(e => e.type === 'handover'), 'clock out + handover note saved');
    ok(!(await pg.isVisible('text=Office')), 'cashier cannot see Office');

    // ---- manager approvals + inspection report
    await logout(); await login('Thandi', '1234');
    ok(await pg.isVisible('text=to approve'), 'manager sees approvals tile');
    await pg.click('[aria-label=Office]'); await pg.click('button:has-text("Approvals")');
    await pg.click('.card:has-text("Leave requests") button:has-text("Approve")'); ok((await st()).leave[0].status === 'approved', 'leave approved');
    await pg.click('button.back'); await pg.click('button:has-text("Inspection Report")');
    ok(await pg.isVisible('text=OUT: Moved milk'), 'inspection report lists out-of-limit reading with action');
    ok(await pg.locator('text=Moved milk').first().isVisible() && await pg.isVisible('text=Coffee station milk log'), 'inspection report has milk + temp sections');
    ok(await pg.isVisible('text=Deliveries with short or damaged items'), 'inspection report lists delivery problems');
    await pg.screenshot({ path: 'q_inspection.png', fullPage: true });
    // backup
    await pg.click('button.back'); await pg.click('button:has-text("Backup and restore")');
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('button:has-text("Download backup")')]);
    ok(/centurion-backup/.test(dl.suggestedFilename()), 'backup downloads: ' + dl.suggestedFilename());
    // staff add
    await pg.click('button.back'); await pg.click('button:has-text("Staff")'); await pg.click('button:has-text("Add a person")');
    await pg.fill('input[name=name]', 'Kabelo'); await pg.fill('input[name=pin]', '2222'); await pg.click('form[data-form=staff] button[type=submit]');
    await pg.waitForTimeout(200); ok((await st()).users.some(u => u.name === 'Kabelo'), 'manager added staff');
    // screenshots
    await pg.click('[aria-label=Today]'); await pg.screenshot({ path: 'q_today_mgr.png' });
    await pg.click('[aria-label=Shop]'); await pg.screenshot({ path: 'q_shop.png' });
    // offline reload via service worker
    await pg.reload(); await pg.waitForTimeout(800);
    await ctx.setOffline(true); await pg.reload(); await pg.waitForTimeout(500);
    ok(await pg.isVisible('.tabbar') || await pg.isVisible('.who'), 'app opens offline via service worker');
  } catch (e) { fails++; console.log('TEST ERROR', e.message.split('\n')[0]); await pg.screenshot({ path: 'q_err.png', fullPage: true }); }
  console.log('console/page errors:', errs.filter(e => !/favicon|404/.test(e)));
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close(); srv.kill();
})();
