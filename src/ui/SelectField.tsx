import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

/**
 * Looks like the text field, behaves like a button: same grey box, but tapping it opens
 * a picker rather than a keyboard. The chevron is what tells them so before they tap.
 */
export function SelectField({
  value,
  leading,
  placeholder,
  onPress,
  accessibilityLabel,
}: {
  value?: string;
  /** Drawn icon shown before the value, e.g. a flag. */
  leading?: ReactNode;
  placeholder: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: value ?? placeholder }}
      style={({ pressed }) => [styles.box, pressed && styles.pressed]}
    >
      <View style={styles.content}>
        {value && leading ? leading : null}
        <Text style={value ? styles.value : styles.placeholder} numberOfLines={1}>
          {value ?? placeholder}
        </Text>
      </View>
      <View style={styles.chevron} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    height: 56,
    borderRadius: 4,
    backgroundColor: '#333333',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pressed: { backgroundColor: '#575757' },
  content: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  value: { color: '#fff', fontSize: 16, flexShrink: 1 },
  placeholder: { color: '#A0A0A0', fontSize: 16, flexShrink: 1 },
  chevron: {
    width: 9,
    height: 9,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#fff',
    transform: [{ rotate: '45deg' }],
    marginTop: -4,
  },
});
