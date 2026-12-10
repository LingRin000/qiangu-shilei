import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as E from '../public/engine.mjs';
import * as F from '../public/format.mjs';
import {
  meterApplies,
  effectiveFilters,
  hasAdvancedFilters,
  formatDuelMeta,
  formatProfileMeta,
  formatDefaultProfileName,
  formatVerse,
  selectTieredCandidates,
  selectBalancedCandidates
} from '../public/format.mjs';
import {
  SCROLL_SIZE,
  analyzeProfile,
  analyzeAllProfiles
} from '../public/insight.mjs';
import { createProfile, setPair, recordVote } from '../public/engine.mjs';

test('formatVerse splits regular 5/7-char quatrains and regulated verse by clause without mid-clause breaks', () => {
  const qijue = formatVerse({
    genres: ['七言绝句'],
    text: '秦时明月汉时关，万里长征人未还。\n但使龙城飞将在，不教胡马度阴山。'
  });
  assert.equal(qijue.mode, 'regular');
  assert.deepEqual(qijue.lines.map(l => l.text), [
    '秦时明月汉时关，',
    '万里长征人未还。',
    '但使龙城飞将在，',
    '不教胡马度阴山。'
  ]);
  assert.ok(qijue.lines.every(l => !l.coupletBreak));

  const wujue = formatVerse({
    genres: ['五言绝句'],
    text: '三日入厨下，洗手作羹汤。\n未谙姑食性，先遣小姑尝。'
  });
  assert.equal(wujue.mode, 'regular');
  assert.equal(wujue.lines.length, 4);

  const lvshi = formatVerse({
    genres: ['七言律诗'],
    text: '锦瑟无端五十弦，一弦一柱思华年。\n庄生晓梦迷蝴蝶，望帝春心托杜鹃。\n沧海月明珠有泪，蓝田日暖玉生烟。\n此情可待成追忆，只是当时已惘然。'
  });
  assert.equal(lvshi.mode, 'regular');
  assert.equal(lvshi.lines.length, 8);
  assert.deepEqual(
    lvshi.lines.map(l => Boolean(l.coupletBreak)),
    [false, false, true, false, true, false, true, false]
  );
});

test('formatVerse joins ci lines into flowing paragraphs and preserves ancient verse prose', () => {
  const ci = formatVerse({
    genres: ['词'],
    text: '近清明。\n翠禽枝上消魂。\n可惜一片清歌，都付与黄昏。'
  });
  assert.equal(ci.mode, 'ci');
  assert.deepEqual(ci.lines.map(l => l.text), [
    '近清明。翠禽枝上消魂。可惜一片清歌，都付与黄昏。'
  ]);

  const ciStanzaAndMissingPunct = formatVerse({
    genres: ['词'],
    text: '鸦唤起，马忘行\n月来衣上明。\n\n酒香唇，妆印臂。'
  });
  assert.equal(ciStanzaAndMissingPunct.mode, 'ci');
  assert.deepEqual(ciStanzaAndMissingPunct.lines.map(l => l.text), [
    '鸦唤起，马忘行\u3000月来衣上明。',
    '酒香唇，妆印臂。'
  ]);

  const gushi = formatVerse({
    genres: ['七言古诗'],
    text: '前不见古人，后不见来者。\n念天地之悠悠，独怆然而涕下。'
  });
  assert.equal(gushi.mode, 'prose');

  const unpunctuated = formatVerse({
    genres: ['七言绝句'],
    text: '秦时明月汉时关万里长征人未还'
  });
  assert.equal(unpunctuated.mode, 'prose');
  assert.equal(unpunctuated.lines.length, 1);
});

