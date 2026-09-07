/**
 * Flow 2 harness: "find me a movie like this one".
 *
 *   npm run quiz:similar -- --title="Fight Club"
 *   npm run quiz:similar -- --title="Mad Max" --liked=feeling --left=buzzing
 */
import Anthropic from '@anthropic-ai/sdk';

import { MOVIE_QUIZ, type QuizAnswers } from '../src/quiz/questions';
import { startMovieQuiz } from '../src/quiz/session';
import { parseArgs } from './lib/config';
import { db } from './lib/db';

const TEST_EMAIL = 'quiz-harness@watchtonight.local';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const title = args.title;
  if (!title) throw new Error('Pass --title="Some Movie" (must be in the catalog).');

  const answers: QuizAnswers = {
    liked: args.liked ?? 'feeling',
    left: args.left ?? 'buzzing',
    closeness: args.closeness ?? 'feeling',
  };

  const { data: profile } = await db.from('profile').select('id').eq('email', TEST_EMAIL).maybeSingle();
  if (!profile) throw new Error('Run `npm run quiz` once first to create the harness user.');
  const userId = profile.id as string;

  const { data: matches } = await db
    .from('movie')
    .select('id, title, release_year')
    .ilike('title', `%${title}%`)
    .limit(5);
  if (!matches?.length) throw new Error(`No movie matching "${title}" in the catalog.`);
  const movie = matches[0];

  // Flow 2 requires watched state, so put it there first.
  await db.from('user_movie').upsert(
    { user_id: userId, movie_id: movie.id, state: 'watched', state_changed_at: new Date().toISOString() },
    { onConflict: 'user_id,movie_id' },
  );

  console.log(`\n  source      ${movie.title} (${movie.release_year})`);
  for (const q of MOVIE_QUIZ) {
    const label = q.options.find((o) => o.id === answers[q.id])?.label;
    console.log(`    ${q.prompt}  ->  ${label}`);
  }

  const t0 = Date.now();
  const set = await startMovieQuiz({ db, userId, movieId: movie.id, answers, client: new Anthropic() });

  console.log(`\n  --- because you liked ${set.source.title} ---\n`);
  for (const s of set.suggestions) {
    console.log(`   ${s.title} (${s.release_year})  ${s.runtime ?? '?'}min  ${s.rating ?? '?'}/100  on ${s.service_id}`);
    console.log(`      ${s.why}\n`);
  }
  console.log(`  cost $${set.costUsd.toFixed(5)}   ${Date.now() - t0}ms\n`);

  // Leave the library as we found it.
  await db.from('user_movie').delete().eq('user_id', userId).eq('movie_id', movie.id);
}

main().catch((e) => {
  console.error(`\nfailed: ${e.message}\n`);
  process.exit(1);
});
