import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
const browser=await chromium.launch({executablePath:process.env.CHROME});
mkdirSync('screens',{recursive:true});
const issues=[];
try {
  for(const width of [320,390,360,430]){
    const p=await browser.newPage({viewport:{width,height:width===320?660:820},isMobile:true,hasTouch:true,locale:'ru-RU',serviceWorkers:'block',reducedMotion:width===360?'reduce':'no-preference'});
    p.setDefaultTimeout(5000);
    p.on('pageerror',err=>issues.push(String(err)));
    await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:8123/')?r.continue():r.abort());
    await p.clock.setFixedTime(new Date('2026-12-14T08:13:00Z'));
    await p.addInitScript(()=>{
      const date='2026-12-14',name='МеждународныеЭкономическиеОтношенияИВнешняяТорговля';
      localStorage.setItem('tavrimo-onboarding-v1','1');
      localStorage.setItem('tavrimo-mobile-releases-v2-android-auto','off');
      localStorage.setItem('tavrimo-planner-v17',JSON.stringify({version:17,settings:{displayName:name,habits:[{id:'h',name,start:date,dates:[]}]},
        tasks:[{id:'a',title:'Подготовиться к семинару по высшей математике',scheduledDate:date,scheduledStart:'14:30',duration:90},{id:'b',title:name,deadline:date,duration:120}],
        externalCalendars:[{id:'u',name:'Расписание',events:[{id:'l',date,start:'09:30',end:'11:00',subject:name,teacher:'Константинова Екатерина Александровна',room:'Аудитория 409, корпус 3'}]}]}));
    });
    await p.goto('http://127.0.0.1:8123/');
    await p.waitForTimeout(1700);
    const shot=async(name,sel)=>{
      if(sel) await p.locator(sel).first().click();
      await p.waitForTimeout(330);
      const problems=await p.evaluate(()=>{
        const errors=[],vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible';
        if(document.documentElement.scrollWidth>innerWidth+1)errors.push('viewport');
        for(const e of document.querySelectorAll('button,select,input,label,.sheet,dialog,.view.active, .calendar-slot, .task-main, .home-schedule-copy, .feature-card span, .sheet-header h2, .v15head strong, .inbox-row strong, .next-class-copy strong, .week-entry span')){
          if(!vis(e))continue;
          const r=e.getBoundingClientRect(),id=e.id||e.className||e.outerHTML.slice(0,40);
          if(r.width>0&&(r.left < -1 || r.right>innerWidth+1))errors.push(id+' crosses viewport');
          if(!e.matches('input,select') && e.clientWidth>0 && e.scrollWidth>e.clientWidth+2 && getComputedStyle(e).textOverflow!=='ellipsis')errors.push(id+' overflows '+(e.scrollWidth-e.clientWidth));
        }
        for(const row of document.querySelectorAll('.form-actions,.two-col,.home-schedule-row,.v15head,.agenda-mode,.calendar-actions,.feature-card,.task-row,.tabbar,.sheet-header,.inbox-row,.task-badges,.settings-group label,.date-stepper,.habitWeek')){
          const boxes=[...row.children].filter(e=>vis(e)&&!e.matches('input[type=file]')).map(e=>e.getBoundingClientRect());
          boxes.forEach((a,i)=>boxes.slice(i+1).forEach(b=>{if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)errors.push(row.className+' overlap');}));
        }
        return [...new Set(errors)];
      });
      if(problems.length)issues.push([width,name,problems]);
      if(width<=390)await p.screenshot({path:'screens/'+name+'-'+width+'.png',fullPage:!sel||sel.startsWith('.tab')});
      writeFileSync('screens/layout.json',JSON.stringify(issues));
    };
    const close=async sel=>{await p.click(sel);await p.waitForTimeout(280);};
    await shot('home');
    await shot('alerts','#bell');
    const sample=await p.textContent('#alertSample span');
    await p.selectOption('#alertTone','plain');
    assert.ok(sample.startsWith(await p.textContent('#alertSample span')) && sample!==await p.textContent('#alertSample span'));
    await p.selectOption('#alertTone','warm');
    assert.equal(sample,await p.textContent('#alertSample span'));
    await close('#campusDialog form button');
    assert.equal(await p.locator('.home-schedule-add').first().textContent(),'+');
    await p.evaluate(()=>{
      document.querySelector('#dayRail [data-date="2026-12-15"]').click();
      document.querySelector('.tab[data-view=calendar]').click();
    });
    assert.equal(await p.locator('#weekStrip .active').getAttribute('data-day'),'2026-12-15');
    await p.evaluate(()=>{
      document.querySelector('#weekStrip [data-day="2026-12-14"]').click();
      document.querySelector('.tab[data-view=today]').click();
    });
    assert.equal(await p.locator('#dayRail [aria-pressed=true]').getAttribute('data-date'),'2026-12-14');
    await shot('event','.home-schedule-main');await close('#closeUniversityEvent');
    await shot('linked','.home-schedule-add');
    await p.locator('#taskLinkedClassContext').scrollIntoViewIfNeeded();
    await shot('linkedDetail');
    assert.ok(await p.evaluate(()=>{
      const sheet=document.querySelector('#taskSheetBackdrop .sheet');
      return document.querySelector('#taskLinkedClassText').clientHeight>0 && sheet.scrollWidth===sheet.clientWidth;
    }));
    await close('#cancelTask');
    await shot('week','.tab[data-view=calendar]');
    await shot('sunday','#weekStrip [data-day="2026-12-20"]');
    assert.ok(await p.evaluate(()=>Array.from(document.querySelectorAll('#weekStrip .load-mini')).every(bar=>{
      const a=bar.getBoundingClientRect(),b=bar.parentElement.getBoundingClientRect();
      return a.left>=b.left+5 && a.right<=b.right-5;
    })));
    await p.click('#weekStrip [data-day="2026-12-14"]');
    await shot('list','#showWholeWeek');
    await shot('move','#showPlanner');
    await shot('library','.tab[data-view=tasks]');
    assert.ok(await p.evaluate(()=>{
      const task=document.querySelector('#allTaskList .task-main');
      for(const view of ['today','tasks','more','calendar','tasks'])
        document.querySelector('.tab[data-view='+view+']').click();
      return task && task===document.querySelector('#allTaskList .task-main') &&
        document.querySelectorAll('.view.active').length===1 && task.getClientRects().length>0;
    }), 'Rapid navigation must preserve the task list');
    await p.fill('#taskSearch','несуществующая задача');
    await p.waitForSelector('#allTaskList .empty-card');
    await shot('empty');
    assert.ok(await p.evaluate(()=>parseFloat(getComputedStyle(document.querySelector('#allTaskList .empty-card')).paddingLeft)>=16));
    await p.fill('#taskSearch','');
    await p.waitForSelector('#allTaskList .task-main');
    await shot('filters','#filterButton');
    await p.click('#filterButton');
    await shot('edit','#allTaskList .task-main');
    await p.fill('#taskTitle','Ы'.repeat(120));
    await p.setViewportSize({width,height:360});
    await shot('keyboard','#taskNote');
    assert.ok(await p.evaluate(()=>{
      const sheet=document.querySelector('#taskSheetBackdrop .sheet');
      sheet.scrollLeft=150;
      return sheet.scrollLeft===0 && sheet.scrollHeight>sheet.clientHeight &&
        getComputedStyle(sheet).touchAction==='pan-y' && visualViewport.scale===1 &&
        parseFloat(getComputedStyle(document.querySelector('#taskTitle')).fontSize)>=16;
    }));
    await p.setViewportSize({width,height:width===320?660:820});
    await p.evaluate(()=>document.querySelector('#saveTaskBtn').scrollIntoView({block:'end'}));
    await shot('actions','#taskNote');
    await close('#cancelTask');
    await shot('more','.tab[data-view=more]');
    await shot('habits','#moreHabits');await close('#closeHabits');
    await shot('stats','#moreStats');await close('#closeInsightsSheet');
    await shot('timer','#moreFocus');await close('#closeFocusSheet');
    await shot('settings','#moreSettings');await close('#closeSettingsSheet');
    await shot('profile','#moreProfile');
    await p.close();
  }
  console.log(JSON.stringify(issues));
  assert.deepEqual(issues,[]);
}finally{await browser.close();}
