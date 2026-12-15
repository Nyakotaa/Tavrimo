(() => {
  'use strict';
  const repo = 'Nyakotaa/Tavrimo';
  const api = 'https://api.github.com/repos/' + repo + '/releases?per_page=100';
  const day = 86400000;
  const ios = window.tavrimoPlatform === 'ios';
  const key = 'tavrimo-mobile-releases-v2-' + (ios ? 'ios' : 'android');
  const byId = id => document.getElementById(id);
  const dialog = byId('updatesDialog');
  const current = byId('appVersionLabel').textContent.trim().replace(/^v/, '');
  const checkButton = byId('checkUpdate');
  const auto = byId('autoUpdate');

  function code(version) {
    if (!/^[1-9]\d{0,5}\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(version)) return 0;
    const [a,b,c] = version.split('.').map(Number);
    const value = a*10000 + b*100 + c;
    return value <= 2100000000 ? value : 0;
  }
  function select(rows) {
    if (!Array.isArray(rows)) throw Error('format');
    let best = null;
    for (const row of rows) {
      if (!row || row.draft !== false || row.prerelease !== false ||
          typeof row.tag_name !== 'string' || !row.tag_name.startsWith('mobile-v')) continue;
      const version = row.tag_name.slice(8);
      if (code(version) <= (best ? code(best.version) : 0)) continue;
      const names = ios ? ['Tavrimo-Mobile-'+version+'.ipa'] : ['Tavrimo-Mobile-' + version + '.apk','Tavrimo-Mobile-' + version + '-Windows-x64.zip'];
      const files = names.filter(name => Array.isArray(row.assets) &&
        row.assets.some(a => a?.name === name && a.state === 'uploaded' && a.size > 0));
      if (!files.length) continue;
      best = {version, file:files[0], files, notes: typeof row.body === 'string' ? row.body.trim().slice(0,420) : ''};
    }
    return best;
  }
  function read(k) { try { return localStorage.getItem(k); } catch { return null; } }
  function save(k,v) { try { localStorage.setItem(k,v); } catch { /* session only */ } }
  let latest = null, checked = 0, pending = false, error = '';
  try {
    const cache = JSON.parse(read(key));
    if (cache && Number.isSafeInteger(cache.time) && cache.time <= Date.now()) {
      latest = select(cache.rows);
      checked = cache.time;
    }
  } catch { /* invalid cache */ }
  auto.checked = read(key+'-auto') !== 'off';
  byId('installedVersion').textContent = 'Установлено · ' + current;
  function paint() {
    const newer = latest && code(latest.version) > code(current);
    byId('updateDot').hidden = !newer;
    byId('moreUpdates').toggleAttribute('data-new',!!newer);
    byId('updateHint').textContent = newer ? 'Доступна ' + latest.version : 'Версия ' + current;
    byId('checkedAt').textContent = checked ? 'Последняя проверка · ' +
      new Date(checked).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}) : '';
    byId('updateState').textContent = pending ? 'Ищем обновления…' : error ||
      (newer ? 'Доступна версия ' + latest.version :
       !checked ? 'Проверить обновления' :
       !latest ? (ios ? 'Нет опубликованных IPA' : 'Пока нет опубликованных сборок') : 'Новых версий нет');
    byId('releaseNotes').textContent = newer ? (error ? 'Ранее найдена версия ' + latest.version : latest.notes) :
      (ios ? 'iPhone · локальная подпись IPA. Для тестовых сборок проверь TestFlight.' : 'Быстрые задачи, фильтр на сегодня и управление фокусом.');
    checkButton.disabled = pending;
    checkButton.textContent = pending ? 'Проверяем…' : error ? 'Повторить проверку' : 'Проверить сейчас';
    byId('updateActions').hidden = !newer || pending;
    byId('manualCopy').hidden = true;
    byId('copyUpdate').textContent = 'Скопировать ссылку';
    if (!newer) return;
    const apk = latest.file.endsWith('.apk');
    const kit = byId('alternateKit');
    kit.hidden = latest.files.length < 2;
    if (!kit.hidden) kit.href = 'https://github.com/'+repo+'/releases/download/mobile-v'+latest.version+'/'+latest.files[1];
    const link = byId('updateLink');
    link.href = 'https://github.com/'+repo+'/releases/download/mobile-v'+latest.version+'/'+latest.file;
    link.textContent = ios ? 'Скачать IPA · '+latest.version : apk ? 'Скачать APK · ' + latest.version : 'Скачать комплект Windows x64';
    byId('updateHelp').textContent = ios ? 'Для установки через AltStore подпиши IPA тем же аккаунтом. Если приложение из TestFlight, обнови его в TestFlight.' : apk ?
      'Открой APK и выбери «Обновить». Если подпись отличается, сохрани установленное приложение и используй комплект Windows из списка выпусков.' :
      'Открой ссылку на компьютере. Распакуй ZIP, запусти Start.cmd с прежним ключом и перенеси APK на телефон. Выбери «Обновить».';
  }
  async function check() {
    if (pending) return;
    attempted = Date.now();
    pending = true;
    error = '';
    paint();
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),12000);
    try {
      const response = await fetch(api,{signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
      if (!response.ok) throw Error([403,429].includes(response.status)?'limit':'network');
      const result = select(await response.json());
      latest = result;
      checked = Date.now();
      const rows = result ? [{tag_name:'mobile-v'+result.version,body:result.notes,draft:false,
        prerelease:false,assets:result.files.map(name=>({name,state:'uploaded',size:1}))}] : [];
      save(key,JSON.stringify({time:checked,rows}));
    } catch (e) {
      error = e.message === 'limit' ? 'GitHub ограничил запросы. Попробуй позже.' :
        navigator.onLine === false ? 'Нет подключения к интернету' : 'Не удалось проверить обновления';
    } finally { clearTimeout(timer); pending = false; paint(); }
  }
  let attempted = 0;
  function refresh() {
    const now = Date.now();
    if (auto.checked && !document.hidden && navigator.onLine !== false &&
        now-checked >= day && now-attempted > 900000) {
      attempted = now;
      check();
    }
  }
  byId('moreUpdates').onclick = () => { dialog.showModal(); refresh(); };
  checkButton.onclick = check;
  auto.onchange = () => { save(key+'-auto',auto.checked?'on':'off'); refresh(); };
  byId('copyUpdate').onclick = async () => {
    const url = byId('updateLink').href;
    try {
      await navigator.clipboard.writeText(url);
      byId('copyUpdate').textContent = 'Ссылка скопирована';
    } catch {
      const input = byId('manualCopy');
      input.hidden = false;
      input.value = url;
      input.select();
    }
  };
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('online',refresh);
  paint();
  setTimeout(refresh,3500);
})();
