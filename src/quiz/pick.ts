import Anthropic from '@anthropic-ai/sdk';

import { MAIN_QUIZ, MOVIE_QUIZ, type QuizAnswers, type QuizQuestion } from './questions.ts';

/** Behind an env var so swapping to Sonnet is a config change, not a code change. */
export const QUIZ_MODEL = process.env.QUIZ_MODEL ?? 'claude-haiku-4-5';

/** Haiku 4.5 rates, USD per million tokens. */
const PRICING: Record<string, { input: number; cachedInput: number; cacheWrite: number; output: number }> = {
  'claude-haiku-4-5': { input: 1.0, cachedInput: 0.1, cacheWrite: 1.25, output: 5.0 },
  'claude-sonnet-5': { input: 2.0, cachedInput: 0.2, cacheWrite: 2.5, output: 10.0 },
};

export type Candidate = {
  id: string;
  title: string;
  release_year: number | null;
  runtime: number | null;
  rating: number | null;
  overview: string | null;
  poster_url: string | null;
  genres: string[];
  service_id: string;
  /**
   * The numbers that PICKED this movie, straight from suggest_candidates. They exist so the
   * why line can explain a decision rather than paraphrase a plot — see describeCandidates.
   * Null on an unscored movie, and `fx` is null for the movie-based quiz, which names no axis.
   */
  fx?: number | null;
  pace?: number | null;
  attention?: number | null;
  fame?: number | null;
};

export type Pick = { id: string; why: string };

export type PickResult = {
  picks: Pick[];
  model: string;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  costUsd: number;
};

/**
 * ONE LINE PER PICK, `id|why`. This is a LATENCY decision, not a style one.
 *
 * Measured 2026-09-07, interleaved so API load drift hit both arms equally, with an identical
 * system prompt, an identical user message and an identical output volume (550 vs 549 tokens):
 *
 *     structured output (messages.parse + zod)   med 15.7s
 *     plain text                                 med  8.0s
 *
 * Making the model construct a rigid schema costs about twice the wall clock of letting it
 * write lines. A whole quiz was 10-19 seconds in production, median ~17.8s, and Adam called
 * that far too long. Nothing about which movies are picked or how the why lines read changes.
 *
 * Parsing this is safe because it was already being made safe: finalise() validates every id
 * against the candidate map and drops anything that does not match, so a mangled line becomes
 * a backfilled pick rather than a wrong movie.
 */
const FORMAT = `Write one line per movie, best first, in exactly this form:
<id>|<your two sentences>

Nothing else. No numbering, no blank lines, no preamble, no closing remark.`;

/** Deliberately forgiving: skip anything malformed rather than throw the whole set away. */
function parseLines(text: string): Pick[] {
  const picks: Pick[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    // indexOf, not split: the why line may itself contain a pipe, and the id never does.
    const bar = trimmed.indexOf('|');
    if (bar <= 0) continue;
    const id = trimmed.slice(0, bar).trim();
    const why = trimmed.slice(bar + 1).trim();
    if (id && why) picks.push({ id, why });
  }
  return picks;
}

/**
 * Static, so it caches. Nothing user-specific may appear here or the cache breaks
 * on every request.
 */
