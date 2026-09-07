/**
 * Deleting an account, for real. Apple has required in-app deletion since 2022 for any
 * app that creates accounts, and "email us and we'll do it" is a straightforward
 * rejection.
 *
 * WHY THIS IS A FUNCTION AND NOT A CLIENT CALL. The thing that has to go is the row in
 * `auth.users`, and only the service role can delete one — `auth.admin.deleteUser` is not
 * reachable from a publishable key, and a secret key in a mobile bundle is a published
 * secret. Deleting the `profile` row from the client instead would leave the auth user
 * behind: they could still sign in, land on an account with no profile, and be walked
 * back through onboarding as if they were new. That is worse than not offering deletion.
 *
 * WHAT ONE DELETE TAKES WITH IT. `profile.id` references `auth.users(id) on delete
 * cascade`, and `user_service`, `user_movie`, `user_suppression` and `quiz_session` all
 * cascade from `profile`. So this single call clears every row of personal data. There is
 * deliberately no hand-written list of tables here — a list would go stale the first time
 * a table is added and nobody would notice until a user's data survived their deletion.
 *
 * WHAT DELIBERATELY SURVIVES. `ai_usage.user_id` and `.quiz_session_id` are
 * `on delete set null`, so the spend history stays with its attribution stripped. That is
 * the only measurement of what the app costs to run, and it is no longer personal data
 * once the ids are gone. Keep it that way.
 *
 * Trust boundary, same as the quiz function: the id deleted comes from the VERIFIED token
 * and never from the request body. A body-supplied id here would let any signed-in user
 * delete anyone else's account.
 */
import { createClient } from '@supabase/supabase-js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  // POST only. A GET that deletes an account is one prefetch away from a disaster.
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Not signed in.' }, 401);

  const url = Deno.env.get('SUPABASE_URL')!;

  // Supabase reserves the SUPABASE_ prefix for secrets, so the new-style keys cannot be
  // set with `supabase secrets set` and are only present if the platform injects them.
  // Falling back to the legacy auto-injected pair is what the quiz function does, for the
  // same reason: a deployed function that works beats a correctly-named one that 500s.
  const publishable =
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY');
  const secret =
    Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!publishable || !secret) {
    console.error('delete-account: no Supabase keys in the environment');
    return json({ error: 'Account deletion is not configured. Try again later.' }, 500);
  }

  // getUser() goes to the auth server, so a forged, revoked or expired JWT fails here
  // rather than being taken at face value.
  const asCaller = createClient(url, publishable, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await asCaller.auth.getUser();
  if (authError || !auth.user) return json({ error: 'Not signed in.' }, 401);

  const db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // A hard delete, not a soft one. `shouldSoftDelete` would leave the row in auth.users
  // with the email still spoken for, so the same person could never sign up again — and
  // none of the cascades above would fire, which is the whole point of deleting the auth
  // user rather than the profile.
  const { error } = await db.auth.admin.deleteUser(auth.user.id);
  if (error) {
    console.error('delete-account failed:', error);
    return json({ error: 'Could not delete your account. Try again.' }, 500);
  }

  return json({ ok: true });
});
