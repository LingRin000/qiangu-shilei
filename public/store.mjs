/** Local-only IndexedDB repository. Atomic commits and optimistic concurrency. */
import {validateProfile} from './engine.mjs';
export const DB_NAME='qian-gu-shi-lei';
export const DB_VERSION=1;
const TABLE='profiles';
let handle;
export class StorageConflictError extends Error {
  constructor(){super('另一个窗口已修改此档，请关闭重复页面后重新打开，避免覆盖。');this.name='StorageConflictError';}
}
function open(){
  if(!handle){handle=new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new Error('此浏览器不支持 IndexedDB，无法可靠存档。'));return;}
    let r,blocked=false;
    try{r=indexedDB.open(DB_NAME,DB_VERSION);}catch(e){reject(e);return;}
    r.onupgradeneeded=()=>{
      const db=r.result;
      if(!db.objectStoreNames.contains(TABLE))db.createObjectStore(TABLE,{keyPath:'id'});
      // Future DB upgrades must be additive or perform a transaction-safe data migration.
    };
    r.onsuccess=()=>{const db=r.result;if(blocked){db.close();return;}db.onversionchange=()=>{db.close();handle=null;};db.onclose=()=>{handle=null;};resolve(db);};
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>{blocked=true;reject(new Error('请关闭其他已打开的诗擂页面，再试一次。'));};
  }).catch(e=>{handle=null;throw e;});}
  return handle;
}
async function transaction(mode,run){
  const db=await open();
  return new Promise((resolve,reject)=>{
    let value,customErr;
    const t=db.transaction(TABLE,mode);
    const abort=err=>{customErr=err;try{t.abort();}catch{reject(err);}};
    t.oncomplete=()=>resolve(value);
    t.onerror=()=>{}; // Abort is authoritative and handles rollback.
    t.onabort=()=>reject(customErr??t.error??new Error('没有完成存档，已保留之前的记录。'));
    try{run(t.objectStore(TABLE),v=>{value=v;},abort);}catch(e){abort(e);}
  });
}
export function listProfiles(){
  return transaction('readonly',(s,result)=>{
    const req=s.getAll();
    // Keep unknown future version records visible and untouched.
    req.onsuccess=()=>result(req.result.sort((a,b)=>String(b.updatedAt??'').localeCompare(String(a.updatedAt??''))));
  });
}
export function getProfile(id){
  return transaction('readonly',(s,result)=>{const req=s.get(id);req.onsuccess=()=>result(req.result??null);});
}
export function saveProfile(profile){
  const p=validateProfile(profile);
  return transaction('readwrite',(s,result,abort)=>{
    const req=s.get(p.id);
    req.onsuccess=()=>{
      const prior=req.result;
      if(prior?prior.revision!==p.revision||prior.version!==p.version:p.revision!==0){abort(new StorageConflictError());return;}
      if(p.revision>=Number.MAX_SAFE_INTEGER){abort(new Error('档案修订次数达到上限，请导出后重新导入。'));return;}
      const next={...p,revision:p.revision+1,updatedAt:new Date().toISOString()};
      s.put(next);result(next);
    };
  });
}
export function deleteProfile(id,revision){
  return transaction('readwrite',(s,result,abort)=>{
    const req=s.get(id);
    req.onsuccess=()=>{
      if(!req.result){result(false);return;}
      if(req.result.revision!==revision){abort(new StorageConflictError());return;}
      s.delete(id);result(true);
    };
  });
}
export function importProfiles(profiles){
  if(!Array.isArray(profiles)||!profiles.length||profiles.length>500)throw new Error('备份中的档案数量无效');
  const now=new Date().toISOString();
  const fresh=profiles.map(p=>({...validateProfile(p),id:globalThis.crypto?.randomUUID?.()??'p-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),revision:1,updatedAt:now}));
  return transaction('readwrite',(s,result)=>{for(const p of fresh)s.add(p);result(fresh);});
}