test('effectiveFilters ignores meter for non-ci/qu genres and detects advanced filters', () => {
  assert.equal(meterApplies(''), true);
  assert.equal(meterApplies('全部'), true);
  assert.equal(meterApplies('词'), true);
  assert.equal(meterApplies('散曲'), true);
  assert.equal(meterApplies('七言绝句'), false);

  const filtered = effectiveFilters({
    genre: '七言绝句',
    era: '',
    author: '',
    theme: '',
    meter: '如梦令'
  });
  assert.equal(filtered.meter, '');
  assert.equal(hasAdvancedFilters(filtered), false);

  const ciFiltered = effectiveFilters({
    genre: '词',
    era: '宋',
    author: '',
    theme: '',
    meter: '如梦令'
  });
  assert.equal(ciFiltered.meter, '如梦令');
  assert.equal(hasAdvancedFilters(ciFiltered), true);
});

test('formatDuelMeta and formatProfileMeta avoid duplicate candidate counts', () => {
  const defaultProfile = { name: '七言绝句 · 100 首', candidateIds: Array(100).fill('x') };
  assert.equal(formatDuelMeta(defaultProfile, 3), '七言绝句 · 100 首 · 3 场记录');
  assert.equal(formatProfileMeta(defaultProfile, 3), '3 场记录');

  const customProfile = { name: '我的诗单', candidateIds: Array(50).fill('x') };
  assert.equal(formatDuelMeta(customProfile, 2), '我的诗单 · 50 首 · 2 场记录');
  assert.equal(formatProfileMeta(customProfile, 2), '我的诗单'.length ? '50 首 · 2 场记录' : '');
});

test('CSP and offline shell cache rules remain intact', () => {
  const html = readFileSync('public/index.html', 'utf8');
  const app = readFileSync('public/app.mjs', 'utf8');
  const insight = readFileSync('public/insight.mjs', 'utf8');
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(app, /\.style\./);
  assert.doesNotMatch(insight, /\.style\./);

  const sw = readFileSync('dist/sw.js', 'utf8');
  assert.match(sw, /\.\/format\.mjs/);
  assert.match(sw, /\.\/insight\.mjs/);
  assert.match(sw, /\.\/data\/tags\.json/);
  assert.match(sw, /\.\/data\/notes\.json/);
});

test('selectTieredCandidates fills strictly layer by layer and deduplicates', () => {
  const picked = selectTieredCandidates(
    [['a1', 'a2'], ['a2', 'b1', 'b2'], ['c1', 'c2']],
    ['b1', 'd1', 'd2'],
    4
  );
  assert.deepEqual(picked, ['a1', 'a2', 'b1', 'b2']);

  const withFallback = selectTieredCandidates(
    [['a1'], ['b1']],
    ['a1', 'd1', 'd2'],
    4
  );
  assert.deepEqual(withFallback, ['a1', 'b1', 'd1', 'd2']);
});

test('presets.json follows chuan_tianxia -> zhen_guo -> ming_zhou tiers with broad coverage', () => {
  const presets = JSON.parse(readFileSync('dist/data/presets.json', 'utf8'));
  const manifest = JSON.parse(readFileSync('dist/data/manifest.json', 'utf8'));
  assert.deepEqual(
    presets.strata.map(s => s.id),
    ['chuan_tianxia', 'zhen_guo', 'ming_zhou']
  );

  const byId = new Map();
  for (const sh of manifest.shards) {
    const arr = JSON.parse(readFileSync('dist/' + sh.index, 'utf8'));
    for (const w of arr) byId.set(w.id, w);
  }

  const allSeen = new Set();
  for (const s of presets.strata) {
    for (const id of s.ids) {
      assert.ok(!allSeen.has(id), `duplicate id across strata: ${id}`);
      assert.ok(byId.has(id), `missing id in catalog: ${id}`);
      allSeen.add(id);
    }
  }

  const countGenre = (stratum, genre) =>
    stratum.ids.filter(id => byId.get(id)?.genres?.includes(genre)).length;

  const chuan = presets.strata[0];
  assert.ok(countGenre(chuan, '词') >= 45);
  assert.ok(countGenre(chuan, '七言绝句') >= 45);
  assert.ok(countGenre(chuan, '五言绝句') >= 15);
  assert.ok(countGenre(chuan, '七言律诗') >= 15);
  assert.ok(countGenre(chuan, '五言律诗') >= 15);
  assert.ok(countGenre(chuan, '诗经') >= 10);
  assert.ok(countGenre(chuan, '楚辞') >= 5);

  const html = readFileSync('public/index.html', 'utf8');
  const presetSubs = [...html.matchAll(/<span class="preset-sub">([^<]*)<\/span>/g)].map(m => m[1]);
  assert.ok(presetSubs.length >= 3);
  for (const sub of presetSubs) {
    assert.doesNotMatch(sub, /传天下|镇国|鸣州|出县/);
  }

  const topTwoIds = new Set([...presets.strata[0].ids, ...presets.strata[1].ids]);
  const maoWorks = [...byId.values()].filter(w => w.author === '毛泽东');
  const chenWorks = [...byId.values()].filter(w => w.author === '陈毅');
  assert.ok(maoWorks.length >= 25);
  assert.ok(chenWorks.length >= 5);
  assert.ok(maoWorks.some(w => topTwoIds.has(w.id)));
  assert.ok(chenWorks.some(w => topTwoIds.has(w.id)));
});

