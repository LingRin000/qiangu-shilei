import * as E from './engine.mjs';
import * as D from './store.mjs';
import * as F from './format.mjs';
import * as I from './insight.mjs';

const $ = id => document.getElementById(id), root = new URL('./', location.href), ALL = '全部';
const BOOK = new Map(), SHARDS = new Map(), PICKED = new Set(), INDEX = new Map(), METADATA = new Map(), BUCKETS = new Map();
const genreList = ['五言绝句', '七言绝句', '五言律诗', '七言律诗', '排律', '五言古诗', '七言古诗', '杂言古诗', '乐府', '歌行', '诗经', '楚辞', '词', '散曲', '其他'];
const eraList = ['先秦', '两汉', '魏晋南北朝', '隋', '唐', '五代', '宋', '辽', '金', '元', '明', '清', '近现代', '待核实'];
const QUICK_PRESETS = {
  qijue100: { genre: '七言绝句', era: ALL, size: '100', name: '七绝经典 · 100 首' },
  tang7lv100: { genre: '七言律诗', era: '唐', size: '100', name: '唐代七律 · 100 首' },
  songci100: { genre: '词', era: '宋', size: '100', name: '宋词经典 · 100 首' }
};

let manifest, legacyMap = [], presets = [], tagsData = null, notesMap = new Map(), workNotes = new Map(), allProfilesCache = [];
let active = null, busy = false, exposed = false, scrollMode = false, scrollRevealed = false, scrollScope = 'profile', rankInsightScope = 'current', modalWorkId = null;
let list = [], limit = 24, historyLimit = 24, seed = Date.now() >>> 0, pendingSharedSeed = null, pendingPearl = null, installPrompt, registration;
let searchSeq = 0, searching = false, searchError = '', searchRan = false;

