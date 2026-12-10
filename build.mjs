import {cp,readFile,readdir,rm,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const files=(await readdir('public',{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>(x.parentPath??x.path)+'/'+x.name).sort();
const hash=createHash('sha256');for(const f of files){hash.update(f);hash.update(await readFile(f));}
const build=hash.digest('hex').slice(0,16);
await rm('dist',{recursive:true,force:true});await cp('public','dist',{recursive:true});await mkdir('dist/docs',{recursive:true});
for(const f of ['SOURCES.md','DATA.md','METHOD.md'])await cp('docs/'+f,'dist/docs/'+f);
const manifest=JSON.parse(await readFile('dist/data/manifest.json','utf8'));
const buckets=Array.from({length:32},()=>Object.create(null));
const bucket=id=>Array.from(id).reduce((h,c)=>(Math.imul(31,h)+c.charCodeAt(0))>>>0,0)%32;
for(const [i,s] of manifest.shards.entries()){
  const entries=JSON.parse(await readFile('dist/'+s.path,'utf8'));
  s.index='data/index-'+i+'.json';
  const meta=entries.map(w=>{
    buckets[bucket(w.id)][w.id]=i;
    return {id:w.id,title:w.title,author:w.author,era:w.era,meter:w.meter,themes:w.themes,status:w.status,genres:w.genres};
  });
  await writeFile('dist/'+s.index,JSON.stringify(meta));
}
manifest.lookupBuckets=buckets.length;
for(const [i,b] of buckets.entries())await writeFile('dist/data/id-'+i+'.json',JSON.stringify(b));
await writeFile('dist/data/manifest.json',JSON.stringify(manifest));
const shell=['./index.html','./style.css?v='+build,'./app.mjs?v='+build,'./format.mjs','./insight.mjs','./engine.mjs','./store.mjs','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable.png','./data/manifest.json','./data/presets.json','./data/tags.json','./data/notes.json','./data/legacy-map.json'];
for(const f of ['index.html','sw.js'])await writeFile('dist/'+f,(await readFile('dist/'+f,'utf8')).replaceAll('__BUILD__',build).replace('__SHELL_FILES__',JSON.stringify(shell)));
await writeFile('dist/.nojekyll','');
console.log('built '+build);
