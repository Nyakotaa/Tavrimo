export function mobileCode(version){
  if(!/^[1-9]\d*\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(version)) throw Error('Expected major.minor.patch with minor and patch below 100');
  const [major,minor,patch]=version.split('.').map(Number);
  const code=major*10000+minor*100+patch;
  if(code>2100000000) throw Error('Android versionCode too large');
  return code;
}
