#!/usr/bin/env python3
"""Deterministically generate text-only public data from pinned local snapshots."""
import collections as c
import ctypes as t
from ctypes.util import find_library
import hashlib, json, re, unicodedata as u
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW, OUT = ROOT/'raw', ROOT/'public/data'
VERSION = '2026-12-10.1'
PIN = 'b8594f81a89752241442f2ce267d6f66f96704ee'
ORDER = ['七言绝句','五言绝句','七言律诗','五言律诗','词','排律','五言古诗','七言古诗','杂言古诗','乐府','歌行','诗经','楚辞','散曲','其他']
FORMS = {(4,5):'五言绝句',(4,7):'七言绝句',(8,5):'五言律诗',(8,7):'七言律诗'}

def simplify_batch(values):
    # Use ICU instead of browser-dependent translation. Fail clearly if absent.
    libname = find_library('icui18n')
    if not libname: raise SystemExit('需要安装 ICU（libicui18n；例如 Debian 所带 libicu）')
    lib = t.CDLL(libname)
    suffix = re.search(r'\.(\d+)(?:\.|$)',libname)
    def f(name,args,ret):
        fn = getattr(lib,name,None) or getattr(lib,name+'_'+suffix[1])
        fn.argtypes,fn.restype=args,ret
        return fn
    I,P,C=t.c_int32,t.c_void_p,t.c_char_p
    PI=t.POINTER(I)
    op=f('utrans_openU',[P,I,I,P,I,P,PI],P)
    trans=f('utrans_transUChars',[P,P,PI,I,I,PI,PI],None)
    close=f('utrans_close',[P],None)
    codec='utf-16-le' if __import__('sys').byteorder=='little' else 'utf-16-be'
    label='Traditional-Simplified'.encode(codec)
    err=I()
    handle=op(label,len(label)//2,0,None,0,None,t.byref(err))
    if not handle or err.value>0: raise SystemExit(f'ICU 转写初始化失败：{err.value}')
    try:
        for i in range(0,len(values),512):
            batch=values[i:i+512]
            raw='\u001f'.join(batch).encode(codec)
            n=I(len(raw)//2); end=I(n.value); cap=n.value*2+64
            buf=t.create_string_buffer(raw,cap*2); err=I()
            trans(handle,buf,t.byref(n),cap,0,t.byref(end),t.byref(err))
            if err.value>0: raise SystemExit(f'ICU 转写失败：{err.value}')
            result=buf.raw[:n.value*2].decode(codec).split('\u001f')
            if len(result)!=len(batch): raise ValueError('transformation damaged delimiter')
            yield from result
    finally: close(handle)

def normalized(text):
    return ''.join(ch for ch in u.normalize('NFKC',text) if u.category(ch)[0] in 'LN')

def clean(text):
    return re.sub(r'[ \t\u3000]+',' ',re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]','',str(text or ''))).strip()

def paragraphs(lines):
    if isinstance(lines,str): lines=lines.splitlines()
    if not isinstance(lines,list): return ''
    return '\n'.join(y for x in lines if isinstance(x,str) and (y:=clean(x)))

def infer(text):
    # This is line length only, never confirmation of tonality, rhyme or parallelism.
    lines=[normalized(x) for x in re.split(r'[，。！？、；：,.;:!?\n]+',text) if normalized(x)]
    sizes={len(line) for line in lines}
    if len(sizes)==1 and (len(lines),next(iter(sizes))) in FORMS:
        return FORMS[(len(lines),next(iter(sizes)))]
    return '其他'

def write(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')

def legacy():
    lines=(RAW/'prototype-seed.txt').read_text(encoding='utf8').splitlines()
    other={'唐珙':'元末明初','龚自珍':'清','元好问':'金','于谦':'明','王冕':'元末明初','郑燮':'清','王士禛':'清','鲁迅':'近现代'}
    song='苏轼 王安石 陆游 朱熹 志南 赵师秀 林升 叶绍翁 杨万里 曾几 秦观'.split()
    assert len(lines)==100
    for i,line in enumerate(lines):
        if line.startswith('# reserved:'): continue
        author,title,text=line.split('|',2)
        text=re.sub(r'([。！？])(?=.)',r'\1\n',text)
        r=dict(title=title,author=author,era=other.get(author,'宋' if author in song else '唐'),text=text,
               source='原型百首七绝（没有逐篇底本）',genres=['七言绝句'],legacyIndex=i,id=f'legacy-qijue-{i:03}',
               status='原型分类；文本待核',rawRef=f'prototype.html#poemData:{i+1}')
        yield r

def upstream():
    base=RAW/'chinese-poetry'
    specs=[
      ('全唐诗/唐诗三百首.json','唐','《唐诗三百首》数字层',None,'tang300'),
      ('宋词/宋词三百首.json','宋','《宋词三百首》数字层','词','song300'),
      ('全唐诗/poet.tang.*.json','唐','全唐诗目录·唐诗批次',None,None),
      ('全唐诗/poet.song.*.json','宋','全唐诗目录·宋诗批次',None,None),
      ('宋词/ci.song.*.json','宋','宋词批次','词',None),
      ('诗经/shijing.json','先秦','《诗经》数字层','诗经',None),
      ('楚辞/chuci.json','先秦及两汉','《楚辞》数字层','楚辞',None),
      ('曹操诗集/caocao.json','两汉末','《曹操诗集》数字层',None,None),
      ('五代诗词/huajianji/*-juan.json','晚唐至五代','《花间集》数字层','词',None),
      ('五代诗词/nantang/poetrys.json','五代','《南唐二主词》数字层','词',None),
      ('纳兰性德/纳兰性德诗集.json','清','纳兰性德词作数字层','词',None),
      # 元曲的批次混有剧曲片段，未确认完整篇目以前，不作为整篇进入对决。
    ]
    for pattern,era,label,genre,canon in specs:
        for path in sorted(base.glob(pattern)):
            for i,row in enumerate(json.loads(path.read_text(encoding='utf8'))):
                if not isinstance(row,dict): continue
                text=paragraphs(row.get('paragraphs') or row.get('content') or row.get('para'))
                author=clean(row.get('author') or ('曹操' if '曹操诗集' in pattern else '佚名'))
                meter=clean(row.get('rhythmic'))
                title=clean(row.get('title') or meter)
                # Source without title: tune + original first words (display key, not historical title).
                if not row.get('title') and meter and text:
                    first=re.split(r'[\n，。！？、；：,.;:!?]',text,1)[0]
                    if first: title=f'{meter}·{first}'
                r=dict(title=title,author=author,era=era,text=text,source=label,
                       rawRef=f'{path.relative_to(base)}#{i}',status='数字文本待校')
                tags=row.get('tags',[])
                group=' / '.join(clean(row.get(k)) for k in ('chapter','section') if row.get(k))
                if meter: r['meter']=meter
                if group: r['group']=group
                tagged=[g for g in ORDER if g in tags and g!='其他']
                r['genres']=[genre] if genre else (tagged or [infer(text)])
                if not genre and not tagged: r['status']+='；依句数与字数试分，未核格律'
                if canon: r['_evidence']=canon
                yield r

def main():
    rows=list(legacy())+list(upstream())
    vals=list(simplify_batch([r.get(k,'') for r in rows for k in ('title','author','text','meter','group')]))
    seen,works,variants,evidence={},[],c.defaultdict(list),c.defaultdict(set)
    stats={'input':len(rows),'deduplicated':0,'skipped':0,'warnings':{}}
    skips=c.Counter()
    for j,r in enumerate(rows):
        for i,k in enumerate(('title','author','text','meter','group')):
            if k in r and 'legacyIndex' not in r: r[k]=vals[j*5+i]
        content=normalized(r['text'])
        if len(content)<4 or not r['title']:
            skips['正文过短或题名为空']+=1
            continue
        if re.search(r'[�□■�]|(?:https?://)|[<>]',r['text']):
            skips['占位符、链接或标记污染']+=1
            continue
        if 'legacyIndex' not in r and re.search(r'[（(【\[〔]',r['text']):
            skips['存在疑似内嵌夹注']+=1
            continue
        canon=r.pop('_evidence',None)
        key=(r['author'],content)
        if key in seen and 'legacyIndex' not in r:
            old=seen[key]
            if canon: evidence[canon].add(old['id'])
            if r['source']!=old['source']:
                ref=dict(source=r['source'],rawRef=r['rawRef'])
                refs=old.setdefault('otherSources',[])
                if all(x['source']!=r['source'] for x in refs): refs.append(ref)
            stats['deduplicated']+=1
            continue
        if 'id' not in r:
            payload='\x1f'.join([r['author'],content])
            r['id']='p-'+hashlib.sha256(payload.encode()).hexdigest()[:24]
        if canon: evidence[canon].add(r['id'])
        seen.setdefault(key,r)
        works.append(r)
        title=re.sub(r'[·・ ]','',r['title'])
        if r['author']!='佚名' and title:
            variants[(r['author'],title)].append(r)

    for group in variants.values():
        if 1<len(group)<=10 and len({normalized(r['text']) for r in group})>1:
            group_id='related-'+hashlib.sha256((group[0]['author']+'\x1f'+group[0]['title']).encode()).hexdigest()[:16]
            for r in group: r['relatedTitleGroup']=group_id

    stats['skipped']=sum(skips.values())
    stats['warnings']=dict(skips)
    stats['byEra']=dict(c.Counter(r['era'] for r in works).most_common())
    stats['byGenre']=dict(c.Counter(g for r in works for g in r['genres']).most_common())
    stats['bySource']=dict(c.Counter(r['source'] for r in works).most_common())
    stats['legacy']=sum('legacyIndex' in r for r in works)
    stats['relatedTitleGroups']=sum(1 for group in variants.values() if any('relatedTitleGroup' in r for r in group))
    assert len({r['id'] for r in works})==len(works)
    omitted=set(range(100))-{r['legacyIndex'] for r in works if 'legacyIndex' in r}
    assert omitted=={99}, omitted
    legacy_map=[{'legacyIndex': i, 'id':f'legacy-qijue-{i:03}', 'playable':i not in omitted} for i in range(100)]
    legacy_map[99]['reason']='近现代作品，权利状态待复核，暂不公开正文；保留迁移 ID'
    stats['legacyReserved']=len(omitted)
    assert len(works)+stats['skipped']+stats['deduplicated']==stats['input']
    OUT.mkdir(parents=True,exist_ok=True)
    for p in OUT.glob('works-*.json'): p.unlink()
    by=c.defaultdict(list)
    for r in works: by[ORDER.index(r['genres'][0])].append(r)
    shards=[]
    for index, items in sorted(by.items()):
        chunk=[]; n=0; length=0
        def flush():
            path=f'works-{index:02}-{n:03}.json'
            write(OUT/path,chunk)
            shards.append(dict(path=f'data/{path}',count=len(chunk),
                               genres=sorted({x for r in chunk for x in r['genres']}),
                               eras=sorted({r['era'] for r in chunk})))
        for r in items:
            size=len(json.dumps(r,ensure_ascii=False).encode())
            if chunk and (len(chunk)>=120 or length+size>104000):
                flush(); chunk=[]; n+=1; length=0
            chunk.append(r); length+=size
        if chunk: flush()
    write(OUT/'legacy-map.json',dict(version=VERSION,items=legacy_map))
    write(OUT/'manifest.json',dict(version=VERSION,total=len(works),stats=stats,shards=shards))
    strata=[]
    for code,label,path in [('tang300','《唐诗三百首》数字层收录','全唐诗/唐诗三百首.json'),
                            ('song300','《宋词三百首》数字层收录','宋词/宋词三百首.json')]:
        strata.append(dict(id=code,label=label,ids=sorted(evidence[code]),
                           evidence='https://github.com/chinese-poetry/chinese-poetry/blob/'+PIN+'/'+__import__('urllib.parse',fromlist=['quote']).quote(path)))
    write(OUT/'presets.json',dict(version=VERSION,method='选本数字层收录证据；同层无名次，不代表权威校勘，不影响个人评分。',strata=strata))
    print(json.dumps(dict(total=len(works),shards=len(shards),stats=stats),ensure_ascii=False,indent=2))

def verify():
    def read(path): return json.loads(path.read_text(encoding='utf8'))
    m=read(OUT/'manifest.json')
    ids={}
    counts=c.Counter()
    for ref in m['shards']:
        path=ROOT/'public'/ref['path']
        assert path.parent==OUT and path.name.startswith('works-')
        rows=read(path)
        assert len(rows)==ref['count']<=120
        assert set(ref['genres'])=={g for w in rows for g in w['genres']}
        assert set(ref['eras'])=={w['era'] for w in rows}
        for work in rows:
            assert {'id','title','author','era','genres','text','source'}<=work.keys()
            assert all(work[k] for k in ('id','title','era','genres','text','source'))
            assert work['id'] not in ids
            ids[work['id']]=work
            counts.update(work['genres'])
    assert len(ids)==m['total']
    assert counts==m['stats']['byGenre']
    assert m['total']+m['stats']['deduplicated']+m['stats']['skipped']==m['stats']['input']
    for p in read(OUT/'presets.json')['strata']:
        assert len(set(p['ids']))==len(p['ids'])
        assert set(p['ids'])<=ids.keys()
        assert p['evidence'].startswith('https://github.com/chinese-poetry/chinese-poetry/blob/'+PIN)
    mappings=read(OUT/'legacy-map.json')['items']
    assert [obj['legacyIndex'] for obj in mappings]==list(range(100))
    for obj in mappings:
        assert (obj['id'] in ids)==obj['playable']
        if obj['playable']: assert ids[obj['id']]['legacyIndex']==obj['legacyIndex']
    print(f"题库断言通过：{len(ids)} 首，{len(m['shards'])} 分片，{len(mappings)} 个迁移槽位。")

def fetch():
    from concurrent.futures import ThreadPoolExecutor
    from urllib.parse import quote
    from urllib.request import urlopen
    snapshots=json.loads((RAW/'metadata/upstream-lock.json').read_text(encoding='utf8'))
    def download(item):
        rel, expected=item
        path=RAW/'chinese-poetry'/rel
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==expected:
            return
        url=f'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/{PIN}/{quote(rel)}'
        with urlopen(url,timeout=90) as request: data=request.read()
        if hashlib.sha256(data).hexdigest()!=expected: raise ValueError(f'上游快照未通过 SHA-256 校验：{rel}')
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(download,snapshots.items()))

if __name__=='__main__':
    import argparse
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--fetch',action='store_true',help='从 GitHub 下载并核对锁定原始快照（只保存在本地 raw/）')
    cli.add_argument('--verify',action='store_true',help='仅校验发行数据，忽略外部网络和原始快照')
    args=cli.parse_args()
    if args.verify: verify()
    else:
        if args.fetch: fetch()
        main()
        verify()