test('tags.json and notes.json validate against catalog IDs and expected coverage', () => {
  const manifest = JSON.parse(readFileSync('dist/data/manifest.json', 'utf8'));
  const tags = JSON.parse(readFileSync('dist/data/tags.json', 'utf8'));
  const notes = JSON.parse(readFileSync('dist/data/notes.json', 'utf8'));

  const validIds = new Set();
  for (const sh of manifest.shards) {
    for (const w of JSON.parse(readFileSync('dist/' + sh.index, 'utf8'))) validIds.add(w.id);
  }

  assert.equal(tags.poetProfiles.length, 12);
  const tagKeys = Object.keys(tags.workTags);
  assert.ok(tagKeys.length >= 800);
  for (const id of tagKeys) assert.ok(validIds.has(id), `invalid tag id: ${id}`);

  const noteEntries = Object.entries(notes.notes);
  assert.ok(noteEntries.length >= 50);
  for (const [id, n] of noteEntries) {
    assert.ok(validIds.has(id), `invalid note id: ${id}`);
    assert.ok(typeof n.appreciation === 'string' && n.appreciation.length >= 30);
    assert.ok(Array.isArray(n.gloss) && n.gloss.length >= 1);
  }
});

test('insight.mjs computes denominator-aware preferences, streaks, scroll progress and soulmate', () => {
  const w1 = { id: 'w1', author: '苏轼', era: '宋', genres: ['词'] };
  const w2 = { id: 'w2', author: '柳永', era: '宋', genres: ['词'] };
  const w3 = { id: 'w3', author: '李白', era: '唐', genres: ['七言绝句'] };
  const w4 = { id: 'w4', author: '王维', era: '唐', genres: ['五言绝句'] };
  const books = new Map([w1, w2, w3, w4].map(w => [w.id, w]));
  const tagsData = {
    workTags: {
      w1: ['豪放壮阔', '旷达咏怀'],
      w2: ['婉约情致', '羁旅思乡'],
      w3: ['豪放壮阔'],
      w4: ['山水田园']
    },
    poetProfiles: [
      { author: '苏轼', title: '东坡居士', tagline: '旷达', tags: ['旷达咏怀', '豪放壮阔'], genres: ['词'] },
      { author: '柳永', title: '柳屯田', tagline: '婉约', tags: ['婉约情致'], genres: ['词'] }
    ]
  };

  let p = createProfile({ name: '测试卷', candidateIds: ['w1', 'w2', 'w3', 'w4'] });
  const pairs = [
    ['w1', 'w2', 'a'],
    ['w1', 'w2', 'a'], // 重复对局不应重复计入异类分母
    ['w1', 'w4', 'a'],
    ['w3', 'w2', 'a'],
    ['w3', 'w4', 'a'],
    ['w2', 'w4', 'b'],
    ['w1', 'w3', 'a'],
    ['w4', 'w2', 'a']
  ];
  for (const [a, b, outcome] of pairs) {
    p = recordVote(setPair(p, [a, b]), outcome);
  }

  const report = analyzeProfile(p, books, tagsData);
  assert.equal(report.formalCount, 8);
  assert.equal(report.scrollProgress, SCROLL_SIZE);
  assert.equal(report.scrollReady, true);
  assert.equal(report.scrollEvents.length, 8);

  // w1 vs w2 在异类统计中只算 1 次（非 2 次），且纯宋词内战 w1 vs w2 不计入体裁“词”的对比
  const sushi = report.authors.find(a => a.label === '苏轼');
  assert.equal(sushi.total, 3); // vs w2, w4, w3
  assert.equal(sushi.wins, 3);
  const ciGenre = report.genres.find(g => g.label === '词');
  assert.equal(ciGenre.total, 4); // (w1 vs w4), (w3 vs w2), (w2 vs w4), (w4 vs w2)

  assert.equal(report.soulmate.ready, true);
  assert.equal(report.soulmate.matches[0].author, '苏轼');
  assert.ok(report.streaks.some(s => s.id === 'w1' && s.length >= 4));
});

