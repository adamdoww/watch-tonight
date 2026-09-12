/**
 * Question lab. Measures whether draft quiz questions actually change what you get.
 *
 *   npm run quiz:lab -- --sweep                      # which questions earn their slot
 *   npm run quiz:lab -- --vary=want                  # one question, every option
 *   npm run quiz:lab -- --compare-q5 --persona=blown # the three candidate 5th questions
 *   npm run quiz:lab -- --persona=wired --show       # one run, see the actual picks
 *
 * Method. Every variant in a comparison is given the SAME candidate pool, so the only
 * thing that differs is the answer text going into the prompt. The pool is built by
 * asking suggest_candidates for the top N of each genre in turn, which gives genre
 * breadth (a horror answer has horror to choose from) while still going through the real
 * eligibility rules — availability, expiry, watched state, suppression.
 *
 * Deliberately NO genre weights. The live scoring table has no entries for these draft
 * answers and writing them needs sign-off, so the pool here is genre-blind and every
 * difference you see is the AI reading the question wording. That is the thing under
 * test. If a question can't move the picks with a fair pool in front of it, weighting it
 * later is polishing a question that carries no signal.
 */
import Anthropic from '@anthropic-ai/sdk';

import { pickMovies, QUIZ_MODEL, type Candidate } from '../src/quiz/pick';
import { MAIN_QUIZ, type QuizQuestion } from '../src/quiz/questions';
import { LAB_PERSONAS } from './lib/lab-personas';
import { parseArgs, SUPPORTED_COUNTRIES } from './lib/config';
import { db } from './lib/db';

const LAB_EMAIL = 'quiz-lab@watchtonight.local';

/** Movie genres only. talk/reality/news exist in the table but are not movie nights. */
const GENRES = [
  'thriller', 'scifi', 'horror', 'mystery', 'music', 'western', 'war', 'romance', 'action',
  'adventure', 'animation', 'history', 'comedy', 'crime', 'drama', 'documentary', 'family', 'fantasy',
];

/** Its own user, not the quiz harness's, so watched/suppression state can't skew a measurement. */
async function ensureLabUser(country: string, services: string[]): Promise<string> {
  const { data: existing } = await db.from('profile').select('id').eq('email', LAB_EMAIL).maybeSingle();
  let userId = existing?.id as string | undefined;

  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({
      email: LAB_EMAIL, password: crypto.randomUUID(), email_confirm: true,
    });
    if (error) throw new Error(`creating lab user: ${error.message}`);
    userId = data.user.id;
    const { error: pErr } = await db
      .from('profile')
      .insert({ id: userId, name: 'Question Lab', email: LAB_EMAIL, country_code: country });
    if (pErr) throw new Error(`creating lab profile: ${pErr.message}`);
  }

  await db.from('profile').update({ country_code: country }).eq('id', userId);
  await db.from('user_service').delete().eq('user_id', userId);
  const { error: sErr } = await db
    .from('user_service').insert(services.map((service_id) => ({ user_id: userId, service_id })));
  if (sErr) throw new Error(`setting services: ${sErr.message}`);
  return userId;
}

/** Genre-stratified so no answer is starved of things it could legitimately pick. */
async function buildPool(userId: string, perGenre: number, seed: string): Promise<Candidate[]> {
  const byId = new Map<string, Candidate>();
  for (const g of GENRES) {
    const { data, error } = await db.rpc('suggest_candidates', {
      p_user: userId,
      p_signals: { genre: { [g]: 10 }, seed },
      p_exclude: [],
      p_limit: perGenre,
    });
    if (error) throw new Error(`suggest_candidates(${g}): ${error.message}`);
    for (const c of (data ?? []) as Candidate[]) if (!byId.has(c.id)) byId.set(c.id, c);
  }
  return [...byId.values()];
}

type Run = { label: string; ids: string[]; titles: string[]; genres: string[]; costUsd: number };

async function runOne(
  label: string, answers: Record<string, string | string[]>, questions: QuizQuestion[],
  pool: Candidate[], client: Anthropic,
): Promise<Run> {
  const r = await pickMovies({ answers, candidates: pool, count: 9, client, questions, cachePool: true });
  const byId = new Map(pool.map((c) => [c.id, c]));
  const chosen = r.picks.map((p) => byId.get(p.id)!).filter(Boolean);
  return {
    label,
    ids: chosen.map((c) => c.id),
    titles: chosen.map((c) => `${c.title} (${c.release_year})`),
    genres: chosen.flatMap((c) => c.genres),
    costUsd: r.costUsd,
  };
}

/**
 * Measured, not assumed: identical answers repeated three times overlap at 0.64, so the
 * model churns about a third of the picks by itself. A question scoring here is doing
 * nothing at all. Re-measure with --noise if the model, pool size or temperature change.
 */
const NOISE_FLOOR = 0.64;

