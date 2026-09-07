/**
 * Labels the catalog on the three axes the streaming data does not carry:
 * pace, attention and fame. One pass, stored, then scored against in SQL.
 *
 *   npx tsx scripts/enrich-catalog.ts --max-batches=2          # try it, ~$0.02
 *   npx tsx scripts/enrich-catalog.ts                          # the lot, ~$2.66
 *   npx tsx scripts/enrich-catalog.ts --dry-run --max-batches=1
 *
 * Resumable: only rows with enriched_at null are fetched, so a stopped run picks up
 * where it left off. Capped: --max-batches is honoured like the catalog scripts, because
 * every run costs money.
 *
 * The scale is Adam's, defined by the anchors in lib/anchors.ts. Those anchors go in the
 * cached system prompt of every batch, which is what stops the model drifting between
 * batches or bunching everything on 3 — both measured failures before anchoring.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import { ANCHORS, AXES, anchorLines } from './lib/anchors';
import { parseArgs } from './lib/config';
import { db } from './lib/db';

const MODEL = process.env.ENRICH_MODEL ?? 'claude-haiku-4-5';
const RATES = { input: 1.0, cachedInput: 0.1, cacheWrite: 1.25, output: 5.0 };

const Schema = z.object({
  movies: z.array(
    z.object({
      id: z.string().describe('The exact id from the list'),
      fame: z.number().int().min(1).max(5).describe('Always answer. Never having heard of it IS the answer: 1.'),
      pace: z.number().int().min(1).max(5).nullable().describe('null if you do not know the movie'),
      attention: z.number().int().min(1).max(5).nullable().describe('null if you do not know the movie'),
    }),
  ),
});

const SYSTEM =
  `You label movies on three axes for a recommendation system.\n\n${AXES}\n\n` +
  `These reference points are correct by definition. Match their calibration exactly. ` +
  `Where a reference gives only one axis, that is the only axis it fixes.\n\n${anchorLines(ANCHORS)}\n\n` +
  `Use the full 1-5 range, including 1 and 5. Judge how a movie feels to watch, never how it was made.\n\n` +
  `Return one entry for EVERY movie, using the exact id given.\n` +
  `If you do not actually know a movie, send pace and attention as null rather than guessing — ` +
  `a missing label scores neutrally, a wrong one does not.\n` +
  `Always answer fame regardless. A movie you have never heard of is a 1; that is what fame means.`;

type Row = { id: string; title: string; release_year: number | null; runtime: number | null; genres?: string[] };

/** Adam's own labels are ground truth and overwrite whatever the model would say. */
async function seedAnchors(): Promise<number> {
  let n = 0;
  for (const a of ANCHORS) {
    const patch: Record<string, unknown> = { enriched_at: new Date().toISOString() };
    if (a.pace !== undefined) patch.pace = a.pace;
    if (a.attention !== undefined) patch.attention = a.attention;
    if (a.fame !== undefined) patch.fame = a.fame;
    const { error, count } = await db
      .from('movie')
      .update(patch, { count: 'exact' })
      .eq('title', a.title)
      .eq('release_year', a.year);
    if (error) throw new Error(`seeding ${a.title}: ${error.message}`);
    n += count ?? 0;
  }
  return n;
}