test('analyzeProfile scroll scope slices current scroll and analyzeAllProfiles merges cross-profile data', () => {
  const w1 = { id: 'w1', author: '苏轼', era: '宋', genres: ['词'] };
  const w2 = { id: 'w2', author: '柳永', era: '宋', genres: ['词'] };
  const w3 = { id: 'w3', author: '李白', era: '唐', genres: ['七言绝句'] };
  const w4 = { id: 'w4', author: '王维', era: '唐', genres: ['五言绝句'] };
  const books = new Map([w1, w2, w3, w4].map(w => [w.id, w]));
  const tagsData = {
    workTags: { w1: ['豪放壮阔'], w2: ['婉约情致'], w3: ['豪放壮阔'], w4: ['山水田园'] },
    poetProfiles: [{ author: '苏轼', title: '东坡居士', tagline: '旷达', tags: ['豪放壮阔'], genres: ['词'] }]
  };

  let p1 = createProfile({ name: '档一', candidateIds: ['w1', 'w2', 'w3', 'w4'] });
  const seq1 = [
    ['w1', 'w2', 'a'], ['w1', 'w4', 'a'], ['w3', 'w2', 'a'], ['w3', 'w4', 'a'],
    ['w2', 'w4', 'b'], ['w1', 'w3', 'a'], ['w4', 'w2', 'a'], ['w3', 'w1', 'b'],
    ['w2', 'w3', 'a'], ['w4', 'w1', 'b'] // 第 2 卷前 2 场
  ];
  for (const [a, b, outcome] of seq1) p1 = recordVote(setPair(p1, [a, b]), outcome);

  const scrollOnly = analyzeProfile(p1, books, tagsData, { scope: 'scroll' });
  assert.equal(scrollOnly.scope, 'scroll');
  assert.equal(scrollOnly.scrollNumber, 2);
  assert.equal(scrollOnly.formalCount, 2);
  assert.equal(scrollOnly.totalFormalCount, 10);
  assert.equal(scrollOnly.scrollEvents.length, 2);

  let p2 = createProfile({ name: '档二', candidateIds: ['w1', 'w3'] });
  p2 = recordVote(setPair(p2, ['w1', 'w3']), 'a');

  const merged = analyzeAllProfiles([p1, p2], books, tagsData);
  assert.equal(merged.scope, 'all');
  assert.equal(merged.profileCount, 2);
  assert.equal(merged.formalCount, 11);
  assert.ok(merged.topWorks.length >= 2);
  assert.equal(merged.soulmate.ready, true);
});

