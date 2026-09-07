import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { brand } from '@/theme/colors';

/**
 * Shell only. It carries the unfinished-setup route for now, because that is the alert
 * the tab bar is pointing at — a dot that led nowhere would be worse than no dot.
 */
export default function Profile() {
  const router = useRouter();
  const { profile, session, setupComplete, signOut } = useAuth();

  const meta = session?.user.user_metadata as { name?: string; full_name?: string } | undefined;
  const name = profile?.name ?? meta?.name ?? meta?.full_name ?? '';

  return (
    <View style={styles.root}>
      <View style={styles.body}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.email}>{session?.user.email}</Text>

        {setupComplete ? null : (
          <Pressable
            onPress={() => router.push('/birthdate')}
            accessibilityRole="button"
            accessibilityLabel="Finish setting up"
            style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
          >
            <Text style={styles.ctaLabel}>Finish setting up</Text>
          </Pressable>
        )}

        <Pressable
          onPress={() => void signOut()}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={({ pressed }) => [styles.signOut, pressed && styles.pressed]}
        >
          <Text style={styles.signOutLabel}>Sign out</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
  name: { color: '#fff', fontSize: 24, fontWeight: '700' },
  email: { color: 'rgba(255,255,255,0.5)', fontSize: 14, marginBottom: 18 },
  cta: {
    height: 50,
    paddingHorizontal: 34,
    borderRadius: 25,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  signOut: { paddingVertical: 14, paddingHorizontal: 20 },
  signOutLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.75 },
});
