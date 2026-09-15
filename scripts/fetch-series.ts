/**
 * Links the catalog to Wikidata film series, so the franchise rule has something to
 * collapse on. `P179` (part of the series) joined on `P345` (IMDb id), plus each
 * series' own `P31` (instance of).
 *
 *   npx tsx scripts/fetch-series.ts --out=series.json    # fetch to a file, no DB write
 *   npx tsx scripts/fetch-series.ts --import=series.json # load that file, free, no network
 *   npx tsx scripts/fetch-series.ts                      # fetch straight into movie_series
 *   npx tsx scripts/fetch-series.ts --resolve            # re-run the resolution only
 *   npx tsx scripts/fetch-series.ts --ids=a,b,c          # link exactly these, for the sync
 *
 * Costs NOTHING and spends no Movie of the Night quota — which is the quota that
 * matters. Wikidata is CC0, the catalog has 100% imdb_id coverage (15,535 of 15,535),
 * and the whole run takes about two minutes.
 *
 * WHY THE TYPES ARE FETCHED TOO. Most of what Wikidata calls a "series" is not a
 * franchise: measured on the real catalog, the four biggest are "Walt Disney Animation
 * Studios feature film" (63 movies), "Marvel Cinematic Universe" (36), "BBC's 100
 * Greatest Films of the 21st Century" (31) and "list of Pixar films" (28). Collapsing on
 * any of those would delete 30 good movies from a shortlist. Label patterns catch the
 * studio ones; only P31 catches the ranked list, which is typed `Wikimedia list article`
 * and reads like a franchise otherwise. Neither signal alone is enough — measured, they
 * catch disjoint sets — so both are stored and both are applied in resolve_movie_series().
 *
 * The raw links are stored verbatim, one row per (movie, series). Choosing WHICH series a
 * movie belongs to is a separate step in SQL, so the rule can be re-argued and re-run
 * without re-fetching anything.
 *
 * Sends a real User-Agent: query.wikidata.org is a shared public endpoint that asks for
 * one, and this runs sequentially with a gap rather than hammering it.
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { parseArgs } from './lib/config';
import { db } from './lib/db';

const ENDPOINT = 'https://query.wikidata.org/sparql';
const UA = 'WatchTonight/0.1 (https://github.com/adamdoww/watch-tonight) catalog series linking';

/** IMDb ids per query. 200 returns in ~600ms; the endpoint's own ceiling is 60 seconds. */
const BATCH = 200;
const GAP_MS = 200;

/**
 * "en,mul" not "en". Eight series in the catalog have no English label at all — Mickey
 * Mouse and South Park among them — and the label service silently returns the bare QID
 * for those, which then matches no pattern and no title.
 */
const LANG = 'en,mul';

type Link = {
  movie_id: string;
  series_qid: string;
  series_label: string;
  series_types: string[];
  ordinal: number | null;
};

async function query(sparql: string, what: string): Promise<any[]> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/sparql-results+json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': UA,
      },
      body: new URLSearchParams({ query: sparql }),
    });
    if (res.ok) return (await res.json()).results.bindings as any[];

    // 429 carries Retry-After; anything else gets a plain backoff. After four attempts the
    // batch is reported and skipped rather than taking the whole run down.
    const wait = Number(res.headers.get('retry-after') ?? 0) * 1000 || 2000 * (attempt + 1);
    if (attempt === 3) {
      console.error(`\n  ${what} failed (${res.status}), skipped`);
      return [];
    }
    await new Promise((r) => setTimeout(r, wait));
  }
  return [];
}

/** Every movie in the catalog, paginating past PostgREST's 1000-row cap. */
/**
 * The whole catalog, or just the movies named.
 *
 * ⚠ THE FULL PATH PAGES WITH `order('id')` AND THAT IS LOAD-BEARING. PostgREST caps a
 * read at 1000 rows, and paging a query with no total order silently repeats and skips —
 * measured on this catalog at 147 duplicates and 147 misses over 600 rows.
 */
