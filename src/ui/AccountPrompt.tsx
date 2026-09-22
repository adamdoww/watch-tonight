import * as Linking from 'expo-linking';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { beginConversion } from '@/lib/guest';
import { supabase } from '@/lib/supabase';
import { brand } from '@/theme/colors';
import { CloseIcon } from '@/ui/icons';

/**
 * Where a guest meets the account.
 *
 * It is shown for exactly the three things an account buys — saving what you are watching,
 * what you have seen, and what you turned down — because those are the only things a guest
 * cannot do. Everything else in the app works without one, which is the whole point of
 * guests and the answer to App Store guideline 5.1.1(v).
 *
 * ⚠ IT SAYS WHAT THE ACCOUNT IS FOR, NOT THAT ONE IS REQUIRED. The reason is the same
 * sentence in all three cases — the app remembers, so it stops suggesting the same movie —
 * because that is genuinely what the account does and it is the honest case for making one.
 *
 * ⚠ "OPEN IN NETFLIX" IS NOT A CONSOLATION PRIZE. It is the point: a guest who taps Watch
 * tonight wants to watch the movie, and they can, right now, without an account. Only
 * REMEMBERING it needs one. Removing this line would turn the app's climax into a sign-up
 * wall, which is the shape Apple rejected.
 */

export type PromptReason = 'watch' | 'seen' | 'dislike';

const COPY: Record<PromptReason, { title: string; body: string }> = {
  watch: {
    title: 'Keep this in your library',
    body: 'An account remembers what you watch, so the app stops suggesting it and can pick up where you left off.',
  },
  seen: {
    title: "Remember what you've seen",
    body: "An account keeps what you've already watched out of future picks, on this phone and any other.",
  },
  dislike: {
    title: 'Keep this out of your picks',
    body: 'An account remembers what you turn down, so the app stops offering it and anything else from the same series.',
  },
};

export function AccountPrompt({
  reason,
  movie,
  onClose,
}: {
  /** Null closes it. Which of the three actions they reached for decides the words. */
  reason: PromptReason | null;
  movie: { id: string; serviceId: string | null; serviceName: string | null } | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { session, profile } = useAuth();
  const [link, setLink] = useState<string | null>(null);

  const copy = reason ? COPY[reason] : null;

  /*
   * Fetched only when a guest is actually looking at this sheet, rather than carried on
   * every pick for everyone. The picks screen already knows WHICH service each movie is
   * on; the deep link is the one field it does not hold, and three extra rows on every
   * quiz would be paid for by every signed-in user to serve a case none of them reach.
   */
  useEffect(() => {
    let active = true;
    void (async () => {
      if (reason !== 'watch' || !movie?.id || !movie.serviceId || !profile?.country_code) {
        if (active) setLink(null);
        return;
      }
      const { data } = await supabase
        .from('availability')
        .select('link')
        .eq('movie_id', movie.id)
        .eq('country_code', profile.country_code)
        .eq('service_id', movie.serviceId)
        .limit(1)
        .maybeSingle();
      if (active) setLink((data?.link as string | null) ?? null);
    })();
    return () => {
      active = false;
    };
  }, [reason, movie?.id, movie?.serviceId, profile?.country_code]);

  /**
   * Off to make an account, remembering where they set off from.
   *
   * `beginConversion` captures the country and services they chose as a guest, and the
   * token that can retire the guest afterwards, while they are still signed in as one.
   */
  async function go(mode: 'signup' | 'login') {
    const user = session?.user;
    if (user) await beginConversion(user, pathname);
    onClose();
    router.push(
      mode === 'login' ? { pathname: '/email', params: { mode: 'login' } } : '/email',
    );
  }

  return (
    <Modal
      visible={reason !== null}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />

      {/* Math.max, never a bare inset: a Modal is its own window and never sees the
          safe-area provider's measurements, so insets.bottom is 0 inside one. */}
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 10, 26) }]}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={10}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <CloseIcon size={17} color="#fff" />
        </Pressable>

        <Text accessibilityRole="header" style={styles.title}>
          {copy?.title}
        </Text>
        <Text style={styles.body}>{copy?.body}</Text>

        <Pressable
          onPress={() => void go('signup')}
          accessibilityRole="button"
          accessibilityLabel="Create account"
          style={({ pressed }) => [styles.pill, styles.filled, pressed && styles.pressed]}
        >
          <Text style={styles.filledLabel}>Create account</Text>
        </Pressable>

        <Pressable
          onPress={() => void go('login')}
          accessibilityRole="button"
          accessibilityLabel="Log in"
          style={({ pressed }) => [styles.pill, styles.outlined, pressed && styles.pressed]}
        >
          <Text style={styles.outlinedLabel}>Log in</Text>
        </Pressable>

        {link && movie?.serviceName ? (
          <Pressable
            onPress={() => {
              onClose();
              Linking.openURL(link).catch(() => {});
            }}
            accessibilityRole="link"
            accessibilityLabel={`Open in ${movie.serviceName}`}
            hitSlop={10}
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}
          >
            <Text style={styles.linkLabel}>Open in {movie.serviceName}</Text>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 26,
    gap: 12,
  },
  close: {
    position: 'absolute',
    top: 18,
    right: 18,
    zIndex: 1,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#fff',
    fontSize: 23,
    lineHeight: 29,
    fontWeight: '800',
    letterSpacing: -0.4,
    paddingRight: 44,
  },
  // Under 80 characters a line at this size, and given the extra leading that length wants.
  body: { color: 'rgba(255,255,255,0.68)', fontSize: 15, lineHeight: 22, marginBottom: 6 },
  pill: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: brand.primary },
  filledLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },
  outlined: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' },
  outlinedLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  link: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 18, marginTop: 2 },
  linkLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
