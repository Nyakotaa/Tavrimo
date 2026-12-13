"""Run against the loopback Firebase emulators and the Tavrimo test server."""
from playwright.sync_api import sync_playwright
import json, os, urllib.request, time
from urllib.parse import urlencode

url='http://127.0.0.1:3000/'
auth='http://127.0.0.1:9099/'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def request(path,body=None):
    req=urllib.request.Request(auth+path,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json'})
    return json.load(opener.open(req,timeout=8))

email='tester'+str(time.time_ns())+'@example.com'
password='Only-Emulator-123'
def code(kind):
    for _ in range(50):
        codes=request('emulator/v1/projects/demo-tavrimo/oobCodes')['oobCodes']
        for item in codes:
            if item['email']==email and item['requestType']==kind:
                return item['oobCode']
        time.sleep(.1)
    raise RuntimeError(kind)
def wait(p,js):
    try:p.wait_for_function(js,timeout=14000)
    except Exception:
        print('Failure',js,p.text_content('#accountStatus'),p.text_content('#profileNamePreview'))
        raise
def account(p):
    p.click('.tab[data-view="more"]')
    p.click('#moreProfile')
def sync(p):
    wait(p,"document.querySelector('#accountStatus').textContent.includes('Синхронизировано')")
def device(browser):
    context=browser.new_context(viewport={'width':390,'height':844},service_workers='block')
    p=context.new_page()
    p.set_default_timeout(10000)
    p.on('pageerror',lambda e: print('page error',e))
    p.on('console',lambda msg:print('console',msg.text[:160]) if msg.type=='error' and 'INTERNET_DISCONNECTED' not in msg.text else None)
    p.add_init_script("localStorage.setItem('tavrimo-onboarding-v1','1')")
    p.goto(url)
    account(p)
    return p
def login(p):
    p.fill('#accountEmail',email)
    p.fill('#accountPassword',password)
    p.click('#accountSubmit')
def name(p,value):
    p.fill('#profileNameInput',value)
    p.click('#profileSaveBtn')
def task(p,value):
    p.click('#tabAdd')
    p.fill('#taskTitle',value)
    p.click('#saveTaskBtn')
    p.wait_for_timeout(350)
def check_rules():
    from urllib.error import HTTPError
    endpoint='http://127.0.0.1:8080/v1/projects/demo-tavrimo/databases/(default)/documents/plans/'
    def credentials(address,signup=False):
        method='signUp' if signup else 'signInWithPassword'
        return request('identitytoolkit.googleapis.com/v1/accounts:'+method+'?key=demo-api-key',
            {'email':address,'password':password,'returnSecureToken':True})
    def read(path,token):
        headers={'Authorization':'Bearer '+token} if token else {}
        try:return opener.open(urllib.request.Request(endpoint+path,headers=headers),timeout=10).status
        except HTTPError as e:return e.code
    owner=credentials(email)
    second=credentials('second-'+email,True)
    assert read(second['localId'],second['idToken'])==403
    request('identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-api-key',{'idToken':second['idToken'],'requestType':'VERIFY_EMAIL'})
    codes=request('emulator/v1/projects/demo-tavrimo/oobCodes')['oobCodes']
    verify=next(c['oobCode'] for c in codes if c['email']=='second-'+email)
    request('identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key',{'oobCode':verify})
    other=credentials('second-'+email)
    for path in [owner['localId'],owner['localId']+'/chunks/0']:
        assert read(path,owner['idToken'])==200
        assert read(path,other['idToken'])==403
        assert read(path,None)==403
    print('rules: owner only, verified email required')

def main():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
        a=device(browser)
        name(a,'Guest')
        a.click('#accountToggle')
        login(a)
        a.wait_for_selector('#checkEmail')
        request('identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key',{'oobCode':code('VERIFY_EMAIL')})
        a.click('#checkEmail')
        sync(a)
        assert a.input_value('#profileNameInput')==''
        a.once('dialog',lambda d:d.accept())
        a.click('#bringGuest')
        sync(a)
        print('verified, guest imported')
        b=device(browser)
        login(b)
        sync(b)
        assert b.input_value('#profileNameInput')=='Guest'
        a.click('.tab[data-view="more"]')
        a.click('#moreSettings')
        a.select_option('#appearanceInput','mint')
        a.uncheck('#landscapeInput')
        a.click('#settingsForm button[type=submit]')
        wait(b,"document.documentElement.dataset.accent==='mint' && document.documentElement.dataset.landscape==='off'")
        a.click('#moreHabits')
        a.fill('#habitName','Читать')
        a.click('#habitSave')
        a.click('#closeHabits')
        wait(b,"document.querySelector('#habitChecks').textContent.includes('Читать')")
        b.click('.tab[data-view="today"]')
        b.click('#habitChecks button')
        wait(a,"document.querySelector('#habitChecks button').getAttribute('aria-pressed')==='true'")
        account(b)
        print('habit synced both ways')
        account(a)
        print('appearance on two devices')
        name(a,'Daniel')
        wait(b,"document.querySelector('#profileNameInput').value==='Daniel'")
        print('two devices')
        check_rules()
        b.context.set_offline(True)
        task(b,'Offline task')
        task(a,'Online task')
        a.wait_for_timeout(1400)
        b.context.set_offline(False)
        for p in (a,b):
            wait(p,"['Offline task','Online task'].every(t=>document.querySelector('#todayInbox').textContent.includes(t))")
        print('offline merge')
        sync(b)
        b.context.set_offline(True)
        name(b,'Local')
        name(a,'Remote')
        sync(a)
        b.context.set_offline(False)
        b.wait_for_selector('#choose-local',timeout=20000)
        b.click('#choose-local')
        sync(b)
        wait(a,"document.querySelector('#profileNameInput').value==='Local'")
        print('simultaneous name conflict resolved')
        a.click('#accountLogout')
        a.wait_for_selector('#accountEmail')
        assert a.input_value('#profileNameInput')=='Guest'
        assert a.evaluate("document.documentElement.dataset.accent")== 'apricot'
        assert 'Online task' not in a.text_content('#todayInbox')
        a.fill('#accountEmail',email)
        a.click('#accountReset')
        assert code('PASSWORD_RESET')
        print('logout, password reset')
        b.reload()
        account(b)
        sync(b)
        assert b.input_value('#profileNameInput')=='Local'
        print('session restored')
        b.click('#openPassword')
        b.fill('#currentPass',password)
        b.fill('#newPass',password+'-changed')
        b.click('#passwordChange button')
        wait(b,"document.querySelector('#passwordChange').hidden")
        b.click('#accountLogout')
        b.fill('#accountEmail',email)
        b.fill('#accountPassword',password+'-changed')
        b.click('#accountSubmit')
        sync(b)
        print('reauth, password change and new login')
        browser.close()
if __name__=='__main__': main()