test('formatDefaultProfileName and selectBalancedCandidates enforce filter labels and soft author cap', () => {
  assert.equal(formatDefaultProfileName({ era: '宋', genre: '五言绝句' }, 50, false), '宋 · 五言绝句 · 50 首');
  assert.equal(formatDefaultProfileName({ genre: '词', author: '苏轼', meter: '水调歌头' }, 20, false), '词 · 苏轼 · 水调歌头 · 20 首');
  assert.equal(formatDefaultProfileName({ era: '宋', genre: '五言绝句' }, 3, true), '自选作品 · 3 首');

  const layer1 = [
    { id: 'a1', author: '甲' },
    { id: 'a2', author: '甲' },
    { id: 'a3', author: '甲' },
    { id: 'b1', author: '乙' },
    { id: 'c1', author: '丙' }
  ];
  const layer2 = [{ id: 'd1', author: '丁' }];
  // maxPerAuthor=2 时，第一档先拿 a1, a2, b1, c1 共 4 首，再放宽上限拿到 a3 填满第一档后才进入第二档 d1
  const picked5 = selectBalancedCandidates([layer1, layer2], [], 5, { maxPerAuthor: 2 });
  assert.deepEqual(picked5, ['a1', 'a2', 'b1', 'c1', 'a3']);
  // 限取 4 首时，应被软上限挡住 a3，使乙丙优先入选
  const picked4 = selectBalancedCandidates([layer1, layer2], [], 4, { maxPerAuthor: 2 });
  assert.deepEqual(picked4, ['a1', 'a2', 'b1', 'c1']);
});

test('rebalanced tiers keep 100% Tang300 & legacy in top two strata without raw Quantangshi dilution in zhen_guo', () => {
  const presets = JSON.parse(readFileSync('dist/data/presets.json', 'utf8'));
  const manifest = JSON.parse(readFileSync('dist/data/manifest.json', 'utf8'));
  assert.ok(manifest.version > '2026-12-10.1');

  const works = new Map();
  for (const sh of manifest.shards) {
    for (const w of JSON.parse(readFileSync('dist/' + sh.path, 'utf8'))) works.set(w.id, w);
  }

  const chuan = presets.strata[0];
  const zhen = presets.strata[1];
  const topTwoIds = new Set([...chuan.ids, ...zhen.ids]);
  const canonKey = w => `${String(w?.author ?? '').trim()}::${String(w?.text ?? '').replace(/[\s\p{P}\p{S}]/gu, '').slice(0, 24)}`;
  const topTwoCanons = new Set([...topTwoIds].map(id => canonKey(works.get(id))));
  const countChuan = g => chuan.ids.filter(id => works.get(id)?.genres?.includes(g)).length;

  assert.ok(countChuan('五言绝句') >= 35);
  assert.ok(countChuan('七言绝句') >= 75);
  assert.ok(countChuan('五言律诗') >= 30);
  assert.ok(countChuan('七言律诗') >= 35);
  assert.ok(countChuan('词') >= 95);

  for (const w of works.values()) {
    const src = typeof w.source === 'string' ? w.source : (w.source?.name ?? '');
    if (src === '《唐诗三百首》数字层' || src === '原型百首七绝（没有逐篇底本）' || w.id.startsWith('legacy-qijue-')) {
      assert.ok(
        topTwoIds.has(w.id) || topTwoCanons.has(canonKey(w)),
        `expected top-2 tier representation for ${w.id} (${w.author}《${w.title}》)`
      );
    }
  }

  const shiGenres = new Set(['五言绝句', '七言绝句', '五言律诗', '七言律诗']);
  for (const id of zhen.ids) {
    const w = works.get(id);
    const src = typeof w.source === 'string' ? w.source : (w.source?.name ?? '');
    if (w.genres?.some(g => shiGenres.has(g))) {
      assert.notEqual(src, '全唐诗目录·唐诗批次', `unexpected uncurated Quantangshi in zhen_guo: ${id}`);
    }
  }
});

