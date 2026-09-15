/**
 * Re-downloads the welcome screen's poster wall.
 *
 *   npm run assets:welcome
 *
 * ⚠ YOU NEED THIS AFTER A FRESH CLONE. `assets/images/welcome/` is gitignored — the repo is
 * public and the posters are licensed from Movie of the Night for DISPLAY, not
 * redistribution, exactly as `site/posters/` is. So a clean checkout builds with an empty
 * welcome screen until this has run. Same trap, same remedy.
 *
 * ⚠ IT IS ALSO THE FIX FOR THE 2027 EXPIRY. Poster URLs are CloudFront-signed and expire
 * around July-August 2027. These are DOWNLOADED rather than hotlinked, so the bundled wall
 * does not break when that happens — but re-running this after the signatures lapse would
 * fail, and the catalog needs a re-populate first to mint fresh URLs.
 *
 * ⚠ DO NOT RAISE THE REQUEST RATE. Scanning this CDN too fast got the whole IP blocked by
 * CloudFront's WAF once already — every poster in the running app returned 403 for about
 * ten minutes, for everyone on that connection. 21 requests at 4/s is far below what it
 * tolerated; there is no reason to go faster for 21 files.
 *
 * Needs `cwebp` (brew install webp). WebP because the welcome screen renders through
 * expo-image, which handles it natively, and it is roughly half the size of equivalent
 * JPEG — 496 KB for the whole wall against the 4.9 MB single photograph it replaced.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { db } from './lib/db';

/**
 * Hand-picked for COLOUR and GENRE VARIETY, not rating. A wall of the nine best-reviewed
 * movies in the catalog is nine prestige dramas and looks like a funeral; Mad Max, Coco,
 * Spider-Verse and Grand Budapest are what make it read as a video shop.
 *
 * Order matters — it is the order they are laid out in, so adjacent tiles should not be
 * tonally similar.
 */
const WALL = [
  'The Dark Knight', 'Spider-Man: Into the Spider-Verse', 'Dune: Part Two', 'Coco',
  'Mad Max: Fury Road', 'Blade Runner 2049', 'Spirited Away', 'The Grand Budapest Hotel',
  'Jurassic Park', 'Pulp Fiction', 'WALL·E', 'Interstellar', 'Alien', 'La La Land',
  'Top Gun: Maverick', 'Everything Everywhere All at Once', 'Get Out', 'The Lion King',
  'Back to the Future', 'Inception', 'The Matrix',
];

const OUT = join(process.cwd(), 'assets/images/welcome');
/** 3 columns on a 430pt screen is ~140pt, so 360px covers it at better than 2x. */
const WIDTH = 360;
const QUALITY = 74;

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  try {
    execFileSync('cwebp', ['-version'], { stdio: 'ignore' });
  } catch {
    throw new Error('cwebp not found. Install it with: brew install webp');
  }

  const { data, error } = await db
    .from('movie')
    .select('title, poster_url')
    .in('title', WALL)
    .not('poster_url', 'is', null);
  if (error) throw new Error(error.message);

  // One row per title: The Lion King exists twice (1994 and 2019) and either will do.
  const byTitle = new Map<string, string>();
  for (const m of data ?? []) if (!byTitle.has(m.title)) byTitle.set(m.title, m.poster_url as string);

  const missing = WALL.filter((t) => !byTitle.has(t));
  if (missing.length) {
    console.log(`\n⚠ not in the catalog, skipped: ${missing.join(', ')}`);
    console.log('  (the wall still renders — it just has fewer tiles)\n');
  }

  mkdirSync(OUT, { recursive: true });
  let done = 0;
  for (const title of WALL) {
    const url = byTitle.get(title);
    if (!url) continue;
    const name = slug(title);
    const tmp = join(OUT, `${name}.jpg`);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
      execFileSync('cwebp', [
        '-q', String(QUALITY), '-resize', String(WIDTH), '0', '-quiet',
        tmp, '-o', join(OUT, `${name}.webp`),
      ]);
      done++;
    } catch (e) {
      console.log(`  FAILED ${name}: ${(e as Error).message}`);
    } finally {
      if (existsSync(tmp)) rmSync(tmp);
    }
    await sleep(250); // ~4 req/s — see the CDN warning in the header
  }

  console.log(`\n${done} posters written to assets/images/welcome/`);
  console.log('These are gitignored. Never commit them.\n');
}

main().catch((e) => {
  console.error(`\nfetch-welcome-posters failed: ${e.message}\n`);
  process.exit(1);
});
