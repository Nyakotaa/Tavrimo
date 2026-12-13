import {gzipSync,gunzipSync,strToU8,strFromU8} from 'fflate';

export function encode(plan) {
  const raw=strToU8(JSON.stringify(plan));
  if(raw.length>16000000) throw Error('size');
  return gzipSync(raw,{level:3,mtime:0});
}
export function decode(bytes) {
  const length=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(bytes.length-4,true);
  if(length>16000000) throw Error('size');
  const raw=gunzipSync(bytes,{out:new Uint8Array(length)});
  if(raw.length!==length) throw Error('size');
  return JSON.parse(strFromU8(raw));
}
export const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Only changes relative to the last acknowledged plan participate in a merge.
// A missing item is a deletion, except for a device that has never seen it.
export function merge(base,local,remote,choice) {
  if(equal(local,base)) return {plan:remote,conflicts:[]};
  if(equal(remote,base)||equal(local,remote)) return {plan:local,conflicts:[]};
  const conflicts=[];
  function pick(b,l,r,label) {
    if(equal(l,b)) return r;
    if(equal(r,b)||equal(l,r)) return l;
    conflicts.push(label);
    return choice==='local'?l:r;
  }
  function rows(b,l,r,key,resolve) {
    const index=items=>new Map(items.map(item=>[key(item),item]));
    const [before,left,right]=[b,l,r].map(index);
    return [...new Set([...right.keys(),...left.keys()])]
      .map(k=>resolve(before.get(k),left.get(k),right.get(k))).filter(Boolean);
  }
  const task=(b,l,r)=>{
    const label=(l||r).title;
    if(!b||!l||!r) return pick(b,l,r,label);
    const result={};
    // Keep dates and times together when resolving edits.
    for(const keys of [['scheduledDate','scheduledStart','locked'],['done','completedAt'],
      ['deadline','deadlineTime'],...Object.keys(l).filter(k=>!['scheduledDate','scheduledStart','locked','done','completedAt','deadline','deadlineTime'].includes(k)).map(k=>[k])]){
      const group=x=>Object.fromEntries(keys.map(k=>[k,x[k]]));
      Object.assign(result,pick(group(b),group(l),group(r),label));
    }
    return result;
  };
  const calendar=(b,l,r)=>{
    if(l?.campus && r?.campus && l.campus.id===r.campus.id){
      const newer=l.campus.at>r.campus.at?l:r;
      const older=newer===l?r:l;
      const known={...older.campus.known};
      const useNew=new Set();
      for(const [date,checked] of Object.entries(newer.campus.known)){
        if(!known[date] || Date.parse(checked)>=Date.parse(known[date])) {
          known[date]=checked; useNew.add(date);
        }
      }
      return {...newer,campus:{...newer.campus,known},events:[
        ...newer.events.filter(e=>useNew.has(e.date)),...older.events.filter(e=>!useNew.has(e.date))
      ]};
    }
    return pick(b,l,r,(l||r).name);
  };
  const sessions=rows(base.focus.sessions,local.focus.sessions,remote.focus.sessions,
    s=>s.completedAt,(b,l,r)=>pick(b,l,r,'Фокус')).sort((a,b)=>a.completedAt.localeCompare(b.completedAt)).slice(-500);
  // Older clients preserve unknown settings, including the habit list.
  const settings=Object.fromEntries(Object.keys(local.settings).filter(k=>k!=='habits')
    .map(k=>[k,pick(base.settings[k],local.settings[k],remote.settings[k],'Настройки')]));
  if(local.settings.habits || remote.settings.habits || base.settings.habits){
    settings.habits=rows(base.settings.habits||[],local.settings.habits||[],remote.settings.habits||[],h=>h.id,(b,l,r)=>{
      const label=(l||r).name;
      if(!b||!l||!r)return pick(b,l,r,label);
      const dates=[b,l,r].map(h=>new Set(h.dates));
      return {...b,name:pick(b.name,l.name,r.name,label),
        dates:[...new Set([...l.dates,...r.dates])].filter(day=>
          pick(...dates.map(set=>set.has(day)),label)).sort()};
    });
  }
  const plan={...remote,
    tasks:rows(base.tasks,local.tasks,remote.tasks,t=>t.id,task),
    externalCalendars:rows(base.externalCalendars,local.externalCalendars,remote.externalCalendars,c=>c.id,calendar),
    focus:{sessions,totalMinutes:sessions.reduce((sum,s)=>sum+s.minutes,0)},
    settings,
    profile:pick(base.profile,local.profile,remote.profile,'Аватар'),
    university:pick(base.university,local.university,remote.university,'Расписание'),
    reminder:pick(base.reminder,local.reminder,remote.reminder,'Напоминания')
  };
  if(plan.externalCalendars.length>20 || plan.tasks.length>10000) throw Error('size');
  return {plan,conflicts:[...new Set(conflicts)]};
}
