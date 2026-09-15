/**
 * Real synopses for movies whose Movie of the Night overview says nothing.
 *
 *   npm run catalog:synopses -- --out=syn.json      # generate to a FILE, no DB write
 *   npm run catalog:synopses -- --import=syn.json   # load that file. free, no model calls
 *   npm run catalog:synopses -- --limit=20 --out=…  # a slice, for looking at
 *
 * WHY THIS EXISTS. Measured 2026-09-09 across the 2,000 effect-scored movies — the only
 * ones that can reach a shortlist — 56 have NO overview at all and 190 more are under 80
 * characters. Adam's example: "Mathematician John Forbes Nash Jr. has paranoid
 * schizophrenia." is the entire description of A Beautiful Mind.
 *
 * WHY WIKIPEDIA AND NOT SOMETHING EASIER. TMDB is $149/mo for commercial use. OMDb states
 * on its own site that its content is CC BY-NC — non-commercial — which is the same wall
 * that ruled out TV Tropes. Wikipedia is CC BY-SA: commercial use is fine WITH ATTRIBUTION,
 * which the app owes anyway. Coverage was measured before any of this was written: 98.3% of
 * the pool have an English article and 98% of those have a plot section — 96% end to end.
 *
 * WHY A MODEL IS INVOLVED AT ALL. A Wikipedia plot section is ~3,700 characters and gives
 * away the ending; the article's LEAD is production credits ("a 2001 American biographical
 * drama film directed by...") which breaks architecture rules 7 and 8. Neither is usable
 * raw. The model only COMPRESSES text put in front of it — it is never asked to recall a
 * movie, which is what makes this safe where "write a synopsis" would not be.
 *
 * ⚠ IT WRITES `movie.synopsis`, NEVER `movie.overview`. The catalog mapper sends `overview`
 * on every populate, so anything written there is silently reverted by the next sync — the
 * same trap the fx_* columns were designed around. The app reads `synopsis ?? overview`.
 */
import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import * as fs from 'fs';

import { logCatalogSpend } from './lib/ai-usage';
import { db } from './lib/db';

const UA = 'WatchTonight/1.0 (https://watchtonightapp.com; support@watchtonightapp.com)';

/** Under this many characters, Movie of the Night has told the user nothing worth reading. */
const THIN = Number(arg('threshold') ?? 80);
/** Long enough for two real sentences; short enough that a runaway is caught, not stored. */
const MAX_CHARS = 480;
const MODEL = arg('model') ?? 'claude-haiku-4-5';

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.split('=').slice(1).join('=');
}

