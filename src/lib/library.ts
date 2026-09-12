import { supabase } from './supabase';

/**
 * Reads for the Library tab. Watched and pending only — a `not_watched` row is a movie
 * that went back into the suggestion pool, not something the user has a relationship
 * with, so it never appears here (Adam's call).
 */

export type LibraryState = 'watched' | 'pending';

export type LibraryMovie = {
  id: string;
  title: string;
  releaseYear: number | null;
  posterUrl: string | null;
  state: LibraryState;
  stateChangedAt: string;
};

export type CatalogMovie = {
  id: string;
  title: string;
  releaseYear: number | null;
  posterUrl: string | null;
};

type JoinedRow = {
  state: LibraryState;
  state_changed_at: string;
  movie: { id: string; title: string; release_year: number | null; poster_url: string | null };
};

export async function libraryMovies(userId: string): Promise<LibraryMovie[]> {
  const { data, error } = await supabase
    .from('user_movie')
    .select('state, state_changed_at, movie:movie_id(id, title, release_year, poster_url)')
    .eq('user_id', userId)
    .in('state', ['watched', 'pending'])
    .order('state_changed_at', { ascending: false });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as JoinedRow[];

  return sortLibrary(
    rows
      .filter((r) => r.movie)
      .map((r) => ({
        id: r.movie.id,
        title: r.movie.title,
        releaseYear: r.movie.release_year,
        posterUrl: r.movie.poster_url,
        state: r.state,
        stateChangedAt: r.state_changed_at,
      })),
  );
}

/**
 * Pending ahead of watched, then most recent first. A pending movie is an open question
 * — the app is going to ask about it — so it belongs where the eye lands, not buried by
 * date.
 *
 * Exported because the screen re-sorts locally after adding or marking something, and
 * having two orderings drift apart would be a real bug rather than a cosmetic one.
 */
export function sortLibrary(rows: LibraryMovie[]): LibraryMovie[] {
  return [...rows].sort((a, b) => {
    if (a.state !== b.state) return a.state === 'pending' ? -1 : 1;
    return b.stateChangedAt.localeCompare(a.stateChangedAt);
  });
}

/**
 * Search runs over the whole `movie` table, not the user's country or services —
 * Adam's call: a movie you watched is a movie you watched, whether or not it is still
 * streaming anywhere. 15,535 rows makes an unindexed ILIKE a few milliseconds, so this
 * needs no migration.
 */
export async function searchCatalog(query: string, limit = 60): Promise<CatalogMovie[]> {
  // A typed % or _ would silently widen the pattern, and * is PostgREST's own wildcard.
  const term = query.trim().replace(/[%_*\\]/g, '');
  if (term.length < 2) return [];

  const { data, error } = await supabase
    .from('movie')
    .select('id, title, release_year, poster_url')
    .ilike('title', `%${term}%`)
    .order('rating', { ascending: false, nullsFirst: false })
    .limit(limit * 2);
  if (error) throw new Error(error.message);

  const lower = term.toLowerCase();
  return (data ?? [])
    .map((m) => ({
      id: m.id as string,
      title: m.title as string,
      releaseYear: m.release_year as number | null,
      posterUrl: m.poster_url as string | null,
    }))
    // Rating alone buries the obvious answer: searching "matrix" should not open with
    // whatever high-rated movie merely contains the word. Titles that start with the
    // term come first, and rating orders within each group.
    .sort((a, b) => {
      const aStarts = a.title.toLowerCase().startsWith(lower) ? 0 : 1;
      const bStarts = b.title.toLowerCase().startsWith(lower) ? 0 : 1;
      return aStarts - bStarts;
    })
    .slice(0, limit);
}

/**
 * A page of the catalog, best-rated first. Backs onboarding's "already seen" grid, where
 * the user marks what they have watched before the app starts suggesting things.
 *
 * Deliberately NOT filtered by country or services, for the same reason `searchCatalog`
 * is not: a movie you have seen is a movie you have seen, and the point of the screen is
 * to stop the app offering it back. Filtering to their own services would also quietly
 * change the grid depending on which boxes they ticked a screen earlier.
 *
 * ⚠ THE `id` TIEBREAK IS LOAD-BEARING, not tidiness. `range()` paging over a plain
 * `order('rating')` has no defined order among the many movies sharing a rating — the
 * catalog has hundreds at each value — so successive pages can repeat rows and skip
 * others. Every page needs a total order, and `id` is the only unique column here.
 */
export async function catalogPage(offset: number, limit = 60): Promise<CatalogMovie[]> {
  const { data, error } = await supabase
    .from('movie')
    .select('id, title, release_year, poster_url')
    .order('rating', { ascending: false, nullsFirst: false })
    .order('id', { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);

  return (data ?? []).map((m) => ({
    id: m.id as string,
    title: m.title as string,
    releaseYear: m.release_year as number | null,
    posterUrl: m.poster_url as string | null,
  }));
}

/**
 * Drops a movie out of the library entirely. The spec calls this "remove from watched
 * list"; the UI says "Remove from library" everywhere, because the user is only ever
 * shown one place.
 *
 * Deliberately only a delete. It writes no `user_suppression` row, so a removed movie
 * returns to the suggestion pool: per the spec, only "already seen" and a negative
 * reason at the confirmation prompt suppress a movie, and neither of those is this.
 */
export async function removeFromLibrary(userId: string, movieId: string): Promise<void> {
  const { error } = await supabase
    .from('user_movie')
    .delete()
    .eq('user_id', userId)
    .eq('movie_id', movieId);
  if (error) throw new Error(error.message);
}

/**
 * Marks a movie watched, whether it was pending or not in the library at all.
 *
 * One function for both because they are the same write: Flow 3's "mark as watched"
 * from search and Flow 5's pending-to-watched both end with a watched row and no
 * `pending_since`. Upsert rather than update, so the search case does not need to know
 * whether a row already exists.
 */
export async function markWatched(userId: string, movieId: string): Promise<string> {
  const stateChangedAt = new Date().toISOString();
  const { error } = await supabase.from('user_movie').upsert({
    user_id: userId,
    movie_id: movieId,
    state: 'watched',
    state_changed_at: stateChangedAt,
    pending_since: null,
  });
  if (error) throw new Error(error.message);
  return stateChangedAt;
}
