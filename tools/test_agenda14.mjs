import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source = (`globalThis.__TAVRIMO_QA__ = true;\n` + fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8')).replace('  boot();\n})();', '  // boot disabled for tests\n})();');
const storage = Object.create(null);
const dummyClassList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
const dummyStyle = { setProperty() {} };
const dummyElement = new Proxy({ classList: dummyClassList, style: dummyStyle, dataset: {}, hidden: false, value: '', checked: false, disabled: false, textContent: '', innerHTML: '', setAttribute() {}, focus() {}, addEventListener() {} }, { get: (target, prop) => target[prop] });
const context = {
  console, crypto: { randomUUID: () => 'test-id' },
  localStorage: { getItem: (key) => storage[key] ?? null, setItem: (key, value) => { storage[key] = String(value); }, removeItem: (key) => { delete storage[key]; } },
  Intl, Date, Math, Number, String, JSON, Array, Object, Set, RegExp, Blob, File, URL,
  isNaN, parseInt, parseFloat,
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  document: { documentElement: { dataset: {} }, body: { classList: dummyClassList }, querySelector: () => dummyElement, querySelectorAll: () => [] },
  setTimeout, clearTimeout, setInterval, clearInterval,
};
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'app.js' });
const t = context.__TAVRIMO_TEST__;
assert.ok(t, 'QA hooks must be available');

const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate()+1);
const date = [tomorrow.getFullYear(),tomorrow.getMonth()+1,tomorrow.getDate()].map(x=>String(x).padStart(2,'0')).join('-');
const lesson = {id:'lec',subject:'Экономика',teacher:'А. Семёнова',room:'401',date,start:'09:00',end:'10:30'};
const task = {id:'work',title:'Проект',scheduledDate:date,scheduledStart:'15:00',duration:45};
t.setData({
  settings:{weekends:true},
  tasks:[task,{...task,id:'done',done:true}],
  externalCalendars:[
    {id:'campus',name:'Вуз',enabled:true,events:[lesson]},
    {id:'other',name:'Архив',enabled:false,events:[{...lesson,id:'hidden'}]}
  ]
});
assert.equal(t.matchingEvents('401  СЕМЕНОВА').length,1);
assert.equal(t.matchingEvents('эко 402').length,0);
assert.deepEqual(Array.from(t.upcomingRows(date),r=>r.title),['Экономика','Проект']);
assert.equal(t.upcomingRows(date)[0].lesson,true);
assert.equal(t.upcomingRows('2000-01-01').length,0);
assert.equal(t.dayLoad(date).classWork,90);
