/**
 * Finds movies whose stored poster is Movie of the Night's placeholder, not a poster.
 *
 *   npx tsx scripts/check-posters.ts            # the scored movies — the ones that surface
 *   npx tsx scripts/check-posters.ts --fix      # and null poster_url on the ones found
 *   npx tsx scripts/check-posters.ts --all      # every poster in the catalog, much slower
 *
 * WHY THIS EXISTS. The API sometimes serves a picture of a grey "image/jpeg" file icon in
 * place of a poster. It is a valid JPEG at the right dimensions and returns HTTP 200, so
 * nothing at render time can tell it from real art — the app draws a picture of a file
 * icon and looks broken. Found on The Bridges of Madison County (id 5373), where EVERY
 * verticalPoster width is the placeholder while the horizontalPoster is real.
 *
 * Detection is by content hash, not file size. The placeholder is re-rendered at each
 * width, so its bytes-per-pixel looks unremarkable, and a density threshold flags real
 * posters that simply compress well — The Godfather and Seven Samurai both trip it. The
 * hash is exact and has no false positives. Every stored poster_url is the /480.jpg
 * rendition, so one hash covers the catalog; a run that starts storing another width
 * needs that width's hash added here.
 *
 * Costs nothing: these are CDN fetches, not Movie of the Night API requests, so the
 * monthly quota is untouched.
 *
 * RUN THIS AFTER EVERY FULL RE-POPULATE. A populate overwrites poster_url from the API
 * and will put the placeholder back.
 */
import { createHash } from 'node:crypto';

import { parseArgs } from './lib/config';
import { db } from './lib/db';

/** md5 of the placeholder at w480, the width every stored poster uses. */
const PLACEHOLDERS = new Set(['e95fb1383eb5333d9491409844904850']);
/**
 * DO NOT RAISE THIS, and think before running the script at all.
 *
 * Learned the hard way 2026-09-06: scanning the catalog at concurrency 24 fired roughly
 * 17,500 image requests in a few minutes and CloudFront's WAF blocked the IP outright —
 * every poster URL returned `403 Request blocked`, including from a browser. That does not
 * just spoil the scan, it takes the posters out of the running APP for everyone on that
 * connection until the block lapses.
 *
 * 3 workers with a 150ms gap is roughly 20 requests a second, which the CDN tolerated.
 * The scan is slow on purpose; it is a maintenance job, not something to run casually.
 */
const CONCURRENCY = 3;
const GAP_MS = 150;

type Row = { id: string; title: string; poster_url: string | null };

async function isPlaceholder(url: string): Promise<boolean | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        return PLACEHOLDERS.has(createHash('md5').update(buf).digest('hex'));
      }
    } catch {
      // fall through to the backoff
    }
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  return null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fix = Boolean(args.fix);

  // Default to the movies that can actually reach a user. The rest are unscored, so they
  // never surface, and checking them costs 15,000 CDN round trips for no visible gain.
  const all = Boolean(args.all);
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    // Written as two complete queries. Branching on a PostgREST builder — reassigning it,
    // or picking between two of them — pushes its generic past TypeScript's recursion
    // limit and fails the typecheck with "type instantiation is excessively deep".
    const { data, error } = all
      ? await db.from('movie').select('id, title, poster_url')
          .not('poster_url', 'is', null).range(from, from + 999)
      : await db.from('movie').select('id, title, poster_url')
          .not('poster_url', 'is', null).not('fx_at', 'is', null).range(from, from + 999);
    if (error) throw new Error(`reading movies: ${error.message}`);
    const batch = (data ?? []) as Row[];
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  console.log(`  checking ${rows.length} stored posters` +
              `${all ? ' (whole catalog)' : ' (scored only; --all for every one)'}` +
              `${fix ? '  [--fix]' : ''}\n`);

  const bad: Row[] = [];
  let unreachable = 0, done = 0;
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const slice = rows.slice(i, i + CONCURRENCY);
    const results = await Promise.all(slice.map((r) => isPlaceholder(r.poster_url!)));
    await new Promise((r) => setTimeout(r, GAP_MS));
    results.forEach((v, k) => {
      if (v === null) unreachable++;
      else if (v) bad.push(slice[k]);
    });
    done += slice.length;
    // Only redraw on a terminal. Piped to a file or a log, \r does not erase and every
    // update lands as another line.
    if (process.stdout.isTTY) process.stdout.write(`\r  ${done}/${rows.length}   placeholders ${bad.length}   `);
  }

  console.log(`\n  ${bad.length} placeholder poster${bad.length === 1 ? '' : 's'} of ${rows.length} checked`);
  // Unreachable is a failed check, not a pass. Say so loudly or a throttled run reads as
  // a clean bill of health.
  if (unreachable) {
    console.log(`  WARNING: ${unreachable} could not be fetched after 3 tries — those are`);
    console.log(`  UNCHECKED, not clean.`);
    if (unreachable > rows.length / 2) {
      console.log(`\n  Most of the run failed, which usually means CloudFront has rate-limited`);
      console.log(`  this IP. Check one poster URL in a browser: a "403 Request blocked" page`);
      console.log(`  confirms it. Wait for it to lapse before running this again — while it`);
      console.log(`  holds, posters are missing in the app too.`);
    }
  }
  for (const b of bad) console.log(`    ${b.id.padStart(9)}  ${b.title}`);

  if (fix && bad.length) {
    // Nulling the column is the fix: the picks screen draws its own title card when there
    // is no poster, which is a designed state rather than a picture of a file icon.
    for (const b of bad) {
      const { error } = await db.from('movie').update({ poster_url: null }).eq('id', b.id);
      if (error) throw new Error(`clearing ${b.id}: ${error.message}`);
    }
    console.log(`\n  cleared poster_url on ${bad.length}; the app will draw a title card instead`);
  } else if (bad.length) {
    console.log(`\n  run again with --fix to clear them`);
  }
}

main().catch((e) => { console.error(`\ncheck-posters failed: ${e.message}\n`); process.exit(1); });