async function labelBatch(rows: Row[], client: Anthropic) {
  const list = rows
    .map((r) => `${r.id}|${r.title} (${r.release_year ?? '?'}${r.runtime ? `, ${r.runtime}m` : ''})`)
    .join('\n');

  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Label these ${rows.length} movies:\n\n${list}` }],
    output_config: { format: zodOutputFormat(Schema) },
  });

  const u = res.usage;
  const cost =
    (u.input_tokens * RATES.input +
      (u.cache_read_input_tokens ?? 0) * RATES.cachedInput +
      (u.cache_creation_input_tokens ?? 0) * RATES.cacheWrite +
      u.output_tokens * RATES.output) /
    1e6;

  const valid = new Set(rows.map((r) => r.id));
  const labels = (res.parsed_output?.movies ?? []).filter((m) => valid.has(m.id));
  const known = labels.filter((m) => m.pace !== null && m.attention !== null).length;
  return { labels, known, cost };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const batchSize = Number(args['batch-size'] ?? 50);
  const maxBatches = args['max-batches'] ? Number(args['max-batches']) : Infinity;
  const concurrency = Number(args.concurrency ?? 4);
  const dryRun = Boolean(args['dry-run']);

  const client = new Anthropic();
  const { count: total } = await db.from('movie').select('*', { count: 'exact', head: true });

  const { count: todo } = await db
    .from('movie').select('*', { count: 'exact', head: true }).is('enriched_at', null);

  console.log(`  catalog ${total} movies, ${todo} unlabelled`);
  console.log(`  model ${MODEL}, batches of ${batchSize}, ${concurrency} at a time${dryRun ? '  [DRY RUN]' : ''}\n`);

  let batches = 0, labelled = 0, skipped = 0, spent = 0;
  const t0 = Date.now();

  while (batches < maxBatches) {
    const take = Math.min(concurrency, maxBatches - batches);
    const { data, error } = await db
      .from('movie')
      .select('id, title, release_year, runtime')
      .is('enriched_at', null)
      // Best-rated first. suggest_candidates ranks on quality, so this labels the movies
      // that actually reach a user before the long tail that never surfaces — and a run
      // stopped halfway still leaves the ones that matter done.
      .order('rating', { ascending: false, nullsFirst: false })
      .limit(batchSize * take);
    if (error) throw new Error(`fetching batch: ${error.message}`);
    const rows = (data ?? []) as Row[];
    if (rows.length === 0) break;

    const chunks: Row[][] = [];
    for (let i = 0; i < rows.length; i += batchSize) chunks.push(rows.slice(i, i + batchSize));

    const results = await Promise.all(chunks.map((c) => labelBatch(c, client)));

    for (let i = 0; i < chunks.length; i++) {
      const { labels, known, cost } = results[i];
      spent += cost;
      batches++;
      const stamp = new Date().toISOString();
      const byId = new Map(labels.map((l) => [l.id, l]));

      if (!dryRun) {
        // Mark every attempted row so a rerun cannot loop on movies the model declines.
        // Rows it declined keep null axes and score neutrally, which is the point.
        const payload = chunks[i].map((r) => {
          const l = byId.get(r.id);
          return {
            id: r.id, title: r.title, enriched_at: stamp,
            pace: l?.pace ?? null, attention: l?.attention ?? null, fame: l?.fame ?? null,
          };
        });
        const { error: uErr } = await db.from('movie').upsert(payload, { onConflict: 'id' });
        if (uErr) throw new Error(`writing batch: ${uErr.message}`);
      }

      labelled += known;
      skipped += chunks[i].length - known;
      const done = labelled + skipped;
      process.stdout.write(
        `\r  ${done}/${todo}  labelled ${labelled}  declined ${skipped}  $${spent.toFixed(4)}   `,
      );
    }
  }

  // Last, so the model has already filled the axes Adam did not rate. His values win.
  if (!dryRun) {
    const seeded = await seedAnchors();
    console.log(`\n\n  seeded ${seeded} anchor rows with Adam's own labels (his values overwrite)`);
  }

  const mins = (Date.now() - t0) / 60000;
  console.log(`\n  ${batches} batches in ${mins.toFixed(1)} min`);
  console.log(`  labelled  ${labelled}   (all three axes)`);
  console.log(`  fame only ${skipped}   (movie not known; pace and attention left null)`);
  console.log(`  cost      $${spent.toFixed(4)}`);
  if (batches && labelled) {
    const remaining = (todo ?? 0) - labelled - skipped;
    if (remaining > 0) console.log(`  remaining ${remaining}  -> about $${((spent / (labelled + skipped)) * remaining).toFixed(2)} more\n`);
    else console.log('');
  }
}

main().catch((e) => { console.error(`\nenrich failed: ${e.message}\n`); process.exit(1); });
