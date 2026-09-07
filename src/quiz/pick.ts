import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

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

const ResponseSchema = z.object({
  picks: z
    .array(
      z.object({
        id: z.string().describe('The exact id of a movie from the provided list'),
        why: z.string().describe('One short sentence, under 25 words, on why it fits their answers'),
      }),
    )
    .describe('Best fit first'),
});

/**
 * Static, so it caches. Nothing user-specific may appear here or the cache breaks
 * on every request.
 */
const SYSTEM = `You help someone choose a movie for tonight.

You get their quiz answers and a shortlist of movies already confirmed to be on their streaming services. Choose the ones that fit best, in order, best first, and say why in one short sentence each.

Rules:
- Refer to what they actually told you. No generic praise.
- Never mention cinematography, lighting, camera work, directing, editing or plot construction. Say how it feels to watch instead.
- Say "movie", never "film". Not once.
- Warm, plain, conversational. Never sound like a movie critic.
- Under 25 words per sentence.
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

/** Compact on purpose: this is the bulk of the input tokens. */
function describeCandidates(candidates: Candidate[]): string {
  return candidates
    .map((c) => {
      const bits = [c.release_year, c.runtime ? `${c.runtime}m` : null, c.rating ? `${c.rating}/100` : null]
        .filter(Boolean)
        .join(', ');
      const overview = c.overview ? ` — ${c.overview.slice(0, 120)}` : '';
      return `${c.id}|${c.title} (${bits}) [${c.genres.join(' ')}]${overview}`;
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
  const poolText = `Movies available to them right now:\n${describeCandidates(args.candidates)}`;
  const instruction = `Choose the best ${count}, in order.`;

  const content: Anthropic.TextBlockParam[] = args.cachePool
    ? [
        { type: 'text', text: poolText, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: `${answerText}\n\n${instruction}` },
      ]
    : [{ type: 'text', text: `${answerText}\n\n${poolText}\n\n${instruction}` }];

  const response = await client.messages.parse({
    model: QUIZ_MODEL,
    max_tokens: 4000,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
    output_config: { format: zodOutputFormat(ResponseSchema) },
  });

  return finalise(response, args.candidates, count);
}

/** Shared by both quizzes: reject hallucinated ids, backfill, and price the call. */
function finalise(
  response: { parsed_output: { picks: { id: string; why: string }[] } | null; usage: Anthropic.Usage },
  candidates: Candidate[],
  count: number,
): PickResult {
  const valid = new Map(candidates.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const picks: Pick[] = [];

  // Guard against hallucinated or duplicated ids before anything reaches the user.
  for (const p of response.parsed_output?.picks ?? []) {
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

  const response = await client.messages.parse({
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
          `Movies available to them right now:\n${describeCandidates(args.candidates)}\n\n` +
          `Choose the best ${count}, in order.`,
      },
    ],
    output_config: { format: zodOutputFormat(ResponseSchema) },
  });

  return finalise(response, args.candidates, count);
}
