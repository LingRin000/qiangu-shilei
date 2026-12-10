import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  meterApplies,
  effectiveFilters,
  hasAdvancedFilters,
  formatDuelMeta,
  formatProfileMeta,
  formatVerse,
  selectTieredCandidates
} from '../public/format.mjs';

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
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(app, /\.style\./);

  const sw = readFileSync('dist/sw.js', 'utf8');
  assert.match(sw, /\.\/format\.mjs/);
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
