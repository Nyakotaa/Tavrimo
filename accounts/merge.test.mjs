import {test} from 'node:test';
import assert from 'node:assert/strict';
import {merge,encode,decode} from './merge.mjs';

const blank=()=>({version:17,settings:{displayName:'',buffer:10},profile:{avatarDataUrl:''},reminder:0,
  tasks:[{id:'one',title:'Книга',note:'',done:false,completedAt:null}],
  externalCalendars:[],focus:{sessions:[],totalMinutes:0},university:{events:[]}});
test('compressed plan includes all cloud fields and Unicode text',()=>{
  const plan=blank();
  plan.externalCalendars.push({id:'campus',campus:{known:{},id:'x'},events:[{subject:'Физика 🧲'}]});
  assert.deepEqual(decode(encode(plan)),plan);
});
test('independent edits combine across fields, files, sessions and settings',()=>{
  const base=blank(),a=blank(),b=blank();
  a.tasks[0].title='Статья';b.tasks[0].note='Отправить';
  a.settings.buffer=5;b.settings.displayName='Саша';a.reminder=15;
  b.externalCalendars.push({id:'personal',events:[]});
  a.focus.sessions.push({minutes:25,completedAt:'2026-01-01T10:00:00Z'});
  b.focus.sessions.push({minutes:50,completedAt:'2026-01-01T12:00:00Z'});
  const {plan,conflicts}=merge(base,a,b);
  assert.deepEqual(conflicts,[]);
  assert.equal(plan.tasks[0].note,'Отправить');
  assert.equal(plan.tasks[0].title,'Статья');
  assert.deepEqual(plan.settings,{buffer:5,displayName:'Саша'});
  assert.equal(plan.focus.totalMinutes,75);
  assert.equal(plan.reminder,15);
  assert.equal(plan.externalCalendars.length,1);
});
test('delete wins over unchanged device but prompts on concurrent edit',()=>{
  const base=blank(),a=blank(),b=blank();
  a.tasks=[];
  assert.deepEqual(merge(base,a,b).plan.tasks,[]);
  assert.deepEqual(merge(base,b,a).plan.tasks,[]);
  b.tasks[0].title='Изменено';
  assert.equal(merge(base,a,b).conflicts.length,1);
  assert.deepEqual(merge(base,a,b,'local').plan.tasks,[]);
  assert.deepEqual(merge(base,a,b,'remote').plan.tasks,b.tasks);
});
test('a different campus publication replaces just its known days',()=>{
  const base=blank(),a=blank(),b=blank();
  const day='2026-12-01',tomorrow='2026-12-02';
  a.externalCalendars=[{id:'campus',campus:{id:'g',at:10,known:{[day]:'2026-11-01',[tomorrow]:'2026-11-01'}},events:[{date:day},{date:tomorrow}]}];
  b.externalCalendars=[{id:'campus',campus:{id:'g',at:20,known:{[day]:'2026-11-02'}},events:[]}];
  assert.deepEqual(merge(base,a,b).plan.externalCalendars[0].events,[{date:tomorrow}]);
});
test('habit rename, check and uncheck merge independently across offline devices',()=>{
  const base=blank();
  base.settings.habits=[{id:'one',name:'Книга',start:'2026-01-01',dates:['2026-01-01']}];
  const a=structuredClone(base),b=structuredClone(base);
  a.settings.habits[0].dates=['2026-01-02'];
  b.settings.habits[0].name='Чтение';
  b.settings.habits[0].dates.push('2026-01-03');
  const result=merge(base,a,b);
  assert.deepEqual(result.conflicts,[]);
  assert.deepEqual(result.plan.settings.habits[0],{id:'one',name:'Чтение',start:'2026-01-01',dates:['2026-01-02','2026-01-03']});
  b.settings.habits=[];
  assert.deepEqual(merge(base,a,b).conflicts,['Книга']);
});
