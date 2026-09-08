import { BlurView } from 'expo-blur';
import type { Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { brand } from '@/theme/colors';
import { LibraryIcon, ProfileIcon } from './icons';
import { CouchMark } from './CouchMark';

/**
 * A floating pill rather than an edge-to-edge bar, so the screen behind it keeps running
 * to the bottom of the display instead of stopping at a hard line.
 *
 * Blurred rather than filled for the same reason: what is behind it stays visible, which
 * matters once the quiz is showing poster art.
 */
/**
 * Taken from expo-router's own Tabs rather than @react-navigation/bottom-tabs directly:
 * installing that package at the top level shadows the copy expo-router already ships,
 * and the two versions' prop types do not match.
 */
type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

export function TabBar({ state, descriptors, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { setupComplete } = useAuth();

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom + 10 }]} pointerEvents="box-none">
      <BlurView intensity={40} tint="dark" style={styles.bar}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const label = options.title ?? route.name;
          const focused = state.index === index;

          // The one place the app admits setup is unfinished, per the profile-tab alert.
          const alert = route.name === 'profile' && !setupComplete;

          return (
            <Pressable
              key={route.key}
              onPress={() => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={[styles.tab, focused && styles.tabActive]}
            >
              {/*
                A FIXED-HEIGHT SLOT, and it has to be. The three marks are not the same
                shape: CouchMark is 1.72:1, so `size={34}` is 34 wide and only 19.8 tall,
                while LibraryIcon and ProfileIcon are square at 28. The tab is a column
                that stacks from the top, so the shorter mark started 8pt higher than its
                neighbours and Tonight visibly sat above the other two.

                Centring inside a slot the height of the tallest mark fixes it for any
                future icon as well, whatever its aspect ratio.
              */}
              <View style={styles.iconSlot}>
                <TabIcon name={route.name} focused={focused} />
                {alert ? <View style={styles.dot} /> : null}
              </View>
              <Text style={[styles.label, focused && styles.labelActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </BlurView>
    </View>
  );
}

function TabIcon({ name, focused }: { name: string; focused: boolean }) {
  const color = focused ? '#fff' : 'rgba(255,255,255,0.6)';
  if (name === 'library') return <LibraryIcon size={28} color={color} />;
  if (name === 'profile') return <ProfileIcon size={28} color={color} />;
  return <CouchMark size={34} color={color} />;
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  tab: {
    minWidth: 86,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  tabActive: { backgroundColor: 'rgba(255,255,255,0.14)' },
  // 28 is the square icons' size and the tallest of the three. The couch centres in it.
  iconSlot: { height: 28, justifyContent: 'center', alignItems: 'center' },
  label: { color: 'rgba(255,255,255,0.6)', fontSize: 10, fontWeight: '600', letterSpacing: 0.1 },
  labelActive: { color: '#fff' },
  dot: {
    position: 'absolute',
    top: -1,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: brand.primary,
  },
});
