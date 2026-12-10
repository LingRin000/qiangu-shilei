import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'public', 'data');
const CURATED_PATH = join(ROOT, 'raw', 'curated-classics.json');
const EXT_SOURCE = '扩展精选·历代及近现代传世名篇';
const MAX_SHARD_BYTES = 90000;

function normalizeCore(text) {
  return String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '');
}

function canonKey(author, text) {
  return `${String(author ?? '').trim()}::${normalizeCore(text).slice(0, 24)}`;
}

const manifest = JSON.parse(readFileSync(join(DATA_DIR, 'manifest.json'), 'utf8'));
const curated = JSON.parse(readFileSync(CURATED_PATH, 'utf8'));

// 移除旧的扩展分片文件和 manifest 记录（确保脚本完全幂等）
for (const f of readdirSync(DATA_DIR)) {
  if (/^works-ext-\d+\.json$/.test(f)) {
    rmSync(join(DATA_DIR, f), { force: true });
  }
}
const baseShards = manifest.shards.filter(s => !/^data\/works-ext-\d+\.json$/.test(s.path));

const baseKeys = new Set();
const baseIds = new Set();
const baseWorksByKey = new Map();
const loadedBaseShards = new Map();
const dirtyBaseShards = new Set();

for (const s of baseShards) {
  const arr = JSON.parse(readFileSync(join(ROOT, 'public', s.path), 'utf8'));
  loadedBaseShards.set(s.path, arr);
  for (const w of arr) {
    baseIds.add(w.id);
    const key = canonKey(w.author, w.text);
    baseKeys.add(key);
    if (!baseWorksByKey.has(key)) baseWorksByKey.set(key, { shardPath: s.path, work: w });
  }
}

const addedWorks = [];
const skippedExisting = [];
const patchedGenres = [];
for (const item of curated) {
  const key = canonKey(item.author, item.text);
  if (baseKeys.has(key)) {
    const existing = baseWorksByKey.get(key);
    if (existing && Array.isArray(item.genres)) {
      const mergedGenres = [...new Set([...(existing.work.genres ?? []), ...item.genres])];
      if (mergedGenres.length !== (existing.work.genres?.length ?? 0)) {
        existing.work.genres = mergedGenres;
        dirtyBaseShards.add(existing.shardPath);
        patchedGenres.push(`${item.author}《${item.title}》->${JSON.stringify(mergedGenres)}`);
      }
    }
    skippedExisting.push(`${item.author}《${item.title}》`);
    continue;
  }
  baseKeys.add(key);
  const hash = createHash('sha256')
    .update(`${item.author}\0${normalizeCore(item.text)}`)
    .digest('hex')
    .slice(0, 16);
  const id = `ext-${hash}`;
  if (baseIds.has(id)) continue;
  baseIds.add(id);

  const entry = {
    title: item.title,
    author: item.author,
    era: item.era,
    text: item.text,
    source: EXT_SOURCE,
    genres: item.genres,
    status: '人工核校扩充',
    id
  };
  if (item.meter) entry.meter = item.meter;
  addedWorks.push(entry);
}

// 按字节大小切分写入 works-ext-XXX.json
const extShards = [];
let bucket = [];
let shardIdx = 0;

function flushExtShard() {
  if (!bucket.length) return;
  const rel = `data/works-ext-${String(shardIdx).padStart(3, '0')}.json`;
  writeFileSync(join(ROOT, 'public', rel), JSON.stringify(bucket), 'utf8');
  extShards.push({
    path: rel,
    count: bucket.length,
    genres: [...new Set(bucket.flatMap(w => w.genres ?? []))].sort(),
    eras: [...new Set(bucket.map(w => w.era).filter(Boolean))].sort()
  });
  shardIdx++;
  bucket = [];
}

for (const w of addedWorks) {
  const candidate = [...bucket, w];
  if (bucket.length > 0 && (bucket.length >= 120 || Buffer.byteLength(JSON.stringify(candidate), 'utf8') > MAX_SHARD_BYTES)) {
    flushExtShard();
  }
  bucket.push(w);
}
flushExtShard();

for (const shardPath of dirtyBaseShards) {
  writeFileSync(join(ROOT, 'public', shardPath), JSON.stringify(loadedBaseShards.get(shardPath)), 'utf8');
}

const finalShards = [...baseShards, ...extShards];

// 从全部最终分片精确重算 manifest 统计（与 tests/catalog.test.mjs 严格一致）
let total = 0;
const byEra = Object.create(null);
const byGenre = Object.create(null);
const bySource = Object.create(null);

for (const s of finalShards) {
  const arr = JSON.parse(readFileSync(join(ROOT, 'public', s.path), 'utf8'));
  s.count = arr.length;
  s.genres = [...new Set(arr.flatMap(w => w.genres ?? []))].sort();
  s.eras = [...new Set(arr.map(w => w.era).filter(Boolean))].sort();
  for (const w of arr) {
    total++;
    if (w.era) byEra[w.era] = (byEra[w.era] ?? 0) + 1;
    for (const g of w.genres ?? []) byGenre[g] = (byGenre[g] ?? 0) + 1;
    const src = typeof w.source === 'string' ? w.source : (w.source?.name ?? '未知');
    bySource[src] = (bySource[src] ?? 0) + 1;
  }
}

manifest.version = '2026-12-11.1';
manifest.total = total;
manifest.shards = finalShards;
manifest.stats = {
  ...manifest.stats,
  byEra,
  byGenre,
  bySource
};

writeFileSync(join(DATA_DIR, 'manifest.json'), JSON.stringify(manifest), 'utf8');

console.log(`Added curated works: ${addedWorks.length}, ext shards: ${extShards.length}, patched genres: ${patchedGenres.length}`);
if (patchedGenres.length) console.log('Patched genres:', patchedGenres);
console.log(`Skipped already in base corpus (${skippedExisting.length}):`, skippedExisting);
console.log(`New manifest.total: ${manifest.total}, byEra['近现代']: ${byEra['近现代'] ?? 0}, byGenre['散曲']: ${byGenre['散曲'] ?? 0}`);
