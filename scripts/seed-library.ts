/**
 * Dev-only: fills an account's library with watched and pending movies so the Library
 * UI can be looked at with real posters in it. Not part of any flow.
 *
 *   npx tsx scripts/seed-library.ts --email=you@example.com
 *   npx tsx scripts/seed-library.ts --email=you@example.com --clear
 */
import { db } from './lib/db';

/** Catalog ids, chosen for recognisable and deliberately varied poster art. */
const WATCHED = [
  '66',   // The Shawshank Redemption
  '68',   // The Dark Knight
  '72',   // Fight Club
  '86',   // Interstellar
  '70',   // Inception
  '297',  // Spirited Away
  '78',   // The Matrix
  '94',   // Django Unchained
  '166',  // The Lion King
  '227',  // The Intouchables
  '180',  // The Shining
  '154',  // WALL-E          — light poster, proves the badge scrim
  '606',  // Coco
  '204',  // Raiders of the Lost Ark
  '126',  // Joker
  '264',  // The Grand Budapest Hotel — near-white poster, same reason
  '214',  // Die Hard
  '484',  // La La Land
  '352',  // Arrival
  '398',  // Knives Out
];

const PENDING = [
  '426',  // Dune
  '507',  // Blade Runner 2049
];

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
}

async function main() {
  const email = arg('email');
  if (!email) {
    console.error('Missing --email=<address>');
    process.exit(1);
  }

  const { data: users, error } = await db.auth.admin.listUsers({ perPage: 200 });
  if (error) throw error;
  const user = users.users.find((u) => u.email === email);
  if (!user) {
    console.error(`No account for ${email}`);
    process.exit(1);
  }

  if (process.argv.includes('--clear')) {
    const { error: e } = await db.from('user_movie').delete().eq('user_id', user.id);
    if (e) throw e;
    console.log(`Cleared the library for ${email}`);
    return;
  }

  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  const rows = [
    // Staggered a day apart so "most recent first" has something to sort on.
    ...WATCHED.map((movie_id, i) => ({
      user_id: user.id,
      movie_id,
      state: 'watched' as const,
      state_changed_at: new Date(now - (i + 1) * DAY).toISOString(),
      pending_since: null,
    })),
    // Set well past the 6-hour mark, so the Flow 5 prompt has something to fire on
    // whenever that gets built.
    ...PENDING.map((movie_id, i) => ({
      user_id: user.id,
      movie_id,
      state: 'pending' as const,
      state_changed_at: new Date(now - (i + 1) * 3 * 60 * 60 * 1000).toISOString(),
      pending_since: new Date(now - (i + 1) * 8 * 60 * 60 * 1000).toISOString(),
    })),
  ];

  const { error: upsertError } = await db.from('user_movie').upsert(rows);
  if (upsertError) throw upsertError;

  const { data: titles } = await db
    .from('movie')
    .select('id, title')
    .in('id', [...WATCHED, ...PENDING]);
  const byId = new Map((titles ?? []).map((m) => [m.id as string, m.title as string]));

  console.log(`${email}\n`);
  console.log(`watched (${WATCHED.length}):`);
  for (const id of WATCHED) console.log(`  ${byId.get(id) ?? `[missing ${id}]`}`);
  console.log(`\npending (${PENDING.length}):`);
  for (const id of PENDING) console.log(`  ${byId.get(id) ?? `[missing ${id}]`}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