const el = (tag, content, cls) => {
  const e = document.createElement(tag);
  if (content !== undefined) e.textContent = content;
  if (cls) e.className = cls;
  return e;
};
function say(msg = '') { $('notice').textContent = msg; $('notice').hidden = !msg; }
function showPage(page) {
  for (const p of ['setup', 'duel', 'rank', 'library', 'profiles', 'about']) $(p).hidden = p !== page;
  document.querySelectorAll('nav button').forEach(b => b.dataset.page === page ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (page === 'duel') renderDuel();
  if (page === 'rank') refreshRank().catch(fail);
  if (page === 'profiles') listProfiles().catch(fail);
  if (page === 'library') renderWorks();
  window.scrollTo(0, 0);
}
const fail = e => { say(e?.message || String(e)); if (active) $('save').textContent = '未保存或操作未完成'; };
function bind(id, fn) { $(id).addEventListener('click', () => Promise.resolve().then(fn).catch(fail)); }
const opts = ($el, items) => { $el.replaceChildren(...items.map(v => { const o = el('option', v); o.value = v; return o; })); };
const known = (a, b) => [...new Set([...a, ...b])];
const clean = s => String(s ?? '').trim().normalize('NFC').toLowerCase();
const matches = (pattern, value) => !pattern || clean(value).includes(clean(pattern));
const idsOf = x => Array.isArray(x) ? x.filter(v => typeof v === 'string' && v.length <= 160).slice(0, 500) : [];

const scopes = (f = filters()) => manifest.shards.filter(s => (!f.genre || !s.genres?.length || s.genres.includes(f.genre)) && (!f.era || !s.eras?.length || s.eras.includes(f.era)));
function rawFilters() {
  return { genre: $('genre').value === ALL ? '' : $('genre').value, era: $('era').value === ALL ? '' : $('era').value, author: $('author').value.trim(), theme: $('theme').value.trim(), meter: $('meter').value.trim() };
}
function filters() { return F.effectiveFilters(rawFilters()); }
function syncMeterVisibility() {
  const applies = F.meterApplies($('genre').value);
  $('meterLabel').hidden = !applies;
  if (!applies && $('meter').value) $('meter').value = '';
}
function renderActiveFilters() {
  const bar = $('activeFilterBar');
  if (!bar) return;
  const f = filters();
  const chips = [
    ['era', '朝代', f.era],
    ['author', '诗人', f.author],
    ['theme', '题材', f.theme],
    ['meter', '词牌', f.meter]
  ].filter(([, , v]) => Boolean(v));
  bar.replaceChildren();
  bar.hidden = !chips.length;
  if (!chips.length) return;
  bar.append(el('span', '附加筛选已生效：', 'active-filters-label'));
  for (const [key, label, val] of chips) {
    const chip = el('button', `${label}：${val} ×`, 'filter-chip');
    chip.type = 'button';
    chip.onclick = () => {
      $(key).value = key === 'era' ? ALL : '';
      renderActiveFilters();
    };
    bar.append(chip);
  }
  const clearAll = el('button', '清空附加条件', 'ghost xs filter-clear');
  clearAll.type = 'button';
  clearAll.onclick = () => {
    $('era').value = ALL; $('author').value = ''; $('theme').value = ''; $('meter').value = '';
    renderActiveFilters();
  };
  bar.append(clearAll);
}
const includes = (f, w) => (!f.genre || w.genres?.includes(f.genre)) && (!f.era || f.era === w.era) && matches(f.author, w.author) && matches(f.theme, w.themes?.join('、')) && matches(f.meter, w.meter);

function datURL(s) {
  const u = new URL(s.path, root);
  if (u.origin !== root.origin || !u.pathname.startsWith(new URL('./data/', root).pathname)) throw Error('题库索引的分块路径无效');
  u.searchParams.set('v', manifest.version);
  return u;
}
async function shard(s) {
  if (!SHARDS.has(s.path)) SHARDS.set(s.path, (async () => {
    const r = await fetch(datURL(s));
    if (!r.ok) throw Error('题库块无法读取；请联网或先下载该范围。');
    const arr = await r.json();
    if (!Array.isArray(arr)) throw Error('题库块格式不正确');
    for (const w of arr) BOOK.set(w.id, w);
    return arr;
  })().catch(e => { SHARDS.delete(s.path); throw e; }));
  return SHARDS.get(s.path);
}
const bucket = id => Array.from(id).reduce((h, c) => (Math.imul(31, h) + c.charCodeAt(0)) >>> 0, 0) % 32;
async function bucketMap(n) {
  if (!BUCKETS.has(n)) BUCKETS.set(n, fetch(datURL({ path: 'data/id-' + n + '.json' })).then(r => { if (!r.ok) throw Error('作品索引块未下载'); return r.json(); }).catch(e => { BUCKETS.delete(n); throw e; }));
  return BUCKETS.get(n);
}
async function byIds(ids) {
  const wanted = [...new Set(ids.filter(id => id && !BOOK.has(id) && !retired(id)))];
  if (!wanted.length) return;
  const paths = new Set();
  await Promise.allSettled(wanted.map(async id => { const n = (await bucketMap(bucket(id)))[id]; if (Number.isInteger(n)) paths.add(n); }));
  const batches = [...paths];
  for (let i = 0; i < batches.length; i += 6) await Promise.allSettled(batches.slice(i, i + 6).map(n => shard(manifest.shards[n])));
}
function retired(id) { return legacyMap.some(x => x.id === id && x.playable === false); }
async function metadata(s) {
  if (!INDEX.has(s.path)) INDEX.set(s.path, fetch(datURL({ path: s.index })).then(r => { if (!r.ok) throw Error('作品目录块未下载；请联网或下载该范围。'); return r.json(); }).then(ls => { for (const w of ls) METADATA.set(w.id, w); return ls; }).catch(e => { INDEX.delete(s.path); throw e; }));
  return INDEX.get(s.path);
}
async function getMeta(ss, f, minimum = Infinity) {
  const out = [];
  for (let i = 0; i < ss.length; i += 6) {
    const blocks = await Promise.all(ss.slice(i, i + 6).map(metadata));
    out.push(...blocks.flat().filter(w => includes(f, w)));
    if (out.length >= minimum) break;
  }
  return out;
}
function validSize() { return $('size').value === 'all' ? Infinity : $('size').value === 'custom' ? Math.max(2, Math.min(10000, Number($('customSize').value) || 2)) : Number($('size').value); }
function seeded(a, customSeed = seed) {
  let n = customSeed >>> 0 || 1; const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; const j = Math.floor(n / 4294967296 * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const workObj = id => BOOK.get(id) ?? METADATA.get(id);
const display = id => { const w = workObj(id) ?? legacyMap.find(x => x.id === id); return w?.title ? '《' + w.title + '》 · ' + w.author : id; };
const count = p => p?.events?.length ?? 0;
const current = p => p?.current;
function makePair(p) { return current(p) ? p : E.setPair(p, E.nextPair(p)); }

async function switchProfile(p) {
  active = p;
  if (current(p) && [p.current.a, p.current.b].some(retired)) {
    const playable = p.candidateIds.filter(id => !retired(id));
    if (playable.length >= 2) {
      const historical = { ...p, current: null };
      active = await D.saveProfile(makePair(E.replacePool(historical, playable, p.catalogVersion)));
      say('旧档历史已保留；未开放作品不再进入新对决。');
    }
  }
  await byIds([active.current?.a, active.current?.b]);
  exposed = false; scrollMode = false; scrollRevealed = false; pendingPearl = null; historyLimit = 24;
  showPage('duel');
}
async function change(fn) {
  if (busy || !active) return;
  busy = true; renderDuel();
  try {
    const p = fn(active);
    active = await D.saveProfile(p);
    await byIds([active.current?.a, active.current?.b]);
    exposed = false; say(); $('save').textContent = '已保存到本机';
  } catch (e) {
    say(e?.message || String(e));
    $('save').textContent = '未确认写入，请检查档案后重试';
  } finally {
    busy = false; renderDuel();
  }
}

function renderVerseInto($target, work, fallbackText) {
  $target.replaceChildren();
  $target.classList.remove('is-regular', 'is-ci', 'is-prose');
  const body = el('div', undefined, 'verse-body');
  if (!work?.text) {
    $target.classList.add('is-prose');
    body.append(el('p', fallbackText, 'verse-line'));
    $target.append(body);
    return;
  }
  const formatted = F.formatVerse(work);
  $target.classList.add('is-' + formatted.mode);
  for (const line of formatted.lines) {
    body.append(el('p', line.text, line.coupletBreak ? 'verse-line couplet-gap' : 'verse-line'));
  }
  $target.append(body);
}

function updateBookmarkButton($btn, id) {
  const marked = Boolean(workNotes.get(id)?.bookmarked);
  $btn.textContent = marked ? '已留待细读' : '留待细读';
  $btn.classList.toggle('is-marked', marked);
}

async function toggleBookmark(id) {
  if (!id) return;
  const prev = workNotes.get(id) ?? { note: '', bookmarked: false };
  const next = await D.saveWorkNote(id, { note: prev.note, bookmarked: !prev.bookmarked });
  if (next) workNotes.set(id, next); else workNotes.delete(id);
  renderDuel();
  if (!$('rank').hidden) renderRank();
  if (!$('library').hidden) renderWorks();
  if ($('workModal').open && modalWorkId === id) renderModal(id);
}

function renderInsightBlocks($container, report, { compact = false } = {}) {
  $container.replaceChildren();
  if (!report.formalCount) {
    $container.append(el('p', '完成至少 1 场正式盲评后，这里会生成你的《诗心小笺》。', 'muted'));
    return;
  }
  const grid = el('div', undefined, 'insight-grid');

  // 1) 知音相性与本卷故事
  const soulBox = el('div', undefined, 'insight-block');
  soulBox.append(el('h3', '古人知音与对局亮点'));
  if (report.soulmate.ready && report.soulmate.matches.length) {
    for (const m of report.soulmate.matches.slice(0, compact ? 1 : 2)) {
      const card = el('div', undefined, 'soul-card');
      card.append(el('div', m.title, 'soul-title'), el('p', m.summary + ' ' + m.tagline, 'muted'));
      const goBtn = el('button', '去总库读 ' + m.author, 'ghost xs');
      goBtn.onclick = () => {
        $('genre').value = ALL; $('era').value = ALL; $('author').value = ''; $('theme').value = ''; $('meter').value = '';
        syncMeterVisibility();
        $('search').value = m.author;
        showPage('library');
        $('searchGo').click();
      };
      card.append(goBtn);
      soulBox.append(card);
    }
  } else {
    soulBox.append(el('p', `再完成 ${report.soulmate.needed} 场正式对决，即可匹配古人知音相性。`, 'muted'));
  }
  if (report.streaks.length) {
    const s = report.streaks[0];
    soulBox.append(el('p', `连胜亮点：${display(s.id)} 曾连胜 ${s.length} 场。`, 'muted'));
  }
  if (report.upsets.length) {
    const u = report.upsets[0];
    soulBox.append(el('p', `本机黑马：${display(u.winner)} 曾逆袭战胜赛前领先 ${u.diff} 分的 ${display(u.loser)}。`, 'muted'));
  }
  grid.append(soulBox);

  // 2) 风格意象条（有分母）
  const styleBox = el('div', undefined, 'insight-block');
  styleBox.append(el('h3', '风格意象倾向（仅统计异风对抗）'));
  const showStyles = report.styles.filter(s => s.total >= 2).slice(0, 6);
  if (!showStyles.length) {
    styleBox.append(el('p', '当前核心风格样本尚少，继续多评几局后将按有分母比率展开。', 'muted'));
  } else {
    for (const item of showStyles) {
      const row = el('div', undefined, 'meter-row');
      row.append(el('span', item.label));
      const bar = el('progress', undefined, 'meter-bar');
      bar.max = 100;
      bar.value = Math.round(item.smoothedRate * 100);
      const tag = item.level === 'clear' ? '稳定偏好' : item.level === 'emerging' ? '初显倾向' : '样本积累';
      row.append(bar, el('span', `${Math.round(item.rawRate * 100)}% · ${item.wins}/${item.total} 场 · ${tag}`, 'meter-stat'));
      styleBox.append(row);
    }
  }
  grid.append(styleBox);

  // 3) 异家/朝代/体裁有分母偏好
  const catBox = el('div', undefined, 'insight-block');
  catBox.append(el('h3', '诗人・朝代・体裁（异类对比统计）'));
  for (const [label, items] of [['最偏爱诗人', report.authors], ['朝代倾向', report.eras], ['体裁倾向', report.genres]]) {
    const valid = items.filter(x => x.total >= 2);
    if (!valid.length) {
      catBox.append(el('p', `${label}：暂无足够的异类对抗样本（同一诗人或同体裁内战不计入）。`, 'muted'));
    } else {
      const top = valid.slice(0, 3).map(x => `${x.label} ${x.wins}/${x.total} 场（${x.worksCount} 首）`).join('；');
      catBox.append(el('p', `${label}：${top}`));
    }
  }
  grid.append(catBox);

  // 4) 本卷心仪与待细读摘要
  const favBox = el('div', undefined, 'insight-block');
  favBox.append(el('h3', '心仪榜首与待细读'));
  if (report.topWorks.length) {
    for (const [idx, r] of report.topWorks.slice(0, 4).entries()) {
      const p = el('p');
      const btn = el('button', `${idx + 1}. ${display(r.id)}`, 'link-btn');
      btn.onclick = () => openWorkModal(r.id);
      p.append(btn, el('span', ` · Elo ${r.elo.toFixed(0)}`, 'muted'));
      if (notesMap.has(r.id)) p.append(el('span', '赏', 'badge accent'));
      if (workNotes.get(r.id)?.note) p.append(el('span', '注', 'badge warm'));
      favBox.append(p);
    }
  }
  const markedIds = [...workNotes.values()].filter(v => v.bookmarked).map(v => v.id);
  if (markedIds.length) {
    const mkP = el('p', `待细读书签（${markedIds.length} 首）：`, 'muted');
    for (const id of markedIds.slice(0, 3)) {
      const b = el('button', display(id), 'link-btn');
      b.onclick = () => openWorkModal(id);
      mkP.append(' ', b);
    }
    favBox.append(mkP);
  }
  grid.append(favBox);
  $container.append(grid);
}

async function renderScrollView() {
  const p = active;
  if (!p) return;
  $('scrollScopeProfile').setAttribute('aria-pressed', String(scrollScope === 'profile'));
  $('scrollScopeCurrent').setAttribute('aria-pressed', String(scrollScope === 'scroll'));
  const report = I.analyzeProfile(p, BOOK, tagsData, { scope: scrollScope });
  const needIds = [...new Set([
    ...report.scrollEvents.flatMap(e => [e.a, e.b]),
    ...report.topWorks.map(r => r.id),
    ...[...workNotes.keys()]
  ])];
  await byIds(needIds);
  const freshReport = I.analyzeProfile(p, BOOK, tagsData, { scope: scrollScope });

  $('scrollSummary').textContent = scrollScope === 'scroll'
    ? `${p.name} · 仅看第 ${freshReport.scrollNumber} 卷（本卷 ${freshReport.formalCount} / ${I.SCROLL_SIZE} 场）`
    : `${p.name} · 本档累计 ${freshReport.totalFormalCount} 场正式对决（当前第 ${freshReport.scrollNumber} 卷 · ${freshReport.scrollProgress} / ${I.SCROLL_SIZE} 场）`;
  renderInsightBlocks($('scrollInsight'), freshReport, { compact: false });

  const $rev = $('scrollReview');
  $rev.replaceChildren();
  $('revealScroll').hidden = scrollRevealed;
  if (!freshReport.scrollEvents.length) {
    $rev.append(el('p', '本卷尚无正式对决记录。', 'muted'));
    return;
  }
  if (!scrollRevealed) {
    $rev.append(el('p', '本卷记录已整装待读。点击上方「揭晓并回读本卷」即可展示作者、朝代、名篇赏析并并排写批注。', 'muted'));
    return;
  }

  for (const [idx, ev] of [...freshReport.scrollEvents].reverse().entries()) {
    const box = el('div', undefined, 'review-pair');
    const head = el('div', undefined, 'review-pair-head');
    const pickTxt = ev.outcome === 'a' ? '本场你选了甲' : ev.outcome === 'b' ? '本场你选了乙' : '本场不分伯仲';
    head.append(el('span', `第 ${freshReport.scrollEvents.length - idx} 场 · ${pickTxt}`), el('span', ev.upset ? `黑马逆袭（赛前差 ${ev.upset.diff} 分）` : ''));
    const cols = el('div', undefined, 'review-cols');

    for (const [side, id, won] of [['甲', ev.a, ev.outcome === 'a'], ['乙', ev.b, ev.outcome === 'b']]) {
      const w = workObj(id);
      const item = el('div', undefined, won ? 'review-item is-winner' : 'review-item');
      const titleLine = el('div');
      const link = el('button', `${side} · ${display(id)}`, 'link-btn');
      link.onclick = () => openWorkModal(id);
      titleLine.append(link);
      if (won) titleLine.append(el('span', '胜', 'badge accent'));
      if (notesMap.has(id)) titleLine.append(el('span', '赏', 'badge accent'));
      if (workNotes.get(id)?.bookmarked) titleLine.append(el('span', '藏', 'badge warm'));

      const excerpt = (w?.text ?? '').replace(/\n+/g, ' / ').slice(0, 48);
      const exP = el('p', excerpt + ((w?.text?.length ?? 0) > 48 ? '…' : ''), 'review-excerpt muted');
      item.append(titleLine, exP);

      const wn = workNotes.get(id);
      if (wn?.note) item.append(el('p', `我的批注：${wn.note}`, 'muted'));

      const foot = el('div', undefined, 'review-foot');
      const detailBtn = el('button', notesMap.has(id) ? '细读赏析与批注' : '细读与批注', 'ghost xs');
      detailBtn.onclick = () => openWorkModal(id);
      const markBtn = el('button', wn?.bookmarked ? '已留待细读' : '留待细读', wn?.bookmarked ? 'ghost xs mark-btn is-marked' : 'ghost xs mark-btn');
      markBtn.onclick = () => toggleBookmark(id).catch(fail);
      foot.append(detailBtn, markBtn);
      item.append(foot);
      cols.append(item);
    }
    box.append(head, cols);
    $rev.append(box);
  }
}

function renderDuel() {
  const p = active, c = current(p);
  const report = p ? I.analyzeProfile(p, BOOK, tagsData) : null;

  $('duelEmpty').hidden = !!c;
  $('duelMeta').textContent = F.formatDuelMeta(p, count(p));
  for (const key of ['showInfo', 'challenge', 'pause']) $(key).hidden = !c || scrollMode;

  const showScrollBar = Boolean(c && report);
  $('scrollBarWrap').hidden = !showScrollBar || scrollMode;
  $('openScroll').hidden = !c || !report?.formalCount || scrollMode;
  if (report && c) {
    $('scrollBar').max = I.SCROLL_SIZE;
    $('scrollBar').value = report.scrollProgress;
    $('scrollText').textContent = report.scrollReady
      ? `第 ${report.scrollNumber} 卷已满 ${I.SCROLL_SIZE}/${I.SCROLL_SIZE} 场，可收卷回读`
      : `本卷第 ${report.scrollNumber} 卷 · ${report.scrollProgress} / ${I.SCROLL_SIZE} 场`;
    $('openScroll').className = report.scrollReady ? 'primary sm' : 'ghost sm';
    $('openScroll').textContent = report.scrollReady ? '收卷看《诗心小笺》' : '提前收卷回读';
  }

  $('duelArea').hidden = !c || scrollMode;
  $('scrollPanel').hidden = !c || !scrollMode;

  if (!c) return;
  if (scrollMode) {
    renderScrollView().catch(fail);
    return;
  }

  const a = BOOK.get(c.a), b = BOOK.get(c.b);
  renderVerseInto($('poemA'), a, '此作品的题库块尚未下载。');
  renderVerseInto($('poemB'), b, '此作品的题库块尚未下载。');
  $('poemA').scrollTop = $('poemB').scrollTop = 0;
  updateBookmarkButton($('markA'), c.a);
  updateBookmarkButton($('markB'), c.b);

  for (const [label, w] of [['A', a], ['B', b]]) {
    $('info' + label).hidden = !exposed;
    $('info' + label).textContent = w ? w.title + ' · ' + w.author + ' · ' + (w.era || '待核实') : '';
  }
  $('showInfo').textContent = exposed ? '重新隐藏作品信息' : '查看作品信息';
  $('challengeBanner').hidden = !c.challenge;
  for (const key of ['aWin', 'bWin', 'draw', 'skip']) $(key).disabled = busy || !a || !b;
  $('undo').disabled = busy || count(p) === 0;
  $('challenge').disabled = busy;
  const target = $('lastPearl');
  target.replaceChildren();
  if (pendingPearl) {
    target.append(el('span', '上回遗珠：' + display(pendingPearl) + ' '));
    if (!p.candidateIds.includes(pendingPearl)) {
      const button = el('button', '加入当前候选池', 'ghost sm');
      button.onclick = async () => { if (confirm('加入这 1 首作品并保留全部历史投票？')) await change(p => E.expandPool(p, [pendingPearl], manifest.version)); };
      target.append(button);
    }
  }
}

async function renderModal(id) {
  modalWorkId = id;
  await byIds([id]);
  const w = workObj(id);
  if (!w) throw Error('此作品尚未下载到本地。');

  $('modalTitle').textContent = w.title;
  $('modalMeta').textContent = `${w.author} · ${w.era || '待核实'} · ${(w.genres ?? []).join(' / ')}${w.meter ? ' · ' + w.meter : ''}`;
  updateBookmarkButton($('modalBookmark'), id);

  const $tags = $('modalTags');
  $tags.replaceChildren();
  for (const t of tagsData?.workTags?.[id] ?? []) $tags.append(el('span', t, 'badge'));

  renderVerseInto($('modalVerse'), w, '正文暂未就绪。');

  const $noteBox = $('modalNoteSection');
  $noteBox.replaceChildren();
  const sysNote = notesMap.get(id);
  if (sysNote) {
    $noteBox.append(el('h3', '名篇细读与字词简注'));
    if (sysNote.gloss?.length) {
      const ul = el('ul', undefined, 'gloss-list');
      for (const g of sysNote.gloss) {
        const li = el('li');
        li.append(el('strong', g.term + '：'), document.createTextNode(g.note));
        ul.append(li);
      }
      $noteBox.append(ul);
    }
    $noteBox.append(el('p', sysNote.appreciation));
    $noteBox.append(el('p', `—— ${sysNote.attribution || '编者细读札记'}`, 'muted'));
  } else {
    $noteBox.append(el('p', '此篇暂未收录编者赏析，欢迎在下方写下你的个人赏析或批注。', 'muted'));
  }

  const wn = workNotes.get(id);
  $('workNoteInput').value = wn?.note ?? '';
  $('workNoteStatus').textContent = wn?.note ? '已保存于本机' : '';
}

async function openWorkModal(id) {
  await renderModal(id);
  if (!$('workModal').open) $('workModal').showModal();
}

const rowsFor = p => [...E.replay(p).entries()].map(([id, s]) => ({ id, ...s })).sort((a, b) => Number(b.games >= 3) - Number(a.games >= 3) || Number(b.games > 0) - Number(a.games > 0) || b.elo - a.elo || b.games - a.games || a.id.localeCompare(b.id));
function tableRows(p) {
  let place = 0, prev = null;
  return rowsFor(p).map((r, i) => {
    if (r.games >= 3 && (prev === null || Math.abs(prev - r.elo) > 1e-7)) { place = i + 1; prev = r.elo; }
    return { ...r, place: r.games >= 3 ? place : null };
  });
}
const percent = r => r.games ? ((r.wins / r.games) * 100).toFixed(0) + '%' : '—';
function eventParts(e) { return [e.a ?? e.pair?.a ?? e.pair?.[0], e.b ?? e.pair?.b ?? e.pair?.[1], e.outcome ?? e.result, e.challenge ?? e.pair?.challenge]; }

async function refreshRank() {
  allProfilesCache = await D.listProfiles().catch(() => []);
  const p = active;
  const ids = new Set();
  if (p) {
    const n = $('rankLimit').value === 'all' ? Math.min(p.candidateIds.length, 200) : Number($('rankLimit').value);
    for (const id of tableRows(p).slice(0, n).map(r => r.id)) ids.add(id);
    for (const e of p.events.slice(-400)) { ids.add(e.a); ids.add(e.b); }
  }
  if (rankInsightScope === 'all') {
    for (const prof of allProfilesCache) {
      for (const e of (prof.events ?? []).slice(-120)) { ids.add(e.a); ids.add(e.b); }
    }
  }
  for (const id of workNotes.keys()) ids.add(id);
  if (ids.size) await byIds([...ids]);
  renderRank();
}

function renderRank() {
  const p = active, c = $('ranking');
  c.replaceChildren(); $('history').replaceChildren(); $('insight').replaceChildren(); $('moreHistory').hidden = true;
  $('rankScopeCurrent').setAttribute('aria-pressed', String(rankInsightScope === 'current'));
  $('rankScopeAll').setAttribute('aria-pressed', String(rankInsightScope === 'all'));

  if (rankInsightScope === 'all') {
    const allReport = I.analyzeAllProfiles(allProfilesCache, BOOK, tagsData);
    $('rankInsightSub').textContent = `跨档案总览：合并本机 ${allReport.profileCount} 个活跃评选档案，共 ${allReport.formalCount} 场正式对决（跨体裁／跨朝代样本最全面）。`;
    renderInsightBlocks($('insight'), allReport, { compact: false });
  } else if (!p) {
    $('rankInsightSub').textContent = '尚未选择评选档案；可切至「跨档案总览」或先从「档案」继续一场评选。';
    $('insight').append(el('p', '当前未选中档案，暂不展示单档小笺。', 'muted'));
  } else {
    const report = I.analyzeProfile(p, BOOK, tagsData, { scope: 'profile' });
    $('rankInsightSub').textContent = `${p.name} · 累计 ${report.formalCount} 场正式对决；统计异家／异体裁交锋表现与古人知音相性。`;
    renderInsightBlocks($('insight'), report, { compact: false });
  }

  if (!p) { $('rankSummary').textContent = '尚未选择评选档案（下方个人榜与历史对战针对当前选中档案）。'; return; }

  const rows = tableRows(p), show = $('rankLimit').value === 'all' ? Math.min(200, rows.length) : Number($('rankLimit').value);
  const old = new Map(tableRows({ ...p, events: p.events.slice(0, Math.max(0, p.events.length - 30)) }).map(r => [r.id, r.place]));
  $('rankSummary').textContent = p.name + ' · ' + rows.filter(r => r.games >= 3).length + ' 首有试排名次。低于 3 场不编号；点击诗名可细读赏析或写批注。';
  for (const r of rows.slice(0, show)) {
    const tr = el('tr'), w = BOOK.get(r.id), before = old.get(r.id);
    const trend = r.place && before ? String(before - r.place) : '—';
    tr.append(el('td', r.place ?? '—'));

    const workTd = el('td', undefined, 'rank-work');
    const workBtn = el('button', w ? w.title + ' · ' + w.author : r.id, 'link-btn');
    workBtn.onclick = () => openWorkModal(r.id);
    workTd.append(workBtn);
    if (notesMap.has(r.id)) workTd.append(el('span', '赏', 'badge accent'));
    if (workNotes.get(r.id)?.note) workTd.append(el('span', '注', 'badge warm'));
    if (workNotes.get(r.id)?.bookmarked) workTd.append(el('span', '藏', 'badge'));
    tr.append(workTd);

    tr.append(el('td', r.games ? r.elo.toFixed(1) : '—'));
    tr.append(el('td', percent(r) + '／' + r.games));
    tr.append(el('td', trend));
    c.append(tr);
  }

  const label = { a: '甲胜', b: '乙胜', draw: '平局', skip: '跳过', 1: '甲胜', 0: '乙胜', 0.5: '平局' };
  for (const e of p.events.slice(-historyLimit).reverse()) {
    const [a, b, o, ch] = eventParts(e);
    const reveal = $('historyReveal').checked;
    const li = el('li');
    li.append(document.createTextNode((ch ? '遗珠 · ' : '') + (label[o] ?? o ?? '')));
    if (reveal) {
      li.append(document.createTextNode(' · '));
      const ba = el('button', display(a), 'link-btn'); ba.onclick = () => openWorkModal(a);
      const bb = el('button', display(b), 'link-btn'); bb.onclick = () => openWorkModal(b);
      li.append(ba, document.createTextNode(' / '), bb);
    }
    $('history').append(li);
  }
  $('moreHistory').hidden = p.events.length <= historyLimit;
}

function updateSearchState() {
  if (searching) { $('searchState').textContent = '正在检索题库…'; return; }
  if (searchError) { $('searchState').textContent = '检索失败：' + searchError; return; }
  if (!searchRan) { $('searchState').textContent = '输入作者、题目或词牌后点击检索，或直接勾选「仅看有赏析名篇」浏览。 · 已勾选 ' + PICKED.size + ' 首'; return; }
  if (!list.length) { $('searchState').textContent = '未找到匹配作品（可放宽开擂范围筛选） · 已勾选 ' + PICKED.size + ' 首'; return; }
  $('searchState').textContent = '检索结果 ' + list.length + ' 首 · 已勾选 ' + PICKED.size + ' 首';
}

function renderWorks() {
  updateSearchState(); $('works').replaceChildren();
  for (const w of list.slice(0, limit)) {
    const d = el('details', undefined, 'entry'), sum = el('summary');
    sum.append(el('span', w.title + ' · ' + w.author + ' · ' + w.era));
    if (notesMap.has(w.id)) sum.append(el('span', '赏', 'badge accent'));
    if (workNotes.get(w.id)?.note) sum.append(el('span', '注', 'badge warm'));
    if (workNotes.get(w.id)?.bookmarked) sum.append(el('span', '藏', 'badge'));

    const detail = el('p', BOOK.get(w.id)?.text ?? '正在打开正文…', 'fulltext');
    const sysBox = el('div');
    const sysNote = notesMap.get(w.id);
    if (sysNote) {
      sysBox.className = 'modal-note-box';
      sysBox.append(el('p', '【名篇细读】' + sysNote.appreciation));
    }
    d.addEventListener('toggle', async () => { if (d.open) { await byIds([w.id]); detail.textContent = BOOK.get(w.id)?.text ?? '此题库块未下载。'; } });
    d.append(sum, detail, sysBox, el('p', [...w.genres, w.status].filter(Boolean).join(' · '), 'muted'));
    const source = typeof w.source === 'string' ? w.source : w.source?.path ?? w.source?.name ?? w.source?.id;
    if (source) d.append(el('p', '来源：' + source, 'muted'));

    const foot = el('div', undefined, 'row compact-row');
    const label = el('label', '纳入自定义候选池'), check = el('input');
    check.type = 'checkbox'; check.checked = PICKED.has(w.id);
    check.onchange = () => { if (check.checked) PICKED.add(w.id); else PICKED.delete(w.id); updateSearchState(); };
    label.prepend(check);

    const openBtn = el('button', '细读与写批注', 'ghost xs');
    openBtn.onclick = () => openWorkModal(w.id);
    foot.append(label, openBtn);
    d.append(foot);
    $('works').append(d);
  }
  $('moreWorks').hidden = list.length <= limit;
}

async function listProfiles() {
  const profiles = await D.listProfiles(), region = $('profileList');
  region.replaceChildren();
  if (!profiles.length) region.append(el('p', '本机暂无档案。', 'muted'));
  for (const p of profiles) {
    const row = el('div', undefined, 'entry'), buttons = el('div', undefined, 'row');
    row.append(el('strong', p.name), el('p', F.formatProfileMeta(p, count(p)), 'muted'));
    const resume = el('button', '继续评选', 'primary'), del = el('button', '删除档案', 'danger');
    resume.onclick = () => switchProfile(p).catch(fail);
    del.onclick = async () => {
      if (!confirm('永久删除「' + p.name + '」？如需保留，请先导出备份。')) return;
      try { await D.deleteProfile(p.id, p.revision); if (active?.id === p.id) active = null; await listProfiles(); } catch (e) { fail(e); }
    };
    buttons.append(resume, del); row.append(buttons); region.append(row);
  }
}

function download(data, name, type) {
  const a = el('a'), url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
async function copy(v) { await navigator.clipboard.writeText(v); say('链接已复制。'); }
function sharedUrl() {
  const u = new URL('./', location.href);
  const data = { v: 1, f: filters(), size: $('size').value, custom: validSize() === Infinity ? null : validSize(), seed };
  if ($('selection').value === 'picked') { if (PICKED.size > 500) throw Error('自定义候选池超过 500 首，建议分享筛选设置或导出作品 ID。'); data.ids = [...PICKED]; }
  u.hash = 'arena=' + encodeURIComponent(JSON.stringify(data));
  return u.href;
}
function readShared() {
  if (!location.hash.startsWith('#arena=')) return;
  try {
    const raw = location.hash.slice(7); if (raw.length > 120000) throw Error();
    const x = JSON.parse(decodeURIComponent(raw)); if (x.v !== 1) throw Error();
    for (const k of ['genre', 'era']) $(k).value = ALL;
    for (const k of ['author', 'theme', 'meter', 'profileName']) $(k).value = '';
    $('selection').value = 'pool'; $('size').value = '100'; $('customLabel').hidden = true;
    PICKED.clear();
    for (const k of ['genre', 'era', 'author', 'theme', 'meter']) if (typeof x.f?.[k] === 'string' && x.f[k].length <= 100) $(k).value = x.f[k] || (['genre', 'era'].includes(k) ? ALL : '');
    if ([...$('size').options].some(o => o.value === x.size)) $('size').value = x.size;
    if (Number.isSafeInteger(x.custom) && x.custom >= 2) $('customSize').value = x.custom;
    if (Number.isSafeInteger(x.seed)) { seed = x.seed >>> 0; pendingSharedSeed = seed; }
    for (const id of idsOf(x.ids)) PICKED.add(id);
    if (PICKED.size) $('selection').value = 'picked';
    $('customLabel').hidden = $('size').value !== 'custom';
    syncMeterVisibility();
    renderActiveFilters();
    $('moreFilters').open = F.hasAdvancedFilters(filters());
    say('已载入分享设置，确认后可创建新的本地评选。');
  } catch { say('分享设置无法读取。'); }
}
function formatBackup(p) { const data = E.encodeBackup(p); download(data, 'qijue-arena-backup.json', 'application/json'); }

async function saveInsightPoster(scopeOverride = null) {
  const targetScope = scopeOverride ?? (scrollMode ? scrollScope : (rankInsightScope === 'all' ? 'all' : 'profile'));
  let fullReport, titleName, subtitle;

  if (targetScope === 'all') {
    const profiles = allProfilesCache.length ? allProfilesCache : await D.listProfiles();
    const pre = I.analyzeAllProfiles(profiles, BOOK, tagsData);
    await byIds(pre.topWorks.slice(0, 3).map(r => r.id));
    fullReport = I.analyzeAllProfiles(profiles, BOOK, tagsData);
    if (!fullReport.formalCount) throw Error('暂无跨档案正式对决记录。');
    titleName = '全档案诗心总笺';
    subtitle = `跨档案总览（${fullReport.profileCount} 个档案） · 累计 ${fullReport.formalCount} 场盲评`;
  } else {
    if (!active) throw Error('请先选择评选。');
    const pre = I.analyzeProfile(active, BOOK, tagsData, { scope: targetScope });
    await byIds(pre.topWorks.slice(0, 3).map(r => r.id));
    fullReport = I.analyzeProfile(active, BOOK, tagsData, { scope: targetScope });
    titleName = active.name;
    subtitle = targetScope === 'scroll'
      ? `${active.name} · 仅看第 ${fullReport.scrollNumber} 卷（${fullReport.formalCount} 场盲评）`
      : `${active.name} · 累计 ${fullReport.formalCount} 场盲评对决`;
  }

  const topWorks = fullReport.topWorks.slice(0, 3).map(r => ({ ...r, display: display(r.id) }));
  const favoriteAuthor = fullReport.authors.find(a => a.total >= 2) ?? null;

  let noteExcerpt = null;
  for (const r of fullReport.topWorks) {
    const wn = workNotes.get(r.id);
    if (wn?.note) { noteExcerpt = { title: display(r.id), text: wn.note }; break; }
  }
  if (!noteExcerpt) {
    for (const [id, wn] of workNotes) {
      if (wn?.note) { await byIds([id]); noteExcerpt = { title: display(id), text: wn.note }; break; }
    }
  }

  const cnv = el('canvas');
  I.drawScrollPoster(cnv, {
    profileName: titleName,
    subtitle,
    formalCount: fullReport.formalCount,
    topWorks,
    styles: fullReport.styles,
    favoriteAuthor,
    soulmate: fullReport.soulmate,
    noteExcerpt
  });
  cnv.toBlob(blob => { if (blob) download(blob, '千古诗擂-诗心小笺.png', 'image/png'); });
}

async function dumpRank(kind) {
  if (!active) throw Error('请先选择评选。');
  const rows = tableRows(active), visible = $('rankLimit').value === 'all' ? rows : rows.slice(0, Number($('rankLimit').value));
  if (visible.length <= 200) await byIds(visible.map(r => r.id)); else await getMeta(manifest.shards, {}, Infinity);
  const title = '千古诗擂 · 个人榜单';
  if (kind === 'png') {
    const sample = visible.filter(r => r.place).slice(0, 20);
    if (!sample.length) throw Error('暂时没有达到试排名次门槛的作品。');
    const cnv = el('canvas'); cnv.width = 960; cnv.height = 200 + sample.length * 55; const c = cnv.getContext('2d');
    c.fillStyle = '#f4efe5'; c.fillRect(0, 0, cnv.width, cnv.height); c.fillStyle = '#244f46'; c.font = 'bold 56px sans-serif'; c.fillText(title, 55, 88);
    c.font = '24px sans-serif'; c.fillText('仅代表个人投票 · ' + active.events.length + ' 场记录', 55, 136); c.font = '29px sans-serif';
    sample.forEach((r, i) => c.fillText(r.place + '. ' + display(r.id).slice(0, 29) + '  ' + r.elo.toFixed(1), 55, 194 + i * 55));
    cnv.toBlob(blob => { if (blob) download(blob, '千古诗擂-个人榜.png', 'image/png'); });
    return;
  }
  const values = visible.map(r => [r.place ?? '', (BOOK.get(r.id) ?? METADATA.get(r.id))?.title ?? r.id, (BOOK.get(r.id) ?? METADATA.get(r.id))?.author ?? '', r.games ? r.elo.toFixed(2) : '', r.wins, r.draws, r.losses, r.games]);
  const header = ['名次', '作品', '作者', 'Elo', '胜', '平', '负', '样本'];
  const quote = v => '"' + String(v).replaceAll('"', '""') + '"';
  if (kind === 'csv') download('\uFEFF' + [header, ...values].map(r => r.map(quote).join(',')).join('\r\n'), '千古诗擂-个人榜.csv', 'text/csv;charset=utf-8');
  else download('# ' + title + '\n\n' + [header, header.map(() => '---'), ...values].map(r => '| ' + r.map(x => String(x).replaceAll('|', '\\|')).join(' | ') + ' |').join('\n'), '千古诗擂-个人榜.md', 'text/markdown;charset=utf-8');
}

async function createProfile(presetSpec = null) {
  if (!manifest) throw Error('题库尚未就绪。');
  const button = $('create'), presetButtons = [...document.querySelectorAll('.preset-card')];
  button.disabled = true; presetButtons.forEach(b => b.disabled = true);
  try {
    const spec = presetSpec && typeof presetSpec === 'object' ? presetSpec : null;
    const presetTitle = typeof presetSpec === 'string' ? presetSpec : (spec?.name ?? '');
    const picked = spec ? Boolean(spec.picked) : ($('selection').value === 'picked');
    const f = picked ? {} : F.effectiveFilters(spec?.filter ?? filters());
    const howMany = spec ? spec.size : validSize();
    const snapName = presetTitle || $('profileName').value.trim();
    const runSeed = spec
      ? ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0) || 1
      : (pendingSharedSeed ?? (((Date.now() ^ (Math.random() * 0x100000000)) >>> 0) || 1));
    if (!spec) pendingSharedSeed = null;
    const shuffleRun = xs => seeded(xs, runSeed);

    let candidates;
    if (picked) {
      const checked = await Promise.all([...PICKED].map(async id => {
        const idx = (await bucketMap(bucket(id)))[id];
        return Number.isInteger(idx) ? id : null;
      }));
      candidates = checked.filter(Boolean);
    } else {
      if (Number.isFinite(howMany) && !presets.length) {
        throw Error('题库分层索引尚未就绪，请联网刷新后重试。');
      }
      const matchedScopes = scopes(f);
      const allowed = new Set(matchedScopes.map(s => s.path));
      const tierPools = [];
      const seen = new Set();
      let collectedCount = 0;

      if (Number.isFinite(howMany) && presets.length) {
        for (const layer of presets) {
          if (collectedCount >= howMany) break;
          const ids = (layer?.ids ?? []).filter(id => id && !seen.has(id));
          if (!ids.length) { tierPools.push([]); continue; }

          const usedBuckets = [...new Set(ids.map(bucket))];
          const bucketMaps = new Map(await Promise.all(usedBuckets.map(async b => [b, await bucketMap(b)])));

          const entries = [];
          const shardSet = new Set();
          for (const id of ids) {
            const shardIdx = bucketMaps.get(bucket(id))?.[id];
            const sh = Number.isInteger(shardIdx) ? manifest.shards[shardIdx] : null;
            if (sh && allowed.has(sh.path)) {
              entries.push(id);
              shardSet.add(sh);
            }
          }
          const shardsToLoad = [...shardSet];
          for (let i = 0; i < shardsToLoad.length; i += 6) {
            await Promise.all(shardsToLoad.slice(i, i + 6).map(metadata));
          }
          const layerPool = [];
          for (const id of entries) {
            if (seen.has(id)) continue;
            const meta = METADATA.get(id);
            if (meta && includes(f, meta)) {
              seen.add(id);
              layerPool.push({ id, author: meta.author });
            }
          }
          tierPools.push(layerPool);
          collectedCount += layerPool.length;
        }
      }

      let fallbackPool = [];
      if (collectedCount < howMany) {
        const allScopes = matchedScopes.length <= 36;
        const scanScopes = allScopes ? matchedScopes : shuffleRun(matchedScopes);
        const minNeeded = allScopes || !Number.isFinite(howMany)
          ? Infinity
          : Math.max(howMany * 3, (howMany - collectedCount) + collectedCount);
        const pool = await getMeta(scanScopes, f, minNeeded);
        fallbackPool = pool
          .filter(w => !seen.has(w.id))
          .map(w => ({ id: w.id, author: w.author }));
      }

      const maxPerAuthor = f.author || !Number.isFinite(howMany)
        ? Infinity
        : howMany <= 50
          ? 6
          : howMany <= 100
            ? 10
            : Math.max(10, Math.ceil(howMany * 0.12));

      candidates = F.selectBalancedCandidates(tierPools, fallbackPool, howMany, {
        shuffle: shuffleRun,
        maxPerAuthor
      });
    }

    if (candidates.length < 2) throw Error('当前范围少于 2 首，换个筛选条件或再勾选一首。');
    const finalName = snapName || F.formatDefaultProfileName(f, candidates.length, picked);
    let p = E.createProfile({ name: finalName, candidateIds: candidates, filter: f, catalogVersion: manifest.version });
    p = await D.saveProfile(makePair(p));
    await switchProfile(p);
    if (!picked && Number.isFinite(howMany) && candidates.length < howMany) say('这个范围不足 ' + howMany + ' 首，已按实际 ' + candidates.length + ' 首创建。');
    else say();
  } finally { button.disabled = false; presetButtons.forEach(b => b.disabled = false); }
}

async function launchPreset(key) {
  const spec = QUICK_PRESETS[key]; if (!spec || !manifest) return;
  await createProfile({
    name: spec.name,
    size: Number(spec.size),
    picked: false,
    filter: { genre: spec.genre, era: spec.era === ALL ? '' : spec.era, author: '', theme: '', meter: '' }
  });
}

async function runSearch() {
  if (!manifest) throw Error('题库尚未就绪。');
  const seq = ++searchSeq, q = $('search').value.trim(), f = filters();
  const onlyAnnotated = $('filterAnnotated').checked;
  const onlyMarked = $('filterMarked').checked;
  searching = true; searchError = ''; searchRan = true;
  $('searchGo').disabled = true; $('works').setAttribute('aria-busy', 'true');
  updateSearchState();
  try {
    let rows;
    if (onlyAnnotated || onlyMarked) {
      const targetIds = onlyAnnotated && onlyMarked
        ? [...notesMap.keys()].filter(id => workNotes.has(id))
        : onlyAnnotated
          ? [...notesMap.keys()]
          : [...workNotes.keys()];
      await byIds(targetIds);
      rows = targetIds
        .map(id => workObj(id))
        .filter(w => w && includes(f, w) && (!q || [w.title, w.author, w.meter].some(x => matches(q, x))));
    } else {
      rows = (await getMeta(scopes(), f)).filter(w => !q || [w.title, w.author, w.meter].some(x => matches(q, x)));
    }
    if (seq !== searchSeq) return;
    list = rows; limit = 24; searching = false; renderWorks();
  } catch (e) {
    if (seq !== searchSeq) return;
    searching = false;
    searchError = navigator.onLine ? (e?.message || '请稍后重试') : '当前离线，且该范围索引尚未下载';
    updateSearchState();
  } finally {
    if (seq === searchSeq) {
      searching = false;
      $('searchGo').disabled = false;
      $('works').setAttribute('aria-busy', 'false');
    }
  }
}

function wire() {
  for (const b of document.querySelectorAll('nav button')) b.onclick = () => showPage(b.dataset.page);
  for (const b of document.querySelectorAll('.preset-card')) b.addEventListener('click', () => Promise.resolve().then(() => launchPreset(b.dataset.preset)).catch(fail));
  bind('create', () => createProfile()); bind('shareSettings', () => copy(sharedUrl())); bind('shareHome', () => copy(root.href));
  $('genre').onchange = () => { syncMeterVisibility(); renderActiveFilters(); };
  $('era').onchange = renderActiveFilters;
  for (const id of ['author', 'theme', 'meter']) $(id).addEventListener('input', renderActiveFilters);
  $('size').onchange = () => { $('customLabel').hidden = $('size').value !== 'custom'; };
  for (const [name, o] of [['aWin', 'a'], ['bWin', 'b'], ['draw', 'draw'], ['skip', 'skip']]) bind(name, async () => {
    const p = active; if (!p || busy) return; const c = current(p);
    if (c?.challenge) pendingPearl = [c.a, c.b].find(x => !p.candidateIds.includes(x)) ?? null;
    await change(p => makePair(E.recordVote(p, o)));
  });
  bind('markA', () => toggleBookmark(current(active)?.a));
  bind('markB', () => toggleBookmark(current(active)?.b));
  bind('openScroll', () => { scrollMode = true; renderDuel(); window.scrollTo(0, 0); });
  bind('resumeDuel', () => { scrollMode = false; scrollRevealed = false; renderDuel(); window.scrollTo(0, 0); });
  bind('revealScroll', () => { scrollRevealed = true; renderScrollView().catch(fail); });
  bind('scrollScopeProfile', () => { scrollScope = 'profile'; renderScrollView().catch(fail); });
  bind('scrollScopeCurrent', () => { scrollScope = 'scroll'; renderScrollView().catch(fail); });
  bind('rankScopeCurrent', () => { rankInsightScope = 'current'; refreshRank().catch(fail); });
  bind('rankScopeAll', () => { rankInsightScope = 'all'; refreshRank().catch(fail); });
  bind('scrollPoster', () => saveInsightPoster(scrollScope));
  bind('posterBtn', () => saveInsightPoster(rankInsightScope === 'all' ? 'all' : 'profile'));

  bind('undo', () => change(p => makePair(E.undoVote(p))));
  bind('pause', () => showPage('profiles'));
  bind('showInfo', () => { exposed = !exposed; renderDuel(); });
  bind('challenge', async () => {
    if (!active || busy) return;
    if (current(active)?.challenge) { await change(p => makePair({ ...p, current: null })); return; }
    const f = active.filter ?? {}, raw = manifest.shards.filter(s => (!f.genre || !s.genres?.length || s.genres.includes(f.genre)) && (!f.era || !s.eras?.length || s.eras.includes(f.era)));
    const outside = (await getMeta(seeded(raw), f, active.candidateIds.length + 30)).filter(w => !active.candidateIds.includes(w.id));
    if (!outside.length) throw Error('当前范围没有可作为遗珠的池外作品。');
    const a = outside[Math.floor(Math.random() * outside.length)].id, b = active.candidateIds[Math.floor(Math.random() * active.candidateIds.length)];
    await change(p => E.setPair(p, Math.random() < .5 ? [a, b] : [b, a], { challenge: true }));
  });

  bind('searchGo', runSearch);
  $('search').onkeydown = e => { if (e.key === 'Enter') $('searchGo').click(); };
  $('filterAnnotated').onchange = () => { if ($('filterAnnotated').checked || $('filterMarked').checked || searchRan) runSearch().catch(fail); };
  $('filterMarked').onchange = () => { if ($('filterAnnotated').checked || $('filterMarked').checked || searchRan) runSearch().catch(fail); };

  bind('moreWorks', () => { limit += 24; renderWorks(); });
  bind('usePicked', () => { $('selection').value = 'picked'; showPage('setup'); });
  bind('expand', async () => {
    if (!active) throw Error('请先选择一个评选档案。');
    const add = [...PICKED].filter(id => !active.candidateIds.includes(id));
    if (!add.length) throw Error('未勾选可以加入的作品。');
    if (confirm('加入 ' + add.length + ' 首并保留已有记录？')) await change(p => E.expandPool(p, add, manifest.version));
  });

  $('rankLimit').onchange = () => refreshRank().catch(fail);
  $('historyReveal').onchange = renderRank;
  bind('moreHistory', () => { historyLimit += 24; renderRank(); });
  for (const t of ['csv', 'md', 'png']) bind(t, () => dumpRank(t));

  bind('export', () => { if (!active) throw Error('请先从档案中选择一场。'); formatBackup([active]); });
  bind('exportAll', async () => { const a = await D.listProfiles(); if (!a.length) throw Error('没有可备份的档案。'); formatBackup(a); });
  bind('exportNotes', () => {
    const items = [...workNotes.values()];
    if (!items.length) throw Error('本机还没有批注或待细读书签。');
    download(JSON.stringify({ format: 'qijue-work-notes', version: 1, exportedAt: new Date().toISOString(), notes: items }, null, 2), 'qijue-work-notes.json', 'application/json');
  });
  bind('exportAnon', () => {
    if (!active) throw Error('请先选择一场评选。');
    download(JSON.stringify({ format: 'qijue-anonymous-events', version: 1, catalogVersion: active.catalogVersion, events: active.events.map(e => { const [a, b, outcome, challenge] = eventParts(e); return { a, b, outcome, challenge: !!challenge }; }) }, null, 2), 'qijue-anonymous-events.json', 'application/json');
  });
  bind('import', () => $('file').click());
  $('file').onchange = async () => {
    const file = $('file').files[0]; $('file').value = ''; if (!file) return;
    try {
      if (file.size > 32 * 1024 * 1024) throw Error('备份超过 32 MiB。');
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (parsed?.format === 'qijue-work-notes') {
        const countImported = await D.importWorkNotes(parsed.notes);
        workNotes = await D.listWorkNotes();
        say('已导入 ' + countImported + ' 条作品批注与书签。');
        return;
      }
      let legacy = [];
      if (parsed?.format === 'qijue-blind-rank') { for (const w of legacyMap) legacy[w.legacyIndex] = w.id; }
      const profiles = E.parseBackup(raw, legacy).map(p => { const allowed = p.candidateIds.filter(id => !retired(id)); return allowed.length >= 2 && allowed.length !== p.candidateIds.length ? makePair(E.replacePool({ ...p, current: null }, allowed, p.catalogVersion)) : p; });
      if (!confirm('导入 ' + profiles.length + ' 个档案为新副本，不会覆盖现有档案。确认？')) return;
      const result = await D.importProfiles(profiles);
      showPage('profiles');
      say('已导入 ' + (Array.isArray(result) ? result.length : profiles.length) + ' 个档案。');
    } catch (e) { fail(e); }
  };

  bind('modalClose', () => $('workModal').close());
  bind('modalBookmark', () => toggleBookmark(modalWorkId));
  bind('saveWorkNote', async () => {
    if (!modalWorkId) return;
    const prev = workNotes.get(modalWorkId) ?? { bookmarked: false };
    const next = await D.saveWorkNote(modalWorkId, { note: $('workNoteInput').value, bookmarked: prev.bookmarked });
    if (next) workNotes.set(modalWorkId, next); else workNotes.delete(modalWorkId);
    $('workNoteStatus').textContent = next?.note ? '已保存于本机' : '已清空批注';
    if (scrollMode) renderScrollView().catch(fail);
    if (!$('rank').hidden) renderRank();
    if (!$('library').hidden) renderWorks();
  });

  for (const [id, key] of [['themeMode', 'mode'], ['font', 'font']]) {
    try { const v = localStorage.getItem('qijue-pref-' + key); if (v) $(id).value = v; } catch {}
    document.documentElement.dataset[key] = $(id).value;
    $(id).onchange = () => { const v = $(id).value; document.documentElement.dataset[key] = v; try { localStorage.setItem('qijue-pref-' + key, v); } catch {} };
  }
}

function pwa() {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('install').hidden = false; });
  bind('install', async () => { if (installPrompt) { const t = installPrompt; installPrompt = null; $('install').hidden = true; await t.prompt(); } });
  if (!('serviceWorker' in navigator) || !isSecureContext) { $('pwaStatus').textContent = '此环境不支持 PWA。'; return; }
  const info = () => $('pwaStatus').textContent = navigator.onLine ? '离线页面已就绪；完整候选范围请按需下载。' : '当前离线；可继续使用已下载题库。';
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => {
    registration = r;
    const update = () => { $('applyUpdate').hidden = !r.waiting; if (r.active) info(); };
    update(); r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', update));
    addEventListener('online', info); addEventListener('offline', info);
    let applying = false;
    bind('applyUpdate', () => { if (r.waiting && !busy) { applying = true; r.waiting.postMessage('ACTIVATE_APP_UPDATE'); } });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (applying) location.reload(); });
  }).catch(() => { $('pwaStatus').textContent = '离线页面暂未准备好。'; });
  bind('pin', async () => {
    if (!manifest || !registration?.active) throw Error('请先联网等离线页面准备好。');
    if (!navigator.onLine) throw Error('下载题库需要联网。');
    const ss = scopes(), urls = [...ss.flatMap(s => [datURL(s).href, datURL({ path: s.index }).href]), ...Array.from({ length: manifest.lookupBuckets }, (_, i) => datURL({ path: 'data/id-' + i + '.json' }).href)], cache = await caches.open('qijue-books:' + new URL('./', location.href).pathname);
    $('pin').disabled = true; try {
      for (let i = 0; i < urls.length; i += 6) { await cache.addAll(urls.slice(i, i + 6)); $('setupHint').textContent = '下载题库 ' + Math.min(i + 6, urls.length) + '／' + urls.length + ' 块'; }
      if ((await Promise.all(urls.map(u => cache.match(u)))).some(x => !x)) throw Error('部分题库无法验证，稍后联网重试。');
      say('已缓存 ' + urls.length + ' 块，可离线使用。设备清理浏览器数据后需要重新下载。');
    } finally { $('pin').disabled = false; }
  });
}

