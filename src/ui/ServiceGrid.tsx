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
      {/*
        ⚠ THE BADGE IS A SIBLING OF THE ROUNDED TILE, NOT A CHILD OF IT. Putting it back
        inside re-breaks the checkmark, and this is the second attempt at this bug.

        The tile has `borderRadius: 14`, and a rounded view clips its children to that
        shape — so a badge meant to hang off the corner was being cut by the very corner it
        overhangs. The first fix widened the grid gutters on the theory that the GRID was
        clipping; it changed nothing, which is what ruled that out. Only the right-hand
        column looked wrong because that is where the missing sliver was against dark
        ground rather than against the next tile.

        So the Pressable now owns the layout and carries the tap, an inner plain View
        carries the rounded background, and the badge sits outside that View where nothing
        can clip it. Keeping the badge inside the Pressable is what preserves it as part of
        the tap target.
      */}
      <Pressable
        onPress={onPress}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={service.name}
        style={styles.tileWrap}
      >
        {({ pressed }) => (
          <>
            <View
              style={[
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
            </View>

            {selected ? (
              <View style={styles.badge}>
                <View style={styles.tick} />
              </View>
            ) : null}
          </>
        )}
      </Pressable>
      <Text style={styles.name} numberOfLines={1}>
        {service.name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  /*
   * THE GUTTER HAS TO BE WIDER THAN THE BADGE'S OVERHANG. That is the whole reason these
   * three numbers are what they are, and changing one without the others brings the bug
   * back.
   *
   * The badge deliberately hangs off the tile's top-right corner. With an 8pt overhang
   * against a 6pt gutter it reached 2pt beyond the grid's own right edge, so on the
   * RIGHTMOST column — and only there — the checkmark was cut. Seen on the device
   * 2026-09-08; it affected the onboarding screen too, since both share this component.
   *
   * Now the gutter is 8 and the overhang 6, leaving 2pt of slack. `overflow: 'visible'` is
   * stated rather than assumed: it is the default, but this layout depends on it, and a
   * rounded-corner view that quietly clips its children is exactly the kind of thing that
   * changes under a renderer upgrade.
   *
   * The negative margin matches the gutter so the outer tiles still line up with the
   * screen's own padding rather than sitting one gutter inside it.
   */
  /*
   * ⚠ NO NEGATIVE MARGIN. It used to be -8, to pull the outer tiles flush with the
   * screen's own padding, and that is what pushed the grid OUTSIDE its container's content
   * box — 8pt past it on each side, before the badge's overhang was even counted. Against
   * a ScrollView, which clips to its frame, that is the difference between a whole
   * checkmark and a cut one.
   *
   * Keeping the grid inside its content box costs 8pt of tile width and makes the layout
   * independent of what it is placed in, which after three attempts at this bug is worth
   * more than the 8pt.
   */
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
    overflow: 'visible',
  },
  cell: {
    width: '33.333%',
    paddingHorizontal: 8,
    marginBottom: 18,
    alignItems: 'center',
    overflow: 'visible',
  },
  // Carries the layout and the tap, and deliberately has NO borderRadius — it is the
  // unclipped box the badge is positioned against.
  tileWrap: { width: '100%', overflow: 'visible' },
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
  // ⚠ The overhang must stay SMALLER than `cell.paddingHorizontal` — see the note there.
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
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