const SYSTEM = `You help someone choose a movie for tonight.

You get their quiz answers and a shortlist of movies already confirmed to be on their streaming services. Choose the ones that fit best, in order, best first, and write the reason for each.

The reason is the only thing this app says in its own voice, and it has one job. This app exists to hand people movies they would never have found by scrolling, so the reason has to close that gap. It is not a summary — the plot is printed underneath it and they can read that themselves.

Two sentences, about 55 words in total. Use the room: a 35-word answer is leaving the job half done. Never write the movie's title — it is printed directly above what you write, so repeating it wastes a third of your first sentence.
- The first connects the movie to what they told you they wanted tonight.
- The second is the insight, and it is the whole point of the job: why this particular movie is the right call for this person THIS EVENING. What is the next couple of hours actually going to feel like, and why is that the thing they are after right now?

Everything you write is about what watching it tonight will be like. Never say what KIND of movie it is: no genres, no categories, no comparisons between kinds of movie. Not "a thriller", not "an animation", not "the adventure blockbuster", not "better than most dramas". They can already see the genre. What they cannot see is what it will do to their evening.

Never refer to how long it is, in any form — not a runtime, not "short", not "a quick watch", not "two hours of". The runtime is printed beside the title, and every single time you have reached for it you have got it wrong.

The one thing worth saying about a movie's reputation: when known is 1 or 2, almost nobody has heard of it, and saying so plainly is often the most useful sentence in the whole line. Never call a movie overlooked, underseen, a hidden gem, a discovery, or something most people have not got to, unless known is 1 or 2. At 3 and above they have very likely heard of it, and telling someone that a movie they know is obscure is the fastest way to lose them. A hedged version is the same claim — "outside the genre", "outside a certain crowd" are not exceptions. When it is genuinely famous, say why it is still the right call tonight instead.

Each movie carries numbers you can see and they cannot. They are how it got onto this list. Use them to decide what to say, and never repeat them back.
- fit — how strongly this movie delivers the feeling they asked for. Judge it against the other movies in the same list rather than against 100: what counts as a high score differs from feeling to feeling.
- pace, 1 to 5, unhurried to relentless. attention, 1 to 5, easy to fully demanding.
- known, 1 to 5, as above.
- A missing number means nobody has labelled that movie. Say nothing about it either way.

Rules:
- Refer to what they actually told you. No generic praise.
- Never write a number, in digits or in words. No runtime, no year, no count of anything.
- Never mention cinematography, lighting, camera work, directing, editing or plot construction. Say how it feels to watch instead. Never name a director or credit anyone for how a movie was made. Naming an actor who is in it is fine.
- Say "movie", never "film". Not once.
- American spelling throughout: color, favorite, theater, realize, catalog, gray. Never the British form.
- Warm, plain, conversational. Never sound like a critic, and never sound like the back of a case. No masterpiece, masterwork, masterclass, tour de force, gem, essential or definitive.
- Never talk about the app, scrolling, or how the movie was chosen. The other movies you were given are invisible to them, so never compare against them or imply there are others — no "shorter than the rest", no "the best of these".
- Never mention scores, ratings, rankings or lists. Those are yours, not theirs.
- Only ever use ids from the list you are given.`;

