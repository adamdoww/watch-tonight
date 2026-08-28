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

function chunk<T>(rows: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

export type UpsertCounts = { movies: number; availability: number };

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
  if (movies.length === 0) return { movies: 0, availability: 0 };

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
    for (const opt of s.streamingOptions?.[country] ?? []) {
      if (!STORED_TYPES.has(opt.type)) continue;
      if (!supportedServiceIds.has(opt.service.id)) continue;
      const key = `${s.id}|${opt.service.id}|${country}|${opt.type}`;
      availByKey.set(key, {
        movie_id: s.id,
        service_id: opt.service.id,
        country_code: country.toUpperCase(),
        type: opt.type,
        expires_at: opt.expiresOn ? new Date(opt.expiresOn * 1000).toISOString() : null,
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

  return { movies: movieRows.length, availability: availRows.length };
}
