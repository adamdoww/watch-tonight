/**
 * Takes a country out of the catalog, and sweeps the movies that nobody can reach any more.
 *
 *   npm run catalog:retire -- --country=IT              # DRY RUN — prints, deletes nothing
 *   npm run catalog:retire -- --country=IT --confirm    # actually does it
 *   npm run catalog:retire -- --orphans                 # dry run: movies with no availability
 *   npm run catalog:retire -- --country=IT --orphans --confirm
 *
 * ⚠ THIS RUNS AGAINST THE LIVE PROJECT AND IS IRREVERSIBLE.
 *
 * DRY RUN IS THE DEFAULT, for the same reason purge-test-data's is: forgetting `--confirm`
 * prints a report, whereas forgetting a `--dry-run` flag would empty the catalog.
 *
 * WHY THIS DELETES AVAILABILITY AND NOT MOVIES. `movie` carries no country — country lives
 * on `availability` and `country_service`, which is what makes architecture rule 4 true.
 * `suggest_candidates` joins availability, so dropping a country's rows makes its
 * movies invisible to the app without touching the row that holds the expensive part:
 * `fx_*` effect scores, `pace`/`attention`/`fame`, `synopsis`, and the Wikidata series
 * links. Measured 2026-09-12 against the live API, ~80% of the GB and US top-2,000 by
 * rating were ALREADY in this database and already scored — so deleting movie rows and
 * re-fetching them would have thrown away roughly $15 of enrichment to buy nothing.
 *
 * WHAT --orphans IS FOR. Once a country is retired, the movies that were only ever
 * reachable through it have no availability row anywhere. They are already invisible to
 * the app, so removing them is hygiene rather than correctness — but it keeps the scoring
 * scripts honest, because `enrich-catalog` and `score-effects` both select from `movie`
 * with no availability filter and would otherwise spend real money labelling titles no
 * user can watch.
 *
 * ⚠ RUN --orphans AFTER THE NEW COUNTRIES ARE POPULATED, NEVER BEFORE. Run it in between
 * and it deletes the overlap this whole design exists to preserve.
 *
 * ⚠ DELETING A MOVIE CASCADES TO `user_movie` AND `user_suppression`. Someone's library
 * loses whatever went. The script counts those rows first and refuses to be quiet about it.
 */
import { db } from './lib/db';

const PAGE = 1000;
const CHUNK = 200;

function parseArgs() {
  const argv = process.argv.slice(2);
  let country: string | null = null;
  let orphans = false;
  let confirm = false;

  for (const a of argv) {
    if (a === '--confirm') confirm = true;
    else if (a === '--dry-run') confirm = false; // Accepted, and already the default.
    else if (a === '--orphans') orphans = true;
    else if (a.startsWith('--country=')) country = a.slice('--country='.length).toUpperCase();
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!country && !orphans) {
    throw new Error('Nothing to do. Pass --country=XX, or --orphans, or both.');
  }
  return { country, orphans, confirm };
}

const count = async (table: string, build?: (q: any) => any): Promise<number> => {
  let q: any = db.from(table).select('*', { count: 'exact', head: true });
  if (build) q = build(q);
  const { count: c, error } = await q;
  if (error) throw new Error(`${table}: ${error.message}`);
  return c ?? 0;
};

