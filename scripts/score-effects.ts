/**
 * Scores every movie on the eight effect axes behind question 1. One pass, stored,
 * then scored against in SQL — the same shape as enrich-catalog.ts.
 *
 *   npx tsx scripts/score-effects.ts --eval                    # measure, spends ~$0.12
 *   npx tsx scripts/score-effects.ts --out=fx.json --limit=2000 # dry slice to a file, no DB write
 *   npx tsx scripts/score-effects.ts --import=fx.json          # load a --out file into the DB, free
 *   npx tsx scripts/score-effects.ts --ids=a,b,c               # score exactly these, for the sync
 *   npx tsx scripts/score-effects.ts --axis=love               # fill ONE new axis, leaving the rest
 *   npx tsx scripts/score-effects.ts --max-batches=2           # try it, ~$0.02
 *   npx tsx scripts/score-effects.ts                           # the lot, ~$14.60
 *   npx tsx scripts/score-effects.ts --model=claude-haiku-4-5  # cheaper, AUC 0.900 -> 0.817
 *
 * Resumable: only rows with fx_at null are fetched. Capped: --max-batches is honoured,
 * because every run costs money.
 *
 * --eval re-scores the 83 researched verdicts in lib/tearjerker-verdicts.ts and reports
 * AUC and precision@k for the `cry` axis. Run it after ANY change to the rubric in
 * lib/effects.ts. A change that does not move AUC is not an improvement, and the rubric's
 * NOT clauses are the part most likely to regress if reworded.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import { logCatalogSpend } from './lib/ai-usage';
import { AXIS_DESCRIPTIONS, EFFECTS_SYSTEM, EFFECT_AXES } from './lib/effects';
import { TEARJERKER_VERDICTS } from './lib/tearjerker-verdicts';
import { parseArgs } from './lib/config';
import { db } from './lib/db';

/**
 * Every scoreBatch call adds to this, and the run records it ONCE when it finishes.
 *
 * One ai_usage row per batch would bury a nightly sync's handful of movies under dozens
 * of rows, and the question that table answers is "what did this cost", not "how was it
 * chunked". Accumulating here rather than in each caller means every code path that
 * scores anything is covered without five separate call sites agreeing to remember.
 */
const RUN_SPEND = { input: 0, cached: 0, output: 0, cost: 0 };

/** Set once main() has resolved --model, so the recorded row names what actually ran. */
let RUN_MODEL = 'claude-sonnet-5';

