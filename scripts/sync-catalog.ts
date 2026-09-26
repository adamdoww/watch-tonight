/**
 * Nightly incremental sync for one country.
 *
 * IMPORTANT: /changes accepts exactly ONE change_type per call, so `new`, `updated` and
 * `removed` are three separate paginated passes — not the single call the spec assumed.
 *
 *   npm run catalog:sync -- --country=GB
 *   npm run catalog:sync -- --country=GB --since-days=4   # a wider first window
 *   npm run catalog:sync -- --country=GB --no-finish      # catalog only, spends no AI money
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';

import { alertOperator } from './lib/alert';
import { catalogsFor, parseArgs, SUPPORTED_COUNTRIES } from './lib/config';
import { upsertShows } from './lib/catalog';
import { db } from './lib/db';
import { RequestBudgetExhausted, StreamingAvailability } from './lib/sa';

const CHANGE_TYPES = ['new', 'updated', 'removed'] as const;
const THIRTY_ONE_DAYS_MS = 31 * 24 * 60 * 60 * 1000;

/** Raised when the month's remaining quota falls to the reserve. Partial, never failed. */
class QuotaReserveHit extends Error {
  constructor(remaining: number, reserve: number) {
    super(`only ${remaining} API requests left this month, reserve is ${reserve}`);
  }
}

const execFileAsync = promisify(execFile);
const TSX = path.resolve(__dirname, '..', 'node_modules', '.bin', 'tsx');

/**
 * ⚠ A MOVIE THIS SYNC ADDS IS INVISIBLE UNTIL IT HAS BEEN FINISHED.
 *
 * `suggest_candidates` charges a -5 no-match penalty to any movie with no `fx_*` scores,
 * so an unscored arrival can never reach a shortlist — a sync that adds a movie without
 * scoring it has only half worked. The same is true, less severely, of pace/attention/fame
 * (they score neutrally) and of the franchise links (the collapse cannot see it).
 *
 * The scripts are run as child processes rather than imported because each one is a
 * standalone entry point with its own top-level main(), and every one of them filters to
 * the work still outstanding — so handing over an id that is already complete is free.
 * That is what makes it safe to pass the 'updated' ids along with the 'new' ones.
 */
type Step = { label: string; script: string; args: (ids: string) => string[] };

const FINISHING: Step[] = [
  { label: 'enrich',   script: 'enrich-catalog.ts', args: (ids) => [`--ids=${ids}`] },
  { label: 'effects',  script: 'score-effects.ts',  args: (ids) => [`--ids=${ids}`] },
  { label: 'series',   script: 'fetch-series.ts',   args: (ids) => [`--ids=${ids}`] },
];

async function run(script: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(TSX, [path.resolve(__dirname, script), ...args], {
    maxBuffer: 16 * 1024 * 1024,
    env: process.env,
  });
  return stdout.trim().split('\n').filter((l) => l.trim()).pop()?.trim() ?? 'done';
}

/**
 * Every movie in the catalog still missing its AI half, this run's arrivals first.
 *
 * ⚠ THIS IS WHAT MAKES A BIG NIGHT HARMLESS. The cap used to be applied to every id the run
 * touched, finished or not, so a night of mostly 'updated' churn spent the cap on movies
 * that were already done. Worse, an over-cap run was marked partial, `from` never advanced,
 * and the next night re-read the same window and hit the same wall — 2026-09-26 would have
 * looped until the 31-day limit refused the sync outright. Now the cap counts real work,
 * and whatever is over it is picked up by the next run, whichever country that is.
 *
 * Catalog-wide rather than this run's ids only, so a backlog from ANY earlier night — a
 * failed step, an over-cap night, a `--no-finish` test — drains on its own.
 */
async function outstanding(touched: Set<string>): Promise<string[]> {
  const all: string[] = [];
  // Paged with a unique order: `range()` without one repeats and skips rows.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('movie')
      .select('id')
      .or('fx_at.is.null,enriched_at.is.null')
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`reading unfinished movies: ${error.message}`);
    all.push(...(data ?? []).map((r) => r.id as string));
    if ((data?.length ?? 0) < 1000) break;
  }
  return [...all.filter((id) => touched.has(id)), ...all.filter((id) => !touched.has(id))];
}

