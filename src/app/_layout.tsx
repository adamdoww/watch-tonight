import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/lib/auth';

SplashScreen.preventAutoHideAsync();

/**
 * The only thing the gate enforces is the sign-in boundary.
 *
 * Telling us your country and services is no longer a barrier — an account that has not
 * finished that is let into the app, which shows what is still missing. Forcing it meant
 * the setup screens had nowhere for "back" to go, and it left people who quit halfway
 * stuck on a screen they could not leave.
 */
const SIGNED_OUT_SCREENS = ['welcome', 'email', 'name', 'create', 'signin'];

/**
 * Reachable while signed in: the remaining setup, opened from onboarding or later.
 *
 * 'create' is in here because the account comes into existence on that screen — the
 * stage flips to signed-in while the user is still standing on it, and without this the
 * gate throws them into the app before the screen can send them on to the questions.
 */
const SETUP_SCREENS = ['create', 'birthdate', 'country', 'services', 'ready'];

function Gate() {
  const { stage, profile, justSignedIn, clearJustSignedIn } = useAuth();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();

  const inOnboarding = segments[0] === '(onboarding)';
  const screen = inOnboarding ? segments[1] ?? '' : '';

  let target: string | null = null;
  if (stage === 'signed-out') {
    if (!inOnboarding || !SIGNED_OUT_SCREENS.includes(screen)) target = '/welcome';
  } else if (stage === 'signed-in') {
    if (justSignedIn && !profile) {
      // A sign-in that produced no profile row is a brand new account, so it goes
      // straight to the setup questions. This lives here, keyed on the sign-in event,
      // rather than inside any one provider's code — which is what makes it apply to
      // email, Google, Apple and anything added later without each repeating it.
      // KEEP IT THAT WAY when wiring a new provider.
      //
      // Someone who merely reopened the app is not sent here: that raises
      // INITIAL_SESSION, not SIGNED_IN, and they get the app plus the unfinished alert.
      target = '/birthdate';
    } else if (inOnboarding && !SETUP_SCREENS.includes(screen)) {
      // Signed in: the app, or the setup flow. The account screens are behind them.
      target = '/';
    }
  }

  // Segments briefly report both groups mid-navigation. Comparing against the path we
  // are actually on stops that from firing a redirect to where we already are.
  const redirecting = target !== null && target !== pathname;

  useEffect(() => {
    if (redirecting && target) router.replace(target as never);
  }, [redirecting, target, router]);

  // Consume the flag once they have arrived, so it cannot fire a second time.
  useEffect(() => {
    if (justSignedIn && stage === 'signed-in' && pathname === '/birthdate') clearJustSignedIn();
  }, [justSignedIn, stage, pathname, clearJustSignedIn]);

  useEffect(() => {
    if (stage !== 'loading') void SplashScreen.hideAsync();
  }, [stage]);

  if (stage === 'loading' || redirecting) return <View style={styles.cover} />;
  return null;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AuthProvider>
          <Stack screenOptions={{ headerShown: false }} />
          <Gate />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#fff' },
});
