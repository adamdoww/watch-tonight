/**
 * Runs a full quiz end to end with no UI: answers -> SQL scoring -> AI picks.
 * This is the harness for judging whether the suggestions are any good.
 *
 *   npm run quiz -- --persona=tired
 *   npm run quiz -- --persona=family --services=netflix,disney
 *   npm run quiz -- --persona=tired --refresh=3    # proves refreshes 1 and 2 are free
 */
import Anthropic from '@anthropic-ai/sdk';

import { QUIZ_MODEL } from '../src/quiz/pick';
import { MAIN_QUIZ, type QuizAnswers } from '../src/quiz/questions';
import { refreshQuiz, startQuiz, type QuizSet } from '../src/quiz/session';
import { parseArgs, SUPPORTED_COUNTRIES } from './lib/config';
import { db } from './lib/db';

const PERSONAS: Record<string, QuizAnswers> = {
  tired:     { want: 'smile',     pace: 'steady',     attention: 'little', avoid: ['sad'],           approach: 'safe' },
  gripping:  { want: 'edge',      pace: 'relentless', attention: 'lot',    avoid: ['anything'],      approach: 'surprise' },
  family:    { want: 'adventure', pace: 'steady',     attention: 'little', avoid: ['scary', 'gory'], approach: 'safe' },
  datenight: { want: 'cry',       pace: 'slow',       attention: 'lot',    avoid: ['gory'],          approach: 'safe' },
  curious:   { want: 'mindblown', pace: 'slow',       attention: 'lot',    avoid: ['anything'],      approach: 'surprise' },
  friends:   { want: 'laugh',     pace: 'relentless', attention: 'little', avoid: ['sad'],           approach: 'surprise' },
};

const TEST_EMAIL = 'quiz-harness@watchtonight.local';

/** Idempotent: reuses the harness user across runs so suppression/watched state persists. */
async function ensureTestUser(country: string, services: string[]): Promise<string> {
  const { data: existing } = await db.from('profile').select('id').eq('email', TEST_EMAIL).maybeSingle();

  let userId = existing?.id as string | undefined;
  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({
      email: TEST_EMAIL,
      password: crypto.randomUUID(),
      email_confirm: true,
    });
    if (error) throw new Error(`creating test user: ${error.message}`);
    userId = data.user.id;
    const { error: pErr } = await db
      .from('profile')
      .insert({ id: userId, name: 'Quiz Harness', email: TEST_EMAIL, country_code: country });
    if (pErr) throw new Error(`creating profile: ${pErr.message}`);
  }

  await db.from('profile').update({ country_code: country }).eq('id', userId);
  await db.from('user_service').delete().eq('user_id', userId);
  const { error: sErr } = await db
    .from('user_service')
    .insert(services.map((service_id) => ({ user_id: userId, service_id })));
  if (sErr) throw new Error(`setting services: ${sErr.message}`);

  return userId;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const personaName = args.persona ?? 'tired';
  const answers = PERSONAS[personaName];
  if (!answers) throw new Error(`Unknown persona '${personaName}'. Try: ${Object.keys(PERSONAS).join(', ')}`);

  const country = (args.country ?? SUPPORTED_COUNTRIES[0]).toUpperCase();
  const services = (args.services ?? 'netflix,prime').split(',');
  const poolSize = Number(args.pool ?? 30);

  const userId = await ensureTestUser(country, services);

  const refreshes = Number(args.refresh ?? 0);
  const client = new Anthropic();

  console.log(`\n  persona     ${personaName}`);
  console.log(`  country     ${country}   services: ${services.join(', ')}`);
  console.log(`  model       ${QUIZ_MODEL}\n`);
  for (const q of MAIN_QUIZ) {
    const a = answers[q.id];
    const labels = (Array.isArray(a) ? a : [a]).map((id) => q.options.find((o) => o.id === id)?.label);
    console.log(`    ${q.prompt}  ->  ${labels.join(', ')}`);
  }

  const sets: QuizSet[] = [];
  const t0 = Date.now();
  const first = await startQuiz({ db, userId, answers, client });
  sets.push(first);
  console.log(`\n  eligible    ${first.eligibleCount} movies\n`);

  const render = (label: string, set: QuizSet) => {
    const tag = set.calledAi ? `AI call  $${set.costUsd.toFixed(5)}` : 'from stored picks  $0.00000';
    console.log(`  --- ${label}  (${tag}) ---`);
    if (set.suggestions.length === 0) console.log('      (nothing left)');
    for (const s of set.suggestions) {
      console.log(`   ${s.title} (${s.release_year})  ${s.runtime ?? '?'}min  ${s.rating ?? '?'}/100  on ${s.service_id}`);
      console.log(`      ${s.why}`);
    }
    console.log('');
  };

  render('initial set', first);
  for (let i = 1; i <= refreshes; i++) {
    const set = await refreshQuiz({ db, userId, sessionId: first.sessionId, client });
    sets.push(set);
    render(`refresh ${i}`, set);
  }

  const elapsed = Date.now() - t0;
  const aiCalls = sets.filter((s) => s.calledAi).length;
  const total = sets.reduce((n, s) => n + s.costUsd, 0);
  const shown = sets.reduce((n, s) => n + s.suggestions.length, 0);

  console.log(`──────────────────────────────────────────────
  sets served                ${sets.length}  (${shown} movies)
  AI calls made              ${aiCalls}
  total cost                 $${total.toFixed(5)}
  cost per movie shown        $${shown ? (total / shown).toFixed(5) : '0.00000'}
  elapsed                    ${elapsed}ms
──────────────────────────────────────────────
`);
}

main().catch((e) => {
  console.error(`\nquiz failed: ${e.message}\n`);
  process.exit(1);
});
