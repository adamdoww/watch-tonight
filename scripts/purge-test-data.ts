/**
 * Deletes every test account and everything hanging off it, plus the operational rows
 * that belong to no user. THE LIST #33 and #34.
 *
 *   npm run purge:test-data                      # DRY RUN — prints, deletes nothing
 *   npm run purge:test-data -- --keep=a@b.com    # dry run, exempting an account
 *   npm run purge:test-data -- --only=a@b.com    # dry run, restricted to named accounts
 *   npm run purge:test-data -- --confirm         # actually does it
 *
 * ⚠ THIS RUNS AGAINST THE LIVE PROJECT AND IS IRREVERSIBLE.
 *
 * DRY RUN IS THE DEFAULT, and that is deliberate — the spec asked for a `--dry-run` flag,
 * but a flag you have to remember is the wrong way round for something this destructive.
 * Forgetting `--confirm` prints a report; forgetting `--dry-run` would have deleted
 * Adam's project. `--dry-run` is still accepted so the documented invocation works.
 *
 * WHY IT DELETES AUTH USERS AND NOT TABLES. `profile` cascades from `auth.users`, and
 * `user_service`, `user_movie`, `user_suppression` and `quiz_session` all cascade from
 * `profile` — so one `auth.admin.deleteUser` takes the lot, including any `demo-flow5`
 * seeding. There is deliberately NO hand-written list of tables here, for the same reason
 * the delete-account function has none: a list goes stale the first time a table is added
 * and nobody notices until a user's rows outlive them.
 *
 * WHAT SURVIVES ON PURPOSE. `ai_usage.user_id` and `.quiz_session_id` are
 * `on delete set null`, so the spend history stays with its attribution stripped. It is
 * the only measurement of what the app costs to run. This script COUNTS those rows before
 * and after and fails loudly if the number moves — if a future migration ever turns that
 * into a cascade, this is where it gets caught.
 *
 * ⚠ THE APP REVIEW DEMO ACCOUNT (THE LIST #7) MUST NOT BE DELETED. Either create it after
 * this runs, or pass it to `--keep` and check it still signs in afterwards.
 */
import { db } from './lib/db';

type Args = { confirm: boolean; keep: Set<string>; only: Set<string> | null };

