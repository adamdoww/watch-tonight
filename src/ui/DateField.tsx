import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SelectField } from './SelectField';

/**
 * The platform's own date picker, not a hand-built one — a custom wheel looks subtly
 * wrong to anyone who uses the real thing every day.
 *
 * Android opens its Material dialog imperatively, which is how that platform expects it.
 * iOS gets the wheel in a sheet with a Done button, because its picker is designed to be
 * presented rather than dropped inline. Web has its own file so this native package is
 * never imported there at all.
 */
export function DateField({
  value,
  onChange,
  label,
  placeholder,
  format,
}: {
  value: Date | null;
  onChange: (d: Date) => void;
  label: string;
  placeholder: string;
  format: (d: Date) => string;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  // Opens somewhere plausible rather than today, which would mean scrolling a lifetime.
  const initial = value ?? new Date(new Date().getFullYear() - 30, 0, 1);
  const [draft, setDraft] = useState(initial);

  const maximumDate = new Date();
  const minimumDate = new Date(maximumDate.getFullYear() - 120, 0, 1);

  function press() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: initial,
        mode: 'date',
        maximumDate,
        minimumDate,
        onChange: (_e, d) => {
          if (d) onChange(d);
        },
      });
      return;
    }
    setDraft(initial);
    setOpen(true);
  }

  return (
    <>
      <SelectField
        accessibilityLabel={label}
        placeholder={placeholder}
        value={value ? format(value) : undefined}
        onPress={press}
      />

      {Platform.OS === 'ios' ? (
        <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
          <Pressable
            style={styles.backdrop}
            onPress={() => setOpen(false)}
            accessibilityLabel="Close"
          />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
            <View style={styles.bar}>
              <Pressable
                onPress={() => {
                  onChange(draft);
                  setOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Done"
                hitSlop={12}
              >
                <Text style={styles.done}>Done</Text>
              </Pressable>
            </View>
            <DateTimePicker
              value={draft}
              mode="date"
              display="spinner"
              themeVariant="dark"
              maximumDate={maximumDate}
              minimumDate={minimumDate}
              onChange={(_e, d) => d && setDraft(d)}
            />
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: '#2A2A2A' },
  bar: { alignItems: 'flex-end', paddingHorizontal: 20, paddingVertical: 12 },
  done: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
