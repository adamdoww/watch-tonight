import { db } from './db';
import type { Show, StreamingOption } from './sa';

const STORED_TYPES = new Set<StreamingOption['type']>(['subscription', 'free']);
const POSTER_WIDTHS = ['w480', 'w360', 'w600', 'w720', 'w240', 'w1080'];
const CHUNK = 500;

function posterUrl(show: Show): string | null {
  const p = show.imageSet?.verticalPoster;
  if (!p) return null;
  for (const w of POSTER_WIDTHS) if (p[w]) return p[w];
  return Object.values(p)[0] ?? null;
}

/**
 * The largest horizontal backdrop offered, unlike the poster which is pinned to w480.
 *
 * Biggest-wins here because of where it is used: the watching screen runs it across the
 * full width of the phone, and at 1080 that is about a 1.1x upscale on a 3x display —
 * essentially sharp. Anything smaller and it looks like the blurred poster it replaced.
 *
 * Sorted numerically rather than by a fixed list, because the widths on offer vary per
 * show and a hardcoded order silently picks a small one whenever the expected key is
 * missing.
 */
function backdropUrl(show: Show): string | null {
  const b = show.imageSet?.horizontalBackdrop;
  if (!b) return null;
  const widest = Object.keys(b)
    .filter((k) => /^w\d+$/.test(k))
    .sort((a, z) => Number(z.slice(1)) - Number(a.slice(1)))[0];
  return (widest && b[widest]) ?? Object.values(b)[0] ?? null;
}

function chunk<T>(rows: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/**
 * `ids` is every movie row this call wrote, and the nightly sync cannot work without it.
 *
 * A movie the sync adds arrives with no `fx_*`, no pace/attention/fame, no series link
 * and no synopsis — and a movie with no effect scores takes the -5 no-match penalty, so
 * it can never reach a shortlist. The enrichment scripts therefore have to be pointed at
 * exactly these ids: ordering their unscored pool by rating would score the backlog and
 * never reach a low-rated new arrival.
 *
 * Updated rows are included as well as new ones, deliberately. Every consumer filters to
 * the work still outstanding (`enriched_at is null`, `fx_at is null`, `synopsis is null`),
 * so handing over a movie that is already complete costs one indexed lookup and nothing
 * else — and that is far safer than trying to tell 'new' from 'updated' here.
 */
export type UpsertCounts = { movies: number; availability: number; ids: string[] };

/**
 * Writes a batch of shows and their availability for one country.
 *
 * Series are skipped, and rent/buy/addon options are discarded here — the schema's
 * availability_type enum makes storing them impossible anyway.
 *
 * A movie's streamingOptions lists EVERY service it is on, not just the ones the search
 * was filtered to, so options for services outside our whitelist must be dropped here or
 * they violate availability's foreign key to `service`.
 */
export async function upsertShows(
  shows: Show[],
  country: string,
  supportedServiceIds: Set<string>,
  language?: string,
): Promise<UpsertCounts> {
  const movies = shows.filter((s) => s.showType === 'movie');
  if (movies.length === 0) return { movies: 0, availability: 0, ids: [] };

  const movieRows = movies.map((s) => ({
    id: s.id,
    imdb_id: s.imdbId ?? null,
    tmdb_id: s.tmdbId ?? null,
    title: s.title,
    original_title: s.originalTitle ?? null,
    overview: s.overview ?? null,
    release_year: s.releaseYear ?? null,
    runtime: s.runtime ?? null,
    rating: s.rating ?? null,
    poster_url: posterUrl(s),
    backdrop_url: backdropUrl(s),
    // Only known when the row came from a language-filtered search; left untouched
    // otherwise so an incremental sync never blanks it.
    ...(language ? { original_language: language } : {}),
    updated_at: new Date().toISOString(),
  }));

  for (const c of chunk(movieRows)) {
    const { error } = await db.from('movie').upsert(c, { onConflict: 'id' });
    if (error) throw new Error(`movie upsert: ${error.message}`);
  }

  // Genres arrive embedded in the shows, so they stay in step without a separate call.
  const genres = new Map<string, string>();
  for (const s of movies) for (const g of s.genres ?? []) genres.set(g.id, g.name);
  if (genres.size) {
    const { error } = await db
      .from('genre')
      .upsert([...genres].map(([id, name]) => ({ id, name })), { onConflict: 'id' });
    if (error) throw new Error(`genre upsert: ${error.message}`);
  }

  const movieGenreRows = movies.flatMap((s) =>
    (s.genres ?? []).map((g) => ({ movie_id: s.id, genre_id: g.id })),
  );
  for (const c of chunk(movieGenreRows)) {
    const { error } = await db.from('movie_genre').upsert(c, { onConflict: 'movie_id,genre_id' });
    if (error) throw new Error(`movie_genre upsert: ${error.message}`);
  }

  // Dedupe on the availability primary key: one movie can list the same service and
  // type more than once (different addons), which would break a single upsert batch.
  const availByKey = new Map<string, Record<string, unknown>>();
  for (const s of movies) {
    // Case-insensitive on purpose. The API keys streamingOptions by LOWERCASE country
    // ('it'), while country_code in the database is uppercase — so this function has been
    // taking a lowercased country from populate-catalog and an uppercased one would return
    // nothing, silently, with no error and no rows. It cost a debugging round on
    // 2026-09-07 when a new caller passed 'IT'. Look it up both ways rather than leaving a
    // trap that only shows up as missing data.
    const options =
      s.streamingOptions?.[country] ?? s.streamingOptions?.[country.toLowerCase()] ?? [];
    for (const opt of options) {
      if (!STORED_TYPES.has(opt.type)) continue;
      if (!supportedServiceIds.has(opt.service.id)) continue;
      const key = `${s.id}|${opt.service.id}|${country}|${opt.type}`;
      availByKey.set(key, {
        movie_id: s.id,
        service_id: opt.service.id,
        country_code: country.toUpperCase(),
        type: opt.type,
        expires_at: opt.expiresOn ? new Date(opt.expiresOn * 1000).toISOString() : null,
        // Universal/app links — see the deep_links migration. Free: they arrive in the
        // response the populate already pays for.
        link: opt.link ?? null,
        video_link: opt.videoLink ?? null,
        synced_at: new Date().toISOString(),
      });
    }
  }
  const availRows = [...availByKey.values()];
  for (const c of chunk(availRows)) {
    const { error } = await db
      .from('availability')
      .upsert(c, { onConflict: 'movie_id,service_id,country_code,type' });
    if (error) throw new Error(`availability upsert: ${error.message}`);
  }

  return { movies: movieRows.length, availability: availRows.length, ids: movieRows.map((r) => r.id) };
}
