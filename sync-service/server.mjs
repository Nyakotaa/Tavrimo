import express from 'express';
import {fileURLToPath} from 'node:url';
import {campus} from './campus.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const source = campus(process.env.CAMPUS_DB || fileURLToPath(new URL('./campus.sqlite',import.meta.url)));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy',1);
const hits = new Map();
setInterval(()=>hits.clear(),60000).unref();
let refreshing = false;
setInterval(async ()=>{
  if (refreshing) return;
  refreshing = true;
  try { await source.refresh(); } catch (e) { console.error(e.message); }
  finally { refreshing = false; }
},60000).unref();

app.get('/api/rea/health',(_req,res)=>res.json({ok:true,version:17.0}));
app.use('/api', (req,res,next)=>{
  res.set({'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});
  const n = (hits.get(req.ip)||0)+1;
  if (n>90 || hits.size>10000) return res.sendStatus(429);
  hits.set(req.ip,n);
  next();
});
// Only publish Firebase web identifiers. Admin credentials never belong here.
app.get('/api/client-config',(_req,res)=>{
  if (process.env.TAVRIMO_EMULATORS==='1' && process.env.NODE_ENV!=='production') {
    return res.json({projectId:'demo-tavrimo',apiKey:'demo-api-key',appId:'demo-tavrimo-web',emulator:true});
  }
  const {FIREBASE_PROJECT_ID:projectId,FIREBASE_API_KEY:apiKey,FIREBASE_APP_ID:appId}=process.env;
  res.json(projectId && apiKey && appId ? {projectId,apiKey,appId,authDomain:projectId+'.firebaseapp.com'} : {});
});
app.get('/api/campus/universities',async (_req,res)=>res.json(await source.universities()));
app.get('/api/campus/groups',async (req,res)=>{
  const {uni,q} = req.query;
  if (typeof uni!=='string' || typeof q!=='string' || q.trim().length<2 || q.length>100) return res.sendStatus(400);
  res.json(await source.groups(uni,q.trim()));
});
app.get('/api/campus/week',async (req,res)=>{
  const {id,offset} = req.query;
  if (!/^[a-f0-9]{32}$/.test(id) || !/^(?:-1|[0-8])$/.test(offset)) return res.sendStatus(400);
  const value = await source.week(id,Number(offset));
  if (!value) return res.sendStatus(404);
  res.json(value);
});
app.use('/api',(_req,res)=>res.sendStatus(404));
app.use((err,_req,res,_next)=>{
  console.error(err.message);
  res.status(502).json({error:'Источник расписания недоступен'});
});
// Never expose the SQLite file, dependencies or repository through the static host.
app.use('/assets',express.static(root+'assets'));
app.get('/',(_req,res)=>res.sendFile(root+'index.html'));
app.get(/^\/[\w.-]+\.(?:html|css|js|webmanifest|svg|png)$/,express.static(root));
app.listen(Number(process.env.PORT||3000));
