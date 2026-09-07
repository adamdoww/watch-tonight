import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { countryName } from '@/lib/countries';
import { Flag } from '@/ui/Flag';

/**
 * Full-screen picker: search at the top, one tappable row per country.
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
  const [query, setQuery] = useState('');

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return codes;
    return codes.filter(
      (c) => countryName(c).toLowerCase().includes(q) || c.toLowerCase().startsWith(q),
    );
  }, [codes, query]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent={false}>
      {/*
        A floor, not just the inset: this lives inside a Modal, which is its own window and
        so never sees the safe-area provider's measurements — `insets.top` is 0 in here on
        web and can be 0 on a device too, leaving the title against the screen edge.
      */}
      <View style={[styles.root, { paddingTop: Math.max(insets.top + 16, 40) }]}>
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
              accessibilityState={{ checked: selected === item }}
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
    </Modal>
  );
}

/** react-native-web accepts CSS outline properties that React Native's types do not. */
const webOutlineReset =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', paddingHorizontal: 16 },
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
