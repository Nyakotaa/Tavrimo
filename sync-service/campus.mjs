import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

const minute = 60000;
const day = 86400000;
const digest = value => createHash('sha256').update(value).digest('hex').slice(0,32);
const requireValid = value => { if (!value) throw new Error('Invalid timetable response'); };

export function parseWeek(body, offset) {
  requireValid(body.offset === offset && body.days?.length === 7 && !body.teacher);
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const first = Date.parse(body.days[0].date);
  const days = body.days.map(({date, known, lessons}, i) => {
    requireValid(date === new Date(first + i * day).toISOString().slice(0,10) && Array.isArray(lessons));
    return {date, known: known !== false, lessons: lessons.filter(l => !l.cancelled).map(l => {
      requireValid(time.test(l.start) && time.test(l.end) && l.start < l.end && typeof l.title === 'string' && l.title.trim());
      return {date, start:l.start, end:l.end, subject:l.title, type:l.kind || 'Занятие',
        room:l.room || '', teacher:l.teacher || '', note:[l.subgroup,l.note].filter(Boolean).join(' · ')};
    })};
  });
  return {days, checked:body.last_checked_at || null};
}

export function campus(file, request = fetch) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, updated INTEGER, body TEXT);
    CREATE TABLE IF NOT EXISTS cohorts (id TEXT PRIMARY KEY, uni TEXT, code TEXT, name TEXT, touched INTEGER);
    CREATE TABLE IF NOT EXISTS subscriptions (id TEXT PRIMARY KEY, active INTEGER, due INTEGER);`);
  const pending = new Map();
  async function get(path, params) {
    const url = new URL(path,'https://vuzio.app');
    if (params) url.search = new URLSearchParams(params);
    const res = await request(url,{signal:AbortSignal.timeout(25000),redirect:'error'});
    if (!res.ok) throw new Error('Vuzio HTTP ' + res.status);
    return res.json();
  }
  async function cached(key, ttl, load) {
    const row = db.prepare('SELECT * FROM cache WHERE key=?').get(key);
    const prior = row && JSON.parse(row.body);
    if (row && Date.now()-row.updated < ttl) return prior;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 12) {
      if (prior) return {...prior, stale:true};
      throw new Error('Busy');
    }
    const job = (async () => {
      try {
        const value = {...await load(), fetched:Date.now()};
        db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?)').run(key,value.fetched,JSON.stringify(value));
        return value;
      } catch (error) {
        if (prior) return {...prior, stale:true};
        throw error;
      } finally { pending.delete(key); }
    })();
    pending.set(key,job);
    return job;
  }
  const universities = () => cached('unis',day,async () => {
    const rows = await get('/assets/unis.json');
    requireValid(Array.isArray(rows) && rows.some(u => u.id === 'rea'));
    return {items:rows.map(({id,short,name,city,aliases})=>({id,short,name,city,aliases}))};
  });
  async function groups(uni,q) {
    requireValid((await universities()).items.some(u=>u.id===uni));
    return cached('query:'+digest(JSON.stringify([uni,q])),30*minute,async () => {
      const result = await get('/schedule/api/groups',{uni,role:'student',q});
      requireValid(Array.isArray(result.items));
      const save = db.prepare('INSERT OR REPLACE INTO cohorts VALUES(?,?,?,?,?)');
      return {items:result.items.map(g=>{
        requireValid(g.id != null && typeof g.name === 'string');
        const id = digest(JSON.stringify([uni,String(g.id)]));
        save.run(id,uni,String(g.id),g.name,Date.now());
        return {id,name:g.name};
      })};
    });
  }
  async function week(id,offset,active=true) {
    const group = db.prepare('SELECT * FROM cohorts WHERE id=?').get(id);
    if (!group) return null;
    // Rotate relative offsets at Monday midnight in Moscow.
    const monday = Math.floor((Date.now()+3*3600000-4*day)/(7*day));
    const key = 'week:'+id+':'+monday+':'+offset;
    const value = await cached(key, (offset===0||offset===1?15:180)*minute,async () => {
      const body = await get('/schedule/api/week',{offset,uni:group.uni,role:'student',id:group.code,name:group.name});
      return parseWeek(body,offset);
    });
    if (active && offset===0) db.prepare(`INSERT INTO subscriptions VALUES(?,?,?)
      ON CONFLICT(id) DO UPDATE SET active=excluded.active`).run(id,Date.now(),Date.now()+15*minute);
    return value;
  }
  async function refresh() {
    const now = Date.now();
    db.prepare('DELETE FROM subscriptions WHERE active<?').run(now-7*day);
    db.prepare('DELETE FROM cache WHERE updated<?').run(now-14*day);
    db.prepare('DELETE FROM cohorts WHERE touched<? AND id NOT IN (SELECT id FROM subscriptions)').run(now-30*day);
    const rows = db.prepare('SELECT id FROM subscriptions WHERE due<=? ORDER BY due LIMIT 4').all(now);
    for (const {id} of rows) {
      db.prepare('UPDATE subscriptions SET due=? WHERE id=?').run(now+15*minute,id);
      for (const offset of [0,1]) await week(id,offset,false).catch(()=>{});
    }
  }
  return {universities,groups,week,refresh,close:()=>db.close()};
}
