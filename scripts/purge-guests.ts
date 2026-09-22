/**
 * Sweeps up guests nobody came back to.
 *
 *   npm run purge:guests                  # DRY RUN — prints, deletes nothing
 *   npm run purge:guests -- --days=45     # dry run at a different cut-off
 *   npm run purge:guests -- --confirm     # actually does it
 *
 * WHY THIS HAS TO EXIST. A guest is an anonymous `auth.users` row, and Supabase's own
 * documentation is blunt about the consequence: "automatic cleanup of anonymous users is
 * currently not available". Every install that taps Get started and never comes back
 * leaves one behind for good. They are cheap — the free tier carries 50,000 monthly active
 * users — but "cheap and unbounded" is still unbounded.
 *
 * WHAT COUNTS AS ACTIVITY, and why not `created_at` alone. Supabase's suggested sweep
 * deletes anonymous users older than 30 days, which throws away a guest who used the app
 * yesterday if they first opened it last month. The honest signal is the newest thing they
 * have done: their last sign-in, or their last quiz. A guest who has run a quiz this week
 * is a user, whatever the date on their row says.
 *
 * DRY RUN IS THE DEFAULT, for the reason `purge-test-data.ts` spells out at length:
 * forgetting `--confirm` prints a report, and forgetting a `--dry-run` flag would not.
 *
 * ⚠ IT CAN ONLY EVER SEE GUESTS. Two independent conditions, deliberately — `is_anonymous`
 * on the auth row AND the complete absence of an email address. A real account fails both.
 */
import { db } from './lib/db';

const DEFAULT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type Args = { confirm: boolean; days: number };

function parseArgs(): Args {
  let confirm = false;
  let days = DEFAULT_DAYS;

  for (const a of process.argv.slice(2)) {
    if (a === '--confirm') confirm = true;
    else if (a === '--dry-run') confirm = false;
    else if (a.startsWith('--days=')) {
      days = Number(a.slice('--days='.length));
      if (!Number.isFinite(days) || days < 1) {
        console.error('--days must be a positive number of days.');
        process.exit(1);
      }
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }
  return { confirm, days };
}

type Guest = {
  id: string;
  createdAt: string;
  lastSeen: string;
  idleDays: number;
  quizzes: number;
  library: number;
};

async function allAnonymousUsers() {
  const guests: { id: string; created_at?: string; last_sign_in_at?: string | null }[] = [];
  // Paged rather than assumed to fit: the default page is 50, and a silent truncation
  // here would report a clean sweep while leaving accounts behind.
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listing users: ${error.message}`);
    for (const u of data.users) {
      // BOTH conditions. See the header.
      if ((u as { is_anonymous?: boolean }).is_anonymous === true && !u.email) guests.push(u);
    }
    if (data.users.length < 200) break;
  }
  return guests;
}

/**
 * Newest row per user for a table, in chunks.
 *
 * ⚠ CHUNKED BECAUSE `.in()` IS SILENTLY TRUNCATED over about a thousand values — the same
 * failure that once reported a user's eligible catalog as 859 movies when it was 1,195.
 * Guests are the one population that can reach that size quickly.
 */
async function newestPerUser(table: string, ids: string[]): Promise<Map<string, string>> {
  const newest = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 500) {
    const slice = ids.slice(i, i + 500);
    const { data, error } = await db
      .from(table)
      .select('user_id, created_at')
      .in('user_id', slice);
    if (error) throw new Error(`reading ${table}: ${error.message}`);
    for (const row of data ?? []) {
      const id = row.user_id as string;
      const at = row.created_at as string;
      if (!newest.has(id) || at > newest.get(id)!) newest.set(id, at);
    }
  }
  return newest;
}

async function countPerUser(table: string, ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await db.from(table).select('user_id').in('user_id', ids.slice(i, i + 500));
    if (error) throw new Error(`counting ${table}: ${error.message}`);
    for (const row of data ?? []) {
      const id = row.user_id as string;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

async function main() {
  const { confirm, days } = parseArgs();

  const users = await allAnonymousUsers();
  if (users.length === 0) {
    console.log('\nNo guests on this project. Nothing to sweep.\n');
    return;
  }

  const ids = users.map((u) => u.id);
  const [lastQuiz, quizCounts, libraryCounts] = await Promise.all([
    newestPerUser('quiz_session', ids),
    countPerUser('quiz_session', ids),
    countPerUser('user_movie', ids),
  ]);

  const now = Date.now();
  const guests: Guest[] = users.map((u) => {
    const seen = [u.created_at, u.last_sign_in_at ?? undefined, lastQuiz.get(u.id)]
      .filter((v): v is string => !!v)
      .sort()
      .pop()!;
    return {
      id: u.id,
      createdAt: (u.created_at ?? '').slice(0, 10),
      lastSeen: seen.slice(0, 10),
      idleDays: Math.floor((now - Date.parse(seen)) / DAY_MS),
      quizzes: quizCounts.get(u.id) ?? 0,
      library: libraryCounts.get(u.id) ?? 0,
    };
  });

  /*
   * A guest with library rows is not swept, and is reported instead.
   *
   * The policies added with guest accounts refuse those writes, so this should be zero
   * forever. If it is not, something has changed that this script was not told about —
   * and deleting rows nobody expected to exist is the wrong way to find that out.
   */
  const anomalies = guests.filter((g) => g.library > 0);
  const stale = guests.filter((g) => g.idleDays >= days && g.library === 0);
  const active = guests.length - stale.length - anomalies.length;

  console.log(`\n${confirm ? 'PURGE' : 'DRY RUN'} — ${guests.length} guest(s), idle cut-off ${days} days\n`);
  console.log('  guest                                 made        last seen   idle  quizzes');
  console.log('  ' + '-'.repeat(76));
  for (const g of [...stale, ...guests.filter((g) => g.idleDays < days || g.library > 0)]) {
    const mark = g.library > 0 ? 'SKIP (library)' : g.idleDays >= days ? 'delete' : 'keep';
    console.log(
      `  ${g.id}  ${g.createdAt}  ${g.lastSeen}  ${String(g.idleDays).padStart(4)}  ` +
        `${String(g.quizzes).padStart(7)}  ${mark}`,
    );
  }

  console.log(`\n  ${stale.length} to delete, ${active} still active`);
  if (anomalies.length > 0) {
    console.log(
      `  ⚠ ${anomalies.length} guest(s) hold library rows, which the RLS policies should make ` +
        `impossible. Left alone — look at them before changing this script.`,
    );
  }

  if (!confirm) {
    console.log('\n  Dry run. Nothing was deleted. Add --confirm to do it.\n');
    return;
  }

  let done = 0;
  for (const g of stale) {
    const { error } = await db.auth.admin.deleteUser(g.id);
    if (error) console.error(`  failed to delete ${g.id}: ${error.message}`);
    else done++;
  }
  console.log(`\n  Deleted ${done} of ${stale.length} guest(s).\n`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