/** supabase-js caps a select at 1000 rows, so every full-table read has to page. */
async function allRows<T>(table: string, columns: string, build?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let q: any = db.from(table).select(columns).range(from, from + PAGE - 1);
    if (build) q = build(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
}

function chunk<T>(rows: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

async function retireCountry(country: string, confirm: boolean) {
  console.log(`\n── Retiring ${country} ──────────────────────────────\n`);

  const avail = await count('availability', (q: any) => q.eq('country_code', country));
  const services = await allRows<{ service_id: string }>('country_service', 'service_id', (q: any) =>
    q.eq('country_code', country),
  );
  const profiles = await count('profile', (q: any) => q.eq('country_code', country));

  console.log(`  availability rows      ${avail}`);
  console.log(`  country_service rows   ${services.length}  (${services.map((s) => s.service_id).join(', ')})`);
  console.log(`  profiles set to ${country}     ${profiles}`);

  if (profiles > 0) {
    console.log(
      `\n  ⚠ ${profiles} profile${profiles === 1 ? '' : 's'} still point${profiles === 1 ? 's' : ''} at ${country}.\n` +
        `    Those accounts land on a country the picker no longer offers. Harmless if the\n` +
        `    test-data purge (THE LIST #33) runs after this; otherwise they need moving.`,
    );
  }

  if (!confirm) return;

  const { error: aErr } = await db.from('availability').delete().eq('country_code', country);
  if (aErr) throw new Error(`availability delete: ${aErr.message}`);
  const { error: csErr } = await db.from('country_service').delete().eq('country_code', country);
  if (csErr) throw new Error(`country_service delete: ${csErr.message}`);

  console.log(`\n  Deleted ${avail} availability rows and ${services.length} country_service rows.`);
}

/**
 * `retiring` is the country being taken out in this same run. Its availability rows are
 * ignored when working out what is reachable, so a DRY RUN reports what would be orphaned
 * AFTER the retire rather than before it — otherwise the dry run always says "nothing to
 * sweep", which reads as reassurance and is the opposite of the truth. With --confirm the
 * rows are already gone by this point and the exclusion changes nothing.
 */
async function sweepOrphans(confirm: boolean, retiring: string | null) {
  console.log(`\n── Movies with no availability in any country ───────\n`);
  if (retiring && !confirm) console.log(`  (projected, with ${retiring} treated as already retired)\n`);

  const movieIds = await allRows<{ id: string }>('movie', 'id');
  const availRows = await allRows<{ movie_id: string; country_code: string }>(
    'availability',
    'movie_id, country_code',
  );
  const reachable = new Set(
    availRows.filter((a) => a.country_code !== retiring).map((a) => a.movie_id),
  );
  const orphanIds = movieIds.filter((m) => !reachable.has(m.id)).map((m) => m.id);

  console.log(`  movies total           ${movieIds.length}`);
  console.log(`  reachable              ${reachable.size}`);
  console.log(`  orphaned               ${orphanIds.length}`);

  if (orphanIds.length === 0) {
    console.log('\n  Nothing to sweep.');
    return;
  }

  // What paid work is inside the orphan set. This is the number that should stop the run
  // if it looks wrong — a large fx-scored count means the new countries were not populated
  // first, and the overlap is about to be deleted.
  let fxScored = 0;
  let synopses = 0;
  let library = 0;
  let suppressions = 0;
  let seriesLinks = 0;
  for (const c of chunk(orphanIds)) {
    fxScored += await count('movie', (q: any) => q.in('id', c).not('fx_at', 'is', null));
    synopses += await count('movie', (q: any) => q.in('id', c).not('synopsis', 'is', null));
    library += await count('user_movie', (q: any) => q.in('movie_id', c));
    suppressions += await count('user_suppression', (q: any) => q.in('movie_id', c));
    seriesLinks += await count('movie_series', (q: any) => q.in('movie_id', c));
  }

  console.log(`\n  of which effect-scored ${fxScored}`);
  console.log(`  of which have synopsis ${synopses}`);
  console.log(`  movie_series links     ${seriesLinks}   (cascade)`);
  console.log(`  user_movie rows        ${library}   (cascade — someone's library)`);
  console.log(`  user_suppression rows  ${suppressions}   (cascade)`);

  if (fxScored > 0) {
    console.log(
      `\n  ⚠ ${fxScored} of these carry effect scores that were paid for.\n` +
        `    If that number is large, the launch countries were probably not populated\n` +
        `    first — populate them, then re-run this.`,
    );
  }

  if (!confirm) return;

  let deleted = 0;
  for (const c of chunk(orphanIds)) {
    const { error } = await db.from('movie').delete().in('id', c);
    if (error) throw new Error(`movie delete: ${error.message}`);
    deleted += c.length;
    process.stdout.write(`\r  deleting… ${deleted}/${orphanIds.length}`);
  }
  console.log(`\n\n  Deleted ${deleted} movies.`);
}

async function main() {
  const { country, orphans, confirm } = parseArgs();

  if (!confirm) {
    console.log('\n*** DRY RUN — nothing will be deleted. Add --confirm to do it. ***');
  }

  if (country) await retireCountry(country, confirm);
  if (orphans) await sweepOrphans(confirm, country);

  // Always print where the catalog ended up, dry run or not. It is the number that says
  // whether the app has anything to show.
  const movies = await count('movie');
  const avail = await count('availability');
  const cs = await allRows<{ country_code: string; service_id: string }>(
    'country_service',
    'country_code, service_id',
  );
  const byCountry = new Map<string, number>();
  for (const r of cs) byCountry.set(r.country_code, (byCountry.get(r.country_code) ?? 0) + 1);

  console.log(`\n── Catalog now ─────────────────────────────────────\n`);
  console.log(`  movies                 ${movies}`);
  console.log(`  availability rows      ${avail}`);
  console.log(
    `  countries              ${
      byCountry.size ? [...byCountry].map(([c, n]) => `${c} (${n} services)`).join(', ') : 'NONE'
    }`,
  );
  console.log(
    !confirm ? '\n*** DRY RUN — nothing was deleted. ***\n' : '',
  );
}

main().catch((e) => {
  console.error(`\nretire failed: ${e.message}\n`);
  process.exit(1);
});
