/**
 * Initial catalog population for one country. Cursor-paginated at 20 movies per page.
 *
 * The API quota is a hard limit with no overage, so this run is capped and resumable:
 * when the ceiling is hit it checkpoints its cursor and exits cleanly, and the next run
 * picks up exactly where it stopped.
 *
 * TWO MODES, and `--top` is the one to use for a launch country.
 *
 *   --top=N     Fetch the N best-rated movies and stop. One pass, no language filter,
 *               `order_by=rating&order_direction=desc`. Costs EXACTLY N/20 requests,
 *               because the run ends when it has N rather than when the catalog does.
 *
 *   (default)   Walk the whole catalog, one language at a time — the API's
 *               `show_original_language` filter takes a single language per call. The
 *               language each movie came back under is recorded on the row. Costs
 *               whatever the country's catalog costs: Italy was 762 requests.
 *
 * WHY --top EXISTS. The API reports no total count for a filter, so a `--rating-min` pass
 * spends an unknown number of requests to return an unknown number of movies. Ordering by
 * rating makes both exact, which is the only way to fit two launch countries inside the
 * free tier's 1,000 requests a month. Measured 2026-09-12: 866 left, 2 x 2,000 movies
 * costs 204.
 *
 * --top does NOT filter by language, so `movie.original_language` is left null on the rows
 * it writes. Nothing reads that column — it has never been queried by the app or by
 * suggest_candidates — and the language whitelist it backs is close to a no-op at the top
 * of the rating order anyway, since Indian and Chinese cinema sits on regional services
 * (zee5, hotstar) that GLOBAL_SERVICE_IDS already excludes.
 *
 *   npm run catalog:populate -- --country=GB --top=2000
 *   npm run catalog:populate -- --country=US --top=2000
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
  /** Top-N-by-rating mode. See the header — this is the launch-country path. */
  const top = args.top ? Number(args.top) : undefined;
  if (top !== undefined && (!Number.isFinite(top) || top < 1)) {
    throw new Error(`--top must be a positive number, got ${args.top}`);
  }
  // An explicit --max-requests always wins; it is the hard ceiling and overriding it here
  // would make the safety flag lie. Otherwise --top sets its own: N/20, plus a page of
  // slack so a short final page cannot strand the run one movie short.
  const maxRequests = args['max-requests']
    ? Number(args['max-requests'])
    : top !== undefined
      ? Math.ceil(top / 20) + 2
      : 200;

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
      (top !== undefined
        ? `Top ${top} by rating, all languages.`
        : `Languages: ${languages.join(', ')}.`) +
      `   cap ${maxRequests} requests.` +
      (ratingMin !== undefined ? `   rating >= ${ratingMin}` : '') +
      '\n',
  );

  // Skip languages already finished before the checkpoint.
  const startAt = resumeLanguage ? Math.max(0, languages.indexOf(resumeLanguage)) : 0;
  let language = languages[startAt];
  /** Where the top-N cut actually landed. Only meaningful in --top mode. */
  let lowestRating: number | null = null;

  try {
    if (top !== undefined) {
      // One ordered pass. It ends when we have N movies, not when the catalog runs out —
      // which is the whole point: the cost is known before the run starts.
      for (;;) {
        const page = await sa.searchFilters({
          country: country.toLowerCase(),
          catalogs,
          cursor,
          orderBy: 'rating',
          orderDirection: 'desc',
          ratingMin,
        });
        const shows = page.shows ?? [];
        const counts = await upsertShows(shows, country.toLowerCase(), supportedServiceIds);
        movies += counts.movies;
        availability += counts.availability;
        pages++;

        for (const s of shows) {
          if (typeof s.rating === 'number' && (lowestRating === null || s.rating < lowestRating)) {
            lowestRating = s.rating;
          }
        }

        cursor = page.nextCursor;
        if (movies >= top || !page.hasMore || !cursor) break;
      }
      // A finished --top run has nothing to resume from, even though `hasMore` is true:
      // the catalog continues but we deliberately stopped. Leaving the cursor set would
      // make the next ordinary populate silently resume 2,000 movies deep.
      cursor = undefined;
    } else {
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
      next_language: status === 'success' || top !== undefined ? null : language,
      error: errorMsg,
    })
    .eq('id', run.id);

  const per1k = movies > 0 ? ((sa.requestCount / movies) * 1000).toFixed(1) : 'n/a';
  const q = sa.quota;
  console.log(`
──────────────────────────────────────────────
  Country              ${country}
  Status               ${status}
  Pages fetched        ${pages}
  API requests used    ${sa.requestCount}
  Movies upserted      ${movies}
  Availability rows    ${availability}
  Requests / 1k movies ${per1k}${
    top !== undefined ? `\n  Rating floor reached  ${lowestRating ?? 'n/a'}` : ''
  }${
    q ? `\n  Monthly quota        ${q.used} / ${q.granted} used, ${q.granted - q.used} left` +
        `\n  Quota resets         ${q.reset}` : ''
  }
──────────────────────────────────────────────
${status !== 'success' ? 'Run again to continue from the checkpoint.\n' : ''}`);

  if (status === 'failed') process.exit(1);
}

main().catch((e) => {
  console.error(`\npopulate failed: ${e.message}\n`);
  process.exit(1);
});
