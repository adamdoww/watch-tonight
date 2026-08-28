import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { env } from './env';

const isWeb = Platform.OS === 'web';

export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  auth: {
    // Web uses localStorage by default; native needs explicit async storage.
    storage: isWeb ? undefined : AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    // Only the web OAuth redirect carries the session in the URL.
    detectSessionInUrl: isWeb,
  },
});

// Native only: pause token refresh while backgrounded, resume on foreground.
if (!isWeb) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