function emails(csv: string): string[] {
  return csv
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const keep = new Set<string>();
  let only: Set<string> | null = null;
  let confirm = false;

  for (const a of argv) {
    if (a === '--confirm') confirm = true;
    else if (a === '--dry-run') confirm = false; // Accepted, and already the default.
    else if (a.startsWith('--keep=')) for (const e of emails(a.slice('--keep='.length))) keep.add(e);
    else if (a.startsWith('--only=')) {
      only ??= new Set<string>();
      for (const e of emails(a.slice('--only='.length))) only.add(e);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }
  return { confirm, keep, only };
}

type Account = {
  id: string;
  email: string;
  createdAt: string;
  provider: string;
  hasProfile: boolean;
  services: number;
  library: number;
  suppressions: number;
  quizzes: number;
  aiUsage: number;
};

async function countFor(table: string, column: string, id: string): Promise<number> {
  const { count, error } = await db
    .from(table)
    .select('*', { count: 'exact', head: true })
    .eq(column, id);
  if (error) throw new Error(`counting ${table}: ${error.message}`);
  return count ?? 0;
}

/** Everything about one account that a person would want to see before destroying it. */
async function inventory(user: {
  id: string;
  email?: string;
  created_at?: string;
  app_metadata?: { provider?: string };
}): Promise<Account> {
  const id = user.id;
  const { data: profile } = await db.from('profile').select('id').eq('id', id).maybeSingle();

  const [services, library, suppressions, quizzes, aiUsage] = await Promise.all([
    countFor('user_service', 'user_id', id),
    countFor('user_movie', 'user_id', id),
    countFor('user_suppression', 'user_id', id),
    countFor('quiz_session', 'user_id', id),
    countFor('ai_usage', 'user_id', id),
  ]);

  return {
    id,
    email: user.email ?? '(no email)',
    createdAt: (user.created_at ?? '').slice(0, 10),
    provider: user.app_metadata?.provider ?? 'unknown',
    hasProfile: !!profile,
    services,
    library,
    suppressions,
    quizzes,
    aiUsage,
  };
}

async function allUsers() {
  // Paged rather than assumed to fit in one call: the default page is 50, and a silent
  // truncation here would report a clean sweep while leaving accounts behind.
  const users: Parameters<typeof inventory>[0][] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listing users: ${error.message}`);
    users.push(...data.users);
    if (data.users.length < 200) break;
  }
  return users;
}

async function totalRows(table: string): Promise<number> {
  const { count, error } = await db.from(table).select('*', { count: 'exact', head: true });
  if (error) throw new Error(`counting ${table}: ${error.message}`);
  return count ?? 0;
}

async function main() {
  const { confirm, keep, only } = parseArgs();

  const users = await allUsers();
  const accounts = await Promise.all(users.map(inventory));
  accounts.sort((a, b) => a.email.localeCompare(b.email));

  /**
   * `--only` is an allow-list, and it is why the destructive half of this script could be
   * tested at all: it can never reach an account it was not handed by name, so a run
   * against two throwaways cannot become a run against Adam's project. `--keep` still
   * applies on top, so the two can never disagree in the dangerous direction.
   */
  const targeted = (a: Account) => {
    const e = a.email.toLowerCase();
    if (keep.has(e)) return false;
    return only ? only.has(e) : true;
  };

  const doomed = accounts.filter(targeted);
  const kept = accounts.filter((a) => !targeted(a));

  const syncRuns = await totalRows('sync_run');
  const aiBefore = await totalRows('ai_usage');

  console.log(`\n${confirm ? 'PURGE' : 'DRY RUN'} — live project, ${accounts.length} account(s)\n`);

  // Sized to the longest address present rather than a guess: a throwaway email is easily
  // 46 characters and a fixed 34 pushed every later column out of line.
  const w = Math.max(24, ...accounts.map((a) => a.email.length)) + 2;

  const head =
    '  ' +
    'email'.padEnd(w) +
    'provider'.padEnd(10) +
    'made'.padEnd(12) +
    'prof'.padEnd(6) +
    'svc'.padEnd(5) +
    'lib'.padEnd(5) +
    'supp'.padEnd(6) +
    'quiz'.padEnd(6) +
    'ai';
  console.log(head);
  console.log('  ' + '-'.repeat(head.length - 2));

  for (const a of accounts) {
    const mark = targeted(a) ? 'delete' : 'KEEP  ';
    console.log(
      `  ${a.email.padEnd(w)}${a.provider.padEnd(10)}${a.createdAt.padEnd(12)}` +
        `${(a.hasProfile ? 'yes' : 'NO').padEnd(6)}${String(a.services).padEnd(5)}` +
        `${String(a.library).padEnd(5)}${String(a.suppressions).padEnd(6)}` +
        `${String(a.quizzes).padEnd(6)}${String(a.aiUsage).padEnd(4)} ${mark}`,
    );
  }

  const sum = (f: (a: Account) => number) => doomed.reduce((n, a) => n + f(a), 0);
  console.log(`\n  ${doomed.length} account(s) to delete, ${kept.length} kept`);
  console.log(
    `  cascading: ${sum((a) => a.services)} services, ${sum((a) => a.library)} library rows, ` +
      `${sum((a) => a.suppressions)} suppressions, ${sum((a) => a.quizzes)} quiz sessions`,
  );
  console.log(`  sync_run: ${syncRuns} row(s)${only ? ' — NOT cleared, --only is a targeted purge' : ' to clear'}`);
  console.log(
    `  ai_usage: ${aiBefore} row(s) — ${sum((a) => a.aiUsage)} attributed to deleted accounts, ` +
      `ALL must survive with their ids nulled`,
  );

  if (only) {
    console.log(`\n  --only is set: ${only.size} named account(s) are reachable, ${kept.length} untouchable`);
  } else if (kept.length > 0) {
    console.log(`\n  keeping: ${kept.map((a) => a.email).join(', ')}`);
  }

  // A misspelled exemption is the failure that matters: it reads as "the demo account is
  // safe" right up until the account is gone. Same for a misspelled --only, which would
  // otherwise silently target nothing and look like a successful no-op.
  for (const e of keep) {
    if (!accounts.some((a) => a.email.toLowerCase() === e)) {
      console.log(`  ⚠ --keep=${e} matches no account. Check the spelling before --confirm.`);
    }
  }
  for (const e of only ?? []) {
    if (!accounts.some((a) => a.email.toLowerCase() === e)) {
      console.log(`  ⚠ --only=${e} matches no account. Check the spelling.`);
    }
  }

  if (!confirm) {
    console.log('\n  Nothing was deleted. Re-run with --confirm to do it.\n');
    return;
  }

  console.log('\n  deleting...');
  let failures = 0;
  for (const a of doomed) {
    const { error } = await db.auth.admin.deleteUser(a.id);
    if (error) {
      console.log(`  FAIL  ${a.email} — ${error.message}`);
      failures++;
    } else {
      console.log(`  gone  ${a.email}`);
    }
  }

  // Every populate and sync attempt, including the failed ones. Belongs to no user, so
  // nothing above touches it.
  //
  // NOT cleared under `--only`: that flag means "purge these named accounts", and taking
  // the whole operational history along with two throwaways would be a surprise. The full
  // sweep is what THE LIST #34 asks for.
  if (only) {
    console.log(`  kept  ${syncRuns} sync_run row(s) — --only is a targeted purge`);
  } else if (syncRuns > 0) {
    const { error } = await db.from('sync_run').delete().gte('id', 0);
    if (error) {
      console.log(`  FAIL  clearing sync_run — ${error.message}`);
      failures++;
    } else {
      console.log(`  gone  ${syncRuns} sync_run row(s)`);
    }
  }

  // ---- What must be true afterwards ----------------------------------------------
  console.log('');
  const left = await allUsers();
  const doomedEmails = new Set(doomed.map((a) => a.email.toLowerCase()));
  const unexpected = left.filter((u) => doomedEmails.has((u.email ?? '').toLowerCase()));
  console.log(
    unexpected.length === 0
      ? `  ok    every targeted account is gone (${left.length} account(s) remain)`
      : `  FAIL  ${unexpected.length} account(s) still present`,
  );
  if (unexpected.length > 0) failures++;

  const aiAfter = await totalRows('ai_usage');
  console.log(
    aiAfter === aiBefore
      ? `  ok    ai_usage intact — ${aiAfter} row(s), the spend history survived`
      : `  FAIL  ai_usage went ${aiBefore} -> ${aiAfter}. A cascade has eaten the cost record.`,
  );
  if (aiAfter !== aiBefore) failures++;

  const { count: stillAttributed } = await db
    .from('ai_usage')
    .select('*', { count: 'exact', head: true })
    .not('user_id', 'is', null);
  const orphaned = (stillAttributed ?? 0) === kept.reduce((n, a) => n + a.aiUsage, 0);
  console.log(
    orphaned
      ? '  ok    every deleted account\'s ai_usage rows had their ids nulled'
      : `  FAIL  ${stillAttributed} ai_usage row(s) still carry a user_id`,
  );
  if (!orphaned) failures++;

  console.log(failures === 0 ? '\n  Purge complete.\n' : `\n  ${failures} problem(s) above.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
