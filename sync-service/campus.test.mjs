import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campus,parseWeek} from './campus.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const fixture=()=>({offset:0,days:Array.from({length:7},(_,i)=>({
  date:'2026-12-'+String(i+7).padStart(2,'0'),known:i<6,
  lessons:[{start:'08:30',end:'10:00',title:'Право',teacher:'А. А.',room:'301',kind:'Лекция'},
    {cancelled:true,title:'Отмена'}]
}))});
test('all seven days, cancellation, teacher, room and publication state',()=>{
  const {days}=parseWeek(fixture(),0);
  assert.equal(days.length,7);
  assert.equal(days[6].known,false);
  assert.deepEqual(days[0].lessons,[{date:'2026-12-07',start:'08:30',end:'10:00',
    subject:'Право',type:'Лекция',teacher:'А. А.',room:'301',note:''}]);
});
test('reject a wrong week, missing days and invalid duration',()=>{
  const w=fixture();
  assert.throws(()=>parseWeek(w,1));
  w.days[0].lessons[0].end='08:30';
  assert.throws(()=>parseWeek(w,0));
  w.days.shift();
  assert.throws(()=>parseWeek(w,0));
});
test('SQLite persists across restart, coalesces requests and falls back on 503',async t=>{
  // Expire the TTL within the fixture week, even when CI runs near Monday in Moscow.
  let now=Date.parse('2026-12-09T12:00:00+03:00');
  t.mock.method(Date,'now',()=>now);
  const folder=mkdtempSync(join(tmpdir(),'tavrimo-'));
  const file=join(folder,'test.sqlite');
  let calls=0;
  let source=campus(file,async url=>{
    assert.equal(url.origin,'https://vuzio.app');
    if (url.pathname.endsWith('unis.json')) return Response.json([{id:'rea'}]);
    if (url.pathname.endsWith('groups')) return Response.json({items:[{id:'a/b',name:'А/Б'}]});
    assert.equal(url.searchParams.get('id'),'a/b');
    calls++;
    return Response.json(fixture());
  });
  t.after(()=>{source.close();rmSync(folder,{recursive:true});});
  const [{id}]=(await source.groups('rea','А/Б')).items;
  await Promise.all([source.week(id,0),source.week(id,0)]);
  assert.equal(calls,1);
  source.close();
  source=campus(file,async()=>new Response('',{status:503}));
  now+=16*60000;
  const old=await source.week(id,0);
  assert.ok(old.stale);
  assert.equal(old.days[0].lessons[0].room,'301');
  assert.equal(await source.week('missing',0),null);
});
