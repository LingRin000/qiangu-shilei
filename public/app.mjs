import * as E from './engine.mjs';
import * as D from './store.mjs';
import * as F from './format.mjs';
const $=id=>document.getElementById(id), root=new URL('./',location.href), ALL='全部';
const BOOK=new Map(), SHARDS=new Map(), PICKED=new Set(), INDEX=new Map(), METADATA=new Map(), BUCKETS=new Map();
const genreList=['五言绝句','七言绝句','五言律诗','七言律诗','排律','五言古诗','七言古诗','杂言古诗','乐府','歌行','诗经','楚辞','词','散曲','其他'];
const eraList=['先秦','两汉','魏晋南北朝','隋','唐','五代','宋','辽','金','元','明','清','近现代','待核实'];
const QUICK_PRESETS={
  qijue100:{genre:'七言绝句',era:ALL,size:'100',name:'七绝经典 · 100 首'},
  tang7lv100:{genre:'七言律诗',era:'唐',size:'100',name:'唐代七律 · 100 首'},
  songci100:{genre:'词',era:'宋',size:'100',name:'宋词经典 · 100 首'}
};
let manifest, legacyMap=[], presets=[], active=null, busy=false, exposed=false, list=[], limit=24, historyLimit=24, seed=Date.now()>>>0, pendingPearl=null, installPrompt, registration;
let searchSeq=0, searching=false, searchError='', searchRan=false;
const el=(tag,content,cls)=>{const e=document.createElement(tag);if(content!==undefined)e.textContent=content;if(cls)e.className=cls;return e};
function say(msg=''){$('notice').textContent=msg;$('notice').hidden=!msg}
function showPage(page){
  for(const p of ['setup','duel','rank','library','profiles','about'])$(p).hidden=p!==page;
  document.querySelectorAll('nav button').forEach(b=>b.dataset.page===page?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  if(page==='duel')renderDuel();if(page==='rank')refreshRank().catch(fail);if(page==='profiles')listProfiles().catch(fail);if(page==='library')renderWorks();
  window.scrollTo(0,0);
}
const fail=e=>{say(e?.message||String(e));if(active)$('save').textContent='未保存或操作未完成'};
function bind(id,fn){$(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(fail))}
const opts=($el,items)=>{$el.replaceChildren(...items.map(v=>{const o=el('option',v);o.value=v;return o}))};
const known=(a,b)=>[...new Set([...a,...b])];
const clean=s=>String(s??'').trim().normalize('NFC').toLowerCase();
const matches=(pattern,value)=>!pattern||clean(value).includes(clean(pattern));
const idsOf=x=>Array.isArray(x)?x.filter(v=>typeof v==='string'&&v.length<=160).slice(0,500):[];
const scopes=()=>{
  let f=filters();
  return manifest.shards.filter(s=>(!f.genre||!s.genres?.length||s.genres.includes(f.genre))&&(!f.era||!s.eras?.length||s.eras.includes(f.era)));
};
function rawFilters(){
  return {genre:$('genre').value===ALL?'':$('genre').value,era:$('era').value===ALL?'':$('era').value,author:$('author').value.trim(),theme:$('theme').value.trim(),meter:$('meter').value.trim()};
}
function filters(){
  return F.effectiveFilters(rawFilters());
}
function syncMeterVisibility(){
  $('meterLabel').hidden=!F.meterApplies($('genre').value);
}
const includes=(f,w)=>(!f.genre||w.genres?.includes(f.genre))&&(!f.era||f.era===w.era)&&matches(f.author,w.author)&&matches(f.theme,w.themes?.join('、'))&&matches(f.meter,w.meter);
function datURL(s){const u=new URL(s.path,root);if(u.origin!==root.origin||!u.pathname.startsWith(new URL('./data/',root).pathname))throw Error('题库索引的分块路径无效');u.searchParams.set('v',manifest.version);return u;}
async function shard(s){
  if(!SHARDS.has(s.path))SHARDS.set(s.path,(async()=>{const r=await fetch(datURL(s));if(!r.ok)throw Error('题库块无法读取；请联网或先下载该范围。');const arr=await r.json();if(!Array.isArray(arr))throw Error('题库块格式不正确');for(const w of arr)BOOK.set(w.id,w);return arr})().catch(e=>{SHARDS.delete(s.path);throw e}));
  return SHARDS.get(s.path);
}
async function collect(ss){
  const out=[];for(let i=0;i<ss.length;i+=6)out.push(...(await Promise.all(ss.slice(i,i+6).map(shard))).flat());
  return [...new Map(out.map(w=>[w.id,w])).values()];
}
const bucket=id=>Array.from(id).reduce((h,c)=>(Math.imul(31,h)+c.charCodeAt(0))>>>0,0)%32;
async function bucketMap(n){
  if(!BUCKETS.has(n))BUCKETS.set(n,fetch(datURL({path:'data/id-'+n+'.json'})).then(r=>{if(!r.ok)throw Error('作品索引块未下载');return r.json()}).catch(e=>{BUCKETS.delete(n);throw e}));
  return BUCKETS.get(n);
}
async function byIds(ids){
  let wanted=[...new Set(ids.filter(id=>id&&!BOOK.has(id)&&!retired(id)))];if(!wanted.length)return;
  const paths=new Set();
  await Promise.allSettled(wanted.map(async id=>{const n=(await bucketMap(bucket(id)))[id];if(Number.isInteger(n))paths.add(n)}));
  const batches=[...paths];for(let i=0;i<batches.length;i+=6)await Promise.allSettled(batches.slice(i,i+6).map(n=>shard(manifest.shards[n])));
}
function retired(id){return legacyMap.some(x=>x.id===id&&x.playable===false);}
async function metadata(s){
  if(!INDEX.has(s.path))INDEX.set(s.path,fetch(datURL({path:s.index})).then(r=>{if(!r.ok)throw Error('作品目录块未下载；请联网或下载该范围。');return r.json()}).then(ls=>{for(const w of ls)METADATA.set(w.id,w);return ls}).catch(e=>{INDEX.delete(s.path);throw e}));
  return INDEX.get(s.path);
}
async function getMeta(ss,f,minimum=Infinity){
  const out=[];for(let i=0;i<ss.length;i+=6){
    const blocks=await Promise.all(ss.slice(i,i+6).map(metadata));out.push(...blocks.flat().filter(w=>includes(f,w)));
    if(out.length>=minimum)break;
  }
  return out;
}
function validSize(){return $('size').value==='all'?Infinity:$('size').value==='custom'?Math.max(2,Math.min(10000,Number($('customSize').value)||2)):Number($('size').value)}
function seeded(a){
  let n=seed>>>0||1; const out=a.slice();
  for(let i=out.length-1;i>0;i--){n=(Math.imul(n,1664525)+1013904223)>>>0;const j=Math.floor(n/4294967296*(i+1));[out[i],out[j]]=[out[j],out[i]]}
  return out;
}
const display=id=>{const w=BOOK.get(id)??METADATA.get(id)??legacyMap.find(x=>x.id===id);return w?.title?'《'+w.title+'》 · '+w.author:id};
const count=p=>p?.events?.length??0;
const current=p=>p?.current;
function makePair(p){
  if(current(p))return p;
  return E.setPair(p,E.nextPair(p));
}
async function switchProfile(p){active=p;
 if(current(p)&&[p.current.a,p.current.b].some(retired)){
   const playable=p.candidateIds.filter(id=>!retired(id));
   if(playable.length>=2){const historical={...p,current:null};active=await D.saveProfile(makePair(E.replacePool(historical,playable,p.catalogVersion)));say('旧档历史已保留；未开放作品不再进入新对决。');}
 }
 await byIds([active.current?.a,active.current?.b]);exposed=false;pendingPearl=null;historyLimit=24;showPage('duel')}
async function change(fn){
  if(busy||!active)return;busy=true;renderDuel();
  try{const p=fn(active);active=await D.saveProfile(p);await byIds([active.current?.a,active.current?.b]);exposed=false;say();$('save').textContent='已保存到本机'}
  catch(e){say(e?.message||String(e));$('save').textContent='未确认写入，请检查档案后重试'}
  finally{busy=false;renderDuel()}
}
function renderVerseInto($target,work,fallbackText){
  $target.replaceChildren();
  $target.classList.remove('is-regular','is-ci','is-prose');
  const body=el('div',undefined,'verse-body');
  if(!work?.text){
    $target.classList.add('is-prose');
    body.append(el('p',fallbackText,'verse-line'));
    $target.append(body);
    return;
  }
  const formatted=F.formatVerse(work);
  $target.classList.add('is-'+formatted.mode);
  for(const line of formatted.lines){
    body.append(el('p',line.text,line.coupletBreak?'verse-line couplet-gap':'verse-line'));
  }
  $target.append(body);
}
function renderDuel(){
  const p=active,c=current(p);$('duelEmpty').hidden=!!c;$('duelArea').hidden=!c;
  $('duelMeta').textContent=F.formatDuelMeta(p,count(p));
  for(const key of ['showInfo','challenge','pause'])$(key).hidden=!c;
  if(!c)return;
  const a=BOOK.get(c.a),b=BOOK.get(c.b);
  renderVerseInto($('poemA'),a,'此作品的题库块尚未下载。');
  renderVerseInto($('poemB'),b,'此作品的题库块尚未下载。');
  $('poemA').scrollTop=$('poemB').scrollTop=0;
  for(const [label,w] of [['A',a],['B',b]]){$('info'+label).hidden=!exposed;$('info'+label).textContent=w?w.title+' · '+w.author+' · '+(w.era||'待核实'):'';}
  $('showInfo').textContent=exposed?'重新隐藏作品信息':'查看作品信息';
  $('challengeBanner').hidden=!c.challenge;
  for(const key of ['aWin','bWin','draw','skip'])$(key).disabled=busy||!a||!b;
  $('undo').disabled=busy||count(p)===0;
  $('challenge').disabled=busy;
  const target=$('lastPearl');target.replaceChildren();
  if(pendingPearl){
    target.append(el('span','上回遗珠：'+display(pendingPearl)+' '));
    if(!p.candidateIds.includes(pendingPearl)){const button=el('button','加入当前候选池','ghost sm');button.onclick=async()=>{if(confirm('加入这 1 首作品并保留全部历史投票？'))await change(p=>E.expandPool(p,[pendingPearl],manifest.version));};target.append(button);}
  }
}
const rowsFor=p=>[...E.replay(p).entries()].map(([id,s])=>({id,...s})).sort((a,b)=>Number(b.games>=3)-Number(a.games>=3)||Number(b.games>0)-Number(a.games>0)||b.elo-a.elo||b.games-a.games||a.id.localeCompare(b.id));
function tableRows(p){
  let place=0,prev=null;
  return rowsFor(p).map((r,i)=>{if(r.games>=3&&(prev===null||Math.abs(prev-r.elo)>1e-7)){place=i+1;prev=r.elo}return {...r,place:r.games>=3?place:null}});
}
const percent=r=>r.games?((r.wins/r.games)*100).toFixed(0)+'%':'—';
function eventParts(e){return [e.a??e.pair?.a??e.pair?.[0],e.b??e.pair?.b??e.pair?.[1],e.outcome??e.result,e.challenge??e.pair?.challenge]}
async function refreshRank(){
  const p=active;
  if(p){
    const n=$('rankLimit').value==='all'?Math.min(p.candidateIds.length,200):Number($('rankLimit').value);
    const ids=[...new Set([...tableRows(p).slice(0,n).map(r=>r.id),...p.events.slice(-300).flatMap(e=>[e.a,e.b])])];
    await byIds(ids);
  }
  renderRank();
}
function renderRank(){
  const p=active,c=$('ranking');c.replaceChildren();$('history').replaceChildren();$('insight').replaceChildren();$('moreHistory').hidden=true;
  if(!p){$('rankSummary').textContent='尚未选择评选档案。';return;}
  const rows=tableRows(p), show=$('rankLimit').value==='all'?Math.min(200,rows.length):Number($('rankLimit').value);
  const old=new Map(tableRows({...p,events:p.events.slice(0,Math.max(0,p.events.length-30))}).map(r=>[r.id,r.place]));
  $('rankSummary').textContent=p.name+' · '+rows.filter(r=>r.games>=3).length+' 首有试排名次。低于 3 场不编号；页面最多显示 200 首，导出可选全榜；样本不等同于统计置信区间。趋势为相比 30 条记录之前。';
  for(const r of rows.slice(0,show)){
    const tr=el('tr'),w=BOOK.get(r.id), before=old.get(r.id);
    const trend=r.place&&before?String(before-r.place):'—';
    for(const [i,k] of [r.place??'—',w?w.title+' · '+w.author:r.id,r.games?r.elo.toFixed(1):'—',percent(r)+'／'+r.games,trend].entries())tr.append(el('td',k,i===1?'rank-work':''));
    c.append(tr);
  }
  const label={a:'甲胜',b:'乙胜',draw:'平局',skip:'跳过',1:'甲胜',0:'乙胜',0.5:'平局'};
  for(const e of p.events.slice(-historyLimit).reverse()){const [a,b,o,ch]=eventParts(e);const reveal=$('historyReveal').checked; $('history').append(el('li',(ch?'遗珠 · ':'')+(label[o]??o??'')+(reveal?' · '+display(a)+' / '+display(b):'')));}
  $('moreHistory').hidden=p.events.length<=historyLimit;
  const group=[['诗人','author'],['朝代','era'],['体裁','genres'],['题材','themes']];
  for(const [name,key] of group){
    const tally=new Map();let sample=0;
    for(const e of p.events){const [a,b,o,ch]=eventParts(e);const w=BOOK.get(o==='a'||o===1?a:o==='b'||o===0?b:'');if(ch||!w||!w[key]?.length)continue;sample++;
      for(const k of [].concat(w[key]))tally.set(k,(tally.get(k)||0)+1);
    }
    $('insight').append(el('p',name+' · '+(sample?[...tally].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,v])=>k+' '+v).join('、')+'（'+sample+' 场有标签的胜局）':'暂无足够的标签样本')));
  }
}
function updateSearchState(){
  if(searching){$('searchState').textContent='正在检索题库…';return;}
  if(searchError){$('searchState').textContent='检索失败：'+searchError;return;}
  if(!searchRan){$('searchState').textContent='输入作者、题目或词牌后点击检索，或直接检索当前开擂范围。 · 已勾选 '+PICKED.size+' 首';return;}
  if(!list.length){$('searchState').textContent='未找到匹配作品（可放宽开擂范围筛选） · 已勾选 '+PICKED.size+' 首';return;}
  $('searchState').textContent='检索结果 '+list.length+' 首 · 已勾选 '+PICKED.size+' 首';
}
function renderWorks(){
  updateSearchState();$('works').replaceChildren();
  for(const w of list.slice(0,limit)){
    const d=el('details',undefined,'entry'), sum=el('summary',w.title+' · '+w.author+' · '+w.era);
    const label=el('label','纳入自定义候选池'), check=el('input');check.type='checkbox';check.checked=PICKED.has(w.id);
    check.onchange=()=>{if(check.checked)PICKED.add(w.id);else PICKED.delete(w.id);updateSearchState()};
    label.prepend(check);const detail=el('p',BOOK.get(w.id)?.text??'正在打开正文…','fulltext');d.addEventListener('toggle',async()=>{if(d.open){await byIds([w.id]);detail.textContent=BOOK.get(w.id)?.text??'此题库块未下载。';}});d.append(sum,detail,el('p',[...w.genres,w.status].filter(Boolean).join(' · '),'muted'));
    const source=typeof w.source==='string'?w.source:w.source?.path??w.source?.name??w.source?.id;
    if(source)d.append(el('p','来源：'+source,'muted'));d.append(label);$('works').append(d);
  }
  $('moreWorks').hidden=list.length<=limit;
}
async function listProfiles(){
  const profiles=await D.listProfiles(), region=$('profileList');region.replaceChildren();
  if(!profiles.length)region.append(el('p','本机暂无档案。','muted'));
  for(const p of profiles){
    const row=el('div',undefined,'entry'), buttons=el('div',undefined,'row');row.append(el('strong',p.name),el('p',F.formatProfileMeta(p,count(p)),'muted'));
    const resume=el('button','继续评选','primary'), del=el('button','删除档案','danger');
    resume.onclick=()=>switchProfile(p).catch(fail);del.onclick=async()=>{if(!confirm('永久删除「'+p.name+'」？如需保留，请先导出备份。'))return;try{await D.deleteProfile(p.id,p.revision);if(active?.id===p.id)active=null;await listProfiles();}catch(e){fail(e)}};
    buttons.append(resume,del);row.append(buttons);region.append(row);
  }
}
function download(data,name,type){
  const a=el('a'),url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500);
}
async function copy(v){await navigator.clipboard.writeText(v);say('链接已复制。')}
function sharedUrl(){
  const u=new URL('./',location.href);const data={v:1,f:filters(),size:$('size').value,custom:validSize()===Infinity?null:validSize(),seed};
  if($('selection').value==='picked') { if(PICKED.size>500)throw Error('自定义候选池超过 500 首，建议分享筛选设置或导出作品 ID。');data.ids=[...PICKED]; }
  // Fragment is not sent to the static host. It contains no profile name, ranking or votes.
  u.hash='arena='+encodeURIComponent(JSON.stringify(data));return u.href;
}
function readShared(){
  if(!location.hash.startsWith('#arena='))return;
  try{const raw=location.hash.slice(7);if(raw.length>120000)throw Error();const x=JSON.parse(decodeURIComponent(raw));if(x.v!==1)throw Error();
    for(const k of ['genre','era','author','theme','meter'])if(typeof x.f?.[k]==='string'&&x.f[k].length<=100)$(k).value=x.f[k]||(['genre','era'].includes(k)?ALL:'');
    if([...$('size').options].some(o=>o.value===x.size))$('size').value=x.size;
    if(Number.isSafeInteger(x.custom)&&x.custom>=2)$('customSize').value=x.custom;
    if(Number.isSafeInteger(x.seed))seed=x.seed>>>0;
    for(const id of idsOf(x.ids))PICKED.add(id);if(PICKED.size)$('selection').value='picked';
    $('customLabel').hidden=$('size').value!=='custom';
    syncMeterVisibility();
    $('moreFilters').open=F.hasAdvancedFilters(filters());
    say('已载入分享设置，确认后可创建新的本地评选。');
  }catch{say('分享设置无法读取。')}
}
function formatBackup(p){const data=E.encodeBackup(p);download(data,'qijue-arena-backup.json','application/json')}
async function dumpRank(kind){
  if(!active)throw Error('请先选择评选。');
  const rows=tableRows(active), visible=$('rankLimit').value==='all'?rows:rows.slice(0,Number($('rankLimit').value));
  if(visible.length<=200)await byIds(visible.map(r=>r.id));else await getMeta(manifest.shards,{},Infinity);
  const title='千古诗擂 · 个人榜单';
  if(kind==='png'){
    const sample=visible.filter(r=>r.place).slice(0,20);if(!sample.length)throw Error('暂时没有达到试排名次门槛的作品。');
    const cnv=el('canvas');cnv.width=960;cnv.height=200+sample.length*55;const c=cnv.getContext('2d');
    c.fillStyle='#f4efe5';c.fillRect(0,0,cnv.width,cnv.height);c.fillStyle='#244f46';c.font='bold 56px sans-serif';c.fillText(title,55,88);
    c.font='24px sans-serif';c.fillText('仅代表个人投票 · '+active.events.length+' 场记录',55,136);c.font='29px sans-serif';
    sample.forEach((r,i)=>c.fillText(r.place+'. '+display(r.id).slice(0,29)+'  '+r.elo.toFixed(1),55,194+i*55));
    cnv.toBlob(blob=>{if(blob)download(blob,'千古诗擂-个人榜.png','image/png')});return;
  }
  const values=visible.map(r=>[r.place??'',(BOOK.get(r.id)??METADATA.get(r.id))?.title??r.id,(BOOK.get(r.id)??METADATA.get(r.id))?.author??'',r.games?r.elo.toFixed(2):'',r.wins,r.draws,r.losses,r.games]);
  const header=['名次','作品','作者','Elo','胜','平','负','样本'];
  const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
  if(kind==='csv')download('\uFEFF'+[header,...values].map(r=>r.map(quote).join(',')).join('\r\n'),'千古诗擂-个人榜.csv','text/csv;charset=utf-8');
  else download('# '+title+'\n\n'+[header,header.map(()=> '---'),...values].map(r=>'| '+r.map(x=>String(x).replaceAll('|','\\|')).join(' | ')+' |').join('\n'),'千古诗擂-个人榜.md','text/markdown;charset=utf-8');
}
async function createProfile(){
  if(!manifest)throw Error('题库尚未就绪。');
  const button=$('create'), presetButtons=[...document.querySelectorAll('.preset-card')];
  button.disabled=true;presetButtons.forEach(b=>b.disabled=true);
  try {
    const f=filters(), picked=$('selection').value==='picked';
    let candidates;
    if(picked){const checked=await Promise.all([...PICKED].map(async id=>{try{return Number.isInteger((await bucketMap(bucket(id)))[id])?id:null;}catch{return null;}}));candidates=checked.filter(Boolean);}
    else{
      const howMany=validSize();
      const allowed=new Set(scopes().map(s=>s.path));
      const prioritized=[];
      const seen=new Set();
      if(Number.isFinite(howMany)&&presets.length){
        for(const layer of presets){
          if(prioritized.length>=howMany)break;
          const ids=(layer?.ids??[]).filter(id=>id&&!seen.has(id));
          if(!ids.length)continue;
          const grouped=new Map();
          for(const id of ids){const b=bucket(id);if(!grouped.has(b))grouped.set(b,[]);grouped.get(b).push(id);}
          const layerMap=new Map();
          await Promise.allSettled([...grouped].map(async ([b,bids])=>{
            const map=await bucketMap(b);
            for(const id of bids)if(allowed.has(manifest.shards[map[id]]?.path))layerMap.set(id,manifest.shards[map[id]]);
          }));
          for(const id of seeded([...layerMap.keys()])){
            if(prioritized.length>=howMany)break;
            if(seen.has(id))continue;
            const meta=(await metadata(layerMap.get(id))).find(w=>w.id===id);
            if(meta&&includes(f,meta)){seen.add(id);prioritized.push(id);}
          }
        }
      }
      candidates=prioritized.slice();
      if(candidates.length<howMany){
        const remaining=howMany-candidates.length, pool=await getMeta(seeded(scopes()),f,remaining===Infinity?Infinity:remaining+candidates.length);
        const fallback=seeded(pool).map(w=>w.id).filter(id=>!seen.has(id));
        candidates=F.selectTieredCandidates([candidates],fallback,howMany,xs=>xs);
      }
    }
    if(candidates.length<2)throw Error('当前范围少于 2 首，换个筛选条件或再勾选一首。');
    let p=E.createProfile({name:$('profileName').value.trim()||((f.genre||f.era||'跨体裁')+' · '+candidates.length+' 首'),candidateIds:candidates,filter:f,catalogVersion:manifest.version});
    p=await D.saveProfile(makePair(p));await switchProfile(p);
    if(!picked&&Number.isFinite(validSize())&&candidates.length<validSize())say('这个范围不足 '+validSize()+' 首，已按实际 '+candidates.length+' 首创建。');
    else say();
  }finally{button.disabled=false;presetButtons.forEach(b=>b.disabled=false);}
}
async function launchPreset(key){
  const spec=QUICK_PRESETS[key];if(!spec||!manifest)return;
  $('genre').value=spec.genre;$('era').value=spec.era;$('size').value=spec.size;
  $('selection').value='pool';$('author').value='';$('theme').value='';$('meter').value='';
  $('profileName').value=spec.name;$('customLabel').hidden=true;
  syncMeterVisibility();
  await createProfile();
}
function wire(){
  for(const b of document.querySelectorAll('nav button'))b.onclick=()=>showPage(b.dataset.page);
  for(const b of document.querySelectorAll('.preset-card'))b.addEventListener('click',()=>Promise.resolve().then(()=>launchPreset(b.dataset.preset)).catch(fail));
  bind('create',createProfile);bind('shareSettings',()=>copy(sharedUrl()));bind('shareHome',()=>copy(root.href));
  $('genre').onchange=syncMeterVisibility;
  $('size').onchange=()=>{$('customLabel').hidden=$('size').value!=='custom'};
  for(const [name,o] of [['aWin','a'],['bWin','b'],['draw','draw'],['skip','skip']])bind(name,async()=>{
    const p=active;if(!p||busy)return;const c=current(p);if(c?.challenge){pendingPearl=[c.a,c.b].find(x=>!p.candidateIds.includes(x))??null;}
    await change(p=>makePair(E.recordVote(p,o)));
  });
  bind('undo',()=>change(p=>makePair(E.undoVote(p))));bind('pause',()=>showPage('profiles'));bind('showInfo',()=>{exposed=!exposed;renderDuel()});
  bind('challenge',async()=>{
    if(!active||busy)return;if(current(active)?.challenge){await change(p=>makePair({...p,current:null}));return;}
    const f=active.filter??{},raw=manifest.shards.filter(s=>(!f.genre||!s.genres?.length||s.genres.includes(f.genre))&&(!f.era||!s.eras?.length||s.eras.includes(f.era)));
    const outside=(await getMeta(seeded(raw),f,active.candidateIds.length+30)).filter(w=>!active.candidateIds.includes(w.id));
    if(!outside.length)throw Error('当前范围没有可作为遗珠的池外作品。');
    const a=outside[Math.floor(Math.random()*outside.length)].id,b=active.candidateIds[Math.floor(Math.random()*active.candidateIds.length)];
    await change(p=>E.setPair(p,Math.random()<.5?[a,b]:[b,a],{challenge:true}));
  });
  bind('searchGo',async()=>{
    if(!manifest)throw Error('题库尚未就绪。');
    const seq=++searchSeq, q=$('search').value.trim(), f=filters();
    searching=true;searchError='';searchRan=true;
    $('searchGo').disabled=true;$('works').setAttribute('aria-busy','true');
    updateSearchState();
    try{
      const rows=(await getMeta(scopes(),f)).filter(w=>!q||[w.title,w.author,w.meter].some(x=>matches(q,x)));
      if(seq!==searchSeq)return;
      list=rows;limit=24;searching=false;renderWorks();
    }catch(e){
      if(seq!==searchSeq)return;
      searching=false;
      searchError=navigator.onLine?(e?.message||'请稍后重试'):'当前离线，且该范围索引尚未下载';
      updateSearchState();
    }finally{
      if(seq===searchSeq){
        searching=false;
        $('searchGo').disabled=false;
        $('works').setAttribute('aria-busy','false');
      }
    }
  });
  $('search').onkeydown=e=>{if(e.key==='Enter')$('searchGo').click()};
  bind('moreWorks',()=>{limit+=24;renderWorks()});bind('usePicked',()=>{$('selection').value='picked';showPage('setup')});
  bind('expand',async()=>{
    if(!active)throw Error('请先选择一个评选档案。');const add=[...PICKED].filter(id=>!active.candidateIds.includes(id));
    if(!add.length)throw Error('未勾选可以加入的作品。');if(confirm('加入 '+add.length+' 首并保留已有记录？'))await change(p=>E.expandPool(p,add,manifest.version));
  });
  $('rankLimit').onchange=()=>refreshRank().catch(fail);$('historyReveal').onchange=renderRank;
  bind('moreHistory',()=>{historyLimit+=24;renderRank()});
  for(const t of ['csv','md','png'])bind(t,()=>dumpRank(t));
  bind('export',()=>{if(!active)throw Error('请先从档案中选择一场。');formatBackup([active]);});
  bind('exportAll',async()=>{const a=await D.listProfiles();if(!a.length)throw Error('没有可备份的档案。');formatBackup(a)});
  bind('exportAnon',()=>{if(!active)throw Error('请先选择一场评选。');
    download(JSON.stringify({format:'qijue-anonymous-events',version:1,catalogVersion:active.catalogVersion,events:active.events.map(e=>{const [a,b,outcome,challenge]=eventParts(e);return {a,b,outcome,challenge:!!challenge}})},null,2),'qijue-anonymous-events.json','application/json');
  });
  bind('import',()=>$('file').click());$('file').onchange=async()=>{
    const file=$('file').files[0];$('file').value='';if(!file)return;
    try{if(file.size>32*1024*1024)throw Error('备份超过 32 MiB。');const raw=await file.text();let legacy=[];
      if(JSON.parse(raw)?.format==='qijue-blind-rank'){for(const w of legacyMap)legacy[w.legacyIndex]=w.id;}
      const profiles=E.parseBackup(raw,legacy).map(p=>{const allowed=p.candidateIds.filter(id=>!retired(id));return allowed.length>=2&&allowed.length!==p.candidateIds.length?makePair(E.replacePool({...p,current:null},allowed,p.catalogVersion)):p;});if(!confirm('导入 '+profiles.length+' 个档案为新副本，不会覆盖现有档案。确认？'))return;
      const result=await D.importProfiles(profiles);showPage('profiles');say('已导入 '+(Array.isArray(result)?result.length:profiles.length)+' 个档案。');
    }catch(e){fail(e)}
  };
  for(const [id,key] of [['themeMode','mode'],['font','font']]){
    try{const v=localStorage.getItem('qijue-pref-'+key);if(v)$(id).value=v}catch{}
    document.documentElement.dataset[key]=$(id).value;
    $(id).onchange=()=>{const v=$(id).value;document.documentElement.dataset[key]=v;try{localStorage.setItem('qijue-pref-'+key,v)}catch{}};
  }
}
function pwa(){
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false});
  bind('install',async()=>{if(installPrompt){const t=installPrompt;installPrompt=null;$('install').hidden=true;await t.prompt()}});
  if(!('serviceWorker'in navigator)||!isSecureContext){$('pwaStatus').textContent='此环境不支持 PWA。';return;}
  const info=()=>$('pwaStatus').textContent=navigator.onLine?'离线页面已就绪；完整候选范围请按需下载。':'当前离线；可继续使用已下载题库。';
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>{
    registration=r;
    const update=()=>{$('applyUpdate').hidden=!r.waiting;if(r.active)info()};
    update();r.addEventListener('updatefound',()=>r.installing?.addEventListener('statechange',update));
    addEventListener('online',info);addEventListener('offline',info);
    let applying=false;
    bind('applyUpdate',()=>{if(r.waiting&&!busy){applying=true;r.waiting.postMessage('ACTIVATE_APP_UPDATE');}});
    navigator.serviceWorker.addEventListener('controllerchange',()=>{if(applying)location.reload()});
  }).catch(()=>{$('pwaStatus').textContent='离线页面暂未准备好。'});
  bind('pin',async()=>{
    if(!manifest||!registration?.active)throw Error('请先联网等离线页面准备好。');
    if(!navigator.onLine)throw Error('下载题库需要联网。');
    const ss=scopes(),urls=[...ss.flatMap(s=>[datURL(s).href,datURL({path:s.index}).href]),...Array.from({length:manifest.lookupBuckets},(_,i)=>datURL({path:'data/id-'+i+'.json'}).href)], cache=await caches.open('qijue-books:'+new URL('./',location.href).pathname);
    $('pin').disabled=true;try{
      for(let i=0;i<urls.length;i+=6){await cache.addAll(urls.slice(i,i+6));$('setupHint').textContent='下载题库 '+Math.min(i+6,urls.length)+'／'+urls.length+' 块';}
      if((await Promise.all(urls.map(u=>cache.match(u)))).some(x=>!x))throw Error('部分题库无法验证，稍后联网重试。');
      say('已缓存 '+urls.length+' 块，可离线使用。设备清理浏览器数据后需要重新下载。');
    }finally{$('pin').disabled=false}
  });
}
async function init(){
  wire();pwa();$('create').disabled=true;
  const r=await fetch('./data/manifest.json');if(!r.ok)throw Error('题库目录无法读取。');manifest=await r.json();
  const rf=await fetch('./data/presets.json').catch(()=>null);if(rf?.ok){const p=await rf.json();presets=Array.isArray(p)?p:(p.strata||p.tiers||p.presets||[]);}
  const legacy=await fetch('./data/legacy-map.json').catch(()=>null);if(legacy?.ok)legacyMap=(await legacy.json()).items||[];
  opts($('genre'),[ALL,...known(genreList,manifest.shards.flatMap(s=>s.genres||[]))]);opts($('era'),[ALL,...known(eraList,manifest.shards.flatMap(s=>s.eras||[]))]);
  syncMeterVisibility();
  $('catalogLine').textContent='已开放 '+manifest.total+' 首 · 题库 '+manifest.version;
  const stat=$('stats');stat.replaceChildren(el('span','实际收录 '+manifest.total+' 首，'+manifest.shards.length+' 个按需加载的数据块。'));
  for(const [label,o] of [['朝代',manifest.stats?.byEra??manifest.stats?.eras],['体裁',manifest.stats?.byGenre??manifest.stats?.genres]]){
    if(o&&!Array.isArray(o)&&typeof o==='object')stat.append(el('br'),el('span',label+'：'+Object.entries(o).map(([k,v])=>k+' '+v).join('、')));
  }
  $('presetStatus').textContent='候选池按「传天下 → 镇国 → 鸣州 → 出县」四档优先抽取（以传世度为第一优先、兼顾文学性）；同层内随机抽选，入池后一律同分 1500 起步，不参与个人 Elo。';
  $('presetList').replaceChildren();
  for(const p of presets.slice(0,20))if(p?.label||p?.description)$('presetList').append(el('p',[p.label+(p.ids?.length?'（'+p.ids.length+' 首）':''),p.description].filter(Boolean).join('：')));
  $('presetList').append(el('p','出县（第四优先）：全库其余全部作品，在耗尽前三档后自动随机补齐。'));
  $('create').disabled=false;readShared();addEventListener('hashchange',()=>{if(location.hash.startsWith('#arena=')){PICKED.clear();$('selection').value='pool';readShared();showPage('setup');}});await listProfiles();
}
init().catch(e=>{fail(e);$('catalogLine').textContent='题库或本地档案未完全就绪。'});
