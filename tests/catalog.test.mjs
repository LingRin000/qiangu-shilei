import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read,statSync} from 'node:fs';
const json=x=>JSON.parse(read(x,'utf8'));
test('actual corpus counts, unique IDs, separate indexes, old-save mapping and offline core',()=>{
 const m=json('dist/data/manifest.json'), ids=new Set(), byGenre=Object.create(null);
 for(const [i,s] of m.shards.entries()){
  const w=json('dist/'+s.path), z=json('dist/'+s.index);
  assert.equal(w.length,s.count);assert.deepEqual(z.map(x=>x.id),w.map(x=>x.id));
  assert.ok(statSync('dist/'+s.path).size<110000);assert.ok(z.every(x=>!('text'in x)));
  for(const x of w){assert.ok(!ids.has(x.id));assert.ok(x.text&&x.title&&x.author);ids.add(x.id);
   for(const g of x.genres)byGenre[g]=(byGenre[g]??0)+1;
  }
 }
 assert.equal(ids.size,m.total);assert.deepEqual({...byGenre},m.stats.byGenre);
 assert.equal(m.lookupBuckets,32);
 const legacy=json('dist/data/legacy-map.json').items;assert.equal(legacy.length,100);
 assert.equal(legacy.filter(x=>ids.has(x.id)).length,99);assert.equal(legacy.filter(x=>!x.playable).length,1);
 const p=json('dist/data/presets.json');assert.ok(p.strata.every(t=>t.ids.every(id=>ids.has(id))));
 const sw=read('dist/sw.js','utf8');assert.doesNotMatch(sw,/indexedDB|localStorage/);assert.match(sw,/ACTIVATE_APP_UPDATE/);
});