const RATES: Record<string, { input: number; output: number }> = {
  'claude-haiku-4-5': { input: 1, output: 5 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-opus-5': { input: 5, output: 25 },
};

const pct = (d: string) => z.number().int().min(0).max(100).describe(d);
const Schema = z.object({
  movies: z.array(
    z.object({
      id: z.string().describe('The exact id from the list'),
      familiarity: z
        .enum(['none', 'premise', 'reception'])
        .describe('none = never heard of it. premise = know what it is about. reception = know how audiences reacted.'),
      ...Object.fromEntries(EFFECT_AXES.map((a) => [a, pct(AXIS_DESCRIPTIONS[a])])),
    } as any),
  ),
});

type Row = { id: string; title: string; release_year: number | null; overview: string | null; genres: string[] };

async function scoreBatch(rows: Row[], client: Anthropic, model: string) {
  const list = rows
    .map((r) => `${r.id} | ${r.title} (${r.release_year ?? '?'}) | ${r.genres.join(', ')} | ${(r.overview ?? '').slice(0, 200)}`)
    .join('\n');

  const res = await client.messages.parse({
    model,
    max_tokens: 16000,
    system: [{ type: 'text', text: EFFECTS_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Score these ${rows.length} movies on all eight axes:\n\n${list}` }],
    output_config: { format: zodOutputFormat(Schema), ...(model.includes('haiku') ? {} : { effort: 'low' as const }) },
    ...(model.includes('haiku') ? {} : { thinking: { type: 'adaptive' as const } }),
  });

  const u = res.usage;
  const rate = RATES[model] ?? RATES['claude-sonnet-5'];
  const cost =
    (u.input_tokens * rate.input +
      (u.cache_read_input_tokens ?? 0) * rate.input * 0.1 +
      (u.cache_creation_input_tokens ?? 0) * rate.input * 1.25 +
      u.output_tokens * rate.output) / 1e6;

  RUN_SPEND.input += u.input_tokens;
  RUN_SPEND.cached += u.cache_read_input_tokens ?? 0;
  RUN_SPEND.output += u.output_tokens;
  RUN_SPEND.cost += cost;

  const valid = new Set(rows.map((r) => r.id));
  return { scores: (res.parsed_output?.movies ?? []).filter((m: any) => valid.has(m.id)) as any[], cost };
}

/** Fetches a slice of movies with their genres, paginating past PostgREST's 1000 cap. */
async function fetchRows(filter: (q: any) => any, limit: number): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; out.length < limit; from += 1000) {
    const take = Math.min(1000, limit - out.length);
    const { data, error } = await filter(
      db.from('movie').select('id, title, release_year, overview, movie_genre(genre_id)'),
    ).range(from, from + take - 1);
    if (error) throw new Error(`fetching movies: ${error.message}`);
    const batch = (data ?? []) as any[];
    out.push(...batch.map((r) => ({ ...r, genres: (r.movie_genre ?? []).map((g: any) => g.genre_id).sort() })));
    if (batch.length < take) break;
  }
  return out;
}

/** Area under ROC — 0.5 is a coin flip, 1.0 a perfect ordering. */
function auc(items: { score: number; label: boolean }[]): number {
  const pos = items.filter((i) => i.label);
  const neg = items.filter((i) => !i.label);
  let s = 0;
  for (const p of pos) for (const n of neg) s += p.score > n.score ? 1 : p.score === n.score ? 0.5 : 0;
  return s / (pos.length * neg.length);
}

async function evaluate(client: Anthropic, model: string, batchSize: number) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const all = await fetchRows((q: any) => q, 20000);
  const byKey = new Map(all.map((r) => [`${norm(r.title)}|${r.release_year}`, r]));

  const pairs = TEARJERKER_VERDICTS.filter((v) => v.verdict !== 'INSUFFICIENT')
    .map((v) => ({ v, row: byKey.get(`${norm(v.title)}|${v.year}`) }))
    .filter((p): p is { v: (typeof TEARJERKER_VERDICTS)[number]; row: Row } => Boolean(p.row));

  console.log(`  gold set: ${pairs.length} researched verdicts matched to catalog rows`);
  const chunks: Row[][] = [];
  for (let i = 0; i < pairs.length; i += batchSize) chunks.push(pairs.slice(i, i + batchSize).map((p) => p.row));
  const results = await Promise.all(chunks.map((c) => scoreBatch(c, client, model)));

  const cost = results.reduce((s, r) => s + r.cost, 0);
  const byId = new Map(results.flatMap((r) => r.scores).map((s) => [s.id, s]));
  const items = pairs
    .filter((p) => byId.has(p.row.id))
    .map((p) => ({ score: byId.get(p.row.id)!.cry as number, label: p.v.verdict === 'YES', title: p.v.title }));

  const ranked = [...items].sort((a, b) => b.score - a.score);
  const pAt = (k: number) => ranked.slice(0, k).filter((i) => i.label).length / k;
  console.log(`\n  model ${model}   cost $${cost.toFixed(4)}`);
  console.log(`  cry axis   AUC ${auc(items).toFixed(3)}   p@10 ${(pAt(10) * 100).toFixed(0)}%  ` +
              `p@20 ${(pAt(20) * 100).toFixed(0)}%  p@30 ${(pAt(30) * 100).toFixed(0)}%   ` +
              `(base ${((items.filter((i) => i.label).length / items.length) * 100).toFixed(0)}%)`);
  console.log(`\n  Reference, same set: genre weights 0.492 · rating 0.706 · tv tropes 0.606`);
  console.log(`                       haiku-4-5 0.817 · sonnet-5 0.900 · opus-5 0.913\n`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const model = String(args.model ?? process.env.EFFECTS_MODEL ?? 'claude-sonnet-5');
  RUN_MODEL = model;
  const batchSize = Number(args['batch-size'] ?? 10);
  const maxBatches = args['max-batches'] ? Number(args['max-batches']) : Infinity;
  const concurrency = Number(args.concurrency ?? 8);
  const dryRun = Boolean(args['dry-run']);
  const client = new Anthropic();

  if (args.eval) return evaluate(client, model, batchSize);

  // --axis fills a SINGLE column on movies that are already scored on the others. Adding a
  // ninth answer must not re-roll the eight Adam already judged in the workbench: the model
  // is not deterministic, so a full re-score would quietly move every existing number and
  // invalidate those judgements.
  if (args.axis) {
    const axis = String(args.axis) as (typeof EFFECT_AXES)[number];
    if (!EFFECT_AXES.includes(axis)) throw new Error(`unknown axis "${axis}"`);
    const col = `fx_${axis}`;
    const rows: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from('movie').select('id, title, release_year, overview, movie_genre(genre_id)')
        .not('fx_at', 'is', null).is(col, null)
        .order('rating', { ascending: false, nullsFirst: false })
        .range(from, from + 999);
      if (error) throw new Error(`fetching for ${axis}: ${error.message}`);
      const batch = (data ?? []) as any[];
      rows.push(...batch.map((r) => ({ ...r, genres: (r.movie_genre ?? []).map((g: any) => g.genre_id).sort() })));
      if (batch.length < 1000) break;
    }
    console.log(`  ${rows.length} already-scored movies missing ${col}, model ${model}\n`);
    if (rows.length === 0) return;

    const One = z.object({ movies: z.array(z.object({
      id: z.string().describe('The exact id from the list'),
      [axis]: pct(AXIS_DESCRIPTIONS[axis]),
    } as any)) });

    const chunks: Row[][] = [];
    for (let i = 0; i < rows.length; i += batchSize) chunks.push(rows.slice(i, i + batchSize));
    // --max-batches is honoured here too. Every run costs money, and a capped run is the
    // only safe way to try a new axis before committing to the whole set.
    const capped = Number.isFinite(maxBatches) ? chunks.slice(0, maxBatches) : chunks;
    let spent = 0, done = 0;
    for (let i = 0; i < capped.length; i += concurrency) {
      const got = await Promise.all(capped.slice(i, i + concurrency).map(async (c) => {
        const list = c.map((r) => `${r.id} | ${r.title} (${r.release_year ?? '?'}) | ${r.genres.join(', ')} | ${(r.overview ?? '').slice(0, 200)}`).join('\n');
        for (let a = 0; a < 3; a++) {
          try {
            const res = await client.messages.parse({
              model, max_tokens: 8000,
              system: [{ type: 'text', text: EFFECTS_SYSTEM, cache_control: { type: 'ephemeral' } }],
              messages: [{ role: 'user', content: `Score these ${c.length} movies on the "${axis}" axis ONLY:\n\n${list}` }],
              output_config: { format: zodOutputFormat(One), ...(model.includes('haiku') ? {} : { effort: 'low' as const }) },
              ...(model.includes('haiku') ? {} : { thinking: { type: 'adaptive' as const } }),
            });
            const u = res.usage, rate = RATES[model] ?? RATES['claude-sonnet-5'];
            spent += (u.input_tokens * rate.input + (u.cache_read_input_tokens ?? 0) * rate.input * 0.1 +
              (u.cache_creation_input_tokens ?? 0) * rate.input * 1.25 + u.output_tokens * rate.output) / 1e6;
            return (res.parsed_output?.movies ?? []) as any[];
          } catch (e: any) {
            if (a === 2) { console.error(`\n  chunk failed, skipped: ${e.message}`); return []; }
            await new Promise((r) => setTimeout(r, 2000 * (a + 1)));
          }
        }
        return [];
      }));
      const flat = got.flat();
      if (!dryRun && flat.length) {
        // Only the one column is written, by id. Nothing else on the row is touched.
        for (const r of flat) {
          const { error } = await db.from('movie').update({ [col]: r[axis] }).eq('id', r.id);
          if (error) throw new Error(`writing ${col}: ${error.message}`);
        }
      }
      done += flat.length;
      process.stdout.write(`\r  ${done}/${capped.length * batchSize}   $${spent.toFixed(4)}   `);
    }
    console.log(`\n\n  ${col} filled on ${done} movies, cost $${spent.toFixed(4)}`);
    return;
  }

  // --import loads a file produced by --out. Free: no model calls. Separate from --out so
  // a slice can be scored once, inspected, and only then written to the database.
  if (args.import) {
    const rows = JSON.parse(require('fs').readFileSync(String(args.import), 'utf8')) as any[];
    const stamp = new Date().toISOString();
    let written = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const payload = rows.slice(i, i + 500).map((r) => ({
        id: r.id, title: r.title, fx_at: stamp, fx_confidence: r.familiarity ?? null,
        ...Object.fromEntries(EFFECT_AXES.map((a) => [`fx_${a}`, r[a] ?? null])),
      }));
      const { error } = await db.from('movie').upsert(payload, { onConflict: 'id' });
      if (error) throw new Error(`importing: ${error.message}`);
      written += payload.length;
      process.stdout.write(`\r  imported ${written}/${rows.length}   `);
    }
    console.log(`\n  done — ${written} movies now carry effect scores`);
    return;
  }

  // --ids scores exactly the movies named, skipping any that already have scores. This is
  // the hook the nightly sync needs: ordering the unscored pool by rating would score the
  // backlog instead of the arrivals, and a low-rated new movie would never be reached.
  if (args.ids) {
    const wanted = String(args.ids).split(',').map((s) => s.trim()).filter(Boolean);
    const rows: Row[] = [];
    for (let i = 0; i < wanted.length; i += 200) {
      const { data, error } = await db
        .from('movie').select('id, title, release_year, overview, movie_genre(genre_id)')
        .in('id', wanted.slice(i, i + 200)).is('fx_at', null);
      if (error) throw new Error(`fetching by id: ${error.message}`);
      rows.push(...(data ?? []).map((r: any) => ({ ...r, genres: (r.movie_genre ?? []).map((g: any) => g.genre_id).sort() })));
    }
    console.log(`  ${wanted.length} ids given, ${rows.length} still unscored`);
    if (rows.length === 0) return;
    const chunks: Row[][] = [];
    for (let i = 0; i < rows.length; i += batchSize) chunks.push(rows.slice(i, i + batchSize));
    let spent = 0;
    const stamp = new Date().toISOString();
    for (let i = 0; i < chunks.length; i += concurrency) {
      const got = await Promise.all(chunks.slice(i, i + concurrency).map((c) => scoreBatch(c, client, model)));
      for (let k = 0; k < got.length; k++) {
        spent += got[k].cost;
        const byId = new Map(got[k].scores.map((s: any) => [s.id, s]));
        if (dryRun) continue;
        const payload = chunks[i + k].map((r) => {
          const s: any = byId.get(r.id);
          return { id: r.id, title: r.title, fx_at: stamp, fx_confidence: s?.familiarity ?? null,
            ...Object.fromEntries(EFFECT_AXES.map((a) => [`fx_${a}`, s?.[a] ?? null])) };
        });
        const { error } = await db.from('movie').upsert(payload, { onConflict: 'id' });
        if (error) throw new Error(`writing scores: ${error.message}`);
      }
    }
    console.log(`  scored ${rows.length} movies, cost $${spent.toFixed(4)}`);
    return;
  }

  // --out scores the top N by rating straight to a JSON file and never touches the
  // database. That is what makes a bounded trial possible before the migration is
  // applied and before committing to a full-catalog spend.
  if (args.out) {
    const limit = Number(args.limit ?? 2000);
    const rows = await fetchRows((q: any) => q.order('rating', { ascending: false, nullsFirst: false }), limit);
    console.log(`  ${rows.length} movies (top by rating), model ${model}`);
    console.log(`  estimated $${(rows.length * (model.includes('haiku') ? 0.00049 : 0.00094)).toFixed(2)}\n`);
    const chunks: Row[][] = [];
    for (let i = 0; i < rows.length; i += batchSize) chunks.push(rows.slice(i, i + batchSize));
    let spent = 0;
    const scores: any[] = [];
    for (let i = 0; i < chunks.length; i += concurrency) {
      const got = await Promise.all(chunks.slice(i, i + concurrency).map(async (c) => {
        for (let a = 0; a < 3; a++) {
          try { return await scoreBatch(c, client, model); }
          catch (e: any) {
            if (a === 2) { console.error(`\n  chunk failed, skipped: ${e.message}`); return { scores: [], cost: 0 }; }
            await new Promise((r) => setTimeout(r, 2000 * (a + 1)));
          }
        }
        return { scores: [], cost: 0 };
      }));
      for (const g of got) { spent += g.cost; scores.push(...g.scores); }
      process.stdout.write(`\r  ${scores.length}/${rows.length}   $${spent.toFixed(3)}   `);
    }
    const meta = new Map(rows.map((r) => [r.id, r]));
    const out = scores.filter((s: any) => meta.has(s.id)).map((s: any) => ({ ...s, ...meta.get(s.id) }));
    require('fs').writeFileSync(String(args.out), JSON.stringify(out));
    console.log(`\n\n  wrote ${out.length} scored movies to ${args.out}   cost $${spent.toFixed(4)}`);
    return;
  }

  const { count: total } = await db.from('movie').select('*', { count: 'exact', head: true });
  const { count: todo } = await db.from('movie').select('*', { count: 'exact', head: true }).is('fx_at', null);
  console.log(`  catalog ${total} movies, ${todo} unscored`);
  console.log(`  model ${model}, batches of ${batchSize}, ${concurrency} at a time${dryRun ? '  [DRY RUN]' : ''}`);
  console.log(`  estimated ${model.includes('haiku') ? '$0.00049' : '$0.00094'}/movie -> about $${((todo ?? 0) * (model.includes('haiku') ? 0.00049 : 0.00094)).toFixed(2)} for the rest\n`);

  let batches = 0, scored = 0, spent = 0;
  const t0 = Date.now();

  while (batches < maxBatches) {
    const take = Math.min(concurrency, maxBatches - batches);
    // Best-rated first, like enrich-catalog: a run stopped halfway still leaves the
    // movies that actually reach a user done.
    const rows = await fetchRows(
      (q: any) => q.is('fx_at', null).order('rating', { ascending: false, nullsFirst: false }),
      batchSize * take,
    );
    if (rows.length === 0) break;

    const chunks: Row[][] = [];
    for (let i = 0; i < rows.length; i += batchSize) chunks.push(rows.slice(i, i + batchSize));
    const results = await Promise.all(chunks.map((c) => scoreBatch(c, client, model)));

    for (let i = 0; i < chunks.length; i++) {
      spent += results[i].cost;
      batches++;
      const byId = new Map(results[i].scores.map((s: any) => [s.id, s]));
      const stamp = new Date().toISOString();

      if (!dryRun) {
        // Every attempted row is stamped, so a rerun cannot loop on movies the model
        // declined to return. Missing rows keep null axes and score neutrally.
        const payload = chunks[i].map((r) => {
          const s: any = byId.get(r.id);
          return {
            id: r.id, title: r.title, fx_at: stamp, fx_confidence: s?.familiarity ?? null,
            ...Object.fromEntries(EFFECT_AXES.map((a) => [`fx_${a}`, s?.[a] ?? null])),
          };
        });
        const { error } = await db.from('movie').upsert(payload, { onConflict: 'id' });
        if (error) throw new Error(`writing batch: ${error.message}`);
      }
      scored += results[i].scores.length;
      process.stdout.write(`\r  ${scored}/${todo} scored   $${spent.toFixed(4)}   `);
    }
  }

  console.log(`\n\n  ${batches} batches in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  console.log(`  scored ${scored}   cost $${spent.toFixed(4)}`);
}

/** Recorded on failure too: a run that died halfway still spent what it spent. */
async function recordSpend() {
  await logCatalogSpend({
    purpose: 'effects',
    model: RUN_MODEL,
    inputTokens: RUN_SPEND.input,
    cachedInputTokens: RUN_SPEND.cached,
    outputTokens: RUN_SPEND.output,
    costUsd: RUN_SPEND.cost,
  });
}

main()
  .then(recordSpend)
  .catch(async (e) => {
    await recordSpend();
    console.error(`\nscore-effects failed: ${e.message}\n`);
    process.exit(1);
  });
