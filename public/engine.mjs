/** Pure, versioned personal ranking engine. No storage or network side effects. */
export const FORMAT='qian-gu-shi-lei';
export const VERSION=1;
export const LEGACY_BANK_ID='qijue-100-v1-17fc2e14';
export const DEFAULT_CONFIG=Object.freeze({method:'elo-v1',initial:1500,k:32,minGames:3});
const outcomes=new Set(['a','b','draw','skip']);
const MAX=500000, MAX_EVENTS=300000, MAX_PROFILES=500;
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const isId=x=>typeof x==='string'&&x.length>0&&x.length<=160&&!/[\s\x00-\x1f\x7f]/u.test(x);
const need=(v,m)=>{if(!v)throw new Error(m);};
const iso=()=>new Date().toISOString();
const date=x=>typeof x==='string' && x.length<=40 && Number.isFinite(Date.parse(x));
const uid=()=>globalThis.crypto?.randomUUID?.()??'p-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
function validIds(xs){need(Array.isArray(xs)&&xs.length>=2&&xs.length<=MAX&&xs.every(isId)&&new Set(xs).size===xs.length,'候选作品需要 2 首以上，且作品 ID 不重复');return xs;}
function validatedFilter(value){
  function clone(x,depth){
    need(depth<=5,'评选设置过深');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=1000,'评选设置过长');return x;}
    if(Array.isArray(x)){need(x.length<=1000,'评选设置过长');return x.map(v=>clone(v,depth+1));}
    need(plain(x)&&Object.keys(x).length<=40,'评选设置无效');
    return Object.fromEntries(Object.entries(x).map(([k,v])=>{need(!['__proto__','constructor','prototype'].includes(k)&&k.length<=80,'评选设置键无效');return [k,clone(v,depth+1)];}));
  }
  return clone(value,0);
}
export function createProfile({name='未命名评选',candidateIds,filter={},catalogVersion='1',config=DEFAULT_CONFIG}={}){
  const now=iso();
  return validateProfile({format:FORMAT,version:VERSION,id:uid(),name,candidateIds,filter,catalogVersion,config:{...DEFAULT_CONFIG,...config},events:[],current:null,createdAt:now,updatedAt:now,revision:0});
}
function validatedConfig(config){
  need(plain(config)&&config.method==='elo-v1'&&Number.isFinite(config.initial)&&config.initial>=0&&config.initial<=5000&&Number.isFinite(config.k)&&config.k>0&&config.k<=100&&Number.isSafeInteger(config.minGames)&&config.minGames>0&&config.minGames<=100,'不支持的评分设置');
  const {method,initial,k,minGames}=config;return {method,initial,k,minGames};
}
function validPair(p){
  need(plain(p)&&isId(p.a)&&isId(p.b)&&p.a!==p.b&&typeof p.challenge==='boolean','对战作品无效');
  return {a:p.a,b:p.b,challenge:p.challenge};
}
export function validateProfile(p){
  need(plain(p)&&p.format===FORMAT&&p.version===VERSION,'不支持的存档版本');
  need(isId(p.id)&&typeof p.name==='string'&&p.name.trim().length>0&&p.name.trim().length<=100,'评选名称或 ID 无效');
  need(typeof p.catalogVersion==='string'&&p.catalogVersion.length>=1&&p.catalogVersion.length<=100,'题库版本无效');
  need(date(p.createdAt)&&date(p.updatedAt)&&Number.isSafeInteger(p.revision)&&p.revision>=0,'时间或修订版本无效');
  const candidateIds=[...validIds(p.candidateIds)];const candidates=new Set(candidateIds);
  need(Array.isArray(p.events)&&p.events.length<=MAX_EVENTS,'对战历史超出限制或格式无效');
  const events=p.events.map(e=>{const pair=validPair(e);need(outcomes.has(e.outcome)&&(e.at===null||date(e.at)),'历史投票无效');return {...pair,outcome:e.outcome,at:e.at};});
  const current=p.current===null?null:validPair(p.current);
  if(current)need(current.challenge?candidates.has(current.a)!==candidates.has(current.b):candidates.has(current.a)&&candidates.has(current.b),'待评价对战与候选池不匹配');
  const filter=validatedFilter(p.filter??{});
  return {format:FORMAT,version:VERSION,id:p.id,name:p.name.trim(),candidateIds,filter,catalogVersion:p.catalogVersion,config:validatedConfig(p.config),events,current,createdAt:p.createdAt,updatedAt:p.updatedAt,revision:p.revision};
}
function row(elo){return {elo,games:0,wins:0,draws:0,losses:0};}
function buildStats(events,config){
  const stats=new Map(), seen=new Map();let counted=0;
  const get=id=>{let s=stats.get(id);if(!s){s=row(config.initial);stats.set(id,s);}return s;};
  for(const e of events){
    if(e.challenge)continue;
    const a=get(e.a),b=get(e.b);
    const k=pairKey(e.a,e.b);seen.set(k,(seen.get(k)??0)+1);
    if(e.outcome==='skip')continue;
    counted++;
    const score=e.outcome==='a'?1:e.outcome==='b'?0:.5;
    const expectation=1/(1+10**((b.elo-a.elo)/400));
    const step=config.k*(score-expectation);
    a.elo+=step;b.elo-=step;a.games++;b.games++;
    if(score===1){a.wins++;b.losses++;}
    else if(score===0){a.losses++;b.wins++;}
    else {a.draws++;b.draws++;}
  }
  return {stats,seen,counted};
}
export function replay(profile){
  const {stats}=buildStats(profile.events,profile.config);
  for(const id of profile.candidateIds)if(!stats.has(id))stats.set(id,row(profile.config.initial));
  return stats;
}
export function ranked(profile){
  const stats=replay(profile);let n=0,prior=null;
  return profile.candidateIds.map(id=>({id,...stats.get(id)})).sort((a,b)=>{
    const mature=x=>x.games>=profile.config.minGames?2:x.games>0?1:0;
    return mature(b)-mature(a)||b.elo-a.elo||b.games-a.games||a.id.localeCompare(b.id);
  }).map((x,i)=>{
    const rated=x.games>=profile.config.minGames;
    if(rated&&(prior===null||Math.abs(prior-x.elo)>1e-8))n=i+1;
    if(rated)prior=x.elo;
    return {...x,rank:rated?n:null,winRate:x.games?x.wins/x.games:null,confidence:!x.games?'未评':!rated?'样本不足':x.games>=20?'较充分':x.games>=8?'积累中':'初步'};});
}
const pairKey=(a,b)=>a<b?a+'\x00'+b:b+'\x00'+a;
const choose=(list,r)=>list[Math.min(list.length-1,Math.floor(r()*list.length))];
export function nextPair(profile,{random=Math.random,stats:cachedStats}={}){
  if(profile.current)return [profile.current.a,profile.current.b];
  const ids=profile.candidateIds;
  need(ids.length>=2,'至少选择两首作品');
  if(ids.length===2)return random()<.5?[ids[0],ids[1]]:[ids[1],ids[0]];
  const core=buildStats(profile.events,profile.config),stats=cachedStats??core.stats;
  const initial=profile.config.initial,game=id=>stats.get(id)?.games??0,elo=id=>stats.get(id)?.elo??initial;
  let min=Infinity;
  for(const id of ids)min=Math.min(min,game(id));
  const early=core.counted<ids.length;
  const candidates=ids.filter(id=>game(id)===min||(!early&&game(id)===min+1&&random()<.20));
  const a=choose(candidates,random);
  const explore=early||random()<.18;
  let b,best=Infinity;
  const goal=ids.length>10&&!early?Math.min(100,Math.ceil(ids.length/5)):0;
  let boundary;
  if(goal&&!explore){const ratings=[];for(const id of ids){const s=stats.get(id);if(s?.games)ratings.push(s.elo);}if(ratings.length>=Math.ceil(ids.length*.6)){ratings.sort((x,y)=>y-x);boundary=ratings[goal-1];}}
  const tie=boundary!==undefined&&Math.abs(elo(a)-boundary)<70;
  for(const id of ids){
    if(id===a)continue;
    const repeats=core.seen.get(pairKey(a,id))??0;
    const cost=2.8*(game(id)-min)+4*repeats
      +(explore?random()*3:Math.abs(elo(a)-elo(id))/95+random()*.55)
      +(tie?Math.abs(elo(id)-boundary)/150:0);
    if(cost<best){best=cost;b=id;}
  }
  return random()<.5?[a,b]:[b,a];
}
export function setPair(profile,pair,{challenge=false}={}){
  const [a,b]=Array.isArray(pair)?pair:[pair?.a,pair?.b];
  const current=validPair({a,b,challenge});
  const allowed=new Set(profile.candidateIds);
  need(challenge?allowed.has(a)!==allowed.has(b):allowed.has(a)&&allowed.has(b),'对战不在评选范围');
  return {...profile,current,updatedAt:iso()};
}
export function recordVote(profile,outcome,{at=iso()}={}){
  need(profile.current&&outcomes.has(outcome)&&(at===null||date(at)),'没有可记录的有效对战');
  need(profile.events.length<MAX_EVENTS,'已达到此档案的记录上限，请导出完整备份');
  const event={...profile.current,outcome,at};
  return {...profile,events:[...profile.events,event],current:null,updatedAt:iso()};
}
export function undoVote(profile){
  const event=profile.events.at(-1);if(!event)return profile;
  let p={...profile,events:profile.events.slice(0,-1),current:null,updatedAt:iso()};
  try{p=setPair(p,[event.a,event.b],{challenge:event.challenge});}catch{}
  return p;
}
export function replacePool(profile,candidateIds,catalogVersion=profile.catalogVersion){
  const ids=[...validIds(candidateIds)];
  let next={...profile,candidateIds:ids,catalogVersion,current:null,updatedAt:iso()};
  if(profile.current){const {a,b,challenge}=profile.current;try{next=setPair(next,[a,b],{challenge});}catch{}}
  return next;
}
export function expandPool(profile,newIds,catalogVersion=profile.catalogVersion){
  need(Array.isArray(newIds)&&newIds.every(isId),'扩容作品 ID 无效');
  return replacePool(profile,[...new Set([...profile.candidateIds,...newIds])],catalogVersion);
}
export function migrateLegacy(raw,legacyIdMap,{bankId=LEGACY_BANK_ID,name='从七绝百强盲排迁入'}={}){
  const x=typeof raw==='string'?JSON.parse(raw):raw;
  need(plain(x)&&x.format==='qijue-blind-rank'&&x.version===1&&x.bankId===bankId,'不是受支持的旧版七绝存档或题库不匹配');
  const ids=Array.isArray(legacyIdMap)?legacyIdMap.slice(0,100):[];
  need(ids.length===100&&ids.every(isId)&&new Set(ids).size===100,'完整旧题库映射不可用');
  need(Array.isArray(x.rounds)&&Array.isArray(x.results)&&x.results.length<=200000&&x.rounds.length===Math.floor(x.results.length/50)+1,'旧版存档轮次不一致');
  for(const round of x.rounds){
    need(Array.isArray(round)&&round.length===50,'旧版对局数量异常');
    const all=new Set();
    for(const pair of round){need(Array.isArray(pair)&&pair.length===2&&pair.every(i=>Number.isInteger(i)&&i>=0&&i<100),'旧版作品编号无效');pair.forEach(i=>all.add(i));}
    need(all.size===100,'旧版轮次包含重复作品');
  }
  const convert=(v)=>v===1?'a':v===0?'b':v===.5?'draw':v==='skip'?'skip':null;
  const events=x.results.map((v,i)=>{
    const outcome=convert(v);need(outcome,'旧版投票无效');
    const [a,b]=x.rounds[Math.floor(i/50)][i%50];return {a:ids[a],b:ids[b],outcome,challenge:false,at:null};});
  const [a,b]=x.rounds.at(-1)[x.results.length%50];
  return validateProfile({...createProfile({name,candidateIds:ids,catalogVersion:'legacy-qijue-100-v1',filter:{genre:'七言绝句'}}),events,current:{a:ids[a],b:ids[b],challenge:false},...(date(x.updatedAt)?{updatedAt:x.updatedAt}:{})});
}
export function parseBackup(raw,legacyIdMap){
  need(typeof raw!=='string'||raw.length<=128*1024*1024,'导入文件过大');
  const x=typeof raw==='string'?JSON.parse(raw):raw;
  if(x?.format==='qijue-blind-rank')return [migrateLegacy(x,legacyIdMap)];
  need(plain(x)&&x.format===FORMAT&&x.version===VERSION,'不是有效的诗擂备份');
  if(!('profiles' in x))return [validateProfile(x)];
  need(Array.isArray(x.profiles)&&x.profiles.length>0&&x.profiles.length<=MAX_PROFILES,'备份中的档案数量无效');
  return x.profiles.map(validateProfile);
}
export function encodeBackup(profiles){
  const all=Array.isArray(profiles)?profiles:[profiles];
  need(all.length>0&&all.length<=MAX_PROFILES,'没有可导出的档案');
  return JSON.stringify({format:FORMAT,version:VERSION,exportedAt:iso(),profiles:all.map(validateProfile)},null,2);
}
