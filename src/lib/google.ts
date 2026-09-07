import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { env } from './env';
import { supabase } from './supabase';

/**
 * Whether Google sign-in is switched on for this Supabase project. Asked at runtime
 * rather than hardcoded, so the button appears the moment the provider is enabled in
 * the dashboard — no rebuild, no flag to remember to flip.
 */
export async function isGoogleEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${env.supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: env.supabasePublishableKey },
    });
    if (!res.ok) return false;
    const settings = (await res.json()) as { external?: Record<string, boolean> };
    return settings.external?.google === true;
  } catch {
    return false;
  }
}

/**
 * Web redirects the whole page and the session is read back out of the URL on return
 * (detectSessionInUrl). Native opens a system auth session and hands us the tokens in
 * the redirect fragment, which we set on the client ourselves.
 */
export async function signInWithGoogle(): Promise<void> {
  // The root, not a callback route: web reads the session out of the URL on arrival
  // and native never navigates here at all, it just hands the URL back to us.
  const redirectTo = Linking.createURL('/');

  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) throw new Error(error.message);
    return;
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw new Error(error.message);
  if (!data.url) throw new Error('Google sign-in did not return a URL.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return; // dismissed or cancelled: not an error

  const fragment = result.url.split('#')[1] ?? '';
  const params = new URLSearchParams(fragment);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) {
    throw new Error(params.get('error_description') ?? 'Google sign-in returned no session.');
  }

  const { error: setError } = await supabase.auth.setSession({ access_token, refresh_token });
  if (setError) throw new Error(setError.message);
}
