import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import {
  addService,
  currentServices,
  removeService,
  servicesFor,
  type Service,
} from '@/lib/onboarding';
import { FormStep } from '@/ui/FormStep';

/**
 * A grid rather than a list, so the logos do the identifying — people recognise the
 * Netflix wordmark faster than they read the word.
 *
 * Tiles are rounded rectangles, not circles: every service logo is a wordmark between
 * 1.2:1 and 2.1:1, and a circle would shrink the widest of them to a third of its tile.
 *
 * Selections are written as they are tapped, so closing the screen halfway loses
 * nothing. Choosing none is allowed — the button becomes Skip — because the app no
 * longer treats setup as a barrier.
 */
export default function ServicesScreen() {
  const router = useRouter();
  const { session, profile, refresh } = useAuth();

  const [services, setServices] = useState<Service[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || !profile) return;
    Promise.all([servicesFor(profile.country_code), currentServices(session.user.id)])
      .then(([list, mine]) => {
        setServices(list);
        setChosen(new Set(mine));
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Could not load streaming services.'),
      );
  }, [session, profile]);

  async function toggle(id: string) {
    if (!session) return;
    const next = new Set(chosen);
    const removing = next.has(id);
    if (removing) next.delete(id);
    else next.add(id);
    setChosen(next);
    setError(null);

    try {
      if (removing) await removeService(session.user.id, id);
      else await addService(session.user.id, id);
    } catch (e) {
      setChosen(chosen); // put the tile back the way it was
      setError(e instanceof Error ? e.message : 'Could not save that. Try again.');
    }
  }

  const none = chosen.size === 0;

  return (
    <FormStep
      title="About you"
      backTo="/country"
      question="Which of these do you pay for?"
      error={error}
      nextLabel={none ? 'Skip' : 'Done'}
      nextVariant={none ? 'outline' : 'filled'}
      onNext={() => {
        void refresh();
        // Skipping is not finishing: it drops them into the app, where the unfinished
        // profile is flagged. Only a real selection earns the payoff screen.
        router.replace(none ? '/' : '/ready');
      }}
    >
      <View style={styles.grid}>
        {services.map((s) => (
          <ServiceTile
            key={s.id}
            service={s}
            selected={chosen.has(s.id)}
            onPress={() => void toggle(s.id)}
          />
        ))}
      </View>
    </FormStep>
  );
}

function ServiceTile({
  service,
  selected,
  onPress,
}: {
  service: Service;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.cell}>
      <Pressable
        onPress={onPress}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={service.name}
        style={({ pressed }) => [
          styles.tile,
          selected && styles.tileSelected,
          pressed && styles.tilePressed,
        ]}
      >
        {service.logo_url ? (
          <Image
            source={{ uri: service.logo_url }}
            style={styles.logo}
            contentFit="contain"
            transition={160}
            accessible={false}
          />
        ) : (
          <Text style={styles.fallback}>{service.name}</Text>
        )}

        {selected ? (
          <View style={styles.badge}>
            <View style={styles.tick} />
          </View>
        ) : null}
      </Pressable>
      <Text style={styles.name} numberOfLines={1}>
        {service.name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginHorizontal: -6 },
  cell: { width: '33.333%', paddingHorizontal: 6, marginBottom: 18, alignItems: 'center' },
  tile: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 14,
    backgroundColor: '#1A1A1A',
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  tileSelected: { borderColor: '#FFFFFF' },
  tilePressed: { backgroundColor: '#262626' },
  logo: { width: '100%', height: '100%' },
  fallback: { color: '#fff', fontSize: 13, textAlign: 'center' },
  // Sits over the tile's top-right corner, the way Spotify marks a chosen artist.
  badge: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: {
    width: 10,
    height: 6,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#000',
    transform: [{ rotate: '-45deg' }],
    marginTop: -3,
  },
  name: { color: '#fff', fontSize: 13, fontWeight: '600', marginTop: 8 },
});
