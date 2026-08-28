import { createClient } from '@supabase/supabase-js';

import { serverEnv } from './env';

/** Secret-key client. Bypasses RLS — server-side scripts and Edge Functions only. */
export const db = createClient(serverEnv.supabaseUrl, serverEnv.secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
