import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const browser=await chromium.launch({executablePath:process.env.CHROME});
try{
  mkdirSync('screens',{recursive:true});
  for(const width of [390,320]){
    const p=await browser.newPage({viewport:{width,height:width===390?844:680},locale:'ru-RU',isMobile:true,hasTouch:true,serviceWorkers:'block'});
    p.setDefaultTimeout(7000);
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    p.on('console',m=>{if(m.type()==='error')console.log(m.text());});
    await p.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:8123/')?route.continue():route.abort());
    await p.addInitScript(()=>{localStorage.setItem('tavrimo-onboarding-v1','1');localStorage.setItem('tavrimo-mobile-releases-v2-android-auto','off');});
    await p.goto('http://127.0.0.1:8123/');
    const screen=async name=>{
      await p.waitForTimeout(460);
      await p.screenshot({path:'screens/'+name+width+'.png'});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name);
    };
    const tab=async view=>{await p.click('.tab[data-view='+view+']');await p.waitForTimeout(450);};
    try {
      await tab('tasks');
      await p.fill('#captureTitle','Подготовить отчёт');
      await p.click('#captureTask button');
      await p.waitForSelector('#allTaskList .task-row');await p.fill('#taskSearch','отчет');
      assert.equal(await p.locator('#allTaskList .task-row').count(),1);
      await screen('tasks');
      await tab('today');await screen('today');
      await p.click('#dockToggle');await p.waitForTimeout(300);
      assert.equal(await p.textContent('#dockToggle'),'Пауза');
      await p.click('#dockToggle');
      assert.equal(await p.textContent('#dockToggle'),'Продолжить');
      await tab('more');await p.click('#moreUpdates');await screen('updates');
      assert.deepEqual(errors,[]);
    }finally{await p.screenshot({path:'screens/end'+width+'.png'});}
  }
}finally{await browser.close();}
