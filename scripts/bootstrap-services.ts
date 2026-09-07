/**
 * One-off: populate `service`, `country_service` and `genre`.
 * Costs 2 API requests. Run before populate-catalog.
 *
 *   npm run catalog:bootstrap -- --country=IT
 */
import { db } from './lib/db';
import { GLOBAL_SERVICE_IDS, parseArgs, SUPPORTED_COUNTRIES } from './lib/config';
import { StreamingAvailability } from './lib/sa';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const country = (args.country ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const sa = new StreamingAvailability(Number(args['max-requests'] ?? 10));

  const countries = await sa.countries();
  const entry = countries[country.toLowerCase()] ?? countries[country];
  if (!entry) throw new Error(`Country ${country} not supported by the API`);

  console.log(`\n${entry.name} (${country}) reports ${entry.services.length} services:`);
  for (const s of entry.services) console.log(`   ${s.id.padEnd(18)} ${s.name}`);

  const whitelist = new Set<string>(GLOBAL_SERVICE_IDS);
  const kept = entry.services.filter((s) => whitelist.has(s.id));
  const skipped = entry.services.filter((s) => !whitelist.has(s.id));

  console.log(`\nKeeping ${kept.length} global services: ${kept.map((s) => s.id).join(', ')}`);
  console.log(`Skipping ${skipped.length} as regional/unsupported: ${skipped.map((s) => s.id).join(', ')}`);

  if (kept.length === 0) throw new Error('No whitelisted services matched — check GLOBAL_SERVICE_IDS.');

  const { error: svcErr } = await db.from('service').upsert(
    kept.map((s) => ({
      id: s.id,
      name: s.name,
      logo_url: s.imageSet?.darkThemeImage ?? s.imageSet?.lightThemeImage ?? null,
      // All three grounds, stored once. Every time a button changes colour the correct mark
      // changes with it, and guessing from the two we happened to have has now been wrong
      // twice — see the logo_on_light migration.
      //   logo_url        darkThemeImage   light glyphs  -> near-black ground
      //   logo_white_url  whiteImage       pure white    -> coloured ground
      //   logo_on_light   lightThemeImage  dark glyphs   -> white / light ground
      logo_white_url: s.imageSet?.whiteImage ?? null,
      logo_on_light_url: s.imageSet?.lightThemeImage ?? null,
    })),
    { onConflict: 'id' },
  );
  if (svcErr) throw new Error(`service upsert: ${svcErr.message}`);

  const { error: csErr } = await db
    .from('country_service')
    .upsert(kept.map((s) => ({ country_code: country, service_id: s.id })), {
      onConflict: 'country_code,service_id',
    });
  if (csErr) throw new Error(`country_service upsert: ${csErr.message}`);

  const genres = await sa.genres();
  const { error: gErr } = await db
    .from('genre')
    .upsert(genres.map((g) => ({ id: g.id, name: g.name })), { onConflict: 'id' });
  if (gErr) throw new Error(`genre upsert: ${gErr.message}`);

  console.log(`\nWrote ${kept.length} services, ${genres.length} genres.`);
  console.log(`API requests used: ${sa.requestCount}\n`);
}

main().catch((e) => {
  console.error(`\nbootstrap failed: ${e.message}\n`);
  process.exit(1);
});
