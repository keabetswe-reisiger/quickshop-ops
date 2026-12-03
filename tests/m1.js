const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ executablePath: '/home/kea/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome' });
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('http://localhost:8080/index.html'); await pg.click('text=Try the demo shop'); await pg.waitForSelector('.who');
  const login = async (n, p) => { await pg.click(`.who button:has-text("${n}")`); await pg.fill('input[name=pin]', p); await pg.click('button:has-text("Log in")'); await pg.waitForSelector('.tabbar'); };
  await pg.screenshot({ path: 'm_login.png' });
  await login('Sipho', '1111');
  await pg.click('[aria-label=Shop]'); await pg.click('.tile:has-text("Shelves")'); await pg.click('button:has-text("Start count")'); await pg.screenshot({ path: 'm_count.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  console.log('count page horizontal overflow:', wide);
  await pg.click('button.back'); await pg.click('button.back'); await pg.click('button:has-text("Receive delivery")'); await pg.click('button:has-text("Add item")'); await pg.fill('#ppq','Coke'); await pg.click('#ppr button >> nth=0'); await pg.screenshot({ path: 'm_recv_sheet.png' });
  await pg.click('.sheet .x'); await pg.click('[aria-label=Checks]'); await pg.screenshot({ path: 'm_checks.png' });
  await pg.click('[aria-label=Checks]'); await pg.click('.card:has-text("Dairy fridge") button'); await pg.fill('#tempval','9'); await pg.screenshot({ path: 'm_temp.png' });
  await pg.click('.sheet .x');
  await pg.click('.topbar button[data-act=logout]'); await login('Thandi','1234');
  for (const [tile,name] of [['Rota','rota'],['Pay period','pay'],['Inspection Report','insp'],['Reports and KPIs','rep']]) {
    await pg.click('[aria-label=Office]'); await pg.click(`.tile:has-text("${tile}")`); await pg.waitForTimeout(100);
    const ov = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(name, 'page overflow px:', ov); await pg.screenshot({ path: `m_${name}.png` });
  }
  console.log(errs); await b.close();
})();
