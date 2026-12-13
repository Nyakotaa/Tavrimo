"""Run against the loopback Tavrimo server, with CHROME_BIN set."""
from playwright.sync_api import sync_playwright
import datetime,os

with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
 p=b.new_page(viewport=dict(width=390,height=844),timezone_id='Europe/Moscow',service_workers='block',has_touch=True)
 errors=[]
 p.on('pageerror',lambda e: errors.append(str(e)))
 p.set_default_timeout(5000)
 p.add_init_script("localStorage.setItem('tavrimo-onboarding-v1','1')")
 p.goto('http://127.0.0.1:3000/')
 p.wait_for_timeout(1450)
 day=p.evaluate("document.querySelector('#dayRail [aria-pressed=true]').dataset.date")
 tomorrow=str(datetime.date.fromisoformat(day)+datetime.timedelta(days=1))
 plan=dict(settings=dict(weekends=True),tasks=[dict(id='t',title='Прочитать статью',duration=45),dict(id='d',title='Сдать отчёт',done=True,completedAt=day+'T09:00:00+03:00',duration=30)],focus=dict(sessions=[dict(date=day,minutes=25)]))
 p.evaluate("d=>localStorage.setItem('tavrimo-planner-v17',JSON.stringify(d))",plan)
 p.reload()
 p.wait_for_timeout(1300)
 def tab(name):
  p.click('.tab[data-view='+name+']')
  p.wait_for_timeout(400)
 def snap(name):
  if os.getenv('SNAPS'):p.screenshot(path='/tmp/'+name+'15.png')
 tab('more')
 snap('more')
 p.click('#moreHabits')
 p.fill('#habitName','Читать 20 минут')
 p.click('#habitSave')
 p.click('#habitRows button[data-mark="'+day+'"]')
 snap('habit')
 p.click('#closeHabits')
 tab('today')
 assert p.locator('#habitChecks button').get_attribute('aria-pressed')=='true'
 snap('today')
 p.click('#dailyPulse')
 p.click('[data-range="30"]')
 assert p.locator('#barChart button').count()==30
 assert p.locator('#insightStats b').all_text_contents()==['1','25м','1'],p.locator('#insightStats b').all_text_contents()
 snap('stats')
 p.click('#closeInsightsSheet')
 tab('tasks')
 snap('tasks')
 p.click('[data-plan-task]')
 p.wait_for_timeout(450)
 p.click('#showPlanner')
 if not p.locator('[data-move-date="'+tomorrow+'"]').count():p.click('#calendarNextWeek')
 p.click('[data-move-date="'+tomorrow+'"]')
 p.wait_for_timeout(350)
 snap('move')
 src=p.locator('#dragCard').bounding_box()
 dst=p.locator('[data-slot="10:00"]').bounding_box()
 assert src and dst
 touch=p.context.new_cdp_session(p)
 def send(phase,x=0,y=0):
  touch.send('Input.dispatchTouchEvent',dict(type='touch'+phase,touchPoints=[] if phase=='End' else [dict(x=x,y=y)]))
 send('Start',src['x']+30,src['y']+20)
 send('Move',dst['x']+24,dst['y']+20)
 send('End')
 p.wait_for_timeout(350)
 def saved():return p.evaluate("JSON.parse(localStorage.getItem('tavrimo-planner-v17')).tasks[0].scheduledStart")
 assert saved()=='10:00',(saved(),errors)
 p.locator('[data-slot="13:00"]').dispatch_event('click')
 assert saved()=='10:00'
 p.click('[data-slot="15:00"]')
 assert saved()=='15:00'
 p.click('#showOneDay')
 assert p.locator('#calendarLoadValue .work').count()==1
 assert p.locator('#calendarLoadValue .reserve').count()==1
 assert p.locator('#calendarLoadValue .timeAxis span').evaluate_all('xs=>new Set(xs.map(x=>x.offsetTop)).size')==1
 p.click('#showWholeWeek')
 assert p.locator('.week-heading').count()==7
 assert p.locator('.week-heading progress').count()==1
 tab('today')
 assert p.locator('#dailyPulse .work').count()==1
 assert p.locator('#nextClassCard').is_hidden()
 p.click('#tabAdd')
 p.wait_for_timeout(400)
 assert p.locator('#taskScheduleDate').bounding_box()['y']==p.locator('#taskScheduleTime').bounding_box()['y']
 p.click('#cancelTask')
 for w in [320,390,768,1280]:
  p.set_viewport_size(dict(width=w,height=810))
  for v in ['today','tasks','more','calendar']:
   tab(v)
   assert p.evaluate('document.documentElement.scrollWidth')<=w,(w,v)
 assert not errors,errors
 print('Habits, reports, touch drag, blocked slot, tap and viewport checks passed.')
