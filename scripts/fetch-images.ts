/**
 * Refreshes the stored images for a FEW named movies, one API request each.
 *
 *   npx tsx scripts/fetch-images.ts --ids=426,606
 *
 * WHY THIS EXISTS. The catalog keeps only verticalPoster; the API returns four images per
 * show and the other three are discarded. Capturing them properly is a re-populate — about
 * 700 of the 1,000 free monthly requests — and that is not something to spend before the
 * design that needs them is approved. Adam, 2026-09-07: *"i don't want you to run the API
 * call all 700 times until i know for sure the design is something i want. just run in on
 * dune."*
 *
 * So this is the cheap way to see a real backdrop on a real screen: one movie, one request.
 * It is NOT the backfill. `catalog:populate` is, and it now captures backdrops for every
 * movie it touches at no extra cost.
 */
import { upsertShows } from './lib/catalog';
import { SUPPORTED_COUNTRIES } from './lib/config';
import { db } from './lib/db';
import { StreamingAvailability } from './lib/sa';

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
}

async function main() {
  const ids = (arg('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0) {
    console.error('\n  --ids=426,606 is required.\n');
    process.exit(1);
  }

  const country = (arg('country') ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const { data: services } = await db
    .from('country_service').select('service_id').eq('country_code', country);
  const supported = new Set((services ?? []).map((s) => s.service_id as string));

  // The budget IS the point of this script: one request per id, and the client refuses to
  // exceed it rather than trusting the loop below to stop.
  const sa = new StreamingAvailability(ids.length);

  console.log(`\n  ${ids.length} request${ids.length > 1 ? 's' : ''} against the ${country} catalog\n`);

  for (const id of ids) {
    const show = await sa.show(id);
    // Lowercase, matching populate-catalog: the API keys streamingOptions by lowercase
    // country. The mapper now accepts either, but passing what the API uses keeps the two
    // callers saying the same thing.
    await upsertShows([show], country.toLowerCase(), supported);

    const { data } = await db
      .from('movie').select('title, poster_url, backdrop_url').eq('id', id).single();
    const { data: av } = await db
      .from('availability').select('service_id, link').eq('movie_id', id).eq('country_code', country);
    console.log(`  ${data!.title}`);
    console.log(`     poster   ${data!.poster_url ? data!.poster_url.split('?')[0].split('/').slice(-2).join('/') : 'none'}`);
    console.log(`     backdrop ${data!.backdrop_url ? data!.backdrop_url.split('?')[0].split('/').slice(-2).join('/') : 'NONE — this show has no horizontalBackdrop'}`);
    for (const a of av ?? []) {
      console.log(`     ${String(a.service_id).padEnd(9)} ${a.link ?? 'no link'}`);
    }
    console.log();
  }

  console.log(`  used ${sa.requestCount} request${sa.requestCount === 1 ? '' : 's'}\n`);
}

main().catch((e) => { console.error('\n', e.message ?? e, '\n'); process.exit(1); });