async function allMovies(only?: string[]): Promise<{ id: string; imdb_id: string }[]> {
  if (only?.length) {
    const picked: { id: string; imdb_id: string }[] = [];
    for (let i = 0; i < only.length; i += 200) {
      const { data, error } = await db
        .from('movie')
        .select('id, imdb_id')
        .in('id', only.slice(i, i + 200))
        .not('imdb_id', 'is', null);
      if (error) throw new Error(`fetching movies by id: ${error.message}`);
      picked.push(...((data ?? []) as { id: string; imdb_id: string }[]));
    }
    return picked;
  }

  const out: { id: string; imdb_id: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('movie')
      .select('id, imdb_id')
      .not('imdb_id', 'is', null)
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`fetching movies: ${error.message}`);
    out.push(...((data ?? []) as { id: string; imdb_id: string }[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

async function fetchLinks(limit: number, only?: string[]): Promise<Link[]> {
  const movies = (await allMovies(only)).slice(0, limit);

  // One IMDb id can map to more than one catalog row, so the link is written for each.
  const byImdb = new Map<string, string[]>();
  for (const m of movies) byImdb.set(m.imdb_id, [...(byImdb.get(m.imdb_id) ?? []), m.id]);

  const ids = [...byImdb.keys()];
  console.log(`  ${movies.length} movies, ${ids.length} distinct imdb ids, ${Math.ceil(ids.length / BATCH)} queries\n`);

  const links: Link[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const bindings = await query(
      `SELECT ?imdb ?series ?seriesLabel ?ordinal WHERE {
         VALUES ?imdb { ${ids.slice(i, i + BATCH).map((v) => `"${v}"`).join(' ')} }
         ?film wdt:P345 ?imdb .
         ?film p:P179 ?st .
         ?st ps:P179 ?series .
         OPTIONAL { ?st pq:P1545 ?ordinal }
         SERVICE wikibase:label { bd:serviceParam wikibase:language "${LANG}". }
       }`,
      `link batch at ${i}`,
    );
    for (const b of bindings) {
      const ordinal = Number.parseInt(b.ordinal?.value ?? '', 10);
      for (const movieId of byImdb.get(b.imdb.value) ?? []) {
        links.push({
          movie_id: movieId,
          series_qid: String(b.series.value).split('/').pop()!,
          series_label: b.seriesLabel.value,
          series_types: [],
          ordinal: Number.isFinite(ordinal) ? ordinal : null,
        });
      }
    }
    process.stdout.write(`\r  ${Math.min(i + BATCH, ids.length)}/${ids.length} movies   ${links.length} links   `);
    if (i + BATCH < ids.length) await new Promise((r) => setTimeout(r, GAP_MS));
  }
  console.log();

  // One imdb id can carry the same series twice with different ordinals, which the
  // primary key would reject on the second row.
  const seen = new Set<string>();
  const unique = links.filter((l) => {
    const key = `${l.movie_id}|${l.series_qid}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const qids = [...new Set(unique.map((l) => l.series_qid))];
  const types = new Map<string, string[]>();
  for (let i = 0; i < qids.length; i += 300) {
    const bindings = await query(
      `SELECT ?s ?typeLabel WHERE {
         VALUES ?s { ${qids.slice(i, i + 300).map((q) => `wd:${q}`).join(' ')} }
         ?s wdt:P31 ?type .
         SERVICE wikibase:label { bd:serviceParam wikibase:language "${LANG}". }
       }`,
      `type batch at ${i}`,
    );
    for (const b of bindings) {
      const q = String(b.s.value).split('/').pop()!;
      types.set(q, [...new Set([...(types.get(q) ?? []), b.typeLabel.value])]);
    }
    if (i + 300 < qids.length) await new Promise((r) => setTimeout(r, GAP_MS));
  }
  console.log(`  types fetched for ${types.size}/${qids.length} series`);

  for (const l of unique) l.series_types = types.get(l.series_qid) ?? [];
  return unique;
}

async function write(links: Link[]) {
  for (let i = 0; i < links.length; i += 500) {
    const { error } = await db
      .from('movie_series')
      .upsert(links.slice(i, i + 500), { onConflict: 'movie_id,series_qid' });
    if (error) throw new Error(`writing movie_series: ${error.message}`);
    process.stdout.write(`\r  written ${Math.min(i + 500, links.length)}/${links.length}   `);
  }
  console.log();
}

/** Runs the SQL resolution and reports what it chose. */
async function resolve() {
  const { error } = await db.rpc('resolve_movie_series');
  if (error) throw new Error(`resolve_movie_series: ${error.message}`);

  const { count: total } = await db.from('movie_series').select('*', { count: 'exact', head: true });
  const { count: chosen } = await db
    .from('movie_series')
    .select('*', { count: 'exact', head: true })
    .eq('chosen', true);
  console.log(`\n  ${total} raw links, ${chosen} movies resolved to a series`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.resolve && !args.import) return resolve();

  if (args.import) {
    const links = JSON.parse(readFileSync(String(args.import), 'utf8')) as Link[];
    console.log(`  importing ${links.length} links`);
    await write(links);
    return resolve();
  }

  // --ids links exactly the movies named — the nightly sync's arrivals. The resolution
  // step afterwards is deliberately still catalog-wide: it re-decides every movie from
  // the stored links in one SQL call, costs nothing, and a new member can change which
  // entry an EXISTING series collapses to.
  const ids = args.ids
    ? String(args.ids).split(',').map((v) => v.trim()).filter(Boolean)
    : undefined;
  const links = await fetchLinks(Number(args.limit ?? Infinity), ids);
  if (ids && links.length === 0) {
    console.log(`  ${ids.length} ids given, none are in a Wikidata series`);
    return resolve();
  }
  const movies = new Set(links.map((l) => l.movie_id));
  const series = new Set(links.map((l) => l.series_qid));
  console.log(`  ${links.length} links · ${movies.size} movies in a series · ${series.size} distinct series`);

  if (args.out) {
    writeFileSync(String(args.out), JSON.stringify(links));
    console.log(`  written to ${args.out} — nothing touched the database`);
    return;
  }

  await write(links);
  await resolve();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
