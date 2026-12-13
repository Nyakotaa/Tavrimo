import {doc,runTransaction,Bytes,onSnapshot} from 'firebase/firestore';
import {encode,decode,merge,equal} from './merge.mjs';

export const cacheKey=(project,uid)=>'tavrimo-account:'+project+':'+uid;
export const pack=value=>Bytes.fromUint8Array(encode(value)).toBase64();
export const unpack=value=>decode(Bytes.fromBase64String(value).toUint8Array());

export function watch(db,uid,onChange,onError) {
  return onSnapshot(doc(db,'plans',uid),snap=>{
    if(!snap.metadata.hasPendingWrites && !snap.metadata.fromCache) onChange(snap.data()?.revision);
  },onError);
}
export function exchange(db,uid,state,normalize,resolve) {
  const ref=doc(db,'plans',uid);
  const chunk=i=>doc(ref,'chunks',String(i));
  return runTransaction(db,async tx=>{
    const meta=(await tx.get(ref)).data();
    const count=meta?.count||0;
    let remote=state.base;
    if(meta && meta.revision!==state.revision){
      if(meta.format!==1 || !Number.isInteger(count) || count<1 || count>8) throw Error('format');
      const docs=await Promise.all(Array.from({length:count},(_,i)=>tx.get(chunk(i))));
      const buffers=docs.map(d=>d.data().body.toUint8Array());
      const bytes=new Uint8Array(buffers.reduce((sum,b)=>sum+b.length,0));
      let offset=0;
      for(const b of buffers){bytes.set(b,offset);offset+=b.length;}
      const raw=decode(bytes);
      if(raw.version!==17 || !Array.isArray(raw.tasks)) throw Error('format');
      remote=normalize(raw);
    }
    if(!meta && state.revision) throw Error('missing');
    const decision=resolve?.revision===meta?.revision?resolve?.choice:null;
    const merged=merge(state.base,state.local,remote,decision);
    if(merged.conflicts.length && !decision) return {conflicts:merged.conflicts,revision:meta?.revision};
    const plan=normalize(merged.plan);
    if(meta && equal(plan,remote)) return {plan,revision:meta.revision};
    const bytes=encode(plan);
    const n=Math.ceil(bytes.length/700000);
    if(n>8) throw Error('size');
    const revision=crypto.randomUUID();
    tx.set(ref,{format:1,revision,count:n});
    for(let i=0;i<n;i++) tx.set(chunk(i),{body:Bytes.fromUint8Array(bytes.slice(i*700000,(i+1)*700000))});
    for(let i=n;i<count;i++) tx.delete(chunk(i));
    return {plan,revision};
  });
}
