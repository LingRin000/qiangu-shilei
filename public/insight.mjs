import { replay } from './engine.mjs';

export const SCROLL_SIZE = 8;

function pairKey(a, b) {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function eventFields(e) {
  return [
    e?.a ?? e?.pair?.a ?? e?.pair?.[0],
    e?.b ?? e?.pair?.b ?? e?.pair?.[1],
    e?.outcome ?? e?.result,
    Boolean(e?.challenge ?? e?.pair?.challenge)
  ];
}

function makeCounter() {
  const map = new Map();
  return {
    record(label, workId, score) {
      if (!label) return;
      let item = map.get(label);
      if (!item) {
        item = { label, wins: 0, losses: 0, draws: 0, total: 0, works: new Set() };
        map.set(label, item);
      }
      item.total++;
      item.works.add(workId);
      if (score === 1) item.wins++;
      else if (score === 0) item.losses++;
      else item.draws++;
    },
    toList() {
      return [...map.values()]
        .map(item => {
          const rawRate = item.total ? (item.wins + 0.5 * item.draws) / item.total : 0.5;
          const smoothedRate = (item.wins + 0.5 * item.draws + 2) / (item.total + 4);
          const worksCount = item.works.size;
          const level = item.total >= 8 && worksCount >= 4
            ? 'clear'
            : item.total >= 4 && worksCount >= 2
              ? 'emerging'
              : 'low';
          return {
            label: item.label,
            wins: item.wins,
            losses: item.losses,
            draws: item.draws,
            total: item.total,
            worksCount,
            rawRate,
            smoothedRate,
            level
          };
        })
        .sort((a, b) =>
          (b.level === 'clear') - (a.level === 'clear')
          || (b.level === 'emerging') - (a.level === 'emerging')
          || b.smoothedRate - a.smoothedRate
          || b.total - a.total
          || a.label.localeCompare(b.label)
        );
    }
  };
}

function compareDimension(counter, labelsA, labelsB, idA, idB, outcome) {
  const setA = new Set((labelsA ?? []).filter(Boolean));
  const setB = new Set((labelsB ?? []).filter(Boolean));
  if (!setA.size || !setB.size) return;

  const onlyA = [...setA].filter(x => !setB.has(x));
  const onlyB = [...setB].filter(x => !setA.has(x));
  if (!onlyA.length && !onlyB.length) return;

  const scoreA = outcome === 'a' ? 1 : outcome === 'b' ? 0 : 0.5;
  const scoreB = 1 - scoreA;
  for (const label of onlyA) counter.record(label, idA, scoreA);
  for (const label of onlyB) counter.record(label, idB, scoreB);
}

export function matchSoulmate(formalCount, stylesList, genresList, tagsData) {
  const minGames = 6;
  if (formalCount < minGames) {
    return { ready: false, needed: minGames - formalCount, matches: [] };
  }
  const poets = tagsData?.poetProfiles ?? [];
  if (!poets.length) {
    return { ready: true, needed: 0, matches: [] };
  }

  const styleMap = new Map(stylesList.map(s => [s.label, s]));
  const genreMap = new Map(genresList.map(g => [g.label, g]));

  const scored = poets.map(poet => {
    let score = 0;
    const matchedTags = [];
    for (const tag of poet.tags ?? []) {
      const s = styleMap.get(tag);
      if (s && s.total >= 2) {
        const lift = (s.smoothedRate - 0.5) * Math.min(s.total, 12);
        score += lift * 2;
        if (s.smoothedRate >= 0.52) matchedTags.push(tag);
      }
    }
    for (const g of poet.genres ?? []) {
      const gm = genreMap.get(g);
      if (gm && gm.total >= 2 && gm.smoothedRate >= 0.5) {
        score += (gm.smoothedRate - 0.5) * 3;
      }
    }
    return {
      author: poet.author,
      title: poet.title,
      tagline: poet.tagline,
      matchedTags,
      score,
      summary: matchedTags.length
        ? `你在「${matchedTags.join('、')}」上与${poet.author}一脉颇有呼应。`
        : `可循${poet.author}代表名篇，试读其「${(poet.tags ?? []).slice(0, 2).join('、')}」之境。`
    };
  });

  scored.sort((a, b) => b.score - a.score || b.matchedTags.length - a.matchedTags.length);
  return {
    ready: true,
    needed: 0,
    matches: scored.slice(0, 2)
  };
}

function extractFormalEvents(profile) {
  const out = [];
  for (const rawEv of profile?.events ?? []) {
    const [a, b, rawOutcome, isChallenge] = eventFields(rawEv);
    if (isChallenge || !a || !b) continue;
    const outcome = rawOutcome === 1 ? 'a' : rawOutcome === 0 ? 'b' : rawOutcome === 0.5 ? 'draw' : rawOutcome;
    if (outcome !== 'a' && outcome !== 'b' && outcome !== 'draw') continue;
    out.push({ a, b, outcome, at: rawEv.at ?? null });
  }
  return out;
}

function runAnalysis(events, booksMap, tagsData, { initial = 1500, k = 32, minGamesForRank = 3 } = {}) {
  const workTags = tagsData?.workTags ?? {};
  const elo = new Map();
  const games = new Map();
  const winsMap = new Map();
  const drawsMap = new Map();
  const lossesMap = new Map();
  const streakNow = new Map();
  const maxStreak = new Map();
  const seenPairs = new Set();

  const authorCounter = makeCounter();
  const eraCounter = makeCounter();
  const genreCounter = makeCounter();
  const styleCounter = makeCounter();

  const annotated = [];
  const upsets = [];

  for (const ev of events) {
    const { a, b, outcome } = ev;
    const ra = elo.get(a) ?? initial;
    const rb = elo.get(b) ?? initial;
    const ga = games.get(a) ?? 0;
    const gb = games.get(b) ?? 0;

    const score = outcome === 'a' ? 1 : outcome === 'b' ? 0 : 0.5;
    const exp = 1 / (1 + 10 ** ((rb - ra) / 400));
    const step = k * (score - exp);
    elo.set(a, ra + step);
    elo.set(b, rb - step);
    games.set(a, ga + 1);
    games.set(b, gb + 1);

    if (outcome === 'a') {
      winsMap.set(a, (winsMap.get(a) ?? 0) + 1);
      lossesMap.set(b, (lossesMap.get(b) ?? 0) + 1);
    } else if (outcome === 'b') {
      winsMap.set(b, (winsMap.get(b) ?? 0) + 1);
      lossesMap.set(a, (lossesMap.get(a) ?? 0) + 1);
    } else {
      drawsMap.set(a, (drawsMap.get(a) ?? 0) + 1);
      drawsMap.set(b, (drawsMap.get(b) ?? 0) + 1);
    }

    let upsetInfo = null;
    if (outcome !== 'draw' && ga >= 2 && gb >= 2) {
      const winner = outcome === 'a' ? a : b;
      const loser = outcome === 'a' ? b : a;
      const winPre = outcome === 'a' ? ra : rb;
      const losePre = outcome === 'a' ? rb : ra;
      if (losePre - winPre >= 16) {
        upsetInfo = { winner, loser, diff: Math.round(losePre - winPre) };
        upsets.push(upsetInfo);
      }
    }

    if (outcome === 'a') {
      const sa = (streakNow.get(a) ?? 0) + 1;
      streakNow.set(a, sa);
      streakNow.set(b, 0);
      maxStreak.set(a, Math.max(maxStreak.get(a) ?? 0, sa));
    } else if (outcome === 'b') {
      const sb = (streakNow.get(b) ?? 0) + 1;
      streakNow.set(b, sb);
      streakNow.set(a, 0);
      maxStreak.set(b, Math.max(maxStreak.get(b) ?? 0, sb));
    } else {
      streakNow.set(a, 0);
      streakNow.set(b, 0);
    }

    annotated.push({ a, b, outcome, at: ev.at ?? null, upset: upsetInfo });

    const pk = pairKey(a, b);
    if (seenPairs.has(pk)) continue;
    seenPairs.add(pk);

    const wa = booksMap.get(a);
    const wb = booksMap.get(b);
    if (wa && wb) {
      compareDimension(authorCounter, wa.author ? [wa.author] : [], wb.author ? [wb.author] : [], a, b, outcome);
      compareDimension(eraCounter, wa.era ? [wa.era] : [], wb.era ? [wb.era] : [], a, b, outcome);
      compareDimension(genreCounter, wa.genres ?? [], wb.genres ?? [], a, b, outcome);
      compareDimension(styleCounter, workTags[a] ?? [], workTags[b] ?? [], a, b, outcome);
    }
  }

  const topWorks = [...elo.keys()]
    .map(id => ({
      id,
      elo: elo.get(id) ?? initial,
      games: games.get(id) ?? 0,
      wins: winsMap.get(id) ?? 0,
      draws: drawsMap.get(id) ?? 0,
      losses: lossesMap.get(id) ?? 0
    }))
    .filter(r => r.games > 0)
    .sort((a, b) => Number(b.games >= minGamesForRank) - Number(a.games >= minGamesForRank) || b.elo - a.elo || b.wins - a.wins || a.id.localeCompare(b.id))
    .slice(0, 5);

  const streaks = [...maxStreak.entries()]
    .filter(([, len]) => len >= 2)
    .map(([id, length]) => ({ id, length, current: streakNow.get(id) ?? 0 }))
    .sort((a, b) => b.length - a.length || b.current - a.current)
    .slice(0, 4);

  const styles = styleCounter.toList();
  const genres = genreCounter.toList();

  return {
    annotated,
    authors: authorCounter.toList(),
    eras: eraCounter.toList(),
    genres,
    styles,
    streaks,
    upsets: upsets.slice(-3).reverse(),
    topWorks,
    soulmate: matchSoulmate(annotated.length, styles, genres, tagsData)
  };
}

export function analyzeProfile(profile, booksMap = new Map(), tagsData = null, options = {}) {
  const scrollSize = options.scrollSize ?? SCROLL_SIZE;
  const scope = options.scope === 'scroll' ? 'scroll' : 'profile';
  if (!profile) {
    return {
      scope,
      formalCount: 0,
      totalFormalCount: 0,
      scrollNumber: 1,
      scrollProgress: 0,
      scrollReady: false,
      scrollEvents: [],
      authors: [],
      eras: [],
      genres: [],
      styles: [],
      streaks: [],
      upsets: [],
      topWorks: [],
      soulmate: { ready: false, needed: 6, matches: [] }
    };
  }

  const initial = profile.config?.initial ?? 1500;
  const k = profile.config?.k ?? 32;
  const minGamesForRank = profile.config?.minGames ?? 3;
  const allFormal = extractFormalEvents(profile);
  const totalFormalCount = allFormal.length;
  const scrollProgress = totalFormalCount === 0 ? 0 : ((totalFormalCount - 1) % scrollSize) + 1;
  const scrollNumber = Math.max(1, Math.ceil(totalFormalCount / scrollSize));
  const sliceStart = Math.max(0, totalFormalCount - scrollProgress);

  const fullResult = runAnalysis(allFormal, booksMap, tagsData, { initial, k, minGamesForRank });
  const scrollEvents = fullResult.annotated.slice(sliceStart);

  if (scope === 'scroll') {
    const scrollRaw = allFormal.slice(sliceStart);
    const scrollResult = runAnalysis(scrollRaw, booksMap, tagsData, { initial, k, minGamesForRank: 1 });
    return {
      scope: 'scroll',
      formalCount: scrollRaw.length,
      totalFormalCount,
      scrollNumber,
      scrollProgress,
      scrollReady: totalFormalCount > 0 && totalFormalCount % scrollSize === 0,
      scrollEvents,
      authors: scrollResult.authors,
      eras: scrollResult.eras,
      genres: scrollResult.genres,
      styles: scrollResult.styles,
      streaks: scrollResult.streaks,
      upsets: scrollResult.upsets,
      topWorks: scrollResult.topWorks,
      soulmate: scrollResult.soulmate
    };
  }

  // 与 engine.replay 保持完全一致的榜首排序
  const replayed = replay(profile);
  const topWorks = [...replayed.entries()]
    .map(([id, s]) => ({ id, ...s }))
    .filter(r => r.games > 0)
    .sort((a, b) => Number(b.games >= minGamesForRank) - Number(a.games >= minGamesForRank) || b.elo - a.elo || b.wins - a.wins || a.id.localeCompare(b.id))
    .slice(0, 5);

  return {
    scope: 'profile',
    formalCount: totalFormalCount,
    totalFormalCount,
    scrollNumber,
    scrollProgress,
    scrollReady: totalFormalCount > 0 && totalFormalCount % scrollSize === 0,
    scrollEvents,
    authors: fullResult.authors,
    eras: fullResult.eras,
    genres: fullResult.genres,
    styles: fullResult.styles,
    streaks: fullResult.streaks,
    upsets: fullResult.upsets,
    topWorks,
    soulmate: fullResult.soulmate
  };
}

export function analyzeAllProfiles(profiles = [], booksMap = new Map(), tagsData = null) {
  const validProfiles = Array.isArray(profiles) ? profiles.filter(Boolean) : [];
  const merged = [];
  let activeCount = 0;

  for (const [pIdx, p] of validProfiles.entries()) {
    const evs = extractFormalEvents(p);
    if (evs.length) activeCount++;
    for (const [eIdx, ev] of evs.entries()) {
      const ts = ev.at ? Date.parse(ev.at) : NaN;
      merged.push({ ...ev, ts: Number.isFinite(ts) ? ts : null, pIdx, eIdx });
    }
  }

  merged.sort((a, b) => {
    if (a.ts !== null && b.ts !== null && a.ts !== b.ts) return a.ts - b.ts;
    if (a.ts !== null && b.ts === null) return -1;
    if (a.ts === null && b.ts !== null) return 1;
    return a.pIdx - b.pIdx || a.eIdx - b.eIdx;
  });

  const res = runAnalysis(merged, booksMap, tagsData, { initial: 1500, k: 32, minGamesForRank: 3 });

  return {
    scope: 'all',
    profileCount: activeCount,
    totalProfiles: validProfiles.length,
    formalCount: merged.length,
    totalFormalCount: merged.length,
    scrollNumber: 1,
    scrollProgress: 0,
    scrollReady: false,
    scrollEvents: [],
    authors: res.authors,
    eras: res.eras,
    genres: res.genres,
    styles: res.styles,
    streaks: res.streaks,
    upsets: res.upsets,
    topWorks: res.topWorks,
    soulmate: res.soulmate
  };
}

function wrapLines(ctx, text, maxWidth, maxLines = 3) {
  const lines = [];
  let line = '';
  for (const ch of String(text ?? '')) {
    if (ch === '\n') {
      if (line) lines.push(line);
      line = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

export function drawScrollPoster(canvas, payload) {
  const {
    profileName = '千古诗擂',
    subtitle = '',
    formalCount = 0,
    topWorks = [],
    styles = [],
    favoriteAuthor = null,
    soulmate = null,
    noteExcerpt = null
  } = payload;

  const width = 960;
  const topBlock = 230;
  const styleRows = Math.min(5, styles.filter(s => s.total >= 2).length);
  const workRows = Math.min(3, topWorks.length);
  const hasSoul = Boolean(soulmate?.ready && soulmate?.matches?.[0]);
  const hasExcerpt = Boolean(noteExcerpt?.text);

  const height = 270
    + (favoriteAuthor || hasSoul ? 165 : 70)
    + (styleRows ? 75 + styleRows * 48 : 40)
    + (workRows ? 75 + workRows * 58 : 40)
    + (hasExcerpt ? 130 : 0)
    + 90;

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 宣纸背景与双边框
  ctx.fillStyle = '#f5f1e8';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#244f46';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, width - 56, height - 56);
  ctx.strokeStyle = '#d4d3c5';
  ctx.lineWidth = 1;
  ctx.strokeRect(38, 38, width - 76, height - 76);

  // 朱砂方印
  ctx.strokeStyle = '#934b42';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(width - 134, 68, 66, 66);
  ctx.fillStyle = '#934b42';
  ctx.font = 'bold 26px "Songti SC", STSong, SimSun, serif';
  ctx.fillText('诗心', width - 127, 110);

  // 抬头
  ctx.fillStyle = '#244f46';
  ctx.font = 'bold 46px "Songti SC", STSong, SimSun, serif';
  ctx.fillText('千古诗擂 · 诗心小笺', 70, 112);

  ctx.fillStyle = '#58625a';
  ctx.font = '24px system-ui, "Microsoft YaHei", sans-serif';
  ctx.fillText(subtitle || `${profileName} · 已完成 ${formalCount} 场盲评对决`, 70, 158);

  ctx.strokeStyle = '#d4d3c5';
  ctx.beginPath();
  ctx.moveTo(70, 186);
  ctx.lineTo(width - 70, 186);
  ctx.stroke();

  let y = topBlock;

  // 知音与偏爱诗人
  if (favoriteAuthor || hasSoul) {
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(70, y - 24, width - 140, 128);
    ctx.strokeStyle = '#e6e3d8';
    ctx.strokeRect(70, y - 24, width - 140, 128);

    ctx.fillStyle = '#934b42';
    ctx.font = 'bold 20px system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillText('诗心相性与偏爱', 94, y + 10);

    ctx.fillStyle = '#252c28';
    ctx.font = '24px "Songti SC", STSong, SimSun, serif';
    const soulText = hasSoul
      ? `古人知音：${soulmate.matches[0].author}（${soulmate.matches[0].summary}）`
      : '古人知音：再完成几场对决即可揭示';
    for (const [idx, ln] of wrapLines(ctx, soulText, width - 190, 2).entries()) {
      ctx.fillText(ln, 94, y + 48 + idx * 32);
    }
    if (favoriteAuthor) {
      ctx.fillStyle = '#58625a';
      ctx.font = '20px system-ui, "Microsoft YaHei", sans-serif';
      ctx.fillText(`异家对阵偏爱：${favoriteAuthor.label}（${favoriteAuthor.wins} 胜 / ${favoriteAuthor.total} 场）`, 94, y + 88);
    }
    y += 150;
  } else {
    y += 20;
  }

  // 风格意象偏好条
  const showStyles = styles.filter(s => s.total >= 2).slice(0, 5);
  if (showStyles.length) {
    ctx.fillStyle = '#244f46';
    ctx.font = 'bold 24px system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillText('风格意象倾向', 70, y);
    y += 34;

    for (const item of showStyles) {
      ctx.fillStyle = '#252c28';
      ctx.font = '21px system-ui, "Microsoft YaHei", sans-serif';
      ctx.fillText(item.label, 70, y + 20);

      const barX = 190;
      const barW = 470;
      ctx.fillStyle = '#e6e3d8';
      ctx.fillRect(barX, y + 4, barW, 18);
      ctx.fillStyle = '#244f46';
      ctx.fillRect(barX, y + 4, Math.round(barW * Math.max(0.06, item.smoothedRate)), 18);

      ctx.fillStyle = '#58625a';
      ctx.font = '19px system-ui, "Microsoft YaHei", sans-serif';
      ctx.fillText(`${Math.round(item.rawRate * 100)}%（${item.wins}/${item.total} 场）`, barX + barW + 18, y + 20);
      y += 48;
    }
    y += 28;
  }

  // 本卷常留名篇
  if (workRows) {
    ctx.fillStyle = '#244f46';
    ctx.font = 'bold 24px system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillText('心仪居前名篇', 70, y);
    y += 42;
    for (const [i, item] of topWorks.slice(0, 3).entries()) {
      ctx.fillStyle = '#934b42';
      ctx.font = 'bold 24px "Songti SC", STSong, SimSun, serif';
      ctx.fillText(`${i + 1}.`, 70, y);
      ctx.fillStyle = '#252c28';
      ctx.font = '24px "Songti SC", STSong, SimSun, serif';
      ctx.fillText(`${item.display}  (Elo ${item.elo.toFixed(0)})`.slice(0, 34), 108, y);
      y += 48;
    }
    y += 18;
  }

  // 私人批注摘录
  if (hasExcerpt) {
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(70, y - 16, width - 140, 102);
    ctx.strokeStyle = '#e6e3d8';
    ctx.strokeRect(70, y - 16, width - 140, 102);
    ctx.fillStyle = '#244f46';
    ctx.font = 'bold 18px system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillText(`我的读诗札记 · ${noteExcerpt.title}`, 92, y + 14);
    ctx.fillStyle = '#252c28';
    ctx.font = '21px "Songti SC", STSong, SimSun, serif';
    for (const [idx, ln] of wrapLines(ctx, `「${noteExcerpt.text}」`, width - 185, 2).entries()) {
      ctx.fillText(ln, 92, y + 48 + idx * 28);
    }
  }

  ctx.fillStyle = '#58625a';
  ctx.font = '18px system-ui, "Microsoft YaHei", sans-serif';
  ctx.fillText('不问姓名，只论诗心 · 个人盲评记录', 70, height - 56);
}
