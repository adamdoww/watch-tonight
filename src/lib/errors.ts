/**
 * Turning a thrown thing into a sentence a person can act on.
 *
 * ⚠ THIS EXISTS BECAUSE THE APP WAS SHOWING POSTGRES ERRORS TO USERS. Twenty-six screens
 * were written as:
 *
 *     setError(e instanceof Error ? e.message : 'Could not save that. Try again.')
 *
 * which reads as a friendly fallback and is the opposite. Supabase throws real `Error`s, so
 * the branch that actually ran was `e.message` — and what someone saw was
 * `duplicate key value violates unique constraint "profile_email_key"`. The careful sentence
 * on the right only appeared when a non-Error was thrown, which is almost never.
 *
 * Found on 2026-09-15 while assembling the copy document: Adam marked three of those lines
 * as ones he disliked but could not improve, and the reason he could not improve them is
 * that they were generic *because nothing was reading them*.
 *
 * So the order is inverted. The caller's sentence is the DEFAULT, and a small table of
 * known failures replaces it with something more specific where we genuinely know better.
 * The technical message is never shown — it goes to the console.
 *
 * WHAT NOT TO DO HERE:
 *
 *   - Do not add a rule for a message you have not actually seen. Supabase's wording is not
 *     a stable API and a rule matching a string that never occurs is worse than no rule: it
 *     reads as coverage.
 *   - Do not surface `row-level security` or constraint names. If RLS rejects a write, the
 *     user cannot do anything about it and the detail tells an attacker how the table is
 *     shaped. Those fall through to the caller's sentence deliberately.
 *   - Do not use this for Edge Function failures. `functionErrorReason` in lib/edge.ts
 *     already digs the reason out of `error.context`, which is a different mechanism.
 */

/**
 * Matched against the lower-cased message. First hit wins, so order matters where two could
 * both match.
 *
 * Every entry below is a string Supabase or the browser actually produces — no speculative
 * ones.
 */
const RULES: [RegExp, string][] = [
  // The network being down is the single commonest failure and the only one where the user
  // genuinely holds the fix. `load failed` is Safari's wording, `network request failed` is
  // React Native's, `failed to fetch` is Chrome's.
  [/failed to fetch|network request failed|load failed|networkerror/, 'Check your connection and try again.'],

  // Signing up with an address that already has an account.
  [/user already registered|already been registered|duplicate key/, 'That email is already in use.'],

  // Supabase enforces its own minimum, which may be longer than ours.
  [/password should be at least|password is too short/, 'That password is too short.'],

  [/invalid login credentials/, 'That password does not match this email.'],

  /**
   * Supabase's built-in mailer, and the reason this rule matters more than it looks: it is
   * rate limited to roughly two messages an hour PROJECT-WIDE, and it refuses any address
   * that is not on the project team at all. Both are near-certain for test users, and the
   * raw text ("Email address not authorized") reads as though the person did something
   * wrong. They did not — the project has no production mail provider yet.
   *
   * The message names the way out rather than the cause, because Google and Apple sign-in
   * both work and neither needs email.
   */
  [/email address not authorized|email not confirmed/, 'We cannot email that address yet. Sign in with Google or Apple instead.'],
  [/for security purposes|only request this after|rate limit|too many requests/, 'Too many tries. Wait a minute, then try again.'],

  // Matches lib/edge.ts's wording for the same situation, deliberately: a 401 from the
  // database and a 401 from an Edge Function are the same event to the person holding the
  // phone, and two different sentences for it would read as two different faults.
  [/jwt|invalid token|not authenticated|session_not_found/, 'You are no longer signed in. Sign in again.'],
];

/**
 * @param e        whatever was caught
 * @param fallback the caller's own sentence, used whenever nothing specific is known —
 *                 which is most of the time, and is the point
 */
export function humanError(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (raw) {
    // Not a toast: none of this is the user's problem. It is ours, and it is the only place
    // the real message survives. ⚠ React Native does not forward console output to the
    // device log in a RELEASE build, so this is readable in development and on web, and not
    // on a TestFlight install — see "The ad that could not serve" in CLAUDE.md.
    console.warn('[error]', raw);
  }
  const m = raw.toLowerCase();
  for (const [test, message] of RULES) if (test.test(m)) return message;
  return fallback;
}
