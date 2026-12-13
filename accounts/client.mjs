import {initializeApp} from 'firebase/app';
import {initializeAuth,indexedDBLocalPersistence,browserLocalPersistence,connectAuthEmulator,
  onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut,
  sendPasswordResetEmail,sendEmailVerification,reload,getIdToken,EmailAuthProvider,
  reauthenticateWithCredential,updatePassword} from 'firebase/auth';
import {initializeFirestore,connectFirestoreEmulator} from 'firebase/firestore';
import {cacheKey,pack,unpack,watch,exchange} from './store.mjs';
import {equal,merge} from './merge.mjs';

const $=id=>document.getElementById(id);
const show=(id,visible)=>{$(id).hidden=!visible;};
const status=message=>{$('accountStatus').textContent=message;};
const messages={
  'auth/invalid-email':'Проверь адрес почты.',
  'auth/invalid-credential':'Проверь почту и пароль.',
  'auth/wrong-password':'Пароль не подходит.',
  'auth/email-already-in-use':'Этот адрес уже занят. Войди или восстанови пароль.',
  'auth/weak-password':'Выбери более длинный пароль.',
  'auth/too-many-requests':'Слишком много попыток. Попробуй позже.',
  'auth/network-request-failed':'Нет связи с сервером. Проверь интернет.',
  'auth/operation-not-allowed':'В проекте Firebase отключён вход по почте.',
  'permission-denied':'Нет доступа к плану. Подтверди почту и проверь правила Firestore.',
  size:'План слишком большой. Экспортируй копию и сократи объём календарей.',
  format:'Версия данных не поддерживается. Обнови приложение.',
  missing:'План удалён из облака. Сохрани локальную копию через экспорт.',
  QuotaExceededError:'На устройстве недостаточно места. Сохрани резервную копию.'
};
function report(e){
  status(messages[e.code]||messages[e.message]||messages[e.name]||'Не удалось подключиться. Проверь сеть и повтори попытку.');
}
async function configure(){
  const local=['localhost','127.0.0.1'].includes(location.hostname) && !window.nativeAlerts;
  const endpoint=new URL('../client-config',new URL(window.TAVRIMO_CONFIG.campusBase,location.href));
  const key='tavrimo-firebase:'+endpoint.origin;
  const cached=JSON.parse(localStorage.getItem(key)||'null');
  let cfg=window.TAVRIMO_CONFIG.firebase;
  if(!cfg) {
    try {
      const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(cached?3000:60000)});
      if(!response.ok) throw Error('config');
      cfg=await response.json();
      if(cfg.projectId) localStorage.setItem(key,JSON.stringify(cfg));
    } catch { cfg=cached; }
  }
  if(!cfg?.projectId || !cfg.apiKey || !cfg.appId || (cfg.emulator && !local)) return;
  const app=initializeApp(cfg);
  const auth=initializeAuth(app,{persistence:[indexedDBLocalPersistence,browserLocalPersistence]});
  auth.languageCode='ru';
  const db=initializeFirestore(app,{});
  if(cfg.emulator){
    connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
    connectFirestoreEmulator(db,'127.0.0.1',8080);
  }
  return {auth,db,project:cfg.projectId};
}
window.startAccounts=async planner=>{
  let services;
  try { services=await configure(); } catch(e){report(e);return;}
  if(!services){status('Облако ещё не подключено. План сохраняется на этом устройстве.');return;}
  const {auth,db,project}=services;
  let session,stop,timeout,register=false,busy=false;
  const email=()=>$('accountEmail').value.trim();
  const pass=()=>$('accountPassword').value;
  const guest=()=>planner.guest();
  const current=s=>session===s && auth.currentUser?.uid===s.uid;
  function persist(s){
    const value=pack({local:s.local,base:s.base,revision:s.revision});
    localStorage.setItem(s.key,value);
    s.saved=value;
  }
  function queue(s,delay=600){
    if(!current(s)) return;
    clearTimeout(timeout);
    timeout=setTimeout(()=>sync(s),delay);
  }
  function save(plan){
    const s=session;
    if(!s || !current(s)) throw Error('signed out');
    const old=s.local;
    s.local=plan;
    s.resolve=null;
    try{persist(s);}catch(error){s.local=old;throw error;}
    s.edits++;
    if(s.conflict) return;
    status(navigator.onLine?'Сохраняем изменения…':'Без сети · изменения сохранены здесь');
    queue(s);
  }
  async function sync(s){
    if(!s || !current(s)||s.conflict) return;
    if(s.running){s.again=true;return;}
    if(!navigator.onLine){status('Без сети · изменения сохранены здесь');return;}
    if(planner.editing()){queue(s,1500);return;}
    s.running=true;
    const edits=s.edits;
    const input={base:s.base,local:s.local,revision:s.revision};
    try {
      const result=await exchange(db,s.uid,input,planner.normalize,s.resolve);
      if(!current(s)) return;
      if(edits!==s.edits || planner.editing()){
        // Advance the baseline only when this transaction published our exact snapshot.
        if(result.plan && equal(result.plan,input.local)){
          s.base=result.plan;s.revision=result.revision;persist(s);
        }
        s.again=true;return;
      }
      s.resolve=null;
      if(result.conflicts){
        s.conflict=result;
        $('conflictText').textContent='Одновременно изменены данные. '+result.conflicts.slice(0,3).join(', ');
        show('accountConflict',true);
        status('Выбери версию спорных записей.');
        planner.toast('В профиле нужно выбрать версию изменений.');
        return;
      }
      const changed=!equal(result.plan,s.local);
      const next={...s,revision:result.revision,base:result.plan,local:result.plan};
      persist(next);
      Object.assign(s,next);
      if(changed) planner.apply(s.local);
      status('Синхронизировано · '+new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}));
    } catch(e) {
      if(current(s)) {report(e);queue(s,60000);}
    } finally {
      s.running=false;
      if(current(s)&&s.again){s.again=false;queue(s);}
    }
  }
  function leave(){
    clearTimeout(timeout);stop?.();stop=null;
    if(session){
      const old=session;session=null;
      planner.leave();
      if(equal(old.base,old.local) && localStorage.getItem(old.key)===old.saved) localStorage.removeItem(old.key);
    }
    show('accountConflict',false);
    show('passwordChange',false);
    $('accountForm').reset();
    $('passwordChange').reset();
  }
  function activate(user){
    if(session?.uid===user.uid) return;
    const key=cacheKey(project,user.uid);
    const saved=localStorage.getItem(key);
    const empty=planner.empty();
    const state=saved?unpack(saved):{base:empty,local:empty,revision:null};
    const s={...state,uid:user.uid,key,saved,edits:0};
    session=s;
    planner.enter(save,state.local);
    status('Загружаем план…');
    stop=watch(db,s.uid,revision=>{
      if(current(s)&&revision!==s.revision) queue(s,100);
    },e=>{if(current(s))report(e);});
    queue(s,0);
  }
  function display(user){
    if(session && (session.uid!==user?.uid || !user?.emailVerified)) leave();
    const verified=user?.emailVerified;
    show('accountForm',!user);
    show('accountSession',!!user);
    show('verifyBox',user&&!verified);
    show('cloudActions',!!verified);
    $('accountAddress').textContent=user?.email||'';
    if(!user){if(register) $('accountToggle').onclick();status('Войди, чтобы открыть свой план на других устройствах. Гостевые данные останутся отдельно.');return;}
    if(!verified){status('Подтверди адрес по ссылке из письма, затем нажми «Проверить почту».');return;}
    activate(user);
  }
  onAuthStateChanged(auth,user=>{try{display(user);}catch(e){report(e);}});
  async function action(fn){
    if(busy) return;
    busy=true;
    $('accountBox').setAttribute('aria-busy','true');
    try{await fn();}catch(e){report(e);}finally{busy=false;$('accountBox').removeAttribute('aria-busy');}
  }
  $('accountToggle').onclick=()=>{
    register=!register;
    $('accountSubmit').textContent=register?'Зарегистрироваться':'Войти';
    $('accountToggle').textContent=register?'Уже есть аккаунт':'Создать аккаунт';
    $('accountPassword').autocomplete=register?'new-password':'current-password';
    $('accountPassword').minLength=register?8:1;
    show('accountReset',!register);
    show('signupNote',register);
  };
  $('accountForm').onsubmit=e=>{
    e.preventDefault();
    action(async()=>{
      status('Подключаемся…');
      const method=register?createUserWithEmailAndPassword:signInWithEmailAndPassword;
      const {user}=await method(auth,email(),pass());
      $('accountForm').reset();
      if(register) await sendEmailVerification(user);
    });
  };
  $('accountReset').onclick=()=>action(async()=>{
    if(!$('accountEmail').reportValidity())return;
    try{await sendPasswordResetEmail(auth,email());}catch(e){if(e.code!=='auth/user-not-found')throw e;}
    status('Если аккаунт существует, на почту придёт ссылка для сброса пароля.');
  });
  $('sendAgain').onclick=()=>action(async()=>{await sendEmailVerification(auth.currentUser);status('Письмо отправлено. Проверь также папку «Спам».');});
  $('checkEmail').onclick=()=>action(async()=>{
    const user=auth.currentUser;
    await reload(user);await getIdToken(user,true);display(user);
  });
  $('accountLogout').onclick=()=>action(async()=>{
    if(session && !equal(session.local,session.base) && !confirm('Есть несинхронизированные изменения. Они останутся на этом устройстве до повторного входа. Выйти?'))return;
    await signOut(auth);
  });
  $('openPassword').onclick=()=>show('passwordChange',$('passwordChange').hidden);
  $('passwordChange').onsubmit=e=>{
    e.preventDefault();
    action(async()=>{
      const u=auth.currentUser;
      await reauthenticateWithCredential(u,EmailAuthProvider.credential(u.email,$('currentPass').value));
      await updatePassword(u,$('newPass').value);
      e.target.reset();show('passwordChange',false);status('Пароль изменён.');
    });
  };
  $('syncNow').onclick=()=>{if(session && !session.conflict){status('Синхронизация…');sync(session);}};
  $('bringGuest').onclick=()=>action(async()=>{
    const s=session;
    if(!s?.revision || s.conflict){status('Дождись первой синхронизации и разреши конфликты.');return;}
    const source=guest();
    const combined=merge(planner.empty(),source,s.local,'remote');
    if(!confirm('Скопировать гостевой план в аккаунт? Задач в гостевом плане — '+source.tasks.length+'. При совпадениях сохранятся записи аккаунта.'))return;
    const plan=planner.normalize(combined.plan);
    save(plan);planner.apply(plan);
  });
  for(const choice of ['local','remote']) $('choose-'+choice).onclick=()=>{
    if(!session?.conflict)return;
    session.resolve={choice,revision:session.conflict.revision};session.conflict=null;
    show('accountConflict',false);queue(session,0);
  };
  addEventListener('online',()=>{if(session)queue(session,0);});
  function flush(){
    if(!session || equal(session.base,session.local))return;
    clearTimeout(timeout);
    sync(session);
  }
  addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) flush();
    else if(session)queue(session,0);
  });
};
