/**
 * Dev-only: sets an account up so Flow 5's six-hour confirmation fires straight away, so
 * the prompt, the follow-up and the toast can all be looked at without waiting six hours.
 *
 *   npx tsx scripts/demo-flow5.ts --email=you@example.com            # seed
 *   npx tsx scripts/demo-flow5.ts --email=you@example.com --again    # make them due again
 *   npx tsx scripts/demo-flow5.ts --email=you@example.com --status   # what is due now
 *   npx tsx scripts/demo-flow5.ts --email=you@example.com --reset    # undo everything
 *
 * REVERSIBLE BY DESIGN. It writes only rows for the three movies it picks, and --reset
 * removes exactly those plus any suppression they caused — including the whole franchise a
 * dislike takes, which is the one thing that would otherwise be tedious to unpick by hand.
 * Pre-existing library rows are never touched.
 *
 * The three are backdated OLDER than anything already pending on the account, because the
 * prompt serves the longest-open question first — so the demo movies come up before the
 * account's real ones rather than behind them.
 */
import { db } from './lib/db';

/**
 * A FIXED set, not a query, and that is the whole safety mechanism.
 *
 * The first version chose the three by querying for well-rated movies on the user's
 * services — and promptly upserted over two rows that were already in Adam's library,
 * turning The Shawshank Redemption and Fight Club from `watched` back to `pending`. A
 * demo seeder must never be able to touch a real library row.
 *
 * Fixing it needed more than adding a filter, because --reset has to find the same three
 * again afterwards, and by then they ARE in the library — so any "skip what is already
 * there" query returns a different three on the second run and resets the wrong rows.
 *
 * Hence a constant. These ids are deliberately outside seed-library.ts's own list, so on a
 * seeded account they are never rows anyone cares about, and --reset can clear all three
 * unconditionally without needing to remember anything.
 *
 * One prompt per app open, oldest first, so they are seeded oldest-first too.
 */
const DEMO = [
  {
    id: '124',
    at: '2026-08-25T09:00:00Z',
    purpose: 'dislike -> the follow-up AND the franchise toast (Star Wars, 9 movies)',
  },
  {
    id: '354',
    at: '2026-08-26T09:00:00Z',
    purpose: 'watched -> lands in the Library. No series, so a dislike here takes one movie',
  },
  {
    id: '388',
    at: '2026-08-27T09:00:00Z',
    purpose: 'the X -> defers, and stops asking until six hours later',
  },
] as const;

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
}
const has = (name: string) => process.argv.includes(`--${name}`);

async function userFor(email: string) {
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  const u = data.users.find((x) => x.email === email);
  if (!u) throw new Error(`No account for ${email}`);
  return u.id;
}

/** Every movie in the same chosen series, so --reset can undo rule 4's whole reach. */
async function seriesMates(movieId: string): Promise<string[]> {
  const { data: own } = await db
    .from('movie_series').select('series_qid').eq('movie_id', movieId).eq('chosen', true).maybeSingle();
  if (!own) return [movieId];
  const { data: mates } = await db
    .from('movie_series').select('movie_id').eq('series_qid', own.series_qid).eq('chosen', true);
  return (mates ?? []).map((m) => m.movie_id as string);
}

async function main() {
  const email = arg('email');
  if (!email) {
    console.error('\n  --email= is required.\n');
    process.exit(1);
  }
  const userId = await userFor(email);
  const ids = DEMO.map((d) => d.id);

  if (has('status')) {
    const { data: due } = await db.rpc('pending_confirmation', { p_user: userId });
    const { data: all } = await db
      .from('user_movie').select('state, pending_since, deferred_at, movie:movie_id(title)')
      .eq('user_id', userId).eq('state', 'pending').order('pending_since');
    console.log(`\n${email}`);
    console.log('  due now :', (due ?? [])[0] ? (due as { title: string }[])[0].title : 'nothing');
    for (const r of all ?? []) {
      const m = r as unknown as { movie: { title: string }; pending_since: string; deferred_at: string | null };
      console.log(`  pending : ${m.movie.title}  since ${m.pending_since}${m.deferred_at ? `  DEFERRED ${m.deferred_at}` : ''}`);
    }
    console.log();
    return;
  }

  if (has('reset')) {
    // Whatever state the demo movies ended in — pending, watched, not_watched — plus every
    // suppression they caused, the whole franchise a dislike takes included.
    const toClear = new Set<string>();
    for (const id of ids) (await seriesMates(id)).forEach((m) => toClear.add(m));
    const { count: m } = await db
      .from('user_movie').delete({ count: 'exact' }).eq('user_id', userId).in('movie_id', [...toClear]);
    const { count: s } = await db
      .from('user_suppression').delete({ count: 'exact' }).eq('user_id', userId).in('movie_id', [...toClear]);
    console.log(`\n  reset: removed ${m ?? 0} library row(s) and ${s ?? 0} suppression(s)\n`);
    return;
  }

  if (has('again')) {
    const { count } = await db
      .from('user_movie')
      .update({ deferred_at: null }, { count: 'exact' })
      .eq('user_id', userId).in('movie_id', ids).eq('state', 'pending');
    console.log(`\n  ${count ?? 0} movie(s) are due again. Reload the app.\n`);
    return;
  }

  // The guard the first version lacked. These ids are chosen to sit outside anything
  // seed-library.ts writes, so this should never fire — but a demo seeder that can
  // silently overwrite a real library row is not one worth having.
  const { data: clash } = await db
    .from('user_movie').select('movie_id, state, movie:movie_id(title)')
    .eq('user_id', userId).in('movie_id', ids);
  if ((clash ?? []).length > 0) {
    console.error('\n  REFUSING TO SEED — these are already in the library:');
    for (const c of clash ?? []) {
      const row = c as unknown as { movie: { title: string }; state: string };
      console.error(`     ${row.movie.title} (${row.state})`);
    }
    console.error('\n  Run --reset first, or change the ids in DEMO.\n');
    process.exit(1);
  }

  console.log(`\n  seeding ${email}\n`);
  for (let i = 0; i < DEMO.length; i++) {
    const d = DEMO[i];
    const { error } = await db.from('user_movie').insert({
      user_id: userId, movie_id: d.id, state: 'pending',
      state_changed_at: d.at, pending_since: d.at, deferred_at: null,
    });
    if (error) throw new Error(`${d.id}: ${error.message}`);

    const { data: m } = await db.from('movie').select('title, release_year').eq('id', d.id).single();
    console.log(`  ${i + 1}. ${m!.title} (${m!.release_year})`);
    console.log(`     ${d.purpose}\n`);
  }

  console.log('  All three are past six hours, so the prompt fires on app open.');
  console.log('  One prompt per open — reload between each to see the next.\n');
  console.log(`  again : npx tsx scripts/demo-flow5.ts --email=${email} --again`);
  console.log(`  undo  : npx tsx scripts/demo-flow5.ts --email=${email} --reset\n`);
}

main().catch((e) => { console.error('\n', e.message ?? e, '\n'); process.exit(1); });
