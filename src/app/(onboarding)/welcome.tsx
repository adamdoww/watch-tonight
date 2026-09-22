import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleSignInCancelled, isAppleAvailable, signInWithApple } from '@/lib/apple';
import { useDesktop } from '@/lib/desktop';
import { humanError } from '@/lib/errors';
import { continueAsGuest } from '@/lib/guest';
import { isGoogleEnabled, signInWithGoogle } from '@/lib/google';
import { brand } from '@/theme/colors';
import { AppleMark } from '@/ui/AppleMark';
import { GoogleMark } from '@/ui/GoogleMark';
import { CouchMark } from '@/ui/CouchMark';
import { Landing } from '@/ui/Landing';
import { PosterWall } from '@/ui/PosterWall';
import { ProgressiveBlur } from '@/ui/ProgressiveBlur';

/**
 * Bottom-heavy, after Spotify: the top half is empty on purpose, and the whole stack —
 * mark, line, actions — sits in the bottom half where a thumb reaches. Order is
 * deliberate: what the app is, then the one thing most people should tap, then the
 * alternatives, then the way back in for people who already have an account.
 *
 * Type here is the system face. The app's typeface is still an open decision.
 */
export default function Welcome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [googleReady, setGoogleReady] = useState<boolean | null>(null);
  const [appleReady, setAppleReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const desktop = useDesktop();

  useEffect(() => {
    void isGoogleEnabled().then(setGoogleReady);
    // Asked rather than assumed from Platform.OS — whether the device can do it is the
    // operating system's answer to give. False on web and Android, so the button is
    // simply absent there rather than present and dead.
    void isAppleAvailable().then(setAppleReady);
  }, []);

  /**
   * Into the app with no account at all.
   *
   * There is no navigation here on purpose: an anonymous sign-in raises SIGNED_IN with no
   * profile row behind it, which is exactly the signal the routing gate already reads as
   * "brand new account, go to the setup questions". Architecture rule 6 carries a guest
   * for free, the same way it carries Apple.
   *
   * Guarded against a second tap because each one would mint a second anonymous user, and
   * the first would be left behind holding the session this one replaces.
   */
  async function onGuest() {
    if (starting) return;
    setNotice(null);
    setStarting(true);
    try {
      await continueAsGuest();
    } catch (e) {
      setNotice(humanError(e, 'Could not start. Check your connection and try again.'));
      setStarting(false);
    }
  }

  async function onGoogle() {
    if (googleReady === false) {
      setNotice('Google sign-in is not switched on for this project yet.');
      return;
    }
    setNotice(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      setNotice(humanError(e, 'Google sign-in failed. Try again.'));
    }
  }

  async function onApple() {
    setNotice(null);
    try {
      await signInWithApple();
    } catch (e) {
      // Backing out of Apple's sheet is an answer, not a failure. Saying anything here
      // would be the app arguing with someone who just changed their mind.
      if (e instanceof AppleSignInCancelled) return;
      setNotice(humanError(e, 'Apple sign-in failed. Try again.'));
    }
  }

  if (desktop) {
    return (
      <Landing
        onSignup={() => router.push({ pathname: '/email', params: { mode: 'signup' } })}
        onLogin={() => router.push({ pathname: '/email', params: { mode: 'login' } })}
        onGoogle={onGoogle}
        notice={notice}
      />
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <PosterWall />

      <ProgressiveBlur intensity={26} />

      {/* Deeper at the bottom than before: the whole stack now sits down there. */}
      <LinearGradient
        colors={[
          'rgba(0, 0, 0, 0.45)',
          'rgba(0, 0, 0, 0.15)',
          'rgba(0, 0, 0, 0.74)',
          'rgba(0, 0, 0, 0.96)',
        ]}
        locations={[0, 0.24, 0.58, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View style={[styles.stack, { paddingBottom: insets.bottom + 28 }]}>
        <CouchMark size={128} color="#fff" />

        <Text accessibilityRole="header" style={styles.tagline}>
          Stop scrolling.{'\n'}Watch Tonight.
        </Text>

        {notice ? (
          <Text accessibilityLiveRegion="polite" style={styles.notice}>
            {notice}
          </Text>
        ) : null}

        <View style={styles.actions}>
          <Pressable
            onPress={() => router.push({ pathname: '/email', params: { mode: 'signup' } })}
            accessibilityRole="button"
            accessibilityLabel="Start for free"
            style={({ pressed }) => [styles.pill, styles.filled, pressed && styles.pressed]}
          >
            <Text style={styles.filledLabel}>Start for free</Text>
          </Pressable>

          <Pressable
            onPress={onGoogle}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            style={({ pressed }) => [styles.pill, styles.outlined, pressed && styles.pressed]}
          >
            <View style={styles.mark}>
              <GoogleMark size={30} />
            </View>
            <Text style={styles.outlinedLabel}>Continue with Google</Text>
          </Pressable>

          {appleReady ? (
            <Pressable
              onPress={onApple}
              accessibilityRole="button"
              accessibilityLabel="Continue with Apple"
              style={({ pressed }) => [styles.pill, styles.outlined, pressed && styles.pressed]}
            >
              <View style={styles.mark}>
                <AppleMark size={28} />
              </View>
              <Text style={styles.outlinedLabel}>Continue with Apple</Text>
            </Pressable>
          ) : null}

          {/*
            The way in with no account at all — App Store guideline 5.1.1(v), which rejected
            build 1.0.0 (3) because every route off this screen asked for an email address
            first. Adam's call on both the colour and the position: white, under the two
            providers, so it reads as its own way in rather than a third provider.
          */}
          <Pressable
            onPress={() => void onGuest()}
            disabled={starting}
            accessibilityRole="button"
            accessibilityLabel="Continue as guest"
            style={({ pressed }) => [
              styles.pill,
              styles.guest,
              (pressed || starting) && styles.pressed,
            ]}
          >
            <Text style={styles.guestLabel}>{starting ? 'Starting' : 'Continue as guest'}</Text>
          </Pressable>

          <Pressable
            onPress={() => router.push({ pathname: '/email', params: { mode: 'login' } })}
            accessibilityRole="button"
            accessibilityLabel="Log in"
            hitSlop={12}
            style={({ pressed }) => [styles.textLink, pressed && styles.pressed]}
          >
            <Text style={styles.textLinkLabel}>Log in</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  stack: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  tagline: {
    color: '#fff',
    fontSize: 31,
    lineHeight: 38,
    fontWeight: '800',
    letterSpacing: -0.6,
    textAlign: 'center',
    marginTop: 6,
  },
  notice: { color: '#F0C9A0', fontSize: 13, textAlign: 'center', marginTop: 16 },
  // Sits with the button it belongs to rather than floating in the gap: the stack's own
  // 12pt gap is above it, so it is pulled up to 4 and given the gap back underneath.
  guest: { backgroundColor: '#FFFFFF' },
  guestLabel: { color: '#000000', fontSize: 16, fontWeight: '700' },
  // Capped for a browser between phone width and the desktop layout; every phone is narrower.
  actions: { width: '100%', maxWidth: 480, marginTop: 40, gap: 12 },
  pill: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  // Absolutely placed so the label stays optically centred across all three buttons,
  // whether or not the button carries a mark.
  mark: { position: 'absolute', left: 16, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: brand.primary },
  filledLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },
  outlined: { borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.45)' },
  outlinedLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  textLink: { alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 20, marginTop: 4 },
  textLinkLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.7 },
});