const SYSTEM = `You write the short "what is this about" blurb a streaming app shows under a movie's title.

You are given the plot section of an encyclopedia article. Compress it into the SETUP.

Aim for what a streaming service writes on its own detail page: enough of the premise that
someone can tell whether they want to watch this tonight. Be concrete and specific. Do not
be vague or coy — a blurb that says nothing is the failure this is fixing.

NAMES. A character may be named only when the name arrives together with who they are —
"Army Captain Willard is sent upriver", "a gambling-addicted jeweler named Howard". The
role carries the name. Never drop a bare name on a reader who has not met the person:
"Willard must confront the colonel" is WRONG. Where a name adds nothing, use the role alone.
Once someone has been introduced properly, later mentions may use either.

DO NOT GIVE AWAY THE ENDING. The setup is fair game, including what goes wrong early on.
What is off limits is how it resolves, any late reveal or twist, and anything from the
final act.

Also:
- Two sentences.
- Present tense.
- Never mention the director, writer, cast, studio, awards or how it was made.
- Never use the word "film". Do not refer to "the movie" or "this story" — describe what happens.
- No critical praise. Not a review.
- Plain words, no all-caps, and do not open with the title.
- American spelling throughout: color, favorite, theater, realize, catalog, gray. Never the British form.
Return the blurb only.`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** imdb_id -> English Wikipedia article title, via Wikidata P345. Free, no quota. */
async function enwikiTitles(imdbIds: string[]): Promise<Map<string, string>> {
  const q = `SELECT ?imdb ?article WHERE {
    ?item wdt:P345 ?imdb . VALUES ?imdb { ${imdbIds.map((i) => `"${i}"`).join(' ')} }
    ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(
      'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q),
      { headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json' } },
    );
    if (r.ok) {
      const j = (await r.json()) as { results: { bindings: { imdb: { value: string }; article: { value: string } }[] } };
      const out = new Map<string, string>();
      for (const b of j.results.bindings) {
        out.set(b.imdb.value, decodeURIComponent(b.article.value.split('/wiki/')[1]).replace(/_/g, ' '));
      }
      return out;
    }
    await sleep(2000 * (attempt + 1));
  }
  throw new Error('Wikidata refused three times — stopping rather than half-finishing.');
}

/** The article's Plot section as plain text, or '' when it has none (documentaries). */
async function plotSection(title: string): Promise<string> {
  const r = await fetch(
    'https://en.wikipedia.org/w/api.php?action=parse&format=json&prop=wikitext&page=' +
      encodeURIComponent(title),
    { headers: { 'User-Agent': UA } },
  );
  if (!r.ok) return '';
  const j = (await r.json()) as { parse?: { wikitext?: { '*'?: string } } };
  const wt = j?.parse?.wikitext?.['*'] ?? '';
  const m = wt.match(/==\s*(Plot|Synopsis|Premise|Plot summary|Story)[^=]*==\s*([\s\S]*?)(?=\n==[^=])/i);
  if (!m) return '';
  return m[2]
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/'''?/g, '')
    .replace(/<ref[\s\S]*?<\/ref>|<ref[^>]*\/>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * The deterministic half, and the reason this is trustworthy rather than "usually fine".
 *
 * Five prompt revisions moved the bare-name rate down but never to zero — which is the same
 * ceiling the why line hit, recorded in CLAUDE.md. So the prompt is no longer the last line
 * of defence: anything that fails here is regenerated once and then ABANDONED, leaving the
 * movie with the overview it already had. Nothing ever gets worse than today.
 */
function reject(text: string): string | null {
  if (!text) return 'empty';
  if (!/[.!?]$/.test(text)) return 'truncated mid-sentence';
  if (text.length > MAX_CHARS) return `too long (${text.length})`;
  if (/\b[A-Z]{3,}\b/.test(text.replace(/\b(II|III|IV|VI|VII|VIII|IX|XI|BBC|FBI|CIA|NASA|WWII)\b/g, '')))
    return 'all-caps word';
  if (/\bfilm\b/i.test(text)) return 'says "film"';
  if (/\b(directed|screenplay|starring|Oscar|Academy Award|acclaimed|masterpiece)\b/i.test(text))
    return 'production or review language';
  // "a original Ghostbuster", "a albatross" — both came back in the first real run. Cheap to
  // catch, and the kind of thing a reader notices immediately.
  if (/\ba\s+[aeiou]/i.test(text)) return 'a/an error';

  /*
   * A bare name — a person dropped in with no introduction, which is the defect Adam
   * objected to ("Willard must confront..." rather than "Army Captain Willard").
   *
   * ⚠ CAPITALISED IS NOT THE SAME AS A NAME, and a first attempt at this threw away good
   * output by treating "Jewish", "Communist" and "the Empire" as people. So the test is
   * deliberately narrow: skip anything introduced in the opening sentence, anything after
   * "the" (a title or a faction, not a name), and anything shaped like an adjective of
   * nationality or belief. It will miss some; it should never fire on a non-person.
   */
  const sentences = text.split(/(?<=[.!?])\s+/);
  const opening = sentences[0] ?? '';
  const rest = sentences.slice(1).join(' ');
  const ADJECTIVE = /(ish|ist|ian|ese|ic|American|European)$/;
  for (const m of rest.matchAll(/(\S+)\s+\b([A-Z][a-z]{2,})\b/g)) {
    const [, before, word] = m;
    if (opening.includes(word)) continue;          // properly introduced already
    if (/^(the|The|a|A|an|An)$/.test(before)) continue; // a title or a faction
    if (/^(in|to|of|from|across|near|at|outside|into|through)$/.test(before)) continue; // a place
    if (ADJECTIVE.test(word)) continue;            // Jewish, Communist, Italian
    return `bare name "${word}"`;
  }
  return null;
}

type Row = { id: string; title: string; imdb_id: string | null; overview: string | null };
type Made = { id: string; title: string; synopsis: string; wiki: string; was: number };

async function generate(ai: Anthropic, m: Row, plot: string) {
  const res = await ai.messages.create({
    model: MODEL,
    max_tokens: 400,
    system: SYSTEM,
    messages: [{ role: 'user', content: `${m.title}\n\n${plot.slice(0, 6000)}` }],
  });
  const text = res.content.map((c) => ('text' in c ? c.text : '')).join('').trim();
  return { text, usage: res.usage };
}

async function main() {
  const importPath = arg('import');
  if (importPath) {
    const made = JSON.parse(fs.readFileSync(importPath, 'utf8')) as Made[];
    let n = 0;
    /*
     * UPDATE, not upsert. Every one of these rows already exists — upsert compiles to
     * INSERT ... ON CONFLICT, and the INSERT half has to satisfy `movie.title NOT NULL`,
     * so it fails before it ever reaches the conflict clause. Updating also means this
     * can never CREATE a movie, which is the right guarantee for a script whose whole job
     * is to fill in one column.
     */
    const at = new Date().toISOString();
    for (const batch of chunk(made, 25)) {
      const results = await Promise.all(
        batch.map((m) =>
          db.from('movie').update({ synopsis: m.synopsis, synopsis_at: at }).eq('id', m.id),
        ),
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) throw new Error(failed.error.message);
      n += batch.length;
      process.stdout.write(`  imported ${n}/${made.length}\r`);
    }
    console.log(`\nimported ${n} synopses. No model calls, nothing spent.`);
    return;
  }

  const outPath = arg('out');
  if (!outPath) {
    console.error('Refusing to run without --out=<file> or --import=<file>.');
    process.exit(1);
  }

  /*
   * --ids narrows this to exactly the movies named — the nightly sync's arrivals.
   *
   * It drops the `fx_at is not null` requirement on purpose. That filter exists to keep
   * the catalog-wide pass to movies that can actually surface; when a caller has named
   * ids it has already made that decision, and the sync scores before it reaches here
   * anyway. The two filters that DO still apply are the ones about the text itself:
   * already has a synopsis, and the overview is long enough to be worth reading.
   */
  const only = arg('ids')?.split(',').map((v) => v.trim()).filter(Boolean);
  const rows: Row[] = [];
  if (only?.length) {
    for (const batch of chunk(only, 200)) {
      const { data, error } = await db
        .from('movie')
        .select('id,title,imdb_id,overview')
        .in('id', batch)
        .is('synopsis', null);
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as Row[]));
    }
  } else {
    for (let from = 0; from < 4000; from += 1000) {
      const { data, error } = await db
        .from('movie')
        .select('id,title,imdb_id,overview')
        .not('fx_at', 'is', null)
        // Movies that already have one are left alone. Not just to save the $0.0017: the
        // existing text has been read and accepted, and regenerating would silently swap
        // it for a different, unreviewed blurb. Re-do one deliberately by nulling it.
        .is('synopsis', null)
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      if (!data?.length) break;
      rows.push(...(data as Row[]));
    }
  }
  let need = rows.filter((r) => ((r.overview ?? '').length < THIN) && r.imdb_id);
  const limit = Number(arg('limit') ?? 0);
  if (limit) need = need.slice(0, limit);
  console.log(`${rows.length} scored movies · ${need.length} under ${THIN} chars and worth fixing\n`);

  const titles = new Map<string, string>();
  for (const b of chunk(need.map((r) => r.imdb_id!), 250)) {
    for (const [k, v] of await enwikiTitles(b)) titles.set(k, v);
    await sleep(900);
  }
  console.log(`Wikipedia articles found: ${titles.size}/${need.length}\n`);

  const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  const made: Made[] = [];
  const skipped: { title: string; why: string }[] = [];
  let inTok = 0, outTok = 0;

  for (const [i, m] of need.entries()) {
    const wiki = titles.get(m.imdb_id!);
    if (!wiki) { skipped.push({ title: m.title, why: 'no Wikipedia article' }); continue; }
    const plot = await plotSection(wiki);
    if (plot.length < 200) { skipped.push({ title: m.title, why: 'no plot section' }); await sleep(150); continue; }

    let kept: string | null = null, why = '';
    for (let attempt = 0; attempt < 2 && !kept; attempt++) {
      const { text, usage } = await generate(ai, m, plot);
      inTok += usage.input_tokens; outTok += usage.output_tokens;
      const bad = reject(text);
      if (bad) { why = bad; } else { kept = text; }
      await sleep(120);
    }
    if (kept) made.push({ id: m.id, title: m.title, synopsis: kept, wiki, was: (m.overview ?? '').length });
    else skipped.push({ title: m.title, why: `rejected twice: ${why}` });

    if (i % 10 === 0) process.stdout.write(`  ${i + 1}/${need.length}  kept ${made.length}\r`);
    await sleep(120);
  }

  fs.writeFileSync(outPath, JSON.stringify(made, null, 1));
  const cost = (inTok / 1e6) * 1 + (outTok / 1e6) * 5;
  console.log(`\n\nwrote ${made.length} synopses to ${outPath}`);
  console.log(`skipped ${skipped.length} — those keep the overview they already have`);
  for (const s of skipped.slice(0, 12)) console.log(`   ${s.title} — ${s.why}`);
  console.log(`\n${MODEL} · in ${inTok} out ${outTok} tok · $${cost.toFixed(4)}`);
  // The money is gone whether or not the file is ever imported, so it is recorded here
  // rather than on import — where it would be counted again on every re-import.
  await logCatalogSpend({
    purpose: 'synopses', model: MODEL,
    inputTokens: inTok, outputTokens: outTok, costUsd: cost,
  });
  console.log('\nNothing was written to the database. Read the file, then --import it.');
}

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

main().catch((e) => { console.error(e.message); process.exit(1); });
