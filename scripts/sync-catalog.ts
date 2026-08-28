/**
 * Nightly incremental sync for one country.
 *
 * IMPORTANT: /changes accepts exactly ONE change_type per call, so `new`, `updated` and
 * `removed` are three separate paginated passes — not the single call the spec assumed.
 *
 *   npm run catalog:sync -- --country=IT --max-requests=100
 */
import { catalogsFor, parseArgs, SUPPORTED_COUNTRIES } from './lib/config';
import { upsertShows } from './lib/catalog';
import { db } from './lib/db';
import { RequestBudgetExhausted, StreamingAvailability } from './lib/sa';

const CHANGE_TYPES = ['new', 'updated', 'removed'] as const;
const THIRTY_ONE_DAYS_MS = 31 * 24 * 60 * 60 * 1000;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const country = (args.country ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const maxRequests = Number(args['max-requests'] ?? 100);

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
  const from = Math.floor((lastSuccess ?? new Date(Date.now() - 24 * 60 * 60 * 1000)).getTime() / 1000);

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
        }

        seen += page.changes?.length ?? 0;
        cursor = page.nextCursor;
        if (!page.hasMore || !cursor) break;
      }
      console.log(`  ${changeType.padEnd(8)} ${seen} changes  (requests so far: ${sa.requestCount})`);
    }
  } catch (e) {
    if (e instanceof RequestBudgetExhausted) {
      // Not a success: `from` must not advance, or the unprocessed changes are lost.
      status = 'partial';
      console.log(`\n  Request ceiling of ${maxRequests} reached before finishing.`);
    } else {
      status = 'failed';
      errorMsg = (e as Error).message;
      console.error(`\n  Failed: ${errorMsg}`);
    }
  }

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
──────────────────────────────────────────────
`);

  if (status !== 'success') process.exit(1);
}

main().catch((e) => {
  console.error(`\nsync failed: ${e.message}\n`);
  process.exit(1);
});