const overlap = (a: string[], b: string[]) => {
  const B = new Set(b);
  const shared = a.filter((x) => B.has(x)).length;
  return shared / new Set([...a, ...b]).size;
};

function topGenres(genres: string[], n = 4): string {
  const counts = new Map<string, number>();
  for (const g of genres) counts.set(g, (counts.get(g) ?? 0) + 1);
  return [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, n)
    .map(([g, c]) => `${g} ${c}`).join('  ');
}

function report(title: string, runs: Run[]) {
  console.log(`\n  ${title}`);
  console.log('  ' + '-'.repeat(title.length) + '\n');
  const w = Math.max(...runs.map((r) => r.label.length));

  for (const r of runs) {
    console.log(`  ${r.label.padEnd(w)}   ${topGenres(r.genres)}`);
    console.log(`  ${' '.repeat(w)}   ${r.titles.slice(0, 3).join(' / ')}`);
  }

  if (runs.length < 2) return;
  console.log(`\n  pairwise overlap of the 9 picks (0.00 = completely different)\n`);
  const head = runs.map((r) => r.label.slice(0, 7).padStart(7)).join(' ');
  console.log(`  ${' '.repeat(w)}  ${head}`);
  const pairs: number[] = [];
  for (const a of runs) {
    const cells = runs.map((b) => {
      if (a === b) return '      -';
      const o = overlap(a.ids, b.ids);
      if (runs.indexOf(a) < runs.indexOf(b)) pairs.push(o);
      return o.toFixed(2).padStart(7);
    });
    console.log(`  ${a.label.padEnd(w)}  ${cells.join(' ')}`);
  }
  const mean = pairs.reduce((s, x) => s + x, 0) / pairs.length;
  const verdict =
    mean >= NOISE_FLOOR - 0.05 ? 'NO SIGNAL — at the noise floor'
    : mean >= NOISE_FLOOR - 0.20 ? 'weak'
    : mean >= NOISE_FLOOR - 0.35 ? 'moderate signal'
    : 'strong signal';
  console.log(`\n  mean overlap  ${mean.toFixed(2)}   ${verdict}   (noise floor ${NOISE_FLOOR.toFixed(2)})`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const country = (args.country ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const services = (args.services ?? 'netflix,prime').split(',');
  const perGenre = Number(args.perGenre ?? 14);
  const personaName = args.persona ?? 'wired';
  const base = LAB_PERSONAS[personaName];
  if (!base) throw new Error(`Unknown persona '${personaName}'. Try: ${Object.keys(LAB_PERSONAS).join(', ')}`);

  const userId = await ensureLabUser(country, services);
  const seed = args.seed ?? 'lab-fixed';
  const pool = await buildPool(userId, perGenre, seed);
  const client = new Anthropic();
  const runs: Run[] = [];

  console.log(`\n  model    ${QUIZ_MODEL}`);
  console.log(`  pool     ${pool.length} movies, genre-stratified, identical for every variant`);
  console.log(`  base     persona '${personaName}'`);

  if (args.matrix) {
    // The whole table in one run. Each question is varied inside each persona, and each
    // persona gets its own noise floor, because a question can only be credited with the
    // separation it produces ABOVE the model's own churn for that mood.
    const names = (args.personas ?? 'wired,laugh,wrecked').split(',');
    const questions = MAIN_QUIZ;
    type Cell = { q: string; persona: string; mean: number; min: number; floor: number; best: [Run, Run] };
    const cells: Cell[] = [];
    const floors: Record<string, number> = {};

    for (const name of names) {
      const answers = LAB_PERSONAS[name];
      if (!answers) throw new Error(`Unknown persona '${name}'`);

      const reps: Run[] = [];
      for (let i = 1; i <= 3; i++) reps.push(await runOne(`rep${i}`, answers, questions, pool, client));
      runs.push(...reps);
      const fPairs: number[] = [];
      for (let i = 0; i < reps.length; i++)
        for (let j = i + 1; j < reps.length; j++) fPairs.push(overlap(reps[i].ids, reps[j].ids));
      floors[name] = fPairs.reduce((a, b) => a + b, 0) / fPairs.length;
      console.log(`  noise floor for '${name}':  ${floors[name].toFixed(2)}`);

      for (const q of questions) {
        const sub: Run[] = [];
        for (const o of q.options) {
          sub.push(await runOne(o.id, { ...answers, [q.id]: q.multi ? [o.id] : o.id }, questions, pool, client));
        }
        runs.push(...sub);
        const pairs: { o: number; a: Run; b: Run }[] = [];
        for (let i = 0; i < sub.length; i++)
          for (let j = i + 1; j < sub.length; j++) pairs.push({ o: overlap(sub[i].ids, sub[j].ids), a: sub[i], b: sub[j] });
        const mean = pairs.reduce((n, p) => n + p.o, 0) / pairs.length;
        const best = pairs.reduce((m, p) => (p.o < m.o ? p : m));
        cells.push({ q: q.id, persona: name, mean, min: best.o, floor: floors[name], best: [best.a, best.b] });
        console.log(`    ${q.id.padEnd(10)} mean ${mean.toFixed(2)}  best pair ${best.o.toFixed(2)}  (${best.a.label} vs ${best.b.label})`);
      }
    }

    const verdict = (lift: number) => (lift > 0.20 ? 'WORKS' : lift > 0.08 ? 'weak' : 'nothing');
    console.log(`\n\n  RESULTS — how far each question pulls the picks apart, above that mood's own churn\n`);
    console.log(`  ${'question'.padEnd(11)}${names.map((n) => n.padStart(11)).join('')}${'  overall'}`);
    console.log(`  ${'-'.repeat(11 + names.length * 11 + 9)}`);
    for (const q of questions) {
      const mine = cells.filter((c) => c.q === q.id);
      const lifts = names.map((n) => {
        const c = mine.find((x) => x.persona === n)!;
        return c.floor - c.mean;
      });
      const cellTxt = lifts.map((l) => verdict(l).padStart(11)).join('');
      const avg = lifts.reduce((a, b) => a + b, 0) / lifts.length;
      console.log(`  ${q.id.padEnd(11)}${cellTxt}${('  ' + verdict(avg)).padStart(9)}   ${lifts.map((l) => l.toFixed(2)).join(' ')}`);
    }
    console.log(`\n  noise floors: ${names.map((n) => `${n} ${floors[n].toFixed(2)}`).join('   ')}`);
    console.log(`  lift = floor minus mean overlap. >0.20 WORKS, 0.08-0.20 weak, <0.08 nothing.\n`);

    console.log(`  the most-separated pair per question, to check the movies actually make sense:\n`);
    for (const q of questions) {
      const c = cells.filter((x) => x.q === q.id).reduce((m, x) => (x.min < m.min ? x : m));
      console.log(`  ${q.id}  (${c.persona} mood)`);
      console.log(`    ${c.best[0].label.padEnd(11)} ${c.best[0].titles.slice(0, 3).join(' / ')}`);
      console.log(`    ${c.best[1].label.padEnd(11)} ${c.best[1].titles.slice(0, 3).join(' / ')}\n`);
    }
  } else if (args.noise) {
    // Control. Identical answers, repeated. Whatever overlap this leaves is the model's
    // own run-to-run variance, and no question can be said to carry signal below it.
    const questions = MAIN_QUIZ;
    const n = Number(args.noise === 'true' ? 3 : args.noise);
    for (let i = 1; i <= n; i++) runs.push(await runOne(`run${i}`, base, questions, pool, client));
    report(`NOISE FLOOR — identical answers x${n}, persona '${personaName}'`, runs);
  } else if (args['compare-q5']) {
    throw new Error('--compare-q5 is gone: the five questions are settled.');
  } else if (args.sweep) {
    const questions = MAIN_QUIZ;
    for (const q of questions) {
      const sub: Run[] = [];
      for (const o of q.options) {
        const answers = { ...base, [q.id]: q.multi ? [o.id] : o.id };
        sub.push(await runOne(o.id, answers, questions, pool, client));
      }
      report(`${q.id}  —  ${q.prompt}`, sub);
      runs.push(...sub);
    }
  } else if (args.vary) {
    const questions = MAIN_QUIZ;
    const q = questions.find((x) => x.id === args.vary);
    if (!q) throw new Error(`No question '${args.vary}' in this set. Have: ${questions.map((x) => x.id).join(', ')}`);
    for (const o of q.options) {
      const answers = { ...base, [q.id]: q.multi ? [o.id] : o.id };
      runs.push(await runOne(o.id, answers, questions, pool, client));
    }
    report(`${q.id}  —  ${q.prompt}`, runs);
  } else {
    const questions = MAIN_QUIZ;
    const run = await runOne(personaName, base, questions, pool, client);
    runs.push(run);
    console.log('');
    for (const q of questions) {
      const a = base[q.id];
      const labels = (Array.isArray(a) ? a : [a]).map((id) => q.options.find((o) => o.id === id)?.label);
      console.log(`    ${q.prompt}  ->  ${labels.join(', ')}`);
    }
    console.log('');
    run.titles.forEach((t, i) => console.log(`   ${i < 3 ? '*' : ' '} ${t}`));
    console.log(`\n  (* = the 3 actually shown; the rest cover two free refreshes)`);
  }

  const total = runs.reduce((n, r) => n + r.costUsd, 0);
  console.log(`\n  ${runs.length} AI call${runs.length === 1 ? '' : 's'}   $${total.toFixed(4)}   ($${(total / runs.length).toFixed(5)} each)\n`);
}

main().catch((e) => { console.error(`\nlab failed: ${e.message}\n`); process.exit(1); });
