/**
 * Reading what actually went wrong out of an Edge Function failure.
 *
 * THIS EXISTS BECAUSE THE OBVIOUS VERSION LIES. `functions.invoke` sets `error` and leaves
 * `data` NULL on any non-2xx, so reading the reason off `data` always comes up empty and
 * every failure falls through to whatever generic sentence the caller ends with. A 401
 * from a dead session, a 500 from the function, and the wifi being off then all produce
 * the same message, and none of them can be told apart from it.
 *
 * The response is on `error.context`. On a genuine network failure that is not a Response
 * at all, which is exactly when a connection message IS the right answer — so the
 * instanceof guard doubles as the test for it.
 *
 * Lifted out of lib/quiz.ts unchanged when account deletion needed the same digging.
 * Verified against the deployed quiz function; do not reimplement it per caller.
 */
export async function functionErrorReason(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown }).context;
  if (!(context instanceof Response)) return null;

  // The one status worth naming ourselves. A function's own "Not signed in" is true and
  // useless — it reads as an accusation rather than something to do.
  //
  // Deliberately NOT "your session expired". A 401 here means the auth server rejected the
  // token, and expiry is only one of the ways that happens — the account being deleted,
  // the password changed, or the session revoked elsewhere all land here with a token that
  // has not expired at all. Naming expiry would be a guess presented as a fact. The action
  // is the same whichever it was, so the message states the action and not the cause.
  if (context.status === 401) return 'You are no longer signed in. Sign in again.';

  try {
    // clone(), because the body may already have been read once by invoke().
    const body = (await context.clone().json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : null;
  } catch {
    return null;
  }
}
