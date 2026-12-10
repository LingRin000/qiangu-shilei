const REGULAR_GENRES = new Set(['五言绝句', '七言绝句', '五言律诗', '七言律诗']);
const CI_GENRES = new Set(['词', '散曲']);
const IRREGULAR_GENRES = new Set(['词', '散曲', '杂言古诗', '诗经', '楚辞']);
const CLAUSE_END = /^([^，。！？；]*[，。！？；])(.*)$/;
const CI_PUNCT_END = /[，。！？；、：”’》）」』.,!?;:]$/;
const PUNCT_STRIP = /[\s\p{P}\p{S}]/gu;

export function meterApplies(genre) {
  return !genre || genre === '全部' || genre === '词' || genre === '散曲';
}

export function effectiveFilters(raw = {}) {
  const genre = String(raw.genre ?? '').trim();
  const era = String(raw.era ?? '').trim();
  const author = String(raw.author ?? '').trim();
  const theme = String(raw.theme ?? '').trim();
  const meter = meterApplies(genre) ? String(raw.meter ?? '').trim() : '';
  return { genre, era, author, theme, meter };
}

export function hasAdvancedFilters(f = {}) {
  return Boolean(f.era || f.author || f.theme || (meterApplies(f.genre) && f.meter));
}

export function formatDuelMeta(profile, eventCount = 0) {
  if (!profile) return '';
  const n = profile.candidateIds?.length ?? 0;
  const name = String(profile.name ?? '');
  const hasCount = n > 0 && name.includes(`${n} 首`);
  return hasCount ? `${name} · ${eventCount} 场记录` : `${name} · ${n} 首 · ${eventCount} 场记录`;
}

export function formatProfileMeta(profile, eventCount = 0) {
  if (!profile) return '';
  const n = profile.candidateIds?.length ?? 0;
  const name = String(profile.name ?? '');
  const hasCount = n > 0 && name.includes(`${n} 首`);
  return hasCount ? `${eventCount} 场记录` : `${n} 首 · ${eventCount} 场记录`;
}

export function formatDefaultProfileName(filter = {}, count = 0, picked = false) {
  const suffix = count > 0 ? ` · ${count} 首` : '';
  if (picked) return `自选作品${suffix}`;
  const parts = [filter.era, filter.genre, filter.author, filter.meter, filter.theme].filter(Boolean);
  return `${parts.length ? parts.join(' · ') : '跨体裁'}${suffix}`;
}

export function selectTieredCandidates(tierLists = [], fallbackPool = [], limit = Infinity, shuffle = xs => xs.slice()) {
  const out = [];
  const seen = new Set();
  const push = id => {
    if (out.length >= limit || !id || seen.has(id)) return false;
    seen.add(id);
    out.push(id);
    return out.length >= limit;
  };
  for (const layer of tierLists) {
    if (out.length >= limit) break;
    if (!Array.isArray(layer) || !layer.length) continue;
    for (const id of shuffle(layer)) {
      if (push(id)) break;
    }
  }
  if (out.length < limit && Array.isArray(fallbackPool) && fallbackPool.length) {
    for (const id of shuffle(fallbackPool)) {
      if (push(id)) break;
    }
  }
  return out;
}

export function selectBalancedCandidates(tierPools = [], fallbackPool = [], limit = Infinity, options = {}) {
  const shuffle = typeof options.shuffle === 'function' ? options.shuffle : (xs => xs.slice());
  const maxPerAuthor = Number.isFinite(options.maxPerAuthor) && options.maxPerAuthor > 0 ? options.maxPerAuthor : Infinity;
  const authorOf = typeof options.authorOf === 'function' ? options.authorOf : (item => (typeof item === 'string' ? '' : String(item?.author ?? '').trim()));
  const idOf = item => (typeof item === 'string' ? item : item?.id);

  const out = [];
  const seen = new Set();
  const authorCounts = new Map();

  const tryPush = (item, enforceCap) => {
    const id = idOf(item);
    if (out.length >= limit || !id || seen.has(id)) return false;
    const author = authorOf(item);
    if (enforceCap && author && (authorCounts.get(author) ?? 0) >= maxPerAuthor) return false;
    seen.add(id);
    out.push(id);
    if (author) authorCounts.set(author, (authorCounts.get(author) ?? 0) + 1);
    return out.length >= limit;
  };

  const fillPool = pool => {
    if (out.length >= limit || !Array.isArray(pool) || !pool.length) return;
    const ordered = shuffle(pool);
    if (Number.isFinite(maxPerAuthor)) {
      for (const item of ordered) {
        if (tryPush(item, true)) return;
      }
    }
    for (const item of ordered) {
      if (tryPush(item, false)) return;
    }
  };

  for (const layer of tierPools) {
    if (out.length >= limit) break;
    fillPool(layer);
  }
  if (out.length < limit) fillPool(fallbackPool);
  return out;
}

function splitClauses(line) {
  const out = [];
  let rest = line.trim();
  while (rest) {
    const m = CLAUSE_END.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    const head = m[1].trim();
    if (head) out.push(head);
    rest = m[2].trim();
  }
  return out;
}

function formatCiParagraphs(raw) {
  const blocks = raw.split(/\n{2,}/).map(b => b.trim()).filter(Boolean);
  return blocks.map(block => {
    const lines = block.split('\n').map(s => s.trim()).filter(Boolean);
    let out = '';
    for (const line of lines) {
      if (!out) {
        out = line;
      } else if (CI_PUNCT_END.test(out)) {
        out += line;
      } else {
        out += '\u3000' + line;
      }
    }
    return { text: out };
  }).filter(item => item.text);
}

export function formatVerse(work) {
  const raw = String(work?.text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return { mode: 'prose', lines: [] };
  const rawLines = raw.split('\n').map(s => s.trim()).filter(Boolean);
  const genres = Array.isArray(work?.genres) ? work.genres : [];

  if (genres.some(g => CI_GENRES.has(g))) {
    return { mode: 'ci', lines: formatCiParagraphs(raw) };
  }

  const isRegularGenre = genres.some(g => REGULAR_GENRES.has(g)) && !genres.some(g => IRREGULAR_GENRES.has(g));
  const hasFive = genres.some(g => g.startsWith('五言'));
  const hasSeven = genres.some(g => g.startsWith('七言'));

  if (!isRegularGenre || (hasFive && hasSeven) || (!hasFive && !hasSeven)) {
    return { mode: 'prose', lines: rawLines.map(text => ({ text })) };
  }

  const unit = hasFive ? 5 : 7;
  const clauses = [];
  for (const line of rawLines) {
    const parts = splitClauses(line);
    if (parts.length < 1 || parts.length > 2) {
      return { mode: 'prose', lines: rawLines.map(text => ({ text })) };
    }
    for (const part of parts) {
      if (!/[，。！？；]$/.test(part)) {
        return { mode: 'prose', lines: rawLines.map(text => ({ text })) };
      }
      const coreLen = part.replace(PUNCT_STRIP, '').length;
      const valid = parts.length === 2 ? (coreLen >= unit && coreLen <= unit + 2) : coreLen === unit;
      if (!valid) {
        return { mode: 'prose', lines: rawLines.map(text => ({ text })) };
      }
      clauses.push(part);
    }
  }

  if (clauses.length < 4 || clauses.length % 2 !== 0) {
    return { mode: 'prose', lines: rawLines.map(text => ({ text })) };
  }

  const isRegulatedLong = clauses.length >= 8;
  return {
    mode: 'regular',
    lines: clauses.map((text, i) => ({
      text,
      coupletBreak: isRegulatedLong && i > 0 && i % 2 === 0
    }))
  };
}
