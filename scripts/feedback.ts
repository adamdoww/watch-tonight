/**
 * What people think of the suggestions.
 *
 *   npm run feedback
 *
 * Reads `pick_feedback` — the verdicts left on the picks screen — and aggregates them
 * three ways: the totals, the movies drawing the most complaints, and the want answer
 * behind them. Free, read-only, no AI call.
 *
 * WHY IT RUNS WITH THE SECRET KEY. A verdict outlives the account that left it, with
 * `user_id` nulled, and the RLS policy scopes reads to the owner — so a nulled row belongs
 * to nobody and is unreadable through the API by design. That is correct: the analysis is
 * Adam's and it runs from here, not from a phone.
 *
 * ⚠ THE THIRD TABLE IS THE ONE WORTH READING. "People disliked these movies" is a list.
 * "38% of the picks made for `cry` came back bad, against 5% for `laugh`" is a finding —
 * it says the effect axis is the thing to look at, which is exactly what the scoring
 * section of CLAUDE.md was tuned against and can be re-tuned against.
 */
import { db } from './lib/db';

/** The nine want answers map onto the nine effect columns by name. */
const fxColumn = (want: string) => `fx_${want}`;

type Row = {
  verdict: 'good' | 'bad';
  movie_id: string;
  answers: { want?: string } | null;
};

/**
 * ⚠ PAGED WITH A UNIQUE TIEBREAK. Ordering by anything non-unique silently repeats and
 * skips rows — measured once at 147 duplicates across 600 movies — and this table has no
 * natural order at all.
 */
async function allVerdicts(): Promise<Row[]> {
  const rows: Row[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('pick_feedback')
      .select('verdict, movie_id, answers')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`reading pick_feedback: ${error.message}`);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < PAGE) break;
  }
  return rows;
}

async function moviesById(ids: string[]) {
  const out = new Map<string, Record<string, unknown>>();
  // Chunked: `.in()` is silently truncated somewhere above a thousand values.
  //
  // The column list is a literal rather than built from an array: supabase-js parses it at
  // the type level, and a template string turns the whole row into a ParserError.
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await db
      .from('movie')
      // One string literal, long on purpose: supabase-js parses the column list at the
      // TYPE level, and neither a template string nor a concatenation survives that — both
      // collapse the row type to ParserError.
      .select('id, title, fx_edge, fx_adventure, fx_laugh, fx_smile, fx_cry, fx_scare, fx_mindblown, fx_getaway, fx_love')
      .in('id', ids.slice(i, i + 500));
    if (error) throw new Error(`reading movies: ${error.message}`);
    for (const m of data ?? []) out.set(m.id as string, m as Record<string, unknown>);
  }
  return out;
}

/** The commonest value in a list, for naming the want behind a movie's complaints. */
function commonest(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  for (const [v, n] of counts) if (!best || n > counts.get(best)!) best = v;
  return best;
}

const pct = (n: number, of: number) => (of === 0 ? '  —' : `${Math.round((n / of) * 100)}%`);

async function main() {
  const rows = await allVerdicts();

  if (rows.length === 0) {
    console.log('\nNo verdicts yet. Nobody has rated a pick.\n');
    return;
  }

  const good = rows.filter((r) => r.verdict === 'good').length;
  const bad = rows.length - good;
  console.log(`\n  verdicts        ${good} good   ${bad} bad   (${pct(bad, rows.length)} bad)\n`);

  // ---- The movies drawing the most complaints -------------------------------------
  const perMovie = new Map<string, { bad: number; total: number; wants: string[] }>();
  for (const r of rows) {
    const m = perMovie.get(r.movie_id) ?? { bad: 0, total: 0, wants: [] };
    m.total++;
    if (r.verdict === 'bad') {
      m.bad++;
      if (r.answers?.want) m.wants.push(r.answers.want);
    }
    perMovie.set(r.movie_id, m);
  }

  const worst = [...perMovie.entries()]
    .filter(([, m]) => m.bad > 0)
    .sort((a, b) => b[1].bad - a[1].bad || b[1].total - a[1].total)
    .slice(0, 15);

  if (worst.length > 0) {
    const movies = await moviesById(worst.map(([id]) => id));
    console.log('  worst picks');
    for (const [id, m] of worst) {
      const movie = movies.get(id);
      const title = (movie?.title as string) ?? id;
      const want = commonest(m.wants);
      // The score on the axis they ASKED for. A high number beside a complaint is the
      // interesting case: the engine was confident and the user disagreed.
      const score = want && movie ? movie[fxColumn(want)] : null;
      const axis = want && score !== null && score !== undefined ? `${fxColumn(want)} ${score}` : '';
      console.log(
        `    ${title.slice(0, 38).padEnd(40)}${String(m.bad).padStart(2)} bad` +
          `   of ${String(m.total).padStart(2)}   ${axis}`,
      );
    }
    console.log();
  }

  // ---- What they had asked for ----------------------------------------------------
  const perWant = new Map<string, { bad: number; total: number }>();
  for (const r of rows) {
    const want = r.answers?.want ?? '(unknown)';
    const w = perWant.get(want) ?? { bad: 0, total: 0 };
    w.total++;
    if (r.verdict === 'bad') w.bad++;
    perWant.set(want, w);
  }

  console.log('  by want answer');
  for (const [want, w] of [...perWant.entries()].sort(
    (a, b) => b[1].bad / b[1].total - a[1].bad / a[1].total,
  )) {
    console.log(
      `    ${want.padEnd(12)}${String(w.bad).padStart(3)} bad  /  ${String(w.total).padStart(3)} total   ` +
        `${pct(w.bad, w.total).padStart(4)}`,
    );
  }
  console.log();
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
