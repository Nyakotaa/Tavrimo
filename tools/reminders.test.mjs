import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const copy=runInNewContext(readFileSync('campus.js','utf8')+';reminderCopy',{window:{}});
for(const kind of ['event','task','due','focus'])test('Reminder tone and stable preview: '+kind,()=>{
  const a={kind,title:'Семинар',body:'Аудитория 409',at:1711111110000,id:'a'};
  const msg=tone=>copy(a,tone,()=> '14:30');
  const warm=msg('warm'), plain=msg('plain');
  assert.equal(warm.body,msg('warm').body);
  assert.notEqual(warm.body,plain.body);
  if(kind!=='focus'){
    assert.equal(warm.title,a.title);
    assert.equal(plain.body,'14:30 · Аудитория 409');
    assert.ok(warm.body.startsWith(plain.body+'\n'));
  }else assert.equal(warm.title,'Фокус завершён');
});
