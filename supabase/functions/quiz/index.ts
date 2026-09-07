/**
 * The quiz, server side. The app cannot run it directly: pickMovies needs the Anthropic
 * key, and a key shipped in a mobile bundle is a published key.
 *
 * This deliberately imports the SAME engine the CLI harnesses use — src/quiz/session.ts —
 * rather than reimplementing it. Two copies of the scoring and prompt rules would drift,
 * and the CLI is where they get tested.
 *
 * Trust boundary: the JWT is verified first, and userId comes from the VERIFIED token,
 * never from the request body. Everything after that runs with the service role, which
 * is required because ai_usage has no RLS policies at all — ops tables are service-role
 * only by design. Never take a user id off the body here.
 */
import { createClient } from '@supabase/supabase-js';

import { refreshQuiz, startQuiz } from '../../../src/quiz/session.ts';
import type { QuizAnswers } from '../../../src/quiz/questions.ts';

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
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Not signed in.' }, 401);

  const url = Deno.env.get('SUPABASE_URL')!;

  // Supabase RESERVES the SUPABASE_ prefix for secrets, so the new-style publishable and
  // secret keys cannot be set with `supabase secrets set` — they are only present if the
  // platform injects them itself. Fall back to the legacy auto-injected pair, which every
  // project still gets. Deprecated end of 2026; revisit then, but a deployed function that
  // works beats a correctly-named one that 500s.
  const publishable =
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY');
  const secret =
    Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!publishable || !secret) {
    console.error('quiz function: no Supabase keys in the environment');
    return json({ error: 'The quiz is not configured. Try again later.' }, 500);
  }
  if (!Deno.env.get('ANTHROPIC_API_KEY')) {
    console.error('quiz function: ANTHROPIC_API_KEY is not set');
    return json({ error: 'The quiz is not configured. Try again later.' }, 500);
  }

  // Verified against the caller's own token. getUser() goes to the auth server, so a
  // forged or expired JWT fails here rather than being taken at face value.
  const asCaller = createClient(url, publishable, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await asCaller.auth.getUser();
  if (authError || !auth.user) return json({ error: 'Not signed in.' }, 401);
  const userId = auth.user.id;

  const db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = (await req.json()) as { action?: string; answers?: QuizAnswers; sessionId?: string };

    if (body.action === 'refresh') {
      if (!body.sessionId) return json({ error: 'sessionId is required to refresh.' }, 400);
      // refreshQuiz scopes its own read to userId, so someone else's session id 404s.
      return json(await refreshQuiz({ db, userId, sessionId: body.sessionId }));
    }

    if (!body.answers || typeof body.answers !== 'object') {
      return json({ error: 'answers are required to start a quiz.' }, 400);
    }
    return json(await startQuiz({ db, userId, answers: body.answers }));
  } catch (e) {
    console.error('quiz function failed:', e);
    // The message can carry table names and ids, so it stays in the logs.
    return json({ error: 'Could not build your picks. Try again.' }, 500);
  }
});
