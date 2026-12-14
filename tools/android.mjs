import {existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync, mkdirSync} from 'node:fs';
import {mobileCode} from './updates/version.mjs';
import {execFileSync} from 'node:child_process';
const cap=(...args)=>execFileSync(process.execPath,['node_modules/@capacitor/cli/bin/capacitor',...args],{stdio:'inherit'});
if (!existsSync('android')) cap('add','android');
else cap('sync','android');
const main='android/app/src/main';
const res=main+'/res';
const version=JSON.parse(readFileSync('package.json')).version;
const stable=process.env.TAVRIMO_CHANNEL==='mobile';
const appId=stable?'app.tavrimo.mobile':'app.tavrimo.planner';
const label=stable?'Tavrimo Mobile':'Tavrimo';
const code=stable?mobileCode(version):Number(process.env.ANDROID_VERSION_CODE||130000);
if (!Number.isSafeInteger(code)||code<1||code>2100000000) throw Error('Invalid versionCode');
function edit(file,transform){
  const before=readFileSync(file,'utf8');
  const after=transform(before);
  if(after!==before) writeFileSync(file,after);
}
// Keep Java namespace and resources stable. The new application ID lets Android
// retain the old preview and its sandbox throughout migration.
edit(main+'/assets/capacitor.config.json',s=>JSON.stringify({...JSON.parse(s),appId,appName:label},null,2));
edit(res+'/values/strings.xml',s=>s.replace(/(<string name="(?:app_name|title_activity_main)">)[^<]+/g,'$1'+label)
  .replace(/(<string name="(?:package_name|custom_url_scheme)">)[^<]+/g,'$1'+appId));
edit('android/app/build.gradle',s=>s.replace(/applicationId "[^"]+"/,'applicationId "'+appId+'"').replace(/versionCode \d+/, 'versionCode '+code)
  .replace(/versionName "[^"]+"/,'versionName "'+version+'"'));
edit(main+'/AndroidManifest.xml',s=>s.replace('android:allowBackup="true"',
  'android:allowBackup="false" android:usesCleartextTraffic="false"'));
edit(res+'/values/ic_launcher_background.xml',s=>s.replace('#FFFFFF','#101618'));
mkdirSync(res+'/drawable-nodpi',{recursive:true});
copyFileSync('assets/branding/tavrimo-cup-mark.png',res+'/drawable-nodpi/tavrimo_cup.png');
for (const dir of readdirSync(res)) {
  if (/^mipmap-\w*dpi$/.test(dir)) for (const suffix of ['', '_round']) {
    copyFileSync('assets/icons/icon-192.png',res+'/'+dir+'/ic_launcher'+suffix+'.png');
  }
  if (existsSync(res+'/'+dir+'/splash.png')) {
    // Replace Capacitor's template art at every density, including landscape.
    copyFileSync('assets/icons/icon-512.png',res+'/'+dir+'/splash.png');
  }
}
for(const suffix of ['', '_round']) {
  edit(res+'/mipmap-anydpi-v26/ic_launcher'+suffix+'.xml',s=>s.replace(
    '<foreground android:drawable="@mipmap/ic_launcher_foreground"/>',
    '<foreground><inset android:drawable="@drawable/tavrimo_cup" android:inset="22%"/></foreground>'));
}
edit(res+'/values/styles.xml',s=>s.replace('<item name="android:background">@drawable/splash</item>',
  '<item name="windowSplashScreenBackground">#101618</item>\n        <item name="windowSplashScreenAnimatedIcon">@drawable/tavrimo_cup</item>\n        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>'));
const plugins=JSON.parse(readFileSync(main+'/assets/capacitor.plugins.json'));
if(!plugins.some(p=>p.pkg==='@capacitor/local-notifications')) throw Error('Missing notifications plugin');

// Both providers consume an on-device snapshot from the same Capacitor plugin.
const pkg=main+'/java/app/tavrimo/planner';
copyFileSync('widgets/java/PlannerWidgets.java',pkg+'/PlannerWidgets.java');
for(const folder of ['xml','layout','drawable']){
  mkdirSync(res+'/'+folder,{recursive:true});
  for(const name of readdirSync('widgets/res/'+folder)){
    copyFileSync('widgets/res/'+folder+'/'+name,res+'/'+folder+'/'+name);
  }
}
edit(pkg+'/MainActivity.java',s=>s.replace('extends BridgeActivity {}',`extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(PlannerWidgets.class);
        super.onCreate(state);
    }
}`));
edit(main+'/AndroidManifest.xml',s=>{
  if(s.includes('PlannerWidgets$Day')) return s;
  const receivers=[['Day','План дня'],['Classes','Пары']].map(([kind,label])=>`
    <receiver android:name=".PlannerWidgets$${kind}" android:exported="false" android:label="Tavrimo · ${label}">
        <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE"/></intent-filter>
        <meta-data android:name="android.appwidget.provider" android:resource="@xml/tavrimo_widget_info"/>
    </receiver>`).join('');
  return s.replace('</application>', receivers+'\n    </application>');
});

edit('android/app/build.gradle',s=>s.includes('androidx.work:work-runtime:')?s:
  s.replace('dependencies {','dependencies {\n    implementation "androidx.work:work-runtime:2.10.1"'));
const endpoint=new URL(process.env.CAMPUS_BASE || 'https://tavrimo-rea-sync.onrender.com/api/campus/');
if(endpoint.protocol!=='https:' || !endpoint.pathname.endsWith('/')) throw Error('Invalid campus endpoint');
writeFileSync(pkg+'/ScheduleWorker.java',readFileSync('widgets/java/ScheduleWorker.java','utf8')
  .replace('"CAMPUS_ENDPOINT"', JSON.stringify(endpoint.href+'week?id=')));

edit(main+'/AndroidManifest.xml',s=>s
  .replace(/android:name="\.(MainActivity|PlannerWidgets)/g,'android:name="app.tavrimo.planner.$1')
  .replace(/android:label="Tavrimo(?: Mobile)? · /g,'android:label="'+label+' · '));
