import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { countryName } from '@/lib/countries';
import { useDesktop } from '@/lib/desktop';
import { Flag } from '@/ui/Flag';

/**
 * Full-screen picker: search at the top, one tappable row per country. On a desktop
 * browser the same picker is a centred dialog over the screen that opened it.
 *
 * The list is the countries the catalog actually covers, not every country in the
 * world — offering one we have no movies for would be a promise the app cannot keep.
 */
export function CountryPicker({
  visible,
  codes,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  codes: string[];
  selected: string | null;
  onSelect: (code: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState('');

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return codes;
    return codes.filter(
      (c) => countryName(c).toLowerCase().includes(q) || c.toLowerCase().startsWith(q),
    );
  }, [codes, query]);

  const panel = (
    <>
      {/*
        A floor, not just the inset: this lives inside a Modal, which is its own window and
        so never sees the safe-area provider's measurements — `insets.top` is 0 in here on
        web and can be 0 on a device too, leaving the title against the screen edge.
      */}
      <View
        style={[
          styles.root,
          desktop
            ? [styles.dialog, { maxHeight: Math.min(640, height * 0.8) }]
            : { paddingTop: Math.max(insets.top + 16, 40) },
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Choose your country</Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={16}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <View style={[styles.bar, styles.barA]} />
            <View style={[styles.bar, styles.barB]} />
          </Pressable>
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor="#A0A0A0"
          selectionColor="#fff"
          autoCorrect={false}
          autoCapitalize="none"
          style={[styles.search, webOutlineReset]}
        />

        <FlatList
          // On desktop the list sizes to its rows and only scrolls past the dialog's cap:
          // two countries should not open a 640-tall box.
          style={desktop ? styles.dialogList : undefined}
          data={matches}
          keyExtractor={(c) => c}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={<Text style={styles.empty}>No countries match that.</Text>}
          ListFooterComponent={
            matches.length > 0 ? <Text style={styles.note}>More countries coming soon.</Text> : null
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                onSelect(item);
                setQuery('');
                onClose();
              }}
              accessibilityRole="radio"
              aria-checked={selected === item}
              accessibilityLabel={countryName(item)}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <Flag code={item} width={28} />
              <Text style={styles.name}>{countryName(item)}</Text>
              {selected === item ? <View style={styles.tick} /> : null}
            </Pressable>
          )}
        />
      </View>
    </>
  );

  return (
    <Modal
      visible={visible}
      animationType={desktop ? 'fade' : 'slide'}
      onRequestClose={onClose}
      transparent={desktop}
    >
      {desktop ? (
        <View style={styles.overlay}>
          {/* A sibling behind the dialog, not its parent, so a click inside the dialog
              cannot bubble out and close it. */}
          <Pressable
            onPress={onClose}
            accessibilityLabel="Close"
            style={StyleSheet.absoluteFill}
          />
          {panel}
        </View>
      ) : (
        panel
      )}
    </Modal>
  );
}

/** react-native-web accepts CSS outline properties that React Native's types do not. */
const webOutlineReset =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', paddingHorizontal: 16 },
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  // The desktop card's surface, so the dialog reads as part of the same step.
  dialog: {
    // Longhands, not `flex: 0`: react-native-web expands root's `flex: 1` to a 0% basis,
    // and `flex: 0` leaves that basis in place, collapsing the dialog to its padding.
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    width: 460,
    paddingTop: 24,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: '#141414',
    overflow: 'hidden',
  },
  dialogList: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
  },
  title: { color: '#fff', fontSize: 20, fontWeight: '600' },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', width: 18, height: 2, backgroundColor: '#fff' },
  barA: { transform: [{ rotate: '45deg' }] },
  barB: { transform: [{ rotate: '-45deg' }] },
  search: {
    height: 48,
    borderRadius: 4,
    backgroundColor: '#333333',
    paddingHorizontal: 14,
    fontSize: 16,
    color: '#fff',
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2A2A2A',
  },
  rowPressed: { backgroundColor: '#1A1A1A' },
  name: { color: '#fff', fontSize: 16, flex: 1 },
  tick: {
    width: 10,
    height: 6,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#fff',
    transform: [{ rotate: '-45deg' }],
    marginRight: 6,
    marginTop: -4,
  },
  empty: { color: '#A0A0A0', fontSize: 15, paddingVertical: 24 },
  note: { color: '#8A8A8A', fontSize: 12.5, paddingTop: 16 },
  pressed: { opacity: 0.6 },
});
