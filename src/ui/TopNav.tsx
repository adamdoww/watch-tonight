import type { Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { DESKTOP_NAV_HEIGHT, desktopGutter } from '@/lib/desktop';
import { brand, ground } from '@/theme/colors';
import { CouchMark } from './CouchMark';
import { LibraryIcon } from './icons';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

/**
 * The desktop replacement for the floating tab pill: a web app's top bar.
 *
 * Same vocabulary as the pill so the two read as one product — the same marks, and the
 * active item gets the pill's own translucent white fill — but laid out the way a
 * browser expects: the mark home on the left, the places beside it, the account on the
 * right as a monogram rather than a third equal tab.
 *
 * Positioned by the navigator (`tabBarPosition: 'top'`), not absolutely, so every scene
 * starts below it without having to know it is there.
 */
export function TopNav({ state, navigation }: TabBarProps) {
  const { width } = useWindowDimensions();
  const { profile, session, setupComplete } = useAuth();
  const gutter = desktopGutter(width);

  const meta = session?.user.user_metadata as { name?: string; full_name?: string } | undefined;
  const name = profile?.name ?? meta?.name ?? meta?.full_name ?? '';
  const letter = (name || session?.user.email || '?').trim().charAt(0).toUpperCase();

  const current = state.routes[state.index]?.name;

  function go(routeName: string) {
    const route = state.routes.find((r) => r.name === routeName);
    if (!route) return;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (current !== routeName && !event.defaultPrevented) navigation.navigate(routeName);
  }

  return (
    <View style={[styles.bar, { paddingHorizontal: gutter }]}>
      <View style={styles.left}>
        <Pressable
          onPress={() => go('index')}
          accessibilityRole="link"
          accessibilityLabel="Watch Tonight home"
          style={({ pressed }) => [styles.home, pressed && styles.pressed]}
        >
          <CouchMark size={46} color="#fff" />
        </Pressable>

        <View style={styles.items}>
          <NavItem label="Tonight" active={current === 'index'} onPress={() => go('index')}>
            <CouchMark size={24} color={current === 'index' ? '#fff' : MUTED} />
          </NavItem>
          <NavItem label="Library" active={current === 'library'} onPress={() => go('library')}>
            <LibraryIcon size={20} color={current === 'library' ? '#fff' : MUTED} />
          </NavItem>
        </View>
      </View>

      <Pressable
        onPress={() => go('profile')}
        accessibilityRole="button"
        accessibilityLabel="Profile"
        aria-selected={current === 'profile'}
        style={({ pressed }) => [styles.account, pressed && styles.pressed]}
      >
        <View style={[styles.monogram, current === 'profile' && styles.monogramActive]}>
          <Text style={styles.letter}>{letter}</Text>
        </View>
        {/* The tab pill's unfinished-setup dot, in the same place relative to Profile. */}
        {!setupComplete ? <View style={styles.dot} /> : null}
      </Pressable>
    </View>
  );
}

function NavItem({
  label,
  active,
  onPress,
  children,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-selected={active}
      style={({ pressed }) => [styles.item, active && styles.itemActive, pressed && styles.pressed]}
    >
      {/* A fixed slot, as in the pill: the couch is 1.72:1 and the library mark is square. */}
      <View style={styles.iconSlot}>{children}</View>
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
    </Pressable>
  );
}

const MUTED = 'rgba(255,255,255,0.6)';

const styles = StyleSheet.create({
  bar: {
    height: DESKTOP_NAV_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: ground,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 36 },
  home: { paddingVertical: 8 },
  items: { flexDirection: 'row', gap: 6 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  itemActive: { backgroundColor: 'rgba(255,255,255,0.14)' },
  iconSlot: { width: 26, height: 22, alignItems: 'center', justifyContent: 'center' },
  label: { color: MUTED, fontSize: 15, fontWeight: '600' },
  labelActive: { color: '#fff' },
  account: { padding: 4 },
  monogram: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#242424',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  monogramActive: { borderColor: '#fff' },
  letter: { color: '#fff', fontSize: 16, fontWeight: '600' },
  dot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: brand.primary,
  },
  pressed: { opacity: 0.7 },
});
