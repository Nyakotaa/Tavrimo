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
  function render() {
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
    planner.remove();
    render(); status('Обновления отключены.');
  };
  function open(alerts) {
    el('campusPanel').hidden=alerts;
    el('alertPanel').hidden=!alerts;
    dialog.showModal();
  }
  el('campusOpen').onclick=async ()=>{
    open(false); render();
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
  document.addEventListener('visibilitychange',resume);
  setInterval(resume,60000);
  render(); resume();

  const native=window.nativeAlerts;
  let alarmTimer;
  function schedule() {
    if (!native) return;
    clearTimeout(alarmTimer);
    alarmTimer=setTimeout(()=>{
      const jobs=lead?planner.alerts().map(a=>({...a,body:time(a.at)+' · '+a.body,at:a.at-lead*60000})):[];
      if (lead && planner.focus()) jobs.push({title:'Фокус завершён',body:'Время для перерыва',at:planner.focus()});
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
      el('alertStatus').textContent='Телефон сохранит до 60 ближайших напоминаний. В режиме экономии энергии возможны задержки.';
      el('enableAlerts').disabled=false;
    }
    const upcoming=planner.alerts().filter(a=>a.at>Date.now()).slice(0,6);
    el('alertList').replaceChildren(...upcoming.map(a=>{
      const p=document.createElement('p');
      p.textContent=time(a.at)+' · '+a.title;
      return p;
    }));
  }
  async function notify(title,body,tag) {
    if (native || !lead || !supported || Notification.permission!=='granted') return;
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
    for (const a of planner.alerts()) {
      const delta=a.at-now, tag=a.id+'-'+a.at;
      if (delta<=0 || delta>lead*60000 || sent.has(tag)) continue;
      sent.add(tag);
      sessionStorage.setItem('sent-reminders',JSON.stringify([...sent].slice(-150)));
      notify(a.title,time(a.at)+' · '+a.body,tag);
    }
  }
  el('bell').onclick=()=>{showPrefs(); open(true);};
  if (lead) el('lead').value=String(lead);
  el('lead').onchange=()=>{
    if (lead) { lead=Number(el('lead').value); planner.preferenceChanged(lead); check(); }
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
