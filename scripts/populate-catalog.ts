/**
 * Initial catalog population for one country. Cursor-paginated at 20 movies per page.
 *
 * The API quota is a hard limit with no overage, so this run is capped and resumable:
 * when the ceiling is hit it checkpoints its cursor and exits cleanly, and the next run
 * picks up exactly where it stopped.
 *
 * Walks the language whitelist one language at a time, because the API's
 * `show_original_language` filter takes a single language per call. The language each
 * movie came back under is recorded on the row, so language becomes queryable.
 *
 *   npm run catalog:populate -- --country=IT --max-requests=200
 *   npm run catalog:populate -- --country=IT --max-requests=200   # resumes
 *   npm run catalog:populate -- --country=IT --restart            # ignores the checkpoint
 *   npm run catalog:populate -- --country=IT --languages=en,it    # subset
 *   npm run catalog:populate -- --country=IT --rating-min=66      # only what can surface
 */
import { catalogsFor, LANGUAGE_WHITELIST, parseArgs, SUPPORTED_COUNTRIES } from './lib/config';
import { upsertShows } from './lib/catalog';
import { db } from './lib/db';
import { RequestBudgetExhausted, StreamingAvailability } from './lib/sa';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const country = (args.country ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const maxRequests = Number(args['max-requests'] ?? 200);
  const restart = args.restart === 'true';
  /**
   * Only fetch movies rated at or above this. Narrows the pass to the part of the catalog
   * that can actually surface, at a fraction of the requests.
   *
   * Adam, 2026-09-07, on why this matters more than it looks: Italy is a development
   * fixture he is leaving in days, so paying ~700 requests to language-tag 15,535 Italian
   * titles spends quota that the UK and US launch populate will need. rating_min 66 is the
   * floor of the 2,000 effect-scored movies — the only ones that can reach a shortlist,
   * since an unscored movie takes the -5 no-match penalty — and covers all 2,000 in about
   * 116 requests.
   */
  const ratingMin = args['rating-min'] ? Number(args['rating-min']) : undefined;

  const { data: services, error: svcErr } = await db
    .from('country_service')
    .select('service_id')
    .eq('country_code', country);
  if (svcErr) throw new Error(`reading country_service: ${svcErr.message}`);
  if (!services?.length) throw new Error(`No services for ${country}. Run catalog:bootstrap first.`);

  const supportedServiceIds = new Set(services.map((s) => s.service_id));
  const catalogs = catalogsFor(services.map((s) => s.service_id));
  if (catalogs.length > 32) throw new Error(`${catalogs.length} catalogs exceeds the API's 32 limit.`);

  const languages = (args.languages ? args.languages.split(',') : [...LANGUAGE_WHITELIST]);

  let cursor: string | undefined;
  let resumeLanguage: string | undefined;
  if (!restart) {
    const { data: prev } = await db
      .from('sync_run')
      .select('next_cursor, next_language')
      .eq('country_code', country)
      .eq('kind', 'populate')
      .in('status', ['partial', 'failed'])
      .not('next_cursor', 'is', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    cursor = prev?.next_cursor ?? undefined;
    resumeLanguage = prev?.next_language ?? undefined;
    if (cursor) console.log(`Resuming from checkpoint (${resumeLanguage ?? '?'}).`);
  }

  const { data: run, error: runErr } = await db
    .from('sync_run')
    .insert({ country_code: country, kind: 'populate', status: 'running' })
    .select('id')
    .single();
  if (runErr) throw new Error(`creating sync_run: ${runErr.message}`);

  const sa = new StreamingAvailability(maxRequests);
  let movies = 0;
  let availability = 0;
  let pages = 0;
  let status: 'success' | 'partial' | 'failed' = 'success';
  let errorMsg: string | null = null;

  console.log(
    `\nPopulating ${country} across ${catalogs.length} catalogs.\n` +
      `Languages: ${languages.join(', ')}   cap ${maxRequests} requests.` +
        (ratingMin !== undefined ? `   rating >= ${ratingMin}` : '') +
        '\n',
  );

  // Skip languages already finished before the checkpoint.
  const startAt = resumeLanguage ? Math.max(0, languages.indexOf(resumeLanguage)) : 0;
  let language = languages[startAt];

  try {
    for (let li = startAt; li < languages.length; li++) {
      language = languages[li];
      // Only the language we checkpointed in resumes mid-way; later ones start fresh.
      if (li > startAt) cursor = undefined;
      let langMovies = 0;

      for (;;) {
        const page = await sa.searchFilters({
          country: country.toLowerCase(),
          catalogs,
          language,
          cursor,
          ratingMin,
        });
        const counts = await upsertShows(
          page.shows ?? [],
          country.toLowerCase(),
          supportedServiceIds,
          language,
        );
        movies += counts.movies;
        langMovies += counts.movies;
        availability += counts.availability;
        pages++;
        cursor = page.nextCursor;
        if (!page.hasMore || !cursor) break;
      }

      console.log(
        `  ${language}  ${String(langMovies).padStart(6)} movies   ` +
          `(requests so far: ${sa.requestCount})`,
      );
    }
  } catch (e) {
    if (e instanceof RequestBudgetExhausted) {
      status = 'partial';
      console.log(`\n  Request ceiling of ${maxRequests} reached — checkpointed, safe to resume.`);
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
      // Checkpoint on failure as well as on budget exhaustion, so a crash mid-run
      // doesn't waste the API requests already spent.
      next_cursor: status === 'success' ? null : (cursor ?? null),
      next_language: status === 'success' ? null : language,
      error: errorMsg,
    })
    .eq('id', run.id);

  const per1k = movies > 0 ? ((sa.requestCount / movies) * 1000).toFixed(1) : 'n/a';
  console.log(`
──────────────────────────────────────────────
  Country              ${country}
  Status               ${status}
  Pages fetched        ${pages}
  API requests used    ${sa.requestCount}
  Movies upserted      ${movies}
  Availability rows    ${availability}
  Requests / 1k movies ${per1k}
──────────────────────────────────────────────
${status !== 'success' ? 'Run again to continue from the checkpoint.\n' : ''}`);

  if (status === 'failed') process.exit(1);
}

main().catch((e) => {
  console.error(`\npopulate failed: ${e.message}\n`);
  process.exit(1);
});
