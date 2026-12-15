import {Capacitor,registerPlugin} from '@capacitor/core';
import {LocalNotifications as notifications} from '@capacitor/local-notifications';

window.TAVRIMO_CONFIG={campusBase:CAMPUS_BASE};
if(Capacitor.isNativePlatform())document.querySelector('meta[name="viewport"]')?.setAttribute("content","width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");
if (Capacitor.isNativePlatform()) {
  let queue=Promise.resolve();
  window.nativeAlerts={
    async allow(){ return (await notifications.requestPermissions()).display==='granted'; },
    replace(list){
      // Serialize edits and sync bursts so an older job cannot overwrite newer reminders.
      queue=queue.catch(()=>{}).then(async ()=>{
        const {notifications:pending}=await notifications.getPending();
        const ours=pending.filter(n=>n.id>=81000 && n.id<81060);
        if (ours.length) await notifications.cancel({notifications:ours});
        if (!list.length) return;
        if ((await notifications.checkPermissions()).display!=='granted') throw new Error('Permission denied');
        const jobs=list.filter(n=>n.at>Date.now()).slice(0,60).map((n,i)=>({
          id:81000+i,title:n.title,body:n.body,foreground:true,isExactNotification:false,
          schedule:{at:new Date(n.at)}
        }));
        if (jobs.length) await notifications.schedule({notifications:jobs});
      });
      return queue;
    }
  };
}

if (Capacitor.getPlatform()==='android') {
  const widgets=registerPlugin('PlannerWidgets');
  window.scheduleBackground=id=>widgets.background({id});
  let last='';
  window.updateWidgets=(rows,force=false,group='')=>{
    const items=JSON.stringify(rows);
    if(!force && last===group+items) return;
    last=group+items;
    widgets.publish({items,group}).catch(()=>{last='';});
  };
}

window.tavrimoPlatform=Capacitor.getPlatform();
if (window.tavrimoPlatform==='ios') {
  const ios=registerPlugin('PlannerIOS');
  window.scheduleBackground=id=>ios.background({id});
  window.exportPlan=json=>ios.backup({json});
}
