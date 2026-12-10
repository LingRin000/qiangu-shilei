import test from 'node:test';
import assert from 'node:assert/strict';
import * as e from '../public/engine.mjs';
const iso='2026-12-10T00:00:00.000Z';
const IDs=Array.from({length:100},(_,i)=>`w-${i}`);
const cast=(p,a,b,o,challenge=false)=>e.recordVote(e.setPair(p,[a,b],{challenge}),o,{at:iso});
test('Elo exact transfer, draw, skip, replay, undo restores pending pair',()=>{
  let p=e.createProfile({candidateIds:IDs.slice(0,3)});p=cast(p,'w-0','w-1','a');
  let s=e.replay(p);assert.equal(s.get('w-0').elo,1516);assert.equal(s.get('w-1').elo,1484);
  p=cast(p,'w-0','w-2','skip');assert.equal(e.replay(p).get('w-0').games,1);
  p=cast(p,'w-1','w-2','draw');assert.equal(e.replay(p).get('w-1').draws,1);
  const undo=e.undoVote(p);assert.equal(undo.events.length,2);assert.deepEqual(undo.current,{a:'w-1',b:'w-2',challenge:false});
  assert.deepEqual(e.replay(e.recordVote(undo,'draw',{at:iso})),e.replay(p));
  assert.ok(e.ranked(p).every(r=>r.rank===null));
});
test('challenge does not alter formal rating or change membership, expansion adds equal initial rating',()=>{
  let p=cast(e.createProfile({candidateIds:['w-0','w-1']}),'w-0','w-1','a');
  p=cast(p,'w-99','w-0','a',true);
  assert.equal(e.replay(p).get('w-0').elo,1516);assert.ok(!p.candidateIds.includes('w-99'));
  const expanded=e.expandPool(p,['w-99'],'new');assert.equal(expanded.events.length,2);assert.equal(e.replay(expanded).get('w-99').elo,1500);
  assert.equal(e.replay(e.replacePool(expanded,['w-0','w-99'])).get('w-0').elo,1516);
});
test('legacy preserves exact Elo, skipped fights and pending pair, validates rounds',()=>{
  const pairs=Array.from({length:50},(_,i)=>[i*2,i*2+1]);
  const raw={format:'qijue-blind-rank',version:1,bankId:e.LEGACY_BANK_ID,rounds:[pairs],results:[1,.5,'skip',0],updatedAt:iso};
  const p=e.migrateLegacy(raw,IDs);assert.deepEqual(p.events.map(x=>x.outcome),['a','draw','skip','b']);assert.equal(p.events[0].at,null);
  assert.deepEqual(p.current,{a:'w-8',b:'w-9',challenge:false});
  assert.equal(e.replay(p).get('w-0').elo,1516);assert.equal(e.replay(p).get('w-7').elo,1516);
  assert.throws(()=>e.migrateLegacy({...raw,bankId:'other'},IDs));assert.throws(()=>e.migrateLegacy({...raw,results:[{}]},IDs));
});
test('versioned backup retained exactly; malformed outcomes, revisions and duplicated pool IDs rejected',()=>{
 const a=e.createProfile({candidateIds:['a','b','c'],filter:{era:'唐'}});const b=cast(a,'a','b','a');
 assert.deepEqual(e.parseBackup(e.encodeBackup([a,b])),[a,b]);
 assert.throws(()=>e.validateProfile({...b,version:2}));assert.throws(()=>e.validateProfile({...b,revision:-1}));
 assert.throws(()=>e.validateProfile({...b,candidateIds:['a','a']}));assert.throws(()=>e.validateProfile({...b,current:{a:'unknown',b:'a',challenge:false}}));
});
test('deterministic simulation: exposure, ranking signal, finite scores, mass conservation',()=>{
 let seed=551;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 let p=e.createProfile({candidateIds:IDs});
 for(let i=0;i<900;i++){
   const [a,b]=e.nextPair(p,{random});
   const ia=Number(a.slice(2)),ib=Number(b.slice(2));
   const winA=random()<1/(1+10**((ia-ib)/30));
   p=cast(p,a,b,winA?'a':'b');
 }
 const s=[...e.replay(p).values()];
 assert.ok(s.every(x=>Number.isFinite(x.elo)&&x.games>=9));assert.equal(s.reduce((a,b)=>a+b.games,0),1800);
 assert.ok(Math.abs(s.reduce((a,b)=>a+b.elo,0)-150000)<.00001);
 const top=e.ranked(p).slice(0,10).map(x=>Number(x.id.slice(2)));assert.ok(top.reduce((a,b)=>a+b,0)/10<17);
});
test('large candidate pool picks two distinct IDs without materializing combinations',()=>{
 const ids=Array.from({length:100000},(_,i)=>'id'+i);
 const p=e.createProfile({candidateIds:ids});
 const pair=e.nextPair(p);assert.equal(new Set(pair).size,2);assert.ok(pair.every(x=>ids.includes(x)));
});