type Finished = { failed: string[]; done: number; left: number };

/**
 * Enrichment, scoring, series links and synopses for every movie still missing them.
 *
 * FAIL SOFT, ONE STEP AT A TIME. A failure in any step is reported and the next one still
 * runs: a movie with scores but no synopsis is far better off than one with neither, and
 * the catalog rows themselves are already safely written by this point. Returns the steps
 * that failed so the caller can alert.
 *
 * Going over the cap is NOT a failure: the remainder is still unfinished tomorrow, and
 * `outstanding()` will hand it to the next run.
 */
async function finish(touched: Set<string>, cap: number): Promise<Finished> {
  const failed: string[] = [];
  let ids: string[];
  try {
    ids = await outstanding(touched);
  } catch (e) {
    console.log(`\n  finishing FAILED — ${(e as Error).message}`);
    return { failed: ['reading unfinished movies'], done: 0, left: 0 };
  }
  if (ids.length === 0) {
    console.log('\n  nothing new to finish');
    return { failed, done: 0, left: 0 };
  }

  // Bounded on purpose. ~20 movies a day is the normal shape and a churn night measured
  // ~350 across both countries; a service catalog being re-listed could hand this
  // thousands, and an unbounded run would spend that without anyone choosing to.
  // 500 is ~$0.65 at the measured ~$0.0013 a movie.
  const work = ids.slice(0, cap);
  const left = ids.length - work.length;

  console.log(`\n  finishing ${work.length} movies${left > 0 ? ` (${left} over the cap of ${cap}, left for the next run)` : ''}`);
  const joined = work.join(',');

  for (const step of FINISHING) {
    process.stdout.write(`  ${step.label.padEnd(9)} `);
    try {
      console.log(await run(step.script, step.args(joined)));
    } catch (e) {
      failed.push(step.label);
      console.log(`FAILED — ${(e as Error).message.split('\n')[0]}`);
    }
  }

  // Synopses are two calls by design: the script refuses to write to the database in the
  // same run that generates, so that a human can read the text first. A nightly job has
  // nobody to read it, and the validator in `reject()` is what stands in — but the file
  // step is kept rather than bypassed, so the manual and automatic paths stay identical.
  process.stdout.write('  synopses  ');
  const tmp = path.join(os.tmpdir(), `wt-synopses-${Date.now()}.json`);
  try {
    console.log(await run('fetch-synopses.ts', [`--ids=${joined}`, `--out=${tmp}`]));
    const made = JSON.parse(fs.readFileSync(tmp, 'utf8')) as unknown[];
    if (made.length > 0) console.log(`  synopses  ${await run('fetch-synopses.ts', [`--import=${tmp}`])}`);
  } catch (e) {
    failed.push('synopses');
    console.log(`FAILED — ${(e as Error).message.split('\n')[0]}`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }

  return { failed, done: work.length, left };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const country = (args.country ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const maxRequests = Number(args['max-requests'] ?? 100);
  // The ceiling on how many movies one run will pay to finish. ~20/day is normal.
  const maxFinish = Number(args['max-finish'] ?? 500);
  // For exercising the catalog half alone, without spending anything on the AI half.
  const noFinish = Boolean(args['no-finish']);
  /*
   * Stop rather than spend the month's last requests.
   *
   * The Movie of the Night quota is a HARD monthly cap with no overage, shared across
   * every run. Two countries synced nightly is ~600 of the free tier's 1,000, which
   * leaves very little room — and the expensive thing to lose is not a sync, it is the
   * ability to re-populate or repair the catalog later in the month. `--max-requests`
   * only ever bounded ONE run; this bounds the month.
   */
  const quotaReserve = Number(args['quota-reserve'] ?? 150);

  const { data: services, error: svcErr } = await db
    .from('country_service')
    .select('service_id')
    .eq('country_code', country);
  if (svcErr) throw new Error(`reading country_service: ${svcErr.message}`);
  if (!services?.length) throw new Error(`No services for ${country}. Run catalog:bootstrap first.`);
  const supportedServiceIds = new Set(services.map((s) => s.service_id));
  const catalogs = catalogsFor(services.map((s) => s.service_id));

  // `from` may not exceed 31 days in the past. If our last success is older, an
  // incremental sync would silently miss changes, so refuse and demand re-population.
  const { data: last } = await db
    .from('sync_run')
    .select('finished_at')
    .eq('country_code', country)
    .eq('kind', 'changes')
    .eq('status', 'success')
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const lastSuccess = last?.finished_at ? new Date(last.finished_at) : null;
  const oldestAllowed = new Date(Date.now() - THIRTY_ONE_DAYS_MS);
  if (lastSuccess && lastSuccess < oldestAllowed) {
    throw new Error(
      `Last successful sync (${lastSuccess.toISOString()}) is more than 31 days old. ` +
        `Incremental sync cannot cover the gap — a full catalog re-population is required.`,
    );
  }
  /*
   * --since-days widens the window, and the FIRST sync after a populate needs it.
   *
   * With no previous successful `changes` run the fallback below is 24 hours, so a country
   * populated four days ago silently loses everything that changed in between — and a
   * missed removal is missed for good, because /changes only ever reports its own window.
   * GB and US were populated 2026-09-12 and had never been synced.
   *
   * Capped at the API's own 31-day limit rather than trusted, so a generous number cannot
   * produce a window the endpoint rejects.
   */
  const sinceDays = args['since-days'] ? Math.min(Number(args['since-days']), 31) : null;
  const fallback = new Date(Date.now() - (sinceDays ?? 1) * 24 * 60 * 60 * 1000);
  const start = sinceDays ? fallback : (lastSuccess ?? fallback);
  const from = Math.floor(start.getTime() / 1000);

  const { data: run, error: runErr } = await db
    .from('sync_run')
    .insert({ country_code: country, kind: 'changes', status: 'running' })
    .select('id')
    .single();
  if (runErr) throw new Error(`creating sync_run: ${runErr.message}`);

  const sa = new StreamingAvailability(maxRequests);
  let movies = 0;
  let availability = 0;
  let deleted = 0;
  /** Every movie row written this run — what the finishing stage is pointed at. */
  const touched = new Set<string>();
  let status: 'success' | 'partial' | 'failed' = 'success';
  let errorMsg: string | null = null;

  console.log(`\nSyncing ${country} since ${new Date(from * 1000).toISOString()}\n`);

  try {
    for (const changeType of CHANGE_TYPES) {
      let cursor: string | undefined;
      let seen = 0;
      for (;;) {
        const page = await sa.changes({
          country: country.toLowerCase(),
          changeType,
          catalogs,
          from,
          cursor,
        });

        if (changeType === 'removed') {
          for (const c of page.changes ?? []) {
            if (!c.service?.id || !c.streamingOptionType) continue;
            if (c.streamingOptionType !== 'subscription' && c.streamingOptionType !== 'free') continue;
            const { error, count } = await db
              .from('availability')
              .delete({ count: 'exact' })
              .eq('movie_id', c.showId)
              .eq('service_id', c.service.id)
              .eq('country_code', country)
              .eq('type', c.streamingOptionType);
            if (error) throw new Error(`availability delete: ${error.message}`);
            deleted += count ?? 0;
          }
        } else {
          // new/updated responses embed the full show, so inserts need no extra call.
          const counts = await upsertShows(
            Object.values(page.shows ?? {}),
            country.toLowerCase(),
            supportedServiceIds,
          );
          movies += counts.movies;
          availability += counts.availability;
          for (const id of counts.ids) touched.add(id);
        }

        seen += page.changes?.length ?? 0;
        cursor = page.nextCursor;
        // Checked after the page is fully processed, so stopping here never loses work
        // that has already been written.
        const left = sa.quotaRemaining;
        if (left !== null && left <= quotaReserve) throw new QuotaReserveHit(left, quotaReserve);
        if (!page.hasMore || !cursor) break;
      }
      console.log(`  ${changeType.padEnd(8)} ${seen} changes  (requests so far: ${sa.requestCount})`);
    }
  } catch (e) {
    if (e instanceof QuotaReserveHit) {
      // Not a failure of this run: the catalog rows written so far are good, and `from`
      // must not advance or the unprocessed changes are lost.
      status = 'partial';
      errorMsg = e.message;
      console.log(`\n  Stopped early — ${e.message}`);
    } else if (e instanceof RequestBudgetExhausted) {
      // Not a success: `from` must not advance, or the unprocessed changes are lost.
      status = 'partial';
      console.log(`\n  Request ceiling of ${maxRequests} reached before finishing.`);
    } else {
      status = 'failed';
      errorMsg = (e as Error).message;
      console.error(`\n  Failed: ${errorMsg}`);
    }
  }

  // Runs even after a failure: the catalog rows are already written, and an unfinished
  // movie is not merely incomplete, it is permanently invisible to every quiz.
  const finished = noFinish ? null : await finish(touched, maxFinish);
  /*
   * ⚠ A FINISHING FAILURE DOES NOT TOUCH `status`. `status` answers one question — did the
   * catalog half cover the whole window — because the next run's `from` is read off the
   * last 'success'. Holding `from` back for an AI failure re-reads a window that was
   * already fully written, spending requests to learn nothing: `outstanding()` picks the
   * unfinished movies up next time regardless. It is still recorded, alerted and exits 1.
   */
  const finishError = finished && finished.failed.length > 0
    ? `finishing incomplete: ${finished.failed.join(', ')}`
    : null;
  errorMsg = [errorMsg, finishError].filter(Boolean).join(' · ') || null;

  await db
    .from('sync_run')
    .update({
      status,
      finished_at: new Date().toISOString(),
      requests_made: sa.requestCount,
      movies_upserted: movies,
      availability_upserted: availability,
      availability_deleted: deleted,
      error: errorMsg,
    })
    .eq('id', run.id);

  console.log(`
──────────────────────────────────────────────
  Country              ${country}
  Status               ${status}
  API requests used    ${sa.requestCount}
  Movies upserted      ${movies}
  Availability rows    ${availability}
  Availability removed ${deleted}
  Movies finished      ${finished ? `${finished.done}${finished.left > 0 ? ` (${finished.left} left for the next run)` : ''}` : 'skipped (--no-finish)'}
  Monthly quota        ${sa.quota ? `${sa.quota.used}/${sa.quota.granted} used, resets ${sa.quota.reset.slice(0, 10)}` : 'unknown'}
──────────────────────────────────────────────
`);

  if (status !== 'success' || finishError) {
    await alertOperator(
      `Watch Tonight sync ${status === 'success' ? 'scoring incomplete' : status}: ${country}`,
      [
        `The nightly catalog sync for ${country} finished with status "${status}"${finishError ? ', and scoring did not complete' : ''}.`,
        '',
        `  requests used   ${sa.requestCount} of ${maxRequests}`,
        `  movies upserted ${movies}`,
        `  availability    +${availability} / -${deleted}`,
        `  movies finished ${finished ? finished.done : 'skipped'}`,
        `  monthly quota   ${sa.quota ? `${sa.quota.used}/${sa.quota.granted}` : 'unknown'}`,
        '',
        errorMsg ? `Reason: ${errorMsg}` : 'No error recorded — check the sync_run row.',
        '',
        'Why this matters: a movie added without effect scores can never reach a',
        'shortlist, and availability that is not refreshed means the app starts',
        'offering movies that have left the services.',
        '',
        `Re-run by hand:  npm run catalog:sync -- --country=${country}`,
      ].join('\n'),
    );
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(`\nsync failed: ${e.message}\n`);
  process.exit(1);
});
