// One formatter for the lock screen, browser and preview. Stable across rescheduling.
function reminderCopy(a, tone, time) {
  const focus=a.kind==='focus', due=a.kind==='due', event=a.kind==='event';
  const title=focus?'Фокус завершён':a.title;
  const detail=focus?'Время для перерыва':time(a.at)+' · '+a.body;
  if(tone==='plain')return {title,body:detail};
  const phrases=focus?[
    'Можно выдохнуть. Как насчёт воды и пары шагов?',
    'Плечи вниз, взгляд в окно. Пять минут для себя?',
    'Режим «ещё минутку» отменяется. Пора размяться!'
  ]:due?[
    'Финишная прямая! Проверим, всё ли на месте?',
    'Последний штрих — и можно вычёркивать.',
    'Дедлайн уже у двери. Что осталось доделать?'
  ]:event?[
    'Самое время сверить маршрут.',
    'Пора переключиться. Всё нужное под рукой?',
    'Я слежу за временем. С тебя — появиться вовремя.'
  ]:[
    'Пять минут на старт? Дальше решишь.',
    'Давай с самого лёгкого. Какой первый шаг?',
    'У этой задачи есть шанс стать галочкой сегодня.'
  ];
  let seed=Math.floor(a.at/60000);
  for(const ch of String(a.id||title))seed=(seed*31+ch.codePointAt(0))>>>0;
  const line=phrases[seed%phrases.length];
  return {title,body:focus?line:detail+'\n'+line};
}

