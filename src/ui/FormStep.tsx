import { type Href, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * One question, one field, one way forward — the shape of Spotify's account flow.
 *
 * Everything is top-aligned and the rest of the screen is left empty on purpose: the
 * screen should look like it is waiting for one answer, not presenting a form.
 */
export function FormStep({
  title,
  backTo,
  dismissTo,
  question,
  helper,
  children,
  nextLabel = 'Next',
  onNext,
  nextDisabled,
  nextVariant = 'filled',
  error,
  secondary,
}: {
  /** The constant header across the run, e.g. "Create account". */
  title: string;
  /**
   * Where back goes when there is no history to pop — which is the case any time the
   * screen was opened directly: a refresh, a deep link, a pasted URL. Without it the
   * chevron is silently dead on exactly those loads.
   *
   * Omit it on steps there is no going back from, and the chevron is not drawn.
   */
  backTo?: Href;
  /**
   * Renders a close cross instead of a back chevron. For steps that sit after the
   * account exists: there is nothing behind them, so the way out is into the app.
   */
  dismissTo?: Href;
  question: string;
  helper?: string;
  children: ReactNode;
  nextLabel?: string;
  onNext: () => void;
  nextDisabled?: boolean;
  /** 'outline' for an action that skips rather than completes. */
  nextVariant?: 'filled' | 'outline';
  error?: string | null;
  /** A quieter way off the screen, under the primary action. */
  secondary?: { label: string; onPress: () => void };
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* A floor rather than the bare inset — insets.top is 0 on web, which put this
          header hard against the top edge. See the same note in CountryPicker. */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 16, 40) }]}>
        {dismissTo ? (
          <Pressable
            onPress={() => router.replace(dismissTo)}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={16}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <View style={[styles.bar, styles.barA]} />
            <View style={[styles.bar, styles.barB]} />
          </Pressable>
        ) : backTo ? (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace(backTo))}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={16}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <View style={styles.chevron} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <Text style={styles.title}>{title}</Text>
        {/* Balances the chevron so the title sits optically centred. */}
        <View style={styles.back} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.question}>
          {question}
        </Text>

        {children}

        {error ? (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : helper ? (
          <Text style={styles.helper}>{helper}</Text>
        ) : null}

        <Pressable
          onPress={onNext}
          disabled={nextDisabled}
          accessibilityRole="button"
          accessibilityLabel={nextLabel}
          accessibilityState={{ disabled: !!nextDisabled }}
          style={({ pressed }) => [
            styles.next,
            nextDisabled
              ? styles.nextOff
              : nextVariant === 'outline'
                ? styles.nextOutline
                : styles.nextOn,
            pressed && !nextDisabled && styles.pressed,
          ]}
        >
          <Text
            style={
              nextDisabled
                ? styles.nextLabelOff
                : nextVariant === 'outline'
                  ? styles.nextLabelOutline
                  : styles.nextLabelOn
            }
          >
            {nextLabel}
          </Text>
        </Pressable>

        {secondary ? (
          <Pressable
            onPress={secondary.onPress}
            accessibilityRole="button"
            accessibilityLabel={secondary.label}
            hitSlop={12}
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryLabel}>{secondary.label}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chevron: {
    width: 12,
    height: 12,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#fff',
    transform: [{ rotate: '45deg' }],
    marginLeft: 4,
  },
  bar: { position: 'absolute', width: 17, height: 2, backgroundColor: '#fff' },
  barA: { transform: [{ rotate: '45deg' }] },
  barB: { transform: [{ rotate: '-45deg' }] },
  title: { color: '#fff', fontSize: 17, fontWeight: '600' },
  body: { paddingHorizontal: 16, paddingTop: 20 },
  question: { color: '#fff', fontSize: 27, fontWeight: '600', letterSpacing: -0.3, marginBottom: 14 },
  helper: { color: '#fff', fontSize: 13.5, marginTop: 10 },
  error: { color: '#F0836F', fontSize: 13.5, marginTop: 10 },
  next: {
    alignSelf: 'center',
    height: 50,
    // No minimum width: the pill hugs its label rather than stretching across the screen.
    paddingHorizontal: 36,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 40,
  },
  nextOn: { backgroundColor: '#fff' },
  nextOff: { backgroundColor: '#4A4A4A' },
  nextOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  nextLabelOn: { color: '#000', fontSize: 16, fontWeight: '600' },
  nextLabelOff: { color: '#8A8A8A', fontSize: 16, fontWeight: '600' },
  nextLabelOutline: { color: '#fff', fontSize: 16, fontWeight: '600' },
  secondary: { alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 20, marginTop: 8 },
  secondaryLabel: { color: '#B3B3B3', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