test('launchPreset does not leak era into custom creation and tier lookup works against dist buckets', async () => {
  const read = p => JSON.parse(readFileSync('dist/' + p, 'utf8'));
  const manifest = read('data/manifest.json');
  const presets = read('data/presets.json').strata;
  const chuanSet = new Set(presets[0].ids);
  const topTwoSet = new Set([...presets[0].ids, ...presets[1].ids]);
  const assets = new Map(manifest.shards.map(s => [s.index, read(s.index)]));
  const byId = new Map([...assets.values()].flat().map(w => [w.id, w]));
  for (let i = 0; i < manifest.lookupBuckets; i++) assets.set(`data/id-${i}.json`, read(`data/id-${i}.json`));

  const source = readFileSync('dist/app.mjs', 'utf8')
    .replace(/^import .*\n/gm, '')
    .split('\ninit().catch')[0]
    .replace(/async function switchProfile\(p\) \{[\s\S]*?\n\}/, 'async function switchProfile(p) {}');

  let saved = null;
  const fields = {};
  const mkEl = (val = '') => ({
    value: val,
    hidden: false,
    disabled: false,
    open: false,
    textContent: '',
    replaceChildren() {},
    append() {},
    options: [{ value: '50' }, { value: '100' }, { value: 'all' }, { value: 'custom' }]
  });
  for (const [k, v] of [['genre', '全部'], ['era', '全部'], ['size', '100'], ['selection', 'pool'], ['author', ''], ['theme', ''], ['meter', ''], ['profileName', ''], ['customSize', '20']]) {
    fields[k] = mkEl(v);
  }
  const ctx = vm.createContext({
    URL,
    E,
    F,
    location: { href: 'https://fixture.invalid/', hash: '' },
    document: {
      getElementById: id => fields[id] ??= mkEl(),
      querySelectorAll: () => [],
      createElement: tag => ({ tagName: tag, className: '', textContent: '', hidden: false, type: '' })
    },
    D: { async saveProfile(profile) { saved = profile; return profile; } },
    fetch: async url => {
      const data = assets.get(new URL(url).pathname.slice(1));
      return { ok: !!data, json: async () => data };
    }
  });
  vm.runInContext(
    source + '\nglobalThis.audit = { createProfile, launchPreset, setInit(m, p) { manifest = m; presets = p; } };',
    ctx
  );
  ctx.audit.setInit(manifest, presets);

  await ctx.audit.launchPreset('songci100');
  assert.equal(saved.filter.genre, '词');
  assert.equal(saved.filter.era, '宋');
  assert.equal(fields.era.value, '全部');
  assert.equal(fields.genre.value, '全部');

  fields.genre.value = '五言绝句';
  fields.size.value = '50';
  await ctx.audit.createProfile();
  assert.equal(saved.name, '五言绝句 · 50 首');
  assert.equal(saved.filter.era, '');
  assert.equal(saved.candidateIds.length, 50);
  assert.ok(saved.candidateIds.every(id => topTwoSet.has(id)), '五绝 50 首应全部命中传天下或镇国');
  assert.ok(saved.candidateIds.filter(id => byId.get(id)?.era === '唐').length >= 30, '五绝 50 首中唐诗应占主流');

  fields.genre.value = '七言绝句';
  fields.size.value = '50';
  await ctx.audit.createProfile();
  assert.equal(saved.candidateIds.length, 50);
  assert.ok(saved.candidateIds.every(id => chuanSet.has(id)), '七绝 50 首应全部命中传天下');

  fields.genre.value = '五言绝句';
  fields.era.value = '宋';
  fields.size.value = '50';
  await ctx.audit.createProfile();
  assert.equal(saved.name, '宋 · 五言绝句 · 50 首');
  assert.ok(saved.candidateIds.every(id => byId.get(id)?.era === '宋'));
});