/* Network access is opt-in. The planner owns the data and commits one week at a time. */
window.startCampus = function (planner) {
  const el = id => document.getElementById(id);
  const dialog = el('campusDialog');
  const status = text => { el('campusStatus').textContent = text; };
  const time = stamp => new Date(stamp).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const api = async (path, params={}) => {
    const url = new URL(path,new URL(window.TAVRIMO_CONFIG.campusBase,location.href));
    url.search = new URLSearchParams(params);
    const res = await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(55000)});
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (!(data.items || data.days)) throw new Error('Invalid response');
    return data;
  };
  let universities = [], selected, timer, queryId=0, generation=0, syncing=false;
  const current = planner.current;
  const groupName = group => group.name.split(' / ')[0];
  const fold = text => text.toLowerCase().replace(/ё/g,'е').trim();
  function choices(id, items, label, select) {
    el(id).replaceChildren(...items.map(item=>{
      const button = document.createElement('button');
      button.type='button';
      button.textContent=label(item);
      button.onclick=()=>select(item);
      return button;
    }));
  }
  function showUniversities() {
    const q = fold(el('uniQuery').value);
    const matches = universities.filter(u=>fold([u.short,u.name,u.city,...(u.aliases||[])].join(' ')).includes(q));
    matches.sort((a,b)=>Number(b.id==='rea')-Number(a.id==='rea'));
    choices('uniResults',matches.slice(0,20),u=>u.short+' · '+u.city,u=>{
      selected=u;
      el('uniQuery').value=u.short;
      el('uniResults').replaceChildren();
      el('groupQuery').disabled=false;
      el('groupQuery').focus();
      status('Введи хотя бы два символа номера группы.');
    });
    status(matches.length ? '' : 'Вуз не найден');
  }
  el('uniQuery').oninput=()=>{
    queryId++;
    selected=null;
    el('groupQuery').value='';
    el('groupQuery').disabled=true;
    el('groupResults').replaceChildren();
    showUniversities();
  };
  el('groupQuery').oninput=()=>{
    const q=el('groupQuery').value.trim(), mine=++queryId;
    clearTimeout(timer);
    el('groupResults').replaceChildren();
    if (q.length<2) return status('Введи хотя бы два символа.');
    status('Ищем группы…');
    timer=setTimeout(async ()=>{
      try {
        const {items}=await api('groups',{uni:selected.id,q});
        if (mine!==queryId) return;
        choices('groupResults',items,g=>g.name,g=>{
          if (current() && current().id!==g.id && !confirm('Заменить расписание группы? Личные задачи останутся.')) return;
          sync({...g,uni:selected.id,short:selected.short,q},true);
        });
        status(items.length?'Выбери группу, чтобы подключить расписание.':'Нет совпадений. Уточни номер группы.');
      } catch { if (mine===queryId) status('Поиск недоступен. Повтори запрос позже.'); }
    },420);
  };
  const background=window.scheduleBackground;
  const backgroundKey='tavrimo-background-group';
  let activeGroup, request=0;
  // Firebase restores the account asynchronously after the initial guest render.
  let restoring=!!background;
  if(background)setTimeout(()=>{restoring=false;configureBackground();},8000);
  async function configureBackground(refresh=false) {
    if(!background) return;
    const c=current();
    const id=c && c.id===localStorage.getItem(backgroundKey)?c.id:'';
    el('backgroundPanel').hidden=!c;
    el('backgroundSchedule').checked=!!id;
    if(!id && activeGroup===undefined && restoring && !refresh)return;
    if(id===activeGroup && !refresh)return;
    const ticket=++request;
    activeGroup=id;
    const info=el('backgroundInfo');
    info.textContent=window.tavrimoPlatform==='ios'?'Время фоновой проверки выбирает iOS.':id?'Две недели · примерно раз в час при наличии сети.':'Android обновит расписание на две недели в фоне.';
    try{
      const result=await background(id);
      if(!id || ticket!==request || current()?.id!==id) return;
      if(result.allowed===false) info.textContent='Разреши фоновое обновление в настройках iPhone.';
      else if(result.at) info.textContent='Последняя фоновая загрузка · '+time(result.at);
      if(syncing || document.hidden)return;
      for(const week of JSON.parse(result.weeks||'[]')){
        const group=current();
        if(group?.id!==id || !week.days?.length || week.stale)continue;
        const stamp=Date.parse(week.checked)||week.fetched;
        const days=week.days.filter(d=>d.known && stamp>(Date.parse(group.known[d.date])||0));
        if(days.length)planner.apply(group,{...week,days,fetched:Math.max(group.at||0,week.fetched)});
      }
    }catch{
      if(ticket===request){ activeGroup=undefined;info.textContent='Не удалось обновить фоновую загрузку. Попробуй ещё раз.'; }
    }
  }
  el('backgroundSchedule').onchange=()=>{
    if(el('backgroundSchedule').checked && current())localStorage.setItem(backgroundKey,current().id);
    else localStorage.removeItem(backgroundKey);
    configureBackground(true);
  };
  function render() {
    configureBackground();
    const c=current();
    el('connected').hidden=!c;
    el('campusName').textContent=c?groupName(c):'Расписание вуза';
    el('campusHint').textContent=c ? c.short+' · '+(c.warning || 'обновлено '+time(c.at)) : 'Выбрать вуз и группу';
    if (c) {
      el('connectedName').textContent=c.short+' · '+groupName(c);
      const keys=Object.keys(c.known).sort();
      el('coverage').textContent=(keys.length?keys.length+' дн. с данными · '+keys[0]+' — '+keys.at(-1):'Нет опубликованных дней')+
        ' · Проверка '+time(c.at)+(c.warning?' · '+c.warning:'');
    }
    el('reloadWeek').disabled=syncing;
  }
  async function sync(group=current(),full=false) {
    if (!group || (syncing&&!full)) return;
    const run=++generation;
    syncing=true;
    render();
    let failures=0, received=0, stale=false;
    const offsets=full?[0,1,-1,2,3,4,5,6,7,8]:[0,1];
    try {
      for (const offset of offsets) {
        if (generation!==run) return;
        status('Загрузка недель · '+(received+failures+1)+' из '+offsets.length);
        let week;
        try {
          week=await api('week',{id:group.id,offset});
        } catch (error) {
          if (error.message==='404' && !received) {
            // Recover the directory entry after an ephemeral host restart.
            const result=await api('groups',{uni:group.uni,q:group.q});
            if(run!==generation)return;
            if (!result.items.some(g=>g.id===group.id)) throw error;
            week=await api('week',{id:group.id,offset});
          } else {
            if (++failures>=2 && !received) break;
            continue;
          }
        }
        if (run!==generation) return;
        stale ||= !!week.stale;
        planner.apply(group,week);
        received++;
        render();
        if (received===1 && selected?.id===group.uni && el('groupQuery').value.trim()===group.q) {
          el('groupResults').replaceChildren();
          el('groupQuery').value=groupName(group);
        }
      }
      if (run!==generation) return;
      if (!received) throw new Error('unavailable');
      const warning=failures?'Часть недель недоступна':stale?'Сохранённая копия':'';
      planner.warn(warning,full);
      status(warning || 'Расписание обновлено. Недель проверено — '+received+'.');
    } catch (error) {
      if (run!==generation) return;
      if (current()?.id===group.id) planner.warn('Нет обновлений · проверь сеть');
      status(error.message==='quota'?'Не хватает места для расписания.':'Не удалось обновить расписание. Сохранённые дни доступны без сети.');
    } finally {
      if (run===generation) { syncing=false; render(); }
    }
  }
  el('reloadWeek').onclick=()=>sync(current(),true);
  el('unlink').onclick=()=>{
    if (!confirm('Удалить расписание этой группы и отключить обновления?')) return;
    generation++; syncing=false;
    if(current()?.id===localStorage.getItem(backgroundKey))localStorage.removeItem(backgroundKey);
    planner.remove();
    render(); status('Обновления отключены.');
  };
  function open(alerts) {
    el('campusPanel').hidden=alerts;
    el('alertPanel').hidden=!alerts;
    dialog.showModal();
  }
  el('campusOpen').onclick=async ()=>{
    open(false); render(); configureBackground(true);
    if (universities.length) return;
    status('Загружаем список вузов…');
    try { universities=(await api('universities')).items; showUniversities(); }
    catch { status('Список вузов недоступен. Проверь подключение и открой окно снова.'); }
  };
  dialog.onclick=e=>{if(e.target===dialog && e.clientY<dialog.getBoundingClientRect().top) dialog.close();};
  el('todayIcsInput').addEventListener('change',()=>dialog.close());
  function resume() {
    const c=current();
    if (!c || syncing || !navigator.onLine || document.hidden) return;
    const full=!c.full || Date.now()-c.full>(c.partial?3600000:6*3600000);
    if (Date.now()-(c.attempt || c.at)>=900000) sync(c,full);
  }
  addEventListener('online',resume);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) configureBackground(true).finally(resume);});
  setInterval(resume,60000);
  render(); resume();

  const native=window.nativeAlerts;
  const filters=Array.from(document.querySelectorAll('#alertTypes input'));
  const tone=el('alertTone'), toneKey='tavrimo-reminder-tone';
  tone.value=localStorage.getItem(toneKey)==='plain'?'plain':'warm';
  const copy=a=>reminderCopy(a,tone.value,time);
  tone.onchange=()=>{
    localStorage.setItem(toneKey,tone.value);
    showPrefs();
    schedule();
  };
  const typesKey='tavrimo-alert-types';
  const saved=localStorage.getItem(typesKey);
  const enabled=kind=>filters.some(f=>f.value===kind && f.checked);
  for(const f of filters) {
    f.checked=saved===null || saved.split(',').includes(f.value);
    f.onchange=()=>{
      localStorage.setItem(typesKey,filters.filter(x=>x.checked).map(x=>x.value).join(','));
      showPrefs();check();
    };
  }
  function reminders(){
    const distinct=new Map();
    for(const a of planner.alerts()){
      if(!enabled(a.kind))continue;
      const key=JSON.stringify([a.kind,a.at,a.title]);
      const old=distinct.get(key);
      if(!old)distinct.set(key,{...a});
      else if(old.body!==a.body)old.body+=' / '+a.body;
    }
    return [...distinct.values()];
  }
  let alarmTimer;
  function schedule() {
    if (!native) return;
    clearTimeout(alarmTimer);
    alarmTimer=setTimeout(()=>{
      const jobs=lead?reminders().map(a=>({...a,...copy(a),at:a.at-lead*60000})):[];
      if (lead && enabled("focus") && planner.focus()) jobs.push({...copy({kind:'focus',at:planner.focus()}),at:planner.focus()});
      native.replace(jobs.sort((a,b)=>a.at-b.at)).catch(()=>planner.toast('Проверь разрешение на уведомления.'));
    },200);
  }
  const key='tavrimo-lead';
  let lead=Number(localStorage.getItem(key))||0;
  const sent=new Set(JSON.parse(sessionStorage.getItem('sent-reminders')||'[]'));
  const supported='Notification' in window && window.isSecureContext;
  function showPrefs() {
    el('bell').classList.toggle('enabled',!!lead);
    el('enableAlerts').textContent=lead?'Выключить уведомления':'Включить уведомления';
    el('alertStatus').textContent=!supported?'Здесь системные уведомления недоступны. На iPhone открой приложение с домашнего экрана.':
      Notification.permission==='denied'?'Уведомления заблокированы в настройках браузера.':'Напоминания работают, пока приложение открыто. В фоне браузер может их задержать.';
    el('enableAlerts').disabled=!lead && (!supported || Notification.permission==='denied');
    if (native) {
      el('alertStatus').textContent='До 60 напоминаний. Энергосбережение может задержать сигнал.';
      el('enableAlerts').disabled=false;
    }
    const minutes=lead || Number(el('lead').value);
    const upcoming=reminders().filter(a=>a.at-minutes*60000>Date.now()).slice(0,6);
    const sample=el('alertSample');
    const examples=[
      {kind:'event',title:'Высшая математика',body:'Аудитория 409'},
      {kind:'task',title:'Подготовить доклад',body:'Начало задачи'},
      {kind:'due',title:'Сдать проект',body:'Срок сдачи'},
      {kind:'focus'}
    ];
    const example=examples.find(a=>enabled(a.kind));
    sample.hidden=!example;
    if(example){
      const message=upcoming.length?copy(upcoming[0]):reminderCopy({...example,at:0},tone.value,()=> '14:30');
      sample.querySelector('strong').textContent=message.title;
      sample.querySelector('span').textContent=message.body;
    }
    el('alertList').replaceChildren(...upcoming.map(a=>{
      const p=document.createElement('p');
      const when=document.createElement('time'),title=document.createElement('strong');
      when.textContent=(lead?'Напоминание · ':'Предпросмотр · ')+time(a.at-minutes*60000);
      title.textContent=a.title;
      p.append(when,title,time(a.at)+' · '+a.body);
      return p;
    }));
  }
  async function notify(title,body,tag) {
    if ((tag==='focus'&&!enabled('focus')) || native || !lead || !supported || Notification.permission!=='granted') return;
    if(tag==='focus')({title,body}=copy({kind:'focus',at:Date.now()}));
    try {
      const registration=await navigator.serviceWorker?.getRegistration();
      const options={body,tag,icon:'./assets/icons/icon-192.png'};
      if (registration) await registration.showNotification(title,options);
      else new Notification(title,options);
    } catch { planner.toast('Не удалось показать уведомление.'); }
  }
  function check() {
    if (native) return schedule();
    if (!lead) return;
    const now=Date.now();
    for (const a of reminders()) {
      const delta=a.at-now, tag=a.id+'-'+a.at;
      if (delta<=0 || delta>lead*60000 || sent.has(tag)) continue;
      sent.add(tag);
      sessionStorage.setItem('sent-reminders',JSON.stringify([...sent].slice(-150)));
      const message=copy(a);
      notify(message.title,message.body,tag);
    }
  }
  el('bell').onclick=()=>{showPrefs(); open(true);};
  if (lead) el('lead').value=String(lead);
  el('lead').onchange=()=>{
    if (lead) { lead=Number(el('lead').value); planner.preferenceChanged(lead); check(); }
    showPrefs();
  };
  el('enableAlerts').onclick=async ()=>{
    if (lead) lead=0;
    else {
      const ok=native?await native.allow():await Notification.requestPermission()==='granted';
      if (!ok) { el('alertStatus').textContent='Разреши уведомления в настройках устройства.'; return; }
      lead=Number(el('lead').value);
    }
    planner.preferenceChanged(lead);
    showPrefs(); check();
    if (lead) notify('Напоминания включены','За '+lead+' мин до начала','welcome');
  };
  showPrefs(); check();
  if (!native) setInterval(check,30000);
  return {render,notify,schedule,preference:()=>lead,restore(value){
    lead=Number(value)||0;
    el('lead').value=String(lead||15);
    render();showPrefs();schedule();resume();
  },stop(){generation++; syncing=false; render();}};
};
