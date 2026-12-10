/** Local-only IndexedDB repository. Atomic commits and optimistic concurrency. */
import {validateProfile} from './engine.mjs';
export const DB_NAME='qian-gu-shi-lei';
export const DB_VERSION=2;
const TABLE='profiles';
const NOTES_TABLE='workNotes';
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
      if(!db.objectStoreNames.contains(NOTES_TABLE))db.createObjectStore(NOTES_TABLE,{keyPath:'id'});
      // Future DB upgrades must be additive or perform a transaction-safe data migration.
    };
    r.onsuccess=()=>{const db=r.result;if(blocked){db.close();return;}db.onversionchange=()=>{db.close();handle=null;};db.onclose=()=>{handle=null;};resolve(db);};
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>{blocked=true;reject(new Error('请关闭其他已打开的诗擂页面，再试一次。'));};
  }).catch(e=>{handle=null;throw e;});}
  return handle;
}
async function tx(table,mode,run){
  const db=await open();
  return new Promise((resolve,reject)=>{
    let value,customErr;
    const t=db.transaction(table,mode);
    const abort=err=>{customErr=err;try{t.abort();}catch{reject(err);}};
    t.oncomplete=()=>resolve(value);
    t.onerror=()=>{}; // Abort is authoritative and handles rollback.
    t.onabort=()=>reject(customErr??t.error??new Error('没有完成存档，已保留之前的记录。'));
    try{run(t.objectStore(table),v=>{value=v;},abort);}catch(e){abort(e);}
  });
}
export function listProfiles(){
  return tx(TABLE,'readonly',(s,result)=>{
    const req=s.getAll();
    // Keep unknown future version records visible and untouched.
    req.onsuccess=()=>result(req.result.sort((a,b)=>String(b.updatedAt??'').localeCompare(String(a.updatedAt??''))));
  });
}
export function getProfile(id){
  return tx(TABLE,'readonly',(s,result)=>{const req=s.get(id);req.onsuccess=()=>result(req.result??null);});
}
export function saveProfile(profile){
  const p=validateProfile(profile);
  return tx(TABLE,'readwrite',(s,result,abort)=>{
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
  return tx(TABLE,'readwrite',(s,result,abort)=>{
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
  return tx(TABLE,'readwrite',(s,result)=>{for(const p of fresh)s.add(p);result(fresh);});
}
export function listWorkNotes(){
  return tx(NOTES_TABLE,'readonly',(s,result)=>{
    const req=s.getAll();
    req.onsuccess=()=>{
      const out=new Map();
      for(const item of req.result){if(item?.id)out.set(item.id,item);}
      result(out);
    };
  });
}
export function saveWorkNote(id,{note='',bookmarked=false}={}){
  if(typeof id!=='string'||!id||id.length>160)throw new Error('作品 ID 无效');
  const cleanNote=String(note??'').trim().slice(0,500);
  const marked=Boolean(bookmarked);
  return tx(NOTES_TABLE,'readwrite',(s,result)=>{
    if(!cleanNote&&!marked){s.delete(id);result(null);return;}
    const rec={id,note:cleanNote,bookmarked:marked,updatedAt:new Date().toISOString()};
    s.put(rec);result(rec);
  });
}
export function importWorkNotes(items){
  if(!Array.isArray(items)||items.length>50000)throw new Error('批注数据无效');
  const clean=[];
  for(const item of items){
    if(!item||typeof item.id!=='string'||!item.id||item.id.length>160)continue;
    const note=String(item.note??'').trim().slice(0,500);
    const bookmarked=Boolean(item.bookmarked);
    if(!note&&!bookmarked)continue;
    clean.push({id:item.id,note,bookmarked,updatedAt:typeof item.updatedAt==='string'?item.updatedAt:new Date().toISOString()});
  }
  return tx(NOTES_TABLE,'readwrite',(s,result)=>{
    for(const item of clean)s.put(item);
    result(clean.length);
  });
}
