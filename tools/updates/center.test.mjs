import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync('index.html','utf8');
const script=readFileSync('updates.js','utf8');
const version=readFileSync('VERSION','utf8').trim();
function release(v='17.1.0',apk=false) {
  return {tag_name:'mobile-v'+v,draft:false,prerelease:false,body:'<script>test</script>',
    assets:[{name:'Tavrimo-Mobile-'+v+(apk?'.apk':'-Windows-x64.zip'),size:200,state:'uploaded',browser_download_url:'https://invalid.invalid'}]};
}
function start(data,store=new Map(),platform='android'){
  const els={},requests=[],events={};
  const getElementById=id=>{
    assert.ok(html.includes('id="'+id+'"'),id);
    return els[id]??={toggleAttribute(){},showModal(){this.open=true},select(){},textContent:id==='appVersionLabel'?'v'+version:''};
  };
  const ctx={document:{getElementById,addEventListener:(k,fn)=>events[k]=fn},
    window:{tavrimoPlatform:platform,addEventListener:(k,fn)=>events[k]=fn},navigator:{onLine:true},AbortController,
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    setTimeout(fn,ms){if(ms===3500)events.init=fn},clearTimeout(){},
    async fetch(url,options){requests.push(url);assert.equal(options.credentials,'omit');
      return {ok:Array.isArray(data),status:data,json:async()=>data};}};
  vm.runInNewContext(script,ctx);
  return {els,events,requests,check:els.checkUpdate.onclick,ctx};
}
test('only stable downloadable mobile releases, numeric ordering, trusted URL',async()=>{
  const {els,check}=start([release('17.2.0'),release('17.10.0'),{...release('17.0.0'),draft:true},
    {...release('18.0.0'),prerelease:true},release('19.0.100'),release('20.0.0/evil'),{...release('21.0.0'),assets:[]}]);
  await check();
  assert.equal(els.updateActions.hidden,false);
  assert.equal(els.updateLink.href,'https://github.com/Nyakotaa/Tavrimo/releases/download/mobile-v17.10.0/Tavrimo-Mobile-17.10.0-Windows-x64.zip');
  assert.equal(els.releaseNotes.textContent,'<script>test</script>');
  await els.copyUpdate.onclick();
  assert.equal(els.manualCopy.value,els.updateLink.href);
});
test('APK preferred and duplicate checks suppressed',async()=>{
  const a=release();a.assets.push(...release('17.1.0',true).assets);
  const {check,els,requests}=start([a]);await Promise.all([check(),check()]);
  assert.equal(requests.length,1);assert.match(els.updateLink.href,/17\.1\.0\.apk$/);
});
test('empty, same, older and rate limited are distinct',async()=>{
  for(const [data,expected] of [[[],/нет опубликованных/],[[release(version),release('15.2.1')],/Новых версий нет/],[429,/ограничил/]]){
    const {els,check}=start(data);await check();assert.equal(els.updateActions.hidden,true);assert.match(els.updateState.textContent,expected);
  }
});
test('daily cache, offline and disabled checks',async()=>{
  const store=new Map();const a=start([release()],store);await a.check();
  const b=start(503,store);b.events.init();assert.equal(b.requests.length,0);
  assert.match(b.els.updateHint.textContent,/17\.1\.0/);
  b.ctx.navigator.onLine=false;await b.check();assert.match(b.els.updateState.textContent,/Нет подключения/);
  b.els.autoUpdate.checked=false;b.els.autoUpdate.onchange();
  store.delete('tavrimo-mobile-releases-v2-android');const c=start([],store);c.events.init();assert.equal(c.requests.length,0);
  await c.check();assert.equal(c.requests.length,1);
});
test('iPhone ignores Android-only builds and offers only IPA',async()=>{
  const ios=release('17.3.0');
  ios.assets[0].name='Tavrimo-Mobile-17.3.0.ipa';
  const {els,check}=start([release('19.0.0',true),ios],new Map(),'ios');
  await check();assert.ok(els.updateLink.href.endsWith('/Tavrimo-Mobile-17.3.0.ipa'));
  assert.equal(els.alternateKit.hidden,true);
});
test('second link for locally signed installations',async()=>{
  const a=release();a.assets.push(...release('17.1.0',true).assets);
  const c=start([a]);await c.check();assert.equal(c.els.alternateKit.hidden,false);
  assert.match(c.els.alternateKit.href,/Windows-x64.zip$/);
});
