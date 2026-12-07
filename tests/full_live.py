import os, re, sys, urllib.parse
from playwright.sync_api import sync_playwright
URL = sys.argv[1]
res = []
def ok(name, cond, extra=''):
    res.append((name, bool(cond), extra)); print(('PASS ' if cond else 'FAIL ') + name + (' | ' + str(extra) if (extra and not cond) else ''))
CH = os.path.expanduser('~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome')
PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'

def toast(pg):
    pg.wait_for_timeout(150)
    return pg.inner_text('#toast') if pg.evaluate("!document.getElementById('toast').hidden") else ''

def fresh(b, vp, ua=None):
    ctx = b.new_context(viewport=vp, user_agent=ua) if ua else b.new_context(viewport=vp)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    pg.add_init_script("window.__u=[];window.open=(u)=>{window.__u.push(u);return {}}")
    pg.goto(URL); pg.evaluate("localStorage.clear();sessionStorage.clear()"); pg.reload(); pg.wait_for_timeout(500)
    return pg, errs

def setup(pg, name='Boss', phone='0761234567', pw='Coffee2026!', shop='Test Shop'):
    pg.fill('input[name=shop]', shop); pg.fill('input[name=name]', name)
    pg.fill('input[name=phone]', ''); pg.type('input[name=phone]', phone)
    pg.fill('input[name=pin]', pw); pg.fill('input[name=pin2]', pw)
    pg.evaluate("document.querySelectorAll('input[minlength]').forEach(i=>i.removeAttribute('minlength'))")
    pg.click('form[data-form=setup] button[type=submit]'); pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CH)

    # ---------- A. SETUP SCREEN ----------
    pg, errs = fresh(b, {'width': 1280, 'height': 900})
    ok('A1 setup screen shows', pg.locator('form[data-form=setup]').count() == 1)
    ok('A2 "Just looking?" demo card removed', 'Just looking' not in pg.content() and pg.locator('[data-act=demo]').count() == 0)
    ok('A3 no "/01" numbering in headings', not pg.evaluate("[...document.querySelectorAll('h2')].some(h=>getComputedStyle(h,'::before').content.includes('/0'))"))
    # phone formatting
    pg.fill('input[name=phone]', ''); pg.type('input[name=phone]', '08a2x1234567999')
    ok('A4 phone auto-formats + caps at 10 digits', pg.input_value('input[name=phone]') == '082 123 4567', pg.input_value('input[name=phone]'))
    pg.fill('input[name=phone]', '+27 82 123 4567'); ok('A5 pasted +27 becomes 0..', pg.input_value('input[name=phone]') == '082 123 4567', pg.input_value('input[name=phone]'))
    # validations
    for nm, ph, pw, expect in [
        ('J0hn', '0761234567', 'Coffee2026!', 'letters'),
        ('x', '0761234567', 'Coffee2026!', '2 characters'),
        ('Boss', '0551234567', 'Coffee2026!', 'valid South African'),
        ('Boss', '076123', 'Coffee2026!', '10 digits'),
        ('Boss', '0761234567', 'short1', '8 characters'),
        ('Boss', '0761234567', 'abcdefghij', 'letter and one number'),
        ('Boss', '0761234567', 'password123', 'common')]:
        setup(pg, nm, ph, pw)
        t = toast(pg); ok(f'A6 rejects {nm!r}/{ph}/{pw!r}', expect in t, t)
    ok('A7 nothing created by bad inputs', pg.evaluate("QS.state.users.length") == 0)
    # generator
    pg.click('[data-act=genPw]'); g1 = pg.input_value('input[name=pin]'); g2 = pg.input_value('input[name=pin2]')
    ok('A8 generator fills both boxes, valid format', g1 == g2 and re.fullmatch(r'[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}', g1) and pg.evaluate(f"QS.checkPin('{g1}')") is None, g1)
    pg.click('[data-act=genPw]'); ok('A9 generator gives a new one each time', g1 != pg.input_value('input[name=pin]'))
    gen = pg.input_value('input[name=pin]')
    pg.fill('input[name=shop]', 'Test Shop'); pg.fill('input[name=name]', "  zoë   o'neil-smith "); pg.fill('input[name=phone]', ''); pg.type('input[name=phone]', '0761234567')
    pg.click('form[data-form=setup] button[type=submit]'); pg.wait_for_timeout(600)
    ok('A10 shop created with generated password and signed in', pg.locator('.login').count() == 0 and pg.evaluate("QS.state.users.length") == 1)
    ok('A11 name tidied to Zoë O\'Neil-Smith', pg.evaluate("QS.state.users[0].name") == "Zoë O'Neil-Smith", pg.evaluate("QS.state.users[0].name"))
    ok('A12 phone stored as clean digits', pg.evaluate("QS.state.users[0].phone") == '0761234567')
    ok('A13 password stored hashed, not plain', gen not in pg.evaluate("localStorage.getItem('qso')||JSON.stringify(Object.entries(localStorage))"))
    ok('A14 no JS errors (setup)', not errs, errs)

    # ---------- B. SIGN IN ----------
    pg.evaluate("QS.logout()")
    ok('B1 names page shows "/ Sign in" + user', 'sign in' in pg.inner_text('.login').lower() and pg.locator('[data-act=pickUser]').count() == 1)
    ok('B2 Reset this device link on names page', pg.locator('[data-act=resetDevice]').count() == 1)
    pg.click('[data-act=pickUser]')
    ok('B3 password field + Show + Sign in + Forgot', all(pg.locator(s).count() == 1 for s in ['#pw', '[data-act=showPw]', 'form[data-form=login] button[type=submit]', '[data-act=forgot]']))
    pg.click('.back'); ok('B4 Back to names works', pg.locator('[data-act=pickUser]').count() == 1)
    pg.click('[data-act=pickUser]'); pg.keyboard.press('Escape'); pg.wait_for_timeout(150); ok('B5 Esc goes back', pg.locator('[data-act=pickUser]').count() == 1)
    pg.click('[data-act=pickUser]'); pg.fill('#pw', 'Wrongpass1'); pg.click('form[data-form=login] button[type=submit]'); ok('B6 wrong password refused', 'Wrong password' in toast(pg))
    pg.click('[data-act=showPw]'); ok('B7 Show reveals the password', pg.get_attribute('#pw', 'type') == 'text')
    pg.fill('#pw', gen); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    ok('B8 generated password signs in (Enter key)', pg.locator('.login').count() == 0)
    # lockout
    pg.evaluate("QS.logout()"); pg.click('[data-act=pickUser]')
    for i in range(5):
        pg.fill('#pw', 'Nope12345'); pg.click('form[data-form=login] button[type=submit]'); pg.wait_for_timeout(120)
    ok('B9 5 wrong tries lock sign-in for 60s', 'Too many tries' in pg.inner_text('.login') and pg.locator('form[data-form=login] button[type=submit]').is_disabled())
    ok('B10 no JS errors (sign-in)', not errs, errs)

    # ---------- C. RECOVERY (PC) ----------
    pg2, e2 = fresh(b, {'width': 1280, 'height': 900})
    setup(pg2, 'Boss', '0761234567', 'Coffee2026!')
    pg2.evaluate("QS.logout()"); pg2.click('[data-act=pickUser]'); pg2.click('[data-act=forgot]')
    ok('C1 forgot shows masked number', '2776' in pg2.inner_text('#sheet') or '••' in pg2.inner_text('#sheet'))
    pg2.click('[data-act=sendCode]'); pg2.wait_for_timeout(300)
    url = pg2.evaluate("window.__u[0]")
    ok('C2 PC opens WhatsApp Web directly', url.startswith('https://web.whatsapp.com/send?phone=27761234567&text='), url[:60])
    ok('C3 page not navigated away', pg2.url.startswith(URL.rstrip('/')))
    ok('C4 fallback "Open WhatsApp again" link', pg2.locator('#sheet a[target=_blank]').count() == 1)
    txt = urllib.parse.unquote(url.split('text=')[1]); code = re.search(r'is (\d{6})', txt).group(1)
    ok('C5 message has name, 6-digit code, 15 min', 'Boss' in txt and '15 minutes' in txt)
    pg2.evaluate("document.querySelectorAll('#sheet input').forEach(i=>i.removeAttribute('minlength'))")
    pg2.fill('input[name=code]', '000000'); pg2.fill('#sheet input[name=pin]', 'NewPass99'); pg2.fill('input[name=pin2]', 'NewPass99'); pg2.click('#sheet button[type=submit]')
    ok('C6 wrong code refused', 'Wrong code' in toast(pg2))
    pg2.fill('input[name=code]', code); pg2.fill('#sheet input[name=pin]', 'NewPass99'); pg2.fill('input[name=pin2]', 'Different99'); pg2.click('#sheet button[type=submit]')
    ok('C7 mismatched passwords refused', 'do not match' in toast(pg2))
    pg2.fill('#sheet input[name=pin]', 'short1'); pg2.fill('input[name=pin2]', 'short1'); pg2.click('#sheet button[type=submit]')
    ok('C8 weak new password refused', '8 characters' in toast(pg2))
    pg2.click('#sheet [data-act=genPw]'); newpw = pg2.input_value('#sheet input[name=pin]')
    pg2.click('#sheet button[type=submit]'); pg2.wait_for_timeout(600)
    ok('C9 right code + generated password signs in', pg2.locator('.login').count() == 0)
    pg2.evaluate("QS.logout()"); pg2.click('[data-act=pickUser]'); pg2.fill('#pw', 'Coffee2026!'); pg2.keyboard.press('Enter'); pg2.wait_for_timeout(300)
    ok('C10 old password no longer works', pg2.locator('.login').count() == 1)
    pg2.fill('#pw', newpw); pg2.keyboard.press('Enter'); pg2.wait_for_timeout(400)
    ok('C11 new password works', pg2.locator('.login').count() == 0)
    # expiry + attempts
    pg2.evaluate("QS.logout()"); pg2.click('[data-act=pickUser]'); pg2.click('[data-act=forgot]'); pg2.click('[data-act=sendCode]'); pg2.wait_for_timeout(300)
    for i in range(3):
        pg2.fill('input[name=code]', '000000'); pg2.fill('#sheet input[name=pin]', 'NewPass99'); pg2.fill('input[name=pin2]', 'NewPass99'); pg2.evaluate("document.querySelectorAll('#sheet input').forEach(i=>i.removeAttribute('minlength'))"); pg2.click('#sheet button[type=submit]'); pg2.wait_for_timeout(200)
    ok('C12 3 wrong codes cancels the code', 'Too many wrong codes' in toast(pg2) or pg2.locator('#sheet').is_hidden())
    # no phone
    pg2.evaluate("QS.state.users[0].phone='';QS.saveNow();QS.logout()"); pg2.click('[data-act=pickUser]'); pg2.click('[data-act=forgot]')
    ok('C13 no number saved -> asks manager', 'No WhatsApp number' in pg2.inner_text('#sheet'))
    ok('C14 no JS errors (recovery)', not e2, e2)

    # ---------- D. RECOVERY (PHONE) ----------
    pg3, e3 = fresh(b, {'width': 390, 'height': 800}, PHONE_UA)
    setup(pg3, 'Boss', '0761234567', 'Coffee2026!')
    pg3.evaluate("QS.logout()"); pg3.click('[data-act=pickUser]'); pg3.click('[data-act=forgot]'); pg3.click('[data-act=sendCode]'); pg3.wait_for_timeout(300)
    ok('D1 phone uses wa.me link', pg3.evaluate("window.__u[0]").startswith('https://wa.me/27761234567?text='))
    ok('D2 QR hidden on phone', not pg3.locator('.phoneqr').is_visible() if pg3.locator('.phoneqr').count() else True)
    ok('D3 no JS errors (phone)', not e3, e3)

    # ---------- E. STAFF + EVERY SCREEN (desktop) ----------
    pg4, e4 = fresh(b, {'width': 1280, 'height': 900})
    setup(pg4, 'Boss', '0761234567', 'Coffee2026!')
    pg4.evaluate("QS.tab('office');QS.go('office','staff')"); pg4.wait_for_timeout(300)
    def staff(name, phone, pw, gen=False, role=None):
        pg4.click('[data-act=staffEdit] >> nth=0') if False else pg4.evaluate("QS.acts.staffEdit({dataset:{}})")
        pg4.fill('#sheet input[name=name]', name); pg4.fill('#sheet input[name=phone]', ''); pg4.type('#sheet input[name=phone]', phone)
        if gen: pg4.click('#sheet [data-act=genPw]')
        else: pg4.fill('#sheet input[name=pin]', pw)
        pg4.evaluate("document.querySelectorAll('#sheet input[minlength]').forEach(i=>i.removeAttribute('minlength'))")
        pg4.click('#sheet button[type=submit]'); pg4.wait_for_timeout(350)
    staff('Tumelo', '0821234567', 'Tumelo2026'); ok('E1 staff added', pg4.evaluate("QS.state.users.map(u=>u.name)") == ['Boss', 'Tumelo'])
    staff('tumelo', '0831234567', 'Tumelo2026'); ok('E2 duplicate name refused', 'already exists' in toast(pg4))
    pg4.click('#sheet .x') if pg4.locator('#sheet .x').count() else None
    staff('Sipho', '0821234567', 'Sipho2026'); ok('E3 duplicate phone refused', 'already registered' in toast(pg4))
    pg4.evaluate("QS.closeSheet()"); staff('Sipho', '0731234567', '1234'); ok('E4 weak password refused for staff', 'at least 8' in toast(pg4))
    pg4.evaluate("QS.closeSheet()"); staff('Sipho', '0731234567', '', gen=True); ok('E5 staff added with generated password', pg4.evaluate("QS.state.users.length") == 3)
    # edit keeps own name/phone (no false duplicate)
    pg4.evaluate("QS.acts.staffEdit({dataset:{id:QS.state.users[1].id}})"); pg4.click('#sheet button[type=submit]'); pg4.wait_for_timeout(300)
    ok('E6 editing without changes does not trip duplicate check', pg4.evaluate("document.getElementById('sheet').hidden"))
    # staff can sign in; role limits
    pg4.evaluate("QS.logout()")
    ok('E7 all three on names page', pg4.locator('[data-act=pickUser]').count() == 3)
    pg4.locator('[data-act=pickUser]').nth(1).click(); pg4.fill('#pw', 'Tumelo2026'); pg4.keyboard.press('Enter'); pg4.wait_for_timeout(500)
    ok('E8 employee signs in with own password', pg4.locator('.login').count() == 0)
    ok('E9 employee has no Office tab', pg4.locator('[data-act=tab][data-tab=office]').count() == 0)
    pg4.evaluate("QS.logout()")
    # demo data then manager click-through of EVERYTHING
    pg4.evaluate("(async()=>{await QS.seedDemo();})()"); pg4.wait_for_timeout(800)
    users = pg4.evaluate("QS.state.users.map(u=>u.name)"); ok('E10 seeded data present', len(users) > 3, users)
    pg4.evaluate("(async()=>{await QS.setPin(QS.state.users.find(u=>u.role==='manager'),'Manager2026');QS.saveNow();QS.logout()})()"); pg4.wait_for_timeout(300)
    mgr = pg4.evaluate("QS.state.users.findIndex(u=>u.role==='manager')")
    pg4.locator('[data-act=pickUser]').nth(mgr).click(); pg4.fill('#pw', 'Manager2026'); pg4.keyboard.press('Enter'); pg4.wait_for_timeout(600)
    ok('E11 manager signs in', pg4.locator('.login').count() == 0)
    pg4.evaluate("QS.logout()"); pg4.locator('[data-act=pickUser]').nth(1).click(); pg4.fill('#pw', '1111'); pg4.keyboard.press('Enter'); pg4.wait_for_timeout(500)
    ok('E12 legacy 4-digit PIN still signs in', pg4.locator('.login').count() == 0)
    pg4.evaluate("QS.logout()"); pg4.locator('[data-act=pickUser]').nth(mgr).click(); pg4.fill('#pw', 'Manager2026'); pg4.keyboard.press('Enter'); pg4.wait_for_timeout(500)
    tabs = pg4.evaluate("[...document.querySelectorAll('aside [data-act=tab],nav [data-act=tab]')].map(a=>a.dataset.tab).filter((v,i,a)=>a.indexOf(v)===i)")
    ok('E13 manager has tabs', len(tabs) >= 4, tabs)
    screens = 0; bad = []
    for t in tabs:
        pg4.evaluate(f"QS.tab('{t}')"); pg4.wait_for_timeout(200); screens += 1
        if len(pg4.inner_text('body').strip()) < 20: bad.append(t)
        n = pg4.locator('.page [data-act]:visible, .menugrid .tile[data-page]').count()
        pages = pg4.evaluate("[...document.querySelectorAll('.menugrid [data-page]')].map(b=>b.dataset.page)")
        for pgname in pages:
            pg4.evaluate(f"QS.tab('{t}')"); pg4.evaluate(f"QS.acts.officeGo({{dataset:{{page:'{pgname}'}}}})"); pg4.wait_for_timeout(200); screens += 1
            if len(pg4.inner_text('body').strip()) < 20: bad.append(t + '/' + pgname)
    ok(f'E14 click-through of {screens} screens renders', not bad, bad)
    ok('E15 no JS errors (staff + screens)', not e4, e4)
    for sc in [(1280, 900), (390, 800)]:
        pass

    # ---------- F. RESET THIS DEVICE ----------
    pg5, e5 = fresh(b, {'width': 390, 'height': 800}, PHONE_UA)
    setup(pg5, 'Boss', '0761234567', 'Coffee2026!'); pg5.evaluate("QS.logout()")
    pg5.click('[data-act=resetDevice]'); pg5.fill('input[name=word]', 'nope'); pg5.click('#sheet button[type=submit]'); ok('F1 wrong word does not reset', 'Type RESET' in toast(pg5) and pg5.evaluate("QS.state.users.length") == 1)
    pg5.fill('input[name=word]', 'reset'); pg5.click('#sheet button[type=submit]'); pg5.wait_for_timeout(500)
    ok('F2 RESET wipes the device and returns to setup', pg5.evaluate("QS.state.users.length") == 0 and pg5.locator('form[data-form=setup]').count() == 1)
    ok('F3 phone layout: setup fits (no horizontal scroll)', pg5.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    ok('F4 no JS errors (reset)', not e5, e5)

    # ---------- G. SERVICE WORKER / OFFLINE ----------
    pg6, e6 = fresh(b, {'width': 1280, 'height': 900}); pg6.wait_for_timeout(1500)
    sw = pg6.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r)"); ok('G1 service worker registered', sw)
    pg6.context.set_offline(True); pg6.reload(); pg6.wait_for_timeout(800)
    ok('G2 app opens offline', pg6.locator('form[data-form=setup], .login').count() >= 1)
    b.close()

fails = [r for r in res if not r[1]]
print(f'\n{len(res)-len(fails)}/{len(res)} passed'); [print('FAILED:', f[0], f[2]) for f in fails]
