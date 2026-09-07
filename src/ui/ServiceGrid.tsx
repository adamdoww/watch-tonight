import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Service } from '@/lib/onboarding';

/**
 * The logo grid the user picks their subscriptions from.
 *
 * A grid rather than a list, so the logos do the identifying — people recognise the
 * Netflix wordmark faster than they read the word.
 *
 * Tiles are rounded rectangles, not circles: every service logo is a wordmark between
 * 1.2:1 and 2.1:1, and a circle would shrink the widest of them to a third of its tile.
 *
 * Lifted out of the onboarding screen when the Profile screen needed the same grid to
 * edit an existing choice. Two call sites, not an abstraction built ahead of one — and
 * the alternative was a second copy of the tile, the badge and the selected border, which
 * would have drifted the first time either was touched.
 */
export function ServiceGrid({
  services,
  chosen,
  onToggle,
}: {
  services: Service[];
  chosen: Set<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <View style={styles.grid}>
      {services.map((s) => (
        <ServiceTile
          key={s.id}
          service={s}
          selected={chosen.has(s.id)}
          onPress={() => onToggle(s.id)}
        />
      ))}
    </View>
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