async function init() {
  wire(); pwa();
  $('create').disabled = true;
  document.querySelectorAll('.preset-card').forEach(b => b.disabled = true);
  const r = await fetch('./data/manifest.json'); if (!r.ok) throw Error('题库目录无法读取。'); manifest = await r.json();
  const [rf, legacy, tf, nf, savedNotes] = await Promise.all([
    fetch('./data/presets.json').catch(() => null),
    fetch('./data/legacy-map.json').catch(() => null),
    fetch('./data/tags.json').catch(() => null),
    fetch('./data/notes.json').catch(() => null),
    D.listWorkNotes().catch(() => new Map())
  ]);
  if (rf?.ok) { const p = await rf.json(); presets = Array.isArray(p) ? p : (p.strata || p.tiers || p.presets || []); }
  if (!presets.length) throw Error('题库分层索引加载失败，请刷新页面重试。');
  if (legacy?.ok) legacyMap = (await legacy.json()).items || [];
  if (tf?.ok) tagsData = await tf.json();
  if (nf?.ok) {
    const nJson = await nf.json();
    notesMap = new Map(Object.entries(nJson?.notes ?? {}));
  }
  workNotes = savedNotes;

  opts($('genre'), [ALL, ...known(genreList, manifest.shards.flatMap(s => s.genres || []))]);
  opts($('era'), [ALL, ...known(eraList, manifest.shards.flatMap(s => s.eras || []))]);
  syncMeterVisibility();
  renderActiveFilters();
  $('catalogLine').textContent = '已开放 ' + manifest.total + ' 首 · 题库 ' + manifest.version;
  const stat = $('stats'); stat.replaceChildren(el('span', '实际收录 ' + manifest.total + ' 首，' + manifest.shards.length + ' 个按需加载的数据块，含 ' + notesMap.size + ' 首名篇精编赏析。'));
  for (const [label, o] of [['朝代', manifest.stats?.byEra ?? manifest.stats?.eras], ['体裁', manifest.stats?.byGenre ?? manifest.stats?.genres]]) {
    if (o && !Array.isArray(o) && typeof o === 'object') stat.append(el('br'), el('span', label + '：' + Object.entries(o).map(([k, v]) => k + ' ' + v).join('、')));
  }
  $('presetStatus').textContent = '候选池按「传天下 → 镇国 → 鸣州 → 出县」四档优先抽取（以传世度为第一优先、兼顾文学性）；同层内随机抽选且限制单作者刷屏，入池后一律同分 1500 起步，不参与个人 Elo。';
  $('presetList').replaceChildren();
  for (const p of presets.slice(0, 20)) if (p?.label || p?.description) $('presetList').append(el('p', [p.label + (p.ids?.length ? '（' + p.ids.length + ' 首）' : ''), p.description].filter(Boolean).join('：')));
  $('presetList').append(el('p', '出县（第四优先）：全库其余全部作品，在耗尽前三档后自动随机补齐。'));
  $('create').disabled = false;
  document.querySelectorAll('.preset-card').forEach(b => b.disabled = false);
  readShared();
  addEventListener('hashchange', () => { if (location.hash.startsWith('#arena=')) { PICKED.clear(); $('selection').value = 'pool'; readShared(); showPage('setup'); } });
  await listProfiles();
}
init().catch(e => { fail(e); $('catalogLine').textContent = '题库或本地档案未完全就绪。'; });
