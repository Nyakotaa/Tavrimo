import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {mobileCode} from './updates/version.mjs';
const version=readFileSync('VERSION','utf8').trim();
const build=mobileCode(version);
const root='ios/App/App';
execFileSync(process.execPath,['node_modules/@capacitor/cli/bin/capacitor',existsSync(root)?'sync':'add','ios'],{stdio:'inherit'});
function patch(path,transform){
  const before=readFileSync(path,'utf8');
  const next=transform(before);
  if(before!==next)writeFileSync(path,next);
}
patch(root+'.xcodeproj/project.pbxproj',s=>s.replace(/MARKETING_VERSION = [^;]+;/g,'MARKETING_VERSION = '+version+';')
  .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g,'CURRENT_PROJECT_VERSION = '+build+';')
  .replace(/IPHONEOS_DEPLOYMENT_TARGET = [^;]+;/g,'IPHONEOS_DEPLOYMENT_TARGET = 16.0;'));
patch(root+'/Info.plist',s=>s.includes('BGTaskSchedulerPermittedIdentifiers')?s:s
  .replace('<string>en</string>','<string>ru</string>').replace('<string>armv7</string>','<string>arm64</string>')
  .replace('<key>UILaunchStoryboardName</key>',`<key>BGTaskSchedulerPermittedIdentifiers</key>
  <array><string>app.tavrimo.planner.schedule</string></array>
  <key>UIBackgroundModes</key><array><string>fetch</string></array>
  <key>UIUserInterfaceStyle</key><string>Dark</string>
  <key>NSPhotoLibraryUsageDescription</key><string>Выбрать фотографию профиля.</string>
  <key>NSCameraUsageDescription</key><string>Снять фотографию профиля.</string>
  <key>UILaunchStoryboardName</key>`));
patch(root+'/AppDelegate.swift',s=>s.replace('// Override point for customization after application launch.','ScheduleRefresh.register()'));
patch(root+'/SceneDelegate.swift',s=>s.split('// Tavrimo integrations')[0]
  .replace('= CAPBridgeViewController()','= TavrimoController()').trimEnd()+'\n\n// Tavrimo integrations\n'+readFileSync('tools/ios/Planner.swift','utf8'));
if(process.platform==='darwin')execFileSync('swift',['tools/ios/Artwork.swift'],{stdio:'inherit'});
