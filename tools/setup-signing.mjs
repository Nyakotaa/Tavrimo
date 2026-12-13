// Run only on the owner's machine. Never print passwords or pass them in argv.
import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';

const repo='Nyakotaa/Tavrimo',environment='android-release';
const target=['--repo',repo,'--env',environment];
const dry=process.argv.includes('--self-test');
const dir=dry?mkdtempSync(join(tmpdir(),'tavrimo-')):join(homedir(),'.tavrimo-signing');
const key=join(dir,'tavrimo.p12');
const run=(bin,args,options={})=>{
  const result=spawnSync(bin,args,{stdio:['pipe','pipe','inherit'],...options});
  if(result.status!==0)throw Error('Не удалось выполнить '+bin+' '+args[0]+'.');
  return result.stdout;
};
async function secret(prompt){
  const output=new Writable({write(chunk,enc,next){next();}});
  const rl=createInterface({input:process.stdin,output,terminal:true});
  process.stdout.write(prompt+' ');
  try{return await rl.question('');}finally{rl.close();process.stdout.write('\n');}
}
async function main(){
  const fresh=!existsSync(key);
  if(!dry){
    if(!process.stdin.isTTY)throw Error('Запусти настройку в терминале.');
    run('gh',['auth','status','--hostname','github.com']);
    const names=JSON.parse(run('gh',['secret','list',...target,'--json','name']));
    if(names.some(v=>['TAVRIMO_KEYSTORE_B64','TAVRIMO_SIGN_PASSWORD'].includes(v.name))){
      throw Error('Настройки подписи уже существуют. Проверь их вручную. Замена отключена.');
    }
    console.log('Ключ',key,'· GitHub',repo,environment);
    console.log(fresh?'Будет создан новый ключ для первого релиза.':'Будет использован существующий локальный ключ.');
    const rl=createInterface({input:process.stdin,output:process.stdout});
    const ok=await rl.question('Сохранить ключ и пароль в секретах этого окружения GitHub? Введи ДА для продолжения. ');
    rl.close();
    if(ok.trim()!=='ДА')return;
  }
  const password=dry?randomBytes(32).toString('hex'):await secret('Пароль хранилища (ввод скрыт)');
  if(fresh && !dry && (password.length<16 || password!==await secret('Повтори пароль'))){
    throw Error('Нужны два одинаковых пароля от 16 символов.');
  }
  mkdirSync(dir,{recursive:true,mode:0o700});
  const options={env:{...process.env,TAVRIMO_LOCAL_PASS:password}};
  const args=['-alias','tavrimo','-keystore',key,'-storetype','PKCS12','-storepass:env','TAVRIMO_LOCAL_PASS'];
  if(fresh)run('keytool',['-genkeypair',...args,'-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=Tavrimo'],options);
  const der=run('keytool',['-exportcert',...args],options);
  console.log('SHA-256',createHash('sha256').update(der).digest('hex'));
  if(dry)return;
  run('gh',['secret','set','TAVRIMO_KEYSTORE_B64',...target],{input:readFileSync(key).toString('base64')});
  run('gh',['secret','set','TAVRIMO_SIGN_PASSWORD',...target],{input:password});
  console.log('Секреты сохранены. Сохрани защищённую резервную копию файла и пароля.');
  run('gh',['workflow','run','release.yml','--repo',repo,'--ref','main']);
  console.log('Сборка запущена на https://github.com/'+repo+'/actions/workflows/release.yml');
}
try{await main();}catch(e){console.error(e.message);process.exitCode=1;}
finally{if(dry)rmSync(dir,{recursive:true,force:true});}
