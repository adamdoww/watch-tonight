import { db } from './db';

/**
 * Records what a catalog job spent, in the same table the quiz writes to.
 *
 * WHY IT LIVES HERE. Three scripts spend money on the catalog — enrichment, effect scores
 * and synopses — and the nightly sync runs all three. Three copies of this insert would
 * drift the first time one of them was touched.
 *
 * `user_id` and `quiz_session_id` are left null, which is what marks a row as catalog work
 * rather than a quiz. Both columns are `on delete set null`, so purging accounts strips
 * attribution without ever losing the spend record — that behaviour is asserted by
 * `npm run verify:delete` and must not change.
 *
 * ⚠ IT NEVER THROWS. A failed bookkeeping insert must not fail the job that did the real
 * work, and certainly must not fail a nightly sync — losing one cost row is a smaller
 * problem than a catalog that stopped updating. It warns instead.
 */
export async function logCatalogSpend(entry: {
  purpose: 'enrich' | 'effects' | 'synopses';
  model: string;
  inputTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  costUsd: number;
}): Promise<void> {
  if (entry.costUsd <= 0) return;
  const { error } = await db.from('ai_usage').insert({
    user_id: null,
    quiz_session_id: null,
    purpose: entry.purpose,
    model: entry.model,
    input_tokens: Math.round(entry.inputTokens),
    cached_input_tokens: Math.round(entry.cachedInputTokens ?? 0),
    output_tokens: Math.round(entry.outputTokens),
    cost_usd: Number(entry.costUsd.toFixed(6)),
  });
  if (error) console.warn(`  (could not record $${entry.costUsd.toFixed(4)} of spend: ${error.message})`);
}
