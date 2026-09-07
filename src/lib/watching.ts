import { supabase } from './supabase';

/**
 * Flow 5: choosing a movie for tonight, and closing the loop the next day.
 *
 * Separate from library.ts, which is deliberately the Library TAB's reads. This is the
 * lifecycle — the writes that move a movie between states — and the only read here is
 * the one that decides whether to interrupt someone on app open.
 *
 * markWatched() is NOT duplicated here. It lives in library.ts because Flow 3's "mark as
 * watched" from search and Flow 5's pending-to-watched are the same write, and two copies
 * of it would drift.
 */

export type PendingMovie = {
  id: string;
  title: string;
  posterUrl: string | null;
  releaseYear: number | null;
  /** When they committed to it. Not when they were last asked — see deferConfirmation. */
  pendingSince: string;
};

/** What a suppression actually removed, so the app can say so without lying. */
export type Suppressed = {
  /** Movies the user can no longer be shown. 1 unless the movie is in a real series. */
  count: number;
  /** The franchise's name, or null when the movie is in no series. */
  seriesLabel: string | null;
};

/**
 * "Watch tonight". The only thing in the app that creates a pending row.
 *
 * `pending_since` is what the six-hour prompt measures from, so it is set here and never
 * touched again — a deferral writes `deferred_at` instead, precisely so that "pending
 * since" keeps meaning the moment they chose it.
 */
export async function markPending(userId: string, movieId: string, why?: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await supabase.from('user_movie').upsert({
    user_id: userId,
    movie_id: movieId,
    state: 'pending',
    state_changed_at: now,
    pending_since: now,
    deferred_at: null,
    // Carried onto the commitment, because the watching screen is addressed by movie id and
    // is reloadable — it has no quiz session to read the reason back from. Storing it also
    // means committing to the same movie after a different quiz carries THAT quiz's reason.
    ...(why ? { why } : {}),
  });
  if (error) throw new Error(error.message);
}

/**
 * Undoes a commitment outright, leaving no trace.
 *
 * Adam's rule: pending means "the one I chose tonight", so there is only ever one. Backing
 * out of the watching screen and choosing a different movie from the same set clears the
 * first, rather than leaving two open questions to be asked about on two separate app
 * opens.
 *
 * A plain delete, like removeFromLibrary(): no suppression, no `not_watched`. They did not
 * decide anything about that movie, so it goes back to the pool exactly as it was.
 *
 * Scoped to `pending` on purpose. If the row has since become `watched` — two devices, or
 * a stale screen — this must not silently delete a real library entry.
 */
export async function clearPending(userId: string, movieId: string): Promise<void> {
  const { error } = await supabase
    .from('user_movie')
    .delete()
    .eq('user_id', userId)
    .eq('movie_id', movieId)
    .eq('state', 'pending');
  if (error) throw new Error(error.message);
}

/**
 * "Didn't watch it" at the six-hour prompt.
 *
 * Per the spec this is decided by THIS tap, not by the follow-up: the follow-up only
 * chooses whether a suppression row is written. So someone who escapes the follow-up still
 * ends up here, with the movie back in the pool — which is architecture rule 9, a
 * circumstantial "didn't watch" returns it rather than suppressing it.
 */
export async function markNotWatched(userId: string, movieId: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await supabase.from('user_movie').upsert({
    user_id: userId,
    movie_id: movieId,
    state: 'not_watched',
    state_changed_at: now,
    pending_since: null,
    deferred_at: null,
  });
  if (error) throw new Error(error.message);
}

/**
 * Undoes markNotWatched, putting the movie back exactly where it was.
 *
 * The Back button on the why-not follow-up. "Didn't watch" writes the state on its own tap
 * — that is the spec, and the follow-up only decides suppression — so backing out of the
 * follow-up has to unwind that write, or the question on the previous panel ("Did you watch
 * this?") would be asking about something already answered.
 *
 * `pendingSince` is carried back in rather than set to now, because the six-hour prompt
 * measures from it. Restoring it as now would silently buy the user another six hours of
 * quiet, and a back button should change nothing except what it undoes.
 */
export async function restorePending(
  userId: string,
  movieId: string,
  pendingSince: string,
): Promise<void> {
  const { error } = await supabase.from('user_movie').upsert({
    user_id: userId,
    movie_id: movieId,
    state: 'pending',
    state_changed_at: pendingSince,
    pending_since: pendingSince,
    deferred_at: null,
  });
  if (error) throw new Error(error.message);
}

/**
 * The X on the six-hour prompt: nothing recorded, still pending, ask again in 6 hours.
 *
 * This writes a column rather than nothing, and that is the whole point of the column.
 * The movie is still >= 6h pending the instant the sheet closes, so without a mark the
 * prompt fires again on the very next app open and the X does nothing at all.
 */
export async function deferConfirmation(userId: string, movieId: string): Promise<void> {
  const { error } = await supabase
    .from('user_movie')
    .update({ deferred_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('movie_id', movieId)
    .eq('state', 'pending');
  if (error) throw new Error(error.message);
}

/**
 * The movie to ask about on this app open, or null.
 *
 * Oldest first and ONE at a time — the second waits for the next open rather than being
 * chained, because being asked about two movies in a row on launch reads as nagging. Both
 * the six-hour threshold and that ordering live in the SQL function, so there is no second
 * copy of the rule here to drift from it.
 */
export async function pendingConfirmation(): Promise<PendingMovie | null> {
  const { data, error } = await supabase.rpc('pending_confirmation');
  if (error) throw new Error(error.message);

  const row = (data ?? [])[0] as
    | { movie_id: string; title: string; poster_url: string | null; release_year: number | null; pending_since: string }
    | undefined;
  if (!row) return null;

  return {
    id: row.movie_id,
    title: row.title,
    posterUrl: row.poster_url,
    releaseYear: row.release_year,
    pendingSince: row.pending_since,
  };
}

/**
 * Suppresses a movie from future suggestions — and, per rule 4, the whole series with it.
 *
 * The series expansion is in Postgres rather than here because it has to be atomic: nine
 * inserts that half-succeed would leave a franchise partly suppressed, and the next quiz
 * would offer the surviving half to someone who had just said no to all of it.
 *
 * The return value is not decoration. The app tells the user what just happened, and
 * "we won't show this movie again" is a lie when nine of them went — so the caller needs
 * to know whether to name a movie or a franchise.
 */
export async function suppress(
  movieId: string,
  source: 'already_seen' | 'disliked',
): Promise<Suppressed> {
  const { data, error } = await supabase.rpc('suppress_with_series', {
    p_movie: movieId,
    p_source: source,
  });
  if (error) throw new Error(error.message);

  const row = (data ?? [])[0] as { suppressed: number; series_label: string | null } | undefined;
  return { count: row?.suppressed ?? 1, seriesLabel: row?.series_label ?? null };
}
