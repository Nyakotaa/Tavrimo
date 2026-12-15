import {webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
mkdirSync('screens',{recursive:true});
const browser=await webkit.launch();
try {
  for(const width of [375,393]){
    const page=await browser.newPage({...devices['iPhone 13'],viewport:{width,height:852},deviceScaleFactor:1,locale:'en-US',serviceWorkers:'block'});
    page.setDefaultTimeout(7500);
    await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:8123/')?r.continue():r.abort());
    await page.clock.setFixedTime(new Date('2026-12-16T08:13:00Z'));
    await page.addInitScript(()=>{
      localStorage.setItem('tavrimo-onboarding-v1','1');
      localStorage.setItem('tavrimo-mobile-releases-v2-android-auto','off');
      localStorage.setItem('tavrimo-planner-v17',JSON.stringify({version:17,settings:{},tasks:[],
        externalCalendars:[{id:'u',name:'Расписание',events:[{id:'l',date:'2026-12-16',start:'08:30',end:'10:00',subject:'Экономическая теория',room:'401 · 4 корпус'}]}]}));
    });
    try {
      await page.goto('http://127.0.0.1:8123/');
      await page.waitForTimeout(1700);
      const shot=async name=>{
        await page.waitForTimeout(400);
        await page.screenshot({path:'screens/'+name+'-'+width+'.png'});
      };
      await page.tap('.home-schedule-add');
      await page.tap('#taskTitle');
      await shot('linked');
      await page.locator('#taskLinkedClassText').scrollIntoViewIfNeeded();
      await shot('details');
      for(const height of [420,852]){
        await page.setViewportSize({width,height});
        await page.tap('#taskNote');
        await shot('note'+height);
        assert.ok(await page.evaluate(()=>{
          const sheet=document.querySelector('#taskSheetBackdrop .sheet');
          sheet.scrollLeft=130;
          return sheet.scrollLeft===0 && sheet.scrollWidth<=sheet.clientWidth && visualViewport.scale===1 &&
            document.querySelector('#taskLinkedClassText').clientHeight>0 &&
            sheet.getBoundingClientRect().width<=innerWidth;
        }));
      }
      await page.tap('#cancelTask');
      await page.waitForTimeout(350);
      await page.tap('.tab[data-view=tasks]');
      await shot('empty');
      await page.tap('.tab[data-view=calendar]');
      await page.tap('#weekStrip [data-day="2026-12-20"]');
      await shot('week');
    }finally{
      await page.screenshot({path:'screens/end-'+width+'.png'});
      await page.close();
    }
  }
}finally{await browser.close();}