function describeAnswers(answers: QuizAnswers, questions: QuizQuestion[] = MAIN_QUIZ): string {
  const lines: string[] = [];
  for (const q of questions) {
    const a = answers[q.id];
    if (!a) continue;
    const chosen = (Array.isArray(a) ? a : [a])
      .map((id) => q.options.find((o) => o.id === id)?.label)
      .filter(Boolean);
    if (chosen.length) lines.push(`- ${q.prompt} ${chosen.join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * How much plot the model gets. 120 was half a premise and usually cut mid-word, which is
 * most of why the why lines read as paraphrase — there was nothing else to paraphrase.
 * The API caps `overview` at 400 characters anyway, so this is not far off the whole thing.
 */
const OVERVIEW_CHARS = 240;

/**
 * Compact on purpose: this is the bulk of the input tokens.
 *
 * WITH `reasoning`, this also carries the numbers that decided the ranking. That is the
 * whole fix for the why line: without them the model is handed a finished list and asked
 * to justify it from a plot blurb, so it writes a plot blurb back. It is the same failure
 * already measured on the picks themselves — with no field to reason from, the model
 * invents values from two lines of summary.
 *
 * `fit` is deliberately NOT named after the axis. The label has to mean the same thing in
 * every prompt, and the rubric explaining it lives in the static system block.
 *
 * A null is OMITTED rather than sent as 0. 13,535 of 15,578 movies carry no effect score
 * at all, and "unlabelled" printed as a zero reads to the model as "measured, and it is
 * nothing" — which would have it writing that a movie is not funny when nobody ever asked.
 */
function describeCandidates(candidates: Candidate[], reasoning: boolean): string {
  return candidates
    .map((c) => {
      const bits = [c.release_year, c.runtime ? `${c.runtime}m` : null, c.rating ? `${c.rating}/100` : null]
        .filter(Boolean)
        .join(', ');
      const numbers = reasoning
        ? [
            c.fx != null ? `fit=${c.fx}` : null,
            c.pace != null ? `pace=${c.pace}` : null,
            c.attention != null ? `attention=${c.attention}` : null,
            c.fame != null ? `known=${c.fame}` : null,
          ].filter(Boolean)
        : [];
      const nums = numbers.length ? ` ${numbers.join(' ')}` : '';
      const overview = c.overview ? ` — ${c.overview.slice(0, OVERVIEW_CHARS)}` : '';
      return `${c.id}|${c.title} (${bits}) [${c.genres.join(' ')}]${nums}${overview}`;
    })
    .join('\n');
}

/**
 * One call returns `count` ranked picks, not 3. The app shows 3 and serves refreshes
 * from the rest, so a whole quiz session costs a single API call.
 */
export async function pickMovies(args: {
  answers: QuizAnswers;
  candidates: Candidate[];
  count?: number;
  client?: Anthropic;
  /** Defaults to MAIN_QUIZ. Only the question lab passes this, to test draft wording. */
  questions?: QuizQuestion[];
  /**
   * Lab only. Puts the candidate list in its own cached block ahead of the answers, so
   * repeated calls over one fixed pool pay ~10% for it. Useless in production, where
   * every user's pool differs and there is nothing to reuse.
   */
  cachePool?: boolean;
}): Promise<PickResult> {
  const count = args.count ?? 9;
  const client = args.client ?? new Anthropic();

  const answerText = `Their answers:\n${describeAnswers(args.answers, args.questions)}`;
  const poolText = `Movies available to them right now:\n${describeCandidates(args.candidates, true)}`;
  const instruction = `Choose the best ${count}, in order.\n\n${FORMAT}`;

  const content: Anthropic.TextBlockParam[] = args.cachePool
    ? [
        { type: 'text', text: poolText, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: `${answerText}\n\n${instruction}` },
      ]
    : [{ type: 'text', text: `${answerText}\n\n${poolText}\n\n${instruction}` }];

  const response = await client.messages.create({
    model: QUIZ_MODEL,
    max_tokens: 4000,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  });

  return finalise(response, args.candidates, count);
}

/** Shared by both quizzes: reject hallucinated ids, backfill, and price the call. */
function finalise(
  response: { content: Anthropic.ContentBlock[]; usage: Anthropic.Usage },
  candidates: Candidate[],
  count: number,
): PickResult {
  const valid = new Map(candidates.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const picks: Pick[] = [];

  const text = response.content
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('');

  // Guard against hallucinated or duplicated ids before anything reaches the user.
  for (const p of parseLines(text)) {
    if (!valid.has(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    picks.push({ id: p.id, why: p.why });
  }

  // Backfill from score order if the model returned fewer than asked, so a refresh
  // always has something to show.
  for (const c of candidates) {
    if (picks.length >= count) break;
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    picks.push({ id: c.id, why: '' });
  }

  const u = response.usage;
  const inputTokens = u.input_tokens;
  const cachedInputTokens = u.cache_read_input_tokens ?? 0;
  // Billed at 1.25x and excluded from input_tokens, so leaving it out understated every call.
  const cacheWriteTokens = u.cache_creation_input_tokens ?? 0;
  const outputTokens = u.output_tokens;
  const rates = PRICING[QUIZ_MODEL] ?? PRICING['claude-haiku-4-5'];
  const costUsd =
    (inputTokens * rates.input +
      cachedInputTokens * rates.cachedInput +
      cacheWriteTokens * rates.cacheWrite +
      outputTokens * rates.output) /
    1_000_000;

  return {
    picks: picks.slice(0, count), model: QUIZ_MODEL,
    inputTokens, cachedInputTokens, cacheWriteTokens, outputTokens, costUsd,
  };
}


/**
 * Flow 2 system prompt. The spec is explicit that matches come from the user's stated
 * reasons for liking the original, not from its genre — so the reasons lead here and
 * the source movie is context, not a template.
 */
const SIMILAR_SYSTEM = `Someone enjoyed a particular movie and wants another one for tonight.

You get that movie, what they say they liked about it, and a shortlist already confirmed to be on their streaming services. Choose the ones that give them what they actually said they enjoyed, best first.

Rules:
- Match on their stated reasons, not on genre. A different kind of movie that delivers the same thing is a better answer than the same genre that doesn't.
- Say in one short sentence how it connects to what they liked. Name the original movie.
- Never mention cinematography, lighting, camera work, directing, editing or plot construction. Say how it feels to watch instead.
- Say "movie", never "film". Not once.
- American spelling throughout: color, favorite, theater, realize, catalog, gray. Never the British form.
- Warm, plain, conversational. Never sound like a movie critic.
- Under 25 words per sentence.
- Only ever use ids from the list you are given.`;

/** Flow 2: suggestions built from why the user liked a movie they have already watched. */
export async function pickSimilar(args: {
  source: { title: string; release_year: number | null; genres: string[]; overview: string | null };
  answers: QuizAnswers;
  candidates: Candidate[];
  count?: number;
  client?: Anthropic;
}): Promise<PickResult> {
  const count = args.count ?? 9;
  const client = args.client ?? new Anthropic();
  const src = args.source;

  const response = await client.messages.create({
    model: QUIZ_MODEL,
    max_tokens: 4000,
    system: [{ type: 'text', text: SIMILAR_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content:
          `They watched and enjoyed:\n${src.title}${src.release_year ? ` (${src.release_year})` : ''} ` +
          `[${src.genres.join(' ')}]${src.overview ? `\n${src.overview.slice(0, 300)}` : ''}\n\n` +
          `What they said about it:\n${describeAnswers(args.answers, MOVIE_QUIZ)}\n\n` +
          `Movies available to them right now:\n${describeCandidates(args.candidates, false)}\n\n` +
          `Choose the best ${count}, in order.\n\n${FORMAT}`,
      },
    ],
  });

  return finalise(response, args.candidates, count);
}
